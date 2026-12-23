<template>
  <emailScroll type="star" ref="scroll"
               :highlight-text="emailStore.searchParams.text"
               :allow-star="false"
               :cancel-success="cancelStar"
               :getEmailList="getEmailList"
               :emailDelete="emailDelete"
               :star-add="starAdd"
               :star-cancel="starCancel"
               @jump="jumpContent"
               actionLeft="6px"
               :show-account-icon="false"
  />
</template>

<script setup>
import emailScroll from "@/components/email-scroll/index.vue"
import {emailDelete} from "@/request/email.js";
import {starAdd, starCancel, starList} from "@/request/star.js";
import {useEmailStore} from "@/store/email.js";
import {defineOptions, onMounted, ref, watch} from "vue";
import router from "@/router/index.js";
import {isSplitView} from "@/theme/split.js";

defineOptions({
  name: 'star'
})

const scroll = ref({})
const emailStore = useEmailStore();

function jumpContent(email) {
  emailStore.contentData.email = emailStore.toContentEmail(email)
  emailStore.contentData.delType = 'logic'
  emailStore.contentData.source = 'star'
  emailStore.contentData.showStar = true
  emailStore.contentData.showReply = true
  if (isSplitView()) { emailStore.splitOpen = true } else { router.push({name: 'content', params: {mailbox: 'starred'}}) }
}

watch(() => emailStore.searchParams, () => scroll.value.refreshList?.())
function getEmailList(emailId, size) {
  return emailStore.fetchList(full => starList(emailId, size, full, emailStore.listOrder, emailStore.searchParams))
}

function cancelStar(email) {
  emailStore.cancelStarEmailId = email.emailId
  scroll.value.deleteEmail([email.emailId])
}

onMounted(() => {
  emailStore.starScroll = scroll
})

</script>
