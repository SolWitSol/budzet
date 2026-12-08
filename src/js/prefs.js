// Settings that belong to this device only (not synced): who uses this phone, theme, dismissed reminder.

const KEY = 'budzet-domowy:prefs';

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch { return {}; }
}

export function getPref(name, fallback = null) {
  return read()[name] ?? fallback;
}

export function setPref(name, value) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [name]: value }));
  } catch { /* storage full or blocked: preference is simply not remembered */ }
}

export const THEMES = ['dark', 'light'];

export function applyTheme(theme = getPref('theme', 'dark')) {
  const t = THEMES.includes(theme) ? theme : 'dark';
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#f3f6fc' : '#070b1d');
  return t;
}
