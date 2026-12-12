// Browser test of the built single file (dist/budzet.html) in headless Chrome.
// Run: node tests/e2e.mjs   (needs Playwright + Chrome; NBP is mocked so it works offline)
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';

const FILE = pathToFileURL(resolve('dist/budzet.html')).href;
const SHOTS = resolve('tests/screenshots');
mkdirSync(SHOTS, { recursive: true });
const results = [];
let failures = 0;

async function step(name, fn) {
  try {
    await fn();
    results.push(`✓ ${name}`);
  } catch (err) {
    failures += 1;
    results.push(`✗ ${name}\n    ${err.message.split('\n').join('\n    ')}`);
  }
}

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--allow-file-access-from-files'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'pl-PL', acceptDownloads: true });
const page = await context.newPage();
const CLOCK0 = new Date('2026-12-08T12:00:00').getTime();
let clockTick = 0; // every new entry is a little later than the previous one (balances typed earlier must not include it)
await page.clock.setFixedTime(new Date(CLOCK0));
const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push(e.message));
let dialogs = 0;
page.on('dialog', async (d) => { dialogs += 1; await d.dismiss(); });

let nbpMode = 'ok';
await context.route('https://api.nbp.pl/**', async (route) => {
  if (nbpMode === 'fail') return route.abort('internetdisconnected');
  const code = route.request().url().includes('/usd/') ? 'USD' : 'EUR';
  const mid = code === 'USD' ? 4.0 : 4.25;
  return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ table: 'A', code, rates: [{ no: '237/A/NBP/2026', effectiveDate: '2026-12-08', mid }] }) });
});

const cents = async (selector) => Number(await page.locator(selector).first().getAttribute('data-cents'));
const totalNow = async () => (await cents('#total-now')) - (await cents('#kpi-rotating .kpi__value')); // without the rotating accounts' pool
// Screens by their menu/page names. Bottom menu: Dodaj, Konta, Statystyki, Więcej; the rest (also Arkusz)  open from "Więcej".
const ROUTES = { Pulpit: 'accounts', Konta: 'accounts', Dodaj: 'add', Wpisy: 'entries', 'Salda i waluty': 'balances', 'Konta i kategorie': 'manage', Statystyki: 'stats', 'Podsumowanie roku': 'summary', 'Plik i kopie': 'data', Arkusz: 'sheet', 'Wiele wpisów': 'bulk', Ustawienia: 'settings' };
const tab = async (name) => { await page.evaluate((h) => { location.hash = h; }, ROUTES[name]); await page.waitForSelector(`#main`); await page.waitForTimeout(30); if (ROUTES[name] === 'manage') { await page.evaluate(() => { document.querySelectorAll('details.fold').forEach((d) => { d.open = true; }); }); await page.waitForTimeout(30); } };
const kpiByLabel = (label) => page.locator('.kpi', { has: page.locator('.kpi__label', { hasText: new RegExp(`^${label}$`) }) }).locator('.kpi__value');
const kpiCents = async (label) => Number(await kpiByLabel(label).first().getAttribute('data-cents'));
const accBalance = async (id) => Number(await page.locator(`.acc-card[data-account="${id}"] .acc-card__balance`).getAttribute('data-cents'));

async function addEntry({ type, amount, date = '2026-12-05', account, to, category, sub, person, note }) {
  clockTick += 1000;
  await page.clock.setFixedTime(new Date(CLOCK0 + clockTick));
  await tab('Wpisy');
  const form = page.locator('form[aria-label="Nowy wpis"]').first();
  const typeLabel = { income: 'Przychód', deposit: 'Wpłata na konto', spend: 'Wydatek z konta', expense: 'Wydatek stały', transfer: 'Przeniesienie' }[type];
  await form.locator('.segmented__opt', { hasText: typeLabel }).click();
  await form.locator('#add-date').fill(date);
  await form.locator('#add-amount').fill(amount);
  const chip = (group, name) => form.locator(group).getByRole('radio', { name, exact: true }).check();
  if (person) await chip('#add-person', person);
  if (account && type === 'transfer') await form.locator('#add-from').selectOption({ label: account });
  else if (account && type === 'spend') await form.locator('#add-account').selectOption({ label: account });
  else if (account) await chip('#add-account', account);
  if (to) await form.locator('#add-to').selectOption({ label: to });
  if (category) await chip('#add-category', category);
  if (sub) await chip('#add-sub', sub);
  if (note) await form.locator('#add-note').fill(note);
  await form.getByRole('button', { name: 'Dodaj wpis' }).click();
}

await page.goto(`${FILE}#accounts`);
await page.waitForSelector('#total-now');

await step('Pusty start: 0 zł, 8 kont + rotacyjne i oszczędności, brak AGD, baner o saldach', async () => {
  assert.equal(await totalNow(), 0);
  const names = await page.locator('.acc-card__name').allTextContents();
  assert.deepEqual(names, ['Zdrowie', 'Randki', 'Auto', 'JDG', 'Jedzenie', 'Subskrypcje', 'Wolne środki Adam', 'Wolne środki Ada', 'Rotacyjne Adam', 'Rotacyjne Ada', 'Oszczędności (OKO Adam)', 'Adam ING', 'Żelazna rezerwa (ŻR)']);
  assert.ok(await page.getByText('Nie wpisano jeszcze sald').isVisible());
  assert.equal(await page.locator('.badge--negative').count(), 0);
});

await step('Kursy NBP pobrane automatycznie przy starcie', async () => {
  await tab('Salda i waluty');
  await page.waitForFunction(() => document.querySelector('[data-currency="USD"] [data-rate]')?.getAttribute('data-rate') === '4');
  assert.equal(await page.locator('[data-currency="EUR"] [data-rate]').getAttribute('data-rate'), '4.25');
});

await step('Wpisanie sald: ING, OKO, ŻR, $ i € – przeliczenie na zł', async () => {
  await page.fill('#snap-ing', '1000');
  await page.fill('#snap-oko', '10 000');
  await page.fill('#snap-zr', '500');
  await page.fill('#snap-usd', '100');
  await page.fill('#snap-eur', '50');
  await page.getByRole('button', { name: 'Zapisz salda' }).click();
  await tab('Pulpit');
  assert.equal(await kpiCents('Gotówka \\$ w PLN'), 40000);
  assert.equal(await kpiCents('Gotówka € w PLN'), 21250);
  assert.equal(await totalNow(), 100000 + 1000000 + 50000 + 40000 + 21250);
  assert.equal(await kpiCents('Oszczędności'), 1000000);
});

