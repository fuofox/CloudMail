<template>
  <div class="notify-layout">
    <nav class="nc-subnav">
      <div v-for="item in navItems" :key="item.key" class="nc-nav-item"
           :class="{on: activeChannel === item.key}" @click="activeChannel = item.key">
        <Icon :icon="item.icon" width="17" height="17"/>
        <span class="nc-nav-label">{{ item.label }}</span>
        <span v-if="item.key !== 'overview'" class="nc-dot" :class="{on: channelConfigured(item.key)}"
              :title="channelConfigured(item.key) ? $t('notifyConfigured') : $t('notifyNotConfigured')"/>
      </div>
    </nav>

    <div class="nc-main">
      <!-- 全部 / 统一开关 -->
      <div v-if="activeChannel === 'overview'" class="nc-panel">
        <div class="nc-title">{{ $t('notifyChannels') }}</div>
        <div class="nc-desc">{{ $t('notifyChannelsDesc') }}</div>
        <div class="nc-desc">{{ $t('notifyOverviewDesc') }}</div>
        <div v-if="loading" class="nc-tip">{{ $t('loading') }}…</div>
        <el-alert v-else-if="loadError" type="error" :closable="false" show-icon :title="$t('tgLoadError')">
          <el-button size="small" @click="load">{{ $t('retry') }}</el-button>
        </el-alert>
        <div class="nc-switches">
          <label><el-switch v-model="pref.pushNormal" @change="savePref"/> {{ $t('notifyPrefNormal') }}</label>
          <label><el-switch v-model="pref.pushCode" @change="savePref"/> {{ $t('notifyPrefCode') }}</label>
          <label><el-switch v-model="pref.pushNoone" @change="savePref"/> {{ $t('notifyPrefNoone') }}</label>
          <label><el-switch v-model="pref.codeMask" @change="savePref"/> {{ $t('notifyPrefCodeMask') }}</label>
        </div>
        <div class="nc-status-list">
          <div v-for="item in navItems.slice(1)" :key="item.key" class="nc-status-row" @click="activeChannel = item.key">
            <Icon :icon="item.icon" width="17" height="17"/>
            <span class="nc-status-name">{{ item.label }}</span>
            <el-tag size="small" :type="channelConfigured(item.key) ? 'success' : 'info'">
              {{ channelConfigured(item.key) ? $t('notifyConfigured') : $t('notifyNotConfigured') }}
            </el-tag>
          </div>
        </div>
      </div>

      <!-- TG：仅用户级绑定（我的机器人）；管理员机器人见邮箱设置→推送存储 -->
      <div v-if="activeChannel === 'tg'" class="nc-panel">
        <el-alert v-if="tgError" type="error" :closable="false" show-icon :title="$t('tgLoadError')">
          <el-button size="small" @click="retryTg">{{ $t('retry') }}</el-button>
        </el-alert>
        <TgCard v-else :key="tgKey" @status="tgUserStatus = $event"/>
      </div>

      <!-- Web Push -->
      <div v-if="activeChannel === 'webpush'" class="nc-panel">
        <div class="nc-head">
          <span class="nc-name">{{ $t('webPushTitle') }}</span>
          <el-tag size="small" :type="subs.length ? 'success' : 'info'">
            {{ subs.length ? $t('notifyConfigured') : $t('notifyNotConfigured') }}
          </el-tag>
        </div>
        <div class="nc-desc">{{ $t('webPushDesc') }}</div>
        <div v-if="!supported" class="nc-tip">{{ $t('webPushUnsupported') }}</div>
        <div class="nc-actions">
          <el-button v-if="!currentEndpoint" type="primary" :disabled="!supported" :loading="busy === 'webpush'"
                     @click="enableWebPush">{{ $t('webPushEnable') }}</el-button>
          <el-button v-else :loading="busy === 'webpush'" @click="disableWebPush">{{ $t('webPushDisable') }}</el-button>
          <el-button :loading="busy === 'webpush-test'" @click="testWebPush">{{ $t('webPushTest') }}</el-button>
        </div>
        <div class="nc-devices">
          <div class="nc-tip">{{ $t('webPushDevices') }}：{{ subs.length || $t('webPushNoDevice') }}</div>
          <div v-for="s in subs" :key="s.id" class="nc-device">
            <span>{{ s.endpointHost }} · {{ shortUa(s.ua) }} · {{ s.createTime || '' }}</span>
            <el-button size="small" text type="danger" @click="removeSub(s)">{{ $t('notifyDelete') }}</el-button>
          </div>
        </div>
      </div>

      <!-- Bark / ntfy / 企业微信 / 飞书 / 钉钉 -->
      <template v-for="ch in channelDefs" :key="ch.key">
        <div v-if="activeChannel === ch.key" class="nc-panel">
          <div class="nc-head">
            <span class="nc-name">{{ ch.name }}</span>
            <el-tag size="small" :type="state[ch.key]?.configured ? 'success' : 'info'">
              {{ state[ch.key]?.configured ? $t('notifyConfigured') : $t('notifyNotConfigured') }}
            </el-tag>
            <span v-if="state[ch.key]?.mask" class="nc-mask">{{ state[ch.key].mask }}</span>
            <label v-if="state[ch.key]?.configured" class="nc-enable">
              <el-switch v-model="state[ch.key].enabledBool" @change="toggle(ch.key)"/> {{ $t('enabled') }}
            </label>
          </div>
          <div class="nc-desc">{{ ch.desc }}</div>
          <div v-if="state[ch.key]?.lastError" class="nc-error">{{ state[ch.key].lastError }}</div>
          <div class="nc-form">
            <el-input v-for="f in ch.fields" :key="f.key" v-model="forms[ch.key][f.key]"
                      :type="f.secret ? 'password' : 'text'" :show-password="!!f.secret" autocomplete="off"
                      :placeholder="fieldPlaceholder(ch.key, f)"/>
          </div>
          <div class="nc-actions">
            <el-button type="primary" :loading="busy === ch.key + '-save'" @click="save(ch.key)">{{ $t('notifySave') }}</el-button>
            <el-button :loading="busy === ch.key + '-test'" @click="test(ch.key)">{{ $t('notifyTest') }}</el-button>
            <el-button v-if="state[ch.key]?.configured" type="danger" plain
                       :loading="busy === ch.key + '-delete'" @click="remove(ch.key)">{{ $t('notifyDelete') }}</el-button>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import {computed, onErrorCaptured, onMounted, reactive, ref, watch} from 'vue'
