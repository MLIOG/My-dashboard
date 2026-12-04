// Small building blocks shared by every page.
import { state, bus, all, save, remove, beforeLock } from './core.js';
import { el, toast, attempt } from './util.js';

const PATHS = {
  today: 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  week: 'M4 5h16v15H4zM4 9h16M9 9v11M15 9v11', plan: 'M4 6l1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17M11 6h9M11 12h9M11 18h9',
  board: 'M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z', calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', note: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5',
  folder: 'M3 6h7l2 2h9v11H3z', finance: 'M3 7h18v12H3zM3 11h18M16 15h2', lists: 'M12 4l2.4 5 5.6.8-4 3.9.9 5.6L12 16.700l-4.900 2.600.9-5.600-4-3.900 5.600-.8z',
  ask: 'M4 5h16v11H9l-5 4z', tag: 'M4 4h8l8 8-8 8-8-8zM8 8h.01', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4.500v5M6.500 14.500v5', lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM16 16l4.500 4.500', plus: 'M12 5v14M5 12h14', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', menu: 'M4 7h16M4 12h16M4 17h16', panel: 'M4 5h16v14H4zM15 5v14', close: 'M6 6l12 12M18 6 6 18', music: 'M9 18V6l11-2v12M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3ZM20 16a3 3 0 1 1-3-3 3 3 0 0 1 3 3Z', bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.500 10.900c.6.5.9 1.200.9 2.100h5.200c0-.9.3-1.600.9-2.100A6 6 0 0 0 12 3Z', power: 'M12 4v8M7 7a7 7 0 1 0 10 0', prev: 'M18 6 9 12l9 6zM6 6v12', next: 'm6 6 9 6-9 6zM18 6v12', play: 'M8 5l11 7-11 7z', pause: 'M8 5v14M16 5v14', shuffle: 'M4 7h3l9 10h4M4 17h3l3-3.300M13 10.300 16 7h4M18 5l2 2-2 2M18 15l2 2-2 2',
  cloud: 'M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.500 4.300 4.300 0 0 0 7 18Z', cloudsun: 'M8 5V3M3.500 7.500l1.400.9M13 6.500l1-1.400M5 12a4 4 0 0 1 6-4.500M9 19h8a3.500 3.500 0 0 0 .4-7A5 5 0 0 0 8 12.600 3.300 3.300 0 0 0 9 19Z', rain: 'M7 15h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 6.500 4.300 4.300 0 0 0 7 15ZM8 18l-1 3M12.500 18l-1 3M17 18l-1 3', snow: 'M7 15h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 6.500 4.300 4.300 0 0 0 7 15ZM8 19h.01M12 21h.01M16 19h.01', storm: 'M7 15h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 6.500 4.300 4.300 0 0 0 7 15ZM13 12l-3 5h4l-3 5', fog: 'M5 8h14M3 12h18M6 16h12M9 20h6', game: 'M7 8h10a5 5 0 0 1 4.700 6.600l-.5 1.500a2.300 2.300 0 0 1-4 .7L15.700 15H8.300l-1.500 1.800a2.300 2.300 0 0 1-4-.7l-.5-1.500A5 5 0 0 1 7 8ZM8 10.500v3M6.500 12h3M15.500 11h.01M17.500 13h.01', moon: 'M20 14.500A8 8 0 1 1 9.500 4 6.500 6.500 0 0 0 20 14.500Z', volup: 'M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6M18.500 6.500a7.500 7.500 0 0 1 0 11', voldown: 'M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6', mute: 'M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6', pc: 'M3 4h18v12H3zM8 20h8M12 16v4', bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4', send: 'M4 12 20 4l-7 16-2.500-6.500Z', up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', paw: 'M7.500 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM12 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM16.500 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM19 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM5 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM12 12c-3 0-5.500 3.500-5.500 5.500C6.500 19.500 8 21 10 21h4c2 0 3.500-1.500 3.500-3.500C17.500 15.500 15 12 12 12Z', home: 'M4 11l8-7 8 7v9H4zM10 20v-6h4v6', clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v5l3 2', pulse: 'M3 12h4l3-7 4 14 3-7h4', star: 'M12 4l2.400 5 5.600.8-4 3.900.9 5.600L12 16.700l-4.900 2.600.9-5.600-4-3.900 5.600-.8z'
};
const NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs, ...kids) { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; }
export const icon = name => svg('svg', { viewBox: '0 0 24 24', class: 'ic', 'aria-hidden': 'true' }, svg('path', { d: PATHS[name] }));
export const btn = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, className, onclick: attempt(onclick) });
export const iconBtn = (name, label, onclick, className = 'plain') => el('button', { type: 'button', className: className + ' iconbtn', ariaLabel: label, title: label, onclick: attempt(onclick) }, icon(name));
// Some things only work with the dashboard app running on a PC. Shown everywhere except in that app.
export const APP_URL = 'https://github.com/MLIOG/My-dashboard#desktop-app';
const inApp = ['localhost', '127.0.0.1'].includes(location.hostname);
export const appNote = (what = 'This') => (inApp ? null : el('p', { className: 'appnote' }, icon('pc'), el('span', {}, `${what} needs the dashboard app on a Windows PC. `, el('a', { href: APP_URL, target: '_blank', rel: 'noopener noreferrer', textContent: 'Get it on GitHub' }))));
export const timelineBtn = open => iconBtn('panel', 'Calendar and timeline', open, 'plain timelinebtn');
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
