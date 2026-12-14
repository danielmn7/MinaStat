// The Save icon in the top bar shows whether there is anything to save: grey when nothing is
// unsaved, the usual icon plus an accent dot when something is. The real desktop shell decides
// (electron/main.js reportSaveState) from each checkpoint; profiles and files live in a temp dir.
// Run with: electron tests/save-state.check.js
// STATLAB_SAVE_STATE_SOFT=1 prints FAIL <name> and carries on (old-bytes proofs).
require('./support/headless'); // keep Electron test windows off the screen
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, dialog } = require('electron');
const DataLib = require('../js/data.js');
const ProjectMigrations = require('../js/project-migrations.js');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-save-state-'));
const savedFile = path.join(temp, 'saved.statlab.json');
const openedFile = path.join(temp, 'opened.statlab.json');
const newerFile = path.join(temp, 'newer.statlab.json');
const first = DataLib.sample('twogroups'); first.notes = 'Opened notes';
const second = DataLib.sample('twogroups'); second.id = 'second-table'; second.name = 'Second table';
fs.writeFileSync(openedFile, JSON.stringify({ tables: [first, second], results: [], graphs: [] }));
// Saved by a later MinaStat: it opens as an unsaved copy.
fs.writeFileSync(newerFile, JSON.stringify({ v: ProjectMigrations.CURRENT + 1, tables: [first], results: [], graphs: [] }));
app.setPath('userData', path.join(temp, 'profile'));
app.setPath('sessionData', path.join(temp, 'profile'));

let win, openPath = openedFile, saveDestination = null, sent = 0, pass = 0;
const failures = [], errors = [];
const soft = process.env.STATLAB_SAVE_STATE_SOFT === '1';
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [openPath] });
dialog.showSaveDialog = async () => ({ canceled: !saveDestination, filePath: saveDestination });
dialog.showErrorBox = (title, message) => errors.push(title + ': ' + message);
// The "opened as an unsaved copy" notice is acknowledged; a save question on close is recorded and canceled.
const closePrompts = [];
dialog.showMessageBox = async (_window, options) => {
  if (options && Array.isArray(options.buttons) && options.buttons.includes('Cancel')) { closePrompts.push(options.message); return { response: options.cancelId }; }
  return { response: 0 };
};
const run = (code) => win.webContents.executeJavaScript(code, true);
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function ok(name, value) {
  if (soft && !value) { failures.push(name); console.log('FAIL', name); return; }
  assert.ok(value, name); console.log('PASS', name); pass++;
}
// → true once condition holds, false at the deadline (never throws, so the next named check fails).
async function until(condition, ms = 5000) {
  const deadline = Date.now() + ms;
  for (;;) {
    try { if (await condition()) return true; } catch (e) { /* page busy */ }
    if (Date.now() > deadline) return false;
    await sleep(25);
  }
}
const look = () => run(`(() => {
  const b = document.querySelector('#btn-save'); if (!b) return { missing: true };
  const cs = getComputedStyle(b), dot = getComputedStyle(b, '::after');
  return { saved: b.classList.contains('is-saved'), unsaved: b.classList.contains('has-unsaved'), disabled: b.disabled,
    color: cs.color, opacity: cs.opacity, dot: dot.content !== 'none' && dot.content !== '' && dot.display !== 'none',
    dotPosition: dot.position, dotColor: dot.backgroundColor, label: b.getAttribute('aria-label'), tip: b.dataset.uiTip,
    title: b.hasAttribute('title') };
})()`);
const SAVED = 'Save project: no unsaved changes', UNSAVED = 'Save project: unsaved changes';
const isSaved = async () => { const l = await look(); return l.saved && !l.unsaved; };
const isUnsaved = async () => { const l = await look(); return l.unsaved && !l.saved; };
// The top bar's boxes: the Save button, each item of the toolbar row, and the bar itself.
const boxes = () => run(`(() => {
  const r = (n) => { const b = n.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 100) / 100); };
  const save = document.querySelector('#btn-save');
  return { save: save ? r(save) : null, row: Array.from(document.querySelector('.toolbar').children, (n) => (n.id || n.className) + ':' + r(n).join(',')),
    bar: r(document.querySelector('.topbar')), width: innerWidth };
})()`);
async function mouse(type, x, y, extra = {}) {
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra });
}
async function click(selector, index = 0) {
  const point = await run(`(() => {
    const n = document.querySelectorAll(${JSON.stringify(selector)})[${index}]; if (!n) return null;
    n.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const b = n.getBoundingClientRect(); return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
  })()`);
  if (!point) return false;
  await mouse('mousePressed', point.x, point.y); await mouse('mouseReleased', point.x, point.y);
  return true;
}
// Park the pointer away from the top bar and drop focus, so no hover or focus look is measured.
async function rest() {
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y: 600 });
  await run(`document.activeElement && document.activeElement.closest && document.activeElement.closest('.topbar') && document.activeElement.blur()`);
  await run('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
}
async function key(k, code) {
  await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key: k, windowsVirtualKeyCode: code, ...(k === 'Enter' ? { text: '\r' } : {}) });
  await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key: k, windowsVirtualKeyCode: code });
}
async function type(text) {
  for (const ch of text) {
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch });
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });
  }
}
// Select cell (r, c) of the shown table with a real click, type text and commit it with Enter.
async function enterCell(r, c, text) {
  await click(`td.dcell[data-r="${r}"][data-c="${c}"]`);
  await type(text);
  await key('Enter', 13);
}
// Waits for the next save-state message, or for `ms` when the action sends none.
async function settle(ms = 1200) { const before = sent; await until(() => sent > before, ms); await sleep(50); }
async function size(width) {
  win.setContentSize(width, 860);
  return until(() => run(`innerWidth === ${width}`), 3000);
}
async function openNewerCopy() { openPath = newerFile; await run('window.desktop.openProject()'); }
async function notes(text) {
  await run(`(() => { const a = document.querySelector('.notes-area'); a.value = ${JSON.stringify(text)}; a.dispatchEvent(new Event('input', { bubbles: true })); })()`);
}
const mac = process.platform === 'darwin';
function documentEdited(expected, name) {
  if (!mac) { console.log('SKIP', name, '(window.isDocumentEdited exists on macOS only)'); return; }
  ok(name, win.isDocumentEdited() === expected);
}

