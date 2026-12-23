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

// 批次 A：网关专用入口精确放行（应用密码换 token / 心跳自校验），
///imap/password 等管理接口不在此列，仍需网页登录 token
const exactExclude = [
	'/imap/auth',
	'/imap/heartbeat',
	// AI 批次：MCP 端点精确放行（Bearer API Key 鉴权在 mcp-api 内完成）；
	// /mcp/keys 等管理接口不在此列，仍需网页登录 token
	'/mcp'
];

const exclude = [
	'/login',
	'/register',
	'/oss',
	'/setting/websiteConfig',
	'/webhooks',
	'/public/genToken',
	'/telegram',
	'/test',
	'/oauth'
];

const requirePerms = [
	'/email/send',
	'/email/delete',
	'/account/list',
	'/account/delete',
	'/account/add',
	'/my/delete',
	'/analysis/echarts',
	'/role/add',
	'/role/list',
	'/role/delete',
	'/role/tree',
	'/role/set',
	'/role/setDefault',
	'/allEmail/list',
	'/allEmail/delete',
	'/allEmail/batchDelete',
	'/allEmail/latest',
	'/setting/setBackground',
	'/setting/deleteBackground',
	'/setting/set',
	'/setting/query',
	'/setting/imapGateway',
	'/setting/setBlacklist',
	'/setting/tgStatus',
	'/setting/tgDetectChatId',
	'/setting/tgTest',
	'/setting/tgBroadcast',
	'/setting/tgInstallWebhook',
	'/setting/tgUninstallWebhook',
	'/setting/providers',
	'/setting/providerSave',
	'/setting/providerTest',
	'/setting/webdav',
	'/setting/webdavSave',
	'/setting/webdavTest',
	'/user/delete',
	'/user/setPwd',
	'/user/setStatus',
	'/user/setType',
	'/user/list',
	'/user/restore',
	'/user/resetSendCount',
	'/user/add',
	'/user/deleteAccount',
	'/user/allAccount',
	'/regKey/add',
	'/regKey/list',
	'/regKey/delete',
	'/regKey/clearNotUse',
	'/regKey/history'
];

const premKey = {
	'email:delete': ['/email/delete'],
	'email:send': ['/email/send'],
	'account:add': ['/account/add'],
	'account:query': ['/account/list'],
	'account:delete': ['/account/delete'],
	'my:delete': ['/my/delete'],
	'role:add': ['/role/add'],
	'role:set': ['/role/set','/role/setDefault'],
	'role:query': ['/role/list', '/role/tree'],
	'role:delete': ['/role/delete'],
	'user:query': ['/user/list','/user/allAccount'],
	'user:add': ['/user/add'],
	'user:reset-send': ['/user/resetSendCount'],
	'user:set-pwd': ['/user/setPwd'],
	'user:set-status': ['/user/setStatus', '/user/restore'],
	'user:set-type': ['/user/setType'],
	'user:delete': ['/user/delete','/user/deleteAccount'],
	'all-email:query': ['/allEmail/list','/allEmail/latest'],
	'all-email:delete': ['/allEmail/delete','/allEmail/batchDelete'],
	'setting:query': ['/setting/query', '/setting/tgStatus', '/setting/imapGateway', '/setting/providers', '/setting/webdav'],
	'setting:set': ['/setting/set', '/setting/setBackground','/setting/deleteBackground','/setting/setBlacklist','/setting/tgDetectChatId','/setting/tgTest','/setting/tgBroadcast','/setting/tgInstallWebhook','/setting/tgUninstallWebhook','/setting/providerSave','/setting/providerTest','/setting/webdavSave','/setting/webdavTest'],
	'analysis:query': ['/analysis/echarts'],
	'reg-key:add': ['/regKey/add'],
	'reg-key:query': ['/regKey/list','/regKey/history'],
	'reg-key:delete': ['/regKey/delete','/regKey/clearNotUse'],
};

// 批次 A：imap token（应用密码换出）的方法+路径最小集白名单。
// 只含网关（kxx4988/cloud-mail-imap worker-client/smtp）实际调用的接口；
// 账号/设置/用户管理/应用密码管理等一律不在内，越权返回 403。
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

	if (exactExclude.includes(path)) {
		return await next();
	}

	const index = exclude.findIndex(item => {
		return path.startsWith(item);
	});

	if (index > -1) {
		return await next();
	}

	if (path.startsWith('/public')) {

		const userPublicToken = await c.env.kv.get(KvConst.PUBLIC_KEY);
		const publicToken = c.req.header(constant.TOKEN_HEADER);
		if (publicToken !== userPublicToken) {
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
	// 吊销（停用/删除）或过期后，已签发 token 立即失效，不等 1 小时到期。
	if (result.scope === 'imap') {
		if (!imapPathAllowed(c.req.method, path)) {
			throw new BizError(t('imapScopeForbidden'), 403);
		}
		const accountId = Number(result.accountId);
		// 列表只能拉本应用密码绑定账号（网关固定传 accountId）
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

	const permIndex = requirePerms.findIndex(item => {
		return path.startsWith(item);
	});

	if (permIndex > -1) {

		const permKeys = await permService.userPermKeys(c, authInfo.user.userId);

		const userPaths = permKeyToPaths(permKeys);

		const userPermIndex = userPaths.findIndex(item => {
			return path.startsWith(item);
		});

		if (userPermIndex === -1 && authInfo.user.email !== c.env.admin) {
			throw new BizError(t('unauthorized'), 403);
		}

	}

	const refreshTime = dayjs(authInfo.refreshTime).startOf('day');
	const nowTime = dayjs().startOf('day')

	if (!nowTime.isSame(refreshTime)) {
		authInfo.refreshTime = dayjs().toISOString();
		await userService.updateUserInfo(c, authInfo.user.userId);
		await c.env.kv.put(KvConst.AUTH_INFO + userId, JSON.stringify(authInfo), { expirationTtl: constant.TOKEN_EXPIRE });
	}

	c.set('user',authInfo.user)

	return await next();
});

function permKeyToPaths(permKeys) {

	const paths = [];

	for (const key of permKeys) {
		const routeList = premKey[key];
		if (routeList && Array.isArray(routeList)) {
			paths.push(...routeList);
		}
	}
	return paths;
}
