/*
 * project-migrations.js — project schema versions ("v" in the project JSON). Pure.
 *
 *   ProjectMigrations.CURRENT           the version this MinaStat writes
 *   ProjectMigrations.migrate(project)  → { project, from, newer }
 *     Older projects are upgraded one step at a time (a new object; the input is not
 *     changed). A project from a newer MinaStat is returned as it is with newer: true:
 *     the desktop app then opens it as an unsaved copy, so it can never overwrite a
 *     file whose newer parts it does not understand.
 *
 * A version step is taken whenever a project may hold something an older MinaStat would
 * drop, reset or compute differently on its next save.
 *
 * Versions:  1  tables, results, graphs (no "v" field; MinaStat up to 1.2)
 *            2  adds the figures and assets lists
 *          3–9  optional fields of figure, asset and graph records, carried as saved
 *           10  multiple t tests (results of kind 'multi-t' on grouped tables)
 *           11  figure folders in the navigator (navigator.plans: tables filed under a figure; navigator.group)
 *        12–14  optional fields of figure records, carried as saved
 *           15  outlier removal recorded on a table (tables[].outlierRemoval)
 *           16  slanted x-axis labels on a graph (graphs[].spec.opts.xLabelAngle)
 *           17  an optional field of figure records, carried as saved
 *           18  a graph's legend hidden (graphs[].spec.opts.showLegend)
 *           19  a two-group test between two chosen columns of a wider table (results[].spec.pair)
 *           20  a table made by combining other tables (tables[].combinedFrom)
 *           21  data points beside the error bar (graphs[].spec.opts.pointsBesideErrorBar)
 *           22  a graph that shows several analyses: tests of one pair of columns each, sharing it (graphs[].alsoResultIds);
 *               the columns an analysis is about, by column id (results[].cols, tables[].columns[].id)
 *           23  permutation tests (results of kind 'perm-t', 'perm-paired' and 'perm-anova'; multiple
 *               t tests with test 'perm-welch' or 'perm-paired')
 *           24  the Holm-Bonferroni correction (correction value 'holm' in results[].spec.posthoc,
 *               .correction and .phmethod); Mann-Whitney or Wilcoxon comparisons for each pair after
 *               Kruskal-Wallis or Friedman (results[].spec.pairtest); two-way comparisons in both
 *               directions at once (results[].spec.phdir 'simpleBoth' and 'meansBoth')
 *           25  a Grouped table made by combining Grouped tables (tables[].combinedFrom with sources of type
 *               'grouped' and arrangement 'addGroups' or 'addRows')
 *           26  a one-way ANOVA that does not assume equal SDs (results[].spec.equalSD); what the user told MinaStat
 *               about a table's values (tables[].design)
 *           27  lognormal data: the lognormal t test and the Mann-Whitney test's ratio (results[].spec.lognormal),
 *               lognormality tests (results[].spec.distribution 'lognormal' or 'both' on kind 'normality'), and
 *               the graph error-bar choice "Geometric mean only" (graphs[].spec.opts.errorType 'geomean'); multiple
 *               t tests that compare rows within each column group, or both directions (results[].spec.direction
 *               'rowsWithinCol' or 'simpleBoth', results[].spec.colComparisons)
 *           28  the graph error-bar choices Median only, Median with interquartile range, Median with range and
 *               Median with 95% CI (graphs[].spec.opts.errorType 'median', 'median-iqr', 'median-range', 'median-ci95')
 *           29  a table holding the logarithms of another table, which it follows (tables[].logOf),
 *               and the lognormal one-way ANOVA (results[].spec.lognormal on kind 'anova')
 *           30  a second row of x-axis labels under a graph's group names (graphs[].spec.opts.xGroupLabels,
 *               with .xGroupLine 'bracket' or 'none' and .xGroupShorten; a grouped graph's column groups
 *               have their own, .xGroupColLabels, drawn while its factors are swapped)
 */
