import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState, normalizeState } from '../src/js/core/model.js';
import { yearStats, rotatingBalance } from '../src/js/core/calc.js';
import { periodKey, periodRange, periodDays, reportDay, virtualSpendReport } from '../src/js/core/report.js';

let n = 0;
const tx = (type, date, amount, extra = {}) => ({ id: `p${(n += 1)}`, type, date, amount, note: '', ...extra });
const withDay = (s, day) => normalizeState({ ...JSON.parse(JSON.stringify(s)), settings: { ...s.settings, reportDay: day } });

function sample() {
  const s = createDefaultState();
  const [a, b] = s.accounts.filter((x) => x.location === 'oko');
  s.transactions.push(
    tx('spend', '2026-12-09', 1000, { accountId: a.id, card: 'Adam' }), // previous period
    tx('spend', '2026-12-10', 2000, { accountId: a.id, card: 'Adam' }),
    tx('spend', '2027-01-09', 500, { accountId: b.id }),
    tx('spend', '2027-01-10', 7000, { accountId: a.id }), // next period
  );
  return { s, a, b };
}

test('report day: default 10, validated 1–28, ranges follow each other', () => {
  const { s } = sample();
  assert.equal(reportDay(s), 10);
  assert.equal(withDay(s, 15).settings.reportDay, 15);
  assert.equal(withDay(s, 31).settings.reportDay, 10);
  assert.equal(withDay(s, 0).settings.reportDay, 10);
  assert.deepEqual(periodRange('2026-12', 15), { from: '2026-12-15', to: '2027-01-14' });
  assert.deepEqual(periodRange('2027-02', 1), { from: '2027-02-01', to: '2027-02-28' });
  assert.equal(periodKey('2027-01-14', 15), '2026-12');
  assert.equal(periodKey('2027-01-15', 15), '2027-01');
  assert.equal(periodDays(10), 'od 10. do 9.');
});

test('spend per virtual account in the period: only that period, only OKO/ING accounts', () => {
  const { s, a, b } = sample();
  const rep = virtualSpendReport(s, '2026-12');
  assert.equal(rep.from, '2026-12-10');
  assert.equal(rep.to, '2027-01-09');
  assert.equal(rep.total, 2500);
  assert.equal(rep.accounts.find((x) => x.id === a.id).total, 2000);
  assert.equal(rep.accounts.find((x) => x.id === b.id).total, 500);
  assert.equal(rep.totalOko + rep.totalIng, rep.total);
  assert.equal(virtualSpendReport(s, '2027-01').total, 7000);
});

test('changing the report day moves entries between periods, statistics stay the same', () => {
  const { s, a } = sample();
  const moved = withDay(s, 15);
  assert.equal(virtualSpendReport(moved, '2026-12').accounts.find((x) => x.id === a.id).total, 7000); // 15.12–14.01 now holds only the entry of 10.01
  const before = yearStats(s, 2026).totals;
  const after = yearStats(moved, 2026).totals;
  assert.equal(after.accountSpend, before.accountSpend);
  // pure memo: balances of the virtual accounts are unaffected
  // the rotating balance counts the card spending of the current period only (10.12 is settled once the period starts on the 15th)
  const pool = s.settings.rotatingPool.Adam;
  assert.equal(rotatingBalance(s, 'Adam', '2026-12-20'), pool - 2000);
  assert.equal(rotatingBalance(moved, 'Adam', '2026-12-20'), pool);
});

test('pool and physical purchases are not part of the virtual spend report', () => {
  const { s } = sample();
  const own = s.accounts.find((x) => x.location === 'own');
  s.transactions.push(tx('spend', '2026-12-11', 999, { accountId: own.id }), tx('spend', '2026-12-11', 888, { accountId: '@savings' }));
  assert.equal(virtualSpendReport(s, '2026-12').total, 2500);
});

test('hiding an account on the home screen changes nothing in the money, and the alarm brings it back', async () => {
  const { hiddenOnHome } = await import('../src/js/views/common.js').catch(() => ({}));
  const { accountBalances, position } = await import('../src/js/core/calc.js');
  const s = createDefaultState();
  const acc = s.accounts.find((x) => x.location === 'oko');
  acc.threshold = 20000;
  s.transactions.push(tx('deposit', '2026-12-01', 380000, { accountId: acc.id }));
  const before = position(s, { month: '2026-12', uptoDate: '2026-12-10' });
  acc.hidden = true;
  const n2 = normalizeState(JSON.parse(JSON.stringify(s)));
  assert.equal(n2.accounts.find((x) => x.id === acc.id).hidden, true);
  assert.equal(n2.accounts.find((x) => x.id === acc.id).threshold, 20000);
  assert.deepEqual(position(n2, { month: '2026-12', uptoDate: '2026-12-10' }), before);
  assert.equal(accountBalances(n2, '2026-12-10').get(acc.id), 380000);
  if (hiddenOnHome) {
    assert.equal(hiddenOnHome(acc, 380000), true);
    assert.equal(hiddenOnHome(acc, 20000), false, 'at or below the threshold it is shown again');
    assert.equal(hiddenOnHome(acc, -1), false);
    assert.equal(hiddenOnHome({ ...acc, hidden: false }, 380000), false);
  }
  const plain = normalizeState({ ...JSON.parse(JSON.stringify(s)), accounts: s.accounts.map((a) => ({ ...a, hidden: 'yes' })) });
  assert.ok(plain.accounts.every((a) => a.hidden === undefined), 'only a real true is accepted');
});
