import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDefaultState, normalizeState } from '../src/js/core/model.js';
import { iconKeyFor, isIconKey, iconChoices, iconSvg } from '../src/js/ui/iconset.js';
import { cleanSvg, buildIcons } from '../tools/import-icons.mjs';

const clone = (x) => JSON.parse(JSON.stringify(x));

test('every default account has an icon and every icon is single-colour (currentColor, no hardcoded fill)', () => {
  const s = createDefaultState();
  for (const a of s.accounts) assert.ok(isIconKey(iconKeyFor(a)), a.id);
  assert.equal(iconKeyFor({ id: 'acc_car' }), 'car');
  assert.equal(iconKeyFor({ id: 'whatever' }), 'wallet');
  for (const [key] of iconChoices()) {
    const svg = iconSvg(key);
    assert.match(svg, /currentColor/, key);
    assert.doesNotMatch(svg, /#[0-9a-f]{3,6}|rgb\(/i, key);
  }
});

test('an own choice wins, an unknown key falls back to the default', () => {
  assert.equal(iconKeyFor({ id: 'acc_car', icon: 'heart' }), 'heart');
  assert.equal(iconKeyFor({ id: 'acc_car', icon: 'nie-ma-takiej' }), 'car');
});

test('the icon is stored only when it is a safe key, and old data (version 4) still loads', () => {
  const s = createDefaultState();
  s.accounts[0].icon = 'heart';
  s.accounts[1].icon = '<script>';
  const n = normalizeState(clone(s));
  assert.equal(n.accounts[0].icon, 'heart');
  assert.equal('icon' in n.accounts[1], false);
  const old = clone(createDefaultState());
  old.version = 4;
  assert.equal(normalizeState(old).version, 9);
});

test('SVG import: colours become currentColor, scripts and images are refused', () => {
  const ok = cleanSvg('<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><title>x</title><path d="M1 1h4" fill="#ff0000" stroke="none"/><circle cx="5" cy="5" r="2" fill="none" stroke="#000" onclick="alert(1)"/></svg>');
  assert.match(ok, /^<svg viewBox="0 0 48 48"/);
  assert.doesNotMatch(ok, /#ff0000|#000|onclick|xmlns/);
  assert.match(ok, /fill="currentColor"/);
  assert.throws(() => cleanSvg('<svg viewBox="0 0 1 1"><script>x</script></svg>'), /script/);
  assert.throws(() => cleanSvg('<svg viewBox="0 0 1 1"><image href="a.png"/></svg>'), /image/);
  assert.throws(() => cleanSvg('<svg viewBox="0 0 1 1"><path d="M0 0" fill="url(#g)"/></svg>'), /gradient/);
  assert.throws(() => cleanSvg('<svg><path d="M0 0"/></svg>'), /viewBox/);
});

test('import takes the file name as the icon name and an account with that name gets it automatically', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ico-'));
  writeFileSync(join(dir, 'Żółw.svg'), '<svg viewBox="0 0 24 24"><path d="M2 2h20"/></svg>');
  writeFileSync(join(dir, 'zepsute.svg'), '<svg viewBox="0 0 24 24"><text>a</text></svg>');
  const { icons, problems } = buildIcons(dir);
  assert.deepEqual(Object.keys(icons), ['zolw']);
  assert.equal(icons.zolw.label, 'Żółw');
  assert.equal(problems.length, 1);
});

test('own icons: pairs for rotating and free-funds accounts, Adam ING gets only its own icon, names match files', async () => {
  const { iconKeysFor: keys } = await import('../src/js/ui/iconset.js');
  assert.deepEqual(keys({ id: '@rot_adam', name: 'Rotacyjne Adam' }), ['rotacyjne', 'adam']);
  assert.deepEqual(keys({ id: 'acc_free_ada', name: 'Wolne środki Ada' }), ['wolne-srodki', 'ada']);
  assert.deepEqual(keys({ id: '@ing', name: 'Adam ING' }), ['adam-ing']);
  assert.deepEqual(keys({ id: '@savings', name: 'Oszczędności (OKO Adam)' }), ['oszczednosci-adam-oko']);
  assert.deepEqual(keys({ id: 'acc_food', name: 'Jedzenie' }), ['jedzenie-agd']);
  assert.deepEqual(keys({ id: 'cat_outside', name: 'Poza budżetem' }), ['poza-budzetem']);
  assert.deepEqual(keys({ id: 'x1', name: 'Zdrowie' }), ['zdrowie']);
  assert.deepEqual(keys({ id: 'person_Ada', name: 'Ada' }), ['przychod', 'ada']);
  assert.deepEqual(keys({ id: 'person_Adam', name: 'Adam' }), ['przychod', 'adam']);
  assert.deepEqual(keys({ id: 'acc_car', name: 'Auto', icon: 'heart' }), ['heart']);
  const s = createDefaultState();
  for (const a of s.accounts) for (const k of keys(a)) assert.ok(isIconKey(k), `${a.name}: ${k}`);
});

test('SVG Repo exports (xml header, DOCTYPE, <style> classes, #000, big viewBox) become clean currentColor icons', () => {
  const svg = cleanSvg('<?xml version="1.0"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd">\n<!-- Uploaded to: SVG Repo -->\n<svg fill="#000000" width="800px" height="800px" viewBox="0 0 122 122" xml:space="preserve"><style type="text/css">.st0{fill:#000000;}</style><g><polygon class="st0" points="0,0 1,1 2,0"/></g></svg>');
  assert.doesNotMatch(svg, /#000|st0|DOCTYPE|xml|800px|style/);
  assert.match(svg, /viewBox="0 0 122 122"/);
  assert.match(svg, /fill="currentColor"/);
});

test('categories can have an icon too (safe key only) and old data without it still loads', () => {
  const s = createDefaultState();
  s.categories[0].icon = 'heart';
  s.categories[1].icon = '../x';
  const n = normalizeState(clone(s));
  assert.equal(n.categories[0].icon, 'heart');
  assert.equal('icon' in n.categories[1], false);
  assert.equal(iconKeyFor({ ...n.categories[0] }), 'heart');
});
