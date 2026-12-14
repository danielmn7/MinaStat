// Permutation tests (Welch's t, paired sign-flip, Welch's F, and the comparisons after the
// permutation ANOVA) against SciPy's permutation_test. tests/permutation-oracle.py writes
// tests/permutation-reference.json; its header says which SciPy function produced each value.
const T = require('../js/stats-tests.js');
const D = require('./permutation-reference.json');

let pass = 0, fail = 0;
const check = (name, ok, detail) => { if (ok) pass++; else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); } };
const close = (got, exp, rel = 1e-9) => Number.isFinite(got) && Math.abs(got - exp) <= rel * Math.max(Math.abs(exp), 1e-12);
const ALTS = ['two-sided', 'greater', 'less'];

// Two independent groups, exact: every rearrangement counted.
D.cases.twoGroup.forEach((c) => {
  ALTS.forEach((alt) => {
    const r = T.permWelchT(c.x, c.y, alt);
    check(`Welch permutation, ${c.name}, ${alt}: exact P equals SciPy`, r.method === 'exact' && close(r.p, c.ref[alt]), `got ${r.p} (${r.method}), SciPy ${c.ref[alt]}`);
  });
  const r = T.permWelchT(c.x, c.y);
  // Values near 1e6 are stored to about ±1e-10, so their spreads (≈0.04) carry only about
  // nine significant digits; MinaStat and SciPy round differently below that.
  const tol = c.name.includes('1e6') ? 1e-7 : 1e-9;
  check(`Welch permutation, ${c.name}: t equals scipy.stats.ttest_ind(equal_var=False)`, close(r.t, c.ref.t, tol), `got ${r.t}, SciPy ${c.ref.t}`);
});
// The two-sided P is the |t| definition, not SciPy's doubled one-sided P: a case where they differ.
{
  const c = D.cases.twoGroup.find((x) => x.name.startsWith('CXCR3: CXCR3KO vs'));
  check('two-sided P counts |t| ≥ |observed| (not twice the smaller tail)', Math.abs(c.ref['two-sided'] - c.ref.pDoubled) > 0.005 && close(T.permWelchT(c.x, c.y).p, c.ref['two-sided']));
}

// Matched pairs: each pair's difference flipped in sign, every pattern counted.
D.cases.paired.forEach((c) => {
  ALTS.forEach((alt) => {
    const r = T.permPaired(c.x, c.y, alt);
    check(`paired permutation, ${c.name}, ${alt}: exact P equals SciPy`, r.method === 'exact' && close(r.p, c.ref[alt]), `got ${r.p} (${r.method}), SciPy ${c.ref[alt]}`);
  });
  const r = T.permPaired(c.x, c.y);
  check(`paired permutation, ${c.name}: mean difference and paired t equal SciPy`, close(r.meanDiff, c.ref.meanDiff) && close(r.t, c.ref.t), `got ${r.meanDiff}, ${r.t}`);
});
// A pair missing a value is left out, without shifting the other pairs.
{
  const r = T.permPaired([5, '', 7, 8, 9, 10, 6], [5, 5, 6, 7, 7, 8, '']), ref = D.cases.paired[1];
  check('paired permutation: pairs with a blank are left out, the rest stay matched', r.n === 5 && close(r.p, T.permPaired([5, 7, 8, 9, 10], [5, 6, 7, 7, 8]).p));
  check('paired permutation fixture still holds the zero difference', ref.x[0] === ref.y[0]);
}

// Three or more groups: Welch's F, every rearrangement counted.
D.cases.kGroup.forEach((c) => {
  const r = T.permWelchANOVA(c.groups.map((values, i) => ({ name: 'g' + i, values })));
  check(`permutation ANOVA, ${c.name}: exact P equals SciPy`, r.method === 'exact' && close(r.p, c.ref.p), `got ${r.p} (${r.method}), SciPy ${c.ref.p}`);
  check(`permutation ANOVA, ${c.name}: Welch's F equals scipy.stats.f_oneway(equal_var=False)`, close(r.F, c.ref.F), `got ${r.F}, SciPy ${c.ref.F}`);
});
// Bare arrays are accepted (an array's values() method must not be read as its data).
check('permutation ANOVA accepts bare arrays', close(T.permWelchANOVA(D.cases.kGroup[0].groups).p, D.cases.kGroup[0].ref.p));

