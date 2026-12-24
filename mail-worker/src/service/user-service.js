import BizError from '../error/biz-error';
import accountService from './account-service';
import orm from '../entity/orm';
import user from '../entity/user';
import account from '../entity/account';
import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { emailConst, isDel, roleConst, settingConst, userConst } from '../const/entity-const';
import kvConst from '../const/kv-const';
import KvConst from '../const/kv-const';
import cryptoUtils from '../utils/crypto-utils';
import emailService from './email-service';
import dayjs from 'dayjs';
import permService from './perm-service';
import roleService from './role-service';
import emailUtils from '../utils/email-utils';
import saltHashUtils from '../utils/crypto-utils';
import constant from '../const/constant';
import { t } from '../i18n/i18n'
import reqUtils from '../utils/req-utils';
import verifyUtils from '../utils/verify-utils';
import {oauth} from "../entity/oauth";
import oauthService, { maskEmail } from "./oauth-service";
import settingService from './setting-service';
import starService from './star-service';
import userContext from '../security/user-context';
import r2Service from './r2-service';
import { assertTempAddressFree, assertNotEnvAdminEmail, assertNoPlusMainAccount } from './temp-mail-guard';
import { actorOf, assertNotEnvAdminTarget, assertRolePermSubset } from './perm-service';
import { revokeUserCredentials, purgeUserSubsystems } from './user-revoke';

