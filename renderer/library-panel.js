// The library (G): a full-screen panel over the visuals, in the theme's own colours. Your music (the albums in the folder you chose, the
// open one's tracks listed and the rest folded below), spotify (a link pasted plays in the Spotify app; connected with your own Client ID,
// your playlists, saved albums and liked songs, with both cover looks), the radio (the stations you've played, the
// latest first) and scenes (the presets and the setups you've saved). The cover of the open album is drawn in characters behind it, golden's way: its light picks
// each cell's glyph from a ramp. The glyphs are an image used as a mask over the foreground colour, so everything follows the theme,
// the dynamic one too, with nothing drawn again as its colours ease. The look is the kept still: renderer/style.css, "the library".
// What it shows is library.js's (the albums, the rows, the cursor); where the tracks come from is library-source.js's; what plays,
// the stations and the scenes are app.js's, through `host`.
import {
  SECTIONS, SPOTIFY_ICON, SPOTIFY_INTRO, SPOTIFY_LIKED, SPOTIFY_NOT_A_LINK, SPOTIFY_REDIRECT, SPOTIFY_GUIDE, SPOTIFY_STUCK, SPOTIFY_APP, addPage, agoText, albumLine, collKey,
  collLine, coverGlyphs, coverName, findMarks, findRows, findWords, fmtDuration, fold, folderLabel, groupAlbums, keepCursor, linkParts, logoTone, makeTrack,
  moveCursor, musicRows, nextCover, nextRepeat, nextSection, parseLink, plainError, readCover, scenePicture, spotifyAt, spotifyFold, spotifyKey, spotifyPlay, spotifyRows,
  spotifyUnfold, stationParts, unfold,
} from './library.js';
import { createSpotifyVideo } from './spotify-video.js';
import { cleanTitle, ident } from './codegen.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const two = (n) => String(n).padStart(2, '0');
const WIDE = '(min-width: 900px) and (min-aspect-ratio: 5/4)'; // a wide window: the panel at the left, the cover big at the right (style.css has the same)
const COVER_COLS = 30, COVER_ROWS = 18, COVER_PX = 128; // a small cover: the grid of characters it is drawn in, and the picture they're drawn on
const STATIONS_PAGE = 'https://github.com/StopBanning/toaster/blob/main/docs/radio-stations.md'; // (the few stations that publish their addresses)

