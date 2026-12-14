// Published guidance on choosing a multiple-comparisons method (js/guidance.js METHODS, read
// through js/stat-advice.js), and the wording of the test notes. Pure Node.
// - Every method the Analyze dialog offers has a role (recommended, also acceptable, use with
//   care, not recommended) in each context it is offered in, and nothing else has one.
// - Each context recommends exactly one method; every recommendation, caution and warning cites
//   a source that exists. Sources: .hermes/plans/2026-12-11_075920-statistical-guidance.md.
// - The method lists are unchanged: their first entry is the default that saved analyses rely on.
// - What each method assumes about related comparisons (METHODS[m].related) puts it in the group its
//   calculation in js/stats-tests.js implies, checked on one data set; the help groups them alike.
// - The smallest-possible-P statements in the notes are recomputed here with the engine
//   (they were checked against R's exact wilcox.test and p.adjust when the plan was written).
const T = require('../js/stats-tests.js');

let pass = 0, fail = 0;
function ok(name, condition) {
  if (condition) pass++;
  else { fail++; console.log('FAIL', name); }
}
let G, A;
try {
  G = require('../js/guidance.js');
  A = require('../js/stat-advice.js');
} catch (e) {
  console.log('FAIL StatAdvice and the method guidance load:', e.message);
  process.exit(1);
}
ok('StatAdvice and the method guidance load', typeof A.methodRole === 'function' && !!G.METHODS && !!G.TIERS);
const J = JSON.stringify;
const cm = (kind, family) => A.comparisonMethods(kind, family);
const union = (...lists) => [...new Set(lists.flat())];
// M4: the sentence one-way ANOVA's word adds when spreads and group sizes differ (dispatch note).
const WELCH_HINT = ' Spreads differ: choose “Don’t assume equal SDs” (Welch’s ANOVA) in its options.';

// ---- the lists the dialog offers are the lists earlier versions offered ----
const FDR = ['fdr-bh', 'fdr-bky', 'fdr-by'];
const PINNED = {
  'anova|all': ['tukey', 'holm-sidak', 'holm', 'bonferroni', 'sidak', 'snk', 'lsd', ...FDR, 'games-howell', 'tamhane-t2', 'dunnett-t3'],
  'anova|control': ['dunnett', 'holm-sidak', 'holm', 'bonferroni', 'sidak', 'lsd', ...FDR, 'tamhane-t2', 'dunnett-t3'],
  'anova|custom': ['sidak', 'bonferroni', 'holm-sidak', 'holm', 'lsd', ...FDR, 'tamhane-t2', 'dunnett-t3'],
  'anova|trend': [], 'anova|none': [],
  'rm-anova|all': ['tukey', 'holm-sidak', 'holm', 'bonferroni', 'sidak', 'snk', 'lsd', ...FDR],
  'rm-anova|control': ['dunnett', 'holm-sidak', 'holm', 'bonferroni', 'sidak', 'lsd', ...FDR],
  'rm-anova|custom': ['sidak', 'bonferroni', 'holm-sidak', 'holm', 'lsd', ...FDR],
  'kruskal|all': ['holm-sidak', 'holm', 'bonferroni', 'sidak', 'none', ...FDR],
  'kruskal|control': ['holm-sidak', 'holm', 'bonferroni', 'sidak', 'none', ...FDR],
  'kruskal|custom': ['sidak', 'bonferroni', 'holm-sidak', 'holm', 'none', ...FDR],
  'friedman|all': ['holm-sidak', 'holm', 'bonferroni', 'sidak', 'none', ...FDR],
  'friedman|control': ['holm-sidak', 'holm', 'bonferroni', 'sidak', 'none', ...FDR],
  'friedman|custom': ['sidak', 'bonferroni', 'holm-sidak', 'holm', 'none', ...FDR],
  'perm-anova|all': ['holm-sidak', 'holm', 'bonferroni', 'sidak', 'none', ...FDR],
  'perm-anova|control': ['holm-sidak', 'holm', 'bonferroni', 'sidak', 'none', ...FDR],
  'perm-anova|custom': ['holm-sidak', 'holm', 'bonferroni', 'sidak', 'none', ...FDR],
};
for (const [key, list] of Object.entries(PINNED)) {
  const [kind, family] = key.split('|');
  ok(`lists: ${kind} ${family} offers the same methods in the same order as before`, J(cm(kind, family)) === J(list));
}
ok('lists: the comparison families are unchanged', J(A.COMPARISON_FAMILIES) === J({
  anova: ['all', 'control', 'custom', 'trend', 'none'], 'rm-anova': ['all', 'control', 'custom', 'none'],
  kruskal: ['all', 'control', 'custom', 'none'], friedman: ['all', 'control', 'custom', 'none'], 'perm-anova': ['all', 'control', 'custom', 'none'],
}));
ok('lists: two-way methods are unchanged, Šídák first', J(A.TWO_WAY_METHODS) === J(['sidak', 'tukey', 'holm-sidak', 'holm', 'bonferroni', 'dunnett', 'lsd', ...FDR]));
ok('lists: multiple t test corrections are unchanged, Holm-Šídák first', J(A.ROW_CORRECTIONS) === J(['holm-sidak', 'holm', 'sidak', 'bonferroni', 'none', ...FDR]));

// ---- contexts ----
const OFFERED = {
  all: union(cm('anova', 'all'), cm('rm-anova', 'all')),
  control: union(cm('anova', 'control'), cm('rm-anova', 'control')),
  custom: union(cm('anova', 'custom'), cm('rm-anova', 'custom')),
  rank: union(cm('kruskal', 'all'), cm('kruskal', 'control'), cm('friedman', 'all'), cm('friedman', 'control')),
  'rank-custom': union(cm('kruskal', 'custom'), cm('friedman', 'custom')),
  perm: union(cm('perm-anova', 'all'), cm('perm-anova', 'control'), cm('perm-anova', 'custom')),
  'twoway-independent': A.TWO_WAY_METHODS,
  'twoway-pairs': A.TWO_WAY_METHODS,
  'twoway-joined': A.TWO_WAY_METHODS,
  rows: A.ROW_CORRECTIONS,
  // M4: Welch's ANOVA (one-way, spec.equalSD: false)
  'all-unequal': A.comparisonMethods('anova', 'all', { equalSD: false }),
  'control-unequal': A.comparisonMethods('anova', 'control', { equalSD: false }),
  'custom-unequal': A.comparisonMethods('anova', 'custom', { equalSD: false }),
};
// The default the dialog preselects: the first method of each list, except two-way ANOVA, where
// a new analysis takes the recommended method for the comparisons chosen (the user's decision);
// Šídák stays first in the two-way list as what a saved analysis without a method computes.
const DEFAULTS = {
  all: [cm('anova', 'all')[0], cm('rm-anova', 'all')[0]],
  control: [cm('anova', 'control')[0], cm('rm-anova', 'control')[0]],
  custom: [cm('anova', 'custom')[0], cm('rm-anova', 'custom')[0]],
  rank: [cm('kruskal', 'all')[0], cm('kruskal', 'control')[0], cm('friedman', 'all')[0], cm('friedman', 'control')[0]],
  'rank-custom': [cm('kruskal', 'custom')[0], cm('friedman', 'custom')[0]],
  perm: [cm('perm-anova', 'all')[0], cm('perm-anova', 'custom')[0]],
  'twoway-independent': ['sidak'],
  'twoway-pairs': ['tukey'],
  'twoway-joined': ['sidak'],
  rows: [A.ROW_CORRECTIONS[0]],
  'all-unequal': [A.comparisonMethods('anova', 'all', { equalSD: false })[0]],
  'control-unequal': [A.comparisonMethods('anova', 'control', { equalSD: false })[0]],
  'custom-unequal': [A.comparisonMethods('anova', 'custom', { equalSD: false })[0]],
};
const contextOf = [
  ['anova', 'all', 'all'], ['anova', 'control', 'control'], ['anova', 'custom', 'custom'], ['anova', 'trend', null], ['anova', 'none', null],
  ['rm-anova', 'all', 'all'], ['rm-anova', 'custom', 'custom'], ['kruskal', 'all', 'rank'], ['kruskal', 'control', 'rank'], ['kruskal', 'custom', 'rank-custom'],
  ['friedman', 'all', 'rank'], ['friedman', 'custom', 'rank-custom'], ['perm-anova', 'all', 'perm'], ['perm-anova', 'custom', 'perm'], ['multi-t', undefined, 'rows'],
];
for (const [kind, family, expected] of contextOf) ok(`context: ${kind} ${family || ''} → ${expected}`, A.methodContext(kind, family) === expected);
ok('context: two-way with two means per set is "independent"', A.methodContext('twoway', null, { largestFamily: 2 }) === 'twoway-independent');
ok('context: two-way with three or more means per set is "pairs"', A.methodContext('twoway', null, { largestFamily: 3 }) === 'twoway-pairs');
ok('context: a two-way “Both …” choice is "joined", whatever the set sizes', A.methodContext('twoway', null, { largestFamily: 3, joined: true }) === 'twoway-joined'
  && A.methodContext('twoway', null, { largestFamily: 2, joined: true }) === 'twoway-joined');
ok('default: a new two-way analysis preselects Tukey when a set compares three or more means, Šídák otherwise',
  A.recommendedMethod('twoway-pairs', A.TWO_WAY_METHODS) === 'tukey' && A.recommendedMethod('twoway-independent', A.TWO_WAY_METHODS) === 'sidak'
  && A.recommendedMethod('twoway-joined', A.TWO_WAY_METHODS) === 'sidak');
ok('default: no recommended method among those offered gives null', A.recommendedMethod('all', ['holm', 'lsd']) === null && A.recommendedMethod(null, A.TWO_WAY_METHODS) === null);
const cm23 = { rowNames: ['WT', 'KO'], colNames: ['Veh', 'Low', 'High'] };
const sizes = ['colsWithinRow', 'rowsWithinCol', 'colMeans', 'rowMeans', 'cells', 'simpleBoth', 'meansBoth'].map((d) => A.twoWayLargestFamily(cm23, d));
ok('context: largest set of two-way means for each Compare choice in a 2 × 3 table', J(sizes) === J([3, 2, 3, 2, 6, 3, 3]));
ok('context: a 2 × 2 table compares two means per set, except every cell vs every cell',
  ['colsWithinRow', 'rowsWithinCol', 'colMeans', 'rowMeans', 'simpleBoth', 'meansBoth'].every((d) => A.twoWayLargestFamily({ rowNames: ['a', 'b'], colNames: ['x', 'y'] }, d) === 2)
  && A.twoWayLargestFamily({ rowNames: ['a', 'b'], colNames: ['x', 'y'] }, 'cells') === 4);

// ---- every offered method has a role, and only offered methods do ----
const CONTEXTS = Object.keys(OFFERED);
for (const context of CONTEXTS) {
  const withRole = Object.keys(G.METHODS).filter((m) => G.METHODS[m].roles[context]);
  ok(`roles: ${context} gives a role to exactly the methods it offers`, J([...withRole].sort()) === J([...OFFERED[context]].sort()));
  const recommended = OFFERED[context].filter((m) => (A.methodRole(context, m) || {}).tier === 'recommended');
  ok(`roles: ${context} recommends exactly one method`, recommended.length === 1);
  ok(`roles: ${context} recommends its default method`, DEFAULTS[context].every((d) => d === recommended[0]));
}
const roleContexts = new Set(Object.values(G.METHODS).flatMap((m) => Object.keys(m.roles)));
ok('roles: no role is given in a context the dialog does not have', [...roleContexts].every((c) => CONTEXTS.includes(c)));
const allRoles = Object.entries(G.METHODS).flatMap(([m, d]) => Object.entries(d.roles).map(([c, r]) => ({ m, c, r })));
ok('roles: every role uses one of the four tiers', allRoles.every(({ r }) => Object.prototype.hasOwnProperty.call(G.TIERS, r.tier)));
ok('roles: every role says why in a full sentence', allRoles.every(({ r }) => typeof r.why === 'string' && r.why.length > 20 && /[.]$/.test(r.why)));
const unsourced = allRoles.filter(({ r }) => r.tier !== 'acceptable' && !(r.refs && r.refs.length));
ok('roles: every recommendation, caution and warning cites a source', unsourced.length === 0);
if (unsourced.length) console.log('  unsourced:', unsourced.map(({ m, c }) => m + '@' + c).join(', '));
ok('roles: the tier words', J(G.TIERS) === J({ recommended: 'Recommended', acceptable: 'Also acceptable', care: 'Use with care', avoid: 'Not recommended' }));
ok('roles: Newman-Keuls is not recommended (it does not hold the family-wise error rate)', A.methodRole('all', 'snk').tier === 'avoid');
ok('roles: no correction is use-with-care wherever it is offered',
  ['all', 'control', 'custom', 'twoway-independent', 'twoway-pairs'].every((c) => A.methodRole(c, 'lsd').tier === 'care')
  && ['rank', 'rank-custom', 'perm', 'rows'].every((c) => A.methodRole(c, 'none').tier === 'care'));
ok('roles: Holm-Šídák after one-way ANOVA is acceptable and says it gives no intervals',
  A.methodRole('all', 'holm-sidak').tier === 'acceptable' && /no confidence intervals/.test(A.methodRole('all', 'holm-sidak').why));
ok('roles: Dunnett T3 and Games-Howell name the 50-per-group line', /below 50 per group/.test(A.methodRole('custom', 'dunnett-t3').why) && /50 per group/.test(A.methodRole('all', 'games-howell').why));
ok('roles: a method outside its contexts has no role', A.methodRole('rank', 'tukey') === null && A.methodRole('all', 'none') === null && A.methodRole(null, 'tukey') === null);
ok('roles: methodRole hands out copies', (() => { const r = A.methodRole('all', 'tukey'); r.refs.push('x'); return A.methodRole('all', 'tukey').refs.indexOf('x') < 0; })());

// ---- what each method assumes about related comparisons ----
const KINDS = {
  joint: ['tukey', 'dunnett', 'snk', 'games-howell'],
  independent: ['sidak', 'holm-sidak', 'tamhane-t2', 'dunnett-t3'],
  any: ['bonferroni', 'holm', 'fdr-by'],
  positive: ['fdr-bh', 'fdr-bky'],
  uncorrected: ['lsd', 'none'],
};
const kindOf = Object.fromEntries(Object.entries(KINDS).flatMap(([k, ms]) => ms.map((m) => [m, k])));
ok('related: every method says what it assumes about related comparisons, in the group its calculation puts it in',
  J(Object.keys(G.METHODS).sort()) === J(Object.keys(kindOf).sort())
  && Object.entries(G.METHODS).every(([m, d]) => !!d.related && d.related.kind === kindOf[m] && /[.]$/.test(d.related.text)));
const KIND_WORDS = { joint: /share a group|shared control/, independent: /as independent/, any: /^Assumes nothing/, positive: /independent or positively dependent/, uncorrected: /^Not corrected/ };
ok('related: each line says it in its group’s words', Object.values(G.METHODS).every((d) => !!d.related && KIND_WORDS[d.related.kind].test(d.related.text)));
ok('related: every line that states a published property cites a source; only Newman-Keuls (how MinaStat computes it) and the uncorrected ones cite none',
  Object.entries(G.METHODS).every(([m, d]) => !!d.related && (d.related.refs.length > 0) !== ['snk', 'lsd', 'none'].includes(m)));
ok('related: Šídák and Holm-Šídák name the negative-dependence condition; Bonferroni and Holm-Bonferroni assume nothing',
  ['sidak', 'holm-sidak'].every((m) => /not to be negatively dependent/.test(G.METHODS[m].related.text)) && ['bonferroni', 'holm'].every((m) => G.METHODS[m].related.kind === 'any'));
ok('independent values: the guide says every method assumes them, with sources',
  !!G.INDEPENDENT_VALUES && /^Every method here assumes independent values/.test(G.INDEPENDENT_VALUES.text) && J(G.INDEPENDENT_VALUES.refs) === J(['sullivan2016', 'aha2023']));
ok('rank and permutation: the recommended Holm-Šídák names Holm-Bonferroni as the choice that assumes nothing',
  ['rank', 'perm'].every((c) => A.methodRole(c, 'holm-sidak').tier === 'recommended' && / Holm-Bonferroni assumes nothing, for almost the same power[.]$/.test(A.methodRole(c, 'holm-sidak').why)
    && A.methodRole(c, 'holm-sidak').refs.includes('wikiHolm')));
// The groups follow from MinaStat's calculations: on one data set Tukey and Dunnett give smaller
// adjusted P values than Šídák on the same family, and Games-Howell smaller than Tamhane T2;
// Tamhane T2 is Šídák's formula on each pair's Welch P, and Dunnett T3 never exceeds it.
{
  const NAMES4 = ['Ctrl', 'A', 'B', 'C'];
  const ROWS4 = [[8.8, 11.2, 13.7, 19.9], [12, 8.2, 14.9, 17.3], [10, 12.6, 11.7, 20.5], [7, 13.2, 12.9, 15.5], [11.4, 10, 9.9, 19.3], [10.8, 12, 14.3, 18.5]];
  const an = T.oneWayANOVA(NAMES4.map((name, j) => ({ name, values: ROWS4.map((r) => r[j]) })));
  const P = (m, o) => T.posthoc(an, m, o).comparisons;
  const below = (a, b) => a.length === b.length && a.length > 0 && a.every((c, i) => b[i].p >= 1 - 1e-12 || c.p < b[i].p);
  const sidakOf = (cs) => cs.every((c) => Math.abs(c.p - (1 - Math.pow(1 - c.pRaw, cs.length))) < 1e-12);
  const t2 = P('tamhane-t2');
  ok('related, engine: Tukey and Dunnett, which allow for related comparisons, give smaller adjusted P values than Šídák on the same family',
    below(P('tukey'), P('sidak')) && below(P('dunnett', { control: 0 }), P('sidak', { family: 'control', control: 0 })));
  ok('related, engine: Games-Howell gives smaller adjusted P values than Tamhane T2; T2 and Šídák are Šídák’s formula; Dunnett T3 never exceeds T2',
    below(P('games-howell'), t2) && sidakOf(t2) && sidakOf(P('sidak')) && P('dunnett-t3').every((c, i) => c.p <= t2[i].p + 1e-12));
}
// The help's table groups the methods the same way, in this order.
{
  const md = require('fs').readFileSync(require('path').join(__dirname, '..', 'docs', 'help', 'analysis-and-graphs.md'), 'utf8');
  const at = md.indexOf('### What the comparison methods assume about related comparisons');
  const end = at < 0 ? -1 : md.indexOf('\n### ', at + 4);
  const rows = at < 0 ? [] : md.slice(at, end < 0 ? undefined : end).split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('| Methods')).map((l) => l.split('|')[1].trim());
  ok('help: the section on related comparisons lists the methods in the guidance’s groups', J(rows) === J(['Tukey, Dunnett, Games–Howell, Newman–Keuls', 'Šídák, Holm–Šídák, Tamhane T2, Dunnett T3',
    'Bonferroni, Holm–Bonferroni (and Dunn\'s multiple comparisons test, which is Bonferroni)', 'Benjamini–Hochberg, two-stage Benjamini–Krieger–Yekutieli', 'Benjamini–Yekutieli', 'Fisher\'s LSD, no correction']));
}

