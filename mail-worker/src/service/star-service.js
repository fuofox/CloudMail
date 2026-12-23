import orm from '../entity/orm';
import { star } from '../entity/star';
import emailService from './email-service';
import BizError from '../error/biz-error';
import { and, asc, desc, eq, gt, lt, or, sql, inArray } from 'drizzle-orm';
import email from '../entity/email';
import { emailListColumns, emailBriefColumns } from '../lib/email-list-columns';
import { isDel } from '../const/entity-const';
import attService from "./att-service";
import { t } from '../i18n/i18n'
import organizeService from './organize-service';
const starService = {

	async add(c, params, userId) {
		const { emailId } = params;
		const email = await emailService.selectById(c, emailId);
		if (!email) {
			throw new BizError(t('starNotExistEmail'));
		}
		if (email.userId !== userId) {
			throw new BizError(t('starNotExistEmail'));
		}
		const exist = await orm(c).select().from(star).where(
			and(
				eq(star.userId, userId),
				eq(star.emailId, emailId)))
			.get()

		if (exist) {
			return
		}

		await orm(c).insert(star).values({ userId, emailId }).run();
	},

	async cancel(c, params, userId) {
		const { emailId } = params;
		await orm(c).delete(star).where(
			and(
				eq(star.userId, userId),
				eq(star.emailId, emailId)))
			.run();
	},

	async list(c, params, userId) {
		let { emailId, size, full, order, text, searchType, startDate, endDate } = params;
		const ascOrder = order === 'asc';
		emailId = Number(emailId) || 0;
		size = Number(size);
		full = Number(full) === 1;
		const columns = full ? emailListColumns : emailBriefColumns;

		const list = await orm(c).select({
			isStar: sql`1`.as('isStar'),
			starId: star.starId,
			...columns
		}).from(star)
			.leftJoin(email, eq(email.emailId, star.emailId))
			.where(
				and(
					eq(star.userId, userId),
					eq(email.isDel, isDel.NORMAL),
					...this.searchConditions(text, searchType, startDate, endDate),
					emailId ? (ascOrder ? gt(star.emailId, emailId) : lt(star.emailId, emailId)) : undefined))
			.orderBy(ascOrder ? asc(star.emailId) : desc(star.emailId))
			.limit(size)
			.all();

		await organizeService.attachTags(c, list, userId);
		if (full) {
			const emailIds = list.map(item => item.emailId);
			const attsList = await attService.selectByEmailIds(c, emailIds);
			list.forEach(emailRow => {
				emailRow.attList = attsList.filter(attsRow => attsRow.emailId === emailRow.emailId);
			});
		} else {
			list.forEach(emailRow => {
				emailRow.listText = emailService.toListText(emailRow);
				delete emailRow.text;
				delete emailRow.content;
			});
		}

		return { list };
	},
	searchConditions(text, searchType, startDate, endDate) {
		const conditions = [];
		if (text?.trim() && searchType) {
			const like = `%${text.trim()}%`;
			const byType = {
				subject: sql`${email.subject} COLLATE NOCASE LIKE ${like}`,
				content: or(sql`${email.text} COLLATE NOCASE LIKE ${like}`, sql`${email.content} COLLATE NOCASE LIKE ${like}`),
				sender: sql`${email.name} COLLATE NOCASE LIKE ${like}`,
				senderAddress: sql`${email.sendEmail} COLLATE NOCASE LIKE ${like}`,
				recipientAddress: sql`${email.toEmail} COLLATE NOCASE LIKE ${like}`,
			};
			if (byType[searchType]) conditions.push(byType[searchType]);
		}
		if (startDate) conditions.push(sql`${email.createTime} >= ${startDate}`);
		if (endDate) conditions.push(sql`${email.createTime} <= ${endDate}`);
		return conditions;
	},
	async removeByEmailIds(c, emailIds) {
		await orm(c).delete(star).where(inArray(star.emailId, emailIds)).run();
	},

	async removeByUserIds(c, userIds) {
		await orm(c).delete(star).where(inArray(star.userId, userIds)).run();
	}
};

export default starService;
