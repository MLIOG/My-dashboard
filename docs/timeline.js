// The right-hand panel: month calendar and the day's hours.
import { all, get, save, bus } from './core.js';
import { el, attempt, today, nice, sortTasks, mins, hhmm, span, timeText } from './util.js';
import { nav, pickDay, openDay, here } from './nav.js';
import { editTask, setDone } from './tasks.js';
import { onDay, eventDialog } from './gcal.js';
import { month } from './calendar.js';

const PX = 46; // height of one hour
export function panel(root) {
  let dragging = false, shown = '';
  const m = month(() => nav.date, s => (here() === 'home' ? pickDay(s) : openDay(s)), true);
  const label = el('h3'), allDay = el('div', { className: 'allday' }), grid = el('div', { className: 'hours' }), scroll = el('div', { className: 'hourscroll' }, grid);
  root.replaceChildren(m.node, label, allDay, scroll);
  grid.style.height = 24 * PX + 'px';
  grid.onclick = e => {
    if (e.target !== grid && !e.target.classList.contains('hour')) return;
    const at = Math.max(0, Math.min(1410, Math.floor(((e.clientY - grid.getBoundingClientRect().top) / PX) * 2) * 30));
    editTask({ due: nav.date, time: hhmm(at), end: hhmm(Math.min(1439, at + 60)) });
  };
  function columns(list) { // overlapping tasks sit side by side
    const out = []; let cluster = [], until = -1;
    const close = () => { const cols = []; for (const x of cluster) { let c = cols.findIndex(e => e <= x.s); if (c < 0) c = cols.length; cols[c] = x.e; x.c = c; } for (const x of cluster) { x.n = cols.length; out.push(x); } cluster = []; };
    for (const t of list) { const e = t.time ? Math.min(1440, mins(t.time) + Math.max(30, span(t))) : Math.max(30, mins(t.end)), s = t.time ? mins(t.time) : e - 30; if (s >= until && cluster.length) { close(); until = -1; } cluster.push({ t, s, e }); until = Math.max(until, e); }
    if (cluster.length) close(); return out;
  }
  function block({ t, s, e, c, n }) {
    const b = el('div', { className: 'block' + (t.done ? ' done' : ''), tabIndex: 0, role: 'button', ariaLabel: `${timeText(t)} ${t.title}` },
      el('input', { type: 'checkbox', checked: t.done, ariaLabel: 'Done: ' + t.title, onclick: x => x.stopPropagation(), onchange: attempt(x => setDone(get(t.id), x.target.checked)) }),
      el('span', { className: 'bt', textContent: t.title }), el('small', { textContent: timeText(t) }), t.time && el('span', { className: 'grip' }));
    const place = (a, z) => { b.style.top = (a / 60) * PX + 'px'; b.style.height = Math.max(22, ((z - a) / 60) * PX - 2) + 'px'; };
    place(s, e); b.style.left = `calc(46px + (100% - 46px) * ${c / n})`; b.style.width = `calc((100% - 46px) / ${n} - 3px)`;
    b.onkeydown = x => { if (x.target === b && x.key === 'Enter') editTask(get(t.id) || t); };
    b.onpointerdown = x => {
      if (x.target.matches('input') || x.button) return;
      const sizing = x.target.className === 'grip', y0 = x.clientY; let a = s, z = e, moved = false;
      if (x.pointerType !== 'mouse') { b.onclick = () => editTask(get(t.id) || t); return; } // touch scrolls; a tap edits
      b.setPointerCapture(x.pointerId);
      b.onpointermove = y => {
        const d = Math.round(((y.clientY - y0) / PX) * 4) * 15; if (Math.abs(y.clientY - y0) > 4) { moved = dragging = true; }
        if (!moved) return;
        if (sizing) z = Math.max(s + 15, Math.min(1439, e + d)); else { a = Math.max(0, Math.min(1439 - (e - s), s + d)); z = a + (e - s); }
        place(a, z);
      };
      b.onpointerup = b.onpointercancel = attempt(async y => {
        b.onpointermove = b.onpointerup = b.onpointercancel = null; dragging = false;
        if (y.type === 'pointercancel') return update();
        if (!moved) return void editTask(get(t.id) || t);
        const now = get(t.id); if (now && (a !== s || z !== e)) await save({ ...now, time: t.time ? hhmm(a) : null, end: hhmm(z) }); else update();
      });
    };
    return b;
  }
  function update() {
    if (dragging) return;
    m.update();
    if (shown !== nav.date) m.show(nav.date);
    const list = sortTasks(all('task').filter(t => t.due === nav.date));
    label.textContent = nice(nav.date);
    const loose = list.filter(t => !t.time && !t.end);
    allDay.replaceChildren(...loose.slice(0, 4).map(t => el('button', { type: 'button', className: 'chip' + (t.done ? ' done' : ''), textContent: t.title, onclick: () => editTask(get(t.id) || t) })), loose.length > 4 ? el('span', { className: 'chip more', textContent: `${loose.length - 4} more` }) : '');
    const kids = Array.from({ length: 24 }, (_, h) => { const n = el('div', { className: 'hour' }, el('span', { textContent: hhmm(h * 60) })); n.style.top = h * PX + 'px'; n.style.height = PX + 'px'; return n; });
    const evs = onDay(nav.date), whole = evs.filter(e => !e[2] || e[1] !== e[3]);
    allDay.prepend(...whole.map(e => el('button', { type: 'button', className: 'chip evchip', textContent: e[0], onclick: () => eventDialog(e) })));
    // Calendar events sit behind tasks and can't be dragged; change them in the calendar app.
    kids.push(...evs.filter(e => e[2] && e[1] === nav.date && e[3] === nav.date).map(e => { const s = mins(e[2]), en = Math.max(s + 20, mins(e[4] || e[2])), b = el('button', { type: 'button', className: 'block evblock', ariaLabel: `${e[2]} ${e[0]}`, onclick: () => eventDialog(e) }, el('span', { className: 'bt', textContent: e[0] }), el('small', { textContent: `${e[2]} – ${e[4]}` })); b.style.top = (s / 60) * PX + 'px'; b.style.height = Math.max(22, ((en - s) / 60) * PX - 2) + 'px'; b.style.left = '46px'; b.style.width = 'calc(100% - 49px)'; return b; }));
    kids.push(...columns(list.filter(t => t.time || t.end)).map(block));
    if (nav.date === today()) { const d = new Date(), l = el('div', { className: 'nowline' }); l.style.top = ((d.getHours() * 60 + d.getMinutes()) / 60) * PX + 'px'; kids.push(l); }
    grid.replaceChildren(...kids);
    if (shown !== nav.date) { shown = nav.date; const first = list.find(t => t.time || t.end); scroll.scrollTop = ((first ? mins(first.time || first.end) : nav.date === today() ? new Date().getHours() * 60 : 540) / 60 - 1) * PX; }
  }
  update();
  bus.addEventListener('day', update); bus.addEventListener('reload', update);
  const timer = setInterval(() => { if (nav.date === today()) update(); }, 60000);
  update.leave = () => { clearInterval(timer); bus.removeEventListener('day', update); bus.removeEventListener('reload', update); };
  return update;
}
