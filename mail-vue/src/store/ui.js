import { defineStore } from 'pinia'
import {applyThemeToDom, persistThemeId, storedThemeId} from '@/theme/themes.js'

export const useUiStore = defineStore('ui', {
    state: () => ({
        asideShow: window.innerWidth > 1024,
        asideCollapsed: false,
        contactKeyword: '',
        accountShow: false,
        backgroundLoading: true,
        changeNotice: 0,
        writerRef: null,
        changePreview: 0,
        previewData: {},
        key: 0,
        dark: false,
        theme: storedThemeId(),
        asideCount: {
            email: 0,
            send: 0,
            sysEmail: 0
        }
    }),
    actions: {
        showNotice() {
            this.changeNotice ++
        },
        setTheme(id) {
            const theme = applyThemeToDom(id)
            this.theme = theme.selectedId || theme.id
            this.dark = theme.dark
            persistThemeId(this.theme)
        },
        previewNotice(data) {
            this.previewData = data
            this.changePreview ++
        }
    },
    persist: {
        pick: ['accountShow','dark','theme','asideCollapsed'],
    },
})
