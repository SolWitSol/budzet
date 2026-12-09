import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState, normalizeState, validateTransaction, entryProblem, cleanTransaction, SPECIAL_TARGETS, ROTATING_TARGETS } from '../src/js/core/model.js';
import { monthStats, yearStats, position, accountBalances, rotatingBalance, limitStatus, accountStatus } from '../src/js/core/calc.js';
import { parseAmount, centsToInput, formatMoney, formatShort, convertCents } from '../src/js/core/money.js';
import { keypadPress, keypadCents, displayAmount } from '../src/js/core/keypad.js';
import { buildBulkTransactions, pendingDelta, applyBalanceSettings } from '../src/js/core/bulk.js';
import { applyRecurring, makeRecurring } from '../src/js/core/recurring.js';
import { applyCellEdit, cellValue } from '../src/js/core/grid.js';
import { deleteAccount, restoreAccount, deletionPlan } from '../src/js/core/accounts.js';
import { mergeStates } from '../src/js/core/merge.js';
import { setPaid, dueItems, isPaid, removeSub, addSub, setDueAmount } from '../src/js/core/subs.js';
import { periodKey, periodRange, periodReport, canBeCardPayment, assignCard } from '../src/js/core/report.js';
import { addDays, addMonths, monthKey, lastDayOfMonth } from '../src/js/core/dates.js';
import { yearSummary } from '../src/js/core/summary.js';

// Audit of the money rules: identities that must hold for ANY sequence of entries, plus the edge cases.

const clone = (x) => JSON.parse(JSON.stringify(x));
let n = 0;
const tx = (type, date, amount, extra = {}) => ({ id: `a${(n += 1)}`, type, date, amount, note: '', ...extra });
const sum = (xs) => xs.reduce((s, v) => s + v, 0);

// small deterministic random generator
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
}

function randomState(seed, count = 120) {
  const r = rng(seed);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const s = createDefaultState();
  const accounts = s.accounts.map((a) => a.id);
  const cats = s.categories.map((c) => c.id);
  const days = [];
  for (let d = addDays('2026-10-25', 0), i = 0; i < 130; i += 1, d = addDays(d, 1)) days.push(d);
  const money = () => 1 + Math.floor(r() * r() * 150000);
  for (let i = 0; i < count; i += 1) {
    const date = pick(days);
    const kind = pick(['income', 'deposit', 'deposit', 'spend', 'spend', 'expense', 'transfer', 'depositSpecial', 'depositRot']);
    const card = pick(['', '', 'Adam', 'Ada', 'none']);
    const common = { date, amount: money(), note: 'x' };
    if (kind === 'income') s.transactions.push(tx('income', common.date, common.amount, { person: pick(['Adam', 'Ada']) }));
    else if (kind === 'deposit') s.transactions.push(tx('deposit', date, common.amount, { accountId: pick(accounts) }));
    else if (kind === 'depositSpecial') s.transactions.push(tx('deposit', date, common.amount, { accountId: pick(Object.keys(SPECIAL_TARGETS)) }));
    else if (kind === 'depositRot') s.transactions.push(tx('deposit', date, common.amount, { accountId: pick(Object.keys(ROTATING_TARGETS)) }));
    else if (kind === 'spend') { const accountId = pick(accounts); s.transactions.push(tx('spend', date, common.amount, { accountId, ...(card ? { card } : {}) })); } else if (kind === 'expense') { const categoryId = pick(cats); s.transactions.push(tx('expense', date, common.amount, { categoryId, note: 'x', ...(card && categoryId === 'cat_outside' ? { card } : {}) })); } else { let a = pick(accounts); let b = pick(accounts); if (a === b) b = accounts[(accounts.indexOf(a) + 1) % accounts.length]; s.transactions.push(tx('transfer', date, common.amount, { accountId: a, toAccountId: b })); }
  }
  return s;
}

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

test('every random entry list is valid, survives save/load unchanged and keeps every amount', () => {
  for (const seed of SEEDS) {
    const s = randomState(seed);
    for (const t of s.transactions) assert.equal(validateTransaction(t, s), null, `${seed}: ${JSON.stringify(t)}`);
    const loaded = normalizeState(clone(s));
    assert.equal(loaded.transactions.length, s.transactions.length);
    assert.deepEqual(loaded.transactions.map((t) => [t.id, t.type, t.date, t.amount, t.accountId, t.toAccountId, t.categoryId, t.card]), s.transactions.map((t) => [t.id, t.type, t.date, t.amount, t.accountId, t.toAccountId, t.categoryId, t.card]));
    assert.deepEqual(normalizeState(clone(loaded)), loaded, 'loading twice changes nothing');
  }
});

