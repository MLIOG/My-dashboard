// Turns a file into groups of titles. Everything is read on this device.
import { withGames } from './listdata.js';

export const ACCEPT = '.docx,.odt,.rtf,.txt,.md,.csv,.tsv,.xlsx,.ods,.html,.htm,.json,.xml';
const LIMIT = 8e6;
const unreadable = () => new Error('That file could not be read. Save it as another type, or copy the list and paste it.');

/* ----- unpacking (Word, Excel and OpenDocument files are zips) ----- */
async function unzip(buf, want) {
  const v = new DataView(buf), out = {};
  let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw unreadable();
  let p = v.getUint32(e + 16, true), total = 0;
  for (let i = v.getUint16(e + 10, true); i > 0 && p + 46 <= buf.byteLength && v.getUint32(p, true) === 0x02014b50; i--) {
    const n = v.getUint16(p + 28, true), name = new TextDecoder().decode(new Uint8Array(buf, p + 46, n));
    if (want(name)) {
      const how = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), at = v.getUint32(p + 42, true);
      if (how !== 0 && how !== 8) throw unreadable();
      const raw = new Uint8Array(buf, at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), size);
      const reader = (how ? new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')) : new Blob([raw]).stream()).getReader(), parts = [];
      for (;;) { const c = await reader.read(); if (c.done) break; total += c.value.length; if (total > LIMIT) throw new Error('That file is too big.'); parts.push(c.value); }
      out[name] = await new Blob(parts).text();
    }
    p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}
function xml(text) { const d = new DOMParser().parseFromString(text || '', 'application/xml'); if (d.querySelector('parsererror')) throw unreadable(); return d; }
const tags = (node, name) => [...node.getElementsByTagNameNS('*', name)];
const attr = (node, name) => [...node.attributes].find(a => a.localName === name)?.value;
function decode(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch {
    let high = 0, low = 0; for (const x of b) { if (x > 0xb7) high++; else if ((x | 32) > 96 && (x | 32) < 123) low++; }
    return new TextDecoder(high > low / 2 || /^el/.test(navigator.language) ? 'windows-1253' : 'windows-1252').decode(b); // mostly accented letters means an old Greek file
  }
}

