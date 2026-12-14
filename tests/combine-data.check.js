// Combine data (js/combine.js): bringing Column tables, or Grouped tables, together in a new table, what
// changed in the sources since, and what was edited by hand. Decisions: .hermes/verification/combine-data/decision.md,
// .hermes/verification/combine-grouped/decisions.md.
// Run with: npm run test
const assert = require('assert');
const D = require('../js/data.js');
const C = require('../js/combine.js');

let pass = 0;
function ok(name, value) { assert.ok(value, name); console.log('PASS', name); pass++; }
function equal(name, actual, expected) { assert.deepStrictEqual(actual, expected, name); console.log('PASS', name); pass++; }

function column(id, name, groups) {
  const t = new D.DataTable('column', name);
  t.id = id; t.setColumns(Object.keys(groups));
  const n = Math.max(...Object.values(groups).map((v) => v.length));
  t.rows = Array.from({ length: n }, (_, r) => Object.values(groups).map((v) => (v[r] == null ? '' : String(v[r]))));
  t.ensureRows(8);
  return t;
}
const male = column('t1', 'Infarct size — male', { Sham: [2.1, 1.8, 2.6], MI: [38.2, 42.5, 35.9, 44.1], 'MI + Drug': [24.8, 27.3] });
const female = column('t2', 'Infarct size — female', { Sham: [1.9, 2.3], MI: [31.4, 34.8, 29.6], 'MI + Drug': [21.2, 18.9, 23.4] });
const ef = column('t3', 'Ejection fraction', { Sham: [62.1, 58.4], MI: [34.2, 38.6] });
const tables = [male, female, ef];
const live = (id) => tables.find((t) => t.id === id);
const before = JSON.stringify(tables);

// ----- what a table contributes -----
equal('a source is the columns that hold data, cells from the top with the blank end left off', C.source(male),
  { tableId: 't1', name: 'Infarct size — male', columns: ['Sham', 'MI', 'MI + Drug'], cells: [['2.1', '1.8', '2.6'], ['38.2', '42.5', '35.9', '44.1'], ['24.8', '27.3']] });
{
  const gap = column('g', 'Gap', { A: [1, '', 3], B: [], C: [5] });
  equal('a blank cell inside a column keeps its row; a column with no data is left out', C.source(gap), { tableId: 'g', name: 'Gap', columns: ['A', 'C'], cells: [['1', '', '3'], ['5']] });
}
equal('R1: only Column and Grouped tables with data can be combined', [C.refusal(male), C.refusal(new D.DataTable('xy')), C.refusal(new D.DataTable('grouped')), C.refusal(new D.DataTable('survival')), C.refusal(new D.DataTable('column')), C.refusal(null)],
  ['', 'XY table: only Column and Grouped tables can be combined for now.', 'This table has no data yet.', 'Survival table: only Column and Grouped tables can be combined for now.', 'This table has no data yet.', 'This table is no longer in the project.']);

// ----- names -----
equal('tables are told apart by what their names do not share', C.labels(['Infarct size — male', 'Infarct size — female']), { labels: ['male', 'female'], stem: 'Infarct size' });
equal('only whole words are shared', C.labels(['Male', 'Female']), { labels: ['Male', 'Female'], stem: '' });
equal('a shared ending is dropped too', C.labels(['WT (week 4)', 'KO (week 4)']), { labels: ['WT', 'KO'], stem: '' });
equal('names with nothing to tell them apart are numbered', C.labels(['Data', 'Data']), { labels: ['Data', 'Data (2)'], stem: '' });
equal('one name inside another keeps the full names', C.labels(['Fibrosis', 'Fibrosis — inhibitor']), { labels: ['Fibrosis', 'Fibrosis — inhibitor'], stem: '' });
equal('the new table is named from the shared words, or the names joined', [C.autoName(['Infarct size — male', 'Infarct size — female']), C.autoName(['Infarct size — male', 'Ejection fraction']), C.autoName([])],
  ['Infarct size — male + female', 'Infarct size — male + Ejection fraction', 'Combined table']);

equal('a name told apart only by a number keeps the full names: “Exp 1 + Exp 2”, not “Exp — 1 + 2”', [C.autoName(['Exp 1', 'Exp 2']), C.autoName(['Cohort A', 'Cohort B']), C.autoName(['Day 7 (n=4)', 'Day 14 (n=4)'])],
  ['Exp 1 + Exp 2', 'Cohort — A + B', 'Day 7 (n=4) + Day 14 (n=4)']);

