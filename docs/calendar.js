import { all, settings } from './core.js';
import { el, iso, at, today, nice, sortTasks, timeText, isoWeek } from './util.js';
import { iconBtn, btn, fill, hint, head } from './ui.js';
import { nav, pickDay } from './nav.js';
import { taskRow, taskAdder } from './tasks.js';
import { onDay, eventRow } from './gcal.js';
import { top } from './urgency.js';
import { careDays, careName, careOn } from './animals.js';

export function month(getPicked, onPick, small) {
  let cursor = at(getPicked()); cursor.setDate(1);
  const label = el('h2'), grid = el('div', { className: 'cal' + (small ? ' small' : '') });
  const move = n => { cursor.setMonth(cursor.getMonth() + n); update(); };
  function update() {
    label.textContent = cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const ws = settings().weekStart, start = new Date(cursor); start.setDate(1 - ((cursor.getDay() - ws + 7) % 7));
    const feeds = careDays(iso(start), iso(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 41))), tasks = {}; for (const t of all('task')) if (t.due && !t.done) (tasks[t.due] ??= []).push(t);
    const notes = new Set(all('day').filter(d => d.text).map(d => d.date)), evs = d => onDay(d), cells = [el('div', { className: 'dow cw', textContent: small ? '' : 'Week' })];
    for (let i = 0; i < 7; i++) cells.push(el('div', { className: 'dow', textContent: new Date(2023, 0, 1 + ((ws + i) % 7)).toLocaleDateString(undefined, { weekday: 'short' }).slice(0, small ? 2 : 3) }));
    for (let i = 0; i < 42; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i); const s = iso(d), list = sortTasks(tasks[s] || []);
      if (i === 35 && d.getMonth() !== cursor.getMonth()) break;
      if (i % 7 === 0) { const mon = new Date(d); mon.setDate(d.getDate() + ((1 - d.getDay() + 7) % 7)); cells.push(el('div', { className: 'cw', textContent: isoWeek(iso(mon)) })); }
      const u = top(list), care = feeds[s] || [], f = care.find(x => x.c)?.c;
      const cell = el('button', { type: 'button', className: 'day' + (d.getMonth() !== cursor.getMonth() ? ' out' : '') + (s === today() ? ' now' : '') + (u ? ' urg u-' + u : '') + (f ? ' feed' : ''), onclick: () => { onPick(s); update(); }, ariaLabel: `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}, ${list.length} task${list.length === 1 ? '' : 's'}`, ariaPressed: String(s === getPicked()) },
        el('span', { className: 'num', textContent: d.getDate() }), el('span', { className: 'dot' + (list.length ? ' on' : evs(s).length ? ' ev' : notes.has(s) ? ' text' : '') }), !small && evs(s).slice(0, 1).map(e => el('span', { className: 'chip evchip', textContent: (e[2] && e[1] === s ? e[2] + ' ' : '') + e[0] })), !small && list.slice(0, 2).map(t => el('span', { className: 'chip' + (t.prio ? ' u-' + t.prio : ''), textContent: (t.time || timeText(t)) + ' ' + t.title })), !small && list.length > 2 && el('span', { className: 'chip more', textContent: `${list.length - 2} more` }), !small && care.length > 0 && el('span', { className: 'chip feedchip', textContent: care.length > 1 ? `${care.length} care jobs` : careName(care[0].a, care[0].s) }));
      if (f) cell.style.setProperty('--ac', f);
      cells.push(cell);
    }
    grid.replaceChildren(...cells);
  }
  update();
  return { node: el('div', { className: 'month' }, el('div', { className: 'calhead' }, label, el('div', { className: 'row tight' }, iconBtn('left', 'Previous month', () => move(-1)), iconBtn('right', 'Next month', () => move(1)))), grid), update, show(s) { cursor = at(s); cursor.setDate(1); update(); } };
}
export function calendar(root) {
  const list = el('div'), title = el('h2');
  const m = month(() => nav.date, s => { pickDay(s); update(); });
  function update() {
    m.update(); title.textContent = nice(nav.date);
    fill(list, () => { const l = sortTasks(all('task').filter(t => t.due === nav.date)), ev = onDay(nav.date), care = careOn(nav.date); return l.length || ev.length || care.length ? [...ev.map(eventRow), ...care, ...l.map(t => taskRow(t, { noDate: true }))] : hint('Nothing on this day.'); });
  }
  root.append(head('Calendar', btn('Today', () => { pickDay(today()); m.show(today()); update(); })), m.node, el('div', { className: 'dayview' }, title, taskAdder(() => nav.date), list)); update();
  return update;
}
