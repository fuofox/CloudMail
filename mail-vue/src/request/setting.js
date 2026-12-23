import http from '@/axios/index.js';

export function settingSet(setting) {
    return http.put('/setting/set', setting)
}

export function settingQuery() {
    return http.get('/setting/query')
}

export function websiteConfig() {
    return http.get('/setting/websiteConfig')
}

export function setBackground(background) {
    return http.put('/setting/setBackground',{background})
}

export function deleteBackground() {
    return http.delete('/setting/deleteBackground')
}

export function setBlackList(params) {
    return http.put('/setting/setBlacklist', params)
}
// 红尘整合第 4 批：Telegram 管理员层
export function tgStatus() { return http.get('/setting/tgStatus') }
export function tgDetectChatId() { return http.post('/setting/tgDetectChatId') }
export function tgTest() { return http.post('/setting/tgTest') }
export function tgBroadcast(text) { return http.post('/setting/tgBroadcast', {text}) }
export function tgInstallWebhook(origin) { return http.post('/setting/tgInstallWebhook', {origin}) }
export function tgUninstallWebhook() { return http.post('/setting/tgUninstallWebhook') }

// 批次 A：管理员网关状态（含心跳密钥，生成 install.sh 命令用）
export function imapGateway() { return http.get('/setting/imapGateway') }

// WebDAV 附件存储
export function webdavQuery() { return http.get('/setting/webdav') }
export function webdavSave(params) { return http.put('/setting/webdavSave', params) }
export function webdavTest(params) { return http.post('/setting/webdavTest', params) }

// 批次 C：发信渠道聚合（Resend/Plunk/AhaSend）
export function providersQuery() { return http.get('/setting/providers') }
export function providersSave(params) { return http.put('/setting/providerSave', params) }
export function providerTest(params) { return http.post('/setting/providerTest', params) }
