import { monthKey, addMonths } from './dates.js';
import { validateTransaction, cleanTransaction } from './model.js';

// Standing monthly entries ("powtarzaj co miesiąc"). A recurring item is created together with its first entry;
// afterwards the app adds one entry per month on the chosen day (1–28). The entry id is derived from the item
// and the month, so two phones creating the same entry produce one entry after syncing.

const MAX_CATCH_UP = 12;

export const recurringTxId = (recurringId, month) => `${recurringId}@${month}`;

/** Recurring item that repeats `tx` every month (the first entry, dated `tx.date`, is already saved). */
export function makeRecurring(tx, id) {
  const { id: _txId, date, at: _at, ...rest } = cleanTransaction(tx);
  return { ...rest, id, day: Math.min(28, Number(date.slice(8, 10))), lastMonth: monthKey(date), active: true };
}

/** Entries that should exist by `today` but were not created yet, plus the items to advance. */
export function dueRecurring(state, today, nowMs = Date.now()) {
  const thisMonth = monthKey(today);
  const day = Number(today.slice(8, 10));
  const existing = new Set(state.transactions.map((t) => t.id));
  const txs = [];
  const advance = new Map(); // recurring id -> { lastMonth, active }
  for (const r of state.recurring) {
    if (!r.active) continue;
    let last = r.lastMonth;
    let active = true;
    for (let i = 0; i < MAX_CATCH_UP; i += 1) {
      const next = addMonths(last, 1);
      if (next > thisMonth || (next === thisMonth && r.day > day)) break;
      last = next;
      const date = `${next}-${String(r.day).padStart(2, '0')}`;
      const { id: _id, day: _d, lastMonth: _l, active: _a, ...fields } = r;
      const tx = cleanTransaction({ ...fields, id: recurringTxId(r.id, next), date, at: nowMs });
      if (validateTransaction(tx, state)) { active = false; break; } // account/category was removed
      if (!existing.has(tx.id)) txs.push(tx);
    }
    // Skipped far-behind months: jump to the latest month so catch-up never floods the list.
    if (last !== r.lastMonth || !active) advance.set(r.id, { lastMonth: last, active });
  }
  return { txs, advance };
}

/** Applies `dueRecurring` to a state draft. Returns how many entries were added. */
export function applyRecurring(state, today, nowMs = Date.now()) {
  const { txs, advance } = dueRecurring(state, today, nowMs);
  state.transactions.push(...txs);
  for (const r of state.recurring) {
    const a = advance.get(r.id);
    if (a) Object.assign(r, a);
  }
  return txs.length;
}

export function describeRecurring(state, r) {
  const name = (list, id) => state[list].find((x) => x.id === id)?.name ?? '?';
  const subName = (list, id) => { const n = r.subId ? state[list].find((x) => x.id === id)?.subs?.find((x) => x.id === r.subId)?.name : null; return n ? ` › ${n}` : ''; };
  if (r.type === 'expense') return `${name('categories', r.categoryId)}${subName('categories', r.categoryId)}`;
  if (r.type === 'income') return `Przychód ${r.person}`;
  return `${r.type === 'deposit' ? 'Wpłata → ' : ''}${name('accounts', r.accountId)}${r.type === 'spend' ? subName('accounts', r.accountId) : ''}`;
}
