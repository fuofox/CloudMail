<template>
  <div id="login-box">
    <div class="oauth-loading" :class="oauthLoading ? 'loading-show' : 'loading-hide'">
      <loading/>
    </div>
    <el-dropdown class="theme-switcher" trigger="click" @command="uiStore.setTheme">
      <button type="button" class="theme-btn" :title="$t('themeStyle')" :aria-label="$t('themeStyle')">
        <Icon icon="lucide:palette" width="18" height="18"/>
      </button>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item v-for="item in THEMES" :key="item.id" :command="item.id">
            <span class="theme-dot" :style="{background: item.preview.accent}"></span>
            <span class="theme-name">{{ $t(item.labelKey) }}</span>
            <Icon v-if="uiStore.theme === item.id" icon="lucide:check" width="16" height="16"/>
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
    <div class="login-split">
      <aside class="brand-pane">
        <div v-if="settingStore.settings.background" class="bg-image" :style="background" aria-hidden="true"></div>
        <div class="brand-top">
          <CmLogo class="brand-logo-sm"/>
          <span class="brand-name">{{ siteTitle }}</span>
        </div>
        <div class="brand-main">
          <span class="brand-rule" aria-hidden="true"></span>
          <h1 class="brand-title">{{ siteTitle }}</h1>
          <p class="brand-desc">{{ $t('loginBrandDesc') }}</p>
          <p class="brand-desc">{{ $t('loginBrandDesc2') }}</p>
        </div>
        <div class="brand-foot">
          <span>{{ hostname }}</span>
          <span>Cloud Mail · Workers</span>
        </div>
      </aside>
      <main class="form-pane">
      <div class="container">
        <div class="form-head">
          <h2 class="form-title">{{ show === 'login' ? $t('loginWelcome') : $t('regWelcome') }}</h2>
          <p class="form-desc" v-if="show === 'login'">{{ $t('loginTitle') }}</p>
          <p class="form-desc" v-else>{{ $t('regTitle') }}</p>
        </div>
        <div v-show="show === 'login'">
          <label class="field"><span class="field-label">{{ $t('emailAccount') }}</span>
          <el-input :class="!hideLoginDomain ? 'email-input' : ''" v-model="form.email"
                    type="text" :placeholder="$t('emailAccount')" autocomplete="off" @keyup.enter="submit">
            <template #append v-if="!hideLoginDomain">
              <div @click.stop="openSelect">
                <el-select
                    v-if="show === 'login'"
                    ref="mySelect"
                    v-model="suffix"
                    :placeholder="$t('select')"
                    class="select"
                >
                  <el-option
                      v-for="item in domainList"
                      :key="item"
                      :label="item"
                      :value="item"
                  />
                </el-select>
                <div style="color: var(--el-text-color-primary)">
                  <span>{{ suffix }}</span>
                  <Icon class="setting-icon" icon="lucide:chevron-down" width="20" height="20"/>
                </div>
              </div>
            </template>
          </el-input>
          </label>
          <label class="field"><span class="field-label">{{ $t('password') }}</span>
          <el-input v-model="form.password" :placeholder="$t('password')" type="password" autocomplete="off" @keyup.enter="submit">
          </el-input>
          </label>
          <div id="login-turnstile">
            <div v-if="show === 'login' && verifyShow" class="auth-turnstile">
              <div ref="loginTurnstileContainer" :key="turnstileContainerKey"></div>
              <span class="turnstile-error" v-if="botJsError">{{ $t('verifyModuleFailed', {action: $t('loginBtn')}) }}</span>
            </div>
          </div>
          <el-button class="btn primary-btn" type="primary" @click="submit" :loading="loginLoading"
          >{{ $t('loginBtn') }}<span class="btn-arrow" aria-hidden="true">→</span>
          </el-button>
          <div v-if="oauthProviders.length" class="oauth-divider" aria-hidden="true"></div>
          <el-button v-for="p in oauthProviders" :key="p.key" class="btn oauth-btn" @click="oauthLogin(p.key)">
            <el-avatar v-if="p.iconType === 'image'" :src="p.icon" :size="18" style="margin-right: 10px" />
            <Icon v-else :icon="p.icon" width="18" height="18" style="margin-right: 10px" />
            {{ p.label }}
          </el-button>
        </div>
        <div v-show="show !== 'login'">
          <label class="field"><span class="field-label">{{ $t('emailAccount') }}</span>
          <el-input :class="!hideLoginDomain ? 'email-input' : ''" v-model="registerForm.email" type="text" :placeholder="$t('emailAccount')"
                    autocomplete="off" @keyup.enter="submitRegister">
            <template #append v-if="!hideLoginDomain">
              <div @click.stop="openSelect">
                <el-select
                    v-if="show !== 'login'"
                    ref="mySelect"
                    v-model="suffix"
                    :placeholder="$t('select')"
                    class="select"
                >
                  <el-option
                      v-for="item in domainList"
                      :key="item"
                      :label="item"
                      :value="item"
                  />
                </el-select>
                <div>
                  <span>{{ suffix }}</span>
                  <Icon class="setting-icon" icon="lucide:chevron-down" width="20" height="20"/>
                </div>
              </div>
            </template>
          </el-input>
          </label>
          <label class="field"><span class="field-label">{{ $t('password') }}</span>
          <el-input v-model="registerForm.password" :placeholder="$t('password')" type="password" autocomplete="off" @keyup.enter="submitRegister"/>
          </label>
          <label class="field"><span class="field-label">{{ $t('confirmPwd') }}</span>
          <el-input v-model="registerForm.confirmPassword" :placeholder="$t('confirmPwd')" type="password"
                    autocomplete="off" @keyup.enter="submitRegister"/>
          </label>
          <label class="field"><span class="field-label">{{ $t('regKey') }}</span>
          <el-input v-if="settingStore.settings.regKey === 0" v-model="registerForm.code" :placeholder="$t('regKey')"
                    type="text" autocomplete="off" @keyup.enter="submitRegister"/>
          </label>
          <label class="field"><span class="field-label">{{ $t('regKeyOptional') }}</span>
          <el-input v-if="settingStore.settings.regKey === 2" v-model="registerForm.code"
                    :placeholder="$t('regKeyOptional')" type="text" autocomplete="off" @keyup.enter="submitRegister"/>
          </label>
          <div id="register-turnstile">
            <div v-if="show === 'register' && verifyShow" class="auth-turnstile">
              <div ref="registerTurnstileContainer" :key="turnstileContainerKey"></div>
              <span class="turnstile-error" v-if="botJsError">{{ $t('verifyModuleFailed', {action: $t('regBtn')}) }}</span>
            </div>
          </div>
          <el-button class="btn primary-btn" type="primary" @click="submitRegister" :loading="registerLoading"
          >{{ $t('regBtn') }}<span class="btn-arrow" aria-hidden="true">→</span>
          </el-button>
          <div v-if="oauthProviders.length" class="oauth-divider" aria-hidden="true"></div>
          <el-button v-for="p in oauthProviders" :key="p.key" class="btn oauth-btn" @click="oauthLogin(p.key)">
            <el-avatar v-if="p.iconType === 'image'" :src="p.icon" :size="18" style="margin-right: 10px" />
            <Icon v-else :icon="p.icon" width="18" height="18" style="margin-right: 10px" />
            {{ p.label }}
          </el-button>
        </div>
        <template v-if="settingStore.settings.register === 0">
          <div class="switch" @click="show = 'register'" v-if="show === 'login'">{{ $t('noAccount') }}
            <span>{{ $t('regSwitch') }}</span></div>
          <div class="switch" @click="show = 'login'" v-else>{{ $t('hasAccount') }} <span>{{ $t('loginSwitch') }}</span>
          </div>
        </template>
      </div>
      </main>
    </div>
    <el-dialog class="bind-dialog" v-model="showBindForm"  title="注册邮箱" >
      <div class="bind-container">
        <label class="field"><span class="field-label">{{ $t('emailAccount') }}</span>
        <el-input :class="!hideLoginDomain ? 'email-input' : ''" v-model="bindForm.email" type="text" :placeholder="$t('emailAccount')" autocomplete="off" @keyup.enter="bind">
          <template #append v-if="!hideLoginDomain">
            <div @click.stop="openSelect">
              <el-select
                  ref="mySelect"
                  v-model="suffix"
                  :placeholder="$t('select')"
                  class="select"
              >
                <el-option
                    v-for="item in domainList"
                    :key="item"
                    :label="item"
                    :value="item"
                />
              </el-select>
              <div>
                <span>{{ suffix }}</span>
                <Icon class="setting-icon" icon="lucide:chevron-down" width="20" height="20"/>
              </div>
            </div>
          </template>
        </el-input>
        </label>
        <label class="field"><span class="field-label">{{ $t('regKey') }}</span>
        <el-input v-if="settingStore.settings.regKey === 0" v-model="bindForm.code" :placeholder="$t('regKey')"
                  type="text" autocomplete="off" @keyup.enter="bind"/>
          </label>
        <label class="field"><span class="field-label">{{ $t('regKeyOptional') }}</span>
        <el-input v-if="settingStore.settings.regKey === 2" v-model="bindForm.code"
                  :placeholder="$t('regKeyOptional')" type="text" autocomplete="off" @keyup.enter="bind"/>
          </label>
        <el-button class="btn primary-btn" type="primary" @click="bind" :loading="bindLoading"
        >绑定
        </el-button>
      </div>
    </el-dialog>
    <a v-show="settingStore.settings.projectLink" class="github" href="https://github.com/maillab/cloud-mail">
      <Icon icon="mingcute:github-line" color="#1890ff" width="20" height="20" />
    </a>
  </div>
