// The song switch (Dec 10, a Hacker News comment: "wasn't able to tell if I was hearing my song or the generated strudel synth"): Toaster's version of the song, the
// code on screen played in the app with Toaster's own sounds (renderer/own-play.js), and the switch that turns the song down and it up (renderer/song-switch.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMini, events, structured, noteMidi, chordMidis, readProgram, cycleSounds, createOwnPlayer } from '../renderer/own-play.js';
import { createSongSwitch, OWN_LEVEL, blocker, nothingWritten, FIRST, MUTABLE, SONG, OWN } from '../renderer/song-switch.js';
import { stepParts } from '../renderer/codegen.js';

const at = (src, cyc = 0) => events(parseMini(src), cyc).map((e) => `${+e.s.toFixed(4)}-${+e.e.toFixed(4)} ${e.v}`);
const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('mini-notation: steps, rests, groups, repeats, weights, one a cycle', () => {
  assert.deepEqual(at('bd ~ ~ bd'), ['0-0.25 bd', '0.75-1 bd']);
  assert.deepEqual(at('[bd ~ hh bd]*2', 1), ['1-1.125 bd', '1.25-1.375 hh', '1.375-1.5 bd', '1.5-1.625 bd', '1.75-1.875 hh', '1.875-2 bd']);
  // <a b c d> is one a cycle; a!2 is two of them
  for (const [c, want] of [[0, 'e2'], [1, 'e2'], [2, 'c2'], [3, 'd2'], [4, 'e2'], [7, 'd2']]) assert.deepEqual(at('<e2!2 c2 d2>', c), [`${c}-${c + 1} ${want}`], 'cycle ' + c);
  // a weight: [c2@3 g1] is c2 for three quarters, g1 for one
  assert.deepEqual(at('[c2@3 g1]'), ['0-0.75 c2', '0.75-1 g1']);
  // a group inside <>: its own steps, in its own cycle
  assert.deepEqual(at('<c2 [c2@3 g1]>', 1), ['1-1.75 c2', '1.75-2 g1']);
  assert.deepEqual(at('~'), []);
  assert.deepEqual(at('x:3 ~'), ['0-0.5 x:3']);
  assert.throws(() => parseMini('[bd'), /mini-notation/);
  assert.throws(() => parseMini('bd ]'), /mini-notation/);
});

