import { iconSvg, iconKeysFor, iconChoices, isIconKey } from '../ui/iconset.js';
import { h } from '../ui/dom.js';
import { accountIcon } from '../ui/icons.js';
import { formatMoney } from '../core/money.js';
import { accountStatus } from '../core/calc.js';
import { LOCATIONS, PALETTE, isPhysical, SPECIAL_TARGETS, ROTATING_TARGETS, targetInfo } from '../core/model.js';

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

/**
 * Row of color swatches (radio buttons) plus one "any color" swatch that opens the system color picker.
 * The chosen color is the value of the radio group `name`, so forms read it with FormData as before.
 */
export function colorPicker({ name = 'color', value, id = 'color' }) {
  const isPreset = (c) => PALETTE.some((p) => p.toLowerCase() === String(c).toLowerCase());
  const custom = value && !isPreset(value) ? String(value) : null;
  const radio = h('input', { type: 'radio', name, value: custom || '#ffffff', checked: Boolean(custom), 'aria-label': 'Własny kolor' });
  const dot = h('span', { class: `swatch__dot swatch__dot--custom${custom ? ' is-set' : ''}`, style: custom ? `background:${custom}` : '' });
  const picker = h('input', {
    type: 'color', class: 'swatch__picker', id: `${id}-custom`, value: custom || '#22d3ee', 'aria-label': 'Wybierz dowolny kolor',
    oninput: (e) => { radio.value = e.target.value; radio.checked = true; e.target.closest('label').style.setProperty('--sw', e.target.value); dot.style.background = e.target.value; dot.classList.add('is-set'); },
  });
  return h('fieldset', { class: 'swatches', id },
    h('legend', {}, 'Kolor'),
    h('div', { class: 'swatches__list' },
      PALETTE.map((c, i) => h('label', { class: 'swatch', style: `--sw:${c}`, title: c },
        h('input', { type: 'radio', name, value: c, checked: c.toLowerCase() === String(value).toLowerCase() || (!value && i === 0), 'aria-label': `Kolor ${i + 1}` }),
        h('span', { class: 'swatch__dot' }))),
      h('label', { class: 'swatch swatch--custom', style: `--sw:${custom || '#ffffff'}`, title: 'Dowolny kolor' }, radio, dot, picker)));
}

/**
 * Icon choice for an account: "Automatyczna" (empty value) plus every available icon, drawn in the account's own colour.
 * The value is read with FormData as `icon`.
 */
export function iconPicker({ account, id = 'icon', name = 'icon' }) {
  const current = isIconKey(account.icon) ? account.icon : '';
  const auto = iconKeysFor({ ...account, icon: null });
  const option = (value, label, keys) => h('label', { class: 'iconpick__opt', title: label },
    h('input', { type: 'radio', name, value, checked: value === current }),
    h('span', { class: 'iconpick__face', style: `color:${account.color}`, html: [].concat(keys).map(iconSvg).join('') }),
    h('span', { class: 'sr-only' }, label));
  // Collapsed by default (it is long); the radios stay in the form, so saving works whether it is open or not.
  return h('details', { class: 'iconpick field--wide', id },
    h('summary', { class: 'iconpick__summary' }, h('span', { class: 'iconpick__now', style: `color:${account.color}`, 'aria-hidden': 'true', html: [].concat(current ? [current] : auto).map(iconSvg).join('') }), 'Zmień ikonę'),
    h('div', { class: 'iconpick__list', role: 'radiogroup', 'aria-label': 'Ikona' }, option('', 'Automatyczna', auto), iconChoices().map(([key, label]) => option(key, label, key))));
}

/** Glowing indicator: green when paid, red when not. Never color-only: the row also says it in words. */
export function paidDot(paid, idle = false) {
  return h('span', { class: `paid-dot ${idle ? 'is-idle' : paid ? 'is-paid' : 'is-unpaid'}`, 'aria-hidden': 'true' });
}

/** Thin progress bar in a given color (width = fraction 0..1). */
export function miniBar(fraction, color, level = 'ok') {
  return h('span', { class: `minibar minibar--${level}`, 'aria-hidden': 'true', style: `--bar:${color}` }, h('i', { style: `width:${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%` }));
}

