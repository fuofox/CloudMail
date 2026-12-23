<template>
  <el-dialog v-model="show" :title="t('sendProviders')" width="880" class="provider-dialog" @open="load">
    <div v-loading="loading" class="provider-body">
      <div class="provider-row provider-agg">
        <div>
          <div class="provider-label">{{ t('aggregation') }}</div>
          <div class="provider-desc">{{ t('aggregationDesc') }}</div>
        </div>
        <el-switch v-model="form.aggregationEnabled" :active-value="1" :inactive-value="0" @change="dirty = true"/>
      </div>

      <div class="provider-row">
        <span class="provider-label">{{ t('providerDomain') }}</span>
        <el-select v-model="domain" style="width: 240px" @change="onDomainChange">
          <el-option v-for="d in form.domainList" :key="d" :label="d" :value="d"/>
        </el-select>
      </div>

      <div class="provider-desc">{{ t('providerPriority') }} · {{ t('providerCapDesc') }}</div>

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
          <el-input v-model="testFrom"/>
        </el-form-item>
        <el-form-item :label="t('providerTestTo')" label-position="top">
          <el-input v-model="testTo" placeholder="you@example.com"/>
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
    <template #footer>
      <el-button @click="show = false">{{ t('cancel') }}</el-button>
      <el-button type="primary" :loading="saving" @click="save">{{ t('save') }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import {computed, reactive, ref} from 'vue'
import {useI18n} from 'vue-i18n'
import {ElMessage, ElMessageBox} from 'element-plus'
import {providersQuery, providersSave, providerTest} from '@/request/setting.js'

const {t} = useI18n()
const emit = defineEmits(['changed'])
const labels = {resend: 'Resend', plunk: 'Plunk', ahasend: 'AhaSend'}
const providerKeys = ['resend', 'plunk', 'ahasend']

const show = ref(false)
const loading = ref(false)
const saving = ref(false)
const testing = ref('')
const dirty = ref(false)
const domain = ref('')
const testFrom = ref('')
const testTo = ref('')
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
  form.domainList = data.domainList || []
  form.domains = data.domains || {}
  form.webhooks = data.webhooks || {}
  form.logs = data.logs || []
  if (!domain.value || !form.domainList.includes(domain.value)) {
    domain.value = form.domainList[0] || ''
  }
  testFrom.value = domain.value ? `admin@${domain.value}` : ''
  Object.keys(keyInputs).forEach(k => delete keyInputs[k])
  Object.keys(clearedKeys).forEach(k => delete clearedKeys[k])
  Object.keys(clearedWebhooks).forEach(k => delete clearedWebhooks[k])
  providerKeys.forEach(k => webhookInputs[k] = '')
  dirty.value = false
}

async function load() {
  loading.value = true
  try {
    const {data} = await providersQuery()
    applyData(data)
  } finally {
    loading.value = false
  }
}

function open() {
  show.value = true
}
defineExpose({open})

function onDomainChange() {
  testFrom.value = domain.value ? `admin@${domain.value}` : ''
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
    const {data} = await providersSave({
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
    await providerTest({domain: domain.value, provider: key, fromEmail: testFrom.value, to: testTo.value})
    ElMessage({message: t('providerTestOk', {provider: labels[key]}), type: 'success', plain: true})
    await load()
  } finally {
    testing.value = ''
  }
}
</script>

<style scoped>
.provider-body { display: flex; flex-direction: column; gap: 14px; max-height: 72vh; overflow-y: auto; padding-right: 4px; }
.provider-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.provider-label { font-weight: 600; }
.provider-desc { font-size: 12px; opacity: .72; line-height: 1.6; }
.provider-card { border: 1px solid var(--el-border-color); border-radius: 10px; padding: 12px 14px; }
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
@media (max-width: 820px) {
  .provider-dialog { width: 94vw !important; }
}
</style>
