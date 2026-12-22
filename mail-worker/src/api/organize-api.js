import app from '../hono/hono';
import organizeService from '../service/organize-service';
import ruleService from '../service/rule-service';
import result from '../model/result';
import userContext from '../security/user-context';

// fork 新增（第二批）：自定义文件夹 / 标签 / 收信规则

app.get('/folder/list', async (c) => {
	return c.json(result.ok(await organizeService.folderList(c, userContext.getUserId(c))));
});

app.post('/folder/add', async (c) => {
	return c.json(result.ok(await organizeService.folderAdd(c, await c.req.json(), userContext.getUserId(c))));
});

app.put('/folder/update', async (c) => {
	await organizeService.folderUpdate(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.delete('/folder/delete', async (c) => {
	await organizeService.folderDelete(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok());
});

// 移动邮件到自定义文件夹（customFolderId=0 移回收件箱）
app.put('/email/moveToFolder', async (c) => {
	await organizeService.moveToFolder(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.get('/tag/list', async (c) => {
	return c.json(result.ok(await organizeService.tagList(c, userContext.getUserId(c))));
});

app.post('/tag/add', async (c) => {
	return c.json(result.ok(await organizeService.tagAdd(c, await c.req.json(), userContext.getUserId(c))));
});

app.put('/tag/update', async (c) => {
	await organizeService.tagUpdate(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.delete('/tag/delete', async (c) => {
	await organizeService.tagDelete(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok());
});

// 给邮件打/摘标签 { emailIds, tagId, remove }
app.put('/email/tag', async (c) => {
	await organizeService.setEmailTag(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.get('/rule/list', async (c) => {
	return c.json(result.ok(await ruleService.list(c, userContext.getUserId(c))));
});

app.post('/rule/add', async (c) => {
	return c.json(result.ok(await ruleService.add(c, await c.req.json(), userContext.getUserId(c))));
});

app.put('/rule/update', async (c) => {
	await ruleService.update(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.put('/rule/toggle', async (c) => {
	await ruleService.toggle(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.delete('/rule/delete', async (c) => {
	await ruleService.delete(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok());
});
