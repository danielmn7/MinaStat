// The Holm-Bonferroni correction (S1) and per-pair Mann-Whitney / Wilcoxon comparisons with a
// correction after Kruskal-Wallis / Friedman (S2), project version 24. Reference values come
// from released R packages (holm-pairwise-reference.R), frozen in holm-pairwise-reference.json;
// each block there names the function behind it:
//   stats::p.adjust(method = "holm")                         the Holm-Bonferroni correction
//   stats::pairwise.wilcox.test (exact, and exact = FALSE)    raw and corrected per-pair P values
//   exactRankTests::wilcox.exact                              exact P with tied values (base R has none)
// Šídák and Holm-Šídák over a family are COMPOSED from the raw P values with the formula pinned in
// multi-t-reference.R; the each-vs-control and chosen-pair families are COMPOSED from raw P plus
// p.adjust over that family only. The two-stage BKY q values have no R reference and are not
// checked here. Each failing check prints FAIL with its name, and the run carries on.
const T = require('../js/stats-tests.js');
const R = require('./holm-pairwise-reference.json');

let pass = 0, fail = 0;
function ok(name, cond) {
  if (!cond) console.log('FAIL', name);
  cond ? pass++ : fail++;
}
// Relative agreement for P values, so a tiny tail cannot pass as zero.
const closeP = (got, exp, rel = 1e-9) => Number.isFinite(got) && got >= 0 && got <= 1 && Math.abs(got - exp) <= rel * Math.max(exp, 1e-12) + 1e-14;
const list = (v) => [].concat(v); // jsonlite writes a one-value vector as a bare number
const tryRun = (fn) => { try { return fn(); } catch (e) { return { thrown: e.message }; } };
const has = typeof T.pairwiseRankPosthoc === 'function';

// ---- S1: Holm-Bonferroni in adjustP, against stats::p.adjust(method = "holm") ----
for (const [name, v] of Object.entries(R.padjust)) {
  const p = list(v.p), exp = list(v.holm);
  const got = tryRun(() => T.adjustP(p, 'holm'));
  ok(`holm: p.adjust(${name}) matches R value by value, in input order`, Array.isArray(got) && got.length === exp.length && got.every((x, i) => closeP(x, exp[i], 1e-12)));
  const hs = tryRun(() => T.adjustP(p, 'holm-sidak'));
  ok(`holm: never below Holm-Šídák (${name})`, Array.isArray(got) && Array.isArray(hs) && got.every((x, i) => x >= hs[i] - 1e-15));
}
const ADJ = (T._internal || {}).ADJUSTMENTS || [];
ok('holm is a known correction, directly after holm-sidak', ADJ.indexOf('holm') === ADJ.indexOf('holm-sidak') + 1 && ADJ.indexOf('holm-sidak') >= 0);
ok('an unknown correction still falls back as before (Holm-Šídák for Dunn) and still throws without a fallback',
  JSON.stringify(T.adjustP([0.01, 0.04, 0.03], 'holm-bogus', 'holm-sidak')) === JSON.stringify(T.adjustP([0.01, 0.04, 0.03], 'holm-sidak')) &&
  tryRun(() => T.adjustP([0.01], 'holm-bogus')).thrown === 'Unknown multiple-comparison correction: holm-bogus');

// Holm-Bonferroni in the comparison paths that offer Holm-Šídák: a step-down method, so no
// simultaneous intervals (as for Holm-Šídák), and the P values are adjustP's over the family.
const G = [[22, 24, 21, 25, 23, 26], [30, 28, 31, 27, 29], [26, 25, 27, 24, 28, 30, 31], [35, 31, 38, 29]].map((values, i) => ({ name: 'G' + (i + 1), values }));
const aov = T.oneWayANOVA(G);
// adjustP's Holm-Bonferroni over the same family (checked against R above); null where it is unknown.
const holmOf = (ps) => { const r = tryRun(() => T.adjustP(ps, 'holm')); return Array.isArray(r) ? JSON.stringify(r) : null; };
const sameAdj = (ph) => ph && Array.isArray(ph.comparisons) && ph.comparisons.length > 0 &&
  JSON.stringify(ph.comparisons.map((c) => c.p)) === holmOf(ph.comparisons.map((c) => c.pRaw)) && ph.comparisons.every((c) => c.ci95lo === undefined);
