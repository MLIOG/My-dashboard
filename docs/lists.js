// Collections: favourite games, films, series and anything else.
import { all, get, save, remove } from './core.js';
import { el, toast, attempt } from './util.js';
import { btn, hint, head, dialog, fill, choose, field, icon, confirmBox } from './ui.js';
import { nav, openList } from './nav.js';
import { allLists, statusName } from './listdata.js';
import { lookupDialog, picture, sourceLink } from './lookup.js';
import { importDialog, fillDialog, missing } from './importlist.js';

let filter = '', sort = 'rating';
function stars(e, onRate) {
  return el('div', { className: 'stars', role: 'group', ariaLabel: `Rating: ${e.rating || 'none'}` }, [1, 2, 3, 4, 5].map(n => { const b = el('button', { type: 'button', className: 'plain' + (n <= (e.rating || 0) ? ' on' : ''), ariaLabel: `${n} of 5 for ${e.title}`, onclick: attempt(() => onRate(n === e.rating ? 0 : n)) }, icon('star')); return b; }));
}
function edit(l, e) {
  const title = el('input', { type: 'text', value: e.title, maxLength: 150 }), status = choose('Status', l.status.map((s, i) => [i, s]), e.status), year = el('input', { type: 'number', value: e.year || '', min: 1850, max: 2200 }), genre = el('input', { type: 'text', value: e.genre || '', maxLength: 60 }), note = el('textarea', { value: e.note || '', rows: 4, maxLength: 3000 }), where = choose('List', allLists().map(x => [x.key, x.name]), e.list);
  let art = { cover: e.cover || '', desc: e.desc || '', source: e.source || null };
  const desc = el('textarea', { value: art.desc, rows: 4, maxLength: 2000 }), pic = el('div', { className: 'row' });
  const draw = () => pic.replaceChildren(picture(art.cover, e.title), el('div', { className: 'stack tight' }, btn('Find details', () => lookupDialog(title.value.trim() || e.title, e.list, x => { art = { cover: x.cover || art.cover, desc: x.desc, source: x.source }; desc.value = x.desc; if (x.year) year.value = x.year; if (x.genre) genre.value = x.genre; draw(); })), art.cover ? btn('Remove cover', () => { art.cover = ''; draw(); }, 'plain') : '', sourceLink(art.source) || ''));
  draw();
  dialog('Edit', el('div', { className: 'stack' }, pic, field('Title', title), el('div', { className: 'formgrid' }, field('Status', status), field('Year', year), field('Genre', genre), field('List', where)), field('Description', desc), field('What I think', note)), close => [btn('Delete', async () => { const old = get(e.id); await remove(e.id); close(); if (old) toast('Deleted', 'Undo', attempt(() => save(old))); }, 'danger'), btn('Cancel', close), btn('Save', async () => {
    if (!title.value.trim()) throw new Error('Give it a title.'); if (!get(e.id)) throw new Error('This was deleted on another device.');
    await save({ ...get(e.id), title: title.value.trim(), status: +status.value, year: +year.value || null, genre: genre.value.trim(), note: note.value.trim(), list: where.value, cover: art.cover, desc: desc.value.trim(), source: desc.value.trim() || art.cover ? art.source : null }); close();
  }, 'primary')]);
}
const newList = () => { const i = el('input', { type: 'text', maxLength: 40, placeholder: 'Books', ariaLabel: 'List name' }); dialog('New list', i, close => [btn('Cancel', close), btn('Create', async () => { if (!i.value.trim()) throw new Error('Give the list a name.'); const l = await save({ type: 'list', name: i.value.trim() }); close(); openList(l.id); }, 'primary')]); i.focus(); };

