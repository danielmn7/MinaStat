// Log transform (js/log-transform.js): a table holding the logarithm of each value of another table,
// which it follows (project version 30). Decision: .hermes/verification/task1-log-transform/log-transform-decision.md
// Run with: npm run test
const assert = require('assert');
const D = require('../js/data.js');
const L = require('../js/log-transform.js');
const T = require('../js/stats-tests.js');

let pass = 0;
function ok(name, value) { assert.ok(value, name); console.log('PASS', name); pass++; }
function equal(name, actual, expected) { assert.deepStrictEqual(actual, expected, name); console.log('PASS', name); pass++; }

function column(id, name, groups) {
  const t = new D.DataTable('column', name);
  t.id = id; t.setColumns(Object.keys(groups));
  const n = Math.max(...Object.values(groups).map((v) => v.length));
  t.rows = Array.from({ length: n }, (_, r) => Object.values(groups).map((v) => (v[r] == null ? '' : String(v[r]))));
  return t;
}
// The IL-6 example of the session's R check (scratch lnanova-scripts/check.R, seed 20261213).
const IL6 = { Vehicle: [6.65, 8.22, 27.05, 9.28, 18.08, 13.55, 7.12, 5.8], 'Drug A': [7.26, 15.39, 15.49, 16, 5.2, 12.05, 11.91, 20.56],
  'Drug B': [28.28, 37.75, 18.41, 20.05, 33.94, 30.13, 46.06, 26.96] };
const child = (source, rec, id = 'log1') => { const c = new D.DataTable(source.type, source.name + ' (log10)'); c.id = id; c.logOf = Object.assign({ sourceTableId: source.id }, rec); L.apply(source, c); return c; };

// ---------- one cell, each base ----------
{
  const src = column('t1', 'IL-6 level', { A: [2, 8, 1024] });
  const want = { log10: Math.log10, ln: Math.log, log2: Math.log2 };
  Object.keys(want).forEach((base) => {
    const { rows, skipped } = L.build(src, L.settings(src, { base }));
    equal(`${base}: each value becomes its ${base}, kept to full precision as text`, rows.map((r) => Number(r[0])), [2, 8, 1024].map(want[base]));
    ok(`${base}: nothing is skipped when every value is positive`, skipped.length === 0);
  });
  ok('the default base is log10, and an unknown base falls back to it', L.settings(src).base === 'log10' && L.settings(src, { base: 'log7' }).base === 'log10');
  ok('a Column table records no axes', !('axes' in L.settings(src, { base: 'ln', axes: ['x'] })));
}

// ---------- blanks, text, zero and negative values ----------
{
  const src = column('t1', 'IL-6 level', { Vehicle: [6.65, '', 0, 'n.d.'], 'Drug A': [7.26, -0.4, 5.2, ' 12 '] });
  const { rows, skipped } = L.build(src, { base: 'log10' });
  equal('a blank stays blank, text is copied, zero and negative values become blank', rows.map((r) => r.map((v) => (v === '' || Number.isNaN(Number(v)) ? v : Number(v).toFixed(6)))),
    [[Math.log10(6.65).toFixed(6), Math.log10(7.26).toFixed(6)], ['', ''], ['', Math.log10(5.2).toFixed(6)], ['n.d.', Math.log10(12).toFixed(6)]]);
  equal('the skipped cells are listed with where they are and why', skipped, [{ r: 1, c: 1, value: '-0.4', why: 'negative' }, { r: 2, c: 0, value: '0', why: 'zero' }]);
  equal('they are described in words, in sheet order, with a true minus sign', L.describe(skipped, src), 'Drug A row 2 (−0.4), Vehicle row 3 (0)');
  const many = Array.from({ length: 9 }, (_, r) => ({ r, c: 0, value: '0', why: 'zero' }));
  ok('a long list is cut after six, saying how many more', /Vehicle row 6 \(0\), and 3 more$/.test(L.describe(many, src)));
}

