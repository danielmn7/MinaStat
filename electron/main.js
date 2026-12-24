// MinaStat — Electron main process. Wraps the web app as a native desktop application.
const { app, BrowserWindow, Menu, dialog, shell, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { randomUUID, createHash } = require('crypto');
const { readRecovery, writeRecovery } = require('./project-session');
const AssetCarry = require('./asset-carry');
const ProjectFile = require('./project-file');
const ProjectMigrations = require('../js/project-migrations.js');
const { fileURLToPath } = require('url');

// MinaStat's own page. Only that page may use the app's functions or be handed a project: the window
// never shows another one (createWindow), and every request and every call into the page checks again.
// Addresses are compared as paths, not as text: Node and Chromium write some characters differently in
// an address, and Chromium writes a Windows drive letter as a capital.
const APP_PAGE = path.join(__dirname, '..', 'index.html');
const plainPath = (file) => path.resolve(file).replace(/^[a-z]:/, (drive) => drive.toUpperCase());
function isAppPage(url) {
  try { const u = new URL(url); return u.protocol === 'file:' && !u.search && plainPath(fileURLToPath(u)) === plainPath(APP_PAGE); } catch (e) { return false; }
}
const fromAppPage = (frame) => !!frame && isAppPage(frame.url);

let win;
// Absolute path of the project file currently being edited, or null when the
// workspace has never been saved. "Save" writes here; "Save As" always prompts.
let currentProjectPath = null;
let workspaceToken = randomUUID();
let offeredRecovery = null;
let projectQueue = Promise.resolve();
let documentVersion = 0;
let lastCheckpointId = null;
// Fingerprint of the project content as last opened or saved (see projectContent),
// or null when the workspace holds nothing that was read from or written to a file.
let savedContent = null;
let quitting = false;

function activeContext(context) {
  return context.window === win && !context.window.isDestroyed() && context.documentVersion === documentVersion;
}
function assertContext(context) {
  if (!activeContext(context)) throw new Error('The project window changed during this operation');
}
async function runProject(js, context) {
  assertContext(context);
  // A request to a window that closes meanwhile may never settle; end it so the
  // project queue cannot stall for the next window.
  const contents = context.window.webContents;
  if (!isAppPage(contents.getURL())) throw new Error('The window does not show MinaStat.');
  let gone, result;
  const closed = new Promise((_, reject) => {
    gone = () => reject(Object.assign(new Error('The project window closed during this operation'), { windowClosed: true }));
    contents.once('destroyed', gone);
  });
  try { result = await Promise.race([contents.executeJavaScript(js, true), closed]); }
  finally { contents.removeListener('destroyed', gone); }
  assertContext(context);
  return result;
}

// Serialize native project transitions and autosave checkpoints. A checkpoint
// carries the renderer's workspace token, so an old IPC message cannot attach
// an old snapshot to the destination of a newly opened project.
function queueProject(operation) {
  const context = { window: win, documentVersion };
  const result = projectQueue.then(() => { assertContext(context); return operation(context); }).catch((e) => {
    // A dialog/IPC response from a destroyed or reloaded document is canceled,
    // never redirected through the mutable global win to its replacement.
    if (!activeContext(context) || (e && e.windowClosed)) return null;
    throw e;
  });
  projectQueue = result.catch(() => {});
  return result;
}
const recoveryFile = () => path.join(app.getPath('userData'), 'project-recovery.json');
async function checkpoint(context, json, token) {
  assertContext(context);
  if (token !== workspaceToken) return false;
  const checkpointId = randomUUID();
  // Stage a path-free local backup with its exact lineage before attempting the
  // native write. If that write fails, startup can recognize the newer fallback
  // without borrowing an older checkpoint's file association or using clocks.
  await runProject(`window.StatLab.stageRecoveryCheckpoint(${JSON.stringify(json)}, ${JSON.stringify(checkpointId)}, ${JSON.stringify(lastCheckpointId)})`, context);
  if (token !== workspaceToken) return false;
  reportSaveState(context, json); // before the native write, so a failed write still updates the Save icon
  writeRecovery(recoveryFile(), json, currentProjectPath, checkpointId, savedContent);
  lastCheckpointId = checkpointId;
  return true;
}
async function checkpointCurrent(context) {
  let json = null;
  try { json = await runProject('window.StatLab.getStateJSON()', context); await checkpoint(context, json, workspaceToken); }
  catch (e) {
    if (json != null) reportSaveState(context, json); // the Save icon follows savedContent even when the backup failed
    if (activeContext(context)) dialog.showErrorBox('Recovery autosave failed', 'Your workspace is still open. Use Save to protect your work.\n\n' + String(e));
  }
}
function existingProject(filePath) {
  try { return !!filePath && fs.statSync(filePath).isFile(); }
  catch (e) { return false; }
}

// The parts of a project snapshot that are the user's work. Which item is
// selected, collapsed sidebar groups and the id counter are not real changes.
function projectContent(json) {
  const { v, counter, active, navigator, _desktopRecovery, ...content } = JSON.parse(json);
  const empty = ['tables', 'results', 'graphs', 'figures', 'assets'].every((key) => !Array.isArray(content[key]) || !content[key].length);
  return { hash: createHash('sha256').update(JSON.stringify(content)).digest('hex'), empty };
}
function withTimeout(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('No response from the project window')), ms); })])
    .finally(() => clearTimeout(timer));
}
// Commits any open cell or text edit (as Save does), then compares the work
// with what was last opened or saved. A never-saved workspace has unsaved
// changes once it contains anything.
async function hasUnsavedChanges(context) {
  const current = projectContent(await withTimeout(runProject('window.StatLab.prepareSaveJSON()', context), 5000));
  return savedContent ? current.hash !== savedContent : !current.empty;
}
// The Save icon (js/app.js renderSaveState) and the macOS close-button dot, by the same rule as
// hasUnsavedChanges but from JSON already in hand: asking the page for prepareSaveJSON here would
// blur an open cell editor. The close question never reads this; it makes its own fresh check.
function reportSaveState(context, json) {
  if (!activeContext(context)) return;
  let unsaved;
  try { const current = projectContent(json); unsaved = savedContent ? current.hash !== savedContent : !current.empty; }
  catch (e) { return; }
  context.window.webContents.send('project:saveState', { unsaved });
  if (typeof context.window.setDocumentEdited === 'function') context.window.setDocumentEdited(unsaved);
}
async function reportCurrentSaveState(context) {
  try { reportSaveState(context, await runProject('window.StatLab.getStateJSON()', context)); }
  catch (e) { /* the icon keeps its last state; nothing else depends on it */ }
}