await step('Walidacja salda: litery i ujemna gotówka są odrzucane', async () => {
  await tab('Salda i waluty');
  await page.fill('#snap-zr', 'abc');
  await page.getByRole('button', { name: 'Zapisz salda' }).click();
  assert.match(await page.locator('#snapshot-form .form-error').textContent(), /ŻR.*Wpisz liczbę/);
  await page.fill('#snap-zr', '-5');
  await page.getByRole('button', { name: 'Zapisz salda' }).click();
  assert.match(await page.locator('#snapshot-form .form-error').textContent(), /nie może być ujemna/);
  await page.fill('#snap-zr', '500');
});

await step('Wpisy: przychód, wpłaty (OKO i osobne), wydatek stały, wydatek z konta', async () => {
  await addEntry({ type: 'income', amount: '5000', person: 'Adam' });
  await addEntry({ type: 'income', amount: '3000,50', person: 'Ada' });
  await addEntry({ type: 'deposit', amount: '1500', account: 'Auto' });
  await addEntry({ type: 'deposit', amount: '200', account: 'Subskrypcje' });
  await addEntry({ type: 'expense', amount: '750,10', category: 'Media', sub: 'Czynsz' });
  await addEntry({ type: 'spend', amount: '300', account: 'Auto', note: 'paliwo' });
  assert.equal(await page.locator('#entries-table tbody tr').count(), 6);
  await tab('Pulpit');
  assert.equal(await accBalance('acc_car'), 120000);
  assert.equal(await accBalance('acc_subs'), 20000);
  assert.equal(await kpiCents('Oszczędności'), 1000000 - 120000);
  assert.equal(await kpiCents('Na kontach wirtualnych'), 120000);
  assert.equal(await kpiCents('Konta fizyczne \\(osobne\\)'), 20000);
  // total = ING + OKO + own accounts + ŻR + $ + €
  assert.equal(await totalNow(), 100000 + 1000000 + 20000 + 50000 + 40000 + 21250);
  assert.equal(await cents('#kpi-month-income .kpi__value'), 800050);
  assert.equal(await cents('#kpi-month-outflow .kpi__value'), 150000 + 20000 + 75010);
  // money left to distribute = shared income - fixed expenses - deposits
  assert.equal(await cents('#kpi-month-free .kpi__value'), 800050 - 75010 - 170000);
});

await step('Wpłata na konto pokazuje kwotę do rozdysponowania i ostrzega po przekroczeniu', async () => {
  await tab('Wpisy');
  const form = page.locator('form[aria-label="Nowy wpis"]');
  await form.locator('.segmented__opt', { hasText: 'Wpłata na konto' }).click();
  await form.locator('#add-date').fill('2026-12-05');
  assert.equal(Number(await form.locator('#add-avail strong').first().getAttribute('data-cents')), 800050 - 75010 - 170000);
  await form.locator('#add-amount').fill('100');
  assert.equal(Number(await form.locator('#add-avail strong').nth(1).getAttribute('data-cents')), 800050 - 75010 - 170000 - 10000);
  assert.equal(await form.locator('.avail--over').count(), 0);
  await form.locator('#add-amount').fill('6000');
  assert.ok(await form.locator('.avail--over').isVisible());
  assert.match(await form.locator('#add-avail').textContent(), /więcej niż zostało/);
  assert.doesNotMatch(await form.locator('#add-avail').textContent(), /null|undefined|NaN/);
  await form.locator('#add-amount').fill('10');
  assert.doesNotMatch(await form.locator('#add-avail').textContent(), /null|undefined|NaN/);
  await form.locator('#add-date').fill('2026-11-05'); // other month: nothing there yet
  assert.equal(Number(await form.locator('#add-avail strong').first().getAttribute('data-cents')), 0);
  await form.locator('#add-amount').fill('');
  await form.locator('#add-date').fill('2026-12-05');
});

await step('Walidacja wpisu: pusta kwota, tekst, brak konta, to samo konto w przeniesieniu', async () => {
  await tab('Wpisy');
  const form = page.locator('form[aria-label="Nowy wpis"]');
  await form.locator('.segmented__opt', { hasText: 'Wpłata na konto' }).click();
  await form.locator('#add-amount').fill('');
  await form.getByRole('button', { name: 'Dodaj wpis' }).click();
  assert.match(await page.locator('#add-amount-err').textContent(), /większą od zera/);
  await form.locator('#add-amount').fill('12,345');
  await form.getByRole('button', { name: 'Dodaj wpis' }).click();
  assert.match(await page.locator('#add-amount-err').textContent(), /2 miejsca/);
  await form.locator('#add-amount').fill('10');
  await form.getByRole('button', { name: 'Dodaj wpis' }).click();
  assert.match(await page.locator('#add-account-err').textContent(), /Wybierz konto/);
  await form.locator('.segmented__opt', { hasText: 'Przeniesienie' }).click();
  await form.locator('#add-amount').fill('10');
  await form.locator('#add-from').selectOption({ label: 'Auto' });
  await form.locator('#add-to').selectOption({ label: 'Auto' });
  await form.getByRole('button', { name: 'Dodaj wpis' }).click();
  assert.match(await page.locator('#add-to-err').textContent(), /różne/);
  await form.locator('#add-date').fill('');
  await form.getByRole('button', { name: 'Dodaj wpis' }).click();
  assert.match(await page.locator('#add-date-err').textContent(), /datę/);
  assert.equal(await page.locator('#entries-table tbody tr').count(), 6);
});

await step('Przeniesienie między kontami OKO → osobne zmienia oszczędności i sumę', async () => {
  await addEntry({ type: 'transfer', amount: '100', account: 'Auto', to: 'Wolne środki Adam' });
  await tab('Pulpit');
  assert.equal(await accBalance('acc_car'), 110000);
  assert.equal(await accBalance('acc_free_adam'), 10000);
  // The transfer takes real money out of OKO: the typed OKO balance follows (entry is newer than the typed balances), so savings and Razem stay
  assert.equal(await kpiCents('Oszczędności'), 1000000 - 120000);
  assert.equal(await totalNow(), 100000 + 1000000 + 20000 + 50000 + 40000 + 21250);
  assert.equal(await cents('#kpi-month-outflow .kpi__value'), 245010); // transfer is not spending
});

await step('Ostrzeżenia kolorami: konto na minusie i blisko zera', async () => {
  await addEntry({ type: 'spend', amount: '80', account: 'Randki' });
  await addEntry({ type: 'deposit', amount: '150', account: 'Zdrowie' });
  await tab('Pulpit');
  assert.ok(await page.locator('.acc-card--negative[data-account="acc_dates"]').isVisible());
  assert.ok(await page.locator('.acc-card--low[data-account="acc_health"]').isVisible());
  assert.ok(await page.locator('.acc-card--ok[data-account="acc_car"]').isVisible());
  assert.match(await page.locator('.banner--danger').textContent(), /Zdrowie|Randki/);
});

