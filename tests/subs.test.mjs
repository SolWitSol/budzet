import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState, normalizeState, validateTransaction, entryProblem, cleanTransaction } from '../src/js/core/model.js';
import { monthStats, yearStats, position } from '../src/js/core/calc.js';
import { addSub, renameSub, removeSub, setDefaultSub, moveSub, moveItem, paidItems, isPaid, setPaid, paidSummary, unpaidCount } from '../src/js/core/subs.js';
import { mergeStates } from '../src/js/core/merge.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
const tx = (type, date, amount, extra = {}) => ({ id: `t${Math.random().toString(36).slice(2)}`, type, date, amount, note: '', ...extra });

/** A file saved by the previous version: flat fixed expenses, "Żarcie", no sub-categories. */
function oldFile() {
  const acc = (id, name, location) => ({ id, name, location, color: '#22d3ee', opening: 0, threshold: 20000, archived: false });
  const cat = (id, name, loan, limit = 0) => ({ id, name, loan, color: '#f43f5e', limit, archived: false });
  return {
    version: 1, savedAt: null,
    accounts: [acc('acc_food', 'Żarcie', 'own'), acc('acc_car', 'Auto', 'oko'), acc('acc_subs', 'Subskrypcje', 'own')],
    categories: [cat('cat_loan_adam', 'Rata Adam', true, 100000), cat('cat_loan_dacia', 'Rata Dacia', true, 50000), cat('cat_rent', 'Czynsz', false), cat('cat_power', 'Prąd', false),
      cat('cat_play', 'PLAY', false), cat('cat_zus', 'ZUS', false), cat('cat_accounting', 'Księgowość', false), cat('cat_overpay', 'Nadpłata', false), cat('cat_outside', 'Poza budżetem', false)],
    transactions: [
      tx('income', '2026-03-01', 1000000, { person: 'Adam' }),
      tx('expense', '2026-03-05', 150000, { categoryId: 'cat_loan_adam' }),
      tx('expense', '2026-03-05', 80000, { categoryId: 'cat_rent' }),
      tx('expense', '2026-03-06', 30000, { categoryId: 'cat_zus', note: 'marzec' }),
      tx('expense', '2026-03-07', 20000, { categoryId: 'cat_outside' }), // old entry without a description must still load
      tx('spend', '2026-03-08', 5000, { accountId: 'acc_food' }),
    ],
    recurring: [{ id: 'r1', type: 'expense', categoryId: 'cat_power', amount: 20000, note: '', day: 10, lastMonth: '2026-03', active: true }],
    snapshots: [], fx: {}, settings: {},
  };
}

test('migration: old flat fixed expenses become sub-categories, nothing is lost, "do rozdysponowania" is unchanged', () => {
  const before = oldFile();
  const s = normalizeState(clone(before));
  const m = monthStats(s, '2026-03');
  assert.equal(m.fixed, 150000 + 80000 + 20000); // ZUS moved to JDG (account), the rest stays fixed
  assert.equal(m.toDistribute, 1000000 - 150000 - 80000 - 30000 - 20000 - 0 + 0 - 0);
  assert.equal(s.accounts.find((a) => a.id === 'acc_food').name, 'Jedzenie');
  assert.ok(s.accounts.find((a) => a.id === 'acc_jdg'));
  const loans = s.categories.find((c) => c.id === 'cat_loans');
  assert.equal(loans.limit, 150000);
  assert.ok(loans.loan);
  assert.equal(m.loans, 150000);
  const rent = s.transactions.find((t) => t.categoryId === 'cat_media');
  assert.equal(rent.subId, 'sub_rent');
  const zus = s.transactions.find((t) => t.subId === 'sub_jdg_zus');
  assert.equal(zus.type, 'spend');
  assert.equal(zus.accountId, 'acc_jdg');
  assert.equal(zus.note, 'marzec');
  assert.equal(s.transactions.length, before.transactions.length + 1); // + deposit paired with the ZUS spend
  assert.equal(position(s, { month: '2026-03' }).balances.get('acc_jdg'), 0);
  assert.equal(s.recurring[0].categoryId, 'cat_media');
  assert.equal(s.recurring[0].subId, 'sub_power');
  assert.ok(!s.categories.some((c) => ['cat_zus', 'cat_rent', 'cat_loan_adam'].includes(c.id)));
  assert.equal(s.categories.find((c) => c.id === 'cat_outside').special, 'outside');
  assert.equal(s.categories.find((c) => c.id === 'cat_overpay').track, false);
  assert.deepEqual(s.accounts.find((a) => a.id === 'acc_car').subs.map((x) => x.name), ['Paliwo', 'Naprawy', 'Części', 'Ubezpieczenie']);
  // idempotent: loading the migrated data again changes nothing
  assert.deepEqual(normalizeState(clone(s)), s);
});