test('month identities hold for any entries: outflow, spending, "do rozdysponowania", category sums', () => {
  for (const seed of SEEDS) {
    const s = randomState(seed);
    for (const key of ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02']) {
      const m = monthStats(s, key);
      const inMonth = s.transactions.filter((t) => monthKey(t.date) === key);
      const of = (type) => sum(inMonth.filter((t) => t.type === type).map((t) => t.amount));
      assert.equal(m.income, of('income'));
      assert.equal(m.deposits, of('deposit'));
      assert.equal(m.fixed, of('expense'));
      assert.equal(m.accountSpend, of('spend'));
      assert.equal(m.outflow, m.deposits + m.fixed);
      assert.equal(m.spending, m.fixed + m.accountSpend);
      assert.equal(m.left, m.income - m.outflow);
      assert.equal(m.toDistribute, m.income - m.fixed - m.deposits);
      assert.equal(sum([...m.byCategory.values()]), m.fixed);
      assert.equal(sum([...m.spendByAccount.values()]), m.accountSpend, 'card tags never move money between buckets');
      assert.equal(sum([...m.bySub.values()]), m.fixed + m.accountSpend);
      assert.equal(sum([...m.depositsByAccount.values()]), m.deposits);
      assert.equal(m.incomeByPerson.Adam + m.incomeByPerson.Ada, m.income);
    }
  }
});

test('year totals are exactly the sum of the months', () => {
  for (const seed of SEEDS) {
    const s = randomState(seed);
    for (const year of [2026, 2027]) {
      const { months, totals } = yearStats(s, year);
      for (const f of ['income', 'deposits', 'fixed', 'accountSpend', 'outflow', 'spending', 'left', 'loans']) assert.equal(totals[f], sum(months.map((m) => m[f])), f);
      assert.equal(sum([...totals.byCategory.values()]), totals.fixed);
      assert.equal(sum([...totals.spendByAccount.values()]), totals.accountSpend);
      assert.equal(sum([...totals.bySub.values()]), totals.fixed + totals.accountSpend);
    }
    const all = sum([2026, 2027].map((y) => yearStats(s, y).totals.income));
    assert.equal(all, sum(s.transactions.filter((t) => t.type === 'income').map((t) => t.amount)));
  }
});

test('account balances: transfers are zero-sum, deposits and spends move exactly their amount, nothing leaks', () => {
  for (const seed of SEEDS) {
    const s = randomState(seed);
    s.accounts.forEach((a, i) => { a.opening = i * 1234; });
    const b = accountBalances(s, null);
    const real = new Set(s.accounts.map((a) => a.id));
    const expected = sum(s.accounts.map((a) => a.opening))
      + sum(s.transactions.filter((t) => t.type === 'deposit' && real.has(t.accountId)).map((t) => t.amount))
      - sum(s.transactions.filter((t) => t.type === 'spend').map((t) => t.amount));
    assert.equal(sum([...b.values()]), expected);
    // the date limit really limits
    const cut = '2026-12-01';
    const early = accountBalances(s, cut);
    const only = { ...s, transactions: s.transactions.filter((t) => t.date <= cut) };
    assert.deepEqual([...early], [...accountBalances(only, null)]);
  }
});

test('balance setting: absolute from the start of its day, later entries move it, earlier days untouched, same-day entries after it', () => {
  const s = createDefaultState();
  s.transactions.push(tx('deposit', '2026-12-01', 10000, { accountId: 'acc_car' }), tx('spend', '2026-12-10', 3000, { accountId: 'acc_car' }),
    tx('setbalance', '2026-12-10', 50000, { accountId: 'acc_car' }), tx('spend', '2026-12-11', 1000, { accountId: 'acc_car' }));
  assert.equal(accountBalances(s, '2026-12-09').get('acc_car'), 10000);
  assert.equal(accountBalances(s, '2026-12-10').get('acc_car'), 50000 - 3000); // the setting applies first on its day
  assert.equal(accountBalances(s, '2026-12-11').get('acc_car'), 50000 - 3000 - 1000);
  // a setting changes neither statistics nor "do rozdysponowania"
  const m = monthStats(s, '2026-12');
  assert.equal(m.entries, 3);
  assert.equal(m.deposits, 10000);
  // negative balance is allowed and exact
  s.transactions.push(tx('setbalance', '2026-12-12', -2550, { accountId: 'acc_car' }));
  assert.equal(accountBalances(s, '2026-12-12').get('acc_car'), -2550);
});

test('position: total is the exact sum of its parts, for any entries and any month', () => {
  for (const seed of SEEDS) {
    const s = randomState(seed);
    s.snapshots.push({ month: '2026-11', ing: 120000, oko: 900000, zr: 50000, usd: 10000, eur: 5000, usdRate: 4, eurRate: 4.5 }, { month: '2026-12', ing: 100000, oko: 800000, zr: 50000, usd: 0, eur: 0, usdRate: null, eurRate: null });
    for (const month of ['2026-11', '2026-12', '2027-01']) {
      const p = position(s, { month, useSnapshotRates: true });
      assert.equal(p.total, p.ing + p.oko + p.virtualOwn + p.cash + p.rotating);
      assert.equal(p.total, p.ing + p.savings + p.virtualOnOko + p.virtualOwn + p.cash + p.rotating);
      assert.equal(p.cash, p.zr + p.usdPLN + p.eurPLN);
      assert.equal(p.rotating, p.rotatingBy.Adam + p.rotatingBy.Ada);
    }
  }
});

// ---------- rotating cards ----------

