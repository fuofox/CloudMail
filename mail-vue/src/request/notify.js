import http from '@/axios/index.js';

// 批次 B：用户级 Telegram 绑定（自己的 bot 收自己账号邮件），全部只要登录，后端按 JWT userId 限定

export function notifyMine() {
    return http.get('/notify/mine')
}

export function notifySave(data) {
    return http.post('/notify/save', data)
}

export function notifySwitches(data) {
    return http.post('/notify/switches', data)
}

export function notifyDetect(token) {
    return http.post('/notify/detect', {token: token || ''})
}

export function notifyTest(token, chatId) {
    return http.post('/notify/test', {token: token || '', chatId: chatId || ''})
}

// noMsg：409（已有第三方 webhook）需前端弹覆盖确认，不能被拦截器先弹错误
export function notifyCmdInstall(origin, force = false) {
    return http.post('/notify/cmd/install', {origin, force}, {noMsg: true})
}

export function notifyCmdUninstall() {
    return http.post('/notify/cmd/uninstall')
}

export function notifyDelete() {
    return http.post('/notify/delete')
}
