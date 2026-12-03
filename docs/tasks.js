// Tasks: rows, editing, the plan list and PLAN.txt, and the tag page.
import { all, get, save, remove } from './core.js';
import { el, toast, attempt, at, shift, today, nice, parseTask, nextRepeat, sortTasks, planText, parsePlan, tagsOf, timeText, PRIOS } from './util.js';
import { btn, hint, head, dialog, confirmBox, fill, choose, field, timelineBtn } from './ui.js';
import { nav, openConvo, openNote, openTag, openTimeline } from './nav.js';

export const STAGES = { backlog: 'Backlog', ready: 'Ready', doing: 'In progress' };
export const addTask = t => save({ type: 'task', title: t.title, due: t.due || (t.time || t.end ? today() : null), time: t.time || null, end: t.end || null, repeat: t.repeat || null, prio: t.prio || null, effort: t.effort || null, stage: t.stage || 'backlog', subs: t.subs || [], done: !!t.done });
export async function setDone(t, done) {
  const patch = { done, doneAt: done ? Date.now() : null, nextId: null };
  if (done && t.repeat) {
    const n = await addTask({ ...t, done: false, due: nextRepeat(t), subs: (t.subs || []).map(s => ({ ...s, done: false })) });
    if (t.repeat === 'monthly') await save({ ...get(n.id), day: t.day || at(t.due || today()).getDate() });
    patch.nextId = n.id;
  }
  if (!done && t.nextId && get(t.nextId) && !get(t.nextId).done) await remove(t.nextId);
  await save({ ...get(t.id), ...patch });
}
export async function deleteTask(t) { const old = get(t.id); await remove(t.id); if (old) toast('Task deleted', 'Undo', attempt(() => save(old))); }

