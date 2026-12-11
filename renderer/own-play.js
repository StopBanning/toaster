// Toaster's version of the song, played in the app (the song switch, Dec 10: a Hacker News comment, "wasn't able to tell if I was hearing my song or the
// generated strudel synth, maybe a toggle could make things clearer"). It plays the code on screen: the same lines (kick:, clap:, hhc:, hho:, bassline:,
// chords:, vox:, setcpm), read each bar as they are right now, on the audio clock, with Toaster's own synth sounds. No Strudel is bundled (it is AGPL, and its
// drum banks are sample files fetched from the net): the code uses a small part of Strudel's mini-notation, and this reads exactly that part.
// What it is NOT: Strudel. Its drums and its saw bass and chords are simple synths (the same kind the demo beat uses), so it sounds like a sketch of the
// song, not the song, and not what strudel.cc plays from the same lines. A muted line (_ in front, or // for one never heard) is silent, as in Strudel.

// ---------------------------------------------------------------- mini-notation
// What codegen.js writes: words, ~ for a rest, [a b] a group (one step), <a b c> one step a cycle, a*n n times as fast, a!n repeated n times as steps, a@w
// a weight of w steps, x:y kept as one word. A node is { t: 'atom', v } | { t: 'seq', steps: [{ w, node }] } | { t: 'alt', steps: [node] } | { t: 'fast', n, node }.
const WORD = /[A-Za-z0-9#._:-]/;

export function parseMini(src) {
  const s = String(src ?? '');
  let i = 0;
  const fail = (why) => { throw new Error(`mini-notation: ${why} at ${i} in "${s}"`); };
  const skip = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const number = () => {
    const m = /^\d+(?:\.\d+)?/.exec(s.slice(i));
    if (!m) fail('a number was expected');
    i += m[0].length;
    return +m[0];
  };
  function seq(close) {
    const steps = [];
    for (;;) {
      skip();
      if (i >= s.length || s[i] === close) break;
      if (s[i] === ']' || s[i] === '>') fail('an unexpected ' + s[i]);
      let node = atom(), w = 1, copies = 1;
      for (;;) {
        if (s[i] === '*') { i++; const n = number(); node = { t: 'fast', n, node }; }
        else if (s[i] === '!') { i++; copies = /\d/.test(s[i] || '') ? number() : copies + 1; }
        else if (s[i] === '@') { i++; w = number(); }
        else if (s[i] === '?') i++; // (a chance of playing: always plays)
        else break;
      }
      for (let k = 0; k < Math.max(1, Math.round(copies)); k++) steps.push({ w, node });
    }
    return steps;
  }
  function atom() {
    if (s[i] === '[') { i++; const steps = seq(']'); if (s[i] !== ']') fail('a ] was expected'); i++; return { t: 'seq', steps }; }
    if (s[i] === '<') { i++; const steps = seq('>'); if (s[i] !== '>') fail('a > was expected'); i++; return { t: 'alt', steps: steps.map((x) => x.node) }; }
    if (s[i] === '~') { i++; return { t: 'atom', v: null }; }
    const from = i;
    while (i < s.length && WORD.test(s[i])) i++;
    if (i === from) fail('a word was expected');
    const v = s.slice(from, i);
    return { t: 'atom', v: v === '-' ? null : v };
  }
  const steps = seq(null);
  if (i < s.length) fail('left over');
  return { t: 'seq', steps };
}

// The events of one cycle (cycle number cyc: the time from cyc to cyc + 1, in cycles): [{ s, e, v }], start and end in cycles.
export function events(node, cyc) {
  if (node.t === 'atom') return node.v == null ? [] : [{ s: cyc, e: cyc + 1, v: node.v }];
  if (node.t === 'seq') {
    const total = node.steps.reduce((n, x) => n + x.w, 0);
    if (!total) return [];
    const out = [];
    let at = 0;
    for (const { w, node: child } of node.steps) {
      const a = at / total, b = (at + w) / total;
      for (const ev of events(child, cyc)) out.push({ s: cyc + a + (ev.s - cyc) * (b - a), e: cyc + a + (ev.e - cyc) * (b - a), v: ev.v });
      at += w;
    }
    return out;
  }
  if (node.t === 'alt') {
    const n = node.steps.length;
    if (!n) return [];
    const k = Math.floor(cyc / n), pick = node.steps[((cyc % n) + n) % n];
    return events(pick, k).map((ev) => ({ s: ev.s + (cyc - k), e: ev.e + (cyc - k), v: ev.v }));
  }
  if (node.t === 'fast') {
    const n = Math.max(1, Math.round(node.n)), out = [];
    for (let j = 0; j < n; j++) {
      for (const ev of events(node.child ?? node.node, cyc * n + j)) out.push({ s: cyc + (j + (ev.s - (cyc * n + j))) / n, e: cyc + (j + (ev.e - (cyc * n + j))) / n, v: ev.v });
    }
    return out;
  }
  return [];
}

// .struct(): the notes of one pattern, on the beats of another (where the second has an event, the first's note sounding at its start)
export function structured(noteEvents, structEvents) {
  const out = [];
  for (const g of structEvents) {
    const n = noteEvents.find((x) => x.s <= g.s + 1e-9 && g.s < x.e - 1e-9);
    if (n) out.push({ s: g.s, e: g.e, v: n.v });
  }
  return out;
}

// ---------------------------------------------------------------- notes
const PC = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
// "e2" 40, "c#2" 37, "eb1" 27 (middle C is c4 = 60, as Strudel's and codegen's names); null if it is no note
export function noteMidi(name) {
  const m = /^([a-g])(#|b)?(-?\d)$/i.exec(String(name || ''));
  if (!m) return null;
  return 12 * (+m[3] + 1) + PC[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}
// "Am" -> its notes, voiced in the middle of the keyboard: the root between c3 and b3, then the third, the fifth and the root an octave up. null if it is no chord.
export function chordMidis(name) {
  const m = /^([A-G](?:#|b)?)(m?)/.exec(String(name || ''));
  if (!m) return null;
  const root = (PC[m[1][0].toLowerCase()] + (m[1][1] === '#' ? 1 : m[1][1] === 'b' ? -1 : 0) + 12) % 12;
  const low = 48 + root, r = low > 59 ? low - 12 : low;
  return [r, r + (m[2] ? 3 : 4), r + 7, r + 12];
}
const hz = (m) => 440 * 2 ** ((m - 69) / 12);

// ---------------------------------------------------------------- the code, read
const live = (t) => { const x = String(t ?? '').trim(); return x && !x.startsWith('//') && !x.startsWith('_') ? x : null; };
const quoted = (re, line) => re.exec(line)?.[1];
const tryParse = (src) => { try { return parseMini(src); } catch { return null; } };

// The program the code lines say, by line id (the same texts the page shows, codegen.js LINE_IDS): { cpm, parts, why }.
//   cpm: cycles (bars) a minute, from setcpm(120/4) or setcpm(20); 0 when the beat is not known yet
//   parts: [{ id, kind: 'drum' | 'bass' | 'chords' | 'lead', word, node, struct?, gain, lpf }] for each line that is not muted
//   why: '' when there is something to play, else the words for what is missing
export function readProgram(texts) {
  const t = texts || {};
  const tempo = live(t.tempo);
  const tm = tempo && /^setcpm\(\s*([\d.]+)\s*(?:\/\s*([\d.]+))?\s*\)/.exec(tempo);
  const cpm = tm ? +tm[1] / (tm[2] ? +tm[2] : 1) : 0;
  const parts = [];
  const drum = { bd: 'bd', sd: 'cp', hhc: 'hh', hho: 'oh' };
  for (const id of ['bd', 'sd', 'hhc', 'hho']) {
    const line = live(t[id]);
    const body = line && quoted(/\bs\("([^"]*)"\)/, line);
    const node = body && tryParse(body);
    if (!node) continue;
    const g = /\.gain\(\s*([\d.]+)\s*\)/.exec(line);
    parts.push({ id, kind: 'drum', word: drum[id], node, gain: g ? +g[1] : id === 'hho' ? 0.4 : 0.5 });
  }
  const bass = live(t.bassline), bn = bass && quoted(/\bnote\("([^"]*)"\)/, bass), bnode = bn && tryParse(bn);
  if (bnode) {
    const st = quoted(/\.struct\("([^"]*)"\)/, bass), snode = st ? tryParse(st) : null;
    const lp = /\.lpf\(\s*([\d.]+)\s*\)/.exec(bass);
    parts.push({ id: 'bassline', kind: 'bass', node: bnode, struct: snode, lpf: lp ? +lp[1] : 600 });
  }
  const ch = live(t.chords), cn = ch && quoted(/\bchord\("([^"]*)"\)/, ch), cnode = cn && tryParse(cn);
  if (cnode) {
    const lp = /\.lpf\(\s*([\d.]+)\s*\)/.exec(ch);
    parts.push({ id: 'chords', kind: 'chords', node: cnode, lpf: lp ? +lp[1] : 2400 });
  }
  const vox = live(t.vox), vn = vox && quoted(/\.slice\(\s*16\s*,\s*"([^"]*)"\s*\)/, vox), vnode = vn && tryParse(vn);
  if (vnode) parts.push({ id: 'vox', kind: 'lead', node: vnode });
  let why = '';
  if (!(cpm > 0)) why = 'it has not found the beat yet';
  else if (!parts.length) why = 'no part of the code is playing yet';
  return { cpm, parts, why };
}

// Where each sound goes in a cycle: [{ at (cycles from the cycle's start, 0 to 1), dur (cycles), kind, ... }] for cycle number cyc.
export function cycleSounds(program, cyc) {
  const out = [];
  for (const p of program.parts) {
    let evs = events(p.node, cyc);
    if (p.kind === 'bass' && p.struct) evs = structured(evs, events(p.struct, cyc));
    for (const ev of evs) {
      const at = ev.s - cyc, dur = ev.e - ev.s;
      if (p.kind === 'drum') out.push({ at, dur, id: p.id, kind: 'drum', word: p.word, gain: p.gain });
      else if (p.kind === 'bass') { const m = noteMidi(ev.v); if (m != null) out.push({ at, dur, id: p.id, kind: 'bass', midi: m, lpf: p.lpf }); }
      else if (p.kind === 'chords') { const m = chordMidis(ev.v); if (m) out.push({ at, dur, id: p.id, kind: 'chords', midis: m, lpf: p.lpf }); }
      else if (p.kind === 'lead') { const n = /^\d{1,2}$/.test(ev.v) ? 60 + (+ev.v % 12) : noteMidi(ev.v); if (n != null) out.push({ at, dur, id: p.id, kind: 'lead', midi: n }); }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

// ---------------------------------------------------------------- the sounds
// A small synth on a Web Audio context (the demo beat's kind): kick, clap, hats, a saw bass, a supersaw chord, a triangle lead. Each sound is made
// at the time it is to be heard and lets itself go when it has finished.
export function makeSynth(ctx, out) {
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const nd = noise.getChannelData(0);
  let seed = 12345;
  for (let i = 0; i < nd.length; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; nd[i] = seed / 2147483648 - 1; } // (a fixed noise: the same hit every time)
  const env = (g, t, attack, peak, hold, release) => {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setValueAtTime(peak, t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
  };
  const hit = (t, type, freq, q, peak, decay) => {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; f.type = type; f.frequency.value = freq; f.Q.value = q;
    env(g, t, 0.001, peak, 0, decay);
    s.connect(f).connect(g).connect(out);
    s.start(t); s.stop(t + decay + 0.05);
  };
  const tone = (t, type, freq, dur, peak, lpf, detune = 0) => {
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq; o.detune.value = detune;
    f.type = 'lowpass'; f.frequency.value = lpf; f.Q.value = 1;
    env(g, t, 0.008, peak, Math.max(0, dur - 0.05), 0.12);
    o.connect(f).connect(g).connect(out);
    o.start(t); o.stop(t + dur + 0.2);
  };
  return {
    drum(t, word, gain = 0.5) {
      if (word === 'bd') {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
        env(g, t, 0.002, 0.95, 0, 0.36);
        o.connect(g).connect(out); o.start(t); o.stop(t + 0.45);
      } else if (word === 'cp') { hit(t, 'bandpass', 1500, 1.1, 0.55, 0.16); hit(t + 0.012, 'bandpass', 1500, 1.1, 0.45, 0.18); }
      else if (word === 'hh') hit(t, 'highpass', 7000, 0.7, Math.min(1, gain) * 0.9, 0.05);
      else if (word === 'oh') hit(t, 'highpass', 6500, 0.7, Math.min(1, gain) * 0.9, 0.28);
    },
    bass(t, midi, dur, lpf = 600) { tone(t, 'sawtooth', hz(midi), dur, 0.32, Math.min(4000, Math.max(100, lpf))); tone(t, 'sine', hz(midi), dur, 0.25, 400); },
    chord(t, midis, dur, lpf = 2400) { for (const m of midis) for (const d of [-9, 0, 9]) tone(t, 'sawtooth', hz(m), dur, 0.05, Math.min(9000, Math.max(200, lpf)), d); },
    lead(t, midi, dur) { tone(t, 'triangle', hz(midi), dur, 0.2, 5000); },
  };
}

// ---------------------------------------------------------------- the player
// Plays the program on the audio clock, a cycle at a time, reading the code again at each cycle's start (so it follows the song as the code does).
//   texts(): the code's lines by id (the page's lineTexts)   phase(): the bar's place in the four-bar slot, so <a b c d> starts where the code's highlight is
//   playing(): whether the song is playing (a paused song makes no sound)   sound: a synth (makeSynth)   timer: setInterval and clearInterval (replaceable)
export const LOOKAHEAD = 0.25, TICK_MS = 40;
export function createOwnPlayer({ now, texts, phase = () => 0, playing = () => true, sound, timer = { set: (fn, ms) => setInterval(fn, ms), clear: (h) => clearInterval(h) } }) {
  let handle = null, next = 0, cycle = 0, last = { cpm: 0, parts: [], why: 'not started' };
  const player = {
    get running() { return handle !== null; },
    get last() { return last; },
    // what the code says to play right now (the page asks before it switches, and says why when there is nothing)
    peek() { last = readProgram(texts()); return last; },
    start() {
      if (handle !== null) return;
      next = 0;
      cycle = ((Math.floor(phase()) % 4) + 4) % 4;
      player.tick();
      handle = timer.set(() => player.tick(), TICK_MS);
    },
    stop() { if (handle !== null) timer.clear(handle); handle = null; },
    tick() {
      const t = now();
      if (next && next - t > LOOKAHEAD) return;
      if (!playing()) { next = 0; return; }
      const program = last = readProgram(texts());
      if (!(program.cpm > 0) || !program.parts.length) { next = 0; return; } // (nothing to play yet: try again at the next tick)
      const len = 60 / program.cpm;
      if (!next || next < t) next = t + 0.05; // (just started, or fell behind: from now)
      for (const s of cycleSounds(program, cycle)) {
        const when = next + s.at * len, dur = Math.max(0.05, s.dur * len * 0.95);
        if (s.kind === 'drum') sound.drum(when, s.word, s.gain);
        else if (s.kind === 'bass') sound.bass(when, s.midi, dur, s.lpf);
        else if (s.kind === 'chords') sound.chord(when, s.midis, dur, s.lpf);
        else if (s.kind === 'lead') sound.lead(when, s.midi, dur);
      }
      next += len;
      cycle++;
    },
  };
  return player;
}
