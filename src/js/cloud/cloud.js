import { readCloudConfig, isEmailAllowed } from './config.js';
import { createSyncEngine } from './sync.js';
import { loadFirebase } from './firebase.js';
import { getState, replaceState, subscribe } from '../store.js';

// Glue between the app, Firebase and the sync engine. Present only in the online version (config.js).

const META_KEY = 'budzet-domowy:sync';

const STATUS_TEXT = {
  off: 'Tylko na tym urządzeniu',
  loading: 'Łączenie z chmurą…',
  'signed-out': 'Nie zalogowano – dane tylko na tym urządzeniu',
  syncing: 'Synchronizacja…',
  pending: 'Zmiany czekają na wysłanie',
  synced: 'Zsynchronizowano',
  offline: 'Offline – zmiany wyślą się później',
  error: 'Błąd synchronizacji – spróbuję ponownie',
  denied: 'Brak dostępu do chmury',
  forbidden: 'To konto Google nie ma dostępu',
  unavailable: 'Nie udało się połączyć z chmurą',
};

export const cloud = {
  info: readCloudConfig(typeof window !== 'undefined' ? window.BUDZET_CONFIG : undefined),
  kind: 'off',
  detail: '',
  user: null,
  lastSync: null,
};

let fb = null;
let engine = null;
let changed = () => {};

const metaStore = (householdId) => ({
  load() {
    try {
      const m = JSON.parse(localStorage.getItem(META_KEY) || 'null');
      return m && m.householdId === householdId ? m : null;
    } catch { return null; }
  },
  save(m) { localStorage.setItem(META_KEY, JSON.stringify({ ...m, householdId })); },
});

function setStatus(kind, detail = '') {
  cloud.kind = kind;
  cloud.detail = detail;
  if (kind === 'synced') cloud.lastSync = new Date();
  changed();
}

export const cloudStatusText = () => STATUS_TEXT[cloud.kind] || '';
export const cloudEnabled = () => cloud.info.present;

function startEngine(user) {
  engine?.stop();
  engine = createSyncEngine({
    adapter: fb.adapter,
    meta: metaStore(cloud.info.config.householdId),
    getLocal: getState,
    applyRemote: (s) => replaceState(s, { origin: 'remote' }),
    onStatus: ({ kind, detail }) => setStatus(kind, detail),
    isOnline: () => navigator.onLine !== false,
    author: user.email,
  });
  engine.start();
}

async function connect() {
  if (fb) return;
  setStatus('loading');
  try {
    fb = await loadFirebase(cloud.info.config);
  } catch (err) {
    fb = null;
    setStatus('unavailable', navigator.onLine === false ? 'Brak internetu. Aplikacja działa na danych z tego urządzenia.' : String(err?.message || err));
    return;
  }
  fb.onUser(async (user) => {
    cloud.user = user;
    if (!user) { engine?.stop(); engine = null; setStatus('signed-out'); return; }
    if (!isEmailAllowed(cloud.info.config, user.email)) {
      engine?.stop(); engine = null;
      setStatus('forbidden', `Konto ${user.email} nie jest na liście allowedEmails w config.js.`);
      return;
    }
    startEngine(user);
  });
}

export function initCloud({ onChange }) {
  changed = onChange;
  if (!cloud.info.present) return;
  if (!cloud.info.ok) { setStatus('off'); return; }
  subscribe((_state, origin) => { if (origin !== 'remote') engine?.localChanged(); });
  window.addEventListener('online', () => { if (!fb) connect(); else engine?.syncNow(); });
  window.addEventListener('offline', () => setStatus('offline'));
  connect();
}

export const cloudActions = {
  async signIn() {
    if (!fb) await connect();
    if (!fb) return;
    try {
      await fb.signIn();
    } catch (err) {
      if (err?.code !== 'auth/popup-closed-by-user') setStatus('signed-out', `Nie udało się zalogować (${err?.code || err?.message}).`);
    }
  },
  async signOut() {
    engine?.stop();
    engine = null;
    await fb?.signOut();
  },
  syncNow: () => engine?.syncNow(),
  /** Merge both copies again without deleting anything (use after a problem). */
  resync() { engine?.reset(); return engine?.syncNow(); },
};
