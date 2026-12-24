import BizError from '../error/biz-error';
import { emailConst, isDel } from '../const/entity-const';
import { encryptSecret, decryptSecret } from '../utils/secret-crypto';
import { validateOutboundWebhookUrl } from './webhook-service';
import { assertCooldown, assertUnderLimit, recordHit, userKey } from '../utils/rate-limit';
import settingService from './setting-service';
import domainUtils from '../utils/domain-uitls';

// 通知集成（2026-12-24）：Web Push（PWA/VAPID）+ Bark/ntfy + 企业微信/飞书/钉钉 Webhook。
// - 统一偏好（新邮件/验证码/无人收件开关 + 验证码脱敏）存 fork_setting: notify_pref:<userId>。
// - 渠道配置整包 AES-GCM 加密存 notify_channel.config_enc，接口只回 configured + 掩码。
// - VAPID 密钥对首次使用时生成：公钥存 fork_setting 明文（本就下发浏览器），
//   私钥 encryptSecret('vapid-private') 加密存 fork_setting，不进 wrangler.toml/代码库。
// - 入站规则执行后由 email.js 调用 pushEmail，内部全捕获，失败不影响收信。

export const CHANNELS = ['bark', 'ntfy', 'wecom', 'feishu', 'dingtalk'];
const OFFICIAL_HOSTS = {
	wecom: ['qyapi.weixin.qq.com'],
	feishu: ['open.feishu.cn', 'open.larksuite.com'],
	dingtalk: ['oapi.dingtalk.com']
};
const DEFAULT_PREF = { pushNormal: 1, pushCode: 1, pushNoone: 0, codeMask: 0 };
const enc = new TextEncoder();
const dec = new TextDecoder();