// → true when the window may close. Asks Save / Don't Save / Cancel only when
// there are real changes; a canceled or failed save keeps the window open.
async function confirmClose(context) {
  let unsaved;
  try { unsaved = await hasUnsavedChanges(context); }
  catch (e) {
    if (!activeContext(context)) return false;
    const { response } = await dialog.showMessageBox(context.window, {
      type: 'warning', buttons: ['Close Without Saving', 'Cancel'], defaultId: 1, cancelId: 1,
      message: 'MinaStat could not check for unsaved changes.',
      detail: 'Choose Cancel, then use Save if you have work to keep.',
    });
    return response === 0;
  }
  if (!unsaved) return true;
  const name = currentProjectPath ? path.basename(currentProjectPath) : null;
  const { response } = await dialog.showMessageBox(context.window, {
    type: 'warning', buttons: ['Save', 'Don’t Save', 'Cancel'], defaultId: 0, cancelId: 2, noLink: true,
    message: name ? `Do you want to save the changes you made to “${name}”?` : 'Do you want to save this project?',
    detail: name ? 'If you don’t save, your changes won’t be written to the project file.' : 'It hasn’t been saved to a project file yet.',
  });
  assertContext(context);
  if (response === 2) return false;
  if (response === 1) return true;
  await saveProject(false, context);
  return !(await hasUnsavedChanges(context));
}

