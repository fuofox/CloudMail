// Cloud Mail 主题系统：8 套可切换主题（纸面/Obsidian 参考 prism-mail 设计手法，MIT）
// 纸面 Editorial、Obsidian、Notion 暖纸各有浅/深双版本；原 id 保持不变，升级不重置已选主题。
// 主题通过 <html data-theme="..."> + CSS 变量生效，见 themes.css。
// 选择持久化在 localStorage（key: cloud-mail-theme），刷新/重新登录后保持。

export const THEME_STORAGE_KEY = 'cloud-mail-theme'
export const DEFAULT_THEME = 'notion'

export const SYSTEM_THEME_ID = 'system'
// 跟随系统：浅色用 Notion 暖纸浅色、深色用 Notion 暖纸深色（同家族成对，2026-12-24 删 Linear/深色 Pro 后改映射）
export const SYSTEM_LIGHT_THEME = 'notion'
export const SYSTEM_DARK_THEME = 'notion-dark'

// 已删除主题迁移：Linear 极简 → Notion 暖纸浅色，深色 Pro → Notion 暖纸深色
const LEGACY_THEME_MAP = { linear: 'notion', dark: 'notion-dark' }
export function migrateThemeId(id) { return LEGACY_THEME_MAP[id] || id }

export const THEMES = [
  {
    id: SYSTEM_THEME_ID,
    labelKey: 'themeSystem',
    dark: false,
    metaColor: '#fbfaf8',
    preview: { bg: 'linear-gradient(105deg,#fbfaf8 50%,#191919 50%)', sidebar: 'linear-gradient(105deg,#f7f6f3 50%,#202020 50%)', surface: 'linear-gradient(105deg,#ffffff 50%,#2a2a2a 50%)', accent: '#d9730d', line: '#d8d5cd', bar: '#a8a5a0' },
  },
  {
    id: 'gmail',
    labelKey: 'themeGmail',
    dark: false,
    metaColor: '#eef3fb',
    preview: { bg: '#eef3fb', sidebar: '#e3ecfa', surface: '#ffffff', accent: '#1a73e8', line: '#d3e3fd', bar: '#c2d7f5' },
  },
  {
    id: 'icloud',
    labelKey: 'themeIcloud',
    dark: false,
    metaColor: '#e8f2fe',
    preview: { bg: 'linear-gradient(135deg,#dbeafe,#f5f3ff 55%,#fdf2f8)', sidebar: 'rgba(255,255,255,.55)', surface: 'rgba(255,255,255,.85)', accent: '#007aff', line: 'rgba(0,122,255,.18)', bar: '#bcd9fb' },
  },
  {
    id: 'editorial',
    labelKey: 'themeEditorial',
    dark: false,
    metaColor: '#f5f2eb',
    preview: { bg: '#f5f2eb', sidebar: '#efe9dc', surface: '#fffefc', accent: '#c84b31', line: '#ddd5c4', bar: '#c9bfa8' },
  },
  {
    id: 'editorial-dark',
    labelKey: 'themeEditorialDark',
    dark: true,
    metaColor: '#171512',
    preview: { bg: '#171512', sidebar: '#1d1a16', surface: '#24211c', accent: '#e0704f', line: '#38322a', bar: '#4a4236' },
  },
  {
    id: 'obsidian-light',
    labelKey: 'themeObsidianLight',
    dark: false,
    metaColor: '#f4f4f6',
    preview: { bg: '#f4f4f6', sidebar: '#ececf0', surface: '#ffffff', accent: '#12a150', line: '#e0e0e6', bar: '#c9c9d4' },
  },
  {
    id: 'obsidian',
    labelKey: 'themeObsidian',
    dark: true,
    metaColor: '#0e0e11',
    preview: { bg: '#0e0e11', sidebar: '#101014', surface: '#1b1b21', accent: '#3ecf8e', line: '#26262e', bar: '#34343e' },
  },
  {
    id: 'notion',
    labelKey: 'themeNotion',
    dark: false,
    metaColor: '#fbfaf8',
    preview: { bg: '#fbfaf8', sidebar: '#f7f6f3', surface: '#ffffff', accent: '#d9730d', line: '#eceae4', bar: '#e3e0d8' },
  },
  {
    id: 'notion-dark',
    labelKey: 'themeNotionDark',
    dark: true,
    metaColor: '#191919',
    preview: { bg: '#191919', sidebar: '#202020', surface: '#2a2a2a', accent: '#e8912d', line: '#373737', bar: '#4a4a4a' },
  },
]

// 同家族浅/深配对：导航深色快捷切换在配对内互切
export const THEME_PAIRS = {
  editorial: 'editorial-dark', 'editorial-dark': 'editorial',
  'obsidian-light': 'obsidian', obsidian: 'obsidian-light',
  notion: 'notion-dark', 'notion-dark': 'notion',
}

export function systemPrefersDark() {
  try { return window.matchMedia('(prefers-color-scheme: dark)').matches } catch { return false }
}

// 把选择（含 system）解析为实际生效主题
export function resolveTheme(id) {
  id = migrateThemeId(id)
  if (id === SYSTEM_THEME_ID) {
    return THEMES.find(t => t.id === (systemPrefersDark() ? SYSTEM_DARK_THEME : SYSTEM_LIGHT_THEME))
  }
  return THEMES.find(t => t.id === id && t.id !== SYSTEM_THEME_ID) || THEMES.find(t => t.id === DEFAULT_THEME)
}

export function getTheme(id) {
  return resolveTheme(id)
}

export function storedThemeId() {
  try {
    const id = migrateThemeId(localStorage.getItem(THEME_STORAGE_KEY))
    if (id && THEMES.some(t => t.id === id)) return id
    // 兼容旧版明/暗设置（pinia persistedstate 的 ui store）
    const ui = JSON.parse(localStorage.getItem('ui') || '{}')
    if (ui && ui.dark === true) return 'notion-dark'
  } catch { /* ignore */ }
  return DEFAULT_THEME
}

let systemListenerBound = false
let currentSelection = DEFAULT_THEME

// 应用主题到 DOM（不写 store，store 同步在 useUiStore.setTheme 里做）
// 返回实际生效主题并带 selectedId（选择为 system 时 selectedId='system'）
export function applyThemeToDom(id) {
  id = migrateThemeId(id)
  currentSelection = THEMES.some(t => t.id === id) ? id : DEFAULT_THEME
  if (!systemListenerBound && typeof window !== 'undefined' && window.matchMedia) {
    systemListenerBound = true
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
      if (currentSelection === SYSTEM_THEME_ID) applyThemeToDom(SYSTEM_THEME_ID)
    })
  }
  const theme = resolveTheme(currentSelection)
  const root = document.documentElement
  root.setAttribute('data-theme', theme.id)
  root.classList.toggle('dark', theme.dark)
  root.style.colorScheme = theme.dark ? 'dark' : 'light'
  document.getElementById('theme-color-meta')?.setAttribute('content', theme.metaColor)
  return {...theme, selectedId: currentSelection}
}

export function persistThemeId(id) {
  try { localStorage.setItem(THEME_STORAGE_KEY, id) } catch { /* ignore */ }
}
