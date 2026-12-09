import { monthKey, addMonths, formatDate, pad2 } from './dates.js';
import { CARDS, CARD_NONE, targetInfo } from './model.js';

// Reports are counted from the 10th of a month to the 9th of the next one (the day the rotating cards are settled).

export const REPORT_DAY = 10;

/** Key of the report period a date belongs to: the month in which the period starts ('2026-12' = 10.12.2026 – 9.01.2027). */
export function periodKey(date) {
  return Number(date.slice(8, 10)) >= REPORT_DAY ? monthKey(date) : addMonths(monthKey(date), -1);
}

export function periodRange(key) {
  return { from: `${key}-${pad2(REPORT_DAY)}`, to: `${addMonths(key, 1)}-${pad2(REPORT_DAY - 1)}` };
}

export function periodLabel(key) {
  const { from, to } = periodRange(key);
  return `${formatDate(from)} – ${formatDate(to)}`;
}

/** Period keys from the first entry up to the one containing `today`, newest first. */
export function periodKeys(state, today) {
  const current = periodKey(today);
  const first = state.transactions.reduce((m, t) => (t.date < m ? t.date : m), today);
  const keys = [];
  for (let k = current; k >= periodKey(first); k = addMonths(k, -1)) keys.push(k);
  return keys;
}

/** Spending from a virtual account or "Poza budżetem" – the only entries a rotating card could have paid. */
export function canBeCardPayment(state, t) {
  if (t.type === 'spend') { const acc = state.accounts.find((a) => a.id === t.accountId); return Boolean(acc) && acc.location !== 'own'; } // pools and rotating accounts are not paid by card
  if (t.type === 'expense') return state.categories.find((c) => c.id === t.categoryId)?.special === 'outside';
  return false;
}

export const isUnexplained = (state, t) => canBeCardPayment(state, t) && !t.card;

function rowLabel(state, t) {
  const parent = t.type === 'spend' ? state.accounts.find((a) => a.id === t.accountId) : state.categories.find((c) => c.id === t.categoryId);
  const name = t.type === 'spend' ? targetInfo(state, t.accountId).name : parent?.name ?? '?';
  const sub = t.subId ? parent?.subs?.find((x) => x.id === t.subId)?.name : null;
  return sub ? `${name} › ${sub}` : name;
}

/**
 * What to transfer to each rotating card for the period, and the spending nobody said anything about.
 * Pure memo: the amounts are already counted on the virtual accounts / in "Poza budżetem".
 */
export function periodReport(state, key) {
  const { from, to } = periodRange(key);
  const inPeriod = state.transactions.filter((t) => t.date >= from && t.date <= to && canBeCardPayment(state, t));
  const cards = CARDS.map((card) => {
    const byLabel = new Map();
    for (const t of inPeriod.filter((x) => x.card === card)) byLabel.set(rowLabel(state, t), (byLabel.get(rowLabel(state, t)) || 0) + t.amount);
    const rows = [...byLabel].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
    return { card, total: rows.reduce((s, r) => s + r.value, 0), rows };
  });
  const unexplained = inPeriod.filter((t) => !t.card).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
    .map((t) => ({ tx: t, label: rowLabel(state, t) }));
  return { key, from, to, cards, unexplained, unexplainedTotal: unexplained.reduce((s, r) => s + r.tx.amount, 0), notFromCard: inPeriod.filter((t) => t.card === CARD_NONE).length };
}

/**
 * Sets who paid an entry (a card name or CARD_NONE = "Poza budżetem"). Returns false when the entry does not exist,
 * or when "Poza budżetem" is chosen and the entry has no description (and none is given).
 */
export function assignCard(state, txId, card, note = '') {
  const t = state.transactions.find((x) => x.id === txId);
  if (!t || !(CARDS.includes(card) || card === CARD_NONE)) return false;
  const text = String(note || '').trim().slice(0, 200);
  if (card === CARD_NONE && !text && !String(t.note || '').trim()) return false;
  if (text) t.note = t.note ? `${t.note} · ${text}` : text;
  t.card = card;
  return true;
}
