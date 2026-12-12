import { toast, confirmDialog } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { update, getState } from '../store.js';
import { planPoolSync, applyPoolSync } from '../core/poolSync.js';

/** After a new transfer that moves money between bank balances: offers to update them (OKO / ING / ŻR) so "Razem" stays right. */
export async function offerPoolSync(tx) {
  const plan = planPoolSync(getState(), tx);
  if (!plan.length) return;
  const lines = plan.map((p) => `${p.label}: ${formatMoney(p.from)} → ${formatMoney(p.to)}`).join('; ');
  const ok = await confirmDialog(`Ten przelew przenosi pieniądze między saldami banków. Zaktualizować w „Salda i waluty” – ${lines}? „Razem do dyspozycji” zostanie wtedy bez zmian.`, 'Zaktualizuj salda', 'primary');
  if (!ok) return;
  update((s) => { applyPoolSync(s, tx); });
  toast('Zaktualizowano salda banków.', 'success');
}
