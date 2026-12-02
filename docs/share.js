// Things shared from other phone apps. The service worker keeps them on this device until you unlock.
import { state, bus, all, get, save } from './core.js';
import { el, toast, attempt } from './util.js';
import { btn, dialog, choose, field, flushAll } from './ui.js';
import { openNote, nav, here } from './nav.js';
import { addNote } from './notes.js';
import { addTask, editTask } from './tasks.js';

const KEEP = 864e5; // a day
function db() {
  return new Promise((resolve, reject) => { const r = indexedDB.open('dashboard-share', 1); r.onupgradeneeded = () => r.result.createObjectStore('items', { autoIncrement: true }); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}
export async function takeShared() { // reads and deletes in one go
  const d = await db();
  try {
    const t = d.transaction('items', 'readwrite'), s = t.objectStore('items'), q = s.getAll(); s.clear();
    await new Promise((res, rej) => { t.oncomplete = res; t.onabort = t.onerror = () => rej(t.error); });
    return q.result.filter(x => Date.now() - x.at < KEEP);
  } finally { d.close(); }
}
let showing = false;
async function check() {
  if (!state.key || !state.ready || state.screenLocked || showing || document.querySelector('dialog') || !indexedDB) return;
  showing = true;
  try { for (const x of await takeShared()) await ask(x); } catch { /* storage blocked */ } finally { showing = false; }
}
function ask(x) {
  const link = /^https?:\/\/\S+$/i.test(x.url) ? x.url : '', parts = [x.text, link && !x.text.includes(link) ? link : ''].filter(Boolean);
  const title = el('input', { type: 'text', value: (x.title || x.text.split('\n')[0] || link || 'Shared').slice(0, 100), maxLength: 100, ariaLabel: 'Title' }), body = el('textarea', { rows: 6, value: parts.join('\n\n'), ariaLabel: 'Text' });
  const notes = all('note').sort((a, b) => b.updated - a.updated).slice(0, 100), into = choose('Put it in', [['', 'A new note'], ...notes.map(n => [n.id, n.title + '.txt'])], '');
  return new Promise(resolve => {
    const d = dialog('Shared with you', el('div', { className: 'stack' }, field('Title', title), field('Text', body), field('Put it in', into)), close => [btn('Discard', close, 'danger'), btn('Make a task', async () => { const t = await addTask({ title: [title.value.trim() || 'Shared', link].filter((v, i, l) => l.indexOf(v) === i).join(' ').slice(0, 500) }); close(); toast('Added to plan', 'Edit', () => editTask(get(t.id))); }), btn('Save', async () => {
      await flushAll(); // anything still being typed in that note comes first
      const n = into.value && get(into.value), head = title.value.trim(), text = body.value.trim(); let done;
      if (into.value && !n) throw new Error('That note was deleted. Choose another.');
      if (n) done = await save({ ...n, body: [n.body.trimEnd(), [head, text].filter((v, i, l) => v && l.indexOf(v) === i).join('\n')].filter(Boolean).join('\n\n') }); else done = await addNote(head || 'Shared', text);
      if (n && here() === 'notes' && nav.note === n.id) openNote(n.id);
      close(); toast(`Saved in ${done.title}.txt`, 'Open', () => openNote(done.id));
    }, 'primary')]);
    d.addEventListener('close', () => { if (state.key && !state.screenLocked) return resolve(); put(x).finally(resolve); }); // locked meanwhile: keep it for later
  });
}
async function put(x) { const d = await db(); const t = d.transaction('items', 'readwrite'); t.objectStore('items').add(x); await new Promise(r => { t.oncomplete = t.onabort = r; }); d.close(); }
const soon = attempt(async () => { await new Promise(r => setTimeout(r, 500)); await check(); });
bus.addEventListener('gate', soon);
addEventListener('hashchange', () => { if (location.hash === '#shared') { history.replaceState(null, '', location.pathname + '#home'); soon(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(); });
