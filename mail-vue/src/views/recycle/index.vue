<template>
  <emailScroll ref="scroll"
               type="recycle"
               :get-emailList="getEmailList"
               :email-delete="permanentDelete"
               :star-add="starAdd"
               :star-cancel="starCancel"
               :email-read="emailRead"
               :show-star="false"
               show-status
               :highlight-text="emailStore.searchParams.text"
               actionLeft="4px"
               :show-account-icon="false"
               :time-sort="emailStore.listOrder === 'asc' ? 1 : 0"
               @jump="jumpContent"
  >
    <template #first>
      <Icon class="icon" icon="lucide:eraser" width="20" height="20" :title="$t('emptyRecycle')" @click="emptyRecycle"/>
    </template>
  </emailScroll>
</template>

<script setup>
// 红尘整合第 6 批：回收站（恢复回原文件夹 / 彻底删除 / 清空，剩余保留时间徽标）
import emailScroll from "@/components/email-scroll/index.vue"
import {defineOptions, ref, watch} from "vue";
import {useEmailStore} from "@/store/email.js";
import {useSettingStore} from "@/store/setting.js";
import {emailList, emailRead, recycleDelete, recycleEmpty} from "@/request/email.js";
import {starAdd, starCancel} from "@/request/star.js";
import router from "@/router/index.js";
import {isSplitView} from "@/theme/split.js";
import {useI18n} from "vue-i18n";
import {Icon} from "@iconify/vue";

defineOptions({name: 'recycle'})

const {t} = useI18n();
const emailStore = useEmailStore();
const settingStore = useSettingStore();
const scroll = ref({})

function jumpContent(email) {
  emailStore.contentData.email = emailStore.toContentEmail(email)
  emailStore.contentData.delType = 'recycle'
  emailStore.contentData.source = 'recycle'
  emailStore.contentData.showUnread = false
  emailStore.contentData.showStar = false
  emailStore.contentData.showReply = false
  if (isSplitView()) { emailStore.splitOpen = true }
  else { router.push({name: 'content', params: {mailbox: 'recycle'}}) }
}

function remainText(item) {
  const days = Number(settingStore.settings.recycleDays) || 30
  if (!item.deletedAt) return t('recycleRemainUnknown')
  const remainMs = item.deletedAt + days * 24 * 3600 * 1000 - Date.now()
  if (remainMs <= 0) return t('recycleRemainExpired')
  const remainDays = Math.ceil(remainMs / (24 * 3600 * 1000))
  return t('recycleRemainDays', {days: remainDays})
}

watch(() => emailStore.searchParams, () => scroll.value.refreshList?.())
function getEmailList(emailId, size) {
  return emailStore.fetchList(full =>
    emailList(0, 1, emailId, 0, size, 0, full, {...emailStore.searchParams, recycle: 1, order: emailStore.listOrder})
  ).then(data => {
    ;(data.list || []).forEach(item => { item.recycleRemainText = remainText(item) })
    return data
  })
}

// 列表工具栏/右键删除在回收站即彻底删除（email-scroll 已做二次确认）
function permanentDelete(emailIds) {
  return recycleDelete(emailIds)
}

async function emptyRecycle() {
  try {
    await ElMessageBox.confirm(t('emptyRecycleConfirm'), {
      confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning'
    })
  } catch { return }
  await recycleEmpty()
  ElMessage({message: t('emptyRecycleDone'), type: 'success', plain: true})
  emailStore.splitOpen = false
  emailStore.contentData.email = null
  scroll.value.refreshList()
}

</script>
