// The main window only ever shows MinaStat's own page, and only that page may use the app's
// functions (open, save, the recovery copy). Profiles and projects live in an
// isolated temp dir; the other page is served by this test on 127.0.0.1.
// Every check is reported, then the run fails if any of them failed.
// Run with: electron tests/app-window.check.js
require('./support/headless'); // keep Electron test windows off the screen
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { app, dialog, Menu } = require('electron');
const Charts = require('../js/charts.js');
const DataLib = require('../js/data.js');
const { fileURLToPath } = require('url');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-app-window-'));
const first = path.join(temp, 'first.json');
const second = path.join(temp, 'second.json');
const indexHtml = path.join(__dirname, '..', 'index.html');
app.setPath('userData', path.join(temp, 'profile'));
app.setPath('sessionData', path.join(temp, 'profile'));
const recovery = path.join(temp, 'profile', 'project-recovery.json');

const table = DataLib.sample('twogroups');
table.notes = 'First project';
fs.writeFileSync(first, JSON.stringify({ tables: [table], results: [], graphs: [] }));
const firstBytes = fs.readFileSync(first, 'utf8');

// A page that is not MinaStat's: it answers the calls the main process makes into the app's page.
const requests = [];
const OTHER_PAGE = `<!doctype html><meta charset="utf-8"><title>Another page</title><script>
window.StatLab = {
  getStateJSON: () => JSON.stringify({ tables: [], results: [], graphs: [] }),
  prepareSaveJSON: () => JSON.stringify({ tables: [], results: [], graphs: [] }),
  loadStateJSON: (json) => { window.received = json; return true; },
  setProjectFile: () => true,
  stageRecoveryCheckpoint: () => true,
};
</script><p>Another page</p>`;
const server = http.createServer((req, res) => {
  requests.push(req.url);
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(OTHER_PAGE);
});
let other = null; // http://127.0.0.1:<port>/other

let win, openPath = first, saveDialogs = 0;
const errors = [];
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [openPath] });
dialog.showSaveDialog = async () => { saveDialogs++; return { canceled: true }; };
dialog.showErrorBox = (title, message) => errors.push(title + ': ' + message);
dialog.showMessageBox = async () => ({ response: 0 });
const run = (code) => win.webContents.executeJavaScript(code, true);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const failed = [];
const ok = (name, value) => { if (value) console.log('PASS', name); else { failed.push(name); console.log('FAIL', name); } };
const note = (text) => console.log('  ·', text);
const plainPath = (file) => path.resolve(file).replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const appPage = (url) => { try { const u = new URL(url); return u.protocol === 'file:' && !u.search && plainPath(fileURLToPath(u)) === plainPath(indexHtml); } catch (e) { return false; } };
const shown = () => win.webContents.getURL();
const named = () => { try { return path.basename(JSON.parse(fs.readFileSync(recovery, 'utf8')).filePath || '(none)'); } catch (e) { return '(no recovery copy)'; } };
async function waitFor(condition, name, ms = 8000) {
  const deadline = Date.now() + ms;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error('Timed out: ' + name);
    await sleep(25);
  }
}
// Settles after `ms` even when the page that was asked is replaced meanwhile.
const within = (promise, ms) => Promise.race([promise.then((v) => ({ v }), (e) => ({ e: String((e && e.message) || e) })), sleep(ms).then(() => ({ timeout: true }))]);
let windowReady = null;
app.on('browser-window-created', (_event, created) => {
  win = created;
  created.webContents.on('console-message', (details) => { if (details.level === 'error') errors.push(details.message); });
  windowReady = new Promise((resolve) => created.webContents.once('did-finish-load', resolve));
});
async function backToApp() {
  if (appPage(shown())) return;
  await win.loadFile(indexHtml);
  await waitFor(async () => (await within(run('!!(window.StatLabApp && window.StatLabApp.projectSessionToken)'), 1000)).v === true, 'the app page again');
}
// Asks the page shown now to use the app's functions as the app's own page does.
async function askAsOtherPage() {
  const answer = await within(run(`(async () => {
    if (!window.desktop) return { bridge: false };
    const out = { bridge: true };
    try { const s = await window.desktop.getSession(); out.session = 'answered'; out.recoveryName = s.recovery ? s.recovery.name : null;
      if (s.recovery) { const r = await window.desktop.restoreSession(s.recovery.id); out.restored = !!(r && r.restored); await window.desktop.saveProject(); out.saved = true; }
    } catch (e) { out.session = out.session || 'refused'; out.error = String(e.message || e); }
    return out;
  })()`), 6000);
  return answer.v || { error: answer.e || 'no answer' };
}

