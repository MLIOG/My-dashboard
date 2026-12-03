/* ----- page building ----- */
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k.startsWith('aria') && k !== 'aria') n.setAttribute('aria-' + k.slice(4).toLowerCase(), v);
    else if (k === 'role' || k === 'for') n.setAttribute(k, v);
    else n[k] = v;
  }
  n.append(...kids.flat(9).filter(k => k !== null && k !== undefined && k !== false));
  return n;
}
let toastTimer;
export function toast(text, label, action) {
  let t = document.getElementById('toast');
  if (!t) { t = el('div', { id: 'toast', role: 'status' }); document.body.append(t); }
  t.replaceChildren(el('span', { textContent: text }));
  if (label) t.append(el('button', { textContent: label, onclick: () => { t.hidden = true; action(); } }));
  t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 7000);
}
export const attempt = fn => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message); } };

/* ----- dates ----- */
const p2 = n => String(n).padStart(2, '0');
export const iso = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const at = s => new Date(s + 'T12:00:00');
export const shift = (s, n) => { const d = at(s); d.setDate(d.getDate() + n); return iso(d); };
export const today = () => iso(new Date());
export const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(at(s)) === s;
export const validTime = s => /^([01]?\d|2[0-3]):[0-5]\d$/.test(s);
export const nice = s => {
  const n = Math.round((at(s) - at(today())) / 864e5);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : at(s).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', ...(at(s).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
};
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const ALIAS = { mon: 1, tue: 2, tues: 2, thu: 4, thur: 4, thurs: 4, fri: 5 };
export const PRIOS = { must: 'Urgent', should: 'High', could: 'Medium', wont: 'Low' };
const WORD = { urgent: 'must', high: 'should', medium: 'could', low: 'wont' };
const prioOf = w => WORD[w.toLowerCase()] || w.toLowerCase();
const clock = t => t.padStart(5, '0');
export function parseTask(raw) {
  let title = raw.trim(), due = null, time = null, end = null, prio = null, m;
  if ((m = title.match(/(?:^|\s)!(must|should|could|wont|urgent|high|medium|low)(?=\s|$)/i))) { prio = prioOf(m[1]); title = title.replace(m[0], ' ').replace(/\s+/g, ' ').trim(); }
  let tail = ''; // tags at the end don't hide the date
  while ((m = title.match(/^(.+?)(\s+#\p{L}[\p{L}\p{N}_-]*)$/u))) { title = m[1]; tail = m[2] + tail; }
  const takeTime = () => {
    const y = title.match(/^(.+?)\s+(?:by|until)\s+(\d{1,2}:\d{2})$/i);
    if (y && !time && !end && validTime(y[2])) { title = y[1]; end = clock(y[2]); return; }
    const x = title.match(/^(.+?)\s+(?:at\s+)?(\d{1,2}:\d{2})(?:\s*[-–]\s*(\d{1,2}:\d{2}))?$/i);
    if (!x || time || end || !validTime(x[2]) || (x[3] && !validTime(x[3]))) return;
    title = x[1]; time = clock(x[2]); end = x[3] && clock(x[3]) > time ? clock(x[3]) : null;
  };
  takeTime();
  if ((m = title.match(/^(.+?)\s+(?:(?:on|by|due)\s+)?(today|tonight|tomorrow|next week|[a-z]+|\d{4}-\d{2}-\d{2})$/i))) {
    const w = m[2].toLowerCase(), t = today();
    if (w === 'today' || w === 'tonight') due = t;
    else if (w === 'tomorrow') due = shift(t, 1);
    else if (w === 'next week') due = shift(t, 7);
    else if (validDate(w)) due = w;
    else {
      const i = DAYS.includes(w) ? DAYS.indexOf(w) : ALIAS[w];
      if (i !== undefined) due = shift(t, ((i - new Date().getDay() + 7) % 7) || 7);
    }
    if (due) title = m[1];
  }
  takeTime();
  return { title: title + tail, due, time, end, prio };
}
export const mins = t => +t.slice(0, 2) * 60 + +t.slice(3);
export const hhmm = n => p2(Math.floor(n / 60)) + ':' + p2(n % 60);
// An end time on its own is a deadline.
export const timeText = t => (t.time ? t.time + (t.end ? ' – ' + t.end : '') : t.end ? 'by ' + t.end : '');
export const span = t => (t.time ? Math.max(15, (t.end ? mins(t.end) : Math.min(1440, mins(t.time) + 60)) - mins(t.time)) : 0);
export const tagsOf = s => [...new Set([...(s || '').matchAll(/(?:^|\s)#(\p{L}[\p{L}\p{N}_-]*)/gu)].map(m => m[1].toLowerCase()))];
export function isoWeek(s) { const d = at(s); d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)); const y = d.getFullYear(), one = new Date(y, 0, 4, 12); return 1 + Math.round(((d - one) / 864e5 - 3 + ((one.getDay() + 6) % 7)) / 7); }
export const weekStartOf = (s, ws) => shift(s, -((at(s).getDay() - ws + 7) % 7));
export function nextRepeat(task) {
  const from = task.due || today();
  const step = s => {
    if (task.repeat === 'daily') return shift(s, 1);
    if (task.repeat === 'weekly') return shift(s, 7);
    const d = at(s), day = task.day || d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + 1);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    return iso(d);
  };
  let next = step(from);
  while (next <= today()) next = step(next);
  return next;
}

/* ----- PLAN.txt ----- */
export const sortTasks = list => [...list].sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (a.time || a.end || '99').localeCompare(b.time || b.end || '99') || a.created - b.created);
export const planText = tasks => [...sortTasks(tasks.filter(t => !t.done)), ...sortTasks(tasks.filter(t => t.done))]
  .map(t => `[${t.done ? 'x' : ' '}] ${t.title}${t.due ? ` @${t.due}${t.time || t.end ? ' ' + (t.time || '') + (t.end ? '-' + t.end : '') : ''}` : ''}${t.prio ? ' !' + { must: 'urgent', should: 'high', could: 'medium', wont: 'low' }[t.prio] : ''}${t.repeat ? ' *' + t.repeat : ''}`).join('\n');
export function parsePlan(text) {
  return text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(line => {
    const m = line.match(/^(?:[-*]\s*)?(?:\[( |x|X)?\]\s*)?(.*)$/);
    let rest = m[2], repeat = null, due = null, time = null, end = null, prio = null, x;
    if ((x = rest.match(/\s\*(daily|weekly|monthly)$/i))) { repeat = x[1].toLowerCase(); rest = rest.slice(0, x.index); }
    if ((x = rest.match(/\s!(must|should|could|wont|urgent|high|medium|low)$/i))) { prio = prioOf(x[1]); rest = rest.slice(0, x.index); }
    if ((x = rest.match(/\s@(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}:\d{2})?(?:-(\d{1,2}:\d{2}))?)?$/)) && validDate(x[1]) && (!x[2] || validTime(x[2])) && (!x[3] || validTime(x[3]))) { due = x[1]; time = x[2] ? clock(x[2]) : null; end = x[3] && (!time || clock(x[3]) > time) ? clock(x[3]) : null; rest = rest.slice(0, x.index); }
    return { title: rest.trim().slice(0, 500), due, time, end, prio, repeat, done: /x/i.test(m[1] || '') };
  }).filter(t => t.title);
}

/* ----- files ----- */
export const fileName = s => (s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/[. ]+$/, '').trim().slice(0, 100) || 'Untitled');
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
export function zip(files) { // plain, uncompressed zip with UTF-8 names
  const enc = new TextEncoder(), parts = [], dir = []; let offset = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(text);
    let crc = ~0; for (const b of d) crc = CRC[(crc ^ b) & 255] ^ (crc >>> 8); crc = ~crc >>> 0;
    const head = (sig, extra) => {
      const v = new DataView(new ArrayBuffer(extra ? 46 : 30)); let o = 0;
      const u16 = x => { v.setUint16(o, x, true); o += 2; }, u32 = x => { v.setUint32(o, x, true); o += 4; };
      u32(sig); if (extra) u16(20); u16(20); u16(0x800); u16(0); u16(0); u16(0x21); u32(crc); u32(d.length); u32(d.length); u16(n.length); u16(0);
      if (extra) { u16(0); u16(0); u16(0); u32(0); u32(offset); }
      return new Uint8Array(v.buffer);
    };
    dir.push(head(0x02014b50, true), n); const local = head(0x04034b50);
    parts.push(local, n, d); offset += local.length + n.length + d.length;
  }
  const size = dir.reduce((s, x) => s + x.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...dir, new Uint8Array(e.buffer)], { type: 'application/zip' });
}
export function download(name, blob) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

