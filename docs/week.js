import { all, settings } from './core.js';
import { el, at, today, shift, sortTasks, tagsOf, isoWeek, weekStartOf } from './util.js';
import { btn, iconBtn, hint, fill, textDoc, timelineBtn } from './ui.js';
import { nav, pickDay, go, openDay, openTag, openTimeline } from './nav.js';
import { taskRow, taskAdder } from './tasks.js';
import { load as loadWeather, rainChip, dayWeather } from './weather.js';
import { onDay, eventRow } from './gcal.js';

export function week(root) {
  const start = weekStartOf(nav.date, settings().weekStart), days = Array.from({ length: 7 }, (_, i) => shift(start, i)), doc = textDoc('week', start, 'Notes for the week', 'Week notes');
  const list = el('div', { className: 'weekdays' }), tags = el('div', { className: 'tagcards' }), bar = el('p', { className: 'hint' });
  const open = new Set(days.filter(d => d === today() || (!days.includes(today()) && d === days[0]))), drafts = {};
  const move = n => { pickDay(shift(start, n)); go('week'); };
  root.append(el('div', { className: 'head' }, el('div', {}, el('h1', { textContent: `Week ${isoWeek(days.find(d => at(d).getDay() === 1))}` }), bar), el('div', { className: 'row tight' }, btn('This week', () => { pickDay(today()); go('week'); }), timelineBtn(openTimeline), iconBtn('left', 'Previous week', () => move(-7)), iconBtn('right', 'Next week', () => move(7)))),
    el('div', { className: 'weekgrid' }, el('section', { className: 'panelcard' }, el('h2', { textContent: 'To do' }), list), el('section', { className: 'panelcard' }, el('h2', { textContent: 'Notes' }), doc.node)), tags);
  function update() {
    doc.update();
    const ts = all('task').filter(t => t.due >= days[0] && t.due <= days[6]);
    const f = s => at(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    bar.textContent = `${f(days[0])} to ${f(days[6])}, ${ts.filter(t => t.done).length} of ${ts.length} done`;
    fill(list, () => days.map(d => {
      const l = sortTasks(ts.filter(t => t.due === d)), a = taskAdder(() => d, 'Add a task'); a.input.value = drafts[d] || ''; a.input.oninput = () => { drafts[d] = a.input.value; }; a.addEventListener('submit', () => { drafts[d] = ''; });
      const n = el('details', { open: open.has(d) }, el('summary', {}, el('span', { className: d === today() ? 'now' : '', textContent: at(d).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric' }) }), el('span', { className: 'count', textContent: (w => (w ? `${Math.round(w.max)}°  ` : ''))(dayWeather(d)) + (l.length ? `${l.filter(t => t.done).length}/${l.length}` : '') })), onDay(d).map(eventRow), l.map(t => taskRow(t, { noDate: true, timeFirst: true, extra: rainChip })), a, btn('Open day', () => openDay(d), 'plain flush'));
      n.ontoggle = () => { if (n.open) open.add(d); else open.delete(d); };
      return n;
    }));
    fill(tags, () => {
      const g = {}; for (const t of all('task')) if (!t.done) for (const x of tagsOf(t.title)) (g[x] ??= []).push(t);
      const names = Object.keys(g).sort();
      return names.length ? names.map(x => el('section', { className: 'panelcard' }, el('h2', {}, btn('#' + x, () => openTag(x), 'plain flush')), sortTasks(g[x]).slice(0, 8).map(t => taskRow(t)))) : hint('Put a #tag in a task, like “invoice #work”, and it gets its own card here.');
    });
  }
  update(); loadWeather().then(() => { if (root.isConnected) update(); }); update.leave = doc.leave;
  return update;
}
