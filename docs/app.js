'use strict';
(() => {
const __modules = {};
// ---- ui/dom.js ----
__modules['ui/dom.js'] = (() => {
// Minimal DOM helpers. User text is always inserted as text nodes or escaped, never as raw HTML.

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

/**
 * h('button', { class: 'btn', onclick: fn, disabled: true }, 'Tekst', childNode)
 * Attributes with value false/null/undefined are skipped. `html` inserts trusted markup (only used for SVG we generate).
 */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === false || value === null || value === undefined) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key === 'html') el.innerHTML = value;
    else if (key === 'value') el.value = value;
    else if (key === 'checked') el.checked = Boolean(value);
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

/** Labeled form field with an optional hint and error slot linked via aria-describedby. */
function field({ label, id, input, hint, error }) {
  const hintId = hint ? `${id}-hint` : null;
  const errId = `${id}-err`;
  input.id = id;
  const describedBy = [hintId, errId].filter(Boolean).join(' ');
  input.setAttribute('aria-describedby', describedBy);
  if (error) input.setAttribute('aria-invalid', 'true');
  return h('div', { class: 'field' },
    h('label', { for: id }, label),
    input,
    hint ? h('p', { class: 'field__hint', id: hintId }, hint) : null,
    h('p', { class: 'field__error', id: errId, role: error ? 'alert' : null }, error || ''));
}

function select(options, value, attrs = {}) {
  return h('select', attrs, options.map(([v, label]) => h('option', { value: v, selected: v === value }, label)));
}

let toastTimer = null;
/** Short status message in a polite live region. `action` = { label, onclick } adds a button (e.g. "Cofnij"). */
function toast(message, kind = 'info', action = null) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.replaceChildren(...[h('span', {}, message), action ? h('button', { type: 'button', class: 'toast__action', onclick: () => { el.classList.remove('is-visible'); action.onclick(); } }, action.label) : null].filter(Boolean));
  el.className = `toast toast--${kind} is-visible`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-visible'), action || message.length > 60 ? 7000 : 4000);
}

/**
 * Modal window. `build(close)` returns the content. `sheet: true` = slides up from the bottom on phones.
 * Closes with Esc, the ✕ button or a click on the backdrop. Returns close().
 */
function openDialog({ title, build, sheet = false, id = null, onClose = null }) {
  const dlg = h('dialog', { class: `dialog${sheet ? ' dialog--sheet' : ''}`, id, 'aria-label': title });
  const close = () => { if (dlg.open) dlg.close(); };
  dlg.append(
    h('div', { class: 'dialog__head' }, h('h2', { class: 'dialog__title' }, title), h('button', { type: 'button', class: 'btn btn--icon dialog__close', 'aria-label': 'Zamknij', onclick: close }, '✕')),
    h('div', { class: 'dialog__body' }, build(close)));
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  dlg.addEventListener('close', () => { dlg.remove(); if (onClose) onClose(); });
  document.body.append(dlg);
  dlg.showModal();
  return close;
}

/** Native confirm dialog replacement built on <dialog>, resolves to true/false. */
function confirmDialog(message, confirmLabel = 'Usuń', tone = 'danger') {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'dialog', 'aria-labelledby': 'dlg-msg' },
      h('p', { id: 'dlg-msg' }, message),
      h('div', { class: 'dialog__actions' },
        h('button', { class: 'btn', type: 'button', onclick: () => close(false) }, 'Anuluj'),
        h('button', { class: `btn btn--${tone}`, type: 'button', onclick: () => close(true) }, confirmLabel)));
    function close(result) {
      dlg.close();
      dlg.remove();
      resolve(result);
    }
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(false); });
    document.body.append(dlg);
    dlg.showModal();
  });
}

return { esc, h, clear, field, select, toast, openDialog, confirmDialog };
})();

// ---- ui/charts.js ----
__modules['ui/charts.js'] = (() => {
const { esc, h } = __modules['ui/dom.js'];
// Lightweight SVG charts (no external libraries). Values are in cents; `fmt` formats them for labels.

const W = 640;
const PAD = { top: 16, right: 16, bottom: 28, left: 64 };

function niceTicks(min, max, count = 4) {
  if (min === max) { max = min + 1; }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v));
  return ticks;
}

function shortMoney(cents) {
  const zl = cents / 100;
  const abs = Math.abs(zl);
  if (abs >= 1e6) return `${(zl / 1e6).toFixed(1).replace('.', ',')} mln`;
  if (abs >= 1e3) return `${(zl / 1e3).toFixed(abs >= 1e4 ? 0 : 1).replace('.', ',')} tys.`;
  return String(Math.round(zl));
}

function frame(height, ticks, y, labels, x, bandWidth) {
  let s = '';
  for (const t of ticks) {
    const yy = y(t);
    s += `<line class="chart__grid${t === 0 ? ' chart__grid--zero' : ''}" x1="${PAD.left}" x2="${W - PAD.right}" y1="${yy}" y2="${yy}"/>`;
    s += `<text class="chart__axis" x="${PAD.left - 8}" y="${yy + 4}" text-anchor="end">${esc(shortMoney(t))}</text>`;
  }
  labels.forEach((l, i) => {
    s += `<text class="chart__axis" x="${x(i) + bandWidth / 2}" y="${height - 8}" text-anchor="middle">${esc(l)}</text>`;
  });
  return s;
}

function legend(series) {
  if (series.length < 2) return null;
  return h('ul', { class: 'chart-legend' }, series.map((s) => h('li', {}, h('span', { class: 'chart-legend__swatch', style: `background:${s.color}` }), s.name)));
}

function wrap(svg, height, title, series, tableRows) {
  const box = h('figure', { class: 'chart' },
    h('figcaption', { class: 'chart__title' }, title),
    legend(series),
    h('div', { class: 'chart__canvas', html: `<svg viewBox="0 0 ${W} ${height}" role="img" aria-label="${esc(title)}" preserveAspectRatio="xMidYMid meet">${svg}</svg>` }));
  if (tableRows) {
    box.append(h('details', { class: 'chart__table' }, h('summary', {}, 'Pokaż dane w tabeli'), tableRows));
  }
  return box;
}

function dataTable(labels, series, fmt) {
  return h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, ''), series.map((s) => h('th', { scope: 'col', class: 'num' }, s.name)))),
    h('tbody', {}, labels.map((l, i) => h('tr', {}, h('th', { scope: 'row' }, l), series.map((s) => h('td', { class: 'num' }, s.values[i] === null ? '—' : fmt(s.values[i]))))))));
}

/** Grouped vertical bars. series: [{ name, color, values: number[] }] */
function barChart({ title, labels, series, fmt, height = 240 }) {
  const all = series.flatMap((s) => s.values).filter((v) => v !== null);
  const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all));
  const [min, max] = [ticks[0], ticks[ticks.length - 1]];
  const plotH = height - PAD.top - PAD.bottom;
  const y = (v) => PAD.top + plotH - ((v - min) / (max - min)) * plotH;
  const band = (W - PAD.left - PAD.right) / labels.length;
  const x = (i) => PAD.left + i * band;
  const barW = Math.max(4, Math.min(28, (band - 8) / series.length - 2));
  let svg = frame(height, ticks, y, labels, x, band);
  labels.forEach((label, i) => {
    const groupW = series.length * (barW + 2) - 2;
    series.forEach((s, j) => {
      const v = s.values[i];
      if (v === null || v === 0) return;
      const bx = x(i) + (band - groupW) / 2 + j * (barW + 2);
      const top = Math.min(y(v), y(0));
      const hgt = Math.max(1, Math.abs(y(v) - y(0)));
      svg += `<rect class="chart__bar" x="${bx}" y="${top}" width="${barW}" height="${hgt}" rx="3" fill="${s.color}" data-tip="${esc(`${label} · ${s.name}: ${fmt(v)}`)}"/>`;
    });
  });
  return wrap(svg, height, title, series, dataTable(labels, series, fmt));
}

/** Multi-series line chart with point markers. null values break the line. */
function lineChart({ title, labels, series, fmt, height = 260 }) {
  const all = series.flatMap((s) => s.values).filter((v) => v !== null);
  if (!all.length) return emptyChart(title);
  const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all));
  const [min, max] = [ticks[0], ticks[ticks.length - 1]];
  const plotH = height - PAD.top - PAD.bottom;
  const y = (v) => PAD.top + plotH - ((v - min) / (max - min)) * plotH;
  const band = (W - PAD.left - PAD.right) / labels.length;
  const x = (i) => PAD.left + i * band;
  let svg = frame(height, ticks, y, labels, x, band);
  for (const s of series) {
    let d = '';
    let pen = false;
    s.values.forEach((v, i) => {
      if (v === null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${x(i) + band / 2},${y(v)} `;
      pen = true;
    });
    svg += `<path class="chart__line" d="${d}" stroke="${s.color}" style="color:${s.color}"/>`;
    s.values.forEach((v, i) => {
      if (v === null) return;
      svg += `<circle class="chart__dot" cx="${x(i) + band / 2}" cy="${y(v)}" r="4" fill="${s.color}" data-tip="${esc(`${labels[i]} · ${s.name}: ${fmt(v)}`)}"/>`;
    });
  }
  return wrap(svg, height, title, series, dataTable(labels, series, fmt));
}

/** Horizontal bars sorted by value, for category structure. items: [{ label, value, color }] */
function hBarChart({ title, items, fmt }) {
  const list = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  if (!list.length) return emptyChart(title);
  const total = list.reduce((s, i) => s + i.value, 0);
  const max = list[0].value;
  return h('figure', { class: 'chart' },
    h('figcaption', { class: 'chart__title' }, title),
    h('ul', { class: 'hbars' }, list.map((i) => h('li', { class: 'hbars__row' },
      h('span', { class: 'hbars__label' }, i.label),
      h('span', { class: 'hbars__track' }, h('span', { class: 'hbars__fill', style: `width:${Math.max(1, (i.value / max) * 100)}%;background:${i.color};color:${i.color}` })),
      h('span', { class: 'hbars__value' }, `${fmt(i.value)} · ${Math.round((i.value / total) * 100)}%`)))));
}

function emptyChart(title) {
  return h('figure', { class: 'chart chart--empty' }, h('figcaption', { class: 'chart__title' }, title), h('p', { class: 'muted' }, 'Brak danych do wykresu. Dodaj wpisy, a wykres pojawi się automatycznie.'));
}

/** One tooltip element for all charts, driven by data-tip attributes. */
function installChartTooltip() {
  const tip = h('div', { class: 'chart-tip', role: 'status', 'aria-live': 'polite' });
  document.body.append(tip);
  const show = (target, cx, cy) => {
    tip.textContent = target.getAttribute('data-tip');
    tip.style.left = `${Math.min(cx + 12, window.innerWidth - tip.offsetWidth - 8)}px`;
    tip.style.top = `${cy - 36}px`;
    tip.classList.add('is-visible');
  };
  document.addEventListener('pointermove', (e) => {
    const t = e.target.closest?.('[data-tip]');
    if (t) show(t, e.clientX, e.clientY);
    else tip.classList.remove('is-visible');
  });
}

return { barChart, lineChart, hBarChart, emptyChart, installChartTooltip };
})();

// ---- core/dates.js ----
__modules['core/dates.js'] = (() => {
const MONTH_NAMES = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'];
const MONTH_SHORT = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** Local date as YYYY-MM-DD (not UTC, so late-evening entries keep the right day). */
function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function isValidDate(iso) {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [y, m, d] = iso.split('-').map(Number);
  if (y < 1900 || y > 2200) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isValidMonth(key) {
  return typeof key === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(key);
}

function monthKey(iso) {
  return iso.slice(0, 7);
}

function monthIndex(key) {
  return Number(key.slice(5, 7)) - 1;
}

function monthLabel(key) {
  return `${MONTH_NAMES[monthIndex(key)]} ${key.slice(0, 4)}`;
}

function monthsOfYear(year) {
  return MONTH_NAMES.map((_, i) => `${year}-${pad2(i + 1)}`);
}

function lastDayOfMonth(key) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${key}-${pad2(d)}`;
}

function addMonths(key, delta) {
  const [y, m] = key.split('-').map(Number);
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${pad2((total % 12) + 1)}`;
}

function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function formatDate(iso) {
  if (!isValidDate(iso)) return iso;
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

return { MONTH_NAMES, MONTH_SHORT, pad2, todayISO, isValidDate, isValidMonth, monthKey, monthIndex, monthLabel, monthsOfYear, lastDayOfMonth, addMonths, addDays, formatDate };
})();

// ---- core/model.js ----
__modules['core/model.js'] = (() => {
const { isValidDate, isValidMonth } = __modules['core/dates.js'];
// 2 = sub-categories, 3 = (withdrawn) rotating accounts, 4 = `card` tag on spend entries (paid from a rotating card of Adam / Ada).
// Older files still load; older app versions refuse newer data instead of stripping the new fields.
const SCHEMA_VERSION = 9;
const CARDS = ['Adam', 'Ada'];
const CARD_NONE_LABEL = 'Poza budżetem'; // what the user sees for CARD_NONE
const CARD_NONE = 'none'; // explicitly "not paid with a rotating card" (so the entry is not listed as unexplained)
const DEFAULT_POOL = 200000; // what a rotating account is topped up to every month (grosze)

/** Where the money of a virtual account physically sits. */
const LOCATIONS = {
  oko: 'Wirtualne: część pieniędzy na OKO Adam (odejmuje się od oszczędności)',
  ing: 'Wirtualne: część pieniędzy na Adam ING (już w saldzie ING)',
  own: 'Osobne konto fizyczne (dodaje się do sumy)',
};

/** Physical accounts are separate bank accounts; the others are only a split of money kept on OKO or ING. */
const isPhysical = (account) => account.location === 'own';

/**
 * Places an income can be paid into besides the accounts below: the physical balances entered in "Salda i waluty".
 * A deposit there only records that income was set aside (it lowers "do rozdysponowania"); the balance itself
 * still comes from the bank balance you enter, so nothing is counted twice.
 */
const SPECIAL_TARGETS = {
  '@savings': { name: 'Oszczędności (OKO Adam)', color: '#a3e635' },
  '@ing': { name: 'Adam ING', color: '#60a5fa', saving: false }, // an everyday account in another bank, not savings
  '@zr': { name: 'Żelazna rezerwa (ŻR)', color: '#facc15' },
};
/** Pools that count as money set aside (savings, iron reserve). Adam ING is a normal account in another bank, so it is not one of them. */
const SAVINGS_TARGETS = Object.keys(SPECIAL_TARGETS).filter((id) => SPECIAL_TARGETS[id].saving !== false);
const isSpecialTarget = (id) => Object.hasOwn(SPECIAL_TARGETS, id);

/** Rotating accounts: physical accounts that only receive deposits; their balance is worked out in calc.js (rotatingBalance). */
const ROTATING_TARGETS = {
  '@rot_adam': { name: 'Rotacyjne Adam', color: '#fb7185', card: 'Adam' },
  '@rot_ada': { name: 'Rotacyjne Ada', color: '#c084fc', card: 'Ada' },
};
const isRotatingTarget = (id) => Object.hasOwn(ROTATING_TARGETS, id);

/** Name and color of an account or a special deposit target; removed accounts keep their name with a suffix. */
function targetInfo(state, id) {
  if (isSpecialTarget(id)) return SPECIAL_TARGETS[id];
  if (isRotatingTarget(id)) return ROTATING_TARGETS[id];
  const a = state.accounts.find((x) => x.id === id);
  return a ? { name: a.deleted ? `${a.name} (usunięte)` : a.name, color: a.color } : { name: '?', color: '#94a3b8' };
}

const TX_TYPES = {
  income: 'Przychód',
  deposit: 'Wpłata na konto wirtualne',
  spend: 'Wydatek z konta wirtualnego',
  expense: 'Wydatek stały / poza kontami',
  transfer: 'Przeniesienie między kontami',
};

/** Balance correction: sets an account's balance at the start of a day. Not income, not spending. */
const SET_BALANCE = 'setbalance';
const SET_BALANCE_LABEL = 'Ustawienie salda';

const PEOPLE = ['Adam', 'Ada'];
const CURRENCIES = ['USD', 'EUR'];
const SNAPSHOT_FIELDS = ['ing', 'oko', 'zr', 'usd', 'eur'];
const DEFAULT_THRESHOLD = 20000; // 200 zł

let idCounter = 0;
function newId(prefix) {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

const DEFAULT_ACCOUNTS = [
  ['acc_food', 'Jedzenie', 'own', '#22d3ee'], // a separate physical account
  ['acc_health', 'Zdrowie', 'oko', '#2dd4bf'],
  ['acc_dates', 'Randki', 'oko', '#f472b6'],
  ['acc_car', 'Auto', 'oko', '#fb923c'],
  ['acc_jdg', 'JDG', 'oko', '#4ade80'],
  ['acc_subs', 'Subskrypcje', 'own', '#a78bfa'],
  ['acc_free_adam', 'Wolne środki Adam', 'own', '#60a5fa'],
  ['acc_free_ada', 'Wolne środki Ada', 'own', '#facc15'],
];

// Sub-categories (podkategorie) of accounts and categories: [id, name]
const DEFAULT_SUBS = {
  acc_car: [['sub_car_fuel', 'Paliwo'], ['sub_car_repair', 'Naprawy'], ['sub_car_parts', 'Części'], ['sub_car_insurance', 'Ubezpieczenie']],
  acc_jdg: [['sub_jdg_zus', 'ZUS'], ['sub_jdg_accounting', 'Księgowość']],
  cat_loans: [['sub_loan_adam', 'Rata Adam'], ['sub_loan_ada', 'Rata Ada'], ['sub_loan_medlinker', 'Rata Medlinker'], ['sub_loan_dacia', 'Rata Dacia']],
  cat_media: [['sub_rent', 'Czynsz'], ['sub_power', 'Prąd'], ['sub_play', 'Play']],
};
const DEFAULT_SUB_CHOICE = { acc_car: 'sub_car_fuel' };
const makeSubs = (id) => (DEFAULT_SUBS[id] || []).map(([sid, name]) => ({ id: sid, name }));

// id, name, loan, color, tracksPaid, special
const DEFAULT_CATEGORIES = [
  ['cat_loans', 'Kredyty', true, '#f43f5e', true, null],
  ['cat_media', 'Media', false, '#38bdf8', true, null],
  ['cat_overpay', 'Nadpłata', false, '#fdba74', false, null],
  ['cat_outside', 'Poza budżetem', false, '#94a3b8', false, 'outside'],
];
const makeCategory = ([id, name, loan, color, track, special]) => ({
  id, name, loan, color, limit: 0, archived: false, track, special, subs: makeSubs(id), defaultSub: DEFAULT_SUB_CHOICE[id] || null,
});

/** Colors offered for accounts and categories (bright enough on both the dark and the light theme). */
const PALETTE = [
  '#22d3ee', '#38bdf8', '#60a5fa', '#818cf8', '#a78bfa', '#c084fc', '#e879f9', '#f472b6',
  '#fb7185', '#f43f5e', '#fb923c', '#fdba74', '#facc15', '#a3e635', '#2dd4bf', '#94a3b8',
];
const ACCOUNT_COLORS = PALETTE;
const HEX_RE = /^#[0-9a-f]{6}$/i;
const ICON_KEY_RE = /^[a-z0-9_-]{1,40}$/;

function createDefaultState() {
  return {
    version: SCHEMA_VERSION,
    savedAt: null,
    accounts: DEFAULT_ACCOUNTS.map(([id, name, location, color]) => ({
      id, name, location, color, opening: 0, threshold: DEFAULT_THRESHOLD, archived: false, deleted: false,
      subs: makeSubs(id), defaultSub: DEFAULT_SUB_CHOICE[id] || null,
    })),
    categories: DEFAULT_CATEGORIES.map(makeCategory),
    paid: {},
    transactions: [],
    recurring: [],
    snapshots: [],
    fx: {
      USD: { mode: 'auto', manual: null, fetched: null, fetchedDate: null },
      EUR: { mode: 'auto', manual: null, fetched: null, fetchedDate: null },
    },
    settings: { migrations: { ownAccounts: true, subcategories: true, subsRepair: true, rotating: true, rotatingRemoved: true }, rotatingPool: { Adam: DEFAULT_POOL, Ada: DEFAULT_POOL }, reportDay: 10 },
  };
}

// ---------- validation helpers ----------

const isInt = (v) => Number.isSafeInteger(v);
const isIntOrNull = (v) => v === null || isInt(v);
const isRateOrNull = (v) => v === null || (typeof v === 'number' && v > 0 && v < 1000);
const isNonEmptyString = (v, max = 60) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

function fail(msg) {
  throw new Error(msg);
}

/** Validates a single transaction against the state's accounts/categories. Returns an error message or null. */
function validateTransaction(tx, state) {
  if (!tx || typeof tx !== 'object') return 'Nieprawidłowy wpis.';
  if (!Object.hasOwn(TX_TYPES, tx.type) && tx.type !== SET_BALANCE) return 'Wybierz rodzaj wpisu.';
  if (!isValidDate(tx.date)) return 'Podaj prawidłową datę.';
  if (typeof tx.note !== 'string' || tx.note.length > 200) return 'Opis może mieć maks. 200 znaków.';
  if (tx.by !== undefined && tx.by !== null && !PEOPLE.includes(tx.by)) return 'Nieprawidłowa osoba.';
  const accountIds = new Set(state.accounts.map((a) => a.id));
  const withTargets = new Set(accountIds);
  for (const id of [...Object.keys(SPECIAL_TARGETS), ...Object.keys(ROTATING_TARGETS)]) withTargets.add(id);
  if (tx.type === 'deposit' || tx.type === 'spend') for (const id of withTargets) accountIds.add(id);
  if (tx.type === SET_BALANCE) {
    if (!isInt(tx.amount) || Math.abs(tx.amount) > 1e13) return 'Saldo jest nieprawidłowe.';
    return accountIds.has(tx.accountId) || Object.hasOwn(ROTATING_TARGETS, tx.accountId) ? null : 'Wybierz konto wirtualne.';
  }
  if (!isInt(tx.amount) || tx.amount <= 0) return 'Kwota musi być większa od zera.';
  const categoryIds = new Set(state.categories.map((c) => c.id));
  if (tx.subId !== undefined && tx.subId !== null) {
    const parent = tx.type === 'spend' ? state.accounts.find((a) => a.id === tx.accountId) : tx.type === 'expense' ? state.categories.find((c) => c.id === tx.categoryId) : null;
    if (!parent || !(parent.subs || []).some((x) => x.id === tx.subId)) return 'Nieprawidłowa podkategoria.';
  }
  switch (tx.type) {
    case 'income':
      if (!PEOPLE.includes(tx.person)) return 'Wybierz, czyj to przychód.';
      break;
    case 'deposit':
    case 'spend':
      if (!accountIds.has(tx.accountId)) return 'Wybierz konto wirtualne.';
      break;
    case 'expense':
      if (!categoryIds.has(tx.categoryId)) return 'Wybierz kategorię wydatku.';
      break;
    case 'transfer':
      // A transfer may start or end at any account, the savings / ING / ŻR pools and the rotating accounts.
      if (!withTargets.has(tx.accountId)) return 'Wybierz konto, z którego przenosisz.';
      if (!withTargets.has(tx.toAccountId)) return 'Wybierz konto docelowe.';
      if (tx.accountId === tx.toAccountId) return 'Konto źródłowe i docelowe muszą być różne.';
      if (isSpecialTarget(tx.accountId) && isSpecialTarget(tx.toAccountId)) return 'Przeniesienie między oszczędnościami, ING i ŻR niczego nie zmienia w wpisach – ich salda wpisujesz w „Ustaw salda”.';
      break;
    default:
      return 'Nieznany rodzaj wpisu.';
  }
  return null;
}

/** Extra rules for entries typed by the user (not applied when loading old data): "Poza budżetem" needs a description. */
function entryProblem(tx, state) {
  const base = validateTransaction(tx, state);
  if (base) return base;
  if (tx.type === 'spend' && (isSpecialTarget(tx.accountId) || isRotatingTarget(tx.accountId)) && !String(tx.note || '').trim()) return 'Przy wydatku z oszczędności, ING, ŻR lub konta rotacyjnego opis jest obowiązkowy.';
  const cat = tx.type === 'expense' ? state.categories.find((c) => c.id === tx.categoryId) : null;
  if ((cat?.special === 'outside' || tx.card === CARD_NONE) && !String(tx.note || '').trim()) return 'Przy wydatku poza budżetem opis jest obowiązkowy.';
  return null;
}

/** Keeps only the fields relevant for the transaction type, so stale ids never leak into calculations. */
function cleanTransaction(tx) {
  const base = { id: tx.id, type: tx.type, date: tx.date, amount: tx.amount, note: (tx.note || '').trim() };
  if (PEOPLE.includes(tx.by)) base.by = tx.by; // who added the entry
  if (isInt(tx.at) && tx.at > 0) base.at = tx.at; // when (ms since 1970), for the "latest entries" list
  if (tx.type === 'income') return { ...base, person: tx.person };
  // Pools (savings / ING / ŻR) and rotating accounts have no sub-categories and are never paid "with a card".
  const pool = tx.type === 'spend' && (isSpecialTarget(tx.accountId) || isRotatingTarget(tx.accountId));
  const subId = !pool && typeof tx.subId === 'string' && tx.subId ? { subId: tx.subId } : {};
  // `card`: the spend (or an "Poza budżetem" expense) was paid with the rotating card of Adam / Ada (the balance of the virtual account changes as usual).
  const card = !pool && (tx.type === 'spend' || tx.type === 'expense') && (CARDS.includes(tx.card) || tx.card === CARD_NONE) ? { card: tx.card } : {};
  if (tx.type === 'spend') return { ...base, accountId: tx.accountId, ...subId, ...card };
  if (tx.type === 'deposit' || tx.type === SET_BALANCE) return { ...base, accountId: tx.accountId };
  if (tx.type === 'expense') return { ...base, categoryId: tx.categoryId, ...subId, ...card };
  return { ...base, accountId: tx.accountId, toAccountId: tx.toAccountId };
}

/**
 * Validates and normalizes data loaded from a file, localStorage or an import.
 * Throws an Error with a user-readable Polish message on invalid input.
 */
function normalizeState(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Plik nie zawiera danych budżetu.');
  if (![1, 2, 3, 4, 5, 6, 7, 8, SCHEMA_VERSION].includes(input.version)) fail(`Nieobsługiwana wersja danych (${String(input.version)}).`);
  const s = createDefaultState();

  if (!Array.isArray(input.accounts)) fail('Brak listy kont.');
  // Version 3 had rotating accounts; they are gone. An unused one is dropped (once), one with entries stays as a plain account.
  const dropRotating = !input.settings?.migrations?.rotatingRemoved;
  const used = new Set([...(input.transactions || []).flatMap((t) => [t?.accountId, t?.toAccountId]), ...(Array.isArray(input.recurring) ? input.recurring.map((r) => r?.accountId) : [])]);
  const cardOf = new Map(input.accounts.filter((a) => a?.rotating === true).map((a) => [a.id, /\bada\b/i.test(a.name) ? 'Ada' : /\badam\b/i.test(a.name) || a.id === 'acc_rot_adam' ? 'Adam' : null]));
  s.accounts = input.accounts.filter((a) => !(dropRotating && a?.rotating === true && !used.has(a.id) && a.opening === 0)).map((a, i) => {
    if (!a || !isNonEmptyString(a.id) || !isNonEmptyString(a.name)) fail(`Konto #${i + 1} jest nieprawidłowe.`);
    if (!Object.hasOwn(LOCATIONS, a.location)) fail(`Konto „${a.name}” ma nieprawidłową lokalizację.`);
    if (!isInt(a.opening) || !isInt(a.threshold) || a.threshold < 0) fail(`Konto „${a.name}” ma nieprawidłowe kwoty.`);
    return {
      id: a.id, name: a.name.trim(), location: a.location,
      color: typeof a.color === 'string' && /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : ACCOUNT_COLORS[i % ACCOUNT_COLORS.length],
      opening: a.opening, threshold: a.threshold, archived: a.archived === true, deleted: a.deleted === true,
      ...(a.hidden === true ? { hidden: true } : {}), // hidden on the home screen only; still counted everywhere
      ...normalizeSubs(a),
      ...(isInt(a.order) ? { order: a.order } : {}),
      ...(typeof a.icon === 'string' && ICON_KEY_RE.test(a.icon) ? { icon: a.icon } : {}),
    };
  });
  if (!Array.isArray(input.categories)) fail('Brak listy kategorii.');
  s.categories = input.categories.map((c, i) => {
    if (!c || !isNonEmptyString(c.id) || !isNonEmptyString(c.name)) fail(`Kategoria #${i + 1} jest nieprawidłowa.`);
    return {
      id: c.id, name: c.name.trim(), loan: c.loan === true, archived: c.archived === true,
      color: typeof c.color === 'string' && HEX_RE.test(c.color) ? c.color : PALETTE[(i + 3) % PALETTE.length],
      limit: isInt(c.limit) && c.limit > 0 ? c.limit : 0, // monthly limit in grosze, 0 = none
      track: c.track !== false, // whether "paid / not paid" is tracked for it every month
      special: c.special === 'outside' || c.id === 'cat_outside' ? 'outside' : null,
      ...normalizeSubs(c),
      ...(isInt(c.order) ? { order: c.order } : {}),
      ...(typeof c.icon === 'string' && ICON_KEY_RE.test(c.icon) ? { icon: c.icon } : {}),
    };
  });
  s.accounts = sortByOrder(s.accounts);
  s.categories = sortByOrder(s.categories);
  const ids = [...s.accounts.map((a) => a.id), ...s.categories.map((c) => c.id)];
  if (new Set(ids).size !== ids.length) fail('Zduplikowane identyfikatory kont lub kategorii.');

  if (!Array.isArray(input.transactions)) fail('Brak listy wpisów.');
  const txIds = new Set();
  s.transactions = input.transactions.map((t, i) => {
    const tx = { note: '', ...t };
    if (tx.type === 'spend' && !tx.card && cardOf.get(tx.via)) tx.card = cardOf.get(tx.via); // refills of version 3 become tagged spends
    if (!isNonEmptyString(tx.id, 100) || txIds.has(tx.id)) fail(`Wpis #${i + 1} ma nieprawidłowy identyfikator.`);
    txIds.add(tx.id);
    const err = validateTransaction(tx, s);
    if (err) fail(`Wpis #${i + 1} (${String(tx.date)}): ${err}`);
    return cleanTransaction(tx);
  });

  s.recurring = normalizeRecurring(input.recurring, s);
  s.paid = normalizePaid(input.paid);

  if (!Array.isArray(input.snapshots)) fail('Brak listy sald.');
  const months = new Set();
  s.snapshots = input.snapshots.map((sn, i) => {
    if (!sn || !isValidMonth(sn.month) || months.has(sn.month)) fail(`Saldo #${i + 1} ma nieprawidłowy miesiąc.`);
    months.add(sn.month);
    for (const f of SNAPSHOT_FIELDS) {
      if (!isIntOrNull(sn[f] ?? null)) fail(`Saldo ${sn.month}: pole ${f} jest nieprawidłowe.`);
    }
    for (const f of ['zr', 'usd', 'eur']) if ((sn[f] ?? 0) < 0) fail(`Saldo ${sn.month}: gotówka nie może być ujemna.`);
    if (!isRateOrNull(sn.usdRate ?? null) || !isRateOrNull(sn.eurRate ?? null)) fail(`Saldo ${sn.month}: nieprawidłowy kurs.`);
    return {
      month: sn.month, ing: sn.ing ?? null, oko: sn.oko ?? null, zr: sn.zr ?? null,
      usd: sn.usd ?? null, eur: sn.eur ?? null, usdRate: sn.usdRate ?? null, eurRate: sn.eurRate ?? null,
      ...(Number.isSafeInteger(sn.at) && sn.at > 0 ? { at: sn.at } : {}), // when the balances were typed (ms): later transfers adjust OKO / ING / ŻR
    };
  }).sort((a, b) => a.month.localeCompare(b.month));

  if (input.fx && typeof input.fx === 'object') {
    for (const cur of CURRENCIES) {
      const f = input.fx[cur];
      if (!f) continue;
      if (!['auto', 'manual'].includes(f.mode)) fail(`Nieprawidłowy tryb kursu ${cur}.`);
      if (!isRateOrNull(f.manual ?? null) || !isRateOrNull(f.fetched ?? null)) fail(`Nieprawidłowy kurs ${cur}.`);
      s.fx[cur] = {
        mode: f.mode, manual: f.manual ?? null, fetched: f.fetched ?? null,
        fetchedDate: isValidDate(f.fetchedDate) ? f.fetchedDate : null,
      };
    }
  }
  s.settings = migrate(s, input.settings);
  s.savedAt = typeof input.savedAt === 'string' ? input.savedAt : null;
  return s;
}

function normalizeSubs(parent) {
  const seen = new Set();
  const subs = (Array.isArray(parent.subs) ? parent.subs : []).filter((x) => x && isNonEmptyString(x.id, 100) && isNonEmptyString(x.name, 40) && !seen.has(x.id) && seen.add(x.id))
    .map((x) => ({ id: x.id, name: x.name.trim() }));
  return { subs, defaultSub: subs.some((x) => x.id === parent.defaultSub) ? parent.defaultSub : null };
}

/** Items carry an `order` number once the user rearranged them; sorting by it keeps the order after merging devices. */
function sortByOrder(list) {
  return list.map((x, i) => [x, i]).sort(([a, i], [b, j]) => (a.order ?? i) - (b.order ?? j) || i - j).map(([x]) => x);
}

/** "Paid" marks: { 'YYYY-MM|categoryId|subId?': true } */
function normalizePaid(input) {
  const out = {};
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    for (const [k, v] of Object.entries(input)) if (v === true && /^\d{4}-\d{2}\|/.test(k) && k.length < 220) out[k] = true;
  }
  return out;
}

/**
 * One-time fixes of older data, remembered in settings.migrations so they never run twice
 * (and never undo a change the user made later).
 * ownAccounts: Żarcie, Subskrypcje and both "Wolne środki" are separate physical accounts, not parts of OKO.
 */
function migrate(state, settings) {
  const done = settings && typeof settings.migrations === 'object' && settings.migrations ? { ...settings.migrations } : {};
  if (!done.ownAccounts) {
    for (const a of state.accounts) {
      if (['acc_food', 'acc_subs', 'acc_free_adam', 'acc_free_ada'].includes(a.id) && a.location !== 'own') a.location = 'own';
    }
    done.ownAccounts = true;
  }
  if (!done.subcategories) {
    migrateSubcategories(state);
    done.subcategories = true;
  }
  done.rotating = true; // the rotating accounts of version 3 were withdrawn, never add them again
  done.rotatingRemoved = true;
  if (!done.subsRepair) {
    // An older app version that did not know sub-categories may have saved the data without them: put the defaults back once.
    for (const id of Object.keys(DEFAULT_SUBS)) {
      const parent = state.accounts.find((a) => a.id === id) || state.categories.find((c) => c.id === id);
      if (parent && !parent.subs.length) Object.assign(parent, { subs: makeSubs(id), defaultSub: DEFAULT_SUB_CHOICE[id] || null });
    }
    done.subsRepair = true;
  }
  const pool = settings && typeof settings.rotatingPool === 'object' && settings.rotatingPool ? settings.rotatingPool : {};
  const rotatingPool = Object.fromEntries(CARDS.map((c) => [c, isInt(pool[c]) && pool[c] >= 0 ? pool[c] : DEFAULT_POOL]));
  const reportDay = Number.isInteger(settings?.reportDay) && settings.reportDay >= 1 && settings.reportDay <= 28 ? settings.reportDay : 10;
  return { migrations: done, rotatingPool, reportDay };
}

/**
 * Sub-categories: the old flat fixed expenses become sub-categories of "Kredyty" and "Media", ZUS and księgowość become
 * sub-categories of the new account "JDG", "Żarcie" is renamed "Jedzenie", "Poza budżetem" becomes a special item.
 * Nothing is lost: entries are re-pointed, and an old ZUS/księgowość expense becomes a deposit + spend pair on JDG
 * (same amount, same day), so "do rozdysponowania" stays exactly as it was.
 */
function migrateSubcategories(state) {
  const food = state.accounts.find((a) => a.id === 'acc_food');
  if (food && food.name === 'Żarcie') food.name = 'Jedzenie';
  const car = state.accounts.find((a) => a.id === 'acc_car');
  if (car && !car.subs.length) Object.assign(car, { subs: makeSubs('acc_car'), defaultSub: DEFAULT_SUB_CHOICE.acc_car });
  let jdg = state.accounts.find((a) => a.id === 'acc_jdg');
  const jdgNeeded = state.categories.some((c) => ['cat_zus', 'cat_accounting'].includes(c.id));
  if (!jdg && (jdgNeeded || !state.accounts.some((a) => !a.deleted && a.name.toLowerCase() === 'jdg'))) {
    const clash = state.accounts.some((a) => a.name.toLowerCase() === 'jdg');
    jdg = { id: 'acc_jdg', name: clash ? 'JDG (firma)' : 'JDG', location: 'oko', color: '#4ade80', opening: 0, threshold: DEFAULT_THRESHOLD, archived: false, deleted: false, subs: makeSubs('acc_jdg'), defaultSub: null };
    const at = state.accounts.findIndex((a) => a.id === 'acc_car');
    state.accounts.splice(at >= 0 ? at + 1 : state.accounts.length, 0, jdg);
  }
  const groups = { cat_loans: ['Kredyty', true, '#f43f5e'], cat_media: ['Media', false, '#38bdf8'] };
  const MAP = {
    cat_loan_adam: ['cat_loans', 'sub_loan_adam'], cat_loan_ada: ['cat_loans', 'sub_loan_ada'], cat_loan_medlinker: ['cat_loans', 'sub_loan_medlinker'], cat_loan_dacia: ['cat_loans', 'sub_loan_dacia'],
    cat_rent: ['cat_media', 'sub_rent'], cat_power: ['cat_media', 'sub_power'], cat_play: ['cat_media', 'sub_play'],
  };
  const old = state.categories.filter((c) => Object.hasOwn(MAP, c.id));
  for (const gid of Object.keys(groups)) {
    if (!old.some((c) => MAP[c.id][0] === gid) || state.categories.some((c) => c.id === gid)) continue;
    const [name, loan, color] = groups[gid];
    const limit = old.filter((c) => MAP[c.id][0] === gid).reduce((sum, c) => sum + c.limit, 0);
    const at = state.categories.findIndex((c) => old.includes(c) && MAP[c.id][0] === gid);
    state.categories.splice(at, 0, { ...makeCategory([gid, name, loan, color, true, null]), limit });
  }
  const repoint = (t) => {
    const m = MAP[t.categoryId];
    if (m && t.type === 'expense') { t.categoryId = m[0]; t.subId = m[1]; }
  };
  state.transactions.forEach(repoint);
  state.recurring.forEach(repoint);
  const jdgSub = { cat_zus: 'sub_jdg_zus', cat_accounting: 'sub_jdg_accounting' };
  if (jdg) {
    const extra = [];
    for (const t of state.transactions) {
      if (t.type !== 'expense' || !Object.hasOwn(jdgSub, t.categoryId)) continue;
      const amount = t.amount;
      extra.push({ id: `${t.id}~dep`, type: 'deposit', date: t.date, amount, note: '', accountId: jdg.id, ...(t.by ? { by: t.by } : {}), ...(t.at ? { at: t.at } : {}) });
      Object.assign(t, { type: 'spend', accountId: jdg.id, subId: jdgSub[t.categoryId] });
      delete t.categoryId;
    }
    state.transactions.push(...extra);
    for (const r of state.recurring) {
      if (r.type === 'expense' && Object.hasOwn(jdgSub, r.categoryId)) { Object.assign(r, { type: 'spend', accountId: jdg.id, subId: jdgSub[r.categoryId] }); delete r.categoryId; }
    }
  }
  const gone = new Set([...old.map((c) => c.id), ...Object.keys(jdgSub)]);
  state.categories = state.categories.filter((c) => !gone.has(c.id) || (!jdg && Object.hasOwn(jdgSub, c.id)));
  for (const c of state.categories) if (c.id === 'cat_overpay') c.track = false;
  if (!state.categories.some((c) => c.id === 'cat_outside')) state.categories.push(makeCategory(DEFAULT_CATEGORIES[3]));
}

/** Standing monthly entries. Broken items are dropped instead of failing the whole file. */
function normalizeRecurring(list, state) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const r of list) {
    if (!r || !isNonEmptyString(r.id, 100) || seen.has(r.id)) continue;
    const tx = { id: 'x', date: '2000-01-01', note: r.note || '', ...r, type: r.type };
    if (!['expense', 'spend', 'deposit', 'income'].includes(r.type) || validateTransaction(tx, state)) continue;
    if (!isInt(r.day) || r.day < 1 || r.day > 28 || !isValidMonth(r.lastMonth)) continue;
    seen.add(r.id);
    const clean = cleanTransaction({ ...tx, date: '2000-01-01' });
    delete clean.date;
    delete clean.at;
    out.push({ ...clean, id: r.id, day: r.day, lastMonth: r.lastMonth, active: r.active !== false });
  }
  return out;
}

// ---------- accounts & categories ----------

function validateAccountInput({ name, location, threshold, opening }, state, ignoreId = null) {
  if (!isNonEmptyString(name, 40)) return 'Nazwa konta jest wymagana (maks. 40 znaków).';
  const clash = state.accounts.some((a) => !a.deleted && a.id !== ignoreId && a.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (clash) return 'Konto o tej nazwie już istnieje.';
  if (!Object.hasOwn(LOCATIONS, location)) return 'Wybierz, gdzie leżą pieniądze tego konta.';
  if (!isInt(threshold) || threshold < 0) return 'Próg ostrzeżenia musi być liczbą nieujemną.';
  if (!isInt(opening)) return 'Saldo początkowe jest nieprawidłowe.';
  return null;
}

function validateCategoryInput({ name }, state, ignoreId = null) {
  if (!isNonEmptyString(name, 40)) return 'Nazwa kategorii jest wymagana (maks. 40 znaków).';
  const clash = state.categories.some((c) => c.id !== ignoreId && c.name.trim().toLowerCase() === name.trim().toLowerCase());
  return clash ? 'Kategoria o tej nazwie już istnieje.' : null;
}

function accountUsage(state, accountId) {
  return state.transactions.filter((t) => t.accountId === accountId || t.toAccountId === accountId).length;
}

function categoryUsage(state, categoryId) {
  return state.transactions.filter((t) => t.categoryId === categoryId).length;
}

/**
 * Removing an account with history would silently change past balances,
 * so it is only allowed when nothing references it. Otherwise archive it.
 */
function canDeleteAccount(state, accountId) {
  const acc = state.accounts.find((a) => a.id === accountId);
  return Boolean(acc) && accountUsage(state, accountId) === 0 && acc.opening === 0;
}

function canDeleteCategory(state, categoryId) {
  const cat = state.categories.find((c) => c.id === categoryId);
  if (cat?.special) return false; // "Poza budżetem" is needed by the card reports and its own tile
  return categoryUsage(state, categoryId) === 0 && !state.recurring.some((r) => r.categoryId === categoryId);
}

/** First palette color not used by any account or category yet (so every item stands out). */
function nextColor(state) {
  const used = new Set([...state.accounts, ...state.categories].map((x) => x.color));
  return PALETTE.find((c) => !used.has(c)) || PALETTE[(state.accounts.length + state.categories.length) % PALETTE.length];
}
const nextAccountColor = nextColor;

return { SCHEMA_VERSION, CARDS, CARD_NONE_LABEL, CARD_NONE, DEFAULT_POOL, LOCATIONS, isPhysical, SPECIAL_TARGETS, SAVINGS_TARGETS, isSpecialTarget, ROTATING_TARGETS, isRotatingTarget, targetInfo, TX_TYPES, SET_BALANCE, SET_BALANCE_LABEL, PEOPLE, CURRENCIES, SNAPSHOT_FIELDS, DEFAULT_THRESHOLD, newId, PALETTE, ACCOUNT_COLORS, createDefaultState, validateTransaction, entryProblem, cleanTransaction, normalizeState, sortByOrder, validateAccountInput, validateCategoryInput, accountUsage, categoryUsage, canDeleteAccount, canDeleteCategory, nextColor, nextAccountColor };
})();

// ---- core/recurring.js ----
__modules['core/recurring.js'] = (() => {
const { monthKey, addMonths } = __modules['core/dates.js'];
const { validateTransaction, cleanTransaction } = __modules['core/model.js'];
// Standing monthly entries ("powtarzaj co miesiąc"). A recurring item is created together with its first entry;
// afterwards the app adds one entry per month on the chosen day (1–28). The entry id is derived from the item
// and the month, so two phones creating the same entry produce one entry after syncing.

const MAX_CATCH_UP = 12;

const recurringTxId = (recurringId, month) => `${recurringId}@${month}`;

/** Recurring item that repeats `tx` every month (the first entry, dated `tx.date`, is already saved). */
function makeRecurring(tx, id) {
  const { id: _txId, date, at: _at, ...rest } = cleanTransaction(tx);
  return { ...rest, id, day: Math.min(28, Number(date.slice(8, 10))), lastMonth: monthKey(date), active: true };
}

/** Entries that should exist by `today` but were not created yet, plus the items to advance. */
function dueRecurring(state, today, nowMs = Date.now()) {
  const thisMonth = monthKey(today);
  const day = Number(today.slice(8, 10));
  const existing = new Set(state.transactions.map((t) => t.id));
  const txs = [];
  const advance = new Map(); // recurring id -> { lastMonth, active }
  for (const r of state.recurring) {
    if (!r.active) continue;
    let last = r.lastMonth;
    let active = true;
    for (let i = 0; i < MAX_CATCH_UP; i += 1) {
      const next = addMonths(last, 1);
      if (next > thisMonth || (next === thisMonth && r.day > day)) break;
      last = next;
      const date = `${next}-${String(r.day).padStart(2, '0')}`;
      const { id: _id, day: _d, lastMonth: _l, active: _a, ...fields } = r;
      const tx = cleanTransaction({ ...fields, id: recurringTxId(r.id, next), date, at: nowMs });
      if (validateTransaction(tx, state)) { active = false; break; } // account/category was removed
      if (!existing.has(tx.id)) txs.push(tx);
    }
    // Skipped far-behind months: jump to the latest month so catch-up never floods the list.
    if (last !== r.lastMonth || !active) advance.set(r.id, { lastMonth: last, active });
  }
  return { txs, advance };
}

/** Applies `dueRecurring` to a state draft. Returns how many entries were added. */
function applyRecurring(state, today, nowMs = Date.now()) {
  const { txs, advance } = dueRecurring(state, today, nowMs);
  state.transactions.push(...txs);
  for (const r of state.recurring) {
    const a = advance.get(r.id);
    if (a) Object.assign(r, a);
  }
  return txs.length;
}

function describeRecurring(state, r) {
  const name = (list, id) => state[list].find((x) => x.id === id)?.name ?? '?';
  const subName = (list, id) => { const n = r.subId ? state[list].find((x) => x.id === id)?.subs?.find((x) => x.id === r.subId)?.name : null; return n ? ` › ${n}` : ''; };
  if (r.type === 'expense') return `${name('categories', r.categoryId)}${subName('categories', r.categoryId)}`;
  if (r.type === 'income') return `Przychód ${r.person}`;
  return `${r.type === 'deposit' ? 'Wpłata → ' : ''}${name('accounts', r.accountId)}${r.type === 'spend' ? subName('accounts', r.accountId) : ''}`;
}

return { recurringTxId, makeRecurring, dueRecurring, applyRecurring, describeRecurring };
})();

// ---- ui/icons-custom.js ----
__modules['ui/icons-custom.js'] = (() => {
// Generated by `node tools/import-icons.mjs` from the SVG files in src/icons/. Do not edit by hand.
const CUSTOM_ICONS = {
  "ada": {
    "label": "Ada",
    "svg": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" stroke=\"none\" aria-hidden=\"true\" focusable=\"false\"><path fill=\"currentColor\" d=\"M14.232 15.027c.629.15.955.879.648 1.448c-.09.167-.366.45-.471.548c-1.396 1.296-3.422 1.296-4.818 0c-.229-.213-.488-.473-.564-.791a1.01 1.01 0 0 1 .286-.959a1.01 1.01 0 0 1 1.211-.125c.2.124.255.244.431.406c.342.318.797.501 1.266.425c.312-.051.595-.212.824-.425c.37-.343.617-.662 1.187-.527m1.743-4.963l.418.216c.985.72.742 2.274-.418 2.656l-.475.077l-.475-.077l-.418-.216c-.985-.72-.742-2.274.418-2.656l.475-.077Zm-7 0l.418.216c.985.72.742 2.274-.418 2.656l-.475.077l-.475-.077l-.418-.216c-.985-.72-.742-2.274.418-2.656l.475-.077Zm3.805-8.035c1.747.135 3.445.737 4.888 1.731c5.51 3.795 5.807 11.855.587 16.043a10 10 0 0 1-3.237 1.734a10.02 10.02 0 0 1-8.686-1.296C.822 16.445.525 8.385 5.745 4.197a10 10 0 0 1 3.237-1.734a10.1 10.1 0 0 1 3.798-.434m2.189 2.541c.032.404.063.498-.005.915a3.03 3.03 0 0 1-2.016 2.365a3.03 3.03 0 0 1-2.598-.341c-.238-.157-.483-.353-.596-.625c-.291-.697.302-1.473 1.052-1.376c.322.042.495.266.77.395a1.01 1.01 0 0 0 1.31-.445a1 1 0 0 0 0-.916c-.305-.589-.935-.562-1.512-.517a8 8 0 0 0-4.377 1.733C2.235 9.58 3.356 17.155 9.024 19.428a8.06 8.06 0 0 0 4.215.476c6.049-.938 8.836-8.131 5.003-12.907c-.879-1.096-1.997-1.865-3.273-2.427\"/></svg>"
  },
  "jdg": {
    "label": "JDG",
    "svg": "<svg viewBox=\"0 0 512 512\" fill=\"currentColor\" stroke=\"none\" aria-hidden=\"true\" focusable=\"false\"><g><polygon points=\"0,129.602 0,237.078 207.336,285.867 207.336,254.938 303.336,254.938 303.336,285.867 512,236.766 \r\n\t\t512,129.602 \t\"/><polygon points=\"303.336,382.938 207.336,382.938 207.336,318.586 0,269.805 0,505.602 512,505.602 512,269.492 \r\n\t\t303.336,318.586 \t\"/><rect x=\"231.336\" y=\"278.938\" width=\"48\" height=\"80\"/><path d=\"M180.398,56.805c0.008-2.062,0.774-3.726,2.11-5.102c1.375-1.336,3.039-2.094,5.094-2.11h136.797\r\n\t\tc2.054,0.016,3.719,0.774,5.094,2.11c1.336,1.375,2.094,3.039,2.11,5.102v36h43.195v-36c0.008-13.851-5.672-26.586-14.766-35.649\r\n\t\tc-9.046-9.078-21.781-14.766-35.633-14.758H187.602c-13.851-0.008-26.586,5.68-35.641,14.758\r\n\t\tc-9.086,9.063-14.774,21.798-14.758,35.649v36h43.195V56.805z\"/></g></svg>"
  },
  "jedzenie-agd": {
    "label": "Jedzenie AGD",
    "svg": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" stroke=\"none\" aria-hidden=\"true\" focusable=\"false\"><path fill=\"currentColor\" d=\"M20.614 7.2c-.002-.003-.072-.071-.087-.2a37 37 0 0 0-.568-4.08a.66.66 0 0 0-.575-.516l-1.96-.236s-.022-.003-.052 0a.413.413 0 0 0-.413.412v.68c.007.033-.035.015-.041.018A27.5 27.5 0 0 0 12.972.293A1.74 1.74 0 0 0 12.003 0c-.592-.002-.953.293-.97.293C4.278 4.47.56 11.243.417 11.615c-.18.38.032.83.44.934l1.946.374a.67.67 0 0 1 .486.57c.016.343.384 8.015.846 10.005c.007.061.174.499.648.499h.014a250 250 0 0 1 3.396-.063a.22.22 0 0 0 .218-.219c0-.18-.028-.06-.231-3.956a.41.41 0 0 0-.203-.323a2.1 2.1 0 0 1-1.02-1.695c-.227-5.894.011-8.233-.008-8.233c.012-.528.81-.512.783.046c-.11 1.809-.09 3.621-.07 5.432c.01.62.94.603.929-.017c-.035-1.904-.025-3.834.073-5.461c.006-.509.794-.53.782.046c-.106 1.799-.093 3.601-.07 5.402c.01.62.939.605.93-.015c.01.011-.085-2.834.072-5.434c.012-.528.783-.52.783.046c-.152 2.69-.08 5.386 0 8.077a2.1 2.1 0 0 1-.91 1.731a.4.4 0 0 0-.174.305s-.047.403.13 2.357c.054.572.116 1.142.177 1.713a.206.206 0 0 0 .206.18a469 469 0 0 1 4.056.009a.206.206 0 0 0 .206-.182c.256-2.342.316-3.658.316-3.658a.23.23 0 0 0-.207-.225l-1.341-.185a.47.47 0 0 1-.401-.535c.536-7.81 3.109-10.44 3.109-10.44a1 1 0 0 1 .125-.103a.413.413 0 0 1 .627.184a.8.8 0 0 1 .033.188c.222 2.454.113 6.63-.024 9.888c-.117 2.765-.258 4.936-.258 4.936a.16.16 0 0 0 .16.16q1.115.02 2.228.047a.67.67 0 0 0 .649-.498c.46-1.99.825-9.663.845-10.007a.665.665 0 0 1 .486-.568l1.946-.375a.67.67 0 0 0 .44-.934c-.035-.096-.917-1.852-2.97-4.418\"/></svg>"
  },
  "kredyty": {
    "label": "Kredyty",
    "svg": "<svg viewBox=\"0 0 512 512\" fill=\"currentColor\" stroke=\"none\" aria-hidden=\"true\" focusable=\"false\"><g><path d=\"M162.969,480.609c-0.688-0.703-1.406-1.313-2.094-1.828c-0.719-0.5-1.75-1.125-3.094-1.813\r\n\t\tc5.641-3.141,8.469-7.969,8.469-14.5c0-2.875-0.5-5.469-1.5-7.781s-2.406-4.281-4.219-5.906c-1.828-1.625-4.063-2.891-6.688-3.781\r\n\t\tc-2.625-0.906-5.531-1.344-8.719-1.344h-27.469V512h28.625c3.188,0,6.094-0.469,8.688-1.391s4.781-2.234,6.625-3.938\r\n\t\tc1.813-1.703,3.203-3.734,4.156-6.141c0.969-2.406,1.453-5.109,1.453-8.125c0-2.422-0.328-4.594-1.016-6.516\r\n\t\tC165.516,483.969,164.438,482.219,162.969,480.609z M131,455.563h13.063c2.75,0,4.906,0.688,6.484,2.094\r\n\t\tc1.563,1.406,2.359,3.344,2.359,5.766c0,2.438-0.797,4.359-2.359,5.766c-1.578,1.406-3.734,2.109-6.484,2.109H131V455.563z\r\n\t\t M151.453,497.844c-1.609,1.5-3.766,2.25-6.516,2.25H131v-16.797h13.938c2.75,0,4.906,0.734,6.516,2.203s2.391,3.531,2.391,6.156\r\n\t\tS153.063,496.344,151.453,497.844z\"/><path d=\"M207.813,443.656L182.938,512h13.922L201,499.906h24.281L229.313,512h13.906l-24.953-68.344H207.813z\r\n\t\t M204.734,488.672l8.641-24.859l8.344,24.859H204.734z\"/><polygon points=\"300.25,485.5 273.188,443.656 261.281,443.656 261.281,512 274.625,512 274.625,470.047 301.688,512 \r\n\t\t313.594,512 313.594,443.656 300.25,443.656 \t\"/><polygon points=\"392.703,443.656 376.469,443.656 352.375,473.406 352.375,443.656 339.031,443.656 339.031,512 \r\n\t\t352.375,512 352.375,491.453 361.219,480.906 378.781,512 394.344,512 370.047,470.813 \t\"/><polygon points=\"256,0 64,69.344 64,109.344 80,109.344 80,121.344 432,121.344 432,109.344 448,109.344 448,69.344 \t\r\n\t\t\"/><polygon points=\"432,357.344 80,357.344 80,389.344 64,389.344 64,421.344 448,421.344 448,389.344 432,389.344 \t\"/><polygon points=\"344,325.344 344,341.344 408,341.344 408,325.344 400,325.344 400,153.344 408,153.344 408,137.344 \r\n\t\t344,137.344 344,153.344 352,153.344 352,325.344 \t\"/><polygon points=\"224,325.344 224,341.344 288,341.344 288,325.344 280,325.344 280,153.344 288,153.344 288,137.344 \r\n\t\t224,137.344 224,153.344 232,153.344 232,325.344 \t\"/><polygon points=\"104,325.344 104,341.344 168,341.344 168,325.344 160,325.344 160,153.344 168,153.344 168,137.344 \r\n\t\t104,137.344 104,153.344 112,153.344 112,325.344 \t\"/></g></svg>"
  },
  "media": {
    "label": "Media",
    "svg": "<svg viewBox=\"0 0 122.386 122.386\" fill=\"currentColor\" stroke=\"none\" aria-hidden=\"true\" focusable=\"false\"><g><g><path d=\"M86.51,72.041v39.673H69.357V71.469H39.686v40.244H21.867V55.126l29.649-20.388c0.128-5.292,1.379-10.31,3.54-14.817\r\n\t\t\tl-0.438-0.308l-3.064,2.106l-24.043,16.46V29.8H14.03v17.606L0,57.011l6.051,8.836l5.106-3.496v49.362v9.956h86.042l0.02-50.793\r\n\t\t\tc-2.963,0.781-6.07,1.199-9.273,1.199C87.463,72.078,86.986,72.06,86.51,72.041z\"/><path d=\"M89.271,0.716c-18.287,0-33.113,14.826-33.113,33.114c0,18.289,14.826,33.114,33.113,33.114\r\n\t\t\tc18.289,0,33.114-14.826,33.114-33.115C122.386,15.542,107.561,0.716,89.271,0.716z M93.346,56.138v7.368h-8.408v-6.79\r\n\t\t\tc-4.054-0.326-8.107-1.534-10.604-3.2L73.5,52.961l2.633-9.162l1.521,0.898c3.078,1.814,6.762,2.857,10.104,2.857\r\n\t\t\tc3.626,0,5.971-1.611,5.971-4.103c0-1.705-0.807-3.576-6.646-5.707c-6.362-2.303-12.874-5.73-12.874-13.675\r\n\t\t\tc0-6.397,4.239-11.249,11.146-12.879V4.155h8.407v6.506c3.265,0.245,6.088,1.003,8.796,2.359l1.023,0.512l-2.637,8.979\r\n\t\t\tl-1.828-0.838c-1.639-0.766-4.389-2.047-8.452-2.047c-3.259,0-5.205,1.298-5.205,3.478c0,1.897,1.825,3.238,7.516,5.514\r\n\t\t\tc8.451,3.17,12.073,7.383,12.073,14.073C105.046,49.367,100.492,54.543,93.346,56.138z\"/></g></g></svg>"
  },
  "poza-budzetem": {
    "label": "Poza budżetem",
    "svg": "<svg viewBox=\"0 0 16 16\" fill=\"currentColor\" stroke=\"none\" aria-hidden=\"true\" focusable=\"false\"><path fill=\"currentColor\" d=\"M8 0l2 3h-1v2h-2v-2h-1l2-3z\"></path><path fill=\"currentColor\" d=\"M15 7v8h-14v-8h14zM16 6h-16v10h16v-10z\"></path><path fill=\"currentColor\" d=\"M8 8c1.657 0 3 1.343 3 3s-1.343 3-3 3h5v-1h1v-4h-1v-1h-5z\"></path><path fill=\"currentColor\" d=\"M5 11c0-1.657 1.343-3 3-3h-5v1h-1v4h1v1h5c-1.657 0-3-1.343-3-3z\"></path></svg>"
  },
  "randki": {
    "label": "Randki",
    "svg": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" stroke=\"none\" aria-hidden=\"true\" focusable=\"false\"><path fill=\"currentColor\" d=\"M14.123 19.968c-.232.159-.445.309-.724.383c-.736.196-1.582-.105-2.285-.31a27 27 0 0 1-2.098-.679c-3.07-1.142-6.228-3.049-6.928-6.503c-.548-2.703.578-5.818 3.168-7.046a4.95 4.95 0 0 1 2.665-.447c.556.062 1.063.225 1.578.431c.368-.46.745-.875 1.23-1.218c2.888-2.042 6.634-.405 8.21 2.462c.426.775.715 1.636.82 2.515l.046.769c2.427 1.255 2.883 4.54 1.338 6.663c-.743 1.02-1.826 1.75-2.936 2.317c-.611.313-2.464 1.212-3.263 1.071c-.311-.054-.571-.232-.821-.408m1.178-1.617c1.47-.461 3.671-1.46 4.438-2.885c.552-1.026.365-2.501-.609-3.216a1.57 1.57 0 0 0-.793-.308a1.65 1.65 0 0 0-.909.206l-.406.251l-.406.144l-.577-.107l-.321-.27l-.296-.374c-.367-.405-.877-.62-1.423-.531c-1.442.237-2.165 1.937-1.8 3.238c.407 1.446 1.928 2.954 3.102 3.852m-3.021-.064c-1.478-1.52-2.614-3.567-2.03-5.736c.763-2.837 4.14-4.535 6.476-2.28a3.8 3.8 0 0 1 1.054-.302c-.117-1.966-1.649-3.912-3.632-4.247a3.1 3.1 0 0 0-1.656.162c-.588.235-1.074.663-1.44 1.174l-.336.526l-.33.327l-.596.16l-.451-.119l-.537-.279l-.381-.153c-.652-.221-1.358-.247-2.011-.019a3.3 3.3 0 0 0-1.352.919c-1.309 1.448-1.444 3.753-.497 5.425c.631 1.114 1.685 1.93 2.779 2.555c1.532.876 3.238 1.446 4.94 1.887\"/></svg>"
  },
  "subskrypcje": {
    "label": "Subskrypcje",
    "svg": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" stroke=\"none\" aria-hidden=\"true\" focusable=\"false\"><path fill=\"currentColor\" d=\"m17.5 16.82l2.44 1.41l-.75 1.3L16 17.69V14h1.5zM24 17c0 3.87-3.13 7-7 7s-7-3.13-7-7c0-.34.03-.67.08-1H2V4h18v6.68c2.36 1.13 4 3.53 4 6.32m-13.32-3c.18-.36.37-.7.6-1.03c-.09.03-.18.03-.28.03c-1.66 0-3-1.34-3-3s1.34-3 3-3s3 1.34 3 3c0 .25-.04.5-.1.73c.94-.46 1.99-.73 3.1-.73c.34 0 .67.03 1 .08V8a2 2 0 0 1-2-2H6c0 1.11-.89 2-2 2v4a2 2 0 0 1 2 2zM22 17c0-2.76-2.24-5-5-5s-5 2.24-5 5s2.24 5 5 5s5-2.24 5-5\"/></svg>"
  },
  "zdrowie": {
    "label": "Zdrowie",
    "svg": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" stroke=\"none\" aria-hidden=\"true\" focusable=\"false\"><path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"2\" d=\"M16 3a1 1 0 0 0-1-1H9a1 1 0 0 0-1 1v5H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h5v5a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-5h5a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1h-5z\"/></svg>"
  },
  "adam-ing": {
    "label": "adam ing",
    "svg": "<svg viewBox=\"0 0 48 48\" fill=\"currentColor\" stroke=\"none\" aria-hidden=\"true\" focusable=\"false\"><path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M7.94 12.85a9.8 9.8 0 0 0 .38 3.79L6 18.35m.3 3.47a16.2 16.2 0 0 1 3.15-1.32M5 27.07a25 25 0 0 1 3.85-2.56m-2.93 5.75a10.3 10.3 0 0 0 .34 3.79M6.61 37a9.3 9.3 0 0 1 1.52-1.24m14.4-4.95a12.1 12.1 0 0 0-4.9 1.79l.79 1.64l1.33-.82S19.53 36 20.7 36s1.1-1.36 1.1-1.36s.83 1.29 1.68 1.29s.79-1.83.79-1.83l1.67 1.33a11.6 11.6 0 0 0 .82-3.19s-1.13-1.43-4.23-1.43m-.32-16.63a9.1 9.1 0 0 0-3.85-.88S15.65 8.43 12 11.15c-3.19 2.4.07 6 1.24 6.44a10.1 10.1 0 0 0 .19 4.58l-1.14-.06a4 4 0 0 0 .82 2.12c.66.56 2.15 1.64 2.08 2.52a4.92 4.92 0 0 0 .67 3.19c.72 1.08 1.73 2.66 1.73 2.66m4.94-1.79v-2.67\"/><path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M9.49 29.15a22.1 22.1 0 0 1 10.17-1.67m-9.48 5.3c1.42-1.35 6-3.94 9.48-5.3m-1.3-14.18c-1.33.72-4.74 2.52-5.08 4.29m6.03-.45a6.5 6.5 0 0 1 1.54-1.8m-3.72 10.24a4.7 4.7 0 0 1 .61-1.07c.24-.19 1.43-1 1.43-1l.14-4.43c-.66-.67-3.34-.5-4-.31c0 0 1.63 2 2.15 2.06s1.84 0 1.84 0m3.23 4.44a9.3 9.3 0 0 0-2.58.52\"/><path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M21 25.49c-.14 1.58.88 2.65 1.54 2.65m-.33-13.96a9.2 9.2 0 0 1 3.86-.88s2.71-4.87 6.32-2.15c3.19 2.4-.07 6-1.24 6.44a10.1 10.1 0 0 1-.15 4.58l1.14-.06a4 4 0 0 1-.82 2.12c-.66.56-2.15 1.64-2.09 2.52a4.85 4.85 0 0 1-.66 3.19a26 26 0 0 1-1.77 2.28\"/><path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M34.94 29.15a22.1 22.1 0 0 0-10.17-1.67m9.48 5.3c-1.42-1.35-6-3.94-9.48-5.3m1.3-14.18c1.32.72 4.74 2.52 5.08 4.29m-6.03-.45a6.5 6.5 0 0 0-1.54-1.8m3.72 10.24a4.4 4.4 0 0 0-.62-1.07c-.23-.19-1.42-1-1.42-1l-.14-4.43c.66-.67 3.34-.5 4.05-.31c0 0-1.63 2-2.15 2.06s-1.84 0-1.84 0m-3.28 4.44a9.3 9.3 0 0 1 2.58.52\"/><path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M23.44 25.49c.14 1.58-.88 2.65-1.54 2.65M8.66 10.58l.92-1.42l3.63-2.37l1.55-.35l3.7 2.66l.85-1.72l3.19.2l.28 2.24l2.25-.91l3.78-2.57l3.55 1.97m-6.44-2.75l-.52 3.08m9.21.66s.85 2.94 1 3.55a6.6 6.6 0 0 1 .24 1.24m.66 2.46a28.6 28.6 0 0 1 3.08 2.94c.71.8.71 1 .71 1m-3.41.97a34 34 0 0 1 3.92 1.63c.25.28 1.19 1.75 1.19 1.75m0 2.64c.19 1.39 1 4.75 1 5.91m-5.12-5.71A14 14 0 0 0 39.21 31M34 22.9c.19.66.95 2.38 1 2.59m3.02 8.09l.88 1.57l.9.4m-5.35.24a12.3 12.3 0 0 0 2.7 1.84m-5.55-.92a8.6 8.6 0 0 0 1 2m-3.6-.98a8.4 8.4 0 0 0 .51 3.27m-3.85-2a12.5 12.5 0 0 0 .34 2.54m-3.32-2.01c.25.57.18 2.68-.15 2.91M19 39.72a7.8 7.8 0 0 0 .66 2.39m-4.4-4.93c.31.48.92 1.45.71 2.18M12 35.55a6.6 6.6 0 0 0 .1 2.72m-4.89 2.64c.54-.45 2-1.38 2-1.38\"/></svg>"
  },
  "adam": {
    "label": "adam",
    "svg": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" stroke=\"none\" aria-hidden=\"true\" focusable=\"false\"><path fill=\"currentColor\" d=\"M11.98 13.594c-.388.465-.776.887-1.271 1.244c-2.836 2.05-6.715 1.321-8.625-1.6a7.6 7.6 0 0 1-.86-1.826c-.042-.13-.223-.669-.224-.938c-.001-.302.14-.595.376-.783c.547-.437.986-.109 1.541.08l.475.129c.456.093.924.096 1.383.023c.769-.124 1.488-.461 2.145-.868c.539-.334 1.008-.763 1.541-1.102c1.23-.781 2.438-.692 3.519.258c1.082-.95 2.29-1.039 3.52-.258c.533.339 1.002.768 1.541 1.102c.657.407 1.376.744 2.145.868c.459.073.927.07 1.383-.023c.732-.15 1.552-.837 2.177-.048c.139.176.216.398.215.622c-.001.269-.181.808-.223.938a7.6 7.6 0 0 1-.861 1.826c-1.91 2.921-5.789 3.65-8.625 1.6c-.495-.357-.882-.779-1.272-1.244\"/></svg>"
  },
  "auto": {
    "label": "auto",
    "svg": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" stroke=\"none\" aria-hidden=\"true\" focusable=\"false\"><path fill=\"currentColor\" d=\"M18.9 6c-.2-.6-.8-1-1.4-1h-11c-.7 0-1.2.4-1.4 1L3 12v8c0 .5.5 1 1 1h1c.6 0 1-.5 1-1v-1h12v1c0 .5.5 1 1 1h1c.5 0 1-.5 1-1v-8zM6.8 7h10.3l1.1 3H5.8zM19 17H5v-5h14zM7.5 13c.8 0 1.5.7 1.5 1.5S8.3 16 7.5 16S6 15.3 6 14.5S6.7 13 7.5 13m9 0c.8 0 1.5.7 1.5 1.5s-.7 1.5-1.5 1.5s-1.5-.7-1.5-1.5s.7-1.5 1.5-1.5\"/></svg>"
  },
  "oszczednosci-adam-oko": {
    "label": "oszczędności adam oko",
    "svg": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" stroke=\"none\" aria-hidden=\"true\" focusable=\"false\"><g fill=\"none\" stroke=\"currentColor\" stroke-linejoin=\"round\" stroke-miterlimit=\"10\"><path stroke-linecap=\"round\" d=\"m5.5 11l-.5-.5L7 7L4.5 8L2 7l2 3.5l-3.5 5v3l2.5 2h.5m-1-10H6m11.5.5l.5-.5L16 7l2.5 1L21 7l-2 3.5l3.5 5v3l-2.5 2h-.5m1-10H17m-4.5 4h-2l-.5 1l.5 1h2l.5 1l-.5 1h-2m1-4v-1m0 6v-1\"/><path d=\"m11.5 4l2 1.5L16 4l-2.5 5.5l4 5v5l-4 2h-4l-4-2v-5l4-5L7 4l2.5 1.5z\"/><path stroke-linecap=\"round\" d=\"M15.5 9.5h-8\"/></g></svg>"
  },
  "przychod": {
    "label": "przychód",
    "svg": "<svg viewBox=\"0 0 32 32\" fill=\"currentColor\" stroke=\"none\" aria-hidden=\"true\" focusable=\"false\"><g><g><g><path d=\"M32,22.327c0-1.705-1.387-3.093-3.092-3.093c-0.637,0-1.227,0.199-1.717,0.528h-0.002c0,0.003-0.002,0.003-0.002,0.005\r\n\t\t\t\tc-0.207,0.142-0.398,0.301-0.566,0.485l0.008,0.008c-0.641,0.576-1.666,1.543-2.41,2.423c-0.16-0.412-0.404-0.787-0.717-1.093\r\n\t\t\t\tc-3.053-2.688-6.723-3.78-10.93-3.78c-1.377,0-2.705,0.149-3.961,0.424c-0.037-0.457-0.063-0.735-0.063-0.735H0.359\r\n\t\t\t\tc0,0-0.359,2.998-0.359,6.694c0,3.697,0.359,6.694,0.359,6.694h8.189c0,0,0.072-0.78,0.15-1.893\r\n\t\t\t\tc1.219-0.205,2.465,0.116,3.908,1.012c1.828,1.195,4.08,1.902,6.518,1.902c2.472,0,4.594-0.729,6.36-1.955l0.002,0.002\r\n\t\t\t\tc0.019-0.015,0.041-0.031,0.068-0.052c0.5-0.353,0.973-0.741,1.413-1.168c0.347-0.354,0.814-0.807,1.519-1.495\r\n\t\t\t\tc2.361-2.32,2.652-2.781,2.652-2.781s-0.007,0.002-0.009,0.002C31.668,23.909,32,23.159,32,22.327z M30.121,23.54\r\n\t\t\t\tc-0.414,0.41-2.166,2.215-2.639,2.678c-1.229,1.207-1.801,1.771-2.072,2.084l-0.004-0.006c-0.188,0.168-0.385,0.322-0.586,0.47\r\n\t\t\t\tc-1.584,1.071-3.557,1.711-5.695,1.711c-2.158,0-4.146-0.647-5.736-1.735h-0.012c-1.375-0.841-2.988-1.354-4.584-1.197\r\n\t\t\t\tc0.063-1.103,0.115-2.312,0.115-3.349c0-1.44-0.1-3.211-0.193-4.567c1.215-0.274,2.512-0.428,3.857-0.428\r\n\t\t\t\tc4.12,0,7.762,1.362,9.995,3.495c0.263,0.293,0.429,0.679,0.429,1.101c0,0.916-0.744,1.658-1.658,1.658\r\n\t\t\t\tc-0.035,0-0.067-0.009-0.103-0.011l-0.004,0.021c-0.854-0.03-2.188-0.389-4.442-1.25l-0.513,1.34\r\n\t\t\t\tc2.384,0.91,3.953,1.318,5.066,1.347v-0.01c1.395-0.005,2.572-0.933,2.955-2.201v0.002c0.482-0.801,2.287-2.472,3.312-3.383\r\n\t\t\t\tl0.002,0.002c0.011-0.011,0.021-0.019,0.027-0.026c0.19-0.171,0.354-0.313,0.473-0.416c0.216-0.136,0.44-0.193,0.798-0.193\r\n\t\t\t\tc0.914,0,1.655,0.744,1.655,1.656C30.564,22.786,30.363,23.219,30.121,23.54z\"/><path d=\"M21.973,18.611c5.105,0,9.26-4.153,9.26-9.259s-4.152-9.26-9.26-9.26c-5.106,0-9.26,4.154-9.26,9.26\r\n\t\t\t\tS16.865,18.611,21.973,18.611z M21.973,1.706c4.215,0,7.646,3.432,7.646,7.646c0,4.214-3.432,7.646-7.646,7.646\r\n\t\t\t\tc-4.217,0-7.646-3.432-7.646-7.646C14.327,5.137,17.756,1.706,21.973,1.706z\"/><path d=\"M19.545,9.04c0.197,0.23,0.48,0.441,0.848,0.637c0.365,0.193,0.855,0.338,1.467,0.43\r\n\t\t\t\tc0.174,0.029,0.348,0.066,0.521,0.115c0.178,0.045,0.338,0.109,0.486,0.188c0.146,0.08,0.268,0.176,0.361,0.287\r\n\t\t\t\tc0.094,0.109,0.141,0.242,0.141,0.393c0,0.18-0.09,0.324-0.27,0.438c-0.184,0.111-0.406,0.166-0.682,0.166\r\n\t\t\t\tc-0.209,0-0.396-0.016-0.559-0.049c-0.158-0.031-0.309-0.082-0.439-0.15c-0.132-0.068-0.262-0.154-0.389-0.26\r\n\t\t\t\tc-0.125-0.104-0.254-0.227-0.385-0.371h-1.51v2.266h1.51v-0.338c0.072,0.037,0.146,0.072,0.225,0.104\r\n\t\t\t\tc0.072,0.033,0.15,0.066,0.229,0.102v0.885h1.51v-0.681c0.324-0.021,0.625-0.09,0.9-0.205c0.277-0.113,0.518-0.266,0.719-0.453\r\n\t\t\t\tc0.201-0.186,0.359-0.404,0.475-0.652s0.174-0.516,0.174-0.803c0-0.15-0.025-0.346-0.082-0.588\r\n\t\t\t\tc-0.053-0.24-0.178-0.486-0.371-0.734c-0.191-0.248-0.477-0.477-0.846-0.689c-0.371-0.213-0.869-0.365-1.494-0.459\r\n\t\t\t\tc-1.008-0.15-1.51-0.459-1.51-0.926c0-0.166,0.078-0.32,0.24-0.465c0.162-0.143,0.396-0.215,0.695-0.215\r\n\t\t\t\tc0.209,0,0.391,0.018,0.545,0.053c0.154,0.037,0.297,0.09,0.426,0.156c0.129,0.068,0.252,0.154,0.367,0.26\r\n\t\t\t\tc0.115,0.104,0.232,0.225,0.355,0.361h1.52V5.577h-1.508V5.9c-0.18-0.109-0.383-0.195-0.605-0.26V4.82H21.1v0.713\r\n\t\t\t\tc-0.295,0.043-0.564,0.129-0.812,0.254s-0.463,0.283-0.646,0.475c-0.185,0.189-0.326,0.408-0.427,0.652\r\n\t\t\t\tc-0.103,0.244-0.151,0.502-0.151,0.777c0,0.186,0.031,0.4,0.092,0.641C19.219,8.572,19.348,8.81,19.545,9.04z\"/></g></g></g></svg>"
  },
  "rotacyjne": {
    "label": "rotacyjne",
    "svg": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" stroke=\"none\" aria-hidden=\"true\" focusable=\"false\"><g fill=\"none\"><path stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.5\" d=\"M18.23 9.24V7.72c0-1.38 0-2.08-.33-2.57a2 2 0 0 0-.57-.58c-.5-.33-1.2-.33-2.58-.33M5.68 14.7v1.56c0 1.34 0 2 .3 2.5a2 2 0 0 0 .63.62c.5.31 1.16.31 2.5.31\"/><path stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.5\" d=\"M20.85 7.96c-1.07 1.07-1.61 1.6-2.26 1.7a2 2 0 0 1-.6 0c-.65-.1-1.19-.63-2.26-1.7M3.06 15.98c1.07-1.08 1.6-1.62 2.26-1.71a2 2 0 0 1 .6 0c.65.1 1.19.63 2.26 1.7\"/><path fill=\"currentColor\" d=\"M2.71 7.2c0-1.75 1.93-.8 4.31-.8s4.3-.9 4.3.8c0 1.22-1.92 2.22-4.3 2.22s-4.3-1-4.3-2.23m9.98 11.38c0-1.74 1.92-.79 4.3-.79s4.3-.9 4.3.8c0 1.22-1.92 2.22-4.3 2.22s-4.3-1-4.3-2.23\" opacity=\".2\"/><ellipse cx=\"7.02\" cy=\"4.85\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.5\" rx=\"4.31\" ry=\"1.97\"/><ellipse cx=\"17\" cy=\"16.23\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.5\" rx=\"4.31\" ry=\"1.97\"/><path stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.5\" d=\"M11.33 7.5c0 1.24-1.93 2.24-4.31 2.24s-4.3-1-4.3-2.24M21.3 18.89c0 1.23-1.92 2.23-4.3 2.23s-4.3-1-4.3-2.23M11.33 4.96V7.5m9.97 8.84v2.55M2.71 4.96v2.6m9.99 8.78v2.6\"/></g></svg>"
  },
  "wolne-srodki": {
    "label": "wolne środki",
    "svg": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" stroke=\"none\" aria-hidden=\"true\" focusable=\"false\"><g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"2\"><path d=\"M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1\"/><path d=\"M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4\"/></g></svg>"
  },
  "zelazna-rezerwa": {
    "label": "żelazna rezerwa",
    "svg": "<svg viewBox=\"0 0 442 442\" fill=\"currentColor\" stroke=\"none\" aria-hidden=\"true\" focusable=\"false\"><g><path d=\"M432,0H10C4.477,0,0,4.478,0,10v422c0,5.522,4.477,10,10,10h422c5.523,0,10-4.478,10-10V10C442,4.478,437.523,0,432,0z\r\n\t\t M422,422H20V20h402V422z\"/><path d=\"M273.901,148.188c-0.202-0.147-0.411-0.275-0.62-0.404C258.534,137.224,240.481,131,221,131s-37.534,6.224-52.281,16.784\r\n\t\tc-0.209,0.129-0.418,0.258-0.62,0.404c-0.22,0.16-0.424,0.332-0.627,0.506C145.359,165.108,131,191.408,131,221\r\n\t\tc0,49.626,40.374,90,90,90s90-40.374,90-90c0-29.592-14.359-55.892-36.472-72.306C274.325,148.521,274.121,148.348,273.901,148.188\r\n\t\tz M221,251c-16.542,0-30-13.458-30-30s13.458-30,30-30s30,13.458,30,30S237.542,251,221,251z M253.618,159.092l-11.923,16.411\r\n\t\tC235.384,172.62,228.38,171,221,171s-14.384,1.62-20.695,4.502l-11.923-16.411C198.129,153.935,209.226,151,221,151\r\n\t\tS243.871,153.935,253.618,159.092z M172.216,170.868l11.914,16.399C175.981,196.166,171,208.011,171,221\r\n\t\tc0,1.903,0.117,3.777,0.325,5.625l-19.293,6.269C151.366,229.026,151,225.056,151,221C151,201.359,159.143,183.593,172.216,170.868\r\n\t\tz M158.218,251.914l19.303-6.272c7.024,12.344,19.14,21.429,33.479,24.352v20.281C187.799,286.94,168.243,272.191,158.218,251.914z\r\n\t\t M231,290.274v-20.281c14.339-2.923,26.456-12.008,33.479-24.352l19.303,6.272C273.757,272.191,254.201,286.94,231,290.274z\r\n\t\t M291,221c0,4.056-0.366,8.026-1.032,11.895l-19.293-6.269c0.208-1.848,0.325-3.723,0.325-5.625\r\n\t\tc0-12.989-4.981-24.834-13.13-33.733l11.914-16.399C282.857,183.593,291,201.359,291,221z\"/><path d=\"M50,349.997V382c0,5.522,4.477,10,10,10h322c5.523,0,10-4.478,10-10V154.111c0-5.522-4.477-10-10-10s-10,4.478-10,10V372\r\n\t\tH70v-22.003c9.387-3.926,16-13.202,16-23.997v-50c0-10.795-6.613-20.071-16-23.997v-62.005c9.387-3.926,16-13.203,16-23.997v-50\r\n\t\tc0-10.795-6.613-20.071-16-23.997V70h302v50c0,5.522,4.477,10,10,10s10-4.478,10-10V60c0-5.522-4.477-10-10-10H60\r\n\t\tc-5.523,0-10,4.478-10,10v32.003C40.613,95.929,34,105.205,34,116v50c0,10.795,6.613,20.071,16,23.997v62.005\r\n\t\tc-9.387,3.926-16,13.203-16,23.997v50C34,336.795,40.613,346.071,50,349.997z M66,276v50c0,3.309-2.691,6-6,6s-6-2.691-6-6v-50\r\n\t\tc0-3.309,2.691-6,6-6S66,272.691,66,276z M54,166v-50c0-3.309,2.691-6,6-6s6,2.691,6,6v50c0,3.309-2.691,6-6,6S54,169.309,54,166z\"/></g></svg>"
  }
};

return { CUSTOM_ICONS };
})();

// ---- ui/iconset.js ----
__modules['ui/iconset.js'] = (() => {
// Account icons. Every icon is single-colour: it is drawn with `currentColor`, so it always has the colour
// of the account it belongs to (the account colour is set as CSS `color` on the wrapper).
// Own icons come from src/js/ui/icons-custom.js (generated by tools/import-icons.mjs from SVG files).
const { CUSTOM_ICONS } = __modules['ui/icons-custom.js'];
const LINE = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';

// key: [label, svg body in a 24x24 box]
const BUILT_IN = {
  wallet: ['Portfel', '<path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M4 7l11-3v3"/><circle cx="16" cy="13.5" r="1.2"/>'],
  card: ['Karta', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>'],
  piggy: ['Skarbonka', '<path d="M5 11a7 6 0 0 1 12-3h2v3l1 1v3h-2l-1 2h-3v-1h-4v1H7l-1-2a5 5 0 0 1-1-4z"/><circle cx="15" cy="10" r=".6"/><path d="M10 7.5a2 2 0 0 1 3 0"/>'],
  bank: ['Bank', '<path d="M3 9l9-5 9 5zM5 9v8M9.5 9v8M14.5 9v8M19 9v8M3 20h18"/>'],
  shield: ['Tarcza', '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/>'],
  car: ['Auto', '<path d="M5 16V12l2-5h10l2 5v4M3 16h18M5 16v2M19 16v2"/><circle cx="8" cy="13" r=".8"/><circle cx="16" cy="13" r=".8"/>'],
  heart: ['Serce', '<path d="M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.5A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z"/>'],
  health: ['Zdrowie', '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>'],
  food: ['Jedzenie', '<path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 21V3c-2 1-3 4-3 8h3"/>'],
  cart: ['Zakupy', '<path d="M3 4h2l2 11h11l2-8H6"/><circle cx="9" cy="19" r="1.2"/><circle cx="17" cy="19" r="1.2"/>'],
  home: ['Dom', '<path d="M4 11l8-7 8 7M6 10v10h12V10M10 20v-5h4v5"/>'],
  briefcase: ['Firma', '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M9 8V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"/>'],
  tv: ['Telewizor', '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M9 21h6M8 3l4 3 4-3"/>'],
  repeat: ['Subskrypcje', '<path d="M17 3l3 3-3 3M4 11V9a3 3 0 0 1 3-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 0 1-3 3H4"/>'],
  phone: ['Telefon', '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>'],
  plane: ['Podróże', '<path d="M3 13l18-8-6 15-3-6z"/><path d="M12 14l-1 5"/>'],
  gift: ['Prezent', '<rect x="4" y="9" width="16" height="11" rx="1"/><path d="M3 9h18v-3H3zM12 6v14M12 6c-1-3-5-3-5-1s3 1 5 1c2 0 5 1 5-1s-4-2-5 1z"/>'],
  paw: ['Zwierzak', '<circle cx="7" cy="10" r="1.6"/><circle cx="11" cy="6.5" r="1.6"/><circle cx="15.5" cy="7" r="1.6"/><circle cx="18" cy="11.5" r="1.6"/><path d="M8 18c0-3 3-5 5-5s5 2 4 5c-1 2-3 1-4.5 1S8 20 8 18z"/>'],
  book: ['Edukacja', '<path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2zM4 20a2 2 0 0 0 2 1h13v-3"/>'],
  gamepad: ['Rozrywka', '<rect x="3" y="8" width="18" height="9" rx="4"/><path d="M8 10.5v4M6 12.5h4M16 11.5h.01M18 13.5h.01"/>'],
  coffee: ['Kawiarnia', '<path d="M5 8h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 9h2a2 2 0 0 1 0 5h-2M8 3v2M12 3v2"/>'],
  wrench: ['Naprawy', '<path d="M14 6a4 4 0 0 0 5 5l-9 9a2.1 2.1 0 0 1-3-3l9-9a4 4 0 0 0-2-2z"/>'],
  coins: ['Monety', '<ellipse cx="9" cy="7" rx="5" ry="2.5"/><path d="M4 7v4c0 1.4 2.2 2.5 5 2.5M4 11v4c0 1.4 2.2 2.5 5 2.5M14 12.5c2.8 0 5-1 5-2.5V7M9 17.5c2.8 0 10-.6 10-2.5v-5"/>'],
  star: ['Gwiazdka', '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>'],
  bolt: ['Prąd', '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>'],
};

// Preferred own icons per account/category id; two keys = two icons shown side by side (what + who).
const OWN_BY_ID = {
  acc_food: ['jedzenie-agd'], acc_free_adam: ['wolne-srodki', 'adam'], acc_free_ada: ['wolne-srodki', 'ada'],
  '@rot_adam': ['rotacyjne', 'adam'], '@rot_ada': ['rotacyjne', 'ada'],
  '@savings': ['oszczednosci-adam-oko'], '@ing': ['adam-ing'], '@zr': ['zelazna-rezerwa'],
  person_Adam: ['przychod', 'adam'], person_Ada: ['przychod', 'ada'], // income tiles
  cat_loans: ['kredyty'], cat_media: ['media'], cat_outside: ['poza-budzetem'],
};
// Fallbacks (built-in icons) when no own icon exists.
const DEFAULT_BY_ID = {
  acc_food: 'food', acc_health: 'health', acc_dates: 'heart', acc_car: 'car', acc_jdg: 'briefcase', acc_subs: 'repeat',
  acc_free_adam: 'wallet', acc_free_ada: 'wallet', '@rot_adam': 'card', '@rot_ada': 'card',
  '@savings': 'piggy', '@ing': 'bank', '@zr': 'shield', cat_loans: 'bank', cat_media: 'home', cat_outside: 'coins',
};

const KEY_RE = /^[a-z0-9_-]{1,40}$/;
const slug = (text) => String(text ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const ALL = new Map([
  ...Object.entries(BUILT_IN).map(([k, [label, body]]) => [k, { label, svg: `<svg viewBox="0 0 24 24" ${LINE} aria-hidden="true" focusable="false">${body}</svg>` }]),
  ...Object.entries(CUSTOM_ICONS).filter(([k]) => KEY_RE.test(k)).map(([k, v]) => [k, { label: v.label, svg: v.svg }]),
]);

const isIconKey = (key) => typeof key === 'string' && ALL.has(key);
const iconChoices = () => [...ALL].map(([key, v]) => [key, v.label]);

/**
 * Icons an account, category or person tile shows (1–2 keys): its own choice, then the own icons made for its id,
 * then an own icon named like it (Auto.svg -> "Auto"), then a built-in default, else a wallet.
 */
function iconKeysFor(item) {
  if (item && isIconKey(item.icon)) return [item.icon];
  const own = OWN_BY_ID[item?.id];
  if (own?.every((k) => ALL.has(k))) return own;
  const byName = slug(item?.name);
  if (byName && ALL.has(byName) && !(byName in BUILT_IN)) return [byName];
  return [DEFAULT_BY_ID[item?.id] || 'wallet'];
}
const iconKeyFor = (item) => iconKeysFor(item)[0];

/** Trusted markup (our own constants or output of the import tool) – never built from user text. */
const iconSvg = (key) => (ALL.get(key) || ALL.get('wallet')).svg;

return { slug, isIconKey, iconChoices, iconKeysFor, iconKeyFor, iconSvg };
})();

// ---- ui/icons.js ----
__modules['ui/icons.js'] = (() => {
const { h } = __modules['ui/dom.js'];
const { iconSvg, iconKeysFor } = __modules['ui/iconset.js'];
// Small line icons for the bottom menu (our own static markup, no user text inside).
const PATHS = {
  add: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  accounts: '<path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M4 7l11-3v3"/><circle cx="16" cy="13.5" r="1.2"/>',
  stats: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
  sheet: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M4 15h16M10 4v16"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
};

function icon(name) {
  return h('span', { class: 'icon', 'aria-hidden': 'true', html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${PATHS[name] || ''}</svg>` });
}

/** Account/category icon in its colour: follows `color` automatically (svg uses currentColor). Two keys = a pair side by side. */
function accountIcon(item, size = 'md') {
  const keys = iconKeysFor(item);
  return h('span', { class: `acc-icon acc-icon--${size}${keys.length > 1 ? ' is-pair' : ''}`, style: `color:${item.color}`, 'aria-hidden': 'true', html: keys.map(iconSvg).join('') });
}

return { icon, accountIcon };
})();

// ---- prefs.js ----
__modules['prefs.js'] = (() => {
// Settings that belong to this device only (not synced): who uses this phone, theme, dismissed reminder.

const KEY = 'budzet-domowy:prefs';

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch { return {}; }
}

function getPref(name, fallback = null) {
  return read()[name] ?? fallback;
}

function setPref(name, value) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [name]: value }));
  } catch { /* storage full or blocked: preference is simply not remembered */ }
}

const THEMES = ['dark', 'light'];

function applyTheme(theme = getPref('theme', 'dark')) {
  const t = THEMES.includes(theme) ? theme : 'dark';
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#f3f6fc' : '#070b1d');
  return t;
}

return { getPref, setPref, THEMES, applyTheme };
})();

// ---- storage.js ----
__modules['storage.js'] = (() => {
const { normalizeState } = __modules['core/model.js'];
const { todayISO } = __modules['core/dates.js'];
// Persistence: always mirrored to localStorage; optionally to a JSON file chosen by the user
// (File System Access API, Chrome/Edge). The file handle is remembered in IndexedDB.

const LS_KEY = 'budzet-domowy:v1';
const LS_BROKEN_KEY = 'budzet-domowy:broken-backup';
const IDB_NAME = 'budzet-domowy';
const IDB_STORE = 'handles';

const supportsFileAccess = () => typeof window !== 'undefined' && 'showSaveFilePicker' in window && 'indexedDB' in window;

function loadLocal() {
  const raw = localStorage.getItem(LS_KEY);
  if (!raw) return { state: null };
  try {
    return { state: normalizeState(JSON.parse(raw)) };
  } catch (err) {
    // Keep the unreadable copy so nothing is lost silently.
    localStorage.setItem(LS_BROKEN_KEY, raw);
    return { state: null, error: `Nie udało się odczytać danych z przeglądarki (${err.message}). Kopia została zachowana.` };
  }
}

function saveLocal(state) {
  localStorage.setItem(LS_KEY, JSON.stringify(state));
}

function serialize(state) {
  return JSON.stringify(state, null, 2);
}

function parseFileText(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('To nie jest prawidłowy plik JSON.');
  }
  return normalizeState(data);
}

// ---------- IndexedDB (stores the file handle only) ----------

function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction(IDB_STORE, mode);
      const r = fn(tx.objectStore(IDB_STORE));
      tx.oncomplete = () => resolve(r?.result);
      tx.onerror = () => reject(tx.error);
    };
  });
}

const getStoredHandle = () => idb('readonly', (s) => s.get('file')).catch(() => null);
const storeHandle = (handle) => idb('readwrite', (s) => s.put(handle, 'file'));
const forgetHandle = () => idb('readwrite', (s) => s.delete('file')).catch(() => null);

// ---------- file operations ----------

const PICKER_TYPES = [{ description: 'Dane budżetu (JSON)', accept: { 'application/json': ['.json'] } }];

async function writeToHandle(handle, state) {
  const writable = await handle.createWritable();
  await writable.write(serialize(state));
  await writable.close();
}

async function readFromHandle(handle) {
  const file = await handle.getFile();
  const text = await file.text();
  if (!text.trim()) return null; // freshly created empty file
  return parseFileText(text);
}

/** Creates a new data file and writes the current state into it. */
async function createDataFile(state) {
  const handle = await window.showSaveFilePicker({ suggestedName: 'budzet-domowy.json', types: PICKER_TYPES });
  await writeToHandle(handle, state);
  await storeHandle(handle);
  return handle;
}

/** Opens an existing data file and returns { handle, state }. */
async function openDataFile() {
  const [handle] = await window.showOpenFilePicker({ types: PICKER_TYPES, multiple: false });
  const state = await readFromHandle(handle);
  await storeHandle(handle);
  return { handle, state };
}

/** Returns { handle, permission } for the remembered file, or null. */
async function restoreHandle() {
  if (!supportsFileAccess()) return null;
  const handle = await getStoredHandle();
  if (!handle) return null;
  const permission = await handle.queryPermission({ mode: 'readwrite' });
  return { handle, permission };
}

/** Must run inside a user gesture (click). */
async function requestHandlePermission(handle) {
  return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
}

/** Newer of two states by savedAt; ties prefer the file (source of truth). */
function pickNewer(fileState, localState) {
  if (!fileState) return { state: localState, from: 'local' };
  if (!localState) return { state: fileState, from: 'file' };
  return (localState.savedAt || '') > (fileState.savedAt || '') ? { state: localState, from: 'local' } : { state: fileState, from: 'file' };
}

function downloadBackup(state) {
  const blob = new Blob([serialize(state)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `budzet-kopia-${todayISO()}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

return { supportsFileAccess, loadLocal, saveLocal, serialize, parseFileText, forgetHandle, writeToHandle, readFromHandle, createDataFile, openDataFile, restoreHandle, requestHandlePermission, pickNewer, downloadBackup };
})();

// ---- store.js ----
__modules['store.js'] = (() => {
const { saveLocal, writeToHandle } = __modules['storage.js'];
// Single source of truth. Every change goes through update(), which persists and re-renders.

let current = null;
let fileHandle = null;
let fileTimer = null;
const listeners = new Set();
const saveStatus = { kind: 'local', text: 'Zapisano w przeglądarce', at: null };

function getState() {
  return current;
}

function initState(state) {
  current = state;
}

function setFileHandle(handle) {
  fileHandle = handle;
}

function getFileHandle() {
  return fileHandle;
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify(origin) {
  for (const fn of listeners) fn(current, origin);
}

/** Applies `mutator` to a copy of the state, saves it and notifies listeners. */
function update(mutator) {
  const draft = structuredClone(current);
  mutator(draft);
  replaceState(draft);
}

/** origin 'remote' = change that came from the cloud: keep its savedAt and do not send it back. */
function replaceState(next, { origin = 'local' } = {}) {
  if (origin !== 'remote') next.savedAt = new Date().toISOString();
  current = next;
  persist();
  notify(origin);
}

function setStatus(kind, text) {
  saveStatus.kind = kind;
  saveStatus.text = text;
  saveStatus.at = new Date();
  document.dispatchEvent(new CustomEvent('savestatus'));
}

function persist() {
  try {
    saveLocal(current);
    if (!fileHandle) setStatus('local', 'Zapisano w przeglądarce');
  } catch {
    setStatus('error', 'Nie udało się zapisać w przeglądarce');
  }
  if (fileHandle) {
    clearTimeout(fileTimer);
    setStatus('pending', 'Zapisywanie do pliku…');
    fileTimer = setTimeout(flushToFile, 400);
  }
}

async function flushToFile() {
  if (!fileHandle) return;
  try {
    await writeToHandle(fileHandle, current);
    setStatus('file', `Zapisano w pliku ${fileHandle.name}`);
  } catch (err) {
    setStatus('error', `Błąd zapisu pliku (${err.message}). Dane są w przeglądarce.`);
  }
}

return { saveStatus, getState, initState, setFileHandle, getFileHandle, subscribe, update, replaceState, flushToFile };
})();

// ---- core/fx.js ----
__modules['core/fx.js'] = (() => {
const NBP_URL = (code) => `https://api.nbp.pl/api/exchangerates/rates/a/${code.toLowerCase()}/?format=json`;

/**
 * Picks the rate to use for a currency.
 * Manual mode uses the typed rate; auto mode uses the last NBP rate and falls back to the manual one (offline).
 */
function effectiveRate(fxEntry) {
  if (!fxEntry) return { rate: null, source: null, date: null };
  const { mode, manual, fetched, fetchedDate } = fxEntry;
  if (mode === 'manual' && manual) return { rate: manual, source: 'manual', date: null };
  if (fetched) return { rate: fetched, source: 'nbp', date: fetchedDate };
  if (manual) return { rate: manual, source: 'manual', date: null };
  return { rate: null, source: null, date: null };
}

/** Extracts { rate, date } from an NBP table A response; throws on unexpected shape. */
function parseNbpResponse(json) {
  const entry = json && Array.isArray(json.rates) ? json.rates[0] : null;
  const rate = entry ? Number(entry.mid) : NaN;
  if (!Number.isFinite(rate) || rate <= 0 || rate > 1000) throw new Error('Nieprawidłowa odpowiedź NBP.');
  const date = typeof entry.effectiveDate === 'string' ? entry.effectiveDate : null;
  return { rate: Math.round(rate * 10000) / 10000, date };
}

/** Fetches the current mid rate from NBP. `fetchImpl` is injectable for tests. */
async function fetchNbpRate(code, fetchImpl = fetch, timeoutMs = 8000) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(NBP_URL(code), { signal: controller?.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`NBP odpowiedział kodem ${res.status}.`);
    return parseNbpResponse(await res.json());
  } finally {
    if (timer) clearTimeout(timer);
  }
}

return { NBP_URL, effectiveRate, parseNbpResponse, fetchNbpRate };
})();

// ---- rates.js ----
__modules['rates.js'] = (() => {
const { fetchNbpRate } = __modules['core/fx.js'];
const { CURRENCIES } = __modules['core/model.js'];
const { update } = __modules['store.js'];
const { toast } = __modules['ui/dom.js'];
let inFlight = null;

/** Downloads USD and EUR from NBP and stores them. Errors keep the previous/manual rates. */
function refreshRates({ silent = false } = {}) {
  if (inFlight) return inFlight;
  inFlight = Promise.allSettled(CURRENCIES.map((c) => fetchNbpRate(c)))
    .then((results) => {
      const ok = results.every((r) => r.status === 'fulfilled');
      if (results.some((r) => r.status === 'fulfilled')) {
        update((s) => {
          results.forEach((r, i) => {
            if (r.status === 'fulfilled') Object.assign(s.fx[CURRENCIES[i]], { fetched: r.value.rate, fetchedDate: r.value.date });
          });
        });
      }
      if (!silent || !ok) {
        toast(ok ? 'Pobrano aktualne kursy NBP.' : 'Nie udało się pobrać kursów NBP (brak internetu?). Używam ostatnich zapisanych lub ręcznych kursów.', ok ? 'success' : 'error');
      }
      return ok;
    })
    .finally(() => { inFlight = null; });
  return inFlight;
}

return { refreshRates };
})();

// ---- core/money.js ----
__modules['core/money.js'] = (() => {
// Money is stored as integer grosze (cents) to avoid floating point drift.

const AMOUNT_RE = /^-?\d+(\.\d+)?$/;

/**
 * Parses user input ("1 234,56", "1234.5", "-20") into integer cents.
 * Returns { ok: true, value } or { ok: false, error } with a Polish message.
 * Empty input returns { ok: true, value: null }.
 */
function parseAmount(input, { allowNegative = false, maxDecimals = 2 } = {}) {
  if (input === null || input === undefined) return { ok: true, value: null };
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return { ok: false, error: 'Nieprawidłowa liczba.' };
    input = String(input);
  }
  const raw = String(input).replace(/[\s  ]/g, '').replace(/zł$/i, '');
  if (raw === '') return { ok: true, value: null };
  const normalized = raw.replace(',', '.');
  if ((raw.match(/[.,]/g) || []).length > 1 || !AMOUNT_RE.test(normalized)) {
    return { ok: false, error: 'Wpisz liczbę, np. 1234,56.' };
  }
  const negative = normalized.startsWith('-');
  if (negative && !allowNegative) return { ok: false, error: 'Kwota nie może być ujemna.' };
  const [intPart, fracPart = ''] = normalized.replace('-', '').split('.');
  if (fracPart.length > maxDecimals) {
    return { ok: false, error: `Maksymalnie ${maxDecimals} miejsca po przecinku.` };
  }
  const cents = Number(intPart) * 100 + Number((fracPart + '00').slice(0, 2));
  if (!Number.isSafeInteger(cents) || cents > 1e13) return { ok: false, error: 'Kwota jest za duża.' };
  return { ok: true, value: negative && cents ? -cents : cents }; // never -0
}

/** Parses an exchange rate such as "3,9512" into a positive number with max 4 decimals. */
function parseRate(input) {
  const raw = String(input ?? '').replace(/[\s ]/g, '').replace(',', '.');
  if (raw === '') return { ok: true, value: null };
  if (!/^\d+(\.\d{1,4})?$/.test(raw)) return { ok: false, error: 'Kurs wpisz jako liczbę z maks. 4 miejscami po przecinku, np. 3,9512.' };
  const value = Number(raw);
  if (!(value > 0) || value > 1000) return { ok: false, error: 'Kurs musi być większy od zera.' };
  return { ok: true, value };
}

/** Converts foreign cents to PLN cents using a rate with up to 4 decimals, rounding half away from zero. */
function convertCents(cents, rate) {
  if (!Number.isFinite(cents) || !Number.isFinite(rate)) return 0;
  const rateInt = Math.round(rate * 10000);
  const product = cents * rateInt;
  const sign = product < 0 ? -1 : 1;
  return sign * Math.round(Math.abs(product) / 10000);
}

function sumCents(values) {
  return values.reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0);
}

const plnFormatter = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true });

/** Formats cents as "1 234,56 zł". Uses a regular space for grouping so output is predictable. */
function formatMoney(cents, currency = 'zł') {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return '—';
  const text = plnFormatter.format(cents / 100).replace(/[  ]/g, ' ');
  // pl-PL skips grouping for 4-digit numbers; group consistently for readability in tables.
  const grouped = text.replace(/^(-?)(\d)(\d{3}),/, '$1$2 $3,');
  return `${grouped} ${currency}`;
}

/** Compact amount for small tiles: whole złoty ("1 235 zł"). */
function formatShort(cents) {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return '—';
  const zl = Math.round(Math.abs(cents) / 100);
  const grouped = String(zl).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${cents < 0 && zl > 0 ? '−' : ''}${grouped} zł`;
}

/** Value for <input> fields: "1234,56" or "" for null. */
function centsToInput(cents) {
  if (cents === null || cents === undefined) return '';
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

function formatRate(rate) {
  if (!Number.isFinite(rate)) return '—';
  return rate.toFixed(4).replace('.', ',');
}

function formatPercent(ratio, digits = 0) {
  if (!Number.isFinite(ratio)) return '—';
  return `${(ratio * 100).toFixed(digits).replace('.', ',')}%`;
}

return { parseAmount, parseRate, convertCents, sumCents, formatMoney, formatShort, centsToInput, formatRate, formatPercent };
})();

// ---- core/report.js ----
__modules['core/report.js'] = (() => {
const { monthKey, addMonths, formatDate, pad2, lastDayOfMonth } = __modules['core/dates.js'];
const { CARDS, CARD_NONE, targetInfo } = __modules['core/model.js'];
// Reports are counted from the start day (default the 10th) of a month to the day before it in the next month (the day the rotating
// cards are settled). The start day is one setting: state.settings.reportDay (1–28, changed in Ustawienia).

const REPORT_DAY = 10;
const MAX_REPORT_DAY = 28;

/** Start day of the report period for this data. */
function reportDay(state) {
  const d = state?.settings?.reportDay;
  return Number.isInteger(d) && d >= 1 && d <= MAX_REPORT_DAY ? d : REPORT_DAY;
}

/** Key of the report period a date belongs to: the month in which the period starts ('2026-12' = 10.12.2026 – 9.01.2027). */
function periodKey(date, day = REPORT_DAY) {
  return Number(date.slice(8, 10)) >= day ? monthKey(date) : addMonths(monthKey(date), -1);
}

function periodRange(key, day = REPORT_DAY) {
  return { from: `${key}-${pad2(day)}`, to: day === 1 ? lastDayOfMonth(key) : `${addMonths(key, 1)}-${pad2(day - 1)}` };
}

function periodLabel(key, day = REPORT_DAY) {
  const { from, to } = periodRange(key, day);
  return `${formatDate(from)} – ${formatDate(to)}`;
}

/** "od 10. do 9." – the period in words, for headings. */
function periodDays(day) {
  return day === 1 ? 'od 1. do końca miesiąca' : `od ${day}. do ${day - 1}.`;
}

/** Period keys from the first entry up to the one containing `today`, newest first. */
function periodKeys(state, today) {
  const day = reportDay(state);
  const current = periodKey(today, day);
  const first = state.transactions.reduce((m, t) => (t.date < m ? t.date : m), today);
  const keys = [];
  for (let k = current; k >= periodKey(first, day); k = addMonths(k, -1)) keys.push(k);
  return keys;
}

/** Spending from a virtual account or "Poza budżetem" – the only entries a rotating card could have paid. */
function canBeCardPayment(state, t) {
  if (t.type === 'spend') { const acc = state.accounts.find((a) => a.id === t.accountId); return Boolean(acc) && acc.location !== 'own'; } // pools and rotating accounts are not paid by card
  if (t.type === 'expense') return state.categories.find((c) => c.id === t.categoryId)?.special === 'outside';
  return false;
}

const isUnexplained = (state, t) => canBeCardPayment(state, t) && !t.card;

function rowLabel(state, t) {
  const parent = t.type === 'spend' ? state.accounts.find((a) => a.id === t.accountId) : state.categories.find((c) => c.id === t.categoryId);
  const name = t.type === 'spend' ? targetInfo(state, t.accountId).name : parent?.name ?? '?';
  const sub = t.subId ? parent?.subs?.find((x) => x.id === t.subId)?.name : null;
  return sub ? `${name} › ${sub}` : name;
}

/**
 * What to transfer to each rotating card for the period, and the spending nobody said anything about.
 * Pure memo: the amounts are already counted on the virtual accounts / in "Poza budżetem".
 */
function periodReport(state, key) {
  const { from, to } = periodRange(key, reportDay(state));
  const inPeriod = state.transactions.filter((t) => t.date >= from && t.date <= to && canBeCardPayment(state, t));
  const cards = CARDS.map((card) => {
    const byLabel = new Map();
    for (const t of inPeriod.filter((x) => x.card === card)) byLabel.set(rowLabel(state, t), (byLabel.get(rowLabel(state, t)) || 0) + t.amount);
    const rows = [...byLabel].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
    return { card, total: rows.reduce((s, r) => s + r.value, 0), rows };
  });
  const unexplained = inPeriod.filter((t) => !t.card).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
    .map((t) => ({ tx: t, label: rowLabel(state, t) }));
  return { key, from, to, cards, unexplained, unexplainedTotal: unexplained.reduce((s, r) => s + r.tx.amount, 0), notFromCard: inPeriod.filter((t) => t.card === CARD_NONE).length };
}

/**
 * Sets who paid an entry (a card name or CARD_NONE = "Poza budżetem"). Returns false when the entry does not exist,
 * or when "Poza budżetem" is chosen and the entry has no description (and none is given).
 */
function assignCard(state, txId, card, note = '') {
  const t = state.transactions.find((x) => x.id === txId);
  if (!t || !(CARDS.includes(card) || card === CARD_NONE)) return false;
  const text = String(note || '').trim().slice(0, 200);
  if (card === CARD_NONE && !text && !String(t.note || '').trim()) return false;
  if (text) t.note = t.note ? `${t.note} · ${text}` : text;
  t.card = card;
  return true;
}

/**
 * Money spent from each virtual account in the period (what has to be moved by hand from the savings, where it physically
 * lies, to the rotating account). Only accounts kept on OKO or ING; purchases from pools, rotating and physical accounts are not part of it.
 */
function virtualSpendReport(state, key) {
  const { from, to } = periodRange(key, reportDay(state));
  const byAccount = new Map();
  for (const t of state.transactions) {
    if (t.type !== 'spend' || t.date < from || t.date > to) continue;
    const acc = state.accounts.find((a) => a.id === t.accountId);
    if (!acc || acc.location === 'own') continue;
    const entry = byAccount.get(acc.id) || { id: acc.id, name: targetInfo(state, acc.id).name, color: acc.color, location: acc.location, total: 0, subs: new Map() };
    const sub = (t.subId && acc.subs?.find((x) => x.id === t.subId)?.name) || '';
    entry.total += t.amount;
    entry.subs.set(sub, (entry.subs.get(sub) || 0) + t.amount);
    byAccount.set(acc.id, entry);
  }
  const accounts = [...byAccount.values()]
    .map((e) => ({ ...e, rows: [...e.subs].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value) }))
    .sort((a, b) => b.total - a.total);
  const sum = (loc) => accounts.filter((a) => a.location === loc).reduce((n, a) => n + a.total, 0);
  return { key, from, to, accounts, totalOko: sum('oko'), totalIng: sum('ing'), total: accounts.reduce((n, a) => n + a.total, 0) };
}

return { REPORT_DAY, MAX_REPORT_DAY, reportDay, periodKey, periodRange, periodLabel, periodDays, periodKeys, canBeCardPayment, isUnexplained, periodReport, assignCard, virtualSpendReport };
})();

// ---- core/poolSync.js ----
__modules['core/poolSync.js'] = (() => {
const { SPECIAL_TARGETS, SNAPSHOT_FIELDS } = __modules['core/model.js'];
// OKO / ING / ŻR are bank balances typed in "Salda i waluty" (each save is stamped with `at`). Entries that move real money
// between those banks and other accounts and were added AFTER that save change the bank balance automatically:
//   • a transfer between accounts kept in different banks / physical places,
//   • a purchase paid straight from a savings pool (oszczędności, ING, ŻR).
// Computed on the fly (not written anywhere), so deleting, undoing or editing such an entry stays consistent, and typing the real
// balance again simply starts over. Snapshots saved before this feature have no stamp and are never adjusted.

const POOL_LABEL = { oko: 'OKO', ing: 'ING', zr: 'Żelazna rezerwa' };
const POOL_OF_TARGET = { '@savings': 'oko', '@ing': 'ing', '@zr': 'zr' };

/** The bank balance an account/pool sits in: 'oko' | 'ing' | 'zr', or null (physical account, rotating account: their own balances). */
function backingPool(state, id) {
  if (Object.hasOwn(SPECIAL_TARGETS, id)) return POOL_OF_TARGET[id];
  const acc = state.accounts.find((a) => a.id === id);
  return acc && (acc.location === 'oko' || acc.location === 'ing') ? acc.location : null;
}

/** Change of each bank balance caused by one entry, only the non-zero ones, e.g. { oko: -100000 }. */
function entryPoolDeltas(state, tx) {
  const deltas = {};
  const add = (pool, v) => { if (pool) deltas[pool] = (deltas[pool] || 0) + v; };
  if (tx.type === 'transfer') {
    add(backingPool(state, tx.accountId), -tx.amount);
    add(backingPool(state, tx.toAccountId), tx.amount);
  } else if (tx.type === 'spend' && Object.hasOwn(SPECIAL_TARGETS, tx.accountId)) {
    add(POOL_OF_TARGET[tx.accountId], -tx.amount);
  }
  return Object.fromEntries(Object.entries(deltas).filter(([, v]) => v !== 0));
}

/** Total change of one bank balance from entries added after `since` (ms) and dated up to `upto`. 0 when the balance has no stamp. */
function poolAdjustment(state, pool, since, upto) {
  if (!SNAPSHOT_FIELDS.includes(pool) || !Number.isFinite(since)) return 0;
  let sum = 0;
  for (const t of state.transactions) {
    if (!(t.at > since) || t.date > upto) continue;
    sum += entryPoolDeltas(state, t)[pool] || 0;
  }
  return sum;
}

return { POOL_LABEL, backingPool, entryPoolDeltas, poolAdjustment };
})();

// ---- core/calc.js ----
__modules['core/calc.js'] = (() => {
const { convertCents } = __modules['core/money.js'];
const { lastDayOfMonth, monthKey, monthsOfYear, addDays } = __modules['core/dates.js'];
const { SNAPSHOT_FIELDS, SET_BALANCE, ROTATING_TARGETS } = __modules['core/model.js'];
const { effectiveRate } = __modules['core/fx.js'];
const { periodKey, reportDay } = __modules['core/report.js'];
const { poolAdjustment } = __modules['core/poolSync.js'];
/** Balance of every virtual account after all transactions dated on or before `uptoDate` (null = all). */
function accountBalances(state, uptoDate = null) {
  const balances = new Map(state.accounts.map((a) => [a.id, a.opening]));
  for (const t of chronological(state.transactions)) {
    if (uptoDate && t.date > uptoDate) continue;
    if (t.type === SET_BALANCE) {
      if (balances.has(t.accountId)) balances.set(t.accountId, t.amount);
    } else if (t.type === 'deposit') add(balances, t.accountId, t.amount);
    else if (t.type === 'spend') add(balances, t.accountId, -t.amount);
    else if (t.type === 'transfer') {
      add(balances, t.accountId, -t.amount);
      add(balances, t.toAccountId, t.amount);
    }
  }
  return balances;
}

/**
 * Date order; a balance setting applies at the START of its day (before other entries that day),
 * so "saldo na 1.01.2027" is the opening state and January entries change it.
 */
function chronological(transactions) {
  return [...transactions].sort((a, b) => (a.date === b.date
    ? Number(b.type === SET_BALANCE) - Number(a.type === SET_BALANCE)
    : a.date.localeCompare(b.date)));
}

/** Latest balance setting for an account on exactly `date`, if any. */
function balanceSettingOn(state, accountId, date) {
  return state.transactions.find((t) => t.type === SET_BALANCE && t.accountId === accountId && t.date === date) || null;
}

function add(map, key, value) {
  if (map.has(key)) map.set(key, map.get(key) + value);
}

/** 'negative' below zero, 'low' at or under the warning threshold, otherwise 'ok'. Threshold 0 turns the low-balance warning off. */
function accountStatus(balance, threshold) {
  if (balance < 0) return 'negative';
  if (threshold > 0 && balance <= threshold) return 'low';
  return 'ok';
}

/** Income, outflow and the rest for one month (YYYY-MM). */
function monthStats(state, key) {
  const stats = {
    month: key, income: 0, incomeByPerson: { Adam: 0, Ada: 0 }, deposits: 0, fixed: 0, loans: 0,
    accountSpend: 0, outflow: 0, left: 0, entries: 0,
    byCategory: new Map(), depositsByAccount: new Map(), spendByAccount: new Map(),
    bySub: new Map(), // 'accountOrCategoryId/subId' (subId empty = no sub-category), spending only
  };
  const loanIds = new Set(state.categories.filter((c) => c.loan).map((c) => c.id));
  for (const t of state.transactions) {
    if (monthKey(t.date) !== key) continue;
    if (t.type === SET_BALANCE) continue; // corrections are not budget activity
    stats.entries += 1;
    switch (t.type) {
      case 'income':
        stats.income += t.amount;
        stats.incomeByPerson[t.person] = (stats.incomeByPerson[t.person] || 0) + t.amount;
        break;
      case 'deposit':
        stats.deposits += t.amount;
        inc(stats.depositsByAccount, t.accountId, t.amount);
        break;
      case 'spend':
        stats.accountSpend += t.amount;
        inc(stats.spendByAccount, t.accountId, t.amount);
        inc(stats.bySub, `${t.accountId}/${t.subId || ''}`, t.amount);
        break;
      case 'expense':
        stats.fixed += t.amount;
        if (loanIds.has(t.categoryId)) stats.loans += t.amount;
        inc(stats.byCategory, t.categoryId, t.amount);
        inc(stats.bySub, `${t.categoryId}/${t.subId || ''}`, t.amount);
        break;
      default:
        break; // transfers move money between accounts, they are not spending
    }
  }
  // Two views that must never be added together (that would count the same złoty twice):
  // outflow  = money leaving the monthly budget: deposits to virtual accounts + fixed expenses;
  // spending = money actually spent on things: fixed expenses + purchases paid from virtual accounts.
  stats.outflow = stats.deposits + stats.fixed;
  stats.spending = stats.fixed + stats.accountSpend;
  stats.left = stats.income - stats.outflow;
  // Deposits to virtual accounts may only come from the shared income, after fixed expenses.
  stats.toDistribute = stats.income - stats.fixed - stats.deposits;
  return stats;
}

function inc(map, key, value) {
  map.set(key, (map.get(key) || 0) + value);
}

/**
 * Bank/cash balances for a month. Each field carries forward the latest value entered
 * in that month or earlier, so a forgotten field does not drop to zero.
 */
function resolveSnapshot(state, key) {
  const result = {};
  for (const f of [...SNAPSHOT_FIELDS, 'usdRate', 'eurRate']) result[f] = { value: null, from: null, at: null };
  for (const sn of state.snapshots) {
    if (sn.month > key) break; // snapshots are kept sorted by month
    for (const f of Object.keys(result)) {
      if (sn[f] !== null && sn[f] !== undefined) result[f] = { value: sn[f], from: sn.month, at: sn.at ?? null };
    }
  }
  return result;
}

/**
 * Money on a rotating account (Adam / Ada) at the end of `date`.
 * base = opening pool + deposits, where a balance setting ("Ustaw salda") of V on day D makes the base V + what the card
 * had paid in D's report period before D (so history never changes when a balance is set later).
 * balance = base − what the card paid in the current report period (10th – 9th) so far; the missing part is
 * transferred on the 10th, so earlier periods are settled.
 */
function rotatingBalance(state, card, date) {
  const id = Object.keys(ROTATING_TARGETS).find((k) => ROTATING_TARGETS[k].card === card);
  const day = reportDay(state);
  const cardSpends = state.transactions.filter((t) => t.card === card && (t.type === 'spend' || t.type === 'expense'));
  const spentInPeriod = (period, untilDate, inclusive) => cardSpends
    .filter((t) => periodKey(t.date, day) === period && (inclusive ? t.date <= untilDate : t.date < untilDate))
    .reduce((s, t) => s + t.amount, 0);
  let base = state.settings.rotatingPool?.[card] ?? 0;
  // A transfer into the rotating account adds to its base, a transfer out of it takes from it (like a deposit / a withdrawal).
  const touches = (t) => t.date <= date && ((t.accountId === id && (t.type === 'deposit' || t.type === 'spend' || t.type === SET_BALANCE || t.type === 'transfer')) || (t.type === 'transfer' && t.toAccountId === id));
  const events = chronological(state.transactions.filter(touches));
  for (const e of events) {
    if (e.type === 'deposit') base += e.amount;
    else if (e.type === 'spend') base -= e.amount; // paid straight from the rotating account (not a card payment tagged on another account)
    else if (e.type === 'transfer') base += e.toAccountId === id ? e.amount : -e.amount;
    else base = e.amount + spentInPeriod(periodKey(e.date, day), e.date, false);
  }
  return base - spentInPeriod(periodKey(date, day), date, true);
}

/**
 * Full money position at the end of `key` month, or "now" when `uptoDate` is today.
 * razem = ING + OKO + accounts kept elsewhere + ŻR + cash in USD/EUR (in PLN).
 * Accounts on OKO/ING are already inside those bank balances, so they are not added twice.
 */
function position(state, { month, uptoDate = null, useSnapshotRates = false }) {
  const date = uptoDate || lastDayOfMonth(month);
  const balances = accountBalances(state, date);
  const sums = { oko: 0, ing: 0, own: 0 };
  // Removed accounts no longer count: a removed virtual account returns its money to the savings, a removed physical one drops out.
  for (const a of state.accounts) if (!a.deleted) sums[a.location] += balances.get(a.id);
  const snap = resolveSnapshot(state, month);
  // Bank balances (OKO / ING / ŻR) = the last typed value + transfers / pool purchases entered after it was typed (see poolSync.js).
  const val = (f) => (snap[f].value ?? 0) + (snap[f].value !== null ? poolAdjustment(state, f, snap[f].at, date) : 0);

  const rates = {};
  for (const cur of ['USD', 'EUR']) {
    const snapRate = snap[`${cur.toLowerCase()}Rate`].value;
    const current = effectiveRate(state.fx[cur]);
    rates[cur] = useSnapshotRates && snapRate ? { rate: snapRate, source: 'snapshot', date: null } : current;
  }
  const usdPLN = rates.USD.rate ? convertCents(val('usd'), rates.USD.rate) : 0;
  const eurPLN = rates.EUR.rate ? convertCents(val('eur'), rates.EUR.rate) : 0;
  const missingRates = ['USD', 'EUR'].filter((c) => !rates[c].rate && val(c.toLowerCase()) > 0);

  const rotatingBy = { Adam: rotatingBalance(state, 'Adam', date), Ada: rotatingBalance(state, 'Ada', date) };
  const rotating = rotatingBy.Adam + rotatingBy.Ada;

  const oko = val('oko');
  const ing = val('ing');
  const zr = val('zr');
  const virtualTotal = sums.oko + sums.ing; // physical (own) accounts are counted separately
  return {
    month, date, balances, snapshot: snap, rates, missingRates,
    oko, ing, zr, usd: val('usd'), eur: val('eur'), usdPLN, eurPLN,
    virtualOnOko: sums.oko, virtualOnIng: sums.ing, virtualOwn: sums.own, virtualTotal,
    savings: oko - sums.oko,
    ingFree: ing - sums.ing,
    cash: zr + usdPLN + eurPLN,
    rotating, rotatingBy,
    total: ing + oko + sums.own + zr + usdPLN + eurPLN + rotating,
    hasSnapshot: SNAPSHOT_FIELDS.some((f) => snap[f].value !== null),
  };
}

/** Aggregated stats for a calendar year. */
function yearStats(state, year) {
  const months = monthsOfYear(year).map((k) => monthStats(state, k));
  const totals = {
    income: 0, incomeAdam: 0, incomeAda: 0, deposits: 0, fixed: 0, loans: 0, accountSpend: 0, outflow: 0, spending: 0, left: 0,
    byCategory: new Map(), depositsByAccount: new Map(), spendByAccount: new Map(), bySub: new Map(),
  };
  for (const m of months) {
    totals.income += m.income;
    totals.incomeAdam += m.incomeByPerson.Adam || 0;
    totals.incomeAda += m.incomeByPerson.Ada || 0;
    totals.deposits += m.deposits;
    totals.fixed += m.fixed;
    totals.loans += m.loans;
    totals.accountSpend += m.accountSpend;
    totals.outflow += m.outflow;
    totals.spending += m.spending;
    totals.left += m.left;
    for (const [k, v] of m.byCategory) inc(totals.byCategory, k, v);
    for (const [k, v] of m.depositsByAccount) inc(totals.depositsByAccount, k, v);
    for (const [k, v] of m.bySub) inc(totals.bySub, k, v);
    for (const [k, v] of m.spendByAccount) inc(totals.spendByAccount, k, v);
  }
  return { year, months, totals };
}

/** Years that have any transaction or snapshot, plus the current year. */
function availableYears(state, currentYear) {
  const years = new Set([currentYear]);
  for (const t of state.transactions) years.add(Number(t.date.slice(0, 4)));
  for (const s of state.snapshots) years.add(Number(s.month.slice(0, 4)));
  return [...years].sort((a, b) => b - a);
}

/**
 * How full an account is: current balance as a share of what was available this month
 * (balance at the start of the month + deposits + transfers in). Used for the small bars.
 */
function accountFill(state, account, today) {
  const key = monthKey(today);
  const monthStart = `${key}-01`;
  const balance = accountBalances(state, today).get(account.id) ?? 0;
  const before = accountBalances(state, addDays(monthStart, -1)).get(account.id) ?? 0;
  let available = Math.max(before, 0);
  for (const t of state.transactions) {
    if (t.date < monthStart || t.date > today) continue;
    if (t.type === 'deposit' && t.accountId === account.id) available += t.amount;
    else if (t.type === 'transfer' && t.toAccountId === account.id) available += t.amount;
  }
  available = Math.max(available, balance, 1);
  return { balance, available, fraction: Math.min(1, Math.max(0, balance / available)) };
}

/** Monthly category limit: share used and level ('ok' < 80%, 'warn' from 80%, 'over' above the limit). */
function limitStatus(spent, limit) {
  if (!limit || limit <= 0) return { level: 'none', fraction: 0, left: null };
  const fraction = spent / limit;
  const level = spent > limit ? 'over' : fraction >= 0.8 ? 'warn' : 'ok';
  return { level, fraction: Math.min(1, fraction), left: limit - spent };
}

/** The `count` most recently added entries (not balance settings), newest first; `by` limits them to one person's. */
function recentEntries(state, { count = 5, by = null } = {}) {
  return state.transactions
    .filter((t) => t.type !== SET_BALANCE && (!by || t.by === by))
    .sort((a, b) => (b.at || 0) - (a.at || 0) || b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
    .slice(0, count);
}

return { accountBalances, balanceSettingOn, accountStatus, monthStats, resolveSnapshot, rotatingBalance, position, yearStats, availableYears, accountFill, limitStatus, recentEntries };
})();

// ---- views/common.js ----
__modules['views/common.js'] = (() => {
const { iconSvg, iconKeysFor, iconChoices, isIconKey } = __modules['ui/iconset.js'];
const { h } = __modules['ui/dom.js'];
const { accountIcon } = __modules['ui/icons.js'];
const { formatMoney } = __modules['core/money.js'];
const { accountStatus } = __modules['core/calc.js'];
const { LOCATIONS, PALETTE, isPhysical, SPECIAL_TARGETS, ROTATING_TARGETS, targetInfo } = __modules['core/model.js'];
const STATUS_LABEL = { negative: 'Na minusie', low: 'Kończą się środki', ok: 'OK' };
const STATUS_ICON = { negative: '⛔', low: '⚠', ok: '✓' };

function section(title, ...children) {
  return h('section', { class: 'card' }, title ? h('h2', { class: 'card__title' }, title) : null, ...children);
}

// Meaning color of a KPI, so income/expenses/savings look the same on every screen.
const KPI_KINDS = [
  [/do rozdysponowania|zostało/i, 'free'],
  [/przych|wspólnie/i, 'income'],
  [/wpłaty na konta/i, 'deposit'],
  [/wydane z kont|faktycznie/i, 'spend'],
  [/wydatki|kredyty/i, 'fixed'],
];

function kpi(label, cents, { hint, tone, big = false, id, kind } = {}) {
  const toneClass = tone || (cents < 0 ? 'neg' : '');
  const k = kind || KPI_KINDS.find(([re]) => re.test(label))?.[1] || 'balance';
  return h('div', { class: `kpi kpi--${k}${big ? ' kpi--big' : ''}`, id },
    h('span', { class: 'kpi__label' }, label),
    h('span', { class: `kpi__value ${toneClass ? `is-${toneClass}` : ''}`, 'data-cents': cents }, formatMoney(cents)),
    hint ? h('span', { class: 'kpi__hint' }, hint) : null);
}

/**
 * Row of color swatches (radio buttons) plus one "any color" swatch that opens the system color picker.
 * The chosen color is the value of the radio group `name`, so forms read it with FormData as before.
 */
function colorPicker({ name = 'color', value, id = 'color' }) {
  const isPreset = (c) => PALETTE.some((p) => p.toLowerCase() === String(c).toLowerCase());
  const custom = value && !isPreset(value) ? String(value) : null;
  const radio = h('input', { type: 'radio', name, value: custom || '#ffffff', checked: Boolean(custom), 'aria-label': 'Własny kolor' });
  const dot = h('span', { class: `swatch__dot swatch__dot--custom${custom ? ' is-set' : ''}`, style: custom ? `background:${custom}` : '' });
  const picker = h('input', {
    type: 'color', class: 'swatch__picker', id: `${id}-custom`, value: custom || '#22d3ee', 'aria-label': 'Wybierz dowolny kolor',
    oninput: (e) => { radio.value = e.target.value; radio.checked = true; e.target.closest('label').style.setProperty('--sw', e.target.value); dot.style.background = e.target.value; dot.classList.add('is-set'); },
  });
  return h('fieldset', { class: 'swatches', id },
    h('legend', {}, 'Kolor'),
    h('div', { class: 'swatches__list' },
      PALETTE.map((c, i) => h('label', { class: 'swatch', style: `--sw:${c}`, title: c },
        h('input', { type: 'radio', name, value: c, checked: c.toLowerCase() === String(value).toLowerCase() || (!value && i === 0), 'aria-label': `Kolor ${i + 1}` }),
        h('span', { class: 'swatch__dot' }))),
      h('label', { class: 'swatch swatch--custom', style: `--sw:${custom || '#ffffff'}`, title: 'Dowolny kolor' }, radio, dot, picker)));
}

/**
 * Icon choice for an account: "Automatyczna" (empty value) plus every available icon, drawn in the account's own colour.
 * The value is read with FormData as `icon`.
 */
function iconPicker({ account, id = 'icon', name = 'icon' }) {
  const current = isIconKey(account.icon) ? account.icon : '';
  const auto = iconKeysFor({ ...account, icon: null });
  const option = (value, label, keys) => h('label', { class: 'iconpick__opt', title: label },
    h('input', { type: 'radio', name, value, checked: value === current }),
    h('span', { class: 'iconpick__face', style: `color:${account.color}`, html: [].concat(keys).map(iconSvg).join('') }),
    h('span', { class: 'sr-only' }, label));
  // Collapsed by default (it is long); the radios stay in the form, so saving works whether it is open or not.
  return h('details', { class: 'iconpick field--wide', id },
    h('summary', { class: 'iconpick__summary' }, h('span', { class: 'iconpick__now', style: `color:${account.color}`, 'aria-hidden': 'true', html: [].concat(current ? [current] : auto).map(iconSvg).join('') }), 'Zmień ikonę'),
    h('div', { class: 'iconpick__list', role: 'radiogroup', 'aria-label': 'Ikona' }, option('', 'Automatyczna', auto), iconChoices().map(([key, label]) => option(key, label, key))));
}

/** Glowing indicator: green when paid, red when not. Never color-only: the row also says it in words. */
function paidDot(paid, idle = false) {
  return h('span', { class: `paid-dot ${idle ? 'is-idle' : paid ? 'is-paid' : 'is-unpaid'}`, 'aria-hidden': 'true' });
}

/** Thin progress bar in a given color (width = fraction 0..1). */
function miniBar(fraction, color, level = 'ok') {
  return h('span', { class: `minibar minibar--${level}`, 'aria-hidden': 'true', style: `--bar:${color}` }, h('i', { style: `width:${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%` }));
}

/** Card with balance and a colored warning. `used` = account has history; an unused empty account is not a warning. */
function accountCard(account, balance, used = true, fill = null) {
  const status = !used && balance === 0 ? 'empty' : accountStatus(balance, account.threshold);
  return h('article', { class: `acc-card acc-card--${status}`, 'data-account': account.id, title: LOCATIONS[account.location], style: `--ac:${account.color}` },
    accountIcon(account),
    h('h3', { class: 'acc-card__name' }, account.name),
    status === 'low' || status === 'negative' ? h('span', { class: `badge badge--${status} acc-card__badge`, title: STATUS_LABEL[status] }, STATUS_ICON[status]) : null,
    h('span', { class: 'acc-card__balance', 'data-cents': balance }, formatMoney(balance)),
    fill ? miniBar(fill.fraction, account.color, status === 'negative' ? 'bad' : status === 'low' ? 'warn' : 'ok') : null);
}

/**
 * An account the user hid on the home screen stays hidden only while it is fine: once its balance is at or below its
 * alarm threshold (or negative) it comes back, so the warning is never lost. Hiding changes nothing in the calculations.
 */
const hiddenOnHome = (account, balance) => account.hidden === true && accountStatus(balance, account.threshold) === 'ok';

const activeAccounts = (state) => state.accounts.filter((a) => !a.archived && !a.deleted);
const virtualAccounts = (state) => activeAccounts(state).filter((a) => !isPhysical(a));
const physicalAccounts = (state) => activeAccounts(state).filter(isPhysical);
const activeCategories = (state) => state.categories.filter((c) => !c.archived);

function emptyState(text, action) {
  return h('div', { class: 'empty' }, h('p', {}, text), action || null);
}

/**
 * Every place money can be moved from or to, grouped: virtual accounts, physical accounts, savings pools (OKO / ING / ŻR)
 * and the rotating accounts. `keep` = ids that stay selectable even when archived (an old entry being edited).
 */
function endpointGroups(state, keep = []) {
  const live = state.accounts.filter((a) => !a.deleted && (!a.archived || keep.includes(a.id)));
  const pick = (list) => list.map((a) => [a.id, targetInfo(state, a.id).name]);
  const pool = (obj) => Object.entries(obj).map(([id, t]) => [id, t.name]);
  return [
    ['Konta wirtualne', pick(live.filter((a) => !isPhysical(a)))],
    ['Konta fizyczne', pick(live.filter(isPhysical))],
    ['Oszczędności i rezerwy', pool(SPECIAL_TARGETS)],
    ['Konta rotacyjne', pool(ROTATING_TARGETS)],
  ].filter(([, opts]) => opts.length);
}

/** Compact dropdown with groups (used where a row of chips would be too long for a phone). */
function endpointSelect({ id, name, value, groups, onchange, placeholder = 'Wybierz…' }) {
  return h('select', { id, name, onchange: (e) => onchange(e.target.value) },
    h('option', { value: '', selected: !value }, placeholder),
    groups.map(([label, opts]) => h('optgroup', { label }, opts.map(([v, text]) => h('option', { value: v, selected: v === value }, text)))));
}

/** Radio buttons shown as clickable chips – every option visible at once, no dropdown. options: [[value, label, color?]] */
function chipGroup({ legend, id, name, options, value, onchange, error }) {
  return h('fieldset', { class: 'chips', id, 'aria-describedby': `${id}-err`, 'aria-invalid': error ? 'true' : null },
    h('legend', {}, legend),
    h('div', { class: 'chips__list' }, options.map(([v, label, color, item]) => h('label', { class: `chip${v === value ? ' is-active' : ''}` },
      h('input', { type: 'radio', name, value: v, checked: v === value, onchange: () => onchange(v) }),
      item ? accountIcon({ ...item, color }, 'sm') : color ? h('span', { class: 'acc-card__dot', style: `background:${color};color:${color}`, 'aria-hidden': 'true' }) : null,
      label))),
    h('p', { class: 'field__error', id: `${id}-err`, role: error ? 'alert' : null }, error || ''));
}

return { STATUS_LABEL, STATUS_ICON, section, kpi, colorPicker, iconPicker, paidDot, miniBar, accountCard, hiddenOnHome, activeAccounts, virtualAccounts, physicalAccounts, activeCategories, emptyState, endpointGroups, endpointSelect, chipGroup };
})();

// ---- core/accounts.js ----
__modules['core/accounts.js'] = (() => {
const { accountBalances } = __modules['core/calc.js'];
const { accountUsage, cleanTransaction, validateTransaction, validateAccountInput, newId } = __modules['core/model.js'];
// Removing and restoring accounts.
//  - An account that was never used (no entries, no opening balance) is removed completely.
//  - An account with history is only marked `deleted`: it disappears from lists and sums, but its entries stay,
//    so statistics and past months keep showing it as "Nazwa (usunięte)". It can be restored.
//  - The balance can be moved to another account first (a normal transfer entry), or left to vanish from the sums.

/** What deleting would do: used by the confirmation window. */
function deletionPlan(state, accountId, today) {
  const account = state.accounts.find((a) => a.id === accountId && !a.deleted);
  if (!account) return null;
  const balance = accountBalances(state, today).get(accountId) ?? 0;
  const entries = accountUsage(state, accountId);
  return {
    account, balance, entries,
    mode: entries === 0 && account.opening === 0 ? 'remove' : 'hide',
    targets: state.accounts.filter((a) => a.id !== accountId && !a.deleted && !a.archived),
  };
}

/**
 * Deletes an account. `moveTo` = id of the account that receives the balance (omit to let the balance disappear).
 * Mutates `state`. Returns { error } or { mode: 'remove' | 'hide', moved: cents }.
 */
function deleteAccount(state, accountId, { moveTo = null, today, by = null, now = Date.now() }) {
  const plan = deletionPlan(state, accountId, today);
  if (!plan) return { error: 'Nie znaleziono konta.' };
  let moved = 0;
  if (moveTo && plan.balance !== 0) {
    if (!plan.targets.some((a) => a.id === moveTo)) return { error: 'Wybierz inne konto, na które przenieść saldo.' };
    const from = plan.balance > 0 ? accountId : moveTo;
    const to = plan.balance > 0 ? moveTo : accountId;
    const tx = cleanTransaction({ id: newId('tx'), type: 'transfer', date: today, amount: Math.abs(plan.balance), note: `Usunięcie konta „${plan.account.name}”`, accountId: from, toAccountId: to, by, at: now });
    const problem = validateTransaction(tx, state);
    if (problem) return { error: problem };
    state.transactions.push(tx);
    moved = plan.balance;
  }
  state.recurring = state.recurring.filter((r) => r.accountId !== accountId); // standing entries for it make no sense any more
  if (plan.mode === 'remove') state.accounts = state.accounts.filter((a) => a.id !== accountId);
  else Object.assign(state.accounts.find((a) => a.id === accountId), { deleted: true });
  return { mode: plan.mode, moved };
}

/** Brings a removed account back. Returns an error message or null. */
function restoreAccount(state, accountId) {
  const account = state.accounts.find((a) => a.id === accountId && a.deleted);
  if (!account) return 'Nie znaleziono usuniętego konta.';
  const problem = validateAccountInput(account, state, accountId);
  if (problem) return problem;
  account.deleted = false;
  return null;
}

return { deletionPlan, deleteAccount, restoreAccount };
})();

// ---- core/afterBalances.js ----
__modules['core/afterBalances.js'] = (() => {
const { targetInfo, isRotatingTarget, isSpecialTarget, ROTATING_TARGETS } = __modules['core/model.js'];
const { accountBalances, rotatingBalance, position } = __modules['core/calc.js'];
const { entryPoolDeltas, POOL_LABEL } = __modules['core/poolSync.js'];
const { monthKey } = __modules['core/dates.js'];
const POOL_ID = { '@savings': 'oko', '@ing': 'ing', '@zr': 'zr' };

/**
 * Balances of every account touched by an entry, as they are once it is saved (state must already contain it):
 * [{ name, balance }]. Includes the bank balance (OKO / ING / ŻR) when the entry moves real money in or out of it.
 * Only entries that involve accounts (deposit, spend, transfer, balance setting) have a result.
 */
function balancesAfter(state, tx, today) {
  if (!['deposit', 'spend', 'transfer', 'setbalance'].includes(tx.type)) return [];
  const asOf = tx.date > today ? tx.date : today;
  const bal = accountBalances(state, asOf);
  const pos = position(state, { month: monthKey(asOf), uptoDate: asOf });
  const out = [];
  const seenPools = new Set();
  for (const id of [...new Set([tx.accountId, tx.toAccountId].filter(Boolean))]) {
    if (isRotatingTarget(id)) out.push({ name: targetInfo(state, id).name, balance: rotatingBalance(state, ROTATING_TARGETS[id].card, asOf) });
    else if (isSpecialTarget(id)) { seenPools.add(POOL_ID[id]); out.push({ name: `${POOL_LABEL[POOL_ID[id]]} (bank)`, balance: pos[POOL_ID[id]] }); } else if (bal.has(id)) out.push({ name: targetInfo(state, id).name, balance: bal.get(id) });
  }
  for (const pool of Object.keys(entryPoolDeltas(state, tx))) {
    if (!seenPools.has(pool)) out.push({ name: `${POOL_LABEL[pool]} (bank)`, balance: pos[pool] });
  }
  return out;
}

return { balancesAfter };
})();

// ---- views/entryForm.js ----
__modules['views/entryForm.js'] = (() => {
const { h, field, toast } = __modules['ui/dom.js'];
const { parseAmount, centsToInput, formatMoney } = __modules['core/money.js'];
const { todayISO, isValidDate, monthKey, monthLabel, addDays, formatDate } = __modules['core/dates.js'];
const { monthStats, accountBalances, rotatingBalance } = __modules['core/calc.js'];
const { TX_TYPES, PEOPLE, entryProblem, cleanTransaction, newId, SPECIAL_TARGETS, ROTATING_TARGETS, targetInfo, CARDS, CARD_NONE, CARD_NONE_LABEL, SET_BALANCE } = __modules['core/model.js'];
const { update, getState } = __modules['store.js'];
const { getPref } = __modules['prefs.js'];
const { entryPoolDeltas } = __modules['core/poolSync.js'];
const { balancesAfter } = __modules['core/afterBalances.js'];
const { activeAccounts, activeCategories, chipGroup, endpointGroups, endpointSelect } = __modules['views/common.js'];
// Remember the last type/date so adding several entries in a row is quick.
const lastAdd = { type: null, date: null };

const TYPE_SHORT = { income: 'Przychód', deposit: 'Wpłata na konto', spend: 'Wydatek z konta', expense: 'Wydatek stały', transfer: 'Przeniesienie', [SET_BALANCE]: 'Stan konta' };
const TYPE_TITLE = { [SET_BALANCE]: 'Kwota, która już jest na koncie – nie jest przychodem ani wpłatą i nie trafia do statystyk' };

/**
 * Form for adding or editing a transaction.
 * opts: { tx (for editing), idPrefix, onDone, defaultType }
 */
function entryForm({ tx = null, idPrefix = 'f', onDone = null, defaultType = 'spend' } = {}) {
  const state = getState();
  const values = tx
    ? { ...tx, amountText: centsToInput(tx.amount) }
    : { type: lastAdd.type || defaultType, date: lastAdd.date || todayISO(), amountText: '', person: 'Adam', accountId: '', toAccountId: '', categoryId: '', subId: '', card: '', note: '' };
  const errors = {};
  const root = h('form', { class: 'entry-form', novalidate: true, 'aria-label': tx ? 'Edycja wpisu' : 'Nowy wpis' });

  // Accounts that are archived stay selectable when editing an old entry that uses them.
  const accountOpts = () => {
    const list = state.accounts.filter((a) => (!a.archived && !a.deleted) || a.id === values.accountId || a.id === values.toAccountId);
    const opts = list.map((a) => [a.id, targetInfo(state, a.id).name, a.color, a]);
    return values.type === 'deposit' ? [...opts, ...Object.entries({ ...SPECIAL_TARGETS, ...ROTATING_TARGETS }).map(([id, t]) => [id, t.name, t.color, { id, name: t.name }])] : opts;
  };
  const categoryOpts = () => {
    const list = state.categories.filter((c) => !c.archived || c.id === values.categoryId);
    return list.map((c) => [c.id, c.name]);
  };

  function render() {
    root.replaceChildren(...[
      h('fieldset', { class: 'segmented' },
        h('legend', { class: 'sr-only' }, 'Rodzaj wpisu'),
        [...Object.keys(TX_TYPES), SET_BALANCE].map((type) => h('label', { class: `segmented__opt${values.type === type ? ' is-active' : ''}`, title: TX_TYPES[type] || TYPE_TITLE[type] },
          h('input', { type: 'radio', name: `${idPrefix}-type`, value: type, checked: values.type === type, onchange: () => { values.type = type; clearErrors(); render(); root.querySelector(`input[name="${idPrefix}-type"][value="${type}"]`)?.focus(); } }),
          TYPE_SHORT[type]))),
      ...typeFields(),
      ...cardGroup(`${idPrefix}`),
      h('div', { class: 'form-grid' },
        field({ label: values.type === SET_BALANCE ? 'Stan od dnia' : 'Data', id: `${idPrefix}-date`, error: errors.date, input: h('input', { type: 'date', value: values.date, required: true, oninput: (e) => { values.date = e.target.value; updateAvail(); } }) }),
        field({ label: values.type === SET_BALANCE ? 'Kwota na koncie teraz (zł)' : 'Kwota (zł)', id: `${idPrefix}-amount`, error: errors.amount, input: h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'np. 250,00', value: values.amountText, required: true, oninput: (e) => { values.amountText = e.target.value; updateAvail(); } }) }),
        field({ label: (values.type === 'expense' && state.categories.find((c) => c.id === values.categoryId)?.special === 'outside') || values.card === CARD_NONE || (values.type === 'spend' && isPool(values.accountId)) ? 'Opis (obowiązkowy)' : 'Opis (opcjonalnie)', id: `${idPrefix}-note`, input: h('input', { type: 'text', maxlength: 200, placeholder: values.type === 'spend' ? 'np. paliwo, naprawa' : '', value: values.note, oninput: (e) => { values.note = e.target.value; } }) })),
      availEl,
      errors.form ? h('p', { class: 'form-error', role: 'alert' }, errors.form) : null,
      h('div', { class: 'form-actions' },
        h('button', { type: 'submit', class: 'btn btn--primary' }, tx ? 'Zapisz zmiany' : values.type === SET_BALANCE ? 'Zapisz stan konta' : 'Dodaj wpis'),
        tx ? h('button', { type: 'button', class: 'btn', onclick: () => onDone && onDone() }, 'Anuluj') : null),
    ].filter(Boolean));
    updateAvail();
  }

  const parentOf = (id) => (values.type === 'spend' ? state.accounts.find((a) => a.id === id) : values.type === 'expense' ? state.categories.find((c) => c.id === id) : null);
  const subGroup = (p) => {
    const parent = parentOf(values.type === 'spend' ? values.accountId : values.categoryId);
    if (!parent || !parent.subs.length) return [];
    return [chipGroup({ legend: 'Podkategoria (opcjonalnie)', id: `${p}-sub`, name: `${p}-sub`, options: [['', 'brak'], ...parent.subs.map((x) => [x.id, x.name])], value: values.subId || '', onchange: (x) => { values.subId = x; render(); } })];
  };

  const cardGroup = (p) => {
    const acc = values.type === 'spend' ? state.accounts.find((a) => a.id === values.accountId) : null;
    const outside = values.type === 'expense' && state.categories.find((c) => c.id === values.categoryId)?.special === 'outside';
    if (!outside && (!acc || acc.location === 'own')) return [];
    return [chipGroup({ legend: 'Zapłacono z konta rotacyjnego (bez wyboru = do wyjaśnienia)', id: `${p}-card`, name: `${p}-card`, options: [['', 'brak'], ...CARDS.map((c) => [c, c]), [CARD_NONE, `${CARD_NONE_LABEL} (opis obowiązkowy)`]], value: values.card || '', onchange: (x) => { values.card = x; render(); } })];
  };

  // Re-render after picking a chip and keep keyboard focus on the chosen option.
  const pick = (key, name) => (v) => {
    values[key] = v;
    if (key === 'accountId' || key === 'categoryId') values.subId = parentOf(v)?.defaultSub || ''; // the default sub-category is only a suggestion
    render();
    root.querySelector(`input[name="${name}"][value="${CSS.escape(v)}"]`)?.focus();
  };

  /** How much shared income is still free in the entry's month (deposits come only from shared income). */
  function available() {
    if (!isValidDate(values.date)) return null;
    const key = monthKey(values.date);
    let free = monthStats(state, key).toDistribute;
    if (tx && tx.type === 'deposit' && monthKey(tx.date) === key) free += tx.amount; // editing: don't count itself
    return { key, free };
  }

  const availEl = h('div', { class: 'avail', id: `${idPrefix}-avail`, 'aria-live': 'polite' });
  function updateAvail() {
    const a = available();
    if (values.type === SET_BALANCE) {
      const parsed = parseAmount(values.amountText, { allowNegative: true });
      const rot = Object.hasOwn(ROTATING_TARGETS, values.accountId);
      if (!values.accountId || !isValidDate(values.date)) { availEl.replaceChildren(); return; }
      const dayBefore = addDays(values.date, -1);
      const now = rot ? rotatingBalance(state, ROTATING_TARGETS[values.accountId].card, dayBefore) : accountBalances(state, dayBefore).get(values.accountId) ?? 0;
      availEl.className = 'avail';
      availEl.replaceChildren(h('span', {}, `Przed ${formatDate(values.date)}: `), h('strong', { 'data-cents': now }, formatMoney(now)),
        parsed.ok && parsed.value !== null ? h('span', {}, ' · po wpisie: ', h('strong', { 'data-cents': parsed.value }, formatMoney(parsed.value))) : null);
      return;
    }
    if (values.type !== 'deposit' || !a) { availEl.replaceChildren(); return; }
    const amount = parseAmount(values.amountText);
    const after = a.free - (amount.ok && amount.value ? amount.value : 0);
    availEl.className = `avail${after < 0 ? ' avail--over' : ''}`;
    availEl.replaceChildren(...[
      h('span', {}, `Do rozdysponowania (${monthLabel(a.key)}): `), h('strong', { 'data-cents': a.free }, formatMoney(a.free)),
      amount.ok && amount.value ? h('span', {}, ` · po tej wpłacie: `, h('strong', { 'data-cents': after }, formatMoney(after))) : null,
      after < 0 ? h('span', { class: 'avail__warn' }, ' ⚠ Wpłacasz więcej niż zostało z przychodów wspólnych.') : null].filter(Boolean));
  }

  const isPool = (id) => Object.hasOwn(SPECIAL_TARGETS, id) || Object.hasOwn(ROTATING_TARGETS, id);
  const spendPoolHint = (id) => (Object.hasOwn(ROTATING_TARGETS, id)
    ? 'Obniża saldo konta rotacyjnego od razu. Opis jest obowiązkowy (to wydatek poza kategoriami).'
    : 'Wydatek z oszczędności / ING / ŻR: liczy się w statystykach, a opis jest obowiązkowy. Saldo banku zmniejszy się automatycznie (liczone od ostatniego zapisu sald).');

  /** Plain-words effect of the chosen transfer (what it changes and what stays a memo). */
  function transferHint(v) {
    const base = transferHintBase(v);
    const moves = v.accountId && v.toAccountId && Object.keys(entryPoolDeltas(getState(), { type: 'transfer', amount: 1, accountId: v.accountId, toAccountId: v.toAccountId })).length;
    return moves ? `${base} Saldo banku (OKO / ING / ŻR) zmieni się przy tym automatycznie o tę kwotę (liczone od ostatniego zapisu sald).` : base;
  }
  function transferHintBase(v) {
    if (!v.accountId || !v.toAccountId) return 'Przeniesienie zmienia salda wybranych kont. Oszczędności, ING i ŻR to pule: ich saldo wpisujesz w „Ustaw salda”.';
    const rot = (id) => Object.hasOwn(ROTATING_TARGETS, id);
    const pool = (id) => Object.hasOwn(SPECIAL_TARGETS, id);
    if (pool(v.accountId) && pool(v.toAccountId)) return 'Między oszczędnościami, ING i ŻR nie ma czego zapisać: zmień ich salda w „Ustaw salda”.';
    if (rot(v.accountId) || rot(v.toAccountId)) return 'Zmienia saldo konta rotacyjnego (i drugiego konta, jeśli ma saldo). Saldo banku (OKO / ING / ŻR) zmieni się automatycznie, jeśli pieniądze są w którymś z nich.';
    if (pool(v.accountId) || pool(v.toAccountId)) return 'Zmienia saldo konta wirtualnego; saldo banku (OKO / ING / ŻR) zmieni się automatycznie.';
    return 'Zmienia salda obu kont.';
  }

  function typeFields() {
    const p = idPrefix;
    switch (values.type) {
      case 'income':
        return [chipGroup({ legend: 'Czyj przychód', id: `${p}-person`, name: `${p}-person`, options: PEOPLE.map((x) => [x, x]), value: values.person, onchange: pick('person', `${p}-person`) })];
      case 'spend':
        // any account, savings pool or rotating account: a grouped dropdown instead of a long row of chips
        return [
          field({ label: 'Z konta', id: `${p}-account`, error: errors.account, input: endpointSelect({ id: `${p}-account`, name: `${p}-account`, value: values.accountId, groups: endpointGroups(state, [values.accountId]), onchange: (x) => { values.accountId = x; render(); } }) }),
          ...(isPool(values.accountId) ? [h('p', { class: 'field__hint' }, spendPoolHint(values.accountId))] : subGroup(p))];
      case 'deposit':
        if (!activeAccounts(state).length) return [h('p', { class: 'form-error' }, 'Najpierw dodaj konto wirtualne w zakładce „Konta”.')];
        return [chipGroup({ legend: 'Na konto', id: `${p}-account`, name: `${p}-account`, options: accountOpts(), value: values.accountId, error: errors.account, onchange: pick('accountId', `${p}-account`) })];
      case 'expense':
        if (!activeCategories(state).length) return [h('p', { class: 'form-error' }, 'Najpierw dodaj kategorię w zakładce „Konta”.')];
        return [chipGroup({ legend: 'Kategoria', id: `${p}-category`, name: `${p}-category`, options: categoryOpts(), value: values.categoryId, error: errors.category, onchange: pick('categoryId', `${p}-category`) }), ...subGroup(p)];
      case SET_BALANCE: {
        const groups = endpointGroups(state, [values.accountId]).filter(([label]) => label !== 'Oszczędności i rezerwy');
        return [
          field({ label: 'Konto', id: `${p}-account`, error: errors.account, input: endpointSelect({ id: `${p}-account`, name: `${p}-account`, value: values.accountId, groups, onchange: (x) => { values.accountId = x; render(); } }) }),
          h('p', { class: 'field__hint' }, 'Wpisz, ile pieniędzy już jest na koncie. To nie jest przychód ani wpłata: nie wchodzi do statystyk ani do „do rozdysponowania”, tylko ustawia saldo od tego dnia. Saldo oszczędności (OKO), ING i ŻR wpiszesz w ', h('a', { href: '#balances' }, 'Salda i waluty'), '.')];
      }
      case 'transfer':
        return [
          // dropdowns with groups: every account, the savings pools and the rotating accounts, without a wall of chips
          field({ label: 'Z konta', id: `${p}-from`, error: errors.account, input: endpointSelect({ id: `${p}-from`, name: `${p}-from`, value: values.accountId, groups: endpointGroups(state, [values.accountId, values.toAccountId]), onchange: (x) => { values.accountId = x; render(); } }) }),
          field({ label: 'Na konto', id: `${p}-to`, error: errors.toAccount, input: endpointSelect({ id: `${p}-to`, name: `${p}-to`, value: values.toAccountId, groups: endpointGroups(state, [values.accountId, values.toAccountId]), onchange: (x) => { values.toAccountId = x; render(); } }) }),
          h('p', { class: 'field__hint' }, transferHint(values)),
        ];
      default:
        return [];
    }
  }

  function clearErrors() {
    for (const k of Object.keys(errors)) delete errors[k];
  }

  root.addEventListener('submit', (e) => {
    e.preventDefault();
    clearErrors();
    const isBalance = values.type === SET_BALANCE; // a balance may be zero or negative
    const amount = parseAmount(values.amountText, { allowNegative: isBalance });
    if (!amount.ok) errors.amount = amount.error;
    else if (amount.value === null || (amount.value === 0 && !isBalance)) errors.amount = isBalance ? 'Wpisz kwotę (może być 0).' : 'Podaj kwotę większą od zera.';
    const candidate = cleanTransaction({
      id: tx ? tx.id : newId('tx'), type: values.type, date: values.date, amount: amount.value,
      person: values.person, accountId: values.accountId, toAccountId: values.toAccountId, categoryId: values.categoryId, subId: values.subId, card: cardGroup('x').length ? values.card : '', note: values.note,
      by: tx ? tx.by : getPref('me'), at: tx ? tx.at : Date.now(), // keep who added it and when when editing
    });
    if (!errors.amount) {
      const err = entryProblem(candidate, getState());
      if (err) {
        if (/opis/i.test(err)) errors.form = err; // checked first: "wydatku" contains "dat"
        else if (/dat/i.test(err)) errors.date = err;
        else if (/przychód/.test(err)) errors.form = err;
        else if (/docelowe/.test(err)) errors.toAccount = err;
        else if (/konto|Konto/.test(err)) errors.account = err;
        else if (/kategori/i.test(err)) errors.category = err;
        else errors.form = err;
      }
    }
    if (Object.keys(errors).length) {
      render();
      const bad = root.querySelector('[aria-invalid="true"]');
      (bad?.matches('input') ? bad : bad?.querySelector('input'))?.focus();
      return;
    }
    if (!tx) Object.assign(lastAdd, { type: candidate.type, date: candidate.date });
    update((s) => {
      if (tx) s.transactions = s.transactions.map((t) => (t.id === tx.id ? candidate : t));
      else s.transactions.push(candidate);
    });
    // Only in "Wpisy": a short note with the balance of every account this entry touched.
    const after = tx ? [] : balancesAfter(getState(), candidate, todayISO());
    toast(tx ? 'Zapisano zmiany.' : `Dodano wpis.${after.length ? ` Stan po: ${after.map((a) => `${a.name} ${formatMoney(a.balance)}`).join(' · ')}` : ''}`, 'success');
    if (onDone) onDone();
  });

  render();
  return root;
}

return { entryForm };
})();

// ---- views/itemDialogs.js ----
__modules['views/itemDialogs.js'] = (() => {
const { h, openDialog, toast } = __modules['ui/dom.js'];
const { parseAmount } = __modules['core/money.js'];
const { todayISO } = __modules['core/dates.js'];
const { validateTransaction, cleanTransaction, newId } = __modules['core/model.js'];
const { update, getState } = __modules['store.js'];
const { getPref } = __modules['prefs.js'];
const { deletionPlan, deleteAccount } = __modules['core/accounts.js'];
const { formatMoney } = __modules['core/money.js'];
const { isPhysical } = __modules['core/model.js'];
const { endpointGroups, endpointSelect } = __modules['views/common.js'];
const { entryForm } = __modules['views/entryForm.js'];
// Small windows opened from the start screen and the account list: transfer, edit entry, delete account.

const errorLine = () => h('p', { class: 'form-error', role: 'alert' });

function field(label, input, id) {
  return h('div', { class: 'field' }, h('label', { for: id }, label), input);
}

/** Transfer between any two accounts (virtual, physical, savings pools, rotating), from a small window. */
function transferDialog() {
  const groups = endpointGroups(getState());
  openDialog({
    title: 'Przelew między kontami',
    build: (close) => {
      const v = { from: '', to: '' };
      const err = errorLine();
      const chips = () => [
        field('Z konta', endpointSelect({ id: 'tr-from', name: 'tr-from', value: v.from, groups, onchange: (x) => { v.from = x; } }), 'tr-from'),
        field('Na konto', endpointSelect({ id: 'tr-to', name: 'tr-to', value: v.to, groups, onchange: (x) => { v.to = x; } }), 'tr-to')];
      const amount = h('input', { id: 'tr-amount', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00' });
      const date = h('input', { id: 'tr-date', type: 'date', value: todayISO() });
      const form = h('form', { class: 'dialog-form', id: 'transfer-form', novalidate: true },
        ...chips(), field('Kwota (zł)', amount, 'tr-amount'), field('Data', date, 'tr-date'), err,
        h('div', { class: 'form-actions' }, h('button', { type: 'submit', class: 'btn btn--primary', id: 'tr-save' }, 'Przelej'), h('button', { type: 'button', class: 'btn', onclick: close }, 'Anuluj')));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const parsed = parseAmount(amount.value);
        if (!parsed.ok) { err.textContent = parsed.error; return; }
        const tx = cleanTransaction({ id: newId('tx'), type: 'transfer', date: date.value, amount: parsed.value ?? 0, note: '', accountId: v.from, toAccountId: v.to, by: getPref('me'), at: Date.now() });
        const problem = validateTransaction(tx, getState());
        if (problem) { err.textContent = problem; return; }
        update((s) => { s.transactions.push(tx); });
        toast('Zapisano przelew.', 'success', { label: 'Cofnij', onclick: () => update((s) => { s.transactions = s.transactions.filter((t) => t.id !== tx.id); }) });
        close();
      });
      return form;
    },
  });
}

function editEntryDialog(tx) {
  openDialog({ title: 'Edytuj wpis', build: (close) => entryForm({ tx, idPrefix: 'edit', onDone: close }) });
}

/** Confirmation for removing an account: says what happens to its entries and lets the user move the balance. */
function deleteAccountDialog(accountId) {
  const plan = deletionPlan(getState(), accountId, todayISO());
  if (!plan) return;
  const { account, balance, entries, mode } = plan;
  openDialog({
    title: `Usuń konto „${account.name}”`,
    id: 'delete-account-dialog',
    build: (close) => {
      const err = errorLine();
      const choice = h('select', { id: 'del-move', name: 'move', 'aria-describedby': 'del-move-hint' },
        h('option', { value: '' }, '— wybierz —'),
        h('option', { value: '@none' }, 'Nie przenoś (saldo przestanie się liczyć)'),
        plan.targets.map((a) => h('option', { value: a.id }, `Przenieś na: ${a.name}`)));
      const lines = [
        mode === 'remove'
          ? 'Konto nigdy nie było używane, więc zostanie całkiem usunięte.'
          : `Konto ma ${entries} wpisów. Zostaną w historii, statystykach i podsumowaniach jako „${account.name} (usunięte)”, ale konto zniknie z list i z sum. Możesz je później przywrócić.`,
        isPhysical(account) && balance !== 0 ? 'To konto fizyczne – jego saldo przestanie się wliczać do „Razem do dyspozycji”.' : null,
      ];
      const form = h('form', { class: 'dialog-form', id: 'delete-account-form', novalidate: true },
        ...lines.filter(Boolean).map((t) => h('p', {}, t)),
        balance !== 0 ? h('div', { class: 'field' },
          h('label', { for: 'del-move' }, `Saldo konta: ${formatMoney(balance)} – co z nim zrobić?`), choice,
          h('p', { class: 'field__hint', id: 'del-move-hint' }, 'Przeniesienie zapisze zwykły przelew na dziś.')) : null,
        err,
        h('div', { class: 'form-actions' },
          h('button', { type: 'submit', class: 'btn btn--danger', id: 'del-confirm' }, 'Usuń konto'),
          h('button', { type: 'button', class: 'btn', onclick: close }, 'Anuluj')));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (balance !== 0 && !choice.value) { err.textContent = 'Wybierz, co zrobić z saldem konta.'; return; }
        let result;
        update((s) => { result = deleteAccount(s, accountId, { moveTo: choice.value && choice.value !== '@none' ? choice.value : null, today: todayISO(), by: getPref('me'), now: Date.now() }); });
        if (result.error) { err.textContent = result.error; return; }
        toast(result.mode === 'remove' ? 'Usunięto konto.' : 'Usunięto konto. Wpisy zostały w historii.', 'success');
        close();
      });
      return form;
    },
  });
}

return { transferDialog, editEntryDialog, deleteAccountDialog };
})();

// ---- views/accountDetail.js ----
__modules['views/accountDetail.js'] = (() => {
const { h } = __modules['ui/dom.js'];
const { formatMoney } = __modules['core/money.js'];
const { formatDate, todayISO } = __modules['core/dates.js'];
const { SET_BALANCE, ROTATING_TARGETS, targetInfo } = __modules['core/model.js'];
const { accountBalances, rotatingBalance } = __modules['core/calc.js'];
const { accountIcon } = __modules['ui/icons.js'];
const { section, emptyState } = __modules['views/common.js'];
// "Konta" → tap an account → every entry that touched it.

const TYPE_LABEL = { deposit: 'Wpłata', spend: 'Wydatek', transfer: 'Przelew', expense: 'Wydatek (poza budżetem)', [SET_BALANCE]: 'Ustawienie salda' };

/** Entries of one account (or special / rotating target), newest first, each with its effect on that account. */
function accountHistory(state, id) {
  const card = ROTATING_TARGETS[id]?.card;
  const rows = [];
  for (const t of state.transactions) {
    let effect = null; // signed grosze for the account; null = not a movement (balance setting)
    let included = false;
    if (t.accountId === id && t.type === 'deposit') { effect = t.amount; included = true; } else if (t.accountId === id && t.type === 'spend') { effect = -t.amount; included = true; } else if (t.accountId === id && t.type === SET_BALANCE) { included = true; } else if (t.type === 'transfer' && t.accountId === id) { effect = -t.amount; included = true; } else if (t.type === 'transfer' && t.toAccountId === id) { effect = t.amount; included = true; } else if (card && t.card === card && (t.type === 'spend' || t.type === 'expense')) { effect = -t.amount; included = true; }
    if (included) rows.push({ tx: t, effect, viaCard: Boolean(card && t.card === card && t.accountId !== id) });
  }
  return rows.sort((a, b) => b.tx.date.localeCompare(a.tx.date) || b.tx.id.localeCompare(a.tx.id));
}

function describe(state, { tx, viaCard }) {
  const sub = (list, pid, sid) => (sid ? ` › ${list.find((x) => x.id === pid)?.subs?.find((x) => x.id === sid)?.name ?? ''}` : '');
  const parts = [];
  if (viaCard) {
    parts.push(tx.type === 'spend' ? `Zapłacono kartą 💳 · z konta ${targetInfo(state, tx.accountId).name}${sub(state.accounts, tx.accountId, tx.subId)}` : `Zapłacono kartą 💳 · ${state.categories.find((c) => c.id === tx.categoryId)?.name ?? '?'}`);
  } else if (tx.type === 'transfer') parts.push(`${targetInfo(state, tx.accountId).name} → ${targetInfo(state, tx.toAccountId).name}`);
  else {
    parts.push(TYPE_LABEL[tx.type]);
    if (tx.type === 'spend') parts.push(sub(state.accounts, tx.accountId, tx.subId).replace(' › ', ''));
    if (tx.type === 'spend' && tx.card && tx.card !== 'none') parts.push(`💳 ${tx.card}`);
  }
  if (tx.note) parts.push(tx.note);
  return parts.filter(Boolean).join(' · ');
}

function accountDetail(ctx, id) {
  const { state, ui, rerender } = ctx;
  const info = targetInfo(state, id);
  const real = state.accounts.find((a) => a.id === id);
  const rot = ROTATING_TARGETS[id];
  const rows = accountHistory(state, id);
  const balance = real ? accountBalances(state, todayISO()).get(id) : rot ? rotatingBalance(state, rot.card, todayISO()) : rows.reduce((s, r) => s + (r.effect || 0), 0);
  const balanceLabel = real || rot ? 'Saldo teraz' : 'Odłożono łącznie';
  return h('div', { class: 'stack' },
    h('button', { type: 'button', class: 'btn btn--small', id: 'account-back', onclick: () => { ui.accountId = null; rerender(); } }, '‹ Wszystkie konta'),
    h('section', { class: 'card card--hero', style: `--ac:${info.color}` },
      h('div', { class: 'hero' }, h('span', { class: 'hero__label' }, accountIcon(real || { id, name: info.name, color: info.color }), ` ${info.name} · ${balanceLabel}`),
        h('span', { class: `hero__value${balance < 0 ? ' is-neg' : ''}`, id: 'account-balance', 'data-cents': balance }, formatMoney(balance))),
      real && real.opening ? h('p', { class: 'muted' }, `Saldo początkowe: ${formatMoney(real.opening)}`) : null,
      rot ? h('p', { class: 'muted' }, 'Pula + wpłaty − zapłacone kartą w tym miesiącu. Pulę ustawisz w „Ustaw salda kont”.') : null),
    section(`Historia (${rows.length})`,
      rows.length ? h('ul', { class: 'plain-list account-history', id: 'account-history' }, rows.map((r) => h('li', { class: 'account-history__row', 'data-tx': r.tx.id },
        h('span', { class: 'account-history__date' }, formatDate(r.tx.date)),
        h('span', { class: 'account-history__what' }, describe(state, r)),
        h('strong', { class: `account-history__amount${r.effect > 0 ? ' is-pos' : r.effect < 0 ? ' is-neg' : ''}`, 'data-cents': r.effect ?? r.tx.amount }, r.effect === null ? `= ${formatMoney(r.tx.amount)}` : `${r.effect > 0 ? '+' : '−'}${formatMoney(Math.abs(r.effect))}`))))
        : emptyState('Na tym koncie nie było jeszcze żadnych wpisów.')));
}

return { accountHistory, accountDetail };
})();

// ---- views/dashboard.js ----
__modules['views/dashboard.js'] = (() => {
const { h } = __modules['ui/dom.js'];
const { formatMoney, formatRate } = __modules['core/money.js'];
const { monthKey, monthLabel, formatDate } = __modules['core/dates.js'];
const { position, monthStats, accountStatus, accountFill } = __modules['core/calc.js'];
const { section, kpi, accountCard, hiddenOnHome } = __modules['views/common.js'];
const { transferDialog } = __modules['views/itemDialogs.js'];
const { SPECIAL_TARGETS, ROTATING_TARGETS, isPhysical } = __modules['core/model.js'];
const { accountDetail } = __modules['views/accountDetail.js'];
const { rotatingBalance } = __modules['core/calc.js'];
/** Breakdown of the current money position, shared by the dashboard and the balances view. */
function positionBreakdown(p) {
  const fxLine = (cur, amount) => {
    const r = p.rates[cur];
    const src = r.source === 'manual' ? 'kurs ręczny' : r.source === 'nbp' ? `NBP ${r.date ? formatDate(r.date) : ''}` : r.source === 'snapshot' ? 'kurs z miesiąca' : 'brak kursu';
    return `${formatMoney(amount, cur === 'USD' ? '$' : '€')} × ${r.rate ? formatRate(r.rate) : '—'} (${src})`;
  };
  return h('div', { class: 'kpi-grid' },
    kpi('Adam ING', p.ing, { id: 'kpi-ing', hint: p.virtualOnIng ? `w tym konta wirtualne: ${formatMoney(p.virtualOnIng)}` : null }),
    kpi('OKO Adam', p.oko, { id: 'kpi-oko', hint: 'oszczędności + konta wirtualne na OKO' }),
    kpi('Oszczędności', p.savings, { id: 'kpi-savings', hint: 'OKO minus konta wirtualne na OKO' }),
    kpi('Na kontach wirtualnych', p.virtualTotal, { id: 'kpi-virtual', hint: `na OKO ${formatMoney(p.virtualOnOko)}${p.virtualOnIng ? ` · na ING ${formatMoney(p.virtualOnIng)}` : ''} (już w tych saldach)` }),
    kpi('Na rotacyjnych', p.rotating, { id: 'kpi-rotating', hint: 'pula − zapłacone kartą w tym miesiącu; wliczone w „Razem”' }),
    kpi('Konta fizyczne (osobne)', p.virtualOwn, { id: 'kpi-physical', hint: 'Żarcie, Subskrypcje itp. – dodają się do sumy' }),
    kpi('ŻR – żelazna rezerwa', p.zr, { id: 'kpi-zr', hint: 'gotówka w PLN' }),
    kpi('Gotówka $ w PLN', p.usdPLN, { id: 'kpi-usd', hint: fxLine('USD', p.usd) }),
    kpi('Gotówka € w PLN', p.eurPLN, { id: 'kpi-eur', hint: fxLine('EUR', p.eur) }));
}

/** "Konta": total, compact account list with bars, transfer and new account buttons. */
function renderAccountsOverview(ctx) {
  const { state, today, go, ui, rerender } = ctx;
  if (ui.accountId) return accountDetail(ctx, ui.accountId);
  const month = monthKey(today);
  const p = position(state, { month, uptoDate: today });
  const m = monthStats(state, month);
  const shown = state.accounts.filter((a) => !a.deleted);
  const isHidden = (a) => hiddenOnHome(a, p.balances.get(a.id));
  const virtual = shown.filter((a) => !isPhysical(a) && !isHidden(a));
  const physical = shown.filter((a) => isPhysical(a) && !isHidden(a));
  const hidden = shown.filter(isHidden);
  const visible = shown;
  const deposited = Object.entries(SPECIAL_TARGETS).map(([id, t]) => ({ ...t, id, value: m.depositsByAccount.get(id) || 0 }));
  const used = (a) => a.opening !== 0 || state.transactions.some((t) => t.accountId === a.id || t.toAccountId === a.id);
  const alerts = visible.filter((a) => used(a) && accountStatus(p.balances.get(a.id), a.threshold) !== 'ok');

  // Every card opens the list of entries of that account.
  const open = (el, id) => {
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.classList.add('is-openable');
    el.addEventListener('click', () => { ui.accountId = id; rerender(); });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ui.accountId = id; rerender(); } });
    return el;
  };
  const card = (a) => open(accountCard(a, p.balances.get(a.id), used(a), accountFill(state, a, today)), a.id);
  const targetCard = (id, t, amount) => open(accountCard({ id, name: t.name, color: t.color, threshold: 0, location: 'own' }, amount, true), id);

  return h('div', { class: 'stack' },
    h('section', { class: 'card card--hero' },
      h('div', { class: 'hero' },
        h('span', { class: 'hero__label' }, 'Razem do dyspozycji'),
        h('span', { class: `hero__value${p.total < 0 ? ' is-neg' : ''}`, id: 'total-now', 'data-cents': p.total }, formatMoney(p.total))),
      !p.hasSnapshot ? h('div', { class: 'banner banner--warn' }, h('span', {}, 'Nie wpisano jeszcze sald kont i gotówki.'), h('button', { class: 'btn btn--small', type: 'button', onclick: () => go('balances') }, 'Wpisz salda')) : null,
      p.missingRates.length ? h('div', { class: 'banner banner--warn' }, h('span', {}, `Brak kursu ${p.missingRates.join(' i ')} – gotówka w tej walucie nie jest liczona.`), h('button', { class: 'btn btn--small', type: 'button', onclick: () => go('balances') }, 'Ustaw kurs')) : null,
      h('details', { class: 'details', id: 'position-details' }, h('summary', {}, 'Skąd ta suma'), positionBreakdown(p))),
    section('Konta wirtualne',
      alerts.length ? h('p', { class: 'banner banner--danger', role: 'status' }, `Uwaga: ${alerts.map((a) => a.name).join(', ')} – kończą się pieniądze lub saldo jest ujemne.`) : null,
      h('div', { class: 'acc-grid', id: 'account-list' }, virtual.map(card)),
      hidden.length ? h('details', { class: 'details', id: 'hidden-accounts' }, h('summary', {}, `Ukryte konta (${hidden.length})`), h('div', { class: 'acc-grid' }, hidden.map(card))) : null,
      h('div', { class: 'form-actions' },
        h('button', { type: 'button', class: 'btn btn--small', id: 'transfer-btn', onclick: () => transferDialog() }, '⇄ Przelew między kontami'),
        h('button', { type: 'button', class: 'btn btn--small', id: 'go-set-balances', onclick: () => { (ui.manageOpen ||= new Set()).add('set-balances'); go('manage'); } }, 'Ustaw salda · usuń konta'))),
    physical.length ? section('Konta fizyczne (osobne)',
      h('p', { class: 'muted' }, 'Prawdziwe, osobne konta – liczą się do „Razem do dyspozycji” osobno, nie są częścią OKO ani ING.'),
      h('div', { class: 'acc-grid', id: 'physical-list' }, physical.map(card))) : null,
    section('Konta rotacyjne',
      h('div', { class: 'acc-grid', id: 'rotating-list' }, Object.entries(ROTATING_TARGETS).map(([id, t]) => targetCard(id, t, rotatingBalance(state, t.card, today))))),
    section('Wpłaty na oszczędności, ŻR i konto ING',
      h('div', { class: 'acc-grid', id: 'savings-list' }, deposited.map((x) => targetCard(x.id, x, state.transactions.filter((t) => t.type === 'deposit' && t.accountId === x.id).reduce((s, t) => s + t.amount, 0))))),
    h('section', { class: 'card' },
      h('details', { class: 'details', id: 'month-details', open: true },
        h('summary', {}, `Ten miesiąc – ${monthLabel(month)}`),
        h('div', { class: 'kpi-grid' },
          kpi('Przychody Adam', m.incomeByPerson.Adam || 0),
          kpi('Przychody Ada', m.incomeByPerson.Ada || 0),
          kpi('Wspólnie', m.income, { id: 'kpi-month-income' }),
          kpi('Wydatki z budżetu', m.outflow, { id: 'kpi-month-outflow', hint: `wpłaty na konta ${formatMoney(m.deposits)} + stałe ${formatMoney(m.fixed)}` }),
          kpi('Do rozdysponowania', m.toDistribute, { id: 'kpi-month-free', hint: 'wspólne przychody − wydatki stałe − wpłaty na konta' }),
          kpi('Faktycznie wydane', m.spending, { id: 'kpi-month-spending', hint: `stałe ${formatMoney(m.fixed)} + z kont wirtualnych ${formatMoney(m.accountSpend)}` })))));
}

return { positionBreakdown, renderAccountsOverview };
})();

// ---- core/subs.js ----
__modules['core/subs.js'] = (() => {
const { newId, sortByOrder } = __modules['core/model.js'];
const { monthStats } = __modules['core/calc.js'];
const { monthKey } = __modules['core/dates.js'];
// Sub-categories, ordering and "paid" marks of fixed expenses. All functions mutate the given state (call inside update()).

const listOf = (state, kind) => (kind === 'account' ? state.accounts : state.categories);

function findParent(state, kind, id) {
  return listOf(state, kind).find((x) => x.id === id) || null;
}

const nameClash = (parent, name, ignoreId = null) => parent.subs.some((x) => x.id !== ignoreId && x.name.trim().toLowerCase() === name.trim().toLowerCase());

/** Returns { error } or { sub }. */
function addSub(state, kind, parentId, name) {
  const parent = findParent(state, kind, parentId);
  const clean = String(name || '').trim();
  if (!parent) return { error: 'Nie znaleziono pozycji.' };
  if (!clean || clean.length > 40) return { error: 'Nazwa podkategorii jest wymagana (maks. 40 znaków).' };
  if (nameClash(parent, clean)) return { error: 'Podkategoria o tej nazwie już istnieje.' };
  const sub = { id: newId('sub'), name: clean };
  parent.subs.push(sub);
  return { sub };
}

function renameSub(state, kind, parentId, subId, name) {
  const parent = findParent(state, kind, parentId);
  const sub = parent?.subs.find((x) => x.id === subId);
  const clean = String(name || '').trim();
  if (!sub) return 'Nie znaleziono podkategorii.';
  if (!clean || clean.length > 40) return 'Nazwa podkategorii jest wymagana (maks. 40 znaków).';
  if (nameClash(parent, clean, subId)) return 'Podkategoria o tej nazwie już istnieje.';
  sub.name = clean;
  return null;
}

/** Removes a sub-category. Entries that used it stay, just without a sub-category. */
function removeSub(state, kind, parentId, subId) {
  const parent = findParent(state, kind, parentId);
  if (!parent) return;
  parent.subs = parent.subs.filter((x) => x.id !== subId);
  if (parent.defaultSub === subId) parent.defaultSub = null;
  const key = kind === 'account' ? 'accountId' : 'categoryId';
  for (const t of [...state.transactions, ...state.recurring]) if (t[key] === parentId && t.subId === subId) delete t.subId;
  for (const k of Object.keys(state.paid)) if (k.endsWith(`|${parentId}|${subId}`)) delete state.paid[k];
}

/** The default sub-category is optional: pass null to clear it. */
function setDefaultSub(state, kind, parentId, subId) {
  const parent = findParent(state, kind, parentId);
  if (!parent) return;
  parent.defaultSub = subId && parent.subs.some((x) => x.id === subId) ? subId : null;
}

/** Moves an item (account, category or sub-category) one place up (-1) or down (+1) among `siblings` (a list you may reorder). */
function moveInList(list, id, dir) {
  const i = list.findIndex((x) => x.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return false;
  [list[i], list[j]] = [list[j], list[i]];
  return true;
}

/** Moves an account or category among the items of the same group (`ids` = ids of that group in display order). */
function moveItem(state, kind, id, dir, ids) {
  const list = listOf(state, kind);
  const pos = ids.indexOf(id);
  const neighbour = ids[pos + dir];
  if (pos < 0 || neighbour === undefined) return false;
  const a = list.findIndex((x) => x.id === id);
  const b = list.findIndex((x) => x.id === neighbour);
  [list[a], list[b]] = [list[b], list[a]];
  list.forEach((x, i) => { x.order = i; }); // saved on every item so the order survives merging two devices
  if (kind === 'account') state.accounts = sortByOrder(state.accounts); else state.categories = sortByOrder(state.categories);
  return true;
}

function moveSub(state, kind, parentId, subId, dir) {
  const parent = findParent(state, kind, parentId);
  return parent ? moveInList(parent.subs, subId, dir) : false;
}

// ---------- paid marks of fixed expenses ----------

const paidKey = (month, categoryId, subId = '') => (subId ? `${month}|${categoryId}|${subId}` : `${month}|${categoryId}`);

/** Items whose payment is tracked this month: every sub-category of a tracked category, or the category itself when it has none. */
function paidItems(state) {
  const out = [];
  for (const c of state.categories) {
    if (c.archived || c.special || c.track === false) continue;
    if (c.subs.length) for (const s of c.subs) out.push({ categoryId: c.id, subId: s.id, label: `${c.name} › ${s.name}`, category: c });
    else out.push({ categoryId: c.id, subId: '', label: c.name, category: c });
  }
  return out;
}

const isPaid = (state, month, categoryId, subId = '') => state.paid[paidKey(month, categoryId, subId)] === true;

function setPaid(state, month, categoryId, subId, value) {
  const key = paidKey(month, categoryId, subId);
  if (value) state.paid[key] = true; else delete state.paid[key];
}

/**
 * Obligations of a month: tracked items that actually have an amount this month, plus items already marked paid.
 * An item with no entry this month (e.g. a loan instalment that does not fall in it) is not owed, so it never keeps the dot red.
 */
function obligations(state, month) {
  const bySub = monthStats(state, month).bySub;
  return paidItems(state)
    .map((it) => ({ ...it, amount: bySub.get(`${it.categoryId}/${it.subId}`) || 0, paid: isPaid(state, month, it.categoryId, it.subId) }))
    .filter((it) => it.amount > 0 || it.paid);
}

/** For a category tile: how many of this month's obligations are paid. total 0 = nothing owed this month. */
function paidSummary(state, month, categoryId) {
  const items = obligations(state, month).filter((x) => x.categoryId === categoryId);
  const paid = items.filter((x) => x.paid).length;
  return { total: items.length, paid, unpaid: items.length - paid };
}

function unpaidCount(state, month) {
  return obligations(state, month).filter((x) => !x.paid).length;
}

/**
 * Changes the amount of an item listed in "Do zapłaty". Works when the item is a single entry this month; several entries
 * must be changed one by one in "Wpisy". The paid mark is not touched. Returns an error message or null.
 */
function setDueAmount(state, month, categoryId, subId, cents) {
  if (!Number.isSafeInteger(cents) || cents <= 0) return 'Podaj kwotę większą od zera.';
  const entries = state.transactions.filter((t) => t.type === 'expense' && t.categoryId === categoryId && (t.subId || '') === subId && monthKey(t.date) === month);
  if (!entries.length) return 'Nie znaleziono wpisu.';
  if (entries.length > 1) return 'Ta pozycja ma kilka wpisów w tym miesiącu – zmień je w zakładce „Wpisy”.';
  entries[0].amount = cents;
  return null;
}

/** "Do zapłaty": unpaid items of the month that already have an amount (entered by hand or added by a recurring entry). */
function dueItems(state, month) {
  const bySub = monthStats(state, month).bySub;
  return paidItems(state)
    .map((it) => ({ ...it, amount: bySub.get(`${it.categoryId}/${it.subId}`) || 0 }))
    .filter((it) => it.amount > 0 && !isPaid(state, month, it.categoryId, it.subId));
}

return { findParent, addSub, renameSub, removeSub, setDefaultSub, moveInList, moveItem, moveSub, paidKey, paidItems, isPaid, setPaid, obligations, paidSummary, unpaidCount, setDueAmount, dueItems };
})();

// ---- core/reminder.js ----
__modules['core/reminder.js'] = (() => {
const { monthKey } = __modules['core/dates.js'];
const REMINDER_DAY = 10;

/**
 * Reminder to fill in the month: from the 10th on, as long as no income has been entered for the month
 * and the reminder was not dismissed for it. `dismissedMonth` = month key the user already said "later" to.
 */
function reminderDue(state, today, dismissedMonth = null) {
  const key = monthKey(today);
  if (Number(today.slice(8, 10)) < REMINDER_DAY || dismissedMonth === key) return false;
  return !state.transactions.some((t) => t.type === 'income' && monthKey(t.date) === key);
}

/**
 * Calendar file with a monthly reminder on the 10th at 9:00 (the phone's calendar notifies even when the app is closed –
 * a web app without its own server cannot do that reliably itself).
 */
function buildReminderIcs(now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const year = now.getUTCFullYear();
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Budzet domowy//PL', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT', 'UID:budzet-przypomnienie-10@budzet-domowy', `DTSTAMP:${stamp}`,
    `DTSTART:${year}0110T090000`, 'DTEND:' + `${year}0110T091500`, 'RRULE:FREQ=MONTHLY;BYMONTHDAY=10',
    'SUMMARY:Budżet domowy – uzupełnij wpisy', 'DESCRIPTION:Dodaj przychody i wpłaty na konta wirtualne za ten miesiąc.',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Budżet domowy – uzupełnij wpisy', 'TRIGGER:PT0S', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return `${lines.join('\r\n')}\r\n`;
}

return { REMINDER_DAY, reminderDue, buildReminderIcs };
})();

// ---- cloud/config.js ----
__modules['cloud/config.js'] = (() => {
// Reads window.BUDZET_CONFIG (file config.js in the web version) and checks that it was filled in.
// The Firebase web config is public by design; access is guarded by Firestore rules (buildRules).

const FIREBASE_SDK_VERSION = '13.4.0';
const FIREBASE_KEYS = ['apiKey', 'authDomain', 'projectId', 'appId'];
const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
const HOUSEHOLD_RE = /^[A-Za-z0-9_-]{1,64}$/;
const PLACEHOLDER_RE = /wklej|example\.com|TU_|xxx/i;

/** @returns {{ present: boolean, ok: boolean, problems: string[], config: object|null }} */
function readCloudConfig(raw) {
  if (raw === undefined || raw === null) return { present: false, ok: false, problems: [], config: null };
  const problems = [];
  if (typeof raw !== 'object') return { present: true, ok: false, problems: ['Plik config.js ma nieprawidłowy format.'], config: null };

  const fb = raw.firebase && typeof raw.firebase === 'object' ? raw.firebase : {};
  for (const key of FIREBASE_KEYS) {
    const v = fb[key];
    if (typeof v !== 'string' || !v.trim() || PLACEHOLDER_RE.test(v)) problems.push(`Uzupełnij firebase.${key} (skopiuj z konsoli Firebase).`);
  }

  const emails = Array.isArray(raw.allowedEmails) ? raw.allowedEmails.map((e) => String(e).trim().toLowerCase()) : [];
  const valid = emails.filter((e) => EMAIL_RE.test(e) && !PLACEHOLDER_RE.test(e));
  // The list is optional: the real guard is the Firestore rules. In a public repository this file is public,
  // so the guide recommends leaving it empty.
  if (valid.length !== emails.length) problems.push('Któryś adres w allowedEmails jest nieprawidłowy albo jest jeszcze przykładowy.');

  const householdId = raw.householdId === undefined ? 'dom' : raw.householdId;
  if (typeof householdId !== 'string' || !HOUSEHOLD_RE.test(householdId)) problems.push('householdId może zawierać tylko litery, cyfry, - i _.');

  const config = { firebase: { ...fb }, allowedEmails: [...new Set(valid)], householdId: typeof householdId === 'string' ? householdId : 'dom' };
  return { present: true, ok: problems.length === 0, problems, config };
}

function isEmailAllowed(config, email) {
  if (!email) return false;
  return config.allowedEmails.length === 0 || config.allowedEmails.includes(String(email).trim().toLowerCase());
}

const isValidEmail = (e) => EMAIL_RE.test(String(e).trim().toLowerCase());

/** Firestore security rules for the given e-mails. Only addresses that passed validation are ever embedded. */
function buildRules(emails) {
  const list = emails.map((e) => String(e).trim().toLowerCase()).filter((e) => EMAIL_RE.test(e)).map((e) => `'${e}'`).join(', ');
  return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Dostęp tylko dla zalogowanych kontem Google z tej listy (małymi literami):
    function allowed() {
      return request.auth != null
        && request.auth.token.email_verified == true
        && request.auth.token.email.lower() in [${list}];
    }

    function validDoc() {
      return request.resource.data.keys().hasOnly(['data', 'rev', 'savedAt', 'savedBy'])
        && request.resource.data.data is string
        && request.resource.data.data.size() < 900000
        && request.resource.data.rev is int;
    }

    match /households/{householdId} {
      allow read: if allowed();
      allow create: if allowed() && validDoc() && request.resource.data.rev == 1;
      allow update: if allowed() && validDoc() && request.resource.data.rev == resource.data.rev + 1;
      allow delete: if false;
    }

    match /{document=**} {
      allow read, write: if false;
    }
  }
}
`;
}

return { FIREBASE_SDK_VERSION, readCloudConfig, isEmailAllowed, isValidEmail, buildRules };
})();

// ---- core/merge.js ----
__modules['core/merge.js'] = (() => {
const { CURRENCIES, sortByOrder } = __modules['core/model.js'];
// Three-way merge of two copies of the budget edited on different devices.
// base = the last version both sides agreed on (null when they never synced), local and remote = current copies.
// Rules: what only one side changed wins; when both changed the same item, the local edit wins;
// an item deleted on one side stays deleted unless the other side edited it meanwhile.

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function mergeList(baseList, localList, remoteList, key) {
  const index = (list) => new Map((list || []).map((x) => [x[key], x]));
  const B = index(baseList);
  const L = index(localList);
  const R = index(remoteList);
  const order = [...R.keys(), ...[...L.keys()].filter((k) => !R.has(k))];
  const out = [];
  for (const k of order) {
    const b = B.get(k);
    const l = L.get(k);
    const r = R.get(k);
    if (l && r) out.push(!same(b, l) ? l : r);
    else if (l && !r) { if (!b || !same(b, l)) out.push(l); } // added locally, or edited locally while deleted remotely
    else if (!l && r) { if (!b || !same(b, r)) out.push(r); } // added remotely, or edited remotely while deleted locally
  }
  return out;
}

/** Flat set of marks ({key: true}): what only one side changed wins, local wins on a clash. */
function mergeSet(base, local, remote) {
  const out = {};
  for (const k of new Set([...Object.keys(base || {}), ...Object.keys(local || {}), ...Object.keys(remote || {})])) {
    const b = Boolean(base?.[k]);
    const l = Boolean(local?.[k]);
    const r = Boolean(remote?.[k]);
    if (l !== b ? l : r) out[k] = true;
  }
  return out;
}

/** Puts back accounts/categories that a kept entry still needs (e.g. deleted on one device, used on the other). */
function repairReferences(result, ...sources) {
  const need = (list, ids) => {
    const have = new Set(result[list].map((x) => x.id));
    for (const id of ids) {
      if (!id || have.has(id)) continue;
      const found = sources.map((s) => s?.[list]?.find((x) => x.id === id)).find(Boolean);
      if (found) { result[list].push(found); have.add(id); }
    }
  };
  need('accounts', result.transactions.flatMap((t) => [t.accountId, t.toAccountId]));
  need('categories', result.transactions.map((t) => t.categoryId));
}

function mergeStates(base, local, remote) {
  if (!remote) return local;
  if (!local) return remote;
  const b = base || { accounts: [], categories: [], transactions: [], recurring: [], snapshots: [], fx: {}, settings: {}, paid: {} };
  const result = {
    ...remote,
    accounts: sortByOrder(mergeList(b.accounts, local.accounts, remote.accounts, 'id')),
    categories: sortByOrder(mergeList(b.categories, local.categories, remote.categories, 'id')),
    paid: mergeSet(b.paid, local.paid, remote.paid),
    transactions: mergeList(b.transactions, local.transactions, remote.transactions, 'id'),
    recurring: mergeList(b.recurring, local.recurring, remote.recurring, 'id'),
    snapshots: mergeList(b.snapshots, local.snapshots, remote.snapshots, 'month').sort((x, y) => x.month.localeCompare(y.month)),
    fx: {},
    settings: !same(b.settings, local.settings) ? local.settings : remote.settings,
    savedAt: [local.savedAt, remote.savedAt].filter(Boolean).sort().pop() || null,
  };
  for (const cur of CURRENCIES) {
    result.fx[cur] = !same(b.fx?.[cur], local.fx?.[cur]) ? local.fx[cur] : remote.fx[cur];
  }
  repairReferences(result, local, remote, base);
  return result;
}

return { mergeStates };
})();

// ---- cloud/sync.js ----
__modules['cloud/sync.js'] = (() => {
const { mergeStates } = __modules['core/merge.js'];
const { normalizeState } = __modules['core/model.js'];
// Keeps the local copy and one shared cloud document in step.
// The cloud part is hidden behind `adapter` so the logic can be tested without Firebase:
//   adapter.subscribe(onDoc, onError) -> unsubscribe   (onDoc gets {data, rev} or null)
//   adapter.commit(build) -> Promise<doc>             (build(remoteDoc|null) returns the doc to write, or null for "no change";
//                                                     runs atomically and may be retried; resolves with the doc now in the cloud)
// `meta` persists {base, rev, dirty} between page loads: base = last JSON both sides agreed on.

const RETRY_MS = [3000, 10000, 30000, 60000];

const isBlank = (s) => s.transactions.length === 0 && s.snapshots.length === 0;

function createSyncEngine({ adapter, meta, getLocal, applyRemote, onStatus = () => {}, isOnline = () => true, delay = 1500, author = '' }) {
  let m = { base: null, rev: 0, dirty: true, ...(meta.load() || {}) };
  let localVersion = 0;
  let pushing = null;
  let again = false;
  let timer = null;
  let unsubscribe = null;
  let failures = 0;
  let running = false;

  const save = () => meta.save(m);
  const status = (kind, detail = '') => onStatus({ kind, detail, dirty: m.dirty });

  const parse = (doc) => normalizeState(JSON.parse(doc.data));

  function schedule(ms = delay) {
    if (!running) return;
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; push(); }, ms);
  }

  function onRemote(doc) {
    if (!running) return;
    if (doc && doc.rev === m.rev && !m.dirty) { status('synced'); return; }
    if (pushing) { again = true; return; }
    if (doc && !m.dirty && doc.rev !== m.rev) {
      try {
        applyRemote(parse(doc));
        m.base = doc.data;
        m.rev = doc.rev;
        save();
        status('synced');
      } catch (err) {
        status('error', `Dane w chmurze są uszkodzone: ${err.message}`);
      }
      return;
    }
    schedule(0); // local changes (or no cloud copy yet) – merge and send
  }

  function onError(err) {
    if (err?.code === 'permission-denied') status('denied', 'Brak dostępu do danych w chmurze. Sprawdź reguły Firestore i listę e-maili.');
    else status(isOnline() ? 'error' : 'offline', err?.message || '');
  }

  async function push() {
    if (!running) return;
    if (pushing) { again = true; return pushing; }
    if (!isOnline()) { status('offline'); return; }
    const startVersion = localVersion;
    const local = getLocal();
    status('syncing');
    pushing = (async () => {
      try {
        let merged = local;
        let text = JSON.stringify(local);
        const doc = await adapter.commit((remote) => {
          const remoteState = remote ? parse(remote) : null;
          if (remoteState && !m.base && isBlank(local)) merged = remoteState; // fresh device: take what is in the cloud
          else {
            merged = mergeStates(m.base ? JSON.parse(m.base) : null, local, remoteState);
            try { merged = normalizeState(merged); } catch { merged = local; } // never write data the app cannot read
          }
          text = JSON.stringify(merged);
          if (remote && remote.data === text) return null;
          return { data: text, rev: (remote?.rev || 0) + 1, savedAt: new Date().toISOString(), savedBy: author };
        });
        failures = 0;
        m.base = text;
        m.rev = doc.rev;
        if (localVersion === startVersion) {
          m.dirty = false;
          if (JSON.stringify(local) !== text) applyRemote(merged);
        }
        save();
        status(m.dirty ? 'pending' : 'synced');
      } catch (err) {
        failures += 1;
        onError(err);
        if (err?.code !== 'permission-denied') schedule(RETRY_MS[Math.min(failures - 1, RETRY_MS.length - 1)]);
      } finally {
        pushing = null;
      }
      if (running && (again || m.dirty) && failures === 0) { again = false; schedule(m.dirty ? delay : 0); }
    })();
    return pushing;
  }

  return {
    start() {
      if (running) return;
      running = true;
      status('syncing');
      unsubscribe = adapter.subscribe(onRemote, onError);
      if (m.dirty) schedule(0);
    },
    stop() {
      running = false;
      clearTimeout(timer);
      unsubscribe?.();
      unsubscribe = null;
    },
    /** Call after every change made on this device. */
    localChanged() {
      localVersion += 1;
      if (!m.dirty) { m.dirty = true; save(); }
      status('pending');
      schedule();
    },
    /** Send now (e.g. after coming back online or when the user taps "Synchronizuj"). */
    syncNow() {
      failures = 0;
      clearTimeout(timer);
      return push();
    },
    /** Forget the shared base, so the next sync merges both copies without deleting anything. */
    reset() {
      m = { base: null, rev: 0, dirty: true };
      save();
    },
    get pendingChanges() { return m.dirty; },
    whenIdle: () => pushing || Promise.resolve(),
  };
}

return { createSyncEngine };
})();

// ---- cloud/firebase.js ----
__modules['cloud/firebase.js'] = (() => {
const { FIREBASE_SDK_VERSION } = __modules['cloud/config.js'];
// Thin wrapper over the Firebase SDK (loaded from Google's CDN only in the online version).
// Everything Firebase-specific lives here; sync.js only sees subscribe/commit.

const CDN = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/`;

async function loadFirebase(config) {
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`${CDN}firebase-app.js`),
    import(`${CDN}firebase-auth.js`),
    import(`${CDN}firebase-firestore.js`),
  ]);
  const app = appMod.initializeApp(config.firebase);
  // getAuth keeps the session in IndexedDB (falling back to localStorage), so signing in once is enough.
  // Ask the browser not to clear that storage when it is short on space.
  navigator.storage?.persist?.().catch(() => {});
  const auth = authMod.getAuth(app);
  const db = fsMod.initializeFirestore(app, { localCache: fsMod.memoryLocalCache() });
  const ref = fsMod.doc(db, 'households', config.householdId);
  authMod.getRedirectResult(auth).catch(() => {});

  return {
    onUser(fn) {
      return authMod.onAuthStateChanged(auth, (u) => fn(u ? { email: u.email, name: u.displayName || u.email, verified: u.emailVerified } : null));
    },
    async signIn() {
      const provider = new authMod.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      try {
        await authMod.signInWithPopup(auth, provider);
      } catch (err) {
        if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(err?.code)) {
          await authMod.signInWithRedirect(auth, provider);
          return;
        }
        throw err;
      }
    },
    signOut: () => authMod.signOut(auth),
    adapter: {
      subscribe(onDoc, onError) {
        return fsMod.onSnapshot(ref, (snap) => onDoc(snap.exists() ? snap.data() : null), onError);
      },
      commit(build) {
        return fsMod.runTransaction(db, async (t) => {
          const snap = await t.get(ref);
          const remote = snap.exists() ? snap.data() : null;
          const next = build(remote);
          if (!next) return remote;
          t.set(ref, next);
          return next;
        });
      },
    },
  };
}

return { loadFirebase };
})();

// ---- cloud/cloud.js ----
__modules['cloud/cloud.js'] = (() => {
const { readCloudConfig, isEmailAllowed } = __modules['cloud/config.js'];
const { createSyncEngine } = __modules['cloud/sync.js'];
const { loadFirebase } = __modules['cloud/firebase.js'];
const { getState, replaceState, subscribe } = __modules['store.js'];
// Glue between the app, Firebase and the sync engine. Present only in the online version (config.js).

const META_KEY = 'budzet-domowy:sync';

const STATUS_TEXT = {
  off: 'Tylko na tym urządzeniu',
  loading: 'Łączenie z chmurą…',
  'signed-out': 'Nie zalogowano – dane tylko na tym urządzeniu',
  syncing: 'Synchronizacja…',
  pending: 'Zmiany czekają na wysłanie',
  synced: 'Zsynchronizowano',
  offline: 'Offline – zmiany wyślą się później',
  error: 'Błąd synchronizacji – spróbuję ponownie',
  denied: 'Brak dostępu do chmury',
  forbidden: 'To konto Google nie ma dostępu',
  unavailable: 'Nie udało się połączyć z chmurą',
};

const cloud = {
  info: readCloudConfig(typeof window !== 'undefined' ? window.BUDZET_CONFIG : undefined),
  kind: 'off',
  detail: '',
  user: null,
  lastSync: null,
};

let fb = null;
let engine = null;
let changed = () => {};

const metaStore = (householdId) => ({
  load() {
    try {
      const m = JSON.parse(localStorage.getItem(META_KEY) || 'null');
      return m && m.householdId === householdId ? m : null;
    } catch { return null; }
  },
  save(m) { localStorage.setItem(META_KEY, JSON.stringify({ ...m, householdId })); },
});

function setStatus(kind, detail = '') {
  cloud.kind = kind;
  cloud.detail = detail;
  if (kind === 'synced') cloud.lastSync = new Date();
  changed();
}

const cloudStatusText = () => STATUS_TEXT[cloud.kind] || '';
const cloudEnabled = () => cloud.info.present;

function startEngine(user) {
  engine?.stop();
  engine = createSyncEngine({
    adapter: fb.adapter,
    meta: metaStore(cloud.info.config.householdId),
    getLocal: getState,
    applyRemote: (s) => replaceState(s, { origin: 'remote' }),
    onStatus: ({ kind, detail }) => setStatus(kind, detail),
    isOnline: () => navigator.onLine !== false,
    author: user.email,
  });
  engine.start();
}

async function connect() {
  if (fb) return;
  setStatus('loading');
  try {
    fb = await loadFirebase(cloud.info.config);
  } catch (err) {
    fb = null;
    setStatus('unavailable', navigator.onLine === false ? 'Brak internetu. Aplikacja działa na danych z tego urządzenia.' : String(err?.message || err));
    return;
  }
  fb.onUser(async (user) => {
    cloud.user = user;
    if (!user) { engine?.stop(); engine = null; setStatus('signed-out'); return; }
    if (!isEmailAllowed(cloud.info.config, user.email)) {
      engine?.stop(); engine = null;
      setStatus('forbidden', `Konto ${user.email} nie jest na liście allowedEmails w config.js.`);
      return;
    }
    startEngine(user);
  });
}

function initCloud({ onChange }) {
  changed = onChange;
  if (!cloud.info.present) return;
  if (!cloud.info.ok) { setStatus('off'); return; }
  subscribe((_state, origin) => { if (origin !== 'remote') engine?.localChanged(); });
  window.addEventListener('online', () => { if (!fb) connect(); else engine?.syncNow(); });
  window.addEventListener('offline', () => setStatus('offline'));
  connect();
}

const cloudActions = {
  async signIn() {
    if (!fb) await connect();
    if (!fb) return;
    try {
      await fb.signIn();
    } catch (err) {
      if (err?.code !== 'auth/popup-closed-by-user') setStatus('signed-out', `Nie udało się zalogować (${err?.code || err?.message}).`);
    }
  },
  async signOut() {
    engine?.stop();
    engine = null;
    await fb?.signOut();
  },
  syncNow: () => engine?.syncNow(),
  /** Merge both copies again without deleting anything (use after a problem). */
  resync() { engine?.reset(); return engine?.syncNow(); },
};

return { cloud, cloudStatusText, cloudEnabled, initCloud, cloudActions };
})();

// ---- core/keypad.js ----
__modules['core/keypad.js'] = (() => {
const { parseAmount } = __modules['core/money.js'];
// Amount typed on the on-screen keypad. Keys: '0'–'9', ',' (or '.'), 'back', 'clear'.
// Rules: at most 9 integer digits and 2 decimals, a single decimal comma, no leading zeros.

const MAX_INT_DIGITS = 9;

function keypadPress(text, key) {
  if (key === 'clear') return '';
  if (key === 'back') return text.slice(0, -1);
  if (key === ',' || key === '.') {
    if (text.includes(',')) return text;
    return `${text || '0'},`;
  }
  if (!/^\d$/.test(key)) return text;
  const [int, frac] = text.split(',');
  if (frac !== undefined) return frac.length >= 2 ? text : text + key;
  if (int === '0') return key === '0' ? text : key;
  return int.length >= MAX_INT_DIGITS ? text : text + key;
}

/** What the big display shows while typing: "12,5" → "12,5 zł", "" → "0 zł". */
function displayAmount(text) {
  if (!text) return '0 zł';
  const [int, frac] = text.split(',');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${grouped}${frac !== undefined ? `,${frac}` : ''} zł`;
}

/** Cents typed on the keypad (a trailing comma counts as nothing); 0 when empty. */
function keypadCents(text) {
  const parsed = parseAmount(text.replace(/,$/, ''));
  return parsed.ok ? parsed.value ?? 0 : 0;
}

return { keypadPress, displayAmount, keypadCents };
})();

// ---- views/entrySheet.js ----
__modules['views/entrySheet.js'] = (() => {
const { h, openDialog, toast } = __modules['ui/dom.js'];
const { formatMoney } = __modules['core/money.js'];
const { todayISO, isValidDate, formatDate, monthKey } = __modules['core/dates.js'];
const { cleanTransaction, entryProblem, newId, SPECIAL_TARGETS, ROTATING_TARGETS, isSpecialTarget, isRotatingTarget, CARDS, CARD_NONE, CARD_NONE_LABEL } = __modules['core/model.js'];
const { accountBalances, accountStatus, monthStats, limitStatus } = __modules['core/calc.js'];
const { makeRecurring } = __modules['core/recurring.js'];
const { keypadPress, displayAmount, keypadCents } = __modules['core/keypad.js'];
const { update, getState } = __modules['store.js'];
const { getPref } = __modules['prefs.js'];
const { setPaid } = __modules['core/subs.js'];
// Bottom sheet for one entry: tap a tile → type the amount on a big keypad → Zapisz.

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', 'back'];
const KEY_LABEL = { back: '⌫', ',': ',' };

/** Describes the chosen tile: title, color, current situation and the effect of the typed amount. */
function describe(state, kind, target, date) {
  if (kind === 'income') {
    return { title: `Przychód ${target}`, color: target === 'Adam' ? '#38bdf8' : '#f472b6', info: () => '', after: () => null };
  }
  if (kind === 'expense') {
    const cat = state.categories.find((c) => c.id === target);
    const spent = () => monthStats(getState(), monthKey(date())).byCategory.get(target) || 0;
    return {
      title: cat.name, color: cat.color,
      info: () => {
        const l = limitStatus(spent(), cat.limit);
        return cat.limit ? `Limit: zostało ${formatMoney(l.left)} z ${formatMoney(cat.limit)}` : `W tym miesiącu: ${formatMoney(spent())}`;
      },
      after: (cents) => {
        if (!cat.limit || !cents) return null;
        const l = limitStatus(spent() + cents, cat.limit);
        if (l.level === 'over') return { level: 'bad', text: `⚠ Przekroczysz limit o ${formatMoney(-l.left)}` };
        if (l.level === 'warn') return { level: 'warn', text: `⚠ Zostanie ${formatMoney(l.left)} limitu` };
        return null;
      },
    };
  }
  const special = isSpecialTarget(target) ? SPECIAL_TARGETS[target] : null;
  const acc = special || (isRotatingTarget(target) ? ROTATING_TARGETS[target] : null) || state.accounts.find((a) => a.id === target);
  const balance = () => accountBalances(getState(), todayISO()).get(target) ?? 0;
  if (kind === 'deposit') {
    const free = () => monthStats(getState(), monthKey(date())).toDistribute;
    return {
      title: `Wpłata → ${acc.name}`, color: acc.color,
      info: () => `Do rozdysponowania: ${formatMoney(free())}${special ? ' · saldo wpisz w „Salda i waluty”' : ''}`,
      after: (cents) => (cents && free() - cents < 0 ? { level: 'bad', text: `⚠ Więcej niż zostało z przychodów (${formatMoney(free() - cents)})` } : null),
    };
  }
  return {
    title: acc.name, color: acc.color,
    info: () => `Saldo konta: ${formatMoney(balance())}`,
    after: (cents) => {
      if (!cents) return null;
      const left = balance() - cents;
      const status = accountStatus(left, acc.threshold);
      if (status === 'negative') return { level: 'bad', text: `⚠ Konto będzie na minusie (${formatMoney(left)})` };
      if (status === 'low') return { level: 'warn', text: `⚠ Na koncie zostanie tylko ${formatMoney(left)}` };
      return null;
    },
  };
}

/** Modal question "Zapłacone?": resolves true (Tak), false (Nie) or null (Anuluj). Closing it any other way counts as Anuluj. */
function askPaid(title, cents) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'dialog dialog--paid', id: 'paid-dialog', 'aria-labelledby': 'paid-q' },
      h('p', { id: 'paid-q', class: 'paid-q' }, 'Czy ten wydatek jest już zapłacony?'),
      h('p', { class: 'muted' }, `${title}: ${formatMoney(cents)}`),
      h('div', { class: 'paid-q__buttons' },
        h('button', { type: 'button', class: 'paidask__opt paidask__opt--yes is-big', id: 'paid-yes', onclick: () => done(true) }, '✓ Tak'),
        h('button', { type: 'button', class: 'paidask__opt paidask__opt--no is-big', id: 'paid-no', onclick: () => done(false) }, '✕ Nie')),
      h('button', { type: 'button', class: 'btn btn--small', id: 'paid-cancel', onclick: () => done(null) }, 'Anuluj'));
    let finished = false;
    function done(answer) {
      if (finished) return;
      finished = true;
      if (dlg.open) dlg.close();
      dlg.remove();
      resolve(answer);
    }
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(null); }); // Esc / back
    document.body.append(dlg);
    dlg.showModal();
  });
}

function openEntrySheet({ kind, target }) {
  const state = getState();
  const parent = kind === 'spend' ? state.accounts.find((a) => a.id === target) : kind === 'expense' ? state.categories.find((c) => c.id === target) : null;
  const subs = parent?.subs || [];
  const outsideExpense = kind === 'expense' && parent?.special === 'outside';
  let needsNote = outsideExpense; // "Poza budżetem" (category or card choice) always needs a description
  const v = { amount: '', date: todayISO(), note: '', subId: parent?.defaultSub || '', card: '', repeat: false, showDate: false, showNote: false };
  const info = describe(state, kind, target, () => (isValidDate(v.date) ? v.date : todayISO()));

  openDialog({
    title: info.title, sheet: true, id: 'entry-sheet',
    build: (close) => {
      const root = h('form', { class: 'sheet', novalidate: true, style: `--tc:${info.color}`, 'aria-label': `Nowy wpis: ${info.title}` });
      const infoEl = h('p', { class: 'sheet__info', id: 'sheet-info' });
      const amountEl = h('output', { class: 'sheet__amount', id: 'sheet-amount', 'aria-live': 'polite' });
      const warnEl = h('p', { class: 'sheet__warn', id: 'sheet-warn', role: 'status' });
      const errEl = h('p', { class: 'form-error', id: 'sheet-error', role: 'alert' });
      const saveBtn = h('button', { type: 'submit', class: 'btn btn--primary sheet__save', id: 'sheet-save', disabled: true }, 'Zapisz');
      const dateInput = h('input', { type: 'date', id: 'sheet-date', value: v.date, oninput: (e) => { v.date = e.target.value; refresh(); } });
      const noteInput = h('input', { type: 'text', id: 'sheet-note', maxlength: 200, placeholder: needsNote ? 'Opis (obowiązkowy)' : 'Opis (opcjonalnie)', required: needsNote, 'aria-required': needsNote ? 'true' : null, autocomplete: 'off', oninput: (e) => { v.note = e.target.value; } });
      const dateBox = h('div', { class: 'sheet__extra', hidden: true }, h('label', { class: 'sr-only', for: 'sheet-date' }, 'Data'), dateInput);
      const noteBox = h('div', { class: 'sheet__extra', hidden: !needsNote }, h('label', { class: 'sr-only', for: 'sheet-note' }, 'Opis'), noteInput);
      const dateBtn = h('button', { type: 'button', class: 'chipbtn', id: 'sheet-date-btn', onclick: () => { dateBox.hidden = !dateBox.hidden; if (!dateBox.hidden) dateInput.focus(); } });
      const noteBtn = h('button', { type: 'button', class: 'chipbtn', id: 'sheet-note-btn', hidden: needsNote, onclick: () => { noteBox.hidden = !noteBox.hidden; if (!noteBox.hidden) noteInput.focus(); } }, '＋ Opis');
      const repeat = h('input', { type: 'checkbox', id: 'sheet-repeat', onchange: (e) => { v.repeat = e.target.checked; } });

      // After tapping Zapisz a tracked fixed expense must be answered "Zapłacone? Tak / Nie" (no default; Anuluj goes back without saving).
      const tracked = kind === 'expense' && parent && !parent.special && parent.track !== false;
      const canMarkPaid = () => tracked && (!subs.length || Boolean(v.subId));

      const subRow = subs.length ? h('div', { class: 'subchips', role: 'group', 'aria-label': 'Podkategoria', id: 'sheet-subs' }) : null;
      const drawSubs = () => subRow?.replaceChildren(...subs.map((x) => h('button', {
        type: 'button', class: 'subchip', 'data-sub': x.id, 'aria-pressed': v.subId === x.id ? 'true' : 'false',
        onclick: () => { v.subId = v.subId === x.id ? '' : x.id; drawSubs(); },
      }, x.name)));
      drawSubs();

      // Only for purchases from virtual accounts and "Poza budżetem": which rotating card it was paid with (optional, one tap; tap again to clear).
      const cardRow = (kind === 'spend' && parent && parent.location !== 'own') || (kind === 'expense' && parent?.special === 'outside') ? h('div', { class: 'subchips cardchips', role: 'group', 'aria-label': 'Zapłacono z konta rotacyjnego', id: 'sheet-cards' }) : null;
      const drawCards = () => cardRow?.replaceChildren(h('span', { class: 'cardchips__label' }, '💳 Rotacyjne:'), ...[...CARDS, CARD_NONE].map((c) => h('button', {
        type: 'button', class: 'subchip', 'data-card': c, 'aria-pressed': v.card === c ? 'true' : 'false',
        onclick: () => { v.card = v.card === c ? '' : c; drawCards(); requireNote(outsideExpense || v.card === CARD_NONE); },
      }, c === CARD_NONE ? CARD_NONE_LABEL : c)));
      drawCards();
      function requireNote(on) {
        needsNote = on;
        noteInput.required = on;
        noteInput.setAttribute('aria-required', on ? 'true' : 'false');
        noteInput.placeholder = on ? 'Opis (obowiązkowy)' : 'Opis (opcjonalnie)';
        if (on) noteBox.hidden = false;
        noteBtn.hidden = on;
      }

      function refresh() {
        const cents = keypadCents(v.amount);
        amountEl.textContent = displayAmount(v.amount);
        amountEl.classList.toggle('is-empty', !v.amount);
        saveBtn.disabled = cents <= 0;
        infoEl.textContent = info.info();
        const w = info.after(cents);
        warnEl.textContent = w ? w.text : '';
        warnEl.className = `sheet__warn${w ? ` sheet__warn--${w.level}` : ''}`;
        dateBtn.textContent = v.date === todayISO() ? '📅 Dziś' : `📅 ${isValidDate(v.date) ? formatDate(v.date) : '?'}`;
        errEl.textContent = '';
      }

      const press = (key) => { v.amount = keypadPress(v.amount, key); refresh(); };

      root.append(
        h('div', { class: 'sheet__head' },
          h('span', { class: 'sheet__dot', 'aria-hidden': 'true' }),
          h('div', { class: 'sheet__titles' }, h('strong', { class: 'sheet__title' }, info.title), infoEl)),
        subRow, cardRow,
        amountEl, warnEl,
        h('div', { class: 'keypad', role: 'group', 'aria-label': 'Klawiatura kwoty' },
          KEYS.map((k) => h('button', { type: 'button', class: `key${k === 'back' ? ' key--back' : ''}`, 'data-key': k, 'aria-label': k === 'back' ? 'Usuń cyfrę' : k === ',' ? 'Przecinek' : k, onclick: () => press(k) }, KEY_LABEL[k] || k))),
        h('div', { class: 'sheet__opts' }, dateBtn, noteBtn,
          h('label', { class: 'chipbtn chipbtn--check' }, repeat, h('span', {}, '🔁 Co miesiąc'))),
        dateBox, noteBox, errEl, saveBtn);

      root.addEventListener('submit', async (e) => {
        e.preventDefault();
        const cents = keypadCents(v.amount);
        const tx = cleanTransaction({
          id: newId('tx'), type: kind, date: v.date, amount: cents, note: v.note,
          person: kind === 'income' ? target : undefined,
          accountId: kind === 'spend' || kind === 'deposit' ? target : undefined,
          categoryId: kind === 'expense' ? target : undefined,
          subId: v.subId || undefined,
          card: v.card || undefined,
          by: getPref('me'), at: Date.now(),
        });
        const problem = entryProblem(tx, getState());
        if (problem) { errEl.textContent = problem; if (needsNote) noteInput.focus(); return; }
        let markPaid = false;
        if (canMarkPaid()) {
          const answer = await askPaid(`${info.title}${v.subId ? ` › ${subs.find((x) => x.id === v.subId)?.name}` : ''}`, cents);
          if (answer === null) return; // cancelled: back to the keypad, nothing saved
          markPaid = answer;
        }
        const paidMonth = monthKey(v.date);
        const recurringId = v.repeat ? newId('rec') : null;
        const warning = info.after(cents);
        update((s) => {
          s.transactions.push(tx);
          if (markPaid) setPaid(s, paidMonth, target, v.subId || '', true);
          if (recurringId) s.recurring.push(makeRecurring(tx, recurringId));
        });
        close();
        const sign = kind === 'income' ? '+' : '−';
        toast(`Zapisano: ${info.title}${v.subId ? ` › ${subs.find((x) => x.id === v.subId)?.name}` : ''} ${sign}${formatMoney(cents)}${recurringId ? ' · co miesiąc' : ''}${warning ? ` ${warning.text}` : ''}`, warning?.level === 'bad' ? 'error' : 'success', {
          label: 'Cofnij',
          onclick: () => update((s) => {
            s.transactions = s.transactions.filter((t) => t.id !== tx.id);
            if (markPaid) setPaid(s, paidMonth, target, v.subId || '', false);
            if (recurringId) s.recurring = s.recurring.filter((r) => r.id !== recurringId);
          }),
        });
      });

      // Typing on a computer keyboard works too (digits, comma, Backspace); Enter saves.
      root.addEventListener('keydown', (e) => {
        if (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (/^[0-9,.]$/.test(e.key)) { e.preventDefault(); press(e.key); } else if (e.key === 'Backspace') { e.preventDefault(); press('back'); }
      });

      refresh();
      return root;
    },
  });
}

return { openEntrySheet };
})();

// ---- views/entries.js ----
__modules['views/entries.js'] = (() => {
const { h, select, confirmDialog, toast } = __modules['ui/dom.js'];
const { formatMoney } = __modules['core/money.js'];
const { monthKey, monthLabel, formatDate, addMonths } = __modules['core/dates.js'];
const { TX_TYPES, SET_BALANCE, SET_BALANCE_LABEL, SPECIAL_TARGETS, ROTATING_TARGETS, targetInfo } = __modules['core/model.js'];
const TYPE_LABELS = { ...TX_TYPES, [SET_BALANCE]: SET_BALANCE_LABEL };
const { update } = __modules['store.js'];
const { getPref } = __modules['prefs.js'];
const { section, emptyState } = __modules['views/common.js'];
const { entryForm } = __modules['views/entryForm.js'];
const TYPE_SHORT = { income: 'Przychód', deposit: 'Wpłata na konto', spend: 'Wydatek z konta', expense: 'Wydatek stały', transfer: 'Przeniesienie', [SET_BALANCE]: 'Ustawienie salda' };
const PAGE = 100; // rows shown at once; "Pokaż więcej" adds the next page
const SIGN = { income: 1, deposit: -1, expense: -1, spend: -1, transfer: 0, [SET_BALANCE]: 0 };

const subName = (list, parentId, subId) => {
  const name = subId ? list.find((x) => x.id === parentId)?.subs?.find((x) => x.id === subId)?.name : null;
  return name ? ` › ${name}` : '';
};

function describeTarget(state, t) {
  const acc = (id) => targetInfo(state, id)?.name ?? '?';
  switch (t.type) {
    case 'income': return t.person;
    case 'deposit': return `→ ${acc(t.accountId)}`;
    case 'spend': return `${acc(t.accountId)}${subName(state.accounts, t.accountId, t.subId)} →${t.card === 'none' ? ' · poza budżetem' : t.card ? ` 💳 ${t.card}` : ''}`;
    case 'expense': return `${state.categories.find((c) => c.id === t.categoryId)?.name ?? '?'}${subName(state.categories, t.categoryId, t.subId)}`;
    case 'transfer': return `${acc(t.accountId)} → ${acc(t.toAccountId)}`;
    case SET_BALANCE: return `${acc(t.accountId)} = saldo`;
    default: return '';
  }
}

function renderEntries(ctx) {
  const { state, ui, rerender, today } = ctx;
  const f = ui.entries;
  if (!f.month) f.month = monthKey(today);
  const me = getPref('me');
  if (!f.who) f.who = 'all';

  const months = new Set([monthKey(today), ...state.transactions.map((t) => monthKey(t.date))]);
  const monthOpts = [['all', 'Wszystkie miesiące'], ...[...months].sort().reverse().map((k) => [k, monthLabel(k)])];
  const targetOpts = [['all', 'Wszystkie konta i kategorie'], ...state.accounts.map((a) => [a.id, `Konto: ${targetInfo(state, a.id).name}`]), ...Object.entries(SPECIAL_TARGETS).map(([id, t]) => [id, `Odłożone: ${t.name}`]), ...Object.entries(ROTATING_TARGETS).map(([id, t]) => [id, `Konto: ${t.name}`]), ...state.categories.map((c) => [c.id, `Kategoria: ${c.name}`])];

  const list = state.transactions
    .filter((t) => f.month === 'all' || monthKey(t.date) === f.month)
    .filter((t) => f.type === 'all' || t.type === f.type)
    .filter((t) => f.target === 'all' || t.accountId === f.target || t.toAccountId === f.target || t.categoryId === f.target)
    .filter((t) => f.who === 'all' || t.by === (f.who === 'mine' ? me : f.who))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

  const refilter = () => { f.limit = PAGE; rerender(); }; // a new filter starts again from the first page
  const filters = h('div', { class: 'filters' },
    h('div', { class: 'filters__group' },
    h('button', { class: 'btn btn--icon', type: 'button', 'aria-label': 'Poprzedni miesiąc', disabled: f.month === 'all', onclick: () => { f.month = addMonths(f.month, -1); refilter(); } }, '‹'),
    h('label', { class: 'sr-only', for: 'flt-month' }, 'Miesiąc'),
    select(monthOpts, f.month, { id: 'flt-month', onchange: (e) => { f.month = e.target.value; refilter(); } }),
    h('button', { class: 'btn btn--icon', type: 'button', 'aria-label': 'Następny miesiąc', disabled: f.month === 'all', onclick: () => { f.month = addMonths(f.month, 1); refilter(); } }, '›')),
    f.month === 'all' ? null : h('button', { class: 'btn btn--small', type: 'button', id: 'flt-all-months', onclick: () => { f.month = 'all'; refilter(); } }, 'Cała historia'),
    h('label', { class: 'sr-only', for: 'flt-type' }, 'Rodzaj'),
    select([['all', 'Wszystkie rodzaje'], ...Object.entries(TYPE_LABELS)], f.type, { id: 'flt-type', onchange: (e) => { f.type = e.target.value; refilter(); } }),
    h('label', { class: 'sr-only', for: 'flt-target' }, 'Konto lub kategoria'),
    select(targetOpts, f.target, { id: 'flt-target', onchange: (e) => { f.target = e.target.value; refilter(); } }),
    h('label', { class: 'sr-only', for: 'flt-who' }, 'Kto dodał'),
    select([['all', 'Wszyscy'], ...(me ? [['mine', 'Tylko moje']] : []), ['Adam', 'Dodał Adam'], ['Ada', 'Dodała Ada']], f.who, { id: 'flt-who', onchange: (e) => { f.who = e.target.value; refilter(); } }));

  const editing = ui.entries.editingId ? state.transactions.find((t) => t.id === ui.entries.editingId) : null;

  const limit = f.limit || PAGE;
  const shown = list.slice(0, limit);
  const rows = shown.map((t) => h('tr', { class: t.date > today ? 'is-future' : '' },
    h('td', { class: 'c-date', 'data-label': 'Data' }, formatDate(t.date), t.date > today ? h('span', { class: 'badge badge--info' }, 'przyszła data') : null),
    h('td', { class: 'c-type', 'data-label': 'Rodzaj' }, TYPE_SHORT[t.type]),
    h('td', { class: 'c-target', 'data-label': 'Konto / kategoria' }, describeTarget(state, t)),
    h('td', { class: 'note c-note', 'data-label': 'Opis' }, t.note),
    h('td', { class: 'by c-by', 'data-label': 'Kto' }, t.by || ''),
    h('td', { class: `num amount amount--${SIGN[t.type] > 0 ? 'in' : SIGN[t.type] < 0 ? 'out' : 'neutral'}` }, `${t.type === SET_BALANCE ? '= ' : SIGN[t.type] > 0 ? '+' : SIGN[t.type] < 0 ? '−' : ''}${formatMoney(t.amount)}`),
    h('td', { class: 'actions' },
      h('button', { class: 'btn btn--small', type: 'button', 'aria-label': `Edytuj wpis z ${formatDate(t.date)}`, onclick: () => { ui.entries.editingId = t.id; rerender(); document.getElementById('edit-form')?.scrollIntoView({ block: 'center' }); } }, 'Edytuj'),
      h('button', { class: 'btn btn--small btn--danger-ghost', type: 'button', 'aria-label': `Usuń wpis z ${formatDate(t.date)}`, onclick: async () => {
        if (!(await confirmDialog(`Usunąć wpis „${TYPE_LABELS[t.type]}” na ${formatMoney(t.amount)} z dnia ${formatDate(t.date)}?`))) return;
        update((s) => { s.transactions = s.transactions.filter((x) => x.id !== t.id); });
        toast('Usunięto wpis.');
      } }, 'Usuń'))));

  return h('div', { class: 'stack' },
    section('Dodaj wpis', entryForm({ idPrefix: 'add' })),
    editing ? section('Edytuj wpis', h('div', { id: 'edit-form' }, entryForm({ tx: editing, idPrefix: 'edit', onDone: () => { ui.entries.editingId = null; rerender(); } }))) : null,
    section('Wpisy', filters,
      list.length
        ? h('div', { class: 'table-wrap' }, h('table', { class: 'table', id: 'entries-table' },
          h('thead', {}, h('tr', {}, ['Data', 'Rodzaj', 'Konto / kategoria', 'Opis', 'Kto', 'Kwota', ''].map((c, i) => h('th', { scope: 'col', class: i === 5 ? 'num' : '' }, c)))),
          h('tbody', {}, rows)))
        : emptyState('Brak wpisów dla wybranych filtrów.'),
      list.length ? h('p', { class: 'muted', id: 'entries-count' }, shown.length < list.length ? `Pokazano ${shown.length} z ${list.length} wpisów` : `Liczba wpisów: ${list.length}`) : null,
      shown.length < list.length ? h('button', { type: 'button', class: 'btn', id: 'entries-more', onclick: () => { f.limit = limit + PAGE; rerender(); } }, `Pokaż kolejne ${Math.min(PAGE, list.length - shown.length)}`) : null));
}

return { describeTarget, renderEntries };
})();

// ---- views/start.js ----
__modules['views/start.js'] = (() => {
const { h, confirmDialog, toast } = __modules['ui/dom.js'];
const { formatMoney, formatShort } = __modules['core/money.js'];
const { monthKey, monthLabel, formatDate, addMonths } = __modules['core/dates.js'];
const { reportDay, periodKey, periodLabel, periodReport } = __modules['core/report.js'];
const { PEOPLE, SPECIAL_TARGETS, ROTATING_TARGETS, accountUsage } = __modules['core/model.js'];
const { position, monthStats, accountBalances, accountFill, limitStatus, accountStatus, recentEntries, rotatingBalance } = __modules['core/calc.js'];
const { paidSummary, dueItems, setPaid, setDueAmount } = __modules['core/subs.js'];
const { parseAmount, centsToInput } = __modules['core/money.js'];
const { reminderDue } = __modules['core/reminder.js'];
const { update, getFileHandle, getState } = __modules['store.js'];
const { supportsFileAccess } = __modules['storage.js'];
const { getPref, setPref } = __modules['prefs.js'];
const { cloud, cloudActions, cloudEnabled } = __modules['cloud/cloud.js'];
const { virtualAccounts, physicalAccounts, activeCategories, miniBar, paidDot, hiddenOnHome } = __modules['views/common.js'];
const { accountIcon } = __modules['ui/icons.js'];
const { openEntrySheet } = __modules['views/entrySheet.js'];
const { editEntryDialog } = __modules['views/itemDialogs.js'];
const { describeTarget } = __modules['views/entries.js'];
// Start screen: the first thing you see is "add an expense" – tiles of accounts and categories, each in its own color.

const TYPES = [['spend', 'Wydatek'], ['deposit', 'Wpłata'], ['income', 'Przychód']];
const PERSON_COLOR = { Adam: '#38bdf8', Ada: '#f472b6' };

function tile({ kind, target, name, color, sub, subTone = '', bar = null, id, paid = null, onPick = null, item = null }) {
  return h('button', { type: 'button', class: `tile${subTone ? ` tile--${subTone}` : ''}`, id, 'data-kind': kind, 'data-target': target, style: `--tc:${color}`, onclick: onPick || (() => openEntrySheet({ kind, target })) },
    paid === null ? null : h('span', { class: 'tile__paid', title: paid ? 'Zapłacone' : 'Niezapłacone' }, paidDot(paid)),
    accountIcon(item || { id: target, name, color }, 'xl'),
    h('span', { class: 'tile__name' }, name),
    h('span', { class: 'tile__sub' }, sub),
    bar);
}

function specialTiles(state, month) {
  const dep = monthStats(state, month).depositsByAccount;
  return Object.entries(SPECIAL_TARGETS).map(([id, t]) => tile({
    kind: 'deposit', target: id, name: t.name, color: t.color, item: { id, name: t.name, color: t.color }, id: `tile-deposit-${id.slice(1)}`, sub: `w tym mies.: ${formatShort(dep.get(id) || 0)}`,
  }));
}

function rotatingTiles(state, today, month) {
  const dep = monthStats(state, month).depositsByAccount;
  return Object.entries(ROTATING_TARGETS).map(([id, t]) => tile({
    kind: 'deposit', target: id, name: t.name, color: t.color, item: { id, name: t.name, color: t.color }, id: `tile-deposit-${id.slice(1)}`,
    sub: `${formatShort(rotatingBalance(state, t.card, today))} · wpłacono ${formatShort(dep.get(id) || 0)}`,
  }));
}

function accountTiles(state, today, kind, list) {
  const balances = accountBalances(state, today);
  return list.filter((a) => !hiddenOnHome(a, balances.get(a.id))).map((a) => {
    const bal = balances.get(a.id);
    // A new account that was never used is not a warning just because it is empty.
    const untouched = bal === 0 && a.opening === 0 && accountUsage(state, a.id) === 0;
    const status = untouched ? 'ok' : accountStatus(bal, a.threshold);
    const fill = accountFill(state, a, today);
    return tile({
      kind, target: a.id, name: a.name, color: a.color, item: a, id: `tile-${kind}-${a.id}`,
      sub: formatShort(bal), subTone: status === 'negative' ? 'bad' : status === 'low' ? 'warn' : '',
      bar: miniBar(fill.fraction, a.color, status === 'negative' ? 'bad' : status === 'low' ? 'warn' : 'ok'),
    });
  });
}

function categoryTiles(state, month) {
  const spent = monthStats(state, month).byCategory;
  return activeCategories(state).filter((c) => !c.special).map((c) => {
    const s = spent.get(c.id) || 0;
    const ps = c.track === false ? null : paidSummary(state, month, c.id);
    const l = limitStatus(s, c.limit);
    return tile({
      kind: 'expense', target: c.id, name: c.name, color: c.color, item: c, id: `tile-expense-${c.id}`, paid: ps && ps.total ? ps.unpaid === 0 : null,
      sub: c.limit ? `zostało ${formatShort(l.left)}` : s ? formatShort(s) : '–',
      subTone: l.level === 'over' ? 'bad' : l.level === 'warn' ? 'warn' : '',
      bar: c.limit ? miniBar(l.fraction, c.color, l.level === 'over' ? 'bad' : l.level === 'warn' ? 'warn' : 'ok') : null,
    });
  });
}

function recentSection(state, ui, rerender, go) {
  const me = getPref('me');
  const onlyMine = Boolean(me) && ui.onlyMine;
  const list = recentEntries(state, { count: 5, by: onlyMine ? me : null });
  const colorOf = (t) => (t.type === 'income' ? PERSON_COLOR[t.person] : SPECIAL_TARGETS[t.accountId]?.color || (state.accounts.find((a) => a.id === t.accountId) || state.categories.find((c) => c.id === t.categoryId))?.color) || '#94a3b8';
  const sign = { income: '+', deposit: '−', spend: '−', expense: '−', transfer: '' };
  return h('section', { class: 'recent', 'aria-labelledby': 'recent-title' },
    h('div', { class: 'recent__head' },
      h('h2', { id: 'recent-title', class: 'section-title' }, h('button', { type: 'button', class: 'recent__open', id: 'recent-open', 'aria-label': 'Ostatnie wpisy – otwórz pełną historię transakcji', onclick: () => go('entries') }, 'Ostatnie wpisy', h('span', { class: 'recent__open-more', 'aria-hidden': 'true' }, 'cała historia ›'))),
      me ? h('label', { class: 'chipbtn chipbtn--check' }, h('input', { type: 'checkbox', id: 'only-mine', checked: onlyMine, onchange: (e) => { ui.onlyMine = e.target.checked; rerender(); } }), h('span', {}, 'Tylko moje')) : null),
    list.length
      ? h('ul', { class: 'recent__list', id: 'recent-list' }, list.map((t) => h('li', { class: 'recent__row', 'data-id': t.id, style: `--tc:${colorOf(t)}` },
        h('span', { class: 'recent__dot', 'aria-hidden': 'true' }),
        h('div', { class: 'recent__main' },
          h('strong', { class: 'recent__title' }, describeTarget(state, t)),
          h('span', { class: 'recent__meta' }, [formatDate(t.date), t.by, t.note].filter(Boolean).join(' · '))),
        h('span', { class: `recent__amount${t.type === 'income' ? ' is-in' : ''}` }, `${sign[t.type]}${formatMoney(t.amount)}`),
        h('button', { type: 'button', class: 'btn btn--icon', 'aria-label': `Edytuj wpis ${describeTarget(state, t)}`, onclick: () => editEntryDialog(t) }, '✎'),
        h('button', { type: 'button', class: 'btn btn--icon btn--danger-ghost', 'aria-label': `Usuń wpis ${describeTarget(state, t)}`, onclick: async () => {
          if (!(await confirmDialog(`Usunąć wpis „${describeTarget(state, t)}” na ${formatMoney(t.amount)}?`))) return;
          update((s) => { s.transactions = s.transactions.filter((x) => x.id !== t.id); });
          toast('Usunięto wpis.', 'info', { label: 'Cofnij', onclick: () => update((s) => { s.transactions.push(t); }) });
        } }, '✕'))))
      : h('p', { class: 'muted', id: 'recent-empty' }, onlyMine ? 'Nie dodałeś(-aś) jeszcze żadnych wpisów.' : 'Tu pojawi się pięć ostatnich wpisów.'));
}

/** At most one slim notice at a time, so the tiles always stay on the first screen. Most important first. */
function notice(ctx) {
  const { state, ui, today, go, rerender, actions } = ctx;
  const bar = (id, text, tone, ...buttons) => h('div', { class: `banner banner--${tone} banner--compact`, id, role: 'status' }, h('span', {}, text), ...buttons);
  const small = (label, onclick, extra = '', id = null) => h('button', { type: 'button', class: `btn btn--small${extra}`, id, onclick }, label);
  if (cloudEnabled() && cloud.info.ok && !cloud.user && cloud.kind === 'signed-out') {
    return bar('login-banner', 'Zaloguj się, żeby dane były wspólne na telefonach.', 'warn', small('Zaloguj przez Google', () => cloudActions.signIn(), ' btn--primary', 'login-btn'));
  }
  if (cloudEnabled() && cloud.info.ok && !cloud.user && cloud.kind === 'unavailable') {
    return bar('login-banner', 'Brak połączenia z chmurą – wpisy zapisują się na telefonie.', 'warn');
  }
  if (!getPref('me')) {
    return bar('who-banner', 'Kto korzysta z tego telefonu?', 'info', PEOPLE.map((p) => small(p, () => { setPref('me', p); rerender(); })));
  }
  if (reminderDue(state, today, getPref('remindDismissed'))) {
    return bar('reminder-banner', `Minęło 10. – uzupełnij przychody za ${monthLabel(monthKey(today)).toLowerCase()}.`, 'info',
      small('Później', () => { setPref('remindDismissed', monthKey(today)); rerender(); }));
  }
  // From the 10th: the report of the period that has just ended (10th – 9th) is ready.
  if (Number(today.slice(8, 10)) >= reportDay(state)) {
    const key = addMonths(periodKey(today, reportDay(state)), -1);
    const rep = periodReport(state, key);
    const toMove = rep.cards.filter((c) => c.total > 0).map((c) => `${c.card} ${formatMoney(c.total)}`).join(', ');
    if ((toMove || rep.unexplained.length) && getPref('reportDismissed') !== key) {
      return bar('report-banner', `Raport ${periodLabel(key, reportDay(state))}: ${toMove ? `do przelania ${toMove}` : 'brak wydatków z kart'}${rep.unexplained.length ? ` · do wyjaśnienia: ${rep.unexplained.length} (${formatMoney(rep.unexplainedTotal)})` : ''}.`, 'info',
        small('Zobacz', () => { ui.stats.cardPeriod = key; go('stats'); }, ' btn--primary', 'report-open'), small('Później', () => { setPref('reportDismissed', key); rerender(); }, '', 'report-later'));
    }
  }
  if (state.accounts.length && !state.snapshots.length && !state.transactions.length) {
    return bar('balances-banner', 'Na start ustaw aktualne salda kont.', 'info', small('Ustaw salda', () => go('manage')));
  }
  if (!cloudEnabled() && !getFileHandle() && supportsFileAccess() && state.transactions.length === 0) {
    return bar('file-banner', 'Wybierz plik, w którym zapisują się dane (albo zostaw zapis w przeglądarce).', 'info',
      small('Utwórz plik', actions.createFile, ' btn--primary'), small('Otwórz', actions.openFile));
  }
  return null;
}

const pluralItems = (n) => `${n} ${n === 1 ? 'pozycja' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'pozycje' : 'pozycji'}`;

/** Editable amount of one "Do zapłaty" item (only when it is a single entry; otherwise shown read-only). */
function dueAmountInput(it, month, rerender) {
  const entries = getState().transactions.filter((t) => t.type === 'expense' && t.categoryId === it.categoryId && (t.subId || '') === it.subId && monthKey(t.date) === month).length;
  if (entries !== 1) return h('span', { class: 'due__amount', title: 'Kilka wpisów – zmień je w zakładce „Wpisy”' }, formatMoney(it.amount));
  const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', class: 'due__input', 'aria-label': `Kwota: ${it.label} (zł)`, value: centsToInput(it.amount), 'data-cents': it.amount });
  const commit = () => {
    const parsed = parseAmount(input.value);
    if (!parsed.ok || !parsed.value || parsed.value <= 0) { toast(parsed.ok ? 'Podaj kwotę większą od zera.' : parsed.error, 'error'); input.value = centsToInput(it.amount); return; }
    if (parsed.value === it.amount) { input.value = centsToInput(it.amount); return; }
    let error = null;
    update((s) => { error = setDueAmount(s, month, it.categoryId, it.subId, parsed.value); });
    if (error) { toast(error, 'error'); rerender(); } else toast(`Zmieniono kwotę: ${it.label} → ${formatMoney(parsed.value)}`, 'success');
  };
  input.addEventListener('change', commit);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
  return input;
}

/** One calm line "Do zapłaty": [dot] label · N pozycji ... amount ▾ "Do zapłaty: N · suma ▾"; tap to expand the list, each item has a one-tap "Zapłacone". */
function dueStrip(ctx) {
  const { state, ui, today, rerender } = ctx;
  const month = monthKey(today);
  const items = dueItems(state, month);
  if (!items.length) return null;
  const sum = items.reduce((s, x) => s + x.amount, 0);
  const open = ui.dueOpen === true;
  return h('section', { class: `due${open ? ' is-open' : ''}`, id: 'due-strip', 'aria-label': 'Do zapłaty' },
    h('button', { type: 'button', class: 'due__head', id: 'due-toggle', 'aria-expanded': open ? 'true' : 'false', onclick: () => { ui.dueOpen = !open; rerender(); } },
      h('span', { class: 'due__dot', 'aria-hidden': 'true' }),
      h('span', { class: 'due__text' }, 'Do zapłaty', h('span', { class: 'due__count', id: 'due-count', 'data-count': items.length }, pluralItems(items.length))),
      h('strong', { class: 'due__sum', 'data-cents': sum }, formatMoney(sum)),
      h('span', { class: 'due__chev', 'aria-hidden': 'true' }, open ? '▴' : '▾')),
    open ? h('ul', { class: 'due__list' }, items.map((it) => h('li', { class: 'due__row', 'data-item': `${it.categoryId}/${it.subId}` },
      h('span', { class: 'due__name' }, it.label),
      dueAmountInput(it, month, rerender),
      h('button', { type: 'button', class: 'btn btn--small due__pay', 'aria-label': `Oznacz jako zapłacone: ${it.label}`, onclick: () => update((s) => setPaid(s, month, it.categoryId, it.subId, true)) }, 'Zapłacone')))) : null);
}

function renderStart(ctx) {
  const { state, ui, today, go, rerender } = ctx;
  const month = monthKey(today);
  const m = monthStats(state, month);
  const p = position(state, { month, uptoDate: today });
  const type = ui.addType || 'spend';

  const groups = [];
  if (type === 'spend') {
    groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Z kont wirtualnych' },
      h('h2', { class: 'section-title' }, 'Z konta wirtualnego'),
      h('div', { class: 'tiles' }, accountTiles(state, today, 'spend', virtualAccounts(state)))));
    if (physicalAccounts(state).length) {
      groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Z kont fizycznych' },
        h('h2', { class: 'section-title' }, 'Z konta fizycznego'),
        h('div', { class: 'tiles' }, accountTiles(state, today, 'spend', physicalAccounts(state)))));
    }
    groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Kategorie' },
      h('h2', { class: 'section-title' }, 'Stałe wydatki'),
      h('div', { class: 'tiles' }, categoryTiles(state, month))));
    const outside = state.categories.find((c) => c.special === 'outside' && !c.archived);
    if (outside) {
      groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Poza budżetem' },
        h('h2', { class: 'section-title' }, 'Dodatkowo'),
        h('div', { class: 'tiles' }, tile({ kind: 'expense', target: outside.id, name: outside.name, color: outside.color, item: outside, id: 'tile-expense-outside', sub: (monthStats(state, month).byCategory.get(outside.id) || 0) ? formatShort(monthStats(state, month).byCategory.get(outside.id)) : 'opis wymagany' }))));
    }
  } else if (type === 'deposit') {
    groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Wpłata na konto' },
      h('h2', { class: 'section-title' }, 'Wpłata na konto wirtualne'),
      h('p', { class: `free-line${m.toDistribute < 0 ? ' is-neg' : ''}`, id: 'free-line' }, 'Do rozdysponowania: ', h('strong', { 'data-cents': m.toDistribute }, formatMoney(m.toDistribute))),
      h('div', { class: 'tiles' }, accountTiles(state, today, 'deposit', virtualAccounts(state)))));
    if (physicalAccounts(state).length) {
      groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Wpłata na konto fizyczne' },
        h('h2', { class: 'section-title' }, 'Wpłata na konto fizyczne'),
        h('div', { class: 'tiles' }, accountTiles(state, today, 'deposit', physicalAccounts(state)))));
    }
    groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Wpłata na konto rotacyjne' },
      h('h2', { class: 'section-title' }, 'Wpłata na konta rotacyjne'),
      h('div', { class: 'tiles' }, rotatingTiles(state, today, month))));
    groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Wpłata na oszczędności' },
      h('h2', { class: 'section-title' }, 'Odłożenie na oszczędności'),
      h('div', { class: 'tiles' }, specialTiles(state, month))));
  } else {
    groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Przychód' },
      h('h2', { class: 'section-title' }, 'Czyj przychód?'),
      h('div', { class: 'tiles' }, PEOPLE.map((person) => tile({ kind: 'income', target: person, name: person, color: PERSON_COLOR[person], item: { id: `person_${person}`, name: person, color: PERSON_COLOR[person] }, sub: `w tym mies.: ${formatShort(m.incomeByPerson[person] || 0)}`, id: `tile-income-${person}` })))));
  }

  return h('div', { class: 'start' },
    dueStrip(ctx),
    notice(ctx),
    h('button', { type: 'button', class: 'glance', id: 'glance', onclick: () => go('accounts'), 'aria-label': 'Przejdź do kont' },
      h('span', { class: 'glance__item' }, h('span', { class: 'glance__label' }, 'Razem do dyspozycji'), h('strong', { class: p.total < 0 ? 'is-neg' : '', 'data-cents': p.total, id: 'glance-total' }, formatShort(p.total))),
      h('span', { class: 'glance__item' }, h('span', { class: 'glance__label' }, 'Na rotacyjnych'), h('strong', { class: p.rotating < 0 ? 'is-neg' : '', 'data-cents': p.rotating, id: 'glance-rotating' }, formatShort(p.rotating)))),
    h('div', { class: 'segmented segmented--tabs', role: 'group', 'aria-label': 'Rodzaj wpisu' },
      TYPES.map(([id, label]) => h('button', { type: 'button', class: `segmented__opt${type === id ? ' is-active' : ''}`, id: `add-type-${id}`, 'aria-pressed': type === id ? 'true' : 'false', onclick: () => { ui.addType = id; rerender(); } }, label))),
    ...groups,
    recentSection(state, ui, rerender, go));
}

return { renderStart };
})();

// ---- views/more.js ----
__modules['views/more.js'] = (() => {
const { h } = __modules['ui/dom.js'];
const LINKS = [
  ['entries', 'Wpisy', 'Wszystkie wpisy, filtry, edycja i usuwanie'],
  ['sheet', 'Arkusz roczny', 'Tylko do odczytu: sumy z wpisów dla każdego miesiąca i konta'],
  ['summary', 'Podsumowanie roku', 'Wnioski z całego roku'],
  ['balances', 'Salda i waluty', 'ING, OKO, żelazna rezerwa, $ i €, kursy'],
  ['fixed', 'Stałe wydatki', 'Zapłacone / niezapłacone w tym miesiącu'],
  ['bulk', 'Wiele wpisów naraz', 'Wszystkie pola w jednej kolumnie (np. przychody i wpłaty na początku miesiąca)'],
  ['manage', 'Konta i kategorie', 'Nazwy, podkategorie, kolejność, kolory, limity, usuwanie, salda'],
  ['settings', 'Ustawienia i wygląd', 'Kto korzysta z telefonu, motyw jasny/ciemny, powtarzane wpisy, przypomnienie'],
  ['data', 'Chmura i kopie zapasowe', 'Logowanie, synchronizacja, kopia JSON'],
];

function renderMore({ go }) {
  return h('nav', { class: 'more', 'aria-label': 'Więcej' }, h('ul', { class: 'more__list' }, LINKS.map(([id, title, hint]) => h('li', {},
    h('a', { href: `#${id}`, class: 'more__link', onclick: (e) => { e.preventDefault(); go(id); } },
      h('span', { class: 'more__text' }, h('strong', {}, title), h('span', { class: 'muted' }, hint)),
      h('span', { class: 'more__chevron', 'aria-hidden': 'true' }, '›'))))));
}

return { renderMore };
})();

// ---- update.js ----
__modules['update.js'] = (() => {
// Online version only: forcing the newest files onto this device.

/** Throws away the service worker and its cache, then reloads: the newest files are fetched from the server. */
async function forceRefresh() {
  try {
    const regs = await navigator.serviceWorker?.getRegistrations?.();
    await Promise.all((regs || []).map((r) => r.unregister()));
    await Promise.all((await caches.keys()).filter((k) => k.startsWith('budzet-')).map((k) => caches.delete(k)));
  } catch (err) {
    console.warn('Odświeżanie:', err.message);
  }
  location.reload();
}


return { forceRefresh };
})();

// ---- core/alerts.js ----
__modules['core/alerts.js'] = (() => {
const { monthKey } = __modules['core/dates.js'];
const { formatMoney } = __modules['core/money.js'];
const { accountStatus, accountBalances } = __modules['core/calc.js'];
const { dueItems } = __modules['core/subs.js'];
const { accountUsage } = __modules['core/model.js'];
/**
 * Things worth a phone notification today: fixed costs that are due (an amount entered, not yet marked paid) and accounts whose
 * balance fell to / below their alarm threshold. `key` makes a notification fire once per day for the same situation.
 */
function pendingAlerts(state, today) {
  const out = [];
  const due = dueItems(state, monthKey(today));
  if (due.length) {
    const sum = due.reduce((s, x) => s + x.amount, 0);
    out.push({ key: `due|${today}`, tag: 'due', title: 'Opłaty do zapłaty', body: `${due.length} ${due.length === 1 ? 'pozycja' : 'pozycji'} na ${formatMoney(sum)}: ${due.slice(0, 3).map((x) => x.label).join(', ')}${due.length > 3 ? '…' : ''}` });
  }
  const balances = accountBalances(state, today);
  for (const a of state.accounts) {
    if (a.deleted || a.archived || (a.opening === 0 && accountUsage(state, a.id) === 0)) continue;
    const bal = balances.get(a.id);
    const status = accountStatus(bal, a.threshold);
    if (status === 'ok') continue;
    out.push({ key: `bal|${a.id}|${status}|${today}`, tag: `bal-${a.id}`, title: status === 'negative' ? `Konto „${a.name}” na minusie` : `Konto „${a.name}” – mało pieniędzy`, body: `Saldo: ${formatMoney(bal)}${a.threshold ? ` (próg ostrzeżenia ${formatMoney(a.threshold)})` : ''}` });
  }
  return out;
}

return { pendingAlerts };
})();

// ---- notify.js ----
__modules['notify.js'] = (() => {
const { getPref, setPref } = __modules['prefs.js'];
const { pendingAlerts } = __modules['core/alerts.js'];
// Local notifications only (no server, no push): they appear when the app is opened or while it stays open.
// A phone cannot be woken by a static web page; for a reminder with the app closed use the calendar event in Ustawienia.

const notificationsSupported = () => 'Notification' in window;
const notificationsOn = () => notificationsSupported() && getPref('notify') === true && window.Notification.permission === 'granted';

/** Asks the browser for permission (must run from a tap) and remembers the choice on this device. */
async function enableNotifications() {
  if (!notificationsSupported()) return { ok: false, message: 'Ta przeglądarka nie obsługuje powiadomień. Na iPhonie dodaj najpierw aplikację do ekranu początkowego.' };
  const permission = window.Notification.permission === 'granted' ? 'granted' : await window.Notification.requestPermission();
  if (permission !== 'granted') {
    setPref('notify', false);
    return { ok: false, message: permission === 'denied' ? 'Powiadomienia są zablokowane w ustawieniach przeglądarki/telefonu dla tej strony.' : 'Nie zezwolono na powiadomienia.' };
  }
  setPref('notify', true);
  return { ok: true, message: 'Powiadomienia włączone na tym urządzeniu.' };
}

function disableNotifications() { setPref('notify', false); }

/** Shows a notification through the service worker when there is one (needed on phones), otherwise directly. */
async function showNotification(title, body, tag = undefined) {
  const options = { body, tag, lang: 'pl', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png' };
  try {
    const reg = await navigator.serviceWorker?.getRegistration?.();
    if (reg?.showNotification) { await reg.showNotification(title, options); return true; }
    new window.Notification(title, options);
    return true;
  } catch { return false; }
}

/** Shows what is due today and was not shown yet (once per day per situation). Safe to call often. */
async function checkNotifications(state, today) {
  if (!notificationsOn()) return 0;
  const sent = new Set(getPref('notified', []));
  let shown = 0;
  for (const a of pendingAlerts(state, today)) {
    if (sent.has(a.key)) continue;
    if (await showNotification(a.title, a.body, a.tag)) { sent.add(a.key); shown += 1; }
  }
  if (shown) setPref('notified', [...sent].slice(-60));
  return shown;
}

return { notificationsSupported, notificationsOn, enableNotifications, disableNotifications, showNotification, checkNotifications };
})();

// ---- views/settings.js ----
__modules['views/settings.js'] = (() => {
const { h, toast, confirmDialog, select } = __modules['ui/dom.js'];
const { formatMoney } = __modules['core/money.js'];
const { PEOPLE } = __modules['core/model.js'];
const { describeRecurring } = __modules['core/recurring.js'];
const { buildReminderIcs, REMINDER_DAY } = __modules['core/reminder.js'];
const { update } = __modules['store.js'];
const { forceRefresh } = __modules['update.js'];
const { getPref, setPref, applyTheme } = __modules['prefs.js'];
const { section, chipGroup } = __modules['views/common.js'];
const { notificationsSupported, notificationsOn, enableNotifications, disableNotifications, showNotification, checkNotifications } = __modules['notify.js'];
const { todayISO } = __modules['core/dates.js'];
const { reportDay, periodDays, MAX_REPORT_DAY } = __modules['core/report.js'];
function downloadReminder() {
  const blob = new Blob([buildReminderIcs()], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: 'budzet-przypomnienie.ics' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderSettings({ state, rerender }) {
  const me = getPref('me');
  const theme = getPref('theme', 'dark');
  return h('div', { class: 'stack' },
    section('Ten telefon',
      h('p', { class: 'muted' }, 'Wybór dotyczy tylko tego urządzenia. Wpisy dodane stąd będą podpisane tym imieniem.'),
      chipGroup({ legend: 'Kto z niego korzysta', id: 'set-me', name: 'set-me', value: me, options: PEOPLE.map((p) => [p, p]), onchange: (v) => { setPref('me', v); toast(`Wpisy będą podpisane: ${v}.`, 'success'); rerender(); } }),
      chipGroup({ legend: 'Wygląd', id: 'set-theme', name: 'set-theme', value: theme, options: [['dark', 'Ciemny'], ['light', 'Jasny']], onchange: (v) => { setPref('theme', v); applyTheme(v); rerender(); } })),
    section('Miesiąc rozliczeniowy',
      h('p', { class: 'muted' }, 'Raporty (wydane z kont wirtualnych, rozliczenie kart rotacyjnych) liczą się od wybranego dnia miesiąca do dnia poprzedzającego go w następnym miesiącu. Zmiana działa wstecz na wszystkie okresy i na salda kont rotacyjnych.'),
      h('div', { class: 'field' }, h('label', { for: 'set-report-day' }, 'Okres zaczyna się w dniu miesiąca'),
        select(Array.from({ length: MAX_REPORT_DAY }, (_v, i) => [String(i + 1), `${i + 1}.`]), String(reportDay(state)), { id: 'set-report-day', onchange: (e) => {
          const day = Number(e.target.value);
          update((s) => { s.settings.reportDay = day; });
          toast(`Okres rozliczeniowy: ${periodDays(day)}`, 'success');
        } }))),
    section('Powiadomienia',
      h('p', { class: 'muted' }, 'Aplikacja przypomni o opłatach do zapłaty (z wpisaną kwotą, jeszcze nieodznaczonych) i ostrzeże, gdy saldo konta spadnie do progu ostrzeżenia lub poniżej. Raz dziennie dla danej sprawy. To powiadomienia lokalne: pojawiają się, gdy otworzysz aplikację lub gdy jest otwarta w tle. Przy zamkniętej aplikacji użyj przypomnienia z kalendarza poniżej.'),
      notificationsSupported()
        ? [chipGroup({ legend: 'Powiadomienia na tym urządzeniu', id: 'set-notify', name: 'set-notify', value: notificationsOn() ? 'on' : 'off', options: [['off', 'Wyłączone'], ['on', 'Włączone']], onchange: async (v) => {
          if (v === 'on') { const r = await enableNotifications(); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok) checkNotifications(state, todayISO()); } else { disableNotifications(); toast('Powiadomienia wyłączone na tym urządzeniu.', 'info'); }
          rerender();
        } }),
        notificationsOn() ? h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', id: 'notify-test', onclick: async () => { const ok = await showNotification('Budżet domowy', 'Tak będą wyglądać powiadomienia.', 'test'); toast(ok ? 'Wysłano powiadomienie testowe.' : 'Nie udało się pokazać powiadomienia.', ok ? 'success' : 'error'); } }, 'Wyślij powiadomienie testowe')) : null]
        : h('p', { class: 'banner banner--warn' }, 'Ta przeglądarka nie obsługuje powiadomień. Na iPhonie działają dopiero po dodaniu aplikacji do ekranu początkowego (iOS 16.4 lub nowszy).')),
    section('Powtarzane co miesiąc',
      h('p', { class: 'muted' }, 'Dodajesz je przy wpisie przyciskiem „Co miesiąc”. Aplikacja sama doda taki wpis w wybranym dniu każdego miesiąca (przy najbliższym otwarciu, jeśli telefon był wyłączony).'),
      state.recurring.length
        ? h('ul', { class: 'rec-list', id: 'recurring-list' }, state.recurring.map((r) => h('li', { class: `rec-row${r.active ? '' : ' is-paused'}`, 'data-id': r.id },
          h('div', { class: 'rec-row__main' }, h('strong', {}, describeRecurring(state, r)), h('span', { class: 'muted' }, `${formatMoney(r.amount)} · ${r.day}. dnia miesiąca${r.active ? '' : ' · wstrzymane'}`)),
          h('button', { type: 'button', class: 'btn btn--small', onclick: () => update((s) => { const x = s.recurring.find((y) => y.id === r.id); x.active = !x.active; }) }, r.active ? 'Wstrzymaj' : 'Wznów'),
          h('button', { type: 'button', class: 'btn btn--small btn--danger-ghost', onclick: async () => {
            if (!(await confirmDialog(`Przestać powtarzać „${describeRecurring(state, r)}”? Dotychczasowe wpisy zostają.`, 'Przestań'))) return;
            update((s) => { s.recurring = s.recurring.filter((y) => y.id !== r.id); });
          } }, 'Usuń'))))
        : h('p', { class: 'muted', id: 'recurring-empty' }, 'Nic nie jest jeszcze powtarzane.')),
    document.documentElement.dataset.build === 'web' ? section('Wersja aplikacji',
      h('p', { class: 'muted' }, `Wersja: ${document.documentElement.dataset.version}. Aplikacja sama sprawdza, czy jest nowsza, przy każdym otwarciu.`),
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', id: 'force-refresh', onclick: forceRefresh }, '↻ Odśwież aplikację teraz'))) : null,
    section('Przypomnienie',
      h('p', {}, `Od ${REMINDER_DAY}. dnia miesiąca na ekranie startowym pojawia się przypomnienie o uzupełnieniu przychodów, dopóki nie dodacie przychodu za dany miesiąc.`),
      h('p', { class: 'muted' }, `Strona internetowa bez własnego serwera nie może wiarygodnie wysyłać powiadomień, gdy aplikacja jest zamknięta. Jeśli chcecie sygnał z telefonu, pobierzcie wydarzenie do kalendarza: powtarza się co miesiąc ${REMINDER_DAY}. o 9:00 i przypomina nawet przy zamkniętej aplikacji (otwórzcie pobrany plik, a kalendarz zapyta o dodanie).`),
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', id: 'download-ics', onclick: downloadReminder }, '📅 Pobierz przypomnienie do kalendarza'))));
}

return { renderSettings };
})();

// ---- core/bulk.js ----
__modules['core/bulk.js'] = (() => {
const { parseAmount } = __modules['core/money.js'];
const { isValidDate } = __modules['core/dates.js'];
const { newId, cleanTransaction, validateTransaction, SET_BALANCE, ROTATING_TARGETS } = __modules['core/model.js'];
/**
 * Turns the quick-entry form (one amount field per income source, category and account) into transactions.
 * rows: [{ key, kind: 'income'|'expense'|'deposit'|'spend', target, subId?, text }]. Empty fields are skipped.
 * Returns { txs, errors } where errors maps row key (or 'date') to a Polish message. Nothing is valid if errors exist.
 */
function buildBulkTransactions(state, { date, note = '', rows, by = null, now = Date.now() }) {
  const errors = {};
  const txs = [];
  if (!isValidDate(date)) errors.date = 'Podaj prawidłową datę.';
  for (const row of rows) {
    const parsed = parseAmount(row.text);
    if (!parsed.ok) { errors[row.key] = parsed.error; continue; }
    if (!parsed.value) continue; // empty or 0
    const tx = cleanTransaction({
      id: newId('tx'), type: row.kind, date, amount: parsed.value, note, by, at: now,
      person: row.kind === 'income' ? row.target : undefined,
      accountId: row.kind === 'deposit' || row.kind === 'spend' ? row.target : undefined,
      categoryId: row.kind === 'expense' ? row.target : undefined,
      subId: row.subId || undefined,
    });
    if (!errors.date) {
      const err = validateTransaction(tx, state);
      if (err) { errors[row.key] = err; continue; }
    }
    txs.push(tx);
  }
  return { txs: Object.keys(errors).length ? [] : txs, errors };
}

/** Effect of the typed (not yet saved) amounts on the money left to distribute. */
function pendingDelta(rows) {
  let delta = 0;
  for (const row of rows) {
    const p = parseAmount(row.text);
    if (!p.ok || !p.value) continue;
    if (row.kind === 'income') delta += p.value;
    else if (row.kind === 'expense' || row.kind === 'deposit') delta -= p.value;
  }
  return delta;
}

/**
 * Balance settings for many accounts at once. Empty fields leave the account alone;
 * an existing setting on the same day for that account is replaced (not duplicated).
 * Mutates `state` only when there are no errors. Returns { count, errors }.
 */
function applyBalanceSettings(state, { date, rows }) {
  const errors = {};
  if (!isValidDate(date)) errors.date = 'Podaj prawidłową datę.';
  const changes = [];
  for (const row of rows) {
    const parsed = parseAmount(row.text, { allowNegative: true });
    if (!parsed.ok) { errors[row.accountId] = parsed.error; continue; }
    if (parsed.value === null) continue;
    if (!state.accounts.some((a) => a.id === row.accountId) && !Object.hasOwn(ROTATING_TARGETS, row.accountId)) { errors[row.accountId] = 'Nieznane konto.'; continue; }
    changes.push({ accountId: row.accountId, amount: parsed.value });
  }
  if (Object.keys(errors).length) return { count: 0, errors };
  for (const c of changes) {
    state.transactions = state.transactions.filter((t) => !(t.type === SET_BALANCE && t.accountId === c.accountId && t.date === date));
    state.transactions.push({ id: newId('bal'), type: SET_BALANCE, date, amount: c.amount, note: '', accountId: c.accountId });
  }
  return { count: changes.length, errors };
}

/** Fresh start: removes all entries and bank balances, keeps accounts (opening 0), categories and rates. */
function clearHistory(state) {
  state.transactions = [];
  state.snapshots = [];
  for (const a of state.accounts) a.opening = 0;
}

return { buildBulkTransactions, pendingDelta, applyBalanceSettings, clearHistory };
})();

// ---- views/bulkForm.js ----
__modules['views/bulkForm.js'] = (() => {
const { accountIcon } = __modules['ui/icons.js'];
const { h, toast } = __modules['ui/dom.js'];
const { formatMoney } = __modules['core/money.js'];
const { todayISO, isValidDate, monthKey, monthLabel } = __modules['core/dates.js'];
const { PEOPLE, SPECIAL_TARGETS, ROTATING_TARGETS } = __modules['core/model.js'];
const { monthStats } = __modules['core/calc.js'];
const { buildBulkTransactions, pendingDelta } = __modules['core/bulk.js'];
const { update, getState } = __modules['store.js'];
const { getPref } = __modules['prefs.js'];
const { activeAccounts, activeCategories } = __modules['views/common.js'];
// Quick entry: every income source, category and account has its own amount field, all visible at once.

const safeId = (key) => `q-${key.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

function bulkForm() {
  const state = getState();
  const groups = [
    { title: 'Przychody', kind: 'income', items: PEOPLE.map((p) => ({ target: p, label: p })) },
    { title: 'Wydatki stałe', kind: 'expense', items: activeCategories(state).filter((c) => !c.special).map((c) => ({ target: c.id, label: c.name, subs: c.subs })) },
    { title: 'Wpłaty na konta wirtualne', kind: 'deposit', items: [...activeAccounts(state).map((a) => ({ target: a.id, label: a.name, color: a.color, ref: a })), ...Object.entries(SPECIAL_TARGETS).map(([id, t]) => ({ target: id, label: t.name, color: t.color, ref: { id, name: t.name, color: t.color } })), ...Object.entries(ROTATING_TARGETS).map(([id, t]) => ({ target: id, label: t.name, color: t.color, ref: { id, name: t.name, color: t.color } }))] },
    { title: 'Wydatki z kont wirtualnych', kind: 'spend', items: activeAccounts(state).map((a) => ({ target: a.id, label: a.name, color: a.color, subs: a.subs, ref: a })) },
  ].filter((g) => g.items.length);

  const rows = [];
  const dateInput = h('input', { type: 'date', id: 'q-date', value: todayISO(), required: true, 'aria-describedby': 'q-date-err' });
  const noteInput = h('input', { type: 'text', id: 'q-note', maxlength: 200, placeholder: 'np. wypłata, rachunki za grudzień' });
  const dateErr = h('p', { class: 'field__error', id: 'q-date-err' });
  const availEls = [];
  const makeAvail = (id) => { const el = h('div', { class: 'avail', id, 'aria-live': 'polite' }); availEls.push(el); return el; };

  function refreshAvail() {
    const date = dateInput.value;
    const entered = rows.map((r) => ({ kind: r.kind, text: r.input.value }));
    for (const el of availEls) {
      if (!isValidDate(date)) { el.replaceChildren(); continue; }
      const key = monthKey(date);
      const now = monthStats(getState(), key).toDistribute;
      const after = now + pendingDelta(entered);
      el.className = `avail${after < 0 ? ' avail--over' : ''}`;
      el.replaceChildren(...[
        h('span', {}, `Do rozdysponowania (${monthLabel(key)}): `), h('strong', { 'data-cents': now }, formatMoney(now)),
        after !== now ? h('span', {}, ' → po zapisie: ', h('strong', { 'data-cents': after, class: 'avail__after' }, formatMoney(after))) : null,
        after < 0 ? h('span', { class: 'avail__warn' }, ' ⚠ Więcej niż zostało z przychodów wspólnych.') : null].filter(Boolean));
    }
  }

  const sections = groups.map((g) => h('fieldset', { class: 'quick__group', 'data-kind': g.kind },
    h('legend', {}, g.title),
    g.kind === 'deposit' ? makeAvail('q-avail-deposit') : null,
    g.items.flatMap((item) => {
      // An item with sub-categories gets one field per sub-category (grouped under its name) plus one for "no sub-category".
      const fields = item.subs?.length
        ? [{ subId: '', label: `${item.label} – bez podkategorii`, head: item }, ...item.subs.map((s) => ({ subId: s.id, label: s.name, sub: true }))]
        : [{ subId: '', label: item.label, color: item.color }];
      return fields.map((field) => {
        const key = `${g.kind}:${item.target}${field.subId ? `:${field.subId}` : ''}`;
        const id = safeId(key);
        const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', id, class: 'quick__input', placeholder: '0,00', 'aria-describedby': `${id}-err`, oninput: refreshAvail });
        const err = h('p', { class: 'field__error', id: `${id}-err` });
        rows.push({ key, kind: g.kind, target: item.target, subId: field.subId, input, err });
        const dotColor = field.color || (field.head ? item.color : null);
        return h('div', { class: `quick__row${field.sub ? ' quick__row--sub' : ''}${field.head ? ' quick__row--head' : ''}`, 'data-parent': item.subs?.length ? item.target : null },
          h('label', { for: id }, dotColor && item.ref ? accountIcon(item.ref, 'sm') : dotColor ? h('span', { class: 'acc-card__dot', style: `background:${dotColor};color:${dotColor}`, 'aria-hidden': 'true' }) : null, field.label),
          input, err);
      });
    })));

  dateInput.addEventListener('input', refreshAvail);
  const form = h('form', { class: 'quick', id: 'quick-form', novalidate: true, 'aria-label': 'Szybki wpis' },
    h('div', { class: 'quick__meta' },
      h('div', { class: 'field' }, h('label', { for: 'q-date' }, 'Data wpisów'), dateInput, dateErr),
      h('div', { class: 'field' }, h('label', { for: 'q-note' }, 'Opis (opcjonalnie, dla wszystkich)'), noteInput)),
    sections,
    makeAvail('q-avail-total'),
    h('div', { class: 'form-actions quick__actions' },
      h('button', { type: 'submit', class: 'btn btn--primary' }, 'Zapisz wszystko'),
      h('button', { type: 'reset', class: 'btn' }, 'Wyczyść pola')),
    h('p', { class: 'muted' }, 'Wypełnij tylko potrzebne pola – puste są pomijane. Enter zapisuje. Każda kwota tworzy osobny wpis z wybraną datą. Przeniesienia między kontami dodasz w zakładce „Wpisy”.'));

  form.addEventListener('reset', () => setTimeout(() => { for (const r of rows) { r.err.textContent = ''; r.input.removeAttribute('aria-invalid'); } refreshAvail(); }, 0));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const { txs, errors } = buildBulkTransactions(getState(), {
      date: dateInput.value, note: noteInput.value.trim(), by: getPref('me'),
      rows: rows.map((r) => ({ key: r.key, kind: r.kind, target: r.target, subId: r.subId, text: r.input.value })),
    });
    dateErr.textContent = errors.date || '';
    if (errors.date) dateInput.setAttribute('aria-invalid', 'true'); else dateInput.removeAttribute('aria-invalid');
    for (const r of rows) {
      r.err.textContent = errors[r.key] || '';
      if (errors[r.key]) r.input.setAttribute('aria-invalid', 'true'); else r.input.removeAttribute('aria-invalid');
    }
    if (Object.keys(errors).length) {
      form.querySelector('[aria-invalid="true"]')?.focus();
      toast('Popraw zaznaczone pola – nic nie zostało zapisane.', 'error');
      return;
    }
    if (!txs.length) { toast('Wpisz przynajmniej jedną kwotę.', 'error'); return; }
    update((s) => { s.transactions.push(...txs); });
    toast(`Zapisano ${txs.length} ${txs.length === 1 ? 'wpis' : txs.length < 5 ? 'wpisy' : 'wpisów'}.`, 'success');
  });

  refreshAvail();
  return form;
}

return { bulkForm };
})();

// ---- core/grid.js ----
__modules['core/grid.js'] = (() => {
const { monthKey } = __modules['core/dates.js'];
// Read-only year sheet: one cell = the total of one kind of entry for one month and one target.

/** kind: 'income' (target = person), 'deposit' | 'spend' (target = account id), 'expense' (target = category id). */
function cellEntries(state, month, kind, target) {
  return state.transactions.filter((t) => t.type === kind && monthKey(t.date) === month
    && (kind === 'income' ? t.person === target : kind === 'expense' ? t.categoryId === target : t.accountId === target));
}

function cellValue(state, month, kind, target) {
  return cellEntries(state, month, kind, target).reduce((s, t) => s + t.amount, 0);
}

return { cellEntries, cellValue };
})();

// ---- views/sheet.js ----
__modules['views/sheet.js'] = (() => {
const { h, select } = __modules['ui/dom.js'];
const { formatMoney } = __modules['core/money.js'];
const { monthsOfYear, monthKey, MONTH_NAMES } = __modules['core/dates.js'];
const { monthStats, availableYears } = __modules['core/calc.js'];
const { cellValue } = __modules['core/grid.js'];
const { accountIcon } = __modules['ui/icons.js'];
const { PEOPLE, SPECIAL_TARGETS, ROTATING_TARGETS, targetInfo } = __modules['core/model.js'];
// Year overview (read-only): months in rows, every income source, category and account in its own column.
// Everything is taken from the entries; nothing is typed here.

function usedInYear(state, year, pred) {
  return state.transactions.some((t) => t.date.startsWith(`${year}-`) && pred(t));
}

function renderSheet(ctx) {
  const { state, ui, rerender, today } = ctx;
  const years = availableYears(state, Number(today.slice(0, 4)));
  if (!ui.sheet.year) ui.sheet.year = years[0];
  const year = ui.sheet.year;
  const months = monthsOfYear(year);
  const nowKey = monthKey(today);

  const categories = state.categories.filter((c) => !c.archived || usedInYear(state, year, (t) => t.categoryId === c.id));
  const depAccounts = state.accounts.filter((a) => (!a.archived && !a.deleted) || usedInYear(state, year, (t) => t.type === 'deposit' && t.accountId === a.id));
  const spendAccounts = state.accounts.filter((a) => (!a.archived && !a.deleted) || usedInYear(state, year, (t) => t.type === 'spend' && t.accountId === a.id));

  const groups = [
    { title: 'Przychody', cls: 'grp-income', cols: [
      ...PEOPLE.map((p) => ({ label: p, kind: 'income', target: p })),
      { label: 'Wspólnie', calc: (m) => m.income, cls: 'calc' }] },
    { title: 'Wydatki stałe', cls: 'grp-fixed', cols: [
      ...categories.filter((c) => !c.special).map((c) => ({ label: c.name, kind: 'expense', target: c.id })),
      ...categories.filter((c) => c.special).map((c) => ({ label: c.name, calc: (m) => m.byCategory.get(c.id) || 0, cls: 'calc' }))] }, // "Poza budżetem" needs a description, so it is entered only from its tile
    { title: 'Wpłaty na konta wirtualne', cls: 'grp-deposit', cols: [
      ...depAccounts.map((a) => ({ label: targetInfo(state, a.id).name, kind: 'deposit', target: a.id, color: a.color, item: a })),
      ...Object.entries({ ...SPECIAL_TARGETS, ...ROTATING_TARGETS }).map(([id, t]) => ({ label: t.name, kind: 'deposit', target: id, color: t.color, item: { id, name: t.name, color: t.color } })),
      { label: 'Do rozdysponowania', calc: (m) => m.toDistribute, cls: 'calc calc--key', id: 'to-distribute' }] },
    { title: 'Wydatki z kont wirtualnych', cls: 'grp-spend', cols: [
      ...spendAccounts.map((a) => ({ label: targetInfo(state, a.id).name, kind: 'spend', target: a.id, color: a.color, item: a })),
      // savings pools and rotating accounts appear here only in years when something was paid straight from them
      ...Object.entries({ ...SPECIAL_TARGETS, ...ROTATING_TARGETS }).filter(([id]) => usedInYear(state, year, (t) => t.type === 'spend' && t.accountId === id)).map(([id, t]) => ({ label: t.name, kind: 'spend', target: id, color: t.color, item: { id, name: t.name, color: t.color } }))] },
    { title: 'Razem', cls: 'grp-total', cols: [{ label: 'Wydatki', calc: (m) => m.outflow, cls: 'calc' }] },
  ].filter((g) => g.cols.length);
  const cols = groups.flatMap((g) => g.cols.map((c) => ({ ...c, group: g.cls })));
  const stats = months.map((k) => monthStats(state, k));

  const head = h('thead', {},
    h('tr', {}, h('th', { scope: 'col', rowspan: 2, class: 'year-sheet__corner' }, 'Miesiąc'),
      groups.map((g) => h('th', { scope: 'colgroup', colspan: g.cols.length, class: `year-sheet__group ${g.cls}` }, g.title))),
    h('tr', {}, cols.map((c) => h('th', { scope: 'col', class: `year-sheet__col ${c.group}${c.cls ? ` ${c.cls}` : ''}` },
      c.item ? accountIcon(c.item, 'sm') : c.color ? h('span', { class: 'acc-card__dot', style: `background:${c.color};color:${c.color}`, 'aria-hidden': 'true' }) : null, c.label))));

  const body = h('tbody', {}, months.map((k, i) => h('tr', { class: k === nowKey ? 'is-current' : '' },
    h('th', { scope: 'row' }, MONTH_NAMES[i]),
    cols.map((c) => {
      if (c.calc) {
        const v = c.calc(stats[i]);
        return h('td', { class: `num ${c.cls}${v < 0 ? ' is-neg' : ''}`, id: c.id && k === nowKey ? 'to-distribute-now' : null, 'data-cents': v }, v ? formatMoney(v) : '—');
      }
      const v = cellValue(state, k, c.kind, c.target);
      return h('td', { class: `num ${c.group}${v ? '' : ' is-empty'}`, id: `c-${c.kind}-${c.target}-${k}`, 'data-cents': v }, v ? formatMoney(v) : '—');
    }))));

  const sum = (c) => (c.calc ? stats.reduce((s, m) => s + c.calc(m), 0) : months.reduce((s, k) => s + cellValue(state, k, c.kind, c.target), 0));
  const foot = h('tfoot', {}, h('tr', {}, h('th', { scope: 'row' }, 'Suma'), cols.map((c) => { const v = sum(c); return h('td', { class: `num${v < 0 ? ' is-neg' : ''}`, 'data-label': c.label, 'data-cents': v }, formatMoney(v)); })));

  return h('div', { class: 'stack' },
    h('div', { class: 'filters' }, h('label', { for: 'sheet-year' }, 'Rok'),
      select(years.map((y) => [String(y), String(y)]), String(year), { id: 'sheet-year', onchange: (e) => { ui.sheet.year = Number(e.target.value); rerender(); } })),
    h('section', { class: 'card' },
      h('h2', { class: 'card__title' }, `Arkusz ${year}`),
      h('p', { class: 'muted' }, 'Tylko do odczytu: liczby biorą się z wpisów (dodajesz je w zakładce Dodaj albo Wpisy). „—” = brak wpisów. „Do rozdysponowania” = przychody wspólne − wydatki stałe − wpłaty na konta.'),
      h('div', { class: 'table-wrap sheet-wrap', id: 'sheet-wrap' }, h('table', { class: 'table year-sheet', id: 'sheet' }, head, body, foot))));
}

return { renderSheet };
})();

// ---- views/setBalances.js ----
__modules['views/setBalances.js'] = (() => {
const { h, toast } = __modules['ui/dom.js'];
const { formatMoney } = __modules['core/money.js'];
const { todayISO, formatDate, isValidDate, addDays } = __modules['core/dates.js'];
const { accountBalances, balanceSettingOn, rotatingBalance } = __modules['core/calc.js'];
const { ROTATING_TARGETS } = __modules['core/model.js'];
const { applyBalanceSettings } = __modules['core/bulk.js'];
const { update, getState } = __modules['store.js'];
const { accountIcon } = __modules['ui/icons.js'];
// "Set current balances": corrects every virtual account at once without fake income or expenses.

function setBalancesSection(ui, rerender) {
  const state = getState();
  if (!ui.setBalances.date) ui.setBalances.date = todayISO();
  const date = ui.setBalances.date;
  const nextYear = Number(todayISO().slice(0, 4)) + 1;
  const accounts = state.accounts.filter((a) => !a.archived && !a.deleted);
  // Balance just before the setting of that day, so the user sees what is being corrected.
  const dayBefore = isValidDate(date) ? addDays(date, -1) : null;
  const before = dayBefore ? accountBalances(state, dayBefore) : new Map();
  const after = isValidDate(date) ? accountBalances(state, date) : new Map();

  const rows = [];
  const dateErr = h('p', { class: 'field__error', id: 'sb-date-err' });
  const form = h('form', { class: 'quick', id: 'set-balances', novalidate: true, 'aria-label': 'Ustaw salda kont' },
    h('div', { class: 'quick__meta' },
      h('div', { class: 'field' }, h('label', { for: 'sb-date' }, 'Saldo na dzień (początek dnia)'),
        h('input', { type: 'date', id: 'sb-date', value: date, 'aria-describedby': 'sb-date-err', onchange: (e) => { ui.setBalances.date = e.target.value; rerender(); } }), dateErr),
      h('div', { class: 'field' }, h('span', { class: 'field__label' }, 'Szybki wybór'),
        h('div', { class: 'form-actions' },
          h('button', { type: 'button', class: 'btn btn--small', onclick: () => { ui.setBalances.date = `${nextYear}-01-01`; rerender(); } }, `1 stycznia ${nextYear}`),
          h('button', { type: 'button', class: 'btn btn--small', onclick: () => { ui.setBalances.date = todayISO(); rerender(); } }, 'Dziś')))),
    h('fieldset', { class: 'quick__group', 'data-kind': 'balance' },
      h('legend', {}, 'Konta'),
      accounts.map((a) => {
        const id = `sb-${a.id}`;
        const existing = isValidDate(date) ? balanceSettingOn(state, a.id, date) : null;
        const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', id, class: 'quick__input', placeholder: formatMoney(before.get(a.id) ?? 0).replace(' zł', ''), 'aria-describedby': `${id}-hint ${id}-err` });
        const err = h('p', { class: 'field__error', id: `${id}-err` });
        rows.push({ accountId: a.id, input, err });
        return h('div', { class: 'quick__row' },
          h('label', { for: id }, accountIcon(a, 'sm'), a.name),
          input,
          h('p', { class: 'field__hint quick__hint', id: `${id}-hint` },
            existing ? `ustawione na ${formatDate(date)}: ${formatMoney(existing.amount)} · ` : '',
            `stan dzień wcześniej: ${formatMoney(before.get(a.id) ?? 0)} · na koniec tego dnia: ${formatMoney(after.get(a.id) ?? 0)}`),
          err);
      })),
    h('fieldset', { class: 'quick__group', 'data-kind': 'balance' },
      h('legend', {}, 'Konta rotacyjne (fizyczne)'),
      Object.values(ROTATING_TARGETS).map((t) => {
        const rid = Object.keys(ROTATING_TARGETS).find((k) => ROTATING_TARGETS[k] === t);
        const id = `sb-rot-${t.card}`;
        const now = isValidDate(date) ? rotatingBalance(state, t.card, date) : 0;
        const existing = isValidDate(date) ? balanceSettingOn(state, rid, date) : null;
        const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', id, class: 'quick__input', placeholder: formatMoney(now).replace(' zł', ''), 'aria-describedby': `${id}-hint ${id}-err` });
        const err = h('p', { class: 'field__error', id: `${id}-err` });
        rows.push({ accountId: rid, input, err });
        return h('div', { class: 'quick__row' },
          h('label', { for: id }, accountIcon({ ...t, id: rid }, 'sm'), t.name),
          input,
          h('p', { class: 'field__hint quick__hint', id: `${id}-hint` }, existing ? `ustawione na ${formatDate(date)}: ${formatMoney(existing.amount)} · ` : '', `na koniec tego dnia: ${formatMoney(now)} (pula + wpłaty − zapłacone kartą w okresie od 10. do 9.)`),
          err);
      })),
    h('div', { class: 'form-actions quick__actions' }, h('button', { type: 'submit', class: 'btn btn--primary' }, 'Ustaw salda')),
    h('p', { class: 'muted' }, 'Wpisz aktualny stan tylko tych kont, które chcesz zmienić – puste pola zostają bez zmian. To nie jest przychód ani wydatek: nie zmienia statystyk, wydatków ani kwoty do rozdysponowania, zmienia tylko saldo (a przez nie oszczędności i „Razem do dyspozycji”). Wpisy z tego dnia i późniejsze liczą się od nowego salda. Ustawienie można usunąć w zakładce „Wpisy”. Salda ING, OKO, ŻR i walut ustawiasz w „Salda i waluty”.'));

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    // Validate on a copy first so a typo never saves half of the balances.
    const draft = structuredClone(getState());
    const result = applyBalanceSettings(draft, { date: form.querySelector('#sb-date').value, rows: rows.map((r) => ({ accountId: r.accountId, text: r.input.value })) });
    dateErr.textContent = result.errors.date || '';
    for (const r of rows) {
      r.err.textContent = result.errors[r.accountId] || '';
      if (result.errors[r.accountId]) r.input.setAttribute('aria-invalid', 'true'); else r.input.removeAttribute('aria-invalid');
    }
    if (Object.keys(result.errors).length) { toast('Popraw zaznaczone pola – nic nie zostało zapisane.', 'error'); return; }
    if (!result.count) { toast('Wpisz saldo przynajmniej jednego konta.', 'error'); return; }
    update((s) => { s.transactions = draft.transactions; });
    toast(`Ustawiono saldo ${result.count} ${result.count === 1 ? 'konta' : 'kont'} na ${formatDate(form.querySelector('#sb-date').value)}.`, 'success');
  });

  return form;
}

return { setBalancesSection };
})();

// ---- views/subsEditor.js ----
__modules['views/subsEditor.js'] = (() => {
const { h, toast } = __modules['ui/dom.js'];
const { update } = __modules['store.js'];
const { addSub, renameSub, removeSub, setDefaultSub, moveSub, moveItem } = __modules['core/subs.js'];
// Editors used on the "Konta i kategorie" page: sub-categories of one account/category, and the up/down buttons for the order.
// Every change is saved at once (no extra "Zapisz"), they live outside the row's <form> so Enter never submits the wrong thing.

/** Up/down buttons. `ids` = ids of the group the item is sorted in (display order). */
function mover(state, kind, id, name, ids) {
  const pos = ids.indexOf(id);
  const btn = (dir, label, text) => h('button', {
    type: 'button', class: 'btn btn--icon', 'aria-label': `${label}: ${name}`, 'data-move': dir < 0 ? 'up' : 'down', disabled: pos + dir < 0 || pos + dir >= ids.length,
    onclick: () => update((s) => { moveItem(s, kind, id, dir, ids); }),
  }, text);
  return h('span', { class: 'mover' }, btn(-1, 'Przesuń wyżej', '↑'), btn(1, 'Przesuń niżej', '↓'));
}

function subsEditor(parent, kind) {
  const err = (msg) => toast(msg, 'error');
  const addInput = h('input', { type: 'text', maxlength: 40, placeholder: 'Nowa podkategoria', 'aria-label': `Nowa podkategoria: ${parent.name}`, 'data-sub-new': parent.id });
  const add = () => {
    let res;
    update((s) => { res = addSub(s, kind, parent.id, addInput.value); });
    if (res?.error) err(res.error);
  };
  addInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  return h('div', { class: 'subs', 'data-subs': parent.id },
    h('p', { class: 'subs__title' }, parent.subs.length ? 'Podkategorie (★ = domyślna, nieobowiązkowa)' : 'Podkategorie (opcjonalne)'),
    parent.subs.map((sub, i) => h('div', { class: 'subs__row', 'data-sub': sub.id },
      h('input', {
        type: 'text', maxlength: 40, value: sub.name, 'aria-label': `Nazwa podkategorii (${parent.name})`,
        onchange: (e) => {
          let problem = null;
          update((s) => { problem = renameSub(s, kind, parent.id, sub.id, e.target.value); });
          if (problem) { err(problem); e.target.value = sub.name; }
        },
      }),
      h('button', {
        type: 'button', class: 'btn btn--icon', 'data-default': sub.id, 'aria-pressed': parent.defaultSub === sub.id ? 'true' : 'false',
        'aria-label': parent.defaultSub === sub.id ? `Podkategoria ${sub.name} jest domyślna. Usuń ustawienie` : `Ustaw ${sub.name} jako domyślną`,
        onclick: () => update((s) => setDefaultSub(s, kind, parent.id, parent.defaultSub === sub.id ? null : sub.id)),
      }, parent.defaultSub === sub.id ? '★' : '☆'),
      h('button', { type: 'button', class: 'btn btn--icon', 'aria-label': `Przesuń wyżej: ${sub.name}`, disabled: i === 0, onclick: () => update((s) => { moveSub(s, kind, parent.id, sub.id, -1); }) }, '↑'),
      h('button', { type: 'button', class: 'btn btn--icon', 'aria-label': `Przesuń niżej: ${sub.name}`, disabled: i === parent.subs.length - 1, onclick: () => update((s) => { moveSub(s, kind, parent.id, sub.id, 1); }) }, '↓'),
      h('button', { type: 'button', class: 'btn btn--icon btn--danger-ghost', 'aria-label': `Usuń podkategorię ${sub.name}`, onclick: () => update((s) => removeSub(s, kind, parent.id, sub.id)) }, '✕'))),
    h('div', { class: 'subs__add' }, addInput, h('button', { type: 'button', class: 'btn btn--small', onclick: add }, 'Dodaj')));
}

return { mover, subsEditor };
})();

// ---- views/accounts.js ----
__modules['views/accounts.js'] = (() => {
const { h, select, confirmDialog, toast } = __modules['ui/dom.js'];
const { parseAmount, centsToInput, formatMoney } = __modules['core/money.js'];
const { LOCATIONS, isPhysical, DEFAULT_THRESHOLD, validateAccountInput, validateCategoryInput, canDeleteCategory, accountUsage, categoryUsage, newId, nextAccountColor, nextColor } = __modules['core/model.js'];
const { accountBalances } = __modules['core/calc.js'];
const { update } = __modules['store.js'];
const { section, colorPicker, iconPicker } = __modules['views/common.js'];
const { accountIcon } = __modules['ui/icons.js'];
const { setBalancesSection } = __modules['views/setBalances.js'];
const { deleteAccountDialog } = __modules['views/itemDialogs.js'];
const { subsEditor, mover } = __modules['views/subsEditor.js'];
const { restoreAccount } = __modules['core/accounts.js'];
const LOCATION_OPTS = Object.entries(LOCATIONS);
const LOCATION_SHORT = { oko: 'na OKO', ing: 'na ING', own: 'osobne' };

// Collapsible block whose open/closed state survives re-renders (kept in ui.manageOpen, keyed by `key`).
function fold(ui, key, { cls = '', id, attrs = {}, summary, open = false }, ...body) {
  ui.manageOpen ||= new Set();
  const el = h('details', { class: `fold ${cls}`.trim(), ...(id ? { id } : {}), ...attrs },
    h('summary', { class: 'fold__sum' }, summary), h('div', { class: 'fold__body' }, ...body));
  el.open = ui.manageOpen.has(key) || open;
  el.addEventListener('toggle', () => { if (el.open) ui.manageOpen.add(key); else ui.manageOpen.delete(key); });
  return el;
}

// After adding an item: expand its new row and bring it into view (the form sits far from the list).
function revealAfterAdd(ui, key, selector) {
  ui.manageOpen ||= new Set();
  ui.manageOpen.add(key);
  ui.manageOpen.delete('new-account');
  ui.manageOpen.delete('new-category');
  window.requestAnimationFrame(() => window.document.querySelector(selector)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
}

function readAccountForm(form) {
  const data = new FormData(form);
  const opening = parseAmount(data.get('opening'), { allowNegative: true });
  const threshold = parseAmount(data.get('threshold'));
  if (!opening.ok) return { error: `Saldo początkowe: ${opening.error}` };
  if (!threshold.ok) return { error: `Próg ostrzeżenia: ${threshold.error}` };
  return {
    value: {
      name: String(data.get('name') || '').trim(),
      location: String(data.get('location')),
      opening: opening.value ?? 0,
      threshold: threshold.value ?? 0,
      color: String(data.get('color') || '#22d3ee'),
      icon: String(data.get('icon') || ''),
      hidden: data.get('hidden') === 'on',
    },
  };
}

function accountFields(prefix, a) {
  return [
    h('div', { class: 'field' }, h('label', { for: `${prefix}-name` }, 'Nazwa'), h('input', { id: `${prefix}-name`, name: 'name', type: 'text', maxlength: 40, required: true, value: a.name })),
    h('div', { class: 'field' }, h('label', { for: `${prefix}-loc` }, 'Gdzie leżą pieniądze'), select(LOCATION_OPTS, a.location, { id: `${prefix}-loc`, name: 'location' })),
    h('div', { class: 'field' }, h('label', { for: `${prefix}-open` }, 'Saldo początkowe (zł)'), h('input', { id: `${prefix}-open`, name: 'opening', type: 'text', inputmode: 'decimal', value: centsToInput(a.opening) })),
    h('div', { class: 'field' }, h('label', { for: `${prefix}-thr` }, 'Ostrzegaj poniżej (zł)'), h('input', { id: `${prefix}-thr`, name: 'threshold', type: 'text', inputmode: 'decimal', value: centsToInput(a.threshold), 'aria-describedby': `${prefix}-thr-hint` }), h('p', { class: 'field__hint', id: `${prefix}-thr-hint` }, '0 = bez ostrzeżenia (minus i tak będzie czerwony)')),
    h('div', { class: 'field field--wide' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'hidden', id: `${prefix}-hidden`, checked: a.hidden === true, 'aria-describedby': `${prefix}-hidden-hint` }), 'Ukryj na ekranie głównym'),
      h('p', { class: 'field__hint', id: `${prefix}-hidden-hint` }, 'Konto nadal liczy się do sum, statystyk i kont wirtualnych. Wróci na ekran, gdy saldo spadnie poniżej progu ostrzeżenia.')),
    colorPicker({ value: a.color, id: `${prefix}-color` }),
    iconPicker({ account: a, id: `${prefix}-icon` }),
  ];
}

function accountRow(ctx, a, balance, groupIds) {
  const { state, ui } = ctx;
  const usage = accountUsage(state, a.id);
  const errEl = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: `row-form${a.archived ? ' is-archived' : ''}`, 'data-account': a.id, novalidate: true },
    h('div', { class: 'row-form__head' },
      mover(state, 'account', a.id, a.name, groupIds),
      h('span', { class: 'row-form__meta' }, `wpisów: ${usage}`)),
    h('div', { class: 'form-grid' }, accountFields(`acc-${a.id}`, a)),
    errEl,
    h('div', { class: 'form-actions' },
      h('button', { type: 'submit', class: 'btn btn--primary btn--small' }, 'Zapisz'),
      h('button', { type: 'button', class: 'btn btn--small', onclick: () => {
        update((s) => { const x = s.accounts.find((y) => y.id === a.id); x.archived = !x.archived; });
        toast(a.archived ? 'Przywrócono konto.' : 'Zarchiwizowano konto. Jego saldo nadal wlicza się do sum.');
      } }, a.archived ? 'Przywróć' : 'Archiwizuj'),
      h('button', { type: 'button', class: 'btn btn--small btn--danger-ghost', 'data-delete-account': a.id, onclick: () => deleteAccountDialog(a.id) }, 'Usuń')));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const { value, error } = readAccountForm(form);
    const err = error || validateAccountInput(value, state, a.id);
    if (err) { errEl.textContent = err; return; }
    update((s) => {
      const target = s.accounts.find((x) => x.id === a.id);
      Object.assign(target, value);
      if (!value.icon) delete target.icon; // empty = automatic icon
      if (!value.hidden) delete target.hidden;
    });
    toast('Zapisano konto.', 'success');
  });
  return fold(ui, `acc:${a.id}`, {
    cls: `fold--row${a.archived ? ' is-archived' : ''}`, attrs: { 'data-acct-row': a.id },
    summary: [accountIcon(a), h('span', { class: 'fold__name' }, a.name, a.archived ? h('span', { class: 'badge badge--info' }, 'archiwum') : null, h('small', { class: 'fold__sub' }, [LOCATION_SHORT[a.location], a.hidden ? 'ukryte na ekranie głównym' : ''].filter(Boolean).join(' · '))), h('span', { class: `fold__val${balance < 0 ? ' is-neg' : ''}` }, formatMoney(balance))],
  }, form, subsEditor(a, 'account'));
}

function newAccountForm(ctx) {
  const { state, ui } = ctx;
  const blank = { name: '', location: 'oko', opening: 0, threshold: DEFAULT_THRESHOLD, color: nextAccountColor(state) };
  const errEl = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: 'row-form row-form--new', id: 'new-account', novalidate: true },
    h('div', { class: 'form-grid' }, accountFields('acc-new', blank)), errEl,
    h('div', { class: 'form-actions' }, h('button', { type: 'submit', class: 'btn btn--primary' }, 'Dodaj konto')));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const { value, error } = readAccountForm(form);
    const err = error || validateAccountInput(value, state);
    if (err) { errEl.textContent = err; return; }
    const id = newId('acc');
    revealAfterAdd(ui, `acc:${id}`, `[data-acct-row="${id}"]`);
    update((s) => {
      const acc = { id, archived: false, deleted: false, subs: [], defaultSub: null, ...value };
      if (!acc.icon) delete acc.icon;
      if (!acc.hidden) delete acc.hidden;
      s.accounts.push(acc);
    });
    toast(`Dodano konto „${value.name}”.`, 'success');
  });
  return form;
}

function categoryRow(ctx, c, groupIds) {
  const { state, ui } = ctx;
  const usage = categoryUsage(state, c.id);
  const errEl = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: `cat-row${c.archived ? ' is-archived' : ''}`, 'data-category': c.id, novalidate: true },
    h('label', { class: 'sr-only', for: `cat-${c.id}-name` }, 'Nazwa kategorii'),
    h('input', { id: `cat-${c.id}-name`, name: 'name', type: 'text', maxlength: 40, value: c.name }),
    h('label', { class: 'cat-row__limit' }, h('span', {}, 'Limit (zł/mies.)'), h('input', { name: 'limit', type: 'text', inputmode: 'decimal', placeholder: 'brak', 'aria-label': `Limit miesięczny: ${c.name}`, value: c.limit ? centsToInput(c.limit) : '' })),
    colorPicker({ value: c.color, id: `cat-${c.id}-color`, name: 'color' }),
    iconPicker({ account: c, id: `cat-${c.id}-icon` }),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'loan', checked: c.loan }), 'kredyt'),
    h('span', { class: 'muted' }, `wpisów: ${usage}`),
    mover(state, 'category', c.id, c.name, groupIds),
    c.special ? null : h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'track', checked: c.track !== false }), 'śledź „zapłacone”'),
    h('button', { type: 'submit', class: 'btn btn--small' }, 'Zapisz'),
    h('button', { type: 'button', class: 'btn btn--small', onclick: () => update((s) => { const x = s.categories.find((y) => y.id === c.id); x.archived = !x.archived; }) }, c.archived ? 'Przywróć' : 'Archiwizuj'),
    h('button', { type: 'button', class: 'btn btn--small btn--danger-ghost', onclick: async () => {
      if (!canDeleteCategory(state, c.id)) { errEl.textContent = `Kategoria ma ${usage} wpisów – zarchiwizuj ją zamiast usuwać.`; return; }
      if (!(await confirmDialog(`Usunąć kategorię „${c.name}”?`))) return;
      update((s) => { s.categories = s.categories.filter((x) => x.id !== c.id); });
    } }, 'Usuń'),
    errEl);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    const limit = parseAmount(data.get('limit'));
    const err = validateCategoryInput({ name }, state, c.id) || (limit.ok ? null : `Limit: ${limit.error}`);
    if (err) { errEl.textContent = err; return; }
    update((s) => { const target = s.categories.find((x) => x.id === c.id);
      Object.assign(target, { name, loan: data.get('loan') === 'on', color: String(data.get('color')), limit: limit.value || 0, track: c.special ? false : data.get('track') === 'on' });
      if (data.get('icon')) target.icon = String(data.get('icon')); else delete target.icon; // empty = automatic icon
    });
    toast('Zapisano kategorię.', 'success');
  });
  return fold(ui, `cat:${c.id}`, {
    cls: `fold--row${c.archived ? ' is-archived' : ''}`, attrs: { 'data-cat-row': c.id },
    summary: [accountIcon(c), h('span', { class: 'fold__name' }, c.name, c.archived ? h('span', { class: 'badge badge--info' }, 'archiwum') : null, c.loan ? h('small', { class: 'fold__sub' }, 'kredyt') : null), h('span', { class: 'fold__val' }, c.limit ? `limit ${formatMoney(c.limit)}` : '')],
  }, form, subsEditor(c, 'category'));
}

function newCategoryForm(ctx) {
  const { state, ui } = ctx;
  const errEl = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: 'cat-row cat-row--new', id: 'new-category', novalidate: true },
    h('label', { class: 'sr-only', for: 'cat-new-name' }, 'Nazwa nowej kategorii'),
    h('input', { id: 'cat-new-name', name: 'name', type: 'text', maxlength: 40, placeholder: 'Nowa kategoria, np. Internet' }),
    h('label', { class: 'cat-row__limit' }, h('span', {}, 'Limit (zł/mies.)'), h('input', { name: 'limit', type: 'text', inputmode: 'decimal', placeholder: 'brak', 'aria-label': 'Limit miesięczny nowej kategorii' })),
    colorPicker({ value: nextColor(state), id: 'cat-new-color', name: 'color' }),
    iconPicker({ account: { id: 'cat_new', name: '', color: nextColor(state) }, id: 'cat-new-icon' }),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'loan' }), 'kredyt'),
    h('button', { type: 'submit', class: 'btn btn--primary btn--small' }, 'Dodaj kategorię'),
    errEl);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    const limit = parseAmount(data.get('limit'));
    const err = validateCategoryInput({ name }, state) || (limit.ok ? null : `Limit: ${limit.error}`);
    if (err) { errEl.textContent = err; return; }
    const id = newId('cat');
    revealAfterAdd(ui, `cat:${id}`, `[data-cat-row="${id}"]`);
    update((s) => { s.categories.push({ id, name, loan: data.get('loan') === 'on', archived: false, track: true, special: null, subs: [], defaultSub: null, color: String(data.get('color')), limit: limit.value || 0, ...(data.get('icon') ? { icon: String(data.get('icon')) } : {}) }); });
    toast(`Dodano kategorię „${name}”.`, 'success');
  });
  return form;
}

function renderAccounts(ctx) {
  const { state, today, ui, rerender } = ctx;
  const balances = accountBalances(state, today);
  const live = state.accounts.filter((a) => !a.deleted);
  const removed = state.accounts.filter((a) => a.deleted);
  const virtual = live.filter((a) => !isPhysical(a));
  const physical = live.filter(isPhysical);
  const rows = (list) => list.map((a) => accountRow(ctx, a, balances.get(a.id), list.map((x) => x.id)));
  const addBox = (key, id, label, form) => fold(ui, key, { cls: 'fold--add', id, summary: h('span', { class: 'btn btn--primary fold__add' }, `+ ${label}`) }, form);
  return h('div', { class: 'stack' },
    h('section', { class: 'card card--flush' }, fold(ui, 'set-balances', { cls: 'fold--panel', id: 'set-balances-box', summary: h('span', { class: 'fold__name' }, 'Ustaw salda kont wirtualnych', h('small', { class: 'fold__sub' }, 'poprawia salda bez wpisów przychodów i wydatków')) }, setBalancesSection(ui, rerender))),
    section(`Konta wirtualne (${virtual.length})`,
      h('p', { class: 'muted' }, 'Na OKO – podział pieniędzy z konta OKO Adam (odejmują się od oszczędności). Na ING – już wliczone w saldo Adam ING. Dotknij konta, aby je edytować.'),
      addBox('new-account', 'new-account-box', 'Dodaj konto', newAccountForm(ctx)),
      h('div', { class: 'fold-list' }, rows(virtual))),
    physical.length ? section(`Konta fizyczne (${physical.length})`,
      h('p', { class: 'muted' }, 'Prawdziwe, osobne konta (np. Żarcie). Ich saldo dodaje się do „Razem do dyspozycji”.'),
      h('div', { class: 'fold-list' }, rows(physical))) : null,
    removed.length ? h('section', { class: 'card' }, h('details', { class: 'details', id: 'deleted-accounts' },
      h('summary', {}, `Usunięte konta (${removed.length})`),
      h('ul', { class: 'plain-list' }, removed.map((a) => h('li', { class: 'deleted-row', 'data-deleted-account': a.id },
        h('span', {}, `${a.name} · wpisów: ${accountUsage(state, a.id)}`),
        h('button', { type: 'button', class: 'btn btn--small', onclick: () => {
          let problem = null;
          update((x) => { problem = restoreAccount(x, a.id); });
          toast(problem || 'Przywrócono konto.', problem ? 'error' : 'success');
        } }, 'Przywróć')))))) : null,
    section(`Kategorie wydatków stałych (${state.categories.length})`,
      h('p', { class: 'muted' }, 'Kategorie poza kontami. Zaznacz „kredyt”, aby liczyła się do „Kredyty ogółem”.'),
      addBox('new-category', 'new-category-box', 'Dodaj kategorię', newCategoryForm(ctx)),
      h('div', { class: 'fold-list' }, state.categories.map((c, _i, list) => categoryRow(ctx, c, list.map((x) => x.id))))));
}

return { renderAccounts };
})();

// ---- views/balances.js ----
__modules['views/balances.js'] = (() => {
const { h, select, toast } = __modules['ui/dom.js'];
const { parseAmount, parseRate, centsToInput, formatMoney, formatRate } = __modules['core/money.js'];
const { monthKey, monthLabel, monthsOfYear, formatDate, addMonths, todayISO, MONTH_SHORT } = __modules['core/dates.js'];
const { CURRENCIES, SNAPSHOT_FIELDS } = __modules['core/model.js'];
const { effectiveRate } = __modules['core/fx.js'];
const { position, resolveSnapshot, availableYears } = __modules['core/calc.js'];
const { update } = __modules['store.js'];
const { refreshRates } = __modules['rates.js'];
const { section } = __modules['views/common.js'];
const FIELD_INFO = {
  ing: { label: 'Adam ING (zł)', hint: 'saldo konta w innym banku', negative: true },
  oko: { label: 'OKO Adam (zł)', hint: 'całe konto oszczędnościowe, razem z kontami wirtualnymi', negative: true },
  zr: { label: 'ŻR – żelazna rezerwa (zł)', hint: 'gotówka w domu', negative: false },
  usd: { label: 'Gotówka w dolarach ($)', hint: 'liczba dolarów, przeliczana na zł', negative: false },
  eur: { label: 'Gotówka w euro (€)', hint: 'liczba euro, przeliczana na zł', negative: false },
};

function fxPanel(state) {
  return h('div', { class: 'fx-grid' }, CURRENCIES.map((cur) => {
    const fx = state.fx[cur];
    const eff = effectiveRate(fx);
    const errEl = h('p', { class: 'form-error', role: 'alert' });
    const form = h('form', { class: 'fx-card', 'data-currency': cur, novalidate: true },
      h('h3', {}, cur === 'USD' ? 'Dolar ($)' : 'Euro (€)'),
      h('p', { class: 'fx-card__rate' }, `Używany kurs: `, h('strong', { 'data-rate': eff.rate ?? '' }, eff.rate ? `${formatRate(eff.rate)} zł` : 'brak'),
        ' ', h('span', { class: 'muted' }, eff.source === 'manual' ? '(ręczny)' : eff.source === 'nbp' ? `(NBP z ${formatDate(eff.date || '')})` : '')),
      h('p', { class: 'muted' }, fx.fetched ? `Ostatni kurs NBP: ${formatRate(fx.fetched)} (${formatDate(fx.fetchedDate || '')})` : 'Kurs NBP nie został jeszcze pobrany.'),
      h('fieldset', { class: 'radio-row' }, h('legend', {}, 'Źródło kursu'),
        h('label', { class: 'check' }, h('input', { type: 'radio', name: 'mode', value: 'auto', checked: fx.mode === 'auto' }), 'Automatycznie z NBP'),
        h('label', { class: 'check' }, h('input', { type: 'radio', name: 'mode', value: 'manual', checked: fx.mode === 'manual' }), 'Ręcznie')),
      h('div', { class: 'field' }, h('label', { for: `fx-${cur}-manual` }, 'Kurs ręczny (zł)'),
        h('input', { id: `fx-${cur}-manual`, name: 'manual', type: 'text', inputmode: 'decimal', placeholder: 'np. 3,8400', value: fx.manual ? formatRate(fx.manual) : '' }),
        h('p', { class: 'field__hint' }, 'Używany w trybie ręcznym oraz gdy nie ma kursu z NBP (np. offline).')),
      errEl,
      h('button', { type: 'submit', class: 'btn btn--small btn--primary' }, 'Zapisz kurs'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = new FormData(form);
      const mode = data.get('mode');
      const manual = parseRate(data.get('manual'));
      if (!manual.ok) { errEl.textContent = manual.error; return; }
      if (mode === 'manual' && !manual.value) { errEl.textContent = 'W trybie ręcznym wpisz kurs.'; return; }
      update((s) => { Object.assign(s.fx[cur], { mode, manual: manual.value }); });
      toast(`Zapisano kurs ${cur}.`, 'success');
    });
    return form;
  }));
}

function snapshotForm(state, ui, rerender) {
  const month = ui.balances.month;
  const existing = state.snapshots.find((s) => s.month === month);
  const carried = resolveSnapshot(state, month);
  const shown = position(state, month === monthKey(todayISO()) ? { month, uptoDate: todayISO() } : { month });
  const errEl = h('p', { class: 'form-error', role: 'alert' });
  const monthOpts = [];
  for (let i = 1; i >= -24; i--) monthOpts.push([addMonths(ui.balances.base, i), monthLabel(addMonths(ui.balances.base, i))]);
  const form = h('form', { class: 'snapshot-form', id: 'snapshot-form', novalidate: true },
    h('div', { class: 'field field--inline' }, h('label', { for: 'snap-month' }, 'Miesiąc'),
      select(monthOpts, month, { id: 'snap-month', onchange: (e) => { ui.balances.month = e.target.value; rerender(); } })),
    h('div', { class: 'form-grid' }, SNAPSHOT_FIELDS.map((f) => {
      const own = existing ? existing[f] : null;
      const c = carried[f];
      const hint = own === null && c.value !== null ? `${FIELD_INFO[f].hint}. Puste = przeniesione z ${monthLabel(c.from)}: ${centsToInput(c.value)}` : FIELD_INFO[f].hint;
      const live = ['ing', 'oko', 'zr'].includes(f) && c.value !== null && shown[f] !== c.value ? `Wg aplikacji z przelewami od ostatniego zapisu: ${centsToInput(shown[f])}. ` : '';
      return h('div', { class: 'field' }, h('label', { for: `snap-${f}` }, FIELD_INFO[f].label),
        h('input', { id: `snap-${f}`, name: f, type: 'text', inputmode: 'decimal', value: centsToInput(own), placeholder: c.value !== null ? centsToInput(c.value) : '' }),
        h('p', { class: 'field__hint' }, `${live}${hint}`));
    })),
    errEl,
    h('div', { class: 'form-actions' },
      h('button', { type: 'submit', class: 'btn btn--primary' }, 'Zapisz salda'),
      existing ? h('button', { type: 'button', class: 'btn btn--danger-ghost', onclick: () => {
        update((s) => { s.snapshots = s.snapshots.filter((x) => x.month !== month); });
        toast(`Wyczyszczono salda za ${monthLabel(month)}.`);
      } }, 'Wyczyść ten miesiąc') : null));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const snap = { month, at: Date.now() };
    for (const f of SNAPSHOT_FIELDS) {
      const r = parseAmount(data.get(f), { allowNegative: FIELD_INFO[f].negative });
      if (!r.ok) { errEl.textContent = `${FIELD_INFO[f].label}: ${r.error}`; form.querySelector(`[name="${f}"]`).focus(); return; }
      snap[f] = r.value;
    }
    update((s) => {
      const prev = s.snapshots.find((x) => x.month === month);
      // Keep the exchange rate from the moment the cash amounts were recorded (for history charts).
      snap.usdRate = prev?.usdRate ?? effectiveRate(s.fx.USD).rate;
      snap.eurRate = prev?.eurRate ?? effectiveRate(s.fx.EUR).rate;
      s.snapshots = [...s.snapshots.filter((x) => x.month !== month), snap].sort((a, b) => a.month.localeCompare(b.month));
      if (SNAPSHOT_FIELDS.every((f) => snap[f] === null)) s.snapshots = s.snapshots.filter((x) => x.month !== month);
    });
    toast(`Zapisano salda za ${monthLabel(month)}.`, 'success');
  });
  return form;
}

function historyTable(state, year, today) {
  const rows = monthsOfYear(year).filter((k) => k <= monthKey(today)).map((k) => ({ k, p: position(state, { month: k, useSnapshotRates: true }) }));
  const cols = [
    ['ING', (p) => p.ing], ['OKO', (p) => p.oko], ['Oszczędności', (p) => p.savings], ['Konta wirt.', (p) => p.virtualTotal],
    ['ŻR', (p) => p.zr], ['$ w zł', (p) => p.usdPLN], ['€ w zł', (p) => p.eurPLN], ['Razem', (p) => p.total],
  ];
  if (!rows.length) return h('p', { class: 'muted' }, 'Ten rok jeszcze się nie zaczął.');
  return h('div', { class: 'table-wrap' }, h('table', { class: 'table table--compact', id: 'history-table' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Miesiąc'), cols.map(([c]) => h('th', { scope: 'col', class: 'num' }, c)))),
    h('tbody', {}, rows.map(({ k, p }) => h('tr', {}, h('th', { scope: 'row' }, MONTH_SHORT[Number(k.slice(5)) - 1]),
      cols.map(([, fn]) => h('td', { class: `num${fn(p) < 0 ? ' is-neg' : ''}` }, p.hasSnapshot || fn === cols[3][1] ? formatMoney(fn(p)) : '—')))))));
}

function renderBalances(ctx) {
  const { state, ui, rerender, today } = ctx;
  if (!ui.balances.month) ui.balances.month = monthKey(today);
  ui.balances.base = monthKey(today);
  const years = availableYears(state, Number(today.slice(0, 4)));
  if (!ui.balances.year) ui.balances.year = years[0];
  return h('div', { class: 'stack' },
    section('Salda kont i gotówki',
      h('p', { class: 'muted' }, 'Wpisz stan kont i gotówki na koniec miesiąca (albo na dziś). Pole pozostawione puste przyjmuje ostatnią wpisaną wartość.'),
      snapshotForm(state, ui, rerender)),
    section('Kursy walut',
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', id: 'fetch-rates', onclick: () => refreshRates() }, 'Pobierz kursy z NBP')),
      fxPanel(state)),
    section('Historia sald',
      h('div', { class: 'filters' }, h('label', { for: 'hist-year' }, 'Rok'),
        select(years.map((y) => [String(y), String(y)]), String(ui.balances.year), { id: 'hist-year', onchange: (e) => { ui.balances.year = Number(e.target.value); rerender(); } })),
      historyTable(state, ui.balances.year, today),
      h('p', { class: 'muted' }, 'Waluty w historii liczone po kursie zapisanym razem z saldem danego miesiąca.')));
}

return { renderBalances };
})();

// ---- views/cardStats.js ----
__modules['views/cardStats.js'] = (() => {
const { h, select, toast } = __modules['ui/dom.js'];
const { formatMoney } = __modules['core/money.js'];
const { formatDate } = __modules['core/dates.js'];
const { CARDS, CARD_NONE, CARD_NONE_LABEL } = __modules['core/model.js'];
const { periodKeys, periodKey, periodLabel, periodDays, reportDay, periodReport, assignCard } = __modules['core/report.js'];
const { update } = __modules['store.js'];
const { section } = __modules['views/common.js'];
// Report counted from the 10th to the 9th: what to transfer to each rotating card, and what is still unexplained.
// Only a memo: the money is already counted on the virtual accounts / in "Poza budżetem".

function cardStatsSection({ state, ui, rerender, today }) {
  const keys = periodKeys(state, today);
  const day = reportDay(state);
  const key = keys.includes(ui.stats.cardPeriod) ? ui.stats.cardPeriod : periodKey(today, day);
  const report = periodReport(state, key);
  const assign = (id, card, note = '') => {
    let ok = false;
    update((s) => { ok = assignCard(s, id, card, note); });
    toast(!ok ? 'Podaj opis wydatku poza budżetem.' : card === CARD_NONE ? `Oznaczono: ${CARD_NONE_LABEL.toLowerCase()}.` : `Przypisano do karty: ${card}.`, ok ? 'success' : 'error');
  };
  // "Poza budżetem" needs a description: ask for it right in the row when the entry has none.
  const askOutside = (row, tx) => {
    if (tx.note) { assign(tx.id, CARD_NONE); return; }
    const input = h('input', { type: 'text', class: 'unx__note', maxlength: 200, placeholder: 'Opis (obowiązkowy)', 'aria-label': 'Opis wydatku poza budżetem', required: true, 'aria-required': 'true' });
    const save = () => { if (!input.value.trim()) { input.focus(); toast('Podaj opis wydatku poza budżetem.', 'error'); return; } assign(tx.id, CARD_NONE, input.value); };
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); save(); } });
    row.querySelector('.unx__btns').replaceChildren(input, h('button', { type: 'button', class: 'btn btn--small btn--primary', 'data-assign-save': CARD_NONE, onclick: save }, 'Zapisz'));
    input.focus();
  };
  return section(`Raport rotacyjnych (${periodDays(day)})`,
    h('div', { class: 'filters' }, h('label', { for: 'cards-period' }, 'Okres'),
      select(keys.map((k) => [k, periodLabel(k, day)]), key, { id: 'cards-period', onchange: (e) => { ui.stats.cardPeriod = e.target.value; rerender(); } })),
    h('p', { class: 'muted' }, 'Tyle wydano kartą rotacyjną z kont wirtualnych i „Poza budżetem”. Przelej tę kwotę z kont wirtualnych na konto rotacyjne.'),
    h('div', { class: 'cardstats', id: 'card-stats' }, report.cards.map((d) => h('div', { class: 'cardstats__card', 'data-card': d.card },
      h('div', { class: 'cardstats__head' }, h('strong', {}, `Rotacyjne ${d.card}`), h('strong', { class: 'cardstats__total', 'data-cents': d.total }, formatMoney(d.total))),
      d.rows.length ? h('ul', { class: 'cardstats__list' }, d.rows.map((r) => h('li', {}, h('span', {}, r.label), h('span', {}, formatMoney(r.value))))) : h('p', { class: 'muted' }, 'Brak wydatków z tej karty.')))),
    h('div', { class: `cardstats__card cardstats__unexplained${report.unexplained.length ? ' is-open' : ''}`, id: 'unexplained' },
      h('div', { class: 'cardstats__head' }, h('strong', {}, 'Wydano, ale nie wiadomo skąd'), h('strong', { 'data-cents': report.unexplainedTotal }, formatMoney(report.unexplainedTotal))),
      report.unexplained.length
        ? h('div', {}, h('p', { class: 'muted' }, 'Wydatki bez oznaczenia, czy zapłacono kartą rotacyjną. Wybierz kartę albo „Poza budżetem” (wymaga opisu), a wpis zniknie z tej listy.'),
          h('ul', { class: 'unx' }, report.unexplained.map((r) => h('li', { class: 'unx__row', 'data-tx': r.tx.id },
            h('div', { class: 'unx__what' }, h('span', {}, `${formatDate(r.tx.date)} · ${r.label}${r.tx.note ? ` · ${r.tx.note}` : ''}`), h('strong', {}, formatMoney(r.tx.amount))),
            h('div', { class: 'unx__btns', role: 'group', 'aria-label': 'Czym zapłacono' },
              ...CARDS.map((c) => h('button', { type: 'button', class: 'btn btn--small', 'data-assign': c, onclick: () => assign(r.tx.id, c) }, `💳 ${c}`)),
              h('button', { type: 'button', class: 'btn btn--small', 'data-assign': CARD_NONE, onclick: (ev) => askOutside(ev.currentTarget.closest('.unx__row'), r.tx) }, CARD_NONE_LABEL))))))
        : h('p', { class: 'muted' }, 'Wszystko wyjaśnione.')));
}

return { cardStatsSection };
})();

// ---- views/periodSpend.js ----
__modules['views/periodSpend.js'] = (() => {
const { h, select } = __modules['ui/dom.js'];
const { formatMoney } = __modules['core/money.js'];
const { periodKeys, periodKey, periodLabel, periodDays, reportDay, virtualSpendReport } = __modules['core/report.js'];
const { section } = __modules['views/common.js'];
// How much was spent from each virtual account in a report period: the amount to move by hand from the savings
// (where the money physically lies) to the rotating account. Only a memo – the purchases are already in the statistics.

function periodSpendSection({ state, ui, rerender, today }) {
  const day = reportDay(state);
  const keys = periodKeys(state, today);
  const key = keys.includes(ui.stats.cardPeriod) ? ui.stats.cardPeriod : periodKey(today, day);
  const rep = virtualSpendReport(state, key);
  return section(`Wydane z kont wirtualnych w okresie (${periodDays(day)})`,
    h('div', { class: 'filters' }, h('label', { for: 'va-period' }, 'Okres'),
      select(keys.map((k) => [k, periodLabel(k, day)]), key, { id: 'va-period', onchange: (e) => { ui.stats.cardPeriod = e.target.value; rerender(); } })),
    h('p', { class: 'muted' }, 'Tyle wydano z każdego konta wirtualnego. To kwota do przeniesienia na konto rotacyjne przy rozliczeniu: z oszczędności (konta na OKO) albo z konta Adam ING (konta na ING). Dzień początku okresu zmienisz w Ustawieniach.'),
    rep.accounts.length ? h('div', { class: 'cardstats', id: 'virtual-spend' },
      rep.accounts.map((a) => h('div', { class: 'cardstats__card', 'data-va': a.id },
        h('div', { class: 'cardstats__head' },
          h('span', { class: 'va__name' }, h('span', { class: 'acc-card__dot', style: `background:${a.color};color:${a.color}`, 'aria-hidden': 'true' }), h('strong', {}, a.name), h('small', { class: 'muted' }, a.location === 'ing' ? ' na ING' : ' na OKO')),
          h('strong', { class: 'cardstats__total', 'data-cents': a.total }, formatMoney(a.total))),
        a.rows.length > 1 || a.rows[0]?.label ? h('ul', { class: 'cardstats__list' }, a.rows.map((r) => h('li', {}, h('span', {}, r.label || 'bez podkategorii'), h('span', {}, formatMoney(r.value))))) : null)),
      h('div', { class: 'cardstats__card va__sum' },
        h('div', { class: 'cardstats__head' }, h('strong', {}, 'Razem z kont na OKO (z oszczędności)'), h('strong', { id: 'va-total-oko', 'data-cents': rep.totalOko }, formatMoney(rep.totalOko))),
        rep.totalIng ? h('div', { class: 'cardstats__head' }, h('strong', {}, 'Razem z kont na ING (z konta Adam ING)'), h('strong', { id: 'va-total-ing', 'data-cents': rep.totalIng }, formatMoney(rep.totalIng))) : null))
      : h('p', { class: 'muted', id: 'virtual-spend-empty' }, 'W tym okresie nie wydano nic z kont wirtualnych.'));
}

return { periodSpendSection };
})();

// ---- views/stats.js ----
__modules['views/stats.js'] = (() => {
const { targetInfo, SPECIAL_TARGETS, SAVINGS_TARGETS } = __modules['core/model.js'];
const { h, select } = __modules['ui/dom.js'];
const { formatMoney } = __modules['core/money.js'];
const { monthKey, monthsOfYear, lastDayOfMonth, MONTH_SHORT } = __modules['core/dates.js'];
const { yearStats, accountBalances, position, availableYears } = __modules['core/calc.js'];
const { barChart, lineChart, hBarChart } = __modules['ui/charts.js'];
const { section, kpi } = __modules['views/common.js'];
const { cardStatsSection } = __modules['views/cardStats.js'];
const { periodSpendSection } = __modules['views/periodSpend.js'];
// Same meaning colors as the --k-* tokens in tokens.css.
const C = { income: '#38bdf8', outflow: '#f472b6', left: '#22d3ee', savings: '#a78bfa', total: '#e2e8f0', category: '#f472b6', spend: '#fb923c' };

function renderStats(ctx) {
  const { state, ui, rerender, today } = ctx;
  const years = availableYears(state, Number(today.slice(0, 4)));
  if (!ui.stats.year) ui.stats.year = years[0];
  const year = ui.stats.year;
  const { months, totals } = yearStats(state, year);
  const labels = MONTH_SHORT;
  const nowKey = monthKey(today);
  const keys = monthsOfYear(year);
  const pastOrNow = (k) => k <= nowKey;
  const activeMonths = months.filter((m) => m.income > 0 || m.outflow > 0).length || 1;

  const accountSeries = state.accounts
    .filter((a) => (!a.archived && !a.deleted) || state.transactions.some((t) => t.accountId === a.id || t.toAccountId === a.id))
    .map((a) => ({ name: targetInfo(state, a.id).name, color: a.color, values: keys.map((k) => (pastOrNow(k) ? accountBalances(state, lastDayOfMonth(k)).get(a.id) : null)) }));

  const positions = keys.map((k) => (pastOrNow(k) ? position(state, { month: k, useSnapshotRates: true }) : null));
  const posSeries = [
    { name: 'Razem do dyspozycji', color: C.total, values: positions.map((p) => (p && p.hasSnapshot ? p.total : null)) },
    { name: 'Oszczędności', color: C.savings, values: positions.map((p) => (p && p.hasSnapshot ? p.savings : null)) },
  ];

  const detail = ui.stats.detail === true; // "Szczegółowo" = by sub-category, "Ogólnie" = by account / category
  const expenseItems = detail
    ? [...totals.bySub].map(([key, v]) => { const d = describeKey(state, key); return { label: d.label, value: v, color: d.color }; })
    : [
      ...[...totals.byCategory].map(([id, v]) => { const c = state.categories.find((x) => x.id === id); return { label: c?.name ?? '?', value: v, color: c?.color ?? C.category }; }),
      ...[...totals.spendByAccount].map(([id, v]) => { const a = targetInfo(state, id); return { label: a.name, value: v, color: a.color ?? C.category }; }),
    ];
  // Savings: money put aside from the shared income (already part of "wpłaty na konta", never of "faktycznie wydane").
  const savingsKeys = SAVINGS_TARGETS;
  const ingKeys = Object.keys(SPECIAL_TARGETS).filter((id) => !savingsKeys.includes(id)); // everyday accounts in other banks
  const savedBy = (id) => totals.depositsByAccount.get(id) || 0;
  const savedTotal = savingsKeys.reduce((sum, id) => sum + savedBy(id), 0);
  const savingsKnown = positions.map((p) => (p && p.hasSnapshot ? p.savings : null)).filter((v) => v !== null);
  const savingsEnd = savingsKnown.length ? savingsKnown.at(-1) : null;
  const savingsGrowth = savingsKnown.length > 1 ? savingsKnown.at(-1) - savingsKnown[0] : null;
  const depositItems = [...totals.depositsByAccount].map(([id, v]) => { const a = targetInfo(state, id); return { label: a.name, value: v, color: a.color ?? C.category }; });

  return h('div', { class: 'stack' },
    h('div', { class: 'filters' }, h('label', { for: 'stats-year' }, 'Rok'),
      select(years.map((y) => [String(y), String(y)]), String(year), { id: 'stats-year', onchange: (e) => { ui.stats.year = Number(e.target.value); rerender(); } })),
    h('div', { class: 'stats-toggle', role: 'group', 'aria-label': 'Podział wydatków' },
      [[false, 'Ogólnie'], [true, 'Szczegółowo']].map(([val, label]) => h('button', { type: 'button', class: `chipbtn${detail === val ? ' is-active' : ''}`, id: `stats-${val ? 'detail' : 'general'}`, 'aria-pressed': detail === val ? 'true' : 'false', onclick: () => { ui.stats.detail = val; rerender(); } }, label))),
    section(`Rok ${year} w liczbach`,
      h('div', { class: 'kpi-grid' },
        kpi('Przychody', totals.income, { hint: `Adam ${formatMoney(totals.incomeAdam)} · Ada ${formatMoney(totals.incomeAda)}` }),
        kpi('Wydatki z budżetu', totals.outflow, { id: 'stats-outflow', hint: `wpłaty na konta + stałe · śr. ${formatMoney(Math.round(totals.outflow / activeMonths))} / mies.` }),
        kpi('Faktycznie wydane', totals.spending, { id: 'stats-spending', hint: 'stałe + zakupy z kont wirtualnych' }),
        kpi('Zostało', totals.left),
        kpi('Kredyty ogółem', totals.loans, { hint: 'suma rat z kategorii oznaczonych jako kredyt' }),
        kpi('Wpłaty na konta wirtualne', totals.deposits),
        kpi('Wydane z kont wirtualnych', totals.accountSpend))),
    periodSpendSection({ state, ui, rerender, today }),
    cardStatsSection({ state, ui, rerender, today }),
    section('Oszczędności',
      h('div', { class: 'kpi-grid', id: 'stats-savings' },
        kpi('Odłożone z przychodów', savedTotal, { id: 'stats-saved', kind: 'deposit', hint: 'wpłaty na oszczędności i ŻR – wliczone w „wpłaty na konta”, nie w „faktycznie wydane”' }),
        ...savingsKeys.map((id) => kpi(SPECIAL_TARGETS[id].name, savedBy(id), { id: `stats-saved-${id.slice(1)}`, kind: 'deposit' })),
        ...ingKeys.map((id) => kpi(`Wpłaty na ${SPECIAL_TARGETS[id].name}`, savedBy(id), { id: `stats-saved-${id.slice(1)}`, kind: 'deposit', hint: 'zwykłe konto w innym banku – to nie oszczędności' })),
        savingsEnd === null ? null : kpi('Stan oszczędności (OKO)', savingsEnd, { id: 'stats-savings-now', hint: 'z ostatnich wpisanych sald w tym roku' }),
        savingsGrowth === null ? null : kpi('Przyrost oszczędności w roku', savingsGrowth, { id: 'stats-savings-growth', hint: 'różnica stanu między pierwszym a ostatnim wpisanym saldem' })),
      savedTotal || savingsEnd !== null ? null : h('p', { class: 'muted' }, 'Brak odłożonych kwot i sald w tym roku.'),
      savedTotal ? barChart({ title: 'Odłożone z przychodów w miesiącach', labels, series: savingsKeys.map((id) => ({ name: SPECIAL_TARGETS[id].name, color: SPECIAL_TARGETS[id].color, values: months.map((m) => m.depositsByAccount.get(id) || 0) })), fmt: formatMoney }) : null),
    h('div', { class: 'chart-grid' },
      section(null, barChart({ title: 'Przychody i wydatki w miesiącach', labels, series: [
        { name: 'Przychody', color: C.income, values: months.map((m) => m.income) },
        { name: 'Wydatki', color: C.outflow, values: months.map((m) => m.outflow) }], fmt: formatMoney })),
      section(null, barChart({ title: 'Zostało do rozdysponowania w miesiącu', labels, series: [{ name: 'Zostało', color: C.left, values: months.map((m) => m.left) }], fmt: formatMoney })),
      section(null, barChart({ title: 'Faktycznie wydane w miesiącach', labels, series: [
        { name: 'Wydatki stałe', color: C.category, values: months.map((m) => m.fixed) },
        { name: 'Z kont wirtualnych', color: C.spend, values: months.map((m) => m.accountSpend) }], fmt: formatMoney })),
      section(null, hBarChart({ title: 'Na co faktycznie idą pieniądze (stałe + zakupy z kont)', items: expenseItems, fmt: formatMoney })),
      section(null, hBarChart({ title: 'Wpłaty na konta wirtualne', items: depositItems, fmt: formatMoney })),
      section(null, lineChart({ title: 'Salda kont wirtualnych na koniec miesiąca', labels, series: accountSeries, fmt: formatMoney })),
      section(null, lineChart({ title: 'Oszczędności i wszystkie pieniądze (miesiące z wpisanymi saldami)', labels, series: posSeries, fmt: formatMoney }))),
    section(`Ile wydajemy na poszczególne rzeczy – miesiąc po miesiącu (${detail ? 'szczegółowo' : 'ogólnie'})`, spendingTable(state, months, totals, detail)));
}

/** Rows: each fixed category and each virtual account (purchases paid from it); columns: months. */
/** 'parentId/subId' → readable label ("Auto › Paliwo") and the parent's color. */
function describeKey(state, key) {
  const [parentId, subId] = key.split('/');
  const account = state.accounts.find((a) => a.id === parentId);
  const parent = account || state.categories.find((c) => c.id === parentId);
  const name = account ? targetInfo(state, parentId).name : parent?.name ?? '?';
  const subName = subId ? parent?.subs?.find((x) => x.id === subId)?.name : null;
  const label = subName ? `${name} › ${subName}` : parent?.subs?.length ? `${name} › bez podkategorii` : name;
  return { label, color: parent?.color ?? C.category };
}

function spendingTable(state, months, totals, detail = false) {
  const rows = detail ? [...totals.bySub].map(([key, total]) => ({ ...describeKey(state, key), values: months.map((m) => m.bySub.get(key) || 0), total })).sort((a, b) => b.total - a.total) : [
    ...[...totals.spendByAccount.keys()].filter((id) => totals.spendByAccount.get(id)).map((id) => ({ label: targetInfo(state, id).name, color: targetInfo(state, id).color, values: months.map((m) => m.spendByAccount.get(id) || 0), total: totals.spendByAccount.get(id) })),
    ...state.categories.filter((c) => totals.byCategory.get(c.id)).map((c) => ({ label: c.name, values: months.map((m) => m.byCategory.get(c.id) || 0), total: totals.byCategory.get(c.id) })),
  ].sort((a, b) => b.total - a.total);
  if (!rows.length) return h('p', { class: 'muted' }, 'Brak wydatków w tym roku.');
  const active = months.filter((m) => m.income > 0 || m.outflow > 0 || m.spending > 0).length || 1;
  return h('div', { class: 'table-wrap' }, h('table', { class: 'table table--compact', id: 'spending-table' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Na co'), MONTH_SHORT.map((m) => h('th', { scope: 'col', class: 'num' }, m)), h('th', { scope: 'col', class: 'num' }, 'Razem'), h('th', { scope: 'col', class: 'num' }, 'Śr./mies.'))),
    h('tbody', {}, rows.map((r) => h('tr', {},
      h('th', { scope: 'row' }, r.color ? h('span', { class: 'acc-card__dot', style: `background:${r.color};color:${r.color};width:8px;height:8px;margin-right:6px`, 'aria-hidden': 'true' }) : null, r.label),
      r.values.map((v) => h('td', { class: 'num' }, v ? formatMoney(v) : '—')),
      h('td', { class: 'num', 'data-thing': r.label, 'data-cents': r.total }, h('strong', {}, formatMoney(r.total))),
      h('td', { class: 'num' }, formatMoney(Math.round(r.total / active))))))));
}

return { renderStats };
})();

// ---- core/summary.js ----
__modules['core/summary.js'] = (() => {
const { formatMoney, formatPercent } = __modules['core/money.js'];
const { MONTH_NAMES, monthIndex, todayISO } = __modules['core/dates.js'];
const { yearStats, position, accountBalances, accountStatus } = __modules['core/calc.js'];
const { SPECIAL_TARGETS, SAVINGS_TARGETS, targetInfo } = __modules['core/model.js'];
const nameOf = (list, id) => { const x = list.find((y) => y.id === id); return x ? `${x.name}${x.deleted ? ' (usunięte)' : ''}` : 'Nieznane'; };
const monthName = (key) => MONTH_NAMES[monthIndex(key)];

/**
 * Rule-based year summary (no AI). Every conclusion is derived from simple, explainable comparisons.
 * Returns { year, isComplete, lastMonth, months, totals, kpis, topExpenses, insights: [{ level, text }] }.
 */
function yearSummary(state, year, today = todayISO()) {
  const { months, totals } = yearStats(state, year);
  // A month counts when money came in or went out; a lone correction entry does not make it a budget month.
  const active = months.filter((m) => m.income > 0 || m.outflow > 0);
  const currentYear = Number(today.slice(0, 4));
  const isComplete = year < currentYear;
  const lastMonth = active.length ? active[active.length - 1].month : null;
  const insights = [];
  const add = (level, text) => insights.push({ level, text });

  if (!active.length) {
    return { year, isComplete, lastMonth, months, totals, kpis: null, topExpenses: [], insights: [{ level: 'info', text: `Brak wpisów w roku ${year}. Dodaj przychody i wydatki, a podsumowanie pojawi się automatycznie.` }] };
  }

  const n = active.length;
  const savingsRate = totals.income > 0 ? totals.left / totals.income : null;
  const kpis = {
    months: n,
    avgIncome: Math.round(totals.income / n),
    avgOutflow: Math.round(totals.outflow / n),
    avgSpending: Math.round(totals.spending / n),
    savingsRate,
  };

  // 1. Overall balance of the year
  if (totals.income === 0) {
    add('warn', 'W tym roku nie wpisano żadnych przychodów, więc nie da się policzyć stopy oszczędności.');
  } else if (totals.left >= 0) {
    add('good', `Po opłaceniu wydatków i wpłatach na konta wirtualne zostało ${formatMoney(totals.left)}, czyli ${formatPercent(savingsRate)} przychodów.`);
  } else {
    add('bad', `Wydatki i wpłaty na konta przekroczyły przychody o ${formatMoney(-totals.left)}. Różnica musiała zostać pokryta z oszczędności.`);
  }

  // 2. Biggest expenses (fixed categories + spending from virtual accounts)
  const expenseItems = [
    ...[...totals.byCategory].map(([id, v]) => ({ name: nameOf(state.categories, id), value: v, kind: 'Wydatek stały' })),
    ...[...totals.spendByAccount].map(([id, v]) => ({ name: targetInfo(state, id).name, value: v, kind: state.accounts.some((a) => a.id === id) ? 'Z konta wirtualnego' : 'Z oszczędności / konta rotacyjnego' })),
  ].sort((a, b) => b.value - a.value);
  const expenseTotal = expenseItems.reduce((s, x) => s + x.value, 0);
  const topExpenses = expenseItems.slice(0, 5).map((x) => ({ ...x, share: expenseTotal ? x.value / expenseTotal : 0 }));
  if (topExpenses.length) {
    const top3 = topExpenses.slice(0, 3).map((x) => `${x.name} (${formatMoney(x.value)}, ${formatPercent(x.share)})`).join(', ');
    add('info', `Najwięcej pieniędzy poszło na: ${top3}.`);
  }

  // 2b. Spending per virtual account (what we really spend on the car, health, dates…)
  const perAccount = [...totals.spendByAccount.keys()]
    .map((id) => ({ name: targetInfo(state, id).name, value: totals.spendByAccount.get(id) || 0 }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);
  if (perAccount.length) {
    add('info', `Zakupy z kont wirtualnych: ${perAccount.map((x) => `${x.name} ${formatMoney(x.value)} (śr. ${formatMoney(Math.round(x.value / n))}/mies.)`).join(', ')}.`);
  }

  // 3. Loans
  if (totals.loans > 0) {
    const share = totals.income > 0 ? ` – to ${formatPercent(totals.loans / totals.income)} przychodów` : '';
    add(totals.income > 0 && totals.loans / totals.income > 0.35 ? 'warn' : 'info',
      `Raty kredytów kosztowały łącznie ${formatMoney(totals.loans)}${share}.`);
  }

  // 4. Record months
  if (n >= 2) {
    const byOutflow = [...active].sort((a, b) => b.outflow - a.outflow);
    const top = byOutflow[0];
    const low = byOutflow[byOutflow.length - 1];
    if (top.outflow !== low.outflow) {
      add('info', `Najdroższy miesiąc: ${monthName(top.month)} (${formatMoney(top.outflow)}), najtańszy: ${monthName(low.month)} (${formatMoney(low.outflow)}).`);
    }
    const avg = totals.outflow / n;
    const spikes = active.filter((m) => avg > 0 && m.outflow > avg * 1.3);
    if (spikes.length) {
      add('warn', `Wydatki wyraźnie powyżej średniej (o ponad 30%) w: ${spikes.map((m) => monthName(m.month)).join(', ')}.`);
    }
    const best = [...active].sort((a, b) => b.left - a.left)[0];
    if (best.left > 0) add('good', `Najlepszy miesiąc pod względem oszczędzania: ${monthName(best.month)} (zostało ${formatMoney(best.left)}).`);
  }
  const negative = active.filter((m) => m.left < 0);
  if (negative.length) {
    add('bad', `Miesiące na minusie (${negative.length}): ${negative.map((m) => `${monthName(m.month)} ${formatMoney(m.left)}`).join(', ')}.`);
  } else if (totals.income > 0) {
    add('good', 'Żaden miesiąc nie zamknął się na minusie.');
  }

  // 5. Income split
  if (totals.incomeAdam > 0 && totals.incomeAda > 0) {
    add('info', `Przychody: Adam ${formatMoney(totals.incomeAdam)} (${formatPercent(totals.incomeAdam / totals.income)}), Ada ${formatMoney(totals.incomeAda)} (${formatPercent(totals.incomeAda / totals.income)}).`);
  }
  const half1 = active.filter((m) => monthIndex(m.month) < 6);
  const half2 = active.filter((m) => monthIndex(m.month) >= 6);
  if (half1.length && half2.length) {
    const a1 = half1.reduce((s, m) => s + m.outflow, 0) / half1.length;
    const a2 = half2.reduce((s, m) => s + m.outflow, 0) / half2.length;
    if (a1 > 0) {
      const change = (a2 - a1) / a1;
      if (Math.abs(change) >= 0.1) {
        add(change > 0 ? 'warn' : 'good', `Średnie miesięczne wydatki w drugim półroczu ${change > 0 ? 'wzrosły' : 'spadły'} o ${formatPercent(Math.abs(change))} względem pierwszego.`);
      }
    }
  }

  // 6. Virtual accounts: drained or growing
  const endDate = isComplete ? `${year}-12-31` : today;
  const balances = accountBalances(state, endDate);
  for (const acc of state.accounts) {
    if (acc.deleted) continue;
    const dep = totals.depositsByAccount.get(acc.id) || 0;
    const sp = totals.spendByAccount.get(acc.id) || 0;
    const bal = balances.get(acc.id);
    const status = accountStatus(bal, acc.threshold);
    if (status === 'negative') add('bad', `Konto „${acc.name}” jest na minusie (${formatMoney(bal)}). Warto zwiększyć wpłaty.`);
    else if (sp > dep && dep + sp > 0) add('warn', `Z konta „${acc.name}” wydano ${formatMoney(sp)}, a wpłacono ${formatMoney(dep)} – saldo malało.`);
    else if (status === 'low' && bal !== 0 && dep + sp > 0) add('warn', `Konto „${acc.name}” kończy rok blisko zera (${formatMoney(bal)}).`);
  }

  // 6b. Income set aside on savings and the iron reserve; Adam ING is an everyday account in another bank, so it is reported separately
  const depositsTo = (ids) => ids.map((id) => ({ name: SPECIAL_TARGETS[id].name, value: totals.depositsByAccount.get(id) || 0 })).filter((x) => x.value > 0);
  const aside = depositsTo(SAVINGS_TARGETS);
  if (aside.length) add('good', `Odłożone z przychodów: ${aside.map((x) => `${x.name} ${formatMoney(x.value)}`).join(', ')}.`);
  const other = depositsTo(Object.keys(SPECIAL_TARGETS).filter((id) => !SAVINGS_TARGETS.includes(id)));
  if (other.length) add('info', `Wpłacone na konta w innych bankach (to nie oszczędności): ${other.map((x) => `${x.name} ${formatMoney(x.value)}`).join(', ')}.`);

  // 7. Year-over-year comparison
  const prev = yearStats(state, year - 1).totals;
  if (prev.outflow > 0 && totals.outflow > 0 && isComplete) {
    const ch = (totals.outflow - prev.outflow) / prev.outflow;
    add(ch > 0 ? 'warn' : 'good', `W porównaniu z ${year - 1} rokiem wydatki ${ch > 0 ? 'wzrosły' : 'spadły'} o ${formatPercent(Math.abs(ch))}.`);
  }
  for (const [id, v] of totals.byCategory) {
    const pv = prev.byCategory.get(id) || 0;
    if (pv > 0 && isComplete && v > pv * 1.25 && v - pv >= 50000) {
      add('warn', `Kategoria „${nameOf(state.categories, id)}” podrożała o ${formatPercent((v - pv) / pv)} r/r (${formatMoney(pv)} → ${formatMoney(v)}).`);
    }
  }

  // 8. Savings and total money trend from entered balances
  const snaps = state.snapshots.filter((s) => s.month.startsWith(`${year}-`));
  if (snaps.length >= 2) {
    const first = position(state, { month: snaps[0].month, useSnapshotRates: true });
    const last = position(state, { month: snaps[snaps.length - 1].month, useSnapshotRates: true });
    const dTotal = last.total - first.total;
    add(dTotal >= 0 ? 'good' : 'bad', `Wszystkie pieniądze do dyspozycji ${dTotal >= 0 ? 'wzrosły' : 'spadły'} o ${formatMoney(Math.abs(dTotal))} (${monthName(snaps[0].month)} → ${monthName(snaps[snaps.length - 1].month)}).`);
    const dSav = last.savings - first.savings;
    add(dSav >= 0 ? 'good' : 'warn', `Wolne oszczędności (OKO bez kont wirtualnych) ${dSav >= 0 ? 'wzrosły' : 'spadły'} o ${formatMoney(Math.abs(dSav))}.`);
  } else {
    add('info', 'Wpisz salda kont (OKO, ING, ŻR, waluty) w co najmniej dwóch miesiącach, aby zobaczyć trend oszczędności.');
  }

  if (!isComplete) {
    add('info', `To podsumowanie wstępne – rok ${year} jeszcze trwa (dane do: ${lastMonth ? monthName(lastMonth) : '—'}).`);
  }
  return { year, isComplete, lastMonth, months, totals, kpis, topExpenses, insights };
}

return { yearSummary };
})();

// ---- views/summary.js ----
__modules['views/summary.js'] = (() => {
const { h, select } = __modules['ui/dom.js'];
const { formatMoney, formatPercent } = __modules['core/money.js'];
const { MONTH_NAMES, monthIndex } = __modules['core/dates.js'];
const { availableYears } = __modules['core/calc.js'];
const { yearSummary } = __modules['core/summary.js'];
const { section, kpi } = __modules['views/common.js'];
const LEVEL = { good: ['✓', 'Dobrze'], warn: ['⚠', 'Uwaga'], bad: ['⛔', 'Problem'], info: ['ℹ', 'Informacja'] };

function renderSummary(ctx) {
  const { state, ui, rerender, today } = ctx;
  const years = availableYears(state, Number(today.slice(0, 4)));
  if (!ui.summary.year) {
    // In January the previous year is the interesting one.
    const prev = Number(today.slice(0, 4)) - 1;
    ui.summary.year = today.slice(5, 7) === '01' && years.includes(prev) ? prev : years[0];
  }
  const r = yearSummary(state, ui.summary.year, today);

  return h('div', { class: 'stack' },
    h('div', { class: 'filters no-print' }, h('label', { for: 'summary-year' }, 'Rok'),
      select(years.map((y) => [String(y), String(y)]), String(ui.summary.year), { id: 'summary-year', onchange: (e) => { ui.summary.year = Number(e.target.value); rerender(); } }),
      h('button', { type: 'button', class: 'btn', onclick: () => window.print() }, 'Drukuj / zapisz PDF')),
    section(`Podsumowanie roku ${r.year}${r.isComplete ? '' : ' (wstępne)'}`,
      r.kpis ? h('div', { class: 'kpi-grid' },
        kpi('Przychody', r.totals.income),
        kpi('Wydatki z budżetu', r.totals.outflow, { hint: 'wpłaty na konta + stałe' }),
        kpi('Faktycznie wydane', r.totals.spending, { hint: 'stałe + zakupy z kont wirtualnych' }),
        kpi('Zostało', r.totals.left, { hint: r.kpis.savingsRate !== null ? `${formatPercent(r.kpis.savingsRate)} przychodów` : null }),
        kpi('Średni przychód / mies.', r.kpis.avgIncome, { hint: `z ${r.kpis.months} mies. z wpisami` }),
        kpi('Średnie wydatki / mies.', r.kpis.avgOutflow),
        kpi('Kredyty ogółem', r.totals.loans)) : null,
      h('h3', { class: 'subhead' }, 'Wnioski'),
      h('ul', { class: 'insights', id: 'insights' }, r.insights.map((i) => h('li', { class: `insight insight--${i.level}` },
        h('span', { class: 'insight__icon', 'aria-hidden': 'true' }, LEVEL[i.level][0]),
        h('span', { class: 'sr-only' }, `${LEVEL[i.level][1]}: `),
        h('span', {}, i.text)))),
      r.topExpenses.length ? [h('h3', { class: 'subhead' }, 'Największe wydatki'),
        h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Pozycja'), h('th', { scope: 'col' }, 'Rodzaj'), h('th', { scope: 'col', class: 'num' }, 'Kwota'), h('th', { scope: 'col', class: 'num' }, 'Udział'))),
          h('tbody', {}, r.topExpenses.map((x) => h('tr', {}, h('td', {}, x.name), h('td', {}, x.kind), h('td', { class: 'num' }, formatMoney(x.value)), h('td', { class: 'num' }, formatPercent(x.share)))))))] : null,
      r.kpis ? [h('h3', { class: 'subhead' }, 'Miesiąc po miesiącu'), monthTable(r)] : null),
    h('p', { class: 'muted' }, 'Wnioski są wyliczane według stałych reguł (porównania, średnie, progi) – bez sztucznej inteligencji.'));
}

function monthTable(r) {
  const rows = r.months.filter((m) => m.income > 0 || m.outflow > 0);
  return h('div', { class: 'table-wrap' }, h('table', { class: 'table table--compact', id: 'summary-months' },
    h('thead', {}, h('tr', {}, ['Miesiąc', 'Przychody', 'Wydatki', 'Zostało', 'Raty'].map((c, i) => h('th', { scope: 'col', class: i ? 'num' : '' }, c)))),
    h('tbody', {}, rows.map((m) => h('tr', {},
      h('th', { scope: 'row' }, MONTH_NAMES[monthIndex(m.month)]),
      h('td', { class: 'num' }, formatMoney(m.income)),
      h('td', { class: 'num' }, formatMoney(m.outflow)),
      h('td', { class: `num${m.left < 0 ? ' is-neg' : ''}` }, formatMoney(m.left)),
      h('td', { class: 'num' }, formatMoney(m.loans)))))));
}

return { renderSummary };
})();

// ---- views/fixed.js ----
__modules['views/fixed.js'] = (() => {
const { h } = __modules['ui/dom.js'];
const { formatMoney } = __modules['core/money.js'];
const { monthKey, monthLabel, addMonths } = __modules['core/dates.js'];
const { monthStats } = __modules['core/calc.js'];
const { update } = __modules['store.js'];
const { paidItems, isPaid, setPaid, unpaidCount, obligations } = __modules['core/subs.js'];
const { paidDot } = __modules['views/common.js'];
// "Stałe wydatki": for every fixed expense (a sub-category, or a category without any) one tap marks it as paid this month.

function renderFixed(ctx) {
  const { state, ui, today, rerender } = ctx;
  if (!ui.fixed) ui.fixed = { month: monthKey(today) };
  const month = ui.fixed.month;
  const stats = monthStats(state, month);
  const items = paidItems(state);
  const unpaid = unpaidCount(state, month);
  const owed = obligations(state, month).length;
  const go = (delta) => { ui.fixed.month = addMonths(month, delta); rerender(); };

  const byCategory = new Map();
  for (const it of items) byCategory.set(it.categoryId, [...(byCategory.get(it.categoryId) || []), it]);

  return h('div', { class: 'stack' },
    h('section', { class: 'card' },
      h('div', { class: 'month-nav' },
        h('button', { type: 'button', class: 'btn btn--icon', 'aria-label': 'Poprzedni miesiąc', onclick: () => go(-1) }, '‹'),
        h('strong', { id: 'fixed-month' }, monthLabel(month)),
        h('button', { type: 'button', class: 'btn btn--icon', 'aria-label': 'Następny miesiąc', onclick: () => go(1) }, '›')),
      h('p', { class: `fixed-summary ${unpaid ? 'is-unpaid' : 'is-paid'}`, id: 'fixed-summary', role: 'status' },
        paidDot(unpaid === 0), unpaid ? `Niezapłacone: ${unpaid} z ${owed}` : owed ? 'Wszystko zapłacone' : items.length ? 'Brak wpisów do zapłaty w tym miesiącu' : 'Brak stałych wydatków do śledzenia')),
    [...byCategory.values()].map((list) => {
      const cat = list[0].category;
      return h('section', { class: 'card', style: `--tc:${cat.color}` },
        h('h2', { class: 'card__title' }, cat.name),
        h('ul', { class: 'paid-list' }, list.map((it) => {
          const paid = isPaid(state, month, it.categoryId, it.subId);
          const spent = stats.bySub.get(`${it.categoryId}/${it.subId}`) || 0;
          const idle = !paid && !spent; // no entry this month: nothing is owed, so it is neither red nor counted
          return h('li', {}, h('button', {
            type: 'button', class: `paid-row ${paid ? 'is-paid' : idle ? 'is-idle' : 'is-unpaid'}`, 'data-item': `${it.categoryId}/${it.subId}`, 'aria-pressed': paid ? 'true' : 'false',
            onclick: () => update((x) => setPaid(x, month, it.categoryId, it.subId, !paid)),
          },
          paidDot(paid, idle),
          h('span', { class: 'paid-row__name' }, it.subId ? cat.subs.find((x) => x.id === it.subId).name : cat.name),
          h('span', { class: 'paid-row__amount' }, spent ? formatMoney(spent) : '–'),
          h('span', { class: 'paid-row__state' }, paid ? 'Zapłacone' : idle ? 'Brak wpisu' : 'Niezapłacone')));
        })));
    }),
    h('p', { class: 'muted' }, 'Stuknij wiersz, żeby zmienić. Status zmieniasz tylko sam, jednym stuknięciem – dodanie lub powtórzenie wpisu go nie rusza (nowy wpis jest niezapłacony, chyba że przy dodawaniu wybierzesz „Tak”). Które kategorie są śledzone, ustawisz w „Konta i kategorie”.'));
}

return { renderFixed };
})();

// ---- views/cloud.js ----
__modules['views/cloud.js'] = (() => {
const { h, toast } = __modules['ui/dom.js'];
const { cloud, cloudActions, cloudStatusText } = __modules['cloud/cloud.js'];
const { buildRules, isValidEmail } = __modules['cloud/config.js'];
const { section } = __modules['views/common.js'];
// "Chmura" section of the "Chmura i kopie zapasowe" page (online version only).

const TIME = new Intl.DateTimeFormat('pl-PL', { hour: '2-digit', minute: '2-digit' });

function rulesGenerator(ui) {
  const out = h('textarea', { class: 'rules-output', id: 'rules-output', readonly: true, rows: 10, hidden: true, 'aria-label': 'Gotowe reguły Firestore' });
  const inputs = [0, 1].map((i) => h('input', { type: 'email', id: `rules-email-${i}`, autocomplete: 'off', inputmode: 'email', value: ui.cloudEmails?.[i] || '', oninput: (e) => { ui.cloudEmails = [...(ui.cloudEmails || ['', ''])]; ui.cloudEmails[i] = e.target.value; } }));
  const generate = () => {
    const emails = inputs.map((el) => el.value.trim()).filter(Boolean);
    const bad = emails.filter((e) => !isValidEmail(e));
    if (emails.length === 0 || bad.length) { toast('Wpisz prawidłowe adresy Gmail.', 'error'); return; }
    out.value = buildRules(emails);
    out.hidden = false;
  };
  return h('details', { class: 'details' },
    h('summary', {}, 'Generator reguł bezpieczeństwa Firestore'),
    h('p', { class: 'muted' }, 'Wpisz adresy Gmail osób, które mają mieć dostęp, kliknij „Utwórz reguły”, skopiuj wynik i wklej w konsoli Firebase (Firestore → Reguły). Adresy nie są nigdzie zapisywane.'),
    h('div', { class: 'form-grid' }, inputs.map((input, i) => h('div', { class: 'field' }, h('label', { for: input.id }, `E-mail osoby ${i + 1}`), input))),
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn btn--primary', id: 'rules-generate', onclick: generate }, 'Utwórz reguły'),
      h('button', { type: 'button', class: 'btn', onclick: async () => {
        if (!out.value) generate();
        if (!out.value) return;
        try { await navigator.clipboard.writeText(out.value); toast('Skopiowano reguły.', 'success'); } catch { out.select(); toast('Zaznaczono – skopiuj ręcznie (Ctrl+C).'); }
      } }, 'Kopiuj')),
    out);
}

function cloudSection(ui) {
  const { info } = cloud;
  if (!info.ok) {
    return section('Chmura (synchronizacja)',
      h('div', { class: 'banner banner--warn', id: 'cloud-setup' },
        h('span', {}, 'Synchronizacja jest wyłączona, bo plik config.js nie jest jeszcze uzupełniony. Aplikacja działa normalnie, tylko na tym urządzeniu.')),
      h('ul', { class: 'muted' }, info.problems.map((p) => h('li', {}, p))),
      rulesGenerator(ui));
  }
  const signedIn = cloud.user && !['signed-out', 'forbidden'].includes(cloud.kind);
  const tone = { synced: 'ok', denied: 'bad', forbidden: 'bad', error: 'bad', unavailable: 'warn', offline: 'warn', pending: 'warn' }[cloud.kind] || 'info';
  return section('Chmura (synchronizacja)',
    h('p', { class: `cloud-status cloud-status--${tone}`, id: 'cloud-status', role: 'status' },
      cloudStatusText(), cloud.lastSync && cloud.kind === 'synced' ? ` o ${TIME.format(cloud.lastSync)}` : ''),
    cloud.detail ? h('p', { class: 'muted', id: 'cloud-detail' }, cloud.detail) : null,
    cloud.user ? h('p', {}, 'Zalogowano jako ', h('strong', {}, cloud.user.email), '.') : h('p', { class: 'muted' }, 'Zaloguj się kontem Google, żeby dane były wspólne na telefonach i komputerze. Bez logowania wszystko działa, ale tylko na tym urządzeniu.'),
    h('div', { class: 'form-actions' },
      signedIn
        ? [
          h('button', { type: 'button', class: 'btn btn--primary', id: 'cloud-sync', onclick: () => cloudActions.syncNow() }, 'Synchronizuj teraz'),
          h('button', { type: 'button', class: 'btn btn--danger-ghost', id: 'cloud-signout', onclick: () => cloudActions.signOut() }, 'Wyloguj')]
        : h('button', { type: 'button', class: 'btn btn--primary', id: 'cloud-signin', onclick: () => cloudActions.signIn() }, 'Zaloguj przez Google')),
    h('p', { class: 'muted' }, 'Zmiany zapisują się najpierw na tym urządzeniu, a do chmury wysyłają się same, gdy jest internet. Jeśli na dwóch urządzeniach zmienicie to samo, zostaje ostatnio wysłana wersja; nic innego nie ginie.'),
    rulesGenerator(ui));
}

return { cloudSection };
})();

// ---- views/data.js ----
__modules['views/data.js'] = (() => {
const { h, confirmDialog, toast } = __modules['ui/dom.js'];
const { createDefaultState } = __modules['core/model.js'];
const { clearHistory } = __modules['core/bulk.js'];
const { update, replaceState, getFileHandle, saveStatus } = __modules['store.js'];
const { supportsFileAccess, downloadBackup, parseFileText } = __modules['storage.js'];
const { section } = __modules['views/common.js'];
const { refreshRates } = __modules['rates.js'];
const { cloudEnabled } = __modules['cloud/cloud.js'];
const { cloudSection } = __modules['views/cloud.js'];
function renderData(ctx) {
  const { state, actions, ui } = ctx;
  const handle = getFileHandle();
  const fileSupported = supportsFileAccess();

  const importInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only', id: 'import-file', onchange: async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const next = parseFileText(await file.text());
      if (!(await confirmDialog(`Zastąpić wszystkie obecne dane danymi z pliku „${file.name}”? (wpisów w pliku: ${next.transactions.length})`, 'Zastąp'))) return;
      replaceState(next);
      toast('Zaimportowano dane.', 'success');
      refreshRates({ silent: true });
    } catch (err) {
      toast(`Nie udało się wczytać pliku: ${err.message}`, 'error');
    }
  } });

  return h('div', { class: 'stack' },
    cloudEnabled() ? cloudSection(ui) : section('Plik z danymi',
      fileSupported
        ? [
          h('p', {}, handle ? ['Dane są zapisywane automatycznie w pliku ', h('strong', {}, handle.name), '.'] : 'Dane są teraz zapisywane tylko w tej przeglądarce. Połącz plik, aby mieć je też w pliku na dysku (zalecane).'),
          h('p', { class: 'muted', id: 'save-status-detail' }, saveStatus.text),
          h('div', { class: 'form-actions' },
            h('button', { type: 'button', class: 'btn btn--primary', onclick: actions.createFile }, handle ? 'Zapisz do nowego pliku' : 'Utwórz plik danych'),
            h('button', { type: 'button', class: 'btn', onclick: actions.openFile }, 'Otwórz istniejący plik'),
            handle ? h('button', { type: 'button', class: 'btn btn--danger-ghost', onclick: actions.disconnectFile }, 'Odłącz plik') : null)]
        : h('p', { class: 'banner banner--warn' }, 'Ta przeglądarka nie pozwala stronie zapisywać pliku na dysku (działa to w Chrome i Edge). Dane są zapisywane w przeglądarce – rób regularnie kopię zapasową poniżej.')),
    section('Kopia zapasowa',
      h('p', { class: 'muted' }, 'Pobierz kopię wszystkich danych jako plik JSON albo wczytaj wcześniej zapisaną kopię.'),
      h('div', { class: 'form-actions' },
        h('button', { type: 'button', class: 'btn', onclick: () => downloadBackup(state) }, 'Pobierz kopię (JSON)'),
        h('label', { class: 'btn', for: 'import-file' }, 'Wczytaj kopię…'), importInput)),
    section('Strefa niebezpieczna',
      h('p', { class: 'muted' }, 'Zacznij od zera (np. od 2027 roku): usuwa wszystkie wpisy i salda, zostawia konta, kategorie i kursy. Potem ustaw aktualne salda w „Konta i kategorie”. Najpierw pobierz kopię zapasową.'),
      h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn btn--danger-ghost', id: 'fresh-start', onclick: async () => {
        if (!(await confirmDialog('Usunąć wszystkie wpisy i salda, zostawiając konta i kategorie? Najpierw zrób kopię zapasową.', 'Zacznij od zera'))) return;
        update((s) => clearHistory(s));
        toast('Wyczyszczono historię. Ustaw teraz aktualne salda kont.');
      } }, 'Zacznij od zera (zachowaj konta)'),
      h('button', { type: 'button', class: 'btn btn--danger', onclick: async () => {
        if (!(await confirmDialog('Usunąć WSZYSTKIE dane (wpisy, salda, konta) i zacząć od zera? Najpierw zrób kopię zapasową.', 'Usuń wszystko'))) return;
        replaceState(createDefaultState());
        toast('Wyczyszczono dane.');
      } }, 'Wyczyść wszystkie dane'))));
}

return { renderData };
})();

// ---- app.js ----
__modules['app.js'] = (() => {
const { h, clear, toast } = __modules['ui/dom.js'];
const { installChartTooltip } = __modules['ui/charts.js'];
const { todayISO } = __modules['core/dates.js'];
const { dueRecurring, applyRecurring } = __modules['core/recurring.js'];
const { icon } = __modules['ui/icons.js'];
const { applyTheme } = __modules['prefs.js'];
const { createDefaultState } = __modules['core/model.js'];
const { initState, getState, subscribe, replaceState, update, setFileHandle, getFileHandle, flushToFile, saveStatus } = __modules['store.js'];
const { loadLocal, restoreHandle, requestHandlePermission, readFromHandle, writeToHandle, createDataFile, openDataFile, forgetHandle, pickNewer } = __modules['storage.js'];
const { refreshRates } = __modules['rates.js'];
const { renderAccountsOverview } = __modules['views/dashboard.js'];
const { renderStart } = __modules['views/start.js'];
const { renderMore } = __modules['views/more.js'];
const { renderSettings } = __modules['views/settings.js'];
const { bulkForm } = __modules['views/bulkForm.js'];
const { section } = __modules['views/common.js'];
const { renderEntries } = __modules['views/entries.js'];
const { renderSheet } = __modules['views/sheet.js'];
const { renderAccounts } = __modules['views/accounts.js'];
const { renderBalances } = __modules['views/balances.js'];
const { renderStats } = __modules['views/stats.js'];
const { renderSummary } = __modules['views/summary.js'];
const { renderFixed } = __modules['views/fixed.js'];
const { renderData } = __modules['views/data.js'];
const { forceRefresh } = __modules['update.js'];
const { checkNotifications } = __modules['notify.js'];
const { initCloud, cloudEnabled, cloudStatusText, cloud } = __modules['cloud/cloud.js'];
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

return {  };
})();
})();