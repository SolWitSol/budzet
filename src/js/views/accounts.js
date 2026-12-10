import { h, select, confirmDialog, toast } from '../ui/dom.js';
import { parseAmount, centsToInput, formatMoney } from '../core/money.js';
import { LOCATIONS, isPhysical, DEFAULT_THRESHOLD, validateAccountInput, validateCategoryInput, canDeleteCategory, accountUsage, categoryUsage, newId, nextAccountColor, nextColor } from '../core/model.js';
import { accountBalances } from '../core/calc.js';
import { update } from '../store.js';
import { section, colorPicker, iconPicker } from './common.js';
import { accountIcon } from '../ui/icons.js';
import { setBalancesSection } from './setBalances.js';
import { deleteAccountDialog } from './itemDialogs.js';
import { subsEditor, mover } from './subsEditor.js';
import { restoreAccount } from '../core/accounts.js';

const LOCATION_OPTS = Object.entries(LOCATIONS);
const LOCATION_SHORT = { oko: 'na OKO', ing: 'na ING', own: 'osobne' };

// Collapsible block whose open/closed state survives re-renders (kept in ui.manageOpen, keyed by `key`).
function fold(ui, key, { cls = '', id, attrs = {}, summary, open = false }, ...body) {
  ui.manageOpen ||= new Set();
  const el = h('details', { class: `fold ${cls}`.trim(), ...(id ? { id } : {}), ...attrs },
    h('summary', { class: 'fold__sum' }, summary), h('div', { class: 'fold__body' }, ...body));
  el.open = ui.manageOpen.has(key) || open;
  el.addEventListener('toggle', () => { if (el.open) ui.manageOpen.add(key); else ui.manageOpen.delete(key); });
  return el;
}

// After adding an item: expand its new row and bring it into view (the form sits far from the list).
function revealAfterAdd(ui, key, selector) {
  ui.manageOpen ||= new Set();
  ui.manageOpen.add(key);
  ui.manageOpen.delete('new-account');
  ui.manageOpen.delete('new-category');
  window.requestAnimationFrame(() => window.document.querySelector(selector)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
}

function readAccountForm(form) {
  const data = new FormData(form);
  const opening = parseAmount(data.get('opening'), { allowNegative: true });
  const threshold = parseAmount(data.get('threshold'));
  if (!opening.ok) return { error: `Saldo początkowe: ${opening.error}` };
  if (!threshold.ok) return { error: `Próg ostrzeżenia: ${threshold.error}` };
  return {
    value: {
      name: String(data.get('name') || '').trim(),
      location: String(data.get('location')),
      opening: opening.value ?? 0,
      threshold: threshold.value ?? 0,
      color: String(data.get('color') || '#22d3ee'),
      icon: String(data.get('icon') || ''),
      hidden: data.get('hidden') === 'on',
    },
  };
}

function accountFields(prefix, a) {
  return [
    h('div', { class: 'field' }, h('label', { for: `${prefix}-name` }, 'Nazwa'), h('input', { id: `${prefix}-name`, name: 'name', type: 'text', maxlength: 40, required: true, value: a.name })),
    h('div', { class: 'field' }, h('label', { for: `${prefix}-loc` }, 'Gdzie leżą pieniądze'), select(LOCATION_OPTS, a.location, { id: `${prefix}-loc`, name: 'location' })),
    h('div', { class: 'field' }, h('label', { for: `${prefix}-open` }, 'Saldo początkowe (zł)'), h('input', { id: `${prefix}-open`, name: 'opening', type: 'text', inputmode: 'decimal', value: centsToInput(a.opening) })),
    h('div', { class: 'field' }, h('label', { for: `${prefix}-thr` }, 'Ostrzegaj poniżej (zł)'), h('input', { id: `${prefix}-thr`, name: 'threshold', type: 'text', inputmode: 'decimal', value: centsToInput(a.threshold), 'aria-describedby': `${prefix}-thr-hint` }), h('p', { class: 'field__hint', id: `${prefix}-thr-hint` }, '0 = bez ostrzeżenia (minus i tak będzie czerwony)')),
    h('div', { class: 'field field--wide' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'hidden', id: `${prefix}-hidden`, checked: a.hidden === true, 'aria-describedby': `${prefix}-hidden-hint` }), 'Ukryj na ekranie głównym'),
      h('p', { class: 'field__hint', id: `${prefix}-hidden-hint` }, 'Konto nadal liczy się do sum, statystyk i kont wirtualnych. Wróci na ekran, gdy saldo spadnie poniżej progu ostrzeżenia.')),
    colorPicker({ value: a.color, id: `${prefix}-color` }),
    iconPicker({ account: a, id: `${prefix}-icon` }),
  ];
}

