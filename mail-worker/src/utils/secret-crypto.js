// 批次 C：发信渠道 API Key / webhook secret 的 AES-GCM 加密存储。
// 密钥由 jwt_secret 经 PBKDF2 派生（与批次 B TG 绑定同做法，盐不同做域隔离）。
// jwt_secret 变更后旧密文无法解密，需在邮箱设置里重新填写各渠道 Key。

const enc = new TextEncoder();
const dec = new TextDecoder();

let cachedKey = null;
let cachedSecret = null;

async function getKey(c) {
	const secret = String(c.env.jwt_secret || 'cloud-mail');
	if (cachedKey && cachedSecret === secret) return cachedKey;
	const material = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
	cachedKey = await crypto.subtle.deriveKey(
		{ name: 'PBKDF2', salt: enc.encode('cloud-mail/send-providers'), iterations: 50000, hash: 'SHA-256' },
		material,
		{ name: 'AES-GCM', length: 256 },
		false,
		['encrypt', 'decrypt']
	);
	cachedSecret = secret;
	return cachedKey;
}

export async function encryptSecret(c, plain) {
	const key = await getKey(c);
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(String(plain)));
	const buf = new Uint8Array(iv.length + cipher.byteLength);
	buf.set(iv, 0);
	buf.set(new Uint8Array(cipher), iv.length);
	let binary = '';
	for (let i = 0; i < buf.length; i += 0x8000) {
		binary += String.fromCharCode(...buf.subarray(i, i + 0x8000));
	}
	return 'v1:' + btoa(binary);
}

export async function decryptSecret(c, cipherText) {
	if (!cipherText) return null;
	const raw = String(cipherText).startsWith('v1:') ? String(cipherText).slice(3) : String(cipherText);
	const bytes = Uint8Array.from(atob(raw), ch => ch.charCodeAt(0));
	const iv = bytes.slice(0, 12);
	const data = bytes.slice(12);
	const key = await getKey(c);
	const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
	return dec.decode(plain);
}

// 掩码：只保留可辨认前缀，永不下发明文。短 key 只显示 ******。
export function maskSecret(value) {
	const v = String(value || '');
	if (!v) return '';
	if (v.length <= 8) return '******';
	return `${v.slice(0, Math.min(12, v.length - 4))}******`;
}

export function isMaskedSecret(value) {
	return typeof value === 'string' && value.includes('******');
}

// 常量时间比较（webhook secret 校验）
export function safeEqual(a, b) {
	const x = String(a || '');
	const y = String(b || '');
	if (!x || x.length !== y.length) return false;
	let diff = 0;
	for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
	return diff === 0;
}
