import r2Service from '../service/r2-service';
import app from '../hono/hono';
import { normalizeOssKey } from '../utils/oss-key';
import { verifyOssSign } from '../utils/signing';
import { isEnvAdminSession, isEnvAdminUserId } from '../service/env-admin';

// B6：附件下载鉴权。attachments/ 需满足任一：
// - 有效短期签名 URL（exp+sig，邮件内图片/附件预览/下载/TG 预览走此路）
// - 登录用户本人附件（attachments.user_id = 登录用户）或 env.admin
// - imap token 绑定账号的附件（网关 FETCH 走此路）
// static/avatar 保持匿名（背景图/头像）。旧 key 不变，签名对旧 key 同样有效。
app.get('/oss/*', async (c) => {
	const rawKey = c.req.path.split('/oss/')[1];
	const key = normalizeOssKey(rawKey);
	if (!key) {
		return c.notFound();
	}
	if (key.startsWith('attachments/')) {
		const signed = await verifyOssSign(c, key, c.req.query('exp'), c.req.query('sig'));
		if (!signed) {
			const user = c.get('user');
			if (!user) return c.notFound();
			const isAdmin = isEnvAdminSession(c, user) || await isEnvAdminUserId(c, user.userId, user.email);
			if (!isAdmin) {
				let row = null;
				try {
					row = user.scope === 'imap'
						? await c.env.db.prepare(
							'SELECT att_id FROM attachments WHERE key=? AND account_id=? LIMIT 1'
						).bind(key, Number(user.accountId)).first()
						: await c.env.db.prepare(
							'SELECT att_id FROM attachments WHERE key=? AND user_id=? LIMIT 1'
						).bind(key, Number(user.userId)).first();
				} catch { row = null; }
				if (!row) return c.notFound();
			}
		}
	}
	const resp = await r2Service.toObjResp(c, key);
	if (!resp) {
		return c.notFound();
	}
	return resp;
});
