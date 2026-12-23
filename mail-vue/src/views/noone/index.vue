<template>
  <emailScroll ref="scroll"
               type="noone"
               :get-emailList="getEmailList"
               :email-delete="allEmailDelete"
               :star-add="starAdd"
               :star-cancel="starCancel"
               :show-star="false"
               show-status
               :highlight-text="emailStore.searchParams.text"
               actionLeft="4px"
               :show-account-icon="false"
               :time-sort="emailStore.listOrder === 'asc' ? 1 : 0"
               @jump="jumpContent"
  />
</template>

<script setup>
// 红尘整合第3批：无人收件独立入口（catch-all 下发给不存在账号的邮件，管理员 all-email:query 可见）
import emailScroll from "@/components/email-scroll/index.vue"
import {defineOptions, ref, watch} from "vue";
import {useEmailStore} from "@/store/email.js";
import {allEmailList, allEmailDelete} from "@/request/all-email.js";
import {starAdd, starCancel} from "@/request/star.js";
import router from "@/router/index.js";
import {isSplitView} from "@/theme/split.js";

defineOptions({name: 'noone'})

const emailStore = useEmailStore();
const scroll = ref({})

function jumpContent(email) {
  emailStore.contentData.email = emailStore.toContentEmail(email)
  emailStore.contentData.delType = 'physics'
  emailStore.contentData.source = 'noone'
  emailStore.contentData.showUnread = false
  emailStore.contentData.showStar = true
  emailStore.contentData.showReply = true
  if (isSplitView()) { emailStore.splitOpen = true }
  else { router.push({name: 'content', params: {mailbox: 'noone'}}) }
}

watch(() => emailStore.searchParams, () => scroll.value.refreshList?.())
function getEmailList(emailId, size) {
  const s = emailStore.searchParams
  return emailStore.fetchList(full => allEmailList({
    emailId, size, full, type: 'noone', order: emailStore.listOrder,
    text: s.text, searchType: s.type, startDate: s.startDate, endDate: s.endDate,
  }))
}
</script>
