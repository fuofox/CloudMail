// 红尘整合第 5 批：统一自动清理候选查询。
// 只生成参数化 SQL，不直接删数据；email-service 负责分批调用 physicsDelete。

export const CLEAN_SCOPES = [
	{ key: 'sent', enabled: 'cleanSentEnabled', days: 'cleanSentDays', exclude: 'cleanSentExclude', defaultDays: 365 },
	{ key: 'inbox', enabled: 'cleanInboxEnabled', days: 'cleanInboxDays', exclude: 'cleanInboxExclude', defaultDays: 365 },
	{ key: 'spam', enabled: 'cleanSpamEnabled', days: 'cleanSpamDays', exclude: 'cleanSpamExclude', defaultDays: 30 },
	{ key: 'noone', enabled: 'cleanNooneEnabled', days: 'cleanNooneDays', exclude: 'cleanNooneExclude', defaultDays: 30 },
];

const SCOPE_CONDITIONS = {
	// 已发送：排除仍在保存中的记录。
	sent: `e.type = 1 AND e.status <> 6`,
	// 收件箱：不含已归档、垃圾箱、自定义文件夹。
	inbox: `e.type = 0 AND e.status = 0 AND e.folder = 0 AND e.custom_folder_id = 0`,
	spam: `e.type = 0 AND e.status = 0 AND e.folder = 2`,
	noone: `e.type = 0 AND e.status = 7`,
};

export function parseCleanExclude(value) {
	return [...new Set(String(value || '')
		.split(/[,，\s]+/)
		.map(item => item.trim().toLowerCase())
		.filter(item => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item)))];
}

export function normalizeCleanDays(value, fallback) {
	const days = Number(value);
	if (!Number.isFinite(days) || days <= 0) return fallback;
	// C3：自动清理/回收站保留下限 7 天，防误设小天数批量删信
	return Math.min(3650, Math.max(7, Math.floor(days)));
}

export function buildCleanCandidateQuery(scope, cutoff, excludeValue, limit = 95) {
	const scopeCondition = SCOPE_CONDITIONS[scope];
	if (!scopeCondition) throw new Error(`unknown clean scope: ${scope}`);

	const excludes = parseCleanExclude(excludeValue);
	const params = [cutoff];
	let excludeCondition = '';

	if (excludes.length) {
		const placeholders = excludes.map(() => '?').join(', ');
		// 排除语义：发件地址、实际投递地址、收件/cc/bcc 地址，以及旧版“排除用户”的主邮箱，
		// 任一命中即永不清理。recipient/cc/bcc 为 JSON 数组，逐项精确匹配 address，避免子串误伤。
		excludeCondition = `
			AND lower(trim(COALESCE(e.send_email, ''))) NOT IN (${placeholders})
			AND lower(trim(COALESCE(e.sender_email, ''))) NOT IN (${placeholders})
			AND lower(trim(COALESCE(e.to_email, ''))) NOT IN (${placeholders})
			AND NOT EXISTS (
				SELECT 1 FROM user u
				WHERE u.user_id = e.user_id
				  AND lower(trim(COALESCE(u.email, ''))) IN (${placeholders})
			)
			AND NOT EXISTS (
				SELECT 1
				FROM json_each(CASE WHEN json_valid(e.recipient) AND json_type(e.recipient) = 'array' THEN e.recipient ELSE '[]' END) r
				WHERE lower(trim(COALESCE(json_extract(r.value, '$.address'), ''))) IN (${placeholders})
			)
			AND NOT EXISTS (
				SELECT 1
				FROM json_each(CASE WHEN json_valid(e.cc) AND json_type(e.cc) = 'array' THEN e.cc ELSE '[]' END) r
				WHERE lower(trim(COALESCE(json_extract(r.value, '$.address'), ''))) IN (${placeholders})
			)
			AND NOT EXISTS (
				SELECT 1
				FROM json_each(CASE WHEN json_valid(e.bcc) AND json_type(e.bcc) = 'array' THEN e.bcc ELSE '[]' END) r
				WHERE lower(trim(COALESCE(json_extract(r.value, '$.address'), ''))) IN (${placeholders})
			)`;
		// 上面 7 组 IN 各绑定一份排除列表。
		for (let i = 0; i < 7; i++) params.push(...excludes);
	}

	params.push(Math.min(500, Math.max(1, Math.floor(Number(limit) || 95))));

	return {
		sql: `
			SELECT e.email_id AS emailId
			FROM email e
			WHERE ${scopeCondition}
			  AND e.create_time < ?
			  AND e.is_del = 0
			  AND e.snooze_until IS NULL
			  AND NOT EXISTS (SELECT 1 FROM star s WHERE s.email_id = e.email_id)
			  ${excludeCondition}
			ORDER BY e.create_time ASC, e.email_id ASC
			LIMIT ?`,
		params,
	};
}
