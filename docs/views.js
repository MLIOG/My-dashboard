import * as C from './crypto.js';
import { state, bus, all, get, save, remove, settings, setSetting, pref, uid, me, lock, open, beforeLock, emit } from './core.js';
import { el, toast, attempt, iso, at, shift, today, nice, parseTask, nextRepeat, sortTasks, planText, parsePlan, fileName, zip, download, PLAN, offered, markdown, validDate } from './util.js';
import { ask, stop, retry, live, ai, onPC, pcSeen, setHosting } from './ai.js';
import { newPass, readPass, signOut } from './gates.js';

export const go = view => { location.hash = view; };
// Refill a container, but not while someone is typing inside it.
function fill(node, make) {
  const a = document.activeElement;
  if (node.contains(a) && a.matches('input:not([type=checkbox]),textarea,select')) {
    node.addEventListener('focusout', () => setTimeout(() => node.isConnected && fill(node, make), 0), { once: true }); return;
  }
  node.replaceChildren(...[make()].flat(9).filter(Boolean));
}
const head = (title, ...right) => el('div', { className: 'head' }, el('h1', { textContent: title }), el('div', { className: 'row' }, right));
const btn = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, className, onclick: attempt(onclick) });
const hint = text => el('p', { className: 'hint', textContent: text });
function dialog(title, body, actions) {
  const d = el('dialog', { ariaLabel: title }, el('h2', { textContent: title }), body, el('div', { className: 'row end' }, actions(() => d.close())));
  d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal(); return d;
}
bus.addEventListener('gate', () => { if (!state.key || state.screenLocked) document.querySelectorAll('dialog').forEach(d => d.close()); });
const confirmBox = (title, text, label, action) => dialog(title, el('p', { textContent: text }), close => [btn('Cancel', close), btn(label, async () => { await action(); close(); }, 'danger')]);