/* ----- plain lists of lines ----- */
const BULLET = /^\s*(?:(?:[-–—•*▪◦·]|\d{1,3}[.)]\s)\s*(?:\[[ xX]?\]\s*)?|\[[ xX]?\]\s*)/;
const SMALL = new Set(['a', 'an', 'the', 'of', 'and', 'to', 'in', 'on', 'at', 'for', 'or', 'from']);
export const tidy = s => s.split(' ').map((w, i) => (/^\p{Ll}/u.test(w) && (i === 0 || !SMALL.has(w)) ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
// "the hangover 1,2" means two films; "1917" and "blade runner 2049" don't.
export function expand(line) {
  const s = line.replace(/\s+/g, ' ').trim(); let m, base, nums = [], rest = [];
  if ((m = s.match(/^(.*[^\d\s,+-])\s(\d{1,2})\s?-\s?(\d{1,2})(?:\s?\+\s?(.+))?$/)) && +m[3] > +m[2] && +m[3] - +m[2] < 20) { base = m[1]; for (let i = +m[2]; i <= +m[3]; i++) nums.push(i); if (m[4]) rest = m[4].split('+').map(x => `${base}: ${x.trim()}`); }
  else if ((m = s.match(/^(.*[^\d\s,])\s((?:\d{1,2}\s?,\s?)+\d{1,2})$/))) { base = m[1]; nums = m[2].split(',').map(Number); }
  return (base ? [...nums.map(n => (n === 1 ? base : `${base} ${n}`)), ...rest] : [s]).map(tidy).filter(Boolean);
}
export function fromLines(lines) {
  const clean = lines.map(l => l.replace(/[​﻿]/g, '')).filter(l => l.trim()), heads = clean.filter(l => /^#{1,6}\s/.test(l)).length;
  const bullets = clean.filter(l => BULLET.test(l)).length > (clean.length - heads) / 2, out = [];
  for (const l of clean) {
    if (/^#{1,6}\s/.test(l) || (bullets ? !BULLET.test(l) : !heads && /:\s*$/.test(l))) { out.push({ name: l.replace(/^#+\s*/, '').replace(/:\s*$/, '').trim(), items: [] }); continue; }
    if (!out.length) out.push({ name: 'List', items: [] });
    const box = (l.match(BULLET)?.[0] || '').match(/\[([ xX]?)\]/);
    for (const t of expand(l.replace(BULLET, ''))) out.at(-1).items.push({ title: t, ...(box && { status: /x/i.test(box[1]) ? 2 : 0 }) });
  }
  return out;
}

/* ----- tables: a title column, or one column per list ----- */
const KINDS = [['movies', /movie|film|cartoon|ταιν/i], ['series', /anime|series|\bshows?\b|\btv\b|σειρ/i], ['games', /game|steam|xbox|play ?station|nintendo|παιχν/i]];
const kindOf = s => KINDS.find(k => k[1].test(s || ''))?.[0] || withGames().find(l => l.name.toLowerCase() === (s || '').trim().toLowerCase())?.key || null;
export const guess = name => kindOf(name) || 'movies';
const statusOf = s => { s = (s || '').trim(); return !s ? undefined : /plan|want|watchlist|backlog|to.?(do|watch|play|read)|wish|not|^no$|^false$/i.test(s) ? 0 : /watching|playing|reading|current|progress/i.test(s) ? 1 : /complete|watched|finish|done|seen|played|read|^(yes|x|true|✓|✔)$/i.test(s) ? 2 : undefined; };
export function fromRows(rows, name) {
  rows = rows.map(r => r.map(c => String(c ?? '').trim())).filter(r => r.some(Boolean)); if (!rows.length) return [];
  const h = rows[0].map(c => c.toLowerCase().replace(/[_-]+/g, ' ')), col = (...res) => { for (const re of res) { const i = h.findIndex(c => re.test(c)); if (i >= 0) return i; } return -1; };
  let t = col(/^(title|name|movie title|primary title|τίτλος|όνομα)$/, /^(movie|film|series|tv series|show|tv show|game|anime)$/);
  const lists = h.map((c, i) => (c && KINDS.some(k => k[1].test(c)) ? i : -1)).filter(i => i >= 0);
  if (lists.length > 1 && !/^(title|name)$/.test(h[t] || '')) return lists.map(i => ({ name: rows[0][i], items: rows.slice(1).map(r => r[i]).filter(Boolean).flatMap(expand).map(title => ({ title })) }));
  const head = t >= 0; if (head && /^((sheet|table)\s?\d*|list)$/i.test(name) && kindOf(h[t])) name = rows[0][t];
  if (!head) { const n = rows[0].length; t = [...Array(n).keys()].find(i => rows.filter(r => /\p{L}/u.test(r[i] || '')).length > rows.length / 2) ?? 0; return [{ name, items: rows.map(r => r[t]).filter(Boolean).map(title => ({ title: tidy(title) })) }]; }
  const y = col(/^(release )?year$|^released$|^έτος$/), g = col(/^genres?$/), st = col(/status|^watched\??$|^seen\??$|^finished\??$|^played\??$/), type = col(/^(title )?type$|^category$|^kind$|^list$/), ra = col(/^(your|my) (rating|score)$/, /^(rating|score|stars)$/);
  const raw = rows.slice(1).map(r => (ra < 0 ? '' : r[ra] || '').replace(',', '.')), nums = raw.map(s => (/^\d+(\.\d+)?(\s*\/\s*\d+)?$/.test(s) ? parseFloat(s) : NaN)), ten = Math.max(0, ...nums.filter(n => !isNaN(n))) > 5 || /^(your|my) (rating|score)$/.test(h[ra] || '');
  const out = {};
  rows.slice(1).forEach((r, i) => {
    if (!r[t]) return; const of = +(raw[i].match(/\/\s*(\d+)$/)?.[1] || (ten ? 10 : 5)), x = { title: r[t] };
    if (/^\d{4}$/.test((r[y] || '').slice(0, 4))) x.year = +r[y].slice(0, 4);
    if (g >= 0 && r[g]) x.genre = r[g].slice(0, 60);
    if (!isNaN(nums[i]) && nums[i] > 0) x.rating = Math.max(1, Math.min(5, Math.round((nums[i] / of) * 5)));
    const s = st >= 0 ? (/^\d{4}-\d\d/.test(r[st] || '') ? 2 : statusOf(r[st])) : undefined; if (s !== undefined) x.status = s;
    const key = type >= 0 && r[type] ? r[type] : name; (out[key] ??= { name: key, items: [] }).items.push(x);
  });
  const known = Object.values(out), merged = {}; // "movie" and "tvMovie" belong together
  for (const s of known) { const k = kindOf(s.name.replace(/([a-z])([A-Z])/g, '$1 $2')), id = k || s.name; if (merged[id]) merged[id].items.push(...s.items); else merged[id] = { ...s, name: k && known.length > 1 ? withGames().find(l => l.key === k).name : s.name }; }
  return Object.values(merged);
}
function csv(text, forced) {
  const first = text.split(/\r?\n/).find(l => l.trim()) || '', count = c => first.split(c).length, sep = forced || [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0], rows = [[]]; let cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += c; i++; } else q = false; } else cell += c; } else if (c === '"' && !cell) q = true; else if (c === sep) { rows.at(-1).push(cell); cell = ''; } else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); } else cell += c;
  }
  rows.at(-1).push(cell); return rows.filter(r => r.some(c => c.trim()));
}

