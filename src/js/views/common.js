import { h } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { accountStatus } from '../core/calc.js';
import { LOCATIONS } from '../core/model.js';

export const STATUS_LABEL = { negative: 'Na minusie', low: 'Kończą się środki', ok: 'OK' };
export const STATUS_ICON = { negative: '⛔', low: '⚠', ok: '✓' };

export function section(title, ...children) {
  return h('section', { class: 'card' }, title ? h('h2', { class: 'card__title' }, title) : null, ...children);
}

// Meaning color of a KPI, so income/expenses/savings look the same on every screen.
const KPI_KINDS = [
  [/do rozdysponowania|zostało/i, 'free'],
  [/przych|wspólnie/i, 'income'],
  [/wpłaty na konta/i, 'deposit'],
  [/wydane z kont|faktycznie/i, 'spend'],
  [/wydatki|kredyty/i, 'fixed'],
];

export function kpi(label, cents, { hint, tone, big = false, id, kind } = {}) {
  const toneClass = tone || (cents < 0 ? 'neg' : '');
  const k = kind || KPI_KINDS.find(([re]) => re.test(label))?.[1] || 'balance';
  return h('div', { class: `kpi kpi--${k}${big ? ' kpi--big' : ''}`, id },
    h('span', { class: 'kpi__label' }, label),
    h('span', { class: `kpi__value ${toneClass ? `is-${toneClass}` : ''}`, 'data-cents': cents }, formatMoney(cents)),
    hint ? h('span', { class: 'kpi__hint' }, hint) : null);
}

/** Card with balance and a colored warning. `used` = account has history; an unused empty account is not a warning. */
export function accountCard(account, balance, used = true) {
  const status = !used && balance === 0 ? 'empty' : accountStatus(balance, account.threshold);
  return h('article', { class: `acc-card acc-card--${status}`, 'data-account': account.id },
    h('span', { class: 'acc-card__dot', style: `background:${account.color};color:${account.color}`, 'aria-hidden': 'true' }),
    h('h3', { class: 'acc-card__name' }, account.name),
    h('span', { class: 'acc-card__balance', 'data-cents': balance }, formatMoney(balance)),
    h('p', { class: 'acc-card__where' }, LOCATIONS[account.location]),
    status === 'low' || status === 'negative' ? h('span', { class: `badge badge--${status} acc-card__badge` }, `${STATUS_ICON[status]} ${STATUS_LABEL[status]}`) : null);
}

export const activeAccounts = (state) => state.accounts.filter((a) => !a.archived);
export const activeCategories = (state) => state.categories.filter((c) => !c.archived);

export function emptyState(text, action) {
  return h('div', { class: 'empty' }, h('p', {}, text), action || null);
}

/** Radio buttons shown as clickable chips – every option visible at once, no dropdown. options: [[value, label, color?]] */
export function chipGroup({ legend, id, name, options, value, onchange, error }) {
  return h('fieldset', { class: 'chips', id, 'aria-describedby': `${id}-err`, 'aria-invalid': error ? 'true' : null },
    h('legend', {}, legend),
    h('div', { class: 'chips__list' }, options.map(([v, label, color]) => h('label', { class: `chip${v === value ? ' is-active' : ''}` },
      h('input', { type: 'radio', name, value: v, checked: v === value, onchange: () => onchange(v) }),
      color ? h('span', { class: 'acc-card__dot', style: `background:${color};color:${color}`, 'aria-hidden': 'true' }) : null,
      label))),
    h('p', { class: 'field__error', id: `${id}-err`, role: error ? 'alert' : null }, error || ''));
}
