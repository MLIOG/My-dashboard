// Everything before the dashboard opens: sign in, verify, create passphrase, unlock.
import * as C from './crypto.js';
import { state, emit, open, lock, pref } from './core.js';
import { el, download, toast } from './util.js';
import { remember, recall, forget } from './remember.js';

const box = () => document.getElementById('gate');
let mode = 'login', run = 0;

function form(title, intro, fields, submit, onSubmit, ...extra) {
  const err = el('p', { className: 'error', role: 'alert' });
  const btn = el('button', { className: 'primary wide', textContent: submit });
  const f = el('form', { onsubmit: async e => {
    e.preventDefault(); err.textContent = ''; btn.disabled = true; const label = btn.textContent; btn.textContent = 'Working…';
    try { await onSubmit(f); } catch (x) { err.textContent = x.message; } finally { btn.disabled = false; btn.textContent = label; }
  } }, fields, err, btn);
  const show = el('div', { className: 'card' }, el('h1', { textContent: title }), intro && el('p', { className: 'soft', textContent: intro }), f, ...extra);
  box().replaceChildren(show);
  f.querySelector('input')?.focus();
  return { err };
}
const field = (id, label, type, autocomplete, more = {}) => el('label', { className: 'field', for: id }, el('span', { textContent: label }), el('input', { id, name: id, type, autocomplete, required: true, ...more }));
const check = (id, label, checked) => el('label', { className: 'check' }, el('input', { id, type: 'checkbox', checked }), el('span', { textContent: label }));
const link = (text, onclick) => el('button', { type: 'button', className: 'plain', textContent: text, onclick });
const val = id => document.getElementById(id).value;

