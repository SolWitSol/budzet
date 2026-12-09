import { h } from './dom.js';
import { iconSvg, iconKeysFor } from './iconset.js';

// Small line icons for the bottom menu (our own static markup, no user text inside).
const PATHS = {
  add: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  accounts: '<path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M4 7l11-3v3"/><circle cx="16" cy="13.5" r="1.2"/>',
  stats: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
  sheet: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M4 15h16M10 4v16"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
};

export function icon(name) {
  return h('span', { class: 'icon', 'aria-hidden': 'true', html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${PATHS[name] || ''}</svg>` });
}

/** Account/category icon in its colour: follows `color` automatically (svg uses currentColor). Two keys = a pair side by side. */
export function accountIcon(item, size = 'md') {
  const keys = iconKeysFor(item);
  return h('span', { class: `acc-icon acc-icon--${size}${keys.length > 1 ? ' is-pair' : ''}`, style: `color:${item.color}`, 'aria-hidden': 'true', html: keys.map(iconSvg).join('') });
}
