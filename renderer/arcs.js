// Arcs (V, renderer/arcs.js): soft flowing light behind the code, worked by the song. The look is the Wrapped screens' (the
// Story light of twin-match, our own shader, ported): one fragment shader makes a brightness field, and a five-colour ramp
// turns brightness into colour, so a soft band is one colour at its edge and another at its core, with fringes between.
// Here the ramp is the cover's colours (dark ground, the cover's own three, a pale core). Two figures, as there:
//   arcs     rings travelling out from the middle, kept to a fan above and below
//   ribbons  two liquid rings sweeping in from opposite corners
// and the song works them:
//   a kick    a fresh bright arc, born just outside the reading band, that pushes outward fast and is gone in a quarter
//             of a second (the one the code's kick line shows: the same hit the other backgrounds flash on)
//   the bass  the swell: the whole set brightens with the low end, eased in quickly and out slowly
//   the tempo how fast the set drifts and the rings travel: a ring crosses one band's width in a beat
//   a drop    the light surges (more gain, decaying over about two bars) and a wide ring goes out
//   calm      no kick for two bars (an intro, a breakdown): the arcs give way to the ribbons, which sweep in from
//             their corners and wobble with the bass; the kick back brings the arcs again
// Everything that moves moves in steps on the clock's own grid (clock.js simulate), so a picture at a time is the same
// however often it was drawn (a render, a take). The film grain is a layer of its own (a CSS tile the page lays over the
// light, under the code), at the screen's own resolution while the light is drawn at 40% and blurred by the upscale.
import { bands } from './visuals.js';
import { clock, simulate } from './clock.js';
import { mulberry32 } from './random.js';

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const TAU = Math.PI * 2;
const HZ = 60;
export const RINGS = 8; // how many kick rings are in the picture at once (a ring is gone by the screen's edge)
const R0 = 0.5; // where a ring is born, out from the middle (the shape's units: the screen's height is -1 to 1): just outside the reading band, so a kick shows at once
const R_GONE = 2.5;
export const TYPE_S = 1.1; // how long a section's line of type is there
const SCALE = 0.4; // the light is drawn at 40% of the window's CSS pixels: the upscale blurs it for free

// The ramp with no cover (Wrapped's "ice"): edge ... core.
export const ICE = ['#1c1c1c', '#7a3cff', '#ef7a8c', '#2f8bff', '#a6e8fe'];
const rgbOfHex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

// The four ramps of Wrapped (edge ... core), for a cover that is nearly one colour.
export const RAMPS = {
  lime: ['#1c1c1c', '#5fd85a', '#ff3d5e', '#5a52ff', '#a9c4ff'],
  lavender: ['#1c1c1c', '#3423c9', '#968bff', '#8fd84a', '#e9ffcf'],
  coral: ['#1c1c1c', '#ff3d4f', '#4fd97a', '#2f73ff', '#a6e8fe'],
  ice: ICE,
};
const MAX_LUM = 0.85; // no stop but the core is brighter than this, so the colours stay light and not neon tube
const lumOf = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
function hslOf([r, g, b]) { // 0-255 in; h in degrees, s and l 0..1
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}
function rgbOfHsl(h, s, l) { // 0..1 out
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)));
}
const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
const hueOf = (c) => hslOf(c.map((v) => v * 255)).h; // (c: 0..1)
const capLum = (c) => { const L = lumOf(c); return L > MAX_LUM ? c.map((v) => v * MAX_LUM / L) : c; };
const vivid = (h, l) => capLum(rgbOfHsl(h, 0.85, l)); // (a hue, made a bright, saturated stop)
const GAP = 60; // neighbouring stops are at least this many degrees apart in hue,
const MAXGAP = 100; // and no more than this (further apart, the colours mix to mud: red into green goes khaki),
const STEP = 80; // and a hue the cover has no neighbour for is this far on from the last

