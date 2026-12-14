// Multiple t tests on a grouped table, in the real renderer: the rows and column
// groups chosen in the dialog must reach the stored spec, the calculation, the result
// card and the linked graph, and survive reopening.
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-multi-t-'));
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
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
async function state() { return JSON.parse(await run('window.StatLab.getStateJSON()')); }
async function load(json) { assert.ok(await run(`window.StatLab.loadStateJSON(${JSON.stringify(JSON.stringify(json))})`)); }
async function shot(name) {
  if (!process.env.STATLAB_SCREENSHOTS) return;
  await new Promise((resolve) => setTimeout(resolve, 150));
  fs.writeFileSync(path.join(process.env.STATLAB_SCREENSHOTS, name + '.png'), (await win.webContents.capturePage()).toPNG());
}
function groupedTable(grid, rowTitles, groupNames) {
  const table = new D.DataTable('grouped');
  const nsub = grid[0][0].length;
  while (table.groupNames.length < groupNames.length) table.addGroup();
  while (table.nsub < nsub) table.addReplicate();
  table.groupNames = groupNames.slice();
  table.ensureRows(grid.length + 2);
  grid.forEach((row, i) => { table.rowTitles[i] = rowTitles[i]; row.forEach((cell, j) => cell.forEach((v, s) => { if (v != null) table.setCell(i, j * nsub + s, String(v)); })); });
  return table;
}
async function fixture(table) { await load({ tables: [table], results: [], graphs: [], counter: 1, active: { view: 'data', id: table.id } }); }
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
const tick = (row, on) => run(`(() => {
  const box = document.querySelector('.mt-row[data-row="${row}"] .mt-on');
  if (box.checked !== ${on}) box.click();
})()`);
const options = (selector) => run(`Array.from(document.querySelectorAll(${JSON.stringify(selector + ' option')})).map((o) => o.value)`);
const rowChoices = () => run(`Array.from(document.querySelectorAll('#analyze-mt-rows .mt-row')).map((line) => ({
  row: +line.dataset.row, name: line.querySelector('.mt-name').textContent, on: line.querySelector('.mt-on').checked,
  a: +line.querySelector('.mt-a').value, b: +line.querySelector('.mt-b').value, disabled: line.querySelector('.mt-a').disabled && line.querySelector('.mt-b').disabled }))`);
