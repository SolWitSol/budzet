import { h, select } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { periodKeys, periodKey, periodLabel, periodDays, reportDay, virtualSpendReport } from '../core/report.js';
import { section } from './common.js';

// How much was spent from each virtual account in a report period: the amount to move by hand from the savings
// (where the money physically lies) to the rotating account. Only a memo – the purchases are already in the statistics.

export function periodSpendSection({ state, ui, rerender, today }) {
  const day = reportDay(state);
  const keys = periodKeys(state, today);
  const key = keys.includes(ui.stats.cardPeriod) ? ui.stats.cardPeriod : periodKey(today, day);
  const rep = virtualSpendReport(state, key);
  return section(`Wydane z kont wirtualnych w okresie (${periodDays(day)})`,
    h('div', { class: 'filters' }, h('label', { for: 'va-period' }, 'Okres'),
      select(keys.map((k) => [k, periodLabel(k, day)]), key, { id: 'va-period', onchange: (e) => { ui.stats.cardPeriod = e.target.value; rerender(); } })),
    h('p', { class: 'muted' }, 'Tyle wydano z każdego konta wirtualnego. To kwota do przeniesienia na konto rotacyjne przy rozliczeniu: z oszczędności (konta na OKO) albo z konta Adam ING (konta na ING). Dzień początku okresu zmienisz w Ustawieniach.'),
    rep.accounts.length ? h('div', { class: 'cardstats', id: 'virtual-spend' },
      rep.accounts.map((a) => h('div', { class: 'cardstats__card', 'data-va': a.id },
        h('div', { class: 'cardstats__head' },
          h('span', { class: 'va__name' }, h('span', { class: 'acc-card__dot', style: `background:${a.color};color:${a.color}`, 'aria-hidden': 'true' }), h('strong', {}, a.name), h('small', { class: 'muted' }, a.location === 'ing' ? ' na ING' : ' na OKO')),
          h('strong', { class: 'cardstats__total', 'data-cents': a.total }, formatMoney(a.total))),
        a.rows.length > 1 || a.rows[0]?.label ? h('ul', { class: 'cardstats__list' }, a.rows.map((r) => h('li', {}, h('span', {}, r.label || 'bez podkategorii'), h('span', {}, formatMoney(r.value))))) : null)),
      h('div', { class: 'cardstats__card va__sum' },
        h('div', { class: 'cardstats__head' }, h('strong', {}, 'Razem z kont na OKO (z oszczędności)'), h('strong', { id: 'va-total-oko', 'data-cents': rep.totalOko }, formatMoney(rep.totalOko))),
        rep.totalIng ? h('div', { class: 'cardstats__head' }, h('strong', {}, 'Razem z kont na ING (z konta Adam ING)'), h('strong', { id: 'va-total-ing', 'data-cents': rep.totalIng }, formatMoney(rep.totalIng))) : null))
      : h('p', { class: 'muted', id: 'virtual-spend-empty' }, 'W tym okresie nie wydano nic z kont wirtualnych.'));
}
