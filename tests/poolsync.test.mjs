import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState, normalizeState, validateTransaction } from '../src/js/core/model.js';
import { position, accountBalances } from '../src/js/core/calc.js';
import { backingPool, entryPoolDeltas, poolAdjustment } from '../src/js/core/poolSync.js';
import { balancesAfter } from '../src/js/core/afterBalances.js';

let n = 0;
let clock = 2_000_000_000_000;
const tx = (type, date, amount, extra = {}) => ({ id: `q${(n += 1)}`, type, date, amount, note: '', at: (clock += 1000), ...extra });
const snapAt = (s, month, vals) => { s.snapshots = [...s.snapshots.filter((x) => x.month !== month), { month, ing: null, oko: null, zr: null, usd: null, eur: null, usdRate: null, eurRate: null, ...vals, at: (clock += 1000) }].sort((a, b) => a.month.localeCompare(b.month)); };

// "Subskrypcje na OKO" (virtual) → "Subskrypcje" (physical): the case reported by the user.
function setup() {
  const s = createDefaultState();
  s.accounts.push({ id: 'acc_subs_oko', name: 'Subskrypcje na OKO', location: 'oko', color: '#a78bfa', opening: 380000, threshold: 20000, archived: false, deleted: false, subs: [], defaultSub: null });
  s.accounts.find((a) => a.id === 'acc_subs').opening = 0;
  snapAt(s, '2026-12', { ing: 100000, oko: 1000000, zr: 50000 });
  return s;
}
const pos = (s, d = '2026-12-12') => position(s, { month: d.slice(0, 7), uptoDate: d });

test('backing pool: OKO/ING accounts and pools map to a bank balance, physical and rotating accounts to none', () => {
  const s = setup();
  assert.equal(backingPool(s, 'acc_subs_oko'), 'oko');
  assert.equal(backingPool(s, '@savings'), 'oko');
  assert.equal(backingPool(s, '@ing'), 'ing');
  assert.equal(backingPool(s, '@zr'), 'zr');
  assert.equal(backingPool(s, 'acc_subs'), null);
  assert.equal(backingPool(s, '@rot_adam'), null);
});

test('virtual OKO → physical account: OKO drops by itself, Razem and free savings stay', () => {
  const s = setup();
  const before = pos(s);
  const t = tx('transfer', '2026-12-12', 150000, { accountId: 'acc_subs_oko', toAccountId: 'acc_subs' });
  assert.equal(validateTransaction(t, s), null);
  s.transactions.push(t);
  const bal = accountBalances(s, '2026-12-12');
  assert.equal(bal.get('acc_subs_oko'), 230000);
  assert.equal(bal.get('acc_subs'), 150000);
  const after = pos(s);
  assert.equal(after.oko, 850000);
  assert.equal(after.total, before.total);
  assert.equal(after.savings, before.savings);
});

test('delete / undo / edit keep OKO consistent (nothing is stored): removing the transfer restores the typed balance', () => {
  const s = setup();
  const t = tx('transfer', '2026-12-12', 150000, { accountId: 'acc_subs_oko', toAccountId: 'acc_subs' });
  s.transactions.push(t);
  assert.equal(pos(s).oko, 850000);
  t.amount = 100000; // edit
  assert.equal(pos(s).oko, 900000);
  s.transactions = s.transactions.filter((x) => x.id !== t.id); // delete / undo
  assert.equal(pos(s).oko, 1000000);
});

test('typing the real bank balance again starts over: earlier transfers are not counted twice', () => {
  const s = setup();
  s.transactions.push(tx('transfer', '2026-12-12', 150000, { accountId: 'acc_subs_oko', toAccountId: 'acc_subs' }));
  assert.equal(pos(s).oko, 850000);
  snapAt(s, '2026-12', { ing: 100000, oko: 850000, zr: 50000 }); // user types the real value
  assert.equal(pos(s).oko, 850000);
  s.transactions.push(tx('transfer', '2026-12-13', 50000, { accountId: 'acc_subs_oko', toAccountId: 'acc_subs' }));
  assert.equal(pos(s, '2026-12-13').oko, 800000);
});

test('snapshots without a stamp (older data) are never adjusted; the stamp survives normalisation', () => {
  const s = setup();
  delete s.snapshots[0].at;
  s.transactions.push(tx('transfer', '2026-12-12', 150000, { accountId: 'acc_subs_oko', toAccountId: 'acc_subs' }));
  assert.equal(pos(s).oko, 1000000);
  const s2 = setup();
  assert.equal(normalizeState(JSON.parse(JSON.stringify(s2))).snapshots[0].at, s2.snapshots[0].at);
});