// A cover's colours (cover-palette.js's { bg, fg, accent, ground }, 0-255) as the five stops, edge to core: the dark ground,
// the cover's main hue (the mid), a contrasting hue (the fringe), a third hue, and a pale core. Like Wrapped's ramps the hues
// are well apart (at least GAP degrees), so a band is several colours and not one fading to white. The hues come from the cover's
// vivid colours; where it has fewer than three (a nearly one-colour cover) the rest come from whichever of Wrapped's four ramps is
// nearest its hue, then from turning it round the wheel. The core is the brightest of the three lifted to 90% lightness, and the
// shader gives it only the thinnest centre of a band; every other stop is held to MAX_LUM. No palette: Wrapped's ice.
export function rampOf(pal) {
  if (!pal) return ICE.map(rgbOfHex);
  const edge = (pal.bg || [28, 28, 28]).map((v) => v / 255);
  const ground = lumOf(edge) < 0.25 ? edge : rgbOfHex('#1c1c1c');
  const vivids = [pal.accent, pal.fg, pal.ground, pal.bg].filter(Boolean).map((c) => ({ c, ...hslOf(c) }))
    .filter((x) => x.s >= 0.25 && x.l >= 0.12 && x.l <= 0.92)
    .sort((a, b) => b.s * (1 - Math.abs(b.l - 0.55)) - a.s * (1 - Math.abs(a.l - 0.55)));
  // The hues, edge to core: the cover's main hue, then each next one from the cover's own vivid hues if one sits GAP to MAXGAP
  // degrees round the wheel from the one before, else a step of STEP degrees on. Two hues much further apart than MAXGAP (a red
  // and a green) make mud where they meet (the colours mix in RGB, through a grey-brown), so none is allowed next to another.
  const hues = [vivids.length ? vivids[0].h : hueOf(RAMPS.ice.map(rgbOfHex)[1])];
  // (the way round the wheel: the one that ends nearer blue after two steps, so a red goes on to violet and blue, a yellow to green and blue)
  const dir = hueGap((hues[0] + 2 * STEP) % 360, 220) <= hueGap((hues[0] - 2 * STEP + 720) % 360, 220) ? 1 : -1;
  const fits = (h, prev) => { const g = hueGap(prev, h); return g >= GAP && g <= MAXGAP && hues.every((q) => hueGap(q, h) >= GAP); };
  while (hues.length < 3) {
    const prev = hues[hues.length - 1];
    const own = vivids.find((x) => fits(x.h, prev));
    // (else on by STEP the way round, or the other way if that runs into a hue already taken)
    const free = (h) => hues.every((q) => hueGap(q, h) >= GAP);
    const on = (prev + dir * STEP + 360) % 360, back = (prev - dir * STEP + 360) % 360;
    hues.push(own ? own.h : free(on) ? on : free(back) ? back : (on + 40) % 360);
  }
  const [c1, c2, c3] = [vivid(hues[0], 0.58), vivid(hues[1], 0.6), vivid(hues[2], 0.62)];
  const brightest = [c1, c2, c3].sort((a, b) => lumOf(b) - lumOf(a))[0];
  const core = rgbOfHsl(hueOf(brightest), 0.95, 0.9);
  return [ground, c1, c2, c3, core].map((c) => c.map((v) => clamp(v, 0, 1)));
}

// The type's size in vw, so that its longest word fits on one line (the face is about .82 em a letter, and a word breaks only
// where it has to) and the whole of a longer name stays within a few lines: "drop" is the biggest, a long name the smallest.
export const typeSize = (text) => {
  const t = String(text || ''), longest = Math.max(1, ...t.split(/\s+/).map((w) => w.length));
  return Math.round(clamp(Math.min(105 / longest, 150 / Math.max(1, t.length) + 5), 6, 22) * 10) / 10;
};

// The song part of a file's name with no tags: "bangarang-skrillex" reads title-artist, so the type shows "bangarang". A name with
// spaces ("Artist - Title" is split by the caller) or no hyphen is left as it is.
export const fileSong = (name) => { const n = String(name || ''); return /\s/.test(n) || !n.includes('-') ? n : n.slice(0, n.lastIndexOf('-')) || n; };

// A kick ring's light at an age (seconds): at its full strength within a frame or two and gone in about a quarter second, so each
// kick is one arc that flashes and goes. A drop's wide ring lasts longer. (a ring: { s, age, w })
// How much of its line of type shows at an age: in over a tenth of a second, out over the last third of a second.
export const typeAlpha = (age) => clamp(age / 0.1, 0, 1) * clamp((TYPE_S - age) / 0.35, 0, 1);
export const ringAmp = (g) => g.s * clamp(g.age / 0.025, 0, 1) * Math.exp(-g.age / (g.w > 1.5 ? 0.45 : 0.07));