function createWindow() {
  documentVersion++;
  currentProjectPath = null;
  workspaceToken = randomUUID();
  offeredRecovery = null;
  savedContent = null;
  win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    title: 'MinaStat',
    backgroundColor: '#f4f6f9',
    show: process.env.STATLAB_HEADLESS !== '1', // tests run headless (tests/support/headless.js)
    webPreferences: {
      contextIsolation: true,
      spellcheck: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  // Published references open in the system browser, never in a new app window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // The window shows MinaStat's page and nothing else. Every link of the app opens in a new window
  // (above) or stays in the page (Help), and Reload is not a change the page asks for, so a page change
  // the page asks for (a link, a script, a refresh) or a redirect is refused, and nothing opens instead.
  const refuse = (event) => event.preventDefault();
  win.webContents.on('will-navigate', refuse);
  win.webContents.on('will-frame-navigate', refuse);
  win.webContents.on('will-redirect', refuse);
  const owner = win;
  // Closing the window (or quitting) first offers to save real changes.
  let closeApproved = false, closing = false;
  win.on('close', (event) => {
    if (closeApproved || owner !== win) return;
    event.preventDefault();
    if (closing) return;
    closing = true;
    queueProject(confirmClose).catch(() => false).then((approved) => {
      closing = false;
      if (!approved || owner.isDestroyed()) { quitting = false; return; }
      closeApproved = true;
      if (quitting) app.quit(); else owner.close();
    });
  });
  // A new page has replaced the old one (Reload): everything that belonged to the old page ends. Not on
  // 'did-start-loading', which also fires for a page change that is then refused and for an in-page #link.
  win.webContents.on('did-navigate', () => {
    if (owner !== win) return;
    documentVersion++;
    currentProjectPath = null;
    workspaceToken = randomUUID();
    offeredRecovery = null;
    savedContent = null;
  });
  win.loadFile(path.join(__dirname, '..', 'index.html'));
  buildMenu();
}

// Run JS in the renderer's page context and get the result back (null when the window does not show MinaStat).
function run(js) { return isAppPage(win.webContents.getURL()) ? win.webContents.executeJavaScript(js, true) : Promise.resolve(null); }

// Record the active project file and reflect its name in the window title and
// the in-app UI. Passing null marks the workspace as an unsaved project.
async function setCurrentProject(filePath, context) {
  assertContext(context);
  currentProjectPath = filePath || null;
  workspaceToken = randomUUID();
  offeredRecovery = null;
  const name = currentProjectPath ? path.basename(currentProjectPath) : null;
  win.setTitle(name ? `MinaStat — ${name}` : 'MinaStat');
  await runProject(`window.StatLab.setProjectFile(${JSON.stringify(name)}, ${JSON.stringify(workspaceToken)})`, context);
}

// Project files: a .statlab package (one file holding the project and its images; see
// electron/project-file.js) or a .json project (no images; older projects and scripting).
// The format is detected from the file's first bytes and, when saving, from its extension.
const PROJECT_FILTERS = [
  { name: 'MinaStat Project', extensions: ['statlab'] },
  { name: 'MinaStat Project as JSON', extensions: ['json'] },
];
const isJsonPath = (filePath) => /\.json$/i.test(filePath);
const packagePathFor = (filePath) => filePath.replace(/(\.statlab)?\.json$/i, '') + '.statlab';
function projectAssets(json) {
  try { const list = JSON.parse(json).assets; return Array.isArray(list) ? list : []; } catch (e) { return []; }
}
function showNotice(context, message, detail) {
  if (!activeContext(context)) return;
  dialog.showMessageBox(context.window, { type: 'warning', message, detail }).catch(() => {});
}

// → { json, notices, newer }. Originals inside a package go into the image store.
function readProjectFile(filePath) {
  const bytes = fs.readFileSync(filePath);
  const kind = ProjectFile.detect(bytes);
  let json, notices = [], newer = false;
  if (kind === 'package') {
    const pkg = ProjectFile.readPackage(bytes);
    for (const o of pkg.originals) assets().put(o.id, o.ext, o.bytes);
    json = pkg.projectJson;
    notices = pkg.notices.slice();
    newer = pkg.newer;
  } else if (kind === 'json') json = bytes.toString('utf8').replace(/^\ufeff/, '');
  else throw new Error('That file is not a MinaStat project.');
  let from;
  try { const m = ProjectMigrations.migrate(JSON.parse(json)); newer = newer || m.newer; from = m.from; }
  catch (e) { throw new Error('That file is not a valid MinaStat project.'); }
  if (newer) {
    notices.unshift(`“${path.basename(filePath)}” was saved by a newer version of MinaStat${from > ProjectMigrations.CURRENT ? ` (project version ${from})` : ''}. ` +
      'It opened as an unsaved copy, so Save asks for a new file name and the original is never overwritten. Parts this version does not understand are not included in the copy.');
  }
  return { json, notices, newer };
}

async function openProject(context) {
  const { canceled, filePaths } = await dialog.showOpenDialog(context.window, {
    title: 'Open MinaStat project',
    filters: [{ name: 'MinaStat Project', extensions: ['statlab', 'json'] }],
    properties: ['openFile'],
  });
  if (canceled || !filePaths[0]) return;
  try {
    assertContext(context);
    const { json, notices, newer } = readProjectFile(filePaths[0]);
    const ok = await runProject(`window.StatLab.loadStateJSON(${JSON.stringify(json)})`, context);
    if (!ok) { dialog.showErrorBox('Open failed', 'That file is not a valid MinaStat project.'); return; }
    savedContent = projectContent(await runProject('window.StatLab.getStateJSON()', context)).hash;
    // A newer project is never bound to its file, so nothing can save over it.
    await setCurrentProject(newer ? null : filePaths[0], context);
    await checkpointCurrent(context);
    if (notices.length) showNotice(context, newer ? 'Opened as an unsaved copy' : 'Some attached files could not be read', notices.join('\n\n'));
  } catch (e) { if (activeContext(context)) dialog.showErrorBox('Open failed', e && e.message ? e.message : String(e)); }
}

// Package bytes for `json`. Originals come from the image store, or else from the package
// being replaced (and go back into the store), so clearing the cache never loses images.
function packageFor(json, filePath) {
  let previous;
  const fromPrevious = (id) => {
    if (previous === undefined) {
      previous = null;
      try { const b = fs.readFileSync(filePath); if (ProjectFile.detect(b) === 'package') previous = ProjectFile.readPackage(b); } catch (e) { previous = null; }
    }
    const found = previous && previous.originals.find((o) => o.id === id);
    if (!found) return null;
    try { assets().put(found.id, found.ext, found.bytes); } catch (e) { /* the package copy is still used */ }
    return { ext: found.ext, bytes: found.bytes };
  };
  const original = (id) => {
    const stored = assets().path(id);
    if (stored && assets().verify({ id }) === 'ok') return { ext: path.extname(stored).slice(1), bytes: fs.readFileSync(stored) };
    return fromPrevious(id);
  };
  return ProjectFile.writePackage(json, { original, appVersion: app.getVersion() });
}

// Save to the current project file, or fall back to "Save As" when there isn't
// one yet. Pass forceDialog=true to always prompt for a new location.
async function saveProject(forceDialog, context) {
  let json = await runProject('window.StatLab.prepareSaveJSON()', context);
  let filePath = currentProjectPath;
  if (filePath && !existingProject(filePath)) {
    await setCurrentProject(null, context);
    savedContent = null;
    reportSaveState(context, json); // the file is gone, so the work is unsaved even if the dialog is canceled
    filePath = null;
  }
  // A .json project cannot hold images: once it has some, Save asks for a .statlab file.
  const hasImages = projectAssets(json).length > 0;
  const needsPackage = !forceDialog && !!filePath && isJsonPath(filePath) && hasImages;
  if (forceDialog || !filePath || needsPackage) {
    const res = await dialog.showSaveDialog(context.window, {
      title: needsPackage ? 'Save as a MinaStat project file' : forceDialog ? 'Save MinaStat project as…' : 'Save MinaStat project',
      defaultPath: !filePath ? 'project.statlab' : hasImages && isJsonPath(filePath) ? packagePathFor(filePath) : filePath,
      filters: PROJECT_FILTERS,
      message: needsPackage ? 'This project has attached files, which a .json project file cannot hold. Save it as a .statlab project; the .json file is left as it is.' : undefined,
    });
    if (res.canceled || !res.filePath) return;
    assertContext(context);
    filePath = res.filePath;
    json = await runProject('window.StatLab.prepareSaveJSON()', context);
    if (isJsonPath(filePath) && projectAssets(json).length) {
      dialog.showErrorBox('Save failed', 'A .json project file cannot hold attached files. Save this project as a MinaStat Project (.statlab) instead.');
      return;
    }
  }
  try {
    let bytes, missing = [];
    if (isJsonPath(filePath)) bytes = Buffer.from(json, 'utf8');
    else ({ bytes, missing } = packageFor(json, filePath));
    ProjectFile.atomicWrite(filePath, bytes);
    savedContent = projectContent(json).hash;
    await setCurrentProject(filePath, context);
    await checkpointCurrent(context);
    if (missing.length) {
      const names = projectAssets(json).filter((a) => missing.includes(a.id)).map((a) => a.name || a.id.slice(0, 12));
      showNotice(context, 'Saved without some attached files', `${names.length === 1 ? 'One attached file is' : names.length + ' attached files are'} missing on this computer and could not be saved in “${path.basename(filePath)}”: ${names.join(', ')}. If the file you opened still exists, keep it: it holds them.`);
    }
  } catch (e) { if (activeContext(context)) dialog.showErrorBox('Save failed', String(e)); }
}

function saveProjectAs(context) { return saveProject(true, context); }

// Reading recovery metadata never binds its destination. Only accepting this
// exact offered record may reestablish the main process's trusted file path.
async function getSession(context) {
  await setCurrentProject(null, context);
  savedContent = null;
  await reportCurrentSaveState(context);
  const record = readRecovery(recoveryFile());
  lastCheckpointId = record ? record.checkpointId : null;
  offeredRecovery = record ? { ...record, id: randomUUID() } : null;
  return {
    token: workspaceToken,
    recovery: offeredRecovery ? {
      id: offeredRecovery.id, state: offeredRecovery.state,
      checkpointId: offeredRecovery.checkpointId,
      name: offeredRecovery.filePath ? path.basename(offeredRecovery.filePath) : null,
    } : null,
  };
}
async function restoreSession(context, id) {
  const record = offeredRecovery;
  if (!record || record.id !== id) return { restored: false };
  const ok = await runProject(`window.StatLab.loadStateJSON(${JSON.stringify(JSON.stringify(record.state))})`, context);
  if (!ok) return { restored: false };
  const missing = !!record.filePath && !existingProject(record.filePath);
  // Restored work matches its file only if it is unchanged since the last save there.
  savedContent = missing ? null : record.savedContent;
  await setCurrentProject(missing ? null : record.filePath, context);
  await checkpointCurrent(context);
  return { restored: true, missing };
}
async function startFresh(context) {
  // Do not checkpoint the empty workspace: preserve the recovery record until
  // the user actually creates new work or explicitly saves it.
  await setCurrentProject(null, context);
  savedContent = null;
  await reportCurrentSaveState(context);
}
// A dropped project file counts as opened (unchanged); restored backups do not.
async function replaceProject(context, json, options) {
  const ok = await runProject(`window.StatLab.loadStateJSON(${JSON.stringify(json)})`, context);
  if (!ok) return false;
  savedContent = options && options.opened === true ? projectContent(await runProject('window.StatLab.getStateJSON()', context)).hash : null;
  await setCurrentProject(null, context);
  await checkpointCurrent(context);
  return true;
}

function menuProject(operation) {
  return () => queueProject(operation).catch((e) => dialog.showErrorBox('Project operation failed', String(e)));
}

async function openPrism() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Open GraphPad Prism file',
    filters: [{ name: 'GraphPad Prism', extensions: ['prism'] }],
    properties: ['openFile'],
  });
  if (canceled || !filePaths[0]) return;
  try {
    const b64 = fs.readFileSync(filePaths[0]).toString('base64');
    const n = await run(`window.StatLab.openPrismBase64(${JSON.stringify(b64)})`);
    if (n < 0) dialog.showErrorBox('Open failed', 'That file could not be read as a .prism file.');
    else win.webContents.focus();
  } catch (e) { dialog.showErrorBox('Open failed', String(e)); }
}