// ---------- Grouped tables ----------
{
  const g = new D.DataTable('grouped', 'Body weight');
  g.id = 'g1'; g.groupNames = ['WT', 'KO']; g.nsub = 2; g.rowTitles = ['Day 1', 'Day 3'];
  g.rows = [['10', '20', '30', '0'], ['40', '', '50', '60']];
  const c = child(g, { base: 'ln' });
  equal('a Grouped table: every value cell becomes its logarithm; the layout and row titles are copied', { rows: c.rows.map((r) => r.map((v) => (v === '' ? '' : Number(v)))), groupNames: c.groupNames, nsub: c.nsub, rowTitles: c.rowTitles, type: c.type },
    { rows: [[Math.log(10), Math.log(20), Math.log(30), ''], [Math.log(40), '', Math.log(50), Math.log(60)]], groupNames: ['WT', 'KO'], nsub: 2, rowTitles: ['Day 1', 'Day 3'], type: 'grouped' });
  equal('a skipped Grouped cell is named by its row title, group and replicate', L.describe(c._logSkipped, g), 'Day 1, KO replicate 2 (0)');
  ok('the copied lists are copies, not the original\'s arrays', c.groupNames !== g.groupNames && c.rowTitles !== g.rowTitles && c.rows[0] !== g.rows[0]);
}

// ---------- XY tables: X, Y or both ----------
{
  const xy = new D.DataTable('xy', 'Dose response');
  xy.id = 'x1'; xy.setColumns(['Dose', 'Response', 'Response 2']);
  xy.rows = [['0.1', '5', '6'], ['1', '50', '40'], ['10', '500', '']];
  const logs = (rows, c) => rows.map((r) => (r[c] === '' ? '' : Number(r[c])));
  const y = L.build(xy, L.settings(xy)), x = L.build(xy, L.settings(xy, { axes: ['x'] })), both = L.build(xy, L.settings(xy, { axes: ['y', 'x'] }));
  ok('XY: by default the Y values are transformed and X is copied', logs(y.rows, 0).join() === '0.1,1,10' && logs(y.rows, 1).join() === [5, 50, 500].map(Math.log10).join() && logs(y.rows, 2).join() === [6, 40].map(Math.log10).join() + ',');
  ok('XY: X only transforms the X column', logs(x.rows, 0).join() === [0.1, 1, 10].map(Math.log10).join() && logs(x.rows, 1).join() === '5,50,500');
  ok('XY: both transforms every column', logs(both.rows, 0).join() === [0.1, 1, 10].map(Math.log10).join() && logs(both.rows, 1).join() === [5, 50, 500].map(Math.log10).join());
  equal('XY: the axes are kept in X, Y order and an empty choice falls back to Y', [L.settings(xy, { axes: ['y', 'x'] }).axes, L.settings(xy, { axes: [] }).axes, L.settings(xy, { axes: ['z'] }).axes], [['x', 'y'], ['y'], ['y']]);
  equal('XY: the default names say which values were transformed', ['y', 'x', 'both'].map((k) => L.defaultName('Dose response', L.settings(xy, { axes: k === 'both' ? ['x', 'y'] : [k] }))),
    ['Dose response (log10)', 'Dose response (log10 X)', 'Dose response (log10 X and Y)']);
  const c = child(xy, { base: 'log10', axes: ['x'] });
  equal('XY: the record keeps the axes', c.logOf, { sourceTableId: 'x1', base: 'log10', axes: ['x'] });
  c.name = 'Dose response (log10 X)';
  ok('XY: the sidebar label of a default-named X transform is "log10 X"', L.shortLabel(c, 'Dose response') === 'log10 X');
}

