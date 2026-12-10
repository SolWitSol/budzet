import { h, confirmDialog, toast } from '../ui/dom.js';
import { formatMoney, formatShort } from '../core/money.js';
import { monthKey, monthLabel, formatDate, addMonths } from '../core/dates.js';
import { reportDay, periodKey, periodLabel, periodReport } from '../core/report.js';
import { PEOPLE, SPECIAL_TARGETS, ROTATING_TARGETS, accountUsage } from '../core/model.js';
import { position, monthStats, accountBalances, accountFill, limitStatus, accountStatus, recentEntries, rotatingBalance } from '../core/calc.js';
import { paidSummary, dueItems, setPaid, setDueAmount } from '../core/subs.js';
import { parseAmount, centsToInput } from '../core/money.js';
import { reminderDue } from '../core/reminder.js';
import { update, getFileHandle, getState } from '../store.js';
import { supportsFileAccess } from '../storage.js';
import { getPref, setPref } from '../prefs.js';
import { cloud, cloudActions, cloudEnabled } from '../cloud/cloud.js';
import { virtualAccounts, physicalAccounts, activeCategories, miniBar, paidDot, hiddenOnHome } from './common.js';
import { accountIcon } from '../ui/icons.js';
import { openEntrySheet } from './entrySheet.js';
import { editEntryDialog } from './itemDialogs.js';
import { describeTarget } from './entries.js';

// Start screen: the first thing you see is "add an expense" – tiles of accounts and categories, each in its own color.

const TYPES = [['spend', 'Wydatek'], ['deposit', 'Wpłata'], ['income', 'Przychód']];
const PERSON_COLOR = { Adam: '#38bdf8', Ada: '#f472b6' };

function tile({ kind, target, name, color, sub, subTone = '', bar = null, id, paid = null, onPick = null, item = null }) {
  return h('button', { type: 'button', class: `tile${subTone ? ` tile--${subTone}` : ''}`, id, 'data-kind': kind, 'data-target': target, style: `--tc:${color}`, onclick: onPick || (() => openEntrySheet({ kind, target })) },
    paid === null ? null : h('span', { class: 'tile__paid', title: paid ? 'Zapłacone' : 'Niezapłacone' }, paidDot(paid)),
    accountIcon(item || { id: target, name, color }, 'xl'),
    h('span', { class: 'tile__name' }, name),
    h('span', { class: 'tile__sub' }, sub),
    bar);
}

function specialTiles(state, month) {
  const dep = monthStats(state, month).depositsByAccount;
  return Object.entries(SPECIAL_TARGETS).map(([id, t]) => tile({
    kind: 'deposit', target: id, name: t.name, color: t.color, item: { id, name: t.name, color: t.color }, id: `tile-deposit-${id.slice(1)}`, sub: `w tym mies.: ${formatShort(dep.get(id) || 0)}`,
  }));
}

function rotatingTiles(state, today, month) {
  const dep = monthStats(state, month).depositsByAccount;
  return Object.entries(ROTATING_TARGETS).map(([id, t]) => tile({
    kind: 'deposit', target: id, name: t.name, color: t.color, item: { id, name: t.name, color: t.color }, id: `tile-deposit-${id.slice(1)}`,
    sub: `${formatShort(rotatingBalance(state, t.card, today))} · wpłacono ${formatShort(dep.get(id) || 0)}`,
  }));
}

function accountTiles(state, today, kind, list) {
  const balances = accountBalances(state, today);
  return list.filter((a) => !hiddenOnHome(a, balances.get(a.id))).map((a) => {
    const bal = balances.get(a.id);
    // A new account that was never used is not a warning just because it is empty.
    const untouched = bal === 0 && a.opening === 0 && accountUsage(state, a.id) === 0;
    const status = untouched ? 'ok' : accountStatus(bal, a.threshold);
    const fill = accountFill(state, a, today);
    return tile({
      kind, target: a.id, name: a.name, color: a.color, item: a, id: `tile-${kind}-${a.id}`,
      sub: formatShort(bal), subTone: status === 'negative' ? 'bad' : status === 'low' ? 'warn' : '',
      bar: miniBar(fill.fraction, a.color, status === 'negative' ? 'bad' : status === 'low' ? 'warn' : 'ok'),
    });
  });
}

