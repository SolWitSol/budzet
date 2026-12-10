import { h } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { monthKey, monthLabel, addMonths } from '../core/dates.js';
import { monthStats } from '../core/calc.js';
import { update } from '../store.js';
import { paidItems, isPaid, setPaid, unpaidCount, obligations } from '../core/subs.js';
import { paidDot } from './common.js';

// "Stałe wydatki": for every fixed expense (a sub-category, or a category without any) one tap marks it as paid this month.

export function renderFixed(ctx) {
  const { state, ui, today, rerender } = ctx;
  if (!ui.fixed) ui.fixed = { month: monthKey(today) };
  const month = ui.fixed.month;
  const stats = monthStats(state, month);
  const items = paidItems(state);
  const unpaid = unpaidCount(state, month);
  const owed = obligations(state, month).length;
  const go = (delta) => { ui.fixed.month = addMonths(month, delta); rerender(); };

  const byCategory = new Map();
  for (const it of items) byCategory.set(it.categoryId, [...(byCategory.get(it.categoryId) || []), it]);

  return h('div', { class: 'stack' },
    h('section', { class: 'card' },
      h('div', { class: 'month-nav' },
        h('button', { type: 'button', class: 'btn btn--icon', 'aria-label': 'Poprzedni miesiąc', onclick: () => go(-1) }, '‹'),
        h('strong', { id: 'fixed-month' }, monthLabel(month)),
        h('button', { type: 'button', class: 'btn btn--icon', 'aria-label': 'Następny miesiąc', onclick: () => go(1) }, '›')),
      h('p', { class: `fixed-summary ${unpaid ? 'is-unpaid' : 'is-paid'}`, id: 'fixed-summary', role: 'status' },
        paidDot(unpaid === 0), unpaid ? `Niezapłacone: ${unpaid} z ${owed}` : owed ? 'Wszystko zapłacone' : items.length ? 'Brak wpisów do zapłaty w tym miesiącu' : 'Brak stałych wydatków do śledzenia')),
    [...byCategory.values()].map((list) => {
      const cat = list[0].category;
      return h('section', { class: 'card', style: `--tc:${cat.color}` },
        h('h2', { class: 'card__title' }, cat.name),
        h('ul', { class: 'paid-list' }, list.map((it) => {
          const paid = isPaid(state, month, it.categoryId, it.subId);
          const spent = stats.bySub.get(`${it.categoryId}/${it.subId}`) || 0;
          const idle = !paid && !spent; // no entry this month: nothing is owed, so it is neither red nor counted
          return h('li', {}, h('button', {
            type: 'button', class: `paid-row ${paid ? 'is-paid' : idle ? 'is-idle' : 'is-unpaid'}`, 'data-item': `${it.categoryId}/${it.subId}`, 'aria-pressed': paid ? 'true' : 'false',
            onclick: () => update((x) => setPaid(x, month, it.categoryId, it.subId, !paid)),
          },
          paidDot(paid, idle),
          h('span', { class: 'paid-row__name' }, it.subId ? cat.subs.find((x) => x.id === it.subId).name : cat.name),
          h('span', { class: 'paid-row__amount' }, spent ? formatMoney(spent) : '–'),
          h('span', { class: 'paid-row__state' }, paid ? 'Zapłacone' : idle ? 'Brak wpisu' : 'Niezapłacone')));
        })));
    }),
    h('p', { class: 'muted' }, 'Stuknij wiersz, żeby zmienić. Status zmieniasz tylko sam, jednym stuknięciem – dodanie lub powtórzenie wpisu go nie rusza (nowy wpis jest niezapłacony, chyba że przy dodawaniu wybierzesz „Tak”). Które kategorie są śledzone, ustawisz w „Konta i kategorie”.'));
}
