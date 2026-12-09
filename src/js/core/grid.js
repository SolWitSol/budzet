import { monthKey } from './dates.js';

// Read-only year sheet: one cell = the total of one kind of entry for one month and one target.

/** kind: 'income' (target = person), 'deposit' | 'spend' (target = account id), 'expense' (target = category id). */
export function cellEntries(state, month, kind, target) {
  return state.transactions.filter((t) => t.type === kind && monthKey(t.date) === month
    && (kind === 'income' ? t.person === target : kind === 'expense' ? t.categoryId === target : t.accountId === target));
}

export function cellValue(state, month, kind, target) {
  return cellEntries(state, month, kind, target).reduce((s, t) => s + t.amount, 0);
}
