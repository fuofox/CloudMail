// Cloud Mail 主题系统：5 套可切换主题（UI 现代化改造）
// 主题通过 <html data-theme="..."> + CSS 变量生效，见 themes.css。
// 选择持久化在 localStorage（key: cloud-mail-theme），刷新/重新登录后保持。

export const THEME_STORAGE_KEY = 'cloud-mail-theme'
export const DEFAULT_THEME = 'linear'

export const THEMES = [
  {
    id: 'linear',
    labelKey: 'themeLinear',
    dark: false,
    metaColor: '#f7f7f8',
    preview: { bg: '#f7f7f8', sidebar: '#f0f0f2', surface: '#ffffff', accent: '#5e6ad2', line: '#e4e4e7', bar: '#d4d4d8' },
  },
  {
    id: 'gmail',
    labelKey: 'themeGmail',
    dark: false,
    metaColor: '#eef3fb',
    preview: { bg: '#eef3fb', sidebar: '#e3ecfa', surface: '#ffffff', accent: '#1a73e8', line: '#d3e3fd', bar: '#c2d7f5' },
  },
  {
    id: 'dark',
    labelKey: 'themeDarkPro',
    dark: true,
    metaColor: '#0b0b0f',
    preview: { bg: '#0b0b0f', sidebar: '#101016', surface: '#17171f', accent: '#7c6cff', line: '#262633', bar: '#33334a' },
  },
  {
    id: 'icloud',
    labelKey: 'themeIcloud',
    dark: false,
    metaColor: '#e8f2fe',
    preview: { bg: 'linear-gradient(135deg,#dbeafe,#f5f3ff 55%,#fdf2f8)', sidebar: 'rgba(255,255,255,.55)', surface: 'rgba(255,255,255,.85)', accent: '#007aff', line: 'rgba(0,122,255,.18)', bar: '#bcd9fb' },
  },
  {
    id: 'notion',
    labelKey: 'themeNotion',
    dark: false,
    metaColor: '#fbfaf8',
    preview: { bg: '#fbfaf8', sidebar: '#f7f6f3', surface: '#ffffff', accent: '#d9730d', line: '#eceae4', bar: '#e3e0d8' },
  },
]

export function getTheme(id) {
  return THEMES.find(t => t.id === id) || THEMES[0]
}

export function storedThemeId() {
  try {
    const id = localStorage.getItem(THEME_STORAGE_KEY)
    if (id && THEMES.some(t => t.id === id)) return id
    // 兼容旧版明/暗设置（pinia persistedstate 的 ui store）
    const ui = JSON.parse(localStorage.getItem('ui') || '{}')
    if (ui && ui.dark === true) return 'dark'
  } catch { /* ignore */ }
  return DEFAULT_THEME
}

// 应用主题到 DOM（不写 store，store 同步在 useUiStore.setTheme 里做）
export function applyThemeToDom(id) {
  const theme = getTheme(id)
  const root = document.documentElement
  root.setAttribute('data-theme', theme.id)
  root.classList.toggle('dark', theme.dark)
  root.style.colorScheme = theme.dark ? 'dark' : 'light'
  document.getElementById('theme-color-meta')?.setAttribute('content', theme.metaColor)
  return theme
}

export function persistThemeId(id) {
  try { localStorage.setItem(THEME_STORAGE_KEY, id) } catch { /* ignore */ }
}
