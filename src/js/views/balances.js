import { h, select, toast } from '../ui/dom.js';
import { parseAmount, parseRate, centsToInput, formatMoney, formatRate } from '../core/money.js';
import { monthKey, monthLabel, monthsOfYear, formatDate, addMonths, todayISO, MONTH_SHORT } from '../core/dates.js';
import { CURRENCIES, SNAPSHOT_FIELDS } from '../core/model.js';
import { effectiveRate } from '../core/fx.js';
import { position, resolveSnapshot, availableYears } from '../core/calc.js';
import { update } from '../store.js';
import { refreshRates } from '../rates.js';
import { section } from './common.js';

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

export function renderBalances(ctx) {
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
