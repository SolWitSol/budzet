import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState, normalizeState, targetInfo, validateTransaction, SPECIAL_TARGETS } from '../src/js/core/model.js';
import { position, accountBalances, monthStats } from '../src/js/core/calc.js';
import { deletionPlan, deleteAccount, restoreAccount } from '../src/js/core/accounts.js';
import { yearSummary } from '../src/js/core/summary.js';
import { mergeStates } from '../src/js/core/merge.js';

const TODAY = '2027-03-10';
const tx = (id, type, amount, extra = {}) => ({ id, type, date: '2027-03-05', amount, note: '', ...extra });
const withTx = (...list) => { const s = createDefaultState(); s.transactions.push(...list); return s; };
const snap = (s, oko, ing = 0) => s.snapshots.push({ month: '2027-03', ing, oko, zr: 0, usd: null, eur: null, usdRate: null, eurRate: null });

test('Jedzenie, Subskrypcje and both Wolne środki are separate physical accounts: in the total, not in savings', () => {
  const s = withTx(
    tx('d1', 'deposit', 50000, { accountId: 'acc_food' }), tx('d2', 'deposit', 20000, { accountId: 'acc_free_adam' }),
    tx('d3', 'deposit', 10000, { accountId: 'acc_subs' }), tx('d4', 'deposit', 30000, { accountId: 'acc_car' }));
  snap(s, 100000, 40000);
  const p = position(s, { month: '2027-03', uptoDate: TODAY });
  assert.equal(p.virtualOnOko, 30000, 'only Zdrowie/Randki/Auto are parts of OKO');
  assert.equal(p.savings, 70000);
  assert.equal(p.virtualOwn, 80000);
  assert.equal(p.total - p.rotating, 40000 + 100000 + 80000);
});

test('old data with Jedzenie / Wolne środki / Subskrypcje on OKO is migrated once, entries untouched', () => {
  const old = createDefaultState();
  for (const a of old.accounts) a.location = 'oko';
  old.settings = {};
  old.transactions.push(tx('e1', 'spend', 1234, { accountId: 'acc_food' }), tx('e2', 'deposit', 500, { accountId: 'acc_free_ada' }));
  const n = normalizeState(old);
  const loc = (id) => n.accounts.find((a) => a.id === id).location;
  assert.deepEqual(['acc_food', 'acc_subs', 'acc_free_adam', 'acc_free_ada'].map(loc), ['own', 'own', 'own', 'own']);
  assert.deepEqual(['acc_health', 'acc_dates', 'acc_car'].map(loc), ['oko', 'oko', 'oko']);
  assert.equal(n.transactions.length, 2);
  assert.equal(n.settings.migrations.ownAccounts, true);
  // a later, deliberate change by the user is not undone
  n.accounts.find((a) => a.id === 'acc_food').location = 'oko';
  assert.equal(normalizeState(JSON.parse(JSON.stringify(n))).accounts.find((a) => a.id === 'acc_food').location, 'oko');
});

test('migration does not touch accounts the user added', () => {
  const old = createDefaultState();
  old.settings = {};
  old.accounts.push({ id: 'acc_x', name: 'Wakacje', location: 'oko', color: '#22d3ee', opening: 0, threshold: 0, archived: false });
  assert.equal(normalizeState(old).accounts.find((a) => a.id === 'acc_x').location, 'oko');
});

test('spending from Jedzenie stays in statistics and the year summary', () => {
  const s = withTx(tx('d', 'deposit', 80000, { accountId: 'acc_food' }), tx('s', 'spend', 30000, { accountId: 'acc_food' }), tx('i', 'income', 200000, { person: 'Adam' }));
  const m = monthStats(s, '2027-03');
  assert.equal(m.spendByAccount.get('acc_food'), 30000);
  assert.equal(m.accountSpend, 30000);
  const text = JSON.stringify(yearSummary(s, 2027, TODAY));
  assert.match(text, /Jedzenie/);
});

