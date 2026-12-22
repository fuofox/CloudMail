/*
 * 三栏宽度（UI 二次优化）：导航栏 / 账号栏可拖拽拉伸，localStorage 持久化。
 * 通过 CSS 变量 --cm-aside-width / --cm-account-width 驱动布局，双击分隔条恢复默认。
 */
const KEY = 'cloud-mail-panes'

export const PANE_DEFAULTS = { aside: 248, account: 280, list: 380 }
export const PANE_LIMITS = {
  aside: { min: 180, max: 380 },
  account: { min: 210, max: 460 },
  list: { min: 300, max: 640 },
}

function clamp(name, value) {
  const { min, max } = PANE_LIMITS[name]
  return Math.min(max, Math.max(min, Math.round(value)))
}

export function storedPanes() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}')
    return {
      aside: clamp('aside', raw.aside ?? PANE_DEFAULTS.aside),
      account: clamp('account', raw.account ?? PANE_DEFAULTS.account),
      list: clamp('list', raw.list ?? PANE_DEFAULTS.list),
    }
  } catch {
    return { ...PANE_DEFAULTS }
  }
}

export function applyPanes(panes = storedPanes()) {
  const root = document.documentElement
  root.style.setProperty('--cm-aside-width', `${panes.aside}px`)
  root.style.setProperty('--cm-account-width', `${panes.account}px`)
  root.style.setProperty('--cm-list-width', `${panes.list}px`)
  return panes
}

export function savePane(name, value) {
  const panes = storedPanes()
  panes[name] = clamp(name, value)
  localStorage.setItem(KEY, JSON.stringify(panes))
  applyPanes(panes)
  return panes[name]
}

export function resetPane(name) {
  return savePane(name, PANE_DEFAULTS[name])
}

/* 拖拽：pointerdown 后跟随移动，实时写 CSS 变量，松手持久化 */
export function startPaneDrag(event, name) {
  if (window.innerWidth <= (name === 'aside' ? 1024 : name === 'list' ? 1365 : 767)) return
  event.preventDefault()
  const startX = event.clientX
  const startWidth = storedPanes()[name]
  document.body.classList.add('cm-pane-dragging')

  const onMove = (e) => {
    const width = clamp(name, startWidth + (e.clientX - startX))
    document.documentElement.style.setProperty(`--cm-${name}-width`, `${width}px`)
  }
  const onUp = (e) => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    document.body.classList.remove('cm-pane-dragging')
    savePane(name, startWidth + (e.clientX - startX))
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
}
