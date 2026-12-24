// 批次 C：发信渠道 API Key / webhook secret 的 AES-GCM 加密存储。
// 安全修复第3批 D6：
// - 主密钥强制高熵、禁公开回退（见 master-key.js），缺失/弱时拒绝加解密。
// - v2 格式：HKDF 按用途（purpose）分钥 + AES-GCM AAD 绑定用途，
//   密文被挪到其他字段/用途无法解密。格式 'v2:' + b64(iv+cipher)。
// - 双读兼容：v1（PBKDF2 固定盐、无 AAD）与无前缀旧密文仍可解密，
//   下次写入自动升级为 v2；已加密存量数据不丢失。
// jwt_secret 变更后旧密文无法解密，需在邮箱设置里重新填写各渠道 Key。

import { assertStrongMasterSecret } from './master-key';

const enc = new TextEncoder();
const dec = new TextDecoder();

const keyCache = new Map();

function b64encode(buf) {
	let binary = '';
	for (let i = 0; i < buf.length; i += 0x8000) {
		binary += String.fromCharCode(...buf.subarray(i, i + 0x8000));
	}
	return btoa(binary);
}

// v2：HKDF 分钥，info 绑定用途
async function getKeyV2(c, purpose) {
	const secret = assertStrongMasterSecret(c);
	const cacheKey = `v2:${purpose}:${secret}`;
	if (keyCache.has(cacheKey)) return keyCache.get(cacheKey);
	const material = await crypto.subtle.importKey('raw', enc.encode(secret), 'HKDF', false, ['deriveKey']);
	const key = await crypto.subtle.deriveKey(
		{ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('cloud-mail/secret-v2'), info: enc.encode(String(purpose || 'secret')) },
		material,
		{ name: 'AES-GCM', length: 256 },
		false,
		['encrypt', 'decrypt']
	);
	keyCache.set(cacheKey, key);
	return key;
}

// v1 旧钥（仅解密存量）：PBKDF2 固定盐
async function getKeyV1(c) {
	const secret = assertStrongMasterSecret(c);
	const cacheKey = `v1:${secret}`;
	if (keyCache.has(cacheKey)) return keyCache.get(cacheKey);
	const material = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
	const key = await crypto.subtle.deriveKey(
		{ name: 'PBKDF2', salt: enc.encode('cloud-mail/send-providers'), iterations: 50000, hash: 'SHA-256' },
		material,
		{ name: 'AES-GCM', length: 256 },
		false,
		['encrypt', 'decrypt']
	);
	keyCache.set(cacheKey, key);
	return key;
}

export async function encryptSecret(c, plain, purpose = 'secret') {
	const key = await getKeyV2(c, purpose);
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const cipher = await crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv, additionalData: enc.encode(String(purpose || 'secret')) },
		key, enc.encode(String(plain))
	);
	const buf = new Uint8Array(iv.length + cipher.byteLength);
	buf.set(iv, 0);
	buf.set(new Uint8Array(cipher), iv.length);
	return 'v2:' + b64encode(buf);
}

export async function decryptSecret(c, cipherText, purpose = 'secret') {
	if (!cipherText) return null;
	const text = String(cipherText);
	if (text.startsWith('v2:')) {
		const bytes = Uint8Array.from(atob(text.slice(3)), ch => ch.charCodeAt(0));
		const key = await getKeyV2(c, purpose);
		const plain = await crypto.subtle.decrypt(
			{ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: enc.encode(String(purpose || 'secret')) },
			key, bytes.slice(12)
		);
		return dec.decode(plain);
	}
	// 双读：v1 前缀或无前缀旧密文
	const raw = text.startsWith('v1:') ? text.slice(3) : text;
	const bytes = Uint8Array.from(atob(raw), ch => ch.charCodeAt(0));
	const key = await getKeyV1(c);
	const plain = await crypto.subtle.decrypt(
		{ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12)
	);
	return dec.decode(plain);
}

export function isLegacyCipher(cipherText) {
	return !!cipherText && !String(cipherText).startsWith('v2:');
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