function accountRow(ctx, a, balance, groupIds) {
  const { state, ui } = ctx;
  const usage = accountUsage(state, a.id);
  const errEl = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: `row-form${a.archived ? ' is-archived' : ''}`, 'data-account': a.id, novalidate: true },
    h('div', { class: 'row-form__head' },
      mover(state, 'account', a.id, a.name, groupIds),
      h('span', { class: 'row-form__meta' }, `wpisów: ${usage}`)),
    h('div', { class: 'form-grid' }, accountFields(`acc-${a.id}`, a)),
    errEl,
    h('div', { class: 'form-actions' },
      h('button', { type: 'submit', class: 'btn btn--primary btn--small' }, 'Zapisz'),
      h('button', { type: 'button', class: 'btn btn--small', onclick: () => {
        update((s) => { const x = s.accounts.find((y) => y.id === a.id); x.archived = !x.archived; });
        toast(a.archived ? 'Przywrócono konto.' : 'Zarchiwizowano konto. Jego saldo nadal wlicza się do sum.');
      } }, a.archived ? 'Przywróć' : 'Archiwizuj'),
      h('button', { type: 'button', class: 'btn btn--small btn--danger-ghost', 'data-delete-account': a.id, onclick: () => deleteAccountDialog(a.id) }, 'Usuń')));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const { value, error } = readAccountForm(form);
    const err = error || validateAccountInput(value, state, a.id);
    if (err) { errEl.textContent = err; return; }
    update((s) => {
      const target = s.accounts.find((x) => x.id === a.id);
      Object.assign(target, value);
      if (!value.icon) delete target.icon; // empty = automatic icon
      if (!value.hidden) delete target.hidden;
    });
    toast('Zapisano konto.', 'success');
  });
  return fold(ui, `acc:${a.id}`, {
    cls: `fold--row${a.archived ? ' is-archived' : ''}`, attrs: { 'data-acct-row': a.id },
    summary: [accountIcon(a), h('span', { class: 'fold__name' }, a.name, a.archived ? h('span', { class: 'badge badge--info' }, 'archiwum') : null, h('small', { class: 'fold__sub' }, [LOCATION_SHORT[a.location], a.hidden ? 'ukryte na ekranie głównym' : ''].filter(Boolean).join(' · '))), h('span', { class: `fold__val${balance < 0 ? ' is-neg' : ''}` }, formatMoney(balance))],
  }, form, subsEditor(a, 'account'));
}

function newAccountForm(ctx) {
  const { state, ui } = ctx;
  const blank = { name: '', location: 'oko', opening: 0, threshold: DEFAULT_THRESHOLD, color: nextAccountColor(state) };
  const errEl = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: 'row-form row-form--new', id: 'new-account', novalidate: true },
    h('div', { class: 'form-grid' }, accountFields('acc-new', blank)), errEl,
    h('div', { class: 'form-actions' }, h('button', { type: 'submit', class: 'btn btn--primary' }, 'Dodaj konto')));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const { value, error } = readAccountForm(form);
    const err = error || validateAccountInput(value, state);
    if (err) { errEl.textContent = err; return; }
    const id = newId('acc');
    revealAfterAdd(ui, `acc:${id}`, `[data-acct-row="${id}"]`);
    update((s) => {
      const acc = { id, archived: false, deleted: false, subs: [], defaultSub: null, ...value };
      if (!acc.icon) delete acc.icon;
      if (!acc.hidden) delete acc.hidden;
      s.accounts.push(acc);
    });
    toast(`Dodano konto „${value.name}”.`, 'success');
  });
  return form;
}

