// Phone-sized browser test (360×740) of the start screen, keypad sheet, tiles, limits, recurring entries,
// transfers, themes and reminder. Runs on the single-file build (dist/budzet.html).
// Run: node tests/e2e-mobile.mjs
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';

const FILE = pathToFileURL(resolve('dist/budzet.html')).href;
const SHOTS = resolve('tests/screenshots');
mkdirSync(SHOTS, { recursive: true });
const results = [];
let failures = 0;
async function step(name, fn) {
  try { await fn(); results.push(`✓ ${name}`); } catch (e) { failures += 1; results.push(`✗ ${name}\n    ${e.message.split('\n').join('\n    ')}`); }
}

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--allow-file-access-from-files'] });
async function open(date = '2026-12-08T12:00:00', hash = 'add', { me = null } = {}) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'pl-PL', acceptDownloads: true });
  await context.route('https://api.nbp.pl/**', (r) => r.abort('internetdisconnected'));
  if (me) await context.addInitScript((who) => { if (!localStorage.getItem('budzet-domowy:prefs')) localStorage.setItem('budzet-domowy:prefs', JSON.stringify({ me: who })); }, me);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
  await page.clock.setFixedTime(new Date(date));
  await page.goto(`${FILE}#${hash}`);
  await page.waitForSelector('#main');
  return { context, page };
}

const KEYS = (text) => [...text].map((c) => (c === '.' ? ',' : c));
async function enter(page, tile, amount, { opts } = {}) {
  await page.click(tile);
  await page.waitForSelector('#entry-sheet[open]');
  for (const k of KEYS(amount)) await page.click(`#entry-sheet .key[data-key="${k}"]`);
  if (opts) await opts();
  await page.click('#sheet-save');
  await page.waitForSelector('#entry-sheet', { state: 'detached' });
}
const nav = (page, name) => page.locator('nav.tabs').getByRole('link', { name, exact: true }).click();
const go = async (page, hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(40); };
const goAdd = async (page, type = 'spend') => { await go(page, 'add'); await page.click(`#add-type-${type}`); };
const cents = async (page, sel) => Number(await page.locator(sel).first().getAttribute('data-cents'));
const bal = async (page, id) => { await go(page, 'accounts'); return Number(await page.locator(`.acc-card[data-account="${id}"] .acc-card__balance`).getAttribute('data-cents')); };

const { context, page } = await open();

await step('Ekran startowy: od razu kafelki do dodania wydatku i dolne menu, bez przewijania', async () => {
  const vh = 740;
  for (const sel of ['#add-type-spend', '#tile-spend-acc_food', '#tile-spend-acc_car', 'nav.tabs']) {
    const box = await page.locator(sel).first().boundingBox();
    assert.ok(box && box.y + box.height <= vh, `${sel} widoczny na pierwszym ekranie (y=${box?.y}, h=${box?.height})`);
  }
  const navBox = await page.locator('nav.tabs').boundingBox();
  assert.ok(Math.abs(navBox.y + navBox.height - vh) < 2, 'menu przyklejone do dołu');
  assert.equal(await page.locator('nav.tabs a').count(), 5);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
  await page.screenshot({ path: `${SHOTS}/m-start.png` });
});

await step('Każde konto i kategoria ma własny kolor kafelka', async () => {
  const colors = await page.locator('.tile[data-target]:not(.tile--add)').evaluateAll((els) => els.map((e) => `${e.dataset.kind}:${e.dataset.target}:${e.style.getPropertyValue('--tc')}`));
  const accountColors = colors.filter((c) => c.startsWith('spend:')).map((c) => c.split(':')[2]);
  const categoryColors = colors.filter((c) => c.startsWith('expense:')).map((c) => c.split(':')[2]);
  assert.equal(accountColors.length, 7);
  assert.equal(categoryColors.length, 11);
  assert.equal(new Set([...accountColors, ...categoryColors]).size, 18, 'wszystkie kolory różne');
});

await step('Kto korzysta z telefonu: wybór podpisuje kolejne wpisy', async () => {
  await page.locator('#who-banner').getByRole('button', { name: 'Ada', exact: true }).click();
  assert.equal(await page.locator('#who-banner').count(), 0);
});

await step('Przychód: kafelek → klawiatura → zapis; klawiatura ekranowa i walidacja kwoty', async () => {
  await page.click('#add-type-income');
  await page.click('#tile-income-Adam');
  assert.equal(await page.locator('#sheet-save').isDisabled(), true, 'bez kwoty nie da się zapisać');
  for (const k of KEYS('6500')) await page.click(`#entry-sheet .key[data-key="${k}"]`);
  assert.equal((await page.textContent('#sheet-amount')).replace(/\s/g, ' '), '6 500 zł');
  await page.click('#entry-sheet .key[data-key="back"]');
  await page.click('#entry-sheet .key[data-key="0"]');
  await page.click('#sheet-save');
  await page.waitForSelector('#entry-sheet', { state: 'detached' });
  await enter(page, '#tile-income-Ada', '5200,50');
  await go(page, 'accounts');
  assert.equal(await cents(page, '#kpi-month-income .kpi__value'), 1170050);
});

