// The three camera looks the music works (renderer/camlooks.js, K): thermal, pixel sort and nokia. What each draws,
// what it hears, that Fewer flashes stills the nokia's backlight, and that they join K's round at its end (the saved
// setting is the effect's place in the list).
import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heatLut, thermalHeat, sortColumns, sortReach, lcdSize, lcdBits, lcdColours, paintLcd, musicState, kick, stepMusic, sortAmount } from '../renderer/camlooks.js';

const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const app = read('renderer/app.js'), visuals = read('renderer/visuals.js'), css = read('renderer/style.css'), html = read('renderer/index.html');
const light = (d, i) => (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;

test('K goes round the old effects in their old places, then thermal, pixel sort and nokia', () => {
  const list = JSON.parse(app.match(/const CAM_FX = (\[[^\]]*\]);/)[1].replace(/'/g, '"'));
  assert.deepEqual(list, ['none', 'cut-out', 'slit-scan', 'datamosh', 'windows', 'glass', 'dots', 'voxels', 'thermal', 'pixel sort', 'nokia']);
  assert.match(html, /camera effect: cut-out, slit-scan, datamosh, windows, glass, dots, voxels, thermal, pixel sort, nokia, none/);
});

test('the app feeds them the music, the kicks with fewer flashes too, and the thermal gets the person mask', () => {
  assert.match(app, /cam\.draw\(col, camRect\(\), \{ mask: tracker\.mask, bar: eng\.bar, t, music: CAM_MUSIC\.includes\(CAM_FX\[state\.camFx\]\) \? camMusic\(t\) : null \}\);/);
  // (cam.pulse sits outside the "not with fewer flashes" line: the looks calm themselves)
  const kicks = app.slice(app.indexOf('function kickVisuals(s)'), app.indexOf("if (!state.calm) { tunnel.kick(s)"));
  assert.match(kicks, /cam\.pulse\(s\);/);
  assert.match(app, /\['cut-out', 'dots', 'voxels', 'thermal'\]\.includes\(CAM_FX\[state\.camFx\]\)/);
  assert.match(app, /document\.body\.classList\.toggle\('cam-own', CAM_MUSIC\.includes\(CAM_FX\[i\]\)\)/);
  assert.match(css, /body\.cam-own #cam \{ z-index: 1; opacity: \.92; \}/);
  // their own colours: the kick's sideways slices and the theme's duotone sit out
  assert.match(visuals, /if \(OWN\.has\(fx\)\) \{\n\s+track\(sw, sh\);\n\s+glitch = 0;/);
});

test('thermal: the palette runs from near-black blue to white, a person is hotter than the room, and louder is hotter', () => {
  const lut = heatLut();
  assert.ok(lut[2] > lut[0] && lut[0] < 10, 'cold is dark blue');
  assert.deepEqual([...lut.slice(255 * 3)], [255, 255, 255]);
  const w = 16, h = 16, n = w * h, lum = new Uint8ClampedArray(n).fill(90), person = new Uint8ClampedArray(n);
  for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) person[y * w + x] = 255;
  const heat = (loud) => thermalHeat(lum, person, w, h, loud, new Float32Array(n), new Float32Array(n));
  const quiet = heat(0), loud = heat(1), mid = 8 * w + 8, room = 1 * w + 1;
  assert.ok(quiet[mid] > quiet[room] + 40, 'you glow against the room');
  assert.ok(loud[mid] > quiet[mid] + 60, 'the loudness heats you');
  assert.ok(loud[room] - quiet[room] < loud[mid] - quiet[mid], 'and the room only a little');
  // an ordinarily lit person in a loud stretch reaches the palette's yellow to white
  const face = new Uint8ClampedArray(n).fill(0.3 * 255);
  assert.ok(thermalHeat(face, person, w, h, 0.9, new Float32Array(n), new Float32Array(n))[mid] >= 0.88 * 255);
  assert.ok(thermalHeat(face, person, w, h, 0.1, new Float32Array(n), new Float32Array(n))[mid] < 0.5 * 255, 'a quiet one stays violet');
  // before the segmenter's first mask: the light alone
  const lit = new Uint8ClampedArray(n).fill(20);
  lit.fill(230, 0, n / 2);
  const bare = thermalHeat(lit, null, w, h, 0, new Float32Array(n), new Float32Array(n));
  assert.ok(bare[2 * w] > bare[13 * w] + 60);
});

test('pixel sort: each column\'s bright runs come out sorted, dark to bright downward, cut at the longest run', () => {
  const w = 3, h = 40, px = new Uint8ClampedArray(w * h * 4);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < px.length; i += 4) { px[i] = rnd() * 255; px[i + 1] = rnd() * 255; px[i + 2] = rnd() * 255; px[i + 3] = 255; }
  const before = px.slice(), keys = new Uint32Array(h), col = new Uint32Array(h);
  assert.equal(sortColumns(px, w, h, 0, 1, keys, col), 0, 'a run of one sorts nothing');
  sortColumns(px, w, h, 0, h, keys, col);
  for (let x = 0; x < w; x++) {
    const lights = Array.from({ length: h }, (_, y) => light(px, (y * w + x) * 4));
    assert.deepEqual(lights, [...lights].sort((a, b) => a - b), 'column ' + x + ' runs dark to bright');
    // the same pixels, moved
    const was = Array.from({ length: h }, (_, y) => before.slice((y * w + x) * 4, (y * w + x) * 4 + 3).join()).sort();
    const now = Array.from({ length: h }, (_, y) => px.slice((y * w + x) * 4, (y * w + x) * 4 + 3).join()).sort();
    assert.deepEqual(now, was);
  }
  // below the threshold, nothing moves
  const dark = new Uint8ClampedArray(w * h * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 7) % 60));
  const kept = dark.slice();
  sortColumns(dark, w, h, 100, h, keys, col);
  assert.deepEqual(dark, kept);
});

