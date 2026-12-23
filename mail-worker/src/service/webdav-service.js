import BizError from '../error/biz-error';
import { encryptSecret, decryptSecret, maskSecret, isMaskedSecret } from '../utils/secret-crypto';

// WebDAV 附件存储后端（2026-12-23，Jeremy 要求保持 Cloudflare 现状、附件可存 WebDAV）。
// 配置存 fork_setting 键值表（setting 表已达 100 列上限）；密码 AES-GCM 加密入库，
// 接口只回掩码，永不回明文/密文、不进日志。未启用时零影响，旧 R2/S3/KV 附件不受影响。
// 兼容 Nextcloud / 群晖 / Alist / 坚果云等标准 WebDAV：Basic Auth、MKCOL 建目录、PROPFIND 测试。
// 限制：Workers fetch 请求体上限约 100MB，附件已在内存中（收信解析/发信 base64），
// 超过 MAX_BYTES 的附件自动降级默认后端（R2/S3/KV），不做分片上传。

export const WEBDAV_MAX_BYTES = 95 * 1024 * 1024;

const KEYS = [
	'webdav_enabled', 'webdav_url', 'webdav_username', 'webdav_password_enc',
	'webdav_password_mask', 'webdav_root', 'webdav_allow_private', 'att_storage_backend',
];

async function ensureTable(c) {
	await c.env.db.prepare(
		`CREATE TABLE IF NOT EXISTS fork_setting (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`
	).run();
}

async function readRaw(c) {
	if (c.get?.('webdavRaw')) return c.get('webdavRaw');
	const raw = {};
	try {
		const { results } = await c.env.db.prepare(
			`SELECT key, value FROM fork_setting WHERE key IN (${KEYS.map(() => '?').join(',')})`
		).bind(...KEYS).all();
		for (const r of results || []) raw[r.key] = r.value;
	} catch { /* 表未建 = 未配置 */ }
	c.set?.('webdavRaw', raw);
	return raw;
}

async function writeRaw(c, patch) {
	await ensureTable(c);
	for (const [k, v] of Object.entries(patch)) {
		await c.env.db.prepare(
			`INSERT INTO fork_setting (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`
		).bind(k, String(v ?? '')).run();
	}
	c.set?.('webdavRaw', null);
}

// ---------- SSRF 防护 ----------
function isPrivateHost(hostname) {
	const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
	if (!h) return true;
	if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') ||
		h.endsWith('.internal') || h.endsWith('.lan') || h.endsWith('.home')) return true;
	// IPv4
	const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
	if (m) {
		const [a, b] = [Number(m[1]), Number(m[2])];
		if (a === 0 || a === 10 || a === 127) return true;
		if (a === 172 && b >= 16 && b <= 31) return true;
		if (a === 192 && b === 168) return true;
		if (a === 169 && b === 254) return true; // 含云元数据 169.254.169.254
		if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT，含阿里云元数据段
		if (a >= 224) return true; // 组播/保留
		return false;
	}
	// IPv6：回环/链路本地/唯一本地/未指定
	if (h.includes(':')) {
		if (h === '::1' || h === '::') return true;
		if (/^fe[89ab]/.test(h)) return true;
		if (/^f[cd]/.test(h)) return true;
		if (h.startsWith('::ffff:')) return isPrivateHost(h.slice(7));
		return false;
	}
	// 无点主机名视为内网名
	if (!h.includes('.')) return true;
	return false;
}

