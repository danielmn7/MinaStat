// The median error-bar choices (project version 29) and the box plot's quartiles. Plain Node:
// node tests/median-error-bars.check.js
// - Engine: Charts.medianStat / medianCI95 against NumPy and SciPy (tests/median-error-bars-oracle.py ->
//   median-error-bars-reference-scipy.json) and R (tests/median-error-bars-reference.R ->
//   median-error-bars-reference.json); the CI's order statistics against exact binomial counts for
//   every n from 1 to 1000.
// - Box plot: Charts.boxSummary against Matplotlib's boxplot_stats and ggplot2's stat_boxplot.
// - Drawing: on bar, dot, grouped and grouped-line graphs the median mark and the bar's ends sit at the
//   values the engine gives, read off the graph's own points; a group too small for a 95% CI gets no
//   bar and a notice; a log axis never receives NaN.
// - The project version.
const assert = require('assert');
const Charts = require('../js/charts.js');
const Migrations = require('../js/project-migrations.js');
const S = require('./median-error-bars-reference-scipy.json');
const R = require('./median-error-bars-reference.json');

let pass = 0;
function ok(name, condition) { assert.ok(condition, name); pass++; }
const close = (a, b, rel = 1e-12) => a === b || (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= rel * Math.max(1, Math.abs(b)));
const MEDIAN = ['median', 'median-iqr', 'median-range', 'median-ci95'];

// ---- the numbers, against NumPy/SciPy and R ----
for (const [name, s] of Object.entries(S.samples)) {
  const r = R.samples[name], v = s.values;
  const only = Charts.medianStat(v, 'median'), iqr = Charts.medianStat(v, 'median-iqr');
  const range = Charts.medianStat(v, 'median-range'), ci = Charts.medianStat(v, 'median-ci95');
  ok(`${name}: the median equals numpy.median and R's median()`, close(iqr.m, s.median) && close(iqr.m, r.median) &&
    [only, range, ci].every((u) => u.m === iqr.m) && only.lo === only.m && only.hi === only.m);
  ok(`${name}: the quartiles (${iqr.lo}, ${iqr.hi}) follow Prism's rule: numpy weibull and R type 6`,
    close(iqr.lo, s.q1) && close(iqr.hi, s.q3) && close(iqr.lo, r.q1) && close(iqr.hi, r.q3));
  ok(`${name}: the range runs from the smallest to the largest value`, range.lo === Math.min(...v) && range.hi === Math.max(...v));
  if (s.ciLo === null) ok(`${name}: no 95% CI of the median, as SciPy and R give none`, ci.none === true && ci.lo === ci.m && ci.hi === ci.m && r.ciLo === null);
  else ok(`${name}: the 95% CI (${ci.lo}, ${ci.hi}) equals SciPy's quantile_test interval and R's binomial interval, with the same actual confidence`,
    ci.none === undefined && ci.lo === s.ciLo && ci.hi === s.ciHi && ci.lo === r.ciLo && ci.hi === r.ciHi && close(ci.level, s.level) && close(ci.level, r.level));
}
// The order statistics in exact integers: c is the largest count with 40 * sum_{i <= c} C(n, i) <= 2^n,
// that is P(B <= c) <= 0.025 for B ~ binomial(n, 1/2); the interval runs from x(c + 1) to x(n - c).
let exact = 0;
for (let n = 1; n <= 1000; n++) {
  const two = 1n << BigInt(n);
  let C = 1n, cum = 0n, c = -1;
  for (let k = 0; k < n; k++) {
    if (k > 0) C = C * BigInt(n - k + 1) / BigInt(k);
    cum += C;
    if (40n * cum > two) break;
    c = k;
  }
  const got = Charts.medianCI95(Array.from({ length: n }, (_, i) => i));
  if (c < 0 ? got === null : !!got && got.lo === c && got.hi === n - 1 - c) exact++;
}
ok(`the 95% CI takes the exact binomial order statistics for every n from 1 to 1000 (${exact}/1000)`, exact === 1000);

// ---- the box plot's five-number summary, against Matplotlib and ggplot2 ----
for (const [name, s] of Object.entries(S.samples)) {
  const b = Charts.boxSummary(s.values), m = s.box, g = R.samples[name].box;
  const beyond = s.values.filter((x) => x < b.lowF || x > b.highF).sort((x, y) => x - y);
  ok(`${name}: the box's quartiles and median equal Matplotlib's and ggplot2's (definition 7)`,
    close(b.q1, m.q1) && close(b.med, m.med) && close(b.q3, m.q3) && close(b.q1, g.lower) && close(b.med, g.middle) && close(b.q3, g.upper));
  ok(`${name}: the whiskers end where Matplotlib's and ggplot2's do (Tukey, 1.5 IQR)`,
    close(b.wlo, m.whislo) && close(b.whi, m.whishi) && close(b.wlo, g.ymin) && close(b.whi, g.ymax));
  ok(`${name}: the values drawn one by one are Matplotlib's fliers and ggplot2's outliers`,
    JSON.stringify(beyond) === JSON.stringify(m.fliers) && JSON.stringify(beyond) === JSON.stringify(g.outliers));
}

