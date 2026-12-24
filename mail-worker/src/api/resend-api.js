import app from '../hono/hono';
import aggWebhookService from '../service/agg-webhook-service';

// 批次 C：渠道状态 webhook。/webhooks 为旧 Resend 地址（保持兼容），
// /webhooks/plunk、/webhooks/ahasend 为新渠道地址（/api 前缀由入口剥离）。
// 验签见 agg-webhook-service；未知邮件/未知事件返回 200 避免厂商熔断重试，
// 验签失败返回 401。
async function handleWebhook(c, provider) {
	const rawBody = await c.req.text();
	const headers = {
		id: c.req.header('svix-id') || c.req.header('webhook-id') || '',
		timestamp: c.req.header('svix-timestamp') || c.req.header('webhook-timestamp') || '',
		signature: c.req.header('svix-signature') || c.req.header('webhook-signature') || '',
		authorization: c.req.header('authorization') || '',
		'x-webhook-secret': c.req.header('x-webhook-secret') || ''
	};
	const verified = await aggWebhookService.verify(c, provider, headers, rawBody, c.req.query('secret'));
	if (!verified.ok) {
		return c.text(verified.message || 'unauthorized', verified.status || 401);
	}
	if (!rawBody || !rawBody.trim()) return c.text('success', 200);
	let body;
	try {
		body = JSON.parse(rawBody);
	} catch {
		return c.text('success', 200);
	}
	try {
		await aggWebhookService.handle(c, provider, body, headers.id);
	} catch (e) {
		console.warn(`[agg-webhook] ${provider}: ${e.message}`);
	}
	return c.text('success', 200);
}

app.post('/webhooks', async (c) => handleWebhook(c, 'resend'));
app.post('/webhooks/:provider', async (c) => {
	const provider = c.req.param('provider');
	if (!['resend', 'plunk', 'ahasend'].includes(provider)) {
		return c.text('unknown provider', 400);
	}
	return handleWebhook(c, provider);
});