export function newArcs() {
  return {
    phase: 0, // the drifting set's travel, in bands
    wobT: 0, // the ribbons' wobble clock: runs faster with the bass
    mix: 0, // 0 the arcs, 1 the ribbons
    surge: 0, // a drop's extra light, 1 down to 0
    pend: null, hold: 0, // a drop waiting out its dark half beat (its strength), and how long that has still to run
    dark: 0, // the drop's dark half beat over everything (the ribbons too), eased: 0 to 1
    bloom: 1, bloomT: 99, // the arcs' reveal after it: 0 (the ground colour) to 1 (all), and seconds since it began
    type: null, // the section's one line of type: { text, age } while there is one
    pulse: 0, // the last kick's flash over the whole set, 1 down to 0 in a tenth of a second or so
    bass: 0, bmax: 0.35, // the bass now (0..1, against the loudest it has been lately), and that loudest
    rings: [], // { r, s, age, w, v, boost }: out from the middle, how hard the kick, how long since, how wide, how fast (x the tempo's), and the extra push it is born with
    speed: 0.55, ringSpeed: 0.55, // what the tempo makes of the drift (bands a second) and of a ring's travel (units a second)
    stops: null, // the five colours now (eased to `want`)
    want: null,
    box: null, // where the code is: { x, y, w, h } in the shape's units (centre and half sizes), eased
    boxWant: null, boxK: 0, // (and how much it dims: eased in and out with the code's being there)
  };
}

// One step of h seconds from what the song did in it: inp = { kicks: [strength...], drop, raw (the bass band's level, 0..1),
// P (a beat's length in seconds, 0 if the beat isn't found), quiet, calm }. Pure: the tests run it.
export function arcsStep(s, inp, h) {
  const beat = inp.P > 0 ? clamp(inp.P, 0.3, 1) : 0.5;
  // the tempo: the drift is a band a bar (a bar is four beats; Wrapped's own is 0.55 a second), a ring crosses a band's width
  // (1/3.6 of a unit) in a beat
  s.speed = clamp(1 / (4 * beat), 0.3, 0.8);
  s.ringSpeed = clamp(1 / (3.6 * beat), 0.4, 0.95);
  s.phase += s.speed * (1 + 0.8 * s.surge) * h; // (the set drifts faster as a drop surges)

  const soft = inp.calm ? 0.55 : 1;
  for (const k of inp.kicks || []) {
    s.rings.push({ r: R0, s: clamp(k, 0.3, 1.2) * soft, age: 0, w: 1, v: 1, boost: 1.8 });
    s.pulse = Math.max(s.pulse, clamp(k, 0.3, 1.2) * soft);
    if (s.rings.length > RINGS) s.rings.shift();
  }
  // a drop: the arcs go dark to the ground colour for half a beat, then bloom in from the screen's edges with the surge and the wide
  // ring (a calm drop is small: no dark half beat, no bloom)
  if (inp.drop) { s.pend = soft; s.hold = inp.calm ? 0 : 0.5 * beat; }
  if (s.pend !== null) {
    s.hold -= h;
    if (s.hold <= 0) {
      s.surge = s.pend;
      s.rings.push({ r: R0, s: 0.6 * s.pend, age: 0, w: 1.9, v: 1.6, boost: 0.8 }); // (the wide ring is the hit's edge, not a wall: half the light a kick's has)
      if (s.rings.length > RINGS) s.rings.shift();
      s.bloomT = inp.calm ? 99 : 0;
      s.type = { text: 'drop', age: 0 };
      s.pend = null;
    }
  }
  s.bloomT += h;
  s.bloom = s.pend !== null ? 0 : clamp(s.bloomT / 0.55, 0, 1);
  s.bloom = s.bloom * s.bloom * (3 - 2 * s.bloom);
  s.dark += ((s.pend !== null && s.hold > 0 && !inp.calm ? 1 : 0) - s.dark) * (1 - Math.exp(-h / 0.04));
  if (inp.say) s.type = { text: String(inp.say), age: 0 };
  if (s.type && (s.type.age += h) > TYPE_S) s.type = null;
  for (const g of s.rings) { g.r += s.ringSpeed * (g.v + g.boost * Math.exp(-g.age / 0.15)) * h; g.age += h; } // (a kick's ring is pushed out fast at first)
  s.pulse *= Math.exp(-h / 0.1);
  while (s.rings.length && s.rings[0].r > R_GONE) s.rings.shift();
  s.surge *= Math.exp(-h / (2 * 4 * beat / 1.6)); // (about two bars, as the e-fold's 1.6 of them)

  // the bass: against the loudest it has been in the last twenty seconds or so (a quiet song moves as much as a loud one), quick up
  // and slow down
  s.bmax = Math.max(s.bmax * Math.exp(-h / 20), inp.raw || 0, 0.35);
  const level = clamp((inp.raw || 0) / s.bmax, 0, 1) ** 1.5;
  s.bass += (level - s.bass) * (1 - Math.exp(-h / (level > s.bass ? 0.06 : 0.35)));
  s.wobT += (0.55 + 1.3 * s.bass) * h;

  s.mix = clamp(s.mix + (inp.quiet ? h / 1.8 : -h / 0.5), 0, 1); // (the ribbons sweep in from their corners over 1.8 s, as Wrapped's; the arcs are back in half a second)

  if (s.want) {
    if (!s.stops) s.stops = s.want.map((c) => [...c]);
    const a = 1 - Math.exp(-h / 0.45);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) s.stops[i][j] += (s.want[i][j] - s.stops[i][j]) * a;
  }
  if (s.boxWant) {
    const a = 1 - Math.exp(-h / 0.25);
    if (!s.box) s.box = { ...s.boxWant };
    for (const k of ['x', 'y', 'w', 'h']) s.box[k] += (s.boxWant[k] - s.box[k]) * a;
  }
  s.boxK += ((s.boxWant ? 1 : 0) - s.boxK) * (1 - Math.exp(-h / 0.4));
  return s;
}

