// The listening engine. Reads three analysers each frame and works out what is playing: tempo,
// where bars start, which of 16 steps the kick, clap, closed and open hats and a lead/vocal line
// hit, the bass note and chord of each bar, the key, and a few "knob" values.

export const NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const VOICES = ['bd', 'sd', 'hhc', 'hho', 'vox'];
// Everything with a 16-step pattern: the voices, and the bass line's rhythm (which steps a bass
// note starts on; the notes themselves are per bar, in slots).
const FREE_AFTER = 20; // (seconds of sound with no tempo lock before the free chord grid starts: see freeGrid)
const FREE_WIN = 3; // (and the seconds of one of its windows)
// A chord, and the key it votes for, need harmony: notes that ring through the bar. In a bar, the share of the pitch readings that found a tonal peak at all
// (a local maximum 8 dB above its neighbourhood: pitch()) has to be MIN_COVER. A drum machine's kicks and toms are notes that stop: 40 to 60 % of a bar's
// readings (one bar in 19 at .75), on a synthetic groove at 120 bpm in three tunings. They used to be named as a chord and a key (a drums-only file,
// "sweet_dreams_drums.mp3": a chord progression, HN dimatura, Dec 10). Real music: .90 or more of every bar on 24 songs (30 s each), and the 34 songs
// of a second run (60 s each) lost no chord at .75.
const MIN_COVER = 0.8, COVER_FROM = 8; // (a bar of fewer than 8 readings says nothing either way)
const covered = (cover, frames) => frames < COVER_FROM || cover / frames >= MIN_COVER;
const FREE_SCORE = 0.8; // (the chord score a window needs to count as tonal: see freeGrid)
const BASS_HOLD = 4; // (steps a bass note holds on through, where no new note began)
const BASS_STRONG = [4, 0.5]; // (the live riff: readings, and their share of the step's, a 16th's own pitch needs to stand against the beat's)
const PARTS = [...VOICES, 'bass'];
export const ROLL_COLS = 48;
// Hits are filed some time after they began (a kick is told from a bass note 90 ms later), so each has two times: t, when
// it sounded, and known, when the engine filed it. A picture that steps at times of its own must not know of a hit at a
// step before it was filed, or the step it first sees it at depends on how often it was drawn: it gates on known, not t.
// (This list stamps each hit as it is pushed.)
function filed() {
  const list = [];
  list.push = function push(...hits) { const known = nowSec(); for (const h of hits) h.known = known; return Array.prototype.push.apply(this, hits); };
  return list;
}
// The time the engine and the page share: the one clock's (clock.js), on the audio clock while a song plays. Read from
// the global, so this file stands alone (tests and tools load it as plain text, with no imports to follow); the page's
// first module, app.js, imports the clock before this is used. Without one, the performance clock.
// (A second copy of this module, loaded under its own address (preanalyse.js), gives itself a time of its own here, so an engine run through a file faster than real time keeps off the
// page's clock.)
let ownTime = null;
export const useOwnTime = (f) => { ownTime = f; };
export const nowSec = () => (ownTime ? ownTime() : globalThis.clock?.now() ?? performance.now() / 1000);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// v1 side record. No PCM, no quantization, no detector feedback. Chunks are evicted as a
// whole under BOTH limits. maxBytes counts UTF-16 JSON payload bytes, not JS heap overhead.
// Unknown confidence means unmeasured, never zero; observed means an acoustic decision,
// not human ground truth. Timing/harmony interpretations are explicitly inferred.
export function createEventLedger({ sampleRate, startTime = 0, startSample = 0,
  source = 'unknown', sourceId = '', maxBytes = 4 * 1024 * 1024, maxRecords = 16384,
  chunkSize = 256 } = {}) {
  if (!(sampleRate > 0) || !Number.isFinite(sampleRate) || !Number.isSafeInteger(startSample)
    || !Number.isFinite(startTime) || !Number.isSafeInteger(maxBytes) || maxBytes < 4096
    || !Number.isSafeInteger(maxRecords) || maxRecords < 1
    || !Number.isSafeInteger(chunkSize) || chunkSize < 1) throw Error('invalid ledger limits/clock');
  let capture, chunks, bytes, count, nextId, lastTiming;
  const api = {
    startCapture(meta = {}) {
      startTime = meta.startTime ?? startTime;
      startSample = meta.startSample ?? 0;
      if (!Number.isFinite(startTime) || !Number.isSafeInteger(startSample)) throw Error('invalid capture clock');
      capture = { source: String(meta.source ?? source).slice(0, 64),
        sourceId: String(meta.sourceId ?? sourceId).slice(0, 256), sampleRate, startTime, startSample,
        clock: 'engine-seconds; sample indices rounded at sampleRate; polling, not fixed-hop ingestion',
        coverage: { throughSample: startSample, droppedThroughSample: null, droppedRecords: 0,
          frames: 0, duplicateAudioReads: 0, longPollGaps: 0, maxPollGapSamples: 0 } };
      chunks = []; bytes = count = nextId = 0; lastTiming = null;
      this.lastFrame = this.lastAudio = undefined;
    },
    sample(t) { return startSample + Math.round((t - startTime) * sampleRate); },
    cover(t, audioT) {
      const s = this.sample(t), c = capture.coverage;
      if (this.lastFrame !== undefined) {
        const gap = s - this.lastFrame;
        c.maxPollGapSamples = Math.max(c.maxPollGapSamples, gap);
        if (gap > sampleRate * .03) c.longPollGaps++;
      }
      if (audioT !== undefined && audioT === this.lastAudio) c.duplicateAudioReads++;
      this.lastFrame = s; this.lastAudio = audioT;
      c.frames++; c.throughSample = Math.max(c.throughSample, s);
    },
    append(kind, row) {
      if (!['event', 'timing', 'harmony'].includes(kind)) throw Error('unsupported ledger record');
      // Reject oversized/unserializable inputs rather than retaining arbitrary external objects.
      const value = JSON.parse(JSON.stringify({ ...row, id: nextId++, record: kind }));
      if (!Number.isSafeInteger(value.sampleStart) || (value.sampleEnd !== undefined
        && (!Number.isSafeInteger(value.sampleEnd) || value.sampleEnd < value.sampleStart))) throw Error('invalid sample interval');
      const size = JSON.stringify(value).length * 2;
      if (size > Math.min(maxBytes, 4096)) throw Error('oversized ledger record');
      let ch = chunks.at(-1);
      if (!ch || ch.rows.length >= chunkSize) { ch = { rows: [], bytes: 0, through: -Infinity }; chunks.push(ch); }
      ch.rows.push(value); ch.bytes += size; ch.through = Math.max(ch.through, value.sampleEnd ?? value.sampleStart);
      bytes += size; count++;
      while (bytes > maxBytes || count > maxRecords) {
        const old = chunks.shift(); bytes -= old.bytes; count -= old.rows.length;
        capture.coverage.droppedRecords += old.rows.length;
        capture.coverage.droppedThroughSample = Math.max(capture.coverage.droppedThroughSample ?? -Infinity, old.through);
      }
      return value.id;
    },
    event(t, row) { return this.append('event', { ...row, sampleStart: this.sample(t) }); },
    timing(t, row) {
      const signature = JSON.stringify(row);
      if (signature === lastTiming) return;
      lastTiming = signature;
      return this.append('timing', { ...row, sampleStart: this.sample(t) });
    },
    harmony(from, to, candidates, state = 'unknown') {
      return this.append('harmony', { sampleStart: this.sample(from), sampleEnd: this.sample(to),
        candidates, state, status: 'inferred', acousticConfidence: null, timingConfidence: null });
    },
    stats() { return { records: count, payloadBytes: bytes, chunks: chunks.length,
      maxRecords, maxBytes, chunkSize, droppedRecords: capture.coverage.droppedRecords }; },
    snapshot() {
      return JSON.parse(JSON.stringify({ version: 1, capture, limits: { maxBytes, maxRecords, chunkSize },
        chunks: chunks.map((ch) => ch.rows) }));
    },
    restore(doc) {
      if (doc.version !== 1 || doc.capture?.sampleRate !== sampleRate || !Array.isArray(doc.chunks)) throw Error('unsupported ledger');
      this.startCapture(doc.capture);
      for (const key of Object.keys(capture.coverage)) {
        const value = doc.capture.coverage?.[key];
        if (value === null && key === 'droppedThroughSample') continue;
        if (!Number.isFinite(value) || value < 0) throw Error('invalid ledger coverage');
        capture.coverage[key] = value;
      }
      let highId = -1;
      for (const ch of doc.chunks) for (const row of ch) {
        const savedId = row.id;
        if (!Number.isSafeInteger(savedId) || savedId <= highId) throw Error('invalid ledger identity');
        nextId = savedId;
        this.append(row.record, row); highId = Math.max(highId, savedId);
      }
      nextId = highId + 1;
    },
    // Project into arbitrary beat coordinates; events retain original IDs/sample times. No
    // modulo/bar rotation: pickups can be negative and events can cross bar boundaries.
    project(grid) {
      if (!(grid.bpm > 0) || !Number.isFinite(grid.bpm) || !Number.isSafeInteger(grid.anchorSample)) throw Error('invalid grid');
      return chunks.flatMap((ch) => ch.rows).filter((r) => r.record === 'event')
        .map((r) => ({ ...JSON.parse(JSON.stringify(r)), beat: (grid.anchorBeat ?? 0) + (r.sampleStart - grid.anchorSample) / sampleRate * grid.bpm / 60 }))
        .sort((a, b) => a.sampleStart - b.sampleStart || a.id - b.id);
    },
  };
  api.startCapture();
  return api;
}

// ---------------------------------------------------------------- chords and keys

// Real notes ring with overtones (octaves and fifths), so the templates include them. Weights
// fall off as 1/n, like a sawtooth (most synths and brass are close to this). The 5th overtone (a
// major third up) is left out: it put a minor chord's third right on the chord's fifth, so a
// strong fifth tipped faint-third major chords to minor (measured on test songs: 37 of 60 bars
// right with it, 52 without).
const OVERTONES = [[0, 1], [0, 1 / 2], [7, 1 / 3], [0, 1 / 4], [7, 1 / 6]];
const unit = (v) => { const len = Math.hypot(...v); return v.map((x) => x / len); };
const NOTE_TPL = Array.from({ length: 12 }, (_, pc) => {
  const tpl = new Array(12).fill(0);
  for (const [iv, a] of OVERTONES) tpl[(pc + iv) % 12] += a;
  return unit(tpl);
});
// tpl: what the chord sounds like, overtones and all (to find it in a spectrum); tones: just its
// three notes (what it says about the key: an E minor chord's B rings an F# overtone, but there's
// no F# in the song)
const CHORDS = [];
for (let r = 0; r < 12; r++) {
  for (const [q, third] of [['', 4], ['m', 3]]) {
    const tpl = new Array(12).fill(0), tones = new Array(12).fill(0);
    for (const [note, w] of [[r, 1], [r + third, 0.9], [r + 7, 0.9]]) {
      for (let i = 0; i < 12; i++) tpl[i] += w * NOTE_TPL[note % 12][i];
      tones[note % 12] += w;
    }
    CHORDS.push({ root: r, q, name: NOTES[r] + q, third, tpl: unit(tpl), tones: unit(tones) });
  }
}

// Matches a bar's 12-note profile against every major and minor chord.
function bestChord(raw, bassPc) {
  const c0 = Array.from(raw);
  // A loud bass note's 5th overtone sounds a major third above it and would turn minor chords
  // major. Take out roughly what it adds (about a tenth of the bass note's own strength).
  if (bassPc >= 0) c0[(bassPc + 4) % 12] = Math.max(0, c0[(bassPc + 4) % 12] - 0.12 * c0[bassPc]);
  // Drums and noise lift all 12 notes evenly; take that floor out too.
  const floor = Math.min(...c0);
  const c = unit(c0.map((x) => x - floor));
  if (c.some(Number.isNaN)) return null;
  let best = null;
  for (const ch of CHORDS) {
    let score = 0;
    for (let i = 0; i < 12; i++) score += c[i] * ch.tpl[i];
    if (ch.root === bassPc) score += 0.02;
    if (!best || score > best.score) best = { ...ch, score };
  }
  return best.score > 0.7 ? best : null;
}

const KK_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KK_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
// How well the notes fit each of the 24 keys, as { root, mode, score }.
function keyFits(c) {
  const corr = (x, y) => {
    const mx = x.reduce((a, b) => a + b) / 12, my = y.reduce((a, b) => a + b) / 12;
    let num = 0, dx = 0, dy = 0;
    for (let i = 0; i < 12; i++) { num += (x[i] - mx) * (y[i] - my); dx += (x[i] - mx) ** 2; dy += (y[i] - my) ** 2; }
    return dx && dy ? num / Math.sqrt(dx * dy) : 0;
  };
  const fits = [];
  for (let r = 0; r < 12; r++) {
    const rotated = Array.from({ length: 12 }, (_, i) => c[(r + i) % 12]);
    for (const [mode, profile] of [['major', KK_MAJOR], ['minor', KK_MINOR]]) fits.push({ root: r, mode, score: corr(rotated, profile) });
  }
  return fits;
}
function bestKey(fits) {
  let best = null;
  for (const f of fits) if (!best || f.score > best.score) best = f;
  return best && best.score > 0.3 ? best : null;
}

// Which mode the chords heard say a key on `root` is in, or null when they don't say clearly. The
// notes alone can't always tell D minor from D major; the chords around the home one can. hist is
// each chord's fading count (index root * 2, + 1 for a minor chord). Minor's votes: its i (counted
// half), iv, VI and III; major's: I, IV, vi and ii. The major V belongs to both, so it doesn't vote.
// A mode wins with 3 votes or more, a clear lead (over 1.25 times the other's, plus 1) and at least
// two of its four chords heard.
export function chordModeEvidence(hist, root) {
  const at = (offset, minor) => hist[((root + offset) % 12) * 2 + (minor ? 1 : 0)];
  const minor = [0.5 * at(0, true), at(5, true), at(8, false), at(3, false)];
  const major = [0.5 * at(0, false), at(5, false), at(9, true), at(2, true)];
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const strong = (a, b) => sum(a) >= 3 && sum(a) > 1.25 * sum(b) + 1 && a.filter((x) => x >= 0.75).length >= 2;
  return strong(minor, major) ? 'minor' : strong(major, minor) ? 'major' : null;
}

// Of key k and its relative (A minor and C major: the same notes, so how well the notes fit can't
// tell them apart, and the major key often fits a minor song a little better), the one whose tonic
// the music keeps coming back to, or null when that isn't clear. home is how much each key's tonic
// has been heard (index root * 2, + 1 for minor: see keyHome), its chord and its note in the bass. A
// side wins as a mode does in chordModeEvidence (3 votes or more, over 1.25 times the other's), and by
// more than one bar's worth (a chord and its bass, 2), so a loop that plays both tonic chords (Am F C
// G, heard from anywhere in it) is never clear either way, whichever came round last.
export function tonicOf(home, k) {
  if (!k) return null;
  const m = k.mode === 'minor' ? k.root : (k.root + 9) % 12, M = (m + 3) % 12;
  const minor = home[m * 2 + 1], major = home[M * 2];
  const clear = (a, b) => a >= 3 && a > 1.25 * b + 2;
  return clear(minor, major) ? { root: m, mode: 'minor' } : clear(major, minor) ? { root: M, mode: 'major' } : null;
}

// After the first eight bars, a key on another root takes over from the one shown only with a clear
// lead (margin) in how well the notes fit: small wins back and forth are a close call, not a key change.
export function preferCurrentKey(fits, candidate, current, bars, margin = 0.1) {
  if (!candidate || !current || bars <= 8 || candidate.root === current.root) return candidate;
  const previous = fits.find((f) => f.root === current.root && f.mode === current.mode);
  return previous && candidate.score - previous.score < margin ? previous : candidate;
}

// ---------------------------------------------------------------- onset detection

function pitchMap(lo, hi, hzPerBin) {
  const idx = [], pc = [], w = [], midi = [];
  for (let k = Math.ceil(lo / hzPerBin); k <= Math.floor(hi / hzPerBin); k++) {
    const m = 69 + 12 * Math.log2((k * hzPerBin) / 440);
    const r = Math.round(m);
    const weight = Math.cos(Math.PI * (m - r)) ** 2; // 1 on the note, 0 halfway to the next
    if (weight < 0.05) continue;
    idx.push(k); pc.push(((r % 12) + 12) % 12); w.push(weight); midi.push(r);
  }
  return { idx: Int32Array.from(idx), pc: Uint8Array.from(pc), w: Float32Array.from(w), midi: Int16Array.from(midi) };
}

function makeDetector(k, refractory, minRel, robust = false) {
  return { hist: [], sorted: new Float32Array(48), prevX: 0, prevThr: Infinity, last: -10, peak: 0, max: 1e-6, hits: 0, k, refractory, minRel, robust };
}

// Adaptive-threshold onset detector on a band's spectral flux. Returns hit strength (0 = no hit).
// A robust detector sets its threshold from the typical level between hits (median and spread
// of the middle half), so a run of loud hits (bass notes, say) can't lift it over quieter ones.
function detectOnset(d, x, t, allow) {
  const h = d.hist;
  const n = Math.max(1, h.length);
  let thr;
  if (d.robust && h.length >= 12) {
    const s = d.sorted.subarray(0, h.length);
    s.set(h);
    s.sort();
    const q1 = s[Math.floor(n / 4)], q2 = s[Math.floor(n / 2)], q3 = s[Math.floor((3 * n) / 4)];
    thr = q2 + d.k * ((q3 - q1) / 1.35);
  } else {
    let mean = 0, sq = 0;
    for (const y of h) { mean += y; sq += y * y; }
    mean /= n;
    thr = mean + d.k * Math.sqrt(Math.max(0, sq / n - mean * mean));
  }
  d.max = Math.max(x, d.max * 0.9995);
  d.peak *= 0.9997; // slowly forget, so a quieter section can still register
  thr += 0.06 * d.max;
  let strength = 0;
  const rising = allow && h.length >= 12 && x > thr && d.prevX <= d.prevThr && t - d.last > d.refractory;
  // A hit must reach a share of the voice's typical hit; keeps bass notes from posing as kicks.
  if (rising && !(d.hits >= 4 && x < d.minRel * d.peak)) {
    d.last = t;
    d.hits++;
    d.peak = d.peak ? d.peak * 0.9 + x * 0.1 : x;
    strength = clamp(x / d.peak, 0.2, 1.6);
  }
  d.prevX = x;
  d.prevThr = thr;
  h.push(x);
  if (h.length > 48) h.shift();
  return strength;
}

// ---------------------------------------------------------------- kick or bass?

// A low-pass filter (RBJ biquad) for the bottom end, below fc.
function lowPass(sr, fc = 200, q = Math.SQRT1_2) {
  const w = (2 * Math.PI * fc) / sr, a = Math.sin(w) / (2 * q), c = Math.cos(w), a0 = 1 + a;
  return { b0: (1 - c) / 2 / a0, b1: (1 - c) / a0, b2: (1 - c) / 2 / a0, a1: (-2 * c) / a0, a2: (1 - a) / a0 };
}

// The low end of buf (the long analyser's samples, newest last) between `from` and `to` seconds
// ago: through the low-pass filter c twice (4 poles: a riddim growl's harmonics, loud right up the
// mids, came through 2 enough to hide the sub's pitch under them, and every sub note was taken for
// a kick), thinned by dec, ready for lowPitch.
function lowSlice(buf, sr, c, dec, from, to) {
  const N = buf.length, start = Math.max(0, Math.round(N - from * sr)), end = Math.min(N, Math.round(N - to * sr)), out = [];
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, u1 = 0, u2 = 0, z1 = 0, z2 = 0;
  for (let i = Math.max(0, start - Math.round(0.02 * sr)); i < end; i++) { // start early so the filter settles
    const y = c.b0 * buf[i] + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1; x1 = buf[i]; y2 = y1; y1 = y;
    const z = c.b0 * y + c.b1 * u1 + c.b2 * u2 - c.a1 * z1 - c.a2 * z2;
    u2 = u1; u1 = y; z2 = z1; z1 = z;
    if (i >= start && (i - start) % dec === 0) out.push(z);
  }
  return out;
}

// How a sound in the low end struck, `ago` seconds back in buf: its first 15 ms's level against the
// 40 ms before it (jump), and the pitch over its first 35 ms (f0, 0 if none)
function lowStrike(buf, sr, c, dec, ago) {
  const rms = (x) => { let e = 0; for (const v of x) e += v * v; return Math.sqrt(e / Math.max(1, x.length)); };
  const fs = sr / dec, first = lowSlice(buf, sr, c, dec, ago, Math.max(0, ago - 0.035));
  const before = rms(lowSlice(buf, sr, c, dec, ago + 0.045, ago + 0.005));
  return { jump: rms(first.slice(0, Math.round(0.015 * fs))) / Math.max(1e-9, before), f0: lowPitch(first, fs).f };
}

// The kick detector (kickFrame): a kick is a broadband burst whose energy sweeps down through the low end, 190 Hz to 23 Hz in
// ~8 frames, one band after another; a bass note rises a little everywhere at once and stays. The mid analyser (4096 points,
// 11.7 Hz bins at 48 kHz) shows that sweep; the fast one's 47 Hz bins can't. 8 bands of its bins (at 48 kHz: 23-35, 47-59,
// 70-82, 94-117, 129-176, 188-270, 281-410, 422-645 Hz), and a logistic score on 40 numbers read from them around a frame: how
// far each band rose 2 and 5 frames after it over the level 2 before, how far that level sat under the band's highest of the
// last 2 s, and the band against the whole low end before and after. Fit on drum-stem kicks of 34 songs (htdemucs), checked
// cross-validated by song and on 21 songs it never saw: 76-80% of the kicks found at 90% precision, against 53% and 60% for
// lowDecide's kicks (backlog/research/kick-detector-nov1.md; bench/kd_*.py has the fit). Decided 6 frames (90 ms) after
// its frame, as lowDecide decides 90 ms after its onset.
const KICK_BANDS = [[2, 3], [4, 5], [6, 7], [8, 10], [11, 15], [16, 23], [24, 35], [36, 55]]; // (in 48 kHz bins of the mid analyser)
const KD = {
  W2: [-0.03120, -0.08438, -0.01860, 0.06210, 0.18013, 0.10050, 0.04530, 0.00182], // per band, low to high: the rise from c-2 to c+2 (dB)
  W5: [0.10228, 0.02597, 0.08845, -0.01542, -0.04323, -0.02561, -0.01206, -0.00969], // ... from c-2 to c+5
  WH: [0.08978, -0.09320, 0.08212, -0.01823, 0.05588, 0.04141, 0.05197, 0.03619], // the level at c-2 against its highest over c-132 .. c-3
  WP: [-0.06796, 0.06258, -0.01144, 0.06885, 0.07442, 0.04477, -0.00267, -0.00959], // the level at c-2 against the 8 bands' total then
  WQ: [-0.01002, 0.06818, 0.05542, 0.02938, -0.01430, -0.03840, -0.05535, -0.05056], // the level at c+5 against the total then
  bias: -0.69082,
  D: 5, // frames looked at after the candidate frame c
  theta: 0.6, // a kick when the score is at least this
  gap: 0.06, // seconds: no kick within this of the last one
  lag: 0.012, // a frame's time minus this is its kick's
  // A kick with no click, a sine swept down (an 808, the test songs' kick), scores twice, ~55 ms early and on time: the early
  // one on the frames after it alone, before the kick has reached the analyser (no band up this many dB from c-2 to c+2) or
  // the kick band's onset has come (none within KD.snap). Such a one waits this many frames, and goes if another comes
  // meanwhile. (A real kick of that kind, about 1 in 20 under 8 dB, and those the kick band's onsets missed, is filed late.)
  arrive: 8,
  wait: 6,
  // Its kick's time is the kick band's own onset (the fast analyser's, detectOnset's) when one is this near: that one is timed
  // to the attack, and the beat's grid is read from those onsets. Two of its kicks at one onset are one kick.
  snap: 0.055,
  ring: 160,
};
const newKickDet = () => ({ n: 0, L: Array.from({ length: KD.ring }, () => new Float32Array(8)), T: new Float32Array(KD.ring),
  tm: new Float64Array(KD.ring), s: new Float32Array(KD.ring), r2: new Float32Array(KD.ring), last: -10, held: null,
  onsets: [], snapped: -10 });

// Pitch (28-300 Hz; 0 if there's no clear one) and loudness of x, sampled at fs. (Down to 28: a
// riddim sub sits as low as C#1, 34.6 Hz, and below 35 there was no pitch to find, so a held sub
// note counted as a kick.)
function lowPitch(x, fs) {
  const n = x.length;
  let e = 0;
  for (const v of x) e += v * v;
  const rms = Math.sqrt(e / n), lo = Math.floor(fs / 300), hi = Math.min(Math.floor(fs / 28), n - 8);
  if (e <= 1e-12 || hi <= lo + 2) return { f: 0, rms, r: 0 };
  const r = new Float32Array(hi + 2);
  let max = 0;
  for (let L = lo; L <= hi; L++) {
    let s = 0, a = 0, b = 0;
    for (let i = 0; i + L < n; i++) { s += x[i] * x[i + L]; a += x[i] * x[i]; b += x[i + L] * x[i + L]; }
    r[L] = s / Math.sqrt(a * b || 1e-30);
    max = Math.max(max, r[L]);
  }
  // the first strong peak, so a multiple of the period isn't mistaken for it
  for (let L = lo + 1; L < hi; L++) {
    if (r[L] < 0.9 * max || r[L] < r[L - 1] || r[L] < r[L + 1]) continue;
    const p = r[L - 1], q = r[L + 1], den = p - 2 * r[L] + q;
    return { f: fs / (L + (den < 0 ? (0.5 * (p - q)) / den : 0)), rms, r: r[L] };
  }
  return { f: 0, rms, r: 0 };
}

// The bass's note now, for the bass line note by note (bassTrack): YIN (de Cheveigné and Kawahara)
// on the low end x, thinned to fs, its first w samples against the rest: the pitch (28-300 Hz; 0 if
// there's no clear one) and the loudness. lowPitch reads a hit once, at its start; this runs every
// frame on whatever the low end is doing, and YIN's running normalization keeps a held note from
// reading an octave off as it fades. d: a scratch array (256 long).
function bassYin(x, w, fs, d) {
  const tmin = Math.floor(fs / 300), tmax = Math.min(Math.floor(fs / 28), x.length - w - 1);
  let e = 0;
  for (let j = 0; j < w; j++) e += x[j] * x[j];
  const rms = Math.sqrt(e / w);
  if (e <= 1e-12 || tmax <= tmin + 2) return { f: 0, rms };
  let run = 0;
  d[0] = 1;
  for (let tau = 1; tau <= tmax; tau++) {
    let s = 0;
    for (let j = 0; j < w; j++) { const v = x[j] - x[j + tau]; s += v * v; }
    run += s;
    d[tau] = run > 0 ? (s * tau) / run : 1;
    // the first dip under 0.15, at its bottom
    const k = tau - 1;
    if (k > tmin && d[k] < 0.15 && d[k] <= d[tau]) {
      const p = d[k - 1], q = d[tau], den = p - 2 * d[k] + q;
      return { f: fs / (k + (den > 0 ? (0.5 * (p - q)) / den : 0)), rms };
    }
  }
  return { f: 0, rms };
}

// The bass tracker's state (bassTrack): its loudness yardstick (the loudest reading of late, fading),
// the recording's tuning (a running circular mean of how far its notes sit off the semitones), the
// note being held and when its readings were, and each bar's beats: how many readings each had, and
// how many of them each held note.
const newBassTrack = () => ({ ref: 0, c: 0, s: 0, run: { m: -1, n: 0, at: [] }, bars: new Map(), d: new Float32Array(256) });

