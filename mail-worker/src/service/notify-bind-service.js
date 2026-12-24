import orm from '../entity/orm';
import { notifyBind } from '../entity/notify-bind';
import settingService from './setting-service';
import BizError from '../error/biz-error';
import { and, eq } from 'drizzle-orm';
import { emailConst, isDel } from '../const/entity-const';
import jwtUtils from '../utils/jwt-utils';
import domainUtils from '../utils/domain-uitls';
import emailMsgTemplate from '../template/email-msg';
import { userKey, assertUnderLimit, recordHit, assertCooldown } from '../utils/rate-limit';
import { encryptSecret, decryptSecret } from '../utils/secret-crypto';
import { assertStrongMasterSecret } from '../utils/master-key';

// 批次 B：用户级 Telegram 绑定（参考 kxx4988/cloud-mail-hongchen notify-bind-service，MIT；适配重写）
// - 每用户一条绑定，用自己的 bot 只收自己账号邮件；token AES-GCM 加密入库（密钥由 jwt_secret 派生），
//   接口永不返回明文，只回掩码。
// - 保存时硬校验：getMe 通过 + 用该 token 给该 chat 发测试消息成功（证明 token/chat 对得上且已关注 bot），
//   不照搬红尘「必须关注站点 bot + notify_follow 名单」：管理员 bot 未配置时用户绑定也应可用，
//   且管理员群发已有 tg_chat_id 名单。
// - 禁止绑定站点 bot 的 token（否则可改其 webhook 截获全站推送）；同一 token/chat 不能被两个用户绑。
// - 连续 3 次确定性失效（401/403/chat not found 等）自动停用并记录原因；临时故障不计数。
// - userId 一律取登录态，接口不接受 bindId/userId 参数，天然不能改他人绑定。

const CHANNEL = 'telegram';
const TOKEN_RE = /^\d{6,12}:[A-Za-z0-9_-]{30,64}$/;
const CHAT_RE = /^-?\d{5,20}$/;

// 用户 bot 命令集（与管理员层一致，唯独无 /noone：无人收件是全站数据，普通用户无权）
export const USER_TG_COMMANDS = [
	{ command: 'start', description: '开始/帮助' },
	{ command: 'inbox', description: '收件箱' },
	{ command: 'sent', description: '已发送' },
	{ command: 'star', description: '星标邮件' },
	{ command: 'spam', description: '垃圾邮件' },
	{ command: 'deleted', description: '回收站' },
	{ command: 'more', description: '下一页' },
	{ command: 'webmail', description: '网页版邮箱' },
	{ command: 'cancel', description: '取消回复' }
];

const enc = new TextEncoder();
const dec = new TextDecoder();

let cachedKey = null;
let cachedSecret = null;

async function getKey(c) {
	const secret = assertStrongMasterSecret(c);
	if (cachedKey && cachedSecret === secret) return cachedKey;
	const material = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
	cachedKey = await crypto.subtle.deriveKey(
		{ name: 'PBKDF2', salt: enc.encode('cloud-mail/notify-bind'), iterations: 50000, hash: 'SHA-256' },
		material,
		{ name: 'AES-GCM', length: 256 },
		false,
		['encrypt', 'decrypt']
	);
	cachedSecret = secret;
	return cachedKey;
}

async function encryptToken(c, token) {
	// D6：v2 分钥 + AAD（旧无前缀密文在 decryptToken 双读）
	return encryptSecret(c, token, 'notify-bind-token');
}

export async function decryptToken(c, cipherText) {
	if (!cipherText) return null;
	if (String(cipherText).startsWith('v2:')) {
		return decryptSecret(c, cipherText, 'notify-bind-token');
	}
	// 双读旧格式（PBKDF2 固定盐、无前缀）
	const raw = Uint8Array.from(atob(cipherText), ch => ch.charCodeAt(0));
	const iv = raw.slice(0, 12);
	const data = raw.slice(12);
	const key = await getKey(c);
	const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
	return dec.decode(plain);
}

