import orm from '../entity/orm';
import email from '../entity/email';
import { emailListColumns, emailBriefColumns, EMAIL_LIST_TEXT_LEN } from '../lib/email-list-columns';
import { attConst, emailConst, isDel, settingConst } from '../const/entity-const';
import { and, desc, eq, gt, inArray, notInArray, lt, count, asc, sql, ne, or, like, lte, gte, isNull } from 'drizzle-orm';
import { star } from '../entity/star';
import settingService from './setting-service';
import accountService from './account-service';
import BizError from '../error/biz-error';
import emailUtils from '../utils/email-utils';
import fileUtils from '../utils/file-utils';
import { Resend } from 'resend';
import { sanitizeProviderError } from '../providers/const';
import { cleanDisplayName, cleanSubject, cleanMessageId, cleanAttachmentName, cleanContentId } from '../utils/mail-headers';
import attService from './att-service';
import { parseHTML } from 'linkedom';
import userService from './user-service';
import roleService from './role-service';
import user from '../entity/user';
import starService from './star-service';
import dayjs from 'dayjs';
import kvConst from '../const/kv-const';
import { t } from '../i18n/i18n'
import domainUtils from '../utils/domain-uitls';
import account from "../entity/account";
import { att } from '../entity/att';
import telegramService from './telegram-service';
import { isEnvAdminUserRow, envAdminUserId } from './env-admin';
import webhookService from './webhook-service';
import forwardMime from '../utils/forward-mime';
import verifyUtils from '../utils/verify-utils';
import { notifyMailWsFromContext } from '../websocket/notify';
import proxyService from './proxy-service';
import organizeService from './organize-service';
import { emailTag } from '../entity/organize';
import { CLEAN_SCOPES, buildCleanCandidateQuery, normalizeCleanDays } from '../utils/clean-query';
import providerService from './provider-service';
import permService from './perm-service';
import { signedOssPath } from '../utils/signing';
import { extractVerifyLink } from '../utils/verify-link';

