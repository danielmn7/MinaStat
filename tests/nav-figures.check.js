// Figure folders in the navigator (js/nav-figures.js): named folders that data tables are
// filed under. A figure record that came with panels keeps the tables of its graph panels in
// its folder and is never changed. Run with: npm run test
const assert = require('assert');
const NavFigures = require('../js/nav-figures.js');

let pass = 0;
function ok(name, value) { assert.ok(value, name); console.log('PASS', name); pass++; }
function equal(name, actual, expected) { assert.deepStrictEqual(actual, expected, name); console.log('PASS', name); pass++; }

const tables = ['t1', 't2', 't3', 't4', 't5', 't6'].map((id) => ({ id, name: 'Table ' + id }));
const graphs = [
  { id: 'g1', tableId: 't1' }, { id: 'g1b', tableId: 't1' }, { id: 'g2', tableId: 't2' }, { id: 'g3', tableId: 't3' },
  { id: 'g4', tableId: 't4' }, { id: 'gx', tableId: 'gone' },
];
const graph = (id, graphId, extra) => Object.assign({ id, kind: 'graph', graphId }, extra);
const figures = [
  // Listed first in the project but supplemental, so it is drawn last and numbered S1.
  { id: 'fs', name: 'Figure S1', series: 'supplemental', panels: [graph('p1', 'g1b')] },
  // A figure laid out elsewhere: t3's graph comes before t1's, and t1 has two graphs on it.
  { id: 'fa', name: 'Figure 1', panels: [{ id: 'p1', kind: 'other', ref: 'a' }, graph('p2', 'g3'), graph('p3', 'g1'), { id: 'p4', kind: 'other' }, graph('p5', 'g1b'), graph('p6', 'gx'), graph('p7', 'deleted')] },
  // A folder with a typed name keeps its number by position.
  { id: 'fb', name: 'Echo', autoName: false, panels: [] },
];
const frozen = JSON.stringify(figures);
const model = NavFigures.build({ tables, graphs, figures, plans: { t5: 'fb', t2: 'fb', t1: 'fb', t6: 'missing' } });

equal('one folder per figure, main before supplemental, numbered by position', model.figures.map((f) => [f.id, f.name, f.short]),
  [['fa', 'Figure 1', '1'], ['fb', 'Echo', '2'], ['fs', 'Figure S1', 'S1']]);
equal('a folder lists the tables filed under it, in table order', model.figures[1].tables, [{ tableId: 't2', filed: true }, { tableId: 't5', filed: true }]);
equal('the filing is reported for each table', [model.byTable.get('t5'), model.byTable.get('t2').planned.figureId],
  [{ placed: [], planned: { figureId: 'fb', name: 'Echo', short: '2' } }, 'fb']);
equal('a figure laid out elsewhere lists the tables its graph panels show, once each, skipping panels that show no graph',
  model.figures[0].tables, [{ tableId: 't3', filed: false }, { tableId: 't1', filed: false }]);
equal('a table whose graphs are on two such figures is listed under both', model.byTable.get('t1').placed, [{ figureId: 'fa', name: 'Figure 1', short: '1' }, { figureId: 'fs', name: 'Figure S1', short: 'S1' }]);
ok('such a table follows its figures: its own filing is ignored', model.byTable.get('t1').planned === null && !model.figures[1].tables.some((r) => r.tableId === 't1'));
equal('tables in no figure, and tables filed under a figure that is gone, are unassigned in table order', model.unassigned, ['t4', 't6']);
equal('a graph on such a figure is labelled with each figure once', [model.byGraph.get('g1'), model.byGraph.get('g1b').map((p) => p.short)],
  [[{ figureId: 'fa', name: 'Figure 1', short: '1' }], ['1', 'S1']]);
ok('a placed graph whose table is missing is labelled but adds no table row', model.byGraph.get('gx')[0].short === '1' && !model.byTable.has('gone'));
ok('a panel whose graph was deleted is passed over', !model.byGraph.has('deleted'));
ok('building the folders changes no figure record', JSON.stringify(figures) === frozen);
equal('a record with damaged panels is still a folder', (() => {
  const m = NavFigures.build({ tables, graphs, figures: [{ id: 'f', name: 'Figure 1', panels: 'oops' }, { id: 'g', name: 'Figure 2', panels: [null, 7, graph('p', 'g2')] }, { id: 'h', name: 'Figure 3' }], plans: { t1: 'f' } });
  return m.figures.map((f) => f.tables.map((r) => r.tableId));
})(), [['t1'], ['t2'], []]);

