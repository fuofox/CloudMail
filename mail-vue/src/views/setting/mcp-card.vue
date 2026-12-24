<template>
  <div class="preference-item mcp-card">
    <div class="title">{{ $t('aiMcpTitle') }}</div>
    <div class="mcp-desc">{{ $t('aiMcpDesc') }}</div>

    <div class="mcp-endpoint">
      <span class="mcp-label">{{ $t('aiMcpEndpoint') }}</span>
      <code>{{ endpoint }}</code>
      <el-button size="small" @click="copyText(endpoint)">{{ $t('copy') }}</el-button>
      <el-button size="small" @click="guideShow = true">{{ $t('aiMcpGuide') }}</el-button>
    </div>

    <div class="mcp-form">
      <el-input v-model="form.name" :placeholder="$t('aiMcpNotePlaceholder')" maxlength="50" class="mcp-note"/>
      <el-select v-model="form.expireDays" class="mcp-expire">
        <el-option :label="$t('imapExpireNever')" :value="0"/>
        <el-option v-for="d in [30, 90, 180, 365]" :key="d" :label="$t('imapExpireDays', {days: d})" :value="d"/>
      </el-select>
      <label class="mcp-switch"><el-switch v-model="form.allowTriage" :active-value="1" :inactive-value="0"/> {{ $t('aiMcpAllowTriage') }}</label>
      <label class="mcp-switch"><el-switch v-model="form.allowDraft" :active-value="1" :inactive-value="0"/> {{ $t('aiMcpAllowDraft') }}</label>
      <el-button type="primary" :loading="creating" @click="create">{{ $t('aiMcpGenerate') }}</el-button>
    </div>

    <div v-if="keys.length" class="mcp-list">
      <div v-for="key in keys" :key="key.keyId" class="mcp-row">
        <div class="mcp-row-main">
          <div class="mcp-row-title">
            <span>{{ key.name }}</span>
            <el-tag size="small" :type="key.expired ? 'danger' : key.status === 0 ? 'success' : 'info'">
              {{ key.expired ? $t('imapExpired') : key.status === 0 ? $t('imapStatusOn') : $t('imapStatusOff') }}
            </el-tag>
            <el-tag size="small" type="info">{{ $t('aiMcpReadOnly') }}</el-tag>
            <el-tag v-if="key.allowTriage" size="small" type="warning">{{ $t('aiMcpAllowTriage') }}</el-tag>
            <el-tag v-if="key.allowDraft" size="small" type="warning">{{ $t('aiMcpAllowDraft') }}</el-tag>
          </div>
          <div class="mcp-row-meta">
            <code>{{ key.mask }}</code>
            <span>{{ $t('imapExpireAt') }}：{{ key.expireTime ? formatUtc(key.expireTime) : $t('imapExpireNever') }}</span>
            <span>{{ $t('imapLastUsed') }}：{{ key.lastUsed ? formatUtc(key.lastUsed) : $t('imapNeverUsed') }}</span>
            <span>{{ $t('imapCreatedAt') }}：{{ formatUtc(key.createTime) }}</span>
          </div>
          <div class="mcp-row-policy">
            <label class="mcp-switch"><el-switch :model-value="key.allowTriage" :active-value="1" :inactive-value="0"
              @change="v => updatePolicy(key, 'allowTriage', v)"/> {{ $t('aiMcpAllowTriage') }}</label>
            <label class="mcp-switch"><el-switch :model-value="key.allowDraft" :active-value="1" :inactive-value="0"
              @change="v => updatePolicy(key, 'allowDraft', v)"/> {{ $t('aiMcpAllowDraft') }}</label>
          </div>
        </div>
        <div class="mcp-row-ops">
          <el-button v-if="key.status === 0" size="small" type="warning" plain @click="revoke(key)">{{ $t('imapRevoke') }}</el-button>
          <el-button v-else size="small" type="success" plain @click="enable(key)">{{ $t('imapEnable') }}</el-button>
          <el-button size="small" type="danger" plain @click="remove(key)">{{ $t('delete') }}</el-button>
        </div>
      </div>
    </div>
    <div v-else class="mcp-empty">{{ $t('aiMcpEmpty') }}</div>

    <el-dialog v-model="plainShow" :title="$t('aiMcpGenerate')" width="560" @closed="plain = ''">
      <el-alert :title="$t('aiMcpPlainOnce')" type="warning" :closable="false" show-icon style="margin-bottom: 14px"/>
      <div class="mcp-plain">
        <code>{{ plain }}</code>
        <el-button type="primary" @click="copyText(plain)">{{ $t('imapCopy') }}</el-button>
      </div>
      <div class="mcp-plain-meta">{{ $t('aiMcpEndpoint') }}：{{ endpoint }}</div>
      <pre class="mcp-config">{{ configExample }}</pre>
    </el-dialog>

    <el-dialog v-model="guideShow" :title="$t('aiMcpGuideTitle')" width="560">
      <div class="mcp-guide-endpoint">{{ $t('aiMcpEndpoint') }}：<code>{{ endpoint }}</code></div>
      <pre class="mcp-guide">{{ $t('aiMcpGuideSteps') }}</pre>
    </el-dialog>
  </div>
