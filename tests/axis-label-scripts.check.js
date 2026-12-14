// Superscript and subscript text in axis labels (^{…} / _{…}): how charts draw it (pure Node).
// Run: node tests/axis-label-scripts.check.js
const assert = require('assert');
const Charts = require('../js/charts.js');
const SVG = require('../js/figure-svg.js');

let pass = 0;
function ok(name, condition) { assert.ok(condition, name); console.log('PASS', name); pass++; }
const G = (name, values) => ({ name, values });
const groups = [G('Control', [1, 2, 3]), G('Treated', [2, 3, 4])];
const yTitle = (svg) => svg.match(/<text transform="[^"]*rotate\(-90\)"[^>]*>[\s\S]*?<\/text>/)[0];
const xTitle = (svg) => svg.match(/<text x="[\d.]+" y="[\d.]+" text-anchor="middle" font-size="[\d.]+" font-weight="\d+" fill="#1c2733">(?:(?!<\/text>)[\s\S])*?<tspan class="script-sub"[\s\S]*?<\/text>/)[0];

// ---- drawing ----
ok('a superscript run is a smaller tspan raised by 0.35 of the label size', SVG.richMarkup('Cells/mm^{2}') === 'Cells/mm<tspan class="script-sup" font-size="70%" dy="-0.5em">2</tspan>');
ok('text after a script returns to the baseline; a subscript is lowered',
  SVG.richMarkup('V_{max} (^{3}H)') === 'V<tspan class="script-sub" font-size="70%" dy="0.286em">max</tspan><tspan dy="-0.2em"> (</tspan>' +
  '<tspan class="script-sup" font-size="70%" dy="-0.5em">3</tspan><tspan dy="0.35em">H)</tspan>');
ok('script words are escaped like other text', SVG.richMarkup('a^{<b> & c}') === 'a<tspan class="script-sup" font-size="70%" dy="-0.5em">&lt;b&gt; &amp; c</tspan>');
ok('a lone ^ or _, or an unclosed brace, stays as typed', SVG.richMarkup('x^2 y_i ^{open') === 'x^2 y_i ^{open' && !SVG.hasScripts('x^2 y_i ^{open'));
ok('an empty pair (just after pressing x²) draws nothing', SVG.richMarkup('Cells^{}') === 'Cells' && SVG.plainText('Cells^{} mm^{2}') === 'Cells mm2');

const plain = Charts.fromSpec({ chartType: 'bar', groups, opts: { yLabel: 'IL-6 (pg/mL) & <x>' } });
ok('a label without ^{ } or _{ } is drawn exactly as before', yTitle(plain).endsWith('>IL-6 (pg/mL) &amp; &lt;x&gt;</text>'));
for (const chartType of ['bar', 'dot', 'box', 'paired']) {
  const svg = Charts.fromSpec({ chartType, groups, opts: { yLabel: 'Cells/mm^{2}', labelA: 'Control', labelB: 'Treated', colA: [1, 2, 3], colB: [2, 3, 4] } });
  ok(chartType + ' graph draws a superscript in the Y-axis label', yTitle(svg).includes('>Cells/mm<tspan class="script-sup" font-size="70%" dy="-0.5em">2</tspan></text>'));
}
const grouped = Charts.fromSpec({ chartType: 'grouped', cells: [[[1, 2], [3, 4]], [[2, 3], [4, 5]]], rowNames: ['r1', 'r2'], colNames: ['c1', 'c2'], opts: { yLabel: 'IL-6^{fl/fl}' } });
ok('grouped graph draws a superscript in the Y-axis label', yTitle(grouped).includes('IL-6<tspan class="script-sup"'));
const xy = Charts.fromSpec({ chartType: 'xy', xs: [1, 2, 3], ys: [2, 4, 5], opts: { xLabel: 'Dose_{i}', yLabel: 'V_{max}' } });
ok('XY graph draws scripts in both axis labels', yTitle(xy).includes('V<tspan class="script-sub"') && xTitle(xy).includes('Dose<tspan class="script-sub"'));
ok('an XY point tip names the axes without the ^{ } / _{ } marks', !/data-tip="[^"]*_\{/.test(xy) && /Dose/.test(xy));
const km = Charts.fromSpec({ chartType: 'survival', curves: [{ name: 'a', steps: [[0, 1], [5, 0.5]], censorTimes: [], n0: 4 }], opts: { yLabel: 'Survival^{a}', xLabel: 't_{1}', percent: true } });
ok('survival graph draws scripts in both axis labels', yTitle(km).includes('Survival<tspan class="script-sup"') && xTitle(km).includes('t<tspan class="script-sub"'));

// ---- reading a label back ----
const label = yTitle(Charts.fromSpec({ chartType: 'bar', groups, opts: { yLabel: 'Cells/mm^{2} in IL-6^{fl/fl}' } }));

const body = label.replace(/^<text[^>]*>/, '').replace(/<\/text>$/, '');
ok('sourceText() reads a drawn label back as typed', SVG.sourceText(body) === 'Cells/mm^{2} in IL-6^{fl/fl}');

console.log(`\n${pass} axis-label script checks passed`);
