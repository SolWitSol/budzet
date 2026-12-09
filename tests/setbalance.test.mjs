import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState, normalizeState, validateTransaction, canDeleteAccount } from '../src/js/core/model.js';
import { accountBalances, monthStats, position, yearStats } from '../src/js/core/calc.js';
import { applyBalanceSettings, clearHistory } from '../src/js/core/bulk.js';
import { yearSummary } from '../src/js/core/summary.js';
import { cellValue } from '../src/js/core/grid.js';

const tx = (id, type, date, amount, extra = {}) => ({ id, type, date, amount, note: '', ...extra });

function base() {
  const s = createDefaultState();
  s.transactions.push(
    tx('a', 'deposit', '2026-11-10', 50000, { accountId: 'acc_car' }),
    tx('b', 'spend', '2026-12-20', 20000, { accountId: 'acc_car' }),
    tx('c', 'income', '2027-01-05', 1000000, { person: 'Adam' }),
    tx('d', 'deposit', '2027-01-05', 30000, { accountId: 'acc_car' }),
    tx('e', 'spend', '2027-01-15', 10000, { accountId: 'acc_car' }),
  );
  return s;
}

test('setting a balance on 1 Jan 2027 replaces history; later entries change it', () => {
  const s = base();
  const r = applyBalanceSettings(s, { date: '2027-01-01', rows: [{ accountId: 'acc_car', text: '2 500' }, { accountId: 'acc_health', text: '' }, { accountId: 'acc_dates', text: '0' }] });
  assert.deepEqual(r, { count: 2, errors: {} });
  assert.equal(accountBalances(s, '2026-12-31').get('acc_car'), 30000); // history before untouched
  assert.equal(accountBalances(s, '2027-01-01').get('acc_car'), 250000);
  assert.equal(accountBalances(s, '2027-01-31').get('acc_car'), 250000 + 30000 - 10000);
  assert.equal(accountBalances(s, '2027-01-31').get('acc_dates'), 0);
  assert.equal(accountBalances(s, '2027-01-31').get('acc_health'), 0); // empty field = unchanged
});

test('a setting applies at the start of its day, before other entries on that day', () => {
  const s = base();
  applyBalanceSettings(s, { date: '2027-01-05', rows: [{ accountId: 'acc_car', text: '100' }] });
  assert.equal(accountBalances(s, '2027-01-05').get('acc_car'), 10000 + 30000);
});

test('balance settings never touch income, expenses, deposits, statistics or money to distribute', () => {
  const s = base();
  const before = { m: monthStats(s, '2027-01'), y: yearStats(s, 2027).totals, sum: yearSummary(s, 2027, '2027-02-01') };
  applyBalanceSettings(s, { date: '2027-01-01', rows: [{ accountId: 'acc_car', text: '99 999' }, { accountId: 'acc_subs', text: '-50' }] });
  const m = monthStats(s, '2027-01');
  for (const k of ['income', 'deposits', 'fixed', 'accountSpend', 'outflow', 'spending', 'left', 'toDistribute', 'entries']) assert.equal(m[k], before.m[k], k);
  const y = yearStats(s, 2027).totals;
  for (const k of ['income', 'outflow', 'spending', 'deposits', 'accountSpend']) assert.equal(y[k], before.y[k], k);
  assert.equal(cellValue(s, '2027-01', 'deposit', 'acc_car'), 30000);
  const sum = yearSummary(s, 2027, '2027-02-01');
  assert.equal(sum.kpis.months, before.sum.kpis.months);
  assert.match(sum.insights.map((i) => i.text).join('\n'), /„Subskrypcje” jest na minusie \(-50,00 zł\)/);
});

test('balance settings flow into savings and total available', () => {
  const s = createDefaultState();
  s.snapshots.push({ month: '2027-01', ing: 100000, oko: 1000000, zr: 0, usd: 0, eur: 0, usdRate: null, eurRate: null });
  applyBalanceSettings(s, { date: '2027-01-01', rows: [{ accountId: 'acc_car', text: '3000' }, { accountId: 'acc_subs', text: '200' }] });
  const p = position(s, { month: '2027-01' });
  assert.equal(p.savings, 1000000 - 300000); // Auto is on OKO
  assert.equal(p.total - p.rotating, 100000 + 1000000 + 20000); // Subskrypcje is a separate account
  assert.equal(p.total, p.ing + p.savings + p.virtualOnOko + p.virtualOwn + p.cash + p.rotating);
});

test('same day, same account: setting is replaced, not duplicated; invalid input blocks everything', () => {
  const s = base();
  applyBalanceSettings(s, { date: '2027-01-01', rows: [{ accountId: 'acc_car', text: '100' }] });
  applyBalanceSettings(s, { date: '2027-01-01', rows: [{ accountId: 'acc_car', text: '200' }] });
  assert.equal(s.transactions.filter((t) => t.type === 'setbalance').length, 1);
  assert.equal(accountBalances(s, '2027-01-01').get('acc_car'), 20000);
  const n = s.transactions.length;
  const r = applyBalanceSettings(s, { date: '2027-01-01', rows: [{ accountId: 'acc_health', text: '50' }, { accountId: 'acc_dates', text: 'x' }] });
  assert.equal(r.count, 0);
  assert.match(r.errors.acc_dates, /liczbę/);
  assert.equal(s.transactions.length, n);
  assert.match(applyBalanceSettings(s, { date: '2027-02-30', rows: [] }).errors.date, /datę/);
});

test('validation, import round trip, account in use', () => {
  const s = createDefaultState();
  assert.equal(validateTransaction(tx('x', 'setbalance', '2027-01-01', 0, { accountId: 'acc_car' }), s), null);
  assert.equal(validateTransaction(tx('x', 'setbalance', '2027-01-01', -500, { accountId: 'acc_car' }), s), null);
  assert.notEqual(validateTransaction(tx('x', 'setbalance', '2027-01-01', 1.5, { accountId: 'acc_car' }), s), null);
  assert.notEqual(validateTransaction(tx('x', 'setbalance', '2027-01-01', 5, { accountId: 'ghost' }), s), null);
  applyBalanceSettings(s, { date: '2027-01-01', rows: [{ accountId: 'acc_car', text: '10' }] });
  const n = normalizeState(JSON.parse(JSON.stringify(s)));
  assert.equal(n.transactions[0].type, 'setbalance');
  assert.ok(!canDeleteAccount(n, 'acc_car'));
});

test('fresh start keeps accounts and categories but clears history', () => {
  const s = base();
  s.accounts[0].opening = 500;
  s.snapshots.push({ month: '2026-12', ing: 1, oko: 1, zr: 1, usd: 1, eur: 1, usdRate: null, eurRate: null });
  clearHistory(s);
  assert.equal(s.transactions.length, 0);
  assert.equal(s.snapshots.length, 0);
  assert.equal(s.accounts.length, 8);
  assert.ok(s.accounts.every((a) => a.opening === 0));
  assert.equal(s.categories.length, 4);
});