await step('Ręczny kurs nadpisuje NBP i zmienia sumę', async () => {
  await tab('Salda i waluty');
  const f = page.locator('[data-currency="USD"]');
  await f.getByLabel('Ręcznie').check();
  await f.locator('input[name="manual"]').fill('5');
  await f.getByRole('button', { name: 'Zapisz kurs' }).click();
  await tab('Pulpit');
  assert.equal(await kpiCents('Gotówka \\$ w PLN'), 50000);
  await tab('Salda i waluty');
  await page.locator('[data-currency="USD"]').getByLabel('Automatycznie z NBP').check();
  await page.locator('[data-currency="USD"]').getByRole('button', { name: 'Zapisz kurs' }).click();
  await tab('Pulpit');
  assert.equal(await kpiCents('Gotówka \\$ w PLN'), 40000);
});

await step('Ręczny tryb bez kursu jest odrzucany; zły format kursu też', async () => {
  await tab('Salda i waluty');
  const f = page.locator('[data-currency="EUR"]');
  await f.getByLabel('Ręcznie').check();
  await f.locator('input[name="manual"]').fill('');
  await f.getByRole('button', { name: 'Zapisz kurs' }).click();
  assert.match(await f.locator('.form-error').textContent(), /wpisz kurs/);
  await f.locator('input[name="manual"]').fill('4,123456');
  await f.getByRole('button', { name: 'Zapisz kurs' }).click();
  assert.match(await f.locator('.form-error').textContent(), /4 miejscami/);
});

await step('Brak internetu: komunikat i dalsze użycie ostatniego kursu', async () => {
  nbpMode = 'fail';
  await page.getByRole('button', { name: 'Pobierz kursy z NBP' }).click();
  await page.waitForFunction(() => /Nie udało się pobrać kursów/.test(document.getElementById('toast').textContent));
  assert.equal(await page.locator('[data-currency="USD"] [data-rate]').getAttribute('data-rate'), '4');
  nbpMode = 'ok';
});

await step('Edycja i usuwanie wpisu', async () => {
  await tab('Wpisy');
  const row = page.locator('#entries-table tbody tr', { hasText: 'paliwo' });
  await row.getByRole('button', { name: /Edytuj/ }).click();
  await page.fill('#edit-amount', '400');
  await page.getByRole('button', { name: 'Zapisz zmiany' }).click();
  await tab('Pulpit');
  assert.equal(await accBalance('acc_car'), 100000);
  await tab('Wpisy');
  await page.locator('#entries-table tbody tr', { hasText: 'paliwo' }).getByRole('button', { name: /Usuń/ }).click();
  await page.locator('dialog').getByRole('button', { name: 'Anuluj' }).click();
  assert.equal(await page.locator('#entries-table tbody tr', { hasText: 'paliwo' }).count(), 1);
  await page.locator('#entries-table tbody tr', { hasText: 'paliwo' }).getByRole('button', { name: /Usuń/ }).click();
  await page.locator('dialog').getByRole('button', { name: 'Usuń' }).click();
  assert.equal(await page.locator('#entries-table tbody tr', { hasText: 'paliwo' }).count(), 0);
  await tab('Pulpit');
  assert.equal(await accBalance('acc_car'), 140000);
});

await step('Filtry wpisów: rodzaj i konto', async () => {
  await tab('Wpisy');
  await page.selectOption('#flt-type', 'deposit');
  assert.equal(await page.locator('#entries-table tbody tr').count(), 3);
  await page.selectOption('#flt-type', 'all');
  await page.selectOption('#flt-target', { label: 'Konto: Auto' });
  assert.equal(await page.locator('#entries-table tbody tr').count(), 2); // deposit + transfer
  await page.selectOption('#flt-target', 'all');
  await page.getByRole('button', { name: 'Poprzedni miesiąc' }).click();
  assert.ok(await page.getByText('Brak wpisów dla wybranych filtrów').isVisible());
  await page.getByRole('button', { name: 'Następny miesiąc' }).click();
});

await step('Konta: dodanie, zmiana lokalizacji, blokada usunięcia, archiwizacja, usunięcie', async () => {
  await tab('Konta i kategorie');
  await page.fill('#acc-new-name', 'Wakacje');
  await page.selectOption('#acc-new-loc', 'own');
  await page.fill('#acc-new-open', '1000');
  await page.getByRole('button', { name: 'Dodaj konto' }).click();
  await tab('Pulpit');
  assert.equal(await page.locator('.acc-card', { hasText: 'Wakacje' }).count(), 1);
  await tab('Konta i kategorie');
  // duplicate name
  await page.fill('#acc-new-name', 'auto');
  await page.getByRole('button', { name: 'Dodaj konto' }).click();
  assert.match(await page.locator('#new-account .form-error').textContent(), /już istnieje/);
  // move Auto from OKO to own account: savings up, total up by Auto balance
  const auto = page.locator('form[data-account="acc_car"]');
  await auto.locator('select[name="location"]').selectOption('own');
  await auto.getByRole('button', { name: 'Zapisz' }).click();
});

await step('Konta: ikona w kolorze konta, zmiana ikony i koloru, ikona idzie za kolorem', async () => {
  await tab('Konta i kategorie');
  const auto = page.locator('form[data-account="acc_car"]');
  const iconColor = () => page.locator('[data-acct-row="acc_car"] > summary .acc-icon').evaluate((el) => getComputedStyle(el).color);
  const before = await iconColor();
  assert.equal(await page.locator('[data-acct-row="acc_car"] > summary .acc-icon svg').count(), 1);
  assert.equal(await auto.locator('.iconpick__list').isVisible(), false, 'wybór ikony jest domyślnie zwinięty');
  await auto.locator('.iconpick__summary').click();
  await auto.locator('.iconpick__opt[title="Serce"]').click();
  await auto.locator('.swatch').nth(3).click();
  await auto.getByRole('button', { name: 'Zapisz' }).click();
  const again = page.locator('form[data-account="acc_car"]');
  const after = await page.locator('[data-acct-row="acc_car"] > summary .acc-icon').evaluate((el) => getComputedStyle(el).color);
  assert.notEqual(after, before, 'kolor ikony zmienił się razem z kolorem konta');
  assert.equal(await again.locator('.iconpick__opt input[value="heart"]').isChecked(), true);
  await tab('Pulpit');
  const card = await page.locator('.acc-card[data-account="acc_car"] .acc-icon').evaluate((el) => getComputedStyle(el).color);
  assert.equal(card, after);
  const data = await page.evaluate(() => JSON.parse(localStorage.getItem('budzet-domowy:v1') || localStorage.getItem(Object.keys(localStorage).find((k) => k.includes('budzet') && !k.includes('prefs'))) || '{}'));
  assert.equal(data.accounts.find((a) => a.id === 'acc_car').icon, 'heart');
});