test('deposit from income to savings, Adam ING and ŻR: lowers "do rozdysponowania", changes no balance, no double counting', () => {
  const s = withTx(tx('i', 'income', 500000, { person: 'Adam' }), tx('x1', 'expense', 100000, { categoryId: 'cat_media' }),
    tx('a', 'deposit', 50000, { accountId: '@savings' }), tx('b', 'deposit', 30000, { accountId: '@ing' }), tx('c', 'deposit', 20000, { accountId: '@zr' }), tx('d', 'deposit', 10000, { accountId: 'acc_car' }));
  for (const t of s.transactions) assert.equal(validateTransaction(t, s), null, t.id);
  normalizeState(JSON.parse(JSON.stringify(s)));
  const m = monthStats(s, '2027-03');
  assert.equal(m.deposits, 110000);
  assert.equal(m.toDistribute, 500000 - 100000 - 110000);
  assert.equal(m.depositsByAccount.get('@savings'), 50000);
  snap(s, 300000, 80000);
  const before = position(createWithoutSpecials(s), { month: '2027-03', uptoDate: TODAY });
  const p = position(s, { month: '2027-03', uptoDate: TODAY });
  assert.equal(p.total, before.total, 'the bank balances are the source of truth');
  assert.equal(p.savings, before.savings);
  assert.equal(accountBalances(s, TODAY).get('acc_car'), 10000);
});
function createWithoutSpecials(s) { const c = structuredClone(s); c.transactions = c.transactions.filter((t) => !String(t.accountId).startsWith('@')); return c; }

test('special targets work for deposits, transfers and (with a description) spending', () => {
  const s = createDefaultState();
  assert.equal(validateTransaction(tx('x', 'spend', 100, { accountId: '@savings' }), s), null);
  assert.equal(validateTransaction(tx('y', 'transfer', 100, { accountId: '@ing', toAccountId: 'acc_car' }), s), null);
  assert.notEqual(validateTransaction(tx('y2', 'transfer', 100, { accountId: '@ing', toAccountId: '@zr' }), s), null); // pool to pool changes nothing
  assert.equal(validateTransaction(tx('z', 'deposit', 100, { accountId: '@zr' }), s), null);
  assert.equal(targetInfo(s, '@savings').name, SPECIAL_TARGETS['@savings'].name);
  assert.equal(targetInfo(s, 'acc_car').name, 'Auto');
});

test('deleting a never used account removes it completely', () => {
  const s = createDefaultState();
  s.accounts.push({ id: 'acc_new', name: 'Wakacje', location: 'oko', color: '#22d3ee', opening: 0, threshold: 0, archived: false, deleted: false });
  assert.equal(deletionPlan(s, 'acc_new', TODAY).mode, 'remove');
  assert.deepEqual(deleteAccount(s, 'acc_new', { today: TODAY }), { mode: 'remove', moved: 0 });
  assert.ok(!s.accounts.some((a) => a.id === 'acc_new'));
});

test('deleting an account with history hides it, keeps entries and statistics, drops it from the sums', () => {
  const s = withTx(tx('d', 'deposit', 50000, { accountId: 'acc_car' }), tx('s', 'spend', 20000, { accountId: 'acc_car' }));
  snap(s, 100000);
  assert.equal(position(s, { month: '2027-03', uptoDate: TODAY }).savings, 100000 - 30000);
  assert.equal(deletionPlan(s, 'acc_car', TODAY).balance, 30000);
  const r = deleteAccount(s, 'acc_car', { today: TODAY });
  assert.equal(r.mode, 'hide');
  assert.equal(s.transactions.length, 2);
  assert.equal(s.accounts.find((a) => a.id === 'acc_car').deleted, true);
  assert.equal(position(s, { month: '2027-03', uptoDate: TODAY }).savings, 100000, 'a removed virtual account returns its money to savings');
  assert.equal(monthStats(s, '2027-03').spendByAccount.get('acc_car'), 20000, 'spending stays in statistics');
  assert.equal(targetInfo(s, 'acc_car').name, 'Auto (usunięte)');
  const back = normalizeState(JSON.parse(JSON.stringify(s)));
  assert.equal(back.accounts.find((a) => a.id === 'acc_car').deleted, true);
  assert.equal(deletionPlan(s, 'acc_car', TODAY), null, 'cannot delete twice');
});

