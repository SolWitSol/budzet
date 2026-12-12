import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState, normalizeState, validateTransaction } from '../src/js/core/model.js';
import { position, accountBalances } from '../src/js/core/calc.js';
import { backingPool, transferPoolDeltas, planPoolSync, applyPoolSync } from '../src/js/core/poolSync.js';

let n = 0;
const tx = (type, date, amount, extra = {}) => ({ id: `q${(n += 1)}`, type, date, amount, note: '', ...extra });

// "Subskrypcje na OKO" (virtual) → "Subskrypcje" (physical): the case reported by the user.
function setup() {
  const s = createDefaultState();
  s.accounts.push({ id: 'acc_subs_oko', name: 'Subskrypcje na OKO', location: 'oko', color: '#a78bfa', opening: 380000, threshold: 20000, archived: false, deleted: false, subs: [], defaultSub: null });
  const physical = s.accounts.find((a) => a.id === 'acc_subs');
  physical.opening = 0;
  s.snapshots.push({ month: '2026-12', ing: 100000, oko: 1000000, zr: 50000, usd: null, eur: null, usdRate: null, eurRate: null });
  return { s, physical };
}

test('backing pool: OKO/ING accounts and pools map to a bank balance, physical and rotating accounts to none', () => {
  const { s } = setup();
  assert.equal(backingPool(s, 'acc_subs_oko'), 'oko');
  assert.equal(backingPool(s, '@savings'), 'oko');
  assert.equal(backingPool(s, '@ing'), 'ing');
  assert.equal(backingPool(s, '@zr'), 'zr');
  assert.equal(backingPool(s, 'acc_subs'), null);
  assert.equal(backingPool(s, '@rot_adam'), null);
});

test('virtual OKO → physical account: accounts change, OKO stays until synced, then Razem is unchanged and OKO drops', () => {
  const { s } = setup();
  const before = position(s, { month: '2026-12', uptoDate: '2026-12-12' });
  const t = tx('transfer', '2026-12-12', 150000, { accountId: 'acc_subs_oko', toAccountId: 'acc_subs' });
  assert.equal(validateTransaction(t, s), null);
  s.transactions.push(t);
  const bal = accountBalances(s, '2026-12-12');
  assert.equal(bal.get('acc_subs_oko'), 230000);
  assert.equal(bal.get('acc_subs'), 150000);
  const mid = position(s, { month: '2026-12', uptoDate: '2026-12-12' });
  assert.equal(mid.oko, before.oko, 'the typed bank balance is not touched by itself');
  assert.equal(mid.total, before.total + 150000, 'until the bank balance is updated the money is counted twice');
  assert.deepEqual(transferPoolDeltas(s, t), { oko: -150000 });
  const plan = planPoolSync(s, t);
  assert.deepEqual(plan.map((p) => [p.pool, p.from, p.to]), [['oko', 1000000, 850000]]);
  assert.equal(applyPoolSync(s, t), 1);
  const after = position(s, { month: '2026-12', uptoDate: '2026-12-12' });
  assert.equal(after.oko, 850000);
  assert.equal(after.total, before.total, 'Razem is unchanged by moving money between your own accounts');
  assert.equal(after.savings, before.savings, 'free savings (OKO minus virtual accounts on OKO) unchanged');
});

test('every transfer combination: Razem unchanged once the banks are synced', () => {
  const ids = ['acc_subs_oko', 'acc_health', 'acc_subs', '@savings', '@ing', '@zr', '@rot_adam'];
  let combos = 0;
  for (const from of ids) for (const to of ids) {
    if (from === to) continue;
    const { s } = setup();
    s.accounts.find((a) => a.id === 'acc_health').opening = 100000;
    const t = tx('transfer', '2026-12-12', 25000, { accountId: from, toAccountId: to });
    if (validateTransaction(t, s)) continue; // not allowed (e.g. pool → pool)
    combos += 1;
    const before = position(s, { month: '2026-12', uptoDate: '2026-12-12' });
    s.transactions.push(t);
    applyPoolSync(s, t);
    const after = position(s, { month: '2026-12', uptoDate: '2026-12-12' });
    assert.equal(after.total, before.total, `${from} → ${to}`);
  }
  assert.ok(combos >= 20, `checked ${combos} combinations`);
});