import {useI18n} from 'vue-i18n'
import {Icon} from '@iconify/vue'
import {
  notifyChannels, notifyPref, notifyChannelSave, notifyChannelToggle,
  notifyChannelDelete, notifyChannelTest, webpushSubscribe, webpushUnsubscribe, webpushTest
} from '@/request/notify.js'
import TgCard from '@/views/setting/tg-card.vue'

const props = defineProps({
  initialChannel: {type: String, default: 'overview'},
})
const {t} = useI18n()
const busy = ref('')
const loading = ref(true)
const loadError = ref(false)
const pref = reactive({pushNormal: true, pushCode: true, pushNoone: false, codeMask: false})
const state = reactive({})
const subs = ref([])
const vapidPublicKey = ref('')
const supported = ref('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)
const currentEndpoint = ref('')
const tgUserStatus = ref({configured: false, enabled: false})
const tgError = ref(false)
const tgKey = ref(0)
// TG 子组件渲染异常时显示重试入口，不留空白面板
onErrorCaptured(() => { tgError.value = true; return false })
function retryTg() { tgError.value = false; tgKey.value++ }

const channelDefs = [
  {key: 'bark', name: 'Bark（iOS）', desc: 'Bark App 里复制 Key 填入；自建服务器改服务器地址。',
   fields: [{key: 'server', label: '服务器（默认 https://api.day.app）'}, {key: 'key', label: 'Bark Key', secret: true}]},
  {key: 'ntfy', name: 'Ntfy', desc: '填主题名，手机 ntfy App 订阅同一主题；自建改服务器地址，私有主题填 Token。',
   fields: [{key: 'server', label: '服务器（默认 https://ntfy.sh）'}, {key: 'topic', label: '主题 Topic'}, {key: 'token', label: 'Token（可选）', secret: true}]},
  {key: 'wecom', name: '企微 Webhook', desc: '企业微信群 → 群机器人 → 复制 Webhook 地址填入。',
   fields: [{key: 'webhook', label: 'Webhook 地址', secret: true}]},
  {key: 'feishu', name: '飞书 Webhook', desc: '飞书群 → 设置 → 群机器人 → 自定义机器人，复制 Webhook 地址填入。',
   fields: [{key: 'webhook', label: 'Webhook 地址', secret: true}]},
  {key: 'dingtalk', name: '钉钉 Webhook', desc: '钉钉群 → 智能群助手 → 自定义机器人，复制 Webhook；安全设置选「加签」时填 Secret。',
   fields: [{key: 'webhook', label: 'Webhook 地址', secret: true}, {key: 'secret', label: '加签 Secret（可选）', secret: true}]},
]
const forms = reactive(Object.fromEntries(channelDefs.map(ch =>
  [ch.key, Object.fromEntries(ch.fields.map(f => [f.key, '']))])))

// 左侧渠道列表（效仿邮箱设置二级可选 UI）
const navItems = computed(() => [
  {key: 'overview', label: t('notifyOverview'), icon: 'lucide:layout-grid'},
  {key: 'tg', label: 'TG机器人', icon: 'lucide:send'},
  {key: 'webpush', label: 'Web推送', icon: 'lucide:bell-ring'},
  {key: 'bark', label: 'Bark', icon: 'lucide:smartphone'},
  {key: 'ntfy', label: 'Ntfy', icon: 'lucide:radio'},
  {key: 'wecom', label: '企微', icon: 'lucide:building-2'},
  {key: 'feishu', label: '飞书', icon: 'lucide:feather'},
  {key: 'dingtalk', label: '钉钉', icon: 'lucide:pin'},
])
const channelKeys = computed(() => navItems.value.map(i => i.key))
const activeChannel = ref(channelKeys.value.includes(props.initialChannel) ? props.initialChannel : 'overview')
watch(() => props.initialChannel, ch => {
  if (ch && channelKeys.value.includes(ch)) activeChannel.value = ch
})

function channelConfigured(key) {
  if (key === 'tg') return !!tgUserStatus.value.configured
  if (key === 'webpush') return subs.value.length > 0
  return !!state[key]?.configured
}

function fieldPlaceholder(key, f) {
  if (f.secret && state[key]?.configured) return t('notifyKeepBlank', {mask: state[key].mask || ''})
  return f.label
}
function shortUa(ua) {
  if (!ua) return '-'
  if (/iPhone|iPad/.test(ua)) return 'iOS'
  if (/Android/.test(ua)) return 'Android'
  if (/Windows/.test(ua)) return 'Windows'
  if (/Macintosh/.test(ua)) return 'macOS'
  return ua.slice(0, 24)
}
function toast(msg, type = 'success') { ElMessage({message: msg, type, plain: true}) }

async function load() {
  loading.value = true
  loadError.value = false
  try {
    const data = await notifyChannels()
    pref.pushNormal = !!data.pref.pushNormal
    pref.pushCode = !!data.pref.pushCode
    pref.pushNoone = !!data.pref.pushNoone
    pref.codeMask = !!data.pref.codeMask
    for (const ch of data.channels) state[ch.channel] = {...ch, enabledBool: !!ch.enabled}
    subs.value = data.webpush?.subscriptions || []
    vapidPublicKey.value = data.webpush?.vapidPublicKey || ''
    if (supported.value) {
      const reg = await navigator.serviceWorker.ready.catch(() => null)
      const sub = await reg?.pushManager.getSubscription().catch(() => null)
      currentEndpoint.value = sub?.endpoint || ''
    }
  } catch (e) {
    loadError.value = true
  } finally {
    loading.value = false
  }
}
onMounted(load)

async function savePref() {
  try {
    await notifyPref({
      pushNormal: pref.pushNormal ? 1 : 0, pushCode: pref.pushCode ? 1 : 0,
      pushNoone: pref.pushNoone ? 1 : 0, codeMask: pref.codeMask ? 1 : 0
    })
  } catch (e) { load() }
}

function b64urlToBytes(s) {
  const pad = '='.repeat((4 - s.length % 4) % 4)
  const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, ch => ch.charCodeAt(0))
}

