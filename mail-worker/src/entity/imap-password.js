import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

// 批次 A：第三方客户端（IMAP/SMTP）应用密码表，建表由 init.js forkDB() 负责（幂等）。
// 移植自 kxx4988/cloud-mail-hongchen（MIT），新增 expire_time 有效期列。
export const imapPassword = sqliteTable('imap_password', {
	imapPasswordId: integer('imap_password_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull(),
	accountId: integer('account_id').notNull(),
	name: text('name').notNull().default(''), // 备注
	hash: text('hash').notNull(), // PBKDF2 哈希，明文永不落库
	credentialVersion: integer('credential_version').notNull().default(1),
	status: integer('status').notNull().default(0), // 0 生效 / 1 已停用（吊销）
	expireTime: text('expire_time'), // 有效期（UTC 字符串），NULL = 永不过期
	lastUsed: text('last_used'),
	resetTime: text('reset_time'),
	deletedAt: text('deleted_at'),
	createTime: text('create_time').default(sql`CURRENT_TIMESTAMP`).notNull(),
});
export default imapPassword
