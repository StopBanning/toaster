// Linux MPRIS2 over D-Bus (shared by helpers/linux/nowplaying.cjs and helpers/player.cjs):
// discovers active media players on the session bus via `gdbus`, parses their GVariant replies
// without external dependencies, scores which player is most likely playing music (mirroring
// helpers/nowplaying.ps1), reads local file:// cover art (or validates Spotify i.scdn.co cover
// URLs for main.js), and builds gdbus commands for transport and playback position.
'use strict';

const fs = require('node:fs');
const { execFile } = require('node:child_process');
const { fileURLToPath } = require('node:url');

const GDBUS = 'gdbus';
const MPRIS_PREFIX = 'org.mpris.MediaPlayer2.';
const MPRIS_PATH = '/org/mpris/MediaPlayer2';
const MPRIS_BUS = /^org\.mpris\.MediaPlayer2\.[A-Za-z0-9_.-]+$/;
const MPRIS_VERBS = { playpause: 'PlayPause', next: 'Next', previous: 'Previous' };
const SPOTIFY_COVER = /^https:\/\/(?:i\.scdn\.co|open\.spotify\.com)\/image\/([A-Za-z0-9]+)$/;
const MUSIC_APPS = /spotify|music|itunes|tidal|deezer|qobuz|foobar|musicbee|winamp|aimp|soundcloud|pandora|rhythmbox|strawberry|clementine|elisa|lollypop|amberol|audacious|deadbeef|cmus|mpd|cantata|quodlibet|tauon|feishin|supersonic|g4music|gapless|harmonoid|cider|plexamp|ncspot|spotifyd|spotify_player|yarock|sayonara|pragha|banshee|amarok/i;
const SONG_TITLE = /official (music )?(video|audio)|lyric|visuali[sz]er|\((audio|official)\)|\bft\.|\bfeat\./i;

const isMprisBus = (bus) => typeof bus === 'string' && bus.length <= 255 && MPRIS_BUS.test(bus);

