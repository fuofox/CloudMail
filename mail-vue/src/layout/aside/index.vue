<template>
  <el-scrollbar class="scroll cm-nav" :class="{ 'cm-nav-collapsed': uiStore.asideCollapsed }">
    <div>
      <div class="title" :class="{ 'title-display': titleUsesDisplayFont }">
        <img class="logo" :src="logoUrl" alt="" />
        <div>{{settingStore.settings.title}}</div>
      </div>
      <div class="cm-user-head">
        <div class="cm-user-avatar">{{ userInitial }}</div>
        <div class="cm-user-meta">
          <div class="cm-user-name">{{ userStore.user.name || userStore.user.email || settingStore.settings.title }}</div>
        </div>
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
              <button type="button" class="cm-acc-pin" :title="$t('pin')" @click.stop="pinAccount(acc)">
                <Icon icon="lucide:pin" width="14" height="14" />
              </button>
            </span>
          </el-option>
        </el-select>
      </div>
      <div class="cm-global-search">
        <Icon icon="lucide:search" width="16" height="16" class="cm-global-search-icon" />
        <input v-model="globalQuery" type="text" :placeholder="$t('globalSearchPlaceholder')"
               @keyup.enter="submitGlobalSearch" />
      </div>
      <button v-perm="'email:send'" class="compose-bar" type="button" @click="openCompose">
        <Icon icon="lucide:square-pen" width="22" height="22" />
        <span>{{ $t('compose') }}</span>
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
        <el-menu-item @click="router.push({name: 'archive'})" index="archive"
                      :class="route.meta.name === 'archive' ? 'choose-item' : ''">
          <Icon icon="lucide:archive" width="20" height="20" />
          <span class="menu-name" style="margin-left: 16px">{{$t('archived')}}</span>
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
        <el-menu-item @click="router.push({name: 'snoozed'})" index="snoozed"
                      :class="route.meta.name === 'snoozed' ? 'choose-item' : ''">
          <Icon icon="lucide:clock" width="20" height="20" />
          <span class="menu-name" style="margin-left: 16px">{{$t('snoozed')}}</span>
        </el-menu-item>
        <el-menu-item @click="router.push({name: 'rules'})" index="rules"
                      :class="route.meta.name === 'rules' ? 'choose-item' : ''">
          <Icon icon="lucide:filter" width="20" height="20" />
          <span class="menu-name" style="margin-left: 16px">{{$t('rules')}}</span>
        </el-menu-item>
        <el-menu-item @click="router.push({name: 'contact'})" index="contact"
                      :class="route.meta.name === 'contact' ? 'choose-item' : ''">
          <Icon icon="lucide:contact-round" width="20" height="20" />
          <span class="menu-name" style="margin-left: 16px">{{$t('contacts')}}</span>
        </el-menu-item>
        <el-menu-item @click="router.push({name: 'setting'})" index="setting"
                      :class="route.meta.name === 'setting' ? 'choose-item' : ''">
          <Icon icon="lucide:settings" width="20" height="20" />
          <span class="menu-name" style="margin-left: 16px">{{$t('settings')}}</span>
        </el-menu-item>
        <div class="manage-title cm-group-title cm-group-head">
          <div>{{ $t('folders') }}</div>
          <button class="cm-group-add" type="button" :title="$t('newFolder')" @click.stop="createFolder">
            <Icon icon="lucide:plus" width="16" height="16" />
          </button>
        </div>
        <el-menu-item v-for="f in organizeStore.folders" :key="'folder-' + f.folderId"
                      @click="router.push({name: 'custom-folder', params: {id: f.folderId}})"
                      :index="'folder-' + f.folderId"
                      :class="route.name === 'custom-folder' && Number(route.params.id) === f.folderId ? 'choose-item' : ''">
          <Icon icon="lucide:folder" width="20" height="20" />
          <span class="menu-name cm-nav-label" style="margin-left: 16px">{{ f.name }}</span>
          <span class="cm-nav-count" v-if="f.unreadTotal">{{ f.unreadTotal }}</span>
          <el-dropdown trigger="click" @click.stop>
            <span class="cm-nav-more" @click.stop><Icon icon="lucide:ellipsis" width="16" height="16" /></span>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item @click="renameFolder(f)">{{ $t('rename') }}</el-dropdown-item>
                <el-dropdown-item @click="removeFolder(f)">{{ $t('delete') }}</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </el-menu-item>
        <div class="manage-title cm-group-title cm-group-head">
          <div>{{ $t('tags') }}</div>
          <button class="cm-group-add" type="button" :title="$t('newTag')" @click.stop="createTag">
            <Icon icon="lucide:plus" width="16" height="16" />
          </button>
        </div>
        <el-menu-item v-for="tg in organizeStore.tags" :key="'tag-' + tg.tagId"
                      @click="router.push({name: 'tag-list', params: {id: tg.tagId}})"
                      :index="'tag-' + tg.tagId"
                      :class="route.name === 'tag-list' && Number(route.params.id) === tg.tagId ? 'choose-item' : ''">
          <span class="cm-tag-dot" :style="{background: tg.color}"></span>
          <span class="menu-name cm-nav-label" style="margin-left: 12px">{{ tg.name }}</span>
          <span class="cm-nav-count" v-if="tg.total">{{ tg.total }}</span>
          <el-dropdown trigger="click" @click.stop>
            <span class="cm-nav-more" @click.stop><Icon icon="lucide:ellipsis" width="16" height="16" /></span>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item @click="renameTag(tg)">{{ $t('rename') }}</el-dropdown-item>
                <el-dropdown-item @click="removeTag(tg)">{{ $t('delete') }}</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </el-menu-item>
        <div class="manage-title" v-perm="['all-email:query','user:query','role:query','setting:query','analysis:query','reg-key:query']">
          <div>{{$t('manage')}}</div>
        </div>
        <el-menu-item @click="router.push({name: 'analysis'})" index="analysis" v-perm="'analysis:query'"
                      :class="route.meta.name === 'analysis' ? 'choose-item' : ''">
          <Icon icon="lucide:chart-pie" width="24" height="24" />
          <span class="menu-name" style="margin-left: 13px">{{$t('analytics')}}</span>
        </el-menu-item>
        <el-menu-item @click="router.push({name: 'all-email'})" index="all-email" v-perm="'all-email:query'"
                      :class="route.meta.name === 'all-email' ? 'choose-item' : ''">
          <Icon icon="lucide:mails" width="22" height="22" />
          <span class="menu-name" style="margin-left: 15px">{{$t('allMail')}}</span>
        </el-menu-item>
        <el-menu-item @click="router.push({name: 'noone'})" index="noone" v-perm="'all-email:query'"
                      :class="route.meta.name === 'noone' ? 'choose-item' : ''">
          <Icon icon="lucide:mail-question" width="20" height="20" />
          <span class="menu-name" style="margin-left: 16px">{{$t('noRecipientTitle')}}</span>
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
import {accountList, accountSetAsTop} from "@/request/account.js";
import {useOrganizeStore} from "@/store/organize.js";
import {folderAdd, folderUpdate, folderDelete, tagAdd, tagUpdate, tagDelete} from "@/request/organize.js";
import {useI18n} from "vue-i18n";

