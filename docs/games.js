// Games: your Steam library, plus games from other consoles added by hand.
// Steam is read by the PC program; the result is kept encrypted, so the phone can show it too.
import { state, bus, all, get, save, remove } from './core.js';
import { el, toast, attempt, nice, iso } from './util.js';
import { btn, hint, dialog, fill, choose, field, appNote } from './ui.js';
import { onPC } from './ai.js';
import { GAMES, PLATFORMS, plainTitle } from './listdata.js';
import { edit, details, addTitle, card } from './lists.js';
import { picture } from './lookup.js';
import { importDialog, fillDialog, missing } from './importlist.js';

export const steam = () => { const s = get('steam'); return s?.key && s.steamid ? s : null; };
export const library = () => (get('steamlib')?.games || []).map(([id, name, min, two, last]) => ({ id, name, min, two, last }));
async function ask(key, who, what) {
  let r; try { r = await fetch('/steam', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, who, what }) }); } catch { throw new Error('The dashboard program isn’t running. Start it again.'); }
  if (r.status === 404) throw new Error('Restart the dashboard program to use Steam.');
  const d = await r.json(); if (!r.ok) throw new Error(d.error); return d;
}
let syncing = null;
export const sync = () => (syncing ||= (async () => {
  const s = steam(); if (!s || !onPC) return 0;
  const d = await ask(s.key, s.steamid, 'games');
  if (!state.key || steam()?.steamid !== s.steamid) return 0;
  await save({ id: 'steamlib', type: 'steamlib', games: d.games.slice(0, 6000) }); return d.games.length;
})().finally(() => { syncing = null; }));
// Once a day, from the PC.
function daily() { if (onPC && state.key && state.ready && steam() && Date.now() - (get('steamlib')?.updated || 0) > 864e5 && Date.now() - tried > 36e5) { tried = Date.now(); sync().catch(() => {}); } }
let tried = 0;
bus.addEventListener('gate', () => setTimeout(daily, 5000)); setInterval(daily, 600000);
export async function disconnectSteam() { if (get('steamlib')) await remove('steamlib'); await remove('steam'); }
export function connectSteam() {
  if (!onPC) return dialog('Connect Steam', el('div', { className: 'stack' }, hint('Connect Steam from the dashboard app on your PC. Your library then shows here too.'), appNote('Connecting Steam')), close => [btn('OK', close, 'primary')]);
  const old = get('steam'), out = (href, t) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', textContent: t });
  const key = el('input', { type: 'password', autocomplete: 'off', placeholder: old?.key ? 'Saved. Paste a new one to replace it' : 'Paste your key', ariaLabel: 'Steam key', maxLength: 60 }), who = el('input', { type: 'text', value: old?.steamid || '', placeholder: 'Profile link or Steam ID', ariaLabel: 'Steam profile', autocomplete: 'off', spellcheck: false, maxLength: 200 });
  const d = dialog('Connect Steam', el('div', { className: 'stack' }, el('ol', { className: 'steps' }, el('li', {}, 'Get your own key from ', out('https://steamcommunity.com/dev/apikey', 'Steam'), '. For the domain name, enter localhost. It’s personal, so don’t share it.'), el('li', {}, 'In Steam, open your profile, then Edit Profile, Privacy, and set Game details to Public if your games don’t show.'), el('li', {}, 'Paste the key and your profile link.')), field('Key', key), field('Profile', who), hint('The key and your library are encrypted with your account. Only the games you own and your play time are read. This isn’t made or endorsed by Valve.')), close => [btn('Cancel', close), btn('Connect', async () => {
    const k = key.value.trim() || old?.key || ''; if (!/^[0-9a-f]{32}$/i.test(k)) throw new Error('A Steam key is 32 letters and numbers. Copy it again.');
    if (!who.value.trim()) throw new Error('Enter your profile link or Steam ID.');
    const { steamid } = await ask(k, who.value.trim(), 'id'), { games } = await ask(k, steamid, 'games');
    if (old && old.steamid !== steamid && get('steamlib')) await remove('steamlib');
    await save({ id: 'steam', type: 'steam', key: k, steamid }); await save({ id: 'steamlib', type: 'steamlib', games: games.slice(0, 6000) }); close(); toast(`Steam connected. ${games.length} games found.`);
  }, 'primary')]);
  d.classList.add('wide'); return d;
}

