// What's new for 0.5.15 (renderer/news.js): what came in since 0.5.14.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEWS } from '../renderer/news.js';

test("0.5.15's what's new is first and names what came in", () => {
  const v = NEWS.find((n) => n.version === '0.5.15');
  assert.ok(v, '0.5.15 is there');
  assert.equal(NEWS[0], v, '0.5.15 is first');
  assert.equal(NEWS[1].version, '0.5.14');
  const all = v.items.map((i) => i.text).join('\n');
  for (const [what, re] of [['the boxes', /fills with a box/], ['the way off', /without the boxes/], ['the light themes', /whitescreen, softclub/], ['thermal', /thermal/], ['pixel sort', /pixel sort/],
    ['nokia', /nokia/], ['the pause', /paused and played again/], ['the freeze', /no longer freezes/], ['fast songs', /160 to 200 bpm/], ['the riff', /riff bass/], ['strudel only', /only by strudel\.cc/], ['electron', /Electron 44\.12\.2/]]) {
    assert.match(all, re, what);
  }
  for (const i of v.items) assert.ok(i.act || i.key, `each line has a key or an action: ${i.text.slice(0, 40)}`);
});
