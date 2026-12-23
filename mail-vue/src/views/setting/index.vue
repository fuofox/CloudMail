<template>
  <div class="settings-page">
    <el-scrollbar height="100%">
  <div class="box">
    <!-- 个人设置整合：分组锚点导航 -->
    <nav class="cm-setting-nav">
      <button v-for="g in groups" :key="g.id" type="button" @click="scrollToGroup(g.id)">{{ $t(g.label) }}</button>
    </nav>
    <section id="grp-account" class="cm-setting-group">
      <h2 class="cm-group-title">{{ $t('grpAccount') }}</h2>
    <div class="container">
      <div class="title">{{$t('profile')}}</div>
      <div class="item setting-row">
        <div>{{$t('username')}}</div>
        <div>
          <span v-if="setNameShow" class="edit-name-input">
            <el-input v-model="accountName"  ></el-input>
            <span class="edit-name" @click="setName">
             {{$t('save')}}
            </span>
          </span>
          <span v-else class="user-name">
            <span >{{ userStore.user.name }}</span>
            <span class="edit-name" @click="showSetName">
             {{$t('change')}}
            </span>
          </span>
        </div>
      </div>
      <div class="item setting-row">
        <div>{{$t('emailAccount')}}</div>
        <div>{{ userStore.user.email }}</div>
      </div>
      <div class="item setting-row">
        <div>{{$t('password')}}</div>
        <div>
          <el-button type="primary" @click="pwdShow = true">{{$t('changePwdBtn')}}</el-button>
        </div>
      </div>
    </div>
    <div class="preference-item cm-storage-card">
      <div class="title">{{$t('storageTitle')}}</div>
      <div class="cm-storage-used">{{ storage ? $t('storageUsed', {used: formatBytes(storage.totalBytes)}) : '—' }}</div>
      <div class="cm-storage-bar"><div class="cm-storage-fill" :style="{width: storage && storage.totalBytes ? Math.round(storage.bodyBytes / storage.totalBytes * 100) + '%' : '0%'}"></div></div>
      <div class="cm-storage-detail" v-if="storage">
        {{ $t('storageDetail', {total: storage.emailTotal, receive: storage.receiveTotal, send: storage.sendTotal, body: formatBytes(storage.bodyBytes), attCount: storage.attTotal, att: formatBytes(storage.attBytes)}) }}
      </div>
      <div class="cm-storage-note">{{$t('storageNote')}}</div>
    </div>
    </section>
    <section id="grp-notify" class="cm-setting-group">
      <h2 class="cm-group-title">{{ $t('grpNotify') }}</h2>
      <TgCard/>
    </section>
    <section id="grp-ai" class="cm-setting-group">
      <h2 class="cm-group-title">{{ $t('grpAiClient') }}</h2>
      <McpCard/>
      <div class="cm-fold">
        <button type="button" class="cm-fold-head" @click="imapOpen = !imapOpen">
          <span>{{ $t('thirdPartyClient') }}</span>
          <Icon :icon="imapOpen ? 'lucide:chevron-up' : 'lucide:chevron-down'" width="16" height="16"/>
        </button>
        <div v-show="imapOpen"><ImapCard/></div>
      </div>
    </section>
    <section id="grp-temp" class="cm-setting-group">
      <h2 class="cm-group-title">{{ $t('tempMailTitle') }}</h2>
      <TempMailCard/>
    </section>
    <section id="grp-appearance" class="cm-setting-group">
      <h2 class="cm-group-title">{{ $t('grpAppearance') }}</h2>
    <div class="language">
      <div class="title">{{$t('language')}}</div>
      <div class="language-row setting-row">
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
    <div class="preference-item">
      <div class="title" id="theme-label">{{$t('themeStyle')}}</div>
      <ThemeSelector/>
    </div>
    <div class="preference-item">
      <div class="title">{{$t('noticeTitle')}}</div>
      <div class="language-row setting-row">
        <div>{{$t('noticeInfo')}}</div>
        <div>
          <el-button @click="uiStore.showNotice()">{{$t('viewNotice')}}</el-button>
        </div>
      </div>
    </div>
    </section>
    <section class="cm-setting-group cm-danger-group" v-perm="'my:delete'">
      <div class="cm-fold">
        <button type="button" class="cm-fold-head cm-danger-head" @click="dangerOpen = !dangerOpen">
          <span>{{ $t('deleteUser') }}</span>
          <Icon :icon="dangerOpen ? 'lucide:chevron-up' : 'lucide:chevron-down'" width="16" height="16"/>
        </button>
        <div v-show="dangerOpen">
    <div class="del-email">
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
    </section>
    <el-dialog v-model="pwdShow" :title="$t('changePassword')" width="340">
      <div class="update-pwd">
        <el-input type="password" :placeholder="$t('newPassword')" v-model="form.password" autocomplete="off" @keyup.enter="submitPwd"/>
        <el-input type="password" :placeholder="$t('confirmPassword')" v-model="form.newPwd" autocomplete="off" @keyup.enter="submitPwd"/>
        <el-button type="primary" :loading="setPwdLoading" @click="submitPwd">{{$t('save')}}</el-button>
      </div>
    </el-dialog>
  </div>
    </el-scrollbar>
  </div>
