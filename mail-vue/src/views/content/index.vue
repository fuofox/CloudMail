<template>
  <div class="box cm-reading" ref="boxRef">
    <div class="header-actions cm-reading-toolbar">
      <el-tooltip effect="dark" placement="bottom" :show-after="300" :content="$t('copyAddress')">
        <Icon class="icon" icon="lucide:copy" width="18" height="18" @click="copyText(email.sendEmail)"/>
      </el-tooltip>
      <el-tooltip v-if="canOrganize" effect="dark" placement="bottom" :show-after="300" :content="$t('markAsRead')">
        <Icon class="icon" icon="lucide:mail-open" width="19" height="19" @click="markReadNow"/>
      </el-tooltip>
      <el-tooltip v-if="canOrganize" effect="dark" placement="bottom" :show-after="300" :content="$t('markAsUnread')">
        <Icon class="icon" icon="lucide:mail" width="19" height="19" @click="markUnreadNow"/>
      </el-tooltip>
      <el-tooltip v-if="email.code" effect="dark" placement="bottom" :show-after="300" :content="$t('copyCode')">
        <Icon class="icon" icon="lucide:key-round" width="18" height="18" @click="copyText(email.code)"/>
      </el-tooltip>
      <span class="cm-toolbar-divider"></span>
      <el-tooltip v-if="emailStore.contentData.delType === 'recycle'" effect="dark" placement="bottom" :show-after="300" :content="$t('recycleRestore')">
        <Icon class="icon" icon="lucide:undo-2" width="18" height="18" @click="handleRecycleRestore"/>
      </el-tooltip>
      <el-tooltip v-if="canDelete" effect="dark" placement="bottom" :show-after="300" :content="emailStore.contentData.delType === 'recycle' ? $t('recycleDelete') : $t('delete')">
        <Icon class="icon" icon="lucide:trash-2" width="17" height="17" @click="handleDelete"/>
      </el-tooltip>
      <el-tooltip v-if="canOrganize" effect="dark" placement="bottom" :show-after="300" :content="email.isStar ? $t('unstar') : $t('star')">
        <span class="star">
          <Icon class="icon cm-star-on" @click="changeStar" v-if="email.isStar" icon="lucide:star-filled" width="20" height="20"/>
          <Icon class="icon" @click="changeStar" v-else icon="lucide:star" width="18.5" height="18.5"/>
        </span>
      </el-tooltip>
      <el-tooltip v-if="canReceiveOrganize" effect="dark" placement="bottom" :show-after="300" :content="$t('snooze')">
        <Icon class="icon" icon="lucide:clock" width="18" height="18" @click="snoozePickerRef?.open(!!email.snoozeUntil)"/>
      </el-tooltip>
      <el-tooltip v-if="canReceiveOrganize && email.folder !== 1" effect="dark" placement="bottom" :show-after="300" :content="$t('moveToArchive')">
        <Icon class="icon" icon="lucide:archive" width="18" height="18" @click="moveCurrent(1)"/>
      </el-tooltip>
      <el-tooltip v-if="canReceiveOrganize && (email.folder !== 0 || email.customFolderId)" effect="dark" placement="bottom" :show-after="300" :content="$t('moveToInbox')">
        <Icon class="icon" icon="lucide:inbox" width="19" height="19" @click="moveCurrent(0)"/>
      </el-tooltip>
      <el-tooltip v-if="canReceiveOrganize && email.folder !== 2" effect="dark" placement="bottom" :show-after="300" :content="$t('moveToSpam')">
        <Icon class="icon" icon="lucide:shield-alert" width="18" height="18" @click="moveCurrent(2)"/>
      </el-tooltip>
      <span class="cm-toolbar-divider"></span>
      <el-tooltip effect="dark" placement="bottom" :show-after="300" :content="isFullscreen ? $t('exitFullscreen') : $t('fullscreen')">
        <Icon class="icon" :icon="isFullscreen ? 'lucide:minimize' : 'lucide:maximize'" width="18" height="18" @click="toggleFullscreen" />
      </el-tooltip>
      <el-tooltip effect="dark" placement="bottom" :show-after="300" :content="embedded ? $t('closeReading') : $t('backToList')">
        <Icon class="icon" :icon="embedded ? 'lucide:x' : 'lucide:chevron-left'" width="20" height="20" @click="handleBack" />
      </el-tooltip>
      <template v-if="canReplyForward">
        <span class="cm-toolbar-divider"></span>
        <el-tooltip effect="dark" placement="bottom" :show-after="300" :content="$t('reply')">
          <button type="button" class="cm-toolbar-reply" v-perm="'email:send'" @click="openReply">
            <Icon icon="lucide:reply" width="17" height="17" /> {{ $t('reply') }}<kbd class="cm-kbd">R</kbd>
          </button>
        </el-tooltip>
        <el-tooltip effect="dark" placement="bottom" :show-after="300" :content="$t('forward')">
          <button type="button" class="cm-toolbar-forward" v-perm="'email:send'" @click="openForward">
            <Icon icon="lucide:forward" width="17" height="17" /> {{ $t('forward') }}<kbd class="cm-kbd">F</kbd>
          </button>
        </el-tooltip>
      </template>
    </div>
    <div></div>
    <el-scrollbar class="scrollbar">
      <div class="container">
        <div class="email-title">
          {{ showTranslation && translationData?.subject ? translationData.subject : email.subject }}
        </div>
        <div class="content">
          <div class="email-info">
            <div class="cm-sender-head">
              <div class="cm-sender-avatar-lg"><img v-if="ownAvatarUrl" :src="ownAvatarUrl" alt=""/><template v-else>{{ senderInitial }}</template></div>
              <div class="cm-sender-head-meta">
                <div class="cm-sender-head-name">{{ email.name || email.sendEmail }}
                  <span v-if="email.type === 0 && authAssessed(email)" class="cm-auth-pill" :class="'cm-auth-' + riskLevel(email)"
                        @click="togglePanel('security')">
                    <Icon :icon="riskLevel(email) === 'low' ? 'lucide:shield-check' : 'lucide:shield-alert'" width="14" height="14"/>
                    {{ $t('authVerified', {count: authPassCount(email)}) }}
                  </span>
                </div>
                <div class="cm-sender-head-mail">&lt;{{ email.sendEmail }}&gt;
                  <el-tag v-if="email.type === 1 && email.sendProvider" size="small" disable-transitions style="margin-left: 6px">{{ $t('sendVia', {provider: providerLabel(email.sendProvider)}) }}</el-tag>
                </div>
              </div>
              <div class="cm-sender-actions" v-if="email.sendEmail">
                <button type="button" class="cm-sender-action" @click="historyRef?.open(email.sendEmail, email.name)">
                  <Icon icon="lucide:history" width="15" height="15" /> {{ $t('viewHistory') }}
                </button>
                <button v-if="!contactStore.isAdded(email.sendEmail)" type="button" class="cm-sender-action" @click="addSenderToContacts">
                  <Icon icon="lucide:user-plus" width="15" height="15" /> {{ $t('addToContacts') }}
                </button>
              </div>
            </div>
            <contactHistory ref="historyRef" />
            <div v-if="email.snoozeUntil && email.snoozeUntil > Date.now()" class="cm-snooze-banner">
              <Icon icon="lucide:clock" width="15" height="15" />
              <span>{{ $t('snoozeUntil', {time: formatSnooze(email.snoozeUntil)}) }}</span>
              <button type="button" @click="onSnoozePick(null)">{{ $t('snoozeCancel') }}</button>
            </div>
            <div v-if="email.code" class="cm-code-card" @click="copyText(email.code)">
              <Icon icon="lucide:key-round" width="22" height="22" />
              <div class="cm-code-meta">
                <div class="cm-code-title">{{ $t('codeDetected') }}</div>
                <div class="cm-code-hint">{{ $t('codeCopyHint') }}</div>
              </div>
              <div class="cm-code-value">{{ email.code }}</div>
              <span class="cm-code-copy"><Icon icon="lucide:copy" width="16" height="16" /> {{ $t('copy') }}</span>
            </div>
            <div class="address-meta">
              <div class="send"><span class="send-source">{{$t('from')}}</span>
                <div class="send-name" ref="sendNameRef" :class="{ 'is-wrapped': senderWrapped }">
                  <span class="send-name-title">{{ email.name }}</span>
                  <span class="send-email"><{{ email.sendEmail }}></span>
                  <span class="sent-via" v-if="sentViaEmail">
                    <el-tooltip effect="dark" :content="$t('sentVia', { email: sentViaEmail })">
                      <span>
                        <el-tag size="small" disable-transitions>{{ $t('sentViaTag') }}</el-tag>
                      </span>
                    </el-tooltip>
                  </span>
                </div>
              </div>
              <div class="receive"><span class="source">{{$t('recipient')}}</span><span class="receive-email">{{  formateReceive(email.recipient) }}</span></div>
              <div class="receive" v-if="ccText"><span class="source">{{$t('cc')}}</span><span class="receive-email">{{ ccText }}</span></div>
              <div class="date">
                <div>{{ formatDetailDate(email.createTime) }}</div>
              </div>
            </div>
            <el-alert v-if="email.status === 3" :closable="false" :title="toMessage(email.message)" class="email-msg" type="error" show-icon />
            <el-alert v-if="email.status === 4" :closable="false" :title="$t('complained')" class="email-msg" type="warning" show-icon />
            <el-alert v-if="email.status === 5" :closable="false" :title="$t('delayed')" class="email-msg" type="warning" show-icon />
          </div>
          <el-scrollbar class="htm-scrollbar" :class="!email.attList?.length ? 'bottom-distance' : ''">
            <template v-if="showTranslation && translationData">
              <pre class="email-text">{{ translationData.body }}</pre>
            </template>
            <template v-else>
              <ShadowHtml class="shadow-html" :html="displayHtml" v-if="email.content" />
              <pre v-else class="email-text" >{{email.text}}</pre>
            </template>
          </el-scrollbar>
          <div class="att" v-if="email.attList?.length > 0">
            <div class="att-title">
              <span>{{$t('attachments')}}</span>
              <span>{{$t('attCount',{total: email.attList.length})}}</span>
            </div>
            <div class="att-box">

              <div class="att-item" v-for="att in email.attList" :key="att.attId">
                <div class="att-icon" @click="showImage(att)">
                  <Icon v-bind="getIconByName(att.filename)" />
                </div>
                <div class="att-name" @click="showImage(att)">
                  {{ att.filename }}
                </div>
                <div class="att-size">{{ formatBytes(att.size) }}</div>
                <div class="opt-icon att-icon">
                  <Icon v-if="isImage(att.filename)" icon="lucide:eye" width="22" height="22" @click="showImage(att)"/>
                  <Icon icon="lucide:file-text" width="22" height="22" :title="$t('attExtract')" @click="extractAtt(att)"/>
                  <a :href="att.url || cvtR2Url(att.key)" download>
                    <Icon icon="lucide:download" width="22" height="22"/>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </el-scrollbar>
    <!-- 悬浮快捷图标栏：安全评估/AI摘要/加载图片/翻译/验证链接按需展开 -->
    <div class="cm-rail" v-if="email.emailId">
      <el-tooltip v-if="email.type === 0" effect="dark" placement="bottom" :show-after="300" :content="$t('securityAssessment')">
        <button type="button" class="cm-rail-btn" :class="{active: activePanel==='security'}" @click="togglePanel('security')">
          <Icon :icon="riskLevel(email)==='low' ? 'lucide:shield-check' : 'lucide:shield-alert'" width="18" height="18"/>
          <span class="cm-rail-dot" :class="'cm-auth-'+riskLevel(email)"></span>
        </button>
      </el-tooltip>
      <el-tooltip v-if="aiSummaryEnabled" effect="dark" placement="bottom" :show-after="300" :content="$t('aiSummary')">
        <button type="button" class="cm-rail-btn" :class="{active: activePanel==='summary'}" @click="togglePanel('summary')">
          <Icon icon="lucide:sparkles" width="18" height="18"/>
          <span v-if="aiSummaryData" class="cm-rail-dot cm-auth-low"></span>
        </button>
      </el-tooltip>
      <el-tooltip v-if="hasRemoteImages && !imagesLoaded" effect="dark" placement="bottom" :show-after="300" :content="$t('loadImages')">
        <button type="button" class="cm-rail-btn" :class="{active: activePanel==='images'}" @click="togglePanel('images')">
          <Icon icon="lucide:image" width="18" height="18"/>
          <span class="cm-rail-dot cm-auth-medium"></span>
        </button>
      </el-tooltip>
      <el-tooltip v-if="aiSummaryEnabled" effect="dark" placement="bottom" :show-after="300" :content="$t('aiTranslate')">
        <button type="button" class="cm-rail-btn" :class="{active: activePanel==='translate' || showTranslation}" @click="togglePanel('translate')">
          <Icon icon="lucide:languages" width="18" height="18"/>
          <span v-if="showTranslation" class="cm-rail-dot cm-auth-low"></span>
        </button>
      </el-tooltip>
      <el-tooltip v-if="verifyLink" effect="dark" placement="bottom" :show-after="300" :content="$t('verifyLinkDetected')">
        <button type="button" class="cm-rail-btn" :class="{active: activePanel==='link'}" @click="togglePanel('link')">
          <Icon icon="lucide:link" width="18" height="18"/>
          <span class="cm-rail-dot cm-auth-low"></span>
        </button>
      </el-tooltip>
    </div>
    <div v-if="activePanel" class="cm-rail-panel">
      <div class="cm-rail-panel-head">
        <span>{{ $t(activePanel==='security' ? 'securityAssessment' : activePanel==='summary' ? 'aiSummary' : activePanel==='images' ? 'loadImages' : activePanel==='translate' ? 'aiTranslate' : 'verifyLinkDetected') }}</span>
        <button type="button" class="cm-rail-close" @click="activePanel=null"><Icon icon="lucide:x" width="15" height="15"/></button>
      </div>
      <div v-if="activePanel==='security'" class="cm-rail-panel-body">
        <div class="cm-security-level" v-if="authAssessed(email)">{{ $t(riskLevel(email)==='high' ? 'riskHigh' : riskLevel(email)==='medium' ? 'riskMedium' : 'riskLow') }} · {{ $t('authRisk', {score: email.riskScore}) }}</div>
        <div v-if="!authAssessed(email)" class="cm-security-note">{{ $t('authNotAssessedDesc') }}</div>
        <template v-else>
          <div v-for="row in authRows" :key="row.name" class="cm-security-row">
            <span class="cm-security-name">{{ row.name }}</span>
            <span class="cm-security-result" :class="'cm-auth-' + (row.value==='pass' ? 'low' : row.value==='fail' ? 'high' : 'medium')">{{ $t(authResultKey(row.value)) }}</span>
            <span class="cm-security-desc">{{ $t(row.desc) }}</span>
          </div>
        </template>
      </div>
      <div v-else-if="activePanel==='summary'" class="cm-rail-panel-body">
        <div class="cm-rail-ops">
          <span v-if="aiSummaryData?.cached" class="cm-ai-tag">{{ $t('aiSummaryCached') }}</span>
          <span v-if="aiSummaryData?.truncated" class="cm-ai-tag">{{ $t('aiSummaryTruncated') }}</span>
          <button type="button" class="cm-sender-action" :disabled="aiSummaryLoading" @click="generateAiSummary(!!aiSummaryData)">{{ aiSummaryLoading ? $t('aiSummaryGenerating') : aiSummaryData ? $t('aiSummaryRegenerate') : $t('aiSummaryGenerate') }}</button>
        </div>
        <div v-if="aiSummaryData" class="cm-ai-body">
          <p class="cm-ai-summary">{{ aiSummaryData.summary }}</p>
          <template v-for="section in aiSummarySections" :key="section.key">
            <div v-if="section.items.length" class="cm-ai-section">
              <div class="cm-ai-section-title">{{ $t(section.label) }}</div>
              <ul><li v-for="(item, idx) in section.items" :key="idx">{{ item }}</li></ul>
            </div>
          </template>
        </div>
      </div>
      <div v-else-if="activePanel==='images'" class="cm-rail-panel-body">
        <p class="cm-security-note">{{ $t('remoteImagesBlocked') }}</p>
        <button type="button" class="cm-sender-action" @click="imagesLoaded=true; activePanel=null">{{ $t('loadImages') }}</button>
      </div>
      <div v-else-if="activePanel==='translate'" class="cm-rail-panel-body">
        <div v-if="showTranslation && translationData" class="cm-rail-ops">
          <span>{{ $t(translationData.target==='zh' ? 'aiTranslatedToZh' : 'aiTranslatedToEn') }}</span>
          <span v-if="translationData.cached" class="cm-ai-tag">{{ $t('aiSummaryCached') }}</span>
          <span v-if="translationData.truncated" class="cm-ai-tag">{{ $t('aiTranslateTruncated') }}</span>
        </div>
        <div class="cm-rail-ops">
          <button type="button" class="cm-sender-action" :disabled="aiTranslateLoading" @click="toggleTranslate">{{ aiTranslateLoading ? $t('aiTranslating') : showTranslation ? $t('aiTranslateShowOriginal') : $t('aiTranslate') }}</button>
          <button type="button" class="cm-sender-action" :disabled="aiTranslateLoading" @click="onTranslateCommand('zh')">{{ $t('aiTranslateToZh') }}</button>
          <button type="button" class="cm-sender-action" :disabled="aiTranslateLoading" @click="onTranslateCommand('en')">{{ $t('aiTranslateToEn') }}</button>
        </div>
      </div>
      <div v-else-if="activePanel==='link'" class="cm-rail-panel-body">
        <p class="cm-security-note">{{ $t('verifyLinkHint') }}</p>
        <div class="cm-link-url" :title="verifyLink">{{ verifyLink }}</div>
        <div class="cm-rail-ops">
          <button type="button" class="cm-sender-action" @click="copyText(verifyLink)"><Icon icon="lucide:copy" width="15" height="15"/> {{ $t('copy') }}</button>
          <a class="cm-sender-action cm-link-open" :href="verifyLink" target="_blank" rel="noopener noreferrer"><Icon icon="lucide:external-link" width="15" height="15"/> {{ $t('verifyLinkOpen') }}</a>
        </div>
      </div>
    </div>
    <el-image-viewer
        v-if="showPreview"
        :url-list="srcList"
        show-progress
        @close="showPreview = false"
    />
    <el-dialog v-model="attTextShow" :title="attTextTitle" width="min(680px, 92vw)">
      <div v-if="attTextLoading" class="cm-att-text-loading">{{ $t('attExtracting') }}</div>
      <pre v-else class="cm-att-text">{{ attText }}</pre>
      <template #footer>
        <span class="cm-att-text-note">{{ $t('attExtractNote') }}</span>
        <el-button @click="copyText(attText)" :disabled="!attText">{{ $t('copy') }}</el-button>
        <el-button type="primary" @click="attTextShow = false">{{ $t('confirm') }}</el-button>
      </template>
    </el-dialog>
    <snoozePicker ref="snoozePickerRef" @pick="onSnoozePick" />
  </div>