// ---------- apply: the child follows its source ----------
{
  const src = column('t1', 'IL-6 level', IL6);
  src.columns[1].id = 'col_b';
  src.setSampleId(0, 'mouse 1');
  const c = child(src, { base: 'log10' });
  c.notes = 'my notes'; c.name = 'IL-6 level (log10)';
  ok('the child keeps its own id, name and notes', c.id === 'log1' && c.name === 'IL-6 level (log10)' && c.notes === 'my notes');
  equal('the child has the source\'s columns, with the same column ids', c.columns, [{ name: 'Vehicle', role: 'group' }, { name: 'Drug A', role: 'group', id: 'col_b' }, { name: 'Drug B', role: 'group' }]);
  ok('the child has the source\'s sample IDs', c.getSampleId(0) === 'mouse 1');
  // The source changes: a value, a column name, a new column and its type.
  src.rows[0][0] = '66.5'; src.columns[0].name = 'Saline'; src.addColumn('Drug C'); src.rows[0][3] = '1000';
  L.apply(src, c);
  ok('after the source changes, the child follows: values, names and the new column', Number(c.rows[0][0]) === Math.log10(66.5) && c.columns[0].name === 'Saline' && c.columns.length === 4 && Number(c.rows[0][3]) === 3);
  ok('the child\'s notes and name are left alone', c.notes === 'my notes' && c.name === 'IL-6 level (log10)');
  src.type = 'grouped'; src.groupNames = ['A', 'B']; src.nsub = 2; src.rowTitles = []; src.rows = [['1', '10', '100', '1000']];
  L.apply(src, c);
  ok('when the source becomes a Grouped table the child becomes one too, with no columns', c.type === 'grouped' && c.columns.length === 0 && c.nsub === 2 && c.rows[0].map(Number).join() === '0,1,2,3');
  src.type = 'column'; src.setColumns(['A']); src.rows = [['10']]; delete src.groupNames; delete src.nsub; delete src.rowTitles;
  L.apply(src, c);
  ok('and back to Column: the grouped fields are removed', c.type === 'column' && !('groupNames' in c) && !('nsub' in c) && !('rowTitles' in c) && Number(c.rows[0][0]) === 1);
}

// ---------- an XY choice survives a type round trip; reasons in words ----------
{
  const xy = new D.DataTable('xy', 'Dose'); xy.id = 'x2'; xy.setColumns(['Dose', 'Response']); xy.rows = [['10', '100']];
  const c = child(xy, { base: 'log10', axes: ['x', 'y'] });
  xy.type = 'column'; xy.columns.forEach((col) => { col.role = 'group'; }); L.apply(xy, c);
  xy.type = 'xy'; xy.columns[0].role = 'x'; xy.columns[1].role = 'y'; L.apply(xy, c);
  ok('an XY log table keeps its choice of X and Y while its original is briefly another type',
    JSON.stringify(c.logOf.axes) === JSON.stringify(['x', 'y']) && Number(c.rows[0][0]) === 1 && Number(c.rows[0][1]) === 2);
  const src = column('t1', 'IL-6 level', { A: [0, 1e400, -2] });
  const { skipped } = L.build(src, { base: 'log10' });
  equal('a value too large to be a number is listed as infinite, and the reasons say so', [skipped.map((x) => x.why), L.whyWords(skipped), L.whyWords(skipped.filter((x) => x.why !== 'infinite'))],
    [['zero', 'infinite', 'negative'], 'zero, negative or infinite', 'zero or negative']);
}

// ---------- what cannot be log-transformed ----------
{
  const surv = new D.DataTable('survival', 'Survival'); surv.rows[0] = ['3', '1', 'WT'];
  const empty = new D.DataTable('column', 'Empty');
  const src = column('t1', 'IL-6 level', IL6), c = child(src, { base: 'log10' });
  ok('a Survival table is refused', /Survival tables hold times and events/.test(L.refusal(surv)));
  ok('a table with no values is refused', L.refusal(empty) === 'This table has no values yet.');
  ok('a log table is refused', L.refusal(c) === 'This table already holds logarithms.');
  ok('a Column table with values is accepted', L.refusal(src) === null);
  surv.id = 's1'; const sc = child(surv, { base: 'log10' });
  ok('a log table whose original became a Survival table has no values and says why', !sc.hasData() && /Survival tables/.test(sc._logRefusal));
}

