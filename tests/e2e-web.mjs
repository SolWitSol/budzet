// Browser test of the online version (docs/): login, sync between two devices, offline work, PWA.
// Firebase is replaced by fake SDK modules served in place of gstatic, backed by one in-memory document,
// so this checks our wiring and sync logic, not Google's servers.
// Run: node tests/e2e-web.mjs   (needs Playwright + Chrome)
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';

const OUT = '/tmp/budzet-web-test';
execFileSync('node', ['build.mjs'], { env: { ...process.env, WEB_OUT: OUT }, stdio: 'ignore' });
const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/';
const FB = { apiKey: 'AIzaTest', authDomain: 'test.firebaseapp.com', projectId: 'test', storageBucket: 'test.appspot.com', messagingSenderId: '1', appId: '1:1:web:1' };
const writeConfig = (cfg) => writeFileSync(join(OUT, 'config.js'), `window.BUDZET_CONFIG = ${JSON.stringify(cfg)};`);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.rules': 'text/plain' };
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = join(OUT, p);
  if (!file.startsWith(OUT) || !existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(readFileSync(file));
}).listen(0);
const BASE = `http://localhost:${server.address().port}/`;

// ---- fake cloud ----
const cloud = { doc: null, writes: 0 };
const fakeApp = 'export function initializeApp(c) { return { options: c }; }';
const fakeAuth = (email) => `
const KEY = 'fake-auth-user';
let user = JSON.parse(localStorage.getItem(KEY) || 'null');
const subs = new Set();
const emit = () => subs.forEach((fn) => fn(user));
export class GoogleAuthProvider { setCustomParameters() {} }
export function getAuth() { return {}; }
export function onAuthStateChanged(_a, fn) { subs.add(fn); setTimeout(() => fn(user), 0); return () => subs.delete(fn); }
export async function signInWithPopup() { user = { email: ${JSON.stringify(email)}, displayName: 'Test', emailVerified: true }; localStorage.setItem(KEY, JSON.stringify(user)); emit(); }
export async function signInWithRedirect() { return signInWithPopup(); }
export async function getRedirectResult() { return null; }
export async function signOut() { user = null; localStorage.removeItem(KEY); emit(); }`;
const fakeFirestore = `
const URL_ = 'https://firestore.googleapis.com/fake/doc';
const snap = (d) => ({ exists: () => Boolean(d), data: () => d });
const err = (code) => Object.assign(new Error(code), { code });
async function get() {
  let r;
  try { r = await fetch(URL_); } catch { throw err('unavailable'); }
  if (r.status === 403) throw err('permission-denied');
  return (await r.json()).doc;
}
export const memoryLocalCache = () => ({});
export const initializeFirestore = () => ({});
export const doc = (_db, ...path) => ({ path: path.join('/') });
export function onSnapshot(_ref, next, onError) {
  let last = -1, stop = false;
  const tick = async () => {
    if (stop) return;
    try { const d = await get(); const rev = d ? d.rev : 0; if (rev !== last) { last = rev; next(snap(d)); } }
    catch (e) { onError(e); }
    setTimeout(tick, 150);
  };
  tick();
  return () => { stop = true; };
}
export async function runTransaction(_db, fn) {
  for (let i = 0; i < 5; i++) {
    const current = await get();
    let pending = null;
    const result = await fn({ get: async () => snap(current), set: (_r, d) => { pending = d; } });
    if (!pending) return result;
    let r;
    try { r = await fetch(URL_, { method: 'POST', body: JSON.stringify({ expected: current ? current.rev : 0, doc: pending }) }); } catch { throw err('unavailable'); }
    if (r.status === 409) continue;
    if (r.status === 403) throw err('permission-denied');
    return result;
  }
  throw err('aborted');
}`;

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const results = [];
let failures = 0;
async function step(name, fn) {
  try { await fn(); results.push(`✓ ${name}`); } catch (e) { failures += 1; results.push(`✗ ${name}\n    ${e.message.split('\n').join('\n    ')}`); }
}

