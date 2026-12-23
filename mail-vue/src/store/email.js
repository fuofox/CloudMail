import { defineStore } from 'pinia'
import { EmailUnreadEnum } from '@/enums/email-enum.js'
import { proxyEmailImages, sanitizeEmailHtml } from '@/utils/email-html.js'

export const useEmailStore = defineStore('email', {
    state: () => ({
        deleteIds: 0,
        starScroll: null,
        emailScroll: null,
        cancelStarEmailId: 0,
        addStarEmailId: 0,
        contentData: {
            email: null,
            delType: null,
            showStar: true,
            showReply: true,
            showUnread: false
        },
        sendScroll: null,
        archiveScroll: null,
        spamScroll: null,
        snoozeScroll: null,
        splitOpen: false,
        // 红尘整合第3批：统一排序（desc 最新在前 / asc 最早在前），各列表共用
        listOrder: localStorage.getItem('cloud-mail-list-order') === 'asc' ? 'asc' : 'desc',
        detailMap: {},
        searchParams: {
            text: '',
            type: 'subject',
            startDate: '',
            endDate: '',
        },
    }),
    persist: {
        pick: ['contentData'],
    },
    actions: {
        // 删除/移出列表通知：带时间戳确保相同 ids 也能触发各列表 watcher 即时移除
        markDeleted(ids) {
            const list = (Array.isArray(ids) ? ids : [ids]).map(Number).filter(Boolean)
            if (!list.length) return
            for (const id of list) delete this.detailMap[id]
            this.deleteIds = {ids: list, ts: Date.now()}
        },
        setListOrder(order) {
            this.listOrder = order === 'asc' ? 'asc' : 'desc'
            localStorage.setItem('cloud-mail-list-order', this.listOrder)
        },
        setSearchParams(params) {
            this.searchParams = {
                ...this.searchParams,
                ...params,
            }
        },
        fetchList(request) {
            return request(0).then(data => {
                request(1).then(fullData => {
                    const list = Array.isArray(fullData) ? fullData : fullData?.list
                    this.applyFullList(list)
                }).catch(e => {
                    console.error(e)
                })
                return data
            })
        },
        applyFullList(list) {
            if (!list?.length) return
            const currentId = this.contentData.email?.emailId
            for (const item of list) {
                if (!item?.emailId) continue
                if (item.content) {
                    item.content = sanitizeEmailHtml(item.content)
                    item.content = proxyEmailImages(item.content, item.emailId)
                }
                if (!item.attList) item.attList = []
                // 完整列表可能早于「标已读」返回，避免把本地已读状态盖回未读
                const prev = this.detailMap[item.emailId]
                const keepRead = prev?.unread === EmailUnreadEnum.READ
                    || (currentId === item.emailId && this.contentData.email?.unread === EmailUnreadEnum.READ)
                if (keepRead) {
                    item.unread = EmailUnreadEnum.READ
                }
                this.detailMap[item.emailId] = item
                if (currentId && item.emailId === currentId) {
                    this.contentData.email = item
                }
            }
        },
        toContentEmail(email) {
            const id = email?.emailId
            if (id && this.detailMap[id]) {
                return this.detailMap[id]
            }
            return {
                ...email,
                emailId: id || 0,
                content: '',
                text: '',
                attList: [],
                recipient: email?.recipient || '[]',
            }
        },
        markListRead(emailId) {
            const scrolls = [this.emailScroll, this.starScroll, this.sendScroll, this.archiveScroll, this.spamScroll, this.snoozeScroll]
            for (const scroll of scrolls) {
                const list = scroll?.emailList
                if (!list?.length) continue
                const item = list.find(e => e.emailId === emailId)
                if (item) item.unread = EmailUnreadEnum.READ
            }
        },
        markListUnread(emailId) {
            const scrolls = [this.emailScroll, this.starScroll, this.sendScroll, this.archiveScroll, this.spamScroll, this.snoozeScroll]
            for (const scroll of scrolls) {
                const list = scroll?.emailList
                if (!list?.length) continue
                const item = list.find(e => e.emailId === emailId)
                if (item) item.unread = EmailUnreadEnum.UNREAD
            }
            if (this.detailMap[emailId]) this.detailMap[emailId].unread = EmailUnreadEnum.UNREAD
        },
    },
})
