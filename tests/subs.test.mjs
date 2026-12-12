import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState, normalizeState, validateTransaction, entryProblem, cleanTransaction } from '../src/js/core/model.js';
import { monthStats, yearStats, position } from '../src/js/core/calc.js';
import { addSub, renameSub, removeSub, setDefaultSub, moveSub, moveItem, paidItems, isPaid, setPaid, paidSummary, unpaidCount } from '../src/js/core/subs.js';
import { mergeStates } from '../src/js/core/merge.js';
import { periodKey, periodRange, periodKeys, periodReport, assignCard, isUnexplained } from '../src/js/core/report.js';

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
  assert.equal(unpaidCount(s, '2026-05'), 0, 'nothing is owed until an entry exists');
  for (const subId of ['sub_rent', 'sub_power', 'sub_play']) s.transactions.push(tx('expense', '2026-05-05', 1000, { categoryId: 'cat_media', subId }));
  s.transactions.push(tx('expense', '2026-05-06', 1000, { categoryId: 'cat_loans', subId: s.categories.find((c) => c.id === 'cat_loans').subs[0].id }));
  assert.equal(unpaidCount(s, '2026-05'), 4);
  setPaid(s, '2026-05', 'cat_media', 'sub_rent', true);
  assert.ok(isPaid(s, '2026-05', 'cat_media', 'sub_rent'));
  assert.ok(!isPaid(s, '2026-06', 'cat_media', 'sub_rent')); // every month starts unpaid
  assert.deepEqual(paidSummary(s, '2026-05', 'cat_media'), { total: 3, paid: 1, unpaid: 2 });
  assert.equal(unpaidCount(s, '2026-05'), 3);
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
  s.transactions.push(...due.txs);
  assert.ok(unpaidCount(s, '2026-12') >= 1); // still unpaid until the user confirms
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
  assert.equal(s.version, 9);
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
  assert.equal(fixed.version, 9);
  assert.throws(() => normalizeState({ ...clone(s), version: 10 }), /Nieobsługiwana wersja/);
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

test('rotating cards: tag on virtual spends and outside expenses, no extra cost, stats by card, v3 data converted', () => {
  const s = createDefaultState();
  assert.ok(!s.accounts.some((a) => a.name.startsWith('Rotacyjne')));
  s.transactions.push(tx('income', '2026-12-01', 1000000, { person: 'Adam' }), tx('deposit', '2026-12-02', 50000, { accountId: 'acc_car' }));
  const before = monthStats(s, '2026-12');
  s.transactions.push(tx('spend', '2026-12-05', 20000, { accountId: 'acc_car', subId: 'sub_car_fuel', card: 'Adam' }),
    tx('spend', '2026-12-06', 3000, { accountId: 'acc_car', card: 'Ada' }),
    tx('spend', '2026-12-07', 1000, { accountId: 'acc_car' }),
    tx('expense', '2026-12-08', 7000, { categoryId: 'cat_outside', note: 'prezent', card: 'Adam' }),
    tx('expense', '2026-12-08', 9000, { categoryId: 'cat_media', card: 'Adam' })); // fixed expenses are not tagged
  const m = monthStats(s, '2026-12');
  const rep = periodReport(s, '2026-11'); // 10.11 – 9.12
  assert.deepEqual(rep.cards[0].rows, [{ label: 'Auto › Paliwo', value: 20000 }, { label: 'Poza budżetem', value: 7000 }]); // Adam
  assert.deepEqual(rep.cards[1].rows, [{ label: 'Auto', value: 3000 }]);
  assert.equal(rep.cards[0].total, 27000);
  assert.equal(m.accountSpend, 24000); // the tag adds nothing: 200 + 30 + 10
  assert.equal(m.spending, 24000 + 16000);
  assert.equal(m.toDistribute, before.toDistribute - 16000);
  const loaded = normalizeState(JSON.parse(JSON.stringify(s)));
  assert.equal(loaded.transactions.find((t) => t.card === 'Ada')?.amount, 3000);
  assert.equal(cleanTransaction({ ...tx('spend', '2026-12-05', 1, { accountId: 'acc_car' }), card: 'Ktoś' }).card, undefined);
});

