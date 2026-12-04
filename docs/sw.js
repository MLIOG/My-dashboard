// Keeps the app's own files so it opens offline. Never caches data or logins.
const CACHE = 'dashboard-27';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'core.js', 'crypto.js', 'util.js', 'ui.js', 'sidebar.js', 'nav.js', 'tasks.js', 'today.js', 'timeline.js', 'week.js', 'board.js', 'notes.js', 'calendar.js', 'ask.js', 'money.js', 'finance.js', 'listdata.js', 'lists.js', 'lookup.js', 'importlist.js', 'listfiles.js', 'remember.js', 'games.js', 'pc.js', 'animals.js', 'actions.js', 'urgency.js', 'connections.js', 'privacy.js', 'media.js', 'ics.js', 'gcal.js', 'remind.js', 'weather.js', 'bank.js', 'share.js', 'spotify.js', 'smarthome.js', 'settings.js', 'palette.js', 'gates.js', 'ai.js', 'providers.js', 'connect.js', 'config.js', 'store-local.js', 'store-firebase.js', 'manifest.webmanifest', 'icon-192.png'];
const SDK = ['app', 'auth', 'firestore'].map(n => `https://www.gstatic.com/firebasejs/12.12.0/firebase-${n}.js`);
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll([...FILES, ...SDK])).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('dashboard-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// Something shared from another app: keep it on this device and open the dashboard. It is never sent anywhere.
async function keepShared(request) {
  try {
    const f = await request.formData(), text = n => { const v = f.get(n); return typeof v === 'string' ? v.slice(0, 20000) : ''; }, x = { title: text('title').slice(0, 300), text: text('text'), url: text('url').slice(0, 2000), at: Date.now() };
    if (x.title || x.text || x.url) await new Promise((res, rej) => {
      const r = indexedDB.open('dashboard-share', 1); r.onupgradeneeded = () => r.result.createObjectStore('items', { autoIncrement: true }); r.onerror = () => rej(r.error);
      r.onsuccess = () => { const t = r.result.transaction('items', 'readwrite'), s = t.objectStore('items'), n = s.count(); n.onsuccess = () => { if (n.result < 10) s.add(x); }; t.oncomplete = () => { r.result.close(); res(); }; t.onabort = () => rej(t.error); };
    });
  } catch { /* nothing to keep */ }
  return Response.redirect(self.registration.scope + '#shared', 303);
}
// A notification sent by Firebase. Only the text it carries is shown; nothing else is read or stored.
self.addEventListener('push', e => {
  let d = {}; try { const j = e.data ? e.data.json() : {}; d = j.data || j; } catch { /* not ours, show a plain one */ }
  const text = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  e.waitUntil(self.registration.showNotification(text(d.title, 100) || 'Dashboard', { body: text(d.body, 300), tag: text(d.tag, 100) || undefined, icon: 'icon-192.png', badge: 'icon-192.png', data: { url: self.registration.scope } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => { const open = list.find(c => c.url.startsWith(self.registration.scope)); return open ? open.focus() : self.clients.openWindow(self.registration.scope); }));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method === 'POST' && u.href === self.registration.scope + 'share') return e.respondWith(keepShared(e.request));
  if (e.request.method !== 'GET') return;
  if (u.searchParams.has('code')) return; // a sign-in reply is never cached
  if (u.href.startsWith('https://www.gstatic.com/firebasejs/12.12.0/')) {
    e.respondWith(caches.match(e.request, { ignoreVary: true }).then(r => r || fetch(e.request)));
  } else if (u.origin === location.origin && u.href.startsWith(self.registration.scope)) {
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
  }
});
