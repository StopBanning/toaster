// The YouTube player window (issue 22: paste a YouTube link). Toaster plays the video in YouTube's own embedded player, in a window of its own, and
// listens to what that player plays; it never pulls the sound out of YouTube, saves it or downloads it (YouTube's developer policies forbid that).
// How it listens: the page's getDisplayMedia is answered with that window's frame for sound and for picture (Electron's setDisplayMediaRequestHandler;
// the page stops the picture track and keeps the sound), with the local echo on so the video is heard as it plays. The test of Dec 10 (Mac, Electron 44.7):
// level yes; error 153 from file:// without a Referer, none with one (a page of ours, https://toaster.locust.lol/, named in the request); audio alone
// without a video frame is refused ("Video was requested, but no video stream was provided").
const path = require('node:path');
const { tidyNames } = require('./now-playing-names.cjs');

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const REFERER = 'https://toaster.locust.lol/'; // (Toaster's own site: the page that says which page is playing the embed)
const START_WAIT = 25 * 1000; // (a video that has not started playing by then: a page to answer, or one that cannot play here)

const isVideoId = (id) => typeof id === 'string' && VIDEO_ID.test(id);

// What main.js's setDisplayMediaRequestHandler answers: the player's frame for sound and picture when a YouTube link asked for it (armed: once),
// otherwise the machine's loopback as before (macOS & Linux: sound alone; Windows: on a screen source).
function captureAnswer({ armed, frame, mac, linux, screen }) {
  if (armed && frame) return { video: frame, audio: frame, enableLocalEcho: true };
  if (mac || linux) return { audio: 'loopback' };
  return { video: screen, audio: 'loopback' };
}

// A page in the player that is not the video: YouTube's cookie and consent page, or Google's "unusual traffic" page
function pageProblem(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (/^consent\./.test(u.hostname)) return 'consent';
  if (/(^|\.)google\.[a-z.]+$/.test(u.hostname) && /^\/(sorry|ServiceLogin|signin)/i.test(u.pathname)) return 'consent';
  return null;
}

// YouTube's oEmbed answer for a video (a title and its channel, with no key): the song and the artist the code's first line names, tidied as a
// browser tab's names are (helpers/now-playing-names.cjs). null when it cannot be read: the video still plays, nameless.
function parseOembed(json) {
  if (!json || typeof json.title !== 'string' || !json.title.trim()) return null;
  const { title, artist } = tidyNames(json.title, json.author_name);
  return { title, artist, channel: String(json.author_name || '') };
}
async function fetchOembed(id, fetch, timeout = 8000) {
  const link = `https://www.youtube.com/watch?v=${id}`;
  const res = await fetch(`https://www.youtube.com/oembed?${new URLSearchParams({ url: link, format: 'json' })}`, { signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`oEmbed ${res.status}`);
  return parseOembed(await res.json());
}

// The window. deps: { BrowserWindow, session, net, ipcMain, root, send(event), parent() }. One player at a time.
function createYoutubePlayer({ BrowserWindow, session, net, ipcMain, root, send, parent }) {
  let win = null, armed = false, armTimer = null, startTimer = null, watch = null, id = null, played = false;

  const say = (event) => { try { send(event); } catch { /* the page is gone */ } };
  const stopTimers = () => { clearTimeout(armTimer); clearTimeout(startTimer); clearInterval(watch); armTimer = startTimer = watch = null; };

  // Requests the player window makes to YouTube name Toaster's site as the page playing the embed (file:// sends no Referer, and YouTube answers that with
  // error 153); nothing else in the app is touched: only the player window's own requests to youtube.com
  const own = (details) => !!win && !win.isDestroyed() && details.webContentsId === win.webContents.id;
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube.com/*', 'https://www.youtube-nocookie.com/*'] }, (details, cb) => {
    const headers = { ...details.requestHeaders };
    if (own(details) && !headers.Referer && !headers.referer) headers.Referer = REFERER;
    cb({ requestHeaders: headers });
  });

  ipcMain.on('youtube:report', (e, msg) => {
    if (!win || win.isDestroyed() || e.sender !== win.webContents || !msg || typeof msg !== 'object') return;
    if (msg.kind === 'state') {
      if (msg.state === 1) { played = true; clearTimeout(startTimer); }
      say({ kind: 'state', state: msg.state, ad: !!msg.ad });
    } else if (msg.kind === 'error') { clearTimeout(startTimer); say({ kind: 'error', code: String(msg.code) }); }
  });

  function close() {
    stopTimers();
    armed = false;
    const w = win;
    win = null;
    if (w && !w.isDestroyed()) { w.removeAllListeners('closed'); w.destroy(); }
  }

  async function open(videoId, start = 0) {
    if (!isVideoId(videoId)) throw new Error("That isn't a YouTube video.");
    close();
    id = videoId; played = false;
    const startAt = Number.isFinite(start) && start > 0 ? Math.floor(start) : 0;
    win = new BrowserWindow({
      width: 520, height: 330, minWidth: 320, minHeight: 200, title: 'YouTube', autoHideMenuBar: true, show: false, backgroundColor: '#000000', parent: parent?.() || undefined,
      webPreferences: { preload: path.join(__dirname, 'youtube-preload.cjs'), contextIsolation: true, autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false },
    });
    const w = win;
    w.setMenuBarVisibility(false);
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (ev) => ev.preventDefault());
    w.once('ready-to-show', () => w.show());
    w.on('closed', () => { if (win === w) { win = null; stopTimers(); armed = false; say({ kind: 'closed' }); } });
    await w.loadFile(path.join(root, 'renderer', 'youtube-player.html'), { query: { id: videoId, start: String(startAt) } });
    // A page to answer (cookies, region): the player's frame goes to one of Google's own pages
    watch = setInterval(() => {
      if (!win || win.isDestroyed()) return;
      for (const f of win.webContents.mainFrame.frames) { const p = pageProblem(f.url); if (p) say({ kind: 'page', problem: p }); }
    }, 1500);
    startTimer = setTimeout(() => { if (!played) say({ kind: 'error', code: 'timeout' }); }, START_WAIT);
    // The title and the channel, in the background: the song's name for the code's first line
    fetchOembed(videoId, net.fetch.bind(net)).then((song) => { if (song && id === videoId && win === w) say({ kind: 'named', song }); }).catch(() => {});
    armed = true;
    clearTimeout(armTimer);
    armTimer = setTimeout(() => { armed = false; }, 20000); // (the page asks for the capture right away; an arming nobody used is let go)
    return true;
  }

  return {
    open, close,
    // for the display-media handler: the answer's frame, once (a later request for the system's audio is never answered with this window)
    take() {
      const frame = armed && win && !win.isDestroyed() ? win.webContents.mainFrame : null;
      armed = false;
      return frame;
    },
    get isOpen() { return !!win; },
  };
}

module.exports = { isVideoId, captureAnswer, pageProblem, parseOembed, fetchOembed, createYoutubePlayer, REFERER, START_WAIT };
