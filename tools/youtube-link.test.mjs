// Issue 22, paste a YouTube link: the link's video out of whatever was pasted (watch, youtu.be, shorts, music.youtube.com, embed, a playlist reduced to
// one video), and the words for each way the player fails. (Toaster listens to the video playing in YouTube's own embedded player; nothing is downloaded.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYoutubeLink, seconds, embedUrl, youtubeProblem, youtubeRow, NOT_A_LINK, PLAYLIST_PAGE } from '../renderer/youtube-link.js';

const ID = 'RoyhRUKyBXo';

test('every kind of link names its video', () => {
  const same = (text, kind) => assert.deepEqual(parseYoutubeLink(text), { id: ID, start: 0, kind, fromList: false }, text);
  same(`https://www.youtube.com/watch?v=${ID}`, 'watch');
  same(`youtube.com/watch?v=${ID}`, 'watch');
  same(`  http://m.youtube.com/watch?v=${ID}  `, 'watch');
  same(`https://youtu.be/${ID}`, 'short link');
  same(`https://youtu.be/${ID}?si=abc123`, 'short link');
  same(`https://www.youtube.com/shorts/${ID}`, 'short');
  same(`https://music.youtube.com/watch?v=${ID}&si=xyz`, 'music');
  same(`https://www.youtube.com/embed/${ID}`, 'embed');
  same(`https://www.youtube-nocookie.com/embed/${ID}`, 'embed');
  same(`https://www.youtube.com/live/${ID}?feature=share`, 'live');
});

test('a playlist is reduced to the one video; a playlist page alone is said so', () => {
  assert.deepEqual(parseYoutubeLink(`https://www.youtube.com/watch?v=${ID}&list=PLabcdefghijk&index=3`), { id: ID, start: 0, kind: 'watch', fromList: true });
  assert.deepEqual(parseYoutubeLink(`https://youtu.be/${ID}?list=PLabcdefghijk`), { id: ID, start: 0, kind: 'short link', fromList: true });
  assert.deepEqual(parseYoutubeLink('https://www.youtube.com/playlist?list=PLabcdefghijk'), { error: PLAYLIST_PAGE });
  assert.deepEqual(parseYoutubeLink('https://www.youtube.com/watch?list=PLabcdefghijk'), { error: PLAYLIST_PAGE });
});

test('a start time in the link is kept, in every way YouTube writes it', () => {
  const at = (t) => parseYoutubeLink(`https://youtu.be/${ID}?t=${t}`).start;
  assert.equal(at('90'), 90);
  assert.equal(at('90s'), 90);
  assert.equal(at('1m30s'), 90);
  assert.equal(at('1h2m3s'), 3723);
  assert.equal(parseYoutubeLink(`https://www.youtube.com/watch?v=${ID}&start=45`).start, 45);
  assert.equal(parseYoutubeLink(`https://www.youtube.com/watch?v=${ID}#t=2m`).start, 120);
  assert.equal(seconds('nonsense'), 0);
  assert.equal(seconds(''), 0);
});

test('what is not a YouTube address is null (so the finder stays quiet while a command is typed); a YouTube page that is not a video is refused in words', () => {
  for (const text of ['', '   ', 'hello', 'file', 'play code', 'youtube', 'next scene', 'https://example.com/watch?v=' + ID, 'ftp://youtube.com/watch?v=' + ID, 'javascript:alert(1)', 'a b c', 'x'.repeat(500)]) {
    assert.equal(parseYoutubeLink(text), null, text);
  }
  assert.deepEqual(parseYoutubeLink('https://www.youtube.com/watch?v=short'), { error: NOT_A_LINK });
  assert.deepEqual(parseYoutubeLink('https://www.youtube.com/'), { error: NOT_A_LINK });
  assert.deepEqual(parseYoutubeLink('https://www.youtube.com/@NASA'), { error: NOT_A_LINK });
  assert.deepEqual(parseYoutubeLink('https://youtu.be/'), { error: NOT_A_LINK });
  assert.equal(parseYoutubeLink(`https://evil.example/youtube.com/watch?v=${ID}`), null);
  assert.equal(parseYoutubeLink(`https://youtube.com.evil.example/watch?v=${ID}`), null);
  assert.equal(parseYoutubeLink(null), null);
  assert.equal(parseYoutubeLink(42), null);
});