test('migration gives the same ids on two phones, so merging does not duplicate entries', () => {
  const file = oldFile();
  const a = normalizeState(clone(file));
  const b = normalizeState(clone(file));
  const merged = mergeStates(null, a, b);
  assert.equal(merged.transactions.length, a.transactions.length);
  assert.equal(merged.accounts.length, a.accounts.length);
});

test('sub-category on entries: validated against the parent, kept by cleanTransaction, statistics by detail', () => {
  const s = createDefaultState();
  const ok = tx('spend', '2026-05-02', 20000, { accountId: 'acc_car', subId: 'sub_car_fuel' });
  assert.equal(validateTransaction(ok, s), null);
  assert.notEqual(validateTransaction({ ...ok, subId: 'sub_loan_adam' }, s), null);
  assert.notEqual(validateTransaction(tx('expense', '2026-05-02', 100, { categoryId: 'cat_media', subId: 'sub_car_fuel' }), s), null);
  assert.equal(cleanTransaction({ ...ok, subId: '' }).subId, undefined);
  s.transactions.push(ok, tx('spend', '2026-05-03', 5000, { accountId: 'acc_car' }), tx('expense', '2026-05-04', 90000, { categoryId: 'cat_loans', subId: 'sub_loan_ada' }));
  const m = monthStats(s, '2026-05');
  assert.equal(m.bySub.get('acc_car/sub_car_fuel'), 20000);
  assert.equal(m.bySub.get('acc_car/'), 5000);
  assert.equal(m.bySub.get('cat_loans/sub_loan_ada'), 90000);
  assert.equal(m.spendByAccount.get('acc_car'), 25000); // the general view is the sum of the detailed one
  const y = yearStats(s, 2026).totals;
  assert.equal(y.bySub.get('acc_car/sub_car_fuel'), 20000);
});

test('"Poza budżetem" needs a description when typed by the user, old entries still load', () => {
  const s = createDefaultState();
  assert.notEqual(entryProblem(tx('expense', '2026-05-02', 100, { categoryId: 'cat_outside' }), s), null);
  assert.notEqual(entryProblem(tx('expense', '2026-05-02', 100, { categoryId: 'cat_outside', note: '   ' }), s), null);
  assert.equal(entryProblem(tx('expense', '2026-05-02', 100, { categoryId: 'cat_outside', note: 'prezent' }), s), null);
  assert.equal(entryProblem(tx('expense', '2026-05-02', 100, { categoryId: 'cat_media' }), s), null);
});

