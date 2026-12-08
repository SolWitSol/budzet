import { normalizeState } from './core/model.js';
import { todayISO } from './core/dates.js';

// Persistence: always mirrored to localStorage; optionally to a JSON file chosen by the user
// (File System Access API, Chrome/Edge). The file handle is remembered in IndexedDB.

const LS_KEY = 'budzet-domowy:v1';
const LS_BROKEN_KEY = 'budzet-domowy:broken-backup';
const IDB_NAME = 'budzet-domowy';
const IDB_STORE = 'handles';

export const supportsFileAccess = () => typeof window !== 'undefined' && 'showSaveFilePicker' in window && 'indexedDB' in window;

export function loadLocal() {
  const raw = localStorage.getItem(LS_KEY);
  if (!raw) return { state: null };
  try {
    return { state: normalizeState(JSON.parse(raw)) };
  } catch (err) {
    // Keep the unreadable copy so nothing is lost silently.
    localStorage.setItem(LS_BROKEN_KEY, raw);
    return { state: null, error: `Nie udało się odczytać danych z przeglądarki (${err.message}). Kopia została zachowana.` };
  }
}

export function saveLocal(state) {
  localStorage.setItem(LS_KEY, JSON.stringify(state));
}

export function serialize(state) {
  return JSON.stringify(state, null, 2);
}

export function parseFileText(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('To nie jest prawidłowy plik JSON.');
  }
  return normalizeState(data);
}

// ---------- IndexedDB (stores the file handle only) ----------

function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction(IDB_STORE, mode);
      const r = fn(tx.objectStore(IDB_STORE));
      tx.oncomplete = () => resolve(r?.result);
      tx.onerror = () => reject(tx.error);
    };
  });
}

const getStoredHandle = () => idb('readonly', (s) => s.get('file')).catch(() => null);
const storeHandle = (handle) => idb('readwrite', (s) => s.put(handle, 'file'));
export const forgetHandle = () => idb('readwrite', (s) => s.delete('file')).catch(() => null);

// ---------- file operations ----------

const PICKER_TYPES = [{ description: 'Dane budżetu (JSON)', accept: { 'application/json': ['.json'] } }];

export async function writeToHandle(handle, state) {
  const writable = await handle.createWritable();
  await writable.write(serialize(state));
  await writable.close();
}

export async function readFromHandle(handle) {
  const file = await handle.getFile();
  const text = await file.text();
  if (!text.trim()) return null; // freshly created empty file
  return parseFileText(text);
}

/** Creates a new data file and writes the current state into it. */
export async function createDataFile(state) {
  const handle = await window.showSaveFilePicker({ suggestedName: 'budzet-domowy.json', types: PICKER_TYPES });
  await writeToHandle(handle, state);
  await storeHandle(handle);
  return handle;
}

/** Opens an existing data file and returns { handle, state }. */
export async function openDataFile() {
  const [handle] = await window.showOpenFilePicker({ types: PICKER_TYPES, multiple: false });
  const state = await readFromHandle(handle);
  await storeHandle(handle);
  return { handle, state };
}

/** Returns { handle, permission } for the remembered file, or null. */
export async function restoreHandle() {
  if (!supportsFileAccess()) return null;
  const handle = await getStoredHandle();
  if (!handle) return null;
  const permission = await handle.queryPermission({ mode: 'readwrite' });
  return { handle, permission };
}

/** Must run inside a user gesture (click). */
export async function requestHandlePermission(handle) {
  return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
}

/** Newer of two states by savedAt; ties prefer the file (source of truth). */
export function pickNewer(fileState, localState) {
  if (!fileState) return { state: localState, from: 'local' };
  if (!localState) return { state: fileState, from: 'file' };
  return (localState.savedAt || '') > (fileState.savedAt || '') ? { state: localState, from: 'local' } : { state: fileState, from: 'file' };
}

export function downloadBackup(state) {
  const blob = new Blob([serialize(state)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `budzet-kopia-${todayISO()}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
