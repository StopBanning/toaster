// The song switch: what you hear, the song or Toaster's version of it (own-play.js: the code on screen, played with Toaster's own sounds). The song keeps
// going underneath (the analysis, the picture and the code listen to it the same either way): the switch only turns the song's sound down and the code's up,
// so flipping back is the song at the place it has got to, not the place you left it.
// It can turn down only a sound Toaster plays itself: a file, the library, the radio, the demo. Another app's music (the system's sound), a browser tab's, a
// microphone's and a YouTube link's own window are not Toaster's to turn down, and Toaster's version on top of them would be heard by Toaster too (it listens
// to the system's sound) and written into the code: so for those it says why and stays on the song.

export const MUTABLE = new Set(['file', 'radio', 'demo']);
export const SONG = 'song', OWN = 'own';
// how loud Toaster's version plays against the song at full (measured in the muted copy: the demo beat's level 0.39, Toaster's version at 1 was 0.57)
export const OWN_LEVEL = 0.65;
export const WORDS = { song: 'the song', own: "toaster's version" };

const WHO = { system: "another app's sound", input: "a microphone or line-in's sound", tab: "another tab's sound", youtube: "YouTube's own window's sound" };
// null if Toaster plays this source's sound itself (so it can turn it down), else the words for why it can't
export function blocker(source) {
  if (!source) return "Nothing is playing yet: start the demo or a song, then switch to Toaster's version.";
  if (MUTABLE.has(source)) return null;
  return `Toaster can't turn down ${WHO[source] || 'this sound'}: its version would play on top of it, and Toaster would hear itself. Play a file or the demo here, or pause the other sound and use the code's play button.`;
}
// the words when there is nothing written to play yet
export const nothingWritten = (why) => `Toaster hasn't written anything it can play yet (${why || 'it has not heard enough'}). Give the song a few more seconds, then switch.`;
export const FIRST = "Playing the code on screen with Toaster's own sounds: a rough sketch of the song, not a copy. The song is still going underneath.";

// ctx: the audio context (its clock); songOut and ownOut: the gain nodes the song's sound and Toaster's version go out through; player: own-play.js createOwnPlayer;
// getSource(): the source now ('file', 'demo', ... or null); say(text): a notice; onChange(mode): the page repaints its control.
export function createSongSwitch({ ctx, songOut, ownOut, player, getSource, say = () => {}, onChange = () => {} }) {
  let mode = SONG, told = false, stopTimer = null;
  const FADE = 0.03; // (time constant, seconds: about a tenth of a second to settle)
  const ramp = (node, to) => {
    const t = ctx.currentTime;
    node.gain.cancelScheduledValues(t);
    node.gain.setTargetAtTime(to, t, FADE);
  };
  const apply = (next) => { mode = next; onChange(mode); };
  const sw = {
    get mode() { return mode; },
    // Where Toaster's version can be heard from here: { ok: true } or { ok: false, why } (and the page says it)
    can() {
      const source = getSource();
      const b = blocker(source);
      if (b) return { ok: false, why: b };
      const program = player.peek();
      if (program.why) return { ok: false, why: nothingWritten(program.why) };
      return { ok: true };
    },
    set(want) {
      if (want === mode) return { ok: true, mode };
      if (want === OWN) {
        const c = sw.can();
        if (!c.ok) { say(c.why); return { ok: false, why: c.why, mode }; }
        clearTimeout(stopTimer);
        player.start();
        ramp(songOut, 0); ramp(ownOut, OWN_LEVEL);
        apply(OWN);
        if (!told) { told = true; say(FIRST); }
        return { ok: true, mode };
      }
      ramp(songOut, 1); ramp(ownOut, 0);
      apply(SONG);
      clearTimeout(stopTimer);
      stopTimer = setTimeout(() => { if (mode === SONG) player.stop(); }, 400); // (once Toaster's version has faded out)
      return { ok: true, mode };
    },
    toggle() { return sw.set(mode === SONG ? OWN : SONG); },
    // the source is going or has gone: the song's sound is all there is again, at once
    reset() {
      clearTimeout(stopTimer);
      player.stop();
      songOut.gain.cancelScheduledValues(ctx.currentTime); songOut.gain.value = 1;
      ownOut.gain.cancelScheduledValues(ctx.currentTime); ownOut.gain.value = 0;
      if (mode !== SONG) apply(SONG);
    },
  };
  return sw;
}
