<template>
  <div class="tg-card">
    <div class="title">{{ $t('tgUserBind') }}</div>
    <div class="tg-desc">{{ $t('tgUserBindDesc') }}</div>
    <div v-if="loading" class="tg-tip">{{ $t('loading') }}…</div>
    <el-alert v-else-if="loadError" type="error" :closable="false" show-icon class="tg-alert"
              :title="$t('tgLoadError')">
      <el-button size="small" @click="load">{{ $t('retry') }}</el-button>
    </el-alert>

    <div class="tg-status">
      <el-tag size="small" :type="bind ? 'success' : 'info'">
        {{ bind ? $t('tgUserBound') : $t('tgUserNotBound') }}
      </el-tag>
      <span v-if="bind?.botUsername">@{{ bind.botUsername }}</span>
      <span v-if="bind?.tokenMask">{{ bind.tokenMask }}</span>
      <span v-if="bind">Chat ID: {{ bind.chatId }}</span>
    </div>

    <el-alert v-if="bind?.autoDisabled" type="error" :closable="false" show-icon class="tg-alert"
              :title="$t('tgUserAutoDisabled', {error: bind.lastError || '-', time: formatUtc(bind.lastFailTime)})"/>

    <div class="tg-form">
      <el-input v-model="form.token" type="password" show-password autocomplete="off" class="tg-token"
                :placeholder="bind ? $t('tgUserTokenKeep', {mask: bind.tokenMask}) : $t('tgUserTokenPlaceholder')"/>
      <el-input v-model="form.chatId" class="tg-chat" :placeholder="$t('tgUserChatPlaceholder')"/>
      <el-button :loading="detecting" @click="detect">{{ $t('tgUserDetect') }}</el-button>
    </div>
    <div class="tg-tip">{{ $t('tgUserDetectTip') }}</div>

    <div class="tg-switches">
      <label><el-switch v-model="form.enabled" @change="onSwitch('enabled')"/> {{ $t('tgUserEnabled') }}</label>
      <label><el-switch v-model="form.pushNormal" @change="onSwitch('pushNormal')"/> {{ $t('tgPushNormal') }}</label>
      <label><el-switch v-model="form.pushSpam" @change="onSwitch('pushSpam')"/> {{ $t('tgPushSpam') }}</label>
    </div>

    <div class="tg-actions">
      <el-button type="primary" :loading="saving" @click="save">{{ $t('tgUserSave') }}</el-button>
      <el-button :loading="testing" @click="test">{{ $t('tgTestSend') }}</el-button>
      <el-button v-if="bind && !bind.cmdInstalled" :loading="cmdBusy" @click="installCmd(false)">{{ $t('tgUserCmdInstall') }}</el-button>
      <el-button v-if="bind?.cmdInstalled" :loading="cmdBusy" @click="uninstallCmd">{{ $t('tgUserCmdUninstall') }}</el-button>
      <el-button v-if="bind" type="danger" plain @click="unbind">{{ $t('tgUserUnbind') }}</el-button>
    </div>
    <div class="tg-tip" v-if="bind">{{ bind.cmdInstalled ? $t('tgUserCmdOn') : $t('tgUserCmdOff') }}</div>
    <div class="tg-tip">{{ $t('tgUserDedupNote') }}</div>
  </div>
</template>

<script setup>
import {onMounted, reactive, ref} from 'vue'
import {useI18n} from 'vue-i18n'
import {notifyCmdInstall, notifyCmdUninstall, notifyDelete, notifyDetect, notifyMine, notifySave, notifySwitches, notifyTest} from '@/request/notify.js'

const emit = defineEmits(['status'])
const {t} = useI18n()
const bind = ref(null)
const loading = ref(true)
const loadError = ref(false)
const saving = ref(false)
const detecting = ref(false)
const testing = ref(false)
const cmdBusy = ref(false)
const form = reactive({token: '', chatId: '', enabled: true, pushNormal: true, pushSpam: false})

function formatUtc(v) {
  if (!v) return ''
  const d = new Date(String(v).replace(' ', 'T') + 'Z')
  return isNaN(d) ? v : d.toLocaleString()
}

function applyBind(data) {
  bind.value = data || null
  emit('status', {configured: !!data, enabled: !!data?.enabled})
  if (data) {
    form.chatId = data.chatId || ''
    form.enabled = !!data.enabled
    form.pushNormal = !!data.pushNormal
    form.pushSpam = !!data.pushSpam
  }
}

