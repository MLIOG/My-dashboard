// Collections: favourite films, series and anything else.
import { all, get, save, remove } from './core.js';
import { el, toast, attempt } from './util.js';
import { btn, hint, head, dialog, fill, choose, field, icon, confirmBox } from './ui.js';
import { nav, openList } from './nav.js';
import { allLists, withGames, statusName, PLATFORMS } from './listdata.js';
import { lookupDialog, picture, sourceLink } from './lookup.js';
import { importDialog, fillDialog, missing } from './importlist.js';
import { anilist, trakt, syncDialog } from './media.js';

let filter = '', sort = 'rating';
export function stars(e, onRate) {
  return el('div', { className: 'stars', role: 'group', ariaLabel: `Rating: ${e.rating || 'none'}` }, [1, 2, 3, 4, 5].map(n => { const b = el('button', { type: 'button', className: 'plain' + (n <= (e.rating || 0) ? ' on' : ''), ariaLabel: `${n} of 5 for ${e.title}`, onclick: attempt(() => onRate(n === e.rating ? 0 : n)) }, icon('star')); return b; }));
}
export function edit(l, e, extra = []) {
  const title = el('input', { type: 'text', value: e.title, maxLength: 150 }), status = choose('Status', l.status.map((s, i) => [i, s]), e.status), year = el('input', { type: 'number', value: e.year || '', min: 1850, max: 2200 }), genre = el('input', { type: 'text', value: e.genre || '', maxLength: 60 }), note = el('textarea', { value: e.note || '', rows: 4, maxLength: 3000 }), where = choose('List', withGames().map(x => [x.key, x.name]), e.list);
  const on = choose('Platform', [['', 'Not set'], ...PLATFORMS.map(p => [p, p])], e.platform || '');
  let art = { cover: e.cover || '', desc: e.desc || '', source: e.source || null };
  const desc = el('textarea', { value: art.desc, rows: 4, maxLength: 2000 }), pic = el('div', { className: 'row' });
  const draw = () => pic.replaceChildren(picture(art.cover, e.title), el('div', { className: 'stack tight' }, btn('Find details', () => lookupDialog(title.value.trim() || e.title, e.list, x => { art = { cover: x.cover || art.cover, desc: x.desc, source: x.source }; desc.value = x.desc; if (x.year) year.value = x.year; if (x.genre) genre.value = x.genre; draw(); })), art.cover ? btn('Remove cover', () => { art.cover = ''; draw(); }, 'plain') : '', sourceLink(art.source) || ''));
  draw();
  dialog('Edit', el('div', { className: 'stack' }, ...extra.filter(Boolean).map(t => el('p', { className: 'soft', textContent: t })), pic, field('Title', title), el('div', { className: 'formgrid' }, field('Status', status), field('Year', year), field('Genre', genre), field('List', where), l.key === 'games' && !e.steam && field('Platform', on)), field('Description', desc), field('What I think', note)), close => [btn('Delete', async () => { const old = get(e.id); await remove(e.id); close(); if (old) toast('Deleted', 'Undo', attempt(() => save(old))); }, 'danger'), btn('Cancel', close), btn('Save', async () => {
    if (!title.value.trim()) throw new Error('Give it a title.'); if (!get(e.id)) throw new Error('This was deleted on another device.');
    await save({ ...get(e.id), title: title.value.trim(), status: +status.value, year: +year.value || null, genre: genre.value.trim(), note: note.value.trim(), list: where.value, platform: e.steam ? e.platform : on.value, cover: art.cover, desc: desc.value.trim(), source: desc.value.trim() || art.cover ? art.source : null }); close();
  }, 'primary')]);
}
const newList = () => { const i = el('input', { type: 'text', maxLength: 40, placeholder: 'Books', ariaLabel: 'List name' }); dialog('New list', i, close => [btn('Cancel', close), btn('Create', async () => { if (!i.value.trim()) throw new Error('Give the list a name.'); const l = await save({ type: 'list', name: i.value.trim() }); close(); openList(l.id); }, 'primary')]); i.focus(); };