/* ---------- tasks ---------- */
export const addTask = t => save({ type: 'task', title: t.title, due: t.due || null, time: t.time || null, repeat: t.repeat || null, done: !!t.done });
async function setDone(t, done) {
  const patch = { done, doneAt: done ? Date.now() : null, nextId: null };
  if (done && t.repeat) {
    const n = await save({ type: 'task', title: t.title, time: t.time, repeat: t.repeat, done: false, due: nextRepeat(t), day: t.repeat === 'monthly' ? t.day || at(t.due || today()).getDate() : null });
    patch.nextId = n.id;
  }
  if (!done && t.nextId && get(t.nextId) && !get(t.nextId).done) await remove(t.nextId);
  await save({ ...get(t.id), ...patch });
}
function editTask(t) {
  const title = el('textarea', { value: t.title, rows: 2, ariaLabel: 'Task' }), due = el('input', { type: 'date', value: t.due || '', ariaLabel: 'Date' }), time = el('input', { type: 'time', value: t.time || '', ariaLabel: 'Time' });
  const repeat = el('select', { ariaLabel: 'Repeat' }, [['', 'Does not repeat'], ['daily', 'Every day'], ['weekly', 'Every week'], ['monthly', 'Every month']].map(([v, l]) => el('option', { value: v, textContent: l })));
  repeat.value = t.repeat || '';
  const qs = all('question').filter(q => q.links?.includes(t.id));
  dialog('Edit task', [title, el('div', { className: 'row' }, due, time, repeat), qs.length ? el('div', {}, el('h3', { textContent: 'Linked questions' }), qs.map(q => btn(q.text.slice(0, 80), () => { document.querySelector('dialog')?.close(); openConvo(q.convo); }, 'plain left'))) : null].filter(Boolean).reduce((b, n) => (b.append(n), b), el('div', { className: 'stack' })),
    close => [btn('Delete', async () => { await deleteTask(t); close(); }, 'danger'), btn('Cancel', close), btn('Save', async () => {
      if (!title.value.trim()) throw new Error('Give the task a name.');
      if (!get(t.id)) throw new Error('This task was deleted on another device.');
      await save({ ...get(t.id), title: title.value.trim().slice(0, 500), due: due.value || (time.value ? today() : null), time: time.value || null, repeat: repeat.value || null, day: due.value === t.due ? t.day : null }); close();
    }, 'primary')]);
}
async function deleteTask(t) { const old = get(t.id); await remove(t.id); if (old) toast('Task deleted', 'Undo', attempt(() => save(old))); }
function taskRow(t) {
  const late = !t.done && t.due && t.due < today();
  return el('div', { className: 'task' + (t.done ? ' done' : '') + (late ? ' late' : '') },
    el('input', { type: 'checkbox', checked: t.done, ariaLabel: 'Done: ' + t.title, onchange: attempt(e => setDone(get(t.id), e.target.checked)) }),
    el('button', { type: 'button', className: 'plain left grow', onclick: () => editTask(get(t.id) || t) }, el('span', { textContent: t.title }),
      (t.due || t.repeat) && el('small', { textContent: [t.due && nice(t.due), t.time, t.repeat && 'repeats ' + t.repeat].filter(Boolean).join(', ') })));
}
function taskAdder(defaultDue) {
  const input = el('input', { type: 'text', placeholder: 'Add a task, for example: call the bank friday 14:00', ariaLabel: 'New task', autocomplete: 'off', maxLength: 500 });
  return el('form', { className: 'adder', onsubmit: attempt(async e => {
    e.preventDefault(); if (!input.value.trim()) return;
    const t = parseTask(input.value); if (!t.due && defaultDue) t.due = defaultDue();
    else if (t.time && defaultDue && t.due === today() && !/today|tonight/i.test(input.value)) t.due = defaultDue();
    input.value = ''; await addTask(t);
  }) }, input, el('button', { className: 'primary', textContent: 'Add' }));
}
function groups() {
  const t0 = today(), t7 = shift(t0, 7), o = all('task').filter(t => !t.done);
  return [['Overdue', o.filter(t => t.due && t.due < t0)], ['Today', o.filter(t => t.due === t0)], ['Next 7 days', o.filter(t => t.due > t0 && t.due <= t7)], ['Later', o.filter(t => t.due > t7)], ['No date', o.filter(t => !t.due)]]
    .map(([n, l]) => [n, sortTasks(l)]).filter(g => g[1].length);
}
function plan(root) {
  let asText = false, doneOpen = false; const body = el('div'), toggle = btn('Edit as PLAN.txt', () => { asText = !asText; draw(); });
  function draw() {
    toggle.textContent = asText ? 'Back to list' : 'Edit as PLAN.txt';
    if (!asText) { const list = el('div'); body.replaceChildren(taskAdder(), list); body.list = list; update(); return; }
    const snapshot = planText(all('task')), ta = el('textarea', { className: 'plantext', value: snapshot, ariaLabel: 'PLAN.txt', spellcheck: false });
    body.list = null;
    body.replaceChildren(hint('One task per line. [x] means done, @2026-12-24 14:00 sets when, *weekly repeats. Deleting a line deletes the task.'), ta, el('div', { className: 'row end' }, btn('Save PLAN.txt', async () => {
      if (planText(all('task')) !== snapshot) throw new Error('The plan changed on another device. Copy your edits, go back to the list, and open PLAN.txt again.');
      const left = [...all('task')];
      const rows = parsePlan(ta.value).map(r => { let i = left.findIndex(t => t.title === r.title && t.due === r.due && (t.time || null) === r.time && (t.repeat || null) === r.repeat); if (i < 0) i = left.findIndex(t => t.title === r.title); return { r, t: i < 0 ? null : left.splice(i, 1)[0] }; });
      const apply = async () => {
        for (const { r, t } of rows) if (!t) await addTask(r); else if (t.title !== r.title || t.due !== r.due || (t.time || null) !== r.time || (t.repeat || null) !== r.repeat || t.done !== r.done) await save({ ...t, ...r, doneAt: r.done ? t.doneAt || Date.now() : null });
        for (const t of left) await remove(t.id);
        asText = false; draw(); toast('Plan saved');
      };
      if (left.length) confirmBox('Delete tasks?', `${left.length} task${left.length > 1 ? 's' : ''} no longer in the text will be deleted: ${left.slice(0, 5).map(t => t.title).join(', ')}${left.length > 5 ? '…' : ''}`, 'Delete and save', apply); else await apply();
    }, 'primary')));
  }
  function update() {
    if (!body.list) return;
    fill(body.list, () => {
      const done = all('task').filter(t => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)), g = groups();
      const out = g.map(([n, l]) => el('div', { className: 'group' + (n === 'Overdue' ? ' late' : '') }, el('h3', {}, el('span', { textContent: n }), el('span', { textContent: l.length })), l.map(taskRow)));
      if (!g.length) out.push(hint(done.length ? 'Everything is done.' : 'Nothing planned yet.'));
      if (done.length) { const d = el('details', { open: doneOpen }, el('summary', { textContent: `Done (${done.length})` }), done.slice(0, 100).map(taskRow)); d.ontoggle = () => { doneOpen = d.open; }; out.push(d); }
      return out;
    });
  }
  root.append(head('Plan', toggle), body); draw();
  return update;
}

/* ---------- notes ---------- */
let openId = null;
const titleTaken = (title, id) => all('note').some(n => n.id !== id && fileName(n.title).toLowerCase() === fileName(title).toLowerCase());
export function freeTitle(title, id) { title = fileName(title); if (!titleTaken(title, id)) return title; let i = 2; while (titleTaken(`${title} (${i})`, id)) i++; return `${title} (${i})`; }
export const addNote = (title, body = '', more = {}) => save({ type: 'note', title: freeTitle(title), body, pinned: false, ...more });
export function openNote(id) { openId = id; if (location.hash === '#notes') emit('opennote'); else go('notes'); }
let flushNote = async () => {};
beforeLock.push(() => flushNote());
addEventListener('pagehide', () => { flushNote(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) flushNote(); });