export function validateWebdavUrl(value, allowPrivate) {
	const v = String(value || '').trim();
	if (!v) throw new BizError('请填写 WebDAV 服务器 URL', 400);
	let url;
	try { url = new URL(v); } catch { throw new BizError('WebDAV URL 格式不正确', 400); }
	if (!['http:', 'https:'].includes(url.protocol)) {
		throw new BizError('WebDAV URL 只支持 http/https', 400);
	}
	if (url.username || url.password) {
		throw new BizError('URL 中不要带账号密码，请填到用户名/密码栏', 400);
	}
	if (!allowPrivate && isPrivateHost(url.hostname)) {
		throw new BizError('WebDAV 地址为内网/保留地址，已拦截（NAS 内网场景请开启「允许内网地址」）', 400);
	}
	// 注：Workers 无法解析 DNS 做二次校验，域名指向内网（DNS rebinding）无法完全防住；
	// 配置入口仅管理员可用，风险与开启内网开关同级，README 已注明。
	url.search = '';
	url.hash = '';
	return url.toString().replace(/\/+$/, '');
}

function normalizeRoot(value) {
	let v = String(value || '').trim().replace(/\\/g, '/');
	v = v.replace(/^\/+|\/+$/g, '');
	if (v.split('/').some(seg => seg === '..' || seg === '.')) {
		throw new BizError('根目录路径不合法', 400);
	}
	return v || 'cloud-mail-attachments';
}

