<template>
  <!-- AI/借鉴第二批：⌘K 命令面板 + 全局快捷键（借鉴 prism-mail，MIT，原创实现） -->
  <el-dialog v-model="show" width="min(640px, 92vw)" :show-close="false" class="cm-palette-dialog"
             @opened="focusInput" @closed="query = ''; results = []">
    <div class="cm-palette">
      <div class="cm-palette-input">
        <Icon icon="lucide:search" width="18" height="18"/>
        <input ref="inputRef" v-model="query" :placeholder="$t('palettePlaceholder')"
               @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)"
               @keydown.enter.prevent="runActive" @keydown.esc="show = false"/>
        <kbd>esc</kbd>
      </div>
      <div class="cm-palette-list" ref="listRef">
        <template v-if="results.length">
          <div class="cm-palette-group">{{ $t('paletteMails') }}</div>
          <div v-for="(item, i) in results" :key="'m' + item.emailId"
               :class="['cm-palette-item', {active: activeIndex === i}]"
               @mouseenter="activeIndex = i" @click="openMail(item)">
            <span class="cm-palette-title">{{ item.subject || $t('noSubject') }}</span>
            <span class="cm-palette-sub">{{ item.name || item.sendEmail }} · {{ item.toEmail }}</span>
          </div>
        </template>
        <div v-for="group in visibleGroups" :key="group.label">
          <div class="cm-palette-group">{{ group.label }}</div>
          <div v-for="cmd in group.items" :key="cmd.id"
               :class="['cm-palette-item', {active: activeIndex === cmd._idx}]"
               @mouseenter="activeIndex = cmd._idx" @click="run(cmd)">
            <span class="cm-palette-title">{{ cmd.title }}</span>
            <kbd v-if="cmd.key">{{ cmd.key }}</kbd>
          </div>
        </div>
        <div v-if="!results.length && !visibleGroups.length" class="cm-palette-empty">{{ $t('paletteEmpty') }}</div>
      </div>
      <div class="cm-palette-foot">
        <span>↑↓ {{ $t('paletteSelect') }}</span><span>↵ {{ $t('paletteRun') }}</span>
        <span>⌘K {{ $t('paletteOpen') }}</span><span>? {{ $t('paletteHelp') }}</span>
      </div>
    </div>
  </el-dialog>

  <el-dialog v-model="helpShow" :title="$t('paletteHelp')" width="min(520px, 92vw)">
    <div class="cm-shortcuts">
      <div v-for="row in shortcutRows" :key="row.key" class="cm-shortcut-row">
        <kbd>{{ row.key }}</kbd><span>{{ row.label }}</span>
      </div>
    </div>
  </el-dialog>
</template>
<script setup>
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue'
import {useRouter} from 'vue-router'
import {useI18n} from 'vue-i18n'
import {useUiStore} from '@/store/ui.js'
import {useAccountStore} from '@/store/account.js'
import {useEmailStore} from '@/store/email.js'
import {useOrganizeStore} from '@/store/organize.js'
import {THEMES} from '@/theme/themes.js'
import {emailList} from '@/request/email.js'

const {t} = useI18n()
const router = useRouter()
const uiStore = useUiStore()
const accountStore = useAccountStore()
const emailStore = useEmailStore()
const organizeStore = useOrganizeStore()

const show = ref(false)
const helpShow = ref(false)
const query = ref('')
const results = ref([])
const activeIndex = ref(0)
const inputRef = ref(null)
let searchTimer = null

const shortcutRows = computed(() => [
  {key: '⌘K / Ctrl+K', label: t('paletteOpen')},
  {key: 'C', label: t('compose')},
  {key: 'R', label: t('reply')},
  {key: 'F', label: t('forward')},
  {key: 'E', label: t('archiveAction')},
  {key: 'j / k', label: t('paletteNextPrev')},
  {key: '/', label: t('paletteFocusSearch')},
  {key: '?', label: t('paletteHelp')},
])

