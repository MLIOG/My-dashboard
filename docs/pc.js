// Control your PC from your phone. Only a fixed list of actions exists; the PC program maps each one to a command.
// The phone leaves a short-lived request; the dashboard open on the PC carries it out.
import { state, bus, all, get, save, remove, pref } from './core.js';
import { el, attempt, toast } from './util.js';
import { btn, hint, head, icon, confirmBox, appNote } from './ui.js';
import { onPC } from './ai.js';

export const ACTIONS = {
  playpause: ['play', 'Play or pause'], prev: ['prev', 'Previous track'], next: ['next', 'Next track'],
  voldown: ['voldown', 'Volume down'], volup: ['volup', 'Volume up'], mute: ['mute', 'Mute'],
  screenoff: ['moon', 'Screen off'], lock: ['lock', 'Lock'], sleep: ['moon', 'Sleep'],
  shutdown: ['power', 'Shut down in 1 minute'], cancel: ['close', 'Cancel shut down']
};
const ASK = { sleep: 'Put your PC to sleep? Open programs stay as they are.', shutdown: 'Shut down your PC in 1 minute? Anything unsaved there may be lost. You can cancel within that minute.' };
const LIFE = 45000;
export const allowed = () => onPC && pref.get('pcControl', false); // off until turned on, on the PC itself
const there = () => Date.now() - (get('pcstate')?.updated || 0) < 420000 && get('pcstate')?.on;

async function run(action) {
  let r; try { r = await fetch('/pc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }); } catch { throw new Error('The dashboard program isn’t running. Start it again.'); }
  if (r.status === 404) throw new Error('Restart the dashboard program to control this PC.');
  const d = await r.json(); if (!r.ok) throw new Error(d.error);
}
/* ----- on the PC ----- */
let isHost = false, release = null, beat = 0;
async function serve() {
  if (!isHost || !state.key || !state.ready) return;
  if (Date.now() - beat > 180000 || (get('pcstate')?.on ?? null) !== allowed()) { beat = Date.now(); save({ id: 'pcstate', type: 'pcstate', on: allowed() }).catch(() => {}); }
  for (const c of all('pccmd').sort((a, b) => a.created - b.created)) {
    await remove(c.id);
    if (allowed() && ACTIONS[c.action] && Math.abs(Date.now() - c.created) < LIFE) await run(c.action).catch(() => {}); // an old request is never carried out later
  }
}
let serving = Promise.resolve();
bus.addEventListener('change', () => { serving = serving.then(serve).catch(() => {}); });
setInterval(() => { serving = serving.then(serve).catch(() => {}); }, 60000);
bus.addEventListener('gate', () => {
  if (!state.key) { release?.(); return; }
  if (onPC && !release) { const stop = new AbortController(); release = () => stop.abort(); navigator.locks.request('dashboard-pc', { signal: stop.signal }, () => new Promise(done => { isHost = true; release = done; serve(); })).catch(() => {}).finally(() => { isHost = false; release = null; }); }
});
export async function setAllowed(on) { pref.set('pcControl', on); beat = 0; await serve(); }

/* ----- the page ----- */
async function send(action) {
  if (onPC) { if (!allowed()) throw new Error('Turn on phone control in Settings first.'); await run(action); return toast(`${ACTIONS[action][1]}: done`); }
  if (!there()) throw new Error('Your PC isn’t connected. Open and unlock the dashboard there, with phone control turned on.');
  const c = await save({ type: 'pccmd', action });
  const end = Date.now() + LIFE;
  await new Promise(done => { const t = setInterval(async () => { if (!get(c.id)) { clearInterval(t); toast(`${ACTIONS[action][1]}: sent`); return done(); } if (Date.now() > end || !state.key) { clearInterval(t); await remove(c.id).catch(() => {}); toast('Your PC didn’t answer, so nothing happened.'); done(); } }, 400); });
}
export function pcView(root) {
  const note = el('p', { className: 'hint', role: 'status' }), grid = el('div', { className: 'pcgrid' });
  const button = a => { const [ic, label] = ACTIONS[a]; return el('button', { type: 'button', className: 'device pcbtn', onclick: attempt(() => (ASK[a] ? confirmBox(label, ASK[a], label, () => send(a)) : send(a))) }, icon(ic), el('b', { textContent: label })); };
  const group = (name, keys) => el('section', { className: 'group' }, el('h3', { textContent: name }), el('div', { className: 'devices' }, keys.map(button)));
  root.append(head('My PC'), note, appNote('Controlling your PC') || '', grid);
  function update() {
    note.textContent = onPC ? (allowed() ? 'Phone control is on for this PC.' : 'Phone control is off. Turn it on in Settings, under Connections.') : there() ? 'Your PC is connected.' : 'Your PC isn’t connected. Open and unlock the dashboard on it, with phone control turned on.';
    grid.replaceChildren(group('Music and sound', ['playpause', 'prev', 'next', 'voldown', 'volup', 'mute']), group('Screen and power', ['screenoff', 'lock', 'sleep', 'shutdown', 'cancel']));
  }
  update(); return update;
}
export { hint };