// A new folder, and names.
equal('a new folder is a figure record with no panels', NavFigures.folder('f_7'), { id: 'f_7', name: 'Figure', series: 'main', autoName: true, panels: [], layoutMode: 'free', layoutScale: 1 });
const numbered = NavFigures.number([{ id: 'a', name: 'x', autoName: true, series: 'supplemental', panels: [] }, { id: 'b', name: 'Mine', autoName: false, series: 'main', panels: [] },
  { id: 'c', name: 'q', autoName: true, panels: [] }, { id: 'd', name: 'Figure', panels: [], kept: { any: ['field'] } }, NavFigures.folder('e')]);
equal('folders are listed main then supplemental and named by their place; a typed name stays but keeps its number',
  numbered.map((f) => [f.id, f.name, f.series]), [['b', 'Mine', 'main'], ['c', 'Figure 2', 'main'], ['d', 'Figure 3', 'main'], ['e', 'Figure 4', 'main'], ['a', 'Figure S1', 'supplemental']]);
ok('naming keeps every other field of a record', JSON.stringify(numbered[2].kept) === '{"any":["field"]}' && numbered[1].autoName === true && numbered[0].autoName === false);
const carried = { id: 'fx', name: 'Figure 1', series: 'main', autoName: true, layoutMode: 'free', layoutScale: 0.8, extra: 'text',
  panels: [graph('p1', 'g1', { at: { x: 3, y: 4 }, sigOffset: { each: { 'A vs B': 2 } } })], drawings: [{ id: 'd1', type: 'text' }], unknown: { deep: [1, { two: 2 }] } };
ok('numbering returns a carried figure with exactly the fields and values it had', JSON.stringify(NavFigures.number([carried])[0]) === JSON.stringify(carried));
ok('numbering does not change the list it was given', (() => { const input = [{ id: 'a', name: 'old', autoName: true, panels: [] }], text = JSON.stringify(input); NavFigures.number(input); return JSON.stringify(input) === text; })());
equal('what a record holds besides its name', [NavFigures.holdings(NavFigures.folder('f')), NavFigures.holdings(carried), NavFigures.holdings({ panels: 'x', drawings: [{}, {}] }), NavFigures.holdings(null)],
  [{ panels: 0, drawings: 0 }, { panels: 1, drawings: 1 }, { panels: 0, drawings: 2 }, { panels: 0, drawings: 0 }]);

// The filter.
const t1 = model.byTable.get('t1'), names = ['Ejection fraction', 'One-way ANOVA', 'EF graph'];
ok('an empty filter shows everything', NavFigures.matches('', names, t1) && NavFigures.matches('   ', names, t1));
ok('the filter reads table, result and graph names, ignoring case', NavFigures.matches('ejection', names, t1) && NavFigures.matches('anova', names, t1) && NavFigures.matches('ef GRAPH', names, t1) && !NavFigures.matches('fibrosis', names, t1));
ok('the filter reads figure names and "fig 1"', NavFigures.matches('Figure 1', names, t1) && NavFigures.matches('fig 1', names, t1) && NavFigures.matches('fig s1', names, t1) && !NavFigures.matches('fig 2', names, t1));
ok('inside one folder only that figure counts', NavFigures.matches('fig 1', names, t1, 'fa') && !NavFigures.matches('fig 1', names, t1, 'fs') && NavFigures.matches('s1', names, t1, 'fs') && !NavFigures.matches('fig s1', names, t1, 'fa'));
ok('a filed table is found by its folder', NavFigures.matches('echo', ['x'], model.byTable.get('t5')) && NavFigures.matches('fig 2', ['x'], model.byTable.get('t5')) &&
  NavFigures.matches('echo', ['x'], model.byTable.get('t5'), 'fb') && !NavFigures.matches('echo', ['x'], model.byTable.get('t5'), 'fa') && !NavFigures.matches('echo', names, t1));
ok('"not in a figure" finds unassigned tables only', NavFigures.matches('not in a figure', ['x'], model.byTable.get('t4')) && !NavFigures.matches('not in a figure', ['x'], model.byTable.get('t5')) &&
  !NavFigures.matches('not in a figure', names, t1));

// What is saved.
equal('only filings whose table and figure both exist are kept', NavFigures.cleanPlans({ t5: 'fb', t6: 'missing', gone: 'fa', t4: 7 }, tables.map((t) => t.id), figures.map((f) => f.id)), { t5: 'fb' });
equal('missing or malformed filings are none', [NavFigures.cleanPlans(undefined, ['t1'], ['fa']), NavFigures.cleanPlans(['fa'], ['0'], ['fa']), NavFigures.cleanPlans('x', ['t1'], ['fa'])], [{}, {}, {}]);
equal('a project with no figures has no folders and every table unassigned', (() => { const m = NavFigures.build({ tables, graphs, figures: [], plans: { t1: 'fa' } }); return [m.figures, m.unassigned.length]; })(), [[], 6]);

console.log(`\n${pass} navigator figure checks passed`);
