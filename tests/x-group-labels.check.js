// A second row of x-axis labels under a graph's group names (graph opts.xGroupLabels, .xGroupLine,
// .xGroupShorten; project version 30). One text per group in drawn order; neighbouring groups with the
// same text join into one span. Column graphs (bar, dot, box) and grouped bar and line graphs draw it (a
// grouped graph's labels belong to its rows, or to its column groups, .xGroupColLabels, when its factors
// are swapped); nothing set draws as before.
// Run: node tests/x-group-labels.check.js
const Charts = require('../js/charts.js');
const Migrations = require('../js/project-migrations.js');

let pass = 0, fail = 0;
function ok(name, condition) { if (condition) { console.log('PASS', name); pass++; } else { console.log('FAIL', name); fail++; } }

const G = (name, values) => ({ name, values });
const GROUPS = [G('Naive', [8, 8.5, 7.6]), G('WT Vehicle', [10, 12, 11]), G('WT Drug', [18, 20, 19]), G('KO Vehicle', [11, 13, 12]), G('KO Drug', [25, 27, 26])];
const LABELS = ['', 'WT', 'WT', 'KO', 'KO'];
// Each drawing numbers its clip path (pc_<n>); compare drawings with that number taken out.
const same = (svg) => svg.replace(/pc_\d+/g, 'pc_');
const draw = (chartType, opts) => Charts.fromSpec({ chartType, groups: GROUPS, opts: Object.assign({ title: 'Response', yLabel: 'Value', errorType: 'sem' }, opts) });
const plot = (chartType, opts) => Charts.withPlotFrame(() => draw(chartType, opts));
const J = JSON.stringify;
const viewH = (svg) => +svg.match(/viewBox="0 0 [\d.]+ ([\d.]+)"/)[1];
const rows = (svg) => Array.from(svg.matchAll(/<g class="x-group-label" data-xgroup="(\d+)">(.*?)<\/g>/g), (m) => ({ from: +m[1], body: m[2],
  text: (m[2].match(/<text[^>]*>([^<]*)<\/text>/) || [])[1], y: +((m[2].match(/<text x="[\d.]+" y="([\d.]+)"/) || [])[1]),
  line: /<line /.test(m[2]), bracket: /<path d="M[\d.]+ [\d.]+V/.test(m[2]), x: +((m[2].match(/<text x="([\d.]+)"/) || [])[1]) }));
const viewW = (svg) => +svg.match(/viewBox="0 0 ([\d.]+) /)[1];
const catNames = (svg) => Array.from(svg.replace(/<g class="x-group-label".*?<\/g>/g, '').matchAll(/<text x="[\d.]+" y="([\d.]+)" text-anchor="middle" font-size="[\d.]+" fill="#1c2733">([^<]*)<\/text>/g), (m) => ({ y: +m[1], text: m[2] }));

// ---- spans ----
const spans = (list, n) => JSON.stringify(Charts.xGroupSpans({ xGroupLabels: list }, n));
ok('neighbouring groups with the same text join into one span; a blank box has none',
  spans(LABELS, 5) === JSON.stringify([{ text: 'WT', from: 1, to: 2 }, { text: 'KO', from: 3, to: 4 }]));
ok('text is compared trimmed, and spaces alone count as blank', spans([' WT', 'WT ', '  ', 'KO'], 4) === JSON.stringify([{ text: 'WT', from: 0, to: 1 }, { text: 'KO', from: 3, to: 3 }]));
ok('the same text on groups that are not neighbours makes two spans', spans(['A', 'B', 'A'], 3) === JSON.stringify([{ text: 'A', from: 0, to: 0 }, { text: 'B', from: 1, to: 1 }, { text: 'A', from: 2, to: 2 }]));
ok('a list shorter than the groups leaves the rest blank, one longer is cut, and a non-text entry is blank',
  spans(['A'], 3) === JSON.stringify([{ text: 'A', from: 0, to: 0 }]) && spans(['A', 'A', 'A'], 2) === JSON.stringify([{ text: 'A', from: 0, to: 1 }]) &&
  spans([null, 3, 'B'], 3) === JSON.stringify([{ text: 'B', from: 2, to: 2 }]));
ok('no list or a list of blanks has no spans', spans(undefined, 3) === '[]' && spans(['', ' '], 2) === '[]' && JSON.stringify(Charts.xGroupSpans(null, 3)) === '[]');
ok('the column chart families and the grouped bar and line graphs draw the row',
  JSON.stringify(Charts.XGROUP_CHARTS) === JSON.stringify(['bar', 'dot', 'box', 'grouped', 'grouped-line']));

// ---- drawing, every column family ----
for (const ct of ['bar', 'dot', 'box']) {
  const none = draw(ct, {}), blank = draw(ct, { xGroupLabels: ['', ' ', '', '', ''], xGroupLine: 'bracket', xGroupShorten: true });
  ok(`${ct}: blank boxes draw exactly what no labels draw`, same(blank) === same(none) && !/x-group-label/.test(none));
  const svg = draw(ct, { xGroupLabels: LABELS }), r = rows(svg), names = catNames(svg);
  ok(`${ct}: one label per span, named and in order, each with a line by default`,
    r.length === 2 && r[0].text === 'WT' && r[1].text === 'KO' && r[0].from === 1 && r[1].from === 3 && r.every((x) => x.line && !x.bracket));
  const nameY = Math.max(...names.filter((n) => GROUPS.some((g) => g.name === n.text)).map((n) => n.y));
  ok(`${ct}: the row sits below the group names and inside the canvas`, r.every((x) => x.y > nameY + 10 && x.y < viewH(svg) - 4));
  const a = plot(ct, {}), b = plot(ct, { xGroupLabels: LABELS });
  ok(`${ct}: with the height automatic the canvas grows and the plot keeps its height`, viewH(b.svg) > viewH(a.svg) && Math.abs(b.plot.h - a.plot.h) < 1e-9);
  const setA = plot(ct, { height: 400 }), setB = plot(ct, { height: 400, xGroupLabels: LABELS });
  ok(`${ct}: a set height keeps the canvas, and the plot gives the row its room`, viewH(setB.svg) === 400 && viewH(setA.svg) === 400 && setB.plot.h < setA.plot.h);
  const centre = (from, to) => b.plot.x + b.plot.w / GROUPS.length * ((from + to + 1) / 2);
  ok(`${ct}: each label is centred under the groups it spans`, Math.abs(r[0].x - centre(1, 2)) < 0.02 && Math.abs(r[1].x - centre(3, 4)) < 0.02);
  const br = rows(draw(ct, { xGroupLabels: LABELS, xGroupLine: 'bracket' })), tx = rows(draw(ct, { xGroupLabels: LABELS, xGroupLine: 'none' }));
  ok(`${ct}: Bracket draws ends that turn up, and Text only draws no line`, br.every((x) => x.bracket && !x.line) && tx.every((x) => !x.bracket && !x.line && x.text));
  ok(`${ct}: an unknown line choice draws the default line`, rows(draw(ct, { xGroupLabels: LABELS, xGroupLine: 'zigzag' })).every((x) => x.line));
  const sh = catNames(draw(ct, { xGroupLabels: LABELS, xGroupShorten: true })).map((n) => n.text);
  ok(`${ct}: Shorten names drops the label's word from the names under it, and leaves the rest whole`,
    ['Naive', 'Vehicle', 'Drug', 'Vehicle', 'Drug'].every((t) => sh.includes(t)) && !sh.includes('WT Vehicle'));
  const slanted = draw(ct, { xGroupLabels: LABELS, xLabelAngle: 45 }), level = draw(ct, { xGroupLabels: LABELS });
  ok(`${ct}: under slanted names the row moves down past them`, rows(slanted)[0].y > rows(level)[0].y + 10 && rows(slanted)[0].y < viewH(slanted));
}
ok('Shorten names keeps a name that does not start with its label and a space',
  catNames(Charts.fromSpec({ chartType: 'bar', groups: [G('WTVehicle', [1, 2]), G('Wt Drug', [2, 3])], opts: { xGroupLabels: ['WT', 'WT'], xGroupShorten: true } })).map((n) => n.text).join() === 'WTVehicle,Wt Drug');
ok('a label is written as text, never as markup', /&lt;b&gt;/.test(draw('bar', { xGroupLabels: ['<b>', '<b>'] })) && !/<b>/.test(draw('bar', { xGroupLabels: ['<b>', '<b>'] })));
const thick = draw('bar', { xGroupLabels: LABELS, markStyle: { axisPt: 2 } }), axisW = (svg) => (svg.match(/<line x1="([\d.]+)" y1="[\d.]+" x2="\1" y2="[\d.]+" stroke="#1c2733" stroke-width="([\d.]+)"\/>/) || [])[2];   // the y axis, drawn like the x axis
ok('a label line is as thick as the x axis, also when the axis is set thicker',
  axisW(thick) !== axisW(draw('bar', { xGroupLabels: LABELS })) && rows(thick)[0].body.includes(`stroke-width="${axisW(thick)}"`) &&
  rows(draw('bar', { xGroupLabels: LABELS }))[0].body.includes(`stroke-width="${axisW(draw('bar', { xGroupLabels: LABELS }))}"`));

// ---- grouped bar and line graphs: labels under the rows, or under the column groups when swapped ----
const ROWS = ['WT Vehicle', 'WT Drug', 'KO Vehicle', 'KO Drug'], COLS = ['Male', 'Female'], RL = ['WT', 'WT', 'KO', 'KO'];
const CELLS = [[[10, 12, 11], [9, 11, 10]], [[18, 20, 19], [16, 17, 18]], [[11, 13, 12], [12, 14, 13]], [[25, 27, 26], [22, 24, 23]]];
const gdraw = (chartType, opts) => Charts.fromSpec({ chartType, rowNames: ROWS, colNames: COLS, cells: CELLS, opts: Object.assign({ title: 'Response', yLabel: 'Value', errorType: 'sem' }, opts) });
const gplot = (chartType, opts) => Charts.withPlotFrame(() => gdraw(chartType, opts));
const ends = (x) => { const m = x.body.match(/<line x1="([\d.]+)" y1="[\d.]+" x2="([\d.]+)"/); return m ? [+m[1], +m[2]] : null; };
const keyTop = (svg) => +((svg.match(/<g class="chart-legend" data-position="bottom">.*?<text x="[\d.]+" y="([\d.]+)"/) || [])[1]);
for (const ct of ['grouped', 'grouped-line']) {
  const none = gdraw(ct, {}), blank = gdraw(ct, { xGroupLabels: ['', ' ', '', ''], xGroupLine: 'bracket', xGroupShorten: true });
  ok(`${ct}: blank boxes draw exactly what no labels draw`, same(blank) === same(none) && !/x-group-label/.test(none));
  const svg = gdraw(ct, { xGroupLabels: RL }), r = rows(svg), names = catNames(svg);
  ok(`${ct}: one label per run of rows with the same text, named and in order, each with a line by default`,
    r.length === 2 && r[0].text === 'WT' && r[1].text === 'KO' && r[0].from === 0 && r[1].from === 2 && r.every((x) => x.line && !x.bracket));
  const nameY = Math.max(...names.filter((n) => ROWS.includes(n.text)).map((n) => n.y));
  ok(`${ct}: the row sits below the row names and inside the canvas`, r.every((x) => x.y > nameY + 10 && x.y < viewH(svg) - 4));
  const a = gplot(ct, {}), b = gplot(ct, { xGroupLabels: RL });
  ok(`${ct}: with the height automatic the canvas grows and the plot keeps its height`, viewH(b.svg) > viewH(a.svg) && Math.abs(b.plot.h - a.plot.h) < 1e-9);
  const setA = gplot(ct, { height: 400 }), setB = gplot(ct, { height: 400, xGroupLabels: RL });
  ok(`${ct}: a set height keeps the canvas, and the plot gives the row its room`, viewH(setB.svg) === 400 && viewH(setA.svg) === 400 && setB.plot.h < setA.plot.h);
  // the rows' places: slot centres on a bar graph, points from end to end on a line graph
  const at = (i) => (ct === 'grouped' ? b.plot.x + b.plot.w / 4 * (i + 0.5) : b.plot.x + b.plot.w / 3 * i);
  ok(`${ct}: each label is centred under the rows it spans`, Math.abs(r[0].x - (at(0) + at(1)) / 2) < 0.02 && Math.abs(r[1].x - (at(2) + at(3)) / 2) < 0.02);
  const e0 = ends(r[0]), e1 = ends(r[1]);
  ok(`${ct}: each line runs under its rows' places, stays apart from the next and on the canvas`,
    e0[0] < at(0) && e0[1] > at(1) && e1[0] < at(2) && e1[1] > at(3) && e0[1] < e1[0] && e0[0] >= 0 && e1[1] <= viewW(svg));
  const br = rows(gdraw(ct, { xGroupLabels: RL, xGroupLine: 'bracket' })), tx = rows(gdraw(ct, { xGroupLabels: RL, xGroupLine: 'none' }));
  ok(`${ct}: Bracket draws ends that turn up, and Text only draws no line`, br.length === 2 && br.every((x) => x.bracket && !x.line) && tx.every((x) => !x.bracket && !x.line && x.text));
  const shortened = gdraw(ct, { xGroupLabels: RL, xGroupShorten: true, showPoints: true }), sh = catNames(shortened).map((n) => n.text);
  ok(`${ct}: Shorten names drops the label's word from the row names under it; a point's tip keeps the full name`,
    J(sh.filter((t) => ['Vehicle', 'Drug'].includes(t))) === J(['Vehicle', 'Drug', 'Vehicle', 'Drug']) && !sh.includes('WT Vehicle') && shortened.includes('Male · WT Vehicle'));
  const slanted = gdraw(ct, { xGroupLabels: RL, xLabelAngle: 45 });
  ok(`${ct}: under slanted names the row moves down past them`, rows(slanted)[0].y > r[0].y + 10 && rows(slanted)[0].y < viewH(slanted));
  for (const angle of [undefined, 45]) {
    const k = gdraw(ct, { xGroupLabels: RL, legendPosition: 'bottom', xLabelAngle: angle }), kr = rows(k);
    ok(`${ct}: a key below the plot goes under the row${angle ? ' (slanted names)' : ''}, still on the canvas`, keyTop(k) > kr[0].y + 8 && keyTop(k) < viewH(k));
  }
  // swapped factors: the column groups run along the x axis
  const swapped = gdraw(ct, { xGroupLabels: RL, swapFactors: true });
  ok(`${ct}: swapped, the rows' labels are not drawn under the column groups`, rows(swapped).length === 0 && same(swapped) === same(gdraw(ct, { swapFactors: true })));
  const own = gdraw(ct, { xGroupLabels: RL, xGroupColLabels: ['Sex', 'Sex'], swapFactors: true });
  ok(`${ct}: swapped, the column groups' own labels are drawn under them`, J(rows(own).map((x) => [x.from, x.text])) === J([[0, 'Sex']]));
  ok(`${ct}: not swapped, the column groups' labels are not drawn`, same(gdraw(ct, { xGroupLabels: RL, xGroupColLabels: ['Sex', 'Sex'] })) === same(svg));
}
const turnedSpec = { chartType: 'grouped', rowNames: ROWS, colNames: COLS, cells: CELLS, opts: { swapFactors: true, xGroupLabels: RL, xGroupColLabels: ['Sex', 'Sex'] } };
const turned = Charts.groupedAsDrawn(turnedSpec);
ok('turning a grouped graph for drawing gives the column groups their labels and leaves the stored labels alone',
  J(turned.opts.xGroupLabels) === J(['Sex', 'Sex']) && !('xGroupColLabels' in turned.opts) && J(turnedSpec.opts.xGroupLabels) === J(RL) && J(turnedSpec.opts.xGroupColLabels) === J(['Sex', 'Sex']));

// ---- graphs that do not draw it ----
const paired = { chartType: 'paired', opts: { colA: [1, 2, 3], colB: [2, 3, 4], xGroupLabels: ['X', 'X'] } };
ok('paired graphs ignore the field', !/x-group-label/.test(Charts.fromSpec(paired)) &&
  same(Charts.fromSpec(paired)) === same(Charts.fromSpec({ chartType: 'paired', opts: { colA: [1, 2, 3], colB: [2, 3, 4] } })));
ok('projects are saved at version 30, the step that added the row', Migrations.CURRENT === 30);

console.log(`\n${pass} x-axis group label checks passed${fail ? `, ${fail} FAILED` : ''}`);
process.exit(fail ? 1 : 0);
