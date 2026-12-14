// 95% simultaneous confidence intervals of the comparisons after two-way ANOVA: ordinary,
// repeated measures and the mixed-effects model. Reference values come from released R packages
// (twoway-intervals-reference.R, frozen in twoway-intervals-reference.json): emmeans for the
// model-based intervals (Kenward-Roger df through pbkrtest for repeated measures and the mixed
// model), stats::t.test for repeated measures without the sphericity assumption, mvtnorm::qmvt
// for Dunnett's critical value, and stats::qtukey for Tukey critical values at many df.
// Both R and this check read the same data (twoway-intervals-fixtures.json, rm-mixed-fixtures.json).
const T = require('../js/stats-tests.js');
const M = require('../js/stats-mixed.js');
const FX = require('./twoway-intervals-fixtures.json');
const RMFX = require('./rm-mixed-fixtures.json');
const R = require('./twoway-intervals-reference.json');
const H = T._internal;

let pass = 0, fail = 0;
function ok(name, cond) { if (!cond) console.log('FAIL', name); cond ? pass++ : fail++; }
// The estimate and the endpoints are compared relative to the interval's half-width: an endpoint
// near zero would make a relative error meaningless. A fitted mixed model is found iteratively by
// both programs, which agree to about 1e-6, so those cases use 1e-5.
function sameInterval(name, c, r, tol) {
  const half = Math.abs(r.hi - r.lo) / 2;
  const good = !!c && Number.isFinite(c.ci95lo) && Number.isFinite(c.ci95hi) && Math.abs(c.diff - r.diff) <= tol * half
    && Math.abs(c.ci95lo - r.lo) <= tol * half && Math.abs(c.ci95hi - r.hi) <= tol * half;
  if (!good) console.log('FAIL', name, c ? `got ${c.ci95lo} to ${c.ci95hi} (diff ${c.diff}), expected ${r.lo} to ${r.hi} (diff ${r.diff})` : 'no such comparison');
  good ? pass++ : fail++;
}
const names = (n, p) => Array.from({ length: n }, (_, i) => p + (i + 1));
const fitOf = (cells, opts) => T.twoWayANOVA(cells, names(cells.length, 'R'), names(cells[0].length, 'C'), opts);
const rmOf = (name, opts) => { const g = RMFX[name].grid; return M.twoWayRepeated(g, names(g.length, 'R'), names(g[0].length, 'C'), Object.assign({ matching: RMFX[name].matching }, opts)); };
// Every reference row is matched to the engine's comparison with the same family and levels.
function compareCase(tag, comps, ref, tol) {
  const rows = ref && Array.isArray(ref.rows) ? ref.rows : [];
  ok(tag + ': one comparison per reference row', rows.length > 0 && comps.length === rows.length);
  rows.forEach((r) => {
    const c = comps.find((x) => x.a === r.a && x.b === r.b && (r.within === '—' || x.within === r.within));
    sameInterval(`${tag}: ${r.within === '—' ? '' : r.within + ', '}${r.a} vs ${r.b}`, c, r, tol);
  });
}
// The interval and the adjusted P value must tell the same story: zero lies outside the 95%
// interval exactly when P < 0.05.
function agrees(tag, comps) {
  ok(tag + ': has comparisons with intervals', comps.length > 0 && comps.every((c) => Number.isFinite(c.ci95lo) && Number.isFinite(c.ci95hi)));
  ok(tag + ': zero is outside the interval exactly when P < 0.05', comps.every((c) => (c.ci95lo > 0 || c.ci95hi < 0) === (c.p < 0.05)));
}
const noInterval = (comps) => comps.length > 0 && comps.every((c) => c.ci95lo === undefined && c.ci95hi === undefined);