// ---- the drawing: marks sit at the engine's values, read off the graph's own points ----
const NINE = S.samples.fixture9.values;   // median 11, quartiles 5.5 and 16.5 (type 7 would give 7 and 15), CI 4-18, range 3-21; mean 11.1
const FIVE = S.samples.n5.values;         // too few values for a 95% CI
const lines = (svg) => [...svg.matchAll(/<line x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)" stroke="([^"]+)"/g)]
  .map((m) => ({ x1: +m[1], y1: +m[2], x2: +m[3], y2: +m[4], stroke: m[5] }));
const pointYs = (svg) => [...svg.matchAll(/data-px="([^"]+)" data-py="([^"]+)"/g)].map((m) => ({ x: +m[1], y: +m[2] }));
// a linear axis: y = a + b * value, from the points drawn at the smallest and largest value
function yScale(values, ys) {
  const lo = values.indexOf(Math.min(...values)), hi = values.indexOf(Math.max(...values));
  const b = (ys[hi] - ys[lo]) / (values[hi] - values[lo]);
  return (v) => ys[lo] + b * (v - values[lo]);
}
const near = (a, b) => Math.abs(a - b) < 0.05;
const ENDS = { 'median-iqr': [5.5, 16.5], 'median-range': [3, 21], 'median-ci95': [4, 18] };
const KEY = { median: 'median', 'median-iqr': 'median with IQR', 'median-range': 'median with range', 'median-ci95': 'median with 95% CI' };
for (const errorType of MEDIAN) {
  const ends = ENDS[errorType];
  // column bar: the bar's top at the median; the whisker's ends at the bar's ends
  {
    const svg = Charts.fromSpec({ chartType: 'bar', groups: [{ name: 'A', values: NINE }], opts: { errorType, showPoints: true } });
    const toY = yScale(NINE, pointYs(svg).map((p) => p.y));
    const rect = svg.match(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="[^"]+" fill="#[0-9a-f]+" fill-opacity/);
    const cx = +rect[1] + +rect[3] / 2, stem = lines(svg).filter((l) => l.x1 === l.x2 && near(l.x1, cx)).flatMap((l) => [l.y1, l.y2]);
    ok(`bar, ${errorType}: the bar reaches the median`, near(+rect[2], toY(11)) && !near(+rect[2], toY(100 / 9)));
    ok(`bar, ${errorType}: ` + (ends ? `the error bar runs from ${ends[0]} to ${ends[1]}` : 'no error bar'),
      ends ? near(Math.min(...stem), toY(ends[1])) && near(Math.max(...stem), toY(ends[0])) : stem.length === 0);
    ok(`bar, ${errorType}: the key reads "${KEY[errorType]}"`, svg.includes(`>${KEY[errorType]}</text>`));
  }
  // column dot: the line at the median; the whisker's ends at the bar's ends
  {
    const svg = Charts.fromSpec({ chartType: 'dot', groups: [{ name: 'A', values: NINE }], opts: { errorType } });
    const toY = yScale(NINE, pointYs(svg).map((p) => p.y));
    // the median line is 44 px wide (22 px either side of the column; the x axis spans the plot)
    const ls = lines(svg), mid = ls.find((l) => l.y1 === l.y2 && Math.abs(l.x2 - l.x1 - 44) < 0.01 && l.stroke === '#1c2733');
    const cx = (mid.x1 + mid.x2) / 2, stem = ls.filter((l) => l.x1 === l.x2 && near(l.x1, cx));
    ok(`dot, ${errorType}: the line marks the median`, near(mid.y1, toY(11)) && !near(mid.y1, toY(100 / 9)));
    ok(`dot, ${errorType}: ` + (ends ? `the error bar runs from ${ends[0]} to ${ends[1]}` : 'no error bar'),
      ends ? stem.length === 1 && near(Math.max(stem[0].y1, stem[0].y2), toY(ends[0])) && near(Math.min(stem[0].y1, stem[0].y2), toY(ends[1])) : stem.length === 0);
  }
  // grouped bar (one cell): the same
  {
    const svg = Charts.fromSpec({ chartType: 'grouped', cells: [[NINE]], rowNames: ['R'], colNames: ['C'], opts: { errorType, showPoints: true } });
    const toY = yScale(NINE, pointYs(svg).map((p) => p.y));
    const rect = svg.match(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="[^"]+" fill="#[0-9a-f]+" fill-opacity/);
    const cx = +rect[1] + +rect[3] / 2, stem = lines(svg).filter((l) => l.x1 === l.x2 && near(l.x1, cx)).flatMap((l) => [l.y1, l.y2]);
    ok(`grouped bar, ${errorType}: the bar reaches the median`, near(+rect[2], toY(11)));
    ok(`grouped bar, ${errorType}: ` + (ends ? `the error bar runs from ${ends[0]} to ${ends[1]}` : 'no error bar'),
      ends ? near(Math.min(...stem), toY(ends[1])) && near(Math.max(...stem), toY(ends[0])) : stem.length === 0);
  }
  // grouped line: series S has the nine values in every row; series "ref" has one value per row (lower
  // end, upper end, median), drawn as a point at that value, to read the expected heights from
  {
    const ref = ends || [11, 11];
    const svg = Charts.fromSpec({ chartType: 'grouped-line', cells: [[NINE, [ref[0]]], [NINE, [ref[1]]], [NINE, [11]]], rowNames: ['a', 'b', 'c'], colNames: ['S', 'ref'], opts: { errorType } });
    const pt = (g, i) => { const m = svg.match(new RegExp(`data-pg="${g}" data-pi="${i}" data-px="([^"]+)" data-py="([^"]+)"`)); return { x: +m[1], y: +m[2] }; };
    const s1 = pt(0, 1), stem = lines(svg).filter((l) => l.x1 === l.x2 && near(l.x1, s1.x) && l.stroke === Charts.PALETTE[0]);
    ok(`grouped line, ${errorType}: the point marks the median`, near(s1.y, pt(1, 2).y));
    ok(`grouped line, ${errorType}: ` + (ends ? `the error bar runs from ${ends[0]} to ${ends[1]}` : 'no error bar'),
      ends ? stem.length === 1 && near(Math.max(stem[0].y1, stem[0].y2), pt(1, 0).y) && near(Math.min(stem[0].y1, stem[0].y2), pt(1, 1).y) : stem.length === 0);
  }
}
// a group too small for a 95% CI: its median is drawn, its bar is not, and a notice says why
{
  const dot = Charts.fromSpec({ chartType: 'dot', groups: [{ name: 'A', values: NINE }, { name: 'B', values: FIVE }], opts: { errorType: 'median-ci95' } });
  const stems = lines(dot).filter((l) => l.x1 === l.x2 && l.stroke === '#1c2733' && Math.abs(l.y1 - l.y2) > 1 && l.x1 > 100);
  ok('dot: the group of nine has its CI and the group of five none', stems.length === 1 && dot.includes('⚠ Median 95% CI needs 6 or more values — not drawn for 1 group<'));
  const bar = Charts.fromSpec({ chartType: 'grouped', cells: [[NINE, FIVE], [FIVE, FIVE]], rowNames: ['R1', 'R2'], colNames: ['C1', 'C2'], opts: { errorType: 'median-ci95' } });
  ok('grouped bar: the notice counts the bars without a CI', bar.includes('not drawn for 3 bars<'));
  const line = Charts.fromSpec({ chartType: 'grouped-line', cells: [[NINE], [FIVE]], rowNames: ['a', 'b'], colNames: ['S'], opts: { errorType: 'median-ci95' } });
  ok('grouped line: the notice counts the points without a CI', line.includes('not drawn for 1 point<'));
  const iqr = Charts.fromSpec({ chartType: 'dot', groups: [{ name: 'B', values: FIVE }], opts: { errorType: 'median-iqr' } });
  ok('the notice is only for the CI', !iqr.includes('needs 6 or more values'));
}
// a log axis: a bar end at zero runs off the bottom of the plot instead of writing NaN or Infinity
{
  const withZero = [0, 2, 3, 5, 8, 13, 21];
  for (const chartType of ['bar', 'dot']) {
    const built = Charts.withPlotFrame(() => Charts.fromSpec({ chartType, groups: [{ name: 'A', values: withZero }], opts: { errorType: 'median-range', yAxis: { log: true } } }));
    // (the point at zero is left out with a notice, as before; only the median and bar marks are checked)
    const bottom = built.plot.y + built.plot.h, marks = lines(built.svg).filter((l) => l.stroke === '#1c2733');
    const stem = marks.filter((l) => l.x1 === l.x2 && l.x1 > built.plot.x + 1);
    ok(`${chartType}, log axis: the range bar runs past the bottom of the plot, and no line gets NaN or Infinity`,
      marks.every((l) => [l.x1, l.y1, l.x2, l.y2].every(Number.isFinite)) && stem.some((l) => Math.max(l.y1, l.y2) > bottom));
  }
}

ok('projects are saved at version 29', Migrations.CURRENT === 29);

console.log(`${pass} median error bar checks passed`);
