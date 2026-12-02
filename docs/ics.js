// Reads calendar files (iCalendar), including repeating events, for the next weeks.
const p2 = n => String(n).padStart(2, '0');
const unescape = s => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
function lines(text) { return text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/); }
function prop(line) {
  const m = line.match(/^([A-Z0-9-]+)((?:;[^:]*)?):(.*)$/i); if (!m) return null;
  const params = {}; for (const x of m[2].slice(1).split(';').filter(Boolean)) { const [k, v = ''] = x.split('='); params[k.toUpperCase()] = v.replace(/^"|"$/g, ''); }
  return { name: m[1].toUpperCase(), params, value: m[3] };
}
// How far a time zone is from UTC at a moment, in minutes.
function offset(ms, tz) {
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms)), g = t => +f.find(x => x.type === t).value;
    return (Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second')) - ms) / 60000;
  } catch { return null; }
}
// A clock time in a named zone, as a moment.
function zoned(y, mo, d, h, mi, s, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  if (!tz) return new Date(y, mo - 1, d, h, mi, s).getTime();
  const o1 = offset(guess, tz); if (o1 === null) return new Date(y, mo - 1, d, h, mi, s).getTime();
  const o2 = offset(guess - o1 * 60000, tz); return guess - o2 * 60000;
}
function when(p) {
  const v = p.value.trim(), m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/); if (!m) return null;
  if (!m[4] || p.params.VALUE === 'DATE') return { day: `${m[1]}-${m[2]}-${m[3]}`, wall: [+m[1], +m[2], +m[3], 0, 0, 0] };
  const wall = [+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0)];
  return { wall, tz: m[7] ? 'UTC' : p.params.TZID, ms: m[7] ? Date.UTC(wall[0], wall[1] - 1, wall[2], wall[3], wall[4], wall[5]) : zoned(...wall, p.params.TZID) };
}
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const dur = v => { const m = v.match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/); return m ? (m[1] === '-' ? -1 : 1) * ((+m[2] || 0) * 604800 + (+m[3] || 0) * 86400 + (+m[4] || 0) * 3600 + (+m[5] || 0) * 60 + (+m[6] || 0)) * 1000 : 0; };
// Each start of a repeating event, as calendar days, from its first day onward.
function* repeat(rule, start) {
  const r = Object.fromEntries(rule.split(';').map(x => x.split('=')).map(([k, v]) => [k.toUpperCase(), v || '']));
  const step = Math.max(1, +r.INTERVAL || 1), by = (r.BYDAY || '').split(',').filter(Boolean).map(x => { const m = x.match(/^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/i); return m && { n: +m[1] || 0, d: DAYS.indexOf(m[2].toUpperCase()) }; }).filter(Boolean);
  const monthDays = (r.BYMONTHDAY || '').split(',').filter(Boolean).map(Number), months = (r.BYMONTH || '').split(',').filter(Boolean).map(Number);
  const first = new Date(Date.UTC(start[0], start[1] - 1, start[2]));
  for (let i = 0, guard = 0; guard < 3000; i += step, guard++) {
    let days = [];
    if (r.FREQ === 'DAILY') days = [new Date(first.getTime() + i * 864e5)];
    else if (r.FREQ === 'WEEKLY') { const w = new Date(first.getTime() + (i * 7 - first.getUTCDay()) * 864e5); days = (by.length ? by.map(b => b.d) : [first.getUTCDay()]).map(d => new Date(w.getTime() + d * 864e5)); }
    else if (r.FREQ === 'MONTHLY' || r.FREQ === 'YEARLY') {
      const span = r.FREQ === 'MONTHLY' ? [i] : (months.length ? months.map(m => i * 12 + m - start[1]) : [i * 12]);
      for (const add of span) {
        const y = start[0], mo = start[1] - 1 + add, last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
        if (by.length) for (const b of by) { const list = []; for (let d = 1; d <= last; d++) if (new Date(Date.UTC(y, mo, d)).getUTCDay() === b.d) list.push(d); const pick = b.n > 0 ? [list[b.n - 1]] : b.n < 0 ? [list[list.length + b.n]] : list; for (const d of pick) if (d) days.push(new Date(Date.UTC(y, mo, d))); }
        else for (const d of monthDays.length ? monthDays : [start[2]]) { const day = d < 0 ? last + d + 1 : d; if (day >= 1 && day <= last) days.push(new Date(Date.UTC(y, mo, day))); }
      }
    } else return;
    for (const d of days.sort((a, b) => a - b)) if (d >= first) yield [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
  }
}
const iso = ms => { const d = new Date(ms); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const hm = ms => { const d = new Date(ms); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const shiftDay = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d.getTime()); };
// Events between two days, in this device's time: [title, start day, start time or '', end day, end time or '', place].
export function readCalendar(text, fromDay, toDay, name = '') {
  const events = [], moved = new Map(); let cur = null;
  for (const line of lines(text)) {
    if (/^BEGIN:VEVENT$/i.test(line)) { cur = { ex: [] }; continue; }
    if (/^END:VEVENT$/i.test(line)) { if (cur?.start) events.push(cur); cur = null; continue; }
    if (!cur) continue; const p = prop(line); if (!p) continue;
    if (p.name === 'SUMMARY') cur.title = unescape(p.value).slice(0, 200); else if (p.name === 'LOCATION') cur.place = unescape(p.value).slice(0, 200); else if (p.name === 'UID') cur.uid = p.value;
    else if (p.name === 'DTSTART') cur.start = when(p); else if (p.name === 'DTEND') cur.end = when(p); else if (p.name === 'DURATION') cur.dur = dur(p.value);
    else if (p.name === 'RRULE') cur.rule = p.value; else if (p.name === 'STATUS') cur.cancelled = /CANCELLED/i.test(p.value);
    else if (p.name === 'EXDATE') for (const v of p.value.split(',')) { const w = when({ ...p, value: v }); if (w) cur.ex.push(w.day || iso(w.ms)); } else if (p.name === 'RECURRENCE-ID') cur.recur = when(p);
  }
  for (const e of events) if (e.recur && e.uid) moved.set(e.uid + '|' + (e.recur.day || iso(e.recur.ms)), e);
  const out = [], add = (e, s, en) => {
    if (e.cancelled) return;
    const allDay = !!e.start.day, sd = allDay ? s : iso(s), ed = allDay ? shiftDay(en, -1) : iso(Math.max(s, en - 1));
    if (ed < fromDay || sd > toDay) return;
    out.push([e.title || 'Busy', sd, allDay ? '' : hm(s), ed < sd ? sd : ed, allDay ? '' : hm(en), e.place || '', name]);
  };
  for (const e of events) {
    if (e.recur) continue;
    const len = e.start.day ? Math.max(1, e.end?.day ? Math.round((new Date(e.end.day) - new Date(e.start.day)) / 864e5) : 1) : (e.end?.ms ?? e.start.ms + (e.dur || 0)) - e.start.ms;
    if (!e.rule) { e.start.day ? add(e, e.start.day, shiftDay(e.start.day, len)) : add(e, e.start.ms, e.start.ms + len); continue; }
    const r = Object.fromEntries(e.rule.split(';').map(x => x.split('='))), until = r.UNTIL && when({ params: {}, value: r.UNTIL }), limit = +r.COUNT || Infinity; let n = 0;
    for (const [y, mo, d] of repeat(e.rule, e.start.wall)) {
      if (++n > limit) break;
      const day = `${y}-${p2(mo)}-${p2(d)}`, ms = e.start.day ? null : zoned(y, mo, d, e.start.wall[3], e.start.wall[4], e.start.wall[5], e.start.tz === 'UTC' ? 'UTC' : e.start.tz);
      if (until && (until.day ? day > until.day : ms > until.ms)) break;
      if ((e.start.day ? day : iso(ms)) > toDay) break;
      const key = e.start.day ? day : iso(ms);
      if (e.ex.includes(key)) continue;
      const over = moved.get(e.uid + '|' + key); if (over) { const o = over.start.day ? null : (over.end?.ms ?? over.start.ms + (over.dur || len)); over.start.day ? add(over, over.start.day, over.end?.day || shiftDay(over.start.day, 1)) : add(over, over.start.ms, o); continue; }
      e.start.day ? add(e, day, shiftDay(day, len)) : add(e, ms, ms + len);
    }
  }
  return out.sort((a, b) => (a[1] + a[2]).localeCompare(b[1] + b[2])).slice(0, 3000);
}
