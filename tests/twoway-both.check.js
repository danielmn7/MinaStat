// Two-way Compare choices "Both simple effects" ('simpleBoth') and "Both main effects"
// ('meansBoth'), for the ordinary two-way ANOVA (StatTests.twoWayPosthoc) and for repeated
// measures / the mixed-effects model (StatMixed.twoWayRepeatedPosthoc).
// References: emmeans (twoway-both-reference.R, frozen in twoway-both-reference.json):
// rbind(pairs(...), pairs(...), adjust =) for one family, pairs(adjust =) by group for 'each'.
// Holm-Šídák there is COMPOSED from emmeans' unadjusted P. Checked only against the engine's own
// formulas (no package reference): FDR-BKY; repeated-measures ANOVA without the sphericity
// assumption (comparisons from the data, P pooled with adjustP).
const T = require('../js/stats-tests.js');
const M = require('../js/stats-mixed.js');
const REF = require('./twoway-both-reference.json');
const FX = require('./rm-mixed-fixtures.json');

let pass = 0, fail = 0;
function ok(name, cond) { if (!cond) console.log('FAIL', name); cond ? pass++ : fail++; }
function near(name, got, exp, tol = 1e-8) {
  const good = Number.isFinite(got) && Number.isFinite(exp) && Math.abs(got - exp) <= tol * (1 + Math.abs(exp));
  if (!good) console.log('FAIL', name, `got=${got} exp=${exp}`);
  good ? pass++ : fail++;
}
const names = (n, p) => Array.from({ length: n }, (_, i) => p + (i + 1));
const SINGLE = { simpleBoth: ['colsWithinRow', 'rowsWithinCol'], meansBoth: ['colMeans', 'rowMeans'] };
const METHODS = ['sidak', 'tukey', 'holm-sidak', 'holm', 'bonferroni', 'lsd', 'fdr-bh', 'fdr-bky', 'fdr-by'];
const key = (c) => [c.direction || c.dir, c.within, c.a, c.b].join('|');

// The engine's comparisons against emmeans rows (matched by direction, group and pair).
function againstRef(tag, ph, rows, tol) {
  const want = rows.filter((r) => r.diff != null && r.p != null);
  ok(tag + ' count', ph.comparisons.length === want.length);
  want.forEach((r) => {
    const c = ph.comparisons.find((x) => key(x) === key(r));
    ok(tag + ' has ' + key(r), !!c);
    if (!c) return;
    near(tag + ' diff ' + key(r), c.diff, r.diff, tol);
    near(tag + ' se ' + key(r), c.se, r.se, tol);
    near(tag + ' t ' + key(r), c.t, r.t, tol);
    if (c.df != null) near(tag + ' df ' + key(r), c.df, r.df, 1e-5);
    near(tag + ' p ' + key(r), c.p, r.p, tol === 1e-8 ? 1e-6 : 1e-4);
  });
}
// Every comparison equals its single-direction twin in difference, SE, statistic and df.
function sameAsSingle(tag, ph, single, model, method) {
  const solo = (SINGLE[ph.direction] || []).flatMap((d) => single(model, method === 'dunnett' ? 'sidak' : method, d, { families: 'each' }).comparisons.map((c) => Object.assign(c, { direction: d })));
  ok(tag + ' same comparisons as the single directions', solo.length === ph.comparisons.length && solo.every((c, i) => key(c) === key(ph.comparisons[i])));
  ok(tag + ' difference, SE, statistic and df unchanged by the family', solo.every((c, i) => {
    const d = ph.comparisons[i];
    return d && c.diff === d.diff && c.se === d.se && c.t === d.t && (c.q === undefined || c.q === d.q) && c.df === d.df && c.pRaw === d.pRaw;
  }));
}
function grid(cells) { return cells.map((row) => row.map((c) => [].concat(c))); }
function ordinaryModel(cells, interaction = true) {
  const g = grid(cells);
  return T.twoWayANOVA(g, names(g.length, 'R'), names(g[0].length, 'C'), { interaction });
}

