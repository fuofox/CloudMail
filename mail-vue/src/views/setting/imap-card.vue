<template>
  <div class="preference-item imap-card">
    <div class="title">{{ $t('thirdPartyClient') }}</div>
    <div class="imap-desc">{{ $t('thirdPartyClientDesc') }}</div>

    <el-alert v-if="status && !status.configured" :title="$t('imapGatewayNotConfigured')"
              type="warning" :closable="false" show-icon class="imap-alert"/>
    <el-alert v-else-if="status && !status.online" :title="$t('imapGatewayOffline')"
              type="warning" :closable="false" show-icon class="imap-alert"/>
    <div v-else-if="status && status.online" class="imap-online">
      <span class="imap-dot"></span>
      <span>{{ $t('imapGatewayOnline') }}</span>
      <span v-if="status.version">· {{ $t('imapGatewayVersion') }} {{ status.version }}</span>
      <span v-if="status.certDays >= 0">· {{ $t('imapCertDays', {days: status.certDays}) }}</span>
      <span v-if="status.hbTime">· {{ $t('imapLastHeartbeat') }} {{ formatUtc(status.hbTime) }}</span>
    </div>

    <div class="imap-server">
      <div class="imap-server-row">
        <span class="imap-label">{{ $t('imapServer') }}</span>
        <code>{{ serverHost }}</code>
        <span v-if="!status?.configured" class="imap-inferred">{{ $t('imapServerInferred') }}</span>
      </div>
      <div class="imap-server-row">
        <span class="imap-label">{{ $t('imapPort') }}</span>
      </div>
      <div class="imap-server-row">
        <span class="imap-label">{{ $t('imapUsername') }}</span>
        <span>{{ $t('imapUsernameDesc') }}</span>
      </div>
      <el-button size="small" @click="guideShow = true">{{ $t('imapUsageGuide') }}</el-button>
    </div>

    <div class="imap-form">
      <el-select v-model="form.accountId" :placeholder="$t('imapSelectAccount')" class="imap-account">
        <el-option v-for="acc in accounts" :key="acc.accountId" :label="acc.email" :value="acc.accountId"/>
      </el-select>
      <el-input v-model="form.name" :placeholder="$t('imapNotePlaceholder')" maxlength="50" class="imap-note"/>
      <el-select v-model="form.expireDays" class="imap-expire">
        <el-option :label="$t('imapExpireNever')" :value="0"/>
        <el-option v-for="d in [30, 90, 180, 365]" :key="d" :label="$t('imapExpireDays', {days: d})" :value="d"/>
      </el-select>
      <el-button type="primary" :loading="creating" @click="create">{{ $t('imapGenerate') }}</el-button>
    </div>

    <div v-if="passwords.length" class="imap-list">
      <div v-for="pw in passwords" :key="pw.imapPasswordId" class="imap-row">
        <div class="imap-row-main">
          <div class="imap-row-title">
            <span>{{ pw.name }}</span>
            <el-tag size="small" :type="pw.expired ? 'danger' : pw.status === 0 ? 'success' : 'info'">
              {{ pw.expired ? $t('imapExpired') : pw.status === 0 ? $t('imapStatusOn') : $t('imapStatusOff') }}
            </el-tag>
          </div>
          <div class="imap-row-meta">
            <span>{{ pw.accountEmail }}</span>
            <span>{{ $t('imapExpireAt') }}：{{ pw.expireTime ? formatUtc(pw.expireTime) : $t('imapExpireNever') }}</span>
            <span>{{ $t('imapLastUsed') }}：{{ pw.lastUsed ? formatUtc(pw.lastUsed) : $t('imapNeverUsed') }}</span>
            <span>{{ $t('imapCreatedAt') }}：{{ formatUtc(pw.createTime) }}</span>
          </div>
        </div>
        <div class="imap-row-ops">
          <el-button size="small" @click="rename(pw)">{{ $t('change') }}</el-button>
          <el-button size="small" @click="reset(pw)">{{ $t('imapReset') }}</el-button>
          <el-button v-if="pw.status === 0" size="small" type="warning" plain @click="revoke(pw)">{{ $t('imapRevoke') }}</el-button>
          <el-button v-else size="small" type="success" plain @click="enable(pw)">{{ $t('imapEnable') }}</el-button>
          <el-button size="small" type="danger" plain @click="remove(pw)">{{ $t('delete') }}</el-button>
        </div>
      </div>
    </div>
    <div v-else class="imap-empty">{{ $t('imapEmpty') }}</div>

    <el-dialog v-model="plainShow" :title="$t('imapGenerate')" width="420" @closed="plain = ''">
      <el-alert :title="$t('imapPlainOnce')" type="warning" :closable="false" show-icon style="margin-bottom: 14px"/>
      <div class="imap-plain">
        <code>{{ plainGrouped }}</code>
        <el-button type="primary" @click="copyPlain">{{ $t('imapCopy') }}</el-button>
      </div>
      <div class="imap-plain-meta" v-if="plainAccount">
        {{ $t('imapServer') }}：{{ serverHost }} · {{ $t('imapUsername') }}：{{ plainAccount }}
      </div>
    </el-dialog>

    <el-dialog v-model="guideShow" :title="$t('imapGuideTitle')" width="520">
      <div class="imap-guide-server">
        <div>{{ $t('imapServer') }}：<code>{{ serverHost }}</code><span v-if="!status?.configured" class="imap-inferred">（{{ $t('imapServerInferred') }}）</span></div>
        <div>{{ $t('imapPort') }}</div>
        <div>{{ $t('imapUsername') }}：{{ $t('imapUsernameDesc') }}</div>
      </div>
      <el-alert v-if="status && !status.configured" :title="$t('imapGatewayNotConfigured')"
                type="warning" :closable="false" show-icon style="margin: 12px 0"/>
      <pre class="imap-guide">{{ $t('imapGuideSteps') }}</pre>
    </el-dialog>
  </div>
