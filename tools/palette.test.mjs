import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchCommands, actionCommands } from '../renderer/palette.js';

const entries = [
  { name: 'whale sharks' },
  { name: 'sharks' },
  { name: 'record', aliases: ['rec', 'recording'] },
  { name: 'handheld screens: the Japan edition', aliases: ['jp', 'japan'] },
];

test('a name that starts with it beats a word that starts with it, which beats anywhere', () => {
  assert.equal(matchCommands(entries, 'SHA')[0].name, 'sharks');
  assert.equal(matchCommands(entries, 'shar')[1].name, 'whale sharks');
});

test('aliases: rec for recording, jp for the Japan edition', () => {
  assert.equal(matchCommands(entries, 'rec')[0].name, 'record');
  assert.match(matchCommands(entries, 'jp')[0].name, /Japan/);
});

test('keys are looked up from the current bindings', () => {
  let key = 'M';
  const actions = [{ id: 'rec', run() {} }];
  assert.equal(actionCommands(actions, () => key)[0].key, 'M');
  key = 'R';
  assert.equal(actionCommands(actions, () => key)[0].key, 'R');
});

test('an empty search, ties in list order, the cap and no matches', () => {
  assert.equal(matchCommands(entries, '', 2).length, 2);
  assert.deepEqual(matchCommands(entries, 'missing'), []);
  assert.equal(matchCommands(entries, '   ')[0], entries[0]);
});

test('a stranger\'s words find the right command (HN, Dec 10): hear / play code -> open in Strudel; file / mic / demo / youtube -> audio source; help -> help', () => {
  const actions = ['rec', 'strudel', 'source', 'cam'].map((id) => ({ id, run() {} }));
  const all = [...actionCommands(actions, () => ''), { id: 'help', name: 'help: the keys and how it works', aliases: ['help', 'how', 'tutorial', 'keys', 'guide'] }];
  const first = (q) => matchCommands(all, q)[0]?.id;
  for (const q of ['hear', 'play code', 'listen']) assert.equal(first(q), 'action:strudel', q);
  for (const q of ['file', 'mic', 'demo', 'youtube', 'microphone']) assert.equal(first(q), 'action:source', q);
  for (const q of ['help', 'tutorial', 'how']) assert.equal(first(q), 'help', q);
  assert.equal(first('rec'), 'action:rec', 'rec keeps its words');
  const app = fs.readFileSync(new URL('../renderer/app.js', import.meta.url), 'utf8');
  assert.match(app, /\{ id: 'help', name: 'help: the keys and how it works', key: '\?', aliases: \['help', 'how', 'tutorial', 'keys', 'guide'\], run: \(\) => \$\('help'\)\.showModal\(\) \},/, 'the help entry is in the palette');
});