const VERT = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }';
const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes;
uniform float uTime, uMix, uGain, uBass, uPhase, uWob, uWobT, uDim, uPulse, uThick, uBloom, uDark;
uniform vec3 uRing[${RINGS}];
uniform vec4 uBox;       // the code's box: centre x, y and half width, height, in the shape's units
uniform vec3 uC0, uC1, uC2, uC3, uC4;
const float TAU = 6.2831853;

vec3 ramp(float v) {
  v = clamp(v, 0.0, 1.0);
  if (v < 0.25) return mix(uC0, uC1, smoothstep(0.0, 0.25, v));
  if (v < 0.50) return mix(uC1, uC2, (v - 0.25) / 0.25);
  if (v < 0.75) return mix(uC2, uC3, (v - 0.50) / 0.25);
  return mix(uC3, uC4, smoothstep(0.80, 0.98, v));   // (the pale core: only the thinnest centre of a band)
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

// The arcs: the drifting set of bands (the Wrapped one, dimmer) and, over it, a ring for each kick.
float arcs(vec2 p) {
  vec2 q = p;
  q.x /= 1.15;                                      // rounded arcs, a little wider than tall
  float r = length(q);
  float side = abs(q.x) / (r + 1e-4);               // 0 straight up/down, 1 sideways
  float fan = 1.0 - smoothstep(0.30, 0.78, side);   // arcs fade out at their ends
  // (in a tall window each arc fades out well before the side edges, as Wrapped's, not running edge to edge as stripes)
  float tall = clamp((1.0 - uRes.x / uRes.y) / 0.3, 0.0, 1.0);
  fan *= 1.0 - tall * smoothstep(0.45, 0.92, abs(p.x) / (uRes.x / uRes.y));
  float w = 0.5 + 0.5 * cos((r * 3.6 - uPhase) * TAU);
  float band = pow(w, 1.6 - 0.35 * uThick) * 0.58;  // (a drop's bands are fatter, the gaps between them still black)
  float rings = 0.0;
  for (int i = 0; i < ${RINGS}; i++) {
    vec3 g = uRing[i];
    float d = (r - g.x) / g.z;
    rings += g.y * exp(-d * d);
  }
  float swell = 0.74 + 0.12 * sin(uTime * 0.9 - r * 5.0) + 0.5 * uBass * (1.0 - 0.5 * smoothstep(0.3, 1.6, r)) + 0.65 * uPulse;
  float inner = smoothstep(0.18, 0.34, r);
  float env = (0.55 + 0.45 * smoothstep(0.45, 0.95, r));
  return (band * smoothstep(0.30, 0.52, r) + rings * inner) * fan * env * swell * 1.15 * uGain;
}

// One liquid ribbon: a soft ring around an off-screen centre, wobbling along its length (more with the bass).
float ribbon(vec2 p, vec2 c, float R, float wd, float seed) {
  vec2 d = p - c;
  float a = atan(d.y, d.x);
  float wob = (0.03 * sin(a * 3.0 + uWobT + seed) + 0.012 * sin(a * 6.0 - 1.45 * uWobT + seed * 2.0)) * uWob;
  float dist = length(d) - R - wob;
  return exp(-dist * dist / (wd * wd));
}
float ribbons(vec2 p) {
  float inT = smoothstep(0.0, 1.0, uMix);                            // sweep in from the corners as the calm comes
  vec2 c1 = mix(vec2(-1.6, 1.9), vec2(-0.95, 1.18), inT) + 0.04 * vec2(sin(uTime * 0.21), cos(uTime * 0.17));
  vec2 c2 = mix(vec2(1.6, -1.9), vec2(0.95, -1.18), inT) + 0.04 * vec2(cos(uTime * 0.19), sin(uTime * 0.23));
  float v = 0.0;
  v += 1.05 * ribbon(p, c1, 1.05, 0.15, 0.0);
  v += 0.40 * ribbon(p, c1, 1.30, 0.07, 0.0);
  v += 1.05 * ribbon(p, c2, 1.05, 0.15, 3.1);
  v += 0.40 * ribbon(p, c2, 1.30, 0.07, 3.1);
  return 0.85 * v * (1.0 + 0.35 * uBass);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float asp = uRes.x / uRes.y;
  // the screen's height is -1 to 1, as Wrapped's (a tall window shows the same few arcs above and below, with the dark between)
  vec2 p = (uv - 0.5) * 2.0 * vec2(asp, 1.0);
  float va = uMix < 0.999 ? arcs(p) : 0.0;
  va *= smoothstep(mix(1.9, -0.3, uBloom) - 0.3, mix(1.9, -0.3, uBloom), abs(p.y));   // (a drop's bloom: in from the edges)
  va *= 1.0 - 0.85 * exp(-pow(p.y / 0.36, 2.0));     // Wrapped's reading band: the middle stays dark, where the words sit
  float vr = uMix > 0.001 ? ribbons(p) : 0.0;
  float v = mix(va, vr, uMix);
  // where the code sits, the light is held back (Wrapped's reading band, moved to the lines: a soft box, not the middle third)
  vec2 bq = abs(p - uBox.xy) - uBox.zw;
  float bm = 1.0 - smoothstep(0.0, 0.22, length(max(bq, 0.0)) + min(max(bq.x, bq.y), 0.0));
  v *= 1.0 - uDim * bm;
  v *= 1.0 - uDark;                                                    // (a drop's dark half beat: the ground colour, ribbons and all)
  v += (hash(gl_FragCoord.xy + uTime) - 0.5) * 0.02;                  // dither against banding
  gl_FragColor = vec4(ramp(v), 1.0);
}`;

// One 256 px noise tile, made once (from a seed, so a take shows the same grain), as a data URL for the grain layer.
function grainTile() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d'), img = x.createImageData(256, 256), rand = mulberry32(0x6a41e);
  for (let i = 0; i < img.data.length; i += 4) { const g = (rand() * 255) | 0; img.data[i] = img.data[i + 1] = img.data[i + 2] = g; img.data[i + 3] = 255; }
  x.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

// grain: the layer (a div) the film grain is on, or null.
export function createArcs(canvas, grain = null, typeEl = null) {
  let gl = null, prog = null, u = {}, ready = false, broken = false, drawn = false, last = -99, eng0 = null;
  const s = newArcs();
  const events = []; // { t, s } kicks and { t, drop } drops, filed by the app's own hooks, taken in at the step they fall in
  let boxAt = -99, grainUp = false, coreCss = '', title = null, typeShown = '', grainKey = '';
  const ring = new Float32Array(RINGS * 3), spec = new Float32Array(4);
  let args = { calm: false };

  const sim = simulate(HZ, (st, h) => {
    const eng = eng0, kicks = [];
    let drop = false, say = null;
    while (events.length && events[0].t <= st) { const e = events.shift(); if (e.drop) drop = true; else if (e.say) say = e.say; else kicks.push(e.s); }
    bands(eng, spec, 40, 160, st);
    const raw = (spec[0] + spec[1] + spec[2] + spec[3]) / 4;
    const P = eng.tempo?.locked ? eng.tempo.P || 0 : 0, bar = (P || 0.5) * 4;
    // calm: no kick for two bars and no drop for four (the code's "// breakdown"), or nothing to hear; a bar's worth of seconds
    // when the beat isn't found (a few seconds)
    const sinceKick = st - (eng.lastKick ?? -99), sinceDrop = st - (eng.lastDrop ?? -99);
    const quiet = !!eng.silent || (sinceKick > 2 * bar && sinceDrop > 4 * bar);
    arcsStep(s, { kicks, drop, say, raw, P, quiet, calm: args.calm }, h);
  });

  function setup() {
    gl = canvas.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: true });
    if (!gl || gl.isContextLost()) return false;
    const sh = (type, text) => { const o = gl.createShader(type); if (o) { gl.shaderSource(o, text); gl.compileShader(o); } return o; };
    const vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, FRAG);
    prog = gl.createProgram();
    if (!vs || !fs || !prog) return false;
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { broken = true; return false; }
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a');
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['uRes', 'uTime', 'uMix', 'uGain', 'uBass', 'uPhase', 'uWob', 'uWobT', 'uDim', 'uPulse', 'uThick', 'uBloom', 'uDark', 'uRing', 'uBox', 'uC0', 'uC1', 'uC2', 'uC3', 'uC4']) u[n] = gl.getUniformLocation(prog, n);
    return true;
  }
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); ready = false; });
  canvas.addEventListener('webglcontextrestored', () => { ready = false; });

  return {
    get core() { return (s.stops || s.want || rampOf(null))[4].map((v) => Math.round(clamp(v, 0, 1) * 255)); }, // (the ramp's core colour now, 0-255)
    get failed() { return broken; },
    get broken() { return broken; },
    get waiting() { return !broken && !drawn; },
    // a kick the code shows (s: how hard, 0..1), and a drop: from the app's hooks (as the fire's)
    kick(k, calm) { events.push({ t: clock.now(), s: 0.7 + 0.5 * k }); if (calm !== undefined) args.calm = !!calm; if (events.length > 64) events.shift(); },
    drop() { events.push({ t: clock.now(), drop: true }); if (events.length > 64) events.shift(); },
    // the state (a test, a look)
    get state() { return s; },
    clear() { canvas.width = canvas.height = 0; drawn = false; ready = false; if (grain) grain.style.backgroundImage = ''; grainUp = false; },
    // opts: calm (fewer flashes), palette ({ bg, fg, accent, ground } 0-255 or null), box (a function: where the code is, in CSS pixels
    // { top, bottom, right } or null)
    draw(t, eng, { calm = false, palette = null, box = null, hidden = false, title: song = '', reel = false } = {}) {
      if (!innerWidth || !innerHeight || gl?.isContextLost()) return;
      if (!ready) { if (!setup()) return; ready = true; }
      if (grain && !grainUp) { grain.style.backgroundImage = `url(${grainTile()})`; grainUp = true; }
      // the grain in the picture's own pixels: about one pixel a grain in the wide layout, two and a little stronger in the 9:16
      // layout, whose video is re-encoded hard by the sites it goes to (a one-pixel grain at .22 is crushed there)
      if (grain) {
        const dpr = window.devicePixelRatio || 1, px = Math.round((reel ? 512 : 256) / dpr), key = `${px}|${reel}`;
        if (key !== grainKey) { grainKey = key; grain.style.backgroundSize = `${px}px ${px}px`; grain.style.inset = `${-Math.max(px, 128)}px`; grain.style.opacity = reel ? '.30' : '.22'; }
      }
      // a new song is a new section: its name, as the one line of type
      if (song && song !== title) { events.push({ t: clock.now(), say: song }); title = song; }
      args.calm = calm;
      s.want = rampOf(palette);
      // (the code's box: asked of the page a few times a second, eased between)
      if (t - boxAt > 0.25 || t < boxAt) {
        boxAt = t;
        const b = box?.();
        if (b) {
          const asp = innerWidth / innerHeight, ex = Math.max(asp, 1), ey = Math.max(1 / asp, 1);
          const px = (x) => (x / innerWidth - 0.5) * 2 * ex, py = (y) => (0.5 - y / innerHeight) * 2 * ey;
          const x0 = px(28), x1 = px(Math.max(b.right, 28) + 12), y0 = py(b.bottom + 6), y1 = py(Math.max(b.top - 6, 0));
          s.boxWant = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: Math.abs(x1 - x0) / 2, h: Math.abs(y1 - y0) / 2 };
        } else s.boxWant = null;
      }
      eng0 = eng;
      sim.advance(t);
      if (clock.mode !== 'render' && drawn && t - last < 0.03 && t >= last) return; // (the light is slow: about 30 pictures a second)
      last = t;

      const W = Math.max(2, Math.round(innerWidth * SCALE)), H = Math.max(2, Math.round(innerHeight * SCALE));
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      gl.viewport(0, 0, W, H);
      gl.useProgram(prog);
      gl.uniform2f(u.uRes, W, H);
      gl.uniform1f(u.uTime, t % 4000);
      gl.uniform1f(u.uMix, s.mix);
      gl.uniform1f(u.uGain, 1 + 0.8 * s.surge);
      gl.uniform1f(u.uBloom, s.bloom);
      gl.uniform1f(u.uDark, s.dark);
      gl.uniform1f(u.uPulse, s.pulse);
      gl.uniform1f(u.uThick, s.surge);
      gl.uniform1f(u.uBass, s.bass);
      gl.uniform1f(u.uPhase, s.phase % 1000);
      gl.uniform1f(u.uWob, 1 + 1.6 * s.bass);
      gl.uniform1f(u.uWobT, s.wobT % 1000);
      gl.uniform1f(u.uDim, 0.5 * s.boxK);
      ring.fill(0);
      s.rings.forEach((g, i) => {
        const away = 1 - clamp((g.r - 1.5) / 1.0, 0, 1);
        ring[i * 3] = g.r; ring[i * 3 + 1] = 1.3 * ringAmp(g) * away; ring[i * 3 + 2] = (0.08 + 0.03 * g.r) * g.w;
      });
      for (let i = s.rings.length; i < RINGS; i++) ring[i * 3 + 2] = 1; // (idle slots: amplitude 0, width off the divide)
      gl.uniform3fv(u.uRing, ring);
      const b = s.box || { x: 0, y: 0, w: 0, h: 0 };
      gl.uniform4f(u.uBox, b.x, b.y, b.w, b.h);
      const st = s.stops || s.want;
      for (let i = 0; i < 5; i++) gl.uniform3f(u['uC' + i], st[i][0], st[i][1], st[i][2]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      drawn = true;
      // the ramp's core colour, for the code's highlight (style.css body.arcs-on) and the type
      const core = `rgb(${st[4].map((v) => Math.round(clamp(v, 0, 1) * 255)).join(',')})`;
      if (core !== coreCss) { coreCss = core; document.documentElement.style.setProperty('--arcs-core', core); }
      // the section's line of type, only while the code is hidden, in the core's colour
      if (typeEl) {
        const on = hidden && s.type, text = on ? s.type.text : '';
        if (text !== typeShown) {
          typeShown = text; typeEl.textContent = text;
          typeEl.style.setProperty('--n', typeSize(text));
        }
        typeEl.style.opacity = on ? String(typeAlpha(s.type.age).toFixed(3)) : '0';
        typeEl.style.color = core;
      }
    },
  };
}
