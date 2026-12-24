import orm from '../entity/orm';
import imapPassword from '../entity/imap-password';
import account from '../entity/account';
import user from '../entity/user';
import { and, eq, isNull, count, sql } from 'drizzle-orm';
import BizError from '../error/biz-error';
import { t } from '../i18n/i18n';
import dayjs from 'dayjs';

// 批次 A：第三方客户端（IMAP/SMTP）应用密码。
// 移植自 kxx4988/cloud-mail-hongchen（MIT）并适配驰骋邮箱：
// - PBKDF2-SHA256 10 万次哈希存库，明文只在生成/重置时返回一次
// - 一个应用密码绑定一个邮箱账号，IMAP/SMTP 登录用户名必须等于该完整邮箱
// - 每账号上限 5 个（停用不释放名额，删除才释放）；备注必填
// - 新增有效期 expire_time：生成时可选天数（0/空 = 永不过期），过期后 verify 拒绝，
//   security.js 对已签发 imap token 也逐请求校验状态/过期，吊销即时生效

const MAX_PER_ACCOUNT = 5;
const PBKDF2_ITERATIONS = 100000;
// 纯小写字母+数字，剔除 i l o 0 1（避免手抄混淆）
const PWD_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const PWD_LENGTH = 16;
const MAX_EXPIRE_DAYS = 3650;

