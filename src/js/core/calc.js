import { convertCents } from './money.js';
import { lastDayOfMonth, monthKey, monthsOfYear, addDays } from './dates.js';
import { SNAPSHOT_FIELDS, SET_BALANCE, ROTATING_TARGETS } from './model.js';
import { effectiveRate } from './fx.js';
import { periodKey, reportDay } from './report.js';
import { poolAdjustment } from './poolSync.js';

/** Balance of every virtual account after all transactions dated on or before `uptoDate` (null = all). */
export function accountBalances(state, uptoDate = null) {
  const balances = new Map(state.accounts.map((a) => [a.id, a.opening]));
  for (const t of chronological(state.transactions)) {
    if (uptoDate && t.date > uptoDate) continue;
    if (t.type === SET_BALANCE) {
      if (balances.has(t.accountId)) balances.set(t.accountId, t.amount);
    } else if (t.type === 'deposit') add(balances, t.accountId, t.amount);
    else if (t.type === 'spend') add(balances, t.accountId, -t.amount);
    else if (t.type === 'transfer') {
      add(balances, t.accountId, -t.amount);
      add(balances, t.toAccountId, t.amount);
    }
  }
  return balances;
}

/**
 * Date order; a balance setting applies at the START of its day (before other entries that day),
 * so "saldo na 1.01.2027" is the opening state and January entries change it.
 */
function chronological(transactions) {
  return [...transactions].sort((a, b) => (a.date === b.date
    ? Number(b.type === SET_BALANCE) - Number(a.type === SET_BALANCE)
    : a.date.localeCompare(b.date)));
}

/** Latest balance setting for an account on exactly `date`, if any. */
export function balanceSettingOn(state, accountId, date) {
  return state.transactions.find((t) => t.type === SET_BALANCE && t.accountId === accountId && t.date === date) || null;
}

function add(map, key, value) {
  if (map.has(key)) map.set(key, map.get(key) + value);
}

/** 'negative' below zero, 'low' at or under the warning threshold, otherwise 'ok'. Threshold 0 turns the low-balance warning off. */
export function accountStatus(balance, threshold) {
  if (balance < 0) return 'negative';
  if (threshold > 0 && balance <= threshold) return 'low';
  return 'ok';
}

/** Income, outflow and the rest for one month (YYYY-MM). */
export function monthStats(state, key) {
  const stats = {
    month: key, income: 0, incomeByPerson: { Adam: 0, Ada: 0 }, deposits: 0, fixed: 0, loans: 0,
    accountSpend: 0, outflow: 0, left: 0, entries: 0,
    byCategory: new Map(), depositsByAccount: new Map(), spendByAccount: new Map(),
    bySub: new Map(), // 'accountOrCategoryId/subId' (subId empty = no sub-category), spending only
  };
  const loanIds = new Set(state.categories.filter((c) => c.loan).map((c) => c.id));
  for (const t of state.transactions) {
    if (monthKey(t.date) !== key) continue;
    if (t.type === SET_BALANCE) continue; // corrections are not budget activity
    stats.entries += 1;
    switch (t.type) {
      case 'income':
        stats.income += t.amount;
        stats.incomeByPerson[t.person] = (stats.incomeByPerson[t.person] || 0) + t.amount;
        break;
      case 'deposit':
        stats.deposits += t.amount;
        inc(stats.depositsByAccount, t.accountId, t.amount);
        break;
      case 'spend':
        stats.accountSpend += t.amount;
        inc(stats.spendByAccount, t.accountId, t.amount);
        inc(stats.bySub, `${t.accountId}/${t.subId || ''}`, t.amount);
        break;
      case 'expense':
        stats.fixed += t.amount;
        if (loanIds.has(t.categoryId)) stats.loans += t.amount;
        inc(stats.byCategory, t.categoryId, t.amount);
        inc(stats.bySub, `${t.categoryId}/${t.subId || ''}`, t.amount);
        break;
      default:
        break; // transfers move money between accounts, they are not spending
    }
  }
  // Two views that must never be added together (that would count the same złoty twice):
  // outflow  = money leaving the monthly budget: deposits to virtual accounts + fixed expenses;
  // spending = money actually spent on things: fixed expenses + purchases paid from virtual accounts.
  stats.outflow = stats.deposits + stats.fixed;
  stats.spending = stats.fixed + stats.accountSpend;
  stats.left = stats.income - stats.outflow;
  // Deposits to virtual accounts may only come from the shared income, after fixed expenses.
  stats.toDistribute = stats.income - stats.fixed - stats.deposits;
  return stats;
}