test('the embed address is YouTube\'s own player, autoplaying, with the player API on and the start time kept', () => {
  const u = new URL(embedUrl(ID, 90.7));
  assert.equal(u.origin + u.pathname, `https://www.youtube.com/embed/${ID}`);
  assert.equal(u.searchParams.get('autoplay'), '1');
  assert.equal(u.searchParams.get('enablejsapi'), '1');
  assert.equal(u.searchParams.get('start'), '90');
  assert.equal(new URL(embedUrl(ID)).searchParams.has('start'), false);
});

test('each failure has its own words, and the ways out are said: embedding blocked and error 153 point at a browser tab shared', () => {
  const texts = new Set();
  for (const code of ['2', '5', '100', '101', '150', '153', 'consent', 'ad', 'timeout', 'closed', '999']) {
    const p = youtubeProblem(code);
    assert.ok(p.text.length > 20, code);
    assert.ok(['error', 'info'].includes(p.kind), code);
    texts.add(p.text);
  }
  assert.ok(texts.size >= 10, 'distinct words for the distinct cases');
  for (const code of ['101', '150', '153', 'timeout']) assert.match(youtubeProblem(code).text, /browser tab/, code);
  assert.match(youtubeProblem('101').text, /system audio/);
  assert.match(youtubeProblem('150').text, /region|age/);
  assert.match(youtubeProblem('153').text, /153/);
  assert.equal(youtubeProblem('ad').kind, 'info', 'an ad is said, it does not stop the source');
  assert.equal(youtubeProblem('consent').kind, 'info');
  assert.match(youtubeProblem('ad').text, /ad/);
  assert.match(youtubeProblem('consent').text, /cookies|region|age/);
  assert.equal(youtubeProblem('101').kind, 'error');
  assert.match(youtubeProblem(1234).text, /1234/);
});

test('the finder row: a link is a row that plays it, a bad YouTube link is a row that says why, other text is none', () => {
  const played = [], said = [];
  const play = (t) => played.push(t), say = (m) => said.push(m);
  const ok = youtubeRow(`https://youtu.be/${ID}`, play, say);
  assert.match(ok.name, /play this YouTube video/);
  ok.run();
  assert.deepEqual(played, [`https://youtu.be/${ID}`]);
  const bad = youtubeRow('https://www.youtube.com/playlist?list=PLabcdefghijk', play, say);
  assert.match(bad.name, /playlist/);
  bad.run();
  assert.deepEqual(said, [PLAYLIST_PAGE]);
  assert.equal(played.length, 1);
  assert.equal(youtubeRow('hear', play, say), null);
  assert.equal(youtubeRow('', play, say), null);
});

// The wiring, read from the files (the page itself is run in the app): the start sheet's box, the finder's row, the preload's three calls, main's handlers.
import { readFileSync } from 'node:fs';
const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('the start sheet has the link box (hidden outside the app), the finder asks for a link row, and main and the preload carry it', () => {
  const html = read('renderer/index.html');
  assert.match(html, /<form id="yt"[^>]*hidden[^>]*>[\s\S]*id="go-yt"[\s\S]*id="yt-url"[\s\S]*<\/form>/);
  const app = read('renderer/app.js');
  assert.match(app, /\$\('yt'\)\.onsubmit/);
  assert.match(app, /linkRow:/);
  assert.match(app, /state\.source === 'youtube'\) return state\.youtubeSong/);
  const palette = read('renderer/palette.js');
  assert.match(palette, /linkRow\?\.\(input\.value\)/);
  const preload = read('preload.js');
  for (const name of ['youtubeOpen', 'youtubeClose', 'onYoutube']) assert.match(preload, new RegExp(name));
  const main = read('main.js');
  assert.match(main, /ipcMain\.handle\('youtube:open'/);
  assert.match(main, /captureAnswer\(/);
  assert.doesNotMatch(main + app + read('helpers/youtube-player.cjs'), /yt-dlp|ytdl|youtube-dl/i, 'nothing is downloaded');
});

test('only the sound is kept: the page stops the picture track it must ask for', () => {
  const app = read('renderer/app.js');
  const at = app.indexOf('async function useYoutube');
  const body = app.slice(at, app.indexOf('function endYoutube', at));
  assert.match(body, /getVideoTracks\(\)\.forEach\(\(t\) => t\.stop\(\)\)/);
});
