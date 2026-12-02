// AniList and Trakt: bring your anime, films and series into Collections, and keep them up to date.
// Read-only: nothing is changed on AniList or Trakt.
import { state, bus, all, get, save } from './core.js';
import { el, toast } from './util.js';
import { btn, hint, dialog, field } from './ui.js';
import { plainTitle } from './listdata.js';
import { cover } from './lookup.js';

export const anilist = () => { const a = get('anilist'); return a?.user ? a : null; };
export const trakt = () => { const t = get('trakt'); return t?.user && t.key ? t : null; };
const text = s => (s || '').replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
const short = s => (s.length > 420 ? s.slice(0, 420).replace(/\s\S*$/, '') + '…' : s);

/* ----- AniList ----- */
const QUERY = 'query($u:String){MediaListCollection(userName:$u,type:ANIME){lists{entries{status score(format:POINT_5) media{id format seasonYear startDate{year} genres description(asHtml:false) title{romaji english} coverImage{large}}}}}}';
async function fromAniList(user) {
  let r; try { r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query: QUERY, variables: { u: user } }), credentials: 'omit', referrerPolicy: 'no-referrer' }); } catch { throw new Error('Could not reach AniList. Check the internet connection.'); }
  if (r.status === 429) throw new Error('AniList is busy. Try again in a minute.');
  const d = await r.json().catch(() => ({}));
  if (d.errors?.some(e => e.status === 404)) throw new Error('That AniList user was not found. Check the name.');
  if (!r.ok || !d.data?.MediaListCollection) throw new Error('AniList could not share that list. Make sure the profile isn’t private.');
  const map = { CURRENT: 1, REPEATING: 1, PAUSED: 1, PLANNING: 0, COMPLETED: 2 }; // dropped shows are left out
  return d.data.MediaListCollection.lists.flatMap(l => l.entries).filter(e => e?.media && e.status in map).map(({ status, score, media: m }) => ({
    key: 'anilist', id: m.id, list: m.format === 'MOVIE' ? 'movies' : 'series', titles: [m.title.english, m.title.romaji].filter(Boolean), status: map[status], rating: Math.round(score) || 0,
    year: m.seasonYear || m.startDate?.year || null, genre: ['Anime', ...(m.genres || [])].slice(0, 3).join(', '), desc: short(text(m.description)), image: m.coverImage?.large || '', source: { name: 'AniList', url: `https://anilist.co/anime/${m.id}` }
  }));
}
/* ----- Trakt ----- */
async function traktGet(t, path) {
  let r; try { r = await fetch(`https://api.trakt.tv/users/${encodeURIComponent(t.user)}/${path}`, { headers: { 'Content-Type': 'application/json', 'trakt-api-version': '2', 'trakt-api-key': t.key }, credentials: 'omit', referrerPolicy: 'no-referrer' }); } catch { throw new Error('Could not reach Trakt. Check the internet connection.'); }
  if (r.status === 403 || r.status === 412) throw new Error('Trakt did not accept the Client ID.');
  if (r.status === 404) throw new Error('That Trakt user was not found. Check the name.');
  if (r.status === 401) throw new Error('That Trakt profile is private. Make it public in Trakt’s settings, then try again.');
  if (r.status === 429) throw new Error('Trakt is busy. Try again in a minute.');
  if (!r.ok) throw new Error('Trakt could not share your lists right now.');
  return r.json();
}
async function fromTrakt(t) {
  const [wm, ws, lm, ls, rm, rs] = await Promise.all(['watched/movies', 'watched/shows?extended=full', 'watchlist/movies', 'watchlist/shows', 'ratings/movies', 'ratings/shows'].map(p => traktGet(t, p)));
  const out = new Map(), rate = new Map([...rm.map(x => ['m' + x.movie?.ids?.trakt, x.rating]), ...rs.map(x => ['s' + x.show?.ids?.trakt, x.rating])]);
  const put = (kind, m, status) => {
    if (!m?.ids?.trakt || !m.title) return; const k = kind + m.ids.trakt, had = out.get(k);
    if (had && had.status >= status) return;
    out.set(k, { key: 'trakt', id: k, list: kind === 'm' ? 'movies' : 'series', titles: [m.title], status, rating: Math.round((rate.get(k) || 0) / 2), year: m.year || null, genre: '', desc: '', image: '', source: { name: 'Trakt', url: `https://trakt.tv/${kind === 'm' ? 'movies' : 'shows'}/${m.ids.slug || m.ids.trakt}` } });
  };
  for (const x of lm) put('m', x.movie, 0); for (const x of ls) put('s', x.show, 0);
  for (const x of wm) put('m', x.movie, 2);
  for (const x of ws) { const seen = (x.seasons || []).filter(s => s.number > 0).reduce((n, s) => n + (s.episodes || []).length, 0); put('s', x.show, x.show?.aired_episodes && seen >= x.show.aired_episodes ? 2 : 1); }
  for (const x of [...rm, ...rs]) { const kind = x.movie ? 'm' : 's'; if (!out.has(kind + (x.movie || x.show)?.ids?.trakt)) put(kind, x.movie || x.show, 2); } // rated means seen
  return [...out.values()];
}

