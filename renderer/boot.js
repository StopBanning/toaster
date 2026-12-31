// Before the page paints: macOS draws its own window buttons on the left, and the
// words that name Windows have a Mac or Linux wording. Runs from the desktop app and from a
// browser looking at the page.
const platform = window.nc?.platform;
const mac = platform ? platform === 'darwin' : /Mac/.test(navigator.platform || '');
const linux = platform ? platform === 'linux' : !mac && /Linux/.test(navigator.platform || '') && !/Android/.test(navigator.userAgent || '');
if (mac) document.documentElement.classList.add('darwin');
if (linux) document.documentElement.classList.add('linux');