// ----- arrangements -----
const mf = [C.source(male), C.source(female)], all = tables.map(C.source);
equal('the same groups in every table suggests Grouped by table; otherwise side by side', [C.defaults(mf).arrangement, C.defaults(all).arrangement, C.sameGroups(mf), C.sameGroups(all), C.sameGroups([mf[0]])], ['grouped', 'side', true, false, false]);
equal('group names used by two or more tables', [Array.from(C.sharedNames(all)), Array.from(C.sharedNames([C.source(column('a', 'A', { X: [1] })), C.source(column('b', 'B', { Y: [1] }))]))], [['Sham', 'MI', 'MI + Drug'], []]);
{
  const b = C.build(C.defaults(mf), mf);
  equal('grouped, groups on the x axis: one row per group, one column group per table, replicates down each column', b,
    { type: 'grouped', groupNames: ['male', 'female'], rowTitles: ['Sham', 'MI', 'MI + Drug'], nsub: 4,
      rows: [['2.1', '1.8', '2.6', '', '1.9', '2.3', '', ''], ['38.2', '42.5', '35.9', '44.1', '31.4', '34.8', '29.6', ''], ['24.8', '27.3', '', '', '21.2', '18.9', '23.4', '']] });
  const t = C.build(Object.assign(C.defaults(mf), { xAxis: 'tables', names: { 't|t2': 'Females' } }), mf);
  equal('grouped, tables on the x axis: one row per table (its label can be renamed), one column group per group', t,
    { type: 'grouped', groupNames: ['Sham', 'MI', 'MI + Drug'], rowTitles: ['male', 'Females'], nsub: 4,
      rows: [['2.1', '1.8', '2.6', '', '38.2', '42.5', '35.9', '44.1', '24.8', '27.3', '', ''], ['1.9', '2.3', '', '', '31.4', '34.8', '29.6', '', '21.2', '18.9', '23.4', '']] });
  assert.throws(() => C.build(Object.assign(C.defaults(all), { arrangement: 'grouped' }), all), /same group names/);
  ok('grouped is refused when the tables differ in their groups', true);
}
{
  const side = Object.assign(C.defaults(all), { arrangement: 'side' });
  const b = C.build(side, all);
  equal('side by side: every group keeps its own column, and a name two tables use says which table it is from', b.columns.map((c) => [c.key, c.name, c.from]),
    [['c|t1|Sham', 'Sham (Infarct size — male)', 'Infarct size — male'], ['c|t1|MI', 'MI (Infarct size — male)', 'Infarct size — male'], ['c|t1|MI + Drug', 'MI + Drug (Infarct size — male)', 'Infarct size — male'],
      ['c|t2|Sham', 'Sham (Infarct size — female)', 'Infarct size — female'], ['c|t2|MI', 'MI (Infarct size — female)', 'Infarct size — female'], ['c|t2|MI + Drug', 'MI + Drug (Infarct size — female)', 'Infarct size — female'],
      ['c|t3|Sham', 'Sham (Ejection fraction)', 'Ejection fraction'], ['c|t3|MI', 'MI (Ejection fraction)', 'Ejection fraction']]);
  equal('its rows hold each column from the top', [b.rows.length, b.rows[0], b.rows[3]], [4, ['2.1', '38.2', '24.8', '1.9', '31.4', '21.2', '62.1', '34.2'], ['', '44.1', '', '', '', '', '', '']]);
  equal('two tables with shared words get the short labels', C.build(Object.assign(C.defaults(mf), { arrangement: 'side' }), mf).columns.map((c) => c.name),
    ['Sham (male)', 'MI (male)', 'MI + Drug (male)', 'Sham (female)', 'MI (female)', 'MI + Drug (female)']);
  const pooled = C.build(Object.assign({}, side, { sameNames: 'pool' }), all);
  equal('pooling puts same-named groups in one column, in table order, without blanks', pooled.columns.map((c) => [c.key, c.name, c.from]),
    [['p|Sham', 'Sham', 'pooled from 3 tables'], ['p|MI', 'MI', 'pooled from 3 tables'], ['p|MI + Drug', 'MI + Drug', 'pooled from 2 tables']]);
  equal('pooled values', pooled.rows.map((r) => r[0]).filter((v) => v !== ''), ['2.1', '1.8', '2.6', '1.9', '2.3', '62.1', '58.4']);
  const holes = [C.source(column('h1', 'First', { A: [1, '', 3], B: [4] })), C.source(column('h2', 'Second', { A: ['', 7], C: [9] }))];
  equal('a blank inside a pooled column is closed up, so the next table\'s values follow on; other columns keep their rows',
    C.build(Object.assign(C.defaults(holes), { sameNames: 'pool' }), holes).rows, [['1', '4', '9'], ['3', '', ''], ['7', '', '']]);
  equal('kept separate, a blank keeps its row', C.build(C.defaults(holes), holes).rows.map((r) => [r[0], r[2]]), [['1', ''], ['', '7'], ['3', '']]);
  const named = C.build(Object.assign({}, side, { names: { 'c|t3|MI': 'MI (EF)', 'c|t1|Sham': '  ' }, order: ['c|t3|MI', 'c|t1|Sham'] }), all);
  equal('a typed name replaces the automatic one (a blank one does not), and the chosen order comes first', named.columns.slice(0, 3).map((c) => c.name), ['MI (EF)', 'Sham (Infarct size — male)', 'MI (Infarct size — male)']);
  equal('a group not shared with another table keeps its plain name', C.build(C.defaults([all[0], C.source(column('x', 'Other', { Sham: [1], New: [2] }))]), [all[0], C.source(column('x', 'Other', { Sham: [1], New: [2] }))]).columns.map((c) => c.name),
    ['Sham (Infarct size — male)', 'MI', 'MI + Drug', 'Sham (Other)', 'New']);
}

// ----- the record, and what changed since -----
const rec = C.record(C.defaults(mf), mf, '2026-12-09');
equal('the record is accepted as saved, and holds copies', [D.combinedFrom(JSON.parse(JSON.stringify(rec))), rec.sources[0].cells !== mf[0].cells], [rec, true]);
equal('a damaged record is dropped', [null, {}, Object.assign({}, rec, { sources: rec.sources.slice(0, 1) }), Object.assign({}, rec, { arrangement: 'stacked' }), Object.assign({}, rec, { names: [] }),
  Object.assign({}, rec, { sources: [rec.sources[0], rec.sources[0]] }), Object.assign({}, rec, { sources: [rec.sources[0], Object.assign({}, rec.sources[1], { cells: [[1]] })] }), Object.assign({}, rec, { order: [1] }), Object.assign({}, rec, { kept: 3 })].map(D.combinedFrom),
  [null, null, null, null, null, null, null, null, null]);
