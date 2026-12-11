// What's new for 0.5.13 (renderer/news.js): the library's cover has three looks (full ascii, half ascii, no ascii), the code stays readable over pale Earth views, the song line's title drops streaming extras, the mini's back button works, the beat out to Lights Hub, the rebuild's quiet hats.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEWS } from '../renderer/news.js';

test("0.5.13's what's new is first and names the three looks, Shift+C, the mini's half look, and the rest of what came in", () => {
  const v = NEWS.find((n) => n.version === '0.5.13');
  assert.ok(v, '0.5.13 is there');
  assert.equal(NEWS[1], v, '0.5.13 comes right after 0.5.14');
  const all = v.items.map((i) => i.text).join('\n');
  for (const [what, re] of [['the key', /Shift\+C/], ['full', /full ascii/], ['half', /half ascii/], ['none', /no ascii/], ['the mini', /mini player too/], ['pale Earth', /pale Earth views/], ['the title', /Radio Edit/], ['back button', /back button/], ['Lights Hub', /Lights Hub/], ['quiet hats', /quiet hats/]]) assert.match(all, re, what);
  for (const i of v.items) assert.ok(i.act || i.key, `each line has a key or an action: ${i.text.slice(0, 40)}`);
});
