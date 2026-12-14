require('./support/headless');
// An analysis goes on being about the columns it was run on (results[].cols, project version 22).
// Its spec names columns by their place among the columns that hold data: the two of a two-group
// test, a control group, chosen comparisons. Before, deleting, emptying or filling a column to
// the left moved those places, and the analysis was then of other columns under its old name.
// Now each result records the columns themselves and its places follow them; a column that is
// gone or empty makes the analysis say so. Real renderer, isolated profile.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const T = require('../js/stats-tests.js');
const J = JSON.stringify;
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'analysis-columns-'));
app.setPath('userData', temp); app.setPath('sessionData', temp);
app.on('window-all-closed', () => {});
let win, pass = 0;
const run = (s) => win.webContents.executeJavaScript(s, true);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (name, ok) => { assert.ok(ok, name); console.log('PASS', name); pass++; };
const near = (a, b) => Number.isFinite(a) && Math.abs(a - b) <= 1e-12 * (1 + Math.abs(b));
async function until(test, name) {
  const end = Date.now() + 10000;
  while (!await run(test)) { if (Date.now() > end) throw Error('Timed out: ' + name); await pause(20); }
}
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const frames = () => run('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
const mouse = (type, p, extra = {}) => win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount: 1, ...extra });
const centre = (selector) => run(`(() => { const e = document.querySelector(${J(selector)}); if (!e) throw Error('Missing ' + ${J(selector)}); e.scrollIntoView({ block: 'center', inline: 'nearest' }); const r = e.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
async function click(selector, extra = {}) { const p = await centre(selector); await mouse('mouseMoved', p, { button: 'none' }); await mouse('mousePressed', p, extra); await mouse('mouseReleased', p, extra); await frames(); }
async function key(k, code) { for (const type of ['keyDown', 'keyUp']) await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type, key: k, windowsVirtualKeyCode: code }); await frames(); }
const CELL = (r, c) => `td.dcell[data-r="${r}"][data-c="${c}"]`;
const DATA_ROW = (id) => `.nav-item[data-view="data"][data-id="${id}"]`;
// Paste text at a cell of the open table, as the clipboard does.
async function paste(r, c, text) {
  await click(CELL(r, c));
  await run(`(() => { const transfer = new DataTransfer(); transfer.setData('text/plain', ${J(text)});
    document.querySelector('.sheet-wrap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })); })()`);
  await frames();
}
// Empty a whole column of the open table: select its cells and press Delete.
async function emptyColumn(c, rows) { await click(CELL(0, c)); await click(CELL(rows - 1, c), { modifiers: 8 }); await key('Delete', 46); }
// Delete a column of the open table from its heading's menu.
async function deleteColumn(name) {
  await run(`(() => { window.confirm = () => true; Array.from(document.querySelectorAll('input.colname')).find((x) => x.value === ${J(name)}).id = 'column-to-delete'; })()`);
  await click('#column-to-delete', { button: 'right' });
  await until(`!!document.querySelector('#ctx-menu')`, 'the column menu');
  await run(`Array.from(document.querySelectorAll('#ctx-menu > .ctx-item')).find((n) => n.textContent.includes('Delete column')).click()`);
  await until(`!window.StatLabApp.tables.some((t) => t.columns.some((c) => c.name === ${J(name)}))`, name + ' is deleted');
}
const resultText = (id) => run(`window.StatLabApp.results.find((r) => r.id === ${J(id)}).html.textContent`);

// ---- a project saved before columns were recorded: places only ----
const V = { A: [10, 12, 11, 9, 13, 11], B: [12, 13, 11, 14, 12, 13], C: [20, 22, 19, 23, 21, 24], D: [15, 17, 14, 18, 16, 19] };
const BEFORE = [10, 12, 11, 9, 13], AFTER = [14, 15, 15, 12, 18];
// Graphs saved as unavailable are rebuilt from their analyses when the project opens (the before–after graph keeps that type).
const rebuilt = (id, tableId, resultId) => ({ id, tableId, name: id, resultId, spec: { chartType: resultId === 'r6' ? 'paired' : 'bar', groups: [], opts: {}, unavailable: 'to be rebuilt' } });
const SPECS = {
  r1: { kind: 'unpaired-t', alternative: 'two-sided', welch: true, pair: [1, 2] },
  r2: { kind: 'mannwhitney', alternative: 'two-sided', pair: [2, 3] },
  r3: { kind: 'anova', posthoc: 'dunnett', control: 2 },
  r4: { kind: 'anova', posthoc: 'custom', correction: 'sidak', pairs: [[0, 3], [1, 2]] },
  r5: { kind: 'kruskal', posthoc: 'holm-sidak', family: 'control', control: 2 },
  r6: { kind: 'paired-t', alternative: 'two-sided' },
  r7: { kind: 'anova', posthoc: 'tukey' },
  r8: { kind: 'anova', posthoc: 'lsd' },
};
const NAMES = { r1: 't test: B vs C', r2: 'Mann-Whitney: C vs D', r3: 'One-way ANOVA', r4: 'One-way ANOVA · selected pairs', r5: 'Kruskal-Wallis', r6: 'Paired t: Before vs After', r7: 'One-way ANOVA (2)', r8: 'One-way ANOVA (4)' };
const fixture = { v: 21, counter: 50,
  tables: [
    { id: 't', type: 'column', name: 'Doses', columns: ['Z', 'A', 'B', 'C', 'D'].map((name) => ({ name })), rows: V.A.map((_, i) => ['', V.A[i], V.B[i], V.C[i], V.D[i]].map(String)) },
    { id: 't2', type: 'column', name: 'Pressure', columns: [{ name: 'Before' }, { name: 'After' }], rows: BEFORE.map((_, i) => [String(BEFORE[i]), String(AFTER[i])]) }],
  results: Object.keys(SPECS).map((id) => ({ id, name: NAMES[id], tableId: id === 'r6' ? 't2' : 't', kind: SPECS[id].kind, spec: SPECS[id], graphId: 'g' + id.slice(1) })),
  graphs: Object.keys(SPECS).map((id) => rebuilt('g' + id.slice(1), id === 'r6' ? 't2' : 't', id)),
  // A figure record with three of the graphs: Tukey, uncorrected (Fisher's LSD) and chosen pairs with Šídák.
  figures: [{ id: 'f', name: 'Figure 1', widthPreset: '2col', layoutMode: 'free', layoutScale: 1, groups: [], labelOrder: ['p1', 'p2', 'p3'],
    panels: [['p1', 'g7', 36], ['p2', 'g8', 216], ['p3', 'g4', 396]].map(([pid, graphId, x]) => ({ id: pid, kind: 'graph', graphId, widthPt: 170, heightPt: 150, placementPt: { x, y: 36 } })) }],
  active: { view: 'data', id: 't' } };
const of = (s, id) => s.results.find((r) => r.id === id);
const graph = (s, id) => s.graphs.find((g) => g.id === id);
const brackets = (s, id) => (graph(s, id).spec.opts.sig || []).map((b) => b.name);
const ids = (s, tableId) => Object.fromEntries(s.tables.find((t) => t.id === tableId).columns.map((c) => [c.name, c.id || null]));
const watchdog = setTimeout(() => { console.error('Analysis columns watchdog'); app.exit(1); }, 240000);

app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: { contextIsolation: true, spellcheck: false, backgroundThrottling: false } });
  const errors = []; win.webContents.on('console-message', (d) => { if (d.level === 'error') errors.push(d.message); });
  await win.loadFile(path.join(__dirname, '..', 'index.html')); win.webContents.debugger.attach('1.3');
  win.setContentSize(1440, 1000); await until('innerWidth===1440', 'viewport');
  check('a project saved before columns were recorded loads', await run(`window.StatLab.loadStateJSON(${J(J(fixture))})`));
  let s = await state();
  const id = ids(s, 't');
  const P = { tBC: T.unpairedT(V.B, V.C, true).p, mwCD: T.mannWhitney(V.C, V.D).p };

  // ---- on opening, each result records the columns its places mean; nothing it computes changes ----
  check('each result takes the columns its places mean now, by an id given to those columns only',
    J(of(s, 'r1').cols) === J({ pair: [id.B, id.C] }) && J(of(s, 'r2').cols) === J({ pair: [id.C, id.D] }) && J(of(s, 'r3').cols) === J({ control: id.C }) &&
    J(of(s, 'r4').cols) === J({ pairs: [[id.A, id.D], [id.B, id.C]] }) && J(of(s, 'r5').cols) === J({ control: id.C }) &&
    [id.A, id.B, id.C, id.D].every((x) => typeof x === 'string' && x) && new Set([id.A, id.B, id.C, id.D]).size === 4 && id.Z === null);
  check('an analysis that names no column has no record, and a test of a two-column table records its two columns without gaining a pair',
    !('cols' in of(s, 'r7')) && J(of(s, 'r6').cols) === J({ pair: [ids(s, 't2').Before, ids(s, 't2').After] }) && !('pair' in of(s, 'r6').spec));
  check('every spec is as it was saved', Object.keys(SPECS).every((k) => J(of(s, k).spec) === J(SPECS[k])) && s.v === 30);
  check('and computes what it did: B vs C, C vs D, Dunnett against C, the two chosen comparisons',
    J(brackets(s, 'g1')) === J(['B vs C']) && near(graph(s, 'g1').spec.opts.sig[0].p, P.tBC) && J(brackets(s, 'g2')) === J(['C vs D']) && near(graph(s, 'g2').spec.opts.sig[0].p, P.mwCD) &&
    brackets(s, 'g3').length === 3 && brackets(s, 'g3').every((n) => n.split(' vs ').includes('C')) && J(brackets(s, 'g4').slice().sort()) === J(['A vs D', 'B vs C']) &&
    brackets(s, 'g5').length === 3 && brackets(s, 'g5').every((n) => n.split(' vs ').includes('C')) && graph(s, 'g6').spec.chartType === 'paired');
  const dunnettP = J(graph(s, 'g3').spec.opts.sig.map((b) => [b.name, b.p])), chosenP = J(graph(s, 'g4').spec.opts.sig.map((b) => [b.name, b.p]));

  // ---- an empty column to the left gets its first value: every place moves by one ----
  await click(DATA_ROW('t'));
  await paste(0, 0, '5');
  await until(`window.StatLabApp.tables[0].rows[0][0] === '5'`, 'Z gets a value');
  s = await state();
  check('when an empty column before them gets data, the tests are still of B vs C and C vs D, at their new places',
    J(of(s, 'r1').spec.pair) === J([2, 3]) && J(brackets(s, 'g1')) === J(['B vs C']) && near(graph(s, 'g1').spec.opts.sig[0].p, P.tBC) &&
    J(of(s, 'r2').spec.pair) === J([3, 4]) && J(brackets(s, 'g2')) === J(['C vs D']) && near(graph(s, 'g2').spec.opts.sig[0].p, P.mwCD) &&
    graph(s, 'g1').spec.groups.map((g) => g.name).join() === 'Z,A,B,C,D');
  check('the control is still C, and the chosen comparisons are still A vs D and B vs C', of(s, 'r3').spec.control === 3 && of(s, 'r5').spec.control === 3 &&
    brackets(s, 'g3').length === 4 && brackets(s, 'g3').every((n) => n.split(' vs ').includes('C')) && (await resultText('r3')).includes('Dunnett vs C') &&
    J(of(s, 'r4').spec.pairs) === J([[1, 4], [2, 3]]) && J(brackets(s, 'g4').slice().sort()) === J(['A vs D', 'B vs C']));
  check('the records themselves do not change', J(of(s, 'r1').cols) === J({ pair: [id.B, id.C] }) && J(of(s, 'r4').cols) === J({ pairs: [[id.A, id.D], [id.B, id.C]] }) && J(ids(s, 't')) === J(id));
  await click(CELL(0, 0)); await key('Delete', 46);
  await until(`window.StatLabApp.tables[0].rows[0][0] === ''`, 'Z is emptied again');
  s = await state();
  check('emptying that column again puts every place back, with the same P values as at the start',
    J(of(s, 'r1').spec) === J(SPECS.r1) && J(of(s, 'r2').spec) === J(SPECS.r2) && J(of(s, 'r3').spec) === J(SPECS.r3) && J(of(s, 'r4').spec) === J(SPECS.r4) &&
    J(graph(s, 'g3').spec.opts.sig.map((b) => [b.name, b.p])) === dunnettP && J(graph(s, 'g4').spec.opts.sig.map((b) => [b.name, b.p])) === chosenP);

  // ---- transposed, and transposed back ----
  const transpose = async () => { await run(`Array.from(document.querySelectorAll('#content button')).find((b) => b.textContent.includes('Transpose')).click()`); await frames(); };
  await transpose();
  s = await state();
  check('a transposed table has other columns: the test is unavailable, not a test of two of the new columns',
    !s.tables[0].columns.some((c) => c.name === 'B') && J(of(s, 'r1').spec.pair) === J([-1, -1]) && typeof graph(s, 'g1').spec.unavailable === 'string');
  await transpose();
  s = await state();
  check('transposed back, the columns have their ids again and every analysis is as it was',
    J(ids(s, 't')) === J(id) && J(of(s, 'r1').spec) === J(SPECS.r1) && near(graph(s, 'g1').spec.opts.sig[0].p, P.tBC) && J(of(s, 'r3').spec) === J(SPECS.r3) &&
    J(graph(s, 'g3').spec.opts.sig.map((b) => [b.name, b.p])) === dunnettP && J(of(s, 'r4').spec) === J(SPECS.r4) && J(graph(s, 'g4').spec.opts.sig.map((b) => [b.name, b.p])) === chosenP);

  // ---- a tested column is renamed, and renamed back ----
  const rename = async (from, to) => {
    await run(`(() => { const x = Array.from(document.querySelectorAll('input.colname')).find((n) => n.value === ${J(from)}); x.dispatchEvent(new Event('focus')); x.value = ${J(to)};
      x.dispatchEvent(new Event('input', { bubbles: true })); x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await frames();
  };
  await rename('B', 'Beta');
  s = await state();
  check('a renamed column is the same column: the bracket and the result show the new name, with the same P value, and the result keeps its title',
    J(brackets(s, 'g1')) === J(['Beta vs C']) && near(graph(s, 'g1').spec.opts.sig[0].p, P.tBC) && (await resultText('r1')).includes('Beta vs C') && of(s, 'r1').name === 't test: B vs C' &&
    J(of(s, 'r1').cols) === J({ pair: [id.B, id.C] }) && ids(s, 't').Beta === id.B);
  await rename('Beta', 'B');
  s = await state();
  check('fixture: renamed back', J(brackets(s, 'g1')) === J(['B vs C']) && J(ids(s, 't')) === J(id));

  // ---- a column to the left is deleted (the reported case) ----
  await deleteColumn('A');
  s = await state();
  check('deleting a column before the tested pair leaves the t test on B vs C, with the same P value (it used to become C vs D under its old name)',
    J(of(s, 'r1').spec.pair) === J([0, 1]) && J(brackets(s, 'g1')) === J(['B vs C']) && near(graph(s, 'g1').spec.opts.sig[0].p, P.tBC) && of(s, 'r1').name === 't test: B vs C' &&
    (await resultText('r1')).includes('B vs C') && !graph(s, 'g1').spec.unavailable);
  check('Mann-Whitney is still C vs D, and Dunnett and Dunn still compare against C', J(of(s, 'r2').spec.pair) === J([1, 2]) && near(graph(s, 'g2').spec.opts.sig[0].p, P.mwCD) &&
    of(s, 'r3').spec.control === 1 && of(s, 'r5').spec.control === 1 && J(brackets(s, 'g3').slice().sort()) === J(['B vs C', 'D vs C'].sort()) && (await resultText('r3')).includes('Dunnett vs C'));
  check('the chosen comparison with the deleted column is left out, and the other stays B vs C',
    J(of(s, 'r4').spec.pairs) === J([[0, 1]]) && J(brackets(s, 'g4')) === J(['B vs C']) && !(await resultText('r4')).includes('A vs D') && J(of(s, 'r4').cols) === J({ pairs: [[id.A, id.D], [id.B, id.C]] }));

  // ---- a tested column loses its data, then gets data again ----
  await emptyColumn(3, 6);
  await until(`window.StatLabApp.tables[0].rows.every((r) => r[3] === '')`, 'D is emptied');
  s = await state();
  check('a test whose column has no data left says that its columns are no longer both in the table, and its graph is not drawn',
    J(of(s, 'r2').spec.pair) === J([-1, -1]) && (await resultText('r2')).includes('The two columns chosen for this test are no longer both in the table') &&
    typeof graph(s, 'g2').spec.unavailable === 'string' && J(brackets(s, 'g2')) === J([]) && J(of(s, 'r1').spec.pair) === J([0, 1]) && near(graph(s, 'g1').spec.opts.sig[0].p, P.tBC));
  const D2 = [25, 27, 24, 28, 26, 29];
  await paste(0, 3, D2.join('\n'));
  await until(`window.StatLabApp.tables[0].rows[5][3] === '29'`, 'D gets data again');
  s = await state();
  check('when the column has data again the test is back, of the same two columns', J(of(s, 'r2').spec.pair) === J([1, 2]) && J(brackets(s, 'g2')) === J(['C vs D']) &&
    near(graph(s, 'g2').spec.opts.sig[0].p, T.mannWhitney(V.C, D2).p) && !graph(s, 'g2').spec.unavailable);

  // ---- a tested column is deleted ----
  await deleteColumn('C');
  s = await state();
  check('deleting one of its two columns makes the t test unavailable, not a test of other columns',
    J(of(s, 'r1').spec.pair) === J([-1, -1]) && (await resultText('r1')).includes('the two columns chosen for this test are no longer both in the table') &&
    typeof graph(s, 'g1').spec.unavailable === 'string' && J(of(s, 'r2').spec.pair) === J([-1, -1]));
  check('deleting the control group makes Dunnett and Dunn say that the control group has no data, not compare against another column',
    of(s, 'r3').spec.control === -1 && (await resultText('r3')).includes('the control group of this analysis has no data') && typeof graph(s, 'g3').spec.unavailable === 'string' &&
    of(s, 'r5').spec.control === -1 && (await resultText('r5')).includes('the control group of this analysis has no data') && typeof graph(s, 'g5').spec.unavailable === 'string');
  check('with no chosen comparison left, the analysis says so instead of comparing every pair',
    J(of(s, 'r4').spec.pairs) === J([[-1, -1]]) && (await resultText('r4')).includes('the comparisons chosen for this analysis are no longer in the table') &&
    typeof graph(s, 'g4').spec.unavailable === 'string' && J(brackets(s, 'g4')) === J([]));
  check('an analysis that names no column goes on with the columns that are left', !graph(s, 'g7').spec.unavailable && J(brackets(s, 'g7')) === J(['B vs D']));

  // ---- a new analysis records its columns at once ----
  await run(`Array.from(document.querySelectorAll('.view-actions button')).find((b) => b.textContent.includes('Analyze')).click()`);
  await until(`!document.querySelector('#modal-analyze').hidden`, 'the Analyze dialog');
  await click('.test-opt[data-kind="mannwhitney"]');
  const nBefore = s.results.length;
  await click('#analyze-go');
  await until(`window.StatLabApp.results.length === ${nBefore + 1}`, 'Mann-Whitney on the two columns left');
  s = await state();
  const fresh = s.results[s.results.length - 1];
  check('a test run now records its two columns, reusing the ids they have (and a deleted column’s id is given to no other column)',
    fresh.name === 'Mann-Whitney: B vs D' && J(fresh.cols) === J({ pair: [id.B, id.D] }) && !('pair' in fresh.spec) && J(ids(s, 't')) === J({ Z: null, B: id.B, D: id.D }));

  // ---- a column that gets its first id: never the id of a deleted column, which results still record ----
  await click(DATA_ROW('t'));
  await paste(0, 0, [30, 31, 29, 32, 30, 33].join('\n'));
  await until(`window.StatLabApp.tables[0].rows[5][0] === '33'`, 'Z gets data');
  await run(`Array.from(document.querySelectorAll('.view-actions button')).find((b) => b.textContent.includes('Analyze')).click()`);
  await until(`!document.querySelector('#modal-analyze').hidden`, 'the Analyze dialog again');
  await click('.test-opt[data-kind="unpaired-t"]');
  await run(`(() => { [['#analyze-pair-a', 0], ['#analyze-pair-b', 1]].forEach(([q, v]) => { const x = document.querySelector(q); x.value = String(v); x.dispatchEvent(new Event('change', { bubbles: true })); }); })()`);
  await click('#analyze-go');
  await until(`window.StatLabApp.results.length === ${nBefore + 2}`, 't test of Z vs B');
  s = await state();
  const zTest = s.results[s.results.length - 1], zId = ids(s, 't').Z;
  check('a column that gets an id now gets one that no result records: the tests of the deleted columns stay unavailable',
    zTest.name === 't test: Z vs B' && J(zTest.cols) === J({ pair: [zId, id.B] }) && typeof zId === 'string' && ![id.A, id.B, id.C, id.D].includes(zId) &&
    J(of(s, 'r1').spec.pair) === J([-1, -1]) && of(s, 'r3').spec.control === -1 && J(of(s, 'r4').spec.pairs) === J([[-1, -1]]) && fresh.name === 'Mann-Whitney: B vs D' && J(of(s, fresh.id).spec.pair) === J([1, 2]));

  // ---- a test of a two-column table, when the table grows and its first column is deleted ----
  await click(DATA_ROW('t2'));
  await paste(0, 0, BEFORE.map((v, i) => [v, AFTER[i], v + 30].join('\t')).join('\n'));
  await until(`window.StatLabApp.tables[1].columns.length === 3 && window.StatLabApp.tables[1].rows[4][2] === '43'`, 'a third column with data');
  s = await state();
  check('a paired t test run on two columns stays as it is when a third column is added',
    !('pair' in of(s, 'r6').spec) && graph(s, 'g6').spec.chartType === 'paired' && (await resultText('r6')).includes('Before vs After') && !graph(s, 'g6').spec.unavailable);
  await deleteColumn('Before');
  s = await state();
  check('deleting one of its two columns makes it unavailable (it used to become a test of the two columns left, under its old name)',
    J(of(s, 'r6').spec.pair) === J([-1, -1]) && (await resultText('r6')).includes('The two columns chosen for this test are no longer both in the table') && typeof graph(s, 'g6').spec.unavailable === 'string');

  // ---- saved with the project ----
  const saved = await run('window.StatLab.getStateJSON()');
  check('the records and the column ids are saved and come back unchanged', JSON.parse(saved).v === 30 && await run(`window.StatLab.loadStateJSON(${J(saved)})`) && await run('window.StatLab.getStateJSON()') === saved);

  check('no page errors', errors.length === 0);
  console.log(pass + ' analysis column checks passed');
  clearTimeout(watchdog); fs.rmSync(temp, { recursive: true, force: true }); app.exit(0);
}).catch((error) => { console.error(error && error.stack || error); app.exit(1); });