const emailService = {

	async list(c, params, userId) {

		let {
			emailId,
			type,
			accountId,
			size,
			timeSort,
			allReceive,
			full,
			text,
			searchType,
			startDate,
			endDate,
			folder,
			customFolderId,
			tagId,
			snoozed,
			order,
			global,
			recycle,
			deleted,
			spam,
		} = params;

		// fork 新增（第三批）：打开列表时兜底唤醒到期提醒（cron 之外双保险）
		await this.wakeSnoozed(c, userId);

		size = Number(size);
		type = Number(type);
		emailId = Number(emailId) || 0;
		timeSort = Number(timeSort);
		accountId = Number(accountId);
		allReceive = Number(allReceive);
		full = Number(full);
		folder = Number(folder);
		// fork：folder=-1 表示不限文件夹（标签视图跨收件箱/归档/垃圾/自定义文件夹）
		if (![-1, emailConst.folder.INBOX, emailConst.folder.ARCHIVE, emailConst.folder.SPAM].includes(folder)) {
			folder = emailConst.folder.INBOX;
		}
		customFolderId = Number(customFolderId) || 0;
		tagId = Number(tagId) || 0;
		snoozed = Number(snoozed) === 1 ? 1 : 0;
		// 红尘整合第3批：order=asc/desc 统一排序参数（兼容旧 timeSort：1=最早在前）
		if (order === 'asc') timeSort = 1;
		else if (order === 'desc') timeSort = 0;
		// 红尘整合第3批：global=1 跨账号全局搜索（本人全部账号、收发不限、文件夹不限）
		global = Number(global) === 1 ? 1 : 0;
		if (global) allReceive = 1;
		// 红尘整合第 6 批：回收站列表（本人全部账号、收发不限，只看 is_del=1）
		recycle = Number(recycle) === 1 ? 1 : 0;
		if (recycle) allReceive = 1;
		// 批次 A 网关文件夹映射（kxx4988/cloud-mail-imap list 参数）：
		// Trash {deleted:1} = 回收站 is_del=1（收发不限，但只限绑定账号，不全收）；
		// Junk {spam:1} = 垃圾箱 folder=2（仅收件）；INBOX {type:0} = 收件箱 folder=0；
		// Sent {type:1} = 已发送。归档/自定义文件夹邮件不在 IMAP 四文件夹内。
		const gatewayTrash = Number(deleted) === 1;
		const gatewaySpam = Number(spam) === 1;
		if (gatewayTrash) {
			recycle = 1;
			allReceive = 0;
		}
		if (gatewaySpam) {
			type = emailConst.type.RECEIVE;
			folder = emailConst.folder.SPAM;
			allReceive = 0;
		}
		// 稍后看邮件在 IMAP INBOX 中显示（网页仍隐藏到期前），避免客户端看不到新信
		const imapScope = c.get?.('user')?.scope === 'imap';
		// B3：imap token 强制绑定 accountId，关闭 global/allReceive；
		// recycle 只允许网关 Trash 形态且同样限绑定账号（其余 recycle 入口不在白名单）
		if (imapScope) {
			accountId = Number(c.get('user').accountId);
			allReceive = 0;
			global = 0;
			if (!gatewayTrash) recycle = 0;
		}

		if (isNaN(type)) {
			type = 0;
		}

		if (isNaN(accountId)) {
			throw new BizError(t('emptyAccountId'));
		}

		if (isNaN(size)) {
			size = 10;
		}

		if (isNaN(full)) {
			full = 1;
		}

		full = full === 1;

		if (size > 50) {
			size = 50;
		}

		if (isNaN(allReceive)) {
			let accountRow = await accountService.selectById(c, accountId);
			allReceive = accountRow?.allReceive || 0;
		}

		const filters = this.emailListFilters({
			userId,
			accountId,
			type,
			allReceive,
			emailId,
			timeSort,
			text,
			searchType,
			startDate,
			endDate,
			folder,
			customFolderId,
			tagId,
			snoozed,
			global,
			recycle,
			includeSnoozed: imapScope ? 1 : 0,
		});
		const countFilters = this.emailListFilters({
			userId,
			accountId,
			type,
			allReceive,
			withCursor: false,
			text,
			searchType,
			startDate,
			endDate,
			folder,
			customFolderId,
			tagId,
			snoozed,
			global,
			recycle,
			includeSnoozed: imapScope ? 1 : 0,
		});
		const columns = full ? emailListColumns : emailBriefColumns;

		const query = orm(c)
			.select({
				...columns,
				starId: star.starId,
				accountEmail: account.email
			})
			.from(email)
			.leftJoin(
				star,
				and(
					eq(star.emailId, email.emailId),
					eq(star.userId, userId)
				)
			)
			.innerJoin(
				account,
				eq(account.accountId, email.accountId)
			)
			.where(and(...filters));
		if (tagId) {
			query.innerJoin(emailTag, and(eq(emailTag.emailId, email.emailId), eq(emailTag.tagId, tagId), eq(emailTag.userId, userId)));
		}

		if (timeSort) {
			query.orderBy(asc(email.emailId));
		} else {
			query.orderBy(desc(email.emailId));
		}

		const listQuery = query.limit(size).all();

		const totalQueryBuilder = orm(c).select({ total: count() }).from(email)
			.innerJoin(
				account,
				eq(account.accountId, email.accountId)
			)
			.where(and(...countFilters));
		if (tagId) {
			totalQueryBuilder.innerJoin(emailTag, and(eq(emailTag.emailId, email.emailId), eq(emailTag.tagId, tagId), eq(emailTag.userId, userId)));
		}
		const totalQuery = totalQueryBuilder.get();

		const latestEmailQuery = orm(c).select({
			emailId: email.emailId,
			accountId: email.accountId,
			userId: email.userId,
		}).from(email).where(
			and(
				eq(email.userId, userId),
				eq(email.type, type),
				eq(email.isDel, isDel.NORMAL),
				snoozed ? undefined
					: folder >= 0 ? eq(email.folder, type === emailConst.type.RECEIVE ? folder : emailConst.folder.INBOX) : undefined,
				// 文件夹/标签去除（2026-12-23）：收件箱包含原自定义文件夹邮件兜底可见
				!snoozed && customFolderId && type === emailConst.type.RECEIVE && folder === emailConst.folder.INBOX ? eq(email.customFolderId, customFolderId) : undefined,
				snoozed ? gt(email.snoozeUntil, Date.now())
					: type === emailConst.type.RECEIVE && folder === emailConst.folder.INBOX && !customFolderId
						? or(isNull(email.snoozeUntil), lte(email.snoozeUntil, Date.now()))
						: undefined,
				allReceive ? undefined : eq(email.accountId, accountId)
			))
			.orderBy(desc(email.emailId)).limit(1).get();

		let [list, totalRow, latestEmail] = await Promise.all([listQuery, totalQuery, latestEmailQuery]);

		list = list.map(item => ({
			...item,
			isStar: item.starId != null ? 1 : 0
		}));

		await organizeService.attachTags(c, list, userId);
		if (full) {
			await this.emailAddAtt(c, list);
			await this.signListContent(c, list);
		} else {
			this.applyListText(list);
		}

		if (!latestEmail) {
			latestEmail = {
				emailId: 0,
				accountId: accountId,
				userId: userId,
			}
		}

		return { list, total: totalRow.total, latestEmail };
	},

	toListText(item) {
		const raw = emailUtils.formatText(item.text) || emailUtils.htmlToListText(item.content);
		return raw.replace(/\s+/g, ' ').trim().slice(0, EMAIL_LIST_TEXT_LEN);
	},

	applyListText(list) {
		for (const item of list) {
			// AI 批次：旧邮件无 verify_link 时，列表阶段即时提取兜底（芯片提示）
			if (!item.verifyLink && Number(item.type) === 0) {
				try {
					item.verifyLink = extractVerifyLink({ subject: item.subject, text: item.text, html: item.content });
				} catch { item.verifyLink = ''; }
			}
			item.listText = this.toListText(item);
			delete item.text;
			delete item.content;
		}
		return list;
	},

	// A9/B6：下发前给正文外链图与内嵌附件签名（存量正文不改，旧 key 兼容）
	async signListContent(c, list) {
		await Promise.all((list || []).map(async item => {
			if (item.content) {
				item.content = await proxyService.signMailContent(c, item.content, item.emailId).catch(() => item.content);
			}
		}));
		return list;
	},

	// 时间范围先通过窄索引筛出 ID，避免逐行读取大字段之后的 create_time。
	createTimeCondition({ startDate, endDate, userId }) {
		if (!startDate && !endDate) return null;
		const parts = [];
		if (userId) parts.push(sql`e.user_id = ${userId}`);
		if (startDate) parts.push(sql`e.create_time >= ${startDate}`);
		if (endDate) parts.push(sql`e.create_time <= ${endDate}`);
		return sql`${email.emailId} IN (SELECT e.email_id FROM email AS e WHERE ${sql.join(parts, sql` AND `)})`;
	},

	// 两个地址分别扫描各自的索引；UNION 去重，避免同时命中时重复计数。
	// 显式指定索引，避免 D1 为 UNION 合并排序而改用表扫描。
	emailAddressCondition(pattern) {
		return sql`${email.emailId} IN (
			SELECT e.email_id FROM email AS e INDEXED BY idx_email_to_email_nocase WHERE e.to_email COLLATE NOCASE LIKE ${pattern}
			UNION
			SELECT e.email_id FROM email AS e INDEXED BY idx_email_send_email_nocase WHERE e.send_email COLLATE NOCASE LIKE ${pattern}
		)`;
	},

	emailListFilters({
		userId,
		accountId,
		type,
		allReceive,
		emailId,
		timeSort,
		withCursor = true,
		text,
		searchType,
		startDate,
		endDate,
		folder = emailConst.folder.INBOX,
		customFolderId = 0,
		tagId = 0,
		snoozed = 0,
		global = 0,
		recycle = 0,
		includeSnoozed = 0,
	}) {
		const now = Date.now();
		const conditions = [
			eq(email.userId, userId),
			// global 全局搜索 / recycle 回收站不限收发；其余按 type
			global || recycle ? ne(email.status, emailConst.status.SAVING) : eq(email.type, type),
			// 回收站只看软删；其余列表一律排除回收站
			eq(email.isDel, recycle ? isDel.DELETE : isDel.NORMAL),
			// 回收站邮件的账号可能已注销（软删），不按账号状态过滤
			recycle ? undefined : eq(account.isDel, isDel.NORMAL),
			// fork：收件按 folder 分收件箱/归档/垃圾，folder=-1 不限（标签视图）；发件恒为 INBOX
			// fork（第三批）：稍后提醒视图不限 folder，只看未到期的提醒邮件
			global || recycle || snoozed ? undefined
				: folder >= 0 ? eq(email.folder, type === emailConst.type.RECEIVE ? folder : emailConst.folder.INBOX) : undefined,
			// 文件夹/标签去除（2026-12-23）：收件箱包含原自定义文件夹邮件兜底可见；
			// 仅显式指定 customFolderId（旧 API）时才按文件夹过滤
			!global && !recycle && !snoozed && customFolderId && type === emailConst.type.RECEIVE && folder === emailConst.folder.INBOX
				? eq(email.customFolderId, customFolderId)
				: undefined,
			// fork（第三批）：提醒中邮件从收件箱隐藏；稍后提醒视图只显示提醒中的；全局搜索不限
			global || recycle || includeSnoozed ? undefined
				: snoozed
					? gt(email.snoozeUntil, now)
					: type === emailConst.type.RECEIVE && folder === emailConst.folder.INBOX && !customFolderId
						? or(isNull(email.snoozeUntil), lte(email.snoozeUntil, now))
						: undefined,
		];
		if (!allReceive) {
			conditions.push(eq(email.accountId, accountId));
		}
		if (withCursor && emailId) {
			conditions.push(timeSort ? gt(email.emailId, emailId) : lt(email.emailId, emailId));
		}

		if (text?.trim() && searchType) {
			const searchText = `%${text.trim()}%`;

			// 红尘整合第3批：全局搜索一框搜主题/发件人/收发地址/正文
			if (searchType === 'all') {
				conditions.push(or(
					sql`${email.subject} COLLATE NOCASE LIKE ${searchText}`,
					sql`${email.name} COLLATE NOCASE LIKE ${searchText}`,
					sql`${email.sendEmail} COLLATE NOCASE LIKE ${searchText}`,
					sql`${email.toEmail} COLLATE NOCASE LIKE ${searchText}`,
					sql`${email.text} COLLATE NOCASE LIKE ${searchText}`,
					sql`${email.content} COLLATE NOCASE LIKE ${searchText}`,
				));
			}

			if (searchType === 'subject') {
				conditions.push(sql`${email.subject} COLLATE NOCASE LIKE ${searchText}`);
			}

			if (searchType === 'content') {
				conditions.push(
					or(
						sql`${email.text} COLLATE NOCASE LIKE ${searchText}`,
						sql`${email.content} COLLATE NOCASE LIKE ${searchText}`,
					)
				);
			}

			if (searchType === 'sender') {
				conditions.push(sql`${email.name} COLLATE NOCASE LIKE ${searchText}`);
			}

			if (searchType === 'senderAddress') {
				conditions.push(sql`${email.sendEmail} COLLATE NOCASE LIKE ${searchText}`);
			}

			if (searchType === 'recipientAddress') {
				conditions.push(sql`${email.toEmail} COLLATE NOCASE LIKE ${searchText}`);
			}
		}

		const timeCond = this.createTimeCondition({ startDate, endDate, userId });
		if (timeCond) conditions.push(timeCond);

		return conditions;
	},

	allEmailListFilters({ emailId, name, subject, accountEmail, userEmail, type, timeSort, withCursor = true, text, searchType, startDate, endDate }) {
		const conditions = [
			ne(email.status, emailConst.status.SAVING)
		];

		if (type === 'send') {
			conditions.push(eq(email.type, emailConst.type.SEND));
		}

		if (type === 'receive') {
			conditions.push(eq(email.type, emailConst.type.RECEIVE));
		}

		if (type === 'delete') {
			conditions.push(eq(email.isDel, isDel.DELETE));
		} else {
			// 全部邮件/无人收件默认排除回收站（第 6 批）
			conditions.push(eq(email.isDel, isDel.NORMAL));
		}

		if (type === 'noone') {
			conditions.push(eq(email.status, emailConst.status.NOONE));
		}

		if (userEmail) {
			conditions.push(sql`${user.email} COLLATE NOCASE LIKE ${userEmail + '%'}`);
		}

		if (accountEmail) {
			conditions.push(this.emailAddressCondition(accountEmail + '%'));
		}

		if (name) {
			conditions.push(sql`${email.name} COLLATE NOCASE LIKE ${name + '%'}`);
		}

		if (subject) {
			conditions.push(sql`${email.subject} COLLATE NOCASE LIKE ${subject + '%'}`);
		}

		if (text?.trim() && searchType) {
			const searchText = `%${text.trim()}%`;

			if (searchType === 'subject') {
				conditions.push(sql`${email.subject} COLLATE NOCASE LIKE ${searchText}`);
			}

			if (searchType === 'sender') {
				conditions.push(sql`${email.name} COLLATE NOCASE LIKE ${searchText}`);
			}

			if (searchType === 'senderAddress') {
				conditions.push(sql`${email.sendEmail} COLLATE NOCASE LIKE ${searchText}`);
			}

			if (searchType === 'content') {
				conditions.push(or(sql`${email.text} COLLATE NOCASE LIKE ${searchText}`, sql`${email.content} COLLATE NOCASE LIKE ${searchText}`));
			}

			if (searchType === 'recipientAddress') {
				conditions.push(sql`${email.toEmail} COLLATE NOCASE LIKE ${searchText}`);
			}

			if (searchType === 'user') {
				conditions.push(sql`${user.email} COLLATE NOCASE LIKE ${searchText}`);
			}

			if (searchType === 'account') {
				conditions.push(this.emailAddressCondition(searchText));
			}
		}

		const timeCond = this.createTimeCondition({ startDate, endDate });
		if (timeCond) conditions.push(timeCond);

		if (withCursor && emailId) {
			conditions.push(timeSort ? gt(email.emailId, emailId) : lt(email.emailId, emailId));
		}

		return conditions;
	},

	async delete(c, params, userId) {
		const { emailIds } = params || {};
		const emailIdList = [...new Set(String(emailIds ?? '').split(',').map(Number).filter(id => Number.isInteger(id) && id > 0))].slice(0, 500);
		if (!emailIdList.length) return { count: 0 };
		const { syncDelete } = await settingService.query(c);
		// 批次 A：imap token 只能删绑定账号的邮件（进回收站；同步删除开启时同网页语义物理删）
		const imapUser = c.get?.('user');
		const imapAccountId = imapUser?.scope === 'imap' ? Number(imapUser.accountId) : 0;

		if (syncDelete === settingConst.syncDelete.OPEN) {
			const owned = await orm(c).select({ emailId: email.emailId }).from(email)
				.where(and(eq(email.userId, userId),
					imapAccountId ? eq(email.accountId, imapAccountId) : undefined,
					inArray(email.emailId, emailIdList)))
				.all();
			const ownedIds = owned.map(row => row.emailId);
			if (ownedIds.length) {
				await this.physicsDelete(c, { emailIds: ownedIds.join(',') });
			}
			return { count: ownedIds.length };
		}

		// 红尘整合第 6 批：删除进回收站，记录原文件夹与删除时间（同步删除开启时上面已物理删）
		const placeholders = emailIdList.map(() => '?').join(',');
		const r = await c.env.db.prepare(
			`UPDATE email SET prev_folder = folder, prev_custom_folder_id = custom_folder_id,
			        is_del = 1, deleted_at = ?
			 WHERE user_id = ? AND is_del = 0 ${imapAccountId ? 'AND account_id = ?' : ''}
			   AND email_id IN (${placeholders})`
		).bind(Date.now(), userId, ...(imapAccountId ? [imapAccountId] : []), ...emailIdList).run();
		return { count: r?.meta?.changes || 0 };
	},

	// 红尘整合第 6 批：回收站恢复（回原文件夹；原自定义文件夹已删则回落收件箱）
	async recycleRestore(c, params, userId) {
		const emailIds = this.normalizeIds(params?.emailIds);
		if (!emailIds.length) return 0;
		const rows = await orm(c).select({
			emailId: email.emailId, prevFolder: email.prevFolder, prevCustomFolderId: email.prevCustomFolderId,
		}).from(email).where(and(
			eq(email.userId, userId), eq(email.isDel, isDel.DELETE), inArray(email.emailId, emailIds)
		)).all();
		let restored = 0;
		for (const row of rows) {
			let customFolderId = Number(row.prevCustomFolderId) || 0;
			if (customFolderId) {
				const { results } = await c.env.db.prepare(
					'SELECT folder_id FROM mail_folder WHERE folder_id = ? AND user_id = ?'
				).bind(customFolderId, userId).all();
				if (!results?.length) customFolderId = 0;
			}
			const folder = [0, 1, 2].includes(Number(row.prevFolder)) ? Number(row.prevFolder) : 0;
			await orm(c).update(email).set({
				isDel: isDel.NORMAL, deletedAt: null,
				folder: customFolderId ? emailConst.folder.INBOX : folder,
				customFolderId,
			}).where(and(eq(email.emailId, row.emailId), eq(email.userId, userId), eq(email.isDel, isDel.DELETE))).run();
			restored++;
		}
		return restored;
	},

	// 红尘整合第 6 批：回收站彻底删除（仅本人回收站内邮件，物理删含附件）
	async recycleDelete(c, params, userId) {
		const emailIds = this.normalizeIds(params?.emailIds);
		if (!emailIds.length) return 0;
		const rows = await orm(c).select({ emailId: email.emailId }).from(email).where(and(
			eq(email.userId, userId), eq(email.isDel, isDel.DELETE), inArray(email.emailId, emailIds)
		)).all();
		const ids = rows.map(r => r.emailId);
		if (ids.length) await this.physicsDelete(c, { emailIds: ids.join(',') });
		return ids.length;
	},

	// 红尘整合第 6 批：清空本人回收站（分批物理删）
	async recycleEmpty(c, userId) {
		let total = 0;
		while (true) {
			const rows = await orm(c).select({ emailId: email.emailId }).from(email).where(and(
				eq(email.userId, userId), eq(email.isDel, isDel.DELETE), ne(email.status, emailConst.status.SAVING)
			)).limit(95).all();
			if (!rows.length) break;
			await this.physicsDelete(c, { emailIds: rows.map(r => r.emailId).join(',') });
			total += rows.length;
			if (rows.length < 95) break;
		}
		return total;
	},

	// 红尘整合第 6 批：回收站超期物理删（cron 每小时）。
	// 回收站规则优先于星标保护：进回收站即进入倒计时，星标邮件超期同样删除；
	// 第 5 批四范围清理只处理 is_del=0，不重复处理回收站。
	async recycleExpire(c) {
		const setting = await settingService.query(c);
		const days = normalizeCleanDays(setting.recycleDays, 30);
		const cutoff = Date.now() - days * 24 * 3600 * 1000;
		let total = 0;
		while (true) {
			const { results } = await c.env.db.prepare(
				`SELECT email_id AS emailId FROM email
				 WHERE is_del = 1 AND status <> 6 AND deleted_at IS NOT NULL AND deleted_at < ?
				 ORDER BY deleted_at ASC LIMIT 95`
			).bind(cutoff).all();
			if (!results?.length) break;
			await this.physicsDelete(c, { emailIds: results.map(r => r.emailId).join(',') });
			total += results.length;
			if (results.length < 95) break;
		}
		if (total) console.log('recycleExpire summary', total);
		return total;
	},

	receive(c, params, cidAttList, r2domain) {
		params.content = this.imgReplace(params.content, cidAttList, r2domain)
		return orm(c).insert(email).values({ ...params }).returning().get();
	},

	normalizeAddressList(value) {
		if (value == null || value === '') {
			return [];
		}
		const list = Array.isArray(value) ? value : [value];
		const result = [];
		const seen = new Set();
		for (const item of list) {
			const address = String(item ?? '').trim();
			if (!address) {
				continue;
			}
			if (!verifyUtils.isEmail(address)) {
				throw new BizError(t('notEmail'));
			}
			const key = address.toLowerCase();
			if (seen.has(key)) {
				continue;
			}
			seen.add(key);
			result.push(address);
		}
		return result;
	},

	// 发送入口：公共校验、参数准备、渠道选择和结果汇总。
	async send(c, params, userId) {
		// 批次 A：imap token 发信账号必须等于应用密码绑定账号（SMTP MAIL FROM 同理在网关校验）
		const imapUser = c.get?.('user');
		if (imapUser?.scope === 'imap' && Number(params?.accountId) !== Number(imapUser.accountId)) {
			throw new BizError(t('imapScopeForbidden'), 403);
		}
		let {
			accountId, //发送账号id
			name, //发件人名字
			sendType, //发件类型
			emailId, //邮件id，如果是回复邮件会带
			receiveEmail, //收件人邮箱
			ccEmail, //抄送
			bccEmail, //密送
			text, //邮件纯文本
			content, //邮件内容
			subject, //邮件标题
			attachments = [] //附件
		} = params;

		receiveEmail = this.normalizeAddressList(receiveEmail);
		ccEmail = this.normalizeAddressList(ccEmail);
		bccEmail = this.normalizeAddressList(bccEmail);
		if (!Array.isArray(attachments)) attachments = [];
		content = content || '';
		text = text || '';
		// D11：主题/显示名 CRLF 规范化（防邮件头注入）
		subject = cleanSubject(subject || '');
		name = cleanDisplayName(name || '');
		attachments = attachments.map(a => (a && typeof a === 'object')
			? { ...a, filename: cleanAttachmentName(a.filename || a.name), name: cleanAttachmentName(a.name || a.filename),
				...(a.contentId ? { contentId: cleanContentId(a.contentId) } : {}) }
			: a);
		const takenAddress = new Set((receiveEmail || []).map(item => String(item).toLowerCase()));
		ccEmail = ccEmail.filter(address => !takenAddress.has(address.toLowerCase()));
		ccEmail.forEach(address => takenAddress.add(address.toLowerCase()));
		bccEmail = bccEmail.filter(address => !takenAddress.has(address.toLowerCase()));

		const { providers, aggregationEnabled, r2Domain, send, domainList } = await settingService.query(c);

		// 引用正文里的 /proxy?url= 还原成原始外链再发。
		content = proxyService.restoreHtml(content);
		let { imageDataList, html } = await attService.toImageUrlHtml(c, content, userId);

		//判断是否关闭发件功能
		if (send === settingConst.send.CLOSE) {
			throw new BizError(t('disabledSend'), 403);
		}

		const userRow = await userService.selectById(c, userId);
		if (!userRow) throw new BizError(t('authExpired'), 401);
		const roleRow = await roleService.selectById(c, userRow.type);
		const isEnvAdmin = await isEnvAdminUserRow(c, userRow);
		if (!roleRow && !isEnvAdmin) throw new BizError('系统配置异常，请联系管理员', 503);

		// 分开发送不带抄送和密送。
		const separate = params.manyType === 'divide';
		if (separate) {
			ccEmail = [];
			bccEmail = [];
		}
		const copyCount = ccEmail.length + bccEmail.length;
		const quotaCount = receiveEmail.length + copyCount;

		//判断接收方是不是全部为站内邮箱
		const allInternal = [...receiveEmail, ...ccEmail, ...bccEmail].every(email => {
			const domain = '@' + emailUtils.getDomain(email);
			return domainList.includes(domain);
		});

		if (!isEnvAdmin) {

			//发件被禁用
			if (roleRow?.sendType === 'ban') {
				throw new BizError(t('bannedSend'), 403);
			}

			//发件被禁用
			if (roleRow?.sendType === 'internal' && !allInternal) {
				throw new BizError(t('onlyInternalSend'), 403);
			}

		}

		//如果不是管理员，权限设置了发送次数
		if (!isEnvAdmin && roleRow?.sendCount) {

			if (userRow.sendCount >= roleRow.sendCount) {
				if (roleRow.sendType === 'day') throw new BizError(t('daySendLimit'), 403);
				if (roleRow.sendType === 'count') throw new BizError(t('totalSendLimit'), 403);
			}

			if (userRow.sendCount + quotaCount > roleRow.sendCount) {
				if (roleRow.sendType === 'day') throw new BizError(t('daySendLack'), 403);
				if (roleRow.sendType === 'count') throw new BizError(t('totalSendLack'), 403);
			}

		}

		const accountRow = await accountService.selectById(c, accountId);

		if (!accountRow) {
			throw new BizError(t('senderAccountNotExist'));
		}

		if (accountRow.userId !== userId) {
			throw new BizError(t('sendEmailNotCurUser'));
		}

		if (!isEnvAdmin) {
			//用户没有这个域名的使用权限
			if(!roleService.hasAvailDomainPerm(roleRow?.availDomain, accountRow.email)) {
				throw new BizError(t('noDomainPermSend'),403)
			}

		}

		const domain = emailUtils.getDomain(accountRow.email);
		const useCloudflareEmail = !!c.env.email;
		// 批次 C：聚合开启且该域名有已启用已配置渠道时走聚合（按优先级降级）；
		// 聚合关闭、或域名未配置任何渠道时，完全保持原有直连行为零影响。
		const aggCandidates = (!allInternal && aggregationEnabled === 1)
			? providerService.candidateChannels(providers, domain)
			: [];
		const useAggregation = aggCandidates.length > 0;
		// Resend token 现加密存 providers；直连路径需要时才解密（行为与旧明文一致）
		const resendConfigured = providerService.domainConfig(providers, domain).channels.resend.hasKey;
		const resendToken = (!useAggregation && !useCloudflareEmail && !allInternal && resendConfigured)
			? await providerService.getApiKey(c, providers, domain, 'resend')
			: null;

		//如果接收方存在站外邮箱，又没有发信服务
		if (!useAggregation && !useCloudflareEmail && !resendToken && !allInternal) {
			throw new BizError(t('noSendProvider'));
		}

		//没有发件人名字自动截取
		if (!name) {
			name = emailUtils.getName(accountRow.email);
		}

		let emailRow = {
			messageId: null
		};

		//如果是回复邮件
		if (sendType === 'reply') {

			emailRow = await this.selectById(c, emailId);

			// B5：回复引用必须查归属——本人邮件，或无人收件且持 all-email:query
			// （env.admin 恒可）；他人邮件与不存在统一文案，防探测
			let replyAllowed = !!emailRow && Number(emailRow.userId) === Number(userId);
			if (!replyAllowed && emailRow && emailRow.status === emailConst.status.NOONE) {
				replyAllowed = isEnvAdmin
					|| (await permService.userPermKeys(c, userId)).includes('all-email:query');
			}
			if (!replyAllowed) {
				throw new BizError(t('notExistEmailReply'));
			}

		}

		const sendParams = {
			name,
			accountEmail: accountRow.email,
			receiveEmail,
			ccEmail,
			bccEmail,
			subject,
			text,
			html,
			attachments: [...imageDataList, ...attachments],
			sendType,
			messageId: cleanMessageId(emailRow.messageId)
		};

		if (imageDataList.length > 10) {
			throw new BizError(t('imageAttLimit'));
		}
		if (attachments.length > 10) {
			throw new BizError(t('attLimit'));
		}

		if (!allInternal) {
			const perMessageCount = (separate ? 1 : receiveEmail.length) + copyCount;
			if (perMessageCount > 50) {
				throw new BizError(t('recipientLimit'));
			}
		}

		// sendParams 用于渠道请求，saveParams 保留保存记录所需的账号、权限和附件数据。
		const context = {
			separate, allInternal, useCloudflareEmail, resendToken, sendParams,
			saveParams: {
				accountId, userId, name, subject, text, html,
				sendEmail: accountRow.email,
				ccEmail, bccEmail,
				messageId: cleanMessageId(emailRow.messageId),
				sendType, useCloudflareEmail, roleRow, r2Domain,
				imageDataList, attachments
			}
		};

		// 全部站内收件人走本地投递；聚合开启且域名已配置渠道走聚合降级；
		// 其余保持原有顺序：优先 CF，其次 Resend 直连。
		let deliveries;
		if (allInternal) {
			deliveries = this.sendInternal(c, context);
		} else if (useAggregation) {
			deliveries = providerService.sendAggregated(c, {
				domain, providers, separate, sendParams, saveParams: context.saveParams,
				save: params => this.saveSentEmail(c, params),
				toBase64: attachment => this.toAttachmentBase64(attachment)
			});
		} else if (useCloudflareEmail) {
			deliveries = this.sendCloudflare(c, context);
		} else {
			deliveries = this.sendResend(c, context);
		}

		const emailResults = [];
		let sendError = '';

		// 渠道每完成一组发送并保存记录后返回结果，后续发送失败仍保留已完成部分。
		for await (const delivery of deliveries) {
			if (delivery.error) {
				sendError = delivery.error.message;
				break;
			}

			emailResults.push(...delivery.emails);
		}

		if (!separate) {
			if (sendError) throw new BizError(sendError);
			return emailResults;
		}

		// 分开发送只返回尚未完成的收件人，供前端保留并重试。
		const sentRecipients = emailResults.flatMap(item =>
			JSON.parse(item.recipient).map(recipient => recipient.address)
		);
		return {
			emails: emailResults,
			failedRecipients: sendParams.receiveEmail.filter(address => !sentRecipients.includes(address)),
			error: sendError
		};
	},

	// 站内发送：普通发送共用一条发件记录，分开发送则每人一条，再写入站内收件箱。
	async *sendInternal(c, { separate, sendParams, saveParams }) {
		const recipientGroups = separate
			? sendParams.receiveEmail.map(address => [address])
			: [sendParams.receiveEmail];
		for (const receiveEmail of recipientGroups) {
			const emailResult = await this.saveSentEmail(c, { ...saveParams, receiveEmail, provider: 'internal' });
			const inboxAddresses = [...receiveEmail, ...sendParams.ccEmail, ...sendParams.bccEmail];
			const emailRowList = await this.HandleOnSiteEmail(c, inboxAddresses, emailResult, emailResult.attList);
			await this.forwardOnSiteEmail(c, emailRowList, { sendParams: { ...sendParams, receiveEmail } });
			yield { emails: [emailResult] };
		}
	},

	// CF 发送：普通发送一次提交所有收件人，分开发送逐人调用并保存结果。
	async *sendCloudflare(c, { separate, sendParams, saveParams }) {
		const recipientGroups = separate
			? sendParams.receiveEmail.map(address => [address])
			: [sendParams.receiveEmail];
		for (const receiveEmail of recipientGroups) {
			let result;
			try {
				result = await this.sendByCloudflareEmail(c, { ...sendParams, receiveEmail });
			} catch (error) {
				const clean = sanitizeProviderError(error);
				if (!separate) throw new BizError(`发送失败：${clean}`);
				yield { error: { message: clean } };
				return;
			}
			const emailResult = await this.saveSentEmail(c, {
				...saveParams, receiveEmail, providerId: result.data.id, provider: 'cloudflare'
			});
			yield { emails: [emailResult] };
		}
	},

	// Resend 分开发送一次最多提交 100 封独立邮件，普通发送仍调用单封接口。
	async *sendResend(c, { separate, resendToken, sendParams, saveParams }) {
		if (separate && sendParams.receiveEmail.length > 100) {
			throw new BizError(t('resendRecipientLimit'));
		}
		// 批量接口不支持附件，包含正文转换得到的内嵌附件。
		if (separate && sendParams.attachments.length > 0) {
			throw new BizError(t('resendSeparateAttachments'));
		}
		let result;
		try {
			result = separate
				? await this.sendBatchByResend(resendToken, sendParams)
				: await this.sendByResend(resendToken, sendParams);
		} catch (error) {
			// D10：第三方错误脱敏；网络异常结果未知，提示勿立即重发
			const clean = sanitizeProviderError(error);
			if (!separate) throw new BizError(`发送失败（结果未知，邮件可能已投递，请勿立即重发）：${clean}`);
			yield { error: { message: clean } };
			return;
		}
		if (result.error) {
			yield { error: { message: sanitizeProviderError(result.error.message || result.error.name || 'Resend error') } };
			return;
		}
		// 严格校验模式下，批量返回的邮件 ID 按提交顺序对应各收件人。
		const items = separate
			? sendParams.receiveEmail.map((address, index) => ({
				receiveEmail: [address], id: result.data.data[index].id
			}))
			: [{ receiveEmail: sendParams.receiveEmail, id: result.data?.id }];
		const emails = [];
		for (const item of items) {
			emails.push(await this.saveSentEmail(c, {
				...saveParams, receiveEmail: item.receiveEmail, providerId: item.id, provider: 'resend'
			}));
		}
		yield { emails };
	},

	// 三个渠道共用的发件记录保存：恢复正文图片 URL、保存附件并更新发送计数。
	async saveSentEmail(c, params) {
		const {
			accountId, userId, name, subject, text, html, sendEmail, receiveEmail,
			ccEmail = [], bccEmail = [],
			providerId, provider, messageId, sendType, useCloudflareEmail,
			roleRow, r2Domain, attachments
		} = params;
		const imageDataList = params.imageDataList.map(item => ({
			...item, contentId: `<${item.contentId.replace(/^<|>$/g, '')}>`
		}));
		const emailData = {
			sendEmail, name, subject, text, accountId, userId,
			content: this.imgReplace(html, imageDataList, r2Domain),
			status: (provider === 'cloudflare' || (!provider || provider === 'internal') && useCloudflareEmail)
				? emailConst.status.DELIVERED : emailConst.status.SENT,
			type: emailConst.type.SEND,
			resendEmailId: providerId,
			sendProvider: provider || (useCloudflareEmail ? 'cloudflare' : 'resend'),
			recipient: JSON.stringify(receiveEmail.map(address => ({ address, name: '' }))),
			cc: JSON.stringify(ccEmail.map(address => ({ address, name: '' }))),
			bcc: JSON.stringify(bccEmail.map(address => ({ address, name: '' })))
		};
		if (sendType === 'reply') {
			emailData.inReplyTo = messageId;
			emailData.relation = messageId;
		}
		const deliveredCount = receiveEmail.length + ccEmail.length + bccEmail.length;
		if (roleRow?.sendCount && roleRow.sendType !== 'internal') {
			await userService.incrUserSendCount(c, deliveredCount, userId);
		}

		const emailResult = await orm(c).insert(email).values(emailData).returning().get();

		if (imageDataList.length > 0) {
			await attService.saveArticleAtt(c, imageDataList, userId, accountId, emailResult.emailId);
		}

		if (attachments?.length > 0) {
			await attService.saveSendAtt(c, attachments, userId, accountId, emailResult.emailId);
		}

		const attList = await attService.selectByEmailIds(c, [emailResult.emailId]);
		await Promise.all(attList.map(async attRow => {
			attRow.url = attRow.key ? await signedOssPath(c, attRow.key).catch(() => '') : '';
		}));
		emailResult.attList = attList;
		if (emailResult.content) {
			emailResult.content = await proxyService.signMailContent(c, emailResult.content, emailResult.emailId)
				.catch(() => emailResult.content);
		}

		const dateStr = dayjs().format('YYYY-MM-DD');
		let daySendTotal = await c.env.kv.get(kvConst.SEND_DAY_COUNT + dateStr);

		//记录每天发件次数统计
		if (!daySendTotal) {
			await c.env.kv.put(kvConst.SEND_DAY_COUNT + dateStr, JSON.stringify(deliveredCount), { expirationTtl: 60 * 60 * 24 });
		} else  {
			daySendTotal = Number(daySendTotal) + deliveredCount
			await c.env.kv.put(kvConst.SEND_DAY_COUNT + dateStr, JSON.stringify(daySendTotal), { expirationTtl: 60 * 60 * 24 });
		}

		return emailResult;
	},

	// 附件已在 Resend 处理器中校验，批量接口为每位收件人构造独立邮件。
	async sendBatchByResend(resendToken, params) {
		const resend = new Resend(resendToken);
		const sendForm = {
			from: `${params.name} <${params.accountEmail}>`,
			subject: params.subject,
			text: params.text,
			html: params.html
		};
		if (params.sendType === 'reply' && params.messageId) {
			sendForm.headers = {
				'in-reply-to': params.messageId,
				'references': params.messageId
			};
		}
		return resend.batch.send(params.receiveEmail.map(address => ({
			...sendForm,
			to: [address],
			...(params.ccEmail.length > 0 ? { cc: params.ccEmail } : {}),
			...(params.bccEmail.length > 0 ? { bcc: params.bccEmail } : {})
		})), { batchValidation: 'strict', idempotencyKey: `cm-${crypto.randomUUID()}` });
	},

	async sendByCloudflareEmail(c, params) {
		const sendForm = {
			from: { email: params.accountEmail, name: params.name },
			to: [...params.receiveEmail],
			subject: params.subject
		};

		if (params.ccEmail.length > 0) {
			sendForm.cc = [...params.ccEmail];
		}

		if (params.bccEmail.length > 0) {
			sendForm.bcc = [...params.bccEmail];
		}

		if (params.text) {
			sendForm.text = params.text;
		}

		if (params.html) {
			sendForm.html = params.html;
		}

		const attachments = await this.toCloudflareAttachments(params.attachments);
		if (attachments.length > 0) {
			sendForm.attachments = attachments;
		}

		if (params.sendType === 'reply' && params.messageId) {
			sendForm.headers = {
				'in-reply-to': params.messageId,
				'references': params.messageId
			};
		}

		const result = await c.env.email.send(sendForm);

		return {
			data: {
				id: result.messageId
			}
		};
	},

	async sendByResend(resendToken, params) {
		const resend = new Resend(resendToken);

		const sendForm = {
			from: `${params.name} <${params.accountEmail}>`,
			to: [...params.receiveEmail],
			subject: params.subject,
			text: params.text,
			html: params.html,
			attachments: await this.toResendAttachments(params.attachments)
		};

		if (params.ccEmail.length > 0) {
			sendForm.cc = [...params.ccEmail];
		}

		if (params.bccEmail.length > 0) {
			sendForm.bcc = [...params.bccEmail];
		}

		if (params.sendType === 'reply') {
			sendForm.headers = {
				'in-reply-to': params.messageId,
				'references': params.messageId
			};
		}

		return await resend.emails.send(sendForm, { idempotencyKey: `cm-${crypto.randomUUID()}` });
	},

	async toCloudflareAttachments(attachments) {
		const arrayBufferAttachments = await this.toArrayBufferAttachments(attachments);

		return arrayBufferAttachments.map(attachment => {
			const item = {
				content: attachment.content,
				filename: attachment.filename,
				type: attachment.mimeType || attachment.contentType || attachment.type || 'application/octet-stream',
				disposition: attachment.contentId ? 'inline' : 'attachment'
			};

			if (attachment.contentId) {
				item.contentId = attachment.contentId.replace(/^<|>$/g, '');
			}

			return item;
		});
	},

	async toResendAttachments(attachments = []) {
		const result = [];

		for (const attachment of attachments) {
			const content = await this.toAttachmentBase64(attachment);
			if (!content) {
				continue;
			}

			result.push({
				...attachment,
				content,
				contentType: attachment.contentType || attachment.mimeType || attachment.type || 'application/octet-stream'
			});
		}

		return result;
	},

	async toArrayBufferAttachments(attachments = []) {
		const result = [];

		for (const attachment of attachments) {
			const content = await this.toAttachmentArrayBuffer(attachment);
			if (!content) {
				continue;
			}

			result.push({ ...attachment, content });
		}

		return result;
	},

	async toAttachmentBase64(attachment) {
		let content = attachment.content;

		if (!content) {
			return null;
		}

		if (typeof content === 'string') {
			if (content.startsWith('data:')) {
				content = content.split(',')[1] || content;
			}
			return content.replace(/\s+/g, '');
		}

		const arrayBuffer = await this.toAttachmentArrayBuffer(attachment);
		if (!arrayBuffer) {
			return null;
		}

		const bytes = new Uint8Array(arrayBuffer);
		let binary = '';

		for (let i = 0; i < bytes.length; i += 0x8000) {
			binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
		}

		return btoa(binary);
	},

	async toAttachmentArrayBuffer(attachment) {
		let content = attachment.content;

		if (!content) {
			return null;
		}

		if (content instanceof ArrayBuffer) {
			return content;
		}

		if (content instanceof Uint8Array) {
			return content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength);
		}

		if (typeof content === 'string') {
			if (content.startsWith('data:')) {
				content = content.split(',')[1] || content;
			}
			return fileUtils.base64ToUint8Array(content.replace(/\s+/g, '')).buffer;
		}

		return content;
	},

	//处理站内邮件发送
	async HandleOnSiteEmail(c, receiveEmail, sendEmailData, attList) {

		const { noRecipient  } = await settingService.query(c);

		//查询所有收件人账号信息
		let accountList = await orm(c).select().from(account).where(inArray(sql`${account.email} COLLATE NOCASE`, receiveEmail)).all();

		// 对于含+未精确匹配的收件人，获取基础地址账号
		const plusEmails = receiveEmail.filter(
			e => e.includes('+') && !accountList.some(a => a.email.toLowerCase() === e.toLowerCase())
		);
		const baseAccounts = [];
		if (plusEmails.length > 0) {
			const baseEmails = [...new Set(
				plusEmails.map(e => emailUtils.getBaseEmail(e)).filter(Boolean)
			)];
			const existing = new Set(accountList.map(a => a.email.toLowerCase()));
			const needed = baseEmails.filter(e => !existing.has(e.toLowerCase()));
			if (needed.length > 0) {
				const rows = await orm(c).select().from(account)
					.where(inArray(sql`${account.email} COLLATE NOCASE`, needed)).all();
				baseAccounts.push(...rows);
			}
		}

		// 合并精确匹配和基础地址匹配的账号用于权限查询
		const allAccounts = [...accountList, ...baseAccounts];

		//查询所有收件人权限身份
		const userIds = allAccounts.map(accountRow => accountRow.userId);
		let roleList = await roleService.selectByUserIds(c, userIds);

		const envAdminId = await envAdminUserId(c);

		//封装数据库准备保存到数据库
		const emailDataList = [];

		for (const email of receiveEmail) {

			//把发件人邮件改成收件
			const emailValues = {...sendEmailData}
			emailValues.bcc = '[]';
			emailValues.status = emailConst.status.RECEIVE;
			emailValues.type = emailConst.type.RECEIVE;
			emailValues.toEmail = email;
			emailValues.toName = emailUtils.getName(email);
			emailValues.emailId = null;

			let accountRow = allAccounts.find(accountRow => accountRow.email.toLowerCase() === email.toLowerCase());

			// 精确匹配不到时回退到主地址（去掉 +tag）
			if (!accountRow && email.includes('+')) {
				const baseEmail = emailUtils.getBaseEmail(email);
				accountRow = allAccounts.find(accountRow => accountRow.email.toLowerCase() === baseEmail.toLowerCase());
			}

			//如果收件人存在就把邮件信息改成收件人的
			if (accountRow) {

				//设置给收件人保存
				emailValues.userId = accountRow.userId;
				emailValues.accountId = accountRow.accountId;
				emailValues.type = emailConst.type.RECEIVE;
				emailValues.status = emailConst.status.RECEIVE;

				const roleRow = roleList.find(roleRow => roleRow.userId === accountRow.userId);

				let { banEmail, availDomain } = roleRow;

				//如果收件人没有这个域名的使用权限和有邮件拦截，就把邮件改为拒收状态
				if (!(envAdminId && accountRow.userId === envAdminId)) {

					if (!roleService.hasAvailDomainPerm(availDomain, email)) {
						emailValues.status = emailConst.status.BOUNCED;
						emailValues.message = `The recipient <${email}> is not authorized to use this domain.`;
					} else if(roleService.isBanEmail(banEmail, sendEmailData.sendEmail)) {
						emailValues.status = emailConst.status.BOUNCED;
						emailValues.message = `The recipient <${email}> is disabled from receiving emails.`;
					}

				}

				emailDataList.push(emailValues);

			} else {

				//设置无收件人邮件信息
				emailValues.userId = 0;
				emailValues.accountId = 0;
				emailValues.type = emailConst.type.RECEIVE;
				emailValues.status = emailConst.status.NOONE;

				//如果无人收件关闭改为拒收
				if (noRecipient === settingConst.noRecipient.CLOSE) {
					emailValues.status = emailConst.status.BOUNCED;
					emailValues.message = `Recipient not found: <${email}>`;
				}

				emailDataList.push(emailValues);

			}

		}

		//保存邮件
		const receiveEmailList = emailDataList.filter(emailRow => emailRow.status === emailConst.status.RECEIVE || emailRow.status === emailConst.status.NOONE);
		const emailRowList = [];

		for (const emailData of receiveEmailList) {

			const emailRow = await orm(c).insert(email).values(emailData).returning().get();
			emailRowList.push(emailRow);
			// 站内信同样：有 userId 推收件箱，无人收件只推全部邮件。
			notifyMailWsFromContext(c, emailRow);

			//设置附件保存
			for (const attRow of attList) {
				const attValues = {...attRow};
				attValues.emailId = emailRow.emailId;
				attValues.accountId = emailRow.accountId;
				attValues.userId = emailRow.userId;
				attValues.attId = null;
				await orm(c).insert(att).values(attValues).run();
			}

		}

		const bouncedEmail = emailDataList.find(emailRow => emailRow.status === emailConst.status.BOUNCED);


		let status = emailConst.status.DELIVERED;
		let message = ''
		//如果有拒收邮件，就把发件人的邮件改成拒收
		if (bouncedEmail) {
			const messageJson = { message: bouncedEmail.message };
			message = JSON.stringify(messageJson);
			status = emailConst.status.BOUNCED;
		}

		await orm(c).update(email).set({ status, message: message }).where(eq(email.emailId, sendEmailData.emailId)).run();

		return emailRowList;
	},

	// 规则转发：只按所属用户登录邮箱匹配，名单仍存在 rule_email。
	matchForwardRule({ ruleEmail, userEmail }) {
		const users = String(ruleEmail || '').split(',').map(item => item.trim().toLowerCase()).filter(Boolean);
		return !!(userEmail && users.includes(String(userEmail).toLowerCase()));
	},

	//站内邮件不经过 email 事件，在这里按转发规则推送
	async forwardOnSiteEmail(c, emailRowList, { sendParams }) {

		const { tgBotStatus, tgChatId, forwardStatus, forwardEmail, webhookStatus, webhookUrl, webhookRetry, webhookSecret, webhookFullPayload, ruleEmail, ruleType } = await settingService.query(c);

		if (ruleType === settingConst.ruleType.RULE) {
			const userIds = [...new Set(emailRowList.map(row => row.userId).filter(Boolean))];
			const userRows = userIds.length
				? await orm(c).select({ userId: user.userId, email: user.email }).from(user).where(inArray(user.userId, userIds)).all()
				: [];
			const userEmailById = Object.fromEntries(userRows.map(row => [row.userId, row.email]));
			emailRowList = emailRowList.filter(emailRow => this.matchForwardRule({
				ruleEmail,
				userEmail: userEmailById[emailRow.userId]
			}));
		}

		for (const emailRow of emailRowList) {

			//转发到TG（分类开关在 sendEmailToBot 内判断）
			await telegramService.sendEmailToBot(c, emailRow);

			//转发到 Webhook
			if (webhookStatus === settingConst.webhookStatus.OPEN && webhookUrl) {
				await webhookService.sendEmail(c, emailRow, webhookUrl, webhookRetry, webhookSecret, webhookFullPayload);
			}

		}

		//转发到其他邮箱。发件人用站内实际发件人，信头收件人保留原收件人，信封送到已验证地址。
		if (forwardStatus === settingConst.forwardStatus.OPEN && forwardEmail && emailRowList.length > 0) {

			const addresses = forwardEmail.split(',').map(address => address.trim()).filter(Boolean);
			const params = {
				...sendParams,
				attachments: await this.toCloudflareAttachments(sendParams.attachments || []),
				receiveEmail: emailRowList.map(row => ({ address: row.toEmail, name: row.toName || '' })).filter(item => item.address)
			};

			await Promise.all(addresses.map(async address => {

				try {
					const result = await forwardMime.send(c.env.forward, params, address);
					if (result?.error) {
						console.error(`转发邮箱 ${address} 失败：`, result.error);
					}
				} catch (e) {
					console.error(`转发邮箱 ${address} 失败：`, e);
				}

			}));

		}

	},

	imgReplace(content, cidAttList, r2domain) {

		if (!content) {
			return ''
		}

		const { document } = parseHTML(content);

		const images = Array.from(document.querySelectorAll('img'));

		const useAtts = []

		for (const img of images) {

			const src = img.getAttribute('src');
			if (src && src.startsWith('cid:') && cidAttList) {

				const cid = src.replace(/^cid:/, '');
				const attCidIndex = cidAttList.findIndex(cidAtt => cidAtt.contentId.replace(/^<|>$/g, '') === cid);

				if (attCidIndex > -1) {
					const cidAtt = cidAttList[attCidIndex];
					img.setAttribute('src', '{{domain}}' + cidAtt.key);
					useAtts.push(cidAtt)
				}

			}

			r2domain = domainUtils.toOssDomain(r2domain)

			if (src && src.startsWith(r2domain + '/')) {
				img.setAttribute('src', src.replace(r2domain + '/', '{{domain}}'));
			}

		}

		useAtts.forEach(att => {
			att.type = attConst.type.EMBED
		})

		return document.toString();
	},

	selectById(c, emailId) {
		return orm(c).select().from(email).where(
			and(eq(email.emailId, emailId),
				eq(email.isDel, isDel.NORMAL)))
			.get();
	},

	async latest(c, params, userId) {
		await this.wakeSnoozed(c, userId);
		let { emailId, accountId, allReceive } = params;
		allReceive = Number(allReceive);

		if (isNaN(allReceive)) {
			let accountRow = await accountService.selectById(c, accountId);
			allReceive = accountRow?.allReceive || 0;
		}

		const list = await orm(c).select({ ...emailListColumns }).from(email)
			.innerJoin(
				account,
				eq(account.accountId, email.accountId)
			)
			.where(
				and(
					gt(email.emailId, emailId),
					eq(email.userId, userId),
					eq(email.isDel, isDel.NORMAL),
					eq(account.isDel, isDel.NORMAL),
					allReceive ? undefined : eq(email.accountId, accountId),
					eq(email.type, emailConst.type.RECEIVE),
					// fork（第三批）：提醒中的邮件不作为新信推送
					or(isNull(email.snoozeUntil), lte(email.snoozeUntil, Date.now()))
				))
			.orderBy(desc(email.emailId))
			.limit(50);

		await this.emailAddAtt(c, list);
		await this.signListContent(c, list);
		await organizeService.attachTags(c, list, userId);
		await this.attachStarState(c, list, userId);
		for (const item of list) {
			item.listText = this.toListText(item);
		}
		return list;
	},

	async physicsDelete(c, params) {
		let { emailIds } = params;
		emailIds = emailIds.split(',').map(Number);
		await attService.removeByEmailIds(c, emailIds);
		await starService.removeByEmailIds(c, emailIds);
		await orm(c).delete(emailTag).where(inArray(emailTag.emailId, emailIds)).run();
		await orm(c).delete(email).where(inArray(email.emailId, emailIds)).run();
	},

	// C6：all-email 删除入口只删无人收件邮件（内部 physicsDelete 不受限，
	// 供自动清理/用户删除等服务端流程使用）
	async physicsDeleteNoone(c, params) {
		let { emailIds } = params || {};
		const ids = String(emailIds || '').split(',').map(Number).filter(Boolean);
		if (!ids.length) return { count: 0 };
		const rows = await orm(c).select({ emailId: email.emailId }).from(email)
			.where(and(inArray(email.emailId, ids), eq(email.status, emailConst.status.NOONE))).all();
		if (!rows.length) return { count: 0 };
		await this.physicsDelete(c, { emailIds: rows.map(r => r.emailId).join(',') });
		return { count: rows.length };
	},

	async physicsDeleteUserIds(c, userIds) {
		await attService.removeByUserIds(c, userIds);
		await orm(c).delete(email).where(inArray(email.userId, userIds)).run();
	},

	updateEmailStatus(c, params) {
		const { status, resendEmailId, message, provider } = params;
		// 批次 C：webhook 按渠道+邮件 id 回写；Resend 兼容旧记录（send_provider 为空）。
		// 已终态（送达/退信/投诉/失败）不被 sent/delayed 等中间态覆盖。
		const conditions = [eq(email.resendEmailId, resendEmailId)];
		if (provider === 'resend') {
			conditions.push(or(eq(email.sendProvider, 'resend'), isNull(email.sendProvider), eq(email.sendProvider, '')));
		} else if (provider) {
			conditions.push(eq(email.sendProvider, provider));
		}
		// D3 终态防覆盖：中间态（sent/delayed）不覆盖终态；终态互不覆盖，
		// 唯一例外投诉可覆盖已送达（真实时序：送达后被举报垃圾邮件）。
		const st = emailConst.status;
		const blockedCurrent = {
			[st.SENT]: [st.DELIVERED, st.BOUNCED, st.COMPLAINED, st.FAILED, st.DELAYED],
			[st.DELAYED]: [st.DELIVERED, st.BOUNCED, st.COMPLAINED, st.FAILED],
			[st.DELIVERED]: [st.BOUNCED, st.COMPLAINED, st.FAILED],
			[st.BOUNCED]: [st.DELIVERED, st.COMPLAINED, st.FAILED],
			[st.FAILED]: [st.DELIVERED, st.BOUNCED, st.COMPLAINED],
			[st.COMPLAINED]: [st.BOUNCED, st.FAILED],
		}[status];
		if (blockedCurrent?.length) {
			conditions.push(notInArray(email.status, blockedCurrent));
		}
		return orm(c).update(email).set({
			status: status,
			message: message
		}).where(and(...conditions)).returning().get();
	},

	async selectUserEmailCountList(c, userIds, type, del = isDel.NORMAL) {
		const result = await orm(c)
			.select({
				userId: email.userId,
				count: count(email.emailId)
			})
			.from(email)
			.where(and(
				inArray(email.userId, userIds),
				eq(email.type, type),
				eq(email.isDel, del),
				ne(email.status, emailConst.status.SAVING),
			))
			.groupBy(email.userId);
		return result;
	},


	// 给列表附加当前用户星标状态（全部邮件此前不返回 isStar，右键菜单/阅读栏星标状态不准）
	async attachStarState(c, list, userId) {
		if (!list?.length || !userId) {
			(list || []).forEach(item => { item.isStar = item.isStar ? 1 : 0 });
			return list;
		}
		const ids = list.map(item => item.emailId).filter(Boolean);
		const rows = ids.length ? await orm(c).select({ emailId: star.emailId }).from(star)
			.where(and(eq(star.userId, userId), inArray(star.emailId, ids))).all() : [];
		const starred = new Set(rows.map(r => r.emailId));
		list.forEach(item => { item.isStar = starred.has(item.emailId) ? 1 : 0 });
		return list;
	},

	async allList(c, params, userId) {

		let { emailId, size, name, subject, accountEmail, userEmail, type, timeSort, full, text, searchType, startDate, endDate, order } = params;

		size = Number(size);
		emailId = Number(emailId) || 0;
		timeSort = Number(timeSort);
		if (order === 'asc') timeSort = 1;
		else if (order === 'desc') timeSort = 0;
		full = Number(full);

		// C6：全部邮件前端入口已删，后端强制只查无人收件（noone），
		// 持 all-email:query 不再能读全站邮件；无人收件功能不受影响。
		type = 'noone';

		if (isNaN(size)) {
			size = 10;
		}

		if (size > 50) {
			size = 50;
		}

		if (isNaN(full)) {
			full = 1;
		}

		full = full === 1;

		const filters = this.allEmailListFilters({ emailId, name, subject, accountEmail, userEmail, type, timeSort, text, searchType, startDate, endDate });
		const countFilters = this.allEmailListFilters({ emailId, name, subject, accountEmail, userEmail, type, timeSort, text, searchType, startDate, endDate, withCursor: false });
		const searchUser = Boolean(text?.trim() && searchType === 'user');
		const columns = full ? emailListColumns : emailBriefColumns;

		const listWhere = and(...filters);
		const countWhere = and(...countFilters);
		const query = orm(c).select({ ...columns, userEmail: user.email })
			.from(email)
			.leftJoin(user, eq(email.userId, user.userId));
		if (listWhere) query.where(listWhere);

		// count 不搜用户时无需 join user
		const queryCount = userEmail || searchUser
			? orm(c).select({ total: count() })
				.from(email)
				.leftJoin(user, eq(email.userId, user.userId))
			: orm(c).select({ total: count() })
				.from(email);
		if (countWhere) queryCount.where(countWhere);

		if (timeSort) {
			query.orderBy(asc(email.emailId));
		} else {
			query.orderBy(desc(email.emailId));
		}

		const listQuery = query.limit(size).all();
		const totalQuery = queryCount.get();
		const latestEmailQuery = orm(c).select({
			emailId: email.emailId,
			accountId: email.accountId,
			userId: email.userId,
		}).from(email)
			.where(and(eq(email.type, emailConst.type.RECEIVE), eq(email.status, emailConst.status.NOONE)))
			.orderBy(desc(email.emailId)).limit(1).get();

		let [list, totalRow, latestEmail] = await Promise.all([listQuery, totalQuery, latestEmailQuery]);

		await organizeService.attachTags(c, list, userId);
		await this.attachStarState(c, list, userId);
		if (full) {
			await this.emailAddAtt(c, list);
			await this.signListContent(c, list);
		} else {
			this.applyListText(list);
		}

		if (!latestEmail) {
			latestEmail = {
				emailId: 0,
				accountId: 0,
				userId: 0,
			}
		}

		return { list: list, total: totalRow.total, latestEmail };
	},

	async allEmailLatest(c, params, userId) {

		const { emailId } = params;

		let list = await orm(c).select({ ...emailListColumns, userEmail: user.email }).from(email)
			.leftJoin(user, eq(email.userId, user.userId))
			.where(
				and(
					gt(email.emailId, emailId),
					eq(email.type, emailConst.type.RECEIVE),
					eq(email.status, emailConst.status.NOONE),
					eq(email.isDel, isDel.NORMAL)
				))
			.orderBy(desc(email.emailId))
			.limit(50);

		await this.emailAddAtt(c, list);
		await this.signListContent(c, list);
		for (const item of list) {
			item.listText = this.toListText(item);
		}
		return list;
	},

	async emailAddAtt(c, list) {

		const emailIds = list.map(item => item.emailId);

		if (emailIds.length > 0) {

			const attList = await attService.selectByEmailIds(c, emailIds);

			await Promise.all(attList.map(async attRow => {
				// B6：附件下载/预览走短期签名 URL（key 本身不再是凭据）
				attRow.url = attRow.key ? await signedOssPath(c, attRow.key).catch(() => '') : '';
			}));
			list.forEach(emailRow => {
				const atts = attList.filter(attRow => attRow.emailId === emailRow.emailId);
				emailRow.attList = atts;
			});
		}

	},

	async restoreByUserId(c, userId) {
		await orm(c).update(email).set({ isDel: isDel.NORMAL, deletedAt: null }).where(eq(email.userId, userId)).run();
	},

	async completeReceive(c, status, emailId) {
		return await orm(c).update(email).set({
			isDel: isDel.NORMAL,
			deletedAt: null,
			status: status
		}).where(eq(email.emailId, emailId)).returning().get();
	},

	async completeReceiveAll(c) {
		// 用 EXISTS 走 status=6 部分索引 + account 主键；避免 IN (SELECT account_id FROM account) 触发全盘扫描
		await c.env.db.prepare(
			`UPDATE email
			 SET status = ${emailConst.status.RECEIVE}, is_del = 0, deleted_at = NULL
			 WHERE status = ${emailConst.status.SAVING}
			   AND EXISTS (SELECT 1 FROM account WHERE account.account_id = email.account_id)`
		).run();
		await c.env.db.prepare(
			`UPDATE email
			 SET status = ${emailConst.status.NOONE}, is_del = 0, deleted_at = NULL
			 WHERE status = ${emailConst.status.SAVING}`
		).run();
	},

	// 红尘整合第 5 批：四范围统一自动清理（已发送/收件箱/垃圾箱/无人收件）。
	// 全部默认关闭；星标、稍后提醒中、排除地址命中的邮件永不清理。
	// 物理删除复用 physicsDelete，附件 R2 对象、星标、标签关联一并清理。
	async autoClean(c) {
		const setting = await settingService.query(c);
		const batchSize = 95;
		const summary = {};

		for (const scope of CLEAN_SCOPES) {
			summary[scope.key] = 0;
			if (Number(setting[scope.enabled]) !== 1) continue;

			const days = normalizeCleanDays(setting[scope.days], scope.defaultDays);
			const cutoff = dayjs().subtract(days, 'day').format('YYYY-MM-DD HH:mm:ss');

			while (true) {
				const query = buildCleanCandidateQuery(scope.key, cutoff, setting[scope.exclude], batchSize);
				const { results } = await c.env.db.prepare(query.sql).bind(...query.params).all();
				if (!results?.length) break;

				const emailIds = results.map(row => row.emailId);
				await this.physicsDelete(c, { emailIds: emailIds.join(',') });
				summary[scope.key] += emailIds.length;

				if (results.length < batchSize) break;
			}
		}

		if (Object.values(summary).some(Boolean)) {
			console.log('autoClean summary', summary);
		}
		return summary;
	},

	async batchDelete(c, params) {
		let { sendName, sendEmail, toEmail, subject, startTime, endTime, type  } = params || {}

		let right = type === 'left' || type === 'include'
		let left = type === 'include'

		// C6：批量删除同样强制无人收件范围
		const conditions = [eq(email.status, emailConst.status.NOONE)]

		if (sendName) {
			conditions.push(like(email.name,`${left ? '%' : ''}${sendName}${right ? '%' : ''}`))
		}

		if (subject) {
			conditions.push(like(email.subject,`${left ? '%' : ''}${subject}${right ? '%' : ''}`))
		}

		if (sendEmail) {
			conditions.push(like(email.sendEmail,`${left ? '%' : ''}${sendEmail}${right ? '%' : ''}`))
		}

		if (toEmail) {
			conditions.push(like(email.toEmail,`${left ? '%' : ''}${toEmail}${right ? '%' : ''}`))
		}

		if (startTime && endTime) {
			conditions.push(gte(email.createTime,`${startTime}`))
			conditions.push(lte(email.createTime,`${endTime}`))
		}

		if (conditions.length <= 1) {
			return { count: 0 };
		}

		const emailIdsRow = await orm(c).select({emailId: email.emailId}).from(email).where(and(...conditions)).all();

		const emailIds = emailIdsRow.map(row => row.emailId);

		if (emailIds.length === 0){
			return { count: 0 };
		}

		await attService.removeByEmailIds(c, emailIds);

		await orm(c).delete(email).where(and(...conditions)).run();
		return { count: emailIds.length };
	},

	async physicsDeleteByAccountId(c, accountId) {
		await attService.removeByAccountId(c, accountId);
		await orm(c).delete(email).where(eq(email.accountId, accountId)).run();
	},

	async read(c, params, userId) {
		// 网页端只传 emailIds（标已读）；网关传 unread:1=已读 / 0=未读（IMAP \Seen 双向）
		const emailIds = this.normalizeIds(params?.emailIds);
		if (!emailIds.length) return { count: 0 };
		const target = params?.unread === undefined || Number(params.unread) === emailConst.unread.READ
			? emailConst.unread.READ
			: emailConst.unread.UNREAD;
		const imapUser = c.get?.('user');
		const r = await orm(c).update(email).set({ unread: target }).where(and(
			eq(email.userId, userId),
			imapUser?.scope === 'imap' ? eq(email.accountId, Number(imapUser.accountId)) : undefined,
			inArray(email.emailId, emailIds)
		)).run();
		return { count: r?.meta?.changes || 0 };
	},

	// 批次 A：网关详情适配。deleted=1 时允许取回收站邮件（Trash FETCH），
	// 归属校验不变（本人 + imap 时绑定账号），非本人一律返回 null 由 api 层 404。
	async detail(c, params, userId) {
		const emailId = Number(params?.emailId);
		if (!emailId) return null;
		const includeDeleted = Number(params?.deleted) === 1;
		const imapUser = c.get?.('user');
		const row = await orm(c).select().from(email).where(and(
			eq(email.emailId, emailId),
			eq(email.userId, userId),
			imapUser?.scope === 'imap' ? eq(email.accountId, Number(imapUser.accountId)) : undefined,
			includeDeleted ? undefined : eq(email.isDel, isDel.NORMAL)
		)).get();
		if (!row) return null;
		const attList = await attService.list(c, { emailId }, userId);
		const content = row.content
			? await proxyService.signMailContent(c, row.content, row.emailId).catch(() => row.content)
			: row.content;
		return { ...row, content, attList: attList || [] };
	},

	// 批次 A：网关标记/取消垃圾邮件适配。spam=1 移入垃圾箱 folder=2，
	// spam=0 移回收件箱 folder=0（均清自定义文件夹与稍后提醒，同网页 move 语义）；
	// 只对本人收件生效，imap 时限绑定账号。回收站邮件不处理（先恢复再移动）。
	async spam(c, params, userId) {
		const emailIds = this.normalizeIds(params?.emailIds);
		if (!emailIds.length) return { count: 0 };
		const flag = Number(params?.spam) === 1 ? 1 : 0;
		const imapUser = c.get?.('user');
		const owned = await orm(c).select({ emailId: email.emailId }).from(email).where(and(
			eq(email.userId, userId),
			eq(email.type, emailConst.type.RECEIVE),
			eq(email.isDel, isDel.NORMAL),
			imapUser?.scope === 'imap' ? eq(email.accountId, Number(imapUser.accountId)) : undefined,
			inArray(email.emailId, emailIds)
		)).all();
		const ownedIds = owned.map(row => row.emailId);
		if (!ownedIds.length) return { count: 0 };
		await orm(c).update(email).set({
			folder: flag ? emailConst.folder.SPAM : emailConst.folder.INBOX,
			customFolderId: 0,
			snoozeUntil: null,
		}).where(and(eq(email.userId, userId), inArray(email.emailId, ownedIds))).run();
		return { count: ownedIds.length };
	},

	// fork 新增：标为未读（单个/批量，与 read 同模式，校验归属）
	async unread(c, params, userId) {
		const emailIds = this.normalizeIds(params?.emailIds);
		if (!emailIds.length) return { count: 0 };
		const r = await orm(c).update(email).set({ unread: emailConst.unread.UNREAD })
			.where(and(eq(email.userId, userId), inArray(email.emailId, emailIds))).run();
		return { count: r?.meta?.changes || 0 };
	},

	// fork 新增：移动到收件箱/归档/垃圾（仅收件，校验归属）
	async moveFolder(c, params, userId) {
		const emailIds = this.normalizeIds(params?.emailIds);
		const folder = Number(params?.folder);
		if (!emailIds.length) return { count: 0 };
		if (![emailConst.folder.INBOX, emailConst.folder.ARCHIVE, emailConst.folder.SPAM].includes(folder)) {
			throw new BizError('invalid folder');
		}
		// 手动移动即取消稍后提醒，避免到期时被拉回收件箱
		const r = await orm(c).update(email).set({ folder, customFolderId: 0, snoozeUntil: null })
			.where(and(
				eq(email.userId, userId),
				eq(email.type, emailConst.type.RECEIVE),
				inArray(email.emailId, emailIds)))
			.run();
		return { count: r?.meta?.changes || 0 };
	},

	// fork 新增（第三批）：设置/取消稍后提醒。snoozeUntil 为 epoch 毫秒，null/0 取消。
	async snooze(c, params, userId) {
		const emailIds = this.normalizeIds(params?.emailIds);
		if (!emailIds.length) return { count: 0 };
		let until = Number(params?.snoozeUntil) || null;
		if (until !== null) {
			if (!Number.isFinite(until) || until <= Date.now()) {
				throw new BizError('invalid snooze time');
			}
			// 上限一年，防止误填
			until = Math.min(until, Date.now() + 365 * 24 * 3600 * 1000);
		}
		const r = await orm(c).update(email).set({ snoozeUntil: until })
			.where(and(
				eq(email.userId, userId),
				eq(email.type, emailConst.type.RECEIVE),
				inArray(email.emailId, emailIds)))
			.run();
		return { count: r?.meta?.changes || 0 };
	},

	// fork 新增（第三批）：唤醒到期提醒——清提醒、回落收件箱、标未读。
	// userId 为空时全量（cron）；带 userId 时只处理该用户（打开列表兜底）。
	async wakeSnoozed(c, userId) {
		const conditions = [
			eq(email.type, emailConst.type.RECEIVE),
			eq(email.isDel, isDel.NORMAL),
			lte(email.snoozeUntil, Date.now()),
		];
		if (userId) conditions.push(eq(email.userId, userId));
		const result = await orm(c).update(email).set({
			snoozeUntil: null,
			folder: emailConst.folder.INBOX,
			customFolderId: 0,
			unread: emailConst.unread.UNREAD,
		}).where(and(...conditions)).run();
		return result?.meta?.changes || 0;
	},

	normalizeIds(value) {
		const list = Array.isArray(value) ? value : String(value ?? '').split(',');
		return [...new Set(list.map(Number).filter(id => Number.isInteger(id) && id > 0))].slice(0, 500);
	},

	// fork 新增：当前用户存储统计。正文按 text+content 的 UTF-8 字节数（CAST AS BLOB 后 LENGTH），
	// 附件按 attachments.size 合计。口径：未物理删除的邮件（is_del=0）。
	async storageStats(c, userId) {
		const emailRow = await orm(c).select({
			total: count(),
			receiveTotal: sql`SUM(CASE WHEN ${email.type} = ${emailConst.type.RECEIVE} THEN 1 ELSE 0 END)`,
			sendTotal: sql`SUM(CASE WHEN ${email.type} = ${emailConst.type.SEND} THEN 1 ELSE 0 END)`,
			unreadTotal: sql`SUM(CASE WHEN ${email.type} = ${emailConst.type.RECEIVE} AND ${email.folder} = ${emailConst.folder.INBOX} AND ${email.unread} = ${emailConst.unread.UNREAD} THEN 1 ELSE 0 END)`,
			archiveTotal: sql`SUM(CASE WHEN ${email.folder} = ${emailConst.folder.ARCHIVE} THEN 1 ELSE 0 END)`,
			spamTotal: sql`SUM(CASE WHEN ${email.folder} = ${emailConst.folder.SPAM} THEN 1 ELSE 0 END)`,
			bodyBytes: sql`COALESCE(SUM(LENGTH(CAST(COALESCE(${email.text}, '') AS BLOB)) + LENGTH(CAST(COALESCE(${email.content}, '') AS BLOB))), 0)`,
		}).from(email).where(and(eq(email.userId, userId), eq(email.isDel, isDel.NORMAL))).get();

		const attRow = await orm(c).select({
			attTotal: count(),
			attBytes: sql`COALESCE(SUM(COALESCE(${att.size}, 0)), 0)`,
		}).from(att).where(eq(att.userId, userId)).get();

		const bodyBytes = Number(emailRow?.bodyBytes || 0);
		const attBytes = Number(attRow?.attBytes || 0);
		return {
			emailTotal: Number(emailRow?.total || 0),
			receiveTotal: Number(emailRow?.receiveTotal || 0),
			sendTotal: Number(emailRow?.sendTotal || 0),
			unreadTotal: Number(emailRow?.unreadTotal || 0),
			archiveTotal: Number(emailRow?.archiveTotal || 0),
			spamTotal: Number(emailRow?.spamTotal || 0),
			bodyBytes,
			attTotal: Number(attRow?.attTotal || 0),
			attBytes,
			totalBytes: bodyBytes + attBytes,
		};
	}
};

export default emailService;
