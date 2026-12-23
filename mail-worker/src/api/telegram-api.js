import app from '../hono/hono';
import telegramService from '../service/telegram-service';

app.get('/telegram/getEmail/:token', async (c) => {
	const content = await telegramService.getEmailContent(c, c.req.param());
	c.header('Cache-Control', 'public, max-age=3600, immutable');
	c.header('Content-Security-Policy', `default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'`);
	return c.html(content)
});


// 红尘整合第 4 批：TG webhook（/telegram 前缀在 security exclude 内，靠 secret_token 校验）
// 管理接口放在 /setting/tg* 下，走登录 + setting 权限，不可放在 /telegram 前缀下。
app.post('/telegram/webhook', async (c) => {
	const result = await telegramService.handleWebhook(c);
	return c.json({ ok: result.ok }, result.status);
});

// 批次 B：用户 bot webhook（secret 由 jwt_secret+bindId+token 派生校验，只认绑定 chat）
app.post('/telegram/userWebhook/:bindId', async (c) => {
	const result = await telegramService.handleUserWebhook(c, c.req.param('bindId'));
	return c.json({ ok: result.ok }, result.status);
});
