// Keeps the app's own files so it opens offline. Never caches data or logins.
const CACHE = 'dashboard-7';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'core.js', 'crypto.js', 'util.js', 'ui.js', 'sidebar.js', 'nav.js', 'tasks.js', 'today.js', 'timeline.js', 'week.js', 'board.js', 'notes.js', 'calendar.js', 'ask.js', 'money.js', 'finance.js', 'listdata.js', 'lists.js', 'lookup.js', 'importlist.js', 'listfiles.js', 'remember.js', 'settings.js', 'palette.js', 'gates.js', 'ai.js', 'providers.js', 'connect.js', 'config.js', 'store-local.js', 'store-firebase.js', 'manifest.webmanifest', 'icon-192.png'];
const SDK = ['app', 'auth', 'firestore'].map(n => `https://www.gstatic.com/firebasejs/12.12.0/firebase-${n}.js`);
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll([...FILES, ...SDK])).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('dashboard-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.href.startsWith('https://www.gstatic.com/firebasejs/12.12.0/')) {
    e.respondWith(caches.match(e.request, { ignoreVary: true }).then(r => r || fetch(e.request)));
  } else if (u.origin === location.origin && u.href.startsWith(self.registration.scope)) {
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
  }
});
