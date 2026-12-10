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

// Saving a tracked fixed expense opens the "Zapłacone?" window; `answer` picks Tak/Nie (null = Anuluj).
async function save(page, answer = 'no') {
  await page.click('#sheet-save');
  const dlg = page.locator('#paid-dialog');
  if (await dlg.waitFor({ state: 'visible', timeout: 500 }).then(() => true, () => false)) await page.click(`#paid-${answer === null ? 'cancel' : answer}`);
}
const KEYS = (text) => [...text].map((c) => (c === '.' ? ',' : c));
async function enter(page, tile, amount, { opts } = {}) {
  await page.click(tile);
  await page.waitForSelector('#entry-sheet[open]');
  for (const k of KEYS(amount)) await page.click(`#entry-sheet .key[data-key="${k}"]`);
  if (opts) await opts();
  await save(page);
  await page.waitForSelector('#entry-sheet', { state: 'detached' });
}
const nav = (page, name) => page.locator('nav.tabs').getByRole('link', { name, exact: true }).click();
const go = async (page, hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(40); if (hash === 'manage') { await page.evaluate(() => { document.querySelectorAll('details.fold').forEach((d) => { d.open = true; }); }); await page.waitForTimeout(30); } };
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
  assert.equal(await page.locator('nav.tabs a').count(), 4);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
  await page.screenshot({ path: `${SHOTS}/m-start.png` });
});

await step('Każde konto i kategoria ma własny kolor kafelka', async () => {
  const colors = await page.locator('.tile[data-target]:not(.tile--add)').evaluateAll((els) => els.map((e) => `${e.dataset.kind}:${e.dataset.target}:${e.style.getPropertyValue('--tc')}`));
  const accountColors = colors.filter((c) => c.startsWith('spend:')).map((c) => c.split(':')[2]);
  const categoryColors = colors.filter((c) => c.startsWith('expense:')).map((c) => c.split(':')[2]);
  assert.equal(accountColors.length, 8);
  assert.equal(categoryColors.length, 4); // Kredyty, Media, Nadpłata + the separate „Poza budżetem” tile
  assert.equal(new Set([...accountColors, ...categoryColors]).size, 12, 'wszystkie kolory różne');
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
  await save(page);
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
  assert.equal(await page.locator('#add-category-tile, #add-account-tile, .tile--add').count(), 0); // adding is only in the options
  await go(page, 'manage');
  await page.fill('#cat-new-name', 'Internet');
  await page.fill('#new-category input[name="limit"]', '100');
  await page.locator('#cat-new-color .swatch').nth(9).click();
  await page.getByRole('button', { name: 'Dodaj kategorię' }).click();
  await goAdd(page);
  const tile = page.locator('.tile', { hasText: 'Internet' });
  assert.match(await tile.textContent(), /zostało 100 zł/);
  assert.equal(await tile.evaluate((e) => e.style.getPropertyValue('--tc')), '#f43f5e');
  await tile.click();
  assert.match(await page.textContent('#sheet-info'), /Limit: zostało 100,00 zł z 100,00 zł/);
  for (const k of KEYS('85')) await page.click(`#entry-sheet .key[data-key="${k}"]`);
  assert.match(await page.textContent('#sheet-warn'), /Zostanie 15,00 zł limitu/);
  await save(page);
  await page.waitForSelector('#entry-sheet', { state: 'detached' });
  await page.waitForSelector('.tile--warn:has-text("Internet")');
  await enter(page, '.tile:has-text("Internet")', '30');
  assert.ok(await page.locator('.tile--bad', { hasText: 'Internet' }).isVisible());
  assert.match(await page.locator('.tile', { hasText: 'Internet' }).textContent(), /−15 zł/);
  assert.match(await page.locator('#toast').textContent(), /Przekroczysz limit/);
});