</template>
<script setup>
import ShadowHtml from '@/components/shadow-html/index.vue'
import {computed, reactive, ref, watch, onMounted, onUnmounted, nextTick} from "vue";
import {useRouter} from 'vue-router'
import {ElMessage, ElMessageBox} from 'element-plus'
import {emailDelete, emailRead, emailUnread, emailMove, emailSnooze, recycleRestore, recycleDelete, emailAiSummary, emailAiTranslate, emailAttText} from "@/request/email.js";
import {extractVerifyLink} from "@/utils/verify-link.js";
import snoozePicker from "@/components/snooze-picker/index.vue";
import contactHistory from "@/components/contact-history/index.vue";
import {useContactStore} from "@/store/contact.js";
import {contactAdd} from "@/request/contact.js";
import {authAssessed, authPassCount, riskLevel, authResultKey} from "@/utils/auth-badge.js";
import {Icon} from "@iconify/vue";
import {useEmailStore} from "@/store/email.js";
import {useAccountStore} from "@/store/account.js";
import {useUserStore} from "@/store/user.js";
import {formatDetailDate} from "@/utils/day.js";
import {starAdd, starCancel} from "@/request/star.js";
import {getExtName, formatBytes} from "@/utils/file-utils.js";
import {cvtR2Url,toOssDomain} from "@/utils/convert.js";
import {getIconByName} from "@/utils/icon-utils.js";
import {useSettingStore} from "@/store/setting.js";
import {allEmailDelete} from "@/request/all-email.js";
import {hasPerm} from "@/perm/perm.js";
import {useUiStore} from "@/store/ui.js";
import {useI18n} from "vue-i18n";
import {EmailUnreadEnum} from "@/enums/email-enum.js";
const { t } = useI18n()
const props = defineProps({ embedded: { type: Boolean, default: false } })