function categoryTiles(state, month) {
  const spent = monthStats(state, month).byCategory;
  return activeCategories(state).filter((c) => !c.special).map((c) => {
    const s = spent.get(c.id) || 0;
    const ps = c.track === false ? null : paidSummary(state, month, c.id);
    const l = limitStatus(s, c.limit);
    return tile({
      kind: 'expense', target: c.id, name: c.name, color: c.color, item: c, id: `tile-expense-${c.id}`, paid: ps && ps.total ? ps.unpaid === 0 : null,
      sub: c.limit ? `zostało ${formatShort(l.left)}` : s ? formatShort(s) : '–',
      subTone: l.level === 'over' ? 'bad' : l.level === 'warn' ? 'warn' : '',
      bar: c.limit ? miniBar(l.fraction, c.color, l.level === 'over' ? 'bad' : l.level === 'warn' ? 'warn' : 'ok') : null,
    });
  });
}

function recentSection(state, ui, rerender, go) {
  const me = getPref('me');
  const onlyMine = Boolean(me) && ui.onlyMine;
  const list = recentEntries(state, { count: 5, by: onlyMine ? me : null });
  const colorOf = (t) => (t.type === 'income' ? PERSON_COLOR[t.person] : SPECIAL_TARGETS[t.accountId]?.color || (state.accounts.find((a) => a.id === t.accountId) || state.categories.find((c) => c.id === t.categoryId))?.color) || '#94a3b8';
  const sign = { income: '+', deposit: '−', spend: '−', expense: '−', transfer: '' };
  return h('section', { class: 'recent', 'aria-labelledby': 'recent-title' },
    h('div', { class: 'recent__head' },
      h('h2', { id: 'recent-title', class: 'section-title' }, h('button', { type: 'button', class: 'recent__open', id: 'recent-open', 'aria-label': 'Ostatnie wpisy – otwórz pełną historię transakcji', onclick: () => go('entries') }, 'Ostatnie wpisy', h('span', { class: 'recent__open-more', 'aria-hidden': 'true' }, 'cała historia ›'))),
      me ? h('label', { class: 'chipbtn chipbtn--check' }, h('input', { type: 'checkbox', id: 'only-mine', checked: onlyMine, onchange: (e) => { ui.onlyMine = e.target.checked; rerender(); } }), h('span', {}, 'Tylko moje')) : null),
    list.length
      ? h('ul', { class: 'recent__list', id: 'recent-list' }, list.map((t) => h('li', { class: 'recent__row', 'data-id': t.id, style: `--tc:${colorOf(t)}` },
        h('span', { class: 'recent__dot', 'aria-hidden': 'true' }),
        h('div', { class: 'recent__main' },
          h('strong', { class: 'recent__title' }, describeTarget(state, t)),
          h('span', { class: 'recent__meta' }, [formatDate(t.date), t.by, t.note].filter(Boolean).join(' · '))),
        h('span', { class: `recent__amount${t.type === 'income' ? ' is-in' : ''}` }, `${sign[t.type]}${formatMoney(t.amount)}`),
        h('button', { type: 'button', class: 'btn btn--icon', 'aria-label': `Edytuj wpis ${describeTarget(state, t)}`, onclick: () => editEntryDialog(t) }, '✎'),
        h('button', { type: 'button', class: 'btn btn--icon btn--danger-ghost', 'aria-label': `Usuń wpis ${describeTarget(state, t)}`, onclick: async () => {
          if (!(await confirmDialog(`Usunąć wpis „${describeTarget(state, t)}” na ${formatMoney(t.amount)}?`))) return;
          update((s) => { s.transactions = s.transactions.filter((x) => x.id !== t.id); });
          toast('Usunięto wpis.', 'info', { label: 'Cofnij', onclick: () => update((s) => { s.transactions.push(t); }) });
        } }, '✕'))))
      : h('p', { class: 'muted', id: 'recent-empty' }, onlyMine ? 'Nie dodałeś(-aś) jeszcze żadnych wpisów.' : 'Tu pojawi się pięć ostatnich wpisów.'));
}

