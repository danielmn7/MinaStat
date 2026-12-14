// Closing or quitting the real desktop shell asks to save only when the project
// content changed. Profiles and project files live in an isolated temp dir.
// Run with: electron tests/unsaved-changes.check.js
require('./support/headless'); // keep Electron test windows off the screen
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, dialog } = require('electron');
const DataLib = require('../js/data.js');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-unsaved-'));
const original = path.join(temp, 'original.statlab.json');
const unsavedDestination = path.join(temp, 'new-project.statlab.json');
const first = DataLib.sample('twogroups'); first.notes = 'Original notes';
const second = DataLib.sample('twogroups'); second.id = 'second-table'; second.name = 'Second table';
fs.writeFileSync(original, JSON.stringify({ tables: [first, second], results: [], graphs: [] }));
app.setPath('userData', path.join(temp, 'profile'));
app.setPath('sessionData', path.join(temp, 'profile'));

let win, saveDestination = null, quitObserved = false, allowQuit = false;
const prompts = [], responses = [], errors = [];
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [original] });
dialog.showSaveDialog = async () => ({ canceled: !saveDestination, filePath: saveDestination });
dialog.showErrorBox = (title, message) => errors.push(title + ': ' + message);
dialog.showMessageBox = async (_window, options) => {
  prompts.push(options);
  assert.ok(responses.length, 'unexpected prompt: ' + options.message);
  return { response: responses.shift() };
};
const BUTTON = { save: 0, dontSave: 1, cancel: 2 };
const run = (code) => win.webContents.executeJavaScript(code, true);
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const fileNotes = () => JSON.parse(fs.readFileSync(original, 'utf8')).tables[0].notes;
const recovery = path.join(temp, 'profile', 'project-recovery.json');
const recoveredNotes = () => { try { return JSON.parse(fs.readFileSync(recovery, 'utf8')).state.tables[0].notes; } catch (e) { return null; } };
const ok = (name, value) => { assert.ok(value, name); console.log('PASS', name); };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(condition, name) {
  const deadline = Date.now() + 8000;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error('Timed out: ' + name);
    await sleep(25);
  }
}
let windowReady = null;
app.on('browser-window-created', (_event, created) => {
  win = created;
  created.webContents.on('console-message', (details) => { if (details.level === 'error') errors.push(details.message); });
  windowReady = new Promise((resolve) => created.webContents.once('did-finish-load', resolve));
});
async function nextWindow() {
  app.emit('activate');
  await windowReady;
  await waitFor(() => run('!!window.StatLabApp.projectSessionToken'), 'native session initialized');
}
async function restore() {
  await waitFor(() => run(`!document.querySelector('#modal-restore').hidden`), 'Restore prompt');
  await run(`document.querySelector('#restore-yes').click()`);
  await waitFor(() => run(`document.querySelector('#modal-restore').hidden && !document.querySelector('#restore-yes').disabled`), 'completed restore');
}
async function notes(text) {
  await run(`(() => {
    const input = document.querySelector('.notes-area');
    input.value = ${JSON.stringify(text)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
}
// Close the window, answering any prompt with `answer`. → { prompted, closed }
async function attemptClose(answer) {
  const before = prompts.length, target = win;
  if (answer !== undefined) responses.push(BUTTON[answer]);
  target.close();
  if (answer === undefined) {
    await waitFor(() => target.isDestroyed() || prompts.length > before, 'close without a prompt');
  } else {
    await waitFor(() => prompts.length > before, 'save prompt');
    if (answer === 'cancel' || answer === 'save') await waitFor(async () => target.isDestroyed() || (await sleep(400), true), 'settled close');
    else await waitFor(() => target.isDestroyed(), 'closed after Don’t Save');
  }
  return { prompted: prompts.length > before, closed: target.isDestroyed(), prompt: prompts[prompts.length - 1] };
}

async function exercise() {
  await waitFor(() => !!windowReady, 'first window');
  await windowReady;
  await waitFor(() => run('!!window.StatLabApp.projectSessionToken'), 'native session initialized');
  // Simulate macOS keeping the app alive after its last window closes.
  app.removeAllListeners('window-all-closed');

  let result = await attemptClose();
  ok('an empty new workspace closes without asking to save', !result.prompted && result.closed);

  await nextWindow();
  await run(`document.querySelector('#btn-new').click()`);
  await notes('Never-saved work');
  result = await attemptClose('save');
  ok('a never-saved project with work asks to save', result.prompted && result.prompt.message === 'Do you want to save this project?' && result.prompt.buttons.join('|') === 'Save|Don’t Save|Cancel');
  ok('canceling the Save dialog keeps the window and its work open', !result.closed && (await state()).tables[0].notes === 'Never-saved work');
  result = await attemptClose('dontSave');
  ok('Don’t Save closes the window', result.closed);

  await nextWindow();
  await waitFor(() => run(`!document.querySelector('#modal-restore').hidden`), 'Restore prompt');
  await run(`document.querySelector('#restore-fresh').click()`);
  await waitFor(() => run(`document.querySelector('#modal-restore').hidden`), 'Start fresh');
  await run('window.desktop.openProject()');
  await waitFor(async () => (await state()).tables.length === 2, 'opened project');
  // Selection and sidebar changes are not changes to the project.
  await run(`document.querySelectorAll('#nav-tables .nav-item[data-view="data"]')[1].click()`);
  ok('the view changes moved the selection', (await state()).active.id === 'second-table');
  result = await attemptClose();
  ok('an opened project with only view changes closes without asking', !result.prompted && result.closed);

  await nextWindow();
  await restore();
  result = await attemptClose();
  ok('a restored project that matches its saved file closes without asking', !result.prompted && result.closed);

  await nextWindow();
  await restore();
  await run(`document.querySelectorAll('#nav-tables .nav-item[data-view="data"]')[0].click()`);
  await notes('Changed notes');
  result = await attemptClose('cancel');
  ok('an edit asks to save, naming the project file', result.prompted && result.prompt.message.includes('“original.statlab.json”'));
  ok('Cancel keeps the window open with the edit', !result.closed && (await state()).tables[0].notes === 'Changed notes');
  await notes('Original notes');
  result = await attemptClose();
  ok('undoing the edit by hand means there is nothing to save', !result.prompted && result.closed);

  // M5: a “Your data” answer is a table edit (tables[].design), marked like a notes edit.
  const answerQuestion = async (value) => {
    await run(`document.querySelectorAll('#nav-tables .nav-item[data-view="data"]')[0].click()`);
    await run(`Array.from(document.querySelectorAll('.view-actions button')).find((b) => b.textContent.includes('Analyze')).click()`);
    await waitFor(() => run(`!!document.getElementById('analyze-data-evidence')`), 'the Your data panel');
    await run(`(() => { const s = document.getElementById('analyze-data-evidence'); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await run(`document.querySelector('#modal-analyze .modal-foot [data-close]').click()`);
  };
  await nextWindow();
  await restore();
  // The restored work is the previous window's last checkpoint (its notes edit): put the notes back
  // so the project starts equal to its saved file.
  await run(`document.querySelectorAll('#nav-tables .nav-item[data-view="data"]')[0].click()`);
  await notes('Original notes');
  await answerQuestion('normal');
  ok('M5: an answer is kept on the table after the dialog is cancelled', JSON.stringify((await state()).tables[0].design) === JSON.stringify({ normalEvidence: 'normal' }));
  result = await attemptClose('cancel');
  ok('M5: an answer in the Your data panel marks the project as changed (closing asks to save)', result.prompted && !result.closed);
  await answerQuestion('unsure');
  ok('M5: answering back to the default removes the answers from the table', !('design' in (await state()).tables[0]));
  result = await attemptClose();
  ok('M5: answering back to the default leaves nothing to save', !result.prompted && result.closed);

  await nextWindow();
  await restore();
  await notes('Discarded notes');
  // As after a pause in typing: the edit reaches the recovery backup before closing.
  await waitFor(() => recoveredNotes() === 'Discarded notes', 'recovery autosave');
  result = await attemptClose('dontSave');
  ok('Don’t Save closes without writing the project file', result.closed && fileNotes() === 'Original notes');

  await nextWindow();
  await restore();
  ok('restored unsaved edits are recognized', (await state()).tables[0].notes === 'Discarded notes');
  result = await attemptClose('save');
  ok('restored work that differs from its file asks to save', result.prompted);
  await waitFor(() => win.isDestroyed(), 'closed after Save');
  ok('Save writes the project file, then closes', fileNotes() === 'Discarded notes');

  await nextWindow();
  await restore();
  await notes('Saved while quitting');
  responses.push(BUTTON.save);
  allowQuit = true;
  const before = prompts.length;
  app.quit();
  await waitFor(() => quitObserved, 'quit after Save');
  ok('quitting with changes asks to save, saves, then quits', prompts.length === before + 1 && fileNotes() === 'Saved while quitting');
  ok('no renderer or native errors', errors.length === 0);
}

app.on('will-quit', (event) => {
  if (!allowQuit) return;
  quitObserved = true;
  event.preventDefault(); // finish assertions, then exit explicitly
});
const finish = (code) => { fs.rmSync(temp, { recursive: true, force: true }); app.exit(code); };
const timeout = setTimeout(() => { console.error('Unsaved-changes test timed out'); finish(1); }, 90000);
app.whenReady().then(() => exercise()).then(() => {
  clearTimeout(timeout);
  console.log('\nUnsaved-changes close checks passed');
  finish(0);
}).catch((error) => {
  console.error(error);
  errors.forEach((message) => console.error('Renderer/native error:', message));
  finish(1);
});
require('../electron/main.js');
