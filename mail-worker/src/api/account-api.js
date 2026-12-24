import app from '../hono/hono';
import accountService from '../service/account-service';
import result from '../model/result';
import userContext from '../security/user-context';

app.get('/account/list', async (c) => {
	const list = await accountService.list(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok(list));
});

app.delete('/account/delete', async (c) => {
	return c.json(result.ok(await accountService.delete(c, c.req.query(), userContext.getUserId(c))));
});

app.post('/account/add', async (c) => {
	const account = await accountService.add(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(account));
});

app.put('/account/setName', async (c) => {
	return c.json(result.ok(await accountService.setName(c, await c.req.json(), userContext.getUserId(c))));
});

app.put('/account/setAllReceive', async (c) => {
	return c.json(result.ok(await accountService.setAllReceive(c, await c.req.json(), userContext.getUserId(c))));
});

app.put('/account/setAsTop', async (c) => {
	return c.json(result.ok(await accountService.setAsTop(c, await c.req.json(), userContext.getUserId(c))));
});

app.put('/account/setDefault', async (c) => {
	const account = await accountService.setDefault(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(account));
});

app.get('/account/quota', async (c) => {
	return c.json(result.ok(await accountService.quota(c, userContext.getUserId(c))));
});