/** At most one slim notice at a time, so the tiles always stay on the first screen. Most important first. */
function notice(ctx) {
  const { state, ui, today, go, rerender, actions } = ctx;
  const bar = (id, text, tone, ...buttons) => h('div', { class: `banner banner--${tone} banner--compact`, id, role: 'status' }, h('span', {}, text), ...buttons);
  const small = (label, onclick, extra = '', id = null) => h('button', { type: 'button', class: `btn btn--small${extra}`, id, onclick }, label);
  if (cloudEnabled() && cloud.info.ok && !cloud.user && cloud.kind === 'signed-out') {
    return bar('login-banner', 'Zaloguj się, żeby dane były wspólne na telefonach.', 'warn', small('Zaloguj przez Google', () => cloudActions.signIn(), ' btn--primary', 'login-btn'));
  }
  if (cloudEnabled() && cloud.info.ok && !cloud.user && cloud.kind === 'unavailable') {
    return bar('login-banner', 'Brak połączenia z chmurą – wpisy zapisują się na telefonie.', 'warn');
  }
  if (!getPref('me')) {
    return bar('who-banner', 'Kto korzysta z tego telefonu?', 'info', PEOPLE.map((p) => small(p, () => { setPref('me', p); rerender(); })));
  }
  if (reminderDue(state, today, getPref('remindDismissed'))) {
    return bar('reminder-banner', `Minęło 10. – uzupełnij przychody za ${monthLabel(monthKey(today)).toLowerCase()}.`, 'info',
      small('Później', () => { setPref('remindDismissed', monthKey(today)); rerender(); }));
  }
  // From the 10th: the report of the period that has just ended (10th – 9th) is ready.
  if (Number(today.slice(8, 10)) >= reportDay(state)) {
    const key = addMonths(periodKey(today, reportDay(state)), -1);
    const rep = periodReport(state, key);
    const toMove = rep.cards.filter((c) => c.total > 0).map((c) => `${c.card} ${formatMoney(c.total)}`).join(', ');
    if ((toMove || rep.unexplained.length) && getPref('reportDismissed') !== key) {
      return bar('report-banner', `Raport ${periodLabel(key, reportDay(state))}: ${toMove ? `do przelania ${toMove}` : 'brak wydatków z kart'}${rep.unexplained.length ? ` · do wyjaśnienia: ${rep.unexplained.length} (${formatMoney(rep.unexplainedTotal)})` : ''}.`, 'info',
        small('Zobacz', () => { ui.stats.cardPeriod = key; go('stats'); }, ' btn--primary', 'report-open'), small('Później', () => { setPref('reportDismissed', key); rerender(); }, '', 'report-later'));
    }
  }
  if (state.accounts.length && !state.snapshots.length && !state.transactions.length) {
    return bar('balances-banner', 'Na start ustaw aktualne salda kont.', 'info', small('Ustaw salda', () => go('manage')));
  }
  if (!cloudEnabled() && !getFileHandle() && supportsFileAccess() && state.transactions.length === 0) {
    return bar('file-banner', 'Wybierz plik, w którym zapisują się dane (albo zostaw zapis w przeglądarce).', 'info',
      small('Utwórz plik', actions.createFile, ' btn--primary'), small('Otwórz', actions.openFile));
  }
  return null;
}

const pluralItems = (n) => `${n} ${n === 1 ? 'pozycja' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'pozycje' : 'pozycji'}`;

