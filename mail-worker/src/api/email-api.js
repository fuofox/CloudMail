import app from '../hono/hono';
import emailService from '../service/email-service';
import result from '../model/result';
import userContext from '../security/user-context';
import attService from '../service/att-service';
import aiService from '../service/ai-service';
import attTextService from '../service/att-text-service';
import settingService from '../service/setting-service';
import orm from '../entity/orm';
import emailEntity from '../entity/email';
import { and, eq } from 'drizzle-orm';
import BizError from '../error/biz-error';

app.get('/email/list', async (c) => {
	const data = await emailService.list(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.get('/email/latest', async (c) => {
	const list = await emailService.latest(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok(list));
});

app.delete('/email/delete', async (c) => {
	return c.json(result.ok(await emailService.delete(c, c.req.query(), userContext.getUserId(c))));
});

app.get('/email/attList', async (c) => {
	const attList = await attService.list(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok(attList));
});

app.post('/email/send', async (c) => {
	const email = await emailService.send(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(email));
});

// 批次 A：网关适配接口（IMAP Trash/Junk FETCH 与 MOVE/COPY 依赖）
app.get('/email/detail', async (c) => {
	const data = await emailService.detail(c, c.req.query(), userContext.getUserId(c));
	if (!data) {
		return c.json({ code: 404, message: 'email not found' });
	}
	return c.json(result.ok(data));
});

app.post('/email/spam', async (c) => {
	const data = await emailService.spam(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.put('/email/read', async (c) => {
	return c.json(result.ok(await emailService.read(c, await c.req.json(), userContext.getUserId(c))));
})


// fork 新增：标为未读
app.put('/email/unread', async (c) => {
	return c.json(result.ok(await emailService.unread(c, await c.req.json(), userContext.getUserId(c))));
})

// fork 新增：移动到收件箱(0)/归档(1)/垃圾(2)
app.put('/email/move', async (c) => {
	return c.json(result.ok(await emailService.moveFolder(c, await c.req.json(), userContext.getUserId(c))));
})

// fork 新增（第三批）：设置/取消稍后提醒（snoozeUntil epoch 毫秒，null 取消）
app.put('/email/snooze', async (c) => {
	return c.json(result.ok(await emailService.snooze(c, await c.req.json(), userContext.getUserId(c))));
})

// fork 新增：当前用户存储统计
// 红尘整合第 6 批：回收站恢复 / 彻底删除 / 清空（仅本人回收站）
app.put('/email/recycleRestore', async (c) => {
	const count = await emailService.recycleRestore(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(count));
})

app.delete('/email/recycleDelete', async (c) => {
	const count = await emailService.recycleDelete(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok(count));
})

app.delete('/email/recycleEmpty', async (c) => {
	const count = await emailService.recycleEmpty(c, userContext.getUserId(c));
	return c.json(result.ok(count));
})

app.get('/email/storage', async (c) => {
	const data = await emailService.storageStats(c, userContext.getUserId(c));
	return c.json(result.ok(data));
})

// AI 批次：AI 摘要（手动触发、缓存到邮件记录；邮箱设置可关，默认开）
// 仅本人邮件；管理员在全部邮件视图可摘要他人邮件（缓存写回该邮件）。
app.post('/email/aiSummary', async (c) => {
	const body = await c.req.json().catch(() => ({}));
	const emailId = Number(body.emailId);
	if (!emailId) throw new BizError('emailId 无效', 400);
	const setting = await settingService.query(c);
	if (Number(setting.aiSummaryEnabled ?? 1) !== 1) {
		throw new BizError('AI 摘要已在邮箱设置中关闭', 403);
	}
	const user = userContext.getUser(c);
	const isAdmin = user?.email && c.env.admin && user.email === c.env.admin;
	const row = await orm(c).select().from(emailEntity).where(
		isAdmin
			? eq(emailEntity.emailId, emailId)
			: and(eq(emailEntity.emailId, emailId), eq(emailEntity.userId, userContext.getUserId(c)))
	).get();
	if (!row) throw new BizError('邮件不存在或不属于当前用户', 404);
	const data = await aiService.summarize(c, row, { force: !!body.force, userId: userContext.getUserId(c) });
	return c.json(result.ok(data));
})

// AI/借鉴第二批：附件文本提取（文本/PDF/图片OCR，结果缓存；仅本人附件，管理员可提取全部邮件附件）
app.post('/email/attText', async (c) => {
	const body = await c.req.json().catch(() => ({}));
	const attId = Number(body.attId);
	if (!attId) throw new BizError('attId 无效', 400);
	const user = userContext.getUser(c);
	const isAdmin = !!(user?.email && c.env.admin && user.email === c.env.admin);
	const data = await attTextService.extract(c, attId, userContext.getUserId(c), isAdmin);
	return c.json(result.ok(data));
})

// AI 翻译：阅读栏一键中英互译（手动触发、服务端缓存；受 Workers AI 总开关控制，仅本人邮件）
app.post('/email/aiTranslate', async (c) => {
	const body = await c.req.json().catch(() => ({}));
	const emailId = Number(body.emailId);
	if (!emailId) throw new BizError('emailId 无效', 400);
	const setting = await settingService.query(c);
	if (Number(setting.aiSummaryEnabled ?? 1) !== 1) {
		throw new BizError('Workers AI 已在邮箱设置中关闭', 403);
	}
	const user = userContext.getUser(c);
	const isAdmin = user?.email && c.env.admin && user.email === c.env.admin;
	const row = await orm(c).select().from(emailEntity).where(
		isAdmin
			? eq(emailEntity.emailId, emailId)
			: and(eq(emailEntity.emailId, emailId), eq(emailEntity.userId, userContext.getUserId(c)))
	).get();
	if (!row) throw new BizError('邮件不存在或不属于当前用户', 404);
	const data = await aiService.translate(c, row, { target: body.target, userId: userContext.getUserId(c) });
	return c.json(result.ok(data));
})