function b64urlEncode(buf) {
	return btoa(String.fromCharCode(...new Uint8Array(buf)))
		.replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function b64urlDecode(str) {
	str = str.replace(/-/g, '+').replace(/_/g, '/');
	while (str.length % 4) str += '=';
	return Uint8Array.from(atob(str), ch => ch.charCodeAt(0));
}

async function pbkdf2Derive(password, saltBytes, iterations) {
	const keyMaterial = await crypto.subtle.importKey(
		'raw',
		new TextEncoder().encode(password),
		{ name: 'PBKDF2' },
		false,
		['deriveBits']
	);
	return crypto.subtle.deriveBits(
		{ name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
		keyMaterial,
		256
	);
}

function generatePassword() {
	const buf = new Uint8Array(PWD_LENGTH);
	// 拒绝采样避免取模偏差
	let out = '';
	while (out.length < PWD_LENGTH) {
		crypto.getRandomValues(buf);
		for (let i = 0; i < buf.length && out.length < PWD_LENGTH; i++) {
			if (buf[i] < 256 - (256 % PWD_ALPHABET.length)) {
				out += PWD_ALPHABET[buf[i] % PWD_ALPHABET.length];
			}
		}
	}
	return out;
}

async function hashPassword(plain) {
	const salt = new Uint8Array(16);
	crypto.getRandomValues(salt);
	const bits = await pbkdf2Derive(plain, salt, PBKDF2_ITERATIONS);
	return `pbkdf2$${PBKDF2_ITERATIONS}$${b64urlEncode(salt)}$${b64urlEncode(bits)}`;
}

async function verifyPassword(plain, stored) {
	try {
		const [scheme, iterStr, saltStr, hashStr] = String(stored).split('$');
		if (scheme !== 'pbkdf2') return false;
		const iterations = Number(iterStr);
		if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 1000000) return false;
		const salt = b64urlDecode(saltStr);
		const bits = await pbkdf2Derive(plain, salt, iterations);
		const expect = b64urlDecode(hashStr);
		const a = new Uint8Array(bits);
		if (a.length !== expect.length) return false;
		let diff = 0;
		for (let i = 0; i < a.length; i++) diff |= a[i] ^ expect[i];
		return diff === 0;
	} catch (e) {
		return false;
	}
}

// 库内时间统一 UTC 字符串（与 email.create_time 口径一致）
function nowUtc() {
	return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

function normalizeExpireDays(value) {
	const days = Number(value) || 0;
	if (!Number.isInteger(days) || days < 0 || days > MAX_EXPIRE_DAYS) {
		throw new BizError(t('imapPwExpireInvalid'));
	}
	return days;
}

function expireTimeFromDays(days) {
	if (!days) return null;
	return new Date(Date.now() + days * 24 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

function isExpired(row) {
	return !!row.expireTime && row.expireTime <= nowUtc();
}

const imapPasswordService = {

	async listMyAccounts(c, userId) {
		return orm(c).select({
			accountId: account.accountId,
			email: account.email,
			name: account.name,
		}).from(account).where(
			and(eq(account.userId, userId), eq(account.isDel, 0))
		).all();
	},

	async list(c, userId) {
		const rows = await orm(c).select().from(imapPassword).where(
			and(
				eq(imapPassword.userId, userId),
				isNull(imapPassword.deletedAt)
			)
		).all();
		const accounts = await this.listMyAccounts(c, userId);
		const accMap = new Map(accounts.map(a => [a.accountId, a]));
		return rows.map(row => {
			const acc = accMap.get(row.accountId);
			return {
				imapPasswordId: row.imapPasswordId,
				accountId: row.accountId,
				accountEmail: acc ? acc.email : '',
				name: row.name,
				status: row.status,
				expireTime: row.expireTime,
				expired: isExpired(row) ? 1 : 0,
				lastUsed: row.lastUsed,
				resetTime: row.resetTime,
				createTime: row.createTime,
			};
		});
	},

	async create(c, userId, params) {
		const { accountId, name, expireDays } = params || {};
		const accId = Number(accountId);
		if (!accId) throw new BizError(t('emptyAccountId'));
		const accRow = await orm(c).select().from(account).where(
			and(eq(account.accountId, accId), eq(account.userId, userId), eq(account.isDel, 0))
		).get();
		if (!accRow) throw new BizError(t('imapPwNoAccount'));
		const cntRow = await orm(c).select({ c: count() }).from(imapPassword).where(
			and(
				eq(imapPassword.accountId, accId),
				isNull(imapPassword.deletedAt)
			)
		).get();
		if (cntRow && cntRow.c >= MAX_PER_ACCOUNT) {
			throw new BizError(t('imapPwLimit'));
		}
		const nameVal = String(name || '').trim().slice(0, 50);
		if (!nameVal) throw new BizError(t('imapPwNameRequired'));
		const expireTime = expireTimeFromDays(normalizeExpireDays(expireDays));

		const plain = generatePassword();
		const hash = await hashPassword(plain);
		const res = await orm(c).insert(imapPassword).values({
			userId,
			accountId: accId,
			name: nameVal,
			hash,
			status: 0,
			expireTime,
			createTime: nowUtc(),
		}).run();
		return { plain, imapPasswordId: res.meta?.last_row_id || 0, expireTime };
	},

	// 重新生成：旧密码立即作废，保留记录与备注；可同时改有效期（传 expireDays 时）
	async reset(c, userId, id, params) {
		const row = await this.ownedRow(c, userId, id);
		const patch = { status: 0, resetTime: nowUtc(),
			credentialVersion: sql`${imapPassword.credentialVersion} + 1` };
		if (params && params.expireDays !== undefined) {
			patch.expireTime = expireTimeFromDays(normalizeExpireDays(params.expireDays));
		}
		const plain = generatePassword();
		patch.hash = await hashPassword(plain);
		await orm(c).update(imapPassword).set(patch)
			.where(eq(imapPassword.imapPasswordId, row.imapPasswordId));
		return { plain, expireTime: patch.expireTime !== undefined ? patch.expireTime : row.expireTime };
	},

	async rename(c, userId, id, name) {
		const row = await this.ownedRow(c, userId, id);
		const val = String(name || '').trim().slice(0, 50);
		if (!val) throw new BizError(t('imapPwNameRequired'));
		await orm(c).update(imapPassword).set({ name: val })
			.where(eq(imapPassword.imapPasswordId, row.imapPasswordId));
		return { name: val };
	},

	// 停用（吊销）/ 启用：已签发 imap token 由 security.js 逐请求校验，停用即时生效
	async setStatus(c, userId, id, status) {
		const target = Number(status) === 1 ? 1 : 0;
		const row = await this.ownedRow(c, userId, id);
		await orm(c).update(imapPassword).set({ status: target,
			credentialVersion: sql`${imapPassword.credentialVersion} + 1` })
			.where(eq(imapPassword.imapPasswordId, row.imapPasswordId));
	},

	async del(c, userId, id) {
		const row = await orm(c).select().from(imapPassword).where(
			and(eq(imapPassword.imapPasswordId, Number(id)), eq(imapPassword.userId, userId))
		).get();
		if (!row) throw new BizError(t('imapPwNotExist'));
		await orm(c).update(imapPassword).set({ deletedAt: nowUtc(), status: 1 })
			.where(eq(imapPassword.imapPasswordId, row.imapPasswordId));
	},

	async ownedRow(c, userId, id) {
		const row = await orm(c).select().from(imapPassword).where(
			and(eq(imapPassword.imapPasswordId, Number(id)), eq(imapPassword.userId, userId))
		).get();
		if (!row || row.deletedAt) throw new BizError(t('imapPwNotExist'));
		return row;
	},

	// 网关登录校验：email 必须是本人未删除账号、用户未被禁用、密码生效且未过期。
	// 成功返回 { userId, accountId, email, imapPasswordId }；IP 失败限流在 api 层。
	async verify(c, email, plain) {
		const mail = String(email || '').trim().toLowerCase();
		if (!mail || !plain) return null;
		const accRow = await orm(c).select().from(account).where(
			and(eq(account.email, mail), eq(account.isDel, 0))
		).get();
		if (!accRow) return null;
		const userRow = await orm(c).select({ status: user.status, isDel: user.isDel }).from(user)
			.where(eq(user.userId, accRow.userId)).get();
		if (!userRow || Number(userRow.status) !== 0 || Number(userRow.isDel) !== 0) return null;
		const rows = await orm(c).select().from(imapPassword).where(
			and(
				eq(imapPassword.accountId, accRow.accountId),
				eq(imapPassword.status, 0),
				isNull(imapPassword.deletedAt)
			)
		).all();
		for (const row of rows) {
			if (isExpired(row)) continue;
			if (await verifyPassword(plain, row.hash)) {
				const ts = nowUtc();
				if (!row.lastUsed || dayjs(ts).diff(dayjs(row.lastUsed), 'second') >= 60) {
					try {
						await orm(c).update(imapPassword).set({ lastUsed: ts })
							.where(eq(imapPassword.imapPasswordId, row.imapPasswordId));
					} catch (e) { /* 尽力而为 */ }
				}
				return {
					userId: accRow.userId,
					accountId: accRow.accountId,
					email: accRow.email,
					imapPasswordId: row.imapPasswordId,
					credentialVersion: row.credentialVersion,
				};
			}
		}
		return null;
	},
};

export default imapPasswordService