// ---------------------------------------------------------------- GVariant text parser
// Parses the GVariant text format `gdbus call` prints: tuples (...), arrays [...], dicts {'k': v},
// variants <v>, quoted strings ('...' or "..."), type annotations (@as, uint64, int64, objectpath,
// signature, byte, double, handle...), booleans, and numbers.
function parseGVariant(input) {
  const s = String(input || '');
  let i = 0;

  const skipWs = () => {
    while (i < s.length && /\s/.test(s[i])) i++;
  };

  function skipTypeAnnotation() {
    skipWs();
    if (s[i] === '@') {
      // @as, @a{sv}, @a(ss), etc. — ends at whitespace
      while (i < s.length && !/\s/.test(s[i])) i++;
      skipWs();
      return;
    }
    const m = /^(?:boolean|byte|int16|uint16|int32|uint32|int64|uint64|handle|double|string|objectpath|signature)(?=\s)/.exec(s.slice(i));
    if (m) {
      i += m[0].length;
      skipWs();
    }
  }

  function parseString() {
    const quote = s[i++];
    let out = '';
    while (i < s.length) {
      const ch = s[i++];
      if (ch === quote) return out;
      if (ch === '\\' && i < s.length) {
        const esc = s[i++];
        if (esc === 'n') out += '\n';
        else if (esc === 'r') out += '\r';
        else if (esc === 't') out += '\t';
        else if (esc === 'b') out += '\b';
        else if (esc === 'f') out += '\f';
        else if (esc === 'v') out += '\v';
        else if (esc === 'a') out += '\x07';
        else if (esc === 'u' && /^[0-9a-fA-F]{4}/.test(s.slice(i, i + 4))) {
          out += String.fromCharCode(parseInt(s.slice(i, i + 4), 16));
          i += 4;
        } else if (esc === 'U' && /^[0-9a-fA-F]{8}/.test(s.slice(i, i + 8))) {
          const cp = parseInt(s.slice(i, i + 8), 16);
          if (cp <= 0x10ffff) out += String.fromCodePoint(cp);
          i += 8;
        } else if (esc === 'x' && /^[0-9a-fA-F]{2}/.test(s.slice(i, i + 2))) {
          out += String.fromCharCode(parseInt(s.slice(i, i + 2), 16));
          i += 2;
        } else if (/[0-7]/.test(esc)) {
          let oct = esc;
          while (oct.length < 3 && i < s.length && /[0-7]/.test(s[i])) oct += s[i++];
          out += String.fromCharCode(parseInt(oct, 8));
        } else {
          out += esc;
        }
      } else {
        out += ch;
      }
    }
    return out;
  }

  function parseValue() {
    skipTypeAnnotation();
    if (i >= s.length) return undefined;
    const ch = s[i];
    if (ch === '<') {
      i++;
      const v = parseValue();
      skipWs();
      if (s[i] === '>') i++;
      return v;
    }
    if (ch === "'" || ch === '"') return parseString();
    if (ch === '[') {
      i++;
      const arr = [];
      skipWs();
      while (i < s.length && s[i] !== ']') {
        arr.push(parseValue());
        skipWs();
        if (s[i] === ',') { i++; skipWs(); } else break;
      }
      if (s[i] === ']') i++;
      return arr;
    }
    if (ch === '(') {
      i++;
      const tuple = [];
      skipWs();
      while (i < s.length && s[i] !== ')') {
        tuple.push(parseValue());
        skipWs();
        if (s[i] === ',') { i++; skipWs(); } else break;
      }
      if (s[i] === ')') i++;
      return tuple;
    }
    if (ch === '{') {
      i++;
      const obj = Object.create(null);
      skipWs();
      while (i < s.length && s[i] !== '}') {
        const key = parseValue();
        skipWs();
        if (s[i] === ':') { i++; skipWs(); }
        const val = parseValue();
        if (key !== undefined) obj[String(key)] = val;
        skipWs();
        if (s[i] === ',') { i++; skipWs(); } else break;
      }
      if (s[i] === '}') i++;
      return obj;
    }
    // Maybe types: `just <val>` or `nothing`
    if (s.startsWith('just', i) && /\s/.test(s[i + 4] || '')) {
      i += 4;
      return parseValue();
    }
    if (s.startsWith('nothing', i) && !/[A-Za-z0-9_]/.test(s[i + 7] || '')) {
      i += 7;
      return null;
    }
    if (s.startsWith('true', i) && !/[A-Za-z0-9_]/.test(s[i + 4] || '')) {
      i += 4;
      return true;
    }
    if (s.startsWith('false', i) && !/[A-Za-z0-9_]/.test(s[i + 5] || '')) {
      i += 5;
      return false;
    }
    const num = /^[+-]?(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|inf|nan)/i.exec(s.slice(i));
    if (num) {
      i += num[0].length;
      const raw = num[0].toLowerCase();
      if (raw === 'inf' || raw === '+inf') return Infinity;
      if (raw === '-inf') return -Infinity;
      if (raw === 'nan' || raw === '+nan' || raw === '-nan') return NaN;
      return Number(num[0]);
    }
    // Fallback: consume unknown token so the parser can never loop forever.
    const start = i;
    while (i < s.length && !/[\s,\]\)\}>:]/.test(s[i])) i++;
    return s.slice(start, i);
  }

  return parseValue();
}

// ---------------------------------------------------------------- command builders & runners

function listNamesArgs() {
  return ['call', '--session', '--dest', 'org.freedesktop.DBus', '--object-path', '/org/freedesktop/DBus', '--method', 'org.freedesktop.DBus.ListNames'];
}

function getAllPlayerArgs(bus) {
  return ['call', '--session', '--dest', bus, '--object-path', MPRIS_PATH, '--method', 'org.freedesktop.DBus.Properties.GetAll', 'org.mpris.MediaPlayer2.Player'];
}

