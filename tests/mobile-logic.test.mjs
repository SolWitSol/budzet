import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState, normalizeState, PALETTE, nextColor } from '../src/js/core/model.js';
import { accountFill, limitStatus, recentEntries, monthStats } from '../src/js/core/calc.js';
import { makeRecurring, dueRecurring, applyRecurring, recurringTxId } from '../src/js/core/recurring.js';
import { reminderDue, buildReminderIcs } from '../src/js/core/reminder.js';
import { formatShort } from '../src/js/core/money.js';
import { mergeStates } from '../src/js/core/merge.js';

const tx = (id, extra = {}) => ({ id, type: 'deposit', date: '2027-03-05', amount: 10000, note: '', accountId: 'acc_car', ...extra });

test('every default account and category has its own color', () => {
  const s = createDefaultState();
  const colors = [...s.accounts, ...s.categories].map((x) => x.color);
  assert.ok(colors.every((c) => /^#[0-9a-f]{6}$/i.test(c)));
  assert.equal(new Set(colors).size, colors.length);
  assert.ok(PALETTE.length >= 16);
});

test('nextColor offers an unused color, and still returns a palette color when all are taken', () => {
  const s = createDefaultState();
  assert.ok(PALETTE.includes(nextColor(s)));
  s.categories.find((c) => c.id === 'cat_outside').color = '#000000'; // frees #818cf8
  assert.equal(nextColor(s), '#818cf8');
});

test('old data without colors, limits, authors is accepted and completed', () => {
  const old = createDefaultState();
  for (const c of old.categories) { delete c.color; delete c.limit; }
  delete old.recurring;
  const n = normalizeState(old);
  assert.ok(n.categories.every((c) => /^#/.test(c.color) && c.limit === 0));
  assert.deepEqual(n.recurring, []);
});

test('author and time are kept on entries, invalid author is rejected', () => {
  const s = createDefaultState();
  s.transactions.push(tx('a', { by: 'Ada', at: 1700000000000 }));
  const n = normalizeState(s);
  assert.equal(n.transactions[0].by, 'Ada');
  assert.equal(n.transactions[0].at, 1700000000000);
  s.transactions[0].by = 'Ktoś';
  assert.throws(() => normalizeState(s), /osoba/i);
});

test('category limit: levels and amount left', () => {
  assert.equal(limitStatus(50, 0).level, 'none');
  assert.deepEqual(limitStatus(50, 100), { level: 'ok', fraction: 0.5, left: 50 });
  assert.equal(limitStatus(80, 100).level, 'warn');
  assert.equal(limitStatus(100, 100).level, 'warn');
  const over = limitStatus(130, 100);
  assert.equal(over.level, 'over');
  assert.equal(over.left, -30);
  assert.equal(over.fraction, 1);
});

test('account fill: share of what was available this month', () => {
  const s = createDefaultState();
  const car = s.accounts.find((a) => a.id === 'acc_car');
  s.transactions.push(tx('d0', { date: '2027-02-10', amount: 30000 }), tx('d1', { date: '2027-03-02', amount: 50000 }), { id: 's1', type: 'spend', date: '2027-03-04', amount: 20000, note: '', accountId: 'acc_car' });
  const f = accountFill(s, car, '2027-03-10');
  assert.equal(f.balance, 60000);
  assert.equal(f.available, 80000);
  assert.equal(f.fraction, 0.75);
  assert.equal(accountFill(s, s.accounts[0], '2027-03-10').fraction, 0, 'empty account');
});

test('latest entries: newest by time, only 5, optional filter by person, no balance settings', () => {
  const s = createDefaultState();
  s.transactions.push(tx('1', { at: 1, by: 'Adam' }), tx('2', { at: 4, by: 'Ada' }), tx('3', { at: 3, by: 'Adam' }), tx('4', { at: 2, by: 'Adam' }), { id: 'b', type: 'setbalance', date: '2027-03-01', amount: 5, note: '', accountId: 'acc_car', at: 99 });
  assert.deepEqual(recentEntries(s).map((t) => t.id), ['2', '3', '4', '1']);
  assert.deepEqual(recentEntries(s, { by: 'Adam' }).map((t) => t.id), ['3', '4', '1']);
  assert.deepEqual(recentEntries(s, { count: 1, by: 'Ada' }).map((t) => t.id), ['2']);
});

test('short amounts for tiles', () => {
  assert.equal(formatShort(123456), '1 235 zł');
  assert.equal(formatShort(-5000), '−50 zł');
  assert.equal(formatShort(0), '0 zł');
  assert.equal(formatShort(123456789), '1 234 568 zł');
});

function withRecurring() {
  const s = createDefaultState();
  const first = { id: 't0', type: 'expense', date: '2027-01-15', amount: 25000, note: 'Prąd', categoryId: 'cat_overpay', by: 'Ada', at: 5 };
  s.transactions.push(first);
  s.recurring.push(makeRecurring(first, 'rec1'));
  return s;
}

test('recurring: created from an entry, first month is already covered', () => {
  const s = withRecurring();
  const r = s.recurring[0];
  assert.equal(r.day, 15);
  assert.equal(r.lastMonth, '2027-01');
  assert.equal(r.categoryId, 'cat_overpay');
  assert.equal(r.by, 'Ada');
  assert.equal(r.date, undefined);
  normalizeState(s);
  assert.equal(dueRecurring(s, '2027-01-31').txs.length, 0);
});

test('recurring: adds an entry on its day, not before, once per month', () => {
  const s = withRecurring();
  assert.equal(dueRecurring(s, '2027-02-14').txs.length, 0);
  const added = applyRecurring(s, '2027-02-15', 1000);
  assert.equal(added, 1);
  const t = s.transactions.at(-1);
  assert.deepEqual([t.id, t.date, t.amount, t.categoryId, t.by], [recurringTxId('rec1', '2027-02'), '2027-02-15', 25000, 'cat_overpay', 'Ada']);
  assert.equal(applyRecurring(s, '2027-02-28', 2000), 0, 'not twice');
  normalizeState(s);
  assert.equal(monthStats(s, '2027-02').fixed, 25000);
});

test('recurring: catches up missed months, at most a year', () => {
  const s = withRecurring();
  assert.equal(applyRecurring(s, '2027-05-20'), 4);
  assert.deepEqual(s.transactions.filter((t) => t.id.startsWith('rec1@')).map((t) => t.date), ['2027-02-15', '2027-03-15', '2027-04-15', '2027-05-15']);
  const s2 = withRecurring();
  assert.equal(applyRecurring(s2, '2030-01-20'), 12);
});

test('recurring: removed category switches it off instead of breaking', () => {
  const s = withRecurring();
  s.categories = s.categories.filter((c) => c.id !== 'cat_overpay');
  assert.equal(applyRecurring(s, '2027-03-20'), 0);
  assert.equal(s.recurring[0].active, false);
});

test('recurring: paused item does nothing; two phones create the same entry once', () => {
  const s = withRecurring();
  s.recurring[0].active = false;
  assert.equal(dueRecurring(s, '2027-06-20').txs.length, 0);
  s.recurring[0].active = true;
  const base = structuredClone(s);
  const a = structuredClone(s); const b = structuredClone(s);
  applyRecurring(a, '2027-02-16', 1); applyRecurring(b, '2027-02-18', 2);
  const merged = mergeStates(base, a, b);
  assert.equal(merged.transactions.filter((t) => t.date === '2027-02-15').length, 1);
  assert.equal(merged.recurring[0].lastMonth, '2027-02');
  normalizeState(merged);
});

test('recurring: invalid items are dropped on load, the rest loads', () => {
  const s = withRecurring();
  s.recurring.push({ id: 'bad', type: 'expense', amount: -5, categoryId: 'cat_overpay', day: 5, lastMonth: '2027-01' }, { id: 'bad2', type: 'expense', amount: 5, categoryId: 'cat_overpay', day: 31, lastMonth: '2027-01' });
  assert.deepEqual(normalizeState(s).recurring.map((r) => r.id), ['rec1']);
});

test('reminder on the 10th: only when month has no income yet and not dismissed', () => {
  const s = createDefaultState();
  assert.equal(reminderDue(s, '2027-03-09'), false);
  assert.equal(reminderDue(s, '2027-03-10'), true);
  assert.equal(reminderDue(s, '2027-03-25', '2027-03'), false);
  assert.equal(reminderDue(s, '2027-04-10', '2027-03'), true);
  s.transactions.push({ id: 'i', type: 'income', date: '2027-03-01', amount: 100, note: '', person: 'Adam' });
  assert.equal(reminderDue(s, '2027-03-12'), false);
  assert.equal(reminderDue(s, '2027-04-12'), true);
});

test('calendar reminder file: monthly on the 10th, valid line endings', () => {
  const ics = buildReminderIcs(new Date('2027-01-05T12:00:00Z'));
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /RRULE:FREQ=MONTHLY;BYMONTHDAY=10/);
  assert.match(ics, /BEGIN:VALARM/);
  assert.match(ics, /DTSTART:20270110T090000/);
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/[^\r]\n/.test(ics));
});

import { keypadPress, displayAmount, keypadCents } from '../src/js/core/keypad.js';
const type = (keys) => keys.reduce((t, k) => keypadPress(t, k), '');

test('keypad: digits, comma, decimals limit, backspace, clear', () => {
  assert.equal(type(['1', '2', ',', '5']), '12,5');
  assert.equal(type(['1', ',', '5', '0', '9']), '1,50');
  assert.equal(type([',']), '0,');
  assert.equal(type(['1', ',', ',', '2']), '1,2');
  assert.equal(type(['0', '0', '5']), '5');
  assert.equal(type(['0', '0']), '0');
  assert.equal(type(['1', '2', 'back']), '1');
  assert.equal(type(['1', ',', 'back']), '1');
  assert.equal(type(['7', 'clear']), '');
  assert.equal(type(['back']), '');
  assert.equal(type(['x', 'a']), '');
  assert.equal(type(Array(12).fill('9')), '999999999');
});

test('keypad: typed text always parses and display is readable', () => {
  assert.equal(keypadCents('12,5'), 1250);
  assert.equal(keypadCents('12,'), 1200);
  assert.equal(keypadCents('0,'), 0);
  assert.equal(keypadCents(''), 0);
  assert.equal(keypadCents('999999999,99'), 99999999999);
  assert.equal(keypadCents('0,07'), 7);
  assert.equal(displayAmount(''), '0 zł');
  assert.equal(displayAmount('1234567,8'), '1 234 567,8 zł');
  assert.equal(displayAmount('0,'), '0, zł');
});
