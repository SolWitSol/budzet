import { parseAmount } from './money.js';

// Amount typed on the on-screen keypad. Keys: '0'–'9', ',' (or '.'), 'back', 'clear'.
// Rules: at most 9 integer digits and 2 decimals, a single decimal comma, no leading zeros.

const MAX_INT_DIGITS = 9;

export function keypadPress(text, key) {
  if (key === 'clear') return '';
  if (key === 'back') return text.slice(0, -1);
  if (key === ',' || key === '.') {
    if (text.includes(',')) return text;
    return `${text || '0'},`;
  }
  if (!/^\d$/.test(key)) return text;
  const [int, frac] = text.split(',');
  if (frac !== undefined) return frac.length >= 2 ? text : text + key;
  if (int === '0') return key === '0' ? text : key;
  return int.length >= MAX_INT_DIGITS ? text : text + key;
}

/** What the big display shows while typing: "12,5" → "12,5 zł", "" → "0 zł". */
export function displayAmount(text) {
  if (!text) return '0 zł';
  const [int, frac] = text.split(',');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${grouped}${frac !== undefined ? `,${frac}` : ''} zł`;
}

/** Cents typed on the keypad (a trailing comma counts as nothing); 0 when empty. */
export function keypadCents(text) {
  const parsed = parseAmount(text.replace(/,$/, ''));
  return parsed.ok ? parsed.value ?? 0 : 0;
}
