// The day page: a line about the day, its schedule and tasks, and how the hours add up.
import { all, settings, setSetting, uid } from './core.js';
import { el, toast, at, today, shift, nice, sortTasks, tagsOf, isoWeek, span, parseTask } from './util.js';
import { btn, iconBtn, hint, fill, textDoc, svg, dialog, field, timelineBtn } from './ui.js';
import { nav, go, openDay, openNote, openConvo, pickDay, openTimeline } from './nav.js';
import { taskRow, taskAdder, addTask } from './tasks.js';
import { addNote } from './notes.js';
import { ask, sharing } from './ai.js';
import { spotify, player } from './spotify.js';
import { load as loadWeather, strip, rainChip } from './weather.js';
import { onDay, eventRow } from './gcal.js';
import { dueCare, careRow } from './animals.js';

const hrs = n => `${Math.round(n * 10) / 10}`;
export function ring(date) {
  const routine = settings().routine, used = routine.reduce((s, r) => s + r.hours, 0), free = Math.max(0, 24 - used);
  const planned = all('task').filter(t => t.due === date && t.time).reduce((s, t) => s + span(t), 0) / 60, left = free - planned, share = free ? Math.min(1, planned / free) : planned ? 1 : 0;
  const R = 62, C = 2 * Math.PI * R, title = `${hrs(planned)} of ${hrs(free)} free hours planned`;
  const arc = svg('circle', { cx: 80, cy: 80, r: R, class: 'arc' + (left < 0 ? ' over' : ''), 'stroke-dasharray': `${share * C} ${C}`, transform: 'rotate(-90 80 80)' }, svg('title', {}, title));
  const chart = svg('svg', { viewBox: '0 0 160 160', class: 'ring', role: 'img', 'aria-label': title }, svg('circle', { cx: 80, cy: 80, r: R, class: 'track' }, svg('title', {}, title)), share > 0 ? arc : '', svg('text', { x: 80, y: 84, class: 'big' }, hrs(Math.abs(left))), svg('text', { x: 80, y: 104, class: 'cap' }, left < 0 ? 'hours over' : 'free hours left'));
  return el('section', { className: 'ringcard' }, chart, el('div', { className: 'ringtext' }, el('h2', { textContent: 'Your hours' }),
    el('p', {}, el('span', { className: 'key planned' + (left < 0 ? ' over' : '') }), `${hrs(planned)} planned`), el('p', {}, el('span', { className: 'key' }), `${hrs(Math.max(0, left))} free`), el('p', { className: 'hint', textContent: routine.map(r => `${r.name} ${hrs(r.hours)}h`).join(', ') || 'No routine set' }), btn('Set routine', editRoutine, 'plain flush')));
}
function editRoutine() {
  let list = settings().routine.map(r => ({ ...r })); const box = el('div', { className: 'stack' });
  const draw = () => box.replaceChildren(hint('Hours that are always taken each day. The rest counts as free time.'), ...list.map((r, i) => el('div', { className: 'row nowrap' }, el('input', { type: 'text', value: r.name, maxLength: 40, ariaLabel: 'Name', oninput: e => { r.name = e.target.value; } }), el('input', { type: 'number', value: r.hours, min: 0, max: 24, step: 0.5, ariaLabel: 'Hours', oninput: e => { r.hours = +e.target.value; } }), btn('×', () => { list.splice(i, 1); draw(); }, 'plain'))), btn('Add another', () => { list.push({ name: '', hours: 1 }); draw(); }));
  draw();
  dialog('Daily routine', box, close => [btn('Cancel', close), btn('Save', async () => {
    list = list.filter(r => r.name.trim() && r.hours > 0).map(r => ({ name: r.name.trim(), hours: r.hours }));
    if (list.reduce((s, r) => s + r.hours, 0) > 24) throw new Error('That adds up to more than 24 hours.');
    await setSetting({ routine: list }); close();
  }, 'primary')]);
}

