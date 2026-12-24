// Offline regression tests execute the source methods with narrow dependency
// mocks. They do not use live mailboxes, network services or real credentials.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { prepareProduction } from '../scripts/prepare-production.mjs';

const read = path => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
function load(path, bindings, suffix = '') {
  const context = vm.createContext({ URL, Request, Response, Headers, AbortSignal, TransformStream,
    TextEncoder, Date, console, ...bindings });
  vm.runInContext(read(path).replace(/^import .*;?\r?\n/gm, '')
    .replace(/export default (\w+);?/, 'globalThis.subject = $1;')
    .replace(/export (?=(class|function|async function)\b)/g, '') + suffix, context);
  return context;
}

test('proxy replaces all upstream error documents and headers with an empty local error', async () => {
  for (const status of [400, 404, 429, 500, 503]) {
    let cancelled = false;
    const body = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('<html>untrusted</html>')); },
      cancel() { cancelled = true; } });
    const { subject } = load('src/service/proxy-service.js', { fetch: async () => new Response(body, {
      status, headers: { 'Content-Type': 'text/html', 'Set-Cookie': 'unexpected=1' }
    }) });
    const response = await subject.fetchValidatedImage(new URL('https://images.example/photo.png'));
    assert.equal(response.status, 502);
    assert.equal(await response.text(), '');
    assert.equal(cancelled, true);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.match(response.headers.get('content-security-policy'), /sandbox/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  }
});

