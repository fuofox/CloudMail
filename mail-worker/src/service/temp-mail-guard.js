import BizError from '../error/biz-error';

// 安全修复 B1：临时邮箱防抢占（只读校验保留）。临时邮箱功能已于 2026-12-24 删除
// （入口/API/入站/cron 全删），temp_mailbox 数据表保留不展示；本校验继续只读查表，
// 防止已有临时地址在有效/保留期内被注册/加账号/管理员建号/公开批量建号抢占为正式账号
// （含主人本人：注册接口无法证明归属）。过期且保留期已过（或从未进入保留期）后放行。
// 表不存在（旧库未迁移）时放行，不阻断正常注册。
export async function assertTempAddressFree(c, email) {
	const addr = String(email || '').trim().toLowerCase();
	if (!addr) return;
	let row = null;
	try {
		row = await c.env.db.prepare(
			`SELECT status, expire_at, reserve_until FROM temp_mailbox WHERE email=? COLLATE NOCASE`
		).bind(addr).first();
	} catch {
		return;
	}
	if (!row) return;
	const now = Date.now();
	if ((row.status === 'active' && row.expire_at > now) || row.reserve_until > now) {
		throw new BizError('该地址为临时邮箱地址（有效/保留期内），暂不可注册为正式邮箱', 400);
	}
}

// 安全修复第2批 B4：plus 地址限制。收信按主地址归属（getBaseEmail），
// 若允许以 a+tag@ 注册主账号，a@ 主人收到的 a+tag@ 邮件归属会冲突/被截获。
// 主账号（注册/管理员建号/公开批量建号）一律禁止 + 别名；
// 已登录用户给自己加 plus 账号仍允许，但主地址必须归同一用户
// （account-service 已校验，此处只管主账号入口）。
export function assertNoPlusMainAccount(email) {
	const local = String(email || '').split('@')[0] || '';
	if (local.includes('+')) {
		throw new BizError('主账号不能使用 + 别名地址，请使用不带 + 的邮箱注册', 400);
	}
}

// C2：禁止通过注册/建号占用 env.admin 邮箱（管理员账号只由 initAdmin 创建）
export function assertNotEnvAdminEmail(c, email) {
	const addr = String(email || '').trim().toLowerCase();
	const admin = String(c.env.admin || '').trim().toLowerCase();
	if (admin && addr === admin) {
		throw new BizError('该邮箱为管理员保留邮箱，不可注册', 403);
	}
}
