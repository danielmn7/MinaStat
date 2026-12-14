// Data points on the error bar or beside it: graph opts.pointsBesideErrorBar (project version 21).
// By default every point sits on the centre line of its column, on the error bar (as Prism draws
// them), and the bar is drawn over the points. The graph carries true (beside the bar) or nothing
// (on it). Bar-with-points, column scatter and grouped-bar graphs.
// Run: node tests/points-error-bar.check.js
const Charts = require('../js/charts.js');
const Migrations = require('../js/project-migrations.js');

let pass = 0, fail = 0;
function ok(name, condition) { if (condition) { console.log('PASS', name); pass++; } else { console.log('FAIL', name); fail++; } }
const attempt = (fn) => { try { return fn(); } catch (e) { return undefined; } };

// ---- reading a drawn graph ----
const attr = (s, k) => { const m = s.match(new RegExp(`\\s${k}="([^"]*)"`)); return m ? m[1] : null; };
// Every drawn point: centre (the app's hit-test position) and radius with half its outline.
const points = (svg) => Array.from(svg.matchAll(/<(?:circle|path|rect|polygon)\b([^>]*\sdata-px="[^>]*)\/>/g), (m) => ({ x: +attr(m[1], 'data-px'), y: +attr(m[1], 'data-py'),
  r: (+attr(m[1], 'r') || 0) + (+attr(m[1], 'stroke-width') || 0) / 2 }));
const plotOf = (svg) => svg.match(/<g clip-path="url\(#pc_\d+\)">([\s\S]*?)<\/g>/)[1];
// Error-bar strokes (stems and caps) inside the plot; `width` is their stroke width as drawn.
const whiskers = (svg, width) => Array.from(plotOf(svg).matchAll(/<line x1="([-\d.e]+)" y1="([-\d.e]+)" x2="([-\d.e]+)" y2="([-\d.e]+)" stroke="#1c2733" stroke-width="([\d.]+)"\/>/g),
  (m) => ({ x1: +m[1], y1: +m[2], x2: +m[3], y2: +m[4], w: +m[5] })).filter((s) => s.w === width);
function distance(p, s) {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1, len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - s.x1) * dx + (p.y - s.y1) * dy) / len)) : 0;
  return Math.hypot(p.x - (s.x1 + t * dx), p.y - (s.y1 + t * dy));
}
// Clear space between a marker's edge and the nearest error-bar stroke's edge (negative = the marker is on it).
const gapToBar = (svg, width) => { const bars = whiskers(svg, width); return Math.min(...points(svg).map((p) => Math.min(...bars.map((s) => distance(p, s) - p.r - s.w / 2)))); };
// Column centres from the vertical error-bar stems; how many points sit on one.
const stems = (svg, width) => Array.from(new Set(whiskers(svg, width).filter((s) => s.x1 === s.x2).map((s) => s.x1)));
const onCentre = (svg, width) => { const xs = stems(svg, width); return points(svg).filter((p) => xs.some((x) => Math.abs(p.x - x) < 0.01)).length; };
const ys = (svg) => JSON.stringify(points(svg).map((p) => p.y));
const same = (s) => s.replace(/pc_\d+/g, 'pc');

