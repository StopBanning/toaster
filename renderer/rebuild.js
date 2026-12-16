// The song rebuilt from its own sounds, for X (Colin's pick, Nov 12: "the new way"). From the four parts the splitter pulls out
// (stems.js: drums, bass, other, vocals), this cuts the song's own sounds and writes where they play, and the Strudel program that
// plays them is written from that same list, so the audio and the code cannot disagree.
//
//   drums: every hit, grouped by how it sounds (a breakbeat chopped into its one-shots), ONE cut of the song per group, on the
//          16th grid, each group keeping its own feel against it (.early/.late). Never snap the record to an exact grid: Colin,
//          blind, on the first try (Nov 13): "the beat or something in the back feels off"; with the feel kept: "fixed".
//          The feel is kept by the 16th's place in the beat as well: records push the "e" and the "a" of a beat early (Eyes Without
//          a Face's hats 21 ms, Somebody That I Used to Know's 30 ms) while the beat itself sits on time; one feel per sound played
//          those hits 10 to 16 ms late (Colin, Nov 13: "maybe the drums are a little bit off"; backlog/engineering/drum-check.mjs).
//   bass:  real notes (YIN on the bass part, a note held while its pitch holds), all played from ONE cut of the song's bass.
//   voice: the singer's phrases, each a sample cut from the 16th's line at or before its start (so its own push is inside the sound
//          file, not a .early/.late in the code), all of them on one line.
//   keys:  the rest in half-bar slices; a slice that looks like an earlier one is played from that one.
//
// The recipe and its numbers are the offline proof's (backlog/engineering/rebuild-v2.py, measured on two songs against the record
// with a sound-match number: 0.85 and 0.78). Nothing here is a model; the only model is the splitter before it.

const hz2midi = (f) => 69 + 12 * Math.log2(f / 440);
const NAMES = ['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b'];
export const noteName = (m) => NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
const median = (a) => { if (!a.length) return NaN; const s = Float64Array.from(a).sort(), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const percentile = (a, p) => { const s = Float64Array.from(a).sort(); return s.length ? s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))] : 0; };

// ---------------------------------------------------------------- an FFT (radix 2, in place) and magnitude frames
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const p = i + k, q = p + len / 2, tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
        re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}
const hann = (n) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));   // (symmetric, as the proof's numpy)

// Frames of |spectrum|: { S: [Float32Array(bins)], hop (samples), n (fft size), sr }. Sizes follow the rate so that the frames last
// the same 23 ms and step the same 5.8 ms at 22.05 or 44.1 kHz.
export function spectra(x, sr) {
  const n = sr >= 44100 ? 1024 : 512, hop = n >> 2, w = hann(n), S = [];
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let at = 0; at + n <= x.length; at += hop) {
    for (let i = 0; i < n; i++) { re[i] = x[at + i] * w[i]; im[i] = 0; }
    fft(re, im);
    const m = new Float32Array(n / 2 + 1);
    for (let k = 0; k <= n / 2; k++) m[k] = Math.hypot(re[k], im[k]);
    S.push(m);
  }
  return { S, hop, n, sr, fps: sr / hop, bin: sr / n };
}
const bandOf = (sp, lo, hi) => [Math.max(0, Math.ceil(lo / sp.bin)), Math.min(sp.n / 2, Math.ceil(hi / sp.bin) - 1)];
// spectral flux in a band: the rise of log energy (log: so a quiet hat counts) or of plain energy (plain: so bass bleed doesn't
// count as kicks; the log one read 437 "kicks" in a minute)
export function flux(sp, lo, hi, { log = true } = {}) {
  const [a, b] = bandOf(sp, lo, hi), out = new Float64Array(sp.S.length);
  if (log) {
    for (let i = 1; i < sp.S.length; i++) {
      let s = 0;
      for (let k = a; k <= b; k++) { const d = Math.log1p(100 * sp.S[i][k]) - Math.log1p(100 * sp.S[i - 1][k]); if (d > 0) s += d; }
      out[i] = s;
    }
  } else {
    let prev = 0;
    for (let i = 0; i < sp.S.length; i++) {
      let e = 0;
      for (let k = a; k <= b; k++) e += sp.S[i][k] * sp.S[i][k];
      e = Math.sqrt(e); if (i) out[i] = Math.max(0, e - prev); prev = e;
    }
  }
  return out;
}
const runningMean = (a, w) => {
  const out = new Float64Array(a.length), h = w >> 1;
  let s = 0;
  for (let i = 0; i < Math.min(a.length, h); i++) s += a[i];
  for (let i = 0; i < a.length; i++) {
    if (i + h < a.length) s += a[i + h];
    if (i - h - 1 >= 0) s -= a[i - h - 1];
    out[i] = s / w;
  }
  return out;
};
// local peaks above k times their neighbourhood and above rel of the loud ones; two closer than `gap` s keep the louder
export function peaks(fl, fps, rel, { gap = 0.07, k = 1.4 } = {}) {
  const med = runningMean(fl, 43), floor = rel * percentile(fl, 0.99), out = [];
  for (let i = 1; i < fl.length - 1; i++) {
    if (fl[i] > Math.max(k * med[i], floor) && fl[i] >= fl[i - 1] && fl[i] > fl[i + 1]) {
      if (out.length && (i - out[out.length - 1]) / fps < gap) { if (fl[i] > fl[out[out.length - 1]]) out[out.length - 1] = i; }
      else out.push(i);
    }
  }
  return out;
}
// the waveform's own start near a detected hit: where it first reaches a third of its local peak. This is the rule the hits were grouped by, and
// it stays that way (so a song's groups and hit counts do not move with it): see attack() for the start a hit's sound is cut from.
const legacyAttack = (x, sr, t) => {
  const a = Math.max(0, Math.floor((t - 0.03) * sr)), b = Math.min(x.length, Math.floor((t + 0.03) * sr)), w = Math.max(1, Math.round(32 * sr / 44100));
  if (b <= a) return t;
  const e = new Float64Array(b - a);
  for (let i = a; i < b; i++) e[i - a] = Math.abs(x[i]);
  const sm = runningMean(e, w);
  let max = 0;
  for (const v of sm) max = Math.max(max, v);
  if (!(max > 0)) return t;
  for (let i = 0; i < sm.length; i++) if (sm[i] > max / 3) return (a + i) / sr;
  return t;
};
// The start a hit's sound is cut from, measured against what was there just before it. A hat or an open hat sitting in a kick's tail is already over
// a third of its own window's peak when the window opens, and the rule above gave it the window's first sample, 30 ms early (Around the World's
// open hat and hat, Nov 27: each cut from the song began with the kick's tail, and the tail played again on every off-beat). So here the start is
// the first point that rises a third of the way from the floor (the lowest level in the window before its peak) up to that peak; a sound that lives
// over a few kHz (`hf`: a hat, a snare, a clap) is measured on what is over about 3 kHz (the second difference of the waveform), where a kick's
// tail is not; a window with no clear rise over its floor keeps the detector's own time.
export function attack(x, sr, t, { hf = false } = {}) {
  const a = Math.max(2, Math.floor((t - 0.03) * sr)), b = Math.min(x.length, Math.floor((t + (hf ? 0.06 : 0.03)) * sr)), w = Math.max(1, Math.round(32 * sr / 44100));   // (a hat's rise can last past the detector's time: its window reaches 60 ms on)
  if (b <= a) return t;
  const e = new Float64Array(b - a);
  for (let i = a; i < b; i++) e[i - a] = Math.abs(hf ? x[i] - 2 * x[i - 1] + x[i - 2] : x[i]);
  const sm = runningMean(e, w);
  let max = 0;
  for (const v of sm) max = Math.max(max, v);
  if (!(max > 0)) return t;
  // the steepest rise over 2 ms, by the ratio of the level after to the level before (a quiet hit beside a loud one still has its own rise)
  const k = Math.max(1, Math.round(0.002 * sr)), lg = Float64Array.from(sm, (v) => Math.log(v + 1e-2 * max));
  let at = -1, top = Math.log(1.5);
  for (let i = 0; i + k < lg.length; i++) if (lg[i + k] - lg[i] > top) { top = lg[i + k] - lg[i]; at = i; }
  if (at < 0) return t;   // (no clear rise)
  let foot = at; while (foot > 0 && sm[foot - 1] < sm[foot]) foot--;
  let peak = 0; for (let i = at; i < sm.length; i++) peak = Math.max(peak, sm[i]);   // (an open hat's rise lasts 15 ms and more)
  const level = sm[foot] + (peak - sm[foot]) / 3;
  for (let i = foot; i < sm.length; i++) if (sm[i] > level) return (a + i) / sr;
  return t;
}

