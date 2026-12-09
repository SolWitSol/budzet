import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState, normalizeState, validateTransaction, cleanTransaction, SPECIAL_TARGETS, ROTATING_TARGETS } from '../src/js/core/model.js';
import { accountBalances, position, monthStats, rotatingBalance } from '../src/js/core/calc.js';

const TODAY = '2026-12-20';
const clone = (x) => JSON.parse(JSON.stringify(x));
const tr = (id, from, to, amount, extra = {}) => ({ id, type: 'transfer', date: '2026-12-15', amount, note: '', accountId: from, toAccountId: to, ...extra });
const base = () => {
  const s = createDefaultState();
  s.accounts.find((a) => a.id === 'acc_car').opening = 100000;
  s.accounts.find((a) => a.id === 'acc_health').opening = 50000;
  s.snapshots.push({ month: '2026-12', ing: 300000, oko: 900000, zr: 20000, usd: null, eur: null, usdRate: null, eurRate: null });
  return s;
};

test('a transfer may use any two accounts, pool or rotating account; same end, pool→pool and unknown ids are refused', () => {
  const s = base();
  const ends = [...s.accounts.map((a) => a.id), ...Object.keys(SPECIAL_TARGETS), ...Object.keys(ROTATING_TARGETS)];
  let ok = 0;
  for (const a of ends) for (const b of ends) {
    const problem = validateTransaction(tr('t', a, b, 100), s);
    const bothPools = a in SPECIAL_TARGETS && b in SPECIAL_TARGETS;
    if (a === b || bothPools) assert.notEqual(problem, null, `${a}→${b}`);
    else { assert.equal(problem, null, `${a}→${b}`); ok += 1; }
  }
  assert.ok(ok > 100);
  assert.notEqual(validateTransaction(tr('t', 'acc_car', 'nope', 100), s), null);
  assert.notEqual(validateTransaction(tr('t', 'acc_car', 'acc_health', 0), s), null);
});

test('virtual → pool lowers only the account; pool → virtual raises it; totals and the month do not move', () => {
  const s = base();
  const before = { p: position(s, { month: '2026-12', uptoDate: TODAY }), m: monthStats(s, '2026-12') };
  s.transactions.push(tr('a', 'acc_car', '@savings', 30000), tr('b', '@zr', 'acc_health', 7000));
  const bal = accountBalances(s, TODAY);
  assert.equal(bal.get('acc_car'), 70000);
  assert.equal(bal.get('acc_health'), 57000);
  const p = position(s, { month: '2026-12', uptoDate: TODAY });
  assert.equal(p.total, before.p.total); // accounts on OKO are inside the bank balance: nothing is added or lost
  assert.equal(p.savings, before.p.savings + 30000 - 7000);
  const m = monthStats(s, '2026-12');
  assert.equal(m.toDistribute, before.m.toDistribute);
  assert.equal(m.spending, before.m.spending);
  assert.equal(m.outflow, before.m.outflow);
});

test('transfers into and out of a rotating account change its balance, in date order, and round trips cancel out', () => {
  const s = base();
  const rot0 = rotatingBalance(s, 'Adam', TODAY);
  s.transactions.push(tr('a', 'acc_car', '@rot_adam', 25000, { date: '2026-12-02' }));
  assert.equal(rotatingBalance(s, 'Adam', TODAY), rot0 + 25000);
  assert.equal(accountBalances(s, TODAY).get('acc_car'), 75000);
  assert.equal(rotatingBalance(s, 'Ada', TODAY), 200000); // the other card is untouched
  s.transactions.push(tr('b', '@rot_adam', 'acc_health', 10000, { date: '2026-12-03' }), tr('c', '@rot_ada', '@rot_adam', 5000, { date: '2026-12-04' }));
  assert.equal(rotatingBalance(s, 'Adam', TODAY), rot0 + 25000 - 10000 + 5000);
  assert.equal(rotatingBalance(s, 'Ada', TODAY), 200000 - 5000);
  assert.equal(accountBalances(s, TODAY).get('acc_health'), 60000);
  assert.equal(rotatingBalance(s, 'Adam', '2026-12-02'), rot0 + 25000); // history as of an earlier day
  const p = position(s, { month: '2026-12', uptoDate: TODAY });
  assert.equal(p.rotating, rotatingBalance(s, 'Adam', TODAY) + rotatingBalance(s, 'Ada', TODAY));
  // a card payment after the transfer is taken from the new balance
  s.transactions.push({ id: 'sp', type: 'spend', date: '2026-12-12', amount: 4000, note: '', accountId: 'acc_car', card: 'Adam' });
  assert.equal(rotatingBalance(s, 'Adam', TODAY), rot0 + 25000 - 10000 + 5000 - 4000);
  // A → rot → A leaves the account where it was
  const s2 = base();
  s2.transactions.push(tr('x', 'acc_car', '@rot_ada', 12345), tr('y', '@rot_ada', 'acc_car', 12345));
  assert.equal(accountBalances(s2, TODAY).get('acc_car'), 100000);
  assert.equal(rotatingBalance(s2, 'Ada', TODAY), 200000);
});

