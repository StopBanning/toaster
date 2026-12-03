// The drums of Around the World, Nov 27 (backlog/big-brother/2026-11-27-atw-rebuild.md, fixes 1 and 2), on made-up parts whose answers are known:
//   1. a hat or an open hat sitting in a kick's tail is cut from where it starts, not from where the kick's tail was already over a third of the window's
//      peak (30 ms early: the cut began with the kick's tail, and the tail played again on every off-beat);
//   2. each hit has a level: a kick far under the kick's usual (the bass leaking into the drums part) is left out, a hat under 60% of its usual goes on a
//      quieter line of its own, and a sound that is near silence is not a sound.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rebuild, render, program, readDrums, findGrid, attack, ownStart } from '../renderer/rebuild.js';

const SR = 22050;
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 1073741824) - 1;
const kick = (tau, n = Math.round(0.5 * SR)) => Float32Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-i / 400)) * i / SR) * Math.exp(-i / (tau * SR)));
const hat = (tau = 0.03, n = Math.round(0.2 * SR)) => { const y = Float32Array.from({ length: n }, () => rnd()); for (let i = n - 1; i > 0; i--) y[i] -= y[i - 1]; return y.map((v, i) => v * Math.exp(-i / (tau * SR))); };
const put = (out, x, t, g = 1) => { const a = Math.round(t * SR); for (let i = 0; i < x.length && a + i < out.length; i++) if (a + i >= 0) out[a + i] += x[i] * g; };
const BPM = 120, STEP = 0.125, O = 0.3, BARS = 12;
const quiet = (n) => new Float32Array(n);
// where a sound's own start is in its file (ms): over about 3 kHz (the second difference), 1 ms smoothing, the first point over a third of the peak of its first 50 ms
function hfStart(x) {
  const y = new Float64Array(x.length); for (let i = 2; i < x.length; i++) y[i] = Math.abs(x[i] - 2 * x[i - 1] + x[i - 2]);
  const w = Math.round(0.001 * SR), e = new Float64Array(x.length); let s = 0; for (let i = 0; i < x.length; i++) { s += y[i]; if (i >= w) s -= y[i - w]; e[i] = s / w; }
  const L = Math.min(x.length, Math.round(0.05 * SR)); let mx = 0; for (let i = 0; i < L; i++) mx = Math.max(mx, e[i]);
  for (let i = 0; i < L; i++) if (e[i] > mx / 3) return (i - w / 2) / SR * 1000;
  return null;
}

// kick on 1 and 3, a quiet open hat on the 16th after each (125 ms after the kick: the kick's tail is still over a third of what the hat's window peaks at).
// At 0.4 of the kick the old rule cut it about 35 ms early; at 0.7 (what this was until Nov 28) the old rule already found its start, so the test
// passed with fix 1 taken out (Big Brother's sweep of 0.5.12, finding 4).
function hatInTail(g = 0.4) {
  seed = 7;   // (its own noise every call: a test added before it must not move its clusters and names)
  const out = new Float32Array(Math.round((O + BARS * 2 + 1) * SR));
  for (let b = 0; b < BARS; b++) for (const s of [0, 8]) { const t = O + (b * 16 + s) * STEP; put(out, kick(0.05), t); put(out, hat(0.03), t + STEP, g); }
  return out;
}

test('1. a hat in a kick\'s tail: the cut sound starts where the hat does (it began with the kick\'s tail, 30 ms early), and its feel is the hat\'s own', () => {
  const d = hatInTail(), g = findGrid(d, SR, { bpm: BPM, origin: O }), r = readDrums(d, SR, g, { groups: 2 });
  assert.equal(Object.keys(r.sounds).length, 2);
  const names = Object.keys(r.sounds), hatName = names.find((k) => !k.startsWith('kick'));
  assert.ok(hatName, `a hat group among ${names}`);
  const start = hfStart(r.sounds[hatName]);
  assert.ok(start !== null && start < 3, `the hat's cut starts ${start} ms before its own start (the old rule: about 30 ms)`);
  assert.ok(Math.abs(r.feel[hatName] * 1000) < 5, `its feel ${(r.feel[hatName] * 1000).toFixed(1)} ms: the hat is on the step`);
});