async function exercise() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  other = `http://127.0.0.1:${server.address().port}/other`;
  await windowReady;
  await waitFor(() => run('!!window.StatLabApp.projectSessionToken'), 'native session initialized');

  // 1. A saved project is the last recovery copy.
  await run('window.desktop.openProject()');
  await waitFor(() => named() === 'first.json', 'recovery copy of the first project');
  ok('the first project opens and the recovery copy names it', named() === 'first.json');

  // 2. A second project whose graph colour holds markup that asks for another page, its graph the view that opens.
  const version = JSON.parse(await run('window.StatLab.getStateJSON()')).v;
  const bar = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'graph-specs.json'), 'utf8')).bar;
  const graph = { id: 'g900', name: 'Second graph', tableId: table.id, resultId: null, spec: bar };
  const project = { v: version, tables: [table], results: [], graphs: [graph] };
  graph.spec.opts = Object.assign({}, graph.spec.opts, { colors: [`#000"/><meta http-equiv="refresh" content="0;url=${other}?refresh"/><g x="`, '#c0392b'] });
  project.active = { view: 'graph', id: graph.id };
  fs.writeFileSync(second, JSON.stringify(project));
  openPath = second;
  run('window.desktop.openProject()').catch(() => null); // a replaced page may never answer
  await sleep(2500);
  note(`after opening the second project the window shows ${appPage(shown()) ? "MinaStat's page" : shown()}; the other page was asked for ${requests.length} time(s); the recovery copy names ${named()}`);
  if (!appPage(shown())) {
    const asked = await askAsOtherPage();
    note('the other page, using the app\'s functions: ' + JSON.stringify(asked));
    note(`first.json ${fs.readFileSync(first, 'utf8') === firstBytes ? 'is unchanged' : 'WAS WRITTEN OVER'}; the recovery copy names ${named()}`);
  }
  ok('opening a project never shows another page in the window', appPage(shown()) && !requests.some((u) => u.endsWith('?refresh')));
  ok('opening the second project finishes: the recovery copy names it', named() === 'second.json');
  ok('the first project file is unchanged', fs.readFileSync(first, 'utf8') === firstBytes);
  // The setting itself is checked when the project is read (Charts.cleanStoredSpec): nothing but the chart reaches the page.
  const drawn = (await within(run(`(() => {
    const g = JSON.parse(window.StatLab.getStateJSON()).graphs.find((x) => x.id === ${JSON.stringify(graph.id)});
    const canvas = document.querySelector('#graph-canvas');
    return { color: g ? g.spec.opts.colors[0] : null, canvas: !!canvas, extra: !!(canvas && canvas.querySelector('meta, a, foreignObject, script, iframe')) };
  })()`), 3000)).v || {};
  ok('a colour in the file that is not a colour opens as the default colour', drawn.color === Charts.PALETTE[0]);
  ok('the graph area holds the chart and nothing else', drawn.canvas === true && drawn.extra === false);
  await backToApp();

  // 3. A script or a link in the app's page cannot show another page either.
  run(`location.href = ${JSON.stringify(other + '?script')}`).catch(() => null);
  await sleep(1500);
  ok('a script cannot show another page in the window', appPage(shown()) && !requests.some((u) => u.endsWith('?script')));
  await backToApp();
  run(`(() => { const a = document.createElement('a'); a.href = ${JSON.stringify(other + '?link')}; document.body.append(a); a.click(); a.remove(); })()`).catch(() => null);
  await sleep(1500);
  ok('a link without a new window cannot show another page in the window', appPage(shown()) && !requests.some((u) => u.endsWith('?link')));
  // A refused page change is not a new page: the open project keeps its file, and Save writes there without asking.
  if (named() === 'second.json') {
    const writtenBefore = fs.statSync(second).mtimeMs;
    await sleep(20);
    await run('window.desktop.saveProject()');
    ok('after a refused page change Save still writes to the open project without asking', saveDialogs === 0 && fs.statSync(second).mtimeMs > writtenBefore);
  } else ok('after a refused page change Save still writes to the open project without asking', false);
  await backToApp();

  // 4. Should another page be shown anyway, it gets no answer from the app's functions, and the app sends it nothing.
  fs.writeFileSync(first, firstBytes);
  const secondBytes = fs.readFileSync(second, 'utf8');
  await win.loadURL(other + '?loaded');
  await waitFor(async () => (await within(run('!!window.StatLab'), 1000)).v === true, 'the other page');
  const asked = await askAsOtherPage();
  note('the other page, using the app\'s functions: ' + JSON.stringify(asked));
  ok('another page in the window gets no answer about the recovery copy', asked.session !== 'answered');
  ok('another page in the window cannot write over a project file', fs.readFileSync(first, 'utf8') === firstBytes && fs.readFileSync(second, 'utf8') === secondBytes);
  const before = errors.length;
  openPath = first;
  Menu.getApplicationMenu().items.find((i) => i.label === 'File').submenu.items.find((i) => i.label === 'Open Project…').click();
  await sleep(1500);
  ok('File > Open never hands a project to another page', (await within(run('typeof window.received'), 2000)).v === 'undefined');
  errors.splice(before); // the refused open reports its own error
  await backToApp();
  ok('no renderer or native errors', errors.length === 0);
  if (errors.length) errors.forEach((message) => console.error('Renderer/native error:', message));
}

const finish = (code) => { server.close(); fs.rmSync(temp, { recursive: true, force: true }); app.exit(code); };
const timeout = setTimeout(() => { console.error('App window test timed out'); finish(1); }, 90000);
app.whenReady().then(() => exercise()).then(() => {
  clearTimeout(timeout);
  assert.deepStrictEqual(failed, [], failed.length + ' check(s) failed');
  console.log('\nApp window checks passed');
  finish(0);
}).catch((error) => {
  console.error(error && error.message ? error.message : error);
  errors.forEach((message) => console.error('Renderer/native error:', message));
  finish(1);
});
require('../electron/main.js');