</template>
<script setup>
import {reactive, ref, defineOptions, onMounted} from 'vue'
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
import ImapCard from "@/views/setting/imap-card.vue";
import TgCard from "@/views/setting/tg-card.vue";
import McpCard from "@/views/setting/mcp-card.vue";
import TempMailCard from "@/views/setting/temp-mail-card.vue";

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
const imapOpen = ref(false)
const dangerOpen = ref(false)
const groups = [
  {id: 'grp-account', label: 'grpAccount'},
  {id: 'grp-notify', label: 'grpNotify'},
  {id: 'grp-ai', label: 'grpAiClient'},
  {id: 'grp-temp', label: 'tempMailTitle'},
  {id: 'grp-appearance', label: 'grpAppearance'},
]
function scrollToGroup(id) {
  document.getElementById(id)?.scrollIntoView({behavior: 'smooth', block: 'start'})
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
  resetPassword(form.password).then(() => {
    ElMessage({
      message: t('saveSuccessMsg'),
      type: 'success',
      plain: true,
    })
    pwdShow.value = false
    setPwdLoading.value = false
    form.password = ''
    form.newPwd = ''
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
}

.box {
  padding: 40px 40px;

  @media (max-width: 767px) {
    padding: 30px 30px;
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
    margin-bottom: 40px;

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
    margin-bottom: 40px;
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
}
.cm-setting-nav { position: sticky; top: -40px; z-index: 5; display: flex; gap: 8px; flex-wrap: wrap;
  padding: 12px 0; margin: -16px 0 8px; background: var(--el-bg-color); }
.cm-setting-nav button { border: 1px solid var(--el-border-color); background: var(--el-fill-color-light);
  color: var(--el-text-color-primary); border-radius: 999px; padding: 6px 14px; font-size: 13px; cursor: pointer; }
.cm-setting-nav button:hover { border-color: var(--el-color-primary); color: var(--el-color-primary); }
.cm-setting-group { scroll-margin-top: 56px; padding-bottom: 8px; margin-bottom: 32px;
  border-bottom: 1px solid var(--el-border-color-lighter, var(--el-border-color)); }
.cm-setting-group:last-of-type { border-bottom: 0; }
.cm-group-title { font-size: 15px; font-weight: 700; letter-spacing: .04em; margin: 0 0 20px;
  color: var(--regular-text-color); text-transform: uppercase; }
.cm-fold-head { display: flex; align-items: center; justify-content: space-between; width: 100%; max-width: 860px;
  border: 1px solid var(--el-border-color); background: var(--el-fill-color-light); color: var(--el-text-color-primary);
  border-radius: 12px; padding: 12px 16px; font-size: 15px; font-weight: 600; cursor: pointer; margin-bottom: 16px; }
.cm-danger-head { color: var(--el-color-danger); }
.cm-storage-used { font-size: 20px; font-weight: 600; margin: 6px 0; }
.cm-storage-bar { height: 8px; border-radius: 999px; background: var(--el-fill-color, #eee); overflow: hidden; margin: 8px 0; }
.cm-storage-fill { height: 100%; border-radius: 999px; background: var(--el-color-primary, #409eff); transition: width .4s; }
.cm-storage-detail, .cm-storage-note { color: var(--regular-text-color); font-size: 13px; line-height: 1.6; }
</style>
