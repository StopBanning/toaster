// The page in the YouTube window: the embed, and a listener for what its player says through the player API's messages (a state: 1 playing, 3 buffering...;
// an error: 2, 5, 100, 101, 150, 153), passed to the app through the one function the window's preload gives it (helpers/youtube-preload.cjs).
import { embedUrl } from './youtube-link.js';

const q = new URLSearchParams(location.search), id = q.get('id') || '', start = +q.get('start') || 0;
const frame = document.getElementById('yt');
const report = (msg) => { try { window.ytReport?.(msg); } catch { /* no app to tell */ } };
let heard = false, shownId = '', last = null;

frame.src = embedUrl(id, start);
const talk = (obj) => { try { frame.contentWindow?.postMessage(JSON.stringify(obj), 'https://www.youtube.com'); } catch { /* not there yet */ } };
// The player starts sending its state once it has been told someone is listening
const hello = () => talk({ event: 'listening', id: 1, channel: 'widget' });
frame.addEventListener('load', hello);
const again = setInterval(() => { if (heard) clearInterval(again); else hello(); }, 500);
setTimeout(() => clearInterval(again), 30000);

addEventListener('message', (e) => {
  if (e.origin !== 'https://www.youtube.com' || e.source !== frame.contentWindow) return;
  let d;
  try { d = JSON.parse(e.data); } catch { return; }
  heard = true;
  const info = d.info;
  if (d.event === 'onError') report({ kind: 'error', code: info });
  else if (d.event === 'onStateChange' && typeof info === 'number') { last = info; report({ kind: 'state', state: info, ad: !!shownId && shownId !== id }); }
  else if ((d.event === 'infoDelivery' || d.event === 'initialDelivery') && info && typeof info === 'object') {
    if (info.videoData?.video_id) shownId = info.videoData.video_id;
    if (typeof info.playerState === 'number' && info.playerState !== last) { last = info.playerState; report({ kind: 'state', state: info.playerState, ad: !!shownId && shownId !== id }); }
  }
});
