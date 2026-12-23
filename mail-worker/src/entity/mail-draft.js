import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

// AI 批次：服务端草稿表（MCP create_draft 落库，网页草稿箱合并显示）。
// 网页本地草稿仍在浏览器 IndexedDB，两者并存；source 区分来源（mcp/web）。
export const mailDraft = sqliteTable('mail_draft', {
	draftId: integer('draft_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull(),
	accountId: integer('account_id').notNull().default(0),
	sendEmail: text('send_email').notNull().default(''),
	name: text('name').notNull().default(''),
	receiveEmail: text('receive_email').notNull().default('[]'),
	ccEmail: text('cc_email').notNull().default('[]'),
	bccEmail: text('bcc_email').notNull().default('[]'),
	subject: text('subject').notNull().default(''),
	content: text('content').notNull().default(''),
	text: text('text').notNull().default(''),
	source: text('source').notNull().default('mcp'),
	createTime: text('create_time').default(sql`CURRENT_TIMESTAMP`).notNull(),
	updateTime: text('update_time'),
});
export default mailDraft;
