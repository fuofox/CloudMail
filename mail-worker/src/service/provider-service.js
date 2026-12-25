import orm from '../entity/orm';
import setting from '../entity/setting';
import BizError from '../error/biz-error';
import { t } from '../i18n/i18n';
import { PROVIDERS, PROVIDER_KEYS, DEFAULT_ORDER, ProviderError } from '../providers/const';
import resendAdapter from '../providers/resend-adapter';
import plunkAdapter from '../providers/plunk-adapter';
import ahasendAdapter from '../providers/ahasend-adapter';
import { encryptSecret, decryptSecret, maskSecret, isMaskedSecret } from '../utils/secret-crypto';
import roleService from './role-service';
import { sanitizeProviderError } from '../providers/const';
import { sortDomains } from '../utils/domain-sort';
import { isEnvAdminSession } from './env-admin';

// 批次 C：发信渠道聚合（Resend / Plunk / AhaSend 自选）。
// 参考 kxx4988/cloud-mail-hongchen provider-service（MIT）适配重写，差异：
// - 配置存 setting.providers JSON：{version, domains:{域名:{order, channels:
//   {resend/plunk/ahasend:{enabled,dailyCap,monthlyCap,accountId,apiKeyEnc,
//   apiKeyMask}}}}, webhooks:{渠道:{secretEnc,secretMask}}}。
//   API Key / webhook secret 一律 AES-GCM 加密（jwt_secret 派生），接口只回掩码。
// - 旧 setting.resend_tokens 明文在迁移时加密搬入 providers 并清空明文列；
//   聚合关闭时发信仍走 email-service 原 Resend 直连路径（仅 token 来源改为解密）。
// - 额度为本地计数：已发送记录（email 表 send_provider + 收件人数，UTC 日/月）
//   + 测试发信成功数；不含渠道后台其他用途的用量，cap 为本地阈值（0=不限）。
// - 聚合开启且域名有已启用已配置渠道时才走聚合；否则零影响回落原路径。

const adapters = { resend: resendAdapter, plunk: plunkAdapter, ahasend: ahasendAdapter };

function parseProviders(raw) {
	if (!raw) return { version: 1, domains: {}, webhooks: {} };
	if (typeof raw === 'object') {
		return { version: 1, domains: raw.domains || {}, webhooks: raw.webhooks || {} };
	}
	try {
		const parsed = JSON.parse(raw) || {};
		return { version: 1, domains: parsed.domains || {}, webhooks: parsed.webhooks || {} };
	} catch {
		return { version: 1, domains: {}, webhooks: {} };
	}
}

function envDomains(c) {
	let list = c.env.domain;
	if (typeof list === 'string') {
		try { list = JSON.parse(list); } catch { list = []; }
	}
	return sortDomains((Array.isArray(list) ? list : []).map(d => String(d).replace(/^@/, '').toLowerCase()));
}

// 某域名归一化配置（不含明文 Key，只有 configured/mask）
function domainConfig(providers, domain) {
	const stored = parseProviders(providers).domains[String(domain || '').toLowerCase()] || {};
	const orderRaw = Array.isArray(stored.order) ? stored.order.filter(k => PROVIDER_KEYS.includes(k)) : [];
	const order = [...new Set([...orderRaw, ...DEFAULT_ORDER])];
	const channels = {};
	for (const key of PROVIDER_KEYS) {
		const ch = stored.channels?.[key] || {};
		channels[key] = {
			enabled: ch.enabled === undefined ? 1 : (Number(ch.enabled) === 1 ? 1 : 0),
			dailyCap: capValue(ch.dailyCap, PROVIDERS[key].dailyCap),
			monthlyCap: capValue(ch.monthlyCap, PROVIDERS[key].monthlyCap),
			accountId: String(ch.accountId || ''),
			configured: !!ch.apiKeyEnc && (key !== 'ahasend' || !!String(ch.accountId || '').trim()),
			hasKey: !!ch.apiKeyEnc,
			mask: ch.apiKeyMask ? String(ch.apiKeyMask).slice(0, 3) + '******' : ''
		};
	}
	return { order, channels };
}

function capValue(value, fallback) {
	const n = Number(value);
	if (value === undefined || value === null || value === '' || !Number.isFinite(n)) return fallback;
	return Math.max(0, Math.min(1000000, Math.trunc(n)));
}

