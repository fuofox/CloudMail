<template>
  <emailScroll ref="scroll"
               :allow-star="false"
               :getEmailList="getEmailList"
               :emailDelete="emailDelete"
               :star-add="starAdd"
               :star-cancel="starCancel"
               @jump="jumpContent"
               actionLeft="6px"
               :show-account-icon="false"
               :show-first-loading="false"
               :showStar="false"
               @delete-draft="deleteDraft"
               :type="'draft'"
  >
    <template #name="props">
      <span class="send-email">{{ props.email.receiveEmail?.join(',') || '(' + $t('noRecipient') + ')' }}</span>
    </template>
    <template #subject="props">
      <el-tag v-if="props.email.serverDraftId" size="small" type="warning" disable-transitions style="margin-right: 6px">{{ $t('serverDraftTag') }}</el-tag>{{ props.email.subject || '(' + $t('noSubject') + ')' }}
    </template>
  </emailScroll>
</template>

<script setup>
import emailScroll from "@/components/email-scroll/index.vue"
import {emailDelete} from "@/request/email.js";
import {starAdd, starCancel} from "@/request/star.js";
import {serverDraftList, serverDraftDelete} from "@/request/mcp.js";
import {defineOptions, ref, watch, toRaw} from "vue";
import {useUiStore} from "@/store/ui.js";
import {useEmailStore} from "@/store/email.js";
import {userDraftStore} from "@/store/draft.js";
import db from "@/db/db.js"

defineOptions({
  name: 'draft'
})

const draftStore = userDraftStore();
const uiStore = useUiStore();
const emailStore = useEmailStore();
const scroll = ref({})

watch(() => draftStore.setDraft, async () => {

  const draft = toRaw(draftStore.setDraft)
  const draftId = draft.draftId
  const attachments = toRaw(draftStore.setDraft.attachments)

  delete draft.draftId
  delete draft.attachments

  if (!draft.content && !draft.subject && !(draft.receiveEmail.length > 0)) {
    await db.value.draft.delete(draftId);
    await db.value.att.delete(draftId);
    draftStore.refreshList++
    return;
  }

  await db.value.draft.update(draftId, draft);
  await db.value.att.update(draftId, {attachments: attachments});
  draftStore.refreshList++
}, {
  deep: true
})

watch(() => draftStore.refreshList, async () => {
  const {list} = await getEmailList();
    scroll.value.emailList.length = 0
    scroll.value.handleList(list);
    scroll.value.emailList.push(...list)
})

watch(() => emailStore.searchParams, () => scroll.value.refreshList?.())
// AI 批次：本地草稿（IndexedDB）+ 服务端草稿（MCP create_draft）合并显示
async function getEmailList() {
  const [localList, serverList] = await Promise.all([
    db.value.draft.orderBy('createTime').reverse().toArray(),
    serverDraftList().catch(() => []),
  ])
  const serverDrafts = (serverList || []).map(d => ({
    ...d,
    draftId: `server-${d.serverDraftId}`,
    manyType: 'together',
    attachments: [],
  }))
  let list = [...serverDrafts, ...localList]
    .sort((a, b) => String(b.createTime || '').localeCompare(String(a.createTime || '')))
  const kw = (emailStore.searchParams.text || '').trim().toLowerCase()
  if (kw) {
    list = list.filter(d =>
      (d.subject || '').toLowerCase().includes(kw) ||
      (d.content || '').toLowerCase().includes(kw) ||
      (d.receiveEmail || []).join(',').toLowerCase().includes(kw))
  }
  return {list}
}

async function deleteDraft(draftIds) {
  const localIds = draftIds.filter(id => !String(id).startsWith('server-'))
  const serverIds = draftIds.filter(id => String(id).startsWith('server-'))
    .map(id => Number(String(id).slice('server-'.length)))
  if (localIds.length) await db.value.draft.bulkDelete(localIds);
  for (const id of serverIds) await serverDraftDelete(id).catch(() => {});
  draftStore.refreshList++
}

async function jumpContent(email) {
  if (email.serverDraftId) {
    uiStore.writerRef.openDraft({...email, draftId: null, attachments: []});
    return
  }
  const att = await db.value.att.get(email.draftId)
  email.attachments = att.attachments
  uiStore.writerRef.openDraft(email);
}

</script>
<style>
.send-email {
  font-weight: normal;
}
</style>
