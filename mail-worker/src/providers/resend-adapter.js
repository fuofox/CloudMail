import { Resend } from 'resend';
import { ProviderError, attMeta, classifyStatus, replyHeaders } from './const';

// Resend 适配器：与 email-service 现有直连路径同口径（from「名字 <地址>」、
// cc/bcc、回复头、附件 base64 + contentId）。聚合层逐收件人组调用，
// separate 分开发送在聚合模式下逐人单发（可逐人降级），不用 batch 接口。
export default {
	key: 'resend',
	async send({ apiKey, sendParams, toBase64 }) {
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

		const result = await resend.emails.send(form);
		if (result.error) {
			const status = Number(result.error.statusCode) || 0;
			throw new ProviderError(
				result.error.message || result.error.name || 'Resend error',
				classifyStatus(status, result.error.message || result.error.name || ''),
				status
			);
		}
		return { items: [{ to: [...sendParams.receiveEmail], id: result.data?.id || '' }] };
	}
};