/** Card with balance and a colored warning. `used` = account has history; an unused empty account is not a warning. */
export function accountCard(account, balance, used = true, fill = null) {
  const status = !used && balance === 0 ? 'empty' : accountStatus(balance, account.threshold);
  return h('article', { class: `acc-card acc-card--${status}`, 'data-account': account.id, title: LOCATIONS[account.location], style: `--ac:${account.color}` },
    accountIcon(account),
    h('h3', { class: 'acc-card__name' }, account.name),
    status === 'low' || status === 'negative' ? h('span', { class: `badge badge--${status} acc-card__badge`, title: STATUS_LABEL[status] }, STATUS_ICON[status]) : null,
    h('span', { class: 'acc-card__balance', 'data-cents': balance }, formatMoney(balance)),
    fill ? miniBar(fill.fraction, account.color, status === 'negative' ? 'bad' : status === 'low' ? 'warn' : 'ok') : null);
}

/**
 * An account the user hid on the home screen stays hidden only while it is fine: once its balance is at or below its
 * alarm threshold (or negative) it comes back, so the warning is never lost. Hiding changes nothing in the calculations.
 */
export const hiddenOnHome = (account, balance) => account.hidden === true && accountStatus(balance, account.threshold) === 'ok';

export const activeAccounts = (state) => state.accounts.filter((a) => !a.archived && !a.deleted);
export const virtualAccounts = (state) => activeAccounts(state).filter((a) => !isPhysical(a));
export const physicalAccounts = (state) => activeAccounts(state).filter(isPhysical);
export const activeCategories = (state) => state.categories.filter((c) => !c.archived);

export function emptyState(text, action) {
  return h('div', { class: 'empty' }, h('p', {}, text), action || null);
}

/**
 * Every place money can be moved from or to, grouped: virtual accounts, physical accounts, savings pools (OKO / ING / ŻR)
 * and the rotating accounts. `keep` = ids that stay selectable even when archived (an old entry being edited).
 */
export function endpointGroups(state, keep = []) {
  const live = state.accounts.filter((a) => !a.deleted && (!a.archived || keep.includes(a.id)));
  const pick = (list) => list.map((a) => [a.id, targetInfo(state, a.id).name]);
  const pool = (obj) => Object.entries(obj).map(([id, t]) => [id, t.name]);
  return [
    ['Konta wirtualne', pick(live.filter((a) => !isPhysical(a)))],
    ['Konta fizyczne', pick(live.filter(isPhysical))],
    ['Oszczędności i rezerwy', pool(SPECIAL_TARGETS)],
    ['Konta rotacyjne', pool(ROTATING_TARGETS)],
  ].filter(([, opts]) => opts.length);
}

/** Compact dropdown with groups (used where a row of chips would be too long for a phone). */
export function endpointSelect({ id, name, value, groups, onchange, placeholder = 'Wybierz…' }) {
  return h('select', { id, name, onchange: (e) => onchange(e.target.value) },
    h('option', { value: '', selected: !value }, placeholder),
    groups.map(([label, opts]) => h('optgroup', { label }, opts.map(([v, text]) => h('option', { value: v, selected: v === value }, text)))));
}

/** Radio buttons shown as clickable chips – every option visible at once, no dropdown. options: [[value, label, color?]] */
export function chipGroup({ legend, id, name, options, value, onchange, error }) {
  return h('fieldset', { class: 'chips', id, 'aria-describedby': `${id}-err`, 'aria-invalid': error ? 'true' : null },
    h('legend', {}, legend),
    h('div', { class: 'chips__list' }, options.map(([v, label, color, item]) => h('label', { class: `chip${v === value ? ' is-active' : ''}` },
      h('input', { type: 'radio', name, value: v, checked: v === value, onchange: () => onchange(v) }),
      item ? accountIcon({ ...item, color }, 'sm') : color ? h('span', { class: 'acc-card__dot', style: `background:${color};color:${color}`, 'aria-hidden': 'true' }) : null,
      label))),
    h('p', { class: 'field__error', id: `${id}-err`, role: error ? 'alert' : null }, error || ''));
}