equal('nothing changed: no changes, nothing missing, not out of date', C.status(rec, live), { changes: [], missing: [], outOfDate: false });
{
  const t = D.fromJSON(Object.assign({ id: 'c1', name: 'Combined', combinedFrom: JSON.parse(JSON.stringify(rec)) }, { type: 'grouped', groupNames: ['male', 'female'], nsub: 4, rowTitles: ['Sham', 'MI', 'MI + Drug'], rows: C.build(rec, rec.sources).rows }));
  equal('a table loads with its record', t.combinedFrom, rec);
  ok('a table without one has none', !('combinedFrom' in D.fromJSON({ id: 'x', type: 'column', name: 'x', columns: [], rows: [] })));
}
male.rows[1][1] = '48.5';            // MI, row 2
male.rows[2][2] = '30';              // MI + Drug, row 3 (new)
female.rows[0][0] = '';              // Sham, row 1 removed (row 2 stays in place)
{
  const s = C.status(rec, live);
  equal('changed, added and removed values are each named with table, group and row', s.changes.map((c) => c.text),
    ['Infarct size — male: MI, row 2 changed 42.5 → 48.5', 'Infarct size — male: MI + Drug, row 3 added (30)', 'Infarct size — female: Sham, row 1 removed (was 1.9)']);
  ok('the combined table is out of date', s.outOfDate && !s.missing.length);
  const kept = Object.assign({}, rec, { kept: C.signature(rec, live) });
  equal('Keep as is: still lists the changes, no longer out of date', [C.status(kept, live).changes.length, C.status(kept, live).outOfDate], [3, false]);
  male.rows[0][0] = '2.2';
  ok('a further change brings the warning back', C.status(kept, live).outOfDate);
  male.rows[0][0] = '2.1';
  const next = C.freshSources(rec, live);
  equal('the fresh sources hold the values as they are now', [next[0].cells[1][1], next[0].cells[2], next[1].cells[0]], ['48.5', ['24.8', '27.3', '30'], ['', '2.3']]);
  equal('once rebuilt from them, nothing is out of date', C.status(C.record(rec, next, '2026-12-10'), live), { changes: [], missing: [], outOfDate: false });
}
{
  const gone = (id) => (id === 't2' ? undefined : live(id));
  equal('a deleted source is not a change: it is named as missing and its saved copy stands in', [C.status(rec, gone).missing, C.status(rec, gone).changes.every((c) => c.table === 'Infarct size — male'), C.freshSources(rec, gone)[1]],
    [['Infarct size — female'], true, rec.sources[1]]);
  const xy = (id) => (id === 't2' ? new D.DataTable('xy') : live(id));
  equal('so is one that is no longer a Column table', C.status(rec, xy).missing, ['Infarct size — female']);
}
{
  female.columns[2].name = 'MI + Vehicle';
  const s = C.status(rec, live);
  equal('renamed, added or removed groups are reported as the new list', s.changes.filter((c) => c.kind === 'groups').map((c) => c.text), ['Infarct size — female: its groups are now Sham, MI and MI + Vehicle (were Sham, MI and MI + Drug)']);
  ok('a Grouped table cannot be rebuilt once the groups differ, and says so', /no longer have the same groups/.test(C.updateRefusal(rec, live)));
  equal('side by side can always be rebuilt', C.updateRefusal(Object.assign({}, rec, { arrangement: 'side' }), live), '');
  const order = ['c|t2|MI', 'c|t1|Sham'];
  equal('a group new to a source goes after the chosen order, in its usual place', C.build(Object.assign({}, rec, { arrangement: 'side', order }), C.freshSources(rec, live)).columns.map((c) => c.key),
    ['c|t2|MI', 'c|t1|Sham', 'c|t1|MI', 'c|t1|MI + Drug', 'c|t2|Sham', 'c|t2|MI + Vehicle']);
  female.columns[2].name = 'MI + Drug';
}

// ----- edited by hand -----
function tableOf(b, id) {
  const t = new D.DataTable(b.type, 'Combined'); t.id = id;
  if (b.type === 'grouped') { t.groupNames = b.groupNames.slice(); t.nsub = b.nsub; t.rowTitles = b.rowTitles.slice(); t.rows = b.rows.map((r) => r.slice()); t.ensureRows(4); }
  else { t.setColumns(b.columns.map((c) => c.name)); t.rows = b.rows.map((r) => r.slice()); t.ensureRows(8); }
  return t;
}
{
  const sideRec = C.record(Object.assign(C.defaults(mf), { arrangement: 'side' }), mf, '2026-12-09');
  const t = tableOf(C.build(sideRec, sideRec.sources), 'c2');
  equal('an untouched Column table has no hand edits (blank rows and empty columns the sheet added do not count)', C.handEdits(sideRec, (t.addColumn('Group G'), t)), { edits: [], renames: {} });
  t.removeColumn(6);
  t.columns[1].name = 'MI males';
  equal('a renamed group is kept, not an edit', C.handEdits(sideRec, t), { edits: [], renames: { 'c|t1|MI': 'MI males' } });
  t.rows[0][0] = '9.9'; t.rows[4][1] = '50'; t.rows[1][5] = '';
  equal('changed, added and removed values are edits', C.handEdits(sideRec, t).edits, ['Sham (male), row 1: 2.1 → 9.9', 'MI males, row 5: added 50', 'MI + Drug (female), row 2: removed 18.9']);
  t.removeColumn(5);
  equal('a group added or removed is an edit', C.handEdits(sideRec, t).edits, ['It now has 5 groups (it was made with 6)']);
  const g = tableOf(C.build(rec, rec.sources), 'c3');
  equal('an untouched Grouped table has no hand edits', C.handEdits(rec, g), { edits: [], renames: {} });
  g.groupNames[1] = 'Females'; g.rows[1][0] = '40'; g.rowTitles[2] = 'Treated';
  equal('grouped: a table label is a rename; a value or a group name is an edit', C.handEdits(rec, g), { edits: ['Row “MI + Drug” renamed “Treated”', 'MI, male, replicate 1: 38.2 → 40'], renames: { 't|t2': 'Females' } });
  g.addReplicate();
  equal('grouped: a replicate column added is an edit', C.handEdits(rec, g).edits, ['Its rows, groups or replicates were added or removed']);
  const x = tableOf(C.build(sideRec, sideRec.sources), 'c4'); x.type = 'xy';
  equal('a table changed to another type', C.handEdits(sideRec, x).edits, ['Its type was changed from Column to XY']);
}