// ---- Ordinary two-way ANOVA (unequal n, interaction fitted) ----
const unbal = fitOf(FX.unbal.cells), U = R.ordinary.unbal;
const PH = (model, method, dir, opts) => T.twoWayPosthoc(model, method, dir, opts).comparisons;
for (const adj of ['tukey', 'sidak', 'bonferroni', 'none']) {
  const method = adj === 'none' ? 'lsd' : adj;
  compareCase(`ordinary, ${method}, column groups within each row (one family per row)`, PH(unbal, method, 'colsWithinRow', { families: 'each' }), U[`colsWithinRow/${adj}/each`], 1e-6);
}
for (const adj of ['sidak', 'bonferroni']) compareCase(`ordinary, ${adj}, column groups within each row (one family)`, PH(unbal, adj, 'colsWithinRow', { families: 'all' }), U[`colsWithinRow/${adj}/all`], 1e-6);
compareCase('ordinary, tukey, rows within each column group', PH(unbal, 'tukey', 'rowsWithinCol'), U['rowsWithinCol/tukey/each'], 1e-6);
compareCase('ordinary, tukey, every cell vs every cell', PH(unbal, 'tukey', 'cells'), U['cells/tukey'], 1e-6);
compareCase('ordinary, sidak, column-group means', PH(unbal, 'sidak', 'colMeans'), U['colMeans/sidak'], 1e-6);
// Monte Carlo reference (qmvt): compared to 2e-4 of the half-width.
compareCase('ordinary, dunnett vs C2 within each row', PH(unbal, 'dunnett', 'colsWithinRow', { control: 1 }), U['colsWithinRow/dunnett/each'], 2e-4);
compareCase('ordinary, both simple effects, sidak, one family', PH(unbal, 'sidak', 'simpleBoth', { families: 'all' }), U['simpleBoth/sidak/all'], 1e-6);
compareCase('ordinary, both simple effects, bonferroni, one family', PH(unbal, 'bonferroni', 'simpleBoth', { families: 'all' }), U['simpleBoth/bonferroni/all'], 1e-6);
compareCase('ordinary, both simple effects, sidak, one family per row and per column group', PH(unbal, 'sidak', 'simpleBoth', { families: 'each' }), U['simpleBoth/sidak/each'], 1e-6);
compareCase('ordinary, both main effects, sidak, one family', PH(unbal, 'sidak', 'meansBoth', { families: 'all' }), U['meansBoth/sidak/all'], 1e-6);
// No interaction term (balanced): the estimated marginal means.
const additive = fitOf(FX.bal.cells, { interaction: false }), B = R.ordinary.bal;
compareCase('no interaction, tukey, column-group means', PH(additive, 'tukey', 'colMeans'), B['colMeans/tukey'], 1e-6);
compareCase('no interaction, bonferroni, column-group means', PH(additive, 'bonferroni', 'colMeans'), B['colMeans/bonferroni'], 1e-6);
compareCase('no interaction, dunnett vs C2, column-group means', PH(additive, 'dunnett', 'colMeans', { control: 1 }), B['colMeans/dunnett'], 2e-4);
// Step-down and FDR methods define no interval, so the engine gives none.
for (const m of ['holm', 'holm-sidak', 'fdr-bh', 'fdr-bky', 'fdr-by']) ok(`ordinary, ${m}: no interval`, noInterval(PH(unbal, m, 'colsWithinRow')));
ok('ordinary, both simple effects, Holm, one family: no interval', noInterval(PH(unbal, 'holm', 'simpleBoth', { families: 'all' })));
for (const m of ['tukey', 'dunnett', 'sidak', 'bonferroni', 'lsd']) {
  for (const dir of ['colsWithinRow', 'rowsWithinCol', 'colMeans', 'cells']) agrees(`ordinary, ${m}, ${dir}`, PH(unbal, m, dir, { control: 1 }));
}
agrees('ordinary, an unknown saved method keeps Šídák and its intervals', PH(unbal, 'zzz', 'colsWithinRow'));
ok('ordinary, an unknown saved method: the intervals are Šídák\'s', PH(unbal, 'zzz', 'colsWithinRow').every((c, i) => c.ci95lo === PH(unbal, 'sidak', 'colsWithinRow')[i].ci95lo));