test('rotating balance: card payments lower it only inside the 10th–9th period; deposits raise it; each card separately', () => {
  const s = createDefaultState();
  const bal = (card, date) => rotatingBalance(s, card, date);
  assert.equal(bal('Adam', '2026-12-09'), 200000);
  s.transactions.push(tx('spend', '2026-12-10', 10000, { accountId: 'acc_car', card: 'Adam' }), tx('spend', '2026-12-09', 4000, { accountId: 'acc_car', card: 'Ada' }),
    tx('spend', '2026-12-15', 999, { accountId: 'acc_car', card: 'none' }), tx('spend', '2026-12-15', 888, { accountId: 'acc_car' }));
  assert.equal(bal('Adam', '2026-12-09'), 200000); // not yet paid
  assert.equal(bal('Adam', '2026-12-10'), 190000);
  assert.equal(bal('Ada', '2026-12-09'), 196000);
  assert.equal(bal('Ada', '2026-12-10'), 200000); // a new period: settled again
  assert.equal(bal('Adam', '2027-01-09'), 190000); // last day of the period
  assert.equal(bal('Adam', '2027-01-10'), 200000);
  s.transactions.push(tx('deposit', '2026-12-20', 30000, { accountId: '@rot_ada' }), tx('deposit', '2026-12-20', 5000, { accountId: '@rot_adam' }));
  assert.equal(bal('Ada', '2026-12-31'), 230000);
  assert.equal(bal('Adam', '2026-12-31'), 195000);
  assert.equal(bal('Adam', '2026-12-19'), 190000); // a deposit counts from its day
  // "none" and untagged spends never touch a card
  assert.equal(sum(['Adam', 'Ada'].map((c) => 200000 - bal(c, '2026-12-19'))), 10000);
});

test('reporting periods: every day belongs to exactly one period, boundaries around month and year ends and leap years', () => {
  let d = '2024-01-01';
  const seen = new Set();
  for (let i = 0; i < 365 * 3 + 5; i += 1, d = addDays(d, 1)) {
    const k = periodKey(d);
    const { from, to } = periodRange(k);
    assert.ok(from <= d && d <= to, `${d} in ${k} (${from}–${to})`);
    assert.equal(addDays(to, 1), periodRange(addMonths(k, 1)).from, 'periods follow each other without a gap');
    seen.add(k);
  }
  assert.equal(periodKey('2026-12-31'), '2026-12');
  assert.equal(periodKey('2027-01-01'), '2026-12');
  assert.equal(periodKey('2027-01-09'), '2026-12');
  assert.equal(periodKey('2027-01-10'), '2027-01');
  assert.deepEqual(periodRange('2027-12'), { from: '2027-12-10', to: '2028-01-09' });
});

test('period report: every card payment lands in exactly one of Adam / Ada / unexplained / not from card', () => {
  for (const seed of SEEDS) {
    const s = randomState(seed);
    const keys = new Set(s.transactions.map((t) => periodKey(t.date)));
    let totalSeen = 0;
    for (const key of keys) {
      const rep = periodReport(s, key);
      const { from, to } = periodRange(key);
      const eligible = s.transactions.filter((t) => t.date >= from && t.date <= to && canBeCardPayment(s, t));
      const cardTotal = sum(rep.cards.map((c) => c.total));
      const none = sum(eligible.filter((t) => t.card === 'none').map((t) => t.amount));
      assert.equal(cardTotal + rep.unexplainedTotal + none, sum(eligible.map((t) => t.amount)));
      for (const c of rep.cards) assert.equal(c.total, sum(c.rows.map((r) => r.value)));
      totalSeen += eligible.length;
    }
    assert.equal(totalSeen, s.transactions.filter((t) => canBeCardPayment(s, t)).length, 'no payment is outside every period');
  }
});

test('card tags and "none" change no money anywhere', () => {
  const s = createDefaultState();
  s.transactions.push(tx('income', '2026-12-01', 500000, { person: 'Adam' }), tx('deposit', '2026-12-02', 100000, { accountId: 'acc_car' }),
    tx('spend', '2026-12-12', 20000, { accountId: 'acc_car' }), tx('expense', '2026-12-13', 3000, { categoryId: 'cat_outside', note: 'x' }));
  const snapshot = () => JSON.stringify([monthStats(s, '2026-12'), [...accountBalances(s, '2026-12-31')], position(s, { month: '2026-12' }).total - position(s, { month: '2026-12' }).rotating]);
  const before = snapshot();
  for (const t of s.transactions.filter((x) => canBeCardPayment(s, x))) assert.ok(assignCard(s, t.id, 'Ada'));
  assert.equal(snapshot(), before);
  for (const t of s.transactions.filter((x) => canBeCardPayment(s, x))) assert.ok(assignCard(s, t.id, 'none'));
  assert.equal(snapshot(), before);
});

// ---------- amounts ----------

test('amount parsing: every number of grosze survives write → read, and bad input is refused', () => {
  const r = rng(99);
  for (let i = 0; i < 3000; i += 1) {
    const c = Math.floor(r() * r() * 1e9) * (r() < 0.2 ? -1 : 1);
    assert.equal(parseAmount(centsToInput(c), { allowNegative: true }).value, c === 0 ? 0 : c, `centsToInput(${c})`);
    if (c >= 0) assert.equal(parseAmount(formatMoney(c)).value, c, `formatMoney(${c})`);
  }
  const ok = (text, value) => assert.equal(parseAmount(text).value, value, text);
  ok('12,34', 1234); ok('12.34', 1234); ok('1 234,5', 123450); ok('0,05', 5); ok('  7 ', 700); ok('0', 0); ok('5 zł', 500); ok('1 000', 100000); ok('.5', undefined);
});

