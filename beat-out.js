// The beat, sent out (Ctrl+K "beat out to Lights Hub", off by default): what the engine hears, as a small report that main.js
// posts to Lights Hub on this Mac (http://127.0.0.1:8737/api/beat), so something that can't hear the music (Glass Earth's
// Toaster player on a Samsung TV) can move in time with it. Nothing goes anywhere else, and nothing is sent while it's off.
//
// A report says where the beat is now, not when the next one comes: { locked, bpm, beatAgo, barBeat, level }. beatAgo is
// how long ago (seconds) the last beat was, barBeat which beat of its bar that was (0 is the bar's first), level how loud it
// is (0-1, as the app's own meters read it). Whoever gets it carries the beat on by itself from there (beatAgo + the time
// since, modulo 60 / bpm), so a report a second or two is enough and its trip over the network costs nothing in time.
// With no beat (nothing playing, or the tempo not found yet) it's { locked: false }, which stops the pulsing over there.

// The report for time t (seconds on the app's clock) from the engine's tempo (renderer/engine.js: the beat number at t is
// n0 + (t - t0) / P, less the downbeat's place, down).
export function beatReport(eng, t) {
  const T = eng?.tempo;
  if (!T || !T.locked || !(T.P > 0) || !(T.bpm > 0) || !Number.isFinite(T.t0)) return { locked: false };
  const x = T.n0 + (t - T.t0) / T.P - (T.down || 0), b = Math.floor(x);
  const level = Math.min(1, Math.max(0, (20 * Math.log10(eng.level || 1e-6) + 50) / 50));
  return {
    locked: true,
    bpm: Math.round(T.bpm * 100) / 100,
    beatAgo: Math.round((x - b) * T.P * 1000) / 1000,
    barBeat: ((b % 4) + 4) % 4,
    level: Math.round(level * 100) / 100,
  };
}

// Whether a report is worth sending now: a change of locked, or (while locked) a second gone since the last one; with no
// beat, nothing more than the one that said so.
export function dueReport(last, report, now) {
  if (!last) return true;
  if (last.report.locked !== report.locked) return true;
  return report.locked && now - last.at >= 1;
}
