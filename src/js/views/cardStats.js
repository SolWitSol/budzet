import { h, select, toast } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { formatDate } from '../core/dates.js';
import { CARDS, CARD_NONE, CARD_NONE_LABEL } from '../core/model.js';
import { periodKeys, periodKey, periodLabel, periodDays, reportDay, periodReport, assignCard } from '../core/report.js';
import { update } from '../store.js';
import { section } from './common.js';

// Report counted from the 10th to the 9th: what to transfer to each rotating card, and what is still unexplained.
// Only a memo: the money is already counted on the virtual accounts / in "Poza budżetem".

export function cardStatsSection({ state, ui, rerender, today }) {
  const keys = periodKeys(state, today);
  const day = reportDay(state);
  const key = keys.includes(ui.stats.cardPeriod) ? ui.stats.cardPeriod : periodKey(today, day);
  const report = periodReport(state, key);
  const assign = (id, card, note = '') => {
    let ok = false;
    update((s) => { ok = assignCard(s, id, card, note); });
    toast(!ok ? 'Podaj opis wydatku poza budżetem.' : card === CARD_NONE ? `Oznaczono: ${CARD_NONE_LABEL.toLowerCase()}.` : `Przypisano do karty: ${card}.`, ok ? 'success' : 'error');
  };
  // "Poza budżetem" needs a description: ask for it right in the row when the entry has none.
  const askOutside = (row, tx) => {
    if (tx.note) { assign(tx.id, CARD_NONE); return; }
    const input = h('input', { type: 'text', class: 'unx__note', maxlength: 200, placeholder: 'Opis (obowiązkowy)', 'aria-label': 'Opis wydatku poza budżetem', required: true, 'aria-required': 'true' });
    const save = () => { if (!input.value.trim()) { input.focus(); toast('Podaj opis wydatku poza budżetem.', 'error'); return; } assign(tx.id, CARD_NONE, input.value); };
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); save(); } });
    row.querySelector('.unx__btns').replaceChildren(input, h('button', { type: 'button', class: 'btn btn--small btn--primary', 'data-assign-save': CARD_NONE, onclick: save }, 'Zapisz'));
    input.focus();
  };
  return section(`Raport rotacyjnych (${periodDays(day)})`,
    h('div', { class: 'filters' }, h('label', { for: 'cards-period' }, 'Okres'),
      select(keys.map((k) => [k, periodLabel(k, day)]), key, { id: 'cards-period', onchange: (e) => { ui.stats.cardPeriod = e.target.value; rerender(); } })),
    h('p', { class: 'muted' }, 'Tyle wydano kartą rotacyjną z kont wirtualnych i „Poza budżetem”. Przelej tę kwotę z kont wirtualnych na konto rotacyjne.'),
    h('div', { class: 'cardstats', id: 'card-stats' }, report.cards.map((d) => h('div', { class: 'cardstats__card', 'data-card': d.card },
      h('div', { class: 'cardstats__head' }, h('strong', {}, `Rotacyjne ${d.card}`), h('strong', { class: 'cardstats__total', 'data-cents': d.total }, formatMoney(d.total))),
      d.rows.length ? h('ul', { class: 'cardstats__list' }, d.rows.map((r) => h('li', {}, h('span', {}, r.label), h('span', {}, formatMoney(r.value))))) : h('p', { class: 'muted' }, 'Brak wydatków z tej karty.')))),
    h('div', { class: `cardstats__card cardstats__unexplained${report.unexplained.length ? ' is-open' : ''}`, id: 'unexplained' },
      h('div', { class: 'cardstats__head' }, h('strong', {}, 'Wydano, ale nie wiadomo skąd'), h('strong', { 'data-cents': report.unexplainedTotal }, formatMoney(report.unexplainedTotal))),
      report.unexplained.length
        ? h('div', {}, h('p', { class: 'muted' }, 'Wydatki bez oznaczenia, czy zapłacono kartą rotacyjną. Wybierz kartę albo „Poza budżetem” (wymaga opisu), a wpis zniknie z tej listy.'),
          h('ul', { class: 'unx' }, report.unexplained.map((r) => h('li', { class: 'unx__row', 'data-tx': r.tx.id },
            h('div', { class: 'unx__what' }, h('span', {}, `${formatDate(r.tx.date)} · ${r.label}${r.tx.note ? ` · ${r.tx.note}` : ''}`), h('strong', {}, formatMoney(r.tx.amount))),
            h('div', { class: 'unx__btns', role: 'group', 'aria-label': 'Czym zapłacono' },
              ...CARDS.map((c) => h('button', { type: 'button', class: 'btn btn--small', 'data-assign': c, onclick: () => assign(r.tx.id, c) }, `💳 ${c}`)),
              h('button', { type: 'button', class: 'btn btn--small', 'data-assign': CARD_NONE, onclick: (ev) => askOutside(ev.currentTarget.closest('.unx__row'), r.tx) }, CARD_NONE_LABEL))))))
        : h('p', { class: 'muted' }, 'Wszystko wyjaśnione.')));
}
