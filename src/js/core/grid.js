import { monthKey } from './dates.js';
import { newId, cleanTransaction, validateTransaction } from './model.js';

// Spreadsheet-style editing: one cell = the total of one kind of entry for one month and one target.

/** kind: 'income' (target = person), 'deposit' | 'spend' (target = account id), 'expense' (target = category id). */
export function cellEntries(state, month, kind, target) {
  return state.transactions.filter((t) => t.type === kind && monthKey(t.date) === month
    && (kind === 'income' ? t.person === target : kind === 'expense' ? t.categoryId === target : t.accountId === target));
}

export function cellValue(state, month, kind, target) {
  return cellEntries(state, month, kind, target).reduce((s, t) => s + t.amount, 0);
}

/** Date for an entry typed into the sheet: today in the current month (so it counts "now"), otherwise the 1st. */
export function gridDate(month, today) {
  return monthKey(today) === month ? today : `${month}-01`;
}

/**
 * Sets a cell to `cents` (null or 0 clears it). Mutates `state`.
 * A cell made of several dated entries is not overwritten – those are edited in the entry list.
 * Returns null on success or a Polish error message.
 */
export function applyCellEdit(state, { month, kind, target, cents, today }) {
  const entries = cellEntries(state, month, kind, target);
  const current = entries.reduce((s, t) => s + t.amount, 0);
  if ((cents ?? 0) === current) return null;
  if (entries.length > 1) return 'Ta komórka składa się z kilku wpisów – zmień je w zakładce „Wpisy”.';
  if (cents !== null && (!Number.isSafeInteger(cents) || cents < 0)) return 'Kwota nie może być ujemna.';
  if (!cents) {
    state.transactions = state.transactions.filter((t) => t !== entries[0]);
    return null;
  }
  const base = entries[0] || { id: newId('tx'), date: gridDate(month, today), note: '' };
  const tx = cleanTransaction({
    ...base, type: kind, amount: cents,
    person: kind === 'income' ? target : undefined,
    accountId: kind === 'deposit' || kind === 'spend' ? target : undefined,
    categoryId: kind === 'expense' ? target : undefined,
  });
  const err = validateTransaction(tx, state);
  if (err) return err;
  if (entries[0]) state.transactions = state.transactions.map((t) => (t === entries[0] ? tx : t));
  else state.transactions.push(tx);
  return null;
}