test('1. the start measured over a few kHz: a hat 30 ms into a kick\'s tail is found; a clean hit keeps the answer it always had', () => {
  const d = hatInTail(), T = O + STEP;   // the first hat, 125 ms after the first kick
  const found = attack(d, SR, T + 0.004, { hf: true });
  assert.ok(Math.abs(found - T) < 0.003, `the hat starts at ${T}, found ${found}`);
  const lone = new Float32Array(SR); put(lone, kick(0.08), 0.3);
  assert.ok(Math.abs(attack(lone, SR, 0.31) - 0.3) < 0.004, 'a kick alone');
});

// kick on every beat, a ghost kick at 38% on the 16th before the next bar's first beat in some bars (what the bass leaks into the drums part), hats on the 8ths at
// 0.5 with every other off-beat one at 0.2 (a soft hat), a near-silent tone burst (peak 0.005 against the kick's 1) on step 7
function ghosts() {
  const out = new Float32Array(Math.round((O + BARS * 2 + 1) * SR)), tone = Float32Array.from({ length: Math.round(0.1 * SR) }, (_, i) => Math.sin(2 * Math.PI * 300 * i / SR) * Math.exp(-i / (0.03 * SR)));
  for (let b = 0; b < BARS; b++) for (let s = 0; s < 16; s++) {
    const t = O + (b * 16 + s) * STEP;
    if (s % 4 === 0) put(out, kick(0.08), t);
    if (s === 13 && b % 3 === 1) put(out, kick(0.08), t, 0.38);
    if (s % 2 === 0 && s % 4 !== 0 || s === 4 || s === 12) put(out, hat(0.012, Math.round(0.06 * SR)), t + 0.001, s % 8 === 2 ? 0.2 : 0.5);
    if (s === 7 && b % 2 === 0) put(out, tone, t, 0.005);
  }
  return out;
}
test('2. each hit has a level: the ghost kicks are left out, the soft hats go on a quieter level, the near-silent sound goes', () => {
  const d = ghosts(), g = findGrid(d, SR, { bpm: BPM, origin: O }), r = readDrums(d, SR, g, { groups: 3 }), first = Math.round((O - g.origin) / STEP);
  const names = Object.keys(r.sounds), inBar = (s) => ((s - first) % 16 + 16) % 16;
  const all = names.flatMap((k) => r.steps[k].map((s) => [k, inBar(s)]));
  assert.ok(!all.some(([, s]) => s === 13), `no hit on step 13 (the ghost kicks, 38% of a kick): ${JSON.stringify(all.filter(([, s]) => s === 13))}`);
  assert.ok(Object.values(r.dropped).some((n) => typeof n === 'number' && n >= 3), `the ghosts were counted as left out: ${JSON.stringify(r.dropped)}`);
  assert.ok(all.filter(([, s]) => s % 4 === 0).length >= 40, 'the real kicks stay');
  const lv = names.flatMap((k) => [...(r.level[k]?.values() || [])]);
  assert.ok(lv.length >= 1 && lv.every((v) => v > 0.15 && v < 0.85), `a soft hit is at its own level, the rest at full: ${lv}`);   // (the clustering may well give the soft hats a group of their own; what is left in a group under 60% of its usual is soft)
  assert.ok(names.every((k) => { let m = 0; for (const v of r.sounds[k]) m = Math.max(m, Math.abs(v)); return m > 0.03; }), `no near-silent sound is left: ${names}`);
  assert.ok(!all.some(([, s]) => s === 7), `the near-silent tone (step 7, peak 0.005) is not in the song: ${JSON.stringify(r.dropped)}`);
});

