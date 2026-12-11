// Arcs (V, renderer/arcs.js): the Wrapped screens' flowing light, worked by the song. The state that moves it is a pure step on the clock's grid:
// a kick makes a ring that travels out at the tempo's speed, the bass is the swell, a quiet stretch turns the arcs into ribbons, a drop surges
// the light and sends a wide ring. The cover's colours become the ramp's five stops. The shader and the page wiring are checked in the source.
import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

// (visuals.js, which arcs.js reads the spectrum with, makes a canvas when it loads: a stand-in for the page's)
globalThis.window ??= globalThis;
globalThis.document ??= { createElement: () => ({ getContext: () => ({}), addEventListener() {} }) };
const { newArcs, arcsStep, rampOf, fileSong, typeSize, ringAmp, typeAlpha, TYPE_S, ICE, RINGS } = await import('../renderer/arcs.js');
const H = 1 / 60;
const run = (s, seconds, inp = {}, each = () => ({})) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) arcsStep(s, { kicks: [], raw: 0, P: 0.5, quiet: false, calm: false, ...inp, ...each(i) }, H);
  return s;
};

test('a kick makes a ring just outside the reading band that is pushed out faster than the tempo at first, and is gone at the screen\'s edge', () => {
  const s = newArcs();
  arcsStep(s, { kicks: [1], raw: 0, P: 0.5 }, H);
  assert.equal(s.rings.length, 1);
  const r0 = s.rings[0].r;
  assert.ok(r0 >= 0.45, `born where the reading band has let go: ${r0}`);
  run(s, 0.5);
  const travel = s.rings[0].r - r0;
  assert.ok(travel > 1 / 3.6 && travel < 1 / 3.6 + 0.25, `a beat's travel, and the push: ${travel}`);
  run(s, 6);
  assert.equal(s.rings.length, 0);
});

test('a kick is one arc that peaks on the first frame of 30 a second after it and is nearly gone in eight', () => {
  const at = (age) => ringAmp({ s: 1, age, w: 1 });
  const peak = Math.max(...[0, 1, 2, 3, 4].map((f) => at(f / 30)));
  assert.ok(at(0) < 0.05 && at(1 / 30) === peak, `up: ${at(0)} ${at(1 / 30)} peak ${peak}`);
  assert.ok(at(8 / 30) < 0.2 * peak, `down by 8 frames: ${at(8 / 30) / peak}`);
  assert.ok(ringAmp({ s: 0.6, age: 0.3, w: 1.9 }) > 0.25, 'a drop\'s wide ring lasts');
  const s = newArcs();
  arcsStep(s, { kicks: [1], P: 0.5 }, H);
  assert.ok(s.pulse > 0.8);
  run(s, 0.4);
  assert.ok(s.pulse < 0.05, 'the set\'s flash is over in a few frames');
});

test('the tempo sets the speed: a slow song\'s rings and drift are slower than a fast one\'s', () => {
  const at = (P) => { const s = newArcs(); arcsStep(s, { kicks: [1], P }, H); run(s, 1, { P }); return [s.rings[0].r, s.phase]; };
  const [rSlow, pSlow] = at(0.85), [rFast, pFast] = at(0.4);
  assert.ok(rFast > rSlow + 0.15 && pFast > pSlow, JSON.stringify({ rSlow, rFast, pSlow, pFast }));
});

test('there are never more rings than the shader has room for', () => {
  const s = newArcs();
  for (let i = 0; i < 30; i++) arcsStep(s, { kicks: [1], P: 0.5 }, H);
  assert.equal(s.rings.length, RINGS);
});

test('the bass is the swell: quick up, slow down, and a quiet song moves as much as a loud one', () => {
  const s = newArcs();
  run(s, 0.3, { raw: 0.8 });
  const up = s.bass;
  run(s, 0.3, { raw: 0 });
  const down = s.bass;
  assert.ok(up > 0.8 && down > 0.2 && down < up, `${up} ${down}`);
  const quiet = run(newArcs(), 4, { raw: 0.35 });
  assert.ok(quiet.bass > 0.9, `a quiet song at its own loudest: ${quiet.bass}`);
});

