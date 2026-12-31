// What's new, newest first: each version's additions, a line each, with the key that finds it (an
// action's id, written as the key it's set to now; in: where that key does it, when its job depends on the
// background, as A's does) or a word where there's no key. After an update
// it's shown once, in a "toaster updated" box (what came in since the version last opened); the
// help keeps the last few versions' at its top.
export const NEWS = [
  { version: '0.5.15', items: [
    { act: 'code', text: "the word that is sounding now fills with a box in its line's colour and fades over about a beat; a fourth setting shows the code without the boxes, and with Fewer flashes on there are none" },
    { key: 'the code', text: "on the light themes (whitescreen, softclub) the glass behind the code is pale now, so the dark text no longer sits on dark pictures" },
    { act: 'camfx', text: "three new camera looks the music drives: thermal (a heat camera that glows hotter as the song gets louder), pixel sort (the picture smears into streaks on each kick and bass hit) and nokia (an old green phone screen that flashes on the kick)" },
    { act: 'rec', text: "a perfect copy of a recording stays in step when the file was paused and played again during it" },
    { act: 'export', text: "X no longer freezes Toaster after a long stretch at one tempo, and a song that really runs at 160 to 200 bpm is no longer rebuilt on half its grid, which lost every other 16th" },
    { act: 'strudel', text: "a riff bass line goes to strudel.cc as the screen writes it" },
    { act: 'strudel', text: "the rebuilt songs' sounds can be read only by strudel.cc's pages now, not by any web page you have open" },
    { key: 'security', text: "Electron 44.12.2 underneath, with its security fixes" },
  ] },
  { version: '0.5.14', items: [
    { act: 'source', text: "in the app, paste a YouTube link into the start sheet or Ctrl+K and Toaster listens to it, played in YouTube's own small player window: it takes only what that player plays (no download), closing the window ends it, and when YouTube refuses a video it says why and how to share a browser tab's sound instead" },
    { key: 'Ctrl+K', text: "in the app, \"hear\" switches between the song and Toaster's version of it (the code on screen, played with Toaster's own sounds: a rough sketch, not a copy); the pill under the header does the same, on a phone too. It can turn down only a sound Toaster plays itself (a file, the radio, the demo): for another app, a browser tab, the mic or YouTube it says why not, and early in a song it says nothing is written yet" },
    { act: 'visual', text: "a new background, Arcs: soft flowing light in the cover's colours, a ring out on each kick, a swell on the bass, ribbons in a quiet stretch and a surge on a drop; the code dims softly where the light crosses it, and an untagged file's name gives the title" },
    { key: 'the code', text: "the drum kit follows the song: the code names RolandTR808, LinnDrum or RolandTR909 from the song's kicks and hats, and a song with hardly any drums (an orchestra) gets the LinnDrum; a trap kick buried in a loud bass still reads as the 909" },
    { key: 'the code', text: "a song with no beat to lock to (an orchestra, a pad) gets chords, a key and a bass note: after 20 seconds of sound it reads a chord every 3 seconds, and the code says \"no steady beat\". It is not in the saved export, and a song that locks late goes back to the usual bars" },
    { key: 'the code', text: "a drums-only file gets no chords and no key: a kick's low note is a note that stops, and a bar now needs notes that ring through it to name a chord" },
    { key: 'the code', text: "names from outside Spotify: a YouTube tab's title and channel are tidied (\"(Official Video)\" cut, a \"- Topic\" channel is the artist), a Mac asks Spotify and Music both and takes the one that is playing, and a bare \"feat.\" is cut from the song line" },
    { key: 'Ctrl+K', text: "finds what a stranger types: hear, play code, file, mic, youtube and help each land on their command, and a disabled button in the menu is greyed out" },
    { key: 'P', text: "the handheld game also speaks French, Portuguese and German, by your device's language. These words are machine translations that no native speaker has checked yet" },
  ] },
  { version: '0.5.13', items: [
    { act: 'library', text: "the library's cover has three looks, one after another on Shift+C: full ascii, half ascii (the cover framed with the characters around it, in the mini player too, a little bigger than before) and no ascii (the cover alone, filling its space)" },
    { act: 'visual', text: "the code stays readable over the pale Earth views (clouds, desert, snow): the plates behind the lines darken with how pale the picture behind them is, and the glass panes darken to match; the dark views are as they were" },
    { key: 'the code', text: "the song line's title drops a streaming title's extras: \"(feat. ...)\", \"[From ...]\", \"(with ...)\", \" - Radio Edit\" and \" - Remastered ...\" are left off" },
    { act: 'mini', text: "the mini player's back button takes hover and clicks again (on a Mac the window's drag strip was taking them)" },
    { key: 'Ctrl+K', text: "beat out to Lights Hub (off until you turn it on): Toaster tells Lights Hub on this Mac where the beat is, once a second, so a screen that can't hear the music, like Glass Earth's player on a TV, pulses in time; it goes to 127.0.0.1 only" },
    { act: 'export', text: "the rebuilt song's quiet hats that sit in the tail of a kick are placed and cut from where the hat itself starts, not from the kick under it, so they no longer come out early" },
  ] },
  { version: '0.5.12', items: [
    { act: 'export', text: "the rebuilt song's drums sit closer to the record's: a hat is cut from where its own hit starts, not from the kick's tail before it, soft hits play softer, and kicks that were only the bass leaking into the drums are left out" },
    { act: 'export', text: "the rebuilt song has most of its top end back (it was 1 to 5 dB down from 4 to 10 kHz), and a bass note rings on longer" },
    { act: 'mini', text: "the mini player's cover fills its square in the half look (Shift+C), and play rests unfilled so the cover is what you look at" },
  ] },
  { version: '0.5.11', items: [
    { act: 'strudel', text: "in the app, O plays the song rebuilt from its own sounds: it rebuilds it first if you haven't pressed X (about half a minute), then opens it at strudel.cc. On a Mac it opens in Chrome or Edge, because Safari stays silent. Shift+O opens the live code" },
    { act: 'export', text: "X saves one folder per song: rebuilt.wav and the rebuilt code at its top, the MIDI file and the sketch in a notes subfolder" },
    { key: 'the code', text: "the code stays on screen while the song is paused" },
    { key: 'the code', text: "the kick line comes back sooner on a drop" },
    { key: 'Ctrl+K', text: "the glass blob follows your hands (off until you turn it on)" },
  ] },
  { version: '0.5.10', items: [
    { act: 'export', text: "the rebuilt song's code reads clean: the song's name once, as its bank (s(\"kick\"), s(\"voice\") and the rest, then .bank(\"BlindingLights\")), one line for its sounds' list, every sung phrase on one line, and the tempo as the song's own (setcpm(171/8)); about half as many lines, and it plays the same" },
    { act: 'strength', in: 'earth', text: "the four aurora views are sharper: their loop no longer blends two moments into a smear, and the motion keeps its detail" },
    { act: 'library', text: "Spotify's queue: with Spotify connected, Q on a song (or its + queue) adds it to the end of Spotify's queue, on whichever device Spotify is playing on" },
    { key: 'iPhone', text: "in the browser on an iPhone, the demo beat, a file and the radio play with the silent switch on" },
  ] },
  { version: '0.5.9', items: [
    { act: 'export', text: "the rebuilt song's code plays every voice and keys sound it writes at strudel.cc (on one song 26 of 591 were silent before), and its sound no longer goes past full scale, so it plays clean, quieter than the record" },
    { act: 'export', text: "the rebuilt song X saves as a sound file is louder: about 3 dB under the record on the song measured, where it was 7 to 8" },
    { act: 'mini', text: "the mini player has its bar again over plain visuals: play, pause and skip show when the pointer reaches the bottom edge, and H puts them away" },
  ] },
  { version: '0.5.8', items: [
    { act: 'export', text: "X takes the song apart (drums, bass, voice and the rest, on your own computer: it uses Meta's open-source Demucs) and saves it rebuilt as code that plays the song's own sounds, beside the MIDI file and the sketch; O opens it at strudel.cc. The drums and the bass are written out as notes (the bass is the roughest part); the voice and the keys are the record's own pieces replayed" },
    { act: 'export', text: "X writes the tune from the singer's voice alone, where the voice was pulled out" },
    { key: 'G', text: "Toaster remembers a song it has heard (its tempo and drum lines, on your computer only): the second play locks sooner, and the songs in your music folder are read ahead while Toaster has nothing to listen to" },
    { key: 'G', text: "spotify: the cover side shows the song playing when you open the tab with one already on; an opened playlist or album shows its own cover, not its first song's, until the cursor moves; the mini player shows the playing song's cover, not an artist page's" },
    { key: 'the code', text: "the bass line in the code is written by the 16th, rests and all, as the export writes it: right on more of the steps than the old one note a beat, and far fewer notes written where the bass is silent" },
    { key: 'the code', text: "a song paused in Spotify or Music is no longer named while other sound is playing (a song in a browser, say): the first line of the code follows what you hear, not the paused song" },
    { key: 'player bar', text: "shuffle and repeat on the player bar are boxed like back and next" },
  ] },
  { version: '0.5.7', items: [
    { key: 'player bar', text: "shuffle and repeat on the player bar: Spotify's own while Spotify plays here (repeat goes off, the whole list, this song; smart shuffle shows with a spark, and a press turns it off), and your library's while an album of yours plays" },
    { key: 'G', text: "connecting Spotify is a guide now: four steps, one at a time, with the values to copy, a drawing of each Spotify page, and what to do when Spotify's page says no" },
    { key: 'G', text: "the half look (the cover itself with characters around it, Shift+C) is back on Spotify artist pages and the albums opened from them" },
    { act: 'export', text: "X writes the bass by the 16th, so a riff keeps its rhythm in the MIDI file and the Strudel code" },
  ] },
  { version: '0.5.6', items: [
    { act: 'visual', text: "a key that goes round a list (V, A, P, T, B, C, K, N, U, Z) shows the whole list for a moment, the one picked lit: Shift with the key goes back, ← and → step while it shows, a click picks; the drop effects' list starts at off" },
    { key: '?', text: "the help is in four pages: keys, settings, what's new, how it works" },
    { act: 'orb', text: "R goes round what floats over the picture: the orb, the glass blob (liquid glass bending the code like a lens; it had no key), both, none" },
    { act: 'strength', in: 'earth', text: "the Earth from the space station has twenty views now (deserts, oceans, a hurricane, more auroras, the whole globe, a capsule arriving), in their own part of the scenes picker; a drop pushes in with a flash, and the day side answers the kick" },
    { key: 'Ctrl+K', text: "the top bar and the footer come back while the mouse moves, and the footer starts with Ctrl+K (⌘K on a Mac), which finds anything by name" },
    { act: 'visual', text: "backgrounds and looks no longer go black after you've tried most of them in one sitting" },
    { act: 'visual', text: "after a visit to the backrooms, the worlds, the chrome, the spaghetti and the Earth no longer draw black" },
    { key: 'web', text: "in a browser, the looks and the code's glass no longer stop after you've tried the camera's effects and most of the backgrounds" },
    { key: 'G', text: "spotify: an open playlist, album or your liked songs has its own play button; the library says where it's playing (on Spotify, on your device); play reaches a Spotify that's open but hasn't played yet; liked songs carry on through the whole list" },
    { key: 'kick', text: "on a drop the kick line shows at once" },
    { key: 'G', text: "the big cover in characters is cleaner: clean strokes, more contrast, and a strong colour counts as light" },
    { act: 'blocks', text: "the dominoes are solid over a scene" },
    { key: 'Ctrl+K', text: "a preset sets everything it owns: the orb no longer stays on after another preset" },
    { act: 'export', text: "X saves the MIDI file and the Strudel code together or not at all, and says what they are: an approximate sketch of the song" },
    { act: 'export', text: "X writes one tempo fitted to the whole song, so the MIDI file and the code stay with the record from the first bar to the last" },
    { key: 'grid', text: "before the beat is found, the drum grid says what it's waiting for" },
    { act: 'layout', text: "in the tall layout the code keeps clear of the player bar: a line that doesn't fit is left out, not run under it" },
    { act: 'strength', in: 'scenery', text: "eleven scenes now: halloween and the falls are out" },
  ] },
  { version: '0.5.5', items: [
    { act: 'visual', text: "the Spotify player's back, play and next act on whatever Spotify is playing on this computer, with no error box when the song or the device moved on" },
    { key: 'Ctrl+K', text: "hand points: with the camera on (C), your tracked hands drawn as dots and bones over the picture, the fingertips swelling on the kick ('hand points' in Ctrl+K)" },
  ] },
  { version: '0.5.4', items: [
    { act: 'strength', in: 'scenery', text: "the snow answers the drop (D): the ice-fishing toaster hauls up a trout bigger than itself, and a gust drives the snow sideways" },
    { act: 'mini', text: "the mini player from the library: W on the spotify tab (or your music) gives a little window with the cover big, the song under it, its progress and back, play and next" },
    { key: 'G', text: "the spotify tab folds your pasted links after the latest four (more pasted links opens the rest), so your playlists stay in sight" },
  ] },
  { version: '0.5.3', items: [
    { act: 'strength', in: 'scenery', text: "the waterfall answers the drop (D): the falls surge, the mist bursts up and lights the rainbow, spray flies off the pool and a school of trout leaps" },
  ] },
  { version: '0.5.2', items: [
    { key: 'kick', text: "after a drop the kick line unmutes with the first kicks: it no longer waits behind the line being typed" },
    { key: 'kick', text: "when the kick comes back a 16th off the beat after a breakdown, the beat moves to it at once instead of a few bars later" },
    { key: 'G', text: "the cover in characters (shift+C) reads better: each cover uses its whole range from dark to light, its detail stands out, and the big cover outlines faces and logos with | / _ \\ the way a hand-drawn ascii picture does" },
    { key: 'G', text: "the spotify tab has artist pages: pick an artist (A) to see their songs and albums, their picture drawn in characters like your music's covers (esc goes back)" },
    { key: 'G', text: "▶ preview (V) opens Spotify's own player inside Toaster with the song and artist on top: a 30-second preview, so the whole song and its video play in the Spotify app" },
    { act: 'visual', text: "while Spotify plays on this computer, the player bar shows a small Spotify player: the cover, the song, its progress, and play, pause, next and back" },
    { key: 'G', text: "connecting spotify, step 1 has an open button that takes you to Spotify's developer dashboard" },
    { act: 'theme', text: "an eighth theme, fall 2003: cream on walnut, pumpkin orange for what's lit, a desk lamp's glow in the corner" },
  ] },
  { version: '0.5.1', items: [
    { key: 'G', text: "spotify search lists each song once, puts an artist's own songs first when you search their name, and shows the albums that match (→ opens one)" },
    { act: 'strength', in: 'the Earth', text: "a view of the Earth you pick stays put; earth (all), the last stop on A and first in the background picker, moves through all five, a new one every 8 bars on the downbeat" },
    { key: 'G', text: "a saved scene keeps everything you see: the look (U), the drop effect (B), the camera effect (K), the Earth's view and the glass blob too" },
    { key: '?', text: "the code types without staged mistakes now; tick Staged typing mistakes in the help, under the code, to have the odd slip back" },
  ] },
  { version: '0.5.0', items: [
    { key: 'G', text: "search Spotify from the library's spotify tab: type a song or an artist, play any result in the Spotify app, and Toaster writes it out and draws it as it plays (with your account connected; without one, the search opens Spotify's own search page)" },
    { act: 'visual', text: "an Orb preset in the background picker: the orb going through its shapes over the plain blue, with the code" },
    { key: 'Ctrl+K', text: "the glass blob is back: 'the glass blob' in Ctrl+K turns it on and off" },
    { act: 'visual', text: "the Earth moves to its next view every 8 bars, the new view coming up on the downbeat" },
    { key: 'kick', text: "songs that sat half a beat off, with their kicks on the 'and', find the beat" },
    { key: 'G', text: "the spotify tab keeps your album rows when the song changes" },
  ] },
  { version: '0.4.32', items: [
    { act: 'visual', text: "a new background, the backrooms: an endless walk through yellow rooms, and the song works the lights: a kick brightens them, a drop blows them out" },
    { act: 'dropfx', text: "the y2k bug's blue screen shatters on its last beat and falls away in glass onto the desktop" },
    { act: 'strength', in: 'scenery', text: "the festival's drop fills the sky with fireworks, in a tall window too" },
    { act: 'visual', text: "the Earth moves on to its next view by itself, as a breakdown starts or every 32 bars (A still picks one)" },
    { key: 'kick', text: "the kick's flashes follow the kick line Toaster wrote, so a bass note or a fill no longer sets them off, and Toaster gets the kick and bar one right on more songs" },
    { key: 'G', text: "the spotify tab has full ascii and half ascii too (Shift+C), sharing your music’s cover look; the big cover follows the cursor: on a song in a playlist or album it's that song's own cover, not the playlist's mosaic; and when a new song starts playing, it shows that song's cover" },
    { act: 'dropfx', text: "the y2k bug plays through once: the song's next drop no longer starts the crash over halfway (D still does)" },
    { key: 'kick', text: "after a break the kick line comes back with the kick, instead of staying quiet for a few seconds after the drop" },
    { key: 'M', text: "a perfect copy's video no longer shows the 'tap anywhere' note" },
    { key: 'Mac', text: "updates on a Mac are about 40% smaller (a zip for your kind of Mac, not both) and the update box shows how much has come down, on Windows too; it starts with the update after this one" },
  ] },
  { version: '0.4.31', items: [
    { key: 'G', text: "the spotify tab works with Spotify's new rules: your playlists open with their songs again (Spotify moved where an app asks for them) and their covers show; a playlist someone else made says Spotify lists only your own playlists' songs, and enter still plays it" },
    { key: 'Mac', text: "Toaster knows the song again on newer Macs: macOS stopped telling apps what's playing, so Toaster asks Spotify and Music themselves, for the title, the artist and Spotify's cover" },
  ] },
  { version: '0.4.30', items: [
    { act: 'visual', text: "a new background, the Earth: NASA's footage from the space station, five views (aurora, northern lights, city lights, dawn and day) that A moves through, with the code on panes of glass over it" },
    { act: 'dropfx', text: "a new drop effect, the y2k bug: the clock rolls over to 1900 on the drop, the code crashes in consoles, a debugger and a memory dump, and the PC freezes into a blue screen" },
    { key: 'G', text: "the library has a spotify tab: paste a Spotify link to play it in the Spotify app, or connect your own account for your playlists, saved albums and liked songs (it takes a free developer app of your own and Spotify Premium)" },
    { key: 'G', text: "the library's covers come two ways: full ascii, all in characters, or half ascii, the cover itself framed with its characters around it and the tracks written as code (Shift+C)" },
    { act: 'look', text: "four glass looks: ripples, rain on glass, prism and heat shimmer" },
    { act: 'theme', text: "a seventh theme, softclub: slate ink on an icy blue-grey haze" },
    { key: 'kick', text: "a new kick detector: the kick line is right more often, four on the floor is written the bar it's found, and it mutes sooner when the kick stops" },
    { key: 'key', text: "the key line no longer mixes up a key and its relative major or minor" },
    { act: 'visual', text: "the sharks are made of letters again and the sea flares on the drop, and every scene got a polish pass" },
    { act: 'blocks', text: "the handheld stands above the player bar instead of under it" },
  ] },
  { version: '0.4.29', items: [
    { key: 'T', text: "the dynamic theme takes more of the cover's colours: an accent for the highlights (the lit steps, the card, the player bar), and the scenes and the spectrogram in the theme's colours (A) take its whole palette" },
    { key: 'G', text: "the library, a panel over the visuals: your music from a folder you pick (its albums with their covers drawn in characters, the ones played lately on a shelf, Ctrl+F to find any song as you type, Shift+R and Shift+S for repeat and shuffle, and where you left off kept over a restart), the radio's stations, and scenes you save, rename and apply" },
  ] },
  { version: '0.4.28', items: [
    { act: 'theme', text: "a sixth theme, dynamic: the colours come from the song's cover (your music app's, the radio's or a file's own) and ease over to the next song's" },
    { key: 'player bar', text: "a slim bar along the bottom with the song, play and pause, skip and a progress bar where the source has them (a file, the radio, the demo, Music and Spotify on a Mac, the media keys on Windows), and the tempo, key and bar: H hides it with the footer, and the help has its settings" },
    { key: 'files', text: "a file you play names its song from its own title and artist tags: the code's first line, the ID card and the player bar say Daft Punk and Around the World where they said File and the file's name" },
  ] },
  { version: '0.4.27', items: [
    { act: 'cam', text: "the camera can be shown as the camera sees it, not mirrored, to point it at your gear: untick Mirror the camera in the help, or Ctrl+K and type camera" },
    { act: 'source', text: "the radio shows each song's title as the station sends it, and its cover from the iTunes Store" },
    { act: 'visual', text: "a new background, the spaghetti: the cover fed through a pasta machine, its noodles snakes or endless (A switches them)" },
    { key: 'Mac', text: "the helper that reads song titles now stops with Toaster: after a crash or a force quit it used to keep running in the background" },
    { key: 'Windows', text: "an update that has to copy over the old files now works when your temp folder has a short name or Toaster was started from PowerShell 7, and if it can't finish it says so" },
  ] },
  { version: '0.4.26', items: [
    { act: 'visual', text: "the code rain is back in the round: it rains your code over everything" },
    { act: 'orb', text: "the orb is back: a cloud of dots in 3D shapes over any background, flowing into a new shape every 8 bars" },
    { key: 'Ctrl+K', text: "the classic backgrounds are back by name: type warp, spiral, tunnel, pitch wheel, spectrum or scope" },
    { act: 'code', text: "press it twice to hide just the beat: the drum lines and their grid go, and the tempo, key, bass, chords and vox stay, for music with no pulse" },
  ] },
  { version: '0.4.25', items: [
    { act: 'blocks', text: "the handheld's bottom screen turns into the code now and then: its seven parts, typing as Toaster types, on the bar lines" },
    { act: 'strength', in: 'the game', text: "the neon and LCD screens have the code page too, each in its own light: the neon glows, the LCD's in dark segments" },
    { act: 'visual', text: "each night scene with a moon has a moon of its own" },
    { key: 'key', text: "the key line holds: no more flipping between major and minor halfway through a song" },
    { act: 'visual', text: "presets, the first row of the background picker: live coding, visualizer, handheld, the Japan edition and for TikTok, a whole setup in one click" },
    { key: 'Ctrl+K', text: "every action, scene, background, code look and theme by name: type a few letters, then Enter" },
    { key: '?', text: "report a bug, in the help: an XP error box that writes a GitHub issue for you to read, edit and send yourself" },
    { key: 'first visit', text: "three hints, one at a time, for the keys to start with: the background, the code look and hiding the code" },
  ] },
  { version: '0.4.24', items: [
    { act: 'export', text: "X keeps the whole recorded song in a compact program, including fills, short sections and chords that used to vanish" },
    { act: 'tap', text: "tap four beats and Toaster sets exactly that tempo" },
    { act: 'blocks', text: "the handheld speaks Spanish when your device does" },
  ] },
  {
    version: '0.4.23',
    items: [
      { act: 'strength', in: 'the game', text: "the handheld's Japan edition, the fourth of A's screens with the game on: a cream and red handheld after the Famicom with トースター on it, its screens (in black and white), its cartridge and its power-on all in Japanese" },
      { act: 'blocks', text: "the handheld game is there as soon as you pick it, standing by: PLAY ANY SONG before a song, READING while it finds a song's beat, and when the music stops CONTINUE? and a count, then GAME OVER, till a song powers it on again" },
      { act: 'cam', text: "the finger frame closes as you drop your hands, instead of hanging there stretched from where the tracker last saw one of them" },
      { act: 'mini', in: 'the game', text: "with the handheld on, W puts it on your desktop on its own: no window round it, just the device and its shadow over whatever's there, on top of everything; drag it anywhere, and Esc brings Toaster back" },
      { act: 'visual', text: "a tidier Toaster: V goes round the backgrounds worth showing, best first (the scenes, worlds, chrome, the spectrogram, cuts, fire, off), P starts with the dominoes, the footer says what A changes and shows just the keys you need (? has them all), and a first start opens on the dominoes over a scene. The orb and the glass are off the keys" },
    ],
  },
  {
    version: '0.4.22',
    items: [
      { act: 'source', text: "internet radio, a fifth source: paste a stream's address into the source menu and Toaster plays it and writes it out as code. It comes with no stations (docs/radio-stations.md lists a few that publish their addresses) and remembers the last one. By Jeffrey Li" },
      { key: 'bars', text: "the code's bars start on the song's 1 more often: a new section (the music stepping up or down and holding it for a bar) now counts as a bar's first beat" },
      { key: 'updates', text: "updates go through even when another program has Toaster's files open, and one that didn't go through says why instead of asking again" },
      { key: 'titles', text: 'song titles come back by themselves if the helper that reads them stops' },
    ],
  },
  {
    version: '0.4.21',
    items: [
      { act: 'blocks', text: "a handheld game, the blocks' third look: the song played on a two-screen metal handheld, its notes falling down four lanes (kick, clap, hats, bass), every hit judged, the combo climbing, FEVER on a drop; its buttons press with the drums and its cartridge has the song on it" },
      { act: 'strength', in: 'the game', text: "with the game on, A goes round its screens: Toaster's own, neon, an old LCD" },
      { act: 'blocks', text: "it powers on like an old handheld each time it comes on: its light, the screens flickering awake, the logo dropping in with a ding, a self-test of the song's parts, then the game" },
      { act: 'theme', text: "on the pink theme, the handheld comes in a pink edition: pink buttons and cartridge, its own stickers" },
      { act: 'mini', text: "with the game on, the mini player is a pocket handheld: a tall window with just the handheld in it" },
      { act: 'strudel', text: 'the code opens in Strudel in step with the song: it starts on the four bars that were playing when you pressed it' },
      { key: 'iPad', text: "on an iPad or a phone, audio input asks for the microphone straight from your tap, says where to allow it if iOS won't, and comes back by itself (or with one tap) when iOS cuts the sound off" },
      { key: 'touch', text: "on a touch screen, ☰ in the header opens every key as a button, each showing what it's set to, with a big pad for tapping the tempo" },
    ],
  },
  {
    version: '0.4.20',
    items: [
      { act: 'visual', text: 'fire, a new background: the old Doom fire in square pixels, lit by the song: the kick lifts it, the hats spit sparks, and it flares on every drop' },
      { act: 'crt', text: 'CRT: an old TV over everything; it comes on from a white line and goes off into a dot, slips into static on the drop, and each background is a channel' },
      { key: 'bass', text: 'the bass line by the beat: where the bass moves in a bar, the code writes each note as it plays (Show Me Love: <[d2 f2 a1@2] [bb1@3 a1]>, where it was one note a bar), and the blocks and the song export (X) follow it' },
      { key: 'kick', text: "four on the floor holds together: a kick under a held bass note, landing on a beat, joins the kick line, so house and disco songs keep all four kicks" },
      { key: 'tempo', text: 'the right tempo from the start: a syncopated intro no longer locks a third too fast (Gypsy Woman read at 160 for its 120; Sunset Lover, Starships, and Starboy all song)' },
    ],
  },
  {
    version: '0.4.19',
    items: [
      { key: 'kick', text: "the kick line comes in sooner and on more songs: a soft, low hit off the kick's steps is read as the bass, not as a kick that muddles the pattern" },
      { act: 'mini', text: "the mini player's status shows whole (● LIVE), not cut short" },
    ],
  },
  {
    version: '0.4.18',
    items: [
      { act: 'strength', in: 'scenery', text: "the sea redone round its lighthouse: the keeper's cottage, beams sweeping with the beat, the Milky Way over the water; it and the festival are night scenes now, under a richer sky" },
      { act: 'strength', in: 'scenery', text: "the festival's lake and crowd cleaned up: a calm column of the stage's light, the crowd in silhouette" },
      { act: 'strength', in: 'scenery', text: "the eye without the window that was reflected in it, and every stroke drawn in glyphs clean at any screen size: the dive's stars no longer turn to white blocks" },
      { act: 'camfx', text: 'the dots, the voxels, the cut-out, the windows and big eyes come on without the picture freezing the first time' },
      { key: 'startup', text: 'the warp, the spectrum, the rain and the scope get ready in the background the first time, in the field of glyphs' },
      { act: 'strength', in: 'scenery', text: 'scenes changed in quick succession each decode from the one before, not from a scene long gone' },
      { act: 'dropfx', text: 'the drop effect starts off: the scenes take the drop themselves, and B picks one' },
      { act: 'strength', in: 'scenery', text: 'the basement show leaves the scenery' },
    ],
  },
  {
    version: '0.4.17',
    items: [
      { act: 'strength', in: 'scenery', text: "the eye, a new scene: a real eye drawn in glyphs that looks out at you and blinks; on a drop the view glides into its pupil, a window onto space: Hubble's Whirlpool galaxy and Saturn, drawn in glyphs too" },
      { key: 'startup', text: 'the worlds, the chrome and the spectrogram wait in the same field of glyphs while they get ready, not a black window, and the spectrogram no longer holds the window up the first time' },
      { key: 'startup', text: 'the worlds get ready in about half the time the first time after an update' },
      { act: 'layout', text: 'leaving 9:16 always gives the window back its old shape' },
      { key: 'mac', text: 'a Mac download on every release: one app for Intel and Apple silicon (the first time, open it from System Settings, Privacy & Security, Open Anyway)' },
    ],
  },
  {
    version: '0.4.16',
    items: [
      { act: 'strength', in: 'scenery', text: 'the city, the campfire and the snow by day, redrawn: brick, glass and striped awnings in the rain, a meadow of wildflowers round the fire, a clear winter sky over white peaks' },
      { key: 'startup', text: 'the garden, the koi pond and Halloween get ready in a third to a half less time the first time after an update' },
      { act: 'rec', text: "recording is sturdier: a slow or failing disk stops it cleanly and keeps what was written, it can't spill into the next recording, and stopping always finishes" },
      { act: 'clips', text: 'drop clips clean up after a broken recorder and say so, and switch off instead of jamming' },
      { act: 'visual', text: 'the spectrogram and the dots camera mark a change of chord only when the chord really changes' },
    ],
  },
  {
    version: '0.4.15',
    items: [
      { act: 'strength', in: 'scenery', text: 'the sharks in pixels: clean shapes and fins under their shimmering letters, and the stingray and the jellyfish redrawn with them' },
      { act: 'strength', in: 'scenery', text: 'a change of scene decodes in from the toaster, a cell at a time' },
      { key: 'startup', text: 'while the scenery gets ready (the first start after an update, a first visit to the website) a field of glyphs shows instead of a black window' },
    ],
  },
  {
    version: '0.4.14',
    items: [
      { act: 'strength', in: 'scenery', text: 'space in the scenery: on the moon, the toaster floating on its own power cord from a lander, the Earth, Saturn and an astronaut in the sky, the Milky Way across it; on a drop the toast pops and meteors streak by; night whatever the theme' },
      { act: 'strength', in: 'scenery', text: "the koi pond's koi in pixels: clean patterns, see-through fins and tails, eyes, the gold ones glinting, and their shadows on the bottom by day" },
      { key: 'startup', text: "the desktop app starts in about half a second: it keeps the scenery's compiled scenes between launches, where it was compiling the first one again every time (5 s and more)" },
      { key: 'startup', text: 'the sharks get ready in half the time the first time after an update' },
      { key: 'update', text: "updating is sturdier: a download that stalls or breaks gives up cleanly and leaves your Toaster as it was, and only GitHub's own downloads are taken" },
    ],
  },
  {
    version: '0.4.13',
    items: [
      { act: 'strength', in: 'scenery', text: "every scene redrawn: water, rock, ground and buildings solid instead of loose characters, and pixel art where it looks better: the moon, a campfire, a leaping trout, the garden's koi, birds, a sailboat" },
      { act: 'strength', in: 'scenery', text: 'the basement show in the scenery: the toaster at the mic with its guitar in a brick basement, a drummer behind, the cans sweeping the haze, smoke every 8 bars, and on a drop a strobe, confetti and every hand up' },
      { act: 'drop', text: "the scenery's drop too: the toast pops, the koi dart in and ring the toaster, the sharks charge the bait ball, the festival's fireworks go up, the falls' trout leaps; with the drop effect off it stays off" },
      { key: 'startup', text: 'starts quicker: each background is made the first time you pick it, the worlds getting ready once the first one is showing' },
      { act: 'code', text: "hiding the code hides it everywhere: the error box and the glass too, and the worlds have the whole window; in a tall window the scenery's land rises clear of a reel's captions" },
      { act: 'export', text: 'exporting a long set is ten times quicker, and the listening carries on while it does' },
      { act: 'visual', text: 'the code rain rains your code again, not plus signs' },
      { act: 'machine', text: 'the machine info off is off: no more empty box in the corner of every recording' },
      { act: 'cam', text: "hand tracking says when the face or the cut-out can't start, and keeps the hands going" },
      { key: 'resize', text: 'resizing the window keeps the sharks and the koi where they were; the window buttons fit a narrow window' },
      { act: 'strength', in: 'scenery', text: "small fixes: a hand on every raised arm at the festival, the koi feeding tidily by the window's edge, the stingray and the pond's petals no longer jumping every 17 minutes" },
    ],
  },
  {
    version: '0.4.11',
    items: [
      { act: 'strength', in: 'scenery', text: 'the koi pond in the scenery: koi seen from above, lily pads, the toaster on a pad of its own; click the water to feed them, and on the drop they all gather round the toaster' },
      { act: 'strength', in: 'scenery', text: "the festival in the scenery: the toaster DJing on a stage by a lake, beams sweeping with the bars, fireworks on the drop, the crowd's arms going up" },
      { act: 'strength', in: 'scenery', text: 'the garden redrawn: the cherry tree in full blossom, a pagoda on the hill' },
      { act: 'strength', in: 'scenery', text: 'the sharks have company: jellyfish, a fish made of code, a stingray' },
      { key: 'startup', text: "no more freezes the first time after an update: the scenery makes its scenes one at a time, the one you're looking at first" },
    ],
  },
  {
    version: '0.4.10',
    items: [
      { act: 'code', text: 'hide the code: just the visuals, for Toaster as a visualizer; the scenery opens out into the room' },
      { act: 'strength', in: 'scenery', text: "the lighthouse stands straight, its two beams sweeping round, a flare on each bar's one" },
      { act: 'strength', in: 'scenery', text: "halloween's jack-o'-lanterns carved and lit from inside, its bats with glinting eyes" },
      { act: 'strength', in: 'scenery', text: 'the sharks: a bait ball circles the float, and on the drop they charge it' },
      { act: 'strength', in: 'scenery', text: 'the waterfall redone: streams that pump with the kicks and swell on the drop, an aurora over it at night, mirrored in the pool' },
      { key: 'tempo', text: 'the beat follows a DJ mix into the next song sooner, and a lock that came out a few percent off gets put right' },
    ],
  },
  {
    version: '0.4.9',
    items: [
      { act: 'strength', in: 'scenery', text: 'the sharks hunt where you can see them: when the drop hits they stay on screen, round the float' },
      { act: 'strength', in: 'scenery', text: 'the scenery switches scenes smoothly: no more pause the first time each one shows (on Windows)' },
    ],
  },
  {
    version: '0.4.8',
    items: [
      { act: 'strength', in: 'scenery', text: 'sharks in the scenery: a hammerhead, a blacktip and a zebra shark circling the toaster on its float, seen from above; little fish scatter from them, and they hunt on the drop' },
      { act: 'strength', in: 'scenery', text: "halloween in the scenery: the toaster on a broomstick across a great moon, bats, a graveyard, jack-o'-lanterns (auto picks it in October)" },
      { act: 'mini', text: 'the mini player and 9:16 work from a maximized or full-screen window too' },
    ],
  },
  {
    version: '0.4.7',
    items: [
      { act: 'strength', in: 'scenery', text: 'with the scenery on, its scenes: the lake, the sea, a campfire, the snow under the aurora, the city in the rain, a garden in blossom, a waterfall; auto picks a new one each song' },
    ],
  },
  {
    version: '0.4.6',
    items: [
      { act: 'visual', text: 'scenery, the calm one: a landscape in ASCII, night under the Milky Way or day on paper, a toaster fishing on the lake' },
      { act: 'strength', in: 'scenery', text: "with the scenery on, its colours or your theme's" },
      { key: '?', text: "what's new: this box after an update, and the latest additions at the top of the help" },
    ],
  },
  {
    version: '0.4.5',
    items: [
      { key: 'hands', text: 'portals: the first one you open shows your skull, x-ray, turning as your head turns' },
      { act: 'visual', text: "the spectrogram as a landscape in 3D; A switches the rainbow and your theme's colours" },
    ],
  },
  {
    version: '0.4.4',
    items: [
      { act: 'dropfx', text: 'drop effect "not responding": a frozen toaster.exe dragged round the screen' },
    ],
  },
  {
    version: '0.4.3',
    items: [
      { act: 'camfx', text: 'the camera as dots or voxels' },
      { act: 'glass', text: 'the glass blob in the mini player too' },
    ],
  },
];

// a.b.c against x.y.z: below 0 if a is the older
export function cmpVersion(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

// What came in after version seen, up to version now, newest first. Not knowing what was seen (the
// versions before this list kept no note of it), just now's.
export function newsSince(seen, now) {
  return NEWS.filter((n) => cmpVersion(n.version, now) <= 0 && (seen ? cmpVersion(n.version, seen) > 0 : n.version === now));
}
