// Multiple t tests (one test per row of a grouped table, then one correction over the
// rows tested). Reference values come from released R packages (multi-t-reference.R),
// frozen in multi-t-reference-r.json; each block there names the function behind it.
// Not covered by a published reference: the two-stage BKY q values (none exists), which
// are only checked to be the engine's own adjustP over the same family.
const T = require('../js/stats-tests.js');
const R = require('./multi-t-reference-r.json');

let pass = 0, fail = 0;
function near(name, got, exp, tol = 1e-8) {
  const ok = Number.isFinite(got) && Math.abs(got - exp) <= tol * (1 + Math.abs(exp));
  if (!ok) console.log('FAIL', name, `got=${got} exp=${exp}`);
  ok ? pass++ : fail++;
}
// Relative agreement for p-values, so a tiny tail cannot pass as zero.
function nearP(name, got, exp, rel = 1e-7) {
  const ok = Number.isFinite(got) && got >= 0 && got <= 1 && Math.abs(got - exp) <= rel * Math.max(exp, 1e-12) + 1e-13;
  if (!ok) console.log('FAIL', name, `got=${got} exp=${exp}`);
  ok ? pass++ : fail++;
}
function ok(name, cond) { if (!cond) console.log('FAIL', name); cond ? pass++ : fail++; }
function throws(name, fn, pattern) {
  let message = null;
  try { fn(); } catch (err) { message = err.message; }
  ok(name, message !== null && pattern.test(message));
}

// ---- fixtures (the same numbers as multi-t-reference.R); null is a blank cell ----
const MARKERS = {
  CD45: [[0, 2, 1.43, 1.14, 0, null], [7.18, 2.28, 5.65, 4.87, 7.14, 6.08]],
  CD140a: [[0, 0, 0, 1.96, 0, null], [2.76, 2.47, 2.67, 2.34, 0, 0.74]],
  CD31: [[0, 0, 0, 0, 0, null], [4.26, 8.33, 13.1, 6.06, 11.4, 3.77]],
};
const TRIO = {
  r1: [[4.1, 5.3, 3.8, 6.2, 4.9], [6.7, 7.9, 5.6, 8.4, 7.1], [5.0, 4.4, 6.1, 5.7, 3.9]],
  r2: [[12.2, 10.5, 11.8, 13.1, 9.7], [12.9, 11.4, 13.6, 12.5, 10.9], [15.2, 16.8, 14.1, 17.5, 15.9]],
  r3: [[2.2, 3.1, 2.7, null, 3.6], [2.9, 2.5, 3.3, 4.0, 3.4], [1.8, 2.6, 2.0, 3.0, 2.4]],
  r4: [[8.3, 7.6, 9.4, 8.8, 7.1], [9.9, 10.6, 8.5, 11.2, 9.1], [7.9, 9.0, 8.1, 9.6, 6.8]],
};
const GROUPS = ['Ctr', 'Spn', 'Third'];
// The pair of column groups chosen for each TRIO row (0-based), as in the R script.
const PAIRS = { r1: [0, 1], r2: [0, 2], r3: [1, 2], r4: [2, 1] };
const markerItems = () => Object.keys(MARKERS).map((label) => ({ label, aName: 'Ctr', bName: 'Spn', a: MARKERS[label][0], b: MARKERS[label][1] }));
const trioItems = (rows = Object.keys(TRIO)) => rows.map((label) => {
  const [a, b] = PAIRS[label];
  return { label, aName: GROUPS[a], bName: GROUPS[b], a: TRIO[label][a], b: TRIO[label][b] };
});
const CORRECTIONS = ['bonferroni', 'sidak', 'holm-sidak', 'fdr-bh', 'fdr-by'];
function adjustments(name, items, test, expected) {
  CORRECTIONS.forEach((correction) => {
    const res = T.multipleTests(items, { test, correction });
    const exp = [].concat(expected[correction]);
    ok(`${name} ${correction} count`, res.rows.length === exp.length);
    res.rows.forEach((row, i) => {
      nearP(`${name} ${correction} ${row.label}`, row.p, exp[i]);
      ok(`${name} ${correction} ${row.label} flag`, row.sig === (exp[i] < 0.05));
    });
  });
}