test('amount parsing refuses nonsense instead of guessing', () => {
  for (const bad of ['abc', '1,2,3', '1.234,56', '12,345', '--5', '5-', '1e3', '+5', ',', '.', '€5', '5,5,', 'NaN', 'Infinity', '12 34 5,678']) {
    assert.equal(parseAmount(bad).ok, false, bad);
  }
  assert.equal(parseAmount('-5').ok, false);
  assert.equal(parseAmount('-5', { allowNegative: true }).value, -500);
  assert.ok(Object.is(parseAmount('-0', { allowNegative: true }).value, 0), 'no negative zero');
  assert.equal(parseAmount('99999999999999').ok, false); // too big
  assert.equal(parseAmount('').value, null);
});

test('formatting: zero, tiny and negative amounts read correctly', () => {
  assert.equal(formatMoney(0), '0,00 zł');
  assert.equal(formatMoney(1), '0,01 zł');
  assert.equal(formatMoney(-1), '-0,01 zł'.replace('-', formatMoney(-1)[0]));
  assert.match(formatMoney(123456), /^1 234,56 zł$/);
  assert.match(formatMoney(100000000), /^1 000 000,00 zł$/);
  assert.equal(formatShort(-40), '0 zł'); // not "−0 zł"
  assert.equal(formatShort(-50), '−1 zł');
  assert.equal(formatShort(49), '0 zł');
  assert.equal(formatShort(123456), '1 235 zł');
});

test('currency conversion: rounds half away from zero, exact for round rates', () => {
  assert.equal(convertCents(10000, 4), 40000);
  assert.equal(convertCents(1, 0.5), 1); // 0.5 grosz rounds up
  assert.equal(convertCents(-1, 0.5), -1);
  assert.equal(convertCents(333, 3.9512), 1316);
  assert.equal(convertCents(0, 4.2), 0);
});

test('keypad: any key sequence gives a valid amount equal to what the display shows', () => {
  const r = rng(7);
  const keys = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', ',', 'back', '.'];
  for (let i = 0; i < 4000; i += 1) {
    let text = '';
    for (let j = 0; j < 1 + Math.floor(r() * 16); j += 1) text = keypadPress(text, keys[Math.floor(r() * keys.length)]);
    const cents = keypadCents(text);
    assert.ok(Number.isSafeInteger(cents) && cents >= 0, text);
    assert.ok(!/^0\d/.test(text), `no leading zero: ${text}`);
    assert.ok((text.split(',')[0] || '').length <= 9);
    assert.ok((text.split(',')[1] || '').length <= 2);
    const shown = displayAmount(text).replace(/[ ]/g, '').replace(' zł', '').replace('zł', '');
    assert.equal(parseAmount(shown.replace(/,$/, '')).value ?? 0, cents, `display of ${text}`);
  }
  let t = '';
  for (const k of ['1', '2', ',', '5']) t = keypadPress(t, k);
  assert.equal(keypadCents(t), 1250);
  assert.equal(keypadCents(keypadPress(keypadPress('', ','), '5')), 50);
  assert.equal(keypadCents('0,'), 0);
});

// ---------- bulk, grid, recurring ----------

test('bulk entry: empty and zero fields are skipped, any error saves nothing, totals match the typed amounts', () => {
  const s = createDefaultState();
  const rows = [
    { key: 'a', kind: 'income', target: 'Adam', text: '1000' }, { key: 'b', kind: 'income', target: 'Ada', text: '' },
    { key: 'c', kind: 'deposit', target: 'acc_car', text: '100,50' }, { key: 'd', kind: 'deposit', target: '@ing', text: '0' },
    { key: 'e', kind: 'deposit', target: '@rot_ada', text: '20' }, { key: 'f', kind: 'expense', target: 'cat_media', subId: 'sub_rent', text: '300' },
    { key: 'g', kind: 'spend', target: 'acc_car', subId: 'sub_car_fuel', text: '45,99' },
  ];
  const res = buildBulkTransactions(s, { date: '2026-12-09', rows });
  assert.deepEqual(res.errors, {});
  assert.equal(res.txs.length, 5);
  assert.equal(sum(res.txs.filter((t) => t.type === 'income').map((t) => t.amount)), 100000);
  assert.equal(pendingDelta(rows), 100000 - 10050 - 2000 - 30000);
  s.transactions.push(...res.txs);
  const m = monthStats(s, '2026-12');
  assert.equal(m.toDistribute, pendingDelta(rows)); // what the form announced is what happens
  // one bad field blocks everything, including the good ones
  const bad = buildBulkTransactions(s, { date: '2026-12-09', rows: [...rows, { key: 'h', kind: 'deposit', target: 'acc_car', text: '12,345' }] });
  assert.equal(bad.txs.length, 0);
  assert.ok(bad.errors.h);
  assert.ok(buildBulkTransactions(s, { date: 'nope', rows }).errors.date);
  assert.ok(buildBulkTransactions(s, { date: '2026-12-09', rows: [{ key: 'z', kind: 'deposit', target: 'acc_nope', text: '1' }] }).errors.z);
  assert.ok(buildBulkTransactions(s, { date: '2026-12-09', rows: [{ key: 'z', kind: 'expense', target: 'cat_media', subId: 'sub_zzz', text: '1' }] }).errors.z);
});

