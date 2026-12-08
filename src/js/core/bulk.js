import { parseAmount } from './money.js';
import { isValidDate } from './dates.js';
import { newId, cleanTransaction, validateTransaction } from './model.js';

/**
 * Turns the quick-entry form (one amount field per income source, category and account) into transactions.
 * rows: [{ key, kind: 'income'|'expense'|'deposit'|'spend', target, text }]. Empty fields are skipped.
 * Returns { txs, errors } where errors maps row key (or 'date') to a Polish message. Nothing is valid if errors exist.
 */
export function buildBulkTransactions(state, { date, note = '', rows }) {
  const errors = {};
  const txs = [];
  if (!isValidDate(date)) errors.date = 'Podaj prawidłową datę.';
  for (const row of rows) {
    const parsed = parseAmount(row.text);
    if (!parsed.ok) { errors[row.key] = parsed.error; continue; }
    if (!parsed.value) continue; // empty or 0
    const tx = cleanTransaction({
      id: newId('tx'), type: row.kind, date, amount: parsed.value, note,
      person: row.kind === 'income' ? row.target : undefined,
      accountId: row.kind === 'deposit' || row.kind === 'spend' ? row.target : undefined,
      categoryId: row.kind === 'expense' ? row.target : undefined,
    });
    if (!errors.date) {
      const err = validateTransaction(tx, state);
      if (err) { errors[row.key] = err; continue; }
    }
    txs.push(tx);
  }
  return { txs: Object.keys(errors).length ? [] : txs, errors };
}

/** Effect of the typed (not yet saved) amounts on the money left to distribute. */
export function pendingDelta(rows) {
  let delta = 0;
  for (const row of rows) {
    const p = parseAmount(row.text);
    if (!p.ok || !p.value) continue;
    if (row.kind === 'income') delta += p.value;
    else if (row.kind === 'expense' || row.kind === 'deposit') delta -= p.value;
  }
  return delta;
}
