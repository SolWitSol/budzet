import { h, clear, toast } from './ui/dom.js';
import { installChartTooltip } from './ui/charts.js';
import { todayISO } from './core/dates.js';
import { createDefaultState } from './core/model.js';
import { initState, getState, subscribe, replaceState, setFileHandle, getFileHandle, flushToFile, saveStatus } from './store.js';
import { loadLocal, restoreHandle, requestHandlePermission, readFromHandle, writeToHandle, createDataFile, openDataFile, forgetHandle, pickNewer, supportsFileAccess } from './storage.js';
import { refreshRates } from './rates.js';
import { renderDashboard } from './views/dashboard.js';
import { renderEntries } from './views/entries.js';
import { renderSheet } from './views/sheet.js';
import { renderAccounts } from './views/accounts.js';
import { renderBalances } from './views/balances.js';
import { renderStats } from './views/stats.js';
import { renderSummary } from './views/summary.js';
import { renderData } from './views/data.js';
import { initCloud, cloudEnabled, cloudStatusText, cloud } from './cloud/cloud.js';

const TABS = [
  ['dashboard', 'Pulpit', renderDashboard],
  ['sheet', 'Arkusz', renderSheet],
  ['entries', 'Wpisy', renderEntries],
  ['balances', 'Salda i waluty', renderBalances],
  ['accounts', 'Konta i kategorie', renderAccounts],
  ['stats', 'Statystyki', renderStats],
  ['summary', 'Podsumowanie roku', renderSummary],
  ['data', 'Plik i kopie', renderData],
];

const ui = {
  tab: 'dashboard',
  entries: { month: null, type: 'all', target: 'all', editingId: null },
  balances: { month: null, year: null, base: null },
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
  if (!TABS.some(([id]) => id === tab)) tab = 'dashboard';
  ui.tab = tab;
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
    text: handle || saveStatus.kind === 'error' || saveStatus.kind === 'pending' ? saveStatus.text : 'Zapis w przeglądarce',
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
      h('h1', { class: 'brand' }, h('span', { class: 'brand__mark', 'aria-hidden': 'true' }, '◆'), 'Budżet domowy'),
      h('button', { type: 'button', class: `save-status ${pill.cls}`, id: 'save-status', title: 'Zobacz ustawienia zapisu', onclick: () => go('data') },
        '● ', pill.text)),
    h('nav', { class: 'tabs', 'aria-label': 'Sekcje' },
      h('ul', {}, TABS.map(([id, label]) => h('li', {}, h('a', { href: `#${id}`, class: `tabs__link${ui.tab === id ? ' is-active' : ''}`, 'aria-current': ui.tab === id ? 'page' : null, onclick: (e) => { e.preventDefault(); go(id); } }, label))))));
}

function render() {
  const root = document.getElementById('app');
  const scrollY = window.scrollY;
  const active = document.activeElement?.id;
  const sheetScroll = document.getElementById('sheet-wrap')?.scrollLeft || 0;
  const state = getState();
  const today = todayISO();
  const view = TABS.find(([id]) => id === ui.tab)[2];
  let content;
  try {
    content = view({ state, ui, today, go, rerender: render, actions });
  } catch (err) {
    console.error(err);
    content = h('div', { class: 'banner banner--danger' }, 'Wystąpił błąd podczas wyświetlania tej sekcji. Dane są bezpieczne – spróbuj odświeżyć stronę lub zrób kopię zapasową w zakładce „Plik i kopie”.');
  }
  clear(root).append(
    renderHeader(),
    h('main', { id: 'main', class: `container${ui.tab === 'sheet' ? ' container--wide' : ''}`, tabindex: '-1' },
      ui.reconnect ? h('div', { class: 'banner banner--info' }, h('span', {}, `Kliknij, aby ponownie połączyć plik danych „${ui.reconnect.name}”.`), h('button', { type: 'button', class: 'btn btn--small btn--primary', id: 'reconnect-btn', onclick: actions.reconnect }, 'Połącz plik')) : null,
      !cloudEnabled() && !getFileHandle() && !ui.reconnect && supportsFileAccess() && state.transactions.length === 0 && ui.tab === 'dashboard'
        ? h('div', { class: 'banner banner--info' }, h('span', {}, 'Witaj! Wybierz plik, w którym będą zapisywane dane (albo zostaw zapis w przeglądarce).'), h('button', { type: 'button', class: 'btn btn--small btn--primary', onclick: actions.createFile }, 'Utwórz plik danych'), h('button', { type: 'button', class: 'btn btn--small', onclick: actions.openFile }, 'Otwórz istniejący'))
        : null,
      content),
    h('footer', { class: 'footer container' }, cloud.info.ok ? 'Dane są na tym urządzeniu i we wspólnej chmurze Firebase. Kursy walut: NBP (tabela A).' : 'Dane zostają na tym komputerze. Kursy walut: NBP (tabela A).'));
  if (active && document.getElementById(active)) document.getElementById(active).focus({ preventScroll: true });
  window.scrollTo(0, scrollY);
  const sheet = document.getElementById('sheet-wrap');
  if (sheet) sheet.scrollLeft = sheetScroll;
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

  const hash = location.hash.slice(1);
  if (TABS.some(([id]) => id === hash)) ui.tab = hash;
  window.addEventListener('hashchange', () => go(location.hash.slice(1)));
  document.addEventListener('savestatus', updateStatusPill);
  subscribe(render);
  initCloud({ onChange: () => { if (ui.tab === 'data') render(); else updateStatusPill(); } });
  installChartTooltip();
  render();

  const fx = getState().fx;
  if (navigator.onLine !== false && (fx.USD.fetchedDate !== todayISO() || fx.EUR.fetchedDate !== todayISO())) refreshRates({ silent: true });
}

/** Online version only: offline support (service workers do not run from file://). */
function registerServiceWorker() {
  if (document.documentElement.dataset.build !== 'web' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Service worker:', err.message));
}

start();
registerServiceWorker();
