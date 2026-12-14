/*
 * stat-advice.js — which statistical choices published guidance supports, for the Analyze
 * dialog and the guide. Pure; reads Guidance (js/guidance.js), which holds the words and the
 * sources. Exposes global `StatAdvice`; CommonJS export for Node tests.
 *
 * The comparison families and method lists live here so that a test can enumerate exactly
 * what the dialog offers (js/app.js calls these). The first method of each list is the
 * default and reproduces the analyses saved by earlier versions: never reorder a list.
 */
const StatAdvice = (function () {
  'use strict';
  const G = typeof Guidance !== 'undefined' ? Guidance : require('./guidance.js');

  // Multiple comparisons: which means are compared (family), then how the family is
  // handled (method).
  const COMPARISON_FAMILIES = {
    anova: ['all', 'control', 'custom', 'trend', 'none'],
    'rm-anova': ['all', 'control', 'custom', 'none'],
    kruskal: ['all', 'control', 'custom', 'none'],
    friedman: ['all', 'control', 'custom', 'none'],
    'perm-anova': ['all', 'control', 'custom', 'none'],
  };
  // opts (the Analyze dialog's one-way ANOVA; project version 26): { equalSD, keep }.
  //   equalSD: false (Welch's ANOVA): only the methods that do not pool the SDs, Dunnett T3 first;
  //     every pair also Games-Howell. The engine has no Games-Howell for a control or chosen pairs.
  //   otherwise: the list without the unequal-SD methods, except `keep` (the method of a saved
  //     ordinary ANOVA), which stays where it was, so the analysis shows and computes as before.
  // Without opts: every method the engine computes for the family (older callers and checks).
  const WELCH_FAMILIES = ['all', 'control', 'custom', 'none'];
  const WELCH_METHOD_LISTS = { all: ['dunnett-t3', 'games-howell', 'tamhane-t2'], control: ['dunnett-t3', 'tamhane-t2'], custom: ['dunnett-t3', 'tamhane-t2'] };
  function comparisonMethods(kind, family, opts) {
    const full = engineMethods(kind, family);
    if (!opts || kind !== 'anova') return full;
    if (opts.equalSD === false) return (WELCH_METHOD_LISTS[family] || []).slice();
    return full.filter((m) => !UNEQUAL_SD_METHODS.includes(m) || m === opts.keep);
  }
  function engineMethods(kind, family) {
    if (family === 'trend' || family === 'none') return [];
    const fdr = ['fdr-bh', 'fdr-bky', 'fdr-by'];
    // Each pair's own permutation test, then a correction; Holm-Šídák first in every family.
    // Holm-Bonferroni (project version 24) sits directly after Holm-Šídák and is never first.
    if (kind === 'perm-anova') return ['holm-sidak', 'holm', 'bonferroni', 'sidak', 'none'].concat(fdr);
    if (kind === 'kruskal' || kind === 'friedman') {
      return (family === 'custom' ? ['sidak', 'bonferroni', 'holm-sidak', 'holm'] : ['holm-sidak', 'holm', 'bonferroni', 'sidak']).concat('none', fdr);
    }
    const unequal = kind === 'anova' ? ['tamhane-t2', 'dunnett-t3'] : [];
    if (family === 'control') return ['dunnett', 'holm-sidak', 'holm', 'bonferroni', 'sidak', 'lsd'].concat(fdr, unequal);
    if (family === 'custom') return ['sidak', 'bonferroni', 'holm-sidak', 'holm', 'lsd'].concat(fdr, unequal);
    return ['tukey', 'holm-sidak', 'holm', 'bonferroni', 'sidak', 'snk', 'lsd'].concat(fdr, kind === 'anova' ? ['games-howell'] : [], unequal);
  }
  // Two-way ANOVA's Multiple comparisons list (spec.phmethod) and the corrections offered after
  // multiple t tests (spec.correction; Holm-Šídák is the default). Šídák stays first in the two-way
  // list: it is what a saved analysis without a method computes. A new two-way analysis preselects
  // the method recommended for the comparisons chosen (recommendedMethod): Tukey when one set
  // compares three or more means, Šídák otherwise (user's decision, 2026-12-11).
  const TWO_WAY_METHODS = ['sidak', 'tukey', 'holm-sidak', 'holm', 'bonferroni', 'dunnett', 'lsd', 'fdr-bh', 'fdr-bky', 'fdr-by'];
  const ROW_CORRECTIONS = ['holm-sidak', 'holm', 'sidak', 'bonferroni', 'none', 'fdr-bh', 'fdr-bky', 'fdr-by'];

  // The context in which a method's role is judged (the keys of Guidance.METHODS[m].roles):
  //   all / control / custom    one-way and repeated-measures ANOVA, by comparison family
  //   rank / rank-custom        Kruskal-Wallis and Friedman (every pair or vs a control / chosen pairs)
  //   perm                      permutation ANOVA comparisons, any family
  //   twoway-independent        two-way, each set of compared means has two levels
  //   twoway-pairs              two-way, some set compares three or more means with each other
  //   twoway-joined             two-way "Both …" Compare choices: every comparison of both
  //                             directions corrected as one family (the user's decision for them)
  //   rows                      multiple t tests, one per row
  //   all-unequal / control-unequal / custom-unequal   Welch's ANOVA (opts.equalSD: false)
  // opts.largestFamily: for two-way, the most means compared with each other in one set;
  // opts.joined: a two-way Compare choice that joins both directions.
  function methodContext(kind, family, opts = {}) {
    if (kind === 'perm-anova') return 'perm';
    if (kind === 'kruskal' || kind === 'friedman') return family === 'custom' ? 'rank-custom' : family === 'all' || family === 'control' ? 'rank' : null;
    if (kind === 'multi-t') return 'rows';
    if (kind === 'twoway') return opts.joined ? 'twoway-joined' : (opts.largestFamily || 2) >= 3 ? 'twoway-pairs' : 'twoway-independent';
    if ((kind === 'anova' || kind === 'rm-anova') && (family === 'all' || family === 'control' || family === 'custom')) return kind === 'anova' && opts.equalSD === false ? family + '-unequal' : family;
    return null;
  }
  // How many means one set of two-way comparisons compares with each other, at most:
  // `cm` is table.cellsMatrix() ({ rowNames, colNames }); `phdir` the Compare choice.
  function twoWayLargestFamily(cm, phdir) {
    const a = cm.rowNames.length, b = cm.colNames.length;
    switch (phdir) {
      case 'rowsWithinCol': case 'rowMeans': return a;
      case 'cells': return a * b;
      case 'simpleBoth': case 'meansBoth': return Math.max(a, b);
      default: return b; // colsWithinRow, colMeans
    }
  }
  // { tier, why, refs } for a method in a context, or null when it has no role there.
  function methodRole(context, method) {
    const m = G.METHODS[method];
    const r = m && context ? m.roles[context] : null;
    return r ? { tier: r.tier, why: r.why, refs: r.refs.slice() } : null;
  }
  // The offered method recommended in a context, or null. New two-way analyses preselect it.
  // With a profile (StatAdvice.profile of the groups compared) the data-aware roles decide
  // (methodRoles); without one, the published roles, as before.
  function recommendedMethod(context, offered, profile) {
    if (profile) { const roles = methodRoles(context, offered, profile); return offered.find((m) => (roles[m] || {}).tier === 'recommended') || null; }
    return offered.find((m) => (methodRole(context, m) || {}).tier === 'recommended') || null;
  }
  // The roles of the offered methods in a context, adjusted to the data (profile: StatAdvice.profile
  // of a one-way ANOVA's groups; the app passes none for any other test; plan §3.4, T3.4, M4):
  //  (i) one-way ANOVA assuming equal SDs (all, control, custom), unequal n and a variance ratio
  //      above 1.5 (Blanca et al. 2018): every pooled-SD method that was Recommended or Also
  //      acceptable becomes Use with care, pointing to Welch's ANOVA. An unequal-SD method in the
  //      list (only a saved analysis keeps one) becomes Recommended: Dunnett T3 below 50 per
  //      group, Games-Howell from 50.
  //  (ii) Games-Howell is at most Use with care below GAMES_HOWELL_MIN_N per group.
  //  (iii) Welch's ANOVA, every pair (all-unequal): from 50 per group Games-Howell is Recommended
  //      and Dunnett T3 Also acceptable.
  // Rule (i) applies to one-way ANOVA: opts.kind 'anova' (the dialog passes it), or a list that holds
  // an unequal-SD method (callers before M4); repeated-measures ANOVA shares the contexts and keeps
  // its published roles. Any other context, or no profile: the published roles (methodRole).
  const GAMES_HOWELL_MIN_N = 15, GAMES_HOWELL_FROM_N = 50;
  const UNEQUAL_SD_METHODS = ['games-howell', 'tamhane-t2', 'dunnett-t3'];
  const UNEQUAL_CONTEXTS = ['all-unequal', 'control-unequal', 'custom-unequal'];
  const ratioWords = (vr) => (Number.isFinite(vr) ? `a variance ratio of ${vr.toFixed(1)}` : 'a group with no spread');
  function methodRoles(context, offered, profile, opts = {}) {
    const oneWay = (opts || {}).kind === 'anova' || (offered || []).some((m) => UNEQUAL_SD_METHODS.includes(m));
    const out = {};
    (offered || []).forEach((m) => { const r = methodRole(context, m); if (r) out[m] = r; });
    if (!profile || !['all', 'control', 'custom'].concat(UNEQUAL_CONTEXTS).includes(context)) return out;
    const set = (m, tier, why, refs) => { if (out[m]) out[m] = { tier, why, refs: refs.slice() }; };
    const vr = profile.varianceRatio, nMin = profile.nMin;
    const gamesHowellFrom50 = () => {
      set('games-howell', 'recommended', 'For unequal SDs with unequal group sizes; GraphPad recommends Games-Howell from 50 per group.', ['graphpadUnequalSD', 'blanca2018']);
      set('dunnett-t3', 'acceptable', 'Valid for unequal SDs; from 50 per group GraphPad recommends Games-Howell.', ['graphpadUnequalSD']);
    };
    if (UNEQUAL_CONTEXTS.includes(context)) {
      if (context === 'all-unequal' && nMin >= GAMES_HOWELL_FROM_N && out['games-howell']) {
        set('games-howell', 'recommended', 'Without equal SDs, GraphPad recommends Games-Howell from 50 per group.', ['graphpadUnequalSD']);
        set('dunnett-t3', 'acceptable', 'Valid for unequal SDs; from 50 per group GraphPad recommends Games-Howell.', ['graphpadUnequalSD']);
      }
    }
    const unequal = oneWay && !UNEQUAL_CONTEXTS.includes(context) && profile.unequalN && vr != null && vr > UNEQUAL_SD_RATIO;
    const target = nMin >= GAMES_HOWELL_FROM_N && out['games-howell'] ? 'games-howell' : out['dunnett-t3'] ? 'dunnett-t3' : null;
    if (unequal) {
      Object.keys(out).forEach((m) => {
        if (!UNEQUAL_SD_METHODS.includes(m) && (out[m].tier === 'recommended' || out[m].tier === 'acceptable')) {
          set(m, 'care', `With unequal group sizes and ${ratioWords(vr)}, methods that pool the SDs can mislead; choose “Don’t assume equal SDs” above.`, ['blanca2018']);
        }
      });
    }
    if (unequal && target) {
      if (target === 'games-howell') {
        gamesHowellFrom50();
      } else {
        set('dunnett-t3', 'recommended', 'For unequal SDs with unequal group sizes; GraphPad recommends Dunnett T3 below 50 per group.', ['graphpadUnequalSD', 'blanca2018']);
      }
    }
    if (out['games-howell'] && nMin < GAMES_HOWELL_MIN_N && (out['games-howell'].tier === 'recommended' || out['games-howell'].tier === 'acceptable')) {
      set('games-howell', 'care', 'Can be too liberal with fewer than 15 per group; Dunnett T3 is preferred.', ['immunohorizons2025', 'graphpadUnequalSD']);
    }
    return out;
  }
  // The one-way ANOVA's Standard deviations choice (project version 26): { equal, welch }, each
  // { tier, why, refs } (plan §3.5, "Pooled or Welch's ANOVA?"). Assuming equal SDs stays the
  // default whatever these say; the dialog only labels the options.
  function sdChoiceRoles(profile) {
    const vr = profile ? profile.varianceRatio : null;
    if (profile && profile.unequalN && vr != null && vr > UNEQUAL_SD_RATIO) {
      const ratio = ratioWords(vr);
      return {
        equal: { tier: 'care', why: `With unequal group sizes and ${ratio}, an ANOVA that pools the SDs can mislead.`, refs: ['blanca2018'] },
        welch: { tier: 'recommended', why: `Does not assume equal SDs, which matters here: group sizes are unequal, with ${ratio}.`, refs: ['blanca2018', 'delacre2019'] },
      };
    }
    return {
      equal: { tier: 'recommended', why: 'Prism’s default; with very small groups Welch’s ANOVA loses power.', refs: ['graphpadMC', 'dewinter2013'] },
      welch: { tier: 'acceptable', why: 'Does not assume equal SDs; some statisticians prefer it as the default.', refs: ['delacre2019'] },
    };
  }

  // ---------- The data check (the "Your data" panel): profile, floor, checks ----------
  // Nothing here reads a P value, a statistic or a result of the comparison being chosen: the
  // findings come from the group sizes, spreads and kinds of values, and from the smallest P each
  // route could give on completely separated data. The engines are resolved when a function is
  // called, never at load: the page's globals (StatTests, StatCore, StatNorm), else require.
  const tests = () => (typeof StatTests !== 'undefined' ? StatTests : require('./stats-tests.js'));
  const core = () => (typeof StatCore !== 'undefined' ? StatCore : require('./stats-core.js'));
  const norm = () => (typeof StatNorm !== 'undefined' ? StatNorm : require('./stats-normality.js'));

  // Below SMALL_N per group the data cannot show their shape (the user's cutoff, 2026-12-11);
  // from SMALL_N to LIMITED_N - 1 the AHA route with its limitation sentence. A variance ratio
  // above UNEQUAL_SD_RATIO with unequal n is where Blanca et al. (2018) found ANOVA unreliable.
  // ORDINAL_TIE_SHARE (overturnable default): whole numbers with at least half of the values
  // repeating another value look like scores, so the panel asks.
  const SMALL_N = 6, LIMITED_N = 10, UNEQUAL_SD_RATIO = 1.5, ORDINAL_TIE_SHARE = 0.5, ALPHA = 0.05;
  const PAIRED_KINDS = ['paired-t', 'wilcoxon', 'perm-paired', 'rm-anova', 'friedman'];
  const MULTI_FLOOR_KINDS = ['kruskal', 'friedman', 'perm-anova'];

  // The upper-tail chi-square quantile: x with P(X > x) = upper (bisection on the engine's tail).
  function chiSquareUpperQuantile(upper, df) {
    const C = core();
    let lo = 0, hi = Math.max(1, df);
    while (C.chiSquareP(hi, df) > upper) hi *= 2;
    for (let i = 0; i < 200 && hi - lo > 1e-15 * hi; i++) {
      const mid = (lo + hi) / 2;
      if (C.chiSquareP(mid, df) > upper) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  // groups: [{ name, values }] as the analysis reads them. Values are read as the engine's group
  // readers read them (T.clean: blanks and text left out), and non-finite numbers are left out too.
  function profile(groups, { sampleIds } = {}) {
    const T = tests();
    const list = groups || [];
    const data = list.map((g) => T.clean(Array.isArray(g) ? g : (g && g.values) || []).filter(Number.isFinite));
    const names = list.map((g, i) => (g && g.name != null ? String(g.name) : 'Group ' + (i + 1)));
    const k = data.length, ns = data.map((v) => v.length), all = [].concat(...data), nTotal = all.length;
    const nMin = k ? Math.min(...ns) : 0, nMax = k ? Math.max(...ns) : 0;
    // A group whose values are all equal has an SD of exactly 0 (a mean that does not divide
    // evenly would otherwise leave a rounding residue).
    const constant = data.map((v) => v.length >= 2 && v.every((x) => x === v[0]));
    const sds = data.map((v, i) => (v.length < 2 ? null : constant[i] ? 0 : T.sd(v)));
    const sdCI = sds.map((s, i) => {
      if (s == null) return null;
      const df = ns[i] - 1;
      return [s * Math.sqrt(df / chiSquareUpperQuantile(0.025, df)), s * Math.sqrt(df / chiSquareUpperQuantile(0.975, df))];
    });
    const vars = sds.filter((s) => s != null).map((s) => s * s);
    let varianceRatio = null;
    if (vars.length >= 2) {
      const hi = Math.max(...vars), lo = Math.min(...vars);
      varianceRatio = hi === 0 ? null : lo === 0 ? Infinity : hi / lo;
    }
    const constantGroups = data.map((v, i) => (constant[i] ? { index: i, name: names[i], value: v[0] } : null)).filter(Boolean);
    const counts = new Map();
    all.forEach((x) => counts.set(x, (counts.get(x) || 0) + 1));
    const tied = all.filter((x) => counts.get(x) > 1).length;
    const ids = new Map();
    (sampleIds || []).flat(Infinity).forEach((id) => {
      const s = id == null ? '' : String(id).trim();
      if (s) ids.set(s, (ids.get(s) || 0) + 1);
    });
    // Residuals as the result sheets' normality line builds them: deviations from each group's
    // mean, groups of two or more values, Shapiro-Wilk once there are at least 8.
    let residualNormality = null;
    if (nTotal >= 8) {
      const res = [];
      data.forEach((v) => { if (v.length >= 2) { const m = T.mean(v); v.forEach((x) => res.push(x - m)); } });
      if (res.length >= 8) {
        const sw = norm().shapiroWilk(res);
        if (!sw.error && Number.isFinite(sw.p)) residualNormality = { n: res.length, p: sw.p };
      }
    }
    return {
      k, ns, nMin, nMax, nTotal, unequalN: nMax > nMin,
      sds, sdCI, varianceRatio,
      constantGroups, constantValue: constantGroups.length ? constantGroups[0].value : null,
      allPositive: nTotal > 0 && all.every((x) => x > 0),
      integerOnly: nTotal > 0 && all.every(Number.isInteger),
      tieShare: nTotal ? tied / nTotal : 0,
      duplicateSampleIds: [...ids.values()].filter((c) => c > 1).length,
      residualNormality,
    };
  }

  // ---- smallest reachable P (floors) ----
  // Completely separated groups give the smallest P a rank or permutation test can return. The
  // closed forms equal the engine on separated data (tests/stat-advice.check.js, n1, n2 = 2..8);
  // past the engine's exact limits the engine itself is run on separated data, because there it
  // uses an approximation or a fixed-seed Monte Carlo count that a formula cannot reproduce.
  const seq = (n, start) => Array.from({ length: n }, (_, i) => start + i);
  function binom(n, k) { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; }
  // Mann-Whitney, exact two-sided: 2 / C(n1 + n2, n1) while n1·n2 ≤ 40000 (T.mannWhitney's exact limit).
  function mwRaw(a, b) {
    if (!(a >= 1 && b >= 1)) return null;
    if (a * b <= 40000) return { p: Math.min(1, 2 / binom(a + b, a)), engine: false };
    return { p: tests().mannWhitney(seq(a, 1), seq(b, a + 1)).p, engine: true };
  }
  // MinaStat's Welch permutation test counts |t|: with n1 = n2 both extreme arrangements count,
  // 2 / C(N, n1); otherwise only one, 1 / C(N, n1). Exact while C(N, n1) ≤ T.PERM_EXACT_MAX.
  function permRaw(a, b) {
    if (!(a >= 2 && b >= 2)) return null;
    const T = tests(), c = binom(a + b, a);
    if (c <= T.PERM_EXACT_MAX) return { p: Math.min(1, (a === b ? 2 : 1) / c), engine: false };
    return { p: T.permWelchT(seq(a, 1), seq(b, a + 1)).p, engine: true };
  }
  // n differences of one sign: Wilcoxon signed-rank (exact up to 200 pairs) and the paired
  // permutation test (exact while 2^n ≤ T.PERM_EXACT_MAX) both give 2 / 2^n.
  function signRaw(n, test) {
    const T = tests();
    if (test === 'perm' ? !(n >= 2) : !(n >= 1)) return null;
    const exact = test === 'perm' ? 2 ** n <= T.PERM_EXACT_MAX : n <= 200;
    if (exact) return { p: Math.min(1, 2 / 2 ** n), engine: false };
    const a = seq(n, 1), b = a.map((v, i) => v + 10 + i);
    return { p: (test === 'perm' ? T.permPaired(a, b) : T.wilcoxonSignedRank(a, b)).p, engine: true };
  }
  // Dunn's test after Kruskal-Wallis, the pair's groups at the two ends of the ranking and the
  // other groups between them. T.dunnPosthoc reads only the mean ranks, the sizes and the tie term
  // of T.kruskalWallis's result; they are built here from T.rankData on the same pseudo-data,
  // because kruskalWallis also computes its exact P, which takes 60 ms or more on unequal groups.
  // The check compares this with T.dunnPosthoc(T.kruskalWallis(pseudo-data)).
  function dunnRaw(ns, i, j) {
    const T = tests(), k = ns.length;
    const order = [i].concat(ns.map((_, g) => g).filter((g) => g !== i && g !== j), [j]);
    const values = new Array(k);
    let next = 1;
    order.forEach((g) => { values[g] = seq(ns[g], next); next += ns[g]; });
    const all = [].concat(...values), { ranks, tieCounts } = T.rankData(all);
    let at = 0;
    const meanRanks = ns.map((n) => { let s = 0; for (let q = 0; q < n; q++) s += ranks[at++]; return s / n; });
    const tieTerm = tieCounts.reduce((s, t) => s + t * t * t - t, 0);
    const kw = { _ns: ns.slice(), _names: ns.map((_, g) => 'G' + g), _N: all.length, meanRanks, _tieTerm: tieTerm };
    return { p: T.dunnPosthoc(kw, 'none', { pairs: [[i, j]] }).comparisons[0].pRaw, engine: true };
  }
  // Dunn's test after Friedman: rank sums of ranks within each row (T.friedmanDunn), column i
  // lowest and column j highest in every one of the n rows.
  function friedmanDunnRaw(n, k, i, j) {
    const T = tests();
    if (!(n >= 2 && k >= 3)) return null;
    const order = [i].concat(seq(k, 0).filter((g) => g !== i && g !== j), [j]);
    const rankSums = new Array(k).fill(0);
    for (let r = 0; r < n; r++) {
      const row = new Array(k);
      order.forEach((g, pos) => { row[g] = pos + 1; });
      T.rankData(row).ranks.forEach((v, g) => { rankSums[g] += v; });
    }
    const fr = { k, n, names: seq(k, 0).map((g) => 'G' + g), rankSums };
    return { p: T.friedmanDunn(fr, 'none', { pairs: [[i, j]] }).comparisons[0].pRaw, engine: true };
  }
  // The comparisons the engine makes for a family (T._internal.comparisonFamily, as the analysis
  // calls it): chosen pairs, each group vs the control, or every pair. Chosen pairs left empty
  // compute every pair, as the engine does. null: a family that names a group the data lack.
  function familyPairs(k, family, pairs, control) {
    if (family === 'none' || family === 'trend') return [];
    const ok = (x) => Number.isInteger(x) && x >= 0 && x < k;
    if (family === 'custom' && Array.isArray(pairs) && pairs.length) {
      if (!pairs.every((pr) => Array.isArray(pr) && ok(+pr[0]) && ok(+pr[1]) && +pr[0] !== +pr[1])) return null;
      return pairs.map((pr) => [+pr[0], +pr[1]]);
    }
    if (family === 'control') {
      const c = control != null ? +control : 0;
      if (!ok(c)) return null;
      return seq(k, 0).filter((i) => i !== c).map((i) => [i, c]);
    }
    const out = [];
    for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) out.push([i, j]);
    return out;
  }
  // ---- Multiple t tests: one two-group test per row, one correction over the rows tested ----
  // The row tests with a smallest reachable P, as T.multipleTests names them, each with the
  // two-group floor of the same test. Sizes the engine cannot test (T.multipleTests: Mann-Whitney
  // needs a value in each group, Wilcoxon a pair, the permutation tests two values or pairs)
  // give null, and such a row leaves the family as it does in the analysis.
  const ROW_FLOORS = {
    mannwhitney: (a, b) => mwRaw(a, b),
    wilcoxon: (a, b) => signRaw(Math.min(a, b), 'wilcoxon'),
    'perm-welch': (a, b) => permRaw(a, b),
    'perm-paired': (a, b) => signRaw(Math.min(a, b), 'perm'),
  };
  const MATCHED_ROW_TESTS = ['paired', 'wilcoxon', 'perm-paired'];
  // maxRows is searched up to the rows tested or MAX_ROWS_SEARCH, whichever is larger.
  const MAX_ROWS_SEARCH = 100;
  function rowsFloor(rows, method, test) {
    const T = tests(), raw = ROW_FLOORS[test];
    if (!raw || !Array.isArray(rows)) return null;
    const raws = rows.map((r) => (Array.isArray(r) ? raw(+r[0], +r[1]) : null)).filter(Boolean);
    if (!raws.length) return null;
    const m = method == null ? 'holm-sidak' : method;
    const adjMin = (ps) => Math.min(...T.adjustP(ps, m, 'holm-sidak'));
    const smallest = adjMin(raws.map((r) => r.p));
    // The most rows at which a row could still reach P < 0.05: a family of that many rows, each
    // at the best row's floor, through the engine's correction. Reachability only falls as rows
    // are added (checked for every correction in the Node check), so a binary search finds it.
    const best = Math.min(...raws.map((r) => r.p)), limit = Math.max(raws.length, MAX_ROWS_SEARCH);
    const can = (count) => adjMin(Array(count).fill(best)) < ALPHA;
    let maxRows = 0;
    if (can(1)) {
      let lo = 1, hi = limit;
      if (can(hi)) lo = hi;
      else while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (can(mid)) lo = mid; else hi = mid; }
      maxRows = lo;
    }
    return { rawFloor: best, smallestAdjusted: smallest, comparisons: raws.length, reachable: smallest < ALPHA,
      how: raws.some((r) => r.engine) ? 'engine' : 'closed form', maxRows, maxRowsCapped: maxRows === limit && can(limit) };
  }
  // ---- Scheirer-Ray-Hare: the smallest P each effect can give at these cell sizes ----
  // Each effect's P is T.scheirerRayHare's on pseudo-data (ranks 1..N, no ties) arranged to make
  // that effect's H as large as possible. The arrangements fill cells with consecutive ranks in
  // a chosen order. Where they are the maximum:
  //  - balanced designs (every cell n): the effects are orthogonal, so a factor's sum of squares
  //    depends only on which ranks fall in each of its levels; with equal level sizes, contiguous
  //    blocks maximize it (exchange argument). Rows: rows in turn; columns: columns in turn;
  //    the 2 × 2 interaction depends only on the ranks on each diagonal (the crossed arrangement
  //    is among the 24 cell orders tried).
  //  - 2 × 2 designs with 1 to SRH_VERIFIED_MAX per cell: the best of every row order with every
  //    column order inside each row (rows; transposed for columns) and of all 24 cell orders
  //    (interaction) equals the maximum over every arrangement of the ranks (exhaustive check,
  //    tests/stat-advice.check.js and the m2c record).
  // Anything else (unequal cells outside that range, the interaction beyond 2 × 2, empty cells):
  // the effect is { smallest: null, how: 'not computed' }. The interaction is left out when the
  // engine fits none (one value per cell).
  const SRH_VERIFIED_MAX = 3;
  const permutationsOf = (arr) => (arr.length <= 1 ? [arr.slice()] : arr.flatMap((x, i) => permutationsOf(arr.slice(0, i).concat(arr.slice(i + 1))).map((p) => [x].concat(p))));
  function fillCells(sizes, order) {
    const out = sizes.map((row) => row.map(() => []));
    let r = 1;
    order.forEach(([i, j]) => { for (let q = 0; q < sizes[i][j]; q++) out[i][j].push(r++); });
    return out;
  }
  // Orders that fill whole levels of one factor in turn: every order of the levels, and every
  // order of the other factor's cells inside each level (one order each when `all` is false).
  function levelOrders(a, b, byRows, all) {
    const outer = seq(byRows ? a : b, 0), inner = seq(byRows ? b : a, 0);
    const outerOrders = all ? permutationsOf(outer) : [outer], innerOrders = all ? permutationsOf(inner) : [inner];
    const result = [];
    for (const oo of outerOrders) {
      let out = [[]];
      for (const level of oo) out = out.flatMap((prefix) => innerOrders.map((io) => prefix.concat(io.map((x) => (byRows ? [level, x] : [x, level])))));
      result.push(...out);
    }
    return result;
  }
  function srhFloor(cells) {
    const T = tests();
    if (!Array.isArray(cells) || cells.length < 2 || !Array.isArray(cells[0])) return null;
    const a = cells.length, b = cells[0].length;
    if (b < 2 || !cells.every((row) => Array.isArray(row) && row.length === b && row.every((n) => Number.isInteger(+n) && +n >= 0))) return null;
    const sizes = cells.map((row) => row.map(Number)), flat = [].concat(...sizes), N = flat.reduce((s, n) => s + n, 0);
    if (N < a + b) return null;
    const filled = flat.every((n) => n >= 1), balanced = filled && flat.every((n) => n === flat[0]);
    const verified = a === 2 && b === 2 && flat.every((n) => n >= 1 && n <= SRH_VERIFIED_MAX);
    const interaction = filled && N > a * b;
    const cellOrders = permutationsOf([].concat(...seq(a, 0).map((i) => seq(b, 0).map((j) => [i, j]))));
    const plan = [
      ['rows', 0, balanced || verified ? levelOrders(a, b, true, verified && !balanced) : null],
      ['columns', 1, balanced || verified ? levelOrders(a, b, false, verified && !balanced) : null],
    ];
    if (interaction) plan.push(['interaction', 2, a === 2 && b === 2 && (balanced || verified) ? cellOrders : null]);
    const effects = plan.map(([effect, e, orders]) => {
      if (!orders) return { effect, smallest: null, how: 'not computed' };
      let p = Infinity;
      for (const order of orders) {
        const r = T.scheirerRayHare(fillCells(sizes, order));
        if (!r.error && r.effects[e] && r.effects[e].p < p) p = r.effects[e].p;
      }
      return Number.isFinite(p) ? { effect, smallest: p, how: 'engine' } : { effect, smallest: null, how: 'not computed' };
    });
    const known = effects.filter((x) => x.smallest != null).map((x) => x.smallest);
    const smallest = known.length ? Math.min(...known) : null;
    return { effects, smallestAdjusted: smallest, comparisons: 0, reachable: smallest != null && smallest < ALPHA, how: 'engine' };
  }
  function computeFloor(kind, ns, family, pairs, control, method, pairtest, rows, cells) {
    const T = tests();
    const single = (r) => (r ? { rawFloor: r.p, smallestAdjusted: r.p, comparisons: 1, reachable: r.p < ALPHA, how: r.engine ? 'engine' : 'closed form' } : null);
    if (kind === 'mannwhitney') return ns.length >= 2 ? single(mwRaw(ns[0], ns[1])) : null;
    if (kind === 'perm-t') return ns.length >= 2 ? single(permRaw(ns[0], ns[1])) : null;
    if (kind === 'wilcoxon') return ns.length ? single(signRaw(Math.min(...ns), 'wilcoxon')) : null;
    if (kind === 'perm-paired') return ns.length ? single(signRaw(Math.min(...ns), 'perm')) : null;
    if (kind === 'multi-t') return rowsFloor(rows, method, pairtest);
    if (kind === 'srh') return srhFloor(cells);
    if (!MULTI_FLOOR_KINDS.includes(kind)) return null;
    const k = ns.length;
    if (k < (kind === 'friedman' ? 3 : 2)) return null;
    // Friedman analyzes the rows complete in every column: the smallest count stands for them.
    const nRows = Math.min(...ns);
    const list = familyPairs(k, family == null ? 'all' : family, pairs, control);
    // No comparisons (none, trend): the omnibus floor is not computed (see the record), so null.
    if (!list || !list.length) return null;
    const raws = list.map(([i, j]) => {
      if (kind === 'kruskal') return pairtest === 'mannwhitney' ? mwRaw(ns[i], ns[j]) : ns[i] >= 1 && ns[j] >= 1 ? dunnRaw(ns, i, j) : null;
      if (kind === 'friedman') return pairtest === 'wilcoxon' ? signRaw(nRows, 'wilcoxon') : friedmanDunnRaw(nRows, k, i, j);
      return permRaw(ns[i], ns[j]);
    }).filter(Boolean); // a pair the engine cannot test leaves the family, as in the analysis
    if (!raws.length) return null;
    // The engine's own correction on the floors of the comparisons in the family; unknown
    // methods fall back to Holm-Šídák, as in the analysis. Every comparison at its own floor at
    // once may not happen in one data set (BH and BY depend on the other P values), so this is a
    // lower bound: "smallest possible P" holds, a value at or above it may not be reachable.
    const adj = T.adjustP(raws.map((r) => r.p), method == null ? 'holm-sidak' : method, 'holm-sidak');
    const smallest = Math.min(...adj);
    return { rawFloor: Math.min(...raws.map((r) => r.p)), smallestAdjusted: smallest, comparisons: raws.length, reachable: smallest < ALPHA, how: raws.some((r) => r.engine) ? 'engine' : 'closed form' };
  }
  const floorCache = new Map();
  // { kind, ns, family, pairs, control, method, pairtest } take the Analyze dialog's own values.
  // Returns { rawFloor, smallestAdjusted, comparisons, reachable, how } or null.
  // Multiple t tests: { kind: 'multi-t', pairtest: <row test>, method: <correction>, rows: [[n1, n2], ...] }.
  // Scheirer-Ray-Hare: { kind: 'srh', cells: [[n11, n12, ...], [n21, ...]] } (values per cell).
  function floor({ kind, ns, family, pairs, control, method, pairtest, rows, cells } = {}) {
    const sizes = (ns || []).map(Number);
    const key = [kind, sizes.join(','), family, JSON.stringify(pairs || null), control, method, pairtest, JSON.stringify(rows || null), JSON.stringify(cells || null)].join('|');
    if (!floorCache.has(key)) {
      floorCache.set(key, computeFloor(kind, sizes, family, pairs, control, method, pairtest, rows, cells));
      if (floorCache.size > 500) floorCache.delete(floorCache.keys().next().value);
    }
    const out = floorCache.get(key);
    if (!out) return null;
    const copy = Object.assign({}, out);
    if (out.effects) copy.effects = out.effects.map((e) => Object.assign({}, e));
    return copy;
  }
  function clearFloorCache() { floorCache.clear(); }

  // ---- findings ----
  // P values as the mockup prints them.
  const fmtP = (p) => (p < 0.0001 ? '< 0.0001' : p < 0.01 ? p.toFixed(4) : p.toFixed(3));
  const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const numberWord = (m) => NUMBER_WORDS[m] || String(m);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const METHOD_WORDS = {
    'holm-sidak': 'Holm-Šídák', holm: 'Holm-Bonferroni', bonferroni: 'Bonferroni', sidak: 'Šídák', none: 'no correction', lsd: 'no correction',
    'fdr-bh': 'FDR, Benjamini-Hochberg', 'fdr-bky': 'FDR, two-stage Benjamini-Krieger-Yekutieli', 'fdr-by': 'FDR, Benjamini-Yekutieli',
  };
  function routeName(kind, pairtest, k) {
    if (kind === 'kruskal') return pairtest === 'mannwhitney' ? 'Kruskal-Wallis with a Mann-Whitney test for each pair' : 'Kruskal-Wallis with Dunn’s test';
    if (kind === 'friedman') return pairtest === 'wilcoxon' ? 'Friedman with a Wilcoxon matched-pairs test for each pair' : 'Friedman with Dunn’s test';
    if (kind === 'perm-anova') return 'Permutation ANOVA with a permutation test for each pair';
    if (kind === 'mannwhitney') return 'Mann-Whitney';
    if (kind === 'perm-t') return 'Permutation t test';
    if (kind === 'wilcoxon') return k === 1 ? 'Wilcoxon signed-rank test' : 'Wilcoxon matched-pairs test';
    if (kind === 'perm-paired') return 'Paired permutation test';
    return kind;
  }
  // The family and method a route uses: the dialog's own when that route offers them, else its default.
  function routeFamily(kind, family) {
    const fams = COMPARISON_FAMILIES[kind] || [];
    return fams.includes(family) && family !== 'none' && family !== 'trend' ? family : 'all';
  }
  function routeMethod(kind, family, method) {
    const list = comparisonMethods(kind, family);
    return list.includes(method) ? method : list[0];
  }
  // The best floor of the rank and the permutation routes for this design (independent or
  // matched), each through its best comparison test. A route's verdict uses its best route.
  function bestRoutes(pr, spec) {
    const paired = PAIRED_KINDS.includes(spec.kind), ns = pr.ns;
    if (pr.k === 2) {
      return { rank: floor({ kind: paired ? 'wilcoxon' : 'mannwhitney', ns }), perm: floor({ kind: paired ? 'perm-paired' : 'perm-t', ns }) };
    }
    if (pr.k < 3) return { rank: null, perm: null };
    const rankKind = paired ? 'friedman' : 'kruskal', fam = routeFamily(rankKind, spec.family);
    const base = { ns, family: fam, pairs: spec.pairs, control: spec.control, method: routeMethod(rankKind, fam, spec.method) };
    const ranks = ['dunn', paired ? 'wilcoxon' : 'mannwhitney'].map((pt) => floor(Object.assign({ kind: rankKind, pairtest: pt }, base))).filter(Boolean);
    const rank = ranks.length ? ranks.reduce((a, b) => (b.smallestAdjusted < a.smallestAdjusted ? b : a)) : null;
    const pf = routeFamily('perm-anova', spec.family);
    const perm = paired ? null : floor({ kind: 'perm-anova', ns, family: pf, pairs: spec.pairs, control: spec.control, method: routeMethod('perm-anova', pf, spec.method) });
    return { rank, perm };
  }
  // The line about the chosen test's comparisons: can they reach P < 0.05 at these sizes?
  function floorFinding(pr, spec) {
    const { kind, pairs, control, method, pairtest } = spec;
    const T = tests();
    const f = floor({ kind, ns: pr.ns, family: spec.family, pairs, control, method, pairtest });
    if (!f) return null;
    const multi = MULTI_FLOOR_KINDS.includes(kind);
    const chosen = spec.family === 'custom' && Array.isArray(pairs) && pairs.length;
    const fam = chosen ? 'custom' : spec.family === 'control' ? 'control' : 'all';
    const famWord = fam === 'custom' ? `${numberWord(f.comparisons)} chosen pair${f.comparisons === 1 ? '' : 's'}` : fam === 'control' ? 'each vs a control' : 'every pair';
    const m = T._internal.ADJUSTMENTS.includes(method) ? method : 'holm-sidak';
    const what = routeName(kind, pairtest, pr.k) + (multi ? `, ${famWord} (${f.comparisons} comparison${f.comparisons === 1 ? '' : 's'}, ${METHOD_WORDS[m]})` : '');
    const refs = ['graphpadNPPower'];
    if (f.reachable) return { id: 'floor', level: 'info', lead: '', text: `${what}: the smallest possible P with these group sizes is ${fmtP(f.smallestAdjusted)}, so P < 0.05 can be reached.`, refs };
    let alt = '';
    const perPair = (kind === 'kruskal' && pairtest === 'mannwhitney') || (kind === 'friedman' && pairtest === 'wilcoxon');
    if (perPair) {
      const d = floor({ kind, ns: pr.ns, family: spec.family, pairs, control, method, pairtest: 'dunn' });
      if (d && d.reachable) alt += ` Dunn’s test can (${fmtP(d.smallestAdjusted)}).`;
    }
    if (multi && fam !== 'custom' && f.comparisons > 1) {
      // Fewer, planned comparisons: the pairs with the lowest floors, corrected as the dialog
      // corrects chosen pairs by default.
      const every = familyPairs(pr.k, 'all');
      const one = (pair) => floor({ kind, ns: pr.ns, family: 'custom', pairs: [pair], method: 'none', pairtest });
      const ranked = every.map((pair) => ({ pair, f: one(pair) })).filter((x) => x.f).sort((a, b) => a.f.rawFloor - b.f.rawFloor);
      const cm = routeMethod(kind, 'custom', null);
      for (let c = Math.min(f.comparisons - 1, ranked.length); c >= 1; c--) {
        const g = floor({ kind, ns: pr.ns, family: 'custom', pairs: ranked.slice(0, c).map((x) => x.pair), method: cm, pairtest });
        if (g && g.reachable) { alt += ` ${cap(numberWord(c))} chosen pair${c === 1 ? '' : 's'} can (${fmtP(g.smallestAdjusted)}).`; break; }
      }
    }
    if (kind === 'mannwhitney') {
      const p = floor({ kind: 'perm-t', ns: pr.ns });
      if (p && p.reachable) alt += ` A permutation t test can (${fmtP(p.smallestAdjusted)}).`;
    }
    return { id: 'floor', level: 'cannot', lead: 'Cannot reach P < 0.05 here:', text: ` ${what}. Smallest possible P ${fmtP(f.smallestAdjusted)}, however large the difference.${alt}`, refs };
  }
  // profile: StatAdvice.profile(...). spec: the dialog's choices { kind, family, pairs, control,
  // method, pairtest, grouped }. answers: the panel's two questions (defaults until M3 asks them).
  // Returns [{ id, level: 'info' | 'care' | 'cannot', lead, text, refs }]; lead + text is the line.
  // The small-sample finding (below SMALL_N) or the limitation note (SMALL_N to LIMITED_N - 1).
  // `what(n)` names the count: '4 values per group', '4 values per cell', '4 pairs per row' ….
  // logOption: the test has a Distribution: Lognormal choice, which the log-normal answer points to: what it runs on
  // the logarithms ('t test' for the unpaired t test, 'ANOVA' for One-way ANOVA), or '' for a test without one.
  function sampleSizeFinding(nMin, what, a, grouped, midText, logOption) {
    if (nMin < SMALL_N) {
      let text = `With ${what(nMin)} the data cannot show whether they are normally distributed. The AHA journals ask for outside evidence of normality before a t test or ANOVA; without it, a test that does not assume normality.`;
      if (a.normalEvidence === 'normal') text += ' With your outside evidence of normality, a t test or ANOVA can be used; the report adds the AHA limitation sentence.';
      else if (a.normalEvidence === 'lognormal') text += logOption ? ` For values known to be log-normal, analyse the logarithms: choose Distribution: Lognormal below, which runs the ${logOption} on the logarithms.`
        : ' For values known to be log-normal, analyse the logarithms: make a table of them with Log transform (right-click the table in the sidebar, or the Data menu), and run the t test or ANOVA on that table.';
      else if (grouped) text += ' For two factors, MinaStat’s rank-based test (Scheirer-Ray-Hare) does not assume normality but can miss effects when the other factor also has an effect; for two-way ANOVA, give outside evidence of normality in the paper.';
      return { id: 'small-n', level: 'care', lead: '', text, refs: ['aha2023', 'graphpadNoAutomate'] };
    }
    if (nMin < LIMITED_N) {
      const range = nMin === LIMITED_N - 1 ? String(nMin) : `${nMin}–${LIMITED_N - 1}`;
      return { id: 'mid-n', level: 'info', lead: '', text: midText(range), refs: ['aha2023'] };
    }
    return null;
  }
  // Multiple t tests. items: [{ label, aName, bName, a, b }] as js/app.js hands them to
  // T.multipleTests (blanks kept in place); test: the row test. Per row: the values the engine
  // tests (complete pairs for the matched tests) and whether it can test them, by the same
  // conditions as T.multipleTests (read from the values only; no test is run).
  function rowsProfile(items, test) {
    const T = tests(), matched = MATCHED_ROW_TESTS.includes(test);
    const present = (v) => v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
    const rows = (items || []).map((item, idx) => {
      let x = T.clean(item.a || []), y = T.clean(item.b || []);
      if (matched) {
        const n = Math.min((item.a || []).length, (item.b || []).length), px = [], py = [];
        for (let i = 0; i < n; i++) if (present(item.a[i]) && present(item.b[i])) { px.push(Number(item.a[i])); py.push(Number(item.b[i])); }
        x = px; y = py;
      }
      const pr = profile([{ name: item.aName != null ? item.aName : 'A', values: x }, { name: item.bName != null ? item.bName : 'B', values: y }]);
      const n1 = x.length, n2 = y.length, d = matched ? x.map((v, i) => v - y[i]) : [];
      const sd0 = (v) => v.length < 2 || v.every((u) => u === v[0]);
      let testable;
      if (test === 'welch' || test === 'student') testable = n1 >= 2 && n2 >= 2 && !(sd0(x) && sd0(y));
      else if (test === 'paired') testable = n1 >= 2 && !d.every((u) => u === d[0]);
      // All values tied, or every difference zero, still gives P = 1 in the rank tests (tested).
      else if (test === 'mannwhitney') testable = n1 >= 1 && n2 >= 1;
      else if (test === 'wilcoxon') testable = n1 >= 1;
      else if (test === 'perm-welch') testable = n1 >= 2 && n2 >= 2;
      else if (test === 'perm-paired') testable = n1 >= 2;
      else testable = false;
      return {
        label: item.label != null ? String(item.label) : 'Row ' + (idx + 1), n1, n2, pairs: matched ? n1 : null, testable,
        constantGroups: pr.constantGroups.map((g) => g.name), varianceRatio: pr.varianceRatio, unequalN: pr.unequalN,
      };
    });
    const tested = rows.filter((r) => r.testable), counted = tested.length ? tested : rows;
    const sizes = [].concat(...counted.map((r) => (matched ? [r.n1] : [r.n1, r.n2])));
    return {
      test, matched, rows, tested: tested.length,
      nMin: sizes.length ? Math.min(...sizes) : 0, nMax: sizes.length ? Math.max(...sizes) : 0,
      constantRows: rows.filter((r) => r.constantGroups.length).map((r) => r.label),
      unequalSdRows: rows.filter((r) => r.unequalN && r.varianceRatio != null && r.varianceRatio > UNEQUAL_SD_RATIO).map((r) => r.label),
      floorRows: tested.map((r) => [r.n1, r.n2]),
    };
  }
  const ROW_TEST_WORDS = {
    mannwhitney: 'Mann-Whitney test for each row', wilcoxon: 'Wilcoxon matched-pairs test for each row',
    'perm-welch': 'Permutation test (Welch’s t) for each row', 'perm-paired': 'Paired permutation test for each row',
  };
  const listWords = (xs) => (xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);
  // rp: StatAdvice.rowsProfile(items, test); spec: { kind: 'multi-t', pairtest: <row test>, method: <correction> }.
  // spec.per: what one test is about: 'row' (the default), 'column group' or 'comparison' (Compare, project version 27).
  function rowsChecks(rp, spec, a) {
    const out = [], test = spec.pairtest != null ? spec.pairtest : rp.test, matched = MATCHED_ROW_TESTS.includes(test);
    const u = spec.per || 'row', us = u + 's';
    if (rp.rows.length) {
      const f = sampleSizeFinding(rp.nMin, (n) => (matched ? `${n} pairs per ${u}` : `${n} values per group in a ${u}`), a, false,
        (range) => `With ${range} ${matched ? 'pairs per ' + u : 'values per group in a ' + u}, if you use a t test for each ${u}, the report adds the AHA limitation sentence.`);
      if (f) out.push(f);
    }
    if (test === 'student' && rp.unequalSdRows.length) {
      const c = rp.unequalSdRows.length;
      out.push({ id: 'unequal-sd', level: 'care', lead: '', text: `${c} ${c === 1 ? u + ' has' : us + ' have'} unequal n and a variance ratio above 1.5: ${listWords(rp.unequalSdRows)}. Student’s t test assumes equal SDs and can mislead there; Welch’s t test does not assume equal SDs.`, refs: ['delacre2017'] });
    }
    if (rp.constantRows.length) {
      const c = rp.constantRows.length;
      out.push({ id: 'constant-group', level: 'care', lead: '', text: `In ${c} ${c === 1 ? u : us} a group has no spread (all its values are equal): ${listWords(rp.constantRows)}. If those values were normalized to a control, test the other group against that value with a one-sample t test instead (in MinaStat today, on a table with that one column).`, refs: ['graphpadKB229'] });
    }
    const fl = ROW_TEST_WORDS[test] ? floor({ kind: 'multi-t', pairtest: test, method: spec.method, rows: rp.floorRows }) : null;
    if (fl) {
      const T = tests(), m = T._internal.ADJUSTMENTS.includes(spec.method) ? spec.method : 'holm-sidak';
      const what = `${ROW_TEST_WORDS[test].replace(/row$/, u)}, ${fl.comparisons} ${fl.comparisons === 1 ? u : us} tested (${METHOD_WORDS[m]})`;
      const refs = ['graphpadNPPower'];
      if (fl.reachable) out.push({ id: 'floor', level: 'info', lead: '', text: `${what}: the smallest possible P with these group sizes is ${fmtP(fl.smallestAdjusted)}, so P < 0.05 can be reached.`, refs });
      else {
        const most = fl.maxRows >= 1 ? ` With this correction at most ${fl.maxRows} ${fl.maxRows === 1 ? u : us} could reach it.` : '';
        out.push({ id: 'floor', level: 'cannot', lead: 'Cannot reach P < 0.05 here:', text: ` ${what}. Smallest possible P ${fmtP(fl.smallestAdjusted)}, however large the difference.${most} With outside evidence of normality, ${matched ? 'a paired t test' : 'Welch’s t test'} for each ${u} can.`, refs });
      }
    }
    return out;
  }
  // The Scheirer-Ray-Hare line: each effect's smallest possible P at these cell sizes.
  const SRH_EFFECT_WORDS = { rows: 'the row factor', columns: 'the column factor', interaction: 'the interaction' };
  function srhFinding(cells) {
    const fl = floor({ kind: 'srh', cells });
    if (!fl || fl.smallestAdjusted == null) return null;
    const parts = fl.effects.map((e) => `${SRH_EFFECT_WORDS[e.effect]} ${e.smallest == null ? 'not computed' : fmtP(e.smallest)}`).join(', ');
    const how = ' The test compares each effect’s H with a chi-square distribution.';
    const refs = ['graphpadNPPower'];
    if (fl.reachable) return { id: 'floor', level: 'info', lead: '', text: `Scheirer-Ray-Hare test at these cell sizes, smallest possible P: ${parts}.${how}`, refs };
    return { id: 'floor', level: 'cannot', lead: 'Cannot reach P < 0.05 here:', text: ` Scheirer-Ray-Hare test at these cell sizes, smallest possible P: ${parts}, however large the difference.${how}`, refs };
  }
  // profile: StatAdvice.profile(...) (StatAdvice.rowsProfile(...) for multi-t). spec: the
  // dialog's choices { kind, family, pairs, control, method, pairtest, grouped, cells }. answers:
  // the panel's two questions (defaults until M3 asks them).
  // Returns [{ id, level: 'info' | 'care' | 'cannot', lead, text, refs }]; lead + text is the line.
  function checks(pr, spec = {}, answers = {}) {
    const a = Object.assign({ normalEvidence: 'unsure', unit: 'one' }, answers || {});
    if (spec.kind === 'multi-t') return rowsChecks(pr, spec, a);
    const out = [], unit = spec.grouped ? 'cell' : 'group';
    const add = (id, level, lead, text, refs) => out.push({ id, level, lead, text, refs });
    const equalN = pr.ns.every((n) => n === pr.ns[0]);
    if (pr.k >= 1) {
      const f = sampleSizeFinding(pr.nMin, (n) => `${n} values per ${unit}`, a, spec.grouped,
        (range) => `With ${range} per ${unit} MinaStat checks the residuals for normality when you run; if you use a t test or ANOVA, the report adds the AHA limitation sentence.`,
        spec.kind === 'unpaired-t' ? 't test' : spec.kind === 'anova' ? 'ANOVA' : '');
      if (f) out.push(f);
    }
    if (!spec.grouped && pr.k >= 2 && pr.nMin < SMALL_N && a.normalEvidence === 'unsure') {
      const { rank, perm } = bestRoutes(pr, spec);
      const known = [rank, perm].filter(Boolean);
      if (known.length && known.every((f) => !f.reachable)) {
        const best = Math.min(...known.map((f) => f.smallestAdjusted));
        const paired = PAIRED_KINDS.includes(spec.kind);
        const param = pr.k === 2 ? (paired ? 'the paired t test' : 'Welch’s t test') : paired ? 'repeated-measures ANOVA' : 'one-way ANOVA';
        add('no-route', 'cannot', `No test that avoids assuming normality can reach P < 0.05 with ${pr.nMin} ${equalN ? 'per group' : 'in the smallest group'}`,
          `, however large the difference (smallest possible P ${fmtP(best)}). With outside evidence of normality, ${param} can; otherwise more samples are needed.`, ['graphpadNPPower', 'aha2023']);
      }
    }
    if (!spec.grouped && pr.k >= 3 && pr.unequalN && pr.varianceRatio != null && pr.varianceRatio > UNEQUAL_SD_RATIO) {
      const spread = Number.isFinite(pr.varianceRatio) ? `variance ratio ${pr.varianceRatio.toFixed(1)}` : 'one group has no spread';
      const t3 = spec.kind === 'anova' && spec.equalSD !== false ? ' Choose “Don’t assume equal SDs” (Welch’s ANOVA) under Standard deviations.' : '';
      add('unequal-sd', 'care', '', `Spreads differ (${spread}) and group sizes are unequal: an ANOVA that pools the SDs, and its comparisons, can mislead.${t3}`, ['blanca2018', 'graphpadUnequalSD']);
    }
    if (pr.constantGroups.length) {
      const [c, ...rest] = pr.constantGroups;
      const more = rest.length ? ` ${rest.map((g) => g.name).join(', ')} ${rest.length === 1 ? 'has' : 'have'} no spread either.` : '';
      add('constant-group', 'care', '', `${c.name} has no spread: every value is ${c.value}.${more} If the values were normalized to the control, test each other column against ${c.value} with a one-sample t test instead of comparing groups (in MinaStat today, on a table with that one column).`, ['graphpadKB229']);
    }
    const sameAnimal = 'Values from the same animal are not independent: average each animal’s values first, or use repeated measures or a mixed model.';
    if (pr.duplicateSampleIds > 0) {
      add('duplicate-ids', 'care', '', `${pr.duplicateSampleIds} sample ID${pr.duplicateSampleIds === 1 ? ' is' : 's are'} used more than once. ${sameAnimal}`, ['aha2023', 'sullivan2016']);
    }
    if (a.unit === 'several') add('same-unit', 'care', '', sameAnimal, ['aha2023', 'sullivan2016']);
    if (pr.integerOnly && pr.tieShare >= ORDINAL_TIE_SHARE && pr.constantGroups.length < pr.k) {
      add('ordinal', 'info', '', 'If these are scores on a scale (ratings, grades) rather than measured amounts, a rank test suits them: it does not treat the steps of the scale as equal.', ['graphpadWhenNP']);
    }
    if (!spec.grouped && pr.k >= 3) {
      add('family-size', 'info', '', `Every pair of ${pr.k} groups is ${pr.k * (pr.k - 1) / 2} comparisons; each vs a control is ${pr.k - 1}.`, ['midway2020', 'circres2020']);
    }
    if (!spec.grouped) { const f = floorFinding(pr, spec); if (f) out.push(f); }
    if (spec.kind === 'srh') {
      SRH_FINDINGS.forEach((f) => out.push(Object.assign({}, f, { refs: f.refs.slice() })));
      const f = spec.cells ? srhFinding(spec.cells) : null;
      if (f) out.push(f);
    }
    return out;
  }
  // What the Scheirer-Ray-Hare test does when other effects are present (the user's approved
  // sentences, decisions.md "The Scheirer–Ray–Hare card and panel"; srh-evidence.md sources).
  const SRH_FINDINGS = [
    { id: 'srh-power', level: 'care', lead: '', text: 'When the other factor also changes the values, this test becomes much less likely to detect an effect, including the interaction. Two-way ANOVA keeps its power.', refs: ['toothakerChang1980', 'luepsenPreprint', 'luepsen2018'] },
    { id: 'srh-interaction', level: 'care', lead: '', text: 'A non-significant interaction here is weak evidence that there is none: with main effects present, this test almost never reports an interaction.', refs: ['toothakerChang1980', 'mangiaficoSRH'] },
    { id: 'srh-logs', level: 'info', lead: '', text: 'For skewed values such as concentrations, two-way ANOVA on log values is the usual route. With equal group sizes, ANOVA tolerates moderate non-normality.', refs: ['graphpadFAQ2way', 'sullivan2016'] },
  ];

  // ---- the data-aware recommendation: a word on each test card (plan §3.2, T3.1) ----
  // design = { tableType: 'column' | 'grouped', kinds: [kinds the table offers], profile (of the
  // columns as independent groups, or of the cells), matchedRows (rows complete in every column, or
  // null), family, pairs, control, method (the dialog's comparison choices; defaults when absent),
  // matched (true | false from the guide's question; absent = unknown, the Analyze dialog) }.
  // Returns { star: kind | null, tiers: { [kind]: { tier, why, refs } } }; a kind without an entry
  // shows no word. Reads sizes, spreads, the residual normality check and floors, never a P value
  // or a statistic of the comparison, nor a group mean.
  const WHY = {
    parLarge: ['With 10 or more per group, the standard test for comparing means.', ['graphpadSmallSamples', 'aha2023']],
    parMid: ['The residual normality check shows no departure; with 6–9 per group the report adds the AHA limitation sentence.', ['aha2023']],
    parMidUnknown: ['The residual normality check cannot be computed here; with 6–9 per group the report adds the AHA limitation sentence.', ['aha2023']],
    parOutside: ['Your outside evidence supports normality; with fewer than 10 per group the report adds the AHA limitation sentence.', ['aha2023', 'dewinter2013']],
    parLog: ['On log values: make a table of the logarithms with Log transform (right-click the table in the sidebar), and analyse that table.', ['graphpadNoAutomate', 'graphpadWhenNP']],
    parLogT: ['On log values: choose Distribution: Lognormal in its options, which runs the t test on the logarithms.', ['graphpadNoAutomate', 'graphpadWhenNP']],
    parLogAnova: ['On log values: choose Distribution: Lognormal in its options, which runs the ANOVA on the logarithms.', ['graphpadNoAutomate', 'graphpadWhenNP']],
    parSmall: ['Needs outside evidence of normality at this group size.', ['aha2023', 'graphpadNoAutomate']],
    rankAcceptable: ['Compares ranks rather than means; less power when the values are normal.', ['graphpadWhenNP']],
    rankLog: ['Consider logs first: log-normal values are usually analysed on the log scale rather than with ranks.', ['graphpadNoAutomate']],
    rankRecommended: ['Does not assume normality, and can reach P < 0.05 at this size.', ['aha2023', 'graphpadNPPower']],
    rankDeparture: ['Does not assume normality, which the residual check calls into question, and can reach P < 0.05 at this size; consider logs first.', ['aha2023', 'graphpadNoAutomate']],
    permAcceptable: ['Compares means without assuming normality.', ['aha2023']],
    permRecommended: ['Compares means without assuming normality, and can reach P < 0.05 at this size.', ['aha2023', 'graphpadNPPower']],
    permDeparture: ['Compares means without assuming normality, which the residual check calls into question, and can reach P < 0.05 at this size; consider logs first.', ['aha2023', 'graphpadNoAutomate']],
    constantPar: ['A column with no spread breaks the equal-SD assumption.', ['graphpadKB229']],
    constantOther: ['Compares against a column that is constant by construction.', ['graphpadKB229']],
    sameAnimal: ['Treats values from the same animal as independent.', ['sullivan2016', 'aha2023']],
    twowayRecommended: ['Two crossed factors: two-way ANOVA with the interaction, as the AHA journals ask.', ['aha2023']],
    twowaySeveral: ['Treats values from the same animal as independent unless you choose repeated measures in the options.', ['sullivan2016', 'aha2023']],
    multiT: ['One comparison per row, corrected across rows.', []],
    multiTCols: ['One comparison per column group, corrected across column groups.', []],
    multiTBoth: ['One comparison per row and per column group, corrected across all of them.', []],
    srh: ['Misses effects when the other factor also has an effect; two-way ANOVA is preferred.', ['toothakerChang1980', 'luepsenPreprint', 'luepsen2018', 'graphpadFAQ2way']],
    oneSampleLog: ['For log-normal values, run it on a table of the logarithms (Log transform: right-click the table in the sidebar).', ['graphpadNoAutomate']],
    signedRankAcceptable: ['Compares the median rather than the mean; less power when the values are normal.', ['graphpadWhenNP']],
    ignoresMatching: ['Ignores that the rows are matched.', ['sullivan2016']],
  };
  const INDEPENDENT_KINDS = ['unpaired-t', 'mannwhitney', 'perm-t', 'anova', 'kruskal', 'perm-anova'];
  const cannotWhy = (p, where) => [`Smallest possible P ${fmtP(p)} ${where}, however large the difference.`, ['graphpadNPPower']];
  const departureWhy = (p) => [`The residual normality check shows a departure (P ${fmtP(p)}): consider analysing logs first.`, ['aha2023', 'graphpadNoAutomate']];
  // Which row of plan §3.2 applies: large (10+), log (log-normal answer, below 10), outside
  // (outside evidence, below 10), mid (6–9, no departure), departure (6–9, departure, Not sure),
  // small (below 6, Not sure).
  function sizeCase(pr, a) {
    if (pr.nMin >= LIMITED_N) return 'large';
    if (a.normalEvidence === 'lognormal') return 'log';
    if (a.normalEvidence === 'normal') return 'outside';
    if (pr.nMin >= SMALL_N) return pr.residualNormality && pr.residualNormality.p < ALPHA ? 'departure' : 'mid';
    return 'small';
  }
  function parametricWhy(c, pr) {
    if (c === 'large') return WHY.parLarge;
    if (c === 'outside') return WHY.parOutside;
    return pr.residualNormality ? WHY.parMid : WHY.parMidUnknown;
  }
  const WELCH_HINT = ' Spreads differ: choose “Don’t assume equal SDs” (Welch’s ANOVA) in its options.';
  function recommend(design = {}, answers = {}) {
    const a = Object.assign({ normalEvidence: 'unsure', unit: 'one' }, answers || {});
    const kinds = design.kinds || [], offers = (k) => kinds.includes(k);
    const tiers = {};
    let star = null;
    const set = (kind, tier, [why, refs]) => { if (offers(kind)) tiers[kind] = { tier, why, refs: refs.slice() }; };
    // Unequal n and a variance ratio above 1.5: one-way ANOVA's word points to Welch's ANOVA (M4).
    const welchHint = () => {
      const p0 = design.profile, t = tiers.anova;
      if (t && p0 && p0.unequalN && p0.varianceRatio != null && p0.varianceRatio > UNEQUAL_SD_RATIO) t.why += WELCH_HINT;
    };
    const done = () => { welchHint(); return { star: star && offers(star) ? star : null, tiers }; };
    if (design.tableType === 'grouped') {
      if (a.unit === 'several') set('twoway', 'care', WHY.twowaySeveral);
      else { set('twoway', 'recommended', WHY.twowayRecommended); star = 'twoway'; }
      // design.mtDirection: Multiple t tests' Compare choice, when the dialog or a result names one.
      set('multi-t', 'acceptable', design.mtDirection === 'rowsWithinCol' ? WHY.multiTCols : design.mtDirection === 'simpleBoth' ? WHY.multiTBoth : WHY.multiT);
      set('srh', 'care', WHY.srh);
      return done();
    }
    const pr0 = design.profile;
    if (design.tableType !== 'column' || !pr0 || !(pr0.k >= 1)) return done();
    // design.matched (the guide asks it; the Analyze dialog cannot see it and passes nothing):
    // true, the rows are the same subjects: the matched tests take the independent tests' rules with
    // the rows complete in every column as the group size; false: independent groups only.
    const matched = design.matched === true && pr0.k >= 2;
    const mRows = design.matchedRows != null && design.matchedRows >= 0 ? design.matchedRows : pr0.nMin;
    const pr = matched ? Object.assign({}, pr0, { ns: pr0.ns.map(() => mRows), nMin: mRows, nMax: mRows, unequalN: false }) : pr0;
    const c = sizeCase(pr, a), parOk = c === 'large' || c === 'mid' || c === 'outside';
    const choice = { family: design.family, pairs: design.pairs, control: design.control, method: design.method };
    const cannotIfFloor = (kind, f, tier, why, where = 'at these group sizes') => {
      if (!f) return;
      if (!f.reachable) set(kind, 'cannot', cannotWhy(f.smallestAdjusted, where));
      else if (tier) set(kind, tier, why);
    };
    if (pr.k === 1) {
      const fw = floor({ kind: 'wilcoxon', ns: [pr.nMin] });
      if (parOk) { set('onesample-t', 'recommended', parametricWhy(c, pr)); star = 'onesample-t'; }
      else set('onesample-t', 'care', c === 'log' ? WHY.oneSampleLog : c === 'departure' ? departureWhy(pr.residualNormality.p) : WHY.parSmall);
      if (fw && !fw.reachable) set('wilcoxon', 'cannot', cannotWhy(fw.smallestAdjusted, 'at this sample size'));
      else if (fw && (c === 'small' || c === 'departure')) { set('wilcoxon', 'recommended', c === 'departure' ? WHY.rankDeparture : WHY.rankRecommended); star = 'wilcoxon'; }
      else if (fw) set('wilcoxon', 'acceptable', WHY.signedRankAcceptable);
      return done();
    }
    const two = pr.k === 2;
    const par = matched ? (two ? 'paired-t' : 'rm-anova') : two ? 'unpaired-t' : 'anova';
    const rank = matched ? (two ? 'wilcoxon' : 'friedman') : two ? 'mannwhitney' : 'kruskal';
    const perm = matched ? (two ? 'perm-paired' : null) : two ? 'perm-t' : 'perm-anova'; // no matched permutation test of 3+ columns
    const { rank: fr, perm: fp } = bestRoutes(pr, Object.assign({ kind: par }, choice));
    if (parOk || c === 'log') {
      set(par, 'recommended', c === 'log' ? (par === 'unpaired-t' ? WHY.parLogT : par === 'anova' ? WHY.parLogAnova : WHY.parLog) : parametricWhy(c, pr));
      star = par;
      cannotIfFloor(rank, fr, c === 'log' ? 'care' : 'acceptable', c === 'log' ? WHY.rankLog : WHY.rankAcceptable);
      cannotIfFloor(perm, fp, 'acceptable', WHY.permAcceptable);
    } else {
      // Below 6 per group, or 6–9 with a departure, and Not sure: a test that does not assume
      // normality, the rank test first, if its best comparison route can reach P < 0.05.
      const dep = c === 'departure';
      set(par, 'care', dep ? departureWhy(pr.residualNormality.p) : WHY.parSmall);
      if (fr && fr.reachable) {
        set(rank, 'recommended', dep ? WHY.rankDeparture : WHY.rankRecommended); star = rank;
        cannotIfFloor(perm, fp, 'acceptable', WHY.permAcceptable);
      } else if (fp && fp.reachable) {
        set(perm, 'recommended', dep ? WHY.permDeparture : WHY.permRecommended); star = perm;
        cannotIfFloor(rank, fr);
      } else {
        cannotIfFloor(rank, fr);
        cannotIfFloor(perm, fp);
      }
    }
    if (pr.constantGroups.length) {
      set(par, 'care', WHY.constantPar); set(rank, 'care', WHY.constantOther); set(perm, 'care', WHY.constantOther);
      star = null;
    }
    if (a.unit === 'several') {
      [par, rank, perm].forEach((kind) => set(kind, 'care', WHY.sameAnimal));
      star = null;
    }
    if (matched) {
      // Every independent-groups test ignores the matching; the two-column matched tests on a wider
      // table get a word only when no pair of rows-matched columns can reach P < 0.05.
      INDEPENDENT_KINDS.forEach((kind) => set(kind, 'care', WHY.ignoresMatching));
      if (!two) {
        for (const kind of ['wilcoxon', 'perm-paired']) {
          const f = floor({ kind, ns: [mRows] });
          if (f && !f.reachable) set(kind, 'cannot', cannotWhy(f.smallestAdjusted, `with ${mRows} matched row${mRows === 1 ? '' : 's'}`));
        }
      }
      return done();
    }
    // Two-column tests on a table of three or more columns: no word unless no pair can reach it.
    if (!two) {
      for (const kind of ['mannwhitney', 'perm-t']) {
        let best = null;
        for (let i = 0; i < pr.k; i++) for (let j = i + 1; j < pr.k; j++) {
          const f = floor({ kind, ns: [pr.ns[i], pr.ns[j]] });
          if (f && (best == null || f.smallestAdjusted < best)) best = f.smallestAdjusted;
        }
        if (best != null && !(best < ALPHA)) set(kind, 'cannot', cannotWhy(best, 'for any pair of columns at these group sizes'));
      }
    }
    // Matched tests: no word (the app cannot see whether rows are matched), unless their floor at
    // the rows complete in every column cannot reach P < 0.05.
    // (Answered independent, matched: false, they get no entry at all.)
    const m = design.matchedRows;
    if (design.matched !== false && m != null && m >= 0) {
      const where = `with ${m} matched row${m === 1 ? '' : 's'}`;
      cannotIfFloor('wilcoxon', floor({ kind: 'wilcoxon', ns: [m] }), null, null, where);
      cannotIfFloor('perm-paired', floor({ kind: 'perm-paired', ns: [m] }), null, null, where);
      if (!two) {
        const fam = routeFamily('friedman', choice.family), method = routeMethod('friedman', fam, choice.method);
        const fs = ['dunn', 'wilcoxon'].map((pairtest) => floor({ kind: 'friedman', ns: Array(pr.k).fill(m), family: fam, pairs: choice.pairs, control: choice.control, method, pairtest })).filter(Boolean);
        if (fs.length) cannotIfFloor('friedman', fs.reduce((x, y) => (y.smallestAdjusted < x.smallestAdjusted ? y : x)), null, null, where);
      }
    }
    return done();
  }

  // ---- what the report says about the choices (plan M5, T5.2–T5.3) ----
  // Which kind of test an analysis is: 'parametric', 'rank' or 'perm' (multiple t tests by their row test).
  const TEST_FAMILY = {
    'unpaired-t': 'parametric', 'paired-t': 'parametric', anova: 'parametric', 'rm-anova': 'parametric', twoway: 'parametric',
    mannwhitney: 'rank', wilcoxon: 'rank', kruskal: 'rank', friedman: 'rank', srh: 'rank',
    'perm-t': 'perm', 'perm-paired': 'perm', 'perm-anova': 'perm',
  };
  const ROW_TEST_FAMILY = { welch: 'parametric', student: 'parametric', paired: 'parametric', mannwhitney: 'rank', wilcoxon: 'rank', 'perm-welch': 'perm', 'perm-paired': 'perm' };
  function testFamily(spec) {
    if (!spec) return null;
    return spec.kind === 'multi-t' ? ROW_TEST_FAMILY[spec.test || 'welch'] || null : TEST_FAMILY[spec.kind] || null;
  }
  // Tests that treat every value as its own independent unit (no matching modelled).
  const INDEPENDENT_VALUE_KINDS = ['unpaired-t', 'mannwhitney', 'perm-t', 'anova', 'kruskal', 'perm-anova', 'srh'];
  const INDEPENDENT_ROW_TESTS = ['welch', 'student', 'mannwhitney', 'perm-welch'];
  function treatsValuesIndependent(spec) {
    if (!spec) return false;
    if (spec.kind === 'twoway') return !spec.matching;
    if (spec.kind === 'multi-t') return INDEPENDENT_ROW_TESTS.includes(spec.test || 'welch');
    return INDEPENDENT_VALUE_KINDS.includes(spec.kind);
  }
  // The group size a sentence names: design.unit 'group' | 'cell' | 'pair' (two matched columns) |
  // 'row' (multiple t tests, per group in a row) | 'row-pair' (multiple t tests, matched).
  function sizeWords(design) {
    const pr = design.profile || {}, n = pr.nMin, equal = pr.nMax === undefined ? true : pr.nMax === pr.nMin;
    switch (design.unit) {
      case 'pair': return `n = ${n} pairs`;
      case 'row': return equal ? `n = ${n} per group in each row` : `n = ${n} in the smallest group of a row`;
      case 'row-pair': return equal ? `n = ${n} pairs per row` : `n = ${n} pairs in the smallest row`;
      // Multiple t tests comparing rows within each column group, or both directions (Compare, project version 27).
      case 'col': return equal ? `n = ${n} per group in each column group` : `n = ${n} in the smallest group of a column group`;
      case 'col-pair': return equal ? `n = ${n} pairs per column group` : `n = ${n} pairs in the smallest column group`;
      case 'cmp': return equal ? `n = ${n} per group in each comparison` : `n = ${n} in the smallest group of a comparison`;
      case 'cmp-pair': return equal ? `n = ${n} pairs per comparison` : `n = ${n} pairs in the smallest comparison`;
      case 'cell': return equal ? `n = ${n} per cell` : `n = ${n} in the smallest cell`;
      default: return equal ? `n = ${n} per group` : `n = ${n} in the smallest group`;
    }
  }
  // The sentences the report text adds after its own sentence (each true whatever the data are).
  const REPORT_TEXT = {
    notAssumedSmall: (s) => `Normality was not assumed because ${s} is too small to assess it.`,
    notAssumedMid: (s) => `Normality was not assumed because ${s} is too small to assess it reliably.`,
    outsideSmall: (s) => `Normality was assumed on outside evidence (earlier, larger datasets); ${s} is too small to assess it.`,
    outsideMid: (s) => `Normality was assumed on outside evidence (earlier, larger datasets); ${s} is too small to assess it reliably.`,
    assumedSmall: (s) => `Normality was assumed without outside evidence; ${s} is too small to assess it.`,
    assumedMid: (s) => `Normality was assumed; ${s} is too small to assess it reliably.`,
    lognormal: () => 'Values were treated as log-normal on outside evidence (concentrations, expression); this analysis used the values as entered, not their logarithms.',
    // The lognormal t test or one-way ANOVA (spec.lognormal on an unpaired t test or a one-way ANOVA) ran on the
    // logarithms; `test` names it ('t test' or 'ANOVA').
    lognormalTest: (test = 't test') => `Values were treated as log-normal on outside evidence (concentrations, expression); the ${test} was run on their logarithms.`,
    lognormalAssumedSmall: (s, unsure, test = 't test') => `A lognormal distribution was assumed${unsure ? ' without outside evidence' : ''} (the ${test} was run on the logarithms); ${s} is too small to assess it.`,
    lognormalAssumedMid: (s, test = 't test') => `A lognormal distribution was assumed (the ${test} was run on the logarithms); ${s} is too small to assess it reliably.`,
    // The Mann-Whitney test with Distribution: Lognormal ranks the values, which order their logarithms alike.
    lognormalRanks: () => 'Values were treated as log-normal on outside evidence (concentrations, expression); the Mann-Whitney test ranks the values, so its P value is the same as on their logarithms.',
    limitation: (s) => `With ${s}, violations of the test’s assumptions may not have been detected because of low power.`,
    noCorrection: (m) => `P values were not adjusted for multiple comparisons (${m} comparisons).`,
    sameUnit: () => 'Several values came from the same animal and were analysed as independent values.',
  };
  // design: { profile (StatAdvice.profile of the groups the analysis used, or StatAdvice.rowsProfile for
  // multiple t tests), unit (see sizeWords) }; spec: the result's spec; answers: the table's two answers;
  // result: counts only, { comparisons: the number of comparisons made, corrected: whether a correction
  // was applied } (never a P value or a statistic). Returns [{ id, text, refs }] in the order
  // basis, limitation, no-correction, same-unit.
  function reportNotes(design = {}, spec = {}, answers = {}, result = {}) {
    const a = Object.assign({ normalEvidence: 'unsure', unit: 'one' }, answers || {});
    const out = [], pr = design.profile || {}, n = pr.nMin, fam = testFamily(spec);
    const s = Number.isFinite(n) ? sizeWords(design) : null;
    if (fam && s && n < LIMITED_N) {
      const mid = n >= SMALL_N;
      let text;
      const logT = (spec.kind === 'unpaired-t' || spec.kind === 'anova') && spec.lognormal === true, logTest = spec.kind === 'anova' ? 'ANOVA' : 't test';
      if (a.normalEvidence === 'lognormal') text = logT ? REPORT_TEXT.lognormalTest(logTest) : spec.kind === 'mannwhitney' && spec.lognormal === true ? REPORT_TEXT.lognormalRanks() : REPORT_TEXT.lognormal();
      else if (fam !== 'parametric') text = (mid ? REPORT_TEXT.notAssumedMid : REPORT_TEXT.notAssumedSmall)(s);
      else if (logT) text = mid ? REPORT_TEXT.lognormalAssumedMid(s, logTest) : REPORT_TEXT.lognormalAssumedSmall(s, a.normalEvidence !== 'normal', logTest);
      else if (a.normalEvidence === 'normal') text = (mid ? REPORT_TEXT.outsideMid : REPORT_TEXT.outsideSmall)(s);
      else text = (mid ? REPORT_TEXT.assumedMid : REPORT_TEXT.assumedSmall)(s);
      out.push({ id: 'basis', text, refs: a.normalEvidence === 'lognormal' ? ['graphpadNoAutomate'] : ['aha2023', 'circres2020'] });
      // AHA: 6 ≤ n < 10 with no departure on the residual check, or below 6 with outside evidence.
      const departure = !!(pr.residualNormality && pr.residualNormality.p < ALPHA);
      if (fam === 'parametric' && ((mid && !departure) || (!mid && a.normalEvidence === 'normal'))) out.push({ id: 'limitation', text: REPORT_TEXT.limitation(s), refs: ['aha2023'] });
    }
    const m = result && Number.isInteger(result.comparisons) ? result.comparisons : 0;
    if (m >= 2 && result.corrected === false) out.push({ id: 'no-correction', text: REPORT_TEXT.noCorrection(m), refs: ['aha2023', 'circres2020'] });
    if (a.unit === 'several' && treatsValuesIndependent(spec)) out.push({ id: 'same-unit', text: REPORT_TEXT.sameUnit(), refs: ['sullivan2016', 'aha2023'] });
    return out;
  }
  // Fixed sentences of the "Analysis choices" block on a result sheet.
  const CHOICE_TEXT = {
    matchedNoWord: 'No word: MinaStat cannot see whether rows are matched.',
    pairNoWord: 'No word: MinaStat cannot see which pair was planned.',
    noWord: 'No word for this test on this table.',
    noGate: 'Comparisons were run whatever the overall P value: none of these methods requires a significant overall test first.',
    noGateRefs: ['motulsky2018'],
  };

  return {
    COMPARISON_FAMILIES, comparisonMethods, TWO_WAY_METHODS, ROW_CORRECTIONS, methodContext, twoWayLargestFamily, methodRole, recommendedMethod,
    SMALL_N, LIMITED_N, UNEQUAL_SD_RATIO, ORDINAL_TIE_SHARE, profile, floor, checks, fmtP, clearFloorCache,
    rowsProfile, MAX_ROWS_SEARCH, SRH_VERIFIED_MAX,
    recommend, methodRoles, GAMES_HOWELL_MIN_N, GAMES_HOWELL_FROM_N,
    WELCH_FAMILIES, UNEQUAL_SD_METHODS, sdChoiceRoles,
    testFamily, treatsValuesIndependent, reportNotes, REPORT_TEXT, CHOICE_TEXT,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = StatAdvice;
