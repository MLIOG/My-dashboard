// Home: the command bar, then the day's widgets. Other days show the same page for that day.
import { bus, all, settings, setSetting, uid, pref } from './core.js';
import { el, toast, attempt, at, today, shift, nice, sortTasks, tagsOf, isoWeek, span, parseTask } from './util.js';
import { btn, iconBtn, icon, hint, fill, textDoc, svg, dialog, field, timelineBtn } from './ui.js';
import { nav, go, openDay, openNote, openConvo, pickDay, openTimeline } from './nav.js';
import { taskRow, addTask, editTask } from './tasks.js';
import { openPopup, pressable } from './sidebar.js';
import { addNote } from './notes.js';
import { ask, sharing } from './ai.js';
import { answer } from './ask.js';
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

/* ----- Home: one bar on top, then the widgets you chose ----- */
export const WIDGETS = { note: 'A line about the day', weather: 'Weather', plan: 'Tasks, calendar and animals', hours: 'Your hours', music: 'Spotify player', recent: 'Recent notes and questions' };
export const homeWidgets = () => { const h = settings().home; return Array.isArray(h) ? h.filter(k => WIDGETS[k]) : []; }; // a new Home is just the bar
const COMMANDS = [['/ai', 'Ask the AI', 'ask'], ['/task', 'Add a task', 'plan'], ['/note', 'Save a note', 'note']];
const ALIAS = { '/ai': 'ai', '/ask': 'ai', '/task': 'task', '/t': 'task', '/note': 'note', '/n': 'note' };
const saveWidgets = async list => { await setSetting({ home: list }); bus.dispatchEvent(new Event('reload')); };
function addWidget(from) {
  const have = homeWidgets(), left = Object.keys(WIDGETS).filter(k => !have.includes(k)), r = from.getBoundingClientRect();
  if (!left.length) return toast('Everything is already on Home.');
  openPopup(r.left, r.bottom + 4, left.map(k => [WIDGETS[k], async () => { await saveWidgets([...homeWidgets(), k]); toast('Added. Right-click or long-press it to move or remove it.'); }]), from);
}
const widgetMenu = k => () => { const l = homeWidgets(), i = l.indexOf(k), move = n => () => { const c = [...l]; [c[i], c[i + n]] = [c[i + n], c[i]]; return saveWidgets(c); };
  return [i > 0 && ['Move up', move(-1)], i < l.length - 1 && ['Move down', move(1)], ['Remove from Home', () => saveWidgets(l.filter(x => x !== k)), 'danger']]; };
