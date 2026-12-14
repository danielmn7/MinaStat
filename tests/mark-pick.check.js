// Which mark size draws a shape (js/mark-pick.js): the answer for every stroked shape
// of each chart type, found by rebuilding the graph with one size changed.
// Run: node tests/mark-pick.check.js
'use strict';
const assert = require('assert');
const Charts = require('../js/charts.js');
const MarkPick = require('../js/mark-pick.js');

let pass = 0;
function check(name, fn) { try { fn(); } catch (e) { assert.fail(name + ': ' + e.message); } pass++; console.log('PASS', name); }
const G = [{ name: 'Control', values: [10, 12, 11, 14] }, { name: 'Treated', values: [18, 20, 17, 30] }];
const SPECS = {
  bar: { chartType: 'bar', groups: G, opts: { showPoints: true } },
  dot: { chartType: 'dot', groups: G, opts: {} },
  box: { chartType: 'box', groups: G, opts: { showPoints: true } },
  survival: { chartType: 'survival', curves: [{ name: 'Control', steps: [{ time: 0, S: 1 }, { time: 5, S: 0.5 }], censorTimes: [7], n0: 4 }], opts: {} },
  xy: { chartType: 'xy', xs: [1, 2, 3, 4], ys: [2, 4, 5, 8], regression: { slope: 2, intercept: 0 }, opts: {} },
};
const builder = (spec) => (m) => Charts.fromSpec(Object.assign({}, spec, { opts: Object.assign({}, spec.opts, m ? { markStyle: m } : {}) }));
// { 'tag:key': count } over every shape of the graph as drawn with `marks`.
function tally(type, marks) {
  const build = builder(SPECS[type]), base = MarkPick.shapes(build(marks || null));
  const classify = MarkPick.classifier({ build, marks, chartType: type, charts: Charts }), out = {};
  base.forEach((s, i) => { const k = s.tag + ':' + classify(i, s.tag, base.length); out[k] = (out[k] || 0) + 1; });
  return out;
}

check('shapes lists every shape tag in document order', () => {
  const list = MarkPick.shapes('<svg><rect x="0"/><g><line x1="1" stroke-width="1.3"/><text>a</text><circle class="data-point" r="3" clip-path="url(#pc_12)"/></g><path d="M0 0"/></svg>');
  assert.deepStrictEqual(list.map((s) => s.tag), ['rect', 'line', 'circle', 'path']);
  assert.ok(list[2].src.includes('url(#pc)'), 'clip ids are normalized');
});
check('a bar graph: axes, bar borders, points and error bars answer to their own size', () => {
  assert.deepStrictEqual(tally('bar'), { 'rect:null': 4, 'line:axisPt': 7, 'rect:borderPt': 2, 'circle:pointPt': 8, 'line:errorPt': 8 });
});
check('a dot plot has no border; its mean and error lines answer to Error bars', () => {
  assert.deepStrictEqual(tally('dot'), { 'rect:null': 4, 'line:axisPt': 7, 'circle:pointPt': 8, 'line:errorPt': 8 });
});
check('a box plot: box, whiskers and outlier', () => {
  assert.deepStrictEqual(tally('box'), { 'rect:null': 4, 'line:axisPt': 7, 'rect:borderPt': 2, 'line:errorPt': 10, 'circle:pointPt': 1 });
});
check('a survival graph: curves and censor ticks answer to Lines and curves', () => {
  assert.deepStrictEqual(tally('survival'), { 'rect:null': 2, 'line:axisPt': 13, 'path:linePt': 1, 'line:linePt': 2 });
});
check('an XY graph: regression line and points', () => {
  assert.deepStrictEqual(tally('xy'), { 'rect:null': 2, 'line:axisPt': 10, 'path:null': 1, 'line:linePt': 1, 'circle:pointPt': 4 });
});
check('sizes already at their largest are still found', () => {
  const max = Object.fromEntries(Object.entries(Charts.MARK_PT).map(([k, r]) => [k, r[1]]));
  assert.deepStrictEqual(tally('bar', max), { 'rect:null': 4, 'line:axisPt': 7, 'rect:borderPt': 2, 'circle:pointPt': 8, 'line:errorPt': 8 });
});
check('a drawing that is not this build gives no answer', () => {
  const build = builder(SPECS.bar), base = MarkPick.shapes(build(null));
  const classify = MarkPick.classifier({ build, marks: null, chartType: 'bar', charts: Charts });
  const axis = base.findIndex((s) => s.tag === 'line');
  assert.strictEqual(classify(axis, 'line', base.length), 'axisPt');
  assert.strictEqual(classify(axis, 'line', base.length + 1), null, 'another shape count');
  assert.strictEqual(classify(axis, 'rect', base.length), null, 'another tag');
  assert.strictEqual(classify(base.length, 'line', base.length), null, 'past the end');
  assert.strictEqual(MarkPick.classifier({ build, marks: null, chartType: 'nope', charts: Charts })(axis, 'line', base.length), null, 'unknown chart type');
});
console.log(`\n${pass} mark pick checks passed`);
