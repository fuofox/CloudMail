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
              <!-- 账号与安全：账户与密码 -->
              <div v-show="activeGroup === 'profile'" class="settings-card">
                <div class="ps-panel">
                  <div class="container">
                    <div class="title">{{$t('profile')}}</div>
                    <div class="item setting-row setting-item">
                      <div>{{$t('avatar')}}</div>
                      <div class="cm-avatar-edit">
                        <span class="cm-avatar-preview"><img v-if="userStore.user.avatarUrl" :src="userStore.user.avatarUrl" alt=""/><template v-else>{{ avatarInitial }}</template></span>
                        <span class="cm-avatar-actions">
                          <el-button :loading="avatarLoading" @click="avatarInput?.click()">{{$t('avatarUpload')}}</el-button>
                          <el-button v-if="userStore.user.avatarUrl" :loading="avatarLoading" @click="removeAvatar">{{$t('avatarRemove')}}</el-button>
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
                      <div>{{ userStore.user.email }}</div>
                    </div>
                    <div class="item setting-row setting-item">
                      <div>{{$t('password')}}</div>
                      <div>
                        <el-button type="primary" @click="pwdShow = true">{{$t('changePwdBtn')}}</el-button>
                      </div>
                    </div>
                  </div>
                </div>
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
              <!-- 通知：Telegram 机器人 -->
              <div v-show="activeGroup === 'tg'" class="settings-card">
                <div class="ps-panel"><TgCard/></div>
              </div>
              <!-- AI 与客户端：AI 与 MCP -->
              <div v-show="activeGroup === 'mcp'" class="settings-card">
                <div class="ps-panel"><McpCard/></div>
              </div>
              <!-- AI 与客户端：第三方客户端 -->
              <div v-show="activeGroup === 'client'" class="settings-card">
                <div class="ps-panel"><ImapCard/></div>
              </div>
              <!-- 临时邮箱 -->
              <div v-show="activeGroup === 'temp'" class="settings-card">
                <div class="ps-panel"><TempMailCard/></div>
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
              <!-- 账号与安全：删除账户 -->
              <div v-if="activeGroup === 'danger'" class="settings-card" v-perm="'my:delete'">
                <div class="ps-panel">
                  <div class="del-email setting-item">
                    <div class="title">{{$t('deleteUser')}}</div>
                    <div style="color: var(--regular-text-color);">
                      {{$t('delAccountMsg')}}
                    </div>
                    <div>
                      <el-button type="primary" @click="deleteConfirm">{{$t('deleteUserBtn')}}</el-button>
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
import {resetPassword, userDelete} from "@/request/my.js";
import {useUserStore} from "@/store/user.js";
import router from "@/router/index.js";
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
import TgCard from "@/views/setting/tg-card.vue";
import McpCard from "@/views/setting/mcp-card.vue";
import TempMailCard from "@/views/setting/temp-mail-card.vue";
import {uploadAvatar, deleteAvatar} from "@/request/my.js";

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
    {key: 'storage', labelKey: 'storageTitle', icon: 'lucide:hard-drive'},
    {key: 'danger', labelKey: 'deleteUser', icon: 'lucide:trash-2', perm: 'my:delete'},
  ]},
  {key: 'notify', labelKey: 'grpNotify', items: [
    {key: 'tg', labelKey: 'tgBot', icon: 'lucide:bell'},
  ]},
  {key: 'ai', labelKey: 'grpAiClient', items: [
    {key: 'mcp', labelKey: 'aiMcpTitle', icon: 'lucide:bot'},
    {key: 'client', labelKey: 'thirdPartyClient', icon: 'lucide:monitor-smartphone'},
  ]},
  {key: 'temp', labelKey: 'tempMailTitle', items: [
    {key: 'temp', labelKey: 'tempMailManage', icon: 'lucide:hourglass'},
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
const activeGroup = ref(navKeys.value.includes(route.query.group) ? route.query.group : 'profile')
watch(() => route.query.group, group => {
  if (group && navKeys.value.includes(group)) activeGroup.value = group
})
const settingSearch = ref('')
// 搜索索引：关键词 -> 子项（命中后切项并高亮对应行，与邮箱设置一致）
const settingSearchIndex = [
  {group: 'profile', keys: ['profile','username','emailAccount','password','changePassword']},
  {group: 'storage', keys: ['storageTitle','storageUsed']},
  {group: 'danger', keys: ['deleteUser','delAccountMsg']},
  {group: 'tg', keys: ['tgBot','tgUserBind']},
  {group: 'mcp', keys: ['aiMcpTitle','aiMcpDesc']},
  {group: 'client', keys: ['thirdPartyClient','thirdPartyClientDesc']},
  {group: 'temp', keys: ['tempMailTitle','tempMailDesc']},
  {group: 'language', keys: ['language','preferredLanguage']},
  {group: 'theme', keys: ['themeStyle','grpAppearance']},
  {group: 'notice', keys: ['noticeTitle','noticeInfo','viewNotice']},
]
let searchHighlightTimer = null
function onSettingSearch(value) {
  const q = (value || '').trim().toLowerCase()
  if (!q) return
  const extra = {tg: 'tg', telegram: 'tg', '机器人': 'tg', mcp: 'mcp', ai: 'mcp', imap: 'client', smtp: 'client', '应用密码': 'client', '客户端': 'client', '临时': 'temp', '主题': 'theme', theme: 'theme', '语言': 'language', language: 'language', '密码': 'profile', password: 'profile', '用户名': 'profile', '存储': 'storage', storage: 'storage', '公告': 'notice', notice: 'notice', '删除': 'danger', delete: 'danger', '头像': 'profile', avatar: 'profile'}
  let group = extra[q]
  if (!group) {
    for (const entry of settingSearchIndex) {
      if (entry.keys.some(k => t(k).toLowerCase().includes(q) || k.toLowerCase().includes(q))) { group = entry.group; break }
    }
  }
  if (!group || !navKeys.value.includes(group)) return
  activeGroup.value = group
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
onMounted(() => { emailStorage().then(data => storage.value = data).catch(() => {}) })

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

const deleteConfirm = () => {
  ElMessageBox.confirm(t('delAccountConfirm'), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => {
    userDelete().then(() => {
      localStorage.removeItem('token');
      router.replace('/login');
      ElMessage({
        message: t('delSuccessMsg'),
        type: 'success',
        plain: true,
      })
    })
  })
}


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
  padding: 10px 12px; border-radius: 9px; cursor: pointer;
  color: var(--el-text-color-regular); transition: background .15s, color .15s;
  white-space: nowrap;
}
.sys-nav-item:hover { background: var(--el-fill-color-light); }
.sys-nav-item.on { background: var(--el-color-primary); color: #fff; font-weight: 600; }
.sys-wrap .scroll { flex: 1; min-width: 0; }
.scroll-body { min-height: 100%; display: flex; flex-direction: column; }
.card-grid {
  display: flex; flex-direction: column; align-items: center;
  padding: 20px; gap: 20px;
  @media (max-width: 1023px) { gap: 15px; padding: 15px; }
}
.settings-card {
  background-color: var(--el-bg-color);
  border-radius: 6px;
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
  border-radius: 8px; transition: background .3s;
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

.language-select {
  width: 110px;
  max-width: 100%;
}

.del-email {
  font-size: 14px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.cm-storage-used { font-size: 20px; font-weight: 600; margin: 6px 0; }
.cm-storage-bar { height: 8px; border-radius: 999px; background: var(--el-fill-color, #eee); overflow: hidden; margin: 8px 0; width: 100%; }
.cm-storage-fill { height: 100%; border-radius: 999px; background: var(--el-color-primary, #409eff); transition: width .4s; }
.cm-storage-detail, .cm-storage-note { color: var(--regular-text-color); font-size: 13px; line-height: 1.6; }
</style>
