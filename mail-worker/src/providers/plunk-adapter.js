import { ProviderError, attMeta, replyHeaders, cleanSendParams, throwHttp, providerFetch, readCappedText } from './const';

// Plunk 适配器（官方 API：POST https://next-api.useplunk.com/v1/send，
// Bearer secret key sk_*；from 为 {name,email}；body 为 HTML、纯文本由 Plunk
// 自动生成，无 text 字段；attachments 为 {filename,content(base64),contentType,
// contentId}，上限 10 个/10MB；不支持 cc/bcc——聚合层遇到 cc/bcc 跳过本渠道
// 降级下一家，绝不静默丢弃抄送。to 数组时每收件人一封，响应
// data.emails[] = {contact:{email}, email:<邮件id>, status}。
function escapeHtml(text) {
	return String(text || '')
		.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

export default {
	key: 'plunk',
	supportsCcBcc: false,
	async send({ apiKey, sendParams, toBase64, idempotencyKey }) {
		sendParams = cleanSendParams(sendParams);
		if (sendParams.ccEmail.length > 0 || sendParams.bccEmail.length > 0) {
			throw new ProviderError('Plunk 不支持抄送/密送', 'unsupported');
		}
		const form = {
			to: [...sendParams.receiveEmail],
			from: { name: sendParams.name, email: sendParams.accountEmail },
			subject: sendParams.subject,
			body: sendParams.html || `<pre>${escapeHtml(sendParams.text)}</pre>`
		};
		const headers = replyHeaders(sendParams);
		if (headers) form.headers = headers;

		const attachments = [];
		for (const attachment of sendParams.attachments || []) {
			const content = await toBase64(attachment);
			if (!content) continue;
			const meta = attMeta(attachment);
			attachments.push({
				filename: meta.filename,
				content,
				contentType: meta.contentType,
				...(meta.contentId ? { contentId: meta.contentId } : {})
			});
		}
		if (attachments.length > 0) form.attachments = attachments;

		const response = await providerFetch('https://next-api.useplunk.com/v1/send', {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json',
				...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {})
			},
			body: JSON.stringify(form)
		});
		if (!response.ok) await throwHttp(response);
		const data = JSON.parse(await readCappedText(response).catch(() => '{}') || '{}');
		const rows = Array.isArray(data?.data?.emails) ? data.data.emails : [];
		const items = [];
		const skipped = [];
		const expected = new Set(sendParams.receiveEmail.map(e => String(e).toLowerCase()));
		rows.forEach((row, index) => {
			const email = row?.contact?.email || sendParams.receiveEmail[index] || sendParams.receiveEmail[0];
			// D10：响应收件人核对，不在请求名单内的记录不计成功
			if (!expected.has(String(email).toLowerCase())) {
				skipped.push(`${email}: 响应收件人与请求不一致`);
				return;
			}
			if (row?.status && row.status !== 'queued' && row.status !== 'scheduled') {
				skipped.push(`${email}: ${row.status}`);
				return;
			}
			items.push({ to: [email], id: String(row?.email || '') });
		});
		if (items.length === 0) {
			// 响应结构异常时若有顶层 id 仍按成功处理，避免误报失败导致重复发送
			const fallbackId = data?.data?.id || data?.id || '';
			if (fallbackId) return { items: [{ to: [...sendParams.receiveEmail], id: String(fallbackId) }] };
			throw new ProviderError(
				skipped.length ? `Plunk 未接受任何收件人（${skipped.join('；')}）` : 'Plunk 响应无邮件记录（结果未知）',
				skipped.length ? 'error' : 'unknown'
			);
		}
		return { items, partialError: skipped.length ? `部分收件人未发送：${skipped.join('；')}` : '' };
	}
};