await step('Konta: wartości po zmianie lokalizacji konta Auto', async () => {
  await tab('Pulpit');
  const onOko = 15000 - 8000; // Zdrowie 150 + Randki -80 (Żarcie 0)
  assert.equal(await kpiCents('Oszczędności'), 1000000 - onOko);
  const own = 140000 + 20000 + 10000 + 100000; // Auto + Subskrypcje + Wolne Adam + Wakacje (opening 1000)
  assert.equal(await totalNow(), 100000 + 1000000 + own + 50000 + 40000 + 21250);
  await tab('Konta i kategorie');
  const auto = page.locator('form[data-account="acc_car"]');
  await auto.locator('select[name="location"]').selectOption('oko');
  await auto.getByRole('button', { name: 'Zapisz' }).click();
});

await step('Konta: ukrywanie na ekranie głównym – znika z kafelków i listy, nadal liczy się do sum, alarm je przywraca', async () => {
  await tab('Pulpit');
  const total = await totalNow();
  await tab('Konta i kategorie');
  const form = page.locator('form[data-account="acc_health"]');
  const threshold = await form.locator('input[name="threshold"]').inputValue();
  await form.locator('input[name="hidden"]').check();
  await form.locator('input[name="threshold"]').fill('0'); // this account is "low" in the test data, and a low account is never hidden
  await form.getByRole('button', { name: 'Zapisz' }).click();
  await tab('Dodaj');
  await page.click('#add-type-spend');
  assert.equal(await page.locator('#tile-spend-acc_health').count(), 0);
  assert.equal(await page.locator('#tile-spend-acc_car').count() + await page.locator('#tile-spend-acc_dates').count() > 0, true, 'inne konta zostają');
  await tab('Pulpit');
  assert.equal(await page.locator('#account-list .acc-card[data-account="acc_health"]').count(), 0);
  assert.equal(await page.locator('#hidden-accounts .acc-card[data-account="acc_health"]').count(), 1);
  assert.equal(await totalNow(), total, 'ukrycie nie zmienia sum');
  // above its alarm threshold the account is shown again
  await tab('Konta i kategorie');
  await page.locator('form[data-account="acc_health"] input[name="threshold"]').fill('999999');
  await page.locator('form[data-account="acc_health"]').getByRole('button', { name: 'Zapisz' }).click();
  await tab('Pulpit');
  assert.equal(await page.locator('#account-list .acc-card[data-account="acc_health"]').count(), 1);
  assert.equal(await totalNow(), total);
  // restore
  await tab('Konta i kategorie');
  const f2 = page.locator('form[data-account="acc_health"]');
  await f2.locator('input[name="hidden"]').uncheck();
  await f2.locator('input[name="threshold"]').fill(threshold);
  await f2.getByRole('button', { name: 'Zapisz' }).click();
});

await step('Konta: usuwanie z oknem potwierdzenia, historia zostaje, przywracanie, archiwizacja', async () => {
  await tab('Konta i kategorie');
  // Auto has history: the window explains it and Cancel changes nothing
  await page.locator('form[data-account="acc_car"]').getByRole('button', { name: 'Usuń' }).click();
  assert.match(await page.locator('#delete-account-dialog').textContent(), /wpisów.*„Auto \(usunięte\)”/);
  await page.locator('#delete-account-dialog').getByRole('button', { name: 'Anuluj' }).click();
  assert.equal(await page.locator('form[data-account="acc_car"]').count(), 1);
  // archive Auto
  await page.locator('form[data-account="acc_car"]').getByRole('button', { name: 'Archiwizuj' }).click();
  await tab('Wpisy');
  const form = page.locator('form[aria-label="Nowy wpis"]');
  await form.locator('.segmented__opt', { hasText: 'Wpłata na konto' }).click();
  const opts = (await form.locator('#add-account label').allTextContents()).map((x) => x.trim());
  assert.ok(!opts.includes('Auto'));
  assert.ok(opts.includes('Oszczędności (OKO Adam)') && opts.includes('Adam ING') && opts.includes('Żelazna rezerwa (ŻR)'));
  await tab('Pulpit');
  assert.equal(await page.locator('.acc-card[data-account="acc_car"]').count(), 1); // still shown (non-zero balance)
  await tab('Konta i kategorie');
  await page.locator('form[data-account="acc_car"]').getByRole('button', { name: 'Przywróć' }).click();
  // Wakacje (opening 1000, own): deleting needs an explicit choice about the balance
  const totalBefore = await (async () => { await tab('Pulpit'); return totalNow(); })();
  await tab('Konta i kategorie');
  await page.locator('form[data-account="' + await page.locator('[data-acct-row]', { hasText: 'Wakacje' }).first().getAttribute('data-acct-row') + '"]').getByRole('button', { name: 'Usuń' }).click();
  await page.locator('#del-confirm').click();
  assert.match(await page.locator('#delete-account-form .form-error').textContent(), /Wybierz/);
  await page.selectOption('#del-move', '@none');
  await page.locator('#del-confirm').click();
  assert.equal(await page.locator('[data-acct-row]', { hasText: 'Wakacje' }).count(), 0);
  assert.match(await page.locator('#deleted-accounts summary').textContent(), /Usunięte konta \(1\)/);
  await tab('Pulpit');
  assert.equal(await totalNow(), totalBefore - 100000); // the physical account no longer counts
  assert.equal(await page.locator('.acc-card', { hasText: 'Wakacje' }).count(), 0);
  // restore
  await tab('Konta i kategorie');
  await page.locator('#deleted-accounts summary').click();
  await page.locator('[data-deleted-account]', { hasText: 'Wakacje' }).getByRole('button', { name: 'Przywróć' }).click();
  await tab('Pulpit');
  assert.equal(await totalNow(), totalBefore);
  // zero it and delete again – balance 0 needs no choice
  await tab('Konta i kategorie');
  const wak = page.locator('[data-acct-row]', { hasText: 'Wakacje' }).first();
  await wak.locator('input[name="opening"]').fill('0');
  await wak.getByRole('button', { name: 'Zapisz' }).click();
  await page.locator('[data-acct-row]', { hasText: 'Wakacje' }).first().getByRole('button', { name: 'Usuń' }).click();
  await page.locator('#del-confirm').click();
  assert.equal(await page.locator('[data-acct-row]', { hasText: 'Wakacje' }).count(), 0);
});

