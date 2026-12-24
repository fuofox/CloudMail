// 批次 C 模拟测试（假 Key + mock fetch，不发真实邮件）。源码为无扩展名导入
// （bundler 风格），需先打包再跑：
//   printf "export default {build:{target:'esnext',rollupOptions:{external:[/^cloudflare:/]}}}" > /tmp/vite.providers.config.mjs
//   ./node_modules/.bin/vite build --config /tmp/vite.providers.config.mjs \
//     --ssr test/providers-check.mjs --outDir test-dist --emptyOutDir
//   node test-dist/providers-check.mjs && rm -rf test-dist
// 覆盖：Key 加密/掩码、候选顺序、Plunk/AhaSend/Resend 适配器表单与部分失败、
// 聚合失败降级与日志、三渠道 webhook 验签与事件解析。
import assert from 'node:assert';
import { encryptSecret, decryptSecret, maskSecret } from '../src/utils/secret-crypto.js';
import providerService from '../src/service/provider-service.js';
import aggWebhookService from '../src/service/agg-webhook-service.js';
import plunkAdapter from '../src/providers/plunk-adapter.js';
import ahasendAdapter from '../src/providers/ahasend-adapter.js';
import resendAdapter from '../src/providers/resend-adapter.js';

const c = { env: { jwt_secret: 'test-secret-0123456789abcdef-XYZ-!@#%long', domain: ['example.com'] } };
const sendParams = {
	name: 'Tester', accountEmail: 'admin@example.com',
	receiveEmail: ['a@x.com', 'b@x.com'], ccEmail: [], bccEmail: [],
	subject: 'Hi', text: 'hello <b>', html: '<p>hello</p>',
	attachments: [{ filename: 'f.txt', contentType: 'text/plain', content: 'aGk=' }],
	sendType: 'send', messageId: null
};
const toBase64 = async att => att.content;

// 加密往返 + 掩码不含明文
const enc = await encryptSecret(c, 'sk_test_1234567890', 'provider-api-key');
assert.ok(enc.startsWith('v2:') && !enc.includes('sk_test'));
assert.equal(await decryptSecret(c, enc, 'provider-api-key'), 'sk_test_1234567890');
assert.equal(maskSecret('sk_test_1234567890'), 'sk_test_1234******');
console.log('ok crypto');

// 候选顺序：按 order、只含启用且已配置（AhaSend 还需 accountId）
const providers = {
	version: 1,
	domains: { 'example.com': {
		order: ['plunk', 'ahasend', 'resend'],
		channels: {
			resend: { enabled: 1, apiKeyEnc: enc },
			plunk: { enabled: 1, apiKeyEnc: enc },
			ahasend: { enabled: 1, apiKeyEnc: enc, accountId: 'acc-1' }
		}
	} },
	webhooks: {}
};
assert.deepEqual(
	providerService.candidateChannels(providers, 'example.com').map(x => x.key),
	['plunk', 'ahasend', 'resend']
);
console.log('ok candidates');

