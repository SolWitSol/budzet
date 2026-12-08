import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, parseRate, convertCents, formatMoney, centsToInput, formatRate, formatPercent, sumCents } from '../src/js/core/money.js';
import { isValidDate, isValidMonth, lastDayOfMonth, addMonths, addDays, monthsOfYear, todayISO, formatDate, monthLabel } from '../src/js/core/dates.js';

test('parseAmount: accepted formats', () => {
  const cases = [
    ['100', 10000], ['100,5', 10050], ['100.05', 10005], ['1 234,56', 123456], ['1 234,56', 123456],
    ['0', 0], ['0,01', 1], [' 12 ', 1200], ['12zł', 1200], [12.34, 1234], ['007', 700], ['1500,33', 150033],
  ];
  for (const [input, expected] of cases) assert.deepEqual(parseAmount(input), { ok: true, value: expected }, String(input));
});

test('parseAmount: empty is null, not zero', () => {
  assert.deepEqual(parseAmount(''), { ok: true, value: null });
  assert.deepEqual(parseAmount('   '), { ok: true, value: null });
  assert.deepEqual(parseAmount(null), { ok: true, value: null });
  assert.deepEqual(parseAmount(undefined), { ok: true, value: null });
});

test('parseAmount: rejected formats', () => {
  for (const bad of ['abc', '1,2,3', '1.234,56', '12,345', '1e5', '--5', '5-', ',5x', NaN, Infinity, '99999999999999']) {
    assert.equal(parseAmount(bad).ok, false, String(bad));
  }
});

test('parseAmount: negatives only when allowed', () => {
  assert.equal(parseAmount('-5').ok, false);
  assert.deepEqual(parseAmount('-5,5', { allowNegative: true }), { ok: true, value: -550 });
});

test('parseAmount: float-prone values are exact', () => {
  assert.equal(parseAmount('0,29').value, 29);
  assert.equal(parseAmount('1,15').value, 115);
  assert.equal(parseAmount('4,35').value, 435);
  assert.equal(parseAmount('16433,29').value, 1643329);
  // 0.1 + 0.2 problem does not exist in cents
  assert.equal(sumCents([parseAmount('0,1').value, parseAmount('0,2').value]), 30);
});

test('parseRate', () => {
  assert.deepEqual(parseRate('3,84'), { ok: true, value: 3.84 });
  assert.deepEqual(parseRate('4.2675'), { ok: true, value: 4.2675 });
  assert.deepEqual(parseRate(''), { ok: true, value: null });
  for (const bad of ['0', '-1', '3,84567', 'x', '1001']) assert.equal(parseRate(bad).ok, false, bad);
});

test('convertCents: matches sheet examples and rounds half away from zero', () => {
  assert.equal(convertCents(52700, 3.8), 200260); // 527 $ * 3.8 = 2002,60 zł
  assert.equal(convertCents(52700, 3.84), 202368); // 2023,68 zł (image)
  assert.equal(convertCents(394500, 4.3), 1696350); // 16963,50 zł (image)
  assert.equal(convertCents(1, 0.5), 1); // 0.5 gr -> 1 gr
  assert.equal(convertCents(-1, 0.5), -1);
  assert.equal(convertCents(100, 4.2675), 427); // 4.2675 -> 4.27 zł (half up)
  assert.equal(convertCents(0, 4.3), 0);
  assert.equal(convertCents(100, NaN), 0);
  assert.equal(convertCents(33, 3.3333), 110); // 1.099989 -> 1.10
});

test('formatMoney and inputs', () => {
  assert.equal(formatMoney(123456), '1 234,56 zł');
  assert.equal(formatMoney(-50), '-0,50 zł');
  assert.equal(formatMoney(0), '0,00 zł');
  assert.equal(formatMoney(5000000000), '50 000 000,00 zł');
  assert.equal(formatMoney(null), '—');
  assert.equal(formatMoney(52700, '$'), '527,00 $');
  assert.equal(centsToInput(123456), '1234,56');
  assert.equal(centsToInput(-5), '-0,05');
  assert.equal(centsToInput(null), '');
  assert.equal(formatRate(3.84), '3,8400');
  assert.equal(formatPercent(0.256), '26%');
  assert.equal(formatPercent(NaN), '—');
});

test('round-trip input -> cents -> input', () => {
  for (const v of ['0,00', '1,05', '1234,56', '99999,99']) assert.equal(centsToInput(parseAmount(v).value), v);
});

test('dates', () => {
  assert.ok(isValidDate('2026-02-28'));
  assert.ok(isValidDate('2024-02-29'));
  assert.ok(!isValidDate('2026-02-29'));
  assert.ok(!isValidDate('2026-13-01'));
  assert.ok(!isValidDate('2026-1-01'));
  assert.ok(!isValidDate(''));
  assert.ok(isValidMonth('2026-12'));
  assert.ok(!isValidMonth('2026-13'));
  assert.equal(lastDayOfMonth('2026-02'), '2026-02-28');
  assert.equal(lastDayOfMonth('2024-02'), '2024-02-29');
  assert.equal(lastDayOfMonth('2026-12'), '2026-12-31');
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(addMonths('2026-01', -1), '2025-12');
  assert.equal(monthsOfYear(2026).length, 12);
  assert.equal(todayISO(new Date(2026, 11, 8, 23, 59)), '2026-12-08');
  assert.equal(formatDate('2026-12-08'), '08.12.2026');
  assert.equal(monthLabel('2026-10'), 'Październik 2026');
});
