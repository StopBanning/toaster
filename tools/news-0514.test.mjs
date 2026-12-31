// What's new for 0.5.14 (renderer/news.js): what came in since 0.5.13, with its gaps said (the song switch's limits, the machine-made translations).
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEWS } from '../renderer/news.js';

test("0.5.14's what's new names what came in, and says its gaps", () => {
  const v = NEWS.find((n) => n.version === '0.5.14');
  assert.ok(v, '0.5.14 is there');
  assert.equal(NEWS[1], v, '0.5.14 comes right after 0.5.15');
  assert.equal(NEWS[2].version, '0.5.13');
  const all = v.items.map((i) => i.text).join('\n');
  for (const [what, re] of [['youtube', /YouTube link/], ['no download', /no download/], ['the switch', /Toaster's version/], ['the switch limit', /another app, a browser tab, the mic or YouTube/], ['arcs', /Arcs/], ['kits', /RolandTR808, LinnDrum or RolandTR909/],
    ['no beat', /no beat to lock to/], ['drums only', /drums-only file gets no chords/], ['names', /Spotify and Music/], ['the finder', /what a stranger types/], ['languages', /French, Portuguese and German/], ['machine', /machine translations/]]) {
    assert.match(all, re, what);
  }
  for (const i of v.items) assert.ok(i.act || i.key, `each line has a key or an action: ${i.text.slice(0, 40)}`);
});
