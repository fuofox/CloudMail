<template>
  <el-scrollbar class="scroll cm-nav" :class="{ 'cm-nav-collapsed': uiStore.asideCollapsed }">
    <div>
      <div class="title" :class="{ 'title-display': titleUsesDisplayFont }">
        <cm-logo />
        <div>{{settingStore.settings.title}}</div>
      </div>
      <div class="cm-user-head">
        <el-dropdown
          ref="userDropdownRef"
          class="cm-user-dropdown"
          trigger="click"
          placement="bottom-start"
          popper-class="cm-user-detail-dropdown"
          @visible-change="userCardVisible = $event"
        >
          <button class="cm-user-trigger" type="button" :aria-label="$t('settings')" :aria-expanded="userCardVisible">
            <span class="cm-user-avatar"><img v-if="userStore.user.avatarUrl" :src="userStore.user.avatarUrl" alt=""/><template v-else>{{ userInitial }}</template></span>
            <span class="cm-user-meta">
              <span class="cm-user-name">{{ userStore.user.name || userStore.user.email || settingStore.settings.title }}</span>
            </span>
            <Icon class="cm-user-chevron" icon="lucide:chevron-down" width="18" height="18" />
          </button>
          <template #dropdown>
            <div class="cm-user-details">
              <div class="cm-details-avatar"><img v-if="userStore.user.avatarUrl" :src="userStore.user.avatarUrl" alt=""/><template v-else>{{ userInitial }}</template></div>
              <div class="cm-detail-user-name">{{ userStore.user.name }}</div>
              <div class="cm-detail-email" @click="copyEmail(userStore.user.email)">{{ userStore.user.email }}</div>
              <div class="cm-detail-user-type">
                <el-tag>{{ userStore.user.role.name }}</el-tag>
              </div>
              <div class="cm-action-info">
                <div>
                  <span>{{ $t('sendCount') }}</span>
                  <span>{{ $t('accountCount') }}</span>
                </div>
                <div>
                  <div>
                    <span v-if="sendCount">{{ sendCount }}</span>
                    <el-tag>{{ sendType }}</el-tag>
                  </div>
                  <div>
                    <el-tag v-if="settingStore.settings.manyEmail || settingStore.settings.addEmail">{{ $t('disabled') }}</el-tag>
                    <span v-else-if="accountCount && hasPerm('account:add')">{{ $t('totalUserAccount', {msg: accountCount}) }}</span>
                    <el-tag v-else-if="!accountCount && hasPerm('account:add')">{{ $t('unlimited') }}</el-tag>
                    <el-tag v-else-if="!hasPerm('account:add')">{{ $t('unauthorized') }}</el-tag>
                  </div>
                </div>
              </div>
              <div class="cm-logout">
                <el-button type="primary" :loading="logoutLoading" @click="clickLogout">{{ $t('logOut') }}</el-button>
              </div>
            </div>
          </template>
        </el-dropdown>
        <button class="cm-icon-btn" type="button" :title="$t('toggleDark')" @click="toggleDark">
          <Icon :icon="uiStore.dark ? 'lucide:sun' : 'lucide:moon'" width="18" height="18" />
        </button>
        <button class="cm-icon-btn" type="button" :title="$t('settings')" @click="router.push({name: 'setting'})">
          <Icon icon="lucide:settings" width="18" height="18" />
        </button>
      </div>
      <div class="cm-account-switch">
        <el-select v-model="selectedAccount" class="cm-account-select" @change="onAccountChange">
          <el-option :label="defaultMailbox" value="all" />
          <el-option v-for="acc in accountStore.accounts" :key="acc.accountId" :label="acc.email" :value="acc.accountId">
            <span class="cm-acc-option">
              <span class="cm-acc-email">{{ acc.email }}</span>
              <el-tag v-if="acc.isDefault" type="success" size="small" disable-transitions>{{ $t('defaultAccountBadge') }}</el-tag>
              <button v-else type="button" class="cm-acc-set-default" @click.stop="setDefaultAccount(acc)">{{ $t('setDefaultAccount') }}</button>
            </span>
          </el-option>
        </el-select>
      </div>
      <button v-perm="'email:send'" class="compose-bar" type="button" @click="openCompose">
        <Icon icon="lucide:square-pen" width="22" height="22" />
        <span>{{ $t('compose') }}</span><kbd class="cm-kbd">C</kbd>
      </button>
      <el-menu :collapse="false" style="margin-top: 6px">
        <el-menu-item @click="router.push({name: 'email'})" index="email"
                      :class="route.meta.name === 'email' ? 'choose-item' : ''">
          <Icon icon="lucide:inbox" width="20" height="20" />
          <span class="menu-name" style="margin-left: 16px">{{$t('inbox')}}</span>
        </el-menu-item>
        <el-menu-item @click="router.push({name: 'send'})" index="send" v-perm="'email:send'"
                      :class="route.meta.name === 'send' ? 'choose-item' : ''">
          <Icon icon="lucide:send" width="20" height="20" />
          <span class="menu-name" style="margin-left: 16px">{{$t('sentBox')}}</span>
        </el-menu-item>
        <el-menu-item @click="router.push({name: 'draft'})" index="draft" v-perm="'email:send'"
                      :class="route.meta.name === 'draft' ? 'choose-item' : ''">
          <Icon icon="lucide:file-text" width="19" height="19" />
          <span class="menu-name" style="margin-left: 17px">{{$t('drafts')}}</span>
        </el-menu-item>
        <el-menu-item @click="router.push({name: 'star'})" index="star"
                      :class="route.meta.name === 'star' ? 'choose-item' : ''">
          <Icon icon="lucide:star" width="20" height="20" />
          <span class="menu-name" style="margin-left: 16px">{{$t('starBox')}}</span>
        </el-menu-item>
        <el-menu-item @click="router.push({name: 'snoozed'})" index="snoozed"
                      :class="route.meta.name === 'snoozed' ? 'choose-item' : ''">
          <Icon icon="lucide:clock" width="20" height="20" />
          <span class="menu-name" style="margin-left: 16px">{{$t('snoozed')}}</span>
        </el-menu-item>
        <el-menu-item @click="router.push({name: 'archive'})" index="archive"
                      :class="route.meta.name === 'archive' ? 'choose-item' : ''">
          <Icon icon="lucide:archive" width="20" height="20" />
          <span class="menu-name" style="margin-left: 16px">{{$t('archived')}}</span>
        </el-menu-item>
        <el-menu-item @click="router.push({name: 'contact'})" index="contact"
                      :class="route.meta.name === 'contact' ? 'choose-item' : ''">
          <Icon icon="lucide:contact-round" width="20" height="20" />
          <span class="menu-name" style="margin-left: 16px">{{$t('contacts')}}</span>
        </el-menu-item>
        <el-menu-item @click="router.push({name: 'spam'})" index="spam"
                      :class="route.meta.name === 'spam' ? 'choose-item' : ''">
          <Icon icon="lucide:shield-alert" width="20" height="20" />
          <span class="menu-name" style="margin-left: 16px">{{$t('spamBox')}}</span>
        </el-menu-item>
        <el-menu-item @click="router.push({name: 'recycle'})" index="recycle"
                      :class="route.meta.name === 'recycle' ? 'choose-item' : ''">
          <Icon icon="lucide:trash-2" width="20" height="20" />
          <span class="menu-name" style="margin-left: 16px">{{$t('recycleBin')}}</span>
        </el-menu-item>
        <div class="manage-title">
          <div>{{$t('manage')}}</div>
        </div>
        <el-menu-item @click="router.push({name: 'noone'})" index="noone" v-perm="'all-email:query'"
                      :class="route.meta.name === 'noone' ? 'choose-item' : ''">
          <Icon icon="lucide:mail-question" width="20" height="20" />
          <span class="menu-name" style="margin-left: 16px">{{$t('noRecipientTitle')}}</span>
        </el-menu-item>
        <el-menu-item @click="router.push({name: 'rules'})" index="rules"
                      :class="route.meta.name === 'rules' ? 'choose-item' : ''">
          <Icon icon="lucide:filter" width="20" height="20" />
          <span class="menu-name" style="margin-left: 16px">{{$t('rules')}}</span>
        </el-menu-item>
        <el-menu-item @click="router.push({name: 'analysis'})" index="analysis" v-perm="'analysis:query'"
                      :class="route.meta.name === 'analysis' ? 'choose-item' : ''">
          <Icon icon="lucide:chart-pie" width="24" height="24" />
          <span class="menu-name" style="margin-left: 13px">{{$t('analytics')}}</span>
        </el-menu-item>
        <el-menu-item @click="router.push({name: 'setting'})" index="setting"
                      :class="route.meta.name === 'setting' ? 'choose-item' : ''">
          <Icon icon="lucide:settings" width="20" height="20" />
          <span class="menu-name" style="margin-left: 16px">{{$t('settings')}}</span>
        </el-menu-item>
        <el-menu-item @click="router.push({name: 'sys-setting'})" index="sys-setting" v-perm="['setting:query','user:query','role:query','reg-key:query']"
                      :class="route.meta.name === 'sys-setting' ? 'choose-item' : ''">
          <Icon icon="lucide:sliders-horizontal" width="18" height="18" style="margin-left: 2px" />
          <span class="menu-name" style="margin-left: 17px">{{$t('SystemSettings')}}</span>
        </el-menu-item>
      </el-menu>
      <button class="cm-collapse-btn" type="button" @click="uiStore.asideCollapsed = !uiStore.asideCollapsed">
        <Icon :icon="uiStore.asideCollapsed ? 'lucide:chevrons-right' : 'lucide:chevrons-left'" width="18" height="18" />
        <span>{{ uiStore.asideCollapsed ? $t('expandNav') : $t('collapseNav') }}</span>
      </button>
    </div>
  </el-scrollbar>
