// Imports a bank's CSV or spreadsheet into Finance. The file is read on this device only.
import { all, save, remove, settings, setSetting } from './core.js';
import { el, attempt, toast, validDate } from './util.js';
import { btn, hint, choose, field } from './ui.js';
import { readTable } from './listfiles.js';
import { money } from './money.js';
import { nav } from './nav.js';

const p2 = n => String(n).padStart(2, '0');
// Columns in several languages, since banks name them differently.
const NAMES = {
  date: /^(booking |transaction |posting |value |posted |completed )?date|^date|ημερομηνία|ημ\/νία|buchungstag|buchungsdatum|^fecha|^datum|^data\b/i,
  amount: /^(transaction )?amount|^amount|ποσό|betrag|importe|montant|importo|bedrag/i,
  debit: /^debit|money out|paid out|withdrawal|χρέωση|^soll|cargo|débit/i,
  credit: /^credit|money in|paid in|deposit|πίστωση|^haben|abono|crédit/i,
  text: /description|details|payee|merchant|narrative|^name|beneficiary|counterparty|αιτιολογία|περιγραφή|verwendungszweck|empfänger|concepto|libellé|omschrijving|memo|reference/i,
  currency: /^currency|νόμισμα|währung|moneda|devise|valuta/i
};
const plain = s => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
// Same shop, different day: drop card numbers, dates and long codes.
export const merchant = s => plain(s).replace(/\d{2}[./-]\d{2}([./-]\d{2,4})?/g, ' ').replace(/[*#x]*\d[\d*x-]{3,}/g, ' ').replace(/\b(pos|card|visa|mastercard|purchase|payment|contactless|debit|αγορα|καρτα)\b/gu, ' ').replace(/[^\p{L}\p{N}&' ]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'other';
const RULES = [['Groceries', /supermarket|market|lidl|aldi|tesco|sklavenitis|σκλαβενιτ|βασιλοπουλ|ab vassil|masouti|μασουτ|carrefour|grocery|rewe|edeka|mercadona/], ['Eating out', /restaurant|cafe|coffee|starbucks|mcdonald|burger|pizza|wolt|efood|uber ?eats|deliveroo|bakery|taverna|bar\b|εστιατ|καφε/], ['Transport', /uber|taxi|beat\b|bolt|metro|bus|train|railway|shell|bp\b|esso|eko\b|avin|parking|toll|fuel|petrol|διοδια/], ['Bills', /electric|water|gas\b|internet|vodafone|cosmote|nova\b|wind\b|telekom|dei\b|δεη|ευδαπ|insurance|phone/], ['Rent', /\brent\b|ενοικιο|miete/], ['Fun', /netflix|spotify|steam|playstation|xbox|nintendo|cinema|disney|hbo|prime video|twitch|epic games/], ['Health', /pharmac|farmak|φαρμακ|doctor|dentist|clinic|hospital|gym\b|fitness/], ['Shopping', /amazon|zara|h&m|ikea|skroutz|public\b|plaisio|ebay|aliexpress|shein|clothing|jumbo/]];
const INC = [['Salary', /salary|payroll|wage|μισθο|gehalt|nomina/], ['Gift', /gift|δωρο/]];

export function parseSigned(v, raw) {
  if (typeof v === 'number') return Math.round(v * 100);
  let s = String(v ?? '').trim().replace(/[−–]/g, '-'); if (!s) return null;
  if (raw && /^-?\d+(\.\d+)?(e-?\d+)?$/i.test(s)) return Math.round(Number(s) * 100);
  const neg = /^\(.*\)$|-/.test(s) || /\b(dr|χ)\.?$/i.test(s); s = s.replace(/[^\d.,]/g, ''); if (!/\d/.test(s)) return null;
  const d = Math.max(s.lastIndexOf(','), s.lastIndexOf('.')), both = s.includes(',') && s.includes('.'), many = (s.match(/[.,]/g) || []).length > 1;
  // The last mark is the decimal one, unless it's a lone thousands mark like 1.234
  const dec = d >= 0 && (both || (!many && s.length - d - 1 <= 2)) ? d : -1;
  const whole = (dec < 0 ? s : s.slice(0, dec)).replace(/[.,]/g, ''), cents = dec < 0 ? '' : s.slice(dec + 1);
  if (cents.length > 3) return null;
  const n = Math.round(Number(`${whole || 0}.${cents || 0}`) * 100);
  return !Number.isFinite(n) || n > 1e11 ? null : neg ? -n : n;
}
export function parseDate(v, order, raw) {
  const s = String(v ?? '').trim(); let m;
  if (raw && /^\d{5}(\.\d+)?$/.test(s) && +s > 20000 && +s < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 864e5); return d.toISOString().slice(0, 10); } // spreadsheets count days
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) { const t = `${m[1]}-${p2(m[2])}-${p2(m[3])}`; return validDate(t) ? t : null; }
  if ((m = s.match(/^(\d{4})(\d{2})(\d{2})$/))) { const t = `${m[1]}-${m[2]}-${m[3]}`; return validDate(t) ? t : null; }
  if ((m = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})\b/))) { const y = m[3].length === 2 ? '20' + m[3] : m[3], t = order === 'mdy' ? `${y}-${p2(m[1])}-${p2(m[2])}` : `${y}-${p2(m[2])}-${p2(m[1])}`; return validDate(t) ? t : null; }
  if ((m = s.match(/^(\d{1,2})[ -]([a-z]{3})[a-z]*[ -](\d{2,4})\b/i))) { const i = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[2].toLowerCase()); if (i >= 0) { const t = `${m[3].length === 2 ? '20' + m[3] : m[3]}-${p2(i + 1)}-${p2(m[1])}`; return validDate(t) ? t : null; } }
  return null;
}
export function layout(rows) {
  let best = -1, score = 0; // banks often put a few lines above the real headings
  rows.slice(0, 40).forEach((r, i) => { const n = Object.values(NAMES).filter(re => r.some(c => re.test(String(c).trim()))).length; if (n > score) { score = n; best = i; } });
  if (score < 2) throw new Error('That doesn’t look like a bank file. It needs columns for the date and the amount.');
  const head = rows[best].map(c => String(c).trim()), body = rows.slice(best + 1).filter(r => r.some(c => String(c).trim())), taken = new Set();
  const col = re => { const i = head.findIndex((h, j) => !taken.has(j) && re.test(h)); if (i >= 0) taken.add(i); return i; };
  const c = { date: col(NAMES.date), currency: col(NAMES.currency), debit: col(NAMES.debit), credit: col(NAMES.credit), amount: col(NAMES.amount), text: col(NAMES.text) };
  if (c.amount >= 0 && (c.debit < 0 || c.credit < 0)) c.debit = c.credit = -1; else if (c.debit >= 0 && c.credit >= 0) c.amount = -1;
  const firsts = body.map(r => String(r[c.date] ?? '').match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ]/)).filter(Boolean), order = firsts.some(m => +m[1] > 12) ? 'dmy' : firsts.some(m => +m[2] > 12) ? 'mdy' : 'dmy';
  return { head: head.map((h, i) => h || `Column ${i + 1}`), body, c, order, sure: firsts.some(m => +m[1] > 12 || +m[2] > 12) || !firsts.length };
}
export function readTx(l, raw, flip) {
  const out = []; let bad = 0, foreign = 0; const cur = settings().currency;
  for (const r of l.body) {
    const date = parseDate(r[l.c.date], l.order, raw); let cents = null;
    if (l.c.amount >= 0) cents = parseSigned(r[l.c.amount], raw); else { const d = parseSigned(r[l.c.debit], raw), k = parseSigned(r[l.c.credit], raw); if (d || k) cents = Math.abs(k || 0) - Math.abs(d || 0); }
    if (!date || !cents) { bad++; continue; }
    const other = l.c.currency >= 0 && String(r[l.c.currency]).trim().toUpperCase(); if (other && /^[A-Z]{3}$/.test(other) && other !== cur) { foreign++; continue; }
    if (flip) cents = -cents;
    out.push({ date, cents: Math.abs(cents), kind: cents > 0 ? 'income' : 'expense', note: String(l.c.text >= 0 ? r[l.c.text] : '').replace(/\s+/g, ' ').trim().slice(0, 100) });
  }
  return { out, bad, foreign };
}
export function guessCat(t) {
  const m = merchant(t.note), saved = settings().bankRules?.[t.kind + '|' + m]; if (saved) return saved;
  const before = all('tx').filter(x => x.kind === t.kind && x.note && merchant(x.note) === m).at(-1); if (before) return before.cat;
  return (t.kind === 'income' ? INC : RULES).find(r => r[1].test(m))?.[0] || 'Other';
}
// Counts what's already saved, so importing the same file twice adds nothing, while two equal purchases in one day both stay.
export function fresh(list) {
  const key = t => `${t.date}|${t.kind}|${t.cents}|${merchant(t.note || '')}`, have = {}; for (const t of all('tx')) have[key(t)] = (have[key(t)] || 0) + 1;
  return list.filter(t => { const k = key(t); if (have[k] > 0) { have[k]--; return false; } return true; });
}
export function bankDialog(done) {
  const d = el('dialog', { className: 'wide', ariaLabel: 'Import bank file' }); d.addEventListener('close', () => d.remove());
  function start() {
    const file = el('input', { type: 'file', accept: '.csv,.tsv,.txt,.xlsx,.ods', hidden: true, onchange: attempt(async () => { const f = file.files[0]; file.value = ''; if (!f) return; const { rows, raw } = await readTable(f); columns(layout(rows), raw); }) });
    d.replaceChildren(el('h2', { textContent: 'Import bank file' }), hint('Download your transactions from your bank as CSV or Excel, then choose that file. It’s read on this device and never uploaded. Nothing connects to your bank.'), el('div', {}, btn('Choose file', () => file.click(), 'primary')), file, el('div', { className: 'row end' }, btn('Cancel', () => d.close())));
  }
  function columns(l, raw) {
    const opts = [['-1', 'None'], ...l.head.map((h, i) => [i, h])], flip = el('input', { type: 'checkbox', onchange: show }), prev = el('div', { className: 'stack tight', role: 'status' }), next = btn('Next', () => review(result()), 'primary');
    const pick = (label, k) => field(label, choose(label, opts, l.c[k], v => { l.c[k] = +v; show(); })), result = () => readTx(l, raw, flip.checked);
    function show() {
      const ok = l.c.date >= 0 && (l.c.amount >= 0 || l.c.debit >= 0 || l.c.credit >= 0), r = ok ? result() : { out: [], bad: 0, foreign: 0 };
      next.disabled = !r.out.length;
      prev.replaceChildren(...r.out.slice(0, 5).map(t => el('div', { className: 'txline' }, el('span', { className: 'num soft', textContent: t.date }), el('span', { className: 'grow', textContent: t.note || 'No description' }), el('span', { className: 'num', textContent: (t.kind === 'income' ? '+' : '−') + money(t.cents) }))), hint(`${r.out.length} read${r.bad ? `, ${r.bad} lines skipped without a date or amount` : ''}${r.foreign ? `, ${r.foreign} in another currency left out` : ''}.`));
    }
    d.replaceChildren(el('h2', { textContent: 'Check the columns' }), el('div', { className: 'formgrid' }, pick('Date', 'date'), field('Date order', choose('Date order', [['dmy', 'Day first'], ['mdy', 'Month first']], l.order, v => { l.order = v; show(); })), pick('Description', 'text'), pick('Amount', 'amount'), pick('Money out, if separate', 'debit'), pick('Money in, if separate', 'credit')), el('label', { className: 'check' }, flip, el('span', { textContent: 'Spending and income are the wrong way round' })), l.sure ? '' : hint('Dates like 03/04 could be read two ways. Check the order below.'), el('h3', { textContent: 'First few' }), prev, el('div', { className: 'row end' }, btn('Back', start), btn('Cancel', () => d.close()), next)); show();
  }
  function review({ out }) {
    const list = fresh(out), skipped = out.length - list.length, groups = {};
    for (const t of list) { const k = t.kind + '|' + merchant(t.note); (groups[k] ??= { k, name: t.note || 'No description', kind: t.kind, items: [], cat: guessCat(t) }).items.push(t); }
    const names = kind => [...new Set([...(kind === 'income' ? ['Salary', 'Gift', 'Other'] : ['Groceries', 'Rent', 'Bills', 'Transport', 'Eating out', 'Fun', 'Health', 'Shopping', 'Other']), ...all('tx').filter(t => t.kind === kind).map(t => t.cat)])];
    const lists = ['expense', 'income'].map(k => el('datalist', { id: 'bank-' + k }, names(k).map(n => el('option', { value: n })))), sum = g => g.items.reduce((s, t) => s + t.cents, 0), sorted = Object.values(groups).sort((a, b) => sum(b) - sum(a)), count = el('p', { className: 'hint', role: 'status' }), go = btn('Import', run, 'primary');
    const total = () => { const n = sorted.filter(g => !g.skip).reduce((s, g) => s + g.items.length, 0); go.textContent = `Import ${n}`; go.disabled = !n; count.textContent = `${list.length} new${skipped ? `, ${skipped} already in Finance` : ''}.`; };
    const rows = sorted.map(g => { const i = el('input', { type: 'text', value: g.cat, maxLength: 30, ariaLabel: `Category for ${g.name}`, oninput: () => { g.cat = i.value; } }); i.setAttribute('list', 'bank-' + g.kind); return el('div', { className: 'bankrow' }, el('input', { type: 'checkbox', checked: true, ariaLabel: `Import ${g.name}`, onchange: e => { g.skip = !e.target.checked; total(); } }), el('span', { className: 'grow' }, g.name, el('small', { textContent: `${g.items.length > 1 ? g.items.length + ' times, ' : ''}${g.kind === 'income' ? 'received' : 'spent'} ${money(sum(g))}` })), i); });
    async function run() {
      const use = sorted.filter(g => !g.skip), n = use.reduce((s, g) => s + g.items.length, 0); if (n > 2000) throw new Error('Import at most 2,000 transactions at a time. Choose a shorter period at your bank.');
      go.disabled = true; const ids = [], rules = { ...(settings().bankRules || {}) }; let last = '';
      try {
        for (const g of use) { const cat = g.cat.trim() || 'Other'; if (cat !== 'Other') rules[g.k] = cat; for (const t of g.items) { ids.push((await save({ type: 'tx', ...t, cat })).id); if (t.date > last) last = t.date; } }
        await setSetting({ bankRules: Object.fromEntries(Object.entries(rules).slice(-500)) });
      } finally { go.disabled = false; }
      d.close(); if (last) nav.month = last.slice(0, 7); done?.();
      toast(`Imported ${ids.length} transaction${ids.length === 1 ? '' : 's'}`, 'Undo', attempt(async () => { for (const id of ids) await remove(id); }));
    }
    d.replaceChildren(el('h2', { textContent: 'Check the categories' }), hint('Untick anything you don’t want, such as moving money between your own accounts. Your choices are remembered for next time.'), count, ...lists, el('div', { className: 'stack tight' }, rows), el('div', { className: 'row end' }, btn('Start again', start), btn('Cancel', () => d.close()), go)); total();
  }
  start(); document.body.append(d); d.showModal(); return d;
}
