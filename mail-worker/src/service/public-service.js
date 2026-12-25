import BizError from '../error/biz-error';
import orm from '../entity/orm';
import { v4 as uuidv4 } from 'uuid';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import saltHashUtils from '../utils/crypto-utils';
import cryptoUtils from '../utils/crypto-utils';
import emailUtils from '../utils/email-utils';
import roleService from './role-service';
import verifyUtils from '../utils/verify-utils';
import { t } from '../i18n/i18n';
import reqUtils from '../utils/req-utils';
import dayjs from 'dayjs';
import { isDel, roleConst } from '../const/entity-const';
import email from '../entity/email';
import userService from './user-service';
import KvConst from '../const/kv-const';
import { assertTempAddressFree, assertNotEnvAdminEmail, assertNoPlusMainAccount } from './temp-mail-guard';
import { clientIp, ipKey, accountKey, assertUnderLimit, recordHit, clearLimit } from '../utils/rate-limit';
import { isEnvAdminUserRow, findEnvAdminUser } from './env-admin';

const publicService = {

	async emailList(c, params) {

		let { toEmail, content, subject, sendName, sendEmail, timeSort, num, size, type , isDel } = params

		const query = orm(c).select({
				emailId: email.emailId,
				sendEmail: email.sendEmail,
				sendName: email.name,
				subject: email.subject,
				toEmail: email.toEmail,
				toName: email.toName,
				type: email.type,
				createTime: email.createTime,
				content: email.content,
				text: email.text,
				isDel: email.isDel,
		}).from(email)

		size = Math.min(100, Math.max(1, Number(size) || 20));
		num = Math.max(1, Number(num) || 1);

		num = (num - 1) * size;

		let conditions = []

		if (toEmail) {
			conditions.push(sql`${email.toEmail} COLLATE NOCASE LIKE ${toEmail}`)
		}

		if (sendEmail) {
			conditions.push(sql`${email.sendEmail} COLLATE NOCASE LIKE ${sendEmail}`)
		}

		if (sendName) {
			conditions.push(sql`${email.name} COLLATE NOCASE LIKE ${sendName}`)
		}

		if (subject) {
			conditions.push(sql`${email.subject} COLLATE NOCASE LIKE ${subject}`)
		}

		if (content) {
			conditions.push(sql`${email.content} COLLATE NOCASE LIKE ${content}`)
		}

		if (type || type === 0) {
			conditions.push(eq(email.type, type))
		}

		if (isDel || isDel === 0) {
			conditions.push(eq(email.isDel, isDel))
		}

		if (conditions.length === 1) {
			query.where(...conditions)
		} else if (conditions.length > 1) {
			query.where(and(...conditions))
		}

		if (timeSort === 'asc') {
			query.orderBy(asc(email.emailId));
		} else {
			query.orderBy(desc(email.emailId));
		}

		const rows = await query.limit(size).offset(num);
		return rows;

	},

	async addUser(c, params) {
		const { list } = params || {};

		if (!Array.isArray(list) || list.length === 0) return;
		if (list.length > 200) {
			throw new BizError('单次最多批量创建 200 个用户', 400);
		}

		for (const emailRow of list) {
			if (!verifyUtils.isEmail(emailRow.email)) {
				throw new BizError(t('notEmail'));
			}

			if (!c.env.domain.includes(emailUtils.getDomain(emailRow.email))) {
				throw new BizError(t('notEmailDomain'));
			}

			assertNoPlusMainAccount(emailRow.email);
			assertNotEnvAdminEmail(c, emailRow.email);
			await assertTempAddressFree(c, emailRow.email);

			const { salt, hash } = await saltHashUtils.hashPassword(
				emailRow.password || cryptoUtils.genRandomPwd()
			);

			emailRow.salt = salt;
			emailRow.hash = hash;
		}


		const activeIp = reqUtils.getIp(c);
		const { os, browser, device } = reqUtils.getUserAgent(c);
		const activeTime = dayjs().format('YYYY-MM-DD HH:mm:ss');

		const roleList = await roleService.roleSelectUse(c);
		const defRole = roleList.find(roleRow => roleRow.isDefault === roleConst.isDefault.OPEN) || roleList[0];
		if (!defRole) {
			throw new BizError('系统未配置角色，请联系管理员', 503);
		}

		const userList = [];

		for (const emailRow of list) {
			let { email, hash, salt, roleName } = emailRow;
			let type = defRole.roleId;

			if (roleName) {
				const roleRow = roleList.find(role => role.name === roleName);
				type = roleRow ? roleRow.roleId : type;
			}

			// 批外修复：全部参数化绑定（UA 解析出的 os/browser/device 含引号曾可注入）
			userList.push(c.env.db.prepare(
				`INSERT INTO user (email, password, salt, type, os, browser, active_ip, create_ip, device, active_time, create_time)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
			).bind(email, hash, salt, type, os || '', browser || '', activeIp, activeIp, device || '', activeTime, activeTime));
			userList.push(c.env.db.prepare(
				`INSERT INTO account (email, name, user_id) VALUES (?, ?, 0)`
			).bind(email, emailUtils.getName(email)));

		}

		userList.push(c.env.db.prepare(`UPDATE account SET user_id = (SELECT user_id FROM user WHERE user.email = account.email) WHERE user_id = 0;`))

		try {
			await c.env.db.batch(userList);
		} catch (e) {
			if(e.message.includes('SQLITE_CONSTRAINT')) {
				throw new BizError(t('emailExistDatabase'))
			} else {
				throw e
			}
		}

	},

	async genToken(c, params) {

		await this.verifyUser(c, params)

		const uuid = uuidv4();

		await c.env.kv.put(KvConst.PUBLIC_KEY, uuid);

		return {token: uuid}
	},

	async verifyUser(c, params) {

		const { email, password } = params || {}

		// A6：genToken 凭据失败限速（IP + 账号，15 分钟窗口）
		const failIpKey = ipKey('gentoken', clientIp(c));
		const failAcctKey = await accountKey('gentoken', email);
		await assertUnderLimit(c, failIpKey, 20, '尝试次数过多，请 15 分钟后再试');
		await assertUnderLimit(c, failAcctKey, 10, '尝试次数过多，请 15 分钟后再试');

		let userRow = email ? await userService.selectByEmailIncludeDel(c, email) : null;
		// env.admin 可能只是域名邮箱：以它为标识时查持有者（主邮箱已切换）
		if (!userRow && email && String(email).toLowerCase() === String(c.env.admin || '').toLowerCase()) {
			const adminRow = await findEnvAdminUser(c);
			if (adminRow) userRow = await userService.selectByIdIncludeDel(c, adminRow.user_id);
		}

		// A6：非管理员/不存在/已注销/密码错误统一文案 + 同等成本校验，防枚举
		let ok = false;
		if (userRow) {
			ok = await cryptoUtils.verifyPassword(password, userRow.salt, userRow.password);
		} else {
			await cryptoUtils.dummyVerify(password);
		}
		if (!userRow || !await isEnvAdminUserRow(c, userRow) || userRow.isDel === isDel.DELETE || !ok) {
			await recordHit(c, failIpKey, 900);
			await recordHit(c, failAcctKey, 900);
			await new Promise(r => setTimeout(r, 250));
			throw new BizError(t('loginFail'));
		}
		await clearLimit(c, failAcctKey);
	}

}

export default publicService
