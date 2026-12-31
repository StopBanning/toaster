// The lit code (Colin, Dec 3, after a Strudel reel): the token whose sound plays fills with a bold box,
// a colour of its own for each line, instead of a faint white one with an outline. Source checks like the other style tests; the picture is checked by
// eye (before/after frames and a clip on Around the World).
import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const css = fs.readFileSync(new URL('../renderer/style.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = fs.readFileSync(new URL('../renderer/index.html', import.meta.url), 'utf8');

test('a lit token is a filled box in its line\'s colour (--k from the clock), text in the theme\'s background colour, bold, no outline', () => {
  const rule = css.match(/^\.tok\.on \{([^}]*)\}/m)?.[1] ?? '';
  assert.match(rule, /color: var\(--bg\)/);
  assert.match(rule, /font-weight: 800/);
  assert.doesNotMatch(rule, /outline/);
  assert.match(css, /^\.tok \{ --k: 0;[^}]*background: color-mix\(in srgb, var\(--lit, var\(--accent\)\) calc\(var\(--k\) \* 100%\), transparent\);/m);
});

test('every code line that lights has a colour of its own, all different', () => {
  const lit = ['bd', 'sd', 'hhc', 'hho', 'bassline', 'chords', 'vox'];
  for (const id of lit) assert.match(html, new RegExp(`id="ln-${id}"`), id);
  const defs = new Map();
  for (const m of css.matchAll(/^((?:#ln-[a-z]+(?:, )?)+) \{ --lit: ([^;]+); \}/gm)) for (const sel of m[1].split(', ')) defs.set(sel.slice(4), m[2]);
  for (const id of lit) assert.ok(defs.has(id), `${id} has a --lit`);
  // (the two hat lines share one: a hat is a hat)
  assert.equal(defs.get('hhc'), defs.get('hho'));
  const colours = new Set(lit.filter((id) => id !== 'hho').map((id) => defs.get(id)));
  assert.equal(colours.size, 6);
});

test('the hues turn from the accent\'s, with a floor on the chroma so a grey accent still gives colour', () => {
  assert.match(css, /--lit-cmin: \.22/);
  assert.match(css, /#ln-hhc, #ln-hho \{ --lit: oklch\(from var\(--accent\) var\(--lit-l\) clamp\(var\(--lit-cmin\), c, var\(--lit-cmax\)\) calc\(h \+ 140\)\); \}/);
});

test('while a box fades the letters stay readable: dark on the fill while it is strong, then the text colour switched at once with a halo (never a blend)', () => {
  assert.match(css, /^\.tok\.fade \{ font-weight: 800; --flip: clamp\(0%, calc\(\(var\(--k\) - \.62\) \* 100000%\), 100%\); color: color-mix\(in srgb, var\(--bg\) var\(--flip\), var\(--fg\)\);/m);
  assert.match(css, /text-shadow: 0 0 \.12em color-mix\(in srgb, var\(--bg\) calc\(100% - var\(--flip\)\), transparent\)/);
});

test('the light themes get darker fills (their text is dark)', () => {
  assert.match(css, /:root\[data-theme="whitescreen"\], :root\[data-theme="softclub"\] \{ --lit-l: \.5;/);
});

test('the box is padded past the letters with a margin to match, and the line\'s plate washes with the colour, flat and on glass', () => {
  assert.match(css, /^\.tok \{ --k: 0; padding: \.12em \.22em; margin: 0 -\.22em;/m);
  assert.match(css, /body:not\(\.glass-on\) \.ln \.txt \{ background: color-mix\(in srgb, var\(--lit, var\(--accent\)\) calc\(var\(--wk, 0\) \* 30%\), var\(--line-bg\)\); \}/);
  assert.match(css, /body\.glass-on \.ln \.txt \{ background: color-mix\(in srgb, var\(--lit, var\(--accent\)\) calc\(var\(--wk, 0\) \* 30%\), transparent\); \}/);
});

test('the fade runs on the clock in codeview.js (a take steps the clock; a CSS transition would not run): --k per token, --wk per line, off at 0', () => {
  const cv = fs.readFileSync(new URL('../renderer/codeview.js', import.meta.url), 'utf8');
  assert.match(cv, /LIT_LINES = \['bd', 'sd', 'hhc', 'hho', 'bassline', 'chords', 'vox'\], LIT_FADE = 0\.45;/);
  assert.match(cv, /if \(!on\) sp\.offAt = t;/);
  assert.match(cv, /Math\.max\(0, 1 - \(t - sp\.offAt\) \/ LIT_FADE\) \*\* 2/);
  assert.match(cv, /sp\.el\.style\.setProperty\('--k', q\)/);
  assert.match(cv, /L\.el\.style\.setProperty\('--wk', lk\)/);
});

test('with Fewer flashes on, or the colour boxes off (Z), the code lights as it did before them: an outline, no colour fill, fade or wash', () => {
  // (--k is set on the token itself by codeview.js, so only !important turns it off; --wk is inherited from the line)
  // (the lit box's padding pushes the outline past the line, which cuts its top off: none of it when calm)
  assert.match(css, /^body:is\(\.calm, \.plain-code\) \.tok \{ --k: 0 !important; padding: 0; margin: 0; \}/m);
  assert.match(css, /^body:is\(\.calm, \.plain-code\) \.ln \.txt \{ --wk: 0; \}/m);
  assert.match(css, /^body:is\(\.calm, \.plain-code\) \.tok\.on \{ outline: 2px solid var\(--accent\); background: var\(--hl-bg\); color: inherit; font-weight: inherit; \}/m);
  // (codeview.js still marks a token that just went off as fading, whatever the setting)
  assert.match(css, /^body:is\(\.calm, \.plain-code\) \.tok\.fade \{ color: inherit; font-weight: inherit; text-shadow: none; \}/m);
});

test('a box is never filled with bare letters: from the first frame a token stops, it is fading (at full strength too)', () => {
  const element = () => ({ classes: new Set(), vars: {}, style: { setProperty(k, v) { this.of[k] = v; } }, offsetWidth: 100, offsetHeight: 20,
    classList: { toggle() {}, remove() {}, add() {} }, querySelector: () => null, querySelectorAll: () => [] });
  const token = () => { const el = element(); el.style.of = el.vars; el.classList.toggle = (c, on) => (on ? el.classes.add(c) : el.classes.delete(c)); return el; };
  const ids = ['bd', 'sd', 'hhc', 'hho', 'bassline', 'chords', 'vox'];
  const elements = Object.fromEntries(ids.map((id) => { const el = element(); el.style.of = el.vars; return ['ln-' + id, el]; }));
  const context = vm.createContext({ clock: { rng: () => () => 0, now: () => 0, after() {} },
    document: { getElementById: (id) => elements[id], createElement: () => ({ getContext: () => ({}) }) },
    ResizeObserver: class { observe() {} }, innerHeight: 800 });
  const code = fs.readFileSync(new URL('../renderer/codeview.js', import.meta.url), 'utf8');
  vm.runInContext(code.replace("import { clock } from './clock.js';", '').replaceAll('export ', '') + '\nglobalThis.make = createCodeView;', context);
  const view = context.make(ids);
  const el = token();
  view.lines.sd.spans = [{ el, part: { steps: [4] }, i: 0, on: false }];
  const none = { t: -9, step: 0 };
  const eng = { tempo: { locked: true }, silent: false, bar: 0, step: 4, hhHit: none, v: { bd: { lastHit: none }, sd: { lastHit: { t: 10, step: 4 } }, vox: { lastHit: none }, bass: { lastHit: none } } };
  const at = (t) => { view.highlight(t, eng); return [[...el.classes].join(' '), el.vars['--k']]; };
  assert.deepEqual(at(10), ['on', 1]);
  assert.deepEqual(at(10.14), ['fade', 1]); // (the first frame after the hit: its k is still 1)
  const [cls, k] = at(10.3);
  assert.equal(cls, 'fade');
  assert.ok(k > 0 && k < 1, `${k}`);
  assert.deepEqual(at(11), ['', 0]);
});

test('over the arcs the code is light on near-black whatever the theme, so the boxes are the bright ones there', () => {
  assert.match(css, /^body\.arcs-on #code \{ --lit-l: \.8; --lit-cmin: \.22; --lit-cmax: \.3; \}/m);
});
