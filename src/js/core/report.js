import { monthKey, addMonths, formatDate, pad2, lastDayOfMonth } from './dates.js';
import { CARDS, CARD_NONE, targetInfo } from './model.js';

// Reports are counted from the start day (default the 10th) of a month to the day before it in the next month (the day the rotating
// cards are settled). The start day is one setting: state.settings.reportDay (1–28, changed in Ustawienia).

export const REPORT_DAY = 10;
export const MAX_REPORT_DAY = 28;

/** Start day of the report period for this data. */
export function reportDay(state) {
  const d = state?.settings?.reportDay;
  return Number.isInteger(d) && d >= 1 && d <= MAX_REPORT_DAY ? d : REPORT_DAY;
}

/** Key of the report period a date belongs to: the month in which the period starts ('2026-12' = 10.12.2026 – 9.01.2027). */
export function periodKey(date, day = REPORT_DAY) {
  return Number(date.slice(8, 10)) >= day ? monthKey(date) : addMonths(monthKey(date), -1);
}

export function periodRange(key, day = REPORT_DAY) {
  return { from: `${key}-${pad2(day)}`, to: day === 1 ? lastDayOfMonth(key) : `${addMonths(key, 1)}-${pad2(day - 1)}` };
}

export function periodLabel(key, day = REPORT_DAY) {
  const { from, to } = periodRange(key, day);
  return `${formatDate(from)} – ${formatDate(to)}`;
}

/** "od 10. do 9." – the period in words, for headings. */
export function periodDays(day) {
  return day === 1 ? 'od 1. do końca miesiąca' : `od ${day}. do ${day - 1}.`;
}

/** Period keys from the first entry up to the one containing `today`, newest first. */
export function periodKeys(state, today) {
  const day = reportDay(state);
  const current = periodKey(today, day);
  const first = state.transactions.reduce((m, t) => (t.date < m ? t.date : m), today);
  const keys = [];
  for (let k = current; k >= periodKey(first, day); k = addMonths(k, -1)) keys.push(k);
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
  const { from, to } = periodRange(key, reportDay(state));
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

/**
 * Money spent from each virtual account in the period (what has to be moved by hand from the savings, where it physically
 * lies, to the rotating account). Only accounts kept on OKO or ING; purchases from pools, rotating and physical accounts are not part of it.
 */
export function virtualSpendReport(state, key) {
  const { from, to } = periodRange(key, reportDay(state));
  const byAccount = new Map();
  for (const t of state.transactions) {
    if (t.type !== 'spend' || t.date < from || t.date > to) continue;
    const acc = state.accounts.find((a) => a.id === t.accountId);
    if (!acc || acc.location === 'own') continue;
    const entry = byAccount.get(acc.id) || { id: acc.id, name: targetInfo(state, acc.id).name, color: acc.color, location: acc.location, total: 0, subs: new Map() };
    const sub = (t.subId && acc.subs?.find((x) => x.id === t.subId)?.name) || '';
    entry.total += t.amount;
    entry.subs.set(sub, (entry.subs.get(sub) || 0) + t.amount);
    byAccount.set(acc.id, entry);
  }
  const accounts = [...byAccount.values()]
    .map((e) => ({ ...e, rows: [...e.subs].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value) }))
    .sort((a, b) => b.total - a.total);
  const sum = (loc) => accounts.filter((a) => a.location === loc).reduce((n, a) => n + a.total, 0);
  return { key, from, to, accounts, totalOko: sum('oko'), totalIng: sum('ing'), total: accounts.reduce((n, a) => n + a.total, 0) };
}
