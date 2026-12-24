// 安全修复第2批模拟测试（纯逻辑 + mock，不连生产）。
// 打包运行方式同 providers-check.mjs 头部注释（vite build --ssr 后 node 运行）。
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import cryptoUtils from '../src/utils/crypto-utils.js';
import { signedProxyPath, verifyProxySign, signedOssPath, verifyOssSign } from '../src/utils/signing.js';
import { peekLimit, recordHit, assertUnderLimit, assertCooldown, memHit } from '../src/utils/rate-limit.js';
import { assertNoPlusMainAccount } from '../src/service/temp-mail-guard.js';
import proxyService from '../src/service/proxy-service.js';
import attService from '../src/service/att-service.js';
import app from '../src/hono/hono.js';

const c = { env: { jwt_secret: 'test-secret-0123456789abcdef-XYZ-!@#%long', domain: ['example.com'] } };

// A6 PBKDF2 新哈希 + 旧 SHA-256 双验
const { salt, hash } = await cryptoUtils.hashPassword('correct horse');
assert.ok(hash.startsWith('pbkdf2$100000$'));
assert.equal(await cryptoUtils.verifyPassword('correct horse', salt, hash), true);
assert.equal(await cryptoUtils.verifyPassword('wrong', salt, hash), false);
assert.equal(cryptoUtils.isLegacyHash(hash), false);
const legacySalt = cryptoUtils.generateSalt();
const legacyHash = await cryptoUtils.genHashPassword('old-pass', legacySalt);
assert.equal(cryptoUtils.isLegacyHash(legacyHash), true);
assert.equal(await cryptoUtils.verifyPassword('old-pass', legacySalt, legacyHash), true);
assert.equal(await cryptoUtils.verifyPassword('nope', legacySalt, legacyHash), false);
assert.equal(await cryptoUtils.dummyVerify('x'), false);
console.log('ok A6 pbkdf2 dual-verify');

// A9/B6 签名：正常/篡改/过期/跨用途
const proxyPath = await signedProxyPath(c, 42, 'https://cdn.example.com/a.png?x=1&y=2');
const pu = new URL(proxyPath, 'https://mail.example.com');
assert.equal(await verifyProxySign(c, '42', pu.searchParams.get('url'), pu.searchParams.get('exp'), pu.searchParams.get('sig')), true);
assert.equal(await verifyProxySign(c, '43', pu.searchParams.get('url'), pu.searchParams.get('exp'), pu.searchParams.get('sig')), false);
assert.equal(await verifyProxySign(c, '42', 'https://evil.example.com/a.png', pu.searchParams.get('exp'), pu.searchParams.get('sig')), false);
assert.equal(await verifyProxySign(c, '42', pu.searchParams.get('url'), '1', pu.searchParams.get('sig')), false);
const ossPath = await signedOssPath(c, 'attachments/abc123.png');
const ou = new URL(ossPath, 'https://mail.example.com');
assert.equal(await verifyOssSign(c, 'attachments/abc123.png', ou.searchParams.get('exp'), ou.searchParams.get('sig')), true);
assert.equal(await verifyOssSign(c, 'attachments/other.png', ou.searchParams.get('exp'), ou.searchParams.get('sig')), false);
assert.equal(await verifyOssSign(c, 'attachments/abc123.png', ou.searchParams.get('exp'), pu.searchParams.get('sig')), false);
console.log('ok A9/B6 signing');

// A6/A7 KV 限速（mock KV）
const kvStore = new Map();
const ck = { env: { kv: {
	get: async (k, opt) => {
		const v = kvStore.get(k);
		if (v === undefined) return null;
		return opt?.type === 'json' ? JSON.parse(v) : v;
	},
	put: async (k, v) => { kvStore.set(k, v); },
	delete: async (k) => { kvStore.delete(k); },
} } };
await assertUnderLimit(ck, 'rl:test', 3);
await recordHit(ck, 'rl:test', 900);
await recordHit(ck, 'rl:test', 900);
await recordHit(ck, 'rl:test', 900);
assert.equal((await peekLimit(ck, 'rl:test')).count, 3);
await assert.rejects(assertUnderLimit(ck, 'rl:test', 3), /频繁/);
await assertCooldown(ck, 'rl:cool', 60);
await assert.rejects(assertCooldown(ck, 'rl:cool', 60), /频繁/);
assert.equal(memHit('t:1', 2, 60000), true);
assert.equal(memHit('t:1', 2, 60000), true);
assert.equal(memHit('t:1', 2, 60000), false);
console.log('ok rate-limit');

// B4 plus 主账号
assert.throws(() => assertNoPlusMainAccount('a+tag@example.com'));
assertNoPlusMainAccount('a@example.com');
console.log('ok B4 plus');

// A9/B6 正文签名：外链图→签名 proxy，内嵌附件→签名 oss，data/cid 不动
const html = '<p><img src="https://cdn.example.com/x.png">'
	+ '<img src="{{domain}}attachments/deadbeef.png">'
	+ '<img src="/attachments/cafe.jpg">'
	+ '<img src="data:image/png;base64,iVBORw0KGgo=">'
	+ '<img src="cid:abc123"></p>';
