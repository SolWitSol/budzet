import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState, normalizeState, validateTransaction, cleanTransaction, canDeleteAccount, canDeleteCategory, validateAccountInput, validateCategoryInput, nextAccountColor } from '../src/js/core/model.js';
import { accountBalances, accountStatus, monthStats, resolveSnapshot, position, yearStats, availableYears } from '../src/js/core/calc.js';
import { effectiveRate, parseNbpResponse, fetchNbpRate } from '../src/js/core/fx.js';

let seq = 0;
const tx = (type, date, amount, extra = {}) => ({ id: `t${++seq}`, type, date, amount, note: '', ...extra });

function stateWith(transactions = [], snapshots = []) {
  const s = createDefaultState();
  s.transactions = transactions;
  s.snapshots = snapshots;
  return s;
}

test('empty state: everything is zero, nothing crashes', () => {
  const s = createDefaultState();
  const p = position(s, { month: '2026-12', uptoDate: '2026-12-08' });
  assert.equal(p.total - p.rotating, 0);
  assert.equal(p.savings, 0);
  assert.equal(p.virtualTotal, 0);
  assert.equal(p.hasSnapshot, false);
  assert.deepEqual(p.missingRates, []);
  const m = monthStats(s, '2026-12');
  assert.equal(m.income, 0);
  assert.equal(m.outflow, 0);
  assert.equal(m.left, 0);
  assert.equal(yearStats(s, 2026).totals.outflow, 0);
});

test('default accounts and categories follow agreed setup', () => {
  const s = createDefaultState();
  const names = s.accounts.map((a) => a.name);
  assert.deepEqual(names, ['Jedzenie', 'Zdrowie', 'Randki', 'Auto', 'JDG', 'Subskrypcje', 'Wolne środki Adam', 'Wolne środki Ada']);
  assert.ok(!names.includes('AGD') && !names.includes('Rotacyjne'));
  const own = s.accounts.filter((a) => a.location === 'own').map((a) => a.name);
  assert.deepEqual(own, ['Jedzenie', 'Subskrypcje', 'Wolne środki Adam', 'Wolne środki Ada']); // separate physical accounts
  assert.deepEqual(s.accounts.filter((a) => a.location === 'oko').map((a) => a.name), ['Zdrowie', 'Randki', 'Auto', 'JDG']);
  assert.deepEqual(s.categories.filter((c) => c.loan).map((c) => c.name), ['Kredyty']);
  assert.deepEqual(s.categories.find((c) => c.id === 'cat_loans').subs.map((x) => x.name), ['Rata Adam', 'Rata Ada', 'Rata Medlinker', 'Rata Dacia']);
  assert.deepEqual(s.categories.find((c) => c.id === 'cat_media').subs.map((x) => x.name), ['Czynsz', 'Prąd', 'Play']);
  const car = s.accounts.find((a) => a.id === 'acc_car');
  assert.deepEqual(car.subs.map((x) => x.name), ['Paliwo', 'Naprawy', 'Części', 'Ubezpieczenie']);
  assert.equal(car.subs.find((x) => x.id === car.defaultSub).name, 'Paliwo');
  assert.deepEqual(s.accounts.find((a) => a.id === 'acc_jdg').subs.map((x) => x.name), ['ZUS', 'Księgowość']);
  assert.equal(s.categories.find((c) => c.id === 'cat_outside').special, 'outside');
  assert.equal(s.transactions.length, 0);
  assert.equal(s.snapshots.length, 0);
});

test('account balance: opening + deposits - spends +/- transfers', () => {
  const s = stateWith([
    tx('deposit', '2026-01-10', 50000, { accountId: 'acc_car' }),
    tx('deposit', '2026-02-10', 30000, { accountId: 'acc_car' }), // irregular amount
    tx('spend', '2026-02-15', 23500, { accountId: 'acc_car' }),
    tx('transfer', '2026-03-01', 10000, { accountId: 'acc_car', toAccountId: 'acc_dates' }),
    tx('deposit', '2026-03-05', 20000, { accountId: 'acc_dates' }),
  ]);
  s.accounts.find((a) => a.id === 'acc_car').opening = 100000;
  const b = accountBalances(s);
  assert.equal(b.get('acc_car'), 100000 + 50000 + 30000 - 23500 - 10000);
  assert.equal(b.get('acc_dates'), 30000);
  assert.equal(b.get('acc_health'), 0);
  // as of a date
  assert.equal(accountBalances(s, '2026-01-31').get('acc_car'), 150000);
  assert.equal(accountBalances(s, '2026-02-15').get('acc_car'), 156500); // inclusive date
  assert.equal(accountBalances(s, '2025-12-31').get('acc_car'), 100000);
});