await step('Wpłata na konto: pokazuje kwotę do rozdysponowania i ostrzega po przekroczeniu', async () => {
  await go(page, 'add');
  await page.click('#add-type-deposit');
  assert.equal(await cents(page, '#free-line strong'), 1170050);
  await page.click('#tile-deposit-acc_food');
  for (const k of KEYS('99999')) await page.click(`#entry-sheet .key[data-key="${k}"]`);
  assert.match(await page.textContent('#sheet-warn'), /Więcej niż zostało/);
  await page.keyboard.press('Escape');
  await enter(page, '#tile-deposit-acc_food', '1800');
  await enter(page, '#tile-deposit-acc_car', '600');
  assert.equal(await cents(page, '#free-line strong'), 1170050 - 240000);
});

await step('Wydatek z konta wirtualnego zmienia saldo; podpisany autorem; cofnięcie przyciskiem w komunikacie', async () => {
  assert.equal(await bal(page, 'acc_food'), 180000);
  await goAdd(page);
  await enter(page, '#tile-spend-acc_food', '23,5');
  assert.equal(await bal(page, 'acc_food'), 180000 - 2350);
  await goAdd(page);
  await enter(page, '#tile-spend-acc_food', '10');
  await page.locator('#toast .toast__action').click();
  assert.equal(await bal(page, 'acc_food'), 180000 - 2350, 'cofnięty wpis nie liczy się');
  await goAdd(page);
  assert.match(await page.locator('#recent-list .recent__row').first().textContent(), /Ada/);
});

await step('Ostrzeżenie: saldo konta spada poniżej zera', async () => {
  await goAdd(page);
  await page.click('#tile-spend-acc_car');
  for (const k of KEYS('990')) await page.click(`#entry-sheet .key[data-key="${k}"]`);
  assert.match(await page.textContent('#sheet-warn'), /minusie/);
  await page.keyboard.press('Escape');
});

await step('Nowa kategoria z kolorem i limitem; kafelek pokazuje ile zostało i ostrzega przy zbliżaniu się do limitu', async () => {
  await page.click('#add-category-tile');
  await page.fill('#nc-name', 'Internet');
  await page.fill('#nc-limit', '100');
  await page.locator('#nc-color .swatch').nth(9).click();
  await page.click('#nc-save');
  await page.waitForSelector('#new-category-dialog', { state: 'detached' });
  const tile = page.locator('.tile', { hasText: 'Internet' });
  assert.match(await tile.textContent(), /zostało 100 zł/);
  assert.equal(await tile.evaluate((e) => e.style.getPropertyValue('--tc')), '#f43f5e');
  await tile.click();
  assert.match(await page.textContent('#sheet-info'), /Limit: zostało 100,00 zł z 100,00 zł/);
  for (const k of KEYS('85')) await page.click(`#entry-sheet .key[data-key="${k}"]`);
  assert.match(await page.textContent('#sheet-warn'), /Zostanie 15,00 zł limitu/);
  await page.click('#sheet-save');
  await page.waitForSelector('#entry-sheet', { state: 'detached' });
  await page.waitForSelector('.tile--warn:has-text("Internet")');
  await enter(page, '.tile:has-text("Internet")', '30');
  assert.ok(await page.locator('.tile--bad', { hasText: 'Internet' }).isVisible());
  assert.match(await page.locator('.tile', { hasText: 'Internet' }).textContent(), /−15 zł/);
  assert.match(await page.locator('#toast').textContent(), /Przekroczysz limit/);
});

await step('Nowe konto wirtualne z koloru palety: kafelek, lista kont i pasek', async () => {
  await goAdd(page);
  await page.click('#add-account-tile');
  await page.fill('#na-name', 'Wakacje');
  await page.locator('#na-color .swatch').nth(14).click();
  await page.click('#na-save');
  await page.waitForSelector('#new-account-dialog', { state: 'detached' });
  assert.equal(await page.locator('.tile[data-kind="spend"]', { hasText: 'Wakacje' }).count(), 1);
  await go(page, 'accounts');
  const row = page.locator('.acc-card', { hasText: 'Wakacje' });
  assert.equal(await row.evaluate((e) => e.style.getPropertyValue('--ac')), '#2dd4bf');
  assert.equal(await row.locator('.minibar').count(), 1);
  assert.equal(await page.locator('.acc-card--low, .acc-card--negative', { hasText: 'Wakacje' }).count(), 0, 'nieużywane puste konto nie ostrzega');
});

