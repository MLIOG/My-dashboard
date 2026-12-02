import { all, get, save, remove, settings, setSetting } from './core.js';
import { el, toast, attempt, at, today, nice, validDate, download } from './util.js';
import { btn, iconBtn, hint, dialog, fill, choose, field } from './ui.js';
import { nav } from './nav.js';
import { bankDialog, parseSigned } from './bank.js';
import { money, parseAmount, monthTx, monthTotals, balanceAt, shiftMonth } from './money.js';

const CATS = ['Groceries', 'Rent', 'Bills', 'Transport', 'Eating out', 'Fun', 'Health', 'Shopping', 'Other'], INC = ['Salary', 'Gift', 'Other'];
const cats = kind => [...new Set([...(kind === 'income' ? INC : CATS), ...all('tx').filter(t => t.kind === kind).map(t => t.cat)])];
const amountIn = cents => el('input', { type: 'text', inputMode: 'decimal', placeholder: '0.00', ariaLabel: 'Amount', value: cents ? (cents / 100).toFixed(2) : '', autocomplete: 'off', maxLength: 16 });
function need(input) { const c = parseAmount(input.value); if (!c) throw new Error('Enter an amount like 12.50.'); return c; }
function catIn(kind, value) { const i = el('input', { type: 'text', value: value || '', placeholder: 'Category', ariaLabel: 'Category', maxLength: 30, autocomplete: 'off' }), d = el('datalist', { id: 'cats-' + crypto.randomUUID() }); i.setAttribute('list', d.id); i.kinds = k => d.replaceChildren(...cats(k).map(c => el('option', { value: c }))); i.kinds(kind); return [i, d]; }

