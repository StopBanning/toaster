// Three camera looks (K) that the music works, drawn by the camera layer (createWebcam in visuals.js) on its own
// canvas, so they cost what the plain camera costs: no graphics context or layer of their own.
// - thermal: a heat camera's palette, you hot and the room cold (the cut-out's person mask, where it's found), the
//   song's loudness raising your heat: a loud chorus takes you to white, a breakdown cools you to purple.
// - pixel sort: each column's bright runs sorted by brightness into streaks on the hits, the bass setting how long
//   they run, full on a drop; between hits the picture settles back.
// - nokia: the picture as an old phone's 1-bit LCD, 84 cells across, its green backlight flashing on the kick.
// Plain functions, so the tests can run them.

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

// ---------------------------------------------------------------- thermal

// The heat camera's palette, cold to hot: near-black blue, blue, violet, magenta-red, orange, yellow, white.
export const HEAT_STOPS = [
  [0, [3, 4, 26]], [0.16, [16, 24, 120]], [0.32, [92, 26, 160]], [0.48, [196, 32, 112]],
  [0.62, [240, 86, 24]], [0.76, [255, 172, 20]], [0.9, [255, 238, 128]], [1, [255, 255, 255]],
];
// 256 entries of r, g, b
export function heatLut() {
  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    let k = 1;
    while (k < HEAT_STOPS.length - 1 && HEAT_STOPS[k][0] < v) k++;
    const [a, ca] = HEAT_STOPS[k - 1], [b, cb] = HEAT_STOPS[k], f = clamp((v - a) / (b - a), 0, 1);
    for (let c = 0; c < 3; c++) lut[i * 3 + c] = Math.round(ca[c] + (cb[c] - ca[c]) * f);
  }
  return lut;
}

// The heat of each pixel (0-255, into out) from its light level (lum, 0-255) and how much of it is a person
// (person, 0-255, or null before the segmenter's first mask: then the light alone). loud (0-1): the song's
// loudness, which heats the person most and the room a little. Softened after (a heat camera's picture is soft).
export function thermalHeat(lum, person, w, h, loud, out, tmp) {
  const n = w * h;
  for (let i = 0; i < n; i++) {
    const l = lum[i] / 255;
    let v;
    if (person) {
      const p = person[i] / 255;
      // the room: cold, its lights a little warmer; you: warm, hotter where you're lit (a face, hands), and the louder
      // the hotter: a quiet stretch violet, an ordinary one orange, a loud one yellow to white
      v = (1 - p) * (0.05 + 0.32 * l + 0.08 * loud) + p * (0.28 + 0.5 * l + 0.55 * loud);
    } else v = 0.06 + 0.62 * l + 0.3 * loud * l;
    tmp[i] = clamp(v, 0, 1) * 255;
  }
  blur(tmp, out, w, h, 1);
  return out;
}

// a box blur of radius r, across (a -> b) then down (b -> a), twice: nearly a gaussian. Ends in b.
function blur(a, b, w, h, r) {
  const inv = 1 / (2 * r + 1);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let s = 0;
      for (let x = -r; x <= r; x++) s += a[row + clamp(x, 0, w - 1)];
      for (let x = 0; x < w; x++) {
        b[row + x] = s * inv;
        s += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let y = -r; y <= r; y++) s += b[clamp(y, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = s * inv;
        s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
      }
    }
  }
  b.set(a.subarray(0, w * h));
}

// ---------------------------------------------------------------- pixel sort

