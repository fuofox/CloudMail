<template>
  <div class="settings-page settings-container">
    <div class="sys-layout">
      <div class="sys-topbar">
        <el-input v-model="settingSearch" class="sys-search" clearable
                  :placeholder="$t('searchSettings')" @input="onSettingSearch">
          <template #prefix><Icon icon="lucide:search" width="16" height="16"/></template>
        </el-input>
      </div>
      <div class="sys-wrap">
        <nav class="sys-subnav">
          <template v-for="section in navSections" :key="section.key">
            <div class="sys-nav-heading">{{ $t(section.labelKey) }}</div>
            <div v-for="item in section.items" :key="item.key" class="sys-nav-item"
                 :class="{on: activeGroup === item.key}" @click="activeGroup = item.key">
              <Icon :icon="item.icon" width="18" height="18"/>
              <span>{{ $t(item.labelKey) }}</span>
            </div>
          </template>
        </nav>
        <el-scrollbar class="scroll">
          <div class="scroll-body">
            <div class="card-grid">
              <!-- 账号与安全：账户密码 -->
              <div v-show="activeGroup === 'profile'" class="settings-card cm-profile-card">
                <div class="ps-panel">
                  <div class="container">
                    <div class="title">{{$t('profile')}}</div>
                    <div class="item setting-row setting-item cm-avatar-row">
                      <div>{{$t('avatar')}}</div>
                      <div class="cm-avatar-edit">
                        <span class="cm-avatar-preview"><img v-if="userStore.user.avatarUrl" :src="userStore.user.avatarUrl" alt=""/><template v-else>{{ avatarInitial }}</template></span>
                        <span class="cm-avatar-actions">
                          <span class="cm-avatar-buttons">
                            <el-button :loading="avatarLoading" @click="avatarInput?.click()">{{$t('avatarUpload')}}</el-button>
                            <el-button v-if="userStore.user.avatarUrl" :loading="avatarLoading" @click="removeAvatar">{{$t('avatarRemove')}}</el-button>
                          </span>
                          <span class="cm-avatar-hint">{{$t('avatarHint')}}</span>
                        </span>
                        <input ref="avatarInput" type="file" accept="image/png,image/jpeg,image/webp" hidden @change="onAvatarChange"/>
                      </div>
                    </div>
                    <div class="item setting-row setting-item">
                      <div>{{$t('username')}}</div>
                      <div>
                        <span v-if="setNameShow" class="edit-name-input">
                          <el-input v-model="accountName"></el-input>
                          <span class="edit-name" @click="setName">{{$t('save')}}</span>
                        </span>
                        <span v-else class="user-name">
                          <span>{{ userStore.user.name }}</span>
                          <span class="edit-name" @click="showSetName">{{$t('change')}}</span>
                        </span>
                      </div>
                    </div>
                    <div class="item setting-row setting-item">
                      <div>{{$t('emailAccount')}}</div>
                      <div>{{ displayEmail }}</div>
                    </div>
                    <div class="item setting-row setting-item">
                      <div>{{$t('password')}}</div>
                      <div>
                        <el-button type="primary" @click="pwdShow = true">{{$t('changePwdBtn')}}</el-button>
                      </div>
                    </div>
                    <div class="item setting-row setting-item">
                      <div>{{$t('tabThirdPartyBind')}}</div>
                      <div class="cm-google-bind-row">
                        <template v-if="userStore.user.googleBind?.bound">
                          <span class="cm-google-bound"><Icon icon="devicon:google" width="16" height="16"/><span>{{$t('googleBound')}} · {{ userStore.user.googleBind.email }}</span></span>
                          <el-button @click="unbindGoogle">{{$t('unbindGoogle')}}</el-button>
                        </template>
                        <el-button v-else type="primary" @click="bindGoogle">{{$t('bindGoogle')}}</el-button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <!-- 账号与安全：我的邮箱（后缀自助注册配额） -->
              <div v-show="activeGroup === 'myEmails'" class="settings-card">
                <div class="ps-panel"><MyEmailsCard/></div>
              </div>
              <!-- 账号与安全：存储容量 -->
              <div v-show="activeGroup === 'storage'" class="settings-card">
                <div class="ps-panel">
                  <div class="preference-item cm-storage-card setting-item">
                    <div class="title">{{$t('storageTitle')}}</div>
                    <div class="cm-storage-used">{{ storage ? $t('storageUsed', {used: formatBytes(storage.totalBytes)}) : '—' }}</div>
                    <div class="cm-storage-bar"><div class="cm-storage-fill" :style="{width: storage && storage.totalBytes ? Math.round(storage.bodyBytes / storage.totalBytes * 100) + '%' : '0%'}"></div></div>
                    <div class="cm-storage-detail" v-if="storage">
                      {{ $t('storageDetail', {total: storage.emailTotal, receive: storage.receiveTotal, send: storage.sendTotal, body: formatBytes(storage.bodyBytes), attCount: storage.attTotal, att: formatBytes(storage.attBytes)}) }}
                    </div>
                    <div class="cm-storage-note">{{$t('storageNote')}}</div>
                  </div>
                </div>
              </div>
              <!-- 通知：推送渠道（TG/Web Push/Bark/ntfy/企业微信/飞书/钉钉，左侧渠道可选） -->
              <div v-show="activeGroup === 'channels'" class="settings-card">
                <div class="ps-panel"><NotifyCard :initial-channel="notifyChannel"/></div>
              </div>
              <!-- AI 与客户端：AI 与 MCP -->
              <div v-show="activeGroup === 'mcp'" class="settings-card">
                <div class="ps-panel"><McpCard/></div>
              </div>
              <!-- AI 与客户端：客户端登录 -->
              <div v-show="activeGroup === 'client'" class="settings-card">
                <div class="ps-panel"><ImapCard/></div>
              </div>
              <!-- 外观与偏好：语言 -->
              <div v-show="activeGroup === 'language'" class="settings-card">
                <div class="ps-panel">
                  <div class="language">
                    <div class="title">{{$t('language')}}</div>
                    <div class="language-row setting-row setting-item">
                      <div>{{$t('preferredLanguage')}}</div>
                      <el-select
                          :model-value="langSelect"
                          class="language-select"
                          placeholder="Select"
                          @change="changeLang"
                      >
                        <el-option label="中文" value="zh" @pointerdown.prevent.stop="changeLang('zh')"/>
                        <el-option label="English" value="en" @pointerdown.prevent.stop="changeLang('en')"/>
                      </el-select>
                    </div>
                  </div>
                </div>
              </div>
              <!-- 外观与偏好：主题样式 -->
              <div v-show="activeGroup === 'theme'" class="settings-card">
                <div class="ps-panel">
                  <div class="preference-item setting-item">
                    <div class="title" id="theme-label">{{$t('themeStyle')}}</div>
                    <ThemeSelector/>
                  </div>
                </div>
              </div>
              <!-- 外观与偏好：系统公告 -->
              <div v-show="activeGroup === 'notice'" class="settings-card">
                <div class="ps-panel">
                  <div class="preference-item">
                    <div class="title">{{$t('noticeTitle')}}</div>
                    <div class="language-row setting-row setting-item">
                      <div>{{$t('noticeInfo')}}</div>
                      <div>
                        <el-button @click="uiStore.showNotice()">{{$t('viewNotice')}}</el-button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </el-scrollbar>
      </div>
    </div>
    <el-dialog v-model="pwdShow" :title="$t('changePassword')" width="340">
      <div class="update-pwd">
        <el-input type="password" :placeholder="$t('oldPassword')" v-model="form.oldPassword" autocomplete="current-password" @keyup.enter="submitPwd"/>
        <el-input type="password" :placeholder="$t('newPassword')" v-model="form.password" autocomplete="new-password" @keyup.enter="submitPwd"/>
        <el-input type="password" :placeholder="$t('confirmPassword')" v-model="form.newPwd" autocomplete="off" @keyup.enter="submitPwd"/>
        <el-button type="primary" :loading="setPwdLoading" @click="submitPwd">{{$t('save')}}</el-button>
      </div>
    </el-dialog>
  </div>
