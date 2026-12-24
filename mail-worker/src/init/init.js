import userService from '../service/user-service';
import providerService from '../service/provider-service';

const dbInit = {
	// C9：迁移后校验期望表/列，缺失时显式报错并列出清单（不再静默 sql skip 后
	// 在业务查询时才以 no such column 形式爆出）。清单只含生产已确认存在的列
	// 与本批新增表；setting 表触顶列（如 webhook_full_payload 存 fork_setting）不列入。
	async verifySchema(c) {
		const expected = {
			email: ['folder', 'custom_folder_id', 'snooze_until', 'auth_spf', 'auth_dkim',
				'auth_dmarc', 'risk_score', 'deleted_at', 'prev_folder', 'prev_custom_folder_id',
				'send_provider', 'verify_link', 'ai_summary', 'ai_summary_time', 'code', 'unread'],
			setting: ['tg_push_normal', 'tg_push_noone', 'tg_push_spam', 'tg_webhook_secret',
				'tg_webhook_url', 'recycle_days', 'providers', 'aggregation_enabled',
				'imap_gateway_domain', 'imap_hb_key', 'webhook_url', 'webhook_secret',
				'google_client_id', 'google_client_secret', 'ai_summary_enabled'],
			account: ['all_receive', 'sort', 'is_default', 'pinned'],
			user: ['avatar_key'],
			attachments: ['extracted_text', 'extracted_at', 'storage_backend', 'storage_path'],
			notify_bind: ['token_fingerprint', 'chat_confirmed', 'chat_confirmed_at'],
			imap_password: ['expire_time', 'credential_version'],
		};
		const expectedTables = ['mail_folder', 'mail_tag', 'email_tag', 'mail_rule', 'contact',
			'temp_mailbox', 'fork_setting', 'imap_password', 'notify_bind', 'mcp_api_key',
			'mail_draft', 'provider_send_log', 'forward_audit', 'notify_channel', 'webpush_subscription', 'email_translation'];
		const missing = [];
		const { results: tables } = await c.env.db.prepare(
			`SELECT name FROM sqlite_master WHERE type='table'`).all();
		const tableSet = new Set((tables || []).map(r => r.name));
		for (const t of expectedTables) if (!tableSet.has(t)) missing.push(`table:${t}`);
		for (const [table, cols] of Object.entries(expected)) {
			if (!tableSet.has(table)) { missing.push(`table:${table}`); continue; }
			const { results } = await c.env.db.prepare(`PRAGMA table_info(${table})`).all();
			const have = new Set((results || []).map(r => r.name));
			for (const col of cols) if (!have.has(col)) missing.push(`${table}.${col}`);
		}
		if (missing.length) {
			console.error(`[migration] schema verification failed, missing: ${missing.join(', ')}`);
			const err = new Error(`数据库迁移未完成，缺失：${missing.join(', ')}`);
			err.name = 'BizError';
			err.code = 502;
			throw err;
		}
		return { ok: true, missing: [] };
	},

	async init(c) {
		await this.intDB(c);
		await this.v2_3DB(c);
		await this.v2_4DB(c);
		await this.v2_5DB(c);
		await this.v2_6DB(c);
		await this.v2_7DB(c);
		await this.v2_8DB(c);
		await this.v3_0DB(c);
		await this.v3_1DB(c);
		await this.v3_2DB(c);
		await this.v3_3DB(c);
		await this.v3_4DB(c);
		await this.v3_5DB(c);
		await this.v3_6DB(c);
		await this.forkDB(c);
		await this.verifySchema(c);
		await userService.initAdmin(c);
	},

	// fork（fuofox/CloudMail）自有迁移，幂等：
	// 第一批 归档/垃圾邮件 folder 字段；第二批 自定义文件夹/标签/收信规则
	// 第三批 稍后提醒 snooze_until + 安全评估 auth_*/risk_score
	// 红尘整合第 2 批 联系人 contact 表（kxx4988/cloud-mail-hongchen, MIT）
	// 红尘整合第 5 批 分范围自动清理 setting 新列（默认全关）
	// 红尘整合第 6 批 回收站：email.deleted_at/prev_* + setting.recycle_days
	// 批次 A IMAP/SMTP：imap_password 表 + setting 网关/心跳列（纯新增）
	// 批次 B TG 用户级绑定：notify_bind 表（纯新增；不做红尘 notify_follow，见 entity 注释）
	async forkDB(c) {
		try {
			await c.env.db.prepare(`ALTER TABLE email ADD COLUMN folder INTEGER NOT NULL DEFAULT 0;`).run();
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
		try {
			await c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_user_folder ON email(user_id, type, folder, is_del, email_id)`).run();
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
		try {
			await c.env.db.prepare(`ALTER TABLE email ADD COLUMN custom_folder_id INTEGER NOT NULL DEFAULT 0;`).run();
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
		try {
			await c.env.db.batch([
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS mail_folder (
						folder_id INTEGER PRIMARY KEY AUTOINCREMENT,
						user_id INTEGER NOT NULL,
						name TEXT NOT NULL,
						sort INTEGER NOT NULL DEFAULT 0,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS mail_tag (
						tag_id INTEGER PRIMARY KEY AUTOINCREMENT,
						user_id INTEGER NOT NULL,
						name TEXT NOT NULL,
						color TEXT NOT NULL DEFAULT '#3b82f6',
						sort INTEGER NOT NULL DEFAULT 0,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS email_tag (
						email_id INTEGER NOT NULL,
						tag_id INTEGER NOT NULL,
						user_id INTEGER NOT NULL,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
						PRIMARY KEY (email_id, tag_id)
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS mail_rule (
						rule_id INTEGER PRIMARY KEY AUTOINCREMENT,
						user_id INTEGER NOT NULL,
						name TEXT NOT NULL,
						enabled INTEGER NOT NULL DEFAULT 1,
						match_type TEXT NOT NULL DEFAULT 'any',
						conditions TEXT NOT NULL DEFAULT '{}',
						actions TEXT NOT NULL DEFAULT '{}',
						sort INTEGER NOT NULL DEFAULT 0,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
					)
				`),
				c.env.db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS idx_mail_folder_user_name ON mail_folder(user_id, name COLLATE NOCASE)`),
				c.env.db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS idx_mail_tag_user_name ON mail_tag(user_id, name COLLATE NOCASE)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_tag_tag ON email_tag(tag_id, user_id, email_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_tag_user ON email_tag(user_id, email_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_mail_rule_user ON mail_rule(user_id, enabled, sort, rule_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_custom_folder ON email(user_id, custom_folder_id, is_del, email_id)`),
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
		// 红尘整合第 2 批：联系人表（纯新增，幂等）
		try {
			await c.env.db.batch([
				c.env.db.prepare(`CREATE TABLE IF NOT EXISTS contact (
					contact_id INTEGER PRIMARY KEY AUTOINCREMENT,
					user_id INTEGER NOT NULL,
					name TEXT NOT NULL DEFAULT '',
					email TEXT NOT NULL,
					source INTEGER NOT NULL DEFAULT 0,
					create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
					update_time TEXT
				)`),
				c.env.db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS uniq_contact_user_email ON contact(user_id, email)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_contact_user_id ON contact(user_id, contact_id)`),
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
		// 红尘整合第 4 批：TG 管理员层 setting 新列（逐列 ALTER，幂等）
		for (const ddl of [
			`ALTER TABLE setting ADD COLUMN tg_push_normal INTEGER NOT NULL DEFAULT 1;`,
			`ALTER TABLE setting ADD COLUMN tg_push_noone INTEGER NOT NULL DEFAULT 1;`,
			`ALTER TABLE setting ADD COLUMN tg_push_spam INTEGER NOT NULL DEFAULT 0;`,
			`ALTER TABLE setting ADD COLUMN tg_webhook_secret TEXT NOT NULL DEFAULT '';`,
			`ALTER TABLE setting ADD COLUMN tg_webhook_url TEXT NOT NULL DEFAULT '';`,
		]) {
			try {
				await c.env.db.prepare(ddl).run();
			} catch (e) {
				console.warn(`sql skip:${e.message}`);
			}
		}
		// 红尘整合第 5 批：分范围自动清理（逐列 ALTER，幂等；全部默认关闭）
		for (const ddl of [
			`ALTER TABLE setting ADD COLUMN clean_sent_enabled INTEGER NOT NULL DEFAULT 0;`,
			`ALTER TABLE setting ADD COLUMN clean_sent_days INTEGER NOT NULL DEFAULT 365;`,
			`ALTER TABLE setting ADD COLUMN clean_sent_exclude TEXT NOT NULL DEFAULT '';`,
			`ALTER TABLE setting ADD COLUMN clean_inbox_enabled INTEGER NOT NULL DEFAULT 0;`,
			`ALTER TABLE setting ADD COLUMN clean_inbox_days INTEGER NOT NULL DEFAULT 365;`,
			`ALTER TABLE setting ADD COLUMN clean_inbox_exclude TEXT NOT NULL DEFAULT '';`,
			`ALTER TABLE setting ADD COLUMN clean_spam_enabled INTEGER NOT NULL DEFAULT 0;`,
			`ALTER TABLE setting ADD COLUMN clean_spam_days INTEGER NOT NULL DEFAULT 30;`,
			`ALTER TABLE setting ADD COLUMN clean_spam_exclude TEXT NOT NULL DEFAULT '';`,
			`ALTER TABLE setting ADD COLUMN clean_noone_enabled INTEGER NOT NULL DEFAULT 0;`,
			`ALTER TABLE setting ADD COLUMN clean_noone_days INTEGER NOT NULL DEFAULT 30;`,
			`ALTER TABLE setting ADD COLUMN clean_noone_exclude TEXT NOT NULL DEFAULT '';`,
			`ALTER TABLE setting ADD COLUMN clean_migrated INTEGER NOT NULL DEFAULT 0;`,
		]) {
			try {
				await c.env.db.prepare(ddl).run();
			} catch (e) {
				console.warn(`sql skip:${e.message}`);
			}
		}
		// 旧版全局 auto_clean_days/auto_clean_exclude 一次性迁移：原配置若开启，
		// 四个范围沿用相同天数与排除列表，避免升级后已有配置丢失；clean_migrated
		// 防止之后用户关掉开关又被重复打开。旧配置为 0 时四范围保持默认关闭。
		try {
			await c.env.db.prepare(`
				UPDATE setting SET
					clean_sent_enabled = CASE WHEN auto_clean_days > 0 THEN 1 ELSE clean_sent_enabled END,
					clean_inbox_enabled = CASE WHEN auto_clean_days > 0 THEN 1 ELSE clean_inbox_enabled END,
					clean_spam_enabled = CASE WHEN auto_clean_days > 0 THEN 1 ELSE clean_spam_enabled END,
					clean_noone_enabled = CASE WHEN auto_clean_days > 0 THEN 1 ELSE clean_noone_enabled END,
					clean_sent_days = CASE WHEN auto_clean_days > 0 THEN auto_clean_days ELSE clean_sent_days END,
					clean_inbox_days = CASE WHEN auto_clean_days > 0 THEN auto_clean_days ELSE clean_inbox_days END,
					clean_spam_days = CASE WHEN auto_clean_days > 0 THEN auto_clean_days ELSE clean_spam_days END,
					clean_noone_days = CASE WHEN auto_clean_days > 0 THEN auto_clean_days ELSE clean_noone_days END,
					clean_sent_exclude = CASE WHEN auto_clean_days > 0 THEN auto_clean_exclude ELSE clean_sent_exclude END,
					clean_inbox_exclude = CASE WHEN auto_clean_days > 0 THEN auto_clean_exclude ELSE clean_inbox_exclude END,
					clean_spam_exclude = CASE WHEN auto_clean_days > 0 THEN auto_clean_exclude ELSE clean_spam_exclude END,
					clean_noone_exclude = CASE WHEN auto_clean_days > 0 THEN auto_clean_exclude ELSE clean_noone_exclude END,
					clean_migrated = 1
				WHERE clean_migrated = 0
			`).run();
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
		// 红尘整合第 6 批：回收站（复用 is_del=1 语义，新增删除时间与原文件夹；幂等）
		for (const ddl of [
			`ALTER TABLE email ADD COLUMN deleted_at INTEGER;`,
			`ALTER TABLE email ADD COLUMN prev_folder INTEGER NOT NULL DEFAULT 0;`,
			`ALTER TABLE email ADD COLUMN prev_custom_folder_id INTEGER NOT NULL DEFAULT 0;`,
			`ALTER TABLE setting ADD COLUMN recycle_days INTEGER NOT NULL DEFAULT 30;`,
			`CREATE INDEX IF NOT EXISTS idx_email_recycle ON email(user_id, is_del, deleted_at)`,
		]) {
			try {
				await c.env.db.prepare(ddl).run();
			} catch (e) {
				console.warn(`sql skip:${e.message}`);
			}
		}
		// 存量已软删邮件回填删除时间为升级时刻，避免一上线就被超期清理；
		// 保存中（status=6）是收信中间态不是回收站，不回填。
		try {
			await c.env.db.prepare(
				`UPDATE email SET deleted_at = CAST(strftime('%s','now') AS INTEGER) * 1000
				 WHERE is_del = 1 AND deleted_at IS NULL AND status <> 6`
			).run();
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
		// 邮箱下拉置顶：account.pinned（置顶排最前、可取消，幂等）
		try {
			await c.env.db.prepare(`ALTER TABLE account ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;`).run();
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
		// 默认显示邮箱：account.is_default（左上角切换器默认显示/写信默认发件人，幂等）
		try {
			await c.env.db.prepare(`ALTER TABLE account ADD COLUMN is_default INTEGER NOT NULL DEFAULT 0;`).run();
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
		// 批次 A：IMAP/SMTP 应用密码表 + 网关设置列（纯新增、幂等；
		// 未配置网关时 imap_gateway_domain 为空，网页端完全不受影响）
		try {
			await c.env.db.batch([
				c.env.db.prepare(`CREATE TABLE IF NOT EXISTS imap_password (
					imap_password_id INTEGER PRIMARY KEY AUTOINCREMENT,
					user_id INTEGER NOT NULL,
					account_id INTEGER NOT NULL,
					name TEXT NOT NULL DEFAULT '',
					hash TEXT NOT NULL,
					credential_version INTEGER NOT NULL DEFAULT 1,
					status INTEGER NOT NULL DEFAULT 0,
					expire_time TEXT,
					last_used TEXT,
					reset_time TEXT,
					deleted_at TEXT,
					create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
				)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_imap_pw_account ON imap_password(account_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_imap_pw_user ON imap_password(user_id)`),
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
		for (const ddl of [
			`ALTER TABLE imap_password ADD COLUMN credential_version INTEGER NOT NULL DEFAULT 1;`,
			`ALTER TABLE imap_password ADD COLUMN expire_time TEXT;`,
			`ALTER TABLE setting ADD COLUMN imap_gateway_domain TEXT NOT NULL DEFAULT '';`,
			`ALTER TABLE setting ADD COLUMN imap_hb_key TEXT NOT NULL DEFAULT '';`,
			`ALTER TABLE setting ADD COLUMN imap_hb_time TEXT NOT NULL DEFAULT '';`,
			`ALTER TABLE setting ADD COLUMN imap_hb_first_time TEXT NOT NULL DEFAULT '';`,
			`ALTER TABLE setting ADD COLUMN imap_hb_version TEXT NOT NULL DEFAULT '';`,
			`ALTER TABLE setting ADD COLUMN imap_hb_cert_days INTEGER NOT NULL DEFAULT -1;`,
			`ALTER TABLE setting ADD COLUMN imap_hb_domain TEXT NOT NULL DEFAULT '';`,
		]) {
			try {
				await c.env.db.prepare(ddl).run();
			} catch (e) {
				console.warn(`sql skip:${e.message}`);
			}
		}
		// 批次 B：TG 用户级绑定表（纯新增、幂等；每用户一条，chat 全局唯一防串绑）
		try {
			await c.env.db.batch([
				c.env.db.prepare(`CREATE TABLE IF NOT EXISTS notify_bind (
					bind_id INTEGER PRIMARY KEY AUTOINCREMENT,
					user_id INTEGER NOT NULL,
					channel TEXT NOT NULL DEFAULT 'telegram',
					bot_token_enc TEXT NOT NULL,
					token_mask TEXT NOT NULL DEFAULT '',
					bot_username TEXT NOT NULL DEFAULT '',
					target TEXT NOT NULL,
					enabled INTEGER NOT NULL DEFAULT 1,
					push_normal INTEGER NOT NULL DEFAULT 1,
					push_spam INTEGER NOT NULL DEFAULT 0,
					fail_count INTEGER NOT NULL DEFAULT 0,
					auto_disabled INTEGER NOT NULL DEFAULT 0,
					last_error TEXT NOT NULL DEFAULT '',
					last_fail_time TEXT,
					cmd_installed INTEGER NOT NULL DEFAULT 0,
					cmd_webhook_url TEXT NOT NULL DEFAULT '',
					cmd_install_time TEXT,
					cmd_last_used TEXT,
					create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
					update_time TEXT
				)`),
				c.env.db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS uniq_notify_bind_user_channel ON notify_bind(user_id, channel)`),
				c.env.db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS uniq_notify_bind_channel_target ON notify_bind(channel, target)`),
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
		// 批次 C：发信渠道聚合（setting.providers/aggregation_enabled 默认关、
		// email.send_provider、provider_send_log 尝试日志；纯新增、幂等。
		// 旧 resend_tokens 明文加密迁移到 providers 并清空明文列，聚合关时
		// 仍走原 Resend 直连路径。部署前已备份 D1。）
		for (const ddl of [
			`ALTER TABLE setting ADD COLUMN providers TEXT NOT NULL DEFAULT '{}';`,
			`ALTER TABLE setting ADD COLUMN aggregation_enabled INTEGER NOT NULL DEFAULT 0;`,
			`ALTER TABLE email ADD COLUMN send_provider TEXT;`,
			`CREATE TABLE IF NOT EXISTS provider_send_log (
				log_id INTEGER PRIMARY KEY AUTOINCREMENT,
				domain TEXT NOT NULL DEFAULT '',
				provider TEXT NOT NULL,
				kind TEXT NOT NULL DEFAULT 'attempt',
				status TEXT NOT NULL,
				recipient_count INTEGER NOT NULL DEFAULT 0,
				provider_message_id TEXT,
				email_id INTEGER,
				error TEXT,
				create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
			)`,
			`CREATE INDEX IF NOT EXISTS idx_provider_log_time ON provider_send_log(create_time)`,
			`CREATE INDEX IF NOT EXISTS idx_provider_log_domain ON provider_send_log(domain, provider, kind, status)`,
			`CREATE INDEX IF NOT EXISTS idx_email_send_provider ON email(send_provider, create_time)`,
		]) {
			try {
				await c.env.db.prepare(ddl).run();
			} catch (e) {
				console.warn(`sql skip:${e.message}`);
			}
		}
		try {
			await providerService.migrateLegacyResendTokens(c);
		} catch (e) {
			console.warn(`[providers] legacy token migration failed: ${e.message}`);
		}
		// AI 批次（借鉴 prism-mail）：MCP API Key 表、服务端草稿表、
		// email.verify_link/ai_summary 缓存列、setting.ai_summary_enabled（默认开）。
		// 纯新增、幂等；未生成 MCP Key 时零影响。部署前已备份 D1。
		try {
			await c.env.db.batch([
				c.env.db.prepare(`CREATE TABLE IF NOT EXISTS mcp_api_key (
					key_id INTEGER PRIMARY KEY AUTOINCREMENT,
					user_id INTEGER NOT NULL,
					name TEXT NOT NULL DEFAULT '',
					key_prefix TEXT NOT NULL,
					key_hash TEXT NOT NULL,
					key_mask TEXT NOT NULL DEFAULT '',
					status INTEGER NOT NULL DEFAULT 0,
					allow_triage INTEGER NOT NULL DEFAULT 0,
					allow_draft INTEGER NOT NULL DEFAULT 0,
					expire_time TEXT,
					last_used TEXT,
					deleted_at TEXT,
					create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
				)`),
				c.env.db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS uniq_mcp_key_prefix ON mcp_api_key(key_prefix)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_mcp_key_user ON mcp_api_key(user_id)`),
				c.env.db.prepare(`CREATE TABLE IF NOT EXISTS mail_draft (
					draft_id INTEGER PRIMARY KEY AUTOINCREMENT,
					user_id INTEGER NOT NULL,
					account_id INTEGER NOT NULL DEFAULT 0,
					send_email TEXT NOT NULL DEFAULT '',
					name TEXT NOT NULL DEFAULT '',
					receive_email TEXT NOT NULL DEFAULT '[]',
					cc_email TEXT NOT NULL DEFAULT '[]',
					bcc_email TEXT NOT NULL DEFAULT '[]',
					subject TEXT NOT NULL DEFAULT '',
					content TEXT NOT NULL DEFAULT '',
					text TEXT NOT NULL DEFAULT '',
					source TEXT NOT NULL DEFAULT 'mcp',
					create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
					update_time TEXT
				)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_mail_draft_user ON mail_draft(user_id, draft_id)`),
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
		try {
			await c.env.db.prepare(`CREATE TABLE IF NOT EXISTS email_translation (
				email_id INTEGER NOT NULL,
				target TEXT NOT NULL,
				subject TEXT NOT NULL DEFAULT '',
				body TEXT NOT NULL DEFAULT '',
				truncated INTEGER NOT NULL DEFAULT 0,
				model TEXT NOT NULL DEFAULT '',
				create_time TEXT,
				PRIMARY KEY (email_id, target)
			)`).run();
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
		for (const ddl of [
			`ALTER TABLE email ADD COLUMN verify_link TEXT NOT NULL DEFAULT '';`,
			`ALTER TABLE email ADD COLUMN ai_summary TEXT;`,
			`ALTER TABLE email ADD COLUMN ai_summary_time TEXT;`,
			`ALTER TABLE setting ADD COLUMN ai_summary_enabled INTEGER NOT NULL DEFAULT 1;`,
			// AI/借鉴第二批：附件提取缓存列（setting 表 100 列触顶，fork 设置存 fork_setting）
			`ALTER TABLE attachments ADD COLUMN extracted_text TEXT;`,
			`ALTER TABLE attachments ADD COLUMN extracted_at TEXT;`,
			// WebDAV 附件存储：记录后端与 WebDAV 路径（配置存 fork_setting，不加 setting 列）
			`ALTER TABLE attachments ADD COLUMN storage_backend TEXT NOT NULL DEFAULT '';`,
			`ALTER TABLE attachments ADD COLUMN storage_path TEXT NOT NULL DEFAULT '';`,
			// 用户头像（2026-12-23）：对象存储 key，空=首字默认头像
			`ALTER TABLE user ADD COLUMN avatar_key TEXT NOT NULL DEFAULT '';`,
			`CREATE TABLE IF NOT EXISTS fork_setting (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '');`,
			// OAuth 调整（2026-12-23）：LinuxDo/GitHub 登录移除，清空已存密钥并禁用
			// （列保留不删，避免迁移风险；已绑定用户账号密码登录不受影响）
			`UPDATE setting SET linuxdo_client_id='', linuxdo_client_secret='', linuxdo_switch=1,
				github_client_id='', github_client_secret='', github_switch=1
				WHERE linuxdo_client_id<>'' OR linuxdo_client_secret<>'' OR linuxdo_switch<>1
				OR github_client_id<>'' OR github_client_secret<>'' OR github_switch<>1;`,
		]) {
			try {
				await c.env.db.prepare(ddl).run();
			} catch (e) {
				console.warn(`sql skip:${e.message}`);
			}
		}
	// 临时邮箱表（功能已于 2026-12-24 删除，表保留不展示：B1 只读防抢占仍查此表，历史邮件不受影响）
		try {
			await c.env.db.batch([
				c.env.db.prepare(`CREATE TABLE IF NOT EXISTS temp_mailbox (
					temp_id INTEGER PRIMARY KEY AUTOINCREMENT,
					user_id INTEGER NOT NULL,
					email TEXT NOT NULL,
					domain TEXT NOT NULL,
					prefix TEXT NOT NULL,
					status TEXT NOT NULL DEFAULT 'active',
					expire_at INTEGER NOT NULL,
					reserve_until INTEGER NOT NULL DEFAULT 0,
					receive_count INTEGER NOT NULL DEFAULT 0,
					last_receive TEXT,
					create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
				)`),
				c.env.db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS uniq_temp_mail_email ON temp_mailbox(email COLLATE NOCASE)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_temp_mail_user ON temp_mailbox(user_id, status, expire_at)`),
				c.env.db.prepare(`CREATE TABLE IF NOT EXISTS fork_setting (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`),
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
	// 安全修复第2批 B5：TG token 指纹唯一索引 + chat 确认标记（幂等）
		for (const ddl of [
			`ALTER TABLE notify_bind ADD COLUMN token_fingerprint TEXT NOT NULL DEFAULT '';`,
			`ALTER TABLE notify_bind ADD COLUMN chat_confirmed INTEGER NOT NULL DEFAULT 0;`,
			`ALTER TABLE notify_bind ADD COLUMN chat_confirmed_at TEXT;`,
			// 存量绑定保存时已通过探活校验，回填已确认，避免误判未确认
			`UPDATE notify_bind SET chat_confirmed=1 WHERE chat_confirmed=0;`,
			`CREATE UNIQUE INDEX IF NOT EXISTS uniq_notify_bind_token_fp
			 ON notify_bind(token_fingerprint) WHERE token_fingerprint<>'';`,
		]) {
			try {
				await c.env.db.prepare(ddl).run();
			} catch (e) {
				console.warn(`sql skip:${e.message}`);
			}
		}
	// 第三批：稍后提醒 + 安全评估（逐列 ALTER，重复执行失败跳过）
		for (const ddl of [
			`ALTER TABLE email ADD COLUMN snooze_until INTEGER;`,
			`ALTER TABLE email ADD COLUMN auth_spf TEXT NOT NULL DEFAULT 'unknown';`,
			`ALTER TABLE email ADD COLUMN auth_dkim TEXT NOT NULL DEFAULT 'unknown';`,
			`ALTER TABLE email ADD COLUMN auth_dmarc TEXT NOT NULL DEFAULT 'unknown';`,
			`ALTER TABLE email ADD COLUMN risk_score INTEGER;`,
			`CREATE INDEX IF NOT EXISTS idx_email_snooze ON email(snooze_until) WHERE snooze_until IS NOT NULL`,
		]) {
			try {
				await c.env.db.prepare(ddl).run();
			} catch (e) {
				console.warn(`sql skip:${e.message}`);
			}
		}

		// 权限简化（2026-12-24）：角色只保留「管理 / 用户」两档，一次性迁移（fork_setting 标记防重跑）
		try {
			await c.env.db.prepare(`CREATE TABLE IF NOT EXISTS fork_setting (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`).run();
			const done = await c.env.db.prepare(`SELECT value FROM fork_setting WHERE key='roles_simplified_v1'`).first();
			if (!done) {
				const roles = (await c.env.db.prepare(`SELECT role_id, name, is_default FROM role ORDER BY sort, role_id`).all()).results || [];
				if (roles.length) {
					// 用户档：优先已有「用户」，其次「普通用户」，再次原默认角色，最后第一个
					let userRole = roles.find(r => r.name === '用户') || roles.find(r => r.name === '普通用户')
						|| roles.find(r => r.is_default) || roles[0];
					let adminRole = roles.find(r => r.name === '管理');
					if (!adminRole) {
						const ins = await c.env.db.prepare(
							`INSERT INTO role (name, key, sort, description, user_id, is_default, send_count, send_type, account_count, avail_domain, ban_email, ban_email_type)
							 VALUES ('管理', NULL, -1, '全部管理权限', 0, 0, 0, 'count', 0, '', '', 0)`).run();
						adminRole = { role_id: ins.meta.last_row_id, name: '管理' };
					}
					// 管理档补齐全部权限（幂等 NOT EXISTS）
					await c.env.db.prepare(
						`INSERT INTO role_perm (role_id, perm_id) SELECT ?, perm_id FROM perm
						 WHERE NOT EXISTS (SELECT 1 FROM role_perm WHERE role_id = ? AND role_perm.perm_id = perm.perm_id)`)
						.bind(adminRole.role_id, adminRole.role_id).run();
					// 其余角色映射：含管理类权限 -> 管理，否则 -> 用户；用户与注册密钥同步改挂，不丢权限
					for (const r of roles) {
						if (r.role_id === userRole.role_id || r.role_id === adminRole.role_id) continue;
						const hit = await c.env.db.prepare(
							`SELECT COUNT(*) AS n FROM role_perm rp JOIN perm p ON p.perm_id = rp.perm_id
							 WHERE rp.role_id = ? AND p.perm_key IN ('setting:set','user:add','user:delete','user:set-type','role:add','role:set','all-email:query')`)
							.bind(r.role_id).first();
						const target = hit && hit.n > 0 ? adminRole.role_id : userRole.role_id;
						await c.env.db.prepare(`UPDATE user SET type = ? WHERE type = ?`).bind(target, r.role_id).run();
						await c.env.db.prepare(`UPDATE reg_key SET role_id = ? WHERE role_id = ?`).bind(target, r.role_id).run();
						await c.env.db.prepare(`DELETE FROM role_perm WHERE role_id = ?`).bind(r.role_id).run();
						await c.env.db.prepare(`DELETE FROM role WHERE role_id = ?`).bind(r.role_id).run();
					}
					await c.env.db.prepare(`UPDATE role SET name='用户', is_default=1, description='普通使用权限' WHERE role_id = ?`).bind(userRole.role_id).run();
					await c.env.db.prepare(`UPDATE role SET is_default=0 WHERE role_id = ?`).bind(adminRole.role_id).run();
					await c.env.db.prepare(`INSERT OR REPLACE INTO fork_setting (key, value) VALUES ('roles_simplified_v1', '1')`).run();
				}
			}
		} catch (e) {
			console.warn(`roles simplify skip:${e.message}`);
		}

		// 安全修复第3批 D8：转发审计表（规则/全局转发尝试留痕，纯新增）
		try {
			await c.env.db.batch([
				c.env.db.prepare(`CREATE TABLE IF NOT EXISTS forward_audit (
					audit_id INTEGER PRIMARY KEY AUTOINCREMENT,
					user_id INTEGER NOT NULL DEFAULT 0,
					rule_id INTEGER NOT NULL DEFAULT 0,
					email_id INTEGER NOT NULL DEFAULT 0,
					forward_to TEXT NOT NULL DEFAULT '',
					kind TEXT NOT NULL DEFAULT 'rule',
					result TEXT NOT NULL DEFAULT '',
					create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
				)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_forward_audit_user_time ON forward_audit(user_id, create_time)`),
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}

		// 删除账户入口移除（2026-12-24，Jeremy 批准）：my:delete 权限键全角色收回并删除，
		// 自删接口仅 env.admin 可达（security envAdminOnlyRoutes）；用户列表删他人不受影响。
		// 幂等：无此权限行时各 DELETE 影响 0 行。父节点「个人设置」无子项时一并清理。
		try {
			await c.env.db.batch([
				c.env.db.prepare(`DELETE FROM role_perm WHERE perm_id IN (SELECT perm_id FROM perm WHERE perm_key = 'my:delete')`),
				c.env.db.prepare(`DELETE FROM perm WHERE perm_key = 'my:delete'`),
				c.env.db.prepare(`DELETE FROM role_perm WHERE perm_id IN (
					SELECT perm_id FROM perm WHERE name = '个人设置' AND pid = 0
					  AND NOT EXISTS (SELECT 1 FROM perm child WHERE child.pid = perm.perm_id))`),
				c.env.db.prepare(`DELETE FROM perm WHERE name = '个人设置' AND pid = 0
					AND NOT EXISTS (SELECT 1 FROM perm child WHERE child.pid = perm.perm_id)`),
			]);
		} catch (e) {
			console.warn(`my:delete perm cleanup skip:${e.message}`);
		}

		// 权限标签改名（2026-12-24）：all-email:* 自 C6 起后端强制仅无人收件
		// （status=NOONE，全站所有域名下收件人不存在的邮件），原「全部邮件」标签误导，
		// 改为「无人收件」与实际范围一致；幂等 UPDATE，权限键不变不影响已赋权。
		try {
			await c.env.db.batch([
				c.env.db.prepare(`UPDATE perm SET name='无人收件' WHERE perm_id=27 AND pid=0`),
				c.env.db.prepare(`UPDATE perm SET name='无人收件查看' WHERE perm_key='all-email:query'`),
				c.env.db.prepare(`UPDATE perm SET name='无人收件删除' WHERE perm_key='all-email:delete'`),
			]);
		} catch (e) {
			console.warn(`noone perm rename skip:${e.message}`);
		}

		// 通知集成（2026-12-24）：Bark/ntfy/企业微信/飞书/钉钉渠道（配置加密）+ Web Push 订阅。
		// 统一偏好与 VAPID 密钥存 fork_setting（私钥加密），不加 setting 列。
		try {
			await c.env.db.batch([
				c.env.db.prepare(`CREATE TABLE IF NOT EXISTS notify_channel (
					channel_id INTEGER PRIMARY KEY AUTOINCREMENT,
					user_id INTEGER NOT NULL,
					channel TEXT NOT NULL,
					config_enc TEXT NOT NULL,
					mask TEXT NOT NULL DEFAULT '',
					enabled INTEGER NOT NULL DEFAULT 1,
					last_error TEXT NOT NULL DEFAULT '',
					create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
					update_time TEXT
				)`),
				c.env.db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS uniq_notify_channel_user_channel ON notify_channel(user_id, channel)`),
				c.env.db.prepare(`CREATE TABLE IF NOT EXISTS webpush_subscription (
					sub_id INTEGER PRIMARY KEY AUTOINCREMENT,
					user_id INTEGER NOT NULL,
					endpoint TEXT NOT NULL,
					p256dh TEXT NOT NULL,
					auth TEXT NOT NULL,
					ua TEXT NOT NULL DEFAULT '',
					fail_count INTEGER NOT NULL DEFAULT 0,
					create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
					update_time TEXT
				)`),
				c.env.db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS uniq_webpush_endpoint ON webpush_subscription(endpoint)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_webpush_user ON webpush_subscription(user_id)`),
			]);
		} catch (e) {
			console.warn(`notify channel tables skip:${e.message}`);
		}
	},

	async v3_6DB(c) {
		try {
			// 保留当前的 1（关闭）和 2（开启），只转换旧版的关闭值和刷新间隔。
			await c.env.db.prepare(`
				UPDATE setting SET auto_refresh = CASE WHEN auto_refresh = 0 THEN 1 ELSE 2 END
				WHERE auto_refresh NOT IN (1, 2)
			`).run();
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}

		try {
			await c.env.db.batch([
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN login_verify INTEGER NOT NULL DEFAULT 1`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN login_verify_count INTEGER NOT NULL DEFAULT 1`)
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
	},

	async v3_5DB(c) {
		await c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_user_create_time ON email(user_id, create_time)`).run();
	},

	async v3_4DB(c) {
		try {
			await c.env.db.prepare(`ALTER TABLE email ADD COLUMN sender_email TEXT NOT NULL DEFAULT '';`).run();
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
	},

	async v3_3DB(c) {
		try {
			await c.env.db.batch([
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN auto_clean_days INTEGER NOT NULL DEFAULT 0;`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN auto_clean_exclude TEXT NOT NULL DEFAULT '';`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_create_time ON email(create_time)`)
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}

		try {
			await c.env.db.batch([
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN webhook_url TEXT NOT NULL DEFAULT '';`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN webhook_status INTEGER NOT NULL DEFAULT 1;`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN webhook_retry INTEGER NOT NULL DEFAULT 0;`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN webhook_secret TEXT NOT NULL DEFAULT '';`)
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
	},

	async v3_2DB(c) {
		try {
			await c.env.db.batch([
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN linuxdo_client_id TEXT NOT NULL DEFAULT '';`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN linuxdo_client_secret TEXT NOT NULL DEFAULT '';`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN github_client_id TEXT NOT NULL DEFAULT '';`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN github_client_secret TEXT NOT NULL DEFAULT '';`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN google_client_id TEXT NOT NULL DEFAULT '';`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN google_client_secret TEXT NOT NULL DEFAULT '';`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN linuxdo_switch INTEGER NOT NULL DEFAULT 1;`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN github_switch INTEGER NOT NULL DEFAULT 1;`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN google_switch INTEGER NOT NULL DEFAULT 1;`)
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}

		try {
			await c.env.db.batch([
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_list_user ON email(user_id, type, is_del, email_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_list_account ON email(user_id, account_id, type, is_del, email_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_star_user_email ON star(user_id, email_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_star_email_user ON star(email_id, user_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_name_nocase ON email(name COLLATE NOCASE)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_subject_nocase ON email(subject COLLATE NOCASE)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_to_email_nocase ON email(to_email COLLATE NOCASE)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_send_email_nocase ON email(send_email COLLATE NOCASE)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_noone_id ON email(email_id) WHERE status = 7`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_type_id ON email(type, email_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_account_user_del_sort ON account(user_id, is_del, sort, account_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_saving_account ON email(account_id) WHERE status = 6`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_type_name ON email(type, name)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_type_create_time ON email(type, create_time)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_user_create_time ON user(create_time)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_user_type ON user(type)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_attachments_email_type ON attachments(email_id, type)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_role_perm_role ON role_perm(role_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_oauth_oauth_user_id ON oauth(oauth_user_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_oauth_user_id ON oauth(user_id)`)
			]);
		} catch (e) {
			console.warn(`跳过索引：${e.message}`);
		}
	},

	async v3_1DB(c) {
		try {
			await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN sync_delete INTEGER NOT NULL DEFAULT 0;`).run();
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
	},


	async v3_0DB(c) {
		try {
			await c.env.db.batch([
				await c.env.db.prepare(`ALTER TABLE email ADD COLUMN code TEXT NOT NULL DEFAULT '';`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN ai_code INTEGER NOT NULL DEFAULT 1;`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN ai_code_filter TEXT NOT NULL DEFAULT '';`)
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}

		try {
			await c.env.db.batch([
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN black_subject TEXT NOT NULL DEFAULT '';`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN black_content TEXT NOT NULL DEFAULT '';`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN black_from TEXT NOT NULL DEFAULT '';`)
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}

	},

	async v2_8DB(c) {
		try {
			await c.env.db.batch([
				c.env.db.prepare(`ALTER TABLE account ADD COLUMN sort INTEGER NOT NULL DEFAULT 0;`)
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
	},

	async v2_7DB(c) {
		try {
			await c.env.db.batch([
				c.env.db.prepare(`ALTER TABLE setting RENAME COLUMN auto_refresh_time TO auto_refresh;`)
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
	},

	async v2_6DB(c) {
		try {
			await c.env.db.prepare(`ALTER TABLE account ADD COLUMN all_receive INTEGER NOT NULL DEFAULT 0;`).run();
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
	},

	async v2_5DB(c) {

		try {
			await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN email_prefix_filter text NOT NULL DEFAULT '';`).run();
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}

		try {
			await c.env.db.batch([
				c.env.db.prepare(`ALTER TABLE email ADD COLUMN unread INTEGER NOT NULL DEFAULT 0;`),
				c.env.db.prepare(`UPDATE email SET unread = 1;`)
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}

	},

	async v2_4DB(c) {
		try {
			await c.env.db.prepare(`
				CREATE TABLE IF NOT EXISTS oauth (
					oauth_id INTEGER PRIMARY KEY AUTOINCREMENT,
					oauth_user_id TEXT,
					username TEXT,
					name TEXT,
					avatar TEXT,
					active INTEGER,
					trust_level INTEGER,
					silenced INTEGER,
					create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
					platform INTEGER NOT NULL DEFAULT 0,
					user_id INTEGER NOT NULL DEFAULT 0
				)
			`).run();
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}

		try {
			await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN min_email_prefix INTEGER NOT NULL DEFAULT 1;`).run();
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}

	},

	async v2_3DB(c) {
		try {
			await c.env.db.batch([
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN force_path_style	INTEGER NOT NULL DEFAULT 1;`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN custom_domain TEXT NOT NULL DEFAULT '';`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN tg_msg_to TEXT NOT NULL DEFAULT 'show';`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN tg_msg_from TEXT NOT NULL DEFAULT 'only-name';`)
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}

		try {
			await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN tg_msg_text TEXT NOT NULL DEFAULT 'show';`).run();
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}

	},

	// 2.0 及之前：最终表结构一次 batch 建好，不再逐步 ALTER
	async intDB(c) {
		const noticeContent = 'This project is for learning and communication only. Illegal use is prohibited.<br>Please comply with local laws. The author assumes no legal liability.' +
			'<br><br>' +
			'本项目仅供学习交流，禁止用于违法业务。<br>请遵守当地法规，作者不承担任何法律责任。';

		try {
			await c.env.db.batch([
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS email (
						email_id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
						send_email TEXT,
						name TEXT,
						account_id INTEGER NOT NULL,
						user_id INTEGER NOT NULL,
						subject TEXT,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
						is_del INTEGER DEFAULT 0 NOT NULL,
						type INTEGER NOT NULL DEFAULT 0,
						status INTEGER NOT NULL DEFAULT 0,
						resend_email_id TEXT,
						message TEXT,
						recipient TEXT NOT NULL DEFAULT '[]',
						cc TEXT NOT NULL DEFAULT '[]',
						bcc TEXT NOT NULL DEFAULT '[]',
						message_id TEXT NOT NULL DEFAULT '',
						in_reply_to TEXT NOT NULL DEFAULT '',
						relation TEXT NOT NULL DEFAULT '',
						to_email TEXT NOT NULL DEFAULT '',
						to_name TEXT NOT NULL DEFAULT '',
						content TEXT,
						text TEXT
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS star (
						star_id INTEGER PRIMARY KEY AUTOINCREMENT,
						user_id INTEGER NOT NULL,
						email_id INTEGER NOT NULL,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS attachments (
						att_id INTEGER PRIMARY KEY AUTOINCREMENT,
						user_id INTEGER NOT NULL,
						email_id INTEGER NOT NULL,
						account_id INTEGER NOT NULL,
						key TEXT NOT NULL,
						filename TEXT,
						mime_type TEXT,
						size INTEGER,
						disposition TEXT,
						related TEXT,
						content_id TEXT,
						encoding TEXT,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
						status INTEGER NOT NULL DEFAULT 0,
						type INTEGER NOT NULL DEFAULT 0
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS user (
						user_id INTEGER PRIMARY KEY AUTOINCREMENT,
						email TEXT NOT NULL,
						type INTEGER DEFAULT 1 NOT NULL,
						password TEXT NOT NULL,
						salt TEXT NOT NULL,
						status INTEGER DEFAULT 0 NOT NULL,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
						active_time DATETIME,
						is_del INTEGER DEFAULT 0 NOT NULL,
						create_ip TEXT,
						active_ip TEXT,
						os TEXT,
						browser TEXT,
						device TEXT,
						sort INTEGER NOT NULL DEFAULT 0,
						send_count INTEGER NOT NULL DEFAULT 0,
						reg_key_id INTEGER NOT NULL DEFAULT 0
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS account (
						account_id INTEGER PRIMARY KEY AUTOINCREMENT,
						email TEXT NOT NULL,
						name TEXT NOT NULL DEFAULT '',
						status INTEGER DEFAULT 0 NOT NULL,
						latest_email_time DATETIME,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
						user_id INTEGER NOT NULL,
						is_del INTEGER DEFAULT 0 NOT NULL
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS setting (
						register INTEGER NOT NULL DEFAULT 0,
						receive INTEGER NOT NULL DEFAULT 0,
						add_email INTEGER NOT NULL DEFAULT 0,
						many_email INTEGER NOT NULL DEFAULT 0,
						title TEXT NOT NULL DEFAULT '',
						auto_refresh INTEGER NOT NULL DEFAULT 2,
						register_verify INTEGER NOT NULL DEFAULT 1,
						add_email_verify INTEGER NOT NULL DEFAULT 1,
						resend_tokens TEXT NOT NULL DEFAULT '{}',
						send INTEGER NOT NULL DEFAULT 0,
						r2_domain TEXT,
						site_key TEXT,
						secret_key TEXT,
						background TEXT,
						login_opacity INTEGER NOT NULL DEFAULT 0.90,
						tg_bot_token TEXT NOT NULL DEFAULT '',
						tg_chat_id TEXT NOT NULL DEFAULT '',
						tg_bot_status INTEGER NOT NULL DEFAULT 1,
						forward_email TEXT NOT NULL DEFAULT '',
						forward_status INTEGER NOT NULL DEFAULT 1,
						rule_email TEXT NOT NULL DEFAULT '',
						rule_type INTEGER NOT NULL DEFAULT 0,
						reg_key INTEGER NOT NULL DEFAULT 1,
						reg_verify_count INTEGER NOT NULL DEFAULT 1,
						add_verify_count INTEGER NOT NULL DEFAULT 1,
						notice_title TEXT NOT NULL DEFAULT 'Cloud Mail',
						notice_content TEXT NOT NULL DEFAULT '',
						notice_type TEXT NOT NULL DEFAULT 'none',
						notice_duration INTEGER NOT NULL DEFAULT 0,
						notice_offset INTEGER NOT NULL DEFAULT 0,
						notice_position TEXT NOT NULL DEFAULT 'top-right',
						notice_width INTEGER NOT NULL DEFAULT 340,
						notice INTEGER NOT NULL DEFAULT 0,
						no_recipient INTEGER NOT NULL DEFAULT 1,
						login_domain INTEGER NOT NULL DEFAULT 0,
						bucket TEXT NOT NULL DEFAULT '',
						region TEXT NOT NULL DEFAULT '',
						endpoint TEXT NOT NULL DEFAULT '',
						s3_access_key TEXT NOT NULL DEFAULT '',
						s3_secret_key TEXT NOT NULL DEFAULT ''
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS perm (
						perm_id INTEGER PRIMARY KEY AUTOINCREMENT,
						name TEXT NOT NULL,
						perm_key TEXT,
						pid INTEGER NOT NULL DEFAULT 0,
						type INTEGER NOT NULL DEFAULT 2,
						sort INTEGER
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS role (
						role_id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
						name TEXT NOT NULL,
						key TEXT,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
						sort INTEGER DEFAULT 0,
						description TEXT,
						user_id INTEGER,
						is_default INTEGER DEFAULT 0,
						send_count INTEGER,
						send_type TEXT NOT NULL DEFAULT 'count',
						account_count INTEGER,
						avail_domain TEXT NOT NULL DEFAULT '',
						ban_email TEXT NOT NULL DEFAULT '',
						ban_email_type INTEGER NOT NULL DEFAULT 0
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS role_perm (
						id INTEGER PRIMARY KEY AUTOINCREMENT,
						role_id INTEGER,
						perm_id INTEGER
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS reg_key (
						rege_key_id INTEGER PRIMARY KEY AUTOINCREMENT,
						code TEXT NOT NULL COLLATE NOCASE DEFAULT '',
						count INTEGER NOT NULL DEFAULT 0,
						role_id INTEGER NOT NULL DEFAULT 0,
						user_id INTEGER NOT NULL DEFAULT 0,
						expire_time DATETIME,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS verify_record (
						vr_id INTEGER PRIMARY KEY AUTOINCREMENT,
						ip TEXT NOT NULL DEFAULT '',
						count INTEGER NOT NULL DEFAULT 1,
						type INTEGER NOT NULL DEFAULT 0,
						update_time DATETIME DEFAULT CURRENT_TIMESTAMP
					)
				`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_user_id_account_id ON email(user_id, account_id)`),
				c.env.db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS idx_account_email_nocase ON account (email COLLATE NOCASE)`),
				c.env.db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS idx_user_email_unique_nocase ON user(email COLLATE NOCASE)`),
				c.env.db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS idx_setting_code ON reg_key(code COLLATE NOCASE)`),
				c.env.db.prepare(`
					INSERT INTO setting (
						register, receive, add_email, many_email, title, auto_refresh, register_verify, add_email_verify,
						resend_tokens, send, login_opacity,
						tg_bot_token, tg_chat_id, tg_bot_status, forward_email, forward_status, rule_email, rule_type,
						reg_key, reg_verify_count, add_verify_count,
						notice_title, notice_content, notice_type, notice_duration, notice_offset, notice_position, notice_width, notice, no_recipient,
						login_domain, bucket, region, endpoint, s3_access_key, s3_secret_key
					)
					SELECT 0, 0, 0, 0, 'Cloud Mail', 2, 1, 1,
						'{}', 0, 0.90,
						'', '', 1, '', 1, '', 0,
						1, 1, 1,
						'Cloud Mail', ?, 'none', 0, 0, 'top-right', 340, 0, 1,
						0, '', '', '', '', ''
					WHERE NOT EXISTS (SELECT 1 FROM setting)
				`).bind(noticeContent),
				c.env.db.prepare(`
					INSERT OR IGNORE INTO perm (perm_id, name, perm_key, pid, type, sort) VALUES
					(1, '邮件', NULL, 0, 0, 0),
					(2, '邮件删除', 'email:delete', 1, 2, 1),
					(3, '邮件发送', 'email:send', 1, 2, 0),
					(6, '用户信息', NULL, 0, 1, 3),
					(7, '用户查看', 'user:query', 6, 2, 0),
					(8, '密码修改', 'user:set-pwd', 6, 2, 2),
					(9, '状态修改', 'user:set-status', 6, 2, 3),
					(10, '权限修改', 'user:set-type', 6, 2, 4),
					(11, '用户删除', 'user:delete', 6, 2, 7),
					(13, '权限控制', '', 0, 1, 5),
					(14, '身份查看', 'role:query', 13, 2, 0),
					(15, '身份修改', 'role:set', 13, 2, 1),
					(16, '身份删除', 'role:delete', 13, 2, 2),
					(17, '系统设置', '', 0, 1, 6),
					(18, '设置查看', 'setting:query', 17, 2, 0),
					(19, '设置修改', 'setting:set', 17, 2, 1),
					(21, '邮箱侧栏', '', 0, 0, 1),
					(22, '邮箱查看', 'account:query', 21, 2, 0),
					(23, '邮箱添加', 'account:add', 21, 2, 1),
					(24, '邮箱删除', 'account:delete', 21, 2, 2),
					(25, '用户添加', 'user:add', 6, 2, 1),
					(26, '发件重置', 'user:reset-send', 6, 2, 6),
					(27, '无人收件', '', 0, 1, 4),
					(28, '无人收件查看', 'all-email:query', 27, 2, 0),
					(29, '无人收件删除', 'all-email:delete', 27, 2, 0),
					(30, '身份添加', 'role:add', 13, 2, -1),
					(31, '分析页', NULL, 0, 1, 2.1),
					(32, '数据查看', 'analysis:query', 31, 2, 1),
					(33, '注册密钥', NULL, 0, 1, 5.1),
					(34, '密钥查看', 'reg-key:query', 33, 2, 0),
					(35, '密钥添加', 'reg-key:add', 33, 2, 1),
					(36, '密钥删除', 'reg-key:delete', 33, 2, 2)
				`),
				// 先写入默认权限，再创建首个角色。两条语句共用同一个批次。
				c.env.db.prepare(`
					WITH default_permissions(id, perm_id) AS (
						VALUES (100, 2), (101, 21), (102, 22), (103, 23), (104, 24),
						       (107, 1), (108, 3)
					)
					INSERT INTO role_perm (id, role_id, perm_id)
					SELECT id, 1, perm_id FROM default_permissions
					WHERE NOT EXISTS (SELECT 1 FROM role)
					  AND NOT EXISTS (SELECT 1 FROM role_perm)
				`),
				c.env.db.prepare(`
					INSERT INTO role (
						role_id, name, key, create_time, sort, description, user_id, is_default, send_count, send_type, account_count, avail_domain, ban_email, ban_email_type
					)
					SELECT 1, '用户', NULL, '0000-00-00 00:00:00', 0, '普通使用权限', 0, 1, NULL, 'ban', 10, '', '', 0
					WHERE NOT EXISTS (SELECT 1 FROM role)
				`)
			]);
		} catch (e) {
			console.warn(`sql skip:${e.message}`);
		}
	},
};
export { dbInit };
