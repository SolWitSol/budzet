import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState, normalizeState } from '../src/js/core/model.js';
import { mergeStates } from '../src/js/core/merge.js';

const clone = (x) => structuredClone(x);
const tx = (id, amount, extra = {}) => ({ id, type: 'deposit', date: '2027-01-05', amount, note: '', accountId: 'acc_car', ...extra });

function setup() {
  const base = createDefaultState();
  base.transactions.push(tx('t1', 100), tx('t2', 200), tx('t3', 300));
  base.snapshots.push({ month: '2027-01', ing: 1, oko: 2, zr: 3, usd: null, eur: null, usdRate: null, eurRate: null });
  return { base, local: clone(base), remote: clone(base) };
}
const ids = (s) => s.transactions.map((t) => t.id).sort();

test('entries added on both phones are all kept', () => {
  const { base, local, remote } = setup();
  local.transactions.push(tx('L1', 5));
  remote.transactions.push(tx('R1', 7));
  const m = mergeStates(base, local, remote);
  assert.deepEqual(ids(m), ['L1', 'R1', 't1', 't2', 't3']);
  normalizeState(m);
});

test('deletions on either side are respected', () => {
  const { base, local, remote } = setup();
  local.transactions = local.transactions.filter((t) => t.id !== 't1');
  remote.transactions = remote.transactions.filter((t) => t.id !== 't2');
  assert.deepEqual(ids(mergeStates(base, local, remote)), ['t3']);
});

test('edit vs untouched: the edit wins on either side; both edited: local wins', () => {
  const { base, local, remote } = setup();
  local.transactions[0].amount = 111;
  remote.transactions[1].amount = 222;
  local.transactions[2].amount = 333;
  remote.transactions[2].amount = 999;
  const m = mergeStates(base, local, remote);
  const amt = (id) => m.transactions.find((t) => t.id === id).amount;
  assert.equal(amt('t1'), 111);
  assert.equal(amt('t2'), 222);
  assert.equal(amt('t3'), 333);
});

test('edited on one phone, deleted on the other: the edit survives', () => {
  const { base, local, remote } = setup();
  local.transactions[0].amount = 150;
  remote.transactions = remote.transactions.filter((t) => t.id !== 't1');
  assert.equal(mergeStates(base, local, remote).transactions.find((t) => t.id === 't1').amount, 150);
  const s2 = setup();
  s2.remote.transactions[1].amount = 250;
  s2.local.transactions = s2.local.transactions.filter((t) => t.id !== 't2');
  assert.equal(mergeStates(s2.base, s2.local, s2.remote).transactions.find((t) => t.id === 't2').amount, 250);
});

test('balances per month, rates and settings merge field by field', () => {
  const { base, local, remote } = setup();
  local.snapshots.push({ month: '2027-02', ing: 10, oko: null, zr: null, usd: null, eur: null, usdRate: null, eurRate: null });
  remote.snapshots[0].oko = 500;
  remote.fx.EUR = { mode: 'manual', manual: 4.4, fetched: null, fetchedDate: null };
  local.fx.USD = { mode: 'auto', manual: null, fetched: 3.6, fetchedDate: '2027-01-05' };
  const m = mergeStates(base, local, remote);
  assert.deepEqual(m.snapshots.map((s) => s.month), ['2027-01', '2027-02']);
  assert.equal(m.snapshots[0].oko, 500);
  assert.equal(m.fx.EUR.manual, 4.4);
  assert.equal(m.fx.USD.fetched, 3.6);
});

test('account deleted on one phone but used by a new entry on the other is restored', () => {
  const { base, local, remote } = setup();
  base.accounts.push({ id: 'acc_trip', name: 'Wakacje', location: 'own', color: '#22d3ee', opening: 0, threshold: 0, archived: false });
  local.accounts = clone(base.accounts);
  remote.accounts = base.accounts.filter((a) => a.id !== 'acc_trip');
  local.transactions.push(tx('L9', 50, { accountId: 'acc_trip' }));
  const m = mergeStates(base, local, remote);
  assert.ok(m.accounts.some((a) => a.id === 'acc_trip'));
  normalizeState(m); // valid data
});

test('first sync without a common base: union of both copies, identical imports are not duplicated', () => {
  const a = createDefaultState();
  a.transactions.push(tx('x1', 1), tx('x2', 2));
  const b = clone(a);
  b.transactions.push(tx('y1', 3));
  const m = mergeStates(null, a, b);
  assert.deepEqual(ids(m), ['x1', 'x2', 'y1']);
  assert.equal(m.accounts.length, 10);
  assert.equal(mergeStates(null, a, null), a);
  assert.equal(mergeStates(null, null, b), b);
});

test('merge is stable: merging identical copies changes nothing', () => {
  const { base, local, remote } = setup();
  assert.deepEqual(mergeStates(base, local, remote).transactions, base.transactions);
});
