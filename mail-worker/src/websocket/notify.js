// 无人收件通道共用的 Durable Object 名；个人收件箱用 userId。
// （历史名 all-email，C6 后范围仅无人收件，见下方推送条件。）
export const ALL_EMAIL_HUB = 'all-email';

// 新邮件入库后推送：有 userId 则通知该用户收件箱；
// 无人收件（status=NOONE / userId=0）才通知无人收件通道——
// 持 all-email:query 的订阅者不再收到全站普通邮件的到达元数据。
// 失败不影响收信，用 waitUntil 挂到当前 Worker 生命周期。
export function notifyMailWs(env, ctx, emailRow) {
	if (!env?.ws) {
		return;
	}

	const payload = {
		type: 'new_message',
		emailId: emailRow?.emailId,
		accountId: emailRow?.accountId,
		userId: emailRow?.userId || 0
	};

	const tasks = [];
	if (emailRow?.userId) {
		tasks.push(env.ws.getByName(String(emailRow.userId)).notify(payload));
	}
	// emailConst.status.NOONE = 7；无 userId 亦视为无人收件
	if (!emailRow?.userId || Number(emailRow.status) === 7) {
		tasks.push(env.ws.getByName(ALL_EMAIL_HUB).notify(payload));
	}

	const task = Promise.all(tasks).catch(err => {
		console.error('ws notify failed', err);
	});

	if (ctx && typeof ctx.waitUntil === 'function') {
		ctx.waitUntil(task);
	} else {
		void task;
	}
}

// Hono 请求里取 executionCtx 再推送（站内互发走 HTTP，没有独立的 email handler ctx）。
export function notifyMailWsFromContext(c, emailRow) {
	let ctx;
	try {
		ctx = c.executionCtx;
	} catch {
		ctx = undefined;
	}
	notifyMailWs(c.env, ctx, emailRow);
}
