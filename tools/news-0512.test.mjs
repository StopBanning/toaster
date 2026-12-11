// What's new for 0.5.12 (renderer/news.js): the rebuilt song's drums, level and top end closer to the record, and the mini player's cover filling its square.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEWS } from '../renderer/news.js';

test("0.5.12's what's new is first and names the hat's own start, the soft hits, the leaked kicks, the top end, the bass ringing and the mini's cover", () => {
  const v = NEWS.find((n) => n.version === '0.5.12');
  assert.ok(v, '0.5.12 is there');
  assert.equal(NEWS[2], v, '0.5.12 comes after 0.5.13 and 0.5.14');
  const all = v.items.map((i) => i.text).join('\n');
  for (const [what, re] of [['the hat', /a hat is cut from where its own hit starts/], ['soft hits', /soft hits play softer/], ['leaked kicks', /bass leaking into the drums are left out/], ['the top end', /top end back/], ['the bass', /bass note rings on/], ['the mini cover', /mini player's cover fills its square/], ['play unfilled', /play rests unfilled/]]) assert.match(all, re, what);
  assert.doesNotMatch(all, /sounds like the record|identical|perfect/, 'closer, never "the same"');
  for (const i of v.items) assert.ok(i.act || i.key, `each line has a key or an action: ${i.text.slice(0, 40)}`);
});