</template>
<script setup>
import {computed, nextTick, reactive, ref, defineOptions, onMounted, watch} from 'vue'
import {useRoute} from 'vue-router'
import {resetPassword} from "@/request/my.js";
import {useUserStore} from "@/store/user.js";
import {accountSetName} from "@/request/account.js";
import {useAccountStore} from "@/store/account.js";
import {useI18n} from "vue-i18n";
import {useSettingStore} from "@/store/setting.js";
import {useUiStore} from "@/store/ui.js";
import ThemeSelector from "@/components/theme-selector/index.vue";
import {emailStorage} from "@/request/email.js";
import {formatBytes} from "@/utils/file-utils.js";
import {hasPerm} from "@/perm/perm.js";
import {Icon} from "@iconify/vue";
import ImapCard from "@/views/setting/imap-card.vue";
import NotifyCard from "@/views/setting/notify-card.vue";
import McpCard from "@/views/setting/mcp-card.vue";
import MyEmailsCard from "@/views/setting/my-emails-card.vue";
import {uploadAvatar, deleteAvatar} from "@/request/my.js";
import {oauthGoogleUnbind} from "@/request/ouath.js";

const { t } = useI18n()
const accountStore = useAccountStore()
const settingStore = useSettingStore()
const uiStore = useUiStore()
const userStore = useUserStore();
const setPwdLoading = ref(false)
const setNameShow = ref(false)
const accountName = ref(null)
const langSelect = ref(settingStore.lang)
const storage = ref(null)
const avatarInput = ref(null)
const avatarLoading = ref(false)
const avatarInitial = computed(() => (userStore.user.name || userStore.user.email || 'U').trim().charAt(0).toUpperCase())
// 账户密码「邮箱」行显示默认邮箱（loginUserInfo.defaultAccount），无默认回落主邮箱；
// 设默认后 userStore 即时更新（用户列表乐观更新 + refreshUserInfo），此处随之同步
const displayEmail = computed(() => userStore.user.defaultAccount?.email || userStore.user.email || '')

