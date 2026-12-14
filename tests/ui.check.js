const assert = require('assert');
const Charts = require('../js/charts.js');
const DataLib = require('../js/data.js');

let pass = 0;
function ok(name, condition) {
  assert.ok(condition, name);
  console.log('PASS', name);
  pass++;
}

const standardColors = ['#137DE0', '#C31418', '#66AB09', '#F76A0E', '#EACD1E', '#8809B5'];
const standard = Charts.paletteById('prism'); // Retain the saved palette ID for existing projects.
ok('Standard palette exposes the six requested colors in order', standard?.name === 'Standard palette' &&
  standard.group === 'General' && JSON.stringify(standard.colors) === JSON.stringify(standardColors));
ok('Standard palette cycles its six colors for additional series',
  JSON.stringify(Charts.expandPalette(standard.colors, 8)) === JSON.stringify(standardColors.concat(standardColors.slice(0, 2))));

// Grouped tables must retain one value per typed cell and expose the matrix shape
// consumed by both grouped chart types.
const table = new DataLib.DataTable('grouped');
table.groupNames = ['WT', 'Mutant'];
table.nsub = 2;
table.rowTitles = ['Day 0', 'Day 7'];
table.rows[0][0] = '4';
table.rows[0][1] = '5';
table.rows[0][2] = '6';
table.rows[0][3] = '7';
const matrix = table.cellsMatrix();
ok('grouped cell value is not duplicated', matrix.cells[0][0][0] === 4 && matrix.cells[0][0][1] === 5);
ok('grouped matrix preserves row and series names', matrix.rowNames[0] === 'Day 0' && matrix.colNames[1] === 'Mutant');

