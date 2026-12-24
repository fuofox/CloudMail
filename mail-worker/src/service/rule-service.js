import orm from '../entity/orm';
import email from '../entity/email';
import { mailFolder, mailTag, emailTag, mailRule } from '../entity/organize';
import { emailConst, isDel } from '../const/entity-const';
import { and, asc, eq } from 'drizzle-orm';
import BizError from '../error/biz-error';
import verifyUtils from '../utils/verify-utils';

// fork 新增（第二批）：收信规则。
// conditions: { fromContains, fromDomain, toContains, toDomain, subjectContains }（字符串，空=不参与）
// actions: { moveToFolderId, tagId, archive, spam, markRead, forwardTo, delete, stopProcessing }
// matchType: 'any' 任一条件命中 / 'all' 全部非空条件命中

function domainOf(address) {
	const value = String(address ?? '').trim().toLowerCase();
	const at = value.lastIndexOf('@');
	return at >= 0 ? value.slice(at + 1) : '';
}

function includesCi(haystack, needle) {
	return String(haystack ?? '').toLowerCase().includes(String(needle).trim().toLowerCase());
}

// 纯函数：规则条件是否命中一封收件。mail: { sendEmail, toEmail, subject }
export function matchRuleConditions(conditions, matchType, mail) {
	const checks = [];
	if (conditions?.fromContains?.trim()) checks.push(includesCi(mail.sendEmail, conditions.fromContains));
	if (conditions?.fromDomain?.trim()) {
		const want = conditions.fromDomain.trim().toLowerCase().replace(/^@/, '');
		const got = domainOf(mail.sendEmail);
		checks.push(got === want || got.endsWith('.' + want));
	}
	if (conditions?.toContains?.trim()) checks.push(includesCi(mail.toEmail, conditions.toContains));
	if (conditions?.toDomain?.trim()) {
		const want = conditions.toDomain.trim().toLowerCase().replace(/^@/, '');
		const got = domainOf(mail.toEmail);
		checks.push(got === want || got.endsWith('.' + want));
	}
	if (conditions?.subjectContains?.trim()) checks.push(includesCi(mail.subject, conditions.subjectContains));
	if (!checks.length) return false;
	return matchType === 'all' ? checks.every(Boolean) : checks.some(Boolean);
}

function parseJson(value, fallback = {}) {
	if (value && typeof value === 'object') return value;
	try { return JSON.parse(value || '{}'); } catch { return fallback; }
}

function cleanConditions(input) {
	const c = parseJson(input);
	const pick = (v) => String(v ?? '').trim().slice(0, 200);
	return {
		fromContains: pick(c.fromContains),
		fromDomain: pick(c.fromDomain),
		toContains: pick(c.toContains),
		toDomain: pick(c.toDomain),
		subjectContains: pick(c.subjectContains),
	};
}

function cleanActions(input) {
	const a = parseJson(input);
	const forwardTo = String(a.forwardTo ?? '').trim();
	if (forwardTo && !verifyUtils.isEmail(forwardTo)) throw new BizError('forwardTo is not a valid email');
	return {
		moveToFolderId: Number(a.moveToFolderId) || 0,
		tagId: Number(a.tagId) || 0,
		archive: !!a.archive,
		spam: !!a.spam,
		markRead: !!a.markRead,
		forwardTo,
		delete: !!a.delete,
		stopProcessing: !!a.stopProcessing,
	};
}

function toView(row) {
	return {
		...row,
		conditions: parseJson(row.conditions),
		actions: parseJson(row.actions),
	};
}

