import http from "@/axios/index.js";

export function starAdd(emailId) {
    return http.post('/star/add', {emailId})
}

export function starCancel(emailId) {
    return http.delete('/star/cancel', {params: {emailId}})
}

export function starList(emailId,size,full,order,searchParams = {}) {
    const {type: searchType, text, startDate, endDate} = searchParams
    return http.get('/star/list', {params: {emailId,size,full,order,text,searchType,startDate,endDate}})
}