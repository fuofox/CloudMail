import { sqliteTable, text, integer} from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
export const email = sqliteTable('email', {
	emailId: integer('email_id').primaryKey({ autoIncrement: true }),
	sendEmail: text('send_email'),
	name: text('name'),
	senderEmail: text('sender_email').default('').notNull(),
	accountId: integer('account_id').notNull(),
	userId: integer('user_id').notNull(),
	subject: text('subject'),
	code: text('code').default('').notNull(),
	// AI 批次：收信时提取的验证链接（Magic Link/确认/激活/重置），无则为空
	verifyLink: text('verify_link').default('').notNull(),
	// AI 批次：AI 摘要缓存 JSON（手动触发，见 ai-service.summarize）
	aiSummary: text('ai_summary'),
	aiSummaryTime: text('ai_summary_time'),
	text: text('text'),
	content: text('content'),
	cc: text('cc').default('[]'),
	bcc: text('bcc').default('[]'),
	recipient: text('recipient'),
	toEmail: text('to_email').default('').notNull(),
	toName: text('to_name').default('').notNull(),
	inReplyTo: text('in_reply_to').default(''),
	relation: text('relation').default(''),
	messageId: text('message_id').default(''),
	type: integer('type').default(0).notNull(),
	status: integer('status').default(0).notNull(),
	resendEmailId: text('resend_email_id'),
	// 批次 C：实际发信渠道 resend/plunk/ahasend/cloudflare/internal（旧记录为空；
	// resend_email_id 存该渠道的邮件 id，webhook 按渠道+id 回写状态）
	sendProvider: text('send_provider'),
	message: text('message'),
	unread: integer('unread').default(0).notNull(),
	// fork 新增：0 收件箱/正常，1 已归档，2 垃圾邮件（仅收件有意义）
	folder: integer('folder').default(0).notNull(),
	// fork 新增（第二批）：自定义文件夹 mail_folder.folder_id，0 未放入（与 folder 枚举区分）
	customFolderId: integer('custom_folder_id').default(0).notNull(),
	// fork 新增（第三批）：稍后提醒到期时间（epoch 毫秒，null 未设置）
	snoozeUntil: integer('snooze_until'),
	// fork 新增（第三批）：收信安全评估（unknown 未评估/无头）
	authSpf: text('auth_spf').default('unknown').notNull(),
	authDkim: text('auth_dkim').default('unknown').notNull(),
	authDmarc: text('auth_dmarc').default('unknown').notNull(),
	riskScore: integer('risk_score'),
	createTime: text('create_time').default(sql`CURRENT_TIMESTAMP`).notNull(),
	// is_del=1 即在回收站（红尘整合第 6 批）；deleted_at 为进回收站时间（epoch 毫秒）
	isDel: integer('is_del').default(0).notNull(),
	deletedAt: integer('deleted_at'),
	prevFolder: integer('prev_folder').default(0).notNull(),
	prevCustomFolderId: integer('prev_custom_folder_id').default(0).notNull()
});
export default email
