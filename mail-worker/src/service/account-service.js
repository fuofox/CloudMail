import BizError from '../error/biz-error';
import verifyUtils from '../utils/verify-utils';
import emailUtils from '../utils/email-utils';
import userService from './user-service';
import emailService from './email-service';
import orm from '../entity/orm';
import account from '../entity/account';
import { and, asc, eq, gt, inArray, count, sql, ne, or, lt, desc } from 'drizzle-orm';
import {accountConst, isDel, settingConst} from '../const/entity-const';
import settingService from './setting-service';
import turnstileService from './turnstile-service';
import roleService from './role-service';
import { t } from '../i18n/i18n';
import verifyRecordService from './verify-record-service';
import { assertTempAddressFree, assertNotEnvAdminEmail } from './temp-mail-guard';
import { isEnvAdminSession, isEnvAdminUserRow } from './env-admin';

// 后缀自助注册配额（2026-12-24）：每种域名普通用户 1 / 管理 3 / 超级管理员不限
const RESERVED_PREFIXES = new Set(['admin','postmaster','abuse','webmaster','root','system','mailer-daemon','noreply','no-reply']);
export function domainQuotaLimit(roleRow, isEnvAdmin) {
	if (isEnvAdmin) return null;
	return roleRow?.name === '管理' ? 3 : 1;
}
export function sortDomains(list) {
	return [...(list||[])].sort((a,b)=> String(a).length-String(b).length || String(a).localeCompare(String(b)));
}