function notes(root) {
  const search = el('input', { type: 'search', placeholder: 'Search notes', ariaLabel: 'Search notes' }), list = el('div', { className: 'notelist' });
  const title = el('input', { type: 'text', className: 'notetitle', ariaLabel: 'Note title', maxLength: 100, placeholder: 'Title' }), text = el('textarea', { className: 'notebody', ariaLabel: 'Note text', placeholder: 'Start writing' });
  const status = el('span', { role: 'status' }), pin = btn('Pin', async () => { await flush(); const n = get(cur); if (n) { base = (await save({ ...n, pinned: !n.pinned })).updated; } }), linked = el('div', { className: 'linked' });
  const pane = el('div', { className: 'editor' },
    el('div', { className: 'titlebar' }, btn('Back', async () => { await flush(); show(null); }, 'plain back'), title, el('span', { className: 'soft', textContent: '.txt' })), text, linked,
    el('div', { className: 'foot' }, status, el('div', { className: 'row' }, pin, btn('Ask about this', async () => { await flush(); askAbout = cur; go('ask'); }, 'plain'), btn('Delete', async () => {
      await flush(); const n = get(cur); if (!n) return; show(null); await remove(n.id); toast('Note deleted', 'Undo', attempt(async () => { await save(n); openNote(n.id); }));
    }, 'plain'))));
  const box = el('div', { className: 'notes' }, el('div', { className: 'side' }, el('div', { className: 'pad' }, search), list), pane);
  let cur = null, base = 0, dirty = false, timer;
  function load(n) { title.value = n.title; text.value = n.body; base = n.updated; dirty = false; }
  function show(id) {
    cur = id && get(id) ? id : null; openId = cur; clearTimeout(timer); dirty = false;
    box.classList.toggle('reading', !!cur); pane.classList.toggle('empty', !cur);
    if (cur) load(get(cur)); else { title.value = text.value = ''; }
    update();
  }
  async function flush() {
    clearTimeout(timer); if (!dirty || !cur) return;
    dirty = false; const t = title.value.trim() || 'Untitled', n = get(cur);
    const p = save({ ...(n || { id: cur, type: 'note', pinned: false }), title: freeTitle(t, cur), body: text.value });
    base = get(cur).updated;
    try { await p; } catch (e) { dirty = true; throw e; } finally { update(); }
  }
  flushNote = () => flush().catch(e => toast(e.message));
  const typed = () => { if (!cur) return; dirty = true; status.textContent = 'Saving…'; clearTimeout(timer); timer = setTimeout(flushNote, 700); };
  title.oninput = text.oninput = typed;
  title.onblur = attempt(async () => { await flush(); const n = get(cur); if (n) title.value = n.title; });
  title.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); text.focus(); } };
  search.oninput = update;
  function update() {
    const n = cur && get(cur);
    if (cur && !n && !dirty) { toast('This note was deleted on another device.'); return show(null); }
    if (n && n.updated !== base && n.dev !== me) {
      if (dirty && n.body !== text.value) { addNote(`${n.title} (other device)`, n.body).catch(() => {}); toast('This note also changed on another device. That version was saved as a copy.'); base = n.updated; } else load(n);
    }
    const q = search.value.toLowerCase();
    const hits = all('note').filter(x => (x.title + '\n' + x.body).toLowerCase().includes(q)).sort((a, b) => b.pinned - a.pinned || b.updated - a.updated);
    list.replaceChildren(...hits.map(x => {
      const b = el('button', { type: 'button', className: 'item', onclick: attempt(async () => { await flush(); show(x.id); }) }, el('b', { textContent: (x.pinned ? 'Pinned: ' : '') + x.title + '.txt' }), el('small', { textContent: nice(iso(new Date(x.updated))) + '  ' + x.body.trim().slice(0, 60).replace(/\n/g, ' ') }));
      if (x.id === cur) b.setAttribute('aria-current', 'true'); return b;
    }));
    if (!hits.length) list.append(el('div', { className: 'pad' }, hint(q ? 'No notes match.' : 'No notes yet.')));
    if (n) {
      pin.textContent = n.pinned ? 'Unpin' : 'Pin';
      status.textContent = state.saveError ? 'Not saved. ' + state.saveError : dirty ? 'Saving…' : state.pending ? (navigator.onLine ? 'Syncing…' : 'Saved here, syncs when online') : 'Saved';
      const qs = all('question').filter(x => x.links?.includes(cur));
      linked.replaceChildren(...(qs.length ? [el('b', { textContent: 'Linked questions' }), ...qs.map(x => btn(x.text.slice(0, 80), () => openConvo(x.convo), 'plain left'))] : []));
    }
  }
  root.append(head('Notes', btn('New note', async () => { await flush(); search.value = ''; const n = await addNote('New note'); show(n.id); title.focus(); title.select(); }, 'primary')), box);
  const opened = attempt(async () => { await flush(); show(openId); });
  bus.addEventListener('opennote', opened); bus.addEventListener('sync', update);
  show(openId || (innerWidth > 800 ? all('note').sort((a, b) => b.pinned - a.pinned || b.updated - a.updated)[0]?.id : null));
  update.leave = () => { flushNote(); bus.removeEventListener('opennote', opened); bus.removeEventListener('sync', update); flushNote = async () => {}; };
  return update;
}