test('a quiet stretch brings the ribbons and the kick back brings the arcs; the ribbons wobble faster with the bass', () => {
  const s = run(newArcs(), 5, { quiet: true });
  assert.ok(s.mix > 0.9, String(s.mix));
  run(s, 3, { quiet: false });
  assert.ok(s.mix < 0.05, String(s.mix));
  const sweep = run(newArcs(), 0.9, { quiet: true }).mix;
  assert.ok(sweep > 0.4 && sweep < 0.6, `the ribbons sweep in over 1.8 s: ${sweep}`);
  const w = (raw) => run(newArcs(), 2, { raw }).wobT;
  assert.ok(w(0.8) > w(0.0));
});

test('a drop surges the light, which dies back over a couple of bars, and sends a wide, fast ring; calm keeps it small', () => {
  const s = newArcs();
  arcsStep(s, { drop: true, P: 0.5 }, H);
  run(s, 0.3); // (the dark half beat first)
  assert.ok(s.surge > 0.9, String(s.surge));
  const wide = s.rings.find((g) => g.w > 1.5);
  assert.ok(wide && wide.v > 1.2);
  const p0 = s.phase; run(s, 1); const p1 = s.phase - p0; const q = run(newArcs(), 1).phase;
  assert.ok(p1 > q * 1.5, `the set drifts faster in a drop: ${p1} against ${q}`);
  run(s, 4);
  assert.ok(s.surge < 0.25 && s.surge > 0.02, String(s.surge));
  const calm = newArcs();
  arcsStep(calm, { drop: true, kicks: [1], calm: true, P: 0.5 }, H);
  assert.ok(calm.surge < 1 && calm.rings[0].s < 1.2 && calm.bloom === 1);
});

test('a drop goes dark to the ground colour for half a beat, then blooms in over about half a second', () => {
  const s = newArcs();
  assert.equal(s.bloom, 1);
  arcsStep(s, { drop: true, P: 0.5 }, H);
  assert.equal(s.bloom, 0);
  run(s, 0.2); // (half a beat is a quarter of a second)
  assert.equal(s.bloom, 0);
  assert.ok(s.dark > 0.9, `everything, the ribbons too, is dark: ${s.dark}`);
  assert.equal(s.rings.length, 0, 'nothing is born in the dark');
  run(s, 0.1);
  assert.ok(s.rings.length === 1 && s.bloom < 0.2, `the bloom has begun: ${s.bloom}`);
  assert.ok(s.dark < 0.5, `the dark lifts as the bloom begins: ${s.dark}`);
  run(s, 0.25);
  assert.ok(s.bloom > 0.3 && s.bloom < 0.95 && s.dark < 0.01, String(s.bloom));
  run(s, 0.5);
  assert.equal(s.bloom, 1);
});

test('each section has one line of type, in over a tenth of a second and out by the end: a song\'s name, and "drop"', () => {
  const s = newArcs();
  arcsStep(s, { say: 'Bangarang' }, H);
  assert.equal(s.type.text, 'Bangarang');
  run(s, 0.5);
  assert.equal(typeAlpha(s.type.age), 1);
  assert.ok(typeAlpha(0) === 0 && typeAlpha(0.1) === 1 && typeAlpha(TYPE_S - 0.1) < 0.4 && typeAlpha(TYPE_S) === 0);
  run(s, TYPE_S);
  assert.equal(s.type, null);
  arcsStep(s, { drop: true, P: 0.5 }, H);
  assert.equal(s.type, null, 'not in the dark half beat');
  run(s, 0.3);
  assert.equal(s.type?.text, 'drop');
});

test('the same inputs give the same state however they are cut into steps of the grid', () => {
  const a = run(newArcs(), 3, {}, (i) => ({ kicks: i % 25 === 0 ? [0.9] : [], raw: 0.5 + 0.3 * Math.sin(i / 7) }));
  const b = run(newArcs(), 3, {}, (i) => ({ kicks: i % 25 === 0 ? [0.9] : [], raw: 0.5 + 0.3 * Math.sin(i / 7) }));
  assert.deepEqual(a, b);
});

