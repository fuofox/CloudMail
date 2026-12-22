/**
 * [v0.2.34] 国内客户端 IMAP 兼容自检（网易邮箱大师 / QQ 邮箱 App）
 *
 * 背景：这两类客户端按国内服务商（163 / QQ）的 CAPABILITY 习惯初始化——
 * 看到 XLIST 才发 `XLIST "" "*"` 获取特殊文件夹；否则认定找不到收件箱，
 * 表现为「登录成功、发信正常，但不拉收件箱」。
 * 补丁 29 只做加法 + 一处参数容错，不动 handleLsub / LIST / SELECT / FETCH：
 *   · CAPABILITY 补 XLIST / SPECIAL-USE / CHILDREN
 *   · 新增 XLIST 命令（复用 handleList，响应行首 * LIST → * XLIST）
 *   · parseListArgs 剥掉尾部 RETURN (...)，避免带参 LIST 返回空列表
 *
 * 这里用真实 socket 打本地明文 server，覆盖：
 *   · CAPABILITY / greeting 声明三项新能力（且既有能力未丢）
 *   · 未认证 XLIST 回 NO；认证后 XLIST 响应行首为 * XLIST、特殊文件夹属性正确
 *   · LIST 仍是 * LIST，且 XLIST 与 LIST 的文件夹集合一致
 *   · LIST "" "*" RETURN (SPECIAL-USE) 仍返回完整列表（不因 RETURN 变空）
 *   · LSUB 保持现状（稳妥档暂不改响应行首，记录基线）
 *
 * 用法：node scripts/verify-domestic-clients.mjs
 */
import net from 'node:net';
import { createImapServer } from '@rafters/mail-imap-server';

let pass = 0;
const fails = [];
function ok(name, cond, extra) {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fails.push(name + (extra ? `（${extra}）` : ''));
    console.log(`  ✗ ${name}${extra ? `  ← ${extra}` : ''}`);
  }
}

const MAILBOX = 't@example.com';
const PASSWORD = 'pwd';
const FOLDERS = [
  { id: `inbox:${MAILBOX}`, name: 'INBOX', slug: 'inbox' },
  { id: `sent:${MAILBOX}`, name: 'Sent', slug: 'sent' },
  { id: `trash:${MAILBOX}`, name: 'Trash', slug: 'trash' },
  { id: `spam:${MAILBOX}`, name: 'Junk', slug: 'spam' },
];
const messages = [{ uid: 5, subject: 'hello', body: 'plain' }];

const server = createImapServer({
  adapters: {
    authAdapter: {
      async verifyAppPassword(email, pwd) {
        return String(email).toLowerCase() === MAILBOX && pwd === PASSWORD;
      },
    },
    mailboxAdapter: {
      async listFolders() { return FOLDERS; },
      async getFolderByName(_mb, name) {
        return FOLDERS.find(f => f.name.toLowerCase() === String(name).toLowerCase());
      },
      async getFolderStats() {
        return {
          messages: messages.length, recent: 0, unseen: 0, uidValidity: 1, uidNext: 6,
          flags: ['\\Seen'], permanentFlags: ['\\Seen'],
        };
      },
      async getMessageUids() {
        return messages.map(m => ({ uid: m.uid, messageId: `${m.uid}:${MAILBOX}` }));
      },
    },
    messageAdapter: {
      async searchMessages() { return messages.map(m => `${m.uid}:${MAILBOX}`); },
      async getMessage(id) {
        const uid = Number(String(id).split(':')[0]);
        const m = messages.find(x => x.uid === uid);
        if (!m) return undefined;
        return { uid, flags: [], internalDate: new Date(), size: 10, body: m.body, headers: `Subject: ${m.subject}\r\n` };
      },
      async getMessagesByIds(ids) {
        const out = [];
        for (const id of ids || []) {
          const m = await this.getMessage(id);
          if (m) out.push(m);
        }
        return out;
      },
      async updateMessageFlags() {},
      async deleteMessage() {},
      async getBlob() { return ''; },
      async getSection() { return undefined; },
    },
  },
  host: '127.0.0.1',
  port: 0,
  maxConnections: 5,
  sessionTimeoutMs: 30_000,
  async resolveMailboxId(email) { return String(email).toLowerCase(); },
});
await server.listen();

function conn() {
  const sock = net.connect(server.port, '127.0.0.1');
  const c = { sock, buf: '' };
  sock.setEncoding('utf8');
  sock.on('data', (d) => { c.buf += d; });
  c.wait = async (pred, ms = 4000) => {
    const t0 = Date.now();
    for (;;) {
      if (pred(c.buf)) return c.buf;
      if (Date.now() - t0 > ms) return null;
      await new Promise(r => setTimeout(r, 10));
    }
  };
  c.reset = () => { c.buf = ''; };
  c.send = (s) => { sock.write(s); };
  c.close = () => { try { sock.end(); } catch { /* noop */ } };
  return c;
}

const folderNames = (block, kind) =>
  [...block.matchAll(new RegExp(`^\\* ${kind} \\([^)]*\\) "/" "?([^"\\r\\n]+)"?`, 'gm'))]
    .map(m => m[1].trim());