function editTx(t) {
  const a = amountIn(t.cents), k = choose('Type', [['expense', 'Spent'], ['income', 'Received']], t.kind), [c, dl] = catIn(t.kind, t.cat), d = el('input', { type: 'date', value: t.date }), n = el('input', { type: 'text', value: t.note || '', maxLength: 100 });
  k.onchange = () => c.kinds(k.value);
  dialog('Edit', el('div', { className: 'formgrid' }, field('Amount', a), field('Type', k), field('Category', c), field('Date', d), field('Note', n), dl), close => [btn('Delete', async () => { const old = get(t.id); await remove(t.id); close(); if (old) toast('Deleted', 'Undo', attempt(() => save(old))); }, 'danger'), btn('Cancel', close), btn('Save', async () => {
    if (!validDate(d.value)) throw new Error('Choose a date.');
    if (!get(t.id)) throw new Error('This was deleted on another device.');
    await save({ ...get(t.id), cents: need(a), kind: k.value, cat: c.value.trim() || 'Other', date: d.value, note: n.value.trim() }); close();
  }, 'primary')]);
}
function editBill(b) {
  const n = el('input', { type: 'text', value: b?.note || '', maxLength: 60, placeholder: 'Rent' }), a = amountIn(b?.cents), k = choose('Type', [['expense', 'Spent'], ['income', 'Received']], b?.kind || 'expense'), [c, dl] = catIn(b?.kind || 'expense', b?.cat), d = el('input', { type: 'number', min: 1, max: 31, value: b?.day || 1 });
  k.onchange = () => c.kinds(k.value);
  dialog(b ? 'Edit monthly item' : 'New monthly item', el('div', { className: 'formgrid' }, field('Name', n), field('Amount', a), field('Type', k), field('Category', c), field('Day of month', d), dl), close => [b && btn('Delete', async () => { await remove(b.id); close(); }, 'danger'), btn('Cancel', close), btn('Save', async () => {
    if (!n.value.trim()) throw new Error('Give it a name.'); if (!(+d.value >= 1 && +d.value <= 31)) throw new Error('The day must be from 1 to 31.');
    await save({ ...(b || { type: 'bill' }), note: n.value.trim(), cents: need(a), kind: k.value, cat: c.value.trim() || 'Other', day: Math.round(+d.value) }); close();
  }, 'primary')].filter(Boolean));
}
function editBudgets() {
  const b = settings().budgets || {}, rows = cats('expense').map(c => [c, amountIn(b[c])]);
  dialog('Monthly budgets', el('div', { className: 'stack' }, hint('Leave a category empty for no limit.'), rows.map(([c, i]) => field(c, i))), close => [btn('Cancel', close), btn('Save', async () => {
    const out = {}; for (const [c, i] of rows) if (i.value.trim()) out[c] = need(i);
    await setSetting({ budgets: out }); close();
  }, 'primary')]);
}
function editStart() {
  const i = el('input', { type: 'text', inputMode: 'text', value: ((settings().startBalance || 0) / 100).toFixed(2), ariaLabel: 'Starting balance', autocomplete: 'off', maxLength: 16 });
  dialog('Starting balance', el('div', { className: 'stack' }, hint('The money you had before your first entry here. It can be negative. If you import older entries later, change this to match.'), i), close => [btn('Cancel', close), btn('Save', async () => {
    const c = i.value.trim() ? parseSigned(i.value) : 0; if (c === null) throw new Error('Enter an amount like 250.00.');
    await setSetting({ startBalance: c }); close();
  }, 'primary')]); i.select();
}
const cell = v => { let s = String(v ?? ''); if (/^[=+\-@\t]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }; // a leading = can't run as a spreadsheet formula
export const financeCsv = () => ['Date,Type,Amount,Currency,Category,Note', ...all('tx').sort((a, b) => a.date.localeCompare(b.date)).map(t => [t.date, t.kind === 'income' ? 'Received' : 'Spent', (t.cents / 100).toFixed(2), settings().currency, cell(t.cat), cell(t.note)].join(','))].join('\r\n');

export function finance(root) {
  const a = amountIn(), k = choose('Type', [['expense', 'Spent'], ['income', 'Received']], 'expense'), [c, dl] = catIn('expense'), d = el('input', { type: 'date', value: today(), ariaLabel: 'Date' }), n = el('input', { type: 'text', placeholder: 'Note', ariaLabel: 'Note', maxLength: 100, autocomplete: 'off' });
  k.onchange = () => c.kinds(k.value);
  const title = el('h1'), tiles = el('div', { className: 'tiles' }), where = el('section', { className: 'panelcard' }), bills = el('section', { className: 'panelcard' }), trend = el('section', { className: 'panelcard' }), list = el('section');
  const move = x => { nav.month = shiftMonth(nav.month, x); update(); };
  root.append(el('div', { className: 'head' }, title, el('div', { className: 'row tight' }, btn('Import bank file', () => bankDialog(() => update())), btn('Download CSV', () => download(`finance-${today()}.csv`, new Blob(['﻿' + financeCsv()], { type: 'text/csv' })), 'plain'), iconBtn('left', 'Previous month', () => move(-1)), iconBtn('right', 'Next month', () => move(1)))),
    el('form', { className: 'adder money', onsubmit: attempt(async e => {
      e.preventDefault(); if (!validDate(d.value)) throw new Error('Choose a date.');
      const t = { type: 'tx', cents: need(a), kind: k.value, cat: c.value.trim() || 'Other', date: d.value, note: n.value.trim() };
      a.value = n.value = ''; await save(t); nav.month = t.date.slice(0, 7); update(); a.focus();
    }) }, k, a, c, dl, d, n, el('button', { className: 'primary', textContent: 'Add' })), tiles, el('div', { className: 'weekgrid' }, where, el('div', { className: 'stack' }, bills, trend)), list);
  function update() {
    const m = nav.month, s = monthTotals(m), budgets = settings().budgets || {};
    title.textContent = at(m + '-01').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const prev = monthTotals(shiftMonth(m, -1)), diff = s.spent - prev.spent, net = s.income - s.spent, balance = balanceAt(m);
    fill(tiles, () => [['Received', money(s.income)], ['Spent', money(s.spent), prev.count && diff ? `${money(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than last month` : ''], ['Balance', money(balance), `${net < 0 ? '−' : '+'}${money(Math.abs(net))} this month`]].map(([l, v, x]) => el('div', { className: 'tile' }, el('span', { textContent: l }), el('b', { textContent: v, className: l === 'Balance' && balance < 0 ? 'neg' : '' }), x && el('small', { textContent: x }), l === 'Balance' && btn('Starting balance', editStart, 'plain flush tiny'))));
    fill(where, () => {
      const names = [...new Set([...s.cats.map(x => x.name), ...Object.keys(budgets)])], rows = names.map(x => ({ name: x, spent: s.cats.find(y => y.name === x)?.spent || 0, max: budgets[x] })).sort((x, y) => y.spent - x.spent), top = Math.max(1, ...rows.map(r => Math.max(r.spent, r.max || 0))); // one scale, so bars compare
      return [el('div', { className: 'row between' }, el('h2', { textContent: 'Where it went' }), btn('Budgets', editBudgets, 'plain')), rows.length ? rows.map(r => {
        const over = r.max && r.spent > r.max, f = el('span', { className: 'fill' + (over ? ' over' : '') }); f.style.width = (r.spent / top) * 100 + '%'; f.hidden = !r.spent;
        const cap = r.max && el('span', { className: 'limit' }); if (cap) cap.style.width = (r.max / top) * 100 + '%';
        const note = r.max ? (over ? `${money(r.spent - r.max)} over ${money(r.max)}` : `${money(r.max - r.spent)} left of ${money(r.max)}`) : '';
        return el('div', { className: 'barrow', title: `${r.name}: ${money(r.spent)}${note ? ', ' + note : ''}` }, el('div', { className: 'row between' }, el('span', { textContent: r.name }), el('span', { className: 'num', textContent: money(r.spent) })), el('div', { className: 'meter' }, cap, f), note && el('small', { className: over ? 'late' : '', textContent: note }));
      }) : hint('Spending shows up here by category.')];
    });
    fill(bills, () => {
      const l = all('bill').sort((x, y) => x.day - y.day), tx = monthTx(m);
      return [el('div', { className: 'row between' }, el('h2', { textContent: 'Every month' }), btn('New', () => editBill(), 'plain')), l.length ? l.map(b => {
        const paid = tx.find(t => t.bill === b.id);
        return el('div', { className: 'billrow' }, el('input', { type: 'checkbox', checked: !!paid, ariaLabel: `${b.note} done this month`, onchange: attempt(async e => {
          if (e.target.checked) { const last = new Date(+m.slice(0, 4), +m.slice(5), 0).getDate(); await save({ type: 'tx', cents: b.cents, kind: b.kind, cat: b.cat, note: b.note, bill: b.id, date: `${m}-${String(Math.min(b.day, last)).padStart(2, '0')}` }); } else for (const t of monthTx(m).filter(t => t.bill === b.id)) await remove(t.id);
        }) }), el('button', { type: 'button', className: 'plain left grow taskname', onclick: () => editBill(get(b.id) || b) }, el('span', { textContent: b.note }), el('small', { textContent: `Day ${b.day}, ${b.kind === 'income' ? 'received' : 'spent'}` })), el('span', { className: 'num', textContent: money(b.cents) }));
      }) : hint('Rent, subscriptions, salary. Tick one to add it to this month.')];
    });
    fill(trend, () => {
      const ms = Array.from({ length: 6 }, (_, i) => shiftMonth(m, i - 5)).map(x => ({ m: x, v: monthTotals(x).spent })), top = Math.max(1, ...ms.map(x => x.v)), best = ms.reduce((x, y) => (y.v > x.v ? y : x));
      return [el('h2', { textContent: 'Spent, last 6 months' }), el('div', { className: 'columns' }, ms.map(x => {
        const bar = el('span', { className: 'colbar' }); bar.style.height = (x.v / top) * 84 + 'px';
        const name = at(x.m + '-01').toLocaleDateString(undefined, { month: 'short' });
        return el('button', { type: 'button', className: 'colwrap', title: `${name}: ${money(x.v)}`, ariaLabel: `${name}: ${money(x.v)}`, onclick: () => { nav.month = x.m; update(); } }, el('span', { className: 'collabel', textContent: x.v && (x.m === m || x === best) ? Math.round(x.v / 100).toLocaleString() : '' }), bar, el('span', { className: 'colname', textContent: name }));
      }))];
    });
    fill(list, () => {
      const l = monthTx(m).sort((x, y) => y.date.localeCompare(x.date) || y.created - x.created);
      return [el('h2', { textContent: 'Transactions' }), l.length ? l.map(t => el('button', { type: 'button', className: 'plain txrow', onclick: () => editTx(get(t.id) || t) }, el('span', { className: 'soft', textContent: nice(t.date) }), el('span', { className: 'grow' }, t.note || t.cat, t.note && el('small', { textContent: t.cat })), el('span', { className: 'num' + (t.kind === 'income' ? ' in' : ''), textContent: (t.kind === 'income' ? '+' : '−') + money(t.cents) }))) : hint('Nothing recorded this month.')];
    });
  }
  update(); return update;
}
