// Where a song's name comes from when it is not Spotify (the audit of Dec 8, backlog/audio-sources-audit-2026-12-08.md). Colin: "make sure the
// toaster is properly picking up on YouTube and just any system audio". The sound itself is source-blind (system audio is the machine's
// loopback); what differs is the name, the artist and the cover, from the system's now-playing list (Windows) or AppleScript (a Mac).
//  - a browser tab playing YouTube gives the video's title and its channel; helpers/now-playing-names.cjs makes them the song and the artist
//  - a Mac with both Spotify and Music open asks both, and takes the one that is playing (helpers/player.cjs)
//  - with no name at all the code line says what it is listening to, and the engine goes on from the sound alone
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLines, resetCodegen, cleanTitle, ident } from '../renderer/codegen.js';
import { keyOf } from '../renderer/song-memory.js';

const require = createRequire(import.meta.url);
const { tidyNowPlaying, tidyNames } = require('../helpers/now-playing-names.cjs');
const P = require('../helpers/player.cjs');

const chrome = (title, artist) => tidyNowPlaying({ title, artist, app: 'Chrome', playing: true, art: null });
// the song line as the code writes it for a song, from a reading
const header = (r) => {
  resetCodegen();
  const eng = {
    tempo: { locked: true, bpm: 120, shown: 120 }, bar: 0, silent: false, key: null, lastDrop: -100, lastKick: 0, knobs: { bassLpf: 800, chordLpf: 2000, hhGain: 0.5 }, slots: [], bassBeats: null,
    v: Object.fromEntries(['bd', 'sd', 'hhc', 'hho', 'bass', 'vox'].map((id) => [id, { shown: Array.from({ length: 16 }, (_, step) => step === 0), tok: ['0'] }])), present: () => true, playing: () => true,
  };
  return buildLines(eng, { song: r && r.title ? { title: r.title, artist: r.artist || '', app: r.app } : null, source: 'system audio' }, 0).title.map((p) => p.text).join('');
};

test('YouTube shapes: "Artist - Song (Official Video)" on the artist\'s own channel is the song by the artist', () => {
  assert.deepEqual(chrome('Daft Punk - Around The World (Official Video)', 'Daft Punk'), { title: 'Around The World', artist: 'Daft Punk', app: 'Chrome', playing: true, art: null });
  assert.equal(header(chrome('Avicii - Levels (Lyric Video)', 'Avicii')), 'x = x.Avicii("Levels")');
  assert.equal(header(chrome('Skrillex - Bangarang feat. Sirah [Official Music Video]', 'Skrillex')), 'x = x.Skrillex("Bangarang")', 'the feat. goes the way a streaming title\'s does');
  assert.equal(header(chrome('David Bowie - "Heroes" (Official Audio)', 'David Bowie Official')), "x = x.DavidBowie(\"'Heroes'\")");
});

test('YouTube shapes: a VEVO channel and a "- Topic" channel are the artist', () => {
  assert.equal(header(chrome('The Weeknd - Blinding Lights (Official Audio)', 'TheWeekndVEVO')), 'x = x.TheWeeknd("Blinding Lights")');
  assert.equal(header(chrome('Blinding Lights', 'The Weeknd - Topic')), 'x = x.TheWeeknd("Blinding Lights")');
  assert.equal(tidyNowPlaying({ title: 'Song', artist: 'VEVO', app: 'Chrome' }).artist, 'VEVO', 'a channel that is only "VEVO" is left alone');
});

test('the same song from Spotify and from YouTube is one entry in the song memory', () => {
  const spotify = keyOf({ title: 'Levels', artist: 'Avicii' });
  const youtube = chrome('Avicii - Levels (Official Video)', 'Avicii');
  assert.equal(keyOf(youtube), spotify);
  assert.equal(keyOf(chrome('Levels', 'Avicii - Topic')), spotify);
});