// What you see when you open a title. Edit is one press away.
export function details(l, e, extra = [], onEdit, art) {
  const s = l.status[e.status] || l.status[0], line = [e.platform, e.year, e.genre].filter(Boolean).join(', ');
  return dialog(e.title, el('div', { className: 'stack detail' }, el('div', { className: 'row nowrap top' }, e.cover ? picture(e.cover, e.title) : art || picture('', e.title), el('div', { className: 'stack tight grow' }, line && el('p', { className: 'soft', textContent: line }), ...extra.filter(Boolean).map(t => el('p', { textContent: t })), el('p', {}, el('span', { className: 'stage s' + (e.status ?? ''), textContent: s }), e.rating ? `  ${e.rating} of 5` : '', e.fav ? '  Favourite' : ''))),
    e.note && el('div', {}, el('h3', { textContent: 'What I think' }), el('p', { className: 'pre', textContent: e.note })), e.desc && el('div', {}, el('h3', { textContent: 'About' }), el('p', { textContent: e.desc }), sourceLink(e.source))),
  close => [btn('Close', close), btn('Edit', () => { close(); (onEdit || (() => edit(l, get(e.id) || e)))(); }, 'primary')]);
}
// Adding a title: a short dialog, so the page itself stays tidy.
export function addTitle(key, add, platforms) {
  const input = el('input', { type: 'text', placeholder: 'Title', ariaLabel: 'Title', maxLength: 150, autocomplete: 'off' }), on = platforms && choose('Platform', platforms.map(p => [p, p]), platforms.last || platforms[0]);
  const get = () => { const v = input.value.trim(); if (!v) { input.focus(); throw new Error('Type a title first.'); } return v; };
  const d = dialog(platforms ? 'Add a game' : 'Add a title', el('form', { className: 'stack', onsubmit: e => { e.preventDefault(); find(); } }, input, on && field('Platform', on), hint('Find looks up the cover, year and description.')), close => [btn('Cancel', close), btn('Add without details', async () => { if (platforms) platforms.last = on.value; await add(get(), {}, on?.value); close(); }), btn('Find', () => find(), 'primary')]);
  const find = attempt(() => { const v = get(), p = on?.value; if (platforms) platforms.last = p; d.close(); lookupDialog(v, key, x => add(x.title, { year: x.year, genre: x.genre, desc: x.desc, cover: x.cover, source: x.source }, p), close => btn('Add without details', async () => { await add(v, {}, p); close(); })); });
  input.focus(); return d;
}