test('balance settings in bulk: validated all at once, replace the same-day setting, accept rotating accounts', () => {
  const s = createDefaultState();
  s.transactions.push(tx('setbalance', '2026-12-09', 1000, { accountId: 'acc_car' }));
  const r1 = applyBalanceSettings(s, { date: '2026-12-09', rows: [{ accountId: 'acc_car', text: '55,5' }, { accountId: 'acc_health', text: '' }, { accountId: '@rot_adam', text: '1500' }] });
  assert.deepEqual(r1.errors, {});
  assert.equal(r1.count, 2);
  assert.equal(s.transactions.filter((t) => t.type === 'setbalance' && t.accountId === 'acc_car').length, 1, 'replaced, not duplicated');
  assert.equal(accountBalances(s, '2026-12-09').get('acc_car'), 5550);
  assert.equal(rotatingBalance(s, 'Adam', '2026-12-09'), 150000);
  const before = clone(s.transactions);
  const r2 = applyBalanceSettings(s, { date: '2026-12-09', rows: [{ accountId: 'acc_car', text: '1' }, { accountId: 'acc_health', text: 'x' }] });
  assert.ok(r2.errors.acc_health);
  assert.deepEqual(s.transactions, before, 'one typo changes nothing');
  assert.ok(applyBalanceSettings(s, { date: '2026-12-09', rows: [{ accountId: 'nope', text: '1' }] }).errors.nope);
});

test('sheet cells: set, change, clear; several entries are never overwritten; amounts stay exact', () => {
  const s = createDefaultState();
  assert.equal(applyCellEdit(s, { month: '2026-12', kind: 'income', target: 'Adam', cents: 123456, today: '2026-12-09' }), null);
  assert.equal(cellValue(s, '2026-12', 'income', 'Adam'), 123456);
  assert.equal(applyCellEdit(s, { month: '2026-12', kind: 'income', target: 'Adam', cents: 100000, today: '2026-12-09' }), null);
  assert.equal(s.transactions.length, 1);
  assert.equal(cellValue(s, '2026-12', 'income', 'Adam'), 100000);
  s.transactions.push(tx('income', '2026-12-20', 5000, { person: 'Adam' }));
  assert.match(applyCellEdit(s, { month: '2026-12', kind: 'income', target: 'Adam', cents: 1, today: '2026-12-09' }), /kilku wpisów/);
  assert.equal(cellValue(s, '2026-12', 'income', 'Adam'), 105000);
  assert.match(applyCellEdit(s, { month: '2027-01', kind: 'deposit', target: 'acc_car', cents: -5, today: '2026-12-09' }), /ujemna/);
  assert.equal(applyCellEdit(s, { month: '2027-01', kind: 'deposit', target: 'acc_car', cents: 700, today: '2026-12-09' }), null);
  assert.equal(s.transactions.at(-1).date, '2027-01-01'); // other months: the 1st
  assert.equal(applyCellEdit(s, { month: '2027-01', kind: 'deposit', target: 'acc_car', cents: 0, today: '2026-12-09' }), null);
  assert.equal(cellValue(s, '2027-01', 'deposit', 'acc_car'), 0);
  // editing a cell keeps the entry's sub-category and card
  s.transactions.push(tx('spend', '2027-02-03', 900, { accountId: 'acc_car', subId: 'sub_car_fuel', card: 'Adam' }));
  assert.equal(applyCellEdit(s, { month: '2027-02', kind: 'spend', target: 'acc_car', cents: 1000, today: '2026-12-09' }), null);
  const edited = s.transactions.at(-1);
  assert.deepEqual([edited.amount, edited.subId, edited.card, edited.date], [1000, 'sub_car_fuel', 'Adam', '2027-02-03']);
});

test('recurring entries: the right day, clamped to 28, once per month, never twice, never in the future, keeps tags', () => {
  const s = createDefaultState();
  const first = tx('expense', '2026-10-31', 120000, { categoryId: 'cat_media', subId: 'sub_rent' });
  s.transactions.push(first);
  s.recurring.push(makeRecurring(first, 'rec1'));
  assert.equal(s.recurring[0].day, 28);
  const card = tx('spend', '2026-10-05', 5000, { accountId: 'acc_car', card: 'Ada' });
  s.transactions.push(card);
  s.recurring.push(makeRecurring(card, 'rec2'));
  assert.equal(applyRecurring(s, '2026-11-27', 1), 1, 'only rec2 is due on the 5th, rec1 waits for the 28th');
  assert.equal(applyRecurring(s, '2026-11-28', 1), 1);
  assert.equal(applyRecurring(s, '2026-11-28', 1), 0, 'running again adds nothing');
  assert.equal(applyRecurring(s, '2027-02-28', 1), 6, 'Dec, Jan and Feb for both items');
  const dates = s.transactions.filter((t) => t.id.startsWith('rec1@')).map((t) => t.date).sort();
  assert.deepEqual(dates, ['2026-11-28', '2026-12-28', '2027-01-28', '2027-02-28']);
  const rec2 = s.transactions.filter((t) => t.id.startsWith('rec2@'));
  assert.ok(rec2.every((t) => t.card === 'Ada' && t.amount === 5000 && t.accountId === 'acc_car'));
  assert.equal(new Set(s.transactions.map((t) => t.id)).size, s.transactions.length, 'ids are unique');
  // a deleted entry is not brought back
  s.transactions = s.transactions.filter((t) => t.id !== 'rec1@2026-12');
  assert.equal(applyRecurring(s, '2027-02-28', 1), 0);
});

