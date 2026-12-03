import { firebaseConfig } from './config.js';
import { localStore } from './store-local.js';
import { state, bus, settings, lock, pref } from './core.js';
import { el, today } from './util.js';
import { gate } from './gates.js';
import { iconBtn, flushAll } from './ui.js';
import { nav, here } from './nav.js';
import { drawSidebar, drawBar } from './sidebar.js';
import { plan, tagView } from './tasks.js';
import { home } from './today.js';
import { week } from './week.js';
import { board } from './board.js';
import { calendar } from './calendar.js';
import { notes } from './notes.js';
import { askView } from './ask.js';
import { finance } from './finance.js';
import { lists } from './lists.js';
import { settingsView } from './settings.js';
import { panel } from './timeline.js';
import { palette } from './palette.js';
import { spotifyView, catchReply } from './spotify.js';
import { smartView } from './smarthome.js';
import { games } from './games.js';
import { pcView } from './pc.js';
import { connections } from './connections.js';
import { privacy } from './privacy.js';
import { animalsView, animalLogs } from './animals.js';
import './remind.js';
import './share.js';

// Refuse to run inside another site's frame.
if (top !== self) { document.body.textContent = ''; throw new Error('framed'); }

catchReply();
const $ = id => document.getElementById(id);
const views = { home, week, plan, board, calendar, notes, finance, lists, ask: askView, tag: tagView, settings: settingsView, spotify: spotifyView, smart: smartView, games, pc: pcView, connections, privacy, animals: animalsView, animallogs: animalLogs };
const NAMES = { home: 'Today', week: 'Week', plan: 'Plan', board: 'Urgency', calendar: 'Calendar', notes: 'Notes', finance: 'Finance', lists: 'Collections', ask: 'Ask', tag: 'Tag', settings: 'Settings', spotify: 'Spotify', smart: 'Smart home', games: 'Games', pc: 'My PC', connections: 'Connections', privacy: 'Privacy', animals: 'Animals', animallogs: 'Animal logs' };
const PANEL = ['home', 'plan', 'week'];
let update = null, side = null, shown = null, day = today();
const drawer = which => { $('app').classList.toggle('sideopen', which === 'side'); $('app').classList.toggle('panelopen', which === 'panel'); };

const toggleSide = () => drawer($('app').classList.contains('sideopen') ? '' : 'side');
function sidebar() { drawSidebar($('side'), shown, () => drawer()); drawBar($('bar'), shown, toggleSide, () => drawer()); showSync(); }
$('top').append(el('b', { id: 'topname' }), iconBtn('search', 'Search', palette));
bus.addEventListener('timeline', () => drawer('panel'));
$('scrim').onclick = () => drawer();
addEventListener('keydown', e => { if (e.key === 'Escape') drawer(); });

function route() {
  if (!state.key || !state.ready || state.screenLocked) return;
  const v = views[here()] ? here() : 'home';
  flushAll(); update?.leave?.(); update = null; shown = v;
  const root = el('div', { className: 'view v-' + v }); $('main').replaceChildren(root);
  update = views[v](root);
  const withPanel = PANEL.includes(v); $('app').classList.toggle('nopanel', !withPanel);
  if (withPanel && !side) side = panel($('panel')); else if (!withPanel) { side?.leave(); side = null; $('panel').replaceChildren(); } else side();
  $('topname').textContent = NAMES[v]; document.title = v === 'home' ? 'Dashboard' : `${NAMES[v]} · Dashboard`;
  $('main').scrollTop = 0; sidebar();
}
addEventListener('hashchange', route);
bus.addEventListener('reload', route);
function theme() {
  const s = state.key ? settings() : { theme: pref.get('theme', 'system'), accent: pref.get('accent', 'ember') }, r = document.documentElement;
  pref.set('theme', s.theme); pref.set('accent', s.accent); r.dataset.accent = s.accent;
  if (s.theme === 'system') r.removeAttribute('data-theme'); else r.dataset.theme = s.theme;
  // The phone's status bar takes the page's own background, light or dark
  const bg = getComputedStyle(document.body).backgroundColor;
  for (const m of document.querySelectorAll('meta[name=theme-color]')) { m.content = bg; m.removeAttribute('media'); }
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);
bus.addEventListener('change', () => { if (state.key && state.ready && !state.screenLocked && shown) { theme(); update?.(); side?.(); sidebar(); } });
function showSync() {
  const s = $('sync'); if (!s) return;
  s.textContent = state.saveError ? 'Not saved. ' + state.saveError : !navigator.onLine && state.store?.mode === 'firebase' ? 'Offline, syncs later' : state.pending ? 'Saving…' : '';
  s.className = state.saveError ? 'error' : 'soft';
}
bus.addEventListener('sync', showSync); addEventListener('online', showSync); addEventListener('offline', showSync);
bus.addEventListener('gate', async () => {
  if (!state.key || state.screenLocked) { update?.leave?.(); side?.leave(); update = side = shown = null; $('main').replaceChildren(); $('panel').replaceChildren(); $('side').replaceChildren(); $('bar').replaceChildren(); drawer(); document.title = 'Dashboard'; $('toast')?.remove(); }
  await gate(); theme(); route();
});
setInterval(() => { if (day !== today()) { const was = day; day = today(); if (nav.date === was) nav.date = day; if (shown === 'home') route(); else { update?.(); side?.(); } } }, 30000);
addEventListener('beforeunload', e => { if (state.pending && state.store?.mode === 'local') e.preventDefault(); });

theme();
(async () => {
  try { state.store = firebaseConfig ? (await import('./store-firebase.js')).firebaseStore(firebaseConfig) : localStore(); } catch (e) {
    $('gate').replaceChildren(el('p', { className: 'error', textContent: 'Could not start. Check the internet connection and config.js, then reload.' })); console.error(e); return;
  }
  state.store.onAuth(u => {
    if (state.user && u && state.user.uid === u.uid) { state.user = u; return; }
    if (state.user && state.key) { lock(true).then(() => location.reload()); return; } // signed out or switched elsewhere
    state.user = u; gate();
  });
})();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
