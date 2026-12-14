// Permutation tests in the real renderer (project version 23): the permutation t test, the
// paired permutation test and the permutation ANOVA with Welch permutation comparisons on a
// Column table, and permutation tests in Multiple t tests on a Grouped table. Every P value
// shown is checked against the engine (js/stats-tests.js), which tests/permutation.check.js
// checks against SciPy. Isolated profile, hidden window.
require('./support/headless'); // keep Electron test windows off the screen
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const T = require('../js/stats-tests.js');
const D = require('../js/data.js');
const root = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-permutation-ui-'));
app.setPath('userData', temp);
app.setPath('sessionData', temp);
let win, pass = 0;
const run = (code) => win.webContents.executeJavaScript(code, true);
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const J = JSON.stringify;
function ok(name, condition) { assert.ok(condition, name); console.log('PASS', name); pass++; }
const near = (a, b) => Number.isFinite(a) && Math.abs(a - b) <= 1e-12 * (1 + Math.abs(b));
const sorted = (o) => J(Object.keys(o).sort().map((k) => [k, o[k]]));
async function click(selector) {
  const point = await run(`(() => {
    const element = document.querySelector(${J(selector)});
    if (!element) throw new Error('Missing element: ' + ${J(selector)});
    element.scrollIntoView({ block: 'center', inline: 'nearest' });
    const rect = element.getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
  })()`);
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
}
const openAnalyze = () => run(`Array.from(document.querySelectorAll('.view-actions button')).find((b) => b.textContent.includes('Analyze')).click()`);
async function choose(selector, value) {
  await run(`(() => {
    const select = document.querySelector(${J(selector)});
    if (!select) throw new Error('No control ' + ${J(selector)});
    if (!Array.from(select.options).some((o) => o.value === ${J(String(value))})) throw new Error(${J(selector)} + ' has no option ' + ${J(String(value))});
    select.value = ${J(String(value))};
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
}
const options = (selector) => run(`Array.from(document.querySelectorAll(${J(selector + ' option')})).map((o) => o.value)`);
async function importTable(cols, name) {
  const names = Object.keys(cols);
  const rows = Array.from({ length: Math.max(...names.map((n) => cols[n].length)) }, (_, i) => names.map((n) => cols[n][i] == null ? '' : cols[n][i]).join('\t'));
  await run(`window.StatLab.importText(${J([names.join('\t'), ...rows].join('\n'))}, 'column')`);
  await run(`(() => { const input = document.querySelector('.view-title input'); input.value = ${J(name)}; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  return (await state()).active.id;
}
async function latest() {
  const s = await state();
  const result = s.results[s.results.length - 1];
  return { s, result, graph: s.graphs.find((g) => g.id === result.graphId) };
}
const resultText = (id) => run(`window.StatLabApp.results.find((r) => r.id === ${J(id)}).html.textContent`);
const showTable = (id) => click('.nav-item[data-view="data"][data-id="' + id + '"]');

// Heart CD8 IFNγ (% of CD8), the two technically failed zeros already removed.
const cols = {
  Wt: [26.6, 31, 29.9, 31.6],
  CXCR3KO: [27.4, 23.4, 25.6, 25.7],
  'Wt spn': [50, 34.4, 35.5, 33.3, 40, 53.8, 37.5, 40, 35.1],
  'CXCR3KO spn': [30.1, 26.7, 35.6, 38.5, 32.5, 23.5, 35.7],
};
const names = Object.keys(cols), groups = names.map((name) => ({ name, values: cols[name] }));
const planned = [[0, 2], [1, 3], [2, 3]];

app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 1320, height: 860, webPreferences: { contextIsolation: true, spellcheck: false, backgroundThrottling: false } });
  const errors = [];
  win.webContents.on('console-message', (details) => { if (details.level === 'error') errors.push(details.message); });
  await win.loadFile(path.join(root, 'index.html'));
  win.webContents.debugger.attach('1.3');
  const tableId = await importTable(cols, 'Heart CD8 IFNg');

  // The fixture must tell the chosen pairs apart from the first pairs, and the adjusted P
  // from the raw one, or a run that ignored the choice would pass.
  const ph = T.permPosthoc(groups, 'holm-sidak', { pairs: planned });
  ok('fixture: the chosen pair and the first two columns give different permutation P values', T.permWelchT(cols['Wt spn'], cols['CXCR3KO spn']).p !== T.permWelchT(cols.Wt, cols.CXCR3KO).p);
  ok('fixture: Holm-Šídák changes the P of Wt spn vs CXCR3KO spn', Math.abs(ph.comparisons[2].p - ph.comparisons[2].pRaw) > 0.01);

  // --- The dialog ---
  await openAnalyze();
  const cards = await run(`Array.from(document.querySelectorAll('.test-opt')).map((c) => c.dataset.kind)`);
  ok('a four-column table offers the permutation ANOVA, permutation t test and paired permutation test', ['perm-anova', 'perm-t', 'perm-paired'].every((k) => cards.includes(k)));
  // m3b: the dialog preselects the test the data advice recommends (StatAdvice.recommend on every
  // column as an independent group), else one-way ANOVA as before.
  const star = require('../js/stat-advice.js').recommend({ tableType: 'column', kinds: cards, profile: require('../js/stat-advice.js').profile(groups), matchedRows: null }, {}).star;
  ok(`the preselected test is the one the data advice recommends, else one-way ANOVA (${star || 'anova'})`, await run(`document.querySelector('.test-opt.selected').dataset.kind === ${JSON.stringify(star || 'anova')}`));
  await click('.test-opt[data-kind="perm-anova"]');
  ok('the permutation ANOVA explains where its P value comes from', await run(`(document.querySelector('#analyze-perm-note') || {}).textContent.includes('not from a t or F table')`));
  ok('its comparisons are labelled as permutation comparisons, every pair by default', await run(`document.querySelector('label[for="analyze-family"]').textContent === 'Permutation comparisons' && document.querySelector('#analyze-family').value === 'all'`));
  ok('Holm-Šídák first, then Holm-Bonferroni, Bonferroni, Šídák, no correction and the FDR methods', J(await options('#analyze-method')) === J(['holm-sidak', 'holm', 'bonferroni', 'sidak', 'none', 'fdr-bh', 'fdr-bky', 'fdr-by']) &&
    await run(`document.querySelector('#analyze-method option[value="none"]').textContent === 'No correction'`));
  await choose('#analyze-family', 'custom');
  ok('chosen pairs keep Holm-Šídák as the default correction', await run(`document.querySelector('#analyze-method').value === 'holm-sidak'`));
  for (const [i, j] of planned) {
    await run(`Array.from(document.querySelectorAll('#analyze-opts label.ctrl-row')).find((l) => l.textContent.trim() === ${J(names[i] + '  vs  ' + names[j])}).querySelector('input').click()`);
  }
  await click('#analyze-go');

  // --- Permutation ANOVA with three planned comparisons ---
  let { s, result, graph } = await latest();
  ok('the run stores the chosen pairs and the correction', sorted(result.spec) === sorted({ kind: 'perm-anova', pairs: planned, posthoc: 'holm-sidak' }));
  ok('the result is named Permutation ANOVA', result.name === 'Permutation ANOVA');
  ok('the graph is a dot plot of all four groups with mean and SD', graph.spec.chartType === 'dot' && graph.spec.opts.errorType === 'sd' && J(graph.spec.groups.map((g) => g.name)) === J(names));
  ok('three brackets, one per chosen pair, carrying the adjusted P values', graph.spec.opts.sig.length === 3 &&
    graph.spec.opts.sig.every((b, k) => b.i === planned[k][0] && b.j === planned[k][1] && near(b.p, ph.comparisons[k].p)));
  let text = await resultText(result.id);
  const anova = T.permWelchANOVA(groups);
  const shown = (v, d) => String(+v.toFixed(d)); // as num() in js/app.js writes it
  ok('the overall Welch F and its permutation P are those of the engine', text.includes(shown(anova.F, 4)) && text.includes(anova.p.toFixed(4)) && anova.method === 'monte-carlo');
  ok('the result says the overall P was estimated from random rearrangements', text.includes('More than 200,000 ways of dividing the values among the groups') && text.includes('100,000 random ones'));
  ok('the comparison heading names the chosen pairs and Holm-Šídák, and every comparison P is exact', text.includes('Permutation comparisons (selected pairs, Holm-Šídák)') && text.includes('Every P value is exact.'));
  ok('the three comparisons form one family', text.includes('The 3 comparisons tested form one family'));

  // --- Permutation t test of two chosen columns ---
  const runPair = async (kind, a, b, alt) => {
    await showTable(tableId); await openAnalyze();
    await click(`.test-opt[data-kind="${kind}"]`);
    await choose('#analyze-pair-a', a); await choose('#analyze-pair-b', b);
    if (alt) await choose('#analyze-alternative', alt);
    await click('#analyze-go');
    return latest();
  };
  ({ result, graph } = await runPair('perm-t', 2, 3));
  const pt = T.permWelchT(cols['Wt spn'], cols['CXCR3KO spn']);
  ok('the permutation t test stores the chosen pair', sorted(result.spec) === sorted({ kind: 'perm-t', alternative: 'two-sided', pair: [2, 3] }));
  ok('it is named for the two columns tested', result.name === 'Permutation t test: Wt spn vs CXCR3KO spn');
  ok('its P is the engine’s exact P for those two columns', near(graph.spec.opts.sig[0].p, pt.p) && pt.method === 'exact');
  ok('its dot graph keeps every column with one bracket from Wt spn to CXCR3KO spn', graph.spec.chartType === 'dot' && graph.spec.groups.length === 4 &&
    graph.spec.opts.sig.length === 1 && graph.spec.opts.sig[0].i === 2 && graph.spec.opts.sig[0].j === 3);
  text = await resultText(result.id);
  ok('the result counts every rearrangement and says no interval is given', text.includes('all 11,440 ways of dividing the values between the two groups') && text.includes('no confidence interval'));
  ok('the report text names the test, the rearrangements and the P', text.includes('permutation test with Welch’s t (t = ' + shown(pt.t, 3) + '; exact, all 11,440 rearrangements)') && text.includes('p = ' + pt.p.toFixed(4)));
  ({ result, graph } = await runPair('perm-t', 2, 3, 'greater'));
  ok('one-tailed: mean of Wt spn > mean of CXCR3KO spn uses the upper tail', near(graph.spec.opts.sig[0].p, T.permWelchT(cols['Wt spn'], cols['CXCR3KO spn'], 'greater').p) &&
    (await resultText(result.id)).includes('mean of Wt spn > mean of CXCR3KO spn'));

  // --- Paired permutation test on a two-column table ---
  const before = [12.1, 14.3, 11.8, 15.0, 13.2, 12.9, '', 14.8, 13.5], after = [11.0, 13.9, 12.2, 13.1, 12.0, 12.5, 12.4, 13.0, 13.6];
  await importTable({ Before: before, After: after }, 'Paired');
  await openAnalyze();
  await click('.test-opt[data-kind="perm-paired"]');
  ok('a two-column table has no Compare pair for the paired permutation test', await run(`!document.querySelector('#analyze-pair-a')`));
  await click('#analyze-go');
  ({ result, graph } = await latest());
  const pp = T.permPaired(before, after);
  ok('the paired permutation test leaves out the row with a blank and flips the other 8 signs', pp.n === 8 && pp.rearrangements === 256);
  text = await resultText(result.id);
  ok('its P is the engine’s exact P, from all 256 sign patterns', text.includes('Paired permutation test — Before vs After') && text.includes('all 256 sign patterns') &&
    text.includes('p = ' + pp.p.toFixed(4)) && text.includes('Mean paired difference (Before − After) = ' + shown(pp.meanDiff, 3)));
  ok('its graph is the before–after plot', graph.spec.chartType === 'paired');

  // --- A data edit recomputes ---
  const edited = cols['CXCR3KO spn'].map((v) => v - 4);
  await showTable(tableId);
  await click('td.dcell[data-r="0"][data-c="0"]');
  const pasted = Array.from({ length: 9 }, (_, i) => names.map((n) => (n === 'CXCR3KO spn' ? edited[i] : cols[n][i]) ?? '').join('\t')).join('\n');
  await run(`(() => {
    const transfer = new DataTransfer(); transfer.setData('text/plain', ${J(pasted)});
    document.querySelector('.sheet-wrap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  })()`);
  s = await state();
  const permT = s.results.find((r) => r.name === 'Permutation t test: Wt spn vs CXCR3KO spn');
  const permA = s.results.find((r) => r.name === 'Permutation ANOVA');
  const tGraph = s.graphs.find((g) => g.id === permT.graphId), aGraph = s.graphs.find((g) => g.id === permA.graphId);
  const editedGroups = groups.map((g) => (g.name === 'CXCR3KO spn' ? { name: g.name, values: edited } : g));
  ok('editing CXCR3KO spn recomputes the permutation t test', near(tGraph.spec.opts.sig[0].p, T.permWelchT(cols['Wt spn'], edited).p) && !near(tGraph.spec.opts.sig[0].p, pt.p));
  ok('and the permutation comparisons', aGraph.spec.opts.sig.every((b, k) => near(b.p, T.permPosthoc(editedGroups, 'holm-sidak', { pairs: planned }).comparisons[k].p)));

  // --- Save and reopen ---
  ok('the project is saved at version 30', s.v === 30);
  await run(`window.StatLab.loadStateJSON(${J(J(s))})`);
  const reopened = await state();
  ok('the permutation analyses and their brackets survive save and reopen', J(reopened.results.map((r) => r.spec)) === J(s.results.map((r) => r.spec)) &&
    J(reopened.graphs.map((g) => g.spec.opts.sig)) === J(s.graphs.map((g) => g.spec.opts.sig)));

  // --- Multiple t tests on a Grouped table, one Welch permutation test per row ---
  const table = new D.DataTable('grouped');
  while (table.groupNames.length < 2) table.addGroup();
  while (table.nsub < 9) table.addReplicate();
  table.groupNames = ['Wt', 'CXCR3KO'];
  table.ensureRows(3);
  const grid = [[cols.Wt, cols.CXCR3KO], [cols['Wt spn'], cols['CXCR3KO spn']]];
  ['Uninfected', 'spn'].forEach((title, i) => { table.rowTitles[i] = title; grid[i].forEach((cell, j) => cell.forEach((v, k) => table.setCell(i, j * 9 + k, String(v)))); });
  await run(`window.StatLab.loadStateJSON(${J(J({ tables: [table], results: [], graphs: [], counter: 1, active: { view: 'data', id: table.id } }))})`);
  await run(`document.querySelector('#nav-tables .nav-item[data-view="data"]').click()`);
  await openAnalyze();
  await run(`Array.from(document.querySelectorAll('.test-opt')).find((c) => c.dataset.kind === 'multi-t').click()`);
  await choose('#analyze-mt-test', 'perm-welch');
  await click('#analyze-go');
  ({ result, graph } = await latest());
  const rows = T.multipleTests([{ a: cols.Wt, b: cols.CXCR3KO }, { a: cols['Wt spn'], b: cols['CXCR3KO spn'] }], { test: 'perm-welch', correction: 'holm-sidak' }).rows;
  ok('multiple tests store the Welch permutation test', result.spec.test === 'perm-welch' && result.name === 'Multiple permutation tests');
  ok('each row’s bracket carries its Holm-Šídák P from the engine', graph.spec.opts.sig.length === 2 && graph.spec.opts.sig.every((b, k) => near(b.p, rows[k].p)));
  const heads = await run(`Array.from(window.StatLabApp.results.find((r) => r.id === ${J(result.id)}).html.querySelectorAll('table.multi-t th')).map((th) => th.textContent)`);
  ok('the row table shows t but no degrees of freedom', heads.includes('t') && !heads.includes('df'));
  text = await resultText(result.id);
  ok('the report text names the permutation test, and the note says normality is not assumed', text.includes('permutation test with Welch’s t') && text.includes('normality is not assumed'));

  ok('no renderer errors', errors.length === 0);
  console.log(`\n${pass} permutation test UI checks passed`);
  finish(0);
}).catch((error) => { console.error(error); finish(1); });
function finish(code) {
  if (win && !win.isDestroyed()) win.destroy();
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}
