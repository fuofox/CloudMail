// Offline Worker mock + real loopback IMAP connections. No live mail or secrets.
import assert from 'node:assert/strict';
import net from 'node:net';
import { createImapServer } from '@rafters/mail-imap-server';

process.env.WORKER_BASE = 'https://worker.example.invalid';
let revokedA = false;
const used = [];
globalThis.fetch = async (url, opts = {}) => {
  const target = new URL(url);
  assert.equal(target.hostname, 'worker.example.invalid');
  if (target.pathname === '/api/imap/auth') {
    const body = JSON.parse(opts.body);
    assert.equal(body.email, 'mail@example.invalid');
    if (!['A', 'B'].includes(body.password) || (body.password === 'A' && revokedA)) {
      return Response.json({ code: 401, message: 'revoked' });
    }
    return Response.json({ code: 200, data: { token: 'token-' + body.password, accountId: 1, expiresIn: 3600 } });
  }
  const token = opts.headers.authorization;
  used.push({ path: target.pathname, token });
  if (token === 'token-A' && revokedA) return Response.json({ code: 401, message: 'revoked' });
  assert.ok(['token-A', 'token-B'].includes(token));
  const detail = { emailId: 42, subject: token, type: 0, sendEmail: 'sender@example.invalid',
    toEmail: 'mail@example.invalid', content: 'hello', text: 'hello', createTime: '2026-01-01 00:00:00', attList: [] };
  return Response.json({ code: 200, data: target.pathname === '/api/email/detail' ? detail : { list: [detail] } });
};

const client = await import('../src/worker-client.js');
const adapters = await import('../src/adapters.js');
const a = await client.login('mail@example.invalid', 'A');
const b = await client.login('mail@example.invalid', 'B');
assert.notEqual(a.id, b.id);
assert.match(a.id, /^ctx-[a-f0-9]{64}$/);
assert.equal((await client.authedRequest('mail@example.invalid', 'A', '/api/email/list')).list[0].subject, 'token-A');
assert.equal((await client.authedRequest('mail@example.invalid', 'B', '/api/email/list')).list[0].subject, 'token-B');
assert.equal((await client.getDetail(a.id, 'A', 42)).subject, 'token-A');
assert.equal((await client.getDetail(b.id, 'B', 42)).subject, 'token-B');
await client.listEmails(a.id, 'A', 'inbox');
await client.listStarredIds(a.id, 'A');
await adapters.messageAdapter.getBlob(`42:${a.id}`);
revokedA = true;
for (const action of [
  () => client.authedRequest('mail@example.invalid', 'A', '/api/email/list'),
  () => client.getDetail(a.id, 'A', 42),
  () => client.listEmails(a.id, 'A', 'inbox'),
  () => client.listStarredIds(a.id, 'A'),
  () => adapters.messageAdapter.getBlob(`42:${a.id}`),
]) {
  // Re-prime each cache separately so one failed request's invalidation does
  // not hide a missing authorization check in a different cache path.
  revokedA = false;
  await client.login('mail@example.invalid', 'A');
  await client.getDetail(a.id, 'A', 42);
  await client.listEmails(a.id, 'A', 'inbox');
  await client.listStarredIds(a.id, 'A');
  await adapters.messageAdapter.getBlob(`42:${a.id}`);
  revokedA = true;
  await assert.rejects(action, error => error.status === 401);
}
assert.equal((await client.getDetail(b.id, 'B', 42)).subject, 'token-B');
await assert.rejects(() => client.getDetail(b.id, 'A', 42), error => error.status === 401);

// Verify the runtime patch passes the verified password to resolveMailboxId
// for LOGIN and both AUTHENTICATE PLAIN forms, including concurrent clients.
revokedA = false;
const contexts = [];
const server = createImapServer({ host: '127.0.0.1', port: 0,
  adapters: { ...adapters },
  async resolveMailboxId(email, password) {
    assert.ok(['A', 'B'].includes(password), 'connection must carry its verified credential');
    const context = await client.getSession(email, password);
    contexts.push(context.id);
    return context.id;
  }
});
await server.listen();
const port = server.port;
async function connection(command, followup) {
  const socket = net.createConnection({ host: '127.0.0.1', port });
  let data = '', resolveRead;
  const wake = () => { if (resolveRead) { resolveRead(); resolveRead = null; } };
  socket.on('data', chunk => { data += chunk.toString(); wake(); });
  socket.on('error', wake);
  const timeout = setTimeout(() => { socket.destroy(); wake(); }, 5000);
  async function until(pattern) {
    while (!pattern.test(data)) {
      if (socket.destroyed) throw new Error('IMAP connection closed before expected response');
      await new Promise(resolve => { resolveRead = resolve; });
    }
    const result = data; data = ''; return result;
  }
  try {
    await until(/\r\n/);
    socket.write(command + '\r\n');
    if (followup) { await until(/\+ /); socket.write(followup + '\r\n'); }
    assert.match(await until(/T1 (OK|NO|BAD)[^\r]*\r\n/), /T1 OK/);
    socket.write('T2 LIST "" "*"\r\n');
    assert.match(await until(/T2 (OK|NO|BAD)[^\r]*\r\n/), /INBOX/);
  } finally { clearTimeout(timeout); socket.destroy(); }
}
try {
  const plain = password => Buffer.from(`\0mail@example.invalid\0${password}`).toString('base64');
  await Promise.all([
    connection('T1 LOGIN "mail@example.invalid" "A"'),
    connection('T1 AUTHENTICATE PLAIN ' + plain('B')),
    connection('T1 AUTHENTICATE PLAIN', plain('A')),
  ]);
  assert.equal(contexts.length, 3);
  assert.equal(new Set(contexts).size, 2);
} finally { await server.close(); }
console.log('Credential isolation, revocation/cache gates and LOGIN/PLAIN connection binding passed.');