</template>

<script setup>
import {computed, onMounted, reactive, ref} from 'vue'
import {useI18n} from 'vue-i18n'
import {mcpKeyCreate, mcpKeyDelete, mcpKeyList, mcpKeyUpdate} from '@/request/mcp.js'

const {t} = useI18n()
const keys = ref([])
const creating = ref(false)
const plainShow = ref(false)
const guideShow = ref(false)
const plain = ref('')
const form = reactive({name: '', expireDays: 0, allowTriage: 0, allowDraft: 0})

const endpoint = computed(() => `${window.location.origin}/mcp`)
const configExample = computed(() => [
  '# Claude Code',
  `claude mcp add --transport http chiceng-mail ${endpoint.value} --header "Authorization: Bearer ${plain.value || '<API Key>'}"`,
  '',
  '# Cursor mcp.json',
  JSON.stringify({mcpServers: {'chiceng-mail': {url: endpoint.value, headers: {Authorization: `Bearer ${plain.value || '<API Key>'}`}}}}, null, 2),
].join('\n'))

function formatUtc(v) {
  if (!v) return ''
  const d = new Date(String(v).replace(' ', 'T') + 'Z')
  return isNaN(d) ? v : d.toLocaleString()
}

async function load() {
  try {
    keys.value = await mcpKeyList() || []
  } catch (e) { /* 接口失败不影响个人设置其余部分 */ }
}
onMounted(load)

async function create() {
  if (creating.value) return
  creating.value = true
  try {
    const data = await mcpKeyCreate({...form, name: form.name.trim()})
    plain.value = data.plain
    plainShow.value = true
    form.name = ''
    await load()
  } catch (e) { /* 错误提示由 axios 拦截器统一弹出 */ } finally {
    creating.value = false
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    ElMessage({message: t('imapCopied'), type: 'success', plain: true})
  } catch (e) { /* 剪贴板不可用时可手动复制 */ }
}

async function updatePolicy(key, field, value) {
  await mcpKeyUpdate(key.keyId, {[field]: value})
  key[field] = value
}

function revoke(key) {
  ElMessageBox.confirm(t('aiMcpRevokeConfirm', {name: key.name}), {
    confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning',
  }).then(async () => {
    await mcpKeyUpdate(key.keyId, {status: 1})
    await load()
  }).catch(() => {})
}

async function enable(key) {
  await mcpKeyUpdate(key.keyId, {status: 0})
  await load()
}

function remove(key) {
  ElMessageBox.confirm(t('aiMcpDeleteConfirm', {name: key.name}), {
    confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning',
  }).then(async () => {
    await mcpKeyDelete(key.keyId)
    await load()
  }).catch(() => {})
}
</script>

<style scoped lang="scss">
.mcp-card { align-items: stretch !important; }
.mcp-desc, .mcp-empty { color: var(--regular-text-color); font-size: 13px; line-height: 1.6; }
.mcp-endpoint { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 14px; }
.mcp-label { font-weight: bold; }
.mcp-endpoint code, .mcp-row-meta code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; }
.mcp-form { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; width: 100%; }
.mcp-note { flex: 1; min-width: 180px; }
.mcp-expire { width: 130px; }
.mcp-switch { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; cursor: pointer; }
.mcp-list { display: flex; flex-direction: column; width: 100%; }
.mcp-row {
  display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap;
  padding: 12px 0; border-top: 1px solid var(--el-border-color-lighter, #ebeef5);
}
.mcp-row-title { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 14px; flex-wrap: wrap; }
.mcp-row-meta { display: flex; gap: 14px; flex-wrap: wrap; color: var(--regular-text-color); font-size: 12px; margin-top: 4px; }
.mcp-row-policy { display: flex; gap: 16px; margin-top: 8px; }
.mcp-row-ops { display: flex; gap: 8px; flex-wrap: wrap; }
.mcp-plain { display: flex; align-items: center; gap: 12px; }
.mcp-plain code { font-size: 13px; font-weight: 600; word-break: break-all; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.mcp-plain-meta { margin-top: 12px; color: var(--regular-text-color); font-size: 13px; }
.mcp-config, .mcp-guide {
  white-space: pre-wrap; word-break: break-all; font-size: 12.5px; line-height: 1.7;
  background: var(--el-fill-color-light, #f5f7fa); border-radius: var(--cm-radius-md); padding: 12px; margin: 12px 0 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.mcp-guide { font-family: inherit; font-size: 14px; line-height: 1.8; }
.mcp-guide-endpoint { font-size: 14px; }
</style>
