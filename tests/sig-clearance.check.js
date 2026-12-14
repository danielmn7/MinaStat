// Comparison brackets sit above every data point in the columns they span. Where the author
// lowers one into the points, its label (p value, asterisks) still never covers a point: a
// point under a label slides sideways within its own column, and only where there is no room
// is it drawn faint (data-faded). Its value and vertical position never change, and a graph
// where no point meets a label is drawn exactly as with its labels hidden.
// Run: node tests/sig-clearance.check.js [path/to/baseline/charts.js]
const path = require('path');
const Charts = require('../js/charts.js');

let pass = 0, fail = 0;
function ok(name, condition) { if (condition) { console.log('PASS', name); pass++; } else { console.log('FAIL', name); fail++; } }

// Label rectangle as charts.js defines it: measured width × font size (0.78 above the
// baseline, 0.22 below), 2 px all round. Labels are matched without regard to the p's case.
const LABEL = /^(\*+|ns|[pP] [<=>] [\d.]+)$/;
const width = Charts.textWidth || ((s, size, bold) => String(s).length * 0.6 * size * (bold ? 1.07 : 1));
const attr = (s, k) => { const m = s.match(new RegExp(`\\s${k}="([^"]*)"`)); return m ? m[1] : null; };
function labelBoxes(svg) {
  return Array.from(svg.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g), (m) => [m[0], m[1], m[2].replace(/&lt;/g, '<').replace(/&gt;/g, '>')])
    .filter((m) => LABEL.test(m[2])).map((m) => {
    const x = +attr(m[1], 'x'), y = +attr(m[1], 'y'), fs = +attr(m[1], 'font-size');
    const w = width(m[2], fs, +attr(m[1], 'font-weight') >= 600, 'Arial');
    return { text: m[2], x0: x - w / 2 - 2, x1: x + w / 2 + 2, y0: y - 0.78 * fs - 2, y1: y + 0.22 * fs + 2 };
  });
}
// Markers with their hit-test centre, collision radius (radius + half the border) and value.
function markers(svg) {
  return Array.from(svg.matchAll(/<circle\b([^>]*\sdata-px="[^>]*)\/>/g)).map((m) => {
    const a = m[1], tip = JSON.parse(attr(a, 'data-pt').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
    return { px: +attr(a, 'data-px'), py: +attr(a, 'data-py'), r: +attr(a, 'r') + +attr(a, 'stroke-width') / 2, faded: attr(a, 'data-faded') === '1',
      fo: attr(a, 'fill-opacity'), so: attr(a, 'stroke-opacity'), value: +tip.r[tip.r.length - 1][1], g: attr(a, 'data-pg'), i: attr(a, 'data-pi') };
  });
}
const touches = (b, p) => { const dx = Math.max(b.x0 - p.px, 0, p.px - b.x1), dy = Math.max(b.y0 - p.py, 0, p.py - b.y1), r = p.r - 0.01; return dx * dx + dy * dy < r * r; };
const touching = (svg) => { const L = labelBoxes(svg); return markers(svg).filter((p) => L.some((b) => touches(b, p))); };
// y of a value from the drawn y-axis ticks (tick numbers sit 4 px below their tick).
function yOf(svg) {
  const t = Array.from(svg.matchAll(/<text x="[^"]+" y="([^"]+)" text-anchor="end" font-size="[^"]+" fill="#5b6b7b">([-\d.]+)<\/text>/g), (m) => [+m[2], +m[1] - 4]);
  const [[v0, y0], [v1, y1]] = [t[0], t[t.length - 1]];
  return (v) => y0 + (v - v0) * (y1 - y0) / (v1 - v0);
}
const pointsWithoutLabels = (svg) => svg.replace(/<text\b[^>]*>[^<]*<\/text>/g, '').match(/<circle\b[^>]*data-px[^>]*\/>/g).join('\n');

const G = (name, values) => ({ name, values });
const pv = (p, i, j, extra) => Object.assign({ i, j, p, on: true }, extra);
const off = (sig) => sig.map((b) => Object.assign({}, b, { on: false }));
// A bracket starts above the points it spans (section 6), so sections 1 to 3 lower theirs as
// far as it goes (72 pt down stops 5 units over the error bars or whiskers it spans): the
// label then lies among the points of the middle column.
const low = { offsetPt: -72 };

// 1. Bar graph, bracket lowered under two points of the middle column, exact p: they sit under the label.
const narrow = [G('A', [10, 11, 12, 13]), G('B', [10, 11, 12, 13, 16, 16.2]), G('C', [11, 12, 13, 14])];
const narrowOpts = { showPoints: true, errorType: 'sem', sig: [pv(0.0123, 0, 2, low)], sigStyle: { notation: 'pvalue' } };
const narrowSvg = Charts.barChart(narrow, narrowOpts);
const narrowPlain = Charts.barChart(narrow, Object.assign({}, narrowOpts, { sig: off(narrowOpts.sig) }));
ok('narrow bar, exact p: no marker touches the label unless it is faded', touching(narrowSvg).every((p) => p.faded) && labelBoxes(narrowSvg).length === 1);
ok('narrow bar, exact p: the fixture has a point under the label when labels are ignored',
  (() => { const L = labelBoxes(narrowSvg); return markers(narrowPlain).some((p) => L.some((b) => touches(b, p))); })());
ok('narrow bar with room: no marker is faded', markers(narrowSvg).every((p) => !p.faded) && !/data-faded/.test(narrowSvg));
ok('narrow bar with room: a point under the label moved sideways, clear of it', (() => {
  const L = labelBoxes(narrowSvg), before = markers(narrowPlain), after = markers(narrowSvg);
  return before.some((p, k) => L.some((b) => touches(b, p)) && after[k].px !== p.px && !L.some((b) => touches(b, after[k])));
})());

// 2. No room: a label wider than the middle column's reach at one point's height.
const crowd = [G('A', [10, 11, 12, 13]), G('B', [10, 11, 12, 13, 15.5]), G('C', [11, 12, 13, 14])];
const crowdOpts = { showPoints: true, errorType: 'sem', sig: [pv(0.00005, 0, 2, { offsetPt: -12 })], sigStyle: { notation: 'pvalue', fontSize: 15 } };   // 12 pt down: the label lies across the point at 15.5
const crowdSvg = Charts.barChart(crowd, crowdOpts);
const crowdPts = markers(crowdSvg), crowdFaded = crowdPts.filter((p) => p.faded);
ok('column with no room: the touching marker is faded, the others are not',
  crowdFaded.length === 1 && crowdFaded[0].value === 15.5 && touching(crowdSvg).every((p) => p.faded) && crowdPts.length === 13);
ok(`faded marker is drawn at ${0.35 * 100} % (fill and stroke)`, crowdFaded.length === 1 && crowdFaded[0].fo === '0.35' && crowdFaded[0].so === '0.35');

// 3. Asterisks, dot plot, box plot and grouped bars (each lowered label has points under it).
const stars = Charts.barChart([G('A', [10, 11, 12, 13]), G('B', [10, 11, 12, 13, 16, 16.2, 16.4]), G('C', [11, 12, 13, 14])],
  { showPoints: true, errorType: 'sem', sig: [pv(0.00005, 0, 2, low)] });
ok('asterisks: the fixture draws ****', labelBoxes(stars).some((b) => b.text === '****'));
ok('asterisks: no marker touches the label, and none needed fading', touching(stars).length === 0 && !/data-faded/.test(stars));
const dotSvg = Charts.dotPlot([G('A', [20, 21, 22, 23]), G('B', [10, 11, 12, 13, 23, 23.2, 23.4]), G('C', [11, 12, 13, 14])],
  { errorType: 'sem', sig: [pv(0.00005, 0, 2, low)] });
ok('dot plot: no marker touches the label, and none needed fading', touching(dotSvg).length === 0 && !/data-faded/.test(dotSvg));
const boxSvg = Charts.boxPlot([G('A', [20, 21, 22, 23, 24, 25, 26, 27]), G('B', [10, 11, 12, 13, 14, 15, 16, 29]), G('C', [11, 12, 13, 14, 15, 16, 17, 18])],
  { sig: [pv(0.00005, 0, 2, low)], sigStyle: { notation: 'pvalue', fontSize: 15 } });
const boxFaded = Array.from(boxSvg.matchAll(/<circle class="box-outlier"[^>]*>/g), (m) => m[0]).filter((c) => /data-faded="1"/.test(c));
ok('box plot: the outlier under a label too wide to clear is faded (stroke at 35 %)',
  touching(boxSvg).every((p) => p.faded) && boxFaded.length === 1 && /stroke-opacity="0.35"/.test(boxFaded[0]));
const cells = [[[20, 21, 22], [20, 21, 22], [10, 11, 12, 24, 24.2]]];
const groupedSvg = Charts.groupedBar(cells, ['Day 0'], ['WT', 'KO', 'Het'], { showPoints: true, sig: [{ ca: 0, ja: 0, cb: 0, jb: 1, p: 0.0123, on: true }], sigStyle: { notation: 'pvalue', fontSize: 26 } });
ok('grouped bars: no marker touches a label overhanging a neighbouring bar unless it is faded', touching(groupedSvg).every((p) => p.faded));

// 4. Values and vertical positions never change.
[['narrow bar', narrowSvg], ['no-room bar', crowdSvg], ['asterisks', stars], ['dot', dotSvg], ['box', boxSvg], ['grouped', groupedSvg]].forEach(([name, svg]) => {
  const y = yOf(svg), pts = markers(svg);
  ok(`${name}: every data-py is its value's own y`, pts.length > 0 && pts.every((p) => Math.abs(p.py - y(p.value)) < 0.006));
});

// 5. Nothing meets a label: drawn exactly as without labels, and as the baseline when given.
const wide = [G('Control', [10, 12, 11, 13, 9]), G('Treated', [18, 20, 17, 21, 19])];
const wideOpts = { showPoints: true, errorType: 'sd', sig: [pv(0.0123, 0, 1)], sigStyle: { notation: 'pvalue' } };
const wideSvg = Charts.barChart(wide, wideOpts);
ok('wide graph: no point meets the label and none is faded', touching(wideSvg).length === 0 && !/data-faded/.test(wideSvg));
ok('wide graph: points are placed exactly as with the labels hidden',
  pointsWithoutLabels(wideSvg) === pointsWithoutLabels(Charts.barChart(wide, Object.assign({}, wideOpts, { sig: off(wideOpts.sig) }))));

// 6. A bracket sits above every drawn point in the columns it spans: its tick feet 6 units
// over the highest one. Points in columns it does not span do not move it, and a bracket
// already above its points stays where it was (14 units over the tallest error bar).
// Geometry from the data-sig paths and data-px/py.
// Brackets as drawn: { k, x1, x2, y (tick feet), top (line), lw }.
const brackets = (svg) => Array.from(svg.matchAll(/<path d="M([-\d.]+) ([-\d.]+) L[-\d.]+ ([-\d.]+) L([-\d.]+) [-\d.]+ L[-\d.]+ [-\d.]+" fill="none" stroke="[^"]*" stroke-width="([\d.]+)" data-sig="(\d+)"\/>/g),
  (m) => ({ x1: +m[1], y: +m[2], top: +m[3], x2: +m[4], lw: +m[5], k: +m[6] }));
// Columns from the category drag handles, and every drawn marker (points and box outliers).
const columns = (svg) => Array.from(svg.matchAll(/<rect class="cat-hit" data-i="(\d+)"[^>]*? x="([-\d.]+)" y="[^"]*" width="([\d.]+)"/g), (m) => ({ x0: +m[2], x1: +m[2] + +m[3] }));
const drawn = (svg) => Array.from(svg.matchAll(/<circle\b([^>]*\sdata-px="[^>]*)\/>/g), (m) => ({ px: +attr(m[1], 'data-px'), py: +attr(m[1], 'data-py'), r: +attr(m[1], 'r') + +attr(m[1], 'stroke-width') / 2 }));
// Markers drawn in the columns from x1 to x2 (a bracket's two ends).
function under(svg, x1, x2) {
  const lo = Math.min(x1, x2), hi = Math.max(x1, x2), span = columns(svg).filter((c) => c.x1 > lo && c.x0 <= hi);
  return drawn(svg).filter((p) => span.some((c) => p.px >= c.x0 && p.px < c.x1));
}
// How far each bracket's tick feet are over the top edge of the highest marker it spans.
const over = (svg) => brackets(svg).map((b) => Math.min(...under(svg, b.x1, b.x2).map((p) => p.py - p.r)) - b.y);
const meanOf = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const sdOf = (v) => { const m = meanOf(v); return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1)); };
const semOf = (v) => sdOf(v) / Math.sqrt(v.length);
const near = (a, b, tol = 0.02) => Math.abs(a - b) <= tol;
const rep = (a, n) => [].concat(...Array(n).fill(a));
const highPt = {
  bar: () => Charts.barChart([G('A', [10, 11, 12, 13]), G('B', [10, 11, 12, 13, 15, 19]), G('C', [11, 12, 13, 14])], { showPoints: true, errorType: 'sem', sig: [pv(0.003, 0, 2)] }),
  dot: () => Charts.dotPlot([G('A', [10, 11, 12, 13]), G('B', [10, 11, 12, 13, 14, 19])], { errorType: 'sd', sig: [pv(0.003, 0, 1)] }),
  box: () => Charts.boxPlot([G('A', [20, 21, 22, 23, 24, 25, 26, 27]), G('B', [10, 11, 12, 13, 14, 15, 16, 28, 34])], { sig: [pv(0.003, 0, 1)] }),
};
Object.keys(highPt).forEach((k) => {
  const svg = highPt[k](), o = over(svg);
  ok(`${k}: the bracket sits above every point in the columns it spans, its feet 6 units over the highest`, brackets(svg).length === 1 && drawn(svg).length > 0 && near(o[0], 6, 0.06));
});
// a point far above the error bars: the bracket goes over it, not through the points under it
const farB = rep([10, 11, 12, 13], 3).concat([30]), farGroups = [G('A', [10, 11, 12, 13]), G('B', farB)];
const farOpts = { showPoints: true, errorType: 'sem', sig: [pv(0.003, 0, 1)] };
const farSvg = Charts.barChart(farGroups, farOpts);
const errTop = (gs, err) => Math.max(...gs.map((g) => meanOf(g.values) + err(g.values))), fb = brackets(farSvg)[0];
ok('bar: a point far above the error bars carries the bracket over it (more than 100 units above the row 14 over the error bars)',
  !!fb && near(over(farSvg)[0], 6, 0.06) && yOf(farSvg)(errTop(farGroups, semOf)) - 14 - fb.y > 100);
// the same high point in a column the bracket does not span: the bracket stays 14 units over the tallest error bar
const asideGroups = [G('A', [10, 11, 12, 13]), G('B', [10.5, 11.5, 12.5, 13]), G('C', farB)];
const asideSvg = Charts.barChart(asideGroups, farOpts), ab = brackets(asideSvg)[0];
ok('bar: a high point in a column the bracket does not span leaves it 14 units over the tallest error bar',
  !!ab && near(ab.y, yOf(asideSvg)(errTop(asideGroups, semOf)) - 14) && drawn(asideSvg).some((p) => p.py + p.r < ab.top - 20) && over(asideSvg)[0] > 6.5);
// points all under the usual row: the bracket is where it has always been
const lowGroups = [G('A', [10, 11, 12, 13]), G('B', [12, 12.5, 13, 13.5])];
const lowOpts = { showPoints: true, errorType: 'sd', sig: [pv(0.003, 0, 1)] };
const lowSvg = Charts.barChart(lowGroups, lowOpts);
ok('bar: with every point under the usual row, the bracket stays 14 units over the tallest error bar',
  brackets(lowSvg).length === 1 && over(lowSvg)[0] > 6.5 && near(brackets(lowSvg)[0].y, yOf(lowSvg)(errTop(lowGroups, sdOf)) - 14));
// stacked: each bracket is over its own columns' points, and the upper keeps a row (22 units) above the lower
const stackSvg = Charts.barChart([G('A', [10, 11, 12, 13]), G('B', [10, 11, 12, 13, 18]), G('C', [11, 12, 13, 14, 21])],
  { showPoints: true, errorType: 'sem', sig: [pv(0.01, 0, 1), pv(0.003, 0, 2)] });
const sb = brackets(stackSvg), so = over(stackSvg);
ok('bar, two stacked brackets: the lower is 6 units over the highest point of its two columns, the upper 6 over the highest of all three, a row or more above',
  sb.length === 2 && near(so[0], 6, 0.06) && near(so[1], 6, 0.06) && sb[0].y - sb[1].y >= 22 - 0.02);
// the author can still lower a bracket into the points on purpose
const barHigh = highPt.bar(), bh0 = brackets(barHigh)[0];
const lowered = Charts.barChart([G('A', [10, 11, 12, 13]), G('B', [10, 11, 12, 13, 15, 19]), G('C', [11, 12, 13, 14])],
  { showPoints: true, errorType: 'sem', sig: [pv(0.003, 0, 2, { offsetPt: -6 })] }), lb = brackets(lowered)[0];
ok('bar: a bracket given its own −6 pt sits 8 units under its automatic row (lowered on purpose)', !!bh0 && !!lb && near(lb.y, bh0.y + 8));
// a stack over points under a title still ends below it (sigFitTop reads the raised labels)
const titleFoot = 26 + Charts.textStyleOf({}).titleSize * 0.22;
const titled = Charts.barChart([G('A', [10, 11, 12, 13]), G('B', [10, 11, 12, 13, 15]), G('C', [11, 12, 13, 14, 15.2])],
  { showPoints: true, errorType: 'sem', title: 'Dose response', sig: [pv(0.003, 0, 1), pv(0.01, 1, 2), pv(0.02, 0, 2)] });
ok('bar under a title: three brackets over the points clear them and still end below the title',
  brackets(titled).length === 3 && over(titled).every((d) => d >= 6 - 0.06) && Math.min(...labelBoxes(titled).map((b) => b.y0)) >= titleFoot + 3.5);
// a value clipped by a custom axis range is not drawn and does not raise the bracket
const clipGroups = [G('A', [10, 11, 12, 13]), G('B', rep([13.2, 13.4, 13.3, 13.5], 4).concat([30]))];
const clipOpts = { showPoints: true, errorType: 'sem', yAxis: { auto: false, min: 0, max: 16 }, sig: [pv(0.003, 0, 1)] };
const clipSvg = Charts.barChart(clipGroups, clipOpts);
const cb = brackets(clipSvg)[0];
ok('bar: a value outside a custom axis range (clipped, not drawn) does not raise the bracket',
  !!cb && near(cb.y, yOf(clipSvg)(errTop(clipGroups, semOf)) - 14) && drawn(clipSvg).filter((p) => p.py < yOf(clipSvg)(16) - 0.01).length === 1);
// a hidden bracket line: the label alone is raised the same way (its baseline 10 units over where the feet would be)
const hidGroups = [G('A', [10, 11, 12, 13]), G('B', [10, 11, 12, 13, 15, 19]), G('C', [11, 12, 13, 14])];
const hidOpts = { showPoints: true, errorType: 'sem', sig: [pv(0.003, 0, 2)], sigStyle: { showLine: false } };
const labelsAt = (svg) => Array.from(svg.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)"[^>]*data-sig="(\d+)"/g), (m) => [+m[1], +m[2], +m[3]]);
const hidSvg = Charts.barChart(hidGroups, hidOpts);
ok('bar with the bracket line hidden: the label is raised over the points too (baseline 16 units over the highest point), and no point moves aside for it',
  brackets(hidSvg).length === 0 && labelsAt(hidSvg).length === 1 && near(Math.min(...drawn(hidSvg).map((p) => p.py - p.r)) - labelsAt(hidSvg)[0][1], 16, 0.06) &&
  pointsWithoutLabels(hidSvg) === pointsWithoutLabels(Charts.barChart(hidGroups, Object.assign({}, hidOpts, { sig: off(hidOpts.sig) }))));
// 7. Exact P values shown. Their labels are several times wider than asterisks, so this is
// where a label is most likely to meet a point, another label or the title.
const pStyle = { notation: 'pvalue' };
const boxesOverlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 - 0.01 && b.y0 < a.y1 - 0.01;
// What is wrong in one drawn graph, as a list of words (empty = nothing).
function faults(svg, title) {
  const L = labelBoxes(svg), M = drawn(svg), out = [];
  if (M.some((p) => L.some((b) => touches(b, { px: p.px, py: p.py, r: p.r })))) out.push('label on a point');
  if (/data-faded/.test(svg)) out.push('faded point');
  if (brackets(svg).some((b) => { const u = under(svg, b.x1, b.x2); return u.length && Math.min(...u.map((p) => p.py - p.r)) - b.y < 6 - 0.06; })) out.push('bracket not over its points');
  if (L.some((a, i) => L.some((b, j) => j > i && boxesOverlap(a, b)))) out.push('labels overlap');
  if (L.some((b) => b.y0 < (title ? titleFoot + 2 : 0))) out.push(title ? 'label in the title' : 'label off the canvas');   // a label box carries 2 units of padding
  return out;
}
// the reported graph: bar with points, no error bars, zeros in every group, exact P
const cd8 = [G('Ctr', [0, 0, 0, 0, 0, 0, 0, 0, 1.6, 1.9]), G('7d post inf', [0, 0.58, 1.2, 1.55, 3.05, 4.65, 5.6, 5.55]), G('14d post inf', [0, 0, 0.78, 1.08, 2.1, 6.67, 8.62])];
const cd8Sig = [pv(0.0312, 0, 1), pv(0.0187, 0, 2)], cd8Title = 'Heart CD8 activation/retention + Heart CD8 activation/retention 14d';
const cd8Svg = Charts.barChart(cd8, { showPoints: true, errorType: 'none', title: cd8Title, sig: cd8Sig, sigStyle: pStyle });
const cd8Over = over(cd8Svg);
ok('exact P on a bar graph with points well above the bars: each bracket is 6 units over the highest point it spans, and nothing meets a label',
  brackets(cd8Svg).length === 2 && near(cd8Over[0], 6, 0.06) && near(cd8Over[1], 6, 0.06) && labelBoxes(cd8Svg).map((b) => b.text).join() === 'p = 0.0312,p = 0.0187' && faults(cd8Svg, true).length === 0);
ok('exact P or asterisks: the brackets are drawn at the same heights, only the label differs', (() => {
  const stars = Charts.barChart(cd8, { showPoints: true, errorType: 'none', title: cd8Title, sig: cd8Sig });
  return JSON.stringify(brackets(stars)) === JSON.stringify(brackets(cd8Svg)) && labelBoxes(stars).map((b) => b.text).join() === '*,*';
})());
ok('exact P: no point is moved or faded for a label (points are placed as with the comparisons hidden)',
  pointsWithoutLabels(cd8Svg) === pointsWithoutLabels(Charts.barChart(cd8, { showPoints: true, errorType: 'none', title: cd8Title, sig: off(cd8Sig), sigStyle: pStyle })));
// seeded random graphs, two to five groups, any subset of comparisons, every error type, with and without a title
(() => {
  let seed = 4242; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  const kinds = { bar: (g, o) => Charts.barChart(g, Object.assign({ showPoints: true }, o)), dot: (g, o) => Charts.dotPlot(g, o), box: (g, o) => Charts.boxPlot(g, o) };
  const bad = { bar: [], dot: [], box: [] }, seen = { bar: 0, dot: 0, box: 0 };
  for (let n = 0; n < 150; n++) {
    const k = 2 + Math.floor(rnd() * 4), groups = [];
    for (let i = 0; i < k; i++) {
      const m = 5 + rnd() * 20, s = 0.5 + rnd() * 4, cnt = 4 + Math.floor(rnd() * 9);
      groups.push(G('G' + i, Array.from({ length: cnt }, () => +(m + (rnd() + rnd() + rnd() - 1.5) * 2 * s).toFixed(rnd() < 0.3 ? 0 : 2))));
    }
    const sig = []; for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) if (rnd() < 0.5) sig.push(pv(rnd() < 0.2 ? 0.00001 : +(rnd() * 0.06).toFixed(4), i, j));
    if (!sig.length) sig.push(pv(0.0123, 0, 1));
    const o = { errorType: ['sd', 'sem', 'ci95', 'none'][Math.floor(rnd() * 4)], sig, sigStyle: pStyle };
    if (rnd() < 0.5) o.title = 'A graph title';
    Object.keys(kinds).forEach((name) => {
      const svg = kinds[name](groups, JSON.parse(JSON.stringify(o))), f = faults(svg, !!o.title);
      seen[name] += brackets(svg).length;
      if (f.length) bad[name].push(n + ': ' + f.join(', '));
    });
  }
  Object.keys(kinds).forEach((name) => {
    if (bad[name].length) console.log('  ' + name, bad[name].slice(0, 5).join(' | '));
    ok(`exact P, 150 random ${name} graphs: every bracket is over the points it spans, and no label meets a point, another label, the title or the canvas edge`, seen[name] > 300 && bad[name].length === 0);
  });
})();

// With a baseline charts.js (the file before brackets went above the points and points were
// centred on their columns): graphs without points are drawn byte for byte as before, and a
// bracket that was already above its points has not moved.
if (process.argv[2]) {
  const Base = require(path.resolve(process.argv[2]));
  const norm = (svg) => svg.replace(/pc_\d+/g, 'pc_N').replace(/>P ([<=>])/g, '>p $1');
  const tall3 = [G('Control', [10, 11, 12, 10.5, 11.5]), G('Low', [14, 15, 16, 15.5, 14.5]), G('High', [24, 25, 26, 25.5, 24.5])];
  const all3 = [pv(0.001, 0, 1), pv(0.002, 1, 2), pv(0.003, 0, 2)];
  [['bar without points', (C) => C.barChart(wide, Object.assign({}, wideOpts, { showPoints: false }))],
    ['bar without points, three brackets', (C) => C.barChart(tall3, { errorType: 'sd', sig: all3 })],
    ['box plot without outliers, three brackets, a title', (C) => C.boxPlot(tall3, { title: 'Dose', sig: all3 })],
    ['grouped bars without points', (C) => C.groupedBar([[[1, 2, 3], [2, 3, 4]], [[3, 4, 5], [5, 6, 7]]], ['Day 0', 'Day 7'], ['WT', 'KO'], { sig: [{ ca: 0, ja: 0, cb: 1, jb: 0, p: 0.01, on: true }] })],
  ].forEach(([k, build]) => ok(`${k}: byte-identical to the baseline`, norm(build(Charts)) === norm(build(Base))));
  // brackets already above their points: bracket and label coordinates are the baseline's (the points themselves are now centred)
  const geo = (svg) => JSON.stringify([brackets(svg), labelsAt(svg)]);
  [['bar with points under the usual row', (C) => C.barChart(wide, wideOpts)],
    ['bar with points under the usual row, asterisks', (C) => C.barChart(lowGroups, lowOpts)],
    ['dot plot with points under the usual row', (C) => C.dotPlot([G('A', [10, 20, 10, 20]), G('B', [12, 22, 12, 22])], { errorType: 'sd', sig: [pv(0.003, 0, 1)] })],
    ['bar with a high point in a column the bracket does not span', (C) => C.barChart(asideGroups, farOpts)],
    ['bar with a clipped value', (C) => C.barChart(clipGroups, clipOpts)],
  ].forEach(([k, build]) => ok(`${k}: brackets and labels match the baseline`, brackets(build(Charts)).length > 0 && geo(build(Charts)) === geo(build(Base))));
  // and where the baseline ran a bracket under a high point, it is now over it
  ok('bar with a point far above the error bars: the baseline left the bracket under it, and it is now over it',
    brackets(farSvg)[0].y < brackets(Base.barChart(farGroups, farOpts))[0].y - 100);
}

console.log(`\n${pass} sig-clearance checks passed` + (fail ? `, ${fail} failed` : ''));
process.exit(fail ? 1 : 0);