// ---------------------------------------------------------------- the grid: tempo and the 16th's phase from the drums
// bpm and origin (where a bar starts, s into the stretch): the app's own, when X has them, so the program's bar 1 is the bar the rest
// of X's code calls bar 1; found from the drums otherwise.
export function findGrid(drums, sr, { bpm = null, origin: given = null } = {}) {
  const sp = spectra(drums, sr), tf = (i) => (i * sp.hop + sp.n / 2) / sr;
  let env = flux(sp, 30, 16000);
  const mean = runningMean(env, 87); env = env.map((v, i) => Math.max(0, v - mean[i]));
  const at = (j) => { const i = Math.floor(j), f = j - i; return i + 1 < env.length ? env[i] * (1 - f) + env[i + 1] * f : 0; };
  const comb = (b) => {
    const beat = 60 / b * sp.fps; let best = [-1, 0];
    for (let ph = 0; ph < beat; ph += 0.5) {
      let s = 0, n = 0;
      for (let j = ph; j < env.length - 1; j += beat) { s += at(j); n++; }
      if (n && s / n > best[0]) best = [s / n, ph];
    }
    return best;
  };
  if (!bpm) {
    let cand = 0, top = -1;
    for (let b = 76; b < 160; b += 0.25) { const v = comb(b)[0]; if (v > top) { top = v; cand = b; } }
    top = -1;
    for (let b = cand - 0.3; b < cand + 0.3; b += 0.01) { const v = comb(b)[0]; if (v > top) { top = v; bpm = b; } }
  }
  const beat = 60 / bpm, step = beat / 4, bar = beat * 4, klo = flux(sp, 30, 120, { log: false });
  if (Number.isFinite(given)) return { bpm, beat, step, bar, origin: ((given % bar) + bar) % bar, sp, klo };
  let origin = tf(comb(bpm)[1]);
  const kAt = (t) => { const j = t * sp.fps, i = Math.floor(j), f = j - i; return i + 1 < klo.length ? klo[i] * (1 - f) + klo[i + 1] * f : 0; };
  // the beat or the half-beat between: on a steady 8th-note hat the two look alike to the comb; the kicks say which is the beat
  const onBeats = (o) => { let s = 0; for (let t = o; t < drums.length / sr - beat; t += beat) s += kAt(t); return s; };
  if (onBeats(origin + beat / 2) > 1.5 * onBeats(origin)) origin += beat / 2;
  let q0 = 0, best = -1;
  for (let q = 0; q < 4; q++) {
    let s = 0;
    for (let t = origin + q * beat; t < drums.length / sr - bar; t += bar) s += kAt(t);
    if (s > best) { best = s; q0 = q; }
  }
  origin = ((origin + q0 * beat) % bar + bar) % bar;   // the first bar start inside the stretch
  return { bpm, beat, step, bar, origin, sp, klo };
}

