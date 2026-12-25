import BizError from '../error/biz-error';
import userService from './user-service';
import emailUtils from '../utils/email-utils';
import { isDel, settingConst, userConst } from '../const/entity-const';
import JwtUtils from '../utils/jwt-utils';
import { v4 as uuidv4 } from 'uuid';
import KvConst from '../const/kv-const';
import constant from '../const/constant';
import userContext from '../security/user-context';
import verifyUtils from '../utils/verify-utils';
import accountService from './account-service';
import settingService from './setting-service';
import saltHashUtils from '../utils/crypto-utils';
import cryptoUtils from '../utils/crypto-utils';
import turnstileService from './turnstile-service';
import roleService from './role-service';
import regKeyService from './reg-key-service';
import dayjs from 'dayjs';
import { toUtc } from '../utils/date-uitil';
import { t } from '../i18n/i18n.js';
import verifyRecordService from './verify-record-service';
import { assertTempAddressFree, assertNotEnvAdminEmail, assertNoPlusMainAccount } from './temp-mail-guard';
import { clientIp, ipKey, accountKey, assertUnderLimit, recordHit, clearLimit } from '../utils/rate-limit';

const loginService = {

	async register(c, params, oauth = false) {

		const { email, token, code } = params || {};
		const password = String(params?.password || '');

		// A6：注册尝试限速（IP + 邮箱双维度，KV 固定窗口）
		const regIpKey = ipKey('register', clientIp(c));
		const regAcctKey = await accountKey('register', email);
		await assertUnderLimit(c, regIpKey, 20, '注册尝试过于频繁，请稍后再试');
		await assertUnderLimit(c, regAcctKey, 10, '注册尝试过于频繁，请稍后再试');
		await recordHit(c, regIpKey, 3600);
		await recordHit(c, regAcctKey, 3600);

		let { regKey, register, registerVerify, regVerifyCount, minEmailPrefix, emailPrefixFilter } = await settingService.query(c)

		if (oauth) {
			registerVerify = settingConst.registerVerify.CLOSE;
			register = settingConst.register.OPEN;
		}

		if (register === settingConst.register.CLOSE) {
			throw new BizError(t('regDisabled'));
		}

		if (!verifyUtils.isEmail(email)) {
			throw new BizError(t('notEmail'));
		}

		// B4：主账号禁止 plus 别名（收信按主地址归属，防截获/冲突）
		assertNoPlusMainAccount(email);

		if (emailUtils.getName(email).length < minEmailPrefix) {
			throw new BizError(t('minEmailPrefix', { msg: minEmailPrefix } ));
		}

		if ((emailPrefixFilter || []).some(content => emailUtils.getName(email).includes(content)))  {
			throw new BizError(t('banEmailPrefix'));
		}

		if (emailUtils.getName(email).length > 64) {
			throw new BizError(t('emailLengthLimit'));
		}

		if (password.length > 30) {
			throw new BizError(t('pwdLengthLimit'));
		}

		if (password.length < 6) {
			throw new BizError(t('pwdMinLength'));
		}

		if (!c.env.domain.includes(emailUtils.getDomain(email))) {
			throw new BizError(t('notEmailDomain'));
		}

		let type = null;
		let regKeyId = 0

		if (regKey === settingConst.regKey.OPEN) {
			const result = await this.handleOpenRegKey(c, regKey, code)
			type = result?.type
			regKeyId = result?.regKeyId
		}

		if (regKey === settingConst.regKey.OPTIONAL) {
			const result = await this.handleOpenOptional(c, regKey, code)
			type = result?.type
			regKeyId = result?.regKeyId
		}

		// B1/C2：临时邮箱有效/保留期防抢占 + 禁建 env.admin 邮箱
		assertNotEnvAdminEmail(c, email);
		await assertTempAddressFree(c, email);

		let defType = null

		if (!type) {
			const roleRow = await roleService.selectDefaultRole(c);
			defType = roleRow.roleId
		}


		const roleRow = await roleService.selectById(c, type || defType);
		if (!roleRow) {
			throw new BizError('注册暂不可用，请联系管理员', 503);
		}

		if(!roleService.hasAvailDomainPerm(roleRow.availDomain, email)) {

			if (type) {
				throw new BizError(t('noDomainPermRegKey'),403)
			}

			if (defType) {
				throw new BizError(t('noDomainPermReg'),403)
			}

		}

		let regVerifyOpen = false

		if (registerVerify === settingConst.registerVerify.OPEN) {
			regVerifyOpen = true
			await turnstileService.verify(c,token)
		}

		if (registerVerify === settingConst.registerVerify.COUNT) {
			regVerifyOpen = await verifyRecordService.isOpenRegVerify(c, regVerifyCount);
			if (regVerifyOpen) {
				await turnstileService.verify(c,token)
			}
		}

		// A6：存在性在人机验证后才查，文案统一（不区分已注册/已注销，防枚举）
		const accountRow = await accountService.selectByEmailIncludeDel(c, email);
		if (accountRow) {
			throw new BizError(t('regUnavailable'));
		}

		const { salt, hash } = await saltHashUtils.hashPassword(password);

		let consumedCode = null
		const usingRegKey = regKey !== settingConst.regKey.CLOSE && type

		if (usingRegKey && !await regKeyService.consumeCount(c, code)) {
			if (regKey === settingConst.regKey.OPEN) {
				throw new BizError(t('regKeyInvalid'))
			}
			type = null
			regKeyId = 0
			defType = await this.useDefaultRole(c, email)
		}

		if (usingRegKey && type) {
			consumedCode = code
		}

		let userId

		try {
			userId = await userService.insert(c, { email, regKeyId, password: hash, salt, type: type || defType });
			await accountService.insert(c, { userId: userId, email, name: emailUtils.getName(email) });
		} catch (error) {
			if (consumedCode) {
				await regKeyService.restoreCount(c, consumedCode)
			}
			throw error
		}

		await userService.updateUserInfo(c, userId, true);

		if (registerVerify === settingConst.registerVerify.COUNT && !regVerifyOpen) {
			const row = await verifyRecordService.increaseRegCount(c);
			return {regVerifyOpen: row.count >= regVerifyCount}
		}

		return {regVerifyOpen}

	},

	async registerVerify() {

	},

	async handleOpenRegKey(c, regKey, code) {

		if (!code) {
			throw new BizError(t('emptyRegKey'));
		}

		const regKeyRow = await regKeyService.selectByCode(c, code);

		// A6：注册码不存在/次数用尽/过期统一文案，防逐个试探注册码状态
		if (!regKeyRow || regKeyRow.count <= 0 || !toUtc(regKeyRow.expireTime).isAfter(toUtc())) {
			throw new BizError(t('regKeyInvalid'));
		}

		return { type: regKeyRow.roleId, regKeyId: regKeyRow.regKeyId };
	},

	async useDefaultRole(c, email) {
		const defaultRole = await roleService.selectDefaultRole(c)
		if (!roleService.hasAvailDomainPerm(defaultRole.availDomain, email)) {
			throw new BizError(t('noDomainPermReg'), 403)
		}
		return defaultRole.roleId
	},

	async handleOpenOptional(c, regKey, code) {

		if (!code) {
			return null
		}

		const regKeyRow = await regKeyService.selectByCode(c, code);

		if (!regKeyRow) {
			return null
		}

		if (regKeyRow.count <= 0 || !toUtc(regKeyRow.expireTime).isAfter(toUtc())) {
			return null
		}

		return { type: regKeyRow.roleId, regKeyId: regKeyRow.regKeyId };
	},

	async login(c, params, noVerifyPwd = false) {

		const { email, password, token } = params || {};

		if ((!email || !password) && !noVerifyPwd) {
			throw new BizError(t('emailAndPwdEmpty'));
		}

		// A6：凭据失败限速（IP 30 次/15 分钟、账号 10 次/15 分钟，退避锁定；
		// 成功清账号计数）。验证码策略保持管理员原设置，不额外收紧。
		let failIpKey = null;
		let failAcctKey = null;
		if (!noVerifyPwd) {
			failIpKey = ipKey('login', clientIp(c));
			failAcctKey = await accountKey('login', email);
			await assertUnderLimit(c, failIpKey, 30, '登录失败次数过多，请 15 分钟后再试');
			await assertUnderLimit(c, failAcctKey, 10, '登录失败次数过多，请 15 分钟后再试');
		}

		if (!noVerifyPwd) {
			const { loginVerify, loginVerifyCount = 1 } = await settingService.query(c);
			if (loginVerify === settingConst.loginVerify.OPEN ||
				(loginVerify === settingConst.loginVerify.COUNT && !await verifyRecordService.consumeLoginAttempt(c, loginVerifyCount))) {
				await turnstileService.verify(c, token);
			}
		}

		const userRow = await userService.selectByLoginIdentifier(c, email);

		if (!noVerifyPwd) {
			// A6：不存在/已注销/已禁用/密码错误统一文案 + 同等成本校验，防用户枚举
			let ok = false;
			if (userRow) {
				ok = await cryptoUtils.verifyPassword(password, userRow.salt, userRow.password);
			} else {
				await cryptoUtils.dummyVerify(password);
			}
			if (!userRow || userRow.isDel === isDel.DELETE
				|| userRow.status === userConst.status.BAN || !ok) {
				const ipHit = await recordHit(c, failIpKey, 900);
				await recordHit(c, failAcctKey, 900);
				// 失败退避延迟：随 IP 失败次数递增，上限约 2 秒
				await new Promise(r => setTimeout(r, 250 + Math.min(1750, ipHit.count * 100)));
				throw new BizError(t('loginFail'));
			}
			await clearLimit(c, failAcctKey);
			// A6：旧 SHA-256 哈希登录成功后透明升级为 PBKDF2（失败不阻断登录）
			if (cryptoUtils.isLegacyHash(userRow.password)) {
				try {
					const upgraded = await cryptoUtils.hashPassword(password);
					await c.env.db.prepare('UPDATE user SET password=?, salt=? WHERE user_id=?')
						.bind(upgraded.hash, upgraded.salt, userRow.userId).run();
				} catch (e) {
					console.warn('[login] 密码哈希升级失败:', e.message);
				}
			}
		} else {
			// OAuth 已证明身份：保留明确提示
			if (!userRow) {
				throw new BizError(t('notExistUser'));
			}
			if (userRow.isDel === isDel.DELETE) {
				throw new BizError(t('isDelUser'));
			}
			if (userRow.status === userConst.status.BAN) {
				throw new BizError(t('isBanUser'));
			}
		}

		const uuid = uuidv4();
		const jwt = await JwtUtils.generateToken(c,{ userId: userRow.userId, token: uuid, gen: constant.AUTH_GEN });

		// A1 纵深：会话 KV 只存非敏感用户信息，密码哈希/盐不入 KV
		const sessionUser = { ...userRow, isEnvAdmin: await userService.isEnvAdminUser(c, userRow) };
		delete sessionUser.password;
		delete sessionUser.salt;
		let authInfo = await c.env.kv.get(KvConst.AUTH_INFO + userRow.userId, { type: 'json' });

		if (authInfo && (authInfo.user.email === userRow.email)) {

			if (authInfo.tokens.length > 10) {
				authInfo.tokens.shift();
			}

			authInfo.user = sessionUser;
			authInfo.tokens.push(uuid);

		} else {

			authInfo = {
				tokens: [],
				user: sessionUser,
				refreshTime: dayjs().toISOString()
			};

			authInfo.tokens.push(uuid);

		}

		authInfo.user = sessionUser;
		await userService.updateUserInfo(c, userRow.userId);

		await c.env.kv.put(KvConst.AUTH_INFO + userRow.userId, JSON.stringify(authInfo), { expirationTtl: constant.TOKEN_EXPIRE });
		return jwt;
	},

	async logout(c, userId) {
		const token = await userContext.getToken(c);
		const authInfo = await c.env.kv.get(KvConst.AUTH_INFO + userId, { type: 'json' });
		if (!authInfo?.tokens) return;
		const index = authInfo.tokens.findIndex(item => item === token);
		if (index < 0) return;
		authInfo.tokens.splice(index, 1);
		await c.env.kv.put(KvConst.AUTH_INFO + userId, JSON.stringify(authInfo), { expirationTtl: constant.TOKEN_EXPIRE });
	}

};

export default loginService;