/** Editable amount of one "Do zapłaty" item (only when it is a single entry; otherwise shown read-only). */
function dueAmountInput(it, month, rerender) {
  const entries = getState().transactions.filter((t) => t.type === 'expense' && t.categoryId === it.categoryId && (t.subId || '') === it.subId && monthKey(t.date) === month).length;
  if (entries !== 1) return h('span', { class: 'due__amount', title: 'Kilka wpisów – zmień je w zakładce „Wpisy”' }, formatMoney(it.amount));
  const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', class: 'due__input', 'aria-label': `Kwota: ${it.label} (zł)`, value: centsToInput(it.amount), 'data-cents': it.amount });
  const commit = () => {
    const parsed = parseAmount(input.value);
    if (!parsed.ok || !parsed.value || parsed.value <= 0) { toast(parsed.ok ? 'Podaj kwotę większą od zera.' : parsed.error, 'error'); input.value = centsToInput(it.amount); return; }
    if (parsed.value === it.amount) { input.value = centsToInput(it.amount); return; }
    let error = null;
    update((s) => { error = setDueAmount(s, month, it.categoryId, it.subId, parsed.value); });
    if (error) { toast(error, 'error'); rerender(); } else toast(`Zmieniono kwotę: ${it.label} → ${formatMoney(parsed.value)}`, 'success');
  };
  input.addEventListener('change', commit);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
  return input;
}

/** One calm line "Do zapłaty": [dot] label · N pozycji ... amount ▾ "Do zapłaty: N · suma ▾"; tap to expand the list, each item has a one-tap "Zapłacone". */
function dueStrip(ctx) {
  const { state, ui, today, rerender } = ctx;
  const month = monthKey(today);
  const items = dueItems(state, month);
  if (!items.length) return null;
  const sum = items.reduce((s, x) => s + x.amount, 0);
  const open = ui.dueOpen === true;
  return h('section', { class: `due${open ? ' is-open' : ''}`, id: 'due-strip', 'aria-label': 'Do zapłaty' },
    h('button', { type: 'button', class: 'due__head', id: 'due-toggle', 'aria-expanded': open ? 'true' : 'false', onclick: () => { ui.dueOpen = !open; rerender(); } },
      h('span', { class: 'due__dot', 'aria-hidden': 'true' }),
      h('span', { class: 'due__text' }, 'Do zapłaty', h('span', { class: 'due__count', id: 'due-count', 'data-count': items.length }, pluralItems(items.length))),
      h('strong', { class: 'due__sum', 'data-cents': sum }, formatMoney(sum)),
      h('span', { class: 'due__chev', 'aria-hidden': 'true' }, open ? '▴' : '▾')),
    open ? h('ul', { class: 'due__list' }, items.map((it) => h('li', { class: 'due__row', 'data-item': `${it.categoryId}/${it.subId}` },
      h('span', { class: 'due__name' }, it.label),
      dueAmountInput(it, month, rerender),
      h('button', { type: 'button', class: 'btn btn--small due__pay', 'aria-label': `Oznacz jako zapłacone: ${it.label}`, onclick: () => update((s) => setPaid(s, month, it.categoryId, it.subId, true)) }, 'Zapłacone')))) : null);
}