export function editTask(t, onAdded) {
  const isNew = !t.id;
  const title = el('textarea', { value: t.title || '', rows: 2, ariaLabel: 'Task', placeholder: 'What needs doing? #tag to group it' });
  const due = el('input', { type: 'date', value: t.due || '' }), time = el('input', { type: 'time', value: t.time || '' }), end = el('input', { type: 'time', value: t.end || '' });
  const repeat = choose('Repeat', [['', 'Does not repeat'], ['daily', 'Every day'], ['weekly', 'Every week'], ['monthly', 'Every month']], t.repeat || '');
  let urgency = t.prio || '';
  const prio = el('div', { className: 'urow', role: 'group', ariaLabel: 'Urgency' }), drawUrgency = () => prio.replaceChildren(...[['', 'None'], ...Object.entries(PRIOS)].map(([k, l]) => { const b = el('button', { type: 'button', className: 'uopt labelled u-' + (k || 'none'), onclick: () => { urgency = k; drawUrgency(); } }, el('span', { textContent: l })); b.setAttribute('aria-pressed', String(k === urgency)); return b; }));
  drawUrgency();
  const stage = choose('Stage', Object.entries(STAGES), t.stage || 'backlog');
  let subs = (t.subs || []).map(s => ({ ...s }));
  const subBox = el('div', { className: 'subs' });
  function drawSubs() {
    const add = el('input', { type: 'text', placeholder: 'Add a step', ariaLabel: 'Add a step', maxLength: 200 });
    add.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); if (add.value.trim()) { subs.push({ t: add.value.trim(), done: false }); drawSubs(); subBox.querySelector('input[type=text]').focus(); } } };
    subBox.replaceChildren(...subs.map((s, i) => el('div', { className: 'check' }, el('input', { type: 'checkbox', checked: s.done, ariaLabel: 'Done: ' + s.t, onchange: e => { s.done = e.target.checked; } }), el('span', { className: 'grow', textContent: s.t }), btn('×', () => { subs.splice(i, 1); drawSubs(); }, 'plain'))), add);
    subBox.pending = () => { if (add.value.trim()) { subs.push({ t: add.value.trim(), done: false }); } };
  }
  drawSubs();
  const linked = t.id ? all('question').filter(q => q.links?.includes(t.id)) : [];
  const body = el('div', { className: 'stack' }, title, field('Urgency', prio), el('div', { className: 'formgrid' }, field('Date', due), field('Repeat', repeat), field('From', time), field('To', end), field('Stage', stage)), el('h3', { textContent: 'Steps' }), subBox,
    linked.length > 0 && el('div', {}, el('h3', { textContent: 'Linked questions' }), linked.map(q => btn(q.text.slice(0, 80), () => { document.querySelector('dialog')?.close(); openConvo(q.convo); }, 'plain left'))));
  const d = dialog(isNew ? 'New task' : 'Edit task', body, close => [!isNew && btn('Delete', async () => { await deleteTask(t); close(); }, 'danger'), btn('Cancel', close), btn(isNew ? 'Add' : 'Save', async () => {
    if (!title.value.trim()) throw new Error('Give the task a name.');
    if (end.value && time.value && end.value <= time.value) throw new Error('The end time must be after the start time.');
    subBox.pending();
    const v = { title: title.value.trim().slice(0, 500), due: due.value || (time.value || end.value ? today() : null), time: time.value || null, end: end.value || null, repeat: repeat.value || null, prio: urgency || null, stage: stage.value, subs };
    if (isNew) { await addTask(v); onAdded?.(); }
    else { if (!get(t.id)) throw new Error('This task was deleted on another device.'); await save({ ...get(t.id), ...v, day: v.due === t.due ? t.day || null : null }); }
    close();
  }, 'primary')].filter(Boolean));
  title.focus(); return d;
}
// Title with clickable-looking tags.
export function titleNodes(s) {
  return s.split(/((?:^|\s)#\p{L}[\p{L}\p{N}_-]*)/u).filter(Boolean).map(p => (/^\s?#\p{L}/u.test(p) ? el('span', { className: 'hash', textContent: p }) : p));
}
export function taskRow(t, opts = {}) {
  const late = !t.done && t.due && t.due < today(), subs = t.subs || [];
  const meta = [!opts.noDate && t.due && nice(t.due), !opts.timeFirst && timeText(t), t.repeat && 'repeats ' + t.repeat, subs.length && `${subs.filter(s => s.done).length}/${subs.length} steps`].filter(Boolean).join(', ');
  return el('div', { className: 'task' + (t.done ? ' done' : '') + (late ? ' late' : '') },
    el('input', { type: 'checkbox', checked: t.done, ariaLabel: 'Done: ' + t.title, onchange: attempt(e => setDone(get(t.id), e.target.checked)) }),
    el('div', { className: 'grow' }, el('button', { type: 'button', className: 'plain left taskname', onclick: () => editTask(get(t.id) || t) },
      el('span', { className: 'tt' }, opts.timeFirst && timeText(t) && el('span', { className: 'time', textContent: timeText(t) + ' ' }), titleNodes(t.title)), meta && el('small', { textContent: meta })),
    opts.subs && subs.length > 0 && el('div', { className: 'sublist' }, subs.map((s, i) => el('label', { className: 'check' + (s.done ? ' off' : '') }, el('input', { type: 'checkbox', checked: s.done, onchange: attempt(e => { const now = get(t.id); if (now) return save({ ...now, subs: now.subs.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)) }); }) }), el('span', { textContent: s.t }))))),
    opts.extra?.(t),
    t.prio && el('span', { className: 'prio ' + t.prio, textContent: PRIOS[t.prio] }));
}
export function taskAdder(defaultDue, placeholder = 'Add a task, like: call the bank friday 14:00', extra = []) {
  const input = el('input', { type: 'text', placeholder, ariaLabel: 'New task', autocomplete: 'off', maxLength: 500 });
  const read = () => {
    const t = parseTask(input.value);
    if (defaultDue && (!t.due || ((t.time || t.end) && t.due === today() && !/\b(today|tonight)\b/i.test(input.value) && !input.value.includes(today())))) t.due = defaultDue();
    return t;
  };
  const f = el('form', { className: 'adder', onsubmit: attempt(async e => { e.preventDefault(); if (!input.value.trim()) return; editTask(read(), () => { input.value = ''; input.dispatchEvent(new Event('input')); }); }) }, input, el('button', { className: 'primary', textContent: 'Add' }), extra);
  f.input = input; return f;
}
export function groups() {
  const t0 = today(), t7 = shift(t0, 7), o = all('task').filter(t => !t.done);
  return [['Overdue', o.filter(t => t.due && t.due < t0)], ['Today', o.filter(t => t.due === t0)], ['Next 7 days', o.filter(t => t.due > t0 && t.due <= t7)], ['Later', o.filter(t => t.due > t7)], ['No date', o.filter(t => !t.due)]]
    .map(([n, l]) => [n, sortTasks(l)]).filter(g => g[1].length);
}
export const group = (name, rows, cls = '') => el('div', { className: 'group ' + cls }, el('h3', {}, el('span', { textContent: name }), el('span', { textContent: rows.length })), rows);