test('account can go negative and status reflects thresholds', () => {
  const s = stateWith([tx('spend', '2026-01-02', 5000, { accountId: 'acc_health' })]);
  assert.equal(accountBalances(s).get('acc_health'), -5000);
  assert.equal(accountStatus(-1, 20000), 'negative');
  assert.equal(accountStatus(0, 20000), 'low');
  assert.equal(accountStatus(20000, 20000), 'low');
  assert.equal(accountStatus(20001, 20000), 'ok');
  assert.equal(accountStatus(0, 0), 'ok'); // threshold 0 = no low-balance warning
  assert.equal(accountStatus(-1, 0), 'negative');
  assert.equal(accountStatus(1, 0), 'ok');
});

test('month stats: income, outflow, left (deposits + fixed, account spend excluded by default)', () => {
  const s = stateWith([
    tx('income', '2026-01-05', 979595, { person: 'Adam' }),
    tx('income', '2026-01-10', 2060504, { person: 'Ada' }),
    tx('deposit', '2026-01-11', 150033, { accountId: 'acc_food' }),
    tx('deposit', '2026-01-11', 90000, { accountId: 'acc_health' }),
    tx('expense', '2026-01-15', 335300, { categoryId: 'cat_loans' }),
    tx('expense', '2026-01-15', 73895, { categoryId: 'cat_media' }),
    tx('spend', '2026-01-20', 60800, { accountId: 'acc_health' }),
    tx('transfer', '2026-01-21', 1000, { accountId: 'acc_health', toAccountId: 'acc_car' }),
    tx('income', '2026-02-01', 100, { person: 'Adam' }), // other month
  ]);
  const m = monthStats(s, '2026-01');
  assert.equal(m.income, 3040099);
  assert.equal(m.incomeByPerson.Adam, 979595);
  assert.equal(m.incomeByPerson.Ada, 2060504);
  assert.equal(m.deposits, 240033);
  assert.equal(m.fixed, 409195);
  assert.equal(m.loans, 335300);
  assert.equal(m.accountSpend, 60800);
  assert.equal(m.outflow, 240033 + 409195);
  assert.equal(m.left, 3040099 - 649228);
  assert.equal(m.entries, 8);
  assert.equal(m.byCategory.get('cat_media'), 73895);

  // real spending on things: fixed + paid from virtual accounts (deposits not included)
  assert.equal(m.spending, 409195 + 60800);
});

test('month with only expenses has negative "left"', () => {
  const s = stateWith([tx('expense', '2026-03-01', 1000, { categoryId: 'cat_overpay' })]);
  assert.equal(monthStats(s, '2026-03').left, -1000);
});

test('snapshot carry-forward per field', () => {
  const s = stateWith([], [
    { month: '2026-08', ing: 162952, oko: 1261013, zr: 3234000, usd: 52700, eur: 394500, usdRate: 3.84, eurRate: 4.3 },
    { month: '2026-09', ing: 200000, oko: null, zr: null, usd: null, eur: 390000, usdRate: null, eurRate: null },
    { month: '2026-11', ing: null, oko: 438979, zr: null, usd: null, eur: null, usdRate: null, eurRate: null },
  ]);
  const r = resolveSnapshot(s, '2026-10');
  assert.deepEqual(r.ing, { value: 200000, from: '2026-09', at: null });
  assert.deepEqual(r.oko, { value: 1261013, from: '2026-08', at: null });
  assert.deepEqual(r.eur, { value: 390000, from: '2026-09', at: null });
  assert.equal(resolveSnapshot(s, '2026-07').ing.value, null);
  assert.equal(resolveSnapshot(s, '2026-12').oko.value, 438979);
});