await step('Nowe konto wirtualne z koloru palety: kafelek, lista kont i pasek', async () => {
  await go(page, 'manage');
  await page.fill('#acc-new-name', 'Wakacje');
  await page.locator('#acc-new-color .swatch').nth(14).click();
  await page.getByRole('button', { name: 'Dodaj konto' }).click();
  await goAdd(page);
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
  await page.locator('#tr-from').selectOption({ label: 'Jedzenie' });
  await page.locator('#tr-to').selectOption({ label: 'Auto' });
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

await step('Ostatnie wpisy: przycisk prowadzi do pełnej historii, min. 44 px, działa z klawiatury', async () => {
  await go(page, 'add');
  const btn = page.locator('#recent-open');
  assert.ok((await btn.boundingBox()).height >= 44);
  await btn.focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('#entries-table');
  assert.equal(await page.evaluate(() => location.hash), '#entries');
});

await step('Ostatnie wpisy: tylko 5, edycja i usuwanie, filtr „tylko moje”', async () => {
  await go(page, 'add');
  assert.equal(await page.locator('#recent-list .recent__row').count(), 5);
  await page.locator('#recent-list .recent__row').first().getByRole('button', { name: /Edytuj/ }).click();
  await page.waitForSelector('dialog[aria-label="Edytuj wpis"]');
  await page.fill('dialog #edit-amount', '77');
  await page.locator('dialog').getByRole('button', { name: /Zapisz/ }).click();
  await page.waitForSelector('dialog', { state: 'detached' });
  assert.match(await page.locator('#recent-list .recent__row').first().textContent(), /77,00 zł/);
  await page.locator('#recent-list .recent__row').first().getByRole('button', { name: /Usuń/ }).click();
  await page.locator('dialog').getByRole('button', { name: 'Usuń' }).click();
  assert.equal(await page.locator('#recent-list .recent__row').count(), 5);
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
  await enter(page, '#tile-expense-cat_media', '1200', { opts: async () => {
    await page.click('#sheet-subs .subchip[data-sub="sub_rent"]');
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
  assert.match(await page.locator('#recurring-list').textContent(), /Media › Czynsz.*1 200,00 zł.*15\. dnia miesiąca/);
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

await step('Dolne menu: Konta, Statystyki, Więcej → Arkusz (w „Więcej”, nie na pasku) i Ustawienia, powrót', async () => {
  await nav(page, 'Konta');
  await page.waitForSelector('#total-now');
  await nav(page, 'Statystyki');
  await page.waitForSelector('svg');
  assert.equal(await page.locator('nav.tabs a', { hasText: 'Arkusz' }).count(), 0, 'Arkusz nie jest na pasku');
  assert.equal(await page.locator('nav.tabs a').count(), 4);
  await nav(page, 'Więcej');
  await page.locator('.more__link', { hasText: 'Arkusz roczny' }).click();
  await page.waitForSelector('#sheet-wrap');
  assert.equal(await page.locator('nav.tabs a.is-active').textContent(), 'Więcej'); // „Więcej” stays highlighted while the sheet is open
  await page.getByRole('link', { name: '‹ Więcej' }).click();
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
  assert.ok((await page.locator('.tile[data-kind="expense"]').count()) >= 4);
});

await step('Wpłata z przychodów na oszczędności, ING i ŻR: zmniejsza „do rozdysponowania”, nie zmienia sum', async () => {
  await goAdd(page, 'income');
  await enter(page, '#tile-income-Adam', '5000');
  await go(page, 'accounts');
  const total = await cents(page, '#total-now');
  await goAdd(page, 'deposit');
  const free0 = await cents(page, '#free-line strong');
  for (const [id, amount] of [['savings', '1000'], ['ing', '200'], ['zr', '100']]) {
    assert.equal(await page.locator(`#tile-deposit-${id}`).count(), 1);
    await enter(page, `#tile-deposit-${id}`, amount);
  }
  assert.equal(await cents(page, '#free-line strong'), free0 - 130000);
  assert.equal(await cents(page, '#glance-total'), total); // balances come only from "Salda i waluty"
  await go(page, 'accounts');
  assert.equal(await cents(page, '#total-now'), total);
  const list = await page.locator('#savings-list').textContent();
  assert.match(list, /Oszczędności \(OKO Adam\)/);
  assert.match(list, /Adam ING/);
  assert.match(list, /Żelazna rezerwa/);
  // statistics: separate "Oszczędności" block with the same amounts, not added to spending
  await go(page, 'stats');
  await page.selectOption('#stats-year', '2026');
  assert.equal(await cents(page, '#stats-saved .kpi__value'), 110000);
  assert.equal(await cents(page, '#stats-saved-savings .kpi__value'), 100000);
  assert.equal(await cents(page, '#stats-saved-ing .kpi__value'), 20000);
  assert.equal(await cents(page, '#stats-saved-zr .kpi__value'), 10000);
  assert.match(await page.locator('#stats-savings').textContent(), /nie w „faktycznie wydane”/);
});

await step('Konto Jedzenie i inne osobne są w grupie „kont fizycznych”, nie wśród wirtualnych', async () => {
  await goAdd(page, 'spend');
  const sections = await page.locator('.tiles-group').evaluateAll((els) => els.map((e) => ({ title: e.querySelector('h2').textContent, tiles: [...e.querySelectorAll('.tile[data-target]')].map((t) => t.dataset.target) })));
  const virt = sections.find((x) => x.title === 'Z konta wirtualnego').tiles;
  const phys = sections.find((x) => x.title === 'Z konta fizycznego').tiles;
  assert.deepEqual(virt.slice(0, 3), ['acc_health', 'acc_dates', 'acc_car']); // plus any account added in earlier steps
  assert.ok(!virt.includes('acc_food') && !virt.includes('acc_subs'));
  assert.deepEqual(phys, ['acc_food', 'acc_subs', 'acc_free_adam', 'acc_free_ada']);
  await go(page, 'accounts');
  assert.equal(await page.locator('#physical-list .acc-card').count(), 4);
  assert.ok(await page.locator('#account-list .acc-card').count() >= 3);
});

await step('Rotacyjne Adam/Ada: wpłaty i wybór przy wydatku z konta wirtualnego i „Poza budżetem”, nie przy kontach fizycznych; statystyka „ile przelać”', async () => {
  await goAdd(page, 'spend');
  await page.click('#tile-spend-acc_car');
  await page.waitForSelector('#sheet-cards');
  assert.equal(await page.locator('#sheet-cards [data-card]').count(), 3); // Adam, Ada, Poza budżetem
  assert.equal((await page.locator('#sheet-cards [data-card="none"]').textContent()).trim(), 'Poza budżetem');
  await page.click('#sheet-cards [data-card="none"]'); // needs a description: the field shows up and saving is refused without it
  assert.equal(await page.locator('#sheet-note').isVisible(), true);
  for (const k of ['2', '5']) await page.click(`.key[data-key="${k}"]`);
  await page.click('#sheet-save');
  assert.match(await page.locator('#sheet-error').textContent(), /opis jest obowiązkowy/);
  assert.equal(await page.locator('#entry-sheet').count(), 1);
  await page.click('#sheet-cards [data-card="none"]'); // tap again clears it; the description is optional again
  await page.click('#sheet-cards [data-card="Adam"]');
  assert.equal(await page.locator('#sheet-cards [data-card="Adam"]').getAttribute('aria-pressed'), 'true');
  await page.click('#sheet-save');
  await page.waitForSelector('#entry-sheet', { state: 'detached' });
  await goAdd(page, 'spend');
  await page.click('#tile-spend-acc_food'); // physical account: no card choice
  assert.equal(await page.locator('#sheet-cards').count(), 0);
  await page.keyboard.press('Escape');
  await page.click('#tile-expense-outside');
  assert.equal(await page.locator('#sheet-cards [data-card]').count(), 3); // Adam, Ada, Poza budżetem
  await page.click('#sheet-cards [data-card="Ada"]');
  await page.click('.key[data-key="4"]');
  await page.fill('#sheet-note', 'prezent');
  await page.click('#sheet-save');
  await page.waitForSelector('#entry-sheet', { state: 'detached' });
  await goAdd(page, 'deposit');
  assert.equal(await page.locator('#tile-deposit-rot_adam').count(), 1); // rotating accounts take deposits
  await enter(page, '#tile-deposit-rot_adam', '100');
  await goAdd(page, 'spend');
  assert.equal(await page.locator('#tile-deposit-rot_adam').count(), 0); // but are not on the main spend screen
  assert.equal(await cents(page, '#glance-rotating'), 400000 + 10000 - 2500 - 400);
  assert.equal(await page.locator('#glance-free').count(), 0); // „do rozdysponowania” only at deposits and bulk entry
    await goAdd(page, 'spend');
  await page.click('#tile-spend-acc_health'); // no card chosen
  await page.click('.key[data-key="5"]');
  await page.click('#sheet-save');
  await page.waitForSelector('#entry-sheet', { state: 'detached' });
  await go(page, 'stats');
  const txt = await page.locator('#card-stats').textContent();
  assert.match(txt, /Rotacyjne Adam[\s\S]*25,00[\s\S]*Auto/);
  assert.match(txt, /Rotacyjne Ada[\s\S]*4,00[\s\S]*Poza budżetem/);
  // unexplained spending (no card chosen) can be assigned right here
  const rows = page.locator('#unexplained .unx__row');
  const n = await rows.count();
  assert.ok(n >= 1, 'wpisy bez karty są do wyjaśnienia');
  await rows.first().locator('[data-assign="none"]').click();
  assert.equal(await page.locator('#unexplained .unx__row').count(), n, 'bez opisu wpis zostaje na liście');
  await rows.first().locator('.unx__note').fill('prezent dla mamy');
  await rows.first().locator('[data-assign-save]').click();
  assert.equal(await page.locator('#unexplained .unx__row').count(), n - 1);
  assert.match(await page.locator('#cards-period').inputValue(), /^\d{4}-\d{2}$/);
});

await step('Konta: wszystkie konta (też rotacyjne i oszczędności), po wejściu w konto lista wszystkich wpisów', async () => {
  await go(page, 'accounts');
  assert.equal(await page.locator('#rotating-list .acc-card').count(), 2);
  assert.equal(await page.locator('#savings-list .acc-card').count(), 3);
  await page.locator('#rotating-list .acc-card[data-account="@rot_adam"]').click();
  await page.waitForSelector('#account-history');
  const text = await page.locator('#account-history').textContent();
  assert.match(text, /Wpłata/);
  assert.match(text, /Zapłacono kartą/);
  assert.match(text, /prezent|Apteka|Auto/);
  await page.click('#account-back');
  await page.locator('#account-list .acc-card[data-account="acc_car"]').click();
  assert.ok(await page.locator('#account-history li').count() >= 1);
  assert.match(await page.locator('#account-history').textContent(), /Auto|Paliwo|Wpłata|Wydatek/);
  await page.click('#account-back');
});

await step('Usuwanie konta: wybór co z saldem, saldo przenosi się, historia zostaje, przywracanie', async () => {
  await go(page, 'manage');
  await page.fill('#acc-new-name', 'Basen');
  await page.getByRole('button', { name: 'Dodaj konto' }).click();
  await goAdd(page, 'deposit');
  await enter(page, '.tile[data-kind="deposit"]:has-text("Basen")', '300');
  const health0 = await bal(page, 'acc_health');
  await go(page, 'manage');
  await page.locator('[data-acct-row]:has-text("Basen")').getByRole('button', { name: 'Usuń' }).click();
  assert.match(await page.locator('#delete-account-dialog').textContent(), /Saldo konta: 300,00/);
  await page.click('#del-confirm');
  assert.match(await page.locator('#delete-account-form .form-error').textContent(), /Wybierz/);
  await page.selectOption('#del-move', 'acc_health');
  await page.click('#del-confirm');
  await page.waitForSelector('#delete-account-dialog', { state: 'detached' });
  assert.equal(await bal(page, 'acc_health'), health0 + 30000);
  assert.equal(await page.locator('.acc-card:has-text("Basen")').count(), 0);
  await goAdd(page, 'spend');
  assert.equal(await page.locator('.tile:has-text("Basen")').count(), 0);
  await go(page, 'manage');
  await page.locator('#deleted-accounts summary').click();
  await page.locator('[data-deleted-account]:has-text("Basen")').getByRole('button', { name: 'Przywróć' }).click();
  await go(page, 'accounts');
  assert.equal(await page.locator('.acc-card:has-text("Basen")').count(), 1);
  await go(page, 'entries');
  assert.ok((await page.locator('#entries-table, .entries').first().textContent()).includes('Basen'));
});

await step('Podkategorie na koncie: domyślna Paliwo jest podpowiedzią, można ją zmienić lub odznaczyć; widać je we wpisach i statystykach', async () => {
  await goAdd(page, 'spend');
  await page.click('#tile-spend-acc_car');
  await page.waitForSelector('#entry-sheet[open]');
  const names = await page.locator('#sheet-subs .subchip').allTextContents();
  assert.deepEqual(names, ['Paliwo', 'Naprawy', 'Części', 'Ubezpieczenie']);
  assert.equal(await page.locator('#sheet-subs .subchip[data-sub="sub_car_fuel"]').getAttribute('aria-pressed'), 'true');
  for (const k of ['5', '0']) await page.click(`#entry-sheet .key[data-key="${k}"]`);
  await save(page);
  await page.waitForSelector('#entry-sheet', { state: 'detached' });
  await enter(page, '#tile-spend-acc_car', '70', { opts: async () => { await page.click('#sheet-subs .subchip[data-sub="sub_car_repair"]'); } });
  await enter(page, '#tile-spend-acc_dates', '10'); // an account without sub-categories works as before
  await go(page, 'entries');
  const text = await page.locator('#entries-table').textContent();
  assert.match(text, /Auto › Paliwo →/);
  assert.match(text, /Auto › Naprawy →/);
  await go(page, 'stats');
  await page.click('#stats-detail');
  const table = await page.locator('#spending-table').textContent();
  assert.match(table, /Auto › Paliwo/);
  assert.match(table, /Auto › Naprawy/);
  await page.click('#stats-general');
  assert.doesNotMatch(await page.locator('#spending-table').textContent(), /Auto › Paliwo/);
  assert.match(await page.locator('#spending-table').textContent(), /Auto/);
});

await step('„Zapłacone? Tak / Nie” wyskakuje po Zapisz i wymaga odpowiedzi; rubryka „Do zapłaty” na górze; strona Stałe wydatki', async () => {
  await goAdd(page, 'spend');
  const due0 = (await page.locator('#due-toggle').count()) ? Number(await page.locator('#due-count').getAttribute('data-count')) : 0; // e.g. the earlier „Internet” entry
  const sum0 = due0 ? Number(await page.locator('#due-toggle .due__sum').getAttribute('data-cents')) : 0;
  const pressKeys = async (keys) => { for (const k of keys) await page.click(`#entry-sheet .key[data-key="${k}"]`); };
  // Kredyty › Rata Adam: the question is a window after Zapisz; it cannot be skipped
  await page.click('#tile-expense-cat_loans');
  await page.waitForSelector('#entry-sheet[open]');
  assert.equal(await page.locator('#sheet-paid').count(), 0); // no inline switch any more
  await page.click('#sheet-subs .subchip[data-sub="sub_loan_adam"]');
  await pressKeys(['1', '5', '0', '0']);
  await page.click('#sheet-save');
  await page.waitForSelector('#paid-dialog[open]');
  assert.match(await page.locator('#paid-dialog').textContent(), /Czy ten wydatek jest już zapłacony/);
  assert.equal(await page.locator('#paid-dialog [aria-pressed="true"]').count(), 0); // no default answer
  await page.keyboard.press('Escape'); // closing without an answer = Anuluj
  assert.equal(await page.locator('#paid-dialog').count(), 0);
  assert.equal(await page.locator('#entry-sheet[open]').count(), 1); // back on the keypad, nothing saved
  assert.equal(await page.locator('#toast.is-visible').filter({ hasText: 'Rata Adam' }).count(), 0);
  await page.click('#sheet-save');
  await page.click('#paid-cancel');
  assert.equal(await page.locator('#entry-sheet[open]').count(), 1);
  await page.click('#sheet-save');
  await page.click('#paid-no');
  await page.waitForSelector('#entry-sheet', { state: 'detached' });
  // Media › Prąd: answered Tak -> not in the strip
  await page.click('#tile-expense-cat_media');
  await page.waitForSelector('#entry-sheet[open]');
  await page.click('#sheet-subs .subchip[data-sub="sub_power"]');
  await pressKeys(['9', '9']);
  await page.click('#sheet-save');
  await page.click('#paid-yes');
  await page.waitForSelector('#entry-sheet', { state: 'detached' });
  // Media › Czynsz entered as "Nie"
  await enter(page, '#tile-expense-cat_media', '1200', { opts: async () => { await page.click('#sheet-subs .subchip[data-sub="sub_rent"]'); } });
  // the strip: one low line, collapsed, with count and sum
  const strip = page.locator('#due-toggle');
  assert.equal(Number(await page.locator('#due-count').getAttribute('data-count')), due0 + 2);
  assert.equal(Number(await page.locator('#due-toggle .due__sum').getAttribute('data-cents')), sum0 + 270000);
  const box = await strip.boundingBox();
  assert.ok(box.height <= 52, `rubryka jest niska (${box.height}px)`);
  assert.equal(await page.locator('.due__row').count(), 0); // collapsed
  assert.ok(await page.locator('#tile-spend-acc_car').isVisible());
  await strip.click();
  assert.equal(await page.locator('.due__row').count(), due0 + 2);
  assert.equal(await page.locator('.due__row[data-item="cat_media/sub_power"]').count(), 0);
  // the amount of an item can be changed right in the list; sums follow, nothing becomes paid
  const rentInput = page.locator('.due__row[data-item="cat_media/sub_rent"] .due__input');
  assert.equal(Number(await rentInput.getAttribute('data-cents')), 120000);
  await rentInput.fill('1250,50');
  await rentInput.press('Enter');
  await page.waitForFunction(() => Number(document.querySelector('#due-toggle .due__sum').dataset.cents) > 0);
  assert.equal(Number(await page.locator('#due-toggle .due__sum').getAttribute('data-cents')), sum0 + 270000 + 5050);
  assert.equal(Number(await page.locator('.due__row[data-item="cat_media/sub_rent"] .due__input').getAttribute('data-cents')), 125050);
  await page.locator('.due__row[data-item="cat_media/sub_rent"] .due__input').fill('abc');
  await page.locator('.due__row[data-item="cat_media/sub_rent"] .due__input').press('Enter');
  assert.equal(Number(await page.locator('.due__row[data-item="cat_media/sub_rent"] .due__input').getAttribute('data-cents')), 125050, 'zły zapis nic nie zmienia');
  await page.locator('.due__row[data-item="cat_media/sub_rent"] .due__input').fill('1200');
  await page.locator('.due__row[data-item="cat_media/sub_rent"] .due__input').press('Enter');
  assert.equal(Number(await page.locator('#due-toggle .due__sum').getAttribute('data-cents')), sum0 + 270000);
  // one tap, no confirmation
  await page.locator('.due__row[data-item="cat_media/sub_rent"] .due__pay').click();
  assert.equal(await page.locator('dialog[open]').count(), 0);
  assert.equal(Number(await page.locator('#due-count').getAttribute('data-count')), due0 + 1);
  await page.evaluate(() => { location.hash = 'fixed'; });
  await page.waitForSelector('#fixed-summary');
  const row = page.locator('.paid-row[data-item="cat_loans/sub_loan_adam"]');
  assert.equal(await row.getAttribute('aria-pressed'), 'false');
  await row.click();
  assert.equal(await page.locator('.paid-row[data-item="cat_loans/sub_loan_adam"]').getAttribute('aria-pressed'), 'true');
  await page.click('button[aria-label="Następny miesiąc"]');
  assert.equal(await page.locator('.paid-row.is-paid').count(), 0);
  await page.click('button[aria-label="Poprzedni miesiąc"]');
  await goAdd(page, 'spend');
  assert.equal(await page.locator('.due__row[data-item="cat_loans/sub_loan_adam"]').count(), 0);
});

await step('Podkategorie w Mediach i Kredytach są na miejscu (też po odświeżeniu) i można je wybrać', async () => {
  await goAdd(page, 'spend');
  for (const [tile, expected] of [['#tile-expense-cat_media', ['Czynsz', 'Prąd', 'Play']], ['#tile-expense-cat_loans', ['Rata Adam', 'Rata Ada', 'Rata Medlinker', 'Rata Dacia']]]) {
    await page.click(tile);
    await page.waitForSelector('#entry-sheet[open]');
    assert.deepEqual(await page.locator('#sheet-subs .subchip').allTextContents(), expected);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#entry-sheet', { state: 'detached' });
  }
});

await step('„Poza budżetem”: osobny kafelek, opis obowiązkowy, nie ma go wśród stałych wydatków', async () => {
  await goAdd(page, 'spend');
  assert.equal(await page.locator('#tile-expense-outside').count(), 1);
  assert.equal(await page.locator('.paid-row[data-item^="cat_outside"]').count(), 0);
  await page.click('#tile-expense-outside');
  await page.waitForSelector('#entry-sheet[open]');
  assert.ok(await page.locator('#sheet-note').isVisible()); // note field open from the start
  for (const k of ['4', '0']) await page.click(`#entry-sheet .key[data-key="${k}"]`);
  await save(page);
  assert.match(await page.locator('#sheet-error').textContent(), /opis jest obowiązkowy/);
  assert.ok(await page.locator('#entry-sheet[open]').count() === 1);
  await page.fill('#sheet-note', 'prezent dla cioci');
  await save(page);
  await page.waitForSelector('#entry-sheet', { state: 'detached' });
  await go(page, 'entries');
  assert.match(await page.locator('#entries-table').textContent(), /Poza budżetem.*prezent dla cioci/);
});

await step('Własna kolejność kont (strzałki, zapamiętana po odświeżeniu) i dowolny kolor z palety systemowej', async () => {
  await go(page, 'manage');
  await page.locator('form[data-account="acc_car"] [data-move="up"]').click();
  const order = async () => { await goAdd(page, 'spend'); return page.locator('.tiles-group').first().locator('.tile[data-target]:not(.tile--add)').evaluateAll((els) => els.map((e) => e.dataset.target)); };
  assert.deepEqual((await order()).slice(0, 3), ['acc_health', 'acc_car', 'acc_dates']);
  await page.reload();
  await page.waitForSelector('#main');
  assert.deepEqual((await order()).slice(0, 3), ['acc_health', 'acc_car', 'acc_dates']);
  await go(page, 'manage');
  await page.locator('form[data-account="acc_car"] [data-move="down"]').click();
  assert.deepEqual((await order()).slice(0, 3), ['acc_health', 'acc_dates', 'acc_car']);
  // any color
  await go(page, 'manage');
  await page.locator('#acc-acc_dates-color-custom').evaluate((el) => { el.value = '#123abc'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.locator('form[data-account="acc_dates"]').getByRole('button', { name: 'Zapisz' }).click();
  await goAdd(page, 'spend');
  assert.match(await page.locator('#tile-spend-acc_dates').getAttribute('style'), /#123abc/i);
  await go(page, 'manage');
  assert.equal(await page.locator('#acc-acc_dates-color-custom').inputValue(), '#123abc'); // remembered, shown as chosen
});

await step('Edytor podkategorii: dodanie, zmiana nazwy, domyślna (opcjonalna), przesunięcie, usunięcie', async () => {
  await go(page, 'manage');
  const box = page.locator('[data-subs="acc_health"]');
  await box.locator('[data-sub-new]').fill('Lekarz');
  await box.locator('[data-sub-new]').press('Enter');
  await box.locator('[data-sub-new]').fill('lekarz');
  await box.getByRole('button', { name: 'Dodaj' }).click();
  assert.match(await page.locator('#toast').textContent(), /już istnieje/);
  await page.locator('[data-subs="acc_health"] [data-sub-new]').fill('Apteka');
  await page.locator('[data-subs="acc_health"]').getByRole('button', { name: 'Dodaj' }).click();
  const subs = page.locator('[data-subs="acc_health"] .subs__row');
  assert.equal(await subs.count(), 2);
  await subs.first().locator('input[type="text"]').fill('Dentysta');
  await subs.first().locator('input[type="text"]').press('Tab');
  await page.locator('[data-subs="acc_health"] [data-default]').first().click();
  await goAdd(page, 'spend');
  await page.click('#tile-spend-acc_health');
  await page.waitForSelector('#entry-sheet[open]');
  assert.deepEqual(await page.locator('#sheet-subs .subchip').allTextContents(), ['Dentysta', 'Apteka']);
  assert.equal(await page.locator('#sheet-subs .subchip').first().getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#entry-sheet', { state: 'detached' });
  await go(page, 'manage');
  await page.locator('[data-subs="acc_health"] [data-default]').first().click(); // clearing the default is allowed
  await page.locator('[data-subs="acc_health"] .subs__row').nth(1).getByRole('button', { name: /Przesuń wyżej/ }).click();
  assert.equal(await page.locator('[data-subs="acc_health"] .subs__row input[type="text"]').first().inputValue(), 'Apteka');
  await page.locator('[data-subs="acc_health"] .subs__row').first().getByRole('button', { name: /Usuń podkategorię/ }).click();
  assert.equal(await page.locator('[data-subs="acc_health"] .subs__row').count(), 1);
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
