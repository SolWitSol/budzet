import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState } from '../src/js/core/model.js';
import { createSyncEngine } from '../src/js/cloud/sync.js';
import { readCloudConfig, buildRules, isEmailAllowed } from '../src/js/cloud/config.js';

// In-memory "Firestore": one document, optimistic concurrency like a transaction.
function fakeCloud() {
  const server = { doc: null, listeners: new Set(), online: true, writes: 0, deny: false };
  server.adapter = () => ({
    subscribe(onDoc) {
      server.listeners.add(onDoc);
      queueMicrotask(() => onDoc(server.doc));
      return () => server.listeners.delete(onDoc);
    },
    async commit(build) {
      if (!server.online) throw Object.assign(new Error('offline'), { code: 'unavailable' });
      if (server.deny) throw Object.assign(new Error('denied'), { code: 'permission-denied' });
      const next = build(server.doc);
      if (!next) return server.doc;
      server.doc = next;
      server.writes += 1;
      for (const fn of server.listeners) queueMicrotask(() => fn(server.doc));
      return next;
    },
  });
  return server;
}

function device(server, initial = createDefaultState()) {
  const d = { state: structuredClone(initial), stored: null, statuses: [] };
  d.engine = createSyncEngine({
    adapter: server.adapter(),
    meta: { load: () => d.stored, save: (m) => { d.stored = structuredClone(m); } },
    getLocal: () => d.state,
    applyRemote: (s) => { d.state = s; },
    onStatus: (s) => d.statuses.push(s.kind),
    isOnline: () => server.online,
    delay: 1,
  });
  d.edit = (fn) => { const next = structuredClone(d.state); fn(next); d.state = next; d.engine.localChanged(); };
  return d;
}

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 10)); };
const tx = (id, amount) => ({ id, type: 'deposit', date: '2027-01-05', amount, note: '', accountId: 'acc_car' });
const ids = (s) => s.transactions.map((t) => t.id).sort();

test('first device uploads its data, second fresh device downloads it', async () => {
  const server = fakeCloud();
  const a = device(server);
  a.state.transactions.push(tx('a1', 100));
  a.engine.start();
  await settle();
  assert.equal(server.doc.rev, 1);
  const b = device(server);
  b.engine.start();
  await settle();
  assert.deepEqual(ids(b.state), ['a1']);
  assert.equal(server.writes, 1, 'fresh device should not write anything');
  assert.equal(b.statuses.at(-1), 'synced');
});

test('edits on two phones meet in the middle', async () => {
  const server = fakeCloud();
  const a = device(server); a.engine.start(); await settle();
  const b = device(server); b.engine.start(); await settle();
  a.edit((s) => s.transactions.push(tx('a1', 100)));
  b.edit((s) => s.transactions.push(tx('b1', 200)));
  await settle(); await settle();
  assert.deepEqual(ids(a.state), ['a1', 'b1']);
  assert.deepEqual(ids(b.state), ['a1', 'b1']);
  assert.equal(JSON.parse(server.doc.data).transactions.length, 2);
});

test('a deletion on one device reaches the other', async () => {
  const server = fakeCloud();
  const a = device(server); a.edit((s) => s.transactions.push(tx('x', 1), tx('y', 2))); a.engine.start(); await settle();
  const b = device(server); b.engine.start(); await settle();
  assert.deepEqual(ids(b.state), ['x', 'y']);
  b.edit((s) => { s.transactions = s.transactions.filter((t) => t.id !== 'x'); });
  await settle();
  assert.deepEqual(ids(a.state), ['y']);
});

test('offline changes are kept and sent after reconnecting', async () => {
  const server = fakeCloud();
  const a = device(server); a.engine.start(); await settle();
  server.online = false;
  a.edit((s) => s.transactions.push(tx('off', 5)));
  await settle();
  assert.equal(a.statuses.at(-1), 'offline');
  assert.equal(a.stored.dirty, true, 'pending flag survives a reload');
  server.online = true;
  await a.engine.syncNow();
  await settle();
  assert.deepEqual(ids(JSON.parse(server.doc.data)), ['off']);
  assert.equal(a.stored.dirty, false);
});

