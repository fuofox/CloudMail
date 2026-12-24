// 安全修复第1批模拟测试（纯逻辑 + mock，不连生产）。
// 打包运行方式同 providers-check.mjs 头部注释。
import assert from 'node:assert';
import { normalizeOssKey } from '../src/utils/oss-key.js';
import emailHtmlTemplate, { sanitizeBodyStyle } from '../src/template/email-html.js';
import { normalizeCleanDays } from '../src/utils/clean-query.js';
import { isMaskedValue, SECRET_FIELDS } from '../src/service/setting-service.js';
import jwtUtils from '../src/utils/jwt-utils.js';
import { assertTempAddressFree, assertNotEnvAdminEmail } from '../src/service/temp-mail-guard.js';
import { revokeUserCredentials, purgeUserSubsystems } from '../src/service/user-revoke.js';
import { actorOf, assertNotEnvAdminTarget } from '../src/service/perm-service.js';
import aggWebhookService from '../src/service/agg-webhook-service.js';

// A1 oss key 白名单
assert.equal(normalizeOssKey('attachments/abc.png'), 'attachments/abc.png');
assert.equal(normalizeOssKey('static/background/x.jpg'), 'static/background/x.jpg');
assert.equal(normalizeOssKey('avatar/1/abc.png'), 'avatar/1/abc.png');
for (const bad of ['setting:', 'auth-uid:1', 'public_key:', 'setting%3A', '../setting:',
	'attachments/../setting:', 'attachments/x:y', 'mcp_rl:1:2', '', 'foo/bar']) {
	assert.equal(normalizeOssKey(bad), null, bad);
}
console.log('ok A1 oss-key');

// A3 注入清洗
const payload = '<html><body style="color:red}</style><img src=x onerror=alert(1)><style>">'
	+ '<p onclick=alert(2)>hi</p><iframe srcdoc=x></iframe><form action=https://evil.example></form>'
	+ '<meta http-equiv=refresh content=0><base href=https://evil.example/><object data=x></object>'
	+ '<embed src=x><style>@import url(https://evil.example/x.css)</style>'
	+ '<a href="data:text/html;base64,PHNjcmlwdD5">x</a><a href="javascript:alert(3)">y</a>'
	+ '<img src="data:image/png;base64,iVBORw0KGgo="></body></html>';
const out = emailHtmlTemplate(payload, 'nonce123');
for (const bad of ['onerror', 'onclick', '<iframe', '<form', 'http-equiv', '<base',
	'<object', '<embed', '@import', 'data:text/html', 'javascript:']) {
	assert.ok(!out.includes(bad), bad);
}
assert.ok(out.includes('data:image/png'));
assert.ok(out.includes('<script nonce="nonce123">'));
assert.equal(sanitizeBodyStyle('color: red; width: expression(x); background: url(javascript:x)'), 'color: red');
console.log('ok A3 email-html');

// C3 清理下限
assert.equal(normalizeCleanDays(1, 30), 7);
assert.equal(normalizeCleanDays(30, 30), 30);
assert.equal(normalizeCleanDays(0, 30), 30);
console.log('ok C3 clean-days');

// D2 掩码识别
assert.ok(isMaskedValue('******'));
assert.ok(isMaskedValue('******abcd'));
assert.ok(isMaskedValue('abc123******'));
assert.ok(!isMaskedValue('real-secret-value'));
assert.ok(SECRET_FIELDS.includes('tgBotToken') && SECRET_FIELDS.includes('imapHbKey'));
console.log('ok D2 mask');

// A2 绑定票据签名/过期/scope
const cJwt = { env: { jwt_secret: 'test-secret-0123456789abcdef-XYZ-!@#%long' } };
const ticket = await jwtUtils.generateToken(cJwt, { scope: 'oauth-bind', sub: '123', platform: 'google' }, 600);
const verified = await jwtUtils.verifyToken(cJwt, ticket);
assert.equal(verified.sub, '123');
assert.equal(await jwtUtils.verifyToken(cJwt, ticket + 'x'), null);
const expired = await jwtUtils.generateToken(cJwt, { scope: 'oauth-bind', sub: '123' }, -10);
assert.equal(await jwtUtils.verifyToken(cJwt, expired), null);
console.log('ok A2 ticket');

// D4 tg-view token scope/exp
const view = await jwtUtils.generateToken(cJwt, { scope: 'tg-view', emailId: 1, userId: 2, aud: 'user' }, 7200);
const viewPayload = await jwtUtils.verifyToken(cJwt, view);
assert.equal(viewPayload.scope, 'tg-view');
assert.ok(viewPayload.exp > Math.floor(Date.now() / 1000));
console.log('ok D4 view-token');

// B1 临时邮箱占用 + C2 env.admin
const mkDb = row => ({ env: { admin: 'admin@example.com', db: { prepare: () => ({ bind: () => ({ first: async () => row }) }) } } });
await assert.rejects(assertTempAddressFree(mkDb({ status: 'active', expire_at: Date.now() + 1e6, reserve_until: 0 }), 'tmp@example.com'));
await assert.rejects(assertTempAddressFree(mkDb({ status: 'disabled', expire_at: 0, reserve_until: Date.now() + 1e6 }), 'tmp@example.com'));
await assertTempAddressFree(mkDb({ status: 'expired', expire_at: 0, reserve_until: 1 }), 'tmp@example.com');
await assertTempAddressFree(mkDb(null), 'free@example.com');
assert.throws(() => assertNotEnvAdminEmail(mkDb(null), 'Admin@Example.com'));
console.log('ok B1 temp-guard');

// B2 吊销/级联 SQL 覆盖
const sqls = [];
const kvDeleted = [];
const cRevoke = { env: {
	db: { prepare: sql => ({ bind: () => ({ run: async () => { sqls.push(sql); } }) }) },
	kv: { get: async () => null, put: async () => {}, delete: async k => kvDeleted.push(k) }
} };
await revokeUserCredentials(cRevoke, [5]);
assert.ok(sqls.some(s => s.includes('mcp_api_key')));
assert.ok(sqls.some(s => s.includes('notify_bind')));
assert.ok(sqls.some(s => s.includes('imap_password')));
assert.deepEqual(kvDeleted, ['auth-uid:5']);
sqls.length = 0;
await purgeUserSubsystems(cRevoke, [5]);
for (const t of ['mcp_api_key', 'notify_bind', 'imap_password', 'temp_mailbox', 'contact', 'mail_rule']) {
	assert.ok(sqls.some(s => s.includes(t)), t);
}
console.log('ok B2 revoke/purge');

// C2 actor
const cActor = { env: { admin: 'admin@example.com' }, get: () => ({ userId: 2, email: 'mod@example.com' }) };
assert.equal(actorOf(cActor).isEnvAdmin, false);
assert.throws(() => assertNotEnvAdminTarget(cActor, 'admin@example.com'));
assertNotEnvAdminTarget(cActor, 'user@example.com');
console.log('ok C2 actor');

// D3 webhook 事件解析 + 防重放
assert.equal(aggWebhookService.parseEvent('resend', { type: 'email.delivered', data: { email_id: 'e1' } }).status, 2);
const kvStore = new Map();
const cWh = { env: { kv: {
	get: async k => kvStore.get(k) || null,
	put: async (k, v) => kvStore.set(k, v)
} } };
assert.equal(await aggWebhookService.seenEvent(cWh, 'resend', 'evt1'), false);
assert.equal(await aggWebhookService.seenEvent(cWh, 'resend', 'evt1'), true);
console.log('ok D3 webhook-replay');

console.log('ALL SECURITY CHECKS PASSED');