async function device(email, { sw = 'block' } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'pl-PL', serviceWorkers: sw });
  await context.addInitScript(() => { if (!localStorage.getItem('budzet-domowy:prefs')) localStorage.setItem('budzet-domowy:prefs', JSON.stringify({ me: 'Adam' })); });
  await context.route('https://api.nbp.pl/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ table: 'A', code: 'USD', rates: [{ effectiveDate: '2026-12-08', mid: 4 }] }) }));
  await context.route(`${SDK}*`, (r) => {
    const name = r.request().url().split('/').pop();
    const body = { 'firebase-app.js': fakeApp, 'firebase-auth.js': fakeAuth(email), 'firebase-firestore.js': fakeFirestore }[name];
    return r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body });
  });
  await context.route('https://firestore.googleapis.com/fake/doc', async (r) => {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };
    if (r.request().method() === 'GET') return r.fulfill({ status: 200, headers, body: JSON.stringify({ doc: cloud.doc }) });
    const { expected, doc } = JSON.parse(r.request().postData());
    if ((cloud.doc ? cloud.doc.rev : 0) !== expected || doc.rev !== expected + 1) return r.fulfill({ status: 409, headers, body: '{}' });
    cloud.doc = doc; cloud.writes += 1;
    return r.fulfill({ status: 200, headers, body: '{}' });
  });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date('2026-12-08T12:00:00'));
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
  return { context, page };
}

const ROUTES = { Pulpit: 'accounts', Konta: 'accounts', Wpisy: 'entries', 'Plik i kopie': 'data', Ustawienia: 'settings' };
const tab = async (page, name) => { await page.evaluate((h) => { location.hash = h; }, ROUTES[name]); await page.waitForTimeout(40); };
const cloudData = () => JSON.parse(cloud.doc.data);
// Tile → on-screen keypad → Zapisz (the phone flow).
async function addIncome(page, amount) {
  await page.evaluate(() => { location.hash = 'add'; });
  await page.click('#add-type-income');
  await page.click('#tile-income-Adam');
  for (const c of amount) await page.click(`#entry-sheet .key[data-key="${c}"]`);
  await page.click('#sheet-save');
  await page.waitForSelector('#entry-sheet', { state: 'detached' });
}
const waitStatus = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.getElementById('save-status')?.textContent || ''), re.source, { timeout: 8000 });

writeConfig({ firebase: FB, allowedEmails: ['adam@gmail.com', 'ada@gmail.com'], householdId: 'dom' });

const A = await device('adam@gmail.com');
const B = await device('Ada@Gmail.com');

await step('Wersja online startuje bez logowania: na ekranie startowym prosi o zalogowanie, a wpisy działają lokalnie', async () => {
  await A.page.goto(`${BASE}#add`);
  await A.page.waitForSelector('#login-btn');
  await A.page.goto(`${BASE}#data`);
  await A.page.waitForSelector('#cloud-signin');
  await waitStatus(A.page, /Nie zalogowano/);
  assert.equal(await A.page.locator('text=Plik z danymi').count(), 0, 'no local-file section online');
});

await step('Logowanie Google → pierwsze wysłanie danych do chmury', async () => {
  await addIncome(A.page, '1000');
  await tab(A.page, 'Plik i kopie');
  await A.page.click('#cloud-signin');
  await waitStatus(A.page, /Zsynchronizowano/);
  await A.page.waitForFunction(() => /Zsynchronizowano/.test(document.getElementById('cloud-status')?.textContent || ''), null, { timeout: 8000 });
  assert.match(await A.page.textContent('#cloud-status'), /Zsynchronizowano/);
  assert.equal(cloud.doc.rev, 1);
  assert.equal(cloudData().transactions.length, 1);
  assert.equal(cloud.doc.savedBy, 'adam@gmail.com');
});

