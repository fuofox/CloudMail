import { sqliteTable, integer, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const  att = sqliteTable('attachments', {
	attId: integer('att_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull(),
	emailId: integer('email_id').notNull(),
	accountId: integer('account_id').notNull(),
	key: text('key').notNull(),
	filename: text('filename'),
	mimeType: text('mime_type'),
	size: integer('size'),
	status: text('status').default(0).notNull(),
	type: integer('type').default(0).notNull(),
	disposition: text('disposition'),
	related: text('related'),
	contentId: text('content_id'),
	encoding: text('encoding'),
	createTime: text('create_time').default(sql`CURRENT_TIMESTAMP`).notNull(),
	// AI/借鉴第二批：附件文本提取缓存
	extractedText: text('extracted_text'),
	extractedAt: text('extracted_at'),
	// WebDAV 附件存储：storage_backend 空/default=默认后端(R2/S3/KV)，
	// webdav=WebDAV，webdav-fallback=原拟 WebDAV 失败降级默认后端；
	// storage_path 为 WebDAV 相对路径（默认后端为空，用 key）。
	storageBackend: text('storage_backend').default('').notNull(),
	storagePath: text('storage_path').default('').notNull(),
});