// ---- Repeated measures (sphericity assumed) and the mixed-effects model: Kenward-Roger df ----
for (const [name, opts] of [['splitBalanced', { method: 'rm', sphericity: true }], ['splitBalanced', { method: 'mixed' }], ['splitMissing', { method: 'mixed' }], ['bothMissing', { method: 'mixed' }]]) {
  const model = rmOf(name, opts), ref = R.repeated[name].cases, tag = `${name} (${opts.method}${opts.sphericity ? ', sphericity assumed' : ''})`;
  const RPH = (method, dir, o) => M.twoWayRepeatedPosthoc(model, method, dir, o).comparisons;
  for (const adj of ['tukey', 'sidak', 'none']) {
    const method = adj === 'none' ? 'lsd' : adj;
    compareCase(`${tag}, ${method}, column groups within each row`, RPH(method, 'colsWithinRow', { families: 'each' }), ref[`colsWithinRow/${adj}/each`], 1e-5);
  }
  compareCase(`${tag}, sidak, column groups within each row (one family)`, RPH('sidak', 'colsWithinRow', { families: 'all' }), ref['colsWithinRow/sidak/all'], 1e-5);
  compareCase(`${tag}, tukey, rows within each column group`, RPH('tukey', 'rowsWithinCol'), ref['rowsWithinCol/tukey/each'], 1e-5);
  compareCase(`${tag}, bonferroni, column-group means`, RPH('bonferroni', 'colMeans'), ref['colMeans/bonferroni'], 1e-5);
  for (const m of ['tukey', 'dunnett', 'sidak', 'bonferroni', 'lsd']) agrees(`${tag}, ${m}, column groups within each row`, RPH(m, 'colsWithinRow', { families: 'each', control: 1 }));
  agrees(`${tag}, dunnett, every cell vs a control cell`, RPH('dunnett', 'cells', { control: 2 }));
  ok(`${tag}, holm-sidak: no interval`, noInterval(RPH('holm-sidak', 'colsWithinRow')));
  ok(`${tag}, FDR: no interval`, noInterval(RPH('fdr-bh', 'rowsWithinCol')));
}
{
  // Both directions in one family (repeated measures): Šídák over every comparison.
  const model = rmOf('splitMissing', { method: 'mixed' });
  const all = M.twoWayRepeatedPosthoc(model, 'sidak', 'simpleBoth', { families: 'all' }).comparisons;
  const each = M.twoWayRepeatedPosthoc(model, 'sidak', 'simpleBoth', { families: 'each' }).comparisons;
  agrees('splitMissing (mixed), both simple effects, sidak, one family', all);
  ok('splitMissing (mixed), both simple effects: one family gives wider intervals than one family per row and per column group',
    all.length === each.length && all.every((c, i) => c.ci95hi - c.ci95lo > each[i].ci95hi - each[i].ci95lo));
  ok('splitMissing (mixed), both simple effects, Holm, one family: no interval', noInterval(M.twoWayRepeatedPosthoc(model, 'holm', 'simpleBoth', { families: 'all' }).comparisons));
}

// ---- Repeated measures without the sphericity assumption: each comparison uses its two means' data ----
{
  const model = rmOf('splitBalanced', { method: 'rm' }), ref = R.data.splitBalanced, each = { families: 'each' };
  ok('splitBalanced (rm, no sphericity): comparisons come from the data', M.twoWayRepeatedPosthoc(model, 'sidak', 'rowsWithinCol', each).basis === 'data');
  compareCase('splitBalanced (rm, no sphericity), sidak, rows within each column group (paired t)', M.twoWayRepeatedPosthoc(model, 'sidak', 'rowsWithinCol', each).comparisons, ref['rowsWithinCol/sidak/each'], 1e-6);
  compareCase('splitBalanced (rm, no sphericity), tukey, rows within each column group (paired t)', M.twoWayRepeatedPosthoc(model, 'tukey', 'rowsWithinCol').comparisons, ref['rowsWithinCol/tukey/each'], 1e-6);
  compareCase('splitBalanced (rm, no sphericity), sidak, column groups within each row (Welch)', M.twoWayRepeatedPosthoc(model, 'sidak', 'colsWithinRow', each).comparisons, ref['colsWithinRow/sidak/each'], 1e-6);
  agrees('splitBalanced (rm, no sphericity), dunnett, rows within each column group', M.twoWayRepeatedPosthoc(model, 'dunnett', 'rowsWithinCol', { control: 1 }).comparisons);
}

