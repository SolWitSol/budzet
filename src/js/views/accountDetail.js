import { h } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { formatDate, todayISO } from '../core/dates.js';
import { SET_BALANCE, ROTATING_TARGETS, targetInfo } from '../core/model.js';
import { accountBalances, rotatingBalance } from '../core/calc.js';
import { accountIcon } from '../ui/icons.js';
import { section, emptyState } from './common.js';

// "Konta" → tap an account → every entry that touched it.

const TYPE_LABEL = { deposit: 'Wpłata', spend: 'Wydatek', transfer: 'Przelew', expense: 'Wydatek (poza budżetem)', [SET_BALANCE]: 'Ustawienie salda' };

/** Entries of one account (or special / rotating target), newest first, each with its effect on that account. */
export function accountHistory(state, id) {
  const card = ROTATING_TARGETS[id]?.card;
  const rows = [];
  for (const t of state.transactions) {
    let effect = null; // signed grosze for the account; null = not a movement (balance setting)
    let included = false;
    if (t.accountId === id && t.type === 'deposit') { effect = t.amount; included = true; } else if (t.accountId === id && t.type === 'spend') { effect = -t.amount; included = true; } else if (t.accountId === id && t.type === SET_BALANCE) { included = true; } else if (t.type === 'transfer' && t.accountId === id) { effect = -t.amount; included = true; } else if (t.type === 'transfer' && t.toAccountId === id) { effect = t.amount; included = true; } else if (card && t.card === card && (t.type === 'spend' || t.type === 'expense')) { effect = -t.amount; included = true; }
    if (included) rows.push({ tx: t, effect, viaCard: Boolean(card && t.card === card && t.accountId !== id) });
  }
  return rows.sort((a, b) => b.tx.date.localeCompare(a.tx.date) || b.tx.id.localeCompare(a.tx.id));
}

function describe(state, { tx, viaCard }) {
  const sub = (list, pid, sid) => (sid ? ` › ${list.find((x) => x.id === pid)?.subs?.find((x) => x.id === sid)?.name ?? ''}` : '');
  const parts = [];
  if (viaCard) {
    parts.push(tx.type === 'spend' ? `Zapłacono kartą 💳 · z konta ${targetInfo(state, tx.accountId).name}${sub(state.accounts, tx.accountId, tx.subId)}` : `Zapłacono kartą 💳 · ${state.categories.find((c) => c.id === tx.categoryId)?.name ?? '?'}`);
  } else if (tx.type === 'transfer') parts.push(`${targetInfo(state, tx.accountId).name} → ${targetInfo(state, tx.toAccountId).name}`);
  else {
    parts.push(TYPE_LABEL[tx.type]);
    if (tx.type === 'spend') parts.push(sub(state.accounts, tx.accountId, tx.subId).replace(' › ', ''));
    if (tx.type === 'spend' && tx.card && tx.card !== 'none') parts.push(`💳 ${tx.card}`);
  }
  if (tx.note) parts.push(tx.note);
  return parts.filter(Boolean).join(' · ');
}

export function accountDetail(ctx, id) {
  const { state, ui, rerender } = ctx;
  const info = targetInfo(state, id);
  const real = state.accounts.find((a) => a.id === id);
  const rot = ROTATING_TARGETS[id];
  const rows = accountHistory(state, id);
  const balance = real ? accountBalances(state, todayISO()).get(id) : rot ? rotatingBalance(state, rot.card, todayISO()) : rows.reduce((s, r) => s + (r.effect || 0), 0);
  const balanceLabel = real || rot ? 'Saldo teraz' : 'Odłożono łącznie';
  return h('div', { class: 'stack' },
    h('button', { type: 'button', class: 'btn btn--small', id: 'account-back', onclick: () => { ui.accountId = null; rerender(); } }, '‹ Wszystkie konta'),
    h('section', { class: 'card card--hero', style: `--ac:${info.color}` },
      h('div', { class: 'hero' }, h('span', { class: 'hero__label' }, accountIcon(real || { id, name: info.name, color: info.color }), ` ${info.name} · ${balanceLabel}`),
        h('span', { class: `hero__value${balance < 0 ? ' is-neg' : ''}`, id: 'account-balance', 'data-cents': balance }, formatMoney(balance))),
      real && real.opening ? h('p', { class: 'muted' }, `Saldo początkowe: ${formatMoney(real.opening)}`) : null,
      rot ? h('p', { class: 'muted' }, 'Pula + wpłaty − zapłacone kartą w tym miesiącu. Pulę ustawisz w „Ustaw salda kont”.') : null),
    section(`Historia (${rows.length})`,
      rows.length ? h('ul', { class: 'plain-list account-history', id: 'account-history' }, rows.map((r) => h('li', { class: 'account-history__row', 'data-tx': r.tx.id },
        h('span', { class: 'account-history__date' }, formatDate(r.tx.date)),
        h('span', { class: 'account-history__what' }, describe(state, r)),
        h('strong', { class: `account-history__amount${r.effect > 0 ? ' is-pos' : r.effect < 0 ? ' is-neg' : ''}`, 'data-cents': r.effect ?? r.tx.amount }, r.effect === null ? `= ${formatMoney(r.tx.amount)}` : `${r.effect > 0 ? '+' : '−'}${formatMoney(Math.abs(r.effect))}`))))
        : emptyState('Na tym koncie nie było jeszcze żadnych wpisów.')));
}