// ---- ordinary two-way ANOVA ----
for (const [name, ref] of Object.entries(REF.ordinary)) {
  const model = ordinaryModel(ref.cells);
  for (const scope of ['simpleBoth', 'meansBoth']) {
    // An empty cell leaves no interaction term: both scopes are answered with the main effects.
    const refScope = ref.additive ? 'meansBoth' : scope;
    if (!ref[refScope]) continue;
    for (const method of Object.keys(ref[refScope])) {
      for (const fam of ['all', 'each']) {
        if (!ref[refScope][method][fam]) continue;
        const ph = T.twoWayPosthoc(model, method, scope, { families: fam });
        const tag = `${name} ${scope} ${method} ${fam}`;
        ok(tag + ' family recorded', ph.families === (method === 'tukey' ? 'each' : fam) && ph.direction === refScope && ph.requestedDirection === scope);
        if (method === 'tukey') { // emmeans reports Tukey P only to its own accuracy (ptukey)
          ph.comparisons.forEach((c) => { const r = ref[refScope][method].each.find((x) => key(x) === key(c)); ok(tag + ' tukey ' + key(c), !!r && Math.abs(c.p - r.p) <= 2e-5 * Math.max(r.p, 1e-3)); });
          ok(tag + ' tukey count', ph.comparisons.length === ref[refScope][method].each.filter((r) => r.p != null).length);
        } else againstRef(tag, ph, ref[refScope][method][fam]);
      }
    }
  }
}
// One family when the field is left out; the family counts every comparison.
{
  const model = ordinaryModel(REF.ordinary.unbalanced2x2.cells);
  const ph = T.twoWayPosthoc(model, 'sidak', 'simpleBoth');
  ok('one family for all by default', ph.families === 'all' && ph.familyCount === 1 && ph.comparisons.length === 4);
  ok('simple effects in order: columns within rows, then rows within columns',
    JSON.stringify(ph.comparisons.map((c) => c.direction)) === JSON.stringify(['colsWithinRow', 'colsWithinRow', 'rowsWithinCol', 'rowsWithinCol']));
  ok('Šídák over all 4: 1 − (1 − p)^4', ph.comparisons.every((c) => Math.abs(c.p - (1 - Math.pow(1 - c.pRaw, 4))) < 1e-12));
  const each = T.twoWayPosthoc(model, 'sidak', 'simpleBoth', { families: 'each' });
  ok('one family per row and per column group: 4 families of one', each.familyCount === 4 && each.comparisons.every((c) => Math.abs(c.p - c.pRaw) < 1e-14));
  const means = T.twoWayPosthoc(model, 'bonferroni', 'meansBoth');
  ok('both main effects: 2 comparisons, Bonferroni × 2', means.comparisons.length === 2 && means.comparisons.every((c) => Math.abs(c.p - Math.min(1, 2 * c.pRaw)) < 1e-12)
    && means.comparisons.every((c) => !c.cellA && !c.cellB));
  const tk = T.twoWayPosthoc(model, 'tukey', 'simpleBoth', { families: 'all' });
  ok('Tukey keeps one family per row and column group', tk.families === 'each' && tk.familyCount === 4);
  const dn = T.twoWayPosthoc(model, 'dunnett', 'simpleBoth', { control: 1 });
  const sd = T.twoWayPosthoc(model, 'sidak', 'simpleBoth');
  ok('Dunnett with both directions is computed with Šídák and says so', dn.dunnettReplaced === true && dn.method === 'sidak' && dn.requestedMethod === 'dunnett'
    && dn.comparisons.length === 4 && dn.comparisons.every((c, i) => c.p === sd.comparisons[i].p));
  ok('a single direction does not report a Dunnett replacement', !T.twoWayPosthoc(model, 'dunnett', 'colsWithinRow').dunnettReplaced);
  // Planted check: 'all' must not count per direction.
  const perDir = T.twoWayPosthoc(model, 'holm', 'simpleBoth', { families: 'all' });
  const pooled = T.adjustP(perDir.comparisons.map((c) => c.pRaw), 'holm');
  ok('Holm-Bonferroni counts all 4 together', perDir.comparisons.every((c, i) => Math.abs(c.p - pooled[i]) < 1e-15));
}
// Every method and family, every fixture: the comparisons are the single directions' ones.
for (const [name, ref] of Object.entries(REF.ordinary)) {
  const model = ordinaryModel(ref.cells);
  for (const scope of ['simpleBoth', 'meansBoth']) for (const method of METHODS.concat('dunnett')) for (const fam of ['all', 'each']) {
    sameAsSingle(`${name} ${scope} ${method} ${fam}`, T.twoWayPosthoc(model, method, scope, { families: fam }), T.twoWayPosthoc, model, method);
  }
  // FDR-BKY: no package reference; the pooled family must be adjustP over every comparison.
  const bky = T.twoWayPosthoc(model, 'fdr-bky', 'simpleBoth');
  const q = T.adjustP(bky.comparisons.map((c) => c.pRaw), 'fdr-bky');
  ok(name + ' BKY pooled over all comparisons (formula only)', bky.comparisons.every((c, i) => c.p === q[i]));
}
// No interaction term: both simple effects are answered with both main effects.
{
  const add = ordinaryModel(REF.additive.cells, false);
  const ph = T.twoWayPosthoc(add, 'sidak', 'simpleBoth');
  ok('no interaction: simpleBoth answered with meansBoth', ph.direction === 'meansBoth' && ph.requestedDirection === 'simpleBoth' && ph.comparisons.every((c) => c.direction === 'colMeans' || c.direction === 'rowMeans'));
  for (const method of ['sidak', 'bonferroni', 'holm', 'lsd', 'fdr-bh', 'holm-sidak']) {
    againstRef('additive meansBoth ' + method, T.twoWayPosthoc(add, method, 'meansBoth'), REF.additive.meansBoth[method].all);
    againstRef('additive simpleBoth→meansBoth ' + method, T.twoWayPosthoc(add, method, 'simpleBoth', { families: 'each' }), REF.additive.meansBoth[method].each);
  }
}