function inc(map, key, value) {
  map.set(key, (map.get(key) || 0) + value);
}

/**
 * Bank/cash balances for a month. Each field carries forward the latest value entered
 * in that month or earlier, so a forgotten field does not drop to zero.
 */
export function resolveSnapshot(state, key) {
  const result = {};
  for (const f of [...SNAPSHOT_FIELDS, 'usdRate', 'eurRate']) result[f] = { value: null, from: null, at: null };
  for (const sn of state.snapshots) {
    if (sn.month > key) break; // snapshots are kept sorted by month
    for (const f of Object.keys(result)) {
      if (sn[f] !== null && sn[f] !== undefined) result[f] = { value: sn[f], from: sn.month, at: sn.at ?? null };
    }
  }
  return result;
}

/**
 * Money on a rotating account (Adam / Ada) at the end of `date`.
 * base = opening pool + deposits, where a balance setting ("Ustaw salda") of V on day D makes the base V + what the card
 * had paid in D's report period before D (so history never changes when a balance is set later).
 * balance = base − what the card paid in the current report period (10th – 9th) so far; the missing part is
 * transferred on the 10th, so earlier periods are settled.
 */
export function rotatingBalance(state, card, date) {
  const id = Object.keys(ROTATING_TARGETS).find((k) => ROTATING_TARGETS[k].card === card);
  const day = reportDay(state);
  const cardSpends = state.transactions.filter((t) => t.card === card && (t.type === 'spend' || t.type === 'expense'));
  const spentInPeriod = (period, untilDate, inclusive) => cardSpends
    .filter((t) => periodKey(t.date, day) === period && (inclusive ? t.date <= untilDate : t.date < untilDate))
    .reduce((s, t) => s + t.amount, 0);
  let base = state.settings.rotatingPool?.[card] ?? 0;
  // A transfer into the rotating account adds to its base, a transfer out of it takes from it (like a deposit / a withdrawal).
  const touches = (t) => t.date <= date && ((t.accountId === id && (t.type === 'deposit' || t.type === 'spend' || t.type === SET_BALANCE || t.type === 'transfer')) || (t.type === 'transfer' && t.toAccountId === id));
  const events = chronological(state.transactions.filter(touches));
  for (const e of events) {
    if (e.type === 'deposit') base += e.amount;
    else if (e.type === 'spend') base -= e.amount; // paid straight from the rotating account (not a card payment tagged on another account)
    else if (e.type === 'transfer') base += e.toAccountId === id ? e.amount : -e.amount;
    else base = e.amount + spentInPeriod(periodKey(e.date, day), e.date, false);
  }
  return base - spentInPeriod(periodKey(date, day), date, true);
}

/**
 * Full money position at the end of `key` month, or "now" when `uptoDate` is today.
 * razem = ING + OKO + accounts kept elsewhere + ŻR + cash in USD/EUR (in PLN).
 * Accounts on OKO/ING are already inside those bank balances, so they are not added twice.
 */
export function position(state, { month, uptoDate = null, useSnapshotRates = false }) {
  const date = uptoDate || lastDayOfMonth(month);
  const balances = accountBalances(state, date);
  const sums = { oko: 0, ing: 0, own: 0 };
  // Removed accounts no longer count: a removed virtual account returns its money to the savings, a removed physical one drops out.
  for (const a of state.accounts) if (!a.deleted) sums[a.location] += balances.get(a.id);
  const snap = resolveSnapshot(state, month);
  // Bank balances (OKO / ING / ŻR) = the last typed value + transfers / pool purchases entered after it was typed (see poolSync.js).
  const val = (f) => (snap[f].value ?? 0) + (snap[f].value !== null ? poolAdjustment(state, f, snap[f].at, date) : 0);

  const rates = {};
  for (const cur of ['USD', 'EUR']) {
    const snapRate = snap[`${cur.toLowerCase()}Rate`].value;
    const current = effectiveRate(state.fx[cur]);
    rates[cur] = useSnapshotRates && snapRate ? { rate: snapRate, source: 'snapshot', date: null } : current;
  }
  const usdPLN = rates.USD.rate ? convertCents(val('usd'), rates.USD.rate) : 0;
  const eurPLN = rates.EUR.rate ? convertCents(val('eur'), rates.EUR.rate) : 0;
  const missingRates = ['USD', 'EUR'].filter((c) => !rates[c].rate && val(c.toLowerCase()) > 0);

  const rotatingBy = { Adam: rotatingBalance(state, 'Adam', date), Ada: rotatingBalance(state, 'Ada', date) };
  const rotating = rotatingBy.Adam + rotatingBy.Ada;

  const oko = val('oko');
  const ing = val('ing');
  const zr = val('zr');
  const virtualTotal = sums.oko + sums.ing; // physical (own) accounts are counted separately
  return {
    month, date, balances, snapshot: snap, rates, missingRates,
    oko, ing, zr, usd: val('usd'), eur: val('eur'), usdPLN, eurPLN,
    virtualOnOko: sums.oko, virtualOnIng: sums.ing, virtualOwn: sums.own, virtualTotal,
    savings: oko - sums.oko,
    ingFree: ing - sums.ing,
    cash: zr + usdPLN + eurPLN,
    rotating, rotatingBy,
    total: ing + oko + sums.own + zr + usdPLN + eurPLN + rotating,
    hasSnapshot: SNAPSHOT_FIELDS.some((f) => snap[f].value !== null),
  };
}

