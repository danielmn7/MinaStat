// The order an author gave a graph's groups, kept when the graph is rebuilt from its table
// (js/graph-order.js): after a data edit and when the analyses it shows change. A graph that
// follows the table goes on following it; a reordered graph keeps its order, through a renamed
// group, a removed one and added ones.
// Run: node tests/graph-order.check.js
const GraphOrder = require('../js/graph-order.js');

let pass = 0, fail = 0;
function ok(name, condition) { if (condition) { console.log('PASS', name); pass++; } else { console.log('FAIL', name); fail++; } }
const J = JSON.stringify, same = (a, b) => J(a) === J(b);
const kept = (was, now) => { const order = GraphOrder.kept(was, now); return order ? order.map((i) => now[i]) : null; };

// ---- kept: the positions of the table's names in the graph's order ----
ok('a graph in the table’s order has nothing to keep', GraphOrder.kept(['A', 'B', 'C'], ['A', 'B', 'C']) === null);
ok('a reordered graph keeps its order', same(GraphOrder.kept(['C', 'A', 'B'], ['A', 'B', 'C']), [2, 0, 1]) && same(kept(['C', 'A', 'B'], ['A', 'B', 'C']), ['C', 'A', 'B']));
ok('a graph in the table’s order follows a column added to the table, wherever it is', kept(['A', 'B'], ['A', 'B', 'C']) === null && kept(['A', 'C'], ['A', 'B', 'C']) === null);
ok('a reordered graph puts columns new to the table after its own', same(kept(['B', 'A'], ['A', 'B', 'C', 'D']), ['B', 'A', 'C', 'D']));
ok('a column no longer in the table leaves the order', same(kept(['C', 'B', 'A'], ['A', 'C']), ['C', 'A']) && kept(['A', 'B', 'C'], ['A', 'C']) === null);
ok('one renamed column keeps its place in a reordered graph', same(kept(['C', 'A', 'B'], ['A2', 'B', 'C']), ['C', 'A2', 'B']));
ok('also when the renamed column is the only one that was moved', same(kept(['C', 'A', 'B'], ['A', 'B', 'C2']), ['C2', 'A', 'B']));
ok('a renamed column in a graph that follows the table changes nothing', kept(['A', 'B', 'C'], ['A', 'B2', 'C']) === null);
ok('several names changed at once are new columns, placed after those that are still there', same(kept(['C', 'A', 'B'], ['A', 'X', 'Y', 'C']), ['C', 'A', 'X', 'Y']));
ok('all names changed (the table was transposed or replaced): the table’s order', kept(['C', 'A', 'B'], ['X', 'Y', 'Z']) === null);
ok('two columns with one name keep their order', same(GraphOrder.kept(['B', 'A', 'A'], ['A', 'A', 'B']), [2, 0, 1]));
ok('lists that are not lists keep nothing', GraphOrder.kept(null, ['A']) === null && GraphOrder.kept(['A'], undefined) === null);

// ---- carry: a column graph ----
const G = (name, values) => ({ name, values });
const column = () => ({ chartType: 'bar', groups: [G('A', [1, 2]), G('B', [3, 4]), G('C', [5, 6])],
  opts: { errorType: 'sem', sig: [{ i: 0, j: 2, name: 'A vs C', p: 0.01 }, { i: 1, j: 2, name: 'B vs C', p: 0.2 }] } });
const oldColumn = { chartType: 'box', groups: [G('C', []), G('A', []), G('B', [])], opts: { colors: ['#c', '#a', '#b'] } };
const carried = GraphOrder.carry(oldColumn, column());
ok('a rebuilt column graph takes the graph’s order, each group with its own values',
  same(carried.groups, [G('C', [5, 6]), G('A', [1, 2]), G('B', [3, 4])]));
ok('its brackets still join the same groups', same(carried.opts.sig.map((b) => [carried.groups[b.i].name, carried.groups[b.j].name, b.name]), [['A', 'C', 'A vs C'], ['B', 'C', 'B vs C']]) &&
  same(carried.opts.sig.map((b) => [b.i, b.j]), [[1, 0], [2, 0]]));
