// Linux MPRIS2 now-playing & player transport (helpers/linux/mpris.cjs and helpers/player.cjs on linux):
// GVariant parsing, player selection & scoring, Toaster self-exclusion, local & Spotify cover art,
// and gdbus transport/position commands — all tested without touching a real D-Bus session.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const M = require('../helpers/linux/mpris.cjs');
const P = require('../helpers/player.cjs');

test('parseGVariant parses real gdbus outputs including quotes, escapes, typed numbers and empty containers', () => {
  const names = M.parseGVariant("(['org.freedesktop.DBus', 'org.mpris.MediaPlayer2.spotify', 'org.mpris.MediaPlayer2.firefox.instance_1_50'],)\n");
  assert.deepEqual(names, [['org.freedesktop.DBus', 'org.mpris.MediaPlayer2.spotify', 'org.mpris.MediaPlayer2.firefox.instance_1_50']]);

  const spotify = `({'PlaybackStatus': <'Playing'>, 'Rate': <1.0>, 'Shuffle': <false>, 'Metadata': <{'mpris:trackid': <'/com/spotify/track/abc'>, 'mpris:length': <uint64 215000000>, 'mpris:artUrl': <'https://i.scdn.co/image/ab67616d0000b273abc'>, 'xesam:album': <"Don't Stop: 'Wait' <Now>">, 'xesam:artist': <['Daft Punk', 'Pharrell Williams']>, 'xesam:title': <'Get Lucky \\\\ (Radio Edit)'>, 'xesam:genre': <@as []>}>, 'Position': <int64 61250000>, 'CanPlay': <true>},)`;
  const state = M.parsePlayerState(spotify, { bus: 'org.mpris.MediaPlayer2.spotify', identity: 'Spotify' });
  assert.deepEqual(state, {
    bus: 'org.mpris.MediaPlayer2.spotify',
    app: 'Spotify',
    title: 'Get Lucky \\ (Radio Edit)',
    artist: 'Daft Punk, Pharrell Williams',
    album: "Don't Stop: 'Wait' <Now>",
    artUrl: 'https://i.scdn.co/image/ab67616d0000b273abc',
    playing: true,
    position: 61.25,
    duration: 215,
  });
  assert.deepEqual(M.parseMprisPosition(spotify), { position: 61.25, duration: 215, playing: true });
});

test('parsePlayerBuses keeps real MPRIS2 players and excludes playerctld and Toaster itself', () => {
  const out = "(['org.freedesktop.DBus', 'org.mpris.MediaPlayer2.spotify', 'org.mpris.MediaPlayer2.playerctld', 'org.mpris.MediaPlayer2.chromium.instance1234', 'org.mpris.MediaPlayer2.firefox.instance_1_50', 'org.mpris.MediaPlayer2.bad;rm'],)";
  assert.deepEqual(M.parsePlayerBuses(out, 1234), [
    'org.mpris.MediaPlayer2.spotify',
    'org.mpris.MediaPlayer2.firefox.instance_1_50',
  ]);
  // Identity 'Toaster' is also ignored even if PID didn't match the bus suffix
  const own = "({'PlaybackStatus': <'Playing'>, 'Metadata': <{'xesam:title': <'Demo'>}>},)";
  assert.equal(M.parsePlayerState(own, { bus: 'org.mpris.MediaPlayer2.chromium.instance9999', identity: 'Toaster' }), null);
});

