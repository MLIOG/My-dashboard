import * as C from './crypto.js';
import { state, bus, all, get, save, settings, setSetting, pref, lock } from './core.js';
import { el, toast, attempt, today, planText, parsePlan, fileName, zip, download } from './util.js';
import { btn, hint, icon, dialog, fill, choose } from './ui.js';
import { go } from './nav.js';
import { forget } from './remember.js';
import { menu, saveMenu, defaultMenu, addDialog, barDialog } from './sidebar.js';
import { ai, conn, online, canHost, pcSeen, setHosting, statusLine, disconnect, onPC } from './ai.js';
import { connectDialog } from './connect.js';
import { PROVIDERS } from './providers.js';
import { spotify, connectSpotify, disconnectSpotify } from './spotify.js';
import { place, weatherDialog, clearWeather } from './weather.js';
import { steam, connectSteam, disconnectSteam } from './games.js';
import { allowed as pcAllowed, setAllowed } from './pc.js';
import { feeds, calendarDialog, disconnectCalendars } from './gcal.js';
import { reminders, remindDialog } from './remind.js';
import { anilist, trakt, anilistDialog, traktDialog, disconnect as unlinkMedia } from './media.js';
import { home as smart, connectHome, disconnectHome } from './smarthome.js';
import { newPass, readPass, signOut, setStay } from './gates.js';
import { addTask } from './tasks.js';
import { addNote, freeTitle } from './notes.js';
import { financeCsv } from './finance.js';
import { withGames, statusName } from './listdata.js';

