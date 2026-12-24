import BizError from '../error/biz-error';
import settingService from './setting-service';
import accountService from './account-service';
import userService from './user-service';
import roleService from './role-service';
import { settingConst } from '../const/entity-const';

// AI/借鉴第二批：临时邮箱 TTL（借鉴 ashvvvvv/prism-mail 临时邮箱思路，MIT，原创实现）。
// 模型：temp_mailbox 独立表，不占正式 account 名额；有效期内收信进主人收件箱并打「临时」标签；
// 到期/停用后进入 30 天保留期防抢注（他人不可注册同地址，主人可续期 reactivates）；
// 过期/停用地址来信：noRecipient 开启时进无人收件（管理员可见），关闭时拒收（与未知地址一致）。
export const TEMP_TTLS = { '1h': 3600e3, '1d': 86400e3, '7d': 7 * 86400e3, '30d': 30 * 86400e3 };
const RESERVE_MS = 30 * 86400e3;
const PREFIX_RE = /^[a-z0-9][a-z0-9._-]{1,30}$/;
// C7：敏感前缀黑名单（防冒充站点官方地址收信）。仅拦新建/回收他人地址；
// Jeremy 现有临时地址续期/重开不受影响（见 add 中 own-existing 豁免）。
export const SENSITIVE_PREFIXES = new Set([
	'postmaster', 'abuse', 'support', 'admin', 'administrator', 'root',
	'webmaster', 'hostmaster', 'security', 'noreply', 'no-reply',
	'mailer-daemon', 'info', 'contact', 'help', 'billing', 'sales',
	'legal', 'privacy', 'dmarc', 'spf', 'dkim', 'system', 'service',
	'official', 'team', 'staff', 'owner', 'ceo', 'hr', 'finance',
	'register', 'login', 'verify', 'verification', 'auth', 'account',
	'mail', 'email', 'smtp', 'imap', 'pop3', 'dns', 'ssl', 'cert'
]);
export function isSensitivePrefix(prefix) {
	const p = String(prefix || '').toLowerCase();
	if (SENSITIVE_PREFIXES.has(p)) return true;
	// admin-xxx / support.xxx 等分隔变体同样拦
	const head = p.split(/[._-]/)[0];
	return SENSITIVE_PREFIXES.has(head) && head.length >= 4;
}

function rowOut(r, now = Date.now()) {
	const expired = r.status === 'active' && r.expire_at <= now;
	return {
		tempId: r.temp_id, email: r.email, domain: r.domain, prefix: r.prefix,
		status: expired ? 'expired' : r.status,
		expireAt: r.expire_at, reserveUntil: r.reserve_until,
		createTime: r.create_time, lastReceive: r.last_receive, receiveCount: r.receive_count || 0,
	};
}

