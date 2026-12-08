import { h, toast } from '../ui/dom.js';
import { cloud, cloudActions, cloudStatusText } from '../cloud/cloud.js';
import { buildRules, isValidEmail } from '../cloud/config.js';
import { section } from './common.js';

// "Chmura" section of the "Chmura i kopie zapasowe" page (online version only).

const TIME = new Intl.DateTimeFormat('pl-PL', { hour: '2-digit', minute: '2-digit' });

function rulesGenerator(ui) {
  const out = h('textarea', { class: 'rules-output', id: 'rules-output', readonly: true, rows: 10, hidden: true, 'aria-label': 'Gotowe reguły Firestore' });
  const inputs = [0, 1].map((i) => h('input', { type: 'email', id: `rules-email-${i}`, autocomplete: 'off', inputmode: 'email', value: ui.cloudEmails?.[i] || '', oninput: (e) => { ui.cloudEmails = [...(ui.cloudEmails || ['', ''])]; ui.cloudEmails[i] = e.target.value; } }));
  const generate = () => {
    const emails = inputs.map((el) => el.value.trim()).filter(Boolean);
    const bad = emails.filter((e) => !isValidEmail(e));
    if (emails.length === 0 || bad.length) { toast('Wpisz prawidłowe adresy Gmail.', 'error'); return; }
    out.value = buildRules(emails);
    out.hidden = false;
  };
  return h('details', { class: 'details' },
    h('summary', {}, 'Generator reguł bezpieczeństwa Firestore'),
    h('p', { class: 'muted' }, 'Wpisz adresy Gmail osób, które mają mieć dostęp, kliknij „Utwórz reguły”, skopiuj wynik i wklej w konsoli Firebase (Firestore → Reguły). Adresy nie są nigdzie zapisywane.'),
    h('div', { class: 'form-grid' }, inputs.map((input, i) => h('div', { class: 'field' }, h('label', { for: input.id }, `E-mail osoby ${i + 1}`), input))),
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn btn--primary', id: 'rules-generate', onclick: generate }, 'Utwórz reguły'),
      h('button', { type: 'button', class: 'btn', onclick: async () => {
        if (!out.value) generate();
        if (!out.value) return;
        try { await navigator.clipboard.writeText(out.value); toast('Skopiowano reguły.', 'success'); } catch { out.select(); toast('Zaznaczono – skopiuj ręcznie (Ctrl+C).'); }
      } }, 'Kopiuj')),
    out);
}

export function cloudSection(ui) {
  const { info } = cloud;
  if (!info.ok) {
    return section('Chmura (synchronizacja)',
      h('div', { class: 'banner banner--warn', id: 'cloud-setup' },
        h('span', {}, 'Synchronizacja jest wyłączona, bo plik config.js nie jest jeszcze uzupełniony. Aplikacja działa normalnie, tylko na tym urządzeniu.')),
      h('ul', { class: 'muted' }, info.problems.map((p) => h('li', {}, p))),
      rulesGenerator(ui));
  }
  const signedIn = cloud.user && !['signed-out', 'forbidden'].includes(cloud.kind);
  const tone = { synced: 'ok', denied: 'bad', forbidden: 'bad', error: 'bad', unavailable: 'warn', offline: 'warn', pending: 'warn' }[cloud.kind] || 'info';
  return section('Chmura (synchronizacja)',
    h('p', { class: `cloud-status cloud-status--${tone}`, id: 'cloud-status', role: 'status' },
      cloudStatusText(), cloud.lastSync && cloud.kind === 'synced' ? ` o ${TIME.format(cloud.lastSync)}` : ''),
    cloud.detail ? h('p', { class: 'muted', id: 'cloud-detail' }, cloud.detail) : null,
    cloud.user ? h('p', {}, 'Zalogowano jako ', h('strong', {}, cloud.user.email), '.') : h('p', { class: 'muted' }, 'Zaloguj się kontem Google, żeby dane były wspólne na telefonach i komputerze. Bez logowania wszystko działa, ale tylko na tym urządzeniu.'),
    h('div', { class: 'form-actions' },
      signedIn
        ? [
          h('button', { type: 'button', class: 'btn btn--primary', id: 'cloud-sync', onclick: () => cloudActions.syncNow() }, 'Synchronizuj teraz'),
          h('button', { type: 'button', class: 'btn btn--danger-ghost', id: 'cloud-signout', onclick: () => cloudActions.signOut() }, 'Wyloguj')]
        : h('button', { type: 'button', class: 'btn btn--primary', id: 'cloud-signin', onclick: () => cloudActions.signIn() }, 'Zaloguj przez Google')),
    h('p', { class: 'muted' }, 'Zmiany zapisują się najpierw na tym urządzeniu, a do chmury wysyłają się same, gdy jest internet. Jeśli na dwóch urządzeniach zmienicie to samo, zostaje ostatnio wysłana wersja; nic innego nie ginie.'),
    rulesGenerator(ui));
}
