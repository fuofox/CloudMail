import {createRouter, createWebHistory} from 'vue-router'
import NProgress from 'nprogress';
import {useUiStore} from "@/store/ui.js";
import {useSettingStore} from "@/store/setting.js";
import {cvtR2Url} from "@/utils/convert.js";

const routes = [
    {
        path: '/',
        name: 'layout',
        redirect: '/inbox',
        component: () => import('@/layout/index.vue'),
        children: [
            {
                path: '/inbox',
                name: 'email',
                component: () => import('@/views/email/index.vue'),
                meta: {
                    title: 'inbox',
                    name: 'email',
                    menu: true
                }
            },
            {
                path: '/:mailbox(inbox|starred|sent|all-mail|archived|spam|snoozed|folder|tag|search|noone|recycle)/messages',
                name: 'content',
                component: () => import('@/views/content/index.vue'),
                meta: {
                    title: 'message',
                    name: 'content',
                    menu: false
                }
            },
            {
                path: '/archived',
                name: 'archive',
                component: () => import('@/views/folder/index.vue'),
                props: { folder: 1 },
                meta: { title: 'archived', name: 'archive', menu: true }
            },
            {
                path: '/spam',
                name: 'spam',
                component: () => import('@/views/folder/index.vue'),
                props: { folder: 2 },
                meta: { title: 'spamBox', name: 'spam', menu: true }
            },
            {
                path: '/recycle',
                name: 'recycle',
                component: () => import('@/views/recycle/index.vue'),
                meta: { title: 'recycleBin', name: 'recycle', menu: true }
            },
            {
                path: '/snoozed',
                name: 'snoozed',
                component: () => import('@/views/snoozed/index.vue'),
                meta: { title: 'snoozed', name: 'snoozed', menu: true }
            },
            {
                path: '/folders/:id',
                name: 'custom-folder',
                component: () => import('@/views/organize-list/index.vue'),
                props: route => ({ mode: 'folder', id: Number(route.params.id) }),
                meta: { title: 'folders', name: 'custom-folder', menu: true }
            },
            {
                path: '/tags/:id',
                name: 'tag-list',
                component: () => import('@/views/organize-list/index.vue'),
                props: route => ({ mode: 'tag', id: Number(route.params.id) }),
                meta: { title: 'tags', name: 'tag-list', menu: true }
            },
            {
                path: '/search',
                name: 'search',
                component: () => import('@/views/search/index.vue'),
                meta: { title: 'globalSearch', name: 'search', menu: true }
            },
            {
                path: '/rules',
                name: 'rules',
                component: () => import('@/views/rules/index.vue'),
                meta: { title: 'rules', name: 'rules', menu: true }
            },
            {
                path: '/contacts',
                name: 'contact',
                component: () => import('@/views/contact/index.vue'),
                meta: { title: 'contacts', name: 'contact', menu: true }
            },
            {
                path: '/settings',
                name: 'setting',
                component: () => import('@/views/setting/index.vue'),
                meta: {
                    title: 'settings',
                    name: 'setting',
                    menu: true
                }
            },
            {
                path: '/starred',
                name: 'star',
                component: () => import('@/views/star/index.vue'),
                meta: {
                    title: 'starBox',
                    name: 'star',
                    menu: true
                }
            },
        ]

    },
    {
        path: '/messages',
        redirect: '/inbox/messages'
    },
    {
        path: '/login',
        name: 'login',
        component: () => import('@/views/login/index.vue')
    },
    {
        path: '/test',
        name: 'test',
        component: () => import('@/views/test/index.vue')
    },
    {
        path: '/:pathMatch(.*)*',
        name: '404',
        component: () => import('@/views/404/index.vue')
    }
]


const router = createRouter({
    history: createWebHistory(import.meta.env.BASE_URL),
    routes
})

NProgress.configure({
    showSpinner: false,   // 不显示旋转图标
    trickleSpeed: 50,    // 自动递增速度
    minimum: 0.1          // 最小百分比
});

let timer
let first = true

router.beforeEach((to, from, next) => {

    if (timer) {
        clearTimeout(timer)
    }

    if (!first) {
        timer = setTimeout(() => {
            NProgress.start()
        }, 100)
    }

    const token = localStorage.getItem('token')

    if (!token && !to.path.startsWith('/login')) {
        return next({name: 'login'})
    }

    if (!token && to.path.startsWith('/login')) {
        loadBackground(next)
        return
    }

    if (token && to.path.startsWith('/login')) {
        return next(from.path)
    }

    next()

})

function loadBackground(next) {

    const settingStore = useSettingStore();

    if (settingStore.settings.background) {

        const src = cvtR2Url(settingStore.settings.background);

        const img = new Image();
        img.src = src;

        img.onload = () => {
            next()
        };

        img.onerror = () => {
            console.warn("背景图片加载失败:", img.src);
            next()
        };

        setTimeout(() => {
            console.warn("背景加载超时，已放行");
            next()
        }, 3000)

    } else {
        next()
    }

}

router.afterEach((to) => {

    clearTimeout(timer)
    if (first) {
        removeLoading()
    } else {
        NProgress.done();
    }

    const uiStore = useUiStore()
    if (to.meta.menu) {
        if (['content', 'email', 'send'].includes(to.meta.name)) {
            uiStore.accountShow = window.innerWidth > 767;
        } else {
            uiStore.accountShow = false
        }
    }

    if (window.innerWidth < 1025) {
        uiStore.asideShow = false
    }

    first = false
})

function removeLoading() {
    const doc = document.getElementById('loading-first');
    if (!doc) {
        return;
    }

    doc.remove()
}

export default router