await step('Drugi telefon po zalogowaniu widzi te same dane (bez zbędnego zapisu)', async () => {
  await B.page.goto(`${BASE}#data`);
  await B.page.click('#cloud-signin');
  await waitStatus(B.page, /Zsynchronizowano/);
  await tab(B.page, 'Pulpit');
  await B.page.waitForFunction(() => Number(document.querySelector('#kpi-month-income .kpi__value')?.dataset.cents) === 100000);
  assert.equal(cloud.writes, 1);
});

await step('Wpis na jednym urządzeniu pojawia się na drugim', async () => {
  await tab(A.page, 'Pulpit');
  await addIncome(B.page, '250');
  await waitStatus(B.page, /Zsynchronizowano/);
  await A.page.waitForFunction(() => Number(document.querySelector('#kpi-month-income .kpi__value')?.dataset.cents) === 125000, null, { timeout: 8000 });
});

await step('Autor wpisu synchronizuje się: drugi telefon widzi, kto dodał', async () => {
  await B.page.evaluate(() => { location.hash = 'add'; });
  await B.page.waitForSelector('#recent-list .recent__row');
  assert.match(await B.page.locator('#recent-list .recent__row').first().textContent(), /Adam/);
});

await step('Podkategorie, „zapłacone” i własna kolejność synchronizują się między telefonami', async () => {
  // phone A: mark Czynsz as paid, add a sub-category to Zdrowie, move Auto up
  await A.page.evaluate(() => { location.hash = 'fixed'; });
  await A.page.click('.paid-row[data-item="cat_media/sub_rent"]');
  await waitStatus(A.page, /Zsynchronizowano/);
  await A.page.evaluate(() => { location.hash = 'manage'; }); await A.page.waitForTimeout(60); await A.page.evaluate(() => { document.querySelectorAll('details.fold').forEach((d) => { d.open = true; }); });
  await A.page.fill('[data-subs="acc_health"] [data-sub-new]', 'Dentysta');
  await A.page.press('[data-subs="acc_health"] [data-sub-new]', 'Enter');
  await A.page.locator('form[data-account="acc_car"] [data-move="up"]').click();
  await waitStatus(A.page, /Zsynchronizowano/);
  // phone B receives all three
  await B.page.waitForFunction(() => { location.hash = 'fixed'; return document.querySelector('.paid-row[data-item="cat_media/sub_rent"]')?.getAttribute('aria-pressed') === 'true'; }, null, { timeout: 8000 });
  await B.page.evaluate(() => { location.hash = 'manage'; });
  await B.page.waitForFunction(() => document.querySelector('[data-subs="acc_health"] .subs__row input')?.value === 'Dentysta', null, { timeout: 8000 });
  await B.page.evaluate(() => { location.hash = 'add'; });
  await B.page.click('#add-type-spend');
  const order = await B.page.locator('.tiles-group').first().locator('.tile[data-target]:not(.tile--add)').evaluateAll((els) => els.map((e) => e.dataset.target));
  assert.deepEqual(order.slice(0, 3), ['acc_health', 'acc_car', 'acc_dates']);
});

await step('Zalogowanie zostaje po odświeżeniu strony: bez ponownego logowania', async () => {
  await A.page.reload();
  await A.page.evaluate(() => { location.hash = 'add'; });
  await A.page.waitForSelector('.tile');
  await waitStatus(A.page, /Zsynchronizowano/);
  assert.equal(await A.page.locator('#login-banner').count(), 0, 'brak prośby o logowanie');
  assert.equal(await A.page.locator('#cloud-signin').count(), 0);
});

await step('Offline: wpisy zostają, status „Offline”, po powrocie internetu wysyłają się same', async () => {
  await A.context.setOffline(true);
  await addIncome(A.page, '10');
  await waitStatus(A.page, /Offline|czekają/);
  await addIncome(B.page, '20'); // the other phone keeps working online meanwhile
  await waitStatus(B.page, /Zsynchronizowano/);
  await A.context.setOffline(false);
  await A.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await waitStatus(A.page, /Zsynchronizowano/);
  await tab(A.page, 'Pulpit');
  await tab(B.page, 'Pulpit');
  await B.page.waitForFunction(() => Number(document.querySelector('#kpi-month-income .kpi__value')?.dataset.cents) === 128000, null, { timeout: 8000 });
  assert.equal(Number(await A.page.locator('#kpi-month-income .kpi__value').getAttribute('data-cents')), 128000);
  assert.equal(cloudData().transactions.length, 4);
});