// ----- the legend sentence -----
equal('one sentence names the tables shown together', [C.sentence(rec), C.sentence(C.record(C.defaults(all), all, 'x')), C.sentence(null), C.sentence({ sources: [] })],
  ['Data of “Infarct size — male” and “Infarct size — female” are shown together', 'Data of “Infarct size — male”, “Infarct size — female” and “Ejection fraction” are shown together', '', '']);

male.rows[1][1] = '42.5'; male.rows[2][2] = ''; female.rows[0][0] = '1.9';
equal('the tables combined were never changed by any of it', JSON.stringify(tables), before);

// ----- Grouped tables (plan R1–R17: .hermes/plans/2026-12-10_190000-combine-grouped-tables.md) -----
equal('R14: the signature of a saved Column record is the value pinned from the tree before Grouped tables (Keep as is still matches)', C.signature(rec, live), '189347bd:197');
const StatMixed = require('../js/stats-mixed.js');
function grouped(id, name, groupNames, nsub, rowTitles, rows) {
  const t = new D.DataTable('grouped', name);
  t.id = id; t.groupNames = groupNames.slice(); t.nsub = nsub; t.rowTitles = rowTitles.slice();
  t.rows = rows.map((r) => r.map((v) => (v == null ? '' : String(v))));
  return t;
}
const e1 = grouped('e1', 'Exp 1', ['WT', 'KO #1'], 4, ['Pre', 'Post'], [[10, 11, 12, '', 20, 21, 22, 23], [13, 14, 15, '', 24, 25, 26, 27]]);
const makeE2 = () => grouped('e2', 'Exp 2', ['WT', 'KO #2'], 3, ['Pre', 'Post'], [[30, 31, '', 40, '', 42], [32, 33, '', 43, 44, 45]]);
const e2 = makeE2();
const e3 = grouped('e3', 'Exp 3', ['KO #2', 'KO #3'], 2, ['Pre', 'Post', 'Day 7'], [[50, 51, 60, 61], [52, 53, 62, 63], [54, 55, 64, 65]]);
const e4 = grouped('e4', 'Exp 4', ['KO #4', 'KO #5'], 2, ['Pre', 'Post'], [[70, 71, 80, ''], [72, 73, 81, '']]);
const runA = grouped('a', 'Run A', ['Pre', 'Post'], 3, ['WT', 'KO'], [[1, 2, 3, 4, 5, 6], [7, 8, '', 9, 10, '']]);
const runB = grouped('b', 'Run B', ['Pre', 'Post'], 2, ['WT', 'KO #2'], [[11, 12, 13, 14], [15, 16, 17, 18]]);
// R2 fixture: a blank row, an empty group, trailing empty replicate columns, a blank and a padded title.
const raw = grouped('r', 'Raw', ['A', 'Empty', 'B'], 4, ['Pre', 'Gone', '', ' Post '],
  [[1, 2, '', '', '', '', '', '', 3, '', '', ''], ['', '', '', '', '', '', '', '', '', '', '', ''], ['', 5, '', '', '', '', '', '', 6, '', '', ''], [' 7 ', '', '', '', '', '', '', '', '', '', '', '']]);
const other = grouped('o', 'Other', ['A', 'C'], 2, ['Pre', 'Day 7'], [[8, 9, 10, ''], ['', 11, 12, 13]]);
const gTables = [e1, e2, e3, e4, runA, runB, raw, other];
const gLive = (id) => gTables.find((t) => t.id === id);
const gBefore = JSON.stringify(gTables);
const settingsFor = (arrangement, extra) => Object.assign({ arrangement, sameNames: 'separate', xAxis: 'groups', names: {}, order: null }, extra || {});

equal('R2: a Grouped source holds the rows and groups with data, replicate columns up to the last one used, and titles as cellsMatrix gives them', C.source(raw),
  { tableId: 'r', name: 'Raw', type: 'grouped', groupNames: ['A', 'B'], rowTitles: ['Pre', 'Row 3', 'Post'], nsub: 2, rows: [['1', '2', '3', ''], ['', '5', '6', ''], ['7', '', '', '']] });
equal('R2: the row titles are those cellsMatrix gives the same rows', C.source(raw).rowTitles, raw.cellsMatrix().rowNames);
equal('R1/R2: kind tells Grouped from Column, for tables and sources; a Column source has no type key', [C.kind(raw), C.kind(C.source(raw)), C.kind(male), C.kind(C.source(male)), 'type' in C.source(male), C.refusal(raw)],
  ['grouped', 'grouped', 'column', 'column', false, '']);
const [s1, s2, s3, s4, sA, sB, sRaw, sOther] = gTables.map(C.source);

equal('R6/R7: same row titles (Exp 1 + Exp 2): both arrangements available, Groups side by side suggested', [C.available([s1, s2]), C.defaults([s1, s2])],
  [{ addGroups: true, addRows: true }, { arrangement: 'addGroups', sameNames: 'separate', xAxis: 'groups', names: {}, order: null }]);
