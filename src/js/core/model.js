import { isValidDate, isValidMonth } from './dates.js';

export const SCHEMA_VERSION = 1;

/** Where the money of a virtual account physically sits. */
export const LOCATIONS = {
  oko: 'Wirtualne: część pieniędzy na OKO Adam (odejmuje się od oszczędności)',
  ing: 'Wirtualne: część pieniędzy na Adam ING (już w saldzie ING)',
  own: 'Osobne konto fizyczne (dodaje się do sumy)',
};

/** Physical accounts are separate bank accounts; the others are only a split of money kept on OKO or ING. */
export const isPhysical = (account) => account.location === 'own';

/**
 * Places an income can be paid into besides the accounts below: the physical balances entered in "Salda i waluty".
 * A deposit there only records that income was set aside (it lowers "do rozdysponowania"); the balance itself
 * still comes from the bank balance you enter, so nothing is counted twice.
 */
export const SPECIAL_TARGETS = {
  '@savings': { name: 'Oszczędności (OKO Adam)', color: '#a3e635' },
  '@ing': { name: 'Adam ING', color: '#60a5fa' },
  '@zr': { name: 'Żelazna rezerwa (ŻR)', color: '#facc15' },
};
export const isSpecialTarget = (id) => Object.hasOwn(SPECIAL_TARGETS, id);

/** Name and color of an account or a special deposit target; removed accounts keep their name with a suffix. */
export function targetInfo(state, id) {
  if (isSpecialTarget(id)) return SPECIAL_TARGETS[id];
  const a = state.accounts.find((x) => x.id === id);
  return a ? { name: a.deleted ? `${a.name} (usunięte)` : a.name, color: a.color } : { name: '?', color: '#94a3b8' };
}

export const TX_TYPES = {
  income: 'Przychód',
  deposit: 'Wpłata na konto wirtualne',
  spend: 'Wydatek z konta wirtualnego',
  expense: 'Wydatek stały / poza kontami',
  transfer: 'Przeniesienie między kontami',
};

/** Balance correction: sets an account's balance at the start of a day. Not income, not spending. */
export const SET_BALANCE = 'setbalance';
export const SET_BALANCE_LABEL = 'Ustawienie salda';

export const PEOPLE = ['Adam', 'Ada'];
export const CURRENCIES = ['USD', 'EUR'];
export const SNAPSHOT_FIELDS = ['ing', 'oko', 'zr', 'usd', 'eur'];
export const DEFAULT_THRESHOLD = 20000; // 200 zł

