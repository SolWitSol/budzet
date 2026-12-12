import { SPECIAL_TARGETS, SNAPSHOT_FIELDS } from './model.js';
import { monthKey } from './dates.js';
import { resolveSnapshot } from './calc.js';

// A transfer between accounts kept in different places moves real money between bank balances (OKO, ING, iron reserve).
// Those balances are typed in "Salda i waluty", so after such a transfer the app offers to update them in one tap,
// otherwise "Razem do dyspozycji" would count the moved money twice until the next manual update.

export const POOL_LABEL = { oko: 'OKO', ing: 'ING', zr: 'Żelazna rezerwa' };
const POOL_OF_TARGET = { '@savings': 'oko', '@ing': 'ing', '@zr': 'zr' };

/** The bank balance an account/pool sits in: 'oko' | 'ing' | 'zr', or null (physical account, rotating account: their own balances). */
export function backingPool(state, id) {
  if (Object.hasOwn(SPECIAL_TARGETS, id)) return POOL_OF_TARGET[id];
  const acc = state.accounts.find((a) => a.id === id);
  return acc && (acc.location === 'oko' || acc.location === 'ing') ? acc.location : null;
}

/** Change of each bank balance caused by a transfer, only the non-zero ones, e.g. { oko: -100000 }. */
export function transferPoolDeltas(state, tx) {
  if (tx.type !== 'transfer') return {};
  const deltas = {};
  const from = backingPool(state, tx.accountId);
  const to = backingPool(state, tx.toAccountId);
  if (from) deltas[from] = (deltas[from] || 0) - tx.amount;
  if (to) deltas[to] = (deltas[to] || 0) + tx.amount;
  return Object.fromEntries(Object.entries(deltas).filter(([, v]) => v !== 0));
}

/** The month whose balances are updated: the transfer's month, or the latest month with typed balances when that is later. */
export function syncMonth(state, tx) {
  const last = state.snapshots.at(-1)?.month || '';
  return last > monthKey(tx.date) ? last : monthKey(tx.date);
}

/** What the update would do: [{ pool, label, from, to }]; empty when nothing to do or a balance was never entered. */
export function planPoolSync(state, tx) {
  const month = syncMonth(state, tx);
  const snap = resolveSnapshot(state, month);
  return Object.entries(transferPoolDeltas(state, tx))
    .filter(([pool]) => SNAPSHOT_FIELDS.includes(pool) && snap[pool].value !== null)
    .map(([pool, delta]) => ({ pool, label: POOL_LABEL[pool], delta, from: snap[pool].value, to: snap[pool].value + delta }))
    .filter((p) => !(p.pool === 'zr' && p.to < 0)); // the iron reserve cannot be negative
}

/** Applies the plan: writes the new balances into the snapshot of the month (creating it when needed). Returns the number of balances changed. */
export function applyPoolSync(state, tx) {
  const plan = planPoolSync(state, tx);
  if (!plan.length) return 0;
  const month = syncMonth(state, tx);
  let snap = state.snapshots.find((s) => s.month === month);
  if (!snap) {
    snap = { month, ing: null, oko: null, zr: null, usd: null, eur: null, usdRate: null, eurRate: null };
    state.snapshots = [...state.snapshots, snap].sort((a, b) => a.month.localeCompare(b.month));
  }
  for (const p of plan) snap[p.pool] = p.to;
  return plan.length;
}
