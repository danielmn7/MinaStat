// Published guidance on choosing a multiple-comparisons method, in the real renderer
// (js/guidance.js METHODS, read through js/stat-advice.js):
// - in every method list exactly the recommended method says "(recommended)", and the lists
//   and their defaults are unchanged;
// - right under every Method / Correction select, a line gives the chosen method's role and why;
// - "Which method?" lists every offered method with its role, reason and sources;
// - each test's guidance lists its sources, and the guide warns that small groups cannot show
//   whether they are normal;
// - none of it is saved: cancelling leaves the project as it was, and a run saves no dialog state.
// Run with: npm run test:ui
require('./support/headless'); // keep Electron test windows off the screen
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const D = require('../js/data.js');
const G = require('../js/guidance.js');
const A = require('../js/stat-advice.js');

const root = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-stat-advice-'));
app.setPath('userData', temp);
app.setPath('sessionData', temp);

let win, pass = 0;
const run = (code) => win.webContents.executeJavaScript(code, true);
const J = JSON.stringify;
function ok(name, condition) {
  assert.ok(condition, name);
  console.log('PASS', name);
  pass++;
}
async function state() { return JSON.parse(await run('window.StatLab.getStateJSON()')); }
async function load(json) { assert.ok(await run(`window.StatLab.loadStateJSON(${J(J(json))})`)); }
function columnTable(names, rows) {
  const table = new D.DataTable('column');
  table.setColumns(names);
  table.rows = rows.map((row) => row.map((v) => (v == null ? '' : String(v))));
  table.ensureRows(rows.length + 2);
  return table;
}
function groupedTable(rowTitles, groupNames, cells) {
  const t = new D.DataTable('grouped');
  const nsub = Math.max(...cells.flat().map((c) => c.length));
  t.groupNames = groupNames.slice(); t.nsub = nsub; t.rowTitles = rowTitles.slice();
  t.rows = cells.map((row) => row.flatMap((c) => Array.from({ length: nsub }, (_, k) => (c[k] == null ? '' : String(c[k])))));
  t.ensureRows(cells.length + 2);
  return t;
}
async function fixture(table) { await load({ tables: [table], results: [], graphs: [], counter: 1, active: { view: 'data', id: table.id } }); }
async function openAnalysis(name) {
  await run(`document.querySelector('#nav-tables .nav-item[data-view="data"]').click();
    Array.from(document.querySelectorAll('.view-actions button')).find((button) => button.textContent.includes('Analyze')).click()`);
  await run(`(() => {
    const card = Array.from(document.querySelectorAll('.test-opt')).find((item) => item.querySelector('.t-name').textContent.startsWith(${J(name)}));
    if (!card) throw new Error('Test option not found: ' + ${J(name)});
    card.click();
  })()`);
}
async function choose(selector, value) {
  await run(`(() => {
    const input = document.querySelector(${J(selector)});
    if (!input) throw new Error('No control ' + ${J(selector)});
    if (!Array.from(input.options).some((o) => o.value === ${J(String(value))})) throw new Error(${J(selector)} + ' has no option ' + ${J(String(value))});
    input.value = ${J(String(value))};
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
}
const go = () => run(`document.querySelector('#analyze-go').click()`);
const text = (selector) => run(`(document.querySelector(${J(selector)}) || {}).textContent || ''`);
// Every option of a select: value, text, whether selected.
const optionsOf = (selector) => run(`Array.from(document.querySelectorAll(${J(selector + ' option')})).map((o) => ({ v: o.value, t: o.textContent, s: o.selected }))`);
const selected = (opts) => (opts.find((o) => o.s) || {}).v;
// The element right after the row that holds the select.
const roleUnder = (selectId) => run(`(() => {
  const r = document.getElementById(${J(selectId)}).closest('.opt-row'); const n = r && r.nextElementSibling;
  return n ? { id: n.id, tier: n.dataset.tier || null, text: n.textContent } : null; })()`);
// A "Which method?" disclosure: open or not, its rows and its source links.
const guideOf = (id) => run(`(() => {
  const d = document.getElementById(${J(id)}); if (!d) return null;
  return { open: d.open, summary: d.querySelector('summary').textContent,
    rows: Array.from(d.querySelectorAll('tr')).map((tr) => ({ m: tr.dataset.method, tier: tr.dataset.tier, cells: Array.from(tr.children).map((c) => c.textContent),
      why: (tr.querySelector('.why') || {}).textContent, related: (tr.querySelector('.related') || {}).textContent })),
    values: (d.querySelector('.method-guide-values') || {}).textContent || null,
    links: Array.from(d.querySelectorAll('.reference-list a')).map((a) => a.href) }; })()`);
const openGuideOf = (id) => run(`(() => { const d = document.getElementById(${J(id)}); if (!d.open) d.querySelector('summary').click(); return d.open; })()`);
const url = (id) => new URL(G.REFERENCES[id].url).href;
// UI_EVIDENCE=<dir>: write a PNG of the window at each checkpoint, with `show` scrolled into view.
async function capture(name, show) {
  const dir = process.env.UI_EVIDENCE;
  if (!dir) return;
  if (show) await run(`(() => { const t = document.querySelector(${J(show)}); if (t) t.scrollIntoView({ block: 'start' }); })()`);
  await run('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
  await new Promise((r) => setTimeout(r, 250));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name + '.png'), (await win.webContents.capturePage()).toPNG());
}

// Exactly the recommended method says "(recommended)", and there is one.
function marksRecommended(opts, context) {
  const marked = opts.filter((o) => o.t.endsWith(' (recommended)')).map((o) => o.v);
  const expected = opts.map((o) => o.v).filter((v) => (A.methodRole(context, v) || {}).tier === 'recommended');
  return expected.length === 1 && J(marked) === J(expected);
}
// The line under the select gives the chosen method's role, in words, and why.
function saysRole(line, context, method, id) {
  const r = A.methodRole(context, method);
  return !!r && !!line && line.id === id && line.tier === r.tier && line.text === G.TIERS[r.tier] + '. ' + r.why;
}
// "Which method?" lists the offered methods in their order, each with its role, its reason and
// what it assumes about related comparisons; then the line on independent values; then the
// sources all of these cite.
// `profile` (m3b): one-way ANOVA's roles follow the data (StatAdvice.methodRoles with the table's profile).
function listsRoles(g, context, opts, profile) {
  if (!g || J(g.rows.map((r) => r.m)) !== J(opts.map((o) => o.v))) return false;
  const roles = A.methodRoles(context, opts.map((o) => o.v), profile, profile ? { kind: 'anova' } : {});
  const rowsOk = g.rows.every((r, i) => {
    const role = roles[r.m], rel = G.METHODS[r.m].related;
    return r.tier === role.tier && r.why === role.why && r.related === 'Related comparisons: ' + rel.text
      && J(r.cells) === J([opts[i].t.replace(/ \(recommended\)$/, ''), G.TIERS[role.tier], role.why + 'Related comparisons: ' + rel.text]);
  });
  const refs = [...new Set(g.rows.flatMap((r) => roles[r.m].refs.concat(G.METHODS[r.m].related.refs)).concat(G.INDEPENDENT_VALUES.refs))];
  return rowsOk && g.values === G.INDEPENDENT_VALUES.text && J(g.links) === J(refs.map(url)) && g.links.every((h) => h.startsWith('https://'));
}
// The line right after the role line: what the chosen method assumes about related comparisons.
const relatedAfter = (roleId) => run(`(() => { const r = document.getElementById(${J(roleId)}); const n = r && r.nextElementSibling;
  return n ? { id: n.id, kind: n.dataset.kind || null, text: n.textContent } : null; })()`);
function saysRelated(line, method, id) {
  const r = G.METHODS[method].related;
  return !!line && line.id === id && line.kind === r.kind && line.text === 'Related comparisons. ' + r.text;
}

// Four groups of six (the teaching fixture of the ANOVA checks).
const NAMES = ['Ctrl', 'A', 'B', 'C'];
const ROWS = [[8.8, 11.2, 13.7, 19.9], [12, 8.2, 14.9, 17.3], [10, 12.6, 11.7, 20.5], [7, 13.2, 12.9, 15.5], [11.4, 10, 9.9, 19.3], [10.8, 12, 14.3, 18.5]];
// The teaching fixture's groups as one-way ANOVA's data-aware method roles read them (m3b).
const TEACH_PROFILE = A.profile(NAMES.map((name, i) => ({ name, values: ROWS.map((r) => r[i]) })));

// ---- "Your data" panel: the five example tables of the mockup, as in tests/stat-advice.check.js ----
function seeded(seed) { let s = seed; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; }
function normals(n, mean, sd, seed) {
  const r = seeded(seed); const out = [];
  while (out.length < n) { const u = Math.max(1e-6, r()), v = r(); out.push(+(mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)).toFixed(1)); }
  return out;
}
const DC = {
  four4: { names: ['Ctrl', 'Drug A', 'Drug B', 'Drug C'], cols: [[10.2, 11.8, 9.6, 12.4], [12.9, 14.1, 11.7, 13.6], [15.8, 13.2, 17.1, 14.9], [18.7, 16.2, 21.4, 19.3]] },
  two3: { names: ['WT', 'KO'], cols: [[3.4, 3.7, 3.5], [12.3, 13.4, 13.3]] },
  unequal: { names: ['Ctrl', 'Drug A', 'Drug B', 'Drug C'], cols: [normals(12, 10, 1, 7), normals(9, 12, 1.3, 11), normals(12, 13, 2.6, 23), normals(7, 16, 4.2, 5)] },
  normalized: { names: ['Ctrl', 'Drug A', 'Drug B'], cols: [[100, 100, 100, 100, 100], [118, 131, 109, 124, 127], [92, 104, 88, 97, 101]] },
};
// The 2 × 2 Grouped example, 4 per cell: rows WT, KO; column groups Veh, Drug.
const GROUPED = [[[4.1, 5.0, 4.4, 3.8], [6.2, 7.1, 5.9, 6.8]], [[4.3, 3.9, 5.1, 4.6], [9.8, 11.2, 10.4, 9.1]]];
const fromCols = (cols) => Array.from({ length: Math.max(...cols.map((c) => c.length)) }, (_, r) => cols.map((c) => (c[r] == null ? null : c[r])));
const dcTable = (fx) => columnTable(fx.names, fromCols(fx.cols));
const dcGroups = (fx, idx) => (idx || fx.cols.map((_, i) => i)).map((i) => ({ name: fx.names[i], values: fx.cols[i] }));
// The grouped cells as the panel reads them: column group outer, row inner (groupedUnits' order).
const groupedCells = (cells, rows, cols) => cols.flatMap((cn, j) => rows.map((rn, i) => ({ name: cn + ' · ' + rn, values: cells[i][j] })));
const fmt2 = (v) => (+v.toFixed(2)).toString();
function factsOf(pr) {
  const sds = pr.sds.filter((s) => s != null), lo = fmt2(Math.min(...sds)), hi = fmt2(Math.max(...sds));
  return ` · SDs ${lo} to ${hi}`;
}
// What the panel shows: whether it is the first option, the facts line, every finding line (id,
// level, text after the icon) in order, the floor line, and the Sources links.
const panelOf = () => run(`(() => {
  const p = document.getElementById('analyze-data-check'); if (!p) return null;
  const line = (f) => ({ id: f.dataset.id, level: f.dataset.level, icon: f.querySelector('.finding-icon').textContent, text: f.querySelector('.finding-text').textContent, bold: (f.querySelector('.finding-text b') || {}).textContent || '' });
  const s = document.getElementById('analyze-data-sources');
  return { first: document.getElementById('analyze-opts').firstElementChild === p, label: p.getAttribute('aria-label'), title: (p.querySelector('h4') || {}).textContent,
    facts: (document.getElementById('analyze-data-n') || {}).textContent,
    findings: Array.from(p.querySelectorAll('.finding')).map(line),
    floor: document.getElementById('analyze-data-floor') ? line(document.getElementById('analyze-data-floor')) : null,
    floorLast: !document.getElementById('analyze-data-floor') || Array.from(p.querySelectorAll('.finding')).pop().id === 'analyze-data-floor',
    sources: s ? { open: s.open, summary: s.querySelector('summary').textContent, links: Array.from(s.querySelectorAll('a')).map((a) => a.href) } : null,
    html: Array.from(p.querySelectorAll('.finding-text')).some((t) => t.querySelector(':not(b)')),
    // Anything drawn besides the head, the findings and Sources (a stray text null, for one).
    stray: Array.from(p.childNodes).filter((c) => !(c.nodeType === 1 && (c.matches('.data-check-head, #analyze-data-test, .finding, #analyze-data-questions, #analyze-data-sources')))).map((c) => c.textContent) }; })()`);
const ICON = { care: '⚠️', cannot: '⛔', info: 'ℹ️' };
// The panel draws exactly what StatAdvice.checks returns, in its order, the floor line last, and
// Sources lists the union of the findings' refs.
function drawsChecks(panel, findings) {
  if (!panel || !panel.first || panel.label !== 'Your data' || panel.title !== 'Your data' || panel.html || !panel.floorLast || panel.stray.length) return false;
  const want = findings.filter((f) => f.id !== 'floor').concat(findings.filter((f) => f.id === 'floor'));
  const same = panel.findings.length === want.length && panel.findings.every((f, i) => f.id === want[i].id && f.level === want[i].level
    && f.icon === ICON[want[i].level] && f.text === want[i].lead + want[i].text && f.bold === want[i].lead);
  const refs = [...new Set(findings.flatMap((f) => f.refs))];
  const fl = findings.find((f) => f.id === 'floor');
  return same && (fl ? !!panel.floor && panel.floor.level === fl.level : panel.floor === null)
    && (refs.length ? !!panel.sources && !panel.sources.open && panel.sources.summary === 'Sources' && J(panel.sources.links) === J(refs.map(url)) : panel.sources === null);
}
const idsOf = (panel) => panel.findings.map((f) => f.id + ':' + f.level).join(' ');
const box = (selector) => run(`(() => { const r = document.querySelector(${J(selector)}).getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10); })()`);
const floorLines = () => run(`(() => { const t = document.querySelector('#analyze-data-floor .finding-text'); return t ? Math.round(t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight)) : 0; })()`);
// #analyze-opts children (tag#id.class) of the kinds without a panel, recorded on the old tree (02976ad).
const OLD_NO_PANEL = {"four4/variance":["section.variance-check","details.help"],"four4/normality":["div.note","details.help"],"four4/grubbs":["div.opt-row","details.help"],"four4/descriptive":["details.help"],"two3/variance":["section.variance-check","details.help"],"two3/normality":["div.note","details.help"],"two3/grubbs":["div.opt-row","details.help"],"two3/descriptive":["details.help"],"one/normality":["div.note","details.help"],"one/grubbs":["div.opt-row","details.help"],"one/descriptive":["details.help"],"grouped/normality":["div.note","details.help"],"grouped/grubbs":["div.opt-row","details.help"],"grouped/descriptive":["details.help"],"xy/regression":["div.opt-row","div.note","details.help"],"xy/pearson":["div.opt-row","div.note","details.help"],"xy/spearman":["div.opt-row","div.note","details.help"],"xy/descriptive":["details.help"],"survival/survival":["details.help"]};
// Lognormal data (project version 27) puts a Test for choice above the normality note, and the note
// gains an id; for Normal it keeps its 02976ad words (checked in the loop). Every other kind stays as
// recorded at 02976ad.
const LOGNORMAL_NORMALITY = ['div.opt-row', 'div#analyze-normality-note.note', 'details.help'];
const NORMALITY_NOTE_02976AD = 'Runs Shapiro-Wilk, D’Agostino-Pearson and Anderson-Darling on each group.';
const expectedNoPanel = (key) => (key.endsWith('/normality') && JSON.stringify(OLD_NO_PANEL[key]) === JSON.stringify(['div.note', 'details.help']) ? LOGNORMAL_NORMALITY : OLD_NO_PANEL[key]);
const childrenOf = () => run(`Array.from(document.getElementById('analyze-opts').children).map((c) => c.tagName.toLowerCase() + (c.id ? '#' + c.id : '') + (c.className ? '.' + c.className.split(' ').join('.') : ''))`);
function typedTable(type, names, rows) {
  const t = new D.DataTable(type);
  t.setColumns(names);
  t.rows = rows.map((row) => row.map((v) => (v == null ? '' : String(v))));
  t.ensureRows(rows.length + 2);
  return t;
}
// The saved specs of these two runs on the old tree (02976ad), with the same dialog steps.
const OLD_SPECS = { anova: { kind: 'anova', posthoc: 'tukey' }, kruskal: { kind: 'kruskal', pairs: [[0, 1]], posthoc: 'sidak', pairtest: 'mannwhitney' } };

app.whenReady().then(async () => {
  win = new BrowserWindow({
    show: false, width: 1320, height: 900,
    webPreferences: { contextIsolation: true, spellcheck: false, backgroundThrottling: false },
  });
  const pageErrors = [];
  win.webContents.on('console-message', (details) => { if (details.level === 'error') pageErrors.push(details.message); });
  await win.loadFile(path.join(root, 'index.html'));

  // ---- one-way ANOVA ----
  await fixture(columnTable(NAMES, ROWS));
  const untouched = await state();
  await openAnalysis('One-way ANOVA');
  let opts = await optionsOf('#analyze-method');
  // M4: a new ordinary ANOVA lists the pooled-SD methods only (Welch's ANOVA lists the others).
  ok('one-way, every pair: a new ordinary ANOVA lists the methods in their order, without the unequal-SD ones', J(opts.map((o) => o.v)) === J(A.comparisonMethods('anova', 'all', { equalSD: true })));
  ok('one-way, every pair: only Tukey says (recommended), and it is still the default',
    marksRecommended(opts, 'all') && opts[0].t === 'Tukey (recommended)' && selected(opts) === 'tukey');
  ok('right under Method: Tukey is recommended, and why', saysRole(await roleUnder('analyze-method'), 'all', 'tukey', 'analyze-method-role'));
  ok('right under its role: what Tukey assumes about related comparisons', saysRelated(await relatedAfter('analyze-method-role'), 'tukey', 'analyze-method-related'));
  for (const [m, tier] of [['snk', 'avoid'], ['lsd', 'care'], ['holm-sidak', 'acceptable'], ['bonferroni', 'acceptable']]) {
    await choose('#analyze-method', m);
    ok(`one-way ${m}: the line under Method says “${G.TIERS[tier]}” and why`, A.methodRole('all', m).tier === tier && saysRole(await roleUnder('analyze-method'), 'all', m, 'analyze-method-role'));
    ok(`one-way ${m}: then what it assumes about related comparisons`, saysRelated(await relatedAfter('analyze-method-role'), m, 'analyze-method-related'));
  }
  let g = await guideOf('analyze-method-guide');
  ok('“Which method?” starts closed and lists every offered method, in order, with its role, reason and sources',
    !!g && !g.open && g.summary === 'Which method? · published guidance' && listsRoles(g, 'all', opts, TEACH_PROFILE));
  await openGuideOf('analyze-method-guide');
  await choose('#analyze-method', 'tukey');
  ok('“Which method?” stays open when the method changes', (await guideOf('analyze-method-guide')).open === true);
  await capture('a1-oneway-every-pair-which-method-open', '#analyze-method');
  await choose('#analyze-family', 'control');
  opts = await optionsOf('#analyze-method');
  ok('each vs a control: Dunnett is recommended and is the default',
    marksRecommended(opts, 'control') && selected(opts) === 'dunnett' && saysRole(await roleUnder('analyze-method'), 'control', 'dunnett', 'analyze-method-role'));
  ok('each vs a control: “Which method?” follows the family', listsRoles(await guideOf('analyze-method-guide'), 'control', opts, TEACH_PROFILE));
  await choose('#analyze-family', 'custom');
  opts = await optionsOf('#analyze-method');
  ok('chosen pairs: Šídák is recommended and is the default', marksRecommended(opts, 'custom') && selected(opts) === 'sidak'
    && saysRole(await roleUnder('analyze-method'), 'custom', 'sidak', 'analyze-method-role'));
  await choose('#analyze-family', 'trend');
  ok('test for trend: no method, so no role line and no table',
    await run(`!document.getElementById('analyze-method-role') && !document.getElementById('analyze-method-guide')`));
  ok('the one-way ANOVA guidance lists its sources, as links',
    J(await run(`Array.from(document.querySelectorAll('#analyze-opts details.help .test-sources a')).map((a) => a.href)`)) === J(G.TESTS.anova.refs.map(url)));
  await run(`document.querySelector('#modal-analyze .modal-foot [data-close]').click()`);
  ok('looking at the guidance and cancelling changes nothing in the project', J(await state()) === J(untouched));

  await openAnalysis('One-way ANOVA');
  await openGuideOf('analyze-method-guide');
  await choose('#analyze-method', 'holm-sidak');
  await go();
  let s = await state();
  ok('a run with “Which method?” open saves the analysis and no dialog state; no name says (recommended)',
    s.results.length === 1 && s.results[0].spec.posthoc === 'holm-sidak' && !J(s).includes('_methodGuideOpen') && !J(s).includes('(recommended)'));

  // ---- repeated measures, rank and permutation tests ----
  await fixture(columnTable(NAMES, ROWS));
  await openAnalysis('Repeated-measures ANOVA');
  opts = await optionsOf('#analyze-method');
  ok('repeated-measures ANOVA, every pair: Tukey is recommended and is the default', marksRecommended(opts, 'all') && selected(opts) === 'tukey');
  await openAnalysis('Kruskal-Wallis');
  opts = await optionsOf('#analyze-method');
  ok('Kruskal-Wallis: Holm-Šídák is recommended and is the default',
    marksRecommended(opts, 'rank') && selected(opts) === 'holm-sidak' && saysRole(await roleUnder('analyze-method'), 'rank', 'holm-sidak', 'analyze-method-role'));
  ok('Kruskal-Wallis: Holm-Šídák’s line names Holm-Bonferroni as the choice that assumes nothing, then gives Holm-Šídák’s condition',
    (await roleUnder('analyze-method')).text.endsWith(' Holm-Bonferroni assumes nothing, for almost the same power.') && saysRelated(await relatedAfter('analyze-method-role'), 'holm-sidak', 'analyze-method-related'));
  ok('Kruskal-Wallis: “Which method?” lists the corrections offered after a rank test', listsRoles(await guideOf('analyze-method-guide'), 'rank', opts));
  await choose('#analyze-method', 'none');
  ok('Kruskal-Wallis, uncorrected Dunn’s: use with care', saysRole(await roleUnder('analyze-method'), 'rank', 'none', 'analyze-method-role'));
  await choose('#analyze-family', 'custom');
  opts = await optionsOf('#analyze-method');
  ok('Kruskal-Wallis, chosen pairs: Šídák is recommended and is the default', marksRecommended(opts, 'rank-custom') && selected(opts) === 'sidak');
  await openAnalysis('Friedman test');
  opts = await optionsOf('#analyze-method');
  ok('Friedman: Holm-Šídák is recommended and is the default', marksRecommended(opts, 'rank') && selected(opts) === 'holm-sidak');
  await openAnalysis('Permutation ANOVA');
  opts = await optionsOf('#analyze-method');
  ok('permutation ANOVA: Holm-Šídák is recommended and is the default', marksRecommended(opts, 'perm') && selected(opts) === 'holm-sidak'
    && saysRole(await roleUnder('analyze-method'), 'perm', 'holm-sidak', 'analyze-method-role'));
  ok('permutation ANOVA: Holm-Šídák’s line names Holm-Bonferroni as the choice that assumes nothing, then gives Holm-Šídák’s condition',
    (await roleUnder('analyze-method')).text.endsWith(' Holm-Bonferroni assumes nothing, for almost the same power.') && saysRelated(await relatedAfter('analyze-method-role'), 'holm-sidak', 'analyze-method-related'));
  ok('permutation ANOVA: the guidance says per-pair tests may not reach P < 0.05 with 4 per group',
    (await text('#analyze-opts details.help')).includes('With 4 per group, the comparison of a pair cannot reach P < 0.05 once two or more pairs are corrected.'));
  await run(`document.querySelector('#modal-analyze .modal-foot [data-close]').click()`);

  // ---- two-way ANOVA: the recommendation follows how many means each set compares ----
  await fixture(groupedTable(['WT', 'KO'], ['Veh', 'Drug'], [[[1, 2, 3], [4, 5, 6]], [[2, 3, 4], [6, 7, 9]]]));
  await openAnalysis('Two-way ANOVA');
  opts = await optionsOf('#analyze-phmethod');
  ok('two-way: the methods and their order are unchanged', J(opts.map((o) => o.v)) === J(A.TWO_WAY_METHODS));
  ok('two-way 2 × 2, two means per set: Šídák is recommended and is the default',
    marksRecommended(opts, 'twoway-independent') && selected(opts) === 'sidak' && saysRole(await roleUnder('analyze-phmethod'), 'twoway-independent', 'sidak', 'analyze-phmethod-role'));
  ok('two-way: under the role, what Šídák assumes about related comparisons', saysRelated(await relatedAfter('analyze-phmethod-role'), 'sidak', 'analyze-phmethod-related'));
  ok('two-way: “Which method?” lists every method with its role', listsRoles(await guideOf('analyze-phmethod-guide'), 'twoway-independent', opts));
  await fixture(groupedTable(['WT', 'KO'], ['Veh', 'Low', 'High'], [[[1, 2, 3], [4, 5, 6], [7, 8, 9]], [[2, 3, 4], [6, 7, 9], [9, 10, 12]]]));
  await openAnalysis('Two-way ANOVA');
  opts = await optionsOf('#analyze-phmethod');
  // A new two-way analysis preselects the recommended method and follows Compare until the
  // user picks one (the user's decision: Tukey when a set compares three or more means).
  ok('two-way 2 × 3, three column groups within each row: Tukey is recommended and preselected',
    marksRecommended(opts, 'twoway-pairs') && opts.find((o) => o.v === 'tukey').t === 'Tukey (recommended)' && selected(opts) === 'tukey'
    && saysRole(await roleUnder('analyze-phmethod'), 'twoway-pairs', 'tukey', 'analyze-phmethod-role'));
  ok('two-way 2 × 3: under the role, what Tukey assumes about related comparisons', saysRelated(await relatedAfter('analyze-phmethod-role'), 'tukey', 'analyze-phmethod-related'));
  await capture('a2-twoway-2x3-within-rows', '#analyze-phmethod');
  await choose('#analyze-phdir', 'rowsWithinCol');
  opts = await optionsOf('#analyze-phmethod');
  ok('two-way 2 × 3, two rows within each column group: Šídák is recommended and preselected again',
    marksRecommended(opts, 'twoway-independent') && selected(opts) === 'sidak');
  await choose('#analyze-phdir', 'cells');
  opts = await optionsOf('#analyze-phmethod');
  ok('two-way 2 × 3, every cell vs every cell: Tukey', marksRecommended(opts, 'twoway-pairs') && selected(opts) === 'tukey');
  await choose('#analyze-phdir', 'simpleBoth');
  opts = await optionsOf('#analyze-phmethod');
  ok('two-way 2 × 3, both simple effects: Šídák, with one family across both directions',
    marksRecommended(opts, 'twoway-joined') && selected(opts) === 'sidak' && (await run(`document.querySelector('#analyze-phfamily').value`)) === 'all'
    && saysRole(await roleUnder('analyze-phmethod'), 'twoway-joined', 'sidak', 'analyze-phmethod-role'));
  await choose('#analyze-phdir', 'colsWithinRow');
  await choose('#analyze-phmethod', 'holm-sidak');
  await choose('#analyze-phdir', 'rowsWithinCol');
  await choose('#analyze-phdir', 'colsWithinRow');
  ok('a method the user picked stays when Compare changes', selected(await optionsOf('#analyze-phmethod')) === 'holm-sidak');
  ok('two-way: the related-comparisons line follows the method picked', saysRelated(await relatedAfter('analyze-phmethod-role'), 'holm-sidak', 'analyze-phmethod-related'));
  await run(`document.querySelector('#modal-analyze .modal-foot [data-close]').click()`);
  await openAnalysis('Two-way ANOVA');
  await go();
  s = await state();
  ok('a new two-way analysis of the 2 × 3 table, all defaults, is stored with Tukey',
    s.results.length === 1 && s.results[0].spec.phmethod === 'tukey' && s.results[0].spec.phdir === 'colsWithinRow');

  // ---- multiple t tests ----
  await fixture(groupedTable(['CD45', 'CD31', 'CD140a'], ['Ctr', 'Spn'], [[[1, 2, 1.5], [7, 5, 6]], [[3, 2.5, 2], [2.8, 3.1, 2.2]], [[4, 5, 4.5], [8, 9, 7.5]]]));
  await openAnalysis('Multiple t tests');
  opts = await optionsOf('#analyze-mt-correction');
  ok('multiple t tests: Holm-Šídák is recommended, as before, and is the default',
    marksRecommended(opts, 'rows') && opts[0].t === 'Holm-Šídák (recommended)' && selected(opts) === 'holm-sidak' && J(opts.map((o) => o.v)) === J(A.ROW_CORRECTIONS));
  ok('multiple t tests: the role line sits right under the correction', saysRole(await roleUnder('analyze-mt-correction'), 'rows', 'holm-sidak', 'analyze-mt-correction-role'));
  ok('multiple t tests: under the role, what Holm-Šídák assumes about related comparisons', saysRelated(await relatedAfter('analyze-mt-correction-role'), 'holm-sidak', 'analyze-mt-correction-related'));
  await choose('#analyze-mt-correction', 'fdr-bh');
  ok('multiple t tests, FDR: for screening many rows', saysRole(await roleUnder('analyze-mt-correction'), 'rows', 'fdr-bh', 'analyze-mt-correction-role'));
  ok('multiple t tests, FDR: Benjamini-Hochberg needs independent or positively dependent tests', saysRelated(await relatedAfter('analyze-mt-correction-role'), 'fdr-bh', 'analyze-mt-correction-related'));
  await choose('#analyze-mt-correction', 'none');
  ok('multiple t tests, no correction: use with care', saysRole(await roleUnder('analyze-mt-correction'), 'rows', 'none', 'analyze-mt-correction-role'));
  ok('multiple t tests: “Which method?” lists all eight corrections', listsRoles(await guideOf('analyze-mt-correction-guide'), 'rows', opts));
  await capture('a3-multi-t-no-correction', '#analyze-mt-correction');
  await run(`document.querySelector('#modal-analyze .modal-foot [data-close]').click()`);

  // ---- two-group guidance and the guide ----
  await fixture(columnTable(['Ctrl', 'Treated'], [[3.4, 1234.5], [3.7, 1335.7], [3.5, 1334.8]]));
  await openAnalysis('Mann-Whitney U');
  ok('Mann-Whitney: the guidance gives the smallest P with 3 per group and lists its sources',
    (await text('#analyze-opts details.help')).includes('with 3 per group the smallest possible P is 0.10')
    && J(await run(`Array.from(document.querySelectorAll('#analyze-opts details.help .test-sources a')).map((a) => a.href)`)) === J(G.TESTS.mannwhitney.refs.map(url)));
  await run(`document.querySelector('#modal-analyze .modal-foot [data-close]').click()`);
  await run('window.StatLab.openGuide()');
  // m3c: with a Column table active the guide reads it; the tree is behind "Answer for other data instead".
  ok('the guide on a Column table offers “Answer for other data instead”', await run(`!!document.getElementById('guide-generic')`));
  await run(`document.getElementById('guide-generic').click()`);
  for (const label of ['Compare groups or conditions', 'Three or more groups, one factor', 'Independent groups']) {
    await run(`Array.from(document.querySelectorAll('#guide-body .guide-opt')).find((o) => o.querySelector('.g-main').textContent === ${J(label)}).click()`);
  }
  const hint = await text('#guide-body');
  await capture('a4-guide-three-or-more-groups');
  ok('the guide: with fewer than 6 values per group the data cannot show whether they are normal', hint.includes('With fewer than 6 values per group the data cannot show whether they are normal'));
  ok('the guide: consider logs first, and Dunn’s test can reach significance where per-pair rank tests cannot',
    hint.includes('consider analyzing their logs') && hint.includes('Dunn’s test ranks all groups together'));

  // ---- "Your data": the panel at the top of the options (variant A of the mockup) ----
  const close = () => run(`document.querySelector('#modal-analyze .modal-foot [data-close]').click()`);
  const RANK_SPEC = { family: 'all', method: 'holm-sidak', pairtest: 'dunn' };
  const colFacts = (pr) => `${pr.k} groups · n = ${pr.ns.join(', ')}` + factsOf(pr);
  // four groups of 4
  await fixture(dcTable(DC.four4));
  await openAnalysis('Kruskal-Wallis');
  let panel = await panelOf();
  let pr = A.profile(dcGroups(DC.four4));
  ok('your data, four groups of 4, Kruskal-Wallis: the first option, titled, with the facts line', !!panel && panel.first && panel.facts === colFacts(pr) && panel.facts.startsWith('4 groups · n = 4, 4, 4, 4 · SDs '));
  ok('your data, four groups of 4, Kruskal-Wallis: small n, family size and a reachable floor, as StatAdvice.checks',
    drawsChecks(panel, A.checks(pr, Object.assign({ kind: 'kruskal' }, RANK_SPEC))) && idsOf(panel) === 'small-n:care family-size:info floor:info');
  await capture('p1-four4-kruskal', '#analyze-data-check');
  await choose('#analyze-pairtest', 'mannwhitney');
  panel = await panelOf();
  ok('your data, four groups of 4: a Mann-Whitney test for each pair, every pair, cannot reach P < 0.05',
    panel.floor.level === 'cannot' && drawsChecks(panel, A.checks(pr, Object.assign({ kind: 'kruskal' }, RANK_SPEC, { pairtest: 'mannwhitney' }))));
  await choose('#analyze-family', 'custom');
  const customMethod = A.comparisonMethods('kruskal', 'custom')[0];
  ok('your data: choosing specific comparisons with none ticked is every pair, still cannot',
    drawsChecks(await panelOf(), A.checks(pr, { kind: 'kruskal', family: 'custom', pairs: [], method: customMethod, pairtest: 'mannwhitney' })) && (await panelOf()).floor.level === 'cannot');
  await run(`document.querySelector('#analyze-opts label.ctrl-row input').click()`);
  panel = await panelOf();
  ok('your data: one chosen pair turns the floor line reachable, in place',
    panel.floor.level === 'info' && drawsChecks(panel, A.checks(pr, { kind: 'kruskal', family: 'custom', pairs: [[0, 1]], method: customMethod, pairtest: 'mannwhitney' })));
  await choose('#analyze-family', 'all');
  ok('your data: back to every pair, cannot again', (await panelOf()).floor.level === 'cannot');
  await choose('#analyze-pairtest', 'dunn');
  ok('your data: switching the comparison test to Dunn’s turns the floor line reachable', (await panelOf()).floor.level === 'info'
    && drawsChecks(await panelOf(), A.checks(pr, Object.assign({ kind: 'kruskal' }, RANK_SPEC))));
  // Method: from a reachable two-line floor line to a three-line “cannot”; the Method select stays put.
  await choose('#analyze-pairtest', 'mannwhitney');
  await choose('#analyze-method', 'none');
  // From the top of the dialog body: scrolled to its end, the body clamps its scroll when the notes
  // under Method get shorter, which moves the select by itself (as at 02976ad, without the panel).
  await run(`document.querySelector('#modal-analyze .modal-body').scrollTop = 0`);
  const methodBefore = await box('#analyze-method'), linesBefore = await floorLines(), floorBefore = (await panelOf()).floor;
  await choose('#analyze-method', 'bonferroni');
  const methodAfter = await box('#analyze-method'), linesAfter = await floorLines(), floorAfter = (await panelOf()).floor;
  const fNone = A.floor({ kind: 'kruskal', ns: pr.ns, family: 'all', method: 'none', pairtest: 'mannwhitney' });
  const fBonf = A.floor({ kind: 'kruskal', ns: pr.ns, family: 'all', method: 'bonferroni', pairtest: 'mannwhitney' });
  ok('your data: changing Method updates the floor line’s number (Node’s floor for each method)',
    floorBefore.level === 'info' && floorBefore.text.includes('is ' + A.fmtP(fNone.smallestAdjusted) + ',') && floorAfter.level === 'cannot' && floorAfter.text.includes('Smallest possible P ' + A.fmtP(fBonf.smallestAdjusted) + ',')
    && fNone.smallestAdjusted !== fBonf.smallestAdjusted);
  ok(`your data: a longer floor line (${linesBefore} → ${linesAfter} lines) does not move the Method select`, linesAfter > linesBefore && J(methodBefore) === J(methodAfter));
  await close();
  // two groups of 3
  await fixture(dcTable(DC.two3));
  await openAnalysis('Mann-Whitney U');
  panel = await panelOf(); pr = A.profile(dcGroups(DC.two3));
  ok('your data, two groups of 3, Mann-Whitney: small n, no route and the floor, as StatAdvice.checks',
    panel.facts === colFacts(pr) && drawsChecks(panel, A.checks(pr, { kind: 'mannwhitney' })) && idsOf(panel) === 'small-n:care no-route:cannot floor:cannot');
  await capture('p2-two3-mannwhitney', '#analyze-data-check');
  await openAnalysis('Unpaired t test');
  panel = await panelOf();
  ok('your data, two groups of 3, unpaired t test: no floor line for a t test', drawsChecks(panel, A.checks(pr, { kind: 'unpaired-t' })) && idsOf(panel) === 'small-n:care no-route:cannot');
  await close();
  // four groups of 12 with unequal n and SDs; a two-group test reads only its two columns
  await fixture(dcTable(DC.unequal));
  await openAnalysis('One-way ANOVA');
  panel = await panelOf(); pr = A.profile(dcGroups(DC.unequal));
  ok('your data, unequal n and SDs, one-way ANOVA: as StatAdvice.checks', panel.facts === colFacts(pr) && drawsChecks(panel, A.checks(pr, { kind: 'anova', family: 'all', method: 'tukey' })));
  await capture('p3-unequal-anova', '#analyze-data-check');
  await openAnalysis('Kruskal-Wallis');
  ok('your data, unequal n and SDs, Kruskal-Wallis: as StatAdvice.checks', drawsChecks(await panelOf(), A.checks(pr, Object.assign({ kind: 'kruskal' }, RANK_SPEC))));
  await choose('#analyze-family', 'control');
  await choose('#analyze-control', 3);
  ok('your data: the control column is read in place (each vs Drug C)', drawsChecks(await panelOf(), A.checks(pr, { kind: 'kruskal', family: 'control', control: 3, method: A.comparisonMethods('kruskal', 'control')[0], pairtest: 'dunn' })));
  await openAnalysis('Mann-Whitney U');
  await choose('#analyze-pair-b', 3);
  panel = await panelOf();
  const pairPr = A.profile(dcGroups(DC.unequal, [0, 3]));
  ok('your data, Mann-Whitney of Ctrl vs Drug C on a four-column table: only the two chosen columns',
    panel.facts === `2 groups · n = ${pairPr.ns.join(', ')}` + factsOf(pairPr) && pairPr.ns.join() === '12,7' && drawsChecks(panel, A.checks(pairPr, { kind: 'mannwhitney' })));
  await close();
  // a normalized control column
  await fixture(dcTable(DC.normalized));
  await openAnalysis('One-way ANOVA');
  panel = await panelOf(); pr = A.profile(dcGroups(DC.normalized));
  ok('your data, normalized control: the column with no spread, as StatAdvice.checks',
    panel.facts === colFacts(pr) && drawsChecks(panel, A.checks(pr, { kind: 'anova', family: 'all', method: 'tukey' })) && panel.findings.some((f) => f.id === 'constant-group'));
  await capture('p4-normalized-anova', '#analyze-data-check');
  await close();
  // matched columns: complete pairs only
  await fixture(columnTable(['Pre', 'Post', 'Late'], [[5, null, 1], [6, 7, 2], [7, 9, 3], [8, 10, 4]]));
  await openAnalysis('Paired t test');
  pr = A.profile([{ name: 'Pre', values: [6, 7, 8] }, { name: 'Post', values: [7, 9, 10] }]);
  // (m3b: the facts line of a matched two-column test counts pairs.)
  ok('your data, paired t test: only the complete pairs of the two chosen columns', (await panelOf()).facts === '3 pairs' + factsOf(pr) && drawsChecks(await panelOf(), A.checks(pr, { kind: 'paired-t' })));
  await close();
  // sample IDs from the table
  const withIds = dcTable(DC.four4); withIds.sampleIds = ['m1', 'm1', 'm2', 'm3'];
  await fixture(withIds);
  await openAnalysis('One-way ANOVA');
  ok('your data: a sample ID used twice is found from the table’s IDs',
    drawsChecks(await panelOf(), A.checks(A.profile(dcGroups(DC.four4), { sampleIds: ['m1', 'm1', 'm2', 'm3'] }), { kind: 'anova', family: 'all', method: 'tukey' })) && (await panelOf()).findings.some((f) => f.id === 'duplicate-ids'));
  await close();
  // the 2 × 2 Grouped table, 4 per cell: two-way ANOVA and Scheirer-Ray-Hare
  await fixture(groupedTable(['WT', 'KO'], ['Veh', 'Drug'], GROUPED));
  await openAnalysis('Two-way ANOVA');
  pr = A.profile(groupedCells(GROUPED, ['WT', 'KO'], ['Veh', 'Drug']));
  panel = await panelOf();
  ok('your data, 2 × 2 Grouped, two-way ANOVA: cells facts line and the small-sample finding', panel.facts === '2 × 2 cells · n = 4 per cell' + factsOf(pr)
    && drawsChecks(panel, A.checks(pr, { kind: 'twoway', grouped: true })) && idsOf(panel) === 'small-n:care');
  await capture('p5-grouped-twoway', '#analyze-data-check');
  await openAnalysis('Scheirer-Ray-Hare');
  panel = await panelOf();
  const srhChecks = A.checks(pr, { kind: 'srh', grouped: true, cells: [[4, 4], [4, 4]] });
  ok('your data, 2 × 2 Grouped, Scheirer-Ray-Hare: cells line, small n and each effect’s smallest P, as StatAdvice.checks',
    panel.facts === '2 × 2 cells · n = 4 per cell' + factsOf(pr) && drawsChecks(panel, srhChecks)
    && idsOf(panel) === 'small-n:care srh-power:care srh-interaction:care srh-logs:info floor:' + srhChecks.find((f) => f.id === 'floor').level
    && panel.floor.text.includes('the row factor ') && panel.floor.text.includes('the interaction '));
  // The three sentences the user approved (decisions.md, “The Scheirer–Ray–Hare card and panel”), verbatim.
  ok('your data, Scheirer-Ray-Hare: the three approved sentences, verbatim', J(panel.findings.filter((f) => f.id.startsWith('srh-')).map((f) => f.text)) === J([
    'When the other factor also changes the values, this test becomes much less likely to detect an effect, including the interaction. Two-way ANOVA keeps its power.',
    'A non-significant interaction here is weak evidence that there is none: with main effects present, this test almost never reports an interaction.',
    'For skewed values such as concentrations, two-way ANOVA on log values is the usual route. With equal group sizes, ANOVA tolerates moderate non-normality.']));
  await capture('p6-grouped-srh', '#analyze-data-check');
  await close();
  // Multiple t tests: 6 rows, 2 column groups, 3 replicates
  const mtCells = (reps) => Array.from({ length: 6 }, (_, i) => [Array.from({ length: reps }, (_, k) => 10 + i + k * 0.7), Array.from({ length: reps }, (_, k) => 14 + i + k * 0.9)]);
  const mtRows = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6'];
  const mtItems = (cells, rows) => rows.map((i) => ({ label: mtRows[i], aName: 'Ctr', bName: 'Spn', a: cells[i][0], b: cells[i][1] }));
  const mt3 = mtCells(3);
  await fixture(groupedTable(mtRows, ['Ctr', 'Spn'], mt3));
  await openAnalysis('Multiple t tests');
  await choose('#analyze-mt-test', 'mannwhitney');
  panel = await panelOf();
  let rp = A.rowsProfile(mtItems(mt3, [0, 1, 2, 3, 4, 5]), 'mannwhitney');
  ok('your data, multiple Mann-Whitney tests, 6 rows of 3: cannot reach P < 0.05, as StatAdvice.checks',
    panel.facts === '6 rows tested · n = 3 per group in each row' && panel.floor.level === 'cannot' && drawsChecks(panel, A.checks(rp, { kind: 'multi-t', pairtest: 'mannwhitney', method: 'holm-sidak' })));
  await capture('p7-multi-t-3-mannwhitney', '#analyze-data-check');
  await choose('#analyze-mt-test', 'welch');
  panel = await panelOf();
  rp = A.rowsProfile(mtItems(mt3, [0, 1, 2, 3, 4, 5]), 'welch');
  ok('your data, multiple t tests with Welch’s t test: no floor line', panel.floor === null && drawsChecks(panel, A.checks(rp, { kind: 'multi-t', pairtest: 'welch', method: 'holm-sidak' })));
  await close();
  const mt4 = mtCells(4);
  await fixture(groupedTable(mtRows, ['Ctr', 'Spn'], mt4));
  await openAnalysis('Multiple t tests');
  await choose('#analyze-mt-test', 'mannwhitney');
  await run(`document.getElementById('analyze-mt-none').click()`);
  ok('your data, no row ticked: “0 rows tested” and no findings', (await panelOf()).facts === '0 rows tested' && (await panelOf()).findings.length === 0 && (await panelOf()).stray.length === 0);
  await run(`document.getElementById('analyze-mt-on-0').click()`);
  panel = await panelOf();
  ok('your data, 4 per group, one ticked row: reachable', panel.facts === '1 row tested · n = 4 per group in each row' && panel.floor.level === 'info'
    && drawsChecks(panel, A.checks(A.rowsProfile(mtItems(mt4, [0]), 'mannwhitney'), { kind: 'multi-t', pairtest: 'mannwhitney', method: 'holm-sidak' })));
  const tickBefore = await box('#analyze-mt-on-1'), tickLinesBefore = await floorLines();
  await run(`document.getElementById('analyze-mt-on-1').click()`);
  const tickAfter = await box('#analyze-mt-on-1'), tickLinesAfter = await floorLines();
  panel = await panelOf();
  ok('your data, a second ticked row turns the floor line to cannot; unticked rows are not counted',
    panel.facts === '2 rows tested · n = 4 per group in each row' && panel.floor.level === 'cannot'
    && drawsChecks(panel, A.checks(A.rowsProfile(mtItems(mt4, [0, 1]), 'mannwhitney'), { kind: 'multi-t', pairtest: 'mannwhitney', method: 'holm-sidak' })));
  ok(`your data: the tick box does not move when the floor line grows (${tickLinesBefore} → ${tickLinesAfter} lines)`, tickLinesAfter > tickLinesBefore && J(tickBefore) === J(tickAfter));
  await close();
  // kinds without a panel: #analyze-opts holds exactly what it held at 02976ad
  const NO_PANEL_FIXTURES = {
    four4: () => dcTable(DC.four4), two3: () => dcTable(DC.two3), one: () => columnTable(['Ratio'], [[98], [104], [110], [95], [101]]),
    grouped: () => groupedTable(['WT', 'KO'], ['Veh', 'Drug'], GROUPED),
    xy: () => typedTable('xy', ['X', 'Y'], [[1, 2.1], [2, 3.9], [3, 6.2], [4, 8.1], [5, 9.8]]),
    survival: () => typedTable('survival', ['Time', 'Event', 'Group'], [[3, 1, 'A'], [5, 1, 'A'], [7, 0, 'A'], [9, 1, 'B'], [4, 1, 'B'], [6, 0, 'B']]),
  };
  const noPanelBad = [];
  for (const [fx, make] of Object.entries(NO_PANEL_FIXTURES)) {
    await fixture(make());
    await run(`document.querySelector('#nav-tables .nav-item[data-view="data"]').click();
      Array.from(document.querySelectorAll('.view-actions button')).find((button) => button.textContent.includes('Analyze')).click()`);
    for (const key of Object.keys(OLD_NO_PANEL).filter((k) => k.startsWith(fx + '/'))) {
      await run(`document.querySelector('.test-opt[data-kind=${J(key.split('/')[1])}]').click()`);
      const kids = await childrenOf();
      const noteKept = !key.endsWith('/normality') || (await run(`(document.getElementById('analyze-normality-note') || {}).textContent`)) === NORMALITY_NOTE_02976AD;
      if (J(kids) !== J(expectedNoPanel(key)) || !noteKept || (await run(`!!document.getElementById('analyze-data-check')`))) noPanelBad.push(key + ' ' + J(kids));
    }
    await close();
  }
  if (noPanelBad.length) console.log('options that differ: ' + noPanelBad.join(' | '));
  ok('your data: no panel for descriptive, normality, Grubbs, variance, XY or survival, and their options as at 02976ad', noPanelBad.length === 0);
  // nothing saved: open, change, cancel
  await fixture(dcTable(DC.four4));
  const before = await state();
  await openAnalysis('Kruskal-Wallis');
  await choose('#analyze-pairtest', 'mannwhitney');
  await choose('#analyze-family', 'custom');
  await run(`document.querySelector('#analyze-opts label.ctrl-row input').click()`);
  await run(`document.querySelector('#analyze-data-sources summary').click()`);
  await choose('#analyze-method', 'bonferroni');
  ok('your data: Sources stays open while the dialog re-renders', await run(`document.getElementById('analyze-data-sources').open`));
  await close();
  ok('your data: open, change options, cancel leaves the project unchanged', J(await state()) === J(before));
  // a run saves the same spec as at 02976ad
  await openAnalysis('One-way ANOVA');
  await go();
  let saved = (await state()).results.map((r) => r.spec);
  ok('your data: a one-way ANOVA run from the dialog saves the spec 02976ad saved', J(saved) === J([OLD_SPECS.anova]));
  await fixture(dcTable(DC.four4));
  await openAnalysis('Kruskal-Wallis');
  await choose('#analyze-pairtest', 'mannwhitney');
  await choose('#analyze-family', 'custom');
  await run(`document.querySelector('#analyze-opts label.ctrl-row input').click()`);
  await go();
  saved = (await state()).results.map((r) => r.spec);
  ok('your data: a Kruskal-Wallis run from the dialog saves the spec 02976ad saved', J(saved) === J([OLD_SPECS.kruskal]));
  // cost: 6 groups of 8, cold floor cache, one in-place rebuild per control column
  await fixture(columnTable(['G1', 'G2', 'G3', 'G4', 'G5', 'G6'], fromCols(Array.from({ length: 6 }, (_, i) => normals(8, 10 + i, 1.5, 31 + i)))));
  await openAnalysis('Kruskal-Wallis');
  await choose('#analyze-family', 'control');
  const times = [];
  for (const c of [1, 2, 3, 4, 5]) {
    // The old facts line is marked first, so a rebuilt panel is told apart from an untouched one.
    times.push(await run(`(() => { StatAdvice.clearFloorCache(); document.getElementById('analyze-data-n').dataset.old = '1';
      const s = document.getElementById('analyze-control'); s.value = '${c}';
      const t0 = performance.now(); s.dispatchEvent(new Event('change', { bubbles: true })); const t = performance.now() - t0;
      return document.getElementById('analyze-data-n').dataset.old ? Infinity : t; })()`));
  }
  times.sort((a, b) => a - b);
  ok(`your data: rebuilding the panel for 6 groups of 8 takes ${times[2].toFixed(1)} ms (median of 5, cold floors; bound 50 ms)`, times[2] < 50 && times[4] < Infinity);
  await close();
  // a 900 px wide window: the panel wraps inside the dialog, the body scrolls, Run stays in view
  await fixture(dcTable(DC.four4));
  await openAnalysis('Kruskal-Wallis');
  await choose('#analyze-pairtest', 'mannwhitney');
  win.setSize(900, 900);
  await run('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
  const geo = await run(`(() => {
    const p = document.getElementById('analyze-data-check'), body = p.closest('.modal-body'), pr = p.getBoundingClientRect(), br = body.getBoundingClientRect();
    const inner = br.left + body.clientLeft + body.clientWidth;
    const widest = Math.max(...Array.from(p.querySelectorAll('*')).map((e) => e.getBoundingClientRect().right));
    const run = document.getElementById('analyze-go').getBoundingClientRect();
    return { width: window.innerWidth, panelRight: pr.right, inner, widest, noHScroll: p.scrollWidth <= p.clientWidth && body.scrollWidth <= body.clientWidth,
      scrolls: getComputedStyle(body).overflowY === 'auto' && body.scrollHeight > body.clientHeight,
      run: run.left >= 0 && run.top >= 0 && run.right <= window.innerWidth && run.bottom <= window.innerHeight }; })()`);
  ok('your data at 900 px: the panel wraps inside the dialog body, nothing cut off sideways',
    geo.width === 900 && geo.panelRight <= geo.inner + 0.5 && geo.widest <= geo.panelRight + 0.5 && geo.noHScroll);
  ok('your data at 900 px: the dialog body scrolls and Run is in the window', geo.scrolls && geo.run);
  await capture('p8-four4-kruskal-900', '#analyze-data-check');
  win.setSize(1320, 900);
  await close();

  // ---- m3b: a word on every card, the two questions, data-aware method notes ----
  const WORD = (tier) => (tier === 'cannot' ? 'Cannot reach P < 0.05 here' : G.TIERS[tier]);
  const openDialog = () => run(`document.querySelector('#nav-tables .nav-item[data-view="data"]').click();
    Array.from(document.querySelectorAll('.view-actions button')).find((button) => button.textContent.includes('Analyze')).click()`);
  const cardsOf = () => run(`Array.from(document.querySelectorAll('#analyze-body .test-opt')).map((c) => { const t = c.querySelector('.t-tier');
    return { kind: c.dataset.kind, selected: c.classList.contains('selected'), tier: t ? t.dataset.tier : null, word: t ? t.textContent : null,
      tip: t ? t.dataset.uiTip : null, title: c.hasAttribute('title') || !!(t && t.hasAttribute('title')), whyEl: !!c.querySelector('.t-why'), height: Math.round(c.getBoundingClientRect().height), top: Math.round(c.getBoundingClientRect().top), desc: Math.round(c.querySelector('.t-desc').getBoundingClientRect().height), name: c.querySelector('.t-name').textContent }; })`);
  const selectedKind = async () => ((await cardsOf()).find((c) => c.selected) || {}).kind;
  const cardOf = async (kind) => (await cardsOf()).find((c) => c.kind === kind);
  const clickCard = (kind) => run(`document.querySelector('#analyze-body .test-opt[data-kind=${J(kind)}]').click()`);
  const answer = (id, v) => run(`(() => { const s = document.getElementById(${J(id)}); s.focus(); s.value = ${J(v)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  // StatAdvice.recommend in Node for the same design: every card offered, all columns as independent
  // groups, the rows complete in every column, the selected test's comparison choices.
  const completeRows = (cols) => cols[0].map((_, r) => r).filter((r) => cols.every((c) => c[r] != null)).length;
  function nodeAdvice(cards, fx, answers, choice) {
    const design = { tableType: 'column', kinds: cards.map((c) => c.kind), profile: A.profile(dcGroups(fx)), matchedRows: completeRows(fx.cols) };
    return A.recommend(Object.assign(design, choice || {}), answers || {});
  }
  const groupedAdvice = (cards, answers) => A.recommend({ tableType: 'grouped', kinds: cards.map((c) => c.kind), profile: A.profile(groupedCells(GROUPED, ['WT', 'KO'], ['Veh', 'Drug'])), matchedRows: null }, answers || {});
  const choiceOf = (kind, family = 'all', extra = {}) => (A.COMPARISON_FAMILIES[kind] ? Object.assign({ family, method: A.comparisonMethods(kind, family)[0] }, extra) : {});
  // Each card shows exactly its word, with the reason as the word's instant tip (no title, no reason line), or nothing.
  function wordsMatch(cards, adv) {
    return cards.every((c) => { const t = adv.tiers[c.kind];
      return !c.title && !c.whyEl && (t ? c.tier === t.tier && c.word === WORD(t.tier) && c.tip === t.why : c.tier === null); })
      && Object.keys(adv.tiers).every((k) => cards.some((c) => c.kind === k)) && cards.every((c) => !c.name.includes('suggested'));
  }
  const runEnabled = () => run(`!document.getElementById('analyze-go').disabled`);
  const runStates = [];
  // The panel's line for the selected test follows the card (its own dialog, so the checks below start clean).
  await fixture(dcTable(DC.four4));
  await openDialog();
  {
    const all = await cardsOf();
    const lineOf = () => run(`(() => { const l = document.getElementById('analyze-data-test'); return l ? { kind: l.dataset.kind, word: l.querySelector('.t-tier').textContent, text: l.querySelector('.data-check-test-why').textContent } : null; })()`);
    await clickCard('rm-anova');
    ok('your data: a test without a word gets no line for the selected test', (await lineOf()) === null && (await cardOf('rm-anova')).tier === null);
    await clickCard('anova');
    const aLine = await lineOf(), aTier = nodeAdvice(all, DC.four4, {}, choiceOf('anova')).tiers.anova;
    ok('your data: the line for the selected test follows the card clicked', !!aLine && aLine.kind === 'anova' && aLine.word === WORD(aTier.tier) && aLine.text === 'One-way ANOVA: ' + aTier.why);
  }
  await close();
  // four groups of 4
  await fixture(dcTable(DC.four4));
  const before4 = await state();
  await openDialog();
  let cards = await cardsOf();
  ok('cards, four groups of 4, Not sure: Kruskal-Wallis is preselected and reads Recommended',
    (await selectedKind()) === 'kruskal' && (await cardOf('kruskal')).word === 'Recommended' && nodeAdvice(cards, DC.four4).star === 'kruskal');
  ok('cards, four groups of 4: One-way ANOVA reads Use with care', (await cardOf('anova')).word === 'Use with care');
  const permTier = nodeAdvice(cards, DC.four4, {}, choiceOf('kruskal')).tiers['perm-anova'];
  ok(`cards, four groups of 4: Permutation ANOVA reads what recommend gives (${WORD(permTier.tier)})`, (await cardOf('perm-anova')).word === WORD(permTier.tier) && (await cardOf('perm-anova')).tip === permTier.why);
  ok('cards, four groups of 4: every word equals StatAdvice.recommend in Node', wordsMatch(cards, nodeAdvice(cards, DC.four4, {}, choiceOf('kruskal'))));
  // The reason is the word's tip, not a line on the card: among rows whose descriptions take the same
  // number of lines, a row of cards with words is exactly as tall as a row without.
  const rowsOf = (list) => Object.values(list.reduce((rows, c) => { (rows[c.top] = rows[c.top] || []).push(c); return rows; }, {}))
    .map((r) => ({ worded: r.some((c) => c.tier !== null), desc: Math.max(...r.map((c) => c.desc)), height: Math.max(...r.map((c) => c.height)) }));
  const cardRows = rowsOf(cards), sameDesc = cardRows.filter((r) => r.worded).flatMap((w) => cardRows.filter((r) => !r.worded && r.desc === w.desc).map((r) => [w.height, r.height]));
  ok('cards: the reason is not drawn on the cards, and a row of cards with words is as tall as a row without',
    cards.every((c) => !c.whyEl) && sameDesc.length > 0 && sameDesc.every(([a, b]) => a === b));
  const kLine = await run(`(() => { const l = document.getElementById('analyze-data-test'); if (!l) return null; const kids = Array.from(document.getElementById('analyze-data-check').children);
    return { kind: l.dataset.kind, tier: l.dataset.tier, word: l.querySelector('.t-tier').textContent, text: l.querySelector('.data-check-test-why').textContent, second: kids.indexOf(l) === 1 }; })()`);
  const kTier = nodeAdvice(cards, DC.four4, {}, choiceOf('kruskal')).tiers.kruskal;
  ok('your data: the panel names the selected test with its word and reason, directly under the facts line',
    !!kLine && kLine.kind === 'kruskal' && kLine.tier === kTier.tier && kLine.word === WORD(kTier.tier) && kLine.text === 'Kruskal-Wallis: ' + kTier.why && kLine.second);
  const q = await run(`(() => { const l = (id) => { const s = document.getElementById(id), lab = document.querySelector('label[for=' + id + ']');
    return { value: s.value, options: Array.from(s.options).map((o) => o.textContent), label: lab.textContent, tip: lab.dataset.uiTip || '', title: lab.hasAttribute('title') }; };
    const p = document.getElementById('analyze-data-check'), qs = document.getElementById('analyze-data-questions'), kids = Array.from(p.children);
    const floor = document.getElementById('analyze-data-floor');
    return { e: l('analyze-data-evidence'), u: l('analyze-data-unit'), afterFindings: kids.indexOf(qs) > kids.map((k) => k.matches('.finding:not(#analyze-data-floor)')).lastIndexOf(true),
      beforeFloor: !floor || kids.indexOf(qs) < kids.indexOf(floor) }; })()`);
  ok('questions: Outside evidence of normality and One value is, with their options, defaults Not sure and One independent animal',
    q.e.label === 'Outside evidence of normality' && J(q.e.options) === J(['Not sure', 'Roughly normal in earlier, larger datasets', 'Log-normal (concentrations, expression)']) && q.e.value === 'unsure'
    && q.u.label === 'One value is' && J(q.u.options) === J(['One independent animal or sample', 'Several values come from the same animal']) && q.u.value === 'one');
  ok('questions: after the findings, before the floor line, each label with an instant tip and no title', q.afterFindings && q.beforeFloor && q.e.tip.length > 20 && q.u.tip.length > 20 && !q.e.title && !q.u.title);
  await capture('q1-four4-cards', '#analyze-body');
  await capture('q1b-four4-panel', '#analyze-data-check');
  runStates.push(await runEnabled());
  // Answer “Roughly normal…”: the selection follows the advice to One-way ANOVA; the select keeps focus and place.
  await run(`(() => { const s = document.getElementById('analyze-data-evidence'); s.dataset.mark = '1'; s.scrollIntoView({ block: 'center' }); })()`);
  const evBefore = await box('#analyze-data-evidence');
  await answer('analyze-data-evidence', 'normal');
  const evAfter = await box('#analyze-data-evidence');
  cards = await cardsOf();
  ok('cards: answering “Roughly normal…” moves the selection and the Recommended word to One-way ANOVA',
    (await selectedKind()) === 'anova' && (await cardOf('anova')).word === 'Recommended' && cards.filter((c) => c.tier === 'recommended').length === 1
    && wordsMatch(cards, nodeAdvice(cards, DC.four4, { normalEvidence: 'normal' }, choiceOf('anova'))));
  ok('questions: the answered select keeps its focus and its place', await run(`document.activeElement === document.querySelector('[data-mark="1"]') && document.activeElement.id === 'analyze-data-evidence'`)
    && J(evBefore) === J(evAfter));
  ok('questions: the panel follows the answer (StatAdvice.checks with the answers)', drawsChecks(await panelOf(), A.checks(A.profile(dcGroups(DC.four4)), Object.assign({ kind: 'anova' }, choiceOf('anova')), { normalEvidence: 'normal' })));
  await choose('#analyze-family', 'control');
  cards = await cardsOf();
  ok('cards: the words follow the comparison choices (each vs a control)', wordsMatch(cards, nodeAdvice(cards, DC.four4, { normalEvidence: 'normal' }, choiceOf('anova', 'control', { control: 0 }))));
  await clickCard('kruskal');
  await answer('analyze-data-evidence', 'unsure');
  await answer('analyze-data-evidence', 'lognormal');
  ok('cards: after a click on Kruskal-Wallis, answering again leaves Kruskal-Wallis selected', (await selectedKind()) === 'kruskal');
  runStates.push(await runEnabled());
  await close();
  // Remembered for the table in this session, not saved.
  await openDialog();
  ok('questions: reopening the dialog for the same table shows the answers again', (await run(`document.getElementById('analyze-data-evidence').value`)) === 'lognormal');
  await answer('analyze-data-unit', 'several');
  await clickCard('perm-anova');
  runStates.push(await runEnabled());
  await close();
  // M5 (Q5 = yes): the answers are a property of the table. Cancelling keeps them, and they change
  // exactly tables[0].design in the project, nothing else.
  const after4 = await state(), designOf4 = after4.tables[0].design;
  delete after4.tables[0].design;
  ok('questions: open, answer both questions, change card, cancel keeps the answers on the table and changes nothing else (tables[0].design only)',
    J(designOf4) === J({ normalEvidence: 'lognormal', unit: 'several' }) && J(after4) === J(before4));
  await fixture(dcTable(DC.four4));
  await openDialog();
  ok('questions: a new table starts at the defaults', (await run(`document.getElementById('analyze-data-evidence').value + '/' + document.getElementById('analyze-data-unit').value`)) === 'unsure/one');
  // “Several values …”: no star; the selection returns to the card selected before the advice.
  await answer('analyze-data-unit', 'several');
  cards = await cardsOf();
  ok('cards: “Several values come from the same animal” removes the star; One-way ANOVA (the card selected before the advice) is selected',
    (await selectedKind()) === 'anova' && !cards.some((c) => c.tier === 'recommended') && wordsMatch(cards, nodeAdvice(cards, DC.four4, { unit: 'several' }, choiceOf('anova'))));
  await answer('analyze-data-unit', 'one');
  ok('cards: back to one independent animal, Kruskal-Wallis again', (await selectedKind()) === 'kruskal');
  await close();
  // two groups of 3
  await fixture(dcTable(DC.two3));
  await openDialog();
  cards = await cardsOf();
  ok('cards, two groups of 3: nothing reads Recommended; Unpaired t test (the card selected before the advice) is selected and reads Use with care',
    !cards.some((c) => c.tier === 'recommended') && (await selectedKind()) === 'unpaired-t' && (await cardOf('unpaired-t')).word === 'Use with care' && nodeAdvice(cards, DC.two3).star === null);
  ok('cards, two groups of 3: Mann-Whitney and the permutation t test read Cannot reach P < 0.05 here',
    (await cardOf('mannwhitney')).word === 'Cannot reach P < 0.05 here' && (await cardOf('perm-t')).word === 'Cannot reach P < 0.05 here');
  ok('cards, two groups of 3: every word equals StatAdvice.recommend in Node', wordsMatch(cards, nodeAdvice(cards, DC.two3)));
  await capture('q2-two3-cards', '#analyze-body');
  runStates.push(await runEnabled());
  await close();
  // four groups of 12, unequal n and SDs: One-way ANOVA's Method notes follow the data
  await fixture(dcTable(DC.unequal));
  await openDialog();
  cards = await cardsOf();
  ok('cards, unequal n and SDs: every word equals StatAdvice.recommend in Node', wordsMatch(cards, nodeAdvice(cards, DC.unequal, {}, cards.find((c) => c.selected).kind === 'anova' ? choiceOf('anova') : choiceOf(cards.find((c) => c.selected).kind))));
  await capture('q3-unequal-cards', '#analyze-body');
  await clickCard('anova');
  const uProfile = A.profile(dcGroups(DC.unequal));
  // M4: a new ordinary ANOVA no longer lists Dunnett T3; every pooled method points to Welch's ANOVA.
  const uMethods = A.comparisonMethods('anova', 'all', { equalSD: true }), uRoles = A.methodRoles('all', uMethods, uProfile, { kind: 'anova' });
  const uRec = uMethods.find((m) => uRoles[m].tier === 'recommended');
  opts = await optionsOf('#analyze-method');
  ok('method, unequal n and SDs: the list of a new ordinary ANOVA, in its order, and it still opens on Tukey', J(opts.map((o) => o.v)) === J(uMethods) && selected(opts) === 'tukey');
  ok('method, unequal n and SDs: Tukey no longer says (recommended)', opts.find((o) => o.v === 'tukey').t === 'Tukey');
  ok('method, unequal n and SDs: no pooled-SD method says (recommended); methodRoles names none', uRec === undefined && opts.filter((o) => o.t.endsWith(' (recommended)')).length === 0);
  const uLine = await roleUnder('analyze-method');
  ok('method, unequal n and SDs: the line under Method reads Use with care with the variance-ratio reason, pointing to Welch’s ANOVA',
    uLine.id === 'analyze-method-role' && uLine.tier === 'care' && uLine.text === 'Use with care. ' + uRoles.tukey.why && uRoles.tukey.why.includes('variance ratio')
    && uRoles.tukey.why.endsWith('choose “Don’t assume equal SDs” above.'));
  ok('method, unequal n and SDs: “Which method?” lists the data-aware roles', listsRoles(await guideOf('analyze-method-guide'), 'all', opts, uProfile));
  await capture('q3b-unequal-method', '#analyze-method');
  await close();
  // the normalized control column
  await fixture(dcTable(DC.normalized));
  await openDialog();
  cards = await cardsOf();
  ok('cards, normalized control: no card reads Recommended, and every word equals StatAdvice.recommend', !cards.some((c) => c.tier === 'recommended')
    && wordsMatch(cards, nodeAdvice(cards, DC.normalized, {}, choiceOf(cards.find((c) => c.selected).kind))));
  await capture('q4-normalized-cards', '#analyze-body');
  await close();
  // the 2 × 2 Grouped table
  await fixture(groupedTable(['WT', 'KO'], ['Veh', 'Drug'], GROUPED));
  await openDialog();
  cards = await cardsOf();
  ok('cards, Grouped: Two-way ANOVA reads Recommended and is selected; Multiple t tests Also acceptable',
    (await selectedKind()) === 'twoway' && (await cardOf('twoway')).word === 'Recommended' && (await cardOf('multi-t')).word === 'Also acceptable');
  ok('cards, Grouped: Scheirer-Ray-Hare reads Use with care with the approved reason line', (await cardOf('srh')).word === 'Use with care'
    && (await cardOf('srh')).tip === 'Misses effects when the other factor also has an effect; two-way ANOVA is preferred.');
  ok('cards, Grouped: every word equals StatAdvice.recommend in Node', wordsMatch(cards, groupedAdvice(cards)));
  await capture('q5-grouped-cards', '#analyze-body');
  await answer('analyze-data-unit', 'several');
  cards = await cardsOf();
  ok('cards, Grouped: “Several values come from the same animal” removes the star', !cards.some((c) => c.tier === 'recommended') && wordsMatch(cards, groupedAdvice(cards, { unit: 'several' })) && groupedAdvice(cards, { unit: 'several' }).star === null);
  await answer('analyze-data-unit', 'one');
  await clickCard('multi-t');
  ok('questions: shown for Multiple t tests', await run(`!!document.querySelector('#analyze-data-check #analyze-data-evidence') && !!document.querySelector('#analyze-data-check #analyze-data-unit')`));
  await capture('q6-grouped-multi-t', '#analyze-data-check');
  await clickCard('srh');
  ok('questions: shown for Scheirer-Ray-Hare', await run(`!!document.querySelector('#analyze-data-check #analyze-data-evidence')`));
  await capture('q7-grouped-srh', '#analyze-data-check');
  runStates.push(await runEnabled());
  await close();
  // matched columns: the facts line counts pairs or complete rows; with a missing value repeated
  // measures runs as a mixed model on every value
  await fixture(columnTable(['T0', 'T1', 'T2'], [[5, 6, 7], [6, null, 8], [7, 9, 9], [8, 10, 12]]));
  await openAnalysis('Paired t test');
  const pairPr2 = A.profile([{ name: 'T0', values: [5, 7, 8] }, { name: 'T1', values: [6, 9, 10] }]);
  ok('facts: a matched two-column test reads “N pairs” (complete pairs)', (await panelOf()).facts === '3 pairs' + factsOf(pairPr2));
  await openAnalysis('Friedman test');
  const frPr = A.profile([{ name: 'T0', values: [5, 7, 8] }, { name: 'T1', values: [6, 9, 10] }, { name: 'T2', values: [7, 9, 12] }]);
  ok('facts: Friedman reads “K columns · N complete rows”', (await panelOf()).facts === '3 columns · 3 complete rows' + factsOf(frPr) && drawsChecks(await panelOf(), A.checks(frPr, Object.assign({ kind: 'friedman' }, choiceOf('friedman'), { pairtest: 'dunn' }))));
  await openAnalysis('Repeated-measures ANOVA');
  const allPr = A.profile([{ name: 'T0', values: [5, 6, 7, 8] }, { name: 'T1', values: [6, 9, 10] }, { name: 'T2', values: [7, 8, 9, 12] }]);
  ok('facts: repeated-measures ANOVA with a missing value (mixed-effects model) reads every value per column',
    (await panelOf()).facts === '3 columns · n = 4, 3, 4' + factsOf(allPr) && drawsChecks(await panelOf(), A.checks(allPr, Object.assign({ kind: 'rm-anova' }, choiceOf('rm-anova')))));
  await choose('#analyze-rm-method', 'rm');
  ok('facts: repeated-measures ANOVA always (complete rows) reads “K columns · N complete rows”', (await panelOf()).facts === '3 columns · 3 complete rows' + factsOf(frPr));
  await close();
  // a run after answering saves the spec 02976ad saved
  await fixture(dcTable(DC.four4));
  await openDialog();
  await answer('analyze-data-evidence', 'normal');
  runStates.push(await runEnabled());
  await go();
  saved = (await state()).results.map((r) => r.spec);
  ok('a one-way ANOVA run after answering saves the spec 02976ad saved', J(saved) === J([OLD_SPECS.anova]));
  await fixture(dcTable(DC.four4));
  await openDialog();
  await answer('analyze-data-evidence', 'lognormal');
  await clickCard('kruskal');
  await choose('#analyze-pairtest', 'mannwhitney');
  await choose('#analyze-family', 'custom');
  await run(`document.querySelector('#analyze-opts label.ctrl-row input').click()`);
  await answer('analyze-data-unit', 'several');
  runStates.push(await runEnabled());
  await go();
  saved = (await state()).results.map((r) => r.spec);
  ok('a Kruskal-Wallis run after answering both questions saves the spec 02976ad saved', J(saved) === J([OLD_SPECS.kruskal]));
  ok(`Run is enabled in every state visited (${runStates.length})`, runStates.length >= 7 && runStates.every(Boolean));
  // 900 px: the cards with their words stay inside the dialog, nothing cut off, Run reachable
  await fixture(dcTable(DC.four4));
  await openDialog();
  win.setSize(900, 900);
  await run('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
  const cg = await run(`(() => {
    const grid = document.querySelector('#analyze-body .test-grid'), g = grid.getBoundingClientRect(), body = grid.closest('.modal-body');
    const inner = body.getBoundingClientRect().left + body.clientLeft + body.clientWidth;
    const bad = Array.from(grid.querySelectorAll('.test-opt')).filter((c) => { const r = c.getBoundingClientRect();
      return r.right > g.right + 0.5 || Array.from(c.querySelectorAll('*')).some((e) => { const x = e.getBoundingClientRect(); return x.right > r.right + 0.5 || x.bottom > r.bottom + 0.5; }) || c.scrollWidth > c.clientWidth; }).map((c) => c.dataset.kind);
    const go = document.getElementById('analyze-go').getBoundingClientRect();
    return { width: window.innerWidth, inside: g.right <= inner + 0.5, bad, run: go.right <= window.innerWidth && go.bottom <= window.innerHeight && go.top >= 0 && !document.getElementById('analyze-go').disabled }; })()`);
  ok('cards at 900 px: the grid with its words stays inside the dialog, no card text is cut off, Run is reachable', cg.width === 900 && cg.inside && cg.bad.length === 0 && cg.run);
  await capture('q8-four4-cards-900', '#analyze-body');
  win.setSize(1320, 900);
  await close();

  // ---- m3c: the guide reads the table and asks only what it cannot see ----
  const openGuide = () => run('window.StatLab.openGuide()');
  const closeGuide = () => run(`document.querySelector('#modal-guide .modal-foot [data-close]').click()`);
  const back = () => run(`document.getElementById('guide-back').click()`);
  const pick = (v) => run(`(() => { const o = Array.from(document.querySelectorAll('#guide-body .guide-opt')).find((x) => x.dataset.value === ${J(v)} || x.querySelector('.g-main').textContent === ${J(v)});
    if (!o) throw new Error('no guide option ' + ${J(v)}); o.click(); })()`);
  const guideNow = () => run(`(() => { const b = document.getElementById('guide-body'), gen = document.getElementById('guide-generic'), recs = document.getElementById('guide-recs');
    return { forLine: (document.getElementById('guide-for') || {}).textContent || null, generic: !!gen, genericTip: gen ? gen.dataset.uiTip || null : null, genericText: gen ? gen.textContent : null,
      q: (b.querySelector('.guide-q') || {}).textContent || null, h3: (b.querySelector('.guide-result h3') || {}).textContent || null,
      logLine: (document.getElementById('guide-log-line') || {}).textContent || null,
      opts: Array.from(b.querySelectorAll('.guide-opt')).map((o) => ({ label: o.querySelector('.g-main').textContent, v: o.dataset.value || null, sel: o.classList.contains('selected') })),
      back: !document.getElementById('guide-back').hidden, open: !document.getElementById('modal-guide').hidden,
      tiers: Array.from(b.querySelectorAll('.guide-tier')).map((s) => ({ tier: s.dataset.tier, head: s.querySelector('h4').textContent,
        entries: Array.from(s.querySelectorAll('.guide-entry')).map((e) => ({ kind: e.dataset.kind, name: e.querySelector('.g-main').textContent, why: e.querySelector('.g-sub').textContent,
          tip: e.querySelector('button').dataset.uiTip || null, btn: e.querySelector('button').textContent })) })),
      noRoute: (document.getElementById('guide-no-route') || {}).textContent || null, firstBlock: recs && recs.firstElementChild ? recs.firstElementChild.id || recs.firstElementChild.className : null,
      findings: Array.from(b.querySelectorAll('#guide-findings .finding')).map((f) => f.dataset.id),
      sources: Array.from(b.querySelectorAll('#guide-sources a')).map((a) => a.href), runButton: !!b.querySelector('.btn-accent'),
      starName: (b.querySelector('#guide-star-guidance > b') || {}).textContent || null }; })()`);
  const TIER_ORDER = ['recommended', 'acceptable', 'care', 'avoid', 'cannot'];
  // The list StatAdvice.recommend gives in Node: by tier, each tier in the Analyze cards' order.
  const listOf = (kinds, adv) => TIER_ORDER.map((tier) => ({ tier, kinds: kinds.filter((k) => adv.tiers[k] && adv.tiers[k].tier === tier) })).filter((g) => g.kinds.length);
  const listMatches = (g, kinds, adv) => J(g.tiers.map((s) => ({ tier: s.tier, kinds: s.entries.map((e) => e.kind) }))) === J(listOf(kinds, adv))
    && g.tiers.every((s) => s.head === WORD(s.tier) && s.entries.every((e) => e.why === adv.tiers[e.kind].why && e.btn === 'Open in Analyze'
      && e.tip === 'Open in Analyze: the dialog opens on this test with your answers'));
  const guideAdvice = (fx, kinds, extra, answers) => A.recommend(Object.assign({ tableType: 'column', kinds, profile: A.profile(dcGroups(fx)), matchedRows: completeRows(fx.cols) }, extra), answers || {});
  const checksOf = (groups, spec, answers) => A.checks(A.profile(groups), spec, answers || {});
  const cardKinds = async () => { await openDialog(); const k = (await cardsOf()).map((c) => c.kind); await close(); return k; };
  const tableName = async () => (await state()).tables[0].name;
  const EVID_Q = 'Is there outside evidence that these values are normally distributed?';
  const MATCH_Q = 'Are the columns different subjects, or the same subjects measured again?';
  const UNIT_Q = 'What is one value?', FAM_Q = 'Which comparisons does the paper ask for?';

  // Requirement 2: the tree without a table (reached through "Answer for other data instead").
  await fixture(dcTable(DC.four4));
  const TREE_PATHS = {
    q_one_normal: ['Compare groups or conditions', 'One group vs a fixed value'],
    q_two_normal: ['Compare groups or conditions', 'Two groups, one factor', 'Independent (unpaired)'],
    q_two_paired_normal: ['Compare groups or conditions', 'Two groups, one factor', 'Paired / matched'],
    q_many_normal: ['Compare groups or conditions', 'Three or more groups, one factor', 'Independent groups'],
    q_many_rm_normal: ['Compare groups or conditions', 'Three or more groups, one factor', 'Repeated / matched'],
  };
  const EVID_LABELS = ['Yes: earlier, larger datasets or published data, or 10 or more per group with no departure', 'They are log-normal (concentrations, expression)', 'Not sure, small groups, or scores on a scale'];
  for (const [qid, path] of Object.entries(TREE_PATHS)) {
    await openGuide();
    await run(`document.getElementById('guide-generic').click()`);
    for (const label of path) await pick(label);
    const g = await guideNow();
    const node = G.NODES[qid];
    let reaches = g.q === EVID_Q && J(g.opts.map((o) => o.label)) === J(EVID_LABELS);
    for (let i = 0; i < 3 && reaches; i++) {
      await pick(EVID_LABELS[i]);
      const r = await guideNow(), next = G.NODES[node.opts[i].next];
      reaches = (next.rec ? r.h3 === '✓ Recommended: ' + next.title && !!r.logLine === (i === 1) : r.q === next.q) && (i !== 1 || next.rec || !!node.opts[i].log);
      await back();
    }
    ok(`tree: ${qid} asks for outside evidence, with three options reaching ${node.opts.map((o) => o.next).join(', ')}`, reaches && node.opts.length === 3);
    await closeGuide();
  }
  // the log-normal answer of two groups: the t test it leads to says to analyse logs first
  await openGuide();
  await run(`document.getElementById('guide-generic').click()`);
  for (const label of [...TREE_PATHS.q_two_normal, EVID_LABELS[1], 'No / unsure — use Welch’s']) await pick(label);
  let gg = await guideNow();
  ok('tree: log-normal, then Welch’s: the recommendation opens with the line on log-transformed values',
    gg.h3 === '✓ Recommended: Welch\'s unpaired t test' && gg.logLine === 'Analyse log-transformed values: choose Distribution: Lognormal in this test’s options, which runs the t test on the logarithms.');
  await closeGuide();
  // three or more independent groups: One-way ANOVA's own option
  await openGuide();
  await run(`document.getElementById('guide-generic').click()`);
  for (const label of [...TREE_PATHS.q_many_normal, EVID_LABELS[1]]) await pick(label);
  gg = await guideNow();
  ok('tree: log-normal, three or more groups: One-way ANOVA opens with the line pointing to Distribution: Lognormal',
    gg.h3 === '✓ Recommended: One-way ANOVA' && gg.logLine === 'Analyse log-transformed values: choose Distribution: Lognormal in this test’s options, which runs the ANOVA on the logarithms.');
  await closeGuide();
  ok('tree: no rec_* node carries a comparison method (posthoc) any more; their tests are unchanged',
    Object.values(G.NODES).filter((n) => n.rec).every((n) => !('posthoc' in n.analysis) && !('method' in n.analysis) && !('correction' in n.analysis))
    && G.NODES.rec_anova.analysis.kind === 'anova' && G.NODES.rec_kruskal.analysis.kind === 'kruskal' && G.NODES.rec_rm_anova.analysis.kind === 'rm-anova' && G.NODES.rec_friedman.analysis.kind === 'friedman');
  // The specs the old tree's ▶ Run saved (rec_* with posthoc hard-coded), and the dialog's default runs.
  const OLD_GUIDE_SPECS = { anova: { kind: 'anova', posthoc: 'tukey' }, kruskal: { kind: 'kruskal', posthoc: 'holm-sidak' },
    'rm-anova': { kind: 'rm-anova', posthoc: 'tukey', rmMethod: 'auto' }, friedman: { kind: 'friedman', posthoc: 'holm-sidak' } };
  const TREE_RUNS = { anova: ['Independent groups', EVID_LABELS[0]], kruskal: ['Independent groups', EVID_LABELS[2]], 'rm-anova': ['Repeated / matched', EVID_LABELS[0]], friedman: ['Repeated / matched', EVID_LABELS[2]] };
  const CARD_NAMES = { anova: 'One-way ANOVA', kruskal: 'Kruskal-Wallis', 'rm-anova': 'Repeated-measures ANOVA', friedman: 'Friedman test' };
  const canon = (o) => J(Object.keys(o).sort().reduce((m, k) => Object.assign(m, { [k]: o[k] }), {}));
  for (const [kind, tail] of Object.entries(TREE_RUNS)) {
    await fixture(dcTable(DC.four4));
    await openGuide();
    await run(`document.getElementById('guide-generic').click()`);
    for (const label of ['Compare groups or conditions', 'Three or more groups, one factor', ...tail]) await pick(label);
    await run(`document.querySelector('#guide-body .btn-accent').click()`);
    const fromGuide = (await state()).results.map((r) => r.spec);
    await fixture(dcTable(DC.four4));
    await openAnalysis(CARD_NAMES[kind]);
    await go();
    const fromDialog = (await state()).results.map((r) => r.spec);
    ok(`tree: ▶ Run of ${kind} saves the spec the old tree saved, and the dialog's default run computes the same`,
      J(fromGuide) === J([OLD_GUIDE_SPECS[kind]]) && fromDialog.length === 1 && canon(fromDialog[0]) === canon(OLD_GUIDE_SPECS[kind]));
  }

  // Requirement 3: with a table, the guide names it and asks only what it cannot see.
  await fixture(dcTable(DC.four4));
  const k4 = await cardKinds(), name4 = await tableName(), pr4 = A.profile(dcGroups(DC.four4));
  const before3 = await state();
  await openGuide();
  gg = await guideNow();
  ok('guide, four groups of 4: opens on the matched/independent question with the facts line',
    gg.forLine === `For “${name4}”: ${colFacts(pr4)}` + 'Answer for other data instead' && gg.q === MATCH_Q && J(gg.opts.map((o) => o.v)) === J(['independent', 'matched']) && !gg.back);
  ok('guide: “Answer for other data instead” is a button with an instant tip', gg.generic && gg.genericText === 'Answer for other data instead' && !!gg.genericTip
    && await run(`document.getElementById('guide-generic').tagName === 'BUTTON' && !document.getElementById('guide-generic').hasAttribute('title')`));
  await capture('g1-guide-first-step', '#guide-body');
  const seen = [gg.q];
  await pick('independent'); seen.push((await guideNow()).q);
  await pick('unsure'); seen.push((await guideNow()).q);
  await pick('one'); seen.push((await guideNow()).q);
  const famOpts = (await guideNow()).opts.map((o) => o.label);
  await back();
  const afterBack = await guideNow();
  ok('guide, four groups of 4: the steps are matched, evidence, one value, comparisons',
    J(seen) === J([MATCH_Q, EVID_Q, UNIT_Q, FAM_Q]) && J(famOpts) === J(['Every pair', 'Each group against a control', 'A few planned pairs', 'None, just the overall test']));
  ok('guide: Back returns one step (comparisons → one value, its answer kept)', afterBack.q === UNIT_Q && afterBack.back && afterBack.opts.find((o) => o.sel).v === 'one');
  await pick('one');
  await pick('all');
  gg = await guideNow();
  let adv = guideAdvice(DC.four4, k4, { matched: false, family: 'all' });
  ok('guide list, four groups of 4, independent, Not sure, every pair: Kruskal-Wallis under Recommended',
    gg.tiers[0].tier === 'recommended' && gg.tiers[0].entries.map((e) => e.kind).includes('kruskal') && gg.tiers[0].head === 'Recommended');
  ok('guide list: One-way ANOVA under Use with care', (gg.tiers.find((s) => s.tier === 'care') || { entries: [] }).entries.some((e) => e.kind === 'anova'));
  ok('guide list: Permutation ANOVA under “Cannot reach P < 0.05 here”', (gg.tiers.find((s) => s.tier === 'cannot') || { head: '', entries: [] }).entries.some((e) => e.kind === 'perm-anova')
    && gg.tiers.find((s) => s.tier === 'cannot').head === 'Cannot reach P < 0.05 here');
  ok('guide list: equals StatAdvice.recommend in Node (matched: false, every pair), no matched test listed', listMatches(gg, k4, adv)
    && !gg.tiers.some((s) => s.entries.some((e) => ['paired-t', 'wilcoxon', 'perm-paired', 'rm-anova', 'friedman'].includes(e.kind))));
  const dKru = checksOf(dcGroups(DC.four4), Object.assign({ kind: 'kruskal' }, RANK_SPEC));
  ok('guide list: the starred test’s findings, its guidance, one Sources list of every ref shown',
    J(gg.findings) === J(dKru.map((f) => f.id)) && gg.starName === 'Kruskal-Wallis' && gg.sources.length === new Set(gg.sources).size
    && [...new Set(Object.values(adv.tiers).flatMap((t) => t.refs).concat(dKru.flatMap((f) => f.refs), G.TESTS.kruskal.refs))].filter((r) => G.REFERENCES[r]).every((r) => gg.sources.includes(url(r)))
    && !gg.runButton);
  await capture('g2-guide-list-four4', '#guide-body');
  // M5: answers are saved on the table (table.design), but only answers that differ from the defaults:
  // the guide answered with the defaults here, so the project is unchanged.
  ok('guide: opening, answering with the default answers and closing leaves the project unchanged (no design key)', (await closeGuide(), J(await state()) === J(before3)));
  // A few planned pairs
  await openGuide();
  for (const v of ['independent', 'unsure', 'one', 'custom']) await pick(v);
  gg = await guideNow();
  ok('guide list, A few planned pairs: equals StatAdvice.recommend for family custom (no pairs yet)', listMatches(gg, k4, guideAdvice(DC.four4, k4, { matched: false, family: 'custom', pairs: [] })));
  await closeGuide();
  // matched
  await openGuide();
  for (const v of ['matched', 'unsure', 'one', 'all']) await pick(v);
  gg = await guideNow();
  adv = guideAdvice(DC.four4, k4, { matched: true, family: 'all' });
  ok(`guide list, matched: the matched tests as recommend gives them (star ${adv.star}), the independent ones Use with care`,
    listMatches(gg, k4, adv) && (adv.star === null || ['friedman', 'rm-anova'].includes(adv.star)) && gg.tiers.some((s) => s.entries.some((e) => ['friedman', 'rm-anova'].includes(e.kind)))
    && (gg.tiers.find((s) => s.tier === 'care') || { entries: [] }).entries.some((e) => e.kind === 'kruskal' && e.why === 'Ignores that the rows are matched.'));
  await closeGuide();
  // Open in Analyze: the dialog on that test, the family preset, the answers kept; the run saves what the dialog saves
  await openGuide();
  for (const v of ['independent', 'normal', 'one', 'control']) await pick(v);
  await run(`document.querySelector('#guide-body .guide-entry[data-kind="kruskal"] button').click()`);
  const opened = await run(`({ guide: !document.getElementById('modal-guide').hidden, dialog: !document.getElementById('modal-analyze').hidden,
    kind: (document.querySelector('#analyze-body .test-opt.selected') || { dataset: {} }).dataset.kind, family: (document.getElementById('analyze-family') || {}).value,
    evidence: (document.getElementById('analyze-data-evidence') || {}).value, unit: (document.getElementById('analyze-data-unit') || {}).value })`);
  ok('Open in Analyze: the guide closes, the dialog opens on Kruskal-Wallis with “each vs a control” and the answers kept',
    !opened.guide && opened.dialog && opened.kind === 'kruskal' && opened.family === 'control' && opened.evidence === 'normal' && opened.unit === 'one');
  await go();
  const viaGuide = (await state()).results.map((r) => r.spec);
  await fixture(dcTable(DC.four4));
  await openAnalysis('Kruskal-Wallis');
  await choose('#analyze-family', 'control');
  await go();
  ok('Open in Analyze, then Run: saves the same spec as the same choices made in the dialog', J(viaGuide) === J((await state()).results.map((r) => r.spec)) && viaGuide.length === 1);
  // answers shared both ways
  await fixture(dcTable(DC.four4));
  await openGuide();
  for (const v of ['independent', 'lognormal', 'several']) await pick(v);
  await closeGuide();
  await openDialog();
  const shared = await run(`({ e: document.getElementById('analyze-data-evidence').value, u: document.getElementById('analyze-data-unit').value })`);
  await answer('analyze-data-evidence', 'normal');
  await close();
  await openGuide();
  await pick('independent');
  const evSel = ((await guideNow()).opts.find((o) => o.sel) || {}).v;
  await closeGuide();
  ok('answers: the guide’s (b) and (c) appear in the Analyze panel, and the panel’s in the guide', shared.e === 'lognormal' && shared.u === 'several' && evSel === 'normal');
  // a Grouped table: (b) and (c) only
  await fixture(groupedTable(['WT', 'KO'], ['Veh', 'Drug'], GROUPED));
  await openGuide();
  const gq = [(await guideNow())];
  await pick('unsure'); gq.push(await guideNow());
  await pick('one'); gq.push(await guideNow());
  const gk = await (async () => { await closeGuide(); return cardKinds(); })();
  ok('guide, Grouped table: skips to the evidence question, then one value, then the list as recommend gives it',
    gq[0].q === EVID_Q && /^For “.*”: 2 × 2 cells · n = 4 per cell/.test(gq[0].forLine) && gq[1].q === UNIT_Q && gq[2].tiers.length > 0
    && listMatches(gq[2], gk, A.recommend({ tableType: 'grouped', kinds: gk, profile: A.profile(groupedCells(GROUPED, ['WT', 'KO'], ['Veh', 'Drug'])), matchedRows: null }, {})));
  // a one-column table: (b) and (c) only
  await fixture(columnTable(['Ratio'], [[98], [104], [110], [95], [101]]));
  await openGuide();
  const oq = [(await guideNow()).q];
  await pick('unsure'); oq.push((await guideNow()).q);
  await pick('one');
  ok('guide, one column: evidence, one value, then the list', J(oq) === J([EVID_Q, UNIT_Q]) && (await guideNow()).tiers.length > 0);
  await closeGuide();
  // "Answer for other data instead": the tree from its start
  await fixture(dcTable(DC.four4));
  await openGuide();
  await run(`document.getElementById('guide-generic').click()`);
  gg = await guideNow();
  ok('guide: “Answer for other data instead” shows the tree’s first question', gg.q === G.NODES.q_goal.q && !gg.forLine && !gg.back);
  await capture('g4-guide-tree-normality', '#guide-body');
  await closeGuide();
  // two groups of 3: nothing Recommended, the no-route sentence first
  await fixture(dcTable(DC.two3));
  const k2 = await cardKinds();
  await openGuide();
  for (const v of ['independent', 'unsure', 'one']) await pick(v);
  gg = await guideNow();
  const nr = checksOf(dcGroups(DC.two3), { kind: 'unpaired-t' }).find((f) => f.id === 'no-route');
  ok('guide list, two groups of 3: no Recommended heading, the no-route sentence on top',
    !gg.tiers.some((s) => s.tier === 'recommended') && !!nr && gg.firstBlock === 'guide-no-route' && gg.noRoute.includes(nr.lead + nr.text)
    && listMatches(gg, k2, guideAdvice(DC.two3, k2, { matched: false })));
  await capture('g3-guide-list-two3', '#guide-body');
  await closeGuide();
  // 900 px: the list stays inside the guide and every button is reachable
  await fixture(dcTable(DC.four4));
  win.setSize(900, 900);
  await openGuide();
  for (const v of ['independent', 'unsure', 'one', 'all']) await pick(v);
  await run('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
  const gs = await run(`(() => {
    const body = document.getElementById('guide-body'), br = body.getBoundingClientRect(), inner = br.left + body.clientLeft + body.clientWidth;
    const outside = Array.from(body.querySelectorAll('.guide-entry, .guide-entry *, #guide-findings *')).filter((e) => e.getBoundingClientRect().right > inner + 0.5).length;
    const buttons = Array.from(body.querySelectorAll('button'));
    const reach = buttons.every((b) => { b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight; });
    body.scrollTop = 0;
    return { width: window.innerWidth, outside, n: buttons.length, entries: body.querySelectorAll('.guide-entry').length, reach, noHScroll: body.scrollWidth <= body.clientWidth }; })()`);
  // every entry's "Open in Analyze" and "↻ Start over"
  ok(`guide at 900 px: the list stays inside the dialog and all ${gs.n} buttons are reachable`, gs.width === 900 && gs.outside === 0 && gs.noHScroll && gs.reach && gs.entries >= 3 && gs.n === gs.entries + 1);
  await capture('g5-guide-list-four4-900', '#guide-body');
  await closeGuide();
  win.setSize(1320, 900);

  // ---- M5: what a result sheet says about the choices, and the answers saved with the table ----
  {
    const sheetOf = () => run(`(() => {
      const card = document.querySelector('.result-card'); if (!card) return null;
      const notes = Array.from(card.querySelectorAll('.report-note')).map((n) => ({ id: n.dataset.id, text: n.textContent, refs: n.dataset.refs }));
      const d = card.querySelector('details.analysis-choices');
      if (!d) return { block: false, notes, count: 0 };
      const q = (s) => d.querySelector(s), prev = d.previousElementSibling;
      const label = prev && prev.querySelector(':scope > .section-label');
      return { block: true, count: card.querySelectorAll('details.analysis-choices').length, open: d.open, summary: q('summary').textContent, notes,
        afterReport: !!label && label.textContent === 'Report text', notesUnderReport: notes.length === 0 || !!(prev && prev.querySelector(':scope > .report-notes')),
        facts: q('.choice-facts').textContent, answers: q('.choice-answers').textContent,
        test: { tier: q('.choice-test').dataset.tier, text: q('.choice-test').textContent },
        method: q('.choice-method') ? { m: q('.choice-method').dataset.method, tier: q('.choice-method').dataset.tier, text: q('.choice-method').textContent } : null,
        also: q('.choice-also').textContent, gate: q('.choice-gate') ? q('.choice-gate').textContent : null,
        findings: Array.from(d.querySelectorAll('.choice-finding')).map((f) => ({ id: f.dataset.id, level: f.dataset.level, text: f.querySelector('.finding-text').textContent })),
        links: Array.from(d.querySelectorAll('.reference-list a')).map((a) => a.href), panelFindings: document.querySelectorAll('.result-card .finding').length };
    })()`);
    const ANS_TEXT = (a) => 'Your answers: Outside evidence of normality: ' + { unsure: 'Not sure', normal: 'Roughly normal in earlier, larger datasets', lognormal: 'Log-normal (concentrations, expression)' }[a.normalEvidence || 'unsure']
      + ' · One value is: ' + (a.unit === 'several' ? 'Several values come from the same animal' : 'One independent animal or sample');
    const withResult = async (table, spec, design) => {
      const json = JSON.parse(J(table));
      if (design) json.design = design;
      await load({ tables: [json], results: [{ id: 'res_1', name: 'R', tableId: table.id, kind: spec.kind, spec }], graphs: [], counter: 5, active: { view: 'result', id: 'res_1' } });
    };
    // The dialog's facts line and card names for the same table and test (the sheet must agree with the dialog).
    const dialogFacts = async (kind) => { await openDialog(); await clickCard(kind); const f = await text('#analyze-data-n'); const cards = await cardsOf(); await close(); return { facts: f, cards }; };
    const RANKS = ['kruskal', 'friedman'];
    const two3 = dcTable(DC.two3), four4 = dcTable(DC.four4), gt = groupedTable(['WT', 'KO'], ['Veh', 'Drug'], GROUPED);
    const gProfile = A.profile(groupedCells(GROUPED, ['WT', 'KO'], ['Veh', 'Drug']));
    // [kind, table, fixture (null: grouped), spec, comparisons made and corrected (from the engine: 4 groups every pair = 6; 2 × 2 within rows = 2; 2 rows)]
    const SHEETS = [
      ['anova', four4, DC.four4, { kind: 'anova', posthoc: 'tukey' }, { comparisons: 6, corrected: true }],
      ['kruskal', four4, DC.four4, { kind: 'kruskal', posthoc: 'holm-sidak' }, { comparisons: 6, corrected: true }],
      ['perm-anova', four4, DC.four4, { kind: 'perm-anova', posthoc: 'holm-sidak' }, { comparisons: 6, corrected: true }],
      ['rm-anova', four4, DC.four4, { kind: 'rm-anova', posthoc: 'tukey', rmMethod: 'auto' }, { comparisons: 6, corrected: true }],
      ['friedman', four4, DC.four4, { kind: 'friedman', posthoc: 'holm-sidak' }, { comparisons: 6, corrected: true }],
      ['unpaired-t', two3, DC.two3, { kind: 'unpaired-t', alternative: 'two-sided', welch: true }, {}],
      ['mannwhitney', two3, DC.two3, { kind: 'mannwhitney', alternative: 'two-sided' }, {}],
      ['perm-t', two3, DC.two3, { kind: 'perm-t', alternative: 'two-sided' }, {}],
      ['paired-t', two3, DC.two3, { kind: 'paired-t', alternative: 'two-sided' }, {}],
      ['wilcoxon', two3, DC.two3, { kind: 'wilcoxon', alternative: 'two-sided' }, {}],
      ['perm-paired', two3, DC.two3, { kind: 'perm-paired', alternative: 'two-sided' }, {}],
      ['twoway', gt, null, { kind: 'twoway', rowFactor: 'Rows', colFactor: 'Columns', phmethod: 'sidak', phdir: 'colsWithinRow', phfamily: 'all' }, { comparisons: 2, corrected: true }],
      ['srh', gt, null, { kind: 'srh', rowFactor: 'Rows', colFactor: 'Columns' }, {}],
      ['multi-t', gt, null, { kind: 'multi-t', test: 'welch', correction: 'holm-sidak' }, { comparisons: 2, corrected: true }],
    ];
    const gridItemsOf = () => ['WT', 'KO'].map((label, i) => ({ label, aName: 'Veh', bName: 'Drug', a: GROUPED[i][0], b: GROUPED[i][1] }));
    for (const [kind, table, fx, spec, res] of SHEETS) {
      for (const answers of [{}, { normalEvidence: 'normal', unit: 'several' }]) {
        const tag = `M5 sheet, ${kind}${answers.unit ? ', answered (normal, several)' : ''}`;
        await withResult(table, spec, answers.unit ? answers : null);
        const sh = await sheetOf();
        const df = await dialogFacts(kind);
        const kinds = df.cards.map((c) => c.kind), nameOf = (k) => (df.cards.find((c) => c.kind === k) || {}).name;
        const paired = ['paired-t', 'wilcoxon', 'perm-paired'].includes(kind);
        // Node: the same module calls as the sheet.
        const groups = fx ? dcGroups(fx) : groupedCells(GROUPED, ['WT', 'KO'], ['Veh', 'Drug']);
        const pr = kind === 'multi-t' ? A.rowsProfile(gridItemsOf(), 'welch') : fx ? A.profile(groups) : gProfile;
        const fam = A.COMPARISON_FAMILIES[kind] ? Object.assign({ family: 'all', method: spec.posthoc }, RANKS.includes(kind) ? { pairtest: 'dunn' } : {}) : {};
        const adv = fx ? nodeAdvice(df.cards, fx, answers, fam.family ? { family: 'all', method: fam.method } : {}) : groupedAdvice(df.cards, answers);
        const tier = adv.tiers[kind];
        const findings = kind === 'multi-t' ? A.checks(pr, { kind: 'multi-t', pairtest: 'welch', method: 'holm-sidak' }, answers)
          : A.checks(pr, Object.assign({ kind }, fam, fx ? {} : { grouped: true }, kind === 'srh' ? { cells: [[4, 4], [4, 4]] } : {}), answers);
        const unit = kind === 'multi-t' ? 'row' : !fx ? 'cell' : paired ? 'pair' : 'group';
        const notes = typeof A.reportNotes === 'function' ? A.reportNotes({ profile: pr, unit }, spec, answers, res) : [{ id: 'no reportNotes', text: '', refs: [] }];
        const CT = A.CHOICE_TEXT || {};
        let role = null, method = null;
        if (fam.family) { method = fam.method; role = A.methodRoles(A.methodContext(kind, 'all', { equalSD: true }), A.comparisonMethods(kind, 'all'), kind === 'anova' ? A.profile(groups) : undefined, { kind })[method]; }
        if (kind === 'twoway') { method = 'sidak'; role = A.methodRoles(A.methodContext('twoway', null, { largestFamily: A.twoWayLargestFamily({ rowNames: ['WT', 'KO'], colNames: ['Veh', 'Drug'] }, 'colsWithinRow'), joined: false }), A.TWO_WAY_METHODS)[method]; }
        if (kind === 'multi-t') { method = 'holm-sidak'; role = A.methodRoles('rows', A.ROW_CORRECTIONS)[method]; }
        const gate = ['anova', 'rm-anova', 'kruskal', 'friedman', 'perm-anova', 'twoway'].includes(kind);
        const also = Object.keys(adv.tiers).filter((k) => k !== kind && ['recommended', 'acceptable'].includes(adv.tiers[k].tier)).map((k) => `${nameOf(k)} (${WORD(adv.tiers[k].tier)})`);
        const refs = new Set([].concat(tier ? tier.refs : [], role ? role.refs : [], gate ? ['motulsky2018'] : [], findings.flatMap((f) => f.refs), notes.flatMap((n) => n.refs)).filter((r) => G.REFERENCES[r]).map(url));
        const testWords = tier ? `${WORD(tier.tier)}: ${tier.why}` : ['paired-t', 'wilcoxon', 'perm-paired', 'rm-anova', 'friedman'].includes(kind) ? CT.matchedNoWord : CT.noWord;
        ok(`${tag}: a closed “Analysis choices” block right after the Report text`, !!sh && sh.block && sh.count === 1 && sh.open === false && sh.summary === 'Analysis choices' && sh.afterReport);
        if (!sh || !sh.block) continue;
        ok(`${tag}: the facts line is the Your data panel’s for this test`, sh.facts === 'Your data: ' + df.facts);
        ok(`${tag}: Your answers in the questions’ own words`, sh.answers === ANS_TEXT(answers));
        ok(`${tag}: the test’s word and reason equal StatAdvice.recommend in Node (${tier ? tier.tier : 'no word'})`, (sh.test.tier || null) === (tier ? tier.tier : null) && sh.test.text.endsWith(' — ' + testWords));
        ok(`${tag}: the comparison method’s word and reason equal StatAdvice.methodRoles in Node`, method ? !!sh.method && sh.method.m === method && !!role && sh.method.tier === role.tier && sh.method.text.endsWith(' — ' + WORD(role.tier) + ': ' + role.why) : sh.method === null);
        ok(`${tag}: Other suitable tests lists the other Recommended or Also acceptable tests by name, each with its own word`, sh.also === 'Other suitable tests: ' + (also.length ? also.join(', ') : 'none'));
        ok(`${tag}: ${gate ? 'says' : 'does not say'} that comparisons were run whatever the overall P value`, gate ? !!CT.noGate && sh.gate === CT.noGate : sh.gate === null);
        ok(`${tag}: the findings equal StatAdvice.checks in Node, as the panel draws them, under their own class`,
          J(sh.findings) === J(findings.map((f) => ({ id: f.id, level: f.level, text: (f.lead || '') + f.text }))) && sh.panelFindings === 0);
        ok(`${tag}: the report sentences equal StatAdvice.reportNotes in Node, under the Report text`, J(sh.notes.map((n) => [n.id, n.text])) === J(notes.map((n) => [n.id, n.text])) && sh.notesUnderReport);
        ok(`${tag}: one Sources list of every ref cited, each resolving`, sh.links.length === refs.size && sh.links.every((l) => refs.has(l)));
      }
    }
    // The other kinds of result have none of it.
    const one = columnTable(['Ratio'], [[98], [104], [110], [95], [101]]);
    for (const [table, spec] of [[four4, { kind: 'descriptive' }], [four4, { kind: 'normality' }], [one, { kind: 'onesample-t', alternative: 'two-sided', mu0: 100 }], [one, { kind: 'wilcoxon', alternative: 'two-sided', mu0: 100 }], [four4, { kind: 'variance' }]]) {
      await withResult(table, spec);
      const sh = await sheetOf();
      ok(`M5 sheet, ${spec.kind}${table === one ? ' (one column)' : ''}: no Analysis choices block and no report sentences`, !!sh && !sh.block && sh.notes.length === 0);
    }
    // Nothing of it is saved in the result.
    await withResult(four4, { kind: 'anova', posthoc: 'tukey' }, { normalEvidence: 'normal' });
    const st = await state();
    ok('M5: nothing of the block is saved: the result record is as loaded', J(st.results[0]) === J({ id: 'res_1', name: 'R', tableId: four4.id, kind: 'anova', spec: { kind: 'anova', posthoc: 'tukey' } }));

    // Requirement 4: the answers are saved with the table.
    await fixture(dcTable(DC.four4));
    const s0 = await state();
    await openDialog(); await clickCard('anova'); await choose('#analyze-family', 'control'); await close();
    ok('M5 answers: opening the dialog, changing options and cancelling without touching the questions leaves getStateJSON unchanged', J(await state()) === J(s0));
    await openDialog(); await answer('analyze-data-evidence', 'normal'); await close();
    const s1 = await state(), d1 = s1.tables[0].design; delete s1.tables[0].design;
    ok('M5 answers: answering one question changes exactly tables[0].design (only the answer that differs from the default)', J(d1) === J({ normalEvidence: 'normal' }) && J(s1) === J(s0));
    await openDialog(); await answer('analyze-data-evidence', 'unsure'); await close();
    ok('M5 answers: answering back to the default removes the design key (an untouched table saves byte-identically)', J(await state()) === J(s0) && !('design' in (await state()).tables[0]));
    // save → reopen → same answers, in the dialog and on the sheet
    await withResult(four4, { kind: 'anova', posthoc: 'tukey' });
    await openDialog(); await answer('analyze-data-unit', 'several'); await answer('analyze-data-evidence', 'lognormal'); await close();
    const saved = await state();
    await fixture(dcTable(DC.two3));
    await load(saved);
    await openDialog();
    const reopened = await run(`document.getElementById('analyze-data-evidence').value + '/' + document.getElementById('analyze-data-unit').value`);
    await close();
    ok('M5 answers: save → reopen gives the same answers in the dialog', J(saved.tables[0].design) === J({ normalEvidence: 'lognormal', unit: 'several' }) && reopened === 'lognormal/several');
    await run(`document.querySelector('.nav-item[data-view="result"]').click()`);
    const reSheet = await sheetOf();
    ok('M5 answers: after reopening, the sheet’s Your answers and report sentences follow the saved answers', !!reSheet && reSheet.answers === ANS_TEXT({ normalEvidence: 'lognormal', unit: 'several' })
      && J(reSheet.notes.map((n) => n.id)) === J(['basis', 'same-unit']) && reSheet.notes[0].text.startsWith('Values were treated as log-normal'));
    // An answer given in the guide while the sheet is open redraws it.
    await load(Object.assign(JSON.parse(J(saved)), { tables: saved.tables.map((t) => Object.assign({}, t, { design: undefined })), active: { view: 'result', id: 'res_1' } }));
    const beforeGuide = await sheetOf();
    await openGuide();
    for (const v of ['independent', 'normal']) await pick(v);
    await closeGuide();
    const afterGuide = await sheetOf();
    ok('M5 answers: an answer in the guide is saved on the table and redraws its open result sheet',
      J((await state()).tables[0].design) === J({ normalEvidence: 'normal' }) && !beforeGuide.notes.some((n) => n.id === 'limitation') && afterGuide.notes.some((n) => n.id === 'limitation')
      && afterGuide.answers === ANS_TEXT({ normalEvidence: 'normal' }));
    // A version-25 project opens with no design anywhere.
    const v25 = { v: 25, counter: 3, tables: [JSON.parse(J(dcTable(DC.four4)))], results: [], graphs: [] };
    await load(v25);
    ok('M5 answers: a version-25 file opens with no design anywhere, at the defaults', !(await state()).tables.some((t) => 'design' in t)
      && (await (async () => { await openDialog(); const v = await run(`document.getElementById('analyze-data-evidence').value + '/' + document.getElementById('analyze-data-unit').value`); await close(); return v; })()) === 'unsure/one');
  }

  ok('renderer reports no console errors', pageErrors.length === 0);
  console.log(`\n${pass} statistical guidance UI checks passed`);
}).then(() => finish(0)).catch((err) => {
  console.error(err);
  finish(1);
});

function finish(code) {
  if (win && !win.isDestroyed()) win.destroy();
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}