</template>

<script setup>
import router from "@/router";
import {useRoute} from "vue-router";
import {computed, nextTick, onBeforeUnmount, reactive, ref, watch} from "vue";
import {login} from "@/request/login.js";
import {register} from "@/request/login.js";
import {websiteConfig} from "@/request/setting.js";
import {isEmail} from "@/utils/verify-utils.js";
import {sortDomains} from "@/utils/domain-sort.js";
import {useSettingStore} from "@/store/setting.js";
import {useAccountStore} from "@/store/account.js";
import {useUserStore} from "@/store/user.js";
import {useUiStore} from "@/store/ui.js";
import {Icon} from "@iconify/vue";
import {cvtR2Url} from "@/utils/convert.js";
import {loginUserInfo} from "@/request/my.js";
import {permsToRouter} from "@/perm/perm.js";
import {useI18n} from "vue-i18n";
import {oauthBindUser, oauthGoogleLogin} from "@/request/ouath.js";
import {reloadTurnstileScript} from "@/utils/turnstile-script.js";
import loading from "@/components/loading/index.vue";
import CmLogo from "@/components/logo/index.vue";
import {THEMES} from "@/theme/themes.js";

const {t} = useI18n();
const accountStore = useAccountStore();
const userStore = useUserStore();
const uiStore = useUiStore();
const settingStore = useSettingStore();
const route = useRoute();
const loginLoading = ref(false)
const bindLoading = ref(false)
const oauthLoading = ref(false);
const showBindForm = ref(false);
const show = ref('login')

