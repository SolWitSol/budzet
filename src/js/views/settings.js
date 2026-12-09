import { h, toast, confirmDialog } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { PEOPLE, CARDS } from '../core/model.js';
import { parseAmount, centsToInput } from '../core/money.js';
import { describeRecurring } from '../core/recurring.js';
import { buildReminderIcs, REMINDER_DAY } from '../core/reminder.js';
import { update } from '../store.js';
import { forceRefresh } from '../update.js';
import { getPref, setPref, applyTheme } from '../prefs.js';
import { section, chipGroup } from './common.js';

function downloadReminder() {
  const blob = new Blob([buildReminderIcs()], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: 'budzet-przypomnienie.ics' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function renderSettings({ state, rerender }) {
  const me = getPref('me');
  const theme = getPref('theme', 'dark');
  return h('div', { class: 'stack' },
    section('Ten telefon',
      h('p', { class: 'muted' }, 'Wybór dotyczy tylko tego urządzenia. Wpisy dodane stąd będą podpisane tym imieniem.'),
      chipGroup({ legend: 'Kto z niego korzysta', id: 'set-me', name: 'set-me', value: me, options: PEOPLE.map((p) => [p, p]), onchange: (v) => { setPref('me', v); toast(`Wpisy będą podpisane: ${v}.`, 'success'); rerender(); } }),
      chipGroup({ legend: 'Wygląd', id: 'set-theme', name: 'set-theme', value: theme, options: [['dark', 'Ciemny'], ['light', 'Jasny']], onchange: (v) => { setPref('theme', v); applyTheme(v); rerender(); } })),
    section('Konta rotacyjne',
      h('p', { class: 'muted' }, 'Kwota, do której co miesiąc dobijasz konto rotacyjne. „Na rotacyjnych” = ta kwota minus to, co w tym miesiącu zapłacono daną kartą (wpisy z oznaczeniem 💳). Zakładamy, że na koniec miesiąca przelewasz brakującą kwotę.'),
      ...CARDS.map((c) => h('div', { class: 'field' }, h('label', { for: `pool-${c}` }, `Pula: Rotacyjne ${c} (zł)`),
        h('input', { id: `pool-${c}`, type: 'text', inputmode: 'decimal', value: centsToInput(state.settings.rotatingPool?.[c] ?? 0), onchange: (e) => {
          const parsed = parseAmount(e.target.value);
          if (!parsed.ok || parsed.value === null || parsed.value < 0) { toast('Podaj kwotę, np. 2000.', 'error'); rerender(); return; }
          update((s) => { s.settings.rotatingPool = { ...s.settings.rotatingPool, [c]: parsed.value }; });
        } })))),
    section('Powtarzane co miesiąc',
      h('p', { class: 'muted' }, 'Dodajesz je przy wpisie przyciskiem „Co miesiąc”. Aplikacja sama doda taki wpis w wybranym dniu każdego miesiąca (przy najbliższym otwarciu, jeśli telefon był wyłączony).'),
      state.recurring.length
        ? h('ul', { class: 'rec-list', id: 'recurring-list' }, state.recurring.map((r) => h('li', { class: `rec-row${r.active ? '' : ' is-paused'}`, 'data-id': r.id },
          h('div', { class: 'rec-row__main' }, h('strong', {}, describeRecurring(state, r)), h('span', { class: 'muted' }, `${formatMoney(r.amount)} · ${r.day}. dnia miesiąca${r.active ? '' : ' · wstrzymane'}`)),
          h('button', { type: 'button', class: 'btn btn--small', onclick: () => update((s) => { const x = s.recurring.find((y) => y.id === r.id); x.active = !x.active; }) }, r.active ? 'Wstrzymaj' : 'Wznów'),
          h('button', { type: 'button', class: 'btn btn--small btn--danger-ghost', onclick: async () => {
            if (!(await confirmDialog(`Przestać powtarzać „${describeRecurring(state, r)}”? Dotychczasowe wpisy zostają.`, 'Przestań'))) return;
            update((s) => { s.recurring = s.recurring.filter((y) => y.id !== r.id); });
          } }, 'Usuń'))))
        : h('p', { class: 'muted', id: 'recurring-empty' }, 'Nic nie jest jeszcze powtarzane.')),
    document.documentElement.dataset.build === 'web' ? section('Wersja aplikacji',
      h('p', { class: 'muted' }, `Wersja: ${document.documentElement.dataset.version}. Aplikacja sama sprawdza, czy jest nowsza, przy każdym otwarciu.`),
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', id: 'force-refresh', onclick: forceRefresh }, '↻ Odśwież aplikację teraz'))) : null,
    section('Przypomnienie',
      h('p', {}, `Od ${REMINDER_DAY}. dnia miesiąca na ekranie startowym pojawia się przypomnienie o uzupełnieniu przychodów, dopóki nie dodacie przychodu za dany miesiąc.`),
      h('p', { class: 'muted' }, `Strona internetowa bez własnego serwera nie może wiarygodnie wysyłać powiadomień, gdy aplikacja jest zamknięta. Jeśli chcecie sygnał z telefonu, pobierzcie wydarzenie do kalendarza: powtarza się co miesiąc ${REMINDER_DAY}. o 9:00 i przypomina nawet przy zamkniętej aplikacji (otwórzcie pobrany plik, a kalendarz zapyta o dodanie).`),
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', id: 'download-ics', onclick: downloadReminder }, '📅 Pobierz przypomnienie do kalendarza'))));
}
