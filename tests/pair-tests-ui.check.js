// Two-group tests on a Column table with more than two columns (project version 19).
// The Analyze dialog offers the unpaired t test, Mann-Whitney, paired t test and Wilcoxon
// matched-pairs with a Compare pair; only those two columns are tested (spec.pair), and
// the graph keeps every column with one bracket for the pair. Real renderer, isolated profile.
require('./support/headless'); // keep Electron test windows off the screen
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const T = require('../js/stats-tests.js');
const root = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-pair-tests-'));
app.setPath('userData', temp);
app.setPath('sessionData', temp);
let win, pass = 0;
const run = (code) => win.webContents.executeJavaScript(code, true);
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
function ok(name, condition) {
  assert.ok(condition, name);
  console.log('PASS', name);
  pass++;
}
function near(actual, expected) { return Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-12 * (1 + Math.abs(expected)); }
async function click(selector) {
  const point = await run(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) throw new Error('Missing element: ' + ${JSON.stringify(selector)});
    element.scrollIntoView({ block: 'center', inline: 'nearest' });
    const rect = element.getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
  })()`);
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
}
async function openAnalyze() {
  await run(`Array.from(document.querySelectorAll('.view-actions button')).find((b) => b.textContent.includes('Analyze')).click()`);
}
async function choose(selector, value) {
  await run(`(() => {
    const select = document.querySelector(${JSON.stringify(selector)});
    select.value = ${JSON.stringify(String(value))};
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
}
const pairShown = () => run(`[document.querySelector('#analyze-pair-a').value, document.querySelector('#analyze-pair-b').value].join()`);
async function importTable(cols, name) {
  const names = Object.keys(cols);
  const rows = Array.from({ length: Math.max(...names.map((n) => cols[n].length)) }, (_, i) => names.map((n) => cols[n][i] == null ? '' : cols[n][i]).join('\t'));
  await run(`window.StatLab.importText(${JSON.stringify([names.join('\t'), ...rows].join('\n'))}, 'column')`);
  await run(`(() => {
    const input = document.querySelector('.view-title input');
    input.value = ${JSON.stringify(name)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  return (await state()).active.id;
}
// The newest result and its linked graph, as saved.
async function latest() {
  const s = await state();
  const result = s.results[s.results.length - 1];
  return { s, result, graph: s.graphs.find((g) => g.id === result.graphId) };
}
const resultText = (id) => run(`window.StatLabApp.results.find((r) => r.id === ${JSON.stringify(id)}).html.textContent`);

// CXCR3+ percentages per cell subset, one row per sample (CD4 has a blank in row 12, and
// is above CD8 in two rows so that no test gives CD4–CD8 the same P as another pair).
const cols = {
  CD3: [72, 63.5, 63.6, 58.3, 58.3, 55.6, 50, 46.2, 44.5, 33.9, 25, 13.8],
  CD4: [33.3, 30.8, 22.2, 18.2, 12.5, 10.5, 8.3, 25.6, 21.1, 0, 0.4],
  CD8: [54.5, 50, 44.4, 41.7, 40.9, 33.3, 25, 22.2, 19, 15.4, 11, 9.57],
  NK: [11.1, 6.2, 5.6, 2.9, 1.5, 0, 0, 0, 0, 0, 0, 0],
  CD11b: [44.8, 22.2, 22.2, 9.1, 5.6, 5.6, 4.3, 4.1, 0, 0, 0, 0],
};
const names = Object.keys(cols);
const raw = (n) => cols[n].concat(Array(12 - cols[n].length).fill('')).map(String);

app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 1320, height: 860,
    webPreferences: { contextIsolation: true, spellcheck: false, backgroundThrottling: false } });
  const errors = [];
  win.webContents.on('console-message', (details) => { if (details.level === 'error') errors.push(details.message); });
  await win.loadFile(path.join(root, 'index.html'));
  win.webContents.debugger.attach('1.3');
  const tableId = await importTable(cols, 'CXCR3 cell subsets');
  // The fixture must tell CD4–CD8 apart from the first two columns (CD3–CD4) in every test,
  // or a test that ignored the chosen pair would pass.
  const pOf = (a, b) => [T.unpairedT(cols[a], cols[b], true).p, T.mannWhitney(cols[a], cols[b]).p, T.pairedT(raw(a), raw(b)).p, T.wilcoxonSignedRank(raw(a), raw(b)).p];
  ok('fixture: every test gives CD4 vs CD8 a different P from CD3 vs CD4', pOf('CD4', 'CD8').every((p, i) => p !== pOf('CD3', 'CD4')[i]));

  // --- The dialog ---
  await openAnalyze();
  const cards = await run(`Array.from(document.querySelectorAll('.test-opt')).map((c) => c.dataset.kind)`);
  ok('a five-column table offers the unpaired t test, Mann-Whitney, paired t test and Wilcoxon matched-pairs',
    ['unpaired-t', 'mannwhitney', 'paired-t', 'wilcoxon'].every((k) => cards.includes(k)));
  // m3b: the dialog preselects the test the data advice recommends (StatAdvice.recommend on every
  // column as an independent group), else one-way ANOVA as before; no card says “★ suggested”.
  const star = require('../js/stat-advice.js').recommend({ tableType: 'column', kinds: cards, profile: require('../js/stat-advice.js').profile(names.map((n) => ({ name: n, values: cols[n] }))), matchedRows: null }, {}).star;
  ok(`the preselected test is the one the data advice recommends, else one-way ANOVA (${star || 'anova'})`, await run(`document.querySelector('.test-opt.selected').dataset.kind === ${JSON.stringify(star || 'anova')} && !document.querySelector('#analyze-body').textContent.includes('suggested')`));
  await click('.test-opt[data-kind="anova"]');
  ok('one-way ANOVA has no Compare pair', await run(`!document.querySelector('#analyze-pair-a')`));
  await click('.test-opt[data-kind="unpaired-t"]');
  ok('the t test asks which two columns to compare, the first two by default', await pairShown() === '0,1' &&
    await run(`Array.from(document.querySelectorAll('#analyze-pair-a option')).map((o) => o.textContent).join() === ${JSON.stringify(names.join())}`));
  await choose('#analyze-pair-a', 1); // CD4, already the second column: the two swap
  ok('choosing the column already on the other side swaps the two', await pairShown() === '1,0');
  await choose('#analyze-pair-b', 2);
  ok('the pair can be set to CD4 vs CD8', await pairShown() === '1,2');
  ok('the note names the two columns tested and points several comparisons to ANOVA', await run(`(() => {
    const t = document.querySelector('#analyze-pair-note').textContent;
    return t.includes('Only CD4 and CD8 are tested') && t.includes('One-way ANOVA') && t.includes('Choose specific comparisons');
  })()`));
  ok('the spread check covers only CD4 and CD8', await run(`Array.from(document.querySelectorAll('#analyze-opts .variance-summary tbody tr td:first-child')).map((td) => td.textContent).join() === 'CD4,CD8'`));
  ok('the hypotheses name CD4 and CD8 in the chosen order', await run(`Array.from(document.querySelectorAll('#analyze-alternative option')).map((o) => o.textContent).join('|') ===
    'Two-tailed — mean of CD4 ≠ mean of CD8|One-tailed — mean of CD4 > mean of CD8|One-tailed — mean of CD4 < mean of CD8'`));
  await click('.test-opt[data-kind="mannwhitney"]');
  ok('the chosen pair stays when switching to Mann-Whitney', await pairShown() === '1,2' && await run(`document.querySelector('#analyze-pair-note').textContent.includes('Kruskal-Wallis')`));
  await click('.test-opt[data-kind="anova"]');
  await click('.test-opt[data-kind="unpaired-t"]');
  ok('and stays through another test and back to the t test', await pairShown() === '1,2');
  await click('#analyze-go');

  // --- Unpaired t test: CD4 vs CD8 only, every column on the graph ---
  let { s, result, graph } = await latest();
  const welch = T.unpairedT(cols.CD4, cols.CD8, true);
  ok('the run stores the chosen pair with the analysis', JSON.stringify(result.spec) === JSON.stringify({ kind: 'unpaired-t', alternative: 'two-sided', welch: true, pair: [1, 2] }));
  ok('the result is named for the two columns tested', result.name === 't test: CD4 vs CD8' && graph.name === 't test: CD4 vs CD8');
  ok('the t test uses CD4 and CD8 only (Welch’s P from the engine on those two columns)', near(graph.spec.opts.sig[0].p, welch.p) && welch.p < 0.05);
  ok('the graph keeps all five columns, with one bracket from CD4 to CD8', graph.spec.chartType === 'bar' &&
    graph.spec.groups.map((g) => g.name).join() === names.join() && graph.spec.opts.sig.length === 1 &&
    graph.spec.opts.sig[0].i === 1 && graph.spec.opts.sig[0].j === 2 && graph.spec.opts.sig[0].name === 'CD4 vs CD8');
  let text = await resultText(result.id);
  ok('the result says which two columns were tested and that the others are untested', text.includes('Only CD4 and CD8 were tested') && text.includes('Welch'));
  await click('.nav-item[data-view="graph"][data-id="' + graph.id + '"]');
  ok('the drawn graph names every column and draws one bracket', await run(`(() => {
    const svg = document.querySelector('.graph-canvas svg'); if (!svg) return false;
    const words = Array.from(svg.querySelectorAll('text')).map((t) => t.textContent);
    return ${JSON.stringify(names)}.every((n) => words.includes(n)) && words.filter((w) => /^\\*+$/.test(w)).join() === ${JSON.stringify(graph.spec.opts.sig[0].label)};
  })()`));

  // --- The same two columns on their own give the same numbers ---
  await importTable({ CD4: cols.CD4, CD8: cols.CD8 }, 'CD4 and CD8 only');
  await openAnalyze();
  await click('.test-opt[data-kind="unpaired-t"]');
  ok('a two-column table has no Compare pair, as before', await run(`!document.querySelector('#analyze-pair-a')`));
  await click('#analyze-go');
  const solo = await latest();
  ok('a two-column table stores no pair, as before', !('pair' in solo.result.spec));
  ok('CD4 vs CD8 picked from five columns gives exactly the P of a table holding only CD4 and CD8', solo.graph.spec.opts.sig[0].p === graph.spec.opts.sig[0].p);
  await click('.nav-item[data-view="data"][data-id="' + tableId + '"]');

  // --- The other three tests ---
  const runPair = async (kind, a, b, extra) => {
    await click('.nav-item[data-view="data"][data-id="' + tableId + '"]');
    await openAnalyze();
    await click(`.test-opt[data-kind="${kind}"]`);
    await choose('#analyze-pair-a', a);
    await choose('#analyze-pair-b', b);
    if (extra) await extra();
    await click('#analyze-go');
    return latest();
  };
  ({ result, graph } = await runPair('mannwhitney', 1, 2));
  ok('Mann-Whitney compares CD4 and CD8 only', near(graph.spec.opts.sig[0].p, T.mannWhitney(cols.CD4, cols.CD8).p) && result.spec.pair.join() === '1,2');
  ok('its dot graph keeps every column with one bracket from CD4 to CD8', graph.spec.chartType === 'dot' && graph.spec.groups.length === 5 &&
    graph.spec.opts.sig.length === 1 && graph.spec.opts.sig[0].i === 1 && graph.spec.opts.sig[0].j === 2);
  ({ result, graph } = await runPair('paired-t', 1, 2));
  const paired = T.pairedT(raw('CD4'), raw('CD8'));
  ok('the paired t test pairs CD4 and CD8 by row, leaving out the row with a blank', near(graph.spec.opts.sig[0].p, paired.p) && paired.n === 11 && (await resultText(result.id)).includes('Paired t test — CD4 vs CD8'));
  ok('its graph keeps every column with one bracket from CD4 to CD8', graph.spec.chartType === 'bar' && graph.spec.groups.length === 5 &&
    graph.spec.opts.sig[0].i === 1 && graph.spec.opts.sig[0].j === 2);
  ({ result, graph } = await runPair('wilcoxon', 1, 2));
  ok('Wilcoxon matched-pairs pairs CD4 and CD8 by row', near(graph.spec.opts.sig[0].p, T.wilcoxonSignedRank(raw('CD4'), raw('CD8')).p) &&
    result.name === 'Wilcoxon signed-rank: CD4 vs CD8' && (await resultText(result.id)).includes('Wilcoxon matched-pairs signed rank test — CD4 vs CD8'));
  ok('its dot graph keeps every column with one bracket from CD4 to CD8', graph.spec.chartType === 'dot' && graph.spec.groups.length === 5 &&
    graph.spec.opts.sig[0].i === 1 && graph.spec.opts.sig[0].j === 2);

  // --- Order sets the direction of a one-tailed test ---
  ({ result, graph } = await runPair('unpaired-t', 2, 1, () => choose('#analyze-alternative', 'greater')));
  ok('CD8 vs CD4, one-tailed greater, tests mean of CD8 > mean of CD4', near(graph.spec.opts.sig[0].p, T.unpairedT(cols.CD8, cols.CD4, true, 'greater').p) &&
    (await resultText(result.id)).includes('mean of CD8 > mean of CD4') && graph.spec.opts.sig[0].i === 2 && graph.spec.opts.sig[0].j === 1);

  // --- Running the same pair again reopens it; another pair is a new analysis ---
  await click('.nav-item[data-view="data"][data-id="' + tableId + '"]');
  const resultsBefore = (await state()).results.length;
  await openAnalyze();
  await click('.test-opt[data-kind="unpaired-t"]');
  await choose('#analyze-pair-a', 1); await choose('#analyze-pair-b', 2);
  ok('the same test on the same pair offers to open the existing result', await run(`document.querySelector('#analyze-go').textContent === 'Open existing result'`));
  await choose('#analyze-pair-a', 0);
  ok('another pair is a new analysis', await run(`document.querySelector('#analyze-go').textContent === 'Run analysis'`));
  await click('#modal-analyze .modal-x');
  ok('closing the dialog runs nothing', (await state()).results.length === resultsBefore && await run(`document.querySelector('#modal-analyze').hidden`));

  // --- A data edit recomputes the chosen pair ---
  const editedCD8 = cols.CD8.map((v) => v + 5);
  await click('.nav-item[data-view="data"][data-id="' + tableId + '"]');
  await click('td.dcell[data-r="0"][data-c="0"]');
  const pasted = Array.from({ length: 12 }, (_, i) => names.map((n) => n === 'CD8' ? editedCD8[i] : (cols[n][i] == null ? '' : cols[n][i])).join('\t')).join('\n');
  await run(`(() => {
    const transfer = new DataTransfer(); transfer.setData('text/plain', ${JSON.stringify(pasted)});
    document.querySelector('.sheet-wrap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  })()`);
  s = await state();
  const firstT = s.results.find((r) => r.name === 't test: CD4 vs CD8');
  const firstG = s.graphs.find((g) => g.id === firstT.graphId);
  ok('editing CD8 recomputes the t test on the same pair', near(firstG.spec.opts.sig[0].p, T.unpairedT(cols.CD4, editedCD8, true).p) && firstT.spec.pair.join() === '1,2' &&
    firstG.spec.opts.sig[0].i === 1 && firstG.spec.opts.sig[0].j === 2 && firstG.spec.groups.length === 5);

  // --- Save and reopen ---
  ok('the project is saved at version 29', s.v === 29);
  await run(`window.StatLab.loadStateJSON(${JSON.stringify(JSON.stringify(s))})`);
  const reopened = await state();
  ok('chosen pairs and their brackets survive save and reopen', JSON.stringify(reopened.results.map((r) => r.spec)) === JSON.stringify(s.results.map((r) => r.spec)) &&
    JSON.stringify(reopened.graphs.map((g) => g.spec.opts.sig)) === JSON.stringify(s.graphs.map((g) => g.spec.opts.sig)));

  // --- A pair that is no longer in the table is reported, never swapped for another ---
  // (A file from before results recorded their columns, results[].cols: there the places are all there is.)
  const gone = JSON.parse(JSON.stringify(s));
  gone.results.forEach((r) => { if (r.spec.pair) r.spec.pair = [1, 7]; });
  // With the record, the record decides: the places are worked out from it, and the test is of its two columns.
  await run(`window.StatLab.loadStateJSON(${JSON.stringify(JSON.stringify(gone))})`);
  const kept = await state();
  ok('a result that records its columns is of those columns, whatever places the file gives', kept.results.find((r) => r.id === firstT.id).spec.pair.join() === '1,2' &&
    JSON.stringify(kept.graphs.map((g) => g.spec.opts.sig)) === JSON.stringify(s.graphs.map((g) => g.spec.opts.sig)));
  gone.results.forEach((r) => { delete r.cols; });
  await run(`window.StatLab.loadStateJSON(${JSON.stringify(JSON.stringify(gone))})`);
  const goneT = gone.results.find((r) => r.kind === 'unpaired-t' && r.spec.pair);
  const goneMW = gone.results.find((r) => r.kind === 'mannwhitney');
  ok('a t test whose chosen columns are gone says so instead of testing other columns', (await resultText(goneT.id)).includes('no longer both in the table') &&
    await run(`!!window.StatLabApp.results.find((r) => r.id === ${JSON.stringify(goneT.id)}).html.querySelector('.unpaired-unavailable')`));
  ok('so does Mann-Whitney', (await resultText(goneMW.id)).includes('no longer both in the table'));

  // --- Older analyses without a pair are unchanged ---
  const legacy = JSON.parse(JSON.stringify(s));
  legacy.results.forEach((r) => { delete r.spec.pair; delete r.cols; });
  await run(`window.StatLab.loadStateJSON(${JSON.stringify(JSON.stringify(legacy))})`);
  const legacyT = legacy.results.find((r) => r.name === 't test: CD4 vs CD8');
  ok('an older t test without a pair on a five-column table stays unavailable, as before', await run(`!!window.StatLabApp.results.find((r) => r.id === ${JSON.stringify(legacyT.id)}).html.querySelector('.unpaired-unavailable')`) &&
    (await resultText(legacyT.id)).includes('requires exactly two groups'));

  ok('no renderer errors', errors.length === 0);
  console.log(`\n${pass} two-columns-of-many checks passed`);
  finish(0);
}).catch((error) => {
  console.error(error);
  finish(1);
});
function finish(code) {
  if (win && !win.isDestroyed()) win.destroy();
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}
