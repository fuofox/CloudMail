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

function siteDomains(c) {
	let list = c?.env?.domain;
	if (typeof list === 'string') { try { list = JSON.parse(list); } catch { list = []; } }
	return (Array.isArray(list) ? list : []).map(d => String(d).replace(/^@/, '').toLowerCase());
}

// C7/D8：forwardTo 外发校验。所有权由 Cloudflare Email Routing 目标地址
// 验证兜底（message.forward 只投递到已验证目的地）；本站域名转发会形成
// 回环/绕过规则，一律拒绝新建/改向（存量同地址编辑其他字段时豁免，
// 不误伤 Jeremy 现有规则）。
function cleanActions(c, input, existingForwardTo = '') {
	const a = parseJson(input);
	const forwardTo = String(a.forwardTo ?? '').trim().toLowerCase();
	if (forwardTo && !verifyUtils.isEmail(forwardTo)) throw new BizError('forwardTo is not a valid email');
	if (forwardTo && forwardTo !== String(existingForwardTo || '').toLowerCase()) {
		const domain = forwardTo.split('@').pop();
		if (siteDomains(c).includes(domain)) {
			throw new BizError('forwardTo 不能是本站域名地址（防转发回环），请填写外部邮箱', 400);
		}
	}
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


// D8 转发审计 + 限速（失败不阻断收信）
export async function auditForward(c, emailRow, to, kind, result, ruleId = 0) {
	try {
		await c.env.db.prepare(
			`INSERT INTO forward_audit (user_id, rule_id, email_id, forward_to, kind, result)
			 VALUES (?,?,?,?,?,?)`
		).bind(emailRow?.userId || 0, ruleId, emailRow?.emailId || 0, String(to || ''), kind, result).run();
	} catch { /* 审计表未迁移时静默 */ }
}

export async function forwardRateOk(c, userId, to, limit = 60) {
	try {
		const hour = new Date().toISOString().slice(0, 13);
		const key = `fwd:${userId}:${String(to).toLowerCase()}:${hour}`;
		const n = Number(await c.env.kv.get(key)) || 0;
		if (n >= limit) return false;
		await c.env.kv.put(key, String(n + 1), { expirationTtl: 3700 });
		return true;
	} catch {
		return true; // KV 故障不阻断转发
	}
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
		const actions = cleanActions(c, params?.actions);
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
		const existing = await orm(c).select().from(mailRule)
			.where(and(eq(mailRule.ruleId, ruleId), eq(mailRule.userId, userId))).get();
		if (!existing) return { count: 0 };
		const existingForwardTo = parseJson(existing.actions).forwardTo || '';
		const r = await orm(c).update(mailRule).set({
			name,
			enabled: params?.enabled === 0 || params?.enabled === false ? 0 : 1,
			matchType: params?.matchType === 'all' ? 'all' : 'any',
			conditions: JSON.stringify(conditions),
			actions: JSON.stringify(cleanActions(c, params?.actions, existingForwardTo)),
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
		const result = { matched: 0, deleted: false, spam: false, blockedExternal: false };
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
				if (actions.spam) { set.folder = emailConst.folder.SPAM; set.customFolderId = 0; result.spam = true; }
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
			// D8：规则 delete/spam 阻断 forwardTo 外发（被删/判垃圾的邮件
			// 不应再被转发出去）；调用方据 result 同步阻断全局 webhook/TG/转发。
			if ((result.deleted || result.spam) && forwardTos.size) {
				result.blockedExternal = true;
				for (const to of forwardTos) {
					await auditForward(c, emailRow, to, 'rule', 'blocked-delete-spam');
				}
				forwardTos.clear();
			}
			if (message && forwardTos.size) {
				for (const to of forwardTos) {
					// D8 限速：同一用户向同一地址每小时最多转发 60 封
					if (!(await forwardRateOk(c, emailRow.userId, to))) {
						await auditForward(c, emailRow, to, 'rule', 'rate-limited');
						continue;
					}
					try {
						await message.forward(to);
						await auditForward(c, emailRow, to, 'rule', 'ok');
					} catch (e) {
						console.error(`规则转发 ${to} 失败：`, e);
						await auditForward(c, emailRow, to, 'rule', 'failed');
					}
				}
			}
		} catch (e) {
			console.error('收信规则执行异常:', e);
		}
		return result;
	},
};

export default ruleService;