</template>

<script setup>
import router from "@/router/index.js";
import {computed, onMounted, ref, watch} from "vue";
import { useRoute } from "vue-router";
import {Icon} from "@iconify/vue";
import {useSettingStore} from "@/store/setting.js";
import {useUiStore} from "@/store/ui.js";
import {useUserStore} from "@/store/user.js";
import {useAccountStore} from "@/store/account.js";
import {accountList, accountSetDefault} from "@/request/account.js";
import {useI18n} from "vue-i18n";
import CmLogo from "@/components/logo/index.vue";
import {THEME_PAIRS} from "@/theme/themes.js";
import {logout} from "@/request/login.js";
import {hasPerm} from "@/perm/perm.js";

const settingStore = useSettingStore();
const uiStore = useUiStore();
const userStore = useUserStore();
const accountStore = useAccountStore();
const {t} = useI18n();
const selectedAccount = ref('all');
let lastLightTheme = (uiStore.dark || uiStore.theme === 'system') ? 'notion' : uiStore.theme;
const userInitial = computed(() => (userStore.user.name || userStore.user.email || 'U').trim().charAt(0).toUpperCase());
const userDropdownRef = ref(null);
const userCardVisible = ref(false);
const logoutLoading = ref(false);
const accountCount = computed(() => userStore.user.role.accountCount);
const sendType = computed(() => {
  if (settingStore.settings.send === 1) return t('disabled');
  if (!hasPerm('email:send')) return t('unauthorized');
  if (userStore.user.role.sendType === 'ban') return t('sendBanned');
  if (userStore.user.role.sendType === 'internal') return t('sendInternal');
  if (!userStore.user.role.sendCount) return t('unlimited');
  if (userStore.user.role.sendType === 'day') return t('daily');
  if (userStore.user.role.sendType === 'count') return t('total');
});
const sendCount = computed(() => {
  if (!hasPerm('email:send') || settingStore.settings.send === 1) return null;
  if (['ban', 'internal'].includes(userStore.user.role.sendType)) return null;
  if (!userStore.user.role.sendCount) return null;
  return userStore.user.sendCount + '/' + userStore.user.role.sendCount;
});