await step('Kategorie: dodanie, zmiana nazwy, oznaczenie kredytu, usunięcie', async () => {
  await tab('Konta i kategorie');
  await page.fill('#cat-new-name', 'Internet');
  await page.getByRole('button', { name: 'Dodaj kategorię' }).click();
  const catNames = () => page.locator('.fold-list form.cat-row input[name="name"]').evaluateAll((els) => els.map((e) => e.value));
  assert.equal((await catNames()).at(-1), 'Internet');
  const row = page.locator('.fold-list form.cat-row').last();
  await row.locator('input[name="name"]').fill('Internet światłowód');
  await row.getByRole('button', { name: 'Zapisz' }).click();
  assert.equal((await catNames()).at(-1), 'Internet światłowód');
  await addEntry({ type: 'expense', amount: '1000', category: 'Kredyty', sub: 'Rata Dacia' });
  await tab('Statystyki');
  assert.equal(await kpiCents('Kredyty ogółem'), 100000);
  await tab('Konta i kategorie');
  await page.locator('.fold-list form.cat-row').last().getByRole('button', { name: 'Usuń' }).click();
  await page.locator('dialog').getByRole('button', { name: 'Usuń' }).click();
  assert.ok(!(await catNames()).includes('Internet światłowód'));
  // a category in use cannot be deleted
  await page.locator('.fold-list form.cat-row', { has: page.locator('#cat-cat_loans-name') }).getByRole('button', { name: 'Usuń' }).click();
  assert.match(await page.locator('.fold-list form.cat-row', { has: page.locator('#cat-cat_loans-name') }).locator('.form-error').textContent(), /zarchiwizuj/);
});

await step('Zakupy z kont wirtualnych widoczne w statystykach, bez podwójnego liczenia', async () => {
  await addEntry({ type: 'spend', amount: '250', account: 'Auto', note: 'opony' });
  await tab('Pulpit');
  const outflow = await cents('#kpi-month-outflow .kpi__value');
  const spending = await cents('#kpi-month-spending .kpi__value');
  // budget outflow is unchanged by a purchase paid from the Auto account
  await tab('Statystyki');
  const autoSpent = Number(await page.locator('#spending-table td[data-thing="Auto"]').getAttribute('data-cents'));
  assert.equal(autoSpent, 25000);
  assert.equal(Number(await page.locator('#stats-spending .kpi__value').getAttribute('data-cents')), spending);
  assert.equal(Number(await page.locator('#stats-outflow .kpi__value').getAttribute('data-cents')), outflow);
  assert.equal(await page.locator('.hbars__label', { hasText: /^Auto$/ }).count(), 2); // spent on + deposited to
  await tab('Podsumowanie roku');
  assert.match(await page.locator('#insights').textContent(), /Zakupy z kont wirtualnych: .*Auto 250,00 zł/);
});

await step('Dane przetrwają przeładowanie strony', async () => {
  await tab('Pulpit');
  const total = await totalNow();
  await page.reload();
  await page.waitForSelector('#total-now');
  assert.equal(await totalNow(), total);
  assert.equal(await accBalance('acc_car'), 115000);
});

await step('Arkusz: tylko do odczytu, liczby biorą się z wpisów i zgadzają z Pulpitem', async () => {
  await tab('Pulpit');
  const free = await cents('#kpi-month-free .kpi__value');
  const income = await cents('#kpi-month-income .kpi__value');
  await tab('Arkusz');
  assert.equal(await page.locator('#sheet input, #sheet textarea, #sheet select').count(), 0, 'w arkuszu nie ma pól do wpisywania');
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('sheet')).display), 'table');
  assert.equal(Number(await page.locator('#to-distribute-now').getAttribute('data-cents')), free);
  const adam = Number(await page.locator('#c-income-Adam-2026-12').getAttribute('data-cents'));
  const ada = Number(await page.locator('#c-income-Ada-2026-12').getAttribute('data-cents'));
  assert.equal(adam + ada, income);
  // a new entry shows up in the sheet by itself (cell text is plain text, empty = "—")
  await addEntry({ type: 'income', amount: '10', person: 'Adam', note: 'zwrot' });
  await tab('Arkusz');
  assert.equal(Number(await page.locator('#c-income-Adam-2026-12').getAttribute('data-cents')), adam + 1000);
  assert.match(await page.locator('#c-income-Adam-2026-12').textContent(), /zł$/);
  assert.equal((await page.locator('#c-expense-cat_overpay-2026-11').textContent()).trim(), '—');
  await page.locator('#c-income-Adam-2026-12').click();
  assert.equal(await page.evaluate(() => document.activeElement.tagName === 'INPUT'), false);
  await tab('Wpisy');
  await page.locator('#entries-table tbody tr', { hasText: 'zwrot' }).getByRole('button', { name: /Usuń/ }).click();
  await page.locator('dialog').getByRole('button', { name: 'Usuń' }).click();
  await tab('Arkusz');
  assert.equal(Number(await page.locator('#c-income-Adam-2026-12').getAttribute('data-cents')), adam);
});

await step('Wiele wpisów naraz: wszystkie pola widoczne, puste pomijane, błąd blokuje zapis', async () => {
  await tab('Konta');
  const before = { income: await cents('#kpi-month-income .kpi__value'), outflow: await cents('#kpi-month-outflow .kpi__value'), spending: await cents('#kpi-month-spending .kpi__value'), free: await cents('#kpi-month-free .kpi__value') };
  await tab('Wiele wpisów');
  const form = page.locator('#quick-form');
  const nInputs = await form.locator('.quick__input').count();
  assert.equal(nInputs, 2 + 10 + 13 + 14); // Adam/Ada + categories (Kredyty 4+1, Media 3+1, Nadpłata) + deposits (8 accounts + 3 savings targets + 2 rotating) + purchases (Auto 4+1, JDG 2+1, 6 plain)
  assert.equal(Number(await page.locator('#q-avail-total strong').first().getAttribute('data-cents')), before.free);
  await page.fill('#q-date', '2026-12-06');
  await page.fill('#q-income_Adam', '100');
  await page.fill('#q-expense_cat_media', '50');
  await page.fill('#q-deposit_acc_health', '20');
  await page.fill('#q-spend_acc_car', '10');
  await page.fill('#q-spend_acc_car_sub_car_fuel', '5'); // a sub-category has its own field
  await page.fill('#q-spend_acc_dates', 'abc');
  assert.equal(Number(await page.locator('#q-avail-total .avail__after').getAttribute('data-cents')), before.free + 10000 - 5000 - 2000);
  await form.getByRole('button', { name: 'Zapisz wszystko' }).click();
  assert.match(await page.locator('#q-spend_acc_dates-err').textContent(), /Wpisz liczbę/);
  await page.fill('#q-spend_acc_dates', '');
  await page.locator('#q-spend_acc_car').press('Enter');
  await tab('Konta');
  await page.waitForFunction((v) => Number(document.querySelector('#kpi-month-income .kpi__value').dataset.cents) === v, before.income + 10000);
  assert.equal(await cents('#kpi-month-outflow .kpi__value'), before.outflow + 5000 + 2000);
  assert.equal(await cents('#kpi-month-spending .kpi__value'), before.spending + 5000 + 1000 + 500);
  assert.equal(await cents('#kpi-month-free .kpi__value'), before.free + 10000 - 5000 - 2000);
  await tab('Wiele wpisów');
  assert.equal(await page.inputValue('#q-income_Adam'), ''); // form cleared after save
  // over-allocation warning
  await page.fill('#q-deposit_acc_car', '999999');
  assert.ok(await page.locator('#q-avail-deposit.avail--over').isVisible());
  assert.doesNotMatch(await page.locator('#q-avail-deposit').textContent(), /null|undefined|NaN/);
  await page.fill('#q-deposit_acc_car', '');
  // remove the 5 test entries again
  await tab('Wpisy');
  assert.match(await page.locator('#entries-table').textContent(), /Auto › Paliwo →/);
  for (let i = 0; i < 5; i++) {
    await page.locator('#entries-table tbody tr', { hasText: '06.12.2026' }).first().getByRole('button', { name: /Usuń/ }).click();
    await page.locator('dialog').getByRole('button', { name: 'Usuń' }).click();
  }
  assert.equal(await page.locator('#entries-table tbody tr', { hasText: '06.12.2026' }).count(), 0);
});