// Steam games and hand-added ones together. A game rated here has an entry of its own.
export function allGames() {
  const entries = all('entry').filter(e => e.list === 'games'), byId = new Map(entries.filter(e => e.steam).map(e => [e.steam, e])), loose = new Map(entries.filter(e => !e.steam && (!e.platform || e.platform === 'Steam')).map(e => [plainTitle(e.title), e])), used = new Set();
  const out = library().map(g => { const e = byId.get(g.id) || loose.get(plainTitle(g.name)); if (e) used.add(e.id); return { title: e?.title || g.name, g, e, platform: 'Steam' }; });
  for (const e of entries) if (!used.has(e.id)) out.push({ title: e.title, e, platform: e.platform || '' });
  return out;
}
const hours = m => (m < 60 ? `${m} min` : `${Math.round(m / 60).toLocaleString()} h`);
function steamArt(id, title) {
  const base = `https://cdn.cloudflare.steamstatic.com/steam/apps/${+id}/`, i = el('img', { className: 'cover', src: base + 'library_600x900.jpg', alt: `Cover of ${title}`, loading: 'lazy', referrerPolicy: 'no-referrer' });
  i.onerror = () => { if (i.src.endsWith('header.jpg')) i.replaceWith(picture('', title)); else i.src = base + 'header.jpg'; }; return i;
}
let platform = '', status = '', sort = 'last', query = '', shown = 60;
const ADD = [...PLATFORMS.filter(p => p !== 'Steam'), 'Steam'];
export function games(root) {
  const top = el('div', { className: 'row' }), tiles = el('div', { className: 'tiles' }), note = el('p', { className: 'hint', role: 'status' }), bar = el('div', { className: 'toolbar' }), acts = el('div', { className: 'row tight listacts' }), out = el('div', { className: 'entries' }), more = el('div');
  const search = el('input', { type: 'search', placeholder: 'Search games', ariaLabel: 'Search games', value: query, oninput: () => { query = search.value; shown = 60; update(); } });
  const add = async (title, extra = {}, on = 'Other') => { if (allGames().some(x => x.platform === on && plainTitle(x.title) === plainTitle(title))) throw new Error(`${title} is already in your ${on} games.`); await save({ type: 'entry', list: 'games', title: title.slice(0, 150), platform: on, status: 0, rating: 0, fav: false, note: '', ...extra }); toast(`Added ${title}`); };
  root.append(el('div', { className: 'head' }, el('h1', { textContent: 'Games' }), top), tiles, note, bar, acts, out, more);
  // Ratings and the like are kept apart from Steam's own data.
  async function set(x, patch) { const e = x.e && get(x.e.id); if (e) await save({ ...e, ...patch }); else await save({ type: 'entry', list: 'games', title: x.title, platform: 'Steam', steam: x.g.id, status: x.g.min ? 1 : 0, rating: 0, fav: false, note: '', ...patch }); }
  const played = g => (g ? [g.min ? `${hours(g.min)} played` : 'Never played', g.last ? `Last played ${nice(iso(new Date(g.last * 1000)))}` : ''] : []);
  async function open(x) {
    if (!x.e) await set(x, {});
    const e = allGames().find(y => (x.g ? y.g?.id === x.g.id : y.e?.id === x.e.id))?.e; if (!e) return;
    details(GAMES, { ...e, platform: x.platform || e.platform }, played(x.g), () => edit(GAMES, get(e.id) || e, played(x.g)), x.g && steamArt(x.g.id, x.title));
  }
  function update() {
    const list = allGames(), lib = library(), st = steam();
    fill(top, () => [btn('Add game', () => addTitle('games', add, ADD), 'primary'), st ? btn(onPC ? 'Update from Steam' : 'Steam', async () => { if (!onPC) return connectSteam(); toast(`${await sync()} games from Steam`); }) : btn('Connect Steam', connectSteam), btn('Import list', () => importDialog(() => update()))]);
    tiles.hidden = !lib.length;
    fill(tiles, () => [['Steam games', lib.length.toLocaleString()], ['Time played', hours(lib.reduce((s, g) => s + g.min, 0))], ['Last two weeks', hours(lib.reduce((s, g) => s + (g.two || 0), 0))]].map(([l, v]) => el('div', { className: 'tile' }, el('span', { textContent: l }), el('b', { textContent: v }))));
    note.textContent = st ? `Steam updated ${nice(iso(new Date(get('steamlib')?.updated || Date.now()))).toLowerCase()}. Xbox and PlayStation have no official connection, so add or import those games.` : 'Connect Steam to bring in your library. Xbox and PlayStation have no official connection, so add or import those games.';
    const have = [...new Set(list.map(x => x.platform))];
    fill(bar, () => [search, choose('Platform', [['', 'All platforms'], ...PLATFORMS.filter(p => have.includes(p)).map(p => [p, p]), ...(have.includes('') ? [['-', 'No platform']] : [])], platform, v => { platform = v; shown = 60; document.activeElement.blur(); update(); }), choose('Show', [['', 'Everything'], ['fav', 'Favourites'], ['never', 'Never played'], ...GAMES.status.map((t, i) => [i, t])], status, v => { status = v; shown = 60; document.activeElement.blur(); update(); }), choose('Sort', [['last', 'Last played'], ['time', 'Most played'], ['rating', 'Best rated'], ['title', 'A to Z']], sort, v => { sort = v; document.activeElement.blur(); update(); })]);
    fill(acts, () => [list.length > 0 && btn('Pick one for me', () => { const p = list.filter(x => (x.e ? x.e.status === 0 : !x.g.min)); if (!p.length) throw new Error('Nothing is waiting to be played.'); const x = p[Math.floor(Math.random() * p.length)]; dialog('How about', el('p', { className: 'bigpick', textContent: x.title }), close => [btn('Close', close), btn('Start it', async () => { await set(x, { status: 1 }); close(); }, 'primary')]); }, 'plain'), missing('games').length > 0 && btn(`Fill in details (${missing('games').length})`, () => fillDialog('games'), 'plain')]);
    acts.hidden = !acts.children.length;
    const q = query.trim().toLowerCase();
    const show = list.filter(x => (!platform || x.platform === (platform === '-' ? '' : platform)) && (!q || x.title.toLowerCase().includes(q)) && (status === '' || (status === 'fav' ? x.e?.fav : status === 'never' ? x.g && !x.g.min : x.e?.status === +status)))
      .sort((a, b) => (sort === 'title' ? 0 : sort === 'time' ? (b.g?.min || 0) - (a.g?.min || 0) : sort === 'rating' ? (b.e?.fav || 0) - (a.e?.fav || 0) || (b.e?.rating || 0) - (a.e?.rating || 0) : (b.g?.last || 0) - (a.g?.last || 0)) || a.title.localeCompare(b.title));
    fill(out, () => (show.length ? show.slice(0, shown).map(x => card(x.title, x.e?.cover ? picture(x.e.cover, x.title) : x.g ? steamArt(x.g.id, x.title) : null, x.g ? (x.g.min ? `${hours(x.g.min)} played` : 'Never played') : x.platform, () => open(x), x.e, GAMES.status, patch => set(x, patch)))
      : hint(!list.length ? 'Your games show up here.' : q ? `No games match “${query.trim()}”.` : 'Nothing matches.')));
    more.replaceChildren(...(show.length > shown ? [btn(`Show more (${(show.length - shown).toLocaleString()})`, () => { shown += 120; update(); })] : []));
  }
  update(); return update;
}