// ---- sources ----
const usedRefs = new Set(allRoles.flatMap(({ r }) => r.refs).concat(Object.values(G.TESTS).flatMap((t) => t.refs || []),
  Object.values(G.METHODS).flatMap((d) => (d.related ? d.related.refs : [])), G.INDEPENDENT_VALUES ? G.INDEPENDENT_VALUES.refs : []));
const missingRefs = [...usedRefs].filter((id) => !G.REFERENCES[id]);
ok('sources: every cited source is listed in Guidance.REFERENCES', missingRefs.length === 0);
if (missingRefs.length) console.log('  missing:', missingRefs.join(', '));
ok('sources: every source has a label and an https link', Object.values(G.REFERENCES).every((r) => r.label && /^https:\/\//.test(r.url)));
ok('sources: the plan’s 20 sources are all present', ['graphpadMC', 'graphpadMC2way', 'graphpadUnequalSD', 'graphpadSmallSamples', 'graphpadNPPower', 'graphpadWhenNP',
  'graphpadNoAutomate', 'graphpadKB229', 'aha2023', 'circres2020', 'midway2020', 'immunohorizons2025', 'rochon2012', 'sullivan2016', 'delacre2019', 'dewinter2013',
  'motulsky2018', 'blanca2018', 'bender2001', 'leelee2018'].every((id) => G.REFERENCES[id]));

// ---- wording of the test notes and the guide ----
ok('text: a normality test is no longer a switch to rank tests', !/switch to a rank-based test/i.test(G.TESTS.normality.alt) && /log/.test(G.TESTS.normality.alt));
ok('text: normality tests have little power with small groups', /little power/.test(G.TESTS.normality.use));
ok('text: the guide gives the small-sample cutoff of 6', ['q_one_normal', 'q_two_normal', 'q_two_paired_normal', 'q_many_normal', 'q_many_rm_normal'].every((id) => /fewer than 6/.test(G.NODES[id].hint)));
ok('text: "small & skewed" no longer leads to a rank test', G.NODES.q_one_normal.opts.every((o) => !/small & skewed/.test(o.label)));
ok('text: the iterative Grubbs mode is not called ESD', !/ESD/.test(G.TESTS.grubbs.interpret));
ok('text: one-way ANOVA names Dunnett T3 below 50 per group and says comparisons need no significant ANOVA',
  /Dunnett T3 comparisons below 50 per group/.test(G.TESTS.anova.alt) && /do not need a significant ANOVA/.test(G.TESTS.anova.interpret));
ok('text: normalized values are tested against 100', /against 100/.test(G.TESTS['onesample-t'].use));

// ---- the smallest P values the notes quote, recomputed with the engine ----
const seq = (n, start = 1) => Array.from({ length: n }, (_, i) => start + i);
const minP = (r) => Math.min(...(r.comparisons || r.pairs || r.results || []).map((c) => c.p));
const near = (a, b, tol = 5e-4) => Number.isFinite(a) && Math.abs(a - b) <= tol;
const mw33 = T.mannWhitney(seq(3), seq(3, 101)).p;
ok('numbers: Mann-Whitney with 3 per group cannot go below P = 0.10 (Mann-Whitney note)', near(mw33, 0.1) && /0\.10/.test(G.TESTS.mannwhitney.alt));
const perm33 = T.permWelchT(seq(3), seq(3, 101), 'two-sided').p;
ok('numbers: the Welch permutation test with 3 per group cannot reach 0.05 (permutation note)', perm33 >= 0.05 && /3 per group it cannot reach/.test(G.TESTS['perm-t'].alt));
const pairsDiff = (n) => T.wilcoxonSignedRank(seq(n), seq(n).map((v, i) => v + 10 + i)).p;
ok('numbers: Wilcoxon matched pairs needs 6 pairs to reach 0.05 (Wilcoxon and Friedman notes)',
  pairsDiff(5) >= 0.05 && pairsDiff(6) < 0.05 && /5 or fewer pairs/.test(G.TESTS.wilcoxon.alt) && /at least 6 subjects/.test(G.TESTS.friedman.alt));
const four = [0, 1, 2, 3].map((g) => ({ name: 'G' + g, values: seq(4, g * 100 + 1) }));
const twoPairs = { pairs: [[0, 1], [0, 2]] };
const mw44 = T.mannWhitney(seq(4), seq(4, 101)).p;
ok('numbers: with 4 per group a single Mann-Whitney comparison can reach 0.05, two corrected ones cannot',
  mw44 < 0.05 && Math.min(...T.adjustP([mw44, mw44], 'bonferroni')) >= 0.05 && Math.min(...T.adjustP([mw44, mw44], 'sidak')) >= 0.05);
ok('numbers: Mann-Whitney for each pair, 4 per group, two pairs: no pair can reach 0.05 (Kruskal-Wallis note)',
  minP(T.pairwiseRankPosthoc(four, 'holm-sidak', twoPairs)) >= 0.05 && /4 per group, no pair can/.test(G.TESTS.kruskal.alt));
ok('numbers: Dunn’s test with the same groups can (Kruskal-Wallis note)', minP(T.dunnPosthoc(T.kruskalWallis(four), 'holm-sidak')) < 0.05);
ok('numbers: permutation comparisons, 4 per group, two pairs: no pair can reach 0.05 (permutation ANOVA note)',
  minP(T.permPosthoc(four, 'holm-sidak', twoPairs)) >= 0.05 && /4 per group, the comparison of a pair cannot reach/.test(G.TESTS['perm-anova'].alt));

// ---- the data check (StatAdvice.profile, floor, checks; plan T2.1–T2.3) ----
// Each check below is named; on bytes without these functions each one fails by name.
const N = require('../js/stats-normality.js');
const REF = require('./stat-advice-reference.json');
const check = (name, fn) => { let r = false; try { r = !!fn(); } catch (e) { r = false; } ok(name, r); };
const relNear = (a, b, tol) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol * Math.max(Math.abs(b), 1e-300);
const sepPairs = (n1, n2) => [seq(n1), seq(n2, 101)];
const mkGroups = (arrs, names) => arrs.map((values, i) => ({ name: names ? names[i] : 'G' + i, values }));
const ids = (fs) => fs.map((f) => f.id + ':' + f.level).join(' ');

// T2.1 profile
check('profile: n per group, smallest, largest, total and unequal n', () => {
  const p = A.profile(mkGroups([[1, 2, 3], [4, 5, 6, 7, 8]]));
  return p.k === 2 && J(p.ns) === J([3, 5]) && p.nMin === 3 && p.nMax === 5 && p.nTotal === 8 && p.unequalN === true
    && A.profile(mkGroups([[1, 2], [3, 4]])).unequalN === false;
});
check('profile: blanks, text and non-finite values are left out, as the engine reads groups', () => {
  const p = A.profile(mkGroups([['1', '', null, 'abc', NaN, Infinity, -Infinity, '2.5', 3]]));
  return J(p.ns) === J([3]) && relNear(p.sds[0], T.sd([1, 2.5, 3]), 1e-15);
});
check('profile: SD 95% intervals equal R (sd * sqrt(df / qchisq(c(.975, .025), df)))', () => REF.sdCI.length >= 5 && REF.sdCI.every((r) => {
  const p = A.profile(mkGroups([r.values]));
  return relNear(p.sds[0], r.sd, 1e-12) && relNear(p.sdCI[0][0], r.ci[0], 1e-9) && relNear(p.sdCI[0][1], r.ci[1], 1e-9);
}));
check('profile: a group of one value has no SD and no interval', () => {
  const p = A.profile(mkGroups([[5], [1, 2, 3]]));
  return p.sds[0] === null && p.sdCI[0] === null && p.sds[1] === 1 && Array.isArray(p.sdCI[1]);
});
check('profile: variance ratio is the largest variance over the smallest', () => {
  const p = A.profile(mkGroups([[1, 2, 3], [2, 4, 6], [5], [10, 13, 16]]));
  return relNear(p.varianceRatio, 9, 1e-12);
});
check('profile: an SD of 0 next to a group with spread is a variance ratio of Infinity, never 1', () => {
  const p = A.profile(mkGroups([[100, 100, 100], [90, 110, 105]]));
  return p.varianceRatio === Infinity && p.sds[0] === 0;
});
check('profile: a constant column (all 100) is detected with constantValue 100', () => {
  const p = A.profile(mkGroups([[100, 100, 100, 100, 100], [118, 131, 109], [0.1, 0.1, 0.1]], ['Ctrl', 'A', 'B']));
  return J(p.constantGroups) === J([{ index: 0, name: 'Ctrl', value: 100 }, { index: 2, name: 'B', value: 0.1 }]) && p.constantValue === 100 && p.sds[2] === 0;
});
check('profile: duplicate sample IDs are counted (each ID used more than once counts once)', () => {
  const p = A.profile(mkGroups([[1, 2, 3]]), { sampleIds: ['A1', 'A1', 'B2', ' B2 ', '', null, 'C3', 'A1'] });
  return p.duplicateSampleIds === 2 && A.profile(mkGroups([[1, 2]]), { sampleIds: ['x', 'y'] }).duplicateSampleIds === 0 && A.profile(mkGroups([[1, 2]])).duplicateSampleIds === 0;
});
check('profile: residual Shapiro-Wilk equals N.shapiroWilk on the within-group deviations', () => {
  const g = [[10.2, 11.8, 9.6, 12.4], [12.9, 14.1, 11.7, 13.6], [15.8, 13.2, 17.1]];
  const res = [].concat(...g.map((v) => { const m = T.mean(v); return v.map((x) => x - m); }));
  const sw = N.shapiroWilk(res), p = A.profile(mkGroups(g));
  return p.residualNormality && p.residualNormality.n === 11 && p.residualNormality.p === sw.p;
});
check('profile: residual normality is null below 8 values', () => A.profile(mkGroups([[1, 2, 4], [3, 5, 9, 10]])).residualNormality === null);
check('profile: allPositive, integerOnly and tieShare', () => {
  const p = A.profile(mkGroups([[1, 2, 2], [3, 3, 3, 4]])), q = A.profile(mkGroups([[0, 1.5], [2, 3]]));
  return p.allPositive && p.integerOnly && relNear(p.tieShare, 5 / 7, 1e-15) && !q.allPositive && !q.integerOnly && q.tieShare === 0;
});

// T2.2 floor. Closed forms against the engine on separated data built as in the research script
// floors-engine.js (the first group lowest). No combination of n1, n2 in 2..8 disagrees, so the
// closed forms are used there; past the engine's exact limits (Mann-Whitney n1·n2 > 40000, Welch
// permutation C(N, n1) > T.PERM_EXACT_MAX, paired permutation 2^n > T.PERM_EXACT_MAX) the engine
// itself runs on separated data (approximation or fixed-seed Monte Carlo), and `how` says 'engine'.
const twoGroupGrid = (fn) => { for (let a = 2; a <= 8; a++) for (let b = 2; b <= 8; b++) if (!fn(a, b)) return false; return true; };
check('floor: Mann-Whitney closed form equals the engine on separated data, n1, n2 = 2..8', () => twoGroupGrid((a, b) => {
  const f = A.floor({ kind: 'mannwhitney', ns: [a, b] });
  return f.how === 'closed form' && f.comparisons === 1 && relNear(f.rawFloor, T.mannWhitney(...sepPairs(a, b)).p, 1e-12) && f.smallestAdjusted === f.rawFloor;
}));
check('floor: Welch permutation closed form equals the engine on separated data, n1, n2 = 2..8 (both orders)', () => twoGroupGrid((a, b) => {
  const f = A.floor({ kind: 'perm-t', ns: [a, b] }), [x, y] = sepPairs(a, b);
  return f.how === 'closed form' && relNear(f.rawFloor, T.permWelchT(x, y).p, 1e-12) && relNear(f.rawFloor, T.permWelchT(y.map((v) => -v), x.map((v) => -v)).p, 1e-12);
}));
check('floor: Wilcoxon closed form equals the engine (matched pairs and one sample), n = 2..8', () => seq(7, 2).every((n) => {
  const a = seq(n), b = a.map((v, i) => v + 10 + i), f = A.floor({ kind: 'wilcoxon', ns: [n, n] }), g = A.floor({ kind: 'wilcoxon', ns: [n] });
  return f.how === 'closed form' && relNear(f.rawFloor, T.wilcoxonSignedRank(a, b).p, 1e-12) && relNear(g.rawFloor, T.wilcoxonSignedRank(a, a.map(() => 0)).p, 1e-12);
}));
check('floor: paired permutation closed form equals the engine, n = 2..8', () => seq(7, 2).every((n) => {
  const a = seq(n), b = a.map((v, i) => v + 10 + i), f = A.floor({ kind: 'perm-paired', ns: [n, n] });
  return f.how === 'closed form' && relNear(f.rawFloor, T.permPaired(a, b).p, 1e-12);
}));
check('floor: past the exact limit the engine is run (Welch permutation, 11 vs 11)', () => {
  const f = A.floor({ kind: 'perm-t', ns: [11, 11] });
  return f.how === 'engine' && f.rawFloor === T.permWelchT(seq(11), seq(11, 12)).p;
});
check('floor: Mann-Whitney floors equal R wilcox.test(exact = TRUE), n1, n2 = 2..8', () => REF.mannWhitney.length === 49
  && REF.mannWhitney.every((r) => relNear(A.floor({ kind: 'mannwhitney', ns: [r.n1, r.n2] }).rawFloor, r.p, 1e-12)));
check('floor: Wilcoxon signed-rank floors equal R wilcox.test(exact = TRUE), n = 2..8', () => REF.wilcoxon.length === 7
  && REF.wilcoxon.every((r) => relNear(A.floor({ kind: 'wilcoxon', ns: [r.n] }).rawFloor, r.p, 1e-12)));
// Corrected floors: m comparisons that all reach the raw floor, through the engine's correction
// (T.adjustP) in A.floor, against R's p.adjust and Šídák's 1 - (1 - p)^m. Holm-Šídák's first step is Šídák.
const firstPairs = (m) => [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]].slice(0, m);
const R_METHODS = { bonferroni: 'bonferroni', holm: 'holm', 'fdr-bh': 'fdr-bh', 'fdr-by': 'fdr-by', sidak: 'sidak', 'holm-sidak': 'sidak' };
check('floor: corrected Mann-Whitney floors equal R p.adjust and Šídák, m = 1..6, n = 2..8', () => REF.mannWhitney.filter((r) => r.adjusted).every((r) => r.adjusted.every((row) =>
  Object.entries(R_METHODS).every(([m, rm]) => {
    const f = A.floor({ kind: 'kruskal', ns: [r.n1, r.n1, r.n1, r.n1], family: 'custom', pairs: firstPairs(row.m), method: m, pairtest: 'mannwhitney' });
    return f.comparisons === row.m && relNear(f.smallestAdjusted, row[rm], 1e-12);
  }))));
check('floor: corrected Wilcoxon floors equal R p.adjust and Šídák, m = 1..6, n = 2..8', () => REF.wilcoxon.every((r) => r.adjusted.every((row) =>
  Object.entries(R_METHODS).every(([m, rm]) => {
    const f = A.floor({ kind: 'friedman', ns: [r.n, r.n, r.n, r.n], family: 'custom', pairs: firstPairs(row.m), method: m, pairtest: 'wilcoxon' });
    return f.comparisons === row.m && relNear(f.smallestAdjusted, row[rm], 1e-12);
  }))));
check('floor: Dunn’s floors for 4 groups of 3, 4, 5 equal the plan’s §3.3 table to 4 decimals (Holm-Šídák)', () => {
  const want = { 3: ['0.0133', '0.0067'], 4: ['0.0022', '0.0011'], 5: ['0.0004', '0.0002'] };
  return Object.entries(want).every(([n, [all, ctl]]) => {
    const ns = [n, n, n, n].map(Number);
    return A.floor({ kind: 'kruskal', ns, family: 'all', method: 'holm-sidak' }).smallestAdjusted.toFixed(4) === all
      && A.floor({ kind: 'kruskal', ns, family: 'control', control: 0, method: 'holm-sidak', pairtest: 'dunn' }).smallestAdjusted.toFixed(4) === ctl;
  });
});
check('floor: per-pair Mann-Whitney and permutation floors for 4 groups of 3, 4, 5 equal the §3.3 table (Holm-Šídák)', () => {
  const want = { 3: ['0.4686', '0.2710'], 4: ['0.1596', '0.0833'], 5: ['0.0467', '0.0236'] };
  return Object.entries(want).every(([n, [all, ctl]]) => ['kruskal', 'perm-anova'].every((kind) => {
    const ns = [n, n, n, n].map(Number), pt = kind === 'kruskal' ? 'mannwhitney' : undefined;
    return A.floor({ kind, ns, family: 'all', method: 'holm-sidak', pairtest: pt }).smallestAdjusted.toFixed(4) === all
      && A.floor({ kind, ns, family: 'control', method: 'holm-sidak', pairtest: pt }).smallestAdjusted.toFixed(4) === ctl;
  }));
});
// Dunn's pair floors come from T.dunnPosthoc on the engine's ranks of separated pseudo-data (the
// pair at the two ends of the ranking); the full T.kruskalWallis path gives the same numbers.
const dunnPseudo = (ns, i, j) => {
  const order = [i].concat(ns.map((_, g) => g).filter((g) => g !== i && g !== j), [j]), vals = [];
  let next = 1;
  order.forEach((g) => { vals[g] = seq(ns[g], next); next += ns[g]; });
  return T.dunnPosthoc(T.kruskalWallis(vals.map((values) => ({ values }))), 'none', { pairs: [[i, j]] }).comparisons[0].pRaw;
};
check('floor: Dunn’s pair floor equals T.dunnPosthoc(T.kruskalWallis(separated pseudo-data)), equal and unequal n', () => [[3, 3, 3, 3], [3, 4, 5, 6], [2, 7, 4]].every((ns) => {
  const pairs = []; for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) pairs.push([i, j]);
  return pairs.every(([i, j]) => { const f = A.floor({ kind: 'kruskal', ns, family: 'custom', pairs: [[i, j]], method: 'none' }); return f.how === 'engine' && relNear(f.rawFloor, dunnPseudo(ns, i, j), 1e-12); });
}));
check('floor: Friedman Dunn’s pair floor equals T.friedmanDunn(T.friedman(separated rows))', () => [[3, 4], [5, 4], [4, 6]].every(([n, k]) => {
  const cols = seq(k, 0).map((g) => seq(n).map((r) => r * 100 + g)); // in every row column 0 lowest, column k-1 highest
  const want = T.friedmanDunn(T.friedman(cols), 'none', { pairs: [[0, k - 1]] }).comparisons[0].pRaw;
  return relNear(A.floor({ kind: 'friedman', ns: Array(k).fill(n), family: 'custom', pairs: [[0, k - 1]], method: 'none', pairtest: 'dunn' }).rawFloor, want, 1e-12);
}));
check('floor: with unequal n each pair keeps its own floor before the correction (permutation comparisons, n 3, 4, 8)', () => {
  const ns = [3, 4, 8], gs = ns.map((n, g) => ({ values: seq(n, g * 100 + 1) }));
  const raws = [[0, 1], [0, 2], [1, 2]].map(([i, j]) => T.permWelchT(gs[i].values, gs[j].values).p);
  const f = A.floor({ kind: 'perm-anova', ns, family: 'all', method: 'bonferroni' });
  return relNear(f.rawFloor, Math.min(...raws), 1e-12) && relNear(f.smallestAdjusted, Math.min(...T.adjustP(raws, 'bonferroni')), 1e-12) && f.comparisons === 3;
});
check('floor: 3 vs 4, the Welch permutation test reaches 0.029 where Mann-Whitney stops at 0.057', () =>
  A.floor({ kind: 'perm-t', ns: [3, 4] }).rawFloor.toFixed(4) === '0.0286' && A.floor({ kind: 'mannwhitney', ns: [3, 4] }).rawFloor.toFixed(4) === '0.0571'
  && A.floor({ kind: 'perm-t', ns: [3, 4] }).reachable && !A.floor({ kind: 'mannwhitney', ns: [3, 4] }).reachable);