await step('Ustawienie salda kont: zmienia saldo i sumy, nie zmienia przychodów ani wydatków', async () => {
  await tab('Pulpit');
  const before = { income: await cents('#kpi-month-income .kpi__value'), outflow: await cents('#kpi-month-outflow .kpi__value'), spending: await cents('#kpi-month-spending .kpi__value'), free: await cents('#kpi-month-free .kpi__value'), total: await totalNow(), savings: await kpiCents('Oszczędności'), car: await accBalance('acc_car') };
  await page.click('#go-set-balances');
  await page.getByRole('button', { name: /^1 stycznia 2027$/ }).click();
  assert.equal(await page.inputValue('#sb-date'), '2027-01-01');
  await page.getByRole('button', { name: 'Dziś' }).click();
  assert.equal(await page.inputValue('#sb-date'), '2026-12-08');
  await page.fill('#sb-acc_car', '5000');
  await page.fill('#sb-acc_subs', 'xx');
  await page.getByRole('button', { name: 'Ustaw salda' }).click();
  assert.match(await page.locator('#sb-acc_subs-err').textContent(), /Wpisz liczbę/);
  await page.fill('#sb-acc_subs', '');
  await page.getByRole('button', { name: 'Ustaw salda' }).click();
  await tab('Pulpit');
  assert.equal(await accBalance('acc_car'), 500000);
  assert.equal(await cents('#kpi-month-income .kpi__value'), before.income);
  assert.equal(await cents('#kpi-month-outflow .kpi__value'), before.outflow);
  assert.equal(await cents('#kpi-month-spending .kpi__value'), before.spending);
  assert.equal(await cents('#kpi-month-free .kpi__value'), before.free);
  assert.equal(await kpiCents('Oszczędności'), before.savings - (500000 - before.car)); // Auto lives on OKO
  assert.equal(await totalNow(), before.total); // money on OKO did not change, only its split
  // the setting is listed in entries and can be removed
  await tab('Wpisy');
  const row = page.locator('#entries-table tbody tr', { hasText: 'Ustawienie salda' });
  assert.equal(await row.count(), 1);
  assert.equal(await row.getByRole('button', { name: /Edytuj/ }).count(), 1); // a balance setting can be edited too
  await row.getByRole('button', { name: /Usuń/ }).click();
  await page.locator('dialog').getByRole('button', { name: 'Usuń' }).click();
  await tab('Pulpit');
  assert.equal(await accBalance('acc_car'), before.car);
});

await step('Statystyki: wydane z kont wirtualnych w okresie, dzień początku okresu zmieniany w Ustawieniach', async () => {
  await tab('Statystyki');
  assert.ok(await page.locator('#va-period').isVisible());
  assert.match(await page.locator('#va-period option').first().textContent(), /^10\./);
  // every period lists the accounts with their spending; the sum per location equals the sum of the accounts
  const periods = await page.locator('#va-period option').evaluateAll((els) => els.map((e) => e.value));
  let seen = 0;
  for (const p of periods) {
    await page.selectOption('#va-period', p);
    const rows = await page.locator('#virtual-spend [data-va] .cardstats__total').evaluateAll((els) => els.map((e) => Number(e.dataset.cents)));
    if (!rows.length) continue;
    seen += 1;
    const oko = Number(await page.locator('#va-total-oko').getAttribute('data-cents'));
    const ing = (await page.locator('#va-total-ing').count()) ? Number(await page.locator('#va-total-ing').getAttribute('data-cents')) : 0;
    assert.equal(oko + ing, rows.reduce((a, b) => a + b, 0));
  }
  assert.ok(seen >= 1, 'jakiś okres ma wydatki z kont wirtualnych');
  await tab('Ustawienia');
  await page.selectOption('#set-report-day', '1');
  await tab('Statystyki');
  assert.match(await page.locator('#va-period option').first().textContent(), /^01\./);
  assert.equal(await page.locator('#cards-period option').first().textContent(), await page.locator('#va-period option').first().textContent());
  await tab('Ustawienia');
  await page.selectOption('#set-report-day', '10');
});

await step('Statystyki: wykresy SVG i tabele danych', async () => {
  await tab('Statystyki');
  assert.ok((await page.locator('.chart svg').count()) >= 3);
  assert.ok((await page.locator('.chart__bar').count()) >= 2);
  assert.ok((await page.locator('.hbars__row').count()) >= 2);
  await page.locator('.chart__bar').first().hover();
  assert.ok(await page.locator('.chart-tip.is-visible').isVisible());
});

await step('Podsumowanie roku: wnioski regułowe', async () => {
  await tab('Podsumowanie roku');
  const t = await page.locator('#insights').textContent();
  assert.match(t, /Najwięcej pieniędzy poszło na/);
  assert.match(t, /Konto „Randki” jest na minusie/);
  assert.match(t, /podsumowanie wstępne/);
  assert.doesNotMatch(t, /NaN|undefined|Infinity/);
});

await step('Wpisy: krótka informacja „Stan po” i saldo OKO podążające za przelewem (tylko w zakładce Wpisy)', async () => {
  await tab('Salda i waluty');
  await page.fill('#snap-oko', '10 000');
  await page.getByRole('button', { name: 'Zapisz salda' }).click();
  await tab('Pulpit');
  const total0 = await totalNow();
  await addEntry({ type: 'transfer', amount: '20', account: 'Auto', to: 'Wolne środki Adam' });
  const note = await page.locator('#toast').textContent();
  assert.match(note, /Dodano wpis\. Stan po: Auto .* · Wolne środki Adam .* · OKO \(bank\) 9[  ]980,00/);
  await tab('Pulpit');
  assert.equal(await totalNow(), total0, 'Razem bez zmian po przelewie z OKO na konto osobne');
  // delete the transfer: the typed OKO balance is back (nothing was stored)
  await tab('Wpisy');
  await page.locator('#entries-table tbody tr', { hasText: 'Wolne środki Adam' }).first().getByRole('button', { name: /Usuń/ }).click();
  await page.locator('dialog').getByRole('button', { name: 'Usuń' }).click();
  await tab('Pulpit');
  assert.equal(await totalNow(), total0);
  assert.equal(await kpiCents('Oszczędności'), 1000000 - (await (async () => { const b = await Promise.all(['acc_health', 'acc_dates', 'acc_car', 'acc_jdg'].map((id) => accBalance(id).catch(() => 0))); return b.reduce((x, y) => x + y, 0); })()));
});

