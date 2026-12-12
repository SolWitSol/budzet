import { targetInfo, isRotatingTarget, isSpecialTarget, ROTATING_TARGETS } from './model.js';
import { accountBalances, rotatingBalance, position } from './calc.js';
import { entryPoolDeltas, POOL_LABEL } from './poolSync.js';
import { monthKey } from './dates.js';

const POOL_ID = { '@savings': 'oko', '@ing': 'ing', '@zr': 'zr' };

/**
 * Balances of every account touched by an entry, as they are once it is saved (state must already contain it):
 * [{ name, balance }]. Includes the bank balance (OKO / ING / ŻR) when the entry moves real money in or out of it.
 * Only entries that involve accounts (deposit, spend, transfer, balance setting) have a result.
 */
export function balancesAfter(state, tx, today) {
  if (!['deposit', 'spend', 'transfer', 'setbalance'].includes(tx.type)) return [];
  const asOf = tx.date > today ? tx.date : today;
  const bal = accountBalances(state, asOf);
  const pos = position(state, { month: monthKey(asOf), uptoDate: asOf });
  const out = [];
  const seenPools = new Set();
  for (const id of [...new Set([tx.accountId, tx.toAccountId].filter(Boolean))]) {
    if (isRotatingTarget(id)) out.push({ name: targetInfo(state, id).name, balance: rotatingBalance(state, ROTATING_TARGETS[id].card, asOf) });
    else if (isSpecialTarget(id)) { seenPools.add(POOL_ID[id]); out.push({ name: `${POOL_LABEL[POOL_ID[id]]} (bank)`, balance: pos[POOL_ID[id]] }); } else if (bal.has(id)) out.push({ name: targetInfo(state, id).name, balance: bal.get(id) });
  }
  for (const pool of Object.keys(entryPoolDeltas(state, tx))) {
    if (!seenPools.has(pool)) out.push({ name: `${POOL_LABEL[pool]} (bank)`, balance: pos[pool] });
  }
  return out;
}