await step('Usunięcie wpisu na jednym urządzeniu usuwa go na drugim', async () => {
  await tab(A.page, 'Wpisy');
  await A.page.selectOption('#flt-month', 'all');
  await A.page.locator('#entries-table tbody tr').first().getByRole('button', { name: /Usuń/ }).click();
  await A.page.locator('dialog').getByRole('button', { name: 'Usuń' }).click();
  await waitStatus(A.page, /Zsynchronizowano/);
  await tab(B.page, 'Wpisy');
  await B.page.selectOption('#flt-month', 'all');
  await B.page.waitForFunction(() => document.querySelectorAll('#entries-table tbody tr').length === 3, null, { timeout: 8000 });
  assert.equal(cloudData().transactions.length, 3);
});

await step('Import kopii JSON na zalogowanym urządzeniu trafia do chmury', async () => {
  const backup = JSON.parse(cloud.doc.data);
  backup.transactions = backup.transactions.slice(0, 1);
  const path = resolve('/tmp', 'budzet-web-backup.json');
  writeFileSync(path, JSON.stringify(backup));
  await tab(A.page, 'Plik i kopie');
  await A.page.setInputFiles('#import-file', path);
  await A.page.locator('dialog').getByRole('button', { name: 'Zastąp' }).click();
  await waitStatus(A.page, /Zsynchronizowano/);
  assert.equal(cloudData().transactions.length, 1);
  await tab(B.page, 'Wpisy');
  await B.page.waitForFunction(() => document.querySelectorAll('#entries-table tbody tr').length === 1, null, { timeout: 8000 });
});

await step('Wylogowanie: dane zostają na urządzeniu, synchronizacja wyłączona', async () => {
  await tab(B.page, 'Plik i kopie');
  await B.page.click('#cloud-signout');
  await waitStatus(B.page, /Nie zalogowano/);
  await tab(B.page, 'Wpisy');
  assert.equal(await B.page.locator('#entries-table tbody tr').count(), 1);
});

await step('Konto spoza listy allowedEmails nie dostaje danych', async () => {
  const E = await device('obcy@gmail.com');
  await E.page.goto(`${BASE}#data`);
  await E.page.click('#cloud-signin');
  await waitStatus(E.page, /nie ma dostępu/);
  await tab(E.page, 'Wpisy');
  assert.equal(await E.page.locator('#entries-table tbody tr').count(), 0);
  await E.context.close();
});

await step('Brak uprawnień w regułach (403) → czytelny komunikat, bez pętli', async () => {
  const D = await device('ada@gmail.com');
  await D.context.route('https://firestore.googleapis.com/fake/doc', (r) => r.fulfill({ status: 403, headers: { 'Access-Control-Allow-Origin': '*' }, body: '{}' }));
  await D.page.goto(`${BASE}#data`);
  await D.page.click('#cloud-signin');
  await waitStatus(D.page, /Brak dostępu do chmury/);
  assert.match(await D.page.textContent('#cloud-detail'), /reguły Firestore/);
  await D.context.close();
});

await step('Konsola bez błędów na obu urządzeniach', async () => {
  assert.deepEqual([...A.page.errors, ...B.page.errors], []);
});
await A.context.close();
await B.context.close();

writeConfig({ firebase: { apiKey: 'WKLEJ_TUTAJ' }, allowedEmails: [], householdId: 'dom' });

await step('Nieuzupełniony config.js: aplikacja działa, jest jasna informacja co uzupełnić', async () => {
  const { context, page } = await device('x@gmail.com');
  await page.goto(`${BASE}#data`);
  await page.waitForSelector('#cloud-setup');
  assert.ok((await page.locator('#cloud-setup + ul li').count()) >= 3);
  await addIncome(page, '5');
  await tab(page, 'Pulpit');
  await page.waitForFunction(() => Number(document.querySelector('#kpi-month-income .kpi__value')?.dataset.cents) === 500);
  await context.close();
});

