// Cross-check of what the screens SHOW against what the core calculations say, for random budgets loaded into the real app.
// Run: node tests/e2e-audit.mjs (after `node build.mjs`)
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createDefaultState, normalizeState, SPECIAL_TARGETS, ROTATING_TARGETS } from '../src/js/core/model.js';
import { monthStats, yearStats, position, accountBalances } from '../src/js/core/calc.js';
import { periodKey, periodReport } from '../src/js/core/report.js';
import { accountHistory } from '../src/js/views/accountDetail.js';
import { addDays } from '../src/js/core/dates.js';

const FILE = pathToFileURL(resolve('dist/budzet.html')).href;
const TMP = resolve('tests/screenshots');
mkdirSync(TMP, { recursive: true });
const TODAY = '2026-12-09';

function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; }; }
function randomState(seed) {
  const r = rng(seed);
  const pick = (l) => l[Math.floor(r() * l.length)];
  const s = createDefaultState();
  const accounts = s.accounts.map((a) => a.id);
  const cats = s.categories.map((c) => c.id);
  const days = Array.from({ length: 150 }, (_, i) => addDays('2026-09-01', i)).filter((d) => d <= '2027-01-31');
  let id = 0;
  const add = (type, extra) => s.transactions.push({ id: `r${seed}_${id += 1}`, type, date: pick(days), amount: 1 + Math.floor(r() * r() * 200000), note: 'x', ...extra });
  for (let i = 0; i < 110; i += 1) {
    const k = pick(['income', 'deposit', 'deposit', 'spend', 'spend', 'expense', 'transfer', 'transfer', 'xfer', 'poolspend', 'special', 'rot', 'set']);
    const card = pick(['', 'Adam', 'Ada', 'none']);
    if (k === 'income') add('income', { person: pick(['Adam', 'Ada']) });
    else if (k === 'deposit') add('deposit', { accountId: pick(accounts) });
    else if (k === 'special') add('deposit', { accountId: pick(Object.keys(SPECIAL_TARGETS)) });
    else if (k === 'rot') add('deposit', { accountId: pick(Object.keys(ROTATING_TARGETS)) });
    else if (k === 'spend') add('spend', { accountId: pick(accounts), ...(card ? { card } : {}) });
    else if (k === 'expense') { const categoryId = pick(cats); add('expense', { categoryId, ...(card && categoryId === 'cat_outside' ? { card } : {}) }); } else if (k === 'set') add('setbalance', { accountId: pick([...accounts, ...Object.keys(ROTATING_TARGETS)]) });
    else if (k === 'poolspend') add('spend', { accountId: pick([...Object.keys(SPECIAL_TARGETS), ...Object.keys(ROTATING_TARGETS)]) });
    else if (k === 'xfer') { // transfers to / from the savings pools and the rotating accounts
      const ends = [...accounts, ...Object.keys(SPECIAL_TARGETS), ...Object.keys(ROTATING_TARGETS)];
      const from = pick(ends);
      const to = pick(ends.filter((e) => e !== from && !(e in SPECIAL_TARGETS && from in SPECIAL_TARGETS)));
      add('transfer', { accountId: from, toAccountId: to });
    } else { const a = pick(accounts); add('transfer', { accountId: a, toAccountId: accounts[(accounts.indexOf(a) + 1 + Math.floor(r() * 5)) % accounts.length] }); }
  }
  s.snapshots.push({ month: '2026-11', ing: 100000, oko: 700000, zr: 10000, usd: 0, eur: 0, usdRate: null, eurRate: null });
  return normalizeState(JSON.parse(JSON.stringify(s)));
}

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--allow-file-access-from-files'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'pl-PL' });
await context.route('https://api.nbp.pl/**', (route) => route.abort('internetdisconnected'));
const page = await context.newPage();
await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00`));
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !/net::|Failed to load resource/.test(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
const cents = async (sel) => Number(await page.locator(sel).first().getAttribute('data-cents'));
const go = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForSelector('#main'); await page.waitForTimeout(40); };

let failures = 0;
for (const seed of [11, 12, 13, 14]) {
  try {
    const state = randomState(seed);
    const file = resolve(TMP, `audit-${seed}.json`);
    writeFileSync(file, JSON.stringify(state));
    await page.goto(FILE);
    await go('data');
    await page.setInputFiles('#import-file', file);
    await page.locator('dialog').getByRole('button', { name: 'Zastąp' }).click();
    await page.waitForTimeout(100);

    const month = TODAY.slice(0, 7);
    const p = position(state, { month, uptoDate: TODAY });
    const m = monthStats(state, month);
    await go('accounts');
    assert.equal(await cents('#total-now'), p.total, `${seed}: Razem do dyspozycji`);
    assert.equal(await cents('#kpi-rotating .kpi__value'), p.rotating, `${seed}: Na rotacyjnych`);
    assert.equal(await cents('#kpi-month-income .kpi__value'), m.income, `${seed}: przychody`);
    assert.equal(await cents('#kpi-month-outflow .kpi__value'), m.outflow, `${seed}: wydatki z budżetu`);
    assert.equal(await cents('#kpi-month-free .kpi__value'), m.toDistribute, `${seed}: do rozdysponowania`);
    assert.equal(await cents('#kpi-month-spending .kpi__value'), m.spending, `${seed}: faktycznie wydane`);
    const balances = accountBalances(state, TODAY);
    for (const a of state.accounts.filter((x) => !x.deleted)) {
      assert.equal(Number(await page.locator(`.acc-card[data-account="${a.id}"] .acc-card__balance`).getAttribute('data-cents')), balances.get(a.id), `${seed}: saldo ${a.name}`);
    }
    for (const [id, t] of Object.entries(ROTATING_TARGETS)) {
      const expected = p.rotatingBy[t.card];
      assert.equal(Number(await page.locator(`#rotating-list .acc-card[data-account="${id}"] .acc-card__balance`).getAttribute('data-cents')), expected, `${seed}: ${t.name}`);
    }
    // a few account histories: as many rows as the core says
    for (const id of ['acc_car', 'acc_food', '@rot_adam', '@zr']) {
      await page.locator(`.acc-card[data-account="${id}"]`).click();
      await page.waitForSelector('#account-balance');
      const rows = await page.locator('#account-history li').count();
      assert.equal(rows, accountHistory(state, id).length, `${seed}: historia ${id}`);
      await page.click('#account-back');
    }
    // spreadsheet: a real table (not flex), no page-wide overflow, totals equal the year totals
    await go('sheet');
    await page.selectOption('#sheet-year', '2026');
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('sheet')).display), 'table', `${seed}: arkusz jest tabelą`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${seed}: arkusz bez przewijania całej strony`);
    const yt = yearStats(state, 2026);
    const foot = async (label) => cents(`#sheet tfoot td[data-label="${label}"]`);
    assert.equal(await foot('Wspólnie'), yt.totals.income, `${seed}: arkusz: przychody`);
    assert.equal(await foot('Wydatki'), yt.totals.outflow, `${seed}: arkusz: wydatki`);
    assert.equal(await foot('Do rozdysponowania'), yt.months.reduce((a, mo) => a + mo.toDistribute, 0), `${seed}: arkusz: do rozdysponowania`);
    assert.equal(await foot('Rotacyjne Adam'), yt.totals.depositsByAccount.get('@rot_adam') || 0, `${seed}: arkusz: wpłaty na rotacyjne`);
    assert.equal(await foot('Oszczędności (OKO Adam)'), yt.totals.depositsByAccount.get('@savings') || 0, `${seed}: arkusz: oszczędności`);
    // statistics
    await go('stats');
    await page.selectOption('#stats-year', '2026');
    const y = yearStats(state, 2026).totals;
    assert.equal(await cents('#stats-outflow .kpi__value'), y.outflow, `${seed}: statystyki: wydatki z budżetu`);
    assert.equal(await cents('#stats-spending .kpi__value'), y.spending, `${seed}: statystyki: faktycznie wydane`);
    const rep = periodReport(state, periodKey(TODAY));
    for (const c of rep.cards) assert.equal(await cents(`#card-stats [data-card="${c.card}"] .cardstats__total`), c.total, `${seed}: raport karty ${c.card}`);
    assert.equal(await cents('#unexplained .cardstats__head strong:last-child'), rep.unexplainedTotal, `${seed}: do wyjaśnienia`);
    assert.equal(await page.locator('#unexplained .unx__row').count(), rep.unexplained.length);
    console.log(`✓ seed ${seed}: ekrany zgadzają się z obliczeniami (${state.transactions.length} wpisów)`);
  } catch (err) {
    failures += 1;
    console.log(`✗ seed ${seed}: ${err.message}`);
  }
}
if (errors.length) { failures += 1; console.log(`✗ błędy konsoli: ${errors.join(' | ')}`); }
await browser.close();
console.log(failures ? `\n${failures} niepowodzeń` : '\nWszystko się zgadza');
process.exit(failures ? 1 : 0);
