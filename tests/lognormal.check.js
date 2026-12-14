// Lognormal analyses in the engine (project version 26): the lognormal t test (Student's and Welch's
// t test on the logarithms, as geometric means and their ratio), the Hodges–Lehmann ratio reported by
// the Mann-Whitney test's Lognormal option, the lognormality tests (the normality tests on the
// logarithms) and the likelihood comparison of a normal and a lognormal fit. Every number is checked
// against R (tests/lognormal-reference.R → lognormal-reference.json) or SciPy (tests/lognormal-oracle.py
// → lognormal-reference-scipy.json). Plain Node: node tests/lognormal.check.js
const assert = require('assert');
const T = require('../js/stats-tests.js');
const N = require('../js/stats-normality.js');
const R = require('./lognormal-reference.json');
const S = require('./lognormal-reference-scipy.json');

let pass = 0;
function ok(name, condition) { assert.ok(condition, name); pass++; }
// jsonlite writes infinities as strings
const val = (v) => (v === 'Inf' ? Infinity : v === '-Inf' ? -Infinity : v);
const close = (a, b, rel = 1e-9) => { b = val(b); return a === b || (Number.isFinite(a) && Math.abs(a - b) <= rel * Math.max(1, Math.abs(b))); };
function near(name, actual, expected, rel) { ok(name + ' (' + actual + ' vs ' + val(expected) + ')', close(actual, expected, rel)); }

// ---- lognormal t test ----
for (const [key, fx] of Object.entries(R.two)) {
  for (const welch of [true, false]) {
    const ref = welch ? fx.welch : fx.student, label = key + (welch ? ' lognormal Welch' : ' lognormal t');
    const r = T.lognormalT(fx.a, fx.b, welch);
    ok(label + ' names its test', r.test === (welch ? "Lognormal Welch's t test" : 'Lognormal t test'));
    near(label + ': ratio of geometric means', r.ratio, ref.ratio);
    near(label + ': 95% CI lower', r.ci95lo, ref.lo);
    near(label + ': 95% CI upper', r.ci95hi, ref.hi);
    near(label + ': t', r.t, ref.t);
    near(label + ': df', r.df, ref.df);
    for (const [alt, p] of [['two-sided', ref.p.two_sided], ['greater', ref.p.greater], ['less', ref.p.less]]) {
      const ra = T.lognormalT(fx.a, fx.b, welch, alt);
      near(label + ': P ' + alt, ra.p, p, 1e-8);
      ok(label + ': the ' + alt + ' interval stays two-sided', ra.ci95lo === r.ci95lo && ra.ci95hi === r.ci95hi);
    }
  }
  const r = T.lognormalT(fx.a, fx.b, true);
  for (const [g, side] of [['1', 'a'], ['2', 'b']]) {
    near(key + ' geometric mean ' + side, r['gmean' + g], fx.geo[side].gmean);
    near(key + ' geometric SD ' + side, r['gsd' + g], fx.geo[side].gsd);
    near(key + ' geometric mean ' + side + ' 95% CI lower', r['gm' + g + 'lo'], fx.geo[side].lo);
    near(key + ' geometric mean ' + side + ' 95% CI upper', r['gm' + g + 'hi'], fx.geo[side].hi);
  }
}

// ---- Hodges–Lehmann ratio (Mann-Whitney, Lognormal option) ----
for (const [key, fx] of Object.entries(R.two)) {
  const h = T.hodgesLehmannRatio(fx.a, fx.b), ref = fx.hl;
  near(key + ' Hodges–Lehmann ratio', h.ratio, ref.ratio, 1e-12);
  near(key + ' Hodges–Lehmann interval lower', h.lo, ref.lo, 1e-12);
  near(key + ' Hodges–Lehmann interval upper', h.hi, ref.hi, 1e-12);
  near(key + ' Hodges–Lehmann level reached', h.level, ref.level, 1e-12);
  ok(key + ' Hodges–Lehmann method is ' + ref.method, h.method === ref.method);
  if (ref.r_asymptotic) {
    // A different large-sample approximation (R's root finding): the ends agree to well within the interval's width.
    const width = ref.hi - ref.lo;
    ok(key + ' the normal approximation agrees with R\'s asymptotic interval to 0.1% of its width',
      Math.abs(h.lo - ref.r_asymptotic.lo) < 1e-3 * width && Math.abs(h.hi - ref.r_asymptotic.hi) < 1e-3 * width);
  }
}
ok('tiny: three against three reach no finite 95% interval', T.hodgesLehmannRatio(R.two.tiny.a, R.two.tiny.b).unbounded === true && T.hodgesLehmann([1, 2], [3, 4]).unbounded === true);
ok('four: a finite interval at four against four', !T.hodgesLehmannRatio(R.two.four.a, R.two.four.b).unbounded);
// The ratio is the median of all ratios a_i / b_j: with an odd number of pairs, one of them.
{
  const a = [2, 5, 11], b = [1, 3, 4], ratios = a.flatMap((x) => b.map((y) => x / y)).sort((x, y) => x - y);
  near('the Hodges–Lehmann ratio is the median pairwise ratio', T.hodgesLehmannRatio(a, b).ratio, ratios[4], 1e-12);
}

