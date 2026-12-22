import orm from '../entity/orm';
import email from '../entity/email';
import { mailFolder, mailTag, emailTag } from '../entity/organize';
import { emailConst, isDel } from '../const/entity-const';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import BizError from '../error/biz-error';

const TAG_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#64748b'];

function normalizeIds(value) {
	const list = Array.isArray(value) ? value : String(value ?? '').split(',');
	return [...new Set(list.map(Number).filter(id => Number.isInteger(id) && id > 0))];
}

function cleanName(name) {
	const value = String(name ?? '').trim().slice(0, 50);
	if (!value) throw new BizError('name is required');
	return value;
}

const organizeService = {

	// ---------- 文件夹 ----------

	async folderList(c, userId) {
		const rows = await orm(c).select({
			folderId: mailFolder.folderId,
			name: mailFolder.name,
			sort: mailFolder.sort,
			createTime: mailFolder.createTime,
			total: sql`(SELECT COUNT(*) FROM email e WHERE e.custom_folder_id = ${mailFolder.folderId} AND e.user_id = ${userId} AND e.type = 0 AND e.is_del = 0)`,
			unreadTotal: sql`(SELECT COUNT(*) FROM email e WHERE e.custom_folder_id = ${mailFolder.folderId} AND e.user_id = ${userId} AND e.type = 0 AND e.is_del = 0 AND e.unread = 0)`,
		}).from(mailFolder).where(eq(mailFolder.userId, userId))
			.orderBy(asc(mailFolder.sort), asc(mailFolder.folderId)).all();
		return rows.map(r => ({ ...r, total: Number(r.total || 0), unreadTotal: Number(r.unreadTotal || 0) }));
	},

	async folderAdd(c, params, userId) {
		const name = cleanName(params?.name);
		const dup = await orm(c).select({ folderId: mailFolder.folderId }).from(mailFolder)
			.where(and(eq(mailFolder.userId, userId), sql`${mailFolder.name} COLLATE NOCASE = ${name}`)).get();
		if (dup) throw new BizError('folder name already exists');
		const row = await orm(c).insert(mailFolder).values({ userId, name, sort: Number(params?.sort) || 0 }).returning().get();
		return { ...row, total: 0, unreadTotal: 0 };
	},

	async folderUpdate(c, params, userId) {
		const folderId = Number(params?.folderId);
		const name = cleanName(params?.name);
		const dup = await orm(c).select({ folderId: mailFolder.folderId }).from(mailFolder)
			.where(and(eq(mailFolder.userId, userId), sql`${mailFolder.name} COLLATE NOCASE = ${name}`)).get();
		if (dup && dup.folderId !== folderId) throw new BizError('folder name already exists');
		await orm(c).update(mailFolder).set({ name, sort: Number(params?.sort) || 0 })
			.where(and(eq(mailFolder.folderId, folderId), eq(mailFolder.userId, userId))).run();
	},

	// 删除文件夹：其中邮件回落收件箱（custom_folder_id=0, folder=0），不丢信
	async folderDelete(c, params, userId) {
		const folderId = Number(params?.folderId);
		await orm(c).update(email).set({ customFolderId: 0, folder: emailConst.folder.INBOX })
			.where(and(eq(email.userId, userId), eq(email.customFolderId, folderId))).run();
		await orm(c).delete(mailFolder)
			.where(and(eq(mailFolder.folderId, folderId), eq(mailFolder.userId, userId))).run();
	},

	async assertFolderOwned(c, folderId, userId) {
		if (!folderId) return;
		const row = await orm(c).select({ folderId: mailFolder.folderId }).from(mailFolder)
			.where(and(eq(mailFolder.folderId, folderId), eq(mailFolder.userId, userId))).get();
		if (!row) throw new BizError('folder not found');
	},

	// 移动邮件到自定义文件夹（customFolderId=0 移回收件箱）；仅收件，校验归属
	async moveToFolder(c, params, userId) {
		const emailIds = normalizeIds(params?.emailIds);
		const customFolderId = Number(params?.customFolderId) || 0;
		if (!emailIds.length) return;
		await this.assertFolderOwned(c, customFolderId, userId);
		await orm(c).update(email).set({ customFolderId, folder: emailConst.folder.INBOX, snoozeUntil: null })
			.where(and(
				eq(email.userId, userId),
				eq(email.type, emailConst.type.RECEIVE),
				inArray(email.emailId, emailIds)))
			.run();
	},

	// ---------- 标签 ----------

	async tagList(c, userId) {
		const rows = await orm(c).select({
			tagId: mailTag.tagId,
			name: mailTag.name,
			color: mailTag.color,
			sort: mailTag.sort,
			createTime: mailTag.createTime,
			total: sql`(SELECT COUNT(*) FROM email_tag et JOIN email e ON e.email_id = et.email_id WHERE et.tag_id = ${mailTag.tagId} AND et.user_id = ${userId} AND e.is_del = 0)`,
		}).from(mailTag).where(eq(mailTag.userId, userId))
			.orderBy(asc(mailTag.sort), asc(mailTag.tagId)).all();
		return rows.map(r => ({ ...r, total: Number(r.total || 0) }));
	},

	async tagAdd(c, params, userId) {
		const name = cleanName(params?.name);
		const dup = await orm(c).select({ tagId: mailTag.tagId }).from(mailTag)
			.where(and(eq(mailTag.userId, userId), sql`${mailTag.name} COLLATE NOCASE = ${name}`)).get();
		if (dup) throw new BizError('tag name already exists');
		let color = String(params?.color ?? '').trim();
		if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
			const count = await orm(c).select({ n: sql`COUNT(*)` }).from(mailTag).where(eq(mailTag.userId, userId)).get();
			color = TAG_COLORS[Number(count?.n || 0) % TAG_COLORS.length];
		}
		const row = await orm(c).insert(mailTag).values({ userId, name, color, sort: Number(params?.sort) || 0 }).returning().get();
		return { ...row, total: 0 };
	},

	async tagUpdate(c, params, userId) {
		const tagId = Number(params?.tagId);
		const name = cleanName(params?.name);
		const dup = await orm(c).select({ tagId: mailTag.tagId }).from(mailTag)
			.where(and(eq(mailTag.userId, userId), sql`${mailTag.name} COLLATE NOCASE = ${name}`)).get();
		if (dup && dup.tagId !== tagId) throw new BizError('tag name already exists');
		const set = { name, sort: Number(params?.sort) || 0 };
		const color = String(params?.color ?? '').trim();
		if (/^#[0-9a-fA-F]{6}$/.test(color)) set.color = color;
		await orm(c).update(mailTag).set(set)
			.where(and(eq(mailTag.tagId, tagId), eq(mailTag.userId, userId))).run();
	},

	async tagDelete(c, params, userId) {
		const tagId = Number(params?.tagId);
		await orm(c).delete(emailTag)
			.where(and(eq(emailTag.tagId, tagId), eq(emailTag.userId, userId))).run();
		await orm(c).delete(mailTag)
			.where(and(eq(mailTag.tagId, tagId), eq(mailTag.userId, userId))).run();
	},

	async assertTagOwned(c, tagId, userId) {
		const row = await orm(c).select({ tagId: mailTag.tagId }).from(mailTag)
			.where(and(eq(mailTag.tagId, tagId), eq(mailTag.userId, userId))).get();
		if (!row) throw new BizError('tag not found');
	},

	// 给邮件打/摘标签（单个+批量）；只处理归属当前用户的邮件
	async setEmailTag(c, params, userId) {
		const emailIds = normalizeIds(params?.emailIds);
		const tagId = Number(params?.tagId);
		if (!emailIds.length || !tagId) return;
		await this.assertTagOwned(c, tagId, userId);
		const owned = await orm(c).select({ emailId: email.emailId }).from(email)
			.where(and(eq(email.userId, userId), inArray(email.emailId, emailIds))).all();
		const ownedIds = owned.map(r => r.emailId);
		if (!ownedIds.length) return;
		if (params?.remove) {
			await orm(c).delete(emailTag)
				.where(and(eq(emailTag.userId, userId), eq(emailTag.tagId, tagId), inArray(emailTag.emailId, ownedIds))).run();
		} else {
			await orm(c).insert(emailTag)
				.values(ownedIds.map(emailId => ({ emailId, tagId, userId })))
				.onConflictDoNothing().run();
		}
	},

	// 给邮件列表附加 tags 数组（列表/阅读展示用）
	async attachTags(c, list, userId) {
		if (!list?.length) return list;
		const ids = list.map(item => item.emailId).filter(Boolean);
		if (!ids.length) return list;
		const rows = await orm(c).select({
			emailId: emailTag.emailId,
			tagId: mailTag.tagId,
			name: mailTag.name,
			color: mailTag.color,
		}).from(emailTag)
			.innerJoin(mailTag, eq(mailTag.tagId, emailTag.tagId))
			.where(and(eq(emailTag.userId, userId), inArray(emailTag.emailId, ids))).all();
		const byEmail = new Map();
		for (const row of rows) {
			if (!byEmail.has(row.emailId)) byEmail.set(row.emailId, []);
			byEmail.get(row.emailId).push({ tagId: row.tagId, name: row.name, color: row.color });
		}
		for (const item of list) item.tags = byEmail.get(item.emailId) || [];
		return list;
	},
};

export default organizeService;