async function onAvatarChange(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  if (!['image/png','image/jpeg','image/webp'].includes(file.type)) return ElMessage.error(t('avatarBadType'))
  if (file.size > 512 * 1024) return ElMessage.error(t('avatarTooLarge'))
  const bmp = await createImageBitmap(file).catch(() => null)
  if (!bmp) return ElMessage.error(t('avatarBadType'))
  if (bmp.width < 256 || bmp.height < 256) return ElMessage.error(t('avatarTooSmall'))
  let upload = file
  if (bmp.width > 512 || bmp.height > 512 || bmp.width !== bmp.height) {
    // 居中裁剪为正方形并缩放至 256×256
    const side = Math.min(bmp.width, bmp.height)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    canvas.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 256, 256)
    upload = await new Promise(r => canvas.toBlob(r, 'image/png'))
  }
  avatarLoading.value = true
  try {
    const data = await uploadAvatar(upload)
    userStore.user.avatarUrl = data.avatarUrl
    ElMessage.success(t('avatarSaved'))
  } finally { avatarLoading.value = false }
}

async function removeAvatar() {
  avatarLoading.value = true
  try {
    await deleteAvatar()
    userStore.user.avatarUrl = ''
    ElMessage.success(t('avatarRemoved'))
  } finally { avatarLoading.value = false }
}

