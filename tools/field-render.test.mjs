// The text field (renderer/visuals.js createField: the rain, the spectrum) drawn in a perfect copy. A copy's page runs its live draw loop
// (app.js draw) until the replay puts the clock in render mode, which waits for the take to be fetched: a moment that differs from one render
// to the next. With the rain up, the drops fell for those live steps, and the render took them from there, so two renders of one take drew
// different pictures (/buggin F2, Dec 13: tools/take-replay.test.mjs's twice-the-same failed twice, PSNR ~32.9 dB). Now the field starts
// over when a render starts: its drops rolled from the take's seed, nothing carried from before, the same whatever ran live first.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// a page for the field: no WebGL (the 2D path), a canvas that keeps the text written to it
const written = [];
const ctx2d = { setTransform() {}, clearRect() {}, fillText: (text, x, y) => written.push(`${y}:${text}`), set font(v) {}, get font() { return '14px monospace'; }, set fillStyle(v) {}, set textBaseline(v) {}, measureText: (s) => ({ width: s.length * 8.4 }) };
Object.assign(globalThis, {
  innerWidth: 240, innerHeight: 180, devicePixelRatio: 1, addEventListener() {},
  getComputedStyle: () => ({ getPropertyValue: () => 'monospace' }),
  document: { createElement: () => ({ getContext: () => ctx2d }), documentElement: {}, fonts: undefined },
});
const canvas = () => ({ width: 0, height: 0, getContext: (type) => (type === '2d' ? ctx2d : null), cloneNode() { return canvas(); }, replaceWith() {} });
const { createField } = await import('../renderer/visuals.js');
const { clock } = await import('../renderer/clock.js');

const eng = { levelAt: () => 0.3 };
const col = { fg: [200, 200, 200], bg: [0, 0, 0] };
// a copy's page: the field made with the take's seed (app.js sets it first), `live` steps of the rain drawn before the render starts,
// then the render's first 20 frames at 30 a second from 100 s
function copy(live) {
  clock.live(); clock.seed = 424242;
  const field = createField(canvas());
  for (let k = 0; k < live; k++) field.draw(0.5 + k / 24, eng, 'rain', col);
  clock.render({ fps: 30, t0: 100, seed: 424242 });
  written.length = 0;
  const frames = [];
  for (let j = 0; j < 20; j++) { const t = 100 + j / 30; clock.set(t); written.length = 0; field.draw(t, eng, 'rain', col); frames.push(written.join('\n')); }
  clock.live();
  return frames;
}

test('a render of the rain draws the same pictures however long the page drew it live first', () => {
  const none = copy(0);
  assert.ok(none.some((f) => f.length > 0), 'the rain is drawn');
  for (const live of [1, 12, 40]) assert.deepEqual(copy(live), none, `${live} live steps first`);
});