export function lists(root) {
  const tabs = el('div', { className: 'tabs' }), bar = el('div', { className: 'row' }), out = el('div', { className: 'entries' });
  const list = () => allLists().find(l => l.key === nav.list) || allLists()[0];
  const input = el('input', { type: 'text', placeholder: 'Add a title', ariaLabel: 'Add a title', maxLength: 150, autocomplete: 'off' });
  root.append(head('Collections', btn('Import list', () => importDialog(k => { if (k) { nav.list = k; filter = ''; update(); } })), btn('New list', newList)), tabs, el('form', { className: 'adder', onsubmit: attempt(async e => {
    e.preventDefault(); const v = input.value.trim(); if (!v) return input.focus(); const l = list();
    lookupDialog(v, l.key, async x => { await add(l, x.title, { year: x.year, genre: x.genre, desc: x.desc, cover: x.cover, source: x.source }); input.value = ''; }, close => btn('Add without details', async () => { await add(l, v); input.value = ''; close(); }));
  }) }, input, el('button', { className: 'primary', textContent: 'Find' }), btn('Add', async () => { const v = input.value.trim(); if (!v) return input.focus(); await add(list(), v); input.value = ''; })), bar, out);
  async function add(l, title, more = {}) {
    if (all('entry').some(x => x.list === l.key && x.title.toLowerCase() === title.toLowerCase() && (!more.year || !x.year || x.year === more.year))) throw new Error(`${title} is already in ${l.name}.`);
    await save({ type: 'entry', list: l.key, title: title.slice(0, 150), status: filter === '' || filter === 'fav' ? 0 : +filter, rating: 0, fav: filter === 'fav', note: '', ...more });
  }
  function update() {
    const l = list(), mine = all('entry').filter(e => e.list === l.key);
    nav.list = l.key;
    fill(tabs, () => allLists().map(x => { const b = btn(x.name, () => { nav.list = x.key; filter = ''; update(); }, 'tab'); b.append(el('span', { className: 'count', textContent: all('entry').filter(e => e.list === x.key).length })); b.setAttribute('aria-pressed', x.key === l.key); return b; }));
    fill(bar, () => [choose('Show', [['', 'Everything'], ['fav', 'Favourites'], ...l.status.map((s, i) => [i, s])], filter, v => { filter = v; document.activeElement.blur(); update(); }), choose('Sort', [['rating', 'Best rated'], ['title', 'A to Z'], ['new', 'Newest']], sort, v => { sort = v; document.activeElement.blur(); update(); }),
      mine.some(e => e.status === 0) && btn('Pick one for me', () => { const p = mine.filter(e => e.status === 0), e = p[Math.floor(Math.random() * p.length)]; dialog('How about', el('p', { className: 'bigpick', textContent: e.title }), close => [btn('Close', close), btn('Start it', async () => { await save({ ...get(e.id), status: 1 }); close(); }, 'primary')]); }),
      missing(l.key).length > 0 && btn(`Fill in details (${missing(l.key).length})`, () => fillDialog(l.key)),
      l.id && btn('Rename', () => { const i = el('input', { type: 'text', value: l.name, maxLength: 40, ariaLabel: 'List name' }); dialog('Rename list', i, close => [btn('Cancel', close), btn('Rename', async () => { if (!i.value.trim()) throw new Error('Give the list a name.'); await save({ ...get(l.id), name: i.value.trim() }); close(); }, 'primary')]); }, 'plain'),
      l.id && btn('Delete list', () => confirmBox('Delete list?', mine.length ? `${l.name} and its ${mine.length} title${mine.length > 1 ? 's' : ''} will be deleted.` : `${l.name} will be deleted.`, 'Delete', async () => { for (const e of mine) await remove(e.id); await remove(l.id); nav.list = 'games'; update(); }), 'plain')]);
    fill(out, () => {
      const show = mine.filter(e => filter === '' || (filter === 'fav' ? e.fav : e.status === +filter)).sort((a, b) => (sort === 'title' ? a.title.localeCompare(b.title) : sort === 'new' ? b.created - a.created : (b.fav || 0) - (a.fav || 0) || (b.rating || 0) - (a.rating || 0) || a.title.localeCompare(b.title)));
      return show.length ? show.map(e => el('article', { className: 'entry' }, el('button', { type: 'button', className: 'plain left taskname entrytop', onclick: () => edit(l, get(e.id) || e) }, e.cover && picture(e.cover, e.title), el('span', { className: 'grow' }, el('b', { textContent: e.title }), el('small', { textContent: [e.year, e.genre].filter(Boolean).join(', ') }), (e.note || e.desc) && el('span', { className: 'enote', textContent: e.note || e.desc }))), sourceLink(e.source),
        el('div', { className: 'row between' }, stars(e, n => save({ ...get(e.id), rating: n })), btn(e.fav ? 'Favourite' : 'Make favourite', () => save({ ...get(e.id), fav: !e.fav }), 'plain fav' + (e.fav ? ' on' : ''))), btn(statusName(l, e.status), () => save({ ...get(e.id), status: (e.status + 1) % l.status.length }), 'stage s' + e.status))) : hint(mine.length ? 'Nothing matches.' : `Add your first title to ${l.name}.`);
    });
  }
  update(); return update;
}
