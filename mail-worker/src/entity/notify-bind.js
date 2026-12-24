import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

// 批次 B：用户级 Telegram 绑定（参考 kxx4988/cloud-mail-hongchen notify_bind，MIT；按本 fork 适配）
// 每用户一条（channel='telegram'，user_id+channel 唯一）：用自己的 bot 收自己账号的邮件。
// bot_token_enc 为 AES-GCM 密文（密钥由 jwt_secret 派生），明文不入库、不返回前端，只回 token_mask。
// 红尘的 notify_follow（关注站点 bot 名单）本 fork 不做：绑定校验改用用户自己 bot 发测试消息证明
// chat 可达，不依赖管理员站点 bot 是否配置；管理员群发已有 tg_chat_id 名单，无需关注名单。
export const notifyBind = sqliteTable('notify_bind', {
	bindId: integer('bind_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull(),
	channel: text('channel').notNull().default('telegram'),
	botTokenEnc: text('bot_token_enc').notNull(),
	tokenMask: text('token_mask').notNull().default(''),
	// B5：token 指纹（HMAC）唯一索引防同一 bot 被多用户绑；chat 确认标记（探活成功置 1）
	tokenFingerprint: text('token_fingerprint').notNull().default(''),
	chatConfirmed: integer('chat_confirmed').notNull().default(0),
	chatConfirmedAt: text('chat_confirmed_at'),
	botUsername: text('bot_username').notNull().default(''),
	target: text('target').notNull(), // chat id（私聊为正数字）
	enabled: integer('enabled').notNull().default(1),
	pushNormal: integer('push_normal').notNull().default(1),
	pushSpam: integer('push_spam').notNull().default(0),
	// 确定性失效自愈：连续 3 次自动停用（auto_disabled=1）并在个人设置显示原因
	failCount: integer('fail_count').notNull().default(0),
	autoDisabled: integer('auto_disabled').notNull().default(0),
	lastError: text('last_error').notNull().default(''),
	lastFailTime: text('last_fail_time'),
	// 查询命令 webhook 安装状态
	cmdInstalled: integer('cmd_installed').notNull().default(0),
	cmdWebhookUrl: text('cmd_webhook_url').notNull().default(''),
	cmdInstallTime: text('cmd_install_time'),
	cmdLastUsed: text('cmd_last_used'),
	createTime: text('create_time').default(sql`CURRENT_TIMESTAMP`).notNull(),
	updateTime: text('update_time')
});

export default notifyBind;
