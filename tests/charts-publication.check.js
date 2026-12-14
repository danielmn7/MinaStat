// Publication options in charts.js: one uniform text size, the statistics key moved
// out of the artwork, and consistent tick decimals. Without those options every
// builder must stay byte-identical to the committed charts.js.
// Run: node tests/charts-publication.check.js [path/to/baseline/charts.js]
const assert = require('assert');
const path = require('path');
const Charts = require('../js/charts.js');

let pass = 0;
function ok(name, condition) { assert.ok(condition, name); console.log('PASS', name); pass++; }

const G = (name, values) => ({ name, values });
const two = [G('Control', [10, 12, 11, 13, 9]), G('Treated', [18, 20, 17, 21, 19])];
const cells = [[[1, 2, 3], [2, 3, 4]], [[3, 4, 5], [5, 6, 7]]];
const curves = [
  { name: 'WT', n0: 4, steps: [{ time: 2, S: 0.75, d: 1 }, { time: 5, S: 0.5, d: 1 }], censorTimes: [6] },
  { name: 'KO', n0: 4, steps: [{ time: 1, S: 0.75, d: 1 }, { time: 3, S: 0.25, d: 2 }], censorTimes: [] },
];
const builders = {
  bar: (o) => Charts.barChart(two, Object.assign({ yLabel: 'Response', sig: [{ i: 0, j: 1, p: 0.003, on: true }] }, o)),
  barPoints: (o) => Charts.barChart(two, Object.assign({ showPoints: true, errorType: 'sd' }, o)),
  dot: (o) => Charts.dotPlot(two, Object.assign({ errorType: 'sem' }, o)),
  box: (o) => Charts.boxPlot(two, o),
  paired: (o) => Charts.pairedPlot([5, 6, 7], [7, 8, 6], o),
  xy: (o) => Charts.xyPlot([0, 0.5, 1, 1.5, 2], [1, 2.1, 2.9, 4.2, 5], Object.assign({ annotation: 'r = 0.99' }, o)),
  survival: (o) => Charts.survivalPlot(curves, Object.assign({ atRisk: true, percent: true }, o)),
  grouped: (o) => Charts.groupedBar(cells, ['Day 0', 'Day 7'], ['WT', 'KO'], o),
  groupedLine: (o) => Charts.groupedLine(cells, ['Day 0', 'Day 7'], ['WT', 'KO'], o),
  clipped: (o) => Charts.barChart(two, Object.assign({ showPoints: true }, o, { yAxis: Object.assign({ auto: false, min: '0', max: '15' }, o.yAxis) })),
};
const stableIds = (svg) => svg.replace(/pc_\d+/g, 'pc_N');

// 1. Legacy output is unchanged (compare with the committed version when given).
const baselinePath = process.argv[2];
if (baselinePath) {
  const Base = require(path.resolve(baselinePath));
  const baseBuilders = {
    bar: (o) => Base.barChart(two, Object.assign({ yLabel: 'Response', sig: [{ i: 0, j: 1, p: 0.003, on: true }] }, o)),
    barPoints: (o) => Base.barChart(two, Object.assign({ showPoints: true, errorType: 'sd' }, o)),
    dot: (o) => Base.dotPlot(two, Object.assign({ errorType: 'sem' }, o)),
    box: (o) => Base.boxPlot(two, o),
    paired: (o) => Base.pairedPlot([5, 6, 7], [7, 8, 6], o),
    xy: (o) => Base.xyPlot([0, 0.5, 1, 1.5, 2], [1, 2.1, 2.9, 4.2, 5], Object.assign({ annotation: 'r = 0.99' }, o)),
    survival: (o) => Base.survivalPlot(curves, Object.assign({ atRisk: true, percent: true }, o)),
    grouped: (o) => Base.groupedBar(cells, ['Day 0', 'Day 7'], ['WT', 'KO'], o),
    groupedLine: (o) => Base.groupedLine(cells, ['Day 0', 'Day 7'], ['WT', 'KO'], o),
    clipped: (o) => Base.barChart(two, Object.assign({ showPoints: true }, o, { yAxis: Object.assign({ auto: false, min: '0', max: '15' }, o.yAxis) })),
  };
  const variants = [{}, { title: 'T', fontStyle: { labelSize: 16, bold: false } }, { compactSpacing: false }, { legendPosition: 'top' }];
  Object.keys(builders).forEach((k) => variants.forEach((v, i) => {
    ok(`legacy ${k} variant ${i} is byte-identical`, stableIds(builders[k](v)) === stableIds(baseBuilders[k](v)));
  }));
}

