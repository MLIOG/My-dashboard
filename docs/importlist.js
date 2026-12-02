// Imports lists of titles, and fills in details for many titles at once.
import { state, all, get, save, remove } from './core.js';
import { el, toast, attempt } from './util.js';
import { btn, hint, choose, field } from './ui.js';
import { withGames, platformOf } from './listdata.js';
import { ACCEPT, readFile, fromLines, tidySections, guess } from './listfiles.js';
import { search, cover } from './lookup.js';

const genreOf = name => (/anime/i.test(name) ? 'Anime' : /cartoon/i.test(name) ? 'Cartoon' : '');

export function importDialog(done) {
  const d = el('dialog', { className: 'wide', ariaLabel: 'Import list' }); d.addEventListener('close', () => d.remove());
  function start() {
    const paste = el('textarea', { rows: 7, ariaLabel: 'Paste a list', placeholder: 'Or paste a list here, one title per line' });
    const file = el('input', { type: 'file', accept: ACCEPT, multiple: true, hidden: true, onchange: attempt(async () => { const fs = [...file.files]; file.value = ''; const all = []; for (const f of fs) all.push(...await readFile(f)); if (fs.length) check(all); }) });
    d.replaceChildren(el('h2', { textContent: 'Import list' }), hint('Headings become groups, and you can check everything before it’s added. Files stay on this device.'), btn('Choose files', () => file.click(), 'primary'), file, hint('Word, Excel, OpenDocument, RTF, CSV, text, Markdown, web page, JSON or XML. Exports from IMDb, Letterboxd and MyAnimeList keep their ratings and years.'), paste, el('div', { className: 'row end' }, btn('Cancel', () => d.close()), btn('Next', () => check(tidySections(fromLines(paste.value.split(/\r?\n/)))))));
  }
  function check(found) {
    if (!found.length) throw new Error('No titles found.');
    const count = el('p', { className: 'hint', role: 'status' }), add = btn('Import', run, 'primary');
    const rows = found.map(s => {
      const box = el('textarea', { rows: Math.min(8, s.items.length + 1), value: s.items.map(x => x.title).join('\n'), ariaLabel: `Titles in ${s.name}` }), status = el('select', { ariaLabel: 'Status' });
      const where = choose('Add to', [['', 'Don’t import'], ...withGames().map(l => [l.key, l.name])], guess(s.name), () => { fillStatus(); sum(); });
      function fillStatus() { const l = withGames().find(x => x.key === where.value), v = status.value || '0'; status.replaceChildren(...(l?.status || []).map((t, i) => el('option', { value: i, textContent: t }))); status.value = v; if (!status.value && l) status.value = '0'; status.disabled = !l; }
      fillStatus(); box.oninput = sum;
      const more = new Map(s.items.map(x => [x.title.toLowerCase(), x])), known = s.items.filter(x => x.status !== undefined).length;
      return { s, more, where, status, box, node: el('section', { className: 'stack tight' }, el('h3', { textContent: s.name }), el('div', { className: 'formgrid' }, field('Add to', where), field(known ? `As, for the ${s.items.length - known} without a status` : 'As', status)), s.items.some(x => x.year || x.rating || x.genre) && hint('Keeps the years, ratings and genres found in the file.'), box) };
    });
    function list() {
      const seen = new Set(all('entry').map(e => e.list + '|' + e.title.toLowerCase())), out = []; let skipped = 0;
      for (const r of rows) if (r.where.value) for (const t of r.box.value.split('\n').map(x => x.trim().slice(0, 150)).filter(Boolean)) { const k = r.where.value + '|' + t.toLowerCase(); if (seen.has(k)) { skipped++; continue; } seen.add(k); const m = r.more.get(t.toLowerCase()) || {}; out.push({ list: r.where.value, title: t, status: m.status ?? (+r.status.value || 0), genre: m.genre || genreOf(r.s.name), rating: m.rating || 0, ...(r.where.value === 'games' && platformOf(r.s.name) && { platform: platformOf(r.s.name) }), ...(m.year && { year: m.year }) }); }
      return { out, skipped };
    }
    function sum() { const { out, skipped } = list(); count.textContent = `${out.length} to add${skipped ? `, ${skipped} already there` : ''}`; add.textContent = `Import ${out.length}`; add.disabled = !out.length; }
    async function run() {
      const { out } = list(), ids = []; if (out.length > 2000) throw new Error('Import at most 2,000 titles at a time.');
      add.disabled = true;
      try { for (const x of out) ids.push((await save({ type: 'entry', fav: false, note: '', ...x })).id); } finally { add.disabled = false; }
      d.close(); done?.(out[0]?.list);
      toast(`Imported ${ids.length} title${ids.length === 1 ? '' : 's'}`, 'Undo', attempt(async () => { for (const id of ids) await remove(id); }));
    }
    d.replaceChildren(el('h2', { textContent: 'Check the list' }), hint('Fix spelling or remove lines here. One title per line.'), ...rows.map(r => r.node), count, el('div', { className: 'row end' }, btn('Back', start), btn('Cancel', () => d.close()), add)); sum();
  }
  start(); document.body.append(d); d.showModal(); return d;
}

