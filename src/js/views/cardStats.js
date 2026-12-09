import { h, select, toast } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { formatDate } from '../core/dates.js';
import { CARDS, CARD_NONE } from '../core/model.js';
import { periodKeys, periodKey, periodLabel, periodReport, assignCard } from '../core/report.js';
import { update } from '../store.js';
import { section } from './common.js';

// Report counted from the 10th to the 9th: what to transfer to each rotating card, and what is still unexplained.
// Only a memo: the money is already counted on the virtual accounts / in "Poza budżetem".

export function cardStatsSection({ state, ui, rerender, today }) {
  const keys = periodKeys(state, today);
  const key = keys.includes(ui.stats.cardPeriod) ? ui.stats.cardPeriod : periodKey(today);
  const report = periodReport(state, key);
  const assign = (id, card) => { update((s) => { assignCard(s, id, card); }); toast(card === CARD_NONE ? 'Oznaczono: nie z karty.' : `Przypisano do karty: ${card}.`, 'success'); };
  return section('Raport rotacyjnych (od 10. do 9.)',
    h('div', { class: 'filters' }, h('label', { for: 'cards-period' }, 'Okres'),
      select(keys.map((k) => [k, periodLabel(k)]), key, { id: 'cards-period', onchange: (e) => { ui.stats.cardPeriod = e.target.value; rerender(); } })),
    h('p', { class: 'muted' }, 'Tyle wydano kartą rotacyjną z kont wirtualnych i „Poza budżetem”. Przelej tę kwotę z kont wirtualnych na konto rotacyjne.'),
    h('div', { class: 'cardstats', id: 'card-stats' }, report.cards.map((d) => h('div', { class: 'cardstats__card', 'data-card': d.card },
      h('div', { class: 'cardstats__head' }, h('strong', {}, `Rotacyjne ${d.card}`), h('strong', { class: 'cardstats__total', 'data-cents': d.total }, formatMoney(d.total))),
      d.rows.length ? h('ul', { class: 'cardstats__list' }, d.rows.map((r) => h('li', {}, h('span', {}, r.label), h('span', {}, formatMoney(r.value))))) : h('p', { class: 'muted' }, 'Brak wydatków z tej karty.')))),
    h('div', { class: `cardstats__card cardstats__unexplained${report.unexplained.length ? ' is-open' : ''}`, id: 'unexplained' },
      h('div', { class: 'cardstats__head' }, h('strong', {}, 'Wydano, ale nie wiadomo skąd'), h('strong', { 'data-cents': report.unexplainedTotal }, formatMoney(report.unexplainedTotal))),
      report.unexplained.length
        ? h('div', {}, h('p', { class: 'muted' }, 'Wydatki bez oznaczenia, czy zapłacono kartą rotacyjną. Wybierz kartę albo „Nie z karty”, a wpis zniknie z tej listy.'),
          h('ul', { class: 'unx' }, report.unexplained.map((r) => h('li', { class: 'unx__row', 'data-tx': r.tx.id },
            h('div', { class: 'unx__what' }, h('span', {}, `${formatDate(r.tx.date)} · ${r.label}${r.tx.note ? ` · ${r.tx.note}` : ''}`), h('strong', {}, formatMoney(r.tx.amount))),
            h('div', { class: 'unx__btns', role: 'group', 'aria-label': 'Czym zapłacono' },
              ...CARDS.map((c) => h('button', { type: 'button', class: 'btn btn--small', 'data-assign': c, onclick: () => assign(r.tx.id, c) }, `💳 ${c}`)),
              h('button', { type: 'button', class: 'btn btn--small', 'data-assign': CARD_NONE, onclick: () => assign(r.tx.id, CARD_NONE) }, 'Nie z karty'))))))
        : h('p', { class: 'muted' }, 'Wszystko wyjaśnione.')));
}
