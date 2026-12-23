<template>
  <div ref="containerRef" class="email-container" :class="{ 'cm-narrow': isNarrow }">
    <div class="cm-masthead"><span>{{ mastheadDate }}</span><span class="cm-masthead-count" v-if="total">{{ $t('emailCount', {total: total}) }}</span></div>
    <div class="header-actions">
      <el-checkbox
          v-model="checkAll"
          :indeterminate="isIndeterminate"
          :disabled="!emailList.length || loading"
          @change="handleCheckAllChange"
      >
      </el-checkbox>
      <div class="header-left" :style="'padding-left:' + actionLeft">

        <Icon class="icon reload" icon="lucide:refresh-cw" width="18" height="18" @click="refresh"/>
        <slot name="first"></slot>
        <Icon class="icon" icon="lucide:undo-2" width="19" height="19" :title="$t('recycleRestore')"
              v-if="props.type === 'recycle' && getSelectedMailsIds().length > 0"
              @click="handleRecycleRestore(getSelectedMailsIds())"/>
        <Icon v-perm="'email:delete'" class="icon delete" icon="lucide:trash-2" width="16" height="16"
              :title="props.type === 'recycle' ? $t('recycleDelete') : $t('delete')"
              v-if="getSelectedMailsIds().length > 0"
              @click="handleDelete"/>
        <Icon v-perm="'email:delete'" class="icon delete" icon="lucide:mail-open" width="21" height="21"
              v-if="getSelectedMailsIds().length > 0 && showUnread"
              @click="handleRead"/>
        <Icon class="icon" icon="lucide:mail" width="20" height="20" :title="$t('markAsUnread')"
              v-if="getSelectedMailsIds().length > 0 && ['email','archive','spam','snoozed','custom-folder','tag'].includes(props.type)"
              @click="handleUnread"/>
        <Icon class="icon" icon="lucide:clock" width="19" height="19" :title="$t('snooze')"
              v-if="getSelectedMailsIds().length > 0 && ['email','archive','spam','snoozed','custom-folder','tag'].includes(props.type)"
              @click="openSnooze(getSelectedMailsIds())"/>
        <Icon class="icon" :icon="props.type === 'archive' ? 'lucide:inbox' : 'lucide:archive'" width="19" height="19"
              :title="props.type === 'archive' ? $t('moveToInbox') : $t('moveToArchive')"
              v-if="getSelectedMailsIds().length > 0 && ['email','archive','spam','snoozed','custom-folder','tag'].includes(props.type)"
              @click="handleMove(props.type === 'archive' ? 0 : 1)"/>
        <Icon class="icon" :icon="props.type === 'spam' ? 'lucide:inbox' : 'lucide:shield-alert'" width="19" height="19"
              :title="props.type === 'spam' ? $t('notSpam') : $t('moveToSpam')"
              v-if="getSelectedMailsIds().length > 0 && ['email','archive','spam','snoozed','custom-folder','tag'].includes(props.type)"
              @click="handleMove(props.type === 'spam' ? 0 : 2)"/>
        <el-dropdown trigger="click" v-if="getSelectedMailsIds().length > 0 && ['email','archive','spam','snoozed','custom-folder','tag'].includes(props.type) && organizeStore.folders.length">
          <Icon class="icon" icon="lucide:folder-input" width="20" height="20" :title="$t('moveToFolder')"/>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item v-for="f in organizeStore.folders" :key="f.folderId" @click="handleMoveToFolder(f.folderId)">{{ f.name }}</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <el-dropdown trigger="click" v-if="getSelectedMailsIds().length > 0 && ['email','archive','spam','snoozed','custom-folder','tag'].includes(props.type) && organizeStore.tags.length">
          <Icon class="icon" icon="lucide:tag" width="19" height="19" :title="$t('tags')"/>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item v-for="tg in organizeStore.tags" :key="tg.tagId" @click="handleTag(tg.tagId)">
                <span class="cm-tag-dot" :style="{background: tg.color}"></span>{{ tg.name }}
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>

      <div class="header-right">
        <span class="email-count" v-if="total">{{ $t('emailCount', {total: total}) }}</span>
        <button v-if="props.type !== 'draft'" type="button" class="cm-sort-btn"
                :title="emailStore.listOrder === 'asc' ? $t('sortOldest') : $t('sortNewest')"
                @click="toggleSort">
          <Icon :icon="emailStore.listOrder === 'asc' ? 'lucide:arrow-up-narrow-wide' : 'lucide:arrow-down-wide-narrow'" width="18" height="18"/>
        </button>
      </div>
    </div>
    <div class="cm-list-tabs" v-if="['email','archive','spam','snoozed','custom-folder','tag'].includes(props.type)">
      <button type="button" :class="{ active: listTab === 'all' }" @click="listTab = 'all'">{{ $t('all') }}</button>
      <button type="button" :class="{ active: listTab === 'unread' }" @click="listTab = 'unread'">{{ $t('unreadTab') }}</button>
    </div>
    <div class="cm-list-tabs" v-if="props.type === 'all-email'">
      <button type="button" :class="{ active: directionTab === 'receive' }" @click="emit('direction-change', 'receive')">{{ $t('receivedTab') }}</button>
      <button type="button" :class="{ active: directionTab === 'send' }" @click="emit('direction-change', 'send')">{{ $t('sentTab') }}</button>
    </div>

    <div ref="scroll" class="scroll">
      <UseVirtualList ref="scrollbarRef"
                        @scroll="onScroll"
                        :list="list"
                        :options="{ itemHeight: itemHeight, overscan: 15 }"
                        class="virtual"
                        style="height: 100%"
                        v-if="!loading && emailList.length > 0"
                        :key="keyCount"
        >
          <template #default="{ data: item, index }" >
            <div :class="['email-row', props.type, { 'right-checked': item.rightChecked, 'cm-row-selected': emailStore.splitOpen && emailStore.contentData.email?.emailId === item.emailId }]"
                 :data-checked="item.checked"
                 @click="jumpDetails(item)"
                 v-if="!item.expand"
                 :key="item.emailId"
                 @contextmenu="handleContextmenu($event, item)"
            >
              <el-checkbox :class=" props.type === 'all-email' ? 'all-email-checkbox' : 'checkbox'"
                           v-model="item.checked"
                           :disabled="!item.checked && isSelectMax"
                           @click.stop></el-checkbox>
              <div @click.stop="starChange(item)" class="pc-star" v-if="showStar">
                <Icon class="cm-star-on" v-if="item.isStar" icon="lucide:star-filled" width="20" height="20"/>
                <Icon v-else icon="lucide:star" width="18" height="18"/>
              </div>
              <div v-if="!showStar"></div>
              <div class="cm-sender-avatar" aria-hidden="true">{{ senderInitial(item) }}</div>
              <!-- 预览改版（Jeremy 2026-12-23 截图反馈）：去除名称行，只保留标题 + 内容简要两行，
                   徽标/盾标/验证码/标签进简要行或标题行尾，时间右上角，避免窄中间栏重叠挤压 -->
              <div class="title cm-preview-main">
                <div class="cm-preview-subject" :style="(item.unread === EmailUnreadEnum.UNREAD && showUnread) ? 'font-weight: bold' : ''">
                  <span class="unread" v-if="item.unread === EmailUnreadEnum.UNREAD && showUnread"></span>
                  <span class="email-status" v-if="showStatus && item.statusIcon">
                    <el-tooltip effect="dark" :content="item.statusIcon.content">
                      <Icon :icon="item.statusIcon.icon" :style="`color: ${item.statusIcon.color}`" width="17" height="17"/>
                    </el-tooltip>
                  </span>
                  <span class="subject-text">
                    <slot name="subject" :email="item"><span v-html="item.subjectHtml"></span></slot>
                  </span>
                  <Icon class="cm-star-on cm-preview-star" v-if="item.isStar" icon="lucide:star-filled" width="16" height="16"/>
                  <span v-if="item.type === 0 && authAssessed(item)" class="cm-auth-badge"
                        :class="'cm-auth-' + riskLevel(item)"
                        :title="$t('authVerified', {count: authPassCount(item)}) + ' · ' + $t('authRisk', {score: item.riskScore})">
                    <Icon :icon="riskLevel(item) === 'low' ? 'lucide:shield-check' : 'lucide:shield-alert'" width="15" height="15"/>
                  </span>
                </div>
                <div class="cm-preview-snippet">
                  <span v-if="['all-email','search','noone','recycle'].includes(props.type)" class="cm-source-chip" :class="'cm-source-' + sourceKind(item)">{{ sourceLabel(item) }}</span>
                  <span v-if="props.type === 'search' && item.accountEmail" class="cm-source-chip cm-chip-ellipsis">{{ item.accountEmail }}</span>
                  <span v-if="props.type === 'noone' && item.toEmail" class="cm-source-chip cm-chip-ellipsis">{{ item.toEmail }}</span>
                  <span v-if="showUserInfo && item.ownerInfoHtml" class="cm-source-chip cm-chip-ellipsis" v-html="item.ownerInfoHtml"></span>
                  <span v-if="item.code" class="code-tag" @click.stop="copyCode(item.code)">[{{ t('codeLabel') }}{{ item.code }}]</span>
                  <span v-if="item.verifyLink" class="code-tag cm-verify-link-chip" :title="item.verifyLink"
                        @click.stop="copyCode(item.verifyLink)">[{{ t('verifyLinkLabel') }}]</span>
                  <span v-for="tg in (item.tags || [])" :key="tg.tagId" class="cm-tag-chip" :style="{borderColor: tg.color, color: tg.color}">{{ tg.name }}</span>
                  <span v-if="item.snoozeUntil && item.snoozeUntil > Date.now()" class="cm-snooze-chip"
                        :title="$t('snoozeUntil', {time: formatSnooze(item.snoozeUntil)})">
                    <Icon icon="lucide:clock" width="13" height="13"/>{{ formatSnooze(item.snoozeUntil) }}
                  </span>
                  <span v-if="props.type === 'recycle' && item.recycleRemainText" class="cm-source-chip cm-source-recycle">{{ item.recycleRemainText }}</span>
                  <span v-if="item.type === 1 && item.sendProvider" class="cm-source-chip" :title="$t('sendVia', {provider: providerLabel(item.sendProvider)})">{{ providerLabel(item.sendProvider) }}</span>
                  <span class="email-content" v-html="item.listHtml"></span>
                </div>
              </div>
              <div class="email-right">
                <span class="email-time" :style="(item.unread === EmailUnreadEnum.UNREAD && showUnread) ? 'font-weight: bold' : ''">{{ item.formatCreateTime }}</span>
              </div>
            </div>
            <skeletonBlock v-else-if="item.expand === 'loading'"
                           :rows="1"
                           :showStar="showStar"
                           :accountShow="accountShow"
                           :showStatus="showStatus"
                           :showUserInfo="showUserInfo"
                           :type="type"/>
            <div class="noLoading" v-else-if="item.expand === 'noMoreData'">
              <div>{{ $t('noMoreData') }}</div>
            </div>
          </template>
        </UseVirtualList>
      <skeletonBlock v-if="firstLoad && showFirstLoading"
                       :rows="20"
                       :showStar="showStar"
                       :accountShow="accountShow"
                       :showStatus="showStatus"
                       :showUserInfo="showUserInfo"
                       :type="type"/>
      <skeletonBlock v-if="loading"
                       :rows="skeletonRows"
                       :showStar="showStar"
                       :accountShow="accountShow"
                       :showStatus="showStatus"
                       :showUserInfo="showUserInfo"
                       :type="type"/>
      <div class="empty" v-if="noLoading && emailList.length === 0 && !loading">
        <el-empty :image-size="isMobile ? 120 : null" :description="$t('noMessagesFound')"/>
      </div>
    </div>
    <el-dropdown
        ref="dropdownRef"
        @visible-change="visibleChange"
        :virtual-ref="triggerRef"
        :show-arrow="false"
        :popper-options="{
      modifiers: [{ name: 'offset', options: { offset: [0, 0] } }],
    }"
        virtual-triggering
        trigger="contextmenu"
        placement="bottom-start"
    >
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item v-if="rightClickEmail.code" @click="copyCode(rightClickEmail.code)" >
            <template #default>
              <div class="right-dropdown-item">
                <Icon icon="lucide:copy" width="20" height="20" />
                <span>{{t('copyCode')}}</span>
              </div>
            </template>
          </el-dropdown-item>
          <el-dropdown-item v-if="['email','archive','spam','snoozed','custom-folder','tag'].includes(props.type)" @click="emailRead(rightClickEmail.emailId)" >
            <template #default>
              <div class="right-dropdown-item">
                <Icon icon="lucide:mail-open" width="20" height="20" />
                <span>{{t('markAsRead')}}</span>
              </div>
            </template>
          </el-dropdown-item>
          <el-dropdown-item v-if="['email','archive','spam','snoozed','custom-folder','tag'].includes(props.type)" @click="markUnread(rightClickEmail)">
            <template #default>
              <div class="right-dropdown-item">
                <Icon icon="lucide:mail" width="20" height="20" />
                <span>{{t('markAsUnread')}}</span>
              </div>
            </template>
          </el-dropdown-item>
          <el-dropdown-item v-if="['email','archive','spam','snoozed','custom-folder','tag','star'].includes(props.type) && rightClickEmail.type === 0" @click="openSnooze([rightClickEmail.emailId], !!rightClickEmail.snoozeUntil)">
            <template #default>
              <div class="right-dropdown-item">
                <Icon icon="lucide:clock" width="20" height="20" />
                <span>{{t('snooze')}}</span>
              </div>
            </template>
          </el-dropdown-item>
          <el-dropdown-item v-if="['email','archive','spam','snoozed','custom-folder','tag','star'].includes(props.type) && rightClickEmail.type === 0 && rightClickEmail.folder !== 1" @click="moveOne(rightClickEmail, 1)">
            <template #default>
              <div class="right-dropdown-item">
                <Icon icon="lucide:archive" width="20" height="20" />
                <span>{{t('moveToArchive')}}</span>
              </div>
            </template>
          </el-dropdown-item>
          <el-dropdown-item v-if="['archive','spam','snoozed','custom-folder','tag','star'].includes(props.type) && rightClickEmail.type === 0 && (rightClickEmail.folder !== 0 || rightClickEmail.customFolderId)" @click="moveOne(rightClickEmail, 0)">
            <template #default>
              <div class="right-dropdown-item">
                <Icon icon="lucide:inbox" width="20" height="20" />
                <span>{{t('moveToInbox')}}</span>
              </div>
            </template>
          </el-dropdown-item>
          <el-dropdown-item v-if="['email','archive','snoozed','custom-folder','tag','star'].includes(props.type) && rightClickEmail.type === 0 && rightClickEmail.folder !== 2" @click="moveOne(rightClickEmail, 2)">
            <template #default>
              <div class="right-dropdown-item">
                <Icon icon="lucide:shield-alert" width="20" height="20" />
                <span>{{t('moveToSpam')}}</span>
              </div>
            </template>
          </el-dropdown-item>
          <el-dropdown-item v-for="f in organizeStore.folders" :key="'mf-' + f.folderId"
                            v-if="['email','archive','spam','snoozed','custom-folder','tag','star'].includes(props.type) && rightClickEmail.type === 0 && rightClickEmail.customFolderId !== f.folderId"
                            @click="moveOneToFolder(rightClickEmail, f.folderId)">
            <template #default>
              <div class="right-dropdown-item">
                <Icon icon="lucide:folder-input" width="20" height="20" />
                <span>{{t('moveToFolder')}}：{{ f.name }}</span>
              </div>
            </template>
          </el-dropdown-item>
          <el-dropdown-item v-for="tg in organizeStore.tags" :key="'tg-' + tg.tagId"
                            v-if="['email','archive','spam','snoozed','custom-folder','tag','star'].includes(props.type)"
                            @click="toggleTag(rightClickEmail, tg)">
            <template #default>
              <div class="right-dropdown-item">
                <span class="cm-tag-dot" :style="{background: tg.color}"></span>
                <span>{{ tg.name }}</span>
                <Icon v-if="(rightClickEmail.tags || []).some(x => x.tagId === tg.tagId)" icon="lucide:check" width="16" height="16" />
              </div>
            </template>
          </el-dropdown-item>
          <el-dropdown-item v-if="['email','star','archive','spam','snoozed','custom-folder','tag'].includes(props.type)" @click="openReply(rightClickEmail)">
            <template #default>
              <div class="right-dropdown-item">
                <Icon icon="lucide:reply" width="19" height="19"  />
                <span>{{t('reply')}}</span>
              </div>
            </template>
          </el-dropdown-item>
          <el-dropdown-item v-if="['email','send', 'star','archive','spam','snoozed','custom-folder','tag'].includes(props.type)" @click="openForward(rightClickEmail)">
            <template #default>
              <div class="right-dropdown-item">
                <Icon icon="lucide:forward" width="19" height="19"  />
                <span>{{t('forward')}}</span>
              </div>
            </template>
          </el-dropdown-item>
          <el-dropdown-item v-if="['email','send', 'star','archive','spam','snoozed','custom-folder','tag'].includes(props.type)" @click="starChange(rightClickEmail)">
            <template #default>
              <div class="right-dropdown-item">
                <Icon icon="lucide:star" width="19" height="19"/>
                <span>{{t('star')}}</span>
              </div>
            </template>
          </el-dropdown-item>
          <el-dropdown-item v-if="props.type === 'all-email'" @click="handleSearch('user', rightClickEmail.userEmail)">
            <template #default>
              <div class="right-dropdown-item">
                <Icon icon="lucide:search" width="20" height="20" />
                <span>{{t('searchUser')}}</span>
              </div>
            </template>
          </el-dropdown-item>
          <el-dropdown-item v-if="props.type === 'all-email' " @click="handleSearch('account', rightClickEmail.toEmail)">
            <template #default>
              <div class="right-dropdown-item">
                <Icon icon="lucide:search" width="20" height="20" />
                <span>{{t('searchEmail')}}</span>
              </div>
            </template>
          </el-dropdown-item>
          <el-dropdown-item v-if="props.type === 'all-email' " @click="handleSearch('name', rightClickEmail.name)">
            <template #default>
              <div class="right-dropdown-item">
                <Icon icon="lucide:search" width="20" height="20" />
                <span>{{t('searchSender')}}</span>
              </div>
            </template>
          </el-dropdown-item>
          <el-dropdown-item v-if="props.type === 'spam' && rightClickEmail.sendEmail" @click="blockSender(rightClickEmail)">
            <template #default>
              <div class="right-dropdown-item">
                <Icon icon="lucide:ban" width="20" height="20" />
                <span>{{t('blockSender')}}</span>
              </div>
            </template>
          </el-dropdown-item>
          <el-dropdown-item v-if="props.type === 'recycle'" @click="handleRecycleRestore([rightClickEmail.emailId])">
            <template #default>
              <div class="right-dropdown-item">
                <Icon icon="lucide:undo-2" width="19" height="19" />
                <span>{{t('recycleRestore')}}</span>
              </div>
            </template>
          </el-dropdown-item>
          <el-dropdown-item @click="rightDelete(rightClickEmail.emailId)">
            <template #default>
              <div class="right-dropdown-item">
                <Icon icon="lucide:trash-2" width="16" height="20" style="margin-left: 1px;margin-right: 3px" />
                <span>{{props.type === 'recycle' ? t('recycleDelete') : t('delete')}}</span>
              </div>
            </template>
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
    <snoozePicker ref="snoozePickerRef" @pick="onSnoozePick" />
  </div>