// ---------- accounts, subs, paid ----------

test('deleting an account moves exactly its balance, keeps history, restore brings it back; sums stay consistent', () => {
  const s = createDefaultState();
  s.accounts.find((a) => a.id === 'acc_car').opening = 5000;
  s.transactions.push(tx('deposit', '2026-12-01', 20000, { accountId: 'acc_car' }), tx('spend', '2026-12-02', 7500, { accountId: 'acc_car' }));
  const total = () => sum([...accountBalances(s, '2026-12-31')].filter(([id]) => !s.accounts.find((a) => a.id === id)?.deleted).map(([, v]) => v));
  const before = total();
  const plan = deletionPlan(s, 'acc_car', '2026-12-09');
  assert.equal(plan.balance, 17500);
  assert.equal(plan.mode, 'hide');
  const res = deleteAccount(s, 'acc_car', { moveTo: 'acc_health', today: '2026-12-09' });
  assert.equal(res.moved, 17500);
  assert.equal(total(), before, 'moving the balance keeps the sum of the other accounts exact');
  assert.equal(accountBalances(s, '2026-12-31').get('acc_health'), 17500);
  assert.equal(s.transactions.filter((t) => t.accountId === 'acc_car').length, 3, 'history stays');
  assert.equal(monthStats(s, '2026-12').accountSpend, 7500, 'past spending still counted');
  assert.equal(restoreAccount(s, 'acc_car'), null);
  // a negative balance is moved the other way
  const t = createDefaultState();
  t.transactions.push(tx('spend', '2026-12-02', 3000, { accountId: 'acc_car' }));
  deleteAccount(t, 'acc_car', { moveTo: 'acc_health', today: '2026-12-09' });
  assert.equal(accountBalances(t, '2026-12-31').get('acc_health'), -3000);
  // unused account: removed completely
  const u = createDefaultState();
  assert.equal(deleteAccount(u, 'acc_dates', { today: '2026-12-09' }).mode, 'remove');
  assert.ok(!u.accounts.some((a) => a.id === 'acc_dates'));
});

test('removing a sub-category keeps every amount, just without the sub; paid marks and stats stay consistent', () => {
  const s = createDefaultState();
  s.transactions.push(tx('expense', '2026-12-05', 100000, { categoryId: 'cat_media', subId: 'sub_rent' }), tx('expense', '2026-12-06', 5000, { categoryId: 'cat_media' }));
  setPaid(s, '2026-12', 'cat_media', 'sub_rent', true);
  const before = monthStats(s, '2026-12');
  removeSub(s, 'category', 'cat_media', 'sub_rent');
  const after = monthStats(s, '2026-12');
  assert.equal(after.fixed, before.fixed);
  assert.equal(after.byCategory.get('cat_media'), 105000);
  assert.equal(after.bySub.get('cat_media/'), 105000);
  assert.ok(!isPaid(s, '2026-12', 'cat_media', 'sub_rent'));
  assert.deepEqual(normalizeState(clone(s)).transactions.map((t) => t.subId), [undefined, undefined]);
  const added = addSub(s, 'category', 'cat_media', 'Czynsz');
  assert.ok(added.sub);
  assert.ok(addSub(s, 'category', 'cat_media', ' czynsz ').error, 'duplicate names refused');
});

test('paid marks are per month and per item; "do zapłaty" lists only unpaid items with an amount', () => {
  const s = createDefaultState();
  s.transactions.push(tx('expense', '2026-12-05', 100000, { categoryId: 'cat_media', subId: 'sub_rent' }), tx('expense', '2026-12-06', 0 + 1, { categoryId: 'cat_media', subId: 'sub_power' }));
  assert.equal(dueItems(s, '2026-12').length, 2);
  setPaid(s, '2026-12', 'cat_media', 'sub_rent', true);
  assert.deepEqual(dueItems(s, '2026-12').map((x) => x.subId), ['sub_power']);
  assert.equal(dueItems(s, '2027-01').length, 0, 'no amount in January yet');
  s.transactions.push(tx('expense', '2027-01-05', 100000, { categoryId: 'cat_media', subId: 'sub_rent' }));
  assert.deepEqual(dueItems(s, '2027-01').map((x) => x.subId), ['sub_rent'], 'December being paid says nothing about January');
  assert.equal(monthStats(s, '2026-12').fixed, 100001, 'paying is only a mark: amounts are unchanged');
});

// ---------- limits, status ----------

