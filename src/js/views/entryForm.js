import { h, field, select, toast } from '../ui/dom.js';
import { parseAmount, centsToInput } from '../core/money.js';
import { todayISO } from '../core/dates.js';
import { TX_TYPES, PEOPLE, validateTransaction, cleanTransaction, newId } from '../core/model.js';
import { update, getState } from '../store.js';
import { activeAccounts, activeCategories } from './common.js';

// Remember the last type/date so adding several entries in a row is quick.
const lastAdd = { type: null, date: null };

const TYPE_SHORT = { income: 'Przychód', deposit: 'Wpłata na konto', spend: 'Wydatek z konta', expense: 'Wydatek stały', transfer: 'Przeniesienie' };

/**
 * Form for adding or editing a transaction.
 * opts: { tx (for editing), idPrefix, onDone, defaultType }
 */
export function entryForm({ tx = null, idPrefix = 'f', onDone = null, defaultType = 'spend' } = {}) {
  const state = getState();
  const values = tx
    ? { ...tx, amountText: centsToInput(tx.amount) }
    : { type: lastAdd.type || defaultType, date: lastAdd.date || todayISO(), amountText: '', person: 'Adam', accountId: '', toAccountId: '', categoryId: '', note: '' };
  const errors = {};
  const root = h('form', { class: 'entry-form', novalidate: true, 'aria-label': tx ? 'Edycja wpisu' : 'Nowy wpis' });

  // Accounts that are archived stay selectable when editing an old entry that uses them.
  const accountOpts = () => {
    const list = state.accounts.filter((a) => !a.archived || a.id === values.accountId || a.id === values.toAccountId);
    return [['', '— wybierz konto —'], ...list.map((a) => [a.id, a.name])];
  };
  const categoryOpts = () => {
    const list = state.categories.filter((c) => !c.archived || c.id === values.categoryId);
    return [['', '— wybierz kategorię —'], ...list.map((c) => [c.id, c.name])];
  };

  function render() {
    root.replaceChildren(...[
      h('fieldset', { class: 'segmented' },
        h('legend', { class: 'sr-only' }, 'Rodzaj wpisu'),
        Object.keys(TX_TYPES).map((type) => h('label', { class: `segmented__opt${values.type === type ? ' is-active' : ''}`, title: TX_TYPES[type] },
          h('input', { type: 'radio', name: `${idPrefix}-type`, value: type, checked: values.type === type, onchange: () => { values.type = type; clearErrors(); render(); } }),
          TYPE_SHORT[type]))),
      h('div', { class: 'form-grid' },
        field({ label: 'Data', id: `${idPrefix}-date`, error: errors.date, input: h('input', { type: 'date', value: values.date, required: true, oninput: (e) => { values.date = e.target.value; } }) }),
        field({ label: 'Kwota (zł)', id: `${idPrefix}-amount`, error: errors.amount, input: h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'np. 250,00', value: values.amountText, required: true, oninput: (e) => { values.amountText = e.target.value; } }) }),
        ...typeFields(),
        field({ label: 'Opis (opcjonalnie)', id: `${idPrefix}-note`, input: h('input', { type: 'text', maxlength: 200, placeholder: values.type === 'spend' ? 'np. paliwo, naprawa' : '', value: values.note, oninput: (e) => { values.note = e.target.value; } }) })),
      errors.form ? h('p', { class: 'form-error', role: 'alert' }, errors.form) : null,
      h('div', { class: 'form-actions' },
        h('button', { type: 'submit', class: 'btn btn--primary' }, tx ? 'Zapisz zmiany' : 'Dodaj wpis'),
        tx ? h('button', { type: 'button', class: 'btn', onclick: () => onDone && onDone() }, 'Anuluj') : null),
    ].filter(Boolean));
  }

  function typeFields() {
    switch (values.type) {
      case 'income':
        return [field({ label: 'Czyj przychód', id: `${idPrefix}-person`, input: select(PEOPLE.map((p) => [p, p]), values.person, { onchange: (e) => { values.person = e.target.value; } }) })];
      case 'deposit':
      case 'spend':
        if (!activeAccounts(state).length) return [h('p', { class: 'form-error' }, 'Najpierw dodaj konto wirtualne w zakładce „Konta”.')];
        return [field({ label: values.type === 'deposit' ? 'Na konto' : 'Z konta', id: `${idPrefix}-account`, error: errors.account, input: select(accountOpts(), values.accountId, { onchange: (e) => { values.accountId = e.target.value; } }) })];
      case 'expense':
        if (!activeCategories(state).length) return [h('p', { class: 'form-error' }, 'Najpierw dodaj kategorię w zakładce „Konta”.')];
        return [field({ label: 'Kategoria', id: `${idPrefix}-category`, error: errors.category, input: select(categoryOpts(), values.categoryId, { onchange: (e) => { values.categoryId = e.target.value; } }) })];
      case 'transfer':
        return [
          field({ label: 'Z konta', id: `${idPrefix}-from`, error: errors.account, input: select(accountOpts(), values.accountId, { onchange: (e) => { values.accountId = e.target.value; } }) }),
          field({ label: 'Na konto', id: `${idPrefix}-to`, error: errors.toAccount, input: select(accountOpts(), values.toAccountId, { onchange: (e) => { values.toAccountId = e.target.value; } }) }),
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
    const amount = parseAmount(values.amountText);
    if (!amount.ok) errors.amount = amount.error;
    else if (amount.value === null || amount.value === 0) errors.amount = 'Podaj kwotę większą od zera.';
    const candidate = cleanTransaction({
      id: tx ? tx.id : newId('tx'), type: values.type, date: values.date, amount: amount.value,
      person: values.person, accountId: values.accountId, toAccountId: values.toAccountId, categoryId: values.categoryId, note: values.note,
    });
    if (!errors.amount) {
      const err = validateTransaction(candidate, getState());
      if (err) {
        if (/dat/i.test(err)) errors.date = err;
        else if (/docelowe/.test(err)) errors.toAccount = err;
        else if (/konto|Konto/.test(err)) errors.account = err;
        else if (/kategori/i.test(err)) errors.category = err;
        else errors.form = err;
      }
    }
    if (Object.keys(errors).length) {
      render();
      root.querySelector('[aria-invalid="true"]')?.focus();
      return;
    }
    if (!tx) Object.assign(lastAdd, { type: candidate.type, date: candidate.date });
    update((s) => {
      if (tx) s.transactions = s.transactions.map((t) => (t.id === tx.id ? candidate : t));
      else s.transactions.push(candidate);
    });
    toast(tx ? 'Zapisano zmiany.' : 'Dodano wpis.', 'success');
    if (onDone) onDone();
  });

  render();
  return root;
}