// ---------- 配置 ----------
const webdavService = {

	async config(c) {
		const raw = await readRaw(c);
		return {
			enabled: raw.webdav_enabled === '1',
			url: raw.webdav_url || '',
			username: raw.webdav_username || '',
			passwordEnc: raw.webdav_password_enc || '',
			passwordMask: raw.webdav_password_mask || '',
			root: raw.webdav_root || 'cloud-mail-attachments',
			allowPrivate: raw.webdav_allow_private === '1',
			backend: raw.att_storage_backend === 'webdav' ? 'webdav' : 'default',
		};
	},

	// 新附件是否走 WebDAV：启用 + 后端选中 webdav + 配置完整
	async active(c) {
		const cfg = await this.config(c);
		return cfg.enabled && cfg.backend === 'webdav' && !!cfg.url && !!cfg.username && !!cfg.passwordEnc;
	},

	async adminView(c) {
		const cfg = await this.config(c);
		return {
			enabled: cfg.enabled ? 1 : 0,
			url: cfg.url,
			username: cfg.username,
			passwordMask: cfg.passwordMask,
			root: cfg.root,
			allowPrivate: cfg.allowPrivate ? 1 : 0,
			backend: cfg.backend,
			maxBytes: WEBDAV_MAX_BYTES,
		};
	},

	async save(c, params) {
		const cfg = await this.config(c);
		const enabled = Number(params.enabled) === 1;
		const allowPrivate = Number(params.allowPrivate) === 1;
		const backend = params.backend === 'webdav' ? 'webdav' : 'default';
		const url = params.url !== undefined && String(params.url).trim()
			? validateWebdavUrl(params.url, allowPrivate)
			: (enabled || backend === 'webdav' ? validateWebdavUrl(cfg.url, allowPrivate) : cfg.url);
		const username = params.username !== undefined ? String(params.username).trim() : cfg.username;
		const root = normalizeRoot(params.root !== undefined ? params.root : cfg.root);
		const patch = {
			webdav_enabled: enabled ? '1' : '0',
			webdav_url: url || '',
			webdav_username: username,
			webdav_root: root,
			webdav_allow_private: allowPrivate ? '1' : '0',
			att_storage_backend: backend,
		};
		if (params.clearPassword) {
			patch.webdav_password_enc = '';
			patch.webdav_password_mask = '';
		} else if (params.password && !isMaskedSecret(params.password)) {
			patch.webdav_password_enc = await encryptSecret(c, String(params.password));
			patch.webdav_password_mask = maskSecret(String(params.password));
		}
		const hasPassword = patch.webdav_password_enc !== undefined
			? !!patch.webdav_password_enc : !!cfg.passwordEnc;
		if ((enabled || backend === 'webdav') && (!url || !username || !hasPassword)) {
			throw new BizError('启用 WebDAV 前请填完整 URL、用户名和密码', 400);
		}
		await writeRaw(c, patch);
		return this.adminView(c);
	},

	// 测试连接：PROPFIND 根目录 -> MKCOL 建根目录 -> PUT 临时文件 -> DELETE。
	// 可传表单值先测后存；密码留空时用已存密码。返回每步结果，不抛错。
	async test(c, params = {}) {
		const cfg = await this.config(c);
		const allowPrivate = params.allowPrivate !== undefined
			? Number(params.allowPrivate) === 1 : cfg.allowPrivate;
		const steps = [];
		let conn;
		try {
			const url = validateWebdavUrl(
				params.url && String(params.url).trim() ? params.url : cfg.url, allowPrivate);
			const username = params.username !== undefined && String(params.username).trim()
				? String(params.username).trim() : cfg.username;
			let password = '';
			if (params.password && !isMaskedSecret(params.password)) password = String(params.password);
			else if (cfg.passwordEnc) password = await decryptSecret(c, cfg.passwordEnc).catch(() => '');
			if (!username || !password) throw new BizError('请填写用户名和密码', 400);
			conn = { url, username, password, root: normalizeRoot(params.root ?? cfg.root), allowPrivate };
		} catch (e) {
			return { ok: false, steps: [{ step: '配置校验', ok: false, message: e.message }] };
		}
		try {
			const resp = await this.request(c, conn, 'PROPFIND', '', { depth: '0' });
			steps.push({ step: 'PROPFIND 连接', ok: [200, 207].includes(resp.status),
				message: `HTTP ${resp.status}` });
			if (![200, 207].includes(resp.status)) {
				if (resp.status === 401 || resp.status === 403) {
					steps[0].message += '（账号密码错误或无权限；坚果云需用应用密码）';
				}
				return { ok: false, steps };
			}
		} catch (e) {
			steps.push({ step: 'PROPFIND 连接', ok: false, message: e.message });
			return { ok: false, steps };
		}
		try {
			await this.ensureDirs(c, conn, conn.root);
			steps.push({ step: 'MKCOL 根目录', ok: true, message: conn.root });
		} catch (e) {
			steps.push({ step: 'MKCOL 根目录', ok: false, message: e.message });
			return { ok: false, steps };
		}
		const tmpPath = `${conn.root}/.cloud-mail-test-${Date.now()}.txt`;
		try {
			await this.put(c, conn, tmpPath, new TextEncoder().encode('cloud-mail webdav test'), 'text/plain');
			steps.push({ step: 'PUT 写入测试', ok: true, message: 'OK' });
			await this.remove(c, conn, tmpPath).catch(() => {});
			steps.push({ step: 'DELETE 清理', ok: true, message: 'OK' });
		} catch (e) {
			steps.push({ step: 'PUT 写入测试', ok: false, message: e.message });
			return { ok: false, steps };
		}
		return { ok: true, steps };
	},

	// ---------- 底层请求 ----------
	async conn(c) {
		const cfg = await this.config(c);
		if (!cfg.url || !cfg.username || !cfg.passwordEnc) {
			throw new BizError('WebDAV 未配置完整', 400);
		}
		const password = await decryptSecret(c, cfg.passwordEnc).catch(() => '');
		if (!password) throw new BizError('WebDAV 密码无法解密（jwt_secret 可能已变更），请重新填写', 400);
		return { url: validateWebdavUrl(cfg.url, cfg.allowPrivate), username: cfg.username,
			password, root: cfg.root, allowPrivate: cfg.allowPrivate };
	},

	fileUrl(conn, path) {
		const segs = String(path || '').split('/').filter(Boolean)
			.map(seg => encodeURIComponent(seg));
		return conn.url + (segs.length ? '/' + segs.join('/') : '');
	},

	async request(c, conn, method, path, { body, contentType, depth } = {}) {
		const headers = {
			'Authorization': 'Basic ' + btoa(unescape(encodeURIComponent(`${conn.username}:${conn.password}`))),
			'User-Agent': 'cloud-mail-webdav',
		};
		if (contentType) headers['Content-Type'] = contentType;
		if (depth !== undefined) headers['Depth'] = depth;
		if (body !== undefined && body !== null) {
			headers['Content-Length'] = String(body.byteLength ?? body.length ?? 0);
		}
		let target = this.fileUrl(conn, path);
		for (let hop = 0; hop < 4; hop++) {
			const resp = await fetch(target, { method, headers, body, redirect: 'manual' });
			if ([301, 302, 307, 308].includes(resp.status)) {
				const loc = resp.headers.get('location');
				if (!loc) return resp;
				const next = new URL(loc, target);
				// 重定向只允许同主机（或同为已校验地址），防 SSRF 跳转
				if (next.hostname !== new URL(target).hostname) {
					throw new BizError('WebDAV 重定向到其他主机，已拦截', 502);
				}
				validateWebdavUrl(next.origin, conn.allowPrivate);
				target = next.toString();
				continue;
			}
			return resp;
		}
		throw new BizError('WebDAV 重定向次数过多', 502);
	},

	async ensureDirs(c, conn, dirPath) {
		const segs = String(dirPath || '').split('/').filter(Boolean);
		let cur = '';
		for (const seg of segs) {
			cur = cur ? `${cur}/${seg}` : seg;
			const resp = await this.request(c, conn, 'MKCOL', cur);
			// 201 已建；405/409/301 多为已存在，再 PROPFIND 确认
			if ([200, 201].includes(resp.status)) continue;
			const check = await this.request(c, conn, 'PROPFIND', cur, { depth: '0' });
			if ([200, 207].includes(check.status)) continue;
			throw new BizError(`WebDAV 建目录失败 ${cur}：HTTP ${resp.status}`, 502);
		}
	},

	async put(c, conn, path, content, contentType) {
		const dir = path.split('/').slice(0, -1).join('/');
		if (dir) await this.ensureDirs(c, conn, dir);
		const resp = await this.request(c, conn, 'PUT', path,
			{ body: content, contentType: contentType || 'application/octet-stream' });
		if (![200, 201, 204].includes(resp.status)) {
			throw new BizError(`WebDAV 写入失败：HTTP ${resp.status}`, 502);
		}
	},

	// 返回 Response（流式透传）或 null（404）
	async get(c, conn, path) {
		const resp = await this.request(c, conn, 'GET', path);
		if (resp.status === 404) return null;
		if (!resp.ok) throw new BizError(`WebDAV 读取失败：HTTP ${resp.status}`, 502);
		return resp;
	},

	async remove(c, conn, path) {
		const resp = await this.request(c, conn, 'DELETE', path);
		if (![200, 202, 204, 404].includes(resp.status)) {
			throw new BizError(`WebDAV 删除失败：HTTP ${resp.status}`, 502);
		}
	},

	// ---------- 附件级接口 ----------
	// 路径组织：<root>/<域名>/<yyyy>/<mm>/<dd>/<emailId>/<hash8>-<文件名>
	attPath(conn, { domain, emailId, key, filename }) {
		const now = new Date();
		const yyyy = now.getUTCFullYear();
		const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
		const dd = String(now.getUTCDate()).padStart(2, '0');
		const hash = String(key || '').split('/').pop().split('.')[0].slice(0, 16) || 'att';
		const safeName = String(filename || 'attachment')
			.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120) || 'attachment';
		const safeDomain = String(domain || 'unknown').replace(/[^a-zA-Z0-9.-]/g, '_') || 'unknown';
		return `${conn.root}/${safeDomain}/${yyyy}/${mm}/${dd}/${emailId || 0}/${hash}-${safeName}`;
	},

	async putAtt(c, meta, content, contentType) {
		const conn = await this.conn(c);
		const path = this.attPath(conn, meta);
		await this.put(c, conn, path, content, contentType);
		return path;
	},

	async getAtt(c, path) {
		const conn = await this.conn(c);
		return this.get(c, conn, path);
	},

	async deleteAtt(c, path) {
		const conn = await this.conn(c);
		await this.remove(c, conn, path);
	},
};

export default webdavService;
