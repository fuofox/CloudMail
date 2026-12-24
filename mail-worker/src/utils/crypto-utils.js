const encoder = new TextEncoder();

// 安全修复第2批 A6：新密码改 PBKDF2-SHA256 慢哈希（10 万次，与 IMAP/MCP
// 应用密码同参数，已在 Workers 实测可用）；旧 SHA-256(salt+password)
// 哈希双验兼容，登录成功后由 login-service 透明升级为 PBKDF2。
// 存储格式：hash 字段存 `pbkdf2$<iterations>$<salt b64url>$<hash b64url>`，
// salt 字段保留同一盐的 b64 形式（旧代码/旧记录兼容，不作 PBKDF2 校验依据）。
const PBKDF2_ITERATIONS = 100000;

function b64url(buf) {
	return btoa(String.fromCharCode(...new Uint8Array(buf)))
		.replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function b64urlDecode(str) {
	str = String(str).replace(/-/g, '+').replace(/_/g, '/');
	while (str.length % 4) str += '=';
	return Uint8Array.from(atob(str), ch => ch.charCodeAt(0));
}
function safeEqualBytes(a, b) {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
	return diff === 0;
}
async function pbkdf2(password, saltBytes, iterations) {
	const material = await crypto.subtle.importKey('raw', encoder.encode(String(password ?? '')), { name: 'PBKDF2' }, false, ['deriveBits']);
	return new Uint8Array(await crypto.subtle.deriveBits(
		{ name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' }, material, 256));
}

const saltHashUtils = {

	generateSalt(length = 16) {
		const array = new Uint8Array(length);
		crypto.getRandomValues(array);
		return btoa(String.fromCharCode(...array));
	},

	async hashPassword(password) {
		const saltBytes = new Uint8Array(16);
		crypto.getRandomValues(saltBytes);
		const bits = await pbkdf2(password, saltBytes, PBKDF2_ITERATIONS);
		return {
			salt: btoa(String.fromCharCode(...saltBytes)),
			hash: `pbkdf2$${PBKDF2_ITERATIONS}$${b64url(saltBytes)}$${b64url(bits)}`
		};
	},

	// 旧格式哈希（仅校验存量记录用，不再生成）
	async genHashPassword(password, salt) {
		const data = encoder.encode(salt + password);
		const hashBuffer = await crypto.subtle.digest('SHA-256', data);
		const hashArray = Array.from(new Uint8Array(hashBuffer));
		return btoa(String.fromCharCode(...hashArray));
	},

	isLegacyHash(storedHash) {
		return !String(storedHash || '').startsWith('pbkdf2$');
	},

	async verifyPassword(inputPassword, salt, storedHash) {
		const stored = String(storedHash || '');
		if (stored.startsWith('pbkdf2$')) {
			try {
				const [, iterStr, saltStr, hashStr] = stored.split('$');
				const iterations = Number(iterStr);
				if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 1000000) return false;
				const bits = await pbkdf2(inputPassword, b64urlDecode(saltStr), iterations);
				return safeEqualBytes(bits, b64urlDecode(hashStr));
			} catch {
				return false;
			}
		}
		// 旧 SHA-256 格式：常量时间比较
		const hash = await this.genHashPassword(inputPassword, salt);
		return safeEqualBytes(encoder.encode(hash), encoder.encode(stored));
	},

	// 账号不存在时跑一次同等成本的校验，消除时序枚举
	async dummyVerify(inputPassword) {
		await pbkdf2(inputPassword, new Uint8Array(16), PBKDF2_ITERATIONS);
		return false;
	},

	genRandomPwd(length = 8) {
		const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
		const buf = new Uint8Array(length);
		let result = '';
		while (result.length < length) {
			crypto.getRandomValues(buf);
			for (const b of buf) {
				if (result.length >= length) break;
				if (b < 256 - (256 % chars.length)) result += chars.charAt(b % chars.length);
			}
		}
		return result;
	}
};

export default saltHashUtils;
