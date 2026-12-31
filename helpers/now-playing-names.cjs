// The names a browser gives a song, tidied before the page sees them (main.js sendNowPlaying). A music app (Spotify, Music,
// Tidal...) gives the song's title and its artist; a browser tab playing YouTube gives the video's title and its CHANNEL,
// which is the artist only some of the time, so the song line read x = x.Avicii("Avicii - Levels (Lyric Video)"),
// x = x.TheWeekndVEVO("The Weeknd - Blinding Lights"), x = x.TheWeekndTopic("Blinding Lights") and, for the same song
// from Spotify and from YouTube, two different keys in the song memory (renderer/song-memory.js keyOf).
// What is done, and only for an app that is not a music app (the same list as helpers/nowplaying.ps1):
//   - a channel "X - Topic" (YouTube's own channel for a song it made from a label's upload) is X, and "XVEVO" is X;
//   - the video's own labels, "(Official Video)", "[Official Music Video]", "(Lyric Video)", "(Audio)", "[HD]", "[4K]" ..., are cut
//     from the title (they say what kind of upload it is, not which song);
//   - a title that begins with the artist, "Artist - Song" (or with a dash of another kind), is the song alone when the channel
//     is that artist: the artist stays, the title is what follows.
// What is not done: guessing an artist from a title when the channel is someone else (a label's channel, "Monstercat",
// with "Rezz - Hypnotize"), or when there's no channel at all. That is a choice about what is shown (see the audit,
// backlog/audio-sources-audit-2026-12-08.md), not a clear fix.
const MUSIC_APP = /spotify|music|itunes|tidal|deezer|qobuz|foobar|musicbee|winamp|aimp|soundcloud|pandora|rhythmbox|strawberry|clementine|elisa|lollypop|amberol|audacious|deadbeef|cmus|mpd|cantata|quodlibet|tauon|feishin|supersonic|g4music|gapless|harmonoid|cider|plexamp|ncspot|spotifyd|spotify_player/i;

// "(Official Video)" and its kin, as a whole parenthesised or bracketed group
const LABEL = /\s*[(\[]\s*(?:official\s+(?:music\s+)?(?:video|audio|lyric\s+video|visuali[sz]er|hd\s+video)|official|lyrics?(?:\s+video)?|with\s+lyrics|lyric\s+video|music\s+video|audio|visuali[sz]er|video|hd|hq|4k|uhd|1080p|720p|full\s+(?:song|version|album))\s*[)\]]/giu;
const SPLIT = /\s+[-–—]\s+/u;
const key = (x) => String(x || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

function tidyArtist(artist) {
  let a = String(artist || '').replace(/\s+/g, ' ').trim();
  a = a.replace(/\s+-\s+Topic$/i, '');
  const vevo = /^(.{2,}?)\s*VEVO$/i.exec(a);
  return vevo ? vevo[1].trim() : a;
}

function tidyNames(title, artist) {
  const t0 = String(title || '').replace(/\s+/g, ' ').trim();
  let t = t0.replace(LABEL, '').replace(/\s+/g, ' ').trim() || t0;
  let a = tidyArtist(artist);
  const at = t.search(SPLIT);
  if (at > 0 && a) {
    const left = t.slice(0, at).replace(/^["'“]+|["'”]+$/g, ''), right = t.slice(at).replace(SPLIT, '').trim();
    const l = key(left), c = key(a);
    // (the channel is the artist: "Avicii" and "Avicii - Levels", or "Daft Punk Official" and "Daft Punk - Around The World")
    if (right && l.length >= 3 && c.length >= 3 && (l === c || c.startsWith(l) || l.startsWith(c))) { a = left.trim(); t = right; }
  }
  return { title: t, artist: a };
}

// A reading from the now-playing helper, { title, artist, app, playing, art }, with the names tidied; anything else as it came.
function tidyNowPlaying(reading) {
  if (!reading || typeof reading.title !== 'string' || !reading.title.trim() || MUSIC_APP.test(String(reading.app || ''))) return reading;
  const { title, artist } = tidyNames(reading.title, reading.artist);
  return { ...reading, title, artist: artist || reading.artist };
}

module.exports = { tidyNowPlaying, tidyNames, tidyArtist, MUSIC_APP };
