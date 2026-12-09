import { accountIcon } from '../ui/icons.js';
import { h, toast } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { todayISO, isValidDate, monthKey, monthLabel } from '../core/dates.js';
import { PEOPLE, SPECIAL_TARGETS, ROTATING_TARGETS } from '../core/model.js';
import { monthStats } from '../core/calc.js';
import { buildBulkTransactions, pendingDelta } from '../core/bulk.js';
import { update, getState } from '../store.js';
import { getPref } from '../prefs.js';
import { activeAccounts, activeCategories } from './common.js';

// Quick entry: every income source, category and account has its own amount field, all visible at once.

const safeId = (key) => `q-${key.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

export function bulkForm() {
  const state = getState();
  const groups = [
    { title: 'Przychody', kind: 'income', items: PEOPLE.map((p) => ({ target: p, label: p })) },
    { title: 'Wydatki stałe', kind: 'expense', items: activeCategories(state).filter((c) => !c.special).map((c) => ({ target: c.id, label: c.name, subs: c.subs })) },
    { title: 'Wpłaty na konta wirtualne', kind: 'deposit', items: [...activeAccounts(state).map((a) => ({ target: a.id, label: a.name, color: a.color, ref: a })), ...Object.entries(SPECIAL_TARGETS).map(([id, t]) => ({ target: id, label: t.name, color: t.color, ref: { id, name: t.name, color: t.color } })), ...Object.entries(ROTATING_TARGETS).map(([id, t]) => ({ target: id, label: t.name, color: t.color, ref: { id, name: t.name, color: t.color } }))] },
    { title: 'Wydatki z kont wirtualnych', kind: 'spend', items: activeAccounts(state).map((a) => ({ target: a.id, label: a.name, color: a.color, subs: a.subs, ref: a })) },
  ].filter((g) => g.items.length);

  const rows = [];
  const dateInput = h('input', { type: 'date', id: 'q-date', value: todayISO(), required: true, 'aria-describedby': 'q-date-err' });
  const noteInput = h('input', { type: 'text', id: 'q-note', maxlength: 200, placeholder: 'np. wypłata, rachunki za grudzień' });
  const dateErr = h('p', { class: 'field__error', id: 'q-date-err' });
  const availEls = [];
  const makeAvail = (id) => { const el = h('div', { class: 'avail', id, 'aria-live': 'polite' }); availEls.push(el); return el; };

  function refreshAvail() {
    const date = dateInput.value;
    const entered = rows.map((r) => ({ kind: r.kind, text: r.input.value }));
    for (const el of availEls) {
      if (!isValidDate(date)) { el.replaceChildren(); continue; }
      const key = monthKey(date);
      const now = monthStats(getState(), key).toDistribute;
      const after = now + pendingDelta(entered);
      el.className = `avail${after < 0 ? ' avail--over' : ''}`;
      el.replaceChildren(...[
        h('span', {}, `Do rozdysponowania (${monthLabel(key)}): `), h('strong', { 'data-cents': now }, formatMoney(now)),
        after !== now ? h('span', {}, ' → po zapisie: ', h('strong', { 'data-cents': after, class: 'avail__after' }, formatMoney(after))) : null,
        after < 0 ? h('span', { class: 'avail__warn' }, ' ⚠ Więcej niż zostało z przychodów wspólnych.') : null].filter(Boolean));
    }
  }

  const sections = groups.map((g) => h('fieldset', { class: 'quick__group', 'data-kind': g.kind },
    h('legend', {}, g.title),
    g.kind === 'deposit' ? makeAvail('q-avail-deposit') : null,
    g.items.flatMap((item) => {
      // An item with sub-categories gets one field per sub-category (grouped under its name) plus one for "no sub-category".
      const fields = item.subs?.length
        ? [{ subId: '', label: `${item.label} – bez podkategorii`, head: item }, ...item.subs.map((s) => ({ subId: s.id, label: s.name, sub: true }))]
        : [{ subId: '', label: item.label, color: item.color }];
      return fields.map((field) => {
        const key = `${g.kind}:${item.target}${field.subId ? `:${field.subId}` : ''}`;
        const id = safeId(key);
        const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', id, class: 'quick__input', placeholder: '0,00', 'aria-describedby': `${id}-err`, oninput: refreshAvail });
        const err = h('p', { class: 'field__error', id: `${id}-err` });
        rows.push({ key, kind: g.kind, target: item.target, subId: field.subId, input, err });
        const dotColor = field.color || (field.head ? item.color : null);
        return h('div', { class: `quick__row${field.sub ? ' quick__row--sub' : ''}${field.head ? ' quick__row--head' : ''}`, 'data-parent': item.subs?.length ? item.target : null },
          h('label', { for: id }, dotColor && item.ref ? accountIcon(item.ref, 'sm') : dotColor ? h('span', { class: 'acc-card__dot', style: `background:${dotColor};color:${dotColor}`, 'aria-hidden': 'true' }) : null, field.label),
          input, err);
      });
    })));

  dateInput.addEventListener('input', refreshAvail);
  const form = h('form', { class: 'quick', id: 'quick-form', novalidate: true, 'aria-label': 'Szybki wpis' },
    h('div', { class: 'quick__meta' },
      h('div', { class: 'field' }, h('label', { for: 'q-date' }, 'Data wpisów'), dateInput, dateErr),
      h('div', { class: 'field' }, h('label', { for: 'q-note' }, 'Opis (opcjonalnie, dla wszystkich)'), noteInput)),
    sections,
    makeAvail('q-avail-total'),
    h('div', { class: 'form-actions quick__actions' },
      h('button', { type: 'submit', class: 'btn btn--primary' }, 'Zapisz wszystko'),
      h('button', { type: 'reset', class: 'btn' }, 'Wyczyść pola')),
    h('p', { class: 'muted' }, 'Wypełnij tylko potrzebne pola – puste są pomijane. Enter zapisuje. Każda kwota tworzy osobny wpis z wybraną datą. Przeniesienia między kontami dodasz w zakładce „Wpisy”.'));

  form.addEventListener('reset', () => setTimeout(() => { for (const r of rows) { r.err.textContent = ''; r.input.removeAttribute('aria-invalid'); } refreshAvail(); }, 0));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const { txs, errors } = buildBulkTransactions(getState(), {
      date: dateInput.value, note: noteInput.value.trim(), by: getPref('me'),
      rows: rows.map((r) => ({ key: r.key, kind: r.kind, target: r.target, subId: r.subId, text: r.input.value })),
    });
    dateErr.textContent = errors.date || '';
    if (errors.date) dateInput.setAttribute('aria-invalid', 'true'); else dateInput.removeAttribute('aria-invalid');
    for (const r of rows) {
      r.err.textContent = errors[r.key] || '';
      if (errors[r.key]) r.input.setAttribute('aria-invalid', 'true'); else r.input.removeAttribute('aria-invalid');
    }
    if (Object.keys(errors).length) {
      form.querySelector('[aria-invalid="true"]')?.focus();
      toast('Popraw zaznaczone pola – nic nie zostało zapisane.', 'error');
      return;
    }
    if (!txs.length) { toast('Wpisz przynajmniej jedną kwotę.', 'error'); return; }
    update((s) => { s.transactions.push(...txs); });
    toast(`Zapisano ${txs.length} ${txs.length === 1 ? 'wpis' : txs.length < 5 ? 'wpisy' : 'wpisów'}.`, 'success');
  });

  refreshAvail();
  return form;
}
