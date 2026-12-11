// The drum kit the code names (renderer/kit.js). A comment on the Caramelldansen reel: "It calls everything a roland 909 even when it obviously is
// not a 909". The engine measures each kick's low end and each hat's top; the picker reads their medians and names RolandTR808, LinnDrum or (the
// fallback, and what every song it can't place gets) RolandTR909. tools/fixtures/kit-measured.json holds those medians for 27 songs measured on
// Dec 4 (the first 25 s from 0:40 of each, played through the engine in a render), with what each song is by its maker and year: my labels, not data.
import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BANKS, FALLBACK, LIMITS, LOOK_EVERY, MIN_KICKS, createKit, pickBank, summarize } from '../renderer/kit.js';

const songs = JSON.parse(fs.readFileSync(new URL('./fixtures/kit-measured.json', import.meta.url), 'utf8'));
const picks = Object.fromEntries(Object.entries(songs).map(([n, s]) => [n, pickBank(s).bank]));

test('trap kicks that ring on get the 808 (Not Like Us, Percocet)', () => {
  assert.equal(picks.notlikeus, BANKS.tr808);
  assert.equal(picks['percocet-future'], BANKS.tr808);
});

test('dry mid-heavy 80s kicks get the LinnDrum (Thriller, Somebody\'s Watching Me, Ghostbusters; Midnight City, an 80s homage)', () => {
  for (const n of ['thriller-mj', 'watchingme-rockwell', 'ghostbusters-rpj', 'midnightcity-m83']) assert.equal(picks[n], BANKS.linn, n);
});

test('house, techno, trance and electro stay on the 909', () => {
  for (const n of ['atw', 'gypsywoman', 'onemoretime-daftpunk', 'technologic-daftpunk', 'swedishhousemafia-greyhound', 'levels-avicii', 'callonme-prydz', 'pumpupthejam-technotronic', 'sandstorm-darude', 'insomnia-faithless', 'blue-eiffel65', 'lady-modjo']) assert.equal(picks[n], FALLBACK, n);
});

test('a stomp with a room\'s tail rings on like an 808 but has no bright hats: it stays on the 909 (We Will Rock You)', () => {
  const s = songs.wewillrockyou;
  assert.ok(s.tail1 >= LIMITS.ring1 && s.tail2 >= LIMITS.ring2, 'it does ring on');
  assert.ok(s.bright <= LIMITS.dullHat);
  assert.equal(picks.wewillrockyou, FALLBACK);
});

test('what it does not place stays on the 909: trap kicks under a loud bass show no long tail (Fein, Anxiety, Saturn, Starboy)', () => {
  for (const n of ['fein-travisscott', 'doechii-anxiety', 'saturn-sza', 'starboy-weeknd', 'doomsday-mfdoom', 'starships-nicki', 'dracula-tameimpala', 'freedfromdesire-gala']) assert.equal(picks[n], FALLBACK, n);
});

test('too few kicks heard: the 909, and NaN or missing numbers never pick another', () => {
  assert.equal(pickBank(null).bank, FALLBACK);
  assert.equal(pickBank({ ...songs.notlikeus, kicks: MIN_KICKS - 1 }).bank, FALLBACK);
  assert.equal(pickBank({ kicks: 40, start: null, fall: NaN, tail1: NaN, tail2: null, bright: null, ring: null }).bank, FALLBACK);
  assert.equal(pickBank({ ...songs.notlikeus, bright: null }).bank, BANKS.tr808, 'no hats heard: the kick alone decides');
});

test('every bank it can name has the five sounds the code writes (bd, cp, hh, oh at strudel.cc: checked against its drum-machine list on Dec 4)', () => {
  assert.deepEqual(Object.values(BANKS).sort(), ['LinnDrum', 'RolandTR808', 'RolandTR909']);
});

