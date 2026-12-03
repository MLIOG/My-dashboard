// Animals: your pets, their care schedules and their history (feedings, weight, cleaning, health).
import { state, bus, all, get, save, remove } from './core.js';
import { el, toast, attempt, today, shift, at, nice, validDate } from './util.js';
import { btn, hint, head, icon, iconBtn, dialog, fill, choose, field, confirmBox } from './ui.js';
import { nav, go } from './nav.js';

export const TYPES = ['Snake', 'Lizard', 'Gecko', 'Tortoise', 'Turtle', 'Amphibian', 'Invertebrate', 'Mammal', 'Bird', 'Fish', 'Other'];
const STATUS = { active: 'Active', rehomed: 'Rehomed', passed: 'Passed away' };
export const KINDS = { feeding: 'Feedings', weight: 'Weight', cleaning: 'Cleaning', health: 'Health' };
const ONE = { feeding: 'Feeding', weight: 'Weighing', cleaning: 'Cleaning', health: 'Health check' };
const RESULT = { full: 'Ate', partial: 'Partly ate', refused: 'Refused' };
const BEHAVIOUR = [['activity', 'Activity level', ['Low', 'Medium', 'High']], ['feeding', 'Feeding response', ['Poor', 'Normal', 'Strong']], ['handling', 'Handling tolerance', ['Low', 'Medium', 'High']], ['temper', 'Temperament', ['Calm', 'Nervous', 'Defensive', 'Curious']]];

