<template>
  <el-dialog v-model="visible" :title="$t('historyWith', {name: displayName})" width="560px">
    <div v-loading="loading" class="cm-history">
      <div v-if="!loading && !list.length" class="cm-history-empty">{{ $t('historyEmpty') }}</div>
      <div v-for="item in list" :key="item.emailId" class="cm-history-row">
        <span class="cm-history-dir" :class="item.type === 1 ? 'sent' : 'received'">
          {{ item.type === 1 ? $t('historySent') : $t('historyReceived') }}
        </span>
        <div class="cm-history-main">
          <div class="cm-history-subject">{{ item.subject || '—' }}</div>
          <div class="cm-history-meta">{{ item.type === 1 ? item.toEmail : item.sendEmail }}</div>
        </div>
        <div class="cm-history-date">{{ formatDetailDate(item.createTime) }}</div>
      </div>
    </div>
  </el-dialog>
</template>

<script setup>
// 红尘整合第 2 批：联系人往来邮件（收发双向合并，按时间倒序）
import {ref} from "vue";
import {useI18n} from "vue-i18n";
import {emailList} from "@/request/email.js";
import {useAccountStore} from "@/store/account.js";
import {formatDetailDate} from "@/utils/day.js";

const {t} = useI18n();
const accountStore = useAccountStore();
const visible = ref(false);
const loading = ref(false);
const list = ref([]);
const displayName = ref('');

async function open(email, name) {
  if (!email) return;
  displayName.value = name || email;
  visible.value = true;
  loading.value = true;
  list.value = [];
  try {
    const accountId = accountStore.currentAccountId || accountStore.accounts[0]?.accountId || 0;
    const [received, sent] = await Promise.all([
      emailList(accountId, 1, 0, 0, 50, 0, 0, {type: 'senderAddress', text: email, folder: -1}),
      emailList(accountId, 1, 0, 0, 50, 1, 0, {type: 'recipientAddress', text: email}),
    ]);
    const rows = [...(received?.list || received || []), ...(sent?.list || sent || [])];
    const seen = new Set();
    list.value = rows
      .filter(item => item && !seen.has(item.emailId) && seen.add(item.emailId))
      .sort((a, b) => new Date(b.createTime) - new Date(a.createTime))
      .slice(0, 50);
  } catch (e) {
    console.error(e);
  } finally {
    loading.value = false;
  }
}

defineExpose({open});
</script>

<style scoped>
.cm-history { min-height: 120px; max-height: 55vh; overflow-y: auto; }
.cm-history-empty { text-align: center; padding: 40px 0; opacity: .6; font-size: 13px; }
.cm-history-row { display: flex; align-items: center; gap: 12px; padding: 10px 4px; border-bottom: 1px solid var(--cm-border, rgba(0,0,0,.06)); }
.cm-history-dir { font-size: 11px; padding: 2px 8px; border-radius: var(--cm-radius-pill); flex-shrink: 0; }
.cm-history-dir.received { background: rgba(59,130,246,.12); color: #3b82f6; }
.cm-history-dir.sent { background: rgba(16,185,129,.12); color: #10b981; }
.cm-history-main { flex: 1; min-width: 0; }
.cm-history-subject { font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cm-history-meta { font-size: 12px; opacity: .6; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cm-history-date { font-size: 12px; opacity: .6; flex-shrink: 0; }
</style>
