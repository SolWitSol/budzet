import { isValidDate, isValidMonth } from './dates.js';

export const SCHEMA_VERSION = 1;

/** Where the money of a virtual account physically sits. */
export const LOCATIONS = {
  oko: 'Na koncie OKO Adam (oszczędności)',
  ing: 'Na koncie Adam ING',
  own: 'Na osobnym koncie',
};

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
  ['acc_food', 'Żarcie', 'oko', '#22d3ee'],
  ['acc_health', 'Zdrowie', 'oko', '#2dd4bf'],
  ['acc_dates', 'Randki', 'oko', '#f472b6'],
  ['acc_car', 'Auto', 'oko', '#fb923c'],
  ['acc_subs', 'Subskrypcje', 'own', '#a78bfa'],
  ['acc_free_adam', 'Wolne środki Adam', 'own', '#60a5fa'],
  ['acc_free_ada', 'Wolne środki Ada', 'own', '#facc15'],
];

const DEFAULT_CATEGORIES = [
  ['cat_loan_adam', 'Rata Adam', true],
  ['cat_loan_ada', 'Rata Ada', true],
  ['cat_loan_medlinker', 'Rata Medlinker', true],
  ['cat_loan_dacia', 'Rata Dacia', true],
  ['cat_power', 'Prąd', false],
  ['cat_rent', 'Czynsz', false],
  ['cat_zus', 'ZUS', false],
  ['cat_accounting', 'Księgowość', false],
  ['cat_play', 'PLAY', false],
  ['cat_overpay', 'Nadpłata', false],
  ['cat_outside', 'Poza budżetem', false],
];

export const ACCOUNT_COLORS = ['#22d3ee', '#fb923c', '#2dd4bf', '#facc15', '#f472b6', '#60a5fa', '#a78bfa', '#e879f9'];

export function createDefaultState() {
  return {
    version: SCHEMA_VERSION,
    savedAt: null,
    accounts: DEFAULT_ACCOUNTS.map(([id, name, location, color]) => ({
      id, name, location, color, opening: 0, threshold: DEFAULT_THRESHOLD, archived: false,
    })),
    categories: DEFAULT_CATEGORIES.map(([id, name, loan]) => ({ id, name, loan, archived: false })),
    transactions: [],
    snapshots: [],
    fx: {
      USD: { mode: 'auto', manual: null, fetched: null, fetchedDate: null },
      EUR: { mode: 'auto', manual: null, fetched: null, fetchedDate: null },
    },
    settings: {},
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
  const accountIds = new Set(state.accounts.map((a) => a.id));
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
      opening: a.opening, threshold: a.threshold, archived: a.archived === true,
    };
  });
  if (!Array.isArray(input.categories)) fail('Brak listy kategorii.');
  s.categories = input.categories.map((c, i) => {
    if (!c || !isNonEmptyString(c.id) || !isNonEmptyString(c.name)) fail(`Kategoria #${i + 1} jest nieprawidłowa.`);
    return { id: c.id, name: c.name.trim(), loan: c.loan === true, archived: c.archived === true };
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
  s.savedAt = typeof input.savedAt === 'string' ? input.savedAt : null;
  return s;
}

// ---------- accounts & categories ----------

export function validateAccountInput({ name, location, threshold, opening }, state, ignoreId = null) {
  if (!isNonEmptyString(name, 40)) return 'Nazwa konta jest wymagana (maks. 40 znaków).';
  const clash = state.accounts.some((a) => a.id !== ignoreId && a.name.trim().toLowerCase() === name.trim().toLowerCase());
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

export function nextAccountColor(state) {
  const used = new Set(state.accounts.map((a) => a.color));
  return ACCOUNT_COLORS.find((c) => !used.has(c)) || ACCOUNT_COLORS[state.accounts.length % ACCOUNT_COLORS.length];
}
