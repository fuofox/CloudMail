<template>
  <div class="tg-admin-card">
    <div class="tga-title">{{ $t('tgAdminBot') }}</div>
    <div class="tga-desc">{{ $t('tgBotDesc') }}</div>
    <div v-if="loading" class="tga-tip">{{ $t('loading') }}…</div>
    <el-alert v-else-if="loadError" type="error" :closable="false" show-icon class="tga-alert"
              :title="$t('tgLoadError')">
      <el-button size="small" @click="load">{{ $t('retry') }}</el-button>
    </el-alert>

    <div class="tga-form">
      <el-input v-model="form.token" type="password" show-password autocomplete="off"
                :disabled="!canWrite" :placeholder="tokenMask || $t('tgBotToken')"
                @keyup.enter="save"/>
      <el-input-tag v-model="form.chatIds" tag-type="warning" :disabled="!canWrite"
                    :placeholder="$t('toBotTokenDesc')" @add-tag="addChatTag"/>
      <el-input v-model="form.customDomain" :disabled="!canWrite"
                :placeholder="$t('customDomainDesc')" @keyup.enter="save"/>
      <div class="tga-row">
        <span>{{ $t('from') }}</span>
        <el-select v-model="form.msgFrom" :disabled="!canWrite">
          <el-option v-for="item in msgFromOptions" :key="item.value" :label="item.label" :value="item.value"/>
        </el-select>
      </div>
      <div class="tga-row">
        <span>{{ $t('recipient') }}</span>
        <el-select v-model="form.msgTo" :disabled="!canWrite">
          <el-option v-for="item in showHideOptions" :key="item.value" :label="item.label" :value="item.value"/>
        </el-select>
      </div>
      <div class="tga-row">
        <span>{{ $t('emailText') }}</span>
        <el-select v-model="form.msgText" :disabled="!canWrite">
          <el-option v-for="item in showHideOptions" :key="item.value" :label="item.label" :value="item.value"/>
        </el-select>
      </div>
      <div class="tga-row">
        <span>{{ $t('tgPushNormal') }}</span>
        <el-switch v-model="form.pushNormal" :disabled="!canWrite" :active-value="1" :inactive-value="0"/>
      </div>
      <div class="tga-row">
        <span>{{ $t('tgPushNoone') }}</span>
        <el-switch v-model="form.pushNoone" :disabled="!canWrite" :active-value="1" :inactive-value="0"/>
      </div>
      <div class="tga-row">
        <span>{{ $t('tgPushSpam') }}</span>
        <el-switch v-model="form.pushSpam" :disabled="!canWrite" :active-value="1" :inactive-value="0"/>
      </div>
    </div>

    <div class="tga-actions">
      <el-button :loading="actionLoading" :disabled="!canWrite" @click="detect">{{ $t('tgDetectChatId') }}</el-button>
      <el-button :loading="actionLoading" :disabled="!canWrite" @click="testSend">{{ $t('tgTestSend') }}</el-button>
    </div>
    <div class="tga-tip">{{ $t('tgDetectTip') }}</div>
    <div class="tga-tip" v-if="statusInfo.botUsername">{{ $t('tgBotUsername') }}: @{{ statusInfo.botUsername }}</div>
    <div class="tga-tip">{{ statusInfo.webhookInstalled ? $t('tgWebhookOn') : $t('tgWebhookOff') }}</div>
    <div class="tga-tip tga-error" v-if="statusInfo.lastError">{{ statusInfo.lastError }}</div>
    <div class="tga-actions">
      <el-button v-if="!statusInfo.webhookInstalled" :loading="actionLoading" :disabled="!canWrite"
                 type="primary" @click="install">{{ $t('tgInstallWebhook') }}</el-button>
      <el-button v-else :loading="actionLoading" :disabled="!canWrite" @click="uninstall">{{ $t('tgUninstallWebhook') }}</el-button>
    </div>
    <el-input v-model="broadcastText" type="textarea" :rows="2" :disabled="!canWrite"
              :placeholder="$t('tgBroadcastPlaceholder')"/>
    <div class="tga-actions">
      <el-button :loading="actionLoading" :disabled="!canWrite" @click="broadcastSend">{{ $t('tgBroadcastSend') }}</el-button>
    </div>
    <div class="tga-footer">
      <el-switch v-model="form.status" :disabled="!canWrite" :active-value="0" :inactive-value="1"
                 :active-text="$t('enable')" :inactive-text="$t('disable')"/>
      <el-button :loading="saving" :disabled="!canWrite" type="primary" @click="save">{{ $t('save') }}</el-button>
    </div>
  </div>
</template>

<script setup>
import {onMounted, reactive, ref} from 'vue'
import {useI18n} from 'vue-i18n'
import {settingQuery, settingSet, tgStatus, tgDetectChatId, tgTest, tgBroadcast, tgInstallWebhook, tgUninstallWebhook} from '@/request/setting.js'
import {hasPerm} from '@/perm/perm.js'

