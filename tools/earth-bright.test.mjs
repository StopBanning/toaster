// The code on a pale Earth view (Colin's Dec 3 Spotify takes: Boom Clap's line "barely readable at phone size" over the clouds and desert): the view's
// brightness is sampled (earth.js), the code's plates go darker over a pale one (style.css for the flat plates, post.js's glass panes by how pale), and a
// dark view is untouched. Source checks, like the engine's: the picture itself is checked by eye (before/after frames on the day, sahara, desert coast and
// aurora views: aurora pixel-identical).
import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const read = (f) => fs.readFileSync(new URL('../renderer/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const earth = read('earth.js'), app = read('app.js'), post = read('post.js'), css = read('style.css');

test('earth.js samples the view\'s brightness, with a gap between on and off', () => {
  assert.match(earth, /bright = bright \? luma > 0\.11 : luma >= 0\.14;/);
  assert.match(earth, /get bright\(\) \{ return active && bright; \}/);
  assert.match(earth, /get luma\(\) \{ return luma; \}/);
});

test('the flat plates darken over a pale view (the theme\'s own background at 90%)', () => {
  assert.match(css, /body\.earth-bright \{ --line-bg: color-mix\(in srgb, var\(--bg\) 90%, transparent\); \}/);
});

test('the glass panes tint harder and show less through, by how pale; 0 changes nothing', () => {
  assert.match(post, /gl\.uniform1f\(G\.u\.uClarity, 0\.55 - 0\.45 \* paleBehind\);/);
  assert.match(post, /gl\.uniform1f\(G\.u\.uAbsorb, 0\.7 \+ 2\.8 \* paleBehind\);/);
  assert.match(post, /setPale\(k\) \{ paleBehind = Math\.max\(0, Math\.min\(1, k\)\); \}/);
});

test('the app feeds it from the Earth view, eased, 1 in the arcs (near-black plates) and on a light theme, 0 elsewhere', () => {
  // (a light theme's text is dark and most pictures under it are dark: without the tint it is dark on dark)
  assert.match(app, /const light = 0\.299 \* col\.bg\[0\] \+ 0\.587 \* col\.bg\[1\] \+ 0\.114 \* col\.bg\[2\] > 128;/);
  assert.match(app, /const want = light \|\| mode === 'arcs' \? 1 : mode === 'earth' \? Math\.max\(0, Math\.min\(1, \(earth\.luma - 0\.11\) \/ 0\.11\)\) : 0;/);
  assert.match(app, /post\.setPale\(paleEase\);/);
});
