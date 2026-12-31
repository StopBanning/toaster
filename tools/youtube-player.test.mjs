// The YouTube player window's main-side pieces (helpers/youtube-player.cjs), with no YouTube and no Electron: what main.js's display-media handler answers
// (the player's frame for sound and picture when a link asked for it, once; otherwise the machine's loopback as before), the Referer only for the player's
// own requests, the player's reports only from its own window, the title and channel tidied, and the pages that are not the video.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { captureAnswer, pageProblem, parseOembed, fetchOembed, createYoutubePlayer, isVideoId, REFERER } = createRequire(import.meta.url)('../helpers/youtube-player.cjs');

const ID = 'RoyhRUKyBXo';

test('the handler\'s choice of frame: a link\'s player gets sound AND picture from its frame, with the local echo on; otherwise the loopback, as before', () => {
  const frame = { frameId: 'player-frame' };
  const a = captureAnswer({ armed: true, frame, mac: true });
  assert.equal(a.audio, frame, 'the sound is the player\'s');
  assert.equal(a.video, frame, 'and so is the picture: an audio-only answer is refused ("Video was requested, but no video stream was provided")');
  assert.equal(a.enableLocalEcho, true, 'heard as it plays');
  assert.deepEqual(captureAnswer({ armed: true, frame, mac: false, screen: 'S' }), { video: frame, audio: frame, enableLocalEcho: true }, 'the same on Windows');
  assert.deepEqual(captureAnswer({ mac: true }), { audio: 'loopback' });
  assert.deepEqual(captureAnswer({ linux: true }), { audio: 'loopback' });
  assert.deepEqual(captureAnswer({ mac: false, screen: 'S' }), { video: 'S', audio: 'loopback' });
  assert.deepEqual(captureAnswer({ armed: true, frame: null, mac: true }), { audio: 'loopback' }, 'armed with no window: the system audio, never nothing');
  assert.deepEqual(captureAnswer({ armed: false, frame, mac: true }), { audio: 'loopback' }, 'not asked for by a link: the frame is not given away');
});

test('video ids', () => {
  assert.ok(isVideoId(ID));
  for (const bad of ['', 'short', ID + 'x', 'a b c d e f g', '../../etc/pw', null, 42, undefined]) assert.equal(isVideoId(bad), false, String(bad));
});

test('a page in the player that is not the video: the cookie and consent page, Google\'s sign-in and "unusual traffic" pages', () => {
  assert.equal(pageProblem('https://consent.youtube.com/m?continue=https://www.youtube.com/embed/x'), 'consent');
  assert.equal(pageProblem('https://consent.google.com/ml'), 'consent');
  assert.equal(pageProblem('https://www.google.com/sorry/index?continue=x'), 'consent');
  assert.equal(pageProblem('https://accounts.google.com/ServiceLogin?x'), 'consent');
  assert.equal(pageProblem('https://www.youtube.com/embed/' + ID), null);
  assert.equal(pageProblem('about:blank'), null);
  assert.equal(pageProblem('not a url'), null);
});

test('the title and the channel from oEmbed are tidied as a browser tab\'s names are; nothing readable is null', async () => {
  assert.deepEqual(parseOembed({ title: 'Avicii - Levels (Official Video)', author_name: 'AviciiVEVO' }), { title: 'Levels', artist: 'Avicii', channel: 'AviciiVEVO' });
  assert.deepEqual(parseOembed({ title: 'Astronauts Armstrong and Aldrin Arrive on the Moon', author_name: 'Learn With NASA' }), { title: 'Astronauts Armstrong and Aldrin Arrive on the Moon', artist: 'Learn With NASA', channel: 'Learn With NASA' });
  assert.equal(parseOembed({}), null);
  assert.equal(parseOembed({ title: '   ' }), null);
  assert.equal(parseOembed(null), null);
  const asked = [];
  const fetch = async (url) => { asked.push(url); return { ok: true, json: async () => ({ title: 'Song', author_name: 'Band' }) }; };
  assert.deepEqual(await fetchOembed(ID, fetch), { title: 'Song', artist: 'Band', channel: 'Band' });
  assert.equal(asked.length, 1);
  const u = new URL(asked[0]);
  assert.equal(u.origin + u.pathname, 'https://www.youtube.com/oembed', 'only YouTube\'s own title service');
  assert.equal(u.searchParams.get('url'), `https://www.youtube.com/watch?v=${ID}`);
  await assert.rejects(fetchOembed(ID, async () => ({ ok: false, status: 401 })), /401/);
});

// ---- the window, with fakes
function fakes() {
  const log = { windows: [], sent: [], headerCb: null, ipc: {}, fetched: [] };
  class Win {
    constructor(opts) { this.opts = opts; this.destroyed = false; this.handlers = {}; this.webContents = { id: 100 + log.windows.length, mainFrame: { frames: [], id: 'frame-' + log.windows.length }, setWindowOpenHandler() {}, on() {} }; log.windows.push(this); }
    setMenuBarVisibility() {}
    once(ev, fn) { this.handlers[ev] = fn; }
    on(ev, fn) { this.handlers[ev] = fn; }
    removeAllListeners(ev) { delete this.handlers[ev]; }
    async loadFile(file, o) { this.loaded = { file, query: o?.query }; }
    show() {}
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; }
  }
  const session = { defaultSession: { webRequest: { onBeforeSendHeaders: (_f, cb) => { log.headerCb = cb; } } } };
  const ipcMain = { on: (ch, fn) => { log.ipc[ch] = fn; } };
  const net = { fetch: async (url) => { log.fetched.push(url); return { ok: true, json: async () => ({ title: 'Moon', author_name: 'NASA' }) }; } };
  const player = createYoutubePlayer({ BrowserWindow: Win, session, net, ipcMain, root: '/app', send: (e) => log.sent.push(e), parent: () => null });
  return { player, log };
}