</template>

<script setup>
import {Icon} from "@iconify/vue";
import skeletonBlock from "@/components/email-scroll/skeleton/index.vue"
import {computed, onActivated, reactive, ref, watch, nextTick, onMounted, onUnmounted } from "vue";
import {useEmailStore} from "@/store/email.js";
import {useUiStore} from "@/store/ui.js";
import {useSettingStore} from "@/store/setting.js";
import {sleep} from "@/utils/time-utils.js"
import {fromNow} from "@/utils/day.js";
import {useI18n} from "vue-i18n";
import {EmailUnreadEnum} from "@/enums/email-enum.js";
import { UseVirtualList } from '@vueuse/components'
import {emailUnread, emailMove, emailSnooze, recycleRestore} from "@/request/email.js";
import snoozePicker from "@/components/snooze-picker/index.vue";
import {authAssessed, authPassCount, riskLevel} from "@/utils/auth-badge.js";
import {emailMoveToFolder, emailSetTag, ruleList, ruleAdd} from "@/request/organize.js";
import {useOrganizeStore} from "@/store/organize.js";
import { useScroll } from '@vueuse/core'

const props = defineProps({
  getEmailList: Function,
  emailDelete: Function,
  emailRead: Function,
  starAdd: Function,
  starCancel: Function,
  cancelSuccess: Function,
  starSuccess: Function,
  actionLeft: {
    type: String,
    default: '0'
  },
  timeSort: {
    type: Number,
    default: 0,
  },
  showStatus: {
    type: Boolean,
    default: false
  },
  showAccountIcon: {
    type: Boolean,
    default: true,
  },
  showUserInfo: {
    type: Boolean,
    default: false
  },
  showStar: {
    type: Boolean,
    default: true
  },
  allowStar: {
    type: Boolean,
    default: true
  },
  type: {
    type: String,
    default: 'email'
  },
  showFirstLoading: {
    type: Boolean,
    default: true
  },
  showUnread: {
    type: Boolean,
    default: false
  },
  highlightText: {
    type: String,
    default: ''
  },
  directionTab: {
    type: String,
    default: 'receive'
  }
})

