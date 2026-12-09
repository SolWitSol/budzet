// Money is stored as integer grosze (cents) to avoid floating point drift.

const AMOUNT_RE = /^-?\d+(\.\d+)?$/;

/**
 * Parses user input ("1 234,56", "1234.5", "-20") into integer cents.
 * Returns { ok: true, value } or { ok: false, error } with a Polish message.
 * Empty input returns { ok: true, value: null }.
 */
export function parseAmount(input, { allowNegative = false, maxDecimals = 2 } = {}) {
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
export function parseRate(input) {
  const raw = String(input ?? '').replace(/[\s ]/g, '').replace(',', '.');
  if (raw === '') return { ok: true, value: null };
  if (!/^\d+(\.\d{1,4})?$/.test(raw)) return { ok: false, error: 'Kurs wpisz jako liczbę z maks. 4 miejscami po przecinku, np. 3,9512.' };
  const value = Number(raw);
  if (!(value > 0) || value > 1000) return { ok: false, error: 'Kurs musi być większy od zera.' };
  return { ok: true, value };
}

/** Converts foreign cents to PLN cents using a rate with up to 4 decimals, rounding half away from zero. */
export function convertCents(cents, rate) {
  if (!Number.isFinite(cents) || !Number.isFinite(rate)) return 0;
  const rateInt = Math.round(rate * 10000);
  const product = cents * rateInt;
  const sign = product < 0 ? -1 : 1;
  return sign * Math.round(Math.abs(product) / 10000);
}

export function sumCents(values) {
  return values.reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0);
}

const plnFormatter = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true });

/** Formats cents as "1 234,56 zł". Uses a regular space for grouping so output is predictable. */
export function formatMoney(cents, currency = 'zł') {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return '—';
  const text = plnFormatter.format(cents / 100).replace(/[  ]/g, ' ');
  // pl-PL skips grouping for 4-digit numbers; group consistently for readability in tables.
  const grouped = text.replace(/^(-?)(\d)(\d{3}),/, '$1$2 $3,');
  return `${grouped} ${currency}`;
}

/** Compact amount for small tiles: whole złoty ("1 235 zł"). */
export function formatShort(cents) {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return '—';
  const zl = Math.round(Math.abs(cents) / 100);
  const grouped = String(zl).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${cents < 0 && zl > 0 ? '−' : ''}${grouped} zł`;
}

/** Value for <input> fields: "1234,56" or "" for null. */
export function centsToInput(cents) {
  if (cents === null || cents === undefined) return '';
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

export function formatRate(rate) {
  if (!Number.isFinite(rate)) return '—';
  return rate.toFixed(4).replace('.', ',');
}

export function formatPercent(ratio, digits = 0) {
  if (!Number.isFinite(ratio)) return '—';
  return `${(ratio * 100).toFixed(digits).replace('.', ',')}%`;
}
