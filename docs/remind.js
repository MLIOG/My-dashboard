// Notifications, sent by Firebase even when every device is off.
// Firebase can't read the encrypted tasks, so an open dashboard plans the next two weeks of reminders
// and leaves Firebase only what each notification shows and when. A small function there sends them.
import { state, bus, all, settings, setSetting, pref } from './core.js';
import { el, attempt, toast, today, shift } from './util.js';
import { btn, hint, dialog, field, choose } from './ui.js';
import { onDay } from './gcal.js';
import { careDays } from './animals.js';
import { device } from './ai.js';

export const reminders = () => settings().remind || null; // { lead, morning, names, events }
const DAYS = 14, MAX = 150;
const online = () => state.store?.mode === 'firebase';
const when = (date, hhmm) => { const [y, m, d] = date.split('-').map(Number), [h, mi] = hhmm.split(':').map(Number); return new Date(y, m - 1, d, h, mi).getTime(); };
const plainTitle = s => s.replace(/(?:^|\s)#\S+/g, '').trim();

/* ----- what to send, and when ----- */
export function plan(r = reminders(), now = Date.now()) {
  if (!r) return [];
  const out = [], t = today(), end = shift(t, DAYS), lead = (r.lead ?? 10) * 60000, names = !!r.names, day = lead >= 864e5 ? 'tomorrow ' : '';
  const add = (key, at, title, body) => { if (at > now + 20000 && at < now + (DAYS + 1) * 864e5) out.push({ key, at, title: title.slice(0, 100) || 'Dashboard', body: body.slice(0, 300) }); };
  for (const x of all('task')) {
    if (x.done || !x.due || x.due < t || x.due > end) continue;
    if (x.time) add(`t|${x.id}|${x.due}|${x.time}`, when(x.due, x.time) - lead, names ? plainTitle(x.title) : 'Task starting', `${names ? 'Starts' : 'A task starts'} ${day}at ${x.time}${x.end ? ', until ' + x.end : ''}.`);
    else if (x.end) add(`t|${x.id}|${x.due}|e${x.end}`, when(x.due, x.end) - lead, names ? plainTitle(x.title) : 'Task due', `${names ? 'Due' : 'A task is due'} ${day}by ${x.end}.`);
  }
  if (r.events) for (let i = 0; i <= DAYS; i++) { const d = shift(t, i); for (const e of onDay(d).filter(e => e[2] && e[1] === d)) add(`e|${e[0]}|${d}|${e[2]}`, when(d, e[2]) - lead, names ? e[0] : 'Calendar event', `${names ? 'Starts' : 'An event starts'} ${day}at ${e[2]}.`); }
  if (r.morning) for (let i = 0; i < 7; i++) {
    const d = shift(t, i), list = all('task').filter(x => !x.done && x.due && x.due <= d), late = list.filter(x => x.due < d).length, ev = r.events ? onDay(d).length : 0, care = (careDays(d, d)[d] || []).length;
    if (!list.length && !ev && !care) continue;
    const parts = [list.length && `${list.length} task${list.length > 1 ? 's' : ''}${late ? `, ${late} overdue` : ''}`, ev && `${ev} event${ev > 1 ? 's' : ''}`, care && `${care} animal care job${care > 1 ? 's' : ''}`].filter(Boolean);
    add(`m|${d}`, when(d, r.morning), 'Your day', parts.join(' and ') + '.' + (names && list.length ? ' ' + list.slice(0, 5).map(x => plainTitle(x.title)).join(', ') : ''));
  }
  return out.sort((a, b) => a.at - b.at).slice(0, MAX);
}
// The same reminder gets the same id on every device, so two open dashboards never send it twice.
const idOf = async key => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('reminder|' + key)))].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');

/* ----- keeping Firebase's copy up to date ----- */
let known = null, knownAt = 0, lastSig = '', timer = 0, busy = false;
export const later = () => { clearTimeout(timer); timer = setTimeout(sync, 4000); };
export async function sync(force) {
  if (!online() || !state.key || !state.ready || state.screenLocked || busy || !navigator.onLine) return;
  const want = plan(), sig = JSON.stringify(want.map(w => [w.key, w.at, w.title, w.body]));
  const stale = Date.now() - knownAt > 30 * 60000;
  if (sig === lastSig && !stale && !force) return;
  busy = true;
  try {
    if (!known || stale || force) { known = new Map((await state.store.listReminders()).map(x => [x.id, x])); knownAt = Date.now(); }
    const keep = new Set();
    for (const w of want) {
      const id = await idOf(w.key), h = known.get(id); keep.add(id);
      if (!h || h.at !== w.at || h.title !== w.title || h.body !== w.body) { const r = { at: w.at, title: w.title, body: w.body, tag: id }; await state.store.setReminder(id, r); known.set(id, { id, ...r }); }
    }
    for (const [id, h] of known) if (!keep.has(id) && !id.startsWith('test-') && h.at > Date.now() + 60000) { await state.store.delReminder(id); known.delete(id); } // ones about to go are left alone
    lastSig = sig;
  } catch { known = null; /* tried again on the next change, or in a few minutes */ } finally { busy = false; }
}
bus.addEventListener('change', later); bus.addEventListener('gate', () => { known = null; lastSig = ''; if (state.key) { later(); setTimeout(checkHere, 6000); } });
setInterval(() => { if (!document.hidden) sync(); }, 10 * 60000);