const emit = defineEmits(['jump', 'refresh-before', 'refresh-success', 'delete-draft', 'right-search', 'direction-change'])

const {t} = useI18n()
const settingStore = useSettingStore()
const uiStore = useUiStore();
const emailStore = useEmailStore();
const organizeStore = useOrganizeStore();
organizeStore.load();
const loading = ref(false);
const followLoading = ref(false);
const noLoading = ref(false);
const emailList = reactive([])
const expandList = reactive([])
const total = ref(0);
const mastheadDate = new Date().toLocaleDateString(undefined, {month: 'long', day: 'numeric', weekday: 'long'});
const checkAll = ref(false);
const isIndeterminate = ref(false);
const scroll = ref(null)
const firstLoad = ref(true)
let scrollTop = 0
const latestEmail = ref(null)
const scrollbarRef = ref(null)
// iPad can report a Mac platform when requesting desktop websites.
const isMacOS = /Mac/.test(navigator.platform) && navigator.maxTouchPoints <= 1
let reqLock = false
let isMobile = ref(innerWidth < 1367)
const containerRef = ref(null)
const containerWidth = ref(innerWidth)
let containerObserver = null
// 列表行布局按容器宽度而非视口宽度：三栏同屏时列表栏只有约 380px，
// 宽屏视口下若仍用桌面单行排版（发件人 240px + 主题并排）会挤压错位，
// 故容器窄时切回收件箱同款上下堆叠排版。
const isNarrow = computed(() => isMobile.value || containerWidth.value < 760)
let skeletonRows = 0
const timePaddingRight = ref('');
const keyCount = ref(0);
const dropdownRef = ref(null);
const dropdownCloseLock = ref(false);
const dropdownShow = ref(false);
const rightClickEmail = ref({});
const MAX_SELECT_COUNT = 95;
const checkedEmailCount = ref(0);
const listTab = ref('all');
const isSelectMax = computed(() => checkedEmailCount.value >= MAX_SELECT_COUNT);
let timer = null
const position = ref(
    DOMRect.fromRect({
      x: 0,
      y: 0,
    })
)

const triggerRef = ref({
  getBoundingClientRect() {
    return position.value;
  }
})

const queryParam = reactive({
  size: 50
});