test('version 3 data with rotating accounts: refills become tagged spends, unused accounts vanish, used ones stay as plain accounts', () => {
  const v3 = (extra = []) => {
    const d = JSON.parse(JSON.stringify(createDefaultState()));
    d.version = 3;
    d.accounts.push({ id: 'acc_rot_adam', name: 'Rotacyjne Adam', location: 'own', color: '#fb7185', opening: 0, threshold: 0, archived: false, deleted: false, rotating: true, subs: [], defaultSub: null },
      { id: 'acc_rot_ada', name: 'Rotacyjne Ada', location: 'own', color: '#c084fc', opening: 0, threshold: 0, archived: false, deleted: false, rotating: true, subs: [], defaultSub: null });
    d.settings.migrations.rotatingRemoved = undefined;
    d.transactions.push(tx('spend', '2026-12-05', 20000, { accountId: 'acc_car', via: 'acc_rot_adam', grp: 'g1' }), tx('spend', '2026-12-05', 1000, { accountId: 'acc_car', via: 'acc_rot_ada', grp: 'g2' }), ...extra);
    return d;
  };
  const a = normalizeState(v3());
  assert.ok(!a.accounts.some((x) => x.id.startsWith('acc_rot')));
  assert.deepEqual(a.transactions.map((t) => t.card), ['Adam', 'Ada']);
  assert.ok(a.transactions.every((t) => t.via === undefined && t.grp === undefined));
  assert.equal(monthStats(a, '2026-12').accountSpend, 21000);
  assert.deepEqual(normalizeState(JSON.parse(JSON.stringify(a))), a); // idempotent
  const b = normalizeState(v3([tx('deposit', '2026-12-02', 5000, { accountId: 'acc_rot_adam' })]));
  assert.ok(b.accounts.some((x) => x.id === 'acc_rot_adam' && x.rotating === undefined)); // had entries: kept, nothing lost
  assert.ok(!b.accounts.some((x) => x.id === 'acc_rot_ada'));
});

test('"Na rotacyjnych" = pool − card spending this month, included in the total; "do rozdysponowania" is not changed', () => {
  const s = createDefaultState();
  assert.deepEqual(s.settings.rotatingPool, { Adam: 200000, Ada: 200000 });
  const p0 = position(s, { month: '2026-12', uptoDate: '2026-12-09' });
  assert.equal(p0.rotating, 400000);
  assert.equal(p0.total, 400000); // physical money on the rotating accounts counts as available
  s.transactions.push(tx('spend', '2026-12-05', 20000, { accountId: 'acc_car', card: 'Adam' }), tx('expense', '2026-12-06', 7000, { categoryId: 'cat_outside', note: 'x', card: 'Ada' }), tx('spend', '2026-12-20', 5000, { accountId: 'acc_car', card: 'Adam' }));
  const p = position(s, { month: '2026-12', uptoDate: '2026-12-09' });
  assert.deepEqual(p.rotatingBy, { Adam: 180000, Ada: 193000 }); // later entries do not count yet
  assert.equal(p.rotating, 373000);
  assert.deepEqual(normalizeState(JSON.parse(JSON.stringify(s))).settings.rotatingPool, { Adam: 200000, Ada: 200000 });
  assert.equal(normalizeState({ ...JSON.parse(JSON.stringify(s)), settings: { migrations: s.settings.migrations, rotatingPool: { Adam: -5, Ada: 'x' } } }).settings.rotatingPool.Adam, 200000);
});

test('rotating accounts as deposit targets: a deposit raises the balance and total; setting the balance changes the pool', async () => {
  const { rotatingBalance } = await import('../src/js/core/calc.js');
  const s = createDefaultState();
  s.transactions.push(tx('income', '2026-12-01', 1000000, { person: 'Adam' }));
  const dep = tx('deposit', '2026-12-03', 50000, { accountId: '@rot_adam' });
  assert.equal(validateTransaction(dep, s), null);
  assert.equal(validateTransaction(tx('spend', '2026-12-03', 100, { accountId: '@rot_adam' }), s), null); // spending from it is allowed too (see transfers.test)
  s.transactions.push(dep, tx('spend', '2026-12-05', 20000, { accountId: 'acc_car', card: 'Adam' }));
  const m = monthStats(s, '2026-12');
  assert.equal(m.toDistribute, 1000000 - 50000); // the deposit comes from income
  assert.equal(rotatingBalance(s, 'Adam', '2026-12-09'), 200000 + 50000 - 20000);
  assert.equal(rotatingBalance(s, 'Ada', '2026-12-09'), 200000);
  assert.equal(position(s, { month: '2026-12', uptoDate: '2026-12-09' }).rotating, 230000 + 200000);
  const before = rotatingBalance(s, 'Adam', '2026-12-08');
  s.transactions.push(tx('setbalance', '2026-12-09', 100000, { accountId: '@rot_adam' })); // "Ustaw salda": exactly 1000 zł that day
  assert.equal(validateTransaction(s.transactions.at(-1), s), null);
  assert.equal(rotatingBalance(s, 'Adam', '2026-12-09'), 100000);
  assert.equal(rotatingBalance(s, 'Adam', '2026-12-08'), before); // history is not rewritten
  s.transactions.push(tx('spend', '2026-12-09', 1000, { accountId: 'acc_car', card: 'Adam' }));
  assert.equal(rotatingBalance(s, 'Adam', '2026-12-09'), 99000);
  assert.equal(rotatingBalance(s, 'Adam', '2026-12-10'), 100000 + 20000); // new period: settled back to the level before the period's card payments
  assert.deepEqual(normalizeState(JSON.parse(JSON.stringify(s))).transactions.filter((t) => t.accountId === '@rot_adam').length, 2);
});

