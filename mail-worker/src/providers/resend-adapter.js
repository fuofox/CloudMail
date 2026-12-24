import { Resend } from 'resend';
import { ProviderError, attMeta, classifyStatus, replyHeaders, cleanSendParams } from './const';

// Resend 适配器：与 email-service 现有直连路径同口径（from「名字 <地址>」、
// cc/bcc、回复头、附件 base64 + contentId）。聚合层逐收件人组调用，
// separate 分开发送在聚合模式下逐人单发（可逐人降级），不用 batch 接口。
export default {
	key: 'resend',
	async send({ apiKey, sendParams, toBase64, idempotencyKey }) {
		sendParams = cleanSendParams(sendParams);
		const resend = new Resend(apiKey);
		const form = {
			from: `${sendParams.name} <${sendParams.accountEmail}>`,
			to: [...sendParams.receiveEmail],
			subject: sendParams.subject,
			text: sendParams.text,
			html: sendParams.html
		};
		if (sendParams.ccEmail.length > 0) form.cc = [...sendParams.ccEmail];
		if (sendParams.bccEmail.length > 0) form.bcc = [...sendParams.bccEmail];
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

		let result;
		try {
			// D10：Resend 支持 Idempotency-Key，聚合重试/降级不重复投递
			result = await resend.emails.send(form,
				idempotencyKey ? { idempotencyKey } : undefined);
		} catch (e) {
			throw new ProviderError(`网络错误（结果未知）: ${e.message}`, 'unknown', 0);
		}
		if (result.error) {
			const status = Number(result.error.statusCode) || 0;
			throw new ProviderError(
				result.error.message || result.error.name || 'Resend error',
				status >= 500 || status === 0 ? 'unknown'
					: classifyStatus(status, result.error.message || result.error.name || ''),
				status
			);
		}
		if (!result.data?.id) {
			throw new ProviderError('Resend 响应无邮件 id（结果未知）', 'unknown', 0);
		}
		return { items: [{ to: [...sendParams.receiveEmail], id: result.data?.id || '' }] };
	}
};
