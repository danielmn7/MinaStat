// Swapping the factors of a grouped graph: graph opts.swapFactors (true; absent = as in the table).
// A grouped graph draws the table's rows along the x axis and its column groups as the series (the
// colours and the legend); swapped, it draws the column groups along the x axis and the rows as the
// series. The stored spec keeps the table's arrangement; only the drawing is turned, brackets included.
// Run: node tests/swap-factors.check.js
const fs = require('fs');
const path = require('path');
const Charts = require('../js/charts.js');

let pass = 0, fail = 0;
function ok(name, condition) { if (condition) { console.log('PASS', name); pass++; } else { console.log('FAIL', name); fail++; } }
const attempt = (fn) => { try { return fn(); } catch (e) { return undefined; } };
const same = (s) => String(s).replace(/pc_\d+/g, 'pc');   // clip-path ids count up with every drawing

// Rows: three time points; column groups: two genotypes; cells[row][column group].
const rowNames = ['Baseline', 'Week 4', 'Week 8'], colNames = ['WT', 'KO'];
const cells = [[[10, 12, 11], [20, 22, 21]], [[13, 15, 14], [30, 33, 31]], [[16, 17, 18], [40, 41, 44]]];
// What the swapped graph must draw, written out by hand: the column groups along the x axis.
const turnedCells = [[[10, 12, 11], [13, 15, 14], [16, 17, 18]], [[20, 22, 21], [30, 33, 31], [40, 41, 44]]];
// Brackets join two bars, (row ca, column group ja) and (cb, jb): WT vs KO at Week 4, Baseline vs
// Week 8 in KO, and an older bracket kept within one row (cat) at Week 8.
const sig = [{ name: 'Week 4: WT vs KO', ca: 1, ja: 0, cb: 1, jb: 1, p: 0.001, sig: true, label: '**' },
  { name: 'KO: Baseline vs Week 8', ca: 0, ja: 1, cb: 2, jb: 1, p: 0.02, sig: true, label: '*' },
  { cat: 2, ja: 0, jb: 1, p: 0.04, sig: true, label: '*' }];
const turnedSig = [{ name: 'Week 4: WT vs KO', ca: 0, ja: 1, cb: 1, jb: 1, p: 0.001, sig: true, label: '**' },
  { name: 'KO: Baseline vs Week 8', ca: 1, ja: 0, cb: 1, jb: 2, p: 0.02, sig: true, label: '*' },
  { ca: 0, ja: 2, cb: 1, jb: 2, p: 0.04, sig: true, label: '*' }];
