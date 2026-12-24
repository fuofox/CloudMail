import { cleanAttachmentName, cleanContentId, cleanMessageId, cleanDisplayName, cleanSubject } from '../utils/mail-headers';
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

// D10：第三方错误脱敏截断——不存 Authorization/Bearer/API Key/token URL。
export function sanitizeProviderError(input) {
	let text = String(input?.message || input || 'provider error');
	text = text
		.replace(/Authorization\s*[:=]\s*[^\s,;]+/gi, 'Authorization: ***')
		.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer ***')
		.replace(/\b(re|sk|pk|rk)_[A-Za-z0-9_-]{8,}\b/g, '***')
		.replace(/([?&](?:token|api[_-]?key|secret|password|signature|sig)=)[^&\s]+/gi, '$1***')
		.replace(/https?:\/\/[^\s]*[?&][^\s]*/gi, (u) => u.split('?')[0] + '?***')
		.replace(/[\r\n]+/g, ' ')
		.trim();
	return text.slice(0, 300) || 'provider error';
}

// 渠道调用失败统一抛出：kind 供聚合层分类（auth/rate-limited/unsupported/
// error=确定未接受可降级；unknown=结果未知不可降级，防重复投递）
export class ProviderError extends Error {
	constructor(message, kind = 'error', status = 0) {
		super(sanitizeProviderError(message));
		this.kind = kind;
		this.status = status;
	}
}

// D10：fetch 超时 + 禁重定向（第三方 API 不应重定向，防凭据被带往他处）。
// Workers 未开 fetch_redirect_error 兼容标志时 redirect:'error' 直接抛错，
// 故用 'manual' 并手动把 3xx 视为失败（结果未知，防降级重复投递）。
export async function providerFetch(url, options = {}, timeoutMs = 30000) {
	try {
		const res = await fetch(url, {
			...options,
			redirect: 'manual',
			signal: AbortSignal.timeout(timeoutMs)
		});
		if (res.status >= 300 && res.status < 400) {
			throw new ProviderError(`第三方 API 返回重定向（HTTP ${res.status}，结果未知）`, 'unknown', res.status);
		}
		return res;
	} catch (e) {
		if (e instanceof ProviderError) throw e;
		// 网络/超时/重定向错误：请求可能已被接受，结果未知
		throw new ProviderError(`网络错误（结果未知）: ${e.message}`, 'unknown', 0);
	}
}

export async function readCappedText(response, cap = 64 * 1024) {
	if (!response.body) return '';
	const reader = response.body.getReader();
	let total = 0;
	const chunks = [];
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			total += value.byteLength;
			if (total > cap) { await reader.cancel().catch(() => {}); break; }
			chunks.push(value);
		}
	} catch { /* 按已读处理 */ }
	const buf = new Uint8Array(chunks.reduce((n, ch) => n + ch.byteLength, 0));
	let off = 0;
	for (const ch of chunks) { buf.set(ch, off); off += ch.byteLength; }
	return new TextDecoder().decode(buf);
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
	const text = await readCappedText(response).catch(() => '');
	let message = text;
	try {
		const body = JSON.parse(text);
		message = body?.message || body?.error?.message || body?.error || body?.detail || text;
		if (typeof message !== 'string') message = JSON.stringify(message);
	} catch { /* 非 JSON 错误体直接截断 */ }
	const kind = response.status >= 500 ? 'unknown' : classifyStatus(response.status, text);
	throw new ProviderError(
		`HTTP ${response.status}: ${String(message).slice(0, 300)}`,
		kind,
		response.status
	);
}

export function attMeta(attachment) {
	return {
		filename: cleanAttachmentName(attachment.filename || attachment.name),
		contentType: attachment.contentType || attachment.mimeType || attachment.type || 'application/octet-stream',
		contentId: attachment.contentId ? cleanContentId(attachment.contentId) || null : null
	};
}

export function cleanSendParams(sendParams) {
	return {
		...sendParams,
		name: cleanDisplayName(sendParams.name || ''),
		subject: cleanSubject(sendParams.subject || ''),
		messageId: cleanMessageId(sendParams.messageId)
	};
}

export function replyHeaders(sendParams) {
	const mid = cleanMessageId(sendParams.messageId);
	if (sendParams.sendType === 'reply' && mid) {
		return { 'in-reply-to': mid, references: mid };
	}
	return null;
}