/* ----- merging into Collections ----- */
// The first time, your own titles are matched by name. After that, only what changed on the other side is copied,
// so ratings and statuses you change here stay as you set them.
async function merge(found, onStep) {
  const entries = all('entry').filter(e => e.list === 'movies' || e.list === 'series'); let added = 0, changed = 0;
  const byId = new Map(entries.filter(e => e.src).flatMap(e => Object.entries(e.src).filter(([k]) => k === 'anilist' || k === 'trakt').map(([k, v]) => [k + ':' + v.id, e])));
  for (let i = 0; i < found.length; i++) {
    if (!state.key) return { added, changed };
    const x = found[i]; onStep?.(i, found.length);
    let e = byId.get(x.key + ':' + x.id);
    if (!e) { const names = new Set(x.titles.map(plainTitle)); e = entries.find(y => y.list === x.list && names.has(plainTitle(y.title)) && (!x.year || !y.year || Math.abs(x.year - y.year) <= 1) && !y.src?.[x.key]); }
    const was = e?.src?.[x.key], now = { id: x.id, s: x.status, r: x.rating };
    if (!e) {
      const art = x.image ? await cover(x.image).catch(() => '') : '';
      const n = await save({ type: 'entry', list: x.list, title: x.titles[0].slice(0, 150), status: x.status, rating: x.rating, fav: false, note: '', year: x.year, genre: x.genre, desc: x.desc, cover: art, source: x.desc || art ? x.source : null, src: { [x.key]: now } });
      entries.push(n); byId.set(x.key + ':' + x.id, n); added++; continue;
    }
    const cur = get(e.id) || e, patch = {};
    if (!was) { patch.status = x.status; if (x.rating) patch.rating = x.rating; } // newly linked: take the other side's state
    else { if (was.s !== x.status) patch.status = x.status; if (was.r !== x.rating && x.rating) patch.rating = x.rating; }
    if (!cur.year && x.year) patch.year = x.year;
    if (!cur.desc && x.desc) { patch.desc = x.desc; patch.source = x.source; }
    if (!cur.cover && x.image) { const art = await cover(x.image).catch(() => ''); if (art) { patch.cover = art; patch.source ??= cur.source || x.source; } }
    if (!cur.genre && x.genre) patch.genre = x.genre;
    const linked = JSON.stringify(cur.src?.[x.key]) !== JSON.stringify(now);
    if (Object.keys(patch).length || linked) { await save({ ...cur, ...patch, src: { ...(cur.src || {}), [x.key]: now } }); if (Object.keys(patch).some(k => k !== 'src')) changed++; }
  }
  return { added, changed };
}
let running = null;
export const syncMedia = (which, onStep) => (running ||= (async () => {
  const out = { added: 0, changed: 0 };
  for (const [name, on, read] of [['anilist', anilist(), () => fromAniList(anilist().user)], ['trakt', trakt(), () => fromTrakt(trakt())]]) {
    if (!on || (which && which !== name)) continue;
    const r = await merge(await read(), onStep); out.added += r.added; out.changed += r.changed;
    const now = get(name); if (now && state.key) await save({ ...now, synced: Date.now() });
  }
  return out;
})().finally(() => { running = null; }));
// Once a day, on whichever device is open.
function daily() { if (!state.key || !state.ready) return; for (const n of ['anilist', 'trakt']) { const c = n === 'anilist' ? anilist() : trakt(); if (c && Date.now() - (c.synced || 0) > 864e5 && Date.now() - tried > 36e5) { tried = Date.now(); navigator.locks.request('dashboard-media', { ifAvailable: true }, l => l && syncMedia().catch(() => {})); return; } } }
let tried = 0;
bus.addEventListener('gate', () => setTimeout(daily, 8000)); setInterval(daily, 600000);