test('opening a link makes one player window, loads the app\'s own page with the id and start, and arms the capture for ONE request', async () => {
  const { player, log } = fakes();
  assert.equal(player.take(), null, 'nothing armed before a link');
  assert.equal(await player.open(ID, 90), true);
  assert.equal(log.windows.length, 1);
  assert.match(log.windows[0].loaded.file, /renderer[\\/]youtube-player\.html$/);
  assert.deepEqual(log.windows[0].loaded.query, { id: ID, start: '90' });
  assert.equal(log.windows[0].opts.webPreferences.contextIsolation, true);
  assert.equal(log.windows[0].opts.webPreferences.autoplayPolicy, 'no-user-gesture-required');
  const frame = player.take();
  assert.equal(frame, log.windows[0].webContents.mainFrame, 'the answer is that window\'s frame');
  assert.equal(player.take(), null, 'used once: a later request for the system audio is never answered with this window');
  player.close();
});

test('a second link replaces the first window; a bad id opens nothing', async () => {
  const { player, log } = fakes();
  await player.open(ID);
  await player.open('abcdefghijk');
  assert.equal(log.windows.length, 2);
  assert.equal(log.windows[0].destroyed, true);
  assert.equal(player.take(), log.windows[1].webContents.mainFrame);
  await assert.rejects(player.open('../x'), /isn't a YouTube video/);
  await assert.rejects(player.open('short'), /isn't a YouTube video/);
  assert.equal(log.windows.length, 2);
  player.close();
});

test('the Referer is added to the player window\'s own requests to YouTube only, and never over one already there', async () => {
  const { player, log } = fakes();
  await player.open(ID);
  const own = log.windows[0].webContents.id;
  const run = (details) => { let out; log.headerCb(details, (r) => { out = r.requestHeaders; }); return out; };
  assert.equal(run({ webContentsId: own, requestHeaders: {} }).Referer, REFERER);
  assert.match(REFERER, /^https:\/\/toaster\.locust\.lol\/$/);
  assert.equal(run({ webContentsId: 1, requestHeaders: {} }).Referer, undefined, 'another window of the app: untouched');
  assert.equal(run({ webContentsId: own, requestHeaders: { Referer: 'https://x.example/' } }).Referer, 'https://x.example/');
  player.close();
  assert.equal(run({ webContentsId: own, requestHeaders: {} }).Referer, undefined, 'a closed player: nothing');
});

test('the player\'s reports reach the app only from the player\'s own window, as state, error, and the video\'s name', async () => {
  const { player, log } = fakes();
  await player.open(ID);
  await new Promise((r) => setImmediate(r)); // (the title, fetched in the background)
  assert.deepEqual(log.sent.find((e) => e.kind === 'named'), { kind: 'named', song: { title: 'Moon', artist: 'NASA', channel: 'NASA' } });
  assert.equal(log.fetched.length, 1);
  const mine = { sender: log.windows[0].webContents }, other = { sender: { id: 5 } };
  log.ipc['youtube:report'](other, { kind: 'error', code: 101 });
  assert.equal(log.sent.some((e) => e.kind === 'error'), false, 'from another page: ignored');
  log.ipc['youtube:report'](mine, { kind: 'state', state: 1, ad: true });
  log.ipc['youtube:report'](mine, { kind: 'error', code: 153 });
  log.ipc['youtube:report'](mine, 'junk');
  log.ipc['youtube:report'](mine, null);
  assert.deepEqual(log.sent.filter((e) => e.kind === 'state'), [{ kind: 'state', state: 1, ad: true }]);
  assert.deepEqual(log.sent.filter((e) => e.kind === 'error'), [{ kind: 'error', code: '153' }]);
  player.close();
});

test('the user closing the player window says so; closing it from the app does not', async () => {
  const { player, log } = fakes();
  await player.open(ID);
  log.windows[0].handlers.closed();
  assert.deepEqual(log.sent.filter((e) => e.kind === 'closed'), [{ kind: 'closed' }]);
  assert.equal(player.take(), null, 'nothing armed once it is gone');
  await player.open(ID);
  const before = log.sent.length;
  player.close();
  assert.equal(log.sent.length, before, 'the app\'s own close is silent');
});

test('a video that never starts says so after the wait (the player window may be asking something, or the video cannot play here)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, log } = fakes();
  await player.open(ID);
  t.mock.timers.tick(25 * 1000 + 10);
  assert.deepEqual(log.sent.filter((e) => e.kind === 'error'), [{ kind: 'error', code: 'timeout' }]);
  player.close();
});

test('and one that plays does not', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, log } = fakes();
  await player.open(ID);
  log.ipc['youtube:report']({ sender: log.windows[0].webContents }, { kind: 'state', state: 1 });
  t.mock.timers.tick(60 * 1000);
  assert.equal(log.sent.some((e) => e.kind === 'error'), false);
  player.close();
});

test('the page the player is on is watched: a consent page is reported', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, log } = fakes();
  await player.open(ID);
  log.windows[0].webContents.mainFrame.frames = [{ url: 'https://consent.youtube.com/m?x=1' }];
  t.mock.timers.tick(1600);
  assert.ok(log.sent.some((e) => e.kind === 'page' && e.problem === 'consent'));
  player.close();
});
