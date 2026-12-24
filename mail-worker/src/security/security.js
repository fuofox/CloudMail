import BizError from '../error/biz-error';
import constant from '../const/constant';
import jwtUtils from '../utils/jwt-utils';
import KvConst from '../const/kv-const';
import dayjs from 'dayjs';
import userService from '../service/user-service';
import permService from '../service/perm-service';
import settingService from '../service/setting-service';
import { t } from '../i18n/i18n'
import app from '../hono/hono';

// 安全修复 C1：全部鉴权判定改为「方法 + 路径」精确匹配，消除前缀碰撞
// （如 setting:query 的 /setting/webdav 曾是 /setting/webdavSave 的前缀，
// 只读权限可写 WebDAV 配置；/oauth、/telegram 等前缀放行同理收紧为
// 逐条精确路由，带参数段用单段通配 :param 匹配）。

// 匿名放行（各自在 handler 内完成鉴权/校验）：精确方法+路径
const publicRoutes = [
	['POST', '/login'],
	['POST', '/register'],
	['GET', '/setting/websiteConfig'],
	['POST', '/public/genToken'],
	['POST', '/oauth/google/login'],
	['PUT', '/oauth/bindUser'],
	['POST', '/webhooks'],
	['POST', '/webhooks/:provider'],
	['POST', '/telegram/webhook'],
	['POST', '/telegram/userWebhook/:bindId'],
	['GET', '/telegram/getEmail/:token'],
	// 网关专用入口（应用密码换 token / 心跳自校验）
	['POST', '/imap/auth'],
	['POST', '/imap/heartbeat'],
	// MCP 端点（Bearer Key 鉴权在 mcp-api 内完成）；/mcp/keys 管理接口不在此列
	['POST', '/mcp'],
	['GET', '/mcp'],
	['DELETE', '/mcp'],
];

// /oss/* 对象读：static/avatar 匿名（背景/头像）；attachments 需登录或短期签名
// （B6，签名由 index.js 校验后直通，登录态在 r2-api 查归属；key 白名单见 A1）
function isPublicRoute(method, path) {
	if (method === 'GET' && (path.startsWith('/oss/static/') || path.startsWith('/oss/avatar/'))) return true;
	return publicRoutes.some(([m, p]) => m === method && matchPath(p, path));
}

function matchPath(pattern, path) {
	const pSegs = pattern.split('/');
	const aSegs = path.split('/');
	if (pSegs.length !== aSegs.length) return false;
	return pSegs.every((seg, i) => seg.startsWith(':') ? aSegs[i].length > 0 : seg === aSegs[i]);
}

// 权限键 → 精确方法+路径。未列出的登录后接口为本人作用域接口
// （handler 内校验归属），不走角色权限。
// WebDAV 读写分离：GET /setting/webdav=setting:query（只回掩码），
// PUT webdavSave / POST webdavTest=setting:set。
// C4：/setting/imapGateway 含心跳密钥明文，改挂 setting:set（原 setting:query）。
const permRoutes = {
	'email:delete': [['DELETE', '/email/delete']],
	'email:send': [['POST', '/email/send']],
	'account:add': [['POST', '/account/add']],
	'account:query': [['GET', '/account/list']],
	'account:delete': [['DELETE', '/account/delete']],
	'my:delete': [['DELETE', '/my/delete']],
	'role:add': [['POST', '/role/add']],
	'role:set': [['PUT', '/role/set'], ['PUT', '/role/setDefault']],
	'role:query': [['GET', '/role/list'], ['GET', '/role/tree']],
	'role:delete': [['DELETE', '/role/delete']],
	'user:query': [['GET', '/user/list'], ['GET', '/user/allAccount']],
	'user:add': [['POST', '/user/add']],
	'user:reset-send': [['PUT', '/user/resetSendCount']],
	'user:set-pwd': [['PUT', '/user/setPwd']],
	'user:set-status': [['PUT', '/user/setStatus'], ['PUT', '/user/restore']],
	'user:set-type': [['PUT', '/user/setType']],
	'user:delete': [['DELETE', '/user/delete'], ['DELETE', '/user/deleteAccount']],
	'all-email:query': [['GET', '/allEmail/list'], ['GET', '/allEmail/latest']],
	'all-email:delete': [['DELETE', '/allEmail/delete'], ['DELETE', '/allEmail/batchDelete']],
	'setting:query': [
		['GET', '/setting/query'], ['GET', '/setting/tgStatus'],
		['GET', '/setting/providers'], ['GET', '/setting/webdav']
	],
	'setting:set': [
		['PUT', '/setting/set'], ['PUT', '/setting/setBackground'],
		['DELETE', '/setting/deleteBackground'], ['PUT', '/setting/setBlacklist'],
		['GET', '/setting/imapGateway'],
		['POST', '/setting/tgDetectChatId'], ['POST', '/setting/tgTest'],
		['POST', '/setting/tgBroadcast'], ['POST', '/setting/tgInstallWebhook'],
		['POST', '/setting/tgUninstallWebhook'],
		['PUT', '/setting/providerSave'], ['POST', '/setting/providerTest'],
		['PUT', '/setting/webdavSave'], ['POST', '/setting/webdavTest']
	],
	'analysis:query': [['GET', '/analysis/echarts']],
	'reg-key:add': [['POST', '/regKey/add']],
	'reg-key:query': [['GET', '/regKey/list'], ['GET', '/regKey/history']],
	'reg-key:delete': [['DELETE', '/regKey/delete'], ['DELETE', '/regKey/clearNotUse']],
};

