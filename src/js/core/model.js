import { isValidDate, isValidMonth } from './dates.js';

// 2 = sub-categories, 3 = (withdrawn) rotating accounts, 4 = `card` tag on spend entries (paid from a rotating card of Adam / Ada).
// Older files still load; older app versions refuse newer data instead of stripping the new fields.
export const SCHEMA_VERSION = 9;
export const CARDS = ['Adam', 'Ada'];
export const CARD_NONE_LABEL = 'Poza budżetem'; // what the user sees for CARD_NONE
export const CARD_NONE = 'none'; // explicitly "not paid with a rotating card" (so the entry is not listed as unexplained)
export const DEFAULT_POOL = 200000; // what a rotating account is topped up to every month (grosze)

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
  '@ing': { name: 'Adam ING', color: '#60a5fa', saving: false }, // an everyday account in another bank, not savings
  '@zr': { name: 'Żelazna rezerwa (ŻR)', color: '#facc15' },
};
/** Pools that count as money set aside (savings, iron reserve). Adam ING is a normal account in another bank, so it is not one of them. */
export const SAVINGS_TARGETS = Object.keys(SPECIAL_TARGETS).filter((id) => SPECIAL_TARGETS[id].saving !== false);
export const isSpecialTarget = (id) => Object.hasOwn(SPECIAL_TARGETS, id);

/** Rotating accounts: physical accounts that only receive deposits; their balance is worked out in calc.js (rotatingBalance). */
export const ROTATING_TARGETS = {
  '@rot_adam': { name: 'Rotacyjne Adam', color: '#fb7185', card: 'Adam' },
  '@rot_ada': { name: 'Rotacyjne Ada', color: '#c084fc', card: 'Ada' },
};
export const isRotatingTarget = (id) => Object.hasOwn(ROTATING_TARGETS, id);

/** Name and color of an account or a special deposit target; removed accounts keep their name with a suffix. */
export function targetInfo(state, id) {
  if (isSpecialTarget(id)) return SPECIAL_TARGETS[id];
  if (isRotatingTarget(id)) return ROTATING_TARGETS[id];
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
export const PALETTE = [
  '#22d3ee', '#38bdf8', '#60a5fa', '#818cf8', '#a78bfa', '#c084fc', '#e879f9', '#f472b6',
  '#fb7185', '#f43f5e', '#fb923c', '#fdba74', '#facc15', '#a3e635', '#2dd4bf', '#94a3b8',
];
export const ACCOUNT_COLORS = PALETTE;
const HEX_RE = /^#[0-9a-f]{6}$/i;
const ICON_KEY_RE = /^[a-z0-9_-]{1,40}$/;

export function createDefaultState() {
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
export function validateTransaction(tx, state) {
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
export function entryProblem(tx, state) {
  const base = validateTransaction(tx, state);
  if (base) return base;
  if (tx.type === 'spend' && (isSpecialTarget(tx.accountId) || isRotatingTarget(tx.accountId)) && !String(tx.note || '').trim()) return 'Przy wydatku z oszczędności, ING, ŻR lub konta rotacyjnego opis jest obowiązkowy.';
  const cat = tx.type === 'expense' ? state.categories.find((c) => c.id === tx.categoryId) : null;
  if ((cat?.special === 'outside' || tx.card === CARD_NONE) && !String(tx.note || '').trim()) return 'Przy wydatku poza budżetem opis jest obowiązkowy.';
  return null;
}

/** Keeps only the fields relevant for the transaction type, so stale ids never leak into calculations. */
export function cleanTransaction(tx) {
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
export function normalizeState(input) {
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
export function sortByOrder(list) {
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
  const cat = state.categories.find((c) => c.id === categoryId);
  if (cat?.special) return false; // "Poza budżetem" is needed by the card reports and its own tile
  return categoryUsage(state, categoryId) === 0 && !state.recurring.some((r) => r.categoryId === categoryId);
}

/** First palette color not used by any account or category yet (so every item stands out). */
export function nextColor(state) {
  const used = new Set([...state.accounts, ...state.categories].map((x) => x.color));
  return PALETTE.find((c) => !used.has(c)) || PALETTE[(state.accounts.length + state.categories.length) % PALETTE.length];
}
export const nextAccountColor = nextColor;
