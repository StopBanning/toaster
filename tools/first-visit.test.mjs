// The website's first visit (HN, Dec 10; Colin's picks): sharks, in the theme's colours, without the code blocks, nothing saved,
// the desktop app's first run untouched. Source checks on renderer/app.js: the page itself is checked in a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app = fs.readFileSync(new URL('../renderer/app.js', import.meta.url), 'utf8');

test('a first visit to the website opens on the sharks, in the theme\'s colours, without code blocks; the app\'s first run does not', () => {
  const at = app.search(/loadSettings\(\);\r?\nif \(state\.firstRun/);
  assert.ok(at > 0, 'found the first-visit block after the settings load');
  const block = app.slice(at, app.indexOf('if (WIDGET) {', at));
  assert.match(block, /state\.firstRun && !desktopApp\(\) && state\.sceneryScene === 'auto' && !TAKE && !WIDGET/, 'only a first, website, auto-scene, non-take, non-widget visit');
  assert.match(block, /autoScenes\(\)\.indexOf\('sharks'\)/);
  assert.match(block, /firstSceneHold = true; firstThemed = true; firstNoBlocks = true;/);
  // never saved: the three flags are not in the saved list, and nothing writes them into state
  const saved = app.match(/const SAVED = \[([^\]]*)\]/)[1];
  assert.doesNotMatch(saved, /first(SceneHold|Themed|NoBlocks)/);
  assert.doesNotMatch(app, /state\.first(SceneHold|Themed|NoBlocks)/);
});

test('the first scene is held for the first source, and the sharks\' colours and missing blocks end with the scene or the code look being picked', () => {
  const next = app.slice(app.indexOf('function nextAutoScene() {'), app.indexOf('function setStrength'));
  assert.match(next, /if \(firstSceneHold\) \{ firstSceneHold = false; return; \}/, 'the first source keeps the scene it opened on');
  assert.match(next, /firstThemed = false; firstNoBlocks = false;\s+autoScene\+\+;/, 'the next song moves on, in its own colours with its blocks');
  assert.match(app.slice(app.indexOf('function setBlocks(on) {'), app.indexOf('function setBlocks(on) {') + 80), /firstNoBlocks = false;/, 'picking a code look ends it');
  assert.match(app, /setBlocks\(state\.blocks\);\r?\nif \(firstThemed\) firstNoBlocks = true;/, 'the start-up setBlocks does not undo it');
  assert.match(app, /colours: state\.sceneryTheme \|\| \(firstThemed && state\.sceneryScene === 'auto'\) \? 'theme' : 'own'/);
});

test('every place that draws or reacts to the code blocks asks blocksShown(), not state.blocks', () => {
  assert.match(app, /const blocksShown = \(\) => state\.blocks && !firstNoBlocks;/);
  assert.match(app, /if \(blocksShown\(\) && state\.blockLook === 'game'\) punch\.drop\(/);
  assert.match(app, /punch: \(\) => blocksShown\(\),/);
  assert.match(app, /if \(blocksShown\(\)\) punch\.setBackdrop\(/);
  assert.match(app, /if \(blocksShown\(\)\) punch\.draw\(/);
  assert.doesNotMatch(app, /if \(state\.blocks\) punch\./);
});

test('P on a first visit shows the code look the page is already on (the dominoes), not the next one past it', () => {
  // (found by the blind visit, Dec 11: firstNoBlocks hid the blocks while state.blocks stayed on, so P stepped dominoes -> game -> punchcard
  // with nothing drawn, and the dominoes showed on the fifth press)
  const fn = app.slice(app.indexOf('function nextBlocks()'), app.indexOf('function gameOn()'));
  assert.match(fn, /if \(firstNoBlocks\) \{ setBlocks\(true\);/, 'the first press clears the first-visit flag through setBlocks');
  assert.ok(fn.indexOf('if (firstNoBlocks)') < fn.indexOf('if (!state.blocks)'), 'before the round steps on');
  // the other routes to a code look all go through setBlocks, which clears it
  const sb = app.slice(app.indexOf('function setBlocks(on)'), app.indexOf('// P: the punchcard blocks'));
  assert.match(sb, /firstNoBlocks = false;/, 'setBlocks clears the flag');
  assert.match(app, /blockLook: \(look\) => \{ state\.blockLook = look; setBlocks\(state\.blocks\); \}/, 'presets set the look through setBlocks');
  assert.match(app, /run: \(\) => \{ state\.blockLook = look; setBlocks\(true\);/, "Ctrl+K's code look entries go through setBlocks");
  assert.match(app, /pick: \(i\) => \{ if \(BLOCK_LOOKS\[i\]\) state\.blockLook = BLOCK_LOOKS\[i\]; setBlocks\(/, "the blocks round's pick goes through setBlocks");
});
