// Calendars from Google (or Outlook or iCloud) through their private calendar address.
// The PC program fetches it; the events are kept encrypted so every device shows them.
import { state, bus, get, save, remove } from './core.js';
import { el, attempt, toast, today, shift, nice } from './util.js';
import { btn, hint, dialog, field, appNote } from './ui.js';
import { onPC } from './ai.js';
import { readCalendar } from './ics.js';

export const feeds = () => get('calfeeds')?.feeds || [];
export const events = () => get('calevents')?.events || [];
export const onDay = d => events().filter(e => e[1] <= d && e[3] >= d);
async function fetchFeed(url) {
  let r; try { r = await fetch('/calendar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) }); } catch { throw new Error('The dashboard program isn’t running. Start it again.'); }
  if (r.status === 404) throw new Error('Restart the dashboard program to use calendars.');
  const d = await r.json(); if (!r.ok) throw new Error(d.error); return d.text;
}
let running = null;
export const syncCalendars = () => (running ||= (async () => {
  if (!onPC || !feeds().length) return 0;
  const from = shift(today(), -7), to = shift(today(), 90), all = [], failed = [];
  for (const f of feeds()) { try { all.push(...readCalendar(await fetchFeed(f.url), from, to, f.name)); } catch (e) { failed.push(`${f.name}: ${e.message}`); } }
  if (!state.key) return 0;
  if (failed.length < feeds().length) await save({ id: 'calevents', type: 'calevents', events: all.sort((a, b) => (a[1] + a[2]).localeCompare(b[1] + b[2])).slice(0, 4000) });
  if (failed.length) throw new Error(failed.join(' '));
  return all.length;
})().finally(() => { running = null; }));
// Every 30 minutes while the dashboard is open on the PC.
const due = () => onPC && state.key && state.ready && feeds().length && Date.now() - (get('calevents')?.updated || 0) > 1800000;
setInterval(() => { if (due()) syncCalendars().catch(() => {}); }, 120000);
bus.addEventListener('gate', () => setTimeout(() => { if (due()) syncCalendars().catch(() => {}); }, 4000));

export function calendarDialog() {
  if (!onPC) return dialog('Calendars', el('div', { className: 'stack' }, hint('Add calendars from the dashboard app on your PC. They then show on every device, including this one.'), appNote('Adding a calendar')), close => [btn('OK', close, 'primary')]);
  const name = el('input', { type: 'text', placeholder: 'Name, like Personal', ariaLabel: 'Name', maxLength: 30 }), url = el('input', { type: 'password', placeholder: 'Paste the secret address', ariaLabel: 'Secret address', autocomplete: 'off', spellcheck: false, maxLength: 1000 });
  const list = el('div', { className: 'stack tight' }), out = (href, t) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', textContent: t });
  const draw = () => list.replaceChildren(...feeds().map((f, i) => el('div', { className: 'row between' }, el('span', { textContent: f.name }), btn('Remove', async () => { const l = feeds().filter((_, j) => j !== i); await save({ id: 'calfeeds', type: 'calfeeds', feeds: l }); if (!l.length && get('calevents')) await remove('calevents'); else await syncCalendars().catch(() => {}); draw(); }, 'plain'))), feeds().length ? '' : hint('No calendars yet.'));
  draw();
  const d = dialog('Calendars', el('div', { className: 'stack' }, el('ol', { className: 'steps' }, el('li', {}, 'Open ', out('https://calendar.google.com/calendar/r/settings', 'Google Calendar settings'), ' on a computer and pick your calendar on the left.'), el('li', {}, 'Under Integrate calendar, copy Secret address in iCal format.'), el('li', {}, 'Paste it here. Outlook and iCloud calendar links work too.')), list, field('Name', name), field('Secret address', url), hint('Anyone with this address can see your calendar, so it’s kept encrypted and only your PC fetches it. If it ever leaks, reset it in Google Calendar. Events are read-only here, and changes can take a while to show.')),
    close => [btn('Close', close), btn('Add calendar', async () => {
      const u = url.value.trim().replace(/^webcal:/i, 'https:'); if (!/^https:\/\/\S+$/i.test(u)) throw new Error('Paste the address that starts with https://');
      const n = name.value.trim() || 'Calendar'; if (feeds().some(f => f.url === u)) throw new Error('That calendar is already added.');
      const text = await fetchFeed(u); if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('That address isn’t a calendar. Copy the iCal address again.');
      await save({ id: 'calfeeds', type: 'calfeeds', feeds: [...feeds(), { name: n.slice(0, 30), url: u }] }); name.value = url.value = '';
      toast(`${await syncCalendars()} events found`); draw();
    }, 'primary')]);
  d.classList.add('wide'); return d;
}
export async function disconnectCalendars() { if (get('calevents')) await remove('calevents'); if (get('calfeeds')) await remove('calfeeds'); }
export const eventText = e => (e[2] ? `${e[1] < e[3] ? '' : ''}${e[2]}${e[4] && e[3] === e[1] ? ' – ' + e[4] : ''}` : 'All day');
export function eventDialog(e) {
  const when = e[2] ? `${nice(e[1])}, ${e[2]}${e[3] === e[1] ? ' – ' + e[4] : ` to ${nice(e[3])}, ${e[4]}`}` : e[1] === e[3] ? `${nice(e[1])}, all day` : `${nice(e[1])} to ${nice(e[3])}`;
  return dialog(e[0], el('div', { className: 'stack tight' }, el('p', { textContent: when }), e[5] && el('p', { className: 'soft', textContent: e[5] }), e[6] && el('p', { className: 'soft', textContent: `From ${e[6]}` }), hint('Change it in your calendar app.')), close => [btn('Close', close, 'primary')]);
}
export const eventRow = e => el('div', { className: 'task event' }, el('span', { className: 'evdot' }), el('button', { type: 'button', className: 'plain left taskname', onclick: attempt(() => eventDialog(e)) }, el('span', { className: 'tt' }, el('span', { className: 'time', textContent: eventText(e) + ' ' }), e[0]), e[5] && el('small', { textContent: e[5] })));
