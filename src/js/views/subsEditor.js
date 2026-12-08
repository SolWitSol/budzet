import { h, toast } from '../ui/dom.js';
import { update } from '../store.js';
import { addSub, renameSub, removeSub, setDefaultSub, moveSub, moveItem } from '../core/subs.js';

// Editors used on the "Konta i kategorie" page: sub-categories of one account/category, and the up/down buttons for the order.
// Every change is saved at once (no extra "Zapisz"), they live outside the row's <form> so Enter never submits the wrong thing.

/** Up/down buttons. `ids` = ids of the group the item is sorted in (display order). */
export function mover(state, kind, id, name, ids) {
  const pos = ids.indexOf(id);
  const btn = (dir, label, text) => h('button', {
    type: 'button', class: 'btn btn--icon', 'aria-label': `${label}: ${name}`, 'data-move': dir < 0 ? 'up' : 'down', disabled: pos + dir < 0 || pos + dir >= ids.length,
    onclick: () => update((s) => { moveItem(s, kind, id, dir, ids); }),
  }, text);
  return h('span', { class: 'mover' }, btn(-1, 'Przesuń wyżej', '↑'), btn(1, 'Przesuń niżej', '↓'));
}

export function subsEditor(parent, kind) {
  const err = (msg) => toast(msg, 'error');
  const addInput = h('input', { type: 'text', maxlength: 40, placeholder: 'Nowa podkategoria', 'aria-label': `Nowa podkategoria: ${parent.name}`, 'data-sub-new': parent.id });
  const add = () => {
    let res;
    update((s) => { res = addSub(s, kind, parent.id, addInput.value); });
    if (res?.error) err(res.error);
  };
  addInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  return h('div', { class: 'subs', 'data-subs': parent.id },
    h('p', { class: 'subs__title' }, parent.subs.length ? 'Podkategorie (★ = domyślna, nieobowiązkowa)' : 'Podkategorie (opcjonalne)'),
    parent.subs.map((sub, i) => h('div', { class: 'subs__row', 'data-sub': sub.id },
      h('input', {
        type: 'text', maxlength: 40, value: sub.name, 'aria-label': `Nazwa podkategorii (${parent.name})`,
        onchange: (e) => {
          let problem = null;
          update((s) => { problem = renameSub(s, kind, parent.id, sub.id, e.target.value); });
          if (problem) { err(problem); e.target.value = sub.name; }
        },
      }),
      h('button', {
        type: 'button', class: 'btn btn--icon', 'data-default': sub.id, 'aria-pressed': parent.defaultSub === sub.id ? 'true' : 'false',
        'aria-label': parent.defaultSub === sub.id ? `Podkategoria ${sub.name} jest domyślna. Usuń ustawienie` : `Ustaw ${sub.name} jako domyślną`,
        onclick: () => update((s) => setDefaultSub(s, kind, parent.id, parent.defaultSub === sub.id ? null : sub.id)),
      }, parent.defaultSub === sub.id ? '★' : '☆'),
      h('button', { type: 'button', class: 'btn btn--icon', 'aria-label': `Przesuń wyżej: ${sub.name}`, disabled: i === 0, onclick: () => update((s) => { moveSub(s, kind, parent.id, sub.id, -1); }) }, '↑'),
      h('button', { type: 'button', class: 'btn btn--icon', 'aria-label': `Przesuń niżej: ${sub.name}`, disabled: i === parent.subs.length - 1, onclick: () => update((s) => { moveSub(s, kind, parent.id, sub.id, 1); }) }, '↓'),
      h('button', { type: 'button', class: 'btn btn--icon btn--danger-ghost', 'aria-label': `Usuń podkategorię ${sub.name}`, onclick: () => update((s) => removeSub(s, kind, parent.id, sub.id)) }, '✕'))),
    h('div', { class: 'subs__add' }, addInput, h('button', { type: 'button', class: 'btn btn--small', onclick: add }, 'Dodaj')));
}
