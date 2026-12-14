// ANOVA-family options in the real renderer: every choice must reach the stored
// spec, the calculation, the result card and the linked graph, and survive reopening.
// Run with: npm run test:ui
require('./support/headless'); // keep Electron test windows off the screen
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const D = require('../js/data.js');
const T = require('../js/stats-tests.js');

const root = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-anova-'));
app.setPath('userData', temp);
app.setPath('sessionData', temp);

let win, pass = 0;
const run = (code) => win.webContents.executeJavaScript(code, true);
function ok(name, condition) {
  assert.ok(condition, name);
  console.log('PASS', name);
  pass++;
}
const close = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1e-12, Math.abs(b));
async function state() { return JSON.parse(await run('window.StatLab.getStateJSON()')); }
async function load(json) { assert.ok(await run(`window.StatLab.loadStateJSON(${JSON.stringify(JSON.stringify(json))})`)); }
function makeTable(type, names, rows) {
  const table = new D.DataTable(type);
  table.setColumns(names);
  table.rows = rows.map((row) => row.map((v) => v == null ? '' : String(v)));
  table.ensureRows(rows.length + 2);
  return table;
}
async function fixture(type, names, rows) {
  const table = makeTable(type, names, rows);
  await load({ tables: [table], results: [], graphs: [], counter: 1, active: { view: 'data', id: table.id } });
}
async function openAnalysis(name) {
  await run(`document.querySelector('#nav-tables .nav-item[data-view="data"]').click();
    Array.from(document.querySelectorAll('.view-actions button')).find((button) => button.textContent.includes('Analyze')).click()`);
  await run(`(() => {
    const card = Array.from(document.querySelectorAll('.test-opt')).find((item) => item.querySelector('.t-name').textContent.startsWith(${JSON.stringify(name)}));
    if (!card) throw new Error('Test option not found: ' + ${JSON.stringify(name)});
    card.click();
  })()`);
}
async function choose(selector, value) {
  await run(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    if (!input) throw new Error('No control ' + ${JSON.stringify(selector)});
    if (!Array.from(input.options).some((o) => o.value === ${JSON.stringify(String(value))})) throw new Error(${JSON.stringify(selector)} + ' has no option ' + ${JSON.stringify(String(value))});
    input.value = ${JSON.stringify(String(value))};
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
}
const options = (selector) => run(`Array.from(document.querySelectorAll(${JSON.stringify(selector + ' option')})).map((o) => o.value)`);
const go = () => run(`document.querySelector('#analyze-go').click()`);
// Rows of the first post-hoc table of the open result card, as arrays of cell text.
const tableRows = (selector) => run(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).map((row) => Array.from(row.children).map((cell) => cell.textContent))`);
const cardText = () => run(`document.querySelector('.result-card').textContent`);
const pNumber = (text) => text.startsWith('<') ? 0 : parseFloat(text);
// UI_EVIDENCE=<dir>: at each capture() checkpoint write a PNG of the window and a JSON sidecar (the
// visible notes), for before/after screenshots: run this file on the old tree for the "before" set.
// `show` scrolls a selector (or 'twoway', the two-way comparisons table) into view first.
async function capture(name, show) {
  const dir = process.env.UI_EVIDENCE;
  if (!dir) return;
  if (show) await run(`(() => { const t = ${show === 'twoway' ? "Array.from(document.querySelectorAll('.result-card table.stats')).find((x) => x.tHead && x.tHead.rows[0].cells[0].textContent === 'Within')" : `document.querySelector(${JSON.stringify(show)})`}; if (t) t.scrollIntoView({ block: 'center' }); })()`);
  await run('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
  await new Promise((r) => setTimeout(r, 250));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name + '.png'), (await win.webContents.capturePage()).toPNG());
  fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify(await run(`({ width: innerWidth, height: innerHeight,
    notes: Array.from(document.querySelectorAll('.note')).filter((n) => n.offsetParent).map((n) => n.textContent) })`), null, 1));
}

const A = [22, 24, 21, 25, 23, 26], B = [30, 28, 31, 27, 29], Cc = [26, 25, 27, 24, 28, 30, 31], Dd = [35, 31, 38, 29];
const names = ['Ctl', 'Low', 'Mid', 'High'];
const cols = [A, B, Cc, Dd];
const colRows = Array.from({ length: 7 }, (_, r) => cols.map((c) => c[r]));
const groups = cols.map((values, i) => ({ name: names[i], values }));
const RM = [[10, 12, 15, 14], [8, 9, 13, 15], [11, 11, 14, 13], [9, 13, 12, 17], [12, 14, 18, 16], [7, 10, 11, 15]];

app.whenReady().then(async () => {
  win = new BrowserWindow({
    show: false, width: 1320, height: 900,
    webPreferences: { contextIsolation: true, spellcheck: false, backgroundThrottling: false },
  });
  const pageErrors = [];
  win.webContents.on('console-message', (details) => { if (details.level === 'error') pageErrors.push(details.message); });
  await win.loadFile(path.join(root, 'index.html'));

  // ---- the option inventory ----
  await fixture('column', names, colRows);
  await openAnalysis('One-way ANOVA');
  ok('one-way ANOVA offers every comparison family', JSON.stringify(await options('#analyze-family')) === JSON.stringify(['all', 'control', 'custom', 'trend', 'none']));
  // M4: a new ordinary ANOVA lists the pooled-SD methods only; the unequal-SD ones are under Welch's ANOVA.
  ok('every-pair methods of a new ordinary ANOVA (pooled-SD methods only)', JSON.stringify(await options('#analyze-method')) === JSON.stringify(['tukey', 'holm-sidak', 'holm', 'bonferroni', 'sidak', 'snk', 'lsd', 'fdr-bh', 'fdr-bky', 'fdr-by']));
  await choose('#analyze-family', 'control');
  ok('control methods of a new ordinary ANOVA start with Dunnett and offer no range methods (pooled-SD methods only)', JSON.stringify(await options('#analyze-method')) === JSON.stringify(['dunnett', 'holm-sidak', 'holm', 'bonferroni', 'sidak', 'lsd', 'fdr-bh', 'fdr-bky', 'fdr-by']));
  ok('control family asks for the control group', JSON.stringify(await options('#analyze-control')) === JSON.stringify(['0', '1', '2', '3']));
  await choose('#analyze-family', 'trend');
  ok('trend and none need no method', !(await run(`!!document.querySelector('#analyze-method')`)));
  ok('ANOVA options still offer no one-tailed control', await run(`!document.querySelector('#analyze-alternative')`));

  // ---- default spec is the one older versions stored ----
  await openAnalysis('One-way ANOVA');
  await go();
  let s = await state();
  ok('default one-way spec is unchanged', JSON.stringify(s.results[0].spec) === JSON.stringify({ kind: 'anova', posthoc: 'tukey' }));
  const av = T.oneWayANOVA(groups);
  let text = await cardText();
  ok('ANOVA card reports Brown–Forsythe ANOVA and both variance tests', text.includes('Brown–Forsythe F') && text.includes('Equal-variance tests') && text.includes('Bartlett'));
  let rows = await tableRows('.result-card table.posthoc tbody tr');
  ok('Tukey table keeps its columns', JSON.stringify(await tableRows('.result-card table.posthoc thead tr')) === JSON.stringify([['Comparison', 'Mean diff', '95% CI', 'q', 'P', '']]) && rows.length === 6);
  await openAnalysis('One-way ANOVA');
  ok('re-running the default opens the existing result', (await run(`document.querySelector('#analyze-go').textContent`)).includes('Open existing'));

  // ---- each method computes what it names ----
  // `welch`: the method is offered under Welch's ANOVA only (M4); it computes the same comparisons.
  const expectAll = async (method, check, welch) => {
    await fixture('column', names, colRows);
    await openAnalysis('One-way ANOVA');
    if (welch) await choose('#analyze-equal-sd', 'welch');
    await choose('#analyze-method', method);
    await go();
    const st = await state();
    ok(method + ' is stored in the spec', st.results[0].spec.posthoc === method && st.results[0].spec.family === undefined);
    const expected = T.posthoc(av, method).comparisons;
    const sig = st.graphs[0].spec.opts.sig;
    ok(method + ' reaches the linked graph', sig.length === 6 && sig.every((b, i) => close(b.p, expected[i].p) && b.sig === expected[i].sig));
    if (check) await check(expected, st);
  };
  await expectAll('games-howell', async (expected) => {
    const head = await tableRows('.result-card table.posthoc thead tr');
    ok('Games-Howell shows a CI, q and per-pair df', JSON.stringify(head[0]) === JSON.stringify(['Comparison', 'Mean diff', '95% CI', 'q', 'df', 'P (adj)', '']));
    ok('Games-Howell differs from Tukey', Math.abs(expected[0].p - T.posthoc(av, 'tukey').comparisons[0].p) > 1e-6);
  }, true);
  await expectAll('dunnett-t3', null, true);
  await expectAll('tamhane-t2', null, true);
  await expectAll('snk', async () => ok('Newman-Keuls explains itself', (await cardText()).includes('Newman-Keuls is more powerful')));
  await expectAll('lsd', async () => ok('LSD is labelled uncorrected', (await tableRows('.result-card table.posthoc thead tr'))[0].includes('P (uncorrected)')));
  await expectAll('fdr-bky', async () => ok('FDR reports q values', (await tableRows('.result-card table.posthoc thead tr'))[0].includes('q (FDR)') && (await cardText()).includes('false discovery rate')));
  await expectAll('sidak');

  // ---- each vs control ----
  await fixture('column', names, colRows);
  await openAnalysis('One-way ANOVA');
  await choose('#analyze-family', 'control');
  await choose('#analyze-control', 1);
  await go();
  s = await state();
  ok('Dunnett keeps its stored shape', JSON.stringify(s.results[0].spec) === JSON.stringify({ kind: 'anova', posthoc: 'dunnett', control: 1 }));
  let expected = T.posthoc(av, 'dunnett', { control: 1 }).comparisons;
  rows = await tableRows('.result-card table.posthoc tbody tr');
  ok('Dunnett compares each group with the chosen control', rows.length === 3 && rows.every((r) => r[0].endsWith('vs Low')) && (await cardText()).includes('Dunnett vs Low'));
  ok('Dunnett with unequal n reaches the graph', s.graphs[0].spec.opts.sig.every((b, i) => close(b.p, expected[i].p)));
  ok('Dunnett now shows simultaneous intervals', (await tableRows('.result-card table.posthoc thead tr'))[0].includes('95% CI'));

  await fixture('column', names, colRows);
  await openAnalysis('One-way ANOVA');
  await choose('#analyze-family', 'control');
  await choose('#analyze-method', 'bonferroni');
  await choose('#analyze-control', 3);
  await go();
  s = await state();
  ok('control family with another method is stored', JSON.stringify(s.results[0].spec) === JSON.stringify({ kind: 'anova', posthoc: 'bonferroni', control: 3, family: 'control' }));
  expected = T.posthoc(av, 'bonferroni', { family: 'control', control: 3 }).comparisons;
  ok('control-family Bonferroni adjusts over k − 1 comparisons', s.graphs[0].spec.opts.sig.length === 3 && s.graphs[0].spec.opts.sig.every((b, i) => close(b.p, expected[i].p)));
  ok('its result names the control', (await cardText()).includes('each vs High (Bonferroni)') && s.results[0].name !== undefined);

  // ---- selected pairs ----
  await fixture('column', names, colRows);
  await openAnalysis('One-way ANOVA');
  await choose('#analyze-family', 'custom');
  ok('selected pairs default to Šídák, as before', (await run(`document.querySelector('#analyze-method').value`)) === 'sidak');
  await choose('#analyze-method', 'fdr-bh');
  await run(`(() => { const boxes = document.querySelectorAll('#analyze-opts input[type=checkbox]'); boxes[0].click(); boxes[5].click(); })()`);
  await go();
  s = await state();
  ok('selected pairs keep the stored custom shape', JSON.stringify(s.results[0].spec) === JSON.stringify({ kind: 'anova', pairs: [[0, 1], [2, 3]], posthoc: 'custom', correction: 'fdr-bh' }));
  expected = T.posthoc(av, 'custom', { pairs: [[0, 1], [2, 3]], correction: 'fdr-bh' }).comparisons;
  ok('selected pairs are adjusted over the selection only', s.graphs[0].spec.opts.sig.length === 2 && s.graphs[0].spec.opts.sig.every((b, i) => close(b.p, expected[i].p)));

  // ---- trend and none ----
  await fixture('column', names, colRows);
  await openAnalysis('One-way ANOVA');
  await choose('#analyze-family', 'trend');
  await go();
  s = await state();
  const tr = T.linearTrend(av);
  text = await cardText();
  ok('linear trend is stored and reported', s.results[0].spec.posthoc === 'trend' && text.includes('Test for linear trend') && text.includes(`F(1, ${tr.df2})`) && text.includes('Departure from a straight line'));
  ok('linear trend draws no pairwise brackets', s.graphs[0].spec.opts.sig.length === 0 && !(await run(`!!document.querySelector('.result-card table.posthoc')`)));
  await fixture('column', names, colRows);
  await openAnalysis('One-way ANOVA');
  await choose('#analyze-family', 'none');
  await go();
  s = await state();
  ok('no multiple comparisons', s.results[0].spec.posthoc === 'off' && s.graphs[0].spec.opts.sig.length === 0 && !(await cardText()).includes('Post-hoc'));

  // ---- Kruskal-Wallis / Dunn ----
  const kw = T.kruskalWallis(groups);
  await fixture('column', names, colRows);
  await openAnalysis('Kruskal-Wallis');
  ok('Dunn families and methods', JSON.stringify(await options('#analyze-family')) === JSON.stringify(['all', 'control', 'custom', 'none'])
    && JSON.stringify(await options('#analyze-method')) === JSON.stringify(['holm-sidak', 'holm', 'bonferroni', 'sidak', 'none', 'fdr-bh', 'fdr-bky', 'fdr-by']));
  await go();
  s = await state();
  ok('default Kruskal-Wallis spec is unchanged', JSON.stringify(s.results[0].spec) === JSON.stringify({ kind: 'kruskal', posthoc: 'holm-sidak' }));
  await fixture('column', names, colRows);
  await openAnalysis('Kruskal-Wallis');
  await choose('#analyze-family', 'control');
  await choose('#analyze-method', 'none');
  await choose('#analyze-control', 0);
  await go();
  s = await state();
  expected = T.dunnPosthoc(kw, 'none', { family: 'control', control: 0 }).comparisons;
  ok('uncorrected Dunn vs control is stored and computed', JSON.stringify(s.results[0].spec) === JSON.stringify({ kind: 'kruskal', posthoc: 'none', control: 0, family: 'control' })
    && s.graphs[0].spec.opts.sig.length === 3 && s.graphs[0].spec.opts.sig.every((b, i) => close(b.p, expected[i].pRaw)));
  ok('uncorrected Dunn is labelled', (await cardText()).includes("Dunn's post-hoc (each vs Ctl, uncorrected)"));

  // ---- repeated measures ----
  const rmNames = ['Base', 'Wk1', 'Wk2', 'Wk3'];
  const rmCols = [0, 1, 2, 3].map((j) => RM.map((r) => r[j]));
  const rm = T.rmANOVA(rmCols, rmNames);
  await fixture('column', rmNames, RM);
  await openAnalysis('Repeated-measures ANOVA');
  ok('repeated measures offers sphericity and no unequal-variance or trend choices', JSON.stringify(await options('#analyze-sphericity')) === JSON.stringify(['gg', 'assumed'])
    && JSON.stringify(await options('#analyze-family')) === JSON.stringify(['all', 'control', 'custom', 'none'])
    && JSON.stringify(await options('#analyze-method')) === JSON.stringify(['tukey', 'holm-sidak', 'holm', 'bonferroni', 'sidak', 'snk', 'lsd', 'fdr-bh', 'fdr-bky', 'fdr-by']));
  await go();
  s = await state();
  ok('default repeated-measures spec', JSON.stringify(s.results[0].spec) === JSON.stringify({ kind: 'rm-anova', posthoc: 'tukey', rmMethod: 'auto' }));
  text = await cardText();
  ok('repeated-measures card reports the Geisser-Greenhouse result', text.includes('P value (Geisser-Greenhouse)') && text.includes('Geisser-Greenhouse ε') && text.includes('Was the matching effective?') && text.includes('Individual (between rows)'));
  rows = await tableRows('.result-card table.stats:not(.posthoc) tbody tr');
  const fRow = rows.find((r) => r[0] === 'Treatment (between columns)');
  ok('repeated-measures F is the engine F', close(parseFloat(fRow[4]), parseFloat(rm.F.toPrecision(4))) || Math.abs(parseFloat(fRow[4]) - rm.F) < 0.01);
  expected = T.rmPosthoc(rm, 'tukey').comparisons;
  ok('repeated-measures comparisons use each pair’s own differences', s.graphs[0].spec.opts.sig.every((b, i) => close(b.p, expected[i].p)) && expected[0].df === 5);

  await openAnalysis('Repeated-measures ANOVA');
  await choose('#analyze-sphericity', 'assumed');
  await choose('#analyze-family', 'control');
  await go();
  s = await state();
  const pooled = T.rmANOVA(rmCols, rmNames, { sphericity: true });
  const spherical = s.results.find((r) => r.spec.sphericity);
  ok('assuming sphericity is a separate analysis', s.results.length === 2 && JSON.stringify(spherical.spec) === JSON.stringify({ kind: 'rm-anova', posthoc: 'dunnett', control: 0, rmMethod: 'auto', sphericity: true }));
  expected = T.rmPosthoc(pooled, 'dunnett', { control: 0 }).comparisons;
  const sphGraph = s.graphs.find((g) => g.resultId === spherical.id) || s.graphs[s.graphs.length - 1];
  ok('sphericity-assumed Dunnett uses the pooled residual', sphGraph.spec.opts.sig.length === 3 && sphGraph.spec.opts.sig.every((b, i) => close(b.p, expected[i].p)) && expected[0].df === 15);
  ok('its card says so', (await cardText()).includes('P value (sphericity assumed)'));

  // With "Repeated-measures ANOVA always", a blank cell drops that subject everywhere
  // and says so; rows are never shifted. (The default now fits a mixed-effects model
  // instead: see rm-mixed-ui.check.js.)
  const gappy = RM.map((r) => r.slice()); gappy.splice(2, 0, ['', 99, 99, 99]);
  await fixture('column', rmNames, gappy);
  await openAnalysis('Repeated-measures ANOVA');
  await choose('#analyze-rm-method', 'rm');
  await go();
  s = await state();
  text = await cardText();
  ok('an incomplete row is left out with a warning', text.includes('1 row with a missing value was left out') && s.graphs[0].spec.groups.every((g) => g.values.length === 6));
  ok('the remaining rows stay matched', s.graphs[0].spec.opts.sig.every((b, i) => close(b.p, T.rmPosthoc(rm, 'tukey').comparisons[i].p)));
  await fixture('column', rmNames, [[1, 2, 3, 4], ['', 5, 6, 7]]);
  await openAnalysis('Repeated-measures ANOVA');
  await choose('#analyze-rm-method', 'rm');
  await go();
  ok('too few matched rows is an explicit unavailable state', (await cardText()).includes('needs at least two rows with a value in every column') && !(await run(`!!document.querySelector('.result-card .verdict.sig')`)));

  // ---- Friedman ----
  const fr = T.friedman(rmCols, rmNames);
  await fixture('column', rmNames, RM);
  await openAnalysis('Friedman test');
  await go();
  s = await state();
  ok('default Friedman spec', JSON.stringify(s.results[0].spec) === JSON.stringify({ kind: 'friedman', posthoc: 'holm-sidak' }));
  expected = T.friedmanDunn(fr, 'holm-sidak').comparisons;
  text = await cardText();
  ok('Friedman card and graph', text.includes('Friedman statistic') && text.includes('Rank sums') && text.includes("Dunn's post-hoc (Holm-Šídák)") && s.graphs[0].spec.opts.sig.every((b, i) => close(b.p, expected[i].p)));

  // ---- persistence and recomputation ----
  await fixture('column', rmNames, RM);
  await openAnalysis('Repeated-measures ANOVA');
  await choose('#analyze-method', 'fdr-by');
  await go();
  const saved = await state();
  await load(saved);
  s = await state();
  ok('a reopened project keeps the choice and the result', s.results[0].spec.posthoc === 'fdr-by' && s.graphs[0].spec.opts.sig.every((b, i) => close(b.p, saved.graphs[0].spec.opts.sig[i].p)));
  // Paste the columns in reverse order over the sheet, as a user would.
  await run(`document.querySelector('#nav-tables .nav-item[data-view="data"]').click();
    const data = new DataTransfer(); data.setData('text/plain', ${JSON.stringify(RM.map((row) => row.slice().reverse().join('\t')).join('\n'))});
    document.querySelector('.sheet-wrap').dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
    document.querySelector('.nav-item[data-view="result"]').click()`);
  s = await state();
  ok('the paste changed the data', s.tables[0].rows[0][0] === '14');
  const flipped = T.rmPosthoc(T.rmANOVA([3, 2, 1, 0].map((j) => RM.map((r) => r[j])), rmNames), 'fdr-by').comparisons;
  ok('changed data recompute with the stored method', s.results[0].spec.posthoc === 'fdr-by' && s.graphs[0].spec.opts.sig.every((b, i) => close(b.p, flipped[i].p)));

  // Projects saved before these options keep computing what they computed.
  const legacyTable = makeTable('column', names, colRows);
  const legacy = (spec) => ({ tables: [legacyTable], results: [{ id: 'r1', tableId: legacyTable.id, name: 'Legacy', spec }], graphs: [], counter: 5, active: { view: 'result', id: 'r1' } });
  await load(legacy({ kind: 'anova', posthoc: 'custom', pairs: [[0, 2]], correction: 'holm-sidak' }));
  rows = await tableRows('.result-card table.posthoc tbody tr');
  expected = T.posthoc(av, 'custom', { pairs: [[0, 2]], correction: 'holm-sidak' }).comparisons;
  ok('legacy selected-pairs analysis recomputes', rows.length === 1 && rows[0][0] === 'Ctl vs Mid' && Math.abs(pNumber(rows[0][rows[0].length - 2]) - expected[0].p) < 5e-4);
  await load(legacy({ kind: 'kruskal', posthoc: 'bonferroni', pairs: [[1, 3]] }));
  rows = await tableRows('.result-card table.posthoc tbody tr');
  ok('legacy Dunn selected pairs recompute', rows.length === 1 && rows[0][0] === 'Low vs High' && (await cardText()).includes("Dunn's multiple comparisons test (selected pairs, Bonferroni)"));

  // ---- two-way ----
  const TW = [[[4, 5, 6], [7, 9, null], [10, 12, 11]], [[5, 7, null], [8, 8.5, 10], [15, 14, 17]]];
  const gt = new D.DataTable('grouped'); // two column groups × three replicate subcolumns
  gt.addGroup();
  gt.groupNames = ['Veh', 'DrugA', 'DrugB'];
  TW.forEach((row, i) => row.forEach((cell, j) => cell.forEach((v, k) => { if (v != null) gt.setCell(i, j * gt.nsub + k, String(v)); })));
  const cm = gt.cellsMatrix();
  await load({ tables: [gt], results: [], graphs: [], counter: 1, active: { view: 'data', id: gt.id } });
  await openAnalysis('Two-way ANOVA');
  ok('two-way offers the model choice and the added methods', JSON.stringify(await options('#analyze-interaction')) === JSON.stringify(['full', 'additive'])
    && JSON.stringify(await options('#analyze-phmethod')) === JSON.stringify(['sidak', 'tukey', 'holm-sidak', 'holm', 'bonferroni', 'dunnett', 'lsd', 'fdr-bh', 'fdr-bky', 'fdr-by'])
    && !(await run(`!!document.querySelector('#analyze-phcontrol')`)));
  ok('simple effects ask how many families, one per row by default', JSON.stringify(await options('#analyze-phfamily')) === JSON.stringify(['each', 'all'])
    && (await run(`document.querySelector('#analyze-phfamily').value`)) === 'each'
    && (await run(`document.querySelector('#analyze-phfamily option').textContent`)).includes('One family per row'));
  ok('three column groups within each row: a new analysis preselects Tukey', (await run(`document.querySelector('#analyze-phmethod').value`)) === 'tukey');
  await choose('#analyze-phmethod', 'sidak');
  await go();
  s = await state();
  ok('the two-way spec adds only the family choice', JSON.stringify(s.results[0].spec) === JSON.stringify({ kind: 'twoway', rowFactor: 'Rows', colFactor: 'Columns', phmethod: 'sidak', phdir: 'colsWithinRow', phfamily: 'each' }));
  const fitted = T.twoWayANOVA(cm.cells, cm.rowNames, cm.colNames);
  text = await cardText();
  expected = T.twoWayPosthoc(fitted, 'sidak', 'colsWithinRow', { families: 'each' }).comparisons;
  let pooledP = T.twoWayPosthoc(fitted, 'sidak', 'colsWithinRow', { families: 'all' }).comparisons;
  ok('per-row and whole-table families give different p-values in this fixture', expected.some((c, i) => !close(c.p, pooledP[i].p)));
  ok('the card names the family and shows per-row p-values', text.includes('one family per Rows') && s.graphs[0].spec.opts.sig.every((b2, i) => close(b2.p, expected[i].p)));
  // One family for all: a separate analysis; Tukey and Dunnett cannot use it.
  await openAnalysis('Two-way ANOVA');
  await choose('#analyze-phmethod', 'sidak');
  await choose('#analyze-phfamily', 'all');
  await go();
  s = await state();
  const whole = s.results.find((r) => r.spec.phfamily === 'all');
  text = await cardText();
  const wholeGraph = s.graphs.find((g) => g.resultId === whole.id) || s.graphs[s.graphs.length - 1];
  ok('one family for all is stored, named and computed', s.results.length === 2 && text.includes('one family for all comparisons') && wholeGraph.spec.opts.sig.every((b2, i) => close(b2.p, pooledP[i].p)));
  await openAnalysis('Two-way ANOVA');
  await choose('#analyze-phmethod', 'sidak');
  await choose('#analyze-phfamily', 'all');
  await choose('#analyze-phmethod', 'tukey');
  ok('Tukey keeps one family per row', (await run(`document.querySelector('#analyze-phfamily').value`)) === 'each' && (await run(`document.querySelector('#analyze-phfamily option[value=all]').disabled`)) === true);
  await choose('#analyze-phdir', 'colMeans');
  ok('main effects have no family choice', !(await run(`!!document.querySelector('#analyze-phfamily')`)));
  await run(`document.querySelector('#modal-analyze [data-close]').click()`);
  // A project saved before the choice existed keeps its pooled Šídák numbers.
  const legacySpec = { kind: 'twoway', rowFactor: 'Rows', colFactor: 'Columns', phmethod: 'sidak', phdir: 'colsWithinRow' };
  await load({ tables: [gt], results: [{ id: 'r-old', tableId: gt.id, kind: 'twoway', name: 'Two-way ANOVA', spec: legacySpec }], graphs: [], counter: 5, active: { view: 'result', id: 'r-old' } });
  text = await cardText();
  ok('an older saved analysis still pools every row into one family', text.includes('one family for all comparisons') && pooledP.every((c) => text.includes(c.a + ' vs ' + c.b)));
  await openAnalysis('Two-way ANOVA');
  await choose('#analyze-phmethod', 'sidak');
  await choose('#analyze-phfamily', 'all');
  ok('the older analysis is recognised as the one-family-for-all analysis', (await run(`document.querySelector('#analyze-go').textContent`)) === 'Open existing result');
  await choose('#analyze-phfamily', 'each');
  ok('one family per row is a new analysis beside it', (await run(`document.querySelector('#analyze-go').textContent`)) === 'Run analysis');
  // Main effects only: simple effects are not offered; comparisons use marginal means.
  await choose('#analyze-interaction', 'additive');
  ok('without an interaction only main effects are offered', JSON.stringify(await options('#analyze-phdir')) === JSON.stringify(['colMeans', 'rowMeans', 'meansBoth'])
    && !(await run(`!!document.querySelector('#analyze-phfamily')`)) && (await run(`document.querySelector('#analyze-phdir-note').textContent`)).includes('estimated marginal means'));
  await choose('#analyze-phmethod', 'dunnett');
  ok('Dunnett asks for a control among the compared levels', JSON.stringify(await run(`Array.from(document.querySelectorAll('#analyze-phcontrol option')).map((o) => o.textContent)`)) === JSON.stringify(cm.colNames));
  await choose('#analyze-phdir', 'rowMeans');
  ok('the control list follows the comparison direction', JSON.stringify(await run(`Array.from(document.querySelectorAll('#analyze-phcontrol option')).map((o) => o.textContent)`)) === JSON.stringify(cm.rowNames));
  await choose('#analyze-phdir', 'colMeans');
  await choose('#analyze-phcontrol', 1);
  await go();
  s = await state();
  const tw = s.results.find((r) => r.spec.interaction === false);
  ok('main-effects-only Dunnett is a separate, stored analysis', s.results.length === 2 && tw.spec.phmethod === 'dunnett' && tw.spec.phcontrol === 1 && tw.spec.phdir === 'colMeans' && tw.spec.phfamily === undefined);
  const model = T.twoWayANOVA(cm.cells, cm.rowNames, cm.colNames, { interaction: false });
  expected = T.twoWayPosthoc(model, 'dunnett', 'colMeans', { control: 1 }).comparisons;
  text = await cardText();
  ok('two-way card reflects both choices', text.includes('Main effects only') && text.includes('Dunnett vs DrugA') && !text.includes('Interaction (') && text.includes('estimated marginal means'));
  ok('the card shows the marginal-mean differences', expected.length === 2 && expected.every((c) => text.includes(c.a + ' vs ' + c.b)) && Math.abs(expected[0].diff - (model.marginal.col.means[0] - model.marginal.col.means[1])) < 1e-12);
  const twGraph = s.graphs.find((g) => g.resultId === tw.id) || s.graphs[s.graphs.length - 1];
  ok('main-effect comparisons draw no brackets on single bars', (twGraph.spec.opts.sig || []).length === 0);
  // An older main-effects-only analysis that asked for simple effects shows the main effect and says why.
  await load({ tables: [gt], results: [{ id: 'r-add', tableId: gt.id, kind: 'twoway', name: 'Two-way ANOVA', spec: Object.assign({}, legacySpec, { interaction: false }) }], graphs: [], counter: 6, active: { view: 'result', id: 'r-add' } });
  text = await cardText();
  ok('an older no-interaction analysis is answered with the main effect', text.includes('need an interaction term') && text.includes('averaged over Rows') && !text.includes('one family'));

  // ---- Holm-Bonferroni and per-pair rank comparisons (project version 24) ----
  // New controls are read defensively (pick, optional text), so on older bytes each check fails by name.
  const J = JSON.stringify;
  const pick = (selector, value) => choose(selector, value).then(() => true, () => false);
  const label = (selector, value) => run(`(document.querySelector(${J(selector + ' option[value="' + value + '"]')}) || {}).textContent || null`);
  const textOf = (selector) => run(`(document.querySelector(${J(selector)}) || {}).textContent || ''`);
  const HOLM_HINT = 'The step-down Holm method with Bonferroni’s formula at each step: what R’s p.adjust(method = "holm") reports. Holm-Šídák uses the same steps and is never less powerful.';
  const v23 = require('vm').runInNewContext(fs.readFileSync(path.join(root, 'js/project-migrations.js'), 'utf8').replace('const CURRENT = 29;', 'const CURRENT = 23;') + '\nProjectMigrations', {});
  const byResult = (st, r) => st.graphs.find((g) => g.resultId === r.id);

  await fixture('column', names, colRows);
  await openAnalysis('One-way ANOVA');
  await choose('#analyze-family', 'custom');
  ok('one-way chosen pairs offer Holm-Bonferroni directly after Holm-Šídák, Šídák still first (a new ordinary ANOVA: pooled-SD methods only)', J(await options('#analyze-method')) === J(['sidak', 'bonferroni', 'holm-sidak', 'holm', 'lsd', 'fdr-bh', 'fdr-bky', 'fdr-by']));
  await choose('#analyze-family', 'all');
  const holmPicked = await pick('#analyze-method', 'holm');
  ok('Holm-Bonferroni is labelled and explained in the dialog', holmPicked && (await label('#analyze-method', 'holm')) === 'Holm-Bonferroni' && (await textOf('#analyze-method-hint')) === HOLM_HINT);
  await go();
  s = await state();
  expected = T.posthoc(av, 'holm').comparisons;
  ok('one-way Holm-Bonferroni is stored and drawn with its adjusted P values', J(s.results[0].spec) === J({ kind: 'anova', posthoc: 'holm' }) &&
    s.graphs[0].spec.opts.sig.length === 6 && s.graphs[0].spec.opts.sig.every((b, i) => close(b.p, expected[i].p) && b.sig === expected[i].sig) &&
    expected.some((c, i) => !close(c.p, T.posthoc(av, 'holm-sidak').comparisons[i].p)));
  ok('its table shows adjusted P without simultaneous intervals, and the card names Holm-Bonferroni', J((await tableRows('.result-card table.posthoc thead tr'))[0]) === J(['Comparison', 'Mean diff', 't', 'P (adj)', ''])
    && (await cardText()).includes('Post-hoc: Holm-Bonferroni') && (await cardText()).includes(HOLM_HINT));

  // Kruskal-Wallis: the comparison test row, directly above the comparisons.
  await fixture('column', names, colRows);
  await openAnalysis('Kruskal-Wallis');
  ok('Kruskal-Wallis asks for the comparison test directly above the comparisons, Dunn’s first', J(await options('#analyze-pairtest')) === J(['dunn', 'mannwhitney']) &&
    (await label('#analyze-pairtest', 'dunn')) === 'Dunn’s test (ranks from all groups)' && (await label('#analyze-pairtest', 'mannwhitney')) === 'Mann-Whitney test for each pair (each pair ranked on its own)' &&
    (await run(`(() => { const s = document.querySelector('#analyze-pairtest'); const row = s && s.closest('.opt-row'); return !!row && s.value === 'dunn' && !!row.nextElementSibling && row.nextElementSibling.contains(document.querySelector('#analyze-family')); })()`)));
  await choose('#analyze-family', 'custom');
  ok('Dunn’s chosen pairs offer Holm-Bonferroni after Holm-Šídák', J(await options('#analyze-method')) === J(['sidak', 'bonferroni', 'holm-sidak', 'holm', 'none', 'fdr-bh', 'fdr-bky', 'fdr-by']));
  await choose('#analyze-family', 'none');
  ok('the comparison test is hidden with no multiple comparisons', (await run(`!document.querySelector('#analyze-pairtest')`)) && (await options('#analyze-family')).length === 4);
  await choose('#analyze-family', 'all');
  const mwPicked = await pick('#analyze-pairtest', 'mannwhitney');
  ok('per-pair Mann-Whitney offers the same families and corrections as Dunn’s, with “No correction” for none', mwPicked &&
    J(await options('#analyze-family')) === J(['all', 'control', 'custom', 'none']) && J(await options('#analyze-method')) === J(['holm-sidak', 'holm', 'bonferroni', 'sidak', 'none', 'fdr-bh', 'fdr-bky', 'fdr-by']) &&
    (await label('#analyze-method', 'none')) === 'No correction' && (await textOf('label[for="analyze-family"]')) === 'Comparisons');
  await pick('#analyze-pairtest', 'dunn');
  await go();
  s = await state();
  ok('choosing Dunn’s stores the same spec bytes as before', s.results.length === 1 && J(s.results[0].spec) === J({ kind: 'kruskal', posthoc: 'holm-sidak' }));
  await openAnalysis('Kruskal-Wallis');
  ok('re-running the default finds the existing result', (await run(`document.querySelector('#analyze-go').textContent`)).includes('Open existing'));
  await pick('#analyze-pairtest', 'mannwhitney');
  ok('per-pair Mann-Whitney is a different analysis', (await run(`document.querySelector('#analyze-go').textContent`)) === 'Run analysis');
  await pick('#analyze-method', 'holm');
  await go();
  s = await state();
  const mwRes = s.results.find((r) => r.spec.pairtest);
  const mwExp = T.pairwiseRankPosthoc ? T.pairwiseRankPosthoc(groups, 'holm').comparisons : [];
  ok('per-pair Mann-Whitney with Holm-Bonferroni is stored', !!mwRes && J(mwRes.spec) === J({ kind: 'kruskal', posthoc: 'holm', pairtest: 'mannwhitney' }));
  const mwSig = mwRes ? byResult(s, mwRes).spec.opts.sig : [];
  ok('the graph shows the adjusted P values of the chosen method (Mann-Whitney per pair, Holm-Bonferroni)', mwSig.length === 6 && mwExp.length === 6 &&
    mwSig.every((b, i) => close(b.p, mwExp[i].p) && b.sig === mwExp[i].sig && b.name === mwExp[i].a + ' vs ' + mwExp[i].b) &&
    mwExp.some((c) => c.p !== c.pRaw) && mwExp[0].pRaw === T.mannWhitney(A, B).p && mwExp.some((c, i) => !close(c.p, T.dunnPosthoc(kw, 'holm').comparisons[i].p)));
  ok('its table: pair, n of each group, U, raw P, how it was found, adjusted P, stars', J((await tableRows('.result-card table.rank-pairs thead tr'))[0]) === J(['Comparison', 'n', 'U', 'P', 'P from', 'P (adj)', ''])
    && J((await tableRows('.result-card table.rank-pairs tbody tr')).map((r) => [r[0], r[1], r[4]])) === J(mwExp.map((c) => [c.a + ' vs ' + c.b, c.n1 + ', ' + c.n2, c.how === 'exact' ? 'exact' : 'exact, ties included'])));
  text = await cardText();
  ok('its note, heading and report line name the test and the correction', text.includes('Mann-Whitney test for each pair (Holm-Bonferroni)') &&
    text.includes('Each pair was tested on its own values (Mann-Whitney), so adding or removing a group does not change the other pairs. Dunn’s test instead ranks all groups together. Choose the comparison test before looking at the results.') &&
    // M5: the sentence names how many comparisons the correction covered (the only change to it).
    text.includes('Kruskal-Wallis test; Mann-Whitney comparisons, Holm-Bonferroni, 6 comparisons: Ctl vs Low, U = 0, adjusted p = ') && text.includes(HOLM_HINT));
  // A second run on the table: its name already says the comparisons and the correction.
  ok('the second run\'s name says Mann-Whitney comparisons with Holm-Bonferroni',
    !!mwRes && mwRes.name === 'Kruskal-Wallis · Mann-Whitney comparisons, Holm-Bonferroni');
  // Save → reopen, then a data edit: numbers recomputed, the choice kept.
  const savedMw = await state();
  ok('the project is saved at version 29, and a version-23 MinaStat opens it only as an unsaved copy', savedMw.v === 29 && v23.CURRENT === 23 && v23.migrate(savedMw).newer === true);
  await load(savedMw);
  s = await state();
  const reMw = s.results.find((r) => mwRes && r.id === mwRes.id);
  ok('per-pair Mann-Whitney with Holm-Bonferroni survives save and reopen', !!reMw && J(reMw.spec) === J(mwRes.spec) && byResult(s, reMw).spec.opts.sig.every((b, i) => close(b.p, mwExp[i].p)));
  const pasted = await run(`(() => { try {
    document.querySelector('.nav-item[data-view="data"]').click();
    const data = new DataTransfer(); data.setData('text/plain', ${J(colRows.map((row) => row.slice().reverse().map((v) => (v == null ? '' : v)).join('\t')).join('\n'))});
    document.querySelector('.sheet-wrap').dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
    document.querySelector('.nav-item[data-view="result"]').click(); return 'pasted';
  } catch (e) { return e.message; } })()`);
  if (pasted !== 'pasted') console.log('paste step:', pasted);
  s = await state();
  const flippedGroups = names.map((name, i) => ({ name, values: cols[3 - i] }));
  const mwFlip = T.pairwiseRankPosthoc ? T.pairwiseRankPosthoc(flippedGroups, 'holm').comparisons : [];
  const editedMw = s.results.find((r) => mwRes && r.id === mwRes.id);
  ok('a data edit recomputes the per-pair numbers with the stored choice', s.tables[0].rows[0][0] === '35' && !!editedMw && J(editedMw.spec) === J(mwRes.spec) &&
    byResult(s, editedMw).spec.opts.sig.every((b, i) => close(b.p, mwFlip[i].p)) && mwFlip.some((c, i) => !close(c.p, mwExp[i].p)));

  // Chosen pairs: the correction runs over the chosen pairs only.
  await fixture('column', names, colRows);
  await openAnalysis('Kruskal-Wallis');
  await pick('#analyze-pairtest', 'mannwhitney');
  await choose('#analyze-family', 'custom');
  await pick('#analyze-method', 'holm');
  await run(`(() => { const boxes = document.querySelectorAll('#analyze-opts input[type=checkbox]'); boxes[0].click(); boxes[5].click(); })()`);
  await go();
  s = await state();
  const chosenExp = T.pairwiseRankPosthoc ? T.pairwiseRankPosthoc(groups, 'holm', { pairs: [[0, 1], [2, 3]] }).comparisons : [];
  ok('per-pair chosen comparisons are stored and corrected over the two chosen pairs only', J(s.results[0].spec) === J({ kind: 'kruskal', pairs: [[0, 1], [2, 3]], posthoc: 'holm', pairtest: 'mannwhitney' }) &&
    s.graphs[0].spec.opts.sig.length === 2 && s.graphs[0].spec.opts.sig.every((b, i) => close(b.p, chosenExp[i].p)) &&
    chosenExp.length === 2 && J(chosenExp.map((c) => c.p)) === J(T.adjustP(chosenExp.map((c) => c.pRaw), 'holm')) && !close(chosenExp[0].p, mwExp[0].p));

  // Friedman: Wilcoxon matched-pairs for each pair, each vs a control that is not the first column.
  await fixture('column', rmNames, RM);
  await openAnalysis('Friedman test');
  ok('Friedman offers Dunn’s test within rows or a Wilcoxon test for each pair', J(await options('#analyze-pairtest')) === J(['dunn', 'wilcoxon']) &&
    (await label('#analyze-pairtest', 'dunn')) === 'Dunn’s test (ranks within each row)' && (await label('#analyze-pairtest', 'wilcoxon')) === 'Wilcoxon matched-pairs test for each pair');
  await pick('#analyze-pairtest', 'wilcoxon');
  await choose('#analyze-family', 'control');
  await pick('#analyze-method', 'holm');
  await choose('#analyze-control', 2);
  await go();
  s = await state();
  const frMatched = T.friedman(rmCols, rmNames)._data.map((values, i) => ({ name: rmNames[i], values }));
  const wExp = T.pairwiseRankPosthoc ? T.pairwiseRankPosthoc(frMatched, 'holm', { paired: true, family: 'control', control: 2 }).comparisons : [];
  ok('per-pair Wilcoxon vs a control is stored and drawn with its adjusted P values', J(s.results[0].spec) === J({ kind: 'friedman', posthoc: 'holm', control: 2, family: 'control', pairtest: 'wilcoxon' }) &&
    wExp.length === 3 && s.graphs[0].spec.opts.sig.length === 3 && s.graphs[0].spec.opts.sig.every((b, i) => close(b.p, wExp[i].p) && b.name === wExp[i].a + ' vs Wk2') &&
    wExp[0].pRaw === T.wilcoxonSignedRank(rmCols[0], rmCols[2]).p);
  text = await cardText();
  ok('its table, note and report line', J((await tableRows('.result-card table.rank-pairs thead tr'))[0]) === J(['Comparison', 'Pairs', 'W', 'P', 'P from', 'P (adj)', '']) &&
    text.includes('Wilcoxon matched-pairs test for each pair (each vs Wk2, Holm-Bonferroni)') && text.includes('Each pair was tested on its own values (Wilcoxon matched-pairs)') &&
    text.includes('Choose the comparison test before looking at the results.') && text.includes('Friedman test; Wilcoxon matched-pairs comparisons, Holm-Bonferroni, 3 comparisons: Base vs Wk2, W = ')); // M5: the count is the only change

  // A saved analysis with a comparison test this version does not know computes as Dunn's and says so.
  await load(legacy({ kind: 'kruskal', posthoc: 'holm-sidak', pairtest: 'quantile' }));
  rows = await tableRows('.result-card table.posthoc tbody tr');
  expected = T.dunnPosthoc(kw, 'holm-sidak').comparisons;
  text = await cardText();
  ok('an unknown comparison test computes as Dunn’s and says so', rows.length === 6 && !(await run(`!!document.querySelector('.result-card table.rank-pairs')`)) &&
    text.includes("Dunn's post-hoc (Holm-Šídák)") && rows.every((r, i) => Math.abs(pNumber(r[2]) - expected[i].p) < 5e-4) &&
    (await textOf('.result-card .pairtest-unknown')).includes('“quantile”') && (await textOf('.result-card .pairtest-unknown')).includes('Dunn’s test was used'));

  // Two-way ANOVA (ordinary; the repeated-measures and mixed-model choices share the same list).
  await load({ tables: [gt], results: [], graphs: [], counter: 1, active: { view: 'data', id: gt.id } });
  await openAnalysis('Two-way ANOVA');
  await pick('#analyze-phmethod', 'holm');
  ok('two-way Holm-Bonferroni is labelled after Holm-Šídák', (await label('#analyze-phmethod', 'holm')) === 'Holm-Bonferroni');
  await go();
  s = await state();
  expected = T.twoWayPosthoc(fitted, 'holm', 'colsWithinRow', { families: 'each' }).comparisons;
  ok('two-way Holm-Bonferroni is stored and drawn with its adjusted P values', s.results[0].spec.phmethod === 'holm' && s.graphs[0].spec.opts.sig.length === expected.length &&
    s.graphs[0].spec.opts.sig.every((b2, i) => close(b2.p, expected[i].p)) && expected.some((c, i) => !close(c.p, T.twoWayPosthoc(fitted, 'holm-sidak', 'colsWithinRow', { families: 'each' }).comparisons[i].p)));

  // ---- two-way: difference in change and the Brown–Forsythe spread line (S3) ----
  // Numbers are compared with the engine (T.interactionContrasts, checked against R in
  // twoway-contrast.check.js), printed with copies of the sheet's num / fmtP.
  const REF = require('./twoway-contrast-reference.json');
  const fx = REF.fixtures, nr = REF.no_reference;
  const cellsOf = (f) => [].concat(f.cells).map((row) => [].concat(row).map((c) => [].concat(c)));
  const numF = (v, d = 4) => {
    if (v == null || Number.isNaN(v)) return '—';
    if (!isFinite(v)) return v > 0 ? '∞' : '−∞';
    const a = Math.abs(v);
    if (a !== 0 && (a >= 1e5 || a < 1e-4)) return v.toExponential(2);
    return (+v.toFixed(d)).toString();
  };
  const fmtPf = (p) => (p == null || Number.isNaN(p) ? '—' : p < 0.0001 ? '< 0.0001' : p > 0.9999 ? '> 0.9999' : p.toFixed(4));
  const ciF = (r) => (r ? `${numF(r.lo, 3)} – ${numF(r.hi, 3)}` : '—');
  const contrastsOf = (cmx) => (typeof T.interactionContrasts === 'function' ? T.interactionContrasts(T.twoWayANOVA(cmx.cells, cmx.rowNames, cmx.colNames)) : null);
  const spreadText = (cmx, withTable) => {
    const bf = T.brownForsythe(cmx.cells.flat()), t = fmtPf(bf.p), pt = 'Brown–Forsythe P ' + (/^[<>]/.test(t) ? t : '= ' + t);
    return bf.p < 0.05 ? `⚠ Spread differs between the cells (${pt}).` + (withTable ? ' The unequal-variance columns above do not assume equal spread.' : '') : `✓ Spread is similar across the cells (${pt}).`;
  };
  const HEAD = ['Difference in change', 'Estimate', '95% CI', 'P', '95% CI (unequal variances)', 'P (unequal variances)'];
  const NOTE_2X2 = 'The first P value is the interaction P value of the ANOVA table (t² = F).';
  const NOTE_MANY = 'These P values are not corrected for the number of lines.';
  const NOTE_WELCH = 'The unequal-variance columns do not assume the same spread in every cell (Welch–Satterthwaite).';
  function groupedTable(rowTitles, groupNames, cells) {
    const t = new D.DataTable('grouped');
    const nsub = Math.max(...cells.flat().map((c) => c.length));
    t.groupNames = groupNames.slice(); t.nsub = nsub; t.rowTitles = rowTitles.slice();
    t.rows = cells.map((row) => row.flatMap((c) => Array.from({ length: nsub }, (_, k) => (c[k] == null ? '' : String(c[k])))));
    t.ensureRows(cells.length + 2);
    return t;
  }
  // Runs a two-way ANOVA on the table through the Analyze dialog; `setup` sets its options.
  async function runTwoWay(table, setup) {
    await load({ tables: [table], results: [], graphs: [], counter: 1, active: { view: 'data', id: table.id } });
    await openAnalysis('Two-way ANOVA');
    if (setup) await setup();
    await go();
  }
  // Types a factor name into the dialog the way the user does (input, then change re-renders the rows).
  const nameFactor = (label, value) => run(`(() => {
    const row = Array.from(document.querySelectorAll('#modal-analyze .opt-row')).find((r) => r.querySelector('label') && r.querySelector('label').textContent === ${J(label)});
    const input = row && row.querySelector('input.inp');
    if (!input) throw new Error('No input ' + ${J(label)});
    input.value = ${J(value)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  // M5: the sheet is read without what M5 adds (the closed “Analysis choices” block and the report
  // sentences, which have their own checks), so the hashes below still prove nothing else moved.
  const sheet = () => run(`(() => {
    const live = document.querySelector('.result-card'); if (!live) return { missing: true };
    const card = live.cloneNode(true);
    card.querySelectorAll('details.analysis-choices, .report-text-added, .report-notes').forEach((n) => n.remove());
    const t = card.querySelector('table.interaction-contrast'), anova = card.querySelector('table.stats');
    const spread = Array.from(card.querySelectorAll('.assump')).find((a) => a.textContent.includes('Brown–Forsythe'));
    const notes = []; for (let n = t && t.nextElementSibling; n && n.classList.contains('note'); n = n.nextElementSibling) notes.push(n.textContent);
    const prev = spread && spread.previousElementSibling;
    // The card without the spread line, to compare with sheets recorded before that line existed.
    const bare = card.cloneNode(true), bareSpread = Array.from(bare.querySelectorAll('.assump')).find((a) => a.textContent.includes('Brown–Forsythe'));
    if (bareSpread) bareSpread.remove();
    const verdict = live.querySelector('.verdict.sig span:not(.vicon)');
    return {
      text: card.textContent, html: card.outerHTML, htmlNoSpread: bare.outerHTML,
      verdictHTML: verdict ? verdict.innerHTML : null, verdictText: verdict ? verdict.textContent : null, verdictElements: verdict ? verdict.children.length : null,
      head: t && t.tHead ? Array.from(t.tHead.rows[0].cells).map((c) => c.textContent) : null,
      rows: t ? Array.from(t.tBodies[0].rows).map((r) => Array.from(r.cells).map((c) => c.textContent)) : null,
      nameCellsPlain: !!t && Array.from(t.tBodies[0].rows).every((r) => r.cells[0].children.length === 0),
      label: t && t.previousElementSibling ? t.previousElementSibling.textContent : null,
      afterAnova: !!t && !!anova && !!anova.nextElementSibling && anova.nextElementSibling.classList.contains('section-label') && anova.nextElementSibling.nextElementSibling === t,
      notes, spread: spread ? spread.textContent : null, spreadClass: spread ? spread.className : null,
      underNormality: !!prev && prev.classList.contains('assump') && prev.textContent.includes('Shapiro-Wilk'),
      report: Array.from(card.querySelectorAll('.apa')).map((a) => a.textContent),
    };
  })()`);
  const rowsExpected = (ic) => ic.lines.map((l) => [`${l.b} − ${l.a}: change from ${ic.levels[0]} to ${ic.levels[1]}`, numF(l.estimate),
    ciF(l.pooled), l.pooled ? fmtPf(l.pooled.p) : '—', ciF(l.welch), l.welch ? fmtPf(l.welch.p) : '—']);

  // A qualifying 2×2 with the user's factor names and level names holding <, & and quotes.
  const ODD_ROWS = ['Pre <0 h>', 'Post & "24 h"'], ODD_GROUPS = ['WT', "CXCR3-KO 'b'"];
  const odd = groupedTable(ODD_ROWS, ODD_GROUPS, cellsOf(fx.unbalanced_2x2));
  const oddCm = odd.cellsMatrix(), oddIc = contrastsOf(oddCm);
  await runTwoWay(odd, async () => { await nameFactor('Name the row factor', 'Time point'); await nameFactor('Name the column factor', 'Genotype'); });
  s = await state();
  let sh = await sheet();
  ok('S3 2×2: the typed factor names reach the analysis', s.results[0].spec.rowFactor === 'Time point' && s.results[0].spec.colFactor === 'Genotype');
  ok('S3 2×2: the Difference in change table follows the ANOVA table, under its own heading', sh.afterAnova === true && sh.label === 'Difference in change (interaction contrast)' && J(sh.head) === J(HEAD));
  ok('S3 2×2: one line, named with the user’s level names as text, numbers equal the engine’s', !!oddIc && J(sh.rows) === J(rowsExpected(oddIc)) &&
    sh.rows[0][0] === `CXCR3-KO 'b' − WT: change from Pre <0 h> to Post & "24 h"` && sh.nameCellsPlain === true && sh.html.includes('Pre &lt;0 h&gt; to Post &amp; "24 h"'));
  ok('S3 2×2: notes say t² = F and what the unequal-variance columns assume, and no correction note', J(sh.notes) === J([NOTE_2X2, NOTE_WELCH]));
  ok('S3 2×2: the spread line sits directly under the normality line, same assump styling, P from the engine', sh.underNormality === true && sh.spread === spreadText(oddCm, true) && sh.spreadClass === 'assump pass');
  ok('S3 2×2: the report text gives the difference in change with its 95% CI', !!oddIc && sh.report.includes(`Difference in change (CXCR3-KO 'b' − WT): ${numF(oddIc.lines[0].estimate, 3)}, 95% CI ${numF(oddIc.lines[0].pooled.lo, 3)} to ${numF(oddIc.lines[0].pooled.hi, 3)}.`));
  // The "Significant: …" verdict. With ordinary factor names its markup is byte for byte what the
  // earlier code made by assigning the same string to innerHTML.
  const verdictString = (cmx, rowF, colF) => 'Significant: ' + T.twoWayANOVA(cmx.cells, cmx.rowNames, cmx.colNames, { rowFactor: rowF, colFactor: colF }).effects
    .filter((e) => e.p < 0.05).map((e) => e.name + ' (' + (e.p < 0.0001 ? 'p < 0.0001' : 'p = ' + fmtPf(e.p)) + ')').join('; ');
  const viaInnerHTML = (str) => run(`(() => { const s = document.createElement('span'); s.innerHTML = ${J(str)}; return s.innerHTML; })()`);
  ok('two-way verdict with ordinary factor names: markup identical to the earlier innerHTML construction', !!sh.verdictHTML && sh.verdictHTML === await viaInnerHTML(verdictString(oddCm, 'Time point', 'Genotype')));
  // Factor names holding markup and an entity are shown literally and add no element.
  const ROW_F = 'Dose <b>5 mg</b>', COL_F = 'A &amp; "B"';
  await runTwoWay(odd, async () => { await nameFactor('Name the row factor', ROW_F); await nameFactor('Name the column factor', COL_F); });
  sh = await sheet();
  ok('two-way verdict: factor names with <, & and quotes are shown as text and add no element', sh.verdictElements === 0 &&
    sh.verdictText === verdictString(oddCm, ROW_F, COL_F) && sh.verdictText.includes(`Interaction (${ROW_F} × ${COL_F})`));
  // The same verdict on the Scheirer-Ray-Hare result.
  const srhString = (rowF, colF) => 'Significant: ' + T.scheirerRayHare(oddCm.cells, oddCm.rowNames, oddCm.colNames, { rowFactor: rowF, colFactor: colF }).effects
    .filter((e) => e.p < 0.05).map((e) => e.name + ' (' + (e.p < 0.0001 ? 'p < 0.0001' : 'p = ' + fmtPf(e.p)) + ')').join('; ');
  const runSrh = async (rowF, colF) => {
    await load({ tables: [odd], results: [], graphs: [], counter: 1, active: { view: 'data', id: odd.id } });
    await openAnalysis('Scheirer-Ray-Hare');
    await nameFactor('Name the row factor', rowF); await nameFactor('Name the column factor', colF);
    await go();
    return sheet();
  };
  sh = await runSrh('Time point', 'Genotype');
  ok('Scheirer-Ray-Hare verdict with ordinary factor names: markup identical to the earlier innerHTML construction', srhString('Time point', 'Genotype') !== 'Significant: ' &&
    !!sh.verdictHTML && sh.verdictHTML === await viaInnerHTML(srhString('Time point', 'Genotype')));
  sh = await runSrh(ROW_F, COL_F);
  ok('Scheirer-Ray-Hare verdict: factor names with <, & and quotes are shown as text and add no element', sh.verdictElements === 0 &&
    sh.verdictText === srhString(ROW_F, COL_F) && sh.verdictText.includes(ROW_F + ' (') && sh.verdictText.includes(COL_F + ' ('));

  // Clearly unequal variances: the warning, with the second sentence.
  const uv = groupedTable(['Pre', 'Post'], ['WT', 'KO'], cellsOf(fx.unequal_var_2x2)), uvCm = uv.cellsMatrix();
  await runTwoWay(uv);
  sh = await sheet();
  ok('S3 unequal spread: ⚠ line with Brown–Forsythe P and the pointer to the unequal-variance columns', sh.spread === spreadText(uvCm, true) && sh.spreadClass === 'assump fail' && sh.spread.includes('P < 0.0001'));
  ok('S3 unequal spread: the unequal-variance columns differ from the pooled ones', !!sh.rows && J(sh.rows) === J(rowsExpected(contrastsOf(uvCm) || { lines: [] })) && sh.rows[0][2] !== sh.rows[0][4]);

  // 3×2: the change factor is the column factor, three lines in table order.
  const t32 = groupedTable([].concat(fx.f3x2.rowNames), [].concat(fx.f3x2.colNames), cellsOf(fx.f3x2)), cm32 = t32.cellsMatrix();
  await runTwoWay(t32);
  sh = await sheet();
  ok('S3 3×2: three lines over the row levels, change from Before to After, in table order', !!sh.rows && J(sh.rows) === J(rowsExpected(contrastsOf(cm32) || { lines: [] })) &&
    J(sh.rows.map((r) => r[0])) === J(['Kidney − Liver: change from Before to After', 'Heart − Liver: change from Before to After', 'Heart − Kidney: change from Before to After']));
  ok('S3 3×2: notes say the P values are not corrected; no t² = F note and no 2×2 report sentence', J(sh.notes) === J([NOTE_MANY, NOTE_WELCH]) && !sh.text.includes('Report text'));

  // 2×3 whose A–B cells are constant: the unequal-variance columns of that line show —.
  const t23 = groupedTable(['Pre', 'Post'], ['A', 'B', 'C'], cellsOf(fx.zero_var_line_2x3)), cm23 = t23.cellsMatrix();
  await runTwoWay(t23);
  sh = await sheet();
  ok('S3 2×3: lines over the column groups; zero variance in all four cells shows — for the unequal-variance columns', !!sh.rows && J(sh.rows) === J(rowsExpected(contrastsOf(cm23) || { lines: [] })) &&
    sh.rows[0][0] === 'B − A: change from Pre to Post' && sh.rows[0][4] === '—' && sh.rows[0][5] === '—' && sh.rows[1][4] !== '—');

  // Two values in every cell: the table is shown, Brown–Forsythe is undefined, so no spread line.
  await runTwoWay(groupedTable(['Pre', 'Post'], ['WT', 'KO'], cellsOf(nr.two_per_cell_2x2)));
  sh = await sheet();
  ok('S3 two values per cell: the table is shown but the undefined spread check is left out, not passed', !!sh.rows && sh.rows.length === 1 && sh.spread === null && !sh.text.includes('Spread'));

  // No table: repeated measures, main effects only, one value per cell, a cell with one value, 3×3.
  // The spread line still belongs to every ordinary two-way ANOVA with two or more values in every
  // cell (main effects only, 3×3), without the sentence about the table. Apart from that line each
  // sheet is character for character what the tree before S3 showed (SHA-256 of the card's outerHTML
  // recorded from that tree); sheets that gain the line also match a newly recorded hash.
  // See .hermes/verification/csv-save-stats/D.md. These sheets use Šídák, which since then shows a
  // 95% CI column in the comparisons table: that column is taken out before hashing, so each hash
  // still proves that nothing else on the sheet changed.
  const sha = (x) => require('crypto').createHash('sha256').update(x).digest('hex');
  const withoutCI = (h) => h.replace(/<th>95% CI<\/th>/g, '').replace(/<td class="num">[^<]* – [^<]*<\/td>/g, '');
  const bal = () => groupedTable(['Pre', 'Post'], ['WT', 'KO'], cellsOf(fx.balanced_2x2));
  const g33 = [[[1, 2, 3], [2, 3, 5], [4, 4.5, 6]], [[2, 3, 3.5], [5, 6, 6.5], [3, 4, 4.2]], [[1, 1.5, 3], [2.2, 3, 4], [6, 7, 8.5]]];
  // [what, table, dialog setup, spread line expected]
  const ABSENT = [
    ['repeated measures', bal, () => run(`document.querySelector('#analyze-repeat-rows').click()`), false],
    ['main effects only', bal, () => choose('#analyze-interaction', 'additive'), true],
    ['one value per cell', () => groupedTable(['Pre', 'Post'], ['WT', 'KO'], [[[4.2], [6.0]], [[7.4], [9.9]]]), null, false],
    ['a cell with one value', () => groupedTable(['Pre', 'Post'], ['WT', 'KO'], cellsOf(nr.one_value_cell_2x2)), null, false],
    // Three column groups within each row: a new analysis preselects Tukey, so pick the Šídák
    // the hashes were recorded with.
    ['3×3', () => groupedTable(['r1', 'r2', 'r3'], ['c1', 'c2', 'c3'], g33), () => choose('#analyze-phmethod', 'sidak'), true],
  ];
  const NEW_SHEETS = {
    'main effects only': '4848d7924d4aaa95a1c6799bb160525fdf01864a44d9d3048420d657731108a8',
    '3×3': '85689d298fc41a30e294617f3b5809af57965cd8555fc055e9e1ff2edeb5b52c',
  };
  const OLD_SHEETS = {
    'repeated measures': '40c4a5c055ec64643a73ee26b73a4626e516b325261ec8e461ba41378cfac52d',
    'main effects only': '877d621e2bbced656f45d28642061bc89f4c9ba7879ceb9e2392311993322e71',
    'one value per cell': '52903279bb2348982f2f6d6127d7f06226dc4743d7e6a439bf1981b9d8361d11',
    'a cell with one value': 'c9cd70cc3497bfd88729aa3a025bae1d8c813fd886d9841774a8a1645d01e480',
    '3×3': 'd4c6944eadd5d008a8b13dc1283a78180e117e6b0556053c31b0216265a11910',
  };
  for (const [what, make, setup, spreadShown] of ABSENT) {
    const table = make(), cmx = table.cellsMatrix();
    await runTwoWay(table, setup);
    sh = await sheet();
    if (process.env.STATLAB_PRINT_SHEETS) console.log('SHEET', what, sha(sh.html || ''), 'without spread line', sha(sh.htmlNoSpread || ''));
    ok(`S3 ${what}: no difference-in-change table`, !sh.missing && sh.rows === null && !sh.text.includes('Difference in change'));
    ok(`S3 ${what}: the Šídák comparisons table has a 95% CI column`, (sh.html || '').includes('<th>95% CI</th>'));
    if (spreadShown) {
      ok(`S3 ${what}: the spread line sits under the normality line, without the sentence about the table`, sh.underNormality === true && sh.spread === spreadText(cmx, false) && !sh.spread.includes('unequal-variance'));
      ok(`S3 ${what}: apart from the spread line and the CI column the sheet is character for character what the earlier tree shows`, sha(withoutCI(sh.htmlNoSpread || '')) === OLD_SHEETS[what]);
      ok(`S3 ${what}: the sheet with the spread line matches its recorded hash (CI column taken out)`, sha(withoutCI(sh.html || '')) === NEW_SHEETS[what]);
    } else {
      ok(`S3 ${what}: no spread line`, sh.spread === null && !sh.text.includes('Brown–Forsythe'));
      ok(`S3 ${what}: apart from the CI column the sheet is character for character what the earlier tree shows`, sha(withoutCI(sh.html || '')) === OLD_SHEETS[what]);
    }
  }

  // ---- two-way: both simple effects and both main effects in one analysis (project version 24) ----
  // New controls are read defensively (pick, optional chaining), so on older bytes each check fails by name.
  {
    const M = require('../js/stats-mixed.js');
    const { revealControls } = require('./support/reveal-controls');
    if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3');
    const cdpClick = async (selector) => {
      const pt = await run(`(() => { const n = document.querySelector(${J(selector)}); if (!n) return null; n.scrollIntoView({ block: 'center' });
        const r = n.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
      if (!pt) return false;
      for (const type of ['mousePressed', 'mouseReleased']) await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, ...pt });
      return true;
    };
    const OLD_DIRS = ['colsWithinRow', 'rowsWithinCol', 'colMeans', 'rowMeans', 'cells'];
    const OLD_TEXT = ['Column groups within each row (simple effects)', 'Rows within each column group (simple effects)', 'Column-group means (main effect)', 'Row means (main effect)', 'Every cell vs every cell'];
    const BOTH_TEXT = ['Both simple effects: column groups within each row, and rows within each column group', 'Both main effects: column-group means, and row means'];
    const optionTexts = (selector) => run(`Array.from(document.querySelectorAll(${J(selector + ' option')})).map((o) => o.textContent)`);
    const famState = () => run(`(() => { const s = document.querySelector('#analyze-phfamily'); if (!s) return null;
      return { values: Array.from(s.options).map((o) => o.value), texts: Array.from(s.options).map((o) => o.textContent), disabled: Array.from(s.options).map((o) => o.disabled), value: s.value,
        note: (document.querySelector('#analyze-phfamily-note') || {}).textContent || null }; })()`);
    // The comparison part of the sheet: every section label after the "Multiple comparisons" heading,
    // with the rows of the table that follows it.
    const bothSheet = () => run(`(() => {
      const card = document.querySelector('.result-card'); if (!card) return null;
      const labels = Array.from(card.querySelectorAll(':scope > .section-label, .section-label'));
      const k = labels.findIndex((l) => l.textContent.startsWith('Multiple comparisons'));
      if (k < 0) return null;
      return { heading: labels[k].textContent, sections: labels.slice(k + 1).filter((l) => l.nextElementSibling && l.nextElementSibling.tagName === 'TABLE').map((l) => ({
        label: l.textContent, labelHTML: l.innerHTML,
        head: Array.from(l.nextElementSibling.tHead.rows[0].cells).map((c) => c.textContent),
        rows: Array.from(l.nextElementSibling.tBodies[0].rows).map((r) => Array.from(r.cells).map((c) => c.textContent)) })),
        text: card.textContent };
    })()`);
    const t22 = groupedTable(['Pre', 'Post'], ['WT', 'KO'], cellsOf(fx.balanced_2x2)), cm22 = t22.cellsMatrix();
    const fit22 = T.twoWayANOVA(cm22.cells, cm22.rowNames, cm22.colNames);
    const graphOf = (st, res) => st.graphs.find((g) => g.id === res.graphId || g.resultId === res.id);
    const BASE = { kind: 'twoway', rowFactor: 'Rows', colFactor: 'Columns', phmethod: 'sidak' };

    await load({ tables: [t22], results: [], graphs: [], counter: 1, active: { view: 'data', id: t22.id } });
    await openAnalysis('Two-way ANOVA');
    ok('E: the Compare list keeps its five choices in order and adds both new ones after them',
      J(await options('#analyze-phdir')) === J(OLD_DIRS.concat(['simpleBoth', 'meansBoth'])) && J(await optionTexts('#analyze-phdir')) === J(OLD_TEXT.concat(BOTH_TEXT))
      && (await run(`document.querySelector('#analyze-phdir').value`)) === 'colsWithinRow');
    await go();
    s = await state();
    ok('E: a default two-way analysis stores the same spec bytes as before', J(s.results[0].spec) === J(Object.assign({}, BASE, { phdir: 'colsWithinRow', phfamily: 'each' })));

    // Both simple effects, one family for all (the default).
    await openAnalysis('Two-way ANOVA');
    let picked = await pick('#analyze-phdir', 'simpleBoth');
    let fam = await famState();
    ok('E: Both simple effects: Families offers one family for all (recommended, selected) then one per row and per column group; the note counts 4',
      picked && !!fam && J(fam.values) === J(['all', 'each']) && fam.value === 'all' && J(fam.texts) === J(['One family for all comparisons (recommended)', 'One family per row and per column group'])
      && fam.note === 'The correction counts all 4 comparisons together.');
    await go();
    s = await state();
    let res = s.results.find((r) => r.spec.phdir === 'simpleBoth');
    const all22 = T.twoWayPosthoc(fit22, 'sidak', 'simpleBoth', { families: 'all' }).comparisons;
    const each22 = T.twoWayPosthoc(fit22, 'sidak', 'simpleBoth', { families: 'each' }).comparisons;
    ok('E: Both simple effects is stored as phdir simpleBoth with one family for all', !!res && J(res.spec) === J(Object.assign({}, BASE, { phdir: 'simpleBoth', phfamily: 'all' })));
    let sh2 = await bothSheet();
    ok('E: the sheet has one heading naming the family of 4, then one labelled table per direction with 2 comparisons each',
      !!sh2 && sh2.heading === 'Multiple comparisons: both simple effects (Šídák; one family for all 4 comparisons)'
      && J(sh2.sections.map((x) => x.label)) === J(['Columns within each Rows', 'Rows within each Columns']) && sh2.sections.every((x) => x.rows.length === 2 && x.head[0] === 'Within')
      && J(sh2.sections[0].rows.map((r) => r[0] + ': ' + r[1])) === J(['Pre: WT vs KO', 'Post: WT vs KO']) && J(sh2.sections[1].rows.map((r) => r[0] + ': ' + r[1])) === J(['WT: Pre vs Post', 'KO: Pre vs Post']));
    let gr = res && graphOf(s, res);
    ok('E: the graph carries the engine’s one-family P for all 4 comparisons (they differ from per-family P here)',
      !!gr && gr.spec.opts.sig.length === 4 && gr.spec.opts.sig.every((b, i) => close(b.p, all22[i].p)) && all22.some((c, i) => !close(c.p, each22[i].p)));
    ok('E: 2×2: all 4 brackets are shown by default, the non-significant ones labelled ns',
      !!gr && gr.spec.opts.sig.every((b) => b.on === true) && gr.spec.opts.sig.filter((b) => !b.sig).length >= 1 && gr.spec.opts.sig.filter((b) => !b.sig).every((b) => b.label === 'ns'));
    // Measure the drawn brackets: no label meets another label, a bracket line of another comparison, a bar,
    // an error bar or a point, and no bracket line crosses another one or a mark.
    if (gr) await run(`document.querySelector('#nav-tables .nav-item[data-view="graph"][data-id=${J(gr.id)}]').click()`);
    await run('new Promise((r) => setTimeout(r, 300))');
    const geo = await run(`(() => {
      const svg = Array.from(document.querySelectorAll('#graph-canvas svg')).find((x) => x.querySelector('path[data-sig]')); if (!svg) return null;
      const box = (n) => { const b = n.getBBox(); return { x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height }; };
      const segs = (p) => { const n = p.getAttribute('d').match(/-?[\\d.]+/g).map(Number); const pts = []; for (let i = 0; i < n.length; i += 2) pts.push([n[i], n[i + 1]]);
        return pts.slice(1).map((q, i) => ({ x0: Math.min(pts[i][0], q[0]), x1: Math.max(pts[i][0], q[0]), y0: Math.min(pts[i][1], q[1]), y1: Math.max(pts[i][1], q[1]) })); };
      // the drawn line of each comparison (the wide transparent click copy after it is left out)
      const brackets = Array.from(svg.querySelectorAll('path[data-sig]')).filter((p, i, all) => all.findIndex((q) => q.dataset.sig === p.dataset.sig) === i).map((p) => ({ k: +p.dataset.sig, segs: segs(p), path: box(p) }));
      const labels = Array.from(svg.querySelectorAll('text[data-sig]')).map((t) => ({ k: +t.dataset.sig, box: box(t), text: t.textContent }));
      const marks = Array.from(svg.querySelectorAll('rect[rx="1.5"], line[stroke="#1c2733"], .bar-point')).filter((n) => !n.closest('[data-sig]')).map(box);
      return { brackets, labels, marks };
    })()`);
    const hit = (a, b, pad = 0) => a.x0 < b.x1 - pad && b.x0 < a.x1 - pad && a.y0 < b.y1 - pad && b.y0 < a.y1 - pad;
    const touch = (a, b) => a.x0 <= b.x1 + 0.25 && b.x0 <= a.x1 + 0.25 && a.y0 <= b.y1 + 0.25 && b.y0 <= a.y1 + 0.25;
    const clash = geo ? [] : ['no graph'];
    if (geo) {
      geo.labels.forEach((l, i) => geo.labels.slice(i + 1).forEach((m) => { if (hit(l.box, m.box)) clash.push('labels ' + l.k + '/' + m.k); }));
      geo.labels.forEach((l) => geo.brackets.filter((b) => b.k !== l.k).forEach((b) => b.segs.forEach((g) => { if (hit(l.box, g, -0.5)) clash.push('label ' + l.k + ' on line ' + b.k); })));
      geo.brackets.forEach((b, i) => geo.brackets.slice(i + 1).forEach((c) => b.segs.forEach((g) => c.segs.forEach((h) => { if (touch(g, h)) clash.push('lines ' + b.k + '/' + c.k); }))));
      geo.labels.forEach((l) => geo.marks.forEach((m) => { if (hit(l.box, m)) clash.push('label ' + l.k + ' on a mark'); }));
      geo.brackets.forEach((b) => b.segs.forEach((g) => geo.marks.forEach((m) => { if (hit(g, m, -0.5)) clash.push('line ' + b.k + ' on a mark'); })));
    }
    if (clash.length || !geo || geo.brackets.length !== 4) console.log('bracket geometry:', geo ? `${geo.brackets.length} brackets, ${geo.labels.length} labels, ${geo.marks.length} marks; ` : '', clash.slice(0, 8).join('; '));
    ok('E: 2×2: four brackets and four labels are drawn, measured with no overlap between them or with the bars, error bars and points',
      !!geo && geo.brackets.length === 4 && geo.labels.length === 4 && geo.marks.length >= 4 && clash.length === 0);
    // A user's switch on the graph's Comparisons shown list survives re-running the analysis.
    let switched = false;
    try {
      await revealControls(win, '#graph-comparisons .sig-list');
      switched = await cdpClick('#graph-comparisons .sig-list input[type=checkbox]');
    } catch (e) { switched = false; }
    await run('new Promise((r) => setTimeout(r, 100))');
    s = await state(); gr = res && graphOf(s, res);
    ok('E: the first bracket is switched off with a real click on Comparisons shown', switched && !!gr && gr.spec.opts.sig[0].on === false && gr.spec.opts.sig.slice(1).every((b) => b.on));
    await openAnalysis('Two-way ANOVA');
    await pick('#analyze-phdir', 'simpleBoth');
    ok('E: re-running Both simple effects opens the existing result', (await run(`document.querySelector('#analyze-go').textContent`)) === 'Open existing result');
    await go();
    s = await state(); gr = res && graphOf(s, res);
    ok('E: the switch survives the re-run', !!gr && s.results.length === 2 && gr.spec.opts.sig[0].on === false && gr.spec.opts.sig.slice(1).every((b) => b.on));

    // One family per row and per column group; moving the Compare choice sets each choice's default.
    await openAnalysis('Two-way ANOVA');
    await choose('#analyze-phfamily', 'all');                   // colsWithinRow, one family for all
    await choose('#analyze-phdir', 'rowsWithinCol');
    const keptAll = (await famState())?.value === 'all';
    await pick('#analyze-phdir', 'simpleBoth');
    const intoBoth = (await famState())?.value === 'all';
    await choose('#analyze-phfamily', 'each');
    await pick('#analyze-phdir', 'meansBoth');
    fam = await famState();
    const toMeans = fam?.value === 'all' && J(fam?.texts) === J(['One family for all comparisons (recommended)', 'One family per factor']) && fam?.note === 'The correction counts all 2 comparisons together.';
    await pick('#analyze-phdir', 'simpleBoth');
    await choose('#analyze-phfamily', 'each');
    await choose('#analyze-phdir', 'colsWithinRow');
    const outOfBoth = (await famState())?.value === 'each';
    ok('E: Families follows the Compare choice: kept between the two within directions, the new choice’s default on entering or leaving it',
      keptAll && intoBoth && toMeans && outOfBoth);
    await pick('#analyze-phdir', 'simpleBoth');
    await choose('#analyze-phfamily', 'each');
    fam = await famState();
    ok('E: one family per row and per column group says how the correction is applied', fam?.value === 'each' && fam?.note === 'The correction is applied separately within each row and within each column group (4 comparisons in all).');
    await go();
    s = await state();
    res = s.results.find((r) => r.spec.phdir === 'simpleBoth' && r.spec.phfamily === 'each');
    gr = res && graphOf(s, res);
    sh2 = await bothSheet();
    ok('E: one family per row and per column group is a separate analysis with per-family P and its own heading and note',
      !!res && !!gr && gr.spec.opts.sig.every((b, i) => close(b.p, each22[i].p)) && sh2?.heading === 'Multiple comparisons: both simple effects (Šídák; one family per row and per column group)'
      && sh2.text.includes('Each family holds a single comparison'));

    // Both main effects: 2 comparisons, no brackets, the note for main-effect comparisons.
    await openAnalysis('Two-way ANOVA');
    await pick('#analyze-phdir', 'meansBoth');
    await go();
    s = await state();
    res = s.results.find((r) => r.spec.phdir === 'meansBoth');
    gr = res && graphOf(s, res);
    sh2 = await bothSheet();
    const means22 = T.twoWayPosthoc(fit22, 'sidak', 'meansBoth', { families: 'all' }).comparisons;
    ok('E: Both main effects: 2 comparisons in two labelled tables, one family for both, the engine’s P on the sheet',
      !!res && J(res.spec) === J(Object.assign({}, BASE, { phdir: 'meansBoth', phfamily: 'all' })) && !!sh2
      && sh2.heading === 'Multiple comparisons: both main effects (Šídák; one family for all 2 comparisons)'
      && J(sh2.sections.map((x) => x.label)) === J(['Columns means (main effect, averaged over Rows)', 'Rows means (main effect, averaged over Columns)'])
      && sh2.sections.every((x) => x.rows.length === 1) && means22.length === 2 && means22.every((c) => Math.abs(c.p - Math.min(1, 1 - Math.pow(1 - c.pRaw, 2))) < 1e-12));
    ok('E: Both main effects draws no brackets and says why', !!gr && (gr.spec.opts.sig || []).length === 0 && /no single bar represents them/.test(gr.spec.opts.sigNote || ''));

    // Dunnett: the new choices are offered disabled, with the reason; Tukey keeps one family per set.
    await openAnalysis('Two-way ANOVA');
    await pick('#analyze-phdir', 'simpleBoth');
    await choose('#analyze-phmethod', 'dunnett');
    const dn = await run(`Array.from(document.querySelectorAll('#analyze-phdir option')).filter((o) => o.value === 'simpleBoth' || o.value === 'meansBoth').map((o) => ({ d: o.disabled, t: o.textContent }))`);
    ok('E: with Dunnett both new choices are disabled with " — not with Dunnett", and Compare falls back to a single direction it can compute',
      dn.length === 2 && dn.every((o, i) => o.d && o.t === BOTH_TEXT[i] + ' — not with Dunnett') && (await run(`document.querySelector('#analyze-phdir').value`)) === 'colsWithinRow');
    // The move is said in a note directly under the Compare row, until Method or Compare changes again.
    const movedNote = () => run(`(() => { const n = document.querySelector('#analyze-phdir-moved'); const row = document.querySelector('#analyze-phdir')?.closest('.opt-row');
      return n ? { text: n.textContent, note: n.classList.contains('note'), under: !!row && row.nextElementSibling === n } : null; })()`);
    const movedText = (opt) => `Dunnett compares each level with one control, so Compare was set to “${opt}”. Choose another method to compare both directions.`;
    let mv = await movedNote();
    ok('E: moving Compare for Dunnett is said in a note directly under the Compare row', !!mv && mv.note && mv.under && mv.text === movedText(OLD_TEXT[0]));
    await choose('#analyze-phfamily', 'each'); // re-renders the dialog
    const keptOnControl = !!(await movedNote());
    await choose('#analyze-phdir', 'rowsWithinCol');
    ok('E: the move note stays through other choices and goes when Compare changes', keptOnControl && (await movedNote()) === null);
    await choose('#analyze-phmethod', 'sidak');
    await pick('#analyze-phdir', 'meansBoth');
    await choose('#analyze-phmethod', 'dunnett');
    mv = await movedNote();
    const meansMoved = !!mv && mv.under && mv.text === movedText(OLD_TEXT[2]) && (await run(`document.querySelector('#analyze-phdir').value`)) === 'colMeans';
    await choose('#analyze-phmethod', 'bonferroni');
    const goneOnMethod = (await movedNote()) === null;
    await choose('#analyze-phmethod', 'dunnett');
    ok('E: Both main effects moves to column-group means with the note; a Method change removes it and Dunnett without a move shows none',
      meansMoved && goneOnMethod && (await movedNote()) === null);
    await choose('#analyze-phmethod', 'tukey');
    await pick('#analyze-phdir', 'simpleBoth');
    fam = await famState();
    ok('E: with Tukey the family stays one per row and per column group, one for all disabled with the reason', fam?.value === 'each' && fam?.disabled[0] === true && fam?.texts[0].endsWith(' — not with Tukey'));
    await go();
    s = await state();
    res = s.results.find((r) => r.spec.phdir === 'simpleBoth' && r.spec.phmethod === 'tukey');
    gr = res && graphOf(s, res);
    const tk22 = T.twoWayPosthoc(fit22, 'tukey', 'simpleBoth').comparisons;
    ok('E: Tukey with both simple effects computes the engine’s per-family Tukey P', !!res && res.spec.phfamily === 'each' && !!gr && gr.spec.opts.sig.every((b, i) => close(b.p, tk22[i].p)));
    // A saved spec that somehow holds Dunnett with a new direction computes Šídák and says so.
    await load({ tables: [t22], results: [{ id: 'r-dn', tableId: t22.id, kind: 'twoway', name: 'Two-way ANOVA', spec: Object.assign({}, BASE, { phmethod: 'dunnett', phcontrol: 0, phdir: 'simpleBoth', phfamily: 'all' }) }], graphs: [], counter: 5, active: { view: 'result', id: 'r-dn' } });
    sh2 = await bothSheet();
    ok('E: a saved Dunnett with both simple effects is computed with Šídák, named so, with a warning',
      !!sh2 && sh2.heading === 'Multiple comparisons: both simple effects (Šídák; one family for all 4 comparisons)' && sh2.text.includes('computed with Šídák instead'));

    // No interaction term: only main effects, and both simple effects are answered with both main effects.
    await load({ tables: [t22], results: [], graphs: [], counter: 1, active: { view: 'data', id: t22.id } });
    await openAnalysis('Two-way ANOVA');
    await choose('#analyze-interaction', 'additive');
    ok('E: without an interaction the Compare list offers both main effects beside the two single ones', J(await options('#analyze-phdir')) === J(['colMeans', 'rowMeans', 'meansBoth']));
    await load({ tables: [t22], results: [{ id: 'r-add2', tableId: t22.id, kind: 'twoway', name: 'Two-way ANOVA', spec: Object.assign({}, BASE, { interaction: false, phdir: 'simpleBoth', phfamily: 'all' }) }], graphs: [], counter: 5, active: { view: 'result', id: 'r-add2' } });
    sh2 = await bothSheet();
    const add22 = T.twoWayPosthoc(T.twoWayANOVA(cm22.cells, cm22.rowNames, cm22.colNames, { interaction: false }), 'sidak', 'meansBoth').comparisons;
    ok('E: a no-interaction analysis asking for both simple effects is answered with both main effects, and says why',
      !!sh2 && sh2.heading.startsWith('Multiple comparisons: both main effects') && sh2.sections.length === 2 && sh2.text.includes('need an interaction term') && add22.length === 2);

    // 3×3: 18 comparisons, more than 8, so today's rule: significant ones, at most 8.
    const t33 = groupedTable(['r1', 'r2', 'r3'], ['c1', 'c2', 'c3'], g33), cm33 = t33.cellsMatrix();
    await runTwoWay(t33, () => pick('#analyze-phdir', 'simpleBoth'));
    s = await state();
    res = s.results.find((r) => r.spec.phdir === 'simpleBoth');
    gr = res && graphOf(s, res);
    const c33 = T.twoWayPosthoc(T.twoWayANOVA(cm33.cells, cm33.rowNames, cm33.colNames), 'sidak', 'simpleBoth').comparisons;
    let shown33 = 0; const on33 = c33.map((c) => { const on = c.sig && shown33 < 8; if (on) shown33++; return on; });
    ok('E: 3×3 Both simple effects has 18 comparisons and shows only the significant ones, at most 8',
      !!gr && c33.length === 18 && gr.spec.opts.sig.length === 18 && J(gr.spec.opts.sig.map((b) => b.on)) === J(on33) && on33.some((v) => !v) && on33.some((v) => v));

    // Repeated measures and the mixed-effects model offer and compute both choices.
    for (const [what, setup] of [['repeated measures', null], ['mixed-effects model', () => choose('#analyze-rm-method', 'mixed')]]) {
      await load({ tables: [t22], results: [], graphs: [], counter: 1, active: { view: 'data', id: t22.id } });
      await openAnalysis('Two-way ANOVA');
      await run(`document.querySelector('#analyze-repeat-rows').click()`);
      if (setup) await setup();
      const offered = J(await options('#analyze-phdir')) === J(OLD_DIRS.concat(['simpleBoth', 'meansBoth']));
      await pick('#analyze-phdir', 'simpleBoth');
      const rmNote = (await famState())?.note;
      await choose('#analyze-phfamily', 'each');
      const rmNoteEach = (await famState())?.note;
      await choose('#analyze-phfamily', 'all');
      ok(`E: ${what}: the Families note states no number (the engine can drop a comparison it cannot form)`,
        rmNote === 'The correction counts all the comparisons together; the result states how many.' && !!rmNoteEach && !/\d/.test(rmNoteEach));
      await go();
      s = await state();
      res = s.results.find((r) => r.spec.phdir === 'simpleBoth');
      const counted = await bothSheet();
      ok(`E: ${what}: the heading's count is the number of comparisons in the tables`, !!counted && counted.sections.length === 2
        && counted.heading.includes('one family for all ' + counted.sections.reduce((n, x) => n + x.rows.length, 0) + ' comparisons'));
      gr = res && graphOf(s, res);
      const sg = t22.subcolumnGrid();
      const rmModel = res ? M.twoWayRepeated(sg.grid, sg.rowNames, sg.colNames, { matching: res.spec.matching, method: res.spec.rmMethod || 'auto', sphericity: !!res.spec.sphericity }) : null;
      const rmExp = rmModel ? M.twoWayRepeatedPosthoc(rmModel, 'sidak', 'simpleBoth', { families: 'all' }).comparisons : [];
      sh2 = await bothSheet();
      ok(`E: ${what} offers both new choices and computes both simple effects in one family of 4`,
        offered && !!res && res.spec.matching === 'rows' && (what === 'repeated measures' || res.spec.rmMethod === 'mixed') && !!gr && rmExp.length === 4
        && gr.spec.opts.sig.length === 4 && gr.spec.opts.sig.every((b, i) => close(b.p, rmExp[i].p)) && sh2?.heading === 'Multiple comparisons: both simple effects (Šídák; one family for all 4 comparisons)'
        && sh2.sections.length === 2 && sh2.sections.every((x) => x.head.includes('df')));
    }

    // Save → reopen → data edit: the choice is kept and the comparisons are recomputed.
    await load({ tables: [t22], results: [], graphs: [], counter: 1, active: { view: 'data', id: t22.id } });
    await openAnalysis('Two-way ANOVA');
    await pick('#analyze-phdir', 'simpleBoth');
    await go();
    const saved = await run('window.StatLab.getStateJSON()');
    await load({ tables: [], results: [], graphs: [], counter: 1, active: null });
    await load(JSON.parse(saved));
    s = await state();
    ok('E: after save and reopen the analysis is still Both simple effects with one family for all', s.results.length === 1 && s.results[0].spec.phdir === 'simpleBoth' && s.results[0].spec.phfamily === 'all');
    const edited = cm22.cells.map((row) => row.map((c, j) => c.map((v) => (j === 1 ? v * 1.5 : v))));
    const tEdit = groupedTable(['Pre', 'Post'], ['WT', 'KO'], edited);
    await run(`document.querySelector('#nav-tables .nav-item[data-view="data"]').click();
      (() => { const data = new DataTransfer(); data.setData('text/plain', ${J(tEdit.rows.slice(0, 2).map((r) => r.join('\t')).join('\n'))});
      document.querySelector('.sheet-wrap').dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data })); })()`);
    s = await state();
    const cmE = tEdit.cellsMatrix();
    const expE = T.twoWayPosthoc(T.twoWayANOVA(cmE.cells, cmE.rowNames, cmE.colNames), 'sidak', 'simpleBoth', { families: 'all' }).comparisons;
    gr = graphOf(s, s.results[0]);
    ok('E: a data edit keeps Both simple effects and recomputes its 4 comparisons', J(s.tables[0].rows.slice(0, 2)) === J(tEdit.rows.slice(0, 2)) && s.results[0].spec.phdir === 'simpleBoth'
      && !!gr && gr.spec.opts.sig.length === 4 && gr.spec.opts.sig.every((b, i) => close(b.p, expE[i].p)) && expE.some((c, i) => !close(c.p, all22[i].p)));
  }

  // ---- 95% intervals: two-way comparisons show them; methods without intervals say why ----
  // Read defensively, so on older bytes each check fails by name.
  {
    const noteText = () => run(`(() => { const n = document.querySelector('.result-card .no-interval-note'); return n ? n.textContent : null; })()`);
    const dialogNote = (id) => run(`(() => { const n = document.getElementById(${J(id)}); return n ? n.textContent : null; })()`);
    const WHY = (name) => 'No 95% confidence intervals. ' + name + ' is a step-down method: the bar each comparison must clear depends on where its P value ranks among the others, so no confidence interval matches it.';
    const ALL_PAIRS = ' For intervals, choose Tukey, Šídák or Bonferroni.';
    await fixture('column', names, colRows);
    await openAnalysis('One-way ANOVA');
    await choose('#analyze-method', 'holm-sidak');
    ok('CI: the one-way dialog says Holm-Šídák has no intervals and names the methods that do', (await dialogNote('analyze-method-ci-note')) === WHY('Holm-Šídák') + ALL_PAIRS);
    await choose('#analyze-method', 'tukey');
    ok('CI: no such note for Tukey', (await dialogNote('analyze-method-ci-note')) === null);
    await choose('#analyze-method', 'snk');
    await capture('1-oneway-dialog-newman-keuls', '#analyze-method');
    ok('CI: Newman-Keuls says why it has no intervals, in its own words, and its hint no longer repeats it',
      (await dialogNote('analyze-method-ci-note')) === 'No 95% confidence intervals. Newman-Keuls sets each pair’s bar by how many of the ordered means the pair spans, so no confidence interval matches it.' + ALL_PAIRS
      && !((await dialogNote('analyze-method-hint')) || 'confidence').includes('confidence'));
    await choose('#analyze-family', 'control');
    await choose('#analyze-method', 'fdr-bh');
    ok('CI: each vs a control with FDR names Dunnett, Šídák or Bonferroni', (await dialogNote('analyze-method-ci-note')) === 'No 95% confidence intervals. False discovery rate methods give q values, not confidence intervals. For intervals, choose Dunnett, Šídák or Bonferroni.');
    await choose('#analyze-family', 'all');
    await choose('#analyze-method', 'holm-sidak');
    await go();
    await capture('2-oneway-result-holm-sidak', '.result-card table.posthoc');
    ok('CI: the one-way Holm-Šídák table has no CI column, and the note right under it says why', !((await tableRows('.result-card table.posthoc thead tr'))[0] || ['95% CI']).includes('95% CI')
      && (await noteText()) === WHY('Holm-Šídák') + ALL_PAIRS
      && (await run(`(() => { const t = document.querySelector('.result-card table.posthoc'); return !!t && !!t.nextElementSibling && t.nextElementSibling.classList.contains('no-interval-note'); })()`)));
    await fixture('column', names, colRows);
    await openAnalysis('Kruskal-Wallis');
    ok('CI: no interval note for Kruskal-Wallis comparisons, which give P values only', (await options('#analyze-method')).includes('holm-sidak') && (await dialogNote('analyze-method-ci-note')) === null);
    await go();
    ok('CI: nor under its table', (await noteText()) === null);

    const tw = groupedTable(['Pre', 'Post'], ['WT', 'KO', 'DKO'], [[[4.1, 5.2, 4.8], [6.3, 7.1, 6.6], [5.0, 5.9, 6.4]], [[4.6, 5.0, 5.3], [8.2, 7.7, 8.9], [6.1, 6.8, 5.7]]]);
    const cmx = tw.cellsMatrix();
    const fit = T.twoWayANOVA(cmx.cells, cmx.rowNames, cmx.colNames);
    const twoWayTable = () => run(`(() => {
      const t = Array.from(document.querySelectorAll('.result-card table.stats')).find((x) => x.tHead && x.tHead.rows[0].cells[0].textContent === 'Within');
      return t ? { head: Array.from(t.tHead.rows[0].cells).map((c) => c.textContent), rows: Array.from(t.tBodies[0].rows).map((r) => Array.from(r.cells).map((c) => c.textContent)),
        next: t.nextElementSibling ? t.nextElementSibling.className : '' } : null;
    })()`);
    await runTwoWay(tw, async () => { await choose('#analyze-phmethod', 'sidak'); });
    await capture('3-twoway-result-sidak', 'twoway');
    let tt = await twoWayTable();
    const exp = T.twoWayPosthoc(fit, 'sidak', 'colsWithinRow', { families: 'each' }).comparisons;
    ok('CI: the two-way Šídák table shows a 95% CI column after Mean diff', J(tt && tt.head) === J(['Within', 'Comparison', 'Mean diff', '95% CI', 't', 'P (adj)', '']));
    ok('CI: each two-way interval is the engine’s Šídák interval', !!tt && exp.length === tt.rows.length && exp.every((c, i) => tt.rows[i][3] === `${numF(c.ci95lo, 3)} – ${numF(c.ci95hi, 3)}`));
    ok('CI: no interval note with Šídák', (await noteText()) === null);
    await runTwoWay(tw, async () => {
      await choose('#analyze-phmethod', 'holm-sidak');
      await capture('4-twoway-dialog-holm-sidak', '#analyze-phmethod');
      // Under Method: first the method's role (the same place in every dialog), then this note.
      ok('CI: the two-way dialog says Holm-Šídák has no intervals, right under Method, its role and what it assumes about related comparisons', (await dialogNote('analyze-phmethod-ci-note')) === WHY('Holm-Šídák') + ALL_PAIRS
        && J(await run(`(() => { const r = document.getElementById('analyze-phmethod').closest('.opt-row'); const a = r && r.nextElementSibling; const b = a && a.nextElementSibling; const c = b && b.nextElementSibling; return [a && a.id, b && b.id, c && c.id]; })()`)) === J(['analyze-phmethod-role', 'analyze-phmethod-related', 'analyze-phmethod-ci-note']));
      await choose('#analyze-phmethod', 'sidak');
      ok('CI: the two-way dialog note goes away for Šídák', (await dialogNote('analyze-phmethod-ci-note')) === null);
      await choose('#analyze-phmethod', 'holm-sidak');
    });
    await capture('5-twoway-result-holm-sidak', 'twoway');
    tt = await twoWayTable();
    ok('CI: the two-way Holm-Šídák table has no 95% CI column', !!tt && !tt.head.includes('95% CI'));
    ok('CI: and the note right under it says why', !!tt && tt.next.includes('no-interval-note') && (await noteText()) === WHY('Holm-Šídák') + ALL_PAIRS);
    await runTwoWay(tw, async () => { await run(`document.querySelector('#analyze-repeat-rows').click()`); await choose('#analyze-phmethod', 'tukey'); });
    tt = await twoWayTable();
    const ciAt = tt ? tt.head.indexOf('95% CI') : -1;
    ok('CI: the repeated-measures two-way Tukey table shows a 95% CI on every row', ciAt === 3 && tt.rows.length > 0 && tt.rows.every((r) => / – /.test(r[ciAt])));
  }

  // ---- Dunn's multiple comparisons test: Dunn's test with Bonferroni, under the name Prism gives it ----
  // The stored value stays 'bonferroni'; only the name in the dialog and on the sheet changes.
  {
    const labelOf = (v) => run(`(() => { const o = Array.from(document.querySelectorAll('#analyze-method option')).find((x) => x.value === ${J(v)}); return o ? o.textContent : null; })()`);
    const hintText = () => run(`(() => { const n = document.getElementById('analyze-method-hint'); return n ? n.textContent : null; })()`);
    const NAME = 'Dunn’s multiple comparisons test (Bonferroni)';
    await fixture('column', names, colRows);
    await openAnalysis('Kruskal-Wallis');
    ok('Dunn: after Kruskal-Wallis, Bonferroni is listed as Dunn’s multiple comparisons test', (await labelOf('bonferroni')) === NAME);
    // Holm-Šídák, the default, is the recommended correction after a rank test (Guidance.METHODS).
    ok('Dunn: the other choices keep their names', (await labelOf('holm-sidak')) === 'Holm-Šídák (recommended)' && (await labelOf('none')) === 'Uncorrected Dunn’s (no correction)');
    await choose('#analyze-method', 'bonferroni');
    await capture('6-kruskal-dialog-bonferroni', '#analyze-method');
    ok('Dunn: choosing it says it is what Prism reports as Dunn’s multiple comparisons test',
      (await hintText()) === 'Each pair’s Dunn test, with its P value multiplied by the number of comparisons (Bonferroni). Prism reports this as Dunn’s multiple comparisons test.');
    await choose('#analyze-pairtest', 'mannwhitney');
    ok('Dunn: with a Mann-Whitney test for each pair the same choice is plain Bonferroni', (await labelOf('bonferroni')) === 'Bonferroni' && (await hintText()) === null);
    await choose('#analyze-pairtest', 'dunn');
    await choose('#analyze-method', 'bonferroni');
    await go();
    await capture('7-kruskal-result-bonferroni', '.result-card table.posthoc');
    const st = await state(), exp = T.dunnPosthoc(T.kruskalWallis(groups), 'bonferroni').comparisons;
    const rws = await tableRows('.result-card table.posthoc tbody tr');
    ok('Dunn: it is stored as before, as Dunn’s test with Bonferroni', J(st.results[st.results.length - 1].spec) === J({ kind: 'kruskal', posthoc: 'bonferroni' }));
    // P values are compared as shown: four decimals, or a bound (a P capped at 1 shows as > 0.9999).
    const shown = (p) => (p < 0.0001 ? '< 0.0001' : p > 0.9999 ? '> 0.9999' : p.toFixed(4));
    ok('Dunn: the sheet is headed Dunn’s multiple comparisons test', (await cardText()).includes("Dunn's multiple comparisons test (Bonferroni)"));
    ok('Dunn: each P is the raw P times the number of comparisons, at most 1, as shown on the sheet (one of them capped)',
      exp.length === 6 && rws.length === 6 && exp.some((c) => c.p === 1)
      && exp.every((c, i) => Math.abs(c.p - Math.min(1, c.pRaw * 6)) <= 1e-15 && rws[i][rws[i].length - 2] === shown(c.p)));
    await fixture('column', ['Base', 'Wk1', 'Wk2', 'Wk3'], RM);
    await openAnalysis('Friedman test');
    ok('Dunn: after the Friedman test too', (await labelOf('bonferroni')) === NAME);
    await fixture('column', names, colRows);
    await openAnalysis('One-way ANOVA');
    ok('Dunn: after one-way ANOVA, Bonferroni keeps its own name', (await labelOf('bonferroni')) === 'Bonferroni');
  }

  // ---- M4: Welch's ANOVA as a chosen test (spec.equalSD: false; project version 27) ----
  {
    const SA = require('../js/stat-advice.js'), GD = require('../js/guidance.js');
    const val = (sel) => run(`(document.querySelector(${JSON.stringify(sel)}) || {}).value || null`);
    const optTexts = (sel) => run(`Array.from(document.querySelectorAll(${JSON.stringify(sel + ' option')})).map((o) => o.textContent)`);
    const sdRow = () => run(`(() => { const s = document.querySelector('#analyze-equal-sd'); if (!s) return null; const row = s.closest('.opt-row'), lab = row.querySelector('label');
      const role = document.querySelector('#analyze-equal-sd-role'), fam = document.querySelector('#analyze-family');
      return { label: lab.textContent, forId: lab.htmlFor, aboveFamily: row.nextElementSibling === role && role.nextElementSibling === fam.closest('.opt-row'),
        role: role ? { tier: role.dataset.tier, text: role.textContent, cls: role.className } : null }; })()`);
    const roleText = (r) => GD.TIERS[r.tier] + '. ' + r.why;
    const panelText = () => run(`(document.querySelector('#analyze-data-check') || {}).textContent || ''`);
    const W_NAMES = ['Control', 'Drug A', 'Drug B'], W_COLS = [[10.1, 9.8, 10.4, 10.0, 9.7, 10.3], [10.5, 10.9, 10.4, 10.8, 10.6, 10.7], [4, 25, 8, 20]];
    const wRows = Array.from({ length: 6 }, (_, r) => W_COLS.map((c) => c[r]));
    const wGroups = W_COLS.map((values, i) => ({ name: W_NAMES[i], values })), wav = T.oneWayANOVA(wGroups);
    const EQ_COLS = [[22, 24, 21, 25, 23], [30, 28, 31, 27, 29], [26, 25, 27, 24, 28]];
    const SD_TEXTS = ['Assume equal SDs (ordinary ANOVA)', 'Don’t assume equal SDs (Welch’s ANOVA)'];

    // Equal n: the ordinary ANOVA is Recommended and selected.
    await fixture('column', ['A', 'B', 'C'], Array.from({ length: 5 }, (_, r) => EQ_COLS.map((c) => c[r])));
    await openAnalysis('One-way ANOVA');
    let row = await sdRow();
    ok('M4: one-way ANOVA has a Standard deviations row, its label bound to the select, its role line under it, directly above Comparisons',
      !!row && row.label === 'Standard deviations' && row.forId === 'analyze-equal-sd' && row.aboveFamily && /\bmethod-role\b/.test(row.role.cls));
    const eqRoles = SA.sdChoiceRoles(SA.profile(EQ_COLS.map((values, i) => ({ name: 'G' + i, values }))));
    ok('M4: equal n: “Assume equal SDs (ordinary ANOVA)” is selected and labelled recommended; its role line gives Prism’s default',
      J(await options('#analyze-equal-sd')) === J(['equal', 'welch']) && J(await optTexts('#analyze-equal-sd')) === J([SD_TEXTS[0] + ' (recommended)', SD_TEXTS[1]])
      && (await val('#analyze-equal-sd')) === 'equal' && row.role.tier === 'recommended' && row.role.text === roleText(eqRoles.equal)
      && row.role.text === 'Recommended. Prism’s default; with very small groups Welch’s ANOVA loses power.');
    ok('M4: a new ordinary ANOVA offers the pooled-SD methods only, Tukey first', J(await options('#analyze-method')) === J(SA.comparisonMethods('anova', 'all', { equalSD: true }))
      && (await val('#analyze-method')) === 'tukey' && J(await options('#analyze-family')) === J(['all', 'control', 'custom', 'trend', 'none']));
    await go();
    let s = await state();
    ok('M4: an ordinary ANOVA run with the default stores exactly the spec older versions stored (no equalSD key)', J(s.results[0].spec) === J({ kind: 'anova', posthoc: 'tukey' }));

    // Unequal n, variance ratio far above 1.5: Welch's ANOVA is labelled recommended, the default does not move.
    await fixture('column', W_NAMES, wRows);
    await openAnalysis('One-way ANOVA');
    row = await sdRow();
    const wRoles = SA.sdChoiceRoles(SA.profile(wGroups));
    ok('M4: unequal n and spreads: Welch’s ANOVA is labelled recommended, the ordinary ANOVA stays selected, its role line Use with care with the ratio',
      J(await optTexts('#analyze-equal-sd')) === J([SD_TEXTS[0], SD_TEXTS[1] + ' (recommended)']) && (await val('#analyze-equal-sd')) === 'equal'
      && row.role.tier === 'care' && row.role.text === roleText(wRoles.equal) && /variance ratio of 2788\.1/.test(row.role.text));
    ok('M4: the panel points to Welch’s ANOVA while the ordinary ANOVA is chosen', (await panelText()).includes('can mislead. Choose “Don’t assume equal SDs” (Welch’s ANOVA) under Standard deviations.'));
    ok('M4: the pooled methods are Use with care pointing to Welch’s ANOVA, none recommended', !(await optTexts('#analyze-method')).some((t) => t.endsWith('(recommended)'))
      && (await run(`document.querySelector('#analyze-method-role').textContent`)).endsWith('choose “Don’t assume equal SDs” above.'));
    await choose('#analyze-equal-sd', 'welch');
    row = await sdRow();
    ok('M4: choosing Welch’s ANOVA: its role line is Recommended with the ratio; the lists change to every pair, control, chosen pairs and none, and Dunnett T3, Games-Howell, Tamhane T2',
      (await val('#analyze-equal-sd')) === 'welch' && row.role.tier === 'recommended' && row.role.text === roleText(wRoles.welch)
      && J(await options('#analyze-family')) === J(['all', 'control', 'custom', 'none']) && J(await options('#analyze-method')) === J(['dunnett-t3', 'games-howell', 'tamhane-t2'])
      && (await val('#analyze-method')) === 'dunnett-t3' && (await optTexts('#analyze-method'))[0].endsWith('(recommended)'));
    ok('M4: with Welch’s ANOVA chosen the panel says nothing more about it', !(await panelText()).includes('Choose “Don’t assume equal SDs”') && (await panelText()).includes('Spreads differ'));
    await choose('#analyze-family', 'control');
    ok('M4: Welch’s ANOVA, each vs a control: Dunnett T3 and Tamhane T2', J(await options('#analyze-method')) === J(['dunnett-t3', 'tamhane-t2']));
    await choose('#analyze-family', 'all');
    await choose('#analyze-method', 'games-howell');
    await choose('#analyze-equal-sd', 'equal');
    ok('M4: a method the ordinary list does not hold falls back to its first (Games-Howell → Tukey)', (await val('#analyze-method')) === 'tukey');
    await choose('#analyze-method', 'holm-sidak');
    await choose('#analyze-equal-sd', 'welch');
    ok('M4: a method Welch’s list does not hold falls back to its first (Holm-Šídák → Dunnett T3)', (await val('#analyze-method')) === 'dunnett-t3');
    await choose('#analyze-equal-sd', 'equal');
    await choose('#analyze-family', 'trend');
    await choose('#analyze-equal-sd', 'welch');
    ok('M4: switching to Welch’s ANOVA with linear trend chosen falls back to every pair', (await val('#analyze-family')) === 'all' && (await val('#analyze-method')) === 'dunnett-t3');
    await go();
    s = await state();
    const wr = s.results[s.results.length - 1];
    ok('M4: Welch’s ANOVA stores equalSD: false with its method', J(wr.spec) === J({ kind: 'anova', posthoc: 'dunnett-t3', equalSD: false }));
    const text = await cardText();
    const exp = T.posthoc(wav, 'dunnett-t3').comparisons, gsig = s.graphs.find((g) => g.resultId === wr.id).spec.opts.sig;
    ok('M4: the result is named Welch’s ANOVA, and so is its card', wr.name === 'Welch’s ANOVA' && (await run(`document.querySelector('.result-card').firstElementChild.textContent`)).includes('Welch’s ANOVA'));
    ok('M4: the verdict comes from Welch’s P (0.0154, significant) where the ordinary ANOVA’s P is 0.38',
      wav.p > 0.05 && wav.welch.p < 0.05 && (await run(`document.querySelector('.result-card .verdict').className`)).includes('sig')
      && (await run(`document.querySelector('.result-card .verdict').textContent`)).includes('At least one group mean differs significantly (Welch’s ANOVA, not assuming equal SDs).')
      && (await run(`document.querySelector('.result-card .verdict').textContent`)).includes('p = 0.0154'));
    const firstStats = await tableRows('.result-card table.stats tbody tr');
    ok('M4: the statistics table leads with Welch’s F and its two df, then its P', firstStats[0][0] === 'Welch’s F' && firstStats[0][1] === `F(2, ${wav.welch.df2.toFixed(1).replace(/\.0$/, '')}) = ${wav.welch.F.toFixed(4)}`.replace(/(\.\d*?)0+$/, '$1') || (firstStats[0][0] === 'Welch’s F' && firstStats[0][1].startsWith('F(2, ') && firstStats[1][0] === 'P value' && firstStats[1][1].startsWith('0.0154')));
    ok('M4: the ordinary ANOVA stays on the sheet under a label saying it assumes equal SDs, with its effect sizes', text.includes('Ordinary one-way ANOVA (assumes equal SDs)') && text.includes('R² (η²)') && text.includes('Brown–Forsythe ANOVA (does not assume equal variances)'));
    ok('M4: the comparisons are Dunnett T3’s, on the sheet and the graph', text.includes('Post-hoc: Dunnett T3') && gsig.length === 3 && gsig.every((b, i) => close(b.p, exp[i].p)));
    // Save → reopen → recompute.
    const saved = await state();
    await load(saved);
    await run(`document.querySelector('#nav-tables .nav-item[data-view="result"], .nav-item[data-view="result"]').click()`);
    const re = await state(), rr = re.results.find((r) => r.id === wr.id);
    ok('M4: equalSD: false survives save and reopen, and recomputes as Welch’s ANOVA', J(rr.spec) === J(wr.spec) && (await cardText()).includes('Welch’s F')
      && re.graphs.find((g) => g.resultId === wr.id).spec.opts.sig.every((b, i) => close(b.p, exp[i].p)));
    // The same table: an ordinary ANOVA and a Welch's ANOVA are two analyses.
    await openAnalysis('One-way ANOVA');
    ok('M4: on the same table the ordinary ANOVA is a new analysis, not the existing Welch’s ANOVA', !(await run(`document.querySelector('#analyze-go').textContent`)).includes('Open existing'));
    await choose('#analyze-equal-sd', 'welch');
    ok('M4: choosing Welch’s ANOVA with Dunnett T3 again finds the existing analysis', (await run(`document.querySelector('#analyze-go').textContent`)).includes('Open existing'));
    await go();
    ok('M4: running it again opens the existing Welch’s ANOVA, no copy', (await state()).results.length === re.results.length);
    // Edited data: the analysis recomputes as Welch's ANOVA.
    const edited = JSON.parse(JSON.stringify(await state()));
    edited.tables[0].rows[0][2] = '30';
    await load(edited);
    const g2 = W_COLS.map((c, i) => ({ name: W_NAMES[i], values: i === 2 ? [30, 25, 8, 20] : c })), e2 = T.posthoc(T.oneWayANOVA(g2), 'dunnett-t3').comparisons;
    await run(`document.querySelector('.nav-item[data-view="result"]').click()`);
    const st2 = await state(), shownP = (p) => (p < 0.0001 ? '< 0.0001' : p > 0.9999 ? '> 0.9999' : p.toFixed(4));
    const rws2 = await tableRows('.result-card table.posthoc tbody tr');
    ok('M4: on edited data the analysis recomputes as Welch’s ANOVA with its method', J(st2.results.find((r) => r.id === wr.id).spec) === J(wr.spec)
      && (await cardText()).includes('Welch’s F') && rws2.length === 3 && e2.every((c, i) => rws2[i][rws2[i].length - 2] === shownP(c.p))
      && e2.some((c, i) => Math.abs(c.p - exp[i].p) > 1e-4));
    // Ordinary one-way sheets (no equalSD) are character for character what the tree before M4 showed:
    // SHA-256 of the card's outerHTML recorded on that tree (gate-m3, HEAD faaa8be).
    const OLD_ONEWAY_SHEETS = {
      'W-tukey': '4c1a5e9636e2d9152c9657671b614d2bbcf08f9f6b1b346bd0853db8ee16a98b', 'W-dunnett': 'ddf7522aa7cba9c4525ecbb7839793ba7e203791c878824ebae4555377638fee',
      'W-holm-sidak': '2ad77112ee0fc9a6780252c89edbe51738ea4779eb6456da3debdc311c65477f', 'G4-tukey': 'a5e914b579c875f531e723100c31341d58269b1e13d8889852a641236436bffc',
      'G4-dunnett': 'b32e86a0e9572d8554f02379bcc36ddcbd4b8ec7e196aeb98ca862a45b35bbc9', 'G4-holm-sidak': '23ec1c10396af16e7332b5d84b7b2219c90421abb42492831c62f08d9a56044d',
    };
    const shaOf = (x) => require('crypto').createHash('sha256').update(x).digest('hex');
    for (const [fx, fn, rowsOf] of [['W', W_NAMES, wRows], ['G4', names, colRows]]) for (const [label, fam, method] of [['tukey', null, null], ['dunnett', 'control', null], ['holm-sidak', null, 'holm-sidak']]) {
      await fixture('column', fn, rowsOf);
      await openAnalysis('One-way ANOVA');
      if (fam) await choose('#analyze-family', fam);
      if (method) await choose('#analyze-method', method);
      await go();
      // M5: hashed without the “Analysis choices” block and the report sentences M5 adds (checked on their own).
      ok(`M4: the ordinary one-way sheet ${fx}-${label} is character for character what the tree before M4 showed`, shaOf(await run(`(() => { const c = document.querySelector('.result-card').cloneNode(true);
        c.querySelectorAll('details.analysis-choices, .report-text-added, .report-notes').forEach((n) => n.remove()); return c.outerHTML; })()`)) === OLD_ONEWAY_SHEETS[fx + '-' + label]);
    }
    // A saved ordinary ANOVA with Games-Howell (older projects) keeps computing it on the ordinary sheet.
    await fixture('column', names, colRows);
    const st0 = await state(), gh = T.posthoc(av, 'games-howell').comparisons, shown0 = (p) => (p < 0.0001 ? '< 0.0001' : p > 0.9999 ? '> 0.9999' : p.toFixed(4));
    st0.results = [{ id: 'res_90', name: 'One-way ANOVA', tableId: st0.tables[0].id, kind: 'anova', spec: { kind: 'anova', posthoc: 'games-howell' } }];
    st0.active = { view: 'result', id: 'res_90' };
    await load(st0);
    const ghRows = await tableRows('.result-card table.posthoc tbody tr');
    ok('M4: a saved ordinary ANOVA with Games-Howell still computes Games-Howell under the ordinary ANOVA', (await cardText()).startsWith('One-way ANOVA') && !(await cardText()).includes('Welch’s F')
      && ghRows.length === 6 && gh.every((c, i) => ghRows[i][ghRows[i].length - 2] === shown0(c.p)) && J((await state()).results[0].spec) === J({ kind: 'anova', posthoc: 'games-howell' }));
    // Welch's F cannot be computed: a group with one value.
    await fixture('column', W_NAMES, [[10.1, 10.5, 4], [9.8, 10.9, null], [10.4, 10.4, null]]);
    await openAnalysis('One-way ANOVA');
    await choose('#analyze-equal-sd', 'welch');
    await go();
    s = await state();
    ok('M4: without two values in a group Welch’s ANOVA says so in the verdict’s place and shows no comparisons',
      (await cardText()).includes('Welch’s ANOVA cannot be computed: it needs at least two values with some spread in every group (Drug B has one value).')
      && !(await run(`!!document.querySelector('.result-card table.posthoc')`)) && s.graphs.length === 0);
  }

  ok('renderer reports no console errors', pageErrors.length === 0);
  console.log(`\n${pass} ANOVA UI checks passed`);
}).then(() => finish(0)).catch((err) => {
  console.error(err);
  finish(1);
});

function finish(code) {
  if (win && !win.isDestroyed()) win.destroy();
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}
