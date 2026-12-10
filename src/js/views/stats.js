import { targetInfo, SPECIAL_TARGETS, SAVINGS_TARGETS } from '../core/model.js';
import { h, select } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { monthKey, monthsOfYear, lastDayOfMonth, MONTH_SHORT } from '../core/dates.js';
import { yearStats, accountBalances, position, availableYears } from '../core/calc.js';
import { barChart, lineChart, hBarChart } from '../ui/charts.js';
import { section, kpi } from './common.js';
import { cardStatsSection } from './cardStats.js';
import { periodSpendSection } from './periodSpend.js';

// Same meaning colors as the --k-* tokens in tokens.css.
const C = { income: '#38bdf8', outflow: '#f472b6', left: '#22d3ee', savings: '#a78bfa', total: '#e2e8f0', category: '#f472b6', spend: '#fb923c' };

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
    .filter((a) => (!a.archived && !a.deleted) || state.transactions.some((t) => t.accountId === a.id || t.toAccountId === a.id))
    .map((a) => ({ name: targetInfo(state, a.id).name, color: a.color, values: keys.map((k) => (pastOrNow(k) ? accountBalances(state, lastDayOfMonth(k)).get(a.id) : null)) }));

  const positions = keys.map((k) => (pastOrNow(k) ? position(state, { month: k, useSnapshotRates: true }) : null));
  const posSeries = [
    { name: 'Razem do dyspozycji', color: C.total, values: positions.map((p) => (p && p.hasSnapshot ? p.total : null)) },
    { name: 'Oszczędności', color: C.savings, values: positions.map((p) => (p && p.hasSnapshot ? p.savings : null)) },
  ];

  const detail = ui.stats.detail === true; // "Szczegółowo" = by sub-category, "Ogólnie" = by account / category
  const expenseItems = detail
    ? [...totals.bySub].map(([key, v]) => { const d = describeKey(state, key); return { label: d.label, value: v, color: d.color }; })
    : [
      ...[...totals.byCategory].map(([id, v]) => { const c = state.categories.find((x) => x.id === id); return { label: c?.name ?? '?', value: v, color: c?.color ?? C.category }; }),
      ...[...totals.spendByAccount].map(([id, v]) => { const a = targetInfo(state, id); return { label: a.name, value: v, color: a.color ?? C.category }; }),
    ];
  // Savings: money put aside from the shared income (already part of "wpłaty na konta", never of "faktycznie wydane").
  const savingsKeys = SAVINGS_TARGETS;
  const ingKeys = Object.keys(SPECIAL_TARGETS).filter((id) => !savingsKeys.includes(id)); // everyday accounts in other banks
  const savedBy = (id) => totals.depositsByAccount.get(id) || 0;
  const savedTotal = savingsKeys.reduce((sum, id) => sum + savedBy(id), 0);
  const savingsKnown = positions.map((p) => (p && p.hasSnapshot ? p.savings : null)).filter((v) => v !== null);
  const savingsEnd = savingsKnown.length ? savingsKnown.at(-1) : null;
  const savingsGrowth = savingsKnown.length > 1 ? savingsKnown.at(-1) - savingsKnown[0] : null;
  const depositItems = [...totals.depositsByAccount].map(([id, v]) => { const a = targetInfo(state, id); return { label: a.name, value: v, color: a.color ?? C.category }; });

  return h('div', { class: 'stack' },
    h('div', { class: 'filters' }, h('label', { for: 'stats-year' }, 'Rok'),
      select(years.map((y) => [String(y), String(y)]), String(year), { id: 'stats-year', onchange: (e) => { ui.stats.year = Number(e.target.value); rerender(); } })),
    h('div', { class: 'stats-toggle', role: 'group', 'aria-label': 'Podział wydatków' },
      [[false, 'Ogólnie'], [true, 'Szczegółowo']].map(([val, label]) => h('button', { type: 'button', class: `chipbtn${detail === val ? ' is-active' : ''}`, id: `stats-${val ? 'detail' : 'general'}`, 'aria-pressed': detail === val ? 'true' : 'false', onclick: () => { ui.stats.detail = val; rerender(); } }, label))),
    section(`Rok ${year} w liczbach`,
      h('div', { class: 'kpi-grid' },
        kpi('Przychody', totals.income, { hint: `Adam ${formatMoney(totals.incomeAdam)} · Ada ${formatMoney(totals.incomeAda)}` }),
        kpi('Wydatki z budżetu', totals.outflow, { id: 'stats-outflow', hint: `wpłaty na konta + stałe · śr. ${formatMoney(Math.round(totals.outflow / activeMonths))} / mies.` }),
        kpi('Faktycznie wydane', totals.spending, { id: 'stats-spending', hint: 'stałe + zakupy z kont wirtualnych' }),
        kpi('Zostało', totals.left),
        kpi('Kredyty ogółem', totals.loans, { hint: 'suma rat z kategorii oznaczonych jako kredyt' }),
        kpi('Wpłaty na konta wirtualne', totals.deposits),
        kpi('Wydane z kont wirtualnych', totals.accountSpend))),
    periodSpendSection({ state, ui, rerender, today }),
    cardStatsSection({ state, ui, rerender, today }),
    section('Oszczędności',
      h('div', { class: 'kpi-grid', id: 'stats-savings' },
        kpi('Odłożone z przychodów', savedTotal, { id: 'stats-saved', kind: 'deposit', hint: 'wpłaty na oszczędności i ŻR – wliczone w „wpłaty na konta”, nie w „faktycznie wydane”' }),
        ...savingsKeys.map((id) => kpi(SPECIAL_TARGETS[id].name, savedBy(id), { id: `stats-saved-${id.slice(1)}`, kind: 'deposit' })),
        ...ingKeys.map((id) => kpi(`Wpłaty na ${SPECIAL_TARGETS[id].name}`, savedBy(id), { id: `stats-saved-${id.slice(1)}`, kind: 'deposit', hint: 'zwykłe konto w innym banku – to nie oszczędności' })),
        savingsEnd === null ? null : kpi('Stan oszczędności (OKO)', savingsEnd, { id: 'stats-savings-now', hint: 'z ostatnich wpisanych sald w tym roku' }),
        savingsGrowth === null ? null : kpi('Przyrost oszczędności w roku', savingsGrowth, { id: 'stats-savings-growth', hint: 'różnica stanu między pierwszym a ostatnim wpisanym saldem' })),
      savedTotal || savingsEnd !== null ? null : h('p', { class: 'muted' }, 'Brak odłożonych kwot i sald w tym roku.'),
      savedTotal ? barChart({ title: 'Odłożone z przychodów w miesiącach', labels, series: savingsKeys.map((id) => ({ name: SPECIAL_TARGETS[id].name, color: SPECIAL_TARGETS[id].color, values: months.map((m) => m.depositsByAccount.get(id) || 0) })), fmt: formatMoney }) : null),
    h('div', { class: 'chart-grid' },
      section(null, barChart({ title: 'Przychody i wydatki w miesiącach', labels, series: [
        { name: 'Przychody', color: C.income, values: months.map((m) => m.income) },
        { name: 'Wydatki', color: C.outflow, values: months.map((m) => m.outflow) }], fmt: formatMoney })),
      section(null, barChart({ title: 'Zostało do rozdysponowania w miesiącu', labels, series: [{ name: 'Zostało', color: C.left, values: months.map((m) => m.left) }], fmt: formatMoney })),
      section(null, barChart({ title: 'Faktycznie wydane w miesiącach', labels, series: [
        { name: 'Wydatki stałe', color: C.category, values: months.map((m) => m.fixed) },
        { name: 'Z kont wirtualnych', color: C.spend, values: months.map((m) => m.accountSpend) }], fmt: formatMoney })),
      section(null, hBarChart({ title: 'Na co faktycznie idą pieniądze (stałe + zakupy z kont)', items: expenseItems, fmt: formatMoney })),
      section(null, hBarChart({ title: 'Wpłaty na konta wirtualne', items: depositItems, fmt: formatMoney })),
      section(null, lineChart({ title: 'Salda kont wirtualnych na koniec miesiąca', labels, series: accountSeries, fmt: formatMoney })),
      section(null, lineChart({ title: 'Oszczędności i wszystkie pieniądze (miesiące z wpisanymi saldami)', labels, series: posSeries, fmt: formatMoney }))),
    section(`Ile wydajemy na poszczególne rzeczy – miesiąc po miesiącu (${detail ? 'szczegółowo' : 'ogólnie'})`, spendingTable(state, months, totals, detail)));
}