check('floor: no floor for t tests, ANOVA, comparisons switched off or a linear trend', () => ['unpaired-t', 'paired-t', 'anova', 'rm-anova', 'onesample-t', 'twoway'].every((kind) => A.floor({ kind, ns: [4, 4, 4] }) === null)
  && A.floor({ kind: 'kruskal', ns: [4, 4, 4], family: 'none' }) === null && A.floor({ kind: 'perm-anova', ns: [4, 4, 4], family: 'trend' }) === null);
check('floor: chosen pairs left empty are every pair, as the engine computes them', () => {
  const four = [0, 1, 2, 3].map((g) => ({ values: seq(4, g * 100 + 1) }));
  const f = A.floor({ kind: 'perm-anova', ns: [4, 4, 4, 4], family: 'custom', pairs: [], method: 'holm-sidak' });
  return f.comparisons === T.permPosthoc(four, 'holm-sidak', { pairs: [] }).comparisons.length && f.comparisons === 6;
});
check('floor: an unknown method falls back to Holm-Šídák, as in the analysis', () =>
  A.floor({ kind: 'kruskal', ns: [4, 4, 4, 4], family: 'all', method: 'nonsense' }).smallestAdjusted === A.floor({ kind: 'kruskal', ns: [4, 4, 4, 4], family: 'all', method: 'holm-sidak' }).smallestAdjusted);
check('floor: results are cached by their inputs and handed out as copies', () => {
  const a = A.floor({ kind: 'mannwhitney', ns: [4, 4] }); a.rawFloor = 99;
  return A.floor({ kind: 'mannwhitney', ns: [4, 4] }).rawFloor < 1;
});
{
  const g6 = [0, 1, 2, 3, 4, 5].map((g) => ({ name: 'G' + g, values: seq(8).map((v) => g * 3 + v * 1.1 + (v % 3) * 0.37) }));
  const times = [];
  for (let r = 0; r < 5; r++) {
    A.clearFloorCache && A.clearFloorCache();
    const t0 = process.hrtime.bigint();
    try {
      const pr = A.profile(g6);
      for (const family of ['all', 'control']) {
        for (const pairtest of ['dunn', 'mannwhitney']) A.floor({ kind: 'kruskal', ns: pr.ns, family, method: 'holm-sidak', pairtest });
        A.floor({ kind: 'perm-anova', ns: pr.ns, family, method: 'holm-sidak' });
      }
      A.checks(pr, { kind: 'kruskal', family: 'all', method: 'holm-sidak', pairtest: 'mannwhitney' });
      times.push(Number(process.hrtime.bigint() - t0) / 1e6);
    } catch (e) { times.push(Infinity); }
  }
  times.sort((a, b) => a - b);
  ok('floor: profile plus floors for 6 groups of 8 take under 20 ms (cache cleared; median of 5)', times[2] < 20);
}

// T2.3 checks: the five example tables of the mockup (.hermes/sketches/018-stat-guidance/index.html,
// FIXTURES), with the mockup's seeded generator for the unequal one.
function seeded(seed) { let s = seed; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; }
function normals(n, mean, sd, seed) {
  const r = seeded(seed); const out = [];
  while (out.length < n) { const u = Math.max(1e-6, r()), v = r(); out.push(+(mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)).toFixed(1)); }
  return out;
}
const FIXTURES = {
  four4: mkGroups([[10.2, 11.8, 9.6, 12.4], [12.9, 14.1, 11.7, 13.6], [15.8, 13.2, 17.1, 14.9], [18.7, 16.2, 21.4, 19.3]], ['Ctrl', 'Drug A', 'Drug B', 'Drug C']),
  two3: mkGroups([[3.4, 3.7, 3.5], [12.3, 13.4, 13.3]], ['WT', 'KO']),
  unequal: mkGroups([normals(12, 10, 1, 7), normals(9, 12, 1.3, 11), normals(12, 13, 2.6, 23), normals(7, 16, 4.2, 5)], ['Ctrl', 'Drug A', 'Drug B', 'Drug C']),
  normalized: mkGroups([[100, 100, 100, 100, 100], [118, 131, 109, 124, 127], [92, 104, 88, 97, 101]], ['Ctrl', 'Drug A', 'Drug B']),
  // 2 × 2 grouped, 4 per cell: the cells as groupedUnits hands them over.
  grouped: mkGroups([[4.1, 5.0, 4.4, 3.8], [4.3, 3.9, 5.1, 4.6], [6.2, 7.1, 5.9, 6.8], [9.8, 11.2, 10.4, 9.1]], ['Veh · WT', 'Veh · KO', 'Drug · WT', 'Drug · KO']),
};
const RANK = { family: 'all', method: 'holm-sidak', pairtest: 'dunn' };
const CASES = [
  ['four4', Object.assign({ kind: 'kruskal' }, RANK), 'small-n:care family-size:info floor:info'],
  ['four4', Object.assign({ kind: 'kruskal' }, RANK, { pairtest: 'mannwhitney' }), 'small-n:care family-size:info floor:cannot'],
  ['four4', { kind: 'anova', family: 'all', method: 'tukey' }, 'small-n:care family-size:info'],
  ['four4', { kind: 'perm-anova', family: 'all', method: 'holm-sidak' }, 'small-n:care family-size:info floor:cannot'],
  ['two3', { kind: 'mannwhitney' }, 'small-n:care no-route:cannot floor:cannot'],
  ['two3', { kind: 'perm-t' }, 'small-n:care no-route:cannot floor:cannot'],
  ['two3', { kind: 'unpaired-t' }, 'small-n:care no-route:cannot'],
  ['unequal', Object.assign({ kind: 'kruskal' }, RANK), 'mid-n:info unequal-sd:care family-size:info floor:info'],
  ['unequal', { kind: 'anova', family: 'all', method: 'tukey' }, 'mid-n:info unequal-sd:care family-size:info'],
  ['normalized', Object.assign({ kind: 'kruskal' }, RANK), 'small-n:care constant-group:care family-size:info floor:info'],
  ['normalized', { kind: 'anova', family: 'control', method: 'dunnett' }, 'small-n:care constant-group:care family-size:info'],
  ['grouped', { kind: 'twoway', grouped: true }, 'small-n:care'],
];
const allFindings = [];
for (const [fx, spec, want] of CASES) {
  check(`checks: ${fx}, ${spec.kind}${spec.pairtest ? ' / ' + spec.pairtest : ''}: ${want}`, () => {
    const fs = A.checks(A.profile(FIXTURES[fx]), spec);
    allFindings.push(...fs);
    return ids(fs) === want.split(' ').join(' ');
  });
}
const four4 = () => A.profile(FIXTURES.four4);
const floorOf = (fs) => fs.find((f) => f.id === 'floor');
check('checks: four groups of 4, per-pair rank tests: every pair cannot reach P < 0.05, one chosen pair can', () => {
  const all = floorOf(A.checks(four4(), { kind: 'kruskal', family: 'all', method: 'holm-sidak', pairtest: 'mannwhitney' }));
  const one = floorOf(A.checks(four4(), { kind: 'kruskal', family: 'custom', pairs: [[0, 1]], method: 'sidak', pairtest: 'mannwhitney' }));
  return all.level === 'cannot' && one.level === 'info';
});
check('checks: the floor line quotes the engine’s numbers (every pair 0.160, Dunn’s 0.0022, one pair 0.029)', () => {
  const f = floorOf(A.checks(four4(), { kind: 'kruskal', family: 'all', method: 'holm-sidak', pairtest: 'mannwhitney' }));
  const four = [0, 1, 2, 3].map((g) => ({ values: seq(4, g * 100 + 1) }));
  const perPair = minP(T.pairwiseRankPosthoc(four, 'holm-sidak')), dunn = minP(T.dunnPosthoc(T.kruskalWallis(four), 'holm-sidak')), one = T.mannWhitney(seq(4), seq(4, 101)).p;
  return f.lead === 'Cannot reach P < 0.05 here:' && f.text === ` Kruskal-Wallis with a Mann-Whitney test for each pair, every pair (6 comparisons, Holm-Šídák). Smallest possible P ${A.fmtP(perPair)}, however large the difference. Dunn’s test can (${A.fmtP(dunn)}). One chosen pair can (${A.fmtP(one)}).`
    && A.fmtP(perPair) === '0.160' && A.fmtP(dunn) === '0.0022' && A.fmtP(one) === '0.029';
});
check('checks: the floor line follows the chosen method (Mann-Whitney per pair vs a control: Holm-Šídák cannot, no correction can)', () => {
  const base = { kind: 'kruskal', family: 'control', control: 0, pairtest: 'mannwhitney' };
  const hs = floorOf(A.checks(four4(), Object.assign({ method: 'holm-sidak' }, base))), none = floorOf(A.checks(four4(), Object.assign({ method: 'none' }, base)));
  return hs.level === 'cannot' && /Holm-Šídák/.test(hs.text) && none.level === 'info' && /no correction/.test(none.text) && /0\.029/.test(none.text);
});
check('checks: the floor line follows the comparison test (Dunn’s can, Mann-Whitney per pair cannot)', () =>
  floorOf(A.checks(four4(), { kind: 'kruskal', family: 'all', method: 'holm-sidak', pairtest: 'dunn' })).level === 'info'
  && floorOf(A.checks(four4(), { kind: 'kruskal', family: 'all', method: 'holm-sidak', pairtest: 'mannwhitney' })).level === 'cannot');
check('checks: two groups of 3 → no-route, from the rank and permutation floors (0.100)', () => {
  const f = A.checks(A.profile(FIXTURES.two3), { kind: 'unpaired-t' }).find((x) => x.id === 'no-route');
  return f && f.level === 'cannot' && f.lead === 'No test that avoids assuming normality can reach P < 0.05 with 3 per group'
    && f.text === ', however large the difference (smallest possible P 0.100). With outside evidence of normality, Welch’s t test can; otherwise more samples are needed.';
});
check('checks: 3 vs 4 has a route (the permutation t test reaches 0.029), so no no-route', () =>
  !A.checks(A.profile(mkGroups([[1, 2, 3], [4, 5, 6, 7.5]])), { kind: 'mannwhitney' }).some((f) => f.id === 'no-route'));
check('checks: the small-sample cutoff is below 6 per group; 6–9 is the limitation note', () => {
  const at = (n) => ids(A.checks(A.profile(mkGroups([seq(n).map((v) => v * 1.3), seq(n).map((v) => v * 1.7 + 2)])), { kind: 'unpaired-t' }));
  return A.SMALL_N === 6 && A.LIMITED_N === 10 && /small-n/.test(at(5)) && !/small-n/.test(at(6)) && /mid-n/.test(at(6)) && /mid-n/.test(at(9)) && !/mid-n|small-n/.test(at(10));
});
check('checks: small-n wording for each answer (not sure, roughly normal, log-normal; cell for a Grouped table)', () => {
  const pr = four4(), t = (ans, spec = { kind: 'anova' }) => A.checks(pr, spec, ans).find((f) => f.id === 'small-n').text;
  const base = 'With 4 values per group the data cannot show whether they are normally distributed. The AHA journals ask for outside evidence of normality before a t test or ANOVA; without it, a test that does not assume normality.';
  return t({}) === base && t({ normalEvidence: 'unsure' }) === base
    && t({ normalEvidence: 'normal' }) === base + ' With your outside evidence of normality, a t test or ANOVA can be used; the report adds the AHA limitation sentence.'
    && t({ normalEvidence: 'lognormal' }) === base + ' For values known to be log-normal, analyse the logarithms: choose Distribution: Lognormal below, which runs the ANOVA on the logarithms.'
    && t({ normalEvidence: 'lognormal' }, { kind: 'kruskal' }) === base + ' For values known to be log-normal, analyse the logarithms: make a table of them with Log transform (right-click the table in the sidebar, or the Data menu), and run the t test or ANOVA on that table.'
    && /^With 4 values per cell /.test(t({}, { kind: 'twoway', grouped: true }));
});
check('checks: the limitation note names the range of the smallest group', () => {
  const f = A.checks(A.profile(FIXTURES.unequal), { kind: 'anova' }).find((x) => x.id === 'mid-n');
  return f.text === 'With 7–9 per group MinaStat checks the residuals for normality when you run; if you use a t test or ANOVA, the report adds the AHA limitation sentence.';
});
check('checks: unequal SDs with unequal n quote the variance ratio; an SD of 0 is no spread, not a ratio of 1', () => {
  const u = A.profile(FIXTURES.unequal), f = A.checks(u, { kind: 'anova' }).find((x) => x.id === 'unequal-sd');
  const z = A.checks(A.profile(mkGroups([[5, 5, 5, 5, 5], [1, 2, 3, 4, 5, 6, 7], [3, 5, 7, 9, 11, 13, 15, 17]])), { kind: 'anova' }).find((x) => x.id === 'unequal-sd');
  return f && f.text.includes(`variance ratio ${u.varianceRatio.toFixed(1)}`) && z && z.text.includes('one group has no spread')
    && !A.checks(A.profile(mkGroups([[1, 2, 3], [2, 4, 6], [3, 4, 5]])), { kind: 'anova' }).some((x) => x.id === 'unequal-sd');
});
check('checks: a constant column names the group and its value, with the one-sample test', () => {
  const f = A.checks(A.profile(FIXTURES.normalized), { kind: 'anova' }).find((x) => x.id === 'constant-group');
  return f.text === 'Ctrl has no spread: every value is 100. If the values were normalized to the control, test each other column against 100 with a one-sample t test instead of comparing groups (in MinaStat today, on a table with that one column).';
});
check('checks: repeated sample IDs and several values per animal are cautions', () => {
  const pr = A.profile(FIXTURES.four4, { sampleIds: ['m1', 'm1', 'm2', 'm3'] });
  const fs = A.checks(pr, { kind: 'anova' }, { unit: 'several' });
  const d = fs.find((x) => x.id === 'duplicate-ids'), s = fs.find((x) => x.id === 'same-unit');
  return d && d.level === 'care' && /^1 sample ID is used more than once\./.test(d.text) && s && s.level === 'care'
    && !A.checks(four4(), { kind: 'anova' }).some((x) => x.id === 'duplicate-ids' || x.id === 'same-unit');
});
check('checks: whole numbers with many ties ask whether they are scores (a question, not a claim)', () => {
  const pr = A.profile(mkGroups([[0, 1, 1, 2, 2, 3], [1, 2, 2, 3, 3, 4], [2, 3, 3, 4, 4, 4]]));
  const f = A.checks(pr, { kind: 'anova' }).find((x) => x.id === 'ordinal');
  return A.ORDINAL_TIE_SHARE === 0.5 && pr.tieShare >= 0.5 && f && f.level === 'info' && /^If these are scores/.test(f.text)
    && !A.checks(A.profile(FIXTURES.normalized), { kind: 'anova' }).some((x) => x.id === 'ordinal');
});
check('checks: the family size names both families ("Every pair of 6 groups is 15 comparisons; each vs a control is 5.")', () => {
  const pr = A.profile(mkGroups(seq(6, 0).map((g) => seq(8).map((v) => v + g * 2.5))));
  return A.checks(pr, { kind: 'anova' }).find((x) => x.id === 'family-size').text === 'Every pair of 6 groups is 15 comparisons; each vs a control is 5.';
});
check('checks: findings come in the documented order, floor last', () => {
  const pr = { k: 3, ns: [2, 2, 3], nMin: 2, nMax: 3, nTotal: 7, unequalN: true, sds: [0, 1, 1], sdCI: [], varianceRatio: Infinity,
    constantGroups: [{ index: 0, name: 'C', value: 1 }], constantValue: 1, allPositive: true, integerOnly: true, tieShare: 0.8, duplicateSampleIds: 2, residualNormality: null };
  return ids(A.checks(pr, { kind: 'kruskal', family: 'all', method: 'holm-sidak', pairtest: 'mannwhitney' }, { unit: 'several' }))
    === 'small-n:care no-route:cannot unequal-sd:care constant-group:care duplicate-ids:care same-unit:care ordinal:info family-size:info floor:cannot';
});
check('checks: every finding has the documented shape, plain text, and refs that resolve; care and cannot cite at least one', () => {
  const pr = { k: 3, ns: [2, 2, 3], nMin: 2, nMax: 3, nTotal: 7, unequalN: true, sds: [0, 1, 1], sdCI: [], varianceRatio: Infinity,
    constantGroups: [{ index: 0, name: 'C', value: 1 }], constantValue: 1, allPositive: true, integerOnly: true, tieShare: 0.8, duplicateSampleIds: 2, residualNormality: null };
  const more = [{}, { normalEvidence: 'normal' }, { normalEvidence: 'lognormal' }, { unit: 'several' }].flatMap((ans) => A.checks(pr, { kind: 'kruskal', family: 'all', method: 'holm-sidak', pairtest: 'mannwhitney' }, ans));
  const fs = allFindings.concat(more, A.checks(A.profile(FIXTURES.unequal), { kind: 'anova' }));
  return fs.length > 20 && fs.every((f) => J(Object.keys(f)) === J(['id', 'level', 'lead', 'text', 'refs'])
    && ['info', 'care', 'cannot'].includes(f.level) && typeof f.lead === 'string' && typeof f.text === 'string' && !/<[a-z/!]/i.test(f.lead + f.text)
    && Array.isArray(f.refs) && f.refs.every((r) => G.REFERENCES[r]) && (f.level === 'info' || f.refs.length > 0));
});
check('checks: shifting one group by a constant leaves every finding’s id and level unchanged (the advice reads no result)', () =>
  CASES.every(([fx, spec]) => {
    const shifted = FIXTURES[fx].map((g, i) => (i === 1 ? { name: g.name, values: g.values.map((v) => v + 1000) } : g));
    return ids(A.checks(A.profile(shifted), spec)) === ids(A.checks(A.profile(FIXTURES[fx]), spec));
  }));

