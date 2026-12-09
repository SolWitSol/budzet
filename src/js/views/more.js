import { h } from '../ui/dom.js';

const LINKS = [
  ['entries', 'Wpisy', 'Wszystkie wpisy, filtry, edycja i usuwanie'],
  ['sheet', 'Arkusz roczny', 'Tylko do odczytu: sumy z wpisów dla każdego miesiąca i konta'],
  ['summary', 'Podsumowanie roku', 'Wnioski z całego roku'],
  ['balances', 'Salda i waluty', 'ING, OKO, żelazna rezerwa, $ i €, kursy'],
  ['fixed', 'Stałe wydatki', 'Zapłacone / niezapłacone w tym miesiącu'],
  ['bulk', 'Wiele wpisów naraz', 'Wszystkie pola w jednej kolumnie (np. przychody i wpłaty na początku miesiąca)'],
  ['manage', 'Konta i kategorie', 'Nazwy, podkategorie, kolejność, kolory, limity, usuwanie, salda'],
  ['settings', 'Ustawienia i wygląd', 'Kto korzysta z telefonu, motyw jasny/ciemny, powtarzane wpisy, przypomnienie'],
  ['data', 'Chmura i kopie zapasowe', 'Logowanie, synchronizacja, kopia JSON'],
];

export function renderMore({ go }) {
  return h('nav', { class: 'more', 'aria-label': 'Więcej' }, h('ul', { class: 'more__list' }, LINKS.map(([id, title, hint]) => h('li', {},
    h('a', { href: `#${id}`, class: 'more__link', onclick: (e) => { e.preventDefault(); go(id); } },
      h('span', { class: 'more__text' }, h('strong', {}, title), h('span', { class: 'muted' }, hint)),
      h('span', { class: 'more__chevron', 'aria-hidden': 'true' }, '›'))))));
}