const base = { yLabel: 'Pressure (mmHg)' };
const spec = (chartType, opts) => ({ chartType, cells, rowNames, colNames, opts: Object.assign({}, base, { sig }, opts) });
const byHand = (chartType, opts) => ({ chartType, cells: turnedCells, rowNames: colNames, colNames: rowNames, opts: Object.assign({}, base, { sig: turnedSig }, opts) });
const draw = (s) => attempt(() => Charts.fromSpec(s)) || '';
// The legend's names, and the other names in drawing order (the x axis).
const legendOf = (svg) => { const m = svg.match(/<g class="chart-legend"[^>]*>([\s\S]*?)<\/g>/); return m ? [...m[1].matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((t) => t[1]) : []; };
const axisOf = (svg) => [...svg.replace(/<g class="chart-legend"[\s\S]*?<\/g>/, '').matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((t) => t[1])
  .filter((t) => rowNames.includes(t) || colNames.includes(t));

// ---- drawing ----
ok('Charts lists the chart types whose factors can be swapped', JSON.stringify(Charts.SWAP_CHARTS) === '["grouped","grouped-line"]');
const variants = [{}, { showPoints: true }, { legendPosition: 'top' }, { xLabelAngle: 45 }, { errorType: 'sd', compactSpacing: false }];
for (const type of ['grouped', 'grouped-line']) {
  const swapped = draw(spec(type, { swapFactors: true }));
  ok(`${type}: swapped, the column groups run along the x axis and the rows are the series in the legend`,
    JSON.stringify(axisOf(swapped)) === JSON.stringify(colNames) && JSON.stringify(legendOf(swapped)) === JSON.stringify(rowNames));
  ok(`${type}: swapped draws exactly the graph of the table turned by hand (cells, names and brackets), in every look tried`,
    variants.every((v) => { const a = draw(spec(type, Object.assign({ swapFactors: true }, v))); return !!a && same(a) === same(draw(byHand(type, v))); }));
  ok(`${type}: not swapped (absent or false) draws exactly what the graph drew before, rows along the x axis`,
    variants.every((v) => {
      const o = Object.assign({}, base, { sig }, v), before = same(type === 'grouped' ? Charts.groupedBar(cells, rowNames, colNames, o) : Charts.groupedLine(cells, rowNames, colNames, o));
      return same(draw(spec(type, v))) === before && same(draw(spec(type, Object.assign({ swapFactors: false }, v)))) === before;
    }) && JSON.stringify(axisOf(draw(spec(type, {})))) === JSON.stringify(rowNames));
}
// The bracket WT vs KO at Week 4 now joins the Week 4 bar of the WT cluster and the Week 4 bar of the KO cluster.
{
  const svg = draw(spec('grouped', { swapFactors: true }));
  const bars = [...svg.matchAll(/<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)"[^>]*rx="1.5"\/>/g)].map((m) => +m[1] + +m[2] / 2);
  const path0 = svg.match(/<path class="sig-annotation" d="M([\d.]+) [\d.]+ L[\d.]+ [\d.]+ L([\d.]+) [\d.]+ L[\d.]+ [\d.]+"[^>]*data-sig="0"/);
  // bars are drawn cluster by cluster: WT (Baseline, Week 4, Week 8), then KO (Baseline, Week 4, Week 8)
  ok('swapped: a bracket still joins its own two bars, wherever they are now drawn (Week 4 of WT and Week 4 of KO)',
    bars.length === 6 && !!path0 && Math.abs(+path0[1] - bars[1]) < 0.01 && Math.abs(+path0[2] - bars[4]) < 0.01);
}
{
  const s = spec('grouped', { swapFactors: true, colors: ['#0d9488', '#2563eb'], paletteId: 'statlab' }), before = JSON.stringify(s);
  draw(s); draw(Object.assign({}, s, { chartType: 'grouped-line' }));
  ok('drawing a swapped graph leaves its stored spec (cells, names, brackets, colours) as it was', JSON.stringify(s) === before);
}

// ---- colours ----
const fills = (svg) => [...svg.matchAll(/<rect x="[\d.]+" y="[\d.]+" width="[\d.]+" height="[\d.]+" fill="(#[0-9a-fA-F]{6})"[^>]*rx="1.5"\/>/g)].map((m) => m[1].toLowerCase());
{
  // Two colours stored from the MinaStat palette (two column groups); swapped there are three series.
  const svg = draw(spec('grouped', { swapFactors: true, colors: ['#0d9488', '#2563eb'], paletteId: 'statlab' }));
  ok('swapped with fewer stored colours than series: the palette goes on, so no two series share a colour',
    JSON.stringify(fills(svg).slice(0, 3)) === JSON.stringify(Charts.PALETTE.slice(0, 3)));
  const custom = draw(spec('grouped', { swapFactors: true, colors: ['#111111', '#dc2626'], paletteId: null }));
  ok('swapped with fewer custom colours than series: the first MinaStat colour not yet used comes next',
    JSON.stringify(fills(custom).slice(0, 3)) === JSON.stringify(['#111111', '#dc2626', '#0d9488']));
  const kept = draw(spec('grouped', { swapFactors: true, colors: ['#111111', '#222222', '#333333', '#444444'] }));
  ok('swapped with enough stored colours: the series take them in order', JSON.stringify(fills(kept).slice(0, 3)) === '["#111111","#222222","#333333"]');
}
const colorsFor = (...a) => JSON.stringify(attempt(() => Charts.seriesColors(...a)));
ok('seriesColors keeps stored colours past the series and continues a palette after a reordered start',
  colorsFor(['#111111', '#222222', '#333333'], 2, null) === '["#111111","#222222","#333333"]' &&
  colorsFor(['#2563eb', '#0d9488'], 3, 'statlab') === JSON.stringify(['#2563eb', '#0d9488', Charts.PALETTE[2]]));
ok('seriesColors with nothing stored is the MinaStat palette, repeated past its end as before',
  colorsFor(undefined, 11, undefined) === JSON.stringify(Charts.expandPalette(Charts.PALETTE, 11)));

// ---- series drawn ----
const plain = spec('grouped', {}), turned = spec('grouped', { swapFactors: true });
ok('colours and symbols follow the series drawn: the column groups, or the rows when swapped',
  JSON.stringify(Charts.groupedAsDrawn(plain).colNames) === JSON.stringify(colNames) && JSON.stringify(Charts.groupedAsDrawn(turned).colNames) === JSON.stringify(rowNames));

// ---- kept through a recompute ----
const APP = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
const linked = (APP.match(/const LINKED_VISUAL_OPTIONS = \[([^\]]*)\]/) || [])[1] || '';
ok('the swap is one of the graph settings a recompute keeps (LINKED_VISUAL_OPTIONS)', /'swapFactors'/.test(linked));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
console.log('Swap factors checks passed');
