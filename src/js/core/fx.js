export const NBP_URL = (code) => `https://api.nbp.pl/api/exchangerates/rates/a/${code.toLowerCase()}/?format=json`;

/**
 * Picks the rate to use for a currency.
 * Manual mode uses the typed rate; auto mode uses the last NBP rate and falls back to the manual one (offline).
 */
export function effectiveRate(fxEntry) {
  if (!fxEntry) return { rate: null, source: null, date: null };
  const { mode, manual, fetched, fetchedDate } = fxEntry;
  if (mode === 'manual' && manual) return { rate: manual, source: 'manual', date: null };
  if (fetched) return { rate: fetched, source: 'nbp', date: fetchedDate };
  if (manual) return { rate: manual, source: 'manual', date: null };
  return { rate: null, source: null, date: null };
}

/** Extracts { rate, date } from an NBP table A response; throws on unexpected shape. */
export function parseNbpResponse(json) {
  const entry = json && Array.isArray(json.rates) ? json.rates[0] : null;
  const rate = entry ? Number(entry.mid) : NaN;
  if (!Number.isFinite(rate) || rate <= 0 || rate > 1000) throw new Error('Nieprawidłowa odpowiedź NBP.');
  const date = typeof entry.effectiveDate === 'string' ? entry.effectiveDate : null;
  return { rate: Math.round(rate * 10000) / 10000, date };
}

/** Fetches the current mid rate from NBP. `fetchImpl` is injectable for tests. */
export async function fetchNbpRate(code, fetchImpl = fetch, timeoutMs = 8000) {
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