async function copyEmail(email) {
  try {
    await navigator.clipboard.writeText(email);
    ElMessage({message: t('copySuccessMsg'), type: 'success', plain: true});
  } catch (err) {
    console.error(`${t('copyFailMsg')}:`, err);
    ElMessage({message: t('copyFailMsg'), type: 'error', plain: true});
  }
}

function clickLogout() {
  logoutLoading.value = true;
  logout().then(() => {
    localStorage.removeItem('token');
    router.replace('/login');
  }).finally(() => {
    logoutLoading.value = false;
  });
}
// 全部收取时下拉显示默认显示邮箱（用户在用户邮箱弹窗设置，未设回落主邮箱），选中单个账号时显示该邮箱
const defaultAccount = computed(() =>
  accountStore.accounts.find(a => a.isDefault) || userStore.user.defaultAccount || null);
const defaultMailbox = computed(() => defaultAccount.value?.email || userStore.user.email || accountStore.accounts[0]?.email || t('allMailboxes'));

async function loadAccounts() {
  try {
    const list = await accountList(0, 100, null);
    accountStore.accounts = Array.isArray(list) ? list : (list?.list || []);
    // 全收模式下当前账号跟随默认显示邮箱（写信默认发件人随之），手动切换单账号时不覆盖
    if (selectedAccount.value === 'all' && defaultAccount.value) {
      accountStore.currentAccountId = defaultAccount.value.accountId;
      accountStore.currentAccount = {...defaultAccount.value, allReceive: 1};
    }
  } catch (e) { console.error(e); }
}
onMounted(() => { loadAccounts(); });
watch(() => userStore.refreshList, loadAccounts);