test('position: savings, total and no double counting', () => {
  const s = stateWith([
    tx('deposit', '2026-08-01', 57500, { accountId: 'acc_health' }),
    tx('deposit', '2026-08-01', 20000, { accountId: 'acc_dates' }),
    tx('deposit', '2026-08-01', 50000, { accountId: 'acc_car' }),
    tx('deposit', '2026-08-01', 218330, { accountId: 'acc_subs' }), // own account
    tx('deposit', '2026-08-01', 40000, { accountId: 'acc_free_adam' }), // own account
  ], [{ month: '2026-08', ing: 162952, oko: 1261013, zr: 3234000, usd: 52700, eur: 394500, usdRate: null, eurRate: null }]);
  s.fx.USD = { mode: 'manual', manual: 3.84, fetched: null, fetchedDate: null };
  s.fx.EUR = { mode: 'manual', manual: 4.3, fetched: null, fetchedDate: null };
  const p = position(s, { month: '2026-08' });
  const onOko = 57500 + 20000 + 50000;
  const own = 218330 + 40000;
  assert.equal(p.virtualOnOko, onOko);
  assert.equal(p.virtualOwn, own);
  assert.equal(p.virtualTotal, onOko);
  assert.equal(p.savings, 1261013 - onOko);
  assert.equal(p.usdPLN, 202368);
  assert.equal(p.eurPLN, 1696350);
  assert.equal(p.cash, 3234000 + 202368 + 1696350);
  const expectedTotal = 162952 + 1261013 + own + 3234000 + 202368 + 1696350;
  assert.equal(p.total - p.rotating, expectedTotal);
  // identity: total = ING + savings + all virtual accounts + cash (each złoty counted once)
  assert.equal(p.total, p.ing + p.savings + p.virtualOnOko + p.virtualOwn + p.cash + p.rotating);
});

test('position: accounts kept on ING are inside the ING balance', () => {
  const s = stateWith([tx('deposit', '2026-05-01', 10000, { accountId: 'acc_subs' })],
    [{ month: '2026-05', ing: 50000, oko: 0, zr: 0, usd: 0, eur: 0, usdRate: null, eurRate: null }]);
  s.accounts.find((a) => a.id === 'acc_subs').location = 'ing';
  const p = position(s, { month: '2026-05' });
  assert.equal(p.virtualOnIng, 10000);
  assert.equal(p.ingFree, 40000);
  assert.equal(p.total - p.rotating, 50000); // not 60000
  assert.equal(p.total, p.ingFree + p.virtualOnIng + p.savings + p.virtualOnOko + p.virtualOwn + p.cash + p.rotating);
});

test('position: savings can be negative when OKO is not entered', () => {
  const s = stateWith([tx('deposit', '2026-05-01', 30000, { accountId: 'acc_car' })]);
  const p = position(s, { month: '2026-05' });
  assert.equal(p.savings, -30000);
  assert.equal(p.total - p.rotating, 0);
});

test('position: changing account location moves money between buckets without changing balances', () => {
  const s = stateWith([tx('deposit', '2026-05-01', 30000, { accountId: 'acc_car' })],
    [{ month: '2026-05', ing: 0, oko: 100000, zr: 0, usd: 0, eur: 0, usdRate: null, eurRate: null }]);
  const before = position(s, { month: '2026-05' });
  assert.equal(before.savings, 70000);
  assert.equal(before.total - before.rotating, 100000);
  s.accounts.find((a) => a.id === 'acc_car').location = 'own';
  const after = position(s, { month: '2026-05' });
  assert.equal(after.savings, 100000);
  assert.equal(after.total - after.rotating, 130000);
});

test('position: "now" ignores future-dated transactions and future snapshots', () => {
  const s = stateWith([
    tx('deposit', '2026-12-01', 10000, { accountId: 'acc_food' }),
    tx('deposit', '2026-12-20', 99900, { accountId: 'acc_food' }),
  ], [{ month: '2027-01', ing: 5, oko: 5, zr: 5, usd: 0, eur: 0, usdRate: null, eurRate: null }]);
  const p = position(s, { month: '2026-12', uptoDate: '2026-12-08' });
  assert.equal(p.balances.get('acc_food'), 10000);
  assert.equal(p.ing, 0);
  assert.equal(p.hasSnapshot, false);
});