const oauthKeys = ['google']

const oauthProvider = computed(() => {
  // A10：provider 只认本地 sessionStorage 记录，state 须与发起时随机值一致（见 oauthGetUser）
  const fromStore = sessionStorage.getItem('oauthProvider')
  return oauthKeys.includes(fromStore) ? fromStore : null
})

const oauthProviders = computed(() => {
  const allProviders = [
    { key: 'google', label: 'Google', icon: 'devicon:google', iconType: 'iconify' },
  ]
  return allProviders.filter(p => settingStore.settings[p.key + 'Switch'] === 0)
})

const bindForm = reactive({
  email: '',
  oauthUserId: '',
  bindTicket: '',
  code: ''
})

const form = reactive({
  email: '',
  password: '',

});
const mySelect = ref()
const suffix = ref('')
const registerForm = reactive({
  email: '',
  password: '',
  confirmPassword: '',
  code: null
})
const domainList = computed(() => sortDomains(settingStore.domainList));
const registerLoading = ref(false)
suffix.value = domainList.value[0]
const verifyShow = ref(false)
let verifyToken = ''
let turnstileId = null
const botJsError = ref(false)
let turnstileLoading = false
const loginTurnstileContainer = ref(null)
const registerTurnstileContainer = ref(null)
const turnstileContainer = computed(() => show.value === 'login' ? loginTurnstileContainer.value : registerTurnstileContainer.value)
const turnstileContainerKey = ref(0)

