import { Hono } from 'hono';
const app = new Hono();

import result from '../model/result';
import { cors } from 'hono/cors';
import { bodyLimit } from 'hono/body-limit';

// 安全补做：CORS 收窄——只允许本站 9 个 mail.* 入口（env.domain 派生）
// 与当前请求 host 本身的 workers.dev 备用入口。无 Origin 的服务端调用
// （MCP 客户端、webhook、TG）不受 CORS 影响；浏览器跨站调用 API 不再放行。
function allowedOrigin(origin, c) {
	if (!origin) return undefined;
	let domains = c.env?.domain;
	if (typeof domains === 'string') { try { domains = JSON.parse(domains); } catch { domains = []; } }
	const hosts = (Array.isArray(domains) ? domains : []).map(d => `mail.${String(d).toLowerCase()}`);
	const reqHost = String(c.req.header('host') || '').toLowerCase().split(':')[0];
	if (reqHost.endsWith('.workers.dev')) hosts.push(reqHost);
	try {
		const url = new URL(origin);
		if (url.protocol === 'https:' && hosts.includes(url.hostname.toLowerCase())) return origin;
	} catch { /* 非法 Origin 不放行 */ }
	return undefined;
}

app.use('*', cors({ origin: allowedOrigin }));

// 主站安全头（API 响应）：防 MIME 嗅探、限制 Referer 泄露、禁止被 iframe 嵌套。
// TG 预览等路由自设 CSP 时在路由内覆盖，此处先行设置不冲突。
app.use('*', async (c, next) => {
	c.header('X-Content-Type-Options', 'nosniff');
	c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
	if (!c.req.path.startsWith('/telegram/getEmail/')) {
		c.header('Content-Security-Policy', "frame-ancestors 'none'");
		c.header('X-Frame-Options', 'DENY');
	}
	await next();
});

// 安全修复第2批 A7：请求体分级上限（Content-Length 预检 + 流式计数兜底 chunked）。
// 发信含 base64 附件给大额度；背景图/头像/MCP/webhook 分别设限；其余 JSON 默认 2MB。
// 邮件接收走 Email Routing handler，不经此中间件，大体积收信不受影响。
const BODY_LIMITS = [
	['/email/send', 48 * 1024 * 1024],
	['/setting/setBackground', 16 * 1024 * 1024],
	['/my/avatar', 1024 * 1024],
	['/mcp', 1024 * 1024],
	['/public/addUser', 2 * 1024 * 1024],
];
const BODY_LIMIT_DEFAULT = 2 * 1024 * 1024;

const bodyLimiters = new Map();
function limiterFor(limit) {
	if (!bodyLimiters.has(limit)) {
		bodyLimiters.set(limit, bodyLimit({
			maxSize: limit,
			onError: (c) => c.json(result.fail('请求体过大', 413), 413)
		}));
	}
	return bodyLimiters.get(limit);
}

app.use('*', async (c, next) => {
	const method = c.req.method;
	if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next();
	const path = c.req.path;
	const limit = BODY_LIMITS.find(([p]) => p === path)?.[1]
		|| (path.startsWith('/webhooks') || path.startsWith('/telegram/') ? 1024 * 1024 : BODY_LIMIT_DEFAULT);
	return limiterFor(limit)(c, next);
});

app.onError((err, c) => {
	if (err.name === 'BizError') {
		console.log(err.message);
	} else {
		console.error(err);
	}

	if (err.message === `Cannot read properties of undefined (reading 'get')`) {
		return c.json(result.fail('KV数据库未绑定<br/>KV database not bound',502));
	}

	if (err.message === `Cannot read properties of undefined (reading 'put')`) {
		return c.json(result.fail('KV数据库未绑定<br/>KV database not bound',502));
	}

	if (err.message === `Cannot read properties of undefined (reading 'prepare')`) {
		return c.json(result.fail('D1数据库未绑定<br/>D1 database not bound',502));
	}

	if (err.message?.includes('D1_ERROR: no such column')) {
		return c.json(result.fail('请按照文档更新数据库<br/>Please update the database as documented',502));
	}

	// A10：BizError 是面向用户的业务文案可回显；其余异常（DB/第三方/
	// 运行时错误）只回通用文案，细节仅记服务端日志，防信息泄露。
	if (err.name === 'BizError') {
		return c.json(result.fail(err.message, err.code || 501));
	}
	return c.json(result.fail('服务器内部错误，请稍后重试', 500));
});

export default app;


