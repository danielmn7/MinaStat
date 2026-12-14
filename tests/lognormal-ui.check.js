// Lognormal data in the real renderer (project version 27): the unpaired t test and the
// Mann-Whitney test with Distribution: Lognormal, One-way ANOVA with Distribution: Lognormal (project
// version 30: tests/lognormal-anova.check.js checks its engine against R and SciPy), the normality tests with Test for: Lognormal
// or both, the "Geometric mean only" graph, the "Your data" advice and report sentence for the
// lognormal t test, and save and reopen. Every number is checked against the engine
// (js/stats-tests.js, js/stats-normality.js), which tests/lognormal.check.js checks against R and
// SciPy. Isolated profile, hidden window.
require('./support/headless'); // keep Electron test windows off the screen
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const T = require('../js/stats-tests.js');
const N = require('../js/stats-normality.js');
const root = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-lognormal-ui-'));
app.setPath('userData', temp);
app.setPath('sessionData', temp);
let win, pass = 0;
const failed = [];
const run = (code) => win.webContents.executeJavaScript(code, true);
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const J = JSON.stringify;
// Every check runs; the run fails at the end with the names of the checks that failed, so a run on
// bytes without the feature names each missing piece instead of stopping at the first.
function ok(name, condition) { if (condition) { console.log('PASS', name); pass++; } else { console.log('FAIL', name); failed.push(name); } }
const near = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-12 * (1 + Math.abs(b));
// As num() in js/app.js writes a number.
function num(v, d = 4) {
  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e5 || a < 1e-4)) return v.toExponential(2);
  return (+v.toFixed(d)).toString();
}
async function click(selector) {
  const point = await run(`(() => {
    const element = document.querySelector(${J(selector)});
    if (!element) return null;
    element.scrollIntoView({ block: 'center', inline: 'nearest' });
    const rect = element.getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
  })()`);
  if (!point) return false;
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
  return true;
}
const openAnalyze = () => run(`Array.from(document.querySelectorAll('.view-actions button')).find((b) => b.textContent.includes('Analyze')).click()`);
// false (and nothing changed) when the control or the option is missing.
const choose = (selector, value) => run(`(() => {
  const select = document.querySelector(${J(selector)});
  if (!select || !Array.from(select.options).some((o) => o.value === ${J(String(value))})) return false;
  select.value = ${J(String(value))};
  select.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
})()`);
const options = (selector) => run(`Array.from(document.querySelectorAll(${J(selector + ' option')})).map((o) => o.value)`);
const textOf = (selector) => run(`(document.querySelector(${J(selector)}) || {}).textContent || ''`);
async function importTable(cols, name) {
  const names = Object.keys(cols);
  const rows = Array.from({ length: Math.max(...names.map((n) => cols[n].length)) }, (_, i) => names.map((n) => cols[n][i] == null ? '' : cols[n][i]).join('\t'));
  await run(`window.StatLab.importText(${J([names.join('\t'), ...rows].join('\n'))}, 'column')`);
  await run(`(() => { const input = document.querySelector('.view-title input'); input.value = ${J(name)}; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  return (await state()).active.id;
}
async function latest() {
  const s = await state();
  const result = s.results[s.results.length - 1] || { spec: {} };
  return { s, result, graph: s.graphs.find((g) => g.id === result.graphId) || { spec: { opts: {} } } };
}
const resultText = (id) => run(`(window.StatLabApp.results.find((r) => r.id === ${J(id)}) || { html: { textContent: '' } }).html.textContent`);
const showTable = (id) => click('.nav-item[data-view="data"][data-id="' + id + '"]');
async function analyze(tableId, kind, setup) {
  await showTable(tableId); await openAnalyze();
  await click(`.test-opt[data-kind="${kind}"]`);
  if (setup) await setup();
  await click('#analyze-go');
  return latest();
}

// Cytokine concentrations (pg/mL): positive, spread by multiplying, 5 per group.
const cols = { Control: [12.1, 25.3, 8.4, 40.2, 17.9], Treated: [55.0, 120.4, 31.7, 210.9, 88.3] };
const A = cols.Control, B = cols.Treated;
const ln = T.lognormalT(A, B, true), plain = T.unpairedT(A, B, true);
const mw = T.mannWhitney(A, B, 'two-sided'), hl = T.hodgesLehmannRatio(A, B);

app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 1320, height: 900, webPreferences: { contextIsolation: true, spellcheck: false, backgroundThrottling: false } });
  const errors = [];
  win.webContents.on('console-message', (details) => { if (details.level === 'error') errors.push(details.message); });
  await win.loadFile(path.join(root, 'index.html'));
  win.webContents.debugger.attach('1.3');
  const tableId = await importTable(cols, 'Cytokine');
  ok('fixture: the lognormal Welch P differs from the ordinary Welch P', Number.isFinite(ln.p) && Math.abs(ln.p - plain.p) > 1e-3);

  // --- The unpaired t test in the dialog ---
  await openAnalyze();
  await click('.test-opt[data-kind="unpaired-t"]');
  ok('the unpaired t test offers Distribution: Normal (the default) or Lognormal', J(await options('#analyze-distribution')) === J(['normal', 'lognormal']) &&
    await run(`(document.querySelector('#analyze-distribution') || {}).value === 'normal'`));
  ok('with Normal nothing about lognormal data is shown', !(await textOf('#analyze-lognormal-note')));
  const chose = await choose('#analyze-distribution', 'lognormal');
  ok('choosing Lognormal says the t test runs on the logarithms and reports geometric means and their ratio', chose &&
    /Runs the t test on the logarithms of the values and reports the geometric means and their ratio/.test(await textOf('#analyze-lognormal-note')));
  ok('the two t tests are named as lognormal tests, Welch’s first and selected', await run(`(() => {
    const s = Array.from(document.querySelectorAll('#analyze-opts select')).find((x) => Array.from(x.options).some((o) => o.value === 'welch'));
    return !!s && s.value === 'welch' && s.options[0].textContent.startsWith('Lognormal Welch’s') && s.options[1].textContent.startsWith('Lognormal t test');
  })()`));
  ok('the spread check runs on the logarithms', /Spread check on the logarithms/.test(await textOf('#analyze-opts')));
  // "Your data": with log-normal values, the advice for two groups is this option, not a log-transformed copy.
  await choose('#analyze-data-evidence', 'lognormal');
  const smallN = await textOf('.finding[data-id="small-n"] .finding-text');
  ok('Your data: log-normal values point to Distribution: Lognormal below', smallN.endsWith('For values known to be log-normal, analyse the logarithms: choose Distribution: Lognormal below, which runs the t test on the logarithms.'));
  await click('#analyze-go');
  let { s, result, graph } = await latest();
  ok('the run stores lognormal: true with Welch’s test', result.spec.kind === 'unpaired-t' && result.spec.lognormal === true && result.spec.welch === true);
  ok('the result is named Lognormal t test', result.name === 'Lognormal t test: Control vs Treated');
  ok('its bracket carries the engine’s lognormal Welch P', graph.spec.opts.sig && graph.spec.opts.sig.length === 1 && near(graph.spec.opts.sig[0].p, ln.p));
  ok('the graph shows the values on a log axis with their geometric means', graph.spec.chartType === 'dot' && graph.spec.opts.errorType === 'geomean' && !!graph.spec.opts.yAxis && graph.spec.opts.yAxis.log === true);
  let text = await resultText(result.id);
  ok('the sheet shows each geometric mean with its CI, and the ratio with its 95% CI, from the engine',
    text.includes(`${num(ln.gmean1)}  (${num(ln.gm1lo)} – ${num(ln.gm1hi)})`) && text.includes(`${num(ln.gmean2)}  (${num(ln.gm2lo)} – ${num(ln.gm2hi)})`) &&
    text.includes('Ratio of geometric means Control / Treated (95% CI)') && text.includes(`${num(ln.ratio)}  (${num(ln.ci95lo)} – ${num(ln.ci95hi)})`));
  ok('the report sentence says the t test ran on the logarithms, not on the values as entered', text.includes('the t test was run on their logarithms.') && !text.includes('used the values as entered'));

  // --- A normal unpaired t test is stored as before ---
  ({ result } = await analyze(tableId, 'unpaired-t'));
  ok('an unpaired t test with Normal stores no distribution field, as before', result.spec.kind === 'unpaired-t' && !('lognormal' in result.spec) && result.name === 't test: Control vs Treated');

  // --- Mann-Whitney with Lognormal ---
  ({ result, graph } = await analyze(tableId, 'mannwhitney', () => choose('#analyze-distribution', 'lognormal')));
  ok('the Mann-Whitney test stores lognormal: true', result.spec.kind === 'mannwhitney' && result.spec.lognormal === true && result.name === 'Mann-Whitney (lognormal): Control vs Treated');
  ok('its P is the Mann-Whitney P of the values themselves', graph.spec.opts.sig && near(graph.spec.opts.sig[0].p, mw.p));
  text = await resultText(result.id);
  ok('it adds the Hodges–Lehmann ratio with its interval from the engine', !hl.error && !hl.unbounded && text.includes(`${num(hl.ratio)}  (${num(hl.lo)} – ${num(hl.hi)})`));

  // --- The normality tests ---
  await showTable(tableId); await openAnalyze();
  await click('.test-opt[data-kind="normality"]');
  ok('the normality card is named Normality and lognormality tests', /Normality and lognormality tests/.test(await textOf('.test-opt[data-kind="normality"]')));
  ok('Test for offers normal, lognormal or both, normal first', J(await options('#analyze-normality-target')) === J(['normal', 'lognormal', 'both']));
  await choose('#analyze-normality-target', 'both');
  await click('#analyze-go');
  ({ result } = await latest());
  ok('the run stores distribution: both', result.spec.kind === 'normality' && result.spec.distribution === 'both');
  text = await resultText(result.id);
  const fit = N.normalVsLognormal(A), lognormalWins = fit.logRatio > 0;
  ok('each group is tested as normal and on its logarithms, and the better fit is named with the engine’s likelihood ratio',
    text.includes('Control · lognormal (tests on the logarithms)') && text.includes('Control · which fits better, normal or lognormal') &&
    text.includes(`${lognormalWins ? 'Lognormal' : 'Normal'} is more likely: about ${num(Math.exp(Math.abs(fit.logRatio)), 3)} times as likely as ${lognormalWins ? 'normal' : 'lognormal'}.`));

  // --- A zero cannot be lognormal ---
  const zeroId = await importTable({ Baseline: [0, 3.1, 4.2, 5.5, 2.2], Dosed: [1.2, 2.5, 3.3, 4.1, 5.0] }, 'With a zero');
  await openAnalyze();
  await click('.test-opt[data-kind="unpaired-t"]');
  await choose('#analyze-distribution', 'lognormal');
  ok('choosing Lognormal with a zero names the value and says the test cannot run', /Baseline has 1 value that is zero or negative/.test(await textOf('#analyze-lognormal-note')) &&
    /test cannot run on these data/.test(await textOf('#analyze-lognormal-note')));
  await click('#analyze-go');
  ({ result, graph } = await latest());
  text = await resultText(result.id);
  ok('the run is unavailable, names the zero and draws no bracket', result.tableId === zeroId && /Lognormal t test unavailable/.test(text) &&
    /Baseline has 1 value that is zero or negative/.test(text) && !(graph.spec.opts.sig || []).length);

  // --- The graph's error-bar choice ---
  s = await state();
  const lnResult = s.results.find((r) => r.name === 'Lognormal t test: Control vs Treated');
  const lnGraph = lnResult && s.graphs.find((g) => g.id === lnResult.graphId);
  if (lnGraph) await click(`.nav-item[data-view="graph"][data-id="${lnGraph.id}"]`);
  ok('Error bars offers Geometric mean only on the dot graph, and it is selected', !!lnGraph && await run(`(() => {
    const s = Array.from(document.querySelectorAll('select')).find((x) => Array.from(x.options).some((o) => o.value === 'geomean'));
    return !!s && s.value === 'geomean' && s.querySelector('option[value="geomean"]').textContent === 'Geometric mean only';
  })()`));

  // --- One-way ANOVA with Distribution: Lognormal (project version 30) ---
  const il6 = { Vehicle: [6.65, 8.22, 27.05, 9.28, 18.08, 13.55, 7.12, 5.8], 'Drug A': [7.26, 15.39, 15.49, 16, 5.2, 12.05, 11.91, 20.56], 'Drug B': [28.28, 37.75, 18.41, 20.05, 33.94, 30.13, 46.06, 26.96] };
  const il6Names = Object.keys(il6), il6Groups = il6Names.map((name) => ({ name, values: il6[name] }));
  const lnA = T.lognormalANOVA(il6Groups), plainA = T.oneWayANOVA(il6Groups), lnBF = T.brownForsythe(lnA.logs);
  const lnTukey = T.lognormalRatios(T.posthoc(lnA.anova, 'tukey'));
  const pairText = (c) => `${c.a} vs ${c.b}${num(c.ratio)}${num(c.ratioLo, 3)} – ${num(c.ratioHi, 3)}`;
  const bracketsMatch = (sig, ph) => Array.isArray(sig) && sig.length === ph.comparisons.length && ph.comparisons.every((c) => sig.some((b) =>
    Math.min(b.i, b.j) === Math.min(il6Names.indexOf(c.a), il6Names.indexOf(c.b)) && Math.max(b.i, b.j) === Math.max(il6Names.indexOf(c.a), il6Names.indexOf(c.b)) && near(b.p, c.p)));
  const optionTexts = (selector) => run(`Array.from(document.querySelectorAll(${J(selector + ' option')})).map((o) => o.textContent)`);
  const il6Id = await importTable(il6, 'IL-6 level');
  ok('fixture: the lognormal ANOVA P differs from the ordinary ANOVA P', Number.isFinite(lnA.anova.p) && Math.abs(lnA.anova.p - plainA.p) > 1e-5);
  await showTable(il6Id); await openAnalyze();
  await click('.test-opt[data-kind="anova"]');
  ok('One-way ANOVA offers Distribution: Normal — compare means (the default) or Lognormal — compare geometric means (ANOVA on the logarithms)',
    J(await optionTexts('#analyze-distribution')) === J(['Normal — compare means', 'Lognormal — compare geometric means (ANOVA on the logarithms)']) &&
    await run(`(document.querySelector('#analyze-distribution') || {}).value === 'normal'`));
  ok('with Normal the comparisons include the test for linear trend, and the SD choice reads as before', (await options('#analyze-family')).includes('trend') &&
    (await optionTexts('#analyze-equal-sd')).every((t, i) => t.startsWith(['Assume equal SDs (ordinary ANOVA)', 'Don’t assume equal SDs (Welch’s ANOVA)'][i])));
  const roleText = () => textOf('#analyze-method-role');
  const RATIO_CI = 'a 95% confidence interval for each ratio of geometric means', DIFF_CI = 'a 95% confidence interval for each difference';
  ok('with Normal, Tukey’s line promises an interval for each difference, as before', (await roleText()).includes(DIFF_CI));
  await choose('#analyze-distribution', 'lognormal');
  ok('with Lognormal, Tukey’s line and the method guide promise an interval for each ratio of geometric means',
    (await roleText()).includes(RATIO_CI) && !(await roleText()).includes(DIFF_CI) && (await textOf('#analyze-method-guide')).includes(RATIO_CI) && !(await textOf('#analyze-method-guide')).includes(DIFF_CI));
  await choose('#analyze-family', 'control');
  ok('and so does Dunnett’s, against a control', (await roleText()).includes(RATIO_CI) && !(await roleText()).includes(DIFF_CI));
  await choose('#analyze-family', 'all');
  ok('choosing Lognormal says the ANOVA and the comparisons run on the logarithms', (await textOf('#analyze-lognormal-note')).startsWith('Runs the ANOVA and the comparisons on the logarithms of the values.'));
  ok('with Lognormal the SD choice speaks of geometric SDs', (await optionTexts('#analyze-equal-sd')).every((t, i) => t.startsWith(['Assume equal geometric SDs (lognormal ANOVA)', 'Don’t assume equal geometric SDs (lognormal Welch’s ANOVA)'][i])));
  ok('with Lognormal the test for linear trend is not offered', !(await options('#analyze-family')).includes('trend') && (await options('#analyze-family')).includes('all'));
  await click('#analyze-go');
  ({ s, result, graph } = await latest());
  ok('the run stores lognormal: true on a one-way ANOVA with Tukey', result.spec.kind === 'anova' && result.spec.lognormal === true && (result.spec.posthoc || 'tukey') === 'tukey' && !('equalSD' in result.spec));
  ok('the result is named Lognormal one-way ANOVA', result.name === 'Lognormal one-way ANOVA');
  ok('the graph shows the values on a log axis with their geometric means', graph.spec.chartType === 'dot' && graph.spec.opts.errorType === 'geomean' && !!graph.spec.opts.yAxis && graph.spec.opts.yAxis.log === true);
  ok('its brackets carry the engine’s Tukey P values on the logarithms', bracketsMatch(graph.spec.opts.sig, lnTukey));
  text = await resultText(result.id);
  ok('the sheet gives F and P of the ANOVA on the logarithms, from the engine', text.includes('ANOVA on the natural logarithms of the values') && text.includes(`F(2, 21) = ${num(lnA.anova.F, 4)}`));
  ok('the sheet lists each group’s n, geometric mean, 95% CI and geometric SD, from the engine',
    lnA.geo.every((g) => text.includes(`${g.name}${g.n}${num(g.gmean)}${num(g.gmLo)} – ${num(g.gmHi)}${num(g.gsd)}`)));
  ok('each comparison is the ratio of geometric means with its 95% CI, from the engine', text.includes('Ratio95% CI of ratio') && lnTukey.comparisons.every((c) => text.includes(pairText(c))));
  ok('the sheet says which way each ratio goes', text.includes('Ratio: the first group’s geometric mean ÷ the second’s; 1 means no difference.'));
  ok('the sheet’s Analysis choices give Tukey’s reason in ratios', text.includes(RATIO_CI) && !text.includes(DIFF_CI));
  ok('the spread tests run on the logarithms, as tests of equal geometric SDs', text.includes('Equal geometric SD tests (on the logarithms)') && text.includes(`W(${lnBF.df1}, ${lnBF.df2}) = ${num(lnBF.W, 4)}`));
  ok('the lognormality check runs on the logarithms', text.includes('Lognormality check'));

  // Welch's version with Dunnett T3, then each group against a control.
  ({ result, graph } = await analyze(il6Id, 'anova', async () => { await choose('#analyze-distribution', 'lognormal'); await choose('#analyze-equal-sd', 'welch'); await choose('#analyze-method', 'dunnett-t3'); }));
  const lnT3 = T.lognormalRatios(T.posthoc(lnA.anova, 'dunnett-t3'));
  ok('Lognormal Welch’s ANOVA stores equalSD: false with lognormal: true, and is named so', result.spec.lognormal === true && result.spec.equalSD === false && result.spec.posthoc === 'dunnett-t3' && result.name === 'Lognormal Welch’s ANOVA');
  text = await resultText(result.id);
  ok('its verdict comes from Welch’s F on the logarithms, from the engine', text.includes(`F(2, ${num(lnA.anova.welch.df2, 1)}) = ${num(lnA.anova.welch.F, 4)}`) && text.includes('Ordinary ANOVA on the natural logarithms (assumes equal geometric SDs)'));
  ok('its Dunnett T3 ratios and brackets come from the engine', lnT3.comparisons.every((c) => text.includes(pairText(c))) && bracketsMatch(graph.spec.opts.sig, lnT3));
  ({ result } = await analyze(il6Id, 'anova', async () => { await choose('#analyze-distribution', 'lognormal'); await choose('#analyze-family', 'control'); }));
  const lnDn = T.lognormalRatios(T.posthoc(lnA.anova, 'dunnett', { control: 0 }));
  text = await resultText(result.id);
  ok('against a control, each ratio is the group’s geometric mean over the control’s, and the sheet says so', result.name === 'Lognormal one-way ANOVA · Dunnett vs Vehicle' &&
    lnDn.comparisons.every((c) => c.b === 'Vehicle' && text.includes(pairText(c))) && text.includes('Ratio: each group’s geometric mean ÷ the control’s; 1 means no difference.'));
  ({ result } = await analyze(il6Id, 'anova'));
  ok('a one-way ANOVA with Normal stores no distribution field and keeps its name', result.spec.kind === 'anova' && !('lognormal' in result.spec) && result.name === 'One-way ANOVA');

  // The equal-SD advice judges the logarithms; "Your data" points to the option.
  const SA = require('../js/stat-advice.js');
  const spread = { A: [10, 18, 30], B: [100, 200, 400, 150], C: [1000, 2000, 4000, 3000, 1500] };
  const spreadGroups = Object.keys(spread).map((name) => ({ name, values: spread[name] }));
  ok('fixture: unequal n; the values’ variance ratio is above 1.5, the logarithms’ is not', SA.profile(spreadGroups).varianceRatio > 1.5 &&
    SA.profile(spreadGroups.map((g) => ({ name: g.name, values: g.values.map(Math.log) }))).varianceRatio <= 1.5);
  const spreadId = await importTable(spread, 'Spread');
  await showTable(spreadId); await openAnalyze();
  await click('.test-opt[data-kind="anova"]');
  const recommendedSD = () => run(`(() => { const s = document.querySelector('#analyze-equal-sd'); const o = s && Array.from(s.options).find((x) => x.textContent.includes('(recommended)')); return o ? o.value : null; })()`);
  const sdWithNormal = await recommendedSD();
  await choose('#analyze-distribution', 'lognormal');
  ok('the recommended SD choice follows the spread of the values with Normal and of the logarithms with Lognormal', sdWithNormal === 'welch' && await recommendedSD() === 'equal');
  const tukeyWhy = (pr) => SA.methodRoles('all', ['tukey'], pr, { kind: 'anova' }).tukey.why;
  const rawWhy = tukeyWhy(SA.profile(spreadGroups)), logWhy = tukeyWhy(SA.profile(spreadGroups.map((g) => ({ name: g.name, values: g.values.map(Math.log) })))).replace(DIFF_CI, RATIO_CI);
  ok('fixture: Tukey’s reason differs between the values and their logarithms', rawWhy !== logWhy && !rawWhy.includes(RATIO_CI));
  ok('with Lognormal, Tukey’s line follows the logarithms', (await roleText()) === logWhy || (await roleText()).includes(logWhy));
  await choose('#analyze-data-evidence', 'lognormal');
  ok('Your data: with log-normal values and small groups, the advice is Distribution: Lognormal below', (await textOf('.finding[data-id="small-n"] .finding-text')).endsWith('choose Distribution: Lognormal below, which runs the ANOVA on the logarithms.'));
  ok('Your data: One-way ANOVA’s reason names the option', (await textOf('#analyze-data-test')).includes('On log values: choose Distribution: Lognormal in its options, which runs the ANOVA on the logarithms.'));
  await click('#analyze-go');
  ({ result } = await latest());
  text = await resultText(result.id);
  ok('the report sentence says the ANOVA ran on the logarithms', text.includes('Values were treated as log-normal on outside evidence (concentrations, expression); the ANOVA was run on their logarithms.'));
  ok('the sheet’s Analysis choices judge Tukey on the logarithms, as the dialog did', text.includes(logWhy) && !text.includes(rawWhy));

  // Zero or negative values.
  const anovaZeroId = await importTable({ A: [1.2, 2.5, 0], B: [3.1, 4.4, 5.2], C: [6.3, 7.1, 8.8] }, 'Three groups with a zero');
  await showTable(anovaZeroId); await openAnalyze();
  await click('.test-opt[data-kind="anova"]');
  await choose('#analyze-distribution', 'lognormal');
  ok('with a zero the dialog warns before running, and names Kruskal-Wallis', (await textOf('#analyze-lognormal-note')).includes('A lognormal distribution has only positive values, so this test cannot run on these data. Choose Normal, or the Kruskal-Wallis test.'));
  await click('#analyze-go');
  ({ result, graph } = await latest());
  text = await resultText(result.id);
  ok('run anyway, the result is unavailable and gives no P value or bracket', text.includes('Lognormal ANOVA cannot be computed:') && text.includes('A lognormal distribution has only positive values') && !(graph.spec.opts.sig || []).length);

  // --- Save and reopen ---
  s = await state();
  ok('the project is saved at version 30', s.v === 30);
  await run(`window.StatLab.loadStateJSON(${J(J(s))})`);
  const reopened = await state();
  ok('the lognormal analyses and their graphs survive save and reopen', J(reopened.results.map((r) => r.spec)) === J(s.results.map((r) => r.spec)) &&
    J(reopened.graphs.map((g) => [g.spec.opts.errorType, g.spec.opts.yAxis, g.spec.opts.sig])) === J(s.graphs.map((g) => [g.spec.opts.errorType, g.spec.opts.yAxis, g.spec.opts.sig])) &&
    reopened.results.some((r) => r.spec.lognormal === true) && reopened.results.some((r) => r.spec.distribution === 'both'));
  // Five: Tukey, Welch's with Dunnett T3 and Dunnett vs Vehicle on IL-6 level, the Spread table's, and the unavailable one on the table with a zero.
  ok('the lognormal one-way ANOVAs survive save and reopen', reopened.results.filter((r) => r.spec.kind === 'anova' && r.spec.lognormal === true).length === 5);

  ok('no renderer errors', errors.length === 0);
  if (failed.length) { console.log(`\n${failed.length} lognormal UI checks FAILED:\n` + failed.map((n) => '  ' + n).join('\n')); finish(1); return; }
  console.log(`\n${pass} lognormal UI checks passed`);
  finish(0);
}).catch((error) => { console.error(error); finish(1); });
function finish(code) {
  if (win && !win.isDestroyed()) win.destroy();
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}