export const animals = () => all('animal').sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || a.name.localeCompare(b.name));
const logsOf = (id, kind) => all('animallog').filter(l => l.animal === id && (!kind || l.kind === kind)).sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
const ago = d => { const n = Math.round((at(today()) - at(d)) / 864e5); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? `${n} days ago` : n < 60 ? `${Math.round(n / 7)} weeks ago` : `${Math.round(n / 30)} months ago`; };
const age = d => { if (!d) return ''; const b = at(d), t = at(today()); let y = t.getFullYear() - b.getFullYear(); if (t < new Date(t.getFullYear(), b.getMonth(), b.getDate(), 12)) y--; if (y >= 1) return `${y} year${y > 1 ? 's' : ''} old`; const m = Math.max(0, (t.getFullYear() - b.getFullYear()) * 12 + t.getMonth() - b.getMonth() - (t.getDate() < b.getDate() ? 1 : 0)); return `${m} month${m === 1 ? '' : 's'} old`; };
// An animal's colour is any colour you pick. Older ones saved an urgency name, which still works.
const OLD = { must: '#d23f31', should: '#e07b28', could: '#d4a61c', wont: '#3a9356' };
export const hexOf = c => (OLD[c] || (/^#[0-9a-f]{6}$/i.test(c || '') ? c : ''));
const tinted = (node, c) => { const h = hexOf(c); if (h) { node.style.setProperty('--ac', h); node.classList.add('tinted'); } return node; };
const dot = c => tinted(el('span', { className: 'udot' }), c);
const swatch = c => (hexOf(c) ? dot(c) : null);

/* ----- care that's due ----- */
// When a schedule is next due: its last time plus the interval, or today if it was never done.
export const dueOf = s => (s.last ? shift(s.last, Math.max(1, +s.every || 1)) : today());
export function dueCare(upTo = today()) {
  const out = [];
  for (const a of animals().filter(a => a.status === 'active')) for (const s of a.schedules || []) { const d = dueOf(s); if (d <= upTo) out.push({ a, s, d }); }
  return out.sort((x, y) => x.d.localeCompare(y.d));
}
export async function markDone(a, s, extra = {}) {
  const now = get(a.id); if (!now) return;
  await save({ type: 'animallog', animal: a.id, kind: s.kind, date: today(), food: s.food || '', qty: s.qty || null, result: s.kind === 'feeding' ? 'full' : '', note: '', ...extra });
  await save({ ...now, schedules: (now.schedules || []).map(x => (x.id === s.id ? { ...x, last: today() } : x)) });
}
export const careRow = ({ a, s, d }) => el('div', { className: 'task carerow' }, dot(colorOf(a, s) || a.color), el('button', { type: 'button', className: 'plain left taskname', onclick: () => openAnimal(a.id) }, el('span', { className: 'tt' }, `${ONE[s.kind] || s.label || 'Care'}: ${a.name}`), el('small', { className: d < today() ? 'late' : '', textContent: [s.food && `${s.qty ? s.qty + ' ' : ''}${s.food}`, d < today() ? `due ${nice(d).toLowerCase()}` : 'due today'].filter(Boolean).join(', ') })), btn('Done', () => markDone(a, s).then(() => toast(`Logged for ${a.name}`)), 'plain'));
// Leaving the Animals page forgets the open animal, so the menu always lands on the list.
addEventListener('hashchange', () => { if (location.hash !== '#animals') nav.animal = null; });
export function openAnimal(id) { nav.animal = id; if (location.hash === '#animals') bus.dispatchEvent(new Event('reload')); else go('animals'); }

/* ----- photos ----- */
async function photo(file) {
  if (!/^image\//.test(file.type)) throw new Error('Choose a photo.');
  if (file.size > 25e6) throw new Error('That photo is too big.');
  const img = await createImageBitmap(file).catch(() => { throw new Error('That photo could not be opened.'); });
  const k = Math.min(1, 900 / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); img.close();
  for (const q of [0.82, 0.7, 0.55]) { const out = c.toDataURL('image/jpeg', q); if (out.length < 280000) return out; }
  throw new Error('That photo is too detailed. Try another.');
}
const safePhoto = p => typeof p === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p);
const pic = (a, cls) => (safePhoto(a.photo) ? el('img', { className: cls, src: a.photo, alt: `Photo of ${a.name}` }) : el('div', { className: cls + ' nophoto' }, icon('paw')));

// Any colour: a few quick ones, or the full picker.
const QUICK = ['#d23f31', '#e07b28', '#d4a61c', '#3a9356', '#2f7fd1', '#7a52c7', '#d14d8f', '#6b6b6b'];
function hueField(value, onPick) {
  let v = value || '';
  const pick = el('input', { type: 'color', value: v || '#3a9356', ariaLabel: 'Pick any colour', oninput: () => set(pick.value) }), row = el('div', { className: 'urow' });
  const set = c => { v = c; onPick(c); draw(); };
  const draw = () => row.replaceChildren(...['', ...QUICK].map(c => { const b = tinted(el('button', { type: 'button', className: 'uopt' + (c ? '' : ' u-none'), ariaLabel: c || 'No colour', title: c || 'No colour', onclick: () => set(c) }), c); b.setAttribute('aria-pressed', String(c.toLowerCase() === v.toLowerCase())); return b; }), el('label', { className: 'uopt custom' + (v && !QUICK.includes(v.toLowerCase()) ? ' on' : ''), title: 'Any colour' }, pick));
  draw(); return row;
}

/* ----- editing an animal ----- */
export function editAnimal(a = {}) {
  const isNew = !a.id, oldFeed = (a.schedules || []).find(x => x.kind === 'feeding'), v = { color: hexOf(a.color), photo: a.photo || '', feed: oldFeed ? { ...oldFeed } : null, touched: false };
  const name = el('input', { type: 'text', value: a.name || '', maxLength: 60, ariaLabel: 'Name' }), species = el('input', { type: 'text', value: a.species || '', maxLength: 80, placeholder: 'Corn snake', ariaLabel: 'Species' }), morph = el('input', { type: 'text', value: a.morph || '', maxLength: 80, ariaLabel: 'Morph' });
  const kind = choose('Type', TYPES.map(t => [t, t]), a.kind || 'Snake'), sex = choose('Sex', [['unknown', 'Unknown'], ['female', 'Female'], ['male', 'Male']], a.sex || 'unknown'), status = choose('Status', Object.entries(STATUS), a.status || 'active');
  const birth = el('input', { type: 'date', value: a.birth || '' }), got = el('input', { type: 'date', value: a.acquired || '' }), from = el('input', { type: 'text', value: a.from || '', maxLength: 80 });
  const warm = el('input', { type: 'number', value: a.warm ?? '', step: 0.5, ariaLabel: 'Warm side °C' }), cold = el('input', { type: 'number', value: a.cold ?? '', step: 0.5, ariaLabel: 'Cool side °C' }), hum = el('input', { type: 'number', value: a.humidity ?? '', min: 0, max: 100, ariaLabel: 'Humidity %' }), size = el('input', { type: 'text', value: a.size || '', maxLength: 40, placeholder: '100×50×50 cm' });
  const preview = el('div', { className: 'photoedit' }), file = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: attempt(async () => { const f = file.files[0]; file.value = ''; if (f) { v.photo = await photo(f); drawPhoto(); } }) });
  const drawPhoto = () => preview.replaceChildren(pic({ name: name.value || 'animal', photo: v.photo }, 'thumb'), el('div', { className: 'stack tight' }, btn(v.photo ? 'Change photo' : 'Add photo', () => file.click()), v.photo && btn('Remove photo', () => { v.photo = ''; drawPhoto(); }, 'plain'), file));
  drawPhoto();
  const feedBtn = el('button', { type: 'button', className: 'feedbtn', onclick: () => eatingDialog(v, drawFeed) }), drawFeed = () => feedBtn.replaceChildren(dot(v.color), el('span', { className: 'grow', textContent: v.feed ? `Every ${v.feed.every} day${v.feed.every > 1 ? 's' : ''}${v.feed.food ? ', ' + (v.feed.qty ? v.feed.qty + ' ' : '') + v.feed.food : ''}` : 'Set up feeding days and a colour' }), icon('right'));
  drawFeed();
  const d = dialog(isNew ? 'Add animal' : `Edit ${a.name}`, el('div', { className: 'stack' }, preview, field('Name', name), el('div', { className: 'formgrid' }, field('Type', kind), field('Species', species), field('Morph', morph), field('Sex', sex), field('Born', birth), field('Got on', got), field('Got from', from), field('Status', status)), el('h3', { textContent: 'Habitat' }), el('div', { className: 'formgrid' }, field('Warm side °C', warm), field('Cool side °C', cold), field('Humidity %', hum), field('Size', size)), field('Eating schedule', feedBtn)),
    close => [!isNew && btn('Delete', () => { close(); confirmBox(`Delete ${a.name}?`, `${a.name} and all ${logsOf(a.id).length} log entries will be deleted.`, 'Delete', async () => { for (const l of logsOf(a.id)) await remove(l.id); await remove(a.id); nav.animal = null; bus.dispatchEvent(new Event('reload')); toast(`${a.name} deleted`); }); }, 'danger'), btn('Cancel', close), btn(isNew ? 'Add' : 'Save', async () => {
      if (!name.value.trim()) throw new Error('Give your animal a name.');
      for (const x of [birth, got]) if (x.value && !validDate(x.value)) throw new Error('Check the dates.');
      const num = x => (x.value === '' ? null : Math.round(+x.value * 10) / 10);
      const n = await save({ ...(get(a.id) || { type: 'animal', schedules: [], behaviour: {} }), name: name.value.trim(), kind: kind.value, species: species.value.trim(), morph: morph.value.trim(), sex: sex.value, birth: birth.value || null, acquired: got.value || null, from: from.value.trim(), status: status.value, warm: num(warm), cold: num(cold), humidity: num(hum), size: size.value.trim(), color: v.color, photo: v.photo, schedules: withFeed(get(a.id)?.schedules || [], v) });
      close(); if (isNew) openAnimal(n.id);
    }, 'primary')].filter(Boolean));
  d.classList.add('wide'); name.focus(); return d;
}
// The small Eating schedule window: how often, what, and the colour it shows in on the calendar.
function eatingDialog(v, done) {
  const f = v.feed || { every: 7, last: null, food: '', qty: 1 }; let color = hexOf(f.color) || v.color;
  const every = el('input', { type: 'number', value: f.every || 7, min: 1, max: 365 }), last = el('input', { type: 'date', value: f.last || '' }), food = el('input', { type: 'text', value: f.food || '', maxLength: 60, placeholder: 'Adult mouse' }), qty = el('input', { type: 'number', value: f.qty ?? 1, min: 0, max: 999 });
  dialog('Eating schedule', el('div', { className: 'stack' }, el('div', { className: 'formgrid' }, field('Every how many days', every), field('Last fed', last), field('Food', food), field('How many', qty)), field('Colour on the calendar', hueField(color, c => { color = c; })), hint('Feeding days take this colour on the calendar. Tasks on the same day still show as a dot.')),
    close => [v.feed && btn('Remove', () => { v.feed = null; v.touched = true; close(); done(); }, 'danger'), btn('Cancel', close), btn('Done', () => {
      if (!(+every.value >= 1)) throw new Error('Choose how many days between feedings.');
      if (last.value && !validDate(last.value)) throw new Error('Check the date.');
      v.feed = { ...f, every: Math.round(+every.value), last: last.value || null, food: food.value.trim(), qty: +qty.value || null, color }; v.color = color; v.touched = true; close(); done();
    }, 'primary')].filter(Boolean));
}
function withFeed(list, v) {
  if (!v.touched) return list;
  const old = list.find(x => x.kind === 'feeding');
  if (!v.feed) return list.filter(x => x !== old);
  return old ? list.map(x => (x === old ? { ...old, ...v.feed } : x)) : [...list, { id: crypto.randomUUID(), kind: 'feeding', label: '', ...v.feed }];
}
// Feeding days between two dates, for the calendar: { '2026-12-04': ['must', ...] }.
export const colorOf = (a, s) => hexOf(s.color) || (s.kind === 'feeding' ? hexOf(a.color) : '');
export const careName = (a, s) => `${ONE[s.kind] || s.label || 'Care'}: ${a.name}`;
// Care between two dates, for the calendar: { '2026-12-04': [{ a, s, c }] }. Anything overdue counts as today.
export function careDays(from, to) {
  const out = {};
  for (const a of animals().filter(a => a.status === 'active')) for (const s of a.schedules || []) {
    const n = Math.max(1, +s.every || 1); let d = dueOf(s); if (d < today()) d = today();
    for (let i = 0; d <= to && i < 400; i++, d = shift(d, n)) if (d >= from) (out[d] ??= []).push({ a, s, c: colorOf(a, s) });
  }
  return out;
}
// The care rows for one day in the calendar's day list. Today and earlier get a Done button.
export function careOn(date) {
  const list = careDays(date, date)[date] || [];
  return list.map(({ a, s, c }) => (date <= today() ? careRow({ a, s, d: dueOf(s) }) : el('div', { className: 'task carerow' }, dot(c), el('button', { type: 'button', className: 'plain left taskname', onclick: () => openAnimal(a.id) }, el('span', { className: 'tt', textContent: careName(a, s) }), s.food && el('small', { textContent: `${s.qty ? s.qty + ' ' : ''}${s.food}` })))));
}