const go = () => run(`document.querySelector('#analyze-go').click()`);
const tableRows = (selector) => run(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).map((row) => Array.from(row.children).map((cell) => cell.textContent))`);
const cardText = () => run(`document.querySelector('.result-card').textContent`);
const text = (selector) => run(`(document.querySelector(${JSON.stringify(selector)}) || {}).textContent || ''`);
const pNumber = (cell) => (cell.startsWith('<') ? 0 : parseFloat(cell.replace('>', '')));

const MARKERS = [
  [[0, 2, 1.43, 1.14, 0, null], [7.18, 2.28, 5.65, 4.87, 7.14, 6.08]],
  [[0, 0, 0, 1.96, 0, null], [2.76, 2.47, 2.67, 2.34, 0, 0.74]],
  [[0, 0, 0, 0, 0, null], [4.26, 8.33, 13.1, 6.06, 11.4, 3.77]],
];
const MARKER_ROWS = ['CD45', 'CD140a', 'CD31'], CONDITIONS = ['Ctr', 'Spn'];
const TRIO = [
  [[4.1, 5.3, 3.8, 6.2, 4.9], [6.7, 7.9, 5.6, 8.4, 7.1], [5.0, 4.4, 6.1, 5.7, 3.9]],
  [[12.2, 10.5, 11.8, 13.1, 9.7], [12.9, 11.4, 13.6, 12.5, 10.9], [15.2, 16.8, 14.1, 17.5, 15.9]],
  [[2.2, 3.1, 2.7, null, 3.6], [2.9, 2.5, 3.3, 4.0, 3.4], [1.8, 2.6, 2.0, 3.0, 2.4]],
  [[8.3, 7.6, 9.4, 8.8, 7.1], [9.9, 10.6, 8.5, 11.2, 9.1], [7.9, 9.0, 8.1, 9.6, 6.8]],
];
const TRIO_ROWS = ['Gene1', 'Gene2', 'Gene3', 'Gene4'], ARMS = ['Veh', 'Low', 'High'];
const items = (grid, rows, groups, picks) => picks.map(([i, a, b]) => ({ label: rows[i], aName: groups[a], bName: groups[b], a: grid[i][a], b: grid[i][b] }));
const markerItems = (picks = [[0, 0, 1], [1, 0, 1], [2, 0, 1]]) => items(MARKERS, MARKER_ROWS, CONDITIONS, picks);

app.whenReady().then(async () => {
  win = new BrowserWindow({
    show: false, width: 1320, height: 900,
    webPreferences: { contextIsolation: true, spellcheck: false, backgroundThrottling: false },
  });
  const pageErrors = [];
  win.webContents.on('console-message', (details) => { if (details.level === 'error') pageErrors.push(details.message); });
  await win.loadFile(path.join(root, 'index.html'));

  // ---- the dialog ----
  await fixture(groupedTable(MARKERS, MARKER_ROWS, CONDITIONS));
  await run(`document.querySelector('#nav-tables .nav-item[data-view="data"]').click();
    Array.from(document.querySelectorAll('.view-actions button')).find((button) => button.textContent.includes('Analyze')).click()`);
  ok('two-way ANOVA stays the suggested grouped analysis', (await text('.test-opt.selected .t-name')).startsWith('Two-way ANOVA'));
  ok('the grouped analyses keep their order with multiple t tests second', same(await run(`Array.from(document.querySelectorAll('.test-opt')).map((c) => c.dataset.kind)`), ['twoway', 'multi-t', 'srh', 'normality', 'grubbs', 'descriptive']));
  await openAnalysis('Multiple t tests');
  ok('seven tests are offered for each row, the two permutation tests last', same(await options('#analyze-mt-test'), ['welch', 'student', 'paired', 'mannwhitney', 'wilcoxon', 'perm-welch', 'perm-paired']));
  ok('eight ways to handle multiple comparisons, Holm-Bonferroni directly after Holm-Šídák', same(await options('#analyze-mt-correction'), ['holm-sidak', 'holm', 'sidak', 'bonferroni', 'none', 'fdr-bh', 'fdr-bky', 'fdr-by']));
  ok('Welch and Holm-Šídák are the defaults', await run(`document.querySelector('#analyze-mt-test').value === 'welch' && document.querySelector('#analyze-mt-correction').value === 'holm-sidak'`));
  ok('every row with data is listed, ticked, first group vs second', same(await rowChoices(), MARKER_ROWS.map((name, row) => ({ row, name, on: true, a: 0, b: 1, disabled: false }))));
  ok('each row offers every column group', same(await options('.mt-row[data-row="0"] .mt-a'), ['0', '1']) && (await text('.mt-row[data-row="0"] .mt-a')).includes('Ctr') && (await text('.mt-row[data-row="0"] .mt-b')).includes('Spn'));
  ok('the dialog says how many rows form the family', (await text('#analyze-mt-count')).startsWith('3 rows will be tested; the correction counts these 3 tests as one family.'));
  ok('no one-tailed or repeated-measures control is offered', await run(`!document.querySelector('#analyze-alternative') && !document.querySelector('#analyze-repeat-rows')`));
  ok('the guidance explains the analysis', (await text('#analyze-opts details.help')).includes('one two-group comparison per row'));
  await shot('multi-t-dialog');

  // ---- default run ----
  await go();
  let s = await state();
  ok('the default spec stores no row list', same(s.results[0].spec, { kind: 'multi-t', test: 'welch', correction: 'holm-sidak' }) && s.results[0].name === 'Multiple t tests');
  let expected = T.multipleTests(markerItems(), { test: 'welch', correction: 'holm-sidak' }).rows;
  let head = await tableRows('.result-card table.multi-t thead tr');
  let rows = await tableRows('.result-card table.multi-t tbody tr');
  ok('the table shows both P values for each row', same(head[0], ['Row', 'Comparison', 'Mean 1', 'Mean 2', 'n', 'Difference', 't', 'df', 'P', 'P (adj)', '']));
  ok('one line per row, in table order', rows.length === 3 && rows.every((r, i) => r[0] === MARKER_ROWS[i] && r[1] === 'Ctr vs Spn' && r[4] === '5, 6'));
  ok('the card prints the calculated values', rows.every((r, i) => Math.abs(parseFloat(r[6]) - expected[i].stat) < 6e-4 && Math.abs(parseFloat(r[7]) - expected[i].df) < 6e-3
    && Math.abs(pNumber(r[8]) - expected[i].pRaw) < 6e-5 && Math.abs(pNumber(r[9]) - expected[i].p) < 6e-5 && (r[10] !== 'ns') === expected[i].sig));
  let card = await cardText();
  ok('the card names the test, the correction and the family', card.includes('Welch’s t test on each row (Holm-Šídák)') && card.includes('The 3 rows tested form one family') && card.includes('nothing is pooled across rows') && card.includes('3 of 3 rows differ significantly'));
  ok('report text gives one sentence per row', (await run(`document.querySelectorAll('.result-card .apa').length`)) === 3 && card.includes('CD45: Ctr (M = 0.914') && card.includes('adjusted p'));
  let graph = s.graphs.find((g) => g.id === s.results[0].graphId);
  ok('the linked graph is the grouped chart of the whole table', graph.spec.chartType === 'grouped' && same(graph.spec.rowNames, MARKER_ROWS) && same(graph.spec.colNames, CONDITIONS));
  ok('each row gets a bracket over its two bars, with the adjusted P value', graph.spec.opts.sig.length === 3 && graph.spec.opts.sig.every((b, i) => b.ca === i && b.cb === i && b.ja === 0 && b.jb === 1
    && close(b.p, expected[i].p) && b.sig === expected[i].sig && b.on === expected[i].sig && b.name === MARKER_ROWS[i] + ': Ctr vs Spn'));
  await shot('multi-t-result');
  await run(`document.querySelector('.nav-item[data-view="graph"]').click()`);
  ok('the graph draws a bracket label over each row', same(await run(`(() => {
    const stars = (svg) => Array.from(svg.querySelectorAll('text')).map((t) => t.textContent.trim()).filter((t) => /^\\*+$/.test(t));
    return stars(Array.from(document.querySelectorAll('svg')).find((svg) => stars(svg).length) || document.body);
  })()`), ['**', '*', '**']));
  await run(`(() => { const svg = document.querySelector('.view svg') || document.querySelector('svg'); if (svg) svg.scrollIntoView({ block: 'center' }); })()`);
  await shot('multi-t-graph');

  await openAnalysis('Multiple t tests');
  ok('running the default again opens the existing result', (await text('#analyze-go')).includes('Open existing'));

  // ---- leaving a row out ----
  await tick(1, false);
  ok('an unticked row greys its group lists and leaves the family', same((await rowChoices())[1], { row: 1, name: 'CD140a', on: false, a: 0, b: 1, disabled: true }) && (await text('#analyze-mt-count')).startsWith('2 rows will be tested'));
  ok('a different choice of rows is a new analysis', (await text('#analyze-go')) === 'Run analysis');
  await go();
  s = await state();
  let chosen = s.results[1];
  ok('the chosen rows are stored row by row', same(chosen.spec, { kind: 'multi-t', test: 'welch', correction: 'holm-sidak', comparisons: [[0, 0, 1], [2, 0, 1]] }));
  ok('the variant is named for its options', chosen.name === 'Multiple t tests · Welch’s t test, Holm-Šídák, chosen rows');
  expected = T.multipleTests(markerItems([[0, 0, 1], [2, 0, 1]]), { test: 'welch', correction: 'holm-sidak' }).rows;
  rows = await tableRows('.result-card table.multi-t tbody tr');
  ok('only the chosen rows are tested', rows.length === 2 && rows[0][0] === 'CD45' && rows[1][0] === 'CD31' && !(await cardText()).includes('CD140a'));
  ok('the correction counts two tests, not three', rows.every((r, i) => Math.abs(pNumber(r[9]) - expected[i].p) < 6e-5) && (await cardText()).includes('The 2 rows tested form one family')
    && expected[1].p < T.multipleTests(markerItems(), { test: 'welch', correction: 'holm-sidak' }).rows[2].p);
  graph = s.graphs.find((g) => g.id === chosen.graphId);
  ok('the graph still shows every row but brackets only the chosen ones', graph.spec.rowNames.length === 3 && same(graph.spec.opts.sig.map((b) => [b.ca, b.ja, b.cb, b.jb]), [[0, 0, 0, 1], [2, 0, 2, 1]]));

  // ---- All / None ----
  await openAnalysis('Multiple t tests');
  await run(`document.querySelector('#analyze-mt-none').click()`);
  ok('None unticks every row', (await rowChoices()).every((r) => !r.on && r.disabled) && (await text('#analyze-mt-count')).startsWith('0 rows will be tested'));
  await go();
  s = await state();
  ok('running with no rows explains itself and draws no graph', s.results.length === 3 && same(s.results[2].spec.comparisons, []) && s.results[2].graphId === undefined
    && (await text('.result-card .multi-t-unavailable')).includes('No rows are chosen'));
  await openAnalysis('Multiple t tests');
  await run(`document.querySelector('#analyze-mt-none').click(); document.querySelector('#analyze-mt-all').click()`);
  ok('All ticks every row again', (await rowChoices()).every((r) => r.on && !r.disabled));
  await run(`document.querySelector('#modal-analyze .modal-close, #modal-analyze [data-close]')?.click()`);

  // ---- every test and correction reaches the calculation ----
  for (const [test, correction] of [['student', 'bonferroni'], ['mannwhitney', 'none'], ['paired', 'sidak'], ['wilcoxon', 'fdr-bh'], ['welch', 'fdr-bky']]) {
    await fixture(groupedTable(MARKERS, MARKER_ROWS, CONDITIONS));
    await openAnalysis('Multiple t tests');
    await choose('#analyze-mt-test', test);
    await choose('#analyze-mt-correction', correction);
    const matched = test === 'paired' || test === 'wilcoxon', rank = test === 'mannwhitney' || test === 'wilcoxon';
    ok(`${test}: the paired note shows only for matched tests`, (await run(`!!document.querySelector('#analyze-mt-paired-note')`)) === matched);
    ok(`${correction}: a hint shows where one exists`, (await run(`!!document.querySelector('#analyze-mt-correction-hint')`)) === (correction === 'none' || correction.startsWith('fdr-')));
    await go();
    s = await state();
    ok(`${test} with ${correction} is stored`, same(s.results[0].spec, { kind: 'multi-t', test, correction }));
    const res = T.multipleTests(markerItems(), { test, correction });
    head = (await tableRows('.result-card table.multi-t thead tr'))[0];
    rows = await tableRows('.result-card table.multi-t tbody tr');
    const pCol = head.indexOf('P'), adjCol = head.indexOf(correction.startsWith('fdr-') ? 'q (FDR)' : 'P (adj)');
    ok(`${test} with ${correction}: columns fit the test`, head[2] === (rank ? 'Median 1' : 'Mean 1') && head[4] === (matched ? 'Pairs' : 'n') && head.includes(rank ? (test === 'wilcoxon' ? 'W' : 'U') : 't')
      && head.includes('df') === !rank && (adjCol > 0) === (correction !== 'none'));
    const tested = res.rows.filter((r) => !r.error);
    ok(`${test} with ${correction}: values match the calculation`, rows.length === 3 && res.rows.every((r, i) => (r.error ? rows[i].join(' ').includes('Not tested') : Math.abs(pNumber(rows[i][pCol]) - r.pRaw) < 6e-5
      && (adjCol < 0 || Math.abs(pNumber(rows[i][adjCol]) - r.p) < 6e-5) && (rows[i][rows[i].length - 1] !== 'ns') === r.sig)));
    graph = s.graphs.find((g) => g.id === s.results[0].graphId);
    ok(`${test} with ${correction}: brackets carry the same values`, graph.spec.opts.sig.length === tested.length && graph.spec.opts.sig.every((b, i) => close(b.p, tested[i].p) && b.sig === tested[i].sig));
    card = await cardText();
    if (matched) ok(`${test}: the card says how values are matched`, card.includes('matched by subcolumn'));
    if (rank) ok(`${test}: the card says the P values are exact`, card.includes('P values are exact.'));
    if (correction === 'none') ok('no correction is labelled', card.includes('(no correction)') && card.includes('No correction for multiple comparisons'));
    if (correction.startsWith('fdr-')) ok(`${correction}: the card speaks of discoveries and q`, /discover/.test(card) && card.includes('false discovery rate'));
  }
  // CD31's first group is all zero and CD45's pairs include the blank sixth cell.
  ok('paired tests drop the pair with a blank cell', (await (async () => {
    await fixture(groupedTable(MARKERS, MARKER_ROWS, CONDITIONS));
    await openAnalysis('Multiple t tests'); await choose('#analyze-mt-test', 'paired'); await go();
    return tableRows('.result-card table.multi-t tbody tr');
  })()).every((r) => r[4] === '5'));

  // ---- a different pair of column groups for each row ----
  await fixture(groupedTable(TRIO, TRIO_ROWS, ARMS));
  await openAnalysis('Multiple t tests');
  ok('three column groups are offered on each side', same(await options('.mt-row[data-row="1"] .mt-b'), ['0', '1', '2']));
  await choose('.mt-row[data-row="1"] .mt-b', 2);   // Gene2: Veh vs High
  await choose('.mt-row[data-row="2"] .mt-a', 1);   // Gene3: picking Low on the left swaps the sides, Low vs Veh
  ok('choosing the group on the other side swaps the two', same((await rowChoices())[2], { row: 2, name: 'Gene3', on: true, a: 1, b: 0, disabled: false }));
  await choose('.mt-row[data-row="2"] .mt-b', 2);   // Gene3: Low vs High
  await choose('.mt-row[data-row="3"] .mt-a', 2);   // Gene4: High vs Low (after the swap rule: a = 2, b = 1)
  await choose('.mt-row[data-row="3"] .mt-b', 1);
  ok('each row keeps its own pair while others change', same((await rowChoices()).map((r) => [r.row, r.a, r.b]), [[0, 0, 1], [1, 0, 2], [2, 1, 2], [3, 2, 1]]));
  await choose('#analyze-mt-correction', 'bonferroni');
  ok('changing an option keeps the row choices', same((await rowChoices()).map((r) => [r.row, r.a, r.b]), [[0, 0, 1], [1, 0, 2], [2, 1, 2], [3, 2, 1]]));
  await shot('multi-t-dialog-pairs');
  await go();
  s = await state();
  const picks = [[0, 0, 1], [1, 0, 2], [2, 1, 2], [3, 2, 1]];
  ok('the pair chosen for each row is stored', same(s.results[0].spec, { kind: 'multi-t', test: 'welch', correction: 'bonferroni', comparisons: picks }));
  expected = T.multipleTests(items(TRIO, TRIO_ROWS, ARMS, picks), { test: 'welch', correction: 'bonferroni' }).rows;
  rows = await tableRows('.result-card table.multi-t tbody tr');
  ok('each row is compared between its own two groups', same(rows.map((r) => r[1]), ['Veh vs Low', 'Veh vs High', 'Low vs High', 'High vs Low']));
  ok('and calculated from those two groups', rows.every((r, i) => Math.abs(parseFloat(r[5]) - expected[i].diff) < 6e-4 && Math.abs(pNumber(r[9]) - expected[i].p) < 6e-5));
  graph = s.graphs.find((g) => g.id === s.results[0].graphId);
  ok('each bracket spans the two bars compared', same(graph.spec.opts.sig.map((b) => [b.ca, b.ja, b.cb, b.jb]), picks.map(([i, a, b]) => [i, a, i, b])));

  // ---- saved analyses reopen, and follow the table ----
  const saved = await state();
  await load(saved);
  ok('a saved analysis reopens with its row choices', same((await state()).results[0].spec, saved.results[0].spec) && same(await tableRows('.result-card table.multi-t tbody tr'), rows));
  // The default (no list) covers a row added later; a row list does not.
  const grown = groupedTable(TRIO.concat([[[1.1, 1.9, 1.4, 1.6, 2.0], [3.2, 2.8, 3.9, 3.5, 3.1], [2.2, 2.0, 2.9, 2.5, 2.4]]]), TRIO_ROWS.concat('Gene5'), ARMS);
  const withResults = (table, specs) => ({ tables: [table], graphs: [], counter: 20, active: { view: 'result', id: 'r0' },
    results: specs.map((spec, i) => ({ id: 'r' + i, tableId: table.id, kind: 'multi-t', name: 'Multiple t tests ' + i, spec })) });
  await load(withResults(grown, [{ kind: 'multi-t', test: 'welch', correction: 'holm-sidak' }, { kind: 'multi-t', test: 'welch', correction: 'holm-sidak', comparisons: picks }]));
  rows = await tableRows('.result-card table.multi-t tbody tr');
  ok('the default analysis tests a row added later', rows.length === 5 && rows[4][0] === 'Gene5' && rows.every((r) => r[1] === 'Veh vs Low'));
  await run(`document.querySelectorAll('.nav-item[data-view="result"]')[1].click()`);
  ok('a row list tests exactly the rows listed', (await tableRows('.result-card table.multi-t tbody tr')).length === 4 && !(await cardText()).includes('Gene5'));
  // A spec saved without its options (hand-written, for example) runs the defaults.
  await load(withResults(grown, [{ kind: 'multi-t' }]));
  ok('a bare spec runs Welch with Holm-Šídák', (await cardText()).includes('Welch’s t test on each row (Holm-Šídák)'));
  await openAnalysis('Multiple t tests');
  ok('and counts as the same analysis as the dialog default', (await text('#analyze-go')).includes('Open existing'));
  await run(`document.querySelector('#modal-analyze .modal-close, #modal-analyze [data-close]')?.click()`);

  // ---- choices that no longer fit the table ----
  const table = groupedTable(TRIO, TRIO_ROWS, ARMS);
  await load(withResults(table, [{ kind: 'multi-t', test: 'welch', correction: 'holm-sidak', comparisons: [[0, 0, 1], [9, 0, 1], [1, 0, 5], [2, 1, 1]] }]));
  card = await cardText();
  rows = await tableRows('.result-card table.multi-t tbody tr');
  ok('a choice for a missing row or group is left out and reported', rows.length === 1 && rows[0][0] === 'Gene1' && card.includes('3 chosen comparisons refer to a row or column group that no longer has data'));
  ok('one row left means nothing to correct', card.includes('Only one row was tested') && rows[0][8] === rows[0][9]);
  await load(withResults(table, [{ kind: 'multi-t', test: 'welch', correction: 'holm-sidak', comparisons: [[9, 0, 1]] }]));
  ok('when nothing is left the card says so', (await text('.result-card .multi-t-unavailable')).includes('No rows are chosen') && (await cardText()).includes('One chosen comparison refers'));

  // ---- a row that cannot be tested ----
  const thin = TRIO.map((row) => row.map((cell) => cell.slice()));
  thin[1][0] = [12.2, null, null, null, null];
  await fixture(groupedTable(thin, TRIO_ROWS, ARMS));
  await openAnalysis('Multiple t tests');
  await go();
  s = await state();
  rows = await tableRows('.result-card table.multi-t tbody tr');
  expected = T.multipleTests(items(thin, TRIO_ROWS, ARMS, [[0, 0, 1], [1, 0, 1], [2, 0, 1], [3, 0, 1]]), { test: 'welch', correction: 'holm-sidak' });
  ok('the row is listed as not tested, with the reason', rows.length === 4 && rows[1][0] === 'Gene2' && rows[1][4] === '1, 5' && rows[1].join(' ').includes('Not tested: needs at least two values in each group.'));
  ok('the other rows form a family of three', expected.tested === 3 && (await cardText()).includes('The 3 rows tested form one family')
    && [0, 2, 3].every((i) => Math.abs(pNumber(rows[i][9]) - expected.rows[i].p) < 6e-5));
  graph = s.graphs.find((g) => g.id === s.results[0].graphId);
  ok('the untested row gets no bracket', same(graph.spec.opts.sig.map((b) => b.ca), [0, 2, 3]));
  const hollow = TRIO.map((row) => row.map((cell) => cell.map((v, k) => (k === 0 ? v : null))));
  await fixture(groupedTable(hollow, TRIO_ROWS, ARMS));
  await openAnalysis('Multiple t tests');
  await go();
  s = await state();
  ok('a table with one value per cell cannot be tested, and says why', (await text('.result-card .multi-t-unavailable')).includes('None of the chosen rows can be tested') && s.results[0].graphId === undefined);

  ok('renderer reports no console errors', pageErrors.length === 0);
  console.log(`\n${pass} multiple t test UI checks passed`);
}).then(() => finish(0)).catch((err) => {
  console.error(err);
  finish(1);
});

function finish(code) {
  if (win && !win.isDestroyed()) win.destroy();
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}