let idCounter = 0;
export function newId(prefix) {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

const DEFAULT_ACCOUNTS = [
  ['acc_food', 'Żarcie', 'own', '#22d3ee'], // a separate physical account
  ['acc_health', 'Zdrowie', 'oko', '#2dd4bf'],
  ['acc_dates', 'Randki', 'oko', '#f472b6'],
  ['acc_car', 'Auto', 'oko', '#fb923c'],
  ['acc_subs', 'Subskrypcje', 'own', '#a78bfa'],
  ['acc_free_adam', 'Wolne środki Adam', 'own', '#60a5fa'],
  ['acc_free_ada', 'Wolne środki Ada', 'own', '#facc15'],
];

const DEFAULT_CATEGORIES = [
  ['cat_loan_adam', 'Rata Adam', true, '#f43f5e'],
  ['cat_loan_ada', 'Rata Ada', true, '#fb7185'],
  ['cat_loan_medlinker', 'Rata Medlinker', true, '#e879f9'],
  ['cat_loan_dacia', 'Rata Dacia', true, '#c084fc'],
  ['cat_power', 'Prąd', false, '#fde047'],
  ['cat_rent', 'Czynsz', false, '#38bdf8'],
  ['cat_zus', 'ZUS', false, '#818cf8'],
  ['cat_accounting', 'Księgowość', false, '#5eead4'],
  ['cat_play', 'PLAY', false, '#a3e635'],
  ['cat_overpay', 'Nadpłata', false, '#fdba74'],
  ['cat_outside', 'Poza budżetem', false, '#94a3b8'],
];

/** Colors offered for accounts and categories (bright enough on both the dark and the light theme). */
export const PALETTE = [
  '#22d3ee', '#38bdf8', '#60a5fa', '#818cf8', '#a78bfa', '#c084fc', '#e879f9', '#f472b6',
  '#fb7185', '#f43f5e', '#fb923c', '#fdba74', '#facc15', '#a3e635', '#2dd4bf', '#94a3b8',
];
export const ACCOUNT_COLORS = PALETTE;
const HEX_RE = /^#[0-9a-f]{6}$/i;

export function createDefaultState() {
  return {
    version: SCHEMA_VERSION,
    savedAt: null,
    accounts: DEFAULT_ACCOUNTS.map(([id, name, location, color]) => ({
      id, name, location, color, opening: 0, threshold: DEFAULT_THRESHOLD, archived: false, deleted: false,
    })),
    categories: DEFAULT_CATEGORIES.map(([id, name, loan, color]) => ({ id, name, loan, color, limit: 0, archived: false })),
    transactions: [],
    recurring: [],
    snapshots: [],
    fx: {
      USD: { mode: 'auto', manual: null, fetched: null, fetchedDate: null },
      EUR: { mode: 'auto', manual: null, fetched: null, fetchedDate: null },
    },
    settings: { migrations: { ownAccounts: true } },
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
export function validateTransaction(tx, state) {
  if (!tx || typeof tx !== 'object') return 'Nieprawidłowy wpis.';
  if (!Object.hasOwn(TX_TYPES, tx.type) && tx.type !== SET_BALANCE) return 'Wybierz rodzaj wpisu.';
  if (!isValidDate(tx.date)) return 'Podaj prawidłową datę.';
  if (typeof tx.note !== 'string' || tx.note.length > 200) return 'Opis może mieć maks. 200 znaków.';
  if (tx.by !== undefined && tx.by !== null && !PEOPLE.includes(tx.by)) return 'Nieprawidłowa osoba.';
  const accountIds = new Set(state.accounts.map((a) => a.id));
  if (tx.type === 'deposit') for (const id of Object.keys(SPECIAL_TARGETS)) accountIds.add(id);
  if (tx.type === SET_BALANCE) {
    if (!isInt(tx.amount) || Math.abs(tx.amount) > 1e13) return 'Saldo jest nieprawidłowe.';
    return accountIds.has(tx.accountId) ? null : 'Wybierz konto wirtualne.';
  }
  if (!isInt(tx.amount) || tx.amount <= 0) return 'Kwota musi być większa od zera.';
  const categoryIds = new Set(state.categories.map((c) => c.id));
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
      if (!accountIds.has(tx.accountId)) return 'Wybierz konto, z którego przenosisz.';
      if (!accountIds.has(tx.toAccountId)) return 'Wybierz konto docelowe.';
      if (tx.accountId === tx.toAccountId) return 'Konto źródłowe i docelowe muszą być różne.';
      break;
    default:
      return 'Nieznany rodzaj wpisu.';
  }
  return null;
}

/** Keeps only the fields relevant for the transaction type, so stale ids never leak into calculations. */
export function cleanTransaction(tx) {
  const base = { id: tx.id, type: tx.type, date: tx.date, amount: tx.amount, note: (tx.note || '').trim() };
  if (PEOPLE.includes(tx.by)) base.by = tx.by; // who added the entry
  if (isInt(tx.at) && tx.at > 0) base.at = tx.at; // when (ms since 1970), for the "latest entries" list
  if (tx.type === 'income') return { ...base, person: tx.person };
  if (tx.type === 'deposit' || tx.type === 'spend' || tx.type === SET_BALANCE) return { ...base, accountId: tx.accountId };
  if (tx.type === 'expense') return { ...base, categoryId: tx.categoryId };
  return { ...base, accountId: tx.accountId, toAccountId: tx.toAccountId };
}

/**
 * Validates and normalizes data loaded from a file, localStorage or an import.
 * Throws an Error with a user-readable Polish message on invalid input.
 */
export function normalizeState(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Plik nie zawiera danych budżetu.');
  if (input.version !== SCHEMA_VERSION) fail(`Nieobsługiwana wersja danych (${String(input.version)}).`);
  const s = createDefaultState();

  if (!Array.isArray(input.accounts)) fail('Brak listy kont.');
  s.accounts = input.accounts.map((a, i) => {
    if (!a || !isNonEmptyString(a.id) || !isNonEmptyString(a.name)) fail(`Konto #${i + 1} jest nieprawidłowe.`);
    if (!Object.hasOwn(LOCATIONS, a.location)) fail(`Konto „${a.name}” ma nieprawidłową lokalizację.`);
    if (!isInt(a.opening) || !isInt(a.threshold) || a.threshold < 0) fail(`Konto „${a.name}” ma nieprawidłowe kwoty.`);
    return {
      id: a.id, name: a.name.trim(), location: a.location,
      color: typeof a.color === 'string' && /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : ACCOUNT_COLORS[i % ACCOUNT_COLORS.length],
      opening: a.opening, threshold: a.threshold, archived: a.archived === true, deleted: a.deleted === true,
    };
  });
  if (!Array.isArray(input.categories)) fail('Brak listy kategorii.');
  s.categories = input.categories.map((c, i) => {
    if (!c || !isNonEmptyString(c.id) || !isNonEmptyString(c.name)) fail(`Kategoria #${i + 1} jest nieprawidłowa.`);
    return {
      id: c.id, name: c.name.trim(), loan: c.loan === true, archived: c.archived === true,
      color: typeof c.color === 'string' && HEX_RE.test(c.color) ? c.color : PALETTE[(i + 3) % PALETTE.length],
      limit: isInt(c.limit) && c.limit > 0 ? c.limit : 0, // monthly limit in grosze, 0 = none
    };
  });
  const ids = [...s.accounts.map((a) => a.id), ...s.categories.map((c) => c.id)];
  if (new Set(ids).size !== ids.length) fail('Zduplikowane identyfikatory kont lub kategorii.');

  if (!Array.isArray(input.transactions)) fail('Brak listy wpisów.');
  const txIds = new Set();
  s.transactions = input.transactions.map((t, i) => {
    const tx = { note: '', ...t };
    if (!isNonEmptyString(tx.id, 100) || txIds.has(tx.id)) fail(`Wpis #${i + 1} ma nieprawidłowy identyfikator.`);
    txIds.add(tx.id);
    const err = validateTransaction(tx, s);
    if (err) fail(`Wpis #${i + 1} (${String(tx.date)}): ${err}`);
    return cleanTransaction(tx);
  });

  s.recurring = normalizeRecurring(input.recurring, s);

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
  return { migrations: done };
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

export function validateAccountInput({ name, location, threshold, opening }, state, ignoreId = null) {
  if (!isNonEmptyString(name, 40)) return 'Nazwa konta jest wymagana (maks. 40 znaków).';
  const clash = state.accounts.some((a) => !a.deleted && a.id !== ignoreId && a.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (clash) return 'Konto o tej nazwie już istnieje.';
  if (!Object.hasOwn(LOCATIONS, location)) return 'Wybierz, gdzie leżą pieniądze tego konta.';
  if (!isInt(threshold) || threshold < 0) return 'Próg ostrzeżenia musi być liczbą nieujemną.';
  if (!isInt(opening)) return 'Saldo początkowe jest nieprawidłowe.';
  return null;
}

export function validateCategoryInput({ name }, state, ignoreId = null) {
  if (!isNonEmptyString(name, 40)) return 'Nazwa kategorii jest wymagana (maks. 40 znaków).';
  const clash = state.categories.some((c) => c.id !== ignoreId && c.name.trim().toLowerCase() === name.trim().toLowerCase());
  return clash ? 'Kategoria o tej nazwie już istnieje.' : null;
}

export function accountUsage(state, accountId) {
  return state.transactions.filter((t) => t.accountId === accountId || t.toAccountId === accountId).length;
}

export function categoryUsage(state, categoryId) {
  return state.transactions.filter((t) => t.categoryId === categoryId).length;
}

/**
 * Removing an account with history would silently change past balances,
 * so it is only allowed when nothing references it. Otherwise archive it.
 */
export function canDeleteAccount(state, accountId) {
  const acc = state.accounts.find((a) => a.id === accountId);
  return Boolean(acc) && accountUsage(state, accountId) === 0 && acc.opening === 0;
}

export function canDeleteCategory(state, categoryId) {
  return categoryUsage(state, categoryId) === 0;
}

/** First palette color not used by any account or category yet (so every item stands out). */
export function nextColor(state) {
  const used = new Set([...state.accounts, ...state.categories].map((x) => x.color));
  return PALETTE.find((c) => !used.has(c)) || PALETTE[(state.accounts.length + state.categories.length) % PALETTE.length];
}
export const nextAccountColor = nextColor;
