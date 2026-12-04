// The menu you build yourself: pages and folders, saved with your account.
import { state, all, settings, setSetting, pref, uid, lock } from './core.js';
import { el, toast, attempt, today } from './util.js';
import { icon, iconBtn, btn, dialog, choose, field } from './ui.js';
import { nav, go, openDay, openFolder, openTag, openList } from './nav.js';
import { allTags } from './tasks.js';
import { folders } from './notes.js';
import { allLists } from './listdata.js';
import { palette } from './palette.js';

const PAGES = { home: ['today', 'Home'], week: ['week', 'Week'], plan: ['plan', 'Plan'], board: ['board', 'Urgency'], animals: ['paw', 'Animals'], animallogs: ['clock', 'Animal logs'], calendar: ['calendar', 'Calendar'], notes: ['note', 'All notes'], finance: ['finance', 'Finance'], lists: ['lists', 'Collections'], ask: ['ask', 'Ask AI'], games: ['game', 'Games'], pc: ['pc', 'My PC'], connections: ['panel', 'Connections'], spotify: ['music', 'Spotify'], smart: ['bulb', 'Smart home'] };
const page = ref => ({ id: uid(), ref }), folder = (name, refs) => ({ id: uid(), folder: name, items: refs.map(page) });
export const defaultMenu = () => [folder('Planner', ['home', 'week', 'plan', 'board', 'calendar']), folder('Notes', ['notes']), folder('Life', ['finance', 'ask']), folder('Collections', ['games', 'list:movies', 'list:series'])];
export const menu = () => settings().menu || [];
export const saveMenu = m => setSetting({ menu: m });
const copy = () => JSON.parse(JSON.stringify(menu()));
const flat = m => m.flatMap(x => (x.folder !== undefined ? x.items : [x]));

// What a menu entry points at. Null when that list no longer exists.
function resolve(ref) {
  if (ref === 'list:games') ref = 'games'; // menus from before games had a page
  const [kind, ...rest] = ref.split(':'), key = rest.join(':');
  if (kind === 'list') { const l = allLists().find(x => x.key === key); return l && { ic: 'lists', label: l.name, on: v => v === 'lists' && nav.list === key, open: () => openList(key), count: all('entry').filter(e => e.list === key).length }; }
  if (kind === 'notes' && key) return { ic: 'folder', label: key, on: v => v === 'notes' && nav.folder === key, open: () => openFolder(key), count: all('note').filter(n => n.folder === key).length };
  if (kind === 'tag') return { ic: 'tag', label: key, on: v => v === 'tag' && nav.tag === key, open: () => openTag(key), count: allTags().find(t => t[0] === key)?.[1] };
  const p = PAGES[ref]; if (!p) return null;
  return { ic: p[0], label: p[1], on: v => v === ref && !(ref === 'notes' && nav.folder), open: () => (ref === 'home' ? openDay(today()) : ref === 'notes' ? openFolder(null) : go(ref)), count: ref === 'home' ? all('task').filter(t => !t.done && t.due && t.due <= today()).length : 0 };
}

/* ----- adding ----- */
export function addDialog(into = '') {
  const body = el('div', { className: 'stack' }); let where = into;
  function draw() {
    const m = menu(), used = new Set(flat(m).map(x => (x.ref === 'list:games' ? 'games' : x.ref))), fs = m.filter(x => x.folder !== undefined);
    const tile = (ref, ic, label) => { const b = btn('', async () => {
      const c = copy();
      if (used.has(ref)) for (const x of [{ items: c }, ...c.filter(y => y.folder !== undefined)]) { const i = x.items.findIndex(y => y.ref === ref || (ref === 'games' && y.ref === 'list:games')); if (i >= 0) x.items.splice(i, 1); } else (c.find(x => x.id === where)?.items || c).push(page(ref));
      const p = saveMenu(c); draw(); body.querySelector(`[data-ref="${CSS.escape(ref)}"]`)?.focus(); await p;
    }, 'addtile'); b.dataset.ref = ref; b.setAttribute('aria-pressed', used.has(ref)); b.append(icon(ic), el('span', { className: 'grow', textContent: label }), el('small', { textContent: used.has(ref) ? 'Added' : '' })); return b; };
    const part = (name, tiles) => tiles.length > 0 && el('div', { className: 'stack tight' }, el('h3', { textContent: name }), el('div', { className: 'addgrid' }, tiles));
    const name = el('input', { type: 'text', placeholder: 'Folder name', ariaLabel: 'Folder name', maxLength: 30, autocomplete: 'off' });
    body.replaceChildren(...[
      el('form', { className: 'adder', onsubmit: attempt(async e => { e.preventDefault(); if (!name.value.trim()) throw new Error('Give the folder a name.'); const f = folder(name.value.trim(), []), c = copy(); c.push(f); where = f.id; const p = saveMenu(c); draw(); await p; }) }, name, el('button', { className: 'primary', textContent: 'Add folder' })),
      fs.length > 0 && field('Put pages in', choose('Put pages in', [['', 'The menu itself'], ...fs.map(f => [f.id, f.folder])], fs.some(f => f.id === where) ? where : '', v => { where = v; })),
      part('Functions', Object.entries(PAGES).map(([r, p]) => tile(r, ...p))), part('Lists', allLists().map(l => tile('list:' + l.key, 'lists', l.name))),
      part('Note folders', folders().map(f => tile('notes:' + f, 'folder', f))), part('Tags', allTags().map(([t]) => tile('tag:' + t, 'tag', t)))].filter(Boolean));
  }
  draw();
  const d = dialog('Add to your menu', body, close => [btn('Done', close, 'primary')]); d.classList.add('wide'); return d;
}

