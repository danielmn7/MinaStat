// Slanted x-axis labels (graph opts.xLabelAngle, project version 16). The graph carries 45 or
// nothing. Category-name axes only. With the width automatic, names no longer widen their
// columns, so the graph is narrower; room below (and left) grows so nothing leaves the canvas.
// Run: node tests/slant-labels.check.js
const Charts = require('../js/charts.js');

let pass = 0, fail = 0;
function ok(name, condition) { if (condition) { console.log('PASS', name); pass++; } else { console.log('FAIL', name); fail++; } }

const G = (name, values) => ({ name, values });
const LONG = ['Control vehicle', 'Losartan 10 mg/kg', 'Angiotensin II infusion', 'Ang II + losartan'];
const graphs = {
  g1: { id: 'g1', name: 'Bars', tableId: 't1', spec: { chartType: 'bar', groups: LONG.map((n, i) => G(n, [3 + i, 4 + i, 5 + i, 4.5 + i])), opts: { yLabel: 'Pressure (mmHg)', showPoints: true } } },
  g4: { id: 'g4', name: 'Grouped', tableId: 't3', spec: { chartType: 'grouped', cells: [[[1, 2], [2, 3]], [[2, 3], [3, 4]], [[1, 4], [2, 2]]], rowNames: ['Baseline period', 'Week four of treatment', 'Recovery'], colNames: ['WT', 'KO'], opts: { yLabel: 'Mass (g)', xLabelAngle: 45 } } },
};
const rotations = (s) => (String(s).match(/rotate\(-45\)/g) || []).length;
const stable = (s) => s.replace(/pc_\d+/g, 'pc');

// ---- drawing ----
const level = Charts.barChart(graphs.g1.spec.groups, {}), slant = Charts.barChart(graphs.g1.spec.groups, { xLabelAngle: 45 });
ok('drawing: every category name turns 45° about its end (text-anchor end), at the same size; level draws none',
  rotations(level) === 0 && rotations(slant) === 4 && (slant.match(/rotate\(-45\)" text-anchor="end" font-size="([\d.]+)"/g) || []).length === 4 &&
  LONG.every((n) => slant.includes('>' + n + '</text>')));
const others = [['dot', (o) => Charts.dotPlot(graphs.g1.spec.groups, o), 4], ['box', (o) => Charts.boxPlot(graphs.g1.spec.groups, o), 4], ['paired', (o) => Charts.pairedPlot([1, 2, 3], [2, 3, 1], o), 2],
  ['grouped', (o) => Charts.groupedBar(graphs.g4.spec.cells, graphs.g4.spec.rowNames, ['WT', 'KO'], o), 3], ['grouped-line', (o) => Charts.groupedLine(graphs.g4.spec.cells, graphs.g4.spec.rowNames, ['WT', 'KO'], o), 3]];
ok('drawing: every chart family with category names slants them, and only them', others.every(([, f, n]) => rotations(f({ xLabelAngle: 45 })) === n && rotations(f({})) === 0) &&
  rotations(Charts.xyPlot([1, 2, 3], [1, 2, 3], { xLabelAngle: 45 })) === 0 && Charts.SLANT_CHARTS.join() === 'bar,dot,box,paired,grouped,grouped-line');
const vbW = (s) => +s.match(/viewBox="0 0 ([\d.]+)/)[1];
ok('automatic width: with long names slanted the graph is narrower (columns are no longer widened for names)', vbW(slant) < vbW(level) - 50);
ok('level labels draw exactly as before when the option is absent or 0', stable(Charts.barChart(graphs.g1.spec.groups, { xLabelAngle: 0 })) === stable(level));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
console.log('Slanted label checks passed');