test('what is not a clear shape is left as it came (a label\'s channel, a title with the artist after the song, podcasts, streams, a title with no artist)', () => {
  for (const [title, artist] of [
    ['Rezz - Hypnotize', 'Monstercat'],                     // a label's channel: whose song is a choice (the audit)
    ['"Heroes" – David Bowie', 'David Bowie'],               // song first, then the artist
    ['Blinding Lights | The Weeknd', 'Some Channel'],
    ['Joe Rogan Experience #2100 - Elon Musk', 'PowerfulJRE'],
    ['MrBeast - I Survived 50 Hours In Antarctica', 'Someone Else'],
    ['Lofi hip hop radio - beats to relax/study to', 'Lofi Girl'],
    ['Artist - Song', ''],                                  // no channel: no artist guessed
    ['Song - Remastered 2011', 'Band'],
  ]) assert.deepEqual(tidyNames(title, artist), { title, artist }, title);
  // (and the page's own cleaning still copes with what is left: emoji out, the length capped, a missing artist is "Unknown")
  assert.equal(header({ title: 'Lofi hip hop radio \u{1F4DA} - beats to relax/study to', artist: 'Lofi Girl' }), 'x = x.LofiGirl("Lofi hip hop radio - beats to relax/study to")');
  assert.equal(header({ title: 'Artist - Song', artist: '' }), 'x = x.Unknown("Artist - Song")');
});

test('a music app\'s own names are never touched, and a reading with no title passes through', () => {
  for (const app of ['Spotify', 'Spotify.exe', 'Music', 'Apple Music', 'SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify', 'Tidal']) {
    const r = { title: 'Daft Punk - Around The World (Official Video)', artist: 'Daft Punk', app, playing: true, art: null };
    assert.deepEqual(tidyNowPlaying(r), r, app);
  }
  for (const r of [null, undefined, { title: null, artist: null, app: null, playing: false, art: null }, { title: '', artist: '', app: 'Chrome' }]) assert.deepEqual(tidyNowPlaying(r), r);
  const r = { title: 'x', artist: 'y', app: 'Chrome', playing: true, art: 'data:image/png;base64,AAAA' };
  assert.equal(tidyNowPlaying(r).art, r.art, 'the cover rides through');
});

test('a Mac with Spotify open and paused on one song and Music playing another names the one that is playing', () => {
  const S = String.fromCharCode(31), line = (...f) => f.join(S) + '\n';
  const spotifyPaused = line('Spotify', 'iSpy', 'KYLE', 'paused', 'https://i.scdn.co/image/ab67616d0000b273abc');
  const musicPlaying = line('Music', 'Jóga', 'Björk', 'playing', '');
  assert.equal(P.parseNowPlaying(spotifyPaused + musicPlaying).title, 'Jóga');
  assert.equal(P.parseNowPlaying(musicPlaying + spotifyPaused).title, 'Jóga');
  assert.equal(P.parseNowPlaying(line('Spotify', 'a', 'b', 'playing', '') + line('Music', 'c', 'd', 'playing', '')).app, 'Spotify', 'both playing: Spotify, as before');
  assert.equal(P.parseNowPlaying(spotifyPaused + line('Music', 'c', 'd', 'paused', '')).title, 'iSpy', 'neither playing: the first, so the card keeps the song');
  assert.equal(P.parseNowPlaying(line('Music', 'only', 'one', 'playing', '')).title, 'only');
  assert.equal(P.parseNowPlaying(''), null);
});

test('the asking script asks both players, whatever the first answers, and never opens either', () => {
  const script = P.macNowPlaying();
  assert.match(script, /if application "Spotify" is running then/);
  assert.match(script, /if application "Music" is running then/);
  assert.equal((script.match(/\breturn\b/g) || []).length, 1, 'one return, at the end: a player that answered must not end the asking');
  assert.match(script, /return npOut$/);
});

test('no name at all (a Mac\'s browser tab, a plain capture): the code says what it listens to, and the song is unknown', () => {
  assert.equal(header(null), '// listening: system audio');
  assert.equal(header({ title: '', artist: '', app: '' }), '// listening: system audio');
});

test('the engine decides "no song" from the page\'s currentSong, not from a Spotify-only field', () => {
  // (tempo, key and kick detection read the sound; eng.song().known only changes how long a lost beat is held: renderer/engine.js, and
  // tools/detbench --unnamed measured it on the 36 reference songs for 150 s each with no difference)
  const app = fs.readFileSync(new URL('../renderer/app.js', import.meta.url), 'utf8');
  assert.match(app, /eng\.song = \(\) => \(\{ known: !!currentSong\(\)/);
});
