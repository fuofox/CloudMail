<template>
  <emailScroll ref="scroll"
               :cancel-success="cancelStar"
               :star-success="addStar"
               :getEmailList="getEmailList"
               :emailDelete="emailDelete"
               :star-add="starAdd"
               :star-cancel="starCancel"
               :email-read="emailRead"
               :show-unread="true"
               :highlight-text="emailStore.searchParams.text"
               actionLeft="4px"
               :type="mode === 'folder' ? 'custom-folder' : 'tag'"
               @jump="jumpContent"
  >
  </emailScroll>
</template>

<script setup>
// fork 新增（第二批）：自定义文件夹 / 标签邮件列表，复用列表与阅读组件
import {useAccountStore} from "@/store/account.js";
import {useEmailStore} from "@/store/email.js";
import emailScroll from "@/components/email-scroll/index.vue"
import {emailList, emailDelete, emailRead} from "@/request/email.js";
import {starAdd, starCancel} from "@/request/star.js";
import {ref, watch} from "vue";
import router from "@/router/index.js";
import {isSplitView} from "@/theme/split.js";

const props = defineProps({
  mode: { type: String, required: true }, // folder | tag
  id: { type: Number, required: true }
})
const emailStore = useEmailStore();
const accountStore = useAccountStore();
const scroll = ref({})

watch(() => [accountStore.currentAccountId, accountStore.filterVersion, props.id, props.mode], () => {
  scroll.value.refreshList();
})

watch(() => emailStore.searchParams, () => {
  scroll.value.refreshList()
}, {deep: true})

function jumpContent(email) {
  emailStore.contentData.email = emailStore.toContentEmail(email)
  emailStore.contentData.delType = 'logic'
  emailStore.contentData.source = props.mode
  emailStore.contentData.showUnread = true
  emailStore.contentData.showStar = true
  emailStore.contentData.showReply = true
  if (isSplitView()) { emailStore.splitOpen = true }
  else { router.push({name: 'content', params: {mailbox: props.mode}}) }
}

function addStar(email) { emailStore.starScroll?.addItem(email) }
function cancelStar(email) { emailStore.starScroll?.deleteEmail([email.emailId]) }

function getEmailList(emailId, size) {
  const accountId = accountStore.currentAccountId;
  const allReceive = accountStore.currentAccount.allReceive;
  // 文件夹：folder=0 + customFolderId；标签：folder=-1 跨文件夹 + tagId
  const extra = props.mode === 'folder'
    ? {folder: 0, customFolderId: props.id}
    : {folder: -1, tagId: props.id};
  return emailStore.fetchList(full =>
    emailList(accountId, allReceive, emailId, 0, size, 0, full, {...emailStore.searchParams, ...extra, order: emailStore.listOrder})
  ).then(data => {
    data.latestEmail.reqAccountId = accountId;
    data.latestEmail.allReceive = allReceive;
    return data;
  })
}
</script>
