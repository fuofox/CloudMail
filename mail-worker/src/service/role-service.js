import role from '../entity/role';
import orm from '../entity/orm';
import { eq, asc, inArray, and } from 'drizzle-orm';
import BizError from '../error/biz-error';
import rolePerm from '../entity/role-perm';
import perm from '../entity/perm';
import { permConst, roleConst } from '../const/entity-const';
import userService from './user-service';
import user from '../entity/user';
import verifyUtils from '../utils/verify-utils';
import { t } from '../i18n/i18n.js';
import emailUtils from '../utils/email-utils';
import { actorOf, assertPermSubset, assertRolePermSubset } from './perm-service';


// C2：role 字段白名单（防 isDefault/userId 等 mass assignment）
function roleFields(params) {
	const num = (v, d = 0) => {
		const n = Math.trunc(Number(v));
		return Number.isFinite(n) ? Math.max(0, Math.min(1000000, n)) : d;
	};
	return {
		name: String(params.name || '').slice(0, 64),
		key: String(params.key || '').slice(0, 64),
		description: params.description == null ? null : String(params.description).slice(0, 255),
		banEmailType: Number(params.banEmailType) === 1 ? 1 : 0,
		sort: num(params.sort),
		sendCount: num(params.sendCount),
		sendType: params.sendType === 'day' ? 'day' : 'count',
		accountCount: num(params.accountCount),
	};
}

async function assertCanManageRole(c, roleRow) {
	const actor = actorOf(c);
	if (actor.isEnvAdmin) return;
	if (!roleRow) return;
	// 不能改自己所属角色 / 默认角色（防自提权与改注册默认权限）
	const me = await orm(c).select({ type: user.type }).from(user).where(eq(user.userId, actor.userId)).get();
	if (me && Number(me.type) === Number(roleRow.roleId)) {
		throw new BizError('不能修改自己所属的角色', 403);
	}
	if (roleRow.isDefault) {
		throw new BizError('不能修改默认角色', 403);
	}
	await assertRolePermSubset(c, roleRow.roleId);
}

