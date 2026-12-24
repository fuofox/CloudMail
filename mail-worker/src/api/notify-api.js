import app from '../hono/hono';
import notifyBindService from '../service/notify-bind-service';
import result from '../model/result';
import userContext from '../security/user-context';

// 批次 B：用户级 Telegram 绑定接口。登录即可（不挂权限），userId 一律取登录态，
// 不接受 bindId/userId 参数，每用户一条绑定，天然不能读写他人绑定；token 永不下发（只回掩码）。

app.get('/notify/mine', async (c) => {
	return c.json(result.ok(await notifyBindService.mine(c, userContext.getUserId(c))));
});

app.post('/notify/save', async (c) => {
	return c.json(result.ok(await notifyBindService.save(c, await c.req.json(), userContext.getUserId(c))));
});

app.post('/notify/switches', async (c) => {
	return c.json(result.ok(await notifyBindService.switches(c, await c.req.json(), userContext.getUserId(c))));
});

app.post('/notify/detect', async (c) => {
	return c.json(result.ok(await notifyBindService.detect(c, await c.req.json().catch(() => ({})), userContext.getUserId(c))));
});

app.post('/notify/test', async (c) => {
	return c.json(result.ok(await notifyBindService.test(c, await c.req.json().catch(() => ({})), userContext.getUserId(c))));
});

app.post('/notify/cmd/install', async (c) => {
	return c.json(result.ok(await notifyBindService.installCmd(c, await c.req.json(), userContext.getUserId(c))));
});

app.post('/notify/cmd/uninstall', async (c) => {
	return c.json(result.ok(await notifyBindService.uninstallCmd(c, userContext.getUserId(c))));
});

app.post('/notify/delete', async (c) => {
	return c.json(result.ok(await notifyBindService.unbind(c, userContext.getUserId(c))));
});

// 通知集成（2026-12-24）：Web Push + Bark/ntfy + 企业微信/飞书/钉钉，登录即可、本人作用域
import notifyChannelService from '../service/notify-channel-service';

app.get('/notify/channels', async (c) => {
	return c.json(result.ok(await notifyChannelService.list(c, userContext.getUserId(c))));
});
app.post('/notify/pref', async (c) => {
	return c.json(result.ok(await notifyChannelService.savePref(c, await c.req.json(), userContext.getUserId(c))));
});
app.post('/notify/channel/save', async (c) => {
	return c.json(result.ok(await notifyChannelService.saveChannel(c, await c.req.json(), userContext.getUserId(c))));
});
app.post('/notify/channel/toggle', async (c) => {
	return c.json(result.ok(await notifyChannelService.toggleChannel(c, await c.req.json(), userContext.getUserId(c))));
});
app.post('/notify/channel/delete', async (c) => {
	return c.json(result.ok(await notifyChannelService.deleteChannel(c, await c.req.json(), userContext.getUserId(c))));
});
app.post('/notify/channel/test', async (c) => {
	return c.json(result.ok(await notifyChannelService.testChannel(c, await c.req.json().catch(() => ({})), userContext.getUserId(c))));
});
app.post('/notify/webpush/subscribe', async (c) => {
	return c.json(result.ok(await notifyChannelService.subscribe(c, await c.req.json(), userContext.getUserId(c))));
});
app.post('/notify/webpush/unsubscribe', async (c) => {
	return c.json(result.ok(await notifyChannelService.unsubscribe(c, await c.req.json(), userContext.getUserId(c))));
});
app.post('/notify/webpush/test', async (c) => {
	return c.json(result.ok(await notifyChannelService.testWebPush(c, userContext.getUserId(c))));
});
