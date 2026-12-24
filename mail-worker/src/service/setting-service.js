import KvConst from '../const/kv-const';
import setting from '../entity/setting';
import orm from '../entity/orm';
import {settingConst, verifyRecordType} from '../const/entity-const';
import fileUtils from '../utils/file-utils';
import r2Service from './r2-service';
import constant from '../const/constant';
import BizError from '../error/biz-error';
import {t} from '../i18n/i18n'
import verifyRecordService from './verify-record-service';
import userContext from '../security/user-context';
import domainUtils from '../utils/domain-uitls';
import { dbInit } from '../init/init';
import { CLEAN_SCOPES, normalizeCleanDays, parseCleanExclude } from '../utils/clean-query';
import providerService from './provider-service';
import { encryptSecret, decryptSecret } from '../utils/secret-crypto';
import { actorOf } from './perm-service';

// 批次 A：IMAP/SMTP 网关域名校验（空 = 未配置；只接受裸域名，自动剥协议/端口/路径）
export function normalizeGatewayDomain(value) {
	let v = String(value ?? '').trim().toLowerCase();
	if (!v) return '';
	v = v.replace(/^https?:\/\//, '').split('/')[0].split(':')[0].replace(/\.+$/, '');
	if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(v)) {
		throw new BizError(t('imapGatewayDomainInvalid'));
	}
	return v;
}

function safeEqual(a, b) {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}