test('the ramp is a dark edge, three hues at least 60 degrees apart, and a pale core above them; no other stop above 85% light', () => {
  const L = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const hue = (c) => { const [r, g, b] = c, mx = Math.max(r, g, b), d = mx - Math.min(r, g, b); const h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return h * 60; };
  const gap = (a, b) => { const d = Math.abs(hue(a) - hue(b)) % 360; return Math.min(d, 360 - d); };
  const multi = { bg: [10, 20, 60], fg: [250, 230, 120], accent: [230, 60, 90], ground: [60, 80, 160] };
  const green = { bg: [8, 30, 12], fg: [210, 255, 210], accent: [40, 200, 70], ground: [20, 90, 40] };
  const orange = { bg: [30, 12, 4], fg: [255, 230, 190], accent: [255, 140, 40], ground: [160, 70, 20] };
  const grey = { bg: [20, 20, 20], fg: [230, 230, 230], accent: [150, 150, 150], ground: [60, 60, 60] };
  for (const [name, pal] of Object.entries({ multi, green, orange, grey })) {
    const r = rampOf(pal);
    assert.equal(r.length, 5, name);
    assert.ok(r.flat().every((v) => v >= 0 && v <= 1), name);
    for (let i = 0; i < 4; i++) assert.ok(L(r[i]) <= 0.85 + 1e-6, `${name}: stop ${i} above 85% light`);
    assert.ok(L(r[0]) < 0.25, `${name}: a dark edge`);
    assert.ok(L(r[4]) > 0.85 && L(r[4]) > Math.max(L(r[1]), L(r[2]), L(r[3])), `${name}: a pale core ${L(r[4]).toFixed(2)}`);
    for (const [i, j] of [[1, 2], [2, 3]]) assert.ok(gap(r[i], r[j]) >= 59, `${name}: stops ${i} and ${j} are ${gap(r[i], r[j]).toFixed(0)} degrees apart`);
    assert.ok(gap(r[1], r[3]) >= 59, `${name}: stops 1 and 3`);
  }
  assert.deepEqual(rampOf(multi)[0], [10 / 255, 20 / 255, 60 / 255], 'the cover\'s dark background is the edge');
  const g = rampOf(green), o = rampOf(orange);
  assert.ok(gap(g[1], [0, 1, 0]) < 40 && gap(o[1], [1, 0.55, 0.16]) < 40, 'the cover\'s own hue is the first colour');
  assert.ok(gap(g[1], o[1]) > 60, 'two covers give different ramps');
  assert.equal(rampOf(null).length, 5);
  assert.equal(ICE[0], '#1c1c1c');
});

test('a red cover goes red, violet, blue and not red into green (which mixes to khaki); neighbours are 60 to 100 degrees apart', () => {
  const hue = (c) => { const [r, g, b] = c, mx = Math.max(r, g, b), d = mx - Math.min(r, g, b); const h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return h * 60; };
  const gap = (a, b) => { const d = Math.abs(hue(a) - hue(b)) % 360; return Math.min(d, 360 - d); };
  const red = { bg: [12, 11, 14], fg: [236, 121, 117], accent: [224, 60, 67], ground: [115, 64, 61] };
  const redAndGreen = { bg: [12, 11, 14], fg: [150, 230, 90], accent: [224, 60, 67], ground: [115, 64, 61] };
  const green = { bg: [2, 15, 3], fg: [78, 175, 95], accent: [87, 232, 116], ground: [43, 86, 43] };
  for (const [name, pal] of Object.entries({ red, redAndGreen, green })) {
    const r = rampOf(pal);
    for (const [i, j] of [[1, 2], [2, 3]]) { const g = gap(r[i], r[j]); assert.ok(g >= 59 && g <= 101, `${name}: stops ${i} and ${j} are ${g.toFixed(0)} degrees apart`); }
  }
  const r = rampOf(red);
  assert.ok(gap(r[1], [1, 0.2, 0.25]) < 25, 'the red cover\'s first colour is its red');
  assert.ok(![r[2], r[3]].some((c) => gap(c, [0.2, 0.9, 0.4]) < 40), 'and no green beside it');
});

test('the type is sized so that its longest word fits one line of the screen\'s width, and "drop" is the biggest', () => {
  for (const t of ['drop', 'bangarang', 'Around the World', 'bangarang-skrillex', 'Blinding Lights', 'Supercalifragilistic']) {
    const n = typeSize(t), longest = Math.max(...t.split(' ').map((w) => w.length));
    assert.ok(n >= 6 && n <= 22, t);
    assert.ok(n * 0.82 * longest <= 105 || n === 6, `${t}: its longest word is ${(n * 0.82 * longest).toFixed(0)}vw wide at ${n}`);
  }
  assert.equal(typeSize('drop'), 22);
  assert.ok(typeSize('bangarang') < typeSize('drop'));
});