// 2. Publication options: every text the same size, no key text, consistent ticks.
const U = 12;
const pub = { title: '', fontStyle: { uniform: U }, sigStyle: { fontSize: U }, hideKey: true, yAxis: { fixedDecimals: true }, xAxis: { fixedDecimals: true } };
const sizes = (svg) => Array.from(svg.matchAll(/<text\b[^>]*font-size="([\d.]+)"/g), (m) => +m[1]);
Object.keys(builders).forEach((k) => {
  const svg = builders[k](pub);
  const s = sizes(svg);
  ok(`${k}: all ${s.length} texts are ${U} units`, s.length > 0 && s.every((v) => v === U));
  ok(`${k}: no statistics key in the artwork`, !/mean ± S|box: median/.test(svg));
});
const xTicks = Array.from(builders.xy(pub).matchAll(/<text\b[^>]*text-anchor="middle"[^>]*>([-\d.]+)<\/text>/g), (m) => m[1]);
ok('x-axis ticks share one decimal count (0.0 … 2.0)', JSON.stringify(xTicks) === JSON.stringify(['0.0', '0.5', '1.0', '1.5', '2.0']));
const legacyTicks = Array.from(builders.xy({}).matchAll(/<text\b[^>]*text-anchor="middle"[^>]*>([-\d.]+)<\/text>/g), (m) => m[1]);
ok('without fixedDecimals the legacy ticks mix decimals', JSON.stringify(legacyTicks) === JSON.stringify(['0', '0.5', '1', '1.5', '2']));
ok('clipped data still shows its warning in publication mode', /⚠/.test(builders.clipped(pub)));


