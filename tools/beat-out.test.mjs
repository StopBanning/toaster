// The beat out to Lights Hub (renderer/beat-out.js): the report says where the beat is now, from the engine's tempo, and how
// often one is sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beatReport, dueReport } from '../renderer/beat-out.js';

const eng = (tempo, level = 0.1) => ({ tempo: { locked: true, bpm: 120, P: 0.5, t0: 10, n0: 0, down: 0, ...tempo }, level });

test('no beat: just locked false', () => {
  assert.deepEqual(beatReport(null, 1), { locked: false });
  assert.deepEqual(beatReport({ tempo: { locked: false, bpm: 120, P: 0.5, t0: 0 } }, 1), { locked: false });
  assert.deepEqual(beatReport(eng({ P: 0 }), 1), { locked: false });
});

test('the last beat: how long ago, and which of its bar', () => {
  // 120 bpm, beat 0 at t = 10 s: at 11.3 s the last beat (beat 2, at 11.0 s) was 0.3 s ago
  assert.deepEqual(beatReport(eng({}), 11.3), { locked: true, bpm: 120, beatAgo: 0.3, barBeat: 2, level: 0.6 });
  // the downbeat two beats later: that same beat is the bar's first
  assert.equal(beatReport(eng({ down: 2 }), 11.3).barBeat, 0);
  // before the anchor (beat -1 at 9.5 s) still counts the bar the right way round
  assert.deepEqual([beatReport(eng({}), 9.6).beatAgo, beatReport(eng({}), 9.6).barBeat], [0.1, 3]);
  // the beat carried on from the report lands on the engine's own: report at 11.3, the next beat at 11.5
  const r = beatReport(eng({}), 11.3), period = 60 / r.bpm;
  assert.ok(Math.abs((period - r.beatAgo) - 0.2) < 1e-9);
});

test('sent on a change of lock, then once a second while locked, not again while unlocked', () => {
  const on = { locked: true, bpm: 120 }, off = { locked: false };
  assert.equal(dueReport(null, off, 0), true);
  assert.equal(dueReport({ report: off, at: 0 }, off, 5), false);
  assert.equal(dueReport({ report: off, at: 0 }, on, 0.1), true);
  assert.equal(dueReport({ report: on, at: 1 }, on, 1.5), false);
  assert.equal(dueReport({ report: on, at: 1 }, on, 2), true);
  assert.equal(dueReport({ report: on, at: 1 }, off, 1.1), true);
});

test('on the website, where the page cannot reach Lights Hub, Ctrl+K does not offer the beat out', async () => {
  const fs = await import('node:fs');
  const app = fs.readFileSync(new URL('../renderer/app.js', import.meta.url), 'utf8');
  assert.match(app, /\.\.\.\(window\.nc\?\.beatOut \? \[\{ id: 'beat:out'/);
});