test('an untagged file\'s type shows the song part of its name: the artist tail is dropped', () => {
  assert.equal(fileSong('bangarang-skrillex'), 'bangarang');
  assert.equal(fileSong('around-the-world-daftpunk'), 'around-the-world');
  assert.equal(fileSong('Blinding Lights'), 'Blinding Lights');
  assert.equal(fileSong('Daft-Punk fan mix'), 'Daft-Punk fan mix');
  assert.equal(fileSong('drop'), 'drop');
  assert.equal(fileSong(''), '');
  const app = fs.readFileSync(new URL('../renderer/app.js', import.meta.url), 'utf8');
  assert.match(app, /return s\?\.title && realArtist\(s\.artist\) \? song : fileSong\(song\)/);
  assert.match(app, /title: arcsTitle\(\)/);
});

test('it is in V, the picker, Ctrl+K and the look-off list; its canvas and grain are in the page, its grain under the code', () => {
  const app = fs.readFileSync(new URL('../renderer/app.js', import.meta.url), 'utf8');
  assert.match(app, /const VISUALS = \[[^\]]*'arcs'\]/);
  assert.match(app, /const V_ROUND = \[[^\]]*'arcs'/);
  assert.match(app, /id: 'vis:arcs'/);
  assert.match(app, /\n  arcs: \(\) => VISUALS\[state\.visual\] === 'arcs',/);
  assert.match(app, /\n  arcsgrain: \(\) => VISUALS\[state\.visual\] === 'arcs',/);
  assert.match(app, /const LAYERS = \[[^\]]*'arcs'/);
  assert.match(app, /\['arcs', arcs\]/);
  assert.match(app, /if \(VISUALS\[state\.visual\] === 'arcs'\) arcs\.kick\(s, state\.calm\)/);
  assert.match(app, /if \(VISUALS\[state\.visual\] === 'arcs'\) arcs\.drop\(\)/);
  const html = fs.readFileSync(new URL('../renderer/index.html', import.meta.url), 'utf8');
  assert.match(html, /<canvas id="arcs"/);
  assert.match(html, /<div id="arcsgrain"/);
  const css = fs.readFileSync(new URL('../renderer/style.css', import.meta.url), 'utf8');
  assert.match(css, /#arcsgrain \{[^}]*mix-blend-mode: overlay/);
  assert.ok(fs.existsSync(new URL('../renderer/thumbs/bg-arcs.webp', import.meta.url)), 'its picture in the picker');
  // the code's panels over the light: near-black, off-white, the core's colour for the highlight, only while arcs is the scene
  assert.match(css, /body\.arcs-on #code \{[^}]*--line-bg: rgba\(28, 28, 28, \.70\)[^}]*--accent: var\(--arcs-core/);
  assert.match(app, /classList\.toggle\('arcs-on', ao\)/);
  assert.match(app, /post\.draw\(t, eng, mode === 'arcs' \? arcsCol\(\) : col/);
  assert.match(app, /function arcsCol\(\) \{ return \{ \.\.\.col, bg: \[28, 28, 28\]/);
  assert.match(app, /arcstype: \(\) => VISUALS\[state\.visual\] === 'arcs'/);
  assert.match(html, /<div id="arcstype"/);
  // the type: Unbounded 800, shipped with its licence and named in the notices
  assert.match(css, /@font-face \{ font-family: "Unbounded"; font-weight: 800;[^}]*unbounded-latin-800-normal\.woff2/);
  assert.match(css, /#arcstype \{[^}]*font: 800[^}]*"Unbounded"/);
  assert.ok(fs.existsSync(new URL('../renderer/fonts/unbounded-latin-800-normal.woff2', import.meta.url)));
  assert.ok(fs.existsSync(new URL('../renderer/fonts/OFL-Unbounded.txt', import.meta.url)));
  assert.match(fs.readFileSync(new URL('../THIRD-PARTY-NOTICES.txt', import.meta.url), 'utf8'), /Unbounded \(the typeface\)[^]*OFL-Unbounded\.txt/);
  // the type shows only with the code hidden, and the reel's grain is the coarser, stronger one
  const src = fs.readFileSync(new URL('../renderer/arcs.js', import.meta.url), 'utf8');
  assert.match(src, /const on = hidden && s\.type/);
  assert.match(src, /reel \? '\.30' : '\.22'/);
  assert.match(src, /\(reel \? 512 : 256\) \/ dpr/);
});