// signMailContent 读 settingService.query → mock KV setting 缓存走不通时改测 signedUrlFor
const signedRemote = await proxyService.signedUrlFor(c, 'https://cdn.example.com/x.png', 7, '');
assert.ok(signedRemote.startsWith('/proxy?') && signedRemote.includes('sig='));
const signedAtt = await proxyService.signedUrlFor(c, '{{domain}}attachments/deadbeef.png', 7, '');
assert.ok(signedAtt.startsWith('/oss/attachments/deadbeef.png?exp='));
const signedAtt2 = await proxyService.signedUrlFor(c, 'https://r2.example.com/attachments/cafe.jpg', 7, 'r2.example.com');
assert.ok(signedAtt2.startsWith('/oss/attachments/cafe.jpg?exp='));
assert.equal(await proxyService.signedUrlFor(c, 'data:image/png;base64,x', 7, ''), null);
assert.equal(await proxyService.signedUrlFor(c, 'cid:abc', 7, ''), null);
assert.equal(proxyService.attKeyOf('/oss/attachments/a.png?exp=1&sig=x', ''), 'attachments/a.png');
assert.equal(proxyService.attKeyOf('https://cdn.example.com/a.png', ''), null);
console.log('ok A9/B6 content signing classification');

// B6 内嵌复用 key 提取去签名
assert.equal(attService.fromAttSrc('/oss/attachments/abc.png?exp=123&sig=xyz'), 'attachments/abc.png');
assert.equal(attService.fromAttSrc('{{domain}}attachments/abc.png'), 'attachments/abc.png');
assert.equal(attService.fromAttSrc('https://x.example.com/attachments/../secret'), null);
console.log('ok B6 fromAttSrc');

// A7 body 分级上限：默认 2MB 超限 413，小请求放行到 404
const big = await app.fetch(new Request('https://mail.example.com/login', {
	method: 'POST', headers: { 'content-type': 'application/json' },
	body: JSON.stringify({ x: 'a'.repeat(2 * 1024 * 1024 + 10) })
}), {});
assert.equal(big.status, 413);
const small = await app.fetch(new Request('https://mail.example.com/nope', {
	method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
}), {});
assert.equal(small.status, 404);
console.log('ok A7 body-limit');

// 批外：public addUser 参数化（源码断言无 UA 字段字符串拼接）
const pubSrc = readFileSync(new URL('../src/service/public-service.js', import.meta.url), 'utf8');
assert.ok(pubSrc.includes('VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'));
assert.ok(!pubSrc.includes("'${os}'") && !pubSrc.includes("'${browser}'") && !pubSrc.includes("'${email}'"));
console.log('ok public addUser parameterized');

// B5 临时邮箱 renew 原子 SQL（node:sqlite 实测上限/叠加语义）
const { DatabaseSync } = await import('node:sqlite');
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE temp_mailbox (temp_id INTEGER PRIMARY KEY, user_id INTEGER, status TEXT, expire_at INTEGER, reserve_until INTEGER DEFAULT 0)`);
const now = Date.now();
db.prepare('INSERT INTO temp_mailbox VALUES (1, 9, ?, ?, 0)').run('active', now + 1000);
db.prepare('INSERT INTO temp_mailbox VALUES (2, 9, ?, ?, 0)').run('expired', now - 1000);
db.prepare('INSERT INTO temp_mailbox VALUES (3, 9, ?, ?, 0)').run('active', now + 1000);
const renewSql = `UPDATE temp_mailbox
	SET status='active', reserve_until=0,
	    expire_at = (CASE WHEN status='active' AND expire_at > ? THEN expire_at ELSE ? END) + ?
	WHERE temp_id=? AND user_id=?
	  AND ((status='active' AND expire_at > ?)
	    OR (SELECT COUNT(*) FROM temp_mailbox
	        WHERE user_id=? AND status='active' AND expire_at>? AND temp_id<>?) < ?)`;
const ttl = 7 * 86400e3;
// 有效期内续期：原到期叠加（上限已满也允许）
let r = db.prepare(renewSql).run(now, now, ttl, 1, 9, now, 9, now, 1, 2);
assert.equal(r.changes, 1);
assert.equal(db.prepare('SELECT expire_at FROM temp_mailbox WHERE temp_id=1').get().expire_at, now + 1000 + ttl);
// 已过期续期但名额已满（2 个有效）：拒绝
r = db.prepare(renewSql).run(now, now, ttl, 2, 9, now, 9, now, 2, 2);
assert.equal(r.changes, 0);
// 名额放宽到 3：已过期续期从现在起算
r = db.prepare(renewSql).run(now, now, ttl, 2, 9, now, 9, now, 2, 3);
assert.equal(r.changes, 1);
assert.equal(db.prepare('SELECT expire_at FROM temp_mailbox WHERE temp_id=2').get().expire_at, now + ttl);
console.log('ok B5 temp renew atomic');

console.log('ALL security-check2 passed');