// ---- m2c: fixes to the data check, Multiple t tests, Scheirer-Ray-Hare ----
check('checks: no finding promises an unbuilt feature (no text says "planned"), any fixture, kind and answer', () => {
  const kinds = ['anova', 'kruskal', 'perm-anova', 'mannwhitney', 'perm-t', 'unpaired-t', 'rm-anova', 'friedman', 'twoway', 'srh'];
  const answers = [{}, { normalEvidence: 'normal' }, { normalEvidence: 'lognormal' }, { unit: 'several' }];
  let n = 0;
  for (const [fx, groups] of Object.entries(FIXTURES)) for (const kind of kinds) for (const ans of answers) {
    const grouped = fx === 'grouped';
    const spec = { kind, family: 'all', method: 'holm-sidak', grouped, cells: grouped ? [[4, 4], [4, 4]] : undefined };
    for (const f of A.checks(A.profile(groups, { sampleIds: ['x', 'x'] }), spec, ans)) { n++; if (/planned/i.test(f.lead + f.text)) return false; }
  }
  return n > 300;
});
check('checks: unequal SDs point to Welch’s ANOVA only after one-way ANOVA assuming equal SDs, and say nothing more once it is chosen', () => {
  const u = A.profile(FIXTURES.unequal), sp = `Spreads differ (variance ratio ${u.varianceRatio.toFixed(1)}) and group sizes are unequal: an ANOVA that pools the SDs, and its comparisons, can mislead.`;
  const t = (kind, extra = {}) => A.checks(u, Object.assign({ kind, family: 'all', method: 'holm-sidak' }, extra)).find((x) => x.id === 'unequal-sd').text;
  return t('anova') === sp + ' Choose “Don’t assume equal SDs” (Welch’s ANOVA) under Standard deviations.' && t('anova', { equalSD: true }) === t('anova')
    && t('anova', { equalSD: false, method: 'dunnett-t3' }) === sp && t('kruskal') === sp && t('perm-anova') === sp;
});
check('checks: the Grouped small-n sentence names the Scheirer-Ray-Hare test', () =>
  A.checks(A.profile(FIXTURES.grouped), { kind: 'twoway', grouped: true }).find((x) => x.id === 'small-n').text.endsWith(' For two factors, MinaStat’s rank-based test (Scheirer-Ray-Hare) does not assume normality but can miss effects when the other factor also has an effect; for two-way ANOVA, give outside evidence of normality in the paper.'));
// Family floors against the engine on ordered, completely separated groups (group g above g - 1).
const ordered = (n, k = 4) => seq(k, 0).map((g) => ({ name: 'G' + g, values: seq(n).map((r) => g * 100 + r * (g + 1)) }));
for (const n of [3, 4, 5]) for (const family of ['all', 'control']) {
  const opts = family === 'control' ? { family: 'control', control: 0 } : {};
  const ns = [n, n, n, n], base = Object.assign({ ns, family, control: 0, method: 'holm-sidak' });
  check(`floor: ${n} per group, ${family === 'all' ? 'every pair' : 'each vs a control'}: Mann-Whitney per pair equals T.pairwiseRankPosthoc on separated groups`, () =>
    relNear(A.floor(Object.assign({ kind: 'kruskal', pairtest: 'mannwhitney' }, base)).smallestAdjusted, minP(T.pairwiseRankPosthoc(ordered(n), 'holm-sidak', opts)), 1e-12));
  check(`floor: ${n} per group, ${family === 'all' ? 'every pair' : 'each vs a control'}: permutation per pair equals T.permPosthoc on separated groups`, () =>
    relNear(A.floor(Object.assign({ kind: 'perm-anova' }, base)).smallestAdjusted, minP(T.permPosthoc(ordered(n), 'holm-sidak', opts)), 1e-12));
  check(`floor: ${n} per group, ${family === 'all' ? 'every pair' : 'each vs a control'}: Friedman's Wilcoxon per pair equals T.pairwiseRankPosthoc(paired) on separated columns`, () =>
    relNear(A.floor(Object.assign({ kind: 'friedman', pairtest: 'wilcoxon' }, base)).smallestAdjusted, minP(T.pairwiseRankPosthoc(ordered(n), 'holm-sidak', Object.assign({ paired: true }, opts))), 1e-12));
}

// Multiple t tests: floor({ kind: 'multi-t' }) against T.multipleTests on separated rows.
const ROW_TESTS_FLOOR = ['mannwhitney', 'wilcoxon', 'perm-welch', 'perm-paired'];
const MATCHED = (t) => t === 'wilcoxon' || t === 'perm-paired' || t === 'paired';
const sepRow = (test, n1, n2, label) => (MATCHED(test)
  ? { label, aName: 'A', bName: 'B', a: seq(n1), b: seq(n1).map((v, i) => v + 10 + i) }
  : { label, aName: 'A', bName: 'B', a: seq(n1), b: seq(n2, 101) });
const engineMin = (items, test, correction) => { const r = T.multipleTests(items, { test, correction }); return { p: Math.min(...r.rows.filter((x) => !x.error).map((x) => x.p)), tested: r.tested }; };
check('multi-t: the floor equals the smallest adjusted P of T.multipleTests on separated rows (3, 4, 5 per group; 1, 2, 6, 10 rows; every row correction; four row tests)', () =>
  ROW_TESTS_FLOOR.every((test) => [3, 4, 5].every((n) => [1, 2, 6, 10].every((m) => A.ROW_CORRECTIONS.every((correction) => {
    const items = seq(m).map((i) => sepRow(test, n, n, 'R' + i)), e = engineMin(items, test, correction);
    const f = A.floor({ kind: 'multi-t', pairtest: test, method: correction, rows: items.map(() => [n, n]) });
    return f.comparisons === e.tested && relNear(f.smallestAdjusted, e.p, 1e-12);
  })))));
check('multi-t: with unequal sizes each row keeps its own floor (rows of 3 vs 4, 4 vs 5, 5 vs 5)', () => ROW_TESTS_FLOOR.every((test) => A.ROW_CORRECTIONS.every((correction) => {
  const sizes = [[3, 4], [4, 5], [5, 5]], items = sizes.map(([x, y], i) => sepRow(test, x, y, 'R' + i)), e = engineMin(items, test, correction);
  const f = A.floor({ kind: 'multi-t', pairtest: test, method: correction, rows: A.rowsProfile(items, test).floorRows });
  return f.comparisons === e.tested && relNear(f.smallestAdjusted, e.p, 1e-12);
})));
check('multi-t: a row the engine cannot test leaves the family (permutation test with one value in a group)', () => {
  const items = [sepRow('perm-welch', 4, 4, 'R1'), { label: 'R2', aName: 'A', bName: 'B', a: [5, '', null], b: [1, 2, 3] }, sepRow('perm-welch', 4, 4, 'R3')];
  const e = T.multipleTests(items, { test: 'perm-welch', correction: 'bonferroni' }), rp = A.rowsProfile(items, 'perm-welch');
  const f = A.floor({ kind: 'multi-t', pairtest: 'perm-welch', method: 'bonferroni', rows: [[4, 4], [1, 3], [4, 4]] });
  return e.tested === 2 && rp.tested === 2 && f.comparisons === 2 && relNear(f.smallestAdjusted, Math.min(...e.rows.filter((x) => !x.error).map((x) => x.p)), 1e-12)
    && J(rp.floorRows) === J([[4, 4], [4, 4]]);
});
check('multi-t: rowsProfile says which rows the engine tests, for every row test', () => {
  const rowsFor = [
    { label: 'ok', a: [1, 2, 3, 4], b: [5, 7, 6, 9] }, { label: 'one each', a: [1, '', ''], b: ['', 2, ''] },
    { label: 'no spread', a: [3, 3, 3], b: [3, 3, 3] }, { label: 'one side flat', a: [1, 1, 1], b: [2, 3, 4] },
    { label: 'same diffs', a: [1, 2, 3], b: [2, 3, 4] }, { label: 'zero diffs', a: [1, 2, 3], b: [1, 2, 3] }, { label: 'empty', a: ['', ''], b: [1, 2] },
  ];
  return ['welch', 'student', 'paired', 'mannwhitney', 'wilcoxon', 'perm-welch', 'perm-paired'].every((test) => {
    const e = T.multipleTests(rowsFor, { test, correction: 'none' }), rp = A.rowsProfile(rowsFor, test);
    return rp.rows.every((r, i) => r.testable === !e.rows[i].error) && rp.tested === e.tested;
  });
});
check('multi-t: no floor for Welch’s, Student’s and the paired t test (the rank and permutation row tests have one)', () => ['welch', 'student', 'paired'].every((test) => A.floor({ kind: 'multi-t', pairtest: test, method: 'holm-sidak', rows: [[3, 3], [4, 4]] }) === null)
  && ROW_TESTS_FLOOR.every((test) => A.floor({ kind: 'multi-t', pairtest: test, method: 'holm-sidak', rows: [[3, 3], [4, 4]] }) !== null));
check('multi-t: maxRows with Mann-Whitney and Holm-Šídák is 0 at 3 per group, 1 at 4 and the engine’s count at 5', () => {
  const engineMax = (n) => { let best = 0; for (let m = 1; m <= 30; m++) { const items = seq(m).map((i) => sepRow('mannwhitney', n, n, 'R' + i)); if (engineMin(items, 'mannwhitney', 'holm-sidak').p < 0.05) best = m; } return best; };
  const mr = (n) => A.floor({ kind: 'multi-t', pairtest: 'mannwhitney', method: 'holm-sidak', rows: [[n, n]] }).maxRows;
  return mr(3) === 0 && mr(4) === 1 && mr(5) === engineMax(5) && engineMax(5) === 6;
});
check('multi-t: maxRows equals a row-by-row search with the engine’s correction, every correction (capped at MAX_ROWS_SEARCH)', () => [3, 4, 5, 6].every((n) => A.ROW_CORRECTIONS.every((correction) => {
  const p = A.floor({ kind: 'mannwhitney', ns: [n, n] }).rawFloor;
  let linear = 0;
  for (let m = 1; m <= A.MAX_ROWS_SEARCH; m++) if (Math.min(...T.adjustP(Array(m).fill(p), correction)) < 0.05) linear = m; else break;
  const f = A.floor({ kind: 'multi-t', pairtest: 'mannwhitney', method: correction, rows: [[n, n]] });
  return f.maxRows === linear && f.maxRowsCapped === (linear === A.MAX_ROWS_SEARCH);
})));
check('multi-t: rowsProfile reports sizes, complete pairs, rows without spread and unequal-SD rows', () => {
  const items = [{ label: 'R1', aName: 'Veh', bName: 'Drug', a: [1, 2, '', 4], b: [3, 5, 6, ''] }, { label: 'R2', aName: 'Veh', bName: 'Drug', a: [7, 7, 7], b: [1, 2, 3] },
    { label: 'R3', aName: 'Veh', bName: 'Drug', a: [1, 2, 3, 4, 5, 6], b: [10, 30, 20] }];
  const u = A.rowsProfile(items, 'welch'), m = A.rowsProfile(items, 'paired');
  return u.matched === false && J(u.rows.map((r) => [r.n1, r.n2, r.pairs])) === J([[3, 3, null], [3, 3, null], [6, 3, null]]) && u.nMin === 3 && u.nMax === 6
    && J(u.constantRows) === J(['R2']) && J(u.rows[1].constantGroups) === J(['Veh']) && J(u.unequalSdRows) === J(['R3']) && u.tested === 3 && J(u.floorRows) === J([[3, 3], [3, 3], [6, 3]])
    && m.matched === true && J(m.rows.map((r) => r.pairs)) === J([2, 3, 3]) && m.nMin === 2 && m.nMax === 3;
});
const gridItems = (rows, reps, test) => seq(rows).map((i) => (MATCHED(test)
  ? { label: 'Row ' + i, aName: 'A', bName: 'B', a: seq(reps).map((v) => v * 1.3 + i), b: seq(reps).map((v) => v * 1.7 + i + 0.4) }
  : { label: 'Row ' + i, aName: 'A', bName: 'B', a: seq(reps).map((v) => v * 1.3 + i), b: seq(reps).map((v) => v * 1.9 + i + 5) }));
const mt = (rows, reps, test, method = 'holm-sidak', ans) => A.checks(A.rowsProfile(gridItems(rows, reps, test), test), { kind: 'multi-t', pairtest: test, method }, ans);
check('multi-t checks: 6 rows × 3 replicates, Mann-Whitney: small-n:care floor:cannot', () => ids(mt(6, 3, 'mannwhitney')) === 'small-n:care floor:cannot');
check('multi-t checks: 6 rows × 3 replicates, Welch: small-n:care only (no floor for a t test)', () => ids(mt(6, 3, 'welch')) === 'small-n:care');
check('multi-t checks: 6 rows × 4 replicates, Mann-Whitney, one row ticked: small-n:care floor:info', () => {
  const items = gridItems(6, 4, 'mannwhitney').slice(0, 1);
  return ids(A.checks(A.rowsProfile(items, 'mannwhitney'), { kind: 'multi-t', pairtest: 'mannwhitney', method: 'holm-sidak' })) === 'small-n:care floor:info';
});
check('multi-t checks: the floor line quotes the engine (6 rows × 3, Mann-Whitney, Holm-Šídák)', () => {
  const f = mt(6, 3, 'mannwhitney').find((x) => x.id === 'floor'), e = engineMin(seq(6).map((i) => sepRow('mannwhitney', 3, 3, 'R' + i)), 'mannwhitney', 'holm-sidak');
  return f.lead === 'Cannot reach P < 0.05 here:' && f.text === ` Mann-Whitney test for each row, 6 rows tested (Holm-Šídák). Smallest possible P ${A.fmtP(e.p)}, however large the difference. With outside evidence of normality, Welch’s t test for each row can.`;
});
check('multi-t checks: with 4 per group the floor line says at most 1 row could reach it; matched tests name the paired t test', () => {
  const f = mt(6, 4, 'mannwhitney').find((x) => x.id === 'floor'), w = mt(6, 4, 'wilcoxon').find((x) => x.id === 'floor');
  return f.text.includes(' With this correction at most 1 row could reach it. ') && w.level === 'cannot' && w.text.endsWith(' With outside evidence of normality, a paired t test for each row can.') && /^ Wilcoxon matched-pairs test for each row, 6 rows tested/.test(w.text);
});
check('multi-t checks: small-n and mid-n name values per group in a row, or pairs per row', () => {
  const s = mt(2, 4, 'welch').find((x) => x.id === 'small-n').text, p = mt(2, 4, 'paired').find((x) => x.id === 'small-n').text, mid = mt(2, 7, 'welch').find((x) => x.id === 'mid-n');
  return s.startsWith('With 4 values per group in a row the data cannot show') && p.startsWith('With 4 pairs per row the data cannot show') && mid
    && mid.text === 'With 7–9 values per group in a row, if you use a t test for each row, the report adds the AHA limitation sentence.' && !mt(2, 10, 'welch').length;
});
check('multi-t checks: unequal-SD rows are a caution only for Student’s t test', () => {
  const items = [{ label: 'R1', a: [1, 2, 3, 4, 5, 6], b: [10, 30, 20] }, { label: 'R2', a: [1, 2, 3], b: [4, 5, 6] }];
  const s = A.checks(A.rowsProfile(items, 'student'), { kind: 'multi-t', pairtest: 'student', method: 'holm-sidak' }).find((x) => x.id === 'unequal-sd');
  return s && s.level === 'care' && s.text === '1 row has unequal n and a variance ratio above 1.5: R1. Student’s t test assumes equal SDs and can mislead there; Welch’s t test does not assume equal SDs.'
    && !A.checks(A.rowsProfile(items, 'welch'), { kind: 'multi-t', pairtest: 'welch', method: 'holm-sidak' }).some((x) => x.id === 'unequal-sd');
});
check('multi-t checks: rows with a group without spread are named', () => {
  const items = [{ label: 'Liver', a: [100, 100, 100], b: [120, 131, 118] }, { label: 'Heart', a: [1, 2, 3], b: [4, 5, 6] }];
  const f = A.checks(A.rowsProfile(items, 'welch'), { kind: 'multi-t', pairtest: 'welch', method: 'holm-sidak' }).find((x) => x.id === 'constant-group');
  return f && f.level === 'care' && f.text.startsWith('In 1 row a group has no spread (all its values are equal): Liver.');
});