// ---------------------------------------------------------------- drums: every hit, grouped by sound
function kmeans(X, k, it = 60) {
  const d2 = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) { const v = a[i] - b[i]; s += v * v; } return s; };
  const mean = X[0].map((_, j) => X.reduce((s, x) => s + x[j], 0) / X.length);
  let far = 0; X.forEach((x, i) => { if (d2(x, mean) > d2(X[far], mean)) far = i; });
  let C = [X[far].slice()];
  while (C.length < Math.min(k, X.length)) {
    let pick = 0, top = -1;
    X.forEach((x, i) => { const d = Math.min(...C.map((c) => d2(x, c))); if (d > top) { top = d; pick = i; } });
    C.push(X[pick].slice());
  }
  let L = new Array(X.length).fill(0);
  for (let r = 0; r < it; r++) {
    L = X.map((x) => { let j = 0; C.forEach((c, i) => { if (d2(x, c) < d2(x, C[j])) j = i; }); return j; });
    C = C.map((c, j) => { const m = X.filter((_, i) => L[i] === j); return m.length ? c.map((_, q) => m.reduce((s, x) => s + x[q], 0) / m.length) : c; });
  }
  return { L, C, d2 };
}
// The levels the drum hits are sorted by, against their sound's usual (the median of its hits): under LOW a hit is left out, under SOFT it goes on a
// quieter line, and a sound whose cut peaks under SILENT of the loudest one is dropped. A kick has no soft hits to speak of (a machine's kick is one
// level; what comes under it is the bass leaking into the drums part, and it clusters at 0.36 to 0.41 of the usual in Around the World, against 0.57 and
// over for the real ones), so its LOW is higher. A sound whose hits are all over the place (the middle half of them not within a factor of two of
// the usual) has no usual level and is left as it was. And the same leak, when the clustering gave it a group of its own (Around the World, a run in
// three: 8 hits, 24% of the loudest kick, a kick on the 16th after the beat in six bars): a kick-like sound that is under LEAK_SHARE of all the drum hits
// and whose cut peaks under LEAK_PEAK of the loudest kick's is not a kick. (Starting values, tuned on Around the World, Toxic, Blinding Lights, What Is
// Love, Call On Me.)
export const LOW = 0.25, LOW_KICK = 0.45, SOFT = 0.6, SILENT = 0.03, LEAK_SHARE = 0.06, LEAK_PEAK = 0.4;
// fix 4: a bass note rings while the bass part has at least this share of the level it opened with. fix 5: a half bar is borrowed from an earlier
// one only when it looks at least this alike (the cut was 0.93), and a keys slice's end fades over KEYS_FADE (it was 15 ms).
export const RING = 0.15, ALIKE = 0.97, KEYS_FADE = 0.005;
// a kick-like sound is measured over a few kHz when its cut, made the waveform's way, starts this much later by its own high band than by its
// waveform (a hat in a kick's tail: 8 to 39 ms; a kick, its click and its body together: 3 ms at most on the five songs)
export const LATE_HF = 0.004;
export function readDrums(drums, sr, grid, { groups = 5 } = {}) {
  const { sp, step, origin } = grid, tf = (i) => (i * sp.hop + sp.n / 2) / sr;
  const stepOf = (t) => Math.round((t - origin) / step), tOf = (s) => origin + s * step;
  const pk = peaks(flux(sp, 30, 16000), sp.fps, 0.12, { gap: 0.05, k: 1.25 });
  const times = pk.map((i) => legacyAttack(drums, sr, tf(i)));   // (what the hits are grouped and placed on the grid by)
  if (!times.length) return { sounds: {}, steps: {}, feel: {}, place: {}, level: {} };
  // ~80 ms after each hit: 12 log bands (the first from 43 Hz, where a kick lives), the early and late halves
  const edges = [1, ...Array.from({ length: 12 }, (_, i) => Math.floor(3 * (380 / 3) ** (i / 11)))].map((b) => Math.max(1, Math.round(b * 43.066 / sp.bin)));
  const feat = (t) => {
    const i = Math.floor(t * sp.fps), seg = sp.S.slice(i, i + 14), half = (rows) => edges.slice(0, -1).map((a, e) => {
      const b = Math.max(a, edges[e + 1]); let s = 0;
      for (const r of rows) { let v = 0; for (let q = a; q <= b && q < r.length; q++) v += r[q]; s += Math.log1p(v); }
      return rows.length ? s / rows.length : 0;
    });
    return [...half(seg.slice(0, 7)), ...half(seg.slice(7))];
  };
  const X = times.map(feat), k = Math.min(groups, X.length);
  let { L, C, d2 } = kmeans(X, k);
  const order = C.map((_, j) => j).sort((a, b) => L.filter((l) => l === b).length - L.filter((l) => l === a).length || a - b);
  const remap = new Map(order.map((o, r) => [o, r])); L = L.map((l) => remap.get(l)); C = order.map((o) => C[o]);
  const names = [];
  for (const c of C) {   // a readable name from the group's sound: its lowest band against its top
    const lo = c[0], top = (c[9] + c[10] + c[11]) / 3, n = lo >= 1.25 * top ? 'kick' : top >= 3 * lo ? 'hat' : 'snare';
    names.push(names.includes(n) ? n + (names.filter((m) => m.startsWith(n)).length + 1) : n);
  }
  // Where each hit's sound really starts (the cut and the feel are from this), and how hard it is: the peak of its first 40 ms. Both are measured on
  // the waveform for a kick-like sound and over a few kHz (the second difference: where a kick's tail is not) for the rest. And from the sound
  // itself, not its name: a kick-like sound whose cut, made the waveform's way, starts at once by its waveform but over LATE_HF later by its own
  // high band is a quiet hat in a kick's tail that the clustering named for the tail under it (Blinding Lights' kick2 was cut 26 ms early, Call On
  // Me's 8, Nov 28); it is measured over a few kHz instead (its start, its level and its head trim), and every other sound is cut as before.
  const startOf = (q, hf) => (hf ? attack(drums, sr, times[q], { hf: true }) : times[q]);
  const levelOf_ = (q, hf, st) => {
    const a = Math.max(2, Math.floor(st * sr)), b = Math.min(drums.length, a + Math.round(0.04 * sr)), e = new Float64Array(Math.max(0, b - a));
    for (let i = a; i < b; i++) e[i - a] = Math.abs(hf ? drums[i] - 2 * drums[i - 1] + drums[i - 2] : drums[i]);
    let m = 0; for (const v of runningMean(e, Math.max(1, Math.round(32 * sr / 44100)))) m = Math.max(m, v);
    return m;
  };
  const sounds = {}, steps = {}, feel = {}, place = {}, levelOf = {}, dropped = {}, hfOf = {};
  const next = times.map((t, i) => (i + 1 < times.length ? times[i + 1] - t : 1));
  // one sound, measured one way or the other: which hits it keeps, how hard each is, and its cut
  const group = (c, j, hf, all) => {
    const start = new Map(all.map((q) => [q, startOf(q, hf)])), level = new Map(all.map((q) => [q, levelOf_(q, hf, start.get(q))]));
    // a hit under LOW of its sound's usual level is left out (bass or a leak the drums part took for a hit, a ghost the record never plays); one
    // under SOFT of it goes on a line of its own, at its own gain, as the feel lines are
    const usual = median(all.map((q) => level.get(q))), r = all.map((q) => level.get(q) / usual).sort((a, b) => a - b), steady = r[Math.floor(0.25 * (r.length - 1))] >= 0.5 && r[Math.floor(0.75 * (r.length - 1))] <= 2;
    const idx = steady ? all.filter((q) => level.get(q) >= (names[j].startsWith('kick') ? LOW_KICK : LOW) * usual) : all;
    const main = steady ? idx.filter((q) => level.get(q) >= SOFT * usual) : idx, quiet = steady ? idx.filter((q) => level.get(q) < SOFT * usual) : [];
    const ok = idx.filter((i) => next[i] > 0.12), pool = ok.length ? ok : idx;
    const i = pool.reduce((b, q) => (d2(X[q], c) < d2(X[b], c) ? q : b), pool[0]);
    const ends = i + 1 < times.length ? times[i + 1] : start.get(i) + 1;   // (it stops 5 ms short of the next hit)
    const len = Math.min(0.35, Math.max(0.08, ends - start.get(i) - 0.005));
    const at = start.get(i) - 64 / 44100, fades = { fadeIn: 64 / 44100, fadeOut: 0.015 };
    let snd = cut(drums, sr, at, len + 64 / 44100, fades);
    const late = ownStart(snd, sr, hf) - 64 / 44100;   // (the cut began before its own hit: a slow rise, or a tail the start did not clear; the head goes, and the feel stays as it was)
    if (late > 0.0015 && late < 0.04) snd = cut(drums, sr, at + late, len + 64 / 44100 - late, fades);
    return { start, level, idx, main, quiet, snd };
  };
  C.forEach((c, j) => {
    const all = times.map((_, i) => i).filter((i) => L[i] === j);
    if (!all.length) return;
    let hf = c[0] < 1.25 * (c[9] + c[10] + c[11]) / 3, g = group(c, j, hf, all);
    if (!hf && ownStart(g.snd, sr, true) - ownStart(g.snd, sr, false) > LATE_HF) { hf = true; g = group(c, j, hf, all); }
    const { start, level, idx, main, quiet, snd } = g;
    hfOf[names[j]] = hf;
    dropped[names[j]] = all.length - idx.length;
    const quietGain = quiet.length && main.length ? Math.round(Math.min(0.85, Math.max(0.15, median(quiet.map((q) => level.get(q))) / median(main.map((q) => level.get(q))))) * 100) / 100 : 1;
    levelOf[names[j]] = new Map(); for (const q of quiet) levelOf[names[j]].set(stepOf(times[q]), quietGain);
    for (const q of main) levelOf[names[j]].delete(stepOf(times[q]));   // (a step that has a full hit beside a soft one plays full)
    sounds[names[j]] = snd;
    steps[names[j]] = [...new Set(idx.map((q) => stepOf(times[q])))].sort((a, b) => a - b);
    const off = (q) => start.get(q) - tOf(stepOf(times[q]));
    feel[names[j]] = median(idx.map(off));
    // by place in the beat (0 = on it): its own feel where it has three hits or more and differs from the sound's by over 4 ms
    place[names[j]] = [0, 1, 2, 3].map((p) => {
      const at = idx.filter((q) => ((stepOf(times[q]) % 4) + 4) % 4 === p), m = at.length >= 3 ? median(at.map(off)) : NaN;
      return Number.isFinite(m) && Math.abs(m - feel[names[j]]) > 0.004 ? m : feel[names[j]];
    });
  });
  // a sound whose cut peaks under SILENT of the loudest drum sound is not a sound (Around the World's second snare peaked at 0.01 of 1)
  const peakOf = (x) => { let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); return m; }, loudest = Math.max(0, ...Object.values(sounds).map(peakOf));
  const kickNames = Object.keys(sounds).filter((k) => k.startsWith('kick')), loudestKick = Math.max(0, ...kickNames.map((k) => peakOf(sounds[k]))), hitCount = Object.values(steps).reduce((n, v) => n + v.length, 0);
  for (const k of kickNames) if (kickNames.length > 1 && steps[k].length <= LEAK_SHARE * hitCount && peakOf(sounds[k]) < LEAK_PEAK * loudestKick) { delete sounds[k]; delete steps[k]; delete feel[k]; delete place[k]; delete levelOf[k]; dropped[k] = 'all'; }
  for (const k of Object.keys(sounds)) if (peakOf(sounds[k]) < SILENT * loudest) { delete sounds[k]; delete steps[k]; delete feel[k]; delete place[k]; delete levelOf[k]; dropped[k] = 'all'; }
  return { sounds, steps, feel, place, level: levelOf, dropped, hits: times.length, hf: hfOf };
}
// Where a cut sound's own hit starts in it, in seconds: its waveform (a kick) or what is over a few kHz (the rest), smoothed over 1 ms, the first point
// over a third of the peak of its first 50 ms. A sound is meant to start 64 samples before its hit (the fade-in); readDrums takes off what is more.
export function ownStart(x, sr, hf) {
  const w = Math.max(1, Math.round(0.001 * sr)), n = x.length, L = Math.min(n, Math.round(0.05 * sr)), e = new Float64Array(n);
  let s = 0;
  for (let i = 0; i < n; i++) { s += Math.abs(hf ? (i > 1 ? x[i] - 2 * x[i - 1] + x[i - 2] : 0) : x[i]); if (i >= w) s -= Math.abs(hf ? (i - w > 1 ? x[i - w] - 2 * x[i - w - 1] + x[i - w - 2] : 0) : x[i - w]); e[i] = s / w; }
  let max = 0; for (let i = 0; i < L; i++) max = Math.max(max, e[i]);
  for (let i = 0; i < L; i++) if (e[i] > max / 3) return (i - w / 2) / sr;
  return 0;
}
// a piece of a part, with short fades so it never clicks
export function cut(x, sr, t, len, { fadeIn = 0.0015, fadeOut = 0.015 } = {}) {
  const a = Math.max(0, Math.round(t * sr)), b = Math.min(x.length, Math.round((t + len) * sr)), y = x.slice(a, Math.max(a, b));
  const fi = Math.min(y.length, Math.round(fadeIn * sr)), fo = Math.min(y.length, Math.round(fadeOut * sr));
  for (let i = 0; i < fi; i++) y[i] *= i / fi;
  for (let i = 0; i < fo; i++) y[y.length - 1 - i] *= i / fo;
  return y;
}