test('a balance setting on a rotating account still wins over earlier transfers', () => {
  const s = base();
  s.transactions.push(tr('a', 'acc_car', '@rot_adam', 25000, { date: '2026-12-02' }), { id: 'sb', type: 'setbalance', date: '2026-12-05', amount: 150000, note: '', accountId: '@rot_adam' });
  assert.equal(rotatingBalance(s, 'Adam', '2026-12-06'), 150000);
  s.transactions.push(tr('b', '@zr', '@rot_adam', 1000, { date: '2026-12-08' }));
  assert.equal(rotatingBalance(s, 'Adam', TODAY), 151000);
});

test('transfers survive cleaning, saving and loading, and are not counted as income, spending or deposits', () => {
  const s = base();
  const t = cleanTransaction(tr('t', '@savings', '@rot_ada', 999, { card: 'Adam', subId: 'zzz', person: 'Adam' }));
  assert.deepEqual(Object.keys(t).sort(), ['accountId', 'amount', 'date', 'id', 'note', 'toAccountId', 'type']);
  s.transactions.push(t);
  const n = normalizeState(clone(s));
  assert.equal(n.transactions.length, 1);
  assert.equal(n.version, 6);
  const m = monthStats(n, '2026-12');
  assert.deepEqual([m.income, m.deposits, m.spending, m.fixed, m.toDistribute], [0, 0, 0, 0, 0]);
});

test('spending straight from a pool or a rotating account: needs a description, lowers only what it should, is no card payment', async () => {
  const { entryProblem } = await import('../src/js/core/model.js');
  const { periodReport } = await import('../src/js/core/report.js');
  const { yearStats } = await import('../src/js/core/calc.js');
  const s = base();
  const spend = (id, acc, amount, extra = {}) => ({ id, type: 'spend', date: '2026-12-15', amount, note: 'x', accountId: acc, ...extra });
  for (const acc of ['@savings', '@ing', '@zr', '@rot_adam', '@rot_ada']) {
    assert.equal(validateTransaction(spend('a', acc, 100), s), null);
    assert.match(entryProblem(spend('a', acc, 100, { note: ' ' }), s), /opis/);
    assert.equal(entryProblem(spend('a', acc, 100), s), null);
  }
  // cleaning drops a card tag and sub-category that make no sense here
  assert.deepEqual(Object.keys(cleanTransaction(spend('a', '@zr', 100, { card: 'Adam', subId: 's' }))).sort(), ['accountId', 'amount', 'date', 'id', 'note', 'type']);
  const before = { p: position(s, { month: '2026-12', uptoDate: TODAY }), m: monthStats(s, '2026-12'), rot: rotatingBalance(s, 'Adam', TODAY) };
  s.transactions.push(spend('p1', '@savings', 11100), spend('p2', '@rot_adam', 2200), spend('p3', '@zr', 330));
  const after = { p: position(s, { month: '2026-12', uptoDate: TODAY }), m: monthStats(s, '2026-12') };
  assert.equal(rotatingBalance(s, 'Adam', TODAY), before.rot - 2200);
  assert.equal(after.p.total, before.p.total - 2200); // only the rotating balance is computed from entries
  assert.equal(after.m.spending, before.m.spending + 11100 + 2200 + 330);
  assert.equal(after.m.toDistribute, before.m.toDistribute); // spending never changes what is left to distribute
  assert.equal(after.m.spendByAccount.get('@rot_adam'), 2200);
  assert.deepEqual([...accountBalances(s, TODAY)].map(([k, v]) => `${k}=${v}`), [...accountBalances(base(), TODAY)].map(([k, v]) => `${k}=${v}`)); // no real account moves
  assert.equal(periodReport(s, '2026-12').unexplained.length, 0); // not a card payment, nothing to explain
  assert.equal(yearStats(s, 2026).totals.accountSpend, 11100 + 2200 + 330);
  // a balance setting on the rotating account still wins over earlier spending
  s.transactions.push({ id: 'sb', type: 'setbalance', date: '2026-12-18', amount: 90000, note: '', accountId: '@rot_adam' });
  assert.equal(rotatingBalance(s, 'Adam', TODAY), 90000);
});
