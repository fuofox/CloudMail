import JwtUtils from '../utils/jwt-utils';
import constant from '../const/constant';
import KvConst from '../const/kv-const';

const userContext = {
	getUserId(c) {
		return c.get('user').userId;
	},

	getUser(c) {
		return c.get('user');
	},

	// A10：完整会话校验（JWT 签名+代次+KV 会话 token 仍有效+用户未禁用/注销），
	// 供 websiteConfig 等匿名入口判断「是否已登录」——仅验 JWT 签名不够，
	// 已登出/被吊销的旧 token 不应再拿到域名列表等登录后信息。
	async getSessionUser(c) {
		try {
			const jwt = c.req.header(constant.TOKEN_HEADER);
			if (!jwt) return null;
			const payload = await JwtUtils.verifyToken(c, jwt);
			if (!payload || payload.gen !== constant.AUTH_GEN || payload.scope) return null;
			const authInfo = await c.env.kv.get(KvConst.AUTH_INFO + payload.userId, { type: 'json' });
			if (!authInfo || !Array.isArray(authInfo.tokens) || !authInfo.tokens.includes(payload.token)) return null;
			const u = authInfo.user || {};
			if (Number(u.isDel) === 1 || Number(u.status) === 1) return null;
			return u;
		} catch {
			return null;
		}
	},

	async getToken(c) {
		const jwt = c.req.header(constant.TOKEN_HEADER);
		const result = await JwtUtils.verifyToken(c,jwt);
		return result?.token;
	},
};
export default userContext;