test('sub-categories: add, rename, duplicates, default (optional), remove keeps entries, order', () => {
  const s = createDefaultState();
  assert.ok(addSub(s, 'account', 'acc_health', 'Lekarz').sub);
  assert.match(addSub(s, 'account', 'acc_health', ' lekarz ').error, /już istnieje/);
  assert.match(addSub(s, 'account', 'acc_health', '').error, /wymagana/);
  const lekarz = s.accounts.find((a) => a.id === 'acc_health').subs[0];
  assert.equal(s.accounts.find((a) => a.id === 'acc_health').defaultSub, null); // never forced
  setDefaultSub(s, 'account', 'acc_health', lekarz.id);
  assert.equal(s.accounts.find((a) => a.id === 'acc_health').defaultSub, lekarz.id);
  assert.equal(renameSub(s, 'account', 'acc_health', lekarz.id, 'Dentysta'), null);
  s.transactions.push(tx('spend', '2026-05-02', 100, { accountId: 'acc_health', subId: lekarz.id }));
  removeSub(s, 'account', 'acc_health', lekarz.id);
  assert.equal(s.accounts.find((a) => a.id === 'acc_health').defaultSub, null);
  assert.equal(s.transactions[0].subId, undefined);
  assert.equal(s.transactions.length, 1);
  assert.ok(moveSub(s, 'account', 'acc_car', 'sub_car_parts', -1));
  assert.deepEqual(s.accounts.find((a) => a.id === 'acc_car').subs.map((x) => x.name), ['Paliwo', 'Części', 'Naprawy', 'Ubezpieczenie']);
  assert.ok(!moveSub(s, 'account', 'acc_car', 'sub_car_fuel', -1)); // already first
});

test('own order of accounts and categories survives saving, loading and merging two phones', () => {
  const base = createDefaultState();
  const local = clone(base);
  const ids = local.accounts.filter((a) => a.location === 'oko').map((a) => a.id); // Zdrowie, Randki, Auto, JDG
  assert.ok(moveItem(local, 'account', 'acc_car', -1, ids));
  assert.ok(moveItem(local, 'account', 'acc_car', -1, local.accounts.filter((a) => a.location === 'oko').map((a) => a.id)));
  const order = (st) => st.accounts.filter((a) => a.location === 'oko').map((a) => a.name);
  assert.deepEqual(order(local), ['Zdrowie', 'Auto', 'Randki', 'JDG'].slice(0, 0).concat(['Auto', 'Zdrowie', 'Randki', 'JDG']));
  assert.deepEqual(order(normalizeState(clone(local))), order(local));
  const remote = clone(base);
  remote.snapshots.push({ month: '2026-01', ing: 1, oko: 1, zr: 0, usd: 0, eur: 0, usdRate: null, eurRate: null });
  const merged = mergeStates(base, local, remote);
  assert.deepEqual(order(merged), order(local));
  assert.equal(merged.snapshots.length, 1);
  const catIds = local.categories.map((c) => c.id);
  assert.ok(moveItem(local, 'category', 'cat_media', -1, catIds));
  assert.equal(local.categories[0].id, 'cat_media');
});

test('paid marks: tracked items, per month, summary and counter, merged between phones', () => {
  const s = createDefaultState();
  const items = paidItems(s);
  assert.deepEqual(items.map((x) => x.label), ['Kredyty › Rata Adam', 'Kredyty › Rata Ada', 'Kredyty › Rata Medlinker', 'Kredyty › Rata Dacia', 'Media › Czynsz', 'Media › Prąd', 'Media › Play']);
  assert.equal(unpaidCount(s, '2026-05'), 7);
  setPaid(s, '2026-05', 'cat_media', 'sub_rent', true);
  assert.ok(isPaid(s, '2026-05', 'cat_media', 'sub_rent'));
  assert.ok(!isPaid(s, '2026-06', 'cat_media', 'sub_rent')); // every month starts unpaid
  assert.deepEqual(paidSummary(s, '2026-05', 'cat_media'), { total: 3, paid: 1, unpaid: 2 });
  assert.equal(unpaidCount(s, '2026-05'), 6);
  const base = createDefaultState();
  const a = clone(base); const b = clone(base);
  setPaid(a, '2026-05', 'cat_media', 'sub_rent', true);
  setPaid(b, '2026-05', 'cat_media', 'sub_power', true);
  const merged = mergeStates(base, a, b);
  assert.ok(merged.paid['2026-05|cat_media|sub_rent'] && merged.paid['2026-05|cat_media|sub_power']);
  const a2 = clone(merged);
  setPaid(a2, '2026-05', 'cat_media', 'sub_rent', false); // unmarking on one phone sticks after merge
  const m2 = mergeStates(merged, a2, merged);
  assert.ok(!m2.paid['2026-05|cat_media|sub_rent'] && m2.paid['2026-05|cat_media|sub_power']);
  assert.deepEqual(normalizeState(clone(s)).paid, s.paid);
  // a category without sub-categories is tracked as a whole; "Nadpłata" and "Poza budżetem" are not tracked
  s.categories.find((c) => c.id === 'cat_media').subs = [];
  assert.ok(paidItems(s).some((x) => x.label === 'Media' && x.subId === ''));
  assert.ok(!paidItems(s).some((x) => /Nadpłata|Poza/.test(x.label)));
});

