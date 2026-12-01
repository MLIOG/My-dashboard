import { firebaseConfig } from './config.js';
import { localStore } from './store-local.js';
import { state, bus, settings, lock, emit, pref } from './core.js';
import { el, today } from './util.js';
import { gate } from './gates.js';
import { views, go, setQuery } from './views.js';

// Refuse to run inside another site's frame.
if (top !== self) { document.body.textContent = ''; throw new Error('framed'); }

const $ = id => document.getElementById(id);
const VIEWS = [['home', 'Home'], ['plan', 'Plan'], ['notes', 'Notes'], ['calendar', 'Calendar'], ['ask', 'Ask']];
let update = null, shown = null, day = today();
for (const [v, label] of VIEWS) $('nav').append(el('button', { type: 'button', textContent: label, onclick: () => go(v), id: 'nav-' + v }));
$('gear').onclick = () => go('settings');
$('lock').onclick = () => lock();
let back = 'home';
$('find').oninput = e => {
  setQuery(e.target.value);
  if (e.target.value && shown !== 'search') { back = shown; go('search'); } else if (!e.target.value && shown === 'search') go(back); else update?.();
};
function route() {
  if (!state.key || !state.ready || state.screenLocked) return;
  const v = views[location.hash.slice(1)] ? location.hash.slice(1) : 'home';
  update?.leave?.(); update = null; shown = v;
  if (v !== 'search') { $('find').value = ''; setQuery(''); }
  const root = el('div', { className: 'view v-' + v }); $('main').replaceChildren(root);
  update = views[v](root);
  for (const b of $('nav').children) b.setAttribute('aria-current', b.id === 'nav-' + v ? 'page' : 'false');
  document.title = v === 'home' ? 'Dashboard' : `${v[0].toUpperCase()}${v.slice(1)} · Dashboard`;
  $('main').scrollTop = 0;
}
addEventListener('hashchange', route);
function theme() {
  const t = state.key ? settings().theme : pref.get('theme', 'system');
  pref.set('theme', t);
  if (t === 'system') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', t);
}
bus.addEventListener('change', () => { if (state.key && state.ready && !state.screenLocked) { theme(); update?.(); } });
function sync() {
  const s = $('sync');
  s.textContent = state.saveError ? 'Not saved' : !navigator.onLine && state.store?.mode === 'firebase' ? 'Offline' : state.pending ? 'Saving…' : '';
  s.title = state.saveError; s.className = state.saveError ? 'error' : 'soft';
}
bus.addEventListener('sync', sync); addEventListener('online', sync); addEventListener('offline', sync);
bus.addEventListener('gate', async () => {
  if (!state.key || state.screenLocked) { update?.leave?.(); update = null; shown = null; $('main').replaceChildren(); document.title = 'Dashboard'; document.getElementById('toast')?.remove(); }
  await gate(); theme(); route();
});
setInterval(() => { if (day !== today()) { day = today(); if (shown && shown !== 'notes' && shown !== 'ask') route(); } }, 30000);
addEventListener('beforeunload', e => { if (state.pending && state.store?.mode === 'local') e.preventDefault(); });

theme();
(async () => {
  try {
    state.store = firebaseConfig ? (await import('./store-firebase.js')).firebaseStore(firebaseConfig) : localStore();
  } catch (e) {
    $('gate').replaceChildren(el('p', { className: 'error', textContent: 'Could not start. Check the internet connection and config.js, then reload.' })); console.error(e); return;
  }
  state.store.onAuth(u => {
    if (state.user && u && state.user.uid === u.uid) { state.user = u; return; }
    if (state.user && state.key) { lock(true).then(() => location.reload()); return; } // signed out or switched elsewhere
    state.user = u; gate();
  });
})();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
