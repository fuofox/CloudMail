/*
 * 三栏同屏（UI 三次优化）：桌面宽屏时列表与阅读区并排，窄屏退回整页跳转。
 */
export const SPLIT_MIN_WIDTH = 1200
// 修复：此前白名单只有 4 个路由，无人收件/归档/垃圾/稍后提醒/文件夹/标签/搜索/回收站
// 宽屏点击只设 splitOpen 但阅读栏不渲染，表现为点击无反应。全部列表路由都进三栏。
export const SPLIT_ROUTES = ['email', 'star', 'send', 'all-email', 'archive', 'spam', 'snoozed', 'custom-folder', 'tag-list', 'search', 'noone', 'recycle']

export function isSplitView() {
  return window.innerWidth >= SPLIT_MIN_WIDTH
}
