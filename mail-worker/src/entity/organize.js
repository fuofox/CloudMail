import { sqliteTable, text, integer, primaryKey } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

// fork 新增（第二批）：自定义文件夹。注意与 email.folder 枚举（0收件箱/1归档/2垃圾）区分，
// 邮件归属用 email.custom_folder_id，0 表示未放入自定义文件夹。
export const mailFolder = sqliteTable('mail_folder', {
	folderId: integer('folder_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull(),
	name: text('name').notNull(),
	sort: integer('sort').default(0).notNull(),
	createTime: text('create_time').default(sql`CURRENT_TIMESTAMP`).notNull(),
});

// fork 新增（第二批）：标签
export const mailTag = sqliteTable('mail_tag', {
	tagId: integer('tag_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull(),
	name: text('name').notNull(),
	color: text('color').default('#3b82f6').notNull(),
	sort: integer('sort').default(0).notNull(),
	createTime: text('create_time').default(sql`CURRENT_TIMESTAMP`).notNull(),
});

// fork 新增（第二批）：邮件-标签多对多
export const emailTag = sqliteTable('email_tag', {
	emailId: integer('email_id').notNull(),
	tagId: integer('tag_id').notNull(),
	userId: integer('user_id').notNull(),
	createTime: text('create_time').default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [primaryKey({ columns: [table.emailId, table.tagId] })]);

// fork 新增（第二批）：收信规则，conditions/actions 为 JSON 文本
export const mailRule = sqliteTable('mail_rule', {
	ruleId: integer('rule_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull(),
	name: text('name').notNull(),
	enabled: integer('enabled').default(1).notNull(),
	matchType: text('match_type').default('any').notNull(),
	conditions: text('conditions').default('{}').notNull(),
	actions: text('actions').default('{}').notNull(),
	sort: integer('sort').default(0).notNull(),
	createTime: text('create_time').default(sql`CURRENT_TIMESTAMP`).notNull(),
});
