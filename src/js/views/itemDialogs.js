import { h, openDialog, toast } from '../ui/dom.js';
import { parseAmount } from '../core/money.js';
import { todayISO } from '../core/dates.js';
import { LOCATIONS, DEFAULT_THRESHOLD, validateAccountInput, validateCategoryInput, validateTransaction, cleanTransaction, newId, nextColor } from '../core/model.js';
import { update, getState } from '../store.js';
import { getPref } from '../prefs.js';
import { colorPicker, chipGroup, activeAccounts } from './common.js';
import { entryForm } from './entryForm.js';

// Small windows opened from the start screen and the account list: new account, new category, transfer, edit entry.

const errorLine = () => h('p', { class: 'form-error', role: 'alert' });

function field(label, input, id) {
  return h('div', { class: 'field' }, h('label', { for: id }, label), input);
}

export function newAccountDialog({ onAdded = null } = {}) {
  const state = getState();
  openDialog({
    title: 'Nowe konto wirtualne',
    build: (close) => {
      const err = errorLine();
      const loc = { value: 'oko' };
      const locGroup = () => chipGroup({ legend: 'Gdzie leżą pieniądze', id: 'na-loc', name: 'na-loc', value: loc.value, options: Object.entries(LOCATIONS), onchange: (v) => { loc.value = v; } });
      const form = h('form', { class: 'dialog-form', id: 'new-account-dialog', novalidate: true },
        field('Nazwa', h('input', { id: 'na-name', name: 'name', type: 'text', maxlength: 40, autocomplete: 'off', required: true }), 'na-name'),
        locGroup(),
        colorPicker({ value: nextColor(state), id: 'na-color' }),
        err,
        h('div', { class: 'form-actions' }, h('button', { type: 'submit', class: 'btn btn--primary', id: 'na-save' }, 'Dodaj konto'), h('button', { type: 'button', class: 'btn', onclick: close }, 'Anuluj')));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const data = new FormData(form);
        const value = { name: String(data.get('name') || '').trim(), location: loc.value, opening: 0, threshold: DEFAULT_THRESHOLD, color: String(data.get('color')) };
        const problem = validateAccountInput(value, getState());
        if (problem) { err.textContent = problem; return; }
        const id = newId('acc');
        update((s) => { s.accounts.push({ id, archived: false, ...value }); });
        toast(`Dodano konto „${value.name}”.`, 'success');
        close();
        if (onAdded) onAdded(id);
      });
      setTimeout(() => form.querySelector('#na-name')?.focus(), 50);
      return form;
    },
  });
}

export function newCategoryDialog({ onAdded = null } = {}) {
  const state = getState();
  openDialog({
    title: 'Nowa kategoria wydatków',
    build: (close) => {
      const err = errorLine();
      const form = h('form', { class: 'dialog-form', id: 'new-category-dialog', novalidate: true },
        field('Nazwa', h('input', { id: 'nc-name', name: 'name', type: 'text', maxlength: 40, autocomplete: 'off', required: true }), 'nc-name'),
        field('Limit miesięczny (zł, opcjonalnie)', h('input', { id: 'nc-limit', name: 'limit', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'bez limitu' }), 'nc-limit'),
        colorPicker({ value: nextColor(state), id: 'nc-color' }),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'loan' }), 'to jest kredyt (liczy się do „Kredyty ogółem”)'),
        err,
        h('div', { class: 'form-actions' }, h('button', { type: 'submit', class: 'btn btn--primary', id: 'nc-save' }, 'Dodaj kategorię'), h('button', { type: 'button', class: 'btn', onclick: close }, 'Anuluj')));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const data = new FormData(form);
        const name = String(data.get('name') || '').trim();
        const limit = parseAmount(data.get('limit'));
        const problem = validateCategoryInput({ name }, getState()) || (limit.ok ? null : `Limit: ${limit.error}`);
        if (problem) { err.textContent = problem; return; }
        const id = newId('cat');
        update((s) => { s.categories.push({ id, name, loan: data.get('loan') === 'on', archived: false, color: String(data.get('color')), limit: limit.value || 0 }); });
        toast(`Dodano kategorię „${name}”.`, 'success');
        close();
        if (onAdded) onAdded(id);
      });
      setTimeout(() => form.querySelector('#nc-name')?.focus(), 50);
      return form;
    },
  });
}

/** Transfer between two virtual accounts, from a small window (no separate screen). */
export function transferDialog() {
  const accounts = activeAccounts(getState());
  openDialog({
    title: 'Przelew między kontami',
    build: (close) => {
      const v = { from: '', to: '' };
      const err = errorLine();
      const chips = () => [
        chipGroup({ legend: 'Z konta', id: 'tr-from', name: 'tr-from', value: v.from, options: accounts.map((a) => [a.id, a.name, a.color]), onchange: (x) => { v.from = x; } }),
        chipGroup({ legend: 'Na konto', id: 'tr-to', name: 'tr-to', value: v.to, options: accounts.map((a) => [a.id, a.name, a.color]), onchange: (x) => { v.to = x; } })];
      const amount = h('input', { id: 'tr-amount', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00' });
      const date = h('input', { id: 'tr-date', type: 'date', value: todayISO() });
      const form = h('form', { class: 'dialog-form', id: 'transfer-form', novalidate: true },
        ...chips(), field('Kwota (zł)', amount, 'tr-amount'), field('Data', date, 'tr-date'), err,
        h('div', { class: 'form-actions' }, h('button', { type: 'submit', class: 'btn btn--primary', id: 'tr-save' }, 'Przelej'), h('button', { type: 'button', class: 'btn', onclick: close }, 'Anuluj')));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const parsed = parseAmount(amount.value);
        if (!parsed.ok) { err.textContent = parsed.error; return; }
        const tx = cleanTransaction({ id: newId('tx'), type: 'transfer', date: date.value, amount: parsed.value ?? 0, note: '', accountId: v.from, toAccountId: v.to, by: getPref('me'), at: Date.now() });
        const problem = validateTransaction(tx, getState());
        if (problem) { err.textContent = problem; return; }
        update((s) => { s.transactions.push(tx); });
        toast('Zapisano przelew.', 'success', { label: 'Cofnij', onclick: () => update((s) => { s.transactions = s.transactions.filter((t) => t.id !== tx.id); }) });
        close();
      });
      return form;
    },
  });
}

export function editEntryDialog(tx) {
  openDialog({ title: 'Edytuj wpis', build: (close) => entryForm({ tx, idPrefix: 'edit', onDone: close }) });
}