// 个人设置左侧二级导航（效仿邮箱设置：分组标题 + 子项，右侧只显示选中项）
const allNavSections = [
  {key: 'account', labelKey: 'grpAccount', items: [
    {key: 'profile', labelKey: 'profile', icon: 'lucide:user-round'},
    {key: 'myEmails', labelKey: 'myEmails', icon: 'lucide:at-sign'},
    {key: 'storage', labelKey: 'storageTitle', icon: 'lucide:hard-drive'},
  ]},
  {key: 'notify', labelKey: 'grpNotify', items: [
    {key: 'channels', labelKey: 'notifyChannels', icon: 'lucide:bell-ring'},
  ]},
  {key: 'ai', labelKey: 'grpAiClient', items: [
    {key: 'mcp', labelKey: 'aiMcpTitle', icon: 'lucide:bot'},
    {key: 'client', labelKey: 'thirdPartyClient', icon: 'lucide:monitor-smartphone'},
  ]},
  {key: 'appearance', labelKey: 'grpAppearance', items: [
    {key: 'language', labelKey: 'language', icon: 'lucide:languages'},
    {key: 'theme', labelKey: 'themeStyle', icon: 'lucide:palette'},
    {key: 'notice', labelKey: 'noticeTitle', icon: 'lucide:megaphone'},
  ]},
]
const navSections = computed(() => allNavSections
    .map(s => ({...s, items: s.items.filter(i => !i.perm || hasPerm(i.perm))}))
    .filter(s => s.items.length))
const navKeys = computed(() => navSections.value.flatMap(s => s.items.map(i => i.key)))
const route = useRoute()
// 推送渠道选中态：?group=channels&channel=tg；旧 TG 深链 ?group=tg 重定向到推送渠道 TG 选中
const notifyChannel = ref('overview')
function applyRouteGroup(group, channel) {
  if (group === 'tg') {
    activeGroup.value = 'channels'
    notifyChannel.value = 'tg'
    return
  }
  if (group && navKeys.value.includes(group)) activeGroup.value = group
  if (channel) notifyChannel.value = channel
}
const activeGroup = ref('profile')
applyRouteGroup(route.query.group, route.query.channel)
// Google 绑定回调落库后回本页：提示并刷新绑定状态
if (sessionStorage.getItem('oauthBindDone')) {
  sessionStorage.removeItem('oauthBindDone')
  userStore.refreshUserInfo()
  ElMessage.success(t('googleBindDone'))
}
watch(() => [route.query.group, route.query.channel], ([group, channel]) => applyRouteGroup(group, channel))
const settingSearch = ref('')
// 搜索索引：关键词 -> 子项（命中后切项并高亮对应行，与邮箱设置一致）
const settingSearchIndex = [
  {group: 'profile', keys: ['profile','username','emailAccount','password','changePassword']},
  {group: 'myEmails', keys: ['myEmails','myEmailsDesc']},
  {group: 'storage', keys: ['storageTitle','storageUsed']},
  {group: 'channels', channel: 'tg', keys: ['tgBot','tgUserBind']},
  {group: 'channels', keys: ['notifyChannels','webPushTitle','notifyChannelsDesc','notifyOverview']},
  {group: 'mcp', keys: ['aiMcpTitle','aiMcpDesc']},
  {group: 'client', keys: ['thirdPartyClient','thirdPartyClientDesc']},
  {group: 'language', keys: ['language','preferredLanguage']},
  {group: 'theme', keys: ['themeStyle','grpAppearance']},
  {group: 'notice', keys: ['noticeTitle','noticeInfo','viewNotice']},
]
let searchHighlightTimer = null
function onSettingSearch(value) {
  const q = (value || '').trim().toLowerCase()
  if (!q) return
  const extra = {tg: ['channels', 'tg'], telegram: ['channels', 'tg'], '机器人': ['channels', 'tg'], bark: ['channels', 'bark'], ntfy: ['channels', 'ntfy'], webpush: ['channels', 'webpush'], 'web push': ['channels', 'webpush'], '推送': ['channels', 'overview'], '通知': ['channels', 'overview'], '企业微信': ['channels', 'wecom'], '飞书': ['channels', 'feishu'], '钉钉': ['channels', 'dingtalk'], mcp: 'mcp', ai: 'mcp', imap: 'client', smtp: 'client', '应用密码': 'client', '客户端': 'client', '客户端登录': 'client', '账户密码': 'profile', '主题': 'theme', theme: 'theme', '语言': 'language', language: 'language', '密码': 'profile', password: 'profile', '用户名': 'profile', '存储': 'storage', storage: 'storage', '公告': 'notice', notice: 'notice', '我的邮箱': 'myEmails', '后缀': 'myEmails', '邮箱': 'profile', email: 'profile', '头像': 'profile', avatar: 'profile', google: 'profile', '绑定': 'profile', oauth: 'profile'}
  let group = extra[q]
  let channel = null
  if (Array.isArray(group)) { channel = group[1]; group = group[0] }
  if (!group) {
    for (const entry of settingSearchIndex) {
      if (entry.keys.some(k => t(k).toLowerCase().includes(q) || k.toLowerCase().includes(q))) { group = entry.group; channel = entry.channel || null; break }
    }
  }
  if (!group || !navKeys.value.includes(group)) return
  activeGroup.value = group
  if (channel) notifyChannel.value = channel
  nextTick(() => {
    const rows = document.querySelectorAll('.settings-page .sys-wrap .setting-item, .settings-page .sys-wrap .preference-item')
    for (const row of rows) {
      if (row.offsetParent !== null && row.textContent.toLowerCase().includes(q)) {
        row.scrollIntoView({block: 'center', behavior: 'smooth'})
        row.classList.add('setting-highlight')
        clearTimeout(searchHighlightTimer)
        searchHighlightTimer = setTimeout(() => row.classList.remove('setting-highlight'), 1800)
        break
      }
    }
  })
}
onMounted(() => {
  emailStorage().then(data => storage.value = data).catch(() => {})
  if (sessionStorage.getItem('oauthBindDone')) {
    sessionStorage.removeItem('oauthBindDone')
    userStore.refreshUserInfo()
    ElMessage.success(t('googleBindDone'))
  }
})

