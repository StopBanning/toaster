// The drum kit the song's code names: .bank("RolandTR909") was written for every song, whatever its drums sounded like (a comment on the
// Caramelldansen reel: "It calls everything a roland 909 even when it obviously is not a 909"). The engine measures each kick's low end
// (where its pitch starts, how far it falls, how much of it is left 120 and 220 ms on) and each hat's top (how bright, how long it rings),
// the picker reads the medians, and the code names the bank that sounds most like them. Strudel has these banks built in
// (the tidal-drum-machines set at strudel.cc), so no sample files ship with Toaster and nothing is downloaded. The rebuilt song
// (rebuild.js) plays sounds cut from the song itself, under the song's own bank name; it never used a 909.
//
// Settled once per song: the first 909 is the fallback, a pick needs MIN_KICKS kicks measured, and after that it only changes
// if a later look disagrees twice running (so a song that opens on a different groove than it keeps doesn't flicker).

export const BANKS = { tr909: 'RolandTR909', tr808: 'RolandTR808', linn: 'LinnDrum' };
export const FALLBACK = BANKS.tr909;
export const MIN_KICKS = 12, MIN_HATS = 10, KEEP = 96, LOOK_EVERY = 24;

const median = (xs) => {
  if (!xs.length) return null;
  const a = [...xs].sort((p, q) => p - q), m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
const push = (xs, x) => { xs.push(x); if (xs.length > KEEP) xs.shift(); };

// What the measurements say, as numbers a pick can read:
//   kick.start  Hz the kick starts at (its first 5-45 ms, low end only); kick.fall: that over where it is 60-120 ms in (1 = no fall)
//   kick.tail1, kick.tail2  how much of its level is left 100-160 and 190-260 ms after it started (net of the bass under it), against its first 40 ms
//   hat.bright  log10 of the hat's 8-16 kHz against its 3-8 kHz;  hat.ring  seconds till it has died away 30 dB (or 0.4)
export function summarize(kicks, hats) {
  const med = (xs, k) => median(xs.map((x) => x[k]).filter((v) => Number.isFinite(v)));
  const ks = kicks.filter((k) => k.start > 0);
  return {
    kicks: kicks.length, hats: hats.length,
    start: med(ks, 'start'), fall: med(ks.filter((k) => k.late > 0), 'fall'),
    tail1: med(kicks, 'tail1'), tail2: med(kicks, 'tail2'),
    bright: med(hats, 'bright'), ring: med(hats, 'ring'),
  };
}

// The bank for a summary: { bank, why } where why says which numbers decided it. Three banks, each only on its own evidence; anything
// else stays on the 909 (house, techno, trance and every kick the numbers can't place). The limits are from 27 songs measured on Dec 4
// (tools/fixtures/kit-measured.json: the numbers and what each song is): they separate those songs, and they are not a claim about every
// song. A trap kick buried in a loud bass (Travis Scott's Fein, SZA's Saturn) shows no long tail here and stays on the 909.
//   808   the kick rings on: 100-160 ms in it is still at least its level in the first 40 ms, and at 190-260 ms still .7 of it. And the hats,
//         when heard, are not dull (8-16 kHz against 3-8 kHz above -0.6): a stomp or a clap with a room's tail also rings on, with no hats
//         (We Will Rock You: tail 1.7, hats -1.3)
//   Linn  a dry kick with its weight in the mids: it starts at 50 Hz or more, falls a little (0.85-1.3 times), and is gone by 100 ms (at most .4
//         of its first level) and by 190 ms (at most .1): Thriller, Somebody's Watching Me, Ghostbusters
export const LIMITS = { ring1: 1.0, ring2: 0.7, dullHat: -0.6, linnStart: 50, linnFall: [0.85, 1.3], linnTail1: 0.4, linnTail2: 0.1 };
export function pickBank(s) {
  if (!s || s.kicks < MIN_KICKS) return { bank: FALLBACK, why: 'too few kicks heard yet' };
  const L = LIMITS, f = (x) => (Number.isFinite(x) ? x : null);
  const t1 = f(s.tail1), t2 = f(s.tail2), start = f(s.start), fall = f(s.fall), hat = f(s.bright);
  if (t1 !== null && t2 !== null && t1 >= L.ring1 && t2 >= L.ring2 && (hat === null || hat > L.dullHat)) return { bank: BANKS.tr808, why: `the kick rings on (${t1.toFixed(2)}, ${t2.toFixed(2)} of its start)` };
  if (t1 !== null && t2 !== null && start !== null && fall !== null && start >= L.linnStart && fall >= L.linnFall[0] && fall <= L.linnFall[1] && t1 <= L.linnTail1 && t2 <= L.linnTail2) {
    return { bank: BANKS.linn, why: `a dry kick from ${Math.round(start)} Hz, gone by 100 ms` };
  }
  return { bank: FALLBACK, why: 'no kit of the others fits' };
}

// A song with hardly any drums (an orchestral piece, an ambient one, a solo piano): the kicks it has are too few to measure (kit.js waits
// for MIN_KICKS) and the code named the 909 all the same (tgv on Hacker News, Dec 10: "My orchestral demo track also renders with a TR-909").
// Counted once a bar, as the engine closes one: in how many of them a kick or a clap played, and a hat. After SPARSE_BARS bars with a
// fifth of them or fewer (bars with drums .25, hats .25, on 55 songs and two made-up orchestral pieces on the detection bench the real songs
// were at .37 and more, the orchestral ones at .10 and less), the code names the natural-sounding LinnDrum, and goes back to the measured
// kit when the drums come in (.33, the margin keeps a song at the line from flickering).
export const SPARSE_BANK = BANKS.linn;
export const SPARSE_BARS = 24, SPARSE_IN = 0.25, SPARSE_OUT = 0.33;

export function createKit() {
  const kit = {
    bank: FALLBACK, measured: FALLBACK, settled: false, measuredSettled: false, why: 'too few kicks heard yet',
    kicks: [], hats: [], looks: 0, against: 0,
    bars: 0, drumBars: 0, hatBars: 0, sparse: false,
    addKick(k) { push(kit.kicks, k); kit.n++; kit.look(); },
    addHat(h) { push(kit.hats, h); },
    // one bar closed: did a kick or a clap play in it, did a hat
    addBar({ drum, hat }) {
      kit.bars++; if (drum) kit.drumBars++; if (hat) kit.hatBars++;
      if (kit.bars < SPARSE_BARS) return;
      const share = Math.max(kit.drumBars, kit.hatBars) / kit.bars;
      const sparse = kit.sparse ? share < SPARSE_OUT : share < SPARSE_IN;
      if (sparse !== kit.sparse) { kit.sparse = sparse; kit.refresh(); }
    },
    summary() { return summarize(kit.kicks, kit.hats); },
    // the bank the code names: a sparse song's, else what the kicks and hats measure
    refresh() {
      kit.bank = kit.sparse ? SPARSE_BANK : kit.measured;
      kit.settled = kit.measuredSettled || kit.sparse;
      if (kit.sparse) kit.why = 'hardly any drums in the song';
    },
    // look again every LOOK_EVERY kicks once there are enough
    look() {
      const n = kit.n;
      if (kit.kicks.length < MIN_KICKS || (kit.measuredSettled && n < kit.nextLook)) return;
      const r = pickBank(kit.summary());
      if (!kit.measuredSettled) { kit.measured = r.bank; kit.why = r.why; kit.measuredSettled = true; kit.against = 0; }
      else if (r.bank !== kit.measured) { if (++kit.against >= 2) { kit.measured = r.bank; kit.why = r.why; kit.against = 0; } }
      else kit.against = 0;
      kit.refresh();
      kit.nextLook = n + LOOK_EVERY;
    },
    n: 0, nextLook: 0,
  };
  return kit;
}
