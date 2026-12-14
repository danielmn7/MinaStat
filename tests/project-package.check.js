// A project file's figure records and image files survive open → edit → save, through the real
// desktop shell (electron/main.js). MinaStat does not show or edit the image files; it keeps the
// originals in <userData>/figure-assets between opening a project and saving it. Also covers
// the package layout, .json projects, and newer or damaged files. Dialogs are stubbed; every
// file lives in an isolated temp folder.
// Run with: npm run test:ui
require('./support/headless'); // keep Electron test windows off the screen
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, dialog } = require('electron');
const ProjectFile = require('../electron/project-file.js');
const DataLib = require('../js/data.js');
const Migrations = require('../js/project-migrations.js');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-project-package-'));
const profile = path.join(temp, 'profile');
const store = path.join(profile, 'figure-assets');
app.setPath('userData', profile);
app.setPath('sessionData', profile);
const fixture = (name) => path.join(__dirname, 'fixtures', 'images', name);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const pngBytes = fs.readFileSync(fixture('rgb-pillow.png'));
const tifBytes = fs.readFileSync(fixture('rgb-lzw-pred2.tif'));
const pngId = sha(pngBytes), tifId = sha(tifBytes);
const bytesOf = { [pngId]: { ext: 'png', bytes: pngBytes }, [tifId]: { ext: 'tif', bytes: tifBytes } };