/* ----- right-click and long-press ----- */
let popup = null, mutedUntil = 0;
function closePopup() { popup?.remove(); popup = null; }
export function openPopup(x, y, entries, from) {
  closePopup();
  popup = el('div', { className: 'popup', role: 'menu' }, entries.filter(Boolean).map(([label, fn, cls]) => el('button', { type: 'button', role: 'menuitem', className: cls || '', textContent: label, onclick: attempt(async () => { closePopup(); await fn(); }) })));
  popup.onkeydown = e => {
    const b = [...popup.children], i = b.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length].focus(); }
    if (e.key === 'Escape') { e.stopPropagation(); closePopup(); from?.focus(); }
  };
  document.body.append(popup);
  popup.style.left = Math.max(8, Math.min(x, innerWidth - popup.offsetWidth - 8)) + 'px';
  popup.style.top = Math.max(8, Math.min(y, innerHeight - popup.offsetHeight - 8)) + 'px';
  popup.firstChild.focus({ preventScroll: true });
}
addEventListener('pointerdown', e => { if (popup && !popup.contains(e.target)) closePopup(); }, true);
addEventListener('blur', closePopup); addEventListener('resize', closePopup);
// The click that ends a long press must not also open the page.
addEventListener('click', e => { if (Date.now() < mutedUntil && !popup?.contains(e.target)) { e.preventDefault(); e.stopPropagation(); } }, true);
export function pressable(node, entries) {
  let timer, x0, y0;
  node.addEventListener('contextmenu', e => { e.preventDefault(); clearTimeout(timer); if (popup && Date.now() < mutedUntil) return; const r = node.getBoundingClientRect(); openPopup(e.clientX || r.left + 20, e.clientY || r.bottom, entries(), node); });
  node.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return;
    x0 = e.clientX; y0 = e.clientY; clearTimeout(timer);
    timer = setTimeout(() => { mutedUntil = Date.now() + 900; navigator.vibrate?.(15); openPopup(x0, y0, entries(), node); }, 500);
  });
  node.addEventListener('pointermove', e => { if (Math.hypot(e.clientX - x0, e.clientY - y0) > 10) clearTimeout(timer); });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) node.addEventListener(t, () => { clearTimeout(timer); if (mutedUntil > Date.now()) mutedUntil = Date.now() + 350; });
}
async function change(text, fn) { const before = copy(), c = copy(); fn(c); await saveMenu(c); if (text) toast(text, 'Undo', attempt(() => saveMenu(before))); }
function find(c, id) { for (const list of [c, ...c.filter(x => x.folder !== undefined).map(x => x.items)]) { const i = list.findIndex(x => x.id === id); if (i >= 0) return [list, i]; } return null; }
const step = (id, n) => change('', c => { const f = find(c, id); if (!f) return; const [l, i] = f, j = i + n; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; });
const drop = (id, label) => change(`${label} removed from the menu`, c => { const f = find(c, id); if (f) f[0].splice(f[1], 1); });
function place(id, target) { // move an entry in front of another one, or into a folder
  if (id === target) return;
  return change('', c => {
    const a = find(c, id); if (!a) return; const item = a[0][a[1]], t = find(c, target); if (!t) return;
    const dest = t[0][t[1]], into = dest.folder !== undefined && item.folder === undefined;
    if (item.folder !== undefined && t[0] !== c) return; // folders stay at the top level
    a[0].splice(a[1], 1);
    if (into) dest.items.push(item); else { const [l, i] = find(c, target); l.splice(i, 0, item); }
  });
}
function rename(x) {
  const i = el('input', { type: 'text', value: x.folder, maxLength: 30, ariaLabel: 'Folder name' });
  const ok = async close => { if (!i.value.trim()) throw new Error('Give the folder a name.'); await change('', c => { const f = find(c, x.id); if (f) f[0][f[1]].folder = i.value.trim(); }); close(); };
  const d = dialog('Rename folder', i, close => [btn('Cancel', close), btn('Rename', () => ok(close), 'primary')]);
  i.onkeydown = attempt(async e => { if (e.key === 'Enter') { e.preventDefault(); await ok(() => d.close()); } }); i.select();
}
function moveDialog(x, label) {
  const fs = menu().filter(f => f.folder !== undefined), cur = fs.find(f => f.items.some(i => i.id === x.id))?.id || '', s = choose('Folder', [['', 'The menu itself'], ...fs.map(f => [f.id, f.folder])], cur);
  dialog(`Move ${label}`, field('To', s), close => [btn('Cancel', close), btn('Move', async () => { await change('', c => { const f = find(c, x.id); if (!f) return; const [item] = f[0].splice(f[1], 1); (c.find(y => y.id === s.value)?.items || c).push(item); }); close(); }, 'primary')]);
}

