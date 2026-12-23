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
               :type="folder === 1 ? 'archive' : 'spam'"
               @jump="jumpContent"
  >
  </emailScroll>
</template>

<script setup>
import {useAccountStore} from "@/store/account.js";
import {useEmailStore} from "@/store/email.js";
import emailScroll from "@/components/email-scroll/index.vue"
import {emailList, emailDelete, emailRead} from "@/request/email.js";
import {starAdd, starCancel} from "@/request/star.js";
import {onMounted, ref, watch} from "vue";
import router from "@/router/index.js";
import {isSplitView} from "@/theme/split.js";

const props = defineProps({ folder: { type: Number, required: true } })
const emailStore = useEmailStore();
const accountStore = useAccountStore();
const scroll = ref({})

onMounted(() => {
  if (props.folder === 1) emailStore.archiveScroll = scroll;
  else emailStore.spamScroll = scroll;
})

watch(() => [accountStore.currentAccountId, accountStore.filterVersion], () => {
  scroll.value.refreshList();
})

watch(() => emailStore.searchParams, () => {
  scroll.value.refreshList()
}, {deep: true})

function jumpContent(email) {
  emailStore.contentData.email = emailStore.toContentEmail(email)
  emailStore.contentData.delType = 'logic'
  emailStore.contentData.source = props.folder === 1 ? 'archive' : 'spam'
  emailStore.contentData.showUnread = true
  emailStore.contentData.showStar = true
  emailStore.contentData.showReply = true
  if (isSplitView()) { emailStore.splitOpen = true }
  else { router.push({name: 'content', params: {mailbox: props.folder === 1 ? 'archived' : 'spam'}}) }
}

function addStar(email) { emailStore.starScroll?.addItem(email) }
function cancelStar(email) { emailStore.starScroll?.deleteEmail([email.emailId]) }

function getEmailList(emailId, size) {
  const accountId = accountStore.currentAccountId;
  const allReceive = accountStore.currentAccount.allReceive;
  return emailStore.fetchList(full =>
    emailList(accountId, allReceive, emailId, 0, size, 0, full, {...emailStore.searchParams, folder: props.folder, order: emailStore.listOrder})
  ).then(data => {
    data.latestEmail.reqAccountId = accountId;
    data.latestEmail.allReceive = allReceive;
    return data;
  })
}
</script>