test('every drum pattern codegen writes plays on the steps it was written for', () => {
  const pats = [
    [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 0], [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
    [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0], [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
  ];
  for (const p of pats) {
    const parts = stepParts(p.map((x) => (x ? 'bd' : null)));
    const text = parts.map((x) => x.text).join('');
    const got = events(parseMini(text), 0).map((e) => Math.round(e.s * 16)).sort((a, b) => a - b);
    const want = p.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
    assert.deepEqual([...new Set(got)], want, text);
  }
});

test('notes and chords', () => {
  assert.equal(noteMidi('e2'), 40); assert.equal(noteMidi('c4'), 60); assert.equal(noteMidi('c#2'), 37); assert.equal(noteMidi('eb1'), 27); assert.equal(noteMidi('bb1'), 34); assert.equal(noteMidi('b2'), 47);
  assert.equal(noteMidi('x'), null); assert.equal(noteMidi('~'), null);
  assert.deepEqual(chordMidis('Am'), [57, 60, 64, 69]);
  assert.deepEqual(chordMidis('C'), [48, 52, 55, 60]);
  assert.deepEqual(chordMidis('Eb'), [51, 55, 58, 63]);
  assert.deepEqual(chordMidis('C#m'), [49, 52, 56, 61]);
  assert.deepEqual(chordMidis('B'), [59, 63, 66, 71]);
  assert.equal(chordMidis('~'), null);
  const s = structured(events(parseMini('<e2 c2>'), 1), events(parseMini('[~ ~ x ~]*4'), 1));
  assert.deepEqual(s.map((e) => e.s), [1.125, 1.375, 1.625, 1.875], 'the third step of each quarter');
  assert.equal(s.length, 4); assert.ok(s.every((e) => e.v === 'c2'));
});

const CODE = {
  title: 'x = x.Avicii("Levels")', tempo: 'setcpm(120/4)  // drop', scale: 'const scale = "E:minor"',
  bd: 'kick: s("bd ~ ~ ~").bank("RolandTR909")', sd: 'clap: s("~ cp ~ cp").bank("RolandTR909").room(.2)',
  hhc: 'hhc: s("hh*8").bank("RolandTR909").gain(.6)', hho: '_hho: s("~ oh").bank("RolandTR909").gain(.4)',
  bassline: 'bassline: note("<e2 c2>").struct("[~ ~ x ~]*4").s("sawtooth").lpf(900)',
  chords: 'chords: chord("<Em C>").voicing().s("supersaw").lpf(2400)', vox: '// vox: s("vox").slice(16, "0")',
};

test('the program: the lines that are on, their tempo; muted lines (_) and unheard ones (//) are silent, as in Strudel', () => {
  const p = readProgram(CODE);
  assert.equal(p.cpm, 30);
  assert.equal(p.why, '');
  assert.deepEqual(p.parts.map((x) => x.id), ['bd', 'sd', 'hhc', 'bassline', 'chords']);
  assert.equal(p.parts.find((x) => x.id === 'hhc').gain, 0.6);
  assert.equal(p.parts.find((x) => x.id === 'bassline').lpf, 900);
  assert.equal(readProgram({ ...CODE, tempo: 'setcpm(20)  // no steady beat: a chord every 3 s' }).cpm, 20);
  // nothing playable yet, each in its own words
  assert.match(readProgram({ ...CODE, tempo: '// pulse ~120 bpm; finding bar one...' }).why, /beat/);
  assert.match(readProgram({ ...CODE, tempo: '// waiting for sound...' }).why, /beat/);
  assert.match(readProgram({ tempo: 'setcpm(30)' }).why, /no part/);
  assert.match(readProgram({}).why, /beat/);
  assert.match(readProgram(undefined).why, /beat/);
  const hushed = Object.fromEntries(Object.entries(CODE).map(([k, v]) => [k, ['bd', 'sd', 'hhc', 'hho', 'bassline', 'chords', 'vox'].includes(k) ? (v.startsWith('_') || v.startsWith('//') ? v : '_' + v) : v]));
  assert.match(readProgram(hushed).why, /no part/, 'hushed: every part muted');
  assert.deepEqual(readProgram({ ...CODE, bd: 'kick: s("bd [")' }).parts.map((x) => x.id), ['sd', 'hhc', 'bassline', 'chords'], 'a line that cannot be read is left out, not a crash');
});

test('a cycle\'s sounds: where in the bar each drum, bass note and chord falls', () => {
  const sounds = cycleSounds(readProgram(CODE), 1); // (the second bar: <e2 c2> is c2, <Em C> is C)
  const kinds = (k) => sounds.filter((s) => s.kind === k);
  assert.deepEqual(kinds('drum').filter((s) => s.word === 'bd').map((s) => s.at), [0]);
  assert.deepEqual(kinds('drum').filter((s) => s.word === 'cp').map((s) => s.at), [0.25, 0.75]);
  assert.equal(kinds('drum').filter((s) => s.word === 'hh').length, 8);
  assert.deepEqual(kinds('bass').map((s) => [s.at, s.midi]), [[0.125, 36], [0.375, 36], [0.625, 36], [0.875, 36]]);
  assert.deepEqual(kinds('chords').map((s) => s.midis), [[48, 52, 55, 60]]);
  assert.deepEqual(cycleSounds(readProgram(CODE), 2).filter((s) => s.kind === 'chords').map((s) => s.midis), [[52, 55, 59, 64]], 'the next bar: the next chord');
  assert.ok(sounds.every((s, i) => i === 0 || sounds[i - 1].at <= s.at), 'in time order');
});

// ---- the player, on a fake clock and a recording synth
function rig({ texts = CODE, playing = () => true, phase = () => 0 } = {}) {
  const log = [], clock = { t: 10 }, timers = [];
  const sound = {
    drum: (when, word, gain) => log.push(['drum', word, +when.toFixed(4), gain]), bass: (when, midi, dur) => log.push(['bass', midi, +when.toFixed(4), +dur.toFixed(4)]),
    chord: (when, midis) => log.push(['chord', midis, +when.toFixed(4)]), lead: (when, midi) => log.push(['lead', midi, +when.toFixed(4)]),
  };
  const state = { texts, playing };
  const player = createOwnPlayer({ now: () => clock.t, texts: () => state.texts, phase: () => phase(), playing: () => state.playing(), sound,
    timer: { set: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clear: (h) => { timers[h - 1] = null; } } });
  return { player, log, clock, timers, state };
}

test('the player schedules a cycle ahead on the audio clock and reads the code again at each cycle', () => {
  const { player, log, clock, state } = rig();
  player.start();
  assert.equal(player.running, true);
  // 30 bars a minute: a 2 s cycle, the first from just after now
  const first = log.filter((x) => x[0] === 'drum' && x[1] === 'bd');
  assert.deepEqual(first.map((x) => x[2]), [10.05]);
  const n0 = log.length;
  clock.t = 10.5; player.tick(); assert.equal(log.length, n0, 'a cycle is not scheduled twice');
  clock.t = 11.9; player.tick();
  assert.ok(log.length > n0, 'the next cycle once it is close');
  assert.deepEqual(log.filter((x) => x[0] === 'drum' && x[1] === 'bd').map((x) => x[2]), [10.05, 12.05], 'two seconds on');
  // the code changed: the kick is muted, the tempo is 60 bars a minute
  state.texts = { ...CODE, bd: '_' + CODE.bd, tempo: 'setcpm(240/4)' };
  const before = log.filter((x) => x[0] === 'drum' && x[1] === 'bd').length;
  clock.t = 13.9; player.tick();
  assert.equal(log.filter((x) => x[0] === 'drum' && x[1] === 'bd').length, before, 'a muted line makes no more sounds');
  assert.ok(log.some((x) => x[0] === 'drum' && x[1] === 'cp' && x[2] >= 14), 'the clap goes on, a 1 s cycle now');
  player.stop();
  assert.equal(player.running, false);
});

test('the four-bar <a b c d> starts where the code\'s bar is, and goes on one a cycle', () => {
  const { player, log, clock } = rig({ phase: () => 1 });
  player.start();
  assert.deepEqual(log.filter((x) => x[0] === 'chord').map((x) => x[1]), [[48, 52, 55, 60]], 'phase 1: <Em C> is C');
  clock.t = 11.9; player.tick();
  assert.deepEqual(log.filter((x) => x[0] === 'chord').map((x) => x[1]), [[48, 52, 55, 60], [52, 55, 59, 64]]);
  assert.equal(rig({ phase: () => -3 }).player.start(), undefined, 'a negative phase does not break it');
});

test('a paused song, or a code with nothing to play, makes no sound and starts the moment there is something', () => {
  const r = rig({ playing: () => false });
  r.player.start();
  assert.equal(r.log.length, 0);
  r.state.playing = () => true; r.clock.t = 10.1; r.player.tick();
  assert.ok(r.log.length > 0);
  const e = rig({ texts: { tempo: '// waiting for sound...' } });
  e.player.start();
  assert.equal(e.log.length, 0);
  e.state.texts = CODE; e.clock.t = 10.2; e.player.tick();
  assert.ok(e.log.length > 0, 'it plays once the code has a beat');
  assert.equal(e.player.peek().why, '');
});

test('a player that fell behind plays from now, not a burst of old bars', () => {
  const { player, log, clock } = rig();
  player.start();
  clock.t = 60; player.tick();
  assert.ok(log.filter((x) => x[0] === 'drum' && x[1] === 'bd').at(-1)[2] >= 60, 'from now');
});

// ---- the switch
function gainNode(v) { const calls = []; return { calls, gain: { value: v, cancelScheduledValues: (t) => calls.push(['cancel', t]), setTargetAtTime: (to, t, k) => { calls.push(['to', to]); } } }; }
function sw({ source = 'file', texts = CODE } = {}) {
  const songOut = gainNode(1), ownOut = gainNode(0), said = [], changes = [];
  let src = source;
  const ctx = { currentTime: 5 };
  const r = rig({ texts });
  const s = createSongSwitch({ ctx, songOut, ownOut, player: r.player, getSource: () => src, say: (t) => said.push(t), onChange: (m) => changes.push(m) });
  return { s, songOut, ownOut, said, changes, r, setSource: (x) => { src = x; } };
}
const targets = (n) => n.calls.filter((c) => c[0] === 'to').map((c) => c[1]);

test('only a sound Toaster plays itself can be turned down: a file, the library, the radio and the demo', () => {
  assert.deepEqual([...MUTABLE].sort(), ['demo', 'file', 'radio']);
  assert.equal(blocker('file'), null); assert.equal(blocker('radio'), null); assert.equal(blocker('demo'), null);
  assert.match(blocker(null), /Nothing is playing/);
  assert.match(blocker('system'), /another app/);
  assert.match(blocker('input'), /microphone/);
  assert.match(blocker('youtube'), /YouTube/);
  assert.match(blocker('tab'), /tab/);
  assert.match(blocker('whatever'), /Toaster can't turn down/);
  for (const k of ['system', 'input', 'youtube', 'tab']) assert.match(blocker(k), /hear itself/, k);
});

test('switching to Toaster\'s version turns the song down and Toaster\'s up, tells what it is once, and back again', () => {
  const t = sw();
  assert.equal(t.s.mode, SONG);
  const r = t.s.toggle();
  assert.deepEqual([r.ok, r.mode], [true, OWN]);
  assert.equal(t.s.mode, OWN);
  assert.deepEqual(targets(t.songOut), [0]); assert.deepEqual(targets(t.ownOut), [OWN_LEVEL]);
  assert.equal(t.r.player.running, true);
  assert.deepEqual(t.said, [FIRST]);
  assert.deepEqual(t.changes, [OWN]);
  assert.deepEqual(t.s.set(OWN), { ok: true, mode: OWN }, 'already there: nothing more');
  t.s.toggle();
  assert.equal(t.s.mode, SONG);
  assert.deepEqual(targets(t.songOut), [0, 1]); assert.deepEqual(targets(t.ownOut), [OWN_LEVEL, 0]);
  t.s.toggle();
  assert.deepEqual(t.said, [FIRST], 'told once');
  assert.deepEqual(t.changes, [OWN, SONG, OWN]);
});

test('Toaster\'s version stops making sound a moment after the song is back', async () => {
  const t = sw();
  t.s.set(OWN); t.s.set(SONG);
  assert.equal(t.r.player.running, true, 'still fading');
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(t.r.player.running, false);
  t.s.set(OWN); t.s.set(SONG); t.s.set(OWN);
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(t.r.player.running, true, 'back on it before the first stop came: the stop is cancelled');
  t.s.reset();
});

test('it says why, and stays on the song, when there is nothing playing, nothing to turn down, or nothing written', () => {
  const none = sw({ source: null });
  assert.equal(none.s.toggle().ok, false);
  assert.match(none.said[0], /Nothing is playing/);
  const sys = sw({ source: 'system' });
  const r = sys.s.set(OWN);
  assert.equal(r.ok, false); assert.equal(sys.s.mode, SONG);
  assert.match(sys.said[0], /another app/);
  assert.deepEqual(targets(sys.songOut), [], 'the song is not touched');
  assert.equal(sys.r.player.running, false);
  const blank = sw({ texts: { tempo: '// waiting for sound...' } });
  assert.equal(blank.s.toggle().ok, false);
  assert.equal(blank.said[0], nothingWritten('it has not found the beat yet'));
  assert.match(blank.said[0], /hasn't written anything/);
  assert.equal(blank.s.mode, SONG);
  assert.deepEqual(blank.changes, []);
  const early = sw({ texts: { ...CODE, bd: '// kick: s("bd")', sd: '', hhc: '', hho: '', bassline: '', chords: '', vox: '' } });
  assert.match(early.s.can().why, /no part of the code is playing/);
});

test('when the source goes, the song is all there is again, at once, whatever the switch was on', () => {
  const t = sw();
  t.s.set(OWN);
  t.setSource('demo');
  t.s.reset();
  assert.equal(t.s.mode, SONG);
  assert.equal(t.songOut.gain.value, 1); assert.equal(t.ownOut.gain.value, 0);
  assert.equal(t.r.player.running, false);
  assert.deepEqual(t.changes, [OWN, SONG]);
  t.s.reset();
  assert.deepEqual(t.changes, [OWN, SONG], 'a reset on the song says nothing');
});

test('the wiring: the page\'s pill, the sound going out through the two gains, the recording tap, Ctrl+K, no Strudel bundled', () => {
  const html = read('renderer/index.html');
  assert.match(html, /<div id="hear"[^>]*role="group"[^>]*hidden>[\s\S]*data-hear="song"[\s\S]*data-hear="own"[\s\S]*<\/div>/);
  assert.match(html, /the song<\/button>/); assert.match(html, /toaster's version<\/button>/);
  const app = read('renderer/app.js');
  assert.match(app, /node\.connect\(songOut\);\r?\n  state\.el = el;/, 'a file and the radio play out through the song\'s gain');
  assert.match(app, /makeDemo\(ac, songOut\)/);
  assert.doesNotMatch(app, /node\.connect\(ac\.destination\)/);
  assert.match(app, /ownOut\.connect\(ac\.destination\)/);
  assert.match(app, /hear\?\.mode === OWN \? ownOut : state\.node/, 'a recording has what is heard');
  assert.match(app, /hear\?\.reset\(\)/, 'a new source starts on the song');
  assert.match(app, /id: 'hear'[^\n]*hear\.toggle\(\)/);
  assert.match(read('renderer/demo.js'), /makeDemo\(ctx, dest = ctx\.destination\)[\s\S]*out\.connect\(dest\)/);
  const css = read('renderer/style.css');
  assert.match(css, /#hear \{[^}]*position: fixed/); assert.match(css, /@media \(max-width: 480px\) \{ #hear/);
  assert.doesNotMatch(read('renderer/own-play.js') + read('renderer/song-switch.js'), /^import .*strudel/mi);
});