/* ----- each kind of file ----- */
async function docx(buf) {
  const d = xml((await unzip(buf, n => n === 'word/document.xml'))['word/document.xml']);
  const text = p => tags(p, '*').map(n => (n.localName === 't' ? n.textContent : n.localName === 'br' ? '\n' : n.localName === 'tab' ? ' ' : '')).join('');
  const out = [], lines = [], body = tags(d, 'body')[0]; if (!body) throw unreadable();
  for (const e of body.children) {
    if (e.localName === 'tbl') out.push(...fromRows(tags(e, 'tr').map(r => [...r.children].filter(c => c.localName === 'tc').map(c => tags(c, 'p').map(text).join(' '))), 'Table'));
    else for (const p of e.localName === 'p' ? [e] : tags(e, 'p')) { const t = text(p), s = tags(p, 'pStyle')[0]; if (t.trim()) lines.push(...(/^(heading|title)/i.test(s ? attr(s, 'val') || '' : '') ? '# ' + t : tags(p, 'numPr').length ? '- ' + t : t).split('\n')); }
  }
  return [...fromLines(lines), ...out];
}
async function odt(buf) {
  const d = xml((await unzip(buf, n => n === 'content.xml'))['content.xml']), lines = [], out = [], body = tags(d, 'text')[0]; if (!body) throw unreadable();
  const walk = (n, item) => { for (const e of n.children) { if (e.localName === 'h') lines.push('# ' + e.textContent); else if (e.localName === 'p') lines.push((item ? '- ' : '') + e.textContent); else if (e.localName === 'table') out.push(...fromRows(tags(e, 'table-row').map(r => [...r.children].map(c => c.textContent)), attr(e, 'name') || 'Table')); else walk(e, item || e.localName === 'list-item'); } };
  walk(body, false); return [...fromLines(lines.filter(l => l.replace(/^[-#]\s*/, '').trim())), ...out];
}
const fromSheets = l => l.flatMap(s => fromRows(s.rows, s.name));
async function xlsxSheets(buf) {
  const f = await unzip(buf, n => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(n));
  const str = f['xl/sharedStrings.xml'] ? tags(xml(f['xl/sharedStrings.xml']), 'si').map(s => tags(s, 't').map(t => t.textContent).join('')) : [];
  const rel = Object.fromEntries(tags(xml(f['xl/_rels/workbook.xml.rels']), 'Relationship').map(r => [attr(r, 'Id'), attr(r, 'Target').replace(/^\/?(xl\/)?/, 'xl/')]));
  return tags(xml(f['xl/workbook.xml']), 'sheet').filter(s => f[rel[attr(s, 'id')]]).map(s => ({ name: attr(s, 'name') || 'Sheet', rows: tags(xml(f[rel[attr(s, 'id')]]), 'row').map(r => {
    const row = [];
    for (const c of tags(r, 'c')) { let i = 0; for (const ch of (attr(c, 'r') || '').match(/^[A-Z]{1,3}/)?.[0] || '') i = i * 26 + ch.charCodeAt(0) - 64; const v = tags(c, 'v')[0]?.textContent ?? '', k = attr(c, 't'); row[(i || row.length + 1) - 1] = k === 's' ? str[+v] : k === 'inlineStr' ? tags(c, 't').map(t => t.textContent).join('') : k === 'b' ? (v === '1' ? 'yes' : 'no') : v; }
    return Array.from(row, c => c ?? '');
  }) }));
}
async function odsSheets(buf, exact) {
  const d = xml((await unzip(buf, n => n === 'content.xml'))['content.xml']);
  return tags(d, 'table').map(t => ({ name: attr(t, 'name') || 'Sheet', rows: tags(t, 'table-row').map(r => { const row = []; for (const c of r.children) { const n = Math.min(50, +attr(c, 'number-columns-repeated') || 1), x = (exact && (attr(c, 'date-value')?.slice(0, 10) || attr(c, 'value'))) || tags(c, 'p').map(p => p.textContent).join(' '); for (let i = 0; i < n; i++) row.push(x); } return row; }) }));
}
function rtf(text) {
  const out = [], stack = []; let skip = false, i = 0, uc = 1;
  const cp = /\\ansicpg(\d+)/.exec(text)?.[1], dec = new TextDecoder(['1250', '1251', '1252', '1253', '1254', '1257'].includes(cp) ? 'windows-' + cp : 'windows-1252');
  while (i < text.length) {
    const c = text[i];
    if (c === '{') { stack.push([skip, uc]); i++; if (/^\\(\*|fonttbl|colortbl|stylesheet|info|pict|header|footer|generator)/.test(text.slice(i, i + 14))) skip = true; continue; }
    if (c === '}') { [skip, uc] = stack.pop() || [false, 1]; i++; continue; }
    if (c === '\\') {
      let m;
      if ((m = /^\\'([0-9a-f]{2})/i.exec(text.slice(i, i + 4)))) { if (!skip) out.push(m[1] === 'b7' ? '•' : dec.decode(new Uint8Array([parseInt(m[1], 16)]))); i += 4; continue; }
      if ((m = /^\\([a-z]+)(-?\d+)? ?/i.exec(text.slice(i, i + 40)))) {
        i += m[0].length;
        if (m[1] === 'uc') uc = +m[2] || 0;
        else if (m[1] === 'u') { if (!skip) out.push(String.fromCharCode((+m[2] + 65536) % 65536)); for (let k = 0; k < uc && i < text.length; k++) i += text.startsWith("\\'", i) ? 4 : /[\\{}]/.test(text[i]) ? 0 : 1; }
        else if (!skip && ['par', 'line', 'row'].includes(m[1])) out.push('\n'); else if (!skip && ['tab', 'cell'].includes(m[1])) out.push(' '); else if (!skip && m[1] === 'bullet') out.push('•');
        continue;
      }
      if (!skip && /[\\{}]/.test(text[i + 1])) out.push(text[i + 1]); i += 2; continue;
    }
    if (!skip && c !== '\n' && c !== '\r') out.push(c); i++;
  }
  return fromLines(out.join('').split('\n'));
}
function html(text) {
  const d = new DOMParser().parseFromString(text, 'text/html'), lines = [], out = []; d.querySelectorAll('script,style,nav,head').forEach(n => n.remove());
  const walk = n => { for (const e of n.children) { const x = e.textContent.replace(/\s+/g, ' ').trim(); if (!x) continue; if (/^H[1-6]$/.test(e.tagName)) lines.push('# ' + x); else if (e.tagName === 'TABLE') out.push(...fromRows([...e.rows].map(r => [...r.cells].map(c => c.textContent)), e.caption?.textContent || (/^# /.test(lines.at(-1) || '') ? lines.pop().slice(2) : 'Table'))); else if (e.tagName === 'LI') { lines.push('- ' + [...e.childNodes].filter(k => !/^(UL|OL)$/.test(k.nodeName)).map(k => k.textContent).join('').replace(/\s+/g, ' ').trim()); e.querySelectorAll(':scope > ul, :scope > ol').forEach(walk); } else if (e.querySelector('p,li,div,table,h1,h2,h3,h4,br')) { if (e.querySelector('br') && !e.querySelector('p,li,div,table')) { e.querySelectorAll('br').forEach(b => b.replaceWith('\n')); lines.push(...e.textContent.split('\n')); } else walk(e); } else lines.push(x); } };
  walk(d.body); return [...fromLines(lines), ...out];
}
function json(text) {
  let d; try { d = JSON.parse(text); } catch { throw unreadable(); }
  if (d?.dashboardBackup) throw new Error('That is a dashboard backup. Restore it in Settings.');
  const out = [], look = (v, name, depth) => {
    if (depth > 4) return;
    if (Array.isArray(v)) {
      const s = v.filter(x => typeof x === 'string'), o = v.filter(x => x && typeof x === 'object' && !Array.isArray(x)).map(x => ({ ...(['movie', 'show', 'game', 'anime', 'node'].map(k => x[k]).find(y => y && typeof y === 'object') || {}), ...x }));
      if (s.length) out.push({ name, items: s.map(title => ({ title })) });
      if (o.some(x => typeof (x.title ?? x.name) === 'string')) { const keys = [...new Set(o.flatMap(Object.keys))].filter(k => o.some(x => ['string', 'number', 'boolean'].includes(typeof x[k]))); out.push(...fromRows([keys, ...o.map(x => keys.map(k => (typeof x[k] === 'object' ? '' : x[k] ?? '')))], name)); } else o.forEach(x => look(x, name, depth + 1));
    } else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) look(x, /^(items|data|list|results|entries)$/i.test(k) ? name : k, depth + 1);
  };
  look(d, 'List', 0); return out;
}
function anyXml(text) {
  const d = xml(text), one = (n, ...names) => { for (const k of names) { const e = tags(n, k)[0]; if (e) return e.textContent.trim(); } return ''; }, out = [];
  for (const [tag, name] of [['anime', 'Anime'], ['manga', 'Manga'], ['movie', 'Movies'], ['film', 'Movies'], ['series', 'TV series'], ['show', 'TV series'], ['game', 'Games'], ['item', 'List'], ['entry', 'List']]) {
    const l = tags(d, tag).map(n => [one(n, 'series_title', 'manga_title', 'title', 'name'), one(n, 'my_score', 'rating', 'score'), one(n, 'my_status', 'status'), one(n, 'year')]).filter(r => r[0]);
    if (l.length) out.push(...fromRows([['Title', 'My Score', 'Status', 'Year'], ...l], name));
  }
  return out;
}
// Rows and cells, for bank files. The sheet with the most rows is used.
export async function readTable(file) {
  const ext = (file.name.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
  if (file.size > 1e7) throw new Error('That file is too big.');
  if (!['csv', 'tsv', 'txt', 'xlsx', 'ods'].includes(ext)) throw new Error('Choose a CSV or spreadsheet (.xlsx or .ods) from your bank.');
  let rows; const raw = ext === 'xlsx' || ext === 'ods';
  try {
    const buf = await file.arrayBuffer();
    if (raw) rows = (ext === 'xlsx' ? await xlsxSheets(buf) : await odsSheets(buf, true)).map(s => s.rows).sort((a, b) => b.length - a.length)[0] || [];
    else { const t = decode(buf).replace(/^\ufeff/, '').replace(/^sep=.\r?\n/i, ''), lines = t.split(/\r?\n/).filter(l => l.trim()), n = c => lines.slice(0, 60).map(l => l.split(c).length).sort((a, b) => b - a)[Math.floor(Math.min(60, lines.length) / 2)] || 0; rows = csv(t, [';', '\t', ','].sort((a, b) => n(b) - n(a))[0]); }
  } catch (e) { throw /^(That|Choose)/.test(e.message) ? e : unreadable(); }
  if (rows.length > 20000) throw new Error('That file has too many lines. Choose a shorter period at your bank.');
  return { rows: rows.map(r => r.map(c => String(c ?? '').trim())), raw };
}
export async function readFile(file) {
  const ext = (file.name.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
  if (file.size > 1e7) throw new Error('That file is too big.');
  if (['pdf', 'doc', 'xls', 'pages', 'numbers', 'jpg', 'jpeg', 'png', 'heic'].includes(ext)) throw new Error(`${ext.toUpperCase()} files can’t be read here. Copy the list and paste it, or save it as .docx, .xlsx or .txt.`);
  if (!ACCEPT.split(',').includes('.' + ext)) throw new Error('Choose a document, spreadsheet, web page or text file.');
  const name = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '); let out;
  try {
    const buf = await file.arrayBuffer();
    if (ext === 'docx') out = await docx(buf); else if (ext === 'odt') out = await odt(buf); else if (ext === 'xlsx') out = fromSheets(await xlsxSheets(buf)); else if (ext === 'ods') out = fromSheets(await odsSheets(buf));
    else {
      const t = decode(buf).replace(/^﻿/, '');
      if (t.length > LIMIT) throw new Error('That file is too big.');
      if (ext === 'rtf') out = rtf(t); else if (/^html?$/.test(ext)) out = html(t); else if (ext === 'json') out = json(t); else if (ext === 'xml') out = anyXml(t);
      else if (ext === 'csv' || ext === 'tsv') { const rows = csv(t, ext === 'tsv' ? '\t' : ''), even = rows.length > 1 && rows[0].length > 1 && rows.every(r => r.length === rows[0].length); out = even || /^(title|name|movie|film|series|show|game|anime)s?$/i.test(rows[0]?.[0]?.trim() || '') ? fromRows(rows, name) : fromLines(t.split(/\r?\n/)); } else out = fromLines(t.split(/\r?\n/));
    }
  } catch (e) { throw /^(That|Choose)/.test(e.message) ? e : unreadable(); }
  for (const s of out) if (s.name === 'List' || /^(Sheet|Table)\s?\d*$/i.test(s.name)) s.name = name;
  return tidySections(out);
}
export function tidySections(list) {
  return list.map(s => { const seen = new Set(), items = []; for (const x of s.items) { const t = x.title.replace(/\s+/g, ' ').trim().slice(0, 150), k = t.toLowerCase() + (x.year || ''); if (t && !seen.has(k)) { seen.add(k); items.push({ ...x, title: t }); } } return { name: (s.name || 'List').slice(0, 60), items }; }).filter(s => s.items.length).slice(0, 30);
}
