// Z's four settings for the code (renderer/codeview.js's nextCodeSetting; body.nocode, body.nobeat and body.plain-code
// in the CSS): all of it, none of it, all but the beat, all of it without the colour boxes, and round again. The beat is the drum lines and their grid, nothing else.
import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextCodeSetting } from '../renderer/codeview.js';

const read = (f) => fs.readFileSync(new URL('../renderer/' + f, import.meta.url), 'utf8');
const css = read('style.css'), html = read('index.html'), app = read('app.js');

test('Z goes round: none of the code, all but the beat, all of it without the colour boxes, and all of it as it comes', () => {
  let s = { codeHidden: false, beatHidden: false, plainCode: false };
  const seen = [];
  for (let i = 0; i < 8; i++) { s = nextCodeSetting(s); seen.push(`${s.codeHidden} ${s.beatHidden} ${s.plainCode}`); }
  const round = ['true false false', 'false true false', 'false false true', 'false false false'];
  assert.deepEqual(seen, [...round, ...round]); // (the first press still hides the code: the boxes off is the new step, at the end)
  // an older Toaster's saved codeHidden: true (no beatHidden) is none of it, and Z goes on from there
  assert.deepEqual(nextCodeSetting({ codeHidden: true }), { codeHidden: false, beatHidden: true, plainCode: false });
});

test('the code without the colour boxes: saved, set on the page, on Z\'s own list and in the find box, and said', () => {
  assert.match(app, /const SAVED = \[[^\]]*'plainCode'/);
  assert.match(app, /state\.plainCode = state\.plainCode === true;/);
  assert.match(app, /document\.body\.classList\.toggle\('plain-code', state\.plainCode\);/);
  assert.match(app, /function setCodeHidden\(on, beat = false, plain = state\.plainCode\) \{/); // (a preset showing or hiding the code leaves your choice)
  assert.match(app, /setCodeHidden\(next\.codeHidden, next\.beatHidden, next\.plainCode\)/);
  assert.match(app, /names: \['shown', 'hidden', 'all but the beat', 'no colour boxes'\]/);
  assert.match(app, /\['shown without the colour boxes', false, false, true\]/);
  assert.match(app, /code without the colour boxes: \$\{K\('code'\)\} brings them back/);
  assert.match(html, /<tr data-act="code">[^\n]*without the colour boxes/);
});

test('the beat hidden is the drum lines and their grid, and nothing else', () => {
  const rule = css.split('\n').find((l) => l.startsWith('body.nobeat'));
  assert.ok(rule, 'a body.nobeat rule');
  assert.match(rule, /\{ display: none; \}/);
  const hidden = [...rule.matchAll(/body\.nobeat #([\w-]+)/g)].map((m) => m[1]).sort();
  // the code's lines in the page, in order: the drums are the ones after the key's line, down to their grid
  const code = html.slice(html.indexOf('<main id="code">'), html.indexOf('</main>'));
  const ids = [...code.matchAll(/id="([\w-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(hidden, ids.slice(ids.indexOf('ln-scale') + 1, ids.indexOf('grid') + 1).sort());
  assert.deepEqual(hidden, ['grid', 'ln-bd', 'ln-hhc', 'ln-hho', 'ln-sd']);
  for (const kept of ['ln-title', 'ln-tempo', 'ln-scale', 'ln-bassline', 'ln-chords', 'ln-vox', 'roll']) assert.ok(ids.includes(kept), kept);
});

test('the setting is saved, and loads as one of the three', () => {
  assert.match(app, /const SAVED = \[[^\]]*'beatHidden'/);
  assert.match(app, /state\.beatHidden = state\.beatHidden === true && !state\.codeHidden;/);
  assert.match(app, /setCodeHidden\(state\.codeHidden, state\.beatHidden\);/);
});

test('the colour boxes switched off or on during a recording is in its perfect copy too', () => {
  assert.match(app, /const TAKE_EXTRAS = \[[^\]]*'plainCode'\];/);
  assert.match(app, /plainCode: \(on\) => setCodeHidden\(state\.codeHidden, state\.beatHidden, on\),/);
});
