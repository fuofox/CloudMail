// [S66] 联系人请求层
import http from "@/axios/index.js";

export function contactList(text) {
    return http.get('/contact/list', {params: {text}})
}

export function contactAdd(data) {
    return http.post('/contact/add', data)
}

export function contactUpdate(data) {
    return http.put('/contact/update', data)
}

export function contactDelete(contactId) {
    return http.delete('/contact/delete', {params: {contactId}})
}

export function contactBatchAdd(emails) {
    return http.post('/contact/batchAdd', {emails})
}
