// Phone reminders through ntfy, a free notification app. The open dashboard sends them when a task is due.
import { state, bus, all, get, save, settings, setSetting, pref, uid } from './core.js';
import { el, attempt, toast, today, mins, hhmm } from './util.js';
import { btn, hint, dialog, field, choose } from './ui.js';
import { onPC } from './ai.js';
import { onDay } from './gcal.js';
import { dueCare } from './animals.js';

export const reminders = () => { const r = settings().remind; return r?.topic ? r : null; };
const randomTopic = () => 'dash-' + [...crypto.getRandomValues(new Uint8Array(18))].map(b => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
export async function push(r, title, message) {
  let res; try { res = await fetch('https://ntfy.sh/' + encodeURIComponent(r.topic), { method: 'POST', body: message, headers: { Title: title.replace(/[^\x20-\x7e]/g, '').slice(0, 100) || 'Dashboard', Tags: 'calendar', Click: location.origin + location.pathname.replace(/[^/]*$/, '') }, credentials: 'omit', referrerPolicy: 'no-referrer' }); } catch { throw new Error('Could not reach ntfy. Check the internet connection.'); }
  if (!res.ok) throw new Error(res.status === 429 ? 'ntfy is limiting messages. Try again later.' : 'ntfy did not accept the reminder.');
}
// Only one open page sends, and it remembers what it sent so nothing comes twice.
export const sendsHere = () => pref.get('remindHere', onPC);
let isHost = false, release = null, busy = false;
async function check() {
  const r = reminders(); if (!r || !isHost || !sendsHere() || !state.key || !state.ready || busy) return;
  busy = true;
  try {
    const now = new Date(), t = today(), min = now.getHours() * 60 + now.getMinutes(), lead = r.lead ?? 10, sent = { ...(get('remindlog')?.sent || {}) }, out = [];
    const soon = (at, key, title, text) => { const go = at - lead; if (min >= go && min < go + 15 && !sent[key]) out.push([key, title, text]); };
    for (const x of all('task').filter(x => !x.done && x.due === t)) {
      const name = r.names ? x.title.replace(/(?:^|\s)#\S+/g, '').trim() : 'A task';
      if (x.time) soon(mins(x.time), `t|${x.id}|${t}|${x.time}`, r.names ? name : 'Task starting', `${r.names ? 'Starts' : 'A task starts'} at ${x.time}${x.end ? ', until ' + x.end : ''}.`);
      else if (x.end) soon(mins(x.end), `t|${x.id}|${t}|e${x.end}`, r.names ? name : 'Task due', `${r.names ? 'Due' : 'A task is due'} by ${x.end}.`);
    }
    if (r.events) for (const e of onDay(t).filter(e => e[2] && e[1] === t)) soon(mins(e[2]), `e|${e[0]}|${t}|${e[2]}`, r.names ? e[0] : 'Calendar event', `${r.names ? 'Starts' : 'An event starts'} at ${e[2]}.`);
    if (r.morning && min >= mins(r.morning) && min < mins(r.morning) + 60 && !sent['m|' + t]) {
      const list = all('task').filter(x => !x.done && x.due && x.due <= t), late = list.filter(x => x.due < t).length, ev = r.events ? onDay(t).length : 0, care = dueCare().length;
      if (list.length || ev || care) out.push(['m|' + t, 'Your day', [list.length && `${list.length} task${list.length > 1 ? 's' : ''} for today${late ? `, ${late} overdue` : ''}`, ev && `${ev} event${ev > 1 ? 's' : ''}`, care && `${care} animal care job${care > 1 ? 's' : ''}`].filter(Boolean).join(' and ') + '.' + (r.names && list.length ? ' ' + list.slice(0, 5).map(x => x.title).join(', ') : '')]);
      else sent['m|' + t] = Date.now();
    }
    if (!out.length) return;
    for (const [key, title, text] of out) { try { await push(r, title, text); sent[key] = Date.now(); } catch { /* try again next minute */ } }
    for (const k of Object.keys(sent)) if (Date.now() - sent[k] > 3 * 864e5) delete sent[k];
    await save({ id: 'remindlog', type: 'remindlog', sent });
  } finally { busy = false; }
}
setInterval(check, 30000); bus.addEventListener('change', () => setTimeout(check, 1000));
bus.addEventListener('gate', () => {
  if (!state.key) { release?.(); return; }
  if (!release) { const stop = new AbortController(); release = () => stop.abort(); navigator.locks.request('dashboard-remind', { signal: stop.signal }, () => new Promise(done => { isHost = true; release = done; check(); })).catch(() => {}).finally(() => { isHost = false; release = null; }); }
});
export function remindDialog() {
  const r = reminders() || { topic: randomTopic(), lead: 10, morning: '08:00', names: false, events: true };
  const lead = choose('Remind me', [['0', 'At the time'], ['5', '5 minutes before'], ['10', '10 minutes before'], ['30', '30 minutes before'], ['60', '1 hour before']], r.lead ?? 10), morning = el('input', { type: 'time', value: r.morning || '', ariaLabel: 'Morning summary' }), names = el('input', { type: 'checkbox', checked: !!r.names }), ev = el('input', { type: 'checkbox', checked: r.events !== false }), here = el('input', { type: 'checkbox', checked: sendsHere() });
  const out = (href, t) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', textContent: t }), link = `https://ntfy.sh/${r.topic}`;
  const d = dialog('Phone reminders', el('div', { className: 'stack' }, el('ol', { className: 'steps' }, el('li', {}, 'Install ntfy on your phone from ', out('https://play.google.com/store/apps/details?id=io.heckel.ntfy', 'Google Play'), ' or ', out('https://apps.apple.com/app/ntfy/id1625396347', 'the App Store'), '.'), el('li', {}, 'In ntfy, press +, and subscribe to this topic:', el('div', { className: 'cmd' }, el('code', { textContent: r.topic }), btn('Copy', async e => { try { await navigator.clipboard.writeText(r.topic); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Select and copy'; } }))), el('li', {}, 'Press Save, then Send a test.')),
    el('div', { className: 'formgrid' }, field('Remind me', lead), field('Morning summary', morning)), el('label', { className: 'check' }, ev, el('span', { textContent: 'Also remind me of calendar events' })), el('label', { className: 'check' }, names, el('span', { textContent: 'Show task names in reminders' })), el('label', { className: 'check' }, here, el('span', { textContent: 'Send reminders from this device' })),
    hint('Reminders only go out while the dashboard is open and unlocked on a device that sends them, usually your PC. ntfy is a public service: anyone who knows the topic could read it, so it’s random, and task names stay out unless you tick the box. ' + (r.names ? '' : '')), hint(`Leave the time empty for no morning summary. Topic page: ${link}`)),
  close => [reminders() && btn('Turn off', async () => { await setSetting({ remind: null }); close(); toast('Reminders turned off'); }, 'danger'), btn('Cancel', close), btn('Send a test', async () => { await push(r, 'Dashboard', 'Reminders are working.'); toast('Test sent'); }), btn('Save', async () => {
    pref.set('remindHere', here.checked);
    await setSetting({ remind: { topic: r.topic, lead: +lead.value, morning: morning.value || null, names: names.checked, events: ev.checked } }); close(); toast('Reminders saved');
  }, 'primary')].filter(Boolean));
  d.classList.add('wide'); return d;
}
export { uid, hhmm };
