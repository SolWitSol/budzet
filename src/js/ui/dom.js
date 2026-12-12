// Minimal DOM helpers. User text is always inserted as text nodes or escaped, never as raw HTML.

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

/**
 * h('button', { class: 'btn', onclick: fn, disabled: true }, 'Tekst', childNode)
 * Attributes with value false/null/undefined are skipped. `html` inserts trusted markup (only used for SVG we generate).
 */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === false || value === null || value === undefined) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key === 'html') el.innerHTML = value;
    else if (key === 'value') el.value = value;
    else if (key === 'checked') el.checked = Boolean(value);
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

/** Labeled form field with an optional hint and error slot linked via aria-describedby. */
export function field({ label, id, input, hint, error }) {
  const hintId = hint ? `${id}-hint` : null;
  const errId = `${id}-err`;
  input.id = id;
  const describedBy = [hintId, errId].filter(Boolean).join(' ');
  input.setAttribute('aria-describedby', describedBy);
  if (error) input.setAttribute('aria-invalid', 'true');
  return h('div', { class: 'field' },
    h('label', { for: id }, label),
    input,
    hint ? h('p', { class: 'field__hint', id: hintId }, hint) : null,
    h('p', { class: 'field__error', id: errId, role: error ? 'alert' : null }, error || ''));
}

export function select(options, value, attrs = {}) {
  return h('select', attrs, options.map(([v, label]) => h('option', { value: v, selected: v === value }, label)));
}

let toastTimer = null;
/** Short status message in a polite live region. `action` = { label, onclick } adds a button (e.g. "Cofnij"). */
export function toast(message, kind = 'info', action = null) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.replaceChildren(...[h('span', {}, message), action ? h('button', { type: 'button', class: 'toast__action', onclick: () => { el.classList.remove('is-visible'); action.onclick(); } }, action.label) : null].filter(Boolean));
  el.className = `toast toast--${kind} is-visible`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-visible'), action || message.length > 60 ? 7000 : 4000);
}

/**
 * Modal window. `build(close)` returns the content. `sheet: true` = slides up from the bottom on phones.
 * Closes with Esc, the ✕ button or a click on the backdrop. Returns close().
 */
export function openDialog({ title, build, sheet = false, id = null, onClose = null }) {
  const dlg = h('dialog', { class: `dialog${sheet ? ' dialog--sheet' : ''}`, id, 'aria-label': title });
  const close = () => { if (dlg.open) dlg.close(); };
  dlg.append(
    h('div', { class: 'dialog__head' }, h('h2', { class: 'dialog__title' }, title), h('button', { type: 'button', class: 'btn btn--icon dialog__close', 'aria-label': 'Zamknij', onclick: close }, '✕')),
    h('div', { class: 'dialog__body' }, build(close)));
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  dlg.addEventListener('close', () => { dlg.remove(); if (onClose) onClose(); });
  document.body.append(dlg);
  dlg.showModal();
  return close;
}

/** Native confirm dialog replacement built on <dialog>, resolves to true/false. */
export function confirmDialog(message, confirmLabel = 'Usuń', tone = 'danger') {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'dialog', 'aria-labelledby': 'dlg-msg' },
      h('p', { id: 'dlg-msg' }, message),
      h('div', { class: 'dialog__actions' },
        h('button', { class: 'btn', type: 'button', onclick: () => close(false) }, 'Anuluj'),
        h('button', { class: `btn btn--${tone}`, type: 'button', onclick: () => close(true) }, confirmLabel)));
    function close(result) {
      dlg.close();
      dlg.remove();
      resolve(result);
    }
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(false); });
    document.body.append(dlg);
    dlg.showModal();
  });
}
