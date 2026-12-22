import http from '@/axios/index.js';

// fork 新增（第二批）：自定义文件夹 / 标签 / 收信规则
export function folderList() {
    return http.get('/folder/list')
}
export function folderAdd(name) {
    return http.post('/folder/add', {name})
}
export function folderUpdate(folderId, name, sort = 0) {
    return http.put('/folder/update', {folderId, name, sort})
}
export function folderDelete(folderId) {
    return http.delete('/folder/delete?folderId=' + folderId)
}
export function emailMoveToFolder(emailIds, customFolderId) {
    return http.put('/email/moveToFolder', {emailIds, customFolderId})
}

export function tagList() {
    return http.get('/tag/list')
}
export function tagAdd(name, color) {
    return http.post('/tag/add', {name, color})
}
export function tagUpdate(tagId, name, color, sort = 0) {
    return http.put('/tag/update', {tagId, name, color, sort})
}
export function tagDelete(tagId) {
    return http.delete('/tag/delete?tagId=' + tagId)
}
export function emailSetTag(emailIds, tagId, remove = false) {
    return http.put('/email/tag', {emailIds, tagId, remove})
}

export function ruleList() {
    return http.get('/rule/list')
}
export function ruleAdd(data) {
    return http.post('/rule/add', data)
}
export function ruleUpdate(data) {
    return http.put('/rule/update', data)
}
export function ruleToggle(ruleId, enabled) {
    return http.put('/rule/toggle', {ruleId, enabled})
}
export function ruleDelete(ruleId) {
    return http.delete('/rule/delete?ruleId=' + ruleId)
}
