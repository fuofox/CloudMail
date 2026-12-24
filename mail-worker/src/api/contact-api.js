// [S66] 联系人接口：userId 一律取登录态，请求体里的 userId 被忽略
import app from '../hono/hono';
import contactService from '../service/contact-service';
import userContext from '../security/user-context';
import result from '../model/result';

app.get('/contact/list', async (c) => {
	const data = await contactService.list(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.post('/contact/add', async (c) => {
	return c.json(result.ok(await contactService.add(c, await c.req.json(), userContext.getUserId(c))));
});

app.put('/contact/update', async (c) => {
	return c.json(result.ok(await contactService.update(c, await c.req.json(), userContext.getUserId(c))));
});

app.delete('/contact/delete', async (c) => {
	return c.json(result.ok(await contactService.delete(c, c.req.query(), userContext.getUserId(c))));
});

app.post('/contact/batchAdd', async (c) => {
	const data = await contactService.batchAdd(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(data));
});