function getIdentityArgs(bus) {
  return ['call', '--session', '--dest', bus, '--object-path', MPRIS_PATH, '--method', 'org.freedesktop.DBus.Properties.Get', 'org.mpris.MediaPlayer2', 'Identity'];
}

function commandArgs(bus, action) {
  if (!isMprisBus(bus) || !Object.hasOwn(MPRIS_VERBS, action)) return null;
  return ['call', '--session', '--dest', bus, '--object-path', MPRIS_PATH, '--method', `org.mpris.MediaPlayer2.Player.${MPRIS_VERBS[action]}`];
}

function runGdbus(args, timeout = 3000) {
  return new Promise((resolve, reject) => {
    execFile(GDBUS, args, { timeout, maxBuffer: 1 << 18 }, (err, stdout, stderr) => {
      if (err) { err.stderr = String(stderr || ''); reject(err); }
      else resolve(String(stdout || ''));
    });
  });
}

// ---------------------------------------------------------------- parsing & selection

// Bus names on the session bus that are MPRIS2 media players, excluding playerctld (a proxy
// meta-player that duplicates real players) and Toaster's own Chromium/Electron instance.
function parsePlayerBuses(listOutput, ownPid = null) {
  const parsed = parseGVariant(listOutput);
  const names = Array.isArray(parsed?.[0]) ? parsed[0] : Array.isArray(parsed) ? parsed : [];
  const pidRe = ownPid ? new RegExp(`\\.instance[_.]?${String(ownPid).replace(/\D/g, '')}$`) : null;
  return names.filter((n) => {
    if (!isMprisBus(n)) return false;
    if (n === 'org.mpris.MediaPlayer2.playerctld') return false;
    if (pidRe && pidRe.test(n)) return false;
    return true;
  });
}

function fallbackAppName(bus) {
  const tail = String(bus || '').slice(MPRIS_PREFIX.length).replace(/\.instance.*$/i, '');
  if (!tail) return null;
  if (/^spotify$/i.test(tail)) return 'Spotify';
  if (/^vlc$/i.test(tail)) return 'VLC';
  return tail.charAt(0).toUpperCase() + tail.slice(1);
}

function parseIdentity(output, bus) {
  const parsed = parseGVariant(output);
  const raw = Array.isArray(parsed) ? parsed[0] : parsed;
  const text = typeof raw === 'string' ? raw.trim() : '';
  return text || fallbackAppName(bus);
}

function extractArtist(meta) {
  const raw = meta?.['xesam:artist'] ?? meta?.['xesam:albumArtist'];
  if (Array.isArray(raw)) {
    const joined = raw.map((x) => String(x || '').trim()).filter(Boolean).join(', ');
    return joined || null;
  }
  const text = typeof raw === 'string' ? raw.trim() : '';
  return text || null;
}

// Local file:// art is read directly (never a network call from D-Bus); Spotify cover URLs are
// returned as `cover` (strictly validated against Spotify's image host) so main.js can fetch once
// per song using its existing spotifyCover helper.
function readCoverFromArtUrl(artUrl, readFile = fs.readFileSync) {
  if (typeof artUrl !== 'string' || !artUrl.trim()) return { art: null, cover: null };
  const url = artUrl.trim();
  const sp = SPOTIFY_COVER.exec(url);
  if (sp) return { art: null, cover: `https://i.scdn.co/image/${sp[1]}` };
  if (!url.startsWith('file://')) return { art: null, cover: null };
  try {
    const file = fileURLToPath(url);
    const bytes = readFile(file);
    if (!bytes || bytes.length < 64 || bytes.length > 2 * 1024 * 1024) return { art: null, cover: null };
    let mime = null;
    if (bytes[0] === 0xff && bytes[1] === 0xd8) mime = 'image/jpeg';
    else if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) mime = 'image/png';
    else if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') mime = 'image/webp';
    else if (bytes.length >= 6 && (bytes.subarray(0, 6).toString('ascii') === 'GIF89a' || bytes.subarray(0, 6).toString('ascii') === 'GIF87a')) mime = 'image/gif';
    if (!mime) return { art: null, cover: null };
    return { art: `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`, cover: null };
  } catch {
    return { art: null, cover: null };
  }
}