equal('R6/R7: same groups, different rows (Run A + Run B): Rows one after another suggested', [C.available([sA, sB]), C.defaults([sA, sB]).arrangement], [{ addGroups: true, addRows: true }, 'addRows']);
{
  const flipped = C.source(grouped('f', 'Flipped', ['KO #1', 'WT'], 1, ['Post', 'Pre'], [[1, 2], [3, 4]]));
  equal('R6/R7: neither list the same, both available: Groups side by side first', [C.available([s1, flipped]), C.defaults([s1, flipped]).arrangement], [{ addGroups: true, addRows: true }, 'addGroups']);
  const rowsOnly = C.source(grouped('q', 'Q', ['X', 'WT'], 1, ['Day 1'], [[1, 2]]));
  equal('R6/R7: only a group name shared: only Rows one after another, and it is suggested', [C.available([s1, rowsOnly]), C.defaults([s1, rowsOnly]).arrangement], [{ addGroups: false, addRows: true }, 'addRows']);
  const nothing = C.source(grouped('n', 'N', ['X'], 1, ['Day 1'], [[1]]));
  equal('R6/R7: nothing shared: neither available, Groups side by side named', [C.available([s1, nothing]), C.defaults([s1, nothing]).arrangement], [{ addGroups: false, addRows: false }, 'addGroups']);
  const thrown = (f) => { try { f(); return ''; } catch (e) { return e.message; } };
  equal('R6/R3: build refuses an arrangement the tables do not allow, and Column with Grouped', [thrown(() => C.build(settingsFor('addGroups'), [s1, nothing])), thrown(() => C.build(settingsFor('addRows'), [s1, nothing])),
    thrown(() => C.build(settingsFor('addGroups'), [s1, C.source(male)])), thrown(() => C.build(C.defaults(mf), [mf[0], s1]))],
  ['Groups side by side needs a row title that every table has.', 'Rows one after another needs a group name that every table has.', 'Column and Grouped tables cannot be combined with each other.', 'Column and Grouped tables cannot be combined with each other.']);
}
equal('R8: sharedNames answers for what the arrangement adds: groups (addGroups, the default) or rows (addRows)',
  [Array.from(C.sharedNames([s1, s2])), Array.from(C.sharedNames([s1, s2], 'addGroups')), Array.from(C.sharedNames([sA, sB], 'addRows')), Array.from(C.sharedNames([sA, sB]))],
  [['WT'], ['WT'], ['WT'], ['Pre', 'Post']]);
{
  const b = C.build(settingsFor('addGroups', { sameNames: 'pool' }), [s1, s2]);
  equal('R4/R8/R9 pooled: Exp 1 + Exp 2 give WT, KO #1, KO #2; WT holds 3 + 2 replicate columns, each kept whole', b,
    { type: 'grouped', groupNames: ['WT', 'KO #1', 'KO #2'], rowTitles: ['Pre', 'Post'], nsub: 5,
      rows: [['10', '11', '12', '30', '31', '20', '21', '22', '23', '', '40', '', '42', '', ''], ['13', '14', '15', '32', '33', '24', '25', '26', '27', '', '43', '44', '45', '', '']],
      parts: [{ key: 'p|WT', name: 'WT', auto: 'WT', from: 'pooled from 2 tables', source: 0, column: 0 }, { key: 'c|e1|KO #1', name: 'KO #1', auto: 'KO #1', from: 'Exp 1', source: 0, column: 1 },
        { key: 'c|e2|KO #2', name: 'KO #2', auto: 'KO #2', from: 'Exp 2', source: 1, column: 1 }], partial: [] });
  const pairs = (rows, g, nsub, n) => Array.from({ length: n }, (_, s) => [rows[0][g * nsub + s], rows[1][g * nsub + s]]);
  equal('R9: every (Pre, Post) pair of the pooled WT is a source WT mouse, in table order', pairs(b.rows, 0, 5, 5), pairs(s1.rows, 0, s1.nsub, 3).concat(pairs(s2.rows, 0, s2.nsub, 2)));
  const t = new D.DataTable('grouped', 'Pooled'); t.groupNames = b.groupNames; t.nsub = b.nsub; t.rowTitles = b.rowTitles; t.rows = b.rows;
  const grid = t.subcolumnGrid(), layout = StatMixed.subjectLayout(grid.grid, 'rows', grid.rowNames, grid.colNames);
  const wt = layout.subjects.filter((u) => u.group === 0);
  equal('R9 repeated measures: the subject layout (rows repeated) of the pooled table finds the 3 + 2 WT mice, each complete with its own Pre and Post',
    [wt.length, wt.every((u) => u.complete), wt.map((u) => u.obs.map((o) => o.y))], [5, true, [[10, 13], [11, 14], [12, 15], [30, 32], [31, 33]]]);
  const sep = C.build(settingsFor('addGroups'), [s1, s2]);
  equal('R8 separate: same-named groups are kept apart and named by table', [sep.groupNames, sep.nsub, sep.parts.map((p) => [p.key, p.from])],
    [['WT (Exp 1)', 'KO #1', 'WT (Exp 2)', 'KO #2'], 4, [['c|e1|WT', 'Exp 1'], ['c|e1|KO #1', 'Exp 1'], ['c|e2|WT', 'Exp 2'], ['c|e2|KO #2', 'Exp 2']]]);
  equal('R8 separate: each group keeps its own replicate columns', sep.rows[0], ['10', '11', '12', '', '20', '21', '22', '23', '30', '31', '', '', '40', '', '42', '']);
  const pair = (n1, n2) => [C.source(grouped('m1', n1, ['WT'], 1, ['Pre'], [[1]])), C.source(grouped('m2', n2, ['WT'], 1, ['Pre'], [[2]]))];
  const apart = (arrangement, sources) => { const b = C.build(settingsFor(arrangement), arrangement === 'addRows' ? sources.map(C.exchange) : sources); return arrangement === 'addRows' ? b.rowTitles : b.groupNames; };
  ['addGroups', 'addRows'].forEach((arr) => {
    equal('R8 ' + arr + ': kept apart, a name is told apart by the tables\' short labels, as Column tables are', apart(arr, pair('Echo — male', 'Echo — female')), ['WT (male)', 'WT (female)']);
    equal('R8 ' + arr + ': a short label with no letter falls back to the full table name', apart(arr, pair('Exp 1', 'Exp 2')), ['WT (Exp 1)', 'WT (Exp 2)']);
    equal('R8 ' + arr + ': two tables of the same name still give two different names', apart(arr, pair('Data', 'Data')), ['WT (Data)', 'WT (Data (2))']);
  });
  const named = C.build(settingsFor('addGroups', { names: { 'c|e2|WT': 'WT second', 'c|e1|KO #1': ' ' }, order: ['c|e2|KO #2', 'c|e1|WT'] }), [s1, s2]);
  equal('R8: a typed name replaces the automatic one (a blank one does not), and the chosen order comes first', [named.groupNames, named.rows[1].slice(0, 4)],
    [['KO #2', 'WT (Exp 1)', 'KO #1', 'WT second'], ['43', '44', '45', '']]);
  const four = [settingsFor('addGroups'), settingsFor('addGroups', { sameNames: 'pool' })].map((s) => C.build(s, [s1, s4]));
  equal('R8: with no group shared (Exp 1 + Exp 4) there are four groups and pooling makes no difference', [four[0].groupNames, JSON.stringify(four[0]) === JSON.stringify(four[1])], [['WT', 'KO #1', 'KO #4', 'KO #5'], true]);
}
{
  const b = C.build(C.defaults([s2, s3]), [s2, s3]);
  equal('R5: Exp 2 + Exp 3 line up Pre, Post and Day 7; Day 7 is named as only in Exp 3, and Exp 2\'s groups are blank there', b,
    { type: 'grouped', groupNames: ['WT', 'KO #2 (Exp 2)', 'KO #2 (Exp 3)', 'KO #3'], rowTitles: ['Pre', 'Post', 'Day 7'], nsub: 3,
      rows: [['30', '31', '', '40', '', '42', '50', '51', '', '60', '61', ''], ['32', '33', '', '43', '44', '45', '52', '53', '', '62', '63', ''], ['', '', '', '', '', '', '54', '55', '', '64', '65', '']],
      parts: [{ key: 'c|e2|WT', name: 'WT', auto: 'WT', from: 'Exp 2', source: 0, column: 0 }, { key: 'c|e2|KO #2', name: 'KO #2 (Exp 2)', auto: 'KO #2 (Exp 2)', from: 'Exp 2', source: 0, column: 1 },
        { key: 'c|e3|KO #2', name: 'KO #2 (Exp 3)', auto: 'KO #2 (Exp 3)', from: 'Exp 3', source: 1, column: 0 }, { key: 'c|e3|KO #3', name: 'KO #3', auto: 'KO #3', from: 'Exp 3', source: 1, column: 1 }],
      partial: [{ title: 'Day 7', tables: ['Exp 3'] }] });
  equal('R9: a blank cell inside a pooled block keeps its replicate column (values are never closed up within a row)', C.build(settingsFor('addGroups', { sameNames: 'pool' }), [s2, s3]).rows,
    [['30', '31', '', '', '', '40', '', '42', '50', '51', '60', '61', '', '', ''], ['32', '33', '', '', '', '43', '44', '45', '52', '53', '62', '63', '', '', ''], ['', '', '', '', '', '', '', '', '54', '55', '64', '65', '', '', '']]);
  const twice = [C.source(grouped('d1', 'D1', ['G'], 1, ['Pre', 'Pre'], [[1], [2]])), C.source(grouped('d2', 'D2', ['H'], 1, ['Pre'], [[3]]))];
  equal('R5: a title used twice in one table is matched by occurrence', [C.build(settingsFor('addGroups'), twice).rowTitles, C.build(settingsFor('addGroups'), twice).rows, C.build(settingsFor('addGroups'), twice).partial],
    [['Pre', 'Pre'], [['1', '3'], ['2', '']], [{ title: 'Pre', tables: ['D1'] }]]);
}
{
  const b = C.build(settingsFor('addRows', { sameNames: 'pool' }), [sA, sB]);
  equal('R4 addRows: groups line up, rows are added; the pooled WT row keeps each subject\'s replicate column across the groups', b,
    { type: 'grouped', groupNames: ['Pre', 'Post'], rowTitles: ['WT', 'KO', 'KO #2'], nsub: 5,
      rows: [['1', '2', '3', '11', '12', '4', '5', '6', '13', '14'], ['7', '8', '', '', '', '9', '10', '', '', ''], ['15', '16', '', '', '', '17', '18', '', '', '']],
      parts: [{ key: 'p|WT', name: 'WT', auto: 'WT', from: 'pooled from 2 tables', source: 0, column: 0 }, { key: 'c|a|KO', name: 'KO', auto: 'KO', from: 'Run A', source: 0, column: 1 },
        { key: 'c|b|KO #2', name: 'KO #2', auto: 'KO #2', from: 'Run B', source: 1, column: 1 }], partial: [] });
  equal('R4: addRows is the addGroups result of the exchanged tables, exchanged back', b, C.exchange(C.build(settingsFor('addGroups', { sameNames: 'pool' }), [C.exchange(sA), C.exchange(sB)])));
  equal('R4: exchange is its own inverse', C.exchange(C.exchange(s1)), s1);
  const t = new D.DataTable('grouped', 'Pooled rows'); t.groupNames = b.groupNames; t.nsub = b.nsub; t.rowTitles = b.rowTitles; t.rows = b.rows;
  const grid = t.subcolumnGrid(), layout = StatMixed.subjectLayout(grid.grid, 'cols', grid.rowNames, grid.colNames);
  const wt = layout.subjects.filter((u) => u.group === 0);
  equal('R9 repeated measures: the subject layout (columns repeated) of the addRows table finds the 3 + 2 WT subjects, each complete with its own Pre and Post',
    [wt.length, wt.every((u) => u.complete), wt.map((u) => u.obs.map((o) => o.y))], [5, true, [[1, 4], [2, 5], [3, 6], [11, 13], [12, 14]]]);
  const partialRows = C.build(settingsFor('addRows'), [sRaw, sOther]);
  equal('R5 addRows: a group only some tables have is kept and listed', [partialRows.groupNames, partialRows.partial], [['A', 'B', 'C'], [{ title: 'B', tables: ['Raw'] }, { title: 'C', tables: ['Other'] }]]);
}