// 聚合候选：按域名优先级顺序、已启用且已配置的渠道
function candidateChannels(providers, domain) {
	const config = domainConfig(providers, domain);
	return config.order
		.filter(key => config.channels[key].enabled === 1 && config.channels[key].configured)
		.map(key => ({ key, ...config.channels[key] }));
}

async function readSettingRow(c) {
	return orm(c).select().from(setting).get();
}

async function writeProviders(c, providers, aggregationEnabled) {
	const patch = { providers: JSON.stringify(providers), resendTokens: '{}' };
	if (aggregationEnabled !== undefined) {
		patch.aggregationEnabled = Number(aggregationEnabled) === 1 ? 1 : 0;
	}
	await orm(c).update(setting).set(patch).run();
}

const providerService = {
	parseProviders,
	domainConfig,
	candidateChannels,

	// 旧 resend_tokens 明文 → providers 加密迁移（幂等：搬完清空明文列；
	// providers 已有该域名 Resend Key 时以 providers 为准，不被旧明文覆盖，
	// 但旧明文仍清空，避免明文残留。返回是否发生迁移。
	async migrateLegacyResendTokens(c) {
		let row;
		try {
			row = await readSettingRow(c);
		} catch {
			return false; // providers 列尚未建好（forkDB 顺序内）时跳过
		}
		if (!row || row.providers === undefined) return false;
		let legacy = {};
		try { legacy = JSON.parse(row.resendTokens || '{}') || {}; } catch { legacy = {}; }
		const entries = Object.entries(legacy).filter(([, v]) => typeof v === 'string' && v && !isMaskedSecret(v));
		if (entries.length === 0) {
			if (row.resendTokens && row.resendTokens !== '{}') {
				await orm(c).update(setting).set({ resendTokens: '{}' }).run();
				return true;
			}
			return false;
		}
		const providers = parseProviders(row.providers);
		for (const [domain, token] of entries) {
			const key = String(domain).toLowerCase();
			providers.domains[key] = providers.domains[key] || { order: [...DEFAULT_ORDER], channels: {} };
			const channels = providers.domains[key].channels = providers.domains[key].channels || {};
			if (!channels.resend?.apiKeyEnc) {
				channels.resend = {
					...(channels.resend || {}),
					enabled: channels.resend?.enabled ?? 1,
					apiKeyEnc: await encryptSecret(c, token, 'provider-api-key'),
					apiKeyMask: maskSecret(token)
				};
			}
		}
		await writeProviders(c, providers);
		console.log(`[providers] migrated ${entries.length} legacy resend token(s) to encrypted storage`);
		return true;
	},

	// 兼容旧 setting/set 的 resendTokens 字段（旧前端缓存/旧 API 调用）：
	// 掩码值忽略、空值删 Key、明文加密写入 providers，永不回写明文列。
	async applyLegacyResendTokens(c, resendTokens) {
		if (!resendTokens || typeof resendTokens !== 'object') return;
		const row = await readSettingRow(c);
		const providers = parseProviders(row.providers);
		let changed = false;
		for (const [domain, value] of Object.entries(resendTokens)) {
			if (typeof value !== 'string' || isMaskedSecret(value)) continue;
			const key = String(domain).toLowerCase();
			providers.domains[key] = providers.domains[key] || { order: [...DEFAULT_ORDER], channels: {} };
			const channels = providers.domains[key].channels = providers.domains[key].channels || {};
			if (!value) {
				if (channels.resend?.apiKeyEnc) {
					delete channels.resend.apiKeyEnc;
					delete channels.resend.apiKeyMask;
					changed = true;
				}
			} else {
				channels.resend = {
					...(channels.resend || {}),
					enabled: channels.resend?.enabled ?? 1,
					apiKeyEnc: await encryptSecret(c, value, 'provider-api-key'),
					apiKeyMask: maskSecret(value)
				};
				changed = true;
			}
		}
		if (changed) await writeProviders(c, providers);
	},

	// 解密某域名某渠道 Key（内部发信用，永不下发前端）
	async getApiKey(c, providers, domain, provider) {
		const stored = parseProviders(providers).domains[String(domain).toLowerCase()]?.channels?.[provider];
		if (!stored?.apiKeyEnc) return null;
		try {
			return await decryptSecret(c, stored.apiKeyEnc, 'provider-api-key');
		} catch {
			throw new BizError(t('providerKeyDecryptFail'));
		}
	},

	// D3：返回 {secret} / {unconfigured:true} / {decryptFailed:true}，
	// 调用方 fail-closed（解密失败与未配置都拒绝，不再降级不验签）
	async getWebhookSecret(c, provider) {
		const row = await readSettingRow(c);
		const stored = parseProviders(row.providers).webhooks?.[provider];
		if (!stored?.secretEnc) return { unconfigured: true };
		try {
			return { secret: await decryptSecret(c, stored.secretEnc, 'provider-webhook-secret') };
		} catch {
			return { decryptFailed: true };
		}
	},

	// 本地额度计数：email 已发送记录收件人数（recipient+cc+bcc，UTC 日/月）
	// + 测试发信成功数。旧记录 send_provider 为空且有 resend_email_id 按 Resend 计。
	async usage(c, domain) {
		const result = {};
		for (const key of PROVIDER_KEYS) result[key] = { dayUsed: 0, monthUsed: 0 };
		const dayStart = new Date();
		dayStart.setUTCHours(0, 0, 0, 0);
		const monthStart = new Date(Date.UTC(dayStart.getUTCFullYear(), dayStart.getUTCMonth(), 1));
		const fmt = d => d.toISOString().slice(0, 19).replace('T', ' ');
		try {
			const rows = await c.env.db.prepare(`
				SELECT CASE WHEN send_provider IS NOT NULL AND send_provider <> '' THEN send_provider
				            WHEN resend_email_id IS NOT NULL AND resend_email_id <> '' THEN 'resend' END AS provider,
				       SUM(CASE WHEN create_time >= ? THEN recipients ELSE 0 END) AS day_used,
				       SUM(recipients) AS month_used
				FROM (
					SELECT send_provider, resend_email_id, create_time,
					       COALESCE(json_array_length(recipient),0) + COALESCE(json_array_length(cc),0)
					         + COALESCE(json_array_length(bcc),0) AS recipients
					FROM email
					WHERE type = 1 AND create_time >= ?
					  AND lower(substr(send_email, instr(send_email,'@')+1)) = ?
				)
				WHERE provider IN ('resend','plunk','ahasend')
				GROUP BY provider
			`).bind(fmt(dayStart), fmt(monthStart), String(domain).toLowerCase()).all();
			for (const row of rows.results || []) {
				if (result[row.provider]) {
					result[row.provider].dayUsed = Number(row.day_used) || 0;
					result[row.provider].monthUsed = Number(row.month_used) || 0;
				}
			}
			const testRows = await c.env.db.prepare(`
				SELECT provider,
				       SUM(CASE WHEN create_time >= ? THEN recipient_count ELSE 0 END) AS day_used,
				       SUM(recipient_count) AS month_used
				FROM provider_send_log
				WHERE kind = 'test' AND status = 'success' AND create_time >= ? AND domain = ?
				GROUP BY provider
			`).bind(fmt(dayStart), fmt(monthStart), String(domain).toLowerCase()).all();
			for (const row of testRows.results || []) {
				if (result[row.provider]) {
					result[row.provider].dayUsed += Number(row.day_used) || 0;
					result[row.provider].monthUsed += Number(row.month_used) || 0;
				}
			}
		} catch (e) {
			console.warn(`[providers] usage query failed: ${e.message}`);
		}
		return result;
	},

	async logAttempt(c, entry) {
		try {
			await c.env.db.prepare(`
				INSERT INTO provider_send_log
					(domain, provider, kind, status, recipient_count, provider_message_id, email_id, error)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?)
			`).bind(
				String(entry.domain || ''), entry.provider, entry.kind || 'attempt', entry.status,
				Number(entry.recipientCount) || 0, entry.providerMessageId || null,
				entry.emailId || null, entry.error ? sanitizeProviderError(entry.error) : null
			).run();
		} catch (e) {
			console.warn(`[providers] log failed: ${e.message}`);
		}
		console.log(`[providers] ${entry.kind || 'attempt'} domain=${entry.domain} provider=${entry.provider} status=${entry.status}${entry.error ? ' error=' + sanitizeProviderError(entry.error) : ''}`);
	},

	// 管理员配置视图（掩码 + 额度 + 最近日志，永不含明文/密文）
	async adminConfig(c) {
		await this.migrateLegacyResendTokens(c);
		const row = await readSettingRow(c);
		const providers = parseProviders(row.providers);
		const domains = envDomains(c);
		const domainViews = {};
		for (const domain of domains) {
			const config = domainConfig(providers, domain);
			const usage = await this.usage(c, domain);
			domainViews[domain] = {
				order: config.order,
				channels: Object.fromEntries(PROVIDER_KEYS.map(key => [key, {
					...config.channels[key],
					dayUsed: usage[key].dayUsed,
					monthUsed: usage[key].monthUsed
				}]))
			};
		}
		const webhooks = {};
		for (const key of PROVIDER_KEYS) {
			const stored = providers.webhooks?.[key] || {};
			webhooks[key] = { configured: !!stored.secretEnc, mask: stored.secretMask ? String(stored.secretMask).slice(0, 3) + '******' : '' };
		}
		let logs = [];
		try {
			const rows = await c.env.db.prepare(
				`SELECT log_id, domain, provider, kind, status, recipient_count, error, create_time
				 FROM provider_send_log ORDER BY log_id DESC LIMIT 20`
			).all();
			logs = (rows.results || []).map(r => ({
				logId: r.log_id, domain: r.domain, provider: r.provider, kind: r.kind,
				status: r.status, recipientCount: r.recipient_count, error: r.error,
				createTime: r.create_time
			}));
		} catch { /* 日志表未建时忽略 */ }
		return {
			aggregationEnabled: Number(row.aggregationEnabled) === 1 ? 1 : 0,
			domains: domainViews,
			domainList: domains,
			webhooks,
			logs,
			quotaSource: 'local'
		};
	},

	// 保存管理员配置。apiKey/secret 语义：undefined 或 '' 或掩码 = 不改；
	// null 或 '__CLEAR__' = 清除；其余字符串 = 新值加密保存。
	async saveAdminConfig(c, params) {
		const row = await readSettingRow(c);
		const providers = parseProviders(row.providers);
		const allowedDomains = envDomains(c);

		const applySecret = async (holder, encField, maskField, value, purpose = 'provider-api-key') => {
			if (value === undefined || value === '' || isMaskedSecret(value)) return;
			if (value === null || value === '__CLEAR__') {
				delete holder[encField];
				delete holder[maskField];
				return;
			}
			const plain = String(value).trim();
			if (!plain) return;
			if (plain.length > 512) throw new BizError(t('providerKeyTooLong'));
			holder[encField] = await encryptSecret(c, plain, purpose);
			holder[maskField] = maskSecret(plain);
		};

		if (params.domains && typeof params.domains === 'object') {
			for (const [domainRaw, domainParams] of Object.entries(params.domains)) {
				const domain = String(domainRaw).toLowerCase();
				if (!allowedDomains.includes(domain)) continue;
				const stored = providers.domains[domain] = providers.domains[domain] || { order: [...DEFAULT_ORDER], channels: {} };
				if (Array.isArray(domainParams.order)) {
					const order = [...new Set(domainParams.order.filter(k => PROVIDER_KEYS.includes(k)))];
					stored.order = [...order, ...DEFAULT_ORDER.filter(k => !order.includes(k))];
				}
				stored.channels = stored.channels || {};
				for (const key of PROVIDER_KEYS) {
					const chParams = domainParams.channels?.[key];
					if (!chParams) continue;
					const ch = stored.channels[key] = stored.channels[key] || {};
					if (chParams.enabled !== undefined) ch.enabled = Number(chParams.enabled) === 1 ? 1 : 0;
					if (chParams.dailyCap !== undefined) ch.dailyCap = capValue(chParams.dailyCap, PROVIDERS[key].dailyCap);
					if (chParams.monthlyCap !== undefined) ch.monthlyCap = capValue(chParams.monthlyCap, PROVIDERS[key].monthlyCap);
					if (key === 'ahasend' && chParams.accountId !== undefined) {
						ch.accountId = String(chParams.accountId || '').trim().slice(0, 64);
					}
					await applySecret(ch, 'apiKeyEnc', 'apiKeyMask', chParams.apiKey);
				}
			}
		}

		if (params.webhooks && typeof params.webhooks === 'object') {
			providers.webhooks = providers.webhooks || {};
			for (const key of PROVIDER_KEYS) {
				const whParams = params.webhooks[key];
				if (!whParams) continue;
				const holder = providers.webhooks[key] = providers.webhooks[key] || {};
				await applySecret(holder, 'secretEnc', 'secretMask', whParams.secret, 'provider-webhook-secret');
			}
		}

		await writeProviders(c, providers, params.aggregationEnabled);
		return this.adminConfig(c);
	},

	// 测试发信：绕过聚合、直连指定渠道发一封真实测试信（消耗额度，记日志）。
	async testSend(c, params) {
		const domain = String(params.domain || '').toLowerCase();
		const provider = String(params.provider || '');
		// C8：测试发信只许发给管理员本人（登录账号邮箱），防借渠道 Key 向任意
		// 地址发信/刷额度；from 固定 admin@<域名>，忽略客户端传入。
		const actorEmail = String(c.get?.('user')?.email || '').toLowerCase();
		const to = String(params.to || '').trim().toLowerCase();
		const fromEmail = `admin@${domain}`;
		if (!envDomains(c).includes(domain) || !PROVIDER_KEYS.includes(provider)) {
			throw new BizError(t('providerInvalid'));
		}
		if (!actorEmail || to !== actorEmail) {
			throw new BizError('测试邮件只能发送到管理员本人邮箱', 403);
		}
		const row = await readSettingRow(c);
		const providers = parseProviders(row.providers);
		const config = domainConfig(providers, domain).channels[provider];
		if (!config.configured) throw new BizError(t('providerNotConfigured'));
		// C8：计额度——达到本地日/月上限时测试发信同样拒绝（成功测试计入 usage）
		const usage = await this.usage(c, domain);
		const used = usage[provider] || { dayUsed: 0, monthUsed: 0 };
		if ((config.dailyCap > 0 && used.dayUsed >= config.dailyCap)
			|| (config.monthlyCap > 0 && used.monthUsed >= config.monthlyCap)) {
			throw new BizError('该渠道本地额度已达上限，测试发信已拒绝', 429);
		}
		// C8：banEmail/禁发角色同样约束测试发信
		const actorId = Number(c.get?.('user')?.userId) || 0;
		if (actorId && !isEnvAdminSession(c, c.get?.('user'))) {
			const roleRow = await roleService.selectByUserId(c, actorId).catch(() => null);
			if (roleRow?.sendType === 'ban') throw new BizError(t('bannedSend'), 403);
			if (roleRow && roleService.isBanEmail(roleRow.banEmail || '', to)) {
				throw new BizError(t('bannedSend'), 403);
			}
		}
		const apiKey = await this.getApiKey(c, providers, domain, provider);
		const sendParams = {
			name: '驰骋邮箱',
			accountEmail: fromEmail,
			receiveEmail: [to],
			ccEmail: [], bccEmail: [],
			subject: `[驰骋邮箱] ${PROVIDERS[provider].label} 发信渠道测试`,
			text: `这是驰骋邮箱通过 ${PROVIDERS[provider].label} 渠道（域名 ${domain}）发送的测试邮件。`,
			html: `<p>这是驰骋邮箱通过 <b>${PROVIDERS[provider].label}</b> 渠道（域名 ${domain}）发送的测试邮件。</p>`,
			attachments: [], sendType: 'send', messageId: null
		};
		try {
			const result = await adapters[provider].send({
				apiKey, accountId: config.accountId, sendParams, toBase64: async () => null,
				idempotencyKey: `test-${domain}-${provider}-${Date.now()}`
			});
			await this.logAttempt(c, {
				domain, provider, kind: 'test', status: 'success', recipientCount: 1,
				providerMessageId: result.items[0]?.id || ''
			});
			return { provider, domain, to, id: result.items[0]?.id || '' };
		} catch (e) {
			const clean = sanitizeProviderError(e);
			await this.logAttempt(c, {
				domain, provider, kind: 'test', status: 'failed', recipientCount: 1, error: clean
			});
			throw new BizError(`${PROVIDERS[provider].label}: ${clean}`);
		}
	},

	// 聚合发信（generator，与 email-service 其他渠道同协议 yield {emails}/{error}）。
	// 按域名优先级逐渠道尝试：额度已满/不支持 cc-bcc 跳过，失败自动降级下一渠道，
	// 每次尝试记 provider_send_log。save 由 email-service 注入避免循环依赖。
	async *sendAggregated(c, { domain, providers, separate, sendParams, saveParams, save, toBase64 }) {
		const candidates = candidateChannels(providers, domain);
		if (candidates.length === 0) {
			yield { error: { message: t('noSendProvider') } };
			return;
		}
		if (separate && sendParams.receiveEmail.length > 100) {
			yield { error: { message: t('resendRecipientLimit') } };
			return;
		}
		const usage = await this.usage(c, domain);
		const recipientGroups = separate
			? sendParams.receiveEmail.map(address => [address])
			: [sendParams.receiveEmail];

		for (const receiveEmail of recipientGroups) {
			const groupParams = { ...sendParams, receiveEmail };
			const recipientCount = receiveEmail.length + groupParams.ccEmail.length + groupParams.bccEmail.length;
			const failures = [];
			let delivered = false;
			let unknownOutcome = false;
			// D10：每组一个幂等键（渠道内重试不重复投递）
			const idempotencyKey = `cm-${crypto.randomUUID()}`;

			for (const candidate of candidates) {
				const label = PROVIDERS[candidate.key].label;
				// 本地额度阈值：已用达到 cap 跳过本渠道（cap=0 不限）
				const used = usage[candidate.key];
				if ((candidate.dailyCap > 0 && used.dayUsed >= candidate.dailyCap)
					|| (candidate.monthlyCap > 0 && used.monthUsed >= candidate.monthlyCap)) {
					failures.push(`${label}: 本地额度已达上限`);
					await this.logAttempt(c, {
						domain, provider: candidate.key, status: 'skipped', recipientCount,
						error: `quota cap reached day=${used.dayUsed}/${candidate.dailyCap} month=${used.monthUsed}/${candidate.monthlyCap}`
					});
					continue;
				}
				try {
					const apiKey = await this.getApiKey(c, providers, domain, candidate.key);
					if (!apiKey) throw new ProviderError('API Key 未配置', 'unsupported');
					const result = await adapters[candidate.key].send({
						apiKey, accountId: candidate.accountId, sendParams: groupParams, toBase64,
						idempotencyKey
					});
					const emails = [];
					for (const item of result.items) {
						emails.push(await save({
							...saveParams,
							receiveEmail: item.to,
							providerId: item.id,
							provider: candidate.key,
							// cc/bcc 只记在整封记录上；逐收件人拆分记录时不重复计抄送
							...(item.to.length === receiveEmail.length ? {} : { ccEmail: [], bccEmail: [] })
						}));
					}
					used.dayUsed += recipientCount;
					used.monthUsed += recipientCount;
					await this.logAttempt(c, {
						domain, provider: candidate.key, status: 'success', recipientCount,
						providerMessageId: result.items[0]?.id || '',
						emailId: emails[0]?.emailId || null,
						error: result.partialError || null
					});
					yield { emails };
					delivered = true;
					break;
				} catch (e) {
					const clean = sanitizeProviderError(e);
					failures.push(`${label}: ${clean}`);
					await this.logAttempt(c, {
						domain, provider: candidate.key,
						status: e.kind === 'unsupported' ? 'skipped'
							: e.kind === 'unknown' ? 'unknown' : 'failed',
						recipientCount, error: clean
					});
					// D10：结果未知（网络/超时/5xx，渠道可能已接受）不降级，
					// 防同一封信经下一渠道重复投递；确定未接受才继续降级。
					if (e.kind === 'unknown') { unknownOutcome = true; break; }
				}
			}

			if (!delivered) {
				const suffix = unknownOutcome
					? '（发送结果未知，邮件可能已投递，请勿立即重发，先查发件箱/渠道后台）' : '';
				yield { error: { message: `${t('providerAllFailed')}（${failures.join('；')}）${suffix}`.slice(0, 800) } };
				return;
			}
		}
	}
};

export default providerService;
