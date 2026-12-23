import app from '../hono/hono';
import result from '../model/result';
import userContext from '../security/user-context';
import tempMailService from '../service/temp-mail-service';

// AI/借鉴第二批：临时邮箱 TTL（登录即可，userId 一律取登录态）
app.get('/temp-mail/list', async (c) => {
	return c.json(result.ok(await tempMailService.list(c, userContext.getUserId(c))));
});

app.post('/temp-mail/add', async (c) => {
	return c.json(result.ok(await tempMailService.add(c, await c.req.json().catch(() => ({})), userContext.getUserId(c))));
});

app.put('/temp-mail/disable', async (c) => {
	await tempMailService.disable(c, await c.req.json().catch(() => ({})), userContext.getUserId(c));
	return c.json(result.ok());
});

app.put('/temp-mail/renew', async (c) => {
	return c.json(result.ok(await tempMailService.renew(c, await c.req.json().catch(() => ({})), userContext.getUserId(c))));
});