const ruleService = {

	async list(c, userId) {
		const rows = await orm(c).select().from(mailRule)
			.where(eq(mailRule.userId, userId))
			.orderBy(asc(mailRule.sort), asc(mailRule.ruleId)).all();
		return rows.map(toView);
	},

	async add(c, params, userId) {
		const name = String(params?.name ?? '').trim().slice(0, 50);
		if (!name) throw new BizError('name is required');
		const conditions = cleanConditions(params?.conditions);
		if (!Object.values(conditions).some(Boolean)) throw new BizError('at least one condition is required');
		const actions = cleanActions(params?.actions);
		const row = await orm(c).insert(mailRule).values({
			userId,
			name,
			enabled: params?.enabled === 0 || params?.enabled === false ? 0 : 1,
			matchType: params?.matchType === 'all' ? 'all' : 'any',
			conditions: JSON.stringify(conditions),
			actions: JSON.stringify(actions),
			sort: Number(params?.sort) || 0,
		}).returning().get();
		return toView(row);
	},

	async update(c, params, userId) {
		const ruleId = Number(params?.ruleId);
		const name = String(params?.name ?? '').trim().slice(0, 50);
		if (!name) throw new BizError('name is required');
		const conditions = cleanConditions(params?.conditions);
		if (!Object.values(conditions).some(Boolean)) throw new BizError('at least one condition is required');
		const r = await orm(c).update(mailRule).set({
			name,
			enabled: params?.enabled === 0 || params?.enabled === false ? 0 : 1,
			matchType: params?.matchType === 'all' ? 'all' : 'any',
			conditions: JSON.stringify(conditions),
			actions: JSON.stringify(cleanActions(params?.actions)),
			sort: Number(params?.sort) || 0,
		}).where(and(eq(mailRule.ruleId, ruleId), eq(mailRule.userId, userId))).run();
		return { count: r?.meta?.changes || 0 };
	},

	async toggle(c, params, userId) {
		const r = await orm(c).update(mailRule).set({ enabled: params?.enabled ? 1 : 0 })
			.where(and(eq(mailRule.ruleId, Number(params?.ruleId)), eq(mailRule.userId, userId))).run();
		return { count: r?.meta?.changes || 0 };
	},

	async delete(c, params, userId) {
		const r = await orm(c).delete(mailRule)
			.where(and(eq(mailRule.ruleId, Number(params?.ruleId)), eq(mailRule.userId, userId))).run();
		return { count: r?.meta?.changes || 0 };
	},

	// 收信时按序执行规则所属用户的启用规则。
	// emailRow: 已入库的收件行；message: Cloudflare EmailMessage（转发动作用 message.forward）。
	// 返回合并后的字段变更（供调用方刷新 emailRow），失败不抛错、不阻断收信。
	async applyOnReceive(c, emailRow, message) {
		const result = { matched: 0, deleted: false };
		try {
			if (!emailRow?.userId) return result;
			const rules = await orm(c).select().from(mailRule)
				.where(and(eq(mailRule.userId, emailRow.userId), eq(mailRule.enabled, 1)))
				.orderBy(asc(mailRule.sort), asc(mailRule.ruleId)).all();
			if (!rules.length) return result;

			const set = {};
			const tagIds = new Set();
			const forwardTos = new Set();

			for (const rule of rules) {
				const conditions = parseJson(rule.conditions);
				if (!matchRuleConditions(conditions, rule.matchType, emailRow)) continue;
				const actions = parseJson(rule.actions);
				result.matched++;

				if (false && actions.moveToFolderId) { // 文件夹/标签去除：动作停用，数据保留
					const owned = await orm(c).select({ folderId: mailFolder.folderId }).from(mailFolder)
						.where(and(eq(mailFolder.folderId, actions.moveToFolderId), eq(mailFolder.userId, emailRow.userId))).get();
					if (owned) {
						set.customFolderId = actions.moveToFolderId;
						set.folder = emailConst.folder.INBOX;
					}
				}
				if (actions.archive) { set.folder = emailConst.folder.ARCHIVE; set.customFolderId = 0; }
				if (actions.spam) { set.folder = emailConst.folder.SPAM; set.customFolderId = 0; }
				if (actions.markRead) set.unread = emailConst.unread.READ;
				if (false && actions.tagId) { // 同上
					const owned = await orm(c).select({ tagId: mailTag.tagId }).from(mailTag)
						.where(and(eq(mailTag.tagId, actions.tagId), eq(mailTag.userId, emailRow.userId))).get();
					if (owned) tagIds.add(actions.tagId);
				}
				if (actions.forwardTo) forwardTos.add(actions.forwardTo);
				if (actions.delete) { set.isDel = isDel.DELETE; set.deletedAt = Date.now(); set.prevFolder = set.folder ?? emailRow.folder ?? 0; set.prevCustomFolderId = set.customFolderId ?? emailRow.customFolderId ?? 0; result.deleted = true; }
				if (actions.stopProcessing) break;
			}

			if (Object.keys(set).length) {
				await orm(c).update(email).set(set).where(eq(email.emailId, emailRow.emailId)).run();
				Object.assign(emailRow, set);
			}
			if (tagIds.size) {
				await orm(c).insert(emailTag)
					.values([...tagIds].map(tagId => ({ emailId: emailRow.emailId, tagId, userId: emailRow.userId })))
					.onConflictDoNothing().run();
			}
			if (message && forwardTos.size) {
				for (const to of forwardTos) {
					try { await message.forward(to); } catch (e) { console.error(`规则转发 ${to} 失败：`, e); }
				}
			}
		} catch (e) {
			console.error('收信规则执行异常:', e);
		}
		return result;
	},
};

export default ruleService;
