import orm from '../entity/orm';
import email from '../entity/email';
import account from '../entity/account';
import { star } from '../entity/star';
import settingService from './setting-service';
import userService from './user-service';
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

// 红尘整合第 4 批：Telegram 管理员层（参考 kxx4988/cloud-mail-hongchen，MIT；按本 fork 结构重写）
// 只做管理员站点 bot：推送细化开关、群发、命令查询、TG 内回复。不做用户级 notify_bind。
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

	// 推送分类：规则执行后调用，emailRow 已带 folder/isDel/status 最新值
	shouldPush(setting, emailRow) {
		if (setting.tgBotStatus !== settingConst.tgBotStatus.OPEN) return false;
		if (!setting.tgBotToken || !chatIdsOf(setting).length) return false;
		if (emailRow.isDel === isDel.DELETE) return false; // 被规则删除不推送
		if (emailRow.status === emailConst.status.NOONE) return setting.tgPushNoone === 1;
		if (emailRow.folder === emailConst.folder.SPAM) return setting.tgPushSpam === 1;
		return setting.tgPushNormal === 1;
	},

	async getEmailContent(c, params) {

		const { token } = params

		const result = await jwtUtils.verifyToken(c, token);

		if (!result) {
			return emailTextTemplate('Access denied')
		}

		const emailRow = await orm(c).select().from(email).where(eq(email.emailId, result.emailId)).get();

		if (emailRow) {

			if (emailRow.content) {
				// Telegram 网页预览：外链图改成 /proxy?url=，避免暴露打开者 IP。
				const html = await proxyService.rewriteHtml(c, emailRow.content, emailRow.emailId);
				return emailHtmlTemplate(html || '')
			} else {
				return emailTextTemplate(emailRow.text || '')
			}

		} else {
			return emailTextTemplate('The email does not exist')
		}

	},

	async sendEmailToBot(c, emailRow) {

		const setting = await settingService.query(c);
		if (!this.shouldPush(setting, emailRow)) return;
		const { tgBotToken, customDomain, tgMsgTo, tgMsgFrom, tgMsgText } = setting;

		const jwtToken = await jwtUtils.generateToken(c, { emailId: emailRow.emailId })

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
			} catch (e) {
				console.error(`转发 Telegram 失败:`, e.message);
			}
		}));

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
		let origin;
		try { origin = new URL(String(params?.origin || '')); } catch { throw new BizError('origin 不合法'); }
		if (origin.protocol !== 'https:') throw new BizError('webhook 必须使用 https 域名');
		const domains = (Array.isArray(c.env.domain) ? c.env.domain : JSON.parse(c.env.domain || '[]')).map(d => String(d).toLowerCase());
		const host = origin.hostname.toLowerCase();
		const allowed = domains.some(d => host === d || host.endsWith('.' + d)) || host.endsWith('.workers.dev');
		if (!allowed) throw new BizError('webhook 域名不在本站域名列表内');

		const secret = setting.tgWebhookSecret || [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
		const url = `${origin.origin}/api/telegram/webhook`;
		await this.tgApi(setting.tgBotToken, 'setWebhook', {
			url,
			secret_token: secret,
			allowed_updates: ['message', 'callback_query']
		});
		await this.tgApi(setting.tgBotToken, 'setMyCommands', {
			commands: [
				{ command: 'start', description: '开始/帮助' },
				{ command: 'inbox', description: '收件箱' },
				{ command: 'sent', description: '已发送' },
				{ command: 'star', description: '星标邮件' },
				{ command: 'spam', description: '垃圾邮件' },
				{ command: 'noone', description: '无人收件' },
				{ command: 'deleted', description: '回收站' },
				{ command: 'more', description: '下一页' },
				{ command: 'webmail', description: '网页版邮箱' },
				{ command: 'cancel', description: '取消回复' }
			]
		});
		await settingService.set(c, { tgWebhookSecret: secret, tgWebhookUrl: url });
		return { webhookUrl: url };
	},

	async uninstallWebhook(c) {
		const setting = await settingService.query(c);
		if (!setting.tgBotToken) throw new BizError('请先保存 Bot Token');
		await this.tgApi(setting.tgBotToken, 'deleteWebhook');
		await settingService.set(c, { tgWebhookUrl: '' });
		return { webhookUrl: '' };
	},

	// ---- webhook 命令处理 ----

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
			if (update.callback_query) {
				const chatId = String(update.callback_query.message?.chat?.id || '');
				if (!bound.has(chatId)) return { ok: true, status: 200 }; // 非绑定 chat 静默忽略
				await this.onCallback(c, setting, chatId, update.callback_query);
			} else if (update.message) {
				const chatId = String(update.message.chat?.id || '');
				if (!bound.has(chatId)) return { ok: true, status: 200 };
				await this.onMessage(c, setting, chatId, update.message);
			}
		} catch (e) {
			console.error('Telegram webhook 处理异常:', e.message);
		}
		return { ok: true, status: 200 };
	},

	async reply(c, setting, chatId, text, extra = {}) {
		await this.tgApi(setting.tgBotToken, 'sendMessage', {
			chat_id: chatId, parse_mode: 'HTML', disable_web_page_preview: true, text, ...extra
		}).catch(e => console.error('Telegram 回复失败:', e.message));
	},

	webmailUrl(setting) {
		if (setting.tgWebhookUrl) {
			try { return new URL(setting.tgWebhookUrl).origin; } catch { /* ignore */ }
		}
		return setting.customDomain ? domainUtils.toOssDomain(setting.customDomain) : '';
	},

	async onMessage(c, setting, chatId, message) {
		const text = String(message.text || '').trim();
		if (text.startsWith('/')) {
			const cmd = text.split(/\s+/)[0].replace(/@\w+$/, '').toLowerCase();
			if (cmd === '/start' || cmd === '/help') {
				await this.reply(c, setting, chatId,
					'驰骋邮箱管理员 bot\n/inbox 收件箱\n/sent 已发送\n/star 星标邮件\n/spam 垃圾邮件\n/noone 无人收件\n/deleted 回收站\n/more 下一页\n/webmail 网页版\n/cancel 取消回复');
			} else if (cmd === '/webmail') {
				const url = this.webmailUrl(setting);
				await this.reply(c, setting, chatId, url ? `网页版邮箱：${esc(url)}` : '未配置网页版域名');
			} else if (cmd === '/cancel') {
				await c.env.kv.delete(`tg:reply:${chatId}`);
				await this.reply(c, setting, chatId, '已取消回复');
			} else if (cmd === '/more') {
				const state = await c.env.kv.get(`tg:list:${chatId}`, { type: 'json' });
				if (!state) { await this.reply(c, setting, chatId, '没有可翻页的列表，先发 /inbox'); return; }
				await this.sendList(c, setting, chatId, state.kind, state.offset);
			} else if (LIST_KINDS[cmd.slice(1)] || cmd === '/star') {
				await this.sendList(c, setting, chatId, cmd.slice(1), 0);
			} else {
				await this.reply(c, setting, chatId, '未知命令，发 /start 看帮助');
			}
			return;
		}
		// 普通文本：若有待回复邮件则作为回复内容发送
		const pendingId = await c.env.kv.get(`tg:reply:${chatId}`);
		if (pendingId && text) {
			await c.env.kv.delete(`tg:reply:${chatId}`);
			await this.sendReply(c, setting, chatId, Number(pendingId), text);
		}
	},

	async onCallback(c, setting, chatId, query) {
		const data = String(query.data || '');
		await this.tgApi(setting.tgBotToken, 'answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});
		if (data.startsWith('view:')) {
			await this.sendDetail(c, setting, chatId, Number(data.slice(5)));
		} else if (data.startsWith('list:')) {
			const [, kind, offset] = data.split(':');
			await this.sendList(c, setting, chatId, kind, Number(offset) || 0);
		} else if (data.startsWith('restore:')) {
			const emailId = Number(data.slice(8));
			const row = await orm(c).select({ userId: email.userId }).from(email).where(eq(email.emailId, emailId)).get();
			if (!row) { await this.reply(c, setting, chatId, '邮件不存在'); return; }
			const { default: emailService } = await import('./email-service');
			const count = await emailService.recycleRestore(c, { emailIds: [emailId] }, row.userId);
			await this.reply(c, setting, chatId, count ? '已恢复到原文件夹 ✅' : '恢复失败（可能已不在回收站）');
		} else if (data.startsWith('reply:')) {
			const emailId = Number(data.slice(6));
			await c.env.kv.put(`tg:reply:${chatId}`, String(emailId), { expirationTtl: 3600 });
			await this.reply(c, setting, chatId, '请直接发送回复内容（发 /cancel 取消）', {
				reply_markup: { force_reply: true }
			});
		}
	},

	async queryList(c, kind, offset) {
		if (kind === 'star') {
			const rows = await orm(c).select({ emailId: star.emailId }).from(star)
				.orderBy(desc(star.starId)).limit(200).all();
			const ids = [...new Set(rows.map(r => r.emailId))];
			if (!ids.length) return [];
			const mails = await orm(c).select().from(email)
				.where(and(inArray(email.emailId, ids), eq(email.isDel, isDel.NORMAL)))
				.orderBy(desc(email.emailId)).all();
			return mails.slice(offset, offset + PAGE_SIZE + 1);
		}
		const def = LIST_KINDS[kind];
		if (!def) return [];
		return orm(c).select().from(email).where(def.cond())
			.orderBy(desc(email.emailId)).limit(PAGE_SIZE + 1).offset(offset).all();
	},

	async sendList(c, setting, chatId, kind, offset) {
		const label = kind === 'star' ? '星标邮件' : (LIST_KINDS[kind]?.label || kind);
		const rows = await this.queryList(c, kind, offset);
		const page = rows.slice(0, PAGE_SIZE);
		const hasMore = rows.length > PAGE_SIZE;
		await c.env.kv.put(`tg:list:${chatId}`, JSON.stringify({ kind, offset: offset + PAGE_SIZE }), { expirationTtl: 3600 });
		if (!page.length) {
			await this.reply(c, setting, chatId, `${label}：暂无邮件`);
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
		await this.reply(c, setting, chatId, `<b>${label}</b>\n\n${lines.join('\n\n')}`, {
			reply_markup: { inline_keyboard: keyboard }
		});
	},

	async sendDetail(c, setting, chatId, emailId) {
		const row = await orm(c).select().from(email).where(eq(email.emailId, emailId)).get();
		if (!row) { await this.reply(c, setting, chatId, '邮件不存在'); return; }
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
		const url = this.webmailUrl(setting);
		if (url) keyboard.push([{ text: '网页版打开', url }]);
		await this.reply(c, setting, chatId, lines.join('\n'), {
			reply_markup: keyboard.length ? { inline_keyboard: keyboard } : undefined
		});
	},

	// TG 内回复：发件账号优先匹配被回复邮件收件域名下的管理员账号，走现有发信链路（Resend）
	async sendReply(c, setting, chatId, emailId, text) {
		const row = await orm(c).select().from(email).where(eq(email.emailId, emailId)).get();
		if (!row || row.type !== emailConst.type.RECEIVE) {
			await this.reply(c, setting, chatId, '原邮件不存在，回复取消');
			return;
		}
		const admin = await userService.selectByEmail(c, c.env.admin);
		if (!admin) { await this.reply(c, setting, chatId, '管理员账号不存在'); return; }
		const accounts = await orm(c).select().from(account)
			.where(and(eq(account.userId, admin.userId), eq(account.isDel, isDel.NORMAL))).all();
		const toDomain = String(row.toEmail || '').split('@')[1]?.toLowerCase();
		const sender = accounts.find(a => a.email.split('@')[1]?.toLowerCase() === toDomain)
			|| accounts.find(a => a.accountId === row.accountId)
			|| accounts[0];
		if (!sender) { await this.reply(c, setting, chatId, '没有可用的发件账号'); return; }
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
			}, admin.userId);
			await this.reply(c, setting, chatId, `已用 ${esc(sender.email)} 回复 ${esc(row.sendEmail)} ✅`);
		} catch (e) {
			await this.reply(c, setting, chatId, `回复失败：${esc(e.message)}`);
		}
	}

}

export default telegramService