/* ---------- calendar ---------- */
function month(getPicked, onPick, small) {
  let cursor = at(getPicked()); cursor.setDate(1);
  const label = el('h2'), grid = el('div', { className: 'cal' + (small ? ' small' : '') });
  const move = n => { cursor.setMonth(cursor.getMonth() + n); update(); };
  const prev = btn('‹', () => move(-1), 'plain'), next = btn('›', () => move(1), 'plain'); prev.setAttribute('aria-label', 'Previous month'); next.setAttribute('aria-label', 'Next month');
  function update() {
    label.textContent = cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const ws = settings().weekStart, start = new Date(cursor); start.setDate(1 - ((cursor.getDay() - ws + 7) % 7));
    const tasks = {}; for (const t of all('task')) if (t.due) (tasks[t.due] ??= []).push(t);
    const cells = [];
    for (let i = 0; i < 7; i++) cells.push(el('div', { className: 'dow', textContent: new Date(2023, 0, 1 + ((ws + i) % 7)).toLocaleDateString(undefined, { weekday: small ? 'narrow' : 'short' }) }));
    for (let i = 0; i < 42; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i); const s = iso(d), list = sortTasks((tasks[s] || []).filter(t => !t.done));
      if (i === 35 && d.getMonth() !== cursor.getMonth()) break;
      const b = el('button', { type: 'button', className: 'day' + (d.getMonth() !== cursor.getMonth() ? ' out' : '') + (s === today() ? ' now' : ''), onclick: () => { onPick(s); update(); }, ariaLabel: `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}, ${list.length} task${list.length === 1 ? '' : 's'}`, ariaPressed: String(s === getPicked()) },
        el('span', { className: 'num', textContent: d.getDate() }), list.length > 0 && el('span', { className: 'dot' }), !small && list.slice(0, 2).map(t => el('span', { className: 'chip', textContent: (t.time ? t.time + ' ' : '') + t.title })), !small && list.length > 2 && el('span', { className: 'chip more', textContent: `+${list.length - 2}` }));
      cells.push(b);
    }
    grid.replaceChildren(...cells);
  }
  update();
  return { node: el('div', {}, el('div', { className: 'calhead' }, prev, label, next), grid), update, today() { cursor = at(today()); cursor.setDate(1); update(); } };
}
let picked = null;
function calendar(root) {
  picked ||= today();
  const list = el('div'), title = el('h2');
  const m = month(() => picked, s => { picked = s; update(); });
  function update() {
    m.update(); title.textContent = nice(picked);
    fill(list, () => { const l = sortTasks(all('task').filter(t => t.due === picked)); return l.length ? l.map(taskRow) : hint('Nothing on this day.'); });
  }
  root.append(head('Calendar', btn('Today', () => { picked = today(); m.today(); update(); })), m.node, el('div', { className: 'dayview' }, title, taskAdder(() => picked), list)); update();
  return update;
}

