import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

// AI 批次：MCP API Key 表，建表由 init.js forkDB() 负责（幂等）。
// Key 形态 cm_mcp_<prefix>_<secret>：prefix 明文存用于定位行，secret 只存 PBKDF2 哈希；
// 策略开关默认全关 = 只读（allow_triage 可整理 / allow_draft 可建草稿）。
export const mcpApiKey = sqliteTable('mcp_api_key', {
	keyId: integer('key_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull(),
	name: text('name').notNull().default(''),
	keyPrefix: text('key_prefix').notNull(),
	keyHash: text('key_hash').notNull(),
	keyMask: text('key_mask').notNull().default(''),
	status: integer('status').notNull().default(0), // 0 生效 / 1 已停用（吊销）
	allowTriage: integer('allow_triage').notNull().default(0),
	allowDraft: integer('allow_draft').notNull().default(0),
	expireTime: text('expire_time'),
	lastUsed: text('last_used'),
	deletedAt: text('deleted_at'),
	createTime: text('create_time').default(sql`CURRENT_TIMESTAMP`).notNull(),
});
export default mcpApiKey;