// ---------------------------------------------------------------- bass: notes from its pitch, one cut note plays them all
// YIN by FFT (a bass needs lags to 30 Hz; done directly that is too slow for a whole song), every 10 ms, at a quarter of 44.1 kHz.
export function bassPitch(bass, sr, { fmin = 30, fmax = 320, th = 0.15 } = {}) {
  const f = Math.max(1, Math.round(sr / 11025)), r = sr / f, x = new Float64Array(Math.floor(bass.length / f));
  for (let i = 0; i < x.length; i++) { let s = 0; for (let q = 0; q < f; q++) s += bass[i * f + q]; x[i] = s / f; }   // (a box filter: the bass is far below what it dulls)
  const W = Math.round(1024 * r / 11025), tmax = Math.floor(r / fmin), tmin = Math.floor(r / fmax), hop = Math.round(0.01 * r);
  let nf = 1; while (nf < 2 * (W + tmax)) nf <<= 1;
  const frames = Math.max(0, Math.floor((x.length - W - tmax) / hop)), out = new Float64Array(frames).fill(NaN), rms = new Float64Array(frames);
  for (let i = 0; i < frames; i++) { let s = 0; for (let q = 0; q < W; q++) s += x[i * hop + q] ** 2; rms[i] = Math.sqrt(s / W); }
  let loud = 0; for (const v of rms) loud = Math.max(loud, v);
  const ar = new Float64Array(nf), ai = new Float64Array(nf), br = new Float64Array(nf), bi = new Float64Array(nf), cm = new Float64Array(tmax + 1);
  for (let i = 0; i < frames; i++) {
    if (rms[i] < 0.08 * loud) continue;
    const at = i * hop, len = W + tmax;
    ar.fill(0); ai.fill(0); br.fill(0); bi.fill(0);
    for (let q = 0; q < len; q++) ar[q] = x[at + q];
    for (let q = 0; q < W; q++) br[q] = x[at + q];
    fft(ar, ai); fft(br, bi);
    for (let q = 0; q < nf; q++) { const pr = ar[q] * br[q] + ai[q] * bi[q], pi = ai[q] * br[q] - ar[q] * bi[q]; ar[q] = pr; ai[q] = -pi; }   // conj for the inverse
    fft(ar, ai);                                                               // r(t) = sum f[j+t] x0[j], scaled by nf
    let e0 = 0; for (let q = 0; q < W; q++) e0 += x[at + q] ** 2;
    let et = e0, sum = 0; cm[0] = 1;
    for (let t = 1; t <= tmax; t++) {
      et += x[at + W - 1 + t] ** 2 - x[at + t - 1] ** 2;
      const d = e0 + et - 2 * ar[t] / nf; sum += d; cm[t] = d * t / Math.max(1e-12, sum);
    }
    let t = -1;
    for (let q = tmin; q <= tmax; q++) if (cm[q] < th) { t = q; break; }
    if (t < 0) continue;
    while (t + 1 <= tmax && cm[t + 1] < cm[t]) t++;
    let tt = t;
    if (t > 0 && t < tmax) { const a = cm[t - 1], b = cm[t], c = cm[t + 1], k = a - 2 * b + c; tt = t + (k ? 0.5 * (a - c) / k : 0); }
    out[i] = hz2midi(r / tt);
  }
  return { midi: out, dt: hop / r };
}
export function readBass(bass, sr, grid, { maxSample = 1.6 } = {}) {
  const { step, origin } = grid, stepOf = (t) => Math.round((t - origin) / step), tOf = (s) => origin + s * step;
  const { midi, dt } = bassPitch(bass, sr), sp = spectra(bass, sr), tf = (i) => (i * sp.hop + sp.n / 2) / sr;
  const onsets = new Set(peaks(flux(sp, 30, 400), sp.fps, 0.3, { gap: 0.09 }).map((i) => Math.round(tf(i) / dt)));
  const notes = [];
  for (let i = 0; i < midi.length;) {
    if (Number.isNaN(midi[i])) { i++; continue; }
    let j = i + 1;
    while (j < midi.length && !Number.isNaN(midi[j]) && Math.abs(midi[j] - median(Array.from(midi.subarray(i, j)))) < 0.7 && !onsets.has(j)) j++;
    if ((j - i) * dt >= 0.07) notes.push([i * dt, j * dt, Math.round(median(Array.from(midi.subarray(i, j))))]);
    i = j;
  }
  const at = new Map();   // step -> [midi, length in steps]; a later note never overlaps an earlier one
  for (const [a, b, m] of notes) { const s = stepOf(legacyAttack(bass, sr, a)), e = Math.max(s + 1, stepOf(b)); if (!at.has(s)) at.set(s, [m, e - s]); }
  const held = (s, m) => {
    const fr = Array.from(midi.subarray(Math.floor(tOf(s) / dt), Math.floor(tOf(s + 1) / dt))).filter((v) => !Number.isNaN(v));
    return fr.length > 0.5 * step / dt && Math.abs(median(fr) - m) < 0.7;
  };
  // The bass part's own level over a stretch (Big Brother's fix 4): a note's quiet ring is under what the pitch reader hears (it ignores
  // under 8% of the loudest moment), so a note written by its pitch alone stops early and the low end drops out before the next note.
  const level = (a, b) => {
    const i = Math.max(0, Math.round(a * sr)), j = Math.min(bass.length, Math.round(b * sr)); if (j <= i) return 0;
    let s = 0; for (let k = i; k < j; k++) s += bass[k] * bass[k]; return Math.sqrt(s / (j - i));
  };
  const ss = [...at.keys()].sort((a, b) => a - b);
  ss.forEach((x, i) => {   // a note lasts while its pitch holds or the part still has level, up to the next note (the first cut wrote them a 16th long)
    const y = i + 1 < ss.length ? ss[i + 1] : x + 16, v = at.get(x), open = level(tOf(x), tOf(x) + Math.min(step, 0.06));
    let L = v[1];
    while (x + L < y && (held(x + L, v[0]) || level(tOf(x + L), tOf(x + L + 1)) >= RING * open)) L++;
    v[1] = Math.min(L, y - x);
  });
  if (!at.size) return { notes: new Map(), root: null, sample: null };
  // the one sampled note: the root that keeps every note nearest (a sampler's single zone), cut from its longest held instance
  const count = new Map(); for (const [m] of at.values()) count.set(m, (count.get(m) || 0) + 1);
  const cand = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 10).map(([m]) => m);
  const cost = (r) => [Math.max(...[...count.keys()].map((m) => Math.abs(m - r))), [...count.entries()].reduce((s, [m, c]) => s + c * Math.abs(m - r), 0)];
  const root = cand.reduce((b, r) => { const [p, q] = cost(r), [u, v] = cost(b); return p < u || (p === u && q < v) ? r : b; }, cand[0]);
  const s0 = ss.filter((s) => at.get(s)[0] === root).reduce((b, s) => ((at.get(s)[1] <= 16 ? at.get(s)[1] : 0) > (at.get(b)[1] <= 16 ? at.get(b)[1] : 0) ? s : b));
  const sample = cut(bass, sr, tOf(s0), Math.min(maxSample, at.get(s0)[1] * step + 0.05), { fadeIn: 64 / 44100, fadeOut: 0.04 });
  return { notes: at, root, sample };
}

