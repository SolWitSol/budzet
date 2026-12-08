import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState } from '../src/js/core/model.js';
import { cellValue, cellEntries, applyCellEdit, gridDate } from '../src/js/core/grid.js';
import { monthStats, accountBalances } from '../src/js/core/calc.js';

const today = '2026-12-08';

test('toDistribute = shared income - fixed expenses - deposits (spending from accounts does not matter)', () => {
  const s = createDefaultState();
  const edit = (kind, target, cents, month = '2026-12') => assert.equal(applyCellEdit(s, { month, kind, target, cents, today }), null);
  edit('income', 'Adam', 1000000);
  edit('income', 'Ada', 800000);
  edit('expense', 'cat_media', 75000);
  edit('expense', 'cat_loans', 335300);
  assert.equal(monthStats(s, '2026-12').toDistribute, 1800000 - 410300);
  edit('deposit', 'acc_car', 50000);
  edit('deposit', 'acc_food', 150000);
  edit('spend', 'acc_car', 20000);
  const m = monthStats(s, '2026-12');
  assert.equal(m.toDistribute, 1800000 - 410300 - 200000);
  assert.equal(m.toDistribute, m.left); // same as "Zostało" when account spending is not counted
  // over-allocation shows as negative
  edit('deposit', 'acc_health', 2000000);
  assert.ok(monthStats(s, '2026-12').toDistribute < 0);
});

test('sheet cells: create, update, clear, and dates', () => {
  const s = createDefaultState();
  assert.equal(applyCellEdit(s, { month: '2026-12', kind: 'deposit', target: 'acc_car', cents: 50000, today }), null);
  assert.equal(cellValue(s, '2026-12', 'deposit', 'acc_car'), 50000);
  assert.equal(cellEntries(s, '2026-12', 'deposit', 'acc_car')[0].date, today); // current month -> today
  assert.equal(accountBalances(s, today).get('acc_car'), 50000);
  applyCellEdit(s, { month: '2026-12', kind: 'deposit', target: 'acc_car', cents: 70000, today });
  assert.equal(s.transactions.length, 1);
  assert.equal(cellValue(s, '2026-12', 'deposit', 'acc_car'), 70000);
  applyCellEdit(s, { month: '2026-12', kind: 'deposit', target: 'acc_car', cents: null, today });
  assert.equal(s.transactions.length, 0);
  applyCellEdit(s, { month: '2026-03', kind: 'expense', target: 'cat_outside', cents: 46200, today });
  assert.equal(s.transactions[0].date, '2026-03-01');
  assert.equal(gridDate('2027-01', today), '2027-01-01');
  // other months / targets are untouched
  assert.equal(cellValue(s, '2026-04', 'expense', 'cat_outside'), 0);
  assert.equal(cellValue(s, '2026-03', 'expense', 'cat_media'), 0);
});

test('sheet cells: several dated entries are protected; invalid values rejected', () => {
  const s = createDefaultState();
  s.transactions.push({ id: 'a', type: 'spend', date: '2026-11-03', amount: 100, note: 'paliwo', accountId: 'acc_car' });
  s.transactions.push({ id: 'b', type: 'spend', date: '2026-11-20', amount: 200, note: 'myjnia', accountId: 'acc_car' });
  assert.equal(cellValue(s, '2026-11', 'spend', 'acc_car'), 300);
  assert.match(applyCellEdit(s, { month: '2026-11', kind: 'spend', target: 'acc_car', cents: 500, today }), /kilku wpisów/);
  assert.equal(applyCellEdit(s, { month: '2026-11', kind: 'spend', target: 'acc_car', cents: 300, today }), null); // unchanged = ok
  assert.equal(s.transactions.length, 2);
  // single entry keeps its date and note when edited
  s.transactions.push({ id: 'c', type: 'expense', date: '2026-11-15', amount: 100, note: 'faktura', categoryId: 'cat_overpay' });
  applyCellEdit(s, { month: '2026-11', kind: 'expense', target: 'cat_overpay', cents: 250, today });
  assert.deepEqual(s.transactions.find((t) => t.id === 'c'), { id: 'c', type: 'expense', date: '2026-11-15', amount: 250, note: 'faktura', categoryId: 'cat_overpay' });
  assert.match(applyCellEdit(s, { month: '2026-11', kind: 'deposit', target: 'ghost', cents: 5, today }), /konto/);
  assert.match(applyCellEdit(s, { month: '2026-11', kind: 'income', target: 'Adam', cents: -5, today }), /ujemna/);
});