const tempMailService = {
	async expireDue(c) {
		const now = Date.now();
		await c.env.db.prepare(
			`UPDATE temp_mailbox SET status='expired', reserve_until=expire_at+? WHERE status='active' AND expire_at<=?`
		).bind(RESERVE_MS, now).run();
	},

	async list(c, userId) {
		await this.expireDue(c);
		const setting = await settingService.query(c);
		const { results } = await c.env.db.prepare(
			`SELECT * FROM temp_mailbox WHERE user_id=? ORDER BY (status='active') DESC, expire_at DESC`
		).bind(userId).all();
		return {
			enabled: Number(setting.tempMailEnabled ?? 1) === 1,
			maxPerUser: Number(setting.tempMailMax ?? 10),
			domainList: setting.domainList || [],
			list: (results || []).map(r => rowOut(r)),
		};
	},

	async add(c, params, userId) {
		const setting = await settingService.query(c);
		if (Number(setting.tempMailEnabled ?? 1) !== 1) throw new BizError('临时邮箱功能已被管理员关闭', 403);
		// C7：临时邮箱与正式加账号同门槛——addEmail/manyEmail 关闭时不可开通
		// （account:add 权限在 security 层校验；数量上限 tempMailMax 见下方原子计数）
		if (!(setting.addEmail === settingConst.addEmail.OPEN && setting.manyEmail === settingConst.manyEmail.OPEN)) {
			throw new BizError('添加邮箱功能已被管理员关闭，临时邮箱不可开通', 403);
		}
		await this.expireDue(c);
		const ttl = TEMP_TTLS[params?.ttl] || TEMP_TTLS['7d'];
		const domains = (setting.domainList || []).map(d => String(d).replace(/^@/, '').toLowerCase());
		let domain = String(params?.domain || '').replace(/^@/, '').trim().toLowerCase();
		if (!domain) domain = domains[0] || '';
		if (!domains.includes(domain)) throw new BizError('域名不在本站可用域名列表中', 400);

		// 非管理员受角色可用域名限制（与正式账号一致）
		const userRow = await userService.selectById(c, userId);
		if (userRow && userRow.email !== c.env.admin) {
			const roleRow = await roleService.selectById(c, userRow.type);
			if (!roleService.hasAvailDomainPerm(roleRow?.availDomain, `x@${domain}`)) {
				throw new BizError('无权使用该域名', 403);
			}
		}

		const max = Math.max(1, Number(setting.tempMailMax ?? 10));
		const active = await c.env.db.prepare(
			`SELECT COUNT(*) n FROM temp_mailbox WHERE user_id=? AND status='active' AND expire_at>?`
		).bind(userId, Date.now()).first();
		if ((active?.n || 0) >= max) throw new BizError(`临时邮箱已达上限（${max} 个有效地址）`, 400);

		let prefix = String(params?.prefix || '').trim().toLowerCase();
		const now = Date.now();
		for (let attempt = 0; attempt < 8; attempt++) {
			if (!prefix) {
				const rand = [...crypto.getRandomValues(new Uint8Array(6))].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
				prefix = `tmp-${rand}`;
			}
			if (!PREFIX_RE.test(prefix) || prefix.includes('..')) throw new BizError('前缀需 2-31 位小写字母/数字/._-，且以字母或数字开头', 400);
			const email = `${prefix}@${domain}`;
			// C7 敏感前缀/管理员前缀过滤：本人已有该地址（续期重开）豁免，不误伤存量
			const sensitive = isSensitivePrefix(prefix)
				|| (setting.emailPrefixFilter || []).some(f => f && prefix.includes(String(f).toLowerCase()));
			if (sensitive) {
				const own = await c.env.db.prepare(
					`SELECT temp_id FROM temp_mailbox WHERE email=? COLLATE NOCASE AND user_id=?`
				).bind(email, userId).first();
				if (!own) throw new BizError('该前缀为保留/敏感前缀，不可用于临时邮箱', 403);
			}
			const account = await accountService.selectByEmailIncludeDel(c, email);
			if (account) throw new BizError('该地址已被正式邮箱账号占用', 400);
			const exist = await c.env.db.prepare(`SELECT * FROM temp_mailbox WHERE email=? COLLATE NOCASE`).bind(email).first();
			if (exist) {
				if (exist.user_id === userId && exist.status !== 'active') {
					// 主人在保留期内重新开通自己的历史地址（原子上限条件）
					const r = await c.env.db.prepare(
						`UPDATE temp_mailbox SET status='active', expire_at=?, reserve_until=0
						 WHERE temp_id=? AND (SELECT COUNT(*) FROM temp_mailbox
						   WHERE user_id=? AND status='active' AND expire_at>? AND temp_id<>?) < ?`
					).bind(now + ttl, exist.temp_id, userId, now, exist.temp_id, max).run();
					if (!r.meta?.changes) throw new BizError(`临时邮箱已达上限（${max} 个有效地址）`, 400);
					const row = await c.env.db.prepare(`SELECT * FROM temp_mailbox WHERE temp_id=?`).bind(exist.temp_id).first();
					return rowOut(row);
				}
				if (exist.status === 'active' && exist.expire_at > now) throw new BizError('该临时地址正在使用中', 400);
				if (exist.reserve_until > now) throw new BizError('该地址在历史保留期内，暂不可注册（防抢注）', 400);
				// 保留期已过：回收该行给新主人（原子上限条件 + 保留期条件防竞态抢占）
				const r2 = await c.env.db.prepare(
					`UPDATE temp_mailbox SET user_id=?, status='active', expire_at=?, reserve_until=0, receive_count=0, last_receive=NULL, create_time=CURRENT_TIMESTAMP
					 WHERE temp_id=? AND reserve_until<=? AND NOT (status='active' AND expire_at>?)
					   AND (SELECT COUNT(*) FROM temp_mailbox
					     WHERE user_id=? AND status='active' AND expire_at>? AND temp_id<>?) < ?`
				).bind(userId, now + ttl, exist.temp_id, now, now, userId, now, exist.temp_id, max).run();
				if (!r2.meta?.changes) throw new BizError('该地址已被占用或临时邮箱已达上限', 400);
				const row = await c.env.db.prepare(`SELECT * FROM temp_mailbox WHERE temp_id=?`).bind(exist.temp_id).first();
				return rowOut(row);
			}
			try {
				// B5：原子条件插入防并发突破上限（计数与插入同一语句）
				const row = await c.env.db.prepare(
					`INSERT INTO temp_mailbox (user_id, email, domain, prefix, status, expire_at, reserve_until)
					 SELECT ?,?,?,?, 'active', ?, 0
					 WHERE (SELECT COUNT(*) FROM temp_mailbox WHERE user_id=? AND status='active' AND expire_at>?) < ?
					 RETURNING *`
				).bind(userId, email, domain, prefix, now + ttl, userId, now, max).first();
				if (!row) throw new BizError(`临时邮箱已达上限（${max} 个有效地址）`, 400);
				return rowOut(row);
			} catch (e) {
				if (e instanceof BizError) throw e;
				if (params?.prefix) throw new BizError('该地址已被占用', 400);
				prefix = ''; // 随机前缀撞车重试
			}
		}
		throw new BizError('生成临时地址失败，请重试', 500);
	},

	async disable(c, params, userId) {
		const tempId = Number(params?.tempId);
		const now = Date.now();
		const r = await c.env.db.prepare(
			`UPDATE temp_mailbox SET status='disabled', reserve_until=? WHERE temp_id=? AND user_id=? AND status='active'`
		).bind(now + RESERVE_MS, tempId, userId).run();
		if (!r.meta?.changes) throw new BizError('临时邮箱不存在或已停用', 404);
	},

	async renew(c, params, userId) {
		const setting = await settingService.query(c);
		if (Number(setting.tempMailEnabled ?? 1) !== 1) throw new BizError('临时邮箱功能已被管理员关闭', 403);
		const tempId = Number(params?.tempId);
		const ttl = TEMP_TTLS[params?.ttl] || TEMP_TTLS['7d'];
		const max = Math.max(1, Number(setting.tempMailMax ?? 10));
		const now = Date.now();
		const row = await c.env.db.prepare(`SELECT * FROM temp_mailbox WHERE temp_id=? AND user_id=?`).bind(tempId, userId).first();
		if (!row) throw new BizError('临时邮箱不存在或不属于当前用户', 404);
		// B5：renew 查上限 + 原子条件更新防竞态——已过期/停用地址续期重新占用名额，
		// 名额判断与续期同一语句；有效期内续期在原到期时间上叠加（并发续期不丢失/不双倍）。
		const r = await c.env.db.prepare(
			`UPDATE temp_mailbox
			 SET status='active', reserve_until=0,
			     expire_at = (CASE WHEN status='active' AND expire_at > ? THEN expire_at ELSE ? END) + ?
			 WHERE temp_id=? AND user_id=?
			   AND ((status='active' AND expire_at > ?)
			     OR (SELECT COUNT(*) FROM temp_mailbox
			         WHERE user_id=? AND status='active' AND expire_at>? AND temp_id<>?) < ?)`
		).bind(now, now, ttl, tempId, userId, now, userId, now, tempId, max).run();
		if (!r.meta?.changes) {
			throw new BizError(`临时邮箱已达上限（${max} 个有效地址），无法续期已过期/停用地址`, 400);
		}
		const out = await c.env.db.prepare(`SELECT * FROM temp_mailbox WHERE temp_id=?`).bind(tempId).first();
		return rowOut(out);
	},

	// 收信时查询：返回 {row, active} 或 null（非临时地址）
	async lookupForReceive(c, toEmail) {
		const row = await c.env.db.prepare(`SELECT * FROM temp_mailbox WHERE email=? COLLATE NOCASE`)
			.bind(String(toEmail || '').toLowerCase()).first().catch(() => null);
		if (!row) return null;
		const active = row.status === 'active' && row.expire_at > Date.now();
		if (!active && row.status === 'active') {
			await c.env.db.prepare(`UPDATE temp_mailbox SET status='expired', reserve_until=expire_at+? WHERE temp_id=?`)
				.bind(RESERVE_MS, row.temp_id).run().catch(() => {});
		}
		return { row, active };
	},

	// 有效临时地址收信后：计数 + 打「临时」标签（标签不存在则创建，橙色）
	async markReceived(c, tempRow, emailId) {
		await c.env.db.prepare(
			`UPDATE temp_mailbox SET receive_count=receive_count+1, last_receive=CURRENT_TIMESTAMP WHERE temp_id=?`
		).bind(tempRow.temp_id).run();
		let tag = await c.env.db.prepare(`SELECT tag_id FROM mail_tag WHERE user_id=? AND name='临时' COLLATE NOCASE`)
			.bind(tempRow.user_id).first();
		if (!tag) {
			tag = await c.env.db.prepare(
				`INSERT INTO mail_tag (user_id, name, color, sort) VALUES (?, '临时', '#f59e0b', 0) RETURNING tag_id`
			).bind(tempRow.user_id).first();
		}
		await c.env.db.prepare(
			`INSERT OR IGNORE INTO email_tag (email_id, tag_id, user_id) VALUES (?,?,?)`
		).bind(emailId, tag.tag_id, tempRow.user_id).run();
	},
};

export default tempMailService;
