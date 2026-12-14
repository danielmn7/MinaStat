// Multiple t tests, Compare (project version 27; decision .hermes/verification/multi-t-compare/decision.md):
// column groups within each row (the default, as before), rows within each column group, or both, in the
// real renderer. The choice must reach the dialog's words, the stored spec, the calculation (checked against
// js/stats-tests.js, which tests/multi-t.check.js checks against R), the result sheet and the graph's
// brackets, and survive reopening. Isolated profile, hidden window.
require('./support/headless'); // keep Electron test windows off the screen
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const D = require('../js/data.js');
const T = require('../js/stats-tests.js');

const root = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-multi-t-compare-'));
app.setPath('userData', temp);
app.setPath('sessionData', temp);

let win, pass = 0;
const failed = [];
const run = (code) => win.webContents.executeJavaScript(code, true);
const J = JSON.stringify;
// Every check runs; a run on bytes without the feature names each missing piece.
function ok(name, condition) { if (condition) { console.log('PASS', name); pass++; } else { console.log('FAIL', name); failed.push(name); } }
const near = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-12 * (1 + Math.abs(b));
async function state() { return JSON.parse(await run('window.StatLab.getStateJSON()')); }
function groupedTable(grid, rowTitles, groupNames, name) {
  const table = new D.DataTable('grouped');
  const nsub = grid[0][0].length;
  while (table.groupNames.length < groupNames.length) table.addGroup();
  while (table.nsub < nsub) table.addReplicate();
  table.groupNames = groupNames.slice();
  table.name = name;
  table.ensureRows(grid.length + 2);
  grid.forEach((row, i) => { table.rowTitles[i] = rowTitles[i]; row.forEach((cell, j) => cell.forEach((v, s) => { if (v != null) table.setCell(i, j * nsub + s, String(v)); })); });
  return table;
}
async function fixture(table) {
  await run(`window.StatLab.loadStateJSON(${J(J({ tables: [table], results: [], graphs: [], counter: 1, active: { view: 'data', id: table.id } }))})`);
}
async function openMultiT() {
  await run(`document.querySelector('#nav-tables .nav-item[data-view="data"]').click();
    Array.from(document.querySelectorAll('.view-actions button')).find((b) => b.textContent.includes('Analyze')).click()`);
  return run(`(() => { const c = document.querySelector('.test-opt[data-kind="multi-t"]'); if (!c) return false; c.click(); return true; })()`);
}
// false (and nothing changed) when the control or the option is missing.
const choose = (selector, value) => run(`(() => {
  const s = document.querySelector(${J(selector)});
  if (!s || !Array.from(s.options).some((o) => o.value === ${J(String(value))})) return false;
  s.value = ${J(String(value))}; s.dispatchEvent(new Event('change', { bubbles: true })); return true;
})()`);
const textOf = (selector) => run(`(document.querySelector(${J(selector)}) || {}).textContent || ''`);
const exists = (selector) => run(`!!document.querySelector(${J(selector)})`);
const labelOf = (id) => run(`(document.querySelector('label[for="${id}"]') || {}).textContent || ''`);
async function go() { await run(`document.querySelector('#analyze-go').click()`); const s = await state(); const result = s.results[s.results.length - 1] || { spec: {} }; return { s, result, graph: s.graphs.find((g) => g.id === result.graphId) || { spec: { opts: {} } } }; }
const sheet = (id, expr) => run(`(() => { const r = window.StatLabApp.results.find((x) => x.id === ${J(id)}); if (!r) return null; const html = r.html; return ${expr}; })()`);

