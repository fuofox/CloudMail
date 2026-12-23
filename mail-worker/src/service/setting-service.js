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

const settingService = {

	async refresh(c) {
		// 批次 C：旧 resend_tokens 明文加密迁移（幂等，搬完清空明文列）
		await providerService.migrateLegacyResendTokens(c).catch(e =>
			console.warn(`[providers] legacy token migration failed: ${e.message}`));
		const settingRow = await orm(c).select().from(setting).get();
		settingRow.resendTokens = {};
		// providers 内含加密 Key：KV 缓存只存密文，发信时解密；setting/query 不下发
		settingRow.providers = providerService.parseProviders(settingRow.providers);
		settingRow.aggregationEnabled = Number(settingRow.aggregationEnabled) === 1 ? 1 : 0;
		settingRow.r2Domain = '';
		// setting 表 100 列触顶：临时邮箱设置存 fork_setting 键值表，合并进缓存对象
		settingRow.tempMailEnabled = 1;
		settingRow.tempMailMax = 10;
		try {
			const { results } = await c.env.db.prepare(
				`SELECT key, value FROM fork_setting WHERE key IN ('temp_mail_enabled','temp_mail_max')`).all();
			for (const r of results || []) {
				if (r.key === 'temp_mail_enabled') settingRow.tempMailEnabled = Number(r.value) === 1 ? 1 : 0;
				if (r.key === 'temp_mail_max') settingRow.tempMailMax = Math.min(100, Math.max(1, Math.floor(Number(r.value)) || 10));
			}
		} catch { /* 表未建时用默认值 */ }
		settingRow.version = constant.SETTING_VERSION;
		await c.env.kv.put(KvConst.SETTING, JSON.stringify(settingRow));
		return this.load(c, settingRow);
	},

	async query(c) {

		const current = c.get?.('setting');
		if (current?.version === constant.SETTING_VERSION) {
			return current;
		}

		const setting = await c.env.kv.get(KvConst.SETTING, { type: 'json' });

		if (setting?.version !== constant.SETTING_VERSION) {
			await dbInit.init(c);
			return this.refresh(c);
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

		setting.emailPrefixFilter = setting.emailPrefixFilter.split(",").filter(Boolean);
		setting.autoRefresh = Number(setting.autoRefresh) === 1 ? 1 : 2; // 1 关闭，2 开启

		c.set?.('setting', setting);
		return setting;
	},

	async get(c) {

		const [queried, recordList] = await Promise.all([
			await this.query(c),
			verifyRecordService.selectListByIP(c)
		]);
		// 克隆后再掩码，避免污染请求内缓存的 setting 对象
		const settingRow = { ...queried };

		settingRow.secretKey = settingRow.secretKey ? `${settingRow.secretKey.slice(0, 6)}******` : null;

		// 批次 C：providers 含加密 Key，永不经 setting/query 下发；
		// resendTokens 改为各域名 Resend Key 掩码（兼容旧列表 UI），明文不下发
		const providers = providerService.parseProviders(queried.providers);
		settingRow.resendTokens = {};
		for (const [domain, cfg] of Object.entries(providers.domains)) {
			const mask = cfg?.channels?.resend?.apiKeyMask;
			if (mask) settingRow.resendTokens[domain] = mask;
		}
		delete settingRow.providers;

		settingRow.s3AccessKey = settingRow.s3AccessKey ? `${settingRow.s3AccessKey.slice(0, 12)}******` : null;
		settingRow.s3SecretKey = settingRow.s3SecretKey ? `${settingRow.s3SecretKey.slice(0, 12)}******` : null;
		settingRow.tgBotToken = settingRow.tgBotToken ? `${settingRow.tgBotToken.slice(0, 20)}******` : null;
		settingRow.tgWebhookSecret = settingRow.tgWebhookSecret ? '******' : '';
		// 批次 A：心跳密钥永不经 setting/query 下发（管理员经 /setting/imapGateway 取安装命令）
		settingRow.imapHbKey = settingRow.imapHbKey ? '******' : '';
		settingRow.imapGatewayDomain = settingRow.imapGatewayDomain || '';
		settingRow.imapGatewayOnline = gatewayOnline(settingRow);
		settingRow.hasR2 = !!c.env.r2
		settingRow.hasCfEmail = !!c.env.email

		let regVerifyOpen = false
		let addVerifyOpen = false
		let loginVerifyOpen = false

		recordList.forEach(row => {
			if (row.type === verifyRecordType.REG) {
				regVerifyOpen = row.count >= settingRow.regVerifyCount
			}
			if (row.type === verifyRecordType.ADD) {
				addVerifyOpen = row.count >= settingRow.addVerifyCount
			}
			if (row.type === verifyRecordType.LOGIN) {
				loginVerifyOpen = row.count >= settingRow.loginVerifyCount
			}
		})

		settingRow.regVerifyOpen = regVerifyOpen
		settingRow.addVerifyOpen = addVerifyOpen
		settingRow.loginVerifyOpen = loginVerifyOpen

		// OAuth 调整：LinuxDo/GitHub 已移除，配置不再下发
		delete settingRow.linuxdoClientId;
		delete settingRow.linuxdoClientSecret;
		delete settingRow.linuxdoSwitch;
		delete settingRow.githubClientId;
		delete settingRow.githubClientSecret;
		delete settingRow.githubSwitch;
		settingRow.storageType = await r2Service.storageType(c);
		settingRow.attStorageType = await r2Service.attStorageType(c).catch(() => settingRow.storageType);

		return settingRow;
	},

	async set(c, params) {
		// OAuth 调整（2026-12-23）：LinuxDo/GitHub 登录已移除，配置字段不再接受写入
		delete params.linuxdoClientId;
		delete params.linuxdoClientSecret;
		delete params.linuxdoSwitch;
		delete params.githubClientId;
		delete params.githubClientSecret;
		delete params.githubSwitch;
		// 批次 C：渠道配置只能经 /setting/providers 保存，整包回传不得覆盖；
		// 旧 resendTokens 字段兼容处理（掩码忽略/空值删/明文加密入 providers）
		delete params.providers;
		delete params.aggregationEnabled;
		if (params.resendTokens !== undefined) {
			await providerService.applyLegacyResendTokens(c, params.resendTokens);
		}

		if (Array.isArray(params.emailPrefixFilter)) {
			params.emailPrefixFilter = params.emailPrefixFilter + '';
		}

		if (Array.isArray(params.aiCodeFilter)) {
			params.aiCodeFilter = params.aiCodeFilter + '';
		}

		if (params.webhookUrl !== undefined) {
			params.webhookUrl = domainUtils.toOssDomain(params.webhookUrl) || '';
		}

		params.resendTokens = '{}';

		if (params.autoRefresh !== undefined) {
			params.autoRefresh = Number(params.autoRefresh) === 1 ? 1 : 2;
		}

		// 红尘整合第 5 批：分范围清理配置服务端校验。任一新字段保存时，
		// 旧全局字段清零，避免两套清理配置并存；clean_migrated 不接受前端修改。
		delete params.cleanMigrated;
		let hasCleanParams = false;
		for (const scope of CLEAN_SCOPES) {
			if (params[scope.enabled] !== undefined) {
				hasCleanParams = true;
				params[scope.enabled] = Number(params[scope.enabled]) === 1 ? 1 : 0;
			}
			if (params[scope.days] !== undefined) {
				hasCleanParams = true;
				params[scope.days] = normalizeCleanDays(params[scope.days], scope.defaultDays);
			}
			if (params[scope.exclude] !== undefined) {
				hasCleanParams = true;
				params[scope.exclude] = parseCleanExclude(
					Array.isArray(params[scope.exclude]) ? params[scope.exclude].join(',') : params[scope.exclude]
				).join(',');
			}
		}
		if (hasCleanParams) {
			params.autoCleanDays = 0;
			params.autoCleanExclude = '';
			params.cleanMigrated = 1;
		}

		if (params.recycleDays !== undefined) {
			params.recycleDays = normalizeCleanDays(params.recycleDays, 30);
		}

		// AI 批次：AI 摘要开关归一化（1 开 / 0 关）
		if (params.aiSummaryEnabled !== undefined) {
			params.aiSummaryEnabled = Number(params.aiSummaryEnabled) === 1 ? 1 : 0;
		}
		// AI/借鉴第二批：临时邮箱开关/上限归一化
		if (params.tempMailEnabled !== undefined) {
			params.tempMailEnabled = Number(params.tempMailEnabled) === 1 ? 1 : 0;
		}
		if (params.tempMailMax !== undefined) {
			const n = Math.floor(Number(params.tempMailMax));
			params.tempMailMax = Number.isFinite(n) ? Math.min(100, Math.max(1, n)) : 10;
		}
		// 临时邮箱设置写 fork_setting，不进 setting 表 update
		const forkParams = {};
		if (params.tempMailEnabled !== undefined) { forkParams.temp_mail_enabled = String(params.tempMailEnabled); delete params.tempMailEnabled; }
		if (params.tempMailMax !== undefined) { forkParams.temp_mail_max = String(params.tempMailMax); delete params.tempMailMax; }
		for (const [k, v] of Object.entries(forkParams)) {
			await c.env.db.prepare(`CREATE TABLE IF NOT EXISTS fork_setting (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`).run();
			await c.env.db.prepare(`INSERT INTO fork_setting (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`).bind(k, v).run();
		}

		if (params.loginVerifyCount !== undefined && (!Number.isSafeInteger(params.loginVerifyCount) || params.loginVerifyCount < 1)) {
			params.loginVerifyCount = 1;
		}

		// 批次 A：心跳状态/密钥只能由网关心跳与服务端生成，禁止经 setting/set 写入
		// （前端 change() 会整包回传 setting，这里兜底剥离，避免掩码覆盖真密钥）
		delete params.imapHbKey;
		delete params.imapHbTime;
		delete params.imapHbFirstTime;
		delete params.imapHbVersion;
		delete params.imapHbCertDays;
		delete params.imapHbDomain;
		delete params.imapGatewayOnline;
		if (params.imapGatewayDomain !== undefined) {
			params.imapGatewayDomain = normalizeGatewayDomain(params.imapGatewayDomain);
		}

		await orm(c).update(setting).set({ ...params }).returning().get();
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
		const { blackSubject, blackContent, blackFrom  } = params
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
		const exist = String(settingRow.imapHbKey || '').trim();
		if (exist) return exist;
		const buf = new Uint8Array(32);
		crypto.getRandomValues(buf);
		const key = [...buf].map(b => b.toString(16).padStart(2, '0')).join('');
		await orm(c).update(setting).set({ imapHbKey: key }).run();
		await this.refresh(c);
		return key;
	},

	// 批次 A：网关心跳（网关每小时 POST，凭密钥自校验）。只落状态字段，不记录 IP，
	// 响应不含站点信息。未生成密钥（管理员从未打开网关设置）时一律拒绝。
	async touchImapHeartbeat(c, params) {
		// 直读 D1：管理员刚生成密钥就部署网关时，KV 缓存可能还没传播到新密钥
		const settingRow = await orm(c).select().from(setting).get();
		const expect = String(settingRow.imapHbKey || '').trim();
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
		const token = await userContext.getToken(c);

		return {
			register: settingRow.register,
			title: settingRow.title,
			manyEmail: settingRow.manyEmail,
			addEmail: settingRow.addEmail,
			autoRefresh: settingRow.autoRefresh,
			addEmailVerify: settingRow.addEmailVerify,
			registerVerify: settingRow.registerVerify,
			loginVerify: settingRow.loginVerify,
			send: settingRow.send,
			r2Domain: settingRow.r2Domain,
			siteKey: settingRow.siteKey,
			background: settingRow.background,
			loginOpacity: settingRow.loginOpacity,
			domainList: settingRow.loginDomain === 1 && !token ? [] : settingRow.domainList,
			regKey: settingRow.regKey,
			recycleDays: settingRow.recycleDays ?? 30,
			aiSummaryEnabled: Number(settingRow.aiSummaryEnabled ?? 1) === 1 ? 1 : 0,
			tempMailEnabled: Number(settingRow.tempMailEnabled ?? 1) === 1 ? 1 : 0,
			tempMailMax: Number(settingRow.tempMailMax ?? 10),
			imapGatewayDomain: settingRow.imapGatewayDomain || '',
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
