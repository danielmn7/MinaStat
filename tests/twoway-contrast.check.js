// Two-way ANOVA: the difference in change (interaction contrast) with its 95% CI, pooled and
// unequal-variance (Welch), and the Brown–Forsythe spread check across the cells (statistic S3).
// Reference values come from twoway-contrast-reference.R, frozen in twoway-contrast-reference.json:
//   pooled line     emmeans::contrast(emmeans(lm(y ~ r * cc), ~ r * cc), interaction = "pairwise")
//   interaction F   stats::anova(lm(y ~ r * cc))
//   Brown–Forsythe  stats::anova(lm(abs(y - ave(y, cell, FUN = median)) ~ cell))
// The Welch line is COMPOSED in base R from the published Welch–Satterthwaite formula: no
// released package gives it for a factorial contrast, so it is checked against the formula only.
// Its independent anchor: with the same n and variance in every cell, Welch equals pooled.
// Each failing check prints FAIL with its name, and the run carries on.
const T = require('../js/stats-tests.js');
const R = require('./twoway-contrast-reference.json');

let pass = 0, fail = 0;
function ok(name, cond) {
  if (!cond) console.log('FAIL', name);
  cond ? pass++ : fail++;
}
const list = (v) => [].concat(v); // jsonlite writes a one-value vector as a bare number
const rel = (got, exp, tol) => Number.isFinite(got) && Math.abs(got - exp) <= tol * Math.max(Math.abs(exp), 1e-300);
const closeP = (got, exp, tol = 1e-7) => Number.isFinite(got) && got >= 0 && got <= 1 && Math.abs(got - exp) <= tol * Math.max(exp, 1e-12) + 1e-15;
const tryRun = (fn) => { try { return fn(); } catch (e) { return { thrown: e.message }; } };
const contrasts = (m) => (typeof T.interactionContrasts === 'function' ? tryRun(() => T.interactionContrasts(m)) : undefined);
const cellsOf = (f) => list(f.cells).map((row) => list(row).map((c) => list(c)));
const fit = (f, opts) => T.twoWayANOVA(cellsOf(f), list(f.rowNames), list(f.colNames), Object.assign({ rowFactor: f.rowFactor, colFactor: f.colFactor }, opts));

// An interval endpoint is compared on the scale of its half-width (an endpoint near zero would
// otherwise inflate the relative error).
function sameInterval(got, exp, est, tol) {
  if (!got || !exp) return false;
  const half = Math.abs(exp.hi - exp.lo) / 2;
  return rel(got.se, exp.se, tol) && rel(got.df, exp.df, tol) && rel(got.t, exp.t, tol) && closeP(got.p, exp.p) &&
    Math.abs(got.lo - exp.lo) <= 1e-7 * half && Math.abs(got.hi - exp.hi) <= 1e-7 * half;
}

