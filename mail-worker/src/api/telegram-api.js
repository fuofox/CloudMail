import app from '../hono/hono';
import telegramService from '../service/telegram-service';

app.get('/telegram/getEmail/:token', async (c) => {
	// A3/D4：nonce CSP（脚本/样式元素只认本次 nonce，无 unsafe-inline；
	// 邮件内联 style 属性保留 style-src-attr，现代浏览器不可执行脚本），
	// 私有不缓存，避免查看链接内容被中间层/浏览器长期缓存。
	const nonce = [...crypto.getRandomValues(new Uint8Array(16))]
		.map(b => b.toString(16).padStart(2, '0')).join('');
	const content = await telegramService.getEmailContent(c, c.req.param(), nonce);
	c.header('Cache-Control', 'private, no-store');
	c.header('Content-Security-Policy',
		`default-src 'none'; img-src 'self' data:; style-src-elem 'nonce-${nonce}'; ` +
		`style-src-attr 'unsafe-inline'; script-src 'nonce-${nonce}'; font-src 'self' data:; ` +
		`connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'`);
	c.header('X-Content-Type-Options', 'nosniff');
	c.header('Referrer-Policy', 'no-referrer');
	return c.html(content)
});


// 红尘整合第 4 批：TG webhook（精确路由放行，靠 secret_token 校验）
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
