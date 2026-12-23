import app from '../hono/hono';
import result from '../model/result';
import providerService from '../service/provider-service';
import settingService from '../service/setting-service';

// 批次 C：发信渠道聚合管理接口（/setting 前缀走 setting:query/setting:set 权限，
// 见 security.js；Key 只回掩码，保存后刷新 setting KV 缓存使聚合开关即时生效）
app.get('/setting/providers', async (c) => {
	return c.json(result.ok(await providerService.adminConfig(c)));
});

app.put('/setting/providerSave', async (c) => {
	const data = await providerService.saveAdminConfig(c, await c.req.json());
	await settingService.refresh(c);
	return c.json(result.ok(data));
});

app.post('/setting/providerTest', async (c) => {
	return c.json(result.ok(await providerService.testSend(c, await c.req.json())));
});
