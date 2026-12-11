// A song with hardly any drums gets no 909 (Hacker News, Dec 10, tgv: "My orchestral demo track also renders with a TR-909"). kit.js counts the bars
// a kick or a clap played in, and the bars a hat did; after 24 bars with a quarter of them or fewer the code names the LinnDrum, and goes back to what the
// kicks measure when the drums come in. Numbers are from the detection bench (55 songs and two made-up orchestral pieces with their truth known: strings
// and a cello at 72 bpm, with and without a soft timpani on the bar): the orchestral pieces' bars with drums were 0 and .10, a quiet real song's .37.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngine } from '../renderer/engine.js';
import { buildLines, resetCodegen } from '../renderer/codegen.js';
import { createKit, FALLBACK, BANKS, SPARSE_BANK, SPARSE_BARS, SPARSE_IN, SPARSE_OUT } from '../renderer/kit.js';
import { createTape, songStrudel } from '../renderer/tape.js';

globalThis.window = { NC_DEBUG: false };

function bars(kit, n, drumShare, hatShare = drumShare) {
  for (let i = 0; i < n; i++) kit.addBar({ drum: (i * 0.37) % 1 < drumShare, hat: (i * 0.61) % 1 < hatShare });
}

test('no drums for 24 bars: the LinnDrum, called settled; before that, the 909 as before', () => {
  const kit = createKit();
  bars(kit, SPARSE_BARS - 1, 0);
  assert.equal(kit.bank, FALLBACK);
  assert.equal(kit.settled, false);
  bars(kit, 1, 0);
  assert.equal(kit.bank, SPARSE_BANK);
  assert.equal(SPARSE_BANK, BANKS.linn);
  assert.equal(kit.settled, true);
  assert.equal(kit.sparse, true);
});

test('a quiet song with a kit stays on its kit: a share of bars with drums at or over .25 is not sparse', () => {
  const kit = createKit();
  bars(kit, 60, 0.4);
  assert.equal(kit.sparse, false);
  assert.equal(kit.bank, FALLBACK);
  const timpani = createKit();
  bars(timpani, 60, 0.1, 0);
  assert.equal(timpani.sparse, true, 'a soft timpani on some bars is still an orchestral piece');
});

test('the drums coming in end it, with a margin so a song at the line does not flicker', () => {
  assert.ok(SPARSE_OUT > SPARSE_IN);
  const kit = createKit();
  bars(kit, 30, 0);
  assert.equal(kit.sparse, true);
  const seen = new Set();
  for (let i = 0; i < 100; i++) { kit.addBar({ drum: i % 4 === 0, hat: false }); seen.add(kit.sparse); } // (a kick every fourth bar: .25 of them, between the two limits)
  assert.deepEqual([...seen], [true], 'held at .25: still sparse');
  bars(kit, 400, 0.9);
  assert.equal(kit.sparse, false, 'a song with drums');
  assert.equal(kit.bank, FALLBACK);
});

test('a sparse song that did measure a kit goes back to it when it stops being sparse; the measured kit is never lost', () => {
  const kit = createKit();
  kit.measured = BANKS.tr808; kit.measuredSettled = true; kit.refresh();
  assert.equal(kit.bank, BANKS.tr808);
  bars(kit, 30, 0);
  assert.equal(kit.bank, SPARSE_BANK);
  bars(kit, 400, 0.9);
  assert.equal(kit.bank, BANKS.tr808);
});

// the engine hands the kit each bar's drums
function engine(f, n) {
  const fake = (size) => ({ fftSize: size, frequencyBinCount: size / 2, getFloatFrequencyData: (o) => o.fill(-90), getFloatTimeDomainData: (o) => o.fill(0) });
  const e = createEngine({ fast: fake(1024), mid: fake(4096), slow: fake(16384), sampleRate: 48000, makeKit: createKit });
  e.silent = false; e.tempo = { ...e.tempo, locked: true, bpm: 120, P: 0.5 };
  const steps = (on) => Array.from({ length: 16 }, (_, s) => on.includes(s));
  for (let b = 0; b < n; b++) {
    const r = (p, share) => (b * 0.37 + p) % 1 < share;
    e.v.bd.here = r(0, f.kick); e.v.bd.shown = steps([0, 4, 8, 12]);
    e.v.sd.here = r(0.2, f.kick); e.v.sd.shown = steps([4, 12]);
    e.v.hhc.here = r(0.4, f.hat); e.v.hhc.shown = steps([0, 2, 4]);
    e.v.hho.here = false;
    e.kitBar();
  }
  return e;
}

test('the engine counts a bar only when the beat is locked and the sound is not silent; an engine with no kit counts nothing', () => {
  const e = engine({ kick: 0, hat: 0 }, 30);
  assert.equal(e.kit.bank, SPARSE_BANK);
  e.reset({ top: true });
  assert.equal(e.kit.bank, FALLBACK, 'a new song starts on the 909');
  e.silent = true; e.tempo = { ...e.tempo, locked: true };
  for (let i = 0; i < 40; i++) e.kitBar();
  assert.equal(e.kit.bars, 0, 'silence is not a song with no drums');
  const bare = createEngine({ fast: { fftSize: 1024, frequencyBinCount: 512 }, mid: { fftSize: 4096, frequencyBinCount: 2048 }, slow: { fftSize: 16384, frequencyBinCount: 8192 }, sampleRate: 48000 });
  assert.equal(bare.kit, null);
  assert.doesNotThrow(() => bare.kitBar());
});

test('a song with drums on most bars is not sparse; the same engine, drums only now and then, is', () => {
  assert.equal(engine({ kick: 0.95, hat: 0.9 }, 60).kit.sparse, false);
  assert.equal(engine({ kick: 0.1, hat: 0 }, 60).kit.sparse, true);
});

test("the code and the export name the sparse song's kit, not the 909", () => {
  const e = engine({ kick: 0, hat: 0 }, 30);
  resetCodegen();
  const lines = buildLines({ ...e, present: () => false, playing: () => false, slots: [], bar: 0, knobs: { bassLpf: 800, chordLpf: 2000, hhGain: 0.5 } }, { song: null, source: 'file' }, 1);
  for (const id of ['bd', 'sd', 'hhc', 'hho']) {
    const text = lines[id].map((p) => p.text).join('');
    assert.match(text, /\.bank\("LinnDrum"\)/, id);
    assert.doesNotMatch(text, /TR909/, id);
  }
  // the export: the app wires the tape to the kit (app.js), and the song the tape keeps names its bank
  const four = Array.from({ length: 16 }, (_, i) => i % 4 === 0);
  const tape = createTape();
  tape.kit = () => (e.kit.settled ? e.kit.bank : null);
  tape.lock(120, 0, 0);
  for (let i = 0; i < 12; i++) { tape.pattern(i * 4, { bd: four.slice() }, i * 2); tape.harmony(i * 4 + 4, { root: 0, third: 3, name: 'Cm' }, 36); }
  const song = tape.song(0);
  assert.equal(song.bank, 'LinnDrum');
  assert.match(songStrudel(song, 'x'), /\.bank\("LinnDrum"\)\.gain\(\.4\)/);
  assert.doesNotMatch(songStrudel(song, 'x'), /TR909/);
});