/* ---------- ask ---------- */
let convo = null, askAbout = null;
export function openConvo(id) { convo = id; if (location.hash === '#ask') emit('openconvo'); else go('ask'); }
function linkDialog(q) {
  const search = el('input', { type: 'search', placeholder: 'Search notes and tasks', ariaLabel: 'Search' }), list = el('div', { className: 'picklist' });
  const draw = () => {
    const s = search.value.toLowerCase(), cur = get(q.id)?.links || [];
    const things = [...all('note').map(n => [n.id, n.title + '.txt']), ...all('task').filter(t => !t.done || cur.includes(t.id)).map(t => [t.id, 'Task: ' + t.title])].filter(x => x[1].toLowerCase().includes(s)).sort((a, b) => cur.includes(b[0]) - cur.includes(a[0]));
    list.replaceChildren(...things.slice(0, 100).map(([id, name]) => el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: cur.includes(id), onchange: attempt(async e => { const now = get(q.id); if (now) await save({ ...now, links: e.target.checked ? [...now.links, id] : now.links.filter(x => x !== id) }); }) }), el('span', { textContent: name }))));
    if (!things.length) list.append(hint('Nothing to link yet.'));
  };
  search.oninput = draw; draw();
  dialog('Link to', el('div', { className: 'stack' }, search, list), close => [btn('Done', close, 'primary')]);
}
function answer(q) {
  const box = el('div', { className: 'msg' }, el('p', { className: 'q', textContent: q.text }));
  const body = el('div', { className: 'a' }), text = live.has(q.id) ? live.get(q.id) : q.answer, clean = (text || '').replace(PLAN, '').trim();
  if (clean) markdown(body, clean);
  const acts = el('div', { className: 'acts' });
  if (live.has(q.id) || q.status === 'answering') { if (!clean) body.append(hint('Thinking. The first answer can take a few minutes while the AI loads.')); acts.append(btn('Stop', () => stop(q.id), 'plain')); }
  else if (q.status === 'pending') {
    body.append(hint(onPC ? (ai.ready ? 'Waiting for its turn.' : ai.error || 'Waiting for the AI.') : pcSeen() ? 'Sent to your PC.' : 'Waiting. Open and unlock the dashboard on your PC to get the answer.'));
    acts.append(btn('Cancel', () => stop(q.id), 'plain'));
  } else {
    if (q.status === 'error') body.append(el('p', { className: 'error', textContent: q.error || 'Something went wrong.' }));
    if (q.status === 'stopped') body.append(hint('Stopped.'));
    const tasks = offered(text);
    if (tasks.length) body.append(el('div', { className: 'offer' }, el('ul', {}, tasks.map(t => el('li', {}, t.title, ' ', el('small', { textContent: t.due ? nice(t.due) : '' })))),
      el('button', { type: 'button', className: 'primary', disabled: !!q.added, textContent: q.added ? 'Added to plan' : `Add ${tasks.length} task${tasks.length > 1 ? 's' : ''} to plan`, onclick: attempt(async e => {
        e.target.disabled = true; const ids = []; for (const t of tasks) ids.push((await addTask(t)).id);
        const now = get(q.id); await save({ ...now, added: true, links: [...now.links, ...ids] });
      }) })));
    if (clean) acts.append(btn('Save as note', async () => { const n = await addNote(q.text.split('\n')[0].slice(0, 60), clean); const now = get(q.id); await save({ ...now, links: [...now.links, n.id] }); toast('Saved as ' + n.title + '.txt', 'Open', () => openNote(n.id)); }, 'plain'));
    acts.append(btn('Make task', async () => { const t = await addTask({ title: q.text.slice(0, 200) }); const now = get(q.id); await save({ ...now, links: [...now.links, t.id] }); toast('Added to plan', 'Edit', () => editTask(t)); }, 'plain'), btn('Link', () => linkDialog(q), 'plain'));
    if (q.status !== 'done') acts.append(btn('Try again', () => retry(q.id), 'plain'));
    acts.append(btn('Delete', async () => { const old = get(q.id); await remove(q.id); toast('Question deleted', 'Undo', attempt(() => save(old))); }, 'plain'));
  }
  const links = (q.links || []).map(get).filter(Boolean);
  if (links.length) body.append(el('div', { className: 'links left' }, el('small', { textContent: 'Linked:' }), links.map(x => x.type === 'note' ? btn(x.title + '.txt', () => openNote(x.id), 'plain') : btn(x.title, () => editTask(x), 'plain'))));
  box.append(body, acts); return box;
}
function askView(root) {
  const chat = el('div', { className: 'chat' }), input = el('textarea', { rows: 3, placeholder: 'Ask anything, or ask for a plan', ariaLabel: 'Your question' }), about = el('div'), share = el('input', { type: 'checkbox', checked: pref.get('share', true), onchange: () => pref.set('share', share.checked) }), status = el('p', { className: 'hint' });
  const older = el('select', { ariaLabel: 'Conversation', onchange: () => { convo = older.value || uid(); update(); } });
  const latest = () => all('question').sort((a, b) => b.created - a.created)[0]?.convo;
  convo ||= latest() || uid();
  if (askAbout) convo = uid();
  const send = attempt(async text => { const links = askAbout ? [askAbout] : []; await ask({ text, convo, links, share: share.checked || !!askAbout }); askAbout = null; input.value = ''; update(); chat.scrollTop = chat.scrollHeight; });
  function update() {
    const n = askAbout && get(askAbout);
    about.replaceChildren(...(n ? [el('p', { className: 'hint' }, `About ${n.title}.txt `, btn('Remove', () => { askAbout = null; update(); }, 'plain'))] : []));
    status.textContent = onPC ? (ai.ready ? `Answered on this PC by ${ai.model}` : ai.error || 'Checking the AI…') : pcSeen() ? 'Your PC is connected' : 'Your PC isn’t connected. Questions wait until it is.';
    const firsts = {}; for (const q of all('question').sort((a, b) => a.created - b.created)) firsts[q.convo] ??= q;
    const opts = Object.values(firsts).reverse().map(q => el('option', { value: q.convo, textContent: q.text.slice(0, 50) }));
    if (!firsts[convo]) opts.unshift(el('option', { value: '', textContent: 'New conversation' }));
    if (document.activeElement !== older) { older.replaceChildren(...opts); older.value = firsts[convo] ? convo : ''; }
    const near = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 120;
    const list = all('question').filter(q => q.convo === convo).sort((a, b) => a.created - b.created);
    fill(chat, () => list.length ? list.map(answer) : [hint('Ask general questions, or questions about what you’ve written.'), el('div', { className: 'stack starts' }, ['Plan my week', 'What did I write about recently?', 'What should I do first today?'].map(q => btn(q, () => send(q))))]);
    if (near) chat.scrollTop = chat.scrollHeight;
  }
  input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && innerWidth > 800) { e.preventDefault(); if (input.value.trim()) send(input.value.trim()); } };
  root.append(head('Ask', older, btn('New', () => { convo = uid(); update(); input.focus(); })), chat, about,
    el('form', { className: 'askform', onsubmit: e => { e.preventDefault(); if (input.value.trim()) send(input.value.trim()); } }, input, el('div', { className: 'row between' }, el('label', { className: 'check' }, share, el('span', { textContent: 'Let it read my notes and plan' })), el('button', { className: 'primary', textContent: 'Ask' })), status));
  update(); chat.scrollTop = chat.scrollHeight;
  bus.addEventListener('sync', update); bus.addEventListener('openconvo', update);
  update.leave = () => { bus.removeEventListener('sync', update); bus.removeEventListener('openconvo', update); };
  return update;
}

