import { fetchNbpRate } from './core/fx.js';
import { CURRENCIES } from './core/model.js';
import { update } from './store.js';
import { toast } from './ui/dom.js';

let inFlight = null;

/** Downloads USD and EUR from NBP and stores them. Errors keep the previous/manual rates. */
export function refreshRates({ silent = false } = {}) {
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
