import { ProviderError, attMeta, replyHeaders, cleanSendParams, throwHttp, providerFetch, readCappedText } from './const';

// AhaSend 适配器（官方 API v2：
// - 普通发送 POST /v2/accounts/{accountId}/messages，recipients[] 每人一封；
// - 带 cc/bcc 必须 POST .../messages/conversation（to/cc/bcc 同一封，合计≤50）；
// - from 为 {name,email}，正文 html_content/text_content，附件
//   {file_name,content_type,data(base64),base64:true,content_id:'<..>',
//   content_disposition:'inline'}；响应 202，data[] 每收件人一条
//   {id, recipient:{email}, status}，status=error 为该收件人失败（部分成功）。
export default {
	key: 'ahasend',
	supportsCcBcc: true,
	async send({ apiKey, accountId, sendParams, toBase64, idempotencyKey }) {
		sendParams = cleanSendParams(sendParams);
		if (!accountId) throw new ProviderError('AhaSend 未配置 Account ID', 'unsupported');
		const conversation = sendParams.ccEmail.length > 0 || sendParams.bccEmail.length > 0;
		const form = {
			from: { name: sendParams.name, email: sendParams.accountEmail },
			subject: sendParams.subject
		};
		if (conversation) {
			form.to = sendParams.receiveEmail.map(email => ({ email }));
			if (sendParams.ccEmail.length > 0) form.cc = sendParams.ccEmail.map(email => ({ email }));
			if (sendParams.bccEmail.length > 0) form.bcc = sendParams.bccEmail.map(email => ({ email }));
		} else {
			form.recipients = sendParams.receiveEmail.map(email => ({ email }));
		}
		if (sendParams.html) form.html_content = sendParams.html;
		if (sendParams.text) form.text_content = sendParams.text;
		if (!form.html_content && !form.text_content) form.text_content = '';
		const headers = replyHeaders(sendParams);
		if (headers) form.headers = headers;

		const attachments = [];
		for (const attachment of sendParams.attachments || []) {
			const content = await toBase64(attachment);
			if (!content) continue;
			const meta = attMeta(attachment);
			attachments.push({
				file_name: meta.filename,
				content_type: meta.contentType,
				data: content,
				base64: true,
				...(meta.contentId
					? { content_id: `<${meta.contentId}>`, content_disposition: 'inline' }
					: {})
			});
		}
		if (attachments.length > 0) form.attachments = attachments;

		const url = `https://api.ahasend.com/v2/accounts/${encodeURIComponent(accountId)}/messages${conversation ? '/conversation' : ''}`;
		const response = await providerFetch(url, {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json',
				...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {})
			},
			body: JSON.stringify(form)
		});
		if (!response.ok) await throwHttp(response);
		const data = JSON.parse(await readCappedText(response).catch(() => '{}') || '{}');
		const rows = Array.isArray(data?.data) ? data.data : [];
		// D10：响应收件人核对（conversation 含 cc/bcc）
		const expected = new Set([...sendParams.receiveEmail, ...sendParams.ccEmail, ...sendParams.bccEmail]
			.map(e => String(e).toLowerCase()));
		const okRows = rows.filter(row => row?.id && row?.status !== 'error'
			&& (!row?.recipient?.email || expected.has(String(row.recipient.email).toLowerCase())));
		const errRows = rows.filter(row => !okRows.includes(row));
		if (okRows.length === 0) {
			const first = errRows[0];
			const detail = first?.error?.message || first?.error || first?.message || '全部收件人被拒绝';
			throw new ProviderError(`AhaSend: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`, rows.length ? 'error' : 'unknown', response.status);
		}
		const partialError = errRows.length
			? `部分收件人失败：${errRows.map(r => r?.recipient?.email || '?').join('、')}`
			: '';
		if (conversation) {
			// 会话发送各副本 id 不同、Message-ID 相同；发件记录存首个副本 id，
			// 其余副本的 webhook 状态不会回写到本记录（已知取舍，见 README-UI）。
			return { items: [{ to: [...sendParams.receiveEmail], id: String(okRows[0].id) }], partialError };
		}
		return {
			items: okRows.map((row, index) => ({
				to: [row?.recipient?.email || sendParams.receiveEmail[index] || sendParams.receiveEmail[0]],
				id: String(row.id)
			})),
			partialError
		};
	}
};
