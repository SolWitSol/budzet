import { h, select } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { monthsOfYear, monthKey, MONTH_NAMES } from '../core/dates.js';
import { monthStats, availableYears } from '../core/calc.js';
import { cellValue } from '../core/grid.js';
import { accountIcon } from '../ui/icons.js';
import { PEOPLE, SPECIAL_TARGETS, ROTATING_TARGETS, targetInfo } from '../core/model.js';

// Year overview (read-only): months in rows, every income source, category and account in its own column.
// Everything is taken from the entries; nothing is typed here.

function usedInYear(state, year, pred) {
  return state.transactions.some((t) => t.date.startsWith(`${year}-`) && pred(t));
}

export function renderSheet(ctx) {
  const { state, ui, rerender, today } = ctx;
  const years = availableYears(state, Number(today.slice(0, 4)));
  if (!ui.sheet.year) ui.sheet.year = years[0];
  const year = ui.sheet.year;
  const months = monthsOfYear(year);
  const nowKey = monthKey(today);

  const categories = state.categories.filter((c) => !c.archived || usedInYear(state, year, (t) => t.categoryId === c.id));
  const depAccounts = state.accounts.filter((a) => (!a.archived && !a.deleted) || usedInYear(state, year, (t) => t.type === 'deposit' && t.accountId === a.id));
  const spendAccounts = state.accounts.filter((a) => (!a.archived && !a.deleted) || usedInYear(state, year, (t) => t.type === 'spend' && t.accountId === a.id));

  const groups = [
    { title: 'Przychody', cls: 'grp-income', cols: [
      ...PEOPLE.map((p) => ({ label: p, kind: 'income', target: p })),
      { label: 'Wspólnie', calc: (m) => m.income, cls: 'calc' }] },
    { title: 'Wydatki stałe', cls: 'grp-fixed', cols: [
      ...categories.filter((c) => !c.special).map((c) => ({ label: c.name, kind: 'expense', target: c.id })),
      ...categories.filter((c) => c.special).map((c) => ({ label: c.name, calc: (m) => m.byCategory.get(c.id) || 0, cls: 'calc' }))] }, // "Poza budżetem" needs a description, so it is entered only from its tile
    { title: 'Wpłaty na konta wirtualne', cls: 'grp-deposit', cols: [
      ...depAccounts.map((a) => ({ label: targetInfo(state, a.id).name, kind: 'deposit', target: a.id, color: a.color, item: a })),
      ...Object.entries({ ...SPECIAL_TARGETS, ...ROTATING_TARGETS }).map(([id, t]) => ({ label: t.name, kind: 'deposit', target: id, color: t.color, item: { id, name: t.name, color: t.color } })),
      { label: 'Do rozdysponowania', calc: (m) => m.toDistribute, cls: 'calc calc--key', id: 'to-distribute' }] },
    { title: 'Wydatki z kont wirtualnych', cls: 'grp-spend', cols: [
      ...spendAccounts.map((a) => ({ label: targetInfo(state, a.id).name, kind: 'spend', target: a.id, color: a.color, item: a })),
      // savings pools and rotating accounts appear here only in years when something was paid straight from them
      ...Object.entries({ ...SPECIAL_TARGETS, ...ROTATING_TARGETS }).filter(([id]) => usedInYear(state, year, (t) => t.type === 'spend' && t.accountId === id)).map(([id, t]) => ({ label: t.name, kind: 'spend', target: id, color: t.color, item: { id, name: t.name, color: t.color } }))] },
    { title: 'Razem', cls: 'grp-total', cols: [{ label: 'Wydatki', calc: (m) => m.outflow, cls: 'calc' }] },
  ].filter((g) => g.cols.length);
  const cols = groups.flatMap((g) => g.cols.map((c) => ({ ...c, group: g.cls })));
  const stats = months.map((k) => monthStats(state, k));

  const head = h('thead', {},
    h('tr', {}, h('th', { scope: 'col', rowspan: 2, class: 'year-sheet__corner' }, 'Miesiąc'),
      groups.map((g) => h('th', { scope: 'colgroup', colspan: g.cols.length, class: `year-sheet__group ${g.cls}` }, g.title))),
    h('tr', {}, cols.map((c) => h('th', { scope: 'col', class: `year-sheet__col ${c.group}${c.cls ? ` ${c.cls}` : ''}` },
      c.item ? accountIcon(c.item, 'sm') : c.color ? h('span', { class: 'acc-card__dot', style: `background:${c.color};color:${c.color}`, 'aria-hidden': 'true' }) : null, c.label))));

  const body = h('tbody', {}, months.map((k, i) => h('tr', { class: k === nowKey ? 'is-current' : '' },
    h('th', { scope: 'row' }, MONTH_NAMES[i]),
    cols.map((c) => {
      if (c.calc) {
        const v = c.calc(stats[i]);
        return h('td', { class: `num ${c.cls}${v < 0 ? ' is-neg' : ''}`, id: c.id && k === nowKey ? 'to-distribute-now' : null, 'data-cents': v }, v ? formatMoney(v) : '—');
      }
      const v = cellValue(state, k, c.kind, c.target);
      return h('td', { class: `num ${c.group}${v ? '' : ' is-empty'}`, id: `c-${c.kind}-${c.target}-${k}`, 'data-cents': v }, v ? formatMoney(v) : '—');
    }))));

  const sum = (c) => (c.calc ? stats.reduce((s, m) => s + c.calc(m), 0) : months.reduce((s, k) => s + cellValue(state, k, c.kind, c.target), 0));
  const foot = h('tfoot', {}, h('tr', {}, h('th', { scope: 'row' }, 'Suma'), cols.map((c) => { const v = sum(c); return h('td', { class: `num${v < 0 ? ' is-neg' : ''}`, 'data-label': c.label, 'data-cents': v }, formatMoney(v)); })));

  return h('div', { class: 'stack' },
    h('div', { class: 'filters' }, h('label', { for: 'sheet-year' }, 'Rok'),
      select(years.map((y) => [String(y), String(y)]), String(year), { id: 'sheet-year', onchange: (e) => { ui.sheet.year = Number(e.target.value); rerender(); } })),
    h('section', { class: 'card' },
      h('h2', { class: 'card__title' }, `Arkusz ${year}`),
      h('p', { class: 'muted' }, 'Tylko do odczytu: liczby biorą się z wpisów (dodajesz je w zakładce Dodaj albo Wpisy). „—” = brak wpisów. „Do rozdysponowania” = przychody wspólne − wydatki stałe − wpłaty na konta.'),
      h('div', { class: 'table-wrap sheet-wrap', id: 'sheet-wrap' }, h('table', { class: 'table year-sheet', id: 'sheet' }, head, body, foot))));
}