const uiStore = useUiStore();
const settingStore = useSettingStore();
const accountStore = useAccountStore();
const userStore = useUserStore();
const emailStore = useEmailStore();
const contactStore = useContactStore();
const historyRef = ref(null);
contactStore.fetchList();
const router = useRouter()
const sendNameRef = ref(null)
const senderWrapped = ref(false)
let senderResizeObserver = null

const showPreview = ref(false)
const boxRef = ref(null)
const isFullscreen = ref(false)
const imagesLoaded = ref(false)
const srcList = reactive([])


const email = computed(() => emailStore.contentData.email || {
  emailId: 0,
  attList: [],
  content: '',
  text: '',
  recipient: '[]',
})

const ccText = computed(() => formateReceive(email.value.cc))
// 阅读栏动作按「是否本人邮件 + 收发类型 + 来源」显隐，不再被 delType/showStar/showReply
// 标志裁剪（全部邮件本人邮件此前被写死 showStar/showReply=false 且 delType=physics，
// 导致星标/稍后/归档/垃圾/文件夹/标签/回复/转发全部消失）。
// 他人邮件/无人收件只保留权限内动作（复制/删除/全屏/关闭/回复/转发），后端归属校验不变。
const OWN_SOURCES = ['email','send','star','archive','spam','snoozed','folder','custom-folder','tag','search','recycle']
// C11：无人收件（delType=physics）删除挂 all-email:delete，其余 email:delete
const canDelete = computed(() => emailStore.contentData.delType === 'physics'
  ? hasPerm('all-email:delete') : hasPerm('email:delete'))