function nav(path) { return () => router.push(path) }
const commands = computed(() => {
  const list = [
    {id: 'compose', group: t('paletteActions'), title: t('compose'), key: 'C', run: () => uiStore.writerRef?.open()},
    {id: 'reply', group: t('paletteActions'), title: t('reply'), key: 'R', run: () => emitShortcut('reply')},
    {id: 'forward', group: t('paletteActions'), title: t('forward'), key: 'F', run: () => emitShortcut('forward')},
    {id: 'archive', group: t('paletteActions'), title: t('archiveAction'), key: 'E', run: () => emitShortcut('archive')},
    {id: 'help', group: t('paletteActions'), title: t('paletteHelp'), key: '?', run: () => { helpShow.value = true }},
  ]
  const pages = [
    ['allMail', '/all-mail'], ['inbox', '/inbox'], ['sentBox', '/sent'], ['drafts', '/drafts'],
    ['starred', '/starred'], ['snoozed', '/snoozed'], ['archived', '/archived'], ['contacts', '/contacts'],
    ['spamBox', '/spam'], ['recycleBin', '/recycle'], ['rules', '/rules'], ['analytics', '/dashboard'],
    ['settings', '/settings'], ['SystemSettings', '/system-settings'],
  ]
  for (const [labelKey, path] of pages) {
    list.push({id: 'nav' + path, group: t('paletteNavigate'), title: t(labelKey), run: nav(path)})
  }
  for (const f of organizeStore.folders || []) {
    list.push({id: 'folder' + f.folderId, group: t('paletteNavigate'), title: `${t('folders')} · ${f.name}`, run: nav(`/folders/${f.folderId}`)})
  }
  for (const tg of organizeStore.tags || []) {
    list.push({id: 'tag' + tg.tagId, group: t('paletteNavigate'), title: `#${tg.name}`, run: nav(`/tags/${tg.tagId}`)})
  }
  // 切换邮箱：全部收取 + 各账号
  list.push({id: 'acc-all', group: t('paletteMailbox'), title: t('allMailboxes'), run: () => switchAccount(null)})
  for (const acc of accountStore.accounts || []) {
    list.push({id: 'acc' + acc.accountId, group: t('paletteMailbox'), title: acc.email, run: () => switchAccount(acc)})
  }
  for (const theme of THEMES) {
    list.push({id: 'theme' + theme.id, group: t('themeStyle'), title: t(theme.labelKey), run: () => uiStore.setTheme(theme.id)})
  }
  return list
})

const visibleGroups = computed(() => {
  const q = query.value.trim().toLowerCase()
  const filtered = commands.value.filter(c => !q || c.title.toLowerCase().includes(q) || c.group.toLowerCase().includes(q))
  const groups = []
  let idx = results.value.length
  for (const cmd of filtered.slice(0, 40)) {
    let g = groups.find(x => x.label === cmd.group)
    if (!g) { g = {label: cmd.group, items: []}; groups.push(g) }
    g.items.push({...cmd, _idx: idx++})
  }
  return groups
})
const flatCount = computed(() => results.value.length + visibleGroups.value.reduce((n, g) => n + g.items.length, 0))

watch(query, q => {
  activeIndex.value = 0
  clearTimeout(searchTimer)
  const text = q.trim()
  if (text.length < 2) { results.value = []; return }
  searchTimer = setTimeout(async () => {
    try {
      const data = await emailList(0, 1, 0, 0, 8, 0, 0, {global: 1, type: 'all', text})
      const list = Array.isArray(data) ? data : (data?.list || [])
      if (query.value.trim() === text) results.value = list.slice(0, 8)
    } catch { results.value = [] }
  }, 250)
})

