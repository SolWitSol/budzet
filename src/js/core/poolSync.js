import { SPECIAL_TARGETS, SNAPSHOT_FIELDS } from './model.js';

// OKO / ING / ŻR are bank balances typed in "Salda i waluty" (each save is stamped with `at`). Entries that move real money
// between those banks and other accounts and were added AFTER that save change the bank balance automatically:
//   • a transfer between accounts kept in different banks / physical places,
//   • a purchase paid straight from a savings pool (oszczędności, ING, ŻR).
// Computed on the fly (not written anywhere), so deleting, undoing or editing such an entry stays consistent, and typing the real
// balance again simply starts over. Snapshots saved before this feature have no stamp and are never adjusted.

export const POOL_LABEL = { oko: 'OKO', ing: 'ING', zr: 'Żelazna rezerwa' };
const POOL_OF_TARGET = { '@savings': 'oko', '@ing': 'ing', '@zr': 'zr' };

/** The bank balance an account/pool sits in: 'oko' | 'ing' | 'zr', or null (physical account, rotating account: their own balances). */
export function backingPool(state, id) {
  if (Object.hasOwn(SPECIAL_TARGETS, id)) return POOL_OF_TARGET[id];
  const acc = state.accounts.find((a) => a.id === id);
  return acc && (acc.location === 'oko' || acc.location === 'ing') ? acc.location : null;
}

/** Change of each bank balance caused by one entry, only the non-zero ones, e.g. { oko: -100000 }. */
export function entryPoolDeltas(state, tx) {
  const deltas = {};
  const add = (pool, v) => { if (pool) deltas[pool] = (deltas[pool] || 0) + v; };
  if (tx.type === 'transfer') {
    add(backingPool(state, tx.accountId), -tx.amount);
    add(backingPool(state, tx.toAccountId), tx.amount);
  } else if (tx.type === 'spend' && Object.hasOwn(SPECIAL_TARGETS, tx.accountId)) {
    add(POOL_OF_TARGET[tx.accountId], -tx.amount);
  }
  return Object.fromEntries(Object.entries(deltas).filter(([, v]) => v !== 0));
}

/** Total change of one bank balance from entries added after `since` (ms) and dated up to `upto`. 0 when the balance has no stamp. */
export function poolAdjustment(state, pool, since, upto) {
  if (!SNAPSHOT_FIELDS.includes(pool) || !Number.isFinite(since)) return 0;
  let sum = 0;
  for (const t of state.transactions) {
    if (!(t.at > since) || t.date > upto) continue;
    sum += entryPoolDeltas(state, t)[pool] || 0;
  }
  return sum;
}