// Parses GetAll('org.mpris.MediaPlayer2.Player') into a normalized player snapshot, or null if empty.
function parsePlayerState(output, { bus, identity }) {
  const parsed = parseGVariant(output);
  const props = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!props || typeof props !== 'object') return null;
  const meta = props.Metadata && typeof props.Metadata === 'object' ? props.Metadata : {};
  const title = typeof meta['xesam:title'] === 'string' ? meta['xesam:title'].trim() : '';
  const artist = extractArtist(meta);
  const album = typeof meta['xesam:album'] === 'string' ? meta['xesam:album'].trim() : '';
  const artUrl = typeof meta['mpris:artUrl'] === 'string' ? meta['mpris:artUrl'].trim() : '';
  const status = typeof props.PlaybackStatus === 'string' ? props.PlaybackStatus : '';
  const playing = /^playing$/i.test(status);
  const app = identity || fallbackAppName(bus);
  if (/^toaster$/i.test(app || '')) return null; // ignore Toaster's own Chromium MPRIS registration
  const posUs = Number(props.Position);
  const lenUs = Number(meta['mpris:length']);
  return {
    bus,
    app,
    title: title || null,
    artist,
    album,
    artUrl,
    playing,
    position: Number.isFinite(posUs) && posUs >= 0 ? posUs / 1e6 : null,
    duration: Number.isFinite(lenUs) && lenUs > 0 ? lenUs / 1e6 : null,
  };
}

// Position reading for helpers/player.cjs (position in seconds, duration in seconds, playing).
function parseMprisPosition(output) {
  const parsed = parseGVariant(output);
  const props = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!props || typeof props !== 'object') return null;
  const meta = props.Metadata && typeof props.Metadata === 'object' ? props.Metadata : {};
  const posUs = Number(props.Position);
  const lenUs = Number(meta['mpris:length']);
  if (!Number.isFinite(posUs) || posUs < 0 || !Number.isFinite(lenUs) || lenUs <= 0) return null;
  return {
    position: posUs / 1e6,
    duration: lenUs / 1e6,
    playing: /^playing$/i.test(String(props.PlaybackStatus || '')),
  };
}

function scorePlayer(p, lastKey = '') {
  let score = 0;
  if (MUSIC_APPS.test(`${p.app || ''} ${p.bus || ''}`)) score += 4;
  if (p.album) score += 2;
  if (p.title && SONG_TITLE.test(p.title)) score += 1;
  if (`${p.app || ''}|${p.title || ''}` === lastKey) score += 0.5;
  return score;
}

// Chooses the best player to report: among Playing players with a title, highest music score wins;
// with nothing playing, the best paused player with a title (preferring the last reported song so
// pausing keeps the card on that song).
function pickPlayer(players, lastKey = '') {
  const withTitle = players.filter((p) => p && p.title);
  if (!withTitle.length) return null;
  const pool = withTitle.some((p) => p.playing) ? withTitle.filter((p) => p.playing) : withTitle;
  let best = null, bestScore = -1;
  for (const p of pool) {
    const sc = scorePlayer(p, lastKey);
    if (sc > bestScore) { best = p; bestScore = sc; }
  }
  return best;
}

module.exports = {
  GDBUS,
  MPRIS_PREFIX,
  MPRIS_PATH,
  MPRIS_BUS,
  MPRIS_VERBS,
  MUSIC_APPS,
  isMprisBus,
  parseGVariant,
  listNamesArgs,
  getAllPlayerArgs,
  getIdentityArgs,
  commandArgs,
  runGdbus,
  parsePlayerBuses,
  fallbackAppName,
  parseIdentity,
  readCoverFromArtUrl,
  parsePlayerState,
  parseMprisPosition,
  scorePlayer,
  pickPlayer,
};