/* ---------- home ---------- */
function home(root) {
  const input = el('input', { type: 'text', placeholder: 'Write something', ariaLabel: 'Quick capture', autocomplete: 'off', maxLength: 5000 });
  const take = () => { const v = input.value.trim(); if (!v) { input.focus(); throw new Error('Write something first.'); } input.value = ''; return v; };
  const asTask = async () => { const t = await addTask(parseTask(take().slice(0, 500))); toast('Added to plan' + (t.due ? ', ' + nice(t.due) : '')); };
  const now = el('div'), noteList = el('div'), qList = el('div'), sum = el('p', { className: 'soft' });
  const m = month(() => picked || today(), s => { picked = s; go('calendar'); }, true);
  const widget = (title, view, body) => el('section', { className: 'widget' }, el('div', { className: 'row between' }, el('h2', { textContent: title }), btn('Open', () => go(view), 'plain')), body);
  root.append(el('div', { className: 'head' }, el('h1', { textContent: new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) }), sum),
    el('form', { className: 'adder capture', onsubmit: attempt(async e => { e.preventDefault(); await asTask(); }) }, input, el('button', { className: 'primary', textContent: 'Task' }),
      btn('Note', async () => { const v = take(), first = v.split('\n')[0].slice(0, 60); const n = await addNote(first, v === first ? '' : v); toast('Saved as ' + n.title + '.txt', 'Open', () => openNote(n.id)); }),
      btn('Ask AI', async () => { convo = uid(); await ask({ text: take(), convo, share: pref.get('share', true) }); go('ask'); })),
    el('div', { className: 'widgets' }, widget('Today', 'plan', now), widget('Calendar', 'calendar', m.node), widget('Recent notes', 'notes', noteList), widget('Recent questions', 'ask', qList)));
  function update() {
    const t0 = today(), due = sortTasks(all('task').filter(t => !t.done && t.due && t.due <= t0)), late = due.filter(t => t.due < t0).length;
    sum.textContent = due.length ? [late && `${late} overdue`, due.length - late && `${due.length - late} due today`].filter(Boolean).join(', ') : 'Nothing due today';
    fill(now, () => { const next = sortTasks(all('task').filter(t => !t.done && t.due > t0)).slice(0, 3); return [due.length ? due.map(taskRow) : hint('Nothing due today.'), next.length && [el('h3', { textContent: 'Coming up' }), next.map(taskRow)]]; });
    fill(noteList, () => { const l = all('note').sort((a, b) => b.pinned - a.pinned || b.updated - a.updated).slice(0, 5); return l.length ? l.map(n => btn(n.title + '.txt', () => openNote(n.id), 'plain left item')) : hint('Notes you write show up here.'); });
    fill(qList, () => { const l = all('question').sort((a, b) => b.created - a.created).slice(0, 5); return l.length ? l.map(q => el('button', { type: 'button', className: 'plain left item', onclick: () => openConvo(q.convo) }, el('span', { textContent: q.text.slice(0, 80) }), el('small', { textContent: { done: 'Answered', pending: 'Waiting', answering: 'Being answered', error: 'Failed', stopped: 'Stopped' }[q.status] }))) : hint('Questions you ask show up here.'); });
    m.update();
  }
  update(); return update;
}