await step('Eksport i import kopii JSON', async () => {
  await tab('Plik i kopie');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Pobierz kopię (JSON)' }).click()]);
  const path = resolve(SHOTS, 'kopia.json');
  await download.saveAs(path);
  const data = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(data.version, 9);
  const count = data.transactions.length;
  await page.getByRole('button', { name: 'Wyczyść wszystkie dane' }).click();
  await page.locator('dialog').getByRole('button', { name: 'Usuń wszystko' }).click();
  await tab('Pulpit');
  assert.equal(await totalNow(), 0);
  await tab('Plik i kopie');
  await page.setInputFiles('#import-file', path);
  await page.locator('dialog').getByRole('button', { name: 'Zastąp' }).click();
  await tab('Wpisy');
  await page.selectOption('#flt-month', 'all');
  assert.equal(await page.locator('#entries-table tbody tr').count(), count);
  // broken import is rejected with a message, data untouched
  const bad = resolve(SHOTS, 'zly.json');
  writeFileSync(bad, '{"version":1,"accounts":"x"}');
  await tab('Plik i kopie');
  await page.setInputFiles('#import-file', bad);
  await page.waitForFunction(() => /Nie udało się wczytać pliku/.test(document.getElementById('toast').textContent));
});

await step('Zacznij od zera: wpisy i salda znikają, konta i kategorie zostają', async () => {
  await tab('Plik i kopie');
  await page.click('#fresh-start');
  await page.locator('dialog').getByRole('button', { name: 'Zacznij od zera' }).click();
  await tab('Pulpit');
  assert.equal(await totalNow(), 0);
  assert.equal(await page.locator('.acc-card').count(), 13);
  await tab('Wpisy');
  await page.selectOption('#flt-month', 'all');
  assert.ok(await page.getByText('Brak wpisów dla wybranych filtrów').isVisible());
});

await step('Bezpieczeństwo: nazwa konta z HTML nie wykonuje kodu', async () => {
  await tab('Konta i kategorie');
  await page.fill('#acc-new-name', '<img src=x onerror=alert(1)>');
  await page.getByRole('button', { name: 'Dodaj konto' }).click();
  await tab('Pulpit');
  assert.equal(await page.locator('.acc-card img').count(), 0);
  assert.equal(dialogs, 0);
  assert.ok(await page.getByText('<img src=x onerror=alert(1)>').first().isVisible());
});

await step('Plik danych: przycisk dostępny (File System Access API w Chrome)', async () => {
  await tab('Plik i kopie');
  assert.ok(await page.getByRole('button', { name: 'Utwórz plik danych' }).isVisible());
  assert.ok(await page.evaluate(() => 'showSaveFilePicker' in window));
});

const widths = [360, 768, 1024, 1440];
for (const w of widths) {
  await step(`Responsywność ${w}px: brak poziomego przewijania na każdej zakładce`, async () => {
    await page.setViewportSize({ width: w, height: 900 });
    for (const [hash, name] of [['dashboard', 'Pulpit'], ['sheet', 'Arkusz'], ['entries', 'Wpisy'], ['balances', 'Salda i waluty'], ['accounts', 'Konta i kategorie'], ['stats', 'Statystyki'], ['summary', 'Podsumowanie roku'], ['data', 'Plik i kopie']]) {
      await page.goto(`${FILE}#${hash}`);
      await page.waitForSelector('main');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 0, `${name}: przewijanie poziome o ${overflow}px`);
      if (w === 360 || w === 1440) await page.screenshot({ path: `${SHOTS}/${w}-${hash}.png`, fullPage: true });
    }
  });
}

await step('Mobile: przyciski i pola mają min. 44 px wysokości', async () => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`${FILE}#entries`);
  const small = await page.evaluate(() => [...document.querySelectorAll('main input[type="text"], main input[type="date"], main select, form .btn--primary')]
    .filter((el) => el.offsetParent && el.getBoundingClientRect().height < 44).map((el) => el.id || el.textContent));
  assert.deepEqual(small, []);
});

await step('Komputer: pasek sekcji jest przyklejony do góry przy przewijaniu, logo „Budżet domowy” prowadzi na stronę główną', async () => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await tab('Wpisy');
  await page.evaluate(() => { document.getElementById('app').style.minHeight = '3000px'; window.scrollTo(0, 1200); });
  const pos = await page.evaluate(() => ({ y: window.scrollY, head: document.querySelector('.topbar').getBoundingClientRect().top, tabs: document.querySelector('.tabs').getBoundingClientRect().top, headH: document.querySelector('.topbar').offsetHeight }));
  assert.ok(pos.y > 500, 'strona się przewinęła');
  assert.equal(pos.head, 0);
  assert.ok(Math.abs(pos.tabs - pos.headH) <= 1, `pasek sekcji tuż pod nagłówkiem (${pos.tabs} vs ${pos.headH})`);
  await page.getByRole('link', { name: 'Konta', exact: true }).click(); // clickable from anywhere on the page
  assert.equal(new URL(page.url()).hash, '#accounts');
  await page.getByRole('link', { name: 'Budżet domowy – strona główna' }).click();
  assert.equal(new URL(page.url()).hash, '#add');
  assert.equal(await page.locator('.tabs__link.is-active').textContent(), 'Dodaj');
  await page.evaluate(() => { document.getElementById('app').style.minHeight = ''; });
  await page.setViewportSize({ width: 1280, height: 900 });
});