// ----- Grouped: the record, what changed since, hand edits -----
const gRec = C.record(settingsFor('addGroups', { sameNames: 'pool' }), [s1, s2], '2026-12-10');
equal('R11: the record copies Grouped sources whole and is accepted as saved', [D.combinedFrom(JSON.parse(JSON.stringify(gRec))), gRec.sources[0], gRec.sources[0].rows !== s1.rows],
  [gRec, { tableId: 'e1', name: 'Exp 1', type: 'grouped', groupNames: ['WT', 'KO #1'], rowTitles: ['Pre', 'Post'], nsub: 4, rows: s1.rows }, true]);
{
  const src = (patch) => Object.assign({}, gRec, { sources: [Object.assign({}, gRec.sources[0], patch), gRec.sources[1]] });
  equal('R11: a malformed Grouped record is dropped', [src({ nsub: 0 }), src({ nsub: 1.5 }), src({ nsub: '4' }), src({ rowTitles: ['Pre'] }), src({ rows: [gRec.sources[0].rows[0], ['1']] }),
    src({ rows: [gRec.sources[0].rows[0], gRec.sources[0].rows[1].map(Number)] }), src({ groupNames: 'WT' }), src({ type: undefined }), src({ type: 'column' }),
    Object.assign({}, gRec, { arrangement: 'side' }), Object.assign({}, gRec, { sources: [gRec.sources[0], rec.sources[1]] }),
    Object.assign({}, rec, { arrangement: 'addGroups' })].map(D.combinedFrom),
  Array(12).fill(null));
  equal('R11: a Column record is accepted unchanged', [D.combinedFrom(JSON.parse(JSON.stringify(rec))), D.combinedFrom(Object.assign({}, rec, { arrangement: 'side' })).arrangement], [rec, 'side']);
  const extra = D.combinedFrom(Object.assign({}, rec, { arrangement: 'side', sources: rec.sources.map((x) => Object.assign({ extra: 1, type: 'note' }, x)) }));
  equal('R11: as before, a Column source with an extra key is kept, and the copy has only its own keys', extra && extra.sources.map((x) => Object.keys(x)), [['tableId', 'name', 'columns', 'cells'], ['tableId', 'name', 'columns', 'cells']]);
}
equal('R12: nothing changed: no changes, nothing missing, not out of date', C.status(gRec, gLive), { changes: [], missing: [], outOfDate: false });
{
  const gone = (id) => (id === 'e1' ? undefined : gLive(id));
  const asColumn = (id) => (id === 'e1' ? column('e1', 'Exp 1', { WT: [1] }) : gLive(id));
  equal('R12: a deleted source, or one changed to a Column table, is missing and its saved copy stands in',
    [C.status(gRec, gone).missing, C.status(gRec, asColumn).missing, C.status(gRec, asColumn).changes, C.freshSources(gRec, asColumn)[0]], [['Exp 1'], ['Exp 1'], [], gRec.sources[0]]);
  const wider = makeE2(); wider.addReplicate();
  equal('R13: an empty replicate column added to a source is not a change', C.status(gRec, (id) => (id === 'e2' ? wider : gLive(id))).changes, []);
  const renamed = makeE2(); renamed.groupNames[1] = 'KO #9';
  const days = makeE2(); days.rowTitles.push('Day 7'); days.rows.push(['34', '', '', '', '', '']);
  equal('R13: a changed group list, or a changed row list, is one entry', [C.changes(gRec, (id) => (id === 'e2' ? renamed : gLive(id))), C.changes(gRec, (id) => (id === 'e2' ? days : gLive(id))).map((c) => [c.kind, c.text])],
    [[{ kind: 'groups', table: 'Exp 2', was: ['WT', 'KO #2'], now: ['WT', 'KO #9'], text: 'Exp 2: its groups are now WT and KO #9 (were WT and KO #2)' }],
      [['rows', 'Exp 2: its rows are now Pre, Post and Day 7 (were Pre and Post)']]]);
  e1.rows[1][1] = '44'; e1.rows[0][7] = ''; e2.rows[0][4] = '41';
  const s = C.status(gRec, gLive);
  equal('R13: a changed, added or removed value is named with table, group, row and replicate', s.changes.map((c) => c.text),
    ['Exp 1: KO #1, Pre, replicate 4 removed (was 23)', 'Exp 1: WT, Post, replicate 2 changed 14 → 44', 'Exp 2: KO #2, Pre, replicate 2 added (41)']);
  equal('R13: a value entry says which cell', s.changes[1], { kind: 'value', table: 'Exp 1', group: 'WT', row: 'Post', replicate: 2, was: '14', now: '44', text: 'Exp 1: WT, Post, replicate 2 changed 14 → 44' });
  ok('R12/R14: the table is out of date', s.outOfDate && !s.missing.length);
  const kept = Object.assign({}, gRec, { kept: C.signature(gRec, gLive) });
  equal('R14: Keep as is: still lists the changes, no longer out of date', [C.status(kept, gLive).changes.length, C.status(kept, gLive).outOfDate], [3, false]);
  e1.rows[0][0] = '99';
  ok('R14: a further change brings the warning back', C.status(kept, gLive).outOfDate && C.signature(kept, gLive) !== kept.kept);
  e1.rows[0][0] = '10';
  equal('R12: the fresh sources hold the values as they are now', [C.freshSources(gRec, gLive)[0].rows[1][1], C.freshSources(gRec, gLive)[1].rows[0][4]], ['44', '41']);
  equal('R12: once rebuilt from them, nothing is out of date', C.status(C.record(gRec, C.freshSources(gRec, gLive), '2026-12-11'), gLive), { changes: [], missing: [], outOfDate: false });
  e1.rows[1][1] = '14'; e1.rows[0][7] = '23'; e2.rows[0][4] = '';
}
{
  const moved = makeE2(); moved.rowTitles = ['Baseline', 'Day 3'];
  const rowsRec = C.record(settingsFor('addRows', { sameNames: 'pool' }), [sA, sB], '2026-12-10');
  const regrouped = grouped('b', 'Run B', ['Before', 'After'], 2, ['WT', 'KO #2'], [[11, 12, 13, 14], [15, 16, 17, 18]]);
  equal('R15: Update is refused once the tables no longer share what they line up, and allowed otherwise',
    [C.updateRefusal(gRec, (id) => (id === 'e2' ? moved : gLive(id))), C.updateRefusal(rowsRec, (id) => (id === 'b' ? regrouped : gLive(id))), C.updateRefusal(gRec, gLive), C.updateRefusal(rowsRec, gLive)],
    ['The tables no longer share a row title, so this table cannot be rebuilt. Combine them again instead.', 'The tables no longer share a group name, so this table cannot be rebuilt. Combine them again instead.', '', '']);
}
{
  // The table as app.js fillFromBuilt makes it: groupNames, nsub, rowTitles and rows of the built object.
  const made = (b) => { const t = new D.DataTable('grouped', 'Combined'); t.groupNames = b.groupNames.slice(); t.nsub = b.nsub; t.rowTitles = b.rowTitles.slice(); t.rows = b.rows.map((r) => r.slice()); return t; };
  const untouched = ['addGroups', 'addRows'].flatMap((arrangement) => ['separate', 'pool'].map((sameNames) => {
    const r = C.record(settingsFor(arrangement, { sameNames }), [sRaw, sOther], 'x'), b = C.build(r, r.sources);
    return [arrangement, sameNames, b.partial.length > 0, b.rowTitles.includes('Row 3') || b.groupNames.includes('Row 3'), C.handEdits(r, made(b))];
  }));
  equal('R16: a table just made has no hand edits, in both arrangements, pooled or separate, with a partial row and a Row N title',
    untouched, [['addGroups', 'separate', true, true, { edits: [], renames: {} }], ['addGroups', 'pool', true, true, { edits: [], renames: {} }],
      ['addRows', 'separate', true, true, { edits: [], renames: {} }], ['addRows', 'pool', true, true, { edits: [], renames: {} }]]);
  const g = made(C.build(gRec, gRec.sources));
  g.groupNames[0] = 'Wild type'; g.rowTitles[0] = 'Baseline'; g.rows[1][1] = '41';
  equal('R16 addGroups: a group renamed is kept; a row renamed or a value changed is an edit', C.handEdits(gRec, g),
    { edits: ['Row “Pre” renamed “Baseline”', 'Post, Wild type, replicate 2: 14 → 41'], renames: { 'p|WT': 'Wild type' } });
  g.addReplicate();
  equal('R16: a replicate column added is an edit', C.handEdits(gRec, g).edits, ['Its rows, groups or replicates were added or removed']);
  const rowsRec = C.record(settingsFor('addRows', { sameNames: 'pool' }), [sA, sB], '2026-12-10');
  const h = made(C.build(rowsRec, rowsRec.sources));
  h.rowTitles[0] = 'Wild type'; h.groupNames[0] = 'Baseline'; h.rows[1][0] = '';
  equal('R16 addRows: a row renamed is kept; a group renamed or a value removed is an edit', C.handEdits(rowsRec, h),
    { edits: ['Group “Pre” renamed “Baseline”', 'KO, Baseline, replicate 1: removed 7'], renames: { 'p|WT': 'Wild type' } });
  equal('R16: Update keeps the renames', C.build(Object.assign({}, rowsRec, { names: C.handEdits(rowsRec, h).renames }), rowsRec.sources).rowTitles, ['Wild type', 'KO', 'KO #2']);
}
equal('the Grouped tables combined were never changed by any of it', JSON.stringify(gTables), gBefore);

