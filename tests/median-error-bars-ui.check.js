// The median error-bar choices in the real renderer (project version 30): the Error bars control lists
// Median with interquartile range, Median with range, Median with 95% CI and Median only on column and
// grouped graphs; a choice is stored, redraws the graph with its key (and, for a group too small for a
// 95% CI, the notice), carries over a chart-type switch, and survives save and reopen. The drawn
// positions are checked in plain Node (tests/median-error-bars.check.js). Isolated profile, hidden
// window. UI_EVIDENCE=<dir> writes screenshots of the bar graph with the control's choices.
require('./support/headless'); // keep Electron test windows off the screen
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const root = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-median-ui-'));
app.setPath('userData', temp);
app.setPath('sessionData', temp);
let win, pass = 0;
const failed = [];
const run = (code) => win.webContents.executeJavaScript(code, true);
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const J = JSON.stringify;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Every check runs; the run fails at the end with the names of the checks that failed.
function ok(name, condition) { if (condition) { console.log('PASS', name); pass++; } else { console.log('FAIL', name); failed.push(name); } }
async function click(selector) {
  const point = await run(`(() => {
    const element = document.querySelector(${J(selector)});
    if (!element) return null;
    element.scrollIntoView({ block: 'center', inline: 'nearest' });
    const rect = element.getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
  })()`);
  if (!point) return false;
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
  return true;
}
// The graph view's Error bars and Chart type selects, found by their choices.
const ERRORS = `Array.from(document.querySelectorAll('select')).find((x) => Array.from(x.options).some((o) => o.value === 'sem'))`;
const TYPES = `Array.from(document.querySelectorAll('select')).find((x) => Array.from(x.options).some((o) => o.value === 'grouped' || o.value === 'dot'))`;
const errorChoices = () => run(`(() => { const s = ${ERRORS}; return s ? Array.from(s.options).map((o) => [o.value, o.textContent]) : []; })()`);
const errorValue = () => run(`(() => { const s = ${ERRORS}; return s ? s.value : null; })()`);
async function choose(select, value) {
  const done = await run(`(() => {
    const s = ${select};
    if (!s || !Array.from(s.options).some((o) => o.value === ${J(value)})) return false;
    s.value = ${J(value)}; s.dispatchEvent(new Event('change', { bubbles: true })); return true;
  })()`);
  await wait(150);
  return done;
}
const drawn = (text) => run(`Array.from(document.querySelectorAll('svg')).some((s) => s.textContent.includes(${J(text)}))`);
const graphOf = async (id) => (await state()).graphs.find((g) => g.id === id);
const openGraph = async (id) => { await click(`.nav-item[data-view="graph"][data-id="${id}"]`); await wait(200); };
async function shot(name) {
  if (!process.env.UI_EVIDENCE) return;
  fs.mkdirSync(process.env.UI_EVIDENCE, { recursive: true });
  fs.writeFileSync(path.join(process.env.UI_EVIDENCE, name + '.png'), (await win.webContents.capturePage()).toPNG());
}

const MEDIAN_CHOICES = [['median-iqr', 'Median with interquartile range'], ['median-range', 'Median with range'], ['median-ci95', 'Median with 95% CI'], ['median', 'Median only']];
const MEAN_CHOICES = [['sem', 'Mean ± SEM'], ['sd', 'Mean ± SD'], ['ci95', 'Mean ± 95% CI'], ['none', 'Mean only']];
// Rows: time points; column groups: genotypes (three replicates each, too few for a 95% CI of a median).
const rowTitles = ['Baseline', 'Week 4'], groupNames = ['WT', 'KO'];
const data = { WT: [[110, 114, 112], [113, 117, 115]], KO: [[120, 124, 121], [131, 135, 133]] };
const cells = rowTitles.map((_, i) => groupNames.map((g) => data[g][i].slice()));
const rows = rowTitles.map((_, i) => groupNames.flatMap((g) => data[g][i].map(String)));
const A = [12, 3, 7, 21, 15, 9, 4, 18, 11], B = [30, 22, 41, 27, 35, 19, 44, 25, 33];
const fixture = { v: 27, counter: 9,
  tables: [{ id: 't1', type: 'grouped', name: 'Blood pressure', notes: '', columns: [], groupNames, nsub: 3, rowTitles, rows },
    { id: 't2', type: 'column', name: 'Pressure', columns: [{ name: 'Control', role: 'y' }, { name: 'Treated', role: 'y' }], rows: A.map((v, k) => [String(v), String(B[k])]) }],
  results: [],
  graphs: [{ id: 'g1', tableId: 't1', name: 'Blood pressure', spec: { chartType: 'grouped', cells, rowNames: rowTitles, colNames: groupNames, opts: { title: 'Blood pressure', yLabel: 'Pressure (mmHg)', errorType: 'sem' } } },
    { id: 'g2', tableId: 't2', name: 'Pressure bars', spec: { chartType: 'bar', groups: [{ name: 'Control', values: A }, { name: 'Treated', values: B }], opts: { yLabel: 'Pressure (mmHg)', showPoints: true } } }],
  assets: [], figures: [] };