test('currencies: auto, manual override, offline fallback, missing rate', () => {
  assert.deepEqual(effectiveRate({ mode: 'auto', manual: 4.0, fetched: 3.95, fetchedDate: '2026-12-07' }), { rate: 3.95, source: 'nbp', date: '2026-12-07' });
  assert.deepEqual(effectiveRate({ mode: 'manual', manual: 4.0, fetched: 3.95, fetchedDate: '2026-12-07' }), { rate: 4.0, source: 'manual', date: null });
  assert.deepEqual(effectiveRate({ mode: 'manual', manual: null, fetched: 3.95, fetchedDate: 'x' }), { rate: 3.95, source: 'nbp', date: 'x' });
  assert.deepEqual(effectiveRate({ mode: 'auto', manual: 4.1, fetched: null, fetchedDate: null }), { rate: 4.1, source: 'manual', date: null });
  assert.deepEqual(effectiveRate({ mode: 'auto', manual: null, fetched: null, fetchedDate: null }), { rate: null, source: null, date: null });

  const s = stateWith([], [{ month: '2026-01', ing: null, oko: null, zr: null, usd: 10000, eur: 0, usdRate: null, eurRate: null }]);
  const p = position(s, { month: '2026-01' });
  assert.deepEqual(p.missingRates, ['USD']);
  assert.equal(p.usdPLN, 0);
  s.fx.USD.manual = 4;
  assert.equal(position(s, { month: '2026-01' }).usdPLN, 40000);
  assert.deepEqual(position(s, { month: '2026-01' }).missingRates, []);
});

test('currencies: historical positions can use the rate saved with the snapshot', () => {
  const s = stateWith([], [{ month: '2026-01', ing: null, oko: null, zr: null, usd: 10000, eur: 10000, usdRate: 3.8, eurRate: null }]);
  s.fx.USD = { mode: 'manual', manual: 4.0, fetched: null, fetchedDate: null };
  s.fx.EUR = { mode: 'manual', manual: 4.3, fetched: null, fetchedDate: null };
  assert.equal(position(s, { month: '2026-01', useSnapshotRates: true }).usdPLN, 38000);
  assert.equal(position(s, { month: '2026-01', useSnapshotRates: true }).eurPLN, 43000); // falls back to current
  assert.equal(position(s, { month: '2026-01' }).usdPLN, 40000);
});

