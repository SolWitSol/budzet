import { h, openDialog, toast } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { todayISO, isValidDate, formatDate, monthKey } from '../core/dates.js';
import { cleanTransaction, entryProblem, newId, SPECIAL_TARGETS, ROTATING_TARGETS, isSpecialTarget, isRotatingTarget, CARDS, CARD_NONE, CARD_NONE_LABEL } from '../core/model.js';
import { accountBalances, accountStatus, monthStats, limitStatus } from '../core/calc.js';
import { makeRecurring } from '../core/recurring.js';
import { keypadPress, displayAmount, keypadCents } from '../core/keypad.js';
import { update, getState } from '../store.js';
import { getPref } from '../prefs.js';
import { setPaid } from '../core/subs.js';

// Bottom sheet for one entry: tap a tile → type the amount on a big keypad → Zapisz.

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', 'back'];
const KEY_LABEL = { back: '⌫', ',': ',' };

/** Describes the chosen tile: title, color, current situation and the effect of the typed amount. */
function describe(state, kind, target, date) {
  if (kind === 'income') {
    return { title: `Przychód ${target}`, color: target === 'Adam' ? '#38bdf8' : '#f472b6', info: () => '', after: () => null };
  }
  if (kind === 'expense') {
    const cat = state.categories.find((c) => c.id === target);
    const spent = () => monthStats(getState(), monthKey(date())).byCategory.get(target) || 0;
    return {
      title: cat.name, color: cat.color,
      info: () => {
        const l = limitStatus(spent(), cat.limit);
        return cat.limit ? `Limit: zostało ${formatMoney(l.left)} z ${formatMoney(cat.limit)}` : `W tym miesiącu: ${formatMoney(spent())}`;
      },
      after: (cents) => {
        if (!cat.limit || !cents) return null;
        const l = limitStatus(spent() + cents, cat.limit);
        if (l.level === 'over') return { level: 'bad', text: `⚠ Przekroczysz limit o ${formatMoney(-l.left)}` };
        if (l.level === 'warn') return { level: 'warn', text: `⚠ Zostanie ${formatMoney(l.left)} limitu` };
        return null;
      },
    };
  }
  const special = isSpecialTarget(target) ? SPECIAL_TARGETS[target] : null;
  const acc = special || (isRotatingTarget(target) ? ROTATING_TARGETS[target] : null) || state.accounts.find((a) => a.id === target);
  const balance = () => accountBalances(getState(), todayISO()).get(target) ?? 0;
  if (kind === 'deposit') {
    const free = () => monthStats(getState(), monthKey(date())).toDistribute;
    return {
      title: `Wpłata → ${acc.name}`, color: acc.color,
      info: () => `Do rozdysponowania: ${formatMoney(free())}${special ? ' · saldo wpisz w „Salda i waluty”' : ''}`,
      after: (cents) => (cents && free() - cents < 0 ? { level: 'bad', text: `⚠ Więcej niż zostało z przychodów (${formatMoney(free() - cents)})` } : null),
    };
  }
  return {
    title: acc.name, color: acc.color,
    info: () => `Saldo konta: ${formatMoney(balance())}`,
    after: (cents) => {
      if (!cents) return null;
      const left = balance() - cents;
      const status = accountStatus(left, acc.threshold);
      if (status === 'negative') return { level: 'bad', text: `⚠ Konto będzie na minusie (${formatMoney(left)})` };
      if (status === 'low') return { level: 'warn', text: `⚠ Na koncie zostanie tylko ${formatMoney(left)}` };
      return null;
    },
  };
}

/** Modal question "Zapłacone?": resolves true (Tak), false (Nie) or null (Anuluj). Closing it any other way counts as Anuluj. */
function askPaid(title, cents) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'dialog dialog--paid', id: 'paid-dialog', 'aria-labelledby': 'paid-q' },
      h('p', { id: 'paid-q', class: 'paid-q' }, 'Czy ten wydatek jest już zapłacony?'),
      h('p', { class: 'muted' }, `${title}: ${formatMoney(cents)}`),
      h('div', { class: 'paid-q__buttons' },
        h('button', { type: 'button', class: 'paidask__opt paidask__opt--yes is-big', id: 'paid-yes', onclick: () => done(true) }, '✓ Tak'),
        h('button', { type: 'button', class: 'paidask__opt paidask__opt--no is-big', id: 'paid-no', onclick: () => done(false) }, '✕ Nie')),
      h('button', { type: 'button', class: 'btn btn--small', id: 'paid-cancel', onclick: () => done(null) }, 'Anuluj'));
    let finished = false;
    function done(answer) {
      if (finished) return;
      finished = true;
      if (dlg.open) dlg.close();
      dlg.remove();
      resolve(answer);
    }
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(null); }); // Esc / back
    document.body.append(dlg);
    dlg.showModal();
  });
}

