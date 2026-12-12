import { h, field, toast } from '../ui/dom.js';
import { parseAmount, centsToInput, formatMoney } from '../core/money.js';
import { todayISO, isValidDate, monthKey, monthLabel, addDays, formatDate } from '../core/dates.js';
import { monthStats, accountBalances, rotatingBalance } from '../core/calc.js';
import { TX_TYPES, PEOPLE, entryProblem, cleanTransaction, newId, SPECIAL_TARGETS, ROTATING_TARGETS, targetInfo, CARDS, CARD_NONE, CARD_NONE_LABEL, SET_BALANCE } from '../core/model.js';
import { update, getState } from '../store.js';
import { getPref } from '../prefs.js';
import { entryPoolDeltas } from '../core/poolSync.js';
import { balancesAfter } from '../core/afterBalances.js';
import { activeAccounts, activeCategories, chipGroup, endpointGroups, endpointSelect } from './common.js';

// Remember the last type/date so adding several entries in a row is quick.
const lastAdd = { type: null, date: null };

const TYPE_SHORT = { income: 'Przychód', deposit: 'Wpłata na konto', spend: 'Wydatek z konta', expense: 'Wydatek stały', transfer: 'Przeniesienie', [SET_BALANCE]: 'Stan konta' };
const TYPE_TITLE = { [SET_BALANCE]: 'Kwota, która już jest na koncie – nie jest przychodem ani wpłatą i nie trafia do statystyk' };

/**
 * Form for adding or editing a transaction.
 * opts: { tx (for editing), idPrefix, onDone, defaultType }
 */
