// Priorities: Must, Should, Could, Won't (MoSCoW).
import { all, get, save, settings } from './core.js';
import { el, attempt, today, shift, nice, sortTasks, weekStartOf, parseTask, PRIOS } from './util.js';
import { btn, hint, head, choose, fill } from './ui.js';
import { editTask, addTask, setDone, titleNodes, STAGES } from './tasks.js';

const WHY = { must: 'Things fail without it.', should: 'High value, but there is a workaround.', could: 'Nice to have, once the rest is safe.', wont: 'Not this time.', '': 'Drag these into a column, or open one to set its priority.' };
let scope = 'all', showDone = false;
export function board(root) {
  const cols = el('div', { className: 'board' });
  const done = el('input', { type: 'checkbox', checked: showDone, onchange: () => { showDone = done.checked; update(); } });
  root.append(head('Priorities', choose('Which tasks', [['all', 'All tasks'], ['week', 'This week'], ['today', 'Today and overdue']], scope, v => { scope = v; update(); }), el('label', { className: 'check' }, done, el('span', { textContent: 'Show done' }))), cols);
  function inScope(t) {
    if (t.done && !showDone) return false;
    if (scope === 'all') return true;
    const end = scope === 'today' ? today() : shift(weekStartOf(today(), settings().weekStart), 6);
    return t.due && t.due <= end && (!t.done || t.due >= shift(end, -6));
  }
  function card(t) {
    const c = el('div', { className: 'card2' + (t.done ? ' done' : ''), draggable: true },
      el('div', { className: 'row nowrap top' }, el('input', { type: 'checkbox', checked: t.done, ariaLabel: 'Done: ' + t.title, onchange: attempt(e => setDone(get(t.id), e.target.checked)) }), el('button', { type: 'button', className: 'plain left taskname', onclick: () => editTask(get(t.id) || t) }, el('span', { className: 'tt' }, titleNodes(t.title)))),
      el('div', { className: 'chips' }, el('span', { className: 'stage ' + (t.done ? 'done' : t.stage || 'backlog'), textContent: t.done ? 'Done' : STAGES[t.stage] || STAGES.backlog }), t.effort && el('span', { className: 'stage', textContent: 'Effort ' + t.effort }), t.due && el('span', { className: 'stage' + (!t.done && t.due < today() ? ' late' : ''), textContent: nice(t.due) })));
    c.ondragstart = e => { e.dataTransfer.setData('text/plain', t.id); e.dataTransfer.effectAllowed = 'move'; c.classList.add('drag'); };
    c.ondragend = () => c.classList.remove('drag');
    return c;
  }
  function update() {
    fill(cols, () => {
      const list = sortTasks(all('task').filter(inScope));
      return [...Object.keys(PRIOS), ''].map(p => {
        const mine = list.filter(t => (t.prio || '') === p);
        const input = el('input', { type: 'text', placeholder: 'Add', ariaLabel: `Add to ${PRIOS[p] || 'Unsorted'}`, maxLength: 500, autocomplete: 'off' });
        const col = el('section', { className: 'col ' + (p || 'none') }, el('h2', {}, el('span', { textContent: PRIOS[p] || 'Unsorted' }), el('span', { className: 'count', textContent: mine.length })), el('p', { className: 'hint', textContent: WHY[p] }), mine.map(card),
          el('form', { onsubmit: attempt(async e => { e.preventDefault(); if (!input.value.trim()) return; const t = parseTask(input.value); input.value = ''; await addTask({ ...t, prio: t.prio || p || null }); }) }, input));
        col.ondragover = e => { e.preventDefault(); col.classList.add('over'); };
        col.ondragleave = e => { if (!col.contains(e.relatedTarget)) col.classList.remove('over'); };
        col.ondrop = attempt(async e => { e.preventDefault(); col.classList.remove('over'); const t = get(e.dataTransfer.getData('text/plain')); if (t?.type === 'task' && (t.prio || '') !== p) await save({ ...t, prio: p || null }); });
        return col;
      });
    });
  }
  update(); return update;
}
export { btn, hint };
