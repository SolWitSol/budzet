import { h, select, confirmDialog, toast } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { monthKey, monthLabel, formatDate, addMonths } from '../core/dates.js';
import { TX_TYPES, SET_BALANCE, SET_BALANCE_LABEL, SPECIAL_TARGETS, ROTATING_TARGETS, targetInfo } from '../core/model.js';

const TYPE_LABELS = { ...TX_TYPES, [SET_BALANCE]: SET_BALANCE_LABEL };
import { update } from '../store.js';
import { getPref } from '../prefs.js';
import { section, emptyState } from './common.js';
import { entryForm } from './entryForm.js';

const TYPE_SHORT = { income: 'Przychód', deposit: 'Wpłata na konto', spend: 'Wydatek z konta', expense: 'Wydatek stały', transfer: 'Przeniesienie', [SET_BALANCE]: 'Ustawienie salda' };
const PAGE = 100; // rows shown at once; "Pokaż więcej" adds the next page
const SIGN = { income: 1, deposit: -1, expense: -1, spend: -1, transfer: 0, [SET_BALANCE]: 0 };

const subName = (list, parentId, subId) => {
  const name = subId ? list.find((x) => x.id === parentId)?.subs?.find((x) => x.id === subId)?.name : null;
  return name ? ` › ${name}` : '';
};

export function describeTarget(state, t) {
  const acc = (id) => targetInfo(state, id)?.name ?? '?';
  switch (t.type) {
    case 'income': return t.person;
    case 'deposit': return `→ ${acc(t.accountId)}`;
    case 'spend': return `${acc(t.accountId)}${subName(state.accounts, t.accountId, t.subId)} →${t.card === 'none' ? ' · poza budżetem' : t.card ? ` 💳 ${t.card}` : ''}`;
    case 'expense': return `${state.categories.find((c) => c.id === t.categoryId)?.name ?? '?'}${subName(state.categories, t.categoryId, t.subId)}`;
    case 'transfer': return `${acc(t.accountId)} → ${acc(t.toAccountId)}`;
    case SET_BALANCE: return `${acc(t.accountId)} = saldo`;
    default: return '';
  }
}