// ---- mark sizes (opts.markStyle, print points; 1 viewBox unit = 0.75 pt) ----
const strokes = (svg) => Array.from(svg.matchAll(/stroke-width="([\d.]+)"/g), (m) => +m[1]);
const circleRadii = (svg) => Array.from(svg.matchAll(/<circle\b[^>]*\sr="([\d.]+)"/g), (m) => +m[1]);
// Data points only; the symbols of the series key (class "legend-symbol") are read by keyRadii.
const pointRadii = (svg) => Array.from(svg.matchAll(/<circle\b(?![^>]*legend-symbol)[^>]*\sr="([\d.]+)"/g), (m) => +m[1]);
// The strokes that differ between a graph without sizes and the same graph with `style`: [[before, after], …].
const changed = (name, style, extra) => {
  const base = strokes(builders[name](extra || {})), next = strokes(builders[name](Object.assign({ markStyle: style }, extra)));
  assert.strictEqual(base.length, next.length, name + ': a mark size must not add or remove strokes');
  return base.map((w, i) => [w, next[i]]).filter(([a, b]) => a !== b);
};
const all = (pairs, from, to) => pairs.length > 0 && pairs.every(([a, b]) => a === from && b === to);
ok('an empty markStyle changes no builder', Object.keys(builders).every((k) => stableIds(builders[k]({ markStyle: {} })) === stableIds(builders[k]({}))));
ok('an invalid or out-of-range size is ignored', stableIds(builders.barPoints({ markStyle: { borderPt: 'x', pointPt: -1, axisPt: 99, other: 2 } })) === stableIds(builders.barPoints({})));
ok('borderPt 3 outlines both bars at 4 units and changes nothing else', (() => { const c = changed('bar', { borderPt: 3 }); return c.length === 2 && all(c, 1.2, 4); })());
ok('borderPt 3 outlines both boxes at 4 units and changes nothing else', (() => { const c = changed('box', { borderPt: 3 }); return c.length === 2 && all(c, 1.5, 4); })());
ok('grouped bars get the border; legend swatches stop at 2 units', (() => { const c = changed('grouped', { borderPt: 3 }); return c.filter(([, b]) => b === 4).length === 4 && c.filter(([, b]) => b === 2).length === 2 && c.length === 6; })());
ok('a chosen border wins over Bold border', strokes(builders.bar({ barBorder: { bold: true }, markStyle: { borderPt: 3 } })).filter((w) => w === 4).length === 2);
ok('axisPt 1.5 sets both axis lines and every tick to 2 units, and nothing else', (() => {
  const c = changed('bar', { axisPt: 1.5 });
  return c.filter(([a, b]) => a === 1.3 && b === 2).length === 2 && c.filter(([a, b]) => a === 1.1 && b === 2).length === c.length - 2 && c.length > 2;
})());
ok('in every builder a chosen axis width is also the width of every tick mark', Object.keys(builders).every((k) => {
  const c = changed(k, { axisPt: 1.5 });
  return c.some(([a]) => a === 1.1) && c.every(([a, b]) => (a === 1.3 || a === 1.1) && b === 2);
}));
ok('errorPt 1.5 sets every error-bar stroke of a bar graph to 2 units and leaves the two axis lines', (() => {
  const base = strokes(builders.barPoints({})), c = changed('barPoints', { errorPt: 1.5 });
  return all(c, 1.3, 2) && c.length === base.filter((w) => w === 1.3).length - 2;
})());
ok('errorPt 1.5 keeps the dot-plot mean line and the box median proportionally heavier', changed('dot', { errorPt: 1.5 }).some(([a, b]) => a === 2 && b === 3.08) &&
  changed('box', { errorPt: 1.5 }).filter(([a, b]) => a === 2.2 && b === 3.38).length === 2);
ok('linePt 3 sets survival curves to 4 units, censor marks to 2.91 and legend samples to 4.73', (() => {
  const c = changed('survival', { linePt: 3 });
  return c.some(([a, b]) => a === 2.2 && b === 4) && c.every(([a, b]) => (a === 2.2 && b === 4) || (a === 1.6 && b === 2.91) || (a === 2.6 && b === 4.73));
})());
ok('linePt 3 reaches line-graph lines, the regression line and paired lines', all(changed('groupedLine', { linePt: 3 }), 2.2, 4) &&
  changed('xy', { linePt: 3 }).every(([a, b]) => a === 2 && b === 3.64) && all(changed('paired', { linePt: 3 }), 1.1, 2));
ok('pointBorderPt 1.5 sets every point outline to 2 units', all(changed('dot', { pointBorderPt: 1.5 }), 0.8, 2) && all(changed('xy', { pointBorderPt: 1.5 }), 0.8, 2));
ok('pointPt 7.5 gives every data point a radius of 5 units', ['barPoints', 'dot', 'paired', 'xy', 'groupedLine'].every((k) => {
  const r = pointRadii(builders[k]({ markStyle: { pointPt: 7.5 } }));
  return r.length > 0 && r.every((v) => v === 5);
}));
const keyRadii = (svg) => Array.from(svg.matchAll(/<circle\b(?=[^>]*legend-symbol)[^>]*\sr="([\d.]+)"/g), (m) => +m[1]);
const keyBorders = (svg) => Array.from(svg.matchAll(/<circle\b(?=[^>]*legend-symbol)[^>]*stroke-width="([\d.]+)"/g), (m) => +m[1]);
ok('line-graph key symbols keep 4.4 units and a 0.8 border when no size is chosen', keyRadii(builders.groupedLine({})).join() === '4.4,4.4' && keyBorders(builders.groupedLine({})).join() === '0.8,0.8');
ok('line-graph key symbols follow point size in proportion (5 unit points, 5.79 unit key)', keyRadii(builders.groupedLine({ markStyle: { pointPt: 7.5 } })).join() === '5.79,5.79');
ok('line-graph key symbols stop at 6 units and a 2 unit border', keyRadii(builders.groupedLine({ markStyle: { pointPt: 14 } })).join() === '6,6' &&
  keyBorders(builders.groupedLine({ markStyle: { pointBorderPt: 1.5 } })).join() === '2,2' && keyBorders(builders.groupedLine({ markStyle: { pointBorderPt: 0.75 } })).join() === '1,1');
