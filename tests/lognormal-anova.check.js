// Lognormal one-way ANOVA in the engine (project version 30): lognormalANOVA (the one-way ANOVA on
// the natural logarithms, with each group's geometric mean, its 95% CI and its geometric SD) and
// lognormalRatios (each comparison made on the logarithms, as the ratio of geometric means, first ÷
// second, with the method's own interval). Every number is checked against base R
// (tests/lognormal-anova-reference.R → lognormal-anova-reference.json) or SciPy
// (tests/lognormal-anova-oracle.py → lognormal-anova-reference-scipy.json), except the Bonferroni
// intervals, which R gives no function for: those are R's t quantile put into the textbook formula.
// Plain Node: node tests/lognormal-anova.check.js
const assert = require('assert');
const T = require('../js/stats-tests.js');
const R = require('./lognormal-anova-reference.json');
const S = require('./lognormal-anova-reference-scipy.json');

let pass = 0;
function ok(name, condition) { assert.ok(condition, name); pass++; }
const close = (a, b, rel = 1e-9, abs = 0) => Number.isFinite(a) && Math.abs(a - b) <= Math.max(abs, rel * Math.max(1, Math.abs(b)));
function near(name, actual, expected, rel, abs) { ok(`${name} (${actual} vs ${expected})`, close(actual, expected, rel, abs)); }
const groupsOf = (fx) => fx.groups.map((g) => ({ name: g.name, values: [].concat(g.values) }));
const pairOf = (list, a, b) => list.find((c) => c.a === a && c.b === b);
const excludesOne = (c) => c.ratioLo > 1 || c.ratioHi < 1;

for (const key of ['il6', 'unequal']) {
  const fx = R[key], sc = S[key], ln = T.lognormalANOVA(groupsOf(fx)), r = ln.anova;
  ok(key + ': names its test and refuses nothing', ln.test === 'Lognormal one-way ANOVA' && !ln.error);
  ok(key + ': the groups of logarithms are the natural logarithms of the values', ln.logs.every((g, i) => g.name === fx.groups[i].name && g.values.every((v, j) => v === Math.log(fx.groups[i].values[j]))));

  // ---- the ANOVA on the logarithms (R anova(aov), oneway.test) ----
  near(key + ': F on the logarithms', r.F, fx.anova.F);
  near(key + ': P', r.p, fx.anova.p);
  ok(key + ': df ' + fx.anova.df1 + ', ' + fx.anova.df2, r.dfB === fx.anova.df1 && r.dfW === fx.anova.df2);
  near(key + ': SS between groups (natural-log units)', r.ssB, fx.anova.ssB);
  near(key + ': SS within groups', r.ssW, fx.anova.ssW);
  near(key + ': Welch F on the logarithms', r.welch.F, fx.welch.F);
  near(key + ': Welch df2', r.welch.df2, fx.welch.df2);
  near(key + ': Welch P', r.welch.p, fx.welch.p);

  // ---- each group (R t.test on the logarithms) ----
  fx.geo.forEach((g, i) => {
    const m = ln.geo[i], label = key + ' ' + g.name;
    ok(label + ': name and n', m.name === g.name && m.n === g.n);
    near(label + ': geometric mean', m.gmean, g.gmean);
    near(label + ': geometric SD', m.gsd, g.gsd);
    near(label + ': 95% CI of the geometric mean, lower', m.gmLo, g.lo);
    near(label + ': 95% CI of the geometric mean, upper', m.gmHi, g.hi);
  });

  // ---- equal geometric SDs: the spread tests on the logarithms (R bartlett.test; ANOVA on |log − median|) ----
  const bt = T.bartlett(ln.logs), bf = T.brownForsythe(ln.logs);
  near(key + ': Bartlett on the logarithms', bt.T, fx.bartlett.T);
  near(key + ': Bartlett P', bt.p, fx.bartlett.p);
  near(key + ': Brown–Forsythe on the logarithms', bf.W, fx.brownForsythe.W);
  near(key + ': Brown–Forsythe P', bf.p, fx.brownForsythe.p);

  // ---- comparisons as ratios of geometric means ----
  const raw = T.posthoc(r, 'tukey'), tk = T.lognormalRatios(raw);
  ok(key + ': Tukey compares every pair', tk.comparisons.length === fx.tukey.length);
  ok(key + ': lognormalRatios leaves P, q and significance alone, and does not change what it was given',
    tk.comparisons.every((c, i) => c.p === raw.comparisons[i].p && c.q === raw.comparisons[i].q && c.sig === raw.comparisons[i].sig) && raw.comparisons.every((c) => c.ratio === undefined));
  fx.tukey.forEach((e) => {
    const c = pairOf(tk.comparisons, e.a, e.b), label = `${key} Tukey ${e.a} ÷ ${e.b}`;
    near(label + ': ratio of geometric means', c.ratio, e.ratio);
    near(label + ': 95% CI lower (R TukeyHSD)', c.ratioLo, e.lo, 1e-6);
    near(label + ': 95% CI upper', c.ratioHi, e.hi, 1e-6);
    near(label + ': adjusted P', c.p, e.p, 1e-6, 1e-9);
    ok(label + ': the interval excludes 1 exactly when the comparison is significant', excludesOne(c) === c.sig);
  });
  const bon = T.lognormalRatios(T.posthoc(r, 'bonferroni'));
  fx.bonferroni.forEach((e) => near(`${key} Bonferroni ${e.a} ÷ ${e.b}: P (R pairwise.t.test, pooled SD)`, pairOf(bon.comparisons, e.a, e.b).p, e.p, 1e-9, 1e-12));
  fx.bonferroniCI.forEach((e) => {
    const c = pairOf(bon.comparisons, e.a, e.b), label = `${key} Bonferroni ${e.a} ÷ ${e.b}`;
    near(label + ': 95% CI lower (formula with R qt)', c.ratioLo, e.lo, 1e-9);
    near(label + ': 95% CI upper', c.ratioHi, e.hi, 1e-9);
    ok(label + ': the interval excludes 1 exactly when significant', excludesOne(c) === c.sig);
  });
  const holm = T.lognormalRatios(T.posthoc(r, 'holm'));
  fx.holm.forEach((e) => near(`${key} Holm-Bonferroni ${e.a} ÷ ${e.b}: P (R pairwise.t.test)`, pairOf(holm.comparisons, e.a, e.b).p, e.p, 1e-9, 1e-12));
  ok(key + ': Holm-Bonferroni gives each ratio and no interval, as on the original scale',
    holm.comparisons.every((c) => Number.isFinite(c.ratio) && !Number.isFinite(c.ratioLo) && !Number.isFinite(c.ratioHi)));
  const lsd = T.lognormalRatios(T.posthoc(r, 'lsd'));
  fx.lsd.forEach((e) => near(`${key} Fisher's LSD ${e.a} ÷ ${e.b}: uncorrected P (R pairwise.t.test)`, pairOf(lsd.comparisons, e.a, e.b).p, e.p, 1e-9, 1e-12));

  // ---- SciPy: Dunnett (group ÷ control, quasi-Monte Carlo, about three digits) and Games-Howell ----
  const dn = T.lognormalRatios(T.posthoc(r, 'dunnett', { control: 0 }));
  ok(key + ': Dunnett compares each group with the control', dn.comparisons.length === sc.dunnett.length);
  sc.dunnett.forEach((e) => {
    const c = pairOf(dn.comparisons, e.a, e.b), label = `${key} Dunnett ${e.a} ÷ ${e.b}`;
    ok(label + ': the ratio is the group over the control', !!c && close(c.ratio, e.ratio, 1e-9));
    near(label + ': adjusted P (SciPy dunnett)', c.p, e.p, 2e-3, 2e-6);
    near(label + ': 95% CI lower', c.ratioLo, e.lo, 2e-3);
    near(label + ': 95% CI upper', c.ratioHi, e.hi, 2e-3);
  });
  const gh = T.lognormalRatios(T.posthoc(r, 'games-howell'));
  sc.gamesHowell.forEach((e) => {
    const c = pairOf(gh.comparisons, e.a, e.b), label = `${key} Games-Howell ${e.a} ÷ ${e.b}`;
    near(label + ': ratio', c.ratio, e.ratio);
    near(label + ': adjusted P (SciPy tukey_hsd, unequal variances)', c.p, e.p, 1e-6, 1e-9);
    near(label + ': 95% CI lower', c.ratioLo, e.lo, 1e-6);
    near(label + ': 95% CI upper', c.ratioHi, e.hi, 1e-6);
  });
}