export function renderEntries(ctx) {
  const { state, ui, rerender, today } = ctx;
  const f = ui.entries;
  if (!f.month) f.month = monthKey(today);
  const me = getPref('me');
  if (!f.who) f.who = 'all';

  const months = new Set([monthKey(today), ...state.transactions.map((t) => monthKey(t.date))]);
  const monthOpts = [['all', 'Wszystkie miesiące'], ...[...months].sort().reverse().map((k) => [k, monthLabel(k)])];
  const targetOpts = [['all', 'Wszystkie konta i kategorie'], ...state.accounts.map((a) => [a.id, `Konto: ${targetInfo(state, a.id).name}`]), ...Object.entries(SPECIAL_TARGETS).map(([id, t]) => [id, `Odłożone: ${t.name}`]), ...Object.entries(ROTATING_TARGETS).map(([id, t]) => [id, `Konto: ${t.name}`]), ...state.categories.map((c) => [c.id, `Kategoria: ${c.name}`])];

  const list = state.transactions
    .filter((t) => f.month === 'all' || monthKey(t.date) === f.month)
    .filter((t) => f.type === 'all' || t.type === f.type)
    .filter((t) => f.target === 'all' || t.accountId === f.target || t.toAccountId === f.target || t.categoryId === f.target)
    .filter((t) => f.who === 'all' || t.by === (f.who === 'mine' ? me : f.who))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

  const refilter = () => { f.limit = PAGE; rerender(); }; // a new filter starts again from the first page
  const filters = h('div', { class: 'filters' },
    h('div', { class: 'filters__group' },
    h('button', { class: 'btn btn--icon', type: 'button', 'aria-label': 'Poprzedni miesiąc', disabled: f.month === 'all', onclick: () => { f.month = addMonths(f.month, -1); refilter(); } }, '‹'),
    h('label', { class: 'sr-only', for: 'flt-month' }, 'Miesiąc'),
    select(monthOpts, f.month, { id: 'flt-month', onchange: (e) => { f.month = e.target.value; refilter(); } }),
    h('button', { class: 'btn btn--icon', type: 'button', 'aria-label': 'Następny miesiąc', disabled: f.month === 'all', onclick: () => { f.month = addMonths(f.month, 1); refilter(); } }, '›')),
    f.month === 'all' ? null : h('button', { class: 'btn btn--small', type: 'button', id: 'flt-all-months', onclick: () => { f.month = 'all'; refilter(); } }, 'Cała historia'),
    h('label', { class: 'sr-only', for: 'flt-type' }, 'Rodzaj'),
    select([['all', 'Wszystkie rodzaje'], ...Object.entries(TYPE_LABELS)], f.type, { id: 'flt-type', onchange: (e) => { f.type = e.target.value; refilter(); } }),
    h('label', { class: 'sr-only', for: 'flt-target' }, 'Konto lub kategoria'),
    select(targetOpts, f.target, { id: 'flt-target', onchange: (e) => { f.target = e.target.value; refilter(); } }),
    h('label', { class: 'sr-only', for: 'flt-who' }, 'Kto dodał'),
    select([['all', 'Wszyscy'], ...(me ? [['mine', 'Tylko moje']] : []), ['Adam', 'Dodał Adam'], ['Ada', 'Dodała Ada']], f.who, { id: 'flt-who', onchange: (e) => { f.who = e.target.value; refilter(); } }));

  const editing = ui.entries.editingId ? state.transactions.find((t) => t.id === ui.entries.editingId) : null;

  const limit = f.limit || PAGE;
  const shown = list.slice(0, limit);
  const rows = shown.map((t) => h('tr', { class: t.date > today ? 'is-future' : '' },
    h('td', { class: 'c-date', 'data-label': 'Data' }, formatDate(t.date), t.date > today ? h('span', { class: 'badge badge--info' }, 'przyszła data') : null),
    h('td', { class: 'c-type', 'data-label': 'Rodzaj' }, TYPE_SHORT[t.type]),
    h('td', { class: 'c-target', 'data-label': 'Konto / kategoria' }, describeTarget(state, t)),
    h('td', { class: 'note c-note', 'data-label': 'Opis' }, t.note),
    h('td', { class: 'by c-by', 'data-label': 'Kto' }, t.by || ''),
    h('td', { class: `num amount amount--${SIGN[t.type] > 0 ? 'in' : SIGN[t.type] < 0 ? 'out' : 'neutral'}` }, `${t.type === SET_BALANCE ? '= ' : SIGN[t.type] > 0 ? '+' : SIGN[t.type] < 0 ? '−' : ''}${formatMoney(t.amount)}`),
    h('td', { class: 'actions' },
      h('button', { class: 'btn btn--small', type: 'button', 'aria-label': `Edytuj wpis z ${formatDate(t.date)}`, onclick: () => { ui.entries.editingId = t.id; rerender(); document.getElementById('edit-form')?.scrollIntoView({ block: 'center' }); } }, 'Edytuj'),
      h('button', { class: 'btn btn--small btn--danger-ghost', type: 'button', 'aria-label': `Usuń wpis z ${formatDate(t.date)}`, onclick: async () => {
        if (!(await confirmDialog(`Usunąć wpis „${TYPE_LABELS[t.type]}” na ${formatMoney(t.amount)} z dnia ${formatDate(t.date)}?`))) return;
        update((s) => { s.transactions = s.transactions.filter((x) => x.id !== t.id); });
        toast('Usunięto wpis.');
      } }, 'Usuń'))));

  return h('div', { class: 'stack' },
    section('Dodaj wpis', entryForm({ idPrefix: 'add' })),
    editing ? section('Edytuj wpis', h('div', { id: 'edit-form' }, entryForm({ tx: editing, idPrefix: 'edit', onDone: () => { ui.entries.editingId = null; rerender(); } }))) : null,
    section('Wpisy', filters,
      list.length
        ? h('div', { class: 'table-wrap' }, h('table', { class: 'table', id: 'entries-table' },
          h('thead', {}, h('tr', {}, ['Data', 'Rodzaj', 'Konto / kategoria', 'Opis', 'Kto', 'Kwota', ''].map((c, i) => h('th', { scope: 'col', class: i === 5 ? 'num' : '' }, c)))),
          h('tbody', {}, rows)))
        : emptyState('Brak wpisów dla wybranych filtrów.'),
      list.length ? h('p', { class: 'muted', id: 'entries-count' }, shown.length < list.length ? `Pokazano ${shown.length} z ${list.length} wpisów` : `Liczba wpisów: ${list.length}`) : null,
      shown.length < list.length ? h('button', { type: 'button', class: 'btn', id: 'entries-more', onclick: () => { f.limit = limit + PAGE; rerender(); } }, `Pokaż kolejne ${Math.min(PAGE, list.length - shown.length)}`) : null));
}