function nowUtcStr() {
	return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

// 网关心跳每小时一次；2 小时内有心跳视为在线
export function gatewayOnline(settingRow) {
	const hb = String(settingRow?.imapHbTime || '').trim();
	if (!hb) return false;
	const ts = Date.parse(hb.replace(' ', 'T') + 'Z');
	return Number.isFinite(ts) && Date.now() - ts < 2 * 3600 * 1000;
}

// ---- 安全修复 D5/C3/C4/D2：系统 secret 逐字段加密 + 设置白名单 ----
// secret 字段在 D1 与 KV 中只存 AES-GCM 密文（enc1: 前缀，jwt_secret 派生，
// 与发信渠道 Key 同机制）；运行时 query() 解密到请求内存。存量明文在
// refresh() 时自动迁移加密（双读兼容），已配置项不丢失。
export const SECRET_FIELDS = [
	'secretKey',        // Turnstile secret
	'tgBotToken',       // Telegram bot token
	'tgWebhookSecret',  // Telegram webhook secret
	'googleClientSecret',
	's3AccessKey',
	's3SecretKey',
	'webhookSecret',    // 出站 webhook secret（人类可设）
	'imapHbKey'         // IMAP 网关心跳密钥
];
const ENC_PREFIX = 'enc1:';
// 人类可设密码类 secret：掩码不露任何片段
const HUMAN_SECRET_FIELDS = new Set(['webhookSecret', 'tgWebhookSecret', 'imapHbKey']);

export function isMaskedValue(value) {
	return typeof value === 'string'
		&& (value.includes('******') || value.includes('••••') || /^\*+$/.test(value.trim()));
}

async function encryptField(c, plain, field = 'setting') {
	if (!plain) return plain || '';
	return ENC_PREFIX + await encryptSecret(c, plain, `setting:${field}`);
}

async function decryptField(c, stored, field = 'setting') {
	if (!stored) return stored || '';
	if (!String(stored).startsWith(ENC_PREFIX)) return stored; // 存量明文双读
	try {
		return await decryptSecret(c, String(stored).slice(ENC_PREFIX.length), `setting:${field}`);
	} catch {
		// jwt_secret 变更等导致解密失败：运行时视未配置，密文保留不覆盖
		console.warn('[setting] secret decrypt failed, treated as unconfigured');
		return '';
	}
}

function maskForReturn(field, plain) {
	if (!plain) return '';
	if (HUMAN_SECRET_FIELDS.has(field) || String(plain).length <= 8) return '******';
	return `******${String(plain).slice(-4)}`;
}

// C3：setting:set 字段白名单 + 逐字段校验。未列字段一律剥离
// （providers/aggregationEnabled/imapHb*/linuxdo/github/cleanMigrated/
//  tgWebhookUrl/r2Domain/version/domainList 等不可经此接口写入）。
// type: int01 | int012 | int | float | string | secret | emails | chatIds | list
const FIELD_SPEC = {
	register: 'int01', receive: 'int01', send: 'int01', manyEmail: 'int01',
	addEmail: 'int01', regKey: 'int012', noRecipient: 'int01', loginDomain: 'int01',
	addEmailVerify: 'int012', registerVerify: 'int012', loginVerify: 'int012',
	regVerifyCount: 'int', loginVerifyCount: 'int', addVerifyCount: 'int',
	autoRefresh: 'int', minEmailPrefix: 'int', aiCode: 'int01', syncDelete: 'int01',
	aiSummaryEnabled: 'int01', tempMailEnabled: 'int01', tempMailMax: 'int',
	forwardStatus: 'int01', ruleType: 'int01', tgBotStatus: 'int01',
	tgPushNormal: 'int01', tgPushNoone: 'int01', tgPushSpam: 'int01',
	webhookStatus: 'int01', webhookRetry: 'int', webhookFullPayload: 'int01', googleSwitch: 'int01',
	forcePathStyle: 'int01', notice: 'int01', noticeDuration: 'int',
	noticeOffset: 'int', noticeWidth: 'int', loginOpacity: 'float',
	recycleDays: 'int', autoCleanDays: 'int',
	cleanSentEnabled: 'int01', cleanInboxEnabled: 'int01',
	cleanSpamEnabled: 'int01', cleanNooneEnabled: 'int01',
	cleanSentDays: 'int', cleanInboxDays: 'int', cleanSpamDays: 'int', cleanNooneDays: 'int',
	title: 'string', siteKey: 'string', background: 'string',
	tgChatId: 'chatIds', forwardEmail: 'emails', ruleEmail: 'emails',
	noticeTitle: 'string', noticeContent: 'string', noticeType: 'string',
	noticePosition: 'string', bucket: 'string', region: 'string', endpoint: 'string',
	customDomain: 'string', tgMsgFrom: 'string', tgMsgTo: 'string', tgMsgText: 'string',
	blackSubject: 'string', blackContent: 'string', blackFrom: 'string',
	googleClientId: 'string', webhookUrl: 'string', imapGatewayDomain: 'string',
	cleanSentExclude: 'string', cleanInboxExclude: 'string',
	cleanSpamExclude: 'string', cleanNooneExclude: 'string', autoCleanExclude: 'string',
	emailPrefixFilter: 'list', aiCodeFilter: 'list',
	secretKey: 'secret', tgBotToken: 'secret', tgWebhookSecret: 'secret',
	googleClientSecret: 'secret', s3AccessKey: 'secret', s3SecretKey: 'secret',
	webhookSecret: 'secret'
};

// C3：高危字段仅 env.admin 可改（委托 setting:set 只能改外观/通知等低危项；
// 整包回传未变更的高危值放行，变更才拦截，不破坏现有保存流程）
const HIGH_RISK_FIELDS = new Set([
	'secretKey', 'siteKey', 'tgBotToken', 'tgWebhookSecret', 'tgChatId',
	'googleClientId', 'googleClientSecret', 'googleSwitch',
	's3AccessKey', 's3SecretKey', 'bucket', 'region', 'endpoint', 'forcePathStyle',
	'customDomain', 'webhookUrl', 'webhookSecret', 'webhookStatus', 'webhookFullPayload',
	'forwardEmail', 'forwardStatus', 'ruleEmail', 'ruleType',
	'register', 'regKey', 'noRecipient', 'loginDomain',
	'cleanSentEnabled', 'cleanInboxEnabled', 'cleanSpamEnabled', 'cleanNooneEnabled',
	'cleanSentDays', 'cleanInboxDays', 'cleanSpamDays', 'cleanNooneDays',
	'cleanSentExclude', 'cleanInboxExclude', 'cleanSpamExclude', 'cleanNooneExclude',
	'recycleDays', 'autoCleanDays', 'autoCleanExclude',
	'imapGatewayDomain', 'tempMailEnabled', 'tempMailMax', 'syncDelete'
]);

const STRING_CAPS = {
	title: 64, noticeTitle: 128, noticeContent: 2000, noticeType: 32,
	noticePosition: 32, blackSubject: 2000, blackContent: 2000, blackFrom: 2000,
	siteKey: 256, googleClientId: 256, bucket: 128, region: 64, endpoint: 512,
	customDomain: 512, webhookUrl: 1024, background: 1024,
	tgMsgFrom: 32, tgMsgTo: 32, tgMsgText: 32
};

function validateField(field, value) {
	const type = FIELD_SPEC[field];
	if (type === 'int01') return Number(value) === 1 ? 1 : 0;
	if (type === 'int012') return [0, 1, 2].includes(Number(value)) ? Number(value) : 1;
	if (type === 'int') {
		const n = Math.trunc(Number(value));
		if (!Number.isFinite(n)) throw new BizError(`设置项 ${field} 无效`, 400);
		return n;
	}
	if (type === 'float') {
		const n = Number(value);
		if (!Number.isFinite(n)) throw new BizError(`设置项 ${field} 无效`, 400);
		return Math.max(0, Math.min(1, n));
	}
	if (type === 'emails') {
		const list = String(value ?? '').split(',').map(s => s.trim()).filter(Boolean);
		for (const item of list) {
			if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item)) {
				throw new BizError(`邮箱地址无效: ${item}`, 400);
			}
		}
		return list.join(',');
	}
	if (type === 'chatIds') {
		const list = String(value ?? '').split(',').map(s => s.trim()).filter(Boolean);
		for (const item of list) {
			if (!/^-?\d+$/.test(item)) throw new BizError(`Chat ID 无效: ${item}`, 400);
		}
		return list.join(',');
	}
	if (type === 'list') {
		const list = (Array.isArray(value) ? value : String(value ?? '').split(','))
			.map(s => String(s).trim()).filter(Boolean).slice(0, 100);
		return list.join(',');
	}
	// string / secret
	const cap = STRING_CAPS[field] || 512;
	const v = String(value ?? '');
	if (v.length > cap) throw new BizError(`设置项 ${field} 过长`, 400);
	return v;
}