const cells = [
  [[1, 2, 3], [2, 3, 4]],
  [[3, 4, 5], [5, 6, 7]],
  [[6, 7, 8], [8, 9, 10]],
];
const rows = ['Day 0', 'Day 7', 'Day 14'];
const cols = ['WT', 'Mutant'];
const line = Charts.groupedLine(cells, rows, cols, { title: 'Growth', legendPosition: 'right' });
ok('grouped line chart renders a series for each group', (line.match(/class="grouped-line-series/g) || []).length === cols.length);
ok('grouped line chart includes x-axis row labels', rows.every((r) => line.includes(r)));
ok('grouped line chart includes a positioned legend', line.includes('class="chart-legend" data-position="right"'));

const grouped = Charts.groupedBar(cells, rows, cols, {
  sig: [{ ca: 0, ja: 0, cb: 1, jb: 0, p: 0.01, on: true }],
  legendPosition: 'right',
});
ok('grouped bar chart keeps legend outside the plot by default', grouped.includes('class="chart-legend" data-position="right"'));
ok('grouped bar chart labels significance annotations', grouped.includes('class="sig-annotation"'));

// Column scatters must keep near-equal replicates from burying one another when
// there is horizontal room to separate them.
function pointsOf(svg) {
  const out = [], re = /data-pg="(\d+)" data-pi="(\d+)" data-px="([-\d.]+)" data-py="([-\d.]+)"/g;
  let m;
  while ((m = re.exec(svg))) out.push({ g: +m[1], i: +m[2], x: +m[3], y: +m[4] });
  return out;
}
function closestPair(points) {
  let best = Infinity;
  for (let a = 0; a < points.length; a++) for (let b = a + 1; b < points.length; b++) {
    if (points[a].g === points[b].g) best = Math.min(best, Math.hypot(points[a].x - points[b].x, points[a].y - points[b].y));
  }
  return best;
}
// Category slots as drawn: the transparent per-category hit rects span each slot.
function slotsOf(svg) {
  return Array.from(svg.matchAll(/class="cat-hit" data-i="(\d+)"[^>]*? x="([-\d.]+)" y="[-\d.]+" width="([\d.]+)"/g), (m) => ({ i: +m[1], left: +m[2], width: +m[3] }));
}
function insideSlots(svg, pts) {
  const slots = slotsOf(svg);
  return slots.length > 0 && pts.every((p) => p.x > slots[p.g].left && p.x < slots[p.g].left + slots[p.g].width);
}
// Error-bar strokes (stems and caps, 1.3 px) drawn inside the plot, as segments. The
// dot plot's 2-px mean line is not an error bar and is left out.
function whiskersOf(svg) {
  const plot = svg.match(/<g clip-path="url\(#pc_\d+\)">([\s\S]*?)<\/g>/)[1];
  return Array.from(plot.matchAll(/<line x1="([-\d.e]+)" y1="([-\d.e]+)" x2="([-\d.e]+)" y2="([-\d.e]+)" stroke="#1c2733" stroke-width="1\.3"\/>/g),
    (m) => ({ x1: +m[1], y1: +m[2], x2: +m[3], y2: +m[4] }));
}
function segmentDistance(p, s) {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1, len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - s.x1) * dx + (p.y - s.y1) * dy) / len)) : 0;
  return Math.hypot(p.x - (s.x1 + t * dx), p.y - (s.y1 + t * dy));
}
// Smallest distance from any point centre to any error-bar stroke centre line.
const whiskerGap = (svg, pts) => { const bars = whiskersOf(svg); return Math.min(...pts.map((p) => Math.min(...bars.map((s) => segmentDistance(p, s))))); };
const crowded = [
  { name: 'Ctrl', values: [10, 10.05, 10.1, 10.02, 12, 9.98, 10.07, 14, 10.03] },
  { name: 'Drug', values: [20, 20, 20, 20.1, 19.9, 25, 15, 20.05] },
  { name: 'Spread', values: [5, 8, 11, 14, 17, 20, 23] },
];
const dotSvg = Charts.dotPlot(crowded, {}), barSvg = Charts.barChart(crowded, { showPoints: true });
const dotPts = pointsOf(dotSvg);
const barPts = pointsOf(barSvg);
ok('dot plot draws every replicate', dotPts.length === crowded.reduce((n, g) => n + g.values.length, 0));
ok('dot plot keeps near-equal replicates apart (no marker overlap)', closestPair(dotPts) >= 2 * 3.6);
ok('bar chart points keep near-equal replicates apart (no marker overlap)', closestPair(barPts) >= 2 * 3.1);
ok('identical values stay at the same height (y encodes the value)', (() => {
  const ys = dotPts.filter((p) => p.g === 1 && crowded[1].values[p.i] === 20).map((p) => p.y);
  return ys.length === 3 && ys.every((y) => y === ys[0]);
})());
ok('swarmed points stay inside their own category slot', insideSlots(dotSvg, dotPts) && insideSlots(barSvg, barPts));
// Points sit on their column's centre line and move sideways only for a neighbour they
// would cover. The error bar does not move them: they sit on it, and it is drawn over them.
const bareDot = Charts.dotPlot(crowded, { errorType: 'none' }), barePts = pointsOf(bareDot);
const centreOf = (svg, g) => { const { left, width } = slotsOf(svg)[g]; return left + width / 2; };
ok('values far apart stack on the centre line: none is moved sideways', (() => {
  const cx = centreOf(bareDot, 2), spread = barePts.filter((p) => p.g === 2);
  return spread.length === 7 && spread.every((p) => Math.abs(p.x - cx) < 0.01);
})());
ok('an error bar does not move the points: values far apart stay on the centre line, on the whisker', (() => {
  // Spread: mean 14 ± SD 6.5, so 8 to 20 lie on the whisker's stem
  return [[dotSvg, dotPts], [barSvg, barPts]].every(([svg, all]) => {
    const cx = centreOf(svg, 2), spread = all.filter((p) => p.g === 2);
    return spread.length === 7 && spread.every((p) => Math.abs(p.x - cx) < 0.01) && whiskerGap(svg, spread) < 0.01;
  });
})());
ok('points pushed aside by a neighbour are shared between the two sides of the column', (() => {
  // four pairs, each 6 px apart in height (their markers would overlap, yet they are not one row): the lower of each pair moves aside
  const ys = [100, 106, 130, 136, 160, 166, 190, 196];
  return [3, -3].every((pref) => {
    const xs = Charts.swarmOffsets(ys.map((y) => ({ y, pref, r: 4 })), 30, 30);
    const moved = xs.filter((x) => Math.abs(x) > 1);
    return [0, 2, 4, 6].every((k) => xs[k] === 0) && moved.length === 4 && moved.filter((x) => x < 0).length === 2 && moved.every((x) => Math.abs(Math.abs(x) - Math.sqrt(8.8 * 8.8 - 36)) < 1e-6);
  });
})());
ok('isolated points stay on the centre line when their group has a packed cluster, and the cluster is centred on the column', (() => {
  // Ctrl's seven values near 10 cannot share a spot; 12 and 14 are far from them.
  const cx = centreOf(bareDot, 0), ctrl = barePts.filter((p) => p.g === 0);
  const cluster = ctrl.filter((p) => crowded[0].values[p.i] < 11).map((p) => p.x - cx);
  return cluster.length === 7 && cluster.filter((x) => Math.abs(x) > 3).length >= 6 && Math.abs(Math.min(...cluster) + Math.max(...cluster)) < 0.02 &&
    ctrl.filter((p) => crowded[0].values[p.i] > 11).every((p) => Math.abs(p.x - cx) < 0.01);
})());
ok('two near-equal values sit side by side, the same distance either side of the centre', (() => {
  const svg = Charts.barChart([{ name: 'A', values: [1, 3, 5.55, 5.6] }, { name: 'B', values: [2, 4, 6] }], { showPoints: true, errorType: 'none' });
  const cx = centreOf(svg, 0), a = pointsOf(svg).filter((p) => p.g === 0);
  const pair = a.filter((p) => p.i >= 2).map((p) => p.x - cx).sort((u, v) => u - v);
  return a.filter((p) => p.i < 2).every((p) => Math.abs(p.x - cx) < 0.01) && pair[0] < -3 && Math.abs(pair[0] + pair[1]) < 0.02 &&
    pointsOf(svg).filter((p) => p.g === 1).every((p) => Math.abs(p.x - centreOf(svg, 1)) < 0.01);
})());
ok('markers that only come close stay stacked on the centre; markers that would overlap move apart by the full gap, never a fraction of a pixel', (() => {
  // radius 4: markers touch at 8 px apart in height, and the layout keeps 0.8 px between neighbours
  const at = (dy) => Charts.swarmOffsets([{ y: 100, pref: 3, r: 4 }, { y: 100 + dy, pref: 3, r: 4 }], 30, 30);
  const close = at(8.5), touching = at(8), overlap = at(7.5);
  return close.every((x) => x === 0) && touching.every((x) => x === 0) && overlap[0] === 0 && Math.abs(Math.abs(overlap[1]) - Math.sqrt(8.8 * 8.8 - 7.5 * 7.5)) < 1e-6;
})());
ok('a row of equal values is centred on its column, for an even and an odd count', [4, 5].every((n) => {
  const xs = Charts.swarmOffsets(Array.from({ length: n }, (_, k) => ({ y: 100, pref: k % 2 ? 3 : -3, r: 4 })), 30, 30).sort((a, b) => a - b);
  return xs.every((x, k) => k === 0 || Math.abs(x - xs[k - 1] - 8.8) < 1e-6) && Math.abs(xs[0] + xs[n - 1]) < 1e-6;
}));
ok('point layout is deterministic between renders', JSON.stringify(pointsOf(Charts.dotPlot(crowded, {}))) === JSON.stringify(dotPts));
ok('wide symbols (diamonds) also keep clear of each other', (() => {
  const pts = pointsOf(Charts.dotPlot(crowded, { markers: ['diamond', 'diamond', 'diamond'] }));
  return closestPair(pts) >= 2 * 3.6 * 1.4;
})());
ok('swarmOffsets packs exact ties side by side within the allowed width', (() => {
  const xs = Charts.swarmOffsets([0, 1, 2, 3, 4].map(() => ({ y: 100, pref: 0, r: 4 })), 30, 30).sort((a, b) => a - b);
  return xs.every((x, k) => k === 0 || x - xs[k - 1] >= 8.8 - 1e-9) && xs[0] >= -30 && xs[xs.length - 1] <= 30;
})());
ok('a very dense column stays finite, inside its slot and fast', (() => {
  // far too many ties to keep apart: markers may overlap each other
  const dense = [{ name: 'Dense', values: Array.from({ length: 1200 }, (_, k) => 50 + (k % 5) * 0.001) }, { name: 'Other', values: [1, 2, 3] }];
  const t0 = Date.now();
  const svg = Charts.dotPlot(dense, {}), pts = pointsOf(svg);
  return Date.now() - t0 < 2000 && pts.length === 1203 && pts.every((p) => isFinite(p.x)) && insideSlots(svg, pts);
})());
ok('box plot spreads tied outliers instead of stacking them', (() => {
  const svg = Charts.boxPlot([{ name: 'A', values: [10, 11, 12, 11, 10, 12, 11, 10, 11, 12, 11, 10, 40, 40, 40] }], {});
  const cx = Array.from(svg.matchAll(/class="box-outlier" cx="([-\d.]+)"/g), (m) => +m[1]).sort((a, b) => a - b);
  return cx.length === 3 && cx[1] - cx[0] >= 7.2 && cx[2] - cx[1] >= 7.2;
})());

