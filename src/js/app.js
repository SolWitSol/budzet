import { h, clear, toast } from './ui/dom.js';
import { installChartTooltip } from './ui/charts.js';
import { todayISO } from './core/dates.js';
import { dueRecurring, applyRecurring } from './core/recurring.js';
import { icon } from './ui/icons.js';
import { applyTheme } from './prefs.js';
import { createDefaultState } from './core/model.js';
import { initState, getState, subscribe, replaceState, update, setFileHandle, getFileHandle, flushToFile, saveStatus } from './store.js';
import { loadLocal, restoreHandle, requestHandlePermission, readFromHandle, writeToHandle, createDataFile, openDataFile, forgetHandle, pickNewer } from './storage.js';
import { refreshRates } from './rates.js';
import { renderAccountsOverview } from './views/dashboard.js';
import { renderStart } from './views/start.js';
import { renderMore } from './views/more.js';
import { renderSettings } from './views/settings.js';
import { bulkForm } from './views/bulkForm.js';
import { section } from './views/common.js';
import { renderEntries } from './views/entries.js';
import { renderSheet } from './views/sheet.js';
import { renderAccounts } from './views/accounts.js';
import { renderBalances } from './views/balances.js';
import { renderStats } from './views/stats.js';
import { renderSummary } from './views/summary.js';
import { renderFixed } from './views/fixed.js';
import { renderData } from './views/data.js';
import { forceRefresh } from './update.js';
import { checkNotifications } from './notify.js';
import { initCloud, cloudEnabled, cloudStatusText, cloud } from './cloud/cloud.js';

// Bottom menu (phone) / top tabs (computer).
const NAV = [
  ['add', 'Dodaj', 'add', renderStart],
  ['accounts', 'Konta', 'accounts', renderAccountsOverview],
  ['stats', 'Statystyki', 'stats', renderStats],
  ['more', 'Więcej', 'more', renderMore],
];
// Screens opened from "Więcej" (the menu item "Więcej" stays highlighted).
const PAGES = [
  ['sheet', 'Arkusz roczny', renderSheet],
  ['entries', 'Wpisy', renderEntries],
  ['summary', 'Podsumowanie roku', renderSummary],
  ['balances', 'Salda i waluty', renderBalances],
  ['fixed', 'Stałe wydatki', renderFixed],
  ['bulk', 'Wiele wpisów naraz', () => h('div', { class: 'stack' }, section('Wiele wpisów naraz', bulkForm()))],
  ['manage', 'Konta i kategorie', renderAccounts],
  ['settings', 'Ustawienia i wygląd', renderSettings],
  ['data', 'Chmura i kopie zapasowe', renderData],
];
const ALIASES = { dashboard: 'add' };
const ROUTES = [...NAV.map(([id, , , view]) => [id, view]), ...PAGES.map(([id, , view]) => [id, view])];
const isRoute = (id) => ROUTES.some(([r]) => r === id);
const navOf = (tab) => (NAV.some(([id]) => id === tab) ? tab : 'more');

const ui = {
  tab: 'add',
  addType: 'spend',
  onlyMine: false,
  entries: { month: null, type: 'all', target: 'all', editingId: null },
  balances: { month: null, year: null, base: null },
  accountId: null, // account opened in the "Konta" tab
  stats: { year: null },
  sheet: { year: null },
  setBalances: { date: null },
  summary: { year: null },
  reconnect: null, // remembered file handle waiting for permission
};

const actions = {
  async createFile() {
    try {
      const handle = await createDataFile(getState());
      setFileHandle(handle);
      ui.reconnect = null;
      await flushToFile();
      toast(`Dane będą zapisywane w pliku ${handle.name}.`, 'success');
      render();
    } catch (err) {
      if (err.name !== 'AbortError') toast(`Nie udało się utworzyć pliku: ${err.message}`, 'error');
    }
  },
  async openFile() {
    try {
      const { handle, state } = await openDataFile();
      setFileHandle(handle);
      ui.reconnect = null;
      if (state) replaceState(state);
      else await flushToFile();
      toast(`Wczytano plik ${handle.name}.`, 'success');
      render();
    } catch (err) {
      if (err.name !== 'AbortError') toast(`Nie udało się otworzyć pliku: ${err.message}`, 'error');
    }
  },
  async disconnectFile() {
    setFileHandle(null);
    await forgetHandle();
    saveStatus.text = 'Zapisano w przeglądarce';
    saveStatus.kind = 'local';
    toast('Odłączono plik. Dane zostają w przeglądarce.');
    render();
  },
  async reconnect() {
    const handle = ui.reconnect;
    if (!handle) return;
    try {
      if (!(await requestHandlePermission(handle))) { toast('Brak zgody na dostęp do pliku.', 'error'); return; }
      await attachHandle(handle);
      ui.reconnect = null;
      render();
    } catch (err) {
      toast(`Nie udało się otworzyć pliku: ${err.message}`, 'error');
    }
  },
};

