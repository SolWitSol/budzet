import { h, select, toast } from '../ui/dom.js';
import { parseAmount, centsToInput, formatMoney } from '../core/money.js';
import { monthsOfYear, monthKey, MONTH_NAMES, monthIndex } from '../core/dates.js';
import { monthStats, availableYears } from '../core/calc.js';
import { cellValue, cellEntries, applyCellEdit } from '../core/grid.js';
import { PEOPLE, SPECIAL_TARGETS, ROTATING_TARGETS, targetInfo } from '../core/model.js';
import { update } from '../store.js';

// Spreadsheet view: months in rows, every income source, category and account in its own column.

function usedInYear(state, year, pred) {
  return state.transactions.some((t) => t.date.startsWith(`${year}-`) && pred(t));
}

function cellInput(state, { month, kind, target, label, today }) {
  const entries = cellEntries(state, month, kind, target);
  const value = entries.reduce((s, t) => s + t.amount, 0);
  const id = `c-${kind}-${target}-${month}`;
  const locked = entries.length > 1;
  const input = h('input', {
    id, type: 'text', inputmode: 'decimal', autocomplete: 'off', class: `cell${locked ? ' cell--locked' : ''}`,
    value: value ? centsToInput(value) : '', readonly: locked,
    title: locked ? `Suma ${entries.length} wpisów – edytuj je w zakładce „Wpisy”` : null,
    'aria-label': `${label}, ${MONTH_NAMES[monthIndex(month)]}`,
    'data-cents': value,
  });
  if (locked) return input;
  const commit = () => {
    const parsed = parseAmount(input.value);
    if (!parsed.ok) {
      input.setAttribute('aria-invalid', 'true');
      toast(`${label}: ${parsed.error}`, 'error');
      return;
    }
    if ((parsed.value ?? 0) === value) return;
    // Defer so the focus has already moved to the next cell (Tab) before the table re-renders.
    setTimeout(() => {
      let error = null;
      update((s) => { error = applyCellEdit(s, { month, kind, target, cents: parsed.value, today }); });
      if (error) toast(error, 'error');
    }, 0);
  };
  input.addEventListener('change', commit);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
  return input;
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
      ...depAccounts.map((a) => ({ label: targetInfo(state, a.id).name, kind: 'deposit', target: a.id, color: a.color })),
      ...Object.entries({ ...SPECIAL_TARGETS, ...ROTATING_TARGETS }).map(([id, t]) => ({ label: t.name, kind: 'deposit', target: id, color: t.color })),
      { label: 'Do rozdysponowania', calc: (m) => m.toDistribute, cls: 'calc calc--key', id: 'to-distribute' }] },
    { title: 'Wydatki z kont wirtualnych', cls: 'grp-spend', cols: spendAccounts.map((a) => ({ label: targetInfo(state, a.id).name, kind: 'spend', target: a.id, color: a.color })) },
    { title: 'Razem', cls: 'grp-total', cols: [{ label: 'Wydatki', calc: (m) => m.outflow, cls: 'calc' }] },
  ].filter((g) => g.cols.length);
  const cols = groups.flatMap((g) => g.cols.map((c) => ({ ...c, group: g.cls })));
  const stats = months.map((k) => monthStats(state, k));

  const head = h('thead', {},
    h('tr', {}, h('th', { scope: 'col', rowspan: 2, class: 'year-sheet__corner' }, 'Miesiąc'),
      groups.map((g) => h('th', { scope: 'colgroup', colspan: g.cols.length, class: `year-sheet__group ${g.cls}` }, g.title))),
    h('tr', {}, cols.map((c) => h('th', { scope: 'col', class: `year-sheet__col ${c.group}${c.cls ? ` ${c.cls}` : ''}` },
      c.color ? h('span', { class: 'acc-card__dot', style: `background:${c.color};color:${c.color}`, 'aria-hidden': 'true' }) : null, c.label))));

  const body = h('tbody', {}, months.map((k, i) => h('tr', { class: k === nowKey ? 'is-current' : '' },
    h('th', { scope: 'row' }, MONTH_NAMES[i]),
    cols.map((c) => {
      if (c.calc) {
        const v = c.calc(stats[i]);
        return h('td', { class: `num ${c.cls}${v < 0 ? ' is-neg' : ''}`, id: c.id && k === nowKey ? 'to-distribute-now' : null, 'data-cents': v }, v ? formatMoney(v) : '—');
      }
      return h('td', { class: c.group }, cellInput(state, { month: k, kind: c.kind, target: c.target, label: c.label, today }));
    }))));

  const sum = (c) => (c.calc ? stats.reduce((s, m) => s + c.calc(m), 0) : months.reduce((s, k) => s + cellValue(state, k, c.kind, c.target), 0));
  const foot = h('tfoot', {}, h('tr', {}, h('th', { scope: 'row' }, 'Suma'), cols.map((c) => { const v = sum(c); return h('td', { class: `num${v < 0 ? ' is-neg' : ''}`, 'data-label': c.label, 'data-cents': v }, formatMoney(v)); })));

  return h('div', { class: 'stack' },
    h('div', { class: 'filters' }, h('label', { for: 'sheet-year' }, 'Rok'),
      select(years.map((y) => [String(y), String(y)]), String(year), { id: 'sheet-year', onchange: (e) => { ui.sheet.year = Number(e.target.value); rerender(); } })),
    h('section', { class: 'card' },
      h('h2', { class: 'card__title' }, `Arkusz ${year}`),
      h('p', { class: 'muted' }, 'Wpisz kwotę w komórce i naciśnij Enter lub Tab – zapisuje się od razu. Puste pole = 0. „Do rozdysponowania” = przychody wspólne − wydatki stałe − wpłaty na konta. Komórki z kilkoma wpisami (z datami i opisami) zmienia się w zakładce „Wpisy”.'),
      h('div', { class: 'table-wrap sheet-wrap', id: 'sheet-wrap' }, h('table', { class: 'table year-sheet', id: 'sheet' }, head, body, foot))));
}
