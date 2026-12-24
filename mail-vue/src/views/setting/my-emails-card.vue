<template>
  <div class="my-emails">
    <div class="title">{{ $t('myEmails') }}</div>
    <div class="desc">{{ $t('myEmailsDesc', {limit: quota?.limit ?? '∞'}) }}</div>
    <div class="add-row">
      <el-input v-model="prefix" :placeholder="$t('emailAccount')" @keyup.enter="submit">
        <template #append>
          <el-select v-model="suffix" class="suffix-select">
            <el-option v-for="d in domains" :key="d.domain" :value="'@' + d.domain"
                       :label="'@' + d.domain + ' (' + d.used + '/' + (d.limit ?? '∞') + ')'"
                       :disabled="d.limit != null && d.used >= d.limit"/>
          </el-select>
        </template>
      </el-input>
      <el-button type="primary" :loading="loading" @click="submit">{{ $t('add') }}</el-button>
    </div>
    <div v-if="verifyShow" ref="turnstileContainer" class="turnstile"
         :data-sitekey="settingStore.settings.siteKey"
         data-callback="onMyEmailTurnstile" data-error-callback="onMyEmailTurnstileError"></div>
    <div class="quota-line">{{ quotaText }}</div>
    <div v-for="acc in accounts" :key="acc.accountId" class="acc-row">
      <span class="acc-email">{{ acc.email }}</span>
      <el-tag v-if="acc.isDefault" type="success" size="small" disable-transitions>{{ $t('defaultAccountBadge') }}</el-tag>
      <span class="spacer"></span>
      <el-button v-if="!acc.isDefault" size="small" @click="setDefault(acc)">{{ $t('setDefaultAccount') }}</el-button>
      <el-button v-if="!acc.isDefault" size="small" type="danger" plain @click="remove(acc)">{{ $t('delete') }}</el-button>
    </div>
    <div class="desc">{{ $t('myEmailsDeleteNote') }}</div>
  </div>
</template>
<script setup>
import {computed, nextTick, onMounted, ref} from 'vue'
import {useI18n} from 'vue-i18n'
import {accountAdd, accountDelete, accountList, accountQuota, accountSetDefault} from '@/request/account.js'
import {useSettingStore} from '@/store/setting.js'
import {useUserStore} from '@/store/user.js'
import {sortDomains} from '@/utils/domain-sort.js'
import {isEmail} from '@/utils/verify-utils.js'

const {t} = useI18n()
const settingStore = useSettingStore()
const userStore = useUserStore()
const accounts = ref([])
const quota = ref(null)
const prefix = ref('')
const suffix = ref('')
const loading = ref(false)
const verifyShow = ref(false)
const turnstileContainer = ref(null)
let verifyToken = ''
let turnstileId = null
window.onMyEmailTurnstile = (token) => { verifyToken = token }
window.onMyEmailTurnstileError = () => {}

const domains = computed(() => {
  const list = quota.value?.domains?.length ? quota.value.domains
    : sortDomains(settingStore.domainList).map(d => ({domain: d.replace(/^@/, ''), used: 0, limit: null}))
  return [...list].sort((a, b) => a.domain.length - b.domain.length || a.domain.localeCompare(b.domain))
})
const quotaText = computed(() => domains.value.map(d => `@${d.domain} ${d.used}/${d.limit ?? '∞'}`).join(' · '))

async function refresh() {
  const [list, q] = await Promise.all([
    accountList(0, 30, 9999999999).catch(() => []),
    accountQuota().catch(() => null),
  ])
  accounts.value = Array.isArray(list) ? list : []
  quota.value = q
  if (!suffix.value && domains.value.length) suffix.value = '@' + domains.value[0].domain
}
onMounted(refresh)

function needVerify() {
  const s = settingStore.settings
  return !verifyToken && (s.addEmailVerify === 0 || (s.addEmailVerify === 2 && s.addVerifyOpen))
}
function showVerify() {
  verifyShow.value = true
  nextTick(() => {
    if (window.turnstile && turnstileContainer.value && !turnstileId) {
      try { turnstileId = window.turnstile.render(turnstileContainer.value) } catch {}
    }
  })
}
function submit() {
  if (loading.value) return
  if (!prefix.value) return ElMessage.error(t('emptyEmailMsg'))
  if (prefix.value.length < settingStore.settings.minEmailPrefix)
    return ElMessage.error(t('minEmailPrefix', {msg: settingStore.settings.minEmailPrefix}))
  if (!isEmail(prefix.value + suffix.value)) return ElMessage.error(t('notEmailMsg'))
  if (needVerify()) {
    if (!verifyShow.value) showVerify(); else ElMessage.error(t('botVerifyMsg'))
    return
  }
  loading.value = true
  accountAdd(prefix.value + suffix.value, verifyToken).then(account => {
    prefix.value = ''; verifyToken = ''; verifyShow.value = false
    settingStore.settings.addVerifyOpen = account.addVerifyOpen
    ElMessage.success(t('addSuccessMsg'))
    refresh(); userStore.refreshUserInfo(); userStore.refreshList++
  }).catch(() => { verifyToken = ''; showVerify() }).finally(() => loading.value = false)
}
function setDefault(acc) {
  accountSetDefault(acc.accountId).then(() => {
    accounts.value.forEach(a => a.isDefault = a.accountId === acc.accountId ? 1 : 0)
    userStore.user.email = acc.email
    userStore.user.defaultAccount = {...(userStore.user.defaultAccount || {}), accountId: acc.accountId, email: acc.email}
    userStore.refreshUserInfo(); userStore.refreshList++
    ElMessage.success(t('defaultAccountSetMsg'))
  })
}
function remove(acc) {
  ElMessageBox.confirm(t('myEmailsDeleteConfirm', {msg: acc.email}), {type: 'warning'}).then(() => {
    accountDelete(acc.accountId).then(() => {
      ElMessage.success(t('delSuccessMsg')); refresh(); userStore.refreshUserInfo(); userStore.refreshList++
    })
  }).catch(() => {})
}
</script>
<style scoped>
.my-emails { display: flex; flex-direction: column; gap: 14px; }
.title { font-size: 18px; font-weight: bold; }
.desc, .quota-line { color: var(--regular-text-color); font-size: 13px; line-height: 1.6; }
.add-row { display: flex; gap: 10px; }
.suffix-select { width: 190px; }
.acc-row { display: flex; align-items: center; gap: 8px; padding: 10px 0; border-bottom: 1px solid var(--el-border-color-lighter); }
.acc-email { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.spacer { flex: 1; }
@media (max-width: 767px) { .suffix-select { width: 150px; } }
</style>