// ---- Mann-Whitney: taking logarithms keeps the order of the values, so U and P do not change ----
for (const [key, fx] of Object.entries(R.two)) {
  for (const alt of ['two-sided', 'greater', 'less']) {
    const raw = T.mannWhitney(fx.a, fx.b, alt), logs = T.mannWhitney(fx.a.map(Math.log), fx.b.map(Math.log), alt);
    ok(key + ' Mann-Whitney ' + alt + ': the same U and P on the logarithms', raw.U1 === logs.U1 && raw.p === logs.p && raw.method === logs.method);
  }
}

// ---- values a lognormal distribution cannot have ----
{
  const t = T.lognormalT([0, 2, 3], [1, -2, 3, -4]);
  ok('lognormal t test: zero and negative values are refused and counted per group', !!t.error && t.nonPositive[0] === 1 && t.nonPositive[1] === 2 && t.p === undefined);
  const h = T.hodgesLehmannRatio([1, 2, 3], [4, 0]);
  ok('Hodges–Lehmann ratio: a zero is refused', !!h.error && h.nonPositive[1] === 1 && h.ratio === undefined);
  const l = N.lognormalityTests([1, -2, 3, 4]);
  ok('lognormality tests: a negative value is refused', !!l.error && l.nonPositive === 1 && l.sw === undefined);
  const f = N.normalVsLognormal([1, 0, 3, 4]);
  ok('normal vs lognormal: a zero is refused', !!f.error && f.nonPositive === 1 && f.pLognormal === undefined);
  ok('normal vs lognormal: fewer than three values are refused', !!N.normalVsLognormal([1, 2]).error);
  ok('normal vs lognormal: values that do not differ are refused', !!N.normalVsLognormal([5, 5, 5]).error);
}

// ---- normality and lognormality tests, and which distribution fits better ----
for (const [key, fx] of Object.entries(R.one)) {
  const logs = fx.values.map(Math.log), lt = N.lognormalityTests(fx.values);
  for (const [name, values, ref, got] of [['values', fx.values, fx.raw, null], ['logarithms', logs, fx.logs, lt]]) {
    const sw = got ? got.sw : N.shapiroWilk(values);
    near(key + ' Shapiro-Wilk W on the ' + name, sw.W, ref.sw.W, 1e-6);
    near(key + ' Shapiro-Wilk P on the ' + name, sw.p, ref.sw.p, 1e-5);
    if (ref.ad) {
      const ad = got ? got.ad : N.andersonDarling(values);
      near(key + ' Anderson-Darling A² on the ' + name, ad.A2, ref.ad.A2, 1e-9);
      near(key + ' Anderson-Darling P on the ' + name, ad.p, ref.ad.p, 1e-9);
    } else ok(key + ' Anderson-Darling needs 8 values', !!(got ? got.ad : N.andersonDarling(values)).error);
    const sp = S.one[key] && S.one[key][name === 'values' ? 'raw' : 'logs'];
    const da = got ? got.da : N.dagostinoPearson(values);
    if (sp) {
      near(key + ' D\'Agostino-Pearson K² on the ' + name, da.K2, sp.K2, 1e-9);
      near(key + ' D\'Agostino-Pearson P on the ' + name, da.p, sp.p, 1e-8);
    } else ok(key + ' D\'Agostino-Pearson needs 8 values', !!da.error);
  }
  const fit = N.normalVsLognormal(fx.values);
  near(key + ' normal fit log-likelihood', fit.llNormal, fx.fit.llNormal, 1e-10);
  near(key + ' lognormal fit log-likelihood', fit.llLognormal, fx.fit.llLognormal, 1e-10);
  near(key + ' chance the normal fits better', fit.pNormal, fx.fit.pNormal, 1e-8);
  near(key + ' chance the lognormal fits better', fit.pLognormal, fx.fit.pLognormal, 1e-8);
}
ok('the skewed fixture favours the lognormal, the symmetric one does not',
  N.normalVsLognormal(R.one.skewed.values).pLognormal > 0.99 && N.normalVsLognormal(R.one.symmetric.values).pNormal > 0.5);

console.log(`${pass} lognormal checks passed`);