function categoryRow(ctx, c, groupIds) {
  const { state, ui } = ctx;
  const usage = categoryUsage(state, c.id);
  const errEl = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: `cat-row${c.archived ? ' is-archived' : ''}`, 'data-category': c.id, novalidate: true },
    h('label', { class: 'sr-only', for: `cat-${c.id}-name` }, 'Nazwa kategorii'),
    h('input', { id: `cat-${c.id}-name`, name: 'name', type: 'text', maxlength: 40, value: c.name }),
    h('label', { class: 'cat-row__limit' }, h('span', {}, 'Limit (zł/mies.)'), h('input', { name: 'limit', type: 'text', inputmode: 'decimal', placeholder: 'brak', 'aria-label': `Limit miesięczny: ${c.name}`, value: c.limit ? centsToInput(c.limit) : '' })),
    colorPicker({ value: c.color, id: `cat-${c.id}-color`, name: 'color' }),
    iconPicker({ account: c, id: `cat-${c.id}-icon` }),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'loan', checked: c.loan }), 'kredyt'),
    h('span', { class: 'muted' }, `wpisów: ${usage}`),
    mover(state, 'category', c.id, c.name, groupIds),
    c.special ? null : h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'track', checked: c.track !== false }), 'śledź „zapłacone”'),
    h('button', { type: 'submit', class: 'btn btn--small' }, 'Zapisz'),
    h('button', { type: 'button', class: 'btn btn--small', onclick: () => update((s) => { const x = s.categories.find((y) => y.id === c.id); x.archived = !x.archived; }) }, c.archived ? 'Przywróć' : 'Archiwizuj'),
    h('button', { type: 'button', class: 'btn btn--small btn--danger-ghost', onclick: async () => {
      if (!canDeleteCategory(state, c.id)) { errEl.textContent = `Kategoria ma ${usage} wpisów – zarchiwizuj ją zamiast usuwać.`; return; }
      if (!(await confirmDialog(`Usunąć kategorię „${c.name}”?`))) return;
      update((s) => { s.categories = s.categories.filter((x) => x.id !== c.id); });
    } }, 'Usuń'),
    errEl);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    const limit = parseAmount(data.get('limit'));
    const err = validateCategoryInput({ name }, state, c.id) || (limit.ok ? null : `Limit: ${limit.error}`);
    if (err) { errEl.textContent = err; return; }
    update((s) => { const target = s.categories.find((x) => x.id === c.id);
      Object.assign(target, { name, loan: data.get('loan') === 'on', color: String(data.get('color')), limit: limit.value || 0, track: c.special ? false : data.get('track') === 'on' });
      if (data.get('icon')) target.icon = String(data.get('icon')); else delete target.icon; // empty = automatic icon
    });
    toast('Zapisano kategorię.', 'success');
  });
  return fold(ui, `cat:${c.id}`, {
    cls: `fold--row${c.archived ? ' is-archived' : ''}`, attrs: { 'data-cat-row': c.id },
    summary: [accountIcon(c), h('span', { class: 'fold__name' }, c.name, c.archived ? h('span', { class: 'badge badge--info' }, 'archiwum') : null, c.loan ? h('small', { class: 'fold__sub' }, 'kredyt') : null), h('span', { class: 'fold__val' }, c.limit ? `limit ${formatMoney(c.limit)}` : '')],
  }, form, subsEditor(c, 'category'));
}

