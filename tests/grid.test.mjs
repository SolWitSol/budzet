import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState } from '../src/js/core/model.js';
import { cellValue, cellEntries } from '../src/js/core/grid.js';

const tx = (id, type, date, amount, extra) => ({ id, type, date, amount, note: '', ...extra });

test('sheet cells are sums of the entries of one kind, month and target (read-only)', () => {
  const s = createDefaultState();
  s.transactions.push(
    tx('a', 'income', '2026-12-05', 500000, { person: 'Adam' }), tx('b', 'income', '2026-12-20', 1000, { person: 'Adam' }), tx('c', 'income', '2026-12-05', 300000, { person: 'Ada' }),
    tx('d', 'deposit', '2026-12-02', 7000, { accountId: 'acc_car' }), tx('e', 'spend', '2026-12-03', 2500, { accountId: 'acc_car' }),
    tx('f', 'expense', '2026-12-04', 9900, { categoryId: 'cat_media' }), tx('g', 'income', '2027-01-01', 5, { person: 'Adam' }));
  assert.equal(cellValue(s, '2026-12', 'income', 'Adam'), 501000);
  assert.equal(cellValue(s, '2026-12', 'income', 'Ada'), 300000);
  assert.equal(cellValue(s, '2026-12', 'deposit', 'acc_car'), 7000);
  assert.equal(cellValue(s, '2026-12', 'spend', 'acc_car'), 2500);
  assert.equal(cellValue(s, '2026-12', 'expense', 'cat_media'), 9900);
  assert.equal(cellValue(s, '2027-01', 'income', 'Adam'), 5, 'next month is separate');
  assert.equal(cellValue(s, '2026-11', 'income', 'Adam'), 0);
  assert.equal(cellEntries(s, '2026-12', 'income', 'Adam').length, 2);
  assert.equal(cellValue(s, '2026-12', 'deposit', '@rot_adam'), 0);
});