// The error bar is drawn after its column's points, so it reads over the points on it
// (bar charts once faded such points, then moved them aside; now they stay on the centre).
const plotOf = (svg) => svg.match(/<g clip-path="url\(#pc_\d+\)">([\s\S]*?)<\/g>/)[1];
// For each group: is its last point drawn before its first error-bar stroke?
function whiskerOverPoints(svg, groups) {
  const plot = plotOf(svg), strokes = Array.from(plot.matchAll(/<line [^>]*stroke="#1c2733" stroke-width="1\.3"\/>/g), (m) => m.index), per = strokes.length / groups;
  return Number.isInteger(per) && per >= 2 && Array.from({ length: groups }, (_, g) => { const last = plot.lastIndexOf(`data-pg="${g}"`); return last >= 0 && last < strokes[g * per]; }).every(Boolean);
}
ok('bar chart: each error bar is drawn over its column\'s points', whiskersOf(barSvg).length === 12 && whiskerOverPoints(barSvg, 3));
ok('bar chart points stay fully opaque (none faded behind the error bar)', !/\sopacity="/.test(barSvg));
ok('dot plot: each error bar is drawn over its column\'s points', whiskersOf(dotSvg).length === 9 && whiskerOverPoints(dotSvg, 3));
ok('for every error type and for wide symbols, points keep clear of each other and inside their slots', ['sd', 'sem', 'ci95'].every((errorType) => {
  const markers = ['diamond', 'cross', 'square'];
  const bar = Charts.barChart(crowded, { showPoints: true, errorType, markers }), dot = Charts.dotPlot(crowded, { errorType, markers });
  return [[bar, 3.1], [dot, 3.6]].every(([svg, r]) => { const pts = pointsOf(svg); return pts.length === 24 && insideSlots(svg, pts) && closestPair(pts) >= 2 * r; });
}));
ok('an error bar on one side or on both leaves every point on the centre line', (() => {
  // values a marker or more apart, several of them on the whisker (mean 20.2 ± SD 6.3)
  const g = [{ name: 'A', values: [15, 26, 10, 30, 24, 16, 12, 28, 20, 22, 18, 21] }];
  return [{ errorBothSides: false }, {}].every((o, k) => {
    const svg = Charts.barChart(g, Object.assign({ showPoints: true, errorType: 'sd' }, o)), s = slotsOf(svg)[0], pts = pointsOf(svg);
    return whiskersOf(svg).length === (k ? 4 : 2) && pts.length === 12 && pts.every((p) => Math.abs(p.x - (s.left + s.width / 2)) < 0.01);
  });
})());
ok('with many narrow columns, points stay inside their slot and each error bar is drawn over them', (() => {
  const many = Array.from({ length: 30 }, (_, k) => ({ name: 'G' + k, values: [10, 10.2, 9.8, 10.1, 9.9, 10.05] }));
  const svg = Charts.barChart(many, { showPoints: true }), pts = pointsOf(svg);
  return pts.length === 180 && pts.every((p) => isFinite(p.x)) && insideSlots(svg, pts) && whiskerOverPoints(svg, 30);
})());
ok('error bars that run below a log axis leave point placement finite', (() => {
  const groups = [{ name: 'A', values: [1, 2, 30, 4, 5, 0.5] }, { name: 'B', values: [10, 12, 11] }];
  const opts = { errorType: 'sd', yAxis: { log: true } };
  return [Charts.barChart(groups, Object.assign({ showPoints: true }, opts)), Charts.dotPlot(groups, opts)].every((svg) => {
    const pts = pointsOf(svg);
    return pts.length === 9 && pts.every((p) => isFinite(p.x) && isFinite(p.y)) && insideSlots(svg, pts);
  });
})());

// Column charts size their plot to the categories so a few bars are not left with
// gaps several times wider than the bars (publication layout).
const viewWidth = (svg) => +svg.match(/viewBox="0 0 ([\d.]+) /)[1];
const barRects = (svg) => Array.from(svg.matchAll(/<rect x="([-\d.]+)" y="[-\d.]+" width="([\d.]+)"[^>]*rx="1\.5"/g), (m) => ({ x: +m[1], w: +m[2] }));
const gapsOf = (bars) => bars.slice(1).map((b, k) => b.x - (bars[k].x + bars[k].w));
const sameMarkup = (a, b) => a.replace(/pc_\d+/g, 'pc') === b.replace(/pc_\d+/g, 'pc');
const two = [{ name: 'Control', values: [10, 12, 11, 13, 9] }, { name: 'Treated', values: [18, 20, 17, 21, 19] }];
const three = [{ name: 'Vehicle', values: [10, 12, 11] }, { name: 'Low dose', values: [14, 15, 13] }, { name: 'High dose', values: [20, 22, 19] }];
ok('a two-bar figure keeps its bars close: each gap is narrower than a bar', (() => {
  const bars = barRects(Charts.barChart(two, {}));
  return bars.length === 2 && bars[0].w >= 50 && gapsOf(bars).every((g) => g > 20 && g < bars[0].w);
})());
ok('compact figures are narrower than the full-width default, not stretched bars', [two, three].every((groups) => {
  const svg = Charts.barChart(groups, {});
  return viewWidth(svg) < 400 && barRects(svg).every((b) => b.w <= 58);
}));
// two-digit tick numbers put the axis 51 from the left edge, so each slot is (580 - 51 - 24) / 2
ok('turning compact spacing off restores the full-width layout exactly', (() => {
  const bars = barRects(Charts.barChart(two, { compactSpacing: false }));
  return viewWidth(Charts.barChart(two, { compactSpacing: false })) === 580 && bars[0].x === 148.25 && bars[1].x === 400.75 && bars[0].w === 58;
})());
// The y-axis title keeps one gap from the tick numbers, whatever their width: the
// distance from title to axis grows by the same amount for every extra digit.
const yAxisGap = (svg) => {
  const x0 = +svg.match(/<line x1="([\d.]+)" y1="[\d.]+" x2="\1" /)[1];
  const title = svg.match(/<text transform="translate\(([\d.]+),[\d.]+\) rotate\(-90\)"/);
  const ticks = Array.from(svg.matchAll(/<text x="([\d.]+)" y="[-\d.]+" text-anchor="end" font-size="[\d.]+" fill="#5b6b7b">([^<]*)</g)).filter((m) => +m[1] === x0 - 9).map((m) => m[2]);
  return { x0, titleX: +title[1], ticks, digits: Math.max(...ticks.map((t) => t.length)), plain: ticks.length > 1 && ticks.every((t) => /^\d+$/.test(t)) };
};
const scaled = (k) => [{ name: 'Control', values: [2, 3, 4, 5].map((v) => v * k) }, { name: 'Treated', values: [5, 6, 7, 8].map((v) => v * k) }];
const yGapCharts = (k, extra) => {
  const g = scaled(k), cells = [[g[0].values, g[1].values], [g[1].values, g[0].values]], o = Object.assign({}, extra);
  return { bar: Charts.barChart(g, o), dot: Charts.dotPlot(g, o), box: Charts.boxPlot(g, o), paired: Charts.pairedPlot(g[0].values, g[1].values, o),
    xy: Charts.xyPlot([1, 2, 3, 4], g[1].values, o), grouped: Charts.groupedBar(cells, ['Day 0', 'Day 7'], ['WT', 'KO'], o), line: Charts.groupedLine(cells, ['Day 0', 'Day 7'], ['WT', 'KO'], o) };
};
ok('the y-axis title sits the same gap from the tick numbers in every chart, for 1-, 2- and 3-digit numbers', [{}, { compactSpacing: false }, { legendPosition: 'left' }, { fontStyle: { labelSize: 16 } }].every((extra) => {
  const perDigit = [];
  [1, 10, 100].forEach((k, i) => Object.values(yGapCharts(k, extra)).forEach((svg) => {
    const a = yAxisGap(svg);
    assert.ok(a.plain && a.digits === i + 1, 'fixture: whole-number ticks of ' + (i + 1) + ' digits, got ' + a.ticks.join(' '));
    perDigit.push((a.x0 - a.titleX - 19) / a.digits);
  }));
  return perDigit.every((c) => c > 4 && Math.abs(c - perDigit[0]) < 0.011);
}));
ok('short tick numbers bring the axis toward the title; the title stays at the left edge', (() => {
  const one = yAxisGap(Charts.barChart(scaled(1), {})), three3 = yAxisGap(Charts.barChart(scaled(100), {}));
  return one.x0 < three3.x0 && three3.x0 < 70 && [one, three3].every((a) => a.titleX >= 18 && a.titleX < 19);
})());
ok('the survival y-axis title keeps the same gap for probabilities and percentages', (() => {
  const curves = [{ name: 'A', n0: 3, steps: [{ time: 1, S: 0.66, d: 1 }, { time: 2, S: 0.33, d: 1 }], censorTimes: [] }];
  const gapOf = (o) => { const a = yAxisGap(Charts.survivalPlot(curves, o)); return a.x0 - 9 - a.titleX - Math.max(...a.ticks.map((t) => t.replace('.', '').length * 0.57 + (t.includes('.') ? 0.25 : 0))) * 11.5; };
  return [{}, { percent: true }, { atRisk: true }].every((o) => Math.abs(gapOf(o) - 10) < 0.011);
})());
ok('a legend at the left ends clear of the y-axis title', ['WT', 'Wild type littermates'].every((name) => {
  const svg = Charts.groupedBar([[[1, 2, 3], [2, 3, 4]]], ['Day 0'], [name, 'KO'], { legendPosition: 'left' });
  const a = yAxisGap(svg), legendX = +svg.match(/class="chart-legend"[^>]*><rect x="([\d.]+)"/)[1];
  return legendX + 18 + name.length * 0.48 * 11.5 <= a.titleX - 10;   // about 0.48 em per character; the title's letters reach 10 left of its baseline
}));
ok('an explicit figure width keeps the full-width layout', viewWidth(Charts.barChart(two, { width: 640 })) === 640 && gapsOf(barRects(Charts.barChart(two, { width: 640 })))[0] > 200);
ok('charts with many categories are unchanged by compact spacing', (() => {
  const eight = 'ABCDEFGH'.split('').map((name, i) => ({ name, values: [i + 2, i + 3, i + 4] }));
  return sameMarkup(Charts.barChart(eight, {}), Charts.barChart(eight, { compactSpacing: false })) &&
    sameMarkup(Charts.dotPlot(eight, {}), Charts.dotPlot(eight, { compactSpacing: false })) &&
    sameMarkup(Charts.boxPlot(eight, {}), Charts.boxPlot(eight, { compactSpacing: false }));
})());
ok('dot and box plots use the same compact slots', [Charts.dotPlot(three, {}), Charts.boxPlot(three, {})].every((svg) => {
  const slots = slotsOf(svg);
  return viewWidth(svg) < 400 && slots.length === 3 && slots.every((s) => Math.abs(s.width - slots[0].width) < 1e-9 && s.width <= 100);
}));
ok('the bar-width slider still sets bars as a fraction of the (compact) slot', (() => {
  const svg = Charts.barChart(two, { barWidth: 0.9 }), slot = slotsOf(svg)[0].width;
  return Math.abs(barRects(svg)[0].w - 0.9 * slot) < 1e-6;
})());
ok('long category names widen the slots instead of colliding', (() => {
  const named = [{ name: 'Vehicle control (DMSO)', values: [10, 12, 11] }, { name: 'Compound 7b at 10 µM', values: [15, 16, 14] }];
  return slotsOf(Charts.barChart(named, {}))[0].width > slotsOf(Charts.barChart(two, {}))[0].width + 40;
})());
ok('a long title widens the figure but keeps the columns together under it', (() => {
  const plain = Charts.barChart(two, {}), titled = Charts.barChart(two, { title: 'Interleukin-6 secretion after 24 h of compound exposure' });
  const ys = (svg) => +svg.match(/translate\(([\d.]+),[\d.]+\) rotate\(-90\)/)[1];
  return viewWidth(titled) > viewWidth(plain) + 100 && Math.abs(gapsOf(barRects(titled))[0] - gapsOf(barRects(plain))[0]) < 1e-9 &&
    Math.abs((ys(titled) - ys(plain)) - (barRects(titled)[0].x - barRects(plain)[0].x)) < 1e-9;   // y-axis title moves with the plot
})());
ok('a dense point column gets the room it needs to stay clear in a compact figure', (() => {
  // 24 values in three near-equal heights: the slot widens until the rows fit side by side
  const tied = [{ name: 'Tied', values: Array.from({ length: 24 }, (_, k) => 50 + (k % 3) * 0.01) }, { name: 'Other', values: [10, 20, 30, 40] }];
  return [Charts.barChart(tied, { showPoints: true }), Charts.dotPlot(tied, {})].every((svg, k) => {
    const pts = pointsOf(svg), r = k ? 3.6 : 3.1;
    return pts.length === 28 && closestPair(pts) >= 2 * r && insideSlots(svg, pts) && viewWidth(svg) < 580;
  });
})());
ok('grouped bar clusters sit close together, and turning compact spacing off restores them', (() => {
  const svg = Charts.groupedBar(cells.slice(0, 2), rows.slice(0, 2), cols, {}), bars = barRects(svg);
  const legacy = barRects(Charts.groupedBar(cells.slice(0, 2), rows.slice(0, 2), cols, { compactSpacing: false }));
  const clusterGap = bars[2].x - (bars[1].x + bars[1].w), legacyGap = legacy[2].x - (legacy[1].x + legacy[1].w);
  return viewWidth(svg) < 580 && clusterGap < 45 && clusterGap > 20 && legacyGap > 80;
})());

// Every drawn data point carries its hover read-out (a title and [label, value] rows
// as JSON in data-pt), stamped after its centre so the hit-test attributes stay put.
const unescAttr = (s) => s.replace(/&quot;|&lt;|&gt;|&amp;/g, (e) => ({ '&quot;': '"', '&lt;': '<', '&gt;': '>', '&amp;': '&' }[e]));
function tipsOf(svg) {
  return Array.from(svg.matchAll(/(?:data-pg="(\d+)" data-pi="(\d+)" )?data-px="([^"]+)" data-py="([^"]+)" data-pt="([^"]*)"/g),
    (m) => Object.assign({ g: m[1] == null ? null : +m[1], i: m[2] == null ? null : +m[2], x: +m[3], y: +m[4] }, JSON.parse(unescAttr(m[5]))));
}
ok('bar and dot points show their group and exact value on hover', [barSvg, dotSvg].every((svg) => {
  const tips = tipsOf(svg);
  return tips.length === pointsOf(svg).length && tips.length === 24 &&
    tips.every((p) => p.t === crowded[p.g].name && p.r.length === 1 && p.r[0][0] === 'Value' && p.r[0][1] === String(crowded[p.g].values[p.i]));
}));
ok('bar charts keep their per-bar stats tooltip, with or without points', (() => {
  const plain = Charts.barChart(crowded, {}), stats = (svg) => (svg.match(/class="cat-hit" data-i="\d+" data-tip="1" data-name="[^"]+" data-n="\d+" data-mean=/g) || []).length;
  return tipsOf(plain).length === 0 && stats(plain) === 3 && stats(barSvg) === 3;
})());
ok('point values print as entered, without binary float noise', (() => {
  const tips = tipsOf(Charts.dotPlot([{ name: 'A', values: [0.1 + 0.2, 1.005, -2.5e-7, 123456789] }], {}));
  return JSON.stringify(tips.map((p) => p.r[0][1])) === JSON.stringify(['0.3', '1.005', '-2.5e-7', '123456789']);
})());
ok('point read-outs survive quotes and markup in group names', (() => {
  const name = 'A "quoted" <b>&amp;</b> group';
  const tips = tipsOf(Charts.barChart([{ name, values: [1, 2, 3] }], { showPoints: true }));
  return tips.length === 3 && tips.every((p) => p.t === name);
})());
ok('XY points show their X and Y values under the axis names', (() => {
  const tips = tipsOf(Charts.xyPlot([1, 2.5, 4], [10, 20, 35], { xLabel: 'Dose (mg)', yLabel: 'Response' }));
  const plain = tipsOf(Charts.xyPlot([1, 2], [3, 4], {}));
  return tips.length === 3 && tips[1].t === 'Point 2' && JSON.stringify(tips[1].r) === JSON.stringify([['Dose (mg)', '2.5'], ['Response', '20']]) &&
    JSON.stringify(plain[0].r) === JSON.stringify([['X', '1'], ['Y', '3']]);
})());
ok('line-plot points show the mean, its error and n for their cell', (() => {
  const tips = tipsOf(line), first = tips.find((p) => p.g === 0 && p.i === 0);
  const sd = tipsOf(Charts.groupedLine(cells, rows, cols, { errorType: 'sd' })).find((p) => p.g === 1 && p.i === 2);
  const none = tipsOf(Charts.groupedLine(cells, rows, cols, { errorType: 'none' }))[0];
  const single = tipsOf(Charts.groupedLine([[[4.25]]], ['Day 0'], ['WT'], {}))[0];
  return tips.length === 6 && first.t === 'WT · Day 0' && JSON.stringify(first.r) === JSON.stringify([['Mean', '2'], ['± SEM', '0.5774'], ['n', '3']]) &&
    sd.t === 'Mutant · Day 14' && JSON.stringify(sd.r) === JSON.stringify([['Mean', '9'], ['± SD', '1'], ['n', '3']]) &&
    JSON.stringify(none.r) === JSON.stringify([['Mean', '2'], ['n', '3']]) && JSON.stringify(single.r) === JSON.stringify([['Value', '4.25']]);
})());
ok('before–after points show the whole pair and its change', (() => {
  const tips = tipsOf(Charts.pairedPlot(['5', '', '8.2'], ['7.1', '3', '6'], { labelA: 'Pre', labelB: 'Post' }));
  const row = (p) => JSON.stringify([p.t, p.r]);
  return tips.length === 4 && row(tips[0]) === row(tips[1]) && row(tips[2]) === row(tips[3]) &&
    row(tips[0]) === JSON.stringify(['Pair 1', [['Pre', '5'], ['Post', '7.1'], ['Change', '+2.1']]]) &&
    row(tips[2]) === JSON.stringify(['Pair 2', [['Pre', '8.2'], ['Post', '6'], ['Change', '-2.2']]]);
})());
ok('box-plot outliers show their value; the box itself has none', (() => {
  const svg = Charts.boxPlot([{ name: 'A', values: [10, 11, 12, 11, 10, 12, 11, 10, 11, 12, 11, 10, 40, 40, 40] }], {});
  const tips = tipsOf(svg), cx = Array.from(svg.matchAll(/class="box-outlier" cx="([-\d.]+)"/g), (m) => +m[1]);
  return tips.length === 3 && tips.every((p, k) => p.t === 'A' && JSON.stringify(p.r) === JSON.stringify([['Outlier', '40']]) && Math.abs(p.x - cx[k]) < 0.01);
})());

// Bar transparency and point colours. Bars are the rounded rects (rx="1.5"); the
// figure's "Bar transparency" slider stores opts.barOpacity (1 = solid).
const barFills = (svg) => Array.from(svg.matchAll(/<rect [^>]*fill="(#[0-9a-fA-F]{6})" fill-opacity="([\d.]+)"[^>]*rx="1\.5"\/>/g), (m) => ({ fill: m[1], opacity: +m[2] }));
const pointFills = (svg) => Array.from(svg.matchAll(/<circle [^>]*fill="(#[0-9a-fA-F]{6})" fill-opacity="([\d.]+)" stroke="(#[0-9a-fA-F]{6})"[^>]*data-pt=/g), (m) => ({ fill: m[1], opacity: +m[2], stroke: m[3] }));
const twoColors = ['#137DE0', '#C31418'];
ok('bars keep their default opacity until a transparency is chosen', (() => {
  const plain = barFills(Charts.barChart(crowded, {})), withPts = barFills(barSvg), grp = barFills(grouped);
  return plain.length === 3 && plain.every((b) => b.opacity === 0.82) && withPts.every((b) => b.opacity === 0.5) && grp.length === 6 && grp.every((b) => b.opacity === 0.82);
})());
ok('bar transparency sets the fill opacity of every bar (column and grouped)', (() => {
  const col = barFills(Charts.barChart(crowded, { showPoints: true, barOpacity: 0.3 }));
  const grp = barFills(Charts.groupedBar(cells, rows, cols, { barOpacity: 0.3 }));
  const clear = barFills(Charts.barChart(crowded, { barOpacity: 0 })), solid = barFills(Charts.barChart(crowded, { showPoints: true, barOpacity: 1 }));
  return col.length === 3 && col.every((b) => b.opacity === 0.3) && grp.length === 6 && grp.every((b) => b.opacity === 0.3) &&
    clear.every((b) => b.opacity === 0) && solid.every((b) => b.opacity === 1);
})());
ok('an out-of-range or blank bar transparency cannot break the figure', (() =>
  barFills(Charts.barChart(crowded, { barOpacity: 7 })).every((b) => b.opacity === 1) && barFills(Charts.barChart(crowded, { barOpacity: -2 })).every((b) => b.opacity === 0) &&
  barFills(Charts.barChart(crowded, { barOpacity: '' })).every((b) => b.opacity === 0.82) && barFills(Charts.barChart(crowded, { barOpacity: 'x' })).every((b) => b.opacity === 0.82))());
ok('the grouped legend swatches follow the bar transparency', (() => {
  const sw = (svg) => Array.from(svg.match(/<g class="chart-legend"[\s\S]*?<\/g>/)[0].matchAll(/fill-opacity="([\d.]+)"/g), (m) => +m[1]);
  return sw(grouped).every((o) => o === 0.82) && sw(Charts.groupedBar(cells, rows, cols, { barOpacity: 0.25 })).every((o) => o === 0.25) &&
    sw(Charts.groupedLine(cells, rows, cols, { barOpacity: 0.25, showPoints: false })).every((o) => o === 0.82);
})());
ok('bar chart points default to the colour of their own bar, fully opaque', (() => {
  const svg = Charts.barChart(crowded.slice(0, 2), { showPoints: true, colors: twoColors }), pts = pointsOf(svg), fills = pointFills(svg);
  return fills.length === pts.length && fills.every((p, k) => p.fill === twoColors[pts[k].g] && p.stroke === p.fill && p.opacity === 1);
})());
ok('a custom point colour overrides the bar colour for every point, not the bars', (() => {
  const svg = Charts.barChart(crowded.slice(0, 2), { showPoints: true, colors: twoColors, pointColor: '#8809B5' });
  return pointFills(svg).length === 17 && pointFills(svg).every((p) => p.fill === '#8809B5') && barFills(svg).map((b) => b.fill).join() === twoColors.join();
})());
ok('grouped bars can show every replicate, coloured like its bar and inside it', (() => {
  const none = tipsOf(grouped);
  const svg = Charts.groupedBar(cells, rows, cols, { showPoints: true, colors: twoColors }), tips = tipsOf(svg), fills = pointFills(svg);
  const bars = Array.from(svg.matchAll(/<rect x="([-\d.]+)" y="[-\d.]+" width="([\d.]+)"[^>]*rx="1\.5"\/>/g), (m) => ({ l: +m[1], r: +m[1] + +m[2] }));
  // bars are drawn row by row, series within row; each holds its 3 replicates in order
  return none.length === 0 && tips.length === 18 && bars.length === 6 && barFills(svg).every((b) => b.opacity === 0.5) &&
    tips.every((p, k) => { const bar = Math.floor(k / 3), i = Math.floor(bar / 2), j = bar % 2;
      return p.t === `${cols[j]} · ${rows[i]}` && JSON.stringify(p.r) === JSON.stringify([['Value', String(cells[i][j][k % 3])]]) &&
        fills[k].fill === twoColors[j] && p.x > bars[bar].l && p.x < bars[bar].r; });
})());
ok('grouped bar points widen the axis and lift significance brackets clear of them', (() => {
  const tall = [[[1, 2, 30], [2, 3, 4]], [[3, 4, 5], [5, 6, 7]]], sig = [{ ca: 0, ja: 0, cb: 0, jb: 1, p: 0.01, on: true }];
  const svg = Charts.groupedBar(tall, ['A', 'B'], cols, { showPoints: true, sig }), top = Math.min(...tipsOf(svg).map((p) => p.y));
  const bracketY = +svg.match(/class="sig-annotation" d="M[-\d.]+ ([-\d.]+)/)[1];
  return tipsOf(svg).length === 12 && !/outside axis range/.test(svg) && bracketY < top - 2.8;
})());

// The key beside a grouped chart shows each series the way the figure draws it.
const legendOf = (svg) => svg.match(/<g class="chart-legend"[\s\S]*?<\/g>/)[0];
const legendSymbols = (svg) => Array.from(legendOf(svg).matchAll(/<(\w+) [^>]*?(?:fill|stroke)="(#[0-9a-fA-F]{6})"[^>]*class="legend-symbol" data-shape="(\w+)"/g), (m) => ({ tag: m[1], color: m[2], shape: m[3] }));
ok('grouped bars without points keep square bar swatches in the legend', legendSymbols(grouped).length === 0 && (legendOf(grouped).match(/<rect /g) || []).length === 2);
ok('grouped bars with points show each series symbol in the legend, in the point colour', (() => {
  const svg = Charts.groupedBar(cells, rows, cols, { showPoints: true, colors: twoColors, markers: [null, 'triangle'] }), sym = legendSymbols(svg);
  const drawn = Array.from(svg.matchAll(/<(\w+) [^>]*class="bar-point"/g), (m) => m[1]);
  const custom = legendSymbols(Charts.groupedBar(cells, rows, cols, { showPoints: true, colors: twoColors, pointColor: '#8809B5' }));
  return !/<rect /.test(legendOf(svg)) && JSON.stringify(sym) === JSON.stringify([{ tag: 'circle', color: twoColors[0], shape: 'circle' }, { tag: 'polygon', color: twoColors[1], shape: 'triangle' }]) &&
    drawn.length === 18 && drawn.every((tag, k) => tag === (Math.floor(k / 3) % 2 ? 'polygon' : 'circle')) && custom.every((q) => q.color === '#8809B5');
})());
ok('line charts show each series symbol in the legend (bar swatches when markers are hidden)', (() => {
  const sym = legendSymbols(Charts.groupedLine(cells, rows, cols, { colors: twoColors, markers: ['square', 'cross'] }));
  const hidden = Charts.groupedLine(cells, rows, cols, { showPoints: false });
  return JSON.stringify(sym) === JSON.stringify([{ tag: 'rect', color: twoColors[0], shape: 'square' }, { tag: 'path', color: twoColors[1], shape: 'cross' }]) &&
    legendSymbols(hidden).length === 0 && (legendOf(hidden).match(/<rect /g) || []).length === 2;
})());

console.log(`\n${pass} UI/data checks passed`);