const accountService = {

	async add(c, params, userId) {

		const { addEmailVerify , addEmail, manyEmail, addVerifyCount, minEmailPrefix, emailPrefixFilter } = await settingService.query(c);

		let { email, token } = params;


		if (!(addEmail === settingConst.addEmail.OPEN && manyEmail === settingConst.manyEmail.OPEN)) {
			throw new BizError(t('addAccountDisabled'));
		}


		if (!email) {
			throw new BizError(t('emptyEmail'));
		}

		if (!verifyUtils.isEmail(email)) {
			throw new BizError(t('notEmail'));
		}

		if (!c.env.domain.includes(emailUtils.getDomain(email))) {
			throw new BizError(t('notExistDomain'));
		}

		if (emailUtils.getName(email).length < minEmailPrefix) {
			throw new BizError(t('minEmailPrefix', { msg: minEmailPrefix } ));
		}

		if ((emailPrefixFilter || []).some(content => emailUtils.getName(email).includes(content))) {
			throw new BizError(t('banEmailPrefix'));
		}

		// B1/C2：临时邮箱防抢占 + 禁加 env.admin 邮箱（管理员本人主邮箱已存在，
		// 此处拦截他人抢注/冒加）
		assertNotEnvAdminEmail(c, email);
		await assertTempAddressFree(c, email);

		let accountRow = await this.selectByEmailIncludeDel(c, email);

		// B5：存在性统一文案（不区分已注册/已注销，防登录用户枚举他人账号）
		if (accountRow) {
			throw new BizError(t('regUnavailable'));
		}

		if (email.includes('+')) {
			// B4：plus 账号的主地址必须归同一用户且处于正常状态
			const baseEmail = emailUtils.getBaseEmail(email);
			const baseAccount = await this.selectByEmailIncludeDel(c, baseEmail);
			if (!baseAccount || baseAccount.userId !== userId || baseAccount.isDel === isDel.DELETE) {
				throw new BizError(t('notOwner'));
			}
		}

		const userRow = await userService.selectById(c, userId);
		if (!userRow) throw new BizError(t('authExpired'), 401);
		const roleRow = await roleService.selectById(c, userRow.type);

		const isEnvAdmin = await userService.isEnvAdminUser(c, userRow);
		if (!isEnvAdmin) {
			if (!roleRow) throw new BizError('系统配置异常，请联系管理员', 503);
			if (RESERVED_PREFIXES.has(emailUtils.getName(email).toLowerCase().split('+')[0])) {
				throw new BizError('该邮箱名为保留名，不能注册', 403);
			}
			if(!roleService.hasAvailDomainPerm(roleRow.availDomain, email)) {
				throw new BizError(t('noDomainPermAdd'),403)
			}
			// 每域名配额：存量超配额只禁新增，不回收
			const limit = domainQuotaLimit(roleRow, false);
			const domain = emailUtils.getDomain(email);
			const used = await accountService.countUserDomainAccount(c, userId, domain);
			if (used >= limit) throw new BizError(`该域名下邮箱已达上限（${used}/${limit}），请换其他后缀`, 403);
		}

		let addVerifyOpen = false

		if (addEmailVerify === settingConst.addEmailVerify.OPEN) {
			addVerifyOpen = true
			await turnstileService.verify(c, token);
		}

		if (addEmailVerify === settingConst.addEmailVerify.COUNT) {
			addVerifyOpen = await verifyRecordService.isOpenAddVerify(c, addVerifyCount);
			if (addVerifyOpen) {
				await turnstileService.verify(c,token)
			}
		}


		accountRow = await orm(c).insert(account).values({ email: email, userId: userId, name: emailUtils.getName(email) }).returning().get();

		if (addEmailVerify === settingConst.addEmailVerify.COUNT && !addVerifyOpen) {
			const row = await verifyRecordService.increaseAddCount(c);
			addVerifyOpen = row.count >= addVerifyCount
		}

		accountRow.addVerifyOpen = addVerifyOpen
		return accountRow;
	},

	selectByEmailIncludeDel(c, email) {
		return orm(c).select().from(account).where(sql`${account.email} COLLATE NOCASE = ${email}`).get();
	},

	list(c, params, userId) {

		let { accountId, size, lastSort } = params;

		accountId = Number(accountId);
		size = Number(size);
		lastSort = Number(lastSort);

		if (size > 30) {
			size = 30;
		}

		if (!accountId) {
			accountId = 0;
		}

		if(Number.isNaN(lastSort)) {
			lastSort = 9999999999;
		}

		return orm(c).select().from(account).where(
			and(
				eq(account.userId, userId),
				eq(account.isDel, isDel.NORMAL),
					or(
						lt(account.sort, lastSort),
						and(
							eq(account.sort, lastSort),
							gt(account.accountId, accountId)
						)
					))
				)
			.orderBy(desc(account.pinned), desc(account.sort), asc(account.accountId))
			.limit(size)
			.all();
	},

	async delete(c, params, userId) {

		let { accountId } = params;

		const user = await userService.selectById(c, userId);
		const accountRow = await this.selectById(c, accountId);

		if (!user || !accountRow) {
			throw new BizError(t('noUserAccount'));
		}
		if (accountRow.email === user.email) {
			throw new BizError(t('delMyAccount'));
		}

		if (accountRow.userId !== user.userId) {
			throw new BizError(t('noUserAccount'));
		}

		const { syncDelete } = await settingService.query(c);
		if (syncDelete === settingConst.syncDelete.OPEN) {
			await this.physicsDelete(c, { accountId });
			return { count: 1 };
		}

		const r = await orm(c).update(account).set({ isDel: isDel.DELETE, isDefault: 0 }).where(
			and(eq(account.userId, userId),
				eq(account.accountId, accountId)))
			.run();
		if (accountRow.isDefault) await this.ensureDefault(c, userId);
		return { count: r?.meta?.changes || 0 };
	},

	// 默认显示邮箱被删除后回落：主邮箱优先，否则第一个正常账号
	async ensureDefault(c, userId) {
		const existing = await orm(c).select().from(account)
			.where(and(eq(account.userId, userId), eq(account.isDel, isDel.NORMAL), eq(account.isDefault, 1))).get();
		if (existing) return existing;
		const userRow = await userService.selectByIdIncludeDel(c, userId);
		let fallback = userRow ? await orm(c).select().from(account)
			.where(and(eq(account.userId, userId), eq(account.isDel, isDel.NORMAL), sql`${account.email} COLLATE NOCASE = ${userRow.email}`)).get() : null;
		if (!fallback) {
			fallback = await orm(c).select().from(account)
				.where(and(eq(account.userId, userId), eq(account.isDel, isDel.NORMAL)))
				.orderBy(desc(account.sort), asc(account.accountId)).get();
		}
		if (fallback) {
			await orm(c).update(account).set({ isDefault: 1 }).where(eq(account.accountId, fallback.accountId)).run();
			fallback.isDefault = 1;
			await this.syncMainEmail(c, userId, fallback.email).catch(() => {});
		}
		return fallback || null;
	},

	async selectDefault(c, userId) {
		const row = await orm(c).select().from(account)
			.where(and(eq(account.userId, userId), eq(account.isDel, isDel.NORMAL), eq(account.isDefault, 1))).get();
		return row || null;
	},

	// 默认=主邮箱统一：切换默认时同步 user.email（旧主邮箱仍是 account 普通邮箱，邮件不丢）
	async syncMainEmail(c, userId, email) {
		const clash = await c.env.db.prepare('SELECT user_id FROM user WHERE email = ? COLLATE NOCASE AND user_id != ?').bind(email, userId).first();
		if (clash) throw new BizError('该邮箱已被其他用户用作主邮箱');
		const old = await c.env.db.prepare('SELECT email FROM user WHERE user_id = ?').bind(userId).first();
		await c.env.db.prepare('UPDATE user SET email = ? WHERE user_id = ?').bind(email, userId).run();
		// 显示名随主邮箱迁移：旧主邮箱账号的自定义名（非前缀）带到新主邮箱账号
		if (old?.email && old.email.toLowerCase() !== email.toLowerCase()) {
			const oldAcc = await c.env.db.prepare('SELECT name FROM account WHERE user_id = ? AND email = ? COLLATE NOCASE').bind(userId, old.email).first();
			const prefix = old.email.split('@')[0];
			if (oldAcc?.name && oldAcc.name.toLowerCase() !== prefix.toLowerCase()) {
				await c.env.db.prepare('UPDATE account SET name = ? WHERE user_id = ? AND email = ? COLLATE NOCASE').bind(oldAcc.name, userId, email).run();
			}
		}
	},

	// 设为默认显示邮箱：本人可设自己账号；管理员在用户列表操作他人时为该用户设默认
	async setDefault(c, params, callerId) {
		const { accountId } = params;
		const accountRow = await this.selectById(c, accountId);
		if (!accountRow) {
			throw new BizError(t('noUserAccount'));
		}
		if (accountRow.userId !== callerId) {
			const caller = await userService.selectById(c, callerId);
			if (!caller || !await isEnvAdminUserRow(c, caller)) {
				throw new BizError(t('unauthorized'), 403);
			}
		}
		await orm(c).update(account).set({ isDefault: 0 }).where(eq(account.userId, accountRow.userId)).run();
		await orm(c).update(account).set({ isDefault: 1 }).where(eq(account.accountId, accountId)).run();
		await this.syncMainEmail(c, accountRow.userId, accountRow.email);
		return { ...accountRow, isDefault: 1 };
	},

	selectById(c, accountId) {
		return orm(c).select().from(account).where(
			and(eq(account.accountId, accountId),
				eq(account.isDel, isDel.NORMAL)))
			.get();
	},

	async insert(c, params) {
		await orm(c).insert(account).values({ ...params }).returning();
	},

	async insertList(c, list) {
		await orm(c).insert(account).values(list).run();
	},

	async physicsDeleteByUserIds(c, userIds) {
		await emailService.physicsDeleteUserIds(c, userIds);
		await orm(c).delete(account).where(inArray(account.userId,userIds)).run();
	},

	async selectUserAccountCountList(c, userIds, del = isDel.NORMAL) {
		const result = await orm(c)
			.select({
				userId: account.userId,
				count: count(account.accountId)
			})
			.from(account)
			.where(and(
				inArray(account.userId, userIds),
				eq(account.isDel, del)
			))
			.groupBy(account.userId)
		return result;
	},

	async countUserDomainAccount(c, userId, domain) {
		const row = await c.env.db.prepare(
			"SELECT COUNT(*) AS num FROM account WHERE user_id = ? AND is_del = 0 AND lower(substr(email, instr(email,'@')+1)) = lower(?)"
		).bind(userId, domain).first();
		return row?.num || 0;
	},

	async quota(c, userId) {
		const userRow = await userService.selectById(c, userId);
		if (!userRow) throw new BizError(t('authExpired'), 401);
		const roleRow = await roleService.selectById(c, userRow.type);
		const isEnvAdmin = await userService.isEnvAdminUser(c, userRow);
		const limit = domainQuotaLimit(roleRow, isEnvAdmin);
		const domains = [];
		for (const domain of sortDomains(c.env.domain || [])) {
			domains.push({ domain, used: await this.countUserDomainAccount(c, userId, domain), limit });
		}
		return { limit, roleName: isEnvAdmin ? '超级管理员' : (roleRow?.name || '用户'), domains };
	},

	// 管理员禁用/启用某用户邮箱（is_del 切换；默认/主邮箱不可禁用，超管邮箱受保护）
	async adminSetAccountStatus(c, params) {
		const accountId = Number(params?.accountId);
		const disable = Number(params?.isDel) === 1;
		const row = await orm(c).select().from(account).where(eq(account.accountId, accountId)).get();
		if (!row) throw new BizError(t('noUserAccount'));
		const owner = await userService.selectByIdIncludeDel(c, row.userId);
		if (disable && (row.isDefault || (owner && row.email.toLowerCase() === owner.email.toLowerCase()))) {
			throw new BizError('默认/主邮箱不可禁用，请先切换默认邮箱', 403);
		}
		if (c.env.admin && row.email.toLowerCase() === String(c.env.admin).toLowerCase()) {
			throw new BizError('超级管理员邮箱不可禁用', 403);
		}
		await orm(c).update(account).set({ isDel: disable ? isDel.DELETE : isDel.NORMAL, ...(disable ? {isDefault:0} : {}) })
			.where(eq(account.accountId, accountId)).run();
		return { accountId, isDel: disable ? 1 : 0 };
	},

	async countUserAccount(c, userId) {
		const { num } = await orm(c).select({num: count()}).from(account).where(and(eq(account.userId, userId),eq(account.isDel, isDel.NORMAL))).get();
		return num;
	},

	async restoreByEmail(c, email) {
		await orm(c).update(account).set({isDel: isDel.NORMAL}).where(sql`${account.email} COLLATE NOCASE = ${email}`).run();
	},

	async restoreByUserId(c, userId) {
		await orm(c).update(account).set({isDel: isDel.NORMAL}).where(eq(account.userId, userId)).run();
	},

	async setName(c, params, userId) {
		const name = String(params?.name || '');
		const accountId = Number(params?.accountId);
		if (name.length > 30) {
			throw new BizError(t('usernameLengthLimit'));
		}
		const r = await orm(c).update(account).set({name}).where(and(eq(account.userId, userId),eq(account.accountId, accountId))).run();
		return { count: r?.meta?.changes || 0 };
	},

	async allAccount(c, params) {

		let { userId, num, size } = params

		userId = Number(userId)

		num = Number(num)
		size = Number(size)

		if (size > 30) {
			size = 30;
		}

		num = (num - 1) * size;

		const userRow = await userService.selectByIdIncludeDel(c, userId);
		if (!userRow) {
			return { list: [], total: 0, userEmail: '' };
		}

		// 含主邮箱行（可设为默认显示）；主邮箱排最前
		const list = await orm(c).select().from(account).where(eq(account.userId, userId))
			.orderBy(sql`CASE WHEN ${account.email} COLLATE NOCASE = ${userRow.email} THEN 0 ELSE 1 END`, desc(account.sort), asc(account.accountId))
			.limit(size).offset(num);
		const { total } = await orm(c).select({ total: count() }).from(account).where(eq(account.userId, userId)).get();

		return { list, total, userEmail: userRow.email }
	},

	async physicsDelete(c, params) {
		const { accountId } = params
		const accountRow = await orm(c).select().from(account).where(eq(account.accountId, accountId)).get();
		// C2：env.admin 主邮箱账号不可物理删除；委托管理员不能删 env.admin 的账号
		if (accountRow && c.env.admin) {
			const adminEmail = String(c.env.admin).toLowerCase();
			if (accountRow.email.toLowerCase() === adminEmail) {
				throw new BizError('超级管理员主邮箱不可删除', 403);
			}
			const owner = await userService.selectByIdIncludeDel(c, accountRow.userId);
			const actor = c.get?.('user');
			if (owner && await isEnvAdminUserRow(c, owner)
				&& !isEnvAdminSession(c, actor)) {
				throw new BizError('不能对超级管理员执行此操作', 403);
			}
		}
		await emailService.physicsDeleteByAccountId(c, accountId)
		await orm(c).delete(account).where(eq(account.accountId, accountId)).run();
		if (accountRow?.isDefault) await this.ensureDefault(c, accountRow.userId);
	},

	async setAllReceive(c, params, userId) {
		let a = null
		const { accountId } = params;
		const accountRow = await this.selectById(c, accountId);
		if (!accountRow || accountRow.userId !== userId) {
			return { count: 0 };
		}
		await orm(c).update(account).set({ allReceive: accountConst.allReceive.CLOSE }).where(eq(account.userId, userId)).run();
		const r = await orm(c).update(account).set({ allReceive: accountRow.allReceive ? 0 : 1 }).where(eq(account.accountId, accountId)).run();
		return { count: r?.meta?.changes || 0 };
	},

	// 置顶切换：此前实现把主邮箱 sort 设为最高、目标次之，目标永远排不到第一。
	// 现在 pinned=1 排最前（多置顶按 sort 倒序=最近置顶在前），再点取消恢复默认顺序。
	async setAsTop(c, params, userId) {
		const { accountId } = params;
		const row = await orm(c).select().from(account)
			.where(and(eq(account.accountId, accountId), eq(account.userId, userId), eq(account.isDel, isDel.NORMAL))).get();
		if (!row) return { pinned: 0 };
		if (row.pinned) {
			await orm(c).update(account).set({ pinned: 0, sort: 0 }).where(eq(account.accountId, accountId)).run();
			return { pinned: 0 };
		}
		const rows = await orm(c).select({ sort: account.sort }).from(account)
			.where(and(eq(account.userId, userId), eq(account.pinned, 1))).all();
		const maxSort = rows.reduce((m, r) => Math.max(m, r.sort || 0), 0);
		await orm(c).update(account).set({ pinned: 1, sort: maxSort + 1 }).where(eq(account.accountId, accountId)).run();
		return { pinned: 1 };
	}
};

export default accountService;