// ---- what cannot be analysed, and the forms the groups may take ----
{
  const bad = T.lognormalANOVA([{ name: 'A', values: [1, 2, 0] }, { name: 'B', values: [3, 4, 5] }, { name: 'C', values: [-1, 2, 3, -4] }]);
  ok('a zero or negative value refuses the analysis and counts them per group', bad.error === 'A lognormal distribution has only positive values.' && JSON.stringify(bad.nonPositive) === '[1,0,2]' && !bad.anova);
  // A bare array has a values() method, so reading g.values from it would throw: caught here, so that it fails by name.
  let bare; try { bare = T.lognormalANOVA([[1, 2, 4], [8, 16, 32], ['2', '', 6]]); } catch (e) { bare = { thrown: String(e) }; }
  const direct = T.oneWayANOVA([[1, 2, 4], [8, 16, 32], [2, 6]].map((v, i) => ({ name: 'Group ' + (i + 1), values: v.map(Math.log) })));
  ok('bare arrays are named Group 1…, blanks are left out and text numbers are read', !!bare.geo && JSON.stringify(bare.geo.map((g) => [g.name, g.n])) === '[["Group 1",3],["Group 2",3],["Group 3",2]]' && bare.anova.F === direct.F && bare.anova.p === direct.p);
  const doubled = T.lognormalANOVA([[1, 2, 4], [2, 4, 8], [4, 8, 16]]);
  ok('multiplying every value of a group by two doubles its geometric mean and leaves its geometric SD', close(doubled.geo[1].gmean, 2 * doubled.geo[0].gmean, 1e-12) && close(doubled.geo[1].gsd, doubled.geo[0].gsd, 1e-12));
  const one = T.lognormalANOVA([[5], [2, 4, 8], [4, 8, 16]]);
  ok('a group of one value has a geometric mean but no geometric SD or interval', one.geo[0].gmean === 5 && Number.isNaN(one.geo[0].gsd) && Number.isNaN(one.geo[0].gmLo));
}

console.log(`\n${pass} lognormal ANOVA checks passed`);
