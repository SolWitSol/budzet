import { h, toast } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { todayISO, formatDate, isValidDate, addDays } from '../core/dates.js';
import { accountBalances, balanceSettingOn, rotatingBalance } from '../core/calc.js';
import { ROTATING_TARGETS } from '../core/model.js';
import { applyBalanceSettings } from '../core/bulk.js';
import { update, getState } from '../store.js';
import { section } from './common.js';

// "Set current balances": corrects every virtual account at once without fake income or expenses.

export function setBalancesSection(ui, rerender) {
  const state = getState();
  if (!ui.setBalances.date) ui.setBalances.date = todayISO();
  const date = ui.setBalances.date;
  const nextYear = Number(todayISO().slice(0, 4)) + 1;
  const accounts = state.accounts.filter((a) => !a.archived && !a.deleted);
  // Balance just before the setting of that day, so the user sees what is being corrected.
  const dayBefore = isValidDate(date) ? addDays(date, -1) : null;
  const before = dayBefore ? accountBalances(state, dayBefore) : new Map();
  const after = isValidDate(date) ? accountBalances(state, date) : new Map();

  const rows = [];
  const dateErr = h('p', { class: 'field__error', id: 'sb-date-err' });
  const form = h('form', { class: 'quick', id: 'set-balances', novalidate: true, 'aria-label': 'Ustaw salda kont' },
    h('div', { class: 'quick__meta' },
      h('div', { class: 'field' }, h('label', { for: 'sb-date' }, 'Saldo na dzień (początek dnia)'),
        h('input', { type: 'date', id: 'sb-date', value: date, 'aria-describedby': 'sb-date-err', onchange: (e) => { ui.setBalances.date = e.target.value; rerender(); } }), dateErr),
      h('div', { class: 'field' }, h('span', { class: 'field__label' }, 'Szybki wybór'),
        h('div', { class: 'form-actions' },
          h('button', { type: 'button', class: 'btn btn--small', onclick: () => { ui.setBalances.date = `${nextYear}-01-01`; rerender(); } }, `1 stycznia ${nextYear}`),
          h('button', { type: 'button', class: 'btn btn--small', onclick: () => { ui.setBalances.date = todayISO(); rerender(); } }, 'Dziś')))),
    h('fieldset', { class: 'quick__group', 'data-kind': 'balance' },
      h('legend', {}, 'Konta'),
      accounts.map((a) => {
        const id = `sb-${a.id}`;
        const existing = isValidDate(date) ? balanceSettingOn(state, a.id, date) : null;
        const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', id, class: 'quick__input', placeholder: formatMoney(before.get(a.id) ?? 0).replace(' zł', ''), 'aria-describedby': `${id}-hint ${id}-err` });
        const err = h('p', { class: 'field__error', id: `${id}-err` });
        rows.push({ accountId: a.id, input, err });
        return h('div', { class: 'quick__row' },
          h('label', { for: id }, h('span', { class: 'acc-card__dot', style: `background:${a.color};color:${a.color}`, 'aria-hidden': 'true' }), a.name),
          input,
          h('p', { class: 'field__hint quick__hint', id: `${id}-hint` },
            existing ? `ustawione na ${formatDate(date)}: ${formatMoney(existing.amount)} · ` : '',
            `stan dzień wcześniej: ${formatMoney(before.get(a.id) ?? 0)} · na koniec tego dnia: ${formatMoney(after.get(a.id) ?? 0)}`),
          err);
      })),
    h('fieldset', { class: 'quick__group', 'data-kind': 'balance' },
      h('legend', {}, 'Konta rotacyjne (fizyczne)'),
      Object.values(ROTATING_TARGETS).map((t) => {
        const rid = Object.keys(ROTATING_TARGETS).find((k) => ROTATING_TARGETS[k] === t);
        const id = `sb-rot-${t.card}`;
        const now = isValidDate(date) ? rotatingBalance(state, t.card, date) : 0;
        const existing = isValidDate(date) ? balanceSettingOn(state, rid, date) : null;
        const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', id, class: 'quick__input', placeholder: formatMoney(now).replace(' zł', ''), 'aria-describedby': `${id}-hint ${id}-err` });
        const err = h('p', { class: 'field__error', id: `${id}-err` });
        rows.push({ accountId: rid, input, err });
        return h('div', { class: 'quick__row' },
          h('label', { for: id }, h('span', { class: 'acc-card__dot', style: `background:${t.color};color:${t.color}`, 'aria-hidden': 'true' }), t.name),
          input,
          h('p', { class: 'field__hint quick__hint', id: `${id}-hint` }, existing ? `ustawione na ${formatDate(date)}: ${formatMoney(existing.amount)} · ` : '', `na koniec tego dnia: ${formatMoney(now)} (pula + wpłaty − zapłacone kartą w okresie od 10. do 9.)`),
          err);
      })),
    h('div', { class: 'form-actions quick__actions' }, h('button', { type: 'submit', class: 'btn btn--primary' }, 'Ustaw salda')),
    h('p', { class: 'muted' }, 'Wpisz aktualny stan tylko tych kont, które chcesz zmienić – puste pola zostają bez zmian. To nie jest przychód ani wydatek: nie zmienia statystyk, wydatków ani kwoty do rozdysponowania, zmienia tylko saldo (a przez nie oszczędności i „Razem do dyspozycji”). Wpisy z tego dnia i późniejsze liczą się od nowego salda. Ustawienie można usunąć w zakładce „Wpisy”. Salda ING, OKO, ŻR i walut ustawiasz w „Salda i waluty”.'));

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    // Validate on a copy first so a typo never saves half of the balances.
    const draft = structuredClone(getState());
    const result = applyBalanceSettings(draft, { date: form.querySelector('#sb-date').value, rows: rows.map((r) => ({ accountId: r.accountId, text: r.input.value })) });
    dateErr.textContent = result.errors.date || '';
    for (const r of rows) {
      r.err.textContent = result.errors[r.accountId] || '';
      if (result.errors[r.accountId]) r.input.setAttribute('aria-invalid', 'true'); else r.input.removeAttribute('aria-invalid');
    }
    if (Object.keys(result.errors).length) { toast('Popraw zaznaczone pola – nic nie zostało zapisane.', 'error'); return; }
    if (!result.count) { toast('Wpisz saldo przynajmniej jednego konta.', 'error'); return; }
    update((s) => { s.transactions = draft.transactions; });
    toast(`Ustawiono saldo ${result.count} ${result.count === 1 ? 'konta' : 'kont'} na ${formatDate(form.querySelector('#sb-date').value)}.`, 'success');
  });

  return section('Ustaw salda kont wirtualnych', form);
}