function nowStr() { return new Date().toISOString().slice(0, 19).replace('T', ' '); }
function b64url(buf) {
	const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
	let s = '';
	for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(str) {
	const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
	const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
	return Uint8Array.from(atob(s + pad), ch => ch.charCodeAt(0));
}
function concatBytes(...parts) {
	const total = parts.reduce((n, p) => n + p.length, 0);
	const out = new Uint8Array(total);
	let off = 0;
	for (const p of parts) { out.set(p, off); off += p.length; }
	return out;
}
async function hkdf(ikm, salt, info, length) {
	const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
	return new Uint8Array(await crypto.subtle.deriveBits(
		{ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

async function forkGet(c, key) {
	try {
		const row = await c.env.db.prepare(`SELECT value FROM fork_setting WHERE key=?`).bind(key).first();
		return row?.value ?? null;
	} catch { return null; }
}
async function forkSet(c, key, value) {
	await c.env.db.prepare(`CREATE TABLE IF NOT EXISTS fork_setting (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`).run();
	await c.env.db.prepare(`INSERT INTO fork_setting (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`)
		.bind(key, String(value)).run();
}

// ---------- VAPID ----------
let vapidCache = null;
async function getVapid(c, create = true) {
	if (vapidCache) return vapidCache;
	let pub = await forkGet(c, 'vapid_public_key');
	let privEnc = await forkGet(c, 'vapid_private_key_enc');
	if ((!pub || !privEnc) && create) {
		const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
		const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
		const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
		pub = b64url(rawPub);
		privEnc = await encryptSecret(c, jwk.d, 'vapid-private');
		await forkSet(c, 'vapid_public_key', pub);
		await forkSet(c, 'vapid_private_key_enc', privEnc);
	}
	if (!pub || !privEnc) return null;
	const d = await decryptSecret(c, privEnc, 'vapid-private').catch(() => null);
	if (!d) return null;
	vapidCache = { publicKey: pub, privateD: d };
	return vapidCache;
}

async function vapidJwt(c, endpoint) {
	const vapid = await getVapid(c);
	if (!vapid) throw new BizError('Web Push 尚未初始化');
	const aud = new URL(endpoint).origin;
	const pubBytes = b64urlDecode(vapid.publicKey);
	const header = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
	const payload = b64url(enc.encode(JSON.stringify({
		aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600,
		sub: 'mailto:admin@' + (Array.isArray(c.env.domain) ? c.env.domain[0] : 'localhost')
	})));
	const signingInput = `${header}.${payload}`;
	const key = await crypto.subtle.importKey('jwk', {
		kty: 'EC', crv: 'P-256', d: vapid.privateD,
		x: b64url(pubBytes.slice(1, 33)), y: b64url(pubBytes.slice(33, 65))
	}, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
	const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(signingInput));
	return { jwt: `${signingInput}.${b64url(sig)}`, publicKey: vapid.publicKey };
}

// RFC 8291 aes128gcm 载荷加密
async function encryptPushPayload(sub, plaintext) {
	const uaPublic = b64urlDecode(sub.p256dh);
	const authSecret = b64urlDecode(sub.auth);
	const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
	const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
	const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
	const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits(
		{ name: 'ECDH', public: uaKey }, pair.privateKey, 256));
	const keyInfo = concatBytes(enc.encode('WebPush: info\0'), uaPublic, asPublic);
	const ikm = await hkdf(ecdhSecret, authSecret, keyInfo, 32);
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const cek = await hkdf(ikm, salt, enc.encode('Content-Encoding: aes128gcm\0'), 16);
	const nonce = await hkdf(ikm, salt, enc.encode('Content-Encoding: nonce\0'), 12);
	const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
	const padded = concatBytes(enc.encode(plaintext), new Uint8Array([2]));
	const cipher = new Uint8Array(await crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv: nonce, tagLength: 128 }, aesKey, padded));
	const rs = new Uint8Array(4);
	new DataView(rs.buffer).setUint32(0, 4096);
	return concatBytes(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

// redirect 用 'manual'：Workers 未开 fetch_redirect_error 时 'error' 直接抛错；
// 推送端点 3xx 不跟随，下方 !res.ok 视为发送失败。
async function sendWebPush(c, sub, payloadObj) {
	const { jwt, publicKey } = await vapidJwt(c, sub.endpoint);
	const body = await encryptPushPayload(sub, JSON.stringify(payloadObj));
	const res = await fetch(sub.endpoint, {
		method: 'POST',
		headers: {
			'Authorization': `vapid t=${jwt}, k=${publicKey}`,
			'Content-Encoding': 'aes128gcm',
			'Content-Type': 'application/octet-stream',
			'TTL': '86400',
			'Urgency': 'high'
		},
		body,
		redirect: 'manual',
		signal: AbortSignal.timeout(10000)
	});
	if (res.status === 404 || res.status === 410) return { gone: true, status: res.status };
	if (!res.ok) throw new BizError(`Web Push 发送失败（HTTP ${res.status}）`);
	return { ok: true, status: res.status };
}

// ---------- 渠道配置校验 ----------
function cleanConfig(channel, input, existing = {}) {
	const cfg = { ...existing };
	const pick = (key, max = 1024) => {
		const v = String(input?.[key] ?? '').trim();
		if (v) cfg[key] = v.slice(0, max);
	};
	if (channel === 'bark') {
		pick('server'); pick('key', 256);
		cfg.server = (cfg.server || 'https://api.day.app').replace(/\/+$/, '');
		if (!validateOutboundWebhookUrl(cfg.server)) throw new BizError('Bark 服务器地址不合法（需 HTTPS 且非内网）');
		if (!cfg.key) throw new BizError('请填写 Bark Key');
	} else if (channel === 'ntfy') {
		pick('server'); pick('topic', 128); pick('token', 256);
		cfg.server = (cfg.server || 'https://ntfy.sh').replace(/\/+$/, '');
		if (!validateOutboundWebhookUrl(cfg.server)) throw new BizError('ntfy 服务器地址不合法（需 HTTPS 且非内网）');
		if (!cfg.topic || !/^[A-Za-z0-9_-]{1,64}$/.test(cfg.topic)) throw new BizError('ntfy 主题格式不对（字母/数字/-/_，1-64 位）');
	} else {
		pick('webhook'); pick('secret', 256);
		const url = validateOutboundWebhookUrl(cfg.webhook);
		if (!url) throw new BizError('Webhook 地址不合法（需 HTTPS 且非内网）');
		const host = new URL(url).hostname.toLowerCase();
		if (!OFFICIAL_HOSTS[channel].includes(host)) {
			throw new BizError(`Webhook 域名应为官方地址（${OFFICIAL_HOSTS[channel].join(' / ')}）`);
		}
		cfg.webhook = url;
	}
	return cfg;
}

function maskOf(channel, cfg) {
	if (channel === 'bark') return `${new URL(cfg.server).host} · Key ${String(cfg.key).slice(0, 3)}******`;
	if (channel === 'ntfy') return `${new URL(cfg.server).host}/${cfg.topic}`;
	const u = new URL(cfg.webhook);
	return `${u.host}${u.pathname.slice(0, 24)}…******`;
}

async function postJson(url, body, headers = {}) {
	const res = await fetch(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', ...headers },
		body: typeof body === 'string' ? body : JSON.stringify(body),
		redirect: 'manual',
		signal: AbortSignal.timeout(10000)
	});
	const text = (await res.text().catch(() => '')).slice(0, 512);
	if (!res.ok) throw new BizError(`推送失败（HTTP ${res.status}）${text ? '：' + text.slice(0, 120) : ''}`);
	return text;
}

async function sendChannel(channel, cfg, msg) {
	const text = `${msg.title}\n${msg.body}${msg.url ? '\n' + msg.url : ''}`;
	if (channel === 'bark') {
		await postJson(`${cfg.server}/${encodeURIComponent(cfg.key)}`, {
			title: msg.title, body: msg.body, group: '驰骋邮箱', url: msg.url || undefined
		});
	} else if (channel === 'ntfy') {
		const headers = { 'Title': '=?UTF-8?B?' + btoa(String.fromCharCode(...enc.encode(msg.title))) + '?=', 'Tags': 'email' };
		if (msg.url) headers['Click'] = msg.url;
		if (cfg.token) headers['Authorization'] = `Bearer ${cfg.token}`;
		await postJson(`${cfg.server}/${encodeURIComponent(cfg.topic)}`, msg.body, headers);
	} else if (channel === 'wecom') {
		const r = JSON.parse(await postJson(cfg.webhook, { msgtype: 'text', text: { content: text.slice(0, 2000) } }) || '{}');
		if (r.errcode) throw new BizError(`企业微信推送失败：${r.errmsg || r.errcode}`);
	} else if (channel === 'feishu') {
		const r = JSON.parse(await postJson(cfg.webhook, { msg_type: 'text', content: { text: text.slice(0, 4000) } }) || '{}');
		if (r.code) throw new BizError(`飞书推送失败：${r.msg || r.code}`);
	} else if (channel === 'dingtalk') {
		let url = cfg.webhook;
		if (cfg.secret) {
			const ts = Date.now();
			const key = await crypto.subtle.importKey('raw', enc.encode(cfg.secret),
				{ name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
			const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`${ts}\n${cfg.secret}`));
			url += `${url.includes('?') ? '&' : '?'}timestamp=${ts}&sign=${encodeURIComponent(btoa(String.fromCharCode(...new Uint8Array(sig))))}`;
		}
		const r = JSON.parse(await postJson(url, { msgtype: 'text', text: { content: text.slice(0, 4000) } }) || '{}');
		if (r.errcode) throw new BizError(`钉钉推送失败：${r.errmsg || r.errcode}`);
	}
}

const notifyChannelService = {

	async getPref(c, userId) {
		const raw = await forkGet(c, `notify_pref:${userId}`);
		try { return { ...DEFAULT_PREF, ...(raw ? JSON.parse(raw) : {}) }; }
		catch { return { ...DEFAULT_PREF }; }
	},

	async savePref(c, params, userId) {
		const pref = { ...await this.getPref(c, userId) };
		for (const k of ['pushNormal', 'pushCode', 'pushNoone', 'codeMask']) {
			if (params?.[k] !== undefined) pref[k] = Number(params[k]) ? 1 : 0;
		}
		await forkSet(c, `notify_pref:${userId}`, JSON.stringify(pref));
		return pref;
	},

	async getChannelRow(c, userId, channel) {
		return c.env.db.prepare(`SELECT * FROM notify_channel WHERE user_id=? AND channel=?`)
			.bind(userId, channel).first().catch(() => null);
	},

	async decryptConfig(c, row) {
		if (!row) return null;
		const plain = await decryptSecret(c, row.config_enc, 'notify-channel').catch(() => null);
		if (!plain) return null;
		try { return JSON.parse(plain); } catch { return null; }
	},

	async list(c, userId) {
		const rows = (await c.env.db.prepare(`SELECT * FROM notify_channel WHERE user_id=?`).bind(userId).all().catch(() => ({ results: [] }))).results || [];
		const channels = CHANNELS.map(ch => {
			const row = rows.find(r => r.channel === ch);
			return row
				? { channel: ch, configured: true, enabled: row.enabled, mask: row.mask || '', lastError: row.last_error || '' }
				: { channel: ch, configured: false, enabled: 0, mask: '', lastError: '' };
		});
		const subs = (await c.env.db.prepare(
			`SELECT sub_id, endpoint, ua, create_time FROM webpush_subscription WHERE user_id=? ORDER BY sub_id`)
			.bind(userId).all().catch(() => ({ results: [] }))).results || [];
		const vapid = await getVapid(c);
		return {
			pref: await this.getPref(c, userId),
			channels,
			webpush: {
				vapidPublicKey: vapid?.publicKey || '',
				subscriptions: subs.map(s => ({
					id: s.sub_id, ua: s.ua || '', createTime: s.create_time,
					endpointHost: (() => { try { return new URL(s.endpoint).host; } catch { return ''; } })()
				}))
			}
		};
	},

	async saveChannel(c, params, userId) {
		const channel = String(params?.channel || '');
		if (!CHANNELS.includes(channel)) throw new BizError('渠道不合法');
		const existingRow = await this.getChannelRow(c, userId, channel);
		const existing = await this.decryptConfig(c, existingRow) || {};
		const cfg = cleanConfig(channel, params?.config || {}, existing);
		const enabled = params?.enabled === undefined ? (existingRow ? existingRow.enabled : 1) : (Number(params.enabled) ? 1 : 0);
		const configEnc = await encryptSecret(c, JSON.stringify(cfg), 'notify-channel');
		await c.env.db.prepare(
			`INSERT INTO notify_channel (user_id, channel, config_enc, mask, enabled, last_error, update_time)
			 VALUES (?,?,?,?,?,'',?)
			 ON CONFLICT(user_id, channel) DO UPDATE SET config_enc=excluded.config_enc, mask=excluded.mask,
			 enabled=excluded.enabled, last_error='', update_time=excluded.update_time`)
			.bind(userId, channel, configEnc, maskOf(channel, cfg), enabled, nowStr()).run();
		return { channel, configured: true, enabled, mask: maskOf(channel, cfg) };
	},

	async toggleChannel(c, params, userId) {
		const channel = String(params?.channel || '');
		if (!CHANNELS.includes(channel)) throw new BizError('渠道不合法');
		const row = await this.getChannelRow(c, userId, channel);
		if (!row) throw new BizError('该渠道尚未配置');
		const enabled = Number(params?.enabled) ? 1 : 0;
		await c.env.db.prepare(`UPDATE notify_channel SET enabled=?, update_time=? WHERE user_id=? AND channel=?`)
			.bind(enabled, nowStr(), userId, channel).run();
		return { channel, configured: true, enabled, mask: row.mask || '' };
	},

	async deleteChannel(c, params, userId) {
		const channel = String(params?.channel || '');
		if (!CHANNELS.includes(channel)) throw new BizError('渠道不合法');
		const r = await c.env.db.prepare(`DELETE FROM notify_channel WHERE user_id=? AND channel=?`)
			.bind(userId, channel).run();
		return { count: r.meta?.changes ?? 0 };
	},

	async testChannel(c, params, userId) {
		const channel = String(params?.channel || '');
		if (!CHANNELS.includes(channel)) throw new BizError('渠道不合法');
		await assertCooldown(c, `rl:notify-test:${userId}:${channel}`, 10, '测试推送过于频繁，请 10 秒后再试');
		const row = await this.getChannelRow(c, userId, channel);
		const stored = await this.decryptConfig(c, row);
		const hasInput = params?.config && Object.values(params.config).some(v => String(v || '').trim());
		if (!stored && !hasInput) throw new BizError('该渠道尚未配置，请先填写并保存');
		const cfg = cleanConfig(channel, params?.config || {}, stored || {});
		await sendChannel(channel, cfg, {
			title: '驰骋邮箱测试推送', body: '通知渠道配置成功 ✅', url: ''
		});
		return { sent: 1 };
	},

	// ---------- Web Push 订阅 ----------
	async subscribe(c, params, userId) {
		const sub = params?.subscription || {};
		const endpoint = String(sub.endpoint || '').trim();
		const p256dh = String(sub.keys?.p256dh || '').trim();
		const auth = String(sub.keys?.auth || '').trim();
		const url = validateOutboundWebhookUrl(endpoint);
		if (!url) throw new BizError('订阅 endpoint 不合法');
		if (b64urlDecode(p256dh).length !== 65 || b64urlDecode(auth).length < 16) {
			throw new BizError('订阅密钥不合法');
		}
		const count = await c.env.db.prepare(`SELECT COUNT(*) AS n FROM webpush_subscription WHERE user_id=?`)
			.bind(userId).first().catch(() => ({ n: 0 }));
		const existing = await c.env.db.prepare(`SELECT sub_id, user_id FROM webpush_subscription WHERE endpoint=?`)
			.bind(endpoint).first().catch(() => null);
		if (!existing && Number(count?.n || 0) >= 10) throw new BizError('订阅设备已达上限（10 台），请先移除旧设备');
		const ua = String(params?.ua || '').slice(0, 200);
		await c.env.db.prepare(
			`INSERT INTO webpush_subscription (user_id, endpoint, p256dh, auth, ua, update_time)
			 VALUES (?,?,?,?,?,?)
			 ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, p256dh=excluded.p256dh,
			 auth=excluded.auth, ua=excluded.ua, fail_count=0, update_time=excluded.update_time`)
			.bind(userId, endpoint, p256dh, auth, ua, nowStr()).run();
		return { subscribed: true };
	},

	async unsubscribe(c, params, userId) {
		let r;
		if (params?.id) {
			r = await c.env.db.prepare(`DELETE FROM webpush_subscription WHERE sub_id=? AND user_id=?`)
				.bind(Number(params.id), userId).run();
		} else if (params?.endpoint) {
			r = await c.env.db.prepare(`DELETE FROM webpush_subscription WHERE endpoint=? AND user_id=?`)
				.bind(String(params.endpoint), userId).run();
		} else throw new BizError('缺少订阅标识');
		return { count: r.meta?.changes ?? 0 };
	},

	async testWebPush(c, userId) {
		await assertCooldown(c, `rl:webpush-test:${userId}`, 10, '测试推送过于频繁，请 10 秒后再试');
		const subs = (await c.env.db.prepare(`SELECT * FROM webpush_subscription WHERE user_id=?`)
			.bind(userId).all().catch(() => ({ results: [] }))).results || [];
		if (!subs.length) throw new BizError('尚未订阅 Web Push，请先在本设备开启');
		let sent = 0;
		const errors = [];
		for (const sub of subs) {
			try {
				const r = await sendWebPush(c, sub, {
					title: '驰骋邮箱测试推送', body: 'Web Push 配置成功 ✅', url: '/inbox', tag: 'test'
				});
				if (r.gone) await this.removeSub(c, sub.sub_id);
				else sent++;
			} catch (e) { errors.push(e.message); }
		}
		if (!sent) throw new BizError(errors[0] || 'Web Push 发送失败');
		return { sent };
	},

	async removeSub(c, subId) {
		await c.env.db.prepare(`DELETE FROM webpush_subscription WHERE sub_id=?`).bind(subId).run().catch(() => {});
	},

	// ---------- 入站推送编排 ----------
	async pushEmail(c, emailRow) {
		try {
			if (!emailRow || emailRow.isDel === isDel.DELETE) return;
			if (emailRow.folder === emailConst.folder.SPAM) return; // 垃圾邮件不推新渠道（TG 有独立开关）
			const isNoone = emailRow.status === emailConst.status.NOONE;
			let userId = Number(emailRow.userId || 0);
			if (isNoone) {
				// 无人收件归管理员：推 env.admin 账号的渠道（其偏好 pushNoone 控制）
				const admin = await c.env.db.prepare(`SELECT user_id FROM user WHERE email=? AND is_del=0`)
					.bind(c.env.admin || '').first().catch(() => null);
				userId = Number(admin?.user_id || 0);
				if (!userId) return;
			}
			if (!userId) return;
			const owner = await c.env.db.prepare(`SELECT status, is_del FROM user WHERE user_id=?`)
				.bind(userId).first().catch(() => null);
			if (!owner || owner.is_del || Number(owner.status) !== 0) return; // 禁用/已删用户不推送
			const pref = await this.getPref(c, userId);
			const code = String(emailRow.code || '');
			if (isNoone) { if (!pref.pushNoone) return; }
			else if (code) { if (!pref.pushCode && !pref.pushNormal) return; }
			else if (!pref.pushNormal) return;

			// 限速防刷：每用户每小时 120 条新渠道推送
			const rlKey = userKey('notify-push', userId);
			const { count } = await recordHit(c, rlKey, 3600);
			if (count > 120) return;

			const showCode = code && pref.pushCode;
			const codeText = showCode ? (pref.codeMask ? code.replace(/.(?=.{2})/g, '*') : code) : '';
			const subject = String(emailRow.subject || '(无主题)').slice(0, 120);
			const from = emailRow.name ? `${emailRow.name} <${emailRow.sendEmail || ''}>` : (emailRow.sendEmail || '');
			const snippet = String(emailRow.text || '').replace(/\s+/g, ' ').trim().slice(0, 160);
			const title = codeText ? `验证码 ${codeText}` : (isNoone ? `无人收件：${subject}` : subject);
			const body = [from && `发件人：${from}`, emailRow.toEmail && `收件：${emailRow.toEmail}`,
				!codeText && snippet].filter(Boolean).join('\n');
			const path = `${isNoone ? '/noone' : '/inbox'}/messages?emailId=${emailRow.emailId}`;
			let origin = '';
			try {
				const setting = await settingService.query(c);
				origin = setting.customDomain ? domainUtils.toOssDomain(setting.customDomain) : '';
			} catch { /* 用相对路径 */ }
			if (!origin) {
				const domains = Array.isArray(c.env.domain) ? c.env.domain : [];
				if (domains[0]) origin = `https://mail.${domains[0]}`;
			}
			const msg = { title, body, url: origin ? origin + path : path };

			// Web Push（多设备）
			const subs = (await c.env.db.prepare(`SELECT * FROM webpush_subscription WHERE user_id=?`)
				.bind(userId).all().catch(() => ({ results: [] }))).results || [];
			await Promise.all(subs.map(async sub => {
				try {
					const r = await sendWebPush(c, sub, { ...msg, url: path, tag: `mail-${emailRow.emailId}` });
					if (r.gone) await this.removeSub(c, sub.sub_id);
				} catch (e) { console.warn('[notify] webpush 失败:', e.message); }
			}));

			// 其它渠道
			const rows = (await c.env.db.prepare(
				`SELECT * FROM notify_channel WHERE user_id=? AND enabled=1`).bind(userId).all()
				.catch(() => ({ results: [] }))).results || [];
			await Promise.all(rows.map(async row => {
				try {
					const cfg = await this.decryptConfig(c, row);
					if (!cfg) throw new BizError('配置无法解密，请重新保存');
					await sendChannel(row.channel, cfg, msg);
					if (row.last_error) {
						await c.env.db.prepare(`UPDATE notify_channel SET last_error='' WHERE channel_id=?`)
							.bind(row.channel_id).run().catch(() => {});
					}
				} catch (e) {
					console.warn(`[notify] ${row.channel} 推送失败:`, e.message);
					await c.env.db.prepare(`UPDATE notify_channel SET last_error=? WHERE channel_id=?`)
						.bind(String(e.message).slice(0, 200), row.channel_id).run().catch(() => {});
				}
			}));
		} catch (e) {
			console.error('[notify] 推送编排异常:', e.message);
		}
	}
};

export default notifyChannelService;
export { encryptPushPayload, b64url, b64urlDecode };