const settingStore = useSettingStore();
const uiStore = useUiStore();
const userStore = useUserStore();
const accountStore = useAccountStore();
const organizeStore = useOrganizeStore();
const {t} = useI18n();
const selectedAccount = ref('all');
let lastLightTheme = (uiStore.dark || uiStore.theme === 'system') ? 'linear' : uiStore.theme;
const userInitial = computed(() => (userStore.user.name || userStore.user.email || 'U').trim().charAt(0).toUpperCase());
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
onMounted(() => { loadAccounts(); organizeStore.load(); });
watch(() => userStore.refreshList, loadAccounts);

// 红尘整合第3批：全局搜索（跨账号）+ 账号图钉置顶
const globalQuery = ref('');
function submitGlobalSearch() {
  const q = globalQuery.value.trim();
  if (!q) return;
  router.push({name: 'search', query: {q}});
}
async function pinAccount(acc) {
  await accountSetAsTop(acc.accountId);
  await loadAccounts();
  ElMessage({message: t('pinnedMsg'), type: 'success', plain: true});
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
  if (uiStore.dark) {
    uiStore.setTheme(lastLightTheme || 'linear');
  } else {
    lastLightTheme = uiStore.theme === 'system' ? 'linear' : uiStore.theme;
    uiStore.setTheme('dark');
  }
}
const route = useRoute();
const logoUrl = `${import.meta.env.BASE_URL}mail.png`
const titleUsesDisplayFont = computed(() => !/\p{Script=Han}/u.test(settingStore.settings.title || ''))