function move(delta) {
  const n = flatCount.value
  if (!n) return
  activeIndex.value = (activeIndex.value + delta + n) % n
  nextTick(() => document.querySelector('.cm-palette-item.active')?.scrollIntoView({block: 'nearest'}))
}
function runActive() {
  if (activeIndex.value < results.value.length) { openMail(results.value[activeIndex.value]); return }
  for (const g of visibleGroups.value) {
    const cmd = g.items.find(c => c._idx === activeIndex.value)
    if (cmd) { run(cmd); return }
  }
}
function run(cmd) { show.value = false; cmd.run() }
function openMail(item) {
  show.value = false
  emailStore.contentData = {...emailStore.contentData, email: emailStore.toContentEmail(item), delType: 'logic', source: 'search', showUnread: true, showStar: true, showReply: true}
  emailStore.splitOpen = true
  router.push({path: '/search/messages', query: {emailId: item.emailId}})
}
function switchAccount(acc) {
  if (!acc) {
    const primary = accountStore.accounts.find(a => a.isDefault) || accountStore.accounts[0]
    if (primary) {
      accountStore.currentAccountId = primary.accountId
      accountStore.currentAccount = {...primary, allReceive: 1}
    }
  } else {
    accountStore.currentAccountId = acc.accountId
    accountStore.currentAccount = {...acc, allReceive: 0}
  }
  accountStore.filterVersion++
  router.push('/inbox')
}
function emitShortcut(action) {
  window.dispatchEvent(new CustomEvent('cm-shortcut', {detail: action}))
}
function focusInput() { nextTick(() => inputRef.value?.focus()) }

function isTyping(e) {
  const el = e.target
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
    || !!el.closest?.('.tox-tinymce, .write-box, .el-dialog')
}

function onKeydown(e) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    show.value = !show.value
    return
  }
  if (show.value || helpShow.value || e.metaKey || e.ctrlKey || e.altKey) return
  if (isTyping(e)) return
  const writeBox = document.querySelector('.write-box')
  if (writeBox && writeBox.offsetParent !== null) return
  switch (e.key) {
    case 'c': case 'C': e.preventDefault(); uiStore.writerRef?.open(); break
    case 'r': case 'R': emitShortcut('reply'); break
    case 'f': case 'F': emitShortcut('forward'); break
    case 'e': case 'E': emitShortcut('archive'); break
    case 'j': emitShortcut('next'); break
    case 'k': emitShortcut('prev'); break
    case '/': {
      e.preventDefault()
      const input = document.querySelector('.el-header input, header input')
      input?.focus()
      break
    }
    case '?': helpShow.value = true; break
  }
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>
<style>
.cm-palette-dialog .el-dialog__header { display: none; }
.cm-palette-dialog .el-dialog__body { padding: 0; }
.cm-palette-dialog { border-radius: 16px; overflow: hidden; }
.cm-palette-input { display: flex; align-items: center; gap: 10px; padding: 14px 16px; border-bottom: 1px solid var(--el-border-color); }
.cm-palette-input input { flex: 1; border: 0; outline: 0; background: transparent; font-size: 16px; color: var(--el-text-color-primary); }
.cm-palette-input kbd, .cm-palette-item kbd, .cm-shortcut-row kbd {
  font-family: ui-monospace, monospace; font-size: 11px; padding: 2px 6px; border-radius: 5px;
  border: 1px solid var(--el-border-color); background: var(--el-fill-color-light); color: var(--regular-text-color);
}
.cm-palette-list { max-height: 52vh; overflow-y: auto; padding: 8px; }
.cm-palette-group { font-size: 11px; font-weight: 600; letter-spacing: .06em; color: var(--regular-text-color); padding: 10px 10px 4px; }
.cm-palette-item { display: flex; justify-content: space-between; align-items: center; gap: 12px;
  padding: 9px 10px; border-radius: 9px; cursor: pointer; font-size: 14px; }
.cm-palette-item.active { background: var(--el-color-primary-light-9, var(--el-fill-color-light)); }
.cm-palette-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cm-palette-sub { color: var(--regular-text-color); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 45%; }
.cm-palette-empty { padding: 28px; text-align: center; color: var(--regular-text-color); font-size: 13px; }
.cm-palette-foot { display: flex; gap: 16px; padding: 10px 16px; border-top: 1px solid var(--el-border-color);
  font-size: 12px; color: var(--regular-text-color); flex-wrap: wrap; }
.cm-shortcuts { display: flex; flex-direction: column; gap: 10px; }
.cm-shortcut-row { display: flex; align-items: center; gap: 14px; font-size: 14px; }
.cm-shortcut-row kbd { min-width: 92px; text-align: center; }
</style>