test('account history: every entry that touched the account, with its effect; rotating accounts also list card payments', async () => {
  const { accountHistory } = await import('../src/js/views/accountDetail.js');
  const s = createDefaultState();
  s.transactions.push(tx('deposit', '2026-12-02', 50000, { accountId: 'acc_car' }), tx('spend', '2026-12-03', 10000, { accountId: 'acc_car', card: 'Adam' }),
    tx('transfer', '2026-12-04', 7000, { accountId: 'acc_car', toAccountId: 'acc_health' }), tx('setbalance', '2026-12-05', 1000, { accountId: 'acc_health' }),
    tx('deposit', '2026-12-06', 20000, { accountId: '@rot_adam' }), tx('expense', '2026-12-07', 3000, { categoryId: 'cat_outside', note: 'x', card: 'Adam' }), tx('expense', '2026-12-07', 900, { categoryId: 'cat_media' }));
  assert.deepEqual(accountHistory(s, 'acc_car').map((r) => r.effect), [-7000, -10000, 50000]);
  assert.deepEqual(accountHistory(s, 'acc_health').map((r) => r.effect), [null, 7000]);
  assert.deepEqual(accountHistory(s, '@rot_adam').map((r) => r.effect), [-3000, 20000, -10000]);
  assert.equal(accountHistory(s, '@rot_ada').length, 0);
});

test('reports run from the 10th to the 9th; spending without a card is "unexplained" until assigned or marked "not from card"', () => {
  assert.equal(periodKey('2026-12-09'), '2026-11');
  assert.equal(periodKey('2026-12-10'), '2026-12');
  assert.equal(periodKey('2027-01-03'), '2026-12');
  assert.deepEqual(periodRange('2026-12'), { from: '2026-12-10', to: '2027-01-09' });
  const s = createDefaultState();
  s.transactions.push(
    tx('spend', '2026-12-10', 1000, { accountId: 'acc_car', card: 'Adam' }),
    tx('spend', '2026-12-09', 7777, { accountId: 'acc_car' }), // the previous period
    tx('spend', '2027-01-09', 2000, { accountId: 'acc_health' }),
    tx('spend', '2027-01-10', 5555, { accountId: 'acc_health' }), // the next period
    tx('spend', '2026-12-20', 3000, { accountId: 'acc_food' }), // physical account: not a card payment
    tx('expense', '2026-12-21', 4000, { categoryId: 'cat_outside', note: 'x' }),
    tx('expense', '2026-12-22', 9000, { categoryId: 'cat_media' }));
  let rep = periodReport(s, '2026-12');
  assert.deepEqual(rep.unexplained.map((r) => r.tx.amount), [2000, 4000]); // newest first
  assert.equal(rep.unexplainedTotal, 6000);
  assert.equal(rep.cards[0].total, 1000);
  const beforeSpending = monthStats(s, '2026-12').spending;
  const [first, second] = rep.unexplained.map((r) => r.tx.id);
  assert.equal(assignCard(s, first, 'none'), false); // „Poza budżetem” needs a description
  assert.equal(assignCard(s, first, 'none', '   '), false);
  assert.equal(s.transactions.find((t) => t.id === first).card, undefined);
  assert.ok(assignCard(s, first, 'Ada'));
  assert.ok(assignCard(s, second, 'none')); // already has a description (x)
  assert.ok(!assignCard(s, second, 'Ktoś') && !assignCard(s, 'nope', 'Ada'));
  rep = periodReport(s, '2026-12');
  assert.equal(rep.unexplained.length, 0);
  assert.equal(rep.cards[1].total, 2000);
  assert.equal(rep.notFromCard, 1);
  assert.equal(monthStats(s, '2026-12').spending, beforeSpending); // assigning only labels, spending is unchanged
  assert.ok(!isUnexplained(s, s.transactions.find((t) => t.id === second)));
  assert.equal(normalizeState(JSON.parse(JSON.stringify(s))).transactions.find((t) => t.id === second).card, 'none');
  assert.deepEqual(periodKeys(s, '2027-01-12'), ['2027-01', '2026-12', '2026-11']);
});

test('loan dot: an instalment with no entry this month is not owed, so paying all that exist makes the category done', () => {
  const s = createDefaultState();
  const loans = s.categories.find((c) => c.id === 'cat_loans');
  const [a, b] = loans.subs; // the other two loans have no entry in this month
  s.transactions.push(tx('expense', '2026-12-05', 100000, { categoryId: 'cat_loans', subId: a.id }), tx('expense', '2026-12-05', 50000, { categoryId: 'cat_loans', subId: b.id }));
  assert.deepEqual(paidSummary(s, '2026-12', 'cat_loans'), { total: 2, paid: 0, unpaid: 2 });
  setPaid(s, '2026-12', 'cat_loans', a.id, true);
  assert.deepEqual(paidSummary(s, '2026-12', 'cat_loans'), { total: 2, paid: 1, unpaid: 1 });
  setPaid(s, '2026-12', 'cat_loans', b.id, true);
  assert.deepEqual(paidSummary(s, '2026-12', 'cat_loans'), { total: 2, paid: 2, unpaid: 0 }); // green, though two other instalments have no entry
  assert.deepEqual(paidSummary(s, '2027-01', 'cat_loans'), { total: 0, paid: 0, unpaid: 0 }); // a month with nothing owed shows no dot
});