// ---------------------------------------------------------------- voice: phrases cut from the 16th's line before their start
export function readVoice(vocals, sr, grid, { from = 0 } = {}) {
  const { step, origin } = grid, tOf = (s) => origin + s * step;
  const w = Math.round(0.02 * sr), env = new Float64Array(vocals.length);
  { let s = 0; for (let i = 0; i < vocals.length; i++) { s += vocals[i] ** 2; if (i >= w) s -= vocals[i - w] ** 2; env[Math.max(0, i - (w >> 1))] = Math.sqrt(Math.max(0, s) / w); } }
  let max = 0; for (const v of env) max = Math.max(max, v);
  const gate = 0.04 * max, q = Math.round(0.22 * sr), stride = Math.max(1, Math.round(0.005 * sr));
  let phrases = [];
  const loudAhead = (i) => { for (let j = i; j < Math.min(env.length, i + q); j += 16) if (env[j] > gate) return true; return false; };
  for (let i = 0; i < env.length;) {
    if (env[i] > gate) {
      let j = i; while (j < env.length && loudAhead(j)) j += 16;
      if ((j - i) / sr > 0.12) phrases.push([i / sr, j / sr]);
      i = j;
    } else i += stride;
  }
  const T0 = tOf(from);   // a phrase over the program's first bar line is cut there, not lost
  phrases = phrases.flatMap(([a, b]) => (a < T0 - 0.02 && T0 - 0.02 < b - 0.1 ? [[a, T0], [T0, b]] : [[a, b]]));
  // Each phrase is a sample that starts on a 16th's line (the one at or before where the voice begins) and holds the push inside it as
  // silence ahead of the voice, so the program needs no .early or .late for it and every phrase can sit on one line. (The voice itself is
  // cut from 20 ms before its start, as before; the lead is that and whatever the voice sits after the line: up to a 16th and 20 ms.)
  const sounds = [], at = new Map();
  for (const [a, b] of phrases) {
    let a0 = a === T0 ? a : Math.max(0, a - 0.02), s = Math.floor((a0 - origin) / step + 1e-6);
    if (s < from && a >= T0 - 0.02 && b > T0 + 0.05) { s = from; a0 = T0; }   // (a hair before the program's first bar line: it starts at the line)
    if (at.has(s)) continue;
    const lead = Math.max(0, a0 - tOf(s)), pad = Math.round(lead * sr), voice = cut(vocals, sr, a0, b - a0 + 0.05, { fadeIn: 0.03, fadeOut: 0.03 }), y = new Float32Array(pad + voice.length);
    y.set(voice, pad);
    at.set(s, [sounds.length, pad / sr]); sounds.push(y);
  }
  return { phrases: at, sounds };
}

