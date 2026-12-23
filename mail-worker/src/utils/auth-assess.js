// fork 新增（第三批）：解析 Authentication-Results，评估 SPF/DKIM/DMARC 与风险分。
// 纯函数，可单测。无头/解析不到任何结果时三项为 unknown、riskScore=null（未评估，不造假）。
//
// 评分（透明简单，满分 100，越高越危险）：
//   SPF：  pass 0 / softfail·neutral·none +15 / fail +40 / unknown +10
//   DKIM： pass 0 / none +20 / fail +40 / unknown +10
//   DMARC：pass 0 / none +20 / fail +60 / unknown +10
//   域名对齐：DKIM header.d 或 SPF smtp.mailfrom 域名与 From 域名不一致（非子域）各 +10
// 等级：<25 低风险，25–59 中风险，>=60 高风险（DMARC fail 单独即高风险）。

const RESULTS = ['pass', 'fail', 'softfail', 'neutral', 'none', 'temperror', 'permerror', 'policy'];

function domainOf(address) {
	const raw = String(address || '').trim().toLowerCase();
	const matched = raw.match(/<([^>]+)>/);
	const addr = matched ? matched[1] : raw;
	const at = addr.lastIndexOf('@');
	return at > -1 ? addr.slice(at + 1).replace(/[>\s;]+$/g, '') : addr.replace(/[>\s;]+$/g, '');
}

function aligned(domain, fromDomain) {
	if (!domain || !fromDomain) return true; // 无信息不扣分
	return domain === fromDomain || domain.endsWith('.' + fromDomain) || fromDomain.endsWith('.' + domain);
}

// 同一机制多条结果（如多个 DKIM 签名）：任一 pass 视为 pass；无 pass 且有 fail 视为 fail。
function mergeResult(current, next) {
	if (!current) return next;
	if (current === 'pass' || next === 'pass') return 'pass';
	if (current === 'fail' || next === 'fail') return 'fail';
	return current;
}

export function parseAuthenticationResults(headerValue, fromAddress) {
	const empty = { spf: 'unknown', dkim: 'unknown', dmarc: 'unknown', riskScore: null, level: 'unknown', aligned: true };
	if (!headerValue || !String(headerValue).trim()) return empty;

	const fromDomain = domainOf(fromAddress);
	const found = {};
	let misaligned = false;

	// 按分号拆段；每段形如 dkim=pass header.d=example.com / spf=pass smtp.mailfrom=a@b.com
	for (const segment of String(headerValue).split(';')) {
		const mech = segment.match(/\b(spf|dkim|dmarc)\s*=\s*([a-z]+)/i);
		if (!mech) continue;
		const name = mech[1].toLowerCase();
		const result = mech[2].toLowerCase();
		if (!RESULTS.includes(result)) continue;
		found[name] = mergeResult(found[name], result);

		if (result === 'pass' && fromDomain) {
			const prop = name === 'dkim'
				? segment.match(/header\.d\s*=\s*([^\s;]+)/i)
				: name === 'spf'
					? segment.match(/smtp\.mailfrom\s*=\s*([^\s;]+)/i)
					: null;
			if (prop && !aligned(domainOf(prop[1]), fromDomain)) misaligned = true;
		}
	}

	if (!found.spf && !found.dkim && !found.dmarc) return empty;

	const spf = found.spf || 'unknown';
	const dkim = found.dkim || 'unknown';
	const dmarc = found.dmarc || 'unknown';

	let score = 0;
	score += spf === 'pass' ? 0 : spf === 'fail' ? 40 : spf === 'unknown' ? 10 : 15;
	score += dkim === 'pass' ? 0 : dkim === 'fail' ? 40 : dkim === 'unknown' ? 10 : 20;
	score += dmarc === 'pass' ? 0 : dmarc === 'fail' ? 60 : dmarc === 'unknown' ? 10 : 20;
	if (misaligned) score += 10;
	score = Math.min(100, score);

	return {
		spf, dkim, dmarc,
		riskScore: score,
		level: score >= 60 ? 'high' : score >= 25 ? 'medium' : 'low',
		aligned: !misaligned,
	};
}

// 从 PostalMime 解析结果（保留原始头顺序）收集 Authentication-Results。
// Cloudflare Email Routing 在调用 Worker 前把自己的结果前置为首个
// Authentication-Results（authserv-id=mx.cloudflare.net）。按 CF 官方建议只信任
// 这一条：message.headers.get() 会把多条同名头拼成一串，且发件人可伪造同名头，
// 合并解析会把伪造的 pass 混进来。无 CF 头时退而取首条 AR；再无则用 CF 的
// ARC-Authentication-Results 兜底（同样只认 mx.cloudflare.net）。
export function collectAuthHeader(message, parsedEmail) {
	const headers = parsedEmail?.headers || [];
	const pick = (key) => headers
		.filter(h => String(h.key || '').toLowerCase() === key && h.value)
		.map(h => String(h.value));
	const isCloudflare = (v) => /(?:^|;)\s*mx\.cloudflare\.net\s*(?:;|$)/i.test(v);

	const ar = pick('authentication-results');
	const cfAr = ar.find(isCloudflare);
	if (cfAr) return cfAr;
	if (ar.length) return ar[0];

	const arc = pick('arc-authentication-results').find(isCloudflare);
	if (arc) return arc;

	// PostalMime 未解析出头时的最后兜底（拼串风险已知，仅在无其他来源时用）。
	try {
		return message?.headers?.get?.('authentication-results') || '';
	} catch (e) {
		return '';
	}
}

export default { parseAuthenticationResults, collectAuthHeader };
