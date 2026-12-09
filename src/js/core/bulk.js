import { parseAmount } from './money.js';
import { isValidDate } from './dates.js';
import { newId, cleanTransaction, validateTransaction, SET_BALANCE, ROTATING_TARGETS } from './model.js';

/**
 * Turns the quick-entry form (one amount field per income source, category and account) into transactions.
 * rows: [{ key, kind: 'income'|'expense'|'deposit'|'spend', target, subId?, text }]. Empty fields are skipped.
 * Returns { txs, errors } where errors maps row key (or 'date') to a Polish message. Nothing is valid if errors exist.
 */
export function buildBulkTransactions(state, { date, note = '', rows, by = null, now = Date.now() }) {
  const errors = {};
  const txs = [];
  if (!isValidDate(date)) errors.date = 'Podaj prawidłową datę.';
  for (const row of rows) {
    const parsed = parseAmount(row.text);
    if (!parsed.ok) { errors[row.key] = parsed.error; continue; }
    if (!parsed.value) continue; // empty or 0
    const tx = cleanTransaction({
      id: newId('tx'), type: row.kind, date, amount: parsed.value, note, by, at: now,
      person: row.kind === 'income' ? row.target : undefined,
      accountId: row.kind === 'deposit' || row.kind === 'spend' ? row.target : undefined,
      categoryId: row.kind === 'expense' ? row.target : undefined,
      subId: row.subId || undefined,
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

/**
 * Balance settings for many accounts at once. Empty fields leave the account alone;
 * an existing setting on the same day for that account is replaced (not duplicated).
 * Mutates `state` only when there are no errors. Returns { count, errors }.
 */
export function applyBalanceSettings(state, { date, rows }) {
  const errors = {};
  if (!isValidDate(date)) errors.date = 'Podaj prawidłową datę.';
  const changes = [];
  for (const row of rows) {
    const parsed = parseAmount(row.text, { allowNegative: true });
    if (!parsed.ok) { errors[row.accountId] = parsed.error; continue; }
    if (parsed.value === null) continue;
    if (!state.accounts.some((a) => a.id === row.accountId) && !Object.hasOwn(ROTATING_TARGETS, row.accountId)) { errors[row.accountId] = 'Nieznane konto.'; continue; }
    changes.push({ accountId: row.accountId, amount: parsed.value });
  }
  if (Object.keys(errors).length) return { count: 0, errors };
  for (const c of changes) {
    state.transactions = state.transactions.filter((t) => !(t.type === SET_BALANCE && t.accountId === c.accountId && t.date === date));
    state.transactions.push({ id: newId('bal'), type: SET_BALANCE, date, amount: c.amount, note: '', accountId: c.accountId });
  }
  return { count: changes.length, errors };
}

/** Fresh start: removes all entries and bank balances, keeps accounts (opening 0), categories and rates. */
export function clearHistory(state) {
  state.transactions = [];
  state.snapshots = [];
  for (const a of state.accounts) a.opening = 0;
}
