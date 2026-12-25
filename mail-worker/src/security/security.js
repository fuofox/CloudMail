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
import { isEnvAdminSession, isEnvAdminUserId } from '../service/env-admin';

// 安全修复 C1：全部鉴权判定改为「方法 + 路径」精确匹配，消除前缀碰撞
// （如 setting:query 的 /setting/webdav 曾是 /setting/webdavSave 的前缀，
// 只读权限可写 WebDAV 配置；/oauth、/telegram 等前缀放行同理收紧为
// 逐条精确路由，带参数段用单段通配 :param 匹配）。

// 匿名放行（各自在 handler 内完成鉴权/校验）：精确方法+路径
const publicRoutes = [
	['GET', '/health'],
	['POST', '/login'],
	['POST', '/register'],
	['GET', '/setting/websiteConfig'],
	['POST', '/public/genToken'],
	['POST', '/oauth/google/login'],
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
	'email:delete': [['DELETE', '/email/delete'], ['DELETE', '/email/recycleDelete'], ['DELETE', '/email/recycleEmpty'], ['DELETE', '/imap/password/:id']],
	'email:send': [['POST', '/email/send']],
	'account:add': [['POST', '/account/add']],
	'account:query': [['GET', '/account/list']],
	'account:delete': [['DELETE', '/account/delete']],
	'role:add': [['POST', '/role/add']],
	'role:set': [['PUT', '/role/set'], ['PUT', '/role/setDefault']],
	'role:query': [['GET', '/role/list'], ['GET', '/role/tree']],
	'role:delete': [['DELETE', '/role/delete']],
	'user:query': [['GET', '/user/list'], ['GET', '/user/allAccount']],
	'user:add': [['POST', '/user/add']],
	'user:reset-send': [['PUT', '/user/resetSendCount']],
	'user:set-pwd': [['PUT', '/user/setPwd']],
	'user:set-status': [['PUT', '/user/setStatus'], ['PUT', '/user/restore'], ['PUT', '/user/accountStatus'], ['DELETE', '/oauth/google/bind/:userId']],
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

// 安全修复第3批 C7：需多权限键同时具备的接口。
// 建/重置 IMAP 应用密码等于发放「可发信+可删信」的长期凭据，
// 须同时持有 email:send 与 email:delete。
const multiPermRoutes = [
	['POST', '/imap/password', ['email:send', 'email:delete']],
	['POST', '/imap/password/reset/:id', ['email:send', 'email:delete']],
	['PUT', '/imap/password/status/:id', ['email:send', 'email:delete']],
];
// C11：/role/selectUse 只给能用到角色下拉的管理权限（用户/注册密钥），
// 普通登录用户不再能枚举全部角色名。
// P6 复测修复：高危设置子接口仅 env.admin，委托 setting:set 不可触碰
// （发信渠道 Key/webhook secret、WebDAV 改投、TG 广播/装卸 webhook、
// 心跳密钥明文）。普通 setting:set 仍可改一般设置（白名单内）。
const envAdminOnlyRoutes = [
	// 删除账户（2026-12-24）：自删接口仅超级管理员 env.admin 可达，
	// 普通用户/管理角色无此权限（my:delete 权限键已移除，见 init 迁移）；
	// 管理员在用户列表删他人走 user:delete + C2 保护，不受影响。
	['DELETE', '/my/delete'],
	['PUT', '/setting/providerSave'], ['POST', '/setting/providerTest'],
	['PUT', '/setting/webdavSave'], ['POST', '/setting/webdavTest'],
	['POST', '/setting/tgTest'], ['POST', '/setting/tgDetectChatId'],
	['POST', '/setting/tgBroadcast'], ['POST', '/setting/tgInstallWebhook'],
	['POST', '/setting/tgUninstallWebhook'], ['GET', '/setting/imapGateway'],
];
const anyPermRoutes = [
	['GET', '/role/selectUse', ['user:query', 'user:add', 'reg-key:query', 'reg-key:add', 'role:query']],
];

// 安全修复第3批 C10：个人接口白名单（本人作用域，handler 内校验归属）。
// 未登记在 public/perm/multi/any/personal 任一表中的接口默认 403，
// 新增接口必须显式登记，杜绝「只要登录就能调」的遗漏面。
const personalRoutes = [
	['PUT', '/account/setAllReceive'], ['PUT', '/account/setAsTop'],
	['PUT', '/account/setDefault'], ['PUT', '/account/setName'], ['GET', '/account/quota'],
	['GET', '/contact/list'], ['POST', '/contact/add'], ['POST', '/contact/batchAdd'],
	['PUT', '/contact/update'], ['DELETE', '/contact/delete'],
	['GET', '/draft/list'], ['PUT', '/draft/update/:id'], ['DELETE', '/draft/delete/:id'],
	['GET', '/email/list'], ['GET', '/email/latest'], ['GET', '/email/detail'],
	['GET', '/email/attList'], ['GET', '/email/storage'],
	['PUT', '/email/read'], ['PUT', '/email/unread'], ['PUT', '/email/move'],
	['PUT', '/email/moveToFolder'], ['PUT', '/email/tag'], ['PUT', '/email/snooze'],
	['POST', '/email/spam'], ['POST', '/email/aiSummary'], ['POST', '/email/aiTranslate'], ['POST', '/email/attText'],
	['PUT', '/email/recycleRestore'],
	['GET', '/folder/list'], ['POST', '/folder/add'], ['PUT', '/folder/update'],
	['DELETE', '/folder/delete'],
	['GET', '/tag/list'], ['POST', '/tag/add'], ['PUT', '/tag/update'],
	['DELETE', '/tag/delete'],
	['GET', '/rule/list'], ['POST', '/rule/add'], ['PUT', '/rule/update'],
	['PUT', '/rule/toggle'], ['DELETE', '/rule/delete'],
	['GET', '/imap/accounts'], ['GET', '/imap/password/list'], ['GET', '/imap/status'],
	['PUT', '/imap/password/name/:id'],
	['DELETE', '/logout'],
	['GET', '/mcp/keys'], ['POST', '/mcp/keys'], ['PUT', '/mcp/keys/:id'],
	['DELETE', '/mcp/keys/:id'],
	['GET', '/my/loginUserInfo'], ['PUT', '/my/resetPassword'],
	['POST', '/oauth/google/bind'], ['DELETE', '/oauth/google/bind'],
	['POST', '/my/avatar'], ['DELETE', '/my/avatar'],
	['GET', '/notify/mine'], ['POST', '/notify/save'], ['POST', '/notify/switches'],
	['POST', '/notify/detect'], ['POST', '/notify/test'],
	['POST', '/notify/cmd/install'], ['POST', '/notify/cmd/uninstall'],
	['POST', '/notify/delete'],
	['GET', '/notify/channels'], ['POST', '/notify/pref'],
	['POST', '/notify/channel/save'], ['POST', '/notify/channel/toggle'],
	['POST', '/notify/channel/delete'], ['POST', '/notify/channel/test'],
	['POST', '/notify/webpush/subscribe'], ['POST', '/notify/webpush/unsubscribe'],
	['POST', '/notify/webpush/test'],
	['GET', '/star/list'], ['POST', '/star/add'], ['DELETE', '/star/cancel'],
];

function matchRouteList(list, method, path) {
	return list.find(([m, p]) => m === method && matchPath(p, path)) || null;
}

function permKeyFor(method, path) {
	const direct = routePermKey.get(`${method} ${path}`);
	if (direct) return direct;
	for (const [key, routes] of Object.entries(permRoutes)) {
		if (routes.some(([m, p]) => m === method && p.includes(':') && matchPath(p, path))) return key;
	}
	return null;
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
				`SELECT status, deleted_at, expire_time, credential_version FROM imap_password
				 WHERE imap_password_id = ? AND user_id = ? AND account_id = ?`
			).bind(Number(result.imapPasswordId) || 0, result.userId, accountId).first();
		} catch (e) {
			pwRow = null;
		}
		const nowUtc = new Date().toISOString().slice(0, 19).replace('T', ' ');
		if (!pwRow || Number(pwRow.status) !== 0 || pwRow.deleted_at
			|| !Number.isSafeInteger(result.credentialVersion)
			|| result.credentialVersion !== pwRow.credential_version
			|| (pwRow.expire_time && pwRow.expire_time <= nowUtc)) {
			throw new BizError(t('authExpired'), 401);
		}
		// C7：imap token 的发信/删信同样挂角色权限键（env.admin 除外），
		// 无 email:send/email:delete 的用户即使持有应用密码也不能经网关发/删。
		const imapNeedPerm = (method === 'POST' && path === '/email/send') ? 'email:send'
			: (method === 'DELETE' && path === '/email/delete') ? 'email:delete' : null;
		if (imapNeedPerm && !await isEnvAdminUserId(c, result.userId, result.email)) {
			const keys = await permService.userPermKeys(c, result.userId);
			if (!keys.includes(imapNeedPerm)) {
				throw new BizError(t('unauthorized'), 403);
			}
		}
		c.set('user', {
			userId: result.userId,
			accountId,
			email: result.email || '',
			isEnvAdmin: await isEnvAdminUserId(c, result.userId, result.email),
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

	// C10 默认拒绝：接口必须登记在 perm/multi/any/personal 表中（或 /oss 读），
	// 未登记一律 403（原 /test 等遗留放行已随此收口，test-api 为空文件无路由）。
	const isOssRead = method === 'GET' && path.startsWith('/oss/');
	const needPerm = permKeyFor(method, path);
	const multiPerm = matchRouteList(multiPermRoutes, method, path);
	const anyPerm = matchRouteList(anyPermRoutes, method, path);
	const isPersonal = !!matchRouteList(personalRoutes, method, path);
	const isEnvAdminRoute = !!matchRouteList(envAdminOnlyRoutes, method, path);
	if (!isOssRead && !needPerm && !multiPerm && !anyPerm && !isPersonal && !isEnvAdminRoute) {
		throw new BizError(t('unauthorized'), 403);
	}
	const isEnvAdmin = isEnvAdminSession(c, authInfo.user)
		|| await isEnvAdminUserId(c, authInfo.user.userId, authInfo.user.email);
	if (isEnvAdmin) authInfo.user.isEnvAdmin = true;
	if (isEnvAdminRoute && !isEnvAdmin) {
		throw new BizError(t('unauthorized'), 403);
	}
	if ((needPerm || multiPerm || anyPerm) && !isEnvAdmin) {
		const permKeys = await permService.userPermKeys(c, authInfo.user.userId);
		if (needPerm && !permKeys.includes(needPerm)) {
			throw new BizError(t('unauthorized'), 403);
		}
		if (multiPerm && !multiPerm[2].every(k => permKeys.includes(k))) {
			throw new BizError(t('unauthorized'), 403);
		}
		if (anyPerm && !anyPerm[2].some(k => permKeys.includes(k))) {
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
