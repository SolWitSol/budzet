import { h, select } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { monthKey, monthsOfYear, lastDayOfMonth, MONTH_SHORT } from '../core/dates.js';
import { yearStats, accountBalances, position, availableYears } from '../core/calc.js';
import { barChart, lineChart, hBarChart } from '../ui/charts.js';
import { section, kpi } from './common.js';

const C = { income: '#22d3ee', outflow: '#f472b6', left: '#a78bfa', savings: '#f472b6', total: '#22d3ee', category: '#818cf8' };

export function renderStats(ctx) {
  const { state, ui, rerender, today } = ctx;
  const years = availableYears(state, Number(today.slice(0, 4)));
  if (!ui.stats.year) ui.stats.year = years[0];
  const year = ui.stats.year;
  const { months, totals } = yearStats(state, year);
  const labels = MONTH_SHORT;
  const nowKey = monthKey(today);
  const keys = monthsOfYear(year);
  const pastOrNow = (k) => k <= nowKey;
  const activeMonths = months.filter((m) => m.income > 0 || m.outflow > 0).length || 1;

  const accountSeries = state.accounts
    .filter((a) => !a.archived || state.transactions.some((t) => t.accountId === a.id || t.toAccountId === a.id))
    .map((a) => ({ name: a.name, color: a.color, values: keys.map((k) => (pastOrNow(k) ? accountBalances(state, lastDayOfMonth(k)).get(a.id) : null)) }));

  const positions = keys.map((k) => (pastOrNow(k) ? position(state, { month: k, useSnapshotRates: true }) : null));
  const posSeries = [
    { name: 'Razem do dyspozycji', color: C.total, values: positions.map((p) => (p && p.hasSnapshot ? p.total : null)) },
    { name: 'Oszczędności', color: C.savings, values: positions.map((p) => (p && p.hasSnapshot ? p.savings : null)) },
  ];

  const expenseItems = [
    ...[...totals.byCategory].map(([id, v]) => ({ label: state.categories.find((c) => c.id === id)?.name ?? '?', value: v, color: C.category })),
    ...[...totals.spendByAccount].map(([id, v]) => { const a = state.accounts.find((x) => x.id === id); return { label: `${a?.name ?? '?'} (konto)`, value: v, color: a?.color ?? C.category }; }),
  ];
  const depositItems = [...totals.depositsByAccount].map(([id, v]) => { const a = state.accounts.find((x) => x.id === id); return { label: a?.name ?? '?', value: v, color: a?.color ?? C.category }; });

  return h('div', { class: 'stack' },
    h('div', { class: 'filters' }, h('label', { for: 'stats-year' }, 'Rok'),
      select(years.map((y) => [String(y), String(y)]), String(year), { id: 'stats-year', onchange: (e) => { ui.stats.year = Number(e.target.value); rerender(); } })),
    section(`Rok ${year} w liczbach`,
      h('div', { class: 'kpi-grid' },
        kpi('Przychody', totals.income, { hint: `Adam ${formatMoney(totals.incomeAdam)} · Ada ${formatMoney(totals.incomeAda)}` }),
        kpi('Wydatki', totals.outflow, { hint: `śr. ${formatMoney(Math.round(totals.outflow / activeMonths))} / mies.` }),
        kpi('Zostało', totals.left),
        kpi('Kredyty ogółem', totals.loans, { hint: 'suma rat z kategorii oznaczonych jako kredyt' }),
        kpi('Wpłaty na konta wirtualne', totals.deposits),
        kpi('Wydane z kont wirtualnych', totals.accountSpend))),
    h('div', { class: 'chart-grid' },
      section(null, barChart({ title: 'Przychody i wydatki w miesiącach', labels, series: [
        { name: 'Przychody', color: C.income, values: months.map((m) => m.income) },
        { name: 'Wydatki', color: C.outflow, values: months.map((m) => m.outflow) }], fmt: formatMoney })),
      section(null, barChart({ title: 'Zostało w miesiącu', labels, series: [{ name: 'Zostało', color: C.left, values: months.map((m) => m.left) }], fmt: formatMoney })),
      section(null, hBarChart({ title: 'Na co idą pieniądze (wydatki stałe i z kont)', items: expenseItems, fmt: formatMoney })),
      section(null, hBarChart({ title: 'Wpłaty na konta wirtualne', items: depositItems, fmt: formatMoney })),
      section(null, lineChart({ title: 'Salda kont wirtualnych na koniec miesiąca', labels, series: accountSeries, fmt: formatMoney })),
      section(null, lineChart({ title: 'Oszczędności i wszystkie pieniądze (miesiące z wpisanymi saldami)', labels, series: posSeries, fmt: formatMoney }))));
}