for (const [name, f] of Object.entries(R.fixtures)) {
  const ref = R.reference[name];
  const m = fit(f);
  const ic = contrasts(m);
  const lines = (ic && ic.lines) || [];
  const refLines = list(ref.lines);
  ok(`${name}: the change factor is the ${ref.changeIsRow ? 'row' : 'column'} factor, one line per pair of the other factor's levels`,
    !!ic && ic.changeIsRow === ref.changeIsRow && lines.length === refLines.length);
  ok(`${name}: lines name the pairs in table order (A − B as R pairs them)`, lines.length === refLines.length && lines.every((l, k) => l.a === refLines[k].A && l.b === refLines[k].B));
  refLines.forEach((rl, k) => {
    const l = lines[k] || {};
    ok(`${name} ${rl.B} − ${rl.A}: estimate (change in B) − (change in A) equals emmeans`, rel(l.estimate, rl.pooled.estimate, 1e-9));
    ok(`${name} ${rl.B} − ${rl.A}: pooled SE, df, t, P and 95% CI equal emmeans`, sameInterval(l.pooled, rl.pooled, rl.estimate, 1e-9));
    if (rl.welch == null) ok(`${name} ${rl.B} − ${rl.A}: unequal-variance line undefined (shown as —) where R's formula is undefined`, l.welch === null);
    else ok(`${name} ${rl.B} − ${rl.A}: unequal-variance SE, Welch–Satterthwaite df, t, P and 95% CI equal the formula in R`, sameInterval(l.welch, rl.welch, rl.estimate, 1e-9));
  });
  const eff = m.effects && m.effects[2];
  if (list(f.rowNames).length === 2 && list(f.colNames).length === 2) {
    const l = lines[0] || {};
    ok(`${name}: 2×2 pooled t² equals the interaction F of the ANOVA table and of R (t² = F)`,
      !!l.pooled && rel(l.pooled.t * l.pooled.t, eff.F, 1e-9) && rel(l.pooled.t * l.pooled.t, ref.interactionF, 1e-9));
    ok(`${name}: 2×2 pooled P equals the interaction P`, !!l.pooled && closeP(l.pooled.p, eff.p, 1e-9) && closeP(l.pooled.p, ref.interactionP));
    ok(`${name}: twoByTwo flag set`, !!ic && ic.twoByTwo === true);
  } else ok(`${name}: twoByTwo flag clear`, !!ic && ic.twoByTwo === false);
  // Brown–Forsythe with the cells as groups, as the result sheet runs it. Identical deviations in
  // every cell give W = 0 exactly here; R leaves rounding noise (4e-32), so W near 0 is absolute.
  const bf = T.brownForsythe(cellsOf(f).flat());
  const wRef = ref.brownForsythe.W;
  ok(`${name}: Brown–Forsythe on the cells equals R's anova of absolute deviations from the cell medians`,
    !bf.error && (wRef < 1e-12 ? Math.abs(bf.W) < 1e-12 : rel(bf.W, wRef, 1e-7)) && bf.df1 === ref.brownForsythe.df1 && bf.df2 === ref.brownForsythe.df2 && closeP(bf.p, ref.brownForsythe.p));
}

// The independent anchor for the Welch line: same n, same variance in every cell.
{
  const l = ((contrasts(fit(R.fixtures.same_n_same_var_2x2)) || {}).lines || [])[0] || {};
  ok('same n and same variance in every cell: Welch equals pooled (SE, df, P, CI)', !!l.pooled && !!l.welch &&
    ['se', 'df', 't', 'p', 'lo', 'hi'].every((k) => rel(l.welch[k], l.pooled[k], 1e-9)));
}
// Unequal variances move the Welch line away from the pooled one.
{
  const l = ((contrasts(fit(R.fixtures.unequal_var_2x2)) || {}).lines || [])[0] || {};
  ok('clearly unequal variances: the Welch df is below the residual df', !!l.welch && !!l.pooled && l.welch.df < l.pooled.df - 5);
}

// Designs where nothing is shown.
const NR = R.no_reference;
ok('a cell with one value: no difference-in-change table', contrasts(fit(NR.one_value_cell_2x2)) === null);
{
  const f = NR.two_per_cell_2x2, ic = contrasts(fit(f));
  ok('two values in every cell: the table is shown (pooled and Welch defined)', !!ic && ic.lines.length === 1 && !!ic.lines[0].pooled && !!ic.lines[0].welch);
  const bf = T.brownForsythe(cellsOf(f).flat());
  ok('two values in every cell: Brown–Forsythe is undefined (so the spread line is omitted)', !!bf.error && !Number.isFinite(bf.p));
}
ok('main effects only: no table', contrasts(fit(R.fixtures.balanced_2x2, { interaction: false })) === null);
{
  const g = [[[1, 2, 3], [2, 3, 5], [4, 4.5, 6]], [[2, 3, 3.5], [5, 6, 6.5], [3, 4, 4.2]], [[1, 1.5, 3], [2.2, 3, 4], [6, 7, 8.5]]];
  ok('3×3 (no factor with two levels): no table', contrasts(T.twoWayANOVA(g, ['r1', 'r2', 'r3'], ['c1', 'c2', 'c3'])) === null);
  ok('one value per cell: no table', contrasts(T.twoWayANOVA([[[1], [2]], [[3], [5]]], ['r1', 'r2'], ['c1', 'c2'])) === null);
}
// The model passed in is not changed.
{
  const m = fit(R.fixtures.f2x3), before = JSON.stringify(m);
  contrasts(m);
  ok('the ANOVA model is left unchanged', JSON.stringify(m) === before);
}

console.log(`${pass} two-way contrast checks passed` + (fail ? `, ${fail} FAILED` : ''));
process.exit(fail ? 1 : 0);
