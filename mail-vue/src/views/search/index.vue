<template>
  <emailScroll ref="scroll"
               type="search"
               :cancel-success="cancelStar"
               :star-success="addStar"
               :getEmailList="getEmailList"
               :emailDelete="emailDelete"
               :star-add="starAdd"
               :star-cancel="starCancel"
               :email-read="emailRead"
               :show-unread="true"
               :highlight-text="query"
               actionLeft="4px"
               @jump="jumpContent"
  />
</template>

<script setup>
// 红尘整合第3批：跨账号全局搜索（本人全部账号、收发/文件夹不限，结果标注来源与账号）
import {useAccountStore} from "@/store/account.js";
import {useEmailStore} from "@/store/email.js";
import emailScroll from "@/components/email-scroll/index.vue"
import {emailList, emailDelete, emailRead} from "@/request/email.js";
import {starAdd, starCancel} from "@/request/star.js";
import {computed, defineOptions, ref, watch} from "vue";
import {useRoute} from "vue-router";
import router from "@/router/index.js";
import {isSplitView} from "@/theme/split.js";

defineOptions({name: 'search'})

const route = useRoute()
const emailStore = useEmailStore();
const accountStore = useAccountStore();
const scroll = ref({})
const query = computed(() => String(route.query.q || '').trim())

watch(query, () => scroll.value.refreshList?.())

function jumpContent(email) {
  emailStore.contentData.email = emailStore.toContentEmail(email)
  emailStore.contentData.delType = 'logic'
  emailStore.contentData.source = 'search'
  emailStore.contentData.showUnread = true
  emailStore.contentData.showStar = true
  emailStore.contentData.showReply = true
  if (isSplitView()) { emailStore.splitOpen = true }
  else { router.push({name: 'content', params: {mailbox: 'search'}}) }
}

function addStar(email) { emailStore.starScroll?.addItem(email) }
function cancelStar(email) { emailStore.starScroll?.deleteEmail([email.emailId]) }

function getEmailList(emailId, size) {
  const accountId = accountStore.currentAccountId;
  return emailStore.fetchList(full =>
    emailList(accountId, 1, emailId, 0, size, 0, full, {
      global: 1, text: query.value, type: 'all', order: emailStore.listOrder,
    })
  ).then(data => {
    data.latestEmail.reqAccountId = accountId;
    data.latestEmail.allReceive = 1;
    return data;
  })
}
</script>