export function openEntrySheet({ kind, target }) {
  const state = getState();
  const parent = kind === 'spend' ? state.accounts.find((a) => a.id === target) : kind === 'expense' ? state.categories.find((c) => c.id === target) : null;
  const subs = parent?.subs || [];
  const outsideExpense = kind === 'expense' && parent?.special === 'outside';
  let needsNote = outsideExpense; // "Poza budżetem" (category or card choice) always needs a description
  const v = { amount: '', date: todayISO(), note: '', subId: parent?.defaultSub || '', card: '', repeat: false, showDate: false, showNote: false };
  const info = describe(state, kind, target, () => (isValidDate(v.date) ? v.date : todayISO()));

  openDialog({
    title: info.title, sheet: true, id: 'entry-sheet',
    build: (close) => {
      const root = h('form', { class: 'sheet', novalidate: true, style: `--tc:${info.color}`, 'aria-label': `Nowy wpis: ${info.title}` });
      const infoEl = h('p', { class: 'sheet__info', id: 'sheet-info' });
      const amountEl = h('output', { class: 'sheet__amount', id: 'sheet-amount', 'aria-live': 'polite' });
      const warnEl = h('p', { class: 'sheet__warn', id: 'sheet-warn', role: 'status' });
      const errEl = h('p', { class: 'form-error', id: 'sheet-error', role: 'alert' });
      const saveBtn = h('button', { type: 'submit', class: 'btn btn--primary sheet__save', id: 'sheet-save', disabled: true }, 'Zapisz');
      const dateInput = h('input', { type: 'date', id: 'sheet-date', value: v.date, oninput: (e) => { v.date = e.target.value; refresh(); } });
      const noteInput = h('input', { type: 'text', id: 'sheet-note', maxlength: 200, placeholder: needsNote ? 'Opis (obowiązkowy)' : 'Opis (opcjonalnie)', required: needsNote, 'aria-required': needsNote ? 'true' : null, autocomplete: 'off', oninput: (e) => { v.note = e.target.value; } });
      const dateBox = h('div', { class: 'sheet__extra', hidden: true }, h('label', { class: 'sr-only', for: 'sheet-date' }, 'Data'), dateInput);
      const noteBox = h('div', { class: 'sheet__extra', hidden: !needsNote }, h('label', { class: 'sr-only', for: 'sheet-note' }, 'Opis'), noteInput);
      const dateBtn = h('button', { type: 'button', class: 'chipbtn', id: 'sheet-date-btn', onclick: () => { dateBox.hidden = !dateBox.hidden; if (!dateBox.hidden) dateInput.focus(); } });
      const noteBtn = h('button', { type: 'button', class: 'chipbtn', id: 'sheet-note-btn', hidden: needsNote, onclick: () => { noteBox.hidden = !noteBox.hidden; if (!noteBox.hidden) noteInput.focus(); } }, '＋ Opis');
      const repeat = h('input', { type: 'checkbox', id: 'sheet-repeat', onchange: (e) => { v.repeat = e.target.checked; } });

      // After tapping Zapisz a tracked fixed expense must be answered "Zapłacone? Tak / Nie" (no default; Anuluj goes back without saving).
      const tracked = kind === 'expense' && parent && !parent.special && parent.track !== false;
      const canMarkPaid = () => tracked && (!subs.length || Boolean(v.subId));

      const subRow = subs.length ? h('div', { class: 'subchips', role: 'group', 'aria-label': 'Podkategoria', id: 'sheet-subs' }) : null;
      const drawSubs = () => subRow?.replaceChildren(...subs.map((x) => h('button', {
        type: 'button', class: 'subchip', 'data-sub': x.id, 'aria-pressed': v.subId === x.id ? 'true' : 'false',
        onclick: () => { v.subId = v.subId === x.id ? '' : x.id; drawSubs(); },
      }, x.name)));
      drawSubs();

      // Only for purchases from virtual accounts and "Poza budżetem": which rotating card it was paid with (optional, one tap; tap again to clear).
      const cardRow = (kind === 'spend' && parent && parent.location !== 'own') || (kind === 'expense' && parent?.special === 'outside') ? h('div', { class: 'subchips cardchips', role: 'group', 'aria-label': 'Zapłacono z konta rotacyjnego', id: 'sheet-cards' }) : null;
      const drawCards = () => cardRow?.replaceChildren(h('span', { class: 'cardchips__label' }, '💳 Rotacyjne:'), ...[...CARDS, CARD_NONE].map((c) => h('button', {
        type: 'button', class: 'subchip', 'data-card': c, 'aria-pressed': v.card === c ? 'true' : 'false',
        onclick: () => { v.card = v.card === c ? '' : c; drawCards(); requireNote(outsideExpense || v.card === CARD_NONE); },
      }, c === CARD_NONE ? CARD_NONE_LABEL : c)));
      drawCards();
      function requireNote(on) {
        needsNote = on;
        noteInput.required = on;
        noteInput.setAttribute('aria-required', on ? 'true' : 'false');
        noteInput.placeholder = on ? 'Opis (obowiązkowy)' : 'Opis (opcjonalnie)';
        if (on) noteBox.hidden = false;
        noteBtn.hidden = on;
      }

      function refresh() {
        const cents = keypadCents(v.amount);
        amountEl.textContent = displayAmount(v.amount);
        amountEl.classList.toggle('is-empty', !v.amount);
        saveBtn.disabled = cents <= 0;
        infoEl.textContent = info.info();
        const w = info.after(cents);
        warnEl.textContent = w ? w.text : '';
        warnEl.className = `sheet__warn${w ? ` sheet__warn--${w.level}` : ''}`;
        dateBtn.textContent = v.date === todayISO() ? '📅 Dziś' : `📅 ${isValidDate(v.date) ? formatDate(v.date) : '?'}`;
        errEl.textContent = '';
      }

      const press = (key) => { v.amount = keypadPress(v.amount, key); refresh(); };

      root.append(
        h('div', { class: 'sheet__head' },
          h('span', { class: 'sheet__dot', 'aria-hidden': 'true' }),
          h('div', { class: 'sheet__titles' }, h('strong', { class: 'sheet__title' }, info.title), infoEl)),
        subRow, cardRow,
        amountEl, warnEl,
        h('div', { class: 'keypad', role: 'group', 'aria-label': 'Klawiatura kwoty' },
          KEYS.map((k) => h('button', { type: 'button', class: `key${k === 'back' ? ' key--back' : ''}`, 'data-key': k, 'aria-label': k === 'back' ? 'Usuń cyfrę' : k === ',' ? 'Przecinek' : k, onclick: () => press(k) }, KEY_LABEL[k] || k))),
        h('div', { class: 'sheet__opts' }, dateBtn, noteBtn,
          h('label', { class: 'chipbtn chipbtn--check' }, repeat, h('span', {}, '🔁 Co miesiąc'))),
        dateBox, noteBox, errEl, saveBtn);

      root.addEventListener('submit', async (e) => {
        e.preventDefault();
        const cents = keypadCents(v.amount);
        const tx = cleanTransaction({
          id: newId('tx'), type: kind, date: v.date, amount: cents, note: v.note,
          person: kind === 'income' ? target : undefined,
          accountId: kind === 'spend' || kind === 'deposit' ? target : undefined,
          categoryId: kind === 'expense' ? target : undefined,
          subId: v.subId || undefined,
          card: v.card || undefined,
          by: getPref('me'), at: Date.now(),
        });
        const problem = entryProblem(tx, getState());
        if (problem) { errEl.textContent = problem; if (needsNote) noteInput.focus(); return; }
        let markPaid = false;
        if (canMarkPaid()) {
          const answer = await askPaid(`${info.title}${v.subId ? ` › ${subs.find((x) => x.id === v.subId)?.name}` : ''}`, cents);
          if (answer === null) return; // cancelled: back to the keypad, nothing saved
          markPaid = answer;
        }
        const paidMonth = monthKey(v.date);
        const recurringId = v.repeat ? newId('rec') : null;
        const warning = info.after(cents);
        update((s) => {
          s.transactions.push(tx);
          if (markPaid) setPaid(s, paidMonth, target, v.subId || '', true);
          if (recurringId) s.recurring.push(makeRecurring(tx, recurringId));
        });
        close();
        const sign = kind === 'income' ? '+' : '−';
        toast(`Zapisano: ${info.title}${v.subId ? ` › ${subs.find((x) => x.id === v.subId)?.name}` : ''} ${sign}${formatMoney(cents)}${recurringId ? ' · co miesiąc' : ''}${warning ? ` ${warning.text}` : ''}`, warning?.level === 'bad' ? 'error' : 'success', {
          label: 'Cofnij',
          onclick: () => update((s) => {
            s.transactions = s.transactions.filter((t) => t.id !== tx.id);
            if (markPaid) setPaid(s, paidMonth, target, v.subId || '', false);
            if (recurringId) s.recurring = s.recurring.filter((r) => r.id !== recurringId);
          }),
        });
      });

      // Typing on a computer keyboard works too (digits, comma, Backspace); Enter saves.
      root.addEventListener('keydown', (e) => {
        if (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (/^[0-9,.]$/.test(e.key)) { e.preventDefault(); press(e.key); } else if (e.key === 'Backspace') { e.preventDefault(); press('back'); }
      });

      refresh();
      return root;
    },
  });
}