test('limits and balance status at the boundaries', () => {
  assert.equal(limitStatus(0, 0).level, 'none');
  assert.equal(limitStatus(79999, 100000).level, 'ok');
  assert.equal(limitStatus(80000, 100000).level, 'warn');
  assert.equal(limitStatus(100000, 100000).level, 'warn');
  assert.equal(limitStatus(100001, 100000).level, 'over');
  assert.equal(limitStatus(100001, 100000).left, -1);
  assert.equal(accountStatus(-1, 0), 'negative');
  assert.equal(accountStatus(0, 0), 'ok');
  assert.equal(accountStatus(5000, 5000), 'low');
  assert.equal(accountStatus(5001, 5000), 'ok');
});

// ---------- entry rules ----------

test('entry rules: amount must be positive, outside needs a note, unknown targets and sub-categories are refused', () => {
  const s = createDefaultState();
  const bad = (t, re) => assert.match(entryProblem(t, s) || '', re);
  bad(tx('spend', '2026-12-09', 0, { accountId: 'acc_car' }), /większa od zera/);
  bad(tx('spend', '2026-12-09', -5, { accountId: 'acc_car' }), /większa od zera/);
  bad(tx('spend', '2026-12-09', 1.5, { accountId: 'acc_car' }), /większa od zera/);
  bad(tx('spend', '2026-12-31', 5, { accountId: 'acc_nope' }), /konto/i);
  bad(tx('spend', '2026-02-30', 5, { accountId: 'acc_car' }), /dat/i);
  bad(tx('spend', '2026-12-09', 5, { accountId: '@rot_adam' }), /konto/i);
  bad(tx('expense', '2026-12-09', 5, { categoryId: 'cat_outside' }), /opis/i);
  bad(tx('expense', '2026-12-09', 5, { categoryId: 'cat_outside', note: '   ' }), /opis/i);
  bad(tx('expense', '2026-12-09', 5, { categoryId: 'cat_media', subId: 'sub_car_fuel' }), /podkategori/i);
  bad(tx('transfer', '2026-12-09', 5, { accountId: 'acc_car', toAccountId: 'acc_car' }), /różne/i);
  bad(tx('income', '2026-12-09', 5, { person: 'Ktoś' }), /przychód/i);
  assert.equal(entryProblem(tx('expense', '2026-12-09', 5, { categoryId: 'cat_outside', note: 'x' }), s), null);
  assert.equal(entryProblem(tx('deposit', '2024-02-29', 5, { accountId: '@zr' }), s), null); // leap day
  assert.ok(entryProblem(tx('deposit', '2026-02-29', 5, { accountId: '@zr' }), s), 'not a leap year');
  assert.equal(cleanTransaction({ ...tx('income', '2026-12-09', 5, { person: 'Ada' }), card: 'Adam', subId: 'x' }).card, undefined, 'tags only exist where they mean something');
});

// ---------- merge / sync ----------

test('merging two phones: both additions stay, a deleted entry stays deleted, an edited one wins over a deletion, nothing is duplicated', () => {
  const base = createDefaultState();
  base.transactions.push(tx('spend', '2026-12-01', 1000, { accountId: 'acc_car' }), tx('spend', '2026-12-02', 2000, { accountId: 'acc_car' }), tx('spend', '2026-12-03', 3000, { accountId: 'acc_car' }));
  const [a, b, c] = base.transactions.map((t) => t.id);
  const local = clone(base);
  const remote = clone(base);
  local.transactions.push(tx('income', '2026-12-04', 111, { person: 'Adam' }));
  remote.transactions.push(tx('income', '2026-12-04', 222, { person: 'Ada' }));
  local.transactions = local.transactions.filter((t) => t.id !== a); // deleted here
  remote.transactions.find((t) => t.id === b).amount = 2500; // edited there
  remote.transactions.find((t) => t.id === c).card = 'Adam'; // tagged there
  const merged = mergeStates(base, local, remote);
  const ids = merged.transactions.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(!ids.includes(a));
  assert.equal(merged.transactions.find((t) => t.id === b).amount, 2500);
  assert.equal(merged.transactions.find((t) => t.id === c).card, 'Adam');
  assert.equal(sum(merged.transactions.filter((t) => t.type === 'income').map((t) => t.amount)), 333);
  // both changed the same entry: the local edit wins, the sum is one of the two, never both
  const l2 = clone(base); const r2 = clone(base);
  l2.transactions[0].amount = 1; r2.transactions[0].amount = 2;
  assert.equal(mergeStates(base, l2, r2).transactions.find((t) => t.id === a).amount, 1);
  // merging with itself changes nothing
  assert.deepEqual(mergeStates(base, base, base).transactions, base.transactions);
  // the merged data still loads
  assert.doesNotThrow(() => normalizeState(clone(merged)));
});

test('a deleted account that still has entries on the other phone is put back instead of leaving broken entries', () => {
  const base = createDefaultState();
  const local = clone(base);
  const remote = clone(base);
  local.accounts = local.accounts.filter((a) => a.id !== 'acc_dates');
  remote.transactions.push(tx('spend', '2026-12-05', 500, { accountId: 'acc_dates' }));
  const merged = mergeStates(base, local, remote);
  assert.ok(merged.accounts.some((a) => a.id === 'acc_dates'));
  assert.doesNotThrow(() => normalizeState(clone(merged)));
});

// ---------- summary ----------

