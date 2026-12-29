import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as L from '../logic.js';

const S = (w, r, rir = 2, t = 1) => ({ w, r, rir, t });
const session = (id, start, templateId, sets = [S(80, 8)], exId = 'bench-press') =>
  ({ id, templateId, name: 'x', start, end: start, entries: [{ exId, sets }] });

test('default plan has the three days', () => {
  const d = L.defaultData();
  assert.deepEqual(d.templates.map(t => [t.name, t.exerciseIds.length]), [['Back & Chest', 12], ['Shoulders & Arms', 14], ['Legs', 6]]);
  assert.equal(new Set(d.exercises.map(e => e.id)).size, 32);
});

test('numbers accept comma and minus sign', () => {
  assert.equal(L.parseNum('82,5'), 82.5);
  assert.equal(L.parseNum(L.fmt(-10)), -10);
  for (const x of ['', 'abc', '1.2.3', '-']) assert.ok(Number.isNaN(L.parseNum(x)), x);
});

test('last session and pre-filled set', () => {
  const ss = [session('a', 1, 'day-1', [S(70, 8)]), session('b', 9, 'day-1', [S(80, 8), S(75, 9)])];
  const last = L.lastEntry(ss, 'bench-press').sets;
  assert.equal(last[0].w, 80);
  assert.equal(L.lastEntry(ss, 'rdl'), null);
  assert.equal(L.suggestSet([], last).w, 80);
  assert.equal(L.suggestSet([S(80, 8)], last).w, 75);     // same as last time: follow it
  assert.equal(L.suggestSet([S(82.5, 8)], last).w, 82.5); // changed today: keep it
  assert.equal(L.suggestSet([], null).w, null);
});

test('next day rotates within a week and restarts on Monday', () => {
  const t = L.defaultData().templates, at = (d, h = 12) => new Date(2026, 11, d, h).getTime(); // 28 Dec 2026 is a Monday
  assert.equal(L.nextTemplate(t, [], at(28)).id, 'day-1');
  assert.equal(L.nextTemplate(t, [session('a', at(28), 'day-1')], at(30)).id, 'day-2');
  assert.equal(L.nextTemplate(t, [session('a', at(28), 'day-3')], at(30)).id, 'day-1');
  assert.equal(L.nextTemplate(t, [session('a', at(27), 'day-1')], at(28)).id, 'day-1');
  assert.equal(L.nextTemplate([], [], at(28)), null);
});

test('chart numbers', () => {
  assert.equal(L.e1rm(S(100, 1, 0)), 100);
  assert.equal(L.e1rm(S(90, 8, 2)), 120);
  assert.deepEqual(L.niceTicks(80, 100), [80, 85, 90, 95, 100]);
  const flat = L.niceTicks(80, 80);
  assert.ok(flat[0] < 80 && flat.at(-1) > 80);
  const vol = L.metricsFor({ bodyweight: false }).find(m => m.id === 'volume');
  assert.deepEqual(L.series([session('b', 2, 'x', [S(10, 5), S(10, 5)]), session('a', 1, 'x')], 'bench-press', vol).map(p => p.v), [640, 100]);
});

test('backup survives a round trip and bad files are refused', () => {
  const d = { ...L.defaultData(), sessions: [session('a', 5, 'day-1')], active: { ...session('z', 6, 'day-2'), end: null } };
  assert.deepEqual(L.parseBackup(L.toBackup(d, 7)), { ...d, settings: { lastBackup: 7 } });
  const broken = f => { const x = JSON.parse(L.toBackup(d, 7)); f(x); return JSON.stringify(x); };
  for (const text of ['', 'null', '{}', '[]',
    broken(x => { x.version = 2; }), broken(x => { delete x.sessions; }), broken(x => { x.sessions[0] = null; }),
    broken(x => { x.sessions[0].entries[0].sets[0].w = '80'; }), broken(x => { x.sessions[0].entries[0].exId = 'nope'; }),
    broken(x => { x.sessions.push(x.sessions[0]); }),
  ]) assert.throws(() => L.parseBackup(text), /can't be used/);
});

test('backup reminder', () => {
  const now = 100 * L.DAY, d = L.defaultData();
  d.sessions = [1, 2, 3].map(i => session(`s${i}`, now - i * L.DAY, 'day-1'));
  assert.equal(L.needsBackup(d, now), true);
  d.settings.lastBackup = now - 5 * L.DAY;
  assert.equal(L.needsBackup(d, now), false);
  assert.equal(L.needsBackup(d, now + 12 * L.DAY), true);
});

test('every file the offline copy needs exists, and every script is in it', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const files = [...sw.matchAll(/'\.\/([^']+)'/g)].map(m => m[1]);
  for (const f of files) assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), f);
  const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  for (const m of app.matchAll(/from '\.\/([^']+)'/g)) assert.ok(files.includes(m[1]), m[1]);
});
