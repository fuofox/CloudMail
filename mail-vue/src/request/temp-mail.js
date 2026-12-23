import http from '@/axios/index.js';

// AI/借鉴第二批：临时邮箱 TTL
export function tempMailList() {
    return http.get('/temp-mail/list')
}
export function tempMailAdd(form) {
    return http.post('/temp-mail/add', form)
}
export function tempMailDisable(tempId) {
    return http.put('/temp-mail/disable', {tempId})
}
export function tempMailRenew(tempId, ttl) {
    return http.put('/temp-mail/renew', {tempId, ttl})
}