const ProjectMigrations = (function () {
  'use strict';

  const CURRENT = 30;
  // STEPS[n] upgrades a version-n project to version n + 1.
  const STEPS = {
    1: (p) => Object.assign({}, p, { v: 2, figures: Array.isArray(p.figures) ? p.figures : [], assets: Array.isArray(p.assets) ? p.assets : [] }),
    // Steps 2 to 8: new optional record fields. Records are carried exactly as saved.
    2: (p) => Object.assign({}, p, { v: 3 }),
    3: (p) => Object.assign({}, p, { v: 4 }),
    4: (p) => Object.assign({}, p, { v: 5 }),
    5: (p) => Object.assign({}, p, { v: 6 }),
    6: (p) => Object.assign({}, p, { v: 7 }),
    7: (p) => Object.assign({}, p, { v: 8 }),
    8: (p) => Object.assign({}, p, { v: 9 }),
    // Multiple t tests are a new analysis kind; older projects have none. A version-9
    // MinaStat cannot recompute one and shows an error in its place, so it must see
    // these as newer.
    9: (p) => Object.assign({}, p, { v: 10 }),
    // Tables filed under a figure folder and the grouping choice are new optional
    // navigator data; a version-10 MinaStat would drop them when it saves, so it must see
    // these as newer.
    10: (p) => Object.assign({}, p, { v: 11 }),
    // Steps 11 to 13: new optional record fields, carried exactly as saved.
    11: (p) => Object.assign({}, p, { v: 12 }),
    12: (p) => Object.assign({}, p, { v: 13 }),
    13: (p) => Object.assign({}, p, { v: 14 }),
    // An outlier-removal record on a table is new optional data; older projects have none.
    // A version-14 MinaStat would drop it when it saves (and with it the warning triangle),
    // so it must see these as newer.
    14: (p) => Object.assign({}, p, { v: 15 }),
    // Slanted x-axis labels are new optional data on a graph; older projects have none.
    // A version-15 MinaStat would draw the graph's labels level, so it must see these as newer.
    15: (p) => Object.assign({}, p, { v: 16 }),
    // A new optional record field, carried exactly as saved.
    16: (p) => Object.assign({}, p, { v: 17 }),
    // A hidden legend is a new key on a graph; older projects have none. A version-17 MinaStat
    // would draw the graph's legend again, so it must see these as newer.
    17: (p) => Object.assign({}, p, { v: 18 }),
    // A two-group test may name the two columns it compares in a wider table (results[].spec.pair);
    // older results have none and keep comparing the first two. A version-18 MinaStat would test the
    // first two columns under the chosen pair's name, so it must see these as newer.
    18: (p) => Object.assign({}, p, { v: 19 }),
    // A table made by Combine data records the tables it came from (tables[].combinedFrom); older
    // projects have none. A version-19 MinaStat would drop the record when it saves, and with it the
    // warning that a source changed, so it must see these as newer.
    19: (p) => Object.assign({}, p, { v: 20 }),
    // Points beside the error bar is a new key on a graph; older projects have none. A version-20
    // MinaStat would draw the points on the bar again, so it must see these as newer.
    20: (p) => Object.assign({}, p, { v: 21 }),
    // The analyses shown with a graph's own (tests of one pair of columns each) are new optional
    // graph data; older graphs show one analysis. A version-21 MinaStat would drop the list when
    // it saves, and those tests' brackets at the next data edit, so it must see these as newer.
    21: (p) => Object.assign({}, p, { v: 22 }),
    // Permutation tests are new analysis kinds (and new tests within multiple t tests); older
    // projects have none. A version-22 MinaStat cannot recompute one and shows an error in its
    // place, so it must see these as newer.
    22: (p) => Object.assign({}, p, { v: 23 }),
    // The Holm-Bonferroni correction and per-pair rank comparisons (results[].spec.pairtest) are new
    // values and a new field; older projects have none. A version-23 MinaStat would compute a
    // Holm-Bonferroni analysis as Holm-Šídák and per-pair comparisons as Dunn's, under the saved
    // choice, so it must see these as newer.
    23: (p) => Object.assign({}, p, { v: 24 }),
    // A table may now be combined from Grouped tables (tables[].combinedFrom with Grouped sources and
    // arrangement 'addGroups' or 'addRows'); older projects have none. A version-24 MinaStat would drop
    // that record as damaged when it opens the project, then save the table without it (and with it the
    // warning that a source changed), so it must see these as newer.
    24: (p) => Object.assign({}, p, { v: 25 }),
    // Welch's ANOVA (results[].spec.equalSD: false) and what the user told MinaStat about a table's
    // values (tables[].design) are a new field each; older projects have neither. A version-25
    // MinaStat would compute a Welch's ANOVA as an ordinary ANOVA under its name, and drop the
    // table's answers when it saves, so it must see these as newer.
    25: (p) => Object.assign({}, p, { v: 26 }),
    // The lognormal choices (results[].spec.lognormal, results[].spec.distribution on a normality
    // test, graphs[].spec.opts.errorType 'geomean') are new values; older projects have none. A
    // version-26 MinaStat would run a lognormal t test as an ordinary one under its name and drop the
    // choices when it saves, so it must see these as newer. Multiple t tests' Compare choice
    // (results[].spec.direction, .colComparisons) is new too: a version-26 MinaStat would compare the
    // column groups within each row instead.
    26: (p) => Object.assign({}, p, { v: 27 }),
    // The median error-bar choices (graphs[].spec.opts.errorType 'median', 'median-iqr', 'median-range',
    // 'median-ci95') are new values; older projects have none. A version-27 MinaStat would draw those
    // graphs as mean ± SEM (bar and grouped graphs) or mean ± SD (dot graphs) with no key, so it must
    // see these as newer.
    27: (p) => Object.assign({}, p, { v: 28 }),
    // A table may now hold the logarithms of another table and follow it (tables[].logOf); older
    // projects have none. A version-28 MinaStat would drop that record when it saves, leaving an
    // ordinary table with the values of the last save that no longer follows its original, so it
    // must see these as newer.
    28: (p) => Object.assign({}, p, { v: 29 }),
    // A graph may now draw a second row of labels under its group names (graphs[].spec.opts.xGroupLabels,
    // .xGroupColLabels, .xGroupLine, .xGroupShorten); older projects have none. A version-29 MinaStat would draw the graph
    // without that row and drop it on the next data edit, so it must see these as newer.
    29: (p) => Object.assign({}, p, { v: 30 }),
  };

  function migrate(project) {
    if (!project || typeof project !== 'object' || Array.isArray(project)) throw new Error('Invalid project structure');
    const from = project.v == null ? 1 : project.v;
    if (!Number.isInteger(from) || from < 1) throw new Error('Invalid project version: ' + JSON.stringify(project.v));
    if (from > CURRENT) return { project, from, newer: true };
    let p = project;
    for (let v = from; v < CURRENT; v++) p = STEPS[v](p);
    return { project: p, from, newer: false };
  }

  return { CURRENT, migrate };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ProjectMigrations;
