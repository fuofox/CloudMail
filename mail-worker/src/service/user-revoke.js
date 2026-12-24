import KvConst from '../const/kv-const';

// 安全修复 B2：禁用/删除/改密联动吊销子系统凭据。
// - MCP Key：status=1 停用（authenticate 逐请求校验，立即失效）
// - TG 用户绑定：enabled=0（推送与用户 webhook 均校验 enabled）
// - IMAP 应用密码：status=1（security 逐请求校验行状态，已签发 token 立即失效）
// - KV 网页会话：删除 auth-uid:<id>
// 表不存在时逐项跳过，不阻断主流程。
export async function revokeUserCredentials(c, userIds, { keepSessionUserId = 0, keepSessionToken = null } = {}) {
	const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).map(Number).filter(Boolean))];
	if (!ids.length) return;
	const ph = ids.map(() => '?').join(',');
	const stmts = [
		`UPDATE mcp_api_key SET status=1 WHERE user_id IN (${ph}) AND status=0`,
		`UPDATE notify_bind SET enabled=0 WHERE user_id IN (${ph}) AND enabled=1`,
		`UPDATE imap_password SET status=1 WHERE user_id IN (${ph}) AND status=0`,
		`UPDATE notify_channel SET enabled=0 WHERE user_id IN (${ph}) AND enabled=1`,
		`DELETE FROM webpush_subscription WHERE user_id IN (${ph})`,
	];
	for (const sql of stmts) {
		try {
			await c.env.db.prepare(sql).bind(...ids).run();
		} catch (e) {
			console.warn(`[revoke] skip: ${e.message}`);
		}
	}
	for (const id of ids) {
		try {
			if (id === keepSessionUserId && keepSessionToken) {
				const authInfo = await c.env.kv.get(KvConst.AUTH_INFO + id, { type: 'json' });
				if (authInfo) {
					authInfo.tokens = [keepSessionToken];
					await c.env.kv.put(KvConst.AUTH_INFO + id, JSON.stringify(authInfo),
						{ expirationTtl: 60 * 60 * 24 * 30 });
					continue;
				}
			}
			await c.env.kv.delete(KvConst.AUTH_INFO + id);
		} catch (e) {
			console.warn(`[revoke] kv skip: ${e.message}`);
		}
	}
}

// B2：物理删除级联清理子系统数据（邮件/附件/账号/星标/oauth 由既有逻辑处理）。
// temp_mailbox 一并删除：用户已物理删除，其临时地址保留期随之结束可回收。
export async function purgeUserSubsystems(c, userIds) {
	const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).map(Number).filter(Boolean))];
	if (!ids.length) return;
	const ph = ids.map(() => '?').join(',');
	const tables = [
		'mcp_api_key', 'notify_bind', 'notify_channel', 'webpush_subscription', 'imap_password', 'temp_mailbox',
		'contact', 'mail_rule', 'mail_folder', 'mail_tag', 'email_tag',
		'mail_draft', 'reg_key'
	];
	for (const table of tables) {
		try {
			await c.env.db.prepare(`DELETE FROM ${table} WHERE user_id IN (${ph})`).bind(...ids).run();
		} catch (e) {
			console.warn(`[purge] ${table} skip: ${e.message}`);
		}
	}
}
