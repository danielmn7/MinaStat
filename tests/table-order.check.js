// Moving a group to another place in its table (js/data.js): a Column table's column, a Grouped
// table's column group with its replicate subcolumns, or one of its rows with its title. The values
// go with their group, nothing else moves, and moving back gives the table it was.
// Run: node tests/table-order.check.js
const D = require('../js/data.js');

let pass = 0, fail = 0;
function ok(name, condition, detail) { if (condition) { console.log('PASS', name); pass++; } else { console.log('FAIL', name, detail === undefined ? '' : detail); fail++; } }
const J = JSON.stringify, same = (a, b) => J(a) === J(b);
const copy = (t) => D.fromJSON(JSON.parse(J(t)));

const proto = D.DataTable.prototype;
ok('a table can move a column, a column group and a row', ['moveColumn', 'moveGroup', 'moveRow'].every((m) => typeof proto[m] === 'function'));
if (fail) { console.log(`\n${pass} table-order checks passed, ${fail} FAILED`); process.exit(1); }

// ---- a Column table ----
const col = D.fromJSON({ id: 't', type: 'column', name: 'Doses',
  columns: [{ name: 'A', id: 'c1' }, { name: 'B', id: 'c2' }, { name: 'C', id: 'c3' }, { name: 'D' }],
  rows: [['1', '2', '3', '4'], ['5', '6', '7', '8'], ['9', '10']], sampleIds: ['m1', 'm2', 'm3'] });
const c0 = copy(col);
col.moveColumn(0, 2);
ok('a column moves to its new place', same(col.columns.map((c) => c.name), ['B', 'C', 'A', 'D']));
ok('its values go with it, in every row', same(col.rows, [['2', '3', '1', '4'], ['6', '7', '5', '8'], ['10', '', '9', '']]));
ok('its id goes with it, so analyses keep meaning it', same(col.columns.map((c) => c.id), ['c2', 'c3', 'c1', undefined]));
ok('every column stays a group', col.columns.every((c) => c.role === 'group'));
ok('sample IDs stay with their rows', same(col.sampleIds, ['m1', 'm2', 'm3']));
ok('the groups an analysis reads are in the new order', same(col.groups().map((g) => g.name + ':' + g.values.join(' ')), ['B:2 6 10', 'C:3 7', 'A:1 5 9', 'D:4 8']));
col.moveColumn(2, 0);
const nameIds = (t) => t.columns.map((c) => [c.name, c.id]);
ok('moving it back gives the table it was (a short row is filled out)', same(nameIds(col), nameIds(c0)) && same(col.rows.slice(0, 2), c0.rows.slice(0, 2)) && same(col.rows[2], ['9', '10', '', '']));
const before = J(col);
[[0, 0], [-1, 1], [0, 4], [4, 0], [1.5, 2], ['1', 2], [null, 1]].forEach(([f, t]) => col.moveColumn(f, t));
ok('a move to the same place, outside the table or not by place changes nothing', J(col) === before);
const right = copy(c0); right.moveColumn(1, 3);
ok('a column moved right lands after the ones it passed', same(right.columns.map((c) => c.name), ['A', 'C', 'D', 'B']) && same(right.rows[0], ['1', '3', '4', '2']));

// ---- a Grouped table ----
const gr = D.fromJSON({ id: 'g', type: 'grouped', name: 'Two-way', groupNames: ['Ctrl', 'Drug', 'Both'], nsub: 2,
  rowTitles: ['Male', '', 'Old'],
  rows: [['1', '2', '3', '4', '5', '6'], ['7', '', '9', '10', '', '12'], ['13', '14', '15', '16', '17', '18'], ['', '', '', '', '', '']] });
const g0 = copy(gr), cm0 = g0.cellsMatrix();
gr.moveGroup(2, 0);
ok('a column group moves to its new place', same(gr.groupNames, ['Both', 'Ctrl', 'Drug']));
ok('its replicate subcolumns go with it, blanks included', same(gr.rows[0], ['5', '6', '1', '2', '3', '4']) && same(gr.rows[1], ['', '12', '7', '', '9', '10']));
const cm1 = gr.cellsMatrix();
ok('each cell keeps its values', cm1.rowNames.every((r, i) => cm1.colNames.every((c, j) => same(cm1.cells[i][j], cm0.cells[i][cm0.colNames.indexOf(c)]))));
ok('the rows and their titles are unchanged', same(gr.rowTitles, g0.rowTitles) && same(cm1.rowNames, cm0.rowNames));
gr.moveGroup(0, 2);
ok('moving the group back gives the table it was', J(gr) === J(g0));
[[1, 1], [0, 3], [-1, 0]].forEach(([f, t]) => gr.moveGroup(f, t));
ok('a group move to the same place or outside the table changes nothing', J(gr) === J(g0));

// ---- a Grouped table's rows ----
const rw = copy(g0);
rw.moveRow(0, 2);
ok('a row moves to its new place with its values', same(rw.rows.map((r) => r[0]), ['7', '13', '1', '']));
ok('a row without a title keeps the name it had', same(rw.cellsMatrix().rowNames, ['Row 2', 'Old', 'Male']));
ok('so does a row it passes, and its title is written out', same(rw.rowTitles.slice(0, 3), ['Row 2', 'Old', 'Male']));
ok('the column groups are unchanged', same(rw.groupNames, g0.groupNames));
ok('a row title list shorter than the rows is filled out', rw.rowTitles.length === rw.rows.length);
const rw2 = copy(g0); rw2.moveRow(3, 0);
ok('an empty row moves too, and the rows with data keep their names', same(rw2.rows[0], ['', '', '', '', '', '']) && same(rw2.cellsMatrix().rowNames, ['Male', 'Row 2', 'Old']));
const cmr = rw.cellsMatrix();
ok('each row keeps its cells', cmr.rowNames.every((r, i) => same(cmr.cells[i], cm0.cells[cm0.rowNames.indexOf(r)])));
rw.moveRow(2, 0);
ok('moving the row back gives the values and names it had', same(rw.rows, g0.rows) && same(rw.cellsMatrix().rowNames, cm0.rowNames));
const plain = copy(c0); plain.moveRow(0, 1);
ok('rows of a Column table are not groups: moveRow leaves them alone', J(plain) === J(c0));

console.log(`\n${pass} table-order checks passed${fail ? `, ${fail} FAILED` : ''}`);
if (fail) process.exit(1);
