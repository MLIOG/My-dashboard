// Spotify: sign-in without a secret (PKCE), then the player, devices and playlists.
// The tokens are kept encrypted with the account.
import { state, bus, get, save, remove } from './core.js';
import { el, attempt, toast } from './util.js';
import { btn, hint, head, icon, iconBtn, choose, fill, dialog, field, flushAll } from './ui.js';
import { go } from './nav.js';
import { onPC } from './ai.js';

const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing playlist-read-private playlist-read-collaborative';
export const redirectUri = onPC ? `http://127.0.0.1:${location.port}/spotify` : location.origin + location.pathname.replace(/index\.html$/, '');
export const spotify = () => { const s = get('spotify'); return s?.refresh ? s : null; };
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const form = o => new URLSearchParams(o);

/* ----- signing in ----- */
export async function beginSignIn(clientId) {
  if (!/^[0-9a-f]{32}$/i.test(clientId)) throw new Error('A Spotify Client ID is 32 letters and numbers. Copy it again.');
  const verifier = b64(crypto.getRandomValues(new Uint8Array(64))), st = b64(crypto.getRandomValues(new Uint8Array(16)));
  const challenge = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  await flushAll();
  sessionStorage.setItem('spotify-signin', JSON.stringify({ verifier, st, clientId, uid: state.user.uid, at: Date.now() }));
  location.href = 'https://accounts.spotify.com/authorize?' + form({ client_id: clientId, response_type: 'code', redirect_uri: redirectUri, scope: SCOPES, state: st, code_challenge_method: 'S256', code_challenge: challenge });
}
// Runs as the page loads: takes Spotify's reply out of the address at once.
export function catchReply() {
  const q = new URLSearchParams(location.search); if (!q.has('state') || !(q.has('code') || q.has('error'))) return;
  history.replaceState(null, '', location.pathname + '#spotify');
  try {
    const s = JSON.parse(sessionStorage.getItem('spotify-signin') || 'null');
    if (!s || s.st !== q.get('state')) return; // not a sign-in this page started
    if (q.get('code')) sessionStorage.setItem('spotify-signin', JSON.stringify({ ...s, code: q.get('code') })); else sessionStorage.removeItem('spotify-signin');
  } catch { /* storage blocked */ }
}
async function token(body) {
  let r; try { r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', body: form(body), credentials: 'omit', referrerPolicy: 'no-referrer' }); } catch { throw new Error('Could not reach Spotify. Check the internet connection.'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error === 'invalid_grant' ? 'Spotify needs you to connect again.' : d.error === 'invalid_client' ? 'Spotify did not accept that Client ID.' : 'Spotify refused the sign-in.'), { code: d.error });
  return d;
}
async function finish() {
  let s; try { s = JSON.parse(sessionStorage.getItem('spotify-signin') || 'null'); } catch { return; }
  if (!s?.code || !state.key || !state.ready || state.screenLocked) return;
  sessionStorage.removeItem('spotify-signin');
  if (s.uid !== state.user.uid || Date.now() - s.at > 900000) return toast('The Spotify sign-in took too long. Connect again.');
  try {
    const d = await token({ grant_type: 'authorization_code', code: s.code, redirect_uri: redirectUri, client_id: s.clientId, code_verifier: s.verifier });
    await save({ id: 'spotify', type: 'spotify', clientId: s.clientId, refresh: d.refresh_token, access: d.access_token, until: Date.now() + d.expires_in * 1000 });
    toast('Spotify connected'); go('spotify');
  } catch (e) { toast(e.message); }
}
bus.addEventListener('gate', () => setTimeout(finish, 300));

async function access(force) {
  const usable = () => { const s = spotify(); return s && s.until > Date.now() + 60000 && s.access !== force ? s.access : null; };
  if (!spotify()) throw new Error('Connect Spotify first.');
  return usable() || navigator.locks.request('spotify-token', async () => { // one refresh at a time
    if (usable()) return usable();
    const s = spotify(); if (!s) throw new Error('Connect Spotify first.');
    let d;
    try { d = await token({ grant_type: 'refresh_token', refresh_token: s.refresh, client_id: s.clientId }); } catch (e) {
      if (e.code !== 'invalid_grant') throw e;
      for (let i = 0; i < 8; i++) { await new Promise(r => setTimeout(r, 500)); if (spotify()?.refresh !== s.refresh && usable()) return usable(); } // another device may have just refreshed it
      throw e;
    }
    const now = get('spotify'); if (now && state.key) await save({ ...now, refresh: d.refresh_token || s.refresh, access: d.access_token, until: Date.now() + d.expires_in * 1000 });
    return d.access_token;
  });
}
async function api(method, path, body, again) {
  const t = await access(again);
  let r; try { r = await fetch('https://api.spotify.com/v1' + path, { method, headers: { Authorization: `Bearer ${t}`, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body), credentials: 'omit', referrerPolicy: 'no-referrer' }); } catch { throw new Error('Could not reach Spotify. Check the internet connection.'); }
  if (r.status === 401 && !again) return api(method, path, body, t);
  if (r.status === 204 || r.status === 202) return null;
  const text = await r.text(); let d = null; try { d = JSON.parse(text); } catch { /* some replies are empty */ }
  if (r.ok) return d;
  const why = d?.error?.reason || '';
  if (r.status === 404 && /NO_ACTIVE_DEVICE/.test(why)) throw new Error('Choose a device, or open Spotify on one first.');
  if (r.status === 403) throw new Error(/PREMIUM/.test(why) ? 'Spotify Premium is needed for this.' : /Player command failed|restriction/i.test(d?.error?.message || '') ? 'Spotify can’t do that right now.' : 'Spotify refused. Check that your account is added to your Spotify app.');
  if (r.status === 429) throw new Error('Spotify is busy. Wait a moment, then try again.');
  if (r.status === 401) throw new Error('Spotify needs you to connect again.');
  throw new Error(r.status === 404 ? 'That device isn’t available any more.' : 'Spotify could not do that.');
}

/* ----- for the AI: play something by name ----- */
async function onDevice(method, path, body) {
  try { return await api(method, path, body); } catch (e) {
    if (!/Choose a device/.test(e.message)) throw e;
    const d = (await api('GET', '/me/player/devices'))?.devices?.find(x => !x.is_restricted); // nothing playing: use the first device that's on
    if (!d) throw new Error('Open Spotify on a phone, PC or speaker first.');
    return api(method, path + (path.includes('?') ? '&' : '?') + 'device_id=' + encodeURIComponent(d.id), body);
  }
}
export async function playSearch(query, type) {
  if (!spotify()) throw new Error('Spotify isn’t connected.');
  if (!query) throw new Error('Say what to play.');
  const kind = ['track', 'album', 'artist', 'playlist'].includes(type) ? type : 'track';
  let pick = null;
  if (kind === 'playlist') { const d = await api('GET', '/me/playlists?limit=50'); pick = (d?.items || []).find(p => p?.name?.toLowerCase().includes(query.toLowerCase())); } // your own first
  if (!pick) { const d = await api('GET', `/search?type=${kind}&limit=1&q=${encodeURIComponent(query)}`); pick = d?.[kind + 's']?.items?.find(Boolean); }
  if (!pick?.uri) throw new Error(`Spotify found nothing for “${query}”.`);
  await onDevice('PUT', '/me/player/play', kind === 'track' ? { uris: [pick.uri] } : { context_uri: pick.uri });
  return `Playing ${pick.name}${pick.artists?.[0]?.name ? ' by ' + pick.artists[0].name : ''}`;
}
export async function musicCommand(cmd) {
  if (!spotify()) throw new Error('Spotify isn’t connected.');
  const C = { pause: ['PUT', '/me/player/pause', 'Paused'], resume: ['PUT', '/me/player/play', 'Playing'], play: ['PUT', '/me/player/play', 'Playing'], next: ['POST', '/me/player/next', 'Next song'], previous: ['POST', '/me/player/previous', 'Previous song'] }[cmd];
  if (!C) throw new Error('Spotify can’t do that.');
  await onDevice(C[0], C[1]); return C[2];
}

/* ----- the player ----- */
const clock = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const art = (images, size) => { const i = (images || []).filter(x => /^https:\/\/[a-z0-9.-]+\.(scdn\.co|spotifycdn\.com)\//.test(x.url || '')); const u = (i.filter(x => !x.width || x.width >= size).at(-1) || i[0])?.url; return u ? el('img', { className: 'art', src: u, alt: '', referrerPolicy: 'no-referrer', loading: 'lazy' }) : el('span', { className: 'art blank' }, icon('music')); };
export function player(small) {
  const node = el('section', { className: 'player' + (small ? ' small' : '') }), err = el('p', { className: 'error', role: 'status' });
  let now = null, devices = [], got = 0, timer, dead = false, busy = false, shownAt = 0;
  const act = fn => attempt(async () => { if (busy) return; busy = true; err.textContent = ''; try { await fn(); } catch (e) { err.textContent = e.message; shownAt = Date.now(); } finally { busy = false; } await new Promise(r => setTimeout(r, 450)); await refresh(); });
  const on = id => (id ? '?device_id=' + encodeURIComponent(id) : '');
  const toggle = act(() => api('PUT', '/me/player/' + (now?.is_playing ? 'pause' : 'play')));
  const bar = el('progress', { max: 1, value: 0 }), time = el('span', { className: 'num' });
  const place = () => { if (!now?.item) return; const p = Math.min(now.item.duration_ms, now.progress_ms + (now.is_playing ? Date.now() - got : 0)); bar.max = now.item.duration_ms || 1; bar.value = p; time.textContent = `${clock(p)} / ${clock(now.item.duration_ms)}`; };
  function draw() {
    const t = now?.item, sh = iconBtn('shuffle', 'Shuffle', act(() => api('PUT', `/me/player/shuffle?state=${!now?.shuffle_state}`)), 'plain'); sh.setAttribute('aria-pressed', String(!!now?.shuffle_state));
    const controls = el('div', { className: 'controls' }, !small && sh, iconBtn('prev', 'Previous', act(() => api('POST', '/me/player/previous'))), iconBtn(now?.is_playing ? 'pause' : 'play', now?.is_playing ? 'Pause' : 'Play', toggle, 'primary round'), iconBtn('next', 'Next', act(() => api('POST', '/me/player/next'))));
    const volume = el('input', { type: 'range', min: 0, max: 100, value: now?.device?.volume_percent ?? 50, ariaLabel: 'Volume', disabled: !now?.device || now.device.supports_volume === false, onchange: e => act(() => api('PUT', `/me/player/volume?volume_percent=${e.target.value}`))() });
    const dev = choose('Device', [['', devices.length ? 'Choose a device' : 'No devices found'], ...devices.filter(d => d.id).map(d => [d.id, d.name])], devices.find(d => d.is_active)?.id || '', v => v && act(() => api('PUT', '/me/player', { device_ids: [v], play: !!now?.is_playing }))());
    fill(node, () => [el('div', { className: 'nowplaying' }, art(t?.album?.images || t?.images, small ? 64 : 200), el('div', { className: 'grow' }, el('b', { textContent: t?.name || 'Nothing playing' }), el('span', { className: 'soft', textContent: t?.artists?.map(a => a.name).join(', ') || t?.show?.name || (t ? '' : devices.length ? 'Choose a playlist below.' : 'Open Spotify on a phone, PC or speaker.') }), !small && t && el('div', { className: 'progressrow' }, bar, time), controls)), !small && el('div', { className: 'playerrow' }, field('Playing on', dev), field('Volume', volume)), err]);
    place();
  }
  async function refresh() {
    clearTimeout(timer); if (dead) return;
    if (!document.hidden && spotify()) {
      try { const [n, d] = await Promise.all([api('GET', '/me/player?additional_types=episode'), small ? { devices: [] } : api('GET', '/me/player/devices')]); now = n; devices = d?.devices || []; got = Date.now(); if (Date.now() - shownAt > 5000) err.textContent = ''; if (!busy) { draw(); } } catch (e) { if (!now) draw(); err.textContent = e.message; }
    }
    if (!dead) timer = setTimeout(refresh, small ? 12000 : 6000);
  }
  const ticking = setInterval(place, 1000), wake = () => { if (!document.hidden) refresh(); };
  document.addEventListener('visibilitychange', wake);
  draw(); refresh();
  return { node, act, api, device: () => devices.find(d => d.is_active)?.id || devices.find(d => d.id && !d.is_restricted)?.id, on, leave() { dead = true; clearTimeout(timer); clearInterval(ticking); document.removeEventListener('visibilitychange', wake); } };
}
export function spotifyView(root) {
  if (!spotify()) {
    root.append(head('Spotify'), hint('Play, skip, shuffle, pick a playlist and choose where it plays. You need Spotify Premium.'), el('div', {}, btn('Connect Spotify', connectSpotify, 'primary')));
    const update = () => { if (spotify()) bus.dispatchEvent(new Event('reload')); };
    return update;
  }
  const p = player(), search = el('input', { type: 'search', placeholder: 'Search your playlists', ariaLabel: 'Search your playlists' }), grid = el('div', { className: 'playlists' }); let lists = null, gone = false;
  root.append(head('Spotify'), p.node, el('div', { className: 'head' }, el('h2', { textContent: 'Playlists' }), search), grid);
  function draw() {
    if (!lists) return grid.replaceChildren(hint('Loading…'));
    const q = search.value.toLowerCase(), show = lists.filter(l => l.name.toLowerCase().includes(q));
    grid.replaceChildren(...show.map(l => el('button', { type: 'button', className: 'playlist', onclick: p.act(async () => { const d = p.device(); if (!d) throw new Error('Open Spotify on a phone, PC or speaker first.'); await api('PUT', '/me/player/play' + p.on(d), { context_uri: l.uri }); }) }, art(l.images, 60), el('span', { className: 'grow', textContent: l.name }))));
    if (!show.length) grid.append(hint(lists.length ? 'No playlists match.' : 'You have no playlists.'));
  }
  search.oninput = draw; draw();
  (async () => {
    try {
      const all = []; for (let o = 0; o < 200; o += 50) { const d = await api('GET', `/me/playlists?limit=50&offset=${o}`); all.push(...(d?.items || []).filter(x => x?.uri && x.name)); if (!d?.next) break; }
      lists = all; if (!gone) draw();
    } catch (e) { if (!gone) grid.replaceChildren(el('p', { className: 'error', textContent: e.message }), btn('Connect again', connectSpotify)); }
  })();
  const update = () => { if (!spotify()) bus.dispatchEvent(new Event('reload')); };
  update.leave = () => { gone = true; p.leave(); };
  return update;
}
export const disconnectSpotify = () => remove('spotify');
export function connectSpotify() {
  const id = el('input', { type: 'text', value: get('spotify')?.clientId || '', placeholder: 'Client ID', ariaLabel: 'Client ID', autocomplete: 'off', spellcheck: false, maxLength: 60 });
  const link = el('a', { href: 'https://developer.spotify.com/dashboard', target: '_blank', rel: 'noopener noreferrer', textContent: 'Spotify for Developers' });
  const copy = t => el('div', { className: 'cmd' }, el('code', { textContent: t }), btn('Copy', async e => { try { await navigator.clipboard.writeText(t); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Select and copy'; } }));
  const d = dialog('Connect Spotify', el('div', { className: 'stack' }, el('ol', { className: 'steps' }, el('li', {}, 'Sign in at ', link, ' with your Premium account and create an app. Choose Web API.'), el('li', {}, 'Add this Redirect URI exactly, then save:', copy(redirectUri), onPC ? 'To connect from your phone too, also add your website’s address.' : 'To connect from the PC program too, also add http://127.0.0.1:4321/spotify'), el('li', {}, 'In the app’s User Management, add your own Spotify email.'), el('li', {}, 'Copy its Client ID here. The Client secret isn’t needed, so don’t paste it.')), id, hint(state.stay ? 'You’ll go to Spotify and come back.' : 'You’ll go to Spotify and come back, then enter your passphrase.')), close => [btn('Cancel', close), btn('Continue to Spotify', () => beginSignIn(id.value.trim()), 'primary')]);
  d.classList.add('wide'); id.focus(); return d;
}
