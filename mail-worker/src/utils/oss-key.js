// 安全修复 A1：/oss 匿名读只允许合法对象前缀，拒绝 KV 保留键
// （setting:/auth-uid:/public_key: 等含冒号的键曾可经 KV 后端匿名读出）。
// 合法对象：附件 attachments/、静态/背景 static/、头像 avatar/。
const OSS_PREFIXES = ['attachments/', 'static/', 'avatar/'];

export function normalizeOssKey(rawKey) {
	let key = String(rawKey || '');
	try {
		key = decodeURIComponent(key);
	} catch {
		return null;
	}
	key = key.replace(/^\/+/, '');
	if (!key || key.length > 512) return null;
	if (key.includes(':') || key.includes('\\') || key.includes('\0')) return null;
	if (key.split('/').some(seg => seg === '..' || seg === '.' || seg === '')) return null;
	if (!OSS_PREFIXES.some(p => key.startsWith(p))) return null;
	return key;
}

export function isAllowedOssKey(rawKey) {
	return normalizeOssKey(rawKey) !== null;
}
