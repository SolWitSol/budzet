import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState } from '../src/js/core/model.js';
import { yearSummary } from '../src/js/core/summary.js';

let seq = 0;
const tx = (type, date, amount, extra = {}) => ({ id: `s${++seq}`, type, date, amount, note: '', ...extra });
const texts = (sum) => sum.insights.map((i) => i.text).join('\n');

function sampleYear() {
  const s = createDefaultState();
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    s.transactions.push(tx('income', `2025-${mm}-05`, 1000000, { person: 'Adam' }));
    s.transactions.push(tx('income', `2025-${mm}-06`, 800000, { person: 'Ada' }));
    s.transactions.push(tx('expense', `2025-${mm}-10`, 335300, { categoryId: 'cat_loans' }));
    s.transactions.push(tx('expense', `2025-${mm}-10`, m === 11 ? 1500000 : 75000, { categoryId: 'cat_media' }));
    s.transactions.push(tx('deposit', `2025-${mm}-11`, 50000, { accountId: 'acc_car' }));
  }
  s.transactions.push(tx('spend', '2025-10-01', 900000, { accountId: 'acc_car' }));
  s.snapshots.push({ month: '2025-01', ing: 100000, oko: 1000000, zr: 0, usd: 0, eur: 0, usdRate: null, eurRate: null });
  s.snapshots.push({ month: '2025-12', ing: 150000, oko: 2000000, zr: 0, usd: 0, eur: 0, usdRate: null, eurRate: null });
  return s;
}

test('empty year gives a friendly message', () => {
  const r = yearSummary(createDefaultState(), 2026, '2026-12-08');
  assert.equal(r.kpis, null);
  assert.match(texts(r), /Brak wpisów w roku 2026/);
});

test('complete year: totals, records, negatives, loans, accounts, trend', () => {
  const r = yearSummary(sampleYear(), 2025, '2026-01-15');
  assert.equal(r.isComplete, true);
  assert.equal(r.kpis.months, 12);
  assert.equal(r.totals.income, 12 * 1800000);
  const t = texts(r);
  assert.match(t, /Najdroższy miesiąc: Listopad/);
  assert.match(t, /Miesiące na minusie \(1\): Listopad/);
  assert.match(t, /Raty kredytów kosztowały łącznie 40 236,00 zł/);
  assert.match(t, /Konto „Auto” jest na minusie \(-3 000,00 zł\)/);
  assert.match(t, /wzrosły o 10 500,00 zł/); // (150000+2000000) - (100000+1000000) = 1050000
  assert.match(t, /Wolne oszczędności .* wzrosły o 13 500,00 zł/); // savings: 20 000 - (-3 000) vs 10 000 - 500
  assert.match(t, /Przychody: Adam/);
  assert.match(t, /Wydatki wyraźnie powyżej średniej .* Listopad/);
  assert.equal(r.topExpenses[0].name, 'Kredyty');
  assert.match(t, /Zakupy z kont wirtualnych: Auto 9 000,00 zł \(śr. 750,00 zł\/mies.\)/);
  assert.doesNotMatch(t, /podsumowanie wstępne/);
});

test('ongoing year is marked as preliminary', () => {
  const s = createDefaultState();
  s.transactions.push(tx('income', '2026-03-01', 100000, { person: 'Adam' }));
  const r = yearSummary(s, 2026, '2026-12-08');
  assert.equal(r.isComplete, false);
  assert.match(texts(r), /podsumowanie wstępne/);
  assert.match(texts(r), /Żaden miesiąc nie zamknął się na minusie/);
});

test('year with no income warns instead of dividing by zero', () => {
  const s = createDefaultState();
  s.transactions.push(tx('expense', '2026-03-01', 100000, { categoryId: 'cat_outside' }));
  const r = yearSummary(s, 2026, '2026-12-08');
  assert.equal(r.kpis.savingsRate, null);
  assert.match(texts(r), /nie wpisano żadnych przychodów/);
  assert.doesNotMatch(texts(r), /NaN|Infinity|undefined/);
});

test('year-over-year comparison flags categories that got more expensive', () => {
  const s = sampleYear();
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    s.transactions.push(tx('expense', `2024-${mm}-10`, 30000, { categoryId: 'cat_media' }));
  }
  const r = yearSummary(s, 2025, '2026-01-15');
  assert.match(texts(r), /W porównaniu z 2024 rokiem wydatki wzrosły/);
  assert.match(texts(r), /Kategoria „Media” podrożała/);
});

test('no NaN/undefined in any generated text across many combinations', () => {
  const s = sampleYear();
  for (const y of [2024, 2025, 2026]) {
    const r = yearSummary(s, y, '2026-06-01');
    assert.doesNotMatch(texts(r), /NaN|Infinity|undefined|null/);
  }
});

test('account that spent more than it received (but is still positive) is flagged', () => {
  const s = createDefaultState();
  s.accounts.find((a) => a.id === 'acc_dates').opening = 500000;
  s.transactions.push(tx('income', '2026-02-01', 100000, { person: 'Ada' }));
  s.transactions.push(tx('deposit', '2026-02-01', 20000, { accountId: 'acc_dates' }));
  s.transactions.push(tx('spend', '2026-02-14', 60000, { accountId: 'acc_dates' }));
  const t = texts(yearSummary(s, 2026, '2026-12-08'));
  assert.match(t, /Z konta „Randki” wydano 600,00 zł, a wpłacono 200,00 zł – saldo malało/);
});

test('account ending the year close to zero is flagged', () => {
  const s = createDefaultState();
  s.transactions.push(tx('deposit', '2026-02-01', 10000, { accountId: 'acc_health' })); // 100 zł <= 200 zł threshold
  const t = texts(yearSummary(s, 2026, '2026-12-08'));
  assert.match(t, /Konto „Zdrowie” kończy rok blisko zera \(100,00 zł\)/);
});

test('a month with only a correction entry is not a budget month; fully spent pass-through accounts are not flagged', () => {
  const s = createDefaultState();
  s.transactions.push(tx('income', '2026-01-10', 100000, { person: 'Adam' }));
  s.transactions.push(tx('expense', '2026-01-10', 20000, { categoryId: 'cat_media' }));
  s.transactions.push(tx('income', '2026-02-10', 100000, { person: 'Adam' }));
  s.transactions.push(tx('expense', '2026-02-10', 30000, { categoryId: 'cat_media' }));
  s.transactions.push(tx('deposit', '2026-02-10', 50000, { accountId: 'acc_food' }));
  s.transactions.push(tx('spend', '2026-02-28', 50000, { accountId: 'acc_food' }));
  s.transactions.push(tx('spend', '2026-03-31', 1000, { accountId: 'acc_subs' })); // correction only
  const r = yearSummary(s, 2026, '2026-12-08');
  assert.equal(r.kpis.months, 2);
  const t = texts(r);
  assert.doesNotMatch(t, /najtańszy: Marzec/);
  assert.doesNotMatch(t, /„Jedzenie” kończy rok blisko zera/);
});
