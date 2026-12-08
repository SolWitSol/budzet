import { h, select } from '../ui/dom.js';
import { formatMoney, formatPercent } from '../core/money.js';
import { MONTH_NAMES, monthIndex } from '../core/dates.js';
import { availableYears } from '../core/calc.js';
import { yearSummary } from '../core/summary.js';
import { section, kpi } from './common.js';

const LEVEL = { good: ['✓', 'Dobrze'], warn: ['⚠', 'Uwaga'], bad: ['⛔', 'Problem'], info: ['ℹ', 'Informacja'] };

export function renderSummary(ctx) {
  const { state, ui, rerender, today } = ctx;
  const years = availableYears(state, Number(today.slice(0, 4)));
  if (!ui.summary.year) {
    // In January the previous year is the interesting one.
    const prev = Number(today.slice(0, 4)) - 1;
    ui.summary.year = today.slice(5, 7) === '01' && years.includes(prev) ? prev : years[0];
  }
  const r = yearSummary(state, ui.summary.year, today);

  return h('div', { class: 'stack' },
    h('div', { class: 'filters no-print' }, h('label', { for: 'summary-year' }, 'Rok'),
      select(years.map((y) => [String(y), String(y)]), String(ui.summary.year), { id: 'summary-year', onchange: (e) => { ui.summary.year = Number(e.target.value); rerender(); } }),
      h('button', { type: 'button', class: 'btn', onclick: () => window.print() }, 'Drukuj / zapisz PDF')),
    section(`Podsumowanie roku ${r.year}${r.isComplete ? '' : ' (wstępne)'}`,
      r.kpis ? h('div', { class: 'kpi-grid' },
        kpi('Przychody', r.totals.income),
        kpi('Wydatki z budżetu', r.totals.outflow, { hint: 'wpłaty na konta + stałe' }),
        kpi('Faktycznie wydane', r.totals.spending, { hint: 'stałe + zakupy z kont wirtualnych' }),
        kpi('Zostało', r.totals.left, { hint: r.kpis.savingsRate !== null ? `${formatPercent(r.kpis.savingsRate)} przychodów` : null }),
        kpi('Średni przychód / mies.', r.kpis.avgIncome, { hint: `z ${r.kpis.months} mies. z wpisami` }),
        kpi('Średnie wydatki / mies.', r.kpis.avgOutflow),
        kpi('Kredyty ogółem', r.totals.loans)) : null,
      h('h3', { class: 'subhead' }, 'Wnioski'),
      h('ul', { class: 'insights', id: 'insights' }, r.insights.map((i) => h('li', { class: `insight insight--${i.level}` },
        h('span', { class: 'insight__icon', 'aria-hidden': 'true' }, LEVEL[i.level][0]),
        h('span', { class: 'sr-only' }, `${LEVEL[i.level][1]}: `),
        h('span', {}, i.text)))),
      r.topExpenses.length ? [h('h3', { class: 'subhead' }, 'Największe wydatki'),
        h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Pozycja'), h('th', { scope: 'col' }, 'Rodzaj'), h('th', { scope: 'col', class: 'num' }, 'Kwota'), h('th', { scope: 'col', class: 'num' }, 'Udział'))),
          h('tbody', {}, r.topExpenses.map((x) => h('tr', {}, h('td', {}, x.name), h('td', {}, x.kind), h('td', { class: 'num' }, formatMoney(x.value)), h('td', { class: 'num' }, formatPercent(x.share)))))))] : null,
      r.kpis ? [h('h3', { class: 'subhead' }, 'Miesiąc po miesiącu'), monthTable(r)] : null),
    h('p', { class: 'muted' }, 'Wnioski są wyliczane według stałych reguł (porównania, średnie, progi) – bez sztucznej inteligencji.'));
}

function monthTable(r) {
  const rows = r.months.filter((m) => m.income > 0 || m.outflow > 0);
  return h('div', { class: 'table-wrap' }, h('table', { class: 'table table--compact', id: 'summary-months' },
    h('thead', {}, h('tr', {}, ['Miesiąc', 'Przychody', 'Wydatki', 'Zostało', 'Raty'].map((c, i) => h('th', { scope: 'col', class: i ? 'num' : '' }, c)))),
    h('tbody', {}, rows.map((m) => h('tr', {},
      h('th', { scope: 'row' }, MONTH_NAMES[monthIndex(m.month)]),
      h('td', { class: 'num' }, formatMoney(m.income)),
      h('td', { class: 'num' }, formatMoney(m.outflow)),
      h('td', { class: `num${m.left < 0 ? ' is-neg' : ''}` }, formatMoney(m.left)),
      h('td', { class: 'num' }, formatMoney(m.loans)))))));
}
