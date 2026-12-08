import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickNewer, parseFileText, serialize } from '../src/js/storage.js';
import { createDefaultState } from '../src/js/core/model.js';

test('pickNewer keeps the most recently saved copy (file wins ties)', () => {
  const a = { ...createDefaultState(), savedAt: '2026-12-01T10:00:00.000Z' };
  const b = { ...createDefaultState(), savedAt: '2026-12-02T10:00:00.000Z' };
  assert.equal(pickNewer(a, b).from, 'local');
  assert.equal(pickNewer(b, a).from, 'file');
  assert.equal(pickNewer(a, { ...a }).from, 'file');
  assert.equal(pickNewer(null, a).from, 'local');
  assert.equal(pickNewer(a, null).from, 'file');
});

test('file text round trip and invalid JSON message', () => {
  const s = createDefaultState();
  assert.deepEqual(parseFileText(serialize(s)).accounts, s.accounts);
  assert.throws(() => parseFileText('{nie json'), /prawidłowy plik JSON/);
});