/* ----- this device ----- */
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent), installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const hereOn = () => pref.get('pushHere', false) && supported() && Notification.permission === 'granted';
function deviceName() {
  const u = navigator.userAgent, os = /Android/.test(u) ? 'Android' : apple ? (/iPad/.test(u) ? 'iPad' : 'iPhone') : /Windows/.test(u) ? 'Windows PC' : /Mac/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux PC' : 'Device';
  const b = /Edg\//.test(u) ? 'Edge' : /Firefox\//.test(u) ? 'Firefox' : /Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : '';
  return (b ? `${os}, ${b}` : os).slice(0, 60);
}
async function worker() {
  let reg = await navigator.serviceWorker.getRegistration();
  if (!reg) reg = await navigator.serviceWorker.register('sw.js'); // the PC program doesn't register one by itself
  return navigator.serviceWorker.ready.then(() => reg);
}
export async function turnOnHere() {
  if (!online()) throw new Error('Notifications need an online account.');
  if (!supported()) throw new Error(apple && !installed() ? 'On iPhone and iPad, add the dashboard to your Home Screen first (Share, then Add to Home Screen), open it from there, and turn notifications on there.' : 'This browser can’t show notifications.');
  const p = await Notification.requestPermission();
  if (p !== 'granted') throw new Error(p === 'denied' ? 'Notifications are blocked for this site. Allow them in the browser’s site settings, then try again.' : 'Notifications weren’t allowed.');
  const token = await state.store.pushToken(await worker());
  await state.store.setPushDevice(device, token, deviceName());
  pref.set('pushHere', true); pref.set('pushChecked', Date.now());
}
export async function turnOffHere() {
  pref.set('pushHere', false);
  if (!online()) return;
  await state.store.delPushDevice(device);
  await state.store.dropPushToken().catch(() => {});
}
// Now and then: renew this device's address, or stop sending here if notifications were blocked in the browser.
async function checkHere() {
  if (!online() || !state.key || !pref.get('pushHere', false)) return;
  try {
    if (!supported() || Notification.permission !== 'granted') { pref.set('pushHere', false); await state.store.delPushDevice(device); return; }
    if (Date.now() - pref.get('pushChecked', 0) < 3 * 864e5) return;
    const token = await state.store.pushToken(await worker());
    await state.store.setPushDevice(device, token, deviceName()); pref.set('pushChecked', Date.now());
  } catch { /* next time */ }
}
async function sendTest() {
  const id = 'test-' + crypto.randomUUID().slice(0, 8);
  await state.store.setReminder(id, { at: Date.now(), title: 'Dashboard', body: 'Notifications are working.', tag: id });
}

/* ----- the settings window ----- */
export function remindDialog() {
  const r = reminders() || { lead: 10, morning: '08:00', names: false, events: true };
  const lead = choose('Remind me', [['0', 'At the time'], ['5', '5 minutes before'], ['10', '10 minutes before'], ['30', '30 minutes before'], ['60', '1 hour before'], ['1440', '1 day before']], r.lead ?? 10), morning = el('input', { type: 'time', value: r.morning || '', ariaLabel: 'Morning summary' }), names = el('input', { type: 'checkbox', checked: !!r.names }), ev = el('input', { type: 'checkbox', checked: r.events !== false });
  const here = el('div', { className: 'stack tight' }), devices = el('div', { className: 'stack tight' });
  const drawHere = () => {
    const blocked = supported() && Notification.permission === 'denied';
    here.replaceChildren(el('div', { className: 'row between' }, el('span', { textContent: !online() ? 'Notifications need an online account.' : hereOn() ? 'On for this device.' : blocked ? 'Blocked for this site in this browser.' : 'Off for this device.' }),
      online() && (hereOn() ? btn('Turn off here', attempt(async () => { await turnOffHere(); drawHere(); drawDevices(); })) : btn('Turn on here', attempt(async () => { await turnOnHere(); drawHere(); drawDevices(); toast('Notifications turned on for this device'); }), 'primary'))),
      apple && !installed() && hint('On iPhone and iPad: add the dashboard to your Home Screen first, then open it from there.'), blocked && hint('Allow notifications in the browser’s settings for this site, then press Turn on here.'));
  };
  const drawDevices = attempt(async () => {
    if (!online()) return;
    const list = await state.store.listPushDevices();
    devices.replaceChildren(list.length ? el('p', { className: 'hint', textContent: 'Sent to: ' + list.map(d => d.name + (d.id === device ? ' (this one)' : '')).join(', ') }) : hint('No device has notifications turned on yet.'));
  });
  drawHere(); drawDevices();
  const d = dialog('Notifications', el('div', { className: 'stack' }, here, devices,
    el('div', { className: 'formgrid' }, field('Remind me', lead), field('Morning summary', morning)), el('label', { className: 'check' }, ev, el('span', { textContent: 'Also remind me of calendar events' })), el('label', { className: 'check' }, names, el('span', { textContent: 'Show task names in notifications' })),
    hint('Firebase sends them, so they arrive even when your phone’s dashboard and your PC are off. It can’t read your encrypted tasks: an open dashboard leaves it only the text of each notification for the next two weeks. That text is not encrypted, so names stay out unless you tick the box above. Each one is deleted once sent.'),
    hint('Leave the time empty for no morning summary. Changes to your plan reach Firebase the next time the dashboard is open on any device.')),
  close => [reminders() && btn('Turn off', async () => { await setSetting({ remind: null }); pref.set('pushHere', false); await sync(true); if (online()) await state.store.wipeNotifications(); close(); toast('Notifications turned off'); }, 'danger'), btn('Cancel', close),
    btn('Send a test', async () => { if (!online()) throw new Error('Notifications need an online account.'); await sendTest(); toast('Test sent. It arrives within a minute on every device that has notifications on.'); }),
    btn('Save', async () => { await setSetting({ remind: { lead: +lead.value, morning: morning.value || null, names: names.checked, events: ev.checked } }); close(); await sync(true); toast('Notifications saved'); }, 'primary')].filter(Boolean));
  d.classList.add('wide'); return d;
}
