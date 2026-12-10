// Before the page paints: macOS draws its own window buttons on the left, and the
// words that name Windows have a Mac wording; in a browser (the web build), the
// words about the app's own window have a browser's. Runs from the desktop app and
// from a browser looking at the page.
const mac = window.nc?.platform ? window.nc.platform === 'darwin' : /Mac/.test(navigator.platform || '');
if (mac) document.documentElement.classList.add('darwin');
if (window.nc?.platform === 'web') document.documentElement.classList.add('web');
// The Mac's words, and only its words (⌘K, "your Mac"): the app on a Mac, and a Mac's browser looking at the website.
// Not darwin on the website: darwin also leaves the header room for traffic lights a browser doesn't draw, and asks
// for system audio with no picture (app.js useSystem), which a browser's sharing box refuses. An iPad's browser
// says Mac too, but an iPad has a touch screen and isn't one.
if (mac || (window.nc?.platform === 'web' && /Mac/.test(navigator.platform || '') && !(navigator.maxTouchPoints > 1))) document.documentElement.classList.add('mac-words');