function makeVoice(id) {
  // [turn a step on above this share of the busiest step, turn it off below this, bars to hold]
  const [onAt, offAt, holdBars] = { bd: [0.5, 0.3, 1], sd: [0.5, 0.3, 1], hhc: [0.35, 0.2, 2], hho: [0.4, 0.25, 2], vox: [0.4, 0.25, 1], bass: [0.45, 0.25, 1] }[id];
  return {
    id, onAt, offAt, holdBars,
    grid: new Float32Array(16), barGrid: new Float32Array(16), on: new Array(16).fill(false), shown: null, sig: null, sigN: 0,
    emptyBars: 0, stale: false,
    awayOff: 0, provisional: false, dropRun: null, returnAt: -99, // (the kick's set-aside line: kicks off it so far; the line written from a drop's first kicks, not yet checked against a bar; the run of such kicks; when the kick last came back after 3+ s)
    hitBar: new Int32Array(16).fill(-999), tok: new Array(16).fill(null),
    // (the hats' fallback: each step's hits over the last several bars, the last 4 bars' counts, and
    // whether what's shown is that steady subdivision rather than the steps learned)
    long: new Float32Array(16), counts: [], approx: false,
    four: false, back: false, // (the kick: four on the floor; the clap: 2 and 4 backbeat, see newBar)
    turned: 0, // (how far relabel has turned the steps in all, for codegen's calm)
    lastHit: { t: -10, step: -1 }, last: -10, prev: -10, lastKnown: -10, prevKnown: -10, busyN: 0, calmN: 0, tooBusy: false, here: false,
  };
}

// The spacing of a steady run of hits (on: the 16 steps): the 16ths', the 8ths' or the quarters' (1, 2 or 4 steps),
// whichever most of its hits have a neighbour at (the shorter on a tie, and 3 at least), or 0 for no run. Off-beat
// 8ths (2, 6, 10, 14) are a run a quarter apart. inRun: is step s inside it, with a hit that far on both sides?
function runOf(on) {
  let d = 0, most = 2;
  for (const k of [1, 2, 4]) {
    let n = 0;
    for (let x = 0; x < 16; x++) if (on[x] && on[(x + k) % 16]) n++;
    if (n > most) { most = n; d = k; }
  }
  return d;
}
function inRun(on, s, d = runOf(on)) {
  return d > 0 && on[(s + 16 - d) % 16] && on[(s + d) % 16];
}

// Listening for a song's first chord (see listenOpening). armed: the music about to start is a
// song from its start. half, prev: the note analysis summed over this half second and the one
// before. key: the key the chord is home in, once found.
const openingHalf = () => ({ c: new Float32Array(12), b: new Float32Array(12), n: 0 });
function newOpening(armed) {
  return { armed, from: null, halfAt: 0, half: openingHalf(), prev: null, chord: null, key: null };
}

