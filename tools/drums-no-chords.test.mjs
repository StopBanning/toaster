// A drums-only file gets no chords and no key (HN dimatura, Dec 10: "sweet_dreams_drums.mp3" came back with a chord progression).
// A drum machine's kicks and toms are pitched, but they are notes that stop: the engine's pitch reading finds a tonal peak in 40 to 60 % of a
// bar's readings, where real music has one in 90 % or more (engine.js MIN_COVER). This test runs the engine's own pitch() and harmonyBar() on
// audio made here (a real FFT of it stands in for the browser's analyser): a synthetic drum machine at 120 bpm in three tunings, and, for the other
// side, a sustained chord progression, which must still be named. Measured with the same harness on 18 real drum stems and two samples of real songs (24 and 34) (not run
// here: the audio is not in the repo): no song lost a chord. Not measured: the 131-run bench (needs Electron, which was not available that night),
// and no real drums-only file was on disk (the stems are separated from songs, with melody leaking through; the gate left those alone).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngine } from '../renderer/engine.js';

globalThis.window = { NC_DEBUG: false };
const SR = 48000, N = 16384, HOP = Math.round(0.1 * SR);

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}
const win = Float32Array.from({ length: N }, (_, i) => { const x = (2 * Math.PI * i) / N; return 0.42 - 0.5 * Math.cos(x) + 0.08 * Math.cos(2 * x); }); // (Blackman, as the browser's)

// The engine on a clip: a bar of 2 s (120 bpm, locked by hand: the beat tracker is not what this tests); returns the engine and the chord of each bar.
function listen(samples) {
  const spec = new Float32Array(N / 2);
  const slow = { fftSize: N, frequencyBinCount: N / 2, getFloatFrequencyData: (o) => { for (let k = 0; k < N / 2; k++) o[k] = 20 * Math.log10(Math.max(spec[k], 1e-9)); }, getFloatTimeDomainData: (o) => o.fill(0) };
  const fake = (size) => ({ fftSize: size, frequencyBinCount: size / 2, getFloatFrequencyData: (o) => o.fill(-90), getFloatTimeDomainData: (o) => o.fill(0) });
  const e = createEngine({ fast: fake(1024), mid: fake(4096), slow, sampleRate: SR });
  e.silent = false;
  e.tempo = { ...e.tempo, locked: true, bpm: 120, shown: 120, P: 0.5, t0: 0, n0: 0, down: 0 };
  const re = new Float64Array(N), im = new Float64Array(N), chords = [];
  let bar = 0;
  for (let at = N; at <= samples.length; at += HOP) {
    for (let i = 0; i < N; i++) { re[i] = samples[at - N + i] * win[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k < N / 2; k++) spec[k] = Math.hypot(re[k], im[k]) / N;
    const t = at / SR;
    e.pitch(t);
    if (t >= (bar + 1) * 2) { e.harmonyBar(bar); chords.push(e.slots[bar % 4]?.chord?.name ?? null); bar++; }
  }
  return { e, chords };
}

// A drum machine: kick (a sine sweeping down from 2.6x its pitch), snare (a tone and noise), hats (high-passed noise), and a tom fill every fourth bar.
function drums(seconds, { kickHz = 55, tomHz = [110, 82, 65], snareHz = 190 } = {}) {
  const out = new Float32Array(SR * seconds);
  let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2147483648) - 1;
  const add = (t, len, fn) => { const s = Math.round(t * SR); for (let i = 0; i < len * SR && s + i < out.length; i++) out[s + i] += fn(i / SR); };
  const sine = (t, len, hz, sweep, amp, decay) => { let ph = 0; add(t, len, (x) => { ph += 2 * Math.PI * (hz + sweep * Math.exp(-x * 40)) / SR; return amp * Math.sin(ph) * Math.exp(-x * decay); }); };
  const beat = 0.5;
  for (let b = 0; b < Math.floor(seconds / 2); b++) {
    const t0 = b * 2;
    for (let i = 0; i < 4; i++) sine(t0 + i * beat, 0.35, kickHz, kickHz * 1.6, 0.9, 9);
    for (const i of [1, 3]) { sine(t0 + i * beat, 0.25, snareHz, 0, 0.45, 25); add(t0 + i * beat, 0.25, (x) => 0.5 * rnd() * Math.exp(-x * 18)); }
    for (let i = 0; i < 8; i++) { let prev = 0; add(t0 + i * beat / 2, 0.06, (x) => { const n = rnd(), h = n - prev; prev = n; return 0.22 * h * Math.exp(-x * 70); }); }
    if (b % 4 === 3) [[3, 0], [3.5, 1], [3.75, 2]].forEach(([i, k]) => sine(t0 + i * beat, 0.4, tomHz[k], 40, 0.7, 8));
  }
  return out;
}
// Chords that ring: a triad of notes with four overtones each, A minor, F, C, G, a bar each.
function progression(seconds) {
  const out = new Float32Array(SR * seconds), midi = { Am: [57, 60, 64], F: [53, 57, 60], C: [48, 52, 55], G: [55, 59, 62] }, order = ['Am', 'F', 'C', 'G'];
  for (let i = 0; i < out.length; i++) {
    const t = i / SR, notes = [...midi[order[Math.floor(t / 2) % 4]], midi[order[Math.floor(t / 2) % 4]][0] - 12];
    let v = 0;
    for (const m of notes) { const f = 440 * 2 ** ((m - 69) / 12); for (let h = 1; h <= 4; h++) v += Math.sin(2 * Math.PI * f * h * t) / h; }
    out[i] = 0.08 * v;
  }
  return out;
}

for (const [name, opt] of [['kick at A1', {}], ['kick at G1', { kickHz: 49 }], ['kick at C2, toms C D E', { kickHz: 65.4, tomHz: [130.8, 146.8, 164.8] }]]) {
  test(`a drums-only clip (${name}) gets no chord and no key`, () => {
    const { e, chords } = listen(drums(40, opt));
    assert.ok(chords.length >= 17, `bars: ${chords.length}`);
    assert.deepEqual(chords.filter(Boolean), [], 'a chord was written for the drums');
    assert.equal(e.key, null, 'a key was written for the drums');
    assert.equal(e.lastChord, null);
  });
}

test('a chord progression that rings still gets its chords and a key', () => {
  const { e, chords } = listen(progression(40));
  const named = chords.filter(Boolean);
  assert.ok(named.length >= chords.length - 2, `chords: ${chords.join(' ')}`);
  assert.ok(e.key, 'no key');
});
