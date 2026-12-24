import app from '../hono/hono';
import result from "../model/result";
import oauthService from "../service/oauth-service";
import userContext from '../security/user-context';
import userService from '../service/user-service';
import { assertNotEnvAdminTarget } from '../service/perm-service';
import BizError from '../error/biz-error';

app.post('/oauth/google/login', async (c) => {
	const loginInfo = await oauthService.googleLogin(c, await c.req.json());
	return c.json(result.ok(loginInfo))
});

// 登录态绑定 Google（个人设置发起，state/PKCE/nonce 同登录流程）
app.post('/oauth/google/bind', async (c) => {
	const data = await oauthService.googleBind(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(data))
});

app.delete('/oauth/google/bind', async (c) => {
	await oauthService.unbind(c, userContext.getUserId(c));
	return c.json(result.ok())
});

// 管理员解绑他人（user:set-status 权限，超级管理员目标受 C2 保护）
app.delete('/oauth/google/bind/:userId', async (c) => {
	const targetId = Number(c.req.param('userId'));
	const target = await userService.selectByIdIncludeDel(c, targetId);
	if (!target) throw new BizError('用户不存在', 404);
	assertNotEnvAdminTarget(c, target.email);
	await oauthService.unbind(c, targetId);
	return c.json(result.ok())
});
