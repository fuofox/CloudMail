// 安全修复第3批 D11：邮件头 CRLF 规范化。
// 显示名/主题/Message-ID/附件名在进入任何发信渠道（Resend/Plunk/AhaSend/
// Cloudflare/MIME 转发）前统一剥离 CR/LF 与控制字符，防邮件头注入。

export function stripHeaderControls(value) {
	return String(value ?? '')
		.replace(/[\r\n]+/g, ' ')
		.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

export function cleanDisplayName(value, maxLen = 100) {
	// 去掉可破坏 From: "name" <addr> 结构的字符
	return stripHeaderControls(value).replace(/["<>\\]/g, '').slice(0, maxLen).trim();
}

export function cleanSubject(value, maxLen = 500) {
	return stripHeaderControls(value).slice(0, maxLen);
}

// Message-ID 只保留合法形态 <id@domain> 或裸 id，其余丢弃（不拼进头）
export function cleanMessageId(value) {
	const v = stripHeaderControls(value).replace(/\s/g, '');
	if (!v) return null;
	const m = v.match(/^<?([A-Za-z0-9.!#$%&'*+\-/=?^_`{|}~]+@[A-Za-z0-9.-]+)>?$/)
		|| v.match(/^<?([A-Za-z0-9.!#$%&'*+\-/=?^_`{|}~]+)>?$/);
	if (!m) return null;
	return `<${m[1].slice(0, 255)}>`;
}

export function cleanAttachmentName(value, maxLen = 120) {
	const v = stripHeaderControls(value)
		.replace(/[\\/:*?"<>|]/g, '_')
		.replace(/^\.+/, '')
		.slice(0, maxLen)
		.trim();
	return v || 'attachment';
}

export function cleanContentId(value) {
	const v = stripHeaderControls(value).replace(/^<|>$/g, '').replace(/\s/g, '');
	return /^[A-Za-z0-9._@-]+$/.test(v) ? v.slice(0, 255) : '';
}