ok('grouped-bar key symbols keep their size (grouped-bar points have no size setting)', (() => {
  const key = (o) => keyRadii(Charts.groupedBar(cells, ['Day 0', 'Day 7'], ['WT', 'KO'], Object.assign({ showPoints: true }, o))).join();
  return key({}) === '4.4,4.4' && key({ markStyle: { pointPt: 14 } }) === '4.4,4.4';
})());
ok('pointPt and pointBorderPt reach box-plot outliers', (() => {
  const svg = Charts.boxPlot([G('A', [1, 2, 3, 4, 50])], { markStyle: { pointPt: 7.5, pointBorderPt: 1 } });
  return circleRadii(svg).join() === '5' && strokes(svg).includes(2);
})());
ok('larger points never make the graph narrower', (() => {
  const width = (svg) => +svg.match(/viewBox="0 0 ([\d.]+)/)[1];
  return width(builders.barPoints({ markStyle: { pointPt: 9 } })) >= width(builders.barPoints({}));
})());
ok('every chart type lists only known sizes', Object.keys(Charts.MARK_USES).join() === 'bar,dot,box,paired,xy,survival,grouped,grouped-line' &&
  Object.values(Charts.MARK_USES).flat().every((k) => Charts.MARK_PT[k]) && Charts.MARK_FIELDS.every(([k]) => Charts.MARK_PT[k]));
ok('normalizeMarkStyle rounds to the step and drops the rest', JSON.stringify(Charts.normalizeMarkStyle({ borderPt: 0.6, pointPt: 6.2, linePt: 7, junk: 1 })) === '{"borderPt":0.5,"pointPt":6}' &&
  Charts.normalizeMarkStyle({}) === null && Charts.normalizeMarkStyle(null) === null);

// Comparison labels use lowercase p in every notation (the legend star key matches).
const sigTexts = (notation, ps) => {
  const svg = Charts.barChart([G('A', [1, 2, 3]), G('B', [2, 3, 4]), G('C', [3, 4, 5])],
    { sig: ps.map((p, k) => ({ i: 0, j: 1 + (k % 2), p, on: true })), sigStyle: { notation } });
  return Array.from(svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g), (m) => m[1]);
};
const pTexts = sigTexts('pvalue', [0.0123, 0.00001, 0.99999]), sumTexts = sigTexts('psummary', [0.00001, 0.0004, 0.004, 0.04, 0.2]);
ok('exact p labels are lowercase', ['p = 0.0123', 'p &lt; 0.0001', 'p &gt; 0.9999'].every((t) => pTexts.includes(t)));
ok('threshold p labels are lowercase', ['p &lt; 0.0001', 'p &lt; 0.001', 'p &lt; 0.01', 'p &lt; 0.05', 'ns'].every((t) => sumTexts.includes(t)));
ok('star labels are unchanged', ['****', '***', '**', '*', 'ns'].every((t) => sigTexts('stars', [0.00001, 0.0004, 0.004, 0.04, 0.2]).includes(t)));
ok('no comparison label draws an uppercase P', ['pvalue', 'psummary', 'stars'].every((n) => !sigTexts(n, [0.0123, 0.00001, 0.99999, 0.004, 0.04]).some((t) => /\bP\b/.test(t))));

console.log(`\n${pass} chart publication checks passed`);
