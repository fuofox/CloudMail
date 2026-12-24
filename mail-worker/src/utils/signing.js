// 安全修复第2批 A9/B6：HMAC-SHA256 签名 URL（图片代理 + 附件下载）。
// 密钥由 jwt_secret 按用途标签派生（域分离），jwt_secret 变更后旧签名失效，
// 重新打开邮件即重新签发，不影响存量数据。
import { assertStrongMasterSecret, isStrongMasterSecret, masterSecret } from './master-key';
const enc = new TextEncoder();
const keyCache = new Map();

export const PROXY_SIGN_TTL_SEC = 7 * 24 * 3600;
export const OSS_SIGN_TTL_SEC = 7 * 24 * 3600;

function b64url(buf) {
	return btoa(String.fromCharCode(...new Uint8Array(buf)))
		.replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function hmacKey(c, label) {
	const secret = assertStrongMasterSecret(c);
	const cacheKey = `${label}:${secret}`;
	if (keyCache.has(cacheKey)) return keyCache.get(cacheKey);
	const material = await crypto.subtle.importKey('raw', enc.encode(secret), 'HKDF', false, ['deriveKey']);
	const key = await crypto.subtle.deriveKey(
		{ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('cloud-mail/signing'), info: enc.encode(label) },
		material, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']
	);
	keyCache.set(cacheKey, key);
	return key;
}

async function sign(c, label, payload) {
	const key = await hmacKey(c, label);
	const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
	return b64url(sig).slice(0, 43);
}

function safeEqual(a, b) {
	if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}

function freshExp(exp) {
	const n = Number(exp);
	const now = Math.floor(Date.now() / 1000);
	// 过期或远期（>30 天，防伪造超长有效期）一律拒绝
	return Number.isInteger(n) && n > now && n <= now + 30 * 24 * 3600;
}

// ---- A9 图片代理：签名绑定 emailId + url + 过期 ----
export async function proxySignParams(c, emailId, url) {
	const exp = Math.floor(Date.now() / 1000) + PROXY_SIGN_TTL_SEC;
	const sig = await sign(c, 'proxy', `${emailId}\n${url}\n${exp}`);
	return { exp, sig };
}

export async function signedProxyPath(c, emailId, url) {
	const { exp, sig } = await proxySignParams(c, emailId, url);
	return '/proxy?' + new URLSearchParams({ url, emailId: String(emailId), exp: String(exp), sig });
}

export async function verifyProxySign(c, emailId, url, exp, sig) {
	if (!isStrongMasterSecret(masterSecret(c))) return false;
	if (!freshExp(exp) || !sig) return false;
	const expect = await sign(c, 'proxy', `${emailId}\n${url}\n${Number(exp)}`);
	return safeEqual(expect, String(sig));
}

// ---- B6 附件：签名绑定对象 key + 过期 ----
export async function signedOssPath(c, key) {
	const exp = Math.floor(Date.now() / 1000) + OSS_SIGN_TTL_SEC;
	const sig = await sign(c, 'oss', `${key}\n${exp}`);
	return `/oss/${key}?exp=${exp}&sig=${sig}`;
}

export async function verifyOssSign(c, key, exp, sig) {
	if (!isStrongMasterSecret(masterSecret(c))) return false;
	if (!freshExp(exp) || !sig) return false;
	const expect = await sign(c, 'oss', `${key}\n${Number(exp)}`);
	return safeEqual(expect, String(sig));
}
