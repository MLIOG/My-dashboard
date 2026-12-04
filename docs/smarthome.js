// Lights, plugs and other on/off things, through Home Assistant.
// The PC program talks to it on the home network. A phone leaves a short-lived request for the PC.
import { state, bus, all, get, save, remove, pref, uid } from './core.js';
import { el, attempt, toast } from './util.js';
import { btn, hint, head, dialog, field, fill, icon, appNote } from './ui.js';
import { onPC } from './ai.js';

export const DOMAINS = { light: 'Lights', switch: 'Plugs and switches', fan: 'Fans', media_player: 'TVs and speakers', humidifier: 'Humidifiers', input_boolean: 'Toggles', scene: 'Scenes', script: 'Scripts' };
const VALID = new RegExp(`^(${Object.keys(DOMAINS).join('|')})\\.[a-z0-9_]{1,100}$`), LIFE = 45000;
const domain = id => id.split('.')[0], oneWay = id => ['scene', 'script'].includes(domain(id));
export const home = () => { const h = get('smarthome'); return h?.url && h.token ? h : null; };
const cloud = u => /^https:\/\/[a-z0-9-]+\.ui\.nabu\.casa$/i.test(u);
const direct = h => onPC || cloud(h.url);
export function cleanUrl(s) {
  let u; try { u = new URL(/^https?:\/\//i.test(s.trim()) ? s.trim() : 'http://' + s.trim()); } catch { throw new Error('That address is not valid. Try http://homeassistant.local:8123'); }
  if (u.username || u.password) throw new Error('Leave any name or password out of the address.');
  return u.origin;
}
async function viaPC(h, what, entity) {
  let r; try { r = await fetch('/home', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: h.url, token: h.token, what, entity }) }); } catch { throw new Error('The dashboard program isn’t running. Start it again.'); }
  if (r.status === 404) throw new Error('Restart the dashboard program to use smart home.');
  const d = await r.json(); if (!r.ok) throw new Error(d.error); return d;
}
async function viaCloud(h, what, entity) {
  let r; try { r = await fetch(h.url + (what === 'states' ? '/api/states' : `/api/services/${domain(entity)}/turn_${what}`), { method: what === 'states' ? 'GET' : 'POST', headers: { Authorization: `Bearer ${h.token}`, ...(what !== 'states' && { 'Content-Type': 'application/json' }) }, body: what === 'states' ? undefined : JSON.stringify({ entity_id: entity }), credentials: 'omit', referrerPolicy: 'no-referrer' }); } catch { throw new Error('Could not reach Home Assistant. Check that it’s on and allows this site.'); }
  if (r.status === 401) throw new Error('Home Assistant did not accept the token.');
  if (!r.ok) throw new Error('Home Assistant could not do that.');
  return what === 'states' ? (await r.json()).filter(s => VALID.test(s.entity_id)).map(s => ({ id: s.entity_id, name: s.attributes?.friendly_name || s.entity_id, state: s.state })) : {};
}
const call = (h, what, entity) => { if (entity && !VALID.test(entity)) throw new Error('That device can’t be used here.'); return (cloud(h.url) ? viaCloud : viaPC)(h, what, entity); };

/* ----- what's on, shared with the phone ----- */
let live = {}, error = '', isHost = false, release = null, polling = false, savedAt = 0;
const shared = () => get('homestate');
const states = () => (home() && direct(home()) ? live : shared()?.states || {});
export const pcThere = () => Date.now() - (shared()?.updated || 0) < 420000;
async function poll() {
  const h = home(); if (!h || !direct(h) || polling || !state.key || !state.ready) return;
  polling = true;
  try {
    const list = await call(h, 'states'), pick = new Set((h.devices || []).map(d => d.id));
    live = Object.fromEntries(list.filter(s => pick.has(s.id)).map(s => [s.id, s.state])); error = '';
    if (hosting() && (JSON.stringify(live) !== JSON.stringify(shared()?.states) || Date.now() - savedAt > 180000)) { savedAt = Date.now(); await save({ id: 'homestate', type: 'homestate', states: live }); }
  } catch (e) { error = e.message; } finally { polling = false; }
  bus.dispatchEvent(new Event('home'));
}
/* ----- requests from the phone ----- */
const hosting = () => isHost && onPC && !!home() && pref.get('homePhone', true);
async function serve() {
  if (!hosting() || !state.key || !state.ready) return;
  for (const c of all('homecmd').sort((a, b) => a.created - b.created)) {
    const fresh = Math.abs(Date.now() - c.created) < LIFE; // an old request never switches anything later
    await remove(c.id);
    if (fresh && VALID.test(c.entity) && ['on', 'off'].includes(c.what) && home()?.devices?.some(d => d.id === c.entity)) { try { await call(home(), c.what, c.entity); } catch (e) { error = e.message; } setTimeout(poll, 700); }
  }
}
let serving = Promise.resolve();
bus.addEventListener('change', () => { serving = serving.then(serve).catch(() => {}); });
bus.addEventListener('gate', () => {
  if (!state.key) { release?.(); live = {}; return; }
  if (onPC && !release) { const stop = new AbortController(); release = () => stop.abort(); navigator.locks.request('dashboard-home', { signal: stop.signal }, () => new Promise(done => { isHost = true; release = done; poll(); })).catch(() => {}).finally(() => { isHost = false; release = null; }); }
  setTimeout(poll, 800);
});
setInterval(() => { if (!document.hidden || hosting()) poll(); }, 15000);