function randomB64Url(bytes) {
  const buf = new Uint8Array(bytes)
  crypto.getRandomValues(buf)
  return btoa(String.fromCharCode(...buf)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}

// 登录态发起 Google 绑定：回调 /login 带 oauthIntent=bind，凭现有 token 绑定当前用户
async function bindGoogle() {
  const clientId = settingStore.settings.googleClientId
  if (settingStore.settings.googleSwitch !== 0 || !clientId) return ElMessage.error(t('googleNotEnabled'))
  const redirectUri = encodeURIComponent(window.location.origin + '/login')
  const state = randomB64Url(24)
  const nonce = randomB64Url(24)
  const codeVerifier = randomB64Url(48)
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier))
  const codeChallenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
  sessionStorage.setItem('oauthIntent', 'bind')
  sessionStorage.setItem('oauthProvider', 'google')
  sessionStorage.setItem('oauthState', state)
  sessionStorage.setItem('oauthNonce', nonce)
  sessionStorage.setItem('oauthCodeVerifier', codeVerifier)
  window.location.href = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${redirectUri}&response_type=code&scope=openid+profile+email&state=${state}&nonce=${nonce}&code_challenge=${codeChallenge}&code_challenge_method=S256&prompt=select_account`
}

function unbindGoogle() {
  ElMessageBox.confirm(t('unbindGoogleConfirm'), {type: 'warning'}).then(async () => {
    await oauthGoogleUnbind()
    userStore.refreshUserInfo()
  }).catch(() => {})
}

defineOptions({
  name: 'setting'
})

function showSetName() {
  accountName.value = userStore.user.name
  setNameShow.value = true
}

function setName() {

  if (!accountName.value) {
    ElMessage({
      message: t('emptyUserNameMsg'),
      type: 'error',
      plain: true,
    })
    return;
  }

  setNameShow.value = false
  let name = accountName.value

  if (name === userStore.user.name) {
    return
  }

  userStore.user.name = accountName.value

  accountSetName(userStore.user.account.accountId,name).then(() => {
    ElMessage({
      message: t('saveSuccessMsg'),
      type: 'success',
      plain: true,
    })

    accountStore.changeUserAccountName = name

  }).catch(() => {
    userStore.user.name = name
  })
}

function changeLang(lang) {
  let setting = {}
  try {
    setting = JSON.parse(localStorage.getItem('setting') || '{}')
  } catch (e) {
    setting = {}
  }
  localStorage.setItem('setting', JSON.stringify({...setting, lang}))
  window.location.reload()
}

const pwdShow = ref(false)
const form = reactive({
  oldPassword: '',
  password: '',
  newPwd: '',
})

function submitPwd() {

  if (setPwdLoading.value) return

  if (!form.oldPassword) {
    ElMessage({
      message: t('oldPassword'),
      type: 'error',
      plain: true,
    })
    return
  }

  if (!form.password) {
    ElMessage({
      message: t('emptyPwdMsg'),
      type: 'error',
      plain: true,
    })
    return
  }

  if (form.password.length < 6) {
    ElMessage({
      message: t('pwdLengthMsg'),
      type: 'error',
      plain: true,
    })
    return
  }

  if (form.password !== form.newPwd) {
    ElMessage({
      message: t('confirmPwdFailMsg'),
      type: 'error',
      plain: true,
    })
    return
  }

  setPwdLoading.value = true
  resetPassword(form.password, form.oldPassword).then(() => {
    ElMessage({
      message: t('saveSuccessMsg'),
      type: 'success',
      plain: true,
    })
    pwdShow.value = false
    setPwdLoading.value = false
    form.password = ''
    form.newPwd = ''
    form.oldPassword = ''
  }).catch(() => {
    setPwdLoading.value = false
  })

}

</script>
<style scoped lang="scss">
.settings-page {
  height: 100%;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  background: var(--settings-page-background);
}

/* 与邮箱设置一致的二级导航布局（同 class、同数值） */
.sys-layout { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.sys-topbar { display: flex; justify-content: flex-end; padding: 14px 20px 0; }
.sys-search { width: 320px; max-width: 100%; }
.sys-wrap { flex: 1; display: flex; min-height: 0; }
.sys-subnav {
  width: 196px; flex: 0 0 auto; padding: 18px 12px;
  border-right: 1px solid var(--el-border-color);
  display: flex; flex-direction: column; gap: 2px; overflow-y: auto;
}
.sys-nav-heading {
  padding: 14px 12px 6px; font-size: 12px; font-weight: 600;
  letter-spacing: .04em; color: var(--el-text-color-secondary); white-space: nowrap;
  &:first-child { padding-top: 2px; }
}
.sys-nav-item {
  display: flex; align-items: center; gap: 10px;
  padding: 10px 12px; border-radius: var(--cm-radius-md); cursor: pointer;
  color: var(--el-text-color-regular); transition: background .15s, color .15s;
  white-space: nowrap;
}
.sys-nav-item:hover { background: var(--el-fill-color-light); }
.sys-nav-item.on { background: var(--el-color-primary); color: #fff; font-weight: 600; }
.sys-wrap .scroll { flex: 1; min-width: 0; }
.scroll-body { min-height: 100%; display: flex; flex-direction: column; }
.card-grid {
  display: flex; flex-direction: column; align-items: center; flex: 0 0 auto;
  width: 100%; box-sizing: border-box;
  padding: 20px; gap: 20px;
  @media (max-width: 1023px) { gap: 15px; padding: 15px; }
}
.settings-card {
  /* overflow:hidden 使 flex 自动最小尺寸为 0，不禁止收缩时高卡片会被压成空白条 */
  flex: 0 0 auto;
  background-color: var(--el-bg-color);
  border-radius: var(--cm-radius-md);
  border: 1px solid var(--el-border-color);
  transition: all 300ms;
  overflow: hidden;
  max-width: 900px;
  width: 100%;
}
.ps-panel { padding: 24px; @media (max-width: 767px) { padding: 18px; } }
.setting-item.setting-highlight, .preference-item.setting-highlight {
  background: var(--el-color-warning-light-9, #fdf6ec);
  outline: 1px solid var(--el-color-warning-light-5, #f3d19e);
  border-radius: var(--cm-radius-md); transition: background .3s;
}
@media (max-width: 820px) {
  .sys-wrap { flex-direction: column; }
  .sys-subnav {
    width: 100%; flex-direction: row; align-items: center; overflow-x: auto; overflow-y: hidden;
    padding: 10px 12px; border-right: 0; border-bottom: 1px solid var(--el-border-color);
  }
  .sys-nav-heading { padding: 0 4px 0 10px; &:first-child { padding-left: 0; } }
  .sys-search { width: 100%; }
}

.update-pwd {
  display: flex;
  flex-direction: column;
  gap: 15px;
}

.title {
  font-size: 18px;
  font-weight: bold;
}

.container {
  font-size: 14px;
  display: grid;
  gap: 20px;

  .item {
    position: relative;
    .user-name {
      display: grid;
      grid-template-columns: minmax(0, auto) max-content;
      justify-content: start;
      align-items: center;
      span:first-child {
        min-width: 0;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }
    }

    .edit-name-input {
      position: absolute;
      bottom: -6px;
      .el-input {
        width: min(200px,calc(100vw - 222px));
      }
    }

    .edit-name {
      color: #4dabff;
      padding-left: 10px;
      white-space: nowrap;
      cursor: pointer;
    }
  }
}

.preference-item,
.language {
  display: flex;
  flex-direction: column;
  gap: 20px;
  align-items: flex-start;
}

.setting-row {
  width: 100%;
  display: grid;
  grid-template-columns: 120px 220px;
  align-items: center;
  column-gap: 110px;
  font-size: 14px;

  > div:first-child {
    font-weight: bold;
    min-width: 0;
    text-align: left;
  }

  > div:last-child {
    min-width: 0;
    overflow: hidden;
    text-align: left;
  }

  @media (max-width: 767px) {
    grid-template-columns: 120px minmax(0, 1fr);
    column-gap: 24px;
  }
}

/* 头像行内容列放宽：默认 220px 扣除头像 56px 与间距后只剩 150px，
   两按钮（约 184px）必然换行上下错位；放宽至剩余宽度后左右并排 */
.setting-row.cm-avatar-row {
  grid-template-columns: 120px minmax(0, 1fr);

  @media (max-width: 767px) {
    grid-template-columns: 72px minmax(0, 1fr);
    column-gap: 16px;
  }
}

/* 账户密码卡片：内容列占满剩余宽度并收紧标签间距，
   避免固定 220px 内容列在宽卡片右侧留下大片空白 */
.cm-profile-card .setting-row {
  grid-template-columns: 120px minmax(0, 1fr);
  column-gap: 48px;

  @media (max-width: 767px) {
    grid-template-columns: 88px minmax(0, 1fr);
    column-gap: 20px;
  }
}

.cm-profile-card .setting-row.cm-avatar-row {
  @media (max-width: 767px) {
    grid-template-columns: 72px minmax(0, 1fr);
    column-gap: 16px;
  }
}

/* 第三方绑定保持一排：图标、状态与掩码邮箱、解绑按钮横向排列；
   窄屏空间不足时才允许换行，避免溢出 */
.cm-google-bind-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  min-width: 0;
}

.cm-google-bind-row .cm-google-bound {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  white-space: nowrap;
}

.cm-google-bind-row .el-button {
  flex: 0 0 auto;
  margin-left: 0;
  white-space: nowrap;
}

.language-select {
  width: 110px;
  max-width: 100%;
}

.cm-storage-used { font-size: 20px; font-weight: 600; margin: 6px 0; }
.cm-storage-bar { height: 8px; border-radius: var(--cm-radius-pill); background: var(--el-fill-color, #eee); overflow: hidden; margin: 8px 0; width: 100%; }
.cm-storage-fill { height: 100%; border-radius: var(--cm-radius-pill); background: var(--el-color-primary, #409eff); transition: width .4s; }
.cm-storage-detail, .cm-storage-note { color: var(--regular-text-color); font-size: 13px; line-height: 1.6; }
</style>