function clearTurnstile() {
  if (turnstileId !== null) window.turnstile?.remove(turnstileId)
  turnstileId = null
  verifyShow.value = false
  botJsError.value = false
  verifyToken = ''
}

watch(show, clearTurnstile)
onBeforeUnmount(clearTurnstile)

function renderTurnstile(api, container) {
  turnstileId = api.render(container, {
    sitekey: settingStore.settings.siteKey,
    size: 'flexible',
    callback: (token) => {
      if (turnstileContainer.value !== container) return
      verifyToken = token
      botJsError.value = false
    },
    'expired-callback': () => {
      if (turnstileContainer.value === container) verifyToken = ''
    },
    'error-callback': () => {
      if (turnstileContainer.value !== container) return true
      verifyToken = ''
      botJsError.value = true
      return true
    }
  })
}

async function showTurnstile() {
  if (turnstileLoading) return
  verifyToken = ''
  botJsError.value = false
  verifyShow.value = true
  turnstileLoading = true
  await nextTick()
  let container = turnstileContainer.value
  try {
    if (!container) return
    if (turnstileId !== null) {
      window.turnstile.reset(turnstileId)
    } else {
      renderTurnstile(window.turnstile, container)
    }
  } catch (error) {
    if (turnstileContainer.value !== container) return
    turnstileId = null
    turnstileContainerKey.value++
    await nextTick()
    container = turnstileContainer.value
    try {
      if (!container) return
      const api = await reloadTurnstileScript()
      if (turnstileContainer.value === container) renderTurnstile(api, container)
    } catch (error) {
      if (turnstileContainer.value === container) botJsError.value = true
      console.warn('Turnstile recovery failed', error)
    }
  } finally {
    turnstileLoading = false
  }
}

function needsTurnstile(mode, open) {
  if (verifyToken || (mode !== 0 && !(mode === 2 && open))) return false
  if (!verifyShow.value || botJsError.value) showTurnstile()
  else if (!turnstileLoading) ElMessage({message: t('botVerifyMsg'), type: 'error', plain: true})
  return true
}

const hideLoginDomain = computed(() => settingStore.settings.loginDomain === 1)

// 站点标题取后台设置，未设置时回落品牌名
const siteTitle = computed(() => settingStore.settings.title || '驰骋邮箱')
const hostname = computed(() => window.location.hostname)

const background = computed(() => {

  return settingStore.settings.background ? {
    'background-image': `url(${cvtR2Url(settingStore.settings.background)})`,
    'background-repeat': 'no-repeat',
    'background-size': 'cover',
    'background-position': 'center'
  } : ''
})

const openSelect = () => {
  mySelect.value.toggleMenu()
}

const getFullEmail = (email) => {
  return hideLoginDomain.value ? email : email + suffix.value
}

const getEmailName = (email) => {
  return email.split('@')[0]
}

function randomB64Url(bytes) {
  const buf = new Uint8Array(bytes)
  crypto.getRandomValues(buf)
  return btoa(String.fromCharCode(...buf)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}

async function oauthLogin(provider) {
  const clientId = settingStore.settings[provider + 'ClientId']
  const redirectUri = encodeURIComponent(window.location.origin + '/login')
  // A10：随机 state（防 CSRF）+ nonce（防 id_token 重放）+ PKCE S256（防 code 截获）
  const state = randomB64Url(24)
  const nonce = randomB64Url(24)
  const codeVerifier = randomB64Url(48)
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier))
  const codeChallenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
  sessionStorage.setItem('oauthProvider', provider)
  sessionStorage.setItem('oauthState', state)
  sessionStorage.setItem('oauthNonce', nonce)
  sessionStorage.setItem('oauthCodeVerifier', codeVerifier)
  const authorizeUrls = {
    google: `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${redirectUri}&response_type=code&scope=openid+profile+email&state=${state}&nonce=${nonce}&code_challenge=${codeChallenge}&code_challenge_method=S256`,
  }
  window.location.href = authorizeUrls[provider]
}