export function syncDialog(which) {
  const bar = el('progress', { max: 1, value: 0 }), line = el('p', { className: 'hint', role: 'status', textContent: 'Reading your lists…' });
  const d = dialog('Updating Collections', el('div', { className: 'stack' }, bar, line), close => [btn('Close', close)]);
  syncMedia(which, (i, n) => { bar.max = n; bar.value = i; line.textContent = `${i + 1} of ${n}`; }).then(r => { bar.value = bar.max; line.textContent = `${r.added} added, ${r.changed} updated.`; }, e => { line.className = 'error'; line.textContent = e.message; });
  return d;
}
export function anilistDialog() {
  const user = el('input', { type: 'text', value: anilist()?.user || '', placeholder: 'Your AniList name', ariaLabel: 'AniList name', autocomplete: 'off', spellcheck: false, maxLength: 40 });
  return dialog('AniList', el('div', { className: 'stack' }, hint('Your anime come into Collections: films go to Movies, everything else to TV series. Your list must be public. Dropped shows are left out.'), field('AniList name', user), hint('Your name goes to AniList to read the list. Nothing is changed there. Changes you make here stay, unless they change on AniList afterwards.')), close => [btn('Cancel', close), btn('Connect and update', async () => {
    const u = user.value.trim(); if (!/^[A-Za-z0-9_-]{2,40}$/.test(u)) throw new Error('Enter your AniList name, as it appears in your profile link.');
    await fromAniList(u); await save({ ...(get('anilist') || {}), id: 'anilist', type: 'anilist', user: u, synced: 0 }); close(); syncDialog('anilist');
  }, 'primary')]);
}
export function traktDialog() {
  const old = trakt(), out = (href, t) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', textContent: t });
  const user = el('input', { type: 'text', value: old?.user || '', placeholder: 'Your Trakt username', ariaLabel: 'Trakt username', autocomplete: 'off', spellcheck: false, maxLength: 60 }), key = el('input', { type: 'password', placeholder: old?.key ? 'Saved. Paste a new one to replace it' : 'Client ID', ariaLabel: 'Client ID', autocomplete: 'off', maxLength: 100 });
  const d = dialog('Trakt', el('div', { className: 'stack' }, el('ol', { className: 'steps' }, el('li', {}, 'On Trakt, ', out('https://trakt.tv/oauth/applications/new', 'create an app'), '. Any name works. For the redirect URI, enter urn:ietf:wg:oauth:2.0:oob'), el('li', {}, 'Copy its Client ID here. The Client Secret isn’t needed.'), el('li', {}, 'Make sure your Trakt profile is public.')), field('Username', user), field('Client ID', key), hint('Your watched films and shows, watchlist and ratings come into Movies and TV series. Nothing is changed on Trakt. Trakt has no covers, so use Fill in details for those.')), close => [btn('Cancel', close), btn('Connect and update', async () => {
    const t = { user: user.value.trim(), key: key.value.trim() || old?.key || '' };
    if (!/^[A-Za-z0-9_.-]{1,60}$/.test(t.user)) throw new Error('Enter your Trakt username.'); if (!/^[0-9a-f]{40,80}$/i.test(t.key)) throw new Error('A Trakt Client ID is a long code of letters and numbers. Copy it again.');
    await traktGet(t, 'watchlist/movies'); await save({ id: 'trakt', type: 'trakt', ...t, synced: 0 }); close(); syncDialog('trakt');
  }, 'primary')]);
  d.classList.add('wide'); return d;
}
export const disconnect = name => save({ ...get(name), user: '', key: '' }).then(() => toast(`${name === 'anilist' ? 'AniList' : 'Trakt'} disconnected. Your titles stay.`));