function login() {
  const { store } = state, err = () => box().querySelector('.error');
  const keep = () => { const on = document.getElementById('keep').checked; pref.set('stay', on); return on; };
  if (mode === 'login') {
    form('Sign in', null, [
      el('button', { type: 'button', className: 'wide', textContent: 'Continue with Google', onclick: async () => { err().textContent = ''; try { await store.signInGoogle(keep()); } catch (e) { err().textContent = e.message; } } }),
      el('p', { className: 'or', textContent: 'or use email' }),
      field('email', 'Email', 'email', 'username'), field('pw', 'Password', 'password', 'current-password'),
      check('keep', 'Stay signed in on this device', pref.get('stay', false))
    ], 'Sign in', async () => { await store.signInEmail(val('email').trim(), val('pw'), keep()); },
    el('div', { className: 'links' }, link('Create account', () => { mode = 'signup'; login(); }), link('Forgot password', () => { mode = 'reset'; login(); })));
    box().querySelector('button.wide').focus();
  } else if (mode === 'signup') {
    form('Create account', 'This password signs you in. Next you’ll choose a separate passphrase that encrypts your data.', [
      field('email', 'Email', 'email', 'username'), field('pw', 'Password, 12 characters or more', 'password', 'new-password', { minLength: 12 }), field('pw2', 'Repeat password', 'password', 'new-password')
    ], 'Create account', async () => {
      if (val('pw').length < 12) throw new Error('Use at least 12 characters.');
      if (val('pw') !== val('pw2')) throw new Error('The passwords don’t match.');
      await store.signUp(val('email').trim(), val('pw'), false); mode = 'login';
    }, el('div', { className: 'links' }, link('Back to sign in', () => { mode = 'login'; login(); })));
  } else {
    form('Reset password', null, [field('email', 'Email', 'email', 'username')], 'Send reset link', async () => {
      await store.resetPassword(val('email').trim());
      err().className = 'soft error'; err().textContent = 'If that email has an account, a reset link is on its way.';
    }, el('div', { className: 'links' }, link('Back to sign in', () => { mode = 'login'; login(); })));
  }
}
function verify() {
  const { err } = form('Check your email', `Open the link sent to ${state.user.email}, then continue.`, [], 'I’ve opened the link', async () => {
    const u = await state.store.reloadUser();
    if (!u.verified) throw new Error('Not verified yet. Open the link in the email first.');
    state.user = u; gate();
  }, el('div', { className: 'links' }, link('Send again', async () => { try { await state.store.sendVerify(); err.textContent = 'Sent.'; } catch (e) { err.textContent = e.message; } }), link('Sign out', signOut)));
}
export function newPass(prefix = 'np') {
  return [field(prefix, 'Passphrase, 14 characters or more', 'password', 'new-password', { minLength: 14 }), field(prefix + '2', 'Repeat passphrase', 'password', 'new-password')];
}
export function readPass(prefix = 'np') {
  const p = val(prefix);
  if (p.length < 14) throw new Error('Use at least 14 characters. Four or five unrelated words work well.');
  if (new Set(p.toLowerCase()).size < 6) throw new Error('That is too easy to guess. Use several unrelated words.');
  if (p !== val(prefix + '2')) throw new Error('The passphrases don’t match.');
  return p;
}
export function showRecovery(code, done) {
  const sure = el('input', { type: 'checkbox', id: 'sure', required: true });
  form('Save your recovery code', 'This is the only way back in if you forget your passphrase. Nobody else can recover it, and it’s shown once. Keep it on paper or in a password manager.', [
    el('p', { className: 'code', textContent: code }),
    el('div', { className: 'links' },
      link('Copy', async e => { try { await navigator.clipboard.writeText(code); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Select and copy it'; } }),
      link('Save as file', () => download('dashboard-recovery-code.txt', new Blob([code + '\n'], { type: 'text/plain' })))),
    el('label', { className: 'check' }, sure, el('span', { textContent: 'I’ve saved the code' }))
  ], 'Continue', async () => done());
}
// The browser keeps the key only if asked to.
export async function setStay(on, login = true) {
  pref.set('stay', on);
  if (on) { await state.store.stay?.(true); await remember(state.user.uid, state.vault, state.key); } else { await forget(state.user.uid); if (login) await state.store.stay?.(false); } // unlocking without the tick leaves the sign-in as it was
  state.stay = on;
}
const stayBox = () => [check('stay', 'Stay signed in on this device', pref.get('stay', false)), el('p', { className: 'hint', textContent: 'For up to 30 days between visits. Anyone who can use this browser could open your dashboard, so use it only on your own device.' })];
const wantsStay = () => document.getElementById('stay')?.checked || false;
async function enter(key, stay = false) {
  await open(key);
  try { await setStay(stay, false); } catch (e) { toast(e.message); }
  emit('gate');
}
function create() {
  form('Choose a passphrase', 'It encrypts everything before it leaves this device, so use something different from any password. Four or five unrelated words work well.', [...newPass(), ...stayBox()], 'Create', async () => {
    const pass = readPass(), stay = wantsStay(); const v = await C.createVault(pass);
    await state.store.createVault(v.vault); state.vault = v.vault;
    showRecovery(v.recovery, () => enter(v.key, stay));
  }, state.store.mode === 'firebase' && el('div', { className: 'links' }, link('Sign out', signOut)));
}
function unlock() {
  form('Unlock', state.screenLocked ? 'Still answering questions from your phone.' : state.user.email, [field('pass', 'Passphrase', 'password', 'current-password'), ...stayBox()], 'Unlock', async () => {
    const secret = { passphrase: val('pass') };
    if (state.screenLocked) { await C.openRaw(state.vault, secret); state.screenLocked = false; await setStay(wantsStay(), false).catch(e => toast(e.message)); emit('gate'); return; }
    await enter(await C.openVault(state.vault, secret), wantsStay());
  }, el('div', { className: 'links' }, link('Use recovery code', recover), state.store.mode === 'firebase' && link('Sign out', signOut)));
}
function recover() {
  form('Use recovery code', 'Enter the code, then choose a new passphrase.', [field('code', 'Recovery code', 'text', 'off', { spellcheck: false }), ...newPass()], 'Unlock', async () => {
    const pass = readPass(), raw = await C.openRaw(state.vault, { recovery: val('code') });
    const vault = await C.withNewPassphrase(state.vault, raw, pass);
    await state.store.updateVault(vault); state.vault = vault;
    await enter(await C.openVault(vault, { passphrase: pass }));
  }, el('div', { className: 'links' }, link('Back', unlock), link('Lost both', startOver)));
}
function startOver() {
  form('Erase and start over', 'Without the passphrase or recovery code, the saved data can’t be read by anyone. This permanently deletes it so you can begin again.', [field('del', 'Type DELETE to confirm', 'text', 'off')], 'Delete everything', async () => {
    if (val('del') !== 'DELETE') throw new Error('Type DELETE in capitals.');
    await state.store.clear();
    let vault; const step2 = () => form('Choose a new passphrase', null, newPass(), 'Create', async () => {
      const v = await C.createVault(readPass()); vault = v.vault;
      await state.store.updateVault(vault); state.vault = vault; showRecovery(v.recovery, () => enter(v.key));
    });
    step2();
  }, el('div', { className: 'links' }, link('Cancel', unlock)));
}
export async function signOut() {
  await lock(true);
  if (state.store.mode === 'firebase') { await state.store.signOut(); location.reload(); } else gate();
}
export async function gate() {
  const mine = ++run, app = document.getElementById('app');
  const opened = state.key && state.ready && !state.screenLocked && state.user;
  app.hidden = !opened; box().hidden = !!opened;
  if (opened) { box().replaceChildren(); return; }
  if (!state.user) return login();
  if (!state.user.verified) return verify();
  if (state.screenLocked) return unlock();
  box().replaceChildren(el('p', { className: 'soft', textContent: 'Opening…' }));
  try {
    const vault = await state.store.getVault();
    if (mine !== run) return;
    state.vault = vault;
    const kept = vault && await recall(state.user.uid, vault);
    if (mine !== run) return;
    if (kept) { state.stay = true; await open(kept); emit('gate'); return; }
    if (vault) unlock(); else create();
  } catch (e) {
    if (mine === run) form('Can’t open your account', e.message, [], 'Try again', async () => gate(), el('div', { className: 'links' }, state.store.mode === 'firebase' && link('Sign out', signOut)));
  }
}