export function plan(root) {
  let asText = false, doneOpen = false, list = null;
  const body = el('div'), toggle = btn('Edit as PLAN.txt', () => { asText = !asText; draw(); });
  function draw() {
    toggle.textContent = asText ? 'Back to list' : 'Edit as PLAN.txt';
    if (!asText) { list = el('div'); body.replaceChildren(taskAdder(), list); update(); return; }
    const snapshot = planText(all('task')), ta = el('textarea', { className: 'plantext', value: snapshot, ariaLabel: 'PLAN.txt', spellcheck: false });
    list = null;
    body.replaceChildren(hint('One task per line. [x] means done, @2026-12-24 14:00-15:00 sets when, !must sets priority, *weekly repeats. Deleting a line deletes the task.'), ta, el('div', { className: 'row end' }, btn('Save PLAN.txt', async () => {
      if (planText(all('task')) !== snapshot) throw new Error('The plan changed on another device. Copy your edits, go back to the list, and open PLAN.txt again.');
      const left = [...all('task')], same = (t, r) => t.title === r.title && ['due', 'time', 'end', 'prio', 'repeat'].every(k => (t[k] || null) === (r[k] || null));
      const rows = parsePlan(ta.value).map(r => { let i = left.findIndex(t => same(t, r) && t.done === r.done); if (i < 0) i = left.findIndex(t => same(t, r)); return { r, i, t: i < 0 ? null : left.splice(i, 1)[0] }; });
      for (const x of rows) if (!x.t) { const i = left.findIndex(t => t.title === x.r.title); if (i >= 0) x.t = left.splice(i, 1)[0]; }
      const apply = async () => {
        for (const { r, t } of rows) if (!t) await addTask(r); else if (!same(t, r) || t.done !== r.done) await save({ ...t, ...r, doneAt: r.done ? t.doneAt || Date.now() : null });
        for (const t of left) await remove(t.id);
        asText = false; draw(); toast('Plan saved');
      };
      if (left.length) confirmBox('Delete tasks?', `${left.length} task${left.length > 1 ? 's' : ''} no longer in the text will be deleted: ${left.slice(0, 5).map(t => t.title).join(', ')}${left.length > 5 ? '…' : ''}`, 'Delete and save', apply); else await apply();
    }, 'primary')));
  }
  function update() {
    if (!list) return;
    fill(list, () => {
      const done = all('task').filter(t => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)), g = groups();
      const out = g.map(([n, l]) => group(n, l.map(t => taskRow(t)), n === 'Overdue' ? 'late' : ''));
      if (!g.length) out.push(hint(done.length ? 'Everything is done.' : 'Nothing planned yet.'));
      if (done.length) { const d = el('details', { open: doneOpen }, el('summary', { textContent: `Done (${done.length})` }), done.slice(0, 100).map(t => taskRow(t))); d.ontoggle = () => { doneOpen = d.open; }; out.push(d); }
      return out;
    });
  }
  root.append(head('Plan', toggle, timelineBtn(openTimeline)), body); draw();
  return update;
}

export function allTags() {
  const n = {};
  for (const t of all('task')) if (!t.done) for (const g of tagsOf(t.title)) n[g] = (n[g] || 0) + 1;
  for (const x of all('note')) for (const g of tagsOf(x.title + '\n' + x.body)) n[g] = (n[g] || 0) + 1;
  return Object.entries(n).sort((a, b) => a[0].localeCompare(b[0]));
}
export function tagView(root) {
  const tag = nav.tag, out = el('div');
  root.append(head('#' + (tag || '')), taskAdder(null, 'Add a task with this tag'), out);
  const form = root.querySelector('form');
  form.onsubmit = attempt(async e => { e.preventDefault(); if (!form.input.value.trim()) return; const t = parseTask(form.input.value); if (!tagsOf(t.title).includes(tag)) t.title += ' #' + tag; form.input.value = ''; await addTask(t); });
  const update = () => fill(out, () => {
    const ts = sortTasks(all('task').filter(t => tagsOf(t.title).includes(tag))), ns = all('note').filter(n => tagsOf(n.title + '\n' + n.body).includes(tag));
    return [ts.some(t => !t.done) && group('Tasks', ts.filter(t => !t.done).map(t => taskRow(t))), ns.length > 0 && group('Notes', ns.map(n => btn(n.title + '.txt', () => openNote(n.id), 'plain left item'))), ts.some(t => t.done) && group('Done', ts.filter(t => t.done).map(t => taskRow(t))), !ts.length && !ns.length && hint('Nothing has this tag yet.')];
  });
  update(); return update;
}
export { openTag };