async function enableWebPush() {
  busy.value = 'webpush'
  try {
    const perm = await Notification.requestPermission()
    if (perm !== 'granted') return toast(t('webPushDenied'), 'warning')
    const reg = await navigator.serviceWorker.ready
    let sub = await reg.pushManager.getSubscription()
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: b64urlToBytes(vapidPublicKey.value)
      })
    }
    await webpushSubscribe(sub.toJSON(), navigator.userAgent)
    currentEndpoint.value = sub.endpoint
    toast(t('notifySaved'))
    await load()
  } catch (e) {
    if (e?.name === 'NotAllowedError') toast(t('webPushDenied'), 'warning')
  } finally { busy.value = '' }
}

async function disableWebPush() {
  busy.value = 'webpush'
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    if (sub) {
      await webpushUnsubscribe({endpoint: sub.endpoint})
      await sub.unsubscribe().catch(() => {})
    }
    currentEndpoint.value = ''
    await load()
  } catch (e) { /* 拦截器提示 */ } finally { busy.value = '' }
}

async function removeSub(s) {
  try { await webpushUnsubscribe({id: s.id}); await load() } catch (e) { /* 同上 */ }
}

async function testWebPush() {
  busy.value = 'webpush-test'
  try { await webpushTest(); toast(t('notifyTestOk')) }
  catch (e) { /* 同上 */ } finally { busy.value = '' }
}