ok('one-way ANOVA, every pair: Holm-Bonferroni P values over the family, no intervals', sameAdj(tryRun(() => T.posthoc(aov, 'holm'))));
const vsCtl = tryRun(() => T.posthoc(aov, 'holm', { family: 'control', control: 2 }));
ok('one-way ANOVA, each vs control: Holm-Bonferroni over the three comparisons with the control', sameAdj(vsCtl) && vsCtl.comparisons.length === 3 && vsCtl.comparisons.every((c) => c.b === 'G3'));
ok('one-way ANOVA, chosen pairs: Holm-Bonferroni over the chosen pairs only', sameAdj(tryRun(() => T.posthoc(aov, 'custom', { pairs: [[0, 3], [1, 2]], correction: 'holm' }))) &&
  tryRun(() => T.posthoc(aov, 'custom', { pairs: [[0, 3], [1, 2]], correction: 'holm' })).comparisons.length === 2);
const RM = [[10, 12, 15, 14], [8, 9, 13, 15], [11, 11, 14, 13], [9, 13, 12, 17], [12, 14, 18, 16], [7, 10, 11, 15]];
const rm = T.rmANOVA([0, 1, 2, 3].map((j) => RM.map((r) => r[j])), ['A', 'B', 'C', 'D']);
ok('repeated-measures ANOVA: Holm-Bonferroni P values over the family, no intervals', sameAdj(tryRun(() => T.rmPosthoc(rm, 'holm'))));
const dunn = tryRun(() => T.dunnPosthoc(T.kruskalWallis(G), 'holm'));
ok('Dunn after Kruskal-Wallis: Holm-Bonferroni, not the Holm-Šídák fallback', sameAdj(dunn) && dunn.comparisons.some((c, i) => c.p !== T.dunnPosthoc(T.kruskalWallis(G), 'holm-sidak').comparisons[i].p));
const fr = T.friedman([0, 1, 2, 3].map((j) => RM.map((r) => r[j])), ['A', 'B', 'C', 'D']);
ok('Dunn after Friedman: Holm-Bonferroni over the family', sameAdj(tryRun(() => T.friedmanDunn(fr, 'holm'))));
const perm = tryRun(() => T.permPosthoc(G, 'holm'));
ok('permutation ANOVA comparisons: Holm-Bonferroni over the pairs tested', perm && Array.isArray(perm.comparisons) &&
  JSON.stringify(perm.comparisons.map((c) => c.p)) === holmOf(perm.comparisons.map((c) => c.pRaw)));
const mt = tryRun(() => T.multipleTests([{ label: 'r1', a: [1, 2, 3, 4], b: [5, 6, 7, 8] }, { label: 'r2', a: [1, 2, 3, 4], b: [2, 3, 4, 6] }, { label: 'r3', a: [3, 4, 5, 6], b: [2, 3, 4, 5] }], { correction: 'holm' }));
ok('multiple t tests: Holm-Bonferroni over the rows tested', mt && Array.isArray(mt.rows) && mt.correction === 'holm' &&
  JSON.stringify(mt.rows.map((r) => r.p)) === holmOf(mt.rows.map((r) => r.pRaw)));
const cells = [[[10, 12, 11], [14, 15, 13], [9, 10, 12]], [[13, 14, 12], [19, 18, 20], [11, 12, 10]]];
const tw = tryRun(() => T.twoWayPosthoc(T.twoWayANOVA(cells, ['R1', 'R2'], ['C1', 'C2', 'C3']), 'holm', 'colsWithinRow', { families: 'all' }));
ok('two-way ANOVA: Holm-Bonferroni over the family, not the Šídák fallback', tw && Array.isArray(tw.comparisons) && tw.comparisons.length === 6 &&
  JSON.stringify(tw.comparisons.map((c) => c.p)) === holmOf(tw.comparisons.map((c) => c.pRaw)));