const settingService = {

	async refresh(c) {
		// 批次 C：旧 resend_tokens 明文加密迁移（幂等，搬完清空明文列）
		await providerService.migrateLegacyResendTokens(c).catch(e =>
			console.warn(`[providers] legacy token migration failed: ${e.message}`));
		const settingRow = await orm(c).select().from(setting).get();
		// D5：secret 字段明文自动迁移加密；KV 只存密文，运行时对象为明文
		const kvSecrets = {};
		const migratePatch = {};
		for (const field of SECRET_FIELDS) {
			const stored = settingRow[field];
			if (stored && !String(stored).startsWith(ENC_PREFIX)) {
				const cipher = await encryptField(c, stored, field);
				migratePatch[field] = cipher;
				kvSecrets[field] = cipher;
				// settingRow[field] 保持明文供运行时使用
			} else {
				settingRow[field] = await decryptField(c, stored, field);
				// D6 双读迁移：旧 v1 密文在 refresh 时重加密为 v2（分钥+AAD）
				if (stored && settingRow[field] && !String(stored).startsWith(ENC_PREFIX + 'v2:')) {
					const cipher = await encryptField(c, settingRow[field], field);
					migratePatch[field] = cipher;
					kvSecrets[field] = cipher;
				} else {
					kvSecrets[field] = stored || '';
				}
			}
		}
		if (Object.keys(migratePatch).length) {
			await orm(c).update(setting).set(migratePatch).run();
			console.log(`[setting] migrated ${Object.keys(migratePatch).length} secret field(s) to encrypted storage`);
		}
		settingRow.resendTokens = {};
		// providers 内含加密 Key：KV 缓存只存密文，发信时解密；setting/query 不下发
		settingRow.providers = providerService.parseProviders(settingRow.providers);
		settingRow.aggregationEnabled = Number(settingRow.aggregationEnabled) === 1 ? 1 : 0;
		settingRow.r2Domain = '';
		// setting 表 100 列触顶：临时邮箱设置存 fork_setting 键值表，合并进缓存对象
		settingRow.tempMailEnabled = 1;
		settingRow.tempMailMax = 10;
		settingRow.webhookFullPayload = 0; // D8 默认最小正文，存 fork_setting
		try {
			const { results } = await c.env.db.prepare(
				`SELECT key, value FROM fork_setting WHERE key IN ('temp_mail_enabled','temp_mail_max','webhook_full_payload')`).all();
			for (const r of results || []) {
				if (r.key === 'temp_mail_enabled') settingRow.tempMailEnabled = Number(r.value) === 1 ? 1 : 0;
				if (r.key === 'temp_mail_max') settingRow.tempMailMax = Math.min(100, Math.max(1, Math.floor(Number(r.value)) || 10));
			if (r.key === 'webhook_full_payload') settingRow.webhookFullPayload = Number(r.value) === 1 ? 1 : 0;
			}
		} catch { /* 表未建时用默认值 */ }
		settingRow.version = constant.SETTING_VERSION;
		// KV 副本：secret 只存密文（非敏感形态），其余同运行时对象
		const kvRow = { ...settingRow, ...kvSecrets };
		await c.env.kv.put(KvConst.SETTING, JSON.stringify(kvRow));
		return this.load(c, settingRow);
	},

	async query(c) {

		const current = c.get?.('setting');
		if (current?.version === constant.SETTING_VERSION) {
			return current;
		}

		const setting = await c.env.kv.get(KvConst.SETTING, { type: 'json' });

		if (setting?.version !== constant.SETTING_VERSION) {
			// C9：迁移只由已鉴权请求或健康路径触发，匿名请求不能驱动 DDL；
			// 有旧缓存时匿名/收信/cron 先用旧配置（不锁死登录与收信），
			// 待管理员登录后完成迁移。无缓存（首装）才直接初始化。
			const path = c.req?.path || '';
			const canMigrate = !setting
				|| !!(c.req && await userContext.getSessionUser(c).catch(() => null));
			if (canMigrate) {
				await dbInit.init(c);
				return this.refresh(c);
			}
			console.warn('[migration] pending: waiting for authenticated request or /health');
		}

		// D5：KV 中 secret 为密文，读出后解密到请求内存
		for (const field of SECRET_FIELDS) {
			setting[field] = await decryptField(c, setting[field], field);
		}
		return this.load(c, setting);
	},

	load(c, setting) {
		let domainList = c.env.domain;

		if (typeof domainList === 'string') {
			try {
				domainList = JSON.parse(domainList)
			} catch (error) {
				throw new BizError(t('notJsonDomain'));
			}
		}

		if (!c.env.domain) {
			throw new BizError(t('noDomainVariable'));
		}

		domainList = domainList.map(item => '@' + item);
		setting.domainList = domainList;

		let projectLink = c.env.project_link;
		if (typeof projectLink === 'string' && projectLink === 'false') {
			projectLink = false
		} else if (projectLink === false) {
			projectLink = false
		} else {
			projectLink = true
		}

		setting.projectLink = projectLink;
		setting.loginVerify ??= settingConst.loginVerify.CLOSE;
		setting.loginVerifyCount ??= 1;

		setting.emailPrefixFilter = String(setting.emailPrefixFilter || '').split(",").filter(Boolean);
		setting.autoRefresh = Number(setting.autoRefresh) === 1 ? 1 : 2; // 1 关闭，2 开启

		c.set?.('setting', setting);
		return setting;
	},

	// C4：setting/query 白名单返回；secret 只回掩码（机器密钥末 4 位、
	// 人类密码类不露片段）+ configured 标记，明文/密文永不下发
	async get(c) {

		const [queried, recordList] = await Promise.all([
			this.query(c),
			verifyRecordService.selectListByIP(c)
		]);

		const pick = [
			'register', 'receive', 'title', 'manyEmail', 'addEmail', 'autoRefresh',
			'addEmailVerify', 'registerVerify', 'regVerifyCount', 'loginVerify',
			'loginVerifyCount', 'addVerifyCount', 'send', 'siteKey', 'regKey',
			'background', 'tgChatId', 'tgBotStatus', 'forwardEmail', 'forwardStatus',
			'ruleEmail', 'ruleType', 'loginOpacity', 'noticeTitle', 'noticeContent',
			'noticeType', 'noticeDuration', 'noticePosition', 'noticeOffset',
			'noticeWidth', 'notice', 'noRecipient', 'loginDomain', 'bucket', 'region',
			'endpoint', 'forcePathStyle', 'customDomain', 'tgMsgFrom', 'tgMsgTo',
			'tgMsgText', 'minEmailPrefix', 'emailPrefixFilter', 'blackSubject',
			'blackContent', 'blackFrom', 'aiCode', 'syncDelete', 'aiCodeFilter',
			'googleClientId', 'googleSwitch', 'webhookUrl', 'webhookStatus',
			'webhookRetry', 'tgPushNormal', 'tgPushNoone', 'tgPushSpam',
			'tgWebhookUrl', 'cleanSentEnabled', 'cleanSentDays', 'cleanSentExclude',
			'cleanInboxEnabled', 'cleanInboxDays', 'cleanInboxExclude',
			'cleanSpamEnabled', 'cleanSpamDays', 'cleanSpamExclude',
			'cleanNooneEnabled', 'cleanNooneDays', 'cleanNooneExclude',
			'recycleDays', 'imapGatewayDomain', 'aiSummaryEnabled',
			'aggregationEnabled', 'tempMailEnabled', 'tempMailMax', 'webhookFullPayload',
			'domainList', 'projectLink'
		];
		const out = {};
		for (const key of pick) out[key] = queried[key];

		for (const field of SECRET_FIELDS) {
			out[field] = maskForReturn(field, queried[field]);
			out[field + 'Configured'] = !!queried[field];
		}
		// 批次 C：resendTokens 为各域名 Resend Key 掩码（兼容旧列表 UI）
		const providers = providerService.parseProviders(queried.providers);
		out.resendTokens = {};
		for (const [domain, cfg] of Object.entries(providers.domains)) {
			const mask = cfg?.channels?.resend?.apiKeyMask;
			if (mask) out.resendTokens[domain] = String(mask).replace(/^(.{3}).*(\*\*\*\*\*\*)$/, '$1$2');
		}
		out.r2Domain = '';
		out.imapGatewayOnline = gatewayOnline(queried);
		out.hasR2 = !!c.env.r2
		out.hasCfEmail = !!c.env.email

		let regVerifyOpen = false
		let addVerifyOpen = false
		let loginVerifyOpen = false
		recordList.forEach(row => {
			if (row.type === verifyRecordType.REG) {
				regVerifyOpen = row.count >= out.regVerifyCount
			}
			if (row.type === verifyRecordType.ADD) {
				addVerifyOpen = row.count >= out.addVerifyCount
			}
			if (row.type === verifyRecordType.LOGIN) {
				loginVerifyOpen = row.count >= out.loginVerifyCount
			}
		})
		out.regVerifyOpen = regVerifyOpen
		out.addVerifyOpen = addVerifyOpen
		out.loginVerifyOpen = loginVerifyOpen

		out.storageType = await r2Service.storageType(c);
		out.attStorageType = await r2Service.attStorageType(c).catch(() => out.storageType);

		return out;
	},

	// C3/D2/D5：白名单 + 逐字段校验 + 高危仅 env.admin + 掩码回写剥离 + secret 加密入库
	// opts.internal：服务端内部调用（如 TG install 生成 webhook secret）绕过高危校验
	async set(c, rawParams, opts = {}) {
		const params = (rawParams && typeof rawParams === 'object') ? rawParams : {};
		const actor = actorOf(c);
		const current = await this.query(c);

		// 批次 C 兼容：旧 resendTokens（掩码忽略/空值删/明文加密入 providers）
		if (params.resendTokens !== undefined) {
			const hasReal = params.resendTokens && typeof params.resendTokens === 'object'
				&& Object.values(params.resendTokens).some(v => typeof v === 'string' && !isMaskedValue(v));
			if (hasReal && !actor.isEnvAdmin && !opts.internal) {
				throw new BizError('只有超级管理员可以修改发信渠道密钥', 403);
			}
			await providerService.applyLegacyResendTokens(c, params.resendTokens);
		}

		const clean = {};
		for (const [field, value] of Object.entries(params)) {
			if (!(field in FIELD_SPEC)) continue; // 白名单外剥离
			if (value === undefined) continue;
			// D2：一切掩码形态回写剥离，保留原 secret
			if (FIELD_SPEC[field] === 'secret' && isMaskedValue(value)) continue;
			clean[field] = validateField(field, value);
		}

		// 字段级细化校验/归一化
		if (clean.webhookUrl !== undefined) {
			clean.webhookUrl = domainUtils.toOssDomain(clean.webhookUrl) || '';
			if (clean.webhookUrl && !/^https?:\/\//i.test(clean.webhookUrl)) {
				throw new BizError('Webhook 地址无效', 400);
			}
		}
		if (clean.endpoint !== undefined && clean.endpoint && !/^https?:\/\//i.test(clean.endpoint)) {
			throw new BizError('S3 Endpoint 无效', 400);
		}
		if (clean.background !== undefined && clean.background
			&& !/^https?:\/\//i.test(clean.background)
			&& !clean.background.startsWith('static/background/')) {
			throw new BizError('背景地址无效', 400);
		}
		if (clean.tgMsgFrom !== undefined && !['show', 'hide', 'only-name'].includes(clean.tgMsgFrom)) clean.tgMsgFrom = 'only-name';
		if (clean.tgMsgTo !== undefined && !['show', 'hide'].includes(clean.tgMsgTo)) clean.tgMsgTo = 'show';
		if (clean.tgMsgText !== undefined && !['show', 'hide'].includes(clean.tgMsgText)) clean.tgMsgText = 'hide';
		if (clean.autoRefresh !== undefined) clean.autoRefresh = Number(clean.autoRefresh) === 1 ? 1 : 2;
		for (const f of ['regVerifyCount', 'loginVerifyCount', 'addVerifyCount']) {
			if (clean[f] !== undefined) clean[f] = Math.max(1, Math.min(100, clean[f]));
		}
		if (clean.minEmailPrefix !== undefined) clean.minEmailPrefix = Math.max(0, Math.min(64, clean.minEmailPrefix));
		if (clean.webhookRetry !== undefined) clean.webhookRetry = Math.max(0, Math.min(10, clean.webhookRetry));
		if (clean.tempMailMax !== undefined) clean.tempMailMax = Math.max(1, Math.min(100, clean.tempMailMax));
		if (clean.imapGatewayDomain !== undefined) {
			clean.imapGatewayDomain = normalizeGatewayDomain(clean.imapGatewayDomain);
		}

		// 清理配置：下限 7 天（C3），任一新字段保存时旧全局字段清零
		let hasCleanParams = false;
		for (const scope of CLEAN_SCOPES) {
			if (clean[scope.enabled] !== undefined) hasCleanParams = true;
			if (clean[scope.days] !== undefined) {
				hasCleanParams = true;
				clean[scope.days] = normalizeCleanDays(clean[scope.days], scope.defaultDays);
			}
			if (clean[scope.exclude] !== undefined) {
				hasCleanParams = true;
				clean[scope.exclude] = parseCleanExclude(clean[scope.exclude]).join(',');
			}
		}
		if (clean.recycleDays !== undefined) {
			clean.recycleDays = normalizeCleanDays(clean.recycleDays, 30);
		}
		if (clean.autoCleanDays !== undefined && clean.autoCleanDays > 0) {
			clean.autoCleanDays = normalizeCleanDays(clean.autoCleanDays, 365);
		}
		if (clean.autoCleanExclude !== undefined) {
			clean.autoCleanExclude = parseCleanExclude(clean.autoCleanExclude).join(',');
		}

		// C3 高危字段：非 env.admin 变更高危字段拒绝（未变更的整包回传放行）
		if (!actor.isEnvAdmin && !opts.internal) {
			for (const field of Object.keys(clean)) {
				if (!HIGH_RISK_FIELDS.has(field)) continue;
				if (FIELD_SPEC[field] === 'secret') {
					// secret 写入/清空一律高危（掩码已在上面剥离）
					throw new BizError('只有超级管理员可以修改密钥类设置', 403);
				}
				const cur = field === 'emailPrefixFilter'
					? (current[field] || []).join(',')
					: current[field];
				if (String(clean[field] ?? '') !== String(cur ?? '')) {
					throw new BizError('只有超级管理员可以修改该设置', 403);
				}
				delete clean[field];
			}
		}

		// D8：出站 webhook URL 保存时校验 HTTPS + 非内网（发送时再校验一次）
		if (clean.webhookUrl) {
			const { validateOutboundWebhookUrl } = await import('./webhook-service');
			if (!validateOutboundWebhookUrl(clean.webhookUrl)) {
				throw new BizError('Webhook URL 必须为 HTTPS 且不能指向内网/保留地址', 400);
			}
		}

		// 临时邮箱设置写 fork_setting，不进 setting 表 update
		const forkParams = {};
		if (clean.tempMailEnabled !== undefined) { forkParams.temp_mail_enabled = String(clean.tempMailEnabled); delete clean.tempMailEnabled; }
		if (clean.tempMailMax !== undefined) { forkParams.temp_mail_max = String(clean.tempMailMax); delete clean.tempMailMax; }
		if (clean.webhookFullPayload !== undefined) { forkParams.webhook_full_payload = String(clean.webhookFullPayload); delete clean.webhookFullPayload; }
		for (const [k, v] of Object.entries(forkParams)) {
			await c.env.db.prepare(`CREATE TABLE IF NOT EXISTS fork_setting (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`).run();
			await c.env.db.prepare(`INSERT INTO fork_setting (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`).bind(k, v).run();
		}

		if (hasCleanParams) {
			clean.autoCleanDays = 0;
			clean.autoCleanExclude = '';
			clean.cleanMigrated = 1;
		}
		// 内部字段（TG install/uninstall）白名单外单独放行
		if (opts.internal && params.tgWebhookUrl !== undefined) {
			clean.tgWebhookUrl = String(params.tgWebhookUrl || '').slice(0, 1024);
		}
		clean.resendTokens = '{}';

		// D5：secret 加密后入库
		for (const field of SECRET_FIELDS) {
			if (clean[field] !== undefined) {
				clean[field] = clean[field] ? await encryptField(c, clean[field], field) : '';
			}
		}

		await orm(c).update(setting).set(clean).returning().get();
		await this.refresh(c);
	},

	async deleteBackground(c) {

		const { background } = await this.query(c);
		if (!background) return

		if (background.startsWith('http')) {
			await orm(c).update(setting).set({ background: '' }).run();
			await this.refresh(c)
			return;
		}

		if (background) {
			await r2Service.delete(c,background)
			await orm(c).update(setting).set({ background: '' }).run();
			await this.refresh(c)
		}
	},

	async setBackground(c, params) {

		let { background } = params

		await this.deleteBackground(c);

		if (background && !background.startsWith('http')) {

			const file = fileUtils.base64ToFile(background)

			const arrayBuffer = await file.arrayBuffer();
			background = constant.BACKGROUND_PREFIX + await fileUtils.getBuffHash(arrayBuffer) + fileUtils.getExtFileName(file.name);


			await r2Service.putObj(c, background, arrayBuffer, {
				contentType: file.type,
				cacheControl: `public, max-age=31536000, immutable`,
				contentDisposition: `inline; filename="${file.name}"`
			});

		}

		await orm(c).update(setting).set({ background }).run();
		await this.refresh(c);
		return background;
	},


	async setBlacklist(c, params) {
		const cap = v => String(v ?? '').slice(0, 2000);
		const blackSubject = cap(params?.blackSubject);
		const blackContent = cap(params?.blackContent);
		const blackFrom = cap(params?.blackFrom);
		await orm(c).update(setting).set({ blackSubject, blackContent, blackFrom }).run();
		await this.refresh(c);
		return this.get(c);
	},

	// 批次 A：网关状态（登录用户可见，不含密钥）：个人设置第三方客户端卡片用。
	// 直读 D1 而非 KV 缓存：心跳刚落库时 KV 可能尚未传播，状态不能显示陈旧值。
	async imapGatewayStatus(c) {
		const settingRow = await orm(c).select().from(setting).get();
		const domain = String(settingRow.imapGatewayDomain || '').trim();
		return {
			gatewayDomain: domain,
			configured: !!domain,
			online: gatewayOnline(settingRow),
			version: settingRow.imapHbVersion || '',
			certDays: Number.isFinite(Number(settingRow.imapHbCertDays)) ? Number(settingRow.imapHbCertDays) : -1,
			hbTime: settingRow.imapHbTime || '',
			hbDomain: settingRow.imapHbDomain || '',
		};
	},

	// 批次 A：管理员网关状态（含心跳密钥，供生成 install.sh 命令；接口层走 setting:query 权限）
	async imapGatewayAdmin(c) {
		const key = await this.ensureImapHbKey(c);
		const status = await this.imapGatewayStatus(c);
		return { ...status, hbKey: key };
	},

	async ensureImapHbKey(c) {
		const settingRow = await orm(c).select().from(setting).get();
		// D5：心跳密钥加密存储，读出解密；存量明文由 refresh 迁移
		const exist = String(await decryptField(c, settingRow.imapHbKey, 'imapHbKey') || '').trim();
		if (exist) return exist;
		const buf = new Uint8Array(32);
		crypto.getRandomValues(buf);
		const key = [...buf].map(b => b.toString(16).padStart(2, '0')).join('');
		await orm(c).update(setting).set({ imapHbKey: await encryptField(c, key, 'imapHbKey') }).run();
		await this.refresh(c);
		return key;
	},

	// 批次 A：网关心跳（网关每小时 POST，凭密钥自校验）。只落状态字段，不记录 IP，
	// 响应不含站点信息。未生成密钥（管理员从未打开网关设置）时一律拒绝。
	async touchImapHeartbeat(c, params) {
		// 直读 D1：管理员刚生成密钥就部署网关时，KV 缓存可能还没传播到新密钥
		const settingRow = await orm(c).select().from(setting).get();
		const expect = String(await decryptField(c, settingRow.imapHbKey, 'imapHbKey') || '').trim();
		const got = String(params?.key || '').trim();
		if (!expect || !got || !safeEqual(expect, got)) {
			throw new BizError(t('unauthorized'), 401);
		}
		const now = nowUtcStr();
		const certDays = Number(params?.certDays);
		const patch = {
			imapHbTime: now,
			imapHbVersion: String(params?.version || '').slice(0, 32),
			imapHbDomain: String(params?.domain || '').trim().toLowerCase().slice(0, 253),
			imapHbCertDays: Number.isFinite(certDays) ? Math.max(-1, Math.min(3650, Math.trunc(certDays))) : -1
		};
		if (!String(settingRow.imapHbFirstTime || '').trim()) {
			patch.imapHbFirstTime = now;
		}
		await orm(c).update(setting).set(patch).run();
		await this.refresh(c);
		return { serverTime: now };
	},

	async websiteConfig(c) {

		const settingRow = await this.get(c);
		// A10：域名列表下发须完整会话校验（JWT+KV 会话+用户状态），
		// 已登出/吊销的旧 token 不再能拿到域名列表。
		const sessionUser = await userContext.getSessionUser(c);

		return {
			register: settingRow.register,
			title: settingRow.title,
			manyEmail: settingRow.manyEmail,
			addEmail: settingRow.addEmail,
			autoRefresh: settingRow.autoRefresh,
			addEmailVerify: settingRow.addEmailVerify,
			send: settingRow.send,
			siteKey: settingRow.siteKey,
			background: settingRow.background,
			loginOpacity: settingRow.loginOpacity,
			domainList: settingRow.loginDomain === 1 && !sessionUser ? [] : settingRow.domainList,
			regKey: settingRow.regKey,
			recycleDays: settingRow.recycleDays ?? 30,
			aiSummaryEnabled: Number(settingRow.aiSummaryEnabled ?? 1) === 1 ? 1 : 0,
			tempMailEnabled: Number(settingRow.tempMailEnabled ?? 1) === 1 ? 1 : 0,
			regVerifyOpen: settingRow.regVerifyOpen,
			addVerifyOpen: settingRow.addVerifyOpen,
			loginVerifyOpen: settingRow.loginVerifyOpen,
			noticeTitle: settingRow.noticeTitle,
			noticeContent: settingRow.noticeContent,
			noticeType: settingRow.noticeType,
			noticeDuration: settingRow.noticeDuration,
			noticePosition: settingRow.noticePosition,
			noticeWidth: settingRow.noticeWidth,
			noticeOffset: settingRow.noticeOffset,
			notice: settingRow.notice,
			loginDomain: settingRow.loginDomain,
			googleClientId: settingRow.googleClientId,
			googleSwitch: settingRow.googleSwitch,
			minEmailPrefix: settingRow.minEmailPrefix,
			projectLink: settingRow.projectLink
		};
	},

};

export default settingService;
