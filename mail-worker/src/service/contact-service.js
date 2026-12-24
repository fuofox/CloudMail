// [S66] 联系人业务层：userId 只从登录态传入，任何接口参数都不接受 userId
import contactDao from '../dao/contact-dao';
import BizError from '../error/biz-error';
import { t } from '../i18n/i18n';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const contactService = {

	normalizeEmail(value) {
		return String(value || '').trim().toLowerCase();
	},

	checkEmail(email) {
		if (!EMAIL_RE.test(email)) {
			throw new BizError(t('contactInvalidEmail'));
		}
	},

	async list(c, params, userId) {
		const data = await contactDao.list(c, userId, params?.text);
		return { list: data };
	},

	async add(c, params, userId) {
		const email = contactService.normalizeEmail(params?.email);
		contactService.checkEmail(email);
		const exist = await contactDao.findByEmail(c, userId, email);
		if (exist) {
			throw new BizError(t('contactExists'));
		}
		const name = String(params?.name || '').trim().slice(0, 50);
		await contactDao.insert(c, { userId, name, email, source: 0 });
	},

	async update(c, params, userId) {
		const contactId = Number(params?.contactId);
		if (!Number.isFinite(contactId) || contactId <= 0) {
			throw new BizError(t('contactInvalidEmail'));
		}
		const email = contactService.normalizeEmail(params?.email);
		contactService.checkEmail(email);
		const dup = await contactDao.findByEmail(c, userId, email);
		if (dup && dup.contactId !== contactId) {
			throw new BizError(t('contactExists'));
		}
		const name = String(params?.name || '').trim().slice(0, 50);
		return { count: await contactDao.update(c, userId, contactId, { name, email, updateTime: new Date().toISOString() }) };
	},

	async delete(c, params, userId) {
		const contactId = Number(params?.contactId);
		if (!Number.isFinite(contactId) || contactId <= 0) {
			throw new BizError(t('contactInvalidEmail'));
		}
		return { count: await contactDao.remove(c, userId, contactId) };
	},

	// [S66] 从最近联系人批量导入：本地记录只有邮箱没有姓名，所以姓名留空、source=1
	async batchAdd(c, params, userId) {
		let emails = Array.isArray(params?.emails) ? params.emails : [];
		emails = [...new Set(emails.map(contactService.normalizeEmail).filter(item => EMAIL_RE.test(item)))].slice(0, 500);
		if (!emails.length) {
			return { added: 0, skipped: 0 };
		}
		const existRows = await contactDao.findByEmails(c, userId, emails);
		const exist = new Set(existRows.map(row => row.email));
		const values = emails.filter(email => !exist.has(email)).map(email => ({
			userId, name: '', email, source: 1
		}));
		await contactDao.batchInsert(c, values);
		return { added: values.length, skipped: emails.length - values.length };
	}
};

export default contactService;