await step('Generator reguł: tylko wpisane adresy, odrzuca błędne', async () => {
  const { context, page } = await device('x@gmail.com');
  await page.goto(`${BASE}#data`);
  await page.locator('summary', { hasText: 'Generator reguł' }).click();
  await page.fill('#rules-email-0', 'Adam@Gmail.com');
  await page.fill('#rules-email-1', 'ada@gmail.com');
  await page.click('#rules-generate');
  const rules = await page.inputValue('#rules-output');
  assert.match(rules, /in \['adam@gmail\.com', 'ada@gmail\.com'\]/);
  await page.fill('#rules-email-1', "zly' || true");
  await page.click('#rules-generate');
  assert.equal(await page.inputValue('#rules-output'), rules, 'invalid input does not change the rules');
  await context.close();
});

await step('Aktualizacja: nowa wersja na serwerze → samo odświeżenie po otwarciu, potem pasek „Odśwież”; przycisk w Ustawieniach', async () => {
  const { context, page } = await device('x@gmail.com', { sw: 'allow' });
  await page.goto(BASE);
  await page.waitForSelector('#main');
  const mine = await page.evaluate(() => document.documentElement.dataset.version);
  assert.match(mine, /^[0-9a-f]{12}$/);
  assert.equal(await page.locator('#update-banner').count(), 0); // same version: silence
  // the server now has a newer build
  await context.route('**/sw.js*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: "const VERSION = 'abc123def456';" }));
  await page.reload(); // opening the app: one automatic refresh attempt, then the bar stays as a fallback
  await page.waitForSelector('#update-banner', { timeout: 10000 });
  assert.match(await page.locator('#update-banner').textContent(), /nowa wersja/i);
  await context.unroute('**/sw.js*');
  await page.click('#update-now');
  await page.waitForFunction(() => !document.getElementById('update-banner') && document.documentElement.dataset.version, null, { timeout: 10000 });
  await page.evaluate(() => { location.hash = 'settings'; });
  assert.ok(await page.locator('#force-refresh').isVisible());
  assert.ok((await page.locator('#main').textContent()).includes('Wersja:'));
  await context.close();
});

await step('PWA: manifest, service worker i otwarcie bez internetu', async () => {
  const { context, page } = await device('x@gmail.com', { sw: 'allow' });
  await page.goto(BASE);
  const manifest = await (await page.request.get(`${BASE}manifest.webmanifest`)).json();
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await addIncome(page, '7');
  await tab(page, 'Pulpit');
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector('#total-now');
  assert.equal(Number(await page.locator('#kpi-month-income .kpi__value').getAttribute('data-cents')), 700);
  await context.close();
});

await step('Powiadomienia: włączenie w Ustawieniach, powiadomienie testowe przez service worker, wyłączenie', async () => {
  const { context, page } = await device('n@gmail.com', { sw: 'allow' });
  await context.grantPermissions(['notifications'], { origin: new URL(BASE).origin });
  await page.goto(BASE);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await tab(page, 'Ustawienia');
  assert.equal(await page.locator('#notify-test').count(), 0, 'domyślnie wyłączone');
  await page.locator('#set-notify .chip', { hasText: 'Włączone' }).click();
  await page.waitForSelector('#notify-test');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('budzet-domowy:prefs')).notify), true);
  await page.click('#notify-test');
  await page.waitForFunction(async () => (await (await navigator.serviceWorker.ready).getNotifications()).length >= 1);
  await page.locator('#set-notify .chip', { hasText: 'Wyłączone' }).click();
  await page.waitForFunction(() => !document.querySelector('#notify-test'));
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('budzet-domowy:prefs')).notify), false);
  await context.close();
});

await browser.close();
server.close();
console.log(results.join('\n'));
console.log(`\n${results.length - failures}/${results.length} kroków OK`);
process.exit(failures ? 1 : 0);