/* ----- logging ----- */
export function logDialog(animalId, kind = 'feeding', old) {
  const list = animals().filter(a => a.status === 'active' || a.id === animalId); if (!list.length) throw new Error('Add an animal first.');
  const who = choose('Animal', list.map(a => [a.id, a.name]), animalId || list[0].id), what = choose('What', Object.entries(ONE), old?.kind || kind), date = el('input', { type: 'date', value: old?.date || today() });
  const foods = [...new Set(all('animallog').filter(l => l.food).map(l => l.food))].slice(0, 50), dl = el('datalist', { id: 'foods' }, foods.map(f => el('option', { value: f })));
  const food = el('input', { type: 'text', value: old?.food || '', maxLength: 60, placeholder: 'Adult mouse' }), qty = el('input', { type: 'number', value: old?.qty ?? 1, min: 0, max: 999 }), result = choose('Result', Object.entries(RESULT), old?.result || 'full');
  const grams = el('input', { type: 'number', value: old?.grams ?? '', min: 0, step: 0.1 }), note = el('textarea', { rows: 3, value: old?.note || '', maxLength: 1000, placeholder: 'Anything worth remembering, like a shed or a vet visit' });
  food.setAttribute('list', 'foods');
  const parts = { feeding: [field('Food', food), field('How many', qty), field('Result', result)], weight: [field('Weight in grams', grams)] }, box = el('div', { className: 'formgrid' });
  const draw = () => box.replaceChildren(field('Animal', who), field('What', what), field('Date', date), ...(parts[what.value] || []));
  what.onchange = draw; draw();
  return dialog(old ? 'Edit entry' : 'Log', el('div', { className: 'stack' }, box, dl, field('Notes', note)), close => [old && btn('Delete', async () => { const o = get(old.id); await remove(old.id); close(); if (o) toast('Entry deleted', 'Undo', attempt(() => save(o))); }, 'danger'), btn('Cancel', close), btn('Save', async () => {
    if (!validDate(date.value)) throw new Error('Choose a date.');
    const k = what.value; if (k === 'feeding' && !food.value.trim()) throw new Error('What did you feed?'); if (k === 'weight' && !(+grams.value > 0)) throw new Error('Enter the weight in grams.');
    await save({ ...(old ? get(old.id) || old : { type: 'animallog' }), animal: who.value, kind: k, date: date.value, food: k === 'feeding' ? food.value.trim() : '', qty: k === 'feeding' ? +qty.value || null : null, result: k === 'feeding' ? result.value : '', grams: k === 'weight' ? Math.round(+grams.value * 10) / 10 : null, note: note.value.trim() });
    const a = get(who.value), s = (a?.schedules || []).find(x => x.kind === k); // a log also counts for the matching schedule
    if (a && s && (!s.last || date.value > s.last)) await save({ ...a, schedules: a.schedules.map(x => (x.id === s.id ? { ...x, last: date.value } : x)) });
    close(); toast('Logged');
  }, 'primary')].filter(Boolean));
}
function scheduleDialog(a, s = {}) {
  const kind = { value: s.kind || 'feeding' }, every = el('input', { type: 'number', value: s.every || 7, min: 1, max: 365 }), last = el('input', { type: 'date', value: s.last || '' }), food = el('input', { type: 'text', value: s.food || '', maxLength: 60, placeholder: 'Adult mouse' }), qty = el('input', { type: 'number', value: s.qty ?? 1, min: 0, max: 999 });
  let color = s.id ? colorOf(a, s) : '';
  dialog(s.id ? 'Edit feeding schedule' : 'New feeding schedule', el('div', { className: 'stack' }, el('div', { className: 'formgrid' }, field('Every how many days', every), field('Last fed', last), field('Food', food), field('How many', qty)), field('Colour on the calendar', hueField(color, c => { color = c; }))), close => [s.id && btn('Delete', async () => { const n = get(a.id); await save({ ...n, schedules: n.schedules.filter(x => x.id !== s.id) }); close(); }, 'danger'), btn('Cancel', close), btn('Save', async () => {
    if (!(+every.value >= 1)) throw new Error('Choose how many days between feedings.'); if (last.value && !validDate(last.value)) throw new Error('Check the date.');
    const n = get(a.id), x = { id: s.id || crypto.randomUUID(), kind: kind.value, label: s.label || '', every: Math.round(+every.value), last: last.value || null, food: food.value.trim(), qty: +qty.value || null, color };
    await save({ ...n, ...(kind.value === 'feeding' && color && !(n.schedules || []).some(y => y.kind === 'feeding' && y.id !== x.id) ? { color } : {}), schedules: s.id ? n.schedules.map(y => (y.id === s.id ? x : y)) : [...(n.schedules || []), x] }); close();
  }, 'primary')].filter(Boolean));
}
function behaviourDialog(a) {
  const b = { ...(a.behaviour || {}) }, sels = BEHAVIOUR.map(([k, l, opts]) => [k, choose(l, [['', 'Not set'], ...opts.map(o => [o, o])], b[k] || '')]), notes = el('textarea', { rows: 4, value: a.notes || '', maxLength: 3000 });
  dialog('Behaviour', el('div', { className: 'stack' }, el('div', { className: 'formgrid' }, sels.map(([k, s], i) => field(BEHAVIOUR[i][1], s))), field('Notes', notes)), close => [btn('Cancel', close), btn('Save', async () => { await save({ ...get(a.id), behaviour: Object.fromEntries(sels.map(([k, s]) => [k, s.value])), notes: notes.value.trim() }); close(); }, 'primary')]);
}