// ---- repeated measures and the mixed-effects model ----
function rmModel(name, opts) {
  const f = FX[name], g = f.grid;
  return M.twoWayRepeated(g, names(g.length, 'R'), names(g[0].length, 'C'), Object.assign({ matching: f.matching }, opts));
}
for (const [name, ref] of Object.entries(REF.repeated)) {
  const variants = [['mixed', rmModel(name, { method: 'mixed' })]];
  const rmS = rmModel(name, { method: 'rm', sphericity: true });
  if (!rmS.subjectsIncomplete) variants.push(['rm sphericity', rmS]);
  for (const [vName, model] of variants) {
    ok(`${name} ${vName} runs`, !model.error);
    for (const scope of ['simpleBoth', 'meansBoth']) for (const method of ['sidak', 'bonferroni', 'holm', 'lsd', 'fdr-bh', 'fdr-by', 'holm-sidak']) for (const fam of ['all', 'each']) {
      againstRef(`${name} ${vName} ${scope} ${method} ${fam}`, M.twoWayRepeatedPosthoc(model, method, scope, { families: fam }), ref[scope][method][fam], 1e-6);
    }
    for (const scope of ['simpleBoth', 'meansBoth']) for (const method of METHODS.concat('dunnett')) {
      sameAsSingle(`${name} ${vName} ${scope} ${method}`, M.twoWayRepeatedPosthoc(model, method, scope, {}), M.twoWayRepeatedPosthoc, model, method);
    }
  }
  // Without the sphericity assumption the comparisons come from the data (no package reference
  // for the pooled family: checked against adjustP over the single directions' raw P).
  const rm = rmModel(name, { method: 'rm' });
  if (!rm.error) {
    const ph = M.twoWayRepeatedPosthoc(rm, 'holm-sidak', 'simpleBoth');
    const q = T.adjustP(ph.comparisons.map((c) => c.pRaw), 'holm-sidak');
    ok(name + ' rm data-basis one family (formula only)', ph.basis === 'data' && ph.families === 'all' && ph.comparisons.length > 0 && ph.comparisons.every((c, i) => Math.abs(c.p - q[i]) < 1e-15));
    sameAsSingle(name + ' rm data-basis', ph, M.twoWayRepeatedPosthoc, rm, 'holm-sidak');
  }
}
{
  const model = rmModel('splitBalanced', { method: 'mixed' });
  const dn = M.twoWayRepeatedPosthoc(model, 'dunnett', 'meansBoth');
  ok('repeated: Dunnett with both directions computed with Šídák', dn.dunnettReplaced && dn.method === 'sidak' && dn.families === 'all');
  const tk = M.twoWayRepeatedPosthoc(model, 'tukey', 'meansBoth', { families: 'all' });
  ok('repeated: Tukey keeps one family per factor', tk.families === 'each' && tk.familyCount === 2);
}

console.log(`${pass} two-way both-directions checks passed` + (fail ? `, ${fail} FAILED` : ''));
process.exit(fail ? 1 : 0);