// ---- each row is its own t test: Welch and Student ----
['welch', 'student'].forEach((test) => {
  const res = T.multipleTests(markerItems(), { test, correction: 'holm-sidak' });
  ok(`markers ${test} tests every row`, res.tested === 3 && res.rows.every((row) => !row.error));
  ok(`markers ${test} keeps row order and names`, res.rows.map((row) => row.label).join() === 'CD45,CD140a,CD31' && res.rows.every((row) => row.a === 'Ctr' && row.b === 'Spn'));
  res.rows.forEach((row) => {
    const exp = R.markers[test][row.label];
    near(`markers ${test} ${row.label} t`, row.stat, exp.t);
    near(`markers ${test} ${row.label} df`, row.df, exp.df);
    nearP(`markers ${test} ${row.label} p`, row.pRaw, exp.p);
    near(`markers ${test} ${row.label} difference`, row.diff, exp.diff);
    near(`markers ${test} ${row.label} CI low`, row.ci95lo, exp.ci[0], 1e-7);
    near(`markers ${test} ${row.label} CI high`, row.ci95hi, exp.ci[1], 1e-7);
    ok(`markers ${test} ${row.label} counts`, row.n1 === 5 && row.n2 === 6);
  });
  adjustments(`markers ${test}`, markerItems(), test, R.markers[test + '_adjust']);
});

// ---- Mann-Whitney on tied values: exact p-values ----
{
  const res = T.multipleTests(markerItems(), { test: 'mannwhitney', correction: 'none' });
  res.rows.forEach((row) => {
    nearP(`markers Mann-Whitney ${row.label} p`, row.pRaw, R.markers.mannwhitney[row.label].p);
    ok(`markers Mann-Whitney ${row.label} is exact`, row.method.startsWith('exact'));
    ok(`markers Mann-Whitney ${row.label} uncorrected`, row.p === row.pRaw);
  });
  adjustments('markers Mann-Whitney', markerItems(), 'mannwhitney', R.markers.mannwhitney_adjust);
}

// ---- a different pair of column groups on each row ----
{
  const welch = T.multipleTests(trioItems(), { test: 'welch', correction: 'holm-sidak' });
  welch.rows.forEach((row) => {
    const exp = R.trio.welch[row.label];
    near(`trio Welch ${row.label} t`, row.stat, exp.t);
    near(`trio Welch ${row.label} df`, row.df, exp.df);
    nearP(`trio Welch ${row.label} p`, row.pRaw, exp.p);
    near(`trio Welch ${row.label} difference`, row.diff, exp.diff);
  });
  ok('trio names the chosen groups', welch.rows.map((row) => row.a + '>' + row.b).join() === 'Ctr>Spn,Ctr>Third,Spn>Third,Third>Spn');
  adjustments('trio Welch', trioItems(), 'welch', R.trio.welch_adjust);

  const paired = T.multipleTests(trioItems(), { test: 'paired', correction: 'holm-sidak' });
  paired.rows.forEach((row) => {
    const exp = R.trio.paired[row.label];
    near(`trio paired ${row.label} t`, row.stat, exp.t);
    near(`trio paired ${row.label} df`, row.df, exp.df);
    nearP(`trio paired ${row.label} p`, row.pRaw, exp.p);
    near(`trio paired ${row.label} mean difference`, row.diff, exp.diff);
    near(`trio paired ${row.label} CI low`, row.ci95lo, exp.ci[0], 1e-7);
  });
  // r3 compares the second and third groups, which are complete; r1..r4 all keep 5 pairs.
  ok('trio paired pair counts', paired.rows.every((row) => row.pairs === 5));
  adjustments('trio paired', trioItems(), 'paired', R.trio.paired_adjust);

  const mw = T.multipleTests(trioItems(), { test: 'mannwhitney', correction: 'holm-sidak' });
  mw.rows.forEach((row) => {
    const exp = R.trio.mannwhitney[row.label];
    nearP(`trio Mann-Whitney ${row.label} p`, row.pRaw, exp.p);
    near(`trio Mann-Whitney ${row.label} U`, row.stat, Math.min(exp.U1, row.n1 * row.n2 - exp.U1));
  });
  adjustments('trio Mann-Whitney', trioItems(), 'mannwhitney', R.trio.mannwhitney_adjust);

  const wsr = T.multipleTests(trioItems(), { test: 'wilcoxon', correction: 'holm-sidak' });
  wsr.rows.forEach((row) => {
    const exp = R.trio.wilcoxon[row.label], total = row.pairs * (row.pairs + 1) / 2;
    nearP(`trio Wilcoxon ${row.label} p`, row.pRaw, exp.p);
    near(`trio Wilcoxon ${row.label} W`, row.stat, Math.min(exp.Wpos, total - exp.Wpos));
  });
  adjustments('trio Wilcoxon', trioItems(), 'wilcoxon', R.trio.wilcoxon_adjust);
}

// ---- a pair with a blank cell is dropped by the paired tests only ----
{
  const item = [{ label: 'r3', aName: 'Ctr', bName: 'Spn', a: TRIO.r3[0], b: TRIO.r3[1] }];
  const paired = T.multipleTests(item, { test: 'paired', correction: 'none' }).rows[0];
  const direct = T.pairedT([2.2, 3.1, 2.7, 3.6], [2.9, 2.5, 3.3, 3.4]);
  ok('paired drops the incomplete pair', paired.pairs === 4 && paired.df === 3 && paired.n1 === 4 && paired.n2 === 4);
  nearP('paired keeps positions when a middle cell is blank', paired.pRaw, direct.p);
  const welch = T.multipleTests(item, { test: 'welch', correction: 'none' }).rows[0];
  ok('unpaired uses every value', welch.n1 === 4 && welch.n2 === 5);
}

