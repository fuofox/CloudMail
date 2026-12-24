import BizError from '../error/biz-error';

// 安全修复 B1：临时邮箱防抢占。注册/加账号/管理员建号/公开批量建号统一校验：
// 地址处于临时邮箱有效期或 30 天保留期内时，一律拒绝建为正式账号
// （含主人本人：注册接口无法证明归属；主人需等保留期结束或先停用并等保留期过）。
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

// C2：禁止通过注册/建号占用 env.admin 邮箱（管理员账号只由 initAdmin 创建）
export function assertNotEnvAdminEmail(c, email) {
	const addr = String(email || '').trim().toLowerCase();
	const admin = String(c.env.admin || '').trim().toLowerCase();
	if (admin && addr === admin) {
		throw new BizError('该邮箱为管理员保留邮箱，不可注册', 403);
	}
}