const emit = defineEmits(['saved', 'status'])
const {t} = useI18n()
const canWrite = hasPerm('setting:set')
const loading = ref(true)
const loadError = ref(false)
const saving = ref(false)
const actionLoading = ref(false)
const tokenMask = ref('')
const broadcastText = ref('')
const statusInfo = ref({botUsername: '', webhookInstalled: false, lastError: ''})
const form = reactive({
  token: '', chatIds: [], customDomain: '', status: 0,
  msgFrom: 'show', msgTo: 'show', msgText: 'show',
  pushNormal: 1, pushNoone: 1, pushSpam: 0,
})
const msgFromOptions = [
  {label: t('show'), value: 'show'},
  {label: t('hide'), value: 'hide'},
  {label: t('onlyName'), value: 'only-name'},
]
const showHideOptions = [
  {label: t('show'), value: 'show'},
  {label: t('hide'), value: 'hide'},
]

function emitStatus() {
  emit('status', {configured: !!tokenMask.value, enabled: form.status === 0})
}

async function loadStatus() {
  try { statusInfo.value = await tgStatus() } catch (e) { /* 状态失败不阻断配置显示 */ }
}

async function load() {
  loading.value = true
  loadError.value = false
  try {
    const s = await settingQuery()
    tokenMask.value = s.tgBotToken || ''
    form.token = ''
    form.chatIds = s.tgChatId ? String(s.tgChatId).split(',').filter(Boolean) : []
    form.customDomain = s.customDomain || ''
    form.status = s.tgBotStatus ?? 0
    form.msgFrom = s.tgMsgFrom || 'show'
    form.msgTo = s.tgMsgTo || 'show'
    form.msgText = s.tgMsgText || 'show'
    form.pushNormal = s.tgPushNormal ?? 1
    form.pushNoone = s.tgPushNoone ?? 1
    form.pushSpam = s.tgPushSpam ?? 0
    emitStatus()
    loadStatus()
  } catch (e) {
    loadError.value = true
  } finally {
    loading.value = false
  }
}
onMounted(load)

function addChatTag(val) {
  const ids = Array.from(new Set(String(val).split(/[,，]/).map(i => i.trim()).filter(Boolean)))
  form.chatIds.splice(form.chatIds.length - 1, 1)
  for (const id of ids) {
    if (!isNaN(Number(id)) && !form.chatIds.includes(id)) form.chatIds.push(id)
  }
}

async function save() {
  if (saving.value || !canWrite) return
  saving.value = true
  try {
    const data = {
      customDomain: form.customDomain,
      tgBotStatus: form.status,
      tgChatId: form.chatIds.join(','),
      tgMsgFrom: form.msgFrom,
      tgMsgText: form.msgText,
      tgMsgTo: form.msgTo,
      tgPushNormal: form.pushNormal,
      tgPushNoone: form.pushNoone,
      tgPushSpam: form.pushSpam,
    }
    if (form.token) data.tgBotToken = form.token
    await settingSet(data)
    ElMessage({message: t('saveSuccessMsg'), type: 'success', plain: true})
    emit('saved')
    await load()
  } catch (e) { /* 拦截器提示 */ } finally {
    saving.value = false
  }
}

async function action(fn, successMsg) {
  actionLoading.value = true
  try {
    const data = await fn()
    if (successMsg) ElMessage({message: successMsg, type: 'success', plain: true})
    await loadStatus()
    return data
  } catch (e) { /* 拦截器提示 */ } finally {
    actionLoading.value = false
  }
}

async function detect() {
  actionLoading.value = true
  try {
    const data = await tgDetectChatId()
    if (data?.chatId && !form.chatIds.includes(String(data.chatId))) form.chatIds.push(String(data.chatId))
    ElMessage({message: 'Chat ID: ' + data.chatId, type: 'success', plain: true})
    await loadStatus()
  } catch (e) { /* 拦截器提示 */ } finally {
    actionLoading.value = false
  }
}
const testSend = () => action(() => tgTest(), t('saveSuccessMsg'))
const install = () => action(() => tgInstallWebhook(window.location.origin), t('saveSuccessMsg'))
const uninstall = () => action(() => tgUninstallWebhook(), t('saveSuccessMsg'))
async function broadcastSend() {
  if (!broadcastText.value.trim()) return
  await action(async () => { const d = await tgBroadcast(broadcastText.value); broadcastText.value = ''; return d }, t('saveSuccessMsg'))
}
</script>

<style scoped lang="scss">
.tg-admin-card { display: flex; flex-direction: column; gap: 12px; width: 100%; min-width: 0; color: var(--el-text-color-primary); }
.tga-title { font-size: 16px; font-weight: 600; }
.tga-desc, .tga-tip { color: var(--el-text-color-secondary); font-size: 13px; line-height: 1.6; }
.tga-error { color: var(--el-color-danger); }
.tga-alert { width: 100%; }
.tga-form { display: flex; flex-direction: column; gap: 12px; width: 100%; }
.tga-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; font-size: 14px; }
.tga-row .el-select { width: 180px; max-width: 55%; }
.tga-actions { display: flex; gap: 10px; flex-wrap: wrap; }
.tga-footer { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
</style>