/** Loads the remembered file and keeps whichever copy (file or browser) is newer. */
async function attachHandle(handle) {
  const fileState = await readFromHandle(handle);
  setFileHandle(handle);
  const { state, from } = pickNewer(fileState, getState());
  if (from === 'file') {
    initState(state);
    saveStatus.kind = 'file';
    saveStatus.text = `Zapisano w pliku ${handle.name}`;
  } else {
    await writeToHandle(handle, state);
    saveStatus.kind = 'file';
    saveStatus.text = `Zapisano w pliku ${handle.name}`;
  }
}

function go(tab) {
  tab = ALIASES[tab] || tab;
  if (!isRoute(tab)) tab = 'add';
  ui.tab = tab;
  ui.accountId = null;
  if (location.hash !== `#${tab}`) history.replaceState(null, '', `#${tab}`);
  render();
  document.getElementById('main')?.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

const CLOUD_TONE = { synced: 'cloud-ok', pending: 'cloud-warn', offline: 'cloud-warn', unavailable: 'cloud-warn', 'signed-out': 'cloud-warn', error: 'cloud-bad', denied: 'cloud-bad', forbidden: 'cloud-bad' };

function statusPill() {
  if (cloudEnabled()) return { cls: `save-status--${CLOUD_TONE[cloud.kind] || 'local'}`, text: cloudStatusText() };
  const handle = getFileHandle();
  return {
    cls: `save-status--${saveStatus.kind}`,
    text: handle || saveStatus.kind === 'error' || saveStatus.kind === 'pending' ? saveStatus.text : 'Zapis lokalny',
  };
}

function updateStatusPill() {
  const el = document.getElementById('save-status');
  if (!el) return;
  const { cls, text } = statusPill();
  el.className = `save-status ${cls}`;
  el.lastChild.textContent = text;
}

function renderHeader() {
  const pill = statusPill();
  return h('header', { class: 'topbar' },
    h('div', { class: 'topbar__inner' },
      h('h1', { class: 'brand' }, h('a', { href: '#add', class: 'brand__link', 'aria-label': 'Budżet domowy – strona główna', onclick: (e) => { e.preventDefault(); go('add'); } },
        h('span', { class: 'brand__mark', 'aria-hidden': 'true' }, 'zł'), 'Budżet domowy')),
      h('button', { type: 'button', class: `save-status ${pill.cls}`, id: 'save-status', title: 'Zobacz ustawienia zapisu', onclick: () => go('data') },
        '● ', pill.text)));
}

// Outside <header>: the blurred header would otherwise trap the fixed bottom bar.
function renderNav() {
  const current = navOf(ui.tab);
  return h('nav', { class: 'tabs', 'aria-label': 'Sekcje' },
      h('ul', {}, NAV.map(([id, label, ico]) => h('li', {}, h('a', { href: `#${id}`, class: `tabs__link${current === id ? ' is-active' : ''}`, 'aria-current': current === id ? 'page' : null, onclick: (e) => { e.preventDefault(); go(id); } }, icon(ico), h('span', { class: 'tabs__label' }, label))))));
}

/** The tab bar sticks right under the header on computers; it needs to know how tall the header is. */
function syncTopbarHeight() {
  const bar = document.querySelector('.topbar');
  if (bar) document.documentElement.style.setProperty('--topbar-h', `${bar.offsetHeight}px`);
}
window.addEventListener('resize', syncTopbarHeight);

function render() {
  const root = document.getElementById('app');
  const scrollY = window.scrollY;
  const active = document.activeElement?.id;
  const sheetScroll = document.getElementById('sheet-wrap')?.scrollLeft || 0;
  const state = getState();
  const today = todayISO();
  const view = ROUTES.find(([id]) => id === ui.tab)[1];
  const page = PAGES.find(([id]) => id === ui.tab);
  let content;
  try {
    content = view({ state, ui, today, go, rerender: render, actions });
  } catch (err) {
    console.error(err);
    content = h('div', { class: 'banner banner--danger' }, 'Wystąpił błąd podczas wyświetlania tej sekcji. Dane są bezpieczne – spróbuj odświeżyć stronę lub zrób kopię zapasową w Więcej → „Chmura i kopie zapasowe”.');
  }
  clear(root).append(
    renderHeader(),
    h('main', { id: 'main', class: `container${ui.tab === 'sheet' ? ' container--wide' : ''}`, tabindex: '-1' },
      ui.reconnect ? h('div', { class: 'banner banner--info' }, h('span', {}, `Kliknij, aby ponownie połączyć plik danych „${ui.reconnect.name}”.`), h('button', { type: 'button', class: 'btn btn--small btn--primary', id: 'reconnect-btn', onclick: actions.reconnect }, 'Połącz plik')) : null,
      page ? h('div', { class: 'page-head' }, h('a', { href: '#more', class: 'page-head__back', onclick: (e) => { e.preventDefault(); go('more'); } }, '‹ Więcej'), h('h2', { class: 'page-head__title' }, page[1])) : null,
      content),
    renderNav(),
    h('footer', { class: 'footer container' }, cloud.info.ok ? 'Dane są na tym urządzeniu i we wspólnej chmurze Firebase. Kursy walut: NBP (tabela A).' : 'Dane zostają na tym komputerze. Kursy walut: NBP (tabela A).'));
  syncTopbarHeight();
  if (active && document.getElementById(active)) document.getElementById(active).focus({ preventScroll: true });
  window.scrollTo(0, scrollY);
  const sheet = document.getElementById('sheet-wrap');
  if (sheet) sheet.scrollLeft = sheetScroll;
}

/** Adds this month's standing entries (powtarzane co miesiąc) that are due and not yet created. */
function addDueRecurring() {
  const today = todayISO();
  const { txs, advance } = dueRecurring(getState(), today);
  if (!txs.length && !advance.size) return;
  update((draft) => { applyRecurring(draft, today); });
  if (txs.length) toast(txs.length === 1 ? 'Dodano wpis powtarzany co miesiąc.' : `Dodano ${txs.length} wpisy powtarzane co miesiąc.`, 'info');
}

async function start() {
  const local = loadLocal();
  initState(local.state || createDefaultState());
  if (local.error) toast(local.error, 'error');

  if (!cloudEnabled()) {
    try {
      const restored = await restoreHandle();
      if (restored?.permission === 'granted') await attachHandle(restored.handle);
      else if (restored) ui.reconnect = restored.handle;
    } catch (err) {
      toast(`Nie udało się odczytać zapamiętanego pliku: ${err.message}`, 'error');
    }
  }

  applyTheme();
  addDueRecurring();
  const runNotifyCheck = () => checkNotifications(getState(), todayISO());
  setTimeout(runNotifyCheck, 1500);
  window.setInterval(runNotifyCheck, 10 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { addDueRecurring(); runNotifyCheck(); } });

  const hash = ALIASES[location.hash.slice(1)] || location.hash.slice(1);
  if (isRoute(hash)) ui.tab = hash;
  window.addEventListener('hashchange', () => go(location.hash.slice(1)));
  document.addEventListener('savestatus', updateStatusPill);
  subscribe(render);
  initCloud({ onChange: () => { if (ui.tab === 'data' || ui.tab === 'add') render(); else updateStatusPill(); } });
  installChartTooltip();
  render();

  const fx = getState().fx;
  if (navigator.onLine !== false && (fx.USD.fetchedDate !== todayISO() || fx.EUR.fetchedDate !== todayISO())) refreshRates({ silent: true });
}

