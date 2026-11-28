// The voice pulled out of a stretch of recording, for the export's tune (renderer/tune.js): the worker (stems-worker.js) started
// now and let go after. Where the splitter is not installed, or it fails, or it takes too long, the answer says why and the
// export's tune is read from the whole mix as before.
//
//   await splitVoice(audio, { rate, prefer, parts, onProgress })  -> { vocals: Float32Array (mono, the same rate and length), parts: { other?, bass?, drums? }
//                                                             (those asked for in `parts`), backend, ms }
//                                                             or { vocals: null, why, absent? }
export function splitVoice(audio, { rate = 22050, prefer = 'webgpu', threads = 0, parts = [], right = null, onProgress = () => {}, WorkerClass = globalThis.Worker } = {}) {
  return new Promise((resolve) => {
    let worker, done = false, timer = null;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { worker?.terminate(); } catch { /* gone already */ }
      resolve(result);
    };
    try { worker = new WorkerClass(new URL('./stems-worker.js', import.meta.url), { type: 'module' }); } catch (err) { return finish({ vocals: null, why: String(err?.message || err) }); }
    // (on this Mac about 3 s of sound a second; a plain machine's processor about 1: so twice the stretch's own length, and a minute)
    const seconds = audio.length / rate;
    timer = setTimeout(() => finish({ vocals: null, why: 'pulling the voice out took too long' }), 60000 + seconds * 2000);
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') return;
      if (data.type === 'progress') onProgress(data.done);
      else if (data.type === 'vocals') finish({ vocals: data.audio, parts: data.parts || {}, backend: data.backend, threads: data.threads, ms: data.ms, loadMs: data.loadMs, segments: data.segments, spent: data.spent });
      else if (data.type === 'absent') finish({ vocals: null, absent: true, why: data.why });
      else finish({ vocals: null, why: data.error || 'the voice could not be pulled out' });
    };
    worker.onerror = (e) => { e.preventDefault?.(); finish({ vocals: null, why: e.message || 'the voice could not be pulled out' }); };
    try { worker.postMessage({ audio, right, rate, prefer, threads, parts }, right ? [audio.buffer, right.buffer] : [audio.buffer]); } catch (err) { finish({ vocals: null, why: String(err?.message || err) }); }
  });
}

// ---------------------------------------------------------------- the worker's arithmetic (here so it can be tested; stems-worker.js uses it)
// 22050 -> 44100 and back: the model was trained at 44.1 kHz. A short half-band filter (31 taps, a Kaiser window) does both: it is flat to about 8.5 kHz
// and half-way down at the old rate's own limit, where the first version (a sample between each two as the mean of its neighbours, and each pair's mean
// back: "3/4 itself and 1/4 the next") lost 0.7 dB at 3.15 kHz, 2.7 at 6.3, 4.2 at 8 and 5.8 at 10: with the splitter's own loss, most of the dullness
// of the rebuilt song's top end (Around the World and Toxic both 4 to 5 dB down from 6 to 10 kHz; backlog/big-brother/2026-11-27-atw-rebuild.md, fix 3).
// A half-band filter's even taps (the centre apart) are zero, so each doubled sample between the recording's own is 8 products and the recording's own
// are kept as they are.
const HALF = (() => {   // the odd taps h[1], h[3], ... h[15] of the half-band low-pass (cut at a quarter of the doubled rate), Kaiser window, beta 5.5
  const I0 = (x) => { let s = 1, t = 1; for (let k = 1; k < 30; k++) { t *= (x / (2 * k)) ** 2; s += t; } return s; }, beta = 5.5, M = 15;
  const w = (m) => I0(beta * Math.sqrt(1 - (m / (M + 1)) ** 2)) / I0(beta);
  return Float64Array.from({ length: 8 }, (_, k) => { const m = 2 * k + 1; return 0.5 * (Math.sin(Math.PI * m / 2) / (Math.PI * m / 2)) * w(m); });
})();
export function up2(x) {
  const n = x.length, y = new Float32Array(n * 2), at = (i) => x[i < 0 ? 0 : i >= n ? n - 1 : i];
  for (let i = 0; i < n; i++) {
    y[2 * i] = x[i];
    let s = 0;   // the sample between i and i + 1: odd taps m = +-1, +-3, ... on the neighbours either side (the filter is symmetric)
    for (let k = 0; k < 8; k++) s += HALF[k] * (at(i - k) + at(i + 1 + k));
    y[2 * i + 1] = 2 * s;
  }
  return y;
}
export function down2(y) {
  const n = y.length, x = new Float32Array(n >> 1), at = (i) => y[i < 0 ? 0 : i >= n ? n - 1 : i];
  for (let i = 0; i < x.length; i++) {
    let s = 0.5 * y[2 * i];
    for (let k = 0; k < 8; k++) s += HALF[k] * (at(2 * i - 1 - 2 * k) + at(2 * i + 1 + 2 * k));
    x[i] = s;
  }
  return x;
}
// Where each of the model's segments starts: `seg` samples long, each overlapping the one before by `overlap` of its length.
// A last segment that would start inside the one before's reach is left out: that one already covers the end.
export function segmentStarts(total, seg, overlap = 0.25) {
  const stride = Math.floor(seg * (1 - overlap)), lap = seg - stride, starts = [];
  for (let s = 0; s === 0 || s + lap < total; s += stride) starts.push(s);
  return starts;
}
// The cross-fade over a segment's n samples: up over half a stride at its start, down over half a stride at its end, never 0
// (a segment's own edge still counts for something where it is the only one there)
export const fadeWeight = (i, n, stride) => Math.max(1e-3, Math.min(1, i / (stride * 0.5), (n - i) / (stride * 0.5)));