await step('Przelew między kontami z okna na liście kont (bez osobnego ekranu)', async () => {
  await go(page, 'accounts');
  const before = { food: await bal(page, 'acc_food'), car: await bal(page, 'acc_car') };
  await page.click('#transfer-btn');
  await page.locator('#tr-from .chip', { hasText: 'Żarcie' }).click();
  await page.locator('#tr-to .chip', { hasText: 'Auto' }).click();
  await page.fill('#tr-amount', '50');
  await page.click('#tr-save');
  await page.waitForSelector('#transfer-form', { state: 'detached' });
  assert.equal(await bal(page, 'acc_food'), before.food - 5000);
  assert.equal(await bal(page, 'acc_car'), before.car + 5000);
  await page.click('#transfer-btn');
  await page.click('#tr-save');
  assert.match(await page.locator('#transfer-form .form-error').textContent(), /konto|Kwota/i);
  await page.keyboard.press('Escape');
});

await step('Ostatnie wpisy: tylko 3, edycja i usuwanie, filtr „tylko moje”', async () => {
  await go(page, 'add');
  assert.equal(await page.locator('#recent-list .recent__row').count(), 3);
  await page.locator('#recent-list .recent__row').first().getByRole('button', { name: /Edytuj/ }).click();
  await page.waitForSelector('dialog[aria-label="Edytuj wpis"]');
  await page.fill('dialog #edit-amount', '77');
  await page.locator('dialog').getByRole('button', { name: /Zapisz/ }).click();
  await page.waitForSelector('dialog', { state: 'detached' });
  assert.match(await page.locator('#recent-list .recent__row').first().textContent(), /77,00 zł/);
  await page.locator('#recent-list .recent__row').first().getByRole('button', { name: /Usuń/ }).click();
  await page.locator('dialog').getByRole('button', { name: 'Usuń' }).click();
  assert.equal(await page.locator('#recent-list .recent__row').count(), 3);
  await page.check('#only-mine');
  assert.ok((await page.locator('#recent-list .recent__row').count()) >= 1);
  assert.ok((await page.locator('#recent-list .recent__meta').allTextContents()).every((t) => /Ada/.test(t)));
  await page.uncheck('#only-mine');
});

await step('Filtr „Kto dodał” na liście wpisów', async () => {
  await go(page, 'entries');
  await page.selectOption('#flt-month', 'all');
  const all = await page.locator('#entries-table tbody tr').count();
  await page.selectOption('#flt-who', 'Adam');
  assert.equal(await page.locator('#entries-table tbody tr').count(), 0);
  await page.selectOption('#flt-who', 'mine');
  assert.equal(await page.locator('#entries-table tbody tr').count(), all);
});

await step('Powtarzanie co miesiąc: wpis z października pojawia się w listopadzie, nie podwaja się; można wstrzymać i usunąć', async () => {
  await goAdd(page);
  await enter(page, '#tile-expense-cat_rent', '1200', { opts: async () => {
    await page.click('#sheet-date-btn');
    await page.fill('#sheet-date', '2026-10-15');
    await page.check('#sheet-repeat');
  } });
  await page.reload();
  await page.waitForSelector('#main');
  await go(page, 'entries');
  await page.selectOption('#flt-month', '2026-11');
  assert.equal(await page.locator('#entries-table tbody tr', { hasText: 'Czynsz' }).count(), 1);
  assert.equal(await page.locator('#entries-table tbody tr', { hasText: '15.11.2026' }).count(), 1);
  await page.selectOption('#flt-month', '2026-12');
  assert.equal(await page.locator('#entries-table tbody tr', { hasText: 'Czynsz' }).count(), 0, 'grudniowy jeszcze nie – dopiero 15.');
  await page.reload();
  await go(page, 'entries');
  await page.selectOption('#flt-month', '2026-11');
  assert.equal(await page.locator('#entries-table tbody tr', { hasText: 'Czynsz' }).count(), 1);
  await go(page, 'settings');
  assert.match(await page.locator('#recurring-list').textContent(), /Czynsz.*1 200,00 zł.*15\. dnia miesiąca/);
  await page.getByRole('button', { name: 'Wstrzymaj' }).click();
  assert.match(await page.locator('#recurring-list').textContent(), /wstrzymane/);
  await page.getByRole('button', { name: 'Usuń' }).first().click();
  await page.locator('dialog').getByRole('button', { name: 'Przestań' }).click();
  assert.equal(await page.locator('#recurring-empty').count(), 1);
});

await step('Motyw jasny: przełączenie, zapamiętanie po odświeżeniu, czytelne kolory', async () => {
  await go(page, 'settings');
  await page.locator('#set-theme .chip', { hasText: 'Jasny' }).click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
  await page.reload();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
  await go(page, 'add');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.notEqual(bg, 'rgb(7, 11, 29)');
  await page.screenshot({ path: `${SHOTS}/m-start-light.png` });
  await go(page, 'settings');
  await page.locator('#set-theme .chip', { hasText: 'Ciemny' }).click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
});