// ---- critTable: Tukey critical values at many df, read from the interpolant ----
// (read defensively: on older bytes, without these helpers, each check fails by name)
{
  const has = typeof H.critTable === 'function' && typeof H.tukeyQCrit === 'function';
  const counted = (fn) => { let n = 0; return { solve: (df) => { n++; return fn(df); }, calls: () => n }; };
  for (const ref of R.qtukey) {
    const c = counted((df) => H.tukeyQCrit(ref.k, df));
    const table = has ? H.critTable(ref.df, c.solve) : new Map();
    ok(`critTable k=${ref.k}: more distinct df than it solves one by one`, has && ref.df.length > H.CRIT_DIRECT);
    ok(`critTable k=${ref.k}: fewer exact solves than df (${c.calls()} for ${ref.df.length})`, has && c.calls() < ref.df.length);
    const worst = Math.max(...ref.df.map((df, i) => Math.abs(table.get(df) - ref.q[i]) / ref.q[i]));
    ok(`critTable k=${ref.k}: every value within 2e-7 of qtukey (worst ${worst})`, worst <= 2e-7);
  }
  const few = counted((df) => H.tukeyQCrit(4, df));
  const small = has ? H.critTable([10, 12.5, 30], few.solve) : new Map();
  ok('critTable: a few df are solved exactly, one by one', has && few.calls() === 3 && small.get(12.5) === H.tukeyQCrit(4, 12.5));
}

// ---- The root finder: a handful of evaluations, not a bisection ----
// Every Tukey, Dunnett and Dunnett T3 interval solves for its critical value, about 2-3 ms per
// evaluation. Halving the kept end at every step (the old rule) needed about 25 evaluations.
{
  const C = require('../js/stats-core.js');
  let n = 0, x = NaN;
  if (typeof H.criticalValue === 'function') x = H.criticalValue((t) => { n++; return C.studentTtwoTailP(t, 12); }, 0.05);
  ok(`criticalValue: the t quantile in at most 12 evaluations (took ${n})`, n > 0 && n <= 12 && Math.abs(x - C.studentTinv(0.975, 12)) < 1e-8);
}

// ---- Dunnett critical values shared between families (repeated measures) ----
// A value is reused only for a family with the same size, df and correlations.
{
  const items = (diffs) => diffs.map((d, i) => ({ i: i + 1, j: 0, diff: d, se: 0.8, df: 14 }));
  const fresh = (lambdas) => H.finishComparisons(items([1.2, -0.4, 2.1]), 'dunnett', { k: 4, ownDf: true, lambdas });
  const memo = new Map(), L1 = [0.3, 0.4, 0.35], L2 = [0.75, 0.8, 0.7];
  H.finishComparisons(items([1.2, -0.4, 2.1]), 'dunnett', { k: 4, ownDf: true, lambdas: L1, critMemo: memo });
  const shared = H.finishComparisons(items([1.2, -0.4, 2.1]), 'dunnett', { k: 4, ownDf: true, lambdas: L2, critMemo: memo });
  const own = fresh(L2), other = fresh(L1);
  ok('Dunnett: a family with other correlations does not reuse the stored critical value', shared[0].ci95hi === own[0].ci95hi && own[0].ci95hi !== other[0].ci95hi);
}

console.log(`${pass} two-way interval checks passed${fail ? `, ${fail} failed` : ''}`);
if (fail) process.exit(1);
