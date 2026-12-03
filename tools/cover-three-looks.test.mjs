// The library's cover has three looks (Colin, Nov 30: "full ascii and half ascii and no ascii"): full ('chars', all characters), half ('photo',
// the photo framed with the characters around it) and none ('none', the photo alone). Shift+C, the button and Ctrl+K go full -> half -> none -> full;
// what an older profile or scene saved ('chars', 'photo') loads as it did. The mini's three looks are style.css's, read here as text.
// Sources are read with LF line endings (a Windows checkout's CRLF would turn every \n these patterns look for into two characters).
import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COVER_LOOKS, coverName, nextCover, readCover } from '../renderer/library.js';

const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = read('renderer/style.css'), app = read('renderer/app.js'), panel = read('renderer/library-panel.js');
const rule = (sel) => { const m = css.match(new RegExp(`(?:^|\\n)\\s*${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`)); assert.ok(m, `rule ${sel}`); return m[1]; };

test('the cover cycles full ascii, half ascii, no ascii, and back to full; each has its name for the button and the status line', () => {
  assert.deepEqual(COVER_LOOKS, ['chars', 'photo', 'none']);
  let look = 'chars'; const seen = [];
  for (let i = 0; i < 4; i++) { look = nextCover(look); seen.push(look); }
  assert.deepEqual(seen, ['photo', 'none', 'chars', 'photo']);
  assert.deepEqual(COVER_LOOKS.map(coverName), ['full ascii', 'half ascii', 'no ascii']);
  assert.equal(nextCover('anything else'), 'photo', 'an unknown value is the full look, so the next is half');
  assert.match(app, /return `cover: \$\{coverName\(state\.libCover\)\}`;/, 'the status line says which look it is on');
  assert.match(panel, /b\.textContent = coverName\(look\(\)\);/, 'and so does the button');
});

test('what an older profile saved still loads as it was: chars is full, photo is half, nothing or a stray value is full (scenes: tools/library.test.mjs)', () => {
  assert.equal(readCover('chars'), 'chars');
  assert.equal(readCover('photo'), 'photo');
  assert.equal(readCover('none'), 'none');
  for (const bad of [undefined, null, '', 'half', 'full', 'Photo', 3, {}]) assert.equal(readCover(bad), 'chars');
  assert.match(app, /state\.libCover = readCover\(state\.libCover\);/, 'a profile read back goes through it');
  assert.match(app, /libCover: COVER_LOOKS,/, 'the scene domain takes all three');
});

test('Ctrl+K and the button go the same way round as Shift+C', () => {
  assert.match(app, /id: 'library:cover', name: 'library: cover, full, half or no ascii'[^\n]*flashStatus\(setLibCover\(nextCover\(state\.libCover\)\)\)/);
  assert.match(panel, /const toggleCover = \(\) => \{ host\.say\(host\.setCoverLook\(nextCover\(look\(\)\)\)\)/);
  assert.match(panel, /else if \(e\.shiftKey && k\.toLowerCase\(\) === 'c' && coverSection\(\)\) take\(toggleCover\);/);
  assert.match(panel, /else if \(b\.classList\.contains\('lib-coverbtn'\)\) \{ toggleCover\(\); b\.blur\(\); \}/);
});

test('the mini: full ascii draws the characters, half is the photo framed at 85% with them faint round it, none is the photo filling the square', () => {
  assert.match(rule('body.mini #library.lib-half .lib-bigcover img'), /width: 85%;[^}]*outline: 1px solid var\(--fg\)[^}]*box-shadow: 0 0 0 \.4em var\(--bg\)/);
  assert.match(rule('body.mini #library.lib-half .lib-glyphs.in'), /opacity: \.3/);
  assert.match(rule('body.mini #library.lib-bare .lib-bigcover img'), /width: 100%;[^}]*outline: 1px solid var\(--faint\)[^}]*box-shadow: none/);
  assert.match(rule('body.mini #library .lib-bigcover img'), /width: 100%/, 'the photo with no frame rule is the plain square');
  const at = panel.indexOf('if (bare()) {'), end = panel.indexOf('const el = doc.createElement', at);
  assert.ok(at > 0 && end > at && panel.slice(at, end).includes('parts.art.children') && panel.slice(at, end).includes('return;'), 'none draws no characters: the old ones fade out and paintArt stops before it makes more');
  assert.match(panel, /if \(S\.section === 'music' && photo\(\)\) paintBig\(\);/, 'half and none both have the big photo');
});

test('the big window: half is unchanged, none fills the box the characters have, both in the theme\'s colours; small covers are photos in both', () => {
  assert.match(css, /\n  #library\.lib-half \.lib-bigcover img \{ width: 72%; max-width: none; border-radius: 0; outline: 1px solid var\(--fg\); box-shadow: 0 0 0 \.5em var\(--bg\), 0 0 0 calc\(\.5em \+ 1px\) var\(--faint\); \}/);
  assert.match(css, /\n  #library\.lib-bare \.lib-bigcover img \{ width: 100%; max-width: none; border-radius: 0; outline: 1px solid var\(--faint\); box-shadow: none; \}/);
  assert.match(css, /#library\.lib-half \.lib-cover > img, #library\.lib-bare \.lib-cover > img \{ display: block;/);
  assert.match(css, /#library\.lib-half \.lib-cover:has\(> img\) > b, #library\.lib-bare \.lib-cover:has\(> img\) > b \{ display: none; \}/);
  // the code look and its row marks belong to half only
  assert.doesNotMatch(css, /#library\.lib-bare \.lib-row/);
  assert.match(panel, /if \(a && half\(\)\) html = /, 'the music head is written as code in half only');
});
