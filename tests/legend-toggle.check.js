// Showing or hiding a graph's legend (the key naming each data set): graph opts.showLegend and figure
// panel showLegend (project version 18). The graph carries false (hidden) or nothing (shown); a figure
// panel carries true (shown here), false (hidden here) or nothing (as the graph). Grouped bar, grouped
// line and survival graphs draw a key; a hidden key takes no room, so the plot gets it back.
// Run: node tests/legend-toggle.check.js
const Charts = require('../js/charts.js');
const Migrations = require('../js/project-migrations.js');

let pass = 0, fail = 0;
function ok(name, condition) { if (condition) { console.log('PASS', name); pass++; } else { console.log('FAIL', name); fail++; } }
const attempt = (fn) => { try { return fn(); } catch (e) { return undefined; } };

const cells = [[[1, 2, 3], [4, 5, 6]], [[3, 4, 5], [6, 7, 8]], [[6, 7, 8], [8, 9, 10]]];
const rowNames = ['Day 0', 'Day 7', 'Day 14'], colNames = ['Wild type', 'Knockout'];
const curves = [{ name: 'Wild type', steps: [{ time: 2, S: 0.8 }, { time: 5, S: 0.5 }], censorTimes: [] },
  { name: 'Knockout', steps: [{ time: 3, S: 0.6 }, { time: 6, S: 0.2 }], censorTimes: [] }];
const spec = (chartType, opts) => (chartType === 'survival' ? { chartType, curves, opts } : { chartType, cells, rowNames, colNames, opts });
const graphs = {
  g1: { id: 'g1', name: 'Grouped', tableId: 't1', spec: spec('grouped', { yLabel: 'Mass (g)' }) },
  g2: { id: 'g2', name: 'Grouped, no legend', tableId: 't1', spec: spec('grouped', { yLabel: 'Mass (g)', showLegend: false }) },
  g3: { id: 'g3', name: 'Bars', tableId: 't2', spec: { chartType: 'bar', groups: [{ name: 'A', values: [1, 2, 3] }, { name: 'B', values: [2, 3, 4] }], opts: {} } },
};
const keyOf = (svg) => /class="chart-legend"/.test(svg);
const vbW = (svg) => +svg.match(/viewBox="[-\d.]+ [-\d.]+ ([\d.]+) [\d.]+"/)[1];

(async () => {
  // ---- drawing ----
  ok('Charts lists the chart types that draw a legend', JSON.stringify(Charts.LEGEND_CHARTS) === '["grouped","grouped-line","survival"]');
  for (const type of ['grouped', 'grouped-line']) {
    for (const pos of ['right', 'left', 'top', 'bottom']) {
      // The canvas may keep its size (a fixed height, a default width); the plot inside it takes the room.
      const draw = (o) => Charts.withPlotFrame(() => Charts.fromSpec(spec(type, o)));
      const a = draw({ legendPosition: pos }), b = draw({ legendPosition: pos, showLegend: false }), shown = a.svg, hidden = b.svg;
      const roomier = pos === 'top' || pos === 'bottom' ? b.plot.h > a.plot.h + 20 : b.plot.w > a.plot.w + 20 || vbW(hidden) < vbW(shown) - 20;
      ok(`${type}, legend ${pos}: hidden draws no key and gives its room back; the names stay on the axis`, keyOf(shown) && !keyOf(hidden) && roomier &&
        rowNames.every((r) => hidden.includes(r)) && !colNames.some((c) => hidden.includes('>' + c + '<')));
    }
  }
  const km = Charts.fromSpec(spec('survival', {})), kmHidden = Charts.fromSpec(spec('survival', { showLegend: false }));
  ok('survival: hidden draws no curve names; the curves stay', km.includes('>Wild type<') && !kmHidden.includes('>Wild type<') && !kmHidden.includes('>Knockout<') &&
    (kmHidden.match(/<path d="M/g) || []).length === (km.match(/<path d="M/g) || []).length);
  const same = (s) => s.replace(/pc_\d+/g, 'pc');
  ok('showLegend true (or absent) draws exactly what the graph drew before', ['grouped', 'grouped-line', 'survival'].every((t) =>
    same(Charts.fromSpec(spec(t, { showLegend: true }))) === same(Charts.fromSpec(spec(t, {})))));

  // ---- project version ----
  ok('projects are saved at version 30, and a version-17 project steps up with nothing else changed', Migrations.CURRENT === 30 &&
    JSON.stringify(attempt(() => Migrations.migrate({ v: 17, tables: [], figures: [] }))) === JSON.stringify({ project: { v: 30, tables: [], figures: [] }, from: 17, newer: false }));

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
  console.log('Legend toggle checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
