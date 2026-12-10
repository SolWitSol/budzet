import { newId, sortByOrder } from './model.js';
import { monthStats } from './calc.js';
import { monthKey } from './dates.js';

// Sub-categories, ordering and "paid" marks of fixed expenses. All functions mutate the given state (call inside update()).

const listOf = (state, kind) => (kind === 'account' ? state.accounts : state.categories);

export function findParent(state, kind, id) {
  return listOf(state, kind).find((x) => x.id === id) || null;
}

const nameClash = (parent, name, ignoreId = null) => parent.subs.some((x) => x.id !== ignoreId && x.name.trim().toLowerCase() === name.trim().toLowerCase());

/** Returns { error } or { sub }. */
export function addSub(state, kind, parentId, name) {
  const parent = findParent(state, kind, parentId);
  const clean = String(name || '').trim();
  if (!parent) return { error: 'Nie znaleziono pozycji.' };
  if (!clean || clean.length > 40) return { error: 'Nazwa podkategorii jest wymagana (maks. 40 znaków).' };
  if (nameClash(parent, clean)) return { error: 'Podkategoria o tej nazwie już istnieje.' };
  const sub = { id: newId('sub'), name: clean };
  parent.subs.push(sub);
  return { sub };
}

export function renameSub(state, kind, parentId, subId, name) {
  const parent = findParent(state, kind, parentId);
  const sub = parent?.subs.find((x) => x.id === subId);
  const clean = String(name || '').trim();
  if (!sub) return 'Nie znaleziono podkategorii.';
  if (!clean || clean.length > 40) return 'Nazwa podkategorii jest wymagana (maks. 40 znaków).';
  if (nameClash(parent, clean, subId)) return 'Podkategoria o tej nazwie już istnieje.';
  sub.name = clean;
  return null;
}

/** Removes a sub-category. Entries that used it stay, just without a sub-category. */
export function removeSub(state, kind, parentId, subId) {
  const parent = findParent(state, kind, parentId);
  if (!parent) return;
  parent.subs = parent.subs.filter((x) => x.id !== subId);
  if (parent.defaultSub === subId) parent.defaultSub = null;
  const key = kind === 'account' ? 'accountId' : 'categoryId';
  for (const t of [...state.transactions, ...state.recurring]) if (t[key] === parentId && t.subId === subId) delete t.subId;
  for (const k of Object.keys(state.paid)) if (k.endsWith(`|${parentId}|${subId}`)) delete state.paid[k];
}

/** The default sub-category is optional: pass null to clear it. */
export function setDefaultSub(state, kind, parentId, subId) {
  const parent = findParent(state, kind, parentId);
  if (!parent) return;
  parent.defaultSub = subId && parent.subs.some((x) => x.id === subId) ? subId : null;
}

/** Moves an item (account, category or sub-category) one place up (-1) or down (+1) among `siblings` (a list you may reorder). */
export function moveInList(list, id, dir) {
  const i = list.findIndex((x) => x.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return false;
  [list[i], list[j]] = [list[j], list[i]];
  return true;
}

/** Moves an account or category among the items of the same group (`ids` = ids of that group in display order). */
export function moveItem(state, kind, id, dir, ids) {
  const list = listOf(state, kind);
  const pos = ids.indexOf(id);
  const neighbour = ids[pos + dir];
  if (pos < 0 || neighbour === undefined) return false;
  const a = list.findIndex((x) => x.id === id);
  const b = list.findIndex((x) => x.id === neighbour);
  [list[a], list[b]] = [list[b], list[a]];
  list.forEach((x, i) => { x.order = i; }); // saved on every item so the order survives merging two devices
  if (kind === 'account') state.accounts = sortByOrder(state.accounts); else state.categories = sortByOrder(state.categories);
  return true;
}

export function moveSub(state, kind, parentId, subId, dir) {
  const parent = findParent(state, kind, parentId);
  return parent ? moveInList(parent.subs, subId, dir) : false;
}

// ---------- paid marks of fixed expenses ----------

export const paidKey = (month, categoryId, subId = '') => (subId ? `${month}|${categoryId}|${subId}` : `${month}|${categoryId}`);

/** Items whose payment is tracked this month: every sub-category of a tracked category, or the category itself when it has none. */
export function paidItems(state) {
  const out = [];
  for (const c of state.categories) {
    if (c.archived || c.special || c.track === false) continue;
    if (c.subs.length) for (const s of c.subs) out.push({ categoryId: c.id, subId: s.id, label: `${c.name} › ${s.name}`, category: c });
    else out.push({ categoryId: c.id, subId: '', label: c.name, category: c });
  }
  return out;
}

export const isPaid = (state, month, categoryId, subId = '') => state.paid[paidKey(month, categoryId, subId)] === true;

export function setPaid(state, month, categoryId, subId, value) {
  const key = paidKey(month, categoryId, subId);
  if (value) state.paid[key] = true; else delete state.paid[key];
}

/**
 * Obligations of a month: tracked items that actually have an amount this month, plus items already marked paid.
 * An item with no entry this month (e.g. a loan instalment that does not fall in it) is not owed, so it never keeps the dot red.
 */
export function obligations(state, month) {
  const bySub = monthStats(state, month).bySub;
  return paidItems(state)
    .map((it) => ({ ...it, amount: bySub.get(`${it.categoryId}/${it.subId}`) || 0, paid: isPaid(state, month, it.categoryId, it.subId) }))
    .filter((it) => it.amount > 0 || it.paid);
}

/** For a category tile: how many of this month's obligations are paid. total 0 = nothing owed this month. */
export function paidSummary(state, month, categoryId) {
  const items = obligations(state, month).filter((x) => x.categoryId === categoryId);
  const paid = items.filter((x) => x.paid).length;
  return { total: items.length, paid, unpaid: items.length - paid };
}

export function unpaidCount(state, month) {
  return obligations(state, month).filter((x) => !x.paid).length;
}

/**
 * Changes the amount of an item listed in "Do zapłaty". Works when the item is a single entry this month; several entries
 * must be changed one by one in "Wpisy". The paid mark is not touched. Returns an error message or null.
 */
export function setDueAmount(state, month, categoryId, subId, cents) {
  if (!Number.isSafeInteger(cents) || cents <= 0) return 'Podaj kwotę większą od zera.';
  const entries = state.transactions.filter((t) => t.type === 'expense' && t.categoryId === categoryId && (t.subId || '') === subId && monthKey(t.date) === month);
  if (!entries.length) return 'Nie znaleziono wpisu.';
  if (entries.length > 1) return 'Ta pozycja ma kilka wpisów w tym miesiącu – zmień je w zakładce „Wpisy”.';
  entries[0].amount = cents;
  return null;
}

/** "Do zapłaty": unpaid items of the month that already have an amount (entered by hand or added by a recurring entry). */
export function dueItems(state, month) {
  const bySub = monthStats(state, month).bySub;
  return paidItems(state)
    .map((it) => ({ ...it, amount: bySub.get(`${it.categoryId}/${it.subId}`) || 0 }))
    .filter((it) => it.amount > 0 && !isPaid(state, month, it.categoryId, it.subId));
}