// Comparisons after the permutation ANOVA, and their corrections.
D.cases.posthoc.forEach((c) => {
  const groups = c.groups.map((values, i) => ({ name: c.names[i], values }));
  Object.keys(c.ref).filter((m) => m !== 'raw').forEach((method) => {
    const ph = T.permPosthoc(groups, method, { pairs: c.pairs });
    const raw = ph.comparisons.map((x) => x.pRaw), adj = ph.comparisons.map((x) => x.p);
    check(`${c.name}: raw P equal SciPy`, raw.every((p, i) => close(p, c.ref.raw[i])), raw.join(', '));
    check(`${c.name}, ${method}: adjusted P equal the reference`, ph.comparisons.length === c.pairs.length && adj.every((p, i) => close(p, c.ref[method][i])), `got ${adj.join(', ')}; ref ${c.ref[method].join(', ')}`);
    check(`${c.name}, ${method}: significance follows the adjusted P`, ph.comparisons.every((x) => x.sig === (x.p < 0.05)));
  });
});
// Each group vs a control that is not the first group: the family is the k − 1 pairs with it.
{
  const c = D.cases.posthoc.find((x) => x.name.endsWith('every pair'));
  const groups = c.groups.map((values, i) => ({ name: c.names[i], values }));
  const ph = T.permPosthoc(groups, 'holm-sidak', { family: 'control', control: 2 });
  const rawOf = (i, j) => c.ref.raw[c.pairs.findIndex(([a, b]) => (a === i && b === j) || (a === j && b === i))];
  const exp = [rawOf(0, 2), rawOf(1, 2), rawOf(3, 2)];
  check('vs control (third group): three comparisons, each against the control', ph.comparisons.length === 3 && ph.comparisons.every((x) => x.b === c.names[2]));
  check('vs control (third group): raw P equal SciPy for those pairs', ph.comparisons.every((x, i) => close(x.pRaw, exp[i])), ph.comparisons.map((x) => x.pRaw).join(', '));
  check('vs control: an unknown method falls back to Holm-Šídák', T.permPosthoc(groups, 'no-such', { family: 'control', control: 2 }).comparisons.every((x, i) => close(x.p, ph.comparisons[i].p)));
}
// A pair that cannot be tested stays out of the family.
{
  const groups = [{ name: 'A', values: [1, 2, 3, 4] }, { name: 'B', values: [7] }, { name: 'C', values: [3, 5, 6, 8] }];
  const ph = T.permPosthoc(groups, 'bonferroni');
  const ac = ph.comparisons.find((x) => x.a === 'A' && x.b === 'C');
  check('an untestable pair is reported, not counted in the correction', ph.tested === 1 && ph.comparisons.filter((x) => x.error).length === 2 && close(ac.p, ac.pRaw));
}

// Monte Carlo: above the exact limit, 100,000 random rearrangements from a fixed seed.
D.cases.monteCarlo.forEach((c) => {
  const opts = c.exactMax !== undefined ? { exactMax: c.exactMax } : {};
  const r = c.kind === 'twoGroup' ? T.permWelchT(c.x, c.y, 'two-sided', opts) : c.kind === 'paired' ? T.permPaired(c.x, c.y, 'two-sided', opts)
    : T.permWelchANOVA(c.groups.map((values) => ({ values })), opts);
  const ref = c.ref['two-sided'] !== undefined ? c.ref['two-sided'] : c.ref.p;
  const se = Math.sqrt(ref * (1 - ref) / 100000) * (c.ref.exact ? 1 : Math.SQRT2);
  check(`Monte Carlo, ${c.name}: sampled, 100,000 rearrangements`, r.method === 'monte-carlo' && r.resamples === 100000, `${r.method} ${r.resamples}`);
  check(`Monte Carlo, ${c.name}: P within 4 SE of ${c.ref.exact ? 'the exact' : 'SciPy’s sampled'} P`, Math.abs(r.p - ref) <= 4 * se + 2e-5, `got ${r.p}, SciPy ${ref}, SE ${se}`);
  if (c.ref.F) check(`Monte Carlo, ${c.name}: Welch's F equals SciPy`, close(r.F, c.ref.F));
});
{
  const [x, y] = [D.cases.monteCarlo[0].x, D.cases.monteCarlo[0].y];
  // Results are cached by values and settings, so the cache is emptied to make the second run sample again.
  T._internal.permCache.clear();
  const a = T.permWelchT(x, y, 'two-sided', { exactMax: 0 });
  T._internal.permCache.clear();
  const b = T.permWelchT(x.slice(), y.slice(), 'two-sided', { exactMax: 0 });
  const other = T.permWelchT(x, y, 'two-sided', { exactMax: 0, seed: 7 });
  check('Monte Carlo P is the same on every run (fixed seed)', a.p === b.p && a.extreme === b.extreme);
  check('a cached result is a copy: changing it does not change the next answer', (() => { const c = T.permWelchT(x, y, 'two-sided', { exactMax: 0 }); c.p = -1; return T.permWelchT(x, y, 'two-sided', { exactMax: 0 }).p === a.p; })());
  check('another seed gives another sample', other.p !== a.p);
  check('Monte Carlo P is never zero: (b + 1) / (B + 1)', T.permWelchT([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61], 'two-sided', { exactMax: 0, resamples: 999 }).p === 1 / 1000);
}