test('a removed physical account drops out of the total', () => {
  const s = withTx(tx('d', 'deposit', 40000, { accountId: 'acc_subs' }));
  snap(s, 100000);
  assert.equal(position(s, { month: '2027-03', uptoDate: TODAY }).total - 400000, 140000);
  deleteAccount(s, 'acc_subs', { today: TODAY });
  assert.equal(position(s, { month: '2027-03', uptoDate: TODAY }).total - 400000, 100000);
});

test('balance can be moved to another account before deleting', () => {
  const s = withTx(tx('d', 'deposit', 40000, { accountId: 'acc_subs' }));
  assert.match(deleteAccount(s, 'acc_subs', { moveTo: 'acc_subs', today: TODAY }).error, /inne konto/);
  assert.match(deleteAccount(s, 'acc_subs', { moveTo: 'acc_nope', today: TODAY }).error, /inne konto/);
  assert.equal(s.accounts.find((a) => a.id === 'acc_subs').deleted, false);
  const r = deleteAccount(s, 'acc_subs', { moveTo: 'acc_food', today: TODAY, by: 'Ada' });
  assert.equal(r.moved, 40000);
  const b = accountBalances(s, TODAY);
  assert.equal(b.get('acc_food'), 40000);
  assert.equal(b.get('acc_subs'), 0);
  const t = s.transactions.at(-1);
  assert.deepEqual([t.type, t.accountId, t.toAccountId, t.by], ['transfer', 'acc_subs', 'acc_food', 'Ada']);
  normalizeState(JSON.parse(JSON.stringify(s)));
});

test('negative balance is covered from the target account', () => {
  const s = withTx(tx('s', 'spend', 5000, { accountId: 'acc_subs' }));
  deleteAccount(s, 'acc_subs', { moveTo: 'acc_food', today: TODAY });
  const b = accountBalances(s, TODAY);
  assert.equal(b.get('acc_subs'), 0);
  assert.equal(b.get('acc_food'), -5000);
});

test('standing entries of a deleted account are removed; a removed account can be restored', () => {
  const s = withTx(tx('d', 'deposit', 100, { accountId: 'acc_car' }));
  s.recurring.push({ id: 'r1', type: 'spend', amount: 100, accountId: 'acc_car', note: '', day: 5, lastMonth: '2027-02', active: true });
  deleteAccount(s, 'acc_car', { today: TODAY });
  assert.equal(s.recurring.length, 0);
  assert.equal(restoreAccount(s, 'acc_car'), null);
  assert.equal(s.accounts.find((a) => a.id === 'acc_car').deleted, false);
  assert.match(restoreAccount(s, 'acc_car'), /Nie znaleziono/);
});

test('a removed name can be reused; restoring then reports the clash', () => {
  const s = withTx(tx('d', 'deposit', 100, { accountId: 'acc_car' }));
  deleteAccount(s, 'acc_car', { today: TODAY });
  s.accounts.push({ id: 'acc_new', name: 'Auto', location: 'oko', color: '#22d3ee', opening: 0, threshold: 0, archived: false, deleted: false });
  assert.match(restoreAccount(s, 'acc_car'), /już istnieje/);
});

test('two phones: one deletes an account, the other adds an entry to it – nothing is lost', () => {
  const base = withTx(tx('d', 'deposit', 100, { accountId: 'acc_car' }));
  const a = structuredClone(base); const b = structuredClone(base);
  deleteAccount(a, 'acc_car', { today: TODAY });
  b.transactions.push(tx('late', 'spend', 50, { accountId: 'acc_car' }));
  const m = mergeStates(base, a, b);
  normalizeState(m);
  assert.equal(m.transactions.length, 2);
  assert.equal(m.accounts.find((x) => x.id === 'acc_car').deleted, true);
});