export function home(root) {
  const date = nav.date, isToday = date === today(), doc = textDoc('day', date, isToday ? 'A line about today' : 'A line about this day', 'Day note'), shown = homeWidgets();
  const input = el('input', { type: 'text', placeholder: 'Ask anything, or type /task or /note', ariaLabel: 'Command bar', autocomplete: 'off', maxLength: 6000 }), hints = el('div', { className: 'cmdhints' });
  const clear = () => { input.value = ''; showHints(); };
  const run = attempt(async () => {
    const v = input.value.trim().replace(/^[／∕÷]/u, '/'); if (!v) return input.focus();
    const m = v.match(/^(\/\w+)\s*([\s\S]*)$/), cmd = m ? ALIAS[m[1].toLowerCase()] : 'ai', text = (m && cmd ? m[2] : v).trim();
    if (m && !cmd) throw new Error(`There’s no ${m[1]} command. Use /ai, /task or /note.`);
    if (!text) throw new Error(cmd === 'task' ? 'Write the task after /task.' : cmd === 'note' ? 'Write the note after /note.' : 'Write your question after /ai.');
    if (cmd === 'task') {
      const t = parseTask(text);
      if (!t.due || ((t.time || t.end) && t.due === today() && !/\b(today|tonight)\b/i.test(text) && !text.includes(today()))) t.due = date;
      return editTask(t, clear);
    }
    if (cmd === 'note') { const n = await addNote(text.slice(0, 60), text.length > 60 ? text : ''); clear(); return toast('Saved as ' + n.title + '.txt', 'Open', () => openNote(n.id)); }
    const last = pref.get('homeAsk'), convo = last && Date.now() - last.at < 1800000 ? last.convo : uid(); // keep talking for half an hour
    await ask({ text, convo, share: sharing() }); pref.set('homeAsk', { convo, at: Date.now() }); clear(); update();
  });
  // The menu opens whenever the word being typed starts with a slash, wherever it is in the bar.
  const token = () => { const m = input.value.slice(0, input.selectionEnd ?? input.value.length).match(/(?:^|\s)([\/／∕÷]\w*)$/u); return m ? '/' + m[1].slice(1) : null; };
  const pick = c => { const v = input.value, end = input.selectionEnd ?? v.length, t = token(), before = t == null ? v.slice(0, end) : v.slice(0, end).replace(/[\/／∕÷]\w*$/u, ''), rest = (before + v.slice(end)).replace(/^\s*\/\w*\s*/, '').trim(); input.value = c + ' ' + rest; input.focus(); input.setSelectionRange(input.value.length, input.value.length); showHints(); };
  const showHints = all => { const t = token(); hints.replaceChildren(...(all || t != null ? COMMANDS.filter(([c]) => all || c.startsWith(t.toLowerCase())).map(([c, label, ic]) => el('button', { type: 'button', className: 'cmdhint', onclick: () => pick(c) }, icon(ic), el('b', { textContent: c }), el('span', { textContent: label }))) : [])); };
  for (const ev of ['input', 'keyup', 'compositionend', 'click']) input.addEventListener(ev, e => { if (e.key !== 'Escape' && e.key !== 'Tab') showHints(); });
  input.enterKeyHint = 'send';
  input.onkeydown = e => { if (e.key === 'Tab' && hints.firstChild) { e.preventDefault(); hints.firstChild.click(); } if (e.key === 'Escape') clear(); };
  const bar = el('form', { className: 'adder capture cmdbar', onsubmit: e => { e.preventDefault(); run(); } }, input, el('button', { type: 'button', className: 'primary slashbtn', ariaLabel: 'Commands', title: 'Commands', textContent: '/', onclick: () => { if (hints.firstChild) return showHints(); showHints(true); input.focus(); } }), hints);
  const reply = el('div', { className: 'homereply' }), list = el('div', { className: 'daytasks' }), rings = el('div'), sky = el('div'), recent = el('div', { className: 'recent' }), music = shown.includes('music') && spotify() && isToday ? player(true) : null;
  const parts = { note: el('div', { className: 'quote' }, doc.node), weather: sky, plan: list, hours: rings, music: music ? music.node : el('section', { className: 'replycard' }, hint('Connect Spotify to see what’s playing here.'), btn('Open connections', () => go('connections'))), recent };
  const plus = iconBtn('plus', 'Add to Home', () => addWidget(plus), 'addmenu homeadd');
  const box = k => { const w = el('div', { className: 'widget' }, parts[k]); pressable(w, widgetMenu(k)); return w; };
  root.append(
    el('div', { className: 'daybar' }, el('div', {}, el('b', { textContent: (isToday ? 'Today, ' : '') + at(date).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) }), btn(`Week ${isoWeek(date)}`, () => go('week'), 'plain weeklink')),
      el('div', { className: 'row tight' }, !isToday && btn('Today', () => pickDay(today())), timelineBtn(openTimeline), iconBtn('left', 'Previous day', () => pickDay(shift(date, -1))), iconBtn('right', 'Next day', () => pickDay(shift(date, 1))))),
    el('h1', { textContent: isToday ? 'Home' : `Plan for ${at(date).toLocaleDateString(undefined, { weekday: 'long' })}` }), bar, reply, ...shown.map(box), plus);
  function update() {
    fill(reply, () => {
      const h = pref.get('homeAsk'); if (!h || Date.now() - h.at > 12 * 36e5) return null;
      const q = all('question').filter(x => x.convo === h.convo).sort((a, b) => b.created - a.created)[0]; if (!q) return null;
      return el('section', { className: 'replycard' }, el('div', { className: 'row between nowrap' }, el('small', { textContent: 'AI' }), el('div', { className: 'row tight' }, btn('Open in Ask', () => openConvo(q.convo), 'plain'), iconBtn('close', 'Hide', () => { pref.set('homeAsk', null); update(); }))), answer(q));
    });
    if (shown.includes('note')) doc.update();
    if (shown.includes('weather')) { sky.replaceChildren(...[strip(date)].filter(Boolean)); if (!sky.firstChild) sky.append(hint('No weather yet. It shows once your location is known.')); }
    if (shown.includes('plan')) fill(list, () => {
      const day = sortTasks(all('task').filter(t => t.due === date)), late = isToday ? sortTasks(all('task').filter(t => !t.done && t.due && t.due < date)) : [];
      const sect = (name, l, o) => l.length > 0 && el('div', { className: 'dsect' }, el('h3', { textContent: name }), l.map(t => taskRow(t, { noDate: true, subs: true, extra: rainChip, ...o })));
      const timed = day.filter(t => t.time || t.end), rest = day.filter(t => !t.time && !t.end), tags = [...new Set(rest.map(t => tagsOf(t.title)[0]).filter(Boolean))].sort();
      const upcoming = isToday ? sortTasks(all('task').filter(t => !t.done && t.due > date && t.due <= shift(date, 7))).slice(0, 4) : [];
      const evs = onDay(date), care = isToday ? dueCare() : [];
      return [sect('Overdue', late, { noDate: false }), evs.length > 0 && el('div', { className: 'dsect' }, el('h3', { textContent: 'Calendar' }), evs.map(eventRow)), care.length > 0 && el('div', { className: 'dsect' }, el('h3', { textContent: 'Animals' }), care.map(careRow)), sect('Schedule', timed, { timeFirst: true }), tags.map(g => sect(g[0].toUpperCase() + g.slice(1), rest.filter(t => tagsOf(t.title)[0] === g))), sect('Tasks', rest.filter(t => !tagsOf(t.title).length)), !day.length && !late.length && !evs.length && !care.length && hint(isToday ? 'Nothing planned today. Type /task in the bar above, or click an hour in the timeline.' : 'Nothing planned for this day.'), sect('Coming up', upcoming, { noDate: false, subs: false })];
    });
    if (shown.includes('hours')) fill(rings, () => ring(date));
    if (shown.includes('recent')) fill(recent, () => {
      const ns = all('note').sort((a, b) => b.pinned - a.pinned || b.updated - a.updated).slice(0, 4), qs = all('question').sort((a, b) => b.created - a.created).slice(0, 4);
      return [ns.length > 0 && el('section', {}, el('h3', { textContent: 'Recent notes' }), ns.map(n => btn(n.title + '.txt', () => openNote(n.id), 'plain left item'))), qs.length > 0 && el('section', {}, el('h3', { textContent: 'Recent questions' }), qs.map(q => btn(q.text.slice(0, 70), () => openConvo(q.convo), 'plain left item')))];
    });
    if (JSON.stringify(homeWidgets()) !== JSON.stringify(shown) && !root.contains(document.activeElement)) bus.dispatchEvent(new Event('reload')); // changed in Customize, maybe on another device
  }
  const weatherOn = shown.includes('weather'), fresh = () => loadWeather().then(() => { if (root.isConnected) update(); }), timer = weatherOn ? setInterval(() => { if (!document.hidden) fresh(); }, 300000) : 0;
  document.addEventListener('weather', update);
  update(); if (weatherOn) fresh();
  if (innerWidth > 800) input.focus();
  update.leave = () => { doc.leave(); music?.leave(); clearInterval(timer); document.removeEventListener('weather', update); };
  return update;
}
export { openDay, nice, parseTask, addTask };