test('a recurring fixed cost adds entries by itself but never touches the paid marks', async () => {
  const { dueRecurring, makeRecurring } = await import('../src/js/core/recurring.js');
  const s = createDefaultState();
  const first = tx('expense', '2026-10-15', 120000, { categoryId: 'cat_media', subId: 'sub_rent' });
  s.transactions.push(first);
  s.recurring.push(makeRecurring(first, 'rec1'));
  const due = dueRecurring(s, '2026-12-20', 1);
  assert.ok(due.txs.length >= 1);
  assert.deepEqual(s.paid, {});
  assert.equal(unpaidCount(s, '2026-12'), 7); // still unpaid until the user confirms
});

test('"Do zapłaty": only unpaid items that already have an amount, per month', async () => {
  const { dueItems } = await import('../src/js/core/subs.js');
  const s = createDefaultState();
  assert.deepEqual(dueItems(s, '2026-12'), []); // nothing entered yet
  s.transactions.push(tx('expense', '2026-12-03', 120000, { categoryId: 'cat_media', subId: 'sub_rent' }), tx('expense', '2026-12-04', 9900, { categoryId: 'cat_media', subId: 'sub_power' }), tx('expense', '2026-12-04', 500, { categoryId: 'cat_overpay' }));
  assert.deepEqual(dueItems(s, '2026-12').map((x) => [x.label, x.amount]), [['Media › Czynsz', 120000], ['Media › Prąd', 9900]]);
  setPaid(s, '2026-12', 'cat_media', 'sub_power', true);
  assert.deepEqual(dueItems(s, '2026-12').map((x) => x.label), ['Media › Czynsz']);
  assert.deepEqual(dueItems(s, '2027-01'), []);
});

test('regression: sub-categories stripped by an older app version are put back once, version 1 files still load, new data is version 2', () => {
  const s = createDefaultState();
  assert.equal(s.version, 3);
  // what an old client saves back: same categories and accounts, but no `subs`, no migration flags, no paid marks, no subId on entries
  const stripped = clone(s);
  for (const x of [...stripped.accounts, ...stripped.categories]) { delete x.subs; delete x.defaultSub; }
  stripped.version = 1;
  stripped.settings = { migrations: { ownAccounts: true } };
  stripped.transactions.push(tx('expense', '2026-12-03', 120000, { categoryId: 'cat_media' }));
  const fixed = normalizeState(clone(stripped));
  assert.deepEqual(fixed.categories.find((c) => c.id === 'cat_media').subs.map((x) => x.name), ['Czynsz', 'Prąd', 'Play']);
  assert.deepEqual(fixed.categories.find((c) => c.id === 'cat_loans').subs.map((x) => x.name), ['Rata Adam', 'Rata Ada', 'Rata Medlinker', 'Rata Dacia']);
  assert.deepEqual(fixed.accounts.find((a) => a.id === 'acc_car').subs.map((x) => x.name), ['Paliwo', 'Naprawy', 'Części', 'Ubezpieczenie']);
  assert.deepEqual(fixed.accounts.find((a) => a.id === 'acc_jdg').subs.map((x) => x.name), ['ZUS', 'Księgowość']);
  assert.equal(fixed.transactions.length, 1); // entries are kept
  assert.equal(fixed.version, 3);
  assert.throws(() => normalizeState({ ...clone(s), version: 4 }), /Nieobsługiwana wersja/);
  // a user who removed all sub-categories AFTER the repair is not overruled again
  fixed.categories.find((c) => c.id === 'cat_media').subs = [];
  assert.deepEqual(normalizeState(clone(fixed)).categories.find((c) => c.id === 'cat_media').subs, []);
});