// 下拉每行「设为默认」（默认行只显示徽标）；设后左上角显示、用户列表、
// 个人设置邮箱即时同步（乐观更新 + refreshUserInfo/refreshList 与服务端对齐）。
// 原置顶图钉入口已去除（后端 pinned 字段保留不展示）。
async function setDefaultAccount(acc) {
  if (acc.isDefault) return;
  await accountSetDefault(acc.accountId);
  accountStore.accounts.forEach(a => { a.isDefault = a.accountId === acc.accountId ? 1 : 0; });
  userStore.user.defaultAccount = {...(userStore.user.defaultAccount || {}), accountId: acc.accountId, email: acc.email};
  userStore.user.email = acc.email; // 默认=主邮箱同步
  if (selectedAccount.value === 'all') {
    accountStore.currentAccountId = acc.accountId;
    accountStore.currentAccount = {...acc, allReceive: 1};
  }
  userStore.refreshUserInfo();
  userStore.refreshList++;
  ElMessage({message: t('defaultAccountSetMsg'), type: 'success', plain: true});
}

function onAccountChange(value) {
  if (value === 'all') {
    const primary = defaultAccount.value || accountStore.accounts[0] || userStore.user.account || {};
    accountStore.currentAccountId = primary.accountId || accountStore.currentAccountId;
    accountStore.currentAccount = {...primary, allReceive: 1};
  } else {
    const acc = accountStore.accounts.find(a => a.accountId === value);
    if (!acc) return;
    accountStore.currentAccountId = acc.accountId;
    accountStore.currentAccount = {...acc, allReceive: 0};
  }
  accountStore.filterVersion++;
}


function toggleDark() {
  // 纸面/Obsidian/Notion 同家族浅深互切；无配对浅色（Gmail/iCloud）切 Notion 暖纸深色、再切回上次浅色
  const paired = THEME_PAIRS[uiStore.theme];
  if (paired) {
    uiStore.setTheme(paired);
  } else if (uiStore.dark) {
    uiStore.setTheme(lastLightTheme || 'notion');
  } else {
    lastLightTheme = uiStore.theme === 'system' ? 'notion' : uiStore.theme;
    uiStore.setTheme('notion-dark');
  }
}
const route = useRoute();
const titleUsesDisplayFont = computed(() => !/\p{Script=Han}/u.test(settingStore.settings.title || ''))