/* ---------- search ---------- */
export let query = '';
export function setQuery(q) { query = q; }
function search(root) {
  const out = el('div'); root.append(head('Search'), out);
  return (function update() {
    const s = query.trim().toLowerCase(), has = t => t.toLowerCase().includes(s);
    if (!s) { out.replaceChildren(hint('Type above to search notes, tasks and questions.')); return update; }
    const n = all('note').filter(x => has(x.title + '\n' + x.body)), t = all('task').filter(x => has(x.title)), q = all('question').filter(x => has(x.text + '\n' + x.answer));
    const part = (name, list, row) => list.length ? el('div', { className: 'group' }, el('h3', {}, el('span', { textContent: name }), el('span', { textContent: list.length })), list.slice(0, 50).map(row)) : null;
    out.replaceChildren(...[part('Notes', n, x => btn(x.title + '.txt', () => openNote(x.id), 'plain left item')), part('Tasks', t, taskRow), part('Questions', q, x => btn(x.text.slice(0, 100), () => openConvo(x.convo), 'plain left item'))].filter(Boolean));
    if (!out.children.length) out.append(hint('Nothing found.'));
    return update;
  })();
}

/* ---------- settings ---------- */
const stamp = () => today();
function exportFiles() {
  const used = new Set(), uniq = n => { let x = n, i = 2; while (used.has(x.toLowerCase())) x = n.replace(/\.txt$/, ` (${i++}).txt`); used.add(x.toLowerCase()); return x; };
  download(`dashboard-${stamp()}.zip`, zip([['PLAN.txt', planText(all('task')) + '\n'], ...all('note').map(n => [uniq(`notes/${fileName(n.title)}.txt`), n.body]),
    ...all('question').filter(q => q.answer).map(q => [uniq(`questions/${fileName(q.text.split('\n')[0].slice(0, 60))}.txt`), `${q.text}\n\n${q.answer}\n`])]));
}
async function backup() {
  const items = [];
  for (const { id, ...body } of state.items.values()) items.push({ id, ...await C.encryptItem(state.key, 'backup', id, body) });
  download(`dashboard-backup-${stamp()}.json`, new Blob([JSON.stringify({ dashboardBackup: 1, vault: state.vault, items })], { type: 'application/json' }));
}
async function restore(data, secret) {
  const key = await C.openVault(data.vault, secret); const list = [];
  for (const { id, ...b } of data.items) list.push({ ...await C.decryptItem(key, 'backup', id, b), id });
  let n = 0;
  for (const x of list) { const have = get(x.id); if (['presence'].includes(x.type) || have && have.updated >= x.updated) continue; if (x.type === 'note') x.title = freeTitle(x.title, x.id); if (x.status === 'answering' || x.status === 'pending') x.status = 'stopped'; await save(x, true); n++; }
  toast(`Restored ${n} item${n === 1 ? '' : 's'}`);
}
async function importFiles(files) {
  let n = 0;
  for (const f of files) {
    if (f.size > 500000) { toast(`${f.name} is too big to import.`); continue; }
    const text = await f.text();
    if (/\.json$/i.test(f.name)) {
      let data; try { data = JSON.parse(text); } catch { throw new Error(`${f.name} is not a dashboard backup.`); }
      return askRestore(data);
    }
    if (f.name.toLowerCase() === 'plan.txt') { for (const t of parsePlan(text)) { if (!all('task').some(x => x.title === t.title && x.due === t.due)) { await addTask(t); n++; } } } else { await addNote(f.name.replace(/\.[^.]+$/, ''), text); n++; }
  }
  if (n) toast(`Imported ${n} item${n === 1 ? '' : 's'}`);
}
function askRestore(data) {
  if (data.dashboardBackup !== 1) throw new Error('That is not a dashboard backup.');
  const i = el('input', { type: 'password', autocomplete: 'off', ariaLabel: 'Passphrase or recovery code of the backup', placeholder: 'Passphrase or recovery code' });
  dialog('Restore backup', el('div', { className: 'stack' }, hint('Enter the passphrase this backup was made with. Newer versions already here are kept.'), i), close => [btn('Cancel', close), btn('Restore', async () => {
    let secret = { passphrase: i.value };
    try { await C.openRaw(data.vault, secret); } catch { secret = { recovery: i.value }; try { await C.openRaw(data.vault, secret); } catch { throw new Error('That passphrase or recovery code doesn’t open this backup.'); } }
    await restore(data, secret); close();
  }, 'primary')]);
}
function settingsView(root) {
  const pick = (label, options, value, onchange) => { const s = el('select', { onchange: attempt(() => onchange(s.value)) }, options.map(([v, l]) => el('option', { value: v, textContent: l }))); s.value = String(value); return el('label', { className: 'setting' }, el('span', { textContent: label }), s); };
  const passBox = (title, extra, done) => { const cur = el('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Current passphrase', ariaLabel: 'Current passphrase' }); dialog(title, el('div', { className: 'stack' }, cur, extra), close => [btn('Cancel', close), btn(title, async () => { await done(await C.openRaw(state.vault, { passphrase: cur.value })); close(); }, 'primary')]); };
  const file = el('input', { type: 'file', multiple: true, accept: '.txt,.md,.json', hidden: true, onchange: attempt(async () => { const f = [...file.files]; file.value = ''; await importFiles(f); }) });
  const fb = state.store.mode === 'firebase', sect = (t, ...k) => el('section', { className: 'sect' }, el('h2', { textContent: t }), k);
  const aiBox = el('div');
  const login = () => {
    if (!fb) return hint('This data is kept only in this browser. Follow SETUP.md to sign in and use your phone.');
    const p = state.user.providers || [];
    return [hint(`Signed in as ${state.user.email}`), el('div', { className: 'row' },
      !p.includes('google.com') && btn('Add Google sign-in', async () => { state.user = await state.store.linkGoogle(); toast('Google sign-in added'); rerender(); }),
      !p.includes('password') && btn('Add a password', () => { const a = el('input', { type: 'password', autocomplete: 'new-password', placeholder: 'New password, 12 characters or more', ariaLabel: 'New password' }); dialog('Add a password', a, close => [btn('Cancel', close), btn('Add', async () => { if (a.value.length < 12) throw new Error('Use at least 12 characters.'); state.user = await state.store.addPassword(a.value); toast('Password added'); close(); rerender(); }, 'primary')]); }),
      btn('Sign out', signOut))];
  };
  const loginBox = el('div', {}, login()); const rerender = () => loginBox.replaceChildren(...[login()].flat());
  root.append(head('Settings'),
    sect('Appearance', pick('Theme', [['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark']], settings().theme, v => setSetting({ theme: v })), pick('Week starts on', [['1', 'Monday'], ['0', 'Sunday'], ['6', 'Saturday']], settings().weekStart, v => setSetting({ weekStart: +v }))),
    sect('Account', loginBox),
    sect('Security', pick('Lock after no activity (this device)', [['5', '5 minutes'], ['15', '15 minutes'], ['60', '1 hour'], ['0', 'Never']], pref.get('autolock', 15), async v => pref.set('autolock', +v)),
      el('div', { className: 'row' }, btn('Lock now', () => lock()), btn('Change passphrase', () => passBox('Change passphrase', el('div', { className: 'stack' }, newPass('cp')), async raw => { const v = await C.withNewPassphrase(state.vault, raw, readPass('cp')); await state.store.updateVault(v); state.vault = v; toast('Passphrase changed'); })),
        btn('New recovery code', () => passBox('New recovery code', hint('The old code stops working.'), async raw => { const r = await C.withNewRecovery(state.vault, raw); await state.store.updateVault(r.vault); state.vault = r.vault; dialog('Your new recovery code', el('div', { className: 'stack' }, el('p', { className: 'code', textContent: r.recovery }), hint('Save it now. It won’t be shown again.')), close => [btn('I’ve saved it', close, 'primary')]); })))),
    sect('AI', aiBox),
    sect('Data', el('div', { className: 'row' }, btn('Download as text files', exportFiles), btn('Download encrypted backup', backup), btn('Import or restore', () => file.click()), file), hint('Text files are not encrypted. A backup can only be opened with the passphrase or recovery code it was made with.'), state.damaged ? el('p', { className: 'error', textContent: `${state.damaged} saved item(s) could not be read and were left untouched.` }) : null,
      btn('Delete everything', () => { const i = el('input', { type: 'text', ariaLabel: 'Type DELETE', placeholder: 'Type DELETE' }); dialog('Delete everything', el('div', { className: 'stack' }, el('p', { textContent: 'This permanently deletes every note, task and question on all your devices.' }), i), close => [btn('Cancel', close), btn('Delete everything', async () => { if (i.value !== 'DELETE') throw new Error('Type DELETE in capitals.'); await state.store.clear(); state.items.clear(); close(); toast('Everything was deleted'); go('home'); }, 'danger')]); }, 'danger')));
  const update = () => fill(aiBox, () => onPC
    ? [hint(ai.ready ? `Running ${ai.model} on this PC.` : ai.error || 'Checking the AI…'), el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: pref.get('answerPhone', true), onchange: e => setHosting(e.target.checked) }), el('span', { textContent: 'Answer questions from my phone while this page is open' })), hint('While on, the lock screen hides your data but stays unlocked in memory so it can answer.')]
    : hint(pcSeen() ? 'Your PC is connected and answering questions.' : 'Your PC isn’t connected. Open and unlock the dashboard there to get answers.'));
  update(); bus.addEventListener('sync', update); update.leave = () => bus.removeEventListener('sync', update);
  return update;
}
export const views = { home, plan, notes, calendar, ask: askView, search, settings: settingsView };
