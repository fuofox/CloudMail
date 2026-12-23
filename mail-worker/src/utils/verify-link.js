// AI 批次：验证链接（Magic Link / 确认 / 激活 / 重置）提取。
// 手法借鉴 ashvvvvv/prism-mail（MIT）的可见链接 + 高置信度判定思路，原创实现：
// 收集 HTML 锚点（href+锚文本）与裸 URL，按 URL 关键词/锚文本/主题上下文打分，
// 退订/隐私/条款等链接强排除；分数达阈值才返回，避免把普通营销链接误判为验证链接。

const URL_KEYWORDS = [
	['magic', 5], ['verify', 5], ['verification', 5], ['confirm', 4],
	['activate', 5], ['activation', 5], ['validate', 4], ['reset-password', 5],
	['password-reset', 5], ['reset_password', 5], ['sign-in', 3], ['signin', 3],
	['login-link', 5], ['auth-link', 5], ['invite', 3], ['invitation', 3],
	['email-confirm', 5], ['confirm-email', 5], ['verify-email', 5],
];
const PARAM_KEYWORDS = ['token', 'code', 'key', 'signature', 'sig', 'auth', 'otp', 'magic', 'verify', 'confirm'];
const ANCHOR_KEYWORDS = [
	'验证', '确认邮箱', '确认账户', '确认账号', '激活', '重置密码', '登录链接',
	'免密登录', '一键登录', 'verify', 'confirm your', 'activate', 'reset password',
	'sign in', 'log in', 'magic link', 'complete registration', '完成注册',
];
const SUBJECT_KEYWORDS = [
	'验证', '确认', '激活', '重置', '登录链接', 'verify', 'verification',
	'confirm', 'activate', 'reset', 'magic link', 'sign in',
];
const EXCLUDE_RE = /(unsubscribe|opt[-_]?out|privacy|terms|tos\b|preferences|manage[-_]?subscription|view[-_]?in[-_]?browser|web[-_]?version)/i;
const ASSET_RE = /\.(png|jpe?g|gif|svg|webp|ico|css|js|woff2?)(\?|#|$)/i;

function decodeEntities(s) {
	return String(s || '')
		.replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
		.replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'")
		.replace(/&#x([0-9a-f]+);/gi, (m, h) => {
			try { return String.fromCodePoint(parseInt(h, 16)); } catch { return m; }
		})
		.replace(/&#(\d+);/g, (m, d) => {
			try { return String.fromCodePoint(Number(d)); } catch { return m; }
		});
}

function cleanUrl(raw) {
	let url = decodeEntities(String(raw || '').trim());
	url = url.replace(/[<>"'\s]+$/g, '').replace(/[)\].,;:!?]+$/g, '');
	if (!/^https?:\/\//i.test(url) || url.length > 2048) return '';
	try {
		const u = new URL(url);
		if (!u.hostname.includes('.')) return '';
		return url;
	} catch {
		return '';
	}
}

function stripTags(html) {
	return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function collectLinkCandidates({ subject = '', text = '', html = '' } = {}) {
	const map = new Map();
	const add = (rawUrl, anchor = '') => {
		const url = cleanUrl(rawUrl);
		if (!url) return;
		const prev = map.get(url);
		if (!prev || (anchor && !prev.anchor)) map.set(url, { url, anchor: anchor || prev?.anchor || '' });
	};

	const htmlStr = String(html || '').slice(0, 500000);
	const anchorRe = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a\s*>/gi;
	let m;
	while ((m = anchorRe.exec(htmlStr)) !== null) {
		add(m[1] || m[2] || m[3], stripTags(m[4]).slice(0, 120));
	}
	const bareRe = /https?:\/\/[^\s<>"'()[\]]+/gi;
	for (const src of [String(text || ''), decodeEntities(htmlStr)]) {
		let b;
		while ((b = bareRe.exec(src)) !== null) add(b[0]);
	}
	return [...map.values()];
}

export function scoreVerifyLink(candidate, subject = '') {
	const { url, anchor = '' } = candidate;
	if (EXCLUDE_RE.test(url) || EXCLUDE_RE.test(anchor) || ASSET_RE.test(url)) return -100;
	let score = 0;
	let parsed;
	try { parsed = new URL(url); } catch { return -100; }
	const pathQuery = (parsed.pathname + '?' + parsed.searchParams.toString()).toLowerCase();
	for (const [kw, weight] of URL_KEYWORDS) {
		if (pathQuery.includes(kw)) score += weight;
	}
	for (const key of parsed.searchParams.keys()) {
		if (PARAM_KEYWORDS.includes(key.toLowerCase())) score += 3;
	}
	// 长随机串参数（token 形态）加分
	for (const value of parsed.searchParams.values()) {
		if (/^[A-Za-z0-9_\-.]{16,}$/.test(value)) { score += 2; break; }
	}
	const anchorLower = anchor.toLowerCase();
	for (const kw of ANCHOR_KEYWORDS) {
		if (anchorLower.includes(kw)) { score += 5; break; }
	}
	const subjectLower = String(subject || '').toLowerCase();
	const subjectHit = SUBJECT_KEYWORDS.some(kw => subjectLower.includes(kw));
	if (subjectHit && score > 0) score += 2;
	return score;
}

export function extractVerifyLink({ subject = '', text = '', html = '' } = {}) {
	let best = '';
	let bestScore = 0;
	for (const candidate of collectLinkCandidates({ subject, text, html })) {
		const score = scoreVerifyLink(candidate, subject);
		if (score > bestScore) {
			bestScore = score;
			best = candidate.url;
		}
	}
	// 阈值 5：单个强关键词（verify/activate/magic/reset-password）或锚文本命中即可；
	// 弱信号（sign-in/invite）需叠加 token 参数/主题上下文才达标。
	return bestScore >= 5 ? best : '';
}

export default { extractVerifyLink, collectLinkCandidates, scoreVerifyLink };