test('year summary never crashes and its totals equal the sum of the months, for empty and random years', () => {
  const empty = yearSummary(createDefaultState(), 2026, '2026-12-09');
  assert.equal(empty.kpis, null);
  for (const seed of SEEDS) {
    const s = randomState(seed);
    const sum26 = yearSummary(s, 2026, '2026-12-09');
    assert.equal(sum26.totals.income, sum(sum26.months.map((m) => m.income)));
    for (const i of sum26.insights) assert.ok(i.text && !/NaN|undefined|Infinity/.test(i.text), i.text);
  }
});

test('month boundaries: last/first day entries land in the right month, in every month of a leap and a normal year', () => {
  for (const year of [2027, 2028]) {
    for (let m = 1; m <= 12; m += 1) {
      const key = `${year}-${String(m).padStart(2, '0')}`;
      const s = createDefaultState();
      s.transactions.push(tx('income', `${key}-01`, 100, { person: 'Adam' }), tx('income', lastDayOfMonth(key), 10, { person: 'Adam' }));
      assert.equal(monthStats(s, key).income, 110, key);
      assert.equal(monthStats(s, addMonths(key, 1)).income, 0);
      assert.equal(monthStats(s, addMonths(key, -1)).income, 0);
    }
  }
  assert.equal(lastDayOfMonth('2028-02'), '2028-02-29');
  assert.equal(lastDayOfMonth('2027-02'), '2027-02-28');
});

test('a category that is used by entries, standing entries or is "Poza budżetem" cannot be deleted', async () => {
  const { canDeleteCategory } = await import('../src/js/core/model.js');
  const s = createDefaultState();
  assert.equal(canDeleteCategory(s, 'cat_outside'), false);
  assert.equal(canDeleteCategory(s, 'cat_loans') || canDeleteCategory(s, 'cat_media'), true);
  s.transactions.push(tx('expense', '2026-12-01', 5, { categoryId: 'cat_media' }));
  assert.equal(canDeleteCategory(s, 'cat_media'), false);
  s.transactions = [];
  s.recurring.push({ ...makeRecurring(tx('expense', '2026-12-01', 5, { categoryId: 'cat_media' }), 'rx') });
  assert.equal(canDeleteCategory(s, 'cat_media'), false);
});

test('v3 file with rotating accounts: balances of a used one are kept, nothing is lost or double counted', () => {
  const v3 = JSON.parse(JSON.stringify(createDefaultState()));
  v3.version = 3;
  v3.settings.migrations.rotatingRemoved = undefined;
  v3.accounts.push({ id: 'acc_rot_adam', name: 'Rotacyjne Adam', location: 'own', color: '#fb7185', opening: 0, threshold: 0, archived: false, deleted: false, rotating: true, subs: [], defaultSub: null });
  v3.transactions.push(tx('deposit', '2026-12-02', 200000, { accountId: 'acc_rot_adam' }), tx('spend', '2026-12-03', 5000, { accountId: 'acc_car', via: 'acc_rot_adam', grp: 'g' }));
  const s = normalizeState(v3);
  const before = JSON.stringify(accountBalances(s, '2026-12-31').get('acc_rot_adam'));
  assert.equal(before, '200000', 'the money deposited there is still there');
  assert.equal(s.transactions.find((t) => t.accountId === 'acc_car').card, 'Adam');
  assert.equal(monthStats(s, '2026-12').accountSpend, 5000);
  assert.equal(monthStats(s, '2026-12').deposits, 200000);
});

test('changing an amount from "Do zapłaty": one entry is edited, sums follow, paid marks stay, bad input and several entries are refused', () => {
  const s = createDefaultState();
  s.transactions.push(tx('expense', '2026-12-05', 100000, { categoryId: 'cat_media', subId: 'sub_rent' }), tx('expense', '2026-12-06', 3000, { categoryId: 'cat_media', subId: 'sub_power' }), tx('expense', '2026-12-07', 2000, { categoryId: 'cat_media', subId: 'sub_power' }));
  setPaid(s, '2026-12', 'cat_media', 'sub_rent', true);
  const before = monthStats(s, '2026-12');
  assert.equal(setDueAmount(s, '2026-12', 'cat_media', 'sub_rent', 110050), null);
  const after = monthStats(s, '2026-12');
  assert.equal(after.fixed, before.fixed + 10050);
  assert.equal(after.toDistribute, before.toDistribute - 10050);
  assert.ok(isPaid(s, '2026-12', 'cat_media', 'sub_rent'), 'paid status is independent');
  assert.match(setDueAmount(s, '2026-12', 'cat_media', 'sub_power', 100), /kilka wpisów/);
  assert.match(setDueAmount(s, '2026-12', 'cat_media', 'sub_rent', 0), /większą od zera/);
  assert.match(setDueAmount(s, '2026-12', 'cat_media', 'sub_rent', -5), /większą od zera/);
  assert.match(setDueAmount(s, '2026-12', 'cat_media', 'sub_rent', 1.5), /większą od zera/);
  assert.match(setDueAmount(s, '2027-01', 'cat_media', 'sub_rent', 100), /Nie znaleziono/);
  assert.equal(dueItems(s, '2026-12').find((x) => x.subId === 'sub_power').amount, 5000);
  assert.equal(normalizeState(clone(s)).transactions[0].amount, 110050);
});