test('2. the program writes the soft hats on a line of their own at their own gain, and the audio plays them at that level', () => {
  const d = hatInTail(0.7), parts = { drums: d, bass: quiet(d.length), other: quiet(d.length), vocals: quiet(d.length) };
  const r = rebuild(parts, SR, { bpm: BPM, origin: O, from: O, bars: 4 });
  const hatName = Object.keys(r.drums.sounds).find((k) => !k.startsWith('kick')), hats = r.events.filter((e) => e.part === 'drums' && e.sound === hatName);
  assert.ok(hats.length >= 6, `${hats.length} hat events`);
  const before = render(r, parts, SR);
  hats.slice(0, 3).forEach((e) => { e.level = 0.5; });   // (the first bar's hats are soft)
  const audio = render(r, parts, SR), { code } = program(r, audio.gain);
  const lines = code.split('\n').filter((l) => l.includes(`s("${hatName}")`)), gains = lines.map((l) => +l.match(/\.gain\(([\d.]+)\)/)[1]);
  assert.equal(lines.length, 2, `a main line and a soft line:\n${lines.join('\n')}`);
  assert.ok(Math.abs(Math.max(...gains) - audio.gain.drums) < 1e-9 && Math.abs(Math.min(...gains) - Math.round(audio.gain.drums * 50) / 100) < 0.011, `the soft line at half the drums' gain: ${gains} (drums ${audio.gain.drums})`);
  let peak = (x) => { let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); return m; };
  assert.ok(audio.parts.drums.length === before.parts.drums.length && peak(audio.parts.drums) <= peak(before.parts.drums) + 1e-6, 'a soft hit plays softer, never louder');
});

test('2. render() plays a soft hit at its level: the hits marked soft come out at that level, the others as they were', () => {
  // a made-up result (no clustering): one hat sound on every other step of two bars, the first three at half and one at 0.3
  const x = hat(0.02, Math.round(0.1 * SR)), N = Math.round(2 * 16 * STEP * SR * 2), levels = [0.5, 0.5, 0.5, 1, 0.3, 1, 1, 1];
  const events = levels.map((level, n) => ({ part: 'drums', sound: 'hat', step: n * 4 + 2, shift: 0, level }));
  const rr = { grid, first: 0, count: 2, drums: { sounds: { hat: x } }, bass: { sample: null }, voice: { sounds: [] }, keys: { sounds: [], half: 8 * STEP }, events };
  const parts = { drums: new Float32Array(N), bass: new Float32Array(N), other: new Float32Array(N), vocals: new Float32Array(N) };
  const out = render(rr, parts, SR).parts.drums;
  const peakX = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  events.forEach((e, n) => {
    const a = Math.round(e.step * STEP * SR); let m = 0; for (let i = a; i < a + x.length; i++) m = Math.max(m, Math.abs(out[i]));
    assert.ok(Math.abs(m / peakX - e.level) < 1e-6, `hit ${n} plays at ${(m / peakX).toFixed(3)} of the sound (its level ${e.level})`);
  });
});

test('2. a sound whose hits are all over the place has no usual level and is left as it was (Toxic\'s third "kick": 39 hits from 0.1 to 7 times the median)', () => {
  const d = new Float32Array(Math.round((O + BARS * 2 + 1) * SR));
  for (let b = 0; b < BARS; b++) for (let s = 0; s < 16; s++) {
    const t = O + (b * 16 + s) * STEP;
    if (s % 4 === 0) put(d, kick(0.08), t);
    if (s % 4 === 2) put(d, kick(0.02, Math.round(0.08 * SR)).map((v) => v * 0.2), t, [0.2, 3.5, 0.5, 6][(b + (s >> 2)) % 4]);   // a little thump of every level
  }
  const parts = { drums: d, bass: quiet(d.length), other: quiet(d.length), vocals: quiet(d.length) };
  const r = rebuild(parts, SR, { bpm: BPM, origin: O, from: O, bars: BARS });
  const total = r.events.filter((e) => e.part === 'drums').length;
  assert.ok(total >= BARS * 4 + BARS * 4 - 4, `every thump stays (they have no usual level to be judged by): ${total}`);
});

