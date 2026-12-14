// Moving comparison brackets up and down: one offset for every bracket
// (opts.sigStyle.offsetPt) plus one per comparison (opts.sig[k].offsetPt), print points
// up. A bracket never goes below the bars, error bars or whiskers it spans, brackets
// stacked above a moved one keep their spacing, and raised brackets get room at the top.
// Unmoved graphs are drawn as before.
// Run: node tests/sig-offset.check.js
const Charts = require('../js/charts.js');

let pass = 0, fail = 0;
function ok(name, condition) { if (condition) { console.log('PASS', name); pass++; } else { console.log('FAIL', name); fail++; } }
const near = (a, b, tol = 0.02) => Math.abs(a - b) <= tol;
const clone = (v) => JSON.parse(JSON.stringify(v));

// Brackets as drawn: [{ x1, x2, foot, line }] in drawing order (column charts draw no class,
// grouped bars draw class="sig-annotation").
function brackets(svg) {
  return Array.from(svg.matchAll(/<path (?:class="sig-annotation" )?d="M([-\d.]+) ([-\d.]+) L[-\d.]+ ([-\d.]+) L([-\d.]+) [-\d.]+ L[-\d.]+ [-\d.]+" fill="none"/g),
    (m) => ({ x1: +m[1], foot: +m[2], line: +m[3], x2: +m[4] }));
}
const viewH = (svg) => +svg.match(/viewBox="0 0 [\d.]+ ([\d.]+)"/)[1];
// y of a value from the drawn y-axis tick labels (they sit 4 px below their tick).
function yOf(svg) {
  const t = Array.from(svg.matchAll(/<text x="[^"]+" y="([^"]+)" text-anchor="end" font-size="[^"]+" fill="#5b6b7b">([-\d.]+)<\/text>/g), (m) => [+m[2], +m[1] - 4]);
  const [[v0, y0], [v1, y1]] = [t[0], t[t.length - 1]];
  return (v) => y0 + (v - v0) * (y1 - y0) / (v1 - v0);
}
// Comparison label text boxes (as charts.js measures them) and the drawn markers.
const attr = (s, k) => { const m = s.match(new RegExp(`\\s${k}="([^"]*)"`)); return m ? m[1] : null; };
function labelBoxes(svg) {
  return Array.from(svg.matchAll(/<text\b([^>]*)>(\*+|ns|p [<=>] [\d.]+)<\/text>/g), (m) => {
    const x = +attr(m[1], 'x'), y = +attr(m[1], 'y'), fs = +attr(m[1], 'font-size'), w = Charts.textWidth(m[2], fs, +attr(m[1], 'font-weight') >= 600, 'Arial');
    return { x0: x - w / 2 - 2, x1: x + w / 2 + 2, y0: y - 0.78 * fs - 2, y1: y + 0.22 * fs + 2 };
  });
}
const markers = (svg) => Array.from(svg.matchAll(/<circle\b([^>]*\sdata-px="[^>]*)\/>/g), (m) => ({ px: +attr(m[1], 'data-px'), py: +attr(m[1], 'data-py'), r: +attr(m[1], 'r') + +attr(m[1], 'stroke-width') / 2, faded: attr(m[1], 'data-faded') === '1' }));
const touches = (b, p) => { const dx = Math.max(b.x0 - p.px, 0, p.px - b.x1), dy = Math.max(b.y0 - p.py, 0, p.py - b.y1), r = p.r - 0.01; return dx * dx + dy * dy < r * r; };

const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const sem = (v) => { const m = mean(v); return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1)) / Math.sqrt(v.length); };
const G = (name, values) => ({ name, values });
const groups = [G('A', [10, 11, 12, 13, 22, 23, 24]), G('B', [12, 13, 14, 15, 22, 23.5, 24]), G('C', [4, 5, 6, 5, 4])];
const top = (g) => mean(g.values) + sem(g.values);
// Points off: a bracket starts above the points it spans (sig-clearance.check.js), and these
// checks measure the offsets alone from the column tops.
const base = { showPoints: false, errorType: 'sem', sigStyle: { notation: 'pvalue' } };
const sig = () => [{ i: 0, j: 1, name: 'A vs B', p: 0.0123, on: true }, { i: 0, j: 2, name: 'A vs C', p: 0.003, on: true }];
const draw = (patch) => Charts.barChart(groups, Object.assign(clone(base), { sig: sig() }, patch ? patch(Object.assign(clone(base), { sig: sig() })) : {}));
// Height of each bracket foot above the highest column top, in viewBox units.
const lift = (svg) => { const Y = yOf(svg), t = Y(Math.max(...groups.map(top))); return brackets(svg).map((b) => +(t - b.foot).toFixed(3)); };

// ---- 1. all brackets together ----
const plain = draw(), up = draw((o) => ({ sigStyle: Object.assign(o.sigStyle, { offsetPt: 9 }) }));
const L0 = lift(plain), L1 = lift(up);
ok('unmoved: the lower bracket sits 14 units above the tallest column and the next a row (22 units) above it', L0.length === 2 && near(L0[0], 14) && near(L0[1] - L0[0], 22));
ok('Move all brackets +9 pt lifts each bracket 12 units (9 pt) and keeps their spacing', near(L1[0], L0[0] + 12) && near(L1[1], L0[1] + 12));
const P0 = Charts.withPlotFrame(() => draw()).plot, P1 = Charts.withPlotFrame(() => draw((o) => ({ sigStyle: Object.assign(o.sigStyle, { offsetPt: 9 }) }))).plot;
ok('raised brackets get 12 more units of room above the plot, so the plot is that much shorter and the canvas keeps its size', near(P1.y - P0.y, 12) && near(P0.h - P1.h, 12) && viewH(plain) === viewH(up));
const raisedAll = draw((o) => ({ sigStyle: Object.assign(o.sigStyle, { offsetPt: 20 }), sig: o.sig.map((b) => Object.assign(b, { offsetPt: 10 })) }));
ok('every bracket raised (all +20 pt, each +10 pt, so the upper one is pushed up by the lower one too): the top label still lies inside the canvas',
  labelBoxes(raisedAll).every((b) => b.y0 >= 0) && labelBoxes(raisedAll).length === 2);
const extreme = Charts.withPlotFrame(() => draw((o) => ({ sigStyle: Object.assign(o.sigStyle, { offsetPt: 72 }), sig: o.sig.map((b) => Object.assign(b, { offsetPt: 72 })) }))).plot;
ok('at the largest offsets the room added on top stops at 40 % of the canvas, so the plot never collapses', near(extreme.y - P0.y, 0.4 * 420) && extreme.h > 100);

// ---- 2. never lower than what a bracket spans ----
const down = draw((o) => ({ sigStyle: Object.assign(o.sigStyle, { offsetPt: -40 }) }));
const Yd = yOf(down), bd = brackets(down);
ok('Move all brackets −40 pt: the lower bracket stops 5 units above the taller of the two columns it spans',
  near(bd[0].foot, Math.min(Yd(top(groups[0])), Yd(top(groups[1]))) - 5));
ok('…and the bracket stacked above it keeps a row (22 units) above it, never sinking onto it', near(bd[0].foot - bd[1].foot, 22));
ok('moving down adds no room at the top', near(Charts.withPlotFrame(() => draw((o) => ({ sigStyle: Object.assign(o.sigStyle, { offsetPt: -40 }) }))).plot.y, P0.y));

// ---- 3. one comparison at a time ----
const firstUp = draw((o) => ({ sig: o.sig.map((b, k) => (k === 0 ? Object.assign(b, { offsetPt: 6 }) : b)) }));
const secondUp = draw((o) => ({ sig: o.sig.map((b, k) => (k === 1 ? Object.assign(b, { offsetPt: 6 }) : b)) }));
const Lf = lift(firstUp), Ls = lift(secondUp);
ok('raising the lower bracket 6 pt lifts it 8 units and pushes the one above it up by the same, keeping a row between them', near(Lf[0], L0[0] + 8) && near(Lf[1] - Lf[0], 22));
ok('raising the upper bracket 6 pt lifts only that one', near(Ls[0], L0[0]) && near(Ls[1], L0[1] + 8));
const both = draw((o) => ({ sigStyle: Object.assign(o.sigStyle, { offsetPt: 3 }), sig: o.sig.map((b, k) => (k === 1 ? Object.assign(b, { offsetPt: 3 }) : b)) }));
const Lb = lift(both);
ok('the offset of all brackets and a comparison\'s own add up (3 + 3 pt = 8 units on the upper one)', near(Lb[0], L0[0] + 4) && near(Lb[1], L0[1] + 8));
const upperDown = draw((o) => ({ sig: o.sig.map((b, k) => (k === 1 ? Object.assign(b, { offsetPt: -10 }) : b)) }));
ok('lowering the upper bracket alone cannot sink it onto the lower one: it stays a row above', near(lift(upperDown)[1], L0[1]));

// ---- 4. points no longer under the label once it is raised ----
// A bracket starts above the points it spans, so this one is first lowered 12 pt on its own:
// the two highest points of the middle column then sit under its label. Raising every bracket
// 14 pt lifts the label clear of them again.
const narrow = [G('A', [10, 11, 12, 13]), G('B', [10, 11, 12, 13, 16, 16.2]), G('C', [11, 12, 13, 14])];
const nOpts = { showPoints: true, errorType: 'sem', sig: [{ i: 0, j: 2, p: 0.0123, on: true, offsetPt: -12 }], sigStyle: { notation: 'pvalue' } };
const atRest = Charts.barChart(narrow, clone(nOpts));
const raised = Charts.barChart(narrow, Object.assign(clone(nOpts), { sigStyle: { notation: 'pvalue', offsetPt: 14 } }));
// did any point have to slide aside? compare with the same graph with its comparison hidden
const hiddenOf = (style) => Charts.barChart(narrow, Object.assign(clone(nOpts), { sigStyle: style, sig: [{ i: 0, j: 2, p: 0.0123, on: false, offsetPt: -12 }] }));
const steered = (svg, style) => { const off = markers(hiddenOf(style)); return markers(svg).some((p, k) => p.px !== off[k].px); };
ok('fixture: at rest a point has to slide aside to clear the label', steered(atRest, { notation: 'pvalue' }));
ok('raised 14 pt, the label is above every point: none touches it, none is faded and none had to move aside',
  !steered(raised, { notation: 'pvalue', offsetPt: 14 }) && markers(raised).every((p) => !p.faded) && !markers(raised).some((p) => labelBoxes(raised).some((b) => touches(b, p))));

// ---- 5. dot and box plots ----
// Heights are measured from the tallest column top on each graph's own (shorter) scale. The
// dot plot draws no error bars here, so its brackets start over the highest point, clear of it.
[['dotPlot', 24, { errorType: 'none' }], ['boxPlot', 24, {}]].forEach(([fn, hi, extra]) => {
  const at = (o) => Charts[fn](groups, Object.assign(clone(base), extra, { sig: sig() }, o));
  const rise = (svg) => brackets(svg).map((x) => yOf(svg)(hi) - x.foot);
  const A = rise(at({})), B = rise(at({ sigStyle: { notation: 'pvalue', offsetPt: 9 } }));
  ok(fn + ': +9 pt lifts both brackets 12 units and adds that room on top', A.length === 2 && B.length === 2 && near(A[0], 14) && A.every((h, k) => near(B[k] - h, 12)) &&
    near(Charts.withPlotFrame(() => at({ sigStyle: { offsetPt: 9 } })).plot.y - Charts.withPlotFrame(() => at({})).plot.y, 12));
});

// ---- 6. grouped bars ----
// The narrow bracket (R1: C1 vs C2) usually sits 12 units above R1's highest point (20) less
// 1.5 point radii; the wide one (C1: R1 vs R2) is stacked a row above it.
const cells = [[[10, 12, 11, 13], [18, 20, 19, 17]], [[8, 9, 10, 9], [14, 15, 13, 16]]];
const gsig = () => [{ ca: 0, ja: 0, cb: 0, jb: 1, name: 'R1: C1 vs C2', p: 0.01, on: true }, { ca: 0, ja: 0, cb: 1, jb: 0, name: 'C1: R1 vs R2', p: 0.02, on: true }];
const gdraw = (o) => Charts.groupedBar(cells, ['R1', 'R2'], ['C1', 'C2'], Object.assign({ showPoints: true, sig: gsig() }, o));
const grise = (svg) => brackets(svg).map((x) => yOf(svg)(20) - x.foot);
const g0 = grise(gdraw({})), gUp = grise(gdraw({ sigStyle: { offsetPt: 9 } }));
ok('grouped: unmoved, the narrow bracket sits 16.2 units above the highest point of R1 and the wide one a row (21.5 units) higher', g0.length === 2 && near(g0[0], 16.2, 0.05) && near(g0[1] - g0[0], 21.5, 0.05));
ok('grouped: +9 pt lifts each bracket 12 units and adds that room on top', gUp.length === 2 && gUp.every((h, k) => near(h - g0[k], 12, 0.05)) &&
  near(Charts.withPlotFrame(() => gdraw({ sigStyle: { offsetPt: 9 } })).plot.y - Charts.withPlotFrame(() => gdraw({})).plot.y, 12));
const gDown = gdraw({ sigStyle: { offsetPt: -40 } }), Gd = brackets(gDown);
const capR1 = Math.max(mean(cells[0][0]) + sem(cells[0][0]), mean(cells[0][1]) + sem(cells[0][1]));
ok('grouped: −40 pt stops the narrow bracket 5 units above the taller error bar it spans, below the points but never on the bars', near(Gd[0].foot, yOf(gDown)(capR1) - 5, 0.05));
const gOne = grise(gdraw({ sig: gsig().map((b, k) => (k === 0 ? Object.assign(b, { offsetPt: 6 }) : b)) }));
ok('grouped: raising the narrow comparison 6 pt lifts it 8 units and the bracket stacked over it keeps its row', near(gOne[0] - g0[0], 8, 0.05) && near(gOne[1] - gOne[0], 21.5, 0.05));

// ---- 7. offsets are checked ----
ok('sigStyleOf: unset or not a number is 0, values outside ±72 pt are clamped', Charts.sigStyleOf({}).offsetPt === 0 && Charts.sigStyleOf({ sigStyle: { offsetPt: 'x' } }).offsetPt === 0 &&
  Charts.sigStyleOf({ sigStyle: { offsetPt: 500 } }).offsetPt === 72 && Charts.sigStyleOf({ sigStyle: { offsetPt: -500 } }).offsetPt === -72 && JSON.stringify(Charts.SIG_OFFSET_PT) === '[-72,72,1]');
const hidden = draw((o) => ({ sig: o.sig.map((b, k) => (k === 1 ? Object.assign(b, { on: false, offsetPt: 40 }) : b)) }));
ok('a hidden comparison\'s offset adds no room at the top', near(Charts.withPlotFrame(() => draw((o) => ({ sig: o.sig.map((b, k) => (k === 1 ? Object.assign(b, { on: false, offsetPt: 40 }) : b)) }))).plot.y, P0.y) && brackets(hidden).length === 1);

// ---- 10. a stack of brackets stays below the title and inside the canvas ----
// Every shown bracket of a bar, dot or box chart takes its own row; three or more used to
// climb into the title (and, without one, off the top). The chart now takes room on top.
const tall = [{ name: 'Control', values: [10, 11, 12, 10.5, 11.5] }, { name: 'Low', values: [14, 15, 16, 15.5, 14.5] }, { name: 'High', values: [24, 25, 26, 25.5, 24.5] }];
const tall4 = tall.concat([{ name: 'Max', values: [30, 31, 29, 30.5, 29.5] }]);
const every = (n) => { const out = []; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) out.push({ i, j, p: 0.00001, on: true }); return out; };
const titleFoot = 26 + Charts.textStyleOf({}).titleSize * 0.22;   // the title's baseline is y 26
for (const fn of ['barChart', 'dotPlot', 'boxPlot']) {
  const titled = Charts.withPlotFrame(() => Charts[fn](tall, { showPoints: true, title: 'Dose response', sig: every(3) }));
  const bare = Charts.withPlotFrame(() => Charts[fn](tall4, { showPoints: true, sig: every(4) }));
  const one = Charts.withPlotFrame(() => Charts[fn](tall, { showPoints: true, title: 'Dose response', sig: [{ i: 0, j: 1, p: 0.00001, on: true }] }));
  ok(`${fn}: three stacked brackets under a title end below it`, Math.min(...labelBoxes(titled.svg).map((b) => b.y0)) >= titleFoot + 3.5 && labelBoxes(titled.svg).length === 3);
  ok(`${fn}: six stacked brackets without a title stay inside the canvas, the plot giving up room on top`,
    Math.min(...labelBoxes(bare.svg).map((b) => b.y0)) >= 3.5 && labelBoxes(bare.svg).length === 6 && bare.plot.y > 46);
  ok(`${fn}: a bracket that already fits leaves the chart as it was (plot top 46)`, one.plot.y === 46);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
console.log('Bracket offset checks passed');
