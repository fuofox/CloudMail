// [S66] 联系人缓存：联系人页与详情页共用，避免每进一封邮件就请求一次。
// 记录 ownerToken，换账号后自动重新拉取，杜绝串号数据。
import { defineStore } from 'pinia'
import { contactList } from '@/request/contact.js'

export const useContactStore = defineStore('contact', {
    state: () => ({
        list: [],
        loaded: false,
        ownerToken: '',
    }),
    actions: {
        async fetchList(force = false) {
            const token = localStorage.getItem('token') || ''
            if (!force && this.loaded && this.ownerToken === token) return this.list
            const data = await contactList()
            this.list = data?.list || []
            this.loaded = true
            this.ownerToken = token
            return this.list
        },
        isAdded(email) {
            const target = String(email || '').trim().toLowerCase()
            if (!target) return false
            return this.list.some(item => item.email === target)
        },
        reset() {
            this.list = []
            this.loaded = false
            this.ownerToken = ''
        }
    }
})