const userService = {

	async loginUserInfo(c, userId) {

		const userRow = await userService.selectById(c, userId);

		if (!userRow) {
			throw new BizError(t('authExpired'), 401);
		}

		const [account, defaultAccount, roleRow, permKeys] = await Promise.all([
			accountService.selectByEmailIncludeDel(c, userRow.email),
			accountService.selectDefault(c, userId),
			roleService.selectById(c, userRow.type),
			(await userService.isEnvAdminUser(c, userRow)) ? Promise.resolve(['*']) : permService.userPermKeys(c, userId)
		]);

		const user = {};
		user.userId = userRow.userId;
		user.sendCount = userRow.sendCount;
		user.email = userRow.email;
		user.account = account || defaultAccount || null;
		user.defaultAccount = defaultAccount || account || null;
		user.name = (account || defaultAccount)?.name || emailUtils.getName(userRow.email);
		user.permKeys = permKeys;
		user.role = roleRow;
		user.type = userRow.type;
		user.avatarUrl = userRow.avatarKey ? '/oss/' + userRow.avatarKey : '';
		user.googleBind = await oauthService.myBinding(c, userId);

		if (await userService.isEnvAdminUser(c, userRow)) {
			user.role = constant.ADMIN_ROLE
			user.type = 0;
		}

		return user;
	},

	// env.admin 兼容：主邮箱已随默认邮箱切换时，仍以持有 env.admin 账号者为超级管理员
	async isEnvAdminUser(c, userRow) {
		if (!c.env.admin || !userRow) return false;
		if (String(userRow.email).toLowerCase() === String(c.env.admin).toLowerCase()) return true;
		const acc = await accountService.selectByEmailIncludeDel(c, c.env.admin);
		return !!acc && acc.userId === userRow.userId;
	},


	// 用户头像：≤512KB、256–512px、png/jpg/webp（魔数+尺寸服务端校验），存对象存储
	async setAvatar(c, file, userId) {
		if (!file || typeof file.arrayBuffer !== 'function') throw new BizError('请选择头像图片');
		if (file.size > 512 * 1024) throw new BizError('头像大小不能超过 512KB');
		const buf = new Uint8Array(await file.arrayBuffer());
		const info = parseImageInfo(buf);
		if (!info) throw new BizError('仅支持 PNG / JPG / WebP 图片');
		if (info.width < 256 || info.width > 512 || info.height < 256 || info.height > 512) {
			throw new BizError(`头像尺寸须为 256–512px，当前 ${info.width}×${info.height}`);
		}
		const hashBuf = await crypto.subtle.digest('SHA-256', buf);
		const hash = [...new Uint8Array(hashBuf)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
		const key = `avatar/${userId}/${hash}.${info.ext}`;
		await r2Service.putObj(c, key, buf, { contentType: info.mime });
		const old = await userService.selectById(c, userId);
		await orm(c).update(user).set({ avatarKey: key }).where(eq(user.userId, userId)).run();
		if (old?.avatarKey && old.avatarKey !== key) await r2Service.delete(c, old.avatarKey).catch(() => {});
		return { avatarUrl: '/oss/' + key };
	},

	async deleteAvatar(c, userId) {
		const old = await userService.selectById(c, userId);
		await orm(c).update(user).set({ avatarKey: '' }).where(eq(user.userId, userId)).run();
		if (old?.avatarKey) await r2Service.delete(c, old.avatarKey).catch(() => {});
	},

	async resetPassword(c, params, userId) {

		const password = String(params?.password || '');

		if (password.length < 6) {
			throw new BizError(t('pwdMinLength'));
		}
		// C7：本人改密必须验旧密码（防会话被盗后直接改密锁死账号）；
		// 管理员改他人密码走 user:set-pwd 权限，不在此验旧密码。
		if (userContext.getUserId(c) === userId) {
			const me = await this.selectByIdIncludeDel(c, userId);
			const oldPassword = String(params?.oldPassword || '');
			if (!me || !oldPassword
				|| !(await cryptoUtils.verifyPassword(oldPassword, me.salt, me.password))) {
				throw new BizError('旧密码不正确', 403);
			}
		}
		const { salt, hash } = await cryptoUtils.hashPassword(password);
		await orm(c).update(user).set({ password: hash, salt: salt }).where(eq(user.userId, userId)).run();

		// B2：改密联动吊销 MCP Key / TG 绑定 / IMAP 应用密码与 token / KV 会话。
		// 本人改密保留当前网页会话（其它设备下线）；管理员改他人密码全吊销。
		const isSelf = userContext.getUserId(c) === userId;
		const sessionToken = isSelf ? await userContext.getToken(c) : null;
		await revokeUserCredentials(c, [userId], {
			keepSessionUserId: isSelf ? userId : 0,
			keepSessionToken: sessionToken
		});
	},

	selectByEmail(c, email) {
		return orm(c).select().from(user).where(
			and(
				sql`${user.email} COLLATE NOCASE = ${email}`,
				eq(user.isDel, isDel.NORMAL)))
			.get();
	},

	async insert(c, params) {
		const { userId } = await orm(c).insert(user).values({ ...params }).returning().get();
		return userId;
	},

	selectByEmailIncludeDel(c, email) {
		return orm(c).select().from(user).where(sql`${user.email} COLLATE NOCASE = ${email}`).get();
	},

	// 登录入口=主邮箱或用户名（account.name，中英文均可、英文大小写不敏感）；
	// 其他域名邮箱/邮箱前缀不可登录。用户名命中多个不同用户时拒绝。失败统一文案防枚举。
	async selectByLoginIdentifier(c, identifier) {
		const id = String(identifier || '').trim();
		if (!id) return null;
		if (id.includes('@')) return this.selectByEmailIncludeDel(c, id);
		const rows = await orm(c).select({ u: user }).from(account)
			.innerJoin(user, eq(account.userId, user.userId))
			.where(and(eq(account.isDel, isDel.NORMAL), sql`${account.name} COLLATE NOCASE = ${id}`))
			.all();
		const byUser = new Map(rows.map(r => [r.u.userId, r.u]));
		return byUser.size === 1 ? [...byUser.values()][0] : null;
	},

	selectByIdIncludeDel(c, userId) {
		return orm(c).select().from(user).where(eq(user.userId, userId)).get();
	},

	selectById(c, userId) {
		return orm(c).select().from(user).where(
			and(
				eq(user.userId, userId),
				eq(user.isDel, isDel.NORMAL)))
			.get();
	},

	async delete(c, userId) {
		// 删除账户（2026-12-24）：自删仅超级管理员 env.admin 可达（security 同步拦截），
		// 普通用户/管理角色一律 403；删他人走用户列表 physicsDelete（user:delete + C2）。
		if (!actorOf(c).isEnvAdmin) {
			throw new BizError('只有超级管理员可以删除账户', 403);
		}
		const me = await this.selectByIdIncludeDel(c, userId);
		if (me && c.env.admin && me.email.toLowerCase() === String(c.env.admin).toLowerCase()) {
			throw new BizError('超级管理员账号不可删除', 403);
		}
		const { syncDelete } = await settingService.query(c);
		if (syncDelete === settingConst.syncDelete.OPEN) {
			await this.physicsDelete(c, { userIds: String(userId) }, { selfDelete: true });
			return;
		}
		await orm(c).update(user).set({ isDel: isDel.DELETE }).where(eq(user.userId, userId)).run();
		// B2：软删同样吊销全部子系统凭据与会话
		await revokeUserCredentials(c, [userId]);
	},

	async physicsDelete(c, params, opts = {}) {
		let { userIds } = params;
		userIds = String(userIds).split(',').map(Number).filter(Boolean);
		if (!userIds.length) return;
		// C2：委托管理员不能删 env.admin，也不能删自己
		const targets = await orm(c).select({ userId: user.userId, email: user.email, avatarKey: user.avatarKey })
			.from(user).where(inArray(user.userId, userIds)).all();
		const actor = actorOf(c);
		for (const tRow of targets) {
			assertNotEnvAdminTarget(c, tRow.email);
			if (!opts.selfDelete && actor.userId && tRow.userId === actor.userId) {
				throw new BizError('不能删除自己的账号', 403);
			}
			if (c.env.admin && tRow.email.toLowerCase() === String(c.env.admin).toLowerCase()) {
				throw new BizError('超级管理员账号不可删除', 403);
			}
		}
		await revokeUserCredentials(c, userIds);
		await starService.removeByUserIds(c, userIds);
		await accountService.physicsDeleteByUserIds(c, userIds);
		await oauthService.deleteByUserIds(c, userIds);
		// B2：级联清理 mcp/notify/imap/temp/contact/rule/folder/tag/draft/reg-key
		await purgeUserSubsystems(c, userIds);
		for (const tRow of targets) {
			if (tRow.avatarKey) await r2Service.delete(c, tRow.avatarKey).catch(() => {});
		}
		await orm(c).delete(user).where(inArray(user.userId, userIds)).run();
	},

	async list(c, params) {

		let { num, size, email, timeSort, status } = params;

		size = Number(size);
		num = Number(num);
		timeSort = Number(timeSort);
		params.isDel = Number(params.isDel);

		if (isNaN(size)) {
			size = 50;
		}

		if (isNaN(num)) {
			num = 1;
		}

		if (size > 50) {
			size = 50;
		}

		num = (num - 1) * size;

		const conditions = [];

		if (status > -1) {
			conditions.push(eq(user.status, status));
			conditions.push(eq(user.isDel, isDel.NORMAL));
		}


		if (email) {
			conditions.push(sql`${user.email} COLLATE NOCASE LIKE ${email + '%'}`);
		}


		if (params.isDel) {
			conditions.push(eq(user.isDel, params.isDel));
		}


		// C5：列白名单（原 ...user 展开含 password/salt，一并下发前端）
		const query = orm(c).select({
			userId: user.userId,
			email: user.email,
			type: user.type,
			status: user.status,
			createTime: user.createTime,
			activeTime: user.activeTime,
			createIp: user.createIp,
			activeIp: user.activeIp,
			os: user.os,
			browser: user.browser,
			device: user.device,
			sendCount: user.sendCount,
			regKeyId: user.regKeyId,
			isDel: user.isDel,
			username: oauth.username,
			trustLevel: oauth.trustLevel,
			avatar: oauth.avatar,
			name: oauth.name,
			platform: oauth.platform
		}).from(user).leftJoin(oauth, and(eq(oauth.userId, user.userId), eq(oauth.platform, 'google')))
			.where(and(...conditions));


		if (timeSort) {
			query.orderBy(asc(user.userId));
		} else {
			query.orderBy(desc(user.userId));
		}

		const list = await query.limit(size).offset(num);

		const { total } = await orm(c)
			.select({ total: count() })
			.from(user)
			.where(and(...conditions)).get();
		const userIds = list.map(user => user.userId);

		const types = [...new Set(list.map(user => user.type))];

		const [emailCounts, delEmailCounts, sendCounts, delSendCounts, accountCounts, delAccountCounts, roleList, defaultAccounts] = await Promise.all([
			emailService.selectUserEmailCountList(c, userIds, emailConst.type.RECEIVE),
			emailService.selectUserEmailCountList(c, userIds, emailConst.type.RECEIVE, isDel.DELETE),
			emailService.selectUserEmailCountList(c, userIds, emailConst.type.SEND),
			emailService.selectUserEmailCountList(c, userIds, emailConst.type.SEND, isDel.DELETE),
			accountService.selectUserAccountCountList(c, userIds),
			accountService.selectUserAccountCountList(c, userIds, isDel.DELETE),
			roleService.selectByIdsHasPermKey(c, types,'email:send'),
			userIds.length ? orm(c).select({ userId: account.userId, email: account.email }).from(account)
				.where(and(inArray(account.userId, userIds), eq(account.isDel, isDel.NORMAL), eq(account.isDefault, 1))).all() : []
		]);

		const receiveMap = Object.fromEntries(emailCounts.map(item => [item.userId, item.count]));
		const sendMap = Object.fromEntries(sendCounts.map(item => [item.userId, item.count]));
		const accountMap = Object.fromEntries(accountCounts.map(item => [item.userId, item.count]));

		const delReceiveMap = Object.fromEntries(delEmailCounts.map(item => [item.userId, item.count]));
		const delSendMap = Object.fromEntries(delSendCounts.map(item => [item.userId, item.count]));
		const delAccountMap = Object.fromEntries(delAccountCounts.map(item => [item.userId, item.count]));
		const defaultEmailMap = Object.fromEntries(defaultAccounts.map(item => [item.userId, item.email]));

		for (const user of list) {

			const userId = user.userId;

			user.receiveEmailCount = receiveMap[userId] || 0;
			user.sendEmailCount = sendMap[userId] || 0;
			user.accountCount = accountMap[userId] || 0;

			user.delReceiveEmailCount = delReceiveMap[userId] || 0;
			user.delSendEmailCount = delSendMap[userId] || 0;
			user.delAccountCount = delAccountMap[userId] || 0;
			user.defaultEmail = defaultEmailMap[userId] || user.email;
			user.googleBound = user.platform === 'google';
			user.googleEmail = user.googleBound ? maskEmail(user.username) : '';

			const roleIndex = roleList.findIndex(roleRow => user.type === roleRow.roleId);
			let sendAction = {};

			if (roleIndex > -1) {
				sendAction.sendType = roleList[roleIndex].sendType;
				sendAction.sendCount = roleList[roleIndex].sendCount;
				sendAction.hasPerm = true;
			} else {
				sendAction.hasPerm = false;
			}

			if (user.email === c.env.admin) {
				sendAction.sendType = constant.ADMIN_ROLE.sendType;
				sendAction.sendCount = constant.ADMIN_ROLE.sendCount;
				sendAction.hasPerm = true;
				user.type = 0
			}

			user.sendAction = sendAction;
		}

		return { list, total };
	},

	async updateUserInfo(c, userId, recordCreateIp = false) {



		const activeIp = reqUtils.getIp(c);

		const {os, browser, device} = reqUtils.getUserAgent(c);

		const params = {
			os,
			browser,
			device,
			activeIp,
			activeTime: dayjs().format('YYYY-MM-DD HH:mm:ss')
		};

		if (recordCreateIp) {
			params.createIp = activeIp;
		}

		await orm(c)
			.update(user)
			.set(params)
			.where(eq(user.userId, userId))
			.run();
	},

	async setPwd(c, params) {

		const { password, userId } = params;
		const target = await this.selectByIdIncludeDel(c, userId);
		if (!target) throw new BizError(t('notExistUser'));
		assertNotEnvAdminTarget(c, target.email);
		await this.resetPassword(c, { password }, userId);
	},

	async setStatus(c, params) {

		const { status, userId } = params;
		const target = await this.selectByIdIncludeDel(c, userId);
		if (!target) throw new BizError(t('notExistUser'));
		assertNotEnvAdminTarget(c, target.email);
		if (Number(status) === userConst.status.BAN
			&& c.env.admin && target.email.toLowerCase() === String(c.env.admin).toLowerCase()) {
			throw new BizError('超级管理员账号不可禁用', 403);
		}
		const nextStatus = Number(status) === userConst.status.BAN ? userConst.status.BAN : userConst.status.NORMAL;

		await orm(c)
			.update(user)
			.set({ status: nextStatus })
			.where(eq(user.userId, userId))
			.run();

		if (nextStatus === userConst.status.BAN) {
			// B2：禁用联动吊销 MCP/TG/IMAP/KV 会话（解禁后需重新生成/绑定）
			await revokeUserCredentials(c, [userId]);
		}
	},

	async setType(c, params) {

		const { type, userId } = params;
		const target = await this.selectByIdIncludeDel(c, userId);
		if (!target) throw new BizError(t('notExistUser'));
		assertNotEnvAdminTarget(c, target.email);
		// C2：委托管理员不能改自己的角色，赋予角色权限须为自身子集
		const actor = actorOf(c);
		if (!actor.isEnvAdmin && actor.userId === Number(userId)) {
			throw new BizError('不能修改自己的角色', 403);
		}
		await assertRolePermSubset(c, type);

		const roleRow = await roleService.selectById(c, type);

		if (!roleRow) {
			throw new BizError(t('roleNotExist'));
		}

		await orm(c)
			.update(user)
			.set({ type })
			.where(eq(user.userId, userId))
			.run();

	},

	async incrUserSendCount(c, quantity, userId) {
		await orm(c).update(user).set({
			sendCount: sql`${user.sendCount}
	  +
	  ${quantity}`
		}).where(eq(user.userId, userId)).run();
	},

	async updateAllUserType(c, type, curType) {
		await orm(c)
			.update(user)
			.set({ type })
			.where(eq(user.type, curType))
			.run();
	},

	async initAdmin(c) {
		const email = c.env.admin;
		const password = c.env.CLOUD_MAIL_BOOTSTRAP_PASSWORD ?? c.env.password;

		if (!email || !password) {
			return;
		}

		const exist = await userService.selectByEmailIncludeDel(c, email);
		if (exist) {
			return;
		}

		// 默认邮箱同步为主邮箱后，env.admin 可能只是某用户的一个域名邮箱
		// （account 表），user 主邮箱已改走。此时不是首装，绝不能重建管理员：
		// 否则 insert account 撞唯一约束，迁移抛错导致全部认证请求 500。
		const owned = await c.env.db.prepare(
			'SELECT account_id FROM account WHERE lower(email) = lower(?) LIMIT 1'
		).bind(email).first().catch(() => null);
		if (owned) {
			return;
		}
		// 已有任意用户时同样不是首装，不自动创建管理员。
		const anyUser = await c.env.db.prepare(
			'SELECT user_id FROM user LIMIT 1'
		).first().catch(() => null);
		if (anyUser) {
			console.error(`[initAdmin] ALERT: env.admin ${email} not found but users exist, skip auto-create`);
			return;
		}

		// C9：管理员账号不存在而自动重建（首装或被物理删除后）必须告警留痕：
		// 服务端日志 + fork_setting 标记（admin_init_at / admin_init_count），
		// 便于事后审计是否发生过非预期重建。标记写入失败不阻断初始化。
		console.error(`[initAdmin] ALERT: admin account not found, auto-creating ${email} (first install or deleted)`);
		try {
			await c.env.db.prepare(
				`CREATE TABLE IF NOT EXISTS fork_setting (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`
			).run();
			const prev = await c.env.db.prepare(
				`SELECT value FROM fork_setting WHERE key='admin_init_count'`).first();
			const count = (Number(prev?.value) || 0) + 1;
			await c.env.db.batch([
				c.env.db.prepare(`INSERT INTO fork_setting (key, value) VALUES ('admin_init_at', ?)
					ON CONFLICT(key) DO UPDATE SET value=excluded.value`)
					.bind(new Date().toISOString()),
				c.env.db.prepare(`INSERT INTO fork_setting (key, value) VALUES ('admin_init_count', ?)
					ON CONFLICT(key) DO UPDATE SET value=excluded.value`)
					.bind(String(count)),
			]);
			if (count > 1) {
				console.error(`[initAdmin] ALERT: admin auto-created ${count} times in total`);
			}
		} catch (e) {
			console.error('[initAdmin] failed to record init marker:', e.message);
		}

		const role = await roleService.selectDefaultRole(c);
		const { salt, hash } = await cryptoUtils.hashPassword(password);
		const ip = c.req ? reqUtils.getIp(c) : 'Unknown';
		const { os, browser, device } = c.req ? reqUtils.getUserAgent(c) : { os: '', browser: '', device: 'Desktop' };
		const db = orm(c);

		// 并发初始化时，只有实际创建管理员的请求会同时创建邮箱。
		await db.batch([
			db.insert(user).values({
				email,
				type: role?.roleId || 1,
				password: hash,
				salt,
				activeTime: dayjs().format('YYYY-MM-DD HH:mm:ss'),
				createIp: ip,
				activeIp: ip,
				os,
				browser,
				device
			}).onConflictDoNothing(),
			db.insert(account).select(db.select({
				accountId: sql`NULL`,
				email: sql`${email}`,
				name: sql`${emailUtils.getName(email)}`,
				status: sql`${account.status.default}`,
				latestEmailTime: sql`NULL`,
				createTime: account.createTime.default,
				userId: sql`last_insert_rowid()`,
				allReceive: sql`${account.allReceive.default}`,
				sort: sql`${account.sort.default}`,
				isDel: sql`${account.isDel.default}`
			}).from(sql`(SELECT 1)`).where(sql`changes() = 1`))
		]);
	},

	async add(c, params) {

		let { email, type } = params || {};
		const password = String(params?.password || '');

		if (!verifyUtils.isEmail(email)) {
			throw new BizError(t('notEmail'));
		}
		// B4：管理员建号同样禁止 plus 主账号
		assertNoPlusMainAccount(email);

		if (!c.env.domain.includes(emailUtils.getDomain(email))) {
			throw new BizError(t('notEmailDomain'));
		}

		if (password.length < 6) {
			throw new BizError(t('pwdMinLength'));
		}

		assertNotEnvAdminEmail(c, email);
		await assertTempAddressFree(c, email);

		const accountRow = await accountService.selectByEmailIncludeDel(c, email);

		if (accountRow && accountRow.isDel === isDel.DELETE) {
			throw new BizError(t('isDelUser'));
		}

		if (accountRow) {
			throw new BizError(t('isRegAccount'));
		}

		let role;
		if (type === undefined) {
			role = await roleService.selectDefaultRole(c);
			type = role?.roleId;
		} else {
			role = await roleService.selectById(c, type);
		}

		if (!role) {
			throw new BizError(t('roleNotExist'));
		}

		// C2：建号赋予角色权限须为操作者自身子集（默认角色同样校验）
		await assertRolePermSubset(c, type);

		const { salt, hash } = await saltHashUtils.hashPassword(password);

		const userId = await userService.insert(c, { email, password: hash, salt, type });

		await userService.updateUserInfo(c, userId, true);

		await accountService.insert(c, { userId: userId, email, type, name: emailUtils.getName(email) });
	},

	async resetDaySendCount(c) {
		// 仅 UTC 0 点执行，便于配合每小时 cron
		if (new Date().getUTCHours() !== 0) {
			return;
		}
		const roleList = await roleService.selectByIdsAndSendType(c, 'email:send', roleConst.sendType.DAY);
		const roleIds = roleList.map(action => action.roleId);
		await orm(c).update(user).set({ sendCount: 0 }).where(inArray(user.type, roleIds)).run();
	},

	async resetSendCount(c, params) {
		const target = await this.selectByIdIncludeDel(c, params.userId);
		if (target) assertNotEnvAdminTarget(c, target.email);
		await orm(c).update(user).set({ sendCount: 0 }).where(eq(user.userId, params.userId)).run();
	},

	async restore(c, params) {
		const { userId, type } = params
		const target = await this.selectByIdIncludeDel(c, userId);
		if (target) assertNotEnvAdminTarget(c, target.email);
		await orm(c)
			.update(user)
			.set({ isDel: isDel.NORMAL })
			.where(eq(user.userId, userId))
			.run();
		const userRow = await this.selectById(c, userId);
		if (!userRow) throw new BizError(t('notExistUser'));
		await accountService.restoreByEmail(c, userRow.email);

		if (type) {
			await emailService.restoreByUserId(c, userId);
			await accountService.restoreByUserId(c, userId);
		}

	},

	listByRegKeyId(c, regKeyId) {
		return orm(c)
			.select({email: user.email,createTime: user.createTime})
			.from(user)
			.where(eq(user.regKeyId, regKeyId))
			.orderBy(desc(user.userId))
			.all();
	}
};

export default userService;

// 解析 PNG/JPEG/WebP 魔数与宽高（不信任扩展名与 Content-Type）
function parseImageInfo(buf) {
	const u16be = o => (buf[o] << 8) | buf[o + 1];
	const u32be = o => ((buf[o] << 24) | (buf[o + 1] << 16) | (buf[o + 2] << 8) | buf[o + 3]) >>> 0;
	if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
		return { ext: 'png', mime: 'image/png', width: u32be(16), height: u32be(20) };
	}
	if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
		let o = 2;
		while (o + 9 < buf.length) {
			if (buf[o] !== 0xff) { o++; continue; }
			const marker = buf[o + 1];
			if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
				return { ext: 'jpg', mime: 'image/jpeg', height: u16be(o + 5), width: u16be(o + 7) };
			}
			if (marker === 0xd9 || marker === 0xda) break;
			o += 2 + u16be(o + 2);
		}
		return null;
	}
	if (buf.length > 30 && String.fromCharCode(...buf.slice(0, 4)) === 'RIFF' && String.fromCharCode(...buf.slice(8, 12)) === 'WEBP') {
		const fmt = String.fromCharCode(...buf.slice(12, 16));
		if (fmt === 'VP8X') {
			const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
			const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
			return { ext: 'webp', mime: 'image/webp', width: w, height: h };
		}
		if (fmt === 'VP8 ') {
			const w = (buf[26] | (buf[27] << 8)) & 0x3fff;
			const h = (buf[28] | (buf[29] << 8)) & 0x3fff;
			return { ext: 'webp', mime: 'image/webp', width: w, height: h };
		}
		if (fmt === 'VP8L') {
			const bits = buf[21] | (buf[22] << 8) | (buf[23] << 16) | (buf[24] << 24);
			return { ext: 'webp', mime: 'image/webp', width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
		}
	}
	return null;
}
