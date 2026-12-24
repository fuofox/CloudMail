import BizError from "../error/biz-error";
import orm from "../entity/orm";
import {oauth} from "../entity/oauth";
import { and, eq, inArray } from 'drizzle-orm';
import userService from "./user-service";
import loginService from "./login-service";
import cryptoUtils from "../utils/crypto-utils";
import settingService from "./setting-service";
import {t} from '../i18n/i18n';
import jwtUtils from '../utils/jwt-utils';

const oauthService = {

	async bindUser(c, params) {

		const { email, code, bindTicket } = params || {};

		// A2：绑定必须凭 googleLogin 返回的短期签名票据（sub+platform+过期），
		// 不再信任客户端自报 oauthUserId（曾可冒绑任意未绑定 Google 账号）。
		const ticket = await jwtUtils.verifyToken(c, bindTicket || '');
		if (!ticket || ticket.scope !== 'oauth-bind' || ticket.platform !== 'google' || !ticket.sub) {
			throw new BizError('绑定票据无效或已过期，请重新使用 Google 登录', 401);
		}
		const oauthUserId = String(ticket.sub);

		const oauthRow = await this.getById(c, oauthUserId);
		if (!oauthRow) {
			throw new BizError('绑定票据无效或已过期，请重新使用 Google 登录', 401);
		}

		let userRow = await userService.selectByIdIncludeDel(c, oauthRow.userId);

		if (userRow) {
			throw new BizError('用户已绑定有邮箱')
		}

		await loginService.register(c, { email, password: cryptoUtils.genRandomPwd(), code }, true);

		userRow = await userService.selectByEmail(c, email);
		if (!userRow) {
			throw new BizError('绑定失败，请重新使用 Google 登录', 401);
		}

		await orm(c).update(oauth).set({ userId: userRow.userId }).where(and(eq(oauth.oauthUserId, oauthUserId), eq(oauth.platform, 'google'))).run();
		const jwtToken = await loginService.login(c, { email, password: null }, true);

		return { userInfo: oauthRow, token: jwtToken}
	},

	async googleLogin(c, params) {

		const { code, redirectUri } = params || {};

		const setting = await settingService.query(c);
		this.assertEnabled(setting, 'googleSwitch');

		const reqParams = new URLSearchParams()
		reqParams.append('client_id', setting.googleClientId)
		reqParams.append('client_secret', setting.googleClientSecret)
		reqParams.append('code', code)
		reqParams.append('redirect_uri', redirectUri)
		reqParams.append('grant_type', 'authorization_code')

		const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: reqParams.toString()
		});

		if (!tokenRes.ok) {
			throw new BizError(tokenRes.statusText);
		}

		const token = await tokenRes.json();

		const userRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
			headers: {
				Authorization: 'Bearer ' + token.access_token
			}
		});

		if (!userRes.ok) {
			throw new BizError(userRes.statusText);
		}

		const userInfo = await userRes.json();

		userInfo.oauthUserId = String(userInfo.sub);
		userInfo.username = userInfo.email;
		userInfo.name = userInfo.name;
		userInfo.avatar = userInfo.picture;
		userInfo.platform = 'google';

		return await this.saveAndLogin(c, userInfo);
	},

	async saveAndLogin(c, userInfo) {

		const oauthRow = await this.saveUser(c, userInfo);
		const userRow = await userService.selectByIdIncludeDel(c, oauthRow.userId);

		if (!userRow) {
			// A2：未绑定时发短期签名绑定票据（10 分钟），bindUser 验票后才可绑
			const bindTicket = await jwtUtils.generateToken(c, {
				scope: 'oauth-bind', sub: String(oauthRow.oauthUserId), platform: 'google'
			}, 600);
			return { userInfo: oauthRow, token: null, bindTicket };
		}

		const JwtToken = await loginService.login(c, { email: userRow.email, password: null }, true);
		return { userInfo: oauthRow, token: JwtToken };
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
