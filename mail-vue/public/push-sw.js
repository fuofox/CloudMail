// Web Push（2026-12-24）：由 Workbox 生成的 sw.js importScripts 引入。
// 载荷 {title, body, url, tag}，点击聚焦已有窗口并跳转邮件，未开则新开。
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {body: event.data && event.data.text()}; }
  const title = data.title || '驰骋邮箱';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    icon: '/mail-pwa.png',
    badge: '/mail-pwa.png',
    tag: data.tag || undefined,
    data: {url: data.url || '/inbox'}
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/inbox';
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    for (const win of wins) {
      if (new URL(win.url).origin === self.location.origin) {
        await win.focus();
        if ('navigate' in win) await win.navigate(url).catch(() => {});
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
