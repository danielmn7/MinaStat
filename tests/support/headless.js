// Optional headless mode for the Electron suites, so tests run in the background or by CI don't
// flash windows on the screen. Every Electron suite requires this file before Electron
// (tests/headless.check.js enforces that). It does nothing unless STATLAB_HEADLESS=1:
//
//   npm run test:ui                      you see the app, as always
//   STATLAB_HEADLESS=1 npm run test:ui   nothing appears on screen:
//     - electron/main.js creates its window hidden (child Electron processes, such as
//       the ones tests/project-session.check.js starts, inherit the variable);
//     - on macOS the test process gets no Dock icon or menu bar and never takes focus;
//     - a window that becomes visible fails the run, so new tests cannot pop up.
const electron = require('electron');

const HEADLESS = process.env.STATLAB_HEADLESS === '1';

// In plain Node (the parent process of project-session.check.js), require('electron')
// returns the path to the Electron binary, so there is no app to configure.
if (HEADLESS && typeof electron === 'object' && electron.app) {
  const { app } = electron;
  if (process.platform === 'darwin') app.setActivationPolicy('accessory');
  const fail = () => {
    console.error('HEADLESS: a window became visible during a headless test run. Create test windows with show: false.');
    app.exit(1);
  };
  app.on('browser-window-created', (event, win) => {
    win.on('show', fail);
    setImmediate(() => { if (!win.isDestroyed() && win.isVisible()) fail(); });
  });
}

module.exports = { HEADLESS };
