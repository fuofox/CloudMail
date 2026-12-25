import orm from '../entity/orm';
import email from '../entity/email';
import account from '../entity/account';
import { star } from '../entity/star';
import settingService, { isMaskedValue } from './setting-service';
import userService from './user-service';
import { findEnvAdminUser } from './env-admin';
import notifyBindService, { USER_TG_COMMANDS, decryptToken, userWebhookSecret, validateWebhookOrigin } from './notify-bind-service';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
dayjs.extend(utc);
dayjs.extend(timezone);
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import jwtUtils from '../utils/jwt-utils';
import emailMsgTemplate from '../template/email-msg';
import emailTextTemplate from '../template/email-text';
import emailHtmlTemplate from '../template/email-html';
import domainUtils from "../utils/domain-uitls";
import proxyService from './proxy-service';
import BizError from '../error/biz-error';
import { emailConst, isDel, settingConst } from '../const/entity-const';
import { clientIp, ipKey, assertCooldown } from '../utils/rate-limit';

// 红尘整合第 4 批：Telegram 管理员层（参考 kxx4988/cloud-mail-hongchen，MIT；按本 fork 结构重写）
// 批次 B：用户级绑定（notify_bind）共用同一套命令逻辑，靠 ctx 区分作用域：
// - 管理员 bot ctx.userId=null：全站查询，含 /noone。
// - 用户 bot ctx.userId=绑定用户：所有查询/详情/恢复/回复强制 eq(email.userId)，无 /noone
//   （管理员本人绑定用户 bot 时同样只查自己账号，全站查询走管理员 bot）。
// 未配置 token/chat 时全部静默禁用，不影响邮局其余功能。

const PAGE_SIZE = 8;

const LIST_KINDS = {
	inbox: { label: '收件箱', cond: () => and(eq(email.type, emailConst.type.RECEIVE), eq(email.status, emailConst.status.RECEIVE), eq(email.folder, emailConst.folder.INBOX), eq(email.isDel, isDel.NORMAL)) },
	sent: { label: '已发送', cond: () => and(eq(email.type, emailConst.type.SEND), eq(email.isDel, isDel.NORMAL)) },
	spam: { label: '垃圾邮件', cond: () => and(eq(email.type, emailConst.type.RECEIVE), eq(email.folder, emailConst.folder.SPAM), eq(email.isDel, isDel.NORMAL)) },
	noone: { label: '无人收件', cond: () => and(eq(email.status, emailConst.status.NOONE), eq(email.isDel, isDel.NORMAL)) },
	// 红尘整合第 6 批：/deleted 列回收站（排除保存中中间态），详情可恢复
	deleted: { label: '回收站', cond: () => and(eq(email.isDel, isDel.DELETE), ne(email.status, emailConst.status.SAVING)) },
};

