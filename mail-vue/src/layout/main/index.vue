<template>
  <div class="main-box-hide">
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
import {useUiStore} from "@/store/ui.js";
import {useSettingStore} from "@/store/setting.js";
import {computed, onBeforeUnmount, onMounted, watch} from "vue";
import { useRoute } from 'vue-router'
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
}

</script>
<style lang="scss" scoped>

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