/** Online version only: offline support (service workers do not run from file://). */
function registerServiceWorker() {
  if (document.documentElement.dataset.build !== 'web' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch((err) => console.warn('Service worker:', err.message));
  checkForUpdate({ auto: true });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForUpdate(); });
}

/**
 * Asks the server which version is current (sw.js carries it, fetched without any cache).
 * Right after opening, a newer version is loaded automatically (once); later a small bar offers "Odśwież".
 */
async function checkForUpdate({ auto = false } = {}) {
  try {
    const mine = document.documentElement.dataset.version;
    if (!mine || navigator.onLine === false || document.getElementById('update-banner')) return;
    const text = await (await fetch(`sw.js?v=${Date.now()}`, { cache: 'no-store' })).text();
    const latest = text.match(/const VERSION = '([0-9a-f]+)'/)?.[1];
    if (!latest || latest === mine) return;
    if (auto && sessionStorage.getItem('budzet-auto-refresh') !== latest) {
      sessionStorage.setItem('budzet-auto-refresh', latest); // once per version, so a broken deploy cannot loop
      await forceRefresh();
      return;
    }
    document.body.append(h('div', { class: 'update-banner', id: 'update-banner', role: 'status' },
      h('span', {}, 'Jest nowa wersja aplikacji.'),
      h('button', { type: 'button', class: 'btn btn--small btn--primary', id: 'update-now', onclick: forceRefresh }, 'Odśwież')));
  } catch {
    // offline or server unreachable: keep working with what is here
  }
}

start();
registerServiceWorker();