/** Aggregated stats for a calendar year. */
export function yearStats(state, year) {
  const months = monthsOfYear(year).map((k) => monthStats(state, k));
  const totals = {
    income: 0, incomeAdam: 0, incomeAda: 0, deposits: 0, fixed: 0, loans: 0, accountSpend: 0, outflow: 0, spending: 0, left: 0,
    byCategory: new Map(), depositsByAccount: new Map(), spendByAccount: new Map(), bySub: new Map(),
  };
  for (const m of months) {
    totals.income += m.income;
    totals.incomeAdam += m.incomeByPerson.Adam || 0;
    totals.incomeAda += m.incomeByPerson.Ada || 0;
    totals.deposits += m.deposits;
    totals.fixed += m.fixed;
    totals.loans += m.loans;
    totals.accountSpend += m.accountSpend;
    totals.outflow += m.outflow;
    totals.spending += m.spending;
    totals.left += m.left;
    for (const [k, v] of m.byCategory) inc(totals.byCategory, k, v);
    for (const [k, v] of m.depositsByAccount) inc(totals.depositsByAccount, k, v);
    for (const [k, v] of m.bySub) inc(totals.bySub, k, v);
    for (const [k, v] of m.spendByAccount) inc(totals.spendByAccount, k, v);
  }
  return { year, months, totals };
}

/** Years that have any transaction or snapshot, plus the current year. */
export function availableYears(state, currentYear) {
  const years = new Set([currentYear]);
  for (const t of state.transactions) years.add(Number(t.date.slice(0, 4)));
  for (const s of state.snapshots) years.add(Number(s.month.slice(0, 4)));
  return [...years].sort((a, b) => b - a);
}

/**
 * How full an account is: current balance as a share of what was available this month
 * (balance at the start of the month + deposits + transfers in). Used for the small bars.
 */
export function accountFill(state, account, today) {
  const key = monthKey(today);
  const monthStart = `${key}-01`;
  const balance = accountBalances(state, today).get(account.id) ?? 0;
  const before = accountBalances(state, addDays(monthStart, -1)).get(account.id) ?? 0;
  let available = Math.max(before, 0);
  for (const t of state.transactions) {
    if (t.date < monthStart || t.date > today) continue;
    if (t.type === 'deposit' && t.accountId === account.id) available += t.amount;
    else if (t.type === 'transfer' && t.toAccountId === account.id) available += t.amount;
  }
  available = Math.max(available, balance, 1);
  return { balance, available, fraction: Math.min(1, Math.max(0, balance / available)) };
}

/** Monthly category limit: share used and level ('ok' < 80%, 'warn' from 80%, 'over' above the limit). */
export function limitStatus(spent, limit) {
  if (!limit || limit <= 0) return { level: 'none', fraction: 0, left: null };
  const fraction = spent / limit;
  const level = spent > limit ? 'over' : fraction >= 0.8 ? 'warn' : 'ok';
  return { level, fraction: Math.min(1, fraction), left: limit - spent };
}

/** The `count` most recently added entries (not balance settings), newest first; `by` limits them to one person's. */
export function recentEntries(state, { count = 5, by = null } = {}) {
  return state.transactions
    .filter((t) => t.type !== SET_BALANCE && (!by || t.by === by))
    .sort((a, b) => (b.at || 0) - (a.at || 0) || b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
    .slice(0, count);
}