let pass = 0, win, openPath = null, saveDestination = null, saveOptions = [];
const errors = [], notices = [], rendererErrors = [];
function ok(name, condition) { assert.ok(condition, name); console.log('PASS', name); pass++; }
dialog.showOpenDialog = async () => ({ canceled: !openPath, filePaths: openPath ? [openPath] : [] });
dialog.showSaveDialog = async (_w, options) => { saveOptions.push(options); return { canceled: !saveDestination, filePath: saveDestination || undefined }; };
dialog.showErrorBox = (title, message) => errors.push(title + ': ' + message);
dialog.showMessageBox = async (_w, options) => { notices.push(options); return { response: 0 }; };
const run = (code) => win.webContents.executeJavaScript(code, true);
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const filename = () => run(`document.querySelector('#project-file').textContent`);
const recovery = () => fs.readFileSync(path.join(profile, 'project-recovery.json'), 'utf8');
async function waitFor(condition, name) {
  const deadline = Date.now() + 5000;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error('Timed out: ' + name);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
const load = (project) => run(`window.StatLab.loadStateJSON(${JSON.stringify(JSON.stringify(project))})`);
const notes = (text) => run(`(() => { const s = JSON.parse(window.StatLab.getStateJSON()); s.tables[0].notes = ${JSON.stringify(text)}; return window.StatLab.loadStateJSON(JSON.stringify(s)); })()`);
function readPkg(file) { return ProjectFile.readPackage(fs.readFileSync(file)); }
const same = (a, b) => { try { assert.deepStrictEqual(a, b); return true; } catch (e) { return false; } };
const storeFiles = () => (fs.existsSync(store) ? fs.readdirSync(store).sort() : []);
// Pick an item of the context menu that is open.
const pickItem = (text) => run(`(() => { const item = Array.from(document.querySelectorAll('#ctx-menu .ctx-item')).find((n) => n.textContent.includes(${JSON.stringify(text)}));
  if (!item) return false; item.click(); return true; })()`);

// ---- the project the fixture package holds: two tables with a graph each, a figure record with panels, two image files ----
const columnTable = (id, name) => ({ id, type: 'column', name, columns: [{ name: 'Control' }, { name: 'Treatment' }],
  rows: [['10', '18'], ['12', '20'], ['11', '19']] });
const barGraph = (id, tableId, name) => ({ id, tableId, name, spec: { chartType: 'bar',
  groups: [{ name: 'Control', values: [10, 12, 11] }, { name: 'Treatment', values: [18, 20, 19] }],
  opts: { title: name, yLabel: 'Value', errorType: 'sem' } } });
const figureRecord = () => ({ id: 'f_x', name: 'Figure 1', series: 'main', autoName: true, layoutMode: 'free', layoutScale: 0.8,
  somethingUnknown: { a: [1, 2] },
  panels: [{ id: 'p1', kind: 'graph', graphId: 'g1', x: 10, y: 20 }, { id: 'p2', kind: 'other', ref: pngId }] });
const assetRecords = () => [{ id: pngId, format: 'png', name: 'one.png', extra: { kept: true } }, { id: tifId, format: 'tiff', name: 'two.tif' }];
const projectWithImages = () => ({ v: Migrations.CURRENT, tables: [columnTable('t1', 'First'), columnTable('t2', 'Second')], results: [],
  graphs: [barGraph('g1', 't1', 'Graph 1'), barGraph('g2', 't2', 'Graph 2')], figures: [figureRecord()], assets: assetRecords() });
const packageOf = (project, have) => ProjectFile.writePackage(JSON.stringify(project), { original: (id) => (have.includes(id) ? bytesOf[id] : null), appVersion: '1.0.0' }).bytes;

app.on('browser-window-created', (_event, created) => {
  win = created;
  created.webContents.on('console-message', (details) => { if (details.level === 'error') rendererErrors.push(details.message); });
  created.webContents.once('did-finish-load', () => exercise().then(() => finish(0)).catch((e) => {
    console.error(e); rendererErrors.forEach((m) => console.error('Renderer error:', m)); errors.forEach((m) => console.error('Dialog error:', m)); finish(1);
  }));
});
const timeout = setTimeout(() => { console.error('Project package test timed out'); finish(1); }, 60000);

async function exercise() {
  await waitFor(async () => run('!!window.StatLabApp.projectSessionToken'), 'native session initialized');
  // ---- a new project saves as one .statlab file ----
  const base = { tables: [DataLib.sample('twogroups')], results: [], graphs: [] };
  ok('a version-1 project (no "v") loads and is saved as the current version', await load(base) === true && (await state()).v === Migrations.CURRENT);
  const basePath = path.join(temp, 'Cardiac remodeling.statlab');
  saveDestination = basePath;
  await run('window.desktop.saveProject()');
  saveDestination = null;
  const first = saveOptions[0];
  ok('a new project is offered as a .statlab file, with .json still available', first.defaultPath === 'project.statlab' &&
    first.filters[0].extensions.join() === 'statlab' && first.filters.some((f) => f.extensions.join() === 'json'));
  const saved = fs.readFileSync(basePath);
  ok('the saved file is a package holding the project', ProjectFile.detect(saved) === 'package' &&
    JSON.stringify(JSON.parse(readPkg(basePath).projectJson)) === JSON.stringify(await state()));
  ok('the window shows the .statlab file name', await filename() === 'Cardiac remodeling.statlab' && win.getTitle().includes('Cardiac remodeling.statlab'));
  await run('window.desktop.saveProject()');
  ok('Save again writes to the same file without asking, and identical work gives identical bytes', saveOptions.length === 1 && fs.readFileSync(basePath).equals(saved));
  ok('no temporary files are left beside the project', fs.readdirSync(temp).filter((n) => n.includes('Cardiac')).join() === 'Cardiac remodeling.statlab');

  // ---- open a package with a figure record with panels and two image files, edit, save ----
  const withImages = path.join(temp, 'Two images.statlab');
  fs.writeFileSync(withImages, packageOf(projectWithImages(), [pngId, tifId]));
  const fixtureBytes = fs.readFileSync(withImages);
  openPath = withImages;
  await run('window.desktop.openProject()');
  const opened = await state();
  ok('opening restores the tables, the graphs and the figure record exactly as the file has them', await filename() === 'Two images.statlab' && notices.length === 0 &&
    opened.tables.length === 2 && opened.graphs.length === 2 && opened.figures.length === 1 && same(opened.figures[0], figureRecord()) && same(opened.assets, assetRecords()));
  ok('opening puts both image files into the image store, byte for byte', storeFiles().join() === [pngId + '.png', tifId + '.tif'].sort().join() &&
    fs.readFileSync(path.join(store, pngId + '.png')).equals(pngBytes) && fs.readFileSync(path.join(store, tifId + '.tif')).equals(tifBytes));

  // Edit: add a folder, file the second table under it, change the first table.
  await run(`document.querySelector('#btn-nav-figure-top').click()`);
  const folder = (await state()).figures.find((f) => f.id !== 'f_x');
  ok('the New figure button adds a folder next to the figure record', !!folder && (await state()).figures.length === 2);
  ok('the first table, whose graph is on a panel, cannot be filed elsewhere', await run(`(() => {
    document.querySelector('.nav-item[data-view="data"][data-id="t1"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 60 }));
    const item = Array.from(document.querySelectorAll('#ctx-menu .ctx-item')).find((n) => n.textContent.includes('File under figure'));
    return !!item && (item.disabled || item.classList.contains('disabled') || item.getAttribute('aria-disabled') === 'true') &&
      /Belongs to Figure 1 as saved in this project and cannot be moved here\./.test(item.title || item.getAttribute('title') || '');
  })()`));
  await run(`document.querySelector('.nav-item[data-view="data"][data-id="t2"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 60 }))`);
  ok('the second table offers to be filed under a folder', await pickItem('File under figure'));
  ok('the menu lists the folder', await pickItem(folder.name));
  ok('filing is recorded in the navigator plans', same((await state()).navigator.plans, { t2: folder.id }));
  await notes('Edited after opening');

  // ---- Save: both image files and the figure record come through ----
  await run('window.desktop.saveProject()');
  const afterSave = readPkg(withImages), savedProject = JSON.parse(afterSave.projectJson);
  const originalOf = (pkg, id) => pkg.originals.find((o) => o.id === id);
  ok('Save writes both image files into the package, byte for byte', saveOptions.length === 1 && afterSave.originals.length === 2 &&
    originalOf(afterSave, pngId).bytes.equals(pngBytes) && originalOf(afterSave, tifId).bytes.equals(tifBytes) && notices.length === 0);
  ok('Save keeps the figure record with every field, and adds the new folder', savedProject.figures.length === 2 &&
    same(savedProject.figures[0], figureRecord()) && savedProject.figures[1].id === folder.id);
  ok('Save keeps the image list as it was', same(savedProject.assets, assetRecords()));
  ok('Save keeps the filing and the edit', same(savedProject.navigator.plans, { t2: folder.id }) && savedProject.tables[0].notes === 'Edited after opening');
  ok('the saved file is not the file that was opened', !fs.readFileSync(withImages).equals(fixtureBytes));
  const savedBytes = fs.readFileSync(withImages);
  await run('window.desktop.saveProject()');
  ok('saving again gives identical bytes', fs.readFileSync(withImages).equals(savedBytes) && saveOptions.length === 1);
  const record = JSON.parse(recovery());
  ok('the recovery checkpoint names the package and lists the images without holding their data',
    record.filePath === withImages && record.state.assets.length === 2 && recovery().length < 64 * 1024);

  // ---- Save As: the images come from the store ----
  const copy = path.join(temp, 'Copy.statlab');
  saveDestination = copy;
  await run('window.desktop.saveProjectAs()');
  saveDestination = null;
  const copied = readPkg(copy), copiedProject = JSON.parse(copied.projectJson);
  ok('Save As writes a new package with both image files, byte for byte', saveOptions.length === 2 && await filename() === 'Copy.statlab' &&
    copied.originals.length === 2 && originalOf(copied, pngId).bytes.equals(pngBytes) && originalOf(copied, tifId).bytes.equals(tifBytes));
  ok('Save As keeps the figure record, the folder, the filing and the image list', same(copiedProject.figures[0], figureRecord()) &&
    copiedProject.figures[1].id === folder.id && same(copiedProject.navigator.plans, { t2: folder.id }) && same(copiedProject.assets, assetRecords()));
  ok('the file Save As started from is left as it was', fs.readFileSync(withImages).equals(savedBytes));

  // ---- the image store emptied: the images come from the file being replaced ----
  fs.rmSync(store, { recursive: true, force: true });
  await notes('Saved after the image store was emptied');
  await run('window.desktop.saveProject()');
  const refilled = readPkg(copy);
  ok('saving with an empty image store keeps both images, taken from the file being replaced', saveOptions.length === 2 && refilled.originals.length === 2 &&
    originalOf(refilled, pngId).bytes.equals(pngBytes) && originalOf(refilled, tifId).bytes.equals(tifBytes) &&
    JSON.parse(refilled.projectJson).tables[0].notes === 'Saved after the image store was emptied' && notices.length === 0);
  ok('those images are back in the image store', storeFiles().join() === [pngId + '.png', tifId + '.tif'].sort().join());

  // ---- reopen the saved file: the folder, the filing and the figure record are all back ----
  await run(`window.desktop.replaceProject(${JSON.stringify(JSON.stringify(base))})`);
  ok('replacing the project leaves no trace of the figure record', !((await state()).figures || []).length && !((await state()).assets || []).length);
  openPath = copy;
  await run('window.desktop.openProject()');
  const reopened = await state();
  ok('reopening restores the figure record, the folder and the images list', same(reopened.figures[0], figureRecord()) &&
    reopened.figures[1].id === folder.id && same(reopened.assets, assetRecords()) && await filename() === 'Copy.statlab');
  ok('reopening restores the filing', same(reopened.navigator.plans, { t2: folder.id }) &&
    await run(`!!document.querySelector('.nav-item[data-view="data"][data-id="t2"]')`));

  // ---- a .json project cannot hold images ----
  const refusedBefore = saveOptions.length;
  saveDestination = path.join(temp, 'copy.json');
  await run('window.desktop.saveProjectAs()');
  saveDestination = null;
  ok('Save As .json is refused while the project lists images, and nothing is written', saveOptions.length === refusedBefore + 1 &&
    errors.pop() === 'Save failed: A .json project file cannot hold attached files. Save this project as a MinaStat Project (.statlab) instead.' &&
    !fs.existsSync(path.join(temp, 'copy.json')) && await filename() === 'Copy.statlab');

  // ---- .json projects ----
  const plain = path.join(temp, 'plain.statlab.json');
  fs.writeFileSync(plain, JSON.stringify(base));
  openPath = plain;
  await run('window.desktop.openProject()');
  await notes('Still a JSON project');
  const asked = saveOptions.length;
  await run('window.desktop.saveProject()');
  ok('a .json project without images still saves in place as JSON', saveOptions.length === asked && ProjectFile.detect(fs.readFileSync(plain)) === 'json' &&
    JSON.parse(fs.readFileSync(plain, 'utf8')).tables[0].notes === 'Still a JSON project');
  const jsonBefore = fs.readFileSync(plain);
  await load(Object.assign({}, await state(), { assets: [assetRecords()[0]] }));
  const converted = path.join(temp, 'plain.statlab');
  saveDestination = converted;
  await run('window.desktop.saveProject()');
  saveDestination = null;
  const ask = saveOptions[asked];
  ok('once it lists images, Save asks for a .statlab file beside it and leaves the .json file as it was',
    saveOptions.length === asked + 1 && ask.defaultPath === converted && /attached files/.test(ask.message) && fs.readFileSync(plain).equals(jsonBefore) &&
    readPkg(converted).originals.length === 1 && await filename() === 'plain.statlab');

  // ---- newer, incomplete and damaged files ----
  const newer = path.join(temp, 'From the future.statlab');
  fs.writeFileSync(newer, ProjectFile.writePackage(JSON.stringify(Object.assign({}, base, { v: 99, assets: [] })), { original: () => null, appVersion: '99.0.0' }).bytes);
  const newerBytes = fs.readFileSync(newer);
  openPath = newer;
  await run('window.desktop.openProject()');
  ok('a project from a newer MinaStat opens as an unsaved copy, with a notice', await filename() === 'Unsaved project' &&
    /newer version of MinaStat/.test(notices.map((n) => n.message + ' ' + n.detail).join()) && (await state()).tables.length === 1);
  const beforeNewerSave = saveOptions.length;
  await run('window.desktop.saveProject()');
  ok('Save on that copy asks for a new file, so the newer file is never overwritten', saveOptions.length === beforeNewerSave + 1 && fs.readFileSync(newer).equals(newerBytes));

  // A package that lacks one image it lists: it opens, says which one, and saves without it.
  fs.rmSync(store, { recursive: true, force: true });
  const partial = path.join(temp, 'Partial.statlab');
  fs.writeFileSync(partial, packageOf(projectWithImages(), [pngId]));
  openPath = partial;
  const seen = notices.length;
  await run('window.desktop.openProject()');
  const partialState = await state();
  ok('a package that lacks one listed image opens, with the project and the image list', await filename() === 'Partial.statlab' &&
    partialState.tables.length === 2 && partialState.graphs.length === 2 && same(partialState.assets, assetRecords()));
  ok('the notice names the missing image', notices.length === seen + 1 && notices[seen].message === 'Some attached files could not be read' &&
    notices[seen].detail === 'One attached file could not be restored from this file: two.tif. The rest of the project opened.');
  ok('only the image that is in the file reached the image store', storeFiles().join() === pngId + '.png');
  await run('window.desktop.saveProject()');
  const partialSaved = readPkg(partial);
  ok('saving it again reports the missing image and still writes the other one', notices.length === seen + 2 && notices[seen + 1].message === 'Saved without some attached files' &&
    /two\.tif/.test(notices[seen + 1].detail) && partialSaved.originals.length === 1 && partialSaved.originals[0].id === pngId &&
    partialSaved.originals[0].bytes.equals(pngBytes) && same(JSON.parse(partialSaved.projectJson).assets, assetRecords()));

  const before = JSON.stringify(await state());
  const damaged = Buffer.from(fs.readFileSync(basePath));
  damaged[damaged.indexOf(Buffer.from('project.json')) + 40] ^= 0x10;   // inside the compressed project.json
  fs.writeFileSync(path.join(temp, 'Damaged.statlab'), damaged);
  openPath = path.join(temp, 'Damaged.statlab');
  await run('window.desktop.openProject()');
  ok('a damaged package is refused with a reason, and the open project is untouched', /damaged/.test(errors.pop() || '') && JSON.stringify(await state()) === before);
  fs.writeFileSync(path.join(temp, 'picture.statlab'), Buffer.from('GIF89a not a project'));
  openPath = path.join(temp, 'picture.statlab');
  await run('window.desktop.openProject()');
  ok('a file that is not a project is refused', /not a MinaStat project/.test(errors.pop() || '') && JSON.stringify(await state()) === before);
  ok('no unexpected dialogs or renderer errors', errors.length === 0 && rendererErrors.length === 0);
  console.log(`\n${pass} project package checks passed`);
}

function finish(code) {
  clearTimeout(timeout);
  if (win && !win.isDestroyed()) win.destroy();
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}
require('../electron/main.js');