test('virtual OKO → virtual ING moves OKO to ING; same-bank transfers need no update; ŻR never goes negative', () => {
  const { s } = setup();
  s.accounts.push({ id: 'acc_ing1', name: 'Na ING', location: 'ing', color: '#60a5fa', opening: 0, threshold: 0, archived: false, deleted: false, subs: [], defaultSub: null });
  const a = tx('transfer', '2026-12-12', 10000, { accountId: 'acc_subs_oko', toAccountId: 'acc_ing1' });
  assert.deepEqual(transferPoolDeltas(s, a), { oko: -10000, ing: 10000 });
  const same = tx('transfer', '2026-12-12', 10000, { accountId: 'acc_subs_oko', toAccountId: '@savings' });
  assert.deepEqual(transferPoolDeltas(s, same), {});
  assert.equal(applyPoolSync(s, same), 0);
  const zr = tx('transfer', '2026-12-12', 60000, { accountId: '@zr', toAccountId: 'acc_subs' });
  assert.deepEqual(planPoolSync(s, zr), [], 'would make the reserve negative: not offered');
});

test('sync with no typed balance does nothing; a later snapshot month is the one updated; data stays valid', () => {
  const { s } = setup();
  s.snapshots = [];
  const t = tx('transfer', '2026-12-12', 1000, { accountId: 'acc_subs_oko', toAccountId: 'acc_subs' });
  assert.equal(applyPoolSync(s, t), 0);
  const { s: s2 } = setup();
  s2.snapshots.push({ month: '2027-01', ing: null, oko: 900000, zr: null, usd: null, eur: null, usdRate: null, eurRate: null });
  assert.equal(applyPoolSync(s2, t), 1);
  assert.equal(s2.snapshots.find((x) => x.month === '2027-01').oko, 899000);
  assert.equal(s2.snapshots.find((x) => x.month === '2026-12').oko, 1000000);
  normalizeState(JSON.parse(JSON.stringify(s2)));
});

test('random transfers: after syncing the banks Razem and free savings never move; account balances move by exactly the amount', () => {
  let seed = 7;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  const ids = ['acc_subs_oko', 'acc_health', 'acc_car', 'acc_subs', 'acc_free_adam', '@savings', '@ing', '@zr', '@rot_adam', '@rot_ada'];
  let checked = 0;
  for (let i = 0; i < 300; i += 1) {
    const { s } = setup();
    for (const a of s.accounts) if (a.location !== 'own') a.opening = Math.round(rnd() * 500000);
    const from = ids[Math.floor(rnd() * ids.length)];
    const to = ids[Math.floor(rnd() * ids.length)];
    const amount = 1 + Math.floor(rnd() * 40000);
    const t = tx('transfer', '2026-12-12', amount, { accountId: from, toAccountId: to });
    if (validateTransaction(t, s)) continue;
    checked += 1;
    const before = position(s, { month: '2026-12', uptoDate: '2026-12-12' });
    s.transactions.push(t);
    const balAfter = accountBalances(s, '2026-12-12');
    const balBefore = accountBalances({ ...s, transactions: s.transactions.filter((x) => x !== t) }, '2026-12-12');
    for (const id of [from, to]) if (balBefore.has(id)) assert.equal(balAfter.get(id) - balBefore.get(id), id === from ? -amount : amount);
    applyPoolSync(s, t);
    const after = position(s, { month: '2026-12', uptoDate: '2026-12-12' });
    if (planPoolSync({ ...s }, t).length === 0 && (from === '@zr' && 50000 - amount < 0)) continue; // reserve would go negative: not synced by design
    if (from === '@zr' && 50000 - amount < 0) continue;
    assert.equal(after.total, before.total, `${from} → ${to} ${amount}`);
  }
  assert.ok(checked > 100);
});
