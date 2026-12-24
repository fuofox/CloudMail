import emailService from './email-service';
import providerService from './provider-service';
import { emailConst } from '../const/entity-const';
import { safeEqual } from '../utils/secret-crypto';

// 批次 C：发信渠道状态 webhook（参考红尘 agg-webhook 适配重写，验签按各渠道官方方式）：
// - Resend：Svix 签名（svix-id/timestamp/signature，whsec_ secret 去前缀 base64 解码
//   作 HMAC-SHA256 密钥，签 id.timestamp.rawBody，5 分钟容差）。secret 在邮箱设置
//   「发信渠道 → Webhook」填写（多账号可填多个，逗号/换行分隔）。
//   D3 fail-closed：未填 secret / 解密失败一律 401（不再降级不验签）；
//   未配置时 Resend 状态回调会被拒，需在设置里填 whsec_ 后恢复。
// - Plunk：官方无签名，webhook 是工作流 Webhook 步骤；用自设 secret 头校验
//   （Authorization: Bearer <secret> 或 x-webhook-secret 或 ?secret=）。
//   未配置 secret 时一律拒绝（fail closed）。默认 payload 无事件名，按 event 字段推断。
// - AhaSend：Standard Webhooks 布局，webhook-id/timestamp/signature，
//   HMAC 密钥为完整 secret（含 aha-whsec- 前缀）的 UTF-8 字节，不做 base64 解码。
//   未配置 secret 时一律拒绝。

const enc = new TextEncoder();

async function hmacBase64(keyBytes, message) {
	const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
	let binary = '';
	for (const b of new Uint8Array(sig)) binary += String.fromCharCode(b);
	return btoa(binary);
}

function timestampFresh(ts) {
	const n = Number(ts);
	return Number.isFinite(n) && Math.abs(Date.now() / 1000 - n) <= 300;
}

async function verifyStandard(headers, rawBody, secret, keyBytes) {
	const id = headers.id || '';
	const timestamp = headers.timestamp || '';
	const signature = headers.signature || '';
	if (!id || !timestampFresh(timestamp) || !signature) return false;
	const expected = await hmacBase64(keyBytes, `${id}.${timestamp}.${rawBody}`);
	return signature.split(/\s+/).some(part => {
		const sig = part.startsWith('v1,') ? part.slice(3) : part;
		return safeEqual(sig, expected);
	});
}