/** Rows: each fixed category and each virtual account (purchases paid from it); columns: months. */
/** 'parentId/subId' → readable label ("Auto › Paliwo") and the parent's color. */
function describeKey(state, key) {
  const [parentId, subId] = key.split('/');
  const account = state.accounts.find((a) => a.id === parentId);
  const parent = account || state.categories.find((c) => c.id === parentId);
  const name = account ? targetInfo(state, parentId).name : parent?.name ?? '?';
  const subName = subId ? parent?.subs?.find((x) => x.id === subId)?.name : null;
  const label = subName ? `${name} › ${subName}` : parent?.subs?.length ? `${name} › bez podkategorii` : name;
  return { label, color: parent?.color ?? C.category };
}

function spendingTable(state, months, totals, detail = false) {
  const rows = detail ? [...totals.bySub].map(([key, total]) => ({ ...describeKey(state, key), values: months.map((m) => m.bySub.get(key) || 0), total })).sort((a, b) => b.total - a.total) : [
    ...[...totals.spendByAccount.keys()].filter((id) => totals.spendByAccount.get(id)).map((id) => ({ label: targetInfo(state, id).name, color: targetInfo(state, id).color, values: months.map((m) => m.spendByAccount.get(id) || 0), total: totals.spendByAccount.get(id) })),
    ...state.categories.filter((c) => totals.byCategory.get(c.id)).map((c) => ({ label: c.name, values: months.map((m) => m.byCategory.get(c.id) || 0), total: totals.byCategory.get(c.id) })),
  ].sort((a, b) => b.total - a.total);
  if (!rows.length) return h('p', { class: 'muted' }, 'Brak wydatków w tym roku.');
  const active = months.filter((m) => m.income > 0 || m.outflow > 0 || m.spending > 0).length || 1;
  return h('div', { class: 'table-wrap' }, h('table', { class: 'table table--compact', id: 'spending-table' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Na co'), MONTH_SHORT.map((m) => h('th', { scope: 'col', class: 'num' }, m)), h('th', { scope: 'col', class: 'num' }, 'Razem'), h('th', { scope: 'col', class: 'num' }, 'Śr./mies.'))),
    h('tbody', {}, rows.map((r) => h('tr', {},
      h('th', { scope: 'row' }, r.color ? h('span', { class: 'acc-card__dot', style: `background:${r.color};color:${r.color};width:8px;height:8px;margin-right:6px`, 'aria-hidden': 'true' }) : null, r.label),
      r.values.map((v) => h('td', { class: 'num' }, v ? formatMoney(v) : '—')),
      h('td', { class: 'num', 'data-thing': r.label, 'data-cents': r.total }, h('strong', {}, formatMoney(r.total))),
      h('td', { class: 'num' }, formatMoney(Math.round(r.total / active))))))));
}
