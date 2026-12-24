// 域名后缀下拉统一排序：按域名长度（不含 @）从短到长，同长度字母序。
// 接口下发的 domainList 一律经此排序，前端默认选中即最短域名。
export function sortDomains(list) {
	return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
		const da = String(a).replace(/^@/, '').toLowerCase();
		const db = String(b).replace(/^@/, '').toLowerCase();
		return da.length - db.length || da.localeCompare(db);
	});
}
