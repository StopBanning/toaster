// Reports what Linux says is playing (Spotify, Firefox, Chrome, VLC, Rhythmbox, anything on
// D-Bus MPRIS2) as one JSON line whenever it changes. Toaster's main process reads these lines.
// Pass --once to print a single reading and exit.
'use strict';

const {
  listNamesArgs,
  getAllPlayerArgs,
  getIdentityArgs,
  runGdbus,
  parsePlayerBuses,
  parseIdentity,
  readCoverFromArtUrl,
  parsePlayerState,
  pickPlayer,
} = require('./mpris.cjs');

const once = process.argv.includes('--once');
const ownPid = process.env.TOASTER_PID || null;
const identities = new Map(); // bus -> Identity string (cached while the bus stays on D-Bus)

let lastLine = '';
let lastKey = '';
let artKey = '';
let artAge = 0;
let keptArt = null;
let keptCover = null;
let warned = false;

async function pollOnce() {
  const info = { title: null, artist: null, app: null, playing: false, art: null, cover: null, bus: null };
  try {
    const namesOut = await runGdbus(listNamesArgs());
    const buses = parsePlayerBuses(namesOut, ownPid);
    const active = new Set(buses);
    for (const k of identities.keys()) if (!active.has(k)) identities.delete(k);

    const states = await Promise.all(buses.map(async (bus) => {
      try {
        let identity = identities.get(bus);
        if (!identity) {
          identity = parseIdentity(await runGdbus(getIdentityArgs(bus)).catch(() => ''), bus);
          if (identity) identities.set(bus, identity);
        }
        const propsOut = await runGdbus(getAllPlayerArgs(bus));
        return parsePlayerState(propsOut, { bus, identity });
      } catch {
        return null;
      }
    }));

    const picked = pickPlayer(states.filter(Boolean), lastKey);
    if (picked) {
      info.title = picked.title;
      info.artist = picked.artist;
      info.app = picked.app;
      info.playing = picked.playing;
      info.bus = picked.bus;
      lastKey = `${info.app || ''}|${info.title || ''}`;
      const id = `${lastKey}|${info.artist || ''}|${picked.artUrl || ''}`;
      if (id !== artKey) { artKey = id; artAge = 0; keptArt = null; keptCover = null; }
      // Refresh local cover art through the song's first 20 s and every 15 s after, matching
      // Windows and Mac (a browser often writes the track cover shortly after updating the title).
      if (artAge < 14 || artAge % 10 === 0) {
        const fresh = readCoverFromArtUrl(picked.artUrl);
        if (fresh.art || fresh.cover || artAge === 0) {
          keptArt = fresh.art;
          keptCover = fresh.cover;
        }
      }
      artAge++;
      info.art = keptArt;
      info.cover = keptCover;
    } else {
      artKey = '';
      artAge = 0;
      keptArt = null;
      keptCover = null;
    }
  } catch (err) {
    if (!warned && err?.code === 'ENOENT') {
      process.stderr.write('nowplaying: gdbus is not available\n');
      warned = true;
    }
  }

  const line = JSON.stringify(info);
  if (line !== lastLine) {
    process.stdout.write(line + '\n');
    lastLine = line;
  }
}

async function main() {
  if (once) {
    await pollOnce();
    return;
  }
  // Exit cleanly if the parent closes our stdin pipe or signals us (Ctrl+C / app quit).
  process.on('SIGTERM', () => process.exit(0));
  process.on('SIGINT', () => process.exit(0));
  process.stdin.resume();
  process.stdin.on('end', () => process.exit(0));
  process.stdin.on('error', () => process.exit(0));
  while (true) {
    await pollOnce();
    await new Promise((r) => setTimeout(r, 1500));
  }
}

main().catch((err) => {
  process.stderr.write(`nowplaying: ${err?.message || err}\n`);
  process.exit(1);
});
