// 安全修复第2批：限速工具。
// - KV 固定窗口计数（低频凭据类接口）：KV 无原子自增且最终一致，
//   并发下计数可能少计，属「可行范围」内的退避限速，不作精确配额；
//   KV 故障时 fail-open，不阻断正常登录/收发。
// - 内存滑动窗口（图片代理等高频接口）：按 isolate 计数，零 KV 写成本，
//   只压单实例滥用，分布式滥用由 Cloudflare 边缘兜底。
import BizError from '../error/biz-error';
import reqUtils from './req-utils';

export function clientIp(c) {
	try {
		return reqUtils.getIp(c) || 'Unknown';
	} catch {
		return 'Unknown';
	}
}

async function sha8(text) {
	const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
	return [...new Uint8Array(buf)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
}

// 账号维度键只存哈希，避免邮箱明文散落在 KV 键名里
export async function accountKey(scope, email) {
	return `rl:${scope}:acct:${await sha8(String(email || '').trim().toLowerCase())}`;
}
export function ipKey(scope, ip) {
	return `rl:${scope}:ip:${ip}`;
}
export function userKey(scope, userId) {
	return `rl:${scope}:user:${Number(userId) || 0}`;
}

async function readWindow(c, key) {
	try {
		const raw = await c.env.kv.get(key, { type: 'json' });
		if (raw && Number.isFinite(raw.n) && Number.isFinite(raw.reset)) return raw;
	} catch { /* fail-open */ }
	return null;
}

// 只看不计：返回 {count, retryAfterSec}，窗口过期视为 0
export async function peekLimit(c, key) {
	const w = await readWindow(c, key);
	if (!w || w.reset <= Date.now()) return { count: 0, retryAfterSec: 0 };
	return { count: w.n, retryAfterSec: Math.max(1, Math.ceil((w.reset - Date.now()) / 1000)) };
}

// 记一次并返回记后计数；窗口从首次计数起算，TTL 与窗口对齐
export async function recordHit(c, key, windowSec) {
	const now = Date.now();
	const w = await readWindow(c, key);
	const cur = (!w || w.reset <= now) ? { n: 0, reset: now + windowSec * 1000 } : w;
	cur.n += 1;
	try {
		await c.env.kv.put(key, JSON.stringify(cur), {
			expirationTtl: Math.max(60, Math.ceil((cur.reset - now) / 1000))
		});
	} catch { /* fail-open */ }
	return { count: cur.n, retryAfterSec: Math.max(1, Math.ceil((cur.reset - now) / 1000)) };
}

export async function clearLimit(c, key) {
	try { await c.env.kv.delete(key); } catch { /* ignore */ }
}

// 命中上限抛 429（BizError code 429，前端按普通错误文案展示）
export async function assertUnderLimit(c, key, limit, message) {
	const { count, retryAfterSec } = await peekLimit(c, key);
	if (count >= limit) {
		throw new BizError(message || `操作过于频繁，请 ${retryAfterSec} 秒后再试`, 429);
	}
	return count;
}

// 冷却型：windowSec 内只允许一次（先记后判，第二次起 429 到窗口结束）
export async function assertCooldown(c, key, windowSec, message) {
	const { count, retryAfterSec } = await recordHit(c, key, windowSec);
	if (count > 1) {
		throw new BizError(message || `操作过于频繁，请 ${retryAfterSec} 秒后再试`, 429);
	}
}

// ---- 内存滑动窗口（高频接口用）----
const memWindows = new Map();
export function memHit(key, limit, windowMs) {
	const now = Date.now();
	let arr = memWindows.get(key);
	if (!arr) {
		arr = [];
		memWindows.set(key, arr);
		if (memWindows.size > 5000) {
			for (const [k, v] of memWindows) {
				if (!v.length || v[v.length - 1] <= now - windowMs) memWindows.delete(k);
			}
		}
	}
	while (arr.length && arr[0] <= now - windowMs) arr.shift();
	if (arr.length >= limit) return false;
	arr.push(now);
	return true;
}
