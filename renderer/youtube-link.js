// A YouTube link pasted into the start sheet's box or the finder (issue 22: "right now to use a youtube song you play it in another chrome tab and share
// that tab with system audio; a box where you just paste the link would be way easier"). Plain functions, no page: the link's video out of what was
// pasted, and the words for each way the player can fail. Toaster takes nothing from YouTube but what its own player plays: the page listens to the
// video playing in the embedded player (main.js, helpers/youtube-player.cjs) and never pulls the sound out, saves it or downloads anything.

const ID = /^[A-Za-z0-9_-]{11}$/;
// youtube.com and its mobile and music faces, the privacy-enhanced embed host, and the short link
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com', 'youtu.be']);
export const NOT_A_LINK = "That isn't a YouTube video link: paste one from the address bar or the Share button (youtube.com/watch?v=..., youtu.be/..., a Short or a YouTube Music song).";
export const PLAYLIST_PAGE = "That's a playlist's page, not a video: open one video from it and paste that link.";

// "1h2m3s", "2m30s", "90s", "90": seconds, or 0
export function seconds(text) {
  const s = String(text || '').trim().toLowerCase();
  if (/^\d+$/.test(s)) return +s;
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(s);
  return m && (m[1] || m[2] || m[3]) ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
}

// What was pasted -> { id, start, kind } for a video, or { error } in words, or null for text that isn't a YouTube address at all (so a finder can
// stay quiet while someone is typing a command). A watch link that carries a playlist (&list=) is that one video: the playlist is dropped.
export function parseYoutubeLink(text) {
  const raw = typeof text === 'string' ? text.trim() : '';
  if (!raw || /\s/.test(raw) || raw.length > 400) return null;
  let url;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { return null; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const host = url.hostname.replace(/\.$/, '').toLowerCase();
  if (!HOSTS.has(host)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  const start = seconds(url.searchParams.get('t') || url.searchParams.get('start') || new URLSearchParams(url.hash.replace(/^#/, '')).get('t'));
  const found = (id, kind) => (ID.test(id || '') ? { id, start, kind, fromList: url.searchParams.has('list') } : { error: NOT_A_LINK });
  if (host === 'youtu.be') return found(parts[0], 'short link');
  if (parts[0] === 'watch') {
    const v = url.searchParams.get('v');
    if (v) return found(v, host === 'music.youtube.com' ? 'music' : 'watch');
    return url.searchParams.has('list') ? { error: PLAYLIST_PAGE } : { error: NOT_A_LINK };
  }
  if (['shorts', 'embed', 'live', 'v'].includes(parts[0])) return found(parts[1], parts[0] === 'shorts' ? 'short' : parts[0]);
  if (parts[0] === 'playlist') return { error: PLAYLIST_PAGE };
  return { error: NOT_A_LINK };
}

// The page that plays it: YouTube's embed, which says what went wrong through the player API (the wrapper page, youtube-player.js, listens).
export function embedUrl(id, start = 0) {
  const q = new URLSearchParams({ autoplay: '1', rel: '0', playsinline: '1', enablejsapi: '1', fs: '0', ...(start > 0 ? { start: String(Math.floor(start)) } : {}) });
  return `https://www.youtube.com/embed/${id}?${q}`;
}

// What to tell a listener for each way the player fails: the player API's error codes (2 bad id, 5 its own trouble, 100 gone or private, 101 and 150 the
// owner does not allow other apps to play it, 150 is also a region or an age check), the 153 YouTube gives a player that cannot say who embeds it, and the
// states the player window shows (a cookie or region page to answer, an ad first). { text, kind } kind: 'error' stops; 'info' is said and it goes on.
export function youtubeProblem(code) {
  switch (String(code)) {
    case '2': return { kind: 'error', text: "YouTube says that link isn't a video it can play. Check the address, or paste another." };
    case '5': return { kind: 'error', text: "YouTube's player ran into a problem with this video. Try again, or play it in a browser tab and share that tab's sound (the system audio button)." };
    case '100': return { kind: 'error', text: 'That video has been removed or made private.' };
    case '101': case '150': return { kind: 'error', text: "YouTube won't play this video here: its owner doesn't let other apps play it, or it isn't available in your region, or needs an age check, or it no longer exists. Play it in a browser tab and share that tab's sound instead: the system audio button." };
    case '153': return { kind: 'error', text: "YouTube refused to start its player here (error 153: it wants to know which page is playing it). Try again; if it keeps happening, play the video in a browser tab and share that tab's sound (the system audio button)." };
    case 'consent': return { kind: 'info', text: "YouTube is asking something before it plays (cookies, your region or your age): answer it in the YouTube window, and the video will start." };
    case 'ad': return { kind: 'info', text: "An ad is playing first, and Toaster hears it as it hears the video. Skip it in the YouTube window when YouTube lets you." };
    case 'timeout': return { kind: 'error', text: "The video didn't start. YouTube may be asking something in its window, or the video can't be played here: look at the YouTube window, or play it in a browser tab and share that tab's sound (the system audio button)." };
    case 'closed': return { kind: 'error', text: 'The YouTube window was closed. Paste the link again to play it.' };
    default: return { kind: 'error', text: `YouTube's player stopped with an error (${code}). Try again, or play it in a browser tab and share that tab's sound (the system audio button).` };
  }
}

// A finder row for a pasted link (renderer/palette.js linkRow): "play this YouTube video", or the reason it can't be; null for anything else.
export function youtubeRow(text, play, say) {
  const link = parseYoutubeLink(text);
  if (!link) return null;
  if (link.error) return { id: 'youtube:bad', name: 'a YouTube link: ' + link.error, key: '', run: () => say(link.error) };
  return { id: 'youtube:play', name: `play this YouTube video (${link.id})`, key: '', run: () => play(text) };
}
