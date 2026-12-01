// Small building blocks shared by every page.
import { state, bus, all, save, remove, beforeLock } from './core.js';
import { el, toast, attempt } from './util.js';

const PATHS = {
  today: 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  week: 'M4 5h16v15H4zM4 9h16M9 9v11M15 9v11', plan: 'M4 6l1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17M11 6h9M11 12h9M11 18h9',
  board: 'M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z', calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', note: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5',
  folder: 'M3 6h7l2 2h9v11H3z', finance: 'M3 7h18v12H3zM3 11h18M16 15h2', lists: 'M12 4l2.4 5 5.6.8-4 3.9.9 5.6L12 16.700l-4.900 2.600.9-5.600-4-3.900 5.600-.8z',
  ask: 'M4 5h16v11H9l-5 4z', tag: 'M4 4h8l8 8-8 8-8-8zM8 8h.01', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4.500v5M6.500 14.500v5', lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM16 16l4.500 4.500', plus: 'M12 5v14M5 12h14', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', menu: 'M4 7h16M4 12h16M4 17h16', panel: 'M4 5h16v14H4zM15 5v14', close: 'M6 6l12 12M18 6 6 18', star: 'M12 4l2.400 5 5.600.8-4 3.900.9 5.600L12 16.700l-4.900 2.600.9-5.600-4-3.900 5.600-.8z'
};
const NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs, ...kids) { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; }
export const icon = name => svg('svg', { viewBox: '0 0 24 24', class: 'ic', 'aria-hidden': 'true' }, svg('path', { d: PATHS[name] }));
export const btn = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, className, onclick: attempt(onclick) });
export const iconBtn = (name, label, onclick, className = 'plain') => el('button', { type: 'button', className: className + ' iconbtn', ariaLabel: label, title: label, onclick: attempt(onclick) }, icon(name));
export const hint = text => el('p', { className: 'hint', textContent: text });
export const head = (title, ...right) => el('div', { className: 'head' }, el('h1', { textContent: title }), el('div', { className: 'row' }, right));
export const choose = (label, options, value, onchange) => { const s = el('select', { ariaLabel: label }, options.map(([v, l]) => el('option', { value: v, textContent: l }))); s.value = String(value ?? ''); if (onchange) s.onchange = attempt(() => onchange(s.value)); return s; };
export const field = (label, node) => el('label', { className: 'field' }, el('span', { textContent: label }), node);

// Refill a container, but not while someone is typing inside it.
export function fill(node, make) {
  const a = document.activeElement;
  if (node.contains(a) && a.matches('input:not([type=checkbox]),textarea,select')) {
    if (!node.waiting) { node.waiting = true; node.addEventListener('focusout', () => setTimeout(() => { node.waiting = false; if (node.isConnected) fill(node, make); }, 0), { once: true }); }
    return;
  }
  const label = node.contains(a) ? a.getAttribute('aria-label') || a.textContent : null;
  node.replaceChildren(...[make()].flat(9).filter(Boolean));
  if (label) [...node.querySelectorAll('button,input')].find(b => (b.getAttribute('aria-label') || b.textContent) === label)?.focus({ preventScroll: true });
}
export function dialog(title, body, actions) {
  const d = el('dialog', { ariaLabel: title }, el('h2', { textContent: title }), body, el('div', { className: 'row end' }, actions(() => d.close())));
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal(); return d;
}
export const confirmBox = (title, text, label, action) => dialog(title, el('p', { textContent: text }), close => [btn('Cancel', close), btn(label, async () => { await action(); close(); }, 'danger')]);
bus.addEventListener('gate', () => { if (!state.key || state.screenLocked) document.querySelectorAll('dialog').forEach(d => d.close()); });

/* ----- unsaved text ----- */
export const flushers = new Set();
export const flushAll = () => Promise.allSettled([...flushers].map(f => f()));
beforeLock.push(flushAll);
addEventListener('pagehide', flushAll);
document.addEventListener('visibilitychange', () => { if (document.hidden) flushAll(); });
export const grow = ta => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 2 + 'px'; };

// Free text attached to a day or a week.
export function textDoc(type, date, placeholder, label) {
  const docs = () => all(type).filter(d => d.date === date).sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
  const read = () => docs().map(d => d.text).filter(Boolean).join('\n');
  const ta = el('textarea', { className: 'doc', value: read(), placeholder, ariaLabel: label, rows: 1 });
  let base = ta.value, dirty = false, timer;
  async function flush() {
    clearTimeout(timer); if (!dirty) return; dirty = false;
    const list = docs(), remote = read();
    if (remote !== base && remote && !ta.value.includes(remote)) { ta.value = remote + '\n' + ta.value; toast('This was also edited on another device. Both versions are kept.'); } // never drop the other device's text
    const p = save({ ...(list[0] || { type, date }), text: ta.value });
    for (const extra of list.slice(1)) remove(extra.id);
    base = read(); grow(ta); await p;
  }
  const safe = () => flush().catch(e => { dirty = true; toast(e.message); });
  ta.oninput = () => { dirty = true; grow(ta); clearTimeout(timer); timer = setTimeout(safe, 700); };
  flushers.add(safe); requestAnimationFrame(() => grow(ta));
  return { node: ta, update() { if (!dirty && read() !== ta.value) { ta.value = base = read(); grow(ta); } }, leave() { safe(); flushers.delete(safe); } };
}