test('1. a sound\'s own start in its file: the head that comes before its hit is taken off (a kick that rises slowly was cut 4 to 7 ms early)', () => {
  const k = kick(0.08, Math.round(0.25 * SR)), head = 0.012, x = new Float32Array(Math.round((head + 0.25) * SR)); put(x, k, head);
  assert.ok(Math.abs(ownStart(x, SR, false) - head) < 0.003, `a kick that starts 12 ms in: ${ownStart(x, SR, false) * 1000} ms`);
  assert.ok(ownStart(k, SR, false) < 0.003, 'a kick that starts at once');
  const h = new Float32Array(Math.round(0.2 * SR)); put(h, hat(0.02), 0.02, 0.5);
  assert.ok(Math.abs(ownStart(h, SR, true) - 0.02) < 0.003, `a hat that starts 20 ms in: ${ownStart(h, SR, true) * 1000} ms`);
  // and readDrums gives every sound a cut that starts at its own hit
  const d = hatInTail(), g = findGrid(d, SR, { bpm: BPM, origin: O }), r = readDrums(d, SR, g, { groups: 2 });
  // (both ways for every sound, whatever its name: a hat the clustering named kick2 was measured by its wave only, and passed cut 34 ms early)
  assert.ok(Object.keys(r.sounds).some((k) => !k.startsWith('kick')), `a hat group among ${Object.keys(r.sounds)}`);
  for (const [name, x2] of Object.entries(r.sounds)) for (const hf of [true, false]) assert.ok(ownStart(x2, SR, hf) < 0.003, `${name} starts at its own hit (${hf ? 'over a few kHz' : 'its wave'}: ${(ownStart(x2, SR, hf) * 1000).toFixed(1)} ms)`);
});

test('2. a few quiet kicks that the clustering gave a group of their own (the bass leaking in, 8 of 300 hits at 24% of the kick) are not a kick; a quiet kick that is half the song (a sub kick) stays', () => {
  const thump = (n = Math.round(0.12 * SR)) => Float32Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * 70 * i / SR) * Math.exp(-i / (0.03 * SR)));
  const out = new Float32Array(Math.round((O + BARS * 2 + 1) * SR));
  for (let b = 0; b < BARS; b++) for (let s = 0; s < 16; s++) { const t = O + (b * 16 + s) * STEP; if (s % 4 === 0) put(out, kick(0.08), t); if (s === 1 && b % 4 === 1) put(out, thump(), t, 0.3); if (s % 2 === 0 && s % 4 !== 0) put(out, hat(0.012, Math.round(0.05 * SR)), t + 0.001, 0.4); }
  const g = findGrid(out, SR, { bpm: BPM, origin: O }), r = readDrums(out, SR, g, { groups: 3 }), first = Math.round((O - g.origin) / STEP);
  const at = Object.entries(r.steps).flatMap(([k, ss]) => ss.map((s) => [k, ((s - first) % 16 + 16) % 16]));
  assert.ok(!at.some(([k, s]) => k.startsWith('kick') && s === 1), `no kick on step 1: ${JSON.stringify(at.filter(([, s]) => s === 1))} ${JSON.stringify(r.dropped)}`);
  assert.ok(at.filter(([k, s]) => k.startsWith('kick') && s % 4 === 0).length >= 40, 'the real kicks stay');
});

// ---- fixes 4 and 5 (Big Brother, Nov 27): the bass rings to the next note, the keys borrow fewer slices and join harder
import { readBass, readKeys, RING, ALIKE, KEYS_FADE } from '../renderer/rebuild.js';
const grid = { step: STEP, origin: O, bar: 16 * STEP, beat: 4 * STEP };

test('bass: a note rings while the bass part still has level, up to the next note, and not past where it fell under 15% of its opening', () => {
  assert.equal(RING, 0.15);
  // a loud note on step 0, a quiet one on step 8 that decays (the pitch reader ignores what is under 8% of the loudest moment: it loses the quiet one at
  // about 2 steps), and the next note on step 14
  const out = new Float32Array(Math.round((O + 5 * 16 * STEP + 1) * SR)), tau = 0.25;
  const tone = (n, f, g, d) => Float32Array.from({ length: n }, (_, i) => g * Math.sin(2 * Math.PI * f * i / SR) * Math.exp(-i / (d * SR)) * Math.min(1, i / 60));
  for (let b = 0; b < 5; b++) {
    const t = (s) => O + (b * 16 + s) * STEP;
    put(out, tone(Math.round(4 * STEP * SR), 55, 0.9, 5), t(0));
    put(out, tone(Math.round(6 * STEP * SR), 55, 0.2, tau), t(8));
    put(out, tone(Math.round(2 * STEP * SR), 82, 0.9, 5), t(14));
  }
  const r = readBass(out, SR, grid), n = (s) => r.notes.get(16 + s);
  assert.ok(n(8), `a note on step 8: ${JSON.stringify([...r.notes])}`);
  const L = n(8)[1];
  assert.ok(L >= 3, `the quiet note rings ${L} steps (its pitch is lost at about 2)`);
  assert.ok(L <= 6, `and not into the next note on step 14: ${L}`);
  // the part's level at the end of what was written is under 15% of what the note opened with
  const rms = (a, b) => { let s = 0; for (let i = Math.round(a * SR); i < Math.round(b * SR); i++) s += out[i] ** 2; return Math.sqrt(s / Math.round((b - a) * SR)); };
  const t8 = O + (16 + 8) * STEP, open = rms(t8, t8 + 0.06), end = rms(t8 + L * STEP, t8 + (L + 1) * STEP);
  assert.ok(end < 0.45 * open, `rang until its level was ${(end / open).toFixed(2)} of the opening`);
});