// Values a marker or more apart in height, most of them inside mean ± SD: by default all sit on the bar.
const groups = [{ name: 'Control', values: [15, 26, 10, 30, 24, 12, 28, 20, 18, 22] }, { name: 'Treated', values: [35, 46, 30, 50, 44, 32, 48, 40, 38, 42] }];
const cells = [[[10, 20, 30, 40], [15, 25, 35, 45]], [[12, 22, 32, 42], [18, 28, 38, 48]]];
const rowNames = ['Day 0', 'Day 7'], colNames = ['Wild type', 'Knockout'];
const draw = {
  bar: (o) => Charts.fromSpec({ chartType: 'bar', groups, opts: Object.assign({ showPoints: true, errorType: 'sd' }, o) }),
  dot: (o) => Charts.fromSpec({ chartType: 'dot', groups, opts: Object.assign({ errorType: 'sd' }, o) }),
  grouped: (o) => Charts.fromSpec({ chartType: 'grouped', cells, rowNames, colNames, opts: Object.assign({ showPoints: true }, o) }),
};
const strokeOf = { bar: 1.3, dot: 1.3, grouped: 1.2 }, count = { bar: 20, dot: 20, grouped: 16 };
(async () => {
  // ---- drawing ----
  ok('Charts lists the chart types that draw points over an error bar', JSON.stringify(Charts.ERRBAR_POINT_CHARTS) === '["bar","dot","grouped"]');
  Object.keys(draw).forEach((type) => {
    const on = draw[type]({}), beside = draw[type]({ pointsBesideErrorBar: true }), w = strokeOf[type];
    ok(`${type}: by default every point sits on the centre line of its column, on the error bar`,
      points(on).length === count[type] && onCentre(on, w) === count[type] && gapToBar(on, w) < -1);
    ok(`${type}: with points beside the error bar, no marker touches the bar (1.5 units clear) and the points on it have moved off the centre line`,
      points(beside).length === count[type] && gapToBar(beside, w) >= 1.5 - 0.02 && onCentre(beside, w) < count[type] - 4);
    ok(`${type}: moving points beside the bar changes no point's height and no error bar`, ys(beside) === ys(on) && JSON.stringify(whiskers(beside, w).map((s) => [s.y1, s.y2])) === JSON.stringify(whiskers(on, w).map((s) => [s.y1, s.y2])));
    ok(`${type}: points beside the bar are shared between its two sides`, (() => {
      const xs = stems(beside, w), off = points(beside).map((p) => p.x - xs.reduce((a, x) => (Math.abs(p.x - x) < Math.abs(p.x - a) ? x : a), xs[0])).filter((d) => Math.abs(d) > 1);
      const left = off.filter((d) => d < 0).length;
      return off.length >= 6 && left >= off.length / 2 - 2 && left <= off.length / 2 + 2;
    })());
    ok(`${type}: false, or nothing, draws exactly the default`, same(draw[type]({ pointsBesideErrorBar: false })) === same(on) && same(draw[type]({ pointsBesideErrorBar: 'true' })) === same(on));
  });
  ok('a bar graph without points, a graph without error bars and a box plot are drawn the same with the option on', (() => {
    const noPts = (o) => Charts.fromSpec({ chartType: 'bar', groups, opts: Object.assign({ errorType: 'sd' }, o) });
    const noErr = (o) => Charts.fromSpec({ chartType: 'dot', groups, opts: Object.assign({ errorType: 'none' }, o) });
    const box = (o) => Charts.fromSpec({ chartType: 'box', groups, opts: Object.assign({}, o) });
    return [noPts, noErr, box].every((b) => same(b({ pointsBesideErrorBar: true })) === same(b({})));
  })());
  ok('a one-sided error bar keeps points off the half that is drawn only', (() => {
    const svg = draw.bar({ pointsBesideErrorBar: true, errorBothSides: false }), x = stems(svg, 1.3)[0], pts = points(svg).slice(0, 10);
    const stem = whiskers(svg, 1.3).find((s) => s.x1 === s.x2 && s.x1 === x), top = Math.min(stem.y1, stem.y2), foot = Math.max(stem.y1, stem.y2);
    const below = pts.filter((p) => p.y - p.r > foot + 2), along = pts.filter((p) => p.y > top + 12 && p.y < foot - 2);
    return gapToBar(svg, 1.3) >= 1.5 - 0.02 && below.length >= 2 && below.every((p) => Math.abs(p.x - x) < 0.01) && along.length >= 2 && along.every((p) => Math.abs(p.x - x) > 3);
  })());
  ok('beside the bar, comparison brackets stay where they are (above the points they span)', (() => {
    const sig = [{ i: 0, j: 1, p: 0.0123, on: true }], feet = (svg) => svg.match(/<path d="M[-\d.]+ ([-\d.]+) L[^"]*"[^>]*data-sig="0"/)[1];
    return feet(draw.bar({ sig })) === feet(draw.bar({ sig, pointsBesideErrorBar: true })) && feet(draw.dot({ sig })) === feet(draw.dot({ sig, pointsBesideErrorBar: true }));
  })());

  // A graph linked to an analysis is rebuilt from its data when the table changes; only the settings named in
  // this list in js/app.js are carried over, so a look setting missing from it is silently lost on the next edit.
  const kept = (require('fs').readFileSync(require('path').join(__dirname, '../js/app.js'), 'utf8').match(/const LINKED_VISUAL_OPTIONS = \[([^\]]*)\]/) || ['', ''])[1];
  ok('the setting is kept when a linked analysis is run again after a data edit (as the legend and slant settings are)',
    ["'pointsBesideErrorBar'", "'showLegend'", "'xLabelAngle'"].every((k) => kept.includes(k)));

  // ---- project version ----
  ok('projects are saved at version 30, and a version-20 project steps up with nothing else changed', Migrations.CURRENT === 30 &&
    JSON.stringify(attempt(() => Migrations.migrate({ v: 20, tables: [], figures: [] }))) === JSON.stringify({ project: { v: 30, tables: [], figures: [] }, from: 20, newer: false }));

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
  console.log('Points on or beside the error bar checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
