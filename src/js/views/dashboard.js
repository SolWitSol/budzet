import { h } from '../ui/dom.js';
import { formatMoney, formatRate } from '../core/money.js';
import { monthKey, monthLabel, formatDate } from '../core/dates.js';
import { position, monthStats, accountStatus } from '../core/calc.js';
import { section, kpi, accountCard } from './common.js';
import { bulkForm } from './bulkForm.js';

/** Breakdown of the current money position, shared by the dashboard and the balances view. */
export function positionBreakdown(p) {
  const fxLine = (cur, amount) => {
    const r = p.rates[cur];
    const src = r.source === 'manual' ? 'kurs ręczny' : r.source === 'nbp' ? `NBP ${r.date ? formatDate(r.date) : ''}` : r.source === 'snapshot' ? 'kurs z miesiąca' : 'brak kursu';
    return `${formatMoney(amount, cur === 'USD' ? '$' : '€')} × ${r.rate ? formatRate(r.rate) : '—'} (${src})`;
  };
  return h('div', { class: 'kpi-grid' },
    kpi('Adam ING', p.ing, { id: 'kpi-ing', hint: p.virtualOnIng ? `w tym konta wirtualne: ${formatMoney(p.virtualOnIng)}` : null }),
    kpi('OKO Adam', p.oko, { id: 'kpi-oko', hint: 'oszczędności + konta wirtualne na OKO' }),
    kpi('Oszczędności', p.savings, { id: 'kpi-savings', hint: 'OKO minus konta wirtualne na OKO' }),
    kpi('Na kontach wirtualnych', p.virtualTotal, { id: 'kpi-virtual', hint: `na OKO ${formatMoney(p.virtualOnOko)} · osobno ${formatMoney(p.virtualOwn)}${p.virtualOnIng ? ` · na ING ${formatMoney(p.virtualOnIng)}` : ''}` }),
    kpi('ŻR – żelazna rezerwa', p.zr, { id: 'kpi-zr', hint: 'gotówka w PLN' }),
    kpi('Gotówka $ w PLN', p.usdPLN, { id: 'kpi-usd', hint: fxLine('USD', p.usd) }),
    kpi('Gotówka € w PLN', p.eurPLN, { id: 'kpi-eur', hint: fxLine('EUR', p.eur) }));
}

export function renderDashboard(ctx) {
  const { state, today, go } = ctx;
  const month = monthKey(today);
  const p = position(state, { month, uptoDate: today });
  const m = monthStats(state, month);
  const visible = state.accounts.filter((a) => !a.archived || p.balances.get(a.id) !== 0);
  const used = (a) => a.opening !== 0 || state.transactions.some((t) => t.accountId === a.id || t.toAccountId === a.id);
  const alerts = visible.filter((a) => used(a) && accountStatus(p.balances.get(a.id), a.threshold) !== 'ok');

  return h('div', { class: 'stack' },
    today.slice(5, 7) === '12' || today.slice(5, 7) === '01'
      ? h('div', { class: 'banner banner--info' }, h('span', {}, `Koniec roku – podsumowanie ${today.slice(5, 7) === '12' ? today.slice(0, 4) : Number(today.slice(0, 4)) - 1} roku jest gotowe.`), h('button', { class: 'btn btn--small', type: 'button', onclick: () => go('summary') }, 'Zobacz podsumowanie'))
      : null,
    section(null,
      h('div', { class: 'hero' },
        h('span', { class: 'hero__label' }, 'Razem do dyspozycji'),
        h('span', { class: `hero__value${p.total < 0 ? ' is-neg' : ''}`, id: 'total-now', 'data-cents': p.total }, formatMoney(p.total)),
        h('span', { class: 'hero__hint' }, 'Adam ING + OKO Adam (oszczędności i konta wirtualne) + konta osobne + ŻR + gotówka w walutach')),
      !p.hasSnapshot ? h('div', { class: 'banner banner--warn' }, h('span', {}, 'Nie wpisano jeszcze sald kont i gotówki.'), h('button', { class: 'btn btn--small', type: 'button', onclick: () => go('balances') }, 'Wpisz salda')) : null,
      p.missingRates.length ? h('div', { class: 'banner banner--warn' }, h('span', {}, `Brak kursu ${p.missingRates.join(' i ')} – gotówka w tej walucie nie jest liczona.`), h('button', { class: 'btn btn--small', type: 'button', onclick: () => go('balances') }, 'Ustaw kurs')) : null,
      positionBreakdown(p)),
    section(`Bieżący miesiąc – ${monthLabel(month)}`,
      h('div', { class: 'kpi-grid' },
        kpi('Przychody Adam', m.incomeByPerson.Adam || 0),
        kpi('Przychody Ada', m.incomeByPerson.Ada || 0),
        kpi('Wspólnie', m.income, { id: 'kpi-month-income' }),
        kpi('Wydatki z budżetu', m.outflow, { id: 'kpi-month-outflow', hint: `wpłaty na konta ${formatMoney(m.deposits)} + stałe ${formatMoney(m.fixed)}` }),
        kpi('Do rozdysponowania', m.toDistribute, { id: 'kpi-month-free', hint: 'wspólne przychody − wydatki stałe − wpłaty na konta' }),
        kpi('Faktycznie wydane', m.spending, { id: 'kpi-month-spending', hint: `stałe ${formatMoney(m.fixed)} + z kont wirtualnych ${formatMoney(m.accountSpend)}` }))),
    section('Konta wirtualne',
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn btn--small', id: 'go-set-balances', onclick: () => go('accounts') }, 'Ustaw aktualne salda kont')),
      alerts.length ? h('p', { class: 'banner banner--danger', role: 'status' }, `Uwaga: ${alerts.map((a) => a.name).join(', ')} – kończą się pieniądze lub saldo jest ujemne.`) : null,
      h('div', { class: 'acc-grid' }, visible.map((a) => accountCard(a, p.balances.get(a.id), used(a))))),
    section('Szybki wpis', bulkForm()));
}
