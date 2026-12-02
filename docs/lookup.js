// Finds cover art, a description and the year. TV series come from TVmaze, everything else from Wikipedia.
// Only the title being looked up is sent, and only when asked.
import { el, attempt, toast } from './util.js';
import { btn, hint, icon } from './ui.js';

const KIND = { games: ['video game', /\bgame\b/i], movies: ['film', /\b(film|movie)\b/i], series: ['television series', /\b(series|sitcom|television|tv|anime)\b/i] };
const yearIn = s => { const m = (s || '').match(/\b(18[5-9]\d|19\d\d|20\d\d)\b/); return m ? +m[1] : null; };
// In running text only trust a year right after "is a", so the year of the book isn't taken for the film.
const yearOfText = s => yearIn((s || '').match(/\b(?:is|was) (?:a|an|the) (\d{4})\b/)?.[1]);
const short = s => { s = (s || '').replace(/\s+/g, ' ').trim(); return s.length > 420 ? s.slice(0, 420).replace(/\s\S*$/, '') + '…' : s; };
export const safeCover = c => typeof c === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(c);
export const safeSource = s => s && ((s.name === 'Wikipedia' && /^https:\/\/en\.wikipedia\.org\//.test(s.url)) || (s.name === 'TVmaze' && /^https:\/\/www\.tvmaze\.com\//.test(s.url)) || (s.name === 'AniList' && /^https:\/\/anilist\.co\//.test(s.url)) || (s.name === 'Trakt' && /^https:\/\/trakt\.tv\//.test(s.url)));

async function getJson(url, signal) {
  let r;
  try { r = await fetch(url, { signal, referrerPolicy: 'no-referrer', credentials: 'omit' }); } catch (e) { if (e.name === 'AbortError') throw e; throw new Error('Could not reach the search. Check the internet connection.'); }
  if (r.status === 429) throw new Error('Too many searches. Wait a minute, then try again.');
  if (!r.ok) throw new Error('The search isn’t working right now. Try again later.');
  return r.json();
}
async function wikipedia(title, key, signal) {
  const [word, test] = KIND[key] || ['', null];
  const d = await getJson('https://en.wikipedia.org/w/api.php?' + new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', generator: 'search', gsrsearch: `${title} ${word}`.trim(), gsrlimit: '8', prop: 'pageimages|description|extracts|info', inprop: 'url', piprop: 'thumbnail', pithumbsize: '330', pilicense: 'any', pilimit: '8', exintro: '1', explaintext: '1', exsentences: '3', exlimit: '8' }), signal);
  const list = (d.query?.pages || []).sort((a, b) => a.index - b.index).filter(p => !/^(List of|Lists of)|soundtrack|\(disambiguation\)/i.test(p.title) && !/same term|disambiguation|soundtrack|^character|episodes? of|\(born |community|filmography|award/i.test(p.description || ''));
  const fits = p => !test || test.test(p.description || '') || test.test(p.title), want = title.toLowerCase(), same = p => p.title.replace(/ \([^)]*\)$/, '').toLowerCase() === want;
  const good = list.filter(p => fits(p) || same(p));
  return (test && good.length ? good : list).sort((a, b) => fits(b) - fits(a) || same(b) - same(a) || a.index - b.index).slice(0, 6).map(p => ({
    title: p.title.replace(/ \([^)]*\)$/, ''), year: yearIn(p.title) || (/born|\d{4}[–-]\d{4}/.test(p.description || '') ? null : yearIn(p.description)) || yearOfText(p.extract), sub: p.description || '', genre: '', desc: short(p.extract), image: p.thumbnail?.source || '', fit: fits(p), source: { name: 'Wikipedia', url: p.fullurl }
  }));
}
async function tvmaze(title, signal) {
  const d = await getJson('https://api.tvmaze.com/search/shows?' + new URLSearchParams({ q: title }), signal);
  return d.slice(0, 6).map(({ show: s }) => ({
    title: s.name, year: yearIn(s.premiered), sub: [s.network?.name || s.webChannel?.name, s.status].filter(Boolean).join(', '), genre: (s.genres || []).slice(0, 3).join(', '),
    desc: short(new DOMParser().parseFromString(s.summary || '', 'text/html').body.textContent), image: s.image?.medium || '', source: { name: 'TVmaze', url: s.url }
  }));
}
export async function search(title, key, signal) {
  if (key === 'series') { try { const r = await tvmaze(title, signal); if (r.length) return r; } catch (e) { if (e.name === 'AbortError') throw e; } }
  return wikipedia(title, key, signal);
}
// Downloads a picture and redraws it small, so only plain pixels are kept.
export async function cover(url, signal) {
  if (!/^https:\/\/(upload|thumb)\.wikimedia\.org\/|^https:\/\/static\.tvmaze\.com\/|^https:\/\/s4\.anilist\.co\//.test(url)) return '';
  try {
    const r = await fetch(url, { signal, referrerPolicy: 'no-referrer', credentials: 'omit' }); if (!r.ok) return '';
    const img = await createImageBitmap(await r.blob()), k = Math.min(1, 240 / img.width, 360 / img.height), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); img.close();
    const out = c.toDataURL('image/jpeg', 0.82); return safeCover(out) && out.length < 150000 ? out : '';
  } catch (e) { if (e.name === 'AbortError') throw e; return ''; }
}
export const picture = (src, title) => (safeCover(src) ? el('img', { className: 'cover', src, alt: `Cover of ${title}` }) : el('span', { className: 'cover blank', ariaHidden: 'true' }, icon('lists')));
export const sourceLink = s => safeSource(s) && el('a', { className: 'src', href: s.url, target: '_blank', rel: 'noopener noreferrer', textContent: s.name });

// Shows matches for a title; onPick gets the chosen one with its cover.
export function lookupDialog(title, key, onPick, extra) {
  const stop = new AbortController(), input = el('input', { type: 'search', value: title, ariaLabel: 'Title', maxLength: 150 }), out = el('div', { className: 'found', role: 'status' }); let run = 0;
  const find = attempt(async () => {
    const mine = ++run, q = input.value.trim(); if (!q) return;
    out.replaceChildren(hint('Searching…'));
    let list; try { list = await search(q, key, stop.signal); } catch (e) { if (e.name !== 'AbortError' && mine === run) out.replaceChildren(el('p', { className: 'error', textContent: e.message })); return; }
    if (mine !== run || !d.isConnected) return;
    if (!list.length) return out.replaceChildren(hint('Nothing found. Try a different spelling.'));
    out.replaceChildren(...list.map(x => {
      const pic = el('span', { className: 'cover blank' }), b = el('button', { type: 'button', className: 'hit', onclick: attempt(async () => { for (const n of out.children) n.disabled = true; try { x.cover = await x.loading || await cover(x.image, stop.signal); await onPick(x); d.close(); if (x.image && !x.cover) toast('The cover could not be loaded. Use Find details to try again.'); } finally { for (const n of out.children) n.disabled = false; } }) }, pic, el('span', { className: 'grow' }, el('b', { textContent: x.title + (x.year ? ` (${x.year})` : '') }), x.sub && el('small', { textContent: x.sub }), el('span', { className: 'enote', textContent: x.desc })));
      x.loading = cover(x.image, stop.signal); x.loading.then(c => { if (c && d.isConnected) pic.replaceWith(picture(c, x.title)); }, () => {});
      return b;
    }));
  });
  const d = el('dialog', { className: 'wide', ariaLabel: 'Find details' }, el('h2', { textContent: 'Find details' }), el('form', { className: 'adder', onsubmit: e => { e.preventDefault(); find(); } }, input, el('button', { className: 'primary', textContent: 'Search' })), out, el('p', { className: 'hint', textContent: `Sends this title to ${key === 'series' ? 'TVmaze, or Wikipedia if that finds nothing' : 'Wikipedia'}.` }), el('div', { className: 'row end' }, extra?.(() => d.close()), btn('Cancel', () => d.close())));
  d.addEventListener('close', () => { stop.abort(); d.remove(); });
  document.body.append(d); d.showModal(); find(); return d;
}