// B5：token 指纹（HMAC-SHA256，jwt_secret 派生标签），唯一索引防同一 bot 多绑
export async function tokenFingerprint(c, token) {
	const material = await crypto.subtle.importKey('raw', enc.encode(assertStrongMasterSecret(c)), 'HKDF', false, ['deriveKey']);
	const key = await crypto.subtle.deriveKey(
		{ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('cloud-mail/notify-bind'), info: enc.encode('token-fingerprint') },
		material, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
	const sig = await crypto.subtle.sign('HMAC', key, enc.encode(String(token)));
	return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function tokenMaskOf(token) {
	const [id, secret = ''] = String(token).split(':');
	return `${id}:${secret.slice(0, 2)}******`;
}

function nowStr() {
	return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

// Telegram API 原始调用：不抛错，返回 {ok,status,description,result} 供失效分类
export async function tgApiRaw(token, method, payload) {
	try {
		const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(payload || {})
		});
		const body = await res.json().catch(() => null);
		return {
			ok: res.ok && body?.ok === true,
			status: res.status,
			description: body?.description || '',
			result: body?.result
		};
	} catch (e) {
		return { ok: false, status: 0, description: e.message, result: null };
	}
}

// webhook 域名校验（管理员层与用户层共用）：https + 本站入口精确域名。
// C8：不再放行任意子域名与 *.workers.dev——只允许 mail.<本站域名>（9 个入口），
// 或当前请求 host 本身的 workers.dev 精确入口（确为本站时才成立，
// 攻击者自己的 workers.dev 子域与当前 host 不一致会被拒）。
export function validateWebhookOrigin(c, originValue) {
	let origin;
	try { origin = new URL(String(originValue || '')); } catch { throw new BizError('origin 不合法'); }
	if (origin.protocol !== 'https:') throw new BizError('webhook 必须使用 https 域名');
	if (origin.username || origin.password || (origin.port && origin.port !== '443')) {
		throw new BizError('origin 不合法');
	}
	let domains = c.env.domain;
	if (typeof domains === 'string') { try { domains = JSON.parse(domains); } catch { domains = []; } }
	const siteHosts = (Array.isArray(domains) ? domains : []).map(d => `mail.${String(d).toLowerCase()}`);
	const host = origin.hostname.toLowerCase();
	const reqHost = String(c.req?.header?.('host') || '').toLowerCase().split(':')[0];
	const allowed = siteHosts.includes(host)
		|| (host.endsWith('.workers.dev') && host === reqHost);
	if (!allowed) throw new BizError('webhook 域名不在本站域名列表内');
	return origin.origin;
}

// 用户 bot webhook secret：SHA-256 派生（jwt_secret + bindId + bot token），不入库；
// 换 token 后 secret 自动变化，旧 webhook 在保存时已拆除。
export async function userWebhookSecret(c, bindId, token) {
	const data = enc.encode(`tg-user-webhook:${assertStrongMasterSecret(c)}:${bindId}:${token}`);
	const digest = await crypto.subtle.digest('SHA-256', data);
	return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function publicView(row) {
	if (!row) return null;
	return {
		bound: true,
		botUsername: row.botUsername || '',
		tokenMask: row.tokenMask || '',
		chatId: row.target,
		enabled: row.enabled,
		pushNormal: row.pushNormal,
		pushSpam: row.pushSpam,
		failCount: row.failCount,
		autoDisabled: row.autoDisabled,
		lastError: row.lastError || '',
		lastFailTime: row.lastFailTime || '',
		chatConfirmed: row.chatConfirmed ?? 1,
		cmdInstalled: row.cmdInstalled,
		cmdWebhookUrl: row.cmdWebhookUrl || '',
		cmdInstallTime: row.cmdInstallTime || '',
		cmdLastUsed: row.cmdLastUsed || ''
	};
}

const notifyBindService = {

	async getRow(c, userId) {
		return orm(c).select().from(notifyBind)
			.where(and(eq(notifyBind.userId, userId), eq(notifyBind.channel, CHANNEL))).get();
	},

	async getRowById(c, bindId) {
		return orm(c).select().from(notifyBind)
			.where(eq(notifyBind.bindId, Number(bindId) || 0)).get();
	},

	async mine(c, userId) {
		return publicView(await this.getRow(c, userId));
	},

	checkToken(token) {
		if (!TOKEN_RE.test(token)) {
			throw new BizError('机器人 token 格式不对。它应该形如 123456789:AA...（在 @BotFather 里获取）');
		}
	},

	checkChatId(chatId) {
		if (!CHAT_RE.test(chatId)) {
			throw new BizError('Chat ID 格式不对。它是一串数字，可点「自动探测」或在 Telegram 里搜索 @userinfobot 查询');
		}
		if (chatId.startsWith('-')) {
			throw new BizError('目前只支持私聊：请填写你自己的数字 Chat ID（不是群组/频道的负数 ID）。群和频道会把邮件内容和验证码暴露给全部成员');
		}
	},

	// 解析本次操作用的 token/chat：表单填了用表单的，没填用已保存绑定的
	async resolveTokenChat(c, params, userId) {
		const row = await this.getRow(c, userId);
		let token = String(params?.token || '').trim();
		if (token) this.checkToken(token);
		else if (row) token = await decryptToken(c, row.botTokenEnc).catch(() => null);
		const chatId = String(params?.chatId || '').trim() || (row ? String(row.target) : '');
		return { row, token, chatId };
	},

	// 自动探测 Chat ID：getUpdates 读最近一条消息。装了 webhook 时 getUpdates 不可用，必须先卸载。
	// 探测结果只回填表单，保存时还会用测试消息验证 token/chat 对得上，避免误绑别人的 chat。
	async detect(c, params, userId) {
		// B5：TG detect/test 限流冷却（防借 bot 刷消息/探测）
		await assertCooldown(c, `rl:tg-detect:user:${userId}`, 10, '探测过于频繁，请 10 秒后再试');
		const { row, token } = await this.resolveTokenChat(c, params, userId);
		if (!token) throw new BizError('请先填写 Bot Token 再探测');
		if (row?.cmdInstalled && !String(params?.token || '').trim()) {
			throw new BizError('已安装查询命令 webhook，无法用 getUpdates 探测；请手动填写 Chat ID，或先卸载 webhook');
		}
		const info = await tgApiRaw(token, 'getWebhookInfo');
		if (info.ok && info.result?.url) {
			throw new BizError('该 bot 已设置 webhook，无法用 getUpdates 探测；请手动填写 Chat ID，或先卸载 webhook');
		}
		const updates = await tgApiRaw(token, 'getUpdates', { limit: 20, allowed_updates: ['message'] });
		if (!updates.ok) throw new BizError(`探测失败：${updates.description || updates.status}`);
		const list = updates.result || [];
		for (let i = list.length - 1; i >= 0; i--) {
			const msg = list[i].message;
			if (msg?.chat?.id) {
				return { chatId: String(msg.chat.id), name: msg.chat.first_name || msg.chat.title || '' };
			}
		}
		throw new BizError('未探测到消息：请先在 Telegram 里给你的 bot 发一条消息，再点探测');
	},

	// 发测试消息（表单 token/chat 优先，否则用已保存绑定）；已保存绑定的确定性失败会计入失效计数
	async test(c, params, userId) {
		await assertCooldown(c, `rl:tg-test:user:${userId}`, 10, '测试消息发送过于频繁，请 10 秒后再试');
		const testKey = userKey('tg-test', userId);
		await assertUnderLimit(c, testKey, 30, '测试消息发送过于频繁，请稍后再试');
		await recordHit(c, testKey, 3600);
		const { row, token, chatId } = await this.resolveTokenChat(c, params, userId);
		if (!token) throw new BizError('请先填写 Bot Token');
		if (!chatId) throw new BizError('请先填写或探测 Chat ID');
		this.checkChatId(chatId);
		const r = await tgApiRaw(token, 'sendMessage', {
			chat_id: chatId,
			text: '驰骋邮箱 Telegram 绑定测试成功 ✅'
		});
		const usingStored = row && !String(params?.token || '').trim() && chatId === String(row.target);
		if (!r.ok) {
			if (usingStored && this.isPermanentFailure(r.status, r.description)) {
				await this.markFail(c, row, r.status, r.description);
			}
			throw new BizError(`测试消息发送失败：${r.description || r.status}。请确认已给 bot 发过消息、Chat ID 正确`);
		}
		if (usingStored) await this.markOk(c, row);
		return { sent: 1 };
	},

	// 保存/更新绑定（每用户一条，upsert）。token 留空 = 不修改已保存 token。
	async save(c, params, userId) {
		// B5：保存绑定会向目标 chat 发探活消息，限频防借任意 token 刷消息
		const saveKey = userKey('tg-save', userId);
		await assertUnderLimit(c, saveKey, 10, '绑定保存过于频繁，请稍后再试');
		await recordHit(c, saveKey, 3600);
		const existing = await this.getRow(c, userId);
		const inputToken = String(params?.token || '').trim();
		let token = inputToken;
		let oldToken = null;
		if (existing) oldToken = await decryptToken(c, existing.botTokenEnc).catch(() => null);
		if (token) this.checkToken(token);
		else token = oldToken;
		if (!token) throw new BizError('请填写 Bot Token（在 @BotFather 创建机器人后获取）');

		const chatId = String(params?.chatId || '').trim() || (existing ? String(existing.target) : '');
		if (!chatId) throw new BizError('请填写 Chat ID，或先给 bot 发一条消息后点「自动探测」');
		this.checkChatId(chatId);

		// 禁止绑定站点 bot：拿到站点 token 的人可改其 webhook 截获全站推送
		const setting = await settingService.query(c);
		if (setting.tgBotToken && token === setting.tgBotToken) {
			throw new BizError('不能绑定站点机器人，请使用你自己在 @BotFather 创建的机器人');
		}

		// 同一 chat / 同一 token 不能被两个用户绑（防借用他人 bot 或把邮件推给别人）。
		// B5：token 以指纹比对 + 唯一索引兜底，不再逐个解密他人 token；
		// 存量行指纹为空时回退解密比对一次，保存时顺带回填指纹。
		const fingerprint = await tokenFingerprint(c, token);
		const others = await orm(c).select().from(notifyBind)
			.where(eq(notifyBind.channel, CHANNEL)).all();
		for (const row of others) {
			if (Number(row.userId) === Number(userId)) continue;
			if (String(row.target) === chatId) throw new BizError('这个 Chat 已被其他账号绑定');
			if (row.tokenFingerprint && row.tokenFingerprint === fingerprint) {
				throw new BizError('该机器人已被其他账号绑定');
			}
			if (!row.tokenFingerprint) {
				const otherToken = await decryptToken(c, row.botTokenEnc).catch(() => null);
				if (otherToken && otherToken === token) throw new BizError('该机器人已被其他账号绑定');
				if (otherToken) {
					await orm(c).update(notifyBind)
						.set({ tokenFingerprint: await tokenFingerprint(c, otherToken) })
						.where(eq(notifyBind.bindId, row.bindId)).run().catch(() => {});
				}
			}
		}

		const me = await tgApiRaw(token, 'getMe');
		if (!me.ok) throw new BizError(`token 无效或已失效：${me.description || me.status}`);
		const botUsername = me.result?.username || '';

		// 硬校验：用该 token 给该 chat 发得出去，才证明 token/chat 对得上且用户已关注 bot
		const probe = await tgApiRaw(token, 'sendMessage', {
			chat_id: chatId,
			text: '✅ 绑定成功。之后你的邮箱账号收到新邮件，会通过这个机器人通知你。'
		});
		if (!probe.ok) {
			throw new BizError(`这个 Chat 收不到你机器人的消息：${probe.description || probe.status}。请确认 Chat ID 正确，并已在 Telegram 里给 bot 发过一条消息`);
		}

		const tokenChanged = !!inputToken && inputToken !== oldToken;
		const chatChanged = !!existing && chatId !== String(existing.target);
		// 已装命令时换 token/chat：拆掉旧 webhook 并回到未安装，避免僵死 bot/旧 chat 还能查邮件；需手动重装
		let webhookCleared = false;
		if (existing?.cmdInstalled && (tokenChanged || chatChanged)) {
			if (oldToken) {
				await tgApiRaw(oldToken, 'deleteWebhook');
				await tgApiRaw(oldToken, 'deleteMyCommands');
			}
			webhookCleared = true;
		}

		const patch = {
			botTokenEnc: await encryptToken(c, token),
			tokenMask: tokenMaskOf(token),
			tokenFingerprint: fingerprint,
			// B5：探活消息已成功送达该 chat，标记 chat 已确认
			chatConfirmed: 1,
			chatConfirmedAt: nowStr(),
			botUsername,
			target: chatId,
			enabled: params?.enabled === undefined ? (existing ? existing.enabled : 1) : (Number(params.enabled) ? 1 : 0),
			pushNormal: params?.pushNormal === undefined ? (existing ? existing.pushNormal : 1) : (Number(params.pushNormal) ? 1 : 0),
			pushSpam: params?.pushSpam === undefined ? (existing ? existing.pushSpam : 0) : (Number(params.pushSpam) ? 1 : 0),
			// 重新验证通过：清失效计数与自动停用标记
			failCount: 0,
			autoDisabled: 0,
			lastError: '',
			lastFailTime: null,
			updateTime: nowStr()
		};
		if (webhookCleared) {
			patch.cmdInstalled = 0;
			patch.cmdWebhookUrl = '';
			patch.cmdInstallTime = null;
			patch.cmdLastUsed = null;
		}
		try {
			if (existing) {
				await orm(c).update(notifyBind).set(patch).where(eq(notifyBind.bindId, existing.bindId)).run();
			} else {
				await orm(c).insert(notifyBind).values({ userId, channel: CHANNEL, ...patch }).run();
			}
		} catch (e) {
			if (String(e.message || '').includes('UNIQUE constraint')) {
				throw new BizError('该机器人或 Chat 已被其他账号绑定');
			}
			throw e;
		}
		return { ...publicView(await this.getRow(c, userId)), webhookCleared };
	},

	// 开关（启用/普通推送/垃圾推送）。手动重新启用时清失效计数与原因。
	async switches(c, params, userId) {
		const row = await this.getRow(c, userId);
		if (!row) throw new BizError('尚未绑定 Telegram');
		const patch = { updateTime: nowStr() };
		if (params?.enabled !== undefined) {
			patch.enabled = Number(params.enabled) ? 1 : 0;
			if (patch.enabled) {
				patch.failCount = 0;
				patch.autoDisabled = 0;
				patch.lastError = '';
				patch.lastFailTime = null;
			}
		}
		if (params?.pushNormal !== undefined) patch.pushNormal = Number(params.pushNormal) ? 1 : 0;
		if (params?.pushSpam !== undefined) patch.pushSpam = Number(params.pushSpam) ? 1 : 0;
		await orm(c).update(notifyBind).set(patch).where(eq(notifyBind.bindId, row.bindId)).run();
		return publicView(await this.getRow(c, userId));
	},

	// 安装查询命令 webhook（secret 派生校验；已有第三方 webhook 需 force 覆盖）
	async installCmd(c, params, userId) {
		const row = await this.getRow(c, userId);
		if (!row) throw new BizError('请先保存绑定再安装查询命令');
		const token = await decryptToken(c, row.botTokenEnc).catch(() => null);
		if (!token) throw new BizError('机器人 token 无法解密，请重新填写 token 保存绑定');
		const origin = validateWebhookOrigin(c, params?.origin);
		const url = `${origin}/api/telegram/userWebhook/${row.bindId}`;

		const info = await tgApiRaw(token, 'getWebhookInfo');
		const currentUrl = info.ok ? String(info.result?.url || '') : '';
		if (currentUrl && currentUrl !== url && !params?.force) {
			throw new BizError(`这个机器人已经在别处设置了 webhook（${currentUrl}），安装会顶掉它`, 409);
		}
		const secret = await userWebhookSecret(c, row.bindId, token);
		const wh = await tgApiRaw(token, 'setWebhook', {
			url,
			secret_token: secret,
			allowed_updates: ['message', 'callback_query'],
			drop_pending_updates: true
		});
		if (!wh.ok) throw new BizError(`安装失败：${wh.description || wh.status}`);
		// 命令菜单只设在绑定 chat 会话，陌生人搜到 bot 看不到菜单（webhook 侧也只认绑定 chat）
		await tgApiRaw(token, 'setMyCommands', {
			commands: USER_TG_COMMANDS,
			scope: { type: 'chat', chat_id: row.target }
		});
		await tgApiRaw(token, 'setChatMenuButton', {
			menu_button: { type: 'commands', text: '菜单' },
			scope: { type: 'chat', chat_id: row.target }
		});
		await orm(c).update(notifyBind).set({
			cmdInstalled: 1, cmdWebhookUrl: url, cmdInstallTime: nowStr(), updateTime: nowStr()
		}).where(eq(notifyBind.bindId, row.bindId)).run();
		await tgApiRaw(token, 'sendMessage', {
			chat_id: row.target,
			text: '✅ 查询命令已安装。发 /start 看可用命令（只查你自己账号的邮件）。'
		});
		return publicView(await this.getRow(c, userId));
	},

	async uninstallCmd(c, userId) {
		const row = await this.getRow(c, userId);
		if (!row) throw new BizError('尚未绑定 Telegram');
		const token = await decryptToken(c, row.botTokenEnc).catch(() => null);
		if (token) {
			await tgApiRaw(token, 'deleteWebhook');
			await tgApiRaw(token, 'setMyCommands', { commands: [], scope: { type: 'chat', chat_id: row.target } });
			await tgApiRaw(token, 'deleteMyCommands');
		}
		await orm(c).update(notifyBind).set({
			cmdInstalled: 0, cmdWebhookUrl: '', cmdInstallTime: null, cmdLastUsed: null, updateTime: nowStr()
		}).where(eq(notifyBind.bindId, row.bindId)).run();
		return publicView(await this.getRow(c, userId));
	},

	// 解绑：删 webhook + 清 token（整行删除）
	async unbind(c, userId) {
		const row = await this.getRow(c, userId);
		if (!row) return { count: 0 };
		const token = await decryptToken(c, row.botTokenEnc).catch(() => null);
		if (token) {
			await tgApiRaw(token, 'deleteWebhook');
			await tgApiRaw(token, 'deleteMyCommands');
		}
		await orm(c).delete(notifyBind).where(eq(notifyBind.bindId, row.bindId)).run();
		await c.env.kv.delete(`tg:u:${row.bindId}:list`).catch(() => {});
		await c.env.kv.delete(`tg:u:${row.bindId}:reply`).catch(() => {});
		return { count: 1 };
	},

	isPermanentFailure(status, description) {
		const d = String(description || '');
		if (status === 401 || status === 403) return true;
		if (status === 400) {
			return /chat not found|PEER_ID_INVALID|bot was blocked|user is deactivated|not enough rights|chat_id is empty/i.test(d);
		}
		return false;
	},

	async markFail(c, bind, status, description) {
		try {
			const failCount = Number(bind.failCount || 0) + 1;
			const patch = {
				failCount,
				lastError: String(description || `HTTP ${status}`).slice(0, 200),
				lastFailTime: nowStr(),
				updateTime: nowStr()
			};
			if (failCount >= 3) {
				patch.enabled = 0;
				patch.autoDisabled = 1;
			}
			await orm(c).update(notifyBind).set(patch).where(eq(notifyBind.bindId, bind.bindId)).run();
		} catch (e) {
			console.warn('[notify] 记录失效次数失败:', e.message);
		}
	},

	async markOk(c, bind) {
		if (!Number(bind.failCount || 0) && !bind.lastError) return;
		try {
			await orm(c).update(notifyBind)
				.set({ failCount: 0, lastError: '', lastFailTime: null, updateTime: nowStr() })
				.where(eq(notifyBind.bindId, bind.bindId)).run();
		} catch (e) {
			console.warn('[notify] 清零失效次数失败:', e.message);
		}
	},

	async touchCmdUsed(c, bind) {
		try {
			const last = bind.cmdLastUsed ? Date.parse(String(bind.cmdLastUsed).replace(' ', 'T') + 'Z') : 0;
			if (Date.now() - last < 60000) return;
			await orm(c).update(notifyBind).set({ cmdLastUsed: nowStr() })
				.where(eq(notifyBind.bindId, bind.bindId)).run();
		} catch { /* 记录失败不影响命令 */ }
	},

	// 用户推送：规则执行后由 telegramService.sendEmailToBot 调用（与管理员推送同一触发点）。
	// excludeChats = 本封邮件管理员 bot 已成功推送的 chat 集合：同 chat 只推一次（即使是不同 bot，
	// 同一个人也会收到两份相同内容）；管理员开关关/推送失败时不在集合内，用户推送照常。
	async pushToUser(c, emailRow, setting, excludeChats = new Set()) {
		try {
			const userId = Number(emailRow?.userId || 0);
			if (!userId) return; // 无人收件不属于任何用户
			if (emailRow.isDel === isDel.DELETE) return; // 被规则删除不推送
			if (emailRow.status === emailConst.status.NOONE) return;

			const bind = await this.getRow(c, userId);
			if (!bind || bind.enabled !== 1) return;
			if (emailRow.folder === emailConst.folder.SPAM) {
				if (bind.pushSpam !== 1) return;
			} else if (bind.pushNormal !== 1) return;
			if (excludeChats.has(String(bind.target))) return;

			const token = await decryptToken(c, bind.botTokenEnc).catch(() => null);
			if (!token) {
				await this.markFail(c, bind, 401, 'token 解密失败（jwt_secret 可能已变更），请重新保存绑定');
				return;
			}

			const { customDomain, tgMsgTo, tgMsgFrom, tgMsgText } = setting;
			const jwtToken = await jwtUtils.generateToken(c, { scope: 'tg-view', emailId: emailRow.emailId, userId: emailRow.userId || 0, aud: 'user' }, 2 * 3600);
			const webAppUrl = customDomain
				? `${domainUtils.toOssDomain(customDomain)}/api/telegram/getEmail/${jwtToken}`
				: 'https://www.cloudflare.com/404';
			const inlineKeyboard = [[
				{ text: 'View', web_app: { url: webAppUrl } },
				{ text: '详情', callback_data: `view:${emailRow.emailId}` }
			]];
			if (emailRow.code) {
				inlineKeyboard.push([{ text: emailRow.code, copy_text: { text: emailRow.code } }]);
			}
			const r = await tgApiRaw(token, 'sendMessage', {
				chat_id: bind.target,
				parse_mode: 'HTML',
				text: emailMsgTemplate(emailRow, tgMsgTo, tgMsgFrom, tgMsgText),
				reply_markup: { inline_keyboard: inlineKeyboard }
			});
			if (!r.ok) {
				console.error(`[notify] 用户推送失败 bind=${bind.bindId} status=${r.status} ${r.description}`);
				if (this.isPermanentFailure(r.status, r.description)) {
					await this.markFail(c, bind, r.status, r.description);
				}
			} else {
				await this.markOk(c, bind);
			}
		} catch (e) {
			console.error('[notify] 用户推送异常:', e.message);
		}
	}
};

export default notifyBindService;
