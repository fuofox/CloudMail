import BizError from "../error/biz-error";
import orm from "../entity/orm";
import {oauth} from "../entity/oauth";
import { and, eq, inArray } from 'drizzle-orm';
import userService from "./user-service";
import loginService from "./login-service";
import settingService from "./setting-service";
import {t} from '../i18n/i18n';


// A10：Google id_token 验签（JWKS RS256）+ iss/aud/exp/nonce 校验。
// 此前只凭 userinfo 接口结果信任身份；现要求 token 响应带 id_token 且
// nonce 与发起时随机值一致，防 code/id_token 重放与替换。
function b64urlDecodeBytes(str) {
	let b64 = String(str).replace(/-/g, '+').replace(/_/g, '/');
	while (b64.length % 4) b64 += '=';
	return Uint8Array.from(atob(b64), ch => ch.charCodeAt(0));
}

async function verifyGoogleIdToken(idToken, clientId, nonce) {
	if (!idToken || typeof idToken !== 'string') throw new BizError('Google 登录校验失败', 401);
	const parts = idToken.split('.');
	if (parts.length !== 3) throw new BizError('Google 登录校验失败', 401);
	let header, payload;
	try {
		header = JSON.parse(new TextDecoder().decode(b64urlDecodeBytes(parts[0])));
		payload = JSON.parse(new TextDecoder().decode(b64urlDecodeBytes(parts[1])));
	} catch { throw new BizError('Google 登录校验失败', 401); }
	if (header.alg !== 'RS256' || !header.kid) throw new BizError('Google 登录校验失败', 401);
	const jwksRes = await fetch('https://www.googleapis.com/oauth2/v3/certs', {
		signal: AbortSignal.timeout(10000), redirect: 'manual'
	}).catch(() => null);
	if (!jwksRes?.ok) throw new BizError('Google 登录校验失败', 401);
	const jwks = await jwksRes.json().catch(() => null);
	const jwk = (jwks?.keys || []).find(k => k.kid === header.kid && k.kty === 'RSA');
	if (!jwk) throw new BizError('Google 登录校验失败', 401);
	const key = await crypto.subtle.importKey('jwk', jwk,
		{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']).catch(() => null);
	if (!key) throw new BizError('Google 登录校验失败', 401);
	const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key,
		b64urlDecodeBytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`)).catch(() => false);
	if (!valid) throw new BizError('Google 登录校验失败', 401);
	const now = Math.floor(Date.now() / 1000);
	if (!['accounts.google.com', 'https://accounts.google.com'].includes(payload.iss)
		|| payload.aud !== clientId
		|| !payload.exp || payload.exp < now
		|| !payload.sub
		|| !nonce || payload.nonce !== nonce) {
		throw new BizError('Google 登录校验失败', 401);
	}
	return payload;
}

function assertSiteRedirectUri(c, redirectUri) {
	let url;
	try { url = new URL(String(redirectUri || '')); } catch { throw new BizError('redirect_uri 不合法', 400); }
	if (url.pathname !== '/login') throw new BizError('redirect_uri 不合法', 400);
	const host = url.hostname.toLowerCase();
	const reqHost = String(c.req?.header?.('host') || '').toLowerCase().split(':')[0];
	let domains = c.env.domain;
	if (typeof domains === 'string') { try { domains = JSON.parse(domains); } catch { domains = []; } }
	const siteHosts = (Array.isArray(domains) ? domains : []).map(d => `mail.${String(d).toLowerCase()}`);
	const isLocal = host === 'localhost' || host === '127.0.0.1';
	if (url.protocol !== 'https:' && !isLocal) throw new BizError('redirect_uri 不合法', 400);
	if (!isLocal && host !== reqHost && !siteHosts.includes(host)) {
		throw new BizError('redirect_uri 不合法', 400);
	}
	return url.toString();
}

export function maskEmail(email) {
	const [name, domain] = String(email || '').split('@');
	if (!domain) return '';
	return `${name.slice(0, 3)}***@${domain}`;
}

const oauthService = {

	// 2026-12-24：OAuth 仅已绑定账号可登录，未绑定不自动注册；
	// 绑定必须在登录态下从个人设置发起（googleBind），防串绑。
	async exchangeGoogle(c, params) {
		const { code, codeVerifier, nonce } = params || {};
		const redirectUri = assertSiteRedirectUri(c, params?.redirectUri);
		if (!code || !/^[A-Za-z0-9\-._~]{43,128}$/.test(String(codeVerifier || '')) || !nonce) {
			throw new BizError('Google 登录校验失败，请重新登录', 401);
		}
		const setting = await settingService.query(c);
		this.assertEnabled(setting, 'googleSwitch');
		const reqParams = new URLSearchParams()
		reqParams.append('client_id', setting.googleClientId)
		reqParams.append('client_secret', setting.googleClientSecret)
		reqParams.append('code', code)
		reqParams.append('code_verifier', codeVerifier)
		reqParams.append('redirect_uri', redirectUri)
		reqParams.append('grant_type', 'authorization_code')
		const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: reqParams.toString(),
			signal: AbortSignal.timeout(10000),
			redirect: 'manual'
		}).catch(() => null);
		if (!tokenRes?.ok) throw new BizError('Google 登录失败，请重新登录', 401);
		const token = await tokenRes.json().catch(() => null);
		if (!token?.access_token) throw new BizError('Google 登录失败，请重新登录', 401);
		const idPayload = await verifyGoogleIdToken(token.id_token, setting.googleClientId, String(nonce));
		const userRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
			headers: { Authorization: `Bearer ${token.access_token}` },
			signal: AbortSignal.timeout(10000),
			redirect: 'manual'
		}).catch(() => null);
		if (!userRes?.ok) throw new BizError('Google 登录失败，请重新登录', 401);
		const userInfo = await userRes.json().catch(() => null);
		if (!userInfo || String(userInfo.sub) !== String(idPayload.sub)) {
			throw new BizError('Google 登录校验失败', 401);
		}
		return {
			oauthUserId: String(idPayload.sub),
			username: userInfo.email,
			name: userInfo.name,
			avatar: userInfo.picture,
			platform: 'google'
		};
	},

	async googleLogin(c, params) {
		const userInfo = await this.exchangeGoogle(c, params);
		const oauthRow = await this.getById(c, userInfo.oauthUserId);
		const userRow = oauthRow?.userId ? await userService.selectByIdIncludeDel(c, oauthRow.userId) : null;
		if (!userRow || userRow.isDel) {
			throw new BizError('该 Google 账号未绑定，请先用密码登录后在个人设置绑定', 403);
		}
		const saved = await this.saveUser(c, userInfo);
		const jwtToken = await loginService.login(c, { email: userRow.email, password: null }, true);
		return { userInfo: saved, token: jwtToken };
	},

	// 登录态绑定：当前用户绑定 Google（sub 唯一、一 Google 一用户、一用户一 Google）
	async googleBind(c, params, userId) {
		const userInfo = await this.exchangeGoogle(c, params);
		const row = await this.getById(c, userInfo.oauthUserId);
		if (row?.userId && Number(row.userId) !== Number(userId)) {
			throw new BizError('该 Google 账号已绑定其他用户', 403);
		}
		const mine = await this.getByUserId(c, userId);
		if (mine && String(mine.oauthUserId) !== String(userInfo.oauthUserId)) {
			throw new BizError('已绑定其他 Google 账号，请先解绑', 403);
		}
		if (row) {
			await orm(c).update(oauth).set({ ...userInfo, userId })
				.where(and(eq(oauth.oauthUserId, userInfo.oauthUserId), eq(oauth.platform, 'google'))).run();
		} else {
			await orm(c).insert(oauth).values({ ...userInfo, userId }).run();
		}
		return { bound: true, email: maskEmail(userInfo.username) };
	},

	async getByUserId(c, userId) {
		return await orm(c).select().from(oauth)
			.where(and(eq(oauth.userId, userId), eq(oauth.platform, 'google'))).get();
	},

	async myBinding(c, userId) {
		const row = await this.getByUserId(c, userId);
		return row ? { bound: true, email: maskEmail(row.username) } : { bound: false, email: '' };
	},

	async unbind(c, userId) {
		await orm(c).delete(oauth)
			.where(and(eq(oauth.userId, userId), eq(oauth.platform, 'google'))).run();
	},

	async saveUser(c, userInfo) {

		const userInfoRow = await this.getById(c, userInfo.oauthUserId);

		if (!userInfoRow) {
			return await orm(c).insert(oauth).values(userInfo).returning().get();
		} else {
			return await orm(c).update(oauth).set(userInfo).where(and(eq(oauth.oauthUserId, userInfo.oauthUserId), eq(oauth.platform, 'google'))).returning().get();
		}

	},

	assertEnabled(setting, switchKey) {
		if (setting[switchKey] !== 0) {
			throw new BizError(t('oauthDisabled'));
		}
	},

	async getById(c, oauthUserId) {
		// A2：只认 Google 平台记录，历史 LinuxDo/GitHub 同 id 记录不可冒用
		return await orm(c).select().from(oauth)
			.where(and(eq(oauth.oauthUserId, oauthUserId), eq(oauth.platform, 'google'))).get();
	},

	async deleteByUserId(c, userId) {
		await this.deleteByUserIds(c, [userId]);
	},

	async deleteByUserIds(c, userIds) {
		await orm(c).delete(oauth).where(inArray(oauth.userId, userIds)).run();
	},

	//定时任务凌晨清除未绑定邮箱的oauth用户
	async clearNoBindOathUser(c) {
		await orm(c).delete(oauth).where(eq(oauth.userId, 0)).run();
	},

}

export default  oauthService