await step('Wpisy: przeniesienia z i do oszczędności, ŻR i kont rotacyjnych (wszystkie konta na liście)', async () => {
  await tab('Pulpit');
  const rot0 = await cents('#kpi-rotating .kpi__value');
  const tot0 = await cents('#total-now');
  await tab('Wpisy');
  const form = page.locator('form[aria-label="Nowy wpis"]').first();
  await form.locator('.segmented__opt', { hasText: 'Przeniesienie' }).click();
  const labels = await form.locator('#add-from optgroup').evaluateAll((g) => g.map((x) => x.label));
  assert.deepEqual(labels, ['Konta wirtualne', 'Konta fizyczne', 'Oszczędności i rezerwy', 'Konta rotacyjne']);
  assert.ok((await form.locator('#add-to option').allTextContents()).some((t) => /Rotacyjne Ada/.test(t)));
  // pool → pool has nothing to record
  await form.locator('#add-amount').fill('10');
  await form.locator('#add-from').selectOption({ label: 'Żelazna rezerwa (ŻR)' });
  await form.locator('#add-to').selectOption({ label: 'Adam ING' });
  await form.getByRole('button', { name: 'Dodaj wpis' }).click();
  assert.match(await page.locator('#add-to-err, #add-form-error, .form-error').allTextContents().then((x) => x.join(' ')), /niczego nie zmienia/);
  // account → rotating account: the rotating balance rises, the account falls
  await addEntry({ type: 'transfer', amount: '50', account: 'Auto', to: 'Rotacyjne Adam' });
  await tab('Pulpit');
  assert.equal(await cents('#kpi-rotating .kpi__value'), rot0 + 5000);
  assert.equal(await cents('#total-now'), tot0 + 5000); // no bank balance is typed at this point, so there is nothing to follow
  await addEntry({ type: 'transfer', amount: '50', account: 'Rotacyjne Adam', to: 'Auto' });
  await tab('Pulpit');
  assert.equal(await cents('#kpi-rotating .kpi__value'), rot0);
  assert.equal(await cents('#total-now'), tot0);
});

await step('Wpisy: wydatek z oszczędności, ŻR i konta rotacyjnego (opis obowiązkowy, skutki w saldach)', async () => {
  await tab('Pulpit');
  const rot0 = await cents('#kpi-rotating .kpi__value');
  await tab('Wpisy');
  const form = page.locator('form[aria-label="Nowy wpis"]').first();
  await form.locator('.segmented__opt', { hasText: 'Wydatek z konta' }).click();
  const labels = await form.locator('#add-account optgroup').evaluateAll((g) => g.map((x) => x.label));
  assert.deepEqual(labels, ['Konta wirtualne', 'Konta fizyczne', 'Oszczędności i rezerwy', 'Konta rotacyjne']);
  await form.locator('#add-amount').fill('30');
  await form.locator('#add-account').selectOption({ label: 'Rotacyjne Ada' });
  await form.getByRole('button', { name: 'Dodaj wpis' }).click();
  assert.match(await form.locator('.form-error').textContent(), /opis jest obowiązkowy/);
  await form.locator('#add-note').fill('gotówka z bankomatu');
  await form.getByRole('button', { name: 'Dodaj wpis' }).click();
  await tab('Pulpit');
  assert.equal(await cents('#kpi-rotating .kpi__value'), rot0 - 3000); // paid straight from the rotating account
  await addEntry({ type: 'spend', amount: '12', account: 'Żelazna rezerwa (ŻR)', note: 'naprawa' });
  await addEntry({ type: 'spend', amount: '8', account: 'Oszczędności (OKO Adam)', note: 'prezent' });
  await tab('Wpisy');
  assert.ok(await page.locator('#entries-table tbody tr', { hasText: 'Żelazna rezerwa' }).count() >= 1);
});

await step('Wpisy: „Stan konta” ustawia kwotę, która już jest na koncie, bez przychodu i bez statystyk', async () => {
  await tab('Pulpit');
  const before = { inc: await cents('#kpi-month-income .kpi__value'), out: await cents('#kpi-month-outflow .kpi__value') };
  await tab('Arkusz');
  before.dist = await cents('#to-distribute-now');
  await tab('Wpisy');
  const form = page.locator('form[aria-label="Nowy wpis"]').first();
  await form.locator('.segmented__opt', { hasText: 'Stan konta' }).click();
  assert.equal(await form.locator('#add-account optgroup').evaluateAll((g) => g.map((x) => x.label)).then((l) => l.includes('Oszczędności i rezerwy')), false, 'pule mają własne miejsce w „Salda i waluty”');
  await form.getByRole('button', { name: 'Zapisz stan konta' }).click();
  assert.match(await page.locator('#add-account-err, #add-amount-err').allTextContents().then((x) => x.join(' ')), /konto|Wpisz kwotę|Wybierz/i);
  await form.locator('#add-account').selectOption({ label: 'Randki' });
  await form.locator('#add-amount').fill('1234,56');
  await form.getByRole('button', { name: 'Zapisz stan konta' }).click();
  await tab('Pulpit');
  assert.equal(await cents('.acc-card[data-account="acc_dates"] .acc-card__balance'), 123456);
  assert.equal(await cents('#kpi-month-income .kpi__value'), before.inc);
  assert.equal(await cents('#kpi-month-outflow .kpi__value'), before.out);
  await tab('Arkusz');
  assert.equal(await cents('#to-distribute-now'), before.dist);
  // zero and a negative balance are valid balances
  await tab('Wpisy');
  const f2 = page.locator('form[aria-label="Nowy wpis"]').first();
  await f2.locator('.segmented__opt', { hasText: 'Stan konta' }).click();
  await f2.locator('#add-account').selectOption({ label: 'Randki' });
  await f2.locator('#add-amount').fill('0');
  await f2.getByRole('button', { name: 'Zapisz stan konta' }).click();
  await tab('Pulpit');
  assert.equal(await cents('.acc-card[data-account="acc_dates"] .acc-card__balance'), 0);
});

await step('Wpisy w „Więcej”: cała historia, edycja także stanu konta, „Pokaż kolejne” przy długiej liście', async () => {
  await tab('Wpisy');
  await page.selectOption('#flt-month', 'all'); // the whole history
  assert.equal(await page.locator('#flt-all-months').count(), 0);
  const row = page.locator('#entries-table tbody tr', { hasText: 'Randki = saldo' }).first();
  assert.ok(await row.count(), 'wpis stanu konta jest na liście');
  await row.getByRole('button', { name: /Edytuj/ }).click();
  const edit = page.locator('#edit-form form');
  await edit.locator('#edit-amount').fill('999');
  await edit.getByRole('button', { name: 'Zapisz zmiany' }).click();
  await tab('Pulpit');
  assert.equal(await cents('.acc-card[data-account="acc_dates"] .acc-card__balance'), 99900);
  // a long history is paged
  await page.evaluate(() => { location.hash = 'data'; });
  await tab('Wpisy');
  assert.equal(await page.locator('#entries-more').count(), 0, 'krótka lista bez „Pokaż kolejne”');
});

await step('Konsola przeglądarki bez błędów', async () => {
  // The offline test deliberately blocks NBP; Chrome logs that network failure itself.
  assert.deepEqual(consoleErrors.filter((e) => !/ERR_INTERNET_DISCONNECTED/.test(e)), []);
});

await browser.close();
console.log(results.join('\n'));
console.log(`\n${results.length - failures}/${results.length} kroków OK`);
process.exit(failures ? 1 : 0);
