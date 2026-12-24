// WebDAV 附件存储模拟测试（mock fetch + 内存 D1 桩，不连真实服务器）。
// 打包运行方式同 providers-check.mjs（vite build --ssr）。
import assert from 'node:assert';
import webdavService, { validateWebdavUrl } from '../src/service/webdav-service.js';

// 内存 fork_setting
const store = new Map();
const db = {
	prepare(sql) {
		return {
			bind(...args) { this.args = args; return this; },
			async run() {
				if (sql.startsWith('INSERT INTO fork_setting')) store.set(this.args[0], this.args[1]);
				return {};
			},
			async all() {
				return { results: [...store.entries()].map(([key, value]) => ({ key, value })) };
			},
			async first() { return null; },
		};
	},
};
const cache = {};
const c = {
	env: { jwt_secret: 'test-secret-0123456789abcdef-XYZ-!@#%long', db },
	get: k => cache[k],
	set: (k, v) => { cache[k] = v; },
};

// SSRF 校验
assert.throws(() => validateWebdavUrl('http://127.0.0.1:5005/dav', false));
assert.throws(() => validateWebdavUrl('http://192.168.1.10/dav', false));
assert.throws(() => validateWebdavUrl('http://169.254.169.254/latest', false));
assert.throws(() => validateWebdavUrl('http://nas.local/dav', false));
assert.throws(() => validateWebdavUrl('ftp://dav.example.com', false));
assert.equal(validateWebdavUrl('http://192.168.1.10:5005/dav/', true), 'http://192.168.1.10:5005/dav');
assert.equal(validateWebdavUrl('https://dav.jianguoyun.com/dav/', false), 'https://dav.jianguoyun.com/dav');

// mock WebDAV 服务器
const files = new Map();
const dirs = new Set(['']);
let lastAuth = '';
globalThis.fetch = async (url, opts = {}) => {
	const path = decodeURIComponent(new URL(url).pathname).replace(/^\/dav\/?/, '');
	lastAuth = opts.headers?.Authorization || '';
	if (lastAuth !== 'Basic ' + btoa('user:app-pass')) return new Response('', { status: 401 });
	switch (opts.method) {
		case 'PROPFIND':
			return new Response('<multistatus/>', { status: dirs.has(path) || files.has(path) ? 207 : 404 });
		case 'MKCOL':
			if (dirs.has(path)) return new Response('', { status: 405 });
			dirs.add(path);
			return new Response('', { status: 201 });
		case 'PUT':
			files.set(path, new Uint8Array(opts.body));
			return new Response('', { status: 201 });
		case 'GET':
			return files.has(path)
				? new Response(files.get(path), { status: 200 })
				: new Response('', { status: 404 });
		case 'DELETE':
			files.delete(path);
			return new Response(null, { status: 204 });
		default:
			return new Response('', { status: 405 });
	}
};

// 保存配置：密码加密入库、视图只回掩码
const view = await webdavService.save(c, {
	enabled: 1, backend: 'webdav', url: 'https://dav.example.com/dav',
	username: 'user', password: 'app-pass', root: 'mail-atts', allowPrivate: 0,
});
assert.equal(view.backend, 'webdav');
assert.ok(view.passwordMask.includes('******'));
assert.ok(!JSON.stringify(view).includes('app-pass'));
assert.ok(!store.get('webdav_password_enc').includes('app-pass'));
assert.equal(await webdavService.active(c), true);

// 测试连接全流程
const test = await webdavService.test(c, {});
assert.equal(test.ok, true, JSON.stringify(test.steps));

// 附件写入路径组织 + 读取 + 删除
const path = await webdavService.putAtt(c,
	{ domain: 'ciceng.org', emailId: 42, key: 'attachments/abcdef1234567890.pdf', filename: '发票 1.pdf' },
	new TextEncoder().encode('hello'), 'application/pdf');
assert.match(path, /^mail-atts\/ciceng\.org\/\d{4}\/\d{2}\/\d{2}\/42\/abcdef1234567890-发票 1\.pdf$/);
const resp = await webdavService.getAtt(c, path);
assert.equal(await resp.text(), 'hello');
await webdavService.deleteAtt(c, path);
assert.equal(await webdavService.getAtt(c, path), null);

// 密码留空保存不覆盖
await webdavService.save(c, { enabled: 1, backend: 'webdav', url: 'https://dav.example.com/dav',
	username: 'user', password: '', root: 'mail-atts', allowPrivate: 0 });
assert.equal((await webdavService.test(c, {})).ok, true);

// 内网地址未开开关保存被拒
await assert.rejects(() => webdavService.save(c, { enabled: 1, backend: 'webdav',
	url: 'http://192.168.1.10:5005/dav', username: 'user', password: '', root: 'x', allowPrivate: 0 }));

console.log('webdav-check: all passed');