test('NBP parsing and fetch', async () => {
  assert.deepEqual(parseNbpResponse({ table: 'A', code: 'USD', rates: [{ no: '1', effectiveDate: '2026-12-07', mid: 3.612345 }] }), { rate: 3.6123, date: '2026-12-07' });
  for (const bad of [null, {}, { rates: [] }, { rates: [{ mid: 'x' }] }, { rates: [{ mid: -1 }] }]) {
    assert.throws(() => parseNbpResponse(bad));
  }
  const okFetch = async (url) => {
    assert.match(url, /api\.nbp\.pl\/api\/exchangerates\/rates\/a\/eur\//);
    return { ok: true, json: async () => ({ rates: [{ effectiveDate: '2026-12-07', mid: 4.21 }] }) };
  };
  assert.deepEqual(await fetchNbpRate('EUR', okFetch), { rate: 4.21, date: '2026-12-07' });
  await assert.rejects(fetchNbpRate('USD', async () => ({ ok: false, status: 404 })), /404/);
  await assert.rejects(fetchNbpRate('USD', async () => { throw new TypeError('Failed to fetch'); }));
});

test('transaction validation for every type and field', () => {
  const s = createDefaultState();
  const ok = [
    tx('income', '2026-01-01', 1, { person: 'Adam' }),
    tx('income', '2026-01-01', 1, { person: 'Ada' }),
    tx('deposit', '2026-01-01', 1, { accountId: 'acc_car' }),
    tx('spend', '2026-01-01', 1, { accountId: 'acc_car' }),
    tx('expense', '2026-01-01', 1, { categoryId: 'cat_outside' }),
    tx('transfer', '2026-01-01', 1, { accountId: 'acc_car', toAccountId: 'acc_food' }),
  ];
  for (const t of ok) assert.equal(validateTransaction(t, s), null, t.type);
  const bad = [
    tx('income', '2026-01-01', 1, { person: 'Ktoś' }),
    tx('income', '2026-02-30', 1, { person: 'Adam' }),
    tx('income', '2026-01-01', 0, { person: 'Adam' }),
    tx('income', '2026-01-01', -5, { person: 'Adam' }),
    tx('income', '2026-01-01', 1.5, { person: 'Adam' }),
    tx('deposit', '2026-01-01', 1, { accountId: 'nope' }),
    tx('spend', '2026-01-01', 1, {}),
    tx('expense', '2026-01-01', 1, { categoryId: 'acc_car' }),
    tx('transfer', '2026-01-01', 1, { accountId: 'acc_car', toAccountId: 'acc_car' }),
    tx('transfer', '2026-01-01', 1, { accountId: 'acc_car' }),
    tx('other', '2026-01-01', 1, {}),
    tx('income', '2026-01-01', 1, { person: 'Adam', note: 'x'.repeat(201) }),
  ];
  for (const t of bad) assert.notEqual(validateTransaction(t, s), null, JSON.stringify(t));
  assert.deepEqual(Object.keys(cleanTransaction({ ...ok[0], accountId: 'acc_car', categoryId: 'x' })).sort(), ['amount', 'date', 'id', 'note', 'person', 'type']);
});

test('adding, renaming, archiving and deleting accounts/categories', () => {
  const s = createDefaultState();
  assert.equal(validateAccountInput({ name: 'Wakacje', location: 'oko', threshold: 0, opening: 0 }, s), null);
  assert.notEqual(validateAccountInput({ name: 'auto', location: 'oko', threshold: 0, opening: 0 }, s), null); // duplicate, case-insensitive
  assert.equal(validateAccountInput({ name: 'Auto', location: 'own', threshold: 0, opening: 0 }, s, 'acc_car'), null); // editing itself
  assert.notEqual(validateAccountInput({ name: '', location: 'oko', threshold: 0, opening: 0 }, s), null);
  assert.notEqual(validateAccountInput({ name: 'X', location: 'mars', threshold: 0, opening: 0 }, s), null);
  assert.notEqual(validateAccountInput({ name: 'X', location: 'oko', threshold: -1, opening: 0 }, s), null);
  assert.equal(validateAccountInput({ name: 'X', location: 'oko', threshold: 0, opening: -500 }, s), null); // negative opening allowed
  assert.notEqual(validateCategoryInput({ name: 'Media' }, s), null);
  assert.equal(validateCategoryInput({ name: 'Internet' }, s), null);

  s.accounts.push({ id: 'acc_new', name: 'Wakacje', location: 'oko', color: nextAccountColor(s), opening: 0, threshold: 0, archived: false });
  assert.ok(canDeleteAccount(s, 'acc_new'));
  s.transactions.push(tx('deposit', '2026-01-01', 5000, { accountId: 'acc_new' }));
  assert.ok(!canDeleteAccount(s, 'acc_new'));
  s.transactions.push(tx('transfer', '2026-01-02', 100, { accountId: 'acc_car', toAccountId: 'acc_food' }));
  assert.ok(!canDeleteAccount(s, 'acc_food')); // used as transfer target
  s.accounts.find((a) => a.id === 'acc_health').opening = 100;
  assert.ok(!canDeleteAccount(s, 'acc_health')); // has opening balance
  assert.ok(canDeleteCategory(s, 'cat_overpay'));
  s.transactions.push(tx('expense', '2026-01-01', 5000, { categoryId: 'cat_overpay' }));
  assert.ok(!canDeleteCategory(s, 'cat_overpay'));

  // archived account still counts in balances and totals
  s.accounts.find((a) => a.id === 'acc_new').archived = true;
  assert.equal(position(s, { month: '2026-01' }).virtualOnOko, 5000 + 100 - 100); // Jedzenie is a separate physical account
});

test('deleting an unused account removes it from totals', () => {
  const s = createDefaultState();
  s.accounts = s.accounts.filter((a) => a.id !== 'acc_dates');
  const p = position(s, { month: '2026-01' });
  assert.ok(!p.balances.has('acc_dates'));
});

test('normalizeState: round trip and rejection of broken data', () => {
  const s = stateWith([tx('income', '2026-01-01', 100, { person: 'Ada' })],
    [{ month: '2026-02', ing: 1, oko: 2, zr: 3, usd: 4, eur: 5, usdRate: 3.9, eurRate: 4.2 }, { month: '2026-01', ing: 1, oko: null, zr: null, usd: null, eur: null, usdRate: null, eurRate: null }]);
  const n = normalizeState(JSON.parse(JSON.stringify(s)));
  assert.equal(n.transactions.length, 1);
  assert.deepEqual(n.snapshots.map((x) => x.month), ['2026-01', '2026-02']); // sorted
  assert.equal(n.accounts.length, 8);

  const broken = [
    null, [], { version: 2 }, { ...s, accounts: 'x' },
    { ...s, transactions: [{ id: 'a', type: 'deposit', date: '2026-01-01', amount: 5, accountId: 'ghost' }] },
    { ...s, transactions: [{ id: 'a', type: 'income', date: '2026-01-01', amount: 5, person: 'Adam' }, { id: 'a', type: 'income', date: '2026-01-01', amount: 5, person: 'Adam' }] },
    { ...s, snapshots: [{ month: '2026-01' }, { month: '2026-01' }] },
    { ...s, snapshots: [{ month: '2026-01', zr: -5 }] },
    { ...s, snapshots: [{ month: '2026-01', ing: 1.5 }] },
    { ...s, accounts: [...s.accounts, { ...s.accounts[0] }] },
    { ...s, accounts: [{ ...s.accounts[0], location: 'x' }] },
    { ...s, fx: { USD: { mode: 'x' } } },
    { ...s, fx: { USD: { mode: 'auto', manual: -1 } } },
  ];
  for (const b of broken) assert.throws(() => normalizeState(b), Error, JSON.stringify(b)?.slice(0, 80));
  // malicious names are kept as text (escaped at render time), not executed
  const evil = JSON.parse(JSON.stringify(s));
  evil.accounts[0].name = '<img src=x onerror=alert(1)>';
  assert.equal(normalizeState(evil).accounts[0].name, '<img src=x onerror=alert(1)>');
});

test('year stats and available years', () => {
  const s = stateWith([
    tx('income', '2025-12-31', 100, { person: 'Adam' }),
    tx('income', '2026-01-01', 1000, { person: 'Adam' }),
    tx('income', '2026-06-01', 2000, { person: 'Ada' }),
    tx('expense', '2026-06-02', 500, { categoryId: 'cat_loans' }),
    tx('deposit', '2026-06-02', 300, { accountId: 'acc_car' }),
  ]);
  const y = yearStats(s, 2026);
  assert.equal(y.totals.income, 3000);
  assert.equal(y.totals.incomeAdam, 1000);
  assert.equal(y.totals.incomeAda, 2000);
  assert.equal(y.totals.loans, 500);
  assert.equal(y.totals.outflow, 800);
  assert.equal(y.totals.left, 2200);
  assert.equal(y.months[5].left, 1200);
  assert.deepEqual(availableYears(s, 2027), [2027, 2026, 2025]);
});

test('spending per thing: purchases from virtual accounts count once, deposits never double-count', () => {
  const s = stateWith([
    tx('income', '2026-04-01', 1000000, { person: 'Adam' }),
    tx('deposit', '2026-04-02', 50000, { accountId: 'acc_car' }),
    tx('spend', '2026-04-10', 30000, { accountId: 'acc_car' }), // fuel
    tx('spend', '2026-04-20', 45000, { accountId: 'acc_car' }), // repair, more than deposited this month
    tx('expense', '2026-04-15', 75000, { categoryId: 'cat_media' }),
    tx('transfer', '2026-04-16', 5000, { accountId: 'acc_dates', toAccountId: 'acc_car' }),
  ]);
  const m = monthStats(s, '2026-04');
  assert.equal(m.spendByAccount.get('acc_car'), 75000); // everything spent on the car
  assert.equal(m.spending, 75000 + 75000); // rent + car purchases
  assert.equal(m.outflow, 50000 + 75000); // deposit + rent, purchases not added again
  assert.equal(m.toDistribute, 1000000 - 75000 - 50000);
  assert.equal(m.left, m.toDistribute);
  // a purchase from an account changes spending but never the budget outflow
  s.transactions.push(tx('spend', '2026-04-25', 10000, { accountId: 'acc_car' }));
  const m2 = monthStats(s, '2026-04');
  assert.equal(m2.outflow, m.outflow);
  assert.equal(m2.spending, m.spending + 10000);
  const y = yearStats(s, 2026).totals;
  assert.equal(y.spending, 160000);
  assert.equal(y.spendByAccount.get('acc_car'), 85000);
});