const waiting = new Map();
async function turn(entity, what) {
  const h = home();
  if (direct(h)) { await call(h, what, entity); if (!oneWay(entity)) live[entity] = what; setTimeout(poll, 900); bus.dispatchEvent(new Event('home')); return; }
  const id = uid(); waiting.set(entity, what); bus.dispatchEvent(new Event('home'));
  await save({ id, type: 'homecmd', entity, what });
  const end = Date.now() + LIFE, watch = setInterval(async () => {
    const done = oneWay(entity) ? !get(id) : shared()?.states?.[entity] === what;
    if (!done && Date.now() < end && state.key) return;
    clearInterval(watch); waiting.delete(entity); if (get(id)) await remove(id).catch(() => {});
    if (!done && state.key) toast('Your PC didn’t answer, so nothing was switched.');
    bus.dispatchEvent(new Event('home'));
  }, 500);
}
const STOP = new Set(['the', 'in', 'on', 'of', 'my', 'a', 'an', 'to', 'at', 'and', 'light', 'lights', 'lamp']);
export async function switchByName(name, what) {
  const h = home(); if (!h) throw new Error('Smart home isn’t connected.');
  const list = h.devices || [], n = name.toLowerCase().trim();
  let d = list.find(x => x.name.toLowerCase() === n || x.id === n);
  if (!d) {
    const words = n.split(/[^\p{L}\p{N}]+/u).filter(w => w && !STOP.has(w)), lightish = /\b(light|lights|lamp)\b/.test(n);
    const scored = list.map(x => [x, words.filter(w => x.name.toLowerCase().includes(w)).length + (lightish && domain(x.id) === 'light' ? 0.5 : 0)]).filter(s => s[1] >= 1 || (!words.length && s[1] > 0));
    const best = Math.max(0, ...scored.map(s => s[1])), top = scored.filter(s => s[1] === best);
    if (!top.length) throw new Error(`There’s no device called “${name}”.`);
    if (top.length > 1) throw new Error(`More than one device matches “${name}”: ${top.slice(0, 4).map(s => s[0].name).join(', ')}. Say which.`);
    d = top[0][0];
  }
  if (!direct(h) && !pcThere()) throw new Error('Your PC isn’t connected, so the smart home can’t be switched.');
  await turn(d.id, oneWay(d.id) ? 'on' : what);
  return oneWay(d.id) ? `Ran ${d.name}` : `Turned ${what} ${d.name}`;
}
export function smartView(root) {
  if (!home()) {
    root.append(head('Smart home'), hint('Turn your lights, plugs and more on and off.'), el('div', {}, btn('Connect Home Assistant', connectHome, 'primary')));
    return () => { if (home()) bus.dispatchEvent(new Event('reload')); };
  }
  const out = el('div'), note = el('p', { className: 'hint', role: 'status' });
  root.append(head('Smart home', btn('Choose devices', chooseDevices)), note, out);
  function update() {
    const h = home(); if (!h) return bus.dispatchEvent(new Event('reload'));
    note.textContent = direct(h) ? error : pcThere() ? 'Switched through your PC.' : 'Your PC isn’t connected. Open and unlock the dashboard there to use these.';
    note.className = direct(h) && error ? 'error' : 'hint';
    const st = states(), groups = {}; for (const d of h.devices || []) (groups[domain(d.id)] ??= []).push(d);
    fill(out, () => (h.devices?.length ? Object.keys(DOMAINS).filter(k => groups[k]).map(k => el('section', { className: 'group' }, el('h3', { textContent: DOMAINS[k] }), el('div', { className: 'devices' }, groups[k].map(d => {
      const s = st[d.id], wait = waiting.get(d.id), on = wait ? wait === 'on' : !!s && !['off', 'unavailable', 'unknown', 'standby'].includes(s), gone = !oneWay(d.id) && (!s || s === 'unavailable');
      const b = btn('', () => turn(d.id, oneWay(d.id) ? 'on' : on ? 'off' : 'on'), 'device' + (on && !oneWay(d.id) ? ' on' : '')); if (!oneWay(d.id)) b.setAttribute('aria-pressed', String(on));
      b.disabled = !!wait || gone; b.setAttribute('aria-label', d.name); b.append(icon(domain(d.id) === 'light' ? 'bulb' : 'power'), el('span', { className: 'grow' }, el('b', { textContent: d.name }), el('small', { textContent: wait ? 'Sending…' : oneWay(d.id) ? 'Run' : gone ? 'Not available' : on ? 'On' : 'Off' }))); return b;
    })))) : hint('Choose which devices to show here.')));
  }
  update(); poll(); bus.addEventListener('home', update); update.leave = () => bus.removeEventListener('home', update);
  return update;
}
const chooseDevices = attempt(async () => {
  const h = home(); if (!direct(h)) throw new Error('Choose devices from the dashboard on your PC.');
  const list = (await call(h, 'states')).sort((a, b) => a.name.localeCompare(b.name)), picked = new Map((h.devices || []).map(d => [d.id, d]));
  const search = el('input', { type: 'search', placeholder: 'Search devices', ariaLabel: 'Search devices' }), box = el('div', { className: 'picklist' });
  const draw = () => { const q = search.value.toLowerCase(), show = list.filter(d => (d.name + d.id).toLowerCase().includes(q)).slice(0, 200); box.replaceChildren(...show.map(d => el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: picked.has(d.id), onchange: e => { if (e.target.checked) picked.set(d.id, { id: d.id, name: d.name }); else picked.delete(d.id); } }), el('span', { className: 'grow' }, d.name, el('small', { textContent: DOMAINS[domain(d.id)] }))))); if (!show.length) box.append(hint('Home Assistant has no matching devices.')); };
  search.oninput = draw; draw();
  dialog('Choose devices', el('div', { className: 'stack' }, search, box), close => [btn('Cancel', close), btn('Save', async () => { await save({ ...home(), devices: [...picked.values()] }); close(); poll(); }, 'primary')]);
});
export const disconnectHome = async () => { for (const c of all('homecmd')) await remove(c.id); if (get('homestate')) await remove('homestate'); live = {}; await remove('smarthome'); };
export function connectHome() {
  const old = get('smarthome'), url = el('input', { type: 'text', value: old?.url || 'http://homeassistant.local:8123', ariaLabel: 'Address', autocomplete: 'off', spellcheck: false }), tok = el('input', { type: 'password', autocomplete: 'off', placeholder: old?.token ? 'Saved. Paste a new one to replace it' : 'Paste the token', ariaLabel: 'Token', maxLength: 600 });
  const out = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', textContent: text });
  const d = dialog('Connect Home Assistant', el('div', { className: 'stack' }, el('ol', { className: 'steps' }, el('li', {}, out('https://www.home-assistant.io/installation/', 'Install Home Assistant'), ' on something that stays on at home, and add your lights and plugs to it.'), el('li', {}, 'In it, open your profile, then Security, and create a long-lived access token.'), el('li', {}, onPC ? 'Enter its address and the token here.' : 'Set it up in the dashboard program on your PC. From here, only a Home Assistant Cloud address works (ending in ui.nabu.casa), and its CORS setting must allow this site.')), appNote('A Home Assistant at home') || '', field('Address', url), field('Token', tok), hint('The token is encrypted with your account and can control your home, so treat it like a password. Locks, alarms and garage doors are left out on purpose.')), close => [btn('Cancel', close), btn('Test and connect', async () => {
    const h = { url: cleanUrl(url.value), token: tok.value.trim() || (cleanUrl(url.value) === old?.url ? old.token : '') };
    if (!h.token) throw new Error('Paste the token.'); if (/\s/.test(h.token)) throw new Error('That token has spaces in it. Copy it again.');
    if (!direct(h)) throw new Error('Connect this one from the dashboard program on your PC.');
    const list = await call(h, 'states'); await save({ id: 'smarthome', type: 'smarthome', devices: old?.url === h.url ? old.devices || [] : [], ...h }); close(); toast(`Connected. ${list.length} device${list.length === 1 ? '' : 's'} found.`); if (list.length) chooseDevices();
  }, 'primary')]);
  d.classList.add('wide'); return d;
}
