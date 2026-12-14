// Where a chart draws its plot area (Charts.withPlotFrame). Pure Node.
// Run: node tests/figure-svg.check.js
const assert = require('assert');
const Charts = require('../js/charts.js');
const SVG = require('../js/figure-svg.js');

let pass = 0;
function ok(name, condition) { assert.ok(condition, name); console.log('PASS', name); pass++; }

// ---- every chart reports its plot frame, without changing what it draws ----
const twoGroups = [{ name: 'Control', values: [10, 12, 11, 13, 9] }, { name: 'Treated', values: [18, 20, 17, 21, 19] }];
const cells2 = [[[1, 2, 3], [2, 3, 4]], [[3, 4, 5], [5, 6, 7]]];
const kinds = {
  bar: { chartType: 'bar', groups: twoGroups, opts: {} }, dot: { chartType: 'dot', groups: twoGroups, opts: {} }, box: { chartType: 'box', groups: twoGroups, opts: {} },
  paired: { chartType: 'paired', opts: { colA: [5, 6, 7], colB: [7, 8, 6] } }, xy: { chartType: 'xy', xs: [0, 1, 2], ys: [1, 2, 3.1], opts: {} },
  survival: { chartType: 'survival', curves: [{ name: 'WT', n0: 4, steps: [{ time: 2, S: 0.75, d: 1 }], censorTimes: [] }], opts: {} },
  grouped: { chartType: 'grouped', cells: cells2, rowNames: ['D0', 'D7'], colNames: ['WT', 'KO'], opts: {} },
  'grouped-line': { chartType: 'grouped-line', cells: cells2, rowNames: ['D0', 'D7'], colNames: ['WT', 'KO'], opts: {} },
};
const framed = Object.entries(kinds).map(([k, spec]) => [k, Charts.withPlotFrame(() => Charts.fromSpec(spec)), Charts.fromSpec(spec)]);
ok('withPlotFrame reports a plot area and margins for every chart type, paired included', framed.every(([, b]) => b.plot && b.plot.w > 0 && b.plot.h > 0 && b.plot.marginW > 0 && b.plot.marginH > 0));
ok('…and the chart it draws is unchanged', framed.every(([, b, plain]) => b.svg.replace(/pc_\d+/g, 'pc') === plain.replace(/pc_\d+/g, 'pc')));
const clipRect = (svg) => (/<clipPath id="[^"]+"><rect x="[\d.]+" y="[\d.]+" width="([\d.]+)" height="([\d.]+)"/.exec(svg) || []).slice(1).map(Number);
ok('the reported plot is the plot the chart clips its data to (the last frame, not a provisional one)', framed.filter(([k]) => k !== 'paired').every(([, b]) => JSON.stringify(clipRect(b.svg)) === JSON.stringify([b.plot.w, b.plot.h])));
ok('frames do not leak between builds', Charts.withPlotFrame(() => '<svg/>').plot === null);
const crushed = Charts.withPlotFrame(() => Charts.fromSpec({ chartType: 'bar', groups: twoGroups, opts: { width: 96, height: 96 } }));
ok('a canvas smaller than its margins has a zero plot, never a negative size (invalid SVG)', crushed.plot.w === 96 - crushed.plot.marginW && crushed.plot.w >= 0 && crushed.plot.h === 0 && !/(width|height)="-/.test(crushed.svg));
console.log(`\n${pass} figure SVG checks passed`);
