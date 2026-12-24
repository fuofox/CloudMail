// 安全修复第3批 D6：主密钥（jwt_secret）强制高熵、禁公开回退。
// - 缺失/弱/公开默认值时，敏感加密与签名操作明确拒绝（抛 BizError 503），
//   不再回退到 'cloud-mail' 等公开字符串派生密钥。
// - 普通登录/收信不走本模块的强校验（JWT 签发沿用原值），避免主密钥
//   配置异常时锁死整个邮局；但加密存储的 secret 将不可用并明确报错。
// - 生产已配置高熵 jwt_secret 时本校验恒通过，不改变其值。
import BizError from '../error/biz-error';

const PUBLIC_FALLBACKS = new Set([
	'', 'cloud-mail', 'cloudmail', 'secret', 'jwt_secret', 'jwt-secret',
	'change-me', 'changeme', 'password', '123456', '12345678', 'default',
	'your-secret', 'your_jwt_secret', 'example', 'test'
]);

export function masterSecret(c) {
	return String(c?.env?.CLOUD_MAIL_MASTER_SECRET ?? c?.env?.jwt_secret ?? '');
}

// 高熵判定：长度 ≥32、非公开默认值、字符多样性足够（防 'aaaa…'/重复模式）。
export function isStrongMasterSecret(secret) {
	const s = String(secret ?? '');
	if (s.length < 32) return false;
	if (PUBLIC_FALLBACKS.has(s.toLowerCase())) return false;
	const distinct = new Set(s).size;
	if (distinct < 12) return false;
	// 香农熵粗估 ≥ 96 bit（32 位随机 hex/base64 均可达；自然语言长句通常达不到）
	const freq = new Map();
	for (const ch of s) freq.set(ch, (freq.get(ch) || 0) + 1);
	let entropy = 0;
	for (const n of freq.values()) {
		const p = n / s.length;
		entropy -= p * Math.log2(p);
	}
	return entropy * s.length >= 96;
}

export function assertStrongMasterSecret(c) {
	const secret = masterSecret(c);
	if (!isStrongMasterSecret(secret)) {
		throw new BizError(
			'主密钥 jwt_secret 未配置或强度不足（需 ≥32 位高熵随机串），已拒绝敏感加密/签名操作；请在部署配置中设置强随机 jwt_secret 后重试',
			503
		);
	}
	return secret;
}
