// 超级管理员统一判定（2026-12-25）：主邮箱可随默认邮箱切换（如 Mail@tot.li），
// env.admin 可能只是某用户的一个域名邮箱。判定标准：主邮箱 == env.admin，
// 或持有 env.admin 账号（account 表，含已禁用/软删行，与 isEnvAdminUser 原语义一致）。
// 本模块只用原始 SQL，不 import 其他 service，避免循环依赖；全仓禁止再直接
// 用 user.email === env.admin 判断超级管理员。

function adminEmail(c) {
	return String(c?.env?.admin || '').trim().toLowerCase();
}

// 同步判定：会话用户对象（登录时已写入 isEnvAdmin 标记）或主邮箱直等
export function isEnvAdminSession(c, u) {
	if (!adminEmail(c) || !u) return false;
	if (u.isEnvAdmin) return true;
	return String(u.email || '').toLowerCase() === adminEmail(c);
}

// 异步判定：用户行（{userId, email}）是否为超级管理员
export async function isEnvAdminUserRow(c, userRow) {
	const admin = adminEmail(c);
	if (!admin || !userRow) return false;
	if (String(userRow.email || '').toLowerCase() === admin) return true;
	if (!userRow.userId || !c.env.db) return false;
	const acc = await c.env.db.prepare(
		'SELECT user_id FROM account WHERE email = ? COLLATE NOCASE LIMIT 1'
	).bind(admin).first().catch(() => null);
	return !!acc && Number(acc.user_id) === Number(userRow.userId);
}

// 按 userId 判定（可选带已知主邮箱免查 user 表）
export async function isEnvAdminUserId(c, userId, email) {
	if (!userId) return false;
	return isEnvAdminUserRow(c, { userId, email });
}

// 查找超级管理员用户行（原始列名 user_id/email/...）：先主邮箱，后账号持有者
export async function findEnvAdminUser(c) {
	const admin = adminEmail(c);
	if (!admin || !c.env.db) return null;
	const byMain = await c.env.db.prepare(
		'SELECT * FROM user WHERE email = ? COLLATE NOCASE AND is_del = 0 LIMIT 1'
	).bind(admin).first().catch(() => null);
	if (byMain) return byMain;
	return c.env.db.prepare(
		`SELECT u.* FROM user u JOIN account a ON a.user_id = u.user_id
		 WHERE a.email = ? COLLATE NOCASE AND u.is_del = 0 LIMIT 1`
	).bind(admin).first().catch(() => null);
}

export async function envAdminUserId(c) {
	const row = await findEnvAdminUser(c);
	return Number(row?.user_id || 0);
}