test('summarize: medians, kicks with no pitch left out of the pitch numbers', () => {
  const kicks = [{ start: 40, late: 38, fall: 1.05, tail1: 1, tail2: 1 }, { start: 0, late: 0, fall: NaN, tail1: 1.2, tail2: 0.8 }, { start: 44, late: 40, fall: 1.1, tail1: 0.8, tail2: 0.9 }];
  const s = summarize(kicks, [{ bright: 0.1, ring: 0.1 }, { bright: 0.3, ring: 0.2 }]);
  assert.equal(s.kicks, 3); assert.equal(s.hats, 2);
  assert.equal(s.start, 42); assert.equal(s.tail1, 1); assert.equal(s.bright, 0.2);
});

const ringing = () => ({ start: 40, late: 38, fall: 1.05, tail1: 1.1, tail2: 0.9 });
const dry = () => ({ start: 80, late: 70, fall: 1.1, tail1: 0.1, tail2: 0.02 });
const house = () => ({ start: 120, late: 80, fall: 1.5, tail1: 0.5, tail2: 0.3 });
const hat = (bright) => ({ bright, ring: 0.1 });

test('a song starts on the 909 and settles on its kit once, after MIN_KICKS kicks', () => {
  const kit = createKit();
  for (let i = 0; i < 8; i++) kit.addHat(hat(0.2));
  assert.equal(kit.bank, FALLBACK); assert.equal(kit.settled, false);
  for (let i = 0; i < MIN_KICKS - 1; i++) { kit.addKick(ringing()); assert.equal(kit.bank, FALLBACK, `kick ${i + 1}`); }
  kit.addKick(ringing());
  assert.equal(kit.settled, true); assert.equal(kit.bank, BANKS.tr808);
});

test('it does not flicker: one look that disagrees changes nothing, a second in a row changes the kit', () => {
  const kit = createKit();
  for (let i = 0; i < 8; i++) kit.addHat(hat(0.2));
  for (let i = 0; i < MIN_KICKS; i++) kit.addKick(ringing());
  assert.equal(kit.bank, BANKS.tr808);
  const feed = (make, n) => { for (let i = 0; i < n; i++) kit.addKick(make()); };
  feed(dry, LOOK_EVERY - 1); assert.equal(kit.bank, BANKS.tr808, 'the next look is not due yet');
  feed(dry, 1); assert.equal(kit.bank, BANKS.tr808, 'the first look that disagrees (the kicks have turned dry): nothing changes');
  feed(dry, LOOK_EVERY - 1); assert.equal(kit.bank, BANKS.tr808, 'and none before the next look');
  feed(dry, 1); assert.equal(kit.bank, BANKS.linn, 'the second look running says the LinnDrum');
});

test('a look that agrees again clears the doubt: one disagreement, then the old kit twice, then one more disagreement changes nothing', () => {
  const kit = createKit();
  for (let i = 0; i < 8; i++) kit.addHat(hat(0.2));
  for (let i = 0; i < MIN_KICKS; i++) kit.addKick(ringing());
  const feed = (make, n) => { for (let i = 0; i < n; i++) kit.addKick(make()); };
  feed(dry, LOOK_EVERY);               // a look that disagrees
  feed(ringing, 96);                   // the window turns back to ringing kicks: the next looks agree
  assert.equal(kit.bank, BANKS.tr808);
  feed(dry, LOOK_EVERY);               // one disagreement again
  assert.equal(kit.bank, BANKS.tr808);
});

test('a new song is a new kit: nothing carries over', () => {
  const a = createKit();
  for (let i = 0; i < MIN_KICKS; i++) a.addKick(dry());
  assert.equal(a.bank, BANKS.linn);
  const b = createKit();
  assert.equal(b.bank, FALLBACK); assert.equal(b.settled, false); assert.equal(b.kicks.length, 0);
  for (let i = 0; i < MIN_KICKS; i++) b.addKick(house());
  assert.equal(b.bank, FALLBACK);
});

