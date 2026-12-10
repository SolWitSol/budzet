import { h, toast, confirmDialog, select } from '../ui/dom.js';
import { formatMoney } from '../core/money.js';
import { PEOPLE } from '../core/model.js';
import { describeRecurring } from '../core/recurring.js';
import { buildReminderIcs, REMINDER_DAY } from '../core/reminder.js';
import { update } from '../store.js';
import { forceRefresh } from '../update.js';
import { getPref, setPref, applyTheme } from '../prefs.js';
import { section, chipGroup } from './common.js';
import { notificationsSupported, notificationsOn, enableNotifications, disableNotifications, showNotification, checkNotifications } from '../notify.js';
import { todayISO } from '../core/dates.js';
import { reportDay, periodDays, MAX_REPORT_DAY } from '../core/report.js';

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
    section('Miesiąc rozliczeniowy',
      h('p', { class: 'muted' }, 'Raporty (wydane z kont wirtualnych, rozliczenie kart rotacyjnych) liczą się od wybranego dnia miesiąca do dnia poprzedzającego go w następnym miesiącu. Zmiana działa wstecz na wszystkie okresy i na salda kont rotacyjnych.'),
      h('div', { class: 'field' }, h('label', { for: 'set-report-day' }, 'Okres zaczyna się w dniu miesiąca'),
        select(Array.from({ length: MAX_REPORT_DAY }, (_v, i) => [String(i + 1), `${i + 1}.`]), String(reportDay(state)), { id: 'set-report-day', onchange: (e) => {
          const day = Number(e.target.value);
          update((s) => { s.settings.reportDay = day; });
          toast(`Okres rozliczeniowy: ${periodDays(day)}`, 'success');
        } }))),
    section('Powiadomienia',
      h('p', { class: 'muted' }, 'Aplikacja przypomni o opłatach do zapłaty (z wpisaną kwotą, jeszcze nieodznaczonych) i ostrzeże, gdy saldo konta spadnie do progu ostrzeżenia lub poniżej. Raz dziennie dla danej sprawy. To powiadomienia lokalne: pojawiają się, gdy otworzysz aplikację lub gdy jest otwarta w tle. Przy zamkniętej aplikacji użyj przypomnienia z kalendarza poniżej.'),
      notificationsSupported()
        ? [chipGroup({ legend: 'Powiadomienia na tym urządzeniu', id: 'set-notify', name: 'set-notify', value: notificationsOn() ? 'on' : 'off', options: [['off', 'Wyłączone'], ['on', 'Włączone']], onchange: async (v) => {
          if (v === 'on') { const r = await enableNotifications(); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok) checkNotifications(state, todayISO()); } else { disableNotifications(); toast('Powiadomienia wyłączone na tym urządzeniu.', 'info'); }
          rerender();
        } }),
        notificationsOn() ? h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', id: 'notify-test', onclick: async () => { const ok = await showNotification('Budżet domowy', 'Tak będą wyglądać powiadomienia.', 'test'); toast(ok ? 'Wysłano powiadomienie testowe.' : 'Nie udało się pokazać powiadomienia.', ok ? 'success' : 'error'); } }, 'Wyślij powiadomienie testowe')) : null]
        : h('p', { class: 'banner banner--warn' }, 'Ta przeglądarka nie obsługuje powiadomień. Na iPhonie działają dopiero po dodaniu aplikacji do ekranu początkowego (iOS 16.4 lub nowszy).')),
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