/* ----- drawing ----- */
function draggable(node, id) {
  node.draggable = true;
  node.ondragstart = e => { e.stopPropagation(); e.dataTransfer.setData('text/x-menu', id); e.dataTransfer.effectAllowed = 'move'; };
  node.ondragover = e => { if (e.dataTransfer.types.includes('text/x-menu')) { e.preventDefault(); e.stopPropagation(); node.classList.add('dropat'); } };
  node.ondragleave = () => node.classList.remove('dropat');
  node.ondrop = attempt(async e => { const from = e.dataTransfer.getData('text/x-menu'); node.classList.remove('dropat'); if (!from) return; e.preventDefault(); e.stopPropagation(); await place(from, id); });
}
export function drawSidebar(side, view, done) {
  if (!state.key || !state.ready || state.screenLocked) { closePopup(); return side.replaceChildren(); }
  const row = (ic, label, active, open, extra) => { const b = el('button', { type: 'button', className: 'nav', onclick: () => { done(); open(); } }, icon(ic), el('span', { className: 'grow', textContent: label }), extra ? el('span', { className: 'count', textContent: extra }) : null); if (active) b.setAttribute('aria-current', 'page'); return b; };
  const entry = x => {
    const r = resolve(x.ref); if (!r) return null;
    const b = row(r.ic, r.label, r.on(view), r.open, r.count);
    pressable(b, () => [['Delete', () => drop(x.id, r.label), 'danger'], menu().some(f => f.folder !== undefined) && ['Move to folder', () => moveDialog(x, r.label)], ['Move up', () => step(x.id, -1)], ['Move down', () => step(x.id, 1)]]);
    draggable(b, x.id); return b;
  };
  const closed = pref.get('closed', []), m = menu(), top = side.scrollTop;
  const kids = m.map(x => {
    if (x.folder === undefined) return entry(x);
    const s = el('summary', {}, el('span', { className: 'grow', textContent: x.folder }), el('button', { type: 'button', className: 'plain iconbtn mini', ariaLabel: `Add to ${x.folder}`, onclick: e => { e.preventDefault(); addDialog(x.id); } }, icon('plus')));
    const d = el('details', { open: !closed.includes(x.id) }, s, x.items.map(entry), !x.items.length && el('p', { className: 'hint empty', textContent: 'Empty' }));
    d.ontoggle = () => { const c = pref.get('closed', []).filter(y => y !== x.id); pref.set('closed', d.open ? c : [...c, x.id]); };
    pressable(s, () => [['Delete', () => drop(x.id, x.folder), 'danger'], ['Rename', () => rename(x)], ['Move up', () => step(x.id, -1)], ['Move down', () => step(x.id, 1)]]);
    draggable(s, x.id); return d;
  }).filter(Boolean);
  side.replaceChildren(el('div', { className: 'sidetop' }, row('search', 'Search', false, palette, 'Ctrl K'), row('gear', 'Settings', view === 'settings', () => go('settings')), row('lock', 'Lock', false, () => lock())),
    el('div', { className: 'menu' + (kids.length ? '' : ' none') }, kids, iconBtn('plus', 'Add to menu', () => addDialog(), 'addmenu')), el('span', { id: 'sync', role: 'status' }));
  side.scrollTop = top;
}
// The phone's bottom bar: up to four pages you choose, then Menu. Until chosen, the first four pages of the menu.
const BAR_MAX = 4;
export const barRefs = () => (Array.isArray(settings().bar) ? settings().bar : flat(menu()).map(x => x.ref)).map(r => (r === 'list:games' ? 'games' : r)).filter((r, i, l) => resolve(r) && l.indexOf(r) === i).slice(0, BAR_MAX);
const saveBar = async (refs, text) => { const before = settings().bar; await setSetting({ bar: refs }); if (text) toast(text, 'Undo', attempt(() => setSetting({ bar: before ?? null }))); };
const allPages = () => [...Object.keys(PAGES), ...allLists().map(l => 'list:' + l.key), ...folders().map(f => 'notes:' + f), ...allTags().map(([t]) => 'tag:' + t)];
export function barDialog() {
  let pick = barRefs();
  const chosen = el('div', { className: 'stack tight' }), rest = el('div', { className: 'addgrid' }), note = el('p', { className: 'hint', role: 'status' });
  function draw() {
    note.textContent = `${pick.length} of ${BAR_MAX} chosen. Menu is always last.`;
    chosen.replaceChildren(...pick.map((r, i) => { const x = resolve(r); return el('div', { className: 'barrow' }, icon(x.ic), el('span', { className: 'grow', textContent: x.label }), iconBtn('left', `Move ${x.label} left`, () => { if (i) { [pick[i - 1], pick[i]] = [pick[i], pick[i - 1]]; draw(); } }), iconBtn('right', `Move ${x.label} right`, () => { if (i < pick.length - 1) { [pick[i + 1], pick[i]] = [pick[i], pick[i + 1]]; draw(); } }), iconBtn('close', `Remove ${x.label}`, () => { pick.splice(i, 1); draw(); })); }), pick.length ? '' : el('p', { className: 'hint', textContent: 'Only Menu will show.' }));
    rest.replaceChildren(...allPages().filter(r => !pick.includes(r)).map(r => { const x = resolve(r), b = btn('', () => { if (pick.length >= BAR_MAX) throw new Error(`The bar holds ${BAR_MAX} pages. Remove one first.`); pick.push(r); draw(); }, 'addtile'); b.disabled = pick.length >= BAR_MAX; b.append(icon(x.ic), el('span', { className: 'grow', textContent: x.label })); return b; }));
  }
  draw();
  const d = dialog('Phone bar', el('div', { className: 'stack' }, note, chosen, el('h3', { textContent: 'Add' }), rest), close => [btn('Same as menu', async () => { await setSetting({ bar: null }); close(); toast('The bar follows your menu again'); }, 'plain'), btn('Cancel', close), btn('Save', async () => { await saveBar([...pick]); close(); toast('Phone bar saved'); }, 'primary')]);
  d.classList.add('wide'); return d;
}
export function drawBar(bar, view, toggle, done) {
  if (!state.key || !state.ready || state.screenLocked) return bar.replaceChildren();
  const refs = barRefs();
  bar.replaceChildren(...refs.map((ref, i) => {
    const r = resolve(ref), b = el('button', { type: 'button', onclick: () => { done(); r.open(); } }, icon(r.ic), el('span', { textContent: r.label }));
    b.setAttribute('aria-current', r.on(view) ? 'page' : 'false');
    pressable(b, () => [['Change the bar', barDialog], ['Remove', () => saveBar(refs.filter(x => x !== ref), `${r.label} removed from the bar`), 'danger'], i > 0 && ['Move left', () => { const l = [...refs]; [l[i - 1], l[i]] = [l[i], l[i - 1]]; return saveBar(l); }], i < refs.length - 1 && ['Move right', () => { const l = [...refs]; [l[i + 1], l[i]] = [l[i], l[i + 1]]; return saveBar(l); }]]);
    return b;
  }), (() => { const m = el('button', { type: 'button', onclick: toggle }, icon('menu'), el('span', { textContent: 'Menu' })); pressable(m, () => [['Change the bar', barDialog]]); return m; })());
}
