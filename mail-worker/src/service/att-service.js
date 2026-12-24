import orm from '../entity/orm';
import { att } from '../entity/att';
import { and, eq, isNull, inArray, desc } from 'drizzle-orm';
import r2Service from './r2-service';
import webdavService, { WEBDAV_MAX_BYTES } from './webdav-service';
import constant from '../const/constant';
import fileUtils from '../utils/file-utils';
import { attConst } from '../const/entity-const';
import { parseHTML } from 'linkedom';
import { v4 as uuidv4 } from 'uuid';
import domainUtils from '../utils/domain-uitls';
import settingService from "./setting-service";
import proxyService from './proxy-service';
import { ATT_CACHE_CONTROL, isDangerousAttType, isSafeInlineAtt } from '../utils/att-headers';
import { signedOssPath } from '../utils/signing';

const attService = {

	// WebDAV 附件存储：启用并选中时新附件写 WebDAV（按域名/日期/邮件ID 组织），
	// 失败或超限降级默认后端并在记录标记 webdav-fallback，避免丢附件。
	async domainOfAccount(c, accountId) {
		if (!accountId) return 'unknown';
		try {
			const row = await c.env.db.prepare(
				`SELECT email FROM account WHERE account_id=?`).bind(accountId).first();
			return String(row?.email || '').split('@')[1] || 'unknown';
		} catch { return 'unknown'; }
	},

	toBytes(content) {
		if (content instanceof Uint8Array) return content;
		if (content instanceof ArrayBuffer) return new Uint8Array(content);
		if (ArrayBuffer.isView(content)) return new Uint8Array(content.buffer, content.byteOffset, content.byteLength);
		if (typeof content === 'string') return new TextEncoder().encode(content);
		return null;
	},

	// 返回 {storageBackend, storagePath} 写入 attachments 记录
	async putAttContent(c, meta, content, metadata) {
		const bytes = this.toBytes(content);
		const size = meta.size ?? bytes?.byteLength ?? 0;
		if (await webdavService.active(c).catch(() => false)) {
			if (bytes && size <= WEBDAV_MAX_BYTES) {
				try {
					const domain = await this.domainOfAccount(c, meta.accountId);
					const path = await webdavService.putAtt(c,
						{ domain, emailId: meta.emailId, key: meta.key, filename: meta.filename },
						bytes, metadata?.contentType);
					return { storageBackend: 'webdav', storagePath: path };
				} catch (e) {
					console.error('WebDAV 附件写入失败，降级默认后端：', e.message);
					await r2Service.putObj(c, meta.key, content, metadata);
					return { storageBackend: 'webdav-fallback', storagePath: '' };
				}
			}
			console.warn(`附件超过 WebDAV 上限或内容不可转换，降级默认后端：${meta.filename} ${size}`);
			await r2Service.putObj(c, meta.key, content, metadata);
			return { storageBackend: 'webdav-fallback', storagePath: '' };
		}
		await r2Service.putObj(c, meta.key, content, metadata);
		return { storageBackend: 'default', storagePath: '' };
	},

	async addAtt(c, attachments) {

		for (let attachment of attachments) {

			let metadate = {
				contentType: isDangerousAttType(attachment.mimeType)
					? 'application/octet-stream'
					: attachment.mimeType,
			}

			if (attachment.contentId) {
				metadate.cacheControl = ATT_CACHE_CONTROL
				metadate.contentDisposition = isSafeInlineAtt(attachment.mimeType)
					? `inline;filename=${attachment.filename}`
					: `attachment;filename=${attachment.filename}`
			} else {
				metadate.contentDisposition = `attachment;filename=${attachment.filename}`
			}

			const stored = await this.putAttContent(c, attachment, attachment.content, metadate);
			attachment.storageBackend = stored.storageBackend;
			attachment.storagePath = stored.storagePath;

		}

		// drizzle insert 只取表字段，content 等多余属性忽略
		await orm(c).insert(att).values(attachments.map(a => ({
			userId: a.userId, emailId: a.emailId, accountId: a.accountId, key: a.key,
			filename: a.filename, mimeType: a.mimeType, size: a.size,
			disposition: a.disposition, related: a.related, contentId: a.contentId,
			encoding: a.encoding, type: a.type ?? 0,
			storageBackend: a.storageBackend || 'default', storagePath: a.storagePath || '',
		}))).run();
	},

	async list(c, params, userId) {
		const { emailId } = params || {};

		const rows = await orm(c).select().from(att).where(
			and(
				eq(att.emailId, Number(emailId) || 0),
				eq(att.userId, userId),
				eq(att.type, attConst.type.ATT),
				isNull(att.contentId)
			)
		).all();
		// B6：附件下载/预览走短期签名 URL
		await Promise.all(rows.map(async row => {
			row.url = row.key ? await signedOssPath(c, row.key).catch(() => '') : '';
		}));
		return rows;
	},

	async toImageUrlHtml(c, content, userId) {

		const { r2Domain } = await settingService.query(c);

		const { document } = parseHTML(content);

		const images = Array.from(document.querySelectorAll('img'));

		let imageDataList = [];

		for (const img of images) {

			//邮件正文base64图片转cid附件
			const src = img.getAttribute('src');
			if (src && src.startsWith('data:image')) {
				const file = fileUtils.base64ToFile(src);
				const buff = await file.arrayBuffer();
				const cid = uuidv4().replace(/-/g, '');
				const key = constant.ATTACHMENT_PREFIX + await fileUtils.getBuffHash(buff) + fileUtils.getExtFileName(file.name);

				img.setAttribute('src', 'cid:' + cid);

				const attData = {};
				attData.key = key;
				attData.filename = file.name;
				attData.mimeType = file.type;
				attData.size = file.size;
				attData.buff = buff;
				attData.content = fileUtils.base64ToDataStr(src);
				attData.contentId = cid;

				imageDataList.push(attData);
			}

			// TinyMCE 可能把路径收成 ../attachments 或 /attachments
			const proxyUrl = proxyService.fromProxyPath(src);
			if (proxyUrl) {
				img.setAttribute('src', proxyUrl);
			}

			const attKey = this.fromAttSrc(src);
			const ossDomain = domainUtils.toOssDomain(r2Domain);
			const fromOss = ossDomain && src && src.startsWith(ossDomain);

			//邮件正文站内图片转cid附件
			if (fromOss || attKey) {

				const cid = uuidv4().replace(/-/g, '')
				img.setAttribute('src', 'cid:' + cid);

				const attData = {};

				if (fromOss) {
					attData.key = src.replace(ossDomain + '/','');
				}

				if (attKey) {
					attData.key = attKey;
				}

				attData.contentId = cid;
				attData.type = attConst.type.EMBED;
				imageDataList.push(attData);

			}

			const hasInlineWidth = img.hasAttribute('width');
			const style = img.getAttribute('style') || '';
			const hasStyleWidth = /(^|\s)width\s*:\s*[^;]+/.test(style);

			if (!hasInlineWidth && !hasStyleWidth) {
				const newStyle = (style ? style.trim().replace(/;$/, '') + '; ' : '') + 'max-width: 100%;';
				img.setAttribute('style', newStyle);
			}
		}

		//查询已有内嵌url图片信息
		const keys = [...new Set(imageDataList.filter(item => !item.content).map(item => item.key))];
		// B6：内嵌图复用已有 key 必须查归属（key+userId），他人附件不可复用
		const dbImageList  = await this.selectOneByKeys(c, keys, userId);

		//设置给当前附件
		await Promise.all(imageDataList.map(async image => {
			if (image.content) {
				return;
			}

			const dbImage = dbImageList.find(dbImage => image.key === dbImage.key);
			if (!dbImage) {
				return;
			}

			image.size = dbImage.size;
			image.filename = dbImage.filename;
			image.mimeType = dbImage.mimeType;
			image.contentType = dbImage.mimeType;

			const obj = await r2Service.getObj(c, image.key, dbImage);
			if (!obj) {
				return;
			}

			image.content = obj instanceof ArrayBuffer ? obj : await obj.arrayBuffer();
		}))

		imageDataList = imageDataList.filter(image => image.content);

		return { imageDataList, html: document.toString() };
	},

	async saveSendAtt(c, attList, userId, accountId, emailId) {

		const attDataList = [];

		for (let att of attList) {
			att.buff = fileUtils.base64ToUint8Array(att.content);
			att.key = constant.ATTACHMENT_PREFIX + await fileUtils.getBuffHash(att.buff) + fileUtils.getExtFileName(att.filename);
			const attData = { userId, accountId, emailId };
			attData.key = att.key;
			attData.size = att.buff.length;
			attData.filename = att.filename;
			attData.mimeType = att.type;
			attData.type = attConst.type.ATT;
			attDataList.push(attData);
		}

		for (let i = 0; i < attList.length; i++) {
			const stored = await this.putAttContent(c,
				{ ...attDataList[i], size: attList[i].buff.length }, attList[i].buff, {
					contentType: attList[i].type,
					contentDisposition: `attachment;filename=${attList[i].filename}`
				});
			attDataList[i].storageBackend = stored.storageBackend;
			attDataList[i].storagePath = stored.storagePath;
		}

		await orm(c).insert(att).values(attDataList).run();

	},

	async saveArticleAtt(c, attDataList, userId, accountId, emailId) {

		for (let attData of attDataList) {
			attData.userId = userId;
			attData.emailId = emailId;
			attData.accountId = accountId;
			attData.type = attConst.type.EMBED;
			if (!attData.buff) {
				// 复用已有对象（站内图片转 cid）：继承原记录后端/路径
				const exist = await r2Service.attBackendByKey(c, attData.key).catch(() => null);
				attData.storageBackend = exist ? 'webdav' : 'default';
				attData.storagePath = exist?.storage_path || '';
				continue;
			}
			const stored = await this.putAttContent(c,
				{ ...attData, size: attData.size ?? attData.buff.byteLength }, attData.buff, {
					contentType: isDangerousAttType(attData.mimeType)
						? 'application/octet-stream'
						: attData.mimeType,
					cacheControl: ATT_CACHE_CONTROL,
					contentDisposition: isSafeInlineAtt(attData.mimeType)
						? `inline;filename=${attData.filename}`
						: `attachment;filename=${attData.filename}`
				});
			attData.storageBackend = stored.storageBackend;
			attData.storagePath = stored.storagePath;
			delete attData.buff;
		}

		await orm(c).insert(att).values(attDataList).run();

	},

	async removeByUserIds(c, userIds) {
		await this.removeAttByField(c, 'user_id', userIds);
	},

	async removeByEmailIds(c, emailIds) {
		await this.removeAttByField(c, 'email_id', emailIds);
	},

	selectByEmailIds(c, emailIds) {
		return orm(c).select().from(att).where(
			and(
				inArray(att.emailId, emailIds),
				eq(att.type, attConst.type.ATT)
			))
			.all();
	},

	async removeAttByField(c, fieldName, fieldValues) {

		const sqlList = [];

		fieldValues.forEach(value => {

			sqlList.push(

				c.env.db.prepare(
					`SELECT a.key, a.att_id, a.storage_backend, a.storage_path
						FROM attachments a
							   JOIN (SELECT key
									 FROM attachments
									 GROUP BY key
									 HAVING COUNT (*) = 1) t
									ON a.key = t.key
						WHERE a.${fieldName} = ?;`
					).bind(value)
			)

			sqlList.push(c.env.db.prepare(`DELETE FROM attachments WHERE ${fieldName} = ?`).bind(value))

		});

		const attListResult = await c.env.db.batch(sqlList);

		const delRows = attListResult.flatMap(r => r.results || []);
		const delKeyList = delRows.filter(r => r.storage_backend !== 'webdav').map(r => r.key);
		const delWebdavPaths = delRows
			.filter(r => r.storage_backend === 'webdav' && r.storage_path)
			.map(r => r.storage_path);

		if (delKeyList.length > 0) {
			try {
				await this.batchDelete(c, delKeyList);
			} catch (e) {
				console.error('删除附件文件失败：', e);
			}
		}
		for (const path of delWebdavPaths) {
			try {
				await webdavService.deleteAtt(c, path);
			} catch (e) {
				console.error('删除 WebDAV 附件失败：', e.message);
			}
		}

	},

	async batchDelete(c, keys) {
		if (!keys.length) return;

		const BATCH_SIZE = 1000;

		for (let i = 0; i < keys.length; i += BATCH_SIZE) {
			const batch = keys.slice(i, i + BATCH_SIZE);
			await r2Service.delete(c, batch);
		}

	},

	async removeByAccountId(c, accountId) {
		await this.removeAttByField(c, "account_id", [accountId])
	},

	selectOneByKeys(c, keys, userId) {
		if (!keys || keys.length === 0) {
			return []
		}
		const conditions = [inArray(att.key, keys)];
		if (userId) conditions.push(eq(att.userId, userId));
		return orm(c).select().from(att).where(and(...conditions)).orderBy(desc(att.attId)).groupBy(att.key).all();
	},

	// attachments/、/attachments/、../attachments/、签名 /oss/attachments/...?exp&sig
	// 都收成存储 key（去掉签名查询，避免把 ?exp=.. 当成 key 一部分）。
	fromAttSrc(src) {
		if (!src) {
			return null;
		}
		const marker = 'attachments/';
		const idx = String(src).indexOf(marker);
		if (idx === -1) {
			return null;
		}
		const key = String(src).slice(idx).split(/[?#]/)[0];
		return /^[A-Za-z0-9._/-]+$/.test(key) && !key.includes('..') ? key : null;
	}
};

export default attService;