// ---------------------------------------------------------------- keys: half-bar slices, repeats played from the first
export function readKeys(other, sr, grid, { alike = ALIKE } = {}) {
  const { step, origin } = grid, tOf = (s) => origin + s * step, H = step * 8;
  const n = sr >= 44100 ? 2048 : 1024, w = hann(n), re = new Float64Array(n), im = new Float64Array(n);
  const e = Array.from({ length: 41 }, (_, i) => Math.floor(4 * (900 / 4) ** (i / 40) * (n / 2048)));
  const feat = (y) => {
    const rows = [];
    for (let at = 0; at + n <= y.length; at += n >> 1) {
      for (let i = 0; i < n; i++) { re[i] = y[at + i] * w[i]; im[i] = 0; }
      fft(re, im);
      rows.push(e.slice(0, -1).map((a, b) => { let s = 0; for (let k = a; k <= Math.max(a, e[b + 1]); k++) s += Math.hypot(re[k], im[k]); return Math.log1p(s * 10); }));
    }
    if (!rows.length) return null;
    const v = []; for (let m = 0; m < 8; m++) v.push(...rows[Math.floor(m * (rows.length - 1) / 7)]);
    const mu = v.reduce((s, x) => s + x, 0) / v.length; return v.map((x) => x - mu);
  };
  const sounds = [], feats = [], at = new Map();
  let h = 0; while (tOf(h * 8) < 0) h++;
  for (; tOf(h * 8) + H <= other.length / sr; h++) {
    const y = cut(other, sr, tOf(h * 8), H + 64 / 44100, { fadeIn: 32 / 44100, fadeOut: 64 / 44100 }), v = feat(y);
    let hit = -1;
    if (v) for (let i = 0; i < feats.length; i++) {
      const u = feats[i]; let uv = 0, uu = 0, vv = 0;
      for (let q = 0; q < u.length; q++) { uv += u[q] * v[q]; uu += u[q] * u[q]; vv += v[q] * v[q]; }
      if (uv / Math.sqrt(uu * vv + 1e-12) > alike) { hit = i; break; }
    }
    if (hit < 0) { hit = sounds.length; sounds.push(y); feats.push(v || []); }
    at.set(h * 8, hit);
  }
  return { slices: at, sounds, half: H };
}

// The share of the drum hits (picked as readDrums picks them) that fall between a grid's 16ths: the ones that grid would lose.
function between(drums, sr, g) {
  const tf = (i) => (i * g.sp.hop + g.sp.n / 2) / sr;
  const hits = peaks(flux(g.sp, 30, 16000), g.sp.fps, 0.12, { gap: 0.05, k: 1.25 }).map(tf);
  if (!hits.length) return 0;
  return hits.filter((t) => { const p = ((((t - g.origin) / g.step) % 1) + 1) % 1; return p > 0.3 && p < 0.7; }).length / hits.length;
}

// ---------------------------------------------------------------- all of it, then the events, the audio and the program
// parts: { drums, bass, other, vocals } (Float32Array, mono, sr). bars: [first, count] of the program, from the stretch's own grid.
export function rebuild(parts, sr, { bpm = null, origin = null, from = 0, bars = null } = {}) {
  let grid = findGrid(parts.drums, sr, { bpm, origin });
  if (bpm) {   // the app's tempo read double or half (it happens: 171.1 for an 85.6 song, Nov 13): the drums' own grid instead
    // (but the drums' own grid looks no higher than 160, so a song really at 160 to 200, drum & bass at 172, comes out at half: its 16ths
    // fell between the half grid's and every other one was lost, /buggin F34. The half grid is taken only when it loses (almost) no hit.)
    const own = findGrid(parts.drums, sr), q = bpm / own.bpm;
    if (Math.abs(q - 2) < 0.03 ? between(parts.drums, sr, own) < 0.05 : Math.abs(q - 0.5) < 0.008) grid = own;
  }
  const total = Math.floor((Math.min(...Object.values(parts).map((p) => p.length)) / sr - grid.origin) / grid.bar);
  const first = Math.max(0, Math.floor((from - grid.origin) / grid.bar)), count = Math.max(1, Math.min(bars ?? total, total - first));
  const S0 = first * 16, S1 = S0 + count * 16;
  const drums = readDrums(parts.drums, sr, grid), bass = readBass(parts.bass, sr, grid);
  const voice = readVoice(parts.vocals, sr, grid, { from: S0 }), keys = readKeys(parts.other, sr, grid);
  const inWin = (s) => s >= S0 && s < S1, events = [];
  for (const [k, ss] of Object.entries(drums.steps)) for (const s of ss) if (inWin(s)) events.push({ part: 'drums', sound: k, step: s, shift: drums.place[k]?.[((s % 4) + 4) % 4] ?? drums.feel[k], level: drums.level?.[k]?.get(s) ?? 1 });
  for (const [s, [m, L]] of bass.notes) if (inWin(s)) events.push({ part: 'bass', sound: 'bass', step: s, midi: m, steps: L, rate: 2 ** ((m - bass.root) / 12), shift: 0 });
  for (const [s, [i, lead]] of voice.phrases) if (inWin(s)) events.push({ part: 'voice', sound: i, step: s, shift: 0, lead });   // (a phrase's push is inside its sound: see readVoice)
  for (const [s, i] of keys.slices) if (inWin(s)) events.push({ part: 'keys', sound: i, step: s, steps: 8, shift: 0 });
  return { grid, first: S0, count, drums, bass, voice, keys, events, appBpm: Number.isFinite(bpm) ? bpm : null };
}