const loginFns = {
  google: oauthGoogleLogin,
}

oauthGetUser();

async function oauthGetUser() {

  const params = new URLSearchParams(window.location.search)
  const code = params.get('code')
  if (!code || !oauthProvider.value) return

  const provider = oauthProvider.value
  // A10：回调 state 必须与发起时保存的随机值一致，否则拒绝（防登录 CSRF）
  const expectState = sessionStorage.getItem('oauthState')
  const nonce = sessionStorage.getItem('oauthNonce') || ''
  const codeVerifier = sessionStorage.getItem('oauthCodeVerifier') || ''
  sessionStorage.removeItem('oauthProvider')
  sessionStorage.removeItem('oauthState')
  sessionStorage.removeItem('oauthNonce')
  sessionStorage.removeItem('oauthCodeVerifier')
  window.history.replaceState({}, '', window.location.origin + window.location.pathname)
  if (!expectState || params.get('state') !== expectState || !codeVerifier || !nonce) {
    ElMessage({message: 'OAuth 校验失败，请重新登录', type: 'error', duration: 4000, plain: true})
    return
  }
  oauthLoading.value = true

  loginFns[provider](code, window.location.origin + '/login', codeVerifier, nonce).then(data => {

    bindForm.oauthUserId = data.userInfo.oauthUserId;
    bindForm.bindTicket = data.bindTicket || '';

    if (!data.token) {
      showBindForm.value = true
      oauthLoading.value = false
      ElMessage({
        message: '请注册绑定一个邮箱',
        type: 'warning',
        duration: 4000,
        plain: true,
      })
      return;
    }

    saveToken(data.token);
  }).catch(() => {
    oauthLoading.value = false
  })
}

function bind() {

  if (bindLoading.value) return

  if (!bindForm.email) {
    ElMessage({
      message: t('emptyEmailMsg'),
      type: 'error',
      plain: true,
    })
    return
  }


  if (getEmailName(bindForm.email).length < settingStore.settings.minEmailPrefix) {
    ElMessage({
      message: t('minEmailPrefix', {msg: settingStore.settings.minEmailPrefix}),
      type: 'error',
      plain: true,
    })
    return
  }

  let email = getFullEmail(bindForm.email);


  if (!isEmail(email)) {
    ElMessage({
      message: t('notEmailMsg'),
      type: 'error',
      plain: true,
    })
    return
  }

  if (settingStore.settings.regKey === 0) {

    if (!bindForm.code) {

      ElMessage({
        message: t('emptyRegKeyMsg'),
        type: 'error',
        plain: true,
      })
      return
    }

  }

  const form = {email, bindTicket: bindForm.bindTicket, code: bindForm.code}

  bindLoading.value = true
  oauthBindUser(form).then(data => {
    saveToken(data.token)
  }).catch(() => {
    bindLoading.value = false
  })
}

