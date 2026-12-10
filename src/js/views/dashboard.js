import { h } from '../ui/dom.js';
import { formatMoney, formatRate } from '../core/money.js';
import { monthKey, monthLabel, formatDate } from '../core/dates.js';
import { position, monthStats, accountStatus, accountFill } from '../core/calc.js';
import { section, kpi, accountCard, hiddenOnHome } from './common.js';
import { transferDialog } from './itemDialogs.js';
import { SPECIAL_TARGETS, ROTATING_TARGETS, isPhysical } from '../core/model.js';
import { accountDetail } from './accountDetail.js';
import { rotatingBalance } from '../core/calc.js';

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
    kpi('Na kontach wirtualnych', p.virtualTotal, { id: 'kpi-virtual', hint: `na OKO ${formatMoney(p.virtualOnOko)}${p.virtualOnIng ? ` · na ING ${formatMoney(p.virtualOnIng)}` : ''} (już w tych saldach)` }),
    kpi('Na rotacyjnych', p.rotating, { id: 'kpi-rotating', hint: 'pula − zapłacone kartą w tym miesiącu; wliczone w „Razem”' }),
    kpi('Konta fizyczne (osobne)', p.virtualOwn, { id: 'kpi-physical', hint: 'Żarcie, Subskrypcje itp. – dodają się do sumy' }),
    kpi('ŻR – żelazna rezerwa', p.zr, { id: 'kpi-zr', hint: 'gotówka w PLN' }),
    kpi('Gotówka $ w PLN', p.usdPLN, { id: 'kpi-usd', hint: fxLine('USD', p.usd) }),
    kpi('Gotówka € w PLN', p.eurPLN, { id: 'kpi-eur', hint: fxLine('EUR', p.eur) }));
}

/** "Konta": total, compact account list with bars, transfer and new account buttons. */
export function renderAccountsOverview(ctx) {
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