test('keys: halves that look 0.93 to 0.97 alike are each their own slice now, and a slice\'s end fades over 5 ms (it was 15)', () => {
  assert.equal(ALIKE, 0.97); assert.equal(KEYS_FADE, 0.005);
  const H = 8 * STEP, out = new Float32Array(Math.round((O + 6 * H + 0.5) * SR));
  const chord = (fs, g = 0.2) => Float32Array.from({ length: Math.round(H * SR) }, (_, i) => fs.reduce((s, f, k) => s + g * (k < 3 ? 1 : 0.55) * Math.sin(2 * Math.PI * f * i / SR), 0) * Math.exp(-i / (0.6 * SR)));
  const A = chord([220, 277, 330, 415, 523]), A2 = chord([220, 277, 330, 466, 587]);   // the same three notes, two different ones on top
  [A, A2, A, A2, A, A2].forEach((c, i) => put(out, c, O + i * H));
  const loose = readKeys(out, SR, grid, { alike: 0.93 }), now = readKeys(out, SR, grid);
  assert.ok(now.sounds.length >= loose.sounds.length, `${now.sounds.length} slices now, ${loose.sounds.length} at 0.93`);
  assert.equal(now.sounds.length, 2, 'two different halves are two slices');
  // render: a keys event is faded out over its last 5 ms
  const x = new Float32Array(Math.round(H * SR)).fill(0.5), N = Math.round(H * SR * 2);
  const rr = { grid, first: 0, count: 1, drums: { sounds: {} }, bass: { sample: null }, voice: { sounds: [] }, keys: { sounds: [x], half: H }, events: [{ part: 'keys', step: 0, shift: 0, sound: 0, steps: 8 }] };
  const a = render(rr, { drums: new Float32Array(N), bass: new Float32Array(N), other: new Float32Array(N), vocals: new Float32Array(N) }, SR).parts.keys;
  const end = Math.round(H * SR), from = (ms) => a[end - Math.round(ms / 1000 * SR)];
  assert.ok(Math.abs(from(10) - 0.5) < 1e-6, 'full level 10 ms before the end (the 15 ms fade had already taken a third off)');
  assert.ok(from(2.5) < 0.3 && from(2.5) > 0.2, `halfway down 2.5 ms before the end: ${from(2.5)}`);
});

// ---- the start measure is chosen from the sound, not its name (Big Brother's sweep of 0.5.12, finding 2)
import { LATE_HF } from '../renderer/rebuild.js';
test('1. a hat in a kick\'s tail that the clustering named for the kick under it (kick2) is still cut from where it starts, measured over a few kHz', () => {
  assert.equal(LATE_HF, 0.004);
  const d = hatInTail(), g = findGrid(d, SR, { bpm: BPM, origin: O }), r = readDrums(d, SR, g, { groups: 5 });
  const names = Object.keys(r.sounds), kicks = names.filter((k) => k.startsWith('kick'));
  assert.ok(kicks.length >= 2, `the hat went into a kick-named group here (as Blinding Lights' did): ${names}`);
  for (const [name, x] of Object.entries(r.sounds)) for (const hf of [true, false]) assert.ok(ownStart(x, SR, hf) < 0.003, `${name} starts at its own hit (${hf ? 'over a few kHz' : 'its wave'}: ${(ownStart(x, SR, hf) * 1000).toFixed(1)} ms)`);
  // and the kick-named groups (the kick, and the hats named for it) sit on their steps: kick2's feel was the kick's tail's, 38 ms early
  for (const k of kicks) assert.ok(Math.abs(r.feel[k] * 1000) < 5, `${k}'s feel ${(r.feel[k] * 1000).toFixed(1)} ms`);
});