export function renderStart(ctx) {
  const { state, ui, today, go, rerender } = ctx;
  const month = monthKey(today);
  const m = monthStats(state, month);
  const p = position(state, { month, uptoDate: today });
  const type = ui.addType || 'spend';

  const groups = [];
  if (type === 'spend') {
    groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Z kont wirtualnych' },
      h('h2', { class: 'section-title' }, 'Z konta wirtualnego'),
      h('div', { class: 'tiles' }, accountTiles(state, today, 'spend', virtualAccounts(state)))));
    if (physicalAccounts(state).length) {
      groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Z kont fizycznych' },
        h('h2', { class: 'section-title' }, 'Z konta fizycznego'),
        h('div', { class: 'tiles' }, accountTiles(state, today, 'spend', physicalAccounts(state)))));
    }
    groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Kategorie' },
      h('h2', { class: 'section-title' }, 'Stałe wydatki'),
      h('div', { class: 'tiles' }, categoryTiles(state, month))));
    const outside = state.categories.find((c) => c.special === 'outside' && !c.archived);
    if (outside) {
      groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Poza budżetem' },
        h('h2', { class: 'section-title' }, 'Dodatkowo'),
        h('div', { class: 'tiles' }, tile({ kind: 'expense', target: outside.id, name: outside.name, color: outside.color, item: outside, id: 'tile-expense-outside', sub: (monthStats(state, month).byCategory.get(outside.id) || 0) ? formatShort(monthStats(state, month).byCategory.get(outside.id)) : 'opis wymagany' }))));
    }
  } else if (type === 'deposit') {
    groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Wpłata na konto' },
      h('h2', { class: 'section-title' }, 'Wpłata na konto wirtualne'),
      h('p', { class: `free-line${m.toDistribute < 0 ? ' is-neg' : ''}`, id: 'free-line' }, 'Do rozdysponowania: ', h('strong', { 'data-cents': m.toDistribute }, formatMoney(m.toDistribute))),
      h('div', { class: 'tiles' }, accountTiles(state, today, 'deposit', virtualAccounts(state)))));
    if (physicalAccounts(state).length) {
      groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Wpłata na konto fizyczne' },
        h('h2', { class: 'section-title' }, 'Wpłata na konto fizyczne'),
        h('div', { class: 'tiles' }, accountTiles(state, today, 'deposit', physicalAccounts(state)))));
    }
    groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Wpłata na konto rotacyjne' },
      h('h2', { class: 'section-title' }, 'Wpłata na konta rotacyjne'),
      h('div', { class: 'tiles' }, rotatingTiles(state, today, month))));
    groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Wpłata na oszczędności' },
      h('h2', { class: 'section-title' }, 'Odłożenie na oszczędności'),
      h('div', { class: 'tiles' }, specialTiles(state, month))));
  } else {
    groups.push(h('section', { class: 'tiles-group', 'aria-label': 'Przychód' },
      h('h2', { class: 'section-title' }, 'Czyj przychód?'),
      h('div', { class: 'tiles' }, PEOPLE.map((person) => tile({ kind: 'income', target: person, name: person, color: PERSON_COLOR[person], item: { id: `person_${person}`, name: person, color: PERSON_COLOR[person] }, sub: `w tym mies.: ${formatShort(m.incomeByPerson[person] || 0)}`, id: `tile-income-${person}` })))));
  }

  return h('div', { class: 'start' },
    dueStrip(ctx),
    notice(ctx),
    h('button', { type: 'button', class: 'glance', id: 'glance', onclick: () => go('accounts'), 'aria-label': 'Przejdź do kont' },
      h('span', { class: 'glance__item' }, h('span', { class: 'glance__label' }, 'Razem do dyspozycji'), h('strong', { class: p.total < 0 ? 'is-neg' : '', 'data-cents': p.total, id: 'glance-total' }, formatShort(p.total))),
      h('span', { class: 'glance__item' }, h('span', { class: 'glance__label' }, 'Na rotacyjnych'), h('strong', { class: p.rotating < 0 ? 'is-neg' : '', 'data-cents': p.rotating, id: 'glance-rotating' }, formatShort(p.rotating)))),
    h('div', { class: 'segmented segmented--tabs', role: 'group', 'aria-label': 'Rodzaj wpisu' },
      TYPES.map(([id, label]) => h('button', { type: 'button', class: `segmented__opt${type === id ? ' is-active' : ''}`, id: `add-type-${id}`, 'aria-pressed': type === id ? 'true' : 'false', onclick: () => { ui.addType = id; rerender(); } }, label))),
    ...groups,
    recentSection(state, ui, rerender, go));
}
