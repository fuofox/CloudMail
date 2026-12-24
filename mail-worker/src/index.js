import app from './hono/webs';
import { email } from './email/email';
import userService from './service/user-service';
import verifyRecordService from './service/verify-record-service';
import emailService from './service/email-service';
import r2Service from './service/r2-service';
import oauthService from './service/oauth-service';
import analysisService from './service/analysis-service';
import tempMailService from './service/temp-mail-service';
import { handleWsUpgrade } from './websocket/connect';
import proxyService from './service/proxy-service';
import { verifyOssSign } from './utils/signing';
import { normalizeOssKey } from './utils/oss-key';
export { MailHub } from './websocket/hub'; // Durable Object 必须从 Worker 入口导出
export default {
	 async fetch(req, env, ctx) {

		const url = new URL(req.url)

		// WebSocket：浏览器连 /realtime，转到 MailHub Durable Object
		if (url.pathname === '/realtime') {
			return handleWsUpgrade(req, env);
		}

		// 邮件图片代理：验证邮件正文包含目标 URL 后，由 Worker 代拉图片。
		if (url.pathname === '/proxy') {
			return proxyService.fetchImage({ env }, url.searchParams, req.headers.get('CF-Connecting-IP') || '');
		}

		// AI 批次：MCP 端点在根路径 /mcp（Streamable HTTP），/api/mcp 同样可用
		if (url.pathname === '/mcp') {
			return app.fetch(req, env, ctx);
		}

		if (url.pathname.startsWith('/api/')) {
			url.pathname = url.pathname.replace('/api', '')
			req = new Request(url.toString(), req)
			return app.fetch(req, env, ctx);
		}

		// B6：对象读分流。static/avatar 匿名直读；attachments 需短期签名，
		// 或带 Authorization 时转交 app 走登录/imap 归属校验（r2-api）。
		if (url.pathname.startsWith('/oss/')
			|| ['/static/', '/attachments/'].some(p => url.pathname.startsWith(p))) {
			const rawKey = url.pathname.startsWith('/oss/')
				? url.pathname.slice('/oss/'.length)
				: url.pathname.substring(1);
			const key = normalizeOssKey(rawKey);
			if (!key) return new Response('Not Found', { status: 404 });
			if (key.startsWith('attachments/')) {
				const signed = await verifyOssSign({ env }, key,
					url.searchParams.get('exp'), url.searchParams.get('sig'));
				if (!signed) {
					if (!req.headers.get('Authorization')) {
						return new Response('Not Found', { status: 404 });
					}
					url.pathname = '/api/oss/' + key;
					return app.fetch(new Request(url.toString(), req), env, ctx);
				}
			}
			const resp = await r2Service.toObjResp({ env }, key);
			return resp || new Response('Not Found', { status: 404 });
		}

		// 安全补做：主站 HTML 安全头（防点击劫持/MIME 嗅探/Referer 泄露）。
		// 仅给 text/html 响应加 CSP frame-ancestors，不影响静态资源与远程图代理。
		const assetResp = await env.assets.fetch(req);
		if ((assetResp.headers.get('content-type') || '').includes('text/html')) {
			const headers = new Headers(assetResp.headers);
			headers.set('Content-Security-Policy', "frame-ancestors 'none'");
			headers.set('X-Frame-Options', 'DENY');
			headers.set('X-Content-Type-Options', 'nosniff');
			headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
			return new Response(assetResp.body, { status: assetResp.status, headers });
		}
		return assetResp;
	},
	email: email,
	async scheduled(c, env, ctx) {
		if (c.cron === '*/30 * * * *') {
			await analysisService.refreshEchartsCache({ env })
			return;
		}

		// fork 新增（第三批）：每 5 分钟唤醒到期稍后提醒（需 crons 含 "*/5 * * * *"）
		if (c.cron === '*/5 * * * *') {
			await emailService.wakeSnoozed({ env })
			return;
		}

		await emailService.wakeSnoozed({ env })
		await verifyRecordService.clearRecord({ env })
		await userService.resetDaySendCount({ env })
		await emailService.completeReceiveAll({ env })
		await emailService.autoClean({ env })
		await emailService.recycleExpire({ env })
		await tempMailService.expireDue({ env })
		await analysisService.refreshEchartsCache({ env })
		await oauthService.clearNoBindOathUser({ env })
	},
};