async function load() {
  loading.value = true
  loadError.value = false
  try {
    applyBind(await notifyMine())
  } catch (e) {
    // 接口失败也要显示填写入口与重试，不能空白
    loadError.value = true
    emit('status', {configured: false, enabled: false})
  } finally {
    loading.value = false
  }
}
onMounted(load)

async function detect() {
  if (detecting.value) return
  detecting.value = true
  try {
    const data = await notifyDetect(form.token.trim())
    form.chatId = data.chatId
    ElMessage({message: `Chat ID: ${data.chatId}${data.name ? ' (' + data.name + ')' : ''}`, type: 'success', plain: true})
  } catch (e) { /* 错误提示由 axios 拦截器统一弹出 */ } finally {
    detecting.value = false
  }
}

async function save() {
  if (saving.value) return
  saving.value = true
  try {
    const data = await notifySave({
      token: form.token.trim(),
      chatId: form.chatId.trim(),
      enabled: form.enabled ? 1 : 0,
      pushNormal: form.pushNormal ? 1 : 0,
      pushSpam: form.pushSpam ? 1 : 0,
    })
    form.token = ''
    applyBind(data)
    ElMessage({message: data.webhookCleared ? t('tgUserWebhookCleared') : t('tgUserSaved'), type: 'success', plain: true})
  } catch (e) { /* 同上 */ } finally {
    saving.value = false
  }
}

async function test() {
  if (testing.value) return
  testing.value = true
  try {
    await notifyTest(form.token.trim(), form.chatId.trim())
    ElMessage({message: t('tgUserTestOk'), type: 'success', plain: true})
    await load()
  } catch (e) { /* 同上 */ } finally {
    testing.value = false
  }
}

// 已绑定时开关即时保存；未绑定时只是表单状态，保存绑定时一并提交
async function onSwitch(key) {
  if (!bind.value) return
  try {
    applyBind(await notifySwitches({[key]: form[key] ? 1 : 0}))
  } catch (e) {
    await load()
  }
}

async function installCmd(force) {
  if (cmdBusy.value) return
  cmdBusy.value = true
  try {
    applyBind(await notifyCmdInstall(window.location.origin, force))
    ElMessage({message: t('tgUserCmdOn'), type: 'success', plain: true})
  } catch (e) {
    if (e?.code === 409 && !force) {
      cmdBusy.value = false
      ElMessageBox.confirm(t('tgUserCmdForceConfirm', {message: e.message}), {
        confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning',
      }).then(() => installCmd(true)).catch(() => {})
      return
    }
    ElMessage({message: e?.message || 'error', type: 'error', plain: true})
  } finally {
    cmdBusy.value = false
  }
}

async function uninstallCmd() {
  if (cmdBusy.value) return
  cmdBusy.value = true
  try {
    applyBind(await notifyCmdUninstall())
  } catch (e) { /* 同上 */ } finally {
    cmdBusy.value = false
  }
}

function unbind() {
  ElMessageBox.confirm(t('tgUserUnbindConfirm'), {
    confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning',
  }).then(async () => {
    await notifyDelete()
    bind.value = null
    emit('status', {configured: false, enabled: false})
    form.token = ''
    form.chatId = ''
    form.enabled = true
    form.pushNormal = true
    form.pushSpam = false
  }).catch(() => {})
}
</script>

<style scoped lang="scss">
.tg-card { flex: 0 0 auto; display: flex; flex-direction: column; gap: 14px; align-items: stretch; width: 100%; min-width: 0; color: var(--el-text-color-primary); }
.tg-card .title { font-size: 16px; font-weight: 600; }
.tg-desc, .tg-tip { color: var(--regular-text-color); font-size: 13px; line-height: 1.6; }
.tg-alert { width: 100%; }
.tg-status { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 13px; color: var(--regular-text-color); }
.tg-form { display: flex; gap: 10px; flex-wrap: wrap; width: 100%; }
.tg-token { flex: 1; min-width: 240px; }
.tg-chat { width: 180px; }
.tg-switches { display: flex; gap: 22px; flex-wrap: wrap; font-size: 14px; }
.tg-switches label { display: flex; align-items: center; gap: 8px; cursor: pointer; }
.tg-actions { display: flex; gap: 10px; flex-wrap: wrap; }
</style>
