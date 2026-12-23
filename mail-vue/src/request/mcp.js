import http from '@/axios/index.js';

// AI 批次：MCP API Key 管理 + 服务端草稿（个人设置「AI 与 MCP」卡片 / 草稿箱合并）

export function mcpKeyList() {
    return http.get('/mcp/keys')
}

export function mcpKeyCreate(data) {
    return http.post('/mcp/keys', data)
}

export function mcpKeyUpdate(id, data) {
    return http.put(`/mcp/keys/${id}`, data)
}

export function mcpKeyDelete(id) {
    return http.delete(`/mcp/keys/${id}`)
}

export function serverDraftList() {
    return http.get('/draft/list')
}

export function serverDraftUpdate(id, data) {
    return http.put(`/draft/update/${id}`, data)
}

export function serverDraftDelete(id) {
    return http.delete(`/draft/delete/${id}`)
}