</template>

<script setup>
import {computed, onMounted, reactive, ref} from 'vue'
import {useI18n} from 'vue-i18n'
import {useUserStore} from '@/store/user.js'
import {imapAccounts, imapPwCreate, imapPwDelete, imapPwList, imapPwRename, imapPwReset, imapPwSetStatus, imapStatus} from '@/request/imap.js'

const {t} = useI18n()
const userStore = useUserStore()
const accounts = ref([])
const passwords = ref([])
const status = ref(null)
const creating = ref(false)
const plainShow = ref(false)
const guideShow = ref(false)
const plain = ref('')
const plainAccount = ref('')
const form = reactive({accountId: null, name: '', expireDays: 0})

const serverHost = computed(() => {
  if (status.value?.gatewayDomain) return status.value.gatewayDomain
  const email = accounts.value.find(a => a.accountId === form.accountId)?.email || userStore.user?.email || ''
  const domain = email.split('@')[1]
  return domain ? `imap.${domain}` : 'imap.example.com'
})
const plainGrouped = computed(() => plain.value.replace(/(.{4})/g, '$1 ').trim())

function formatUtc(v) {
  if (!v) return ''
  const d = new Date(String(v).replace(' ', 'T') + 'Z')
  return isNaN(d) ? v : d.toLocaleString()
}

async function load() {
  try {
    const [accs, pws, st] = await Promise.all([imapAccounts(), imapPwList(), imapStatus()])
    accounts.value = accs || []
    passwords.value = pws || []
    status.value = st
    if (!form.accountId && accounts.value.length) {
      const main = accounts.value.find(a => a.email === userStore.user?.email)
      form.accountId = (main || accounts.value[0]).accountId
    }
  } catch (e) { /* 接口失败不影响个人设置其余部分 */ }
}
onMounted(load)

async function create() {
  if (creating.value || !form.accountId) return
  creating.value = true
  try {
    const data = await imapPwCreate(form.accountId, form.name.trim(), form.expireDays)
    plain.value = data.plain
    plainAccount.value = accounts.value.find(a => a.accountId === form.accountId)?.email || ''
    plainShow.value = true
    form.name = ''
    await load()
  } catch (e) { /* 错误提示由 axios 拦截器统一弹出 */ } finally {
    creating.value = false
  }
}

async function copyPlain() {
  try {
    await navigator.clipboard.writeText(plain.value)
    ElMessage({message: t('imapCopied'), type: 'success', plain: true})
  } catch (e) { /* 剪贴板不可用时可手动复制 */ }
}

function rename(pw) {
  ElMessageBox.prompt(t('imapNote'), t('change'), {
    inputValue: pw.name,
    confirmButtonText: t('save'),
    cancelButtonText: t('cancel'),
  }).then(async ({value}) => {
    await imapPwRename(pw.imapPasswordId, String(value || '').trim())
    await load()
  }).catch(() => {})
}

function reset(pw) {
  ElMessageBox.confirm(t('imapResetConfirm'), {
    confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning',
  }).then(async () => {
    const data = await imapPwReset(pw.imapPasswordId)
    plain.value = data.plain
    plainAccount.value = pw.accountEmail
    plainShow.value = true
    await load()
  }).catch(() => {})
}

function revoke(pw) {
  ElMessageBox.confirm(t('imapRevokeConfirm', {name: pw.name}), {
    confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning',
  }).then(async () => {
    await imapPwSetStatus(pw.imapPasswordId, 1)
    await load()
  }).catch(() => {})
}

async function enable(pw) {
  await imapPwSetStatus(pw.imapPasswordId, 0)
  await load()
}

function remove(pw) {
  ElMessageBox.confirm(t('imapDeleteConfirm', {name: pw.name}), {
    confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning',
  }).then(async () => {
    await imapPwDelete(pw.imapPasswordId)
    await load()
  }).catch(() => {})
}
</script>

<style scoped lang="scss">
.imap-card { align-items: stretch !important; }
.imap-desc, .imap-empty { color: var(--regular-text-color); font-size: 13px; line-height: 1.6; }
.imap-alert { width: 100%; }
.imap-online { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 13px; color: var(--regular-text-color); }
.imap-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--el-color-success, #67c23a); }
.imap-server { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; font-size: 14px; }
.imap-server-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.imap-label { font-weight: bold; }
.imap-inferred { color: var(--el-color-warning, #e6a23c); font-size: 12px; }
.imap-form { display: flex; gap: 10px; flex-wrap: wrap; width: 100%; }
.imap-account { width: 220px; }
.imap-note { flex: 1; min-width: 180px; }
.imap-expire { width: 130px; }
.imap-list { display: flex; flex-direction: column; width: 100%; }
.imap-row {
  display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap;
  padding: 12px 0; border-top: 1px solid var(--el-border-color-lighter, #ebeef5);
}
.imap-row-title { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 14px; }
.imap-row-meta { display: flex; gap: 14px; flex-wrap: wrap; color: var(--regular-text-color); font-size: 12px; margin-top: 4px; }
.imap-row-ops { display: flex; gap: 8px; flex-wrap: wrap; }
.imap-plain { display: flex; align-items: center; gap: 12px; }
.imap-plain code { font-size: 20px; letter-spacing: 1px; font-weight: 600; }
.imap-plain-meta { margin-top: 12px; color: var(--regular-text-color); font-size: 13px; }
.imap-guide-server { display: flex; flex-direction: column; gap: 6px; font-size: 14px; }
.imap-guide { white-space: pre-wrap; font-family: inherit; font-size: 14px; line-height: 1.8; margin: 12px 0 0; }
</style>