// Scheirer-Ray-Hare: each effect's floor is the engine's P on the arrangement that maximizes H.
function srhBrute(sizes) {
  const a = sizes.length, b = sizes[0].length, cells = [];
  for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) cells.push([i, j, sizes[i][j]]);
  const N = cells.reduce((s, c) => s + c[2], 0), put = cells.map(() => []), best = [];
  (function rec(r) {
    if (r > N) {
      const g = Array.from({ length: a }, () => Array.from({ length: b }, () => []));
      cells.forEach(([i, j], q) => { g[i][j] = put[q]; });
      const res = T.scheirerRayHare(g);
      if (!res.error) res.effects.forEach((e, k) => { if (best[k] == null || e.p < best[k]) best[k] = e.p; });
      return;
    }
    for (let q = 0; q < cells.length; q++) if (put[q].length < cells[q][2]) { put[q].push(r); rec(r + 1); put[q].pop(); }
  })(1);
  return best;
}
for (const sizes of [[[2, 2], [2, 2]], [[2, 2], [2, 3]], [[2, 2], [3, 3]]]) {
  check(`srh: every effect's floor equals the smallest P over every arrangement of the ranks, cells ${J(sizes)}`, () => {
    const best = srhBrute(sizes), f = A.floor({ kind: 'srh', cells: sizes });
    return f.effects.length === 3 && J(f.effects.map((e) => e.effect)) === J(['rows', 'columns', 'interaction'])
      && f.effects.every((e, k) => e.how === 'engine' && relNear(e.smallest, best[k], 1e-12)) && f.smallestAdjusted === Math.min(...best) && f.comparisons === 0 && f.how === 'engine';
  });
}
const fillBy = (sizes, order) => { const g = sizes.map((row) => row.map(() => [])); let r = 1; order.forEach(([i, j]) => { for (let q = 0; q < sizes[i][j]; q++) g[i][j].push(r++); }); return g; };
check('srh: balanced 2 × 2 with 4 per cell: rows, columns and crossed arrangements give the floor through T.scheirerRayHare directly', () => {
  const s = [[4, 4], [4, 4]], f = A.floor({ kind: 'srh', cells: s });
  const rows = T.scheirerRayHare(fillBy(s, [[0, 0], [0, 1], [1, 0], [1, 1]])).effects[0].p;
  const cols = T.scheirerRayHare(fillBy(s, [[0, 0], [1, 0], [0, 1], [1, 1]])).effects[1].p;
  const inter = T.scheirerRayHare(fillBy(s, [[0, 0], [1, 1], [0, 1], [1, 0]])).effects[2].p;
  return relNear(f.effects[0].smallest, rows, 1e-12) && relNear(f.effects[1].smallest, cols, 1e-12) && relNear(f.effects[2].smallest, inter, 1e-12);
});
check('srh: balanced 2 × 3 with 8 per cell: rows and columns from separated levels, the interaction not computed', () => {
  const s = [[8, 8, 8], [8, 8, 8]], f = A.floor({ kind: 'srh', cells: s });
  const rows = T.scheirerRayHare(fillBy(s, [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]])).effects[0].p;
  const cols = T.scheirerRayHare(fillBy(s, [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2], [1, 2]])).effects[1].p;
  return relNear(f.effects[0].smallest, rows, 1e-12) && relNear(f.effects[1].smallest, cols, 1e-12) && f.effects[2].smallest === null && f.effects[2].how === 'not computed';
});
check('srh: unequal cells outside the verified range are not computed, never guessed; one value per cell has no interaction', () => {
  const u = A.floor({ kind: 'srh', cells: [[4, 5], [5, 5]] }), one = A.floor({ kind: 'srh', cells: [[1, 1, 1], [1, 1, 1]] });
  return u.effects.every((e) => e.smallest === null && e.how === 'not computed') && u.smallestAdjusted === null && u.reachable === false
    && J(one.effects.map((e) => e.effect)) === J(['rows', 'columns']) && one.effects.every((e) => e.smallest != null)
    && A.floor({ kind: 'srh', cells: [[3]] }) === null;
});
check('srh: 2 × 3 with 8 per cell takes under 20 ms (cache cleared; median of 5)', () => {
  const times = [];
  let f = null;
  for (let r = 0; r < 5; r++) { A.clearFloorCache(); const t0 = process.hrtime.bigint(); f = A.floor({ kind: 'srh', cells: [[8, 8, 8], [8, 8, 8]] }); times.push(Number(process.hrtime.bigint() - t0) / 1e6); }
  return f && f.effects[0].smallest != null && times.sort((a, b) => a - b)[2] < 20;
});
check('srh checks: the 2 × 2 Grouped fixture, 4 per cell: small-n:care, the three srh findings, floor:info, with each effect’s P from the engine', () => {
  const fs = A.checks(A.profile(FIXTURES.grouped), { kind: 'srh', grouped: true, cells: [[4, 4], [4, 4]] }), fl = fs.find((x) => x.id === 'floor');
  const e = A.floor({ kind: 'srh', cells: [[4, 4], [4, 4]] }).effects.map((x) => A.fmtP(x.smallest));
  return ids(fs) === 'small-n:care srh-power:care srh-interaction:care srh-logs:info floor:info' && fs[0].text.endsWith('MinaStat’s rank-based test (Scheirer-Ray-Hare) does not assume normality but can miss effects when the other factor also has an effect; for two-way ANOVA, give outside evidence of normality in the paper.')
    && fl.text === `Scheirer-Ray-Hare test at these cell sizes, smallest possible P: the row factor ${e[0]}, the column factor ${e[1]}, the interaction ${e[2]}. The test compares each effect’s H with a chi-square distribution.`;
});
check('srh checks: 2 × 2 with 1 per cell cannot reach P < 0.05 for any effect', () => {
  const pr = A.profile(mkGroups([[1], [3], [5], [7]])), f = A.checks(pr, { kind: 'srh', grouped: true, cells: [[1, 1], [1, 1]] }).find((x) => x.id === 'floor');
  return f && f.level === 'cannot' && f.lead === 'Cannot reach P < 0.05 here:' && /however large the difference/.test(f.text);
});
check('checks: every m2c finding has the documented shape and refs that resolve; care and cannot cite at least one', () => {
  const fs = [].concat(mt(6, 3, 'mannwhitney'), mt(6, 4, 'wilcoxon'), mt(2, 7, 'welch'), mt(6, 3, 'perm-welch', 'none', { normalEvidence: 'lognormal' }),
    A.checks(A.rowsProfile([{ label: 'R1', a: [1, 2, 3, 4, 5, 6], b: [10, 30, 20] }, { label: 'R2', a: [5, 5, 5], b: [1, 2, 3] }], 'student'), { kind: 'multi-t', pairtest: 'student', method: 'holm' }),
    A.checks(A.profile(FIXTURES.grouped), { kind: 'srh', grouped: true, cells: [[4, 4], [4, 4]] }), A.checks(A.profile(mkGroups([[1], [3], [5], [7]])), { kind: 'srh', grouped: true, cells: [[1, 1], [1, 1]] }));
  return fs.length >= 12 && new Set(fs.map((f) => f.id)).size >= 5 && fs.every((f) => J(Object.keys(f)) === J(['id', 'level', 'lead', 'text', 'refs'])
    && !/<[a-z/!]/i.test(f.lead + f.text) && !/planned|undefined|NaN/.test(f.lead + f.text) && f.refs.every((r) => G.REFERENCES[r]) && (f.level === 'info' || f.refs.length > 0));
});

// ---- m3a: the data-aware recommendation (StatAdvice.recommend, methodRoles; plan T3.1, T3.2, T3.4) ----
const C = require('../js/stats-core.js');
const REC_TIERS = ['recommended', 'acceptable', 'care', 'cannot', 'avoid'];
// Values with normal scores inside each group (no departure on the residual check), no ties.
const normalScores = (n) => seq(n).map((i) => C.normalInv((i - 0.375) / (n + 0.25)));
const synthGroups = (n, k) => seq(k, 0).map((g) => ({ name: 'G' + g, values: normalScores(n).map((z) => +(10 * g + z * (1 + 0.1 * g) + 0.001 * g).toFixed(6)) }));
const COLUMN_KINDS = (k) => (k === 1 ? ['onesample-t', 'wilcoxon', 'normality', 'grubbs', 'descriptive']
  : k === 2 ? ['unpaired-t', 'mannwhitney', 'paired-t', 'wilcoxon', 'perm-t', 'perm-paired', 'variance', 'normality', 'grubbs', 'descriptive']
    : ['anova', 'kruskal', 'rm-anova', 'friedman', 'unpaired-t', 'mannwhitney', 'paired-t', 'wilcoxon', 'perm-anova', 'perm-t', 'perm-paired', 'variance', 'normality', 'grubbs', 'descriptive']);
const GROUPED_KINDS = ['twoway', 'multi-t', 'srh', 'normality', 'grubbs', 'descriptive'];
const FAMILY_CHOICE = { all: { family: 'all' }, control: { family: 'control', control: 0 }, one: { family: 'custom', pairs: [[0, 1]] }, two: { family: 'custom', pairs: [[0, 1], [0, 2]] } };
const FAMILY_WORDS = { all: 'every pair', control: 'each vs a control', one: 'one chosen pair', two: 'two chosen pairs' };
const columnDesign = (groups, extra = {}) => Object.assign({ tableType: 'column', kinds: COLUMN_KINDS(groups.length), profile: A.profile(groups), matchedRows: null }, extra);
const tierOf = (r, kind) => (r.tiers[kind] ? r.tiers[kind].tier : 'none');

// T3.1 check matrix: n × groups × answer × family → star and the tiers of the parametric, rank and
// permutation tests (written from plan §3.2 and the §3.3 floors; see the comment in each block).
// Two groups: Mann-Whitney and the permutation t test reach P < 0.05 from 4 per group (3: 0.100).
// Four groups: the rank route (best of Dunn's and the per-pair test) reaches it at every size and
// family here; the permutation test of each pair never at 3, at 4 only for one chosen pair
// (0.029; every pair 0.16, vs a control 0.083, two chosen pairs 0.056), always from 5.
// Rule a overrides a rank or permutation test's "Also acceptable" with "Cannot reach P < 0.05 here"
// when its floor rules it out (see the m3a record).
const REC_MATRIX = `
3 2 unsure all - care cannot cannot
3 2 unsure control - care cannot cannot
3 2 unsure one - care cannot cannot
3 2 unsure two - care cannot cannot
3 2 normal all unpaired-t recommended cannot cannot
3 2 normal control unpaired-t recommended cannot cannot
3 2 normal one unpaired-t recommended cannot cannot
3 2 normal two unpaired-t recommended cannot cannot
3 2 lognormal all unpaired-t recommended cannot cannot
3 2 lognormal control unpaired-t recommended cannot cannot
3 2 lognormal one unpaired-t recommended cannot cannot
3 2 lognormal two unpaired-t recommended cannot cannot
3 4 unsure all kruskal care recommended cannot
3 4 unsure control kruskal care recommended cannot
3 4 unsure one kruskal care recommended cannot
3 4 unsure two kruskal care recommended cannot
3 4 normal all anova recommended acceptable cannot
3 4 normal control anova recommended acceptable cannot
3 4 normal one anova recommended acceptable cannot
3 4 normal two anova recommended acceptable cannot
3 4 lognormal all anova recommended care cannot
3 4 lognormal control anova recommended care cannot
3 4 lognormal one anova recommended care cannot
3 4 lognormal two anova recommended care cannot
4 2 unsure all mannwhitney care recommended acceptable
4 2 unsure control mannwhitney care recommended acceptable
4 2 unsure one mannwhitney care recommended acceptable
4 2 unsure two mannwhitney care recommended acceptable
4 2 normal all unpaired-t recommended acceptable acceptable
4 2 normal control unpaired-t recommended acceptable acceptable
4 2 normal one unpaired-t recommended acceptable acceptable
4 2 normal two unpaired-t recommended acceptable acceptable
4 2 lognormal all unpaired-t recommended care acceptable
4 2 lognormal control unpaired-t recommended care acceptable
4 2 lognormal one unpaired-t recommended care acceptable
4 2 lognormal two unpaired-t recommended care acceptable
4 4 unsure all kruskal care recommended cannot
4 4 unsure control kruskal care recommended cannot
4 4 unsure one kruskal care recommended acceptable
4 4 unsure two kruskal care recommended cannot
4 4 normal all anova recommended acceptable cannot
4 4 normal control anova recommended acceptable cannot
4 4 normal one anova recommended acceptable acceptable
4 4 normal two anova recommended acceptable cannot
4 4 lognormal all anova recommended care cannot
4 4 lognormal control anova recommended care cannot
4 4 lognormal one anova recommended care acceptable
4 4 lognormal two anova recommended care cannot
5 2 unsure all mannwhitney care recommended acceptable
5 2 unsure control mannwhitney care recommended acceptable
5 2 unsure one mannwhitney care recommended acceptable
5 2 unsure two mannwhitney care recommended acceptable
5 2 normal all unpaired-t recommended acceptable acceptable
5 2 normal control unpaired-t recommended acceptable acceptable
5 2 normal one unpaired-t recommended acceptable acceptable
5 2 normal two unpaired-t recommended acceptable acceptable
5 2 lognormal all unpaired-t recommended care acceptable
5 2 lognormal control unpaired-t recommended care acceptable
5 2 lognormal one unpaired-t recommended care acceptable
5 2 lognormal two unpaired-t recommended care acceptable
5 4 unsure all kruskal care recommended acceptable
5 4 unsure control kruskal care recommended acceptable
5 4 unsure one kruskal care recommended acceptable
5 4 unsure two kruskal care recommended acceptable
5 4 normal all anova recommended acceptable acceptable
5 4 normal control anova recommended acceptable acceptable
5 4 normal one anova recommended acceptable acceptable
5 4 normal two anova recommended acceptable acceptable
5 4 lognormal all anova recommended care acceptable
5 4 lognormal control anova recommended care acceptable
5 4 lognormal one anova recommended care acceptable
5 4 lognormal two anova recommended care acceptable
6 2 unsure all unpaired-t recommended acceptable acceptable
6 2 unsure control unpaired-t recommended acceptable acceptable
6 2 unsure one unpaired-t recommended acceptable acceptable
6 2 unsure two unpaired-t recommended acceptable acceptable
6 2 normal all unpaired-t recommended acceptable acceptable
6 2 normal control unpaired-t recommended acceptable acceptable
6 2 normal one unpaired-t recommended acceptable acceptable
6 2 normal two unpaired-t recommended acceptable acceptable
6 2 lognormal all unpaired-t recommended care acceptable
6 2 lognormal control unpaired-t recommended care acceptable
6 2 lognormal one unpaired-t recommended care acceptable
6 2 lognormal two unpaired-t recommended care acceptable
6 4 unsure all anova recommended acceptable acceptable
6 4 unsure control anova recommended acceptable acceptable
6 4 unsure one anova recommended acceptable acceptable
6 4 unsure two anova recommended acceptable acceptable
6 4 normal all anova recommended acceptable acceptable
6 4 normal control anova recommended acceptable acceptable
6 4 normal one anova recommended acceptable acceptable
6 4 normal two anova recommended acceptable acceptable
6 4 lognormal all anova recommended care acceptable
6 4 lognormal control anova recommended care acceptable
6 4 lognormal one anova recommended care acceptable
6 4 lognormal two anova recommended care acceptable
10 2 unsure all unpaired-t recommended acceptable acceptable
10 2 unsure control unpaired-t recommended acceptable acceptable
10 2 unsure one unpaired-t recommended acceptable acceptable
10 2 unsure two unpaired-t recommended acceptable acceptable
10 2 normal all unpaired-t recommended acceptable acceptable
10 2 normal control unpaired-t recommended acceptable acceptable
10 2 normal one unpaired-t recommended acceptable acceptable
10 2 normal two unpaired-t recommended acceptable acceptable
10 2 lognormal all unpaired-t recommended acceptable acceptable
10 2 lognormal control unpaired-t recommended acceptable acceptable
10 2 lognormal one unpaired-t recommended acceptable acceptable
10 2 lognormal two unpaired-t recommended acceptable acceptable
10 4 unsure all anova recommended acceptable acceptable
10 4 unsure control anova recommended acceptable acceptable
10 4 unsure one anova recommended acceptable acceptable
10 4 unsure two anova recommended acceptable acceptable
10 4 normal all anova recommended acceptable acceptable
10 4 normal control anova recommended acceptable acceptable
10 4 normal one anova recommended acceptable acceptable
10 4 normal two anova recommended acceptable acceptable
10 4 lognormal all anova recommended acceptable acceptable
10 4 lognormal control anova recommended acceptable acceptable
10 4 lognormal one anova recommended acceptable acceptable
10 4 lognormal two anova recommended acceptable acceptable
20 2 unsure all unpaired-t recommended acceptable acceptable
20 2 unsure control unpaired-t recommended acceptable acceptable
20 2 unsure one unpaired-t recommended acceptable acceptable
20 2 unsure two unpaired-t recommended acceptable acceptable
20 2 normal all unpaired-t recommended acceptable acceptable
20 2 normal control unpaired-t recommended acceptable acceptable
20 2 normal one unpaired-t recommended acceptable acceptable
20 2 normal two unpaired-t recommended acceptable acceptable
20 2 lognormal all unpaired-t recommended acceptable acceptable
20 2 lognormal control unpaired-t recommended acceptable acceptable
20 2 lognormal one unpaired-t recommended acceptable acceptable
20 2 lognormal two unpaired-t recommended acceptable acceptable
20 4 unsure all anova recommended acceptable acceptable
20 4 unsure control anova recommended acceptable acceptable
20 4 unsure one anova recommended acceptable acceptable
20 4 unsure two anova recommended acceptable acceptable
20 4 normal all anova recommended acceptable acceptable
20 4 normal control anova recommended acceptable acceptable
20 4 normal one anova recommended acceptable acceptable
20 4 normal two anova recommended acceptable acceptable
20 4 lognormal all anova recommended acceptable acceptable
20 4 lognormal control anova recommended acceptable acceptable
20 4 lognormal one anova recommended acceptable acceptable
20 4 lognormal two anova recommended acceptable acceptable
`.trim().split('\n').map((line) => line.split(' '));
check('recommend matrix: the table covers n 3, 4, 5, 6, 10, 20 × 2 and 4 groups × 3 answers × 4 families (144 rows)', () => REC_MATRIX.length === 144);
for (const [n, k, ans, fam, star, tp, tr, tm] of REC_MATRIX) {
  const two = k === '2', par = two ? 'unpaired-t' : 'anova', rank = two ? 'mannwhitney' : 'kruskal', perm = two ? 'perm-t' : 'perm-anova';
  check(`recommend matrix: ${n} per group, ${k} groups, ${ans}, ${FAMILY_WORDS[fam]} → star ${star === '-' ? 'none' : star}; ${par} ${tp}, ${rank} ${tr}, ${perm} ${tm}`, () => {
    const groups = synthGroups(+n, +k), pr = A.profile(groups);
    if (+n >= 6 && +n < 10 && !(pr.residualNormality == null || pr.residualNormality.p >= 0.05)) return false; // the fixture shows no departure
    const r = A.recommend(columnDesign(groups, FAMILY_CHOICE[fam]), { normalEvidence: ans });
    return (r.star || '-') === star && tierOf(r, par) === tp && tierOf(r, rank) === tr && tierOf(r, perm) === tm;
  });
}
check('recommend: two groups of 3, Not sure: nothing is starred; both routes show their smallest possible P', () => {
  const r = A.recommend(columnDesign(FIXTURES.two3));
  return r.star === null && r.tiers.mannwhitney.tier === 'cannot' && r.tiers['perm-t'].tier === 'cannot'
    && r.tiers.mannwhitney.why === 'Smallest possible P 0.100 at these group sizes, however large the difference.'
    && r.tiers['unpaired-t'].tier === 'care' && r.tiers['unpaired-t'].why === 'Needs outside evidence of normality at this group size.';
});
check('recommend: four groups of 4, every pair: Kruskal-Wallis starred (Dunn’s reaches P < 0.05, Mann-Whitney per pair does not)', () => {
  const r = A.recommend(columnDesign(FIXTURES.four4, { family: 'all', method: 'holm-sidak' }));
  const dunn = A.floor({ kind: 'kruskal', ns: [4, 4, 4, 4], family: 'all', method: 'holm-sidak', pairtest: 'dunn' });
  const mw = A.floor({ kind: 'kruskal', ns: [4, 4, 4, 4], family: 'all', method: 'holm-sidak', pairtest: 'mannwhitney' });
  return r.star === 'kruskal' && r.tiers.kruskal.tier === 'recommended' && r.tiers.kruskal.why === 'Does not assume normality, and can reach P < 0.05 at this size.'
    && dunn.reachable && !mw.reachable && r.tiers['perm-anova'].tier === 'cannot' && r.tiers['perm-anova'].why === `Smallest possible P ${A.fmtP(mw.smallestAdjusted)} at these group sizes, however large the difference.`;
});
check('recommend: four groups of 4, two chosen pairs: Kruskal-Wallis starred (Dunn’s reachable, the per-pair tests not)', () => {
  const r = A.recommend(columnDesign(FIXTURES.four4, FAMILY_CHOICE.two));
  return r.star === 'kruskal' && r.tiers['perm-anova'].tier === 'cannot'
    && A.floor({ kind: 'kruskal', ns: [4, 4, 4, 4], family: 'custom', pairs: [[0, 1], [0, 2]], method: 'sidak', pairtest: 'dunn' }).reachable
    && !A.floor({ kind: 'kruskal', ns: [4, 4, 4, 4], family: 'custom', pairs: [[0, 1], [0, 2]], method: 'sidak', pairtest: 'mannwhitney' }).reachable;
});
check('recommend: 3 vs 4 values: Mann-Whitney cannot reach P < 0.05, the permutation t test is starred', () => {
  const r = A.recommend(columnDesign(mkGroups([[1.2, 2.3, 3.1], [4.4, 5.2, 6.9, 7.5]])));
  return r.star === 'perm-t' && r.tiers['perm-t'].tier === 'recommended' && r.tiers['perm-t'].why === 'Compares means without assuming normality, and can reach P < 0.05 at this size.'
    && r.tiers.mannwhitney.tier === 'cannot' && r.tiers.mannwhitney.why === 'Smallest possible P 0.057 at these group sizes, however large the difference.';
});
check('recommend: rule a reasons name the case (10 or more; 6–9 without departure; outside evidence)', () => {
  const big = A.recommend(columnDesign(synthGroups(10, 2))).tiers['unpaired-t'].why, mid = A.recommend(columnDesign(synthGroups(6, 2))).tiers['unpaired-t'].why;
  const out = A.recommend(columnDesign(synthGroups(4, 2)), { normalEvidence: 'normal' }).tiers['unpaired-t'].why;
  return big === 'With 10 or more per group, the standard test for comparing means.'
    && mid === 'The residual normality check shows no departure; with 6–9 per group the report adds the AHA limitation sentence.'
    && out === 'Your outside evidence supports normality; with fewer than 10 per group the report adds the AHA limitation sentence.';
});
check('recommend: rule b (log-normal, below 10): the parametric test on log values, rank Use with care', () => {
  const r = A.recommend(columnDesign(synthGroups(5, 4)), { normalEvidence: 'lognormal' });
  return r.star === 'anova' && r.tiers.anova.why === 'On log values: choose Distribution: Lognormal in its options, which runs the ANOVA on the logarithms.'
    && r.tiers.kruskal.tier === 'care' && r.tiers.kruskal.why === 'Consider logs first: log-normal values are usually analysed on the log scale rather than with ranks.' && r.tiers['perm-anova'].tier === 'acceptable';
});
check('checks and recommend: for two groups, log-normal values point to Distribution: Lognormal (the lognormal t test), not to a log-transformed copy', () => {
  const t = A.checks(four4(), { kind: 'unpaired-t' }, { normalEvidence: 'lognormal' }).find((f) => f.id === 'small-n').text;
  const r = A.recommend(columnDesign(synthGroups(4, 2)), { normalEvidence: 'lognormal' });
  return t.endsWith(' For values known to be log-normal, analyse the logarithms: choose Distribution: Lognormal below, which runs the t test on the logarithms.')
    && r.star === 'unpaired-t' && r.tiers['unpaired-t'].why === 'On log values: choose Distribution: Lognormal in its options, which runs the t test on the logarithms.';
});
check('checks: for One-way ANOVA, log-normal values point to Distribution: Lognormal (the lognormal ANOVA); a test without the option to a table of the logarithms', () => {
  const finding = (kind) => A.checks(four4(), { kind }, { normalEvidence: 'lognormal' }).find((f) => f.id === 'small-n').text;
  return finding('anova').endsWith(' For values known to be log-normal, analyse the logarithms: choose Distribution: Lognormal below, which runs the ANOVA on the logarithms.')
    && finding('kruskal').endsWith(' For values known to be log-normal, analyse the logarithms: make a table of them with Log transform (right-click the table in the sidebar, or the Data menu), and run the t test or ANOVA on that table.');
});
// Three groups of 8 whose residuals depart from normality (one far value per group).
const skewed8 = mkGroups([[1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 9], [2, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 10], [3, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 11.5]]);
check('recommend: rule c (6–9 with a departure, Not sure): the rank test starred, the reason names the departure and logs', () => {
  const pr = A.profile(skewed8), r = A.recommend(columnDesign(skewed8));
  return pr.residualNormality.p < 0.05 && r.star === 'kruskal' && r.tiers.anova.tier === 'care'
    && r.tiers.anova.why === `The residual normality check shows a departure (P ${A.fmtP(pr.residualNormality.p)}): consider analysing logs first.`
    && r.tiers.kruskal.why === 'Does not assume normality, which the residual check calls into question, and can reach P < 0.05 at this size; consider logs first.'
    && A.recommend(columnDesign(skewed8), { normalEvidence: 'normal' }).star === 'anova';
});
check('recommend: rule e (a constant column): the three tests Use with care, nothing starred', () => {
  const r = A.recommend(columnDesign(FIXTURES.normalized));
  return r.star === null && r.tiers.anova.tier === 'care' && r.tiers.anova.why === 'A column with no spread breaks the equal-SD assumption.'
    && ['kruskal', 'perm-anova'].every((k) => r.tiers[k].tier === 'care' && r.tiers[k].why === 'Compares against a column that is constant by construction.');
});
check('recommend: rule f (several values per animal): every independent-groups test Use with care, nothing starred', () => ['four4', 'two3', 'unequal'].every((fx) => {
  const r = A.recommend(columnDesign(FIXTURES[fx]), { unit: 'several' }), k = FIXTURES[fx].length;
  const kinds = k === 2 ? ['unpaired-t', 'mannwhitney', 'perm-t'] : ['anova', 'kruskal', 'perm-anova'];
  // M4: one-way ANOVA's word on the unequal fixture also points to Welch's ANOVA.
  return r.star === null && kinds.every((kind) => r.tiers[kind].tier === 'care' && r.tiers[kind].why === 'Treats values from the same animal as independent.' + (fx === 'unequal' && kind === 'anova' ? WELCH_HINT : ''));
}));
check('recommend: Grouped tables: two-way ANOVA starred, Multiple t tests Also acceptable, Scheirer-Ray-Hare Use with care; diagnostics no word', () => {
  const d = { tableType: 'grouped', kinds: GROUPED_KINDS, profile: A.profile(FIXTURES.grouped) };
  const r = A.recommend(d), s = A.recommend(d, { unit: 'several' });
  return r.star === 'twoway' && r.tiers.twoway.tier === 'recommended' && r.tiers.twoway.why === 'Two crossed factors: two-way ANOVA with the interaction, as the AHA journals ask.'
    && r.tiers['multi-t'].tier === 'acceptable' && r.tiers.srh.tier === 'care'
    && r.tiers.srh.why === 'Misses effects when the other factor also has an effect; two-way ANOVA is preferred.'
    && J(r.tiers.srh.refs) === J(['toothakerChang1980', 'luepsenPreprint', 'luepsen2018', 'graphpadFAQ2way'])
    && !r.tiers.normality && !r.tiers.grubbs && !r.tiers.descriptive
    && s.star === null && s.tiers.twoway.tier === 'care' && s.tiers.twoway.why === 'Treats values from the same animal as independent unless you choose repeated measures in the options.'
    && ['small', 'big'].every((x) => A.recommend({ tableType: 'grouped', kinds: GROUPED_KINDS, profile: A.profile(x === 'small' ? FIXTURES.grouped : synthGroups(20, 4)) }).tiers.srh.tier === 'care');
});
check('recommend: matched tests get no word, except Cannot reach P < 0.05 at the rows complete in every column', () => {
  const r4 = A.recommend(columnDesign(FIXTURES.four4, { matchedRows: 4 })), r8 = A.recommend(columnDesign(synthGroups(8, 4), { matchedRows: 8 })), r2 = A.recommend(columnDesign(FIXTURES.four4, { matchedRows: 2 }));
  return r4.tiers.wilcoxon.tier === 'cannot' && r4.tiers.wilcoxon.why === 'Smallest possible P 0.125 with 4 matched rows, however large the difference.'
    && r4.tiers['perm-paired'].tier === 'cannot' && !r4.tiers.friedman && !r4.tiers['paired-t'] && !r4.tiers['rm-anova']
    && r2.tiers.friedman && r2.tiers.friedman.tier === 'cannot'
    && !r8.tiers.wilcoxon && !r8.tiers['perm-paired'] && !r8.tiers.friedman
    && !A.recommend(columnDesign(FIXTURES.four4)).tiers.wilcoxon;
});
check('recommend: on three or more columns the two-column tests get no word unless no pair of columns can reach P < 0.05', () => {
  const r4 = A.recommend(columnDesign(FIXTURES.four4)), r3 = A.recommend(columnDesign(synthGroups(3, 4)));
  return !r4.tiers['unpaired-t'] && !r4.tiers.mannwhitney && !r4.tiers['perm-t']
    && r3.tiers.mannwhitney.tier === 'cannot' && r3.tiers['perm-t'].tier === 'cannot' && !r3.tiers['unpaired-t']
    && r3.tiers.mannwhitney.why === 'Smallest possible P 0.100 for any pair of columns at these group sizes, however large the difference.';
});
check('recommend: one column: one-sample t test under rule a, the signed-rank test by its floor', () => {
  const one = (vals, ans) => A.recommend(columnDesign(mkGroups([vals])), ans);
  const small = one([1.2, 2.5, 3.1, 4.7]), mid = one(synthGroups(6, 1)[0].values), skew = one([1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 9]), normal3 = one([1.2, 2.5, 3.1], { normalEvidence: 'normal' });
  return small.star === null && small.tiers['onesample-t'].tier === 'care' && small.tiers.wilcoxon.tier === 'cannot' && small.tiers.wilcoxon.why === 'Smallest possible P 0.125 at this sample size, however large the difference.'
    && mid.star === 'onesample-t' && mid.tiers.wilcoxon.tier === 'acceptable'
    && skew.star === 'wilcoxon' && skew.tiers.wilcoxon.tier === 'recommended' && skew.tiers['onesample-t'].tier === 'care'
    && normal3.star === 'onesample-t' && normal3.tiers.wilcoxon.tier === 'cannot' && !mid.tiers.normality;
});
check('recommend: kinds the table does not offer, diagnostics, XY and survival get no word and no star', () => {
  const r = A.recommend(columnDesign(FIXTURES.four4, { kinds: ['anova', 'normality', 'descriptive'] }));
  return J(Object.keys(r.tiers)) === J(['anova']) && r.star === null
    && J(A.recommend({ tableType: 'xy', kinds: ['regression', 'pearson'], profile: A.profile(FIXTURES.four4) })) === J({ star: null, tiers: {} })
    && J(A.recommend({ tableType: 'survival', kinds: ['survival'] })) === J({ star: null, tiers: {} });
});
// Every entry over a wide set of designs: the five tiers only, one plain sentence, refs that resolve.
const recDesigns = [];
for (const fx of ['four4', 'two3', 'unequal', 'normalized']) for (const ans of [{}, { normalEvidence: 'normal' }, { normalEvidence: 'lognormal' }, { unit: 'several' }]) recDesigns.push([columnDesign(FIXTURES[fx], { matchedRows: 3 }), ans]);
for (const n of [3, 5, 8, 12]) for (const k of [1, 2, 4]) recDesigns.push([columnDesign(synthGroups(n, k), { matchedRows: n }), {}]);
// m3c: the guide's matched answer, both ways.
for (const n of [3, 5, 8, 12]) for (const k of [2, 4]) for (const matched of [true, false]) recDesigns.push([columnDesign(synthGroups(n, k), { matchedRows: n, matched }), {}]);
recDesigns.push([columnDesign(skewed8), {}], [{ tableType: 'grouped', kinds: GROUPED_KINDS, profile: A.profile(FIXTURES.grouped) }, {}], [{ tableType: 'grouped', kinds: GROUPED_KINDS, profile: A.profile(FIXTURES.grouped) }, { unit: 'several' }]);
check('recommend: every entry is one of the five tiers with one plain sentence (one-way ANOVA may add the Welch’s ANOVA sentence); Recommended, care, cannot and avoid cite a source that resolves', () => {
  let n = 0;
  return recDesigns.every(([d, ans]) => {
    const r = A.recommend(d, ans);
    if (r.star !== null && (!r.tiers[r.star] || r.tiers[r.star].tier !== 'recommended')) return false;
    return Object.values(r.tiers).every((t) => { n++; const why = t.why.endsWith(WELCH_HINT) ? t.why.slice(0, -WELCH_HINT.length) : t.why; return REC_TIERS.includes(t.tier) && /\.$/.test(why) && !/\.\s+[A-Z]/.test(why) && !/<[a-z/!]/i.test(t.why) && !/planned|undefined|NaN/.test(t.why)
      && t.refs.every((x) => G.REFERENCES[x]) && (t.tier === 'acceptable' || t.refs.length > 0); });
  }) && n > 100;
});