/* ------------------------------------------------ 1. 能力声明 */
console.log('[1] CAPABILITY / greeting');
const c1 = conn();
const greet = await c1.wait(b => b.includes('* OK'));
ok('greeting 含 XLIST / SPECIAL-USE / CHILDREN',
  !!greet && greet.includes('XLIST') && greet.includes('SPECIAL-USE') && greet.includes('CHILDREN'),
  greet ? greet.trim() : 'timeout');
c1.reset();
c1.send('a1 CAPABILITY\r\n');
const cap = await c1.wait(b => b.includes('a1 OK'));
ok('CAPABILITY 含 XLIST / SPECIAL-USE / CHILDREN',
  !!cap && cap.includes('XLIST') && cap.includes('SPECIAL-USE') && cap.includes('CHILDREN'));
ok('CAPABILITY 仍含 IMAP4rev1 / IDLE / LITERAL+ / UIDPLUS / AUTH=PLAIN',
  !!cap && ['IMAP4rev1', 'IDLE', 'LITERAL+', 'UIDPLUS', 'AUTH=PLAIN'].every(k => cap.includes(k)));
ok('不谎报 AUTH=LOGIN（只实现了 AUTHENTICATE PLAIN）', !!cap && !cap.includes('AUTH=LOGIN'));
c1.send('a1x XLIST "" "*"\r\n');
const unauth = await c1.wait(b => b.includes('a1x '));
ok('未认证 XLIST 回 NO（不泄露文件夹）', !!unauth && unauth.includes('a1x NO'), unauth ? unauth.trim() : 'timeout');
c1.close();

/* ------------------------------------------------ 2. 登录 */
console.log('[2] LOGIN');
const c2 = conn();
await c2.wait(b => b.includes('* OK'));
c2.reset();
c2.send(`a2 LOGIN "${MAILBOX}" "${PASSWORD}"\r\n`);
const login = await c2.wait(b => b.includes('a2 '));
ok('LOGIN 成功', !!login && login.includes('a2 OK'), login ? login.trim() : 'timeout');

/* ------------------------------------------------ 3. XLIST 与 LIST 一致性 */
console.log('[3] XLIST / LIST / RETURN 容错');
c2.reset();
c2.send('a3 XLIST "" "*"\r\n');
const xlist = await c2.wait(b => b.includes('a3 OK'));
ok('XLIST 应答为 OK', !!xlist && xlist.includes('a3 OK'), xlist ? xlist.trim() : 'timeout');
const xRows = (xlist || '').split('\r\n').filter(l => l.startsWith('* XLIST '));
ok('XLIST 响应行首为 * XLIST（4 个文件夹）', xRows.length === 4, `实际 ${xRows.length} 行`);
ok('XLIST 不含 * LIST 行（响应类型正确）', !(xlist || '').includes('* LIST '));
ok('XLIST 含 \\Inbox / \\Sent / \\Trash / \\Junk',
  ['\\Inbox', '\\Sent', '\\Trash', '\\Junk'].every(f => (xlist || '').includes(f)));
ok('XLIST 文件夹集合为 INBOX / Sent / Trash / Junk',
  JSON.stringify(folderNames(xlist || '', 'XLIST')) === JSON.stringify(['INBOX', 'Sent', 'Trash', 'Junk']),
  JSON.stringify(folderNames(xlist || '', 'XLIST')));
ok('XLIST 分隔符为 "/"', (xlist || '').includes(') "/" '));

c2.reset();
c2.send('a4 LIST "" "*"\r\n');
const list = await c2.wait(b => b.includes('a4 OK'));
const lRows = (list || '').split('\r\n').filter(l => l.startsWith('* LIST '));
ok('LIST 仍为 * LIST（未受 XLIST 影响）', lRows.length === 4, `实际 ${lRows.length} 行`);
ok('XLIST 与 LIST 文件夹集合一致',
  JSON.stringify(folderNames(xlist || '', 'XLIST')) === JSON.stringify(folderNames(list || '', 'LIST')));

c2.reset();
c2.send('a5 LIST "" "*" RETURN (SPECIAL-USE)\r\n');
const ret = await c2.wait(b => b.includes('a5 OK'));
ok('带 RETURN (SPECIAL-USE) 的 LIST 回 OK', !!ret && ret.includes('a5 OK'), ret ? ret.trim() : 'timeout');
ok('RETURN 容错：仍返回 4 个文件夹（不因参数变空）',
  JSON.stringify(folderNames(ret || '', 'LIST')) === JSON.stringify(['INBOX', 'Sent', 'Trash', 'Junk']),
  JSON.stringify(folderNames(ret || '', 'LIST')));

c2.reset();
c2.send('a6 XLIST "" ""\r\n');
const root = await c2.wait(b => b.includes('a6 OK'));
ok('XLIST "" "" 回 \\Noselect 根行', !!root && root.includes('* XLIST (\\Noselect) "/" ""'));

c2.reset();
c2.send('a7 LSUB "" "*"\r\n');
const lsub = await c2.wait(b => b.includes('a7 OK'));
ok('稳妥档：LSUB 保持现状（* LIST，待 XLIST 验证通过后再单独修正）',
  !!lsub && lsub.includes('* LIST ') && lsub.includes('a7 OK'));

c2.close();
server.close();

console.log(`\n结果：${pass} 通过 / ${fails.length} 失败`);
if (fails.length) {
  console.error('失败项：\n  - ' + fails.join('\n  - '));
  process.exit(1);
}