export function entryForm({ tx = null, idPrefix = 'f', onDone = null, defaultType = 'spend' } = {}) {
  const state = getState();
  const values = tx
    ? { ...tx, amountText: centsToInput(tx.amount) }
    : { type: lastAdd.type || defaultType, date: lastAdd.date || todayISO(), amountText: '', person: 'Adam', accountId: '', toAccountId: '', categoryId: '', subId: '', card: '', note: '' };
  const errors = {};
  const root = h('form', { class: 'entry-form', novalidate: true, 'aria-label': tx ? 'Edycja wpisu' : 'Nowy wpis' });

  // Accounts that are archived stay selectable when editing an old entry that uses them.
  const accountOpts = () => {
    const list = state.accounts.filter((a) => (!a.archived && !a.deleted) || a.id === values.accountId || a.id === values.toAccountId);
    const opts = list.map((a) => [a.id, targetInfo(state, a.id).name, a.color, a]);
    return values.type === 'deposit' ? [...opts, ...Object.entries({ ...SPECIAL_TARGETS, ...ROTATING_TARGETS }).map(([id, t]) => [id, t.name, t.color, { id, name: t.name }])] : opts;
  };
  const categoryOpts = () => {
    const list = state.categories.filter((c) => !c.archived || c.id === values.categoryId);
    return list.map((c) => [c.id, c.name]);
  };

  function render() {
    root.replaceChildren(...[
      h('fieldset', { class: 'segmented' },
        h('legend', { class: 'sr-only' }, 'Rodzaj wpisu'),
        [...Object.keys(TX_TYPES), SET_BALANCE].map((type) => h('label', { class: `segmented__opt${values.type === type ? ' is-active' : ''}`, title: TX_TYPES[type] || TYPE_TITLE[type] },
          h('input', { type: 'radio', name: `${idPrefix}-type`, value: type, checked: values.type === type, onchange: () => { values.type = type; clearErrors(); render(); root.querySelector(`input[name="${idPrefix}-type"][value="${type}"]`)?.focus(); } }),
          TYPE_SHORT[type]))),
      ...typeFields(),
      ...cardGroup(`${idPrefix}`),
      h('div', { class: 'form-grid' },
        field({ label: values.type === SET_BALANCE ? 'Stan od dnia' : 'Data', id: `${idPrefix}-date`, error: errors.date, input: h('input', { type: 'date', value: values.date, required: true, oninput: (e) => { values.date = e.target.value; updateAvail(); } }) }),
        field({ label: values.type === SET_BALANCE ? 'Kwota na koncie teraz (zł)' : 'Kwota (zł)', id: `${idPrefix}-amount`, error: errors.amount, input: h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'np. 250,00', value: values.amountText, required: true, oninput: (e) => { values.amountText = e.target.value; updateAvail(); } }) }),
        field({ label: (values.type === 'expense' && state.categories.find((c) => c.id === values.categoryId)?.special === 'outside') || values.card === CARD_NONE || (values.type === 'spend' && isPool(values.accountId)) ? 'Opis (obowiązkowy)' : 'Opis (opcjonalnie)', id: `${idPrefix}-note`, input: h('input', { type: 'text', maxlength: 200, placeholder: values.type === 'spend' ? 'np. paliwo, naprawa' : '', value: values.note, oninput: (e) => { values.note = e.target.value; } }) })),
      availEl,
      errors.form ? h('p', { class: 'form-error', role: 'alert' }, errors.form) : null,
      h('div', { class: 'form-actions' },
        h('button', { type: 'submit', class: 'btn btn--primary' }, tx ? 'Zapisz zmiany' : values.type === SET_BALANCE ? 'Zapisz stan konta' : 'Dodaj wpis'),
        tx ? h('button', { type: 'button', class: 'btn', onclick: () => onDone && onDone() }, 'Anuluj') : null),
    ].filter(Boolean));
    updateAvail();
  }

  const parentOf = (id) => (values.type === 'spend' ? state.accounts.find((a) => a.id === id) : values.type === 'expense' ? state.categories.find((c) => c.id === id) : null);
  const subGroup = (p) => {
    const parent = parentOf(values.type === 'spend' ? values.accountId : values.categoryId);
    if (!parent || !parent.subs.length) return [];
    return [chipGroup({ legend: 'Podkategoria (opcjonalnie)', id: `${p}-sub`, name: `${p}-sub`, options: [['', 'brak'], ...parent.subs.map((x) => [x.id, x.name])], value: values.subId || '', onchange: (x) => { values.subId = x; render(); } })];
  };

  const cardGroup = (p) => {
    const acc = values.type === 'spend' ? state.accounts.find((a) => a.id === values.accountId) : null;
    const outside = values.type === 'expense' && state.categories.find((c) => c.id === values.categoryId)?.special === 'outside';
    if (!outside && (!acc || acc.location === 'own')) return [];
    return [chipGroup({ legend: 'Zapłacono z konta rotacyjnego (bez wyboru = do wyjaśnienia)', id: `${p}-card`, name: `${p}-card`, options: [['', 'brak'], ...CARDS.map((c) => [c, c]), [CARD_NONE, `${CARD_NONE_LABEL} (opis obowiązkowy)`]], value: values.card || '', onchange: (x) => { values.card = x; render(); } })];
  };

  // Re-render after picking a chip and keep keyboard focus on the chosen option.
  const pick = (key, name) => (v) => {
    values[key] = v;
    if (key === 'accountId' || key === 'categoryId') values.subId = parentOf(v)?.defaultSub || ''; // the default sub-category is only a suggestion
    render();
    root.querySelector(`input[name="${name}"][value="${CSS.escape(v)}"]`)?.focus();
  };

  /** How much shared income is still free in the entry's month (deposits come only from shared income). */
  function available() {
    if (!isValidDate(values.date)) return null;
    const key = monthKey(values.date);
    let free = monthStats(state, key).toDistribute;
    if (tx && tx.type === 'deposit' && monthKey(tx.date) === key) free += tx.amount; // editing: don't count itself
    return { key, free };
  }

  const availEl = h('div', { class: 'avail', id: `${idPrefix}-avail`, 'aria-live': 'polite' });
  function updateAvail() {
    const a = available();
    if (values.type === SET_BALANCE) {
      const parsed = parseAmount(values.amountText, { allowNegative: true });
      const rot = Object.hasOwn(ROTATING_TARGETS, values.accountId);
      if (!values.accountId || !isValidDate(values.date)) { availEl.replaceChildren(); return; }
      const dayBefore = addDays(values.date, -1);
      const now = rot ? rotatingBalance(state, ROTATING_TARGETS[values.accountId].card, dayBefore) : accountBalances(state, dayBefore).get(values.accountId) ?? 0;
      availEl.className = 'avail';
      availEl.replaceChildren(h('span', {}, `Przed ${formatDate(values.date)}: `), h('strong', { 'data-cents': now }, formatMoney(now)),
        parsed.ok && parsed.value !== null ? h('span', {}, ' · po wpisie: ', h('strong', { 'data-cents': parsed.value }, formatMoney(parsed.value))) : null);
      return;
    }
    if (values.type !== 'deposit' || !a) { availEl.replaceChildren(); return; }
    const amount = parseAmount(values.amountText);
    const after = a.free - (amount.ok && amount.value ? amount.value : 0);
    availEl.className = `avail${after < 0 ? ' avail--over' : ''}`;
    availEl.replaceChildren(...[
      h('span', {}, `Do rozdysponowania (${monthLabel(a.key)}): `), h('strong', { 'data-cents': a.free }, formatMoney(a.free)),
      amount.ok && amount.value ? h('span', {}, ` · po tej wpłacie: `, h('strong', { 'data-cents': after }, formatMoney(after))) : null,
      after < 0 ? h('span', { class: 'avail__warn' }, ' ⚠ Wpłacasz więcej niż zostało z przychodów wspólnych.') : null].filter(Boolean));
  }

  const isPool = (id) => Object.hasOwn(SPECIAL_TARGETS, id) || Object.hasOwn(ROTATING_TARGETS, id);
  const spendPoolHint = (id) => (Object.hasOwn(ROTATING_TARGETS, id)
    ? 'Obniża saldo konta rotacyjnego od razu. Opis jest obowiązkowy (to wydatek poza kategoriami).'
    : 'Wydatek z oszczędności / ING / ŻR: liczy się w statystykach, a opis jest obowiązkowy. Saldo banku zmniejszy się automatycznie (liczone od ostatniego zapisu sald).');

  /** Plain-words effect of the chosen transfer (what it changes and what stays a memo). */
  function transferHint(v) {
    const base = transferHintBase(v);
    const moves = v.accountId && v.toAccountId && Object.keys(entryPoolDeltas(getState(), { type: 'transfer', amount: 1, accountId: v.accountId, toAccountId: v.toAccountId })).length;
    return moves ? `${base} Saldo banku (OKO / ING / ŻR) zmieni się przy tym automatycznie o tę kwotę (liczone od ostatniego zapisu sald).` : base;
  }
  function transferHintBase(v) {
    if (!v.accountId || !v.toAccountId) return 'Przeniesienie zmienia salda wybranych kont. Oszczędności, ING i ŻR to pule: ich saldo wpisujesz w „Ustaw salda”.';
    const rot = (id) => Object.hasOwn(ROTATING_TARGETS, id);
    const pool = (id) => Object.hasOwn(SPECIAL_TARGETS, id);
    if (pool(v.accountId) && pool(v.toAccountId)) return 'Między oszczędnościami, ING i ŻR nie ma czego zapisać: zmień ich salda w „Ustaw salda”.';
    if (rot(v.accountId) || rot(v.toAccountId)) return 'Zmienia saldo konta rotacyjnego (i drugiego konta, jeśli ma saldo). Saldo banku (OKO / ING / ŻR) zmieni się automatycznie, jeśli pieniądze są w którymś z nich.';
    if (pool(v.accountId) || pool(v.toAccountId)) return 'Zmienia saldo konta wirtualnego; saldo banku (OKO / ING / ŻR) zmieni się automatycznie.';
    return 'Zmienia salda obu kont.';
  }

  function typeFields() {
    const p = idPrefix;
    switch (values.type) {
      case 'income':
        return [chipGroup({ legend: 'Czyj przychód', id: `${p}-person`, name: `${p}-person`, options: PEOPLE.map((x) => [x, x]), value: values.person, onchange: pick('person', `${p}-person`) })];
      case 'spend':
        // any account, savings pool or rotating account: a grouped dropdown instead of a long row of chips
        return [
          field({ label: 'Z konta', id: `${p}-account`, error: errors.account, input: endpointSelect({ id: `${p}-account`, name: `${p}-account`, value: values.accountId, groups: endpointGroups(state, [values.accountId]), onchange: (x) => { values.accountId = x; render(); } }) }),
          ...(isPool(values.accountId) ? [h('p', { class: 'field__hint' }, spendPoolHint(values.accountId))] : subGroup(p))];
      case 'deposit':
        if (!activeAccounts(state).length) return [h('p', { class: 'form-error' }, 'Najpierw dodaj konto wirtualne w zakładce „Konta”.')];
        return [chipGroup({ legend: 'Na konto', id: `${p}-account`, name: `${p}-account`, options: accountOpts(), value: values.accountId, error: errors.account, onchange: pick('accountId', `${p}-account`) })];
      case 'expense':
        if (!activeCategories(state).length) return [h('p', { class: 'form-error' }, 'Najpierw dodaj kategorię w zakładce „Konta”.')];
        return [chipGroup({ legend: 'Kategoria', id: `${p}-category`, name: `${p}-category`, options: categoryOpts(), value: values.categoryId, error: errors.category, onchange: pick('categoryId', `${p}-category`) }), ...subGroup(p)];
      case SET_BALANCE: {
        const groups = endpointGroups(state, [values.accountId]).filter(([label]) => label !== 'Oszczędności i rezerwy');
        return [
          field({ label: 'Konto', id: `${p}-account`, error: errors.account, input: endpointSelect({ id: `${p}-account`, name: `${p}-account`, value: values.accountId, groups, onchange: (x) => { values.accountId = x; render(); } }) }),
          h('p', { class: 'field__hint' }, 'Wpisz, ile pieniędzy już jest na koncie. To nie jest przychód ani wpłata: nie wchodzi do statystyk ani do „do rozdysponowania”, tylko ustawia saldo od tego dnia. Saldo oszczędności (OKO), ING i ŻR wpiszesz w ', h('a', { href: '#balances' }, 'Salda i waluty'), '.')];
      }
      case 'transfer':
        return [
          // dropdowns with groups: every account, the savings pools and the rotating accounts, without a wall of chips
          field({ label: 'Z konta', id: `${p}-from`, error: errors.account, input: endpointSelect({ id: `${p}-from`, name: `${p}-from`, value: values.accountId, groups: endpointGroups(state, [values.accountId, values.toAccountId]), onchange: (x) => { values.accountId = x; render(); } }) }),
          field({ label: 'Na konto', id: `${p}-to`, error: errors.toAccount, input: endpointSelect({ id: `${p}-to`, name: `${p}-to`, value: values.toAccountId, groups: endpointGroups(state, [values.accountId, values.toAccountId]), onchange: (x) => { values.toAccountId = x; render(); } }) }),
          h('p', { class: 'field__hint' }, transferHint(values)),
        ];
      default:
        return [];
    }
  }

  function clearErrors() {
    for (const k of Object.keys(errors)) delete errors[k];
  }

  root.addEventListener('submit', (e) => {
    e.preventDefault();
    clearErrors();
    const isBalance = values.type === SET_BALANCE; // a balance may be zero or negative
    const amount = parseAmount(values.amountText, { allowNegative: isBalance });
    if (!amount.ok) errors.amount = amount.error;
    else if (amount.value === null || (amount.value === 0 && !isBalance)) errors.amount = isBalance ? 'Wpisz kwotę (może być 0).' : 'Podaj kwotę większą od zera.';
    const candidate = cleanTransaction({
      id: tx ? tx.id : newId('tx'), type: values.type, date: values.date, amount: amount.value,
      person: values.person, accountId: values.accountId, toAccountId: values.toAccountId, categoryId: values.categoryId, subId: values.subId, card: cardGroup('x').length ? values.card : '', note: values.note,
      by: tx ? tx.by : getPref('me'), at: tx ? tx.at : Date.now(), // keep who added it and when when editing
    });
    if (!errors.amount) {
      const err = entryProblem(candidate, getState());
      if (err) {
        if (/opis/i.test(err)) errors.form = err; // checked first: "wydatku" contains "dat"
        else if (/dat/i.test(err)) errors.date = err;
        else if (/przychód/.test(err)) errors.form = err;
        else if (/docelowe/.test(err)) errors.toAccount = err;
        else if (/konto|Konto/.test(err)) errors.account = err;
        else if (/kategori/i.test(err)) errors.category = err;
        else errors.form = err;
      }
    }
    if (Object.keys(errors).length) {
      render();
      const bad = root.querySelector('[aria-invalid="true"]');
      (bad?.matches('input') ? bad : bad?.querySelector('input'))?.focus();
      return;
    }
    if (!tx) Object.assign(lastAdd, { type: candidate.type, date: candidate.date });
    update((s) => {
      if (tx) s.transactions = s.transactions.map((t) => (t.id === tx.id ? candidate : t));
      else s.transactions.push(candidate);
    });
    // Only in "Wpisy": a short note with the balance of every account this entry touched.
    const after = tx ? [] : balancesAfter(getState(), candidate, todayISO());
    toast(tx ? 'Zapisano zmiany.' : `Dodano wpis.${after.length ? ` Stan po: ${after.map((a) => `${a.name} ${formatMoney(a.balance)}`).join(' · ')}` : ''}`, 'success');
    if (onDone) onDone();
  });

  render();
  return root;
}
