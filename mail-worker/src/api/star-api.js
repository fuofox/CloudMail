import app from '../hono/hono';
import starService from '../service/star-service';
import userContext from '../security/user-context';
import result from '../model/result';

app.post('/star/add', async (c) => {
	return c.json(result.ok(await starService.add(c, await c.req.json(), userContext.getUserId(c))));
});

app.get('/star/list', async (c) => {
	const data = await starService.list(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.delete('/star/cancel', async (c) => {
	return c.json(result.ok(await starService.cancel(c, await c.req.query(), userContext.getUserId(c))));
});
