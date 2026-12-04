// What happens to your data, in plain words, and a way to wipe this device.
import { state, lock } from './core.js';
import { el, toast } from './util.js';
import { btn, head, dialog, hint } from './ui.js';
import { forget } from './remember.js';

const S = (title, ...lines) => el('section', { className: 'psect' }, el('h2', { textContent: title }), lines.map(l => (typeof l === 'string' ? el('p', { textContent: l }) : l)));
const list = items => el('ul', { className: 'plist' }, items.map(([b, t]) => el('li', {}, el('b', { textContent: b + ' ' }), t)));
export function privacy(root) {
  root.append(head('Privacy'), el('p', { className: 'lead', textContent: 'Your notes, plans, money, lists and settings are encrypted on your device before they’re saved. Only your passphrase or recovery code can open them.' }),
    S('Where your data is kept',
      list([['Online:', 'in Google Firebase, encrypted. Firebase also sees your email, when you sign in, and how many items you have, how big they are and when they change. It can’t read them.'], ['On your devices:', 'an encrypted copy, so the dashboard works offline. Things like your theme, menu layout and whether you stay signed in are kept in the browser, unencrypted. Things you share from other apps wait unencrypted until you unlock.'], ['Whoever runs this dashboard', 'can see account emails and remove accounts, but can’t read what’s inside them.']])),
    S('What leaves your device, and only when you use it',
      list([['Ask:', 'an AI on your own computer keeps everything at home. An online AI gets your question, plus your notes, plan, finances and collections only if you tick “Let it read my dashboard”.'], ['Weather:', 'your city’s rough position goes to Open-Meteo.'], ['Covers and details:', 'the title you look up goes to Wikipedia, TVmaze or AniList.'], ['Steam, Trakt, AniList, Spotify:', 'your name and key go only to that service, to read your library or control playback.'], ['Calendar:', 'your PC fetches your calendar’s private address.'], ['Notifications:', 'Firebase sends them, so it gets the text and time of each one for the next two weeks, not encrypted. Task names stay out unless you choose otherwise, and each one is deleted once sent.'], ['Smart home and PC control:', 'stay on your home network, through your PC.']])),
    S('What isn’t done', 'There are no ads, no tracking and no analytics, and nothing is sold. Pictures from Steam, Spotify and AniList load from their own servers, which see that your device asked. GitHub, which hosts the website, and Google, which signs you in, see your internet address like any website. The Firebase code also tells Google which version of it is in use.'),
    S('Your control', list([['Download:', 'Settings, Your data, gives you text files or an encrypted backup.'], ['Disconnect:', 'any connection removes its saved key.'], ['Clear this device:', 'signs out here and removes what this browser kept.'], ['Delete account:', 'erases your data and login everywhere.']])));
}
export function clearDevice() {
  if (state.store.mode !== 'firebase') return dialog('Clear this device', hint('Your data is only kept in this browser, so clearing it would delete it. Use Delete account if that’s what you want.'), close => [btn('OK', close, 'primary')]);
  return dialog('Clear this device', el('div', { className: 'stack' }, el('p', { textContent: 'This signs you out here and removes the encrypted copy, staying signed in, shared items waiting and your preferences from this browser. Your account and data stay safe online.' }), hint('Useful before lending or selling this device. Other devices aren’t affected.')),
    close => [btn('Cancel', close), btn('Clear this device', async () => {
      const uid = state.user?.uid; close(); toast('Clearing…');
      await lock(true); if (uid) await forget(uid);
      await state.store.clearLocal?.(); await state.store.signOut().catch(() => {});
      for (const n of ['dashboard-share', 'dashboard-device']) indexedDB.deleteDatabase(n);
      try { Object.keys(localStorage).filter(k => k.startsWith('dash-')).forEach(k => localStorage.removeItem(k)); sessionStorage.clear(); } catch { /* storage blocked */ }
      location.replace(location.pathname);
    }, 'danger')]);
}