async function importData() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Import data (CSV / TSV / text)',
    filters: [{ name: 'Data files', extensions: ['csv', 'tsv', 'txt'] }, { name: 'All files', extensions: ['*'] }],
    properties: ['openFile'],
  });
  if (canceled || !filePaths[0]) return;
  const text = fs.readFileSync(filePaths[0], 'utf8');
  const n = await run(`window.StatLab.importText(${JSON.stringify(text)}, 'column')`);
  if (n != null) win.webContents.focus();
}

async function exportFigure() {
  const has = await run('window.StatLab.hasActiveGraph()');
  if (!has) {
    dialog.showMessageBox(win, { type: 'info', message: 'No graph selected', detail: 'Open a graph from the sidebar, then export it.' });
    return;
  }
  const svg = await run('window.StatLab.activeGraphSVG()');
  const name = await run('window.StatLab.activeGraphName()');
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Export figure as SVG',
    defaultPath: (String(name || 'figure').replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '') || 'figure') + '.svg',
    filters: [{ name: 'SVG image', extensions: ['svg'] }],
  });
  if (canceled || !filePath) return;
  fs.writeFileSync(filePath, svg, 'utf8');
}
function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Table', accelerator: 'CmdOrCtrl+N', click: () => run('window.StatLab.newTable()') },
        { type: 'separator' },
        { label: 'Open Project…', accelerator: 'CmdOrCtrl+O', click: menuProject(openProject) },
        { label: 'Save Project', accelerator: 'CmdOrCtrl+S', click: menuProject((context) => saveProject(false, context)) },
        { label: 'Save Project As…', accelerator: 'CmdOrCtrl+Shift+S', click: menuProject(saveProjectAs) },
        { type: 'separator' },
        { label: 'Open Prism File…', accelerator: 'CmdOrCtrl+Shift+O', click: openPrism },
        { label: 'Import Data…', accelerator: 'CmdOrCtrl+I', click: importData },
        { label: 'Export Figure…', accelerator: 'CmdOrCtrl+E', click: exportFigure },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
        { type: 'separator' },
        // The renderer handles the key itself so it reaches the focused field first.
        { label: 'Insert Symbol (α, ±, µ, ²…)', accelerator: 'CmdOrCtrl+G', registerAccelerator: false, click: () => { win.webContents.focus(); run('window.StatLab.openSymbols()'); } },
      ],
    },
    {
      label: 'Analyze',
      submenu: [
        { label: 'Which test should I use?', click: () => run('window.StatLab.openGuide()') },
      ],
    },
    { label: 'View', submenu: [
      { role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    {
      label: 'Help',
      submenu: [
        { label: 'MinaStat Help', click: () => run('window.StatLab.openHelpDocs()') },
        { label: 'About MinaStat', click: () => dialog.showMessageBox(win, { type: 'info', title: 'MinaStat', message: 'MinaStat', detail: 'Scientific statistics & figures.\nVersion ' + app.getVersion() + '.\n\nCopyright © 2026 Daniel Minassian.\nFree software under the GNU Affero General Public License, version 3. It comes with no warranty.\n\nGraphPad Prism is a trademark of GraphPad Software, LLC. MinaStat is not affiliated with or endorsed by GraphPad Software.\nSource: https://github.com/danielmn7/MinaStat' }) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Toolbar buttons in the renderer call these so the in-app controls share the
// same native save-with-path behaviour as the File menu.
function projectIPC(channel, operation) {
  ipcMain.handle(channel, (event, ...args) => {
    const sender = event.sender;
    const frame = event.senderFrame;
    return queueProject((context) => {
      if (!win || win.isDestroyed() || sender !== win.webContents || frame !== win.webContents.mainFrame || !fromAppPage(frame)) {
        throw new Error('Project request from an inactive window');
      }
      return operation(context, ...args);
    });
  });
}
projectIPC('project:save', (context) => saveProject(false, context));
projectIPC('project:saveAs', saveProjectAs);
projectIPC('project:open', openProject);
projectIPC('session:get', getSession);
projectIPC('session:checkpoint', checkpoint);
projectIPC('session:restore', restoreSession);
projectIPC('session:fresh', startFresh);
projectIPC('project:replace', replaceProject);

// A project file may hold images. Their original files are kept unchanged in <userData>/figure-assets
// (electron/asset-carry.js), so that saving the project writes them back.
let assetStore = null;
const assets = () => assetStore || (assetStore = AssetCarry.open({ storeDir: path.join(app.getPath('userData'), 'figure-assets') }));

app.whenReady().then(createWindow);
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