defineExpose({
  refreshList,
  deleteEmail,
  addItem,
  handleList,
  emailList,
  firstLoad,
  latestEmail,
  noLoading,
  total
})

onActivated(() => {
  requestAnimationFrame(() => {
    const index = scrollTop / itemHeight.value
    scrollbarRef.value?.scrollTo(index);
  })
})

onMounted(() => {
  if (containerRef.value && typeof ResizeObserver !== 'undefined') {
    containerWidth.value = containerRef.value.clientWidth || innerWidth
    containerObserver = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect?.width
      if (w) containerWidth.value = w
    })
    containerObserver.observe(containerRef.value)
  }
  timer = setInterval(() => {
    emailList.forEach(email => {
      email.formatCreateTime = fromNow(email.createTime);
    })
  }, 1000 * 60);
})

onUnmounted(() => {
  clearInterval(timer)
  containerObserver?.disconnect()
  window.removeEventListener('cm-shortcut', onShortcutNav)
  window.removeEventListener('cm-refresh-list', refreshList)
})

// AI/借鉴第二批：j/k 上下封（命令面板快捷键派发；仅当前可见列表响应——以 offsetParent 判断）
function onShortcutNav(e) {
  if (e.detail !== 'next' && e.detail !== 'prev') return
  if (!containerRef.value || containerRef.value.offsetParent === null) return
  const rows = list.value.filter(item => item.emailId)
  if (!rows.length) return
  const curId = emailStore.contentData.email?.emailId
  let idx = rows.findIndex(item => item.emailId === curId)
  idx = idx < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, idx + (e.detail === 'next' ? 1 : -1)))
  const target = rows[idx]
  if (target && target.emailId !== curId) emit('jump', target)
}
onMounted(() => {
  window.addEventListener('cm-shortcut', onShortcutNav)
  window.addEventListener('cm-refresh-list', refreshList)
})

getEmailList()

window.onresize = () => {
  isMobile.value = innerWidth < 1367
}

function onScroll(e) {
  scrollTop = e.target.scrollTop;
}

const { arrivedState } = useScroll(scrollbarRef, {
  offset: { bottom: isMobile.value ? 2200 : 1500 }
})


const list = computed(() => {
  const rows = (['email','archive','spam','snoozed','custom-folder','tag'].includes(props.type) && listTab.value === 'unread')
    ? emailList.filter(item => item.unread === EmailUnreadEnum.UNREAD)
    : emailList
  return [...rows, ...expandList]
})

function senderInitial(item) {
  const raw = String(item.name || item.sendEmail || '?').trim()
  return raw.charAt(0).toUpperCase() || '?'
}

// 预览改版：所有列表统一两行（标题+简要），行高固定 64
const itemHeight = computed(() => 64)

watch(emailList, () => {
  updateHasScrollbar();
})

watch(scrollbarRef, () => {
  updateHasScrollbar();
})

// 强制刷新 (itemHeight 更改后虚拟滚动列表不会自己更新)
watch(itemHeight, () => {
  keyCount.value ++
})

watch(followLoading, (isFollowLoading) => {
  if (isFollowLoading) {
    expandList.push({
      emailId: 0,
      expand: 'loading'
    })
  } else {
    const index = expandList.findIndex(item => item.expand === 'loading')
    expandList.splice(index, 1);
  }
});

watch(noLoading, (isNoLoading) => {
  if (isNoLoading) {
    expandList.push({
      emailId: 0,
      expand: 'noMoreData'
    })
  } else {
    const index = expandList.findIndex(item => item.expand === 'noMoreData')
    expandList.splice(index, 1);
  }
})


// 监听是否到达底部
watch(() => arrivedState.bottom, (isBottom) => {
  if (isBottom && !loading.value) {
    loadData();
  }
});

watch(
    () => emailList.map(item => item.checked),
    () => {
      checkedEmailCount.value = emailList.length
      if (emailList.length > 0) {
        updateCheckStatus();
      }
    },
    {deep: true}
);


watch(() => emailStore.deleteIds, (val) => {
  const ids = Array.isArray(val) ? val : val?.ids
  if (ids?.length) deleteEmail(ids)
})

watch(() => emailStore.cancelStarEmailId, () => {
  emailList.forEach(email => {
    if (email.emailId === emailStore.cancelStarEmailId) {
      email.isStar = 0
    }
  })
})

watch(() => emailStore.addStarEmailId, () => {
  emailList.forEach(email => {
    if (email.emailId === emailStore.addStarEmailId) {
      email.isStar = 1
    }
  })
})

window.addEventListener('wheel', (event) => {
  if (dropdownShow.value) {
    dropdownRef.value.handleClose();
  }
})

function openReply(email) {
  const fullEmail = emailStore.detailMap[email.emailId]
  if (!fullEmail) return
  uiStore.writerRef.openReply(fullEmail)
}

function openForward(email) {
  const fullEmail = emailStore.detailMap[email.emailId]
  if (!fullEmail) return
  uiStore.writerRef.openForward(fullEmail)
}

function visibleChange(e) {
  dropdownShow.value = e;
  dropdownCloseLock.value = true;
  setTimeout(() => {
    dropdownCloseLock.value = false;
  },1500)

  if (!e && rightClickEmail.value.rightChecked) {
    rightClickEmail.value.rightChecked = false
  }
}

const handleContextmenu = (event, email) => {

  if (props.type === 'draft') {
    return
  }

  if (rightClickEmail.value.rightChecked) {
    rightClickEmail.value.rightChecked = false
  }

  const { clientX, clientY } = event
  position.value = DOMRect.fromRect({
    x: clientX,
    y: clientY,
  })
  event.preventDefault();
  dropdownRef.value?.handleOpen();

  rightClickEmail.value = email;
  rightClickEmail.value.rightChecked = true
}

function updateHasScrollbar() {
  nextTick(() => {

    if (isMacOS) {
      timePaddingRight.value = '15px'
      return
    }

    const doc = document.querySelector('.virtual');
    if (doc) {
      if (doc.scrollHeight > doc.clientHeight) {
        timePaddingRight.value = '6px';
      } else {
        timePaddingRight.value = '15px'
      }
    }
  })
}

function getSkeletonRows() {
  if (emailList.length > 20) return skeletonRows = 20
  if (emailList.length === 0) return skeletonRows = 1
  skeletonRows = emailList.length
}

const accountShow = computed(() => {
  return uiStore.accountShow && settingStore.settings.manyEmail === 0
})

function starChange(email) {

  if (!email.isStar) {

    if (!props.allowStar) return;

    email.isStar = 1;
    props.starAdd(email.emailId).then(() => {
      email.isStar = 1;
      props.starSuccess(email)
    }).catch(e => {
      console.error(e)
      email.isStar = 0
    })
  } else {

    email.isStar = 0;
    props.starCancel(email.emailId).then(() => {
      email.isStar = 0;
      props.cancelSuccess?.(email)
    }).catch(e => {
      console.error(e)
      email.isStar = 1;
    })
  }
}

function changeAccountShow() {
  uiStore.accountShow = !uiStore.accountShow;
}

const handleRead = () => {
  const emailIds = getSelectedMailsIds();
  props.emailRead(emailIds);
  localRead(emailIds);
}

function emailRead(emailId) {
  props.emailRead([emailId])
  localRead([emailId]);
}

function localRead(emailIds) {
  emailIds.forEach(emailId => {
    const index = emailList.findIndex(email => email.emailId === emailId);
    if (index > -1) {
      emailList[index].unread = EmailUnreadEnum.READ;
      emailList[index].checked = false;
    }
  })
}

function markUnread(item) {
  emailUnread([item.emailId]).then(() => {
    item.unread = EmailUnreadEnum.UNREAD
    emailStore.markListUnread(item.emailId)
    ElMessage({message: t('unreadMsg'), type: 'success', plain: true})
  })
}

function handleUnread() {
  const emailIds = getSelectedMailsIds();
  emailUnread(emailIds).then(() => {
    emailIds.forEach(id => {
      const item = emailList.find(e => e.emailId === id)
      if (item) { item.unread = EmailUnreadEnum.UNREAD; item.checked = false }
      emailStore.markListUnread(id)
    })
    ElMessage({message: t('unreadMsg'), type: 'success', plain: true})
  })
}

