// The song line's title (x = x.Artist("Title")): a streaming title's extras are cut for display (Colin's Dec 3 reel: "Flower In A Hurricane (feat. Tame Impala,
// SZA, King Gizzard & the Lizard Wizard) [From GTAVI: Original Score]" came out cut mid-name at 44 characters). The version a title names stays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanTitle } from '../renderer/codegen.js';

test('the extras of a streaming title are dropped', () => {
  assert.equal(cleanTitle('Flower In A Hurricane (feat. Tame Impala, SZA, King Gizzard & the Lizard Wizard) [From GTAVI: Original Score]'), 'Flower In A Hurricane');
  assert.equal(cleanTitle('Apple (feat. Someone)'), 'Apple');
  assert.equal(cleanTitle('Song (with Other Artist)'), 'Song');
  assert.equal(cleanTitle('Song [From "A Movie"]'), "Song");
  assert.equal(cleanTitle('Song - Radio Edit'), 'Song');
  assert.equal(cleanTitle('Song - Remastered 2011'), 'Song');
  assert.equal(cleanTitle('Song - 2011 Remaster'), 'Song');
  assert.equal(cleanTitle('Song (Remastered 2009)'), 'Song');
  assert.equal(cleanTitle('Song (Official Audio)'), 'Song');
  assert.equal(cleanTitle('Song (feat. A) - Radio Edit'), 'Song');
});

test('a version the title names, and titles with a dash or a group of their own, stay', () => {
  assert.equal(cleanTitle('Song (Sped Up)'), 'Song (Sped Up)');
  assert.equal(cleanTitle('Song (Slowed + Reverb)'), 'Song (Slowed + Reverb)');
  assert.equal(cleanTitle('Song (Remix)'), 'Song (Remix)');
  assert.equal(cleanTitle('G.T.A. – Grand Trance Audio (San AndDreams)'), 'G.T.A. – Grand Trance Audio (San AndDreams)');
  assert.equal(cleanTitle('Boom Clap'), 'Boom Clap');
});

test('never cut to nothing, and the length cap still holds', () => {
  assert.equal(cleanTitle('(feat. Someone)'), '(feat. Someone)');
  assert.equal(cleanTitle(''), 'untitled');
  assert.ok(cleanTitle('A'.repeat(60)).length <= 44);
});