function exportFiles() {
  const used = new Set(), uniq = n => { let x = n, i = 2; while (used.has(x.toLowerCase())) x = n.replace(/\.txt$/, ` (${i++}).txt`); used.add(x.toLowerCase()); return x; };
  const files = [['PLAN.txt', planText(all('task')) + '\n'], ...all('note').map(n => [uniq(`notes/${n.folder ? fileName(n.folder) + '/' : ''}${fileName(n.title)}.txt`), n.body]), ...all('question').filter(q => q.answer).map(q => [uniq(`questions/${fileName(q.text.split('\n')[0].slice(0, 60))}.txt`), `${q.text}\n\n${q.answer}\n`]),
    ...['day', 'week'].flatMap(k => all(k).filter(d => d.text).map(d => [uniq(`${k}s/${d.date}.txt`), d.text])), ...withGames().map(l => [l, all('entry').filter(e => e.list === l.key)]).filter(x => x[1].length).map(([l, es]) => [uniq(`collections/${fileName(l.name)}.txt`), es.map(e => `${e.title}${e.year ? ` (${e.year})` : ''}, ${statusName(l, e.status)}${e.rating ? `, ${e.rating}/5` : ''}${e.fav ? ', favourite' : ''}${e.desc ? `\n  ${e.desc.replace(/\n/g, '\n  ')}${e.source ? ` (${e.source.name})` : ''}` : ''}${e.note ? `\n  ${e.note.replace(/\n/g, '\n  ')}` : ''}`).join('\n') + '\n'])];
  if (all('tx').length) files.push(['finance.csv', '﻿' + financeCsv()]);
  download(`dashboard-${today()}.zip`, zip(files));
}
async function backup() {
  const items = [];
  for (const { id, ...body } of state.items.values()) items.push({ id, ...await C.encryptItem(state.key, 'backup', id, body) });
  download(`dashboard-backup-${today()}.json`, new Blob([JSON.stringify({ dashboardBackup: 1, vault: state.vault, items })], { type: 'application/json' }));
}
async function restore(data, secret) {
  const key = await C.openVault(data.vault, secret), list = []; let n = 0;
  for (const { id, ...b } of data.items) list.push({ ...await C.decryptItem(key, 'backup', id, b), id });
  for (const x of list) { const have = get(x.id); if (x.type === 'presence' || (have && have.updated >= x.updated)) continue; if (x.type === 'note') x.title = freeTitle(x.title, x.id); if (x.status === 'answering' || x.status === 'pending') x.status = 'stopped'; await save(x, true); n++; }
  toast(`Restored ${n} item${n === 1 ? '' : 's'}`);
}
function askRestore(data) {
  if (data.dashboardBackup !== 1) throw new Error('That is not a dashboard backup.');
  const i = el('input', { type: 'password', autocomplete: 'off', ariaLabel: 'Passphrase or recovery code of the backup', placeholder: 'Passphrase or recovery code' });
  dialog('Restore backup', el('div', { className: 'stack' }, hint('Enter the passphrase this backup was made with. Newer versions already here are kept.'), i), close => [btn('Cancel', close), btn('Restore', async () => {
    let secret = { passphrase: i.value };
    try { await C.openRaw(data.vault, secret); } catch { secret = { recovery: i.value }; try { await C.openRaw(data.vault, secret); } catch { throw new Error('That passphrase or recovery code doesn’t open this backup.'); } }
    await restore(data, secret); close();
  }, 'primary')]);
}
async function importFiles(files) {
  let n = 0;
  for (const f of files) {
    if (/\.json$/i.test(f.name)) { let data; try { data = JSON.parse(await f.text()); } catch { throw new Error(`${f.name} is not a dashboard backup.`); } return askRestore(data); }
    if (f.size > 500000) { toast(`${f.name} is too big to import.`); continue; }
    const text = await f.text();
    if (f.name.toLowerCase() === 'plan.txt') { for (const t of parsePlan(text)) if (!all('task').some(x => x.title === t.title && x.due === t.due)) { await addTask(t); n++; } } else { await addNote(f.name.replace(/\.[^.]+$/, ''), text); n++; }
  }
  if (n) toast(`Imported ${n} item${n === 1 ? '' : 's'}`);
}
const ACCENTS = [['ember', 'Ember'], ['rose', 'Rose'], ['violet', 'Violet'], ['blue', 'Blue'], ['teal', 'Teal'], ['green', 'Green']];
async function deleteAccount() {
  const fb = state.store.mode === 'firebase', ways = state.user.providers || [], typed = el('input', { type: 'text', ariaLabel: 'Type DELETE', placeholder: 'Type DELETE', autocomplete: 'off' });
  const pw = fb && ways.includes('password') ? el('input', { type: 'password', autocomplete: 'current-password', ariaLabel: 'Your password', placeholder: ways.includes('google.com') ? 'Your password, or leave empty to use Google' : 'Your password' }) : null;
  dialog('Delete account', el('div', { className: 'stack' }, el('p', { textContent: 'This permanently erases everything:' }), el('ul', { className: 'steps' }, el('li', { textContent: 'Your notes, plan, finances, collections, games and questions' }), el('li', { textContent: 'Saved connections and their keys' }), el('li', { textContent: 'Your passphrase and recovery code setup' }), fb && el('li', { textContent: 'Your login, ' + state.user.email })),
    hint('It can’t be undone. Download an encrypted backup first if you might want it back. Spotify and Steam keep their own settings; remove your app there too if you like.'), pw, fb && !pw && hint('You’ll confirm with Google.'), typed),
  close => [btn('Cancel', close), btn('Delete account', async () => {
    if (typed.value !== 'DELETE') throw new Error('Type DELETE in capitals.');
    if (pw && !pw.value && !ways.includes('google.com')) throw new Error('Enter your password.');
    if (fb) await state.store.confirmIdentity(pw?.value || '');
    const uid = state.user.uid;
    await state.store.deleteAccount();
    await forget(uid);
    for (const name of ['dashboard-share', 'dashboard-device', ...(fb ? [] : ['dashboard'])]) indexedDB.deleteDatabase(name);
    try { Object.keys(localStorage).filter(k => k.startsWith('dash-')).forEach(k => localStorage.removeItem(k)); sessionStorage.clear(); } catch { /* storage blocked */ }
    close(); location.replace(location.pathname);
  }, 'danger')]);
}
export function settingsView(root) {
  const fb = state.store.mode === 'firebase', refreshers = [], live = fn => { refreshers.push(fn); return fn; };
  const passBox = (title, extra, done) => { const cur = el('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Current passphrase', ariaLabel: 'Current passphrase' }); dialog(title, el('div', { className: 'stack' }, cur, extra), close => [btn('Cancel', close), btn(title, async () => { await done(await C.openRaw(state.vault, { passphrase: cur.value })); close(); }, 'primary')]); };
  const file = el('input', { type: 'file', multiple: true, accept: '.txt,.md,.json', hidden: true, onchange: attempt(async () => { const f = [...file.files]; file.value = ''; await importFiles(f); }) });
  const card = (ic, title, about, ...kids) => el('section', { className: 'scard' }, el('header', { className: 'scardhead' }, el('span', { className: 'badge' }, icon(ic)), el('div', {}, el('h2', { textContent: title }), el('p', { className: 'hint', textContent: about }))), kids);
  const row = (label, about, control) => el('div', { className: 'srow' }, el('div', { className: 'grow' }, el('b', { textContent: label }), about && el('small', { textContent: about })), control);
  const action = (ic, label, about, fn, cls = '') => el('button', { type: 'button', className: 'sact ' + cls, onclick: attempt(fn) }, el('span', { className: 'badge small' }, icon(ic)), el('span', { className: 'grow' }, el('b', { textContent: label }), el('small', { textContent: about })), icon('right'));
  function segmented(label, options, get, set) {
    const bs = options.map(([v, l]) => { const b = btn(l, async () => { const p = set(v); draw(); await p; }); b.value = v; return b; }), draw = live(() => bs.forEach(b => b.setAttribute('aria-pressed', String(b.value === String(get())))));
    draw(); return el('div', { className: 'seg', role: 'group', ariaLabel: label }, bs);
  }
  const s = () => settings();

  /* profile */
  const email = fb ? state.user.email || '' : '', stats = el('div', { className: 'stats' }), dot = el('span', { className: 'pulse' }), syncText = el('span');
  live(() => {
    stats.replaceChildren(...[['Notes', all('note').length], ['Open tasks', all('task').filter(t => !t.done).length], ['Done', all('task').filter(t => t.done).length], ['In collections', all('entry').length]].map(([l, n]) => el('div', {}, el('b', { textContent: n.toLocaleString() }), el('span', { textContent: l }))));
    const bad = state.saveError, off = fb && !navigator.onLine; dot.className = 'pulse' + (bad ? ' bad' : off ? ' off' : '');
    syncText.textContent = bad ? 'Not saved. ' + bad : off ? 'Offline, syncs later' : state.pending ? 'Saving…' : fb ? 'Encrypted and synced' : 'Encrypted, kept in this browser';
  })();
  const hero = el('section', { className: 'hero' }, el('div', { className: 'herotop' }, el('span', { className: 'avatar', textContent: (email[0] || 'D').toUpperCase() }), el('div', { className: 'grow' }, el('h1', { textContent: 'Settings' }), el('p', { textContent: email || 'This device' }), el('p', { className: 'status', role: 'status' }, dot, syncText)), el('div', { className: 'row' }, btn('Lock', () => lock()), fb && btn('Sign out', signOut))), stats);

  /* appearance */
  const themes = [['light', 'Light'], ['dark', 'Dark'], ['system', 'Match device']].map(([v, l]) => {
    const b = el('button', { type: 'button', className: 'themecard', onclick: attempt(async () => { const p = setSetting({ theme: v }); draw(); await p; }) }, el('span', { className: 'mock ' + v, ariaHidden: 'true' }, el('i'), el('span', {}, el('i'), el('i'), el('i'))), el('span', { textContent: l }));
    const draw = live(() => b.setAttribute('aria-pressed', String(s().theme === v))); draw(); return b;
  });
  const swatches = ACCENTS.map(([v, l]) => { const b = el('button', { type: 'button', className: 'swatch sw-' + v, ariaLabel: l, title: l, onclick: attempt(async () => { const p = setSetting({ accent: v }); draw(); await p; }) }), draw = live(() => b.setAttribute('aria-pressed', String(s().accent === v))); draw(); return b; });

  /* menu */
  const menuInfo = el('p', { className: 'hint' });
  live(() => { const m = menu(), f = m.filter(x => x.folder !== undefined), n = m.length - f.length + f.reduce((a, x) => a + x.items.length, 0); menuInfo.textContent = n || f.length ? `${n} page${n === 1 ? '' : 's'} and ${f.length} folder${f.length === 1 ? '' : 's'} in your menu.` : 'Your menu is empty.'; })();
  const setMenu = async (m, text) => { const before = menu(); await saveMenu(m); toast(text, 'Undo', attempt(() => saveMenu(before))); };

  /* account */
  const methods = el('div', { className: 'stack tight' });
  const drawMethods = () => {
    const p = state.user.providers || [];
    methods.replaceChildren(...(fb ? [
      row('Google', p.includes('google.com') ? 'Connected' : 'Not connected', p.includes('google.com') ? el('span', { className: 'pill', textContent: 'On' }) : btn('Connect', async () => { state.user = await state.store.linkGoogle(); toast('Google sign-in added'); drawMethods(); })),
      row('Email and password', p.includes('password') ? 'Set' : 'Not set', p.includes('password') ? el('span', { className: 'pill', textContent: 'On' }) : btn('Add a password', () => { const a = el('input', { type: 'password', autocomplete: 'new-password', placeholder: 'New password, 12 characters or more', ariaLabel: 'New password' }); dialog('Add a password', a, close => [btn('Cancel', close), btn('Add', async () => { if (a.value.length < 12) throw new Error('Use at least 12 characters.'); state.user = await state.store.addPassword(a.value); toast('Password added'); close(); drawMethods(); }, 'primary')]); }))] : [hint('This data is kept only in this browser.')]));
  };
  drawMethods();

  const linkBox = el('div', { className: 'stack tight' });
  live(() => fill(linkBox, () => {
    const line = (name, on, about, open, off) => row(name, on ? 'Connected' : about, el('div', { className: 'row tight' }, btn(on ? 'Change' : 'Connect', open), on && btn('Disconnect', async () => { await off(); toast(name + ' disconnected'); }, 'plain')));
    const pcRow = onPC ? row('Phone control', 'Lets your phone play music, change the volume, lock, sleep or shut down this PC, while the dashboard is open here. Anyone who gets into your account could do the same.', el('input', { type: 'checkbox', className: 'switch', role: 'switch', ariaLabel: 'Phone control', checked: pcAllowed(), onchange: attempt(async e => { await setAllowed(e.target.checked); toast(e.target.checked ? 'Phone control is on' : 'Phone control is off'); }) })) : row('Phone control', 'Turn it on from the dashboard on your PC, then use My PC from the menu.', '');
    return [line('Calendar', feeds().length > 0, 'Google, Outlook or iCloud', calendarDialog, disconnectCalendars), line('Phone reminders', !!reminders(), 'Through the free ntfy app', remindDialog, () => setSetting({ remind: null })), pcRow, line('Weather', !!place(), 'Forecast and rain warnings', weatherDialog, clearWeather), line('Spotify', !!spotify(), 'Needs Spotify Premium', connectSpotify, disconnectSpotify), line('Steam', !!steam(), 'Your games and play time', connectSteam, disconnectSteam), line('AniList', !!anilist(), 'Your anime list', anilistDialog, () => unlinkMedia('anilist')), line('Trakt', !!trakt(), 'Films and series you’ve watched', traktDialog, () => unlinkMedia('trakt')), line('Smart home', !!smart(), 'Through Home Assistant', connectHome, disconnectHome), row('Share to dashboard', 'On Android: add the dashboard to your home screen, then choose it in any app’s Share menu. What you share waits on the phone, unencrypted, until you unlock.', ''), row('Bank', 'Import a file from your bank in Finance', btn('Open Finance', () => go('finance')))];
  }))();
  const aiBox = el('div', { className: 'stack tight' });
  live(() => fill(aiBox, () => {
    const c = conn(), ok = !!c && (online() || canHost() ? ai.ready : pcSeen());
    return [el('p', { className: 'status' }, el('span', { className: 'pulse' + (ok ? '' : ' off') }), statusLine()),
      c && canHost() && row('Answer my phone', 'While this page is open. The lock screen hides your data but keeps it unlocked in memory.', el('input', { type: 'checkbox', className: 'switch', role: 'switch', checked: pref.get('answerPhone', true), ariaLabel: 'Answer my phone', onchange: e => setHosting(e.target.checked) })),
      c && online() && hint(`Questions go to ${PROVIDERS[c.provider].name} and use your account there.`),
      action('ask', c ? 'Change AI' : 'Connect an AI', 'On your own computer, or online with your own key', () => connectDialog()),
      c && action('close', 'Disconnect', 'Removes the saved key. Your answers stay', async () => { await disconnect(); toast('AI disconnected'); })];
  }))();

  const staySwitch = el('input', { type: 'checkbox', className: 'switch', role: 'switch', ariaLabel: 'Stay signed in', onchange: attempt(async () => { const on = staySwitch.checked; try { await setStay(on); } finally { update(); } toast(on ? 'You’ll stay signed in here' : 'You’ll be asked for your passphrase next time'); }) });
  const stayRow = row('Stay signed in', 'On this device, for up to 30 days between visits. Anyone who can use this browser could open your dashboard. Lock or Sign out ends it.', staySwitch);
  const lockNote = el('small'), lockRow = el('div', { className: 'srow tall' }, el('div', {}, el('b', { textContent: 'Lock after no activity' }), lockNote), segmented('Lock after no activity', [['5', '5 min'], ['15', '15 min'], ['60', '1 hour'], ['0', 'Never']], () => pref.get('autolock', 15), async v => pref.set('autolock', +v)));
  live(() => { staySwitch.checked = state.stay; lockNote.textContent = state.stay ? 'Off while you stay signed in' : 'On this device'; })();
  root.append(hero, el('div', { className: 'scards' },
    card('today', 'Appearance', 'How the dashboard looks on all your devices.', el('div', { className: 'themes', role: 'group', ariaLabel: 'Theme' }, themes), el('div', { className: 'swatches', role: 'group', ariaLabel: 'Colour' }, swatches)),
    card('menu', 'Menu', 'Build your own with the + in the sidebar. Right-click or long-press an item to delete it.', menuInfo,
      action('plus', 'Add pages and folders', 'Choose what shows in the menu', () => addDialog()), action('menu', 'Phone bar', 'Choose up to 4 pages for the bar at the bottom of your phone', barDialog), action('plan', 'Use default menu', 'Planner, Notes, Life and Collections', () => setMenu(defaultMenu(), 'Default menu in use')), action('close', 'Reset menu', 'Start again with only the + sign', () => setMenu([], 'Menu reset'))),
    card('calendar', 'Region', 'Calendar and money.', row('Week starts on', '', segmented('Week starts on', [['1', 'Mon'], ['0', 'Sun'], ['6', 'Sat']], () => s().weekStart, v => setSetting({ weekStart: +v }))), row('Currency', 'Changes the symbol only. Amounts are not converted.', choose('Currency', ['EUR', 'USD', 'GBP', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CAD', 'AUD'].map(c => [c, c]), s().currency, v => setSetting({ currency: v })))),
    card('lock', 'Security', 'Everything is encrypted before it leaves this device.', stayRow, lockRow,
      
      action('lock', 'Change passphrase', 'You need the current one', () => passBox('Change passphrase', el('div', { className: 'stack' }, newPass('cp')), async raw => { const v = await C.withNewPassphrase(state.vault, raw, readPass('cp')); await state.store.updateVault(v); state.vault = v; if (state.stay) await setStay(true); toast('Passphrase changed'); })),
      action('note', 'New recovery code', 'The old code stops working', () => passBox('New recovery code', hint('The old code stops working.'), async raw => { const r = await C.withNewRecovery(state.vault, raw); await state.store.updateVault(r.vault); state.vault = r.vault; dialog('Your new recovery code', el('div', { className: 'stack' }, el('p', { className: 'code', textContent: r.recovery }), hint('Save it now. It won’t be shown again.')), close => [btn('I’ve saved it', close, 'primary')]); }))),
    card('gear', 'Sign-in', 'How you get into your account.', methods),
    card('ask', 'Your AI', 'Connect the one you want. Only your account uses it.', aiBox),
    card('panel', 'Connections', 'Link other things you use. Add their pages with the + in the menu.', linkBox),
    card('folder', 'Your data', 'Take it with you or bring it in.', action('note', 'Download as text files', 'Readable by anyone who has the file', exportFiles), action('lock', 'Download encrypted backup', 'Opens only with your passphrase or recovery code', backup), action('plus', 'Import or restore', 'Text files, PLAN.txt or a backup', () => file.click()), file, state.damaged ? el('p', { className: 'error', textContent: `${state.damaged} saved item(s) could not be read and were left untouched.` }) : null),
    el('section', { className: 'scard dangerzone' }, el('div', { className: 'srow' }, el('div', { className: 'grow' }, el('b', { textContent: 'Delete account' }), el('small', { textContent: 'Permanently erases your data and your login, on every device.' })), btn('Delete account', deleteAccount, 'danger')))));
  const update = () => refreshers.forEach(f => f());
  bus.addEventListener('sync', update); update.leave = () => bus.removeEventListener('sync', update);
  return update;
}
