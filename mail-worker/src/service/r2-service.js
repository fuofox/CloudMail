import s3Service from './s3-service';
import settingService from './setting-service';
import kvObjService from './kv-obj-service';
import webdavService from './webdav-service';
import { publicFileHeaders, isDangerousAttType, isSafeInlineAtt } from '../utils/att-headers';
import { normalizeOssKey } from '../utils/oss-key';

// 对象存储路由：默认后端为 S3（已配置时）/ R2 / KV（原有逻辑不变）；
// WebDAV 仅用于附件（attachments.storage_backend='webdav' 的记录），
// 按记录走对应后端，旧附件与背景图等非附件对象不受影响。
const r2Service = {

	async storageType(c) {

		const setting = await settingService.query(c);
		const { bucket, endpoint, s3AccessKey, s3SecretKey } = setting;

		if (!!(bucket && endpoint && s3AccessKey && s3SecretKey)) {
			return 'S3';
		}

		if (c.env.r2) {
			return 'R2';
		}

		return 'KV';
	},

	// 附件实际后端展示：WebDAV 启用并选中时新附件走 WebDAV，否则默认后端
	async attStorageType(c) {
		if (await webdavService.active(c).catch(() => false)) return 'WebDAV';
		return this.storageType(c);
	},

	async putObj(c, key, content, metadata) {

		const storageType = await this.storageType(c);

		if (storageType === 'KV') {
			await kvObjService.putObj(c, key, content, metadata);
		}

		if (storageType === 'R2') {
			await c.env.r2.put(key, content, {
				httpMetadata: { ...metadata }
			});
		}

		if (storageType === 'S3') {
			await s3Service.putObj(c, key, content, metadata);
		}

	},

	// 按 key 查附件记录的存储后端（同 key 内容哈希相同，任一 WebDAV 记录可读）
	async attBackendByKey(c, key) {
		try {
			return await c.env.db.prepare(
				`SELECT storage_backend, storage_path FROM attachments
				 WHERE key=? AND storage_backend='webdav' AND storage_path<>''
				 ORDER BY att_id DESC LIMIT 1`
			).bind(key).first();
		} catch { return null; }
	},

	async getObj(c, rawKey, attRow) {
		// A1：对象读一律走 key 白名单（附件/静态/头像前缀），保留键拒绝
		const key = normalizeOssKey(rawKey);
		if (!key) return null;
		// attRow 可为 attachments 行（snake_case）或 {storageBackend, storagePath}
		const backend = attRow?.storage_backend ?? attRow?.storageBackend;
		const path = attRow?.storage_path ?? attRow?.storagePath;
		if (backend === 'webdav' && path) {
			const resp = await webdavService.getAtt(c, path);
			return resp ? await resp.arrayBuffer() : null;
		}
		if (!attRow) {
			const row = await this.attBackendByKey(c, key);
			if (row) {
				const resp = await webdavService.getAtt(c, row.storage_path);
				if (resp) return await resp.arrayBuffer();
			}
		}
		const storageType = await this.storageType(c);

		if (storageType === 'KV') {
			return await kvObjService.getObj(c, key);
		}

		if (storageType === 'R2') {
			return await c.env.r2.get(key);
		}

		if (storageType === 'S3') {
			return await s3Service.getObj(c, key);
		}
	},

	/**
	 * Always returns a Response (or null if missing) so HTTP handlers
	 * can serve KV / R2 / S3 / WebDAV the same way.
	 */
	async toObjResp(c, rawKey) {
		const key = normalizeOssKey(rawKey);
		if (!key) return null;
		try {
			const row = await this.attBackendByKey(c, key);
			if (row) {
				const resp = await webdavService.getAtt(c, row.storage_path);
				if (resp) {
					// 附件元信息取记录，避免 WebDAV 服务端回的 content-type 不可信
					const attRow = await c.env.db.prepare(
						`SELECT filename, mime_type, content_id FROM attachments
						 WHERE key=? AND storage_backend='webdav' ORDER BY att_id DESC LIMIT 1`
					).bind(key).first().catch(() => null);
					const mime = attRow?.mime_type;
					return new Response(resp.body, {
						headers: publicFileHeaders({
							contentType: isDangerousAttType(mime) ? 'application/octet-stream' : mime,
							contentDisposition: attRow?.content_id && isSafeInlineAtt(mime)
								? `inline;filename=${attRow.filename}`
								: `attachment;filename=${attRow?.filename || 'attachment'}`
						})
					});
				}
				// WebDAV 读不到再试默认后端（降级副本/迁移期）
			}
			const storageType = await this.storageType(c);

			if (storageType === 'KV') {
				return await kvObjService.getObj(c, key);
			}

			if (storageType === 'R2') {
				const obj = await c.env.r2.get(key);
				if (!obj) {
					return null;
				}
				return new Response(obj.body, {
					headers: publicFileHeaders({
						contentType: obj.httpMetadata?.contentType,
						contentDisposition: obj.httpMetadata?.contentDisposition
					})
				});
			}

			if (storageType === 'S3') {
				return await s3Service.getObj(c, key);
			}

			return null;
		} catch (e) {
			const status = e?.$metadata?.httpStatusCode;
			const code = e?.name || e?.Code || e?.code;
			if (status === 404 || code === 'NoSuchKey' || code === 'NotFound') {
				return null;
			}
			throw e;
		}
	},

	async delete(c, key) {

		const storageType = await this.storageType(c);

		if (storageType === 'KV') {
			await kvObjService.deleteObj(c, key);
		}

		if (storageType === 'R2') {
			await c.env.r2.delete(key);
		}

		if (storageType === 'S3'){
			await s3Service.deleteObj(c, key);
		}

	}

};
export default r2Service;