// Small causal timing bank. Scores are evidence indices, not calibrated probabilities.
// Two pulse phases and four bar rotations per tempo preserve ambiguous alternatives.
export function timingHypotheses(onsets, tonal, t, bpms) {
  const mod = (x, n) => ((x % n) + n) % n;
  const hits = onsets.filter((o) => o.t > t - 12 && o.t <= t && (o.id === 'bd' || o.id === 'sd'));
  const weight = (o) => Math.min(o.s, 1.5) * (o.id === 'sd' ? 1.25 : 1);
  const change = (a, b) => {
    const x = Math.hypot(...a), y = Math.hypot(...b);
    return x && y ? Math.max(0, 1 - a.reduce((v, z, i) => v + z * b[i], 0) / (x * y)) : 0;
  };
  const out = [];
  for (const bpm of bpms) {
    if (!(bpm >= 60 && bpm <= 200)) continue;
    const P = 60 / bpm, phases = [];
    for (let k = 0; k < 64; k++) {
      const at = k * P / 64;
      const score = hits.reduce((sum, o) => {
        const x = (o.t - at) / P, d = x - Math.round(x);
        return sum + weight(o) * Math.exp(-0.5 * (d / .07) ** 2);
      }, 0);
      phases.push({ at, score });
    }
    phases.sort((a, b) => b.score - a.score);
    const chosen = phases.filter((a, i) => !i || Math.abs(mod((a.at - phases[0].at) / P + .5, 1) - .5) > .3).slice(0, 2);
    for (const { at } of chosen) {
      const K = [0, 0, 0, 0], S = [0, 0, 0, 0], H = [0, 0, 0, 0], C = [0, 0, 0, 0];
      let aligned = 0, total = 0;
      for (const o of hits) {
        const f = (o.t - at) / P, b = Math.round(f), w = weight(o);
        total += w;
        if (Math.abs(f - b) > .15) continue;
        aligned += w;
        (o.id === 'bd' ? K : S)[mod(b, 4)] += Math.min(o.s, 1.5);
      }
      const frames = new Map();
      for (const r of tonal) {
        if (r.t < t - 16 || r.t > t) continue;
        const b = Math.floor((r.t - at) / P), f = mod((r.t - at) / P, 1);
        if (f < .2 || f > .8) continue; // avoid FFT windows straddling the change
        let v = frames.get(b);
        if (!v) frames.set(b, v = { c: Array(12).fill(0), b: Array(12).fill(0), e: 0, n: 0 });
        for (let i = 0; i < 12; i++) { v.c[i] += r.c[i]; v.b[i] += r.b[i]; }
        v.e += r.e; v.n++;
      }
      const stepAt = (b) => {
        const before = [-4, -3, -2, -1].map((k) => frames.get(b + k));
        const after = [0, 1, 2, 3].map((k) => frames.get(b + k));
        if (!before.every(Boolean) || !after.every(Boolean)) return 0;
        const db = (v) => 10 * Math.log10(v.e / v.n + 1e-12);
        const mean = before.reduce((sum, v) => sum + db(v), 0) / 4;
        return Math.max(Math.min(...after.map(db)) - mean, mean - Math.max(...after.map(db)));
      };
      for (const [b, v] of frames) {
        const prev = frames.get(b - 1);
        if (!prev) continue;
        H[mod(b, 4)] += .75 * change(v.b, prev.b) + .25 * change(v.c, prev.c);
        // A sustained level step, only after hearing all four following beats, at its peak beat.
        const step = stepAt(b);
        if (step >= 4 && step >= stepAt(b - 1) && step >= stepAt(b + 1)) C[mod(b, 4)] += Math.min(6, step - 3);
      }
      const pulseSupport = total ? aligned / total : 0;
      for (let d = 0; d < 4; d++) {
        const accent = K[d] + .5 * K[(d + 2) % 4] + S[(d + 1) % 4] + S[(d + 3) % 4] - .5 * (S[d] + S[(d + 2) % 4]);
        out.push({ bpm, anchor: at, down: d, pulseSupport, score: accent + 3 * H[d] + 2 * C[d],
          evidence: { kick: K[d], backbeat: S[(d + 1) % 4] + S[(d + 3) % 4], change: H[d], section: C[d] }, hits: hits.length });
      }
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------- the engine

// makeKit: kit.js's createKit, handed in by the app (this file loads on its own in tools, with no imports); without it the engine measures no kit and the code says the 909
export function createEngine({ fast, mid, slow, sampleRate: sr, ledger = createEventLedger({ sampleRate: sr, startTime: nowSec() }), makeKit = null }) {
  const hzFast = sr / fast.fftSize, hzMid = sr / mid.fftSize, hzSlow = sr / slow.fftSize;
  const fastBand = (lo, hi) => [Math.max(1, Math.round(lo / hzFast)), Math.min(fast.frequencyBinCount - 1, Math.round(hi / hzFast))];
  const midBand = (lo, hi) => [Math.round(lo / hzMid), Math.round(hi / hzMid)];
  const chromaLo = Math.ceil(100 / hzSlow), chromaHi = Math.floor(4000 / hzSlow);

  // What each of the last HIST ticks heard (the time, the level and the fast analyser's spectrum), as a ring, so a
  // picture that moves by steps of its own (clock.js simulate) can ask for the spectrum and the level as they were at
  // the time of its step, not as they are now: see dbAt and levelAt.
  const HIST = 256, histT = new Float64Array(HIST).fill(-Infinity), histLevel = new Float32Array(HIST), histDb = new Float32Array(HIST * fast.frequencyBinCount), histWave = new Float32Array(HIST * fast.fftSize), histMid = new Float32Array(HIST * mid.frequencyBinCount), histChroma = new Float32Array(HIST * 12), histSilent = new Uint8Array(HIST), histTempo = new Float64Array(HIST * 7), histSeen = new Float64Array(HIST * 2), histHere = new Uint8Array(HIST), histHits = new Float64Array(HIST * 7); // (tempo: locked, bpm, P, t0, n0, down, renumber; seen: when the bass and the chords were last found; here: a bit a part, present(); hits: when the last kick, snare, closed hat, open hat and bass note were, the bass note's pitch, when the last drop was)
  let histN = 0; // how many have been written: the newest is (histN - 1) % HIST
  // The learned structures (each part's pattern, whether it is too busy to be one, the bar's chords and bass notes) change at
  // events: a bar line, a pattern learned. A picture stepping at its own times must see them as they were at each step, not as
  // they are now, so each change is logged, stamped with the tick that saw it (logLearned, learnedAt).
  const learnedLog = [];
  const histAt = (t) => {
    // the newest tick at or before t (the oldest kept, for a time before them all)
    let i = histN - 1, found = -1;
    for (let k = 0; k < Math.min(histN, HIST); k++, i--) {
      const at = ((i % HIST) + HIST) % HIST;
      if (histT[at] <= t) { found = at; break; }
      found = at; // (so far, the oldest seen)
    }
    return found;
  };

  const eng = {
    sr, hzFast, hzSlow, ledger,
    lag: slow.fftSize / 2 / sr, // the note analysis hears each moment about half a window late
    // all: every instrument's onsets together, for a tempo when the drums don't give one
    band: { bd: fastBand(40, 130), sd: fastBand(1100, 5200), hh: fastBand(7000, 15000), all: fastBand(100, 11000), body: fastBand(800, 3000), thump: fastBand(150, 400), click: fastBand(2000, 6000), ring: fastBand(2000, 14000) },
    leadBand: midBand(300, 2000),
    fastDb: new Float32Array(fast.frequencyBinCount),
    midDb: new Float32Array(mid.frequencyBinCount),
    slowDb: new Float32Array(slow.frequencyBinCount),
    time: new Float32Array(fast.fftSize),
    slowTime: new Float32Array(slow.fftSize),
    lp: lowPass(sr),
    dec: Math.max(1, Math.round(sr / 6000)), // the low end, thinned to ~6 kHz for its pitch
    // A sound taken for a kick that's a bass note changing (see lowDecide): it jumped less than
    // this (its first 15 ms against the 40 ms before), was softer than this onset strength, and
    // starts under this pitch. Fit on the onset logs of 22 songs (bass notes off the beat start at
    // 45-60 Hz and barely jump; kicks jump 2-12x, or read at the pitch's floor, ~30 Hz; Calling
    // For You's kicks read 78-89 Hz). Three live runs of each: the kick line showed 67% of the
    // time against 59% (Starships 6 -> 78%, Show Me Love 36 -> 73%). null turns it off.
    // placeHeld: a kick under a note that keeps ringing (the low end stays loud, so it takes the
    // held path below) still belongs on the kick line when it lands on a beat, once two beats of
    // the bar are already kicks. A four-on-the-floor kick under a held bass barely punches, and
    // the beat it missed stays missing; a song with one kick on the bar (dubstep) isn't filled in.
    // Off with the rest of kickFix.
    kickFix: { demoteJump: 1.9, demoteS: 1.1, demoteF: 75, placeHeld: true },
    // The kicks of the kick line, the drop and the pump from the kick detector (kickFrame), at 44.1 and 48 kHz (its bands are
    // the mid analyser's bins; other rates keep lowDecide's). lowDecide still sorts what the kick band struck into bass notes
    // and hits for the timing, as before, so the tempo and the bar hear what they always heard. false: lowDecide's kicks.
    kickDet: sr >= 44000 && sr <= 48000,
    // (the detector's 8 bands in this rate's bins)
    kickBands: KICK_BANDS.map(([a, b]) => [Math.round((a * 48000) / sr), Math.round((b * 48000) / sr)]),
    // The first lock against the 4:3 misreading: a syncopated riff's dotted 8ths read as the beat of
    // a tempo a third faster (Gypsy Woman's intro at 160 for its 120, Sunset Lover at 121 for its 91,
    // Starships at 165 for its 125, Starboy at 124 for its 93), and the lock held it for 15 s to the
    // whole song. At the first lock the bars are asked where they repeat (repeats): at 3:4 of the
    // tempo by `margin` more, that's the tempo (only that way: the misreading always runs fast, and
    // the bars of a slow song's intro, Sunset Lover's, can repeat at 4:3 by chance); about as well at
    // 3:4 or 4:3 (within `tie`), it waits, up to `wait` seconds, for the song to say.
    // Once locked, a sure reading at 4:3 or 3:4 whose grid the hits fit `fit43` times as well (in 6
    // of the drums' last 12 readings) changes it, as 3:2 does at 1.5. null turns it all off.
    timingBank: true,
    tempoFix: { margin: 0.1, tie: 0.02, wait: 6, fit43: 1.25 },
    // Four on the floor, for the kick line (newBar): written once the three strongest beats each have at least `beat`
    // of the busiest step's weight, and more than `over` times any step between the beats, with the fourth beat at
    // `fourth` or more ([to start it, to keep it]). A step between the beats then goes in only at `between` of the
    // busiest step (and out again under the second number). null turns it off.
    fourFloor: { beat: [0.5, 0.3], fourth: [0.15, 0.05], over: [1, 0.8], between: [0.9, 0.7] },
    lg: new Float32Array(fast.frequencyBinCount),
    prevLg: new Float32Array(fast.frequencyBinCount),
    prevDb: new Float32Array(fast.frequencyBinCount),
    prevMidMag: new Float32Array(mid.frequencyBinCount),
    frameChroma: new Float32Array(12),
    frameBass: new Float32Array(12),
    prefix: new Float64Array(chromaHi - chromaLo + 18),
    bassMap: pitchMap(35, 220, hzSlow),
    on: { drop() {}, kick() {}, newSong() {} },
    // What's known about the song from outside: whether there is one (a title from Windows, a
    // file, the demo) and whether Windows says it's playing. Set by the app.
    song: () => ({ known: false, playing: false }),
    // What was learned the last time this song played (song-memory.js, set by the app): { bpm, parts: { bd|sd|hhc|hho: 16 booleans } }, used only as provisional: a tempo reading that
    // agrees with it locks at once, and a part's line comes in on its second hit on the steps it had, then every bar is checked against what is heard (see place(), patternCheck()).
    prior: null,
    priorUse: {},
    events: [],
    tick: 0,

    // top: what comes next is a song from its start (a file, the demo, a new song from Windows),
    // so its first chord is worth listening for (see listenOpening)
    reset({ top = false } = {}) {
      this.resets = (this.resets | 0) + 1; // (how many times it has started over: a rebuild of the song, X's or O's, is of the tape since the last one, and is only that song's while this is the same number)
      this.priorUse = {};
      learnedLog.length = 0; // (a new song: what was learned of the last is no longer a thing to look back at)
      this.det = {
        bd: makeDetector(1.5, 0.12, 0.3, true), // bass notes get sorted out afterwards (lowDecide)
        sd: makeDetector(1.9, 0.09, 0.35, true),
        hh: makeDetector(1.6, 0.045, 0, true),
        lead: makeDetector(2.5, 0.1, 0.3, true),
      };
      this.v = Object.fromEntries(PARTS.map((id) => [id, makeVoice(id)]));
      this.onsets = filed();
      this.taps = [];
      this.firstTap = null;
      this.tape?.reset(this.tempo?.down); // (the bar's start in the song that's ending)
      // the whole spectrum's onset strength, frame by frame, for the last 11 seconds (fluxTempo)
      this.fluxT = [];
      this.fluxV = [];
      this.fluxFresh = true;
      // renumber: how far the step numbers have moved in all (see relabel); the blocks follow it.
      // clearAt: when the drums last gave a clear tempo reading; fbpm, frun: the whole sound's
      // tempo and how many good readings running have agreed on it; fseen: its readings of the
      // last few seconds ({ t, bpm, ok }) (fluxUpdate). drumRun: the drums' readings lately, running
      // at one tempo ({ t, bpm, conf, fit }), clear or not; agreeN, agreeBpm: how many times running
      // the two readings have agreed, and on what (fluxUpdate). better: the drums' last 12 readings
      // since the lock, the tempo of each that a 3:2 tempo fits better, else 0; drift: how far the drums' sure readings
      // running sit off the tempo held, as shares (tempoUpdate)
      this.phaseHits = [];
      this.tempo = { bpm: 0, shown: 0, P: 0, t0: 0, n0: 0, locked: false, cand: 0, candN: 0, down: 0, downCand: 0, downN: 0, downHeld: 0, half: null, halfCand: 0, halfN: 0, halfOff: 0, halfSeen: false, halved: false, ringTop: -Infinity, renumber: 0, slotCand: 0, slotN: 0, unclearN: 0, clearAt: -10, fbpm: 0, frun: 0, fseen: [], byFlux: false, drumRun: [], agreeN: 0, agreeBpm: 0, better: [], drift: [], heard: [] };
      this.tonalTiming = []; this.timingTemps = []; this.hypotheses = [];
      this.repAt = -1;
      this.repCache = new Map();
      this.kickB = new Float32Array(4);
      this.snareB = new Float32Array(4);
      this.changeB = new Float32Array(4);
      // a new section (a drop landing, a breakdown) starts on a bar's 1: the level summed over each beat, the last
      // 12 beats' levels (dB), and the votes for each beat of 4 (sectionB) from where a level change held a bar
      this.beatE = 0; this.beatEn = 0; this.beatDb = []; this.sectionB = new Float32Array(4); this.secCand = null;
      // the snare's ring on each beat of 4 and how well it holds (snareRing): the medians of the
      // last 8 readings of each (ringH, holdH), how many beats each has been measured on, from the
      // 2-14 kHz loudness of the last 1.2 seconds, frame by frame; ringBeat: the beat waiting to be
      // measured
      this.ringB = new Float32Array(4);
      this.holdB = new Float32Array(4);
      this.ringH = [[], [], [], []];
      this.holdH = [[], [], [], []];
      this.ringN = new Uint16Array(4);
      this.ringT = [];
      this.ringV = [];
      this.ringBeat = null;
      this.halveFor = null; // (half-time just found at a fast tempo: see halve)
      this.beatChroma = new Float32Array(12);
      this.prevBeatChroma = null;
      this.beatBass = new Float32Array(12);
      this.prevBeatBass = null;
      this.bassF0 = 0;
      this.barChroma = new Float32Array(12);
      this.barCover = 0; // (the bar's readings that found a tonal peak: MIN_COVER, harmonyBar)
      this.barBass = new Float32Array(12);
      this.bassMidi = new Float32Array(128);
      this.tune = { c: 0, s: 0, est: 0 }; // (see tuning)
      this.barFrames = this.bassFrames = 0;
      this.free = { sound: 0, last: null, n: 0, on: false, win: FREE_WIN, hist: [], pending: [] }; // (the free chord grid of a song with no beat: see freeGrid)
      this.bassSeen = this.chordSeen = -10;
      this.stepChroma = new Float32Array(12);
      this.stepN = 0;
      this.lastCol = 0;
      this.rollCols = [];
      this.slots = [null, null, null, null];
      this.lastChord = null;
      this.keyReset();
      this.opening = newOpening(top);
      this.resetAt = nowSec();
      this.level = 0;
      this.loud ??= 0; this.quiet = null; this.levelT = null; // (the level heard lately, for what counts as sound: see frame)
      this.lastSound = nowSec();
      this.lastSilentAt = -1;
      this.silent = false;
      this.lastKick = this.lastKickKnown = -10;
      this.lowPending = this.bassCheck = null;
      this.lastBassHit = null;
      this.bt = newBassTrack();
      this.bassBeats = [null, null, null, null]; // each slot's bass note by the beat (harmonyBar)
      this.bassSteps = [null, null, null, null]; // each slot's bass note by the 16th (harmonyBar): the live bass line's riff
      this.lowE = 0;
      this.lastDrop = this.lastDropKnown = -99;
      this.nextTempo = 0;
      this.hhE = 0;
      this.hhPending = null;
      this.hhDurs = [];
      this.kit = makeKit ? makeKit() : null; // (the drum kit this song's drums sound most like: kit.js)
      this.kitQ = makeKit ? [] : null; // (kicks filed, to be measured once their tails are in)
      this.hhHit = { t: -10, step: -1, known: -10 };
      this.knobAcc = { bass: 0, chords: 0, hh: 0, n: 0 };
      this.knobs = { bassLpf: 600, chordLpf: 2400, hhGain: 0.5, hhMax: 1e-9 };
      // the bass's sound (bassBright, wobbleCheck): its brightness a moment at a time for the last
      // 6 seconds (and its low end's and mids' levels), its deep sub and all of it over the bar;
      // what it sounds like (wobble: 0, or how
      // many filter sweeps a beat: 2 the 8ths, 3 triplets, 4 the 16ths; sub: deep sub's share of
      // it), and the bars running that have agreed on a change of wobble
      this.wobT = [];
      this.wobV = [];
      this.wobL = [];
      this.wobM = [];
      this.subAcc = { sub: 0, all: 0 };
      this.bassSound = { wobble: 0, sub: 0 };
      this.wobRun = { rate: 0, n: 0 };
      // sidechain pumping (pumpCheck): the 800-3000 Hz band's level for the last 2 seconds, kicks
      // waiting to be measured, how far it dipped under each (dB), whether it pumps and how deep
      this.bodyT = [];
      this.bodyV = [];
      this.pumpKicks = [];
      this.pumpDips = [];
      this.kd = newKickDet(); // (the kick detector's last 160 frames of the low end's bands)
      this.pump = 0;
      this.ducking = false;
      this.duckDepth = 0.5;
      this.rollDirty = true;
      this.resetClocks();
      this.prevLg.fill(0);
      this.prevMidMag.fill(0);
    },

    resetClocks() {
      this.bar = this.step = this.beat = null;
      this.hBar = this.hStep = this.hBeat = null;
    },
    // The same song played on after a pause (a file paused and played again): the beat's grid and the hits it was found
    // from go on by the gap together, and the beats and bars are counted afresh. (The grid moved alone left the last 20 s
    // of hits off it by the gap, and with the lock under 10 s old they outvoted the new ones: the beat went a 16th or half
    // a beat wrong for 3 to 20 s. The counts, which only go forward, stalled till they caught up with where they had run on
    // into the pause.)
    resume(gap) {
      if (!this.tempo.locked) return;
      this.tempo.t0 += gap;
      for (const o of this.onsets) o.t += gap;
      for (const o of this.phaseHits) o.t += gap;
      this.resetClocks();
    },

    frame(t, audioT) {
      this.ledger?.cover(t, audioT);
      fast.getFloatFrequencyData(this.fastDb);
      fast.getFloatTimeDomainData(this.time);
      if (this.kickDet) mid.getFloatFrequencyData(this.midDb); // (every frame for the kick detector; else lead() reads it every other)
      const fresh = audioT === undefined || audioT !== this.lastAudioT; // (sound that arrived since the last frame: see below)
      let ss = 0;
      for (const s of this.time) ss += s * s;
      const rms = Math.sqrt(ss / this.time.length);
      this.level = Math.max(rms, this.level * 0.9);
      { const at = histN++ % HIST; histT[at] = t; histLevel[at] = this.level; histDb.set(this.fastDb, at * this.fastDb.length); histWave.set(this.time, at * this.time.length); histMid.set(this.midDb, at * this.midDb.length); histChroma.set(this.frameChroma, at * 12); histSilent[at] = this.silent ? 1 : 0; const T = this.tempo, k = at * 7; histTempo[k] = T.locked ? 1 : 0; histTempo[k + 1] = T.bpm; histTempo[k + 2] = T.P; histTempo[k + 3] = T.t0; histTempo[k + 4] = T.n0; histTempo[k + 5] = T.down; histTempo[k + 6] = T.renumber; histSeen[at * 2] = this.bassSeen; histSeen[at * 2 + 1] = this.chordSeen; let here = 0; if (this.v) for (let i = 0; i < PARTS.length; i++) if (this.present(PARTS[i], t)) here |= 1 << i; histHere[at] = here; if (this.v) { const h = at * 7; histHits[h] = this.lastKick; histHits[h + 1] = this.v.sd.lastHit.t; histHits[h + 2] = this.v.hhc.lastHit.t; histHits[h + 3] = this.v.hho.lastHit.t; histHits[h + 4] = this.lastBassHit?.t ?? -10; histHits[h + 5] = this.lastBassHit?.f0 ?? 60; histHits[h + 6] = this.lastDrop; } else histHits.fill(-10, at * 7, at * 7 + 7); }
      this.beatE += rms * rms; this.beatEn++;
      // What counts as sound follows the level heard: 15% of the loudest lately (a peak halving in 7 s), but never under
      // twice the quietest (a floor rising 3 dB a second, so a room's hiss through a microphone is silence still) nor
      // -60 dBFS, and never over the old fixed line, 0.004 (-48 dBFS), so a song at an ordinary level is heard exactly as
      // before. A source 40 dB down (a microphone across a room, an app turned right down) was silence most of the time,
      // and its beat was lost. (5% and -70 dBFS let quiet talk between songs through a microphone count as sound: no
      // silence reset, and a drop on the next song's first kick.) The peak carries over a reset: a new song is the same
      // source at the same level.
      const dt = this.levelT === null ? 0 : Math.min(0.5, Math.max(0, t - this.levelT));
      this.levelT = t;
      this.loud = Math.max(rms, this.loud * 0.5 ** (dt / 7));
      this.quiet = Math.min(rms, Math.max(1e-6, this.quiet ?? rms) * 10 ** ((3 * dt) / 20));
      if (rms > Math.min(0.004, Math.max(0.001, 0.15 * this.loud, 2 * this.quiet))) this.lastSound = t;
      const wasSilent = this.silent;
      this.silent = t - this.lastSound > 1.2;
      // A long gap usually means a new song: start learning from scratch. (Unless Windows says the
      // same song is still playing: then it's a quiet part, and the beat carries on after it.)
      if (this.silent && t - this.lastSound > (this.song().playing ? 20 : 4) && this.tempo.locked) {
        this.note('silence reset');
        this.reset();
        this.lastSound = t - 4.1;
        this.silent = true;
        this.on.newSong();
        return;
      }
      if (this.silent) { this.tempo.provisional=null; this.lastSilentAt = t; this.recordTiming(t); this.logLearned(t); return; }
      if (wasSilent) {
        this.prevLg.fill(0);
        this.prevDb.set(this.fastDb);
        this.prevMidMag.fill(0);
        this.kd = newKickDet(); // (its 2 s of the bands' highest levels would be the last song's)
        // music starting after a silence: likely a song from its start (unless its first chord
        // was already heard)
        if (!this.opening.chord) this.opening = newOpening(true);
      }

      const lg = this.lg, prev = this.prevLg, db = this.fastDb;
      // how much the thump (150-400 Hz) and the click (2-6 kHz) rose since the frame before, in dB
      // over their bins: a kick's attack lifts one or both (lowDecide: a kick on a bass note). Of the
      // test songs' kicks on a held note, 38 of 40 rose over 10 dB in the thump or 6 in the click
      // (an 808 has hardly any click); of a riddim sub's 147 pulses under its growl, 21. Both at
      // once (8 and 3) kept only 30 of the kicks, and pop's and intro's kick lines lost a step.
      const riseDb = ([a, b]) => { let r = 0; for (let k = a; k <= b; k++) r += Math.max(-160, db[k]) - Math.max(-160, this.prevDb[k]); return r / (b - a + 1); };
      const thump = riseDb(this.band.thump), click = riseDb(this.band.click);
      this.prevDb.set(db);
      for (let k = 0; k < lg.length; k++) lg[k] = db[k] > -160 ? Math.log1p(1000 * 10 ** (db[k] / 20)) : 0;
      const flux = ([a, b]) => {
        let s = 0;
        for (let k = a; k <= b; k++) { const d = lg[k] - prev[k]; if (d > 0) s += d; }
        return s;
      };
      const fBd = flux(this.band.bd), fSd = flux(this.band.sd), fHh = flux(this.band.hh);
      // A clap or snare lifts nearly every bin of its band at once (a chord or a voice lifts a
      // few), and lifts its band more than the hi-hat band (an open hat is the reverse). "Lifts"
      // is relative to the average rise, so it works at any volume.
      const sdBins = this.band.sd[1] - this.band.sd[0] + 1, hhBins = this.band.hh[1] - this.band.hh[0] + 1;
      let cover = 0;
      const rise = Math.max(0.02, (0.3 * fSd) / sdBins);
      for (let k = this.band.sd[0]; k <= this.band.sd[1]; k++) if (lg[k] - prev[k] > rise) cover++;
      this.sdCover = cover / sdBins;
      this.sdVsHh = fSd / sdBins / ((fHh + 1e-6) / hhBins);
      // A kick puts new energy into the bottom end. (As one dies away its pitch slides down through
      // the lowest bins, which can lift one bin alone; the total keeps falling, so that isn't a hit.)
      let lowE = 0;
      for (let k = 0; k <= this.band.bd[1] + 1; k++) lowE += 10 ** (db[k] / 10);
      const louder = lowE > 1.3 * (this.lowE || 0);
      this.lowE = lowE;
      let hhE = 0;
      for (let k = this.band.hh[0]; k <= this.band.hh[1]; k++) hhE += 10 ** (db[k] / 10);
      this.hhE = hhE;
      let ringE = 0;
      for (let k = this.band.ring[0]; k <= this.band.ring[1]; k++) ringE += 10 ** (db[k] / 10);
      this.ringT.push(t);
      this.ringV.push(10 * Math.log10(ringE + 1e-12));
      // (every one gone that's older than the window, not one a frame: after a pause in the music the
      // ones from before it stayed on, seconds of them)
      while (this.ringT[0] < t - 1.2) { this.ringT.shift(); this.ringV.shift(); }
      let bodyE = 0;
      for (let k = this.band.body[0]; k <= this.band.body[1]; k++) bodyE += 10 ** (db[k] / 10);
      this.bodyT.push(t);
      this.bodyV.push(10 * Math.log10(bodyE + 1e-12));
      while (this.bodyT[0] < t - 2) { this.bodyT.shift(); this.bodyV.shift(); }
      this.pumpCheck(t);
      // (not the first frame after a reset or a silence: everything rises from nothing there).
      // Timed by the audio clock where there is one (audioT): the sound arrives in uneven slices
      // of 8 to 21 ms between these 15 ms ticks, and timing each onset by the tick blurred the beat
      // by several ms, enough to take a third off a soft song's pulse.
      if (this.fluxFresh || wasSilent) this.fluxFresh = false;
      else if (audioT === undefined || audioT !== this.lastAudioT) {
        let at = t;
        if (audioT !== undefined) {
          const off = t - audioT;
          this.audioOff = this.audioOff === undefined || Math.abs(off - this.audioOff) > 0.2 ? off : this.audioOff + 0.02 * (off - this.audioOff);
          at = audioT + this.audioOff;
        }
        this.fluxT.push(at);
        this.fluxV.push(flux(this.band.all));
        while (this.fluxT[0] < t - 11) { this.fluxT.shift(); this.fluxV.shift(); }
      }
      this.lastAudioT = audioT;
      prev.set(lg);

      const D = this.det;
      const sBd = detectOnset(D.bd, fBd, t, louder);
      // Something new in the kick band: a kick, or a bass note? That's decided once 90 ms of it
      // has been heard (or sooner if the next one comes first); the visuals pulse right away.
      if (this.lowPending && (sBd || t - this.lowPending.t >= 0.09)) this.lowDecide(t);
      if (this.bassCheck && t - this.bassCheck.t >= 0.19) this.bassUnderKick(t);
      if (sBd) {
        this.on.kick(sBd);
        this.lowPending = { t, s: sBd, punch: thump > 10 || click > 6 };
        if (this.kickDet) { const o = this.kd.onsets; o.push(t); while (o[0] < t - 0.5) o.shift(); } // (for kickFile's time)
      }
      // (a frame with no new sound would read the same bands again, and the detector counts in frames)
      if (this.kickDet && fresh) this.kickFrame(t);
      // And a clap or snare is a burst of noise, so it lifts the top end with it: a guitar chop, a
      // keyboard stab or a sung note rises in this band alone (sdVsHh 10 and up), and lifts fewer of
      // its bins at once (measured on songs: claps 0.8 to 0.9 of them, those 0.65 to 0.75).
      const sSd = detectOnset(D.sd, fSd, t, this.sdCover > 0.72 && this.sdVsHh > 0.9 && this.sdVsHh < 10);
      if (sSd) this.clap(t, sSd, fSd / D.sd.max);
      const sHh = detectOnset(D.hh, fHh, t, true);
      if (sHh) this.hhOnset(t, sHh);
      this.hhTrack(t);
      this.kitTick(t);
      this.bassTrack(t);
      // Drum hits need every tick (~66 a second). The long note analysis (a 16384-point FFT)
      // only needs about 22 a second and the melody one about 33, which saves most of the work.
      this.tick = (this.tick + 1) % 6;
      if (this.tick % 3 === 0) this.pitch(t); // before lead(): it finds the bass note lead() ignores
      if (this.tick % 2 === 0) this.lead(t);
      this.clock(t);
      // the hits of the last 20 seconds are all that's looked at; trimmed here, for every kind (hats
      // and bass notes come in by other ways than onset(), and a long stretch of only those grew
      // the list without end)
      while (this.onsets.length && this.onsets[0].t < t - 20) this.onsets.shift();
      if (t >= this.nextTempo) {
        this.nextTempo = t + 0.5;
        this.estimateTempo(t);
        this.fluxUpdate(t);
      }
      this.recordTiming(t);
      this.logLearned(t);
    },

    // Snapshot only changed timing decisions, after all phase/downbeat corrections this frame.
    recordTiming(t) {
      const T = this.tempo;
      this.ledger?.timing(t, { locked: T.locked, bpm: T.bpm, anchorSample: this.ledger.sample(T.t0),
        anchorBeat: T.n0, downbeat: T.down, meter: [4, 4], downbeatConfidence: T.barConfidence ?? null,
        acousticConfidence: null, timingConfidence: T.pulseConfidence ?? null, provisional: T.provisional ?? null, confidenceKind: 'uncalibrated-evidence-index', status: 'inferred' });
    },

    // Where time t falls: bar number and step (0-15), or null if the beat isn't known yet.
    placeAt(t) {
      const T = this.tempo;
      if (!T.locked) return null;
      const beatF = T.n0 + (t - T.t0) / T.P;
      const pos = ((beatF - T.down) / 4) * 16, q = Math.round(pos);
      const bar = Math.floor(q / 16);
      return { bar, step: q - bar * 16, off: pos - q, beatF };
    },

    // Records a hit for a voice in the 16-step grid of the bar it falls in.
    place(id, t, s, tok = null, w = Math.min(1, 2 * s)) {
      this.ledger?.event(t, { parts: [{ part: id, confidence: null }], strength: s,
        pitchClass: tok === null ? null : +tok, midi: null, cents: null,
        acousticConfidence: null, timingConfidence: null, status: 'observed', kind: 'onset' });
      if (id === 'bd' && this.kitQ && this.kitQ.length < 6) this.kitQ.push(t);
      const v = this.v[id];
      v.prev = v.last;
      v.prevKnown = v.lastKnown;
      v.last = t;
      v.lastKnown = nowSec(); // (when it was filed: see lastHitAt)
      if (id === 'bd' && v.prev > 0 && t - v.prev > 3) v.returnAt = t; // (the kick back after 3+ s without one: a drop, a build-up's end, whatever the drop call thought of it)
      const p = this.placeAt(t);
      if (!p || Math.abs(p.off) > 0.38) { v.lastHit = { t, step: -1, known: nowSec() }; return; }
      // The kick back after a break, on the line it had before it (a breakdown, then the drop: nearly always the same beat): its
      // second kick on that line's steps brings the line back, so the code plays from the drop's first beats instead of
      // relearning the pattern for two bars or more (Glue's drop: muted 6 s). One kick off the line is a stray (Turn Down for What: one weak kick threw
      // it out); it goes when the kicks off it, two or more, outnumber the kicks on it (as the line from last time does below).
      if (id === 'bd' && v.away && !v.shown) {
        if (!v.away[p.step]) { if (++v.awayOff >= 2 && v.awayOff > v.awayN) v.away = null; }
        else if (++v.awayN >= 2) {
          for (let s = 0; s < 16; s++) { v.on[s] = v.away[s]; if (v.away[s]) v.grid[s] = Math.max(v.grid[s], 1); }
          v.shown = v.away.slice();
          v.sig = v.on.join();
          v.sigN = v.holdBars;
          v.stale = false;
          v.emptyBars = 0;
          v.away = null;
        }
      }
      // A drop with no kick line (the build-up's was thrown out, or never written): the drop's first kicks, on the beat and a beat apart, write the four on the
      // floor at once, from the third (Animals: the line live at about 155.45 s, not 156.33). Not from the second: two kicks a beat apart after a quiet stretch are common in a
      // break (Kernkraft 400 at 56.57 s, 12 s before its drop, wrote bd*4 into the break that way); three in a row are not. It is provisional: newBar looks at it again at the bar's end and throws it out if
      // the bar does not bear it out. A drop call alone brings in nothing: 9 PM's drop is called at its big hit, 1.3 s before any kick, and a kick line written
      // in a breakdown was a bug before (the note in newBar); it takes the kicks, three of them on the beat, each a beat after the last. The drop is the engine's call, or the kick
      // back after 3+ s without one: the call wants the returning kick to be 0.8 loud with none before it for 3 s, and a quieter pickup kick a 16th ahead (Animals' 154.35 s)
      // takes that away, so on Animals the engine never calls it.
      const from = Math.max(this.lastDrop, v.returnAt);
      if (id === 'bd' && !v.shown && from > 0 && t >= from - 0.05 && t - from < 8 * this.tempo.P) {
        const P = this.tempo.P, run = v.dropRun;
        if (p.step % 4 !== 0 || Math.abs(p.off) > 0.3) v.dropRun = null;
        else if (run && run.drop === from && Math.abs((t - run.t) / P - 1) < 0.2) v.dropRun = { drop: from, t, n: run.n + 1 };
        else v.dropRun = { drop: from, t, n: 1 };
        if (v.dropRun && v.dropRun.n >= 3) {
          for (let s = 0; s < 16; s++) { v.on[s] = s % 4 === 0; if (s % 4 === 0) v.grid[s] = Math.max(v.grid[s], 1); }
          v.shown = v.on.slice();
          v.sig = v.on.join();
          v.sigN = v.holdBars;
          v.stale = false;
          v.emptyBars = 0;
          v.approx = false;
          v.away = null;
          v.provisional = true;
          v.dropRun = null;
          this.note("bd: the drop's line, from its first kicks");
        }
      }
      // A line this song had last time (song-memory.js): the second hit on its steps brings it in, from the first beats instead of after a few bars; a hit off it more
      // often than on it throws it out (provisional: patternCheck looks at it again at the end of each bar).
      const pr = this.prior?.parts?.[id];
      if (pr && this.tempo.locked && Math.abs(this.tempo.bpm - this.prior.bpm) / this.prior.bpm < 0.03 && !v.shown && !(id === 'bd' && v.away) && this.priorUse[id] !== 'dropped' && this.priorUse[id] !== 'adopted') {
        const u = (this.priorUse[id] ??= { on: 0, off: 0 });
        if (pr[p.step]) u.on++; else u.off++;
        if (u.off >= 2 && u.off > u.on) this.priorUse[id] = 'dropped';
        else if (u.on >= 2 && u.off * 3 <= u.on) {
          for (let k = 0; k < 16; k++) { v.on[k] = pr[k]; if (pr[k]) v.grid[k] = Math.max(v.grid[k], 1); }
          v.shown = pr.slice(); v.sig = v.on.join(); v.sigN = v.holdBars; v.stale = false; v.emptyBars = 0; v.approx = false;
          v.fromPrior = true;
          this.priorUse[id] = 'adopted';
          this.note(`${id}: the line from last time`);
        }
      }
      // A clear hit counts in full however loud it was, so a part's quieter hits still make the
      // pattern; weak strays count for less (w: what it counts for, when its caller knows better).
      v.grid[p.step] += w;
      v.barGrid[p.step] += w;
      v.hitBar[p.step] = p.bar;
      if (tok !== null) v.tok[p.step] = tok;
      v.lastHit = { t, step: p.step, known: nowSec() };
      if (window.NC_DEBUG) this.trace('hit', { id, s: +s.toFixed(2), bar: p.bar, step: p.step, tok });
    },

    // The sound in the kick band that started at p.t: a kick or a bass note. From the waveform
    // since then: a kick's pitch falls fast and it dies away; a bass note holds its pitch and
    // rings on. A sound whose pitch can't be read but whose low end holds up (the second half
    // nearly as loud as the first, or louder) isn't a kick dying away either: a bass note (a riddim
    // sub under its growl reads as one overtone, then another), or, with a kick's thump or click
    // at its start, a kick on a note: both. (Measured: the test songs' kicks die to 0.58 of their
    // start, their bass notes hold at 1.11; a riddim sub under a growl, 0.9 and up.) Anything else
    // unclear counts as a kick.
    lowDecide(t) {
      const p = this.lowPending, span = Math.min(0.09, t - p.t);
      this.lowPending = null;
      this.lowRead = null; // (what it read, for tools/checks.js)
      // How it struck: the low end's jump at its start (its first 15 ms against the 40 ms before it)
      // and the pitch it starts at (its first 35 ms). A kick is a burst; a bass note changing under
      // a held line barely jumps, and starts on its note.
      slow.getFloatTimeDomainData(this.slowTime);
      const strike = this.lowStrike = lowStrike(this.slowTime, sr, this.lp, this.dec, t - p.t + 0.014);
      const fix = this.kickFix;
      if (span >= 0.04) {
        const ago = t - p.t + 0.014; // where the hit is in the analyser's samples (it's heard ~14 ms late)
        const out = lowSlice(this.slowTime, sr, this.lp, this.dec, ago, ago - span);
        const half = out.length >> 1, fs = sr / this.dec;
        const a = lowPitch(out.slice(0, half), fs), b = lowPitch(out.slice(half), fs);
        this.lowRead = { a, b };
        const steady = a.f > 0 && b.f > 0 && a.r > 0.7 && b.r > 0.7 && Math.abs(b.f / a.f - 1) < 0.08;
        if (steady && b.rms > 0.6 * a.rms) {
          this.bassHit(p.t, p.s, b.f);
          return;
        }
        if (b.rms >= 0.9 * a.rms) {
          // (no pitch rather than an overtone; and not the bass's own onset for the tempo: see below)
          this.bassHit(p.t, p.s, b.r >= 0.7 ? b.f : a.r >= 0.7 ? a.f : 0, false);
          // A kick on a note: a kick too (its note is placed already: none to look for under it).
          // A note alone still counts for the timing (the tempo, the beat's place, the period) as
          // the kick it was taken for until now: those read low-end hits there, and without them a
          // dubstep remix at 140 went to 105 in its breakdown in 2 takes of 3. It isn't a kick in the
          // kick's pattern, the bar lines or a drop. In half-time, a held sound on the kick's beat
          // is the kick on its sub, punch or not (dubstep's kick sweeps down into the sub and holds
          // with it), and one on the snare's beat isn't a kick, punch or not (the punch is the
          // snare's body, with the bass coming back in under it).
          const role = this.halfRole(p.t);
          // On a beat, a held low end is the kick under the note (see kickFix.placeHeld), not only
          // when it also punches. Off the beat it stays a note: the kick line isn't filled with the
          // bass's own rhythm.
          const at = this.placeAt(p.t);
          const quartersOn = [0, 4, 8, 12].filter((s) => this.v.bd.on[s]).length;
          const onBeat = !!(fix && fix.placeHeld && at && Math.abs(at.off) <= 0.38 && at.step % 4 === 0 && (this.v.bd.on[at.step] || quartersOn >= 2));
          if (role === 'kick' || (role !== 'snare' && (p.punch || onBeat))) this.lowKick(p);
          else this.onsets.push({ t: p.t, id: 'bd', s: p.s });
          return;
        }
      }
      // (in half-time, the snare's beat has no kick: that's its body; and a soft sound that barely
      // jumped and starts low, off the kick's own steps, is a bass note changing, not a kick: a note,
      // and the kick it was taken for still counts for the timing, as a held note does. On a step the
      // kick's line already has, it's the kick, however soft: a house kick under a held bass barely
      // jumps either, Calling For You's on its third beat)
      const at = this.placeAt(p.t), onLine = !!at && Math.abs(at.off) <= 0.38 && this.v.bd.on[at.step];
      if (this.halfRole(p.t) === 'snare') this.onsets.push({ t: p.t, id: 'bd', s: p.s });
      else if (fix && !onLine && strike.jump < fix.demoteJump && p.s < fix.demoteS && strike.f0 > 0 && strike.f0 < fix.demoteF) {
        this.bassHit(p.t, p.s, strike.f0, false);
        this.onsets.push({ t: p.t, id: 'bd', s: p.s });
        return;
      } else this.lowKick(p);
      // what the low end was doing just before this kick (130-30 ms before), for bassUnderKick
      const ago = t - p.t + 0.014;
      slow.getFloatTimeDomainData(this.slowTime);
      this.bassCheck = { t: p.t, s: p.s, before: lowPitch(lowSlice(this.slowTime, sr, this.lp, this.dec, ago + 0.13, ago + 0.03), sr / this.dec) };
    },

    // A bass note can start right under a kick, and its attack is lost in the kick's. So, a little
    // after each kick: is a note sounding now (90-170 ms after the kick, once the kick's thump has
    // gone), at a different pitch from just before the kick? Then one started with the kick. If a
    // note was sounding before, the new one has to be about as loud: a kick's low tail can ring
    // at a steady pitch for a moment, but by then it's much quieter than the bass. (The same note
    // again under a kick can't be told from the kick; that's missed.)
    bassUnderKick(t) {
      const p = this.bassCheck;
      this.bassCheck = null;
      slow.getFloatTimeDomainData(this.slowTime);
      const ago = t - p.t + 0.014, before = p.before;
      const after = lowPitch(lowSlice(this.slowTime, sr, this.lp, this.dec, ago - 0.09, ago - 0.17), sr / this.dec);
      if (!(after.f > 0 && after.r > 0.85)) return; // nothing holding a pitch: it was just the kick
      if (before.f > 0 && before.r > 0.85) {
        if (Math.abs(Math.log2(after.f / before.f)) < 0.04) return; // the same note ringing on
        if (after.rms < 0.6 * before.rms) return; // a kick's tail, quieter than the bass it followed
      }
      this.bassHit(p.t, p.s * 0.8, after.f, false);
    },

    // The bass line note by note, for the code's bassline (harmonyBar sums it up a bar at a time):
    // every frame, the low end's pitch over the last 88 ms (bassYin, its first 50 ms against the
    // rest). A note counts once it has held 4 readings running (60 ms: a kick's thump, a pluck's
    // attack and a slide between notes don't), each reading in the beat it fell in. Notes are named
    // in the recording's own tuning: one whose instruments sit 40 cents sharp read half its notes a
    // semitone up (Ramalama). The bass's own tuning, as an 808 can sit apart from the rest of the
    // song (Starboy's, 40 cents flat of it); but near half a semitone off, where half sharp and half
    // flat name every note a semitone apart, the one of the two nearer the song's (see tuning): the
    // bass's own wavered between them, and Starboy's line came out ab1 under its A minor chords,
    // half of Treehouse's d2 as eb2. Against the bass lines tracked from the files (18 test songs, a
    // minute each from 0:40: YIN every 10 ms, held notes, the tuning found), on the 16ths with a bass
    // note: the bar's one note as the note analysis heard it was right 52% of the time; this
    // tracker's notes by the beat (harmonyBar), 83% (16 of the 18 songs better); the best any one
    // note a bar could do is 72%.
    bassTrack(t) {
      const B = this.bt, T = this.tempo;
      slow.getFloatTimeDomainData(this.slowTime);
      const fs = sr / this.dec, w = Math.round(0.05 * fs);
      const x = lowSlice(this.slowTime, sr, this.lp, this.dec, 0.088, 0);
      const { f, rms } = bassYin(x, w, fs, B.d);
      B.ref = Math.max(rms, B.ref * 0.998);
      let m = -1;
      if (f > 0 && rms >= 0.12 * B.ref) {
        const mf = 69 + 12 * Math.log2(f / 440), off = mf - Math.round(mf);
        B.c = B.c * 0.995 + Math.cos(2 * Math.PI * off);
        B.s = B.s * 0.995 + Math.sin(2 * Math.PI * off);
        // (the bass's own tuning, on the side nearer the song's: see above)
        const tb = Math.atan2(B.s, B.c) / (2 * Math.PI);
        m = Math.round(mf - tb - Math.round(this.tune.est - tb));
      }
      // This is a reading, not an invented note boundary or a certified rest. Keep it pre-grid.
      const readAt = t - (x.length - w / 2) / fs + 0.014;
      this.ledger?.event(readAt, { parts: [{ part: 'bass', confidence: null }], kind: 'pitch',
        sampleEnd: this.ledger.sample(readAt + 0.015), midi: m >= 0 ? m : null,
        cents: m >= 0 ? 100 * (69 + 12 * Math.log2(f / 440) - m) : null,
        state: m >= 0 ? 'voiced' : 'unknown', strength: rms, acousticConfidence: null,
        timingConfidence: null, status: 'observed' });
      if (!T.locked) { B.run.m = -2; return; }
      // (the reading is of its first 50 ms, which are centred ~63 ms back; on the hits' clock, which
      // hears everything ~14 ms late, that's here)
      const at = t - (x.length - w / 2) / fs + 0.014, bt = this.beatOf(at);
      // (sn, steps: the same count by the 16th, sixteen to the bar: the riff, codegen.js riffNotes, in the export and in the live bass line)
      const bar = B.bars.get(bt.bar) || { n: new Uint16Array(4), notes: [new Map(), new Map(), new Map(), new Map()], sn: new Uint16Array(16), steps: Array.from({ length: 16 }, () => new Map()) };
      B.bars.set(bt.bar, bar);
      bar.n[bt.beat]++;
      bar.sn[this.stepOf(at)]++;
      const run = B.run;
      if (m !== run.m) { run.m = m; run.n = 0; run.at.length = 0; }
      run.n++;
      if (m < 0) return;
      if (run.n < 4) { run.at.push(at); return; }
      if (run.n === 4) for (const a of run.at) this.bassCount(a, m);
      this.bassCount(at, m);
      const v = this.v.bass, step = bt.beat * 4, now = nowSec();
      if (run.n === 4 || v.lastHit.step !== step) { v.prev = v.last; v.prevKnown = v.lastKnown; }
      v.last = at;
      v.lastKnown = now;
      v.lastHit = { t: at, step, known: now };
    },
    bassCount(at, m) {
      const bt = this.beatOf(at), bar = this.bt.bars.get(bt.bar);
      if (!bar) return;
      const notes = bar.notes[bt.beat];
      notes.set(m, (notes.get(m) || 0) + 1);
      const by16 = bar.steps[this.stepOf(at)];
      by16.set(m, (by16.get(m) || 0) + 1);
    },
    // Which 16th of its bar time t falls in, 0-15 (while locked; its bar is beatOf's).
    stepOf(t) {
      const T = this.tempo, x = T.n0 + (t - T.t0) / T.P - T.down;
      return Math.max(0, Math.min(15, Math.floor((x - 4 * Math.floor(x / 4)) * 4)));
    },
    // Where time t falls on the grid by the beat: its bar and beat (0-3). (While locked.)
    beatOf(t) {
      const T = this.tempo, b = Math.floor(T.n0 + (t - T.t0) / T.P - T.down), bar = Math.floor(b / 4);
      return { bar, beat: b - 4 * bar };
    },

    // A bass note starting at t: (unless it came with a kick, which is already counted) it helps
    // find the tempo, and marks the hit for visuals; the bass line's rhythm comes from bassTrack.
    bassHit(t, s, f0, forTempo = true) {
      if (forTempo) this.onsets.push({ t, id: 'bass', s });
      this.lastBassHit = { t, f0, known: nowSec() };
    },

    // A clap or snare (frame()). The timing hears every one; the clap part not one right on a beat
    // where the snare's ring says the backbeat is on the other two (backbeat): that's the kick's
    // click, mostly. (On the reference songs a kick's click was taken for a clap on 1 and 3 of most
    // four-on-the-floor songs, so their clap line read cp cp cp cp, and with claps on every beat
    // the bar line had no backbeat to go by: Around the World's fell on the claps.)
    clap(t, s, rel) {
      const T = this.tempo, back = this.backbeat();
      this.onsets.push({ t, id: 'sd', s });
      if (back !== null && T.half === null) {
        const f = T.n0 + (t - T.t0) / T.P, b = Math.round(f);
        if (Math.abs(f - b) <= 0.15 && (((b % 4) + 4) % 4) % 2 !== back) return;
      }
      // (in half-time the clap is the snare on beat 3: one heard anywhere else, the kick's click
      // on 1 or the bass's growl through a drop, only the timing hears)
      if (!(T.locked && T.half !== null && this.halfRole(t) !== 'snare')) this.hit('sd', t, s, Math.min(1, 2 * rel));
    },
    // The backbeat, by the snare's ring (snareRing): two opposite beats of the four (2 and 4, however
    // the bars are counted) ringing out 2 dB over the other two, the kick's, with every beat measured
    // 8 times. Their first beat, 0 or 1 (counted as ringB is), or null.
    backbeat() {
      const R = this.ringB;
      if (!this.tempo.locked || Math.min(...this.ringN) < 8) return null;
      for (const x of [0, 1]) if (Math.min(R[x], R[x + 2]) - Math.max(R[x + 1], R[(x + 3) % 4]) >= 2) return x;
      return null;
    },

    onset(id, t, s) {
      this.onsets.push({ t, id, s }); // (the last 20 seconds are kept: frame() trims them)
      this.hit(id, t, s);
    },
    // A kick lowDecide heard: for the timing only when the kick detector gives the kicks (the onsets list is what the tempo, the
    // beat's place and the bar read, as before), else a kick
    lowKick(p) {
      if (this.kickDet) this.onsets.push({ t: p.t, id: 'bd', s: p.s });
      else this.onset('bd', p.t, p.s);
    },
    // The kick detector, once a frame with new sound in it (see KD): this frame's 8 band levels into the ring, the score of the
    // frame KD.D back, and the frame before that confirmed a kick if its score is a peak over KD.theta. Its kicks go to the kick
    // line, the drop and the pump (hit), not to the timing's onsets (lowKick).
    kickFrame(t) {
      const K = this.kd, R = KD.ring, db = this.midDb, i0 = K.n % R, bands = this.kickBands;
      let tot = 0;
      for (let i = 0; i < 8; i++) {
        let p = 0;
        for (let k = bands[i][0]; k <= bands[i][1]; k++) p += 10 ** (db[k] / 10);
        K.L[i0][i] = 10 * Math.log10(p + 1e-20);
        tot += p;
      }
      K.T[i0] = 10 * Math.log10(tot + 1e-20); K.tm[i0] = t; K.n++;
      // (frames before the first count as the first)
      const c = K.n - 1 - KD.D;
      if (c < 0) return;
      const at = (k) => K.L[Math.max(k, 0) % R], tt = (k) => K.T[Math.max(k, 0) % R];
      const pre = at(c - 2), a2 = at(c + 2), a5 = at(c + 5), tPre = tt(c - 2), tPost = tt(c + 5);
      let z = KD.bias, r2 = -Infinity;
      for (let i = 0; i < 8; i++) {
        let mx = -Infinity;
        for (let k = c - 132; k <= c - 3; k++) mx = Math.max(mx, at(k)[i]);
        z += KD.W2[i] * (a2[i] - pre[i]) + KD.W5[i] * (a5[i] - pre[i]) + KD.WH[i] * (pre[i] - mx)
          + KD.WP[i] * (pre[i] - tPre) + KD.WQ[i] * (a5[i] - tPost);
        r2 = Math.max(r2, a2[i] - pre[i]);
      }
      K.s[c % R] = 1 / (1 + Math.exp(-z));
      K.r2[c % R] = r2;
      // the frame before c: a kick if over theta, higher than the two before it, not lower than c, and not within KD.gap of the last
      const p = c - 1;
      if (p < 2) return;
      // (one waiting with nothing after it in KD.wait frames: a kick after all)
      if (K.held && p - K.held.p > KD.wait) { this.kickFile(K.held.t, K.held.s); K.held = null; }
      const sp = K.s[p % R];
      if (sp < KD.theta || sp <= K.s[(p - 1) % R] || sp <= K.s[(p - 2) % R] || sp < K.s[c % R]) return;
      const tp = K.tm[p % R];
      if (tp - K.last < KD.gap) return;
      K.last = tp;
      K.held = null; // (one waiting goes: this came within KD.wait of it, so that one was this, early)
      const tk = tp - KD.lag;
      if (K.r2[p % R] < KD.arrive || !K.onsets.some((o) => Math.abs(o - tk) <= KD.snap)) { K.held = { t: tk, s: sp, p }; return; }
      this.kickFile(tk, sp);
    },
    kickFile(t, s) {
      const K = this.kd;
      let at = null;
      for (const o of K.onsets) if (Math.abs(o - t) <= KD.snap && (at === null || Math.abs(o - t) < Math.abs(at - t))) at = o;
      if (at !== null) {
        if (at === K.snapped) return; // (this onset's kick is filed already)
        K.snapped = t = at;
      }
      // (in half-time the snare's beat has no kick: that's its body, as lowDecide has it)
      if (this.halfRole(t) === 'snare') return;
      this.hit('bd', t, s);
    },
    // A hit filed: a kick's drop and pump, the beat it fell on, and its place on the voice's line (w: what it counts for there,
    // see place)
    hit(id, t, s, w) {
      // The parts the detectors actually filed, for the beat's phase only. Timing onsets also
      // include bass-like attacks and clicks deliberately retained by the tempo estimator.
      if (id === 'bd' || id === 'sd') {
        this.phaseHits.push({ t, id });
        while (this.phaseHits.length && this.phaseHits[0].t < t - 20) this.phaseHits.shift();
      }
      let drop = false;
      if (id === 'bd') {
        this.pumpKicks.push(t);
        // A drop: the kick comes back hard after 3+ seconds away while the music kept playing.
        if (this.lastKick > 0 && t - this.lastKick > 3 && this.lastSilentAt < this.lastKick && s >= 0.8 && t - this.lastDrop > 12) {
          this.lastDrop = t;
          this.lastDropKnown = nowSec();
          this.on.drop();
          drop = true;
        }
        this.lastKick = t;
        this.lastKickKnown = nowSec();
      }
      const p = this.placeAt(t);
      if (p && Math.abs(p.beatF - Math.round(p.beatF)) < 0.15) {
        const i = ((Math.round(p.beatF) % 4) + 4) % 4;
        (id === 'bd' ? this.kickB : this.snareB)[i] += s;
        if (drop) this.sectionB[i] += 4;
      }
      this.place(id, t, s, null, w);
    },

    // How bright the hat band is now: log10 of the fast analyser's 8-16 kHz against its 3-8 kHz (kit.js: a 909's hat is metallic and
    // bright, a drum machine of the 80s and a sampled hat sit lower)
    hatBright() {
      const db = this.fastDb, hz = sr / fast.fftSize, top = Math.min(db.length - 1, Math.floor(16000 / hz));
      let lo = 0, hi = 0;
      for (let k = Math.ceil(3000 / hz); k <= top; k++) { const e = 10 ** (db[k] / 10); if (k * hz < 8000) lo += e; else hi += e; }
      return lo > 0 && hi > 0 ? Math.log10(hi / lo) : NaN;
    },
    // A bar closed: which drums played in it, for kit.js (a song with hardly any, an orchestral piece, is not a 909's)
    kitBar() {
      if (!this.kit || this.silent || !this.v || !this.tempo.locked) return;
      const v = this.v, played = (id) => v[id].here && v[id].shown?.some(Boolean);
      this.kit.addBar({ drum: played('bd') || played('sd'), hat: played('hhc') || played('hho') });
    },

    // A kick's low end, once its tail is in (0.27 s after it): where its pitch starts and how far it falls, and how much of it is left
    // 100-160 and 190-260 ms on, against its first 40 ms and net of the bass under it (the 120-30 ms before it); kit.js reads the medians
    kitTick(t) {
      const q = this.kitQ;
      while (q && q.length && t - q[0] >= 0.27) {
        const kt = q.shift();
        if (t - kt > 0.33) continue; // (the tail has left the analyser, a frame was missed)
        slow.getFloatTimeDomainData(this.slowTime);
        const ago = t - kt + 0.014, fs = sr / this.dec, buf = this.slowTime;
        const at = (a, b) => lowSlice(buf, sr, this.lp, this.dec, ago - a, ago - b); // (from a to b seconds after the kick)
        const rms = (x) => { let e = 0; for (const v of x) e += v * v; return Math.sqrt(e / Math.max(1, x.length)); };
        const base = rms(lowSlice(buf, sr, this.lp, this.dec, ago + 0.12, ago + 0.03));
        const e0 = rms(at(0, 0.04)), net = (x) => Math.max(0, x - base);
        if (!(e0 > 1.5 * base) || e0 < 1e-5) continue; // (no clear kick over what was there: a bass note filed as a kick)
        const a = lowPitch(at(0.005, 0.045), fs), b = lowPitch(at(0.06, 0.12), fs);
        this.kit?.addKick({
          start: a.r > 0.6 ? a.f : 0, late: b.r > 0.6 ? b.f : 0, fall: a.r > 0.6 && b.r > 0.6 && b.f > 0 ? a.f / b.f : NaN,
          tail1: net(rms(at(0.10, 0.16))) / net(e0), tail2: net(rms(at(0.19, 0.26))) / net(e0),
        });
      }
    },

    // Hi-hats: decide closed or open by how long each one rings, then place it.
    hhOnset(t, s) {
      if (this.hhPending) this.hhFinish(this.hhPending, t - this.hhPending.t);
      this.onsets.push({ t, id: 'hh', s });
      // A hat on top of a clap can't be timed: the clap's tail rings on. Call those closed.
      this.hhPending = { t, s, peak: this.hhE, bright: this.hatBright(), masked: t - this.det.sd.last < 0.03 };
      const p = this.placeAt(t);
      this.hhHit = { t, step: p && Math.abs(p.off) <= 0.38 ? p.step : -1, known: nowSec() };
    },
    hhTrack(t) {
      // The hat band's background level: follows the quietest moments, creeping up slowly.
      this.hhFloor = Math.min(this.hhE, (this.hhFloor || this.hhE) * 1.01);
      const p = this.hhPending;
      if (!p) return;
      const age = t - p.t;
      if (age < 0.03) { if (this.hhE > p.peak) { p.peak = this.hhE; p.bright = this.hatBright(); } return; }
      // How far it has died away ~60 ms in: a closed hat is 12+ dB down by then, an open one has
      // barely started. (More telling than when it rings out: a held note can hide that.)
      if (p.drop === undefined && age >= 0.06) p.drop = 10 * Math.log10(p.peak / Math.max(1e-20, this.hhE));
      // Rung out: 30 dB down, or back near the background, whichever comes first.
      if (this.hhE < Math.max(p.peak * 0.001, this.hhFloor * 2) || age > 0.4) this.hhFinish(p, age);
    },
    hhFinish(p, ring) {
      this.hhPending = null;
      // (one at a clap's moment is called closed, but once the hats play a steady run, only inside it:
      // 8ths carrying on through the backbeat. Anywhere else it's the clap's noise in the hat band,
      // the reggaeton snare's off the 8ths or a house clap between its open hats, and it isn't one.)
      if (p.masked) {
        const at = this.placeAt(p.t), on = this.v.hhc.on.map((x, s) => x || this.v.hho.on[s]), d = runOf(on);
        if (at && Math.abs(at.off) <= 0.38 && (!d || inRun(on, at.step, d))) this.place('hhc', p.t, p.s);
        return;
      }
      if (Number.isFinite(p.bright)) this.kit?.addHat({ bright: p.bright, ring: Math.min(0.4, ring), drop: p.drop });
      const xs = this.hhDurs;
      xs.push(Math.log(Math.max(0.005, ring)));
      if (xs.length > 40) xs.shift();
      // Closed or open: cut off within 60 ms, or how fast it died away, settles most. For the rest,
      // split this song's ring times into two groups (closed and open) when there clearly are two.
      if (ring < 0.06 || p.drop >= 12 || p.drop <= 6) {
        this.place(ring >= 0.06 && p.drop <= 6 ? 'hho' : 'hhc', p.t, p.s);
        return;
      }
      let open = false;
      if (xs.length >= 8) {
        let a = Math.min(...xs), b = Math.max(...xs);
        if (b - a > Math.log(2)) {
          for (let it = 0; it < 6; it++) {
            let sa = 0, na = 0, sb = 0, nb = 0;
            for (const x of xs) { if (Math.abs(x - a) <= Math.abs(x - b)) { sa += x; na++; } else { sb += x; nb++; } }
            if (na) a = sa / na;
            if (nb) b = sb / nb;
          }
          open = b - a > Math.log(1.8) && Math.log(Math.max(0.005, ring)) > (a + b) / 2;
        }
      }
      this.place(open ? 'hho' : 'hhc', p.t, p.s);
    },

    // Lead / vocal line: new notes in the 300-2000 Hz range. Only sharp tonal peaks count, and
    // only how much they rose since the last frame, so drums and held chords barely register.
    // The "slice" written in the code is the new note's pitch class.
    lead(t) {
      if (!this.kickDet) mid.getFloatFrequencyData(this.midDb); // (with the kick detector on, frame() read it this frame)
      this.bassBright(t, this.midDb);
      const db = this.midDb, prev = this.prevMidMag, [a, b] = this.leadBand;
      let flux = 0, best = 0, bestK = -1;
      // The bass note playing right now (this analysis is quick enough to catch a new one at
      // once): the strongest peak between 35 and 250 Hz.
      let lowK = -1;
      for (let k = Math.ceil(35 / hzMid); k <= Math.floor(250 / hzMid); k++) {
        if (db[k] > -70 && db[k] > db[k - 1] && db[k] >= db[k + 1] && (lowK < 0 || db[k] > db[lowK])) lowK = k;
      }
      const fNow = lowK > 0 ? (lowK + (() => { const p = db[lowK - 1], q = db[lowK + 1], d = p - 2 * db[lowK] + q; return d < 0 ? (0.5 * (p - q)) / d : 0; })()) * hzMid : 0;
      const overtone = (f, f0) => { if (!(f0 > 0)) return false; const n = f / f0; return Math.abs(n - Math.round(n)) < 0.04 * Math.max(1, Math.round(n) / 4); };
      for (let k = a; k <= b; k++) {
        const v = db[k];
        if (v < -90 || !(v > db[k - 1] && v >= db[k + 1]) || v - Math.max(db[k - 3], db[k + 3]) < 6) continue;
        // skip the bass note's own overtones; a new bass note is not a new melody note
        if (overtone(k * hzMid, this.bassF0) || overtone(k * hzMid, fNow)) continue;
        const before = Math.max(prev[k - 1], prev[k], prev[k + 1]);
        const rise = Math.log1p(1000 * 10 ** (v / 20)) - Math.log1p(1000 * before);
        if (rise > 0) {
          flux += rise;
          if (rise > best) { best = rise; bestK = k; }
        }
      }
      // A chord brings in several new notes at once; a melody note brings in one (and its
      // overtones). Count the strong newcomers that aren't overtones of the strongest.
      let others = 0;
      if (bestK > 0) {
        const fBest = bestK * hzMid;
        for (let k = a; k <= b; k++) {
          const v = db[k];
          if (k === bestK || v < -90 || !(v > db[k - 1] && v >= db[k + 1]) || v - Math.max(db[k - 3], db[k + 3]) < 6) continue;
          if (overtone(k * hzMid, this.bassF0) || overtone(k * hzMid, fNow) || overtone(k * hzMid, fBest) || overtone(fBest, k * hzMid)) continue;
          const before = Math.max(prev[k - 1], prev[k], prev[k + 1]);
          if (Math.log1p(1000 * 10 ** (v / 20)) - Math.log1p(1000 * before) > 0.5 * best) others++;
        }
      }
      for (let k = a - 1; k <= b + 1; k++) prev[k] = db[k] > -160 ? 10 ** (db[k] / 20) : 0;
      // A clap's noise can poke through as peaks for a moment; skip just after one.
      const nearClap = t - this.det.sd.last < 0.05;
      const hit = detectOnset(this.det.lead, flux, t, !nearClap && others < 2);
      if (!hit || bestK < 1) return;
      const p = db[bestK - 1], q = db[bestK + 1], v = db[bestK], den = p - 2 * v + q;
      const f = (bestK + (den < 0 ? (0.5 * (p - q)) / den : 0)) * hzMid;
      const mf = 69 + 12 * Math.log2(f / 440);
      this.ledger?.event(t - 0.04, { parts: [{ part: 'vox', confidence: null }], kind: 'pitch-onset',
        midi: Math.round(mf), cents: 100 * (mf - Math.round(mf)), strength: hit,
        state: 'voiced', acousticConfidence: null, timingConfidence: null, status: 'observed' });
      // This analysis hears ~85 ms at a time, so it notices a note ~40 ms after it starts.
      this.place('vox', t - 0.04, hit, String((((Math.round(69 + 12 * Math.log2(f / 440)) % 12) + 12) % 12)));
    },

    pitch(t) {
      slow.getFloatFrequencyData(this.slowDb);
      const db = this.slowDb, c = this.frameChroma, b = this.frameBass;
      c.fill(0);
      b.fill(0);

      const bm = this.bassMap;
      let loud = 0;
      for (let i = 0; i < bm.idx.length; i++) {
        const d = db[bm.idx[i]];
        if (d <= -110) continue;
        const m = bm.w[i] * 10 ** (d / 20);
        b[bm.pc[i]] += m;
        loud = Math.max(loud, 10 ** (d / 20));
      }
      // The bass note now: the lowest strong peak (a peak in the spectrum within 6 dB of the
      // loudest between 35 and 220 Hz), not the loudest. A riddim's or dubstep's growl is louder
      // than its sub: the loudest named the growl's partials as the bass (g3 and ab3 in a line of
      // c#1 and f1, on a riddim track); the lowest strong one is the note's own. Most bass lines
      // are loudest at their lowest anyway, and don't change.
      let lowI = -1;
      for (let i = 0; i < bm.idx.length && lowI < 0; i++) {
        const k = bm.idx[i], d = db[k];
        if (d > -110 && d >= db[k - 1] && d >= db[k + 1] && 10 ** (d / 20) >= 0.5 * loud) lowI = i;
      }
      const peakMidi = lowI >= 0 ? bm.midi[lowI] : 0;

      // Notes come from tonal peaks only (like Essentia's HPCP): a bin counts if it is a local
      // maximum standing 8 dB above its neighbourhood. Drums and noise rarely do.
      const o = chromaLo - 8, pre = this.prefix;
      let tc = 0, ts = 0;
      pre[0] = 0;
      for (let k = o; k <= chromaHi + 8; k++) pre[k - o + 1] = pre[k - o] + Math.max(-140, db[k]);
      for (let k = chromaLo; k <= chromaHi; k++) {
        const v = db[k];
        if (v < -100 || !(v > db[k - 1] && v >= db[k + 1])) continue;
        const localMean = (pre[k + 8 - o + 1] - pre[k - 8 - o]) / 17;
        if (v - localMean < 8) continue;
        const p = db[k - 1], q = db[k + 1], den = p - 2 * v + q;
        const f = (k + (den < 0 ? (0.5 * (p - q)) / den : 0)) * hzSlow;
        const a = 10 ** (v / 20), m = 69 + 12 * Math.log2(f / 440), r = Math.round(m);
        c[((r % 12) + 12) % 12] += Math.cos(Math.PI * (m - r)) ** 2 * a;
        tc += a * Math.cos(2 * Math.PI * m);
        ts += a * Math.sin(2 * Math.PI * m);
      }
      this.tuning(tc, ts);
      if (this.timingBank) {
        const norm = a => { const n=Math.hypot(...a); return Array.from(a,x=>n?x/n:0); };
        this.tonalTiming.push({t:t-this.lag,c:norm(c),b:norm(b),e:this.level*this.level});
        while(this.tonalTiming.length && this.tonalTiming[0].t<t-18) this.tonalTiming.shift();
      }
      // This analysis hears ~0.34 s at a time, so readings right at a bar line still hear the
      // bar next door; they count for less in this bar's chord and bass note.
      let edge = 1;
      const T = this.tempo;
      if (T.locked) {
        const hBarF = (T.n0 + (t - T.t0 - this.lag) / T.P - T.down) / 4, f = hBarF - Math.floor(hBarF), half = this.lag / (4 * T.P);
        if (f < half || f > 1 - half) edge = 0.25;
      }
      let mx = 0;
      for (const x of c) mx = Math.max(mx, x);
      if (mx > 1e-7) {
        for (let i = 0; i < 12; i++) {
          c[i] /= mx;
          this.barChroma[i] += edge * c[i];
          this.stepChroma[i] += c[i];
          this.beatChroma[i] += c[i];
        }
        this.stepN++;
        this.barCover++;
      }

      // Count a frame toward the bass line only when the low end is actually playing.
      let bx = 0;
      for (const x of b) bx = Math.max(bx, x);
      this.barFrames++;
      this.bassF0 = 0;
      if (bx > 1e-7 && bx > 0.15 * mx) {
        const w = (t - this.lastKick < 0.15 ? 0.25 : 1) * edge; // the kick smears into the bass range
        for (let i = 0; i < 12; i++) {
          this.barBass[i] += (w * b[i]) / bx;
          this.beatBass[i] += (w * b[i]) / bx;
        }
        // (and the lowest strong peak's note a full vote more: see above. Without one, a sub under the map's 35 Hz say, the
        // frame says nothing of the octave or the note now: it voted for MIDI 0, which as a C's octave lost the bar its
        // bass note, and lead() took every melody note over 400 Hz for an overtone of 8 Hz, half the time in Not Like Us)
        if (lowI >= 0) {
          this.barBass[bm.pc[lowI]] += w; this.beatBass[bm.pc[lowI]] += w;
          this.bassMidi[peakMidi] += w;
          this.bassF0 = 440 * 2 ** ((peakMidi - 69) / 12);
        }
        this.bassFrames++;
      }
      if (mx > 1e-7) this.listenOpening(t, c, b);

      // Brightness of the bass and the chords, for the .lpf() numbers; hat level for .gain().
      const centroid = (lo, hi) => {
        let num = 0, den = 0;
        for (let k = Math.ceil(lo / hzSlow); k <= Math.floor(hi / hzSlow); k++) {
          const m = 10 ** (db[k] / 20);
          num += m * k * hzSlow; den += m;
        }
        return den > 0 ? num / den : 0;
      };
      this.knobAcc.bass += centroid(40, 800);
      this.knobAcc.chords += centroid(200, 6000);
      this.knobAcc.hh += this.hhE;
      this.knobAcc.n++;
    },

    // The recording's tuning (est): how far its notes sit off A440's semitones (Ramalama's 0.45 of a
    // semitone sharp, Treehouse's half), as a running circular mean of the note analysis's tonal
    // peaks, each weighted by its loudness and fading over some seconds (c, s: one reading's peaks'
    // sums). On 27 of 33 test songs it reads within 10 cents of their separated bass's tuning; most
    // of the rest are 808s, which can sit apart (Starboy's, 40 cents flat of the song). Half a
    // semitone sharp is half flat with every note named one up, so a tuning wavering about there
    // stays on the side it's on, up to 0.6; never further, or one that wandered while there was
    // little to hear could end up a semitone off.
    tuning(c, s) {
      const u = this.tune;
      if (!Number.isFinite(c) || !Number.isFinite(s)) return; // (one NaN would stay in the sums for good, and the bass tracker with it)
      u.c = u.c * 0.995 + c;
      u.s = u.s * 0.995 + s;
      const d = Math.atan2(u.s, u.c) / (2 * Math.PI), other = d - Math.sign(d);
      u.est = Math.abs(d - u.est) > 0.5 && Math.abs(other) <= 0.6 ? other : d;
    },

    clock(t) {
      const T = this.tempo;
      // (before the beats are counted: halving starts their count over)
      if (this.halveFor !== null) { const x = this.halveFor; this.halveFor = null; if (T.locked && T.half === x) this.halve(t, x); }
      if (!T.locked) {
        if (t - this.lastCol > 0.125) { this.lastCol = t; this.pushCol(); }
        this.freeGrid(t);
        return;
      }
      const beatF = T.n0 + (t - T.t0) / T.P, beat = Math.floor(beatF);
      if (this.ringBeat !== null && beatF >= this.ringBeat + 0.4 + 0.1 / T.P) { this.snareRing(this.ringBeat); this.ringBeat = null; }
      if (this.beat !== null && beat > this.beat) { this.newBeat(beat); this.ringBeat = beat; }
      const barF = (beatF - T.down) / 4;
      const bar = Math.floor(barF), step = Math.floor((barF - bar) * 16);
      if (this.bar !== null && bar > this.bar) { this.newBar(this.bar); this.tapeBar(t, bar); }
      if (this.bar === null || bar >= this.bar) { this.bar = bar; this.step = step; this.barF = barF; }
      if (this.beat === null || beat > this.beat) this.beat = beat;

      // Harmony keeps its own clock, running this.lag behind the drums.
      const hbF = beatF - this.lag / T.P;
      const hBarF = (hbF - T.down) / 4;
      const hBar = Math.floor(hBarF), hStep = Math.floor((hBarF - hBar) * 16), hBeat = Math.floor(hbF);
      if (this.hStep !== null && (hStep !== this.hStep || hBar !== this.hBar)) this.pushCol();
      if (this.hBeat !== null && hBeat > this.hBeat) this.harmonyBeat(hBeat);
      if (this.hBar !== null && hBar > this.hBar) this.harmonyBar(this.hBar);
      if (this.hBar === null || hBar >= this.hBar) { this.hBar = hBar; this.hStep = hStep; }
      if (this.hBeat === null || hBeat > this.hBeat) this.hBeat = hBeat;
    },

    pushCol() {
      const col = new Float32Array(12);
      // Stretch each column between its quietest and loudest note so chord notes stand out.
      const lo = Math.min(...this.stepChroma), hi = Math.max(...this.stepChroma);
      if (this.stepN && hi > lo) for (let i = 0; i < 12; i++) col[i] = (this.stepChroma[i] - lo) / (hi - lo);
      this.rollCols.push(col);
      if (this.rollCols.length > ROLL_COLS) this.rollCols.shift();
      this.stepChroma.fill(0);
      this.stepN = 0;
      this.rollDirty = true;
    },

    // Chords tend to change on the first beat of a bar. That settles cases the drums can't:
    // a kick on every beat with claps on 2 and 4 looks the same shifted by half a bar.
    // The bass note changing counts most: melodies change notes inside bars, bass lines rarely do.
    harmonyBeat(hBeat) {
      const change = (cur, prev) => {
        const a = Math.hypot(...cur), b = prev ? Math.hypot(...prev) : 0;
        if (!a || !b) return null;
        let dot = 0;
        for (let i = 0; i < 12; i++) dot += cur[i] * prev[i];
        return 1 - dot / (a * b);
      };
      const chroma = change(this.beatChroma, this.prevBeatChroma);
      const bass = change(this.beatBass, this.prevBeatBass);
      const total = bass === null ? chroma : chroma === null ? bass : 0.75 * bass + 0.25 * chroma;
      // These cover beat hBeat-1 and the one before, so a change here began at beat hBeat-1.
      if (total !== null) this.changeB[(((hBeat - 1) % 4) + 4) % 4] += total;
      this.prevBeatChroma = Math.hypot(...this.beatChroma) ? this.beatChroma.slice() : null;
      this.prevBeatBass = Math.hypot(...this.beatBass) ? this.beatBass.slice() : null;
      this.beatChroma.fill(0);
      this.beatBass.fill(0);
    },

    newBeat(beat) {
      for (let i = 0; i < 4; i++) { this.kickB[i] *= 0.97; this.snareB[i] *= 0.97; this.changeB[i] *= 0.985; this.sectionB[i] *= 0.995; }
      this.sectionBeat(beat);
      const K = this.kickB, S = this.snareB, H = this.changeB, C = this.sectionB, T = this.tempo;
      this.halfTime();
      let best = T.half === null ? 0 : (T.half + 2) % 4, bestScore = -Infinity;
      for (let d = 0; d < 4 && T.half === null; d++) {
        // (a halved tempo knows its backbeat: the bar can start on either kick, never on the snare)
        if (T.halved && (d - T.down) % 2) continue;
        const score = K[d] + 0.5 * K[(d + 2) % 4] + S[(d + 1) % 4] + S[(d + 3) % 4] - 0.5 * (S[d] + S[(d + 2) % 4]) + 3 * H[d] + 2 * C[d];
        if (score > bestScore + 1e-6) { bestScore = score; best = d; }
      }
      const settled = (T.downHeld || 0) >= 24;
      if(this.timingBank) {
        const scores=Array.from({length:4},(_,d)=>K[d]+.5*K[(d+2)%4]+S[(d+1)%4]+S[(d+3)%4]-.5*(S[d]+S[(d+2)%4])+3*H[d]+2*C[d]);
        const scale=Math.max(1,...scores.map(Math.abs));
        const alternative=Math.max(...scores.filter((_,d)=>d!==T.down));
        T.barConfidence=T.half===null ? clamp((scores[T.down]-alternative)/scale,0,1) : null;
        const held=this.hypotheses.find(h=>Math.abs(h.bpm-T.bpm)/T.bpm<.06 && h.tempoSupport!==undefined);
        T.pulseConfidence=held ? clamp(held.jointSupport,0,1) : null;
        // Switching costs eight consecutive beat votes below (16 and a clear margin once bar one has held for 6+ bars).
        const margin = settled ? 0.15 : 1e-6;
        if(T.half===null && scores[best]-scores[T.down]<=margin*scale)best=T.down;
      }
      if (best === T.down) {
        T.downN = 0;
        if (T.barConfidence === null || T.barConfidence > 0.05) T.downHeld = (T.downHeld || 0) + 1;
        return;
      }
      if (best === T.downCand) T.downN++;
      else { T.downCand = best; T.downN = 1; }
      if (T.downN >= (settled ? 16 : 8)) {
        // Bar lines moved.
        this.relabel(4 * (best - T.down));
        T.down = best;
        T.downN = 0;
        T.downHeld = 0;
      }
    },

    // A new section starts on a bar's 1: a drop landing, a breakdown, the band coming in. Each beat's level is kept
    // (beat is the one just begun, so the one heard is beat - 1); 4 beats on, if all four from beat c sit 4 dB or more
    // above the 4 before c (or all below by as much), c gets a vote as large as that step (to 6 dB over) at its peak beat.
    sectionBeat(beat) {
      const db = this.beatEn ? 10 * Math.log10(this.beatE / this.beatEn + 1e-12) : null;
      this.beatE = 0; this.beatEn = 0;
      const H = this.beatDb;
      H.push(db);
      if (H.length > 12) H.shift();
      const commit = (cand) => {
        const i = ((cand.c % 4) + 4) % 4;
        this.sectionB[i] += Math.min(cand.step - 3, 6);
        this.note?.(`a new section on beat ${cand.c} (${cand.sign}${cand.step.toFixed(1)} dB for a bar)`);
      };
      if (H.length < 8 || H.slice(-8).some((x) => x === null || x < -60)) {
        if (this.secCand && !this.secCand.done) commit(this.secCand);
        this.secCand = null;
        return;
      }
      const before = H.slice(-8, -4), after = H.slice(-4), mean = before.reduce((a, b) => a + b, 0) / 4;
      const up = Math.min(...after) - mean, down = mean - Math.max(...after);
      const step = Math.max(up, down), sign = up >= down ? '+' : '-';
      if (step < 4) {
        if (this.secCand && !this.secCand.done) commit(this.secCand);
        this.secCand = null;
        return;
      }
      this.v.bd.stale = true;
      const c = beat - 4;
      if (!this.secCand || (this.secCand.done && step > this.secCand.step + 2)) {
        this.secCand = { c, step, sign, done: false };
      } else if (!this.secCand.done) {
        if (step >= this.secCand.step) this.secCand = { c, step, sign, done: false };
        else { commit(this.secCand); this.secCand.done = true; this.secCand.step = step; }
      } else this.secCand.step = step;
    },

    // The snare at beat b: of the 2-14 kHz bursts starting within 0.4 of a beat of b (a rise of
    // 6 dB on the 15-30 ms before), the one ringing loudest over 60 ms (its ring), and how well it
    // holds: its loudness 30-90 ms in against its first 30 ms (a snare's or a clap's noise rings on;
    // a kick's click, however loud, dies away at once). Looked for that widely so a beat placed a
    // 16th off, as on a drop full of 16th-note growls, still finds the snare on its own beat. Kept
    // per beat of 4 as the medians of the last 8 readings.
    snareRing(b) {
      const T = this.tempo, at = T.t0 + (b - T.n0) * T.P, w = 0.4 * T.P, ts = this.ringT, vs = this.ringV;
      const ringAt = (i) => {
        let e = 0, n = 0;
        for (let j = i; j < ts.length && ts[j] < ts[i] + 0.06; j++) { e += 10 ** (vs[j] / 10); n++; }
        return 10 * Math.log10(e / n);
      };
      let on = -1, ring = -Infinity;
      for (let i = 2; i < ts.length; i++) {
        if (ts[i] < at - w || ts[i] > at + w || vs[i] - Math.min(vs[i - 1], vs[i - 2]) < 6) continue;
        const r = ringAt(i);
        if (r > ring) { ring = r; on = i; }
      }
      if (on < 0) return;
      // how well it holds: its loudness 30-90 ms in against its first 30 ms
      const span = (a, z) => {
        let e = 0, n = 0;
        for (let j = on; j < ts.length && ts[j] < ts[on] + z; j++) if (ts[j] >= ts[on] + a) { e += 10 ** (vs[j] / 10); n++; }
        return n ? 10 * Math.log10(e / n) : null;
      };
      const head = span(0, 0.03), tail = span(0.03, 0.09);
      if (head === null || tail === null) return;
      // (the medians of the last 8: one odd hit, a crash, doesn't count, and a drop coming in takes
      // over in 5 bars where a slow average took 20 to forget a quiet intro)
      const k = ((b % 4) + 4) % 4, median = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
      if (!this.ringN[k]) { this.ringH[k].length = 0; this.holdH[k].length = 0; }
      this.ringH[k].push(ring);
      this.holdH[k].push(tail - head);
      if (this.ringH[k].length > 8) { this.ringH[k].shift(); this.holdH[k].shift(); }
      this.ringB[k] = median(this.ringH[k]);
      this.holdB[k] = median(this.holdH[k]);
      this.ringN[k]++;
      // In half-time this is the snare on beat 3: the clap there, if the clap detector placed none
      // (a dubstep snare's distorted body can read as the bass, the hats or nothing). Only one
      // ringing as it usually does, within 3 dB: not a fill's or a breakdown's quieter one.
      if (T.half === k && ring >= this.ringB[k] - 3 && !(this.v.sd.last > ts[on] - 0.1 * T.P)) this.place('sd', ts[on], 1);
    },

    // Half-time (dubstep, trap): the snare on beat 3 alone, the kick on 1. Its claps don't fall
    // between the kicks, so the bar line a 4/4 song's claps give lands a beat off. Told by the
    // snare (snareRing, the last 8 bars), once each beat of 4 has been heard 8 times, with the
    // drums going full tilt (the snare within 4.5 dB of the loudest it has rung, which fades 1 dB in
    // 32 beats; a
    // breakdown's lone sound on one beat isn't a snare):
    // - one beat ringing out 3 dB over each of the others (2 once the song has shown it's
    //   half-time: the beats can be counted afresh, or slip, and the snare turn up on another),
    // - and holding on 1.5 dB better than the beat two from it, which in half-time is the kick's
    //   click (a 4/4 song's other clap holds on as well, though one clap can ring out over the
    //   other by 5 dB),
    // - with that beat, the kick's, not the emptiest of the four (it has its kick: a 4/4 song's
    //   bridge with two beats gone quiet isn't half-time),
    // for 4 beats running. Then the bar starts two beats from the snare. That holds through 32 beats
    // against it (another beat ringing out, or it standing out by under 0.5 dB, or holding on by
    // under 0.75): a drop's fill or a quieter stretch doesn't throw it. (Measured on 3 dubstep
    // songs and 4 others, live in the app and replayed from the sound.)
    halfTime() {
      const R = this.ringB, H = this.holdB, T = this.tempo;
      if (Math.min(...this.ringN) < 8 || this.v.bd.four) { T.half = null; T.halfN = T.halfOff = 0; return; }
      let x = 0;
      for (let i = 1; i < 4; i++) if (R[i] > R[x]) x = i;
      const gap = R[x] - Math.max(R[(x + 1) % 4], R[(x + 2) % 4], R[(x + 3) % 4]);
      const holds = H[x] - H[(x + 2) % 4];
      T.ringTop = Math.max(R[x], T.ringTop - 0.03);
      if (T.half !== null) {
        T.halfOff = x !== T.half || gap < 0.5 || holds < 0.75 ? T.halfOff + 1 : 0;
        if (T.halfOff >= 32) { T.half = null; T.halfOff = 0; }
      }
      if (T.half === null) {
        const clear = gap >= (T.halfSeen ? 2 : 3) && holds >= 1.5 && R[x] >= T.ringTop - 4.5 && R[(x + 2) % 4] >= Math.min(R[(x + 1) % 4], R[(x + 3) % 4]);
        T.halfN = clear ? (x === T.halfCand ? T.halfN + 1 : 1) : 0;
        T.halfCand = x;
        if (T.halfN >= 4) { T.half = x; T.halfSeen = true; if (T.bpm >= 150 && !T.tapped) this.halveFor = x; }
      }
    },

    // A slow song counted at double its tempo looks like half-time from here: its backbeat, on 2
    // and 4, lands on 3 of each double-speed bar (Eyes Without a Face, its 85 bpm read as 171, the
    // worlds cutting twice a bar; Oct 18). Half-time music proper runs its hats at the fast tempo
    // (8ths and 16ths: two to four a beat), a slow song at its own (its 16ths read as 8ths: Eyes
    // Without a Face 1.6 to 2.1 a beat at 171). So past 150 bpm, with fewer than two and a half hats
    // a beat over the last 8 seconds, the tempo is halved: the beats are every other one, the
    // kick's and the snare's (two apart, now one), and the bar starts on a kick.
    halve(t, x) {
      const T = this.tempo;
      if (T.tapped) return; // manual octave wins, including over an already queued correction
      let hats = 0;
      for (const o of this.onsets) if (o.id === 'hh' && o.t > t - 8) hats++;
      if (hats / ((8 * T.bpm) / 60) >= 2.5) return;
      // the latest of the kick's beats, which the new count runs from
      let b = Math.floor(T.n0 + (t - T.t0) / T.P);
      while ((((b - x - 2) % 4) + 4) % 4) b--;
      const at = T.t0 + (b - T.n0) * T.P, bpm = T.bpm / 2;
      this.lockTo(t, bpm, `tempo halved ${T.bpm.toFixed(1)} -> ${bpm.toFixed(1)} (a backbeat counted at double speed)`);
      T.t0 = at;
      T.n0 = 0;
      T.down = 0;
      T.halved = true;
    },

    // While the song is read as half-time: is t on the snare's beat ('snare') or the kick's, two
    // from it ('kick'), within 0.15 of a beat? Else null.
    halfRole(t) {
      const T = this.tempo;
      if (!T.locked || T.half === null) return null;
      const f = T.n0 + (t - T.t0) / T.P, b = Math.round(f);
      if (Math.abs(f - b) > 0.15) return null;
      const k = ((b % 4) + 4) % 4;
      return k === T.half ? 'snare' : k === (T.half + 2) % 4 ? 'kick' : null;
    },

    // The step numbers moved back by `shift` (new bar lines, or the beat found on another 16th).
    // Turn what's been learned with them so the patterns stay put, and let the blocks know.
    relabel(shift) {
      for (const id of PARTS) {
        const v = this.v[id], g = v.grid.slice(), bg = v.barGrid.slice(), on = v.on.slice(), tok = v.tok.slice(), shown = v.shown?.slice(), long = v.long.slice();
        for (let s = 0; s < 16; s++) {
          const to = (((s - shift) % 16) + 16) % 16;
          v.grid[to] = g[s];
          v.barGrid[to] = bg[s];
          v.on[to] = on[s];
          v.tok[to] = tok[s];
          v.long[to] = long[s];
          if (shown) v.shown[to] = shown[s];
        }
        v.sig = v.on.join();
        v.hitBar.fill(-999);
        if (shift % 4) {
          v.four = false; // (the beats it was on are steps between beats now)
          if (id === 'bass') {
            v.grid.fill(0);
            v.barGrid.fill(0);
            v.on.fill(false);
            v.shown = null;
            v.sig = null;
            v.sigN = 0;
          }
        }
        if (shift % 8) v.back = false;
        v.turned += shift;
      }
      // (the bass line by the beat starts over: its beats aren't the same beats now)
      this.bt.bars.clear();
      this.bassBeats.fill(null);
      this.bassSteps.fill(null);
      this.tempo.renumber -= shift;
      this.resetClocks();
    },

    // The bar starting now, for exporting the song (tape.js): the patterns the code shows in it.
    tapeBar(t, bar) {
      if (!this.tape) return;
      const parts = {};
      for (const id of PARTS) {
        if (!this.present(id, t)) continue;
        const v = this.v[id];
        parts[id] = id === 'vox' ? { on: v.shown.slice(), tok: v.tok.slice() } : v.shown.slice();
      }
      const T = this.tempo; // (the bar line's own time on the beat grid as it stands: for the export's tempo: tape.js)
      this.tape.pattern(bar * 4 + T.down, parts, T.t0 + (bar * 4 + T.down - T.n0) * T.P);
    },

    // The bass's brightness now (its 150-2000 Hz against its 30-150 Hz, as a log), while there's
    // bass to speak of, and its deep sub (30-70 Hz) for the bar.
    bassBright(t, db) {
      const pow = (lo, hi) => { let e = 0; for (let k = Math.max(1, Math.round(lo / hzMid)); k < Math.round(hi / hzMid); k++) e += 10 ** (db[k] / 10); return e; };
      const sub = pow(30, 70), low = pow(30, 150), mids = pow(150, 2000);
      if (low < 1e-7) return;
      this.wobT.push(t);
      this.wobV.push(Math.log10((mids + 1e-12) / low));
      this.wobL.push(Math.log10(low));
      this.wobM.push(Math.log10(mids + 1e-12));
      while (this.wobT.length && this.wobT[0] < t - 6) { this.wobT.shift(); this.wobV.shift(); this.wobL.shift(); this.wobM.shift(); }
      this.subAcc.sub += sub;
      this.subAcc.all += low + mids;
    },

    // Once a bar: does the bass wobble? A filter swept on the beat's 8ths, triplets or 16ths
    // (dubstep's wobble, riddim's pulse) moves the bass's brightness at that rate, where a
    // four-on-the-floor song's moves with its kick, on the quarters. The strength of that
    // movement over the last 6 seconds at 1, 2, 3 and 4 a beat, against its typical strength from
    // 0.5 to 16 Hz: a wobble when the strongest of the 8ths, triplets and 16ths is 8 times typical
    // and 3 times the quarters' (measured on whole songs: riddim 69 at the 8ths against 9 at the
    // quarters, dubstep 20 against 5; two house songs 72 and 311 at the 8ths against 409 and 766).
    // And it must be the filter: the bass's mids swinging while its low end holds (the low end
    // moving at most half as much, at that rate), by a real amount (0.15 of a log10 each way):
    // drums in the bass's range and a bass line's own rhythm move the low end too (measured: on a
    // garage song and a 2-step one, 0.7 to 6.5 times as much, where a riddim's and a dubstep
    // remix's wobbles held it to 0.03 to 0.38). It comes or changes once two bars running agree, and goes once four do (a beat or two
    // without one mid-drop isn't the drop ending). And how much of the bass is deep sub.
    wobbleCheck() {
      const T = this.tempo, ts = this.wobT, vs = this.wobV, a = this.subAcc;
      if (a.all > 0) this.bassSound.sub = this.bassSound.sub * 0.7 + 0.3 * (a.sub / a.all);
      this.subAcc = { sub: 0, all: 0 };
      if (!T.locked || !(T.P > 0) || ts.length < 100 || ts[ts.length - 1] - ts[0] < 4) return;
      // (evenly spaced, 33 a second, each the reading at or before it)
      const dt = 1 / 33, n = Math.floor((ts[ts.length - 1] - ts[0]) / dt);
      const even = (src) => {
        const x = new Float32Array(n);
        let j = 0;
        for (let i = 0; i < n; i++) {
          const at = ts[0] + i * dt;
          while (j < ts.length - 1 && ts[j + 1] <= at) j++;
          x[i] = src[j];
        }
        return x;
      };
      const x = even(vs);
      const power = (y, f) => {
        let mean = 0, re = 0, im = 0;
        for (let i = 0; i < n; i++) mean += y[i] / n;
        for (let i = 0; i < n; i++) {
          const v = (y[i] - mean) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))), ph = 2 * Math.PI * f * i * dt;
          re += v * Math.cos(ph);
          im -= v * Math.sin(ph);
        }
        return re * re + im * im;
      };
      const strength = (f) => power(x, f);
      const all = [];
      for (let f = 0.5; f <= 16; f += 0.25) all.push(strength(f));
      all.sort((p, q) => p - q);
      const typical = all[all.length >> 1] || 1e-12, beat = 1 / T.P;
      const quarters = strength(beat) / typical, faster = [2, 3, 4].map((k) => strength(k * beat) / typical);
      let best = 0;
      for (let k = 1; k < 3; k++) if (faster[k] > faster[best]) best = k;
      const f = (best + 2) * beat, swing = (4 * Math.sqrt(strength(f))) / n;
      const wobbles = faster[best] >= 8 && faster[best] >= 3 * quarters && swing >= 0.15 && power(even(this.wobL), f) <= 0.25 * power(even(this.wobM), f);
      const rate = wobbles ? best + 2 : 0;
      const R = this.wobRun;
      if (rate === R.rate) R.n++;
      else { R.rate = rate; R.n = 1; }
      if (R.n >= (rate ? 2 : 4) && this.bassSound.wobble !== rate) {
        this.bassSound.wobble = rate;
        this.note(rate ? `wobble: the bass's filter sweeps on the ${{ 2: '8ths', 3: 'triplets', 4: '16ths' }[rate]}` : 'wobble stopped');
      }
    },

    newBar(ended) {
      // Patterns change only at bar lines, the way a live coder re-evaluates at the end of a cycle.
      // Separate on/off thresholds (hysteresis) stop steps flickering.
      for (const id of PARTS) {
        const v = this.v[id], g = v.grid;
        if (id === 'bass') {
          const tb = this.bt.bars.get(ended);
          if (tb) {
            for (let k = 0; k < 4; k++) {
              let best = -1, bn = 0;
              for (const [m, n] of tb.notes[k]) if (n > bn) { bn = n; best = m; }
              if (best >= 0 && bn >= 0.1 * tb.n[k]) {
                const s = k * 4;
                g[s] += 1;
                v.barGrid[s] += 1;
                v.hitBar[s] = ended;
              }
            }
          }
        }
        let hits = 0;
        for (let s = 0; s < 16; s++) if (v.hitBar[s] === ended) hits++;
        // A 16th-note buildup roll in a riser (> 8 kick steps in a bar) is a transition cue, not the song's kick pattern.
        if (id === 'bd' && hits > 8) {
          for (let s = 0; s < 16; s++) g[s] = Math.max(0, g[s] - v.barGrid[s]) * 0.6;
          v.barGrid.fill(0);
          continue;
        }
        v.barGrid.fill(0);
        const decay = id === 'bass' ? 0.85 : 0.6;
        if (hits === 0 && id !== 'hhc') {
          v.emptyBars++;
          if (v.emptyBars >= 2 && id !== 'bass') {
            g.fill(0);
            v.on.fill(false);
            v.four = false;
            v.back = false;
            v.sig = null;
            v.sigN = 0;
            v.stale = true;
            if (id === 'bd' && v.shown && !(v.shown[0] && v.shown[4] && v.shown[8] && v.shown[12] && v.shown.filter(Boolean).length === 4)) {
              // (kept aside, not forgotten: a kick that comes back after the break on this line's steps brings it back at once,
              // see place(); one off it means a new pattern, learned from scratch as before)
              v.away = v.shown.slice();
              v.awayN = 0;
              v.awayOff = 0;
              v.shown = null;
            }
          }
          for (let s = 0; s < 16; s++) g[s] *= decay;
          continue;
        }
        v.emptyBars = 0;
        if (v.provisional) {
          // (the line written from a drop's first kicks, against this bar's hits: more hits off it than on it, or none of them on it, and it goes; what was heard goes on from here)
          v.provisional = false;
          let on = 0, off = 0;
          for (let s = 0; s < 16; s++) if (v.hitBar[s] === ended) { if (v.shown?.[s]) on++; else off++; }
          if (off > on || (hits >= 3 && on === 0)) {
            for (let s = 0; s < 16; s++) { v.on[s] = false; g[s] = v.hitBar[s] === ended ? 1 : 0; }
            v.shown = null; v.sig = null; v.sigN = 0; v.stale = true;
            this.note("bd: not the drop's line");
          }
        }
        if (v.fromPrior) {
          // (the line from last time against this bar's hits: more hits off it than on it, or none of them on it, and it goes; what was heard goes on from here)
          v.fromPrior = false;
          let on = 0, off = 0;
          for (let s = 0; s < 16; s++) if (v.hitBar[s] === ended) { if (v.shown?.[s]) on++; else off++; }
          if (off > on || (hits >= 3 && on === 0)) {
            for (let s = 0; s < 16; s++) { v.on[s] = false; g[s] = v.hitBar[s] === ended ? 1 : 0; }
            v.shown = null; v.sig = null; v.sigN = 0; v.stale = true;
            this.priorUse[id] = 'dropped';
            this.note(`${id}: not as last time`);
          }
        }
        let mx = 0;
        for (const x of g) mx = Math.max(mx, x);
        // The backbeat on 2 and 4 (steps 4 and 12), for the clap/snare line: when beats 2 and 4 clearly lead the off-beat
        // steps and at least one of beats 1 and 3 (or snareRing's backbeat says 2 and 4), lock 2 and 4, keep beats 1 and 3
        // off (a downbeat chord or kick click on 1 alone is not a 3-beat clap), and require off-beat steps to be nearly as
        // steady as the busiest step.
        const wasBack = v.back;
        if (id === 'sd' && this.tempo.half === null && mx > 0) {
          const k = v.back ? 1 : 0, b24 = Math.min(g[4], g[12]), b13 = Math.min(g[0], g[8]);
          let between = 0;
          for (let s = 0; s < 16; s++) if (s % 4) between = Math.max(between, g[s]);
          v.back = b24 >= Math.max((k ? 0.35 : 0.45) * mx, k ? 0.3 : 0.5) && b24 > (k ? 0.8 : 1) * between && (b13 < (k ? 0.75 : 0.65) * b24 || this.backbeat() === 1);
        } else v.back = false;
        // The kick on every beat (four on the floor) is the commonest kick there is, and the detector hears it patchily:
        // a beat's kick under a held bass note goes as the bass, an off-beat bass note comes in as a kick. With each beat
        // caught some bars and the bass's notes others, the steps came and went, or a bass note took a step for good
        // (Von Dutch, Murder on the Dancefloor, Harder Better Faster Stronger: not one bar written right). So once the
        // beats clearly lead (see fourFloor) the line is the four beats, and a step between them needs to be nearly as
        // steady as the busiest step. A pattern that isn't four on the floor (a kick on 1 and 3, a dubstep or breakbeat
        // kick) leaves two beats with too little, or a step between them stronger, and is learned as before. On the
        // detection bench: kick lines exactly right 18% -> 26% of the bars of 33 whole songs (changing 15% less often),
        // 12% -> 22% on 57 drum-stem references, the test songs no worse.
        const F = (id === 'bd' || id === 'bass' || (id === 'sd' && !v.back && this.tempo.half === null)) && this.fourFloor, wasFour = v.four;
        if (F && mx > 0) {
          const k = v.four ? 1 : 0, beats = [g[0], g[4], g[8], g[12]].sort((a, b) => b - a);
          let between = 0;
          for (let s = 0; s < 16; s++) if (s % 4) between = Math.max(between, g[s]);
          // (and the beats a hit's weight that any step needs, 0.5 to start and 0.3 to keep: weighed only against the busiest
          // step, it held all four through a breakdown with the grid long empty, and lowDecide, which reads the line, took the
          // bass notes on its beats for kicks: the kick line back mid-breakdown, and the drop early)
          v.four = beats[2] >= Math.max(F.beat[k] * mx, k ? 0.3 : 0.5) && beats[2] >= F.over[k] * between && beats[3] >= F.fourth[k] * mx;
        } else v.four = false;
        for (let s = 0; s < 16; s++) {
          if (v.back) {
            if (s === 4 || s === 12) { v.on[s] = true; continue; }
            if (s % 4 === 0) { v.on[s] = false; continue; }
          }
          if (v.four && s % 4 === 0) { v.on[s] = true; continue; }
          const onAt = v.four ? F.between[0] : v.back ? 0.85 : v.onAt, offAt = v.four ? F.between[1] : v.back ? 0.65 : v.offAt;
          const minG = v.four && !v.shown ? 1.2 : 0.5;
          if (!v.on[s] && g[s] >= Math.max(onAt * mx, minG)) v.on[s] = true;
          else if (v.on[s] && g[s] < Math.max(offAt * mx, 0.3)) v.on[s] = false;
        }
        // An open hat in a gap of the closed hats' run (8ths with an oh on the and of 4) is the run
        // carrying on under it, as a live coder writes it: hh*8, and the oh on its own line. (One
        // hat is heard there, the open one; the closed line had a hole in it every bar.)
        if (id === 'hhc' && !this.v.hho.tooBusy) for (let s = 0; s < 16; s++) if (!v.on[s] && this.v.hho.on[s] && inRun(v.on, s)) v.on[s] = true;
        // A clap part is a few hits a bar: the backbeat, some ghost notes, a roll for a bar or two.
        // Two bars running of more than 6 is something else heard as claps (a tambourine, a
        // keyboard playing 8ths): no clap is shown (present) until it has been thinner for four
        // bars running (one thinner bar would bring it back, and the next hide it again). The same
        // for open hats, a few a bar too: more than 6 is closed hats heard as open (long, roomy
        // ones; on a recording of Oct 15, 15 of 16 steps for half of Hard Refresh).
        if (id === 'sd' || id === 'hho') {
          const busy = v.on.filter(Boolean).length > 6 && !v.back && !v.four;
          v.busyN = busy ? v.busyN + 1 : 0;
          v.calmN = busy ? 0 : v.calmN + 1;
          if (v.busyN >= 2) v.tooBusy = true;
          else if (v.calmN >= (v.back || v.four ? 1 : 4)) v.tooBusy = false;
        }
        // Show a pattern only once its rhythm has held steady, so early guesses don't flash by.
        // (For vox only the rhythm counts; its notes may change from bar to bar.) An empty
        // pattern never replaces a real one: a part that stops fades out via present() instead.
        // Four on the floor is shown the bar it's found: it's no early guess, it's taken from the
        // grid's last several bars, and waiting a bar more for it to repeat left the line before it
        // written a bar longer (on the bench, kick lines exactly right 0.28 -> 0.29 of the whole
        // songs' bars, 0.23 -> 0.25 on the drum-stem references, 22 songs better, none worse).
        if (hits > 0) {
          const sig = v.on.join();
          v.sigN = sig === v.sig ? v.sigN + 1 : 0;
          v.sig = sig;
          const nOn = v.on.filter(Boolean).length;
          const fresh = id === 'bd' && v.stale && (
            (runOf(v.on) === 4 && nOn <= 5) ||
            (!v.shown && nOn >= 3 && nOn <= 4)
          );
          if ((v.sigN >= v.holdBars || (v.four && !wasFour) || (v.back && !wasBack) || fresh) && v.on.some(Boolean)) {
            v.shown = v.on.slice();
            v.approx = false;
            v.stale = false;
            v.away = null;
          }
          if (id === 'bass' && v.shown) {
            for (let k = 0; k < 4; k++) v.shown[k * 4] = v.on[k * 4] || v.hitBar[k * 4] === ended;
          }
        }
        // The closed hats, plainly playing (3 or more a bar for 4 bars, on 7 of the 8 eighths over
        // the last several bars) but never holding still long enough to be learned (distorted or
        // buried hats, caught about half the time, a different half each bar): the steady
        // subdivision is written instead of nothing, hh*8, or hh*16 when the 16ths between hold 30%
        // of them, as a live coder would. On whole songs from a recording (Oct 15) the hat line was
        // there 13% of the time in one, 0% in two; with this 77 to 87%, matching each bar's hats
        // (F1) 0.35 to 0.67; the songs whose hats were learned as before or a little more often.
        if (id === 'hhc') {
          let n = 0;
          for (let s = 0; s < 16; s++) { const hit = v.hitBar[s] === ended; n += hit; v.long[s] = v.long[s] * 0.85 + hit; }
          v.counts.push(n);
          if (v.counts.length > 4) v.counts.shift();
          const top = Math.max(...v.long), heard = v.counts.length === 4 && v.counts.reduce((a, b) => a + b, 0) >= 12;
          let eighths = 0, odd = 0, all = 0;
          for (let s = 0; s < 16; s++) { all += v.long[s]; if (s % 2) odd += v.long[s]; else if (v.long[s] >= 0.25 * top) eighths++; }
          // (or when the line learned shows under half the hats heard: one step that happened to
          // repeat, from hats caught a different half each bar)
          const thin = v.shown && !v.approx && v.shown.filter(Boolean).length < (0.5 * v.counts.reduce((a, b) => a + b, 0)) / Math.max(1, v.counts.length);
          if ((!v.shown || v.approx || thin) && heard && eighths >= 7) {
            v.shown = Array.from({ length: 16 }, (_, s) => odd >= 0.3 * all || s % 2 === 0);
            v.approx = true;
          }
        }
        for (let s = 0; s < 16; s++) g[s] *= decay;
      }
    },

    // A song's first chord is usually its home chord, which settles what the notes alone can't:
    // A minor or C major (the same notes). From where the music starts, a second of the note
    // analysis at a time (moved along half a second) until one gives a clear chord, for up to 30
    // seconds (an intro of drums alone). Only for a song heard from its start: Toaster switched
    // on halfway through a song would take whatever chord is playing for home. Found right on all
    // 16 test songs, two takes each (Oct 15). It also counts as a bar of the key's evidence, so
    // the key starts out right.
    listenOpening(t, c, b) {
      const o = this.opening;
      if (!o.armed || o.chord) return;
      // right after a reset the note analysis still hears what played before it (the last song,
      // in the test suite: it took reggaeton's G minor for G major)
      if (t - this.resetAt < 2 * this.lag + 0.02) return;
      if (o.from === null) o.from = o.halfAt = t;
      if (t - o.from > 30) { o.armed = false; return; }
      for (let i = 0; i < 12; i++) { o.half.c[i] += c[i]; o.half.b[i] += b[i]; }
      o.half.n++;
      if (t - o.halfAt < 0.5) return;
      // most of the second has to have notes in it (14 of its ~22 readings)
      if (o.prev && o.prev.n + o.half.n >= 14) {
        const sum = Array.from(o.half.c, (x, i) => x + o.prev.c[i]), bass = Array.from(o.half.b, (x, i) => x + o.prev.b[i]);
        let bassPc = -1, bmax = 0;
        for (let i = 0; i < 12; i++) if (bass[i] > bmax) { bmax = bass[i]; bassPc = i; }
        const chord = bestChord(sum, bassPc);
        if (chord && chord.score > 0.75) {
          o.chord = chord;
          this.keyOpening(chord, bassPc);
          this.note(`first chord ${chord.name}`);
          return;
        }
      }
      o.prev = o.half;
      o.half = openingHalf();
      o.halfAt = t;
    },

    // The bar's bass by the 16th as the live code writes it (the export keeps `steps` as they are): the rhythm from the 16ths, a 16th's own pitch
    // only where its evidence is strong (BASS_STRONG), else the beat's; and a note holds on through the steps where nothing new began (the bass
    // line's onsets, v.bass.shown) for up to BASS_HOLD steps, so a sustained bass isn't written as a note and rests the tracker lost it in.
    liveRiff(steps, tb, beats) {
      const on = this.v?.bass?.shown, st = steps.map((m, k) => {
        if (m === null || !tb) return m;
        const n16 = tb.steps[k].get(m) || 0, beat = beats?.[k >> 2];
        return n16 >= BASS_STRONG[0] && n16 >= BASS_STRONG[1] * tb.sn[k] || beat == null ? m : beat;
      });
      let held = 0;
      for (let k = 1; k < 16; k++) {
        if (st[k] !== null) { held = 0; continue; }
        if (st[k - 1] !== null && !on?.[k] && held < BASS_HOLD) { st[k] = st[k - 1]; held++; } else held = BASS_HOLD;
      }
      return st;
    },
    // A song with no beat to lock to (an orchestra, a pad, an ambient piece) used to write nothing at all: the chords, the key and
    // the bass are read bar by bar, and a bar needs the beat's grid. After FREE_AFTER seconds of sound with no lock, a grid of
    // its own runs: a window of FREE_WIN seconds is a "bar" for the chord, the bass note and the key (harmonyBar, free), with no
    // drums, no tempo and no export. The first lock ends it (the real bars take over: the free windows' chords stay in the
    // slots until the real ones overwrite them).
    freeGrid(t) {
      const F = this.free;
      if (!F || F.done || this.tempo.locked || this.tempo.tapped) return;
      if (this.silent) { F.last = null; return; }
      if (F.last !== null) F.sound += Math.min(1, Math.max(0, t - F.last));
      F.last = t;
      if (!F.on) {
        if (F.sound < FREE_AFTER) return;
        F.on = true; F.sound = 0;
        F.snap = this.freeState(); // (what the windows will touch, to give back at a lock: they are for a song with no beat)
        F.mark = this.freeMark();
        return;
      }
      if (F.sound < FREE_WIN) return;
      F.sound -= FREE_WIN;
      // the window's own chroma and bass: what the bar's totals gained since the last one (the totals themselves run on to the first real bar, as they always did)
      const real = this.freeMark(), mk = F.mark;
      const win = { c: real.c.map((x, i) => x - mk.c[i]), b: real.b.map((x, i) => x - mk.b[i]), m: real.m.map((x, i) => x - mk.m[i]), f: real.f - mk.f, g: real.g - mk.g, v: real.v - mk.v };
      F.mark = { c: real.c.slice(), b: real.b.slice(), m: real.m.slice(), f: real.f, g: real.g, v: real.v };
      // Only a tonal song: 4 of the last 6 windows name a chord with a score of FREE_SCORE or more (a piece of music: 22 of 23 windows of Morning Mood,
      // 7 of 8 of an ambient test pad; talking names one in 4 of 8 and at .76 to .80). Windows wait till then, and are written together.
      const ch = covered(win.v, win.f) ? bestChord(win.c, -1) : null;
      F.hist.push(!!ch && ch.score >= FREE_SCORE);
      F.pending.push(win);
      if (F.hist.length > 6) F.hist.shift();
      if (F.pending.length > 6) F.pending.shift();
      if (F.hist.length < 4 || F.hist.filter(Boolean).length < 4) return;
      for (const w of F.pending.splice(0)) this.freeWindow(w);
    },
    freeWindow(w) {
      const F = this.free, real = this.freeMark();
      this.barChroma = w.c; this.barBass = w.b; this.bassMidi = w.m; this.barFrames = w.f; this.bassFrames = w.g; this.barCover = w.v;
      F.running = true; // (harmonyBar reads it: a wrapper around it, as the bench's, passes no flag along)
      try { this.harmonyBar(F.n++); } finally { F.running = false; }
      this.barChroma = real.c; this.barBass = real.b; this.bassMidi = real.m; this.barFrames = real.f; this.bassFrames = real.g; this.barCover = real.v;
    },
    freeMark() { return { c: this.barChroma, b: this.barBass, m: this.bassMidi, f: this.barFrames, g: this.bassFrames, v: this.barCover }; },
    freeState() {
      return {
        slots: this.slots.map((x) => x && { ...x }), bassBeats: this.bassBeats.slice(), bassSteps: this.bassSteps.slice(), lastChord: this.lastChord, chordSeen: this.chordSeen, bassSeen: this.bassSeen,
        key: this.key && { ...this.key }, keyBars: this.keyBars, keyCand: this.keyCand, keyCandN: this.keyCandN, keyShown: this.keyShown,
        keyChords: this.keyChords.slice(), longChroma: this.longChroma.slice(), keyHome: this.keyHome.slice(),
      };
    },
    // The first lock: the real bars take over from a clean slate, as if the free windows had never run (the songs that lock late, at 25 s or 55 s,
    // are the same as before; only a song that never locks keeps what the windows wrote).
    freeEnd() {
      const F = this.free;
      if (!F || !F.on || F.done) return;
      const s = F.snap;
      Object.assign(this, { slots: s.slots, bassBeats: s.bassBeats, bassSteps: s.bassSteps, lastChord: s.lastChord, chordSeen: s.chordSeen, bassSeen: s.bassSeen,
        key: s.key, keyBars: s.keyBars, keyCand: s.keyCand, keyCandN: s.keyCandN, keyShown: s.keyShown });
      this.keyChords.set(s.keyChords); this.longChroma.set(s.longChroma); this.keyHome.set(s.keyHome);
      F.done = true; F.on = false;
    },
    harmonyBar(prevBar) {
      const free = !!this.free?.running;
      if (!free) this.wobbleCheck();
      let bassPc = -1, bmax = 0;
      const hasBass = this.bassFrames >= 0.25 * this.barFrames;
      if (hasBass) for (let i = 0; i < 12; i++) if (this.barBass[i] > bmax) { bmax = this.barBass[i]; bassPc = i; }
      // (a bar whose notes come and go, a drum machine's kicks and toms, names no chord: and with no chord there is no vote for a key)
      const chord = covered(this.barCover, this.barFrames) ? bestChord(this.barChroma, bassPc) : null;
      const T = this.tempo, barStart = T.t0 + (prevBar * 4 + T.down - T.n0) * T.P;
      if (!free) this.ledger?.harmony(barStart, barStart + 4 * T.P, chord
        ? [{ name: chord.name, confidence: chord.score }] : [], chord ? 'chord' : 'unknown');
      // Bass usually plays the chord's root; prefer it when the two are close.
      if (chord && bassPc >= 0 && chord.root !== bassPc && this.barBass[chord.root] >= 0.75 * bmax) bassPc = chord.root;
      // Octave: the lowest one carrying real weight for that note.
      let midi = -1, mw = 0;
      for (let m = 0; m < 128; m++) if (m % 12 === bassPc) mw = Math.max(mw, this.bassMidi[m]);
      for (let m = 0; m < 128 && midi < 0; m++) if (m % 12 === bassPc && mw > 0 && this.bassMidi[m] >= 0.25 * mw) midi = m;
      // The bass tracker's notes for the bar (bassTrack): each beat's commonest note, held through a
      // tenth of the beat's readings or more, and the bar's (the commonest over the whole bar, a tenth
      // of it). (A third, first tried, lost a staccato bass's notes between its stabs: Show Me Love's
      // organ, Gotye's pluck; 73% right where a tenth gets 83%, and anything from 2% to 10% the same.)
      // Where it has one, that's the bar's bass note (it's right more often than the one the note
      // analysis hears: see bassTrack); the chord and the key still go by the analysis's.
      const tb = this.bt.bars.get(prevBar);
      if (!free) for (const k of this.bt.bars.keys()) if (k <= prevBar) this.bt.bars.delete(k);
      let beats = null, steps = null, tracked = -1;
      if (tb) {
        const all = new Map();
        beats = tb.notes.map((notes, k) => {
          let best = -1, bn = 0;
          for (const [m, n] of notes) { all.set(m, (all.get(m) || 0) + n); if (n > bn) { bn = n; best = m; } }
          return best >= 0 && bn >= 0.1 * tb.n[k] ? best : null;
        });
        let bn = 0;
        for (const [m, n] of all) if (n > bn) { bn = n; tracked = m; }
        if (bn < 0.1 * (tb.n[0] + tb.n[1] + tb.n[2] + tb.n[3])) tracked = -1;
        // The same by the 16th, for the riff (the export's and the live bass line's: a bass line's notes where they start, not one a beat): each
        // step's commonest note, held through 30% of that step's readings or more, and twice at least; null where none was.
        steps = tb.steps.map((notes, k) => {
          let best = -1, n16 = 0;
          for (const [m, n] of notes) if (n > n16) { n16 = n; best = m; }
          return best >= 0 && n16 >= 2 && n16 >= 0.3 * tb.sn[k] ? best : null;
        });
      }
      const bassM = tracked > 0 ? tracked : midi;
      // Keep a slot's last known value when that part sits a bar out, so the line comes back intact.
      const slot = ((prevBar % 4) + 4) % 4, old = this.slots[slot];
      if (chord || bassM > 0) {
        this.slots[slot] = {
          chord: chord || old?.chord || null,
          bass: bassM > 0 ? NOTES[bassM % 12].toLowerCase() + (Math.floor(bassM / 12) - 1) : old?.bass || null,
        };
      }
      if (beats?.some((m) => m !== null)) this.bassBeats[slot] = beats;
      else if (midi > 0) this.bassBeats[slot] = null; // (the slot's note alone, then)
      // (the live bass line's riff: the rhythm and the rests from the 16ths, but a 16th's own pitch only where its evidence is strong, several readings
      // that make up half its step; elsewhere the beat's note, which has four times the readings behind it. The export keeps the 16ths as they are.)
      if (beats?.some((m) => m !== null) || midi > 0) this.bassSteps[slot] = steps?.some((m) => m !== null) ? this.liveRiff(steps, tb, beats) : null;
      const t = nowSec();
      if (!free) this.tape?.harmony(prevBar * 4 + this.tempo.down, chord, bassM > 0 ? bassM : null, this.bassSound.wobble, beats?.some((m) => m !== null) ? beats : null, steps?.some((m) => m !== null) ? steps : null);
      if (bassM > 0) this.bassSeen = t;
      if (chord) {
        this.chordSeen = t;
        this.lastChord = chord;
        this.keyBar(chord, bassPc, beats);
      }
      if (!free) { this.updateKnobs(); this.kitBar(); }
      if (window.NC_DEBUG) {
        this.trace('bar', {
          bar: prevBar, slot, chord: chord?.name, score: chord && +chord.score.toFixed(3), bass: this.slots[slot]?.bass,
          on: Object.fromEntries(VOICES.map((id) => [id, this.v[id].on.map((x, s) => (x ? (id === 'vox' ? this.v[id].tok[s] ?? 'x' : 'x') : '.')).join('')])),
        });
      }
      this.barChroma.fill(0);
      this.barBass.fill(0);
      this.bassMidi.fill(0);
      this.barFrames = this.bassFrames = this.barCover = 0;
    },

    // The key line starts over (reset).
    keyReset() {
      this.longChroma = new Float32Array(12);
      this.key = null;
      this.keyChords = new Float64Array(24);
      this.keyHome = new Float64Array(24); // how much each key's tonic has been heard (keyTonic)
      this.keyCand = null;
      this.keyCandN = 0;
      this.keyBars = 0; // bars with a chord since the reset
      this.keyShown = 0; // and since the key shown last changed
    },

    // The song's first chord (listenOpening) names its home key, and counts as a bar of its tonic
    // heard (bassPc: its bass note, -1 for none).
    keyOpening(chord, bassPc = -1) {
      this.opening.key = { root: chord.root, mode: chord.q === 'm' ? 'minor' : 'major' };
      for (let i = 0; i < 12; i++) this.longChroma[i] += 0.1 * (chord.tones[i] + (i === chord.root ? 0.3 : 0));
      this.keyTonic(chord, bassPc, null);
    },

    // The tonic heard, a bar at a time, fading by 1% a bar (tonicOf): the bar's chord is a vote for
    // the key on its root in its mode, its bass a vote for the two keys on the bass note. The bass
    // goes by the bass tracker's notes, a quarter a beat, where it has them (beats: MIDI, or null):
    // they're right more often than the note analysis's (see harmonyBar), and where the bass moves
    // in a bar (two chords to a bar, as in Better Off Alone's intro) each note gets its beats, not the
    // whole bar. Else the bar's one bass note (bassPc).
    keyTonic(chord, bassPc, beats) {
      for (let i = 0; i < 24; i++) this.keyHome[i] *= 0.99;
      this.keyHome[chord.root * 2 + (chord.q === 'm' ? 1 : 0)]++;
      const bass = beats?.some((m) => m !== null) ? beats.filter((m) => m !== null).map((m) => [m % 12, 0.25]) : bassPc >= 0 ? [[bassPc, 1]] : [];
      for (const [pc, w] of bass) { this.keyHome[pc * 2] += w; this.keyHome[pc * 2 + 1] += w; }
    },

    // The key shown, after a bar whose chord was found (bassPc: the bar's bass note, -1 for none;
    // beats: the bass tracker's notes by the beat, or null).
    keyBar(chord, bassPc, beats = null) {
      // The key comes from the chords and bass notes found so far, not raw spectra: each chord's
      // own three notes (not its overtones, which add notes the song doesn't have).
      for (let i = 0; i < 12; i++) this.longChroma[i] = this.longChroma[i] * 0.9 + 0.1 * (chord.tones[i] + (i === bassPc ? 0.3 : 0));
      const same = (a, b) => a && b && a.root === b.root && a.mode === b.mode;
      const relative = (a, b) => a && b && a.mode !== b.mode && (a.mode === 'major' ? (a.root + 9) % 12 === b.root : (b.root + 9) % 12 === a.root);
      const parallel = (a, b) => a && b && a.root === b.root && a.mode !== b.mode;
      // next door on the circle of fifths, one note apart (C major and G major, A minor and G
      // major): the major keys with the same notes a fifth apart
      const majorOf = (k) => (k.mode === 'major' ? k.root : (k.root + 3) % 12);
      const nextDoor = (a, b) => a && b && [5, 7].includes((majorOf(a) - majorOf(b) + 12) % 12);
      // each chord a vote for the key's mode, fading by 1% a chord
      for (let i = 0; i < 24; i++) this.keyChords[i] *= 0.99;
      this.keyChords[chord.root * 2 + (chord.q === 'm' ? 1 : 0)]++;
      this.keyTonic(chord, bassPc, beats);
      const fits = keyFits(this.longChroma);
      let k = bestKey(fits);
      // D minor or D major? Where the chords say clearly, they settle it (Oct 28: a song of Dm, Gm,
      // Bb and A read as D major from its first chord, on and off for minutes).
      const mode = k && chordModeEvidence(this.keyChords, k.root);
      if (mode) k = fits.find((f) => f.root === k.root && f.mode === mode);
      // A minor or C major? The same notes, and the major key often fits a little better (on
      // the test songs in minor keys, by up to 0.2, once 0.34). Where the tonic heard clearly says
      // which (tonicOf), it settles it; else the song's first chord does, unless the notes clearly
      // say otherwise. (The first chord alone was wrong where it wasn't the song's tonic: Starboy's
      // C and Thriller's E, each the relative major, which the notes' fit then kept for most of the
      // song; and where it was neither of the two (Better Off Alone's E), the intro's blended bars
      // could make it the relative major for good, in half the runs.)
      const home = this.opening.key;
      if (relative(k, home) && !tonicOf(this.keyHome, k)) {
        const h = fits.find((f) => same(f, home));
        if (k.score - h.score < 0.3) k = h;
      }
      // (keyRootMargin: set by tools/key-root-study.mjs to try other margins)
      k = preferCurrentKey(fits, k, this.key, this.keyBars, this.keyRootMargin ?? 0.1);
      const tonic = tonicOf(this.keyHome, k);
      if (tonic && !same(tonic, k)) k = fits.find((f) => same(f, tonic));
      // Change the displayed key only after the new one wins two bars running. After the first
      // eight bars, a relative or parallel key (A minor for C major, or C minor) needs eight: the
      // same notes, or the same home note with a different third, so which one wins is often a
      // close call, and the two would trade places. A key next door needs four (on a recording
      // the key went Bb major, D minor, Bb major, D minor in 25 seconds; real key changes, often
      // to a key next door, come a few bars later). Once a key has been shown for 16 bars it's
      // the song's, and a change takes twice as long (16, 12, and 8 bars for any other key): on
      // whole songs from a recording (Oct 15) the key still went A major, F# minor, A major, F#
      // minor in one; with this, half the changes, and the test songs' keys found as before. The
      // other mode on the same home note, when the chords vouch for it, needs only two: the notes
      // had the mode wrong. So does the relative key when the tonic heard vouches for it.
      this.keyBars++;
      const settled = this.keyShown >= 16;
      const need = (mode && parallel(k, this.key)) || (tonic && relative(k, this.key)) ? 2 : this.keyBars <= 8 ? 2 : relative(k, this.key) || parallel(k, this.key) ? (settled ? 16 : 8) : nextDoor(k, this.key) ? (settled ? 12 : 4) : settled ? 8 : 2;
      if (!this.key || same(k, this.key)) { this.key = k || this.key; this.keyCand = null; this.keyCandN = 0; }
      else if (same(k, this.keyCand)) {
        if (++this.keyCandN >= need) { this.key = k; this.keyCand = null; this.keyCandN = 0; this.keyShown = 0; }
      } else { this.keyCand = k; this.keyCandN = 1; }
      this.keyShown++;
    },

    // Sidechain pumping, for .duck(): the chords and pads dipping under each kick and swelling
    // back, the way a compressor keyed off the kick does it (most house and EDM). Heard in the
    // 800-3000 Hz band (above the kick and most of the bass, below the hats): its level 40-150 ms
    // after a kick against 280-400 ms after, for kicks with no clap on them and nothing else
    // hitting before the band has come back (another kick, a clap). The middle of the last 24 such
    // dips: 3 dB or more and it pumps, under 1.5 dB and it's stopped. Measured on the test songs
    // (tools/checks.js): house with its pad pumping 8 dB reads about 5.2, without the pumping
    // about 1 (from 500 Hz up, the offbeat bass lifted that to 2.3). Also how deep, for
    // .duckdepth(): a tenth for every 0.8 dB, from .3 to .9, moving on a change of .2 or more.
    pumpCheck(t) {
      const K = this.pumpKicks;
      while (K.length && t - K[0] >= 0.42) {
        const k = K.shift();
        if (this.onsets.some((o) => (o.id === 'bd' || o.id === 'sd') && o.t > k + 0.02 && o.t < k + 0.42) || this.onsets.some((o) => o.id === 'sd' && Math.abs(o.t - k) < 0.03)) continue;
        let dip = 0, dn = 0, back = 0, bn = 0;
        for (let i = 0; i < this.bodyT.length; i++) {
          const d = this.bodyT[i] - k;
          if (d >= 0.04 && d <= 0.15) { dip += this.bodyV[i]; dn++; }
          else if (d >= 0.28 && d <= 0.4) { back += this.bodyV[i]; bn++; }
        }
        if (dn < 3 || bn < 3) continue;
        this.pumpDips.push(back / bn - dip / dn);
        if (this.pumpDips.length > 24) this.pumpDips.shift();
        if (this.pumpDips.length < 12) continue;
        this.pump = this.pumpDips.slice().sort((a, b) => a - b)[this.pumpDips.length >> 1];
        const depth = clamp(Math.round(this.pump / 0.8) / 10, 0.3, 0.9);
        if (!this.ducking && this.pump >= 3) { this.ducking = true; this.duckDepth = depth; this.note(`pumping: the chords dip ${this.pump.toFixed(1)} dB under the kick`); }
        else if (this.ducking && this.pump < 1.5) { this.ducking = false; this.note('pumping stopped'); }
        else if (this.ducking && Math.abs(depth - this.duckDepth) >= 0.2) this.duckDepth = depth;
      }
    },

    // .lpf() and .gain() numbers that follow the music. They move only on real changes (>15%).
    updateKnobs() {
      const a = this.knobAcc, k = this.knobs;
      if (!a.n) return;
      const step = (old, x, round) => (Math.abs(x - old) / old > 0.15 ? Math.round(x / round) * round : old);
      k.bassLpf = clamp(step(k.bassLpf, (a.bass / a.n) * 3, 50), 150, 4000);
      k.chordLpf = clamp(step(k.chordLpf, (a.chords / a.n) * 1.5, 100), 400, 9000);
      const hh = a.hh / a.n;
      k.hhMax = Math.max(hh, k.hhMax * 0.98);
      k.hhGain = step(k.hhGain, clamp(Math.sqrt(hh / k.hhMax), 0.1, 1), 0.1);
      this.knobAcc = { bass: 0, chords: 0, hh: 0, n: 0 };
    },

    estimateTempo(t) {
      const recent = this.onsets.filter((o) => o.t > t - 8);
      if (recent.length < 10) return;
      const N = 800, env = new Float32Array(N + 2), start = t - 8;
      const weight = (o) => ({ bd: 1, sd: 0.8, bass: 0.7 }[o.id] || 0.35) * Math.min(o.s, 1.5);
      for (const o of recent) {
        const w = weight(o);
        const i = Math.round((o.t - start) * 100);
        if (i < 1 || i >= N) continue;
        env[i] += w; env[i - 1] += w * 0.5; env[i + 1] += w * 0.5;
      }
      const ac = new Float32Array(172);
      for (let L = 30; L <= 170; L++) {
        let s = 0;
        for (let i = 0; i + L < N; i++) s += env[i] * env[i + L];
        ac[L] = s / (N - L);
      }
      // Besides how periodic the hits are, how well each tempo explains them, which settles the
      // usual misreadings (4/3, 3/2, 5/4, half or double the real tempo):
      // grid: the hits sit on its 16th notes, straight or swung (the 16ths between the 8ths come
      //   late), measured over 2-second stretches so a period that's slightly off doesn't smear it;
      // beats: the kicks and claps land on its beats (at the best phase), not between them.
      // That's how a listener tells too: drum & bass at half speed puts every snare between
      // beats, a shuffle read at 1.5x puts the backbeat between them.
      const strong = recent.filter((o) => o.id === 'bd' || o.id === 'sd');
      const hist = new Float32Array(32), win = [];
      const fit = (P) => {
        let grid = 0, gw = 0;
        for (let w0 = start; w0 < t; w0 += 2) {
          // this stretch's hits, in 8th notes, and where its 8ths fall
          let c8 = 0, s8 = 0, n = 0;
          win.length = 0;
          for (const o of recent) {
            if (o.t < w0 || o.t >= w0 + 2) continue;
            const w = weight(o), x = (2 * o.t) / P;
            win.push(w, x);
            c8 += w * Math.cos(2 * Math.PI * x); s8 += w * Math.sin(2 * Math.PI * x); n += w;
          }
          if (!n) continue;
          const at = Math.atan2(s8, c8) / (2 * Math.PI);
          let top = 0;
          for (const swing of [0, 0.16, 0.33]) {
            const mid = 0.5 + swing / 2; // where the 16th between two 8ths falls, in 8ths
            let c = 0, s = 0;
            for (let i = 0; i < win.length; i += 2) {
              let u = win[i + 1] - at;
              u -= Math.floor(u); // how far into its 8th
              const v = u < mid ? (u * 0.5) / mid : 0.5 + ((u - mid) * 0.5) / (1 - mid); // straightened
              c += win[i] * Math.cos(4 * Math.PI * v); s += win[i] * Math.sin(4 * Math.PI * v);
            }
            top = Math.max(top, Math.hypot(c, s));
          }
          grid += top;
          gw += n;
        }
        let beats = 1;
        if (strong.length >= 4) {
          hist.fill(0);
          let tot = 0, top = 0;
          for (const o of strong) { const w = weight(o); hist[Math.floor(((o.t / P) % 1) * 32) % 32] += w; tot += w; }
          for (let b = 0; b < 32; b++) { let sum = 0; for (let d = -4; d <= 4; d++) sum += hist[(b + d + 32) % 32]; top = Math.max(top, sum); }
          beats = top / tot;
        }
        return (gw ? grid / gw : 1) * beats ** 1.5;
      };
      // Music has about four hits a beat at its real tempo (8ths and 16ths across the kit). That
      // settles half versus double, which the rest can't: drum & bass read at half speed has
      // eight a beat, boom-bap read at double speed two.
      const span = recent[recent.length - 1].t - recent[0].t || 1;
      const score = new Float32Array(82), fits = new Float32Array(82);
      let bestL = 0, best = 0, total = 0;
      for (let L = 33; L <= 80; L++) { // 180 down to 75 bpm
        const bpm = 6000 / L, perBeat = (recent.length * L) / 100 / span;
        const prior = Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.55) ** 2) * Math.exp(-0.5 * (Math.log2(perBeat / 4) / 1.2) ** 2);
        fits[L] = fit(L / 100);
        score[L] = (ac[L] + 0.5 * ac[2 * L]) * prior * fits[L];
        total += score[L];
        // From 150 to 176 bpm a lag step is 2.5 to 3% of the beat, so a tempo between two (174 falls
        // between 0.34 and 0.35 s) drifts off either one's grid over the 8 seconds, and lost to half
        // of it (0.69 s, almost exactly a step): drum & bass locked at 87 in 3 of 12 tries. A third
        // of a step either side is tried there too, for picking the best (not for how sure it is).
        if (L >= 34 && L <= 40) {
          const refined = Math.max(fits[L], fit((L - 0.33) / 100), fit((L + 0.33) / 100));
          if (refined > fits[L]) { fits[L] = refined; score[L] = (ac[L] + 0.5 * ac[2 * L]) * prior * refined; }
        }
        if (score[L] > best) { best = score[L]; bestL = L; }
      }
      if (!bestL || best <= 0) return;
      if (this.timingBank) {
        const peaks=Array.from({length:48},(_,i)=>i+33).sort((a,b)=>score[b]-score[a]);
        const primary=6000/peaks[0];
        this.timingTemps=[this.tempo.locked ? this.tempo.bpm : primary];
        for(const bpm of [primary,primary/2,primary*2,...peaks.map(L=>6000/L)]) {
          if(bpm>=60&&bpm<=200&&this.timingTemps.every(b=>Math.abs(bpm-b)/b>.06))this.timingTemps.push(bpm);
          if(this.timingTemps.length===4)break;
        }
        this.hypotheses=timingHypotheses(this.onsets,this.tonalTiming,t,this.timingTemps);
        const tempoSupport=new Map(this.timingTemps.map(bpm=>[bpm,fit(60/bpm)]));
        for(const h of this.hypotheses) {
          // Pulse fit is independent of the bar rotation. Keep the rhythm alternatives
          // explicit even when the existing tempo change guards elect to hold the grid.
          h.tempoSupport=tempoSupport.get(h.bpm);
          h.jointSupport=h.tempoSupport*h.pulseSupport;
        }
      }
      this.rhythm = { fit: fits[bestL], conf: 1 - total / 48 / best, bpm: 6000 / bestL };
      const a = score[bestL - 1] || 0, b = score[bestL], c = score[bestL + 1] || 0;
      const den = a - 2 * b + c;
      const delta = den ? clamp((0.5 * (a - c)) / den, -0.5, 0.5) : 0;
      const conf = 1 - total / 48 / best;
      // How much better this reading scores than the tempo we're locked to.
      const T = this.tempo, Lk = T.locked ? 6000 / T.bpm : 0;
      const held = Lk >= 33 && Lk <= 80 ? Math.max(score[Math.floor(Lk)], score[Math.ceil(Lk)]) : 0;
      // A drum tempo needs drums: kicks or claps, 4 at least in the 8 seconds (with fewer, beats
      // above can't check where they land). Without them, the regular shimmer of a pad or the
      // syllables of talking can pass for a beat here; that's left to the whole sound's tempo
      // (fluxUpdate), which checks for a steady pulse all through.
      const drums = strong.length >= 4;
      // And how well the hits fit the locked tempo's grid (its double or half, outside the range).
      let Lf = Lk;
      while (Lf > 80) Lf /= 2;
      while (Lf && Lf < 33) Lf *= 2;
      const heldFit = Lf ? Math.max(fits[Math.floor(Lf)], fits[Math.ceil(Lf)]) : 0;
      // an estimate stuck at the edge of the 75-180 range is usually a double- or half-time reading
      this.tempoUpdate(t, 6000 / (bestL + delta), conf, bestL <= 33 || bestL >= 80, held > 0 ? best / held : Infinity, drums ? fits[bestL] : 0, drums ? heldFit : 0);
    },

    tempoUpdate(t, bpm, conf, atEdge, gain = Infinity, fit = 1, heldFit = 0) {
      const T = this.tempo;
      const near = (x, y) => Math.abs(x - y) / y < 0.035;
      // Double or half the locked tempo is the same beat counted differently.
      const octave = (x, y) => [2, 0.5].some((r) => Math.abs(x - y * r) / (y * r) < 0.06);
      // Only a clear beat gets locked onto: one tempo standing out (music measures 0.86 and up,
      // talking or ambience under 0.8) whose grid the hits actually fit (music mostly 0.33 and
      // up, a livestream's talk and game sounds mostly under 0.25).
      const dense = this.dense(t, bpm), clear = conf >= 0.82 && fit >= 0.25 && dense;
      // (a reading that agrees with the tempo this song had last time (song-memory.js) is enough to lock on: the next bars check it, as any lock)
      const seed = !T.locked && !!this.prior?.bpm && Math.abs(bpm - this.prior.bpm) / this.prior.bpm < 0.02 && conf >= 0.6 && fit >= 0.1 && dense;
      if (clear) T.clearAt = t;
      // what the drums have read since the lock, fairly sure (the last minute of it: see repeatsThere)
      if (T.locked && fit > 0 && conf >= 0.6) { T.heard.push(bpm); if (T.heard.length > 120) T.heard.shift(); }
      if (this.timingBank && !T.locked) {
        // Provisional pulse is display only. Repetition and density guards still apply.
        const stable = T.previewBpm && near(bpm,T.previewBpm);
        T.previewN = clear ? (stable ? (T.previewN||0)+1 : 1) : 0;
        T.previewBpm=bpm;
        T.provisional=T.previewN>=2 && this.repeats(t,bpm)>=.5 ? {bpm, since:stable ? (T.provisional?.since ?? t) : t, confidence:Math.min(.8,conf*fit)} : null;
      }
      // No clear beat for a while after music. In a song (a breakdown, a quiet verse) the beat
      // comes back at the same tempo, so keep it: the parts go dim until they're heard again, and
      // the drop effect fires when the kick returns. Without a song to go on (a stream going from
      // music to talking, say), let the beat go after a minute. (Clear means a lower bar than
      // locking on.)
      if (T.locked) {
        T.unclearN = conf >= 0.8 && fit >= 0.2 ? 0 : (T.unclearN || 0) + 1;
        if (T.unclearN >= 120 && !this.song().known && !T.tapped) {
          this.note('no clear beat any more: listening again');
          this.reset();
          this.on.newSong();
          return;
        }
      }
      // A different reading only counts if it clearly beats the tempo we have, so two close
      // readings can't keep trading places. (Double or half never does: some beats, like drum &
      // bass, score about the same both ways, and switching back and forth would be worse.) A
      // tempo you tapped stays until the song changes or you tap again.
      // Once locked, a change of tempo can also come from readings whose grid the hits fit less
      // than a lock needs (0.18 rather than 0.25), as long as they're as sure of it and beat the
      // tempo held by half again: in a DJ mix the new song plays over the end of the old one, and
      // its hits fit untidily for a while. Crossfades between songs 9 to 27% apart in tempo were
      // followed about 2.5 s sooner, and a recorded mix going from 133 to 139.6 at all (it never
      // did in the 7 s left of it); on the logs of 42 songs and 19 test songs nothing else moved
      // (Oct 20).
      const changing = T.locked && conf >= 0.82 && fit >= 0.18 && dense && gain >= 1.5;
      if (T.locked && (T.tapped || near(bpm, T.bpm) || octave(bpm, T.bpm) || atEdge || gain < 1.3)) {
        T.candN = 0; // same beat; fine-tuning happens in updatePhase from the hits themselves
      } else if (clear || changing || seed) {
        if (T.cand && near(bpm, T.cand)) { T.cand = T.cand * 0.7 + bpm * 0.3; T.candN++; }
        else { T.cand = bpm; T.candN = 1; }
        // a real tempo change has to hold for 3 seconds before the patterns get relearned
        if (seed && T.candN >= 1) {
          this.lockTo(t, T.cand, `tempo lock ${T.cand.toFixed(1)} (as last time)`); // (at what is heard, not at the kept tempo: a song's tempo is not the same to the 1% every time it is heard)
        } else if (T.candN >= (T.locked ? 6 : (this.timingBank ? 3 : 4)) && (T.locked || this.repeats(t, T.cand) >= 0.35) && this.repeatsThere(t, T.cand)) {
          this.lockTo(t, T.cand, T.locked ? `tempo change ${T.bpm.toFixed(1)} -> ${T.cand.toFixed(1)}` : `tempo lock ${T.cand.toFixed(1)}`);
        }
      }
      // The drums' reading lately, clear or not: the readings running at one tempo, with drums (fit
      // is 0 without them) and fairly sure. Most real songs measure under the clear bar (conf 0.6 to
      // 0.85, fit 0.1 to 0.3, on the songs of a 17-minute recording of Oct 15) while holding the
      // right tempo for seconds on end. Held for 3 seconds (6 readings), each conf 0.75 and fit 0.18
      // or more, it locks (Hard Refresh: 150 at 7 s, where the whole sound's reading would have
      // locked it at 100; Outside Those Doors: 160 at 5 s, not 80 at 10).
      const sure = fit > 0 && conf >= 0.6, run = T.drumRun;
      if (sure && run.length && near(bpm, run[run.length - 1].bpm)) run.push({ t, bpm, conf, fit, dense });
      else T.drumRun = sure ? [{ t, bpm, conf, fit, dense }] : [];
      if (T.drumRun.length > 12) T.drumRun.shift();
      const held = T.drumRun.slice(-6);
      if (!T.locked && held.length === 6 && held.every((r) => r.conf >= 0.75 && r.fit >= 0.18 && r.dense) && this.repeats(t, held[5].bpm) >= 0.35) {
        const mean = held.reduce((a, r) => a + r.bpm, 0) / 6;
        this.lockTo(t, mean, `tempo lock ${mean.toFixed(1)} (the drums held it)`);
      }
      // Locked at 2/3 or 3/2 of the real tempo: the usual misreading of breakbeats (kicks a beat
      // and a half apart sound like the beat of a tempo two thirds as fast) and shuffles. Readings
      // of the real one seldom come clear in such music, so the usual change (6 clear readings)
      // never comes: I Must Apologise (drum & bass at 157) locked at 103 and stayed a minute
      // (Oct 16), while the drums read 157 every few seconds, the hits fitting its grid about
      // twice as well. So a sure reading at 3:2 or 2:3 of the locked tempo (within 6%) whose grid
      // the hits fit 1.5 times as well or more, in 6 of the drums' last 12 readings, changes it.
      // 3:2, and (tempoFix) 4:3 at a gentler 1.25: other ratios come from odd bars and fills (Take
      // Five, in 5/4, read at 3/5 and 3/4 of its tempo for seconds on end; Dancin at 4/5), but at 4:3
      // house's syncopated intros lock wrong (Gypsy Woman's 160 for its 120) and its kicks fit the
      // right grid 1.2-1.6 times as well for 30 s before 1.5 came round. Replayed on the onset logs of
      // 20 songs and 36 test runs at three timings, locked as heard, at the right tempo or at a 3:2
      // one: no right tempo moved, and wrong ones came right (I Must Apologise after 11-14 s).
      if (T.locked && !T.tapped && fit > 0) {
        const at32 = [1.5, 2 / 3].some((r) => Math.abs(bpm / T.bpm - r) / r < 0.06);
        const at43 = !!this.tempoFix && [4 / 3, 3 / 4].some((r) => Math.abs(bpm / T.bpm - r) / r < 0.06);
        const better = !atEdge && conf >= 0.6 && ((at32 && fit >= 0.1 && fit >= 1.5 * heldFit) || (at43 && fit >= 0.15 && fit >= this.tempoFix.fit43 * heldFit));
        T.better.push(better ? bpm : 0);
        if (T.better.length > 12) T.better.shift();
        const same = better ? T.better.filter((b) => b && near(b, bpm)) : [];
        const mean = same.length >= 6 ? same.reduce((a, b) => a + b, 0) / same.length : 0;
        if (mean && this.repeatsThere(t, mean)) this.lockTo(t, mean, `tempo change ${T.bpm.toFixed(1)} -> ${mean.toFixed(1)} (the hits fit it better)`);
      }
      // The drums reading the same beat 1.5 to 3.5% off the tempo held, reading after reading: that's the tempo. A reading
      // that near counts as the same beat, left to updatePhase's fit, but that fit counts the hits on the grid it has, so a
      // grid 3% off fits itself and stays (and it won't move over 2% anyway): Gotye locked at 133 for its 129 and kept it
      // 76 s, Dance (heard from 1:00) 116 for its 113 all through, Storm 133 for its 137, the drums reading the right tempo
      // every half second all along. So 6 sure readings running (conf 0.75 and fit 0.18, as the drums need to lock), all
      // off by 1.5% or more on the same side, move the tempo to their middle one. (Not a tapped tempo, nor one from the
      // whole sound, which follows its own readings: fluxUpdate.)
      if (T.locked && !T.tapped && !T.byFlux) {
        const off = bpm / T.bpm - 1, D = T.drift;
        if (conf >= 0.75 && fit >= 0.18 && Math.abs(off) < 0.035) D.push(off); else D.length = 0;
        if (D.length > 6) D.shift();
        if (D.length === 6 && D.every((o) => Math.sign(o) === Math.sign(off) && Math.abs(o) >= 0.015)) {
          const to = T.bpm * (1 + D.slice().sort((a, b) => a - b)[3]);
          this.note(`tempo ${T.bpm.toFixed(1)} -> ${to.toFixed(1)} (the drums read it, 6 times running)`);
          this.setPeriod(t, to, false);
          D.length = 0;
        }
      }
      if (T.locked) this.updatePhase(t);
    },

    // Are there enough kicks and claps to be a beat at bpm: half a hit a beat or more, over the
    // last 8 seconds (or since the sound started, 2 at least). Songs have one or more (four on the
    // floor 1, kick and backbeat 1.25); the talking test sound's game noises, about 0.4, once held
    // a steady 125 for 5 seconds and locked.
    // Do the hits repeat, as drums do? The kicks, claps and hats of the last 8 seconds on a 16th grid
    // fitted finely (the tempo within 2.5% of bpm, in tenths of a percent, and the phase in 128ths
    // of a 16th, the most hits within 15 ms of a 16th): the share with one of their kind on the
    // same 16th a bar or half a bar before or after, whichever is more. Music repeats (on the logged
    // runs 0.5 and up at its lock, by the time it locks); random thumps don't: the talking test
    // sound's game noises (a thump, a bang or a click at about one a second, at random) locked a beat
    // through the drum rules in two of four takes, there under 0.35. Worked out only when a lock is
    // about to happen.
    repeats(t, bpm) {
      if (t !== this.repAt) { this.repAt = t; this.repCache.clear(); }
      const key = Math.round(bpm * 1000);
      if (this.repCache.has(key)) return this.repCache.get(key);
      const s = this.onsets.filter((o) => o.t > t - 8 && (o.id === 'bd' || o.id === 'sd' || o.id === 'hh'));
      if (s.length < 4) { this.repCache.set(key, 0); return 0; }
      let best = -1, q16 = 0, phase = 0;
      for (let k = -25; k <= 25; k++) {
        const q = 15 / (bpm * (1 + k * 0.001));
        for (let j = 0; j < 128; j++) {
          const ph = (j / 128) * q;
          let c = 0;
          for (const o of s) { const x = (o.t - ph) / q; if (Math.abs(x - Math.round(x)) * q < 0.015) c++; }
          if (c > best) { best = c; q16 = q; phase = ph; }
        }
      }
      const at = (o) => Math.round((o.t - phase) / q16), sets = { bd: new Set(), sd: new Set(), hh: new Set() };
      // An off-grid hit isn't repetition evidence just because rounding puts it near another.
      // Keep all hits in the denominator: a grid fitting only a few mustn't score a perfect loop.
      const fitted = s.filter((o) => Math.abs(o.t - phase - at(o) * q16) < 0.015);
      for (const o of fitted) sets[o.id].add(at(o));
      const share = (gap) => fitted.filter((o) => { const k = at(o), S = sets[o.id]; return S.has(k + gap) || S.has(k - gap); }).length / s.length;
      const v = Math.max(share(16), share(8));
      this.repCache.set(key, v);
      return v;
    },

    // A change to 3:2, 2:3, 4:3 or 3:4 of the locked tempo (from the drums or the whole sound) also
    // needs the hits to repeat at least as well in bars of the new tempo (repeats): dubstep's
    // triplet wobbles and riddim's half-time hits read for seconds on end as a tempo 3/4 or 2/3 as
    // fast (a dubstep remix at 140 went to 105 in its triplet wobbles, a riddim track at 141 to 95
    // in its drop), but their bars repeat at their own tempo, not there; a wrong lock (a breakbeat
    // at 2/3, house at 4/3) repeats better at the right one, so it still comes right.
    // A tempo held 45 s or more takes a clear win (0.1 more) to leave: the scores can be close. The
    // corrections of a wrong lock come early (Gypsy Woman 160 -> 120 at 0.444 against 0.417, 19 s
    // after its lock; I Must Apologise 105 -> 157 at 0.742 against 0.730, after 23 s), while the
    // dubstep remix's breakdown went from 140, held 83 s, to 105 at 0.718 against 0.692, for 40 s.
    // They have to repeat as music does, too (0.35, as for a lock): where neither tempo's bars
    // repeat, a little more at the new one proves nothing. On the detection bench (Nov 1) a right
    // tempo went to 3:4, 2:3 or 4:3 of itself that way six times (five songs), for 12 to 52 s, the new
    // one repeating 0.11 to 0.25 (once the two tied at 0.11); the wrong locks that came right, 0.49 and up.
    // And the drums must have read the new tempo, since the lock, at least as often as the one held
    // (or its double or half). A song's tempo stays put while its sections change: a stretch of
    // Crave You reads as 105 for 7 s, its bars repeating better there (0.61) than at its 140 (0.40),
    // after the drums had read 140 for 80 s. Asked only of a tempo they have read 40 times (about
    // 20 s of readings) since the lock: one read less has nothing to hold with (I'm Not Alone,
    // locked at 87 on the whole sound before its drums came in at 131: 15 readings of 87 then, and
    // at 44.1 kHz waiting for 15 of 131 held the wrong tempo 4.6 s longer). Unless the held tempo's
    // bars don't repeat at all any more (under 0.1): then the song changed under it (the test song
    // going from 128 to 85).
    repeatsThere(t, bpm) {
      const T = this.tempo;
      const related = T.locked && [1.5, 2 / 3, 4 / 3, 3 / 4].some((r) => Math.abs(bpm / T.bpm - r) / r < 0.06);
      if (!related) return true;
      const margin = t - (T.lockedAt ?? t) >= 45 ? 0.1 : 0, there = this.repeats(t, bpm), here = this.repeats(t, T.bpm);
      // (the floor only where there are drums to repeat: repeats() is 0 without them, and a song with none, locked from the
      // whole sound at 3:2 or 4:3 of its tempo, would have no way back)
      const drums = this.onsets.filter((o) => o.t > t - 8 && (o.id === 'bd' || o.id === 'sd' || o.id === 'hh')).length >= 4;
      if ((drums && there < 0.35) || there < here + margin) return false;
      const near = (x, y) => Math.abs(x - y) / y < 0.035;
      const held = T.heard.filter((x) => [1, 2, 0.5].some((k) => near(x, T.bpm * k))).length;
      return held < 40 || here < 0.1 || T.heard.filter((x) => near(x, bpm)).length >= held;
    },

    dense(t, bpm) {
      const first = this.onsets.length ? this.onsets[0].t : t, span = Math.max(2, Math.min(8, t - first));
      let n = 0;
      for (const o of this.onsets) if (o.t > t - span && (o.id === 'bd' || o.id === 'sd')) n++;
      return n / ((span * bpm) / 60) >= 0.5;
    },

    // Tapping the beat (space): from the fourth tap the tempo is the taps' middle gap, without
    // folding its octave, with the beats on the taps and the first tap starting a bar. For a
    // song it can't find the beat of, or finds wrong; it stays (the hits still fine-tune where the
    // beats fall) until the song changes. A pause of 2 seconds starts the count over. Returns how
    // many taps there are so far.
    tap(t) {
      const taps = (this.taps ||= []);
      if (taps.length && t - taps[taps.length - 1] > 2) { taps.length = 0; this.firstTap = null; }
      if (this.firstTap == null) this.firstTap = t;
      taps.push(t);
      if (taps.length > 8) taps.shift();
      if (taps.length < 4) return taps.length;
      const gaps = taps.slice(1).map((x, i) => x - taps[i]).sort((a, b) => a - b);
      const bpm = 60 / gaps[Math.floor(gaps.length / 2)];
      const T = this.tempo;
      this.lockTo(t, bpm, `tempo tapped ${bpm.toFixed(1)}`, taps[taps.length - 1]);
      T.byFlux = false;
      T.tapped = true;
      // beat numbers count back from the last tap (0): the first tap of the count starts a bar
      const down = (((-Math.round((taps[taps.length - 1] - this.firstTap) / T.P)) % 4) + 4) % 4;
      if (down !== T.down) { this.relabel(4 * (down - T.down)); T.down = down; }
      return taps.length;
    },

    // Locks onto bpm (or changes to it), with a beat at beatAt if that's known (else at the last
    // kick), and starts learning the patterns again. A beat given means the tempo came from the
    // whole sound (fluxUpdate), not the drums.
    lockTo(t, bpm, what, beatAt) {
      const T = this.tempo, fix = this.tempoFix;
      // The first lock (not a tapped one): where do the bars repeat, here or at 3:4 or 4:3 of it (see
      // tempoFix)? Clearly better there: that's the tempo (its beats from the hits, not this reading's).
      // About as well: wait for the song to say, a while.
      if (fix && !T.locked && !/tapped/.test(what)) {
        const here = this.repeats(t, bpm), alts = [3 / 4, 4 / 3].map((r) => bpm * r).filter((x) => x >= 75 && x <= 180);
        let best = bpm, top = here;
        const slow = bpm * 0.75, rs = slow >= 75 ? this.repeats(t, slow) : 0;
        if (rs >= here + fix.margin) { top = rs; best = slow; }
        if (best !== bpm) {
          what = `tempo lock ${best.toFixed(1)} (its bars repeat: ${top.toFixed(2)}, against ${here.toFixed(2)} at ${bpm.toFixed(1)})`;
          bpm = best;
          beatAt = undefined;
        } else {
          T.firstTry ??= t;
          if (t - T.firstTry < fix.wait && alts.some((x) => this.repeats(t, x) >= here - fix.tie)) return;
        }
      }
      this.tape?.lock(bpm, T.down);
      this.note(what);
      const before = T.locked ? this.stepAt(t) : null;
      this.freeEnd();
      T.locked = true;
      T.lockedAt = t;
      T.byFlux = beatAt !== undefined;
      T.tapped = false;
      this.setPeriod(t, bpm, true);
      if (beatAt !== undefined) T.t0 = beatAt;
      let lockedBest = null;
      if (this.timingBank && !/tapped/.test(what)) {
        const bank=timingHypotheses(this.onsets,this.tonalTiming,t,[bpm]);
        const best=bank.find(h=>h.pulseSupport>=.55 && h.hits>=4);
        if(best) {
          // Number from the most recent supported bar one, not the engine wall clock.
          const one=best.anchor+best.down*T.P;
          T.t0=one+Math.floor((t-one)/(4*T.P))*4*T.P; T.n0=0; T.down=0;
          T.downN=0; T.downHeld=0;
          lockedBest = best;
        }
        this.hypotheses=bank;
      }
      if (before !== null) {
        T.renumber += this.stepAt(t) - before; // new numbering from here on
        // a new tempo, perhaps a new song: its key comes in at the usual pace, not a settled one's
        this.keyShown = 0;
      }
      T.candN = T.frun = 0;
      T.better = []; T.drift = [];
      T.heard = [];
      // Start learning again, but keep showing the old patterns until new ones settle.
      for (const id of PARTS) {
        const v = this.v[id];
        v.grid.fill(0); v.on.fill(false); v.hitBar.fill(-999);
        v.sig = null; v.sigN = 0; v.four = false;
        v.long.fill(0); v.counts.length = 0; // (the hats' fallback memory too: a new grid)
      }
      this.bt.bars.clear();
      this.kickB.fill(0);
      this.snareB.fill(0);
      this.changeB.fill(0); this.sectionB.fill(0); this.beatDb.length = 0; this.secCand = null;
      this.ringN.fill(0);
      this.ringBeat = null;
      T.half = null;
      T.halfN = T.halfOff = 0;
      T.halfSeen = false;
      T.halved = false;
      T.ringTop = -Infinity;
      this.prevBeatChroma = this.prevBeatBass = null;

      T.provisional=null; T.pulseConfidence=T.barConfidence=null;
      this.resetClocks();
    },

    // A tempo reading from every instrument's onsets together (strummed or picked guitar, piano,
    // voice, not just drums): how strongly the last 10 seconds of them repeat at each tempo from
    // 75 to 180 bpm, every multiple of the beat counted in. pulse: how strong the best one is
    // (measured live: songs with drums 0.4 to 1.3, soft ones 0.15 to 0.6, talking up to about
    // 0.25, so it can't tell those last two apart alone; support below does). beatAt: when a beat
    // fell, the time that lines the most onsets up on the beats.
    fluxTempo(t, lockedBpm = 0) {
      const ts = this.fluxT, vs = this.fluxV;
      if (ts.length < 2) return null;
      const start = Math.max(ts[0], t - 10), n = Math.floor((t - start) * 100);
      if (n < 600) return null; // 6 seconds at least
      // onto a 100 Hz grid, then just the onsets: above the level around them (0.4 s), less the mean
      const on = new Float32Array(n), pre = new Float64Array(n + 1);
      for (let i = 0, j = 0; i < n; i++) {
        const x = start + i / 100;
        while (j < ts.length - 2 && ts[j + 1] < x) j++;
        const u = ts[j + 1] > ts[j] ? clamp((x - ts[j]) / (ts[j + 1] - ts[j]), 0, 1) : 0;
        on[i] = vs[j] + (vs[j + 1] - vs[j]) * u;
        pre[i + 1] = pre[i] + on[i];
      }
      let mean = 0;
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 20), b = Math.min(n, i + 20);
        on[i] = Math.max(0, on[i] - (pre[b] - pre[a]) / (b - a));
        mean += on[i] / n;
      }
      for (let i = 0; i < n; i++) on[i] -= mean;
      const ac = new Float32Array(321);
      let a0 = 0;
      for (let i = 0; i < n; i++) a0 += on[i] * on[i];
      if (a0 <= 0) return null;
      for (let L = 33; L <= 320 && L < n; L++) {
        let s = 0;
        for (let i = 0; i + L < n; i++) s += on[i] * on[i + L];
        ac[L] = s / a0;
      }
      const comb = (L) => ac[L] + 0.5 * ac[2 * L] + 0.33 * ac[3 * L] + 0.25 * ac[4 * L];
      const score = new Float32Array(82);
      let bestL = 0;
      for (let L = 33; L <= 80; L++) {
        score[L] = Math.max(0, comb(L)) * Math.exp(-0.5 * (Math.log2(6000 / L / 120) / 0.55) ** 2);
        if (score[L] > (score[bestL] || 0)) bestL = L;
      }
      if (!bestL) return null;
      const a = score[bestL - 1] || 0, b = score[bestL], c = score[bestL + 1] || 0, den = a - 2 * b + c;
      const L = bestL + (den ? clamp((0.5 * (a - c)) / den, -0.5, 0.5) : 0);
      // the beats: counting back from now in steps of L, the phase that lands on the most onset
      let phase = 0, top = -Infinity;
      for (let p = 0; p < L; p++) {
        let s = 0;
        for (let x = n - 1 - p; x >= 1; x -= L) { const i = Math.round(x); s += on[i - 1] + on[i] + (on[i + 1] ?? 0); }
        if (s > top) { top = s; phase = p; }
      }
      // Does each half of the stretch show that beat on its own? Readings this far apart share
      // most of their 10 seconds, so a chance pattern in talking (a run of evenly spaced syllables)
      // can win several in a row; a real beat runs through both halves. support: the weaker half's
      // pulse at the beat (measured live: songs with drums 0.5 to 1, a soft song with a steady
      // pulse 0.15 to 0.4, talking at most 0.18).
      const half = (a, b) => {
        let m = 0;
        for (let i = a; i < b; i++) m += on[i] / (b - a);
        const at = (lag) => { let s = 0; for (let i = a; i + lag < b; i++) s += (on[i] - m) * (on[i + lag] - m); return s; };
        const h0 = at(0);
        return h0 > 0 ? [1, 2, 3, 4].reduce((s, k, j) => s + [1, 0.5, 0.33, 0.25][j] * at(k * bestL), 0) / h0 : 0;
      };
      const support = Math.min(half(0, n >> 1), half(n >> 1, n));
      // gain: how much better this reading scores than the tempo we're locked to (if any)
      const Lk = lockedBpm ? 6000 / lockedBpm : 0;
      const held = Lk >= 33 && Lk <= 80 ? Math.max(score[Math.floor(Lk)], score[Math.ceil(Lk)]) : 0;
      // Finer: the comb works in whole steps of 10 ms, so a tempo between two (128 bpm is 46.9
      // steps, between 127.7 and 130.4) came out wherever the noise put it, and a tempo locked from
      // here followed it (on a steady synth track at 128: 127.6 up to 130.4 and back in ten
      // seconds). So the beat length is fitted to the onsets of all ten seconds: about twenty beats
      // counted back from now, the length moved in fiftieths of a step near the comb's answer, the
      // phase in halves, the onsets smoothed a little and read between samples.
      const sm = new Float32Array(n);
      for (let i = 0; i < n; i++) sm[i] = 0.25 * on[Math.max(0, i - 1)] + 0.5 * on[i] + 0.25 * on[Math.min(n - 1, i + 1)];
      const read = (x) => { const i = Math.floor(x), f = x - i; return i >= 0 && i + 1 < n ? sm[i] * (1 - f) + sm[i + 1] * f : 0; };
      let fineL = L, finePhase = phase, top2 = -Infinity;
      for (let Lf = L - 0.6; Lf <= L + 0.6 + 1e-9; Lf += 0.02) {
        for (let p = 0; p < Lf; p += 0.5) {
          let s = 0;
          for (let x = n - 1 - p; x >= 1; x -= Lf) s += read(x);
          if (s > top2) { top2 = s; fineL = Lf; finePhase = p; }
        }
      }
      return { bpm: 6000 / fineL, pulse: comb(bestL), support, beatAt: start + (n - 1 - finePhase) / 100, gain: held > 0 ? score[bestL] / held : Infinity };
    },

    // When the drums give no clear beat (an acoustic song, a piano ballad, a quiet intro), locks
    // onto the whole sound's tempo once it has held for 3 seconds: the reading from 3 seconds ago
    // and at least 3 in 5 of those since (one every half second) agree on it (within 3.5%), each
    // with a pulse of 0.2 and up that both halves of its 10 seconds show on their own (0.15 and
    // up). Readings half a second apart share nine and a half of their ten seconds, so two running
    // agreeing proved little. Tried on the readings of 12 test runs (talk 6 takes, ambient 4,
    // acoustic 2) and 10 recordings: two running locked falsely 4 times (a chance pulse in talking
    // or in detuned pads beating, held for a second or two) and one recording at half its tempo;
    // holding 2 seconds, 2 false locks; 3 seconds, none, and every recording with a beat locked at
    // the right tempo, 2 to 8 seconds later than before; 4 or 5, one never locked. A song without a
    // steady pulse (a rubato ballad) keeps waiting for one, rather than risk locking onto talking. A
    // tempo found this way follows the readings that agree with it and moves when three running
    // agree on another; locked onto the drums, a strong pulse at the locked tempo (or double or
    // half) only counts as the beat still being there.
    fluxUpdate(t) {
      const T = this.tempo;
      if (T.tapped) return; // neither flux drift nor a different octave can replace a manual tempo
      const sameBeat = (a, b) => [1, 2, 0.5].some((k) => Math.abs(a - b * k) / (b * k) < 0.06);
      if (T.locked && !T.byFlux) {
        if (T.unclearN > 0) {
          const r = this.fluxTempo(t);
          if (r && r.pulse >= 0.3 && sameBeat(r.bpm, T.bpm)) T.unclearN = 0;
        }
        return;
      }
      const r = this.fluxTempo(t, T.locked ? T.bpm : 0);
      // The drums' reading (this tick's, if there was one) and this one agree, within 3%, three
      // times running, with a pulse of 0.3 or more here: two ways of hearing the beat that rarely
      // agree by chance. Locks well before either is sure alone (Bad Girls: 9.5 s, not 15.5; I Like:
      // 7.5, not 9.5). (With a weaker pulse, 0.2, the intro of reborn locked at 133 for its 148.)
      if (!T.locked) {
        const d = T.drumRun.length ? T.drumRun[T.drumRun.length - 1] : null;
        if (r && r.pulse >= 0.3 && d && t - d.t < 0.4 && d.fit >= 0.1 && Math.abs(d.bpm - r.bpm) / r.bpm < 0.03 && this.dense(t, r.bpm)) {
          if (T.agreeN && Math.abs(r.bpm - T.agreeBpm) / T.agreeBpm < 0.03) { T.agreeN++; T.agreeBpm = (T.agreeBpm + r.bpm) / 2; }
          else { T.agreeN = 1; T.agreeBpm = r.bpm; }
          if (T.agreeN >= 3) {
            this.lockTo(t, T.agreeBpm, `tempo lock ${T.agreeBpm.toFixed(1)} (the drums and the whole sound agree)`, r.beatAt);
            // the drums had their say: they keep it (as when they lock alone), so the whole sound's
            // reading can't change it by itself later. Locked as the whole sound's, Umbraid's
            // 150 went to 100 for 7 seconds (its 2:3) while the drums weren't clear (Oct 16).
            T.byFlux = false;
            return;
          }
        } else T.agreeN = 0;
      }
      const ok = !!r && r.pulse >= 0.2 && r.support >= 0.15;
      T.fseen.push({ t, bpm: r ? r.bpm : 0, ok });
      while (T.fseen.length && T.fseen[0].t < t - 6) T.fseen.shift();
      if (!ok) { T.frun = 0; return; }
      if (T.frun && Math.abs(r.bpm - T.fbpm) / T.fbpm < 0.035) { T.fbpm = (T.fbpm + r.bpm) / 2; T.frun++; }
      else { T.fbpm = r.bpm; T.frun = 1; }
      const drums = t - T.clearAt < 1.5;
      if (T.locked) {
        // A reading straight on, within 3.5% of the tempo, is followed (a twentieth of the way each
        // half second: the reading still wobbles a little, and a tempo that followed it a fifth of
        // the way wandered with it; real drift, a band speeding up, is followed over about ten
        // seconds). It's the same beat within 3.5% at double or half too, but isn't followed from
        // there: those readings are rougher, and the grid wandered with them (the quiet test song's
        // hats came out half missed, Oct 21). Further off, double or half or not, it's another
        // tempo. Counted as the same beat within 6% at double and half, a lock that came out 4.6%
        // off kept it all song: We Will Rock You (81) locked at 154.8 on its first readings, then
        // read a steady 81 (162 doubled), and the beat drifted off its grid (Oct 20).
        let fb = T.fbpm;
        while (fb < T.bpm / 1.42) fb *= 2;
        while (fb > T.bpm * 1.42) fb /= 2;
        if (Math.abs(T.fbpm - T.bpm) / T.bpm < 0.035) this.setPeriod(t, T.bpm + 0.05 * (T.fbpm - T.bpm), false);
        if (Math.abs(fb - T.bpm) / T.bpm < 0.035) T.unclearN = 0;
        // A different tempo has to hold for 3 seconds and clearly beat the one we have, as with the
        // drums (tempoUpdate): a swung or shuffled song shows a pulse at 3:2 or 4:3 of its tempo
        // too, and the readings would trade places (100, 133 and 150 bpm, back and forth). At 3:2 or
        // 4:3 of it, the hits have to repeat as well there too (repeatsThere): Gypsy Woman went
        // 160 -> 120 -> 160 -> 120 this way in one take.
        else if (T.frun >= 6 && !drums && r.gain >= 1.3 && this.repeatsThere(t, T.fbpm)) this.lockTo(t, T.fbpm, `tempo change ${T.bpm.toFixed(1)} -> ${T.fbpm.toFixed(1)} (from the whole sound)`, r.beatAt);
        return;
      }
      // held for 3 seconds: the reading from then and 3 in 5 since agree, and passed
      const agrees = (h) => h.ok && Math.abs(h.bpm - T.fbpm) / T.fbpm < 0.035;
      const since = T.fseen.filter((h) => h.t >= t - 3.25);
      if (!since.length || t - since[0].t < 2.75 || !agrees(since[0]) || since.filter(agrees).length < 0.6 * since.length) return;
      // unless the drums are about to lock onto a different tempo of their own: theirs goes first
      if (T.candN >= 2 && drums && !sameBeat(T.cand, T.fbpm)) return;
      // or the drums have held a tempo of their own for a moment (3 readings) that isn't this beat
      // at all (3:2, say): wait for one of them to be sure
      const dr = T.drumRun;
      if (dr.length >= 3 && !sameBeat(dr[dr.length - 1].bpm, T.fbpm)) return;
      // The drums can still say which octave: kicks and claps running at double this for a moment
      // (3 readings, each conf 0.7 and half a hit a beat or more at their tempo) make it theirs,
      // and they keep it. Outside Those Doors, four on the floor at 160, locked at 80 this way in
      // one take of five; on 65 logged runs nothing else changes (a slow song's drums at double
      // its tempo are too thin for it).
      const last = dr.slice(-3);
      let bpm = T.fbpm;
      if (last.length === 3 && t - last[2].t < 1 && Math.abs(last[2].bpm - 2 * T.fbpm) / (2 * T.fbpm) < 0.06 && last.every((x) => x.conf >= 0.7 && x.dense)) {
        bpm = (last[0].bpm + last[1].bpm + last[2].bpm) / 3;
      }
      this.lockTo(t, bpm, `tempo lock ${bpm.toFixed(1)} (from the whole sound: no clear drums${bpm !== T.fbpm ? '; the drums say double' : ''})`, r.beatAt);
      if (bpm !== T.fbpm) T.byFlux = false;
    },

    setPeriod(t, bpm, fresh) {
      const T = this.tempo;
      if (fresh || !T.P) {
        const kick = [...this.onsets].reverse().find((o) => o.id === 'bd');
        T.t0 = kick ? kick.t : t;
        T.n0 = 0;
      } else {
        // Re-anchor near "now" so beat numbering stays continuous when the period changes.
        const n = Math.round((t - T.t0) / T.P);
        T.t0 += n * T.P;
        T.n0 += n;
        this.tape?.tempo(bpm);
      }
      T.bpm = bpm;
      T.P = 60 / bpm;
      // The tempo as shown (the code's setcpm, the ID card): a whole number that moves only when
      // the tempo has moved a whole bpm from it, so fine-tuning between 147.4 and 147.6 doesn't
      // retype the line as 147, 148, 147 (on a recording of Oct 15, all through a song)
      if (fresh || !T.shown || Math.abs(bpm - T.shown) >= 1) T.shown = Math.round(bpm);
    },

    updatePhase(t) {
      const T = this.tempo;
      // Fine-tune the period: fit a straight line through the last 10 seconds of hits against
      // their 16th-note numbers: kicks and claps on any 16th, hi-hats on the 8ths (swing moves the
      // 16ths in between). Sparse beats still give plenty of points that way. Recent hits count
      // more, so a band that speeds up or slows down is followed.
      let m = 0, w0 = 0, sn = 0, st = 0, snn = 0, snt = 0;
      for (const o of this.onsets) {
        if (o.t < t - 10 || o.id === 'bass') continue;
        const q = (4 * (o.t - T.t0)) / T.P, k = Math.round(q); // 16ths since t0
        if (Math.abs(q - k) > 0.2 || (o.id === 'hh' && k % 2 !== 0)) continue;
        const y = o.t - T.t0, w = Math.exp((o.t - t) / 4); // small numbers, for precision
        m++; w0 += w; sn += w * k; st += w * y; snn += w * k * k; snt += w * k * y;
      }
      const den = w0 * snn - sn * sn;
      if (!T.tapped && m >= 8 && den > 0) {
        const P = (4 * (w0 * snt - sn * st)) / den; // seconds per 16th, times 4
        if (Math.abs(P - T.P) / T.P < 0.02) this.setPeriod(t, 60 / (T.P + 0.3 * (P - T.P)), false);
      }
      // Phase. Drums land on 16th notes, but only some of those are beats: an average over every
      // hit gets dragged off the beat by syncopated kicks. So first, which 16th carries the beat:
      // the one with the most kick and clap weight (claps count more; they sit on the beat far
      // more reliably than kicks). Just after locking on, if another 16th clearly wins for 2
      // seconds, the beat moves there. After that it takes far more, because a song's beat doesn't
      // move: in breakbeats and live-coded patterns the kicks keep shifting between
      // sections and can outweigh the beat for a while, and following them flipped the beat half
      // a beat every 15 to 30 seconds. Then: the last 16 seconds (the latest counting most), a
      // third more weight (half again for half a beat, the usual mix-up), held for 6 seconds.
      const settled = t - (T.lockedAt ?? t) > 10, span = settled ? 16 : 6;
      const slots = [0, 0, 0, 0];
      for (const o of this.onsets) {
        if (o.t < t - span || (o.id !== 'bd' && o.id !== 'sd')) continue; // kicks and claps only
        const q = ((Math.round((4 * (o.t - T.t0)) / T.P) % 4) + 4) % 4;
        // by count, not loudness: one loud hit can't swing it
        slots[q] += (o.id === 'bd' ? 1 : 1.5) * (settled ? Math.exp((o.t - t) / 8) : 1);
      }
      let k = 0;
      for (let q = 1; q < 4; q++) if (slots[q] > slots[k]) k = q;
      // A clear vote from the confirmed kicks can settle an ambiguity left by the broader
      // timing attacks. Keep the whole short window: a few syncopated recent hits should not
      // erase the beat those parts have repeated. Sparse or divided evidence changes nothing.
      const kicks = [0, 0, 0, 0], snares = [0, 0, 0, 0];
      const kickBeats = Array.from({ length: 4 }, () => new Set());
      for (const o of this.phaseHits) {
        if (o.t < t - span) continue;
        const x = 4 * (o.t - T.t0) / T.P, n = Math.round(x);
        if (Math.abs(x - n) > 0.35) continue;
        const q = ((n % 4) + 4) % 4;
        if (o.id === 'bd') { kicks[q]++; kickBeats[q].add((n - q) / 4); } else snares[q]++;
      }
      const kickTotal = kicks.reduce((a, b) => a + b, 0);
      let kick = 0;
      for (let q = 1; q < 4; q++) {
        if (kicks[q] > kicks[kick]) kick = q;
      }
      const kickRunner = Math.max(...kicks.filter((_, q) => q !== kick));
      const snareTotal = snares.reduce((a, b) => a + b, 0), otherSnare = Math.max(...snares.filter((_, q) => q !== kick));
      const snareAgainst = snareTotal >= 6 && otherSnare >= 0.6 * snareTotal && otherSnare > 1.5 * snares[kick];
      const clearKick = !snareAgainst && kickTotal >= 8 && kickBeats[kick].size >= 0.4 * span / T.P && kicks[kick] >= 0.6 * kickTotal && kicks[kick] > 1.5 * kickRunner;
      const chosen = kick;
      // This evidence resolves the two competing eighths, not quarter-beat latency/swing.
      // Leave the existing sixteenth corrections (and their timing) alone.
      const clear = settled && clearKick && (k === 0 || k === 2) && (chosen === 0 || chosen === 2);
      if (clear) k = chosen;
      // The kick back after a break (a drop), on the same 16th next to the beat on 4 beats or more and on no other: the grid
      // slid a 16th through the breakdown, and a four-on-the-floor kick says where the beat is. It moves at once. (Anyma
      // "Eternity", Nov 6: the drop's kicks a 16th before each beat for 4 bars; the 16-second vote still held the
      // breakdown and waited 5.7 s.) Kicks only, not claps; never an 8th (that one has its own checks above).
      let jump = 0;
      if (settled && this.kickBackAt != null && t - this.kickBackAt < 6) {
        const at = [new Set(), new Set(), new Set(), new Set()];
        for (const o of this.phaseHits) {
          if (o.id !== 'bd' || o.t < this.kickBackAt - 1.5) continue;
          const x = 4 * (o.t - T.t0) / T.P, n = Math.round(x);
          if (Math.abs(x - n) <= 0.35) at[((n % 4) + 4) % 4].add(Math.floor(n / 4));
        }
        for (const q of [1, 3]) if (at[q].size >= 4 && at[0].size + at[2].size + at[4 - q].size === 0) jump = q;
      }
      if (jump) { k = jump; T.slotN = 0; T.slotCand = jump; }
      const need = !settled ? 1.15 : k === 2 ? 1.5 : 1.33;
      // (only with enough kicks and claps to go on: a stretch without drums proves nothing)
      if (k && (clear || (slots[k] > need * slots[0] && slots[0] + slots[1] + slots[2] + slots[3] >= 8))) {
        T.slotN = T.slotCand === k ? T.slotN + 1 : 1;
        T.slotCand = k;
      } else T.slotN = 0;
      if (jump || T.slotN >= (clear ? 4 : settled ? 12 : 4)) {
        const shift = k === 3 ? -1 : k; // the nearer way round
        T.t0 += (shift * T.P) / 4;
        this.tape?.shift(shift / 4);
        T.slotN = 0;
        this.kickB.fill(0);
        this.snareB.fill(0);
        if (!settled) this.changeB.fill(0);
        this.beatDb.length = 0; this.secCand = null;
        if (shift === 2) this.ringN.fill(0); // (the snare's ring was read around beats now half a beat off: the beats between)
        this.note(`beat moved ${shift > 0 ? 'later' : 'earlier'} by ${Math.abs(shift)}/16`);
        this.relabel(shift);
      }
      // Then fine-tune on the hits near the beat only, the latest counting most.
      let C = 0, S = 0, W = 0;
      for (const o of this.onsets) {
        if (o.t < t - 6 || (o.id !== 'bd' && o.id !== 'sd')) continue; // kicks and claps only
        const x = (o.t - T.t0) / T.P, d = x - Math.round(x);
        if (Math.abs(d) > 0.125) continue;
        const w = (o.id === 'bd' ? 1 : 0.6) * Math.min(o.s, 1.5) * Math.exp((o.t - t) / 2.5);
        C += w * Math.cos(2 * Math.PI * d);
        S += w * Math.sin(2 * Math.PI * d);
        W += w;
      }
      if (W < 1) return;
      T.t0 += (Math.atan2(S, C) / (2 * Math.PI)) * T.P * 0.6;
    },

    // Where time t falls on the step grid (16 per bar, counted from the start), or null.
    // (with asOf, the beat grid as the tick at or before that time knew it: for a picture stepping at its own time)
    stepAt(t, asOf) {
      if (asOf !== undefined && histN) {
        const k = histAt(asOf) * 7;
        return histTempo[k] ? ((histTempo[k + 4] + (t - histTempo[k + 3]) / histTempo[k + 2] - histTempo[k + 5]) / 4) * 16 : null;
      }
      const T = this.tempo;
      return T.locked ? ((T.n0 + (t - T.t0) / T.P - T.down) / 4) * 16 : null;
    },
    // the tempo (bpm, 0 while it isn't locked) as the tick at or before t knew it
    bpmAt(t) {
      if (!histN) return this.tempo.locked ? this.tempo.bpm : 0;
      const k = histAt(t) * 7;
      return histTempo[k] ? histTempo[k + 1] : 0;
    },
    // how far the steps' numbers had been moved in all (tempo.renumber) at the tick at or before t
    renumberAt(t) {
      return histN ? histTempo[histAt(t) * 7 + 6] : this.tempo.renumber;
    },

    // The fast analyser's spectrum (dB, as fastDb) and the level, as the tick at or before time t heard them: what a
    // picture steps on at its own time. Before any tick, the present ones. (dbAt is a window on the history: read it
    // now, don't keep it.)
    dbAt(t) {
      const at = histN ? histAt(t) : -1;
      return at < 0 ? this.fastDb : histDb.subarray(at * this.fastDb.length, (at + 1) * this.fastDb.length);
    },
    levelAt(t) {
      const at = histN ? histAt(t) : -1;
      return at < 0 ? this.level : histLevel[at];
    },
    // the notes sounding (as frameChroma: 12 pitch classes) and whether the engine called it silence, as the tick at or
    // before t had them
    chromaAt(t) {
      const at = histN ? histAt(t) : -1;
      return at < 0 ? this.frameChroma : histChroma.subarray(at * 12, at * 12 + 12);
    },
    silentAt(t) {
      const at = histN ? histAt(t) : -1;
      return at < 0 ? this.silent : histSilent[at] === 1;
    },
    // the mid analyser's spectrum (as midDb: the 4096-point one, refreshed every other tick) as the tick at or before t had it
    midAt(t) {
      const at = histN ? histAt(t) : -1;
      return at < 0 ? this.midDb : histMid.subarray(at * this.midDb.length, (at + 1) * this.midDb.length);
    },
    // the waveform (the last fftSize samples, as eng.time) of the tick at or before t
    timeAt(t) {
      const at = histN ? histAt(t) : -1;
      return at < 0 ? this.time : histWave.subarray(at * this.time.length, (at + 1) * this.time.length);
    },

    // For a picture stepping at its own time st (not "now"): when a part's last hit was, counting only the hits the engine had
    // filed by st (a hit is filed up to ~0.19 s after it sounded: before that, it is not yet heard); and whether present() said
    // the part was there, and the bass and the chords were playing, as the tick at or before st had them.
    lastHitAt(id, st) {
      const v = this.v[id];
      return v.lastKnown <= st ? v.last : v.prevKnown <= st ? v.prev : -10;
    },
    presentAt(id, st) {
      const bit = PARTS.indexOf(id), at = histN && bit >= 0 ? histAt(st) : -1;
      return at < 0 ? this.present(id, st) : ((histHere[at] >> bit) & 1) === 1;
    },
    // What a song's lines are now, for song-memory.js to keep for the next time it plays: only once the tempo has held for 25 s, and only lines learned from what was heard
    // (not one still waiting to be checked). null when there is nothing worth keeping.
    songSnapshot(t) {
      const T = this.tempo;
      if (!T.locked || this.silent || !this.v || t - T.lockedAt < 25) return null;
      const parts = {};
      for (const id of ['bd', 'sd', 'hhc', 'hho']) { const v = this.v[id]; if (v.shown && !v.fromPrior && !v.provisional && !v.tooBusy && v.shown.some(Boolean)) parts[id] = v.shown.map(Boolean); }
      if (!parts.bd && !parts.sd) return null;
      return { bpm: +T.bpm.toFixed(2), parts };
    },

    // The learned structures as they stood at time st: { shown, on, tooBusy (each by part), slots, bassBeats }, the entry of the
    // last change the engine had seen by then. (Read them, don't change them.)
    learnedAt(st) {
      for (let i = learnedLog.length - 1; i >= 0; i--) if (learnedLog[i].known <= st) return learnedLog[i];
      return learnedLog[0] ?? this.learnedNow();
    },
    learnedNow() {
      const copy = (a) => (a ? a.slice() : a), entry = { known: -Infinity, shown: {}, on: {}, tooBusy: {}, slots: (this.slots || []).slice(), bassBeats: (this.bassBeats || []).slice() };
      if (this.v) for (const id of PARTS) { const v = this.v[id]; entry.shown[id] = v.shown ? copy(v.shown) : null; entry.on[id] = copy(v.on); entry.tooBusy[id] = !!v.tooBusy; }
      return entry;
    },
    logLearned(t) {
      // (compared with the last entry in place, a tick at a time, with nothing made: it is what the engine does 66 times a second)
      const last = learnedLog.length ? learnedLog[learnedLog.length - 1] : null;
      if (last && (!this.v || this.sameLearned(last))) return;
      const entry = this.learnedNow();
      entry.known = t;
      entry.slots = (this.slots || []).map((sl) => (sl ? { ...sl } : sl));
      entry.bassBeats = (this.bassBeats || []).map((b) => (b ? b.slice() : b));
      learnedLog.push(entry);
      if (learnedLog.length > 48) learnedLog.shift();
    },
    sameLearned(e) {
      const same = (a, b) => {
        if (!a || !b) return !a && !b;
        if (a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if (!!a[i] !== !!b[i]) return false;
        return true;
      };
      for (const id of PARTS) {
        const v = this.v[id];
        if (!same(v.shown, e.shown[id]) || !same(v.on, e.on[id]) || !!v.tooBusy !== e.tooBusy[id]) return false;
      }
      const slots = this.slots || [], beats = this.bassBeats || [];
      if (slots.length !== e.slots.length || beats.length !== e.bassBeats.length) return false;
      for (let i = 0; i < slots.length; i++) {
        const a = slots[i], b = e.slots[i];
        if (!a || !b) { if (!!a !== !!b) return false; continue; }
        if ((a.bass || '') !== (b.bass || '') || (a.chord?.root ?? null) !== (b.chord?.root ?? null) || (a.chord?.third ?? null) !== (b.chord?.third ?? null) || (a.chord?.name ?? '') !== (b.chord?.name ?? '')) return false;
      }
      for (let i = 0; i < beats.length; i++) {
        const a = beats[i], b = e.bassBeats[i];
        if (!a || !b) { if (!!a !== !!b) return false; continue; }
        if (a.length !== b.length) return false;
        for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return false;
      }
      return true;
    },

    // when each kind of hit last was, as the tick at or before st had it (what the dancers hear): an object that is reused, so
    // read it now: { kick, snare, hat, openHat, bass, bassF0, drop }
    hitsAt(st) {
      const out = (this._hits ||= { kick: -10, snare: -10, hat: -10, openHat: -10, bass: -10, bassF0: 60, drop: -99 });
      const at = histN ? histAt(st) : -1;
      if (at < 0 || !this.v) {
        out.kick = this.lastKick; out.snare = this.v?.sd.lastHit.t ?? -10; out.hat = this.v?.hhc.lastHit.t ?? -10; out.openHat = this.v?.hho.lastHit.t ?? -10;
        out.bass = this.lastBassHit?.t ?? -10; out.bassF0 = this.lastBassHit?.f0 ?? 60; out.drop = this.lastDrop;
      } else {
        const h = at * 7;
        out.kick = histHits[h]; out.snare = histHits[h + 1]; out.hat = histHits[h + 2]; out.openHat = histHits[h + 3]; out.bass = histHits[h + 4]; out.bassF0 = histHits[h + 5]; out.drop = histHits[h + 6];
      }
      return out;
    },
    // the beat's length in seconds as the tick at or before st knew it (0.5 while there is no beat)
    periodAt(st) {
      if (!histN) return this.tempo.locked && this.tempo.P > 0 ? this.tempo.P : 0.5;
      const k = histAt(st) * 7;
      return histTempo[k] === 1 && histTempo[k + 2] > 0 ? histTempo[k + 2] : 0.5;
    },
    seenAt(which, st) { // (which: 'bass' or 'chords'; as bassSeen and chordSeen)
      const at = histN ? histAt(st) : -1;
      return at < 0 ? (which === 'bass' ? this.bassSeen : this.chordSeen) : histSeen[at * 2 + (which === 'bass' ? 0 : 1)];
    },
    playingAt(which, st) {
      const at = histN ? histAt(st) : -1;
      if (at < 0) return this.playing(which === 'bass' ? this.bassSeen : this.chordSeen, st);
      const k = at * 7;
      return histTempo[k] === 1 && histSilent[at] !== 1 && st - histSeen[at * 2 + (which === 'bass' ? 0 : 1)] < 10 * histTempo[k + 2];
    },

    // A part starts playing once it has been heard twice in 3 bars, and stops after 3 bars without
    // it. So a stray hit doesn't bring a part back, and a patchy one (hits missed, a sparse
    // pattern) doesn't come and go: each would mute and unmute it (a _ typed and deleted) every few
    // seconds. The kick in 2: two bars without one is a breakdown (the code says so on the tempo's
    // line), and its line written on into one was a bar wrong every time. (On the detection bench
    // the whole songs' kick lines were exactly right in 0.26 -> 0.28 of the bars, 13 songs better and
    // none worse; the line is muted about once in 90 seconds of a song, from once in 3 minutes.)
    present(id, t) {
      const v = this.v[id], P = this.tempo.P;
      // (and nothing plays in silence: the music has stopped, whatever was learned stays for when
      // it comes back)
      if (!this.tempo.locked || this.silent || !v.shown?.some(Boolean) || v.tooBusy) return (v.here = false);
      const within = id === 'bd' ? P * 8.5 : Math.max(4.5, P * 12); // (8.5: a kick every two bars still plays)
      const stopWithin = id === 'bd' && v.shown.filter(Boolean).length >= 2 ? P * 5 : within;
      const was = v.here;
      v.here = v.here ? t - v.last < stopWithin : t - v.last < within && t - v.prev < within;
      if (id === 'bd' && v.here && !was) this.kickBackAt = t; // (the kick back after a break: see updatePhase)
      return v.here;
    },
    playing(seen, t) {
      return this.tempo.locked && !this.silent && t - seen < 10 * this.tempo.P;
    },

    // A short log of the big moments (locks, resets), for checking how the engine behaves.
    note(what) {
      this.events.push(`${nowSec().toFixed(1)} ${what}`);
      if (this.events.length > 100) this.events.shift();
    },

    trace(kind, data) {
      (this.log ||= []).push({ kind, t: +nowSec().toFixed(3), ...data });
      if (this.log.length > 800) this.log.shift();
    },
  };
  eng.reset();
  return eng;
}