function esc(s) {
	return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function chatIdsOf(setting) {
	return String(setting.tgChatId || '').split(',').map(s => s.trim()).filter(Boolean);
}

function timingSafeEqual(a, b) {
	const x = String(a || ''), y = String(b || '');
	if (x.length !== y.length || !x.length) return false;
	let diff = 0;
	for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
	return diff === 0;
}

const telegramService = {

	async tgApi(token, method, payload) {
		const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(payload || {})
		});
		const data = await res.json().catch(() => ({}));
		if (!res.ok || data.ok === false) {
			throw new BizError(`Telegram ${method} 失败: ${data.description || res.status}`);
		}
		return data.result;
	},

	// 管理员推送分类：规则执行后调用，emailRow 已带 folder/isDel/status 最新值
	shouldPush(setting, emailRow) {
		if (setting.tgBotStatus !== settingConst.tgBotStatus.OPEN) return false;
		if (!setting.tgBotToken || !chatIdsOf(setting).length) return false;
		if (emailRow.isDel === isDel.DELETE) return false; // 被规则删除不推送
		if (emailRow.status === emailConst.status.NOONE) return setting.tgPushNoone === 1;
		if (emailRow.folder === emailConst.folder.SPAM) return setting.tgPushSpam === 1;
		return setting.tgPushNormal === 1;
	},

	async getEmailContent(c, params, nonce = '') {

		const { token } = params

		// D4：查看链接短期 exp + scope 校验（旧无 scope/无 exp 链接一律失效）
		const result = await jwtUtils.verifyToken(c, token);

		if (!result || result.scope !== 'tg-view' || !result.exp || !result.emailId) {
			return emailTextTemplate('Access denied', nonce)
		}

		const emailRow = await orm(c).select().from(email).where(eq(email.emailId, result.emailId)).get();

		// D4：归属校验——用户 bot 链接只看本人邮件；管理员 bot 链接 scope=admin
		// 可看全站（含无人收件）；已删除（回收站）邮件不经链接查看。
		if (!emailRow || emailRow.isDel === isDel.DELETE
			|| (result.aud !== 'admin' && Number(emailRow.userId) !== Number(result.userId))) {
			return emailTextTemplate('The email does not exist', nonce)
		}

		if (emailRow.content) {
			// Telegram 网页预览：外链图改成 /proxy?url=，避免暴露打开者 IP。
			const html = await proxyService.rewriteHtml(c, emailRow.content, emailRow.emailId);
			return emailHtmlTemplate(html || '', nonce)
		}
		return emailTextTemplate(emailRow.text || '', nonce)

	},

	// D4：签发 TG 查看链接 token（2 小时有效，带 scope 与归属）
	async viewToken(c, emailRow, aud) {
		return jwtUtils.generateToken(c, {
			scope: 'tg-view', emailId: emailRow.emailId,
			userId: emailRow.userId || 0, aud: aud || 'user'
		}, 2 * 3600);
	},

	// 推送编排（触发点不变：收信规则执行后）：管理员推送与用户推送按各自开关独立判断；
	// 同 chat 去重——管理员 bot 本封已成功推送的 chat，用户绑定同 chat 时跳过，只推一次。
	async sendEmailToBot(c, emailRow) {

		const setting = await settingService.query(c);
		const adminSentChats = new Set();

		if (this.shouldPush(setting, emailRow)) {
			const { tgBotToken, customDomain, tgMsgTo, tgMsgFrom, tgMsgText } = setting;

			const jwtToken = await this.viewToken(c, emailRow, 'admin')

			const webAppUrl = customDomain ? `${domainUtils.toOssDomain(customDomain)}/api/telegram/getEmail/${jwtToken}` : 'https://www.cloudflare.com/404'
			const inlineKeyboard = [
				[
					{
						text: 'View',
						web_app: { url: webAppUrl }
					},
					{
						text: '详情',
						callback_data: `view:${emailRow.emailId}`
					}
				]
			];

			if (emailRow.code) {
				inlineKeyboard.push([
					{
						text: emailRow.code,
						copy_text: { text: emailRow.code }
					}
				]);
			}

			await Promise.all(chatIdsOf(setting).map(async chatId => {
				try {
					await this.tgApi(tgBotToken, 'sendMessage', {
						chat_id: chatId,
						parse_mode: 'HTML',
						text: emailMsgTemplate(emailRow, tgMsgTo, tgMsgFrom, tgMsgText),
						reply_markup: { inline_keyboard: inlineKeyboard }
					});
					adminSentChats.add(String(chatId));
				} catch (e) {
					console.error(`转发 Telegram 失败:`, e.message);
				}
			}));
		}

		// 批次 B：用户级推送（未绑定/已停用/开关关时静默跳过，零影响）
		await notifyBindService.pushToUser(c, emailRow, setting, adminSentChats);

	},

	// ---- 管理员接口（系统设置，需 setting 权限） ----

	async adminStatus(c) {
		const setting = await settingService.query(c);
		const status = {
			configured: !!setting.tgBotToken,
			chatIds: chatIdsOf(setting),
			webhookUrl: setting.tgWebhookUrl || '',
			webhookInstalled: !!setting.tgWebhookUrl,
			botUsername: '',
			pendingUpdateCount: null,
			lastError: ''
		};
		if (setting.tgBotToken) {
			try {
				const me = await this.tgApi(setting.tgBotToken, 'getMe');
				status.botUsername = me.username || '';
				const info = await this.tgApi(setting.tgBotToken, 'getWebhookInfo');
				status.pendingUpdateCount = info.pending_update_count ?? null;
				status.lastError = info.last_error_message || '';
				if (info.url) status.webhookUrl = info.url;
			} catch (e) {
				status.lastError = e.message;
			}
		}
		return status;
	},

	// 自动探测 Chat ID：先给 bot 发一条消息，再从 getUpdates 读最近一条
	async detectChatId(c) {
		await assertCooldown(c, ipKey('tg-admin-detect', clientIp(c)), 10, '探测过于频繁，请 10 秒后再试');
		const setting = await settingService.query(c);
		if (!setting.tgBotToken) throw new BizError('请先保存 Bot Token');
		if (setting.tgWebhookUrl) throw new BizError('已安装 webhook，无法用 getUpdates 探测；请手动填写 Chat ID，或先卸载 webhook');
		const updates = await this.tgApi(setting.tgBotToken, 'getUpdates', { limit: 20, allowed_updates: ['message'] });
		for (let i = updates.length - 1; i >= 0; i--) {
			const msg = updates[i].message;
			if (msg?.chat?.id) {
				return { chatId: String(msg.chat.id), name: msg.chat.first_name || msg.chat.title || '' };
			}
		}
		throw new BizError('未探测到消息：请先在 Telegram 里给你的 bot 发一条消息，再点探测');
	},

	async testSend(c) {
		await assertCooldown(c, ipKey('tg-admin-test', clientIp(c)), 10, '测试消息发送过于频繁，请 10 秒后再试');
		const setting = await settingService.query(c);
		if (!setting.tgBotToken) throw new BizError('请先保存 Bot Token');
		const ids = chatIdsOf(setting);
		if (!ids.length) throw new BizError('请先填写 Chat ID');
		let ok = 0;
		for (const chatId of ids) {
			await this.tgApi(setting.tgBotToken, 'sendMessage', { chat_id: chatId, text: '驰骋邮箱 Telegram 绑定测试成功 ✅' });
			ok++;
		}
		return { sent: ok };
	},

	async broadcast(c, params) {
		await assertCooldown(c, ipKey('tg-admin-broadcast', clientIp(c)), 30, '公告发送过于频繁，请 30 秒后再试');
		const setting = await settingService.query(c);
		if (!setting.tgBotToken) throw new BizError('请先保存 Bot Token');
		const ids = chatIdsOf(setting);
		if (!ids.length) throw new BizError('请先填写 Chat ID');
		const text = String(params?.text || '').trim().slice(0, 4000);
		if (!text) throw new BizError('公告内容不能为空');
		let ok = 0;
		for (const chatId of ids) {
			await this.tgApi(setting.tgBotToken, 'sendMessage', { chat_id: chatId, text: `📢 ${text}` });
			ok++;
		}
		return { sent: ok };
	},

	async installWebhook(c, params) {
		const setting = await settingService.query(c);
		if (!setting.tgBotToken) throw new BizError('请先保存 Bot Token');
		const origin = validateWebhookOrigin(c, params?.origin);

		// D2：存量 secret 若为掩码形态（曾被整包回写覆盖）或弱值（<32 位），强制重生成
		const existing = String(setting.tgWebhookSecret || '');
		const secret = (existing && !isMaskedValue(existing) && existing.length >= 32)
			? existing
			: [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
		const url = `${origin}/api/telegram/webhook`;
		await this.tgApi(setting.tgBotToken, 'setWebhook', {
			url,
			secret_token: secret,
			allowed_updates: ['message', 'callback_query']
		});
		await this.tgApi(setting.tgBotToken, 'setMyCommands', {
			commands: [
				...USER_TG_COMMANDS.slice(0, 5),
				{ command: 'noone', description: '无人收件' },
				...USER_TG_COMMANDS.slice(5)
			]
		});
		await settingService.set(c, { tgWebhookSecret: secret, tgWebhookUrl: url }, { internal: true });
		return { webhookUrl: url };
	},

	async uninstallWebhook(c) {
		const setting = await settingService.query(c);
		if (!setting.tgBotToken) throw new BizError('请先保存 Bot Token');
		await this.tgApi(setting.tgBotToken, 'deleteWebhook');
		await settingService.set(c, { tgWebhookUrl: '' }, { internal: true });
		return { webhookUrl: '' };
	},

	// ---- webhook 命令处理（管理员 bot / 用户 bot 共用，ctx 定作用域） ----

	adminCtx(setting, chatId) {
		return {
			token: setting.tgBotToken,
			chatId,
			userId: null, // null = 全站（仅管理员 bot）
			webmailUrl: this.webmailUrl(setting),
			kvPrefix: `tg:${chatId}` // 与批次 B 之前的键名兼容：tg:list:<chat> / tg:reply:<chat> 见下方拼接
		};
	},

	webmailUrl(setting) {
		if (setting.tgWebhookUrl) {
			try { return new URL(setting.tgWebhookUrl).origin; } catch { /* ignore */ }
		}
		return setting.customDomain ? domainUtils.toOssDomain(setting.customDomain) : '';
	},

	async handleWebhook(c) {
		const setting = await settingService.query(c);
		// 未安装（无 secret）或 secret 不匹配：一律拒绝，不泄露信息
		if (!setting.tgBotToken || !setting.tgWebhookSecret) return { ok: false, status: 403 };
		const header = c.req.header('x-telegram-bot-api-secret-token') || '';
		if (!timingSafeEqual(header, setting.tgWebhookSecret)) return { ok: false, status: 403 };

		const update = await c.req.json().catch(() => null);
		if (!update) return { ok: true, status: 200 };

		const bound = new Set(chatIdsOf(setting));
		try {
			const chatId = String(update.callback_query?.message?.chat?.id || update.message?.chat?.id || '');
			if (!bound.has(chatId)) return { ok: true, status: 200 }; // 非绑定 chat 静默忽略
			await this.dispatchUpdate(c, this.adminCtx(setting, chatId), update);
		} catch (e) {
			console.error('Telegram webhook 处理异常:', e.message);
		}
		return { ok: true, status: 200 };
	},

	// 批次 B：用户 bot webhook。secret 由 jwt_secret+bindId+token 派生校验；
	// 无/错 secret、绑定不存在、未安装命令一律 403；非绑定 chat 静默忽略。
	async handleUserWebhook(c, bindId) {
		const bind = await notifyBindService.getRowById(c, bindId).catch(() => null);
		if (!bind || bind.cmdInstalled !== 1 || bind.enabled !== 1) return { ok: false, status: 403 }; // B2：禁用/改密吊销后 enabled=0
		const token = await decryptToken(c, bind.botTokenEnc).catch(() => null);
		if (!token) return { ok: false, status: 403 };
		const expected = await userWebhookSecret(c, bind.bindId, token);
		const header = c.req.header('x-telegram-bot-api-secret-token') || '';
		if (!timingSafeEqual(header, expected)) return { ok: false, status: 403 };

		const update = await c.req.json().catch(() => null);
		if (!update) return { ok: true, status: 200 };
		const chatId = String(update.callback_query?.message?.chat?.id || update.message?.chat?.id || '');
		if (chatId !== String(bind.target)) return { ok: true, status: 200 }; // 非绑定 chat 静默忽略

		const setting = await settingService.query(c);
		let webmail = '';
		try { webmail = new URL(bind.cmdWebhookUrl).origin; } catch { webmail = this.webmailUrl(setting); }
		const ctx = {
			token,
			chatId,
			userId: bind.userId, // 强制只查本人账号（管理员本人绑定也一样）
			webmailUrl: webmail,
			kvPrefix: `tg:u:${bind.bindId}`
		};
		try {
			await this.dispatchUpdate(c, ctx, update);
			await notifyBindService.touchCmdUsed(c, bind);
		} catch (e) {
			console.error('Telegram 用户 webhook 处理异常:', e.message);
		}
		return { ok: true, status: 200 };
	},

	async dispatchUpdate(c, ctx, update) {
		if (update.callback_query) {
			await this.onCallback(c, ctx, update.callback_query);
		} else if (update.message) {
			await this.onMessage(c, ctx, update.message);
		}
	},

	kvKey(ctx, kind) {
		// 管理员层历史键：tg:list:<chatId> / tg:reply:<chatId>；用户层：tg:u:<bindId>:list|reply
		return ctx.userId === null ? `tg:${kind}:${ctx.chatId}` : `${ctx.kvPrefix}:${kind}`;
	},

	async reply(c, ctx, text, extra = {}) {
		await this.tgApi(ctx.token, 'sendMessage', {
			chat_id: ctx.chatId, parse_mode: 'HTML', disable_web_page_preview: true, text, ...extra
		}).catch(e => console.error('Telegram 回复失败:', e.message));
	},

	async onMessage(c, ctx, message) {
		const text = String(message.text || '').trim();
		if (text.startsWith('/')) {
			const cmd = text.split(/\s+/)[0].replace(/@\w+$/, '').toLowerCase();
			if (cmd === '/start' || cmd === '/help') {
				await this.reply(c, ctx, ctx.userId === null
					? '驰骋邮箱管理员 bot\n/inbox 收件箱\n/sent 已发送\n/star 星标邮件\n/spam 垃圾邮件\n/noone 无人收件\n/deleted 回收站\n/more 下一页\n/webmail 网页版\n/cancel 取消回复'
					: '驰骋邮箱（只查你自己账号的邮件）\n/inbox 收件箱\n/sent 已发送\n/star 星标邮件\n/spam 垃圾邮件\n/deleted 回收站\n/more 下一页\n/webmail 网页版\n/cancel 取消回复');
			} else if (cmd === '/webmail') {
				await this.reply(c, ctx, ctx.webmailUrl ? `网页版邮箱：${esc(ctx.webmailUrl)}` : '未配置网页版域名');
			} else if (cmd === '/cancel') {
				await c.env.kv.delete(this.kvKey(ctx, 'reply'));
				await this.reply(c, ctx, '已取消回复');
			} else if (cmd === '/more') {
				const state = await c.env.kv.get(this.kvKey(ctx, 'list'), { type: 'json' });
				if (!state) { await this.reply(c, ctx, '没有可翻页的列表，先发 /inbox'); return; }
				await this.sendList(c, ctx, state.kind, state.offset);
			} else if (cmd === '/noone' && ctx.userId !== null) {
				await this.reply(c, ctx, '无人收件是全站数据，普通用户无权限查看（管理员请用管理员 bot 查询）');
			} else if (LIST_KINDS[cmd.slice(1)] || cmd === '/star') {
				await this.sendList(c, ctx, cmd.slice(1), 0);
			} else {
				await this.reply(c, ctx, '未知命令，发 /start 看帮助');
			}
			return;
		}
		// 普通文本：若有待回复邮件则作为回复内容发送
		const pendingId = await c.env.kv.get(this.kvKey(ctx, 'reply'));
		if (pendingId && text) {
			await c.env.kv.delete(this.kvKey(ctx, 'reply'));
			await this.sendReply(c, ctx, Number(pendingId), text);
		}
	},

	// 归属校验：用户 ctx 下非本人邮件一律当不存在（不泄露）
	async ownedEmail(c, ctx, emailId) {
		const row = await orm(c).select().from(email).where(eq(email.emailId, emailId)).get();
		if (!row) return null;
		if (ctx.userId !== null && Number(row.userId) !== Number(ctx.userId)) return null;
		return row;
	},

	async onCallback(c, ctx, query) {
		const data = String(query.data || '');
		await this.tgApi(ctx.token, 'answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});
		if (data.startsWith('view:')) {
			await this.sendDetail(c, ctx, Number(data.slice(5)));
		} else if (data.startsWith('list:')) {
			const [, kind, offset] = data.split(':');
			if (kind === 'noone' && ctx.userId !== null) {
				await this.reply(c, ctx, '无人收件是全站数据，普通用户无权限查看');
				return;
			}
			await this.sendList(c, ctx, kind, Number(offset) || 0);
		} else if (data.startsWith('restore:')) {
			const emailId = Number(data.slice(8));
			const row = await this.ownedEmail(c, ctx, emailId);
			if (!row) { await this.reply(c, ctx, '邮件不存在'); return; }
			const { default: emailService } = await import('./email-service');
			// 管理员 bot 按邮件所属用户恢复；用户 bot 只恢复本人（ownedEmail 已校验）
			const count = await emailService.recycleRestore(c, { emailIds: [emailId] }, row.userId);
			await this.reply(c, ctx, count ? '已恢复到原文件夹 ✅' : '恢复失败（可能已不在回收站）');
		} else if (data.startsWith('reply:')) {
			const emailId = Number(data.slice(6));
			const row = await this.ownedEmail(c, ctx, emailId);
			if (!row || row.type !== emailConst.type.RECEIVE) { await this.reply(c, ctx, '邮件不存在'); return; }
			await c.env.kv.put(this.kvKey(ctx, 'reply'), String(emailId), { expirationTtl: 3600 });
			await this.reply(c, ctx, '请直接发送回复内容（发 /cancel 取消）', {
				reply_markup: { force_reply: true }
			});
		}
	},

	async queryList(c, ctx, kind, offset) {
		const mine = ctx.userId === null ? null : eq(email.userId, ctx.userId);
		if (kind === 'star') {
			const starCond = ctx.userId === null ? undefined : eq(star.userId, ctx.userId);
			const rows = await orm(c).select({ emailId: star.emailId }).from(star)
				.where(starCond)
				.orderBy(desc(star.starId)).limit(200).all();
			const ids = [...new Set(rows.map(r => r.emailId))];
			if (!ids.length) return [];
			const mails = await orm(c).select().from(email)
				.where(and(inArray(email.emailId, ids), eq(email.isDel, isDel.NORMAL), ...(mine ? [mine] : [])))
				.orderBy(desc(email.emailId)).all();
			return mails.slice(offset, offset + PAGE_SIZE + 1);
		}
		if (kind === 'noone' && ctx.userId !== null) return [];
		const def = LIST_KINDS[kind];
		if (!def) return [];
		return orm(c).select().from(email)
			.where(and(def.cond(), ...(mine ? [mine] : [])))
			.orderBy(desc(email.emailId)).limit(PAGE_SIZE + 1).offset(offset).all();
	},

	async sendList(c, ctx, kind, offset) {
		const label = kind === 'star' ? '星标邮件' : (LIST_KINDS[kind]?.label || kind);
		const rows = await this.queryList(c, ctx, kind, offset);
		const page = rows.slice(0, PAGE_SIZE);
		const hasMore = rows.length > PAGE_SIZE;
		await c.env.kv.put(this.kvKey(ctx, 'list'), JSON.stringify({ kind, offset: offset + PAGE_SIZE }), { expirationTtl: 3600 });
		if (!page.length) {
			await this.reply(c, ctx, `${label}：暂无邮件`);
			return;
		}
		const lines = page.map((row, i) => {
			const who = row.type === emailConst.type.SEND ? `→ ${row.toEmail}` : (row.name || row.sendEmail);
			const code = row.code ? ` [验证码 ${esc(row.code)}]` : '';
			const unread = row.unread === emailConst.unread.UNREAD && row.type === emailConst.type.RECEIVE ? '● ' : '';
			return `${offset + i + 1}. ${unread}<b>${esc(row.subject || '(无主题)')}</b>${code}\n${esc(who)} · ${esc(row.createTime || '')}`;
		});
		const keyboard = page.map((row, i) => [{ text: `查看 ${offset + i + 1}`, callback_data: `view:${row.emailId}` }]);
		if (hasMore) keyboard.push([{ text: '下一页 /more', callback_data: `list:${kind}:${offset + PAGE_SIZE}` }]);
		await this.reply(c, ctx, `<b>${label}</b>\n\n${lines.join('\n\n')}`, {
			reply_markup: { inline_keyboard: keyboard }
		});
	},

	async sendDetail(c, ctx, emailId) {
		const row = await this.ownedEmail(c, ctx, emailId);
		if (!row) { await this.reply(c, ctx, '邮件不存在'); return; }
		const body = (row.text || '').trim().slice(0, 3000) || '(无纯文本正文，请在网页版查看)';
		const lines = [
			`<b>${esc(row.subject || '(无主题)')}</b>`,
			`发件：${esc(row.name || '')} &lt;${esc(row.sendEmail || '')}&gt;`,
			`收件：${esc(row.toEmail || '')}`,
			`时间：${esc(row.createTime || '')}`,
			row.code ? `验证码：<code>${esc(row.code)}</code>` : '',
			'',
			esc(body)
		].filter(Boolean);
		const keyboard = [];
		if (row.type === emailConst.type.RECEIVE && row.isDel === isDel.NORMAL) {
			keyboard.push([{ text: '回复', callback_data: `reply:${row.emailId}` }]);
		}
		if (row.isDel === isDel.DELETE && row.status !== emailConst.status.SAVING) {
			keyboard.push([{ text: '恢复到原文件夹', callback_data: `restore:${row.emailId}` }]);
		}
		if (ctx.webmailUrl) keyboard.push([{ text: '网页版打开', url: ctx.webmailUrl }]);
		await this.reply(c, ctx, lines.join('\n'), {
			reply_markup: keyboard.length ? { inline_keyboard: keyboard } : undefined
		});
	},

	// TG 内回复：发件账号优先匹配被回复邮件收件域名，走现有发信链路（Resend）。
	// 管理员 bot 用管理员账号；用户 bot 用绑定用户自己的账号（管理员本人绑定也只用自己账号）。
	async sendReply(c, ctx, emailId, text) {
		const row = await this.ownedEmail(c, ctx, emailId);
		if (!row || row.type !== emailConst.type.RECEIVE) {
			await this.reply(c, ctx, '原邮件不存在，回复取消');
			return;
		}
		let senderUserId = ctx.userId;
		if (senderUserId === null) {
			const admin = await findEnvAdminUser(c);
			if (!admin) { await this.reply(c, ctx, '管理员账号不存在'); return; }
			senderUserId = admin.user_id;
		}
		const accounts = await orm(c).select().from(account)
			.where(and(eq(account.userId, senderUserId), eq(account.isDel, isDel.NORMAL))).all();
		const toDomain = String(row.toEmail || '').split('@')[1]?.toLowerCase();
		const sender = accounts.find(a => a.email.split('@')[1]?.toLowerCase() === toDomain)
			|| accounts.find(a => a.accountId === row.accountId)
			|| accounts[0];
		if (!sender) { await this.reply(c, ctx, '没有可用的发件账号'); return; }
		const subject = /^re:/i.test(row.subject || '') ? row.subject : `Re: ${row.subject || ''}`;
		try {
			const { default: emailService } = await import('./email-service');
			await emailService.send(c, {
				accountId: sender.accountId,
				sendType: 'reply',
				emailId: row.emailId,
				receiveEmail: [row.sendEmail],
				subject,
				text,
				content: `<p>${esc(text).replace(/\n/g, '<br>')}</p>`
			}, senderUserId);
			await this.reply(c, ctx, `已用 ${esc(sender.email)} 回复 ${esc(row.sendEmail)} ✅`);
		} catch (e) {
			await this.reply(c, ctx, `回复失败：${esc(e.message)}`);
		}
	}

}

export default telegramService
