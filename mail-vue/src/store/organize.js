import { defineStore } from 'pinia'
import { folderList, tagList } from "@/request/organize.js";

// fork 新增（第二批）：自定义文件夹与标签的共享状态（导航/列表菜单/阅读区共用）
export const useOrganizeStore = defineStore('organize', {
    state: () => ({
        folders: [],
        tags: [],
        loaded: false,
        version: 0
    }),
    actions: {
        async load(force = false) {
            if (this.loaded && !force) return
            try {
                const [folders, tags] = await Promise.all([folderList(), tagList()])
                this.folders = Array.isArray(folders) ? folders : []
                this.tags = Array.isArray(tags) ? tags : []
                this.loaded = true
                this.version++
            } catch (e) { console.error(e) }
        },
        async refresh() {
            await this.load(true)
        }
    }
})
