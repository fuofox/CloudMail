import http from '@/axios/index.js';

export function emailList(accountId, allReceive, emailId, timeSort, size, type, full, searchParams = {}) {
    const {type: searchType, text, startDate, endDate, folder, customFolderId, tagId, snoozed, order, global, recycle} = searchParams
    return http.get('/email/list', {params: {accountId, allReceive, emailId, timeSort, size, type, full, searchType, text, startDate, endDate, folder, customFolderId, tagId, snoozed, order, global, recycle}})
}

export function emailSnooze(emailIds, snoozeUntil) {
    return http.put('/email/snooze', {emailIds, snoozeUntil})
}

export function emailDelete(emailIds) {
    return http.delete('/email/delete?emailIds=' + emailIds)
}

export function emailLatest(emailId, accountId, allReceive) {
    return http.get('/email/latest', {params: {emailId, accountId, allReceive}, noMsg: true, timeout: 35 * 1000})
}

export function emailRead(emailIds) {
    return http.put('/email/read', {emailIds})
}

export function emailSend(form,progress) {
    return http.post('/email/send', form,{
        onUploadProgress: (e) => {
            progress(e)
        },
        noMsg: true
    })
}

export function emailUnread(emailIds) {
    return http.put('/email/unread', {emailIds})
}

export function emailMove(emailIds, folder) {
    return http.put('/email/move', {emailIds, folder})
}

// 红尘整合第 6 批：回收站
export function recycleRestore(emailIds) {
    return http.put('/email/recycleRestore', {emailIds})
}
export function recycleDelete(emailIds) {
    return http.delete('/email/recycleDelete?emailIds=' + emailIds)
}
export function recycleEmpty() {
    return http.delete('/email/recycleEmpty')
}

export function emailStorage() {
    return http.get('/email/storage')
}

// AI 批次：AI 摘要（手动触发，服务端缓存；force 重新生成）
export function emailAiSummary(emailId, force = false) {
    return http.post('/email/aiSummary', {emailId, force}, {timeout: 60 * 1000, noMsg: true})
}

// AI/借鉴第二批：附件文本提取（文本/PDF/图片OCR，服务端缓存）
export function emailAttText(attId) {
    return http.post('/email/attText', {attId}, {timeout: 90 * 1000, noMsg: true})
}

// AI 翻译：target auto/zh/en，服务端缓存
export function emailAiTranslate(emailId, target = 'auto') {
    return http.post('/email/aiTranslate', {emailId, target}, {timeout: 120 * 1000, noMsg: true})
}