/* ----- the pages ----- */
let typeFilter = '', query = '', tab = 'feeding';
export function animalsView(root) {
  const a = nav.animal && get(nav.animal);
  return a ? detail(root, a) : list(root);
}
function lastFed(id) { const l = logsOf(id, 'feeding').find(x => x.result !== 'refused'); return l ? `Fed ${ago(l.date)}` : 'Not fed yet'; }
function list(root) {
  const search = el('input', { type: 'search', placeholder: 'Search by name or species', ariaLabel: 'Search animals', value: query, oninput: () => { query = search.value; update(); } }), chips = el('div', { className: 'tabs' }), out = el('div', { className: 'animalgrid' }), due = el('div');
  root.append(head('Animals', btn('Logs', () => go('animallogs')), btn('Add animal', () => editAnimal(), 'primary')), due, search, chips, out);
  function update() {
    const l = animals(), q = query.trim().toLowerCase(), have = new Set(l.map(a => a.kind));
    fill(due, () => { const c = dueCare(); return c.length ? el('div', { className: 'dsect' }, el('h3', { textContent: 'Care due' }), c.map(careRow)) : null; });
    fill(chips, () => [['', 'All'], ...TYPES.filter(t => have.has(t)).map(t => [t, t])].map(([k, n]) => { const b = btn(n, () => { typeFilter = k; update(); }, 'tab'); b.setAttribute('aria-pressed', String(typeFilter === k)); return b; }));
    const show = l.filter(a => (!typeFilter || a.kind === typeFilter) && (!q || [a.name, a.species, a.morph].join(' ').toLowerCase().includes(q)));
    fill(out, () => (show.length ? show.map(a => tinted(el('button', { type: 'button', className: 'animalcard', onclick: () => openAnimal(a.id) }, pic(a, 'animalpic'), el('div', { className: 'animalinfo' }, el('div', { className: 'row between nowrap' }, el('b', { textContent: a.name }), el('span', { className: 'astatus ' + a.status, textContent: STATUS[a.status] })), el('span', { className: 'soft', textContent: [a.species || a.kind, a.sex !== 'unknown' && (a.sex === 'female' ? '♀' : '♂')].filter(Boolean).join(' ') }), a.morph && el('small', { textContent: a.morph }), el('small', { textContent: lastFed(a.id) }))), a.color)) : hint(l.length ? 'No animals match.' : 'Add your first animal to keep track of feedings, weight, cleaning and health.')));
  }
  update(); return update;
}
function detail(root, a0) {
  const box = el('div', { className: 'stack' });
  root.append(el('div', { className: 'head' }, el('div', { className: 'row tight' }, iconBtn('left', 'All animals', () => { nav.animal = null; bus.dispatchEvent(new Event('reload')); }), el('h1', { textContent: a0.name })), el('div', { className: 'row tight' }, btn('Log', () => logDialog(a0.id, tab)), btn('Edit', () => editAnimal(get(a0.id) || a0), 'primary'))), box);
  function update() {
    const a = get(a0.id); if (!a) { nav.animal = null; return bus.dispatchEvent(new Event('reload')); }
    const card = (ic, title, action, ...kids) => el('section', { className: 'acard' }, el('div', { className: 'row between' }, el('h2', {}, icon(ic), title), action), kids);
    const info = (l, v) => v && el('div', {}, el('small', { textContent: l }), el('b', { textContent: v }));
    const logs = logsOf(a.id, tab);
    fill(box, () => [
      tinted(el('div', { className: 'ahero' }, pic(a, 'heropic'), el('div', { className: 'stack tight' }, el('div', { className: 'row' }, swatch(a.color), el('span', { className: 'astatus ' + a.status, textContent: STATUS[a.status] }), el('span', { className: 'soft', textContent: lastFed(a.id) })),
        el('div', { className: 'infogrid' }, info('Species', a.species || a.kind), info('Morph', a.morph), info('Sex', a.sex === 'female' ? '♀ Female' : a.sex === 'male' ? '♂ Male' : ''), info('Born', a.birth && `${nice(a.birth)} (${age(a.birth)})`), info('Got on', a.acquired && nice(a.acquired)), info('Got from', a.from)))), a.color),
      card('home', 'Habitat', iconBtn('note', 'Edit habitat', () => editAnimal(a)), el('div', { className: 'infogrid three' }, info('Warm side', a.warm != null && `${a.warm} °C`), info('Cool side', a.cold != null && `${a.cold} °C`), info('Humidity', a.humidity != null && `${a.humidity}%`), info('Size', a.size)) , a.warm == null && a.cold == null && !a.size && hint('Add temperatures and size with Edit.')),
      card('calendar', 'Feeding schedule', iconBtn('plus', 'New feeding schedule', () => scheduleDialog(a)), (a.schedules || []).length ? (a.schedules || []).map(s => { const d = dueOf(s); return el('div', { className: 'task' }, el('button', { type: 'button', className: 'plain left taskname', onclick: () => scheduleDialog(a, s) }, el('span', { className: 'tt', textContent: `${ONE[s.kind] || s.label}, every ${s.every} day${s.every > 1 ? 's' : ''}` }), el('small', { className: d < today() ? 'late' : '', textContent: [s.food && `${s.qty ? s.qty + ' ' : ''}${s.food}`, d <= today() ? (d < today() ? `Due ${nice(d).toLowerCase()}` : 'Due today') : `Next ${nice(d).toLowerCase()}`].filter(Boolean).join(', ') })), d <= today() && btn('Done', () => markDone(a, s), 'plain')); }) : hint('No feeding schedule yet. Add one to see feedings on Today and the calendar when they’re due.')),
      card('clock', 'History', iconBtn('plus', 'Log', () => logDialog(a.id, tab)), el('div', { className: 'tabs' }, Object.entries(KINDS).map(([k, n]) => { const b = btn(n, () => { tab = k; update(); }, 'tab'); b.setAttribute('aria-pressed', String(tab === k)); return b; })),
        logs.length ? logs.slice(0, 50).map(l => el('button', { type: 'button', className: 'plain logrow', onclick: () => logDialog(a.id, l.kind, l) }, el('span', { className: 'grow' }, l.kind === 'feeding' ? `${l.qty ? l.qty + ' ' : ''}${l.food}` : l.kind === 'weight' ? `${l.grams} g` : l.note || ONE[l.kind], l.kind !== 'health' && l.note && el('small', { textContent: l.note })), l.result && el('span', { className: 'res ' + l.result, textContent: RESULT[l.result] }), el('span', { className: 'soft num', textContent: nice(l.date) }))) : hint(`No ${KINDS[tab].toLowerCase()} logged yet.`), tab === 'weight' && weightChart(logs)),
      card('pulse', 'Behaviour', iconBtn('note', 'Edit behaviour', () => behaviourDialog(a)), el('div', { className: 'infogrid' }, BEHAVIOUR.map(([k, l]) => info(l, a.behaviour?.[k]))), a.notes && el('p', { className: 'pre', textContent: a.notes }), !Object.values(a.behaviour || {}).some(Boolean) && !a.notes && hint('Nothing noted yet.'))
    ]);
  }
  update(); return update;
}
function weightChart(logs) {
  const pts = logs.filter(l => l.grams > 0).slice(0, 24).reverse(); if (pts.length < 2) return null;
  const W = 600, H = 140, min = Math.min(...pts.map(p => p.grams)), max = Math.max(...pts.map(p => p.grams)), span = max - min || 1, x = i => 30 + (i * (W - 60)) / (pts.length - 1), y = g => 18 + (1 - (g - min) / span) * (H - 44);
  const NS = 'http://www.w3.org/2000/svg', mk = (t, a) => { const n = document.createElementNS(NS, t); for (const k in a) n.setAttribute(k, a[k]); return n; };
  const s = mk('svg', { viewBox: `0 0 ${W} ${H}`, class: 'wchart', role: 'img', 'aria-label': `Weight from ${min} g to ${max} g` });
  s.append(mk('line', { x1: 30, x2: W - 30, y1: H - 26, y2: H - 26, class: 'axis' }), mk('polyline', { points: pts.map((p, i) => `${x(i)},${y(p.grams)}`).join(' '), class: 'wline' }));
  pts.forEach((p, i) => { const c = mk('circle', { cx: x(i), cy: y(p.grams), r: 4, class: 'wdot' }); const t = mk('title', {}); t.textContent = `${nice(p.date)}: ${p.grams} g`; c.append(t); s.append(c); });
  for (const [i, anchor] of [[0, 'start'], [pts.length - 1, 'end']]) { const t = mk('text', { x: x(i), y: H - 8, 'text-anchor': anchor, class: 'wlabel' }); t.textContent = `${pts[i].grams} g, ${nice(pts[i].date)}`; s.append(t); }
  return el('div', { className: 'chartbox' }, s);
}
let logAnimal = '', logKind = '';
export function animalLogs(root) {
  const bar = el('div', { className: 'toolbar' }), out = el('div', { className: 'stack tight' });
  root.append(head('Animal logs', btn('All animals', () => { nav.animal = null; go('animals'); }), btn('Log feeding', () => logDialog(logAnimal || undefined, 'feeding'), 'primary')), bar, out);
  function update() {
    const l = animals();
    fill(bar, () => [choose('Animal', [['', 'All animals'], ...l.map(a => [a.id, a.name])], logAnimal, v => { logAnimal = v; update(); }), choose('What', [['', 'Everything'], ...Object.entries(KINDS)], logKind, v => { logKind = v; update(); })]);
    const logs = all('animallog').filter(x => (!logAnimal || x.animal === logAnimal) && (!logKind || x.kind === logKind)).sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created).slice(0, 300);
    fill(out, () => (logs.length ? logs.map(x => { const a = get(x.animal); return tinted(el('button', { type: 'button', className: 'logcard', onclick: () => logDialog(x.animal, x.kind, x) }, el('div', { className: 'row between nowrap' }, el('b', { textContent: a?.name || 'Removed animal' }), x.result && el('span', { className: 'res ' + x.result, textContent: RESULT[x.result] })), el('span', { textContent: x.kind === 'feeding' ? `${x.qty ? x.qty + ' ' : ''}${x.food}` : x.kind === 'weight' ? `${ONE.weight}: ${x.grams} g` : `${ONE[x.kind]}${x.note ? ': ' + x.note : ''}` }), el('small', { textContent: at(x.date).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) })), a?.color); }) : hint(l.length ? 'Nothing logged yet.' : 'Add an animal first, on the Animals page.')));
  }
  update(); return update;
}
export { state };
