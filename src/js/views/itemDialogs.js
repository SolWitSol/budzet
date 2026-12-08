import { h, openDialog, toast } from '../ui/dom.js';
import { parseAmount } from '../core/money.js';
import { todayISO } from '../core/dates.js';
import { LOCATIONS, DEFAULT_THRESHOLD, validateAccountInput, validateCategoryInput, validateTransaction, cleanTransaction, newId, nextColor } from '../core/model.js';
import { update, getState } from '../store.js';
import { getPref } from '../prefs.js';
import { deletionPlan, deleteAccount } from '../core/accounts.js';
import { formatMoney } from '../core/money.js';
import { isPhysical } from '../core/model.js';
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
        update((s) => { s.accounts.push({ id, archived: false, deleted: false, subs: [], defaultSub: null, ...value }); });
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
        update((s) => { s.categories.push({ id, name, loan: data.get('loan') === 'on', archived: false, track: true, special: null, subs: [], defaultSub: null, color: String(data.get('color')), limit: limit.value || 0 }); });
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

/** Confirmation for removing an account: says what happens to its entries and lets the user move the balance. */
export function deleteAccountDialog(accountId) {
  const plan = deletionPlan(getState(), accountId, todayISO());
  if (!plan) return;
  const { account, balance, entries, mode } = plan;
  openDialog({
    title: `Usuń konto „${account.name}”`,
    id: 'delete-account-dialog',
    build: (close) => {
      const err = errorLine();
      const choice = h('select', { id: 'del-move', name: 'move', 'aria-describedby': 'del-move-hint' },
        h('option', { value: '' }, '— wybierz —'),
        h('option', { value: '@none' }, 'Nie przenoś (saldo przestanie się liczyć)'),
        plan.targets.map((a) => h('option', { value: a.id }, `Przenieś na: ${a.name}`)));
      const lines = [
        mode === 'remove'
          ? 'Konto nigdy nie było używane, więc zostanie całkiem usunięte.'
          : `Konto ma ${entries} wpisów. Zostaną w historii, statystykach i podsumowaniach jako „${account.name} (usunięte)”, ale konto zniknie z list i z sum. Możesz je później przywrócić.`,
        isPhysical(account) && balance !== 0 ? 'To konto fizyczne – jego saldo przestanie się wliczać do „Razem do dyspozycji”.' : null,
      ];
      const form = h('form', { class: 'dialog-form', id: 'delete-account-form', novalidate: true },
        ...lines.filter(Boolean).map((t) => h('p', {}, t)),
        balance !== 0 ? h('div', { class: 'field' },
          h('label', { for: 'del-move' }, `Saldo konta: ${formatMoney(balance)} – co z nim zrobić?`), choice,
          h('p', { class: 'field__hint', id: 'del-move-hint' }, 'Przeniesienie zapisze zwykły przelew na dziś.')) : null,
        err,
        h('div', { class: 'form-actions' },
          h('button', { type: 'submit', class: 'btn btn--danger', id: 'del-confirm' }, 'Usuń konto'),
          h('button', { type: 'button', class: 'btn', onclick: close }, 'Anuluj')));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (balance !== 0 && !choice.value) { err.textContent = 'Wybierz, co zrobić z saldem konta.'; return; }
        let result;
        update((s) => { result = deleteAccount(s, accountId, { moveTo: choice.value && choice.value !== '@none' ? choice.value : null, today: todayISO(), by: getPref('me'), now: Date.now() }); });
        if (result.error) { err.textContent = result.error; return; }
        toast(result.mode === 'remove' ? 'Usunięto konto.' : 'Usunięto konto. Wpisy zostały w historii.', 'success');
        close();
      });
      return form;
    },
  });
}
