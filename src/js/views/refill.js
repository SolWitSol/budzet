import { h, openDialog, toast } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { parseAmount } from '../core/money.js';
import { todayISO } from '../core/dates.js';
import { update, getState } from '../store.js';
import { getPref } from '../prefs.js';
import { buildRefill, undoRefill } from '../core/refill.js';
import { virtualAccounts } from './common.js';
import { openEntrySheet } from './entrySheet.js';

// "Uzupełnij konto rotacyjne": several rows (virtual account · sub-category · amount) → the card is full again.

export function refillDialog(rotatingId) {
  const state = getState();
  const rot = state.accounts.find((a) => a.id === rotatingId);
  const sources = virtualAccounts(state);
  if (!rot || !sources.length) return;
  const rows = [];
  const total = h('output', { class: 'refill__total', id: 'refill-total', 'aria-live': 'polite' });
  const err = h('p', { class: 'form-error', id: 'refill-error', role: 'alert' });
  const list = h('div', { class: 'refill__rows', id: 'refill-rows' });
  const date = h('input', { type: 'date', id: 'refill-date', value: todayISO(), 'aria-label': 'Data uzupełnienia' });

  const sumUp = () => {
    const sum = rows.reduce((s, r) => { const p = parseAmount(r.amount.value); return s + (p.ok && p.value > 0 ? p.value : 0); }, 0);
    total.textContent = `Razem: ${formatMoney(sum)}`;
  };

  function addRow() {
    const account = h('select', { 'aria-label': 'Z konta wirtualnego', class: 'refill__account' }, sources.map((a) => h('option', { value: a.id }, a.name)));
    const subSel = h('select', { 'aria-label': 'Podkategoria', class: 'refill__sub' });
    const fillSubs = () => {
      const a = sources.find((x) => x.id === account.value);
      subSel.replaceChildren(h('option', { value: '' }, a.subs.length ? '(bez podkategorii)' : '—'), ...a.subs.map((s) => h('option', { value: s.id }, s.name)));
      subSel.value = a.defaultSub || '';
      subSel.disabled = !a.subs.length;
    };
    account.addEventListener('change', fillSubs);
    fillSubs();
    const amount = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00', class: 'refill__amount', 'aria-label': 'Kwota (zł)', oninput: sumUp });
    const row = { account, subSel, amount };
    const el = h('div', { class: 'refill__row' }, account, subSel, amount,
      h('button', { type: 'button', class: 'btn btn--icon btn--danger-ghost', 'aria-label': 'Usuń pozycję', onclick: () => { if (rows.length > 1) { rows.splice(rows.indexOf(row), 1); el.remove(); sumUp(); } } }, '✕'));
    rows.push(row);
    list.append(el);
    sumUp();
    return amount;
  }

  openDialog({
    title: `Uzupełnij: ${rot.name}`, id: 'refill-dialog', sheet: true,
    build: (close) => {
      const form = h('form', { class: 'dialog-form', id: 'refill-form', novalidate: true },
        h('p', { class: 'muted' }, 'Zapłaciłeś(-aś) kartą w ciągu miesiąca? Wskaż, z których kont wirtualnych mają pójść te kwoty. Na kontach zapiszą się jako wydatki, a saldo konta rotacyjnego się nie zmieni (wraca do pełnej kwoty).'),
        list,
        h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn btn--small', id: 'refill-add', onclick: () => addRow().focus() }, '＋ Dodaj pozycję'), total),
        h('div', { class: 'field' }, h('label', { for: 'refill-date' }, 'Data'), date),
        err,
        h('div', { class: 'form-actions' }, h('button', { type: 'submit', class: 'btn btn--primary', id: 'refill-save' }, 'Uzupełnij'), h('button', { type: 'button', class: 'btn', onclick: close }, 'Anuluj')),
        h('p', { class: 'refill__alt' },
          h('button', { type: 'button', class: 'linkbtn', id: 'refill-deposit', onclick: () => { close(); openEntrySheet({ kind: 'deposit', target: rotatingId }); } }, 'Uzupełnij zwykłą wpłatą'),
          ' · ',
          h('button', { type: 'button', class: 'linkbtn', id: 'refill-outside', onclick: () => { close(); openEntrySheet({ kind: 'spend', target: rotatingId }); } }, 'Wydatek poza budżetem z tego konta')));
      addRow();
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const result = buildRefill(getState(), rotatingId, rows.map((r) => ({ accountId: r.account.value, subId: r.subSel.value, text: r.amount.value })), { date: date.value, by: getPref('me'), now: Date.now() });
        if (result.error) { err.textContent = result.error; return; }
        update((s) => { s.transactions.push(...result.txs); });
        toast(`Uzupełniono ${rot.name}: ${formatMoney(result.total)} (${result.txs.length} poz.)`, 'success', { label: 'Cofnij', onclick: () => update((s) => { undoRefill(s, result.grp); }) });
        close();
      });
      return form;
    },
  });
}