test('scenario: a recurring cost answered "paid" counts only for that month; next month the new entry is unpaid and shows in "Do zapłaty"', async () => {
  const { applyRecurring, makeRecurring } = await import('../src/js/core/recurring.js');
  const { dueItems } = await import('../src/js/core/subs.js');
  const s = createDefaultState();
  const first = tx('expense', '2026-12-05', 120000, { categoryId: 'cat_media', subId: 'sub_rent' });
  s.transactions.push(first);
  s.recurring.push(makeRecurring(first, 'rec-rent'));
  setPaid(s, '2026-12', 'cat_media', 'sub_rent', true); // the user answered "Tak" when adding it
  assert.deepEqual(dueItems(s, '2026-12'), []);
  assert.equal(applyRecurring(s, '2027-01-10', 1), 1); // 5 Jan has passed
  const added = s.transactions.filter((t) => t.id !== first.id);
  assert.equal(added.length, 1); // 5 Jan already passed on 10 Jan
  assert.equal(added[0].subId, 'sub_rent');
  assert.deepEqual(dueItems(s, '2027-01').map((x) => [x.label, x.amount]), [['Media › Czynsz', 120000]]); // unpaid again
  assert.deepEqual(dueItems(s, '2026-12'), []); // December stays paid
  assert.ok(isPaid(s, '2026-12', 'cat_media', 'sub_rent'));
  assert.ok(!isPaid(s, '2027-01', 'cat_media', 'sub_rent'));
  // one more month later, after the user paid January
  setPaid(s, '2027-01', 'cat_media', 'sub_rent', true);
  applyRecurring(s, '2027-02-10', 2);
  assert.deepEqual(dueItems(s, '2027-02').map((x) => x.label), ['Media › Czynsz']);
  assert.deepEqual(dueItems(s, '2027-01'), []);
});