const aggWebhookService = {

	// 返回 {ok} 或 {ok:false, status, message}
	async verify(c, provider, headers, rawBody, querySecret) {
		const got = await providerService.getWebhookSecret(c, provider);
		if (got.decryptFailed) {
			return { ok: false, status: 401, message: 'webhook secret decrypt failed' };
		}
		const secret = got.secret || null;
		if (provider === 'resend') {
			if (!secret) return { ok: false, status: 401, message: 'webhook secret not configured' };
			const secrets = secret.split(/[\s,]+/).filter(Boolean);
			for (const item of secrets) {
				let keyBytes;
				try {
					keyBytes = Uint8Array.from(atob(item.replace(/^whsec_/, '')), ch => ch.charCodeAt(0));
				} catch { continue; }
				if (await verifyStandard(headers, rawBody, item, keyBytes)) return { ok: true };
			}
			return { ok: false, status: 401, message: 'invalid signature' };
		}
		if (!secret) return { ok: false, status: 401, message: 'webhook secret not configured' };
		if (provider === 'plunk') {
			const bearer = String(headers.authorization || '').replace(/^Bearer\s+/i, '');
			const presented = bearer || headers['x-webhook-secret'] || querySecret || '';
			return safeEqual(presented, secret)
				? { ok: true }
				: { ok: false, status: 401, message: 'invalid secret' };
		}
		if (provider === 'ahasend') {
			const ok = await verifyStandard(headers, rawBody, secret, enc.encode(secret));
			return ok ? { ok: true } : { ok: false, status: 401, message: 'invalid signature' };
		}
		return { ok: false, status: 400, message: 'unknown provider' };
	},

	parseEvent(provider, body) {
		const st = emailConst.status;
		if (!body || typeof body !== 'object') return null;
		if (provider === 'resend') {
			const type = body.type || '';
			const id = body.data?.email_id || '';
			if (!id) return null;
			if (type === 'email.delivered') return { id, status: st.DELIVERED, message: null };
			if (type === 'email.complained') return { id, status: st.COMPLAINED, message: null };
			if (type === 'email.bounced') return { id, status: st.BOUNCED, message: JSON.stringify(body.data?.bounce || {}) };
			if (type === 'email.delivery_delayed') return { id, status: st.DELAYED, message: null };
			if (type === 'email.failed') return { id, status: st.FAILED, message: body.data?.failed?.reason || null };
			if (type === 'email.sent') return { id, status: st.SENT, message: null };
			return null;
		}
		if (provider === 'plunk') {
			const ev = (body.event && typeof body.event === 'object') ? body.event : {};
			const type = String(body.type || (typeof body.event === 'string' ? body.event : '') || '');
			const id = ev.emailId || body.emailId || body.id || '';
			if (!id) return null;
			const softBounce = ev.bounceType === 'Transient' || ev.transientBounce === true;
			if (type === 'email.delivery' || ev.deliveredAt) return { id, status: st.DELIVERED, message: null };
			if (type === 'email.complaint' || ev.complainedAt) return { id, status: st.COMPLAINED, message: null };
			if (type === 'email.bounce' || ev.bouncedAt || ev.bounceType) {
				return softBounce
					? { id, status: st.DELAYED, message: null }
					: { id, status: st.BOUNCED, message: JSON.stringify({ bounceType: ev.bounceType || 'Permanent' }) };
			}
			if (type === 'email.sent') return { id, status: st.SENT, message: null };
			return null; // open/click 等不回写状态
		}
		if (provider === 'ahasend') {
			const type = body.type || '';
			const id = body.data?.id || '';
			if (!id) return null;
			if (type === 'message.delivered') return { id, status: st.DELIVERED, message: null };
			if (type === 'message.bounced') return { id, status: st.BOUNCED, message: JSON.stringify(body.data?.delivery_attempt || body.data || {}) };
			if (type === 'message.complained' || type === 'message.suppressed') return { id, status: st.COMPLAINED, message: null };
			if (type === 'message.transient_error') return { id, status: st.DELAYED, message: null };
			if (type === 'message.failed') return { id, status: st.FAILED, message: body.data?.classification || null };
			if (type === 'message.reception') return { id, status: st.SENT, message: null };
			return null;
		}
		return null;
	},

	// D3 防重放：svix/webhook id 在 KV 记 10 分钟，重复投递直接忽略
	// （签名时间戳已有 5 分钟容差，窗口覆盖即可；KV 失败不阻断，靠终态防覆盖兜底）
	async seenEvent(c, provider, eventId) {
		if (!eventId) return false;
		const key = `wh_evt:${provider}:${eventId}`;
		try {
			if (await c.env.kv.get(key)) return true;
			await c.env.kv.put(key, '1', { expirationTtl: 600 });
		} catch { /* KV 不可用时放行 */ }
		return false;
	},

	async handle(c, provider, body, eventId = '') {
		if (await this.seenEvent(c, provider, eventId)) {
			return { handled: false, replay: true };
		}
		const event = this.parseEvent(provider, body);
		if (!event) return { handled: false };
		const row = await emailService.updateEmailStatus(c, {
			provider,
			resendEmailId: String(event.id),
			status: event.status,
			message: event.message
		});
		if (!row) {
			console.warn(`[agg-webhook] ${provider}: unknown message id ${event.id}`);
		}
		return { handled: !!row };
	}
};

export default aggWebhookService;
