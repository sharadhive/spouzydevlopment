/**
 * SPOUZY Secure Chat Team — service worker.
 * Shows "New message" notifications (the notification never contains chat text) and a small offline
 * page. Chats, photos and server answers are never stored by this file.
 */
const APP_URL = '/team-chat';
const APP_NAME = 'SPOUZY Secure Chat Team';
const ICON = '/image/securechat/team-icon-192.png';
const OFFLINE = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + APP_NAME + '</title></head>' +
  '<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#271219;color:#fff;font-family:sans-serif;text-align:center;padding:24px">' +
  '<div><h1 style="font-size:20px">You are offline</h1><p style="opacity:.85">' + APP_NAME + ' needs an internet connection. Your messages are safe; please reconnect and try again.</p>' +
  '<p><a href="' + APP_URL + '" style="color:#cfa76e">Try again</a></p></div></body></html>';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  event.waitUntil(self.registration.showNotification(data.title || APP_NAME, {
    body: data.body || 'New message',
    icon: ICON,
    badge: '/image/securechat/badge-96.png',
    tag: data.tag || 'spouzy-chat',
    renotify: true,
    data: { url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : APP_URL }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || APP_URL;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const client of list) {
      if (new URL(client.url).pathname.startsWith(APP_URL) && 'focus' in client) return client.focus();
    }
    return self.clients.openWindow(url);
  }));
});