// ---- S2: per-pair rank tests, against stats::pairwise.wilcox.test / exactRankTests ----
const METHODS = ['holm', 'bonferroni', 'fdr-bh', 'fdr-by', 'sidak', 'holm-sidak', 'none'];
for (const set of R.sets) {
  const groups = set.groups.map((v, i) => ({ name: 'G' + (i + 1), values: list(v) }));
  const raw = list(set.raw), k = groups.length;
  const rawOf = (a, b) => { let n = 0; for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) { if (i === Math.min(a, b) && j === Math.max(a, b)) return raw[n]; n++; } return undefined; };
  for (const fam of set.families) {
    const pairs = fam.pairs.map(list);
    const opts = { paired: set.paired };
    if (fam.family === 'control') Object.assign(opts, { family: 'control', control: fam.control });
    if (fam.family === 'custom') opts.pairs = pairs;
    const label = `${set.name}, ${fam.family === 'all' ? 'every pair' : fam.family === 'control' ? 'each vs control ' + (fam.control + 1) : 'chosen pairs'}`;
    for (const method of METHODS) {
      const exp = list(fam.adjusted[method]);
      const ph = has ? tryRun(() => T.pairwiseRankPosthoc(groups, method, opts)) : null;
      const cs = ph && Array.isArray(ph.comparisons) ? ph.comparisons : [];
      ok(`${label}, ${method}: one line per pair of the family, in order`, cs.length === pairs.length &&
        cs.every((c, n) => c.a === 'G' + (pairs[n][0] + 1) && c.b === 'G' + (pairs[n][1] + 1)));
      ok(`${label}, ${method}: raw P of each pair matches R (${set.raw_source})`, cs.length === pairs.length &&
        cs.every((c, n) => (rawOf(pairs[n][0], pairs[n][1]) == null ? c.error && c.pRaw === undefined : closeP(c.pRaw, rawOf(pairs[n][0], pairs[n][1])))));
      ok(`${label}, ${method}: corrected P of each pair matches R`, cs.length === pairs.length &&
        cs.every((c, n) => (exp[n] == null ? !!c.error && c.p === undefined && c.sig === undefined : !c.error && closeP(c.p, exp[n]) && c.sig === (c.p < 0.05))));
    }
    if (fam.pairwise) {
      for (const method of ['holm', 'bonferroni', 'fdr-bh', 'fdr-by']) {
        const exp = list(fam.pairwise[method]);
        const ph = has ? tryRun(() => T.pairwiseRankPosthoc(groups, method, opts)) : null;
        const cs = ph && Array.isArray(ph.comparisons) ? ph.comparisons : [];
        ok(`${label}, ${method}: equals stats::pairwise.wilcox.test`, cs.length === exp.length && cs.every((c, n) => (exp[n] == null ? !!c.error : closeP(c.p, exp[n]))));
      }
    }
  }
  // Each pair is the engine's own two-group test, two-sided, with its exact/approximate rule untouched.
  const ph = has ? tryRun(() => T.pairwiseRankPosthoc(groups, 'holm', { paired: set.paired })) : null;
  const cs = ph && Array.isArray(ph.comparisons) ? ph.comparisons : [];
  let n = 0, same = cs.length === k * (k - 1) / 2;
  for (let i = 0; i < k && same; i++) for (let j = i + 1; j < k; j++, n++) {
    const c = cs[n], r = set.paired ? T.wilcoxonSignedRank(groups[i].values, groups[j].values) : T.mannWhitney(groups[i].values, groups[j].values);
    if (c.error) continue;
    same = same && c.pRaw === r.p && c.how === r.method && c.stat === (set.paired ? r.W : r.U);
  }
  ok(`${set.name}: each pair's raw P, statistic and method are the two-group ${set.paired ? 'Wilcoxon' : 'Mann-Whitney'} test's own`, same && cs.length > 0);
  const large = /large/.test(set.name);
  // (An all-tied pair has no rank variance: the two-group tests give P = 1 without enumerating.)
  const degenerate = (c) => (c.a === 'G5' && c.b === 'G6' && set.name === 'kruskal_ties_small') || (c.a === 'G3' && c.b === 'G5' && set.name === 'friedman_exact');
  ok(`${set.name}: P values are ${large ? 'normal approximations' : 'exact'}, as the two-group test words them`, cs.length > 0 &&
    cs.filter((c) => !c.error && !degenerate(c)).every((c) => (large ? /^normal approximation/.test(c.how) : /^exact/.test(c.how))));
}