// ----- M5: the “Your data” answers a combined table starts with (table.design) -----
{
  const sd = (designs) => (typeof C.sharedDesign === 'function' ? C.sharedDesign(designs.map((d) => (d ? { design: d } : {}))) : 'no sharedDesign');
  ok('M5 combine: every source with the same answers: the combined table gets a copy of them',
    JSON.stringify(sd([{ normalEvidence: 'normal', unit: 'several' }, { unit: 'several', normalEvidence: 'normal' }])) === JSON.stringify({ normalEvidence: 'normal', unit: 'several' })
    && JSON.stringify(sd([{ unit: 'several' }, { unit: 'several' }, { unit: 'several' }])) === JSON.stringify({ unit: 'several' }));
  const shared = { normalEvidence: 'lognormal' }, copy = sd([shared, { normalEvidence: 'lognormal' }]);
  ok('M5 combine: the copy is a new object, not the first source’s', copy !== shared && JSON.stringify(copy) === JSON.stringify(shared));
  ok('M5 combine: sources with different answers: the combined table starts at the defaults (not the first source’s answers)',
    sd([{ normalEvidence: 'normal' }, { normalEvidence: 'lognormal' }]) === null && sd([{ unit: 'several' }, null]) === null && sd([null, { unit: 'several' }]) === null
    && sd([{ normalEvidence: 'normal', unit: 'several' }, { normalEvidence: 'normal' }]) === null);
  ok('M5 combine: sources all at the defaults: no answers', sd([null, null]) === null && sd([]) === null);
}

console.log(`\n${pass} combine data checks passed`);
