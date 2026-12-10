import { formatMoney, formatPercent } from './money.js';
import { MONTH_NAMES, monthIndex, todayISO } from './dates.js';
import { yearStats, position, accountBalances, accountStatus } from './calc.js';
import { SPECIAL_TARGETS, SAVINGS_TARGETS, targetInfo } from './model.js';

const nameOf = (list, id) => { const x = list.find((y) => y.id === id); return x ? `${x.name}${x.deleted ? ' (usunięte)' : ''}` : 'Nieznane'; };
const monthName = (key) => MONTH_NAMES[monthIndex(key)];

/**
 * Rule-based year summary (no AI). Every conclusion is derived from simple, explainable comparisons.
 * Returns { year, isComplete, lastMonth, months, totals, kpis, topExpenses, insights: [{ level, text }] }.
 */
export function yearSummary(state, year, today = todayISO()) {
  const { months, totals } = yearStats(state, year);
  // A month counts when money came in or went out; a lone correction entry does not make it a budget month.
  const active = months.filter((m) => m.income > 0 || m.outflow > 0);
  const currentYear = Number(today.slice(0, 4));
  const isComplete = year < currentYear;
  const lastMonth = active.length ? active[active.length - 1].month : null;
  const insights = [];
  const add = (level, text) => insights.push({ level, text });

  if (!active.length) {
    return { year, isComplete, lastMonth, months, totals, kpis: null, topExpenses: [], insights: [{ level: 'info', text: `Brak wpisów w roku ${year}. Dodaj przychody i wydatki, a podsumowanie pojawi się automatycznie.` }] };
  }

  const n = active.length;
  const savingsRate = totals.income > 0 ? totals.left / totals.income : null;
  const kpis = {
    months: n,
    avgIncome: Math.round(totals.income / n),
    avgOutflow: Math.round(totals.outflow / n),
    avgSpending: Math.round(totals.spending / n),
    savingsRate,
  };

  // 1. Overall balance of the year
  if (totals.income === 0) {
    add('warn', 'W tym roku nie wpisano żadnych przychodów, więc nie da się policzyć stopy oszczędności.');
  } else if (totals.left >= 0) {
    add('good', `Po opłaceniu wydatków i wpłatach na konta wirtualne zostało ${formatMoney(totals.left)}, czyli ${formatPercent(savingsRate)} przychodów.`);
  } else {
    add('bad', `Wydatki i wpłaty na konta przekroczyły przychody o ${formatMoney(-totals.left)}. Różnica musiała zostać pokryta z oszczędności.`);
  }

  // 2. Biggest expenses (fixed categories + spending from virtual accounts)
  const expenseItems = [
    ...[...totals.byCategory].map(([id, v]) => ({ name: nameOf(state.categories, id), value: v, kind: 'Wydatek stały' })),
    ...[...totals.spendByAccount].map(([id, v]) => ({ name: targetInfo(state, id).name, value: v, kind: state.accounts.some((a) => a.id === id) ? 'Z konta wirtualnego' : 'Z oszczędności / konta rotacyjnego' })),
  ].sort((a, b) => b.value - a.value);
  const expenseTotal = expenseItems.reduce((s, x) => s + x.value, 0);
  const topExpenses = expenseItems.slice(0, 5).map((x) => ({ ...x, share: expenseTotal ? x.value / expenseTotal : 0 }));
  if (topExpenses.length) {
    const top3 = topExpenses.slice(0, 3).map((x) => `${x.name} (${formatMoney(x.value)}, ${formatPercent(x.share)})`).join(', ');
    add('info', `Najwięcej pieniędzy poszło na: ${top3}.`);
  }

  // 2b. Spending per virtual account (what we really spend on the car, health, dates…)
  const perAccount = [...totals.spendByAccount.keys()]
    .map((id) => ({ name: targetInfo(state, id).name, value: totals.spendByAccount.get(id) || 0 }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);
  if (perAccount.length) {
    add('info', `Zakupy z kont wirtualnych: ${perAccount.map((x) => `${x.name} ${formatMoney(x.value)} (śr. ${formatMoney(Math.round(x.value / n))}/mies.)`).join(', ')}.`);
  }

  // 3. Loans
  if (totals.loans > 0) {
    const share = totals.income > 0 ? ` – to ${formatPercent(totals.loans / totals.income)} przychodów` : '';
    add(totals.income > 0 && totals.loans / totals.income > 0.35 ? 'warn' : 'info',
      `Raty kredytów kosztowały łącznie ${formatMoney(totals.loans)}${share}.`);
  }

  // 4. Record months
  if (n >= 2) {
    const byOutflow = [...active].sort((a, b) => b.outflow - a.outflow);
    const top = byOutflow[0];
    const low = byOutflow[byOutflow.length - 1];
    if (top.outflow !== low.outflow) {
      add('info', `Najdroższy miesiąc: ${monthName(top.month)} (${formatMoney(top.outflow)}), najtańszy: ${monthName(low.month)} (${formatMoney(low.outflow)}).`);
    }
    const avg = totals.outflow / n;
    const spikes = active.filter((m) => avg > 0 && m.outflow > avg * 1.3);
    if (spikes.length) {
      add('warn', `Wydatki wyraźnie powyżej średniej (o ponad 30%) w: ${spikes.map((m) => monthName(m.month)).join(', ')}.`);
    }
    const best = [...active].sort((a, b) => b.left - a.left)[0];
    if (best.left > 0) add('good', `Najlepszy miesiąc pod względem oszczędzania: ${monthName(best.month)} (zostało ${formatMoney(best.left)}).`);
  }
  const negative = active.filter((m) => m.left < 0);
  if (negative.length) {
    add('bad', `Miesiące na minusie (${negative.length}): ${negative.map((m) => `${monthName(m.month)} ${formatMoney(m.left)}`).join(', ')}.`);
  } else if (totals.income > 0) {
    add('good', 'Żaden miesiąc nie zamknął się na minusie.');
  }

  // 5. Income split
  if (totals.incomeAdam > 0 && totals.incomeAda > 0) {
    add('info', `Przychody: Adam ${formatMoney(totals.incomeAdam)} (${formatPercent(totals.incomeAdam / totals.income)}), Ada ${formatMoney(totals.incomeAda)} (${formatPercent(totals.incomeAda / totals.income)}).`);
  }
  const half1 = active.filter((m) => monthIndex(m.month) < 6);
  const half2 = active.filter((m) => monthIndex(m.month) >= 6);
  if (half1.length && half2.length) {
    const a1 = half1.reduce((s, m) => s + m.outflow, 0) / half1.length;
    const a2 = half2.reduce((s, m) => s + m.outflow, 0) / half2.length;
    if (a1 > 0) {
      const change = (a2 - a1) / a1;
      if (Math.abs(change) >= 0.1) {
        add(change > 0 ? 'warn' : 'good', `Średnie miesięczne wydatki w drugim półroczu ${change > 0 ? 'wzrosły' : 'spadły'} o ${formatPercent(Math.abs(change))} względem pierwszego.`);
      }
    }
  }

  // 6. Virtual accounts: drained or growing
  const endDate = isComplete ? `${year}-12-31` : today;
  const balances = accountBalances(state, endDate);
  for (const acc of state.accounts) {
    if (acc.deleted) continue;
    const dep = totals.depositsByAccount.get(acc.id) || 0;
    const sp = totals.spendByAccount.get(acc.id) || 0;
    const bal = balances.get(acc.id);
    const status = accountStatus(bal, acc.threshold);
    if (status === 'negative') add('bad', `Konto „${acc.name}” jest na minusie (${formatMoney(bal)}). Warto zwiększyć wpłaty.`);
    else if (sp > dep && dep + sp > 0) add('warn', `Z konta „${acc.name}” wydano ${formatMoney(sp)}, a wpłacono ${formatMoney(dep)} – saldo malało.`);
    else if (status === 'low' && bal !== 0 && dep + sp > 0) add('warn', `Konto „${acc.name}” kończy rok blisko zera (${formatMoney(bal)}).`);
  }

  // 6b. Income set aside on savings and the iron reserve; Adam ING is an everyday account in another bank, so it is reported separately
  const depositsTo = (ids) => ids.map((id) => ({ name: SPECIAL_TARGETS[id].name, value: totals.depositsByAccount.get(id) || 0 })).filter((x) => x.value > 0);
  const aside = depositsTo(SAVINGS_TARGETS);
  if (aside.length) add('good', `Odłożone z przychodów: ${aside.map((x) => `${x.name} ${formatMoney(x.value)}`).join(', ')}.`);
  const other = depositsTo(Object.keys(SPECIAL_TARGETS).filter((id) => !SAVINGS_TARGETS.includes(id)));
  if (other.length) add('info', `Wpłacone na konta w innych bankach (to nie oszczędności): ${other.map((x) => `${x.name} ${formatMoney(x.value)}`).join(', ')}.`);

  // 7. Year-over-year comparison
  const prev = yearStats(state, year - 1).totals;
  if (prev.outflow > 0 && totals.outflow > 0 && isComplete) {
    const ch = (totals.outflow - prev.outflow) / prev.outflow;
    add(ch > 0 ? 'warn' : 'good', `W porównaniu z ${year - 1} rokiem wydatki ${ch > 0 ? 'wzrosły' : 'spadły'} o ${formatPercent(Math.abs(ch))}.`);
  }
  for (const [id, v] of totals.byCategory) {
    const pv = prev.byCategory.get(id) || 0;
    if (pv > 0 && isComplete && v > pv * 1.25 && v - pv >= 50000) {
      add('warn', `Kategoria „${nameOf(state.categories, id)}” podrożała o ${formatPercent((v - pv) / pv)} r/r (${formatMoney(pv)} → ${formatMoney(v)}).`);
    }
  }

  // 8. Savings and total money trend from entered balances
  const snaps = state.snapshots.filter((s) => s.month.startsWith(`${year}-`));
  if (snaps.length >= 2) {
    const first = position(state, { month: snaps[0].month, useSnapshotRates: true });
    const last = position(state, { month: snaps[snaps.length - 1].month, useSnapshotRates: true });
    const dTotal = last.total - first.total;
    add(dTotal >= 0 ? 'good' : 'bad', `Wszystkie pieniądze do dyspozycji ${dTotal >= 0 ? 'wzrosły' : 'spadły'} o ${formatMoney(Math.abs(dTotal))} (${monthName(snaps[0].month)} → ${monthName(snaps[snaps.length - 1].month)}).`);
    const dSav = last.savings - first.savings;
    add(dSav >= 0 ? 'good' : 'warn', `Wolne oszczędności (OKO bez kont wirtualnych) ${dSav >= 0 ? 'wzrosły' : 'spadły'} o ${formatMoney(Math.abs(dSav))}.`);
  } else {
    add('info', 'Wpisz salda kont (OKO, ING, ŻR, waluty) w co najmniej dwóch miesiącach, aby zobaczyć trend oszczędności.');
  }

  if (!isComplete) {
    add('info', `To podsumowanie wstępne – rok ${year} jeszcze trwa (dane do: ${lastMonth ? monthName(lastMonth) : '—'}).`);
  }
  return { year, isComplete, lastMonth, months, totals, kpis, topExpenses, insights };
}
