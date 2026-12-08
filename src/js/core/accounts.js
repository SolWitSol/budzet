import { accountBalances } from './calc.js';
import { accountUsage, cleanTransaction, validateTransaction, validateAccountInput, newId } from './model.js';

// Removing and restoring accounts.
//  - An account that was never used (no entries, no opening balance) is removed completely.
//  - An account with history is only marked `deleted`: it disappears from lists and sums, but its entries stay,
//    so statistics and past months keep showing it as "Nazwa (usunięte)". It can be restored.
//  - The balance can be moved to another account first (a normal transfer entry), or left to vanish from the sums.

/** What deleting would do: used by the confirmation window. */
export function deletionPlan(state, accountId, today) {
  const account = state.accounts.find((a) => a.id === accountId && !a.deleted);
  if (!account) return null;
  const balance = accountBalances(state, today).get(accountId) ?? 0;
  const entries = accountUsage(state, accountId);
  return {
    account, balance, entries,
    mode: entries === 0 && account.opening === 0 ? 'remove' : 'hide',
    targets: state.accounts.filter((a) => a.id !== accountId && !a.deleted && !a.archived),
  };
}

/**
 * Deletes an account. `moveTo` = id of the account that receives the balance (omit to let the balance disappear).
 * Mutates `state`. Returns { error } or { mode: 'remove' | 'hide', moved: cents }.
 */
export function deleteAccount(state, accountId, { moveTo = null, today, by = null, now = Date.now() }) {
  const plan = deletionPlan(state, accountId, today);
  if (!plan) return { error: 'Nie znaleziono konta.' };
  let moved = 0;
  if (moveTo && plan.balance !== 0) {
    if (!plan.targets.some((a) => a.id === moveTo)) return { error: 'Wybierz inne konto, na które przenieść saldo.' };
    const from = plan.balance > 0 ? accountId : moveTo;
    const to = plan.balance > 0 ? moveTo : accountId;
    const tx = cleanTransaction({ id: newId('tx'), type: 'transfer', date: today, amount: Math.abs(plan.balance), note: `Usunięcie konta „${plan.account.name}”`, accountId: from, toAccountId: to, by, at: now });
    const problem = validateTransaction(tx, state);
    if (problem) return { error: problem };
    state.transactions.push(tx);
    moved = plan.balance;
  }
  state.recurring = state.recurring.filter((r) => r.accountId !== accountId); // standing entries for it make no sense any more
  if (plan.mode === 'remove') state.accounts = state.accounts.filter((a) => a.id !== accountId);
  else Object.assign(state.accounts.find((a) => a.id === accountId), { deleted: true });
  return { mode: plan.mode, moved };
}

/** Brings a removed account back. Returns an error message or null. */
export function restoreAccount(state, accountId) {
  const account = state.accounts.find((a) => a.id === accountId && a.deleted);
  if (!account) return 'Nie znaleziono usuniętego konta.';
  const problem = validateAccountInput(account, state, accountId);
  if (problem) return problem;
  account.deleted = false;
  return null;
}
