import { monthKey } from './dates.js';
import { formatMoney } from './money.js';
import { accountStatus, accountBalances } from './calc.js';
import { dueItems } from './subs.js';
import { accountUsage } from './model.js';

/**
 * Things worth a phone notification today: fixed costs that are due (an amount entered, not yet marked paid) and accounts whose
 * balance fell to / below their alarm threshold. `key` makes a notification fire once per day for the same situation.
 */
export function pendingAlerts(state, today) {
  const out = [];
  const due = dueItems(state, monthKey(today));
  if (due.length) {
    const sum = due.reduce((s, x) => s + x.amount, 0);
    out.push({ key: `due|${today}`, tag: 'due', title: 'Opłaty do zapłaty', body: `${due.length} ${due.length === 1 ? 'pozycja' : 'pozycji'} na ${formatMoney(sum)}: ${due.slice(0, 3).map((x) => x.label).join(', ')}${due.length > 3 ? '…' : ''}` });
  }
  const balances = accountBalances(state, today);
  for (const a of state.accounts) {
    if (a.deleted || a.archived || (a.opening === 0 && accountUsage(state, a.id) === 0)) continue;
    const bal = balances.get(a.id);
    const status = accountStatus(bal, a.threshold);
    if (status === 'ok') continue;
    out.push({ key: `bal|${a.id}|${status}|${today}`, tag: `bal-${a.id}`, title: status === 'negative' ? `Konto „${a.name}” na minusie` : `Konto „${a.name}” – mało pieniędzy`, body: `Saldo: ${formatMoney(bal)}${a.threshold ? ` (próg ostrzeżenia ${formatMoney(a.threshold)})` : ''}` });
  }
  return out;
}
