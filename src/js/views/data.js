import { h, confirmDialog, toast } from '../ui/dom.js';
import { createDefaultState } from '../core/model.js';
import { clearHistory } from '../core/bulk.js';
import { update, replaceState, getFileHandle, saveStatus } from '../store.js';
import { supportsFileAccess, downloadBackup, parseFileText } from '../storage.js';
import { section } from './common.js';
import { refreshRates } from '../rates.js';
import { cloudEnabled } from '../cloud/cloud.js';
import { cloudSection } from './cloud.js';

export function renderData(ctx) {
  const { state, actions, ui } = ctx;
  const handle = getFileHandle();
  const fileSupported = supportsFileAccess();

  const importInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only', id: 'import-file', onchange: async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const next = parseFileText(await file.text());
      if (!(await confirmDialog(`Zastąpić wszystkie obecne dane danymi z pliku „${file.name}”? (wpisów w pliku: ${next.transactions.length})`, 'Zastąp'))) return;
      replaceState(next);
      toast('Zaimportowano dane.', 'success');
      refreshRates({ silent: true });
    } catch (err) {
      toast(`Nie udało się wczytać pliku: ${err.message}`, 'error');
    }
  } });

  return h('div', { class: 'stack' },
    cloudEnabled() ? cloudSection(ui) : section('Plik z danymi',
      fileSupported
        ? [
          h('p', {}, handle ? ['Dane są zapisywane automatycznie w pliku ', h('strong', {}, handle.name), '.'] : 'Dane są teraz zapisywane tylko w tej przeglądarce. Połącz plik, aby mieć je też w pliku na dysku (zalecane).'),
          h('p', { class: 'muted', id: 'save-status-detail' }, saveStatus.text),
          h('div', { class: 'form-actions' },
            h('button', { type: 'button', class: 'btn btn--primary', onclick: actions.createFile }, handle ? 'Zapisz do nowego pliku' : 'Utwórz plik danych'),
            h('button', { type: 'button', class: 'btn', onclick: actions.openFile }, 'Otwórz istniejący plik'),
            handle ? h('button', { type: 'button', class: 'btn btn--danger-ghost', onclick: actions.disconnectFile }, 'Odłącz plik') : null)]
        : h('p', { class: 'banner banner--warn' }, 'Ta przeglądarka nie pozwala stronie zapisywać pliku na dysku (działa to w Chrome i Edge). Dane są zapisywane w przeglądarce – rób regularnie kopię zapasową poniżej.')),
    section('Kopia zapasowa',
      h('p', { class: 'muted' }, 'Pobierz kopię wszystkich danych jako plik JSON albo wczytaj wcześniej zapisaną kopię.'),
      h('div', { class: 'form-actions' },
        h('button', { type: 'button', class: 'btn', onclick: () => downloadBackup(state) }, 'Pobierz kopię (JSON)'),
        h('label', { class: 'btn', for: 'import-file' }, 'Wczytaj kopię…'), importInput)),
    section('Strefa niebezpieczna',
      h('p', { class: 'muted' }, 'Zacznij od zera (np. od 2027 roku): usuwa wszystkie wpisy i salda, zostawia konta, kategorie i kursy. Potem ustaw aktualne salda w „Konta i kategorie”. Najpierw pobierz kopię zapasową.'),
      h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn btn--danger-ghost', id: 'fresh-start', onclick: async () => {
        if (!(await confirmDialog('Usunąć wszystkie wpisy i salda, zostawiając konta i kategorie? Najpierw zrób kopię zapasową.', 'Zacznij od zera'))) return;
        update((s) => clearHistory(s));
        toast('Wyczyszczono historię. Ustaw teraz aktualne salda kont.');
      } }, 'Zacznij od zera (zachowaj konta)'),
      h('button', { type: 'button', class: 'btn btn--danger', onclick: async () => {
        if (!(await confirmDialog('Usunąć WSZYSTKIE dane (wpisy, salda, konta) i zacząć od zera? Najpierw zrób kopię zapasową.', 'Usuń wszystko'))) return;
        replaceState(createDefaultState());
        toast('Wyczyszczono dane.');
      } }, 'Wyczyść wszystkie dane'))));
}