const submit = () => {

  if (loginLoading.value) return

  if (!form.email) {
    ElMessage({
      message: t('emptyEmailMsg'),
      type: 'error',
      plain: true,
    })
    return
  }

  let email = getFullEmail(form.email);

  if (!isEmail(email)) {
    ElMessage({
      message: t('notEmailMsg'),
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

  const {loginVerify, loginVerifyOpen} = settingStore.settings
  if (needsTurnstile(loginVerify, loginVerifyOpen)) return

  const token = verifyToken
  loginLoading.value = true
  login(email, form.password, token).then(data => saveToken(data.token)).catch(res => {
    if (res.code === 400) settingStore.settings.loginVerifyOpen = true
    if (show.value === 'login' && (token || res.code === 400)) showTurnstile()
  }).finally(() => {
    loginLoading.value = false
  })
}

async function saveToken(token) {
  localStorage.setItem('token', token)
  refreshWebsiteConfig()
  const user = await loginUserInfo();
  accountStore.currentAccountId = (user.defaultAccount || user.account).accountId;
  accountStore.currentAccount = { ...(user.defaultAccount || user.account), allReceive: 1 }; // 默认全收，左上角显示默认邮箱
  userStore.user = user;
  const routers = permsToRouter(user.permKeys);
  routers.forEach(routerData => {
    router.addRoute('layout', routerData);
  });
  await router.replace({name: 'layout'})
  uiStore.showNotice()
  oauthLoading.value = false;
  bindLoading.value = false;
}

function refreshWebsiteConfig() {
  websiteConfig().then(setting => {
    settingStore.settings = setting
    settingStore.domainList = sortDomains(setting.domainList)
    if (!suffix.value && settingStore.domainList.length > 0) {
      suffix.value = settingStore.domainList[0]
    }
    document.title = setting.title
  }).catch(e => {
    console.error(e)
  })
}


function submitRegister() {

  if (registerLoading.value) return

  if (!registerForm.email) {
    ElMessage({
      message: t('emptyEmailMsg'),
      type: 'error',
      plain: true,
    })
    return
  }

  console.log(registerForm.email)

  if (getEmailName(registerForm.email).length < settingStore.settings.minEmailPrefix) {
    ElMessage({
      message: t('minEmailPrefix', {msg: settingStore.settings.minEmailPrefix}),
      type: 'error',
      plain: true,
    })
    return
  }

  const email = getFullEmail(registerForm.email);

  if (!isEmail(email)) {
    ElMessage({
      message: t('notEmailMsg'),
      type: 'error',
      plain: true,
    })
    return
  }

  if (!registerForm.password) {
    ElMessage({
      message: t('emptyPwdMsg'),
      type: 'error',
      plain: true,
    })
    return
  }

  if (registerForm.password.length < 6) {
    ElMessage({
      message: t('pwdLengthMsg'),
      type: 'error',
      plain: true,
    })
    return
  }

  if (registerForm.password !== registerForm.confirmPassword) {

    ElMessage({
      message: t('confirmPwdFailMsg'),
      type: 'error',
      plain: true,
    })
    return
  }

  if (settingStore.settings.regKey === 0) {

    if (!registerForm.code) {

      ElMessage({
        message: t('emptyRegKeyMsg'),
        type: 'error',
        plain: true,
      })
      return
    }

  }

  const {registerVerify, regVerifyOpen} = settingStore.settings
  if (needsTurnstile(registerVerify, regVerifyOpen)) return

  registerLoading.value = true

  const form = {
    email,
    password: registerForm.password,
    token: verifyToken,
    code: registerForm.code
  }

  register(form).then(({regVerifyOpen}) => {
    show.value = 'login'
    registerForm.email = ''
    registerForm.password = ''
    registerForm.confirmPassword = ''
    registerForm.code = ''
    registerLoading.value = false
    settingStore.settings.regVerifyOpen = regVerifyOpen
    ElMessage({
      message: t('regSuccessMsg'),
      type: 'success',
      plain: true,
    })
  }).catch(res => {

    registerLoading.value = false

    if (res.code === 400) settingStore.settings.regVerifyOpen = true
    if (show.value === 'register' && (form.token || res.code === 400)) showTurnstile()
  });
}

</script>


<style>
.el-select-dropdown__item {
  padding: 0 15px;
}

.no-autofill-pwd {
  .el-input__inner {
    -webkit-text-security: disc !important;
  }
}
</style>

<style lang="scss" scoped>
/* 登录页改版（借鉴现代分栏登录页手法，原创实现，不复制任何品牌/文案/素材）：
   左约 51% 点阵纸面品牌区 + 右约 49% 去卡片化表单，发丝线分隔；
   全部走主题变量，11 主题（含深色）自动适配；移动端折叠单栏。 */

#login-box {
  position: relative;
  background: var(--el-bg-color);
  color: var(--el-text-color-primary);
  height: 100%;
  min-height: 100dvh;
  margin: 0;
  padding: 0;
  overflow-x: clip;
}

.login-split {
  display: grid;
  grid-template-columns: 51fr 49fr;
  min-height: 100dvh;
}

/* ---- 左：品牌区（暖纸底 + 细密低对比点阵，坐标纸感） ---- */
.brand-pane {
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 28px 44px 24px;
  box-sizing: border-box;
  border-right: 1px solid var(--el-border-color-lighter, var(--el-border-color));
  background-color: color-mix(in srgb, var(--el-bg-color) 93%, var(--el-color-primary) 7%);
  background-image: radial-gradient(
    circle,
    color-mix(in srgb, var(--el-text-color-primary) 13%, transparent) 1px,
    transparent 1.4px
  );
  background-size: 22px 22px;
  overflow: hidden;
}
.bg-image {
  position: absolute;
  inset: 0;
  background-size: cover;
  background-position: center;
  opacity: .28;
  pointer-events: none;
}
.brand-top {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
}
.brand-logo-sm {
  width: 34px;
  height: 34px;
}
.brand-name {
  font-weight: 600;
  font-size: 15px;
  letter-spacing: .02em;
}
.brand-main {
  position: relative;
  margin-top: auto;
  margin-bottom: 9vh;
  max-width: 460px;
}
.brand-rule {
  display: block;
  width: 36px;
  height: 3px;
  border-radius: var(--cm-radius-sm);
  background: var(--el-color-primary);
  margin-bottom: 22px;
}
.brand-title {
  margin: 0 0 16px;
  font-size: clamp(34px, 4.2vw, 52px);
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: .01em;
}
.brand-desc {
  margin: 0;
  font-size: 14.5px;
  line-height: 1.75;
  color: var(--el-text-color-secondary);
}
.brand-foot {
  position: relative;
  display: flex;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding-top: 16px;
  border-top: 1px solid var(--el-border-color-lighter, var(--el-border-color));
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  letter-spacing: .04em;
  color: var(--el-text-color-secondary);
}

/* ---- 右：表单区（近纯净底，去卡片化） ---- */
.form-pane {
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--el-bg-color);
  padding: 48px 32px;
  box-sizing: border-box;
}
.container {
  width: 340px;
  max-width: 100%;
  margin-top: 4vh;
  box-sizing: border-box;
}
.form-head { margin-bottom: 30px; }
.form-title {
  margin: 0 0 8px;
  font-size: 24px;
  font-weight: 700;
  letter-spacing: .01em;
}
.form-desc {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

.field {
  display: block;
  margin-bottom: 16px;
}
.field-label {
  display: block;
  font-size: 12.5px;
  font-weight: 600;
  margin-bottom: 7px;
  color: var(--el-text-color-regular);
}
.container .el-input, .bind-container .el-input {
  height: 40px;
  width: 100%;
  :deep(.el-input__inner) { height: 38px; font-size: 14px; }
}
:deep(.el-input__wrapper) {
  border-radius: var(--cm-radius-md);
  background: var(--el-bg-color);
  padding: 1px 12px;
  box-shadow: 0 0 0 1px var(--el-border-color) inset;
  transition: box-shadow .15s ease;
  &:hover { box-shadow: 0 0 0 1px var(--el-border-color-dark) inset; }
  &.is-focus { box-shadow: 0 0 0 1.5px var(--el-text-color-primary) inset; }
}
.email-input :deep(.el-input__wrapper) { border-radius: var(--cm-radius-md) 0 0 var(--cm-radius-md); }
:deep(.el-input-group__append) {
  padding: 0 10px 0 12px !important;
  background: var(--el-fill-color-light);
  border-radius: 0 var(--cm-radius-md) var(--cm-radius-md) 0;
  box-shadow: 0 0 0 1px var(--el-border-color) inset;
  color: var(--el-text-color-regular);
  font-size: 13.5px;
  cursor: pointer;
  &:hover { color: var(--el-text-color-primary); }
}
:deep(.el-select-dropdown__item) { padding: 0 10px; }
:deep(.el-button + .el-button) { margin-left: 0; }

.btn {
  height: 42px;
  width: 100%;
  border-radius: var(--cm-radius-md);
  font-size: 14.5px;
  font-weight: 600;
}
.primary-btn {
  border: 1px solid var(--el-text-color-primary);
  background: var(--el-text-color-primary);
  color: var(--el-bg-color);
  margin-top: 6px;
  &:hover, &:focus {
    background: var(--el-text-color-primary);
    color: var(--el-bg-color);
    opacity: .88;
  }
  .btn-arrow { margin-left: 8px; font-weight: 400; }
}
.oauth-divider {
  border-top: 1px solid var(--el-border-color-lighter, var(--el-border-color));
  margin: 22px 0 14px;
}
.oauth-btn {
  margin-top: 10px;
  height: 40px;
  font-weight: 500;
  background: transparent;
  border: 1px solid var(--el-border-color);
  color: var(--el-text-color-regular);
  &:hover {
    background: transparent;
    border-color: var(--el-text-color-secondary);
    color: var(--el-text-color-primary);
  }
}

.switch {
  margin-top: 22px;
  padding-top: 18px;
  border-top: 1px solid var(--el-border-color-lighter, var(--el-border-color));
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  font-size: 13.5px;
  color: var(--el-text-color-secondary);
  cursor: pointer;
  span {
    color: var(--el-text-color-primary);
    font-weight: 600;
    &:hover { text-decoration: underline; text-underline-offset: 3px; }
  }
}

/* 右上角无边框主题切换图标 */
.theme-switcher {
  position: fixed;
  top: 16px;
  right: 18px;
  z-index: 30;
}
.theme-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: 0;
  border-radius: var(--cm-radius-md);
  background: transparent;
  color: var(--el-text-color-secondary);
  cursor: pointer;
  &:hover { color: var(--el-text-color-primary); background: var(--el-fill-color-light); }
  &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
}
.theme-dot {
  width: 12px; height: 12px;
  border-radius: 50%;
  margin-right: 9px;
  flex-shrink: 0;
}
.theme-name { margin-right: 14px; }

/* OAuth 绑定弹窗与新表单同风格 */
:deep(.bind-dialog) {
  width: 400px !important;
  border-radius: var(--cm-radius-xl);
  @media (max-width: 440px) {
    width: calc(100% - 40px) !important;
    margin-right: 20px !important;
    margin-left: 20px !important;
  }
  .btn {
    height: 42px;
    width: 100%;
    border-radius: var(--cm-radius-md);
    font-weight: 600;
    border: 1px solid var(--el-text-color-primary);
    background: var(--el-text-color-primary);
    color: var(--el-bg-color);
  }
}
.bind-container {
  display: grid;
  grid-template-columns: 1fr;
  .field { margin-bottom: 14px; }
}

.setting-icon {
  position: relative;
  top: 5px;
}
.github {
  position: fixed;
  width: 34px;
  height: 34px;
  display: flex;
  justify-content: center;
  align-items: center;
  bottom: 14px;
  right: 16px;
  z-index: 1000;
  color: var(--el-text-color-secondary);
  opacity: .7;
  &:hover { opacity: 1; }
}
.auth-turnstile { margin-bottom: 16px; }
.turnstile-error {
  font-size: 12px;
  color: var(--el-color-danger);
}
.select {
  position: absolute;
  right: 30px;
  width: 100px;
  opacity: 0;
  pointer-events: none;
  visibility: hidden;
}
.oauth-loading {
  position: fixed;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--loadding-background);
  left: 0;
  z-index: 20;
  top: 0;
  width: 100%;
  height: 100%;
}
.loading-show { transition: all 200ms ease 200ms; opacity: 1; }
.loading-hide {
  pointer-events: none;
  transition: var(--loading-hide-transition);
  opacity: 0;
}

/* 移动端：单栏，品牌区收为顶部小标题 */
@media (max-width: 860px) {
  .login-split { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
  .brand-pane {
    border-right: 0;
    border-bottom: 1px solid var(--el-border-color-lighter, var(--el-border-color));
    padding: 20px 24px 18px;
  }
  .brand-main { margin: 26px 0 4px; }
  .brand-rule { margin-bottom: 14px; }
  .brand-title { font-size: 28px; margin-bottom: 8px; }
  .brand-desc { font-size: 13.5px; }
  .brand-foot { display: none; }
  .form-pane { align-items: flex-start; padding: 34px 24px 44px; }
  .container { margin-top: 0; width: 100%; max-width: 380px; }
}
</style>