function openCompose() {
  uiStore.writerRef.open()
}

// fork 新增（第二批）：文件夹/标签新建、重命名、删除
async function promptName(title, value = '') {
  const {value: name} = await ElMessageBox.prompt('', title, {
    inputValue: value,
    inputValidator: v => !!v?.trim(),
  });
  return name.trim();
}
async function createFolder() {
  const name = await promptName(t('newFolder'));
  const folder = await folderAdd(name);
  await organizeStore.refresh();
  router.push({name: 'custom-folder', params: {id: folder.folderId}});
}
async function renameFolder(f) {
  const name = await promptName(t('rename'), f.name);
  await folderUpdate(f.folderId, name, f.sort);
  await organizeStore.refresh();
}
async function removeFolder(f) {
  await ElMessageBox.confirm(t('deleteFolderConfirm', {name: f.name}), {type: 'warning'});
  await folderDelete(f.folderId);
  await organizeStore.refresh();
  ElMessage({message: t('folderDeletedMsg'), type: 'success', plain: true});
  if (route.name === 'custom-folder' && Number(route.params.id) === f.folderId) router.push({name: 'email'});
}
async function createTag() {
  const name = await promptName(t('newTag'));
  const tag = await tagAdd(name);
  await organizeStore.refresh();
  router.push({name: 'tag-list', params: {id: tag.tagId}});
}
async function renameTag(tg) {
  const name = await promptName(t('rename'), tg.name);
  await tagUpdate(tg.tagId, name, tg.color, tg.sort);
  await organizeStore.refresh();
}
async function removeTag(tg) {
  await ElMessageBox.confirm(t('deleteTagConfirm', {name: tg.name}), {type: 'warning'});
  await tagDelete(tg.tagId);
  await organizeStore.refresh();
  ElMessage({message: t('tagDeletedMsg'), type: 'success', plain: true});
  if (route.name === 'tag-list' && Number(route.params.id) === tg.tagId) router.push({name: 'email'});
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
  border-radius: 6px;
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
  border-radius: 8px;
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
  border-radius: var(--cm-radius);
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

.cm-global-search {
  display: flex; align-items: center; gap: 6px;
  margin: 0 12px 12px; padding: 0 10px; height: 34px;
  border: 1px solid var(--el-border-color); border-radius: 8px;
  color: var(--aside-text);
}
.cm-global-search input {
  flex: 1; min-width: 0; border: 0; outline: 0; background: transparent;
  color: inherit; font-family: inherit; font-size: 13px;
}
.cm-global-search-icon { opacity: .6; flex-shrink: 0; }
.cm-acc-option { display: flex; align-items: center; gap: 8px; width: 100%; }
.cm-acc-email { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.cm-acc-pin {
  border: 0; background: transparent; cursor: pointer; color: inherit;
  opacity: .45; display: inline-flex; padding: 2px; flex-shrink: 0;
}
.cm-acc-pin:hover { opacity: 1; }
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