const isRecycle = computed(() => emailStore.contentData.delType === 'recycle' || emailStore.contentData.source === 'recycle')
const isOwnEmail = computed(() => {
  if (OWN_SOURCES.includes(emailStore.contentData.source)) return true
  if (['logic','recycle'].includes(emailStore.contentData.delType)) return true
  const uid = Number(userStore.user?.userId) || 0
  return uid > 0 && Number(email.value?.userId) === uid
})
const canOrganize = computed(() => isOwnEmail.value && !isRecycle.value)
const canReceiveOrganize = computed(() => canOrganize.value && Number(email.value?.type) === 0)
const canReplyForward = computed(() => !isRecycle.value && !!email.value?.emailId)

const senderInitial = computed(() => String(email.value.name || email.value.sendEmail || '?').trim().charAt(0).toUpperCase() || '?')
const ownAvatarUrl = computed(() => {
  const url = userStore.user?.avatarUrl
  if (!url || !email.value.sendEmail) return ''
  const own = new Set([userStore.user?.email, ...(accountStore.accounts || []).map(a => a.email)].filter(Boolean).map(e => e.toLowerCase()))
  return own.has(String(email.value.sendEmail).toLowerCase()) ? url : ''
})
function providerLabel(key) {
  return {resend: 'Resend', plunk: 'Plunk', ahasend: 'AhaSend', cloudflare: 'Cloudflare', internal: '站内'}[key] || key
}
const hasRemoteImages = computed(() => /<img[^>]+src\s*=\s*["'](https?:|\/proxy\?)/i.test(email.value.content || ''))
const displayHtml = computed(() => {
  const html = formatImage(email.value.content)
  if (imagesLoaded.value || !hasRemoteImages.value) return html
  return html.replace(/(<img[^>]+src\s*=\s*["'])(?:https?:[^"']*|\/proxy\?[^"']*)(["'])/gi,
    '$1data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==$2')
})
watch(() => email.value?.emailId, () => { imagesLoaded.value = false })

// AI 批次：验证链接（收信时已提取存库；旧邮件打开时前端即时提取兜底）
const verifyLink = computed(() => {
  if (email.value?.verifyLink) return email.value.verifyLink
  if (Number(email.value?.type) !== 0) return ''
  try {
    return extractVerifyLink({subject: email.value?.subject, text: email.value?.text, html: email.value?.content})
  } catch { return '' }
})

// AI 批次：AI 摘要（手动触发，服务端缓存；失败降级提示不影响阅读）
const aiSummaryEnabled = computed(() => Number(settingStore.settings?.aiSummaryEnabled ?? 1) === 1)
const aiSummaryLoading = ref(false)
const aiSummaryLocal = ref(null)
const aiSummaryData = computed(() => {
  if (aiSummaryLocal.value && aiSummaryLocal.value.emailId === email.value?.emailId) return aiSummaryLocal.value.data
  const raw = email.value?.aiSummary
  if (!raw) return null
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    return parsed?.summary ? {...parsed, cached: true} : null
  } catch { return null }
})
const aiSummarySections = computed(() => {
  const d = aiSummaryData.value || {}
  return [
    {key: 'keyPoints', label: 'aiSummaryKeyPoints', items: d.keyPoints || []},
    {key: 'amounts', label: 'aiSummaryAmounts', items: d.amounts || []},
    {key: 'dates', label: 'aiSummaryDates', items: d.dates || []},
    {key: 'todos', label: 'aiSummaryTodos', items: d.todos || []},
    {key: 'links', label: 'aiSummaryLinks', items: d.links || []},
    {key: 'replyPoints', label: 'aiSummaryReplyPoints', items: d.replyPoints || []},
  ]
})
async function generateAiSummary(force) {
  if (!email.value?.emailId || aiSummaryLoading.value) return
  const emailId = email.value.emailId
  aiSummaryLoading.value = true
  try {
    const data = await emailAiSummary(emailId, force)
    aiSummaryLocal.value = {emailId, data}
    if (emailStore.detailMap[emailId]) emailStore.detailMap[emailId].aiSummary = JSON.stringify(data)
  } catch (e) {
    ElMessage({message: e?.message || t('aiSummaryFailed'), type: 'warning', plain: true})
  } finally {
    aiSummaryLoading.value = false
  }
}

// AI 翻译：工具栏一键自动判向，下拉可选目标语言；译文替换正文/标题，可切回原文
const aiTranslateLoading = ref(false)
const translationLocal = ref(null)
const showTranslation = ref(false)
const translationData = computed(() =>
  translationLocal.value && translationLocal.value.emailId === email.value?.emailId
    ? translationLocal.value.data : null)
watch(() => email.value?.emailId, () => { showTranslation.value = false })
async function runTranslate(target) {
  if (!email.value?.emailId || aiTranslateLoading.value) return
  const emailId = email.value.emailId
  aiTranslateLoading.value = true
  try {
    const data = await emailAiTranslate(emailId, target)
    translationLocal.value = {emailId, data}
    showTranslation.value = true
  } catch (e) {
    ElMessage({message: e?.message || t('aiTranslateFailed'), type: 'warning', plain: true})
  } finally {
    aiTranslateLoading.value = false
  }
}
function toggleTranslate() {
  if (showTranslation.value) { showTranslation.value = false; return }
  if (translationData.value) { showTranslation.value = true; return }
  runTranslate('auto')
}
function onTranslateCommand(target) { runTranslate(target) }

async function copyText(text) {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    ElMessage({message: t('copySuccessMsg'), type: 'success', plain: true})
  } catch { ElMessage({message: t('copyFailMsg'), type: 'error', plain: true}) }
}
async function addSenderToContacts() {
  await contactAdd({name: email.value.name || '', email: email.value.sendEmail});
  await contactStore.fetchList(true);
  ElMessage({message: t('contactAddedMsg'), type: 'success', plain: true});
}
function markReadNow() {
  if (!email.value?.emailId || !canOrganize.value) return
  email.value.unread = EmailUnreadEnum.READ
  emailStore.markListRead(email.value.emailId)
  emailRead([email.value.emailId])
}
function markUnreadNow() {
  if (!email.value?.emailId || !canOrganize.value) return
  const emailId = email.value.emailId
  emailUnread([emailId]).then(() => {
    email.value.unread = EmailUnreadEnum.UNREAD
    emailStore.markListUnread(emailId)
    ElMessage({message: t('unreadMsg'), type: 'success', plain: true})
    handleBack()
  })
}
// fork 新增（第三批）：稍后提醒 + 安全评估
const snoozePickerRef = ref(null)
const activePanel = ref(null)
function togglePanel(name) { activePanel.value = activePanel.value === name ? null : name }
const authRows = computed(() => [
  {name: 'SPF', value: email.value.authSpf, desc: 'authSpfDesc'},
  {name: 'DKIM', value: email.value.authDkim, desc: 'authDkimDesc'},
  {name: 'DMARC', value: email.value.authDmarc, desc: 'authDmarcDesc'},
])
watch(() => email.value?.emailId, () => { activePanel.value = null })
function formatSnooze(ts) {
  const d = new Date(ts)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
function onSnoozePick(until) {
  if (!email.value?.emailId) return
  const emailId = email.value.emailId
  emailSnooze([emailId], until).then(() => {
    email.value.snoozeUntil = until
    if (emailStore.detailMap[emailId]) emailStore.detailMap[emailId].snoozeUntil = until
    ElMessage({message: t(until ? 'snoozedMsg' : 'snoozeCancelledMsg'), type: 'success', plain: true})
    if (until && emailStore.contentData.source === 'email') {
      emailStore.markDeleted([emailId]);
      handleBack()
    }
    // 全部邮件/搜索/星标/标签等跨文件夹来源：设置提醒后保留阅读，只更新状态
    if (!until && emailStore.contentData.source === 'snoozed') {
      emailStore.markDeleted([emailId]);
      handleBack()
    }
  })
}
function moveCurrent(folder) {
  if (!email.value?.emailId) return
  const emailId = email.value.emailId
  emailMove([emailId], folder).then(() => {
    email.value.folder = folder
    if (emailStore.detailMap[emailId]) emailStore.detailMap[emailId].folder = folder
    email.value.customFolderId = 0
    email.value.snoozeUntil = null
    ElMessage({message: t(folder === 1 ? 'archivedMsg' : folder === 2 ? 'spamMsg' : 'inboxMsg'), type: 'success', plain: true})
    // 文件夹专属来源移出列表并关闭；全部邮件/搜索/星标/标签保留阅读
    if (['email','archive','spam','snoozed','folder','custom-folder'].includes(emailStore.contentData.source)) {
      emailStore.markDeleted([emailId]);
      handleBack()
    }
  })
}
// fork 新增（第二批）：移到自定义文件夹 / 打标签
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen()
  else boxRef.value?.requestFullscreen?.()
}
function onFullscreenChange() { isFullscreen.value = !!document.fullscreenElement }

const sentViaEmail = computed(() => {
  const raw = String(email.value.senderEmail || '').trim()
  if (!raw) return ''
  const matched = raw.match(/<([^>]+)>/)
  const address = (matched ? matched[1] : raw).trim()
  if (!address || address.toLowerCase() === String(email.value.sendEmail || '').trim().toLowerCase()) return ''
  return address
})

watch(() => accountStore.currentAccountId, () => {
  if (props.embedded) {
    emailStore.splitOpen = false
    emailStore.contentData.email = null
  } else {
    handleBack()
  }
})

let readRequesting = false

function contentWidth(el) {
  const range = document.createRange()
  range.selectNodeContents(el)
  const width = range.getBoundingClientRect().width
  range.detach()
  return width
}

function updateSenderWrap() {
  const root = sendNameRef.value
  if (!root) return
  const name = root.querySelector('.send-name-title')
  const mail = root.querySelector('.send-email')
  const tag = root.querySelector('.sent-via')
  if (!name || !mail) {
    senderWrapped.value = false
    return
  }
  const gap = 6
  let need = contentWidth(name) + gap + contentWidth(mail)
  if (tag) need += gap + contentWidth(tag)
  senderWrapped.value = need > root.clientWidth + 0.5
}


function tryMarkRead() {
  if (!emailStore.contentData.showUnread || readRequesting || !canOrganize.value) return
  const current = email.value
  if (!current?.emailId || current.unread !== EmailUnreadEnum.UNREAD) return

  // 等详情数据就绪（detailMap 已写入，或正文已有内容）再标已读
  const full = emailStore.detailMap[current.emailId]
  const detailReady = !!full || !!(current.content || current.text)
  if (!detailReady) return

  readRequesting = true
  const emailId = current.emailId
  current.unread = EmailUnreadEnum.READ
  if (emailStore.detailMap[emailId]) {
    emailStore.detailMap[emailId].unread = EmailUnreadEnum.READ
  }
  emailStore.markListRead(emailId)
  emailRead([emailId]).finally(() => {
    readRequesting = false
  })
}

watch(
  () => [
    email.value?.emailId,
    email.value?.content,
    email.value?.text,
    emailStore.detailMap[email.value?.emailId]
  ],
  () => tryMarkRead(),
  { flush: 'post' }
)

watch(
  () => [email.value?.name, email.value?.sendEmail, sentViaEmail.value],
  () => nextTick(updateSenderWrap)
)

onMounted(() => {
  document.addEventListener('fullscreenchange', onFullscreenChange)
  tryMarkRead()
  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('cm-shortcut', onShortcutAction);
  senderResizeObserver = new ResizeObserver(() => updateSenderWrap())
  if (sendNameRef.value) senderResizeObserver.observe(sendNameRef.value)
  nextTick(updateSenderWrap)
})

onUnmounted(() => {
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  emailStore.contentData.showUnread = false;
  readRequesting = false
  window.removeEventListener('keydown', handleKeyDown);
  window.removeEventListener('cm-shortcut', onShortcutAction);
  senderResizeObserver?.disconnect()
})

function handleKeyDown(event) {
  if (event.key !== 'Escape') return;
  if (showPreview.value) return;
  if (document.querySelector('.el-message-box')) return;
  const writeBox = document.querySelector('.write-box');
  if (writeBox && writeBox.offsetParent !== null) return;
  handleBack();
}

function openReply() {
  uiStore.writerRef.openReply(email.value)
}

function openForward() {
  uiStore.writerRef.openForward(email.value)
}

// AI/借鉴第二批：全局快捷键 R 回复 / F 转发 / E 归档（命令面板派发，输入时已拦截）
function onShortcutAction(e) {
  if (!email.value?.emailId) return
  if (e.detail === 'reply' && canReplyForward.value) openReply()
  else if (e.detail === 'forward' && canReplyForward.value) openForward()
  else if (e.detail === 'archive' && canReceiveOrganize.value && email.value.folder !== 1) moveCurrent(1)
}

// AI/借鉴第二批：附件文本提取（结果弹窗可复制；提取后重新生成 AI 摘要会包含附件要点）
const attTextShow = ref(false)
const attTextLoading = ref(false)
const attText = ref('')
const attTextTitle = ref('')
async function extractAtt(att) {
  attTextTitle.value = att.filename || t('attExtract')
  attText.value = ''
  attTextShow.value = true
  attTextLoading.value = true
  try {
    const data = await emailAttText(att.attId)
    attText.value = data.text || ''
  } catch (e) {
    attTextShow.value = false
    ElMessage({message: e?.message || t('attExtractFailed'), type: 'warning', plain: true})
  } finally {
    attTextLoading.value = false
  }
}

function toMessage(message) {
  return  message ? JSON.parse(message).message : '';
}

function formatImage(content) {
  content = content || '';
  const domain = settingStore.settings.r2Domain;
  return content.replace(/{{domain}}/g, toOssDomain(domain) + '/');
}

function showImage(att) {
  if (!isImage(att?.filename || att?.key || '')) return;
  const url = att.url || cvtR2Url(att.key)
  srcList.length = 0
  srcList.push(url)
  showPreview.value = true
}

function isImage(filename) {
  return ['png', 'jpg', 'jpeg', 'bmp', 'gif','jfif'].includes(getExtName(filename))
}

function formateReceive(recipient) {
  if (!recipient) return ''
  recipient = JSON.parse(recipient)
  return recipient.map(item => item.address).join(', ')
}

function changeStar() {
  if (email.value.isStar) {
    email.value.isStar = 0;
    starCancel(email.value.emailId).then(() => {
      email.value.isStar = 0;
      emailStore.cancelStarEmailId = email.value.emailId
      setTimeout(() => emailStore.cancelStarEmailId = 0)
      emailStore.starScroll?.deleteEmail([email.value.emailId])
    }).catch((e) => {
      console.error(e)
      email.value.isStar = 1;
    })
  } else {
    email.value.isStar = 1;
    starAdd(email.value.emailId).then(() => {
      email.value.isStar = 1;
      emailStore.addStarEmailId = email.value.emailId
      setTimeout(() => emailStore.addStarEmailId = 0)
      emailStore.starScroll?.addItem(email.value)
    }).catch((e) => {
      console.error(e)
      email.value.isStar = 0;
    })
  }
}

const handleBack = () => {
  if (props.embedded) {
    emailStore.splitOpen = false
    emailStore.contentData.email = null
    return
  }
  router.back()
}

const handleRecycleRestore = () => {
  recycleRestore([email.value.emailId]).then((count) => {
    if (count === 0) {
      ElMessage({message: t('opNoEffect'), type: 'warning', plain: true})
      window.dispatchEvent(new CustomEvent('cm-refresh-list'))
      return
    }
    ElMessage({message: t('recycleRestored'), type: 'success', plain: true})
    emailStore.markDeleted([email.value.emailId]);
    handleBack()
  })
}

const handleDelete = () => {
  ElMessageBox.confirm(t(emailStore.contentData.delType === 'recycle' ? 'recycleDeleteConfirm' : 'delEmailConfirm'), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => {
    const emailId = email.value.emailId
    const delType = emailStore.contentData.delType
    // 乐观更新：立即从各列表移除并关闭阅读栏，请求失败时广播刷新恢复
    emailStore.markDeleted([emailId])
    handleBack()
    const req = delType === 'recycle' ? recycleDelete(emailId)
      : delType === 'logic' ? emailDelete(emailId)
      : allEmailDelete(emailId)
    req.then((data) => {
      if (data === 0 || data?.count === 0) {
        ElMessage({message: t('opNoEffect'), type: 'warning', plain: true})
        window.dispatchEvent(new CustomEvent('cm-refresh-list'))
        return
      }
      ElMessage({message: t('delSuccessMsg'), type: 'success', plain: true})
    }).catch(() => {
      window.dispatchEvent(new CustomEvent('cm-refresh-list'))
    })
  }).catch(() => {})
}
</script>
<style scoped lang="scss">
.box {
  height: 100%;
  overflow: hidden;
}

.header-actions {
  padding: 9px 15px 9px;
  display: flex;
  align-items: center;
  gap: 20px;
  box-shadow: var(--header-actions-border);
  font-size: 18px;
  .star {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 21px;
  }
  .icon {
    cursor: pointer;
  }
}


.scrollbar {
  height: calc(100% - 38px);
  width: 100%;
}

.container {
  font-size: 14px;
  padding-left: 20px;
  padding-right: 64px;
  padding-top: 10px;
  @media (max-width: 1023px) {
    padding-left: 15px;
    padding-right: 15px;
  }

  .email-title {
    font-size: 20px;
    font-weight: bold;
    margin-bottom: 10px;
  }

  .htm-scrollbar {
  }

  .content {
    display: flex;
    flex-direction: column;

    .att {
      margin-top: 30px;
      margin-bottom: 30px;
      border: 1px solid var(--light-border-color);
      padding: 14px;
      border-radius: var(--cm-radius-md);
      width: fit-content;
      .att-box {
        min-width: min(410px,calc(100vw - 60px));
        max-width: 600px;
        display: grid;
        gap: 12px;
        grid-template-rows: 1fr;
      }

      .att-title {
        margin-bottom: 8px;
        display: flex;
        justify-content: space-between;
        span:first-child {
          font-weight: bold;
        }
      }

      .att-item {
        cursor: pointer;
        div {
          align-self: center;
        }
        background: var(--light-ill);
        padding: 5px 7px;
        border-radius: var(--cm-radius-sm);
        align-self: start;
        display: grid;
        grid-template-columns: auto 1fr auto auto;
        .att-icon {
          display: grid;
        }

        .att-size {
          color: var(--secondary-text-color);
        }

        .att-name {
          margin-left: 8px;
          margin-right: 8px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          word-break: break-all;
        }

        .att-image {
          width: 60px;
          height: 60px;
          object-fit: contain;
        }

        .opt-icon {
          padding-left: 10px;
          color: var(--secondary-text-color);
          align-items: center;
          display: flex;
          gap: 8px;
          cursor: pointer;
          a {
            color: var(--secondary-text-color);
            align-items: center;
            display: flex;
          }
        }
      }
    }

    .email-info {

      border-bottom: 1px solid var(--light-border-color);
      margin-bottom: 20px;
      padding-bottom: 8px;
      @media (max-width: 1024px) {
        margin-bottom: 15px;
      }
      .date {
        color: var(--regular-text-color);
        margin-bottom: 6px;
      }

      .email-msg {
        max-width: 400px;
        width: fit-content;
        margin-bottom: 15px;
      }

      .address-meta {
        display: grid;
        grid-template-columns: max-content minmax(0, 1fr);
        column-gap: 10px;
        row-gap: 6px;
        align-items: baseline;
      }

      .send,
      .receive {
        display: contents;
      }

      .send {
        .send-name {
          color: var(--regular-text-color);
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          column-gap: 6px;

          .send-email {
            max-width: 100%;
            overflow-wrap: anywhere;
          }

          &.is-wrapped {
            .send-name-title {
              order: 1;
            }

            .sent-via {
              order: 2;
            }

            .send-email {
              order: 3;
              flex-basis: 100%;
            }
          }
        }
      }

      .receive {
        .receive-email {
          max-width: 700px;
          word-break: break-word;
        }
        span:nth-child(2) {
          color: var(--regular-text-color);
        }
      }

      .date {
        grid-column: 1 / -1;
      }

      .send-source,
      .source {
        white-space: nowrap;
        font-weight: bold;
        text-align: left;
      }
    }
  }
}

.shadow-html::after  {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: var(--message-block-color); /* 半透明黑色蒙层 */
  pointer-events: none; /* 不影响点击 */
}

.email-text {
  font-family: inherit;
  white-space: pre-wrap;
  word-break: break-word;
  margin: 0;
}

.bottom-distance {
  margin-bottom: 30px;
}



.cm-tag-dot {
  display: inline-block; width: 9px; height: 9px; border-radius: 50%;
  margin-right: 7px; flex-shrink: 0;
}
/* fork 新增（第三批）：认证徽标 / 安全评估条 / 提醒横幅 */
.cm-auth-pill {
  display: inline-flex; align-items: center; gap: 4px; cursor: pointer;
  border: 1px solid currentColor; border-radius: var(--cm-radius-pill);
  padding: 0 8px; margin-left: 8px; font-size: 11.5px; line-height: 19px;
  font-weight: normal; vertical-align: 2px; white-space: nowrap;
}
.cm-auth-low { color: var(--el-color-success); }
.cm-auth-medium { color: var(--el-color-warning); }
.cm-auth-high { color: var(--el-color-danger); }
.cm-security-bar {
  border: 1px solid var(--el-border-color-light); border-radius: var(--cm-radius-lg);
  margin: 10px 0 2px; overflow: hidden; font-size: 13px;
}
.cm-security-low { background: var(--el-color-success-light-9); }
.cm-security-medium { background: var(--el-color-warning-light-9); }
.cm-security-high { background: var(--el-color-danger-light-9); }
.cm-security-unknown { background: var(--el-fill-color-light); }
.cm-security-head {
  display: flex; align-items: center; gap: 7px; width: 100%;
  padding: 8px 12px; background: transparent; border: 0; color: inherit;
  cursor: pointer; font-size: 13px; text-align: left;
}
.cm-security-level { margin-left: auto; opacity: .75; }
.cm-security-detail { padding: 2px 12px 10px; display: flex; flex-direction: column; gap: 5px; }
.cm-security-row { display: flex; align-items: baseline; gap: 10px; }
.cm-security-name { font-weight: 600; width: 52px; flex-shrink: 0; }
.cm-security-result { width: 56px; flex-shrink: 0; }
.cm-security-desc { opacity: .65; }
.cm-security-note { opacity: .65; line-height: 1.6; }
.cm-snooze-banner {
  display: flex; align-items: center; gap: 7px; margin: 10px 0 2px;
  border: 1px solid var(--el-border-color-light); border-radius: var(--cm-radius-lg);
  padding: 8px 12px; font-size: 13px; background: var(--el-fill-color-light);
}
.cm-snooze-banner button {
  margin-left: auto; background: transparent; border: 0; cursor: pointer;
  color: var(--el-color-primary); font-size: 13px;
}

.cm-sender-actions { margin-left: auto; display: flex; gap: 8px; flex-shrink: 0; }
.cm-sender-action { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--cm-border, rgba(0,0,0,.1)); background: transparent; color: inherit; border-radius: var(--cm-radius-pill); padding: 4px 10px; font-size: 12px; cursor: pointer; opacity: .85; }
.cm-sender-action:hover { opacity: 1; }
/* AI 批次：验证链接卡 + AI 摘要卡 */
.cm-link-card { cursor: default; }
.cm-link-url { font-size: 12px; color: var(--el-color-primary); margin-top: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.cm-link-ops { display: inline-flex; gap: 8px; flex-shrink: 0; }
.cm-link-open { text-decoration: none; }
.cm-ai-card {
  margin: 0 0 14px; padding: 12px 16px; border-radius: var(--cm-radius-lg);
  background: var(--el-fill-color-light); border: 1px solid var(--el-border-color-lighter, var(--el-border-color));
}
.cm-ai-head { display: flex; align-items: center; gap: 8px; }
.cm-ai-title { font-weight: 600; }
.cm-ai-tag { font-size: 11px; opacity: .65; border: 1px solid var(--el-border-color); border-radius: var(--cm-radius-pill); padding: 0 7px; line-height: 18px; }
.cm-ai-btn { margin-left: auto; }
.cm-ai-btn:disabled { opacity: .55; cursor: default; }
.cm-translate-btns { display: inline-flex; align-items: center; gap: 2px; }
.cm-translate-arrow { padding-left: 2px; padding-right: 2px; }
.cm-translate-bar { display: flex; align-items: center; gap: 8px; margin: 0 0 14px; padding: 8px 12px;
  border: 1px solid var(--el-border-color-light); border-radius: var(--cm-radius-lg);
  background: var(--el-fill-color-light); font-size: 13px; }
.cm-translate-bar button { margin-left: auto; background: transparent; border: 0; cursor: pointer;
  color: var(--el-color-primary); font-size: 13px; }
.cm-ai-body { margin-top: 10px; font-size: 13.5px; line-height: 1.7; }
.cm-ai-summary { margin: 0; }
.cm-ai-section { margin-top: 8px; }
.cm-ai-section-title { font-weight: 600; font-size: 12.5px; opacity: .8; }
.cm-ai-section ul { margin: 2px 0 0; padding-left: 18px; }
/* AI/借鉴第二批：附件提取弹窗 */
.cm-att-text { max-height: 55vh; overflow: auto; white-space: pre-wrap; word-break: break-word;
  font-size: 13px; line-height: 1.7; margin: 0; font-family: inherit; }
.cm-att-text-loading { padding: 36px; text-align: center; color: var(--regular-text-color); }
.cm-att-text-note { float: left; font-size: 12px; color: var(--regular-text-color); line-height: 32px; }
/* 悬浮快捷图标栏 */
.box { position: relative; }
.cm-rail { position: absolute; left: 50%; transform: translateX(-50%); top: 124px; z-index: 30; display: flex; flex-direction: row; gap: 4px;
  padding: 6px; border-radius: var(--cm-radius-xl); border: 1px solid var(--el-border-color-light);
  background: var(--el-bg-color); box-shadow: 0 4px 18px rgba(0,0,0,.10); }
.cm-rail-btn { position: relative; width: 36px; height: 36px; display: grid; place-items: center;
  border: 0; border-radius: var(--cm-radius-md); background: transparent; color: inherit; cursor: pointer; opacity: .8; }
.cm-rail-btn:hover { opacity: 1; background: var(--el-fill-color-light); }
.cm-rail-btn.active { opacity: 1; background: var(--el-fill-color); color: var(--el-color-primary); }
.cm-rail-dot { position: absolute; top: 5px; right: 5px; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.cm-rail-panel { position: absolute; left: 50%; transform: translateX(-50%); top: 176px; z-index: 31; width: min(380px, calc(100% - 28px));
  max-height: calc(100% - 120px); overflow: auto; border-radius: var(--cm-radius-xl);
  border: 1px solid var(--el-border-color-light); background: var(--el-bg-color);
  box-shadow: 0 10px 32px rgba(0,0,0,.16); font-size: 13px; }
.cm-rail-panel-head { display: flex; align-items: center; justify-content: space-between;
  padding: 12px 16px 10px; font-weight: 600; border-bottom: 1px solid var(--el-border-color-lighter, var(--el-border-color)); }
.cm-rail-close { border: 0; background: transparent; color: inherit; cursor: pointer; display: grid; place-items: center;
  width: 26px; height: 26px; border-radius: var(--cm-radius-sm); }
.cm-rail-close:hover { background: var(--el-fill-color-light); }
.cm-rail-panel-body { padding: 12px 16px 16px; display: flex; flex-direction: column; gap: 10px; line-height: 1.6; }
.cm-rail-ops { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cm-rail-panel .cm-link-url { white-space: normal; word-break: break-all; }
@media (max-width: 767px) {
  .cm-rail { top: auto; bottom: 14px; }
  .cm-rail-panel { top: auto; bottom: 66px; width: min(320px, calc(100% - 12px)); max-height: 70%; }
}
</style>
