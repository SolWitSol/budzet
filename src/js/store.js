import { saveLocal, writeToHandle } from './storage.js';

// Single source of truth. Every change goes through update(), which persists and re-renders.

let current = null;
let fileHandle = null;
let fileTimer = null;
const listeners = new Set();
export const saveStatus = { kind: 'local', text: 'Zapisano w przeglądarce', at: null };

export function getState() {
  return current;
}

export function initState(state) {
  current = state;
}

export function setFileHandle(handle) {
  fileHandle = handle;
}

export function getFileHandle() {
  return fileHandle;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify(origin) {
  for (const fn of listeners) fn(current, origin);
}

/** Applies `mutator` to a copy of the state, saves it and notifies listeners. */
export function update(mutator) {
  const draft = structuredClone(current);
  mutator(draft);
  replaceState(draft);
}

/** origin 'remote' = change that came from the cloud: keep its savedAt and do not send it back. */
export function replaceState(next, { origin = 'local' } = {}) {
  if (origin !== 'remote') next.savedAt = new Date().toISOString();
  current = next;
  persist();
  notify(origin);
}

function setStatus(kind, text) {
  saveStatus.kind = kind;
  saveStatus.text = text;
  saveStatus.at = new Date();
  document.dispatchEvent(new CustomEvent('savestatus'));
}

function persist() {
  try {
    saveLocal(current);
    if (!fileHandle) setStatus('local', 'Zapisano w przeglądarce');
  } catch {
    setStatus('error', 'Nie udało się zapisać w przeglądarce');
  }
  if (fileHandle) {
    clearTimeout(fileTimer);
    setStatus('pending', 'Zapisywanie do pliku…');
    fileTimer = setTimeout(flushToFile, 400);
  }
}

export async function flushToFile() {
  if (!fileHandle) return;
  try {
    await writeToHandle(fileHandle, current);
    setStatus('file', `Zapisano w pliku ${fileHandle.name}`);
  } catch (err) {
    setStatus('error', `Błąd zapisu pliku (${err.message}). Dane są w przeglądarce.`);
  }
}