/* ----- details for many titles ----- */
const plain = s => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/^(the|a|an) /, '').trim();
function close(a, b) { // how alike two titles are, 0 to 1
  a = plain(a); b = plain(b); if (!a || !b) return 0; if (a === b) return 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return 1 - row[b.length] / Math.max(a.length, b.length);
}
const digits = s => (s.match(/\d+/g) || []).join();
export function best(title, found) {
  return found.filter(x => x.fit !== false).map(x => ({ x, n: close(title, x.title) })).filter(o => o.n >= 0.82 && digits(title) === digits(o.x.title)).sort((a, b) => b.n - a.n)[0]?.x || null; // sequels must match their number
}
export const missing = key => all('entry').filter(e => e.list === key && !e.steam && !e.cover && !e.desc);
export function fillDialog(key) {
  const stop = new AbortController(), bar = el('progress', { max: 1, value: 0 }), line = el('p', { className: 'status', role: 'status' }), left = el('div', { className: 'stack tight' });
  const wait = ms => new Promise((r, no) => { const t = setTimeout(r, ms); stop.signal.addEventListener('abort', () => { clearTimeout(t); no(new DOMException('', 'AbortError')); }); });
  const todo = missing(key), first = el('p', { textContent: `Look up ${todo.length} title${todo.length === 1 ? '' : 's'}? Each one is sent to ${key === 'series' ? 'TVmaze, or Wikipedia if that finds nothing' : 'Wikipedia'}. Only close matches are filled in, and your own titles, ratings and notes stay as they are.` });
  const end = btn('Cancel', () => d.close()), go = btn('Start', run, 'primary');
  const d = el('dialog', { className: 'wide', ariaLabel: 'Fill in details' }, el('h2', { textContent: 'Fill in details' }), first, el('div', { className: 'row end' }, end, go));
  d.addEventListener('close', () => { stop.abort(); d.remove(); });
  async function run() {
    go.remove(); end.textContent = 'Stop'; first.replaceWith(bar, line, left); bar.max = todo.length; let ok = 0; const no = [];
    try {
      for (let i = 0; i < todo.length; i++) {
        const id = todo[i].id, e = get(id); bar.value = i; if (!state.key) return d.close(); if (!e || e.cover || e.desc) continue;
        line.textContent = `${i + 1} of ${todo.length}: ${e.title}`;
        let hit = null, fails = 0;
        for (;;) {
          try { hit = best(e.title, await search(e.title, key, stop.signal)); break; } catch (x) {
            if (x.name === 'AbortError' || ++fails > 3) throw x;
            line.textContent = `${x.message} Trying again in a minute.`; await wait(60000);
          }
        }
        if (hit) {
          const art = hit.image ? await cover(hit.image, stop.signal) : '', now = get(id);
          if (now && state.key && !stop.signal.aborted) { await save({ ...now, year: now.year || hit.year, genre: now.genre || hit.genre, desc: hit.desc, cover: art, source: hit.source }); ok++; }
        } else no.push(e.title);
        await wait(1500); // stay well inside the services' limits
      }
      bar.value = todo.length;
    } catch (x) { if (x.name === 'AbortError') return; left.append(el('p', { className: 'error', textContent: x.message })); }
    line.textContent = `${ok} filled in.`; end.textContent = 'Done';
    if (no.length) left.append(hint(`No sure match for ${no.length}. Open each one and use Find details:`), el('p', { textContent: no.join(', ') }));
  }
  document.body.append(d); d.showModal(); return d;
}
