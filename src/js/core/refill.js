import { parseAmount } from './money.js';
import { cleanTransaction, validateTransaction, newId } from './model.js';

// Refilling a rotating account (revolving card). You pay with the card during the month; at the end you tap the account,
// say from which virtual accounts / sub-categories the money should come, and the card is "full" again.
// In the data this is only a set of spend entries on the virtual accounts (they count in statistics as normal spending).
// The rotating account's own balance does not change: the real purchases were never entered on it, so nothing is counted twice,
// and no income is invented.

export const isRotating = (account) => Boolean(account && account.rotating && !account.deleted);

/**
 * rows: [{ accountId, subId, text }]. Empty rows are skipped. Returns { error } or { txs, total, grp }.
 * Does not touch the state; the caller pushes `txs` inside update().
 */
export function buildRefill(state, rotatingId, rows, { date, by = null, now = Date.now() } = {}) {
  const rot = state.accounts.find((a) => a.id === rotatingId);
  if (!isRotating(rot)) return { error: 'To nie jest konto rotacyjne.' };
  const grp = newId('refill');
  const txs = [];
  let total = 0;
  for (const [i, row] of rows.entries()) {
    if (!String(row.text ?? '').trim()) continue;
    const parsed = parseAmount(row.text);
    if (!parsed.ok) return { error: `Pozycja ${i + 1}: ${parsed.error}` };
    if (!parsed.value || parsed.value <= 0) return { error: `Pozycja ${i + 1}: podaj kwotę większą od zera.` };
    const source = state.accounts.find((a) => a.id === row.accountId && !a.deleted);
    if (!source || source.location === 'own') return { error: `Pozycja ${i + 1}: wybierz konto wirtualne.` };
    const tx = cleanTransaction({ id: newId('tx'), type: 'spend', date, amount: parsed.value, note: `Uzupełnienie: ${rot.name}`, accountId: source.id, subId: row.subId || undefined, via: rot.id, grp, by, at: now });
    const problem = validateTransaction(tx, state);
    if (problem) return { error: `Pozycja ${i + 1}: ${problem}` };
    txs.push(tx);
    total += tx.amount;
  }
  if (!txs.length) return { error: 'Dodaj co najmniej jedną pozycję z kwotą.' };
  return { txs, total, grp };
}

/** Removes a whole refill. Returns how many entries were removed. */
export function undoRefill(state, grp) {
  const before = state.transactions.length;
  state.transactions = state.transactions.filter((t) => t.grp !== grp);
  return before - state.transactions.length;
}