// ---- m3c: design.matched, the guide's one design question ----
const MATCHED_KINDS = ['paired-t', 'wilcoxon', 'perm-paired', 'rm-anova', 'friedman'];
const INDEPENDENT = ['unpaired-t', 'mannwhitney', 'perm-t', 'anova', 'kruskal', 'perm-anova'];
const withoutMatched = (r) => J({ star: r.star, tiers: Object.fromEntries(Object.entries(r.tiers).filter(([k]) => !MATCHED_KINDS.includes(k))) });
check('recommend, matched absent (the Analyze dialog): every matrix row gives exactly what it gave, also with the rows counted as matched rows', () => REC_MATRIX.every(([n, k, ans, fam]) => {
  const d = columnDesign(synthGroups(+n, +k), Object.assign({ matchedRows: +n }, FAMILY_CHOICE[fam])), a = { normalEvidence: ans };
  return J(A.recommend(d, a)) === J(A.recommend(Object.assign({}, d, { matched: undefined }), a));
}));
check('recommend, matched: false: the independent rules exactly, and no matched test gets an entry (not even cannot), every matrix row', () => REC_MATRIX.every(([n, k, ans, fam]) => {
  const d = columnDesign(synthGroups(+n, +k), Object.assign({ matchedRows: +n }, FAMILY_CHOICE[fam])), a = { normalEvidence: ans };
  const r = A.recommend(Object.assign({}, d, { matched: false }), a);
  return Object.keys(r.tiers).every((x) => !MATCHED_KINDS.includes(x)) && J(r) === withoutMatched(A.recommend(d, a));
}));
// matched: true, 2 and 4 columns at 4, 6 and 12 rows (Not sure): the matched tests take the
// independent rules with the rows as the group size; every independent test is Use with care.
for (const k of [2, 4]) for (const n of [4, 6, 12]) {
  check(`recommend, matched: true, ${k} columns, ${n} rows: matched tests by the independent rules, independent tests “Ignores that the rows are matched.”`, () => {
    const groups = synthGroups(n, k), pr = A.profile(groups);
    if (n === 6 && !(pr.residualNormality == null || pr.residualNormality.p >= 0.05)) return false;
    const r = A.recommend(columnDesign(groups, { matchedRows: n, matched: true, family: 'all' }));
    const ind = INDEPENDENT.filter((x) => COLUMN_KINDS(k).includes(x)).every((x) => r.tiers[x].tier === 'care' && r.tiers[x].why === 'Ignores that the rows are matched.' && J(r.tiers[x].refs) === J(['sullivan2016']));
    const par = k === 2 ? 'paired-t' : 'rm-anova', rank = k === 2 ? 'wilcoxon' : 'friedman';
    const fr = k === 2 ? A.floor({ kind: 'wilcoxon', ns: [n] })
      : ['dunn', 'wilcoxon'].map((pairtest) => A.floor({ kind: 'friedman', ns: Array(k).fill(n), family: 'all', method: 'holm-sidak', pairtest })).reduce((x, y) => (y.smallestAdjusted < x.smallestAdjusted ? y : x));
    const fp = k === 2 ? A.floor({ kind: 'perm-paired', ns: [n] }) : null;
    let want;
    if (n >= 6) want = { star: par, [par]: 'recommended', [rank]: fr.reachable ? 'acceptable' : 'cannot' };
    else if (fr.reachable) want = { star: rank, [par]: 'care', [rank]: 'recommended' };
    else if (fp && fp.reachable) want = { star: 'perm-paired', [par]: 'care', [rank]: 'cannot', 'perm-paired': 'recommended' };
    else want = { star: null, [par]: 'care', [rank]: 'cannot' };
    if (k === 2 && !want['perm-paired']) want['perm-paired'] = fp.reachable ? 'acceptable' : 'cannot';
    const twoColWords = k === 2 ? true : ['wilcoxon', 'perm-paired'].every((x) => (A.floor({ kind: x, ns: [n] }).reachable ? !r.tiers[x] : r.tiers[x].tier === 'cannot'));
    const matchedOk = [par, rank, 'perm-paired'].filter((x) => want[x]).every((x) => tierOf(r, x) === want[x]);
    return ind && matchedOk && r.star === want.star && (k === 2 || !r.tiers['perm-paired'] || r.tiers['perm-paired'].tier === 'cannot') && twoColWords
      && (r.star === null || MATCHED_KINDS.includes(r.star));
  });
}
check('recommend, matched: true: the star is a matched test or none, also with Roughly normal, log-normal and several per animal', () => [2, 4].every((k) => [3, 4, 6, 12].every((n) =>
  [{}, { normalEvidence: 'normal' }, { normalEvidence: 'lognormal' }, { unit: 'several' }].every((ans) => {
    const r = A.recommend(columnDesign(synthGroups(n, k), { matchedRows: n, matched: true }), ans);
    return (r.star === null || MATCHED_KINDS.includes(r.star)) && INDEPENDENT.filter((x) => COLUMN_KINDS(k).includes(x)).every((x) => r.tiers[x].tier === 'care');
  }))));