const routePermKey = new Map();
for (const [key, routes] of Object.entries(permRoutes)) {
	for (const [m, p] of routes) routePermKey.set(`${m} ${p}`, key);
}

// 批次 A：imap token（应用密码换出）的方法+路径最小集白名单。
const imapAllowlist = [
	['GET', '/email/list'],
	['GET', '/email/detail'],
	['PUT', '/email/read'],
	['DELETE', '/email/delete'],
	['POST', '/email/spam'],
	['POST', '/email/send'],
	['POST', '/star/add'],
	['DELETE', '/star/cancel'],
	['GET', '/star/list'],
];

function imapPathAllowed(method, path) {
	if (method === 'GET' && path.startsWith('/oss/')) return true;
	return imapAllowlist.some(([m, p]) => m === method && p === path);
}

app.use('*', async (c, next) => {

	await settingService.query(c);

	const path = c.req.path;
	const method = c.req.method;

	if (isPublicRoute(method, path)) {
		return await next();
	}

	if (path === '/public/emailList' || path === '/public/addUser') {
		if (method !== 'POST') throw new BizError(t('unauthorized'), 403);
		const userPublicToken = await c.env.kv.get(KvConst.PUBLIC_KEY);
		const publicToken = c.req.header(constant.TOKEN_HEADER);
		if (!userPublicToken || publicToken !== userPublicToken) {
			throw new BizError(t('publicTokenFail'), 401);
		}
		return await next();
	}

	const jwt = c.req.header(constant.TOKEN_HEADER);

	const result = await jwtUtils.verifyToken(c, jwt);

	if (!result || result.gen !== constant.AUTH_GEN) {
		throw new BizError(t('authExpired'), 401);
	}

	// 批次 A：imap token 不走网页 KV 会话校验，改走路径白名单 + 应用密码状态逐请求校验。
	if (result.scope === 'imap') {
		if (!imapPathAllowed(method, path)) {
			throw new BizError(t('imapScopeForbidden'), 403);
		}
		const accountId = Number(result.accountId);
		if (path === '/email/list') {
			const qAccountId = Number(c.req.query('accountId'));
			if (qAccountId && qAccountId !== accountId) {
				throw new BizError(t('imapScopeForbidden'), 403);
			}
		}
		let pwRow = null;
		try {
			pwRow = await c.env.db.prepare(
				`SELECT status, deleted_at, expire_time FROM imap_password
				 WHERE imap_password_id = ? AND user_id = ? AND account_id = ?`
			).bind(Number(result.imapPasswordId) || 0, result.userId, accountId).first();
		} catch (e) {
			pwRow = null;
		}
		const nowUtc = new Date().toISOString().slice(0, 19).replace('T', ' ');
		if (!pwRow || Number(pwRow.status) !== 0 || pwRow.deleted_at
			|| (pwRow.expire_time && pwRow.expire_time <= nowUtc)) {
			throw new BizError(t('authExpired'), 401);
		}
		c.set('user', {
			userId: result.userId,
			accountId,
			email: result.email || '',
			scope: 'imap',
			imapPasswordId: Number(result.imapPasswordId) || 0,
		});
		return await next();
	}

	const { userId, token } = result;
	const authInfo = await c.env.kv.get(KvConst.AUTH_INFO + userId, { type: 'json' });

	if (!authInfo) {
		throw new BizError(t('authExpired'), 401);
	}

	if (!authInfo.tokens.includes(token)) {
		throw new BizError(t('authExpired'), 401);
	}

	const needPerm = routePermKey.get(`${method} ${path}`);
	if (needPerm && authInfo.user.email !== c.env.admin) {
		const permKeys = await permService.userPermKeys(c, authInfo.user.userId);
		if (!permKeys.includes(needPerm)) {
			throw new BizError(t('unauthorized'), 403);
		}
	}

	const refreshTime = dayjs(authInfo.refreshTime).startOf('day');
	const nowTime = dayjs().startOf('day')

	if (!nowTime.isSame(refreshTime)) {
		authInfo.refreshTime = dayjs().toISOString();
		await userService.updateUserInfo(c, authInfo.user.userId);
		// A1 纵深：会话 KV 不存密码哈希/盐
		delete authInfo.user.password;
		delete authInfo.user.salt;
		await c.env.kv.put(KvConst.AUTH_INFO + userId, JSON.stringify(authInfo), { expirationTtl: constant.TOKEN_EXPIRE });
	}

	c.set('user', authInfo.user)

	return await next();
});