// Post-infection values by sex (made up for the check); one blank cell in three of the four groups.
const MALE_WT = [52, 41, 60, 47, 55, 38, 49], MALE_KO = [22, 30, 18, 27, 25, 19, null];
const FEMALE_WT = [40, 35, 44, 31, 38, 42, null], FEMALE_KO = [15, 12, 20, 9, 17, 14, 11];
const clean = (xs) => xs.filter((v) => v != null);
const GRID = [[MALE_WT, MALE_KO], [FEMALE_WT, FEMALE_KO]];
const ROWS = ['Male', 'Female'], GROUPS = ['WT', 'RAGKO'];
const rowItems = [{ a: MALE_WT, b: MALE_KO }, { a: FEMALE_WT, b: FEMALE_KO }];
const colItems = [{ a: MALE_WT, b: FEMALE_WT }, { a: MALE_KO, b: FEMALE_KO }];
const engine = (items) => T.multipleTests(items.map((x) => ({ a: clean(x.a), b: clean(x.b) })), { test: 'welch', correction: 'holm-sidak' }).rows;

app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 1320, height: 900, webPreferences: { contextIsolation: true, spellcheck: false, backgroundThrottling: false } });
  const errors = [];
  win.webContents.on('console-message', (details) => { if (details.level === 'error') errors.push(details.message); });
  await win.loadFile(path.join(root, 'index.html'));
  const colRows = engine(colItems), bothRows = engine(rowItems.concat(colItems)), rowRows = engine(rowItems);
  ok('fixture: the column-group comparisons give other P values than the row comparisons, and the correction changes them',
    !near(colRows[0].p, rowRows[0].p) && !near(colRows[1].p, rowRows[1].p) && colRows.some((r) => Math.abs(r.p - r.pRaw) > 1e-6) && !near(bothRows[0].p, rowRows[0].p));
  await fixture(groupedTable(GRID, ROWS, GROUPS, 'Post-infection by sex'));

  // --- The dialog: Compare, its place and its words ---
  ok('Multiple t tests is offered on the table', await openMultiT());
  ok('the card says it tests a row or a column group', /One test per row or column group between two groups you choose/.test(await textOf('.test-opt[data-kind="multi-t"]')) &&
    /One per comparison/.test(await textOf('.test-opt[data-kind="multi-t"]')));
  const compare = await run(`(() => { const s = document.querySelector('#analyze-mt-direction'); return s ? { value: s.value, options: Array.from(s.options).map((o) => [o.value, o.textContent, o.disabled]) } : null; })()`);
  ok('Compare offers column groups within each row (selected), rows within each column group, or both, each with an example from the table',
    !!compare && compare.value === 'colsWithinRow' && J(compare.options) === J([['colsWithinRow', 'Column groups within each row (e.g. Male: WT vs RAGKO)', false],
      ['rowsWithinCol', 'Rows within each column group (e.g. WT: Male vs Female)', false], ['simpleBoth', 'Both: column groups within each row, and rows within each column group', false]]));
  ok('Compare sits directly above the list it shapes, after the multiple-comparisons choice and its guide', await run(`(() => {
    const row = (document.querySelector('#analyze-mt-direction') || {}).closest && document.querySelector('#analyze-mt-direction').closest('.opt-row');
    const correction = document.querySelector('#analyze-mt-correction');
    return !!row && !!row.nextElementSibling && !!row.nextElementSibling.querySelector('#analyze-mt-rows') && !!correction
      && !!(correction.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING);
  })()`));
  ok('with the default every word is as before', (await labelOf('analyze-mt-test')) === 'Test for each row' &&
    (await textOf('#analyze-mt-count')) === '2 rows will be tested; the correction counts these 2 tests as one family. A row you leave out is not tested and does not count toward the correction.');

  // --- Rows within each column group ---
  await choose('#analyze-mt-direction', 'rowsWithinCol');
  ok('Rows within each column group: the list becomes WT and RAGKO, each Male vs Female, and the row list goes',
    !(await exists('#analyze-mt-rows')) && J(await run(`Array.from(document.querySelectorAll('#analyze-mt-cols .mt-row')).map((r) => [r.querySelector('.mt-name').textContent, r.querySelector('select.mt-a').selectedOptions[0].textContent, r.querySelector('select.mt-b').selectedOptions[0].textContent])`))
      === J([['WT', 'Male', 'Female'], ['RAGKO', 'Male', 'Female']]));
  ok('the words follow the choice: Test for each column group, the Student option, the count',
    (await labelOf('analyze-mt-test')) === 'Test for each column group' &&
    (await textOf('#analyze-mt-test option[value="student"]')) === 'Student’s t test (assumes equal variances within each column group)' &&
    (await textOf('#analyze-mt-count')) === '2 column groups will be tested; the correction counts these 2 tests as one family. A column group you leave out is not tested and does not count toward the correction.');
  ok('Your data counts column groups, and the card line follows Compare', /^2 column groups tested · n = 6 to 7 per group in each column group/.test(await textOf('#analyze-data-check .data-check-head p') || await textOf('.data-check-head p')) &&
    /One comparison per column group, corrected across column groups\./.test(await textOf('.data-check')));
  await choose('#analyze-mt-test', 'paired');
  ok('a paired test says values pair across the two rows of a column group', (await textOf('#analyze-mt-paired-note')) === 'Values are matched by subcolumn: the first value in one row is paired with the first value in the other row of the same column group, and so on. A pair with a missing value is left out.');
  await choose('#analyze-mt-test', 'welch');
  let { result, graph } = await go();
  ok('the run stores the choice and no row list', J(Object.keys(result.spec).sort()) === J(['correction', 'direction', 'kind', 'test']) && result.spec.direction === 'rowsWithinCol');
  const sig = graph.spec.opts.sig || [];
  ok('two brackets, each from a column group’s Male bar to its Female bar, with the engine’s Holm-Šídák P',
    sig.length === 2 && J(sig.map((b) => [b.ca, b.ja, b.cb, b.jb])) === J([[0, 0, 1, 0], [0, 1, 1, 1]]) && sig.every((b, k) => near(b.p, colRows[k].p)));
  ok('the sheet is titled per column group, its table is headed Column group, and the family is the column groups',
    (await sheet(result.id, `html.textContent.includes('Multiple t tests — one per column group') && html.querySelector('table.multi-t th').textContent === 'Column group'
      && html.textContent.includes('WT') && html.textContent.includes('Male vs Female') && html.textContent.includes('The 2 column groups tested form one family for the correction.')
      && html.textContent.includes('Each column group is tested on its own values only; nothing is pooled across column groups.')`)) === true);
  ok('the report sentence sizes the groups per column group', (await sheet(result.id, `html.textContent.includes('n = 6 in the smallest group of a column group')`)) === true);

  // --- Both ---
  await openMultiT();
  await choose('#analyze-mt-direction', 'simpleBoth');
  ok('Both shows both lists, each with All and None, and counts four comparisons as one family',
    await exists('#analyze-mt-rows') && await exists('#analyze-mt-cols') && await exists('#analyze-mt-all') && await exists('#analyze-mt-cols-none') &&
    (await labelOf('analyze-mt-test')) === 'Test for each comparison' &&
    (await textOf('#analyze-mt-count')) === '4 comparisons will be tested (2 within rows, 2 within column groups); the correction counts these 4 tests as one family. A row or column group you leave out is not tested and does not count toward the correction.');
  ({ result, graph } = await go());
  const both = graph.spec.opts.sig || [];
  ok('the run corrects all four as one family: rows first, then column groups, with the engine’s P',
    result.spec.direction === 'simpleBoth' && both.length === 4 && J(both.map((b) => [b.ca, b.ja, b.cb, b.jb])) === J([[0, 0, 0, 1], [1, 0, 1, 1], [0, 0, 1, 0], [0, 1, 1, 1]]) &&
    both.every((b, k) => near(b.p, bothRows[k].p)));
  ok('the sheet shows two tables, one per direction, each under its label', (await sheet(result.id, `(() => {
    const labels = Array.from(html.querySelectorAll('.multi-t-direction')).map((x) => x.textContent), tables = html.querySelectorAll('table.multi-t');
    return J(labels) === J(['Column groups within each row', 'Rows within each column group']) && tables.length === 2
      && tables[0].querySelector('th').textContent === 'Row' && tables[1].querySelector('th').textContent === 'Column group'
      && tables[0].querySelectorAll('tbody tr').length === 2 && tables[1].querySelectorAll('tbody tr').length === 2
      && html.textContent.includes('The 4 comparisons tested form one family for the correction.');
  })()`.replace(/J\(/g, 'JSON.stringify('))) === true);

  // --- Chosen column groups and rows ---
  await openMultiT();
  await choose('#analyze-mt-direction', 'rowsWithinCol');
  await run(`document.querySelector('#analyze-mt-col-on-1') && document.querySelector('#analyze-mt-col-on-1').click()`);
  const swapped = await choose('#analyze-mt-cols [aria-label="First row for WT"]', 1);
  ok('choosing the row already on the other side swaps the two', swapped && J(await run(`Array.from(document.querySelectorAll('#analyze-mt-cols .mt-row')).map((r) => [r.querySelector('select.mt-a').selectedOptions[0].textContent, r.querySelector('select.mt-b').selectedOptions[0].textContent, r.querySelector('select.mt-a').disabled])`))
    === J([['Female', 'Male', false], ['Male', 'Female', true]]));
  ({ result, graph } = await go());
  const one = T.multipleTests([{ a: clean(FEMALE_WT), b: clean(MALE_WT) }], { test: 'welch', correction: 'holm-sidak' }).rows[0];
  ok('the run stores each column group’s choice as [column group, sheet row, sheet row]', J(result.spec.colComparisons) === J([[0, 1, 0]]) && result.spec.direction === 'rowsWithinCol');
  ok('one bracket, WT Female to WT Male, with the single test’s P', (graph.spec.opts.sig || []).length === 1 && J([graph.spec.opts.sig[0].ca, graph.spec.opts.sig[0].ja, graph.spec.opts.sig[0].cb, graph.spec.opts.sig[0].jb]) === J([1, 0, 0, 0]) && near(graph.spec.opts.sig[0].p, one.p));

  // --- The default is stored as before ---
  await openMultiT();
  ({ result, graph } = await go());
  ok('Column groups within each row stores no Compare field, and its brackets stay within each row',
    J(Object.keys(result.spec).sort()) === J(['correction', 'kind', 'test']) && (graph.spec.opts.sig || []).length === 2 && graph.spec.opts.sig.every((b, k) => b.ca === b.cb && near(b.p, rowRows[k].p)));

  // --- Save and reopen ---
  const s = await state();
  ok('the project is saved at version 29', s.v === 29);
  await run(`window.StatLab.loadStateJSON(${J(J(s))})`);
  const back = await state();
  ok('every Compare choice and its brackets survive save and reopen', J(back.results.map((r) => r.spec)) === J(s.results.map((r) => r.spec)) &&
    J(back.graphs.map((g) => g.spec.opts.sig)) === J(s.graphs.map((g) => g.spec.opts.sig)) && back.results.some((r) => r.spec.direction === 'simpleBoth'));

  // --- One row with data: rows cannot be compared ---
  await fixture(groupedTable([[MALE_WT, MALE_KO]], ['Male'], GROUPS, 'One row'));
  await openMultiT();
  const lone = await run(`Array.from((document.querySelector('#analyze-mt-direction') || { options: [] }).options).map((o) => [o.value, o.disabled, o.textContent])`);
  ok('with one row the row choices are disabled and say why', lone.length === 3 && !lone[0][1] && lone[1][1] && lone[2][1] && lone[1][2].endsWith(' — needs two rows with data'));

  // --- An empty sheet row between data rows: saved choices are sheet rows, brackets are places ---
  const E = [null, null, null, null, null, null];
  const GRID3 = [[[10, 12, 9, 11, 13, 8], [9, 11, 10, 12, 8, 10], [11, 9, 10, 12, 10, 9]], [E, E, E],
    [[25, 31, 28, 22, 35, 27], [12, 15, 11, 14, 13, 16], [18, 21, 17, 24, 20, 19]],
    [[38, 45, 41, 36, 50, 43], [14, 13, 17, 12, 15, 16], [26, 30, 24, 33, 28, 27]]];
  await fixture(groupedTable(GRID3, ['Day 0', '', 'Day 3', 'Day 7'], ['WT', 'RAGKO', 'μMT'], 'Time course'));
  await openMultiT();
  await choose('#analyze-mt-direction', 'rowsWithinCol');
  ok('with an empty sheet row, each column group starts at the first two rows with data (Day 0 vs Day 3)', J(await run(`Array.from(document.querySelectorAll('#analyze-mt-cols .mt-row')).map((r) => [r.querySelector('select.mt-a').value, r.querySelector('select.mt-b').value])`))
    === J([['0', '2'], ['0', '2'], ['0', '2']]));
  await choose('#analyze-mt-test', 'mannwhitney');
  await choose('#analyze-mt-correction', 'fdr-bh');
  await choose('#analyze-mt-cols [aria-label="Second row for WT"]', 3);
  await run(`document.querySelector('#analyze-mt-col-on-1') && document.querySelector('#analyze-mt-col-on-1').click()`);
  await choose('#analyze-mt-cols [aria-label="First row for μMT"]', 2);
  await choose('#analyze-mt-cols [aria-label="Second row for μMT"]', 3);
  ({ result, graph } = await go());
  const fdr = T.multipleTests([{ a: GRID3[0][0], b: GRID3[3][0] }, { a: GRID3[2][2], b: GRID3[3][2] }], { test: 'mannwhitney', correction: 'fdr-bh' }).rows;
  ok('the run stores sheet rows, the rank test and the FDR correction', J(result.spec.colComparisons) === J([[0, 0, 3], [2, 2, 3]]) && result.spec.test === 'mannwhitney' && result.spec.correction === 'fdr-bh');
  ok('the brackets place the rows by their place among rows with data, with the engine’s q values',
    J((graph.spec.opts.sig || []).map((b) => [b.ca, b.ja, b.cb, b.jb])) === J([[0, 0, 2, 0], [1, 2, 2, 2]]) && (graph.spec.opts.sig || []).every((b, k) => near(b.p, fdr[k].p)) && !near(fdr[0].p, fdr[0].pRaw));
  ok('the sheet names each column group with the two rows it compared', (await sheet(result.id, `(() => { const rows = Array.from(html.querySelectorAll('table.multi-t tbody tr')).map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]);
    return JSON.stringify(rows) === JSON.stringify([['WT', 'Day 0 vs Day 7'], ['μMT', 'Day 3 vs Day 7']]); })()`)) === true);

  // --- A paired test pairs the same subcolumn in the two rows ---
  await fixture(groupedTable(GRID, ROWS, GROUPS, 'Post-infection by sex'));
  await openMultiT();
  await choose('#analyze-mt-direction', 'rowsWithinCol');
  await choose('#analyze-mt-test', 'paired');
  ({ result, graph } = await go());
  const paired = T.multipleTests(colItems.map((x) => ({ a: x.a, b: x.b })), { test: 'paired', correction: 'holm-sidak' }).rows;
  ok('a paired test within each column group gives the engine’s P for subcolumn-matched pairs', result.spec.test === 'paired' && (graph.spec.opts.sig || []).length === 2 &&
    graph.spec.opts.sig.every((b, k) => near(b.p, paired[k].p)) && paired.every((r) => r.pairs === 6));

  // --- Both with some lines unticked: one family of what is ticked ---
  await openMultiT();
  await choose('#analyze-mt-direction', 'simpleBoth');
  await run(`document.querySelector('#analyze-mt-on-1') && document.querySelector('#analyze-mt-on-1').click()`);
  await run(`document.querySelector('#analyze-mt-col-on-1') && document.querySelector('#analyze-mt-col-on-1').click()`);
  const partialCount = await textOf('#analyze-mt-count');
  ({ result, graph } = await go());
  const partial = engine([rowItems[0], colItems[0]]);
  ok('Both with Female and RAGKO unticked: two comparisons, one family, both lists saved', partialCount.startsWith('2 comparisons will be tested (1 within rows, 1 within column groups)') &&
    J(result.spec.comparisons) === J([[0, 0, 1]]) && J(result.spec.colComparisons) === J([[0, 0, 1]]) &&
    J((graph.spec.opts.sig || []).map((b) => [b.ca, b.ja, b.cb, b.jb])) === J([[0, 0, 0, 1], [0, 0, 1, 0]]) && (graph.spec.opts.sig || []).every((b, k) => near(b.p, partial[k].p)));

  // --- Deleting a column group keeps every saved analysis on its own groups ---
  const MALE_MU = [30, 33, 28, 35, 31, 29, 32], FEMALE_MU = [25, 27, 22, 29, 24, 26, 23];
  await fixture(groupedTable([[MALE_WT, MALE_KO, MALE_MU], [FEMALE_WT, FEMALE_KO, FEMALE_MU]], ROWS, ['WT', 'RAGKO', 'μMT'], 'Three groups'));
  await openMultiT();
  await choose('#analyze-mt-direction', 'rowsWithinCol');
  await run(`document.querySelector('#analyze-mt-col-on-0') && document.querySelector('#analyze-mt-col-on-0').click()`);
  const kept = await go();
  await openMultiT();
  const plainRun = await go();
  const keptP = engine([{ a: MALE_KO, b: FEMALE_KO }, { a: MALE_MU, b: FEMALE_MU }]);
  ok('fixture: the kept analysis tests RAGKO and μMT', J(kept.result.spec.colComparisons) === J([[1, 0, 1], [2, 0, 1]]) && (kept.graph.spec.opts.sig || []).every((b, k) => near(b.p, keptP[k].p)));
  await run(`document.querySelector('#nav-tables .nav-item[data-view="data"]').click()`);
  const deleted = await run(`(() => { window.confirm = () => true;
    const th = Array.from(document.querySelectorAll('th')).find((t) => t.querySelector('input.colname') && t.querySelector('input.colname').value === 'WT' && t.querySelector('.coldel'));
    if (!th) return false; th.querySelector('.coldel').click(); return true; })()`);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const after = await state(), keptAfter = after.results.find((r) => r.id === kept.result.id), plainAfter = after.results.find((r) => r.id === plainRun.result.id);
  const keptGraph = after.graphs.find((g) => g.id === kept.result.graphId) || { spec: { opts: {} } };
  ok('after deleting WT, the Compare analysis still tests RAGKO and μMT, at their new places, with the same P values', deleted && !!keptAfter &&
    J(keptAfter.spec.colComparisons) === J([[0, 0, 1], [1, 0, 1]]) && J((keptGraph.spec.opts.sig || []).map((b) => b.ja)) === J([0, 1]) && (keptGraph.spec.opts.sig || []).every((b, k) => near(b.p, keptP[k].p)));
  ok('an analysis of WT vs RAGKO in each row is not moved onto other groups: it reports the comparisons as gone', !!plainAfter && J(plainAfter.spec.comparisons) === J([[0, -1, 0], [1, -1, 0]]) &&
    (await sheet(plainRun.result.id, `html.textContent.includes('no longer has data')`)) === true);

  ok('no renderer errors', errors.length === 0);
  if (failed.length) { console.log(`\n${failed.length} Compare UI checks FAILED:\n` + failed.map((n) => '  ' + n).join('\n')); finish(1); return; }
  console.log(`\n${pass} multiple t tests Compare UI checks passed`);
  finish(0);
}).catch((error) => { console.error(error); finish(1); });
function finish(code) {
  if (win && !win.isDestroyed()) win.destroy();
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}
