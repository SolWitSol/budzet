import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState } from '../src/js/core/model.js';
import { buildBulkTransactions, pendingDelta } from '../src/js/core/bulk.js';
import { monthStats } from '../src/js/core/calc.js';

const rows = (o) => Object.entries(o).map(([key, text]) => { const [kind, target] = key.split(':'); return { key, kind, target, text }; });

test('bulk entry: only filled fields become entries, of the right type and target', () => {
  const s = createDefaultState();
  const r = buildBulkTransactions(s, { date: '2026-12-08', note: 'grudzień', rows: rows({
    'income:Adam': '9 795,95', 'income:Ada': '', 'expense:cat_media': '738,95', 'expense:cat_outside': '0',
    'deposit:acc_car': '500', 'deposit:acc_food': ' ', 'spend:acc_car': '120,50',
  }) });
  assert.deepEqual(r.errors, {});
  assert.equal(r.txs.length, 4);
  assert.deepEqual(r.txs.map((t) => [t.type, t.person || t.categoryId || t.accountId, t.amount]), [
    ['income', 'Adam', 979595], ['expense', 'cat_media', 73895], ['deposit', 'acc_car', 50000], ['spend', 'acc_car', 12050]]);
  assert.ok(r.txs.every((t) => t.date === '2026-12-08' && t.note === 'grudzień'));
  s.transactions.push(...r.txs);
  const m = monthStats(s, '2026-12');
  assert.equal(m.toDistribute, 979595 - 73895 - 50000);
  assert.equal(m.spending, 73895 + 12050);
});

test('bulk entry: any invalid field blocks the whole save and is reported per field', () => {
  const s = createDefaultState();
  const r = buildBulkTransactions(s, { date: '2026-12-08', rows: rows({ 'income:Adam': '100', 'deposit:acc_car': 'abc', 'spend:acc_food': '-5' }) });
  assert.equal(r.txs.length, 0);
  assert.match(r.errors['deposit:acc_car'], /liczbę/);
  assert.match(r.errors['spend:acc_food'], /ujemna/);
  assert.match(buildBulkTransactions(s, { date: '2026-02-30', rows: rows({ 'income:Adam': '1' }) }).errors.date, /datę/);
  assert.match(buildBulkTransactions(s, { date: '2026-12-08', rows: rows({ 'deposit:ghost': '1' }) }).errors['deposit:ghost'], /konto/);
  assert.deepEqual(buildBulkTransactions(s, { date: '2026-12-08', rows: rows({ 'income:Adam': '' }) }), { txs: [], errors: {} });
});

test('pending delta: income adds, fixed and deposits subtract, purchases from accounts do not change it', () => {
  assert.equal(pendingDelta(rows({ 'income:Adam': '1000', 'income:Ada': '500', 'expense:cat_media': '300', 'deposit:acc_car': '200', 'spend:acc_car': '999', 'deposit:acc_food': 'x' })), 100000);
});
