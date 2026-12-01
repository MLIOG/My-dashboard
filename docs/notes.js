import { state, bus, all, get, save, remove, me } from './core.js';
import { el, toast, attempt, iso, nice, fileName, markdown } from './util.js';
import { btn, head, hint, flushers } from './ui.js';
import { nav, go, openNote, openConvo } from './nav.js';

const taken = (title, id) => all('note').some(n => n.id !== id && fileName(n.title).toLowerCase() === fileName(title).toLowerCase());
export function freeTitle(title, id) { title = fileName(title); if (!taken(title, id)) return title; let i = 2; while (taken(`${title} (${i})`, id)) i++; return `${title} (${i})`; }
export const addNote = (title, body = '', more = {}) => save({ type: 'note', title: freeTitle(title), body, pinned: false, folder: '', ...more });
export const folders = () => [...new Set(all('note').map(n => n.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b));
const linksIn = body => [...new Set([...body.matchAll(/\[\[([^\]\n]{1,100})\]\]/g)].map(m => m[1].trim()).filter(Boolean))];

export function notes(root) {
  const search = el('input', { type: 'search', placeholder: 'Search notes', ariaLabel: 'Search notes' }), list = el('div', { className: 'notelist' });
  const title = el('input', { type: 'text', className: 'notetitle', ariaLabel: 'Note title', maxLength: 100, placeholder: 'Title' }), text = el('textarea', { className: 'notebody', ariaLabel: 'Note text', placeholder: 'Start writing. #tag to group, [[Other note]] to link.' }), read = el('div', { className: 'notebody a', hidden: true });
  const names = el('datalist', { id: 'folders' }), folder = el('input', { type: 'text', className: 'folderin', placeholder: 'Folder', ariaLabel: 'Folder', maxLength: 40 }); folder.setAttribute('list', 'folders');
  const status = el('span', { role: 'status' }), linked = el('div', { className: 'linked' });
  const pin = btn('Pin', async () => { await flush(); const n = get(cur); if (n) base = (await save({ ...n, pinned: !n.pinned })).updated; }, 'plain');
  const mode = btn('Read', () => setMode(!reading), 'plain');
  const pane = el('div', { className: 'editor' },
    el('div', { className: 'titlebar' }, btn('Back', async () => { await flush(); show(null); }, 'plain back'), title, el('span', { className: 'soft', textContent: '.txt' }), folder, names), text, read, linked,
    el('div', { className: 'foot' }, status, el('div', { className: 'row tight' }, mode, pin, btn('Ask about this', async () => { await flush(); nav.about = cur; go('ask'); }, 'plain'), btn('Delete', async () => {
      await flush(); const n = get(cur); if (!n) return; show(null); await remove(n.id); toast('Note deleted', 'Undo', attempt(async () => { await save(n); openNote(n.id); }));
    }, 'plain'))));
  const box = el('div', { className: 'notes' }, el('div', { className: 'side' }, el('div', { className: 'pad' }, search), list), pane), h = head('Notes', btn('New note', async () => { await flush(); search.value = ''; const n = await addNote('New note', '', { folder: nav.folder || '' }); show(n.id); title.focus(); title.select(); }, 'primary'));
  let cur = null, base = 0, dirty = false, timer, reading = false;
  function setMode(on) { reading = on; text.hidden = on; read.hidden = !on; mode.textContent = on ? 'Edit' : 'Read'; if (on) { read.replaceChildren(); markdown(read, text.value); } }
  function load(n) { title.value = n.title; text.value = n.body; folder.value = n.folder || ''; base = n.updated; dirty = false; if (reading) setMode(true); }
  function show(id) {
    cur = id && get(id) ? id : null; nav.note = cur; clearTimeout(timer); dirty = false; setMode(false);
    box.classList.toggle('reading', !!cur); pane.classList.toggle('empty', !cur);
    if (cur) load(get(cur)); else title.value = text.value = folder.value = '';
    update();
  }
  async function flush() {
    clearTimeout(timer); if (!dirty || !cur) return;
    dirty = false; const n = get(cur);
    const p = save({ ...(n || { id: cur, type: 'note', pinned: false }), title: freeTitle(title.value.trim() || 'Untitled', cur), body: text.value, folder: folder.value.trim() });
    base = get(cur).updated;
    try { await p; } catch (e) { dirty = true; throw e; } finally { update(); }
  }
  const safe = () => flush().catch(e => toast(e.message));
  flushers.add(safe);
  title.oninput = text.oninput = folder.oninput = () => { if (!cur) return; dirty = true; status.textContent = 'Saving…'; clearTimeout(timer); timer = setTimeout(safe, 700); };
  title.onblur = attempt(async () => { await flush(); const n = get(cur); if (n) title.value = n.title; });
  title.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); text.focus(); } };
  search.oninput = update;
  async function follow(name) {
    await flush(); const n = all('note').find(x => x.title.toLowerCase() === fileName(name).toLowerCase());
    show(n ? n.id : (await addNote(name)).id);
  }
  function update() {
    const n = cur && get(cur);
    if (cur && !n && !dirty) { toast('This note was deleted on another device.'); return show(null); }
    if (n && n.updated !== base && n.dev !== me) {
      if (dirty && n.body !== text.value) { addNote(`${n.title} (other device)`, n.body, { folder: n.folder }).catch(() => {}); toast('This note also changed on another device. That version was saved as a copy.'); base = n.updated; } else load(n);
    }
    h.querySelector('h1').textContent = nav.folder || 'Notes';
    names.replaceChildren(...folders().map(f => el('option', { value: f })));
    const q = search.value.toLowerCase();
    const hits = all('note').filter(x => (!nav.folder || x.folder === nav.folder) && (x.title + '\n' + x.body).toLowerCase().includes(q)).sort((a, b) => b.pinned - a.pinned || b.updated - a.updated);
    list.replaceChildren(...hits.map(x => {
      const b = el('button', { type: 'button', className: 'item', onclick: attempt(async () => { await flush(); show(x.id); }) }, el('b', { textContent: (x.pinned ? 'Pinned: ' : '') + x.title + '.txt' }), el('small', { textContent: nice(iso(new Date(x.updated))) + '  ' + x.body.trim().slice(0, 60).replace(/\n/g, ' ') }));
      if (x.id === cur) b.setAttribute('aria-current', 'true'); return b;
    }));
    if (!hits.length) list.append(el('div', { className: 'pad' }, hint(q ? 'No notes match.' : 'No notes here yet.')));
    if (n) {
      pin.textContent = n.pinned ? 'Unpin' : 'Pin';
      status.textContent = state.saveError ? 'Not saved. ' + state.saveError : dirty ? 'Saving…' : state.pending ? (navigator.onLine ? 'Syncing…' : 'Saved here, syncs when online') : 'Saved';
      const out = linksIn(n.body), back = all('note').filter(x => x.id !== cur && linksIn(x.body).some(l => fileName(l).toLowerCase() === n.title.toLowerCase())), qs = all('question').filter(x => x.links?.includes(cur));
      const line = (name, l) => l.length > 0 && el('div', { className: 'row tight' }, el('small', { textContent: name }), l);
      linked.replaceChildren(...[line('Links to', out.map(l => btn(l, () => follow(l), 'plain'))), line('Linked from', back.map(x => btn(x.title, async () => { await flush(); show(x.id); }, 'plain'))), line('Questions', qs.map(x => btn(x.text.slice(0, 60), () => openConvo(x.convo), 'plain')))].filter(Boolean));
    }
  }
  root.append(h, box);
  const opened = attempt(async () => { await flush(); show(nav.note); });
  bus.addEventListener('opennote', opened); bus.addEventListener('sync', update);
  const first = () => all('note').filter(x => !nav.folder || x.folder === nav.folder).sort((a, b) => b.pinned - a.pinned || b.updated - a.updated)[0]?.id;
  show(nav.note || (innerWidth > 800 ? first() : null));
  update.leave = () => { safe(); flushers.delete(safe); bus.removeEventListener('opennote', opened); bus.removeEventListener('sync', update); };
  return update;
}