// ---- the family is the rows tested: a row left out or untestable does not count ----
{
  const three = T.multipleTests(trioItems(['r1', 'r2', 'r4']), { test: 'welch', correction: 'holm-sidak' });
  three.rows.forEach((row, i) => nearP(`three chosen rows ${row.label}`, row.p, R.trio.welch_adjust_without_r3['holm-sidak'][i]));
  const four = T.multipleTests(trioItems(), { test: 'welch', correction: 'holm-sidak' });
  ok('four rows are corrected more strictly than three', four.rows[0].p > three.rows[0].p);

  const items = trioItems();
  items[2] = { label: 'r3', aName: 'Spn', bName: 'Third', a: [2.9, null, null, null, null], b: TRIO.r3[2] };
  CORRECTIONS.forEach((correction) => {
    const res = T.multipleTests(items, { test: 'welch', correction });
    const tested = res.rows.filter((row) => !row.error);
    ok(`untestable row is reported, ${correction}`, res.tested === 3 && res.rows.length === 4 && /at least two values/.test(res.rows[2].error)
      && res.rows[2].p === undefined && res.rows[2].sig === undefined && res.rows[2].n1 === 1);
    tested.forEach((row, i) => nearP(`untestable row stays out of the family, ${correction} ${row.label}`, row.p, R.trio.welch_adjust_without_r3[correction][i]));
  });
}

// ---- options ----
{
  const none = T.multipleTests(markerItems(), { test: 'welch', correction: 'none' });
  ok('no correction leaves each P value alone', none.rows.every((row) => row.p === row.pRaw && row.sig === (row.pRaw < 0.05)));
  ok('no correction and a correction can disagree', none.rows[1].sig === true && T.multipleTests(markerItems(), { test: 'welch', correction: 'bonferroni' }).rows[1].sig === false);
  const defaults = T.multipleTests(markerItems());
  ok('defaults are Welch with Holm-Šídák', defaults.test === 'welch' && defaults.correction === 'holm-sidak'
    && defaults.rows.every((row, i) => row.p === T.multipleTests(markerItems(), { test: 'welch', correction: 'holm-sidak' }).rows[i].p));
  // No published reference gives BKY q values; this only ties them to the shared adjustP.
  const bky = T.multipleTests(markerItems(), { test: 'welch', correction: 'fdr-bky' });
  const direct = T.adjustP(bky.rows.map((row) => row.pRaw), 'fdr-bky');
  ok('two-stage FDR uses the shared adjustment', bky.rows.every((row, i) => row.p === direct[i] && row.sig === (direct[i] < 0.05)));
  throws('unknown test is refused', () => T.multipleTests(markerItems(), { test: 'anova' }), /Unknown test/);
  throws('unknown correction is refused', () => T.multipleTests(markerItems(), { correction: 'tukey' }), /Unknown multiple-comparison correction/);
  ok('no items gives no rows', T.multipleTests([], {}).tested === 0);
}

// ---- rows that cannot be tested ----
{
  const flat = [{ label: 'flat', aName: 'A', bName: 'B', a: [1, 1, 1], b: [2, 2, 2] }];
  ['welch', 'student'].forEach((test) => ok(`${test} with no spread in either group is not tested`, /no spread/.test(T.multipleTests(flat, { test }).rows[0].error)));
  // One group without spread is still a valid Welch test (CD31 above); checked against R.
  const shifted = [{ label: 'shift', aName: 'A', bName: 'B', a: [1, 2, 3], b: [3, 4, 5] }];
  ok('paired with a constant difference is not tested', /same amount/.test(T.multipleTests(shifted, { test: 'paired' }).rows[0].error));
  const same = [{ label: 'same', aName: 'A', bName: 'B', a: [1, 2, 3], b: [1, 2, 3] }];
  // As the single Wilcoxon test does: no difference at all is P = 1, not an error.
  ok('Wilcoxon with identical pairs gives P = 1', T.multipleTests(same, { test: 'wilcoxon' }).rows[0].pRaw === 1);
  const empty = [{ label: 'empty', aName: 'A', bName: 'B', a: [null, null], b: [1, 2] }];
  ['welch', 'student', 'paired', 'mannwhitney', 'wilcoxon'].forEach((test) => {
    const res = T.multipleTests(empty, { test });
    ok(`${test} with an empty group is not tested`, res.tested === 0 && !!res.rows[0].error && Number.isNaN(res.rows[0].mean1));
  });
}

console.log(`${pass} multiple t test checks passed${fail ? `, ${fail} FAILED` : ''}`);
process.exit(fail ? 1 : 0);