// ---- the wiring: the pick reaches the code line, the export and the app (a test that fails without each hook) ----
import { writer, hasStrudel } from './strudel-test-runtime.mjs';
import { tape, grid } from './export-fidelity-fixtures.mjs';

const eng = (bank) => ({
  tempo: { locked: true, bpm: 120, shown: 120 }, bar: 0, silent: false, key: null, lastDrop: -100, lastKick: 0,
  knobs: { bassLpf: 800, chordLpf: 2000, hhGain: .5 }, slots: [], bassBeats: null, kit: bank ? { bank } : undefined,
  v: Object.fromEntries(['bd', 'sd', 'hhc', 'hho', 'bass', 'vox'].map((id) => [id, { shown: Array.from({ length: 16 }, (_, s) => s % 4 === 0), tok: ['0'] }])),
  present: () => true, playing: () => true,
});
const drumLines = (e) => { writer.resetCodegen(); const l = writer.buildLines(e, { song: { title: 't', artist: 'a' } }, 0);
  return ['bd', 'sd', 'hhc', 'hho'].map((id) => l[id].map((p) => p.text).join('')); };

test('the fallback spelled out in codegen.js and tape.js is kit.js FALLBACK', () => {
  for (const f of ['codegen.js', 'tape.js']) {
    const src = fs.readFileSync(new URL('../renderer/' + f, import.meta.url), 'utf8');
    assert.ok(src.includes(`'${FALLBACK}'`), f + ' names ' + FALLBACK);
  }
});

test('the code line names the kit the engine settled on, for all four drum lines, and the 909 with no kit', () => {
  for (const bank of Object.values(BANKS)) for (const line of drumLines(eng(bank))) assert.ok(line.includes(`.bank("${bank}")`), bank + ': ' + line);
  for (const line of drumLines(eng(null))) assert.ok(line.includes(`.bank("${FALLBACK}")`), line);
});

test('the export (tape) keeps the kit with the song and writes it, 909 when none was noted', () => {
  const run = (bank) => { const t = tape.createTape(); t.lock(120, 0); t.kit = () => bank;
    for (let i = 0; i < 8; i++) t.pattern(i * 4, { bd: grid(0, 4, 8, 12), hhc: grid(2, 6, 10, 14) }, 1 + i * 2);
    return t.song(0); };
  const song = run(BANKS.tr808);
  assert.equal(song.bank, BANKS.tr808);
  const code = tape.songStrudel(song, 'kit');
  assert.ok(code.includes(`.bank("${BANKS.tr808}")`) && !code.includes(BANKS.tr909), 'every drum line names the 808');
  const plain = tape.songStrudel(run(null), 'none');
  assert.ok(plain.includes(`.bank("${FALLBACK}")`));
});

test('the app hands the engine the picker and the tape the settled bank', () => {
  const app = fs.readFileSync(new URL('../renderer/app.js', import.meta.url), 'utf8');
  assert.match(app, /import \{ createKit \} from '\.\/kit\.js'/);
  assert.match(app, /makeKit: createKit/);
  assert.match(app, /eng\.tape\.kit = \(\) => \(eng\.kit\?\.settled \? eng\.kit\.bank : null\)/);
});

test('engine.js stays import-free (tests load it as a data: URL) and takes the picker by injection', () => {
  const src = fs.readFileSync(new URL('../renderer/engine.js', import.meta.url), 'utf8');
  assert.ok(!/^import /m.test(src));
  assert.match(src, /makeKit/);
});

test('9 songs measured after the limits were set (the holdout): the 80s pop gets the Linn, the distorted-808 hyperpop the 808, the rest stay on the 909', () => {
  const hold = Object.keys(songs).filter((n) => n.startsWith('holdout/'));
  assert.equal(hold.length, 9);
  const want = { 'holdout/eyeswithoutaface': BANKS.linn, 'holdout/moneymachine-100gecs': BANKS.tr808 };
  for (const n of hold) assert.equal(picks[n], want[n] || FALLBACK, n);
});
