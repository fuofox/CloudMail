<template>
  <div class="preference-item temp-card">
    <div class="title">{{ $t('tempMailTitle') }}</div>
    <div class="temp-desc">{{ $t('tempMailDesc', {max: maxPerUser}) }}</div>
    <div v-if="!enabled" class="temp-empty">{{ $t('tempMailDisabled') }}</div>
    <template v-else>
      <div class="temp-form">
        <el-input v-model="form.prefix" :placeholder="$t('tempMailPrefixPh')" maxlength="31" class="temp-prefix"/>
        <el-select v-model="form.domain" class="temp-domain">
          <el-option v-for="d in domains" :key="d" :label="'@' + d" :value="d"/>
        </el-select>
        <el-select v-model="form.ttl" class="temp-ttl">
          <el-option v-for="o in ttlOptions" :key="o.value" :label="o.label" :value="o.value"/>
        </el-select>
        <el-button type="primary" :loading="creating" @click="create">{{ $t('tempMailCreate') }}</el-button>
        <el-button :loading="creating" @click="createRandom">{{ $t('tempMailRandom') }}</el-button>
      </div>
      <div v-if="list.length" class="temp-list">
        <div v-for="item in list" :key="item.tempId" class="temp-row">
          <div class="temp-main">
            <div class="temp-addr">
              <code>{{ item.email }}</code>
              <el-tag size="small" :type="item.status === 'active' ? 'success' : 'info'">
                {{ item.status === 'active' ? $t('tempMailActive') : item.status === 'expired' ? $t('tempMailExpired') : $t('tempMailStopped') }}
              </el-tag>
              <el-tag v-if="item.receiveCount" size="small" type="warning">{{ $t('tempMailReceived', {n: item.receiveCount}) }}</el-tag>
            </div>
            <div class="temp-meta">
              <span v-if="item.status === 'active'">{{ $t('tempMailExpireAt') }}：{{ fmt(item.expireAt) }}（{{ remain(item.expireAt) }}）</span>
              <span v-else>{{ $t('tempMailReserveUntil') }}：{{ fmt(item.reserveUntil) }}</span>
            </div>
          </div>
          <div class="temp-ops">
            <el-button size="small" @click="copyText(item.email)">{{ $t('copy') }}</el-button>
            <el-dropdown trigger="click" @command="ttl => renew(item, ttl)">
              <el-button size="small">{{ $t('tempMailRenew') }}</el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item v-for="o in ttlOptions" :key="o.value" :command="o.value">{{ o.label }}</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
            <el-button v-if="item.status === 'active'" size="small" type="warning" plain @click="disable(item)">{{ $t('tempMailDisable') }}</el-button>
          </div>
        </div>
      </div>
      <div v-else class="temp-empty">{{ $t('tempMailEmpty') }}</div>
    </template>
  </div>
</template>
<script setup>
import {computed, onMounted, reactive, ref} from 'vue'
import {useI18n} from 'vue-i18n'
import {tempMailList, tempMailAdd, tempMailDisable, tempMailRenew} from '@/request/temp-mail.js'

const {t} = useI18n()
const enabled = ref(true)
const maxPerUser = ref(10)
const domains = ref([])
const list = ref([])
const creating = ref(false)
const form = reactive({prefix: '', domain: '', ttl: '7d'})
const ttlOptions = computed(() => [
  {value: '1h', label: t('tempMailTtl1h')},
  {value: '1d', label: t('tempMailTtl1d')},
  {value: '7d', label: t('tempMailTtl7d')},
  {value: '30d', label: t('tempMailTtl30d')},
])

async function load() {
  try {
    const data = await tempMailList()
    enabled.value = !!data.enabled
    maxPerUser.value = data.maxPerUser || 10
    domains.value = (data.domainList || []).map(d => String(d).replace(/^@/, ''))
    if (!form.domain && domains.value.length) form.domain = domains.value[0]
    list.value = data.list || []
  } catch { /* 未登录等静默 */ }
}
onMounted(load)

async function doCreate(prefix) {
  creating.value = true
  try {
    const row = await tempMailAdd({prefix, domain: form.domain, ttl: form.ttl})
    ElMessage({message: t('tempMailCreated', {email: row.email}), type: 'success', plain: true})
    form.prefix = ''
    await load()
  } finally { creating.value = false }
}
function create() { doCreate(form.prefix.trim()) }
function createRandom() { doCreate('') }

async function disable(item) {
  await ElMessageBox.confirm(t('tempMailDisableConfirm', {email: item.email}), {
    confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning'
  })
  await tempMailDisable(item.tempId)
  await load()
}
async function renew(item, ttl) {
  await tempMailRenew(item.tempId, ttl)
  ElMessage({message: t('saveSuccessMsg'), type: 'success', plain: true})
  await load()
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    ElMessage({message: t('copySuccessMsg'), type: 'success', plain: true})
  } catch { ElMessage({message: t('copyFailMsg'), type: 'error', plain: true}) }
}
function fmt(ms) {
  if (!ms) return '—'
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
function remain(ms) {
  const diff = ms - Date.now()
  if (diff <= 0) return t('tempMailExpired')
  const h = Math.floor(diff / 3600e3)
  if (h < 1) return t('tempMailRemainMin', {n: Math.max(1, Math.floor(diff / 60e3))})
  if (h < 48) return t('tempMailRemainHour', {n: h})
  return t('tempMailRemainDay', {n: Math.floor(h / 24)})
}
</script>
<style scoped>
.temp-card { display: flex; flex-direction: column; gap: 14px; margin-bottom: 40px; align-items: flex-start; width: 100%; }
.temp-desc, .temp-empty, .temp-meta { color: var(--regular-text-color); font-size: 13px; line-height: 1.6; }
.temp-form { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.temp-prefix { width: 180px; } .temp-domain { width: 190px; } .temp-ttl { width: 110px; }
.temp-list { display: flex; flex-direction: column; gap: 10px; width: 100%; max-width: 860px; }
.temp-row { display: flex; justify-content: space-between; gap: 14px; flex-wrap: wrap;
  border: 1px solid var(--el-border-color); border-radius: 12px; padding: 12px 14px; background: var(--el-bg-color); }
.temp-addr { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.temp-addr code { font-size: 14px; font-weight: 600; }
.temp-ops { display: flex; gap: 8px; align-items: center; }
</style>