// Plunk：cc 不支持直接抛 unsupported；正常表单含附件、from 对象
await assert.rejects(
	plunkAdapter.send({ apiKey: 'k', sendParams: { ...sendParams, ccEmail: ['c@x.com'] }, toBase64 }),
	e => e.kind === 'unsupported'
);
let captured;
globalThis.fetch = async (url, opts) => {
	captured = { url, body: JSON.parse(opts.body), headers: opts.headers };
	return new Response(JSON.stringify({
		success: true,
		data: { emails: [
			{ contact: { email: 'a@x.com' }, email: 'plunk-1', status: 'queued' },
			{ contact: { email: 'b@x.com' }, email: 'plunk-2', status: 'throttled' }
		] }
	}), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
const plunkResult = await plunkAdapter.send({ apiKey: 'sk_plunk_x', sendParams, toBase64 });
assert.equal(captured.url, 'https://next-api.useplunk.com/v1/send');
assert.deepEqual(captured.body.from, { name: 'Tester', email: 'admin@example.com' });
assert.equal(captured.body.attachments[0].filename, 'f.txt');
assert.equal(plunkResult.items.length, 1);
assert.ok(plunkResult.partialError.includes('b@x.com'));
console.log('ok plunk adapter');

// AhaSend：无 cc 走 messages、附件字段映射；有 cc 走 conversation
globalThis.fetch = async (url, opts) => {
	captured = { url, body: JSON.parse(opts.body) };
	return new Response(JSON.stringify({ data: [
		{ id: 'aha-1', recipient: { email: 'a@x.com' }, status: 'queued' },
		{ id: null, recipient: { email: 'b@x.com' }, status: 'error' }
	] }), { status: 202, headers: { 'Content-Type': 'application/json' } });
};
const ahaResult = await ahasendAdapter.send({ apiKey: 'k', accountId: 'acc-1', sendParams, toBase64 });
assert.ok(captured.url.endsWith('/v2/accounts/acc-1/messages'));
assert.equal(captured.body.attachments[0].file_name, 'f.txt');
assert.equal(captured.body.attachments[0].base64, true);
assert.equal(ahaResult.items[0].id, 'aha-1');
assert.ok(ahaResult.partialError);
globalThis.fetch = async (url, opts) => {
	captured = { url, body: JSON.parse(opts.body) };
	return new Response(JSON.stringify({ data: [{ id: 'aha-c1', status: 'queued' }] }), { status: 202 });
};
await ahasendAdapter.send({
	apiKey: 'k', accountId: 'acc-1',
	sendParams: { ...sendParams, ccEmail: ['c@x.com'] }, toBase64
});
assert.ok(captured.url.endsWith('/messages/conversation'));
assert.deepEqual(captured.body.cc, [{ email: 'c@x.com' }]);
console.log('ok ahasend adapter');

// Resend 适配器（mock SDK 底层 fetch）
globalThis.fetch = async (url, opts) => {
	captured = { url: String(url), body: JSON.parse(opts.body) };
	return new Response(JSON.stringify({ id: 'resend-1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
const resendResult = await resendAdapter.send({ apiKey: 're_x', sendParams, toBase64 });
assert.equal(captured.body.from, 'Tester <admin@example.com>');
assert.equal(resendResult.items[0].id, 'resend-1');
console.log('ok resend adapter');

// 聚合降级：Plunk 401 -> AhaSend 成功；日志记录 failed + success
const logs = [];
const fakeDb = {
	prepare(sql) {
		return {
			bind(...args) {
				if (sql.includes('INSERT INTO provider_send_log')) logs.push(args);
				return this;
			},
			async all() { return { results: [] }; },
			async run() { return {}; }
		};
	}
};
const aggC = { env: { jwt_secret: 'test-secret-0123456789abcdef-XYZ-!@#%long', domain: ['example.com'], db: fakeDb } };
globalThis.fetch = async (url) => {
	if (String(url).includes('useplunk')) {
		return new Response(JSON.stringify({ message: 'invalid api key' }), { status: 401 });
	}
	return new Response(JSON.stringify({ data: [
		{ id: 'aha-9', recipient: { email: 'a@x.com' }, status: 'queued' },
		{ id: 'aha-10', recipient: { email: 'b@x.com' }, status: 'queued' }
	] }), { status: 202 });
};
const saved = [];
const deliveries = [];
for await (const d of providerService.sendAggregated(aggC, {
	domain: 'example.com', providers, separate: false, sendParams,
	saveParams: { ccEmail: [], bccEmail: [] },
	save: async params => { saved.push(params); return { emailId: saved.length, ...params }; },
	toBase64
})) deliveries.push(d);
assert.equal(deliveries[0].emails.length, 2);
assert.ok(saved.every(s => s.provider === 'ahasend'));
assert.deepEqual(logs.map(l => [l[1], l[3]]), [['plunk', 'failed'], ['ahasend', 'success']]);
console.log('ok aggregation fallback + logs');

// Webhook 验签：AhaSend HMAC（完整 secret 作密钥）、Resend Svix、Plunk secret 头
const secrets = { ahasend: 'aha-whsec-testsecret', resend: 'whsec_' + Buffer.from('resend-key-material').toString('base64'), plunk: 'plunk-shared-secret' };
providerService.getWebhookSecret = async (ctx, provider) => secrets[provider] ? { secret: secrets[provider] } : { unconfigured: true };
async function sign(keyBytes, id, ts, body) {
	const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${body}`));
	return 'v1,' + Buffer.from(sig).toString('base64');
}
const ts = String(Math.floor(Date.now() / 1000));
const ahaBody = JSON.stringify({ type: 'message.delivered', data: { id: 'aha-9' } });
const ahaSig = await sign(new TextEncoder().encode(secrets.ahasend), 'msg_1', ts, ahaBody);
assert.ok((await aggWebhookService.verify(c, 'ahasend',
	{ id: 'msg_1', timestamp: ts, signature: ahaSig }, ahaBody)).ok);
assert.ok(!(await aggWebhookService.verify(c, 'ahasend',
	{ id: 'msg_1', timestamp: ts, signature: ahaSig }, ahaBody + 'x')).ok);
const resendBody = JSON.stringify({ type: 'email.bounced', data: { email_id: 'resend-1', bounce: {} } });
const resendSig = await sign(Buffer.from('resend-key-material'), 'msg_2', ts, resendBody);
assert.ok((await aggWebhookService.verify(c, 'resend',
	{ id: 'msg_2', timestamp: ts, signature: resendSig }, resendBody)).ok);
assert.ok((await aggWebhookService.verify(c, 'plunk',
	{ authorization: 'Bearer plunk-shared-secret' }, '{}')).ok);
assert.ok(!(await aggWebhookService.verify(c, 'plunk', { authorization: 'Bearer wrong' }, '{}')).ok);
assert.equal(aggWebhookService.parseEvent('ahasend', JSON.parse(ahaBody)).status, 2);
assert.equal(aggWebhookService.parseEvent('plunk',
	{ event: { emailId: 'p1', bounceType: 'Transient' } }).status, 5);
// D3 fail-closed：未配置 secret / 解密失败一律拒绝（含 Resend）
providerService.getWebhookSecret = async () => ({ unconfigured: true });
assert.ok(!(await aggWebhookService.verify(c, 'resend',
	{ id: 'msg_2', timestamp: ts, signature: resendSig }, resendBody)).ok);
providerService.getWebhookSecret = async () => ({ decryptFailed: true });
assert.ok(!(await aggWebhookService.verify(c, 'resend',
	{ id: 'msg_2', timestamp: ts, signature: resendSig }, resendBody)).ok);
console.log('ok webhook verify + parse');

console.log('ALL PROVIDER CHECKS PASSED');