test('rotating accounts: new physical accounts, added once to old data, own balance never changes by a refill', async () => {
  const { buildRefill, undoRefill, isRotating } = await import('../src/js/core/refill.js');
  const { accountBalances } = await import('../src/js/core/calc.js');
  const d = createDefaultState();
  assert.deepEqual(d.accounts.filter((a) => a.rotating).map((a) => [a.name, a.location]), [['Rotacyjne Adam', 'own'], ['Rotacyjne Ada', 'own']]);
  // old file: the two accounts are added once, an existing account with that name is left alone
  const old = oldFile();
  old.accounts.push({ id: 'mine', name: 'rotacyjne ada', location: 'own', color: '#22d3ee', opening: 0, threshold: 0, archived: false });
  const migrated = normalizeState(clone(old));
  assert.ok(migrated.accounts.some((a) => a.id === 'acc_rot_adam' && a.rotating));
  assert.ok(!migrated.accounts.some((a) => a.id === 'acc_rot_ada'));
  assert.equal(migrated.accounts.filter((a) => a.id === 'acc_rot_adam').length, 1);
  assert.deepEqual(normalizeState(clone(migrated)), migrated); // not added again, nothing else changes

  // the scenario: 2000 deposited from income, fuel 200 + supplements 100 refilled from virtual accounts
  const s = createDefaultState();
  s.transactions.push(tx('income', '2026-12-01', 1000000, { person: 'Adam' }), tx('deposit', '2026-12-02', 200000, { accountId: 'acc_rot_adam' }),
    tx('deposit', '2026-12-02', 50000, { accountId: 'acc_car' }), tx('deposit', '2026-12-02', 30000, { accountId: 'acc_health' }));
  const before = { bal: accountBalances(s, '2026-12-31'), m: monthStats(s, '2026-12') };
  const r = buildRefill(s, 'acc_rot_adam', [{ accountId: 'acc_car', subId: 'sub_car_fuel', text: '200' }, { accountId: 'acc_health', subId: '', text: '100,00' }, { accountId: 'acc_dates', subId: '', text: '' }], { date: '2026-12-28', by: 'Adam', now: 1 });
  assert.equal(r.error, undefined);
  assert.equal(r.txs.length, 2); // empty row skipped
  assert.equal(r.total, 30000);
  s.transactions.push(...r.txs);
  assert.ok(r.txs.every((t) => t.type === 'spend' && t.via === 'acc_rot_adam' && t.grp === r.grp));
  const after = accountBalances(s, '2026-12-31');
  assert.equal(after.get('acc_rot_adam'), 200000); // the card is "full" again: 2000 zł
  assert.equal(after.get('acc_car'), before.bal.get('acc_car') - 20000);
  assert.equal(after.get('acc_health'), before.bal.get('acc_health') - 10000);
  const m = monthStats(s, '2026-12');
  assert.equal(m.toDistribute, before.m.toDistribute); // no invented income, nothing taken from "do rozdysponowania"
  assert.equal(m.accountSpend, 30000); // counted once, as spending of the virtual accounts
  assert.equal(m.bySub.get('acc_car/sub_car_fuel'), 20000);
  assert.equal(m.spending, 30000);
  assert.equal(position(s, { month: '2026-12' }).virtualOwn, 200000); // the card itself still counts 2000 in the total
  assert.deepEqual(normalizeState(clone(s)).transactions.filter((t) => t.grp).map((t) => t.via), ['acc_rot_adam', 'acc_rot_adam']); // saved and loaded
  // errors
  assert.match(buildRefill(s, 'acc_car', [{ accountId: 'acc_health', text: '1' }], { date: '2026-12-28' }).error, /rotacyjne/);
  assert.match(buildRefill(s, 'acc_rot_adam', [{ accountId: 'acc_food', text: '1' }], { date: '2026-12-28' }).error, /wirtualne/);
  assert.match(buildRefill(s, 'acc_rot_adam', [{ accountId: 'acc_car', text: 'abc' }], { date: '2026-12-28' }).error, /Pozycja 1/);
  assert.match(buildRefill(s, 'acc_rot_adam', [{ accountId: 'acc_car', text: '' }], { date: '2026-12-28' }).error, /co najmniej jedną/);
  assert.ok(isRotating(s.accounts.find((a) => a.id === 'acc_rot_ada')));
  // undo removes the whole refill, nothing else
  assert.equal(undoRefill(s, r.grp), 2);
  assert.equal(accountBalances(s, '2026-12-31').get('acc_car'), before.bal.get('acc_car'));
  assert.equal(s.transactions.length, 4);
});

test('rotating account: a plain spend without category needs a note, lowers the balance and counts as "Poza budżetem" once', async () => {
  const { accountBalances } = await import('../src/js/core/calc.js');
  const s = createDefaultState();
  s.transactions.push(tx('income', '2026-12-01', 1000000, { person: 'Adam' }), tx('deposit', '2026-12-02', 200000, { accountId: 'acc_rot_adam' }));
  const toDistribute = monthStats(s, '2026-12').toDistribute;
  const noNote = tx('spend', '2026-12-10', 15000, { accountId: 'acc_rot_adam' });
  assert.match(entryProblem(noNote, s), /opisu/);
  assert.equal(entryProblem({ ...noNote, note: 'lekarz' }, s), null);
  assert.equal(entryProblem(tx('spend', '2026-12-10', 100, { accountId: 'acc_car' }), s), null); // other accounts: note optional
  s.transactions.push({ ...noNote, note: 'lekarz' });
  assert.equal(accountBalances(s, '2026-12-31').get('acc_rot_adam'), 185000);
  const m = monthStats(s, '2026-12');
  assert.equal(m.byCategory.get('cat_outside'), 15000);
  assert.equal(m.spending, 15000); // counted once
  assert.equal(m.toDistribute, toDistribute);
  assert.ok(!m.spendByAccount.has('acc_rot_adam'));
  // a refill (via) is not "outside"
  s.transactions.push(tx('spend', '2026-12-11', 5000, { accountId: 'acc_car', via: 'acc_rot_adam', grp: 'g1' }));
  assert.equal(monthStats(s, '2026-12').byCategory.get('cat_outside'), 15000);
  assert.deepEqual(normalizeState(JSON.parse(JSON.stringify(s))).transactions.length, s.transactions.length);
});
