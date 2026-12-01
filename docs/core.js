// App state: the unlocked items, saving, locking.
import * as C from './crypto.js';
import { forget } from './remember.js';

export const state = { store: null, user: null, vault: null, key: null, items: new Map(), ready: false, screenLocked: false, damaged: 0, pending: 0, saveError: '', hosting: false, stay: false };
export const bus = new EventTarget();
export const emit = name => bus.dispatchEvent(new Event(name));
let queued = false;
export function changed() {
  if (queued) return; queued = true;
  setTimeout(() => { queued = false; emit('change'); }, 0);
}
export const uid = () => crypto.randomUUID();
export const me = uid(); // this open page, so its own saves can be told apart from other devices'
export const all = type => [...state.items.values()].filter(i => i.type === type);
export const get = id => state.items.get(id);

/* ----- device-only preferences (nothing private) ----- */
export const pref = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('dash-' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('dash-' + k, JSON.stringify(v)); } catch { /* storage blocked */ } }
};
/* ----- synced preferences ----- */
export const settings = () => ({ theme: 'system', accent: 'ember', currency: 'EUR', weekStart: 1, budgets: {}, routine: [{ name: 'Sleep', hours: 8 }, { name: 'Work or study', hours: 8 }, { name: 'Essentials', hours: 2 }], ...(get('settings') || {}) });
export const setSetting = patch => save({ ...settings(), ...patch, id: 'settings', type: 'settings' });

/* ----- saving ----- */
const chains = new Map();
function chain(id, job) { // keep writes to one item in order
  const next = (chains.get(id) || Promise.resolve()).catch(() => {}).then(job);
  chains.set(id, next);
  next.catch(() => {}).finally(() => { if (chains.get(id) === next) chains.delete(id); });
  return next;
}
function track(promise) {
  state.pending++; emit('sync');
  return promise.then(() => { state.saveError = ''; }, e => { state.saveError = e.message; throw e; }).finally(() => { state.pending--; emit('sync'); });
}
export function save(item, keepTime) {
  const { key, store, user } = state;
  if (!key) return Promise.reject(new Error('The dashboard is locked.'));
  const full = { ...item, id: item.id || uid(), dev: me, updated: keepTime && item.updated || Math.max(Date.now(), (get(item.id)?.updated || 0) + 1) };
  full.created ??= full.updated;
  const { id, ...body } = full;
  if (new TextEncoder().encode(JSON.stringify(body)).length > 600000) return Promise.reject(new Error('This is too long to save. Split it into smaller notes.'));
  state.items.set(id, full); changed();
  // Only the hand-off is queued, not the server's reply, so offline edits are never held back.
  const done = track(chain(id, async () => { const box = await C.encryptItem(key, user.uid, id, body); return { sent: store.put(id, box) }; }).then(o => o.sent));
  done.catch(() => {});
  return store.mode === 'local' ? done.then(() => full) : Promise.resolve(full); // online saves finish in the background, so offline works
}
export function remove(id) {
  const { store } = state;
  state.items.delete(id); changed();
  const done = track(chain(id, async () => ({ sent: store.del(id) })).then(o => o.sent));
  done.catch(() => {});
  return store.mode === 'local' ? done : Promise.resolve();
}

/* ----- opening ----- */
let unsubscribe = null, session = 0;
export async function open(key) {
  const mine = ++session, { store, user } = state;
  Object.assign(state, { key, ready: false, screenLocked: false, damaged: 0 });
  state.items.clear();
  let inbox = Promise.resolve();
  await new Promise((resolve, reject) => {
    store.subscribe((changes, first) => {
      inbox = inbox.then(async () => {
        for (const { id, box } of changes) {
          if (mine !== session) return;
          if (chains.has(id)) continue; // a newer change from this page is on its way out
          if (!box) { state.items.delete(id); continue; }
          let body;
          try { body = await C.decryptItem(key, user.uid, id, box); } catch { state.damaged++; continue; }
          if (mine !== session) return;
          const have = state.items.get(id);
          if (have && body.dev === me && body.updated < have.updated) continue; // late echo of our own save
          state.items.set(id, { ...body, id });
        }
        if (first) { state.ready = true; resolve(); }
        changed();
      });
    }, e => { state.saveError = e.message; emit('sync'); reject(e); }).then(u => { if (mine === session) unsubscribe = u; else u(); }, reject);
  });
}
export const beforeLock = [];
export async function lock(hard) {
  await Promise.allSettled(beforeLock.map(f => f()));
  await Promise.allSettled([...chains.values()].map(p => Promise.race([p, new Promise(r => setTimeout(r, 1500))])));
  if (!state.key) return;
  if (state.user) await Promise.race([forget(state.user.uid), new Promise(r => setTimeout(r, 1000))]); // locking always asks for the passphrase next time
  state.stay = false;
  if (state.hosting && !hard) state.screenLocked = true; // keep answering phone questions behind the lock screen
  else {
    session++; unsubscribe?.(); unsubscribe = null;
    state.key = null; state.ready = false; state.items.clear();
  }
  emit('gate');
}
let active = Date.now();
for (const e of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(e, () => { active = Date.now(); }, { passive: true, capture: true });
function idle() {
  const minutes = pref.get('autolock', 15);
  if (minutes && !state.stay && state.key && !state.screenLocked && Date.now() - active > minutes * 60000) lock();
}
setInterval(idle, 10000);
document.addEventListener('visibilitychange', idle);