await step('Dolne menu: Konta, Statystyki, Arkusz, Więcej → Ustawienia i powrót', async () => {
  await nav(page, 'Konta');
  await page.waitForSelector('#total-now');
  await nav(page, 'Statystyki');
  await page.waitForSelector('svg');
  await nav(page, 'Arkusz');
  await page.waitForSelector('#sheet-wrap');
  await nav(page, 'Więcej');
  await page.locator('.more__link', { hasText: 'Ustawienia i wygląd' }).click();
  await page.waitForSelector('#set-me');
  assert.equal(await page.locator('nav.tabs a.is-active').textContent(), 'Więcej');
  await page.getByRole('link', { name: '‹ Więcej' }).click();
  await nav(page, 'Dodaj');
  await page.waitForSelector('.tile');
});

await step('Kopia JSON ze starego formatu (bez kolorów kategorii, limitów, autorów) nadal się wczytuje', async () => {
  const old = await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('budzet-domowy:v1'));
    delete s.recurring;
    for (const c of s.categories) { delete c.color; delete c.limit; }
    for (const t of s.transactions) { delete t.by; delete t.at; }
    return JSON.stringify(s);
  });
  await page.evaluate((json) => { localStorage.setItem('budzet-domowy:v1', json); }, old);
  await page.reload();
  await page.waitForSelector('.tile');
  assert.ok((await page.locator('.tile[data-kind="expense"]').count()) >= 11);
});

await step('Mobile: przyciski, kafelki i klawisze mają min. 44 px', async () => {
  await goAdd(page);
  const small = await page.evaluate(() => [...document.querySelectorAll('button, .tile, a.tabs__link, select, input:not([type=hidden]):not([type=checkbox]):not([type=radio])')]
    .filter((e) => e.offsetParent !== null).map((e) => ({ t: (e.textContent || e.id || e.tagName).trim().slice(0, 25), h: e.getBoundingClientRect().height })).filter((x) => x.h < 43.5));
  assert.deepEqual(small, []);
  await page.click('#tile-spend-acc_food');
  const keys = await page.evaluate(() => [...document.querySelectorAll('.key, #sheet-save, .chipbtn')].map((e) => e.getBoundingClientRect().height).filter((h) => h < 43.5));
  assert.deepEqual(keys, []);
  await page.screenshot({ path: `${SHOTS}/m-sheet.png` });
  await page.keyboard.press('Escape');
});

await step('Brak poziomego przewijania i błędów konsoli na każdym ekranie telefonu', async () => {
  for (const hash of ['add', 'accounts', 'stats', 'sheet', 'more', 'entries', 'summary', 'balances', 'bulk', 'manage', 'settings', 'data']) {
    await go(page, hash);
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    if (hash !== 'sheet') assert.ok(w <= 360, `${hash}: szerokość ${w}`);
  }
  assert.deepEqual(page.errors, []);
});
await context.close();

await step('Przypomnienie od 10. dnia: baner, „Później” go chowa, przychód też; przed 10. brak', async () => {
  const before = await open('2026-12-09T12:00:00', 'add', { me: 'Adam' });
  assert.equal(await before.page.locator('#reminder-banner').count(), 0);
  await before.context.close();
  const { context: c2, page: p2 } = await open('2026-12-12T12:00:00', 'add', { me: 'Adam' });
  await p2.waitForSelector('#reminder-banner');
  assert.match(await p2.textContent('#reminder-banner'), /Minęło 10\./);
  await p2.reload();
  assert.equal(await p2.locator('#reminder-banner').count(), 1, 'nie znika po odświeżeniu');
  await p2.getByRole('button', { name: 'Później' }).click();
  assert.equal(await p2.locator('#reminder-banner').count(), 0);
  await p2.reload();
  assert.equal(await p2.locator('#reminder-banner').count(), 0, 'zapamiętane w tym miesiącu');
  await c2.close();
  const { context: c3, page: p3 } = await open('2026-12-12T12:00:00', 'add', { me: 'Adam' });
  await p3.click('#add-type-income');
  await enter(p3, '#tile-income-Adam', '1');
  assert.equal(await p3.locator('#reminder-banner').count(), 0, 'po dodaniu przychodu przypomnienie znika');
  await go(p3, 'settings');
  const [download] = await Promise.all([p3.waitForEvent('download'), p3.locator('#download-ics').dispatchEvent('click')]);
  assert.equal(download.suggestedFilename(), 'budzet-przypomnienie.ics');
  await c3.close();
});

await browser.close();
console.log(results.join('\n'));
console.log(`\n${results.length - failures}/${results.length} kroków OK`);
process.exit(failures ? 1 : 0);