// px: RGBA pixels, w x h. In each column, the runs of pixels at least lo bright (0-255, by their light) are sorted
// by brightness, dark at the top and bright at the bottom, a run cut every maxLen pixels. keys: a scratch
// Uint32Array of at least h. Returns how many pixels were sorted.
export function sortColumns(px, w, h, lo, maxLen, keys, col) {
  if (maxLen < 2) return 0;
  let sorted = 0;
  for (let x = 0; x < w; x++) {
    // the column's pixels and their light (packed: light in the top byte, the row under it)
    for (let y = 0; y < h; y++) {
      const i = (y * w + x) * 4;
      col[y] = (px[i] << 24) | (px[i + 1] << 16) | (px[i + 2] << 8) | 255;
      keys[y] = (((px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8) << 16) | y;
    }
    let y = 0;
    while (y < h) {
      if (keys[y] >>> 16 < lo) { y++; continue; }
      let end = y;
      while (end < h && keys[end] >>> 16 >= lo && end - y < maxLen) end++;
      if (end - y > 1) {
        const run = keys.subarray(y, end);
        run.sort();
        for (let k = y; k < end; k++) {
          const c = col[keys[k] & 0xffff], i = (k * w + x) * 4;
          px[i] = c >>> 24; px[i + 1] = (c >>> 16) & 255; px[i + 2] = (c >>> 8) & 255;
        }
        sorted += end - y;
      }
      y = end;
    }
  }
  return sorted;
}

// How far the sort goes (0-1) to the threshold and the longest run, for the picture px (RGBA, h high). The threshold
// is a share of the picture, not a fixed light (a dark room would hardly sort): the brightest 15% at a light hit, up
// to 85% at a drop's full reach.
export function sortReach(amount, h, px, hist = new Uint32Array(256)) {
  const a = clamp(amount, 0, 1);
  hist.fill(0);
  let n = 0;
  for (let i = 0; i < px.length; i += 16) { hist[(px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8]++; n++; }
  let want = n * (0.15 + 0.7 * a), lo = 256;
  while (lo > 0 && want > 0) want -= hist[--lo];
  return { lo, maxLen: Math.round(a * h * 0.95) };
}

// ---------------------------------------------------------------- nokia

// The LCD's size for a picture w x h: 84 cells across, as many rows as keep them square (48 for 16:9).
export const lcdSize = (w, h) => ({ cols: 84, rows: clamp(Math.round((84 * h) / w), 8, 160) });

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
// lum (0-255, sw x sh) averaged into cols x rows cells, its levels stretched between its darker and brighter
// parts, and dithered to 1 bit: out[i] 1 where the LCD's pixel is on (dark). cells: a Float32Array scratch.
export function lcdBits(lum, sw, sh, cols, rows, out, cells) {
  let lo = 1, hi = 0, sum = 0;
  for (let j = 0; j < rows; j++) {
    const ya = Math.floor((j * sh) / rows), yb = Math.max(ya + 1, Math.floor(((j + 1) * sh) / rows));
    for (let i = 0; i < cols; i++) {
      const xa = Math.floor((i * sw) / cols), xb = Math.max(xa + 1, Math.floor(((i + 1) * sw) / cols));
      let s = 0, n = 0;
      for (let y = ya; y < yb && y < sh; y++) for (let x = xa; x < xb && x < sw; x++) { s += lum[y * sw + x]; n++; }
      const v = n ? s / n / 255 : 0;
      cells[j * cols + i] = v;
      sum += v;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  // a threshold at the picture's average (a dark room still shows its shapes), dithered only close to it: bold
  // shapes, as the phone's own pictures were, with a little texture where the light turns
  const span = Math.max(0.2, hi - lo), mid = (sum / (cols * rows) - lo) / span;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const v = (cells[j * cols + i] - lo) / span;
      out[j * cols + i] = v < mid + (BAYER[(j & 3) * 4 + (i & 3)] - 0.5) * 0.25 ? 1 : 0;
    }
  }
  return out;
}

// The LCD's colours at a backlight of b (0 off, 1 full): the glass (lit green, dull olive unlit) and its pixels.
export function lcdColours(b) {
  const x = clamp(b, 0, 1), mix = (u, l) => u.map((c, k) => Math.round(c + (l[k] - c) * x));
  const glass = mix([70, 84, 50], [176, 236, 104]), ink = mix([26, 32, 20], [28, 44, 22]);
  // (the gap between two pixels that are on: nearly as dark, so a dark shape reads solid with a faint grid)
  return { glass, ink, ghost: ink.map((c, k) => Math.round(c + (glass[k] - c) * 0.3)) };
}

// Paints the LCD into img (ImageData-like: data, width, height): each cell k pixels with a one-pixel gap, a pixel
// that's on casting a faint shadow into its gap, as an LCD's do.
export function paintLcd(img, bits, cols, rows, k, b) {
  const { glass, ink, ghost } = lcdColours(b), W = img.width, H = img.height;
  // (written a pixel at a time as one 32-bit word: red in the lowest byte, as the canvas's bytes are on every machine Toaster runs on)
  const word = (c) => (255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0];
  const G = word(glass), I = word(ink), S = word(ghost);
  const px = new Uint32Array(img.data.buffer, img.data.byteOffset, W * H);
  for (let y = 0; y < H; y++) {
    const j = Math.floor(y / k), gy = y % k === k - 1, row = y * W, cells = j < rows ? j * cols : -1;
    for (let i = 0, x = 0; i < cols && x < W; i++) {
      const on = cells >= 0 && bits[cells + i], fill = !on ? G : gy ? S : I, edge = !on ? G : S;
      for (let e = Math.min(W, x + k - 1); x < e; x++) px[row + x] = fill;
      if (x < W) px[row + x++] = edge;
    }
  }
}

// ---------------------------------------------------------------- the music

// What the looks hear, stepped by the time since the last frame (dt, seconds). m: { loud (0-1), bass (0-1),
// drop (0-1: a drop's first bars), bpm, bassAt (the last bass hit's time), calm (Fewer flashes) }. The kick comes in
// by kick() (the beat grid's, as the other visuals get it). s: the state, made by musicState().
export const musicState = () => ({ loud: 0, kick: 0, sort: 0, back: 0.35, bassAt: null, kicked: 0 });
export function kick(s, strength = 1) { s.kicked = Math.max(s.kicked, clamp(strength, 0, 1)); }
export function stepMusic(s, m, dt) {
  const ease = (from, to, tau) => from + (to - from) * (1 - Math.exp(-dt / tau));
  // loudness: quick up, slower down
  s.loud = ease(s.loud, clamp(m.loud, 0, 1), m.loud > s.loud ? 0.08 : 0.5);
  const beat = 60 / (m.bpm || 110), hit = s.kicked;
  s.kicked = 0;
  // the sort: a kick or a new bass hit starts it, and it settles inside the beat
  const bassHit = m.bassAt != null && s.bassAt != null && m.bassAt > s.bassAt ? 0.8 : 0;
  s.bassAt = m.bassAt ?? s.bassAt;
  const push = Math.max(hit, bassHit);
  s.sort = m.calm ? ease(s.sort, Math.max(s.sort, push), 0.06) : Math.max(s.sort, push);
  s.sort *= Math.exp(-dt / (beat * 0.4));
  // the backlight: a flash on each kick, fading in a fifth of a second; with fewer flashes, no flash, the light
  // following the loudness slowly instead
  const rest = 0.2 + 0.3 * s.loud;
  if (m.calm) s.back = ease(s.back, 0.35 + 0.45 * s.loud, 0.9);
  else {
    if (hit) s.back = Math.max(s.back, 0.55 + 0.45 * hit);
    s.back = rest + (s.back - rest) * Math.exp(-dt / 0.2);
  }
  return s;
}
// How far the pixel sort goes now (0-1): the hit's envelope, the bass's level, and a drop's full reach (a third of
// it otherwise, so the drop reads as the event).
export const sortAmount = (s, m) => s.sort * (0.35 + 0.65 * clamp(m.bass, 0, 1)) * (0.3 + 0.7 * clamp(m.drop, 0, 1));