let query = '';
export function lists(root) {
  const tabs = el('div', { className: 'tabs' }), bar = el('div', { className: 'toolbar' }), acts = el('div', { className: 'row tight listacts' }), out = el('div', { className: 'entries' });
  const list = () => allLists().find(l => l.key === nav.list) || allLists()[0];
  const search = el('input', { type: 'search', placeholder: 'Search this list', ariaLabel: 'Search this list', value: query, oninput: () => { query = search.value; update(); } });
  async function add(title, more = {}) {
    const l = list();
    if (all('entry').some(x => x.list === l.key && x.title.toLowerCase() === title.toLowerCase() && (!more.year || !x.year || x.year === more.year))) throw new Error(`${title} is already in ${l.name}.`);
    await save({ type: 'entry', list: l.key, title: title.slice(0, 150), status: filter === '' || filter === 'fav' ? 0 : +filter, rating: 0, fav: false, note: '', ...more });
  }
  root.append(head('Collections', btn('Add title', () => addTitle(list().key, add), 'primary'), btn('Import list', () => importDialog(k => { if (k === 'games') openList(k); else if (k) { nav.list = k; filter = ''; update(); } })), btn('New list', newList)), tabs, bar, acts, out);
  function update() {
    const l = list(), mine = all('entry').filter(e => e.list === l.key);
    nav.list = l.key;
    fill(tabs, () => allLists().map(x => { const b = btn(x.name, () => { nav.list = x.key; filter = ''; query = search.value = ''; update(); }, 'tab'); b.append(el('span', { className: 'count', textContent: all('entry').filter(e => e.list === x.key).length })); b.setAttribute('aria-pressed', x.key === l.key); return b; }));
    search.placeholder = `Search ${l.name}`;
    fill(bar, () => [search, choose('Show', [['', 'Everything'], ['fav', 'Favourites'], ...l.status.map((s, i) => [i, s])], filter, v => { filter = v; document.activeElement.blur(); update(); }), choose('Sort', [['rating', 'Best rated'], ['title', 'A to Z'], ['new', 'Newest']], sort, v => { sort = v; document.activeElement.blur(); update(); })]);
    fill(acts, () => [(anilist() || trakt()) && (l.key === 'movies' || l.key === 'series') && btn(`Update from ${[anilist() && 'AniList', trakt() && 'Trakt'].filter(Boolean).join(' and ')}`, () => syncDialog(), 'plain'), mine.some(e => e.status === 0) && btn('Pick one for me', () => { const p = mine.filter(e => e.status === 0), e = p[Math.floor(Math.random() * p.length)]; dialog('How about', el('p', { className: 'bigpick', textContent: e.title }), close => [btn('Close', close), btn('Start it', async () => { await save({ ...get(e.id), status: 1 }); close(); }, 'primary')]); }, 'plain'),
      missing(l.key).length > 0 && btn(`Fill in details (${missing(l.key).length})`, () => fillDialog(l.key), 'plain'),
      l.id && btn('Rename list', () => { const i = el('input', { type: 'text', value: l.name, maxLength: 40, ariaLabel: 'List name' }); dialog('Rename list', i, close => [btn('Cancel', close), btn('Rename', async () => { if (!i.value.trim()) throw new Error('Give the list a name.'); await save({ ...get(l.id), name: i.value.trim() }); close(); }, 'primary')]); }, 'plain'),
      l.id && btn('Delete list', () => confirmBox('Delete list?', mine.length ? `${l.name} and its ${mine.length} title${mine.length > 1 ? 's' : ''} will be deleted.` : `${l.name} will be deleted.`, 'Delete', async () => { for (const e of mine) await remove(e.id); await remove(l.id); nav.list = 'movies'; update(); }), 'plain danger')]);
    acts.hidden = !acts.children.length;
    fill(out, () => {
      const q = query.trim().toLowerCase();
      const show = mine.filter(e => (filter === '' || (filter === 'fav' ? e.fav : e.status === +filter)) && (!q || [e.title, e.genre, e.year, e.note].join(' ').toLowerCase().includes(q))).sort((a, b) => (sort === 'title' ? a.title.localeCompare(b.title) : sort === 'new' ? b.created - a.created : (b.fav || 0) - (a.fav || 0) || (b.rating || 0) - (a.rating || 0) || a.title.localeCompare(b.title)));
      return show.length ? show.map(e => card(e.title, e.cover ? picture(e.cover, e.title) : null, '', () => details(l, get(e.id) || e), e, l.status, patch => save({ ...get(e.id), ...patch }))) : hint(!mine.length ? `Add your first title to ${l.name}.` : q ? `Nothing in ${l.name} matches “${query.trim()}”.` : 'Nothing matches.');
    });
  }
  update(); return update;
}
// A title on its own: cover, name, one short line, then rating, favourite and status.
export function card(title, art, line, open, e, statuses, set) {
  return el('article', { className: 'entry' }, el('button', { type: 'button', className: 'plain left taskname entrytop', onclick: attempt(open) }, art || picture('', title), el('b', { className: 'grow', textContent: title })), line ? el('p', { className: 'cardline', textContent: line }) : '',
    el('div', { className: 'row between' }, stars({ title, rating: e?.rating || 0 }, n => set({ rating: n })), btn(e?.fav ? 'Favourite' : 'Make favourite', () => set({ fav: !e?.fav }), 'plain fav' + (e?.fav ? ' on' : ''))), btn(e ? statuses[e.status] || statuses[0] : 'Set status', () => set(e ? { status: (e.status + 1) % statuses.length } : {}), 'stage s' + (e?.status ?? '')));
}