// The audio the program plays, part by part (Float32Array each), from the events alone; and one level per part so each sits
// where it sat in the record (that level is written into the code as .gain).
export function render(r, parts, sr) {
  const { grid, first } = r, T0 = grid.origin + first * grid.step, N = Math.round(r.count * grid.bar * sr), out = {};
  for (const p of ['drums', 'bass', 'voice', 'keys']) out[p] = new Float32Array(N);
  const sound = (e) => (e.part === 'drums' ? r.drums.sounds[e.sound] : e.part === 'bass' ? r.bass.sample : e.part === 'voice' ? r.voice.sounds[e.sound] : r.keys.sounds[e.sound]);
  for (const e of r.events) {
    let x = sound(e); if (!x) continue;
    const rate = e.rate || 1, max = e.part === 'bass' ? e.steps * grid.step : e.part === 'keys' ? r.keys.half : Infinity;
    const L = Math.min(Math.floor(x.length / rate), Math.round(max * sr)), fade = e.part === 'bass' ? Math.min(L, Math.round(0.015 * sr)) : e.part === 'keys' ? Math.min(L, Math.round(KEYS_FADE * sr)) : 0;
    let a = Math.round((grid.origin + e.step * grid.step + e.shift - T0) * sr);
    for (let i = 0; i < L; i++) {
      const at = a + i; if (at < 0 || at >= N) continue;
      const j = i * rate, q = Math.floor(j), f = j - q, v = (x[q] || 0) * (1 - f) + (x[q + 1] || 0) * f;
      out[e.part][at] += v * (e.level ?? 1) * (fade && i >= L - fade ? (L - i) / fade : 1);
    }
  }
  const orig = { drums: parts.drums, bass: parts.bass, voice: parts.vocals, keys: parts.other }, a0 = Math.round(T0 * sr), matched = {};
  const rms = (y, o = 0) => { let s = 0; for (let i = 0; i < N; i++) s += (y[o + i] || 0) ** 2; return Math.sqrt(s / N + 1e-24); };
  for (const p of Object.keys(out)) { const g = rms(out[p]); matched[p] = g > 1e-6 ? Math.round(rms(orig[p], a0) / g * 100) / 100 : 0; }
  // `matched` is each part at the level it had in the record. The Strudel code cannot be mastered: it plays the cut sounds one by one through the
  // browser (documented Strudel has no limiter on the sum: compressor and postgain act on each sound alone), so the parts that land together add up
  // past full scale (Blinding Lights: +5.2 dBFS, 1.4% of the samples clipped, though each part alone peaks under 0). The code's `gain` is `matched`
  // brought down together until the sum's peak is under PEAK (a common factor keeps the parts' balance); the saved rebuilt.wav starts from `matched`
  // and goes through master() instead, so it keeps its loudness.
  const sum = (g) => { let m = 0; for (let i = 0; i < N; i++) { let v = 0; for (const p of Object.keys(out)) v += out[p][i] * g[p]; m = Math.max(m, Math.abs(v)); } return m; };
  let gain = { ...matched }, peak = sum(gain);
  for (let k = 0; k < 4 && peak > PEAK; k++) {   // (rounded down to the hundredths the code is written in; again if that still leaves it over)
    const f = PEAK / peak; gain = Object.fromEntries(Object.entries(gain).map(([p, g]) => [p, Math.floor(g * f * 100) / 100])); peak = sum(gain);
  }
  return { parts: out, gain, matched, peak, start: T0, length: N };
}

// The highest the code's sum may go (the sixteenth bit's full scale is 1). Not 0.97: where a kick, the bass and the voice land together a few
// tenths of a millisecond apart, strudel.cc's own output came out 4.6% over what the sum of the sounds says (Blinding Lights at 45.29 s: 1.003 against
// 0.958), a sample at full scale; this leaves that much room.
export const PEAK = 0.93;

// A soft limiter for the saved rebuilt.wav: nothing over `ceil` (-1 dBFS), by turning the level down a little ahead of each peak and
// letting it back up over `release` seconds. The gain wanted at each sample is ceil / |x| (or 1); the lowest wanted within `look` seconds either
// side is smoothed over that same width (so the dip is already at its depth when the peak arrives and never deeper than the peak needs), and
// after a peak the gain comes back slowly. Returns a new array; a quiet file is returned as it was.
export function master(x, sr, { ceil = 0.89, look = 0.006, release = 0.08 } = {}) {
  const n = x.length, R = Math.max(1, Math.round(look * sr)), want = new Float32Array(n);
  let any = false; for (let i = 0; i < n; i++) { const a = Math.abs(x[i]); if (a > ceil) { want[i] = ceil / a; any = true; } else want[i] = 1; }
  if (!any) return Float32Array.from(x);
  // the lowest wanted within R either side (a monotonic queue), then the mean of that over R either side
  const low = new Float32Array(n), q = new Int32Array(n); let h = 0, t = 0;
  for (let i = 0, j = 0; i < n; i++) {
    for (; j < n && j <= i + R; j++) { while (t > h && want[q[t - 1]] >= want[j]) t--; q[t++] = j; }
    while (q[h] < i - R) h++;
    low[i] = want[q[h]];
  }
  const pre = new Float64Array(n + 1); for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + low[i];
  const out = new Float32Array(n), k = Math.exp(-1 / (release * sr)); let g = 1;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - R), b = Math.min(n, i + R + 1), d = (pre[b] - pre[a]) / (b - a);
    g = d < g ? d : 1 - (1 - g) * k;   // down at once (d is already smooth), back up slowly
    out[i] = x[i] * g;
  }
  return out;
}

// What the saved rebuilt.wav plays: the parts at the levels they had in the record, mastered. (The code plays the same sounds a little lower:
// see render().)
export function fileMix(audio, sr) {
  const mix = new Float32Array(audio.length);
  for (const p of Object.keys(audio.parts)) for (let i = 0; i < mix.length; i++) mix[i] += audio.parts[p][i] * audio.matched[p];
  return master(mix, sr);
}

// The name the song's sounds carry in Strudel: the song's title with its spaces and punctuation taken out ("Blinding Lights" -> BlindingLights).
// The program ends .bank("BlindingLights"), which puts it in front of every sound's name (Strudel: "bank will just prepend the drum machine
// name to the sample name with _"), the way the live code's .bank("RolandTR909") does; strudel.json names the sounds that way.
// Three things a title can do to that: Strudel's notation turns a word that reads as a number into the number (.bank("007") asks for "7_kick",
// and "1e3", "0x10", "08" and "Infinity" go the same way, while plain "1979" comes back as the same text), and a digit outside 0-9 (Arabic-Indic
// and the like) is a parse error that stops the whole program; so those get "Song" in front, and such digits are left out.
export const bankName = (title) => {
  const raw = String(title || '').normalize('NFKD'), name = raw.replace(/[^\p{L}0-9]/gu, ''), n = Number(name);
  const otherDigits = /\p{N}/u.test(raw.replace(/[0-9]/g, '')), number = name !== '' && !Number.isNaN(n) && (!Number.isFinite(n) || String(n) !== name);
  return !name ? 'Song' : otherDigits || number ? `Song${name}` : name;
};

// The song's own title, for the bank. A file with no tags has its file name for a title ("The Weeknd - Blinding Lights") and "File" in an
// artist's place (audio-tags.js songOfFile): what follows the last " - " is the song then.
export const songTitle = (artist, title) => {
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  return String(artist || '').trim() === 'File' && t.includes(' - ') ? t.slice(t.lastIndexOf(' - ') + 3).trim() || t : t;
};

