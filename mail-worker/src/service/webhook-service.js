import domainUtils from '../utils/domain-uitls';
import { isPrivateHost } from './webdav-service';

// 安全修复第3批 D8：出站 webhook SSRF 校验 + HTTPS + HMAC 签名 +
// 正文最小化（默认不外发全文/验证码，管理员可在设置中开启完整正文）+
// 响应上限/超时/禁重定向。
export function validateOutboundWebhookUrl(value) {
	const raw = domainUtils.toOssDomain(String(value || '').trim());
	if (!raw) return null;
	let url;
	try { url = new URL(raw); } catch { return null; }
	if (url.protocol !== 'https:') return null;
	if (url.username || url.password) return null;
	if (isPrivateHost(url.hostname)) return null;
	return url.toString();
}

async function hmacHex(secret, message) {
	const key = await crypto.subtle.importKey(
		'raw', new TextEncoder().encode(String(secret)),
		{ name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
	return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function readCapped(res, cap = 64 * 1024) {
	if (!res.body) return '';
	const reader = res.body.getReader();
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
	} catch { /* 读取异常按已读部分处理 */ }
	const buf = new Uint8Array(chunks.reduce((n, ch) => n + ch.byteLength, 0));
	let off = 0;
	for (const ch of chunks) { buf.set(ch, off); off += ch.byteLength; }
	return new TextDecoder().decode(buf);
}

const webhookService = {

	async sendEmail(c, emailRow, webhookUrl, retry = 0, webhookSecret, fullPayload = 0) {

		const url = validateOutboundWebhookUrl(webhookUrl);
		if (!url) {
			if (webhookUrl) console.error('Webhook 推送已拦截：URL 非 HTTPS 或指向内网/保留地址');
			return;
		}

		retry = Number(retry);
		if (isNaN(retry) || retry < 0) retry = 0;
		retry = Math.min(retry, 5);

		// 正文最小化：默认只发元信息（不含 text/content/code/verifyLink）；
		// 管理员开启 webhookFullPayload 后才发完整正文与验证码。
		const payload = {
			emailId: emailRow.emailId,
			sendEmail: emailRow.sendEmail,
			sendName: emailRow.name,
			toEmail: emailRow.toEmail,
			toName: emailRow.toName,
			subject: String(emailRow.subject || '').slice(0, 500),
			createTime: emailRow.createTime
		};
		if (Number(fullPayload) === 1) {
			payload.text = emailRow.text;
			payload.content = emailRow.content;
			payload.code = emailRow.code;
		}
		const body = JSON.stringify(payload);

		let lastError = '';

		for (let i = 0; i <= retry; i++) {
			try {
				const headers = { 'Content-Type': 'application/json' };
				if (webhookSecret) {
					// HMAC 签名：X-Webhook-Signature = sha256=HMAC(secret, timestamp.body)
					// Authorization 保留旧行为兼容既有接收端。
					const ts = String(Math.floor(Date.now() / 1000));
					headers['Authorization'] = webhookSecret;
					headers['X-Webhook-Timestamp'] = ts;
					headers['X-Webhook-Signature'] = 'sha256=' + await hmacHex(webhookSecret, `${ts}.${body}`);
				}
				const res = await fetch(url, {
					method: 'POST',
					headers,
					body,
					redirect: 'manual',
					signal: AbortSignal.timeout(10000)
				});

				if (res.ok) {
					await readCapped(res).catch(() => '');
					return;
				}

				const respText = await readCapped(res);
				lastError = `status: ${res.status} response: ${respText.slice(0, 300)}`;
				// 3xx（manual 不跟随，防凭据外带）/4xx 为确定性拒绝，不重试
				if (res.status >= 300 && res.status < 500) break;
			} catch (e) {
				lastError = String(e.message || e).slice(0, 300);
			}
		}

		console.error(`Webhook 推送失败: ${lastError}`);
	}

};

export default webhookService;
