// [S66] 联系人数据层：每个查询都强制带 userId，绝不接受前端传来的 userId
import orm from '../entity/orm';
import { contact } from '../entity/contact';
import { and, desc, eq, inArray, like, or } from 'drizzle-orm';

const contactDao = {

	async list(c, userId, text) {
		const kw = String(text || '').trim();
		const cond = [eq(contact.userId, userId)];
		if (kw) {
			cond.push(or(like(contact.name, `%${kw}%`), like(contact.email, `%${kw}%`)));
		}
		return await orm(c).select().from(contact)
			.where(and(...cond))
			.orderBy(desc(contact.createTime), desc(contact.contactId))
			.all();
	},

	async findByEmails(c, userId, emails) {
		if (!emails.length) return [];
		return await orm(c).select({ email: contact.email, name: contact.name }).from(contact)
			.where(and(eq(contact.userId, userId), inArray(contact.email, emails)))
			.all();
	},

	async findByEmail(c, userId, email) {
		return await orm(c).select().from(contact)
			.where(and(eq(contact.userId, userId), eq(contact.email, email)))
			.get();
	},

	async insert(c, data) {
		await orm(c).insert(contact).values(data).run();
	},

	async batchInsert(c, values) {
		if (!values.length) return;
		await orm(c).insert(contact).values(values).run();
	},

	async update(c, userId, contactId, data) {
		const r = await orm(c).update(contact).set(data)
			.where(and(eq(contact.userId, userId), eq(contact.contactId, contactId)))
			.run();
		return r?.meta?.changes || 0;
	},

	async remove(c, userId, contactId) {
		const r = await orm(c).delete(contact)
			.where(and(eq(contact.userId, userId), eq(contact.contactId, contactId)))
			.run();
		return r?.meta?.changes || 0;
	}
};

export default contactDao;
