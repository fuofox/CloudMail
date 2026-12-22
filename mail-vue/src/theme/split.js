/*
 * 三栏同屏（UI 三次优化）：桌面宽屏时列表与阅读区并排，窄屏退回整页跳转。
 */
export const SPLIT_MIN_WIDTH = 1366
export const SPLIT_ROUTES = ['email', 'star', 'send', 'all-email']

export function isSplitView() {
  return window.innerWidth >= SPLIT_MIN_WIDTH
}
