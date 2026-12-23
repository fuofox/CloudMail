// [S66] 联系人表：按登录用户隔离，只新建不改动任何现有表
import { sqliteTable, integer, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const contact = sqliteTable('contact', {
	contactId: integer('contact_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull(),
	name: text('name').notNull().default(''),
	email: text('email').notNull(),
	source: integer('source').notNull().default(0), // [S66] 0=手动添加 1=从最近联系人导入
	createTime: text('create_time').notNull().default(sql`CURRENT_TIMESTAMP`),
	updateTime: text('update_time'),
});
