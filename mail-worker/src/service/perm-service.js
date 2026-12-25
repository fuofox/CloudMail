import orm from '../entity/orm';
import perm from '../entity/perm';
import { eq, ne, and, asc, inArray } from 'drizzle-orm';
import rolePerm from '../entity/role-perm';
import user from '../entity/user';
import role from '../entity/role';
import { permConst } from '../const/entity-const';
import { t } from '../i18n/i18n'
import BizError from '../error/biz-error';
import { isEnvAdminSession, isEnvAdminUserRow } from './env-admin';

const permService = {
	async tree(c) {
		const pList = await orm(c).select().from(perm).where(eq(perm.pid, 0)).orderBy(asc(perm.sort)).all();
		const cList = await orm(c).select().from(perm).where(ne(perm.pid, 0)).orderBy(asc(perm.sort)).all();

		cList.forEach(cItem => {
			cItem.name = t('perms.' + cItem.name)
		})

		pList.forEach(pItem => {
			pItem.name = t('perms.' + pItem.name)
			pItem.children = cList.filter(cItem => cItem.pid === pItem.permId)
		})
		return pList;
	},

	async userPermKeys(c, userId) {
		const userPerms = await orm(c).select({permKey: perm.permKey}).from(user)
			.leftJoin(role, eq(role.roleId,user.type))
			.rightJoin(rolePerm, eq(rolePerm.roleId,role.roleId))
			.leftJoin(perm, eq(rolePerm.permId,perm.permId))
			.where(and(eq(user.userId,userId),eq(perm.type,permConst.type.BUTTON)))
			.all();
		return userPerms.map(perm => perm.permKey);
	}
}

export default permService

// ---- 安全修复 C2：委托权限保护 ----
// env.admin 为超级管理员（不受角色权限限制）；其余持管理权限的用户是
// 「委托管理员」，只能在自己权限子集内赋权，且不能动 env.admin 本人。
export function actorOf(c) {
	const u = c.get?.('user') || {};
	return {
		userId: Number(u.userId) || 0,
		email: String(u.email || ''),
		isEnvAdmin: isEnvAdminSession(c, u)
	};
}

export async function actorPermIds(c) {
	const actor = actorOf(c);
	if (actor.isEnvAdmin) return null; // null = 不受限
	const rows = await orm(c).select({ permId: perm.permId }).from(user)
		.leftJoin(role, eq(role.roleId, user.type))
		.rightJoin(rolePerm, eq(rolePerm.roleId, role.roleId))
		.leftJoin(perm, eq(rolePerm.permId, perm.permId))
		.where(and(eq(user.userId, actor.userId), eq(perm.type, permConst.type.BUTTON)))
		.all();
	return new Set(rows.map(r => Number(r.permId)));
}

// 赋权子集校验：目标 permIds 必须 ⊆ 操作者自身权限（env.admin 除外）
export async function assertPermSubset(c, permIds) {
	const mine = await actorPermIds(c);
	if (mine === null) return;
	const ids = [...new Set((permIds || []).map(Number).filter(Boolean))];
	if (!ids.length) return;
	// 父节点（菜单分组）不算权限，只校验 BUTTON 权限子集
	const rows = await orm(c).select({ permId: perm.permId }).from(perm)
		.where(and(inArray(perm.permId, ids), eq(perm.type, permConst.type.BUTTON))).all();
	for (const r of rows) {
		if (!mine.has(Number(r.permId))) {
			throw new BizError('不能赋予超出自身权限范围的权限', 403);
		}
	}
}

// 按角色赋权子集校验（建号选角色 / 改用户角色 / 注册密钥绑角色）
export async function assertRolePermSubset(c, roleId) {
	const mine = await actorPermIds(c);
	if (mine === null) return;
	const rows = await orm(c).select({ permId: rolePerm.permId }).from(rolePerm)
		.leftJoin(perm, eq(perm.permId, rolePerm.permId))
		.where(and(eq(rolePerm.roleId, Number(roleId)), eq(perm.type, permConst.type.BUTTON)))
		.all();
	for (const r of rows) {
		if (!mine.has(Number(r.permId))) {
			throw new BizError('目标角色权限超出自身权限范围，不能赋予', 403);
		}
	}
}

// 拒以 env.admin 为操作目标（本人除外）：改密/禁用/删除/改角色/重置等
export async function assertNotEnvAdminTarget(c, target) {
	const actor = actorOf(c);
	if (actor.isEnvAdmin) return;
	// target 可为用户行 {userId,email}（主邮箱已切换时靠持有 env.admin 账号判定）
	// 或旧式邮箱字符串（仅直等 env.admin 时拦截，兼容未传行对象的调用方）
	const row = target && typeof target === 'object' ? target : { email: target };
	if (await isEnvAdminUserRow(c, row)) {
		throw new BizError('不能对超级管理员执行此操作', 403);
	}
}