function newCategoryForm(ctx) {
  const { state, ui } = ctx;
  const errEl = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: 'cat-row cat-row--new', id: 'new-category', novalidate: true },
    h('label', { class: 'sr-only', for: 'cat-new-name' }, 'Nazwa nowej kategorii'),
    h('input', { id: 'cat-new-name', name: 'name', type: 'text', maxlength: 40, placeholder: 'Nowa kategoria, np. Internet' }),
    h('label', { class: 'cat-row__limit' }, h('span', {}, 'Limit (zł/mies.)'), h('input', { name: 'limit', type: 'text', inputmode: 'decimal', placeholder: 'brak', 'aria-label': 'Limit miesięczny nowej kategorii' })),
    colorPicker({ value: nextColor(state), id: 'cat-new-color', name: 'color' }),
    iconPicker({ account: { id: 'cat_new', name: '', color: nextColor(state) }, id: 'cat-new-icon' }),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'loan' }), 'kredyt'),
    h('button', { type: 'submit', class: 'btn btn--primary btn--small' }, 'Dodaj kategorię'),
    errEl);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    const limit = parseAmount(data.get('limit'));
    const err = validateCategoryInput({ name }, state) || (limit.ok ? null : `Limit: ${limit.error}`);
    if (err) { errEl.textContent = err; return; }
    const id = newId('cat');
    revealAfterAdd(ui, `cat:${id}`, `[data-cat-row="${id}"]`);
    update((s) => { s.categories.push({ id, name, loan: data.get('loan') === 'on', archived: false, track: true, special: null, subs: [], defaultSub: null, color: String(data.get('color')), limit: limit.value || 0, ...(data.get('icon') ? { icon: String(data.get('icon')) } : {}) }); });
    toast(`Dodano kategorię „${name}”.`, 'success');
  });
  return form;
}

export function renderAccounts(ctx) {
  const { state, today, ui, rerender } = ctx;
  const balances = accountBalances(state, today);
  const live = state.accounts.filter((a) => !a.deleted);
  const removed = state.accounts.filter((a) => a.deleted);
  const virtual = live.filter((a) => !isPhysical(a));
  const physical = live.filter(isPhysical);
  const rows = (list) => list.map((a) => accountRow(ctx, a, balances.get(a.id), list.map((x) => x.id)));
  const addBox = (key, id, label, form) => fold(ui, key, { cls: 'fold--add', id, summary: h('span', { class: 'btn btn--primary fold__add' }, `+ ${label}`) }, form);
  return h('div', { class: 'stack' },
    h('section', { class: 'card card--flush' }, fold(ui, 'set-balances', { cls: 'fold--panel', id: 'set-balances-box', summary: h('span', { class: 'fold__name' }, 'Ustaw salda kont wirtualnych', h('small', { class: 'fold__sub' }, 'poprawia salda bez wpisów przychodów i wydatków')) }, setBalancesSection(ui, rerender))),
    section(`Konta wirtualne (${virtual.length})`,
      h('p', { class: 'muted' }, 'Na OKO – podział pieniędzy z konta OKO Adam (odejmują się od oszczędności). Na ING – już wliczone w saldo Adam ING. Dotknij konta, aby je edytować.'),
      addBox('new-account', 'new-account-box', 'Dodaj konto', newAccountForm(ctx)),
      h('div', { class: 'fold-list' }, rows(virtual))),
    physical.length ? section(`Konta fizyczne (${physical.length})`,
      h('p', { class: 'muted' }, 'Prawdziwe, osobne konta (np. Żarcie). Ich saldo dodaje się do „Razem do dyspozycji”.'),
      h('div', { class: 'fold-list' }, rows(physical))) : null,
    removed.length ? h('section', { class: 'card' }, h('details', { class: 'details', id: 'deleted-accounts' },
      h('summary', {}, `Usunięte konta (${removed.length})`),
      h('ul', { class: 'plain-list' }, removed.map((a) => h('li', { class: 'deleted-row', 'data-deleted-account': a.id },
        h('span', {}, `${a.name} · wpisów: ${accountUsage(state, a.id)}`),
        h('button', { type: 'button', class: 'btn btn--small', onclick: () => {
          let problem = null;
          update((x) => { problem = restoreAccount(x, a.id); });
          toast(problem || 'Przywrócono konto.', problem ? 'error' : 'success');
        } }, 'Przywróć')))))) : null,
    section(`Kategorie wydatków stałych (${state.categories.length})`,
      h('p', { class: 'muted' }, 'Kategorie poza kontami. Zaznacz „kredyt”, aby liczyła się do „Kredyty ogółem”.'),
      addBox('new-category', 'new-category-box', 'Dodaj kategorię', newCategoryForm(ctx)),
      h('div', { class: 'fold-list' }, state.categories.map((c, _i, list) => categoryRow(ctx, c, list.map((x) => x.id))))));
}