test('pixel sort: its reach is a share of the picture (a dark room sorts too), longer runs the further it goes', () => {
  const px = new Uint8ClampedArray(64 * 64 * 4).map((_, i) => (i % 4 === 3 ? 255 : ((i >> 2) % 64)));
  const light = sortReach(0.1, 64, px), far = sortReach(1, 64, px);
  assert.ok(light.lo < 64 && far.lo < light.lo, 'a dark picture still has a threshold inside it');
  assert.ok(far.maxLen > light.maxLen && far.maxLen <= 64);
});

test('the music: a kick flashes the backlight, which fades; fewer flashes keeps it still; the sort settles inside the beat', () => {
  const m = { loud: 0.6, bass: 0.8, drop: 1, bpm: 120, bassAt: null, calm: false };
  let s = musicState();
  for (let i = 0; i < 60; i++) stepMusic(s, m, 1 / 30);
  const rest = s.back;
  kick(s, 1);
  stepMusic(s, m, 1 / 30);
  assert.ok(s.back > rest + 0.3, 'the kick lights it');
  assert.ok(sortAmount(s, m) > 0.5, 'and smears the picture on a drop');
  for (let i = 0; i < 15; i++) stepMusic(s, m, 1 / 30); // half a second: a beat at 120
  assert.ok(s.back < rest + 0.05, 'the flash is gone by the next beat');
  assert.ok(sortAmount(s, m) < 0.1, 'the picture has settled back');
  // outside a drop the same hit sorts a third as far
  kick(s, 1);
  stepMusic(s, m, 1 / 30);
  assert.ok(sortAmount(s, { ...m, drop: 0 }) < 0.45 * sortAmount(s, m));
  // a new bass hit starts the sort too
  s = musicState();
  stepMusic(s, { ...m, bassAt: 1 }, 1 / 30);
  stepMusic(s, { ...m, bassAt: 1.4 }, 1 / 30);
  assert.ok(s.sort > 0.6);
  // fewer flashes: kicks leave the backlight where it is
  const calm = { ...m, calm: true };
  s = musicState();
  for (let i = 0; i < 90; i++) stepMusic(s, calm, 1 / 30);
  const still = s.back;
  for (let i = 0; i < 30; i++) { if (i % 15 === 0) kick(s, 1); stepMusic(s, calm, 1 / 30); assert.ok(Math.abs(s.back - still) < 0.02, 'no flash'); }
});

test('nokia: 84 cells across, square, dithered from the picture, its pixels darker than the glass at any backlight', () => {
  assert.deepEqual(lcdSize(1280, 720), { cols: 84, rows: 47 });
  assert.deepEqual(lcdSize(840, 480), { cols: 84, rows: 48 });
  assert.equal(lcdSize(1280, 950).rows, 62, 'the tall layout keeps its cells square');
  const sw = 168, sh = 96, lum = new Uint8ClampedArray(sw * sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) lum[y * sw + x] = x < sw / 2 ? 30 : 220;
  const bits = lcdBits(lum, sw, sh, 84, 48, new Uint8Array(84 * 48), new Float32Array(84 * 48));
  assert.equal(bits[10 * 84 + 5], 1, 'dark is a pixel on');
  assert.equal(bits[10 * 84 + 80], 0, 'light is the glass');
  for (const b of [0, 0.5, 1]) {
    const { glass, ink } = lcdColours(b);
    assert.ok(glass[1] > ink[1] + 40);
  }
  assert.ok(lcdColours(1).glass[1] > lcdColours(0).glass[1] + 80, 'the backlight lights the glass');
  const k = 4, img = { width: 84 * k, height: 48 * k, data: new Uint8ClampedArray(84 * k * 48 * k * 4) };
  paintLcd(img, bits, 84, 48, k, 1);
  const at = (x, y) => img.data[(y * img.width + x) * 4 + 1];
  assert.ok(at(5 * k + 1, 10 * k + 1) < at(80 * k + 1, 10 * k + 1));
});