// ---------- labels and display ----------
{
  const src = column('t1', 'IL-6 level', IL6), c = child(src, { base: 'log2' });
  c.name = 'IL-6 level (log2)';
  ok('the sidebar label of a default-named log table is its transform', L.shortLabel(c, 'IL-6 level') === 'log2');
  c.name = 'my logs';
  ok('a renamed log table shows its name instead', L.shortLabel(c, 'IL-6 level') === null);
  equal('the sheet shows numbers to 4 decimals and anything else as it is', ['0.8228216453031045', '-6.5', '', 'n.d.', '3'].map(L.display), ['0.8228', '-6.5000', '', 'n.d.', '3.0000']);
  const other = column('t9', 'Other', { A: [1] });
  equal('childrenOf finds the log tables of one table, in table order', L.childrenOf([src, c, other, child(src, { base: 'ln' }, 'log2')], 't1').map((t) => t.id), ['log1', 'log2']);
}

// ---------- the saved record (js/data.js) ----------
{
  const good = { sourceTableId: 't1', base: 'ln' }, xy = { sourceTableId: 't1', base: 'log10', axes: ['x', 'y'] };
  ok('a well-formed record is kept as a fresh copy', JSON.stringify(D.logOf(good)) === JSON.stringify(good) && D.logOf(good) !== good &&
    JSON.stringify(D.logOf(xy)) === JSON.stringify(xy) && D.logOf(xy).axes !== xy.axes);
  ok('a damaged record is dropped', [null, 'x', [], {}, { sourceTableId: '', base: 'ln' }, { sourceTableId: 't1', base: 'log7' }, { sourceTableId: 't1', base: 'ln', axes: [] },
    { sourceTableId: 't1', base: 'ln', axes: ['x', 'x'] }, { sourceTableId: 't1', base: 'ln', axes: ['z'] }, { sourceTableId: 't1', base: 'ln', axes: 'x' }].every((o) => D.logOf(o) === null));
  const t = D.fromJSON({ id: 'log1', type: 'column', name: 'IL-6 level (log10)', columns: [{ name: 'A', role: 'group' }], rows: [['1']], logOf: { sourceTableId: 't1', base: 'log10', extra: 1 } });
  equal('opening a project keeps the record (unknown keys left out)', t.logOf, { sourceTableId: 't1', base: 'log10' });
  const bad = D.fromJSON({ id: 'log1', type: 'column', name: 'x', columns: [{ name: 'A', role: 'group' }], rows: [['1']], logOf: { base: 'log10' } });
  ok('a damaged record is dropped on opening, and the table keeps its values', !('logOf' in bad) && bad.rows[0][0] === '1');
  const plain = D.fromJSON({ id: 't1', type: 'column', name: 'x', columns: [{ name: 'A', role: 'group' }], rows: [['1']] });
  ok('an ordinary table has no record', !('logOf' in plain));
}

// ---------- analyses of the log table are analyses of the logarithms ----------
{
  const src = column('t1', 'IL-6 level', IL6), c = child(src, { base: 'log10' });
  const a = T.oneWayANOVA(c.groups());
  // R 4.x: aov(log10(y) ~ g) on the same values gives F(2, 21) = 12.4674, P = 0.000269664 (scratch lnanova-scripts/check.R).
  ok('one-way ANOVA on the log table equals R\'s ANOVA on log10 values: F(2, 21) = 12.4674, P = 0.000269664',
    a.dfB === 2 && a.dfW === 21 && Math.abs(a.F - 12.4674) < 5e-4 && Math.abs(a.p - 0.000269664) / 0.000269664 < 1e-5);
  const tk = T.posthoc(a, 'tukey');
  const comps = Array.isArray(tk) ? tk : tk.comparisons;
  // R TukeyHSD: C-A diff 0.444608, p adj 0.000432673 (MinaStat reports A − C).
  const ac = comps.find((x) => Math.abs(Math.abs(x.diff) - 0.444608) < 1e-5);
  ok('Tukey on the log table equals R\'s TukeyHSD on log10 values (Vehicle vs Drug B: |diff| 0.444608, P 0.000432673)', ac && Math.abs(ac.p - 0.000432673) / 0.000432673 < 1e-5);
}

console.log(`\n${pass} log transform checks passed`);