// fork 新增（第三批）：稍后提醒
const snoozePickerRef = ref(null)
let snoozeTargetIds = []
function openSnooze(ids, withCancel = false) {
  snoozeTargetIds = ids
  snoozePickerRef.value?.open(withCancel || props.type === 'snoozed')
}
function formatSnooze(ts) {
  const d = new Date(ts)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
function onSnoozePick(until) {
  const ids = snoozeTargetIds
  if (!ids.length) return
  emailSnooze(ids, until).then(() => {
    ElMessage({message: t(until ? 'snoozedMsg' : 'snoozeCancelledMsg'), type: 'success', plain: true})
    ids.forEach(id => {
      const item = emailList.find(e => e.emailId === id)
      if (item) { item.snoozeUntil = until; item.checked = false }
      if (emailStore.detailMap[id]) emailStore.detailMap[id].snoozeUntil = until
    })
    // 收件箱设置提醒后隐藏；稍后提醒页取消后移出
    if ((until && props.type === 'email') || (!until && props.type === 'snoozed')) {
      removeFromCurrentList(ids)
    }
  })
}

function moveMsgKey(folder) {
  return folder === 1 ? 'archivedMsg' : folder === 2 ? 'spamMsg' : 'inboxMsg'
}

function moveOne(item, folder) {
  emailMove([item.emailId], folder).then(() => {
    item.folder = folder
    if (emailStore.detailMap[item.emailId]) emailStore.detailMap[item.emailId].folder = folder
    ElMessage({message: t(moveMsgKey(folder)), type: 'success', plain: true})
    // 星标列表跨文件夹保留；收件箱/归档/垃圾列表中移出当前列表
    if (['email','archive','spam','snoozed','custom-folder','tag'].includes(props.type)) {
      total.value = Math.max(0, total.value - 1)
      deleteEmail([item.emailId])
      if (emailStore.contentData.email?.emailId === item.emailId) {
        emailStore.splitOpen = false
        emailStore.contentData.email = null
      }
    }
  })
}

// fork 新增（第二批）：移到自定义文件夹 / 打标签
function removeFromCurrentList(ids) {
  total.value = Math.max(0, total.value - ids.length)
  deleteEmail(ids)
  if (ids.includes(emailStore.contentData.email?.emailId)) {
    emailStore.splitOpen = false
    emailStore.contentData.email = null
  }
}
function moveOneToFolder(item, customFolderId) {
  emailMoveToFolder([item.emailId], customFolderId).then(() => {
    item.customFolderId = customFolderId
    item.folder = 0
    ElMessage({message: t('movedToFolderMsg'), type: 'success', plain: true})
    if (['email','archive','spam','snoozed','custom-folder'].includes(props.type)) removeFromCurrentList([item.emailId])
    organizeStore.refresh()
  })
}
function handleMoveToFolder(customFolderId) {
  const emailIds = getSelectedMailsIds();
  emailMoveToFolder(emailIds, customFolderId).then(() => {
    ElMessage({message: t('movedToFolderMsg'), type: 'success', plain: true})
    if (['email','archive','spam','snoozed','custom-folder'].includes(props.type)) removeFromCurrentList(emailIds)
    organizeStore.refresh()
  })
}
function toggleTag(item, tg) {
  const has = (item.tags || []).some(x => x.tagId === tg.tagId)
  emailSetTag([item.emailId], tg.tagId, has).then(() => {
    item.tags = has ? (item.tags || []).filter(x => x.tagId !== tg.tagId)
                     : [...(item.tags || []), {tagId: tg.tagId, name: tg.name, color: tg.color}]
    ElMessage({message: t('tagMsg'), type: 'success', plain: true})
    if (has && props.type === 'tag') removeFromCurrentList([item.emailId])
    organizeStore.refresh()
  })
}
function handleTag(tagId) {
  const emailIds = getSelectedMailsIds();
  emailSetTag(emailIds, tagId, false).then(() => {
    const tg = organizeStore.tags.find(x => x.tagId === tagId)
    emailIds.forEach(id => {
      const item = emailList.find(e => e.emailId === id)
      if (item && tg && !(item.tags || []).some(x => x.tagId === tagId)) {
        item.tags = [...(item.tags || []), {tagId: tg.tagId, name: tg.name, color: tg.color}]
      }
      if (item) item.checked = false
    })
    ElMessage({message: t('tagMsg'), type: 'success', plain: true})
    organizeStore.refresh()
  })
}

function handleMove(folder) {
  const emailIds = getSelectedMailsIds();
  emailMove(emailIds, folder).then(() => {
    ElMessage({message: t(moveMsgKey(folder)), type: 'success', plain: true})
    total.value = Math.max(0, total.value - emailIds.length)
    deleteEmail(emailIds)
  })
}

function rightDelete(emailId) {
  // 删除二次确认：所有列表右键单删统一弹确认（批量删除与阅读区删除原本已有确认）
  ElMessageBox.confirm(t(props.type === 'recycle' ? 'recycleDeleteConfirm' : 'delOneEmailConfirm'), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => {
    // 乐观更新：确认后立即从列表移除，失败再刷新恢复
    emailStore.markDeleted([emailId]);
    props.emailDelete([emailId]).then(() => {
      ElMessage({message: t('delSuccessMsg'), type: 'success', plain: true})
    }).catch(() => refreshList())
  }).catch(() => {})
}

// 全部邮件来源标签：按 type/folder 判断邮件所在位置
function sourceKind(item) {
  if (item.type === 1) return 'sent'
  if (item.folder === 2) return 'spam'
  if (item.folder === 1) return 'archive'
  if (item.customFolderId) return 'folder'
  return 'inbox'
}
function sourceLabel(item) {
  return {sent: t('sentBox'), spam: t('spamBox'), archive: t('archived'), folder: t('sourceFolder'), inbox: t('inbox')}[sourceKind(item)]
}
function providerLabel(key) {
  return {resend: 'Resend', plunk: 'Plunk', ahasend: 'AhaSend', cloudflare: 'Cloudflare', internal: '站内'}[key] || key
}

// 垃圾箱「屏蔽此发件人」：写入现有收信规则（发件人包含该地址 → 移入垃圾箱），不新建表
async function blockSender(item) {
  const sender = String(item.sendEmail || '').trim()
  if (!sender) return
  try {
    await ElMessageBox.confirm(t('blockSenderConfirm', {email: sender}), {
      confirmButtonText: t('confirm'),
      cancelButtonText: t('cancel'),
      type: 'warning'
    })
  } catch { return }
  const rules = await ruleList().catch(() => [])
  const exists = (rules || []).some(r =>
    String(r.conditions?.fromContains || '').trim().toLowerCase() === sender.toLowerCase() && r.actions?.spam)
  if (exists) {
    ElMessage({message: t('blockSenderExists'), type: 'info', plain: true})
    return
  }
  await ruleAdd({
    name: t('blockSenderRuleName', {email: sender}),
    enabled: 1,
    matchType: 'any',
    sort: 0,
    conditions: {fromContains: sender, fromDomain: '', toContains: '', toDomain: '', subjectContains: ''},
    actions: {moveToFolderId: 0, tagId: 0, archive: false, spam: true, markRead: false, forwardTo: '', delete: false, stopProcessing: false}
  })
  ElMessage({message: t('blockSenderDone', {email: sender}), type: 'success', plain: true})
}

// 红尘整合第3批：统一排序切换（最新/最早），各列表共用 store 状态
function toggleSort() {
  emailStore.setListOrder(emailStore.listOrder === 'asc' ? 'desc' : 'asc')
  refreshList()
}

function handleSearch(type, value) {
  emit('right-search', type, value);
}

async function copyCode(code) {
  try {
    await navigator.clipboard.writeText(code);
    ElMessage({
      message: t('copySuccessMsg'),
      type: 'success',
      plain: true
    })
  } catch (err) {
    console.error(`${t('copyFailMsg')}:`, err);
    ElMessage({
      message: t('copyFailMsg'),
      type: 'error',
      plain: true
    })
  }
}

// 红尘整合第 6 批：回收站恢复（批量/右键）
function handleRecycleRestore(emailIds) {
  recycleRestore(emailIds).then(() => {
    ElMessage({message: t('recycleRestored'), type: 'success', plain: true})
    total.value = Math.max(0, total.value - emailIds.length)
    if (emailIds.includes(emailStore.contentData.email?.emailId)) {
      emailStore.splitOpen = false
      emailStore.contentData.email = null
    }
    deleteEmail(emailIds)
  })
}

function handleDelete() {
  ElMessageBox.confirm(t(props.type === 'recycle' ? 'recycleDeleteConfirm' : 'delEmailsConfirm'), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => {

    if (props.type === 'draft') {
      const draftIds = getSelectedDraftsIds();
      emit('delete-draft', draftIds);
      return;
    }

    const emailIds = getSelectedMailsIds();
    emailStore.markDeleted(emailIds);
    props.emailDelete(emailIds).then(() => {
      ElMessage({message: t('delSuccessMsg'), type: 'success', plain: true})
    }).catch(() => refreshList())
  })
}

function deleteEmail(emailIds) {
  const ids = new Set((Array.isArray(emailIds) ? emailIds : [emailIds]).map(Number))
  let removed = 0
  for (let i = emailList.length - 1; i >= 0; i--) {
    if (ids.has(emailList[i].emailId)) { emailList.splice(i, 1); removed++ }
  }
  if (removed) total.value = Math.max(0, total.value - removed)
  if (ids.has(emailStore.contentData.email?.emailId)) {
    emailStore.splitOpen = false
    emailStore.contentData.email = null
  }
  if (removed && emailList.length < queryParam.size && !noLoading.value) {
    getEmailList()
  }
}

function addItem(email) {

  const existIndex = emailList.findIndex(item => item.emailId === email.emailId)

  if (existIndex > -1) {
    return false;
  }

  email.formatCreateTime = fromNow(email.formatCreateTime);

  if (props.timeSort || emailStore.listOrder === 'asc') {
    if (noLoading.value) {
      handleList([email]);
      emailList.push(email);
    }

    if (email.emailId > latestEmail.value?.emailId) {
      latestEmail.value = email
    }

    total.value++
    return true;
  }


  const index = emailList.findIndex(item => item.emailId < email.emailId)

  if (index !== -1) {
    handleList([email]);
    emailList.splice(index, 0, email);
  } else {
    if (noLoading.value) {
      handleList([email]);
      emailList.push(email);
    }
  }

  if (email.emailId > latestEmail.value?.emailId) {
    latestEmail.value = email
  }

  total.value++
  return true;
}

function handleCheckAllChange(val) {
  if (val) {
    let count = 0;
    emailList.forEach(item => {
      if (count < MAX_SELECT_COUNT) {
        item.checked = true;
        count++;
      } else {
        item.checked = false;
      }
    });
  } else {
    emailList.forEach(item => item.checked = false);
  }
  isIndeterminate.value = false;
}

// 获取选中的邮件列表id
function getSelectedMailsIds() {
  return emailList.filter(item => item.checked).map(item => item.emailId);
}

function getSelectedDraftsIds() {
  return emailList.filter(item => item.checked).map(item => item.draftId);
}

function updateCheckStatus() {
  const checkedCount = emailList.filter(item => item.checked).length;
  checkedEmailCount.value = checkedCount;
  const atMax = checkedCount >= MAX_SELECT_COUNT;
  checkAll.value = emailList.length > 0 && (checkedCount === emailList.length || atMax);
  isIndeterminate.value = checkedCount > 0 && !checkAll.value;
}

function toggleRowChecked(email) {
  if (!email.checked && isSelectMax.value) {
    return
  }
  email.checked = !email.checked
}

function jumpDetails(email) {

  if (dropdownShow.value) {
    dropdownRef.value.handleClose();
    return;
  }

  if (!dropdownCloseLock.value) {
    const sel = window.getSelection();
    if (sel.toString().trim()) {
      return
    }
  }

  if (checkedEmailCount.value > 0) {
    toggleRowChecked(email)
    return
  }

  emit('jump', email)
}


function getEmailList(refresh = false) {

  if (reqLock) return Promise.resolve(false);

  let emailId = emailList.length > 0 ? emailList.at(-1).emailId : 0;

  reqLock = true

  if (!refresh) {

    if (loading.value || noLoading.value) {
      reqLock = false
      return Promise.resolve(false)
    }

  } else {
    getSkeletonRows()
    emailId = 0
    loading.value = true
    scrollTop = 0
  }

  if (emailList.length === 0) {
    loading.value = true
  } else {
    followLoading.value = !refresh;
  }
  let start = Date.now();

  return props.getEmailList(emailId, queryParam.size).then(async data => {
    let end = Date.now();
    let duration = end - start;
    if (duration < 300 && !emailId) {
        await sleep(300 - duration)
    }
    firstLoad.value = false

    let list = data.list.map(item => ({
      ...item,
      checked: false
    }));


    if (refresh) {
      emailList.length = 0
    }

    latestEmail.value = data.latestEmail

    handleList(list);
    emailList.push(...list);
    if (refresh) scrollbarRef.value?.setScrollTop(0);

    noLoading.value = data.list.length < queryParam.size;
    followLoading.value = data.list.length >= queryParam.size;

    total.value = data.total;
    return true;
  }).catch(() => {
    // 接口失败也要结束骨架屏，避免无限加载；错误提示由请求拦截器弹出
    firstLoad.value = false
    followLoading.value = false
    noLoading.value = true
    return false;
  }).finally(() => {
    loading.value = false
    reqLock = false
  })
}

function handleList(list) {
  list.forEach(email => {
    email.formatCreateTime = fromNow(email.createTime);
    email.test = t('received')
    const statusIconMap = {
      0: { icon: 'lucide:mail-check', color: '#51C76B', content: t('received') },
      1: { icon: 'lucide:send',  color: '#51C76B', content: t('sent') },
      2: { icon: 'lucide:check',     color: '#51C76B', content: t('delivered') },
      3: { icon: 'lucide:circle-x',         color: '#F56C6C', content: t('bounced') },
      8: { icon: 'lucide:circle-x',         color: '#F56C6C', content: t('bounced') },
      4: { icon: 'lucide:triangle-alert', color: '#FBBD08', content: t('complained') },
      5: { icon: 'lucide:send',  color: '#FBBD08', content: t('delayed') },
      6: { icon: 'lucide:lock', color: '#909399', content: t('saving') },
      7: { icon: 'lucide:mail-check', color: '#FBBD08', content: t('noRecipient') },
    };

    if (email.isDel) {
      email.isDelContent = t('selectDeleted');
    }
    email.statusIcon = statusIconMap[email.status];
    applyHighlight(email);
  })
}

function applyHighlight(email) {
  email.nameHtml = renderHighlight(email.name);
  email.subjectHtml = renderHighlight(email.subject);
  email.listHtml = renderHighlight(email.listText || email.text);
  email.userEmailHtml = renderHighlight(email.userEmail);
  email.accountEmailHtml = renderHighlight(email.type === 0 ? email.toEmail : email.sendEmail);
  // 所属信息只显示一行：用户邮箱与账号邮箱相同时不重复，不同则以「用户 · 账号」一行呈现
  const accountAddr = email.type === 0 ? email.toEmail : email.sendEmail;
  const sameAddr = email.userEmail && accountAddr
    && email.userEmail.trim().toLowerCase() === accountAddr.trim().toLowerCase();
  email.ownerInfoHtml = sameAddr || !accountAddr
    ? email.userEmailHtml
    : (email.userEmail ? `${email.userEmailHtml} · ${email.accountEmailHtml}` : email.accountEmailHtml);
}

watch(() => props.highlightText, () => {
  emailList.forEach(applyHighlight);
})

function refresh() {
  emit('refresh-before')
  if (props.skeleton) {
    scrollbarRef.value.setScrollTop(0)
  }
  checkAll.value = false;
  isIndeterminate.value = false;
  getEmailList(true).then(ok => {
    if (ok) emit('refresh-success')
  }).catch(() => {})
}

function refreshList() {
  checkAll.value = false;
  isIndeterminate.value = false;
  getEmailList(true);
}

function loadData() {
  getEmailList()
}


function escapeHtml(value) {
  return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
}

function renderHighlight(value) {
  const text = value == null ? '' : String(value)
  if (!text) return '\u200B'
  const keyword = props.highlightText?.trim()
  if (!keyword) return escapeHtml(text)
  const pattern = new RegExp(keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
  let html = ''
  let lastIndex = 0
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0
    html += escapeHtml(text.slice(lastIndex, index))
    html += `<mark class="search-hit">${escapeHtml(match[0])}</mark>`
    lastIndex = index + match[0].length
  }
  html += escapeHtml(text.slice(lastIndex))
  return html
}

</script>
<style lang="scss" scoped>
:deep(.search-hit) {
  background-color: var(--search-hit-background);
  color: inherit;
  padding: 0;
  border-radius: 2px;
}


.email-container {
  display: flex;
  flex-direction: column;
  padding: 0;
  font-size: 14px;
  color: var(--el-text-color-primary);
  overflow: hidden;
  height: 100%;
}

.scroll {
  margin: 0;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
  position: relative;

  .virtual {
    will-change: scroll-position;
  }

  .empty {
    display: flex;
    justify-content: center;
    align-items: center;
    height: 100%;
    width: 100%;
  }

  .noLoading {
    display: flex;
    justify-content: center;
    align-items: center;
    padding: 15px 0 0 0;
    color: var(--secondary-text-color);
  }

  .follow-loading {
    height: 60px;
    display: flex;
    justify-content: center;
    align-items: center;
  }

  .loading {
    display: flex;
    justify-content: center;
    align-items: center;
    background: var(--loadding-background);
    height: 100%;
    width: 100%;
    position: absolute;
    z-index: 1;
    top: 0;
    left: 0;
  }

  .loading-show {
    transition: all 200ms ease 200ms;
    opacity: 1;
  }

  .loading-hide {
    pointer-events: none;
    transition: var(--loading-hide-transition);
    opacity: 0;
  }
}

:deep(.email-row) {
  display: flex;
  padding: 8px 0;
  justify-content: space-between;
  box-shadow: var(--header-actions-border);
  cursor: pointer;
  align-items: center;
  position: relative;
  transition: background 0.15s ease-in-out, box-shadow 0.15s ease-in-out;
  height: 48px;
  @media (max-width: 1366px) {
    height: 83px;
  }

  @media (pointer: coarse) {
    /* 触屏 */
    user-select: none;
  }
  &.all-email {
    height: 65px;
    @media (max-width: 1366px) {
      height: 110px;
    }
  }
  .user-info {
    display: flex;
    flex-wrap: wrap;
    column-gap: 10px;
    margin-top: 5px;
    margin-bottom: 2px;
    color: var(--email-scroll-content-color);
    @media (max-width: 1366px) {
      flex-direction: column;
    }

    .user, .account {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      transition: all 300ms;
      line-height: 12px;
      max-width: 300px;
      min-width: 0;

      @media (max-width: 1223px) {
        max-width: 280px;
      }

      span:first-child {
        position: relative;
      }

      span:last-child {
        margin-left: 5px;
        position: relative;
        bottom: 5px;
      }
    }
  }

  .checkbox {
    display: flex;
    padding-left: 15px;
    padding-right: 20px;
    justify-content: center;
  }

  .all-email-checkbox {
    display: flex;
    padding-left: 15px;
    padding-right: 20px;
    justify-content: center;
    @media (min-width: 1367px) {
      justify-content: start;
      height: 100%;
      align-self: start;
      padding-bottom: 30px;
    }
  }

  .title-column {
    @media (max-width: 1366px) {
      grid-template-columns: 1fr !important;
      gap: 4px !important;
    }
  }

  .title {
    flex: 1;
    min-width: 0;
    display: grid;
    grid-template-columns: 240px 1fr;
    @media (max-width: 1366px) {
      padding-right: 15px;
    }
    @media (max-width: 1366px) {
      grid-template-columns: 1fr;
      gap: 4px;
    }

    .email-sender {
      color: var(--el-text-color-primary);
      display: grid;
      grid-template-columns: auto 1fr auto;

      .email-status {
        display: flex;
        flex-direction: column;
        align-content: center;
        @media (max-width: 1366px) {
          flex-direction: row;
          gap: 5px;
        }
      }

      .name {
        display: grid;
        gap: 5px;
        grid-template-columns: auto 1fr;

        > span:last-child {
          display: flex;
          align-items: center;
        }

        @media (min-width: 1366px) {
          grid-template-columns: 1fr;
          > span:last-child {
            display: none;
          }
        }

        > span:first-child {
          overflow: hidden;
          white-space: nowrap;
          text-overflow: ellipsis;
        }

        .name-skeleton {
          width: 150px;
          height: 1rem;
          @media (max-width: 767px) {
            width: 130px;
          }
        }
      }

      .phone-time {
        font-weight: normal;
        font-size: 12px;
        @media (min-width: 1367px) {
          display: none;
        }
      }
    }

    .email-text-skeleton {
      .text-skeleton-one {
        width: 80%;
        height: 16px;
        @media (max-width: 1366px) {
          width: 40%;
        }
        @media (max-width: 767px) {
          width: 70%;
        }
      }

      .text-skeleton-two {
        width: min(300px, 100%);
        height: 16px;
        @media (min-width: 1367px) {
          display: none;
        }
        @media (max-width: 1366px) {
          width: 100%;
        }
      }
    }

    .email-text {
      display: grid;
      grid-template-columns: auto 1fr;
      @media (max-width: 1366px) {
        grid-template-columns: 1fr;
      }

      .email-subject {
        display: flex;
        align-items: center;
        gap: 6px;
        overflow: hidden;
        white-space: nowrap;
        min-width: 0;
        @media (min-width: 1367px) {
          padding-left: 5px;
        }
      }

      .code-tag {
        flex: 0 0 auto;
        max-width: 170px;
        height: 20px;
        line-height: 20px;
        font-size: 14px;
        color: var(--el-text-color-primary);
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
        cursor: pointer;
      }

      .subject-text {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
        min-width: 0;
      }

      .email-content {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
        padding-left: 10px;
        color: var(--email-scroll-content-color);
        @media (max-width: 1366px) {
          padding-left: 0;
          margin-top: 0;
        }
      }
    }
  }


  .email-right {
    text-align: right;
    font-size: 12px;
    white-space: nowrap;
    display: flex;
    padding-left: 15px;
    align-items: center;
    @media (max-width: 1366px) {
      display: none;
    }
  }

  .email-right-skeleton {
    @media (max-width: 1366px) {
      display: none;
    }
  }

  &:hover {
    background-color: var(--email-hover-background);
    z-index: 0;
  }

  &.right-checked,
  &.right-checked:hover {
    background-color: var(--email-right-click-background);
  }

  &[data-checked="true"],
  &[data-checked="true"]:hover,
  &.right-checked[data-checked="true"],
  &.right-checked[data-checked="true"]:hover {
    background-color: var(--email-hover-background);
  }
}


.phone-star {
  display: none;
}

.pc-star {
  display: flex;
  width: 40px;
}

@media (max-width: 1366px) {
  .pc-star {
    display: none;
  }
  .phone-star {
    display: block;
    align-self: end;
    padding-right: 16px;
    padding-top: 8px;
  }
  .star-pd {
    padding-top: 6px !important;
  }
}

.email-time {
  padding-right: v-bind(timePaddingRight);
}

:deep(.el-scrollbar__view) {
  height: 100%;
}

.header-actions {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 15px;
  padding: 3px 15px;
  box-shadow: var(--header-actions-border);

  .header-left {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    position: relative;
    column-gap: 20px;
    row-gap: 8px;
    padding-left: 2px;
    color: var(--el-text-color-primary);;
  }

  .header-right {
    display: flex;
    align-items: center;
    align-items: start;
    height: 100%;
    color: var(--el-text-color-primary);;

    .email-count {
      white-space: nowrap;
      margin-top: 6px;
    }
  }

  .icon {
    font-size: 18px;
    cursor: pointer;
  }

  .reload {
    margin-left: 2px;
  }

  .more-icon {
    margin-top: 8px;
    margin-left: 15px;
  }
}

.del-status {
  color: var(--el-color-info);
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  bottom: 1px;
}



.right-dropdown-item {
  display: flex;
  gap: 10px;
}

:deep(.el-dropdown-menu__item:last-child) {
  padding-bottom: 10px;
}

:deep(.el-dropdown-menu__item:first-child) {
  padding-top: 10px;
}

:deep(.el-dropdown-menu__item) {
  padding-right: 14px;
  padding-left: 14px;
}

.unread {
  height: 6px;
  width: 6px;
  background: var(--el-color-primary);
  margin-bottom: 2px;
  margin-right: 5px;
  border-radius: 50%;
  display: inline-block;
  justify-content: center;
}

ul {
  list-style: none;
  padding: 0;
  margin: 0;
}


.cm-tag-chip {
  display: inline-block;
  border: 1px solid;
  border-radius: 999px;
  padding: 0 7px;
  margin-right: 5px;
  font-size: 11px;
  line-height: 17px;
  vertical-align: 1px;
  white-space: nowrap;
}
.cm-tag-dot {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  margin-right: 7px;
  flex-shrink: 0;
}
/* fork 新增（第三批）：认证徽标与提醒时间 */
.cm-auth-badge { display: inline-flex; align-items: center; margin-left: 5px; vertical-align: -2px; }
.cm-auth-low { color: var(--el-color-success); }
.cm-auth-medium { color: var(--el-color-warning); }
.cm-auth-high { color: var(--el-color-danger); }
.cm-source-chip {
  display: inline-block; border: 1px solid var(--el-border-color); border-radius: 999px;
  padding: 0 7px; margin-right: 5px; font-size: 11px; line-height: 17px;
  opacity: .8; white-space: nowrap; vertical-align: 1px;
}
.cm-sort-btn {
  border: 0; background: transparent; cursor: pointer; color: inherit;
  display: inline-flex; align-items: center; padding: 4px 2px 4px 8px; opacity: .75;
}
.cm-sort-btn:hover { opacity: 1; }
.cm-source-spam { color: var(--el-color-danger); border-color: var(--el-color-danger); }
.cm-source-sent { color: var(--el-color-primary); border-color: var(--el-color-primary); }
.cm-snooze-chip {
  display: inline-flex; align-items: center; gap: 3px;
  border: 1px solid var(--el-border-color); border-radius: 999px;
  padding: 0 7px; margin-left: 6px; font-size: 11px; line-height: 17px;
  opacity: .75; white-space: nowrap; vertical-align: 1px;
}

/*
 * 窄容器排版（修复全部邮件中间栏错位）：三栏同屏时列表栏约 300–640px，
 * 视口虽宽也不能用桌面单行排版。容器 <760px 时与收件箱窄屏同款上下堆叠：
 * 发件人行 / 主题摘要行（/ 所属用户与账号行），时间移到发件人行右侧。
 * 选择器带 .cm-narrow 前缀，优先级高于上方按视口宽度的媒体查询。
 */
.email-container.cm-narrow {
  :deep(.email-row) {
    height: 83px;
    &.all-email { height: 110px; }

    .all-email-checkbox {
      justify-content: center;
      height: auto;
      align-self: center;
      padding-bottom: 0;
    }

    .title-column {
      grid-template-columns: 1fr !important;
      gap: 4px !important;
    }

    .title {
      grid-template-columns: 1fr;
      gap: 4px;
      padding-right: 15px;

      .email-sender {
        .email-status { flex-direction: row; gap: 5px; }
        .name {
          grid-template-columns: auto 1fr;
          min-width: 0;
          > span:last-child { display: flex; }
        }
        .phone-time { display: inline; }
      }

      .email-text {
        grid-template-columns: 1fr;
        .email-subject { padding-left: 0; }
        .email-content { padding-left: 0; margin-top: 0; }
      }

      .email-text-skeleton {
        .text-skeleton-one { width: 40%; }
        .text-skeleton-two { display: block; width: 100%; }
      }
    }

    .user-info {
      flex-direction: column;
      row-gap: 2px;
      .user, .account {
        display: flex;
        align-items: center;
        gap: 5px;
        max-width: 100%;
        line-height: 20px;
        span:last-child {
          margin-left: 0;
          bottom: auto;
          overflow: hidden;
          white-space: nowrap;
          text-overflow: ellipsis;
        }
      }
    }

    .email-right,
    .email-right-skeleton { display: none; }
  }

  :deep(.pc-star) { display: none; }
  :deep(.phone-star) {
    display: block;
    align-self: end;
    padding-right: 16px;
    padding-top: 8px;
  }
}

/* ===== 预览改版（2026-12-23）：标题 + 内容简要两行，统一行高，杜绝重叠 ===== */
:deep(.email-row), .email-container.cm-narrow :deep(.email-row) {
  height: 64px !important;
  padding: 8px 12px 8px 0;
  box-sizing: border-box;
  align-items: center;
  overflow: hidden;
}
:deep(.email-row.all-email), .email-container.cm-narrow :deep(.email-row.all-email) { height: 64px !important; }
:deep(.email-row .checkbox), :deep(.email-row .all-email-checkbox) {
  flex: 0 0 auto; padding-left: 14px; padding-right: 6px; align-self: center; height: auto; padding-bottom: 0;
}
:deep(.email-row .pc-star) { flex: 0 0 auto; width: 28px; justify-content: center; }
:deep(.email-row .cm-sender-avatar) { flex: 0 0 auto; align-self: center; }
:deep(.cm-preview-main) {
  flex: 1 1 auto; min-width: 0; display: flex !important; flex-direction: column;
  justify-content: center; gap: 3px; padding-right: 10px; overflow: hidden;
}
:deep(.cm-preview-subject) {
  display: flex; align-items: center; gap: 6px; min-width: 0;
  font-size: 14px; line-height: 20px; color: var(--el-text-color-primary);
  overflow: hidden; white-space: nowrap;
}
:deep(.cm-preview-subject .subject-text) {
  flex: 1 1 auto; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
}
:deep(.cm-preview-subject .unread) { flex: 0 0 auto; margin: 0; }
:deep(.cm-preview-subject .email-status) { flex: 0 0 auto; display: inline-flex; align-items: center; }
:deep(.cm-preview-star), :deep(.cm-preview-subject .cm-auth-badge) { flex: 0 0 auto; margin-left: 0; }
:deep(.cm-preview-snippet) {
  display: flex; align-items: center; gap: 5px; min-width: 0;
  font-size: 13px; line-height: 19px; color: var(--email-scroll-content-color);
  overflow: hidden; white-space: nowrap;
}
:deep(.cm-preview-snippet .email-content) {
  flex: 1 1 auto; min-width: 0; overflow: hidden; white-space: nowrap;
  text-overflow: ellipsis; padding-left: 0; margin-top: 0;
}
:deep(.cm-preview-snippet .cm-source-chip), :deep(.cm-preview-snippet .cm-tag-chip),
:deep(.cm-preview-snippet .cm-snooze-chip), :deep(.cm-preview-snippet .code-tag) {
  flex: 0 0 auto; margin-right: 0; margin-left: 0;
}
:deep(.cm-chip-ellipsis) { max-width: 160px; overflow: hidden; text-overflow: ellipsis; }
:deep(.email-row .email-right) {
  flex: 0 0 auto; display: flex !important; align-self: flex-start;
  padding-left: 4px; padding-top: 2px; font-size: 12px; white-space: nowrap;
}
:deep(.cm-source-recycle) { color: var(--el-color-warning); border-color: var(--el-color-warning); }
@media (max-width: 1366px) {
  :deep(.email-row .pc-star) { display: none; }
}
</style>