test('purchase paid straight from a savings pool lowers that bank balance; virtual account purchases do not', () => {
  const s = setup();
  s.transactions.push(tx('spend', '2026-12-12', 30000, { accountId: '@savings', note: 'serwis' }), tx('spend', '2026-12-12', 5000, { accountId: 'acc_subs_oko' }));
  assert.equal(pos(s).oko, 970000);
  assert.deepEqual(entryPoolDeltas(s, s.transactions[1]), {});
  s.transactions.push(tx('spend', '2026-12-12', 1000, { accountId: '@zr', note: 'x' }));
  assert.equal(pos(s).zr, 49000);
});

test('transfers between banks and to the rotating account; same-bank transfers change nothing', () => {
  const s = setup();
  s.accounts.push({ id: 'acc_ing1', name: 'Na ING', location: 'ing', color: '#60a5fa', opening: 0, threshold: 0, archived: false, deleted: false, subs: [], defaultSub: null });
  assert.deepEqual(entryPoolDeltas(s, tx('transfer', '2026-12-12', 10000, { accountId: 'acc_subs_oko', toAccountId: 'acc_ing1' })), { oko: -10000, ing: 10000 });
  assert.deepEqual(entryPoolDeltas(s, tx('transfer', '2026-12-12', 10000, { accountId: 'acc_subs_oko', toAccountId: '@savings' })), {});
  assert.deepEqual(entryPoolDeltas(s, tx('transfer', '2026-12-12', 10000, { accountId: 'acc_subs_oko', toAccountId: '@rot_adam' })), { oko: -10000 });
  assert.equal(poolAdjustment(s, 'oko', undefined, '2026-12-31'), 0);
});

test('every transfer pair: Razem is unchanged by the transfer (balances follow automatically)', () => {
  const ids = ['acc_subs_oko', 'acc_health', 'acc_subs', '@savings', '@ing', '@zr', '@rot_adam'];
  let combos = 0;
  for (const from of ids) for (const to of ids) {
    if (from === to) continue;
    const s = setup();
    s.accounts.find((a) => a.id === 'acc_health').opening = 100000;
    const t = tx('transfer', '2026-12-12', 25000, { accountId: from, toAccountId: to });
    if (validateTransaction(t, s)) continue;
    combos += 1;
    const before = pos(s);
    s.transactions.push(t);
    assert.equal(pos(s).total, before.total, `${from} → ${to}`);
  }
  assert.ok(combos >= 20);
});

test('random entries: account balances move by exactly the amount, Razem only changes by income / purchases / balance settings', () => {
  let seed = 11;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  const ids = ['acc_subs_oko', 'acc_health', 'acc_car', 'acc_subs', 'acc_free_adam', '@savings', '@ing', '@zr', '@rot_adam', '@rot_ada'];
  let checked = 0;
  for (let i = 0; i < 300; i += 1) {
    const s = setup();
    for (const a of s.accounts) if (a.location !== 'own') a.opening = Math.round(rnd() * 500000);
    const from = ids[Math.floor(rnd() * ids.length)];
    const to = ids[Math.floor(rnd() * ids.length)];
    const amount = 1 + Math.floor(rnd() * 40000);
    const t = tx('transfer', '2026-12-12', amount, { accountId: from, toAccountId: to });
    if (validateTransaction(t, s)) continue;
    checked += 1;
    const before = pos(s);
    const balBefore = accountBalances(s, '2026-12-12');
    s.transactions.push(t);
    const balAfter = accountBalances(s, '2026-12-12');
    for (const id of [from, to]) if (balBefore.has(id)) assert.equal(balAfter.get(id) - balBefore.get(id), id === from ? -amount : amount);
    assert.equal(pos(s).total, before.total, `${from} → ${to} ${amount}`);
  }
  assert.ok(checked > 100);
});

test('"Stan po" note: balances of every touched account, including the bank balance that moved', () => {
  const s = setup();
  const t = tx('transfer', '2026-12-12', 150000, { accountId: 'acc_subs_oko', toAccountId: 'acc_subs' });
  s.transactions.push(t);
  assert.deepEqual(balancesAfter(s, t, '2026-12-12').map((x) => [x.name, x.balance]), [['Subskrypcje na OKO', 230000], ['Subskrypcje', 150000], ['OKO (bank)', 850000]]);
  const income = tx('income', '2026-12-12', 100, { person: 'Adam' });
  assert.deepEqual(balancesAfter(s, income, '2026-12-12'), []);
  const rot = tx('transfer', '2026-12-12', 5000, { accountId: 'acc_subs_oko', toAccountId: '@rot_adam' });
  s.transactions.push(rot);
  const names = balancesAfter(s, rot, '2026-12-12').map((x) => x.name);
  assert.deepEqual(names, ['Subskrypcje na OKO', 'Rotacyjne Adam', 'OKO (bank)']);
});
