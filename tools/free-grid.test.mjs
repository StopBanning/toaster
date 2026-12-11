// A song with no beat to lock to (an orchestra, a pad: Grieg's Morning Mood, Musopen's recording, public domain, on the detection bench Dec 10)
// used to write nothing for its whole length: chords, key and bass are read a bar at a time and a bar needs the beat's grid. After 20 s of sound
// with no lock, the engine runs a grid of its own, a window of 3 s for the chord, the bass note and the key (engine.js freeGrid), and writes
// "setcpm(20)  // no steady beat: a chord every 3 s". Measured on that recording: 0 chords before, 23 in 90 s after; the key line "E:major" (it is
// in E major), where it read "?" before. The 109-song bench did not move.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngine } from '../renderer/engine.js';
import { buildLines, resetCodegen } from '../renderer/codegen.js';

globalThis.window = { NC_DEBUG: false };

const fake = (size) => ({ fftSize: size, frequencyBinCount: size / 2, getFloatFrequencyData: (o) => o.fill(-90), getFloatTimeDomainData: (o) => o.fill(0) });
const engine = () => {
  const e = createEngine({ fast: fake(1024), mid: fake(4096), slow: fake(16384), sampleRate: 48000 });
  e.silent = false;
  return e;
};
const NOTES = { E: [4, 8, 11], B: [11, 3, 6], Cm: [1, 4, 8], A: [9, 1, 4] }; // (E, B, C#m, A: the pitch classes of each triad)
// the engine hears one chord per window: its chroma added to the totals every half second
function play(e, seconds, chordAt, t0 = 0) {
  let t = t0;
  for (; t < t0 + seconds; t += 0.5) {
    const name = chordAt(t);
    if (name) for (const pc of NOTES[name]) e.barChroma[pc] += 1; // (the bar's totals only grow: a window is the gain since the last)
    e.barFrames += 1;
    e.freeGrid(t);
  }
  return t;
}
const prog = (t) => ['E', 'B', 'Cm', 'A'][Math.floor(t / 3) % 4];

test('no lock for 20 s of sound: nothing yet; then a chord per 3 s window, in the four slots', () => {
  const e = engine();
  play(e, 19.5, prog);
  assert.equal(e.free.on, false);
  assert.deepEqual(e.slots.filter(Boolean), []);
  play(e, 30, prog, 19.5);
  assert.equal(e.free.on, true);
  assert.ok(e.free.n >= 9 && e.free.n <= 11, `windows: ${e.free.n}`);
  const names = e.slots.map((s) => s?.chord?.name);
  assert.ok(names.every(Boolean), `four chords in the slots: ${names}`);
  assert.ok(names.every((n) => ['E', 'B', 'C#m', 'A'].includes(n)), `chords from what was played: ${names}`);
});

test('a lock, silence, a tapped tempo: the free grid does not run', () => {
  const locked = engine();
  locked.tempo = { ...locked.tempo, locked: true, bpm: 120, P: 0.5 };
  play(locked, 60, prog);
  assert.equal(locked.free.on, false, 'a locked song has real bars');
  const quiet = engine();
  quiet.silent = true;
  play(quiet, 60, prog);
  assert.equal(quiet.free.on, false, 'silence is not sound: no windows');
  const tapped = engine();
  tapped.tempo = { ...tapped.tempo, tapped: true };
  play(tapped, 60, prog);
  assert.equal(tapped.free.on, false);
});

test('silence in the middle pauses the clock: 20 s of sound is 20 s of sound, however it is spread', () => {
  const e = engine();
  play(e, 10, prog);
  e.silent = true; e.freeGrid(10.5); e.freeGrid(100);
  e.silent = false;
  const t = play(e, 8, prog, 100);
  assert.equal(e.free.on, false, `10 s + 8 s of sound is under 20 (${t})`);
  play(e, 6, prog, t);
  assert.equal(e.free.on, true);
});

test('the code says so: setcpm(20), no steady beat; chords and the key written; no drum lines made up', () => {
  const e = engine();
  play(e, 60, prog);
  resetCodegen();
  const lines = buildLines({ ...e, present: () => false, playing: () => false, bar: 0, knobs: { bassLpf: 800, chordLpf: 2000, hhGain: 0.5 } }, { song: null, source: 'file' }, 1);
  const text = (id) => lines[id].map((p) => p.text).join('');
  assert.match(text('tempo'), /^setcpm\(20\)  \/\/ no steady beat: a chord every 3 s$/);
  assert.match(text('chords'), /chord\("</);
  assert.match(text('scale'), /^const scale = "E:major"$/);
  assert.match(text('bd'), /^\/\/ kick/, 'no kick written for a song with no beat');
});

test('a new song starts the free grid over', () => {
  const e = engine();
  play(e, 40, prog);
  assert.equal(e.free.on, true);
  e.reset();
  assert.equal(e.free.on, false);
  assert.equal(e.free.n, 0);
});

test('the first lock gives back what the free windows wrote: the real bars start clean, as they did before the grid', () => {
  const e = engine();
  play(e, 50, prog);
  assert.equal(e.free.on, true);
  assert.ok(e.slots.some(Boolean) && e.key);
  const windows = e.free.n;
  e.tempoFix = null; // (no 3:4 check of a first lock: not what is tested)
  e.lockTo(50, 120, 'tempo lock 120');
  assert.equal(e.free.on, false);
  assert.equal(e.free.done, true);
  assert.deepEqual(e.slots, [null, null, null, null]);
  assert.equal(e.key, null);
  assert.equal(e.keyBars, 0);
  play(e, 60, prog, 50);
  assert.equal(e.free.n, windows, 'no more windows after the lock');
});

test('talking is not music: windows whose chroma names no chord clearly write nothing, and the code stays at "finding the beat"', () => {
  const e = engine();
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let t = 0; t < 90; t += 0.5) {
    for (let pc = 0; pc < 12; pc++) e.barChroma[pc] += rnd() * (rnd() < 0.3 ? 3 : 1); // (formant-shaped noise: no triad stands out)
    e.barFrames += 1;
    e.freeGrid(t);
  }
  assert.equal(e.free.on, true);
  assert.equal(e.free.n, 0, 'no window written');
  assert.deepEqual(e.slots, [null, null, null, null]);
  resetCodegen();
  const lines = buildLines({ ...e, present: () => false, playing: () => false, bar: 0, knobs: { bassLpf: 800, chordLpf: 2000, hhGain: 0.5 } }, { song: null, source: 'file' }, 1);
  assert.match(lines.tempo.map((p) => p.text).join(''), /finding the beat/);
});