ok('nothing else of the rebuilt graph changes', carried.chartType === 'bar' && carried.opts.errorType === 'sem' && carried.opts.sig[0].p === 0.01 && !('colors' in carried.opts));
const untouched = column(), bytes = J(untouched);
ok('a graph that follows the table is returned as it was rebuilt', J(GraphOrder.carry({ groups: [G('A'), G('B'), G('C')] }, untouched)) === bytes);
ok('a graph without groups before (another kind of graph) is returned as it was rebuilt', J(GraphOrder.carry({ chartType: 'xy', xs: [1], ys: [2] }, column())) === bytes && J(GraphOrder.carry(null, column())) === bytes);
const noSig = GraphOrder.carry(oldColumn, { chartType: 'bar', groups: [G('A', [1]), G('B', [2]), G('C', [3])], opts: {} });
ok('a graph without brackets is reordered too', same(noSig.groups.map((g) => g.name), ['C', 'A', 'B']) && !('sig' in noSig.opts));

// ---- carry: a grouped graph (rows are the categories, columns the series) ----
const grouped = () => ({ chartType: 'grouped', rowNames: ['Day 1', 'Day 2', 'Day 3'], colNames: ['WT', 'KO'],
  cells: [['w1', 'k1'], ['w2', 'k2'], ['w3', 'k3']],
  opts: { sig: [{ ca: 0, ja: 0, cb: 0, jb: 1, name: 'Day 1: WT vs KO' }, { cat: 2, ja: 0, jb: 1, name: 'Day 3: WT vs KO' }, { ca: 0, ja: 1, cb: 2, jb: 1, name: 'KO: Day 1 vs Day 3' }] } });
const rows = GraphOrder.carry({ rowNames: ['Day 3', 'Day 1', 'Day 2'], colNames: ['WT', 'KO'] }, grouped());
ok('a rebuilt grouped graph takes the graph’s row order, each row with its own cells', same(rows.rowNames, ['Day 3', 'Day 1', 'Day 2']) && same(rows.cells, [['w3', 'k3'], ['w1', 'k1'], ['w2', 'k2']]) && same(rows.colNames, ['WT', 'KO']));
ok('its brackets follow their rows (both endpoints, and the older one-row form)', same(rows.opts.sig.map((b) => [b.ca, b.cb, b.cat, b.ja, b.jb]), [[1, 1, undefined, 0, 1], [undefined, undefined, 0, 0, 1], [1, 0, undefined, 1, 1]]));
const series = GraphOrder.carry({ rowNames: ['Day 1', 'Day 2', 'Day 3'], colNames: ['KO', 'WT'] }, grouped());
ok('and the graph’s series order, in every row', same(series.colNames, ['KO', 'WT']) && same(series.cells, [['k1', 'w1'], ['k2', 'w2'], ['k3', 'w3']]) && same(series.rowNames, ['Day 1', 'Day 2', 'Day 3']));
ok('its brackets follow their series', same(series.opts.sig.map((b) => [b.ja, b.jb]), [[1, 0], [1, 0], [0, 0]]) && same(series.opts.sig.map((b) => [b.ca, b.cb, b.cat]), [[0, 0, undefined], [undefined, undefined, 2], [0, 2, undefined]]));
const both = GraphOrder.carry({ rowNames: ['Day 2', 'Day 1', 'Day 3'], colNames: ['KO', 'WT'] }, grouped());
ok('rows and series together', same(both.cells, [['k2', 'w2'], ['k1', 'w1'], ['k3', 'w3']]) && same(both.opts.sig[2], { ca: 1, ja: 0, cb: 2, jb: 0, name: 'KO: Day 1 vs Day 3' }));
const ragged = { chartType: 'grouped', rowNames: ['a', 'b'], colNames: ['x', 'y'], cells: [['1']], opts: {} }, raggedBytes = J(ragged);
ok('cells that do not match the names are left alone', J(GraphOrder.carry({ rowNames: ['b', 'a'], colNames: ['y', 'x'] }, ragged)) === raggedBytes);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
console.log('Graph order checks passed');
