// Connections: everything the dashboard can link to, on a page of its own.
import { bus, setSetting } from './core.js';
import { el, toast, attempt } from './util.js';
import { btn, head, icon, fill, appNote } from './ui.js';
import { go } from './nav.js';
import { onPC } from './ai.js';
import { spotify, connectSpotify, disconnectSpotify } from './spotify.js';
import { place, weatherDialog, clearWeather } from './weather.js';
import { steam, connectSteam, disconnectSteam } from './games.js';
import { allowed as pcAllowed, setAllowed } from './pc.js';
import { feeds, calendarDialog, disconnectCalendars } from './gcal.js';
import { reminders, remindDialog } from './remind.js';
import { anilist, trakt, anilistDialog, traktDialog, disconnect as unlinkMedia } from './media.js';
import { home as smart, connectHome, disconnectHome } from './smarthome.js';

// [icon, name, what it does, is it on, open setup, turn off]
const GROUPS = () => [
  ['Plans and time', [
    ['calendar', 'Calendar', 'Google, Outlook or iCloud events on your days', feeds().length > 0, calendarDialog, disconnectCalendars, null, true],
    ['bell', 'Notifications', 'On your phone or PC when a task is due, even when the dashboard is closed', !!reminders(), remindDialog, () => setSetting({ remind: null })],
    ['cloudsun', 'Weather', 'The forecast, and rain warnings for outdoor plans', !!place(), weatherDialog, clearWeather]]],
  ['Films, series and games', [
    ['game', 'Steam', 'Your games and play time', !!steam(), connectSteam, disconnectSteam, null, true],
    ['lists', 'AniList', 'Your anime list', !!anilist(), anilistDialog, () => unlinkMedia('anilist')],
    ['lists', 'Trakt', 'Films and series you’ve watched', !!trakt(), traktDialog, () => unlinkMedia('trakt')],
    ['music', 'Spotify', 'Play, skip and choose a playlist. Needs Premium', !!spotify(), connectSpotify, disconnectSpotify]]],
  ['Home', [
    ['bulb', 'Smart home', 'Lights and plugs, through Home Assistant', !!smart(), connectHome, disconnectHome, null, true],
    ['pc', 'Phone control', onPC ? 'Lets your phone control this PC while the dashboard is open here. Anyone who gets into your account could do the same.' : 'Control your PC from your phone. Turn it on from the dashboard on your PC.', onPC && pcAllowed(), null, null, 'pc', true]]]
];
export const connectedCount = () => { const all = GROUPS().flatMap(g => g[1]); return [all.filter(x => x[3]).length, all.length]; };

export function connections(root) {
  const out = el('div', { className: 'stack' }), summary = el('p', { className: 'hint' });
  root.append(head('Connections', btn('Back to Settings', () => go('settings'), 'plain')), summary, out);
  function card([ic, name, about, on, open, off, special, app]) {
    const control = special === 'pc'
      ? (onPC ? el('input', { type: 'checkbox', className: 'switch', role: 'switch', ariaLabel: name, checked: pcAllowed(), onchange: attempt(async e => { await setAllowed(e.target.checked); toast(e.target.checked ? 'Phone control is on' : 'Phone control is off'); update(); }) }) : btn('Open My PC', () => go('pc')))
      : el('div', { className: 'row tight' }, btn(on ? 'Change' : 'Connect', open, on ? '' : 'primary'), on && btn('Disconnect', async () => { await off(); toast(name + ' disconnected'); update(); }, 'plain'));
    return el('section', { className: 'conn' + (on ? ' on' : '') }, el('div', { className: 'row nowrap top' }, el('span', { className: 'badge' }, icon(ic)), el('div', { className: 'grow' }, el('b', { textContent: name }), el('small', { textContent: on ? (special === 'pc' ? 'On' : 'Connected') : about }))), on && special !== 'pc' && el('small', { className: 'soft', textContent: about }), !on && app && appNote(name === 'Phone control' ? 'Phone control' : 'Setting this up'), control);
  }
  function update() {
    const [n, all] = connectedCount();
    summary.textContent = `${n} of ${all} connected. Set up only the ones you want.`;
    fill(out, () => [...GROUPS().map(([name, list]) => el('div', { className: 'stack tight' }, el('h2', { textContent: name }), el('div', { className: 'conns' }, list.map(card)))),
      el('div', { className: 'stack tight' }, el('h2', { textContent: 'Also' }), el('div', { className: 'conns' },
        el('section', { className: 'conn' }, el('div', { className: 'row nowrap top' }, el('span', { className: 'badge' }, icon('plus')), el('div', { className: 'grow' }, el('b', { textContent: 'Share to dashboard' }), el('small', { textContent: 'On Android, install the dashboard from Chrome, then pick it in any app’s Share menu. Shared items wait on the phone, unencrypted, until you unlock.' })))),
        el('section', { className: 'conn' }, el('div', { className: 'row nowrap top' }, el('span', { className: 'badge' }, icon('finance')), el('div', { className: 'grow' }, el('b', { textContent: 'Bank' }), el('small', { textContent: 'Import a file from your bank. Nothing connects to the bank itself.' }))), btn('Open Finance', () => go('finance')))))]);
  }
  update(); bus.addEventListener('sync', update); update.leave = () => bus.removeEventListener('sync', update);
  return update;
}
