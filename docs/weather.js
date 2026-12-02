// The forecast for a chosen city, from Open-Meteo (free for personal use, no account).
// The city is saved encrypted; only its rounded position is sent.
import { state, settings, setSetting } from './core.js';
import { el, attempt, toast, today, at, mins, span, tagsOf } from './util.js';
import { btn, hint, icon, dialog } from './ui.js';

export const place = () => { const w = settings().weather; return w && Number.isFinite(w.lat) && Number.isFinite(w.lon) ? w : null; };
let data = null, key = '', got = 0, busy = null, error = '';
async function getJson(url) {
  let r; try { r = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }); } catch { throw new Error('Could not reach the weather service.'); }
  if (!r.ok) throw new Error(r.status === 429 ? 'The weather service is busy. Try again later.' : 'The weather service isn’t working right now.');
  return r.json();
}
export async function load(force) {
  const p = place(); if (!p) { data = null; key = ''; return; }
  const k = `${p.lat},${p.lon}`;
  if (k !== key) { data = null; got = 0; key = k; }
  if (!force && data && Date.now() - got < 1800000) return;
  if (!force && error && Date.now() - got < 120000) return;
  return busy ||= (async () => {
    try {
      const d = await getJson('https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({ latitude: p.lat, longitude: p.lon, current: 'temperature_2m,weather_code', hourly: 'precipitation_probability,temperature_2m', daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max', timezone: 'auto', forecast_days: '7' }));
      if (!Array.isArray(d.daily?.time) || !Array.isArray(d.hourly?.time)) throw new Error('The weather service isn’t working right now.');
      if (key === k) { data = d; error = ''; }
    } catch (e) { error = e.message; } finally { got = Date.now(); busy = null; }
  })();
}
const KINDS = [[[0, 1], 'today', 'Clear'], [[2], 'cloudsun', 'Partly cloudy'], [[3], 'cloud', 'Cloudy'], [[45, 48], 'fog', 'Fog'], [[51, 53, 55, 56, 57], 'rain', 'Drizzle'], [[61, 63, 65, 66, 67, 80, 81, 82], 'rain', 'Rain'], [[71, 73, 75, 77, 85, 86], 'snow', 'Snow'], [[95, 96, 99], 'storm', 'Storm']];
const kind = c => KINDS.find(k => k[0].includes(c)) || [0, 'cloud', 'Cloudy'];
const deg = n => (Number.isFinite(n) ? `${Math.round(n)}°` : '');
export function dayWeather(date) {
  if (!data) return null; const i = data.daily.time.indexOf(date); if (i < 0) return null;
  const d = data.daily, [, ic, text] = kind(d.weather_code[i]), hours = data.hourly.time.map((t, j) => ({ day: t.slice(0, 10), h: +t.slice(11, 13), p: data.hourly.precipitation_probability[j] ?? 0, t: data.hourly.temperature_2m[j] })).filter(x => x.day === date);
  return { ic, text, max: d.temperature_2m_max[i], min: d.temperature_2m_min[i], rain: d.precipitation_probability_max[i] ?? 0, hours };
}
const OUTSIDE = /\b(run|running|jog|walk|hike|hiking|picnic|beach|bike|cycling|ride|football|soccer|tennis|garden|gardening|bbq|barbecue|park|swim|camping|fishing|climb|golf|outdoors?|outside)\b|τρέξιμο|περπάτημα|βόλτα|παραλία|ποδήλατο|ποδόσφαιρο|πικνίκ|κήπο|πεζοπορία/iu;
// Rain at the task's own hours when it has them, otherwise over the day.
export function rainFor(t) {
  if (!t.due || t.done || t.due < today()) return 0;
  const tags = tagsOf(t.title); if (tags.includes('inside') || !(tags.some(x => ['outside', 'outdoor', 'outdoors'].includes(x)) || OUTSIDE.test(t.title))) return 0;
  const w = dayWeather(t.due); if (!w) return 0;
  const from = t.time ? mins(t.time) : t.end ? Math.max(0, mins(t.end) - 60) : 480, to = t.time ? from + span(t) : t.end ? mins(t.end) : 1200;
  const p = Math.max(0, ...w.hours.filter(x => x.h * 60 < to && (x.h + 1) * 60 > from).map(x => x.p));
  return p >= 50 ? p : 0;
}
export const rainChip = t => { const p = rainFor(t); return p ? el('span', { className: 'rainchip', title: 'Chance of rain while you’re outside' }, icon('rain'), `Rain ${p}%`) : null; };
export function strip(date) {
  if (!place()) return null;
  const w = dayWeather(date);
  if (!w) return date === today() && error ? el('p', { className: 'hint', textContent: error }) : null;
  const now = date === today() ? data.current : null, hour = new Date().getHours(), hours = w.hours.filter(x => (now ? x.h >= hour : x.h >= 8) && (x.h - (now ? hour : 8)) % 3 === 0).slice(0, 5);
  const [, ic, text] = now ? kind(now.weather_code) : [0, w.ic, w.text];
  return el('section', { className: 'weather' }, el('span', { className: 'wicon' }, icon(ic)), el('div', { className: 'wmain' }, el('b', { textContent: now ? deg(now.temperature_2m) : `${deg(w.max)}` }), el('span', { textContent: text })), el('div', { className: 'wside' }, el('span', { textContent: `${deg(w.max)} high, ${deg(w.min)} low` }), el('span', { textContent: `${w.rain}% chance of rain` })),
    el('div', { className: 'whours' }, hours.map(x => el('span', {}, el('small', { textContent: String(x.h).padStart(2, '0') + ':00' }), el('b', { textContent: deg(x.t) }), el('small', { textContent: x.p >= 20 ? x.p + '%' : ' ' })))), el('a', { className: 'src', href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener noreferrer', textContent: `${place().name}, Open-Meteo` }));
}
export function weatherDialog() {
  const input = el('input', { type: 'search', placeholder: 'City', ariaLabel: 'City', value: place()?.name || '', maxLength: 80, autocomplete: 'off' }), out = el('div', { className: 'stack tight', role: 'status' }); let run = 0;
  const find = attempt(async () => {
    const mine = ++run, q = input.value.trim(); if (q.length < 2) return input.focus();
    out.replaceChildren(hint('Searching…'));
    let list = []; try { list = (await getJson('https://geocoding-api.open-meteo.com/v1/search?' + new URLSearchParams({ name: q, count: '8', format: 'json' }))).results || []; } catch (e) { if (mine === run) out.replaceChildren(el('p', { className: 'error', textContent: e.message })); return; }
    if (mine !== run) return;
    out.replaceChildren(...list.filter(x => Number.isFinite(x.latitude) && Number.isFinite(x.longitude)).map(x => btn([x.name, x.admin1, x.country].filter(Boolean).join(', '), async () => { if (!state.key) return; await setSetting({ weather: { name: x.name, lat: Math.round(x.latitude * 100) / 100, lon: Math.round(x.longitude * 100) / 100 } }); d.close(); toast(`Weather set to ${x.name}`); await load(true); document.dispatchEvent(new Event('weather')); }, 'left')));
    if (!list.length) out.append(hint('No city found. Check the spelling.'));
  });
  const d = dialog('Weather', el('div', { className: 'stack' }, el('form', { className: 'adder', onsubmit: e => { e.preventDefault(); find(); } }, input, el('button', { className: 'primary', textContent: 'Search' })), out, hint('The name and rough position go to Open-Meteo. Tasks that look outdoors, or have #outside, get a rain warning. Add #inside to stop it.')), close => [btn('Cancel', close)]);
  input.focus(); return d;
}
export const clearWeather = () => setSetting({ weather: null });
