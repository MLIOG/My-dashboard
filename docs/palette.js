// Ctrl+K: find anything, or jump anywhere.
import { all, state, lock } from './core.js';
import { el, attempt, nice, parseTask, toast } from './util.js';
import { icon } from './ui.js';
import { go, openNote, openConvo, openList, openDay, openTag, nav } from './nav.js';
import { editTask, addTask, allTags } from './tasks.js';
import { addNote } from './notes.js';
import { withGames } from './listdata.js';
import { today } from './util.js';
import { library } from './games.js';

export function palette() {
  if (!state.key || state.screenLocked || document.querySelector('dialog')) return;
  const input = el('input', { type: 'text', placeholder: 'Search or jump to anything', ariaLabel: 'Search or jump to anything', autocomplete: 'off', role: 'combobox' }), list = el('div', { className: 'results', role: 'listbox' });
  const d = el('dialog', { className: 'palette', ariaLabel: 'Search' }, input, list); let rows = [], i = 0;
  const run = fn => attempt(async () => { d.close(); await fn(); });
  function draw() {
    const s = input.value.trim(), q = s.toLowerCase(), has = t => (t || '').toLowerCase().includes(q), out = [];
    const jump = [['Today', 'today', () => openDay(today())], ['Week', 'week', () => go('week')], ['Plan', 'plan', () => go('plan')], ['Urgency', 'board', () => go('board')], ['Animals', 'paw', () => go('animals')], ['Calendar', 'calendar', () => go('calendar')], ['Notes', 'note', () => { nav.folder = null; go('notes'); }], ['Finance', 'finance', () => go('finance')], ['Collections', 'lists', () => go('lists')], ['Games', 'game', () => go('games')], ['My PC', 'pc', () => go('pc')], ['Connections', 'panel', () => go('connections')], ['Privacy', 'lock', () => go('privacy')], ['Ask', 'ask', () => go('ask')], ['Spotify', 'music', () => go('spotify')], ['Smart home', 'bulb', () => go('smart')], ['Settings', 'gear', () => go('settings')], ['Lock', 'lock', () => lock()]];
    if (s) {
      out.push(['plus', `Add task: ${s}`, '', async () => { const t = await addTask(parseTask(s)); toast('Added to plan' + (t.due ? ', ' + nice(t.due) : '')); }], ['note', `New note: ${s}`, '', async () => openNote((await addNote(s.slice(0, 60))).id)]);
      const found = [...all('note').filter(n => has(n.title + '\n' + n.body)).map(n => ['note', n.title + '.txt', n.folder, () => openNote(n.id)]), ...all('task').filter(t => has(t.title)).map(t => ['plan', t.title, t.done ? 'Done' : t.due ? nice(t.due) : '', () => editTask(t)]), ...all('day').filter(x => has(x.text)).map(x => ['today', x.text.slice(0, 70), nice(x.date), () => openDay(x.date)]), ...all('week').filter(x => has(x.text)).map(x => ['week', x.text.slice(0, 70), 'Week of ' + nice(x.date), () => { nav.date = x.date; go('week'); }]),
        ...all('animal').filter(a => has(a.name + ' ' + a.species)).map(a => ['paw', a.name, a.species, () => { nav.animal = a.id; go('animals'); }]), ...all('entry').filter(e => has(e.title)).map(e => ['lists', e.title, withGames().find(l => l.key === e.list)?.name, () => openList(e.list)]), ...library().filter(g => has(g.name)).slice(0, 8).map(g => ['game', g.name, 'Steam', () => go('games')]), ...all('tx').filter(t => has(t.note + ' ' + t.cat)).map(t => ['finance', t.note || t.cat, nice(t.date), () => { nav.month = t.date.slice(0, 7); go('finance'); }]), ...all('question').filter(x => has(x.text + '\n' + x.answer)).map(x => ['ask', x.text.slice(0, 80), '', () => openConvo(x.convo)]), ...allTags().filter(t => has('#' + t[0])).map(t => ['tag', '#' + t[0], '', () => openTag(t[0])])];
      out.unshift(...jump.filter(j => j[0].toLowerCase().startsWith(q)).map(j => [j[1], j[0], 'Go to', j[2]]), ...found.slice(0, 40));
    } else out.push(...jump.map(j => [j[1], j[0], '', j[2]]));
    i = Math.min(i, out.length - 1);
    rows = out.map(([ic, text, extra, fn], n) => el('button', { type: 'button', className: 'result', role: 'option', ariaSelected: String(n === i), tabIndex: -1, onclick: run(fn) }, icon(ic), el('span', { className: 'grow', textContent: text }), extra && el('small', { textContent: extra })));
    list.replaceChildren(...rows);
  }
  input.oninput = () => { i = 0; draw(); };
  input.onkeydown = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); i = (i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length; rows.forEach((r, n) => r.setAttribute('aria-selected', String(n === i))); rows[i]?.scrollIntoView({ block: 'nearest' }); }
    if (e.key === 'Enter') { e.preventDefault(); rows[i]?.click(); }
  };
  d.onclick = e => { if (e.target === d) d.close(); };
  d.addEventListener('close', () => d.remove()); document.body.append(d); draw(); d.showModal(); input.focus();
}
addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette(); } });
