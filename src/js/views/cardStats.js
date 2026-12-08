import { targetInfo, CARDS } from '../core/model.js';
import { h, select } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { monthLabel } from '../core/dates.js';
import { section } from './common.js';

// "Karty rotacyjne": what was paid with the rotating card of Adam / Ada in a month, split by account and sub-category.
// It is only a memo for the end-of-month transfer (the purchases are already counted on the virtual accounts).

/** [{ card, total, rows: [{ label, value }] }] for one month's stats (`byCard` keys: 'Adam/accountId/subId'). */
export function cardBreakdown(state, month) {
  return CARDS.map((card) => {
    const rows = [];
    for (const [key, value] of month.byCard) {
      const [c, accountId, subId] = key.split('/');
      if (c !== card) continue;
      const parent = state.accounts.find((a) => a.id === accountId) || state.categories.find((x) => x.id === accountId);
      const sub = subId ? parent?.subs?.find((x) => x.id === subId)?.name : null;
      rows.push({ label: `${parent ? (state.accounts.includes(parent) ? targetInfo(state, accountId).name : parent.name) : '?'}${sub ? ` › ${sub}` : ''}`, value });
    }
    rows.sort((a, b) => b.value - a.value);
    return { card, total: rows.reduce((s, r) => s + r.value, 0), rows };
  });
}

export function cardStatsSection({ state, ui, rerender, keys, defaultKey, statsOf }) {
  const key = keys.includes(ui.stats.cardMonth) ? ui.stats.cardMonth : defaultKey;
  const data = cardBreakdown(state, statsOf(key));
  return section('Konta rotacyjne – ile przelać',
    h('div', { class: 'filters' }, h('label', { for: 'cards-month' }, 'Miesiąc'),
      select(keys.map((k) => [k, monthLabel(k)]), key, { id: 'cards-month', onchange: (e) => { ui.stats.cardMonth = e.target.value; rerender(); } })),
    h('p', { class: 'muted' }, 'Tyle wydano kartą rotacyjną z kont wirtualnych. Przelej tę kwotę z kont wirtualnych na konto rotacyjne.'),
    h('div', { class: 'cardstats', id: 'card-stats' }, data.map((d) => h('div', { class: 'cardstats__card', 'data-card': d.card },
      h('div', { class: 'cardstats__head' }, h('strong', {}, `Rotacyjne ${d.card}`), h('strong', { class: 'cardstats__total' }, formatMoney(d.total))),
      d.rows.length ? h('ul', { class: 'cardstats__list' }, d.rows.map((r) => h('li', {}, h('span', {}, r.label), h('span', {}, formatMoney(r.value))))) : h('p', { class: 'muted' }, 'Brak wydatków z tej karty.')))));
}