// Multiple t tests (one per row): the two permutation tests, then the correction.
{
  const tg = D.cases.twoGroup, pr = D.cases.paired;
  const items = [
    { label: 'r1', aName: 'Wt', bName: 'Wt spn', a: tg[0].x, b: tg[0].y },
    { label: 'r2', aName: 'KO', bName: 'KO spn', a: tg[1].x, b: tg[1].y },
    { label: 'r3', aName: 'A', bName: 'B', a: [5], b: [1, 2, 3] },
  ];
  const mt = T.multipleTests(items, { test: 'perm-welch', correction: 'holm-sidak' });
  const raw = [tg[0].ref['two-sided'], tg[1].ref['two-sided']];
  const m = 2, order = raw[0] <= raw[1] ? [0, 1] : [1, 0], adj = [];
  adj[order[0]] = 1 - (1 - raw[order[0]]) ** m; adj[order[1]] = Math.max(adj[order[0]], raw[order[1]]);
  check('multiple tests, Welch permutation: raw P per row equal SciPy', close(mt.rows[0].pRaw, raw[0]) && close(mt.rows[1].pRaw, raw[1]));
  check('multiple tests, Welch permutation: Holm-Šídák over the two rows that could be tested', mt.tested === 2 && !!mt.rows[2].error && close(mt.rows[0].p, adj[0]) && close(mt.rows[1].p, adj[1]));
  const mp = T.multipleTests([{ label: 'p1', aName: 'x', bName: 'y', a: pr[0].x, b: pr[0].y }], { test: 'perm-paired', correction: 'none' });
  check('multiple tests, paired permutation: P equals SciPy', close(mp.rows[0].pRaw, pr[0].ref['two-sided']) && close(mp.rows[0].diff, pr[0].ref.meanDiff));
  // A blank in one subcolumn drops that pair only; the later pairs stay matched by position.
  const withBlank = T.multipleTests([{ label: 'p2', aName: 'x', bName: 'y', a: pr[0].x.slice(0, 3).concat([''], pr[0].x.slice(3)), b: pr[0].y.slice(0, 3).concat([9.9], pr[0].y.slice(3)) }], { test: 'perm-paired', correction: 'none' });
  check('multiple tests, paired permutation: a blank leaves out its pair and keeps the rest matched', withBlank.rows[0].pairs === 8 && close(withBlank.rows[0].pRaw, pr[0].ref['two-sided']));
}

// What cannot be tested says so instead of giving a P value.
check('Welch permutation needs two values per group', !!T.permWelchT([1], [2, 3]).error && T.permWelchT([1], [2, 3]).p === undefined);
check('paired permutation needs two pairs', !!T.permPaired([1, ''], [2, 3]).error);
check('permutation ANOVA: a group without spread is reported', /no spread/.test(T.permWelchANOVA([[1, 1, 1], [2, 3, 4], [5, 6, 8]]).error || ''));
check('permutation ANOVA needs two values in every group', !!T.permWelchANOVA([[1], [2, 3], [5, 6]]).error);
let threw = false; try { T.permWelchT([1, 2], [3, 4], 'sideways'); } catch (e) { threw = true; }
check('an unknown alternative is refused', threw);
check('identical pairs give P = 1', T.permPaired([1, 2, 3], [1, 2, 3]).p === 1);

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
console.log('Permutation test checks passed');