app.on('browser-window-created', (_event, created) => {
  win = created;
  created.webContents.on('console-message', (details) => { if (details.level === 'error') errors.push(details.message); });
  // Count what the shell tells the page about the Save icon (the debounced checkpoint's answer).
  const send = created.webContents.send.bind(created.webContents);
  created.webContents.send = (channel, ...args) => { if (channel === 'project:saveState') sent++; return send(channel, ...args); };
});

async function exercise() {
  await until(() => !!win, 8000);
  await until(() => run('!!(window.StatLabApp && window.StatLabApp.projectSessionToken)'), 10000);
  win.webContents.debugger.attach('1.3');
  await rest();

  // 1. A fresh empty project has nothing to save.
  let l = await look();
  ok('a fresh empty project shows the saved Save icon', l.saved && !l.unsaved);
  ok('the saved icon has no dot', !l.dot);
  ok('the saved icon names its state in the tip and accessible name', l.tip === SAVED && l.label === SAVED && !l.title);
  ok('the saved Save button stays enabled', l.disabled === false);
  documentEdited(false, 'the macOS close button shows no edited dot for an empty project');
  const savedLook = l;

  // 2. Work that was never saved is unsaved; Save writes it and the icon turns grey.
  await run('window.StatLab.loadExample("twogroups")');
  await run('window.StatLab.newTable()');
  // An analysis gives the first table a result and a graph, so the sidebar has groups to collapse.
  await run(`(() => {
    document.querySelector('#nav-tables .nav-item[data-view="data"]').click();
    Array.from(document.querySelectorAll('.view-actions button')).find((b) => b.textContent.includes('Analyze')).click();
    Array.from(document.querySelectorAll('.test-opt')).find((o) => o.querySelector('.t-name').textContent.startsWith('Unpaired t test')).click();
    document.querySelector('#analyze-go').click();
  })()`);
  ok('the fixture has two tables, a result and a graph', await until(async () => { const s = await state(); return s.tables.length === 2 && s.results.length === 1 && s.graphs.length === 1; }, 3000));
  ok('a never-saved project with tables shows the unsaved Save icon within one checkpoint', await until(isUnsaved, 2500));
  saveDestination = savedFile;
  await click('#btn-save');
  ok('clicking Save on a never-saved project asks for a file and writes it', await until(() => fs.existsSync(savedFile), 5000));
  ok('after Save the icon shows nothing to save', await until(isSaved, 3000));
  await rest();
  documentEdited(false, 'the macOS edited dot clears after Save');

  // 3. The look at 1440 px and 900 px, saved (now) and unsaved (below), with the same file name shown.
  const geometry = {};
  for (const w of [1440, 900]) {
    ok(`the window is ${w} px wide for the saved measurement`, await size(w));
    await rest();
    geometry[w] = { saved: await boxes(), savedLook: await look() };
  }
  await size(1320);
  await rest();

  // 4. A committed cell edit makes the project unsaved within one checkpoint.
  const tableId = (await state()).tables[0].id;
  await click(`#nav-tables .nav-item[data-view="data"]`, 0);
  await enterCell(0, 0, '5');
  const start = Date.now();
  ok('the typed value was committed to the table', (await state()).tables.find((t) => t.id === tableId).rows[0][0] === '5');
  ok('a committed cell edit shows the unsaved Save icon within one checkpoint', await until(isUnsaved, 2000));
  console.log('  (unsaved look after ' + (Date.now() - start) + ' ms; the page debounces 400 ms)');
  await rest();
  l = await look();
  ok('the unsaved icon has an accent dot drawn as a positioned pseudo-element', l.dot && l.dotPosition === 'absolute' && l.dotColor === 'rgb(13, 148, 136)');
  ok('the unsaved icon names its state in the tip and accessible name', l.tip === UNSAVED && l.label === UNSAVED && !l.title);
  ok('the unsaved Save button stays enabled', l.disabled === false);
  ok('the saved and unsaved looks differ in computed colour or opacity', l.color !== savedLook.color || l.opacity !== savedLook.opacity);
  documentEdited(true, 'the macOS close button shows the edited dot with unsaved changes');
  for (const w of [1440, 900]) {
    ok(`the window is ${w} px wide for the unsaved measurement`, await size(w));
    await rest();
    const unsaved = await boxes(), saved = geometry[w].saved;
    ok(`at ${w} px the Save button's box is identical in both states`, !!saved.save && JSON.stringify(unsaved.save) === JSON.stringify(saved.save));
    ok(`at ${w} px every toolbar item and the top bar keep their boxes in both states`, JSON.stringify(unsaved.row) === JSON.stringify(saved.row) && JSON.stringify(unsaved.bar) === JSON.stringify(saved.bar));
    const u = await look(), s = geometry[w].savedLook;
    ok(`at ${w} px the dot shows only when unsaved`, u.dot && !s.dot);
  }
  await size(1320);
  await rest();

  // 5. The grey icon still reacts like a button: hover gives the usual hover look.
  await click('#btn-save'); // Save again, so the icon is grey
  ok('Save on a project with a file writes it and the icon is saved again', await until(isSaved, 3000) && JSON.parse(fs.readFileSync(savedFile, 'utf8')).tables[0].rows[0][0] === '5');
  const hover = await run(`(() => { const b = document.querySelector('#btn-save').getBoundingClientRect(); return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) }; })()`);
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hover.x, y: hover.y });
  await run('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  const hovered = await run(`(() => { const cs = getComputedStyle(document.querySelector('#btn-save')); return { bg: cs.backgroundColor, opacity: cs.opacity, matches: document.querySelector('#btn-save').matches(':hover') }; })()`);
  ok('hovering the saved icon shows the usual hover look at full strength', hovered.matches && hovered.bg !== 'rgba(0, 0, 0, 0)' && hovered.opacity === '1');
  await rest();

  // 6. Edit, then type the old value back: nothing to save.
  await enterCell(0, 0, '7');
  ok('editing a saved project shows the unsaved icon', await until(isUnsaved, 2000));
  await enterCell(0, 0, '5');
  ok('typing the old value back shows nothing to save', await until(isSaved, 2000));
  await rest();
  documentEdited(false, 'the macOS edited dot clears when the edit is reverted');

  // 7. Selection and sidebar disclosure are not changes.
  let before = sent;
  ok('another table can be selected in the sidebar', await click(`#nav-tables .nav-item[data-view="data"]`, 1));
  ok('the selection moved to the other table', (await state()).active.id !== tableId);
  // Selecting alone schedules no autosave; send the checkpoint the next change would carry.
  await run('window.desktop.checkpointSession(window.StatLab.getStateJSON(), window.StatLabApp.projectSessionToken)');
  await until(() => sent > before, 1500); await sleep(150); // the message reaches the page after send()
  ok('the checkpoint after selecting another table arrived', sent > before);
  ok('selecting another table keeps the saved icon', await isSaved());
  before = sent;
  const disclosure = await run(`document.querySelectorAll('#navigator button[data-nav-key]').length`);
  ok('the sidebar has a group to collapse', disclosure > 0 && await click('#navigator button[data-nav-key]', 0));
  await until(() => sent > before, 1500); await sleep(150); // the message reaches the page after send()
  ok('the checkpoint after collapsing a sidebar group arrived', sent > before);
  ok('collapsing a sidebar group keeps the saved icon', await isSaved());
  await rest();

  // 8. The state update never blurs an open cell editor: commit one cell, start typing in the next
  // at once, let the debounced checkpoint arrive, then keep typing.
  await click(`#nav-tables .nav-item[data-view="data"]`, 0);
  await enterCell(1, 0, '8');
  before = sent;
  await type('12');
  const opened = await run(`(() => { const i = document.querySelector('input.celledit'); return !!i && document.activeElement === i; })()`);
  await until(() => sent > before, 2500);
  ok('a checkpoint arrived while the cell editor was open', sent > before && opened);
  ok('the checkpoint during editing shows the unsaved icon', await isUnsaved());
  await type('34');
  ok('the open cell editor keeps focus and every typed character across the update', await run(`(() => {
    const i = document.querySelector('input.celledit'); return !!i && document.activeElement === i && i.value === '1234' && i.selectionStart === 4;
  })()`));
  await key('Enter', 13);
  ok('the edited cell commits as typed', (await state()).tables.find((t) => t.id === tableId).rows[2][0] === '1234');

  // 9. Opening a saved project is saved. A project from a newer MinaStat (opened as an unsaved copy)
  // follows the same rule: saved until edited, as the close question has always treated it.
  openPath = openedFile;
  await run('window.desktop.openProject()');
  ok('opening a project shows the saved icon', await until(async () => (await state()).tables[0]?.notes === 'Opened notes' && await isSaved(), 4000));
  documentEdited(false, 'the macOS edited dot is clear after opening a project');
  await openNewerCopy();
  ok('a copy from a newer MinaStat opens with the saved icon', await until(async () => (await state()).tables.length === 1 && await isSaved(), 4000));
  documentEdited(false, 'the macOS edited dot is clear for an unedited copy from a newer MinaStat');
  await notes('Edited copy');
  ok('one edit to the newer-version copy shows the unsaved icon', await until(isUnsaved, 2500));

  // 10. Save in the saved state still saves (nothing disabled), and nothing new is written to the project.
  openPath = openedFile;
  await run('window.desktop.openProject()');
  await until(isSaved, 4000);
  const mtime = fs.statSync(openedFile).mtimeMs;
  await sleep(20);
  await rest();
  await click('#btn-save');
  ok('clicking the grey Save icon still saves the project file', await until(() => fs.statSync(openedFile).mtimeMs > mtime, 4000));
  const written = JSON.parse(fs.readFileSync(openedFile, 'utf8'));
  ok('the saved project carries no save-state field', !JSON.stringify(written).includes('unsaved') && !Object.hasOwn(written, 'saveState'));
  ok('no renderer or native errors', errors.length === 0);

  // 11. Closing an unedited newer-version copy does not ask to save (HEAD's close behaviour). Last: it ends the window.
  await openNewerCopy();
  await until(async () => (await state()).tables.length === 1, 4000);
  await sleep(800); // past the open's checkpoint
  const asked = closePrompts.length, target = win;
  target.close();
  await until(() => target.isDestroyed() || closePrompts.length > asked, 5000);
  ok('closing an unedited copy from a newer MinaStat does not ask to save', closePrompts.length === asked && target.isDestroyed());
}

const finish = (code) => { fs.rmSync(temp, { recursive: true, force: true }); app.exit(code); };
const timeout = setTimeout(() => { console.error('Save-state test timed out'); finish(1); }, 120000);
app.on('window-all-closed', () => {});
app.whenReady().then(() => exercise()).then(() => {
  clearTimeout(timeout);
  if (failures.length) { console.error('\n' + failures.length + ' save-state checks failed'); finish(1); return; }
  console.log('\n' + pass + ' save-state checks passed');
  finish(0);
}).catch((error) => {
  console.error(error);
  errors.forEach((message) => console.error('Renderer/native error:', message));
  finish(1);
});
require('../electron/main.js');