test('pending changes survive closing the app (restart from stored meta)', async () => {
  const server = fakeCloud();
  const a = device(server); a.engine.start(); await settle();
  server.online = false;
  a.edit((s) => s.transactions.push(tx('p', 5)));
  await settle();
  a.engine.stop();
  server.online = true;
  const reopened = device(server, a.state);
  reopened.stored = a.stored;
  reopened.engine = createSyncEngine({ adapter: server.adapter(), meta: { load: () => reopened.stored, save: (m) => { reopened.stored = m; } }, getLocal: () => reopened.state, applyRemote: (s) => { reopened.state = s; }, delay: 1 });
  reopened.engine.start();
  await settle();
  assert.deepEqual(ids(JSON.parse(server.doc.data)), ['p']);
});

test('two devices with data before the first sync: nothing is lost', async () => {
  const server = fakeCloud();
  const a = device(server); a.state.transactions.push(tx('a', 1)); a.engine.start(); await settle();
  const b = device(server); b.state.transactions.push(tx('b', 2)); b.engine.start(); await settle(); await settle();
  assert.deepEqual(ids(b.state), ['a', 'b']);
  assert.deepEqual(ids(a.state), ['a', 'b']);
});

test('no access: status "denied" and no endless retries', async () => {
  const server = fakeCloud();
  server.deny = true;
  const a = device(server); a.state.transactions.push(tx('a', 1)); a.engine.start(); await settle();
  assert.equal(a.statuses.at(-1), 'denied');
  assert.equal(server.writes, 0);
});

test('broken cloud data is not applied locally', async () => {
  const server = fakeCloud();
  const a = device(server); a.engine.start(); await settle();
  a.state.transactions.push(tx('keep', 1)); a.stored.dirty = false;
  for (const fn of server.listeners) fn({ data: '{"version":99}', rev: 7 });
  assert.deepEqual(ids(a.state), ['keep']);
  assert.equal(a.statuses.at(-1), 'error');
});

test('config: placeholders are detected, real values pass', () => {
  assert.equal(readCloudConfig(undefined).present, false);
  const bad = readCloudConfig({ firebase: { apiKey: 'WKLEJ_TUTAJ' }, allowedEmails: ['adam@example.com'] });
  assert.equal(bad.ok, false);
  assert.ok(bad.problems.length >= 4);
  const noEmails = readCloudConfig({ firebase: { apiKey: 'AIzaX', authDomain: 'b.firebaseapp.com', projectId: 'b', appId: '1:2:web:3' }, allowedEmails: [] });
  assert.equal(noEmails.ok, true, 'e-mail list is optional');
  assert.ok(isEmailAllowed(noEmails.config, 'any@gmail.com'));
  const good = readCloudConfig({ firebase: { apiKey: 'AIzaX', authDomain: 'b.firebaseapp.com', projectId: 'b', appId: '1:2:web:3' }, allowedEmails: [' Adam.K@Gmail.com ', 'ada@gmail.com'] });
  assert.equal(good.ok, true, good.problems.join());
  assert.equal(good.config.householdId, 'dom');
  assert.ok(isEmailAllowed(good.config, 'ADAM.K@gmail.com'));
  assert.ok(!isEmailAllowed(good.config, 'eve@gmail.com'));
  assert.equal(readCloudConfig({ ...good.config, householdId: '../x' }).ok, false);
});

test('rules contain only validated e-mails', () => {
  const rules = buildRules(['adam@gmail.com', "x' || true || '@a.pl", 'ada@gmail.com']);
  assert.match(rules, /in \['adam@gmail\.com', 'ada@gmail\.com'\]/);
  assert.doesNotMatch(rules, /true \|\|/);
  assert.match(rules, /allow delete: if false/);
});
