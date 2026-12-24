import PostalMime from 'postal-mime';
import emailService from '../service/email-service';
import accountService from '../service/account-service';
import settingService from '../service/setting-service';
import attService from '../service/att-service';
import constant from '../const/constant';
import fileUtils from '../utils/file-utils';
import { emailConst, isDel, settingConst } from '../const/entity-const';
import emailUtils from '../utils/email-utils';
import roleService from '../service/role-service';
import userService from '../service/user-service';
import telegramService from '../service/telegram-service';
import aiService from '../service/ai-service';
import webhookService from '../service/webhook-service';
import ruleService, { auditForward, forwardRateOk } from '../service/rule-service';
import { parseAuthenticationResults, collectAuthHeader } from '../utils/auth-assess';
import { notifyMailWs } from '../websocket/notify';
import { extractVerifyLink } from '../utils/verify-link';
import tempMailService from '../service/temp-mail-service';

export async function email(message, env, ctx) {

	try {

		const {
			receive,
			tgChatId,
			tgBotStatus,
			forwardStatus,
			forwardEmail,
			webhookStatus,
			webhookUrl,
			webhookRetry,
			webhookSecret,
			webhookFullPayload,
			ruleEmail,
			ruleType,
			r2Domain,
			noRecipient,
			blackSubject,
			blackContent,
			blackFrom,
			aiCode,
			aiCodeFilter
		} = await settingService.query({ env });

		if (receive === settingConst.receive.CLOSE) {
			message.setReject('Service suspended');
			return;
		}

		const reader = message.raw.getReader();
		let content = '';

		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			content += new TextDecoder().decode(value);
		}

		const email = await PostalMime.parse(content);


		const blockFlag = checkBlock(blackSubject, blackContent, blackFrom, email);

		if (blockFlag) {
			message.setReject('Message rejected');
			return;
		}

		let account = await accountService.selectByEmailIncludeDel({ env: env }, message.to);

		if (!account) {
			const baseEmail = emailUtils.getBaseEmail(message.to);
			if (baseEmail && baseEmail !== message.to) {
				account = await accountService.selectByEmailIncludeDel({ env: env }, baseEmail);
			}
		}

		// AI/借鉴第二批：临时邮箱——有效地址归主人收件箱；过期/停用按无人收件/拒收处理
		let tempMail = null;
		if (!account) {
			const lookup = await tempMailService.lookupForReceive({ env }, message.to);
			if (lookup?.active) tempMail = lookup.row;
		}

		if (!account && !tempMail && noRecipient === settingConst.noRecipient.CLOSE) {
			message.setReject('Recipient not found');
			return;
		}

		let userRow = {}

		if (account) {
			 userRow = await userService.selectByIdIncludeDel({ env: env }, account.userId);
		} else if (tempMail) {
			 userRow = await userService.selectByIdIncludeDel({ env: env }, tempMail.user_id);
		}

		if (account && userRow.email !== env.admin) {

			let { banEmail, availDomain } = await roleService.selectByUserId({ env: env }, account.userId);

			if (!roleService.hasAvailDomainPerm(availDomain, message.to)) {
				message.setReject('The recipient is not authorized to use this domain.');
				return;
			}

			if(roleService.isBanEmail(banEmail, email.from.address)) {
				message.setReject('The recipient is disabled from receiving emails.');
				return;
			}

		}


		if (!email.to) {
			email.to = [{ address: message.to, name: emailUtils.getName(message.to)}]
		}

		const toName = email.to.find(item => item.address === message.to)?.name || '';
		const code = await aiService.extractCode({ env }, email, { aiCode, aiCodeFilter });
		// AI 批次：验证链接提取（规则打分，不耗 AI 额度；失败不阻断收信）
		let verifyLink = '';
		try {
			verifyLink = extractVerifyLink({ subject: email.subject, text: email.text, html: email.html });
		} catch (e) {
			console.warn('验证链接提取失败: ', e.message);
		}
		const fromAddress = email.from?.address || '';
		// fork 新增（第三批）：安全评估，解析 Authentication-Results（无头记 unknown 不造假）
		const auth = parseAuthenticationResults(collectAuthHeader(message, email), fromAddress);

		const params = {
			toEmail: message.to,
			toName: toName,
			sendEmail: fromAddress,
			name: email.from?.name || emailUtils.getName(fromAddress),
			senderEmail: message.from || '',
			subject: email.subject,
			code,
			verifyLink,
			content: email.html,
			text: email.text,
			cc: email.cc ? JSON.stringify(email.cc) : '[]',
			bcc: email.bcc ? JSON.stringify(email.bcc) : '[]',
			recipient: JSON.stringify(email.to),
			inReplyTo: email.inReplyTo,
			relation: email.references,
			messageId: email.messageId,
			userId: account ? account.userId : (tempMail ? tempMail.user_id : 0),
			accountId: account ? account.accountId : 0,
			authSpf: auth.spf,
			authDkim: auth.dkim,
			authDmarc: auth.dmarc,
			riskScore: auth.riskScore,
			isDel: isDel.DELETE,
			status: emailConst.status.SAVING
		};

		const attachments = [];
		const cidAttachments = [];

		for (let item of email.attachments) {
			let attachment = { ...item };
			attachment.key = constant.ATTACHMENT_PREFIX + await fileUtils.getBuffHash(attachment.content) + fileUtils.getExtFileName(item.filename);
			attachment.size = item.content.length ?? item.content.byteLength;
			attachments.push(attachment);
			if (attachment.contentId) {
				cidAttachments.push(attachment);
			}
		}

		let emailRow = await emailService.receive({ env }, params, cidAttachments, r2Domain);

		attachments.forEach(attachment => {
			attachment.emailId = emailRow.emailId;
			attachment.userId = emailRow.userId;
			attachment.accountId = emailRow.accountId;
		});

		try {
			if (attachments.length > 0) {
				await attService.addAtt({ env }, attachments);
			}
		} catch (e) {
			console.error(e);
		}

		emailRow = await emailService.completeReceive({ env }, (account || tempMail) ? emailConst.status.RECEIVE : emailConst.status.NOONE, emailRow.emailId);

		// AI/借鉴第二批：临时地址收信计数 + 打「临时」标签（失败不阻断收信）
		if (tempMail) {
			try { await tempMailService.markReceived({ env }, tempMail, emailRow.emailId); }
			catch (e) { console.warn('临时邮箱打标签失败: ', e.message); }
		}

		// fork 新增（第二批）：收信规则（入库后、推送/转发通知前执行，不影响验证码识别）
		const ruleResult = await ruleService.applyOnReceive({ env }, emailRow, message);
		// D8：规则 delete/spam 阻断一切外发（TG/全局转发/webhook），
		// 被删/判垃圾邮件不外泄；站内 WS 通知不受影响。
		const blockExternal = !!(ruleResult?.deleted || ruleResult?.spam);

		// 有账号才推个人收件箱；无人收件（无 account / userId=0）只推全部邮件。
		notifyMailWs(env, ctx, emailRow);

		if (ruleType === settingConst.ruleType.RULE) {
			if (!emailService.matchForwardRule({
				ruleEmail,
				userEmail: userRow?.email
			})) {
				return;
			}
		}

		//转发到TG（红尘第 4 批：分类开关/规则删除不推在 sendEmailToBot 内判断）
		if (!blockExternal) {
			await telegramService.sendEmailToBot({ env }, emailRow)
		}

		//转发到其他邮箱（D8：审计 + 限速；所有权由 CF 已验证目的地兜底）
		if (!blockExternal && forwardStatus === settingConst.forwardStatus.OPEN && forwardEmail) {

			const emails = forwardEmail.split(',').map(e => e.trim()).filter(Boolean);

			await Promise.all(emails.map(async email => {

				try {
					if (!(await forwardRateOk({ env }, emailRow.userId, email))) {
						await auditForward({ env }, emailRow, email, 'global', 'rate-limited');
						return;
					}
					await message.forward(email);
					await auditForward({ env }, emailRow, email, 'global', 'ok');
				} catch (e) {
					console.error(`转发邮箱 ${email} 失败：`, e);
					await auditForward({ env }, emailRow, email, 'global', 'failed');
				}

			}));

		}

		//转发到 Webhook
		if (!blockExternal && webhookStatus === settingConst.webhookStatus.OPEN && webhookUrl) {
			await webhookService.sendEmail({ env }, emailRow, webhookUrl, webhookRetry, webhookSecret, webhookFullPayload);
		}

	} catch (e) {
		console.error('邮件接收异常: ', e);
		throw e
	}
}

function checkBlock(blackSubjectStr, blackContentStr, blackFromStr, email) {

	const blackFromList = blackFromStr ? blackFromStr.split(',') : []
	const blackContentList = blackContentStr ? blackContentStr.split(',') : []
	const blackSubjectList = blackSubjectStr ? blackSubjectStr.split(',') : []

	for (const blackSubject of blackSubjectList) {
		if (email.subject?.includes(blackSubject)) {
			return true
		}
	}

	for (const blackContent of blackContentList) {
		if (email.html?.includes(blackContent) || email.text?.includes(blackContent)) {
			return true
		}
	}

	for (const blackFrom of blackFromList) {
		if (email.from.address === blackFrom || emailUtils.getDomain(email.from.address) === blackFrom) {
			return true
		}
	}

	return false

}
