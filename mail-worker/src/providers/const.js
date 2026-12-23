// 批次 C：发信渠道聚合（Resend / Plunk / AhaSend）。
// 参考 kxx4988/cloud-mail-hongchen providers/（MIT）适配重写：
// - 不照搬其「token 塞 resend_tokens 前缀键 + 明文存储」做法，本 fork 渠道 Key
//   统一 AES-GCM 加密存 setting.providers（见 provider-service）。
// - 适配器按各渠道官方 API 核对：Plunk 不支持 cc/bcc、body 为 HTML 且自动生成
//   纯文本；AhaSend cc/bcc 必须走 conversation 端点、普通端点每收件人一封。

export const PROVIDERS = {
	resend: { key: 'resend', label: 'Resend', dailyCap: 100, monthlyCap: 3000 },
	plunk: { key: 'plunk', label: 'Plunk', dailyCap: 0, monthlyCap: 1000 },
	ahasend: { key: 'ahasend', label: 'AhaSend', dailyCap: 0, monthlyCap: 1000 }
};
export const PROVIDER_KEYS = Object.keys(PROVIDERS);
export const DEFAULT_ORDER = [...PROVIDER_KEYS];

// 渠道调用失败统一抛出：kind 供聚合层分类记录（auth / rate-limited / unsupported / error）
export class ProviderError extends Error {
	constructor(message, kind = 'error', status = 0) {
		super(String(message || 'provider error').slice(0, 500));
		this.kind = kind;
		this.status = status;
	}
}

export function classifyStatus(status, bodyText = '') {
	if (status === 429) return 'rate-limited';
	if (status === 401 || status === 403) return 'auth';
	const text = String(bodyText || '').toLowerCase();
	if (/rate.?limit|too many|quota exceeded/.test(text)) return 'rate-limited';
	if (/unauthor|invalid api key|invalid_api_key/.test(text)) return 'auth';
	return 'error';
}

export async function throwHttp(response) {
	const text = await response.text().catch(() => '');
	let message = text;
	try {
		const body = JSON.parse(text);
		message = body?.message || body?.error?.message || body?.error || body?.detail || text;
		if (typeof message !== 'string') message = JSON.stringify(message);
	} catch { /* 非 JSON 错误体直接截断 */ }
	throw new ProviderError(
		`HTTP ${response.status}: ${String(message).slice(0, 300)}`,
		classifyStatus(response.status, text),
		response.status
	);
}

export function attMeta(attachment) {
	return {
		filename: attachment.filename || attachment.name || 'attachment',
		contentType: attachment.contentType || attachment.mimeType || attachment.type || 'application/octet-stream',
		contentId: attachment.contentId ? String(attachment.contentId).replace(/^<|>$/g, '') : null
	};
}

export function replyHeaders(sendParams) {
	if (sendParams.sendType === 'reply' && sendParams.messageId) {
		return { 'in-reply-to': sendParams.messageId, references: sendParams.messageId };
	}
	return null;
}
