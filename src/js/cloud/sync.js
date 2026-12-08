import { mergeStates } from '../core/merge.js';
import { normalizeState } from '../core/model.js';

// Keeps the local copy and one shared cloud document in step.
// The cloud part is hidden behind `adapter` so the logic can be tested without Firebase:
//   adapter.subscribe(onDoc, onError) -> unsubscribe   (onDoc gets {data, rev} or null)
//   adapter.commit(build) -> Promise<doc>             (build(remoteDoc|null) returns the doc to write, or null for "no change";
//                                                     runs atomically and may be retried; resolves with the doc now in the cloud)
// `meta` persists {base, rev, dirty} between page loads: base = last JSON both sides agreed on.

const RETRY_MS = [3000, 10000, 30000, 60000];

const isBlank = (s) => s.transactions.length === 0 && s.snapshots.length === 0;

export function createSyncEngine({ adapter, meta, getLocal, applyRemote, onStatus = () => {}, isOnline = () => true, delay = 1500, author = '' }) {
  let m = { base: null, rev: 0, dirty: true, ...(meta.load() || {}) };
  let localVersion = 0;
  let pushing = null;
  let again = false;
  let timer = null;
  let unsubscribe = null;
  let failures = 0;
  let running = false;

  const save = () => meta.save(m);
  const status = (kind, detail = '') => onStatus({ kind, detail, dirty: m.dirty });

  const parse = (doc) => normalizeState(JSON.parse(doc.data));

  function schedule(ms = delay) {
    if (!running) return;
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; push(); }, ms);
  }

  function onRemote(doc) {
    if (!running) return;
    if (doc && doc.rev === m.rev && !m.dirty) { status('synced'); return; }
    if (pushing) { again = true; return; }
    if (doc && !m.dirty && doc.rev !== m.rev) {
      try {
        applyRemote(parse(doc));
        m.base = doc.data;
        m.rev = doc.rev;
        save();
        status('synced');
      } catch (err) {
        status('error', `Dane w chmurze są uszkodzone: ${err.message}`);
      }
      return;
    }
    schedule(0); // local changes (or no cloud copy yet) – merge and send
  }

  function onError(err) {
    if (err?.code === 'permission-denied') status('denied', 'Brak dostępu do danych w chmurze. Sprawdź reguły Firestore i listę e-maili.');
    else status(isOnline() ? 'error' : 'offline', err?.message || '');
  }

  async function push() {
    if (!running) return;
    if (pushing) { again = true; return pushing; }
    if (!isOnline()) { status('offline'); return; }
    const startVersion = localVersion;
    const local = getLocal();
    status('syncing');
    pushing = (async () => {
      try {
        let merged = local;
        let text = JSON.stringify(local);
        const doc = await adapter.commit((remote) => {
          const remoteState = remote ? parse(remote) : null;
          if (remoteState && !m.base && isBlank(local)) merged = remoteState; // fresh device: take what is in the cloud
          else {
            merged = mergeStates(m.base ? JSON.parse(m.base) : null, local, remoteState);
            try { merged = normalizeState(merged); } catch { merged = local; } // never write data the app cannot read
          }
          text = JSON.stringify(merged);
          if (remote && remote.data === text) return null;
          return { data: text, rev: (remote?.rev || 0) + 1, savedAt: new Date().toISOString(), savedBy: author };
        });
        failures = 0;
        m.base = text;
        m.rev = doc.rev;
        if (localVersion === startVersion) {
          m.dirty = false;
          if (JSON.stringify(local) !== text) applyRemote(merged);
        }
        save();
        status(m.dirty ? 'pending' : 'synced');
      } catch (err) {
        failures += 1;
        onError(err);
        if (err?.code !== 'permission-denied') schedule(RETRY_MS[Math.min(failures - 1, RETRY_MS.length - 1)]);
      } finally {
        pushing = null;
      }
      if (running && (again || m.dirty) && failures === 0) { again = false; schedule(m.dirty ? delay : 0); }
    })();
    return pushing;
  }

  return {
    start() {
      if (running) return;
      running = true;
      status('syncing');
      unsubscribe = adapter.subscribe(onRemote, onError);
      if (m.dirty) schedule(0);
    },
    stop() {
      running = false;
      clearTimeout(timer);
      unsubscribe?.();
      unsubscribe = null;
    },
    /** Call after every change made on this device. */
    localChanged() {
      localVersion += 1;
      if (!m.dirty) { m.dirty = true; save(); }
      status('pending');
      schedule();
    },
    /** Send now (e.g. after coming back online or when the user taps "Synchronizuj"). */
    syncNow() {
      failures = 0;
      clearTimeout(timer);
      return push();
    },
    /** Forget the shared base, so the next sync merges both copies without deleting anything. */
    reset() {
      m = { base: null, rev: 0, dirty: true };
      save();
    },
    get pendingChanges() { return m.dirty; },
    whenIdle: () => pushing || Promise.resolve(),
  };
}
