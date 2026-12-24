import app from '../hono/hono';
import result from '../model/result';
import settingService from '../service/setting-service';
import userContext from "../security/user-context";

// C9 健康路径：可触发迁移（见 setting-service.query），只回状态不回配置
app.get('/health', async (c) => {
	return c.json(result.ok({ status: 'ok' }));
});

app.put('/setting/set', async (c) => {
	await settingService.set(c, await c.req.json());
	return c.json(result.ok());
});

app.get('/setting/query', async (c) => {
	const setting = await settingService.get(c);
	return c.json(result.ok(setting));
});

app.get('/setting/websiteConfig', async (c) => {
	const setting = await settingService.websiteConfig(c);
	return c.json(result.ok(setting));
})

app.put('/setting/setBackground', async (c) => {
	const key = await settingService.setBackground(c, await c.req.json());
	return c.json(result.ok(key));
});

app.delete('/setting/deleteBackground', async (c) => {
	await settingService.deleteBackground(c);
	return c.json(result.ok());
});

// 批次 A：管理员网关状态（含心跳密钥，供生成 install.sh 命令；security.js 走 setting:query 权限）
app.get('/setting/imapGateway', async (c) => {
	return c.json(result.ok(await settingService.imapGatewayAdmin(c)));
});

// WebDAV 附件存储配置（密码加密入库只回掩码；security.js 走 setting 权限）
import webdavService from '../service/webdav-service';

app.get('/setting/webdav', async (c) => {
	return c.json(result.ok(await webdavService.adminView(c)));
});

app.put('/setting/webdavSave', async (c) => {
	return c.json(result.ok(await webdavService.save(c, await c.req.json())));
});

app.post('/setting/webdavTest', async (c) => {
	return c.json(result.ok(await webdavService.test(c, await c.req.json().catch(() => ({})))));
});

app.put('/setting/setBlacklist', async (c) => {
	const setting = await settingService.setBlacklist(c, await c.req.json());
	return c.json(result.ok(setting));
})


// 红尘整合第 4 批：Telegram 管理员层管理接口
import telegramService from '../service/telegram-service';

app.get('/setting/tgStatus', async (c) => {
	return c.json(result.ok(await telegramService.adminStatus(c)));
});

app.post('/setting/tgDetectChatId', async (c) => {
	return c.json(result.ok(await telegramService.detectChatId(c)));
});

app.post('/setting/tgTest', async (c) => {
	return c.json(result.ok(await telegramService.testSend(c)));
});

app.post('/setting/tgBroadcast', async (c) => {
	return c.json(result.ok(await telegramService.broadcast(c, await c.req.json())));
});

app.post('/setting/tgInstallWebhook', async (c) => {
	return c.json(result.ok(await telegramService.installWebhook(c, await c.req.json())));
});

app.post('/setting/tgUninstallWebhook', async (c) => {
	return c.json(result.ok(await telegramService.uninstallWebhook(c)));
});