// The Strudel program: the samples (one strudel.json that names every sound), the tempo, a line per sound, each bar a 16-weight sequence (`<...>` one
// bar after another), the song's name as the bank at the end. Only documented Strudel: samples, setcpm, stack, s, n, note, struct, clip, gain, bank,
// early, late (Strudel documents no `nudge`).
// song: the song's own title, for the bank (title is the heading's: "artist - title"). Returns { code, files (WAVs by name), samples (strudel.json's map) }.
export function program(r, gain, { base = '', title = '', song = '' } = {}) {
  const { grid, first, count } = r, S0 = first, S1 = first + count * 16;
  const seq = (cells) => {
    const out = []; let s = 0;
    for (const st of [...cells.keys()].sort((a, b) => a - b)) {
      if (st < s) continue;
      if (st > s) out.push(st - s > 1 ? `~@${st - s}` : '~');
      const [tok, len] = cells.get(st), L = Math.max(1, Math.min(len, 16 - st));
      out.push(L > 1 ? `${tok}@${L}` : tok); s = st + L;
    }
    if (s < 16) out.push(16 - s > 1 ? `~@${16 - s}` : '~');
    return `[${out.join(' ')}]`;
  };
  const bars = (evs, tok, len = () => 1) => {
    const out = [];
    for (let b = S0; b < S1; b += 16) out.push(seq(new Map(evs.filter((e) => e.step >= b && e.step < b + 16).map((e) => [e.step - b, [tok(e), len(e)]]))));
    const runs = [];   // a run of the same bar written once with ! (mini-notation's replicate: [x]!3 is three bars of [x])
    for (const bar of out) { const last = runs[runs.length - 1]; if (last && last[0] === bar) last[1]++; else runs.push([bar, 1]); }
    return `<${runs.map(([bar, n]) => (n > 1 ? `${bar}!${n}` : bar)).join(' ')}>`;
  };
  const shift = (x) => (Math.abs(x) <= 0.002 ? '' : x > 0 ? `.late(${(x / grid.bar).toFixed(4)})` : `.early(${(-x / grid.bar).toFixed(4)})`);
  // The tempo: a cycle is one of this program's bars, 60 / bar cycles a minute. Written as the song's BPM over the beats a bar holds when
  // the app's tempo says it that way (171/8: this grid reads the song at half speed, so its bar is eight of the song's beats), else as the grid's.
  const cpm = 60 / grid.bar, close = (x) => Math.abs(x - cpm) <= 0.0006;
  const tempo = () => {
    if (r.appBpm) for (const n of [4, 8]) for (const d of [0, 1, 2, 3]) { const v = +r.appBpm.toFixed(d); if (v > 0 && close(v / n)) return `${v}/${n}`; }
    for (const d of [0, 1, 2, 3]) { const v = +(60 / grid.beat).toFixed(d); if (close(v / 4)) return `${v}/4`; }
    return `${+(60 / grid.beat).toFixed(3)}/4`;
  };
  const ev = (p) => r.events.filter((e) => e.part === p);
  const vUsed = [...new Set(ev('voice').map((e) => e.sound))].sort((a, b) => a - b), kUsed = [...new Set(ev('keys').map((e) => e.sound))].sort((a, b) => a - b);
  const vn = new Map(vUsed.map((o, i) => [o, i])), kn = new Map(kUsed.map((o, i) => [o, i]));
  const drumNames = Object.keys(r.drums.sounds), bank = bankName(song || title), lines = [];
  lines.push(`// ${title ? `${title}: ` : ''}rebuilt from its own sounds by Toaster. ${count} bars; every sound below was cut from the song itself.`);
  // (strudel.json is beside the sounds: it names each one, as ${bank}_kick and so on. await: Strudel registers the names only when the list has come
  // back, and without it the first notes of a first play, with the sounds not yet known, are dropped.)
  lines.push(`await samples('${base}strudel.json')`);
  lines.push(`setcpm(${tempo()})`, `stack(`);
  for (const k of drumNames) {
    // a line per feel: the sound's hits that sit at one place in the beat with their own push get their own line
    const byFeel = new Map(); for (const e of ev('drums').filter((x) => x.sound === k)) { const f = `${e.shift.toFixed(4)}|${e.level ?? 1}`; byFeel.set(f, [...(byFeel.get(f) || []), e]); }
    for (const [f, e] of [...byFeel.entries()].sort((a, b) => b[1].length - a[1].length)) { const [sh, lv] = f.split('|').map(Number); lines.push(`  s("${k}").struct("${bars(e, () => 'x')}")${shift(sh)}.gain(${lv === 1 ? gain.drums : +(gain.drums * lv).toFixed(2)}),`); }
  }
  if (ev('bass').length) lines.push(`  note("${bars(ev('bass'), (e) => noteName(e.midi), (e) => e.steps)}").s("bass").clip(1).gain(${gain.bass}),`);
  if (ev('voice').length) lines.push(`  n("${bars(ev('voice'), (x) => String(vn.get(x.sound)))}").s("voice").gain(${gain.voice}),`);   // (every phrase's push is inside its sound: one line, no .early or .late)
  if (ev('keys').length) lines.push(`  n("${bars(ev('keys'), (x) => String(kn.get(x.sound)), (x) => x.steps)}").s("keys").clip(1).gain(${gain.keys}),`);
  lines.push(`).bank("${bank}")`);
  // the files the program names, by the names strudel.json gives them
  const files = {}, samples = {};
  for (const k of drumNames) { files[`${k}.wav`] = r.drums.sounds[k]; samples[`${bank}_${k}`] = `${k}.wav`; }
  if (r.bass.sample) { files['bass.wav'] = r.bass.sample; samples[`${bank}_bass`] = { [noteName(r.bass.root)]: 'bass.wav' }; }
  vUsed.forEach((o, i) => { files[`voice/${i}.wav`] = r.voice.sounds[o]; });
  if (vUsed.length) samples[`${bank}_voice`] = vUsed.map((_, i) => `voice/${i}.wav`);
  kUsed.forEach((o, i) => { files[`keys/${i}.wav`] = r.keys.sounds[o]; });
  if (kUsed.length) samples[`${bank}_keys`] = kUsed.map((_, i) => `keys/${i}.wav`);
  return { code: lines.join('\n') + '\n', files, samples };
}

// strudel.json's text: what samples('<address>/strudel.json') reads. "_base" is the address the files are fetched from (Strudel puts it in front of
// each file's name, so it ends in a /; the file is saved with the page's {{base}} and main.js puts the served address in); then each sound under
// the name .bank gives it, one to a line so it can be read.
export function samplesJson(samples, base = '') {
  return `{\n${Object.entries({ _base: base, ...samples }).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n`;
}

// A sample as a WAV file's bytes (16-bit, mono): what strudel.cc and any player read.
export function wavBytes(x, sr) {
  const n = x.length, b = new ArrayBuffer(44 + 2 * n), v = new DataView(b), str = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + 2 * n, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, 2 * sr, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, 2 * n, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + 2 * i, Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), true);
  return new Uint8Array(b);
}