app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 1320, height: 900, webPreferences: { contextIsolation: true, spellcheck: false, backgroundThrottling: false } });
  const errors = [];
  win.webContents.on('console-message', (details) => { if (details.level === 'error') errors.push(details.message); });
  await win.loadFile(path.join(root, 'index.html'));
  win.webContents.debugger.attach('1.3');
  ok('fixture loads', await run(`window.StatLab.loadStateJSON(${J(J(fixture))})`));

  // --- a column graph ---
  await openGraph('g2');
  ok('bar graph: Error bars lists the mean choices, Geometric mean only, then the four median choices, in that order',
    J(await errorChoices()) === J([...MEAN_CHOICES, ['geomean', 'Geometric mean only'], ...MEDIAN_CHOICES]));
  if (process.env.UI_EVIDENCE) {
    await click('[aria-label="Error bars and chart options"]'); await wait(200);
    await run(`(() => { const s = ${ERRORS}; if (s) s.size = s.options.length; })()`);   // show every choice in the capture
    await shot('error-bar-choices'); await run(`(() => { const s = ${ERRORS}; if (s) s.size = 0; })()`);
    await win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); await wait(150);
  }
  ok('choosing Median with interquartile range stores it', await choose(ERRORS, 'median-iqr') && (await graphOf('g2')).spec.opts.errorType === 'median-iqr');
  ok('the graph redraws with the key "median with IQR" in place of "mean ± SEM"', await run(`Array.from(document.querySelectorAll('svg'))
    .some((s) => s.textContent.includes('median with IQR') && !s.textContent.includes('mean ± SEM') && s.textContent.includes('Pressure (mmHg)'))`));
  await shot('bar-median-iqr');
  ok('switching the chart type to a dot plot keeps the median choice and its key',
    await choose(TYPES, 'dot') && (await graphOf('g2')).spec.chartType === 'dot' && await errorValue() === 'median-iqr' && await drawn('median with IQR'));
  await shot('dot-median-iqr');

  // --- a grouped graph ---
  await openGraph('g1');
  const grouped = await errorChoices();
  ok('grouped graph: Error bars lists the four median choices and not Geometric mean only',
    J(grouped) === J([...MEAN_CHOICES, ...MEDIAN_CHOICES]));
  ok('Median with 95% CI on cells of three: no CI, and the notice counts the four bars',
    await choose(ERRORS, 'median-ci95') && (await graphOf('g1')).spec.opts.errorType === 'median-ci95' &&
    await drawn('Median 95% CI needs 6 or more values — not drawn for 4 bars') && await drawn('median with 95% CI'));
  ok('Median with range is stored and keyed', await choose(ERRORS, 'median-range') && (await graphOf('g1')).spec.opts.errorType === 'median-range' &&
    await drawn('median with range') && !(await drawn('needs 6 or more values')));
  ok('the grouped line graph keeps it', await choose(TYPES, 'grouped-line') && (await graphOf('g1')).spec.chartType === 'grouped-line' &&
    await errorValue() === 'median-range' && await drawn('median with range'));

  // --- save and reopen ---
  const s = await state();
  ok('the project is saved at version 30', s.v === 30);
  await run(`window.StatLab.loadStateJSON(${J(J(s))})`);
  const reopened = await state();
  ok('the median choices survive save and reopen', J(reopened.graphs.map((g) => [g.id, g.spec.chartType, g.spec.opts.errorType])) ===
    J([['g1', 'grouped-line', 'median-range'], ['g2', 'dot', 'median-iqr']]));
  await openGraph('g2');
  ok('the reopened graph shows its choice in the control and its key', await errorValue() === 'median-iqr' && await drawn('median with IQR'));

  ok('no renderer errors', errors.length === 0);
  if (failed.length) { console.log(`\n${failed.length} median error bar UI checks FAILED:\n` + failed.map((n) => '  ' + n).join('\n')); finish(1); return; }
  console.log(`\n${pass} median error bar UI checks passed`);
  finish(0);
}).catch((error) => { console.error(error); finish(1); });
function finish(code) {
  if (win && !win.isDestroyed()) win.destroy();
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}