// T3.4 methodRoles
const ANOVA_CONTEXTS = ['all', 'control', 'custom'];
const offeredFor = (ctx) => A.comparisonMethods('anova', ctx);
const recOf = (roles) => Object.keys(roles).filter((m) => roles[m].tier === 'recommended');
const sizeProfile = (nMin, unequalN, vr) => ({ nMin, unequalN, varianceRatio: vr, ns: [nMin, nMin + (unequalN ? 3 : 0), nMin], k: 3 });
check('methodRoles: the unequal fixture (unequal n, variance ratio above 1.5), every unequal-SD method kept in the list: pooled-SD methods Use with care pointing to Welch’s ANOVA, Dunnett T3 Recommended, Games-Howell Use with care below 15', () => {
  const pr = A.profile(FIXTURES.unequal);
  return ANOVA_CONTEXTS.every((ctx) => {
    const r = A.methodRoles(ctx, offeredFor(ctx), pr);
    const pooled = Object.keys(r).filter((m) => !['games-howell', 'tamhane-t2', 'dunnett-t3'].includes(m) && A.methodRole(ctx, m) && ['recommended', 'acceptable'].includes(A.methodRole(ctx, m).tier));
    return J(recOf(r)) === J(['dunnett-t3']) && r['dunnett-t3'].why === 'For unequal SDs with unequal group sizes; GraphPad recommends Dunnett T3 below 50 per group.'
      && pooled.length > 0 && pooled.every((m) => r[m].tier === 'care' && r[m].why === `With unequal group sizes and a variance ratio of ${pr.varianceRatio.toFixed(1)}, methods that pool the SDs can mislead; choose “Don’t assume equal SDs” above.` && J(r[m].refs) === J(['blanca2018']))
      && (!r['games-howell'] || (r['games-howell'].tier === 'care' && r['games-howell'].why === 'Can be too liberal with fewer than 15 per group; Dunnett T3 is preferred.'));
  });
});
check('methodRoles: Games-Howell below 15 per group is at most Use with care, from 15 it keeps its role (sizes 14 and 15)', () => {
  const r14 = A.methodRoles('all', offeredFor('all'), sizeProfile(14, true, 3)), r15 = A.methodRoles('all', offeredFor('all'), sizeProfile(15, true, 3));
  const e14 = A.methodRoles('all', offeredFor('all'), sizeProfile(14, false, 1.1));
  return r14['games-howell'].tier === 'care' && r15['games-howell'].tier === 'acceptable' && e14['games-howell'].tier === 'care' && J(recOf(r14)) === J(['dunnett-t3']) && J(recOf(r15)) === J(['dunnett-t3']);
});
check('methodRoles: below 50 per group Dunnett T3 is Recommended, from 50 Games-Howell ranks above it (sizes 49 and 50)', () => {
  const r49 = A.methodRoles('all', offeredFor('all'), sizeProfile(49, true, 3)), r50 = A.methodRoles('all', offeredFor('all'), sizeProfile(50, true, 3));
  const c50 = A.methodRoles('control', offeredFor('control'), sizeProfile(50, true, 3));
  return J(recOf(r49)) === J(['dunnett-t3']) && r49['games-howell'].tier === 'acceptable'
    && J(recOf(r50)) === J(['games-howell']) && r50['games-howell'].why === 'For unequal SDs with unequal group sizes; GraphPad recommends Games-Howell from 50 per group.'
    && r50['dunnett-t3'].tier === 'acceptable' && r50['dunnett-t3'].why === 'Valid for unequal SDs; from 50 per group GraphPad recommends Games-Howell.'
    && J(recOf(c50)) === J(['dunnett-t3']);
});
check('methodRoles: equal n leaves the pooled-SD methods alone, whatever the variance ratio', () => ANOVA_CONTEXTS.every((ctx) => [14, 20, 60].every((n) => {
  const r = A.methodRoles(ctx, offeredFor(ctx), sizeProfile(n, false, 4));
  return Object.keys(r).every((m) => m === 'games-howell' || J(r[m]) === J(A.methodRole(ctx, m)));
})));
check('methodRoles: every context keeps exactly one Recommended method, and contexts the data do not touch return the published roles', () => {
  const pr = A.profile(FIXTURES.unequal);
  const lists = [['all', offeredFor('all')], ['control', offeredFor('control')], ['custom', offeredFor('custom')], ['all', A.comparisonMethods('rm-anova', 'all')], ['control', A.comparisonMethods('rm-anova', 'control')],
    ['rank', A.comparisonMethods('kruskal', 'all')], ['rank-custom', A.comparisonMethods('kruskal', 'custom')], ['perm', A.comparisonMethods('perm-anova', 'all')],
    ['twoway-independent', A.TWO_WAY_METHODS], ['twoway-pairs', A.TWO_WAY_METHODS], ['twoway-joined', A.TWO_WAY_METHODS], ['rows', A.ROW_CORRECTIONS]];
  return lists.every(([ctx, offered]) => {
    const r = A.methodRoles(ctx, offered, pr), stat = A.methodRoles(ctx, offered);
    const staticOnly = Object.fromEntries(offered.filter((m) => A.methodRole(ctx, m)).map((m) => [m, A.methodRole(ctx, m)]));
    const touched = ['all', 'control', 'custom'].includes(ctx) && offered.includes('dunnett-t3');
    return recOf(r).length === 1 && J(stat) === J(staticOnly) && (touched || J(r) === J(staticOnly));
  });
});
check('methodRoles: recommendedMethod takes the profile; without it, the published recommendation as before', () => {
  const pr = A.profile(FIXTURES.unequal);
  return A.recommendedMethod('all', offeredFor('all')) === 'tukey' && A.recommendedMethod('all', offeredFor('all'), pr) === 'dunnett-t3'
    && A.recommendedMethod('control', offeredFor('control'), pr) === 'dunnett-t3' && A.recommendedMethod('twoway-pairs', A.TWO_WAY_METHODS) === 'tukey';
});
check('methodRoles: every role it returns cites sources that resolve', () => [A.profile(FIXTURES.unequal), sizeProfile(14, true, 3), sizeProfile(50, true, Infinity)].every((pr) => ANOVA_CONTEXTS.every((ctx) =>
  Object.values(A.methodRoles(ctx, offeredFor(ctx), pr)).every((r) => r.refs.every((x) => G.REFERENCES[x]) && (r.tier === 'acceptable' || r.refs.length > 0)))));