const roleService = {

	async add(c, params, userId) {
		// 权限简化（2026-12-24）：只保留「管理 / 用户」两档，不再新增角色
		throw new BizError('权限已简化为管理/用户两档，不能新增角色', 403);

		let { name, permIds, banEmail, availDomain } = params;
		permIds = Array.isArray(permIds) ? permIds : [];
		banEmail = Array.isArray(banEmail) ? banEmail : [];
		availDomain = Array.isArray(availDomain) ? availDomain : [];
		// C2：赋权子集校验
		await assertPermSubset(c, permIds);

		if (!name) {
			throw new BizError(t('emptyRoleName'));
		}

		let roleRow = await orm(c).select().from(role).where(eq(role.name, name)).get();

		const notEmailIndex = banEmail.findIndex(item => (!verifyUtils.isEmail(item) && !verifyUtils.isDomain(item)) && item !== "*");

		if (notEmailIndex > -1) {
			throw new BizError(t('notEmail'));
		}

		banEmail = banEmail.join(',');

		availDomain = availDomain.join(',');

		roleRow = await orm(c).insert(role).values({...roleFields(params), banEmail, availDomain, isDefault: 0, userId}).returning().get();

		if (permIds.length === 0) {
			return;
		}

		const rolePermList = permIds.map(permId => ({ permId, roleId: roleRow.roleId }));

		await orm(c).insert(rolePerm).values(rolePermList).run();


	},

	async roleList(c) {

		const roleList = await orm(c).select().from(role).orderBy(asc(role.sort)).all();
		const permList = await orm(c).select({ permId: perm.permId, roleId: rolePerm.roleId }).from(rolePerm)
			.leftJoin(perm, eq(perm.permId, rolePerm.permId))
			.where(eq(perm.type, permConst.type.BUTTON)).all();

		roleList.forEach(role => {
			role.banEmail = role.banEmail.split(",").filter(item => item !== "");
			role.availDomain = role.availDomain.split(",").filter(item => item !== "");
			role.permIds = permList.filter(perm => perm.roleId === role.roleId).map(perm => perm.permId);
		});

		return roleList;
	},

	async setRole(c, params) {

		let { name, permIds, roleId, banEmail, availDomain } = params;
		permIds = Array.isArray(permIds) ? permIds : [];
		banEmail = Array.isArray(banEmail) ? banEmail : [];
		availDomain = Array.isArray(availDomain) ? availDomain : [];

		if (!name) {
			throw new BizError(t('emptyRoleName'));
		}

		// C2：不能改自己/默认角色，赋权子集校验（isDefault 白名单外不写入）
		const existRole = await orm(c).select().from(role).where(eq(role.roleId, roleId)).get();
		if (!existRole) throw new BizError(t('roleNotExist'));
		await assertCanManageRole(c, existRole);
		await assertPermSubset(c, permIds);

		const notEmailIndex = banEmail.findIndex(item => (!verifyUtils.isEmail(item) && !verifyUtils.isDomain(item)) && item !== "*")

		if (notEmailIndex > -1) {
			throw new BizError(t('notEmail'));
		}

		banEmail = banEmail.join(',')

		availDomain = availDomain.join(',')

		await orm(c).update(role).set({...roleFields(params), banEmail, availDomain}).where(eq(role.roleId, roleId)).run();
		await orm(c).delete(rolePerm).where(eq(rolePerm.roleId, roleId)).run();

		if (permIds.length > 0) {
			const rolePermList = permIds.map(permId => ({ permId, roleId: roleId }));
			await orm(c).insert(rolePerm).values(rolePermList).run();
		}

	},

	async delete(c, params) {
		throw new BizError('权限已简化为管理/用户两档，不能删除角色', 403);

		const { roleId } = params;

		const roleRow = await orm(c).select().from(role).where(eq(role.roleId, roleId)).get();

		if (!roleRow) {
			throw new BizError(t('notExist'));
		}

		if (roleRow.isDefault) {
			throw new BizError(t('delDefRole'));
		}

		await assertCanManageRole(c, roleRow);

		const defRoleRow = await orm(c).select().from(role).where(eq(role.isDefault, roleConst.isDefault.OPEN)).get();

		await userService.updateAllUserType(c, defRoleRow.roleId, roleId);

		await orm(c).delete(rolePerm).where(eq(rolePerm.roleId, roleId)).run();
		await orm(c).delete(role).where(eq(role.roleId, roleId)).run();

	},

	roleSelectUse(c) {
		return orm(c).select({ name: role.name, roleId: role.roleId, isDefault: role.isDefault }).from(role).orderBy(asc(role.sort)).all();
	},

	async selectDefaultRole(c) {
		return await orm(c).select().from(role).where(eq(role.isDefault, roleConst.isDefault.OPEN)).get();
	},

	async setDefault(c, params) {
		// C2：改默认角色仅 env.admin（默认角色决定新注册用户权限）
		if (!actorOf(c).isEnvAdmin) {
			throw new BizError('只有超级管理员可以修改默认角色', 403);
		}
		const roleRow = await orm(c).select().from(role).where(eq(role.roleId, params.roleId)).get();
		if (!roleRow) {
			throw new BizError(t('roleNotExist'));
		}
		// 默认角色只能是「用户」，防新注册用户直接获得管理权限
		if (roleRow.name === '管理') {
			throw new BizError('管理角色不能设为注册默认角色', 403);
		}
		await orm(c).update(role).set({ isDefault: 0 }).run();
		await orm(c).update(role).set({ isDefault: 1 }).where(eq(role.roleId, params.roleId)).run();
	},

	selectById(c, roleId) {
		return orm(c).select().from(role).where(eq(role.roleId, roleId)).get();
	},

	selectByIdsHasPermKey(c, types, permKey) {
		return orm(c).select({ roleId: role.roleId, sendType: role.sendType, sendCount: role.sendCount }).from(perm)
			.leftJoin(rolePerm, eq(perm.permId, rolePerm.permId))
			.leftJoin(role, eq(role.roleId, rolePerm.roleId))
			.where(and(eq(perm.permKey, permKey), inArray(role.roleId, types))).all();
	},

	selectByIdsAndSendType(c, permKey, sendType) {
		return orm(c).select({ roleId: role.roleId }).from(perm)
			.leftJoin(rolePerm, eq(perm.permId, rolePerm.permId))
			.leftJoin(role, eq(role.roleId, rolePerm.roleId))
			.where(and(eq(perm.permKey, permKey), eq(role.sendType, sendType))).all();
	},

	selectByUserId(c, userId) {
		return orm(c).select(role).from(user).leftJoin(role, eq(role.roleId, user.type)).where(eq(user.userId, userId)).get();
	},

	hasAvailDomainPerm(availDomain, email) {

		availDomain = availDomain.split(',').filter(item => item !== '');

		if (availDomain.length === 0) {
			return true
		}

		const availIndex = availDomain.findIndex(item => {
			const domain = emailUtils.getDomain(email.toLowerCase());
			const availDomainItem = item.toLowerCase();
			return domain === availDomainItem
		})

		return availIndex > -1
	},

	selectByName(c, roleName) {
		return orm(c).select().from(role).where(eq(role.name, roleName)).get();
	},

	selectByUserIds(c, userIds) {

		if (!userIds || userIds.length === 0) {
			return [];
		}

		return orm(c).select({ ...role, userId: user.userId }).from(user).leftJoin(role, eq(role.roleId, user.type)).where(inArray(user.userId, userIds)).all();

	},

	isBanEmail(banEmail, fromEmail) {

		banEmail = banEmail.split(',').filter(item => item !== '');

		if (banEmail.includes('*')) {
			return true;
		}

		for (const item of banEmail) {

			if (verifyUtils.isDomain(item)) {

				const banDomain = item.toLowerCase();
				const receiveDomain = emailUtils.getDomain(fromEmail.toLowerCase());

				if (banDomain === receiveDomain) {
					return true;
				}

			} else {

				if (item.toLowerCase() === fromEmail.toLowerCase()) {

					return true;

				}

			}

		}

		return false;
	}
};

export default roleService;