function openCompose() {
  uiStore.writerRef.open()
}

</script>

<style lang="scss" scoped>

@font-face {
  font-family: "BAHAMASB";
  src: url("/fonts/BAHAMASB.woff") format("woff");
  font-weight: normal;
  font-style: normal;
  font-display: swap;
}

.title {
  margin: 10px 6px;
  height: 45px;
  border-radius: var(--cm-radius-md);
  display: flex;
  position: relative;
  font-size: 18px;
  font-weight: 600;
  align-items: center;
  justify-content: flex-start;
  gap: 10px;
  color: var(--aside-text);
  transition: all 0.3s ease;
  max-width: 100%;
  padding: 0 10px;
  > div {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    max-width: calc(100% - 20px - 32px - 5px);
  }

  .logo {
    width: 36px;
    height: 36px;
    flex-shrink: 0;
    object-fit: contain;
  }

  .user-right-icon {
    align-self: center;
    position: absolute;
    font-size: 12px;
    right: 8px;
    color: var(--aside-text);
  }

}

.title.title-display {
  font-family: "BAHAMASB", Inter, "Helvetica Neue", Helvetica, sans-serif;
  font-size: 22px;
  font-weight: normal;
}

.compose-bar {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: calc(100% - 24px);
  height: 42px;
  margin-right: 12px;
  margin-left: 12px;
  margin-bottom: 15px;
  border: 0;
  border-radius: var(--cm-radius-md);
  background: var(--compose-background);
  color: var(--compose-text);
  font-family: inherit;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;

  &:hover {
    filter: brightness(1.08);
  }

  @media (max-width: 767px) {
    display: none;
  }
}

.manage-title {
  margin-top: 12px;
  padding-left: 20px;
  color: var(--aside-text);
}

.el-menu-item {
  margin: 3px 12px !important;
  border-radius: var(--cm-radius-md);
  color: var(--aside-text) !important;
  height: 36px;
  padding: 10px !important;
}

.choose-item {
  font-weight: 400;
  background: var(--aside-menu-active-background) !important;
  backdrop-filter: blur(4px);
}

@media (hover: hover) {
  .el-menu-item:hover {
    background: var(--aside-hover-background) !important;
  }
}

.menu-name {
  user-select: none;
}


:deep(.el-scrollbar__wrap--hidden-default ) {
  background: var(--aside-backgound) !important;
}

:deep(.el-menu-item) {
  background: var(--aside-backgound);
}

:deep(.el-menu) {
  background: var(--aside-backgound);
}

.el-menu {
  border-right: 0;
  width: 100%;
}

:deep(.el-divider__text) {
  background: var(--aside-backgound);
  color: var(--aside-text);
}

.scroll {

}

.cm-acc-option { display: flex; align-items: center; gap: 8px; width: 100%; }
.cm-acc-email { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.cm-acc-set-default {
  border: 0; background: transparent; cursor: pointer; flex-shrink: 0;
  color: var(--el-color-primary); font-size: 12px; padding: 2px 4px;
  opacity: 0; transition: opacity .15s;
}
.el-select-dropdown__item:hover .cm-acc-set-default,
.cm-acc-set-default:focus-visible { opacity: 1; }
.cm-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-right: 16px;
}
.cm-group-add {
  border: 0;
  background: transparent;
  cursor: pointer;
  color: inherit;
  opacity: .7;
  padding: 2px;
  display: inline-flex;
}
.cm-group-add:hover { opacity: 1; }
.cm-nav-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cm-nav-count {
  font-size: 11px;
  opacity: .6;
  margin-right: 4px;
}
.cm-nav-more {
  display: inline-flex;
  opacity: 0;
  padding: 2px;
}
.el-menu-item:hover .cm-nav-more { opacity: .8; }
.cm-tag-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex-shrink: 0;
  margin-left: 5px;
}
</style>