// Requirement 6: the Scheirer-Ray-Hare decision (decisions.md, "The Scheirer–Ray–Hare card and panel").
check('srh: the test’s guidance text is the approved text, with its sources', () => G.TESTS.srh.use === 'Rank-based two-way test (an extension of Kruskal-Wallis). Each test keeps its false-positive rate, but it loses much of its power when the other factor or the interaction also has an effect, so it can miss effects that two-way ANOVA finds.'
  && G.TESTS.srh.alt === 'Usually prefer two-way ANOVA: it tolerates non-normal values when group sizes are equal, and skewed (log-normal) values can be analyzed on the log scale. For a rank-based test of the interaction, the aligned rank transform ANOVA is the method usually recommended (not in MinaStat).'
  && G.TESTS.srh.refs.length >= 4 && G.TESTS.srh.refs.every((r) => G.REFERENCES[r] && /^https:\/\//.test(G.REFERENCES[r].url)));
check('srh: the new sources resolve, over https', () => ['toothakerChang1980', 'luepsenPreprint', 'luepsen2018', 'graphpadFAQ2way', 'mangiaficoSRH', 'wobbrock2011'].every((r) => G.REFERENCES[r] && /^https:\/\//.test(G.REFERENCES[r].url) && G.REFERENCES[r].label.length > 20));
check('srh checks: the panel order is small-n, srh-power, srh-interaction, srh-logs, floor', () =>
  ids(A.checks(A.profile(FIXTURES.grouped), { kind: 'srh', grouped: true, cells: [[4, 4], [4, 4]] })) === 'small-n:care srh-power:care srh-interaction:care srh-logs:info floor:info'
  && ids(A.checks(A.profile(synthGroups(7, 4)), { kind: 'srh', grouped: true, cells: [[7, 7], [7, 7]] })) === 'mid-n:info srh-power:care srh-interaction:care srh-logs:info floor:info'
  && ids(A.checks(A.profile(FIXTURES.grouped), { kind: 'twoway', grouped: true })) === 'small-n:care');
check('srh checks: the three approved sentences, verbatim, with their sources', () => {
  const fs = A.checks(A.profile(FIXTURES.grouped), { kind: 'srh', grouped: true, cells: [[4, 4], [4, 4]] }), by = (id) => fs.find((f) => f.id === id);
  return by('srh-power').text === 'When the other factor also changes the values, this test becomes much less likely to detect an effect, including the interaction. Two-way ANOVA keeps its power.'
    && J(by('srh-power').refs) === J(['toothakerChang1980', 'luepsenPreprint', 'luepsen2018'])
    && by('srh-interaction').text === 'A non-significant interaction here is weak evidence that there is none: with main effects present, this test almost never reports an interaction.'
    && J(by('srh-interaction').refs) === J(['toothakerChang1980', 'mangiaficoSRH'])
    && by('srh-logs').text === 'For skewed values such as concentrations, two-way ANOVA on log values is the usual route. With equal group sizes, ANOVA tolerates moderate non-normality.'
    && J(by('srh-logs').refs) === J(['graphpadFAQ2way', 'sullivan2016'])
    && fs.every((f) => f.refs.every((r) => G.REFERENCES[r]));
});
check('srh checks: the Grouped small-sample sentence no longer presents the test as the answer (two-way ANOVA and Scheirer-Ray-Hare alike)', () => ['twoway', 'srh'].every((kind) =>
  A.checks(A.profile(FIXTURES.grouped), { kind, grouped: true, cells: [[4, 4], [4, 4]] }).find((x) => x.id === 'small-n').text.endsWith(' For two factors, MinaStat’s rank-based test (Scheirer-Ray-Hare) does not assume normality but can miss effects when the other factor also has an effect; for two-way ANOVA, give outside evidence of normality in the paper.')));

// T3.2 no peeking: a whole-number constant added to one group (no tie made or lost) changes the
// engine's P value but none of recommend, checks or methodRoles.
const shiftGroup = (groups, idx, by) => groups.map((g, i) => (i === idx ? { name: g.name, values: g.values.map((v) => v + by) } : g));
const adviceOf = (groups, kind, extra = {}) => {
  const pr = A.profile(groups), k = groups.length, fams = ['all', 'control', 'custom'];
  return J({
    rec: [{}, { normalEvidence: 'normal' }, { normalEvidence: 'lognormal' }, { unit: 'several' }].map((ans) => A.recommend(Object.assign(columnDesign(groups, { matchedRows: Math.min(...pr.ns) }), extra), ans)),
    checks: fams.map((family) => A.checks(pr, Object.assign({ kind, family, method: 'holm-sidak', pairtest: 'mannwhitney' }, extra))),
    roles: k >= 3 ? fams.map((ctx) => A.methodRoles(ctx, offeredFor(ctx), pr)) : null,
  });
};
const enginePs = (groups) => (groups.length === 2 ? [T.unpairedT(groups[0].values, groups[1].values, true).p, T.mannWhitney(groups[0].values, groups[1].values).p] : [T.oneWayANOVA(groups).p, T.kruskalWallis(groups).p]);
for (const fx of ['four4', 'two3', 'unequal', 'normalized']) {
  check(`no peeking: ${fx}: adding 1000 to one group changes the engine’s P values but not recommend, checks or methodRoles`, () => {
    const g = FIXTURES[fx], idx = 1, s = shiftGroup(g, idx, 1000), kind = g.length === 2 ? 'mannwhitney' : 'kruskal';
    const before = enginePs(g), after = enginePs(s);
    // The parametric test's P value always changes; the rank test's may not (two3 stays completely separated).
    return A.profile(g).tieShare === A.profile(s).tieShare && before[0] !== after[0] && adviceOf(g, kind) === adviceOf(s, kind);
  });
}
for (const fx of ['four4', 'two3', 'unequal', 'normalized']) {
  check(`no peeking, matched: true: ${fx}: adding 1000 to one group changes the engine’s P values but not recommend`, () => {
    const g = FIXTURES[fx], s = shiftGroup(g, 1, 1000), kind = g.length === 2 ? 'wilcoxon' : 'friedman';
    return enginePs(g)[0] !== enginePs(s)[0] && adviceOf(g, kind, { matched: true }) === adviceOf(s, kind, { matched: true });
  });
}
check('no peeking: the 2 × 2 Grouped cells: adding 100 to one cell changes the two-way ANOVA but not recommend or checks (two-way and Scheirer-Ray-Hare)', () => {
  const g = FIXTURES.grouped, s = shiftGroup(g, 3, 100);
  const cells = (gr) => [[gr[0].values, gr[2].values], [gr[1].values, gr[3].values]];
  const p = (gr) => T.twoWayANOVA(cells(gr), ['WT', 'KO'], ['Veh', 'Drug']).effects.map((e) => e.p);
  const adv = (gr) => J([['twoway'], ['srh']].map(([kind]) => [A.checks(A.profile(gr), { kind, grouped: true, cells: [[4, 4], [4, 4]] }),
    A.recommend({ tableType: 'grouped', kinds: GROUPED_KINDS, profile: A.profile(gr) }), A.recommend({ tableType: 'grouped', kinds: GROUPED_KINDS, profile: A.profile(gr) }, { unit: 'several' })]));
  return p(g).some((x, i) => x !== p(s)[i]) && adv(g) === adv(s);
});
check('no peeking: Multiple t tests rows: adding 1000 to one group of every row changes the row P values but not checks', () => ['mannwhitney', 'welch', 'perm-welch'].every((test) => {
  const items = seq(6).map((i) => ({ label: 'Row ' + i, a: [1.1 * i, 2.3 * i, 3.2 * i + 1], b: [0.9 * i + 0.5, 2.8 * i, 6.7 * i] })), shifted = items.map((it) => Object.assign({}, it, { b: it.b.map((v) => v + 1000) }));
  const ps = (its) => T.multipleTests(its, { test, correction: 'none' }).rows.map((r) => r.pRaw);
  const adv = (its) => J(['holm-sidak', 'none', 'fdr-bh'].map((method) => A.checks(A.rowsProfile(its, test), { kind: 'multi-t', pairtest: test, method })));
  return ps(items).some((p, i) => p !== ps(shifted)[i]) && adv(items) === adv(shifted);
}));

// ---- M4: Welch's ANOVA as a chosen test (spec.equalSD: false; project version 27) ----
const UNEQ = ['games-howell', 'tamhane-t2', 'dunnett-t3'];
const without3 = (list) => list.filter((m) => !UNEQ.includes(m));
check('M4 lists: Welch’s ANOVA offers Dunnett T3, Games-Howell and Tamhane T2 for every pair, Dunnett T3 and Tamhane T2 for a control or chosen pairs, nothing for none or trend', () =>
  J(A.comparisonMethods('anova', 'all', { equalSD: false })) === J(['dunnett-t3', 'games-howell', 'tamhane-t2'])
  && J(A.comparisonMethods('anova', 'control', { equalSD: false })) === J(['dunnett-t3', 'tamhane-t2'])
  && J(A.comparisonMethods('anova', 'custom', { equalSD: false })) === J(['dunnett-t3', 'tamhane-t2'])
  && J(A.comparisonMethods('anova', 'none', { equalSD: false })) === '[]' && J(A.comparisonMethods('anova', 'trend', { equalSD: false })) === '[]');
check('M4 lists: Welch’s ANOVA offers every pair, each vs a control, chosen pairs and none (no linear trend)', () => J(A.WELCH_FAMILIES) === J(['all', 'control', 'custom', 'none']));
check('M4 lists: a new ordinary one-way ANOVA offers today’s list without Games-Howell, Tamhane T2 and Dunnett T3, in today’s order', () => ['all', 'control', 'custom'].every((f) =>
  J(A.comparisonMethods('anova', f, {})) === J(without3(PINNED['anova|' + f])) && J(A.comparisonMethods('anova', f, { equalSD: true })) === J(without3(PINNED['anova|' + f]))
  && A.comparisonMethods('anova', f, {})[0] === PINNED['anova|' + f][0] && !A.comparisonMethods('anova', f, {}).some((m) => UNEQ.includes(m))));
check('M4 lists: keep (a saved ordinary ANOVA’s method) stays in its old position, only where the family has it', () => ['all', 'control', 'custom'].every((f) => UNEQ.every((m) => {
  const list = A.comparisonMethods('anova', f, { keep: m }), old = PINNED['anova|' + f];
  return old.includes(m) ? J(list) === J(old.filter((x) => !UNEQ.includes(x) || x === m)) : J(list) === J(without3(old));
})) && J(A.comparisonMethods('anova', 'all', { keep: 'tukey' })) === J(without3(PINNED['anova|all'])));
check('M4 lists: without opts every list is today’s, and other tests ignore opts', () => Object.entries(PINNED).every(([key, list]) => {
  const [kind, family] = key.split('|');
  return J(A.comparisonMethods(kind, family)) === J(list) && (kind === 'anova' || J(A.comparisonMethods(kind, family, { equalSD: false, keep: 'dunnett-t3' })) === J(list));
}));
check('M4 contexts: Welch’s ANOVA judges methods in all-unequal, control-unequal and custom-unequal; repeated measures and the other families do not change', () =>
  A.methodContext('anova', 'all', { equalSD: false }) === 'all-unequal' && A.methodContext('anova', 'control', { equalSD: false }) === 'control-unequal'
  && A.methodContext('anova', 'custom', { equalSD: false }) === 'custom-unequal' && A.methodContext('anova', 'trend', { equalSD: false }) === null
  && A.methodContext('anova', 'none', { equalSD: false }) === null && A.methodContext('rm-anova', 'all', { equalSD: false }) === 'all'
  && A.methodContext('anova', 'all', { equalSD: true }) === 'all' && A.methodContext('anova', 'all') === 'all');
check('M4 roles: under Welch’s ANOVA Dunnett T3 is Recommended in every family, with its source', () => ['all-unequal', 'control-unequal', 'custom-unequal'].every((c) => {
  const r = A.methodRole(c, 'dunnett-t3');
  return r.tier === 'recommended' && r.refs.length > 0 && A.methodRole(c, 'tamhane-t2').tier === 'acceptable';
}) && A.methodRole('all-unequal', 'games-howell').tier === 'acceptable' && A.methodRole('control-unequal', 'games-howell') === null && A.methodRole('custom-unequal', 'tukey') === null);
check('M4 methodRoles, Welch’s ANOVA every pair: Games-Howell Use with care below 15, Also acceptable from 15, Recommended from 50 with Dunnett T3 Also acceptable', () => {
  const l = A.comparisonMethods('anova', 'all', { equalSD: false }), at = (n, uneq) => A.methodRoles('all-unequal', l, sizeProfile(n, uneq, uneq ? 3 : 1.1), { kind: 'anova' });
  return [true, false].every((u) => at(14, u)['games-howell'].tier === 'care' && J(recOf(at(14, u))) === J(['dunnett-t3']) && at(15, u)['games-howell'].tier === 'acceptable'
    && J(recOf(at(49, u))) === J(['dunnett-t3']) && J(recOf(at(50, u))) === J(['games-howell']) && at(50, u)['dunnett-t3'].tier === 'acceptable'
    && at(50, u)['games-howell'].why === 'Without equal SDs, GraphPad recommends Games-Howell from 50 per group.' && at(20, u)['tamhane-t2'].tier === 'acceptable');
});
check('M4 methodRoles, Welch’s ANOVA each vs a control and chosen pairs: Dunnett T3 Recommended at every size, nothing lowered by the spreads', () => ['control', 'custom'].every((f) => [5, 14, 60].every((n) => {
  const l = A.comparisonMethods('anova', f, { equalSD: false }), r = A.methodRoles(f + '-unequal', l, sizeProfile(n, true, 9), { kind: 'anova' });
  return J(recOf(r)) === J(['dunnett-t3']) && J(r) === J(A.methodRoles(f + '-unequal', l));
})));
check('M4 methodRoles, a new ordinary ANOVA (no unequal-SD method listed), unequal n and variance ratio above 1.5: every pooled method Use with care pointing to Welch’s ANOVA, none raised', () => ['all', 'control', 'custom'].every((f) => {
  const pr = A.profile(FIXTURES.unequal), l = A.comparisonMethods('anova', f, {}), r = A.methodRoles(f, l, pr, { kind: 'anova' });
  const was = l.filter((m) => ['recommended', 'acceptable'].includes(A.methodRole(f, m).tier));
  return recOf(r).length === 0 && was.length > 0 && was.every((m) => r[m].tier === 'care' && r[m].why === `With unequal group sizes and a variance ratio of ${pr.varianceRatio.toFixed(1)}, methods that pool the SDs can mislead; choose “Don’t assume equal SDs” above.`)
    && J(Object.keys(r)) === J(l);
}));
check('M4 methodRoles, a saved ordinary ANOVA that kept Dunnett T3: it is the one raised to Recommended', () => {
  const pr = A.profile(FIXTURES.unequal), l = A.comparisonMethods('anova', 'all', { keep: 'dunnett-t3' }), r = A.methodRoles('all', l, pr, { kind: 'anova' });
  return J(recOf(r)) === J(['dunnett-t3']) && !r['games-howell'] && !r['tamhane-t2'];
});
check('M4 methodRoles: repeated-measures ANOVA keeps its published roles whatever the spreads', () => ['all', 'control', 'custom'].every((f) => {
  const l = A.comparisonMethods('rm-anova', f), pr = A.profile(FIXTURES.unequal);
  return J(A.methodRoles(f, l, pr, { kind: 'rm-anova' })) === J(A.methodRoles(f, l)) && J(A.methodRoles(f, l, pr)) === J(A.methodRoles(f, l));
}));
check('M4 sdChoiceRoles: by default equal SDs Recommended (Prism’s default) and Welch’s ANOVA Also acceptable, also with equal n and very different spreads', () => [A.profile(FIXTURES.four4), sizeProfile(10, false, 9), undefined].every((pr) => J(A.sdChoiceRoles(pr)) === J({
  equal: { tier: 'recommended', why: 'Prism’s default; with very small groups Welch’s ANOVA loses power.', refs: ['graphpadMC', 'dewinter2013'] },
  welch: { tier: 'acceptable', why: 'Does not assume equal SDs; some statisticians prefer it as the default.', refs: ['delacre2019'] } })));
check('M4 sdChoiceRoles: unequal n and a variance ratio above 1.5: Welch’s ANOVA Recommended, equal SDs Use with care, with the ratio in the reason', () => {
  const pr = A.profile(FIXTURES.unequal), ratio = `a variance ratio of ${pr.varianceRatio.toFixed(1)}`, r = A.sdChoiceRoles(pr), z = A.sdChoiceRoles(sizeProfile(8, true, Infinity));
  return J(r) === J({ equal: { tier: 'care', why: `With unequal group sizes and ${ratio}, an ANOVA that pools the SDs can mislead.`, refs: ['blanca2018'] },
    welch: { tier: 'recommended', why: `Does not assume equal SDs, which matters here: group sizes are unequal, with ${ratio}.`, refs: ['blanca2018', 'delacre2019'] } })
    && z.welch.why === 'Does not assume equal SDs, which matters here: group sizes are unequal, with a group with no spread.' && A.sdChoiceRoles(sizeProfile(8, true, 1.5)).welch.tier === 'acceptable'
    && [r, z].every((x) => Object.values(x).every((t) => t.refs.every((id) => G.REFERENCES[id])));
});
check('M4 recommend: unequal n and variance ratio above 1.5: one-way ANOVA’s word adds the Welch’s ANOVA sentence, tier unchanged; equal n adds nothing', () => {
  const u = A.recommend(columnDesign(FIXTURES.unequal)), e = A.recommend(columnDesign(FIXTURES.four4));
  const base = A.recommend(Object.assign(columnDesign(FIXTURES.unequal), { kinds: ['kruskal'] }));
  return u.tiers.anova.why.endsWith(WELCH_HINT) && u.tiers.anova.why.indexOf(WELCH_HINT) === u.tiers.anova.why.length - WELCH_HINT.length
    && !e.tiers.anova.why.includes('Welch') && !u.tiers.kruskal.why.includes('Welch’s ANOVA') && base.tiers.kruskal.why === u.tiers.kruskal.why;
});

// ---- M5: report sentences (StatAdvice.reportNotes) ----
// Table-driven over the five panel fixtures, the Grouped cells and the Multiple t tests rows. The
// group sizes in each sentence are recomputed here from the fixture (A.profile / A.rowsProfile).
{
  const RT = A.REPORT_TEXT || {};
  const fn = (k) => (typeof RT[k] === 'function' ? RT[k] : () => '\u0000missing ' + k);
  const notes = (pr, unit, spec, ans, res) => (typeof A.reportNotes === 'function' ? A.reportNotes({ profile: pr, unit }, spec, ans, res) : null);
  const txt = (ns) => (ns ? ns.map((n) => n.id + '|' + n.text).join(' / ') : 'no reportNotes');
  const sizeOf = (pr, unit) => {
    const eq = pr.nMax === pr.nMin, n = pr.nMin;
    return unit === 'cell' ? (eq ? `n = ${n} per cell` : `n = ${n} in the smallest cell`) : unit === 'pair' ? `n = ${n} pairs`
      : unit === 'row' ? (eq ? `n = ${n} per group in each row` : `n = ${n} in the smallest group of a row`)
        : unit === 'row-pair' ? (eq ? `n = ${n} pairs per row` : `n = ${n} pairs in the smallest row`) : (eq ? `n = ${n} per group` : `n = ${n} in the smallest group`);
  };
  const ten = mkGroups([seq(10, 1), seq(10, 3).map((v) => v * 1.1), seq(10, 5).map((v) => v * 0.9)], ['A', 'B', 'C']);
  const rowsW = A.rowsProfile(gridItems(6, 3, 'welch'), 'welch'), rowsMW = A.rowsProfile(gridItems(6, 3, 'mannwhitney'), 'mannwhitney');
  const rowsP = A.rowsProfile(gridItems(5, 7, 'paired'), 'paired');
  const pr = (fx) => A.profile(FIXTURES[fx]);
  const dep = (p) => !!(p.residualNormality && p.residualNormality.p < 0.05);
  const uneq = pr('unequal');
  // [name, profile, unit, spec, answers, result, expected [id, text] list]
  const RN = [
    ['four4, Kruskal-Wallis, Not sure: basis only, normality not assumed', pr('four4'), 'group', { kind: 'kruskal' }, {}, { comparisons: 6, corrected: true },
      [['basis', fn('notAssumedSmall')('n = 4 per group')]]],
    ['four4, Kruskal-Wallis, Roughly normal: still no limitation for a rank test', pr('four4'), 'group', { kind: 'kruskal' }, { normalEvidence: 'normal' }, {},
      [['basis', fn('notAssumedSmall')('n = 4 per group')]]],
    ['four4, one-way ANOVA, Not sure: normality assumed without outside evidence, no limitation below 6', pr('four4'), 'group', { kind: 'anova' }, {}, { comparisons: 6, corrected: true },
      [['basis', fn('assumedSmall')('n = 4 per group')]]],
    ['four4, one-way ANOVA, Roughly normal: outside evidence and the AHA limitation sentence', pr('four4'), 'group', { kind: 'anova' }, { normalEvidence: 'normal' }, {},
      [['basis', 'Normality was assumed on outside evidence (earlier, larger datasets); n = 4 per group is too small to assess it.'],
        ['limitation', 'With n = 4 per group, violations of the test’s assumptions may not have been detected because of low power.']]],
    ['four4, one-way ANOVA, Log-normal: the log-normal sentence, worded as what the user told MinaStat', pr('four4'), 'group', { kind: 'anova' }, { normalEvidence: 'lognormal' }, {},
      [['basis', 'Values were treated as log-normal on outside evidence (concentrations, expression); this analysis used the values as entered, not their logarithms.']]],
    ['two groups of 4, lognormal t test, Log-normal: the sentence says the t test ran on the logarithms', pr('four4'), 'group', { kind: 'unpaired-t', welch: true, lognormal: true }, { normalEvidence: 'lognormal' }, {},
      [['basis', 'Values were treated as log-normal on outside evidence (concentrations, expression); the t test was run on their logarithms.']]],
    ['two groups of 4, lognormal t test, Not sure: a lognormal distribution assumed, not normality', pr('four4'), 'group', { kind: 'unpaired-t', welch: true, lognormal: true }, {}, {},
      [['basis', 'A lognormal distribution was assumed without outside evidence (the t test was run on the logarithms); n = 4 per group is too small to assess it.']]],
    ['two groups of 4, lognormal t test, Roughly normal: the lognormal sentence, never normality on outside evidence', pr('four4'), 'group', { kind: 'unpaired-t', welch: true, lognormal: true }, { normalEvidence: 'normal' }, {},
      [['basis', 'A lognormal distribution was assumed (the t test was run on the logarithms); n = 4 per group is too small to assess it.'],
        ['limitation', 'With n = 4 per group, violations of the test’s assumptions may not have been detected because of low power.']]],
    ['two groups of 4, Mann-Whitney with Distribution: Lognormal, Log-normal: ranks give the same P on the logarithms', pr('four4'), 'group', { kind: 'mannwhitney', lognormal: true }, { normalEvidence: 'lognormal' }, {},
      [['basis', 'Values were treated as log-normal on outside evidence (concentrations, expression); the Mann-Whitney test ranks the values, so its P value is the same as on their logarithms.']]],
    ['four4, lognormal one-way ANOVA, Log-normal: the sentence says the ANOVA ran on the logarithms', pr('four4'), 'group', { kind: 'anova', lognormal: true }, { normalEvidence: 'lognormal' }, {},
      [['basis', 'Values were treated as log-normal on outside evidence (concentrations, expression); the ANOVA was run on their logarithms.']]],
    ['four4, lognormal one-way ANOVA, Not sure: a lognormal distribution assumed, not normality', pr('four4'), 'group', { kind: 'anova', lognormal: true }, {}, {},
      [['basis', 'A lognormal distribution was assumed without outside evidence (the ANOVA was run on the logarithms); n = 4 per group is too small to assess it.']]],
    ['four4, lognormal one-way ANOVA, Roughly normal: the lognormal sentence and the AHA limitation sentence', pr('four4'), 'group', { kind: 'anova', lognormal: true }, { normalEvidence: 'normal' }, {},
      [['basis', 'A lognormal distribution was assumed (the ANOVA was run on the logarithms); n = 4 per group is too small to assess it.'],
        ['limitation', 'With n = 4 per group, violations of the test’s assumptions may not have been detected because of low power.']]],
    ['four4, Fisher’s LSD over 6 comparisons: the no-correction sentence with the count', pr('four4'), 'group', { kind: 'anova', posthoc: 'lsd' }, {}, { comparisons: 6, corrected: false },
      [['basis', fn('assumedSmall')('n = 4 per group')], ['no-correction', 'P values were not adjusted for multiple comparisons (6 comparisons).']]],
    ['four4, one uncorrected comparison: nothing to adjust, no sentence', pr('four4'), 'group', { kind: 'anova' }, {}, { comparisons: 1, corrected: false },
      [['basis', fn('assumedSmall')('n = 4 per group')]]],
    ['four4, several values from the same animal, one-way ANOVA: the same-unit sentence', pr('four4'), 'group', { kind: 'anova' }, { unit: 'several' }, {},
      [['basis', fn('assumedSmall')('n = 4 per group')], ['same-unit', 'Several values came from the same animal and were analysed as independent values.']]],
    ['four4, several values from the same animal, repeated-measures ANOVA: no same-unit sentence (matching modelled)', pr('four4'), 'group', { kind: 'rm-anova' }, { unit: 'several' }, {},
      [['basis', fn('assumedSmall')('n = 4 per group')]]],
    ['two3, unpaired t test, Not sure', pr('two3'), 'group', { kind: 'unpaired-t' }, {}, {}, [['basis', fn('assumedSmall')('n = 3 per group')]]],
    ['two3, Mann-Whitney, Not sure', pr('two3'), 'group', { kind: 'mannwhitney' }, {}, {}, [['basis', fn('notAssumedSmall')('n = 3 per group')]]],
    ['two3, permutation t test, Not sure', pr('two3'), 'group', { kind: 'perm-t' }, {}, {}, [['basis', fn('notAssumedSmall')('n = 3 per group')]]],
    ['unequal (7 to 12 per group), one-way ANOVA, Not sure: smallest group named; limitation when the residual check shows no departure', uneq, 'group', { kind: 'anova' }, {}, {},
      [['basis', fn('assumedMid')(sizeOf(uneq, 'group'))]].concat(dep(uneq) ? [] : [['limitation', fn('limitation')(sizeOf(uneq, 'group'))]])],
    ['unequal, Kruskal-Wallis: reliably-sized basis only', uneq, 'group', { kind: 'kruskal' }, {}, {}, [['basis', fn('notAssumedMid')(sizeOf(uneq, 'group'))]]],
    ['normalized (5 per group), Dunnett, Roughly normal', pr('normalized'), 'group', { kind: 'anova', posthoc: 'dunnett' }, { normalEvidence: 'normal' }, { comparisons: 2, corrected: true },
      [['basis', fn('outsideSmall')('n = 5 per group')], ['limitation', fn('limitation')('n = 5 per group')]]],
    ['grouped 2 × 2 (4 per cell), two-way ANOVA, Not sure', pr('grouped'), 'cell', { kind: 'twoway' }, {}, {}, [['basis', fn('assumedSmall')('n = 4 per cell')]]],
    ['grouped, Scheirer-Ray-Hare', pr('grouped'), 'cell', { kind: 'srh' }, {}, {}, [['basis', fn('notAssumedSmall')('n = 4 per cell')]]],
    ['grouped, two-way ANOVA, several values from the same animal: same-unit', pr('grouped'), 'cell', { kind: 'twoway' }, { unit: 'several' }, {},
      [['basis', fn('assumedSmall')('n = 4 per cell')], ['same-unit', fn('sameUnit')()]]],
    ['grouped, repeated-measures two-way ANOVA, several values from the same animal: no same-unit', pr('grouped'), 'cell', { kind: 'twoway', matching: 'cols' }, { unit: 'several' }, {},
      [['basis', fn('assumedSmall')('n = 4 per cell')]]],
    ['10 per group, one-way ANOVA: no basis and no limitation sentence', A.profile(ten), 'group', { kind: 'anova' }, {}, {}, []],
    ['10 per group, Roughly normal: still nothing', A.profile(ten), 'group', { kind: 'anova' }, { normalEvidence: 'normal' }, {}, []],
    ['Multiple t tests, 6 rows × 3, Welch, Not sure', rowsW, 'row', { kind: 'multi-t', test: 'welch' }, {}, { comparisons: 6, corrected: true }, [['basis', fn('assumedSmall')('n = 3 per group in each row')]]],
    ['Multiple t tests, Mann-Whitney, no correction over 6 rows', rowsMW, 'row', { kind: 'multi-t', test: 'mannwhitney', correction: 'none' }, {}, { comparisons: 6, corrected: false },
      [['basis', fn('notAssumedSmall')('n = 3 per group in each row')], ['no-correction', fn('noCorrection')(6)]]],
    ['Multiple t tests, paired, 7 pairs per row: AHA limitation', rowsP, 'row-pair', { kind: 'multi-t', test: 'paired' }, {}, {},
      [['basis', fn('assumedMid')('n = 7 pairs per row')], ['limitation', fn('limitation')('n = 7 pairs per row')]]],
    ['Multiple t tests, several values from the same animal, Welch: same-unit', rowsW, 'row', { kind: 'multi-t', test: 'welch' }, { unit: 'several' }, {},
      [['basis', fn('assumedSmall')('n = 3 per group in each row')], ['same-unit', fn('sameUnit')()]]],
  ];
  for (const [name, p, unit, spec, ans, res, want] of RN) {
    check('M5 reportNotes: ' + name, () => txt(notes(p, unit, spec, ans, res)) === txt(want.map(([id, text]) => ({ id, text }))));
  }
  check('M5 reportNotes: the AHA limitation sentence and the basis sentences quote the size the profile gives (unequal: smallest group)', () =>
    sizeOf(uneq, 'group') === `n = ${Math.min(...FIXTURES.unequal.map((g) => g.values.length))} in the smallest group` && uneq.nMin === 7
    && (notes(uneq, 'group', { kind: 'anova' }, {}, {}) || []).every((n) => n.text.includes('n = 7 in the smallest group')) && (notes(uneq, 'group', { kind: 'anova' }, {}, {}) || []).length > 0);
  check('M5 reportNotes: every sentence cites refs that resolve in Guidance.REFERENCES', () => RN.every(([, p, unit, spec, ans, res]) =>
    (notes(p, unit, spec, ans, res) || [null]).every((n) => n && n.refs.length > 0 && n.refs.every((id) => G.REFERENCES[id]))));
  check('M5 reportNotes: no sentence says “planned”', () => typeof A.reportNotes === 'function' && RN.every(([, p, unit, spec, ans, res]) => (notes(p, unit, spec, ans, res) || []).every((n) => !/planned/i.test(n.text))));
  // No peeking: the result is read for its counts only, and data shifted so that every engine P value
  // changes give the same sentences.
  check('M5 no peeking: reportNotes reads only comparisons and corrected from the result', () => {
    const seen = new Set();
    const res = new Proxy({ comparisons: 6, corrected: false, p: 0.01, statistic: 3.2 }, { get: (t, k) => { seen.add(k); return t[k]; } });
    notes(pr('four4'), 'group', { kind: 'anova', posthoc: 'lsd' }, {}, res);
    return seen.size > 0 && [...seen].every((k) => k === 'comparisons' || k === 'corrected');
  });
  for (const fx of ['four4', 'two3', 'unequal', 'normalized']) {
    check(`M5 no peeking: ${fx}: adding 1000 to one group changes the engine’s P values but not reportNotes`, () => {
      const g = FIXTURES[fx], s = shiftGroup(g, 1, 1000);
      const all = (groups) => J(['anova', 'kruskal', 'perm-anova', 'unpaired-t', 'mannwhitney'].flatMap((kind) => [{}, { normalEvidence: 'normal' }, { unit: 'several' }]
        .map((ans) => notes(A.profile(groups), 'group', { kind }, ans, { comparisons: 3, corrected: false }))));
      return typeof A.reportNotes === 'function' && enginePs(g)[0] !== enginePs(s)[0] && all(g) === all(s);
    });
  }
}

// Multiple t tests, Compare (project version 27): the findings, the report's size words and the card's line
// name what one test is about; with the default every word stays as before.
check('rows checks: with Compare on column groups, every finding says column group where it said row', () => {
  const rp = A.rowsProfile(gridItems(4, 3, 'mannwhitney'), 'mannwhitney');
  const words = (per) => A.checks(rp, Object.assign({ kind: 'multi-t', pairtest: 'mannwhitney', method: 'holm-sidak' }, per ? { per } : {}), {}).map((f) => (f.lead || '') + f.text).join(' | ');
  const rows = words(null), cols = words('column group'), both = words('comparison');
  return /\brows? tested\b/.test(rows) && /for each row can\./.test(rows)
    && cols === rows.replace(/\brows\b/g, 'column groups').replace(/\brow\b/g, 'column group')
    && both === rows.replace(/\brows\b/g, 'comparisons').replace(/\brow\b/g, 'comparison');
});
check('report: the size words follow Compare (each column group, each comparison)', () => {
  const pr = A.rowsProfile(gridItems(6, 3, 'welch'), 'welch');
  const basis = (unit) => A.reportNotes({ profile: pr, unit }, { kind: 'multi-t', test: 'welch' }, {}, {}).find((n) => n.id === 'basis').text;
  return basis('row').includes('n = 3 per group in each row') && basis('col').includes('n = 3 per group in each column group') && basis('cmp').includes('n = 3 per group in each comparison');
});
check('recommend: the Multiple t tests line follows Compare', () => {
  const why = (x) => A.recommend(Object.assign({ tableType: 'grouped', kinds: GROUPED_KINDS }, x), {}).tiers['multi-t'].why;
  return why({}) === 'One comparison per row, corrected across rows.' && why({ mtDirection: 'rowsWithinCol' }) === 'One comparison per column group, corrected across column groups.'
    && why({ mtDirection: 'simpleBoth' }) === 'One comparison per row and per column group, corrected across all of them.';
});

console.log(`${pass} statistical guidance checks passed${fail ? `, ${fail} FAILED` : ''}`);
process.exit(fail ? 1 : 0);