// Unlike Dunn's test, a pair's raw P does not depend on the other groups.
const KW = R.sets.find((s) => s.name === 'kruskal_exact').groups.map((v, i) => ({ name: 'G' + (i + 1), values: list(v) }));
const four = has ? tryRun(() => T.pairwiseRankPosthoc(KW, 'holm', { pairs: [[0, 1]] })) : null;
const two = has ? tryRun(() => T.pairwiseRankPosthoc(KW.slice(0, 2), 'holm')) : null;
ok('adding or removing a group does not change another pair (G1 vs G2 with four groups and with two)',
  !!four && !!two && four.comparisons?.[0]?.pRaw === two.comparisons?.[0]?.pRaw && four.comparisons?.[0]?.pRaw === T.mannWhitney(KW[0].values, KW[1].values).p &&
  T.dunnPosthoc(T.kruskalWallis(KW), 'none', { pairs: [[0, 1]] }).comparisons[0].pRaw !== T.dunnPosthoc(T.kruskalWallis(KW.slice(0, 2)), 'none').comparisons[0].pRaw);
const bogus = has ? tryRun(() => T.pairwiseRankPosthoc(KW, 'bogus')) : null;
ok('an unknown correction name keeps the Holm-Šídák default, as for Dunn', !!bogus && Array.isArray(bogus.comparisons) &&
  JSON.stringify(bogus.comparisons.map((c) => c.p)) === JSON.stringify(T.pairwiseRankPosthoc(KW, 'holm-sidak').comparisons.map((c) => c.p)));
const empty = has ? tryRun(() => T.pairwiseRankPosthoc([KW[0], { name: 'E', values: [] }, KW[2]], 'holm')) : null;
ok('a group without values is not tested (never shown as not significant) and leaves the family', !!empty && empty.tested === 1 &&
  empty.comparisons?.filter((c) => c.error && c.p === undefined && c.sig === undefined && c.pRaw === undefined).length === 2 &&
  empty.comparisons?.find((c) => !c.error)?.p === empty.comparisons?.find((c) => !c.error)?.pRaw);
const noPair = has ? tryRun(() => T.pairwiseRankPosthoc([{ name: 'A', values: [1, '', 3] }, { name: 'B', values: ['', 2, ''] }, { name: 'C', values: [2, 3, 5] }], 'holm', { paired: true })) : null;
ok('matched columns without a complete pair are not tested and leave the family', !!noPair && noPair.tested === 2 && noPair.comparisons?.[0]?.error === 'needs at least one matched pair');
// A pair whose values are all tied (all differences zero) has P = 1 and stays in the family, as in
// the two-group tests and in R's exact wilcox.test / wilcox.exact (sets kruskal_ties_small, friedman_exact).
const tiedSet = R.sets.find((s) => s.name === 'kruskal_ties_small'), zeroSet = R.sets.find((s) => s.name === 'friedman_exact');
const tied = has ? tryRun(() => T.pairwiseRankPosthoc(tiedSet.groups.map((v, i) => ({ name: 'G' + (i + 1), values: list(v) })), 'none')) : null;
const zero = has ? tryRun(() => T.pairwiseRankPosthoc(zeroSet.groups.map((v, i) => ({ name: 'G' + (i + 1), values: list(v) })), 'none', { paired: true })) : null;
ok('an all-tied pair (Mann-Whitney) and an all-zero pair (Wilcoxon) are tested with P = 1', tied?.comparisons?.find((c) => c.a === 'G5' && c.b === 'G6')?.pRaw === 1 &&
  zero?.comparisons?.find((c) => c.a === 'G3' && c.b === 'G5')?.pRaw === 1 && tied.tested === 15 && zero.tested === 10);

console.log(`${pass} Holm-Bonferroni and per-pair rank comparison checks passed${fail ? `, ${fail} FAILED` : ''}`);
process.exit(fail ? 1 : 0);
