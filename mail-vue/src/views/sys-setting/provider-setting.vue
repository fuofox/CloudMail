<template>
  <div class="settings-card provider-panel">
    <div class="card-title provider-title-row">
      <span>{{ t('sendProviders') }}</span>
      <span class="provider-title-actions">
        <el-button type="primary" size="small" @click="openKeyDialog()">{{ t('providerAddKey') }}</el-button>
        <el-button size="small" :loading="saving" @click="save">{{ t('save') }}</el-button>
      </span>
    </div>
    <div v-loading="loading" class="provider-body card-content">
      <div class="provider-row provider-agg">
        <div>
          <div class="provider-label">{{ t('aggregation') }}</div>
          <div class="provider-desc">{{ t('aggregationDesc') }}</div>
        </div>
        <el-switch v-model="form.aggregationEnabled" :active-value="1" :inactive-value="0" @change="dirty = true"/>
      </div>

      <div class="provider-section">{{ t('providerKeyList') }}</div>
      <div v-if="!configuredKeys.length" class="provider-desc">{{ t('providerLogEmpty') }}</div>
      <div v-for="row in configuredKeys" :key="row.domain + ':' + row.provider" class="provider-key-row">
        <span class="provider-name">{{ row.domain }}</span>
        <el-tag size="small">{{ labels[row.provider] }}</el-tag>
        <code class="provider-mask">{{ row.mask || '******' }}</code>
        <el-tag size="small" :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? t('providerEnabled') : t('disabled') }}</el-tag>
        <span class="provider-usage">{{ t('providerUsage', {day: row.dayUsed, month: row.monthUsed}) }}</span>
        <span class="provider-spacer"/>
        <el-button size="small" @click="openKeyDialog(row.domain, row.provider)">{{ t('providerEditKey') }}</el-button>
        <el-button size="small" type="danger" plain @click="deleteKey(row.domain, row.provider)">{{ t('providerDeleteKey') }}</el-button>
      </div>

      <div class="provider-row provider-domain-row">
        <span class="provider-label">{{ t('providerDomain') }}</span>
        <el-select v-model="domain" @change="onDomainChange">
          <el-option v-for="d in form.domainList" :key="d" :label="d" :value="d"/>
        </el-select>
      </div>

      <div class="provider-desc provider-priority-desc">{{ t('providerPriority') }} · {{ t('providerCapDesc') }}</div>

      <div v-for="(key, index) in current.order" :key="key" class="provider-card">
        <div class="provider-card-head">
          <span class="provider-name">{{ index + 1 }}. {{ labels[key] }}</span>
          <el-tag size="small" :type="current.channels[key].configured ? 'success' : 'info'">
            {{ current.channels[key].configured ? t('providerConfigured') : t('providerNotConfigured') }}
          </el-tag>
          <span class="provider-usage">
            {{ t('providerUsage', {day: current.channels[key].dayUsed, month: current.channels[key].monthUsed}) }}
          </span>
          <span class="provider-spacer"/>
          <el-button size="small" :disabled="index === 0" @click="move(index, -1)">↑</el-button>
          <el-button size="small" :disabled="index === current.order.length - 1" @click="move(index, 1)">↓</el-button>
          <el-switch v-model="current.channels[key].enabled" :active-value="1" :inactive-value="0"
                     :active-text="t('providerEnabled')" @change="dirty = true"/>
        </div>
        <div class="provider-grid">
          <el-form-item :label="t('providerApiKey')" label-position="top">
            <el-input v-model="keyInputs[domain + ':' + key]" type="password" show-password
                      :placeholder="current.channels[key].mask || t('providerKeyPlaceholder')"
                      autocomplete="new-password" @input="dirty = true"/>
          </el-form-item>
          <el-form-item v-if="key === 'ahasend'" :label="t('providerAccountId')" label-position="top">
            <el-input v-model="current.channels[key].accountId" placeholder="account_id" @input="dirty = true"/>
          </el-form-item>
          <el-form-item :label="t('providerDailyCap')" label-position="top">
            <el-input-number v-model="current.channels[key].dailyCap" :min="0" :max="1000000"
                             controls-position="right" @change="dirty = true"/>
          </el-form-item>
          <el-form-item :label="t('providerMonthlyCap')" label-position="top">
            <el-input-number v-model="current.channels[key].monthlyCap" :min="0" :max="1000000"
                             controls-position="right" @change="dirty = true"/>
          </el-form-item>
        </div>
        <div class="provider-card-actions">
          <el-button size="small" :loading="testing === key" :disabled="!current.channels[key].configured"
                     @click="testSend(key)">{{ t('providerTestSend') }}</el-button>
          <el-button v-if="current.channels[key].hasKey" size="small" type="danger" plain
                     @click="clearKey(key)">{{ t('providerKeyClear') }}</el-button>
        </div>
      </div>

      <div class="provider-grid provider-test">
        <el-form-item :label="t('providerTestFrom')" label-position="top">
          <el-input :model-value="'admin@' + domain" disabled/>
        </el-form-item>
        <el-form-item :label="t('providerTestTo')" label-position="top">
          <el-input :model-value="testTo" disabled/>
        </el-form-item>
      </div>
      <div class="provider-desc">{{ t('providerTestDesc') }}</div>

      <div class="provider-section">{{ t('providerWebhook') }}</div>
      <div class="provider-desc">{{ t('providerWebhookDesc') }}</div>
      <div v-for="key in providerKeys" :key="'wh-' + key" class="provider-webhook">
        <span class="provider-name">{{ labels[key] }}</span>
        <code class="provider-url">{{ webhookUrl(key) }}</code>
        <el-input v-model="webhookInputs[key]" type="password" show-password
                  :placeholder="form.webhooks[key]?.mask || t('providerWebhookSecret')"
                  autocomplete="new-password" @input="dirty = true"/>
        <el-button v-if="form.webhooks[key]?.configured" size="small" type="danger" plain
                   @click="clearWebhook(key)">{{ t('providerKeyClear') }}</el-button>
      </div>

      <div class="provider-section">{{ t('providerLogs') }}</div>
      <div v-if="!form.logs.length" class="provider-desc">{{ t('providerLogEmpty') }}</div>
      <div v-for="log in form.logs" :key="log.logId" class="provider-log">
        <span>{{ log.createTime }} UTC</span>
        <span>{{ log.domain }}</span>
        <span>{{ labels[log.provider] || log.provider }}</span>
        <el-tag size="small" :type="log.status === 'success' ? 'success' : (log.status === 'skipped' ? 'info' : 'danger')">
          {{ log.kind }}/{{ log.status }}
        </el-tag>
        <span v-if="log.error" class="provider-log-error">{{ log.error }}</span>
      </div>
    </div>
    <el-dialog v-model="keyDialogShow" :title="keyForm.editing ? t('providerEditKey') : t('providerAddKey')" width="440">
      <el-form label-position="top">
        <el-form-item :label="t('providerDomain')">
          <el-select v-model="keyForm.domain" style="width: 100%">
            <el-option v-for="d in form.domainList" :key="d" :label="d" :value="d"/>
          </el-select>
        </el-form-item>
        <el-form-item :label="t('providerChannel')">
          <el-select v-model="keyForm.provider" style="width: 100%">
            <el-option v-for="k in providerKeys" :key="k" :label="labels[k]" :value="k"/>
          </el-select>
        </el-form-item>
        <el-form-item :label="t('providerApiKey')">
          <el-input v-model="keyForm.apiKey" type="password" show-password autocomplete="new-password"
                    :placeholder="keyForm.mask || t('providerKeyPlaceholder')"/>
        </el-form-item>
        <el-form-item v-if="keyForm.provider === 'ahasend'" :label="t('providerAccountId')">
          <el-input v-model="keyForm.accountId" placeholder="account_id"/>
        </el-form-item>
        <el-form-item :label="t('providerEnabled')">
          <el-switch v-model="keyForm.enabled" :active-value="1" :inactive-value="0"/>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="keyDialogShow = false">{{ t('cancel') }}</el-button>
        <el-button type="primary" :loading="saving" @click="saveKeyDialog">{{ t('save') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import {computed, onMounted, reactive, ref} from 'vue'
import {useI18n} from 'vue-i18n'
import {ElMessage, ElMessageBox} from 'element-plus'
import {providersQuery, providersSave, providerTest} from '@/request/setting.js'
import {useUserStore} from '@/store/user.js'
import {sortDomains} from '@/utils/domain-sort.js'

const {t} = useI18n()
const emit = defineEmits(['changed'])
const labels = {resend: 'Resend', plunk: 'Plunk', ahasend: 'AhaSend'}
const providerKeys = ['resend', 'plunk', 'ahasend']

const keyDialogShow = ref(false)
const keyForm = reactive({domain: '', provider: 'resend', apiKey: '', accountId: '', enabled: 1, mask: '', editing: false})
const loading = ref(false)
const saving = ref(false)
const testing = ref('')
const dirty = ref(false)
const domain = ref('')
const userStore = useUserStore()
const testTo = computed(() => userStore.user?.email || '')
const keyInputs = reactive({})
const webhookInputs = reactive({resend: '', plunk: '', ahasend: ''})
const clearedKeys = reactive({})
const clearedWebhooks = reactive({})
const form = reactive({aggregationEnabled: 0, domainList: [], domains: {}, webhooks: {}, logs: []})

const emptyDomain = () => ({
  order: [...providerKeys],
  channels: Object.fromEntries(providerKeys.map(k => [k, {
    enabled: 1, dailyCap: 0, monthlyCap: 0, accountId: '', configured: false,
    hasKey: false, mask: '', dayUsed: 0, monthUsed: 0
  }]))
})
const current = computed(() => form.domains[domain.value] || emptyDomain())

function applyData(data) {
  form.aggregationEnabled = data.aggregationEnabled
  form.domainList = sortDomains(data.domainList || [])
  form.domains = data.domains || {}
  form.webhooks = data.webhooks || {}
  form.logs = data.logs || []
  if (!domain.value || !form.domainList.includes(domain.value)) {
    domain.value = form.domainList[0] || ''
  }
  Object.keys(keyInputs).forEach(k => delete keyInputs[k])
  Object.keys(clearedKeys).forEach(k => delete clearedKeys[k])
  Object.keys(clearedWebhooks).forEach(k => delete clearedWebhooks[k])
  providerKeys.forEach(k => webhookInputs[k] = '')
  dirty.value = false
}

async function load() {
  loading.value = true
  try {
    const data = await providersQuery()
    applyData(data)
  } finally {
    loading.value = false
  }
}

const configuredKeys = computed(() => {
  const rows = []
  for (const d of form.domainList) {
    const cfg = form.domains[d]
    if (!cfg) continue
    for (const k of providerKeys) {
      const ch = cfg.channels[k]
      if (ch?.hasKey) rows.push({domain: d, provider: k, mask: ch.mask, enabled: ch.enabled, dayUsed: ch.dayUsed, monthUsed: ch.monthUsed})
    }
  }
  return rows
})
function openKeyDialog(d, k) {
  const ch = d && k ? form.domains[d]?.channels[k] : null
  keyForm.domain = d || domain.value || form.domainList[0] || ''
  keyForm.provider = k || 'resend'
  keyForm.apiKey = ''
  keyForm.accountId = ch?.accountId || ''
  keyForm.enabled = ch?.enabled ?? 1
  keyForm.mask = ch?.mask || ''
  keyForm.editing = !!ch?.hasKey
  keyDialogShow.value = true
}
async function saveKeyDialog() {
  const cfg = form.domains[keyForm.domain]
  if (!cfg) return
  const ch = cfg.channels[keyForm.provider]
  if (!ch.hasKey && !keyForm.apiKey.trim()) {
    ElMessage({message: t('providerKeyRequired'), type: 'warning', plain: true})
    return
  }
  if (keyForm.apiKey.trim()) {
    keyInputs[keyForm.domain + ':' + keyForm.provider] = keyForm.apiKey.trim()
    delete clearedKeys[keyForm.domain + ':' + keyForm.provider]
  }
  ch.accountId = keyForm.accountId
  ch.enabled = keyForm.enabled
  domain.value = keyForm.domain
  dirty.value = true
  await save()
  keyDialogShow.value = false
}
async function deleteKey(d, k) {
  await ElMessageBox.confirm(t('providerDeleteConfirm', {domain: d, provider: labels[k]}), t('providerDeleteKey'), {type: 'warning'})
  clearedKeys[d + ':' + k] = true
  keyInputs[d + ':' + k] = ''
  dirty.value = true
  await save()
}
onMounted(load)

function onDomainChange() {
}

function move(index, delta) {
  const order = current.value.order
  const target = index + delta
  ;[order[index], order[target]] = [order[target], order[index]]
  dirty.value = true
}

function clearKey(key) {
  clearedKeys[domain.value + ':' + key] = true
  keyInputs[domain.value + ':' + key] = ''
  dirty.value = true
}

function clearWebhook(key) {
  clearedWebhooks[key] = true
  webhookInputs[key] = ''
  dirty.value = true
}

function webhookUrl(key) {
  const origin = window.location.origin
  return key === 'resend' ? `${origin}/api/webhooks` : `${origin}/api/webhooks/${key}`
}

async function save() {
  saving.value = true
  try {
    const domains = {}
    for (const d of form.domainList) {
      const cfg = form.domains[d]
      if (!cfg) continue
      domains[d] = {
        order: cfg.order,
        channels: Object.fromEntries(providerKeys.map(k => [k, {
          enabled: cfg.channels[k].enabled,
          dailyCap: cfg.channels[k].dailyCap,
          monthlyCap: cfg.channels[k].monthlyCap,
          accountId: cfg.channels[k].accountId,
          apiKey: clearedKeys[d + ':' + k] ? '__CLEAR__' : (keyInputs[d + ':' + k] || undefined)
        }]))
      }
    }
    const webhooks = Object.fromEntries(providerKeys.map(k => [k, {
      secret: clearedWebhooks[k] ? '__CLEAR__' : (webhookInputs[k] || undefined)
    }]))
    const data = await providersSave({
      aggregationEnabled: form.aggregationEnabled, domains, webhooks
    })
    applyData(data)
    ElMessage({message: t('save'), type: 'success', plain: true})
    emit('changed', data)
  } finally {
    saving.value = false
  }
}

async function testSend(key) {
  if (dirty.value) {
    ElMessage({message: t('providerSaveFirst'), type: 'warning', plain: true})
    return
  }
  await ElMessageBox.confirm(t('providerTestDesc'), t('providerTestSend'), {type: 'warning'})
  testing.value = key
  try {
    await providerTest({domain: domain.value, provider: key, to: testTo.value})
    ElMessage({message: t('providerTestOk', {provider: labels[key]}), type: 'success', plain: true})
    await load()
  } finally {
    testing.value = ''
  }
}
</script>

<style scoped>
/* 与邮箱设置其他卡片一致：父级 scoped 样式不进子组件内部，卡片内边距在此自带 */
.provider-panel {
  background-color: var(--el-bg-color);
  border-radius: var(--cm-radius-md);
  border: 1px solid var(--el-border-color);
  overflow: hidden;
  max-width: 900px;
  width: 100%;
  flex: 0 0 auto;
  box-sizing: border-box;
  color: var(--el-text-color-primary);
}
.provider-title-row {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  font-size: 15px; font-weight: bold;
  padding: 15px 20px 12px;
  border-bottom: 1px solid var(--el-border-color);
}
.provider-title-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-left: auto; }
.provider-body { display: flex; flex-direction: column; gap: 14px; padding: 20px; box-sizing: border-box; }
.provider-agg { align-items: center; }
.provider-agg > div:first-child { flex: 1; min-width: 0; }
.provider-agg .provider-desc { margin-top: 4px; }
.provider-agg .el-switch { flex: 0 0 auto; }
.provider-domain-row { margin-top: 8px; }
.provider-domain-row .el-select { width: min(240px, 60%); flex: 0 0 auto; }
.provider-priority-desc { margin-top: -6px; }
@media (max-width: 767px) {
  .provider-title-row { padding: 14px 16px 10px; }
  .provider-body { padding: 16px; }
}
.provider-key-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; border: 1px solid var(--el-border-color); border-radius: var(--cm-radius-xl); padding: 10px 14px; }
.provider-mask { font-size: 12px; opacity: .8; }
.provider-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.provider-label { font-weight: 600; }
.provider-desc { font-size: 12px; opacity: .72; line-height: 1.6; }
.provider-card { border: 1px solid var(--el-border-color); border-radius: var(--cm-radius-xl); padding: 12px 14px; }
.provider-card-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.provider-name { font-weight: 600; min-width: 92px; }
.provider-usage { font-size: 12px; opacity: .72; }
.provider-spacer { flex: 1; }
.provider-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 0 14px; margin-top: 6px; }
.provider-card-actions { display: flex; gap: 8px; }
.provider-section { font-weight: 600; margin-top: 6px; }
.provider-webhook { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.provider-webhook .el-input { flex: 1; min-width: 200px; }
.provider-url { font-size: 12px; word-break: break-all; }
.provider-log { display: flex; align-items: center; gap: 10px; font-size: 12px; flex-wrap: wrap; }
.provider-log-error { opacity: .72; word-break: break-all; }

</style>