test('proxy still accepts images and follows validated redirects', async () => {
  const urls = [];
  const { subject } = load('src/service/proxy-service.js', { fetch: async url => {
    urls.push(url);
    return urls.length === 1
      ? new Response(null, { status: 302, headers: { Location: '/final.png' } })
      : new Response('image-bytes', { headers: { 'Content-Type': 'image/png' } });
  } });
  const response = await subject.fetchValidatedImage(new URL('https://images.example/start.png'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal(await response.text(), 'image-bytes');
  assert.equal(urls[1], 'https://images.example/final.png');
});

test('MCP never treats unaligned SPF/DKIM as authenticated', () => {
  const source = read('src/service/mcp-service.js').match(/export function authOf\(row\) \{[\s\S]*?\n\}/)[0];
  const c = vm.createContext({});
  vm.runInContext(source.replace('export ', '') + '\nglobalThis.check=authOf;', c);
  for (const authDmarc of ['fail', 'none', 'unknown', undefined]) {
    assert.equal(c.check({ authSpf: 'pass', authDkim: 'pass', authDmarc }).authenticated, false);
  }
  assert.equal(c.check({ authDmarc: 'pass' }).authenticated, true);
});

test('application-password reset and status updates atomically advance the credential version', async () => {
  const patches = [];
  const c = load('src/service/imap-password-service.js', {
    crypto: globalThis.crypto, btoa, atob,
    sql: (strings, column) => {
      assert.equal(column, 'credential_version');
      assert.equal(strings.join('?').trim(), '? + 1');
      return 'atomic-increment';
    }, imapPassword: { credentialVersion: 'credential_version' },
    eq: () => true, orm: () => ({ update: () => ({ set: patch => {
      patches.push(patch); return { where: async () => {} };
    } }) })
  });
  c.subject.ownedRow = async () => ({ imapPasswordId: 5, expireTime: null });
  await c.subject.reset({}, 1, 5, {});
  await c.subject.reset({}, 1, 5, {});
  await c.subject.setStatus({}, 1, 5, 1);
  await c.subject.setStatus({}, 1, 5, 0);
  assert.equal(patches.length, 4);
  assert.ok(patches.every(p => p.credentialVersion === 'atomic-increment'));
  assert.notEqual(patches[0].hash, patches[1].hash);
  assert.match(read('src/init/init.js'), /ALTER TABLE imap_password ADD COLUMN credential_version INTEGER NOT NULL DEFAULT 1/);
  assert.match(read('src/api/imap-api.js'), /credentialVersion: verified.credentialVersion/);
});

test('actual IMAP middleware rejects missing/old credential versions, disabled and expired records', async () => {
  let tokenVersion = 2;
  let row = { status: 0, credential_version: 2, expire_time: null, deleted_at: null };
  let middleware;
  load('src/security/security.js', {
    app: { use: (_path, fn) => { middleware = fn; } },
    BizError: class extends Error { constructor(message, code) { super(message); this.code = code; } },
    t: x => x, settingService: { query: async () => ({}) },
    jwtUtils: { verifyToken: async () => ({ gen: 'test', scope: 'imap', userId: 1, accountId: 1,
      imapPasswordId: 5, credentialVersion: tokenVersion }) },
    constant: { AUTH_GEN: 'test', TOKEN_HEADER: 'Authorization' }
  });
  const context = { req: { path: '/email/detail', method: 'GET', header: () => 'test', query: () => undefined },
    set() {}, env: { db: { prepare: query => {
      assert.match(query, /credential_version/);
      return { bind: () => ({ first: async () => row }) };
    } } } };
  let passed = false;
  await middleware(context, async () => { passed = true; });
  assert.equal(passed, true);
  for (const value of [undefined, 1, '2', 0]) {
    tokenVersion = value;
    await assert.rejects(middleware(context, async () => assert.fail('authorized')), e => e.code === 401);
  }
  tokenVersion = 2;
  for (const patch of [{ status: 1 }, { deleted_at: '2020-01-01' }, { expire_time: '2000-01-01 00:00:00' }]) {
    row = { status: 0, credential_version: 2, ...patch };
    await assert.rejects(middleware(context, async () => assert.fail('authorized')), e => e.code === 401);
  }
});

test('hibernating WebSockets recheck revocation, expiry, all-mail permission and lookup errors', async () => {
  let tokens = ['A', 'B'], permissions = ['all-email:query'], unavailable = false;
  const env = { admin: 'admin@example.com', kv: { get: async () => {
    if (unavailable) throw new Error('lookup failed');
    return { tokens, user: { userId: 1, email: 'user@example.com' } };
  } } };
  const auth = load('src/websocket/auth.js', {
    KvConst: { AUTH_INFO: 'auth:' }, permService: { userPermKeys: async () => permissions }
  }, '\nglobalThis.active=isWsSessionActive;');
  const sockets = ['A', 'B'].map(sessionToken => ({
    data: { userId: 1, sessionToken, expiresAt: null, scope: 'inbox' }, sent: [], closed: [],
    deserializeAttachment() { return this.data; }, send(value) { this.sent.push(value); },
    close(code) { this.closed.push(code); }
  }));
  const hub = load('src/websocket/hub.js', {
    DurableObject: class { constructor(ctx) { this.ctx = ctx; } }, isWsSessionActive: auth.active
  }, '\nglobalThis.Hub=MailHub;');
  const instance = new hub.Hub({ getWebSockets: () => sockets }, env);
  await instance.notify({ type: 'new_message' });
  assert.equal(sockets[0].sent.length, 1);
  tokens = ['B'];
  await instance.notify({ type: 'new_message' });
  assert.equal(sockets[0].sent.length, 1);
  assert.equal(sockets[0].closed.at(-1), 4401);
  assert.equal(sockets[1].sent.length, 2);
  sockets[1].data.scope = 'all-email'; permissions = [];
  await instance.webSocketMessage(sockets[1], 'ping');
  assert.equal(sockets[1].sent.length, 2);
  permissions = ['all-email:query'];
  sockets[1].data.expiresAt = 1;
  assert.equal(await instance.authorize(sockets[1]), false);
  sockets[1].data.expiresAt = null; unavailable = true;
  await instance.notify({ type: 'new_message' });
  assert.equal(sockets[1].sent.length, 2);
  assert.equal(await auth.active(env, null), false);
});

test('production template/workflow cannot substitute secrets into ordinary vars', () => {
  for (const path of ['wrangler-action.toml', 'wrangler-dev.toml', 'wrangler-test.toml', 'wrangler.example.toml']) {
    assert.doesNotMatch(read(path), /^\s*(jwt_secret|password)\s*=/m);
  }
  const workflow = read('../.github/workflows/deploy-cloudflare.yml');
  assert.match(workflow, /check-secret-bindings\.mjs/);
  assert.doesNotMatch(workflow, /\$\{(?:JWT_SECRET|PASSWORD)\}/);
});

test('deployment gate rejects plain-text/missing secrets and never outputs their values', async () => {
  const source = read('scripts/check-secret-bindings.mjs');
  for (const names of [['jwt_secret', 'password'], ['CLOUD_MAIL_MASTER_SECRET', 'CLOUD_MAIL_BOOTSTRAP_PASSWORD']]) {
  for (const type of ['plain_text', 'secret_text', null]) {
    const messages = [];
    const context = vm.createContext({ AbortSignal, encodeURIComponent,
      process: { env: { CLOUDFLARE_ACCOUNT_ID: 'test', CLOUDFLARE_API_TOKEN: 'test', NAME: 'test' } },
      console: { log: value => messages.push(value) },
      fetch: async () => ({ ok: true, json: async () => ({ success: true, result: { bindings: type
        ? names.map(name => ({ name, type, text: 'SENSITIVE-MARKER' })) : [] } }) })
    });
    const task = vm.runInContext('(async () => {' + source + '})()', context);
    if (type === 'secret_text') await task;
    else await assert.rejects(task, /must be migrated/);
    assert.ok(messages.every(message => !message.includes('SENSITIVE-MARKER')));
  }
  }
});

test('release preparation preserves current secret values and records recovery before writes', async () => {
  const events = [], masks = [];
  let hasColumn = false, secretWrites = 0;
  const bindings = [{ name: 'db', type: 'd1', id: 'database' },
    { name: 'jwt_secret', type: 'plain_text', text: 'SYNTHETIC-MASTER' },
    { name: 'password', type: 'plain_text', text: 'SYNTHETIC-BOOTSTRAP' }];
  const fetchImpl = async (url, options) => {
    const route = new URL(url).pathname;
    let result;
    if (route.endsWith('/settings')) result = { bindings };
    else if (route.endsWith('/deployments')) result = { deployments: [{ versions: [{ version_id: 'previous', percentage: 100 }] }] };
    else if (route.endsWith('/time_travel/bookmark')) result = { bookmark: 'recovery-point' };
    else if (route.endsWith('/secrets')) {
      assert.equal(events[0], 'recovery');
      const body = JSON.parse(options.body);
      assert.equal(body.type, 'secret_text');
      assert.equal(body.text, body.name === 'CLOUD_MAIL_MASTER_SECRET' ? 'SYNTHETIC-MASTER' : 'SYNTHETIC-BOOTSTRAP');
      secretWrites++; events.push('secret'); result = { name: body.name, type: body.type };
    } else if (route.endsWith('/query')) {
      const { sql } = JSON.parse(options.body);
      if (sql.startsWith('ALTER TABLE')) {
        assert.equal(events[0], 'recovery');
        assert.match(sql, /credential_version INTEGER NOT NULL DEFAULT 1$/);
        hasColumn = true; events.push('schema');
      }
      result = [{ success: true, results: [{ name: 'imap_password_id' }, ...(hasColumn ? [{ name: 'credential_version' }] : [])] }];
    } else assert.fail('Unexpected endpoint');
    return Response.json({ success: true, result });
  };
  const options = { env: { CLOUDFLARE_ACCOUNT_ID: 'account', CLOUDFLARE_API_TOKEN: 'test', NAME: 'worker' },
    fetchImpl, record: data => { assert.equal(data.previousVersion, 'previous');
      assert.equal(JSON.stringify(data).includes('SYNTHETIC'), false); events.push('recovery'); }, mask: value => masks.push(value) };
  const result = await prepareProduction(options);
  assert.equal(result.schemaAdded, true);
  assert.equal(secretWrites, 2);
  assert.equal(masks.length, 2);
  // Subsequent releases already have canonical Secrets and the new schema.
  bindings.splice(1, 2, { name: 'CLOUD_MAIL_MASTER_SECRET', type: 'secret_text' },
    { name: 'CLOUD_MAIL_BOOTSTRAP_PASSWORD', type: 'secret_text' });
  const again = await prepareProduction(options);
  assert.equal(again.schemaAdded, false);
  assert.equal(secretWrites, 2);
  assert.equal(again.copiedSecrets.length, 0);
});

test('release preparation refuses to mutate without a known single-version recovery point', async () => {
  let mutations = 0;
  const fetchImpl = async (url, options) => {
    if (options.method) mutations++;
    const result = url.endsWith('/settings')
      ? { bindings: [{ name: 'db', type: 'd1', id: 'database' }] }
      : { deployments: [{ versions: [{ version_id: 'one', percentage: 50 }, { version_id: 'two', percentage: 50 }] }] };
    return Response.json({ success: true, result });
  };
  await assert.rejects(prepareProduction({ env: { CLOUDFLARE_ACCOUNT_ID: 'account', CLOUDFLARE_API_TOKEN: 'test', NAME: 'worker' }, fetchImpl }), /split deployment/);
  assert.equal(mutations, 0);
});

test('canonical master secret takes precedence while legacy Secret remains compatible', () => {
  const ctx = load('src/utils/master-key.js', {}, '\nglobalThis.secret=masterSecret;');
  assert.equal(ctx.secret({ env: { CLOUD_MAIL_MASTER_SECRET: 'canonical', jwt_secret: 'legacy' } }), 'canonical');
  assert.equal(ctx.secret({ env: { jwt_secret: 'legacy' } }), 'legacy');
  assert.match(read('src/const/constant.js'), /SETTING_VERSION: 318/);
});