/* ----- AI answers (built as elements from text, so an answer can't inject HTML) ----- */
export const PLAN = /```(?:plan|json)\s*\n(?=\s*\[\s*\{\s*"title")([\s\S]*?)(?:```|$)/;
export function offered(text) {
  const m = (text || '').match(PLAN); if (!m) return [];
  try { return JSON.parse(m[1]).filter(t => t && typeof t.title === 'string' && t.title.trim()).map(t => ({ title: t.title.trim().slice(0, 500), due: validDate(t.due || '') ? t.due : null, time: validDate(t.due || '') && validTime(t.time || '') ? clock(t.time) : null })); } catch { return []; }
}
function inline(node, text) {
  for (const part of text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s](?:[^*]*[^*\s])?\*)/)) {
    if (/^\*[^*]+\*$/.test(part)) node.append(el('em', { textContent: part.slice(1, -1) }));
    else if (/^`.+`$/.test(part)) node.append(el('code', { textContent: part.slice(1, -1) }));
    else if (/^\*\*.+\*\*$/.test(part)) node.append(el('strong', { textContent: part.slice(2, -2) }));
    else node.append(part);
  }
  return node;
}
export function markdown(box, text) {
  let list = null, para = null; const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]; let m;
    if (/^\s*```/.test(line)) {
      const code = []; while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      box.append(el('pre', {}, el('code', { textContent: code.join('\n') }))); list = para = null;
    } else if (!line.trim()) para = null;
    else if ((m = line.match(/^#{1,6}\s+(.*)/))) { box.append(inline(el('h4'), m[1])); list = para = null; }
    else if ((m = line.match(/^\s*(?:([-*])|(\d+)[.)])\s+(.*)/))) {
      const tag = m[1] ? 'UL' : 'OL';
      if (!list || list.tagName !== tag) { list = el(tag); if (m[2]) list.start = +m[2]; box.append(list); }
      list.append(inline(el('li'), m[3])); para = null;
    } else if (para) { para.append(el('br')); inline(para, line); }
    else { para = inline(el('p'), line); box.append(para); list = null; }
  }
}
