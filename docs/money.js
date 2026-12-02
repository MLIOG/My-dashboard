// Money maths. Amounts are whole cents, so nothing is lost to rounding.
import { all, settings } from './core.js';
export const money = cents => new Intl.NumberFormat(undefined, { style: 'currency', currency: settings().currency }).format(cents / 100);
export function parseAmount(s) {
  let t = String(s).trim().replace(/[\s€$£]/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.'); // 1.234,56
  else if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t)) t = t.replace(/,/g, ''); // 1,234.56
  else t = t.replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [a, b = ''] = t.split('.'), cents = +a * 100 + +b.padEnd(2, '0');
  return cents > 0 && cents < 1e11 ? cents : null;
}
export const monthTx = m => all('tx').filter(t => t.date.slice(0, 7) === m);
export function monthTotals(m) {
  const list = monthTx(m), by = {}; let income = 0, spent = 0;
  for (const t of list) if (t.kind === 'income') income += t.cents; else { spent += t.cents; by[t.cat || 'Other'] = (by[t.cat || 'Other'] || 0) + t.cents; }
  return { income, spent, count: list.length, cats: Object.entries(by).map(([name, c]) => ({ name, spent: c })).sort((a, b) => b.spent - a.spent) };
}
// Everything received minus everything spent, up to the end of a month, on top of the starting balance.
export const balanceAt = m => all('tx').reduce((s, t) => (t.date.slice(0, 7) <= m ? s + (t.kind === 'income' ? t.cents : -t.cents) : s), settings().startBalance || 0);
export const shiftMonth = (m, n) => { const d = new Date(+m.slice(0, 4), +m.slice(5) - 1 + n, 1, 12); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
