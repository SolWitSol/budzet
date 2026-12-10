import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState } from '../src/js/core/model.js';
import { pendingAlerts } from '../src/js/core/alerts.js';
import { setPaid } from '../src/js/core/subs.js';

let n = 0;
const tx = (type, date, amount, extra = {}) => ({ id: `n${(n += 1)}`, type, date, amount, note: '', ...extra });

test('notifications: nothing to say on empty data', () => {
  assert.deepEqual(pendingAlerts(createDefaultState(), '2026-12-10'), []);
});

test('notifications: due fixed cost appears until marked paid, once per day key', () => {
  const s = createDefaultState();
  s.transactions.push(tx('expense', '2026-12-05', 120000, { categoryId: 'cat_media', subId: 'sub_rent' }));
  const a = pendingAlerts(s, '2026-12-10');
  assert.equal(a.length, 1);
  assert.match(a[0].body, /1 pozycja na 1[  ]200,00 zł: Media › Czynsz/);
  assert.equal(a[0].key, 'due|2026-12-10');
  assert.notEqual(pendingAlerts(s, '2026-12-11')[0].key, a[0].key);
  setPaid(s, '2026-12', 'cat_media', 'sub_rent', true);
  assert.deepEqual(pendingAlerts(s, '2026-12-10'), []);
});

test('notifications: account at or below its threshold, or negative, alarms; untouched empty account does not', () => {
  const s = createDefaultState();
  const acc = s.accounts.find((x) => x.location === 'oko');
  acc.threshold = 20000;
  assert.deepEqual(pendingAlerts(s, '2026-12-10'), []);
  s.transactions.push(tx('deposit', '2026-12-01', 50000, { accountId: acc.id }), tx('spend', '2026-12-02', 35000, { accountId: acc.id }));
  const low = pendingAlerts(s, '2026-12-10').find((x) => x.tag === `bal-${acc.id}`);
  assert.match(low.title, /mało pieniędzy/);
  s.transactions.push(tx('spend', '2026-12-03', 30000, { accountId: acc.id }));
  assert.match(pendingAlerts(s, '2026-12-10').find((x) => x.tag === `bal-${acc.id}`).title, /na minusie/);
  acc.archived = true;
  assert.equal(pendingAlerts(s, '2026-12-10').some((x) => x.tag === `bal-${acc.id}`), false);
});
