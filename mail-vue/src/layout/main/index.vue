<template>
  <div :class="accountShow && hasPerm('account:query') ? 'main-box-show' : 'main-box-hide'">
    <div :class="accountShow && hasPerm('account:query') ? 'block-show' : 'block-hide'" @click="uiStore.accountShow = false"></div>
    <account  :class="accountShow && hasPerm('account:query') ? 'show' : 'hide'" />
    <resize-handle v-if="accountShow && hasPerm('account:query')" pane="account" />
    <div class="cm-split" :class="{ 'cm-split-on': splitOn }">
      <router-view class="main-view cm-list-pane" v-slot="{ Component,route }">
        <keep-alive :include="['email','all-email','send','sys-setting','star','user','role','analysis','reg-key','draft']">
          <component :is="Component" :key="route.name"/>
        </keep-alive>
      </router-view>
      <template v-if="splitOn">
        <resize-handle pane="list" />
        <div class="cm-reading-pane">
          <content-view v-if="emailStore.splitOpen && emailStore.contentData.email" embedded />
          <div v-else class="cm-reading-empty">
            <Icon icon="lucide:mail-open" width="44" height="44" />
            <span>{{ $t('selectMessage') }}</span>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>
<script setup>
import account from '@/layout/account/index.vue'
import {useUiStore} from "@/store/ui.js";
import {useSettingStore} from "@/store/setting.js";
import {computed, onBeforeUnmount, onMounted, watch} from "vue";
import { useRoute } from 'vue-router'
import { hasPerm } from "@/perm/perm.js"
import ResizeHandle from '@/components/resize-handle/index.vue'
import ContentView from '@/views/content/index.vue'
import {useEmailStore} from "@/store/email.js";
import {SPLIT_MIN_WIDTH, SPLIT_ROUTES} from "@/theme/split.js";
import {Icon} from "@iconify/vue";
import {ref} from "vue";

const settingStore = useSettingStore()
const emailStore = useEmailStore()
const winWidth = ref(window.innerWidth)
const splitOn = computed(() => winWidth.value >= SPLIT_MIN_WIDTH && SPLIT_ROUTES.includes(route.name))
const uiStore = useUiStore();
const route = useRoute()
let  innerWidth =  window.innerWidth

let elNotification = null

const accountShow = computed(() => {
  return uiStore.accountShow && settingStore.settings.manyEmail === 0
})

watch(() => uiStore.changeNotice, () => {

  const settings = settingStore.settings

  let data = {
    notice: settings.notice,
    noticeWidth: settings.noticeWidth,
    noticeTitle: settings.noticeTitle,
    noticeContent: settings.noticeContent,
    noticeType: settings.noticeType,
    noticeDuration: settings.noticeDuration,
    noticePosition: settings.noticePosition,
    noticeOffset: settings.noticeOffset
  }

  showNotice(data)
})

watch(() => uiStore.changePreview, () => {
  showNotice(uiStore.previewData)
})

function showNotice(data) {

  if (data.notice === 1) {
    return;
  }

  if (elNotification) {
    elNotification.close()
  }

  const style = document.createElement('style');
  style.innerHTML = `
  .custom-notice.el-notification {
    --el-notification-width: min(${data.noticeWidth}px,calc(100% - 30px)) !important;
  }
  `;

  document.head.appendChild(style);

  elNotification = ElNotification({
    title: data.noticeTitle,
    message: `<div style="width: 100%;height: 100%;">${data.noticeContent}</div>`,
    type: data.noticeType === 'none' ? '' : data.noticeType,
    duration: data.noticeDuration,
    position: data.noticePosition,
    offset: data.noticeOffset,
    dangerouslyUseHTMLString: true,
    customClass: 'custom-notice'
  })
}

onMounted(() => {
  window.addEventListener('resize', handleResize)
  handleResize()
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize)
})

const handleResize = () => {
  winWidth.value = window.innerWidth
  if (['content','email','send'].includes(route.meta.name)) {
    if (innerWidth !==  window.innerWidth) {
      innerWidth = window.innerWidth;
      uiStore.accountShow = window.innerWidth >= 767;
    }
  }
}

</script>
<style lang="scss" scoped>

.block-show {
  position: fixed;
  @media (max-width: 767px) {
    position: absolute;
    right: 0;
    border: 0;
    height: 100%;
    width: 100%;
    background: #000000;
    opacity: 0.6;
    z-index: 10;
    transition: all 300ms;
  }
}

.block-hide {
  position: fixed;
  pointer-events: none;
  transition: all 300ms;
}

.show {
  transition: all 100ms;
  @media (max-width: 767px) {
    position: fixed;
    z-index: 100;
    width: 260px;
  }
}

.hide {
  transition: all 100ms;
  position: fixed;
  transform: translateX(-100%);
  opacity: 0;
  @media (max-width: 1024px) {
    width: 260px;
    z-index: 100;
  }
}


.main-box-show {
  display: grid;
  grid-template-columns: var(--cm-account-width, 280px) 6px 1fr;
  height: calc(100% - 60px);
  @media (max-width: 767px) {
    grid-template-columns: 1fr;
  }
}

.main-box-hide {
  display: grid;
  grid-template-columns: 1fr;
  height: calc(100% - 60px);
}


.main-view {
  background: var(--el-bg-color);
}

.cm-split {
  display: grid;
  grid-template-columns: 1fr;
  min-width: 0;
  height: 100%;
}
.cm-split-on {
  grid-template-columns: var(--cm-list-width, 380px) 6px minmax(0, 1fr);
}
.cm-list-pane {
  min-width: 0;
  overflow: hidden;
}
.cm-reading-pane {
  min-width: 0;
  height: 100%;
  overflow: hidden;
  background: var(--el-bg-color);
}
.cm-reading-empty {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: var(--el-text-color-placeholder);
  font-size: 14px;
}


.navigation {
  height: 30px;
  border-bottom: solid 1px var(--el-menu-border-color);
  display: inline-flex;
  justify-items: center;
  align-items: center;
  width: 100%;
  .tag {
    background: var(--el-bg-color);
    margin-left: 5px;
  }
}
</style>