// host: key() the library's key as written; playing() what's playing: { id (changes with the song), track (the path of the library
// track), radio (the station's address), title, artist, ms, stoppable }; live(); blocked() (a menu or a dialog is up); play(album,
// index: null for the album, from its first track or any with shuffle on); repeat() and setRepeat(mode) (REPEATS), shuffle() and
// setShuffle(on), which return what to say; stop(); stations(); playStation(url); addStation(text); scenes() { presets, user }; sceneOn(scene); applyScene(scene);
// saveScene() (the new scene); renameScene(id, name); deleteScene(id); say(text); fail(err); titleBar() (the window has a strip of its own
// along the top: the app's, not a browser's); spotify { app (the page can sign in: the app, not a browser), links() (the links pasted, the
// latest first: { uri, at, title?, artist? }), open(text, link) (plays a pasted link: main reads the text again; a browser opens Spotify's web
// player on the link the page read), status(), connect(clientId), disconnect(), list(request), play(request), cover(url) (a data: address): the
// calls reject with errors in words, which the section shows as they are }
const SIGNED_OUT = /wants you to connect again/i;
export function createLibraryPanel({ document: doc, window: win = globalThis, root, source, host }) {
  const S = {
    open: false, section: 'music', albums: [], covers: {}, byPath: new Map(), openId: null, cursor: { music: 0, spotify: 0, radio: 0, scenes: 0 }, tracks: 0,
    sig: '', folder: '', haveData: false, scanning: false, progress: null, scannedAt: 0, error: '', note: '', typing: false, renaming: null, armed: null, nowSig: '', listSig: '', modesSig: '', lookSig: undefined,
    artKey: '', artToken: 0, followPlaying: true, // (the open album follows the song that's playing, till you open another yourself)
    onShelf: false, shelfAt: 0, shelfSig: '', // the shelf of albums played lately: the keys on it (↑ from the list's first row), and which tile
    find: null, found: { q: null, sig: '', rows: [], total: 0 }, // find in your music: { q, from } while its line is open (from: the cursor before it)
    // the spotify section: whether it is connected (null: not asked yet), the lists (playlists, albums, liked: { items, total, more, next, loading }) and the open collection's
    // songs, kept in memory only (Spotify allows its metadata and covers to be kept only for a while), the covers (address -> data: address), what was typed in each field
    // and wasn't sent, and gen, which a disconnect or a new sign-in moves on so that an answer to an older question is let go
    sp: { status: null, checking: false, connecting: false, gen: 0, lists: {}, tracks: {}, open: null, error: '', armed: false, at: 0, cursorKey: '', dirty: false, linksAll: false, draft: { link: '', client: '' }, guide: 0, covers: new Map(), coverTried: new Set() },
  };
  const mac = /Mac|iP(hone|ad|od)/.test(win.navigator?.platform || '');
  const FIND_KEY = mac ? '⌘F' : 'ctrl+F', FIND_MAX = 300;
  root.innerHTML = `
    <div class="lib-drag" aria-hidden="true"></div>
    <div class="lib-art" aria-hidden="true"></div>
    <div class="lib-bigcover" aria-hidden="true"></div>
    <div class="lib-guidepic" aria-hidden="true"></div>
    <div class="lib-panel">
      <div class="lib-top"><span class="lib-brand"><span class="lib-line">toaster</span><span class="lib-live"></span></span><span class="lib-clock lib-line"></span></div>
      <div class="lib-tabs"><span role="tablist" aria-label="library sections">${SECTIONS.map(([id, name]) => `<button type="button" role="tab" data-section="${id}">${name}</button>`).join('')}</span><span class="lib-tabend"><button type="button" class="lib-coverbtn" title="the cover: all of it in characters, the cover itself with them around it, or the cover alone (shift+C)"></button><button type="button" class="lib-findbtn" title="find in your music (${FIND_KEY})">find</button></span></div>
      <div class="lib-head"></div>
      <div class="lib-now"></div>
      <div class="lib-meta"></div>
      <div class="lib-note lib-line lib-err" role="alert" hidden></div>
      <div class="lib-find" hidden><span class="lib-line">find</span><input type="search" class="lib-q" placeholder="a title, an artist, an album" aria-label="find in your music" autocomplete="off" spellcheck="false"><span class="lib-line lib-count"></span></div>
      <form class="lib-sp-search lib-find" hidden><input class="lib-sp-query" type="search" maxlength="256" aria-label="Search Spotify songs by title or artist" placeholder="search Spotify: a song or artist" autocomplete="off"><button type="submit" class="lib-sp-submit">search</button><button type="button" class="lib-sp-clear" data-clear-search>clear</button><span class="lib-sp-status" role="status" aria-live="polite"></span></form>
      <div class="lib-shelf" hidden><span class="lib-line">played lately</span><div class="lib-tiles" role="listbox" aria-label="albums played lately"></div></div>
      <div class="lib-list" role="listbox" tabindex="-1"></div>
      <div class="lib-keys"><span class="lib-line"></span></div>
    </div>`;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Library');
  root.classList.toggle('titlebar', !!host.titleBar?.());
  const q = (sel) => root.querySelector(sel);
  const parts = { art: q('.lib-art'), big: q('.lib-bigcover'), guide: q('.lib-guidepic'), live: q('.lib-live'), clock: q('.lib-clock'), tabs: q('.lib-tabs'), head: q('.lib-head'), now: q('.lib-now'), meta: q('.lib-meta'), err: q('.lib-err'), list: q('.lib-list'), keys: q('.lib-keys span'),
    find: q('.lib-find'), q: q('.lib-q'), count: q('.lib-count'), shelf: q('.lib-shelf'), tiles: q('.lib-tiles') };

  // ---------------------------------------------------------------- what is listed

  const openAlbum = () => S.albums.find((a) => a.id === S.openId) || null;
  // where the queue was when nothing of the library plays (after a restart): { album, index, at }, if that track is still in the folder
  function resumed() {
    const r = host.resume?.(), a = r && !host.playing().track && S.byPath.get(r.path);
    return a ? { album: a, index: a.tracks.findIndex((t) => t.path === r.path), at: r.at } : null;
  }
  const sceneRows = () => { const s = host.scenes(); return [{ kind: 'save' }, ...s.presets.map((scene) => ({ kind: 'scene', scene, user: false })), ...s.user.map((scene) => ({ kind: 'scene', scene, user: true }))]; };
  // find's rows for what is typed (kept till what is typed or the albums change)
  function found() {
    const q = S.find?.q || '';
    if (S.found.q !== q || S.found.sig !== S.sig) S.found = { q, sig: S.sig, ...findRows(S.albums, q, FIND_MAX) };
    return S.found;
  }
  const finding = () => S.section === 'music' && !!S.find && !!S.find.q.trim(); // (an empty line lists your music as it is)
  function rows() {
    if (finding()) return found().rows;
    if (S.section === 'music') return S.albums.length ? musicRows(S.albums, S.openId) : [{ kind: 'choose' }];
    if (S.section === 'spotify') return spRows();
    if (S.section === 'radio') return [...host.stations().map((station) => ({ kind: 'station', station })), { kind: 'add' }];
    return sceneRows();
  }
  const cursor = () => (S.cursor[S.section] = moveCursor(rows().length, S.cursor[S.section], 0));

  // ---------------------------------------------------------------- the cover in characters

  const images = new Map(), masks = new Map(), bigKeys = [], smallKeys = [];
  const imageOf = (id) => {
    if (!images.has(id)) {
      const im = new Image();
      im.src = id.startsWith('data:') ? id : `data:image/jpeg;base64,${S.covers[id]}`;
      images.set(id, im.decode().then(() => im));
      while (images.size > 40) images.delete(images.keys().next().value); // (kept forty at a time: a library has hundreds)
    }
    return images.get(id);
  };
  // A cover as an image of white glyphs on nothing, cols x rows of them on w x h pixels (the cover's middle, cut to that shape, read at
  // twice the grid for coverGlyphs): a URL for CSS to use as a mask. Kept by what it's for, so an album shown again is no work.
  function glyphMask(id, cols, rows, w, h) {
    const key = [id, cols, rows, w, h].join('|');
    if (!masks.has(key)) {
      masks.set(key, (async () => {
        const im = await imageOf(id);
        const small = doc.createElement('canvas');
        small.width = cols * 2;
        small.height = rows * 2;
        const g = small.getContext('2d', { willReadFrequently: true });
        g.imageSmoothingQuality = 'high';
        const aspect = (cols * 0.6) / rows, wider = im.naturalWidth / im.naturalHeight > aspect;
        const sw = wider ? im.naturalHeight * aspect : im.naturalWidth, sh = wider ? im.naturalHeight : im.naturalWidth / aspect;
        g.drawImage(im, (im.naturalWidth - sw) / 2, (im.naturalHeight - sh) / 2, sw, sh, 0, 0, cols * 2, rows * 2);
        const lines = coverGlyphs(g.getImageData(0, 0, cols * 2, rows * 2).data, cols, rows, rows >= 48 ? { clean: true, local: 0.5, colour: 1 } : {}); // (the big cover and the mini player: clean strokes, local contrast (Colin kept them Nov 8), colour counted as light (Nov 8: Only The Fallen's red figure on black))
        const out = doc.createElement('canvas');
        out.width = w;
        out.height = h;
        const ctx = out.getContext('2d'), cell = h / rows;
        await doc.fonts?.load(`700 ${cell}px "JetBrains Mono"`);
        ctx.font = `700 ${cell}px "JetBrains Mono", monospace`;
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#fff'; // (only its alpha is used)
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (lines[r][c] !== ' ') ctx.fillText(lines[r][c], c * (w / cols), r * cell);
        return URL.createObjectURL(await new Promise((resolve) => out.toBlob(resolve)));
      })().catch((err) => { masks.delete(key); throw err; }));
      if (w > COVER_PX * 2) { // (the big ones are kept ten at a time)
        bigKeys.push(key);
        while (bigKeys.length > 10) { const old = bigKeys.shift(), url = masks.get(old); masks.delete(old); url?.then((u) => URL.revokeObjectURL(u), () => {}); }
      } else if (id.startsWith('data:')) {
        smallKeys.push(key);
        while (smallKeys.length > 150) { const old = smallKeys.shift(), url = masks.get(old); masks.delete(old); url?.then((u) => URL.revokeObjectURL(u), () => {}); }
      }
    }
    return masks.get(key);
  }

  // a small cover (an <i class="lib-cover" data-cover="id"> with a <b> inside) takes its picture when it comes into view
  const seen = typeof win.IntersectionObserver === 'function' ? new win.IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { seen.unobserve(e.target); coverOn(e.target); }
  }, { root: parts.list, rootMargin: '240px' }) : null;
  function coverOn(el) {
    if (el.dataset.sp !== undefined) { spCoverOn(el); return; }
    const id = el.dataset.cover;
    if (!id || !S.covers[id]) return;
    glyphMask(id, COVER_COLS, COVER_ROWS, COVER_PX, COVER_PX).then((url) => { if (el.dataset.cover === id && el.firstElementChild) el.firstElementChild.style.setProperty('--mask', `url("${url}")`); }, () => {});
    // (and the picture itself, which the half look shows instead of the characters)
    if (!el.querySelector('img')) { const im = doc.createElement('img'); im.alt = ''; im.draggable = false; im.src = `data:image/jpeg;base64,${S.covers[id]}`; el.append(im); }
  }
  const coversIn = (el) => { for (const c of el.querySelectorAll('.lib-cover[data-cover], .lib-cover[data-sp]')) { if (!c.dataset.cover && !c.dataset.sp) continue; if (seen && el === parts.list) seen.observe(c); else coverOn(c); } };
  const cover = (id, cls = '') => `<i class="lib-cover ${cls}" data-cover="${id || ''}"><b></b></i>`;

  // The open album's cover, big, behind everything: where CSS puts the element (the whole window, or the right of a wide one) says how
  // big; the glyphs' size follows (a hundred rows or so, whatever the window); a new cover fades in over the old one
  async function paintArt() {
    if (!S.open) return;
    if (S.section === 'music' && photo()) paintBig(); // (the photo looks' cover follows the open album wherever it changes)
    if (bare()) { // (no ascii: no characters drawn at all, and the ones there fade out)
      S.artKey = ''; S.artToken++;
      for (const old of [...parts.art.children]) { old.classList.remove('in'); setTimeout(() => old.remove(), 700); }
      return;
    }
    const id = S.section === 'spotify' ? spArtSrc() : openAlbum()?.cover || null, token = ++S.artToken;
    if (!id || (!id.startsWith('data:') && !S.covers[id])) {
      S.artKey = '';
      for (const old of [...parts.art.children]) { old.classList.remove('in'); setTimeout(() => old.remove(), 700); }
      return;
    }
    const el = doc.createElement('i');
    el.className = 'lib-glyphs';
    parts.art.append(el);
    const wide = win.matchMedia(WIDE).matches, r = el.getBoundingClientRect(), dpr = Math.min(2, win.devicePixelRatio || 1);
    const cell = Math.max(5, Math.min(wide ? 12 : 9, r.height / (wide ? 103 : 137))), rowsN = Math.max(1, Math.floor(r.height / cell)), colsN = Math.max(1, Math.floor(r.width / (0.6 * cell)));
    const key = [id, Math.round(r.width), Math.round(r.height), wide].join('|');
    if (key === S.artKey && parts.art.querySelector('.lib-glyphs.in')) { el.remove(); return; }
    let url;
    try { url = await glyphMask(id, colsN, rowsN, Math.max(1, Math.round(r.width * dpr)), Math.max(1, Math.round(r.height * dpr))); } catch { el.remove(); return; }
    if (token !== S.artToken || !S.open) { el.remove(); return; }
    S.artKey = key;
    el.style.setProperty('--mask', `url("${url}")`);
    win.requestAnimationFrame(() => el.classList.add('in'));
    for (const old of [...parts.art.children]) if (old !== el) { old.classList.remove('in'); setTimeout(() => old.remove(), 700); }
  }

  // the open album's own cover at full size, for the half look (the scan's are 160 px): asked of the host once an album, the scan's small one
  // shown till it comes; a cover none of its first tracks has stays the small one
  const fullCovers = new Map();
  function halfSrc(a) {
    const id = a?.cover;
    if (!a || !id) return '';
    if (!fullCovers.has(a.id) && host.fullCover) {
      fullCovers.set(a.id, Promise.resolve(host.fullCover(a)).catch(() => null).then((url) => {
        if (url) { fullCovers.set(a.id, url); if (S.open && S.section === 'music' && photo() && openAlbum()?.id === a.id) { paintBig(); paintHead(); } }
        return url;
      }));
      while (fullCovers.size > 12) { const [k, v] = fullCovers.entries().next().value; fullCovers.delete(k); if (typeof v === 'string') URL.revokeObjectURL(v); }
    }
    const full = fullCovers.get(a.id);
    return typeof full === 'string' ? full : S.covers[id] ? `data:image/jpeg;base64,${S.covers[id]}` : '';
  }
  function paintBigMusic() {
    const src = halfSrc(openAlbum());
    if (!src) { parts.big.replaceChildren(); return; }
    if (parts.big.firstElementChild?.getAttribute('src') === src) return;
    const im = doc.createElement('img');
    im.alt = '';
    im.draggable = false;
    im.src = src;
    parts.big.replaceChildren(im);
  }

  // ---------------------------------------------------------------- painting

  // the half look (golden's: the cover itself, framed, the characters faint around it, the album and its tracks written as code), for
  // your music and Spotify, its artist pages too; the full one draws all of it in characters. (Artist pages left it out from Nov 6, to
  // show Spotify's pictures unaltered, but their big picture was drawn all in characters anyway, and Colin missed the half look there. Nov 11)
  const coverSection = () => S.section === 'music' || S.section === 'spotify';
  // three looks (Shift+C): full ascii (all of it in characters), half ascii (the photo framed, the characters faint around it, written as
  // code) and no ascii (the photo alone, no characters; the album and its tracks written plainly). Either of the last two shows the photo big.
  const look = () => readCover(host.coverLook?.());
  const half = () => coverSection() && look() === 'photo';
  const bare = () => coverSection() && look() === 'none';
  const photo = () => half() || bare();
  function paintLook() {
    S.lookSig = host.coverLook?.();
    root.classList.toggle('lib-spotify', S.section === 'spotify');
    root.classList.toggle('lib-artist', S.section === 'spotify' && !!S.sp.artist);
    root.classList?.toggle('lib-half', half());
    root.classList?.toggle('lib-bare', bare());
    const b = parts.tabs.querySelector?.('.lib-coverbtn');
    if (!b) return;
    b.hidden = !coverSection();
    b.textContent = coverName(look());
  }
  const paintTabs = () => { paintSearch(); paintLook(); for (const b of parts.tabs.querySelectorAll('[data-section]')) { const on = b.dataset.section === S.section; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); } };

  function paintHead() {
    let html;
    if (S.section === 'music') {
      const a = openAlbum();
      if (a && half()) html = `${halfSrc(a) ? `<i class="lib-photo"><img alt="" draggable="false" src="${halfSrc(a)}"></i>` : ''}<div><div class="lib-name lib-line lib-code">x = x.${esc(ident(a.artist))}(<s>"</s>${esc(cleanTitle(a.album))}<s>"</s>)</div><div class="lib-sub lib-line">// ${esc(albumLine(a))}</div></div>`;
      else if (a) html = `${cover(a.cover)}<div><div class="lib-name lib-line">${esc(a.album)}</div><div class="lib-sub lib-line">${esc(albumLine(a))}</div></div>`;
      else html = `<div><div class="lib-name lib-line">your music</div><div class="lib-sub lib-line">${S.albums.length ? `${S.albums.length} albums · ${S.tracks} tracks` : S.scanning ? 'looking for music…' : 'no music yet'}</div></div>`;
    } else if (S.section === 'spotify') {
      html = spHead();
    } else if (S.section === 'radio') {
      const n = host.stations().length;
      html = `<div><div class="lib-name lib-line">radio</div><div class="lib-sub lib-line">${n ? `${n} ${n === 1 ? 'station' : 'stations'}` : 'no stations yet'}</div></div>`;
    } else {
      const s = host.scenes(), n = s.presets.length + s.user.length;
      html = `<div><div class="lib-name lib-line">scenes</div><div class="lib-sub lib-line">${n} scenes · ${s.user.length} of yours</div></div>`;
    }
    parts.head.innerHTML = html;
    coversIn(parts.head);
  }

  // what's playing: the strip, with a bar of the foreground colour at its left, and a stop square (where the source can stop)
  function paintNow() {
    const p = host.playing();
    parts.now.hidden = !p.title;
    parts.now.innerHTML = p.title ? `<div class="t"><div class="title">${esc(p.title)}</div><div class="by">${S.section === 'spotify' && p.artist ? `<button type="button" class="lib-sp-action" data-now-artist>${esc(p.artist)} →</button>` : esc(p.artist || '')}${p.ms ? `  ${fmtDuration(p.ms)}` : ''}</div></div>${p.stoppable ? '<button type="button" class="stop" aria-label="stop" title="stop"><i></i></button>' : ''}` : '';
  }

  const count = (n) => Number(n).toLocaleString('en-US');
  // the queue's two modes, on the meta line as two buttons: what repeats (Shift+R) and the order (Shift+S)
  const REPEAT_TEXT = { album: 'plays the album through, then repeats', all: 'plays on through your music', one: 'plays this track again and again' };
  const modes = () => `${host.repeat()}|${host.shuffle()}`;
  function paintMeta() {
    let left, right;
    S.modesSig = modes();
    // (the spotify section's error, what main said, stands under this line: over the list, in view however far down it is scrolled)
    parts.err.textContent = S.section === 'spotify' ? X.error : '';
    parts.err.hidden = !parts.err.textContent;
    if (S.section === 'spotify') { parts.meta.innerHTML = spMeta(); return; }
    if (S.section === 'music') {
      // (no albums yet, nothing to repeat or shuffle: the two buttons wait for the music, rather than "plays the album through,
      // then repeats  in order" over a folder not yet chosen)
      left = !S.albums.length ? '' : `<button type="button" class="lib-line lib-mode" data-do="repeat" title="what repeats (shift+R)">${REPEAT_TEXT[host.repeat()]}</button><button type="button" class="lib-line lib-mode" data-do="shuffle" title="the order (shift+S)">${host.shuffle() ? 'shuffled' : 'in order'}</button>`;
      right = esc(folderWords());
    } else if (S.section === 'radio') { left = 'the stations you have played, the latest first'; right = ''; }
    else { left = 'a scene: the background, theme, code look and layout'; right = ''; }
    parts.meta.innerHTML = `${S.section === 'music' ? `<span class="lib-modes">${left}</span>` : `<span class="lib-line">${left}</span>`}${right ? `<button type="button" class="lib-line lib-folder" ${S.section === 'music' && !S.scanning ? '' : 'disabled'} title="${S.section === 'music' ? esc(`${S.folder || source.folder || ''}: choose another folder`) : ''}">${right}</button>` : ''}`;
  }
  // the words at the right of your music's line: a word for a moment, the scan's progress, what went wrong, or the folder
  function folderWords() {
    const p = S.progress;
    return S.note || (S.scanning ? (p?.reading ? `reading ${count(p.read)} of ${count(p.reading)}` : p?.seen ? `listing ${count(p.seen)} files` : 'scanning…') : S.error || folderLabel(S.folder || source.folder || ''));
  }
  // the scan's progress, a few times a second: only the folder button's words change (the line drawn again under the pointer lost a
  // click on repeat, shuffle or the button itself)
  function paintProgress() {
    const b = parts.meta.querySelector('.lib-folder');
    if (b && modes() === S.modesSig) b.textContent = folderWords(); else paintMeta();
  }

  function trackRow(row, i, now, back) {
    const t = row.track, on = !!now.track && now.track === t.path, here = !on && back && back.album === row.album && back.index === row.index;
    return `<div class="lib-row track${on ? ' on' : ''}${here ? ' resume' : ''}" data-i="${i}" role="option" aria-selected="${on}"><span class="n">${on ? '▶' : here ? '❚❚' : half() ? '' : two(row.index + 1)}</span><span class="t">${half() ? (on ? `<u>"${two(row.index + 1)} ${esc(t.title)}",</u>` : `"${two(row.index + 1)} ${esc(t.title)}",`) : esc(t.title)}</span><span class="d">${here ? `${fmtDuration(back.at * 1000) || '0:00'} / ` : ''}${fmtDuration(t.ms)}</span></div>`;
  }
  const albumRow = (row, i) => `<div class="lib-row album" data-i="${i}" role="option">${cover(row.album.cover, 'small')}<span class="t"><b>${esc(row.album.album)}</b>${row.album.artist ? ` <em>· ${esc(row.album.artist)}</em>` : ''}</span><span class="d">${row.album.tracks.length}</span></div>`;

  function stationRow(row, i, now) {
    const s = row.station, parts2 = stationParts(s.url), on = !!now.radio && now.radio === s.url;
    return `<div class="lib-row station${on ? ' on' : ''}" data-i="${i}" role="option" aria-selected="${on}"><span class="n">${on ? '▶' : two(i + 1)}</span><span class="t"><b>${esc(parts2.host)}</b> <em>${esc(parts2.path)}</em></span><span class="d">${esc(agoText(s.at))}</span></div>`;
  }

  function sceneCard(row, i) {
    if (row.kind === 'save') return `<div class="lib-card save" data-i="${i}" role="option"><div class="pic"><span>+</span></div><div class="nm"><span>save this setup as a scene</span></div></div>`;
    const sc = row.scene, on = host.sceneOn(sc), pic = sc.picture || scenePicture(sc.settings), renaming = S.renaming === sc.id, armed = S.armed === sc.id;
    const name = renaming ? `<input class="lib-rename" value="${esc(sc.name)}" maxlength="40" aria-label="the scene's name" spellcheck="false">` : `<span>${esc(sc.name)}</span>`;
    const acts = row.user && !renaming ? `<span class="acts"><button type="button" data-do="rename">rename</button><button type="button" data-do="delete">${armed ? 'sure?' : 'delete'}</button></span>` : '';
    return `<div class="lib-card${on ? ' on' : ''}" data-i="${i}" role="option" aria-selected="${on}"><div class="pic">${pic ? `<img src="${pic}" alt="" draggable="false">` : '<span>♪</span>'}</div><div class="nm">${name}${acts}</div></div>`;
  }

  // ---------------------------------------------------------------- spotify

  // The spotify section (library.js has its rows and its keys, helpers/spotify.cjs in main answers what it asks, through host.spotify): a link
  // pasted plays in the Spotify app, and, in the app, the listener's own library shows once they have connected with their own Client ID. What
  // main says is shown as it is said. Nothing of Spotify's is kept past the app's life (the lists and the covers are in memory), and a cover is
  // drawn with the library's shared cover look; Spotify's logo and "on Spotify" say whose it is.
  const sp = host.spotify, X = S.sp;
  const video = createSpotifyVideo({ document: doc, root, beforeLoad: () => sp.prepareVideo?.(), openSpotify: (uri) => spOpenLink(uri) });
  const spVideo = (row) => { if (row?.kind === 'strack') video.open(row.track); else spSay('pick a Spotify song, then V for its player'); };
  // Q: the song to the end of Spotify's queue (the account connected: Spotify's Web API does the adding), and the player bar reads the
  // queue again at once, so its line of what's next shows it. (Colin, Sun Nov 22)
  async function spQueue(row) {
    if (row?.kind !== 'strack') { spSay('pick a Spotify song, then Q to add it to the queue'); return; }
    if (!X.status?.connected) { X.error = 'Connect your Spotify account (the steps in this section) to add songs to its queue.'; spRepaint(); return; }
    X.error = '';
    try {
      const said = await sp.enqueue(row.track.uri);
      spSay(`added to Spotify's queue: ${row.track.name}${said?.device ? `, on ${said.device}` : ''}`);
      try { win.dispatchEvent?.(new win.Event('toaster:spotify-queued')); } catch { /* the bar reads it within 15 s anyway */ }
    } catch (err) { spFail(err); return; }
    spRepaint();
  }
  const spModel = () => ({ links: sp.links(), linksAll: X.linksAll, app: sp.app, connected: !!X.status?.connected, lists: X.lists, open: X.open, tracks: X.tracks });
  let search = { q: '', items: [], albums: [], artist: null, loading: false, more: false, next: 0, total: 0 }, searchGeneration = 0;
  // one row per song: Spotify lists the same song more than once (a single and its album's, a re-release), so a song is its title and its
  // artists, and the best-known of its copies is the one kept (Colin, Nov 5: "songs repeating again")
  const fold = (v) => String(v || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  const songKey = (t) => `${fold(t.name)}\u0000${fold(t.by)}`;
  function mergeSongs(old, items) {
    const out = [...old], at = new Map(out.map((t, i) => [songKey(t), i]));
    for (const t of items) {
      const k = songKey(t);
      if (!at.has(k)) { at.set(k, out.length); out.push(t); } else if ((t.pop || 0) > (out[at.get(k)].pop || 0)) out[at.get(k)] = t;
    }
    return out;
  }
  // a search that names an artist (the whole query is their name) puts that artist's songs first, best-known first, as Spotify's own does
  function searchSongs() {
    const a = search.artist;
    if (!a || !a.name || fold(a.name) !== fold(search.q)) return search.items;
    const theirs = (t) => (t.artistIds || []).includes(a.id) || fold(t.by).split(', ').includes(fold(a.name));
    return [...search.items.filter(theirs).sort((x, y) => (y.pop || 0) - (x.pop || 0)), ...search.items.filter((t) => !theirs(t))];
  }
  const searchForm = q('.lib-sp-search'), searchInput = q('.lib-sp-query'), searchStatus = q('.lib-sp-status');
  function paintSearch() {
    searchForm.hidden = S.section !== 'spotify' || !!X.artist;
    q('.lib-sp-submit').textContent = X.status?.connected ? 'search' : 'search in Spotify ↗';
    // (the wider "search in Spotify ↗" left the field too narrow for its hint, cut at "a song": it names Spotify already. Nov 9 polish pass)
    searchInput.placeholder = X.status?.connected ? 'search Spotify: a song or artist' : 'a song or artist';
    searchStatus.textContent = search.loading ? 'searching…' : search.q ? `${search.items.length} of ${search.total} results` : X.status?.connected ? '' : 'No connection needed. Results open in Spotify in your browser.';
  }
  function searchRows() {
    const rows = searchSongs().map((track, index) => ({ kind: 'strack', group: 'search', coll: { kind: 'search' }, track, index }));
    if (search.artist) rows.unshift({ kind: 'artist', group: 'artists', artist: search.artist });
    if (search.more) rows.push({ kind: 'more', group: 'search', list: 'search' });
    for (const coll of search.albums || []) {
      rows.push({ kind: 'coll', group: 'searchalbums', coll });
      if (X.open !== collKey(coll)) continue;
      const list = X.tracks[collKey(coll)];
      rows.push(...(list?.items || []).map((track, index) => ({ kind: 'strack', group: 'searchalbums', coll, track, index })));
      if (list?.more) rows.push({ kind: 'more', group: 'searchalbums', list: 'tracks', coll });
    }
    return rows;
  }
  const spRows = () => X.artist ? artistRows() : search.q ? searchRows() : spotifyRows(spModel());
  async function searchSpotify(offset = 0) {
    const query = offset ? search.q : searchInput.value.trim();
    if (!query) { clearSearch(); return; }
    if (offset && search.loading) return;
    // (taken before any wait: a clear, a newer search or a sign-out while this one waits drops it)
    const generation = ++searchGeneration, gen = X.gen;
    // (a search typed while the section is still asking Spotify whether this app is connected waits for the answer: decided before it,
    // a connected app took the no-account path and opened Spotify's web search in the browser; Nov 5, right after a start)
    if (sp.app && X.checking && statusWait) {
      await statusWait;
      if (generation !== searchGeneration || gen !== X.gen) return;
    }
    if (!X.status?.connected) {
      X.error = '';
      try {
        await sp.search(query);
        searchStatus.textContent = 'Spotify search opened. Choose a song there.';
      } catch (err) { X.error = plainError(err); spRepaint(); }
      return;
    }
    const hadMore = search.more;
    search = { ...(offset ? search : { items: [], albums: [], artist: null, total: 0 }), q: query, loading: true, more: false, next: offset };
    X.error = ''; S.cursor.spotify = 0; X.cursorKey = ''; spRepaint();
    try {
      const page = await sp.list({ list: 'search', q: query, offset });
      if (generation !== searchGeneration || gen !== X.gen) return;
      // (Spotify's search pages overlap, and its total is a guess: a song already listed isn't listed again, and the count is never
      // fewer than the songs shown; Colin saw one song three times and '20 of 18')
      const items = mergeSongs(search.items, page.items);
      search = { q: query, items, albums: offset ? search.albums : (page.albums || []), artist: offset ? search.artist : (page.artist || null),
        total: Math.max(page.total, items.length), more: page.more, next: page.next, loading: false };
    } catch (err) {
      if (generation !== searchGeneration || gen !== X.gen) return;
      search.loading = false; search.more = !!offset && hadMore; X.error = plainError(err);
      if (SIGNED_OUT.test(X.error)) spClear();
    }
    spRepaint();
  }
  function clearSearch() {
    searchGeneration++; search = { q: '', items: [], albums: [], artist: null, loading: false, more: false, next: 0, total: 0 };
    if (X.open && !spOpenColl()) X.open = null; // (an album opened from the search folds with it)
    searchInput.value = ''; X.error = ''; X.cursorKey = ''; S.cursor.spotify = 0; spRepaint();
  }
  searchForm.addEventListener('submit', (e) => { e.preventDefault(); searchSpotify(); });
  q('.lib-sp-clear').addEventListener('click', clearSearch);
  searchForm.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); clearSearch(); searchInput.blur(); }
    else if (e.key === 'ArrowDown' && search.items.length) { e.preventDefault(); searchInput.blur(); markCursor(); }
  });
  const spOpenColl = () => (!X.open ? null : X.artist ? Object.values(X.artist.releases || {}).flatMap((p) => p.items || []).find((c) => collKey(c) === X.open) || null : search.q ? (search.albums || []).find((c) => collKey(c) === X.open) || null
    : [...(X.lists.playlists?.items || []), ...(X.lists.albums?.items || []), { ...SPOTIFY_LIKED, count: X.lists.liked?.total || 0 }].find((c) => collKey(c) === X.open) || null);
  const spSongsIn = (coll) => (coll.kind === 'liked' ? X.lists.liked : X.tracks[collKey(coll)])?.items?.length > 0;
  const spBusy = () => X.checking || [...Object.values(X.lists), ...Object.values(X.tracks)].some((l) => l?.loading);
  const logo = () => `<svg class="lib-logo" viewBox="0 0 24 24" role="img" aria-label="Spotify"><path d="${SPOTIFY_ICON}"/></svg>`;
  // a cover box: its picture comes when it is in view (a faint square till then, and where Spotify gave none)
  const spCover = (url, cls = '') => `<i class="lib-cover ${cls}"${url ? ` data-sp="${esc(url)}"` : ''}><b></b></i>`;

  function spHead() {
    const open = spOpenColl();
    if (X.artist && !open) return `${spCover(X.artist.cover, half() ? 'lib-photo' : '')}<div><div class="lib-name lib-line">${esc(X.artist.name || 'artist')}</div><div class="lib-sub lib-line">${esc(X.artist.loading ? 'loading…' : X.artist.genres?.join(' · ') || '')}</div></div>${X.artist.uri ? `<button type="button" class="lib-onspot" data-do="artistspotify">${logo()}<span>Open Spotify</span></button>` : ''}`;
    if (open) {
      // (▶ play starts the whole collection from the top, as Enter on its row does: a click opens a collection and its row becomes this
      // head, so without it there was nothing left on screen that played the playlist, only its songs. Colin, Nov 9. The two buttons are a
      // row under the name, as Spotify's own pages have them, so a long name keeps the head's width and isn't broken word by word. "play on Spotify": the
      // link back to the Spotify app its guidelines ask for; the liked songs, which have no link, say whose they are)
      const playAll = `<button type="button" class="lib-play" data-do="playall" title="play ${open.kind === 'liked' ? 'the liked songs' : `this ${open.kind}`} from the top (enter on a song plays from there)">▶ play</button>`;
      const mark = open.uri ? `<button type="button" class="lib-onspot" data-do="onspotify" title="play this in the Spotify app">${logo()}<span class="lib-line">play on Spotify</span></button>` : `<span class="lib-onspot">${logo()}<span class="lib-line">on Spotify</span></span>`;
      const code = half(), tile = open.kind === 'liked' ? '<i class="lib-cover real liked" aria-hidden="true">♥</i>' : spCover(open.cover, code ? 'lib-photo' : '');
      const name = code ? `x = x.${esc(ident(open.by || 'Spotify'))}(<s>"</s>${esc(cleanTitle(open.name))}<s>"</s>)` : esc(open.name);
      return `${tile}<div><div class="lib-name lib-line${code ? ' lib-code' : ''}">${name}</div><div class="lib-sub lib-line sp">${code ? '// ' : ''}${esc(collLine(open))}${X.albumInfo?.[open.id]?.year || open.year ? ` · ${esc(X.albumInfo?.[open.id]?.year || open.year)}` : ''}</div><div class="lib-head-acts">${playAll}${mark}</div></div>`;
    }
    const sub = !sp.app ? 'web player' : X.status?.connected ? 'connected' : 'not connected';
    return `<i class="lib-cover lib-spot" aria-hidden="true">${logo()}</i><div><div class="lib-name lib-line">spotify</div><div class="lib-sub lib-line sp">${esc(sub)}</div></div>`;
  }
  // what a Spotify press did ("on Spotify, on Colin's MacBook"), or a hint: said in the app's status line and, for three seconds (notice),
  // by the Spotify line here: the status line is out of sight while the library is open, and a press that showed nothing looked like it did nothing
  const spSay = (text) => { host.say(text); notice(text); };
  function spMeta() {
    const left = sp.app ? 'plays in your Spotify app' : 'opens in Spotify\'s web player, in a new tab'; // (a link in the app on this computer, a list's song where Spotify plays)
    const right = X.connecting ? 'waiting for Spotify…' : S.note ? '' : spBusy() ? 'loading…' : '';
    return `<span class="lib-line">${esc(left)}</span>${S.note && !X.connecting ? `<span class="lib-line lib-said" role="status">${esc(S.note)}</span>` : right ? `<span class="lib-line">${esc(right)}</span>` : ''}`;
  }

  // The way in, which is all there is to see until the listener has connected (library.js SPOTIFY_GUIDE): one step at a time, its
  // number dots to go back to any of them, the values to copy (the app's name, its description, the redirect), back and next; while
  // Toaster waits for the Agree, what Spotify's page might say instead, and the fix. The field for the Client ID stays under it all,
  // whichever step is showing, for anyone who has one already. The drawing of Spotify's page for the step is beside it (guidePicture).
  function spSteps() {
    const g = SPOTIFY_GUIDE, k = Math.max(0, Math.min(g.length - 1, X.guide)), st = g[k];
    const copyBtn = (text, what) => `<button type="button" class="lib-copy" data-do="copy" data-text="${esc(text)}" title="copy ${esc(what)}">copy</button>`;
    const step = (j, label, cls = '') => `<button type="button" class="lib-copy ${cls}" data-do="guide" data-step="${j}">${label}</button>`;
    const dots = g.map((t, j) => `<button type="button" class="lib-guide-dot${j === k ? ' on' : j < k ? ' done' : ''}" data-do="guide" data-step="${j}" title="step ${j + 1}: ${esc(t.title)}" aria-label="step ${j + 1}: ${esc(t.title)}"${j === k ? ' aria-current="step"' : ''}>${j + 1}</button>`).join('');
    const say = (t) => `<div class="lib-note lib-line lib-guide-say">${esc(t)}</div>`;
    const field = ([label, value, then]) => `<div class="lib-note lib-line lib-guide-field"><span class="k">${esc(label)}</span><b>${esc(value)}</b>${copyBtn(value, label.toLowerCase())}</div>${then ? `<div class="lib-note lib-line lib-guide-then">${esc(then)}</div>` : ''}`;
    const open = st.open && sp.dashboard ? '<button type="button" class="lib-copy lib-guide-go" data-do="dashboard" title="open Spotify\'s developer dashboard in your browser">open the dashboard ↗</button>' : '';
    const nav = `<div class="lib-guide-nav">${k > 0 ? step(k - 1, '← back') : ''}${k < g.length - 1 ? step(k + 1, 'next →', 'lib-guide-next') : ''}</div>`;
    const stuck = X.connecting ? `<div class="lib-note lib-line lib-wait" role="status">waiting for you: press Agree on Spotify's page in your browser (Toaster waits five minutes)</div><div class="lib-note lib-line lib-label">stuck?</div>${SPOTIFY_STUCK.map(([seen, fix]) => `<div class="lib-note lib-line lib-step"><span class="n">·</span><span><b>${esc(seen)}</b>: ${esc(fix)}</span></div>`).join('')}` : '';
    return `<div class="lib-note lib-line lib-label">connect your Spotify</div><div class="lib-note lib-line">${esc(SPOTIFY_INTRO)}</div><div class="lib-guide" data-step="${k}"><div class="lib-guide-dots">${dots}</div><div class="lib-note lib-line lib-guide-title"><span class="n">step ${k + 1} of ${g.length}</span>${esc(st.title)}</div>${(st.say || []).map(say).join('')}${(st.fields || []).map(field).join('')}${(st.after || []).map(say).join('')}${open}${nav}</div>${stuck}`;
  }
  const SPOTIFY_APP_NAME = SPOTIFY_APP.name, SPOTIFY_APP_ABOUT = SPOTIFY_APP.about;
  // Is the way in what the section shows just now (connected or not is known, and no search or artist is over it)?
  const guiding = () => S.open && S.section === 'spotify' && !!sp.app && !!X.status && !X.status.connected && !X.artist && !search.q;
  // The drawing for a step: Spotify's page as a plain sketch in the theme's colours (never their artwork), what to press marked, the
  // values Toaster gives already in the boxes. At the right of a wide window, where an open collection's cover goes (CSS); the words
  // say it all without it, on a phone.
  function guidePicture(k) {
    const T = (x, y, text, cls = 'gt', size = 11, more = '') => `<text x="${x}" y="${y}" class="${cls}" font-size="${size}"${more}>${esc(text)}</text>`;
    const box = (x, y, w, h, cls = 'gl', r = 3) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" class="${cls}"/>`;
    const pill = (x, y, w, h, text, size = 11) => `${box(x, y, w, h, 'gf', h / 2)}${T(x + w / 2, y + h / 2 + size * 0.36, text, 'gb', size, ' font-weight="700" text-anchor="middle"')}`;
    const badge = (x, y, n) => `<circle cx="${x}" cy="${y}" r="7" class="gf"/>${T(x, y + 3.3, String(n), 'gb', 9, ' font-weight="700" text-anchor="middle"')}`;
    const check = (x, y, on, label, bold = false) => `${box(x, y, 11, 11, on ? 'gf' : 'gl', 2)}${on ? `<path d="M${x + 2.5} ${y + 5.8}l2.4 2.4 4-5" class="gk"/>` : ''}${T(x + 17, y + 9.5, label, on ? 'gt' : 'gd', 10, bold ? ' font-weight="700"' : '')}`;
    const frame = (address) => `<rect x="10" y="10" width="380" height="380" rx="10" class="gw"/><line x1="10" y1="42" x2="390" y2="42" class="gl"/>${[28, 42, 56].map((x) => `<circle cx="${x}" cy="26" r="4" class="gl"/>`).join('')}${box(72, 17, 304, 18, 'gl', 9)}${T(84, 30, address, 'gd', 10)}`;
    let body;
    if (k === 0) body = `${frame('developer.spotify.com/dashboard')}${T(28, 66, 'Spotify for Developers', 'gd', 11)}${T(28, 112, 'Dashboard', 'gt', 26, ' font-weight="700"')}${box(244, 86, 126, 44, 'gh', 22)}${pill(250, 92, 114, 32, 'Create app', 12)}${T(307, 150, 'press Create app', 'gt', 11, ' text-anchor="middle"')}${T(28, 190, 'your apps', 'gd', 11)}${box(28, 200, 344, 34, 'gx', 4)}${box(28, 242, 344, 34, 'gx', 4)}${T(28, 318, 'sign in first if it asks;', 'gd', 11)}${T(28, 336, 'accept the developer terms if shown', 'gd', 11)}`;
    else if (k === 1) body = `${frame('developer.spotify.com/dashboard/create')}${T(28, 70, 'Create app', 'gt', 18, ' font-weight="700"')}`
      + `${T(28, 90, 'App name *', 'gd', 9)}${box(28, 95, 346, 22, 'gh')}${T(36, 110, SPOTIFY_APP_NAME, 'gt', 11)}${badge(18, 106, 1)}`
      + `${T(28, 130, 'App description *', 'gd', 9)}${box(28, 135, 346, 22, 'gh')}${T(36, 150, SPOTIFY_APP_ABOUT, 'gt', 11)}${badge(18, 146, 2)}`
      + `${T(28, 170, 'Website', 'gd', 9)}${box(28, 175, 346, 18, 'gx')}${T(36, 188, '(can stay empty)', 'gd', 9)}`
      + `${T(28, 208, 'Redirect URIs *', 'gd', 9)}${box(28, 213, 296, 22, 'gh')}${T(36, 228, SPOTIFY_REDIRECT, 'gt', 10)}${box(326, 211, 50, 26, 'gh', 13)}${pill(330, 215, 42, 18, 'Add', 10)}${badge(18, 224, 3)}${T(374, 250, 'then press Add', 'gt', 9, ' text-anchor="end" font-weight="700"')}`
      + `${T(28, 268, 'Which API/SDKs are you planning to use?', 'gd', 9)}${check(28, 276, true, 'Web API', true)}${badge(18, 281, 4)}${check(210, 276, false, 'Ads API')}${check(28, 294, false, 'Web Playback SDK')}${check(210, 294, false, 'iOS')}${check(28, 312, false, 'Android')}`
      + `${check(28, 334, true, 'I understand and agree with the terms')}${badge(18, 339, 5)}`
      + `${box(24, 352, 70, 30, 'gh', 15)}${pill(28, 356, 62, 22, 'Save', 11)}${badge(18, 367, 6)}${T(108, 371, 'Cancel', 'gd', 10)}`;
    else if (k === 2) body = `${frame('developer.spotify.com/dashboard/...')}${T(28, 64, 'Dashboard  ›  ' + SPOTIFY_APP_NAME, 'gd', 10)}${T(28, 96, SPOTIFY_APP_NAME, 'gt', 22, ' font-weight="700"')}`
      + `${T(28, 126, 'Basic Information', 'gt', 11, ' font-weight="700"')}<line x1="28" y1="132" x2="140" y2="132" class="gs" stroke-width="2"/>${T(160, 126, 'User Management', 'gd', 11)}`
      + `${T(28, 162, 'Client ID', 'gd', 10)}${box(28, 169, 262, 28, 'gh')}${T(36, 187, '0a1b2c3d4e5f6a7b8c9d… (32)', 'gt', 11)}${T(300, 188, '← copy this', 'gt', 11, ' font-weight="700"')}`
      + `${T(28, 228, 'App Status   Development mode', 'gd', 10)}${T(28, 254, 'View client secret', 'gd', 10)}<line x1="26" y1="251" x2="140" y2="251" class="gs"/>${T(156, 254, '← not this', 'gd', 10)}`
      + `${T(28, 286, 'App name', 'gd', 9)}${T(130, 286, SPOTIFY_APP_NAME, 'gd', 9)}${T(28, 304, 'Redirect URIs', 'gd', 9)}${T(130, 304, SPOTIFY_REDIRECT, 'gd', 9)}${T(28, 322, 'APIs used', 'gd', 9)}${T(130, 322, 'Web API', 'gd', 9)}`
      + `${box(28, 344, 54, 24, 'gl', 12)}${T(55, 360, 'Edit', 'gd', 10, ' text-anchor="middle"')}${T(92, 360, 'an app you had already: Edit is here', 'gd', 9)}`;
    else body = `${frame('accounts.spotify.com/authorize?...')}${T(200, 112, SPOTIFY_APP_NAME, 'gt', 24, ' font-weight="700" text-anchor="middle"')}${T(200, 136, 'wants to connect to your Spotify account', 'gd', 11, ' text-anchor="middle"')}`
      + `${[168, 186, 204].map((y, i) => box(96, y, [208, 176, 192][i], 8, 'gx', 4)).join('')}${box(124, 244, 152, 46, 'gh', 23)}${pill(130, 250, 140, 34, 'Agree', 13)}${T(200, 318, 'then come back to Toaster', 'gt', 11, ' text-anchor="middle"')}${T(200, 344, 'Cancel', 'gd', 10, ' text-anchor="middle"')}`;
    return `<svg viewBox="0 0 400 400" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
  }
  function paintGuide() {
    const on = guiding();
    root.classList.toggle('lib-guiding', on);
    const k = on ? Math.max(0, Math.min(SPOTIFY_GUIDE.length - 1, X.guide)) : -1;
    if (String(k) === parts.guide.dataset.step) return;
    parts.guide.dataset.step = String(k);
    parts.guide.innerHTML = on ? guidePicture(k) : '';
  }
  // (the liked songs have no line over them: their row says it)
  const SP_GROUPS = { links: 'pasted links, the latest first', playlists: 'your playlists', albums: 'saved albums', search: 'songs', searchalbums: 'albums', artists: 'artists', artistsongs: 'songs', artistalbum: 'albums', artistsingle: 'singles and EPs', artistappears_on: 'appears on', artistcompilation: 'compilations' };
  const spGroup = (group) => (group === 'connect' ? spSteps() : SP_GROUPS[group] ? `<div class="lib-note lib-line lib-label">${SP_GROUPS[group]}</div>` : '');
  // is this song the one the system is playing (its title, and its artist among this song's)? the strip over the list has it by those names
  function spPlaying(track, now) {
    const low = (v) => String(v || '').toLowerCase();
    return !!now.title && !now.track && !now.radio && low(now.title) === low(track.name) && (!now.artist || low(track.by).includes(low(now.artist).split(',')[0].trim()));
  }
  // a song's artists, each a link to their page, in the song's own line (on an artist's page, everyone but that artist: every row would say it)
  function spNames(t, code, coll) {
    const albumBy = coll?.kind === 'album' ? String(coll.by || '').toLowerCase().split(', ') : []; // (an album's songs: only the guests)
    const names = (t.artistRefs || []).filter((a) => (!X.artist || a.id !== X.artist.id) && !albumBy.includes(String(a.name || '').toLowerCase()))
      .map((a) => `<button type="button" class="lib-sp-action lib-sp-name" data-do="artist" data-artist-id="${esc(a.id)}" data-artist-name="${esc(a.name)}" title="${esc(a.name)}: their page (A)">${esc(a.name)}</button>`).join(', ');
    return names ? ` <em class="lib-sp-by">${code ? '// ' : '· '}${names}</em>` : '';
  }
  function spRow(row, i, now) {
    const field = (name, hint, label, value) => `<div class="lib-row add sp" data-i="${i}" role="option"><span class="n">+</span><span class="t"><input type="text" class="lib-address" data-field="${name}" placeholder="${hint}" value="${esc(value)}" aria-label="${label}" autocomplete="off" spellcheck="false"></span><span class="d"></span></div>`;
    if (row.kind === 'back') return `<div class="lib-row sp lib-artist-nav" data-i="${i}" role="option"><span>← back · Esc</span></div>`;
    if (row.kind === 'artist') return `<div class="lib-row sp lib-artist-nav" data-i="${i}" role="option"><span class="t">${esc(row.artist.name)}</span><span>artist →</span></div>`;
    if (row.kind === 'artistplay') return `<div class="lib-row sp lib-artist-nav" data-i="${i}" role="option"><span class="t">Play artist on Spotify</span>${logo()}</div>`;
    if (row.kind === 'artistmore') return `<div class="lib-row sp lib-artist-nav" data-i="${i}" role="option"><span class="t">${X.artist.releases?.[row.releaseGroup]?.loading ? 'loading…' : 'more releases'}</span></div>`;
    if (row.kind === 'artistlink') return `<div class="lib-row sp lib-artist-nav" data-i="${i}" role="option"><span class="t">Keep exploring on Spotify</span>${logo()}</div>`;
    if (row.kind === 'link') return field('link', 'paste a Spotify link, then enter', 'a Spotify link', X.draft.link);
    if (row.kind === 'client') return field('client', 'paste your Client ID, then enter', 'your Spotify Client ID', X.draft.client);
    if (row.kind === 'saved') {
      const p = linkParts(row.link);
      return `<div class="lib-row station sp" data-i="${i}" role="option"><span class="n">${two(row.n + 1)}</span><span class="t"><b>${esc(p.name)}</b>${p.by ? ` <em>${p.named ? '· ' : ''}${esc(p.by)}</em>` : ''}</span><span class="d">${esc(p.note)}</span></div>`;
    }
    if (row.kind === 'coll') {
      const c = row.coll, open = X.open === collKey(c);
      return `<div class="lib-row album sp${open ? ' open' : ''}" data-i="${i}" role="option" aria-expanded="${open}">${c.kind === 'liked' ? '<i class="lib-cover real small liked" aria-hidden="true">♥</i>' : spCover(c.cover, 'small')}<span class="t"><b>${esc(c.name)}</b>${c.by ? ` <em>· ${esc(c.by)}</em>` : ''}</span><span class="d">${[c.year, c.count ? count(c.count) : ''].filter(Boolean).join(' · ')}</span></div>`;
    }
    if (row.kind === 'strack') {
      const t = row.track, on = spPlaying(t, now), by = row.coll.kind === 'album' ? '' : t.by; // (an album's songs are all by its artist)
      const title = half() ? `"${two(row.index + 1)} ${esc(t.name)}",` : esc(t.name);
      return `<div class="lib-row track sp${on ? ' on' : ''}" data-i="${i}" role="option" aria-selected="${on}"><span class="n">${on ? '▶' : half() ? '' : two(row.index + 1)}</span><span class="t">${on && half() ? `<u>${title}</u>` : title}${by && !t.artistRefs?.length ? ` <em>${half() ? '// ' : '· '}${esc(by)}</em>` : ''}${spNames(t, half(), row.coll)}</span><span class="d"><button type="button" class="lib-sp-action lib-sp-watch" data-do="video" title="Spotify's 30-second preview, right here (V)">▶ preview</button>${X.status?.connected ? `<button type="button" class="lib-sp-action lib-sp-watch lib-sp-queue" data-do="queue" title="Add to the end of Spotify's queue (Q)">+ queue</button>` : ''} ${fmtDuration(t.ms)}</span></div>`;
    }
    if (row.kind === 'more' && row.list === 'links') return `<div class="lib-row add sp" data-i="${i}" role="option"><span class="n">+</span><span class="t">more pasted links</span><span class="d">${count(row.shown)} of ${count(row.total)}</span></div>`;
    if (row.kind === 'more' && row.list === 'search') return `<div class="lib-row add sp" data-i="${i}" role="option"><span class="n">+</span><span class="t">more results</span></div>`;
    if (row.kind === 'more') {
      const l = row.list === 'tracks' ? (row.coll.kind === 'liked' ? X.lists.liked : X.tracks[collKey(row.coll)]) : X.lists[row.list];
      return `<div class="lib-row add sp" data-i="${i}" role="option"><span class="n">+</span><span class="t">${l?.loading ? 'loading…' : 'more'}</span><span class="d">${l?.total ? `${count(l.items.length)} of ${count(l.total)}` : ''}</span></div>`;
    }
    return `<div class="lib-row add sp${X.armed ? ' armed' : ''}" data-i="${i}" role="option"><span class="n">–</span><span class="t">${X.armed ? 'sure? enter again to disconnect' : 'disconnect: forget this connection'}</span><span class="d"></span></div>`;
  }
  function spList(r, now) {
    let group = null, html = X.artist?.loading ? '<div class="lib-note" role="status">loading artist…</div>' : '';
    if (search.q && !r.length) html = `<div class="lib-note lib-line">${search.loading ? 'searching Spotify…' : X.error ? 'Search failed. Try again.' : 'No songs found. Try another title or artist.'}</div>`;
    r.forEach((row, i) => {
      if (row.group !== group) { group = row.group; html += spGroup(group); }
      html += spRow(row, i, now);
    });
    return html;
  }

  // a cover is asked for (three at a time) when its row comes into view; what main gives is Spotify's picture as a data: address
  const coverWait = [];
  let coverRunning = 0;
  function showSpCover(el, data) {
    if (!el.querySelector('img')) {
      const im = doc.createElement('img');
      im.alt = ''; im.draggable = false; im.src = data; el.append(im);
    }
    if (el.classList.contains('original')) return;
    glyphMask(data, COVER_COLS, COVER_ROWS, COVER_PX, COVER_PX).then((url) => {
      if (el.isConnected && el.firstElementChild?.tagName === 'B' && X.covers.get(el.dataset.sp) === data)
        el.firstElementChild.style.setProperty('--mask', `url("${url}")`);
    }, () => {});
  }
  // The open collection's cover, big, at the right of a wide window (CSS shows it only there): Spotify's biggest picture of it (640 pixels),
  // asked for once the collection is open, as the rows' are; till it comes (or if it does not), the one its row already has. With the
  // cursor on one of its songs, that song's own cover instead (its album's: a playlist's mosaic is four other albums), the
  // collection's staying till the song's comes in.
  const cursorSong = () => { const row = S.section === 'spotify' ? rows()[cursor()] : null; return row?.kind === 'strack' ? row.track : null; };
  // And it follows whichever changed last, the song or the cursor: a new song playing shows its own cover (what Spotify or Music
  // gave for it), till the cursor moves to another row or another collection opens (Colin: "we want album art to update").
  // (the mini player (W) has no rows to follow: there it's always the song playing, when there's one)
  const playingArt = () => ((X.bigFrom === 'playing' || !!doc.body?.classList?.contains?.('mini')) && host.playing().art) || '';
  function spArtSrc() {
    // (the mini player first: an artist page left open behind it showed that artist's picture over another artist's song. Colin, Nov 13:
    // Baby Jane's photo while telepatía played)
    const mini = !!doc.body?.classList?.contains?.('mini') && playingArt();
    if (mini) return mini;
    if (X.artist) {
      const coll = S.open && S.section === 'spotify' ? spOpenColl() : null, song = coll && X.collFirst ? null : cursorSong(), want = song ? song.big || song.cover : coll?.big || coll?.cover;
      return (want && X.covers.get(want)) || (X.artist.cover && X.covers.get(X.artist.cover)) || null;
    }
    const now = playingArt();
    if (now) return now;
    const coll = S.open && S.section === 'spotify' ? spOpenColl() : null, song = (coll && !X.collFirst) || (!coll && search.q) ? cursorSong() : null;
    const want = song ? song.big || song.cover : coll?.big || coll?.cover;
    return (want && X.covers.get(want)) || (song?.cover && X.covers.get(song.cover)) || ((coll?.big || coll?.cover) && X.covers.get(coll.big || coll.cover)) || (coll?.cover && X.covers.get(coll.cover))
      || (!coll && !song && host.playing().art) || null; // (Spotify home, nothing open or under the cursor: the song playing, whatever the panel last followed; Colin, Nov 15: "bug, no album art", a song already playing when the tab opened)
  }
  function paintBig() {
    if (S.section === 'music' && photo()) { paintBigMusic(); return; }
    if (S.section === 'music') { parts.big.replaceChildren(); return; }
    const coll = S.open && S.section === 'spotify' ? spOpenColl() : null, song = (coll && !X.collFirst) || (!coll && search.q) ? cursorSong() : null;
    const want = (song ? song.big || song.cover : coll?.big || coll?.cover) || (X.artist && !coll ? X.artist.cover : null);
    if (want && !playingArt() && !X.covers.has(want) && !X.coverTried.has(want)) { X.coverTried.add(want); coverWait.push(want); pumpCovers(); }
    const data = spArtSrc();
    if (S.section === 'spotify') paintArt();
    if (!photo()) { parts.big.replaceChildren(); return; }
    if (!data) { parts.big.replaceChildren(); return; }
    if (parts.big.firstElementChild?.getAttribute('src') === data) return;
    const im = doc.createElement('img');
    im.alt = '';
    im.draggable = false;
    im.src = data;
    parts.big.replaceChildren(im);
  }
  function spCoverOn(el) {
    if (!el.isConnected || !X.status?.connected) return; // (a row seen after it was painted over, or after a disconnect: nothing is asked)
    const url = el.dataset.sp;
    if (X.covers.has(url)) { showSpCover(el, X.covers.get(url)); return; }
    if (X.coverTried.has(url)) return; // (on its way, or it did not come: not asked again till Spotify is disconnected)
    X.coverTried.add(url);
    coverWait.push(url);
    pumpCovers();
  }
  function pumpCovers() {
    while (coverRunning < 3 && coverWait.length) {
      const url = coverWait.shift(), gen = X.gen;
      coverRunning++;
      Promise.resolve().then(() => sp.cover(url)).then((data) => {
        if (gen !== X.gen || typeof data !== 'string') return;
        X.covers.set(url, data);
        while (X.covers.size > 150) X.covers.delete(X.covers.keys().next().value);
        for (const el of root.querySelectorAll('[data-sp]')) if (el.dataset.sp === url) showSpCover(el, data);
        paintBig();
      }, () => {}).finally(() => { coverRunning--; pumpCovers(); });
    }
  }

  // the section repainted after what it shows changed (an answer came, a link was played): the cursor stays on its row, and nothing is repainted
  // while a field is being typed in (it would lose the text and the place); that waits till the field is let go of
  function spRepaint() {
    if (!S.open || S.section !== 'spotify') return;
    if (S.typing) { X.dirty = true; return; }
    root.classList.toggle('lib-artist', !!X.artist); paintLook(); paintKeys();
    paintSearch();
    S.cursor.spotify = spotifyAt(spRows(), X.cursorKey, S.cursor.spotify);
    paintHead(); paintMeta(); paintList(); paintBig();
  }
  const spClear = () => { video.close(); X.artist = null; artistGeneration++; X.artistBack = null; X.albumInfo = {}; X.status = { connected: false }; X.lists = {}; X.tracks = {}; X.open = null; X.armed = false; X.gen++; searchGeneration++; search = { q: '', items: [], loading: false }; searchInput.value = ''; X.covers.clear(); X.coverTried.clear(); coverWait.length = 0; };
  // an error in main's words, shown over the list; one that says Spotify wants a new sign-in takes the lists away, which brings the field for a Client ID back
  // The sign-in is gone (helpers/spotify.cjs: a 401 after one fresh try, or a refresh Spotify refuses): the lists go and the way in
  // comes back. Only that message: the refusal for an account that isn't on the developer app also says "connect again" in its
  // advice ("disconnect, then connect again..."), and that listener is still signed in, with a disconnect to press.
  function spFail(err) {
    X.error = plainError(err);
    if (SIGNED_OUT.test(X.error)) spClear();
    spRepaint();
  }

  // a list's page (the first, or the one `offset` starts) and an open collection's songs, each as the Web API gives them through main
  // (an error stands till the next thing asked: that one, a list or a play, takes it away, and says its own if it fails too)
  async function spLoad(name, offset = 0) {
    const gen = X.gen, old = X.lists[name];
    X.error = '';
    X.lists[name] = { ...(old || { items: [], total: 0, more: false, next: 0 }), loading: true };
    spRepaint();
    try {
      const page = await sp.list({ list: name, offset });
      if (gen !== X.gen) return;
      X.lists[name] = addPage(old, page, offset);
      X.at = Date.now();
    } catch (err) {
      if (gen !== X.gen) return;
      X.lists[name] = { ...(old || { items: [], total: 0, more: false, next: 0 }), loading: false };
      spFail(err);
      return;
    }
    spRepaint();
  }
  // a collection opened whose songs could not be had folds again, the cursor on its row: what went wrong is said over the list, and → asks
  // again (open, it has no row of its own and no songs to fold from, so nothing could)
  function spUnopen(coll) {
    if (X.open !== collKey(coll) || spSongsIn(coll)) return false;
    X.open = null;
    X.cursorKey = `coll:${collKey(coll)}`;
    return true;
  }
  const spShowCursor = () => { if (S.open && S.section === 'spotify') markCursor(); }; // (the row folded back onto, in view, as a fold by ← brings it)
  async function spSongs(coll, offset = 0) {
    if (coll.kind === 'liked') {
      await spLoad('liked', offset);
      if (X.error && !spSongsIn(coll)) { if (spUnopen(coll)) { spRepaint(); spShowCursor(); } return; }
    } else {
      const gen = X.gen, key = collKey(coll), old = X.tracks[key];
      X.error = '';
      X.tracks[key] = { ...(old || { items: [], total: 0, more: false, next: 0 }), loading: true };
      spRepaint();
      try {
        const page = await sp.list({ list: coll.kind, id: coll.id, offset });
        if (gen !== X.gen) return;
        X.tracks[key] = addPage(old, page, offset);
      } catch (err) {
        if (gen !== X.gen) return;
        X.tracks[key] = { ...(old || { items: [], total: 0, more: false, next: 0 }), loading: false };
        const folded = spUnopen(coll);
        spFail(err);
        if (folded) spShowCursor();
        return;
      }
    }
    if (X.first === collKey(coll)) spFirst();
    spRepaint();
  }
  // (the cursor goes to the first of an opened collection's songs: at once if they are in, else when they come)
  function spFirst() {
    // (that collection's own: a searched album's songs come after the search's songs, which aren't its)
    const first = spRows().find((r) => r.kind === 'strack' && r.coll.kind !== 'search' && collKey(r.coll) === X.first);
    if (first) { X.cursorKey = spotifyKey(first); X.first = null; }
  }
  const spLoadAll = () => Promise.all([spLoad('playlists'), spLoad('albums'), spLoad('liked')]);

  // the section was shown: whether it is connected, then its lists (kept for a minute: Spotify's metadata is not kept for long)
  let statusWait = null; // (the check in flight, which a search waits for: see searchSpotify)
  async function spEnter() {
    if (!S.open || S.section !== 'spotify' || !sp.app || X.connecting) return;
    const gen = X.gen;
    X.checking = true;
    spRepaint();
    statusWait = (async () => {
      try {
        const status = await sp.status();
        if (gen === X.gen) X.status = status;
      } catch (err) { if (gen === X.gen) { X.status = { connected: false }; X.error = plainError(err); } } finally { X.checking = false; }
    })();
    await statusWait;
    if (gen !== X.gen) return;
    if (X.status.connected && (!X.lists.playlists || Date.now() - X.at > 60000)) spLoadAll();
    else spRepaint();
  }
  async function spConnect(clientId) {
    const gen = ++X.gen;
    X.error = '';
    X.connecting = true;
    X.guide = SPOTIFY_GUIDE.length - 1; // (the step that says what happens now, with the stuck? lines under it)
    X.draft.client = clientId;
    spRepaint();
    try {
      const status = await sp.connect(clientId);
      if (gen !== X.gen) return;
      X.status = status;
      X.connecting = false;
      X.draft.client = '';
      spLoadAll();
    } catch (err) {
      if (gen !== X.gen) return; // (another sign-in took over from this one, which is how this one was stopped)
      X.connecting = false;
      spFail(err);
    }
  }
  async function spDisconnect() {
    if (!X.armed) { X.armed = true; setTimeout(() => { if (X.armed) { X.armed = false; spRepaint(); } }, 3000); spRepaint(); return; }
    X.error = '';
    try { await sp.disconnect(); spClear(); } catch (err) { X.error = plainError(err); }
    spRepaint();
  }
  // a link pasted, played in the Spotify app (main reads the text again); one that is refused keeps its text in the field, with the reason over the list
  async function spOpenLink(text) {
    X.error = '';
    try {
      const link = parseLink(text);
      if (link?.kind === 'artist' && X.status?.connected) { await openArtist(link); X.draft.link = ''; return; }
      if (!sp.app && !link) throw new Error(SPOTIFY_NOT_A_LINK);
      await sp.open(text, link);
      X.draft.link = '';
      spSay('on Spotify');
    } catch (err) { X.error = plainError(err); X.draft.link = text; }
    spRepaint();
  }
  async function spSend(request) {
    X.error = '';
    try {
      const said = await sp.play(request);
      spSay(said?.device ? `on Spotify, on ${said.device}` : 'on Spotify');
    } catch (err) { spFail(err); return; }
    spRepaint();
  }
  async function spPlayRow(row) {
    // (a searched song in the app goes to the Spotify app itself, as a pasted link does: the Web API answers a bare song
    // request with a yes and then plays nothing, while a song started inside its playlist or album plays; Nov 4, live)
    if (row.kind === 'strack' && row.coll.kind === 'search') { if (sp.app) await spOpenLink(row.track.uri); else await spSend({ tracks: [row.track.uri] }); return; }
    let request = spotifyPlay(row, X.lists.liked);
    if (!request && row.kind === 'coll' && row.coll.kind === 'liked') { await spLoad('liked'); request = spotifyPlay(row, X.lists.liked); } // (the liked songs weren't in yet)
    if (request) await spSend(request);
  }
  function spMore(row) {
    if (row.list === 'links') { X.linksAll = true; X.cursorKey = `saved:${sp.links()[row.shown]?.uri || ''}`; spRepaint(); return; } // (the cursor on the first link that was folded)
    if (row.list === 'search') { searchSpotify(search.next); return; }
    const list = row.list === 'tracks' ? (row.coll.kind === 'liked' ? X.lists.liked : X.tracks[collKey(row.coll)]) : X.lists[row.list];
    if (!list || list.loading) return;
    if (row.list === 'tracks') spSongs(row.coll, list.next); else spLoad(row.list, list.next);
  }
  // → opens a collection (the one open folds): its songs are the top of the list, as an open album's are, the cursor on the first once they are in;
  // ← on one of them folds it, the cursor on the collection's row among the others
  function spShow(change) {
    X.open = change.open;
    S.cursor.spotify = 0;
    X.cursorKey = change.at || '';
    X.bigFrom = 'cursor'; // (a collection opened or closed by hand: its cover, till the next song)
    // (and its own cover, not its first song's, till the cursor moves: the cursor put on the first song as the songs come in isn't a
    // move. Nov 14 walk: the gym playlist, cyan, opened showing its first song's red)
    X.collFirst = !!change.open;
    const coll = spOpenColl();
    if (coll?.kind === 'album') loadAlbumInfo(coll);
    if (coll) { X.first = collKey(coll); if (spSongsIn(coll)) spFirst(); else spSongs(coll); }
    spRepaint();
    markCursor();
  }
  function spSide(dir) {
    const r = rows(), cur = cursor(), change = dir > 0 ? spotifyUnfold(r, cur) : spotifyFold(r, cur);
    if (dir > 0 && r[cur]?.kind === 'artist') { openArtist(r[cur].artist); return; }
    if (dir < 0 && X.artist && !X.open) { artistBack(); return; }
    if (change) spShow(change);
  }
  // (a click on a collection opens it, and on the open one folds it, its row keeping the cursor; Enter plays it)
  const spToggle = (row) => { const key = collKey(row.coll); spShow(X.open === key ? { open: null, at: `coll:${key}` } : { open: key }); };
  const spCopy = (text) => {
    Promise.resolve().then(() => win.navigator.clipboard.writeText(text)).then(() => host.say('copied'), () => host.say(`could not copy: select it, ${text}`));
  };


  let artistGeneration = 0;
  const releaseGroups = ['album', 'single', 'appears_on', 'compilation'];
  async function spOpenLinkExternal(uri) {
    try { await sp.open(uri, parseLink(uri)); spSay('on Spotify'); } catch (err) { spFail(err); }
  }
  function artistRows() {
    const a = X.artist, rows = [{ kind: 'back' }];
    if (a.choices) return [...rows, ...a.choices.map((artist) => ({ kind: 'artist', group: 'artists', artist }))];
    if (a.loading) return rows;
    if (a.uri) rows.push({ kind: 'artistplay' });
    rows.push(...(a.songs || []).map((track, index) => ({ kind: 'strack', group: 'artistsongs', coll: { kind: 'search' }, track, index })));
    for (const group of releaseGroups) {
      const page = a.releases?.[group];
      for (const coll of page?.items || []) {
        rows.push({ kind: 'coll', group: 'artist' + group, coll });
        if (X.open !== collKey(coll)) continue;
        const tracks = X.tracks[collKey(coll)];
        rows.push(...(tracks?.items || []).map((track, index) => ({ kind: 'strack', group: 'artist' + group, coll, track, index })));
        if (tracks?.more) rows.push({ kind: 'more', list: 'tracks', coll, group: 'artist' + group });
      }
      if (page?.more && page.items.length < 20) rows.push({ kind: 'artistmore', releaseGroup: group, group: 'artist' + group });
    }
    if (a.uri) rows.push({ kind: 'artistlink' });
    return rows;
  }
  function saveArtistBack() {
    if (!X.artistBack) X.artistBack = { open: X.open, cursor: S.cursor.spotify, cursorKey: X.cursorKey, scroll: parts.list.scrollTop };
  }
  function artistBack() {
    if (!X.artist) return;
    artistGeneration++; video.close();
    const back = X.artistBack;
    X.artist = null; X.artistBack = null; X.error = ''; X.open = back?.open || null;
    X.cursorKey = back?.cursorKey || ''; S.cursor.spotify = back?.cursor || 0;
    spRepaint(); parts.list.scrollTop = back?.scroll || 0;
    parts.list.focus();
  }
  async function openArtist(artist) {
    if (!/^[A-Za-z0-9]{22}$/.test(artist?.id || '')) return;
    saveArtistBack(); video.close();
    const generation = ++artistGeneration, gen = X.gen;
    X.artist = { id: artist.id, uri: `spotify:artist:${artist.id}`, name: artist.name || '', loading: true, releases: {} };
    X.open = null; X.cursorKey = ''; S.cursor.spotify = 0; X.error = ''; spRepaint();
    try {
      const data = await sp.list({ list: 'artist', id: artist.id });
      if (gen !== X.gen || generation !== artistGeneration) return;
      X.artist = { ...data, releases: {}, loading: false };
      spRepaint();
      await Promise.all(releaseGroups.map((group) => loadArtistReleases(group)));
    } catch (err) { if (gen === X.gen && generation === artistGeneration) { X.artist.loading = false; spFail(err); } }
  }
  async function loadArtistReleases(group, offset = 0) {
    const a = X.artist, gen = X.gen, generation = artistGeneration;
    if (!a?.id || a.releases[group]?.loading) return;
    const old = a.releases[group];
    a.releases[group] = { ...old, loading: true }; spRepaint();
    try {
      const page = await sp.list({ list: 'artist-releases', id: a.id, group, offset });
      if (gen !== X.gen || generation !== artistGeneration) return;
      a.releases[group] = { ...page, items: [...(offset ? old?.items || [] : []), ...page.items].filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i).slice(0, 20), loading: false };
    } catch (err) { if (gen !== X.gen || generation !== artistGeneration) return; a.releases[group] = { ...old, loading: false }; X.error = plainError(err); }
    spRepaint();
  }
  async function artistByName(name) {
    if (!name) return;
    if (!X.status?.connected) { spSay('connect Spotify to open artist pages'); return; }
    saveArtistBack();
    const generation = ++artistGeneration, gen = X.gen;
    X.artist = { name, loading: true, releases: {} }; X.open = null; X.cursorKey = ''; S.cursor.spotify = 0; spRepaint();
    try {
      const page = await sp.list({ list: 'search', q: name, offset: 0 });
      if (gen !== X.gen || generation !== artistGeneration) return;
      if (!page.artist || fold(page.artist.name) !== fold(name)) throw new Error('No matching artist found. Try searching their name.');
      await openArtist(page.artist);
    } catch (err) { if (gen === X.gen && generation === artistGeneration) { X.artist.loading = false; spFail(err); } }
  }
  async function loadAlbumInfo(coll) {
    if (X.albumInfo?.[coll.id]) return;
    const gen = X.gen;
    try {
      const info = await sp.list({ list: 'album-info', id: coll.id });
      if (gen !== X.gen) return;
      (X.albumInfo ||= {})[coll.id] = info; spRepaint();
    } catch { /* Tracks still work if an optional album header cannot be read. */ }
  }

  // find's rows: an album as the list has it, a track with its artist and album; the words typed marked wherever they are
  function marked(text, words) {
    let out = '', at = 0;
    for (const [a, b] of findMarks(text, words)) { out += `${esc(text.slice(at, a))}<mark>${esc(text.slice(a, b))}</mark>`; at = b; }
    return out + esc(text.slice(at));
  }
  function foundRow(row, i, now, words) {
    if (row.kind === 'album') {
      const a = row.album;
      return `<div class="lib-row album found" data-i="${i}" role="option">${cover(a.cover, 'small')}<span class="t"><b>${marked(a.album, words)}</b>${a.artist ? ` <em>· ${marked(a.artist, words)}</em>` : ''}</span><span class="d">${a.tracks.length}</span></div>`;
    }
    const t = row.track, on = !!now.track && now.track === t.path, by = [t.artist, row.album.album].filter(Boolean);
    return `<div class="lib-row track found${on ? ' on' : ''}" data-i="${i}" role="option" aria-selected="${on}"><span class="n">${on ? '▶' : '♪'}</span><span class="t">${marked(t.title, words)}${by.length ? ` <em>${by.map((x) => marked(x, words)).join(' · ')}</em>` : ''}</span><span class="d">${fmtDuration(t.ms)}</span></div>`;
  }
  const foundCount = () => {
    if (!finding()) return '';
    const { rows: r, total } = found(), n = (x) => Number(x).toLocaleString('en-US');
    return !total ? 'nothing found' : total > r.length ? `${n(r.length)} of ${n(total)}: type more` : `${n(total)} found`;
  };

  // The shelf: the last six albums played that are still in the folder, a small cover each over its name, above your music (not while
  // finding); ↑ from the list's first row steps onto it, ← → go along it, Enter or a click plays one, ↓ goes back to the list
  const shelfAlbums = () => (host.recent?.() || []).map((id) => S.albums.find((a) => a.id === id)).filter(Boolean);
  const shelfShown = () => S.section === 'music' && !finding() && shelfAlbums().length > 0;
  function paintShelf() {
    const show = shelfShown(), albums = show ? shelfAlbums() : [], now = host.playing(), playingAlbum = now.track && S.byPath.get(now.track);
    S.shelfSig = JSON.stringify(host.recent?.() || []);
    if (!show) S.onShelf = false;
    S.shelfAt = Math.max(0, Math.min(albums.length - 1, S.shelfAt));
    parts.shelf.hidden = !show;
    parts.tiles.innerHTML = albums.map((a, i) => `<button type="button" class="lib-tile${S.onShelf && i === S.shelfAt ? ' cursor' : ''}${playingAlbum === a ? ' on' : ''}" data-shelf="${i}" role="option" title="${esc(a.album)}${a.artist ? ` · ${esc(a.artist)}` : ''}">${cover(a.cover, 'tile')}<span class="nm">${esc(a.album)}</span><span class="by">${esc(a.artist || '')}</span></button>`).join('');
    coversIn(parts.tiles);
    parts.list.classList.toggle('off', S.onShelf); // (the list's cursor rests while the shelf has the keys)
  }
  function playShelf(i) {
    const a = shelfAlbums()[i];
    if (!a) return;
    S.openId = a.id;
    S.followPlaying = true;
    S.onShelf = false;
    host.play(a, null);
    S.cursor.music = 0;
    paintHead(); paintList(); paintArt();
    markCursor();
  }

  function emptyRow() {
    const nothing = !source.supported && source.kind === 'web';
    const text = S.scanning ? 'looking for music…' : nothing ? 'this browser can\'t open a folder: try Chrome or Edge, or drop audio files on the window' : S.error ? esc(S.error) : S.haveData ? `no music found in ${esc(S.folder)}: choose another folder` : 'choose the folder your music is in';
    return `<div class="lib-row choose" data-i="0" role="option"${S.scanning ? ' aria-disabled="true"' : ''}><span class="n">+</span><span class="t">${text}</span><span class="d"></span></div>`;
  }

  function paintList() {
    const keepScroll = parts.list.scrollTop, now = host.playing(), r = rows(), cur = cursor();
    if (S.section === 'scenes') parts.list.innerHTML = `<div class="lib-scenes">${r.map((row, i) => sceneCard(row, i)).join('')}</div>`;
    else if (S.section === 'spotify') parts.list.innerHTML = spList(r, now);
    else if (S.section === 'radio') parts.list.innerHTML = `${r.length === 1 ? `<div class="lib-note lib-line">paste a stream's address below (<a class="lib-stations" href="${STATIONS_PAGE}" target="_blank" rel="noopener">a few stations publish theirs</a>)</div>` : ''}${r.map((row, i) => (row.kind === 'add' ? `<div class="lib-row add" data-i="${i}" role="option"><span class="n">+</span><span class="t"><input type="url" class="lib-address" placeholder="paste a stream's address, then enter" aria-label="a radio stream's address" autocomplete="off" spellcheck="false"></span><span class="d"></span></div>` : stationRow(row, i, now))).join('')}`;
    else if (finding()) {
      const words = findWords(S.find.q);
      parts.list.innerHTML = r.length ? r.map((row, i) => foundRow(row, i, now, words)).join('') : `<div class="lib-note lib-line">nothing in your music has ${words.length > 1 ? 'all of those words' : 'that'}: a title, an artist or an album, any part of one</div>`;
    } else { const back = resumed(); parts.list.innerHTML = r.map((row, i) => (row.kind === 'track' ? trackRow(row, i, now, back) : row.kind === 'album' ? albumRow(row, i) : emptyRow())).join(''); }
    parts.count.textContent = foundCount();
    paintShelf();
    parts.list.scrollTop = keepScroll;
    markCursor(cur, false);
    coversIn(parts.list);
    S.listSig = listSig();
    paintGuide();
  }

  // the row the cursor is on is outlined (the one playing is the inverted one); in view
  function markCursor(i = cursor(), scroll = true) {
    if (S.section === 'spotify') { const key = spotifyKey(rows()[i]); if (key !== X.cursorKey) { X.bigFrom = 'cursor'; X.collFirst = false; } X.cursorKey = key; paintBig(); }
    for (const el of parts.list.querySelectorAll('.cursor')) el.classList.remove('cursor');
    const el = parts.list.querySelector(`[data-i="${i}"]`);
    el?.classList.add('cursor');
    if (el && scroll) el.scrollIntoView({ block: 'nearest' });
  }

  function paintKeys() {
    const k = host.key();
    const more = S.section === 'music' ? '←→ fold' : S.section === 'scenes' ? '←→ move' : S.section === 'spotify' ? '←→ open' : '';
    const items = S.find ? ['esc ends find', '↑↓ pick', 'enter plays', 'a click on an album opens it', `${k} library`]
      : [`${k} library`, S.section === 'spotify' && X.artist ? 'esc back' : 'esc closes', '↑↓ pick', 'enter plays', ...(S.section === 'music' ? [`${FIND_KEY} find`] : []), ...(more ? [more] : []), 'tab sections', ...(S.section === 'spotify' ? ['A artist', 'V preview', ...(X.status?.connected ? ['Q queue'] : [])] : ['shift+R repeat', 'shift+S shuffle']), ...(coverSection() ? ['shift+C cover'] : [])];
    parts.keys.innerHTML = items.map((t, i) => `<span>${i ? ' · ' : ''}${esc(t)}</span>`).join('');
  }

  const paintAll = () => { paintTabs(); paintHead(); paintNow(); paintMeta(); paintList(); paintKeys(); paintArt(); paintBig(); };

  // ---------------------------------------------------------------- the clock, and what is playing (a few times a second)

  // (the panel's wall clock, and below it when the folder was last scanned: wall time, not a picture's)
  const clockText = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase();
  let clockTimer = 0;
  let toneAt = 0;
  // (the logo is white or black, whichever reads on the page's background as the theme has it now: looked at about once a second)
  const tickTone = () => { const t = Date.now(); if (t - toneAt < 900) return; toneAt = t; root.dataset.tone = logoTone(win.getComputedStyle(doc.documentElement).getPropertyValue('--bg')); };
  const tickClock = () => { parts.clock.textContent = clockText(); parts.live.textContent = host.live() ? '● LIVE' : '○ IDLE'; tickTone(); };

  // what makes the list look different from how it was painted: what is playing, the stations, the scenes and which is on
  function listSig() {
    const p = host.playing();
    if (S.section === 'spotify') return JSON.stringify([sp.links(), p.title, p.artist, p.track]); // (a link named, a song that began)
    if (S.section === 'radio') return JSON.stringify([p.radio, host.stations()]);
    if (S.section === 'scenes') return JSON.stringify([host.scenes().user, host.scenes().presets.length, [...host.scenes().presets, ...host.scenes().user].map((s) => host.sceneOn(s))]);
    return p.track || '';
  }
  function update() {
    if (!S.open) return;
    if (S.lookSig !== host.coverLook?.()) { paintAll(); return; } // (a scene or Ctrl+K changed the shared look)
    tickClock();
    const p = host.playing(), nowSig = `${p.id}|${p.ms}|${p.stoppable}`;
    if (nowSig !== S.nowSig) { S.nowSig = nowSig; paintNow(); }
    // (a new song, or its cover coming in a moment after its title: the spotify tab's big cover goes to it)
    const artSig = `${p.id}|${(p.art || '').length}`;
    if (artSig !== X.artSig) { const was = X.artSig; X.artSig = artSig; if (was !== undefined && p.art) { X.bigFrom = 'playing'; if (S.section === 'spotify') paintBig(); } }
    if (modes() !== S.modesSig) paintMeta(); // (changed from Ctrl+K)
    if (JSON.stringify(host.recent?.() || []) !== S.shelfSig) paintShelf(); // (an album played: first on the shelf)
    if (!S.typing && listSig() !== S.listSig) {
      if (S.section === 'spotify') { spRepaint(); S.listSig = listSig(); return; }
      const before = S.openId;
      if (S.section === 'music' && p.track) { const a = S.byPath.get(p.track); if (a && S.followPlaying && a.id !== S.openId) { S.openId = a.id; paintHead(); paintArt(); paintBig(); } }
      if (S.section === 'music' && before === S.openId) {
        // The albums and their covers have not changed: only the track marks (and a resumed position) have.
        const back = resumed(), words = finding() ? findWords(S.find.q) : null;
        rows().forEach((row, i) => {
          if (row.kind !== 'track') return;
          const el = parts.list.querySelector(`[data-i="${i}"]`);
          if (el) el.outerHTML = words ? foundRow(row, i, p, words) : trackRow(row, i, p, back);
        });
        paintShelf();
        markCursor(cursor(), false);
        S.listSig = listSig();
      } else paintList();
    }
  }

  // ---------------------------------------------------------------- the tracks

  // a cheap fingerprint of what a scan gave, so one that found nothing new repaints nothing
  function signatureOf(tracks, covers) {
    let h = 2166136261;
    const add = (s) => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); };
    for (const t of tracks) add(`${t.path}|${t.title}|${t.artist}|${t.albumArtist}|${t.album}|${t.track}|${t.disc}|${t.compilation ? 1 : ''}|${t.ms}|${t.cover}\n`); // (everything groupAlbums goes by)
    add(Object.keys(covers).join(','));
    return `${tracks.length}:${h >>> 0}`;
  }
  function setData({ folder, tracks, covers }) {
    S.folder = folder ?? source.folder;
    S.haveData = true;
    const sig = signatureOf(tracks, covers);
    if (sig === S.sig) { paintMeta(); return; }
    const old = S.section === 'music' && !finding() ? rows()[cursor()] : null;
    S.sig = sig;
    S.covers = covers;
    S.tracks = tracks.length;
    S.albums = groupAlbums(tracks.map(makeTrack));
    S.byPath = new Map(S.albums.flatMap((a) => a.tracks.map((t) => [t.path, a])));
    const p = host.playing(), playing = p.track && S.byPath.get(p.track), back = !S.haveAlbums && resumed();
    if (back) S.openId = back.album.id; // (the first list after a restart: the album you were playing, the cursor on its track)
    else if (!S.albums.some((a) => a.id === S.openId)) S.openId = (playing || S.albums[0])?.id || null;
    S.cursor.music = finding() ? 0 : back ? back.index : keepCursor(old, musicRows(S.albums, S.openId), S.cursor.music);
    S.haveAlbums = true;
    paintAll();
  }

  // the scan that is going, as a promise that ends with it however it ends (what went wrong is S.error): a folder chosen waits for it
  let running = Promise.resolve();
  function scan() {
    if (S.scanning) return Promise.resolve();
    return (running = readFolder());
  }
  async function readFolder() {
    S.scanning = true;
    S.error = '';
    S.progress = null;
    paintMeta();
    if (S.open && S.section === 'music' && !S.albums.length) { paintHead(); paintList(); } // (the row that asks for a folder now says it is looking, and is shut)
    try {
      setData(await source.scan((p) => { S.progress = p; if (S.open && S.section === 'music') paintProgress(); }));
      S.scannedAt = Date.now();
    } catch (err) {
      if (!/stopped/.test(String(err?.message))) S.error = `could not read the folder: ${String(err?.message || err).replace(/^Error invoking remote method '[^']*': (Error: )?/, '').replace(/^refused: /, '')}`;
    } finally { S.scanning = false; if (S.open) { paintMeta(); if (!S.albums.length) { paintHead(); paintList(); } } }
  }

  // the cached list at once, then a scan (unless there was one a minute ago)
  async function load() {
    try {
      const have = source.kind === 'desktop' ? await source.start() : true;
      if (!S.haveData) { const cached = await source.cached(); if (cached) setData(cached); }
      if (have && source.kind === 'desktop' && Date.now() - S.scannedAt > 60000) await scan();
      else if (source.kind === 'web' && source.folder && !S.haveData) await scan();
      if (S.open && !S.albums.length) { paintHead(); paintList(); paintMeta(); }
    } catch (err) { S.error = String(err?.message || err); paintMeta(); }
  }

  // a word on the meta line for three seconds, over what it says
  let noteTimer = 0;
  function notice(text) {
    S.note = text;
    if (S.open) paintMeta();
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { S.note = ''; if (S.open) paintMeta(); }, 3000);
  }

  async function choose() {
    if (source.kind === 'web' && !source.supported) { host.say('this browser can\'t open a folder: try Chrome or Edge'); return; }
    // (not while a scan runs: the folder button is shut then, and the row that asks for a folder and Ctrl+K come here; Ctrl+K opens the panel
    // to ask, so it says why on the panel's line for a moment, where the header that says the rest is hidden under the panel)
    if (S.scanning) { notice('still reading the folder: choose another once it is read'); return; }
    try {
      const label = await source.choose();
      if (label === null) return;
      closeFind(false);
      S.folder = label;
      S.sig = '';
      S.haveData = false;
      S.albums = [];
      S.openId = null;
      S.cursor.music = 0;
      paintAll();
      await running; // (a scan of the folder before may be going, begun while the dialog was up: picking stopped it, and the new folder's waits till it has ended)
      await scan();
    } catch (err) { host.fail(err); }
  }

  // ---------------------------------------------------------------- the keys

  function setSection(id) {
    if (id === S.section) return;
    video.close();
    finishInput(false);
    closeFind(false);
    S.onShelf = false;
    S.section = id;
    searchForm.hidden = id !== 'spotify';
    paintTabs(); paintHead(); paintMeta(); paintList(); paintKeys(); paintArt(); paintBig();
    S.listSig = listSig();
    markCursor();
    if (id === 'spotify') spEnter();
  }
  const columns = () => { const grid = parts.list.querySelector('.lib-scenes'); return grid ? Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(' ').length) : 1; };

  function move(delta) {
    if (S.onShelf) { if (delta > 0) { S.onShelf = false; paintShelf(); markCursor(); } return; }
    if (delta === -1 && S.section === 'music' && cursor() === 0 && shelfShown()) { S.onShelf = true; paintShelf(); return; } // (one up from the top: the shelf; Home and Page Up stay in the list)
    S.cursor[S.section] = moveCursor(rows().length, S.cursor[S.section], delta);
    markCursor();
  }
  function side(dir) {
    if (S.onShelf) { S.shelfAt = Math.max(0, Math.min(shelfAlbums().length - 1, S.shelfAt + dir)); paintShelf(); return; }
    if (S.section === 'scenes') { move(dir); return; }
    if (S.section === 'spotify') { spSide(dir); return; }
    if (S.section !== 'music') return;
    const r = rows(), change = dir > 0 ? unfold(S.albums, r, cursor()) : fold(S.albums, r, cursor());
    if (!change) return;
    S.openId = change.openId;
    S.cursor.music = change.cursor;
    S.followPlaying = false;
    paintHead(); paintList(); paintArt();
    markCursor();
  }

  function activate() {
    if (S.onShelf) { playShelf(S.shelfAt); return; }
    const row = rows()[cursor()];
    if (!row) return;
    try {
      if (row.kind === 'back') artistBack();
      else if (row.kind === 'artist') openArtist(row.artist);
      else if (row.kind === 'artistplay' || row.kind === 'artistlink') spOpenLinkExternal(X.artist.uri);
      else if (row.kind === 'artistmore') loadArtistReleases(row.releaseGroup, X.artist.releases[row.releaseGroup]?.next || 0);
      else if (row.kind === 'track') { const back = resumed(); host.play(row.album, row.index, back && back.album === row.album && back.index === row.index ? back.at : 0); }
      else if (row.kind === 'album') {
        S.openId = row.album.id;
        S.cursor.music = 0;
        S.followPlaying = true;
        host.play(row.album, null);
        paintHead(); paintList(); paintArt();
      } else if (row.kind === 'choose') choose();
      else if (row.kind === 'station') host.playStation(row.station.url);
      else if (row.kind === 'add') parts.list.querySelector('.lib-address')?.focus();
      else if (row.kind === 'link' || row.kind === 'client') beginInput(parts.list.querySelector(`input[data-field="${row.kind}"]`));
      else if (row.kind === 'saved') spOpenLink(row.link.uri);
      else if (row.kind === 'coll' || row.kind === 'strack') spPlayRow(row);
      else if (row.kind === 'more') spMore(row);
      else if (row.kind === 'disconnect') spDisconnect();
      else if (row.kind === 'save') {
        const scene = host.saveScene();
        S.renaming = scene.id;
        paintHead();
        S.cursor.scenes = rows().findIndex((r) => r.scene === scene || r.scene?.id === scene.id);
        paintList();
        markCursor();
        beginInput();
      } else if (row.kind === 'scene') host.applyScene(row.scene);
    } catch (err) { host.fail(err); }
  }

  // Find (Ctrl+F, ⌘F on a Mac, or the find button): a line over the list, and what is typed there narrows your music to the albums and the
  // tracks that have every word, as you type. Esc ends it: the list as it was, the cursor where it was.
  function openFind() {
    if (S.section === 'spotify') { searchInput.focus(); searchInput.select(); return; }
    if (S.section !== 'music') setSection('music');
    if (!S.find) { S.find = { q: '', from: S.cursor.music }; parts.find.hidden = false; paintKeys(); }
    parts.q.focus();
    parts.q.select();
  }
  function closeFind(repaint = true) {
    if (!S.find) return;
    S.cursor.music = S.find.from;
    S.find = null;
    parts.find.hidden = true;
    parts.q.value = '';
    parts.q.blur();
    if (repaint) { paintList(); paintKeys(); markCursor(); }
  }
  function findInput() {
    if (!S.find) return;
    if (!finding()) S.find.from = S.cursor.music;
    S.find.q = parts.q.value;
    S.cursor.music = finding() ? 0 : S.find.from;
    if (finding()) parts.list.scrollTop = 0;
    paintList();
    markCursor();
  }
  // a click on an album that find listed: find ends, and that album is open in the list, the cursor on its first track
  function openFromFind(album) {
    closeFind(false);
    S.openId = album.id;
    S.cursor.music = 0;
    S.followPlaying = false;
    paintHead(); paintList(); paintKeys(); paintArt();
    markCursor();
  }
  // the find line's keys: up and down (and the page keys) go through what was found, Enter plays it, Esc ends find, Tab the next
  // section; anything else is typed into the line, not the page's keys
  function findKey(e) {
    const k = e.key, take = (fn) => { e.preventDefault(); e.stopImmediatePropagation(); fn(); };
    if (k === 'Escape') take(() => closeFind());
    else if (k === 'ArrowDown' || k === 'ArrowUp') take(() => move(k === 'ArrowDown' ? 1 : -1));
    else if (k === 'PageDown' || k === 'PageUp') take(() => move(k === 'PageDown' ? 8 : -8));
    else if (S.section === 'spotify' && k.toLowerCase() === 'a') take(() => { const r = rows()[cursor()]; if (r?.kind === 'artist') openArtist(r.artist); else if (r?.track?.artistRefs?.[0]) openArtist(r.track.artistRefs[0]); else if (r?.track?.by) artistByName(r.track.by); });
    else if (S.section === 'spotify' && k.toLowerCase() === 'v') take(() => spVideo(rows()[cursor()]));
    else if (S.section === 'spotify' && X.status?.connected && k.toLowerCase() === 'q') take(() => { if (!e.repeat) spQueue(rows()[cursor()]); }); // (not connected: Q stays the page's hush)
    else if (k === 'Enter') take(() => { if (!e.repeat) activate(); });
    else if (k === 'Tab') take(() => setSection(nextSection(S.section, e.shiftKey ? -1 : 1)));
    else e.stopPropagation();
  }

  // an input in the list (the radio's address, a scene's name) takes the keys itself
  function beginInput(input = parts.list.querySelector('.lib-rename, .lib-address')) {
    if (!input) return;
    S.typing = true;
    input.focus();
    input.select?.();
  }
  function finishInput(commit, from = null) {
    const here = from || doc.activeElement; // (the field the keys went to: the spotify section has two)
    const input = here && parts.list.contains?.(here) && here.matches?.('.lib-rename, .lib-address') ? here : parts.list.querySelector('.lib-rename, .lib-address');
    const wasTyping = S.typing;
    S.typing = false;
    if (!wasTyping) return;
    const renaming = S.renaming, value = input?.value ?? '';
    S.renaming = null;
    input?.blur?.();
    if (input?.classList.contains('lib-rename')) {
      if (commit && renaming) host.renameScene(renaming, value);
      paintHead(); paintList();
    } else if (input?.dataset.field === 'link') {
      if (commit && value.trim()) spOpenLink(value); else X.draft.link = value;
    } else if (input?.dataset.field === 'client') {
      if (commit && value.trim()) spConnect(value.trim()); else X.draft.client = value;
    } else if (commit && value.trim()) {
      Promise.resolve(host.addStation(value)).then(() => { input.value = ''; update(); }, host.fail);
    }
    if (X.dirty) { X.dirty = false; spRepaint(); }
    markCursor();
  }

  const cycleRepeat = () => { host.say(host.setRepeat(nextRepeat(host.repeat()))); paintMeta(); };
  const toggleCover = () => { host.say(host.setCoverLook(nextCover(look()))); paintAll(); paintShelf(); };
  const toggleShuffle = () => { host.say(host.setShuffle(!host.shuffle())); paintMeta(); };

  function deleteKey() {
    const row = rows()[cursor()];
    if (row?.kind === 'scene' && row.user) askDelete(row.scene.id);
  }
  function askDelete(id) {
    if (S.armed !== id) { S.armed = id; setTimeout(() => { if (S.armed === id) { S.armed = null; if (S.open && !S.typing) paintList(); } }, 3000); paintList(); return; }
    S.armed = null;
    host.deleteScene(id);
    paintHead(); paintList();
  }
  function renameKey() {
    const row = rows()[cursor()];
    if (row?.kind !== 'scene' || !row.user) return;
    S.renaming = row.scene.id;
    paintList();
    markCursor();
    beginInput();
  }

  function onKey(e) {
    if (!S.open || host.blocked()) return;
    if (video.isOpen) { video.key(e); e.stopImmediatePropagation(); return; }
    if (e.target?.closest?.('.lib-sp-search')) return;
    // Ctrl+F or ⌘F: find in your music (over the library, not a browser's own find bar)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); e.stopImmediatePropagation(); openFind(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target?.closest?.('.lib-find')) { findKey(e); return; }
    if (S.typing || (e.target?.closest && e.target.closest('.lib-list input'))) {
      if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); finishInput(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); finishInput(false); }
      else e.stopPropagation(); // (typed into the field: not the page's keys)
      return;
    }
    const k = e.key, take = (fn) => { e.preventDefault(); e.stopImmediatePropagation(); fn(); };
    const scenes = S.section === 'scenes';
    if (k === 'Escape') take(S.section === 'spotify' && X.artist ? artistBack : S.find ? () => closeFind() : close); // (with find's line open, Esc ends find first)
    else if (k === 'ArrowDown' || k === 'ArrowUp') take(() => move((k === 'ArrowDown' ? 1 : -1) * (scenes ? columns() : 1)));
    else if (k === 'ArrowRight' || k === 'ArrowLeft') take(() => side(k === 'ArrowRight' ? 1 : -1));
    else if (k === 'Home' || k === 'End') take(() => { if (S.onShelf) { S.onShelf = false; paintShelf(); } move(k === 'Home' ? -1e9 : 1e9); });
    else if (k === 'PageDown' || k === 'PageUp') take(() => move((k === 'PageDown' ? 1 : -1) * 8 * (scenes ? columns() : 1)));
    else if (S.section === 'spotify' && k.toLowerCase() === 'a') take(() => { const r = rows()[cursor()]; if (r?.kind === 'artist') openArtist(r.artist); else if (r?.track?.artistRefs?.[0]) openArtist(r.track.artistRefs[0]); else if (r?.track?.by) artistByName(r.track.by); });
    else if (S.section === 'spotify' && k.toLowerCase() === 'v') take(() => spVideo(rows()[cursor()]));
    else if (S.section === 'spotify' && X.status?.connected && k.toLowerCase() === 'q') take(() => { if (!e.repeat) spQueue(rows()[cursor()]); }); // (not connected: Q stays the page's hush)
    else if (k === 'Enter') take(() => { if (!e.repeat) activate(); });
    else if (k === 'Tab') take(() => setSection(nextSection(S.section, e.shiftKey ? -1 : 1)));
    else if (e.shiftKey && k.toLowerCase() === 'r') take(cycleRepeat); // (Shift+R and Shift+S: the queue's modes; R and S stay the page's)
    else if (e.shiftKey && k.toLowerCase() === 's') take(toggleShuffle);
    else if (e.shiftKey && k.toLowerCase() === 'c' && coverSection()) take(toggleCover);
    else if (scenes && (k === 'Delete' || k === 'Backspace')) take(deleteKey);
    else if (scenes && k === 'F2') take(renameKey);
    // anything else is the page's own: T, Y, V and the rest still work over the library
  }
  win.addEventListener('keydown', onKey, true);

  parts.tabs.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.classList.contains('lib-findbtn')) openFind();
    else if (b.classList.contains('lib-coverbtn')) { toggleCover(); b.blur(); }
    else { setSection(b.dataset.section); b.blur(); }
  });
  parts.q.addEventListener('input', findInput);
  parts.tiles.addEventListener('click', (e) => { const t = e.target.closest('[data-shelf]'); if (t) { t.blur(); playShelf(Number(t.dataset.shelf)); } });
  parts.meta.addEventListener('click', (e) => {
    const m = e.target.closest('.lib-mode');
    if (m) { if (m.dataset.do === 'repeat') cycleRepeat(); else toggleShuffle(); m.blur(); return; }
    if (e.target.closest('.lib-folder') && S.section === 'music' && !S.scanning) choose();
  });
  parts.now.addEventListener('click', (e) => { if (e.target.closest('[data-now-artist]')) artistByName(host.playing().artist); else if (e.target.closest('.stop')) host.stop(); });
  // "on Spotify" over an open collection plays it in the Spotify app (the link back to Spotify that its guidelines ask for)
  parts.head.addEventListener('click', (e) => {
    if (e.target.closest('[data-do="artistspotify"]')) { spOpenLinkExternal(X.artist.uri); return; }
    const playAll = e.target.closest('[data-do="playall"]'), open = playAll && spOpenColl();
    if (open) { playAll.blur(); spPlayRow({ kind: 'coll', coll: open }); return; }
    const mark = e.target.closest('[data-do="onspotify"]'), coll = mark && spOpenColl();
    if (coll?.uri) { mark.blur(); sp.open(coll.uri, parseLink(coll.uri)).then(() => spSay('on Spotify'), (err) => { X.error = plainError(err); spRepaint(); }); }
  });
  parts.list.addEventListener('click', (e) => {
    if (e.target.closest('input')) return;
    // (the station list: in the app, in the browser, as the window itself never navigates; a page's link opens a tab)
    if (e.target.closest('.lib-stations')) { if (host.openStations) { e.preventDefault(); host.openStations(); } return; }
    const copy = e.target.closest('[data-do="copy"]');
    if (copy) { copy.blur(); spCopy(copy.dataset.text); return; }
    const go = e.target.closest('[data-do="guide"]');   // (the way in: back, next, or a step's number)
    if (go) {
      go.blur(); X.guide = Math.max(0, Math.min(SPOTIFY_GUIDE.length - 1, Number(go.dataset.step) || 0)); spRepaint();
      // (the guide is taller than the five lines it took over from: with pasted links over it, on a window of an ordinary height, the
      // Client ID's field lay under the list's edge, and the last step says "the box below". What the step is about is brought into
      // view: the field on the last step, the step itself on the others)
      (X.guide === SPOTIFY_GUIDE.length - 1 ? parts.list.querySelector?.('input[data-field="client"]') : parts.list.querySelector?.('.lib-guide'))?.scrollIntoView?.({ block: 'nearest' });
      return;
    }
    const dash = e.target.closest('[data-do="dashboard"]');   // (step 1's page, opened for the listener: one less address to type)
    if (dash) { dash.blur(); Promise.resolve().then(() => sp.dashboard()).catch((err) => { X.error = plainError(err); spRepaint(); }); return; }
    const el = e.target.closest('[data-i]');
    if (!el) return;
    S.cursor[S.section] = Number(el.dataset.i);
    markCursor(S.cursor[S.section], false);
    const act = e.target.closest('[data-do]')?.dataset.do, row = rows()[S.cursor[S.section]];
    if (act === 'artist') { const b = e.target.closest('[data-artist-id]'); openArtist({ id: b.dataset.artistId, name: b.dataset.artistName }); return; }
    if (act === 'artist-name') { artistByName(e.target.closest('[data-name]').dataset.name); return; }
    if (act === 'video') { spVideo(row); return; }
    if (act === 'queue') { spQueue(row); return; }
    if (act === 'rename') { renameKey(); return; }
    if (act === 'delete') { if (row?.kind === 'scene') askDelete(row.scene.id); return; }
    if (row?.kind === 'album') { if (finding()) openFromFind(row.album); else side(1); } // (a click on a folded album opens it; Enter plays it)
    else if (row?.kind === 'coll') spToggle(row); // (and so does a click on a playlist or an album of Spotify's)
    else activate();
  });
  // a pointer-picked row has no focus for the keys to follow; and a field that is left, by Tab or by a click on another control as much as by a
  // click on nothing, is typed in no more (else the arrow keys stay swallowed and the first Esc is spent on ending a typing that has ended)
  // (the cursor goes to the row of the field that has the keys: a click into one is a pick of its row, as a click on any row is)
  parts.list.addEventListener('focusin', (e) => {
    if (!e.target.matches?.('.lib-address, .lib-rename')) return;
    S.typing = true;
    const row = e.target.closest?.('[data-i]');
    if (row) { S.cursor[S.section] = Number(row.dataset.i); markCursor(S.cursor[S.section], false); }
  });
  parts.list.addEventListener('focusout', (e) => { if (S.typing && e.target.matches?.('.lib-address, .lib-rename')) finishInput(e.target.matches('.lib-address') ? false : true, e.target); });

  let resizeTimer = 0;
  // the mini player turned on or off: its big cover is the song playing (spArtSrc), so it's drawn again at once, not only if the window
  // happens to be resized (Nov 14 walk: the mini player kept the artist page's picture till a resize)
  if (typeof win.MutationObserver === 'function' && doc.body) {
    let wasMini = doc.body.classList.contains('mini');
    new win.MutationObserver(() => { const mini = doc.body.classList.contains('mini'); if (mini === wasMini) return; wasMini = mini; if (S.open) { S.artKey = ''; paintArt(); paintBig(); } }).observe(doc.body, { attributes: true, attributeFilter: ['class'] });
  }
  win.addEventListener('resize', () => { if (!S.open) return; clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { S.artKey = ''; paintArt(); paintBig(); }, 150); }); // (paintBig too: the mini player's cover is the song playing)

  // ---------------------------------------------------------------- open and close

  function open(section) {
    if (S.open) { if (section) setSection(section); return; }
    S.open = true;
    S.followPlaying = true;
    X.linksAll = false; // (the pasted links folded again each time the library opens)
    if (section) S.section = section;
    root.hidden = false;
    doc.body.classList.add('library-open');
    tickClock();
    clockTimer = setInterval(tickClock, 1000);
    const p = host.playing(), playing = p.track && S.byPath.get(p.track), back = !playing && resumed();
    if (playing || back) S.openId = (playing || back.album).id;
    if (S.section === 'music' && (playing || back)) S.cursor.music = Math.max(0, rows().findIndex((r) => r.kind === 'track' && r.track.path === (playing ? p.track : back.album.tracks[back.index].path)));
    S.nowSig = '';
    paintAll();
    load();
    if (S.section === 'spotify') spEnter();
  }
  function close() {
    if (!S.open) return;
    finishInput(false);
    closeFind(false);
    video.close();
    S.open = false;
    X.error = ''; S.note = ''; clearTimeout(noteTimer); // (Spotify's error and the note end with the library: one still up the next time it opens was about a moment that had passed)
    clearInterval(clockTimer);
    root.hidden = true;
    doc.body.classList.remove('library-open');
  }

  // find from outside (Ctrl+K): the library opens on your music, its find line ready
  const find = () => { if (!S.open) open('music'); openFind(); };

  return { open, close, toggle: (section) => (S.open ? close() : open(section)), update, scan, choose, find, load, paintAll, get isOpen() { return S.open; }, get section() { return S.section; }, rows, state: S };
}
