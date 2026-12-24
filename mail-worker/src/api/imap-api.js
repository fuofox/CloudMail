import app from '../hono/hono';
import userContext from '../security/user-context';
import result from '../model/result';
import imapPasswordService from '../service/imap-password-service';
import settingService from '../service/setting-service';
import jwtUtils from '../utils/jwt-utils';
import reqUtils from '../utils/req-utils';
import BizError from '../error/biz-error';
import { t } from '../i18n/i18n';
import constant from '../const/constant';

// 批次 A：第三方客户端（IMAP/SMTP）接口。移植自 kxx4988/cloud-mail-hongchen（MIT）并收紧：
// - /imap/auth：网关专用（security.js exclude 精确放行），完整邮箱 + 应用密码 → 1 小时 token
// - /imap/heartbeat：网关心跳（exclude 精确放行，凭心跳密钥自校验）
// - 其余为登录用户管理接口（个人设置「第三方客户端」卡片）
// token 载荷 { userId, accountId, email, imapPasswordId, scope:'imap' }；
// security.js 对 scope='imap' 做方法+路径最小集白名单（网关实际调用的
// /email/list|detail|read|delete|spam|send、/star/add|cancel|list、/oss/*），
// 其余路径一律 403，且逐请求校验应用密码仍生效（吊销/过期即时生效）。
// 无网关时本文件接口不影响网页端收发。

const IMAP_TOKEN_TTL = 3600; // 1 小时

// IP 失败计数限流：15 分钟窗口内最多 10 次失败（KV 计数）
const FAIL_LIMIT = 10;
const FAIL_WINDOW = 900;
const FAIL_KEY_PREFIX = 'imap_fail:';

async function checkFailLimit(c) {
	const ip = reqUtils.getIp(c);
	const key = FAIL_KEY_PREFIX + ip;
	const val = await c.env.kv.get(key);
	const n = val ? Number(val) : 0;
	if (n >= FAIL_LIMIT) {
		throw new BizError(t('imapAuthRateLimit'), 429);
	}
	return { ip, key, n };
}

async function recordFail(c, key, n) {
	await c.env.kv.put(key, String(n + 1), { expirationTtl: FAIL_WINDOW });
}

app.get('/imap/accounts', async (c) => {
	const list = await imapPasswordService.listMyAccounts(c, userContext.getUserId(c));
	return c.json(result.ok(list));
});

app.get('/imap/password/list', async (c) => {
	const list = await imapPasswordService.list(c, userContext.getUserId(c));
	return c.json(result.ok(list));
});

app.post('/imap/password', async (c) => {
	const data = await imapPasswordService.create(c, userContext.getUserId(c), await c.req.json());
	return c.json(result.ok(data));
});

app.post('/imap/password/reset/:id', async (c) => {
	const body = await c.req.json().catch(() => ({}));
	const data = await imapPasswordService.reset(c, userContext.getUserId(c), c.req.param('id'), body);
	return c.json(result.ok(data));
});

app.put('/imap/password/status/:id', async (c) => {
	const body = await c.req.json();
	await imapPasswordService.setStatus(c, userContext.getUserId(c), c.req.param('id'), body.status);
	return c.json(result.ok());
});

app.put('/imap/password/name/:id', async (c) => {
	const body = await c.req.json();
	const data = await imapPasswordService.rename(c, userContext.getUserId(c), c.req.param('id'), body?.name);
	return c.json(result.ok(data));
});

app.delete('/imap/password/:id', async (c) => {
	await imapPasswordService.del(c, userContext.getUserId(c), c.req.param('id'));
	return c.json(result.ok());
});

// 网关状态（登录可见，不含密钥）：个人设置卡片显示未配置/未在线/在线
app.get('/imap/status', async (c) => {
	return c.json(result.ok(await settingService.imapGatewayStatus(c)));
});

app.post('/imap/auth', async (c) => {
	const body = await c.req.json().catch(() => ({}));
	const { email, password } = body || {};
	const limiter = await checkFailLimit(c);
	// 容错：客户端可能带入空格 / 横线 / 大写
	const normalized = String(password || '').replace(/[\s-]/g, '').toLowerCase();
	const verified = await imapPasswordService.verify(c, email, normalized);
	if (!verified) {
		await recordFail(c, limiter.key, limiter.n);
		throw new BizError(t('imapAuthFail'), 401);
	}
	const token = await jwtUtils.generateToken(c, {
		gen: constant.AUTH_GEN,
		userId: verified.userId,
		accountId: verified.accountId,
		email: verified.email,
		imapPasswordId: verified.imapPasswordId,
		credentialVersion: verified.credentialVersion,
		scope: 'imap',
	}, IMAP_TOKEN_TTL);
	return c.json(result.ok({
		token,
		userId: verified.userId,
		accountId: verified.accountId,
		email: verified.email,
		expiresIn: IMAP_TOKEN_TTL,
	}));
});

app.post('/imap/heartbeat', async (c) => {
	const body = await c.req.json().catch(() => ({}));
	const data = await settingService.touchImapHeartbeat(c, body);
	return c.json(result.ok(data));
});