function cleanForm(key) {
  return Object.fromEntries(Object.entries(forms[key]).map(([k, v]) => [k, (v || '').trim()]))
}

async function save(key) {
  busy.value = key + '-save'
  try {
    await notifyChannelSave({channel: key, config: cleanForm(key), enabled: 1})
    for (const f of Object.keys(forms[key])) forms[key][f] = ''
    toast(t('notifySaved'))
    await load()
  } catch (e) { /* 同上 */ } finally { busy.value = '' }
}

async function test(key) {
  busy.value = key + '-test'
  try { await notifyChannelTest(key, cleanForm(key)); toast(t('notifyTestOk')) }
  catch (e) { /* 同上 */ } finally { busy.value = '' }
}

async function toggle(key) {
  try {
    await notifyChannelToggle({channel: key, enabled: state[key].enabledBool ? 1 : 0})
  } catch (e) { state[key].enabledBool = !state[key].enabledBool }
}

async function remove(key) {
  try {
    await ElMessageBox.confirm(t('notifyDeleteConfirm'), '', {type: 'warning'})
  } catch { return }
  busy.value = key + '-delete'
  try { await notifyChannelDelete(key); await load() }
  catch (e) { /* 同上 */ } finally { busy.value = '' }
}
</script>

<style scoped lang="scss">
.notify-layout { box-sizing: border-box; display: flex; gap: 0; width: 100%; min-width: 0; color: var(--el-text-color-primary); }
.nc-subnav {
  width: 168px; flex: 0 0 auto; padding-right: 14px; margin-right: 18px;
  border-right: 1px solid var(--el-border-color);
  display: flex; flex-direction: column; gap: 2px;
}
.nc-nav-item {
  display: flex; align-items: center; gap: 9px;
  padding: 9px 11px; border-radius: 9px; cursor: pointer;
  color: var(--el-text-color-regular); transition: background .15s, color .15s;
  white-space: nowrap; font-size: 14px;
}
.nc-nav-item:hover { background: var(--el-fill-color-light); }
.nc-nav-item.on { background: var(--el-color-primary); color: #fff; font-weight: 600; }
.nc-nav-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.nc-dot { width: 7px; height: 7px; border-radius: 999px; background: var(--el-border-color-darker, #c0c4cc); flex: 0 0 auto; }
.nc-dot.on { background: var(--el-color-success, #67c23a); }
.nc-nav-item.on .nc-dot { background: rgba(255,255,255,.45); }
.nc-nav-item.on .nc-dot.on { background: #fff; }
.nc-main { flex: 1; min-width: 0; min-height: 0; }
.nc-panel { display: flex; flex-direction: column; gap: 10px; width: 100%; min-width: 0; flex: 0 0 auto; }
.nc-title { font-size: 18px; font-weight: 600; }
.nc-desc { color: var(--el-text-color-secondary); font-size: 13px; line-height: 1.6; max-width: 100%; box-sizing: border-box; white-space: normal; overflow-wrap: anywhere; word-break: break-word; }
.nc-switches { display: flex; flex-wrap: wrap; gap: 10px 22px; margin: 6px 0 4px; }
.nc-switches label, .nc-enable { display: inline-flex; align-items: center; gap: 8px; font-size: 14px; }
.nc-status-list { display: flex; flex-direction: column; margin-top: 6px; }
.nc-status-row {
  display: flex; align-items: center; gap: 10px; padding: 11px 6px; cursor: pointer;
  border-top: 1px solid var(--el-border-color-lighter); font-size: 14px;
}
.nc-status-row:hover { background: var(--el-fill-color-light); }
.nc-status-name { flex: 1; min-width: 0; }
.nc-divider { border-top: 1px solid var(--el-border-color); margin: 14px 0 4px; }
.nc-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.nc-name { font-weight: 600; font-size: 15px; }
.nc-mask { color: var(--el-text-color-secondary); font-size: 12px; word-break: break-all; }
.nc-enable { margin-left: auto; }
.nc-form { display: flex; flex-direction: column; gap: 10px; max-width: 560px; }
.nc-actions { display: flex; gap: 10px; flex-wrap: wrap; margin: 6px 0; }
.nc-tip { color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.6; }
.nc-error { color: var(--el-color-danger); font-size: 12px; }
.nc-device { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 13px; padding: 4px 0; }
@media (max-width: 767px) {
  .notify-layout { flex-direction: column; }
  .nc-subnav {
    width: 100%; flex-direction: row; overflow-x: auto; overflow-y: hidden;
    padding: 0 0 10px; margin: 0 0 14px; border-right: 0;
    border-bottom: 1px solid var(--el-border-color);
  }
  .nc-nav-item { flex: 0 0 auto; }
}
</style>
