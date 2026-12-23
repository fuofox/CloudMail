/*
 * 扁平线性图标集（Lucide 风格，ISC 许可的路径重绘）
 * 统一 stroke=currentColor、stroke-width=1.8，跟随主题文字色，不再使用彩色拟物图标。
 * 用法：<Icon icon="lucide:inbox" />（@iconify/vue）
 */
import { addCollection } from '@iconify/vue'

const s = (inner) =>
  `<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${inner}</g>`

addCollection({
  prefix: 'lucide',
  width: 24,
  height: 24,
  icons: {
    'pen-line': { body: s('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>') },
    'square-pen': { body: s('<path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.4 2.6a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4Z"/>') },
    inbox: { body: s('<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.7 4H7.3a2 2 0 0 0-1.8 1.1Z"/>') },
    send: { body: s('<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>') },
    'file-text': { body: s('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8M16 13H8M16 17H8"/>') },
    file: { body: s('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>') },
    star: { body: s('<path d="M12 2.5l2.9 5.9 6.5.9-4.7 4.6 1.1 6.4L12 17.3l-5.8 3-1.1-6.4L.4 9.3l6.5-.9Z"/>') },
    'star-filled': { body: '<path fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M12 2.5l2.9 5.9 6.5.9-4.7 4.6 1.1 6.4L12 17.3l-5.8 3-1.1-6.4L.4 9.3l6.5-.9Z"/>' },
    settings: { body: s('<path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.1.1a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.8 0l-.3.3a2 2 0 0 0 0 2.8l.1.2a2 2 0 0 1 0 2l-.1.1a2 2 0 0 1-1.7 1H2a2 2 0 0 0-2 2v.4a2 2 0 0 0 2 2h.2a2 2 0 0 1 1.7 1l.1.1a2 2 0 0 1 0 2l-.1.2a2 2 0 0 0 0 2.8l.3.3a2 2 0 0 0 2.8 0l.2-.1a2 2 0 0 1 2 0l.1.1a2 2 0 0 1 1 1.7V22a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.1-.1a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.8 0l.3-.3a2 2 0 0 0 0-2.8l-.1-.2a2 2 0 0 1 0-2l.1-.1a2 2 0 0 1 1.7-1H22a2 2 0 0 0 2-2v-.4a2 2 0 0 0-2-2h-.2a2 2 0 0 1-1.7-1l-.1-.1a2 2 0 0 1 0-2l.1-.2a2 2 0 0 0 0-2.8l-.3-.3a2 2 0 0 0-2.8 0l-.2.1a2 2 0 0 1-2 0l-.1-.1a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2Z" transform="scale(0.92) translate(1 1)"/><circle cx="12" cy="12" r="3"/>') },
    'sliders-horizontal': { body: s('<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3"/><path d="M2 14h4M10 8h4M18 16h4"/>') },
    'chart-pie': { body: s('<path d="M21 12A9 9 0 1 1 12 3v9Z"/><path d="M15 2.5A9 9 0 0 1 21.5 9H15Z"/>') },
    users: { body: s('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>') },
    user: { body: s('<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>') },
    'user-plus': { body: s('<path d="M2 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>') },
    mails: { body: s('<path d="M17 5H7a2 2 0 0 0-2 2v9"/><path d="m22 7-8.5 5.5a2 2 0 0 1-3 0L2 7"/><rect x="2" y="5" width="20" height="14" rx="2" transform="translate(0 2)"/>') },
    mail: { body: s('<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>') },
    'mail-open': { body: s('<path d="M21 10V8a2 2 0 0 0-1-1.7l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v2"/><path d="m3 10 9 6 9-6v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>') },
    'mail-x': { body: s('<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/><path d="m16 16 4 4m0-4-4 4" transform="translate(-1 -1)"/>') },
    shield: { body: s('<path d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10Z"/>') },
    ban: { body: s('<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>') },
    'key-round': { body: s('<circle cx="7.5" cy="15.5" r="4.5"/><path d="m11 12 9.5-9.5M15 6l3 3"/>') },
    plus: { body: s('<path d="M12 5v14M5 12h14"/>') },
    'refresh-cw': { body: s('<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/>') },
    copy: { body: s('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>') },
    'trash-2': { body: s('<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>') },
    reply: { body: s('<path d="m9 17-5-5 5-5"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>') },
    forward: { body: s('<path d="m15 17 5-5-5-5"/><path d="M4 18v-2a4 4 0 0 1 4-4h12"/>') },
    search: { body: s('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>') },
    'chevron-down': { body: s('<path d="m6 9 6 6 6-6"/>') },
    'chevron-left': { body: s('<path d="m15 18-6-6 6-6"/>') },
    paperclip: { body: s('<path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/>') },
    image: { body: s('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.4-4.4L6 21"/>') },
    'file-archive': { body: s('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 12v-1h4v1h-4ZM10 16v-1h4v1h-4ZM10 20v-1h4v1h-4Z"/>') },
    'file-video': { body: s('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="m10 11 5 3-5 3Z"/>') },
    'file-audio': { body: s('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 17v-6l6-2v6"/><circle cx="8" cy="17" r="2"/><circle cx="14" cy="15" r="2"/>') },
    eye: { body: s('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>') },
    download: { body: s('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>') },
    x: { body: s('<path d="M18 6 6 18M6 6l12 12"/>') },
    'layout-grid': { body: s('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>') },
    folder: { body: s('<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9L9.6 3.9A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>') },
    check: { body: s('<path d="M20 6 9 17l-5-5"/>') },
    'circle-x': { body: s('<circle cx="12" cy="12" r="9"/><path d="m15 9-6 6M9 9l6 6"/>') },
    'triangle-alert': { body: s('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>') },
    clock: { body: s('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>') },
    lock: { body: s('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>') },
    'eraser': { body: s('<path d="m7 21-4.3-4.3a2 2 0 0 1 0-2.8l9.6-9.6a2 2 0 0 1 2.8 0l5.6 5.6a2 2 0 0 1 0 2.8L13 21"/><path d="M22 21H7M5 11l9 9"/>') },
    archive: { body: s('<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>') },
    'shield-alert': { body: s('<path d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10Z"/><path d="M12 8v4M12 16h.01"/>') },
    'hard-drive': { body: s('<path d="M22 12H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.7 4H7.3a2 2 0 0 0-1.8 1.1Z"/><path d="M6 16h.01M10 16h.01"/>') },
    'mail-check': { body: s('<path d="M22 13V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h9"/><path d="m22 7-10 6L2 7"/><path d="m16 19 2 2 4-4"/>') },
  },
})