export function home(root) {
  const date = nav.date, isToday = date === today(), doc = textDoc('day', date, isToday ? 'A line about today' : 'A line about this day', 'Day note');
  const adder = taskAdder(() => date, 'Write something', [
    btn('Note', async () => { const v = adder.input.value.trim(); if (!v) return adder.input.focus(); adder.input.value = ''; const n = await addNote(v.slice(0, 60), v.length > 60 ? v : ''); toast('Saved as ' + n.title + '.txt', 'Open', () => openNote(n.id)); }),
    btn('Ask AI', async () => { const v = adder.input.value.trim(); if (!v) return adder.input.focus(); const convo = uid(); await ask({ text: v, convo, share: sharing() }); adder.input.value = ''; nav.convo = convo; go('ask'); })]);
  adder.classList.add('capture'); adder.querySelector('.primary').textContent = 'Task';
  const list = el('div', { className: 'daytasks' }), rings = el('div'), sky = el('div'), recent = el('div', { className: 'recent' }), music = spotify() && isToday ? player(true) : null;
  root.append(
    el('div', { className: 'daybar' }, el('div', {}, el('b', { textContent: (isToday ? 'Today, ' : '') + at(date).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) }), btn(`Week ${isoWeek(date)}`, () => go('week'), 'plain weeklink')),
      el('div', { className: 'row tight' }, !isToday && btn('Today', () => pickDay(today())), timelineBtn(openTimeline), iconBtn('left', 'Previous day', () => pickDay(shift(date, -1))), iconBtn('right', 'Next day', () => pickDay(shift(date, 1))))),
    el('h1', { textContent: isToday ? 'Today’s plan' : `Plan for ${at(date).toLocaleDateString(undefined, { weekday: 'long' })}` }), el('div', { className: 'quote' }, doc.node), sky, adder, list, rings, music ? music.node : '', recent);
  function update() {
    doc.update(); sky.replaceChildren(...[strip(date)].filter(Boolean)); sky.hidden = !sky.firstChild;
    fill(list, () => {
      const day = sortTasks(all('task').filter(t => t.due === date)), late = isToday ? sortTasks(all('task').filter(t => !t.done && t.due && t.due < date)) : [];
      const sect = (name, l, o) => l.length > 0 && el('div', { className: 'dsect' }, el('h3', { textContent: name }), l.map(t => taskRow(t, { noDate: true, subs: true, extra: rainChip, ...o })));
      const timed = day.filter(t => t.time || t.end), rest = day.filter(t => !t.time && !t.end), tags = [...new Set(rest.map(t => tagsOf(t.title)[0]).filter(Boolean))].sort();
      const upcoming = isToday ? sortTasks(all('task').filter(t => !t.done && t.due > date && t.due <= shift(date, 7))).slice(0, 4) : [];
      const evs = onDay(date), care = isToday ? dueCare() : [];
      return [sect('Overdue', late, { noDate: false }), evs.length > 0 && el('div', { className: 'dsect' }, el('h3', { textContent: 'Calendar' }), evs.map(eventRow)), care.length > 0 && el('div', { className: 'dsect' }, el('h3', { textContent: 'Animals' }), care.map(careRow)), sect('Schedule', timed, { timeFirst: true }), tags.map(g => sect(g[0].toUpperCase() + g.slice(1), rest.filter(t => tagsOf(t.title)[0] === g))), sect('Tasks', rest.filter(t => !tagsOf(t.title).length)), !day.length && !late.length && !evs.length && !care.length && hint(isToday ? 'Nothing planned today. Add a task above, or click an hour in the timeline.' : 'Nothing planned for this day.'), sect('Coming up', upcoming, { noDate: false, subs: false })];
    });
    fill(rings, () => ring(date));
    fill(recent, () => {
      const ns = all('note').sort((a, b) => b.pinned - a.pinned || b.updated - a.updated).slice(0, 4), qs = all('question').sort((a, b) => b.created - a.created).slice(0, 4);
      return [ns.length > 0 && el('section', {}, el('h3', { textContent: 'Recent notes' }), ns.map(n => btn(n.title + '.txt', () => openNote(n.id), 'plain left item'))), qs.length > 0 && el('section', {}, el('h3', { textContent: 'Recent questions' }), qs.map(q => btn(q.text.slice(0, 70), () => openConvo(q.convo), 'plain left item')))];
    });
  }
  const fresh = () => loadWeather().then(() => { if (root.isConnected) update(); }), timer = setInterval(() => { if (!document.hidden) fresh(); }, 300000);
  document.addEventListener('weather', update);
  update(); fresh(); update.leave = () => { doc.leave(); music?.leave(); clearInterval(timer); document.removeEventListener('weather', update); };
  return update;
}
export { openDay, nice, parseTask, addTask };