test('pickPlayer prefers playing over paused, music apps over browsers, and keeps the last paused song', () => {
  const firefoxPaused = { bus: 'org.mpris.MediaPlayer2.firefox.instance_1', app: 'Mozilla firefox-esr', title: 'Podcast', artist: 'Host', album: '', playing: false };
  const firefoxPlaying = { ...firefoxPaused, playing: true };
  const spotifyPlaying = { bus: 'org.mpris.MediaPlayer2.spotify', app: 'Spotify', title: 'Levels', artist: 'Avicii', album: 'True', playing: true };
  const spotifyPaused = { ...spotifyPlaying, playing: false };

  assert.equal(M.pickPlayer([firefoxPaused, spotifyPlaying]).app, 'Spotify');
  assert.equal(M.pickPlayer([firefoxPlaying, spotifyPlaying]).app, 'Spotify', 'music app wins over playing browser');
  assert.equal(M.pickPlayer([firefoxPlaying, spotifyPaused]).app, 'Mozilla firefox-esr', 'playing browser wins over paused music app');
  assert.equal(M.pickPlayer([firefoxPaused, spotifyPaused], 'Spotify|Levels').app, 'Spotify', 'paused music app stays selected over paused browser');
  assert.equal(M.pickPlayer([{ bus: 'org.mpris.MediaPlayer2.vlc', app: 'VLC', title: null, playing: false }]), null);
});

test('readCoverFromArtUrl reads valid local files, normalizes Spotify cover URLs, and rejects other remote hosts', () => {
  assert.deepEqual(M.readCoverFromArtUrl('https://i.scdn.co/image/ab67616d1234'), { art: null, cover: 'https://i.scdn.co/image/ab67616d1234' });
  assert.deepEqual(M.readCoverFromArtUrl('https://open.spotify.com/image/ab67616d1234'), { art: null, cover: 'https://i.scdn.co/image/ab67616d1234' });
  assert.deepEqual(M.readCoverFromArtUrl('https://evil.example/cover.jpg'), { art: null, cover: null });
  assert.deepEqual(M.readCoverFromArtUrl('http://127.0.0.1:8080/a.png'), { art: null, cover: null });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toaster-mpris-art-'));
  try {
    const png = path.join(dir, 'cover.png');
    const bytes = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(80, 1)]);
    fs.writeFileSync(png, bytes);
    const res = M.readCoverFromArtUrl(pathToFileURL(png).href);
    assert.equal(res.cover, null);
    assert.ok(res.art?.startsWith('data:image/png;base64,'));

    const textFile = path.join(dir, 'not-an-image.txt');
    fs.writeFileSync(textFile, 'x'.repeat(200));
    assert.deepEqual(M.readCoverFromArtUrl(pathToFileURL(textFile).href), { art: null, cover: null });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('player.cjs on Linux sends MPRIS2 gdbus commands and reads position for the active bus', async () => {
  const sent = [];
  const run = async (file, args) => {
    sent.push([file, ...args]);
    if (args.includes('org.freedesktop.DBus.Properties.GetAll')) {
      return "({'PlaybackStatus': <'Playing'>, 'Position': <int64 42000000>, 'Metadata': <{'mpris:length': <uint64 180000000>}>},)";
    }
    return '()\n';
  };
  let bus = 'org.mpris.MediaPlayer2.spotify';
  const ctl = P.createPlayerControl({ platform: 'linux', run, mprisTarget: () => bus });

  for (const action of P.ACTIONS) assert.deepEqual(await ctl.command('mpris', action), { ok: true });
  assert.deepEqual(sent.map((c) => c[c.length - 1]), [
    'org.mpris.MediaPlayer2.Player.PlayPause',
    'org.mpris.MediaPlayer2.Player.Next',
    'org.mpris.MediaPlayer2.Player.Previous',
  ]);
  assert.deepEqual(await ctl.position('mpris'), { ok: true, position: 42, duration: 180, playing: true });

  // No active player or invalid bus name -> 'off' without spawning anything
  const countBefore = sent.length;
  bus = null;
  assert.deepEqual(await ctl.command('mpris', 'playpause'), { ok: false, why: 'off' });
  assert.deepEqual(await ctl.position('mpris'), { ok: false, why: 'off' });
  bus = 'org.freedesktop.DBus';
  assert.deepEqual(await ctl.command('mpris', 'next'), { ok: false, why: 'off' });
  assert.equal(sent.length, countBefore, 'invalid bus never spawns gdbus');
});
