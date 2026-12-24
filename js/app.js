/*
 * app.js — MinaStat application controller.
 */
(function () {
  'use strict';
  const C = StatCore, T = StatTests, MX = StatMixed, N = StatNorm, S = Survival, D = DataLib, G = Guidance, SA = StatAdvice, LT = LogTransform;

  // ---------- formatting helpers ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  function el(tag, attrs = {}, ...kids) {
    const e = document.createElement(tag);
    for (const k in attrs) {
      if (k === 'class') e.className = attrs[k];
      else if (k === 'html') e.innerHTML = attrs[k];
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] != null && attrs[k] !== false) e.setAttribute(k, attrs[k]);
    }
    kids.flat().forEach((c) => { if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c)); });
    return e;
  }
  function num(v, d = 4) {
    if (v == null || Number.isNaN(v)) return '—';
    if (!isFinite(v)) return v > 0 ? '∞' : '−∞';
    const a = Math.abs(v);
    if (a !== 0 && (a >= 1e5 || a < 1e-4)) return v.toExponential(2);
    return (+v.toFixed(d)).toString();
  }
  function fmtP(p) {
    if (p == null || Number.isNaN(p)) return '—';
    if (p < 0.0001) return '< 0.0001';
    if (p > 0.9999) return '> 0.9999';
    return p.toFixed(4);
  }
  // A P value in a result table cell. A bound (< 0.0001, > 0.9999) is shown as before but
  // carries the exact value in data-exact for ⤓ CSV; any other P is the plain text. With
  // `withP` it reads like pText ("p < 0.0001"). Text contexts keep using fmtP/pText.
  function pCell(p, withP) {
    const text = withP ? pText(p) : fmtP(p);
    return /^[<>]/.test(fmtP(p)) ? el('span', { 'data-exact': (withP ? 'p = ' : '') + String(p) }, text) : text;
  }
  function reportP(p) { const text = fmtP(p); return 'p ' + (/^[<>]/.test(text) ? text : '= ' + text); }
  function stars(p) { return p < 0.0001 ? '****' : p < 0.001 ? '***' : p < 0.01 ? '**' : p < 0.05 ? '*' : 'ns'; }
  function toast(msg, ms = 2400) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, ms);
  }
  // File names keep letters from any script (e.g. Greek: “IFN-γ.png”), unlike \W.
  function safeFileName(name) { return String(name || 'figure').replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '') || 'figure'; }
  function download(filename, content, mime) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: filename }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---------- state ----------
  const App = {
    tables: [], results: [], graphs: [], figures: [], assets: [],
    active: null, // {view:'data'|'result'|'graph', id}
    navCollapsed: new Set(), // 'data:<tableId>' | 'result:<tableId>' | 'graph:<tableId>' | 'figure:<figureId>' | 'figure:none'
    navGroup: 'figure', // 'figure' (a folder per figure) | 'table' (one list); saved with the project
    navPlans: {}, // tableId → figureId: tables the author filed under a figure before any of their graphs is placed there
    navFilter: '', // text in the navigator's filter box; never saved
    navPicked: new Set(), // table ids picked with ⌘/Ctrl/Shift-click for Combine data; never saved
    counter: 1,
    projectFileName: null,  // display name of the open project file, or null when unsaved
    projectFileHandle: null, // File System Access handle (browser) so Save can overwrite
    projectSessionToken: null, // native recovery/checkpoint lineage; rotates on Save, never included in project JSON
  };
  function activeObj() {
    if (!App.active) return null;
    const list = App.active.view === 'data' ? App.tables : App.active.view === 'result' ? App.results : App.graphs;
    return list.find((x) => x.id === App.active.id);
  }
  function tableById(id) { return App.tables.find((t) => t.id === id); }
  function setActive(view, id) {
    App.active = { view, id };
    // New analyses/graphs and links from the content pane reveal their ancestors.
    // Opening a table itself leaves its disclosure state alone.
    const item = activeObj();
    if (view !== 'data' && item && tableById(item.tableId)) {
      const tableOpened = App.navCollapsed.delete('data:' + item.tableId);
      const groupOpened = App.navCollapsed.delete(view + ':' + item.tableId);
      const entry = navModel().byTable.get(item.tableId);
      const folders = !entry ? [] : entry.placed.length ? entry.placed.map((f) => f.figureId) : [entry.planned ? entry.planned.figureId : 'none'];
      const folderOpened = folders.map((id) => App.navCollapsed.delete('figure:' + id)).some(Boolean);
      if (tableOpened || groupOpened || folderOpened) saveState();
    }
    // A log table sits inside its original's branch: opening it, or anything of it, opens that branch
    // and the figure folders the original is drawn in.
    const nestedIn = logParent(tableById(view === 'data' ? id : item && item.tableId));
    if (nestedIn) {
      const entry = navModel().byTable.get(nestedIn.id);
      const folders = !entry ? [] : entry.placed.length ? entry.placed.map((f) => f.figureId) : [entry.planned ? entry.planned.figureId : 'none'];
      const opened = [App.navCollapsed.delete('data:' + nestedIn.id)].concat(folders.map((f) => App.navCollapsed.delete('figure:' + f)));
      if (opened.some(Boolean)) saveState();
    }
    renderNavigator(); renderContent();
    const navItem = $('#navigator .nav-item.active');
    if (navItem) navItem.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // Data edits must invalidate every graph/result derived from the edited table.
  // Visual controls are intentionally preserved while data-derived fields (means,
  // curves, regression and significance values) are rebuilt from the source table.
  const LINKED_VISUAL_OPTIONS = ['xGroupLabels', 'xGroupColLabels', 'xGroupLine', 'xGroupShorten', 'title', 'xLabel', 'yLabel', 'percent', 'atRisk', 'showCI', 'showPoints', 'errorType', 'colors', 'paletteId', 'barBorder', 'barOpacity', 'markStyle', 'barWidth', 'compactSpacing', 'markers', 'marker', 'pointColor', 'pointMarkers', 'fontStyle', 'sigStyle', 'legendPosition', 'showLegend', 'yAxis', 'xAxis', 'xLabelAngle', 'pointsBesideErrorBar', 'swapFactors'];
  // The chart types a graph can switch to, with their ribbon names. The Analysis ribbon
  // (renderGraphView) builds its chart-type buttons from this list.
  function chartTypesFor(spec) {
    return spec.chartType === 'survival' ? [['survival', 'Survival curve']]
      : spec.chartType === 'xy' ? [['xy', 'Scatter + regression']]
        : ['grouped', 'grouped-line'].includes(spec.chartType) ? [['grouped', 'Grouped bar'], ['grouped-line', 'Line / XY']]
          : spec.chartType === 'paired' ? [['paired', 'Before–after'], ['bar', 'Bar (group means)'], ['dot', 'Column scatter'], ['box', 'Box & whisker']]
            : [['bar', 'Bar + error'], ['dot', 'Column scatter'], ['box', 'Box & whisker']];
  }
  // The chart type chosen for a graph stays while the recomputed graph can be drawn as that type
  // (the choices its Chart type menu offers); otherwise the analysis's own type is used. A graph
  // an analysis draws as a column scatter (Kruskal-Wallis, Mann-Whitney) keeps a bar or box choice too.
  function compatibleChartType(current, fresh) {
    return chartTypesFor({ chartType: fresh }).some(([type]) => type === current) ? current : fresh;
  }
  // `fresh` is cloned so that several graphs of one analysis (a graph and its
  // duplicates) never share comparison toggles or other nested state.
  function mergeLinkedGraphSpec(graph, fresh) {
    const old = graph.spec || {}, oldOpts = old.opts || {};
    // The order the author gave the groups (or rows and series) is a visual choice too.
    fresh = GraphOrder.carry(old, structuredClone(fresh));
    const nextOpts = Object.assign({}, fresh.opts || {});
    LINKED_VISUAL_OPTIONS.forEach((key) => { if (oldOpts[key] !== undefined) nextOpts[key] = oldOpts[key]; });
    // A comparison's own bracket position (sig[k].offsetPt) follows it by name through a
    // recompute; a name used twice is ambiguous, so neither keeps its position.
    if (Array.isArray(oldOpts.sig) && Array.isArray(nextOpts.sig)) {
      const moved = new Map(), twice = new Set();
      oldOpts.sig.forEach((b) => { if (b && b.name && b.offsetPt) { if (moved.has(b.name)) twice.add(b.name); moved.set(b.name, b.offsetPt); } });
      nextOpts.sig.forEach((b) => { if (b && b.name && moved.has(b.name) && !twice.has(b.name)) b.offsetPt = moved.get(b.name); });
    }
    graph.spec = Object.assign({}, fresh, { chartType: compatibleChartType(old.chartType, fresh.chartType), opts: nextOpts });
  }
  // A result owns its graph (result.graphId) plus any duplicates made of it
  // (graph.resultId). The graph the result points at comes first.
  function linkedGraphsFor(result) {
    const graphs = App.graphs.filter((g) => g.id === result.graphId || (g.resultId != null && g.resultId === result.id));
    return graphs.sort((a, b) => (b.id === result.graphId) - (a.id === result.graphId));
  }
  function resultForGraph(graph) { return App.results.find((r) => r.graphId === graph.id || (graph.resultId != null && r.id === graph.resultId)); }
  // Every analysis a graph shows: the one it belongs to (above), then those shown with it
  // (graph.alsoResultIds, project version 22: tests of one pair of columns each, which can share
  // a graph). Analyses no longer in the project are left out.
  function shownResults(graph) {
    const first = resultForGraph(graph) || null;
    const rest = (Array.isArray(graph.alsoResultIds) ? graph.alsoResultIds : []).map((id) => App.results.find((r) => r.id === id)).filter((r) => r && r !== first);
    return (first ? [first] : []).concat(rest.filter((r, k) => rest.indexOf(r) === k));
  }
  // A graph's stored list of those further analyses: ids only, none twice; null when it has none.
  function alsoShown(graph) {
    const ids = Array.isArray(graph.alsoResultIds) ? graph.alsoResultIds.filter((id, k, all) => typeof id === 'string' && id && id !== graph.resultId && all.indexOf(id) === k) : [];
    return ids.length ? ids : null;
  }
  // The graphs that show an analysis, the analysis's own graph first.
  function graphsShowing(result) {
    return App.graphs.filter((g) => shownResults(g).includes(result)).sort((a, b) => (b.id === result.graphId) - (a.id === result.graphId));
  }
  // The two columns one two-group test compares, on a graph that shows every column with one
  // bracket: [i, j], lower first. null for any other analysis. Such tests can share a graph.
  function testedPairOf(result, outcome) {
    const g = outcome && outcome.graphSpec, sig = g && g.opts && g.opts.sig;
    if (!result.spec || !TWO_GROUP_TESTS.has(result.spec.kind) || !g || !['bar', 'dot', 'box'].includes(g.chartType) || !Array.isArray(sig) || sig.length !== 1) return null;
    const { i, j } = sig[0];
    return Number.isInteger(i) && Number.isInteger(j) && i !== j ? [Math.min(i, j), Math.max(i, j)] : null;
  }
  // The graph of the analyses shown together, from what compute() answered for each (`outcomes`,
  // in the same order): { spec }, { error } when it cannot be drawn, or {} for one analysis that
  // draws no graph (the graph then stays as it is). Several are tests of one pair each on the
  // same columns: the first one's graph with every test's bracket.
  function statisticsSpec(results, outcomes) {
    const failed = outcomes.findIndex((o) => o && o.error);
    if (failed >= 0) return { error: (results.length > 1 ? '“' + results[failed].name + '”: ' : '') + outcomes[failed].error };
    if (results.length < 2) return outcomes[0] && outcomes[0].graphSpec ? { spec: outcomes[0].graphSpec } : {};
    const columns = (o) => (o && o.graphSpec && Array.isArray(o.graphSpec.groups) ? o.graphSpec.groups.map((g) => g.name).join('\n') : null);
    const odd = results.findIndex((r, k) => !testedPairOf(r, outcomes[k]) || columns(outcomes[k]) !== columns(outcomes[0]));
    if (odd >= 0) return { error: '“' + results[odd].name + '” can no longer be shown with the other tests on this graph. Right-click the graph in the sidebar and untick it under Statistics.' };
    const base = outcomes[0].graphSpec;
    return { spec: Object.assign({}, base, { opts: Object.assign({}, base.opts, { sig: outcomes.map((o) => o.graphSpec.opts.sig[0]) }) }) };
  }
  function unavailableGraph(graph, message) {
    graph.spec = Object.assign({}, graph.spec, { unavailable: message, opts: Object.assign({}, graph.spec.opts, { sig: [] }) });
  }
  // ---------- which columns an analysis is about ----------
  // An analysis of a Column table names columns by their place among the columns that hold
  // data (table.groups()): the two of a two-group test (spec.pair, or the first two without
  // one), a control group (spec.control) and chosen comparisons (spec.pairs). Those places move
  // when a column before them is deleted, emptied or filled, and the analysis would then be of
  // other columns under its old name. So a result also records the columns themselves
  // (result.cols, by column id; project version 22), and the places in its spec are worked out
  // from that record whenever the table changes. A column that is gone or has no data gives
  // place -1, which the analysis reports as it reports any column it cannot find.
  //
  // The table's columns that hold data, in order: place k is groups()[k].
  const dataColumns = (table) => table.columns.filter((c, i) => table.numColumn(i).length > 0);
  // An id for a column, new among the table's columns and everything its results refer to
  // (a deleted column's id is never given to another column). A log table shares its original's
  // column ids, so whatever the log tables' results refer to is taken too.
  function columnId(table, column) {
    if (column.id) return column.id;
    const used = new Set(table.columns.map((c) => c.id).filter(Boolean));
    const owners = new Set([table.id].concat(LT.childrenOf(App.tables, table.id).map((k) => k.id)));
    App.results.forEach((r) => { if (owners.has(r.tableId) && r.cols) [].concat(r.cols.pair || [], r.cols.control || [], (r.cols.pairs || []).flat()).forEach((id) => used.add(id)); });
    let n = 1; while (used.has('c' + n)) n++;
    column.id = 'c' + n;
    return column.id;
  }
  // Records the columns a result's spec means now. Nothing is recorded for a place that names
  // no column (the result then stays by place, as before), or for a result that has a record.
  function bindColumns(table, result) {
    const spec = result.spec;
    if (!table || table.type !== 'column' || !spec || result.cols) return;
    const columns = dataColumns(table), valid = (i) => Number.isInteger(i) && i >= 0 && i < columns.length, cols = {};
    if (TWO_GROUP_TESTS.has(spec.kind)) {
      // Without a chosen pair: the first two columns (an unpaired t test only of a two-column table).
      const pair = Array.isArray(spec.pair) ? testedPair(spec.pair, columns.length) : columns.length === 2 || (spec.kind !== 'unpaired-t' && columns.length > 2) ? [0, 1] : null;
      if (pair) cols.pair = pair.map((i) => columnId(table, columns[i]));
    }
    if (['anova', 'rm-anova', 'kruskal', 'friedman', 'perm-anova'].includes(spec.kind)) {
      if ((spec.posthoc === 'dunnett' || spec.family === 'control') && valid(spec.control || 0)) cols.control = columnId(table, columns[spec.control || 0]);
      if (Array.isArray(spec.pairs) && spec.pairs.length && spec.pairs.every((pr) => Array.isArray(pr) && valid(pr[0]) && valid(pr[1]))) cols.pairs = spec.pairs.map((pr) => [columnId(table, columns[pr[0]]), columnId(table, columns[pr[1]])]);
    }
    if (Object.keys(cols).length) result.cols = cols;
  }
  // The places in every spec of the table's results, from the columns they record.
  function syncColumnPlaces(table) {
    if (table.type !== 'column') return;
    const place = new Map();
    dataColumns(table).forEach((c, k) => { if (c.id && !place.has(c.id)) place.set(c.id, k); });
    const at = (id) => (place.has(id) ? place.get(id) : -1);
    App.results.forEach((r) => {
      if (r.tableId !== table.id || !r.cols || !r.spec) return;
      const spec = r.spec, cols = r.cols;
      if (Array.isArray(cols.pair)) {
        const now = cols.pair.map(at), gone = now.some((i) => i < 0);
        if (gone) spec.pair = [-1, -1];
        // A test without a chosen pair stays without one while its columns are the first two. An unpaired
        // t test without one stays so on a wider table too, where it is unavailable, as before.
        else if (Array.isArray(spec.pair) ? true : spec.kind !== 'unpaired-t' && (now[0] !== 0 || now[1] !== 1)) spec.pair = now;
      }
      if (cols.control != null) spec.control = at(cols.control);
      // A chosen comparison with a column that is gone is left out; it returns with the column.
      // With none left the analysis is unavailable (chosenPairsGone): an empty list would mean every pair.
      if (Array.isArray(cols.pairs)) { const left = cols.pairs.map((pr) => pr.map(at)).filter((pr) => pr[0] >= 0 && pr[1] >= 0); spec.pairs = left.length ? left : [[-1, -1]]; }
    });
  }
  // The ids of `from` (a table's columns before it was rebuilt), given to the columns of the
  // same name in `to`, each id once, so that results keep meaning the same columns.
  function carryColumnIds(from, to) {
    const left = from.filter((c) => c.id);
    to.forEach((c) => { const k = left.findIndex((x) => x.name === c.name); if (k >= 0) c.id = left.splice(k, 1)[0].id; });
  }
  // ---------- log tables (js/log-transform.js, project version 29) ----------
  // A log table holds the logarithms of its original's values and follows it: it is rebuilt
  // whenever the original changes, and its own sheet cannot be edited.
  function logParent(t) { return t && t.logOf ? tableById(t.logOf.sourceTableId) || null : null; }
  // Every column of a Column table with log tables carries an id, which its log tables share, so the
  // columns a log table's analyses are about stay the same through renames, moves and deletions.
  function shareColumnIds(table) { if (table.type === 'column') table.columns.forEach((c) => columnId(table, c)); }
  // A log table that keeps its default name follows a rename of its original.
  function followLogName(table, child) {
    const s = LT.settings(child, child.logOf), was = child._logSourceName;
    if (was != null && was !== table.name && child.name === LT.defaultName(was, s)) child.name = LT.defaultName(table.name, s);
    child._logSourceName = table.name;
  }
  function followLogTables(table) {
    LT.childrenOf(App.tables, table.id).forEach((child) => {
      followLogName(table, child);
      shareColumnIds(table);
      LT.apply(table, child);
      refreshLinkedGraphs(child);
    });
  }
  // Every graph that shows an analysis of the table is rebuilt from those it shows; a graph of
  // the table that shows none is the table's plain graph.
  function refreshLinkedGraphs(table) {
    followLogTables(table);
    syncColumnPlaces(table);
    const outcomes = new Map();
    App.results.filter((r) => r.tableId === table.id).forEach((result) => {
      let computed;
      try { computed = compute(table, result.spec); }
      catch (err) {
        result.html = el('div', { class: 'note' }, 'Could not recompute this result after the data changed: ' + err.message);
        result.comparisons = null;
        outcomes.set(result, { error: 'Linked analysis unavailable: ' + err.message });
        return;
      }
      result.html = computed.html;
      result.comparisons = computed.comparisons || null;
      outcomes.set(result, computed);
    });
    App.graphs.forEach((graph) => {
      const results = shownResults(graph).filter((r) => r.tableId === table.id);
      if (!results.length) {
        if (graph.tableId !== table.id) return;
        try { mergeLinkedGraphSpec(graph, makeQuickGraphSpec(table)); }
        catch (err) { /* keep the last valid graph while the source is temporarily invalid */ }
        return;
      }
      const fresh = statisticsSpec(results, results.map((r) => outcomes.get(r)));
      if (fresh.error) unavailableGraph(graph, fresh.error);
      else if (fresh.spec) mergeLinkedGraphSpec(graph, fresh.spec);
    });
  }
  function tableChanged(table, rerender = false) {
    refreshLinkedGraphs(table);
    renderNavigator();
    syncLogTransformButton(); // its tooltip names the open table, which a rename changes
    saveState();
    const active = App.active;
    const activeSource = active && ((active.view === 'graph' && App.graphs.some((g) => g.id === active.id && g.tableId === table.id)) || (active.view === 'result' && App.results.some((r) => r.id === active.id && r.tableId === table.id)));
    if (rerender || activeSource) renderContent();
  }

  // ---------- navigator ----------
  function navDisclosure(key, label, children, className, ...kids) {
    children.hidden = App.navCollapsed.has(key);
    const toggle = el('button', {
      type: 'button', class: className, 'aria-controls': children.id,
      onclick: () => {
        if (toggle.dataset.locked) return;
        const hide = !children.hidden;
        if (hide) App.navCollapsed.add(key);
        else App.navCollapsed.delete(key);
        // A table used in two figures is listed in both folders: its rows open and close together.
        document.querySelectorAll('#navigator [data-nav-key]').forEach((other) => { if (other.dataset.navKey === key && other._navSync) other._navSync(hide); });
        syncNavCollapseButton();
        saveState();
      },
    }, el('span', { class: 'nav-caret', 'aria-hidden': 'true' }, '›'), ...kids);
    toggle.dataset.navKey = key;
    toggle._navSync = (hide) => { children.hidden = hide; update(); };
    function update() {
      const action = children.hidden ? 'Expand ' : 'Collapse ';
      toggle.setAttribute('aria-expanded', String(!children.hidden));
      toggle.setAttribute('aria-label', action + label);
      toggle.title = action + label;
    }
    update();
    return toggle;
  }
  // Results and graphs of one test differ only at the end of their names ("… · Student’s",
  // "… (copy)"), which a narrow sidebar would cut off. Keep those parts visible: options go
  // on a second line and a copy/number suffix never truncates. textContent stays the name.
  function leafLabel(name) {
    const text = String(name), sep = text.indexOf(' · ');
    if (sep > 0) {
      return el('span', { class: 'nav-label nav-label-2line' }, el('span', { class: 'nav-label-main' }, text.slice(0, sep)),
        el('span', { class: 'nav-label-variant' }, el('span', { class: 'nav-label-sep' }, ' · '), text.slice(sep + 3)));
    }
    const suffix = / \((?:copy(?: \d+)?|\d+)\)$/.exec(text);
    if (suffix && suffix.index > 0) {
      return el('span', { class: 'nav-label nav-label-suffixed' }, el('span', { class: 'nav-label-main' }, text.slice(0, suffix.index)),
        el('span', { class: 'nav-label-suffix' }, suffix[0]));
    }
    return el('span', { class: 'nav-label' }, text);
  }
  // Which figure folder each table is in (js/nav-figures.js).
  function navModel() { return NavFigures.build({ tables: App.tables, graphs: App.graphs, figures: App.figures, plans: App.navPlans }); }
  const NAV_TABLE_MIME = 'application/x-statlab-table';
  function renderNavigator() {
    const model = navModel(), q = App.navFilter.trim();
    // Folders need a figure to be about; a project with none keeps its single list.
    const grouped = App.navGroup === 'figure' && App.figures.length > 0;
    let serial = 0;
    const badge = (text, title, extra) => el('span', { class: 'nav-badge' + (extra ? ' ' + extra : ''), title }, text);
    // The figure a table is in, beside its name in the single list ("Fig 2"). Inside a figure's folder the folder
    // says it, so only a quiet count of the table's other figures is shown there.
    // A table made by Remove outlier says so, in both groupings (hover: the ⚠'s text). The row is
    // too narrow for it beside the name and a figure badge, so it takes a second line under the name.
    // A table made by Combine data says so the same way; the badge turns amber once a table it came from has changed.
    const tableBadges = (t, figureId) => placementBadges(t, figureId).concat(!t.outlierRemoval ? [] :
      [el('span', { class: 'nav-break', 'aria-hidden': 'true' }), badge('outlier removed', outlierFlagText(t.outlierRemoval), 'nav-badge-outlier')],
    !t.combinedFrom ? [] : [el('span', { class: 'nav-break', 'aria-hidden': 'true' }), combinedStatus(t).outOfDate
      ? badge('sources changed', combinedFlagText(t), 'nav-badge-outlier nav-badge-combined')
      : badge('combined', combinedFlagText(t), 'nav-badge-combined')]);
    const placementBadges = (t, figureId) => {
      const entry = model.byTable.get(t.id);
      if (!entry) return [];
      if (figureId == null) {
        return entry.placed.map((p) => badge('Fig ' + p.short, 'In ' + p.name))
          .concat(entry.planned ? [badge('Fig ' + entry.planned.short, 'Filed under ' + entry.planned.name)] : []);
      }
      // The sidebar is narrow: other figures are counted here and named on hover.
      const others = entry.placed.filter((p) => p.figureId !== figureId);
      return others.length ? [badge('+' + others.length, 'Also in ' + others.map((p) => p.name).join(', '), 'nav-badge-also')] : [];
    };
    const graphBadges = (g) => (model.byGraph.get(g.id) || []).map((p) => badge('Fig ' + p.short, 'In ' + p.name));
    const mk = (item, view, icon, ...kids) => el('button', {
        type: 'button', 'data-view': view, 'data-id': item.id,
        class: 'nav-item' + (App.active && App.active.view === view && App.active.id === item.id ? ' active' : '') + (view === 'data' && App.navPicked.has(item.id) ? ' nav-picked' : ''),
        'aria-current': App.active && App.active.view === view && App.active.id === item.id ? 'page' : null,
        title: item.name + '\nRight-click for options',
        draggable: view === 'data' ? 'true' : null,
        ondragstart: view === 'data' ? (e) => { e.dataTransfer.setData(NAV_TABLE_MIME, item.id); e.dataTransfer.effectAllowed = 'move'; } : null,
        // ⌘/Ctrl/Shift-click picks tables for Combine data; a plain click opens as before and drops the picks.
        onclick: (e) => { if (view === 'data' && (e.metaKey || e.ctrlKey || e.shiftKey)) { toggleNavPick(item.id); return; } clearNavPicks(); setActive(view, item.id); },
        oncontextmenu: (e) => navContextMenu(e, item, view),
      }, el('span', { class: 'ico', 'aria-hidden': 'true' }, icon), view === 'data' ? el('span', { class: 'nav-label' }, item.name) : leafLabel(item.name), ...kids);
    const leaves = (items, view, icon) => items.map((item) => el('li', { class: 'nav-entry' }, mk(item, view, icon, ...(view === 'graph' ? graphBadges(item) : []))));
    const group = (items, view, label, icon, table, index) => {
      const list = el('ul', { id: 'nav-' + view + '-' + index, class: 'nav-list nav-leaves nav-' + (view === 'result' ? 'results' : 'graphs'), 'aria-label': label + ' for ' + table.name }, ...leaves(items, view, icon));
      return el('li', { class: 'nav-group', 'data-view': view },
        navDisclosure(view + ':' + table.id, label + ' for ' + table.name, list, 'nav-group-toggle',
          el('span', { class: 'nav-label' }, label), el('span', { class: 'nav-count' }, String(items.length))), list);
    };

    const linked = new Map(App.tables.map((t) => [t.id, { results: [], graphs: [] }]));
    const unlinked = { results: [], graphs: [] };
    App.results.forEach((r) => (linked.get(r.tableId) || unlinked).results.push(r));
    App.graphs.forEach((g) => (linked.get(g.tableId) || unlinked).graphs.push(g));
    // One table with its Results and Graphs. `figureId` is the folder it is drawn in (null in the single list).
    // A log table is drawn inside its original's branch, first (`nestedIn` is the original), and
    // labelled by its transform ("log10") while it keeps its default name.
    const showsActiveOf = (t) => !!App.active && (App.active.view === 'result' ? linked.get(t.id).results : App.active.view === 'graph' ? linked.get(t.id).graphs : [])
      .some((item) => item.id === App.active.id);
    const branch = (t, figureId, nestedIn) => {
      const index = serial++;
      const { results, graphs } = linked.get(t.id), logs = nestedIn ? [] : LT.childrenOf(App.tables, t.id), count = results.length + graphs.length + logs.length;
      const children = el('ul', { id: 'nav-children-' + index, class: 'nav-list nav-children' });
      logs.forEach((k) => children.append(branch(k, figureId, t)));
      if (results.length) children.append(group(results, 'result', 'Results', '∑', t, index));
      if (graphs.length) children.append(group(graphs, 'graph', 'Graphs', '◧', t, index));
      const activeChild = showsActiveOf(t) || logs.some((k) => (App.active && App.active.view === 'data' && App.active.id === k.id) || showsActiveOf(k));
      const item = mk(t, 'data', t.type === 'survival' ? '⏱️' : t.type === 'xy' ? '📈' : '▦', ...tableBadges(t, figureId),
        count ? el('span', { class: 'nav-count', title: [plural(results.length, 'result'), plural(graphs.length, 'graph')].concat(logs.length ? [plural(logs.length, 'log table')] : []).join(', ') }, String(count)) : null);
      const short = nestedIn && LT.shortLabel(t, nestedIn.name);
      if (short) item.querySelector('.nav-label').textContent = short;
      const row = el('div', { class: 'nav-table-row' + (activeChild ? ' has-active-child' : '') },
        count ? navDisclosure('data:' + t.id, t.name, children, 'nav-toggle') : el('span', { class: 'nav-toggle-spacer', 'aria-hidden': 'true' }), item);
      return el('li', { class: 'nav-branch' + (nestedIn ? ' nav-branch-nested' : ''), 'data-table-id': t.id }, row, count ? children : null);
    };
    const names = (t) => [t.name].concat(linked.get(t.id).results.map((r) => r.name), linked.get(t.id).graphs.map((g) => g.name));
    // A table shows when it, or one of its log tables, matches the filter.
    const shown = (t, figureId) => NavFigures.matches(q, names(t).concat(...LT.childrenOf(App.tables, t.id).map(names)), model.byTable.get(t.id), figureId);
    // A figure's folder (fig null: tables in no figure). Dropping a table on its heading files the table there.
    const folder = (fig, tableIds) => {
      // A log table is drawn inside its original wherever the original is listed; on its own row only
      // in a figure's folder that does not list its original.
      const all = tableIds.map(tableById).filter((t) => t && !(logParent(t) && (!fig || tableIds.includes(logParent(t).id)))), rows = all.filter((t) => shown(t, fig ? fig.id : undefined));
      if (q ? !rows.length : (!fig && !all.length)) return null;
      const name = fig ? fig.name : 'Not in a figure', index = serial++;
      const body = el('ul', { id: 'nav-figure-body-' + index, class: 'nav-list nav-figure-body' }, ...rows.map((t) => branch(t, fig ? fig.id : undefined)));
      if (!all.length) body.append(el('li', { class: 'nav-empty' }, 'No tables yet. Drag one here to file it.'));
      const toggle = navDisclosure('figure:' + (fig ? fig.id : 'none'), name, body, 'nav-figure-toggle', el('span', { class: 'nav-label' }, name));
      // While a filter is typed, every folder with a match is open and stays open.
      if (q) { toggle.dataset.locked = 'true'; toggle._navSync(false); toggle.title = 'Clear the filter to close this folder'; }
      // A closed folder holding the open table, result or graph says so, as a closed table row does.
      const holdsActive = !!App.active && rows.flatMap((t) => [t].concat(LT.childrenOf(App.tables, t.id))).some((t) => App.active.view === 'data' ? App.active.id === t.id
        : (App.active.view === 'result' ? linked.get(t.id).results : App.active.view === 'graph' ? linked.get(t.id).graphs : []).some((item) => item.id === App.active.id));
      // A figure's heading has a right-click menu (Shift+F10 or the menu key on its toggle); Not in a figure has none.
      if (fig) toggle.addEventListener('keydown', (e) => {
        if (e.key !== 'ContextMenu' && !(e.shiftKey && e.key === 'F10')) return;
        e.preventDefault();
        const r = toggle.getBoundingClientRect();
        navFigureMenu(r.left + 12, r.bottom, fig.id, true);
      });
      const head = el('div', { class: 'nav-figure-head' + (holdsActive ? ' has-active-child' : ''),
        oncontextmenu: fig ? (e) => { e.preventDefault(); navFigureMenu(e.clientX, e.clientY, fig.id); } : null }, toggle,
        // The count ends the row, as on table rows: the button stays clear of the sidebar's scrollbar.
        el('span', { class: 'nav-count', title: plural(rows.length, 'table') }, String(rows.length)));
      const carriesTable = (e) => Array.from(e.dataTransfer.types || []).includes(NAV_TABLE_MIME);
      head.addEventListener('dragover', (e) => { if (!carriesTable(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; head.classList.add('nav-drop'); });
      head.addEventListener('dragleave', () => head.classList.remove('nav-drop'));
      head.addEventListener('drop', (e) => {
        head.classList.remove('nav-drop');
        if (!carriesTable(e)) return;
        e.preventDefault(); planTable(e.dataTransfer.getData(NAV_TABLE_MIME), fig ? fig.id : null);
      });
      return el('li', { class: 'nav-figure', 'data-figure-id': fig ? fig.id : '' }, head, body);
    };

    ['figure', 'table'].forEach((g) => { const b = $('#nav-group-' + g); if (b) b.setAttribute('aria-pressed', String(App.navGroup === g)); });
    const filter = $('#nav-filter'); if (filter && filter.value !== App.navFilter) filter.value = App.navFilter;
    // Names are text nodes; innerHTML is used here only to clear existing lists.
    const tl = $('#nav-tables'); tl.innerHTML = '';
    tl.classList.toggle('nav-by-figure', grouped);
    if (!App.tables.length) tl.append(el('li', { class: 'nav-empty' }, 'No tables yet'));
    else if (grouped) {
      model.figures.forEach((f) => { const node = folder(f, f.tables.map((r) => r.tableId)); if (node) tl.append(node); });
      const none = folder(null, model.unassigned); if (none) tl.append(none);
    } else App.tables.filter((t) => !logParent(t) && shown(t)).forEach((t) => tl.append(branch(t)));
    if (App.tables.length && !tl.children.length) tl.append(el('li', { class: 'nav-empty' }, 'No tables match'));
    // An empty figure to plan tables for, where a new folder would appear.
    if (App.navGroup === 'figure' && !q) tl.append(el('li', { class: 'nav-add-figure' },
      el('button', { id: 'btn-nav-figure', type: 'button', 'data-ui-tip': NAV_NEW_FIGURE_TIP, onclick: addNavFigure }, '＋ New figure')));

    // Older or partially recovered projects must not silently lose orphaned items.
    const ul = $('#nav-unlinked'); ul.innerHTML = '';
    $('#nav-unlinked-section').hidden = !unlinked.results.length && !unlinked.graphs.length;
    if (unlinked.results.length) ul.append(el('li', { class: 'nav-group' }, el('div', { class: 'nav-group-label' }, 'Results'),
      el('ul', { class: 'nav-list nav-leaves nav-results' }, ...leaves(unlinked.results, 'result', '∑'))));
    if (unlinked.graphs.length) ul.append(el('li', { class: 'nav-group' }, el('div', { class: 'nav-group-label' }, 'Graphs'),
      el('ul', { class: 'nav-list nav-leaves nav-graphs' }, ...leaves(unlinked.graphs, 'graph', '◧'))));
    syncNavCollapseButton();
  }
  // Every disclosure the navigator can draw: each table, its Results and Graphs, each figure folder.
  function navDisclosureKeys() {
    return App.tables.flatMap((t) => ['data:', 'result:', 'graph:'].map((prefix) => prefix + t.id))
      .concat(App.figures.map((f) => 'figure:' + f.id), ['figure:none']);
  }
  // The header button reads Expand all once every list drawn is closed, otherwise Collapse all.
  function syncNavCollapseButton() {
    const button = $('#btn-nav-collapse'); if (!button) return;
    const keys = Array.from(document.querySelectorAll('#nav-tables [data-nav-key]'), (b) => b.dataset.navKey);
    const closed = keys.length > 0 && keys.every((key) => App.navCollapsed.has(key));
    const label = closed ? 'Expand all' : 'Collapse all';
    button.textContent = closed ? '⊞' : '⊟';
    button.disabled = !keys.length;
    button.setAttribute('aria-expanded', String(!closed));
    button.setAttribute('aria-label', label);
    // MinaStat's own tooltip shows at once on hover and keyboard focus (js/ui-controls.js), not after the native delay.
    const folders = App.navGroup === 'figure' && App.figures.length > 0;
    button.dataset.uiTip = !keys.length ? 'Collapse all: nothing to collapse yet'
      : closed ? 'Expand all: open every ' + (folders ? 'figure folder, ' : '') + 'table and its results and graphs'
        : folders ? 'Collapse all: show only the figure folders. Open a folder to see its tables.'
          : 'Collapse all: show only the data tables. Open a table to see its results and graphs.';
  }
  // Collapse all closes every folder, table and Results/Graphs list, so a folder opened next shows
  // just its tables. Expand all opens every one. Saved as the carets' own choices are.
  function setNavAllCollapsed(collapse) {
    if (collapse) navDisclosureKeys().forEach((key) => App.navCollapsed.add(key));
    else App.navCollapsed.clear();
    renderNavigator(); saveState();
  }
  function toggleNavAllCollapsed() {
    setNavAllCollapsed($('#btn-nav-collapse').getAttribute('aria-expanded') === 'true');
  }
  // File a table under a figure (figureId null: under none). A table whose graph is on a panel of a figure record
  // follows that figure and cannot be filed elsewhere, so the list never disagrees with such a record.
  function planTable(tableId, figureId) {
    const t = tableById(tableId); if (!t) return false;
    const entry = navModel().byTable.get(tableId);
    if (entry && entry.placed.length) {
      toast('"' + t.name + '" belongs to ' + entry.placed.map((p) => p.name).join(' and ') + ' as saved in this project and cannot be moved here.');
      return false;
    }
    const fig = figureId == null ? null : App.figures.find((f) => f.id === figureId);
    if (figureId != null && !fig) { toast('The figure is no longer in this project'); return false; }
    if ((entry && entry.planned ? entry.planned.figureId : null) === (fig ? fig.id : null)) return false;
    if (fig) App.navPlans[tableId] = fig.id; else delete App.navPlans[tableId];
    if (fig) App.navCollapsed.delete('figure:' + fig.id);
    renderNavigator(); saveState();
    toast(fig ? '"' + t.name + '" filed under ' + fig.name : '"' + t.name + '" moved to Not in a figure');
    return true;
  }
  function setNavGroup(group) {
    if (group !== 'figure' && group !== 'table') throw new Error('Unknown navigator grouping: ' + group);
    if (App.navGroup === group) return;
    App.navGroup = group; renderNavigator(); saveState();
  }
  function setNavFilter(text) { App.navFilter = String(text || ''); renderNavigator(); }
  // The top row's button and the one below the folders say the same (the top one is in index.html).
  const NAV_NEW_FIGURE_TIP = 'New figure: add an empty figure folder to file data tables under.';
  function addNavFigure() {
    const id = freshId('f_');
    setFigures(App.figures.concat([NavFigures.folder(id)]));
    const fig = App.figures.find((f) => f.id === id);
    renderNavigator(); saveState();
    toast(fig.name + ' created. Drag data tables onto it to file them.');
    return fig;
  }
  // The top row's ＋ New figure: By table has no folders, so it switches to By figure (saved, as that button's
  // choice is) to show the new one. A typed filter is left as it is.
  function addNavFigureFromTop() {
    if (App.navGroup !== 'figure') setNavGroup('figure');
    return addNavFigure();
  }
  // A typed name stays; the folder keeps its number, so the folders after it keep theirs.
  function renameFigure(id, name) {
    if (!App.figures.some((f) => f.id === id)) { toast('The figure is no longer in this project'); return; }
    const at = App.figures.findIndex((f) => f.id === id);
    setFigures(App.figures.map((f, i) => (i === at ? Object.assign({}, f, { name, autoName: false }) : f)));
    renderNavigator(); saveState();
  }
  // What a figure holds besides its name: '' for a folder. A record that came with panels or drawings is kept
  // as it is and is not deleted here.
  function figureHoldings(fig) {
    const held = NavFigures.holdings(fig);
    return held.panels || held.drawings ? 'Holds saved data.' : '';
  }
  // Right-click on a figure's folder. From the keyboard the first item takes focus.
  function navFigureMenu(x, y, figureId, keyboard) {
    const fig = App.figures.find((f) => f.id === figureId); if (!fig) return;
    const held = figureHoldings(fig);
    showContextMenu(x, y, [
      { label: '✎ Rename…', onClick: () => renameNavItem(fig, 'figure', (name) => renameFigure(fig.id, name)) },
      { sep: true },
      { label: '🗑 Delete figure', danger: true, disabled: !!held, title: held ? held + ' This version of MinaStat keeps it as it is.' : null, onClick: () => deleteEmptyFigure(fig.id) },
    ]);
    if (keyboard) { const first = $('#ctx-menu .ctx-item[tabindex="0"]'); if (first) first.focus(); }
  }
  // Deleting a folder deletes nothing else: its tables, results and graphs stay, and the tables filed under it move
  // to Not in a figure. It asks first when tables are filed under it, because this cannot be undone.
  function deleteEmptyFigure(id) {
    const fig = App.figures.find((f) => f.id === id);
    if (!fig || App.figures.some((f) => f.id === id && figureHoldings(f))) return false;
    const filed = Object.keys(App.navPlans).filter((tableId) => App.navPlans[tableId] === id);
    if (filed.length && !confirm('Delete "' + fig.name + '"? Its ' + plural(filed.length, 'table') + ' will stay in the project, under Not in a figure.')) return false;
    filed.forEach((tableId) => { delete App.navPlans[tableId]; });
    App.navCollapsed.delete('figure:' + id);
    setFigures(App.figures.filter((f) => f.id !== id));
    renderNavigator(); saveState();
    toast(fig.name + ' deleted.');
    return true;
  }

  // ---------- content dispatch ----------
  let graphResizeObserver = null;
  function renderContent() {
    const c = $('#content');
    const active = c.contains(document.activeElement) ? document.activeElement : null;
    // Popup commands are recreated inside a closed panel; restore their surviving
    // trigger rather than attempting to focus the now-hidden command by its ID.
    const focusId = active?.closest('.ui-popup')?.dataset.trigger || active?.id;
    UiControls.closeAll(c);
    if (graphResizeObserver) { graphResizeObserver.disconnect(); graphResizeObserver = null; }
    c.classList.toggle('is-graph', App.active?.view === 'graph');
    c.innerHTML = '';
    if (!App.active) { c.append(emptyState()); return; }
    if (App.active.view === 'data') renderDataView(c, activeObj());
    else if (App.active.view === 'result') renderResultView(c, activeObj());
    else if (App.active.view === 'graph') renderGraphView(c, activeObj());
    else c.append(emptyState());
    syncLogTransformButton();
    if (focusId) c.querySelector('#' + CSS.escape(focusId))?.focus({ preventScroll: true });
  }
  function emptyState() {
    return el('div', { class: 'empty-state' },
      el('div', { class: 'es-ico' }, '📊'),
      el('h2', {}, 'Welcome to MinaStat'),
      el('div', {}, 'Create a data table, import from Excel/CSV, or load an example to get started.'),
      el('div', { style: 'margin-top:18px;display:flex;gap:10px;justify-content:center' },
        el('button', { class: 'btn btn-accent', onclick: () => loadExample('twogroups') }, 'Load an example'),
        el('button', { class: 'btn', onclick: newTable }, '＋ New table'),
        el('button', { class: 'btn', onclick: openImport }, '⇪ Import data')));
  }

  // ---------- data view ----------
  function renderDataView(root, table) {
    if (!table) return;
    const head = el('div', { class: 'view-head' });
    const titleInput = el('input', {
      value: table.name, oninput: (e) => { table.name = e.target.value; tableChanged(table); },
    });
    head.append(el('h1', { class: 'view-title' }, titleInput));
    const typeLabels = { column: 'Column data', xy: 'XY data', survival: 'Survival data', grouped: 'Grouped data' };
    head.append(el('span', { class: 'badge' }, typeLabels[table.type] || 'Data'));

    const source = logParent(table);
    const typeSel = el('select', { class: 'inp', disabled: source ? true : null, title: source ? 'Follows ' + source.name : null, onchange: (e) => changeType(table, e.target.value) },
      ...['column', 'grouped', 'xy', 'survival'].map((t) => el('option', { value: t, selected: table.type === t }, { column: 'Column (groups)', grouped: 'Grouped (two-way)', xy: 'XY (correlation)', survival: 'Survival' }[t])));
    const actions = el('div', { class: 'view-actions' },
      el('span', { class: 'muted', style: 'align-self:center;font-size:12px' }, 'Type:'), typeSel,
      el('button', { class: 'btn btn-accent', onclick: () => openAnalyze(table) }, '∑ Analyze'),
      el('button', { class: 'btn', 'data-ui-tip': 'Open this table’s graph — made the first time, then kept in sync with the data. Use ⧉ Duplicate on a graph for a separate version.', onclick: () => quickGraph(table) }, '◧ Graph'),
      el('button', { class: 'btn', id: 'table-csv', 'data-ui-tip': 'Export CSV: save this table’s values as a .csv file for Excel or R.', onclick: () => exportTableCSV(table) }, '⤓ CSV'),
      el('button', { class: 'btn btn-ghost', 'data-ui-tip': 'Delete this table and its analyses and graphs', onclick: () => deleteTable(table.id) }, '🗑 Delete'));
    head.append(actions);
    const flag = outlierFlag(table.id);
    if (flag) head.append(flag);
    const combined = combinedFlag(table.id);
    if (combined) head.append(combined);
    root.append(head);
    const stale = combinedBanner(table);
    if (stale) root.append(stale);

    if (source) root.append(logTableBanner(table, source));
    else root.append(el('div', { class: 'tip' }, '💡',
      table.type === 'survival'
        ? el('span', {}, 'Each row is one subject. ', el('b', {}, 'Time'), ' = follow-up time, ', el('b', {}, 'Status'), ' = 1 for event/death or 0 for censored, ', el('b', {}, 'Group'), ' = treatment label. Paste from Excel with Ctrl+V.')
        : table.type === 'xy'
          ? el('span', {}, 'First column is ', el('b', {}, 'X'), '; the next column is ', el('b', {}, 'Y'), '. Paste from Excel/CSV with Ctrl+V.')
          : table.type === 'grouped'
            ? el('span', {}, 'A ', el('b', {}, 'two-factor'), ' layout: each ', el('b', {}, 'row'), ' is one level of the first factor (e.g. time), each ', el('b', {}, 'column group'), ' is a level of the second factor (e.g. genotype), and the ', el('b', {}, 'side-by-side subcolumns'), ' are replicates. Runs a two-way ANOVA, or one t test per row (multiple t tests).')
            : el('span', {}, 'Each column is a group/condition; each row is a replicate. ', el('b', {}, 'Paste from Excel or CSV with Ctrl+V'), ' — empty cells are ignored.')));

    const sheetCol = el('div', { class: 'sheet-col' });
    sheetCol.append(buildSheet(table));

    const tools = el('div', { class: 'grid-tools' },
      el('button', { class: 'btn btn-sm', onclick: () => addAndReveal(table, () => table.addRow(), 'row') }, '＋ Row'),
      table.type === 'grouped'
        ? el('button', { class: 'btn btn-sm', onclick: () => addAndReveal(table, () => table.addGroup(), 'col') }, '＋ Group')
        : el('button', { class: 'btn btn-sm', onclick: () => addAndReveal(table, () => table.addColumn(), 'col') }, '＋ Column'),
      table.type === 'grouped'
        ? el('button', { class: 'btn btn-sm', onclick: () => addAndReveal(table, () => table.addReplicate(), 'col') }, '＋ Replicate')
        : null,
      table.type !== 'survival'
        ? el('button', { class: 'btn btn-sm', title: 'Swap rows and columns', onclick: () => transposeTable(table) }, '⇄ Transpose')
        : null,
      el('button', { class: 'btn btn-sm btn-ghost', onclick: () => { table.rows.forEach((r) => r.fill('')); tableChanged(table, true); toast('Cleared'); } }, 'Clear data'));
    if (source) sheetCol.append(el('div', { class: 'log-ro-note', id: 'log-ro-note' }, `Values follow ${source.name}, so this sheet cannot be edited here. To change a value, edit ${source.name}. Cells show 4 decimals; analyses use the full value.`));
    else {
      sheetCol.append(tools);
      if (table.type !== 'survival') sheetCol.append(el('div', { class: 'note', style: 'margin-top:6px;font-size:11.5px' }, 'Tip: paste with Ctrl+V, or Ctrl+Shift+V to paste transposed, or right-click a cell. Use ⇄ Transpose to flip existing data.'));
    }

    root.append(el('div', { class: 'data-body' }, buildNotesPanel(table), sheetCol));
  }

  // The line above a log table's sheet: what it holds, that it follows its original, and the values with no logarithm.
  function logTableBanner(table, source) {
    const s = LT.settings(table, table.logOf), skipped = table._logSkipped || [];
    const what = table.type === 'xy' ? (s.axes.length === 2 ? 'each X and Y value' : s.axes[0] === 'x' ? 'each X value' : 'each Y value') : 'each value';
    return el('div', { class: 'tip log-banner', id: 'log-banner', role: 'status' }, el('span', { 'aria-hidden': 'true' }, '↳'),
      el('div', { class: 'log-banner-text' },
        el('b', {}, `${LT.BASES[s.base].pretty} of ${what} in ${source.name}.`),
        ` This table follows ${source.name}: change a value there and its logarithm changes here, with this table’s analyses and graphs.`,
        table._logRefusal ? el('div', { class: 'log-banner-skip' }, `${table._logRefusal} Change ${source.name} back to Column, Grouped or XY data to see its logarithms here.`) : null,
        skipped.length ? el('div', { class: 'log-banner-skip', id: 'log-banner-skipped' }, `${skipped.length} value${skipped.length > 1 ? 's have' : ' has'} no logarithm (${LT.whyWords(skipped)}), so ${skipped.length > 1 ? 'their cells are' : 'its cell is'} blank: ${LT.describe(skipped, source)}.`) : null),
      el('button', { type: 'button', class: 'btn btn-sm', id: 'log-open-source', onclick: () => setActive('data', source.id) }, 'Open ' + source.name));
  }
  // The table the open view is about: the open table, or the table of the open result or graph.
  function viewedTable() {
    const a = App.active; if (!a) return null;
    if (a.view === 'data') return tableById(a.id) || null;
    const o = activeObj(); return o && o.tableId ? tableById(o.tableId) || null : null;
  }
  // The Data menu's Log transform… acts on that table; greyed, with the reason, when it cannot.
  function syncLogTransformButton() {
    const b = $('#btn-log-transform'); if (!b) return;
    const t = viewedTable(), why = LT.refusal(t);
    b.disabled = !!why;
    b.dataset.uiTip = why ? 'Log transform: ' + why : 'Log transform “' + t.name + '”: a new table holding the logarithm of each value, under it. “' + t.name + '” is not changed.';
  }
  // Log transform dialog (#modal-log-transform): the base, for XY tables which values, a preview of
  // the first rows, the values with no logarithm and the new table's name. Nothing is made until Create table.
  let logDialog = null; // { table, base, axes, name (typed, or null) }
  function openLogTransform(table) {
    const why = LT.refusal(table);
    if (why) { toast(why); return; }
    logDialog = { table, base: 'log10', axes: ['y'], name: null };
    renderLogDialog();
    showModal('modal-log-transform');
    const first = $('#log-body input:checked'); if (first) first.focus();
  }
  function renderLogDialog() {
    const d = logDialog, t = d.table, s = LT.settings(t, d), noAxes = t.type === 'xy' && !d.axes.length;
    const { rows, skipped } = LT.build(t, s);
    $('#log-sub').textContent = `Makes a new table holding the logarithm of each value in ${t.name}. ${t.name} is not changed, and nothing is made until you press Create table.`;
    const body = $('#log-body'); body.innerHTML = '';
    body.append(el('div', { class: 'log-sec', id: 'log-bases' }, el('div', { class: 'log-label' }, 'Logarithm'),
      ...Object.keys(LT.BASES).map((k) => el('label', { class: 'log-radio' },
        el('input', { type: 'radio', name: 'log-base', value: k, checked: k === s.base, onchange: () => { d.base = k; renderLogDialog(); } }),
        el('span', {}, el('b', {}, LT.BASES[k].pretty), ' — ', LT.BASES[k].desc, k === 'log10' ? el('span', { class: 'muted' }, ' (default)') : null)))));
    if (t.type === 'xy') body.append(el('div', { class: 'log-sec', id: 'log-axes' }, el('div', { class: 'log-label' }, 'Transform'),
      ...[['y', 'Y values'], ['x', 'X values']].map(([a, label]) => el('label', { class: 'log-radio' },
        el('input', { type: 'checkbox', value: a, checked: d.axes.includes(a), onchange: (e) => { d.axes = e.target.checked ? d.axes.concat(a) : d.axes.filter((x) => x !== a); renderLogDialog(); } }),
        el('span', {}, label))),
      noAxes ? el('div', { class: 'note', id: 'log-axes-none', style: 'color:var(--warn)' }, 'Tick Y values, X values or both.') : null));
    // The first rows that hold values, and at most six columns.
    const names = t.type === 'grouped' ? t.groupNames.flatMap((g) => Array.from({ length: t.nsub }, (_, k) => g + (t.nsub > 1 ? ' ' + (k + 1) : ''))) : t.columns.map((c) => c.name);
    const shownCols = names.slice(0, 6), shownRows = t.rows.map((r, i) => i).filter((i) => t.rows[i].some((v) => String(v).trim() !== '')).slice(0, 3);
    const missing = new Map(skipped.map((x) => [x.r + ',' + x.c, x]));
    body.append(el('div', { class: 'log-sec' }, el('div', { class: 'log-label' }, 'Preview ', el('span', { class: 'muted', style: 'font-weight:400' }, `(first rows of ${t.name})`)),
      el('table', { class: 'log-preview', id: 'log-preview' },
        el('thead', {}, el('tr', {}, el('th', {}, '#'), shownCols.map((n) => el('th', {}, n)))),
        el('tbody', {}, shownRows.map((i) => el('tr', {}, el('td', {}, String(i + 1)), shownCols.map((_, c) => {
          const v = t.rows[i][c] == null ? '' : String(t.rows[i][c]).trim(), out = rows[i][c];
          if (missing.has(i + ',' + c)) return el('td', { class: 'log-none' }, v.replace(/^-/, '−') + ' → blank');
          if (v === '' || noAxes || out === v) return el('td', {}, v);
          return el('td', {}, v, el('span', { class: 'arrow' }, ' → '), LT.display(out));
        })))))));
    if (skipped.length && !noAxes) body.append(el('div', { class: 'log-warn', id: 'log-skipped', role: 'status' }, '⚠ ',
      el('b', {}, `${skipped.length} value${skipped.length > 1 ? 's have' : ' has'} no logarithm`), ` (${LT.whyWords(skipped)}): ${LT.describe(skipped, t)}. `,
      `${skipped.length > 1 ? 'Their cells are' : 'Its cell is'} left blank in the new table, so its analyses leave ${skipped.length > 1 ? 'them' : 'it'} out.`));
    const nameInput = el('input', { class: 'inp log-name', id: 'log-name', value: d.name != null ? d.name : LT.defaultName(t.name, s), 'aria-label': 'Name of the new table',
      oninput: (e) => { d.name = e.target.value; },
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#log-create').click(); } } });
    body.append(el('div', { class: 'log-sec' }, el('div', { class: 'log-label' }, 'New table'), nameInput,
      el('div', { class: 'note', style: 'margin-top:6px' }, `It goes under ${t.name} in the sidebar. It follows ${t.name}: when a value there changes, its logarithm here changes too, and the new table’s analyses and graphs update.`)));
    const foot = $('#log-foot'); foot.innerHTML = '';
    foot.append(el('button', { type: 'button', class: 'btn', id: 'log-cancel', onclick: () => hideModal('modal-log-transform') }, 'Cancel'),
      el('button', { type: 'button', class: 'btn btn-accent', id: 'log-create', disabled: noAxes ? true : null,
        onclick: () => { if (noAxes) return; const name = $('#log-name').value.trim(); hideModal('modal-log-transform'); createLogTable(t, s, name); } }, 'Create table'));
  }
  // A new log table of `source`, right after its original and the log tables already made from it.
  function createLogTable(source, s, name) {
    if (tableById(source.id) !== source || LT.refusal(source)) return;
    shareColumnIds(source);
    const child = new D.DataTable(source.type, uniqueName(name || LT.defaultName(source.name, s), new Set(App.tables.map((t) => t.name))));
    child.logOf = LT.record(source, s);
    LT.apply(source, child);
    child._logSourceName = source.name;
    const after = LT.childrenOf(App.tables, source.id).pop() || source;
    App.tables.splice(App.tables.indexOf(after) + 1, 0, child);
    setActive('data', child.id);
    saveState();
    toast('Made “' + child.name + '” under ' + source.name + '. ' + source.name + ' is not changed.', 6000);
  }

  // ---------- per-dataset notes panel (left of the sheet) ----------
  let notesCollapsed = false;
  function buildNotesPanel(table) {
    if (notesCollapsed) {
      return el('div', { class: 'notes-panel collapsed' },
        el('button', { class: 'notes-showbtn', title: 'Show notes', onclick: () => { notesCollapsed = false; renderContent(); } }, '📝'));
    }
    const ta = el('textarea', {
      class: 'notes-area', spellcheck: 'true',
      placeholder: 'Notes for this dataset…\n\nRecord observations, methods, or context here. Opening a .prism file drops what Prism recorded (which tests were run and their results) into this space automatically — then you can add your own notes below it.',
      oninput: (e) => { table.notes = e.target.value; saveState(); },
    });
    ta.value = table.notes || '';
    return el('div', { class: 'notes-panel' },
      el('div', { class: 'notes-head' },
        el('span', { class: 'notes-title' }, '📝 Notes'),
        el('button', { class: 'notes-collapse', title: 'Hide notes', onclick: () => { notesCollapsed = true; renderContent(); } }, '⟨ Hide')),
      ta);
  }

  function changeType(table, type) {
    const prev = table.type;
    table.type = type;
    if (type === 'grouped') {
      if (!table.groupNames) { table.groupNames = ['Group A', 'Group B']; table.nsub = 3; table.rowTitles = []; }
      // reshape existing rows to the grouped width
      const w = table.width();
      table.rows = table.rows.map((r) => { const nr = r.slice(0, w); while (nr.length < w) nr.push(''); return nr; });
      table.ensureRows(Math.max(2, table.rows.length));
    } else {
      if (prev === 'grouped') {
        table.setColumns(type === 'xy' ? ['X', 'Y'] : type === 'survival' ? ['Time', 'Status', 'Group'] : ['Group A', 'Group B']);
        const w = table.columns.length; // keep row width in sync with the new column count
        table.rows = table.rows.map((r) => { const nr = r.slice(0, w); while (nr.length < w) nr.push(''); return nr; });
      }
      if (type === 'xy' && table.columns.length < 2) table.setColumns(['X', 'Y']);
      if (type === 'survival' && table.columns.length < 3) table.setColumns(['Time', 'Status', 'Group']);
      table.columns.forEach((c, i) => { c.role = D.roleFor(type, i); });
    }
    renderContent(); tableChanged(table);
  }

  // ---------- spreadsheet grid (selection, drag, copy/paste, edit-in-place) ----------
  let pendingSel = null; // {tableId, sel, active} restored across structural re-renders
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  // The sheet is rebuilt by structural changes; hand the keyboard to the current one.
  const focusSheet = () => { const w = $('#content .sheet-wrap'); if (w) w.focus({ preventScroll: true }); };
  // ⇄ Transpose button and the cell menu's ⇄ Transpose table.
  // Transposing makes new columns, so analyses of the old ones become unavailable. Transposing
  // back gives the columns of the same name their ids again (kept here until the project is
  // closed), and those analyses return.
  const columnsBeforeTranspose = new WeakMap();
  function transposeTable(table) {
    const before = table.columns.filter((c) => c.id).map((c) => ({ name: c.name, id: c.id })), earlier = columnsBeforeTranspose.get(table) || [];
    table.transpose();
    carryColumnIds(earlier, table.columns);
    columnsBeforeTranspose.set(table, before);
    tableChanged(table, true); toast('Transposed rows ↔ columns');
  }
  // ＋ Row / Column / Group / Replicate rebuild the sheet: keep the scroll place, then bring what
  // was added into view with its first cell active, so typing goes there.
  function addAndReveal(table, add, kind) {
    const content = $('#content'), old = content.querySelector('.sheet-wrap');
    const at = old && { left: old.scrollLeft, top: old.scrollTop }, pageTop = content.scrollTop;
    const prev = old && old._sheet && old._sheet.active;
    add();
    const cols = table.type === 'grouped' ? table.groupNames.length * table.nsub : table.columns.length;
    const cell = kind === 'row' ? { r: table.rows.length - 1, c: prev ? prev.c : 0 } : { r: 0, c: cols - 1 };
    pendingSel = { tableId: table.id, sel: { r1: cell.r, c1: cell.c, r2: cell.r, c2: cell.c }, active: cell };
    tableChanged(table, true);
    content.scrollTop = pageTop;
    const wrap = content.querySelector('.sheet-wrap');
    if (!wrap || !wrap._sheet) return;
    if (at) { wrap.scrollLeft = at.left; wrap.scrollTop = at.top; }
    wrap.focus({ preventScroll: true });
    wrap._sheet.reveal(cell.r, cell.c, kind === 'row' ? 'y' : 'x');
  }
  const rectOf = (a, b) => ({ r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c) });
  // Clipboard text spanning several cells: a row/column break other than trailing line ends.
  const isMultiCell = (text) => /[\t\r\n]/.test(String(text || '').replace(/[\r\n]+$/, ''));

  // Column/group name inputs: Enter finishes the rename, Escape restores the name
  // the input had when it gained focus; both hand the keyboard back to the grid.
  function headerNameKeys(input) {
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape' && input.dataset.orig != null && input.value !== input.dataset.orig) {
        input.value = input.dataset.orig;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const wrap = input.closest('.sheet-wrap');
      if (wrap) wrap.focus(); else input.blur();
    });
  }
  function columnHeader(table) {
    const thead = el('thead'); const hr = el('tr');
    const ro = logParent(table); // a log table's column names follow its original
    hr.append(el('th', { class: 'rowhead' }, '#'));
    if (table.hasSampleIdColumn()) {
      hr.append(el('th', { class: 'sampleid-head', title: 'Sample ID — a label for each row (like Prism row titles). Not used in any calculation.' },
        el('div', { class: 'colhead' }, el('div', { class: 'sampleid-label' }, 'Sample ID'))));
    }
    table.columns.forEach((col, ci) => {
      const roleLabel = table.type === 'xy' ? (col.role === 'x' ? 'X' : 'Y' + ci) : table.type === 'survival' ? col.role : '';
      const nameInput = ro ? el('input', { class: 'colname', value: col.name, readonly: true, title: 'Column names follow ' + ro.name }) : el('input', { class: 'colname', value: col.name, title: 'Click to rename this column (right-click for options)',
        onfocus: (e) => { e.target.dataset.orig = col.name; },
        oninput: (e) => { col.name = e.target.value; tableChanged(table); },
        onchange: (e) => { const orig = e.target.dataset.orig; if (orig != null && orig !== col.name) { propagateColumnRename(table, orig, col.name, ci); saveState(); } },
        ondblclick: (e) => e.target.select() });
      headerNameKeys(nameInput);
      const movable = canMoveGroups(table, 'column') && table.columns.length > 1;
      if (!ro) nameInput.addEventListener('contextmenu', (e) => {
        e.preventDefault(); e.stopPropagation();
        const items = [{ label: '✎ Rename', onClick: () => { nameInput.focus(); nameInput.select(); } }];
        if (movable) items.push({ sep: true }, ...moveGroupItems(table, 'column', ci));
        if (table.columns.length > 1) items.push({ sep: true }, { label: '🗑 Delete column', danger: true, onClick: () => { if (confirm('Delete column "' + col.name + '"?')) { table.removeColumn(ci); tableChanged(table, true); } } });
        showContextMenu(e.clientX, e.clientY, items);
      });
      const colhead = el('div', { class: 'colhead' }, nameInput);
      if (roleLabel) colhead.append(el('div', { class: 'colrole' }, roleLabel));
      const th = el('th', { class: movable ? 'has-grip' : null }, colhead);
      if (movable) { th.append(groupGrip(table, 'column', ci)); groupDropTarget(th, table, 'column', ci); }
      if (table.columns.length > 1 && !ro) {
        th.append(el('button', { class: 'coldel', title: 'Delete this column', tabindex: '-1',
          onclick: () => { if (confirm('Delete column "' + col.name + '"?')) { table.removeColumn(ci); tableChanged(table, true); } } }, '×'));
      }
      hr.append(th);
    });
    thead.append(hr); return thead;
  }
  function groupedHeader(table) {
    const n = table.nsub, g = table.groupNames.length;
    const ro = logParent(table); // a log table's group names follow its original
    const thead = el('thead');
    const hr1 = el('tr');
    hr1.append(el('th', { class: 'rowhead', rowspan: 2 }, '#'));
    hr1.append(el('th', { rowspan: 2, class: 'rowtitle-head' }, el('div', { class: 'colrole', style: 'padding:6px 8px' }, 'Row factor')));
    table.groupNames.forEach((gn, gi) => {
      const gInput = ro ? el('input', { class: 'colname', value: gn, readonly: true, title: 'Group names follow ' + ro.name }) : el('input', { class: 'colname', value: gn, title: 'Click to rename this group (right-click for options)',
        onfocus: (e) => { e.target.dataset.orig = table.groupNames[gi]; },
        oninput: (e) => { table.groupNames[gi] = e.target.value; tableChanged(table); },
        onchange: (e) => { const orig = e.target.dataset.orig; if (orig != null && orig !== table.groupNames[gi]) { propagateGroupedRename(table, orig, table.groupNames[gi]); saveState(); } },
        ondblclick: (e) => e.target.select() });
      headerNameKeys(gInput);
      const movable = canMoveGroups(table, 'group');
      if (!ro) gInput.addEventListener('contextmenu', (e) => {
        e.preventDefault(); e.stopPropagation();
        const items = [{ label: '✎ Rename', onClick: () => { gInput.focus(); gInput.select(); } }];
        if (movable) items.push({ sep: true }, ...moveGroupItems(table, 'group', gi));
        if (g > 2) items.push({ sep: true }, { label: '🗑 Delete group', danger: true, onClick: () => { if (confirm('Delete group "' + table.groupNames[gi] + '"?')) { shiftGroupPlaces(table, gi); table.removeGroup(gi); tableChanged(table, true); } } });
        showContextMenu(e.clientX, e.clientY, items);
      });
      const th = el('th', { colspan: n, style: 'text-align:center', class: movable ? 'has-grip' : null }, gInput);
      if (movable) { th.append(groupGrip(table, 'group', gi)); groupDropTarget(th, table, 'group', gi); }
      if (g > 2 && !ro) {
        th.append(el('button', { class: 'coldel', title: 'Delete this group', tabindex: '-1',
          onclick: () => { if (confirm('Delete group "' + gn + '"?')) { shiftGroupPlaces(table, gi); table.removeGroup(gi); tableChanged(table, true); } } }, '×'));
      }
      hr1.append(th);
    });
    thead.append(hr1);
    const hr2 = el('tr');
    for (let gi = 0; gi < g; gi++) for (let s = 0; s < n; s++) hr2.append(el('th', { class: 'colrole subhead' }, String(s + 1)));
    thead.append(hr2);
    return thead;
  }

  function buildSheet(table) {
    const grouped = table.type === 'grouped', ro = logParent(table);
    // A log table shows its values to 4 decimals; a cell whose original value has no logarithm shows a dash.
    const noLog = new Map((ro ? table._logSkipped || [] : []).map((x) => [x.r + ',' + x.c, x]));
    const dataCols = grouped ? table.groupNames.length * table.nsub : table.columns.length;
    // The Sample ID column is grid column -1, so data columns keep their model indices.
    const firstCol = table.hasSampleIdColumn() ? -1 : 0;
    const wrap = el('div', { class: 'grid-wrap sheet-wrap' + (ro ? ' sheet-ro' : ''), tabindex: '0' });
    const tbl = el('table', { class: 'grid sheet' });
    tbl.append(grouped ? groupedHeader(table) : columnHeader(table));
    const tbody = el('tbody');
    table.rows.forEach((row, ri) => {
      const tr = el('tr');
      tr.append(el('td', { class: 'rowhead' }, String(ri + 1)));
      if (grouped) {
        const movable = canMoveGroups(table, 'row') && table.rows.length > 1;
        const titleInput = el('input', { class: 'titleinput', value: table.rowTitles[ri] || '', placeholder: 'Row ' + (ri + 1), readonly: ro ? true : null, oninput: ro ? null : (e) => { table.rowTitles[ri] = e.target.value; tableChanged(table); } });
        const cell = el('td', { class: 'cat rowtitle' + (movable ? ' has-grip' : '') }, titleInput);
        if (movable) {
          cell.prepend(groupGrip(table, 'row', ri));
          groupDropTarget(cell, table, 'row', ri);
          titleInput.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); showContextMenu(e.clientX, e.clientY, moveGroupItems(table, 'row', ri)); });
        }
        tr.append(cell);
      }
      if (firstCol < 0) {
        tr.append(el('td', { class: 'dcell sampleid', 'data-r': ri, 'data-c': -1 }, el('div', { class: 'cellval' }, table.getSampleId(ri))));
      }
      for (let c = 0; c < dataCols; c++) {
        const miss = noLog.get(ri + ',' + c);
        const td = el('td', { class: 'dcell' + (miss ? ' log-blank' : ''), 'data-r': ri, 'data-c': c,
          title: miss ? `${miss.value.replace(/^-/, '−')} in ${ro.name}: ${miss.why === 'zero' ? 'zero has' : miss.why === 'negative' ? 'a negative value has' : 'it has'} no logarithm` : null });
        td.append(el('div', { class: 'cellval' }, miss ? '—' : ro ? LT.display(row[c]) : row[c] == null ? '' : String(row[c])));
        tr.append(td);
      }
      tbody.append(tr);
    });
    tbl.append(tbody);
    wrap.append(tbl);
    const ctrl = new SheetController(wrap, tbl, table, dataCols, firstCol);
    if (pendingSel && pendingSel.tableId === table.id) { ctrl.restore(pendingSel); pendingSel = null; }
    return wrap;
  }

  class SheetController {
    constructor(wrap, tbl, table, dataCols, firstCol = 0) {
      this.wrap = wrap; this.tbl = tbl; this.table = table; this.cols = dataCols; this.nrows = table.rows.length;
      this.c0 = firstCol; // -1 when the sheet has a Sample ID column
      this.readOnly = !!logParent(table); // a log table follows its original (js/log-transform.js)
      this.sel = null; this.active = null; this.anchor = null; this.dragging = false; this.editing = false;
      wrap._sheet = this;
      wrap.addEventListener('mousedown', (e) => this.onMouseDown(e));
      wrap.addEventListener('mouseover', (e) => this.onMouseOver(e));
      wrap.addEventListener('dblclick', (e) => { const td = this.tdFrom(e); if (td) { this.active = this.coords(td); if (this.readOnly) this.refuse(); else this.enterEdit(null); } });
      wrap.addEventListener('keydown', (e) => this.onKeyDown(e));
      wrap.addEventListener('copy', (e) => this.onCopy(e, false));
      wrap.addEventListener('cut', (e) => this.onCopy(e, true));
      wrap.addEventListener('paste', (e) => this.onPaste(e));
      wrap.addEventListener('contextmenu', (e) => this.onContextMenu(e));
      this._up = () => { this.dragging = false; document.removeEventListener('mouseup', this._up); };
    }
    // Grid column -1 is the Sample ID column; 0.. are the table's data columns.
    get(r, c) { return c < 0 ? this.table.getSampleId(r) : this.table.getCell(r, c); }
    set(r, c, v) { if (this.readOnly) return; if (c < 0) this.table.setSampleId(r, v); else this.table.setCell(r, c, v); }
    // A log table's cells follow its original: say where to change them.
    refuse() { const src = logParent(this.table); toast(src ? `This table follows ${src.name}. To change a value, edit ${src.name}.` : 'This table cannot be edited.', 5000); }
    cellTd(r, c) { return this.tbl.querySelector(`td.dcell[data-r="${r}"][data-c="${c}"]`); }
    tdFrom(e) { const td = e.target.closest && e.target.closest('td.dcell'); return td && this.tbl.contains(td) ? td : null; }
    coords(td) { return { r: +td.dataset.r, c: +td.dataset.c }; }
    highlight() {
      const s = this.sel, a = this.active;
      this.tbl.querySelectorAll('td.dcell').forEach((td) => {
        const r = +td.dataset.r, c = +td.dataset.c;
        td.classList.toggle('sel', !!(s && r >= s.r1 && r <= s.r2 && c >= s.c1 && c <= s.c2));
        td.classList.toggle('active', !!(a && a.r === r && a.c === c));
      });
    }
    scrollTo(r, c) { const td = this.cellTd(r, c); if (td) td.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    // Scroll the wrap along one axis just enough to show a cell clear of the sticky row
    // numbers ('x') or the sticky header ('y'); the other axis keeps its place.
    reveal(r, c, axis) {
      const td = this.cellTd(r, c); if (!td) return;
      const w = this.wrap, box = w.getBoundingClientRect(), cell = td.getBoundingClientRect();
      const x = axis === 'x', sticky = this.tbl.querySelector(x ? 'tbody td.rowhead' : 'thead');
      const lo = (x ? box.left + w.clientLeft : box.top + w.clientTop) + (sticky ? sticky.getBoundingClientRect()[x ? 'width' : 'height'] : 0);
      const hi = x ? box.left + w.clientLeft + w.clientWidth : box.top + w.clientTop + w.clientHeight;
      const a = x ? cell.left : cell.top, b = x ? cell.right : cell.bottom, prop = x ? 'scrollLeft' : 'scrollTop';
      if (b > hi) w[prop] += Math.ceil(b - hi);
      else if (a < lo) w[prop] -= Math.ceil(lo - a);
    }
    onMouseDown(e) {
      const td = this.tdFrom(e); if (!td) return;
      // A right press (or Ctrl-click on macOS) opens the cell menu; onContextMenu sets the selection.
      if (e.button === 2 || (e.ctrlKey && /Mac/.test(navigator.platform))) return;
      if (this.editing) this.commitEdit();
      e.preventDefault(); this.wrap.focus();
      const cell = this.coords(td); this.active = cell;
      if (e.shiftKey && this.anchor) this.sel = rectOf(this.anchor, cell);
      else { this.anchor = cell; this.sel = { r1: cell.r, c1: cell.c, r2: cell.r, c2: cell.c }; }
      this.dragging = true; document.addEventListener('mouseup', this._up); this.highlight();
    }
    onMouseOver(e) {
      if (!this.dragging) return;
      const td = this.tdFrom(e); if (!td) return;
      const cell = this.coords(td); this.active = cell; this.sel = rectOf(this.anchor, cell); this.highlight();
    }
    onKeyDown(e) {
      if (e.target.tagName === 'INPUT') return; // typing in column-name / row-title inputs
      if (!this.active) { this.active = { r: 0, c: 0 }; this.anchor = this.active; }
      const k = e.key;
      // A log table: moving, selecting and copying only.
      if (this.readOnly && ((e.ctrlKey || e.metaKey) ? k === 'v' || k === 'V' : k === 'Delete' || k === 'Backspace' || k === 'F2' || (k.length === 1 && !e.altKey))) { e.preventDefault(); this.refuse(); return; }
      if (e.ctrlKey || e.metaKey) {
        if (k === 'a' || k === 'A') { e.preventDefault(); this.selectAll(); }
        else if ((k === 'v' || k === 'V') && e.shiftKey) { e.preventDefault(); this.pasteTransposed(); }
        return;
      }
      if (k === 'ArrowUp') { e.preventDefault(); this.moveOrExtend(-1, 0, e.shiftKey); }
      else if (k === 'ArrowDown') { e.preventDefault(); this.moveOrExtend(1, 0, e.shiftKey); }
      else if (k === 'ArrowLeft') { e.preventDefault(); this.moveOrExtend(0, -1, e.shiftKey); }
      else if (k === 'ArrowRight') { e.preventDefault(); this.moveOrExtend(0, 1, e.shiftKey); }
      else if (k === 'Enter') { e.preventDefault(); this.move(1, 0); }
      else if (k === 'Tab') { e.preventDefault(); this.move(0, e.shiftKey ? -1 : 1); }
      else if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); this.clearSel(); }
      else if (k === 'F2') { e.preventDefault(); this.enterEdit(null); }
      else if (k.length === 1 && !e.altKey) { e.preventDefault(); this.enterEdit(k); }
    }
    move(dr, dc) {
      let r = this.active.r + dr, c = clamp(this.active.c + dc, this.c0, this.cols - 1);
      if (r < 0) r = 0;
      if (r > this.nrows - 1) { if (this.readOnly) r = this.nrows - 1; else { this.table.addRow(); this.rerenderKeep({ r, c }); return; } }
      this.active = { r, c }; this.anchor = { r, c }; this.sel = { r1: r, c1: c, r2: r, c2: c }; this.highlight(); this.scrollTo(r, c);
    }
    moveOrExtend(dr, dc, shift) {
      if (!shift) return this.move(dr, dc);
      const r = clamp(this.active.r + dr, 0, this.nrows - 1), c = clamp(this.active.c + dc, this.c0, this.cols - 1);
      this.active = { r, c }; this.sel = rectOf(this.anchor, { r, c }); this.highlight(); this.scrollTo(r, c);
    }
    // Select everything, sample IDs included, so a select-all copy/paste keeps rows labeled.
    selectAll() { const c0 = this.c0; this.active = { r: 0, c: c0 }; this.anchor = { r: 0, c: c0 }; this.sel = { r1: 0, c1: c0, r2: this.nrows - 1, c2: this.cols - 1 }; this.highlight(); }
    clearSel() {
      const s = this.sel; if (!s) return;
      for (let r = s.r1; r <= s.r2; r++) for (let c = s.c1; c <= s.c2; c++) { this.set(r, c, ''); const td = this.cellTd(r, c); if (td) td.querySelector('.cellval').textContent = ''; }
      tableChanged(this.table);
    }
    enterEdit(initial) {
      const { r, c } = this.active; const td = this.cellTd(r, c); if (!td) return;
      this.editing = true;
      const cur = this.get(r, c);
      const inp = el('input', { class: 'celledit', value: initial != null ? initial : (cur == null ? '' : cur) });
      // Numeric cells keep the symbol shortcuts but skip the Ω button, which would
      // flicker on every keystroke while numbers are typed.
      if (!this.isTextCell(c)) inp.dataset.symbols = 'quiet';
      td.innerHTML = ''; td.append(inp); inp.focus();
      if (initial == null) inp.select();
      else inp.setSelectionRange(inp.value.length, inp.value.length);
      inp.addEventListener('keydown', (ev) => {
        ev.stopPropagation();
        if (ev.key === 'Enter') { ev.preventDefault(); this.commitEdit(); this.move(1, 0); }
        else if (ev.key === 'Tab') { ev.preventDefault(); this.commitEdit(); this.move(0, ev.shiftKey ? -1 : 1); }
        else if (ev.key === 'ArrowUp') { ev.preventDefault(); this.commitEdit(); this.move(-1, 0); }
        else if (ev.key === 'ArrowDown') { ev.preventDefault(); this.commitEdit(); this.move(1, 0); }
        else if (ev.key === 'ArrowLeft') { ev.preventDefault(); this.commitEdit(); this.move(0, -1); }
        else if (ev.key === 'ArrowRight') { ev.preventDefault(); this.commitEdit(); this.move(0, 1); }
        else if (ev.key === 'Escape') { ev.preventDefault(); this.cancelEdit(); }
      });
      // Committing on blur must not pull focus back to the grid when the user moved to
      // another control (a column name, the table title): their typing would land in a cell.
      inp.addEventListener('blur', (ev) => { if (this.editing) this.commitEdit(!ev.relatedTarget); });
      // A single-line input joins pasted rows/columns into this one cell, so spread
      // multi-cell clipboard text over the grid instead; single values paste natively.
      inp.addEventListener('paste', (ev) => {
        const text = (ev.clipboardData || window.clipboardData).getData('text');
        if (!isMultiCell(text)) return;
        ev.preventDefault(); ev.stopPropagation();
        this.editing = false; // the paste replaces the draft, like a paste onto the selected cell
        this.pasteGrid(text);
      });
    }
    // Sample IDs and the survival group column hold labels rather than numbers.
    isTextCell(c) {
      if (c < 0) return true;
      const col = this.table.type === 'survival' && this.table.columns[c];
      return !!col && col.role !== 'time' && col.role !== 'event';
    }
    // Ctrl+G on a selected cell: edit it with the caret at the end, then open the palette.
    editForSymbols() {
      if (this.readOnly) { this.refuse(); return; }
      if (!this.active) { this.active = { r: 0, c: this.c0 }; this.anchor = this.active; }
      if (!this.editing) { const cur = this.get(this.active.r, this.active.c); this.enterEdit(cur == null ? '' : String(cur)); }
      const inp = this.tbl.querySelector('input.celledit');
      if (inp) Symbols.open(inp, { keyboard: true });
    }
    commitEdit(refocus = true) {
      const { r, c } = this.active; const td = this.cellTd(r, c);
      const inp = td && td.querySelector('input.celledit'); const val = inp ? inp.value : '';
      this.editing = false; this.set(r, c, val);
      if (td) { td.innerHTML = ''; td.append(el('div', { class: 'cellval' }, val)); }
      tableChanged(this.table); this.highlight(); if (refocus) this.wrap.focus();
    }
    cancelEdit() {
      const { r, c } = this.active; const td = this.cellTd(r, c); this.editing = false;
      const cur = this.get(r, c);
      if (td) { td.innerHTML = ''; td.append(el('div', { class: 'cellval' }, cur == null ? '' : String(cur))); }
      this.highlight(); this.wrap.focus();
    }
    // The selection as tab/newline text, for Ctrl+C/X and the cell menu.
    selText() {
      const s = this.sel; const lines = [];
      for (let r = s.r1; r <= s.r2; r++) { const cells = []; for (let c = s.c1; c <= s.c2; c++) { const v = this.get(r, c); cells.push(v == null ? '' : String(v)); } lines.push(cells.join('\t')); }
      return lines.join('\n');
    }
    onCopy(e, cut) {
      if (this.editing || e.target.tagName === 'INPUT' || !this.sel) return;
      e.clipboardData.setData('text/plain', this.selText()); e.preventDefault();
      if (cut && !this.readOnly) this.clearSel();
    }
    // Right-click on a data cell: a cell outside the selection becomes the selection first.
    onContextMenu(e) {
      const td = this.tdFrom(e); if (!td) return;
      e.preventDefault();
      if (this.editing) this.commitEdit();
      const cell = this.coords(td), s = this.sel;
      if (!(s && cell.r >= s.r1 && cell.r <= s.r2 && cell.c >= s.c1 && cell.c <= s.c2)) {
        this.active = cell; this.anchor = cell; this.sel = { r1: cell.r, c1: cell.c, r2: cell.r, c2: cell.c }; this.highlight();
      }
      this.wrap.focus({ preventScroll: true });
      const after = (p) => Promise.resolve(p).finally(focusSheet);
      const items = this.readOnly ? [{ label: 'Copy', onClick: () => after(this.menuCopy(false)) }] : [
        { label: 'Cut', onClick: () => after(this.menuCopy(true)) },
        { label: 'Copy', onClick: () => after(this.menuCopy(false)) },
        { label: 'Paste', onClick: () => after(this.menuPaste()) },
        { label: 'Paste transposed', onClick: () => after(this.pasteTransposed()) },
      ];
      if (this.table.type !== 'survival' && !this.readOnly) items.push({ sep: true }, { label: '⇄ Transpose table', onClick: () => { transposeTable(this.table); focusSheet(); } });
      showContextMenu(e.clientX, e.clientY, items);
    }
    // Menu Copy/Cut: Cut clears only once the clipboard took the text.
    menuCopy(cut) {
      const blocked = () => toast(`Clipboard blocked. Use Ctrl+${cut ? 'X' : 'C'}.`);
      if (!this.sel || !(navigator.clipboard && navigator.clipboard.writeText)) { blocked(); return null; }
      return navigator.clipboard.writeText(this.selText()).then(() => { if (cut) this.clearSel(); }, blocked);
    }
    menuPaste() {
      const blocked = () => toast('Clipboard blocked. Use Ctrl+V.');
      if (!(navigator.clipboard && navigator.clipboard.readText)) { blocked(); return null; }
      return navigator.clipboard.readText().then((text) => { if (text) this.pasteGrid(text); }, blocked);
    }
    onPaste(e) {
      if (this.editing || e.target.tagName === 'INPUT') return;
      if (this.readOnly) { e.preventDefault(); this.refuse(); return; }
      const text = (e.clipboardData || window.clipboardData).getData('text'); if (!text) return;
      e.preventDefault();
      this.pasteGrid(text);
    }
    // Fill tab/newline-delimited text into the grid, starting at the active cell.
    pasteGrid(text) {
      if (this.readOnly) { this.refuse(); return; }
      const start = this.active || { r: 0, c: 0 };
      const parsed = D.parseDelimited(text);
      parsed.rows.forEach((rrow, i) => rrow.forEach((v, j) => this.set(start.r + i, start.c + j, v)));
      tableChanged(this.table);
      const nr = parsed.rows.length, nc = parsed.rows[0] ? parsed.rows[0].length : 0;
      pendingSel = { tableId: this.table.id, sel: { r1: start.r, c1: start.c, r2: start.r + nr - 1, c2: start.c + nc - 1 }, active: { r: start.r, c: start.c } };
      renderContent();
      toast(`Pasted ${nr} × ${nc}`);
    }
    // Ctrl+Shift+V — read the clipboard and paste it transposed (rows↔columns).
    pasteTransposed() {
      if (this.readOnly) { this.refuse(); return null; }
      const doFill = (text) => {
        if (!text) return;
        const grid = D.parseDelimited(text).rows;
        const R = grid.length, Cc = Math.max(...grid.map((r) => r.length), 1);
        const start = this.active || { r: 0, c: 0 };
        for (let i = 0; i < Cc; i++) for (let j = 0; j < R; j++) this.set(start.r + i, start.c + j, grid[j][i] != null ? grid[j][i] : '');
        tableChanged(this.table);
        pendingSel = { tableId: this.table.id, sel: { r1: start.r, c1: start.c, r2: start.r + Cc - 1, c2: start.c + R - 1 }, active: { r: start.r, c: start.c } };
        renderContent();
        toast(`Pasted transposed (${Cc} × ${R})`);
      };
      if (navigator.clipboard && navigator.clipboard.readText) {
        return navigator.clipboard.readText().then(doFill).catch(() => toast('Clipboard blocked — use Ctrl+V, then ⇄ Transpose'));
      } else toast('Use Ctrl+V, then click ⇄ Transpose');
    }
    rerenderKeep(cell) { pendingSel = { tableId: this.table.id, sel: { r1: cell.r, c1: cell.c, r2: cell.r, c2: cell.c }, active: cell }; tableChanged(this.table, true); }
    restore(p) {
      const maxR = this.nrows - 1, maxC = this.cols - 1, c0 = this.c0;
      this.active = { r: clamp(p.active.r, 0, maxR), c: clamp(p.active.c, c0, maxC) }; this.anchor = this.active;
      const s = p.sel; this.sel = { r1: clamp(s.r1, 0, maxR), c1: clamp(s.c1, c0, maxC), r2: clamp(s.r2, 0, maxR), c2: clamp(s.c2, c0, maxC) };
      this.highlight(); this.wrap.focus(); this.scrollTo(this.active.r, this.active.c);
    }
  }

  // ---------- analyze modal ----------
  let analyzeState = null;
  const DIRECTIONAL_TESTS = new Set(['onesample-t', 'unpaired-t', 'paired-t', 'mannwhitney', 'wilcoxon', 'perm-t', 'perm-paired', 'pearson', 'spearman', 'regression']);
  // Tests of two columns. On a table with more columns, spec.pair names the two tested
  // (indices into table.groups(), first vs second) and the graph still shows every column.
  const TWO_GROUP_TESTS = new Set(['unpaired-t', 'mannwhitney', 'paired-t', 'wilcoxon', 'perm-t', 'perm-paired']);
  // The permutation tests (project version 23); how their P values are found, for the notes.
  const PERM_KINDS = new Set(['perm-t', 'perm-paired', 'perm-anova']);
  // Lognormal data (project version 26), as in Prism 10.5: the unpaired t test and the Mann-Whitney
  // test take a distribution choice, stored as lognormal: true (the t test then runs on the
  // logarithms; the Mann-Whitney P stays the same and the Hodges–Lehmann ratio is added). The
  // normality tests test for a normal distribution (no field, as before), a lognormal one, or both.
  // One-way ANOVA joins them in project version 29 (lognormal one-way ANOVA, as in Prism 10.5).
  const LOGNORMAL_KINDS = new Set(['unpaired-t', 'mannwhitney', 'anova']);
  const NORMALITY_TARGETS = [['normal', 'Normal distribution'], ['lognormal', 'Lognormal distribution'], ['both', 'Normal and lognormal distributions']];
  function normalityTarget(spec) {
    const target = spec.distribution === undefined ? 'normal' : spec.distribution;
    if (!NORMALITY_TARGETS.some(([v]) => v === target)) throw new Error('Unknown distribution to test: ' + target);
    return target;
  }
  // The groups with their values as natural logarithms, or null when a value is zero or negative.
  function logGroups(groups) { return groups.some((g) => T.nonPositive(g.values)[0]) ? null : groups.map((g) => Object.assign({}, g, { values: g.values.map(Math.log) })); }
  // "A has 2 values that are zero or negative; B has 1 value that is zero or negative", or '' when none has.
  function nonPositiveText(groups) {
    return groups.map((g) => [g.name, T.nonPositive(g.values)[0]]).filter(([, n]) => n)
      .map(([name, n]) => `${name} has ${plural(n, 'value')} that ${n === 1 ? 'is' : 'are'} zero or negative`).join('; ');
  }
  const permMethodNote = (rearrangements, exactWord) => (Number.isFinite(rearrangements)
    ? `Exact P value: all ${rearrangements.toLocaleString('en-US')} ${exactWord} were counted.`
    : `More than ${T.PERM_EXACT_MAX.toLocaleString('en-US')} ${exactWord}, so P was estimated from ${T.PERM_RESAMPLES.toLocaleString('en-US')} random ones (fixed seed: the same data always give the same P). An estimate this size is within about ±0.002 of the exact P near P = 0.05.`);
  // The pair a two-group test compares among n groups; no pair is the first two, as before.
  // null when the saved pair no longer names two different columns of the table.
  function testedPair(pair, n) {
    const [i, j] = Array.isArray(pair) ? pair : [0, 1];
    return Number.isInteger(i) && Number.isInteger(j) && i !== j && i >= 0 && j >= 0 && i < n && j < n ? [i, j] : null;
  }
  // Multiple comparisons: which means are compared (family), then how the family is
  // handled (method). The first method of each list is the default and reproduces the
  // analyses saved by earlier versions. The lists live in js/stat-advice.js, where a test
  // checks every method offered against its published guidance (Guidance.METHODS).
  const COMPARISON_FAMILIES = SA.COMPARISON_FAMILIES;
  const FAMILY_LABELS = { all: 'Every pair', control: 'Each vs. a control', custom: 'Choose specific comparisons…', trend: 'Linear trend across column order', none: 'No multiple comparisons' };
  const METHOD_LABELS = {
    tukey: 'Tukey', dunnett: 'Dunnett', 'holm-sidak': 'Holm-Šídák', holm: 'Holm-Bonferroni', bonferroni: 'Bonferroni', sidak: 'Šídák', snk: 'Newman-Keuls',
    lsd: 'Fisher’s LSD (no correction)', none: 'Uncorrected Dunn’s (no correction)',
    'fdr-bh': 'False discovery rate — Benjamini-Hochberg', 'fdr-bky': 'False discovery rate — two-stage Benjamini-Krieger-Yekutieli', 'fdr-by': 'False discovery rate — Benjamini-Yekutieli',
    'games-howell': 'Games-Howell (unequal variances)', 'tamhane-t2': 'Tamhane T2 (unequal variances)', 'dunnett-t3': 'Dunnett T3 (unequal variances)',
  };
  const FDR_HINT = 'Controls the false discovery rate at Q = 5%. A q value is reported in place of an adjusted P value; a starred comparison is a discovery (q < 0.05).';
  const UNEQUAL_HINT = 'Does not assume equal SDs: each comparison uses only its own two groups, with Welch degrees of freedom.';
  const METHOD_HINTS = {
    snk: 'Newman-Keuls is more powerful than Tukey but does not hold the family-wise error rate at 5% with four or more groups. P values refer to the number of ordered means each pair spans.',
    lsd: 'No correction for multiple comparisons: each comparison is judged on its own at α = 0.05.',
    none: 'No correction for multiple comparisons: each comparison is judged on its own at α = 0.05.',
    'fdr-bh': FDR_HINT, 'fdr-bky': FDR_HINT, 'fdr-by': FDR_HINT,
    'games-howell': UNEQUAL_HINT, 'tamhane-t2': UNEQUAL_HINT, 'dunnett-t3': UNEQUAL_HINT,
    holm: 'The step-down Holm method with Bonferroni’s formula at each step: what R’s p.adjust(method = "holm") reports. Holm-Šídák uses the same steps and is never less powerful.',
  };
  // Why a comparison of means has no 95% confidence interval with this method, and which of the
  // methods offered give one (`offered`: the method list the analysis shows). Only for the
  // comparisons of means after ANOVA: rank and permutation comparisons give P values only.
  const STEP_DOWN_WHY = ' is a step-down method: the bar each comparison must clear depends on where its P value ranks among the others, so no confidence interval matches it.';
  const NO_INTERVAL_WHY = {
    'holm-sidak': 'Holm-Šídák' + STEP_DOWN_WHY, holm: 'Holm-Bonferroni' + STEP_DOWN_WHY,
    snk: 'Newman-Keuls sets each pair’s bar by how many of the ordered means the pair spans, so no confidence interval matches it.',
    'fdr-bh': 'False discovery rate methods give q values, not confidence intervals.', 'fdr-bky': 'False discovery rate methods give q values, not confidence intervals.', 'fdr-by': 'False discovery rate methods give q values, not confidence intervals.',
  };
  function noIntervalText(method, offered) {
    const why = NO_INTERVAL_WHY[method];
    if (!why) return null;
    const give = ['tukey', 'dunnett', 'sidak', 'bonferroni'].filter((v) => offered.includes(v)).map((v) => METHOD_LABELS[v]);
    const list = give.length > 1 ? give.slice(0, -1).join(', ') + ' or ' + give[give.length - 1] : give[0];
    return 'No 95% confidence intervals. ' + why + (list ? ' For intervals, choose ' + list + '.' : '');
  }
  // The methods a two-way analysis offers that give intervals for the comparisons it makes
  // (Dunnett is left out: it changes the comparisons to each level against one control).
  const TWO_WAY_CI_METHODS = ['tukey', 'sidak', 'bonferroni'];
  const TWO_WAY_METHOD_NAMES = { sidak: 'Šídák', tukey: 'Tukey', 'holm-sidak': 'Holm-Šídák', holm: 'Holm-Bonferroni', bonferroni: 'Bonferroni',
    dunnett: 'Dunnett (each vs. a control)', lsd: 'Fisher’s LSD (no correction)' };
  // Comparisons after Kruskal-Wallis or Friedman (spec.pairtest, project version 24): Dunn's test
  // when the field is absent, or one two-group rank test per pair. The first is the default.
  const PAIR_TESTS = {
    kruskal: [['dunn', 'Dunn’s test (ranks from all groups)'], ['mannwhitney', 'Mann-Whitney test for each pair (each pair ranked on its own)']],
    friedman: [['dunn', 'Dunn’s test (ranks within each row)'], ['wilcoxon', 'Wilcoxon matched-pairs test for each pair']],
  };
  // The per-pair test a saved rank analysis asks for, or null for Dunn's (also for a value this version does not know).
  const pairTestOf = (spec) => (PAIR_TESTS[spec.kind] && spec.pairtest && spec.pairtest !== 'dunn' && PAIR_TESTS[spec.kind].some(([v]) => v === spec.pairtest) ? spec.pairtest : null);
  const PAIR_TEST_NAMES = { mannwhitney: 'Mann-Whitney', wilcoxon: 'Wilcoxon matched-pairs' };
  // Dunn's test with the Bonferroni correction is what Prism calls Dunn's multiple comparisons test
  // (GraphPad Statistics Guide, "How the Dunn method for nonparametric comparisons works"), so after
  // Kruskal-Wallis and Friedman the Bonferroni choice carries that name. The stored value stays 'bonferroni'.
  const DUNN_BONFERRONI = 'Dunn’s multiple comparisons test (Bonferroni)';
  const DUNN_BONFERRONI_HINT = 'Each pair’s Dunn test, with its P value multiplied by the number of comparisons (Bonferroni). Prism reports this as Dunn’s multiple comparisons test.';
  const methodLabel = (kind, v, perPair) => ((kind === 'perm-anova' || perPair) && v === 'none' ? 'No correction'
    : PAIR_TESTS[kind] && !perPair && v === 'bonferroni' ? DUNN_BONFERRONI : METHOD_LABELS[v] || v);
  function comparisonMethods(kind, family, opts) { return SA.comparisonMethods(kind, family, opts); }
  // One-way ANOVA's Standard deviations choice (project version 26): p.equalSD false is Welch's
  // ANOVA, which offers only the comparisons that do not pool the SDs and no linear trend. A new
  // ordinary ANOVA offers the pooled-SD methods only (the user's decision for M4).
  const welchChosen = (kind, p) => kind === 'anova' && p.equalSD === false;
  // One-way ANOVA with Distribution: Lognormal (project version 29) offers no test for linear trend.
  const lognormalAnova = (kind, p) => kind === 'anova' && p.distribution === 'lognormal';
  const familiesFor = (kind, p) => (welchChosen(kind, p) ? SA.WELCH_FAMILIES : lognormalAnova(kind, p) ? COMPARISON_FAMILIES[kind].filter((f) => f !== 'trend') : COMPARISON_FAMILIES[kind]);
  const methodOpts = (kind, p) => (kind === 'anova' ? { equalSD: !welchChosen(kind, p) } : undefined);
  const SD_CHOICES = [['equal', 'Assume equal SDs (ordinary ANOVA)'], ['welch', 'Don’t assume equal SDs (Welch’s ANOVA)']];
  const SD_CHOICES_LOG = [['equal', 'Assume equal geometric SDs (lognormal ANOVA)'], ['welch', 'Don’t assume equal geometric SDs (lognormal Welch’s ANOVA)']];
  // Published guidance on each multiple-comparisons method (Guidance.METHODS, read through
  // StatAdvice): the recommended option carries "(recommended)", a line under the select gives
  // the chosen method's role and why, and "Which method?" lists every method offered with
  // its role and sources. Labels and notes only: no method, default or order changes.
  // `roles`: StatAdvice.methodRoles(context, offered[, profile]) — the published roles, adjusted to the
  // data for one-way ANOVA's Method select.
  const roleLabel = (label, roles, method) => ((roles[method] || {}).tier === 'recommended' ? label + ' (recommended)' : label);
  function methodRoleNote(roles, method, id) {
    const r = roles[method];
    return r ? el('div', { class: 'note method-role', id, 'data-tier': r.tier }, el('b', { class: 'tier-' + r.tier }, G.TIERS[r.tier] + '.'), ' ' + r.why) : null;
  }
  // What the chosen method assumes about comparisons that share a group, directly under its role
  // line (Guidance.METHODS[m].related).
  function methodRelatedNote(method, id) {
    const r = (G.METHODS[method] || {}).related;
    return r ? el('div', { class: 'note method-related', id, 'data-kind': r.kind }, el('b', {}, 'Related comparisons.'), ' ' + r.text) : null;
  }
  function referenceList(ids) {
    return el('ol', { class: 'reference-list' }, ...ids.map((id) => G.REFERENCES[id]).filter(Boolean)
      .map((ref) => el('li', {}, el('a', { href: ref.url, target: '_blank', rel: 'noopener noreferrer' }, ref.label))));
  }
  // `p` keeps whether the table is open across re-renders (p._methodGuideOpen: dialog state
  // only, since the spec copies named fields).
  function methodGuide(roles, offered, nameOf, id, p) {
    const rows = offered.map((v) => [v, roles[v]]).filter(([, r]) => r);
    if (!rows.length) return null;
    const related = (v) => (G.METHODS[v] || {}).related;
    // Sources: each row's role, then what that method assumes about related comparisons, then the
    // line on independent values.
    const refs = [...new Set(rows.flatMap(([v, r]) => r.refs.concat(related(v) ? related(v).refs : [])).concat(G.INDEPENDENT_VALUES.refs))];
    return el('details', { class: 'method-guide', id, open: p._methodGuideOpen ? '' : null, ontoggle: (e) => { p._methodGuideOpen = e.target.open; } },
      el('summary', {}, 'Which method? · published guidance'),
      el('div', { class: 'help-body' },
        el('table', { class: 'method-guide-table' }, el('tbody', {}, ...rows.map(([v, r]) => el('tr', { 'data-method': v, 'data-tier': r.tier },
          el('th', { scope: 'row' }, nameOf(v)), el('td', { class: 'tier tier-' + r.tier }, G.TIERS[r.tier]),
          el('td', {}, el('span', { class: 'why' }, r.why), related(v) ? el('span', { class: 'related' }, el('i', {}, 'Related comparisons: '), related(v).text) : null))))),
        el('p', { class: 'method-guide-values' }, G.INDEPENDENT_VALUES.text),
        referenceList(refs)));
  }
  // Multiple t tests (one per row of a grouped table): the test run on each row and the
  // correction over the rows tested. The first of each list is the default.
  const ROW_TEST_LABELS = {
    welch: 'Welch’s t test (recommended — no equal-variance assumption)', student: 'Student’s t test (assumes equal variances within each row)',
    paired: 'Paired t test (same subcolumn = same subject)', mannwhitney: 'Mann-Whitney test (rank-based)', wilcoxon: 'Wilcoxon matched-pairs test (rank-based, same subcolumn = same subject)',
    'perm-welch': 'Permutation test, Welch’s t (no normality assumption)', 'perm-paired': 'Paired permutation test (no normality assumption, same subcolumn = same subject)',
  };
  const ROW_TEST_NAMES = { welch: 'Welch’s t test', student: 'Student’s t test', paired: 'paired t test', mannwhitney: 'Mann-Whitney test', wilcoxon: 'Wilcoxon matched-pairs test',
    'perm-welch': 'Welch permutation test', 'perm-paired': 'paired permutation test' };
  const ROW_CORRECTIONS = SA.ROW_CORRECTIONS;
  const rowCorrectionName = (v) => (v === 'none' ? 'No correction' : METHOD_LABELS[v]);
  const rowRoles = () => SA.methodRoles('rows', ROW_CORRECTIONS);
  const rowCorrectionLabel = (v) => roleLabel(rowCorrectionName(v), rowRoles(), v);
  // The rows a multiple-t-tests spec compares, as [sheet row, first group, second group].
  // Without a saved list every row with data compares the first two column groups, so
  // rows added later join in. A choice whose row or group is gone is counted, not run.
  function rowComparisons(spec, sg) {
    const cols = sg.colNames.length;
    if (!Array.isArray(spec.comparisons)) return { list: sg.rowIndex.map((ri, i) => ({ i, a: 0, b: 1 })), missing: 0 };
    const at = new Map(sg.rowIndex.map((ri, i) => [ri, i]));
    const list = spec.comparisons.filter((c) => Array.isArray(c) && at.has(c[0]) && c[1] !== c[2] && c[1] >= 0 && c[2] >= 0 && c[1] < cols && c[2] < cols)
      .map((c) => ({ i: at.get(c[0]), a: c[1], b: c[2] }));
    return { list, missing: spec.comparisons.length - list.length };
  }
  // Compare (project version 27): which comparisons Multiple t tests make. Column groups within each row
  // is the default and is saved as no field; the words of the dialog and of the sheet follow it.
  const MT_DIRECTIONS = ['colsWithinRow', 'rowsWithinCol', 'simpleBoth'];
  const multiTDirection = (spec) => (MT_DIRECTIONS.includes(spec.direction) ? spec.direction : 'colsWithinRow');
  const MT_UNIT = { colsWithinRow: 'row', rowsWithinCol: 'column group', simpleBoth: 'comparison' };
  const MT_SIZE_UNIT = { colsWithinRow: 'row', rowsWithinCol: 'col', simpleBoth: 'cmp' }, MT_PAIR_UNIT = { colsWithinRow: 'row-pair', rowsWithinCol: 'col-pair', simpleBoth: 'cmp-pair' };
  const MT_TITLE = { colsWithinRow: ' — one per row', rowsWithinCol: ' — one per column group', simpleBoth: ' — one per row and per column group' };
  const MT_POOL_NOTE = { colsWithinRow: 'Each row is tested on its own values only; nothing is pooled across rows.',
    rowsWithinCol: 'Each column group is tested on its own values only; nothing is pooled across column groups.',
    simpleBoth: 'Each comparison is tested on the values of its two groups only; nothing is pooled across rows or column groups.' };
  const MT_NONE_CHOSEN = { colsWithinRow: 'No rows are chosen for comparison. Run the analysis again and tick the rows to test.',
    rowsWithinCol: 'No column groups are chosen for comparison. Run the analysis again and tick the column groups to test.',
    simpleBoth: 'No rows or column groups are chosen for comparison. Run the analysis again and tick the rows or column groups to test.' };
  const MT_PAIRED_NOTE = {
    colsWithinRow: 'Values are matched by subcolumn: the first value under one column group is paired with the first value under the other, and so on. A pair with a missing value is left out.',
    rowsWithinCol: 'Values are matched by subcolumn: the first value in one row is paired with the first value in the other row of the same column group, and so on. A pair with a missing value is left out.',
    simpleBoth: 'Values are matched by subcolumn: within a row, the first value under one column group is paired with the first value under the other; within a column group, the first value in one row is paired with the first value in the other row. A pair with a missing value is left out.' };
  // The column groups a spec compares rows within, as [column group, first sheet row, second sheet row].
  // Without a saved list every column group compares the first two rows with data. A choice whose
  // column group or row is gone is counted, not run.
  function columnComparisons(spec, sg) {
    const cols = sg.colNames.length;
    if (!Array.isArray(spec.colComparisons)) return { list: sg.rowIndex.length >= 2 ? sg.colNames.map((g, j) => ({ j, a: 0, b: 1 })) : [], missing: 0 };
    const at = new Map(sg.rowIndex.map((ri, i) => [ri, i]));
    const list = spec.colComparisons.filter((c) => Array.isArray(c) && Number.isInteger(c[0]) && c[0] >= 0 && c[0] < cols && at.has(c[1]) && at.has(c[2]) && c[1] !== c[2])
      .map((c) => ({ j: c[0], a: at.get(c[1]), b: at.get(c[2]) }));
    return { list, missing: spec.colComparisons.length - list.length };
  }
  // Every comparison a multiple-t-tests spec makes, in the order they are tested and shown: within each
  // row first, then within each column group. ca/ja and cb/jb place the two bars (row, column group).
  function multiTItems(spec, sg) {
    const dir = multiTDirection(spec), items = [];
    let missing = 0;
    if (dir !== 'rowsWithinCol') {
      const r = rowComparisons(spec, sg); missing += r.missing;
      r.list.forEach((c) => items.push({ dir: 'colsWithinRow', label: sg.rowNames[c.i], aName: sg.colNames[c.a], bName: sg.colNames[c.b], a: sg.grid[c.i][c.a], b: sg.grid[c.i][c.b], ca: c.i, ja: c.a, cb: c.i, jb: c.b }));
    }
    if (dir !== 'colsWithinRow') {
      const r = columnComparisons(spec, sg); missing += r.missing;
      r.list.forEach((c) => items.push({ dir: 'rowsWithinCol', label: sg.colNames[c.j], aName: sg.rowNames[c.a], bName: sg.rowNames[c.b], a: sg.grid[c.a][c.j], b: sg.grid[c.b][c.j], ca: c.a, ja: c.j, cb: c.b, jb: c.j }));
    }
    return { items, missing };
  }
  // Deleting column group `gone` of a Grouped table moves the groups after it down one place. Saved Multiple
  // t tests name column groups by place (spec.comparisons [row, group, group], spec.colComparisons [group, row,
  // row]), so those places move with their groups; a choice of the deleted group gets place -1, which the
  // analysis counts as gone ("no longer has data") instead of silently testing another group. A row list left
  // at its default (every row, the first two groups) is written out first when one of those two groups goes.
  // Call before table.removeGroup.
  function shiftGroupPlaces(table, gone) {
    const at = (j) => (j === gone ? -1 : j > gone ? j - 1 : j);
    const rows = table.subcolumnGrid().rowIndex;
    App.results.forEach((r) => {
      const s = r.spec;
      if (r.tableId !== table.id || !s || s.kind !== 'multi-t') return;
      if (Array.isArray(s.comparisons)) s.comparisons = s.comparisons.map((c) => (Array.isArray(c) ? [c[0], at(c[1]), at(c[2])] : c));
      else if (gone <= 1 && multiTDirection(s) !== 'rowsWithinCol') s.comparisons = rows.map((ri) => [ri, at(0), at(1)]);
      if (Array.isArray(s.colComparisons)) s.colComparisons = s.colComparisons.map((c) => (Array.isArray(c) ? [at(c[0]), c[1], c[2]] : c));
    });
    LT.childrenOf(App.tables, table.id).forEach((k) => shiftGroupPlaces(k, gone));
  }
  // ---------- moving a group to another place in its table ----------
  // A Column table's columns ('column'), a Grouped table's column groups ('group') or rows ('row').
  // XY and Survival tables give their columns roles by place, and a log table follows its original,
  // so neither offers it. Nothing new is saved: the table's lists are simply in the new order.
  // - Every analysis goes on comparing the same groups: a Column table's follow their column ids
  //   (syncColumnPlaces, keepPairDirection); the places a Grouped table's store are moved (moveGroupPlaces).
  // - Every graph of the table and of its log tables follows the table's new order for the factor that
  //   moved, each group keeping its colour, symbol, brackets and labels (followTableOrder). The user
  //   chose this over keeping an order given on the graph.
  // - A combined table's record takes the new order, so Update from sources keeps it (keepCombinedOrder).
  const MOVE_AXES = { column: ['column'], grouped: ['group', 'row'] };
  function canMoveGroups(table, axis) { return !!table && !logParent(table) && (MOVE_AXES[table.type] || []).includes(axis); }
  function axisLength(table, axis) { return axis === 'column' ? table.columns.length : axis === 'group' ? table.groupNames.length : table.rows.length; }
  function moveTableGroup(table, axis, from, to) {
    if (!canMoveGroups(table, axis)) return false;
    const n = axisLength(table, axis);
    if (!(Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to >= 0 && from < n && to < n) || from === to) return false;
    return reorderTableGroups(table, axis, moveOrder(n, from, to));
  }
  // Any new order of the axis (idx[newPlace] = oldPlace): a move in the table, or the order given on a graph
  // (graphOrderToTable). Everything that names places is moved once, with the whole order.
  function reorderTableGroups(table, axis, idx) {
    if (!canMoveGroups(table, axis) || idx.length !== axisLength(table, axis) || idx.every((oi, k) => oi === k)) return false;
    const tables = [table].concat(LT.childrenOf(App.tables, table.id)), ids = new Set(tables.map((t) => t.id));
    if (axis === 'column') tables.forEach((t) => App.results.forEach((r) => { if (r.tableId === t.id) bindColumns(t, r); }));
    else moveGroupPlaces(table, axis, idx);
    keepCombinedOrder(table, axis, idx);
    tables.forEach((t) => permuteTable(t, axis, idx));
    if (axis === 'column') keepPairDirection(tables);
    followTableOrder(table, axis, ids);
    tableChanged(table, true);
    return true;
  }
  // The table's own lists in the new order, one move at a time. Rows without a title are named by their place,
  // so every row in the stretch that changes is given its name first (moveRow then names none by a passing place).
  function permuteTable(t, axis, idx) {
    if (axis === 'row' && t.type === 'grouped') {
      const changed = idx.map((oi, k) => (oi !== k ? k : -1)).filter((k) => k >= 0);
      while (t.rowTitles.length < t.rows.length) t.rowTitles.push('');
      if (changed.length) for (let ri = changed[0]; ri <= changed[changed.length - 1]; ri++) if (!String(t.rowTitles[ri] == null ? '' : t.rowTitles[ri]).trim()) t.rowTitles[ri] = 'Row ' + (ri + 1);
    }
    const cur = idx.map((_, k) => k); // the original place of the item now at each place
    idx.forEach((want, k) => {
      const at = cur.indexOf(want);
      if (at === k || at < 0) return;
      if (axis === 'column') t.moveColumn(at, k); else if (axis === 'group') t.moveGroup(at, k); else t.moveRow(at, k);
      cur.splice(k, 0, cur.splice(at, 1)[0]);
    });
  }
  // An order given on a graph (its Category order lists, or the graph itself) is
  // the table's order (the user's choice): the table takes it and every graph of the table follows.
  // `gidx` is the graph's new order (gidx[newPlace] = oldPlace) of its groups ('column'), rows ('row') or
  // series ('group'), as stored (the table's arrangement, also while the graph's factors are swapped). The
  // groups the graph shows take, in its new order, the places they hold in the table; the others (empty
  // columns, rows without data) stay where they are. A log table's graph orders its original. Returns false
  // when the table cannot take it (an XY or Survival table): the graph alone is then reordered, as before.
  function graphOrderToTable(graph, axis, gidx) {
    let table = tableById(graph.tableId);
    table = logParent(table) || table;
    if (!canMoveGroups(table, axis)) return false;
    const s = graph.spec, list = axis === 'column' ? s.groups : axis === 'group' ? s.colNames : s.rowNames;
    if (!Array.isArray(list) || gidx.length !== list.length) return false;
    const nameOf = (x) => String(x && typeof x === 'object' ? x.name : x);
    const items = axis === 'column' ? table.columns.map((c, i) => [i, String(c.name)]).filter(([i]) => table.numColumn(i).length > 0)
      : axis === 'group' ? table.groupNames.map((g, i) => [i, String(g)])
        : (() => { const sg = table.subcolumnGrid(), cm = table.cellsMatrix(); return sg.rowIndex.map((ri, k) => [ri, String(cm.rowNames[k])]); })();
    // names told apart by occurrence, as followOrder does
    const keyed = (names) => { const seen = new Map(); return names.map((nm) => { const k = (seen.get(nm) || 0) + 1; seen.set(nm, k); return nm + '\u0000' + k; }); };
    const placeOf = new Map(keyed(items.map((x) => x[1])).map((k, i) => [k, items[i][0]]));
    const shown = keyed(gidx.map((oi) => nameOf(list[oi]))).filter((k) => placeOf.has(k));
    if (shown.length < 2) return false;
    const slots = shown.map((k) => placeOf.get(k)).sort((a, b) => a - b);
    const idx = Array.from({ length: axisLength(table, axis) }, (_, k) => k);
    shown.forEach((k, j) => { idx[slots[j]] = placeOf.get(k); });
    if (!reorderTableGroups(table, axis, idx)) {
      // the table already has that order: the graph had one of its own, and now follows the table again
      followTableOrder(table, axis, new Set([table.id].concat(LT.childrenOf(App.tables, table.id).map((k) => k.id))));
      tableChanged(table, true);
    }
    return true;
  }
  // The places a Grouped table's saved analyses name, moved with their groups or rows (idx[newPlace] =
  // oldPlace along `axis`; call before the table moves). Multiple t tests store column groups by place and
  // rows by sheet row (spec.comparisons [row, group, group], spec.colComparisons [group, row, row]); a list
  // left at its default (every row, the first two groups; every group, the first two rows with data) is
  // written out first when those two move, so the analysis goes on comparing the same ones. A two-way
  // ANOVA's Dunnett control is a column group, a row with data or a cell (row-major), by direction.
  function moveGroupPlaces(table, axis, idx) {
    const inv = []; idx.forEach((oi, np) => { inv[oi] = np; });
    const dataRows = table.subcolumnGrid().rowIndex, nG = table.groupNames.length;
    const grp = (j) => (axis === 'group' && Number.isInteger(j) && j >= 0 && j < nG ? inv[j] : j);
    const row = (ri) => (axis === 'row' && Number.isInteger(ri) && ri >= 0 && ri < inv.length ? inv[ri] : ri);
    // where place k among the rows with data goes among them
    const after = dataRows.map(row).sort((a, b) => a - b);
    const dataPlace = (k) => (Number.isInteger(k) && k >= 0 && k < dataRows.length ? after.indexOf(row(dataRows[k])) : k);
    App.results.forEach((r) => {
      const s = r.spec;
      if (r.tableId !== table.id || !s) return;
      if (s.kind === 'multi-t') {
        const dir = multiTDirection(s);
        if (!Array.isArray(s.comparisons) && dir !== 'rowsWithinCol' && (grp(0) !== 0 || grp(1) !== 1)) s.comparisons = dataRows.map((ri) => [ri, 0, 1]);
        if (!Array.isArray(s.colComparisons) && dir !== 'colsWithinRow' && dataRows.length >= 2 && (dataPlace(0) !== 0 || dataPlace(1) !== 1)) s.colComparisons = table.groupNames.map((g, j) => [j, dataRows[0], dataRows[1]]);
        if (Array.isArray(s.comparisons)) s.comparisons = s.comparisons.map((c) => (Array.isArray(c) ? [row(c[0]), grp(c[1]), grp(c[2])] : c));
        if (Array.isArray(s.colComparisons)) s.colComparisons = s.colComparisons.map((c) => (Array.isArray(c) ? [grp(c[0]), row(c[1]), row(c[2])] : c));
      }
      if (s.kind === 'twoway' && s.phmethod === 'dunnett' && !TWO_WAY_BOTH.has(s.phdir)) {
        const was = Number.isInteger(+s.phcontrol) ? +s.phcontrol : 0, dir = s.phdir || 'colsWithinRow';
        const now = dir === 'rowsWithinCol' || dir === 'rowMeans' ? dataPlace(was)
          : dir === 'cells' ? dataPlace(Math.floor(was / nG)) * nG + grp(was % nG) : grp(was);
        if (now !== was) s.phcontrol = now;
      }
    });
    LT.childrenOf(App.tables, table.id).forEach((k) => moveGroupPlaces(k, axis, idx));
  }
  // An unpaired t test of a two-column table names no pair and tests its columns in table order. When the
  // move swaps them it is given them by place, so it goes on testing the same difference (and a one-tailed
  // test the same direction). Other two-group tests get this from syncColumnPlaces.
  function keepPairDirection(tables) {
    tables.forEach((t) => {
      const cols = dataColumns(t);
      if (cols.length !== 2) return;
      App.results.forEach((r) => {
        if (r.tableId !== t.id || !r.spec || r.spec.kind !== 'unpaired-t' || Array.isArray(r.spec.pair) || !r.cols || !Array.isArray(r.cols.pair)) return;
        const now = r.cols.pair.map((id) => cols.findIndex((c) => c.id === id));
        if (now[0] === 1 && now[1] === 0) r.spec.pair = now;
      });
    });
  }
  // A combined table's record orders the groups its arrangement adds (combinedFrom.order: a Column table's
  // groups, the added groups or added rows of a Grouped one). Moving one of those takes the record along, so
  // Update from sources keeps the new order and does not list the move as edits. A table whose groups or
  // rows were added or removed by hand since is left as it is: its Update asks first, as for any edit.
  function keepCombinedOrder(table, axis, idx) {
    const rec = table.combinedFrom, keyed = rec && ({ side: 'column', addGroups: 'group', addRows: 'row' })[rec.arrangement];
    if (!keyed || keyed !== axis) return;
    let built;
    try { built = CombineData.build(rec, rec.sources); } catch (err) { return; }
    const keys = (rec.arrangement === 'side' ? built.columns : built.parts || []).map((c) => c.key);
    const dataRows = axis === 'row' ? table.subcolumnGrid().rowIndex : null;
    const count = axis === 'column' ? table.columns.length : axis === 'group' ? table.groupNames.length : dataRows.length;
    // the order must keep the rows past the combined ones where they are
    if (!keys.length || count !== keys.length || idx.slice(keys.length).some((oi, k) => oi !== keys.length + k) || (dataRows && !dataRows.every((ri, k) => ri === k))) return;
    rec.order = idx.slice(0, keys.length).map((k) => keys[k]);
  }
  // Every graph of these tables in the table's new order for the factor that moved (see moveTableGroup).
  function followTableOrder(table, axis, ids) {
    const target = (axis === 'column' ? table.groups().map((g) => g.name) : axis === 'group' ? table.groupNames : table.cellsMatrix().rowNames).map(String);
    App.graphs.forEach((graph) => {
      const s = graph.spec;
      if (!s || !(ids.has(graph.tableId) || shownResults(graph).some((r) => ids.has(r.tableId)))) return;
      const list = axis === 'column' ? s.groups : axis === 'group' ? s.colNames : s.rowNames;
      if (!Array.isArray(list)) return;
      if (axis === 'group' && !(Array.isArray(s.cells) && s.cells.every((r) => Array.isArray(r) && r.length === list.length))) return;
      if (axis === 'row' && !(Array.isArray(s.cells) && s.cells.length === list.length)) return;
      const idx = followOrder(list.map((x) => String(x && typeof x === 'object' ? x.name : x)), target);
      if (idx.every((oi, k) => oi === k)) return;
      if (axis === 'column') moveGraphGroups(graph, idx); else if (axis === 'group') moveGraphSeries(graph, idx); else moveGraphRows(graph, idx);
    });
  }
  // The order that puts the names `was` in the order of `now`: idx[newPlace] = oldPlace. A name used twice
  // is matched by occurrence; a name `now` does not have keeps its place after the others.
  function followOrder(was, now) {
    const key = (counts, name) => { const k = (counts.get(name) || 0) + 1; counts.set(name, k); return name + '\u0000' + k; };
    const at = new Map(), seen = new Map(), count = new Map();
    now.forEach((name, i) => at.set(key(seen, name), i));
    return was.map((name, i) => { const k = at.get(key(count, name)); return [k == null ? now.length + i : k, i]; })
      .sort((a, b) => a[0] - b[0]).map((p) => p[1]);
  }
  // A heading's Move left / Move right (Move up / Move down for a Grouped table's rows).
  function moveGroupItems(table, axis, i) {
    const n = axisLength(table, axis), word = axis === 'row' ? 'row' : axis === 'group' ? 'group' : 'column';
    const item = (d, label) => { const edge = i + d < 0 || i + d >= n; return { label, disabled: edge, title: edge ? 'This is the ' + (d < 0 ? 'first ' : 'last ') + word + '.' : null, onClick: () => moveTableGroup(table, axis, i, i + d) }; };
    return axis === 'row' ? [item(-1, '↑ Move up'), item(1, '↓ Move down')] : [item(-1, '← Move left'), item(1, '→ Move right')];
  }
  // ⠿ at the top left of a movable heading (beside a Grouped table's row title for rows): drag it onto
  // another heading of the same table and kind, and a line shows where it will go. Drags of other kinds
  // (the sidebar's) carry other types and are not taken here.
  const GROUP_DRAG = 'application/x-statlab-group';
  let groupDrag = null; // { tableId, axis, from } while a grip is dragged
  function groupGrip(table, axis, index) {
    const rows = axis === 'row';
    const tip = rows ? 'Move row: drag it up or down to a new place; the table and its graphs show the rows in the new order. Right-click the row title for Move up / Move down.'
      : 'Move ' + (axis === 'group' ? 'group' : 'column') + ': drag it left or right to a new place; the table and its graphs show the groups in the new order. Right-click the name for Move left / Move right.';
    const grip = el('span', { class: 'group-grip', draggable: 'true', 'data-ui-tip': tip, 'aria-label': rows ? 'Move row' : 'Move group', 'data-axis': axis, 'data-index': String(index) }, '⠿');
    grip.addEventListener('dragstart', (e) => {
      groupDrag = { tableId: table.id, axis, from: index };
      e.dataTransfer.setData(GROUP_DRAG, axis + ':' + index);
      e.dataTransfer.effectAllowed = 'move';
      const cell = grip.closest('th, td');
      if (cell) { e.dataTransfer.setDragImage(cell, 12, 12); cell.classList.add('group-dragging'); }
    });
    grip.addEventListener('dragend', () => { groupDrag = null; clearGroupDrop(); });
    return grip;
  }
  function clearGroupDrop() {
    document.querySelectorAll('.group-drop-before, .group-drop-after, .group-dragging').forEach((n) => n.classList.remove('group-drop-before', 'group-drop-after', 'group-dragging'));
  }
  function groupDropTarget(cell, table, axis, index) {
    const ours = (e) => !!groupDrag && groupDrag.tableId === table.id && groupDrag.axis === axis && Array.from(e.dataTransfer.types).includes(GROUP_DRAG);
    const after = (e) => { const b = cell.getBoundingClientRect(); return axis === 'row' ? e.clientY > b.top + b.height / 2 : e.clientX > b.left + b.width / 2; };
    cell.addEventListener('dragover', (e) => {
      if (!ours(e)) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'move';
      const side = after(e) ? 'group-drop-after' : 'group-drop-before';
      if (!cell.classList.contains(side)) {
        document.querySelectorAll('.group-drop-before, .group-drop-after').forEach((n) => n.classList.remove('group-drop-before', 'group-drop-after'));
        cell.classList.add(side);
      }
    });
    cell.addEventListener('dragleave', (e) => { if (!cell.contains(e.relatedTarget)) cell.classList.remove('group-drop-before', 'group-drop-after'); });
    cell.addEventListener('drop', (e) => {
      if (!ours(e)) return;
      e.preventDefault();
      const from = groupDrag.from, at = index + (after(e) ? 1 : 0), to = at > from ? at - 1 : at;
      groupDrag = null; clearGroupDrop();
      if (to !== from) moveTableGroup(table, axis, from, to);
    });
  }
  // What a two-way "control" can be for each comparison direction; the cell list is
  // row-major, matching the engine's cell index (row * columns + column).
  // Simple-effect directions, the only ones where the definition of a family is a choice.
  const TWO_WAY_SIMPLE = new Set(['colsWithinRow', 'rowsWithinCol']);
  // The family definition a two-way spec means: 'each' (one per row or column group),
  // 'all' (one for the whole table), or null where there is no choice. Specs saved
  // before the choice existed keep what was computed then: Tukey and Dunnett per row,
  // the p-value corrections over all rows together.
  // Both directions of one kind in one analysis (project version 24): one family for all
  // their comparisons unless 'each' was chosen; Tukey always one per row / column group / factor.
  const TWO_WAY_BOTH = new Set(['simpleBoth', 'meansBoth']);
  function twoWayFamily(spec) {
    if (TWO_WAY_BOTH.has(spec.phdir)) return spec.phmethod === 'tukey' || spec.phfamily === 'each' ? 'each' : 'all';
    if (!TWO_WAY_SIMPLE.has(spec.phdir || 'colsWithinRow')) return null;
    if (spec.phmethod === 'tukey' || spec.phmethod === 'dunnett') return 'each';
    return spec.phfamily === 'each' ? 'each' : 'all';
  }
  function twoWayReplicated(table) {
    const cells = table.cellsMatrix().cells;
    return cells.every((row) => row.every((c) => c && c.length)) && cells.some((row) => row.some((c) => c.length > 1));
  }
  // How many comparisons a two-direction choice makes on this table: pairs of cells with data
  // within each row and within each column group, or pairs of levels with data of each factor.
  function twoWayBothCount(table, direction) {
    const cells = table.cellsMatrix().cells, a = cells.length, b = a ? cells[0].length : 0;
    const has = (i, j) => !!(cells[i][j] && cells[i][j].length);
    const pairs = (n) => n * (n - 1) / 2;
    let n = 0;
    if (direction === 'simpleBoth') {
      for (let i = 0; i < a; i++) n += pairs(cells[i].filter((_, j) => has(i, j)).length);
      for (let j = 0; j < b; j++) n += pairs(cells.filter((_, i) => has(i, j)).length);
    } else {
      n = pairs(Array.from({ length: b }, (_, j) => j).filter((j) => cells.some((_, i) => has(i, j))).length)
        + pairs(cells.filter((row, i) => row.some((_, j) => has(i, j))).length);
    }
    return n;
  }
  function twoWayControlLevels(table, direction) {
    const cm = table.cellsMatrix();
    if (direction === 'rowsWithinCol' || direction === 'rowMeans') return cm.rowNames;
    if (direction === 'cells') return cm.rowNames.flatMap((r) => cm.colNames.map((c) => r + ' · ' + c));
    return cm.colNames;
  }
  // ---------- repeated measures: dialog pieces shared by one-way and two-way ----------
  const RM_METHODS = [
    ['auto', 'Automatic (recommended) — mixed-effects model only if values are missing'],
    ['rm', 'Repeated-measures ANOVA always'],
    ['mixed', 'Mixed-effects model always'],
  ];
  // Which subcolumn is which subject, in words.
  function subjectRuleText(matching, colNames) {
    if (matching === 'rows') return 'Each subcolumn of a column group is one subject, measured in every row.' + (colNames && colNames.length > 1 ? ` Subcolumn 1 of ${colNames[0]} and subcolumn 1 of ${colNames[1]} are different subjects.` : '');
    if (matching === 'cols') return 'Within one row, the same subcolumn number is the same subject in every column group. Different rows hold different subjects.';
    if (matching === 'both') return 'The subcolumn number is the subject: subcolumn 1 is one subject in every row and every column group.';
    return 'Every value is treated as a different subject. Subcolumns are interchangeable replicates.';
  }
  // Rows of a column table as matched subjects: how many have a gap, and how many
  // values each method would use.
  function matchedRowCounts(rawCols) {
    const len = Math.max(0, ...rawCols.map((c) => c.length));
    let incomplete = 0, values = 0, completeValues = 0;
    for (let r = 0; r < len; r++) {
      const have = rawCols.filter((c) => T.clean([c[r]]).length > 0).length;
      values += have;
      if (have === rawCols.length) completeValues += have; else if (have > 0) incomplete++;
    }
    return { incomplete, values, completeValues };
  }
  // "Analyze with": repeated-measures ANOVA, the mixed-effects model, or whichever the data allow.
  function rmMethodRows(p, counts, unit) {
    if (!RM_METHODS.some(([v]) => v === p.rmMethod)) p.rmMethod = 'auto';
    const row = el('div', { class: 'opt-row' }, el('label', { for: 'analyze-rm-method' }, 'Analyze with'),
      el('select', { id: 'analyze-rm-method', class: 'inp', onchange: (e) => { p.rmMethod = e.target.value; renderAnalyzeOpts(); } },
        ...RM_METHODS.map(([v, t]) => el('option', { value: v, selected: p.rmMethod === v }, t))));
    let text, warn = false;
    if (!counts.incomplete) {
      text = p.rmMethod === 'mixed'
        ? 'No values are missing, so the mixed-effects model gives the same main results as repeated-measures ANOVA with sphericity assumed, shown as a fitted model.'
        : 'No values are missing: this runs as repeated-measures ANOVA.';
    } else if (p.rmMethod === 'rm') {
      warn = true;
      text = `⚠ Repeated-measures ANOVA needs every ${unit} complete. ${plural(counts.incomplete, unit)} with a missing value would be left out: ${counts.completeValues} of ${counts.values} values used.`;
    } else {
      text = `${plural(counts.incomplete, unit)} ${counts.incomplete === 1 ? 'has' : 'have'} a missing value, so this runs as a mixed-effects model and uses all ${counts.values} values. Trust it only if the values are missing for reasons unrelated to the treatment or the result.`;
    }
    return [row, el('div', { class: 'note', id: 'analyze-rm-method-note', style: warn ? 'color:var(--warn)' : null }, text)];
  }
  // The sphericity choice with guidance that depends on the design and the data.
  // effects: the repeated effects, each { name, d (number of contrasts = levels − 1 for a
  // factor), epsilon (may be undefined), main (a factor, not the interaction) }.
  function sphericityRows(p, effects, mixed) {
    p.sphericity = p.sphericity || 'gg';
    const mains = effects.filter((e) => e.main), apply = mains.filter((e) => e.d >= 2), flat = mains.filter((e) => e.d < 2);
    const off = mixed || !apply.length;
    const row = el('div', { class: 'opt-row' }, el('label', { for: 'analyze-sphericity' }, 'Sphericity'),
      el('select', { id: 'analyze-sphericity', class: 'inp', disabled: off ? '' : null, onchange: (e) => { p.sphericity = e.target.value; renderAnalyzeOpts(); } },
        el('option', { value: 'gg', selected: p.sphericity === 'gg' }, 'Geisser-Greenhouse correction (recommended — no sphericity assumption)'),
        el('option', { value: 'assumed', selected: p.sphericity === 'assumed' }, 'Assume sphericity (equal variability of all differences)')));
    const panel = el('section', { class: 'sphericity-guide', id: 'analyze-sphericity-guide', 'aria-label': 'Sphericity guidance' }, el('h4', {}, 'Does the correction matter here?'));
    const twoNote = (e) => `${e.name} has only 2 levels, so there is a single set of differences: sphericity cannot be violated and the correction changes nothing for it.`;
    if (mixed) {
      panel.append(el('p', { id: 'analyze-sphericity-why' }, 'This runs as a mixed-effects model, which assumes sphericity. The Geisser-Greenhouse correction applies to repeated-measures ANOVA only; here the Kenward-Roger degrees of freedom take its place.'));
      return [row, panel];
    }
    if (!apply.length) {
      panel.append(el('p', { id: 'analyze-sphericity-why' }, flat.map(twoNote).join(' ') + ' Nothing to choose.'));
      return [row, panel];
    }
    panel.append(el('p', { id: 'analyze-sphericity-why' },
      apply.map((e) => `${e.name} has ${e.d + 1} repeated levels`).join(' and ') + `, so it matters. Sphericity means the difference between any two levels varies equally from subject to subject.`
      + (flat.length ? ' ' + flat.map(twoNote).join(' ') : '')));
    const known = effects.filter((e) => e.d >= 2 && Number.isFinite(e.epsilon));
    if (known.length) {
      const range = (e) => `${(1 / e.d).toFixed(2)} is the lowest possible with ${e.d + 1} levels`;
      panel.append(el('p', { class: 'sphericity-eps', id: 'analyze-sphericity-eps' },
        el('b', {}, known.length === 1 ? 'ε = ' + num(known[0].epsilon, 2) : 'ε: ' + known.map((e) => e.name + ' ' + num(e.epsilon, 2)).join(', ')),
        ' · 1.00 = no violation' + (known.length === 1 && known[0].main ? '; ' + range(known[0]) : '') + '. The further below 1, the more the correction changes the P value.'));
    } else {
      panel.append(el('p', { class: 'sphericity-eps', id: 'analyze-sphericity-eps' }, 'ε cannot be estimated from these data yet (too few subjects with complete data).'));
    }
    panel.append(p.sphericity === 'gg'
      ? el('p', { class: 'sphericity-status', id: 'analyze-sphericity-status', role: 'status' }, el('b', {}, 'Correction on. '), 'Both degrees of freedom are multiplied by ε, which can only raise the P value. Keep this for measurements repeated on one subject over time or over conditions.')
      : el('p', { class: 'sphericity-status caution', id: 'analyze-sphericity-status', role: 'status' }, el('b', {}, 'Correction off. '), 'If the assumption is wrong the P value comes out too small. Reasonable when the levels are matched sets handled in parallel (littermates, wells from one run) rather than repeated measurements of one subject.'));
    panel.append(el('details', {}, el('summary', {}, 'Is there a test for sphericity?'),
      el('p', {}, 'Yes: Mauchly’s test. MinaStat does not use it to make this choice. It misses real violations in small samples and reacts to non-normal data, so a “not significant” result does not show the assumption holds. Published advice is to apply the correction without testing first and to read ε as the measure of how far the data depart from sphericity.')));
    return [row, panel];
  }
  // "Your data" (StatAdvice): what these values can show for the chosen test, at the top of the
  // options. It reads the groups the test will use and the dialog's current choices, writes nothing
  // to `p` and is never saved; it warns and never blocks Run.
  const DATA_CHECK_COLUMN_KINDS = new Set(['unpaired-t', 'mannwhitney', 'paired-t', 'wilcoxon', 'perm-t', 'perm-paired', 'onesample-t', 'anova', 'kruskal', 'rm-anova', 'friedman', 'perm-anova']);
  const DATA_CHECK_GROUPED_KINDS = new Set(['twoway', 'srh', 'multi-t']);
  const DATA_CHECK_ICONS = { care: '⚠️', cannot: '⛔', info: 'ℹ️' };
  const sdRangeText = (sds) => {
    const v = sds.filter((s) => s != null);
    if (!v.length) return '';
    const lo = num(Math.min(...v), 2), hi = num(Math.max(...v), 2);
    return v.length === 1 ? ' · SD ' + lo : lo === hi ? ' · SDs ' + lo : ` · SDs ${lo} to ${hi}`;
  };
  const nRangeText = (lo, hi) => (lo === hi ? String(lo) : `${lo} to ${hi}`);
  // The comparison choices of the dialog, as renderAnalyzeOpts and normalizeParams default them
  // (without writing them back): { family, pairs, control, method, pairtest }, or {} for a test without comparisons.
  function comparisonChoice(kind, p) {
    const families = familiesFor(kind, p);
    if (!families) return {};
    const family = families.includes(p.family) ? p.family : 'all';
    const pairTests = PAIR_TESTS[kind];
    const pairtest = pairTests ? (pairTests.some(([v]) => v === p.pairtest) ? p.pairtest : 'dunn') : undefined;
    const methods = comparisonMethods(kind, family, methodOpts(kind, p));
    return Object.assign({ family, pairs: family === 'custom' ? p.pairs || [] : undefined, control: family === 'control' ? +p.control || 0 : undefined,
      method: methods.includes(p.method) ? p.method : methods[0], pairtest }, welchChosen(kind, p) ? { equalSD: false } : {});
  }
  // One group per cell with data (groupedUnits' order), as two-way ANOVA and Scheirer-Ray-Hare read the cells.
  function cellGroups(table) {
    const cm = table.cellsMatrix(), groups = [];
    cm.colNames.forEach((cn, j) => cm.rowNames.forEach((rn, i) => { const v = cm.cells[i][j]; if (v && v.length) groups.push({ name: cn + ' · ' + rn, values: v }); }));
    return { cm, groups };
  }
  // The whole table as StatAdvice.recommend and the data-aware method roles read it: every column as
  // an independent group, or every cell.
  const tableProfile = (table) => SA.profile(table.type === 'grouped' ? cellGroups(table).groups : table.groups());
  // One-way ANOVA with Distribution: Lognormal judges spreads on the logarithms (equal geometric SDs), as the
  // lognormal t test's spread check does; with Normal, or a zero or negative value, the values as entered.
  const anovaProfile = (table, p) => { const logs = lognormalAnova('anova', p) ? logGroups(table.groups()) : null; return logs ? SA.profile(logs) : tableProfile(table); };
  // A lognormal one-way ANOVA reports each comparison as a ratio of geometric means, so a role that promises an
  // interval for each difference (Tukey's, Dunnett's) promises one for each ratio there. Copies; other roles as published.
  const ratioRoles = (roles) => Object.fromEntries(Object.entries(roles).map(([m, r]) => [m, r && typeof r.why === 'string'
    ? Object.assign({}, r, { why: r.why.replace('a 95% confidence interval for each difference', 'a 95% confidence interval for each ratio of geometric means') }) : r]));
  // Rows with a value in every column (what a matched test of all columns would use).
  function completeRowCount(raw) {
    const len = Math.max(0, ...raw.map((c) => c.length));
    let n = 0;
    for (let r = 0; r < len; r++) if (raw.every((c) => T.clean([c[r]]).length > 0)) n++;
    return n;
  }
  // The panel's two answers are a property of the table (table.design, project version 26): never in p
  // or a spec. The table keeps only the answers that differ from the defaults.
  const DATA_ANSWER_DEFAULTS = { normalEvidence: 'unsure', unit: 'one' };
  const answersFor = (table) => Object.assign({}, DATA_ANSWER_DEFAULTS, table.design);
  // One answer, from the dialog or the guide: written to the table like an edit of its notes (saved,
  // marks the project changed), and the table's result sheets are drawn again so their report text
  // and “Analysis choices” follow. Nothing happens when the answer is the one the table has.
  function writeTableAnswer(table, key, value) {
    const next = Object.assign(answersFor(table), { [key]: value });
    const design = D.design(next);
    if (JSON.stringify(design) === JSON.stringify(D.design(table.design))) return false;
    if (design) table.design = design; else delete table.design;
    redrawResultSheets(table);
    saveState();
    return true;
  }
  // The result sheets of a table drawn again from its current values and answers (graphs untouched).
  function redrawResultSheets(table) {
    App.results.filter((r) => r.tableId === table.id && r.spec).forEach((result) => {
      try { const computed = compute(table, result.spec); result.html = computed.html; result.comparisons = computed.comparisons || null; }
      catch (err) { result.html = el('div', { class: 'note' }, 'Could not recompute this result after the data changed: ' + err.message); result.comparisons = null; }
    });
    const active = App.active;
    if (active && active.view === 'result' && App.results.some((r) => r.id === active.id && r.tableId === table.id)) renderContent();
  }
  const EVIDENCE_OPTIONS = [['unsure', 'Not sure'], ['normal', 'Roughly normal in earlier, larger datasets'], ['lognormal', 'Log-normal (concentrations, expression)']];
  const UNIT_OPTIONS = [['one', 'One independent animal or sample'], ['several', 'Several values come from the same animal']];
  // The facts line and StatAdvice.checks for the dialog's current parameters, read as
  // renderAnalyzeOpts and normalizeParams default them (without writing them back).
  // `saved` (a result's spec, M5): read that analysis's own choices instead of the dialog's. Also
  // returns the profile read and the unit its sizes count (for StatAdvice.reportNotes).
  function dataCheckFindings(table, kind, p, answers, saved) {
    if (kind === 'multi-t') {
      // Exactly the items compute() hands to T.multipleTests: the ticked rows and column groups, each with its two groups.
      const spec = saved ? { test: saved.test || 'welch', correction: saved.correction || 'holm-sidak', comparisons: saved.comparisons, direction: saved.direction, colComparisons: saved.colComparisons }
        : normalizeParams('multi-t', p), sg = table.subcolumnGrid();
      const dir = multiTDirection(spec), u = MT_UNIT[dir];
      // With both directions a name alone ("WT", "Male") would not say which comparison a finding is about.
      const items = multiTItems(spec, sg).items.map((c) => ({ label: dir === 'simpleBoth' ? c.label + ': ' + c.aName + ' vs ' + c.bName : c.label, aName: c.aName, bName: c.bName, a: c.a, b: c.b }));
      const rp = SA.rowsProfile(items, spec.test);
      const facts = plural(rp.tested, u) + ' tested' + (rp.tested ? ` · n = ${nRangeText(rp.nMin, rp.nMax)} ${rp.matched ? 'pairs' : 'per group'} in each ${u}` : '');
      return { facts, findings: items.length ? SA.checks(rp, Object.assign({ kind: 'multi-t', pairtest: spec.test, method: spec.correction }, u === 'row' ? {} : { per: u }), answers) : [],
        profile: rp, unit: (rp.matched ? MT_PAIR_UNIT : MT_SIZE_UNIT)[dir] };
    }
    if (kind === 'twoway' || kind === 'srh') {
      const { cm, groups } = cellGroups(table);
      const pr = SA.profile(groups);
      const spec = kind === 'srh' ? { kind, grouped: true, cells: cm.cells.map((row) => row.map((c) => c.length)) } : { kind, grouped: true };
      return { facts: `${cm.rowNames.length} × ${cm.colNames.length} cells · n = ${nRangeText(pr.nMin, pr.nMax)} per cell` + sdRangeText(pr.sds), findings: SA.checks(pr, spec, answers), profile: pr, unit: 'cell' };
    }
    const gs = table.groups(), raw = rawColumnGroups(table), ids = table.hasSampleIds() ? table.sampleIdList() : null;
    const one = kind === 'onesample-t' || (kind === 'wilcoxon' && gs.length === 1);
    // A two-group test reads its two columns (p.pair on a wider table); matched tests read the
    // complete pairs or rows only, as the engine pairs them by row.
    const cols = (one ? [0] : TWO_GROUP_TESTS.has(kind) ? (gs.length >= 3 ? testedPair(p.pair, gs.length) || [0, 1] : [0, 1]) : gs.map((_, i) => i)).filter((i) => i < gs.length);
    const pairedTwo = !one && (kind === 'paired-t' || kind === 'wilcoxon' || kind === 'perm-paired');
    // Repeated-measures ANOVA with a missing value runs as a mixed-effects model on every value
    // (renderAnalyzeOpts' `mixed`), so it is read like independent groups.
    const rmMethod = RM_METHODS.some(([v]) => v === p.rmMethod) ? p.rmMethod : 'auto';
    const rmMixed = kind === 'rm-anova' && (rmMethod === 'mixed' || (rmMethod === 'auto' && matchedRowCounts(raw).incomplete > 0));
    const matched = (kind === 'rm-anova' && !rmMixed) || kind === 'friedman' || pairedTwo;
    const has = (v) => v !== '' && !Number.isNaN(Number(v));
    const len = Math.max(0, ...cols.map((c) => raw[c].length)), used = [];
    for (let r = 0; r < len; r++) {
      const n = cols.reduce((s, c) => s + (has(raw[c][r]) ? 1 : 0), 0);
      if (matched ? n === cols.length : n > 0) used.push(r);
    }
    const groups = cols.map((c) => ({ name: gs[c].name, values: matched ? used.map((r) => Number(raw[c][r])) : gs[c].values }));
    const pr = SA.profile(groups, ids ? { sampleIds: used.map((r) => ids[r]) } : {});
    const spec = Object.assign({ kind }, saved ? specChoice(saved) : comparisonChoice(kind, p));
    const facts = pairedTwo ? plural(used.length, 'pair') : matched ? `${plural(pr.k, 'column')} · ${plural(used.length, 'complete row')}`
      : rmMixed ? `${plural(pr.k, 'column')} · n = ${pr.ns.join(', ')}` : `${plural(pr.k, 'group')} · n = ${pr.ns.join(', ')}`;
    return { facts: facts + sdRangeText(pr.sds), findings: SA.checks(pr, spec, answers), profile: pr, unit: pairedTwo ? 'pair' : 'group' };
  }
  // A saved spec's comparison choices in the shape comparisonChoice gives for the dialog (the reverse
  // of normalizeParams): { family, pairs, control, method, pairtest, equalSD? }, {} for a test without them.
  function specChoice(spec) {
    const kind = spec.kind;
    if (!COMPARISON_FAMILIES[kind]) return {};
    const rank = kind === 'kruskal' || kind === 'friedman' || kind === 'perm-anova', mode = spec.posthoc;
    let family = 'all', method = mode || (rank ? 'holm-sidak' : 'tukey');
    if (mode === 'off') { family = 'none'; method = undefined; }
    else if (mode === 'trend') { family = 'trend'; method = undefined; }
    else if (mode === 'custom') { family = 'custom'; method = spec.correction || 'sidak'; }
    else if (rank && Array.isArray(spec.pairs) && spec.pairs.length) family = 'custom';
    else if (mode === 'dunnett' || spec.family === 'control') family = 'control';
    return Object.assign({ family, pairs: family === 'custom' ? spec.pairs || [] : undefined, control: family === 'control' ? +spec.control || 0 : undefined, method,
      pairtest: PAIR_TESTS[kind] ? pairTestOf(spec) || 'dunn' : undefined }, spec.equalSD === false ? { equalSD: false } : {});
  }
  function dataCheckLine(f, id) {
    return el('div', { class: 'finding', id, 'data-id': f.id, 'data-level': f.level },
      el('span', { class: 'finding-icon' }, DATA_CHECK_ICONS[f.level] || ''), el('span', { class: 'finding-text' }, f.lead ? el('b', {}, f.lead) : null, f.text));
  }
  // The two questions (m0-decision detail 3). Built once per dialog and kept while the rest of the
  // panel is redrawn around them, so the select being answered keeps its focus.
  function dataQuestions(table) {
    const a = answersFor(table);
    const q = (id, key, label, tip, options) => el('div', { class: 'data-check-q' },
      el('label', { for: id, 'data-ui-tip': tip }, label),
      el('select', { id, class: 'inp', onchange: (e) => setDataAnswer(key, e.target.value, e.target) },
        ...options.map(([v, t]) => el('option', { value: v, selected: a[key] === v }, t))));
    return el('div', { class: 'data-check-questions', id: 'analyze-data-questions' },
      q('analyze-data-evidence', 'normalEvidence', 'Outside evidence of normality',
        'Earlier, larger datasets or published data for this measurement. Your answer changes which tests are recommended and the findings above.', EVIDENCE_OPTIONS),
      q('analyze-data-unit', 'unit', 'One value is',
        'Whether each value comes from its own animal or sample. Values from the same animal are not independent; your answer changes the findings and the tests’ words.', UNIT_OPTIONS));
  }
  function fillDataCheck(panel, table, kind, p) {
    const d = dataCheckFindings(table, kind, p, answersFor(table));
    const floorLine = d.findings.find((f) => f.id === 'floor');
    const refs = [...new Set(d.findings.flatMap((f) => f.refs || []))].filter((id) => G.REFERENCES[id]);
    let questions = $('.data-check-questions', panel);
    Array.from(panel.childNodes).forEach((c) => { if (c !== questions) c.remove(); });
    if (!questions) { questions = dataQuestions(table); panel.append(questions); }
    // The selected test's word and reason, shown once here (on the cards the reason is the word's tip).
    const picked = analyzeState && analyzeState.tests && analyzeState.table === table && analyzeState.kind === kind ? analyzeState.tests.find((t) => t.kind === kind) : null;
    const tier = picked ? analyzeAdvice().tiers[kind] : null;
    questions.before(...[el('div', { class: 'data-check-head' }, el('h4', {}, 'Your data'), el('p', { id: 'analyze-data-n' }, d.facts)),
      tier ? el('div', { class: 'data-check-test', id: 'analyze-data-test', 'data-kind': kind, 'data-tier': tier.tier },
        el('span', { class: 't-tier', 'data-tier': tier.tier }, tierWord(tier.tier)), el('span', { class: 'data-check-test-why' }, picked.name + ': ' + tier.why)) : null,
      ...d.findings.filter((f) => f.id !== 'floor').map((f) => dataCheckLine(f))].filter(Boolean));
    questions.after(...[
      floorLine ? dataCheckLine(floorLine, 'analyze-data-floor') : null,
      // Whether Sources is open lives in analyzeState (dialog state only, never in p or a spec).
      refs.length ? el('details', { class: 'data-check-sources', id: 'analyze-data-sources', open: analyzeState.dataSourcesOpen ? '' : null, ontoggle: (e) => { analyzeState.dataSourcesOpen = e.target.open; } },
        el('summary', {}, 'Sources'), el('div', { class: 'help-body' }, referenceList(refs))) : null,
    ].filter(Boolean)); // (a null would be drawn as the text "null")
  }
  // `keep`: the panel already in the dialog, refilled in place (its questions keep focus).
  function dataCheckRows(table, kind, p, keep) {
    if (!(table.type === 'column' ? DATA_CHECK_COLUMN_KINDS : table.type === 'grouped' ? DATA_CHECK_GROUPED_KINDS : new Set()).has(kind)) return null;
    const panel = keep || el('section', { class: 'data-check', id: 'analyze-data-check', 'aria-label': 'Your data' });
    fillDataCheck(panel, table, kind, p);
    return panel;
  }
  // For the controls that change a choice without re-rendering the options.
  function refreshDataCheck() {
    const panel = $('#analyze-data-check');
    if (panel && analyzeState) fillDataCheck(panel, analyzeState.table, analyzeState.kind, analyzeState.params);
    updateCardWords();
  }
  // ---------- the word on each test card (StatAdvice.recommend) ----------
  const tierWord = (tier) => (tier === 'cannot' ? 'Cannot reach P < 0.05 here' : G.TIERS[tier]);
  // The card the dialog selected before the advice (the old ★ card, else the first); it is used
  // when the advice names no test.
  const HEAD_DEFAULT_KINDS = ['twoway', 'anova', 'unpaired-t', 'onesample-t'];
  const defaultKind = (tests) => (tests.find((t) => HEAD_DEFAULT_KINDS.includes(t.kind)) || tests[0]).kind;
  // The design StatAdvice.recommend reads: every test offered, all columns as independent groups (or
  // the cells), the rows complete in every column, and the selected test's comparison choices.
  function analyzeAdvice() {
    const { table, kind, params, tests } = analyzeState;
    const choice = kind ? comparisonChoice(kind, params) : {};
    // Multiple t tests: the card's line follows Compare.
    if (kind === 'multi-t' && params && (params.direction === 'rowsWithinCol' || params.direction === 'simpleBoth')) choice.mtDirection = params.direction;
    return tableAdvice(table, tests.map((t) => t.kind), choice);
  }
  // The same design for any caller (the dialog, a result sheet's “Analysis choices”): `kinds` the
  // tests the table offers, `c` the comparison choices of the selected or saved analysis.
  function tableAdvice(table, kinds, c) {
    if (table.type !== 'column' && table.type !== 'grouped') return { star: null, tiers: {} };
    const design = { tableType: table.type, kinds, profile: tableProfile(table),
      matchedRows: table.type === 'column' ? completeRowCount(rawColumnGroups(table)) : null };
    if (c.family) Object.assign(design, { family: c.family, pairs: c.pairs, control: c.control, method: c.method });
    if (c.mtDirection) design.mtDirection = c.mtDirection;
    return SA.recommend(design, answersFor(table));
  }
  // ---------- what a result sheet says about the choices (M5) ----------
  // The kinds whose sheets get report sentences and “Analysis choices”.
  const CHOICE_KINDS = new Set(['unpaired-t', 'mannwhitney', 'perm-t', 'paired-t', 'wilcoxon', 'perm-paired', 'anova', 'kruskal', 'perm-anova',
    'rm-anova', 'friedman', 'twoway', 'multi-t', 'srh']);
  const MATCHED_KINDS = new Set(['paired-t', 'wilcoxon', 'perm-paired', 'rm-anova', 'friedman']);
  // ANOVA-type analyses whose comparisons are run whatever the overall P value.
  const OVERALL_KINDS = new Set(['anova', 'rm-anova', 'kruskal', 'friedman', 'perm-anova', 'twoway']);
  // The comparison method a saved analysis used, its role context and the list it was offered in.
  function sheetMethod(table, spec, choice) {
    const kind = spec.kind;
    if (COMPARISON_FAMILIES[kind]) {
      if (!choice.method) return null;
      const equalSD = spec.equalSD !== false;
      const offered = comparisonMethods(kind, choice.family, kind === 'anova' ? { equalSD, keep: choice.method } : undefined);
      const context = SA.methodContext(kind, choice.family, { equalSD });
      // A lognormal one-way ANOVA: judged on the logarithms and worded as ratios, as in its dialog.
      const ln = kind === 'anova' && spec.lognormal === true;
      const published = SA.methodRoles(context, offered.includes(choice.method) ? offered : offered.concat(choice.method),
        kind === 'anova' ? (ln ? anovaProfile(table, { distribution: 'lognormal' }) : tableProfile(table)) : undefined, { kind });
      const roles = ln ? ratioRoles(published) : published;
      return { method: choice.method, name: methodLabel(kind, choice.method, !!PAIR_TESTS[kind] && choice.pairtest !== 'dunn'), role: roles[choice.method] || null };
    }
    if (kind === 'twoway') {
      const method = spec.phmethod || 'sidak', phdir = spec.phdir || 'colsWithinRow';
      const context = SA.methodContext('twoway', null, { largestFamily: SA.twoWayLargestFamily(table.cellsMatrix(), phdir), joined: TWO_WAY_BOTH.has(phdir) });
      return { method, name: METHOD_LABELS[method] || posthocName(method), role: SA.methodRoles(context, SA.TWO_WAY_METHODS)[method] || null };
    }
    if (kind === 'multi-t') {
      const method = spec.correction || 'holm-sidak';
      return { method, name: method === 'none' ? 'No correction' : METHOD_LABELS[method] || posthocName(method), role: SA.methodRoles('rows', ROW_CORRECTIONS)[method] || null };
    }
    return null;
  }
  // Adds to a result sheet (`node`, a card) the report sentences of StatAdvice.reportNotes after its
  // Report text, then the closed “Analysis choices” block. Everything is read from the table's
  // current values and answers and this analysis's spec and comparison count (`counted`); nothing
  // of it is saved, and no number, verdict or table of the sheet changes.
  function sheetChoices(table, spec, node, counted) {
    const kind = spec.kind, body = $('.result-body', node);
    if (!body || !CHOICE_KINDS.has(kind) || (table.type !== 'column' && table.type !== 'grouped')) return;
    if (kind === 'wilcoxon' && table.groups().length === 1 && !Array.isArray(spec.pair)) return; // one-sample
    const answers = answersFor(table), choice = specChoice(spec);
    const d = dataCheckFindings(table, kind, { pair: spec.pair, rmMethod: spec.rmMethod || 'rm' }, answers, spec);
    const notes = SA.reportNotes({ profile: d.profile, unit: d.unit }, spec, answers, counted ? { comparisons: counted.n, corrected: counted.corrected } : {});
    const tests = applicableTests(table), nameOf = (k) => (tests.find((t) => t.kind === k) || { name: k }).name;
    const advice = tableAdvice(table, tests.map((t) => t.kind), spec.kind === 'multi-t' && spec.direction ? Object.assign({}, choice, { mtDirection: spec.direction }) : choice);
    const tier = advice.tiers[kind];
    const m = sheetMethod(table, spec, choice);
    const gate = OVERALL_KINDS.has(kind) && counted && counted.n > 0 && !(m && m.method === 'lsd');
    // The report sentences, after the sheet's own Report text (or as its Report text when it has none).
    const labels = $$('.section-label', body).filter((l) => l.textContent === 'Report text');
    const report = labels.length ? labels[labels.length - 1].parentNode : null;
    const noteLine = notes.length ? el('div', { class: 'report-notes' }, ...notes.flatMap((n, i) => [i ? ' ' : null,
      el('span', { class: 'report-note', 'data-id': n.id, 'data-refs': n.refs.join(' ') }, n.text)]).filter((x) => x !== null)) : null;
    let anchor = report;
    if (noteLine && report) report.append(noteLine);
    else if (noteLine) { anchor = el('div', { class: 'report-text-added' }, el('div', { class: 'section-label' }, 'Report text'), noteLine); body.append(anchor); }
    // What was chosen and why.
    const word = (t) => (t.tier === 'cannot' ? 'Cannot reach P < 0.05 here' : G.TIERS[t.tier]);
    const testLine = tier ? [el('span', { class: 'choice-word', 'data-tier': tier.tier }, word(tier)), ': ' + tier.why]
      : [MATCHED_KINDS.has(kind) ? SA.CHOICE_TEXT.matchedNoWord : TWO_GROUP_TESTS.has(kind) && table.groups().length >= 3 ? SA.CHOICE_TEXT.pairNoWord : SA.CHOICE_TEXT.noWord];
    const lnAnova = kind === 'anova' && spec.lognormal === true;
    const testName = (lnAnova ? 'Lognormal one-way ANOVA' : nameOf(kind)) + (kind === 'anova' && spec.equalSD === false ? (lnAnova ? ' · Don’t assume equal geometric SDs (Welch’s ANOVA)' : ' · Don’t assume equal SDs (Welch’s ANOVA)') : '');
    // Each with its own word: the test MinaStat recommends must not read as merely "also acceptable".
    const also = Object.keys(advice.tiers).filter((k) => k !== kind && ['recommended', 'acceptable'].includes(advice.tiers[k].tier)).map((k) => `${nameOf(k)} (${word(advice.tiers[k])})`);
    const answerText = 'Outside evidence of normality: ' + EVIDENCE_OPTIONS.find(([v]) => v === answers.normalEvidence)[1]
      + ' · One value is: ' + UNIT_OPTIONS.find(([v]) => v === answers.unit)[1];
    const refs = [...new Set([].concat(tier ? tier.refs : [], m && m.role ? m.role.refs : [], gate ? SA.CHOICE_TEXT.noGateRefs : [],
      d.findings.flatMap((f) => f.refs || []), notes.flatMap((n) => n.refs)))].filter((id) => G.REFERENCES[id]);
    const line = (cls, label, ...rest) => el('p', { class: 'choice-line ' + cls }, el('b', {}, label), ' ', ...rest);
    const block = el('details', { class: 'analysis-choices' },
      el('summary', {}, 'Analysis choices'),
      el('div', { class: 'choices-body' },
        line('choice-facts', 'Your data:', d.facts),
        line('choice-answers', 'Your answers:', answerText),
        el('p', { class: 'choice-line choice-test', 'data-kind': kind, 'data-tier': tier ? tier.tier : '' }, el('b', {}, 'Test: '), testName + ' — ', ...testLine),
        m ? el('p', { class: 'choice-line choice-method', 'data-method': m.method, 'data-tier': m.role ? m.role.tier : '' }, el('b', {}, 'Comparison method: '), m.name,
          ...(m.role ? [' — ', el('span', { class: 'choice-word', 'data-tier': m.role.tier }, word(m.role)), ': ' + m.role.why] : [])) : null,
        line('choice-also', 'Other suitable tests:', also.length ? also.join(', ') : 'none'),
        gate ? el('p', { class: 'choice-line choice-gate' }, SA.CHOICE_TEXT.noGate) : null,
        ...d.findings.map((f) => el('div', { class: 'choice-finding', 'data-id': f.id, 'data-level': f.level },
          el('span', { class: 'finding-icon' }, DATA_CHECK_ICONS[f.level] || ''), el('span', { class: 'finding-text' }, f.lead ? el('b', {}, f.lead) : null, f.text))),
        refs.length ? el('div', { class: 'choices-sources' }, el('b', {}, 'Sources'), referenceList(refs)) : null));
    if (anchor) anchor.after(block); else body.append(block);
  }
  const preferredKind = (advice) => advice.star || defaultKind(analyzeState.tests);
  function updateCardWords() {
    const grid = $('#analyze-body .test-grid');
    if (!grid || !analyzeState) return;
    const advice = analyzeAdvice();
    $$('.test-opt', grid).forEach((card) => {
      // The reason is the word's instant tip; the panel names it for the selected test (fillDataCheck).
      const t = advice.tiers[card.dataset.kind], old = $('.t-tier', card);
      if (old) old.remove();
      if (t) $('.t-tags', card).append(el('span', { class: 't-tier', 'data-tier': t.tier, 'data-ui-tip': t.why }, tierWord(t.tier)));
    });
  }
  // Select a test as a card click does: options chosen for another test are dropped (the two columns
  // chosen for a two-group test stay).
  function selectTest(kind) {
    analyzeState.kind = kind;
    analyzeState.params = analyzeState.params.pair ? { pair: analyzeState.params.pair } : {};
    $$('#analyze-body .test-opt').forEach((c) => c.classList.toggle('selected', c.dataset.kind === kind));
    renderAnalyzeOpts();
  }
  // An answer: remembered for the table this session; until the user picks a card (kindPicked,
  // dialog state only) the selection follows the advice, otherwise the selected test never changes.
  // The answered select keeps its node (so its focus) and, by scrolling the dialog body by what the
  // lines above it gained or lost, its place on screen.
  function setDataAnswer(key, value, select) {
    const table = analyzeState.table, top = select ? select.getBoundingClientRect().top : null;
    writeTableAnswer(table, key, value);
    const target = analyzeState.kindPicked ? analyzeState.kind : preferredKind(analyzeAdvice());
    if (target !== analyzeState.kind) selectTest(target); else refreshDataCheck();
    if (select && select.isConnected) {
      const body = select.closest('.modal-body');
      if (body) body.scrollTop += select.getBoundingClientRect().top - top;
    }
  }
  // The grouped table with every cell labelled and tinted by subject, so the chosen
  // repeated factor can be checked against the table before running.
  function subjectPreview(table, matching) {
    const sg = table.subcolumnGrid(), grid = sg.grid, a = grid.length, b = sg.colNames.length;
    const layout = matching ? MX.subjectLayout(grid, matching, sg.rowNames, sg.colNames) : null;
    const total = layout ? layout.subjects.length : 0;
    const hue = (k) => Math.round(360 * k / Math.max(1, total));
    const SHOWN = 8, tbl = el('table', { class: 'subject-table' });
    tbl.append(el('tr', {}, el('th', {}), ...sg.colNames.map((g) => el('th', { colspan: sg.nsub }, g))));
    tbl.append(el('tr', {}, el('th', {}), ...sg.colNames.flatMap(() => Array.from({ length: sg.nsub }, (_, s) => el('th', { class: 'sub' }, String(s + 1))))));
    let values = 0;
    grid.forEach((row) => row.forEach((cell) => cell.forEach((v) => { if (v != null) values++; })));
    for (let i = 0; i < Math.min(a, SHOWN); i++) {
      const tr = el('tr', {}, el('th', { class: 'rt' }, sg.rowNames[i]));
      for (let j = 0; j < b; j++) for (let s = 0; s < sg.nsub; s++) {
        const v = grid[i][j][s], k = layout ? layout.indexOf(i, j, s) : -1;
        const td = el('td', { class: v == null ? (k >= 0 ? 'miss' : 'empty') : k >= 0 ? 'subject' : 'plain' });
        if (k >= 0) { td.dataset.subject = k + 1; td.append(el('span', { class: 'sid' }, 'S' + (k + 1))); }
        if (k >= 0 && v != null) { td.style.background = `hsl(${hue(k)} 70% 88%)`; td.style.color = `hsl(${hue(k)} 55% 28%)`; }
        td.append(v == null ? (k >= 0 ? 'missing' : '') : num(v));
        tr.append(td);
      }
      tbl.append(tr);
    }
    let line;
    if (!layout) line = `${plural(values, 'value')}, each from a different subject.`;
    else {
      const what = matching === 'rows' ? plural(a, 'row') : matching === 'cols' ? plural(b, 'column group') : `${a} × ${b} cells`;
      line = `${plural(total, 'subject')}, each measured in ${what}.`;
      const inc = layout.incomplete.map((u) => 'S' + (u.index + 1));
      if (inc.length) line += ' ' + (inc.length > 4 ? inc.slice(0, 4).join(', ') + ` and ${inc.length - 4} more` : inc.join(' and ')) + (inc.length === 1 ? ' has' : ' have') + ' a missing value.';
    }
    return el('div', { class: 'subject-preview', id: 'analyze-subjects' },
      el('div', { class: 'subject-head' }, el('span', { class: 'subject-title' }, 'How your table will be read'),
        el('span', { class: 'subject-key' }, layout ? 'Same colour and label = same subject' : 'No subjects are linked')),
      el('div', { class: 'subject-scroll' }, tbl),
      a > SHOWN ? el('div', { class: 'subject-key' }, `First ${SHOWN} of ${a} rows shown; the rest follow the same rule.`) : null,
      el('div', { class: 'subject-summary', id: 'analyze-subjects-summary' }, el('b', {}, line), ' ', subjectRuleText(matching, sg.colNames)));
  }
  function tailName(alternative) { return alternative === 'two-sided' ? 'two-tailed' : 'one-tailed, ' + alternative; }
  function hypothesisText(table, kind, alternative, mu0, pair, lognormal) {
    const op = alternative === 'greater' ? '>' : alternative === 'less' ? '<' : '≠';
    if (kind === 'pearson' || kind === 'spearman') return `${kind === 'pearson' ? 'r' : 'ρ'} ${op} 0`;
    if (kind === 'regression') return `slope ${op} 0`;
    const gs = table.groups();
    if (kind === 'onesample-t') return `mean of ${gs[0].name} ${op} ${mu0 === undefined ? 'hypothetical mean' : num(mu0)}`;
    if (kind === 'wilcoxon' && gs.length === 1) return `median of ${gs[0].name} ${op} ${mu0 === undefined ? 'hypothetical median' : num(mu0)}`;
    // The two columns tested, named in the order compared (first vs second).
    const [i, j] = testedPair(pair, gs.length) || [0, 1];
    const a = gs[i] || { name: 'first group' }, b = gs[j] || { name: 'second group' };
    if (kind === 'paired-t' || kind === 'wilcoxon' || kind === 'perm-paired') return `${kind === 'wilcoxon' ? 'median' : 'mean'} paired difference (${a.name} − ${b.name}) ${op} 0`;
    if (kind === 'mannwhitney') return alternative === 'two-sided'
      ? `${a.name} and ${b.name} differ in distribution`
      : `${a.name} values tend to be ${alternative === 'greater' ? 'greater' : 'less'} than ${b.name} values`;
    if (lognormal && kind === 'unpaired-t') return `geometric mean of ${a.name} ${op} geometric mean of ${b.name}`;
    return `mean of ${a.name} ${op} mean of ${b.name}`;
  }
  function pText(p) { const ps = fmtP(p); return /^[<>]/.test(ps) ? 'p ' + ps : 'p = ' + ps; }
  function hypothesisVerdict(table, spec, alternative, p, sigText, nsText) {
    if (alternative === 'two-sided') return verdict(p, sigText, nsText);
    const h = hypothesisText(table, spec.kind, alternative, spec.mu0 === undefined ? 0 : spec.mu0, spec.pair, spec.lognormal === true);
    return verdict(p, `Significant evidence for the selected hypothesis: ${h}.`, `No significant evidence for the selected hypothesis: ${h}.`);
  }
  function applicableTests(table) {
    if (table.type === 'survival') {
      return [{ kind: 'survival', name: 'Kaplan-Meier + log-rank', desc: 'Survival curves and group comparison', tag: 'Survival' }];
    }
    if (table.type === 'xy') {
      return [
        { kind: 'regression', name: 'Linear regression', desc: 'Fit Y = slope·X + intercept with 95% bands', tag: 'XY' },
        { kind: 'pearson', name: 'Pearson correlation', desc: 'Linear association (r)', tag: 'XY' },
        { kind: 'spearman', name: 'Spearman correlation', desc: 'Monotonic association (ρ), rank-based', tag: 'XY' },
        { kind: 'descriptive', name: 'Descriptive statistics', desc: 'Summary of each column', tag: 'Summary' },
      ];
    }
    if (table.type === 'grouped') {
      return [
        { kind: 'twoway', name: 'Two-way ANOVA', desc: 'Two factors + interaction + multiple comparisons; ordinary or repeated measures', tag: 'Parametric' },
        { kind: 'multi-t', name: 'Multiple t tests', desc: 'One test per row or column group between two groups you choose; t test, paired or rank-based', tag: 'One per comparison' },
        { kind: 'srh', name: 'Scheirer-Ray-Hare', desc: 'Nonparametric two-way (rank-based)', tag: 'Rank-based' },
        { kind: 'normality', name: 'Normality and lognormality tests', desc: 'Shapiro-Wilk, D’Agostino, A-D; normal or lognormal', tag: 'Diagnostics' },
        { kind: 'grubbs', name: "Grubbs' outlier test", desc: 'Detect extreme values', tag: 'Diagnostics' },
        { kind: 'descriptive', name: 'Descriptive statistics', desc: 'Mean, SD, SEM, median, CI…', tag: 'Summary' },
      ];
    }
    const ng = table.groups().length;
    const list = [];
    if (ng >= 3) {
      list.push({ kind: 'anova', name: 'One-way ANOVA', desc: 'Compare 3+ means + post-hoc', tag: 'Parametric' });
      list.push({ kind: 'kruskal', name: 'Kruskal-Wallis', desc: 'Non-parametric 3+ groups + Dunn’s', tag: 'Rank-based' });
      list.push({ kind: 'rm-anova', name: 'Repeated-measures ANOVA', desc: 'Rows are matched subjects; Geisser-Greenhouse; mixed-effects model if values are missing', tag: 'Paired' });
      list.push({ kind: 'friedman', name: 'Friedman test', desc: 'Non-parametric matched rows + Dunn’s', tag: 'Paired' });
      // One planned comparison between two columns you choose; every column stays on the graph.
      list.push({ kind: 'unpaired-t', name: 'Unpaired t test', desc: 'Two columns you choose; Student’s or Welch’s; normal or lognormal', tag: 'Parametric' });
      list.push({ kind: 'mannwhitney', name: 'Mann-Whitney U', desc: 'Non-parametric, two columns you choose; ratio for lognormal data', tag: 'Rank-based' });
      list.push({ kind: 'paired-t', name: 'Paired t test', desc: 'Two matched columns you choose', tag: 'Paired' });
      list.push({ kind: 'wilcoxon', name: 'Wilcoxon matched-pairs', desc: 'Non-parametric paired, two columns you choose', tag: 'Paired' });
      // Permutation tests: P from rearranging the values, so normality is not assumed.
      list.push({ kind: 'perm-anova', name: 'Permutation ANOVA', desc: 'Welch’s F by permutation + permutation comparisons; no normality assumption', tag: 'Permutation' });
      list.push({ kind: 'perm-t', name: 'Permutation t test', desc: 'Welch’s t by permutation, two columns you choose', tag: 'Permutation' });
      list.push({ kind: 'perm-paired', name: 'Paired permutation test', desc: 'Two matched columns you choose; sign-flip', tag: 'Permutation' });
    }
    if (ng === 2) {
      list.push({ kind: 'unpaired-t', name: 'Unpaired t test', desc: "Student's or Welch's; normal or lognormal", tag: 'Parametric' });
      list.push({ kind: 'mannwhitney', name: 'Mann-Whitney U', desc: 'Non-parametric two groups; ratio for lognormal data', tag: 'Rank-based' });
      list.push({ kind: 'paired-t', name: 'Paired t test', desc: 'If columns are matched', tag: 'Paired' });
      list.push({ kind: 'wilcoxon', name: 'Wilcoxon matched-pairs', desc: 'Non-parametric paired', tag: 'Paired' });
      list.push({ kind: 'perm-t', name: 'Permutation t test', desc: 'Welch’s t by permutation; no normality assumption', tag: 'Permutation' });
      list.push({ kind: 'perm-paired', name: 'Paired permutation test', desc: 'Matched columns, sign-flip; no normality assumption', tag: 'Permutation' });
    }
    if (ng === 1) {
      list.push({ kind: 'onesample-t', name: 'One-sample t test', desc: 'Compare mean to a value', tag: 'Parametric' });
      list.push({ kind: 'wilcoxon', name: 'Wilcoxon signed-rank', desc: 'Non-parametric one sample', tag: 'Rank-based' });
    }
    if (ng >= 2) list.push({ kind: 'variance', name: 'Variance test', desc: 'Brown–Forsythe (median-centered Levene)', tag: 'Diagnostics' });
    list.push({ kind: 'normality', name: 'Normality and lognormality tests', desc: 'Shapiro-Wilk, D’Agostino, A-D; normal or lognormal', tag: 'Diagnostics' });
    list.push({ kind: 'grubbs', name: "Grubbs' outlier test", desc: 'Detect extreme values', tag: 'Diagnostics' });
    list.push({ kind: 'descriptive', name: 'Descriptive statistics', desc: 'Mean, SD, SEM, median, CI…', tag: 'Summary' });
    return list;
  }

  // `onGraph`: the graph Analyze was started from. The analysis is then shown on that graph
  // (runAnalysis) instead of on a new graph of its own.
  function openAnalyze(table, preselect, onGraph) {
    if (!table.hasData()) { toast('Enter or paste some data first'); return; }
    const tests = applicableTests(table);
    // kindPicked: a card was clicked or the caller named the test, so the advice never changes it
    // (dialog state only).
    analyzeState = { table, kind: preselect || null, kindPicked: !!preselect, tests, params: {}, graphId: onGraph && onGraph.tableId === table.id ? onGraph.id : null };
    const body = $('#analyze-body'); body.innerHTML = '';
    // Without a test named, the one the advice recommends (plan Q2), else the card selected before it.
    if (!analyzeState.kind && tests.length) analyzeState.kind = preferredKind(analyzeAdvice());
    // Column and Grouped tables: each card has a line for the reason of its word (updateCardWords).
    const words = table.type === 'column' || table.type === 'grouped';
    const grid = el('div', { class: 'test-grid' });
    tests.forEach((t) => {
      const card = el('div', {
        class: 'test-opt' + (analyzeState.kind === t.kind ? ' selected' : ''), 'data-kind': t.kind,
        // Options reset with the test, except the two columns chosen for a two-group test.
        onclick: () => { analyzeState.kindPicked = true; selectTest(t.kind); },
      },
        el('div', { class: 't-name' }, t.name),
        el('div', { class: 't-desc' }, t.desc),
        el('div', { class: 't-tags' }, el('span', { class: 't-tag' }, t.tag)));
      grid.append(card);
    });
    // Log transform makes a new table rather than a result: a card of its own kind, so the lists of analyses leave it out.
    if (!LT.refusal(table)) grid.append(el('div', { class: 'transform-opt', 'data-kind': 'log-transform', role: 'button', tabindex: '0',
      title: 'Make a new table holding the logarithm of each value, under this table. This table is not changed.',
      onclick: () => { hideModal('modal-analyze'); openLogTransform(table); },
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); hideModal('modal-analyze'); openLogTransform(table); } } },
    el('div', { class: 't-name' }, 'Log transform'), el('div', { class: 't-desc' }, 'New table of the logarithms, under this table'),
    el('div', { class: 't-tags' }, el('span', { class: 't-tag' }, 'Transform'))));
    body.append(grid);
    // Rows of a combined table are matched only within each table it came from.
    // From Grouped tables, a replicate column stays one subject across the lined-up rows (addGroups) or groups (addRows).
    const combinedArr = table.combinedFrom && table.combinedFrom.arrangement, byRows = combinedArr === 'addRows';
    if (table.combinedFrom) body.append(el('div', { class: 'note', id: 'analyze-combined-note' }, 'This table combines ' + table.combinedFrom.sources.length +
      (combinedArr === 'addGroups' || byRows ? ' tables. Each subject keeps its replicate column, so repeated measures across the ' + (byRows ? 'groups' : 'rows') +
        ' are valid. Replicate columns of different ' + (byRows ? 'rows' : 'groups') + ' are matched only within the table they came from.'
        : ' tables. Rows are not matched between them, so paired and repeated-measures tests are valid only between groups that came from the same table.')));
    if (analyzeState.graphId) body.append(el('div', { class: 'note', id: 'analyze-graph-note' }, 'The statistics will be shown on the graph ', el('b', {}, onGraph.name),
      ', which keeps its look; no new graph is made. A test of two columns is added to the tests of two columns the graph already shows. Any other analysis takes the place of what it shows.'));
    body.append(el('div', { id: 'analyze-opts', class: 'analyze-opts' }));
    renderAnalyzeOpts();
    $('#toast').hidden = true; // a message about the analysis before this one would lie over the dialog's buttons
    showModal('modal-analyze');
  }

  // Normal or lognormal (Prism 10.5's distribution assumption) for the unpaired t test, the
  // Mann-Whitney test and One-way ANOVA (project version 29), with what the choice does and, for
  // lognormal, any value it cannot take.
  function distributionRows(p, kind, tested) {
    if (p.distribution !== 'lognormal') p.distribution = 'normal';
    const t = kind === 'unpaired-t', anova = kind === 'anova';
    const row = el('div', { class: 'opt-row' }, el('label', { for: 'analyze-distribution' }, 'Distribution'),
      el('select', { id: 'analyze-distribution', class: 'inp', style: 'flex:1;min-width:0', onchange: (e) => { p.distribution = e.target.value; renderAnalyzeOpts(); } },
        el('option', { value: 'normal', selected: p.distribution === 'normal' }, t || anova ? 'Normal — compare means' : 'Not assumed — compare ranks'),
        el('option', { value: 'lognormal', selected: p.distribution === 'lognormal' }, t ? 'Lognormal — compare geometric means (t test on the logarithms)' : anova ? 'Lognormal — compare geometric means (ANOVA on the logarithms)' : 'Lognormal — compare ranks, and report the ratio between the groups')));
    if (p.distribution !== 'lognormal') return [row];
    const bad = nonPositiveText(tested);
    return [row, bad
      ? el('div', { class: 'note', id: 'analyze-lognormal-note', role: 'status', style: 'color:var(--warn)' }, '⚠ ' + bad + '. A lognormal distribution has only positive values, so this '
        + (t ? 'test cannot run on these data. Choose Normal, or the Mann-Whitney test.' : anova ? 'test cannot run on these data. Choose Normal, or the Kruskal-Wallis test.' : 'option cannot be used on these data. Choose “Not assumed”.'))
      : el('div', { class: 'note', id: 'analyze-lognormal-note' }, anova
        ? 'Runs the ANOVA and the comparisons on the logarithms of the values. The result gives each group’s geometric mean with its 95% CI, and each comparison as the ratio of the two geometric means. Suits values that vary by multiplying, such as concentrations, EC50s and cell counts. The graph shows the values on a log axis with their geometric means.'
        : t
        ? 'Runs the t test on the logarithms of the values and reports the geometric means and their ratio, with its 95% CI. Suits values that vary by multiplying, such as concentrations, EC50s and cell counts. The graph shows the values on a log axis with their geometric means.'
        : 'The P value is the same as without this option: taking logarithms keeps the order of the values, and the test uses only their order. The result adds the ratio between the two groups, the Hodges–Lehmann estimate (the median of the ratios between a value of one group and a value of the other), with its 95% CI. The graph shows the values on a log axis with their geometric means.')];
  }
  function renderAnalyzeOpts() {
    const box = $('#analyze-opts');
    // The "Your data" panel node stays across re-renders, so an answer being given keeps its focus.
    const keep = $('#analyze-data-check', box);
    Array.from(box.childNodes).forEach((c) => { if (c !== keep) c.remove(); });
    const kind = analyzeState.kind, table = analyzeState.table, p = analyzeState.params;
    // "Your data" first, above every option (StatAdvice; nothing in it is saved).
    const dataCheck = dataCheckRows(table, kind, p, keep);
    if (!dataCheck && keep) keep.remove();
    else if (dataCheck && dataCheck !== keep) box.prepend(dataCheck);
    const sel = (label, key, options, def) => {
      p[key] = p[key] || def;
      return el('div', { class: 'opt-row' }, el('label', {}, label),
        el('select', { class: 'inp', onchange: (e) => { p[key] = e.target.value; } },
          ...options.map((o) => el('option', { value: o.v, selected: p[key] === o.v }, o.t))));
    };
    // A two-group test on a table with more columns: which two it compares. The other
    // columns stay on the graph, untested.
    const allGroups = table.groups();
    const pickPair = TWO_GROUP_TESTS.has(kind) && allGroups.length >= 3;
    if (pickPair) {
      p.pair = testedPair(p.pair, allGroups.length) || [0, 1];
      const pick = (k) => {
        const s = el('select', { class: 'inp', id: 'analyze-pair-' + (k ? 'b' : 'a'), 'aria-label': (k ? 'Second' : 'First') + ' column to compare' },
          ...allGroups.map((g, gi) => el('option', { value: gi, selected: p.pair[k] === gi }, g.name)));
        // Choosing the column already on the other side swaps the two.
        s.addEventListener('change', () => {
          const v = +s.value, pr = p.pair.slice();
          if (v === pr[1 - k]) pr[1 - k] = pr[k];
          pr[k] = v; p.pair = pr; renderAnalyzeOpts();
        });
        return s;
      };
      box.append(el('div', { class: 'opt-row' }, el('label', { for: 'analyze-pair-a' }, 'Compare'),
        el('div', { class: 'pair-pick' }, pick(0), el('span', { class: 'mt-vs' }, 'vs'), pick(1))));
      const omnibus = { 'unpaired-t': 'One-way ANOVA', mannwhitney: 'Kruskal-Wallis', 'paired-t': 'Repeated-measures ANOVA', wilcoxon: 'the Friedman test', 'perm-t': 'the Permutation ANOVA', 'perm-paired': 'Repeated-measures ANOVA or the Friedman test' }[kind];
      const [a, b] = p.pair.map((i) => allGroups[i].name);
      box.append(el('div', { class: 'note', id: 'analyze-pair-note' },
        `Only ${a} and ${b} are tested; the other columns stay on the graph without a comparison. `
        + (kind === 'paired-t' || kind === 'wilcoxon' || kind === 'perm-paired' ? 'Values are paired by row; a row missing either value is left out. ' : '')
        + `This suits one comparison planned before looking at the data. To compare several pairs, run ${omnibus} with “${FAMILY_LABELS.custom}” instead: it corrects for making several comparisons.`));
    }
    if (PERM_KINDS.has(kind)) box.append(el('div', { class: 'note', id: 'analyze-perm-note' },
      (kind === 'perm-paired' ? 'The P value comes from flipping the sign of each pair’s difference in every possible way'
        : 'The P value comes from dividing the values among the groups in every possible way, with Welch’s ' + (kind === 'perm-anova' ? 'F' : 't') + ' as the measure')
      + ', not from a t or F table, so normality is not assumed. It is exact up to ' + T.PERM_EXACT_MAX.toLocaleString('en-US') + ' rearrangements; beyond that it is estimated from '
      + T.PERM_RESAMPLES.toLocaleString('en-US') + ' random ones with a fixed seed, so the same data always give the same P.'));
    if (LOGNORMAL_KINDS.has(kind)) box.append(...distributionRows(p, kind, pickPair ? p.pair.map((i) => allGroups[i]) : allGroups));
    if (kind === 'unpaired-t') {
      const ln = p.distribution === 'lognormal', tested = pickPair ? p.pair.map((i) => allGroups[i]) : allGroups;
      const picker = sel('Unpaired t test', 'welch', ln
        ? [{ v: 'welch', t: 'Lognormal Welch’s (recommended — no equal geometric SD assumption)' }, { v: 'student', t: 'Lognormal t test (assumes equal geometric SDs)' }]
        : [{ v: 'welch', t: 'Welch’s (recommended — no equal-variance assumption)' }, { v: 'student', t: 'Student’s (pooled — assumes equal variances)' }], 'welch');
      const select = $('select', picker);
      select.id = 'unpaired-variance';
      $('label', picker).htmlFor = select.id;
      // Lognormal: the spread check runs on the logarithms (equal geometric SDs), and not at all on a zero or negative value.
      const logs = ln ? logGroups(tested) : null;
      const assessment = ln ? (logs ? varianceAssessment(logs, { selected: p.welch, lognormal: true }) : null) : varianceAssessment(tested, { selected: p.welch });
      if (assessment) select.addEventListener('change', () => updateVarianceChoice(assessment, p.welch));
      box.append(picker);
      if (assessment) box.append(assessment);
    }
    if (kind === 'variance') box.append(varianceAssessment(table.groups()));
    if (kind === 'onesample-t' || (kind === 'wilcoxon' && table.groups().length === 1)) {
      p.mu0 = p.mu0 || '0';
      box.append(el('div', { class: 'opt-row' }, el('label', {}, kind === 'wilcoxon' ? 'Hypothetical median (H₀)' : 'Hypothetical mean (H₀)'),
        el('input', { class: 'inp', type: 'number', value: p.mu0, oninput: (e) => { p.mu0 = e.target.value; } })));
    }
    if (DIRECTIONAL_TESTS.has(kind)) {
      p.alternative = p.alternative || 'two-sided';
      box.append(el('div', { class: 'opt-row' }, el('label', { for: 'analyze-alternative' }, 'Alternative hypothesis'),
        el('select', { id: 'analyze-alternative', class: 'inp', style: 'flex:1;min-width:0', onchange: (e) => { p.alternative = e.target.value; } },
          ...['two-sided', 'greater', 'less'].map((v) => el('option', { value: v, selected: p.alternative === v },
            `${v === 'two-sided' ? 'Two-tailed' : 'One-tailed'} — ${hypothesisText(table, kind, v, undefined, pickPair ? p.pair : undefined, p.distribution === 'lognormal')}`)))));
      box.append(el('div', { class: 'note' }, 'Choose a one-tailed direction only for a hypothesis specified before examining the data. The opposite direction will not count as significant.'));
    }
    const pairPicker = (gnames) => {
      if (!p.pairs) p.pairs = [];
      const wrap = el('div', { style: 'display:flex;flex-direction:column;gap:3px;margin:6px 0 2px;max-height:150px;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:8px' });
      for (let i = 0; i < gnames.length; i++) for (let j = i + 1; j < gnames.length; j++) {
        const has = () => p.pairs.some((pr) => pr[0] === i && pr[1] === j);
        const cb = el('input', { type: 'checkbox' }); if (has()) cb.checked = true;
        cb.addEventListener('change', () => { if (cb.checked) { if (!has()) p.pairs.push([i, j]); } else { p.pairs = p.pairs.filter((pr) => !(pr[0] === i && pr[1] === j)); } refreshDataCheck(); });
        wrap.append(el('label', { class: 'ctrl-row' }, cb, gnames[i] + '  vs  ' + gnames[j]));
      }
      return wrap;
    };
    if (kind === 'rm-anova') {
      const raw = rawColumnGroups(table), counts = matchedRowCounts(raw);
      box.append(...rmMethodRows(p, counts, 'row'));
      const probe = T.rmANOVA(raw, null);
      const mixed = p.rmMethod === 'mixed' || (p.rmMethod === 'auto' && counts.incomplete > 0);
      box.append(...sphericityRows(p, [{ name: 'The column factor', d: raw.length - 1, epsilon: probe.error ? undefined : probe.epsilon, main: true }], mixed));
      box.append(el('div', { class: 'note' }, 'Each row is one subject (or matched set) measured in every column.'));
    }
    if (kind === 'friedman') box.append(el('div', { class: 'note' }, 'Each row is one subject (or matched set) measured in every column. Values are ranked within each row; rows with a missing value are left out.'));
    if (COMPARISON_FAMILIES[kind]) {
      // Two steps, as in the comparison itself: which means to compare, then how to
      // account for making several comparisons.
      const gnames = table.groups().map((g) => g.name);
      // Welch's ANOVA offers no linear trend: a trend chosen before falls back to every pair.
      const families = familiesFor(kind, p);
      if (!families.includes(p.family)) p.family = 'all';
      // Kruskal-Wallis and Friedman: Dunn's test or a two-group rank test for each pair (project version 24).
      const pairTests = PAIR_TESTS[kind];
      if (pairTests && !pairTests.some(([v]) => v === p.pairtest)) p.pairtest = 'dunn';
      const perPair = !!pairTests && p.pairtest !== 'dunn';
      if (pairTests && p.family !== 'none') {
        box.append(el('div', { class: 'opt-row' }, el('label', { for: 'analyze-pairtest' }, 'Comparison test'),
          el('select', { id: 'analyze-pairtest', class: 'inp', style: 'flex:1;min-width:0', onchange: (e) => { p.pairtest = e.target.value; renderAnalyzeOpts(); } },
            ...pairTests.map(([v, t]) => el('option', { value: v, selected: p.pairtest === v }, t)))));
      }
      // One-way ANOVA: whether to assume equal SDs, directly above the comparisons it decides. The
      // default stays the ordinary ANOVA whatever the role line says (labels and notes only).
      if (kind === 'anova') {
        const sdRoles = SA.sdChoiceRoles(anovaProfile(table, p)), sdChoice = welchChosen(kind, p) ? 'welch' : 'equal';
        box.append(el('div', { class: 'opt-row' }, el('label', { for: 'analyze-equal-sd' }, 'Standard deviations'),
          el('select', { id: 'analyze-equal-sd', class: 'inp', onchange: (e) => { p.equalSD = e.target.value !== 'welch'; renderAnalyzeOpts(); } },
            ...(lognormalAnova(kind, p) ? SD_CHOICES_LOG : SD_CHOICES).map(([v, t]) => el('option', { value: v, selected: sdChoice === v }, roleLabel(t, sdRoles, v))))));
        const sdRole = methodRoleNote(sdRoles, sdChoice, 'analyze-equal-sd-role');
        if (sdRole) box.append(sdRole);
      }
      box.append(el('div', { class: 'opt-row' }, el('label', { for: 'analyze-family' }, pairTests ? (perPair ? 'Comparisons' : 'Dunn comparisons') : kind === 'perm-anova' ? 'Permutation comparisons' : 'Comparisons'),
        el('select', { id: 'analyze-family', class: 'inp', onchange: (e) => { p.family = e.target.value; p.method = null; renderAnalyzeOpts(); } },
          ...families.map((v) => el('option', { value: v, selected: p.family === v }, FAMILY_LABELS[v])))));
      // A method the list for the SD choice does not hold falls back to the list's first.
      const methods = comparisonMethods(kind, p.family, methodOpts(kind, p));
      if (methods.length) {
        if (!methods.includes(p.method)) p.method = methods[0];
        const context = SA.methodContext(kind, p.family, { equalSD: !welchChosen(kind, p) });
        // One-way ANOVA: roles adjusted to the groups' sizes and spreads (T3.4); labels and notes only.
        const published = SA.methodRoles(context, methods, kind === 'anova' ? anovaProfile(table, p) : undefined, { kind });
        const roles = lognormalAnova(kind, p) ? ratioRoles(published) : published;
        box.append(el('div', { class: 'opt-row' }, el('label', { for: 'analyze-method' }, p.family === 'custom' ? 'Correction' : 'Method'),
          el('select', { id: 'analyze-method', class: 'inp', onchange: (e) => { p.method = e.target.value; renderAnalyzeOpts(); } },
            ...methods.map((v) => el('option', { value: v, selected: p.method === v }, roleLabel(methodLabel(kind, v, perPair), roles, v))))));
        const role = methodRoleNote(roles, p.method, 'analyze-method-role');
        if (role) box.append(...[role, methodRelatedNote(p.method, 'analyze-method-related')].filter(Boolean));
        const hint = pairTests && !perPair && p.method === 'bonferroni' ? DUNN_BONFERRONI_HINT : METHOD_HINTS[p.method];
        if (hint) box.append(el('div', { class: 'note', id: 'analyze-method-hint' }, hint));
        const ciText = kind === 'anova' || kind === 'rm-anova' ? noIntervalText(p.method, methods) : null;
        if (ciText) box.append(el('div', { class: 'note', id: 'analyze-method-ci-note' }, ciText));
        const guide = methodGuide(roles, methods, (v) => methodLabel(kind, v, perPair), 'analyze-method-guide', p);
        if (guide) box.append(guide);
      }
      if (p.family === 'control') {
        p.control = p.control != null ? p.control : 0;
        box.append(el('div', { class: 'opt-row' }, el('label', { for: 'analyze-control' }, 'Control group'),
          el('select', { id: 'analyze-control', class: 'inp', onchange: (e) => { p.control = +e.target.value; refreshDataCheck(); } }, ...gnames.map((nm, i) => el('option', { value: i, selected: +p.control === i }, nm)))));
      }
      if (p.family === 'custom') box.append(el('div', { class: 'opt-row', style: 'align-items:flex-start' }, el('label', {}, 'Select pairs'), pairPicker(gnames)));
      if (p.family === 'trend') box.append(el('div', { class: 'note' }, 'Tests whether the means rise or fall steadily from the first column to the last. Column order matters: arrange the columns in their natural order (dose, time).'));
    }
    if (kind === 'multi-t') {
      const sg = table.subcolumnGrid(), groups = sg.colNames;
      if (!ROW_TEST_LABELS[p.test]) p.test = 'welch';
      if (!ROW_CORRECTIONS.includes(p.correction)) p.correction = 'holm-sidak';
      // Compare (project version 27): column groups within each row (as before), rows within each column
      // group, or both. Comparing rows needs two rows with data. The options' words follow the choice.
      const fewRows = sg.rowIndex.length < 2;
      if (!MT_DIRECTIONS.includes(p.direction) || (fewRows && p.direction !== 'colsWithinRow')) p.direction = 'colsWithinRow';
      const dir = p.direction, mtUnit = MT_UNIT[dir];
      box.append(el('div', { class: 'opt-row' }, el('label', { for: 'analyze-mt-test' }, 'Test for each ' + mtUnit),
        el('select', { id: 'analyze-mt-test', class: 'inp', style: 'flex:1;min-width:0', onchange: (e) => { p.test = e.target.value; renderAnalyzeOpts(); } },
          ...Object.keys(ROW_TEST_LABELS).map((v) => el('option', { value: v, selected: p.test === v }, ROW_TEST_LABELS[v].replace('within each row', 'within each ' + mtUnit))))));
      if (p.test === 'paired' || p.test === 'wilcoxon' || p.test === 'perm-paired') box.append(el('div', { class: 'note', id: 'analyze-mt-paired-note' }, MT_PAIRED_NOTE[dir]));
      box.append(el('div', { class: 'opt-row' }, el('label', { for: 'analyze-mt-correction' }, 'Multiple comparisons'),
        el('select', { id: 'analyze-mt-correction', class: 'inp', style: 'flex:1;min-width:0', onchange: (e) => { p.correction = e.target.value; renderAnalyzeOpts(); } },
          ...ROW_CORRECTIONS.map((v) => el('option', { value: v, selected: p.correction === v }, rowCorrectionLabel(v))))));
      const rowRole = methodRoleNote(rowRoles(), p.correction, 'analyze-mt-correction-role');
      if (rowRole) box.append(...[rowRole, methodRelatedNote(p.correction, 'analyze-mt-correction-related')].filter(Boolean));
      if (METHOD_HINTS[p.correction]) box.append(el('div', { class: 'note', id: 'analyze-mt-correction-hint' }, METHOD_HINTS[p.correction]));
      const rowGuide = methodGuide(rowRoles(), ROW_CORRECTIONS, rowCorrectionName, 'analyze-mt-correction-guide', p);
      if (rowGuide) box.append(rowGuide);
      // Compare sits right above the list it shapes, in Two-way ANOVA's order; each option names an example from the table.
      const rowEg = sg.rowNames.length && groups.length >= 2 ? ` (e.g. ${sg.rowNames[0]}: ${groups[0]} vs ${groups[1]})` : '';
      const colEg = sg.rowNames.length >= 2 && groups.length ? ` (e.g. ${groups[0]}: ${sg.rowNames[0]} vs ${sg.rowNames[1]})` : '';
      const needRows = fewRows ? ' — needs two rows with data' : '';
      box.append(el('div', { class: 'opt-row' }, el('label', { for: 'analyze-mt-direction' }, 'Compare'),
        el('select', { id: 'analyze-mt-direction', class: 'inp', style: 'flex:1;min-width:0', onchange: (e) => { p.direction = e.target.value; renderAnalyzeOpts(); } },
          el('option', { value: 'colsWithinRow', selected: dir === 'colsWithinRow' }, 'Column groups within each row' + rowEg),
          el('option', { value: 'rowsWithinCol', selected: dir === 'rowsWithinCol', disabled: fewRows }, 'Rows within each column group' + (needRows || colEg)),
          el('option', { value: 'simpleBoth', selected: dir === 'simpleBoth', disabled: fewRows }, 'Both: column groups within each row, and rows within each column group' + needRows))));
      // One line per row: whether it is tested, and between which two column groups.
      p.rows = p.rows || {};
      const choice = (ri) => (p.rows[ri] = p.rows[ri] || { on: true, a: 0, b: 1 });
      // One line per column group: whether it is tested, and between which two rows (sheet rows).
      p.cols = p.cols || {};
      const colChoice = (j) => (p.cols[j] = p.cols[j] || { on: true, a: sg.rowIndex[0], b: sg.rowIndex[1] });
      const list = el('div', { class: 'mt-rows', id: 'analyze-mt-rows', role: 'group', 'aria-label': 'Rows to compare' });
      const count = el('div', { class: 'note', id: 'analyze-mt-count' });
      const recount = () => {
        const nr = dir === 'rowsWithinCol' ? 0 : sg.rowIndex.filter((ri) => choice(ri).on).length;
        const nc = dir === 'colsWithinRow' ? 0 : groups.filter((g, j) => colChoice(j).on).length, n = nr + nc;
        const family = p.correction === 'none' || n < 2 ? '.' : '; the correction counts these ' + n + ' tests as one family.';
        if (dir === 'colsWithinRow') count.textContent = (n === 1 ? '1 row will be tested' : n + ' rows will be tested') + family + ' A row you leave out is not tested and does not count toward the correction.';
        else if (dir === 'rowsWithinCol') count.textContent = (n === 1 ? '1 column group will be tested' : n + ' column groups will be tested') + family + ' A column group you leave out is not tested and does not count toward the correction.';
        else count.textContent = (n === 1 ? '1 comparison will be tested' : n + ' comparisons will be tested') + ` (${nr} within rows, ${nc} within column groups)` + family
          + ' A row or column group you leave out is not tested and does not count toward the correction.';
        updateAnalyzeExisting();
      };
      sg.rowIndex.forEach((ri, i) => {
        const c = choice(ri);
        if (!(c.a < groups.length)) c.a = 0;
        if (!(c.b < groups.length) || c.b === c.a) c.b = c.a === 0 ? 1 : 0;
        const on = el('input', { type: 'checkbox', class: 'mt-on', id: 'analyze-mt-on-' + ri });
        on.checked = c.on;
        const pick = (key, other) => {
          const s = el('select', { class: 'inp mt-' + key, 'aria-label': (key === 'a' ? 'First' : 'Second') + ' column group for ' + sg.rowNames[i], disabled: !c.on },
            ...groups.map((nm, gi) => el('option', { value: gi, selected: c[key] === gi }, nm)));
          // Choosing the group already on the other side swaps the two.
          s.addEventListener('change', () => { const v = +s.value; if (v === c[other]) c[other] = c[key]; c[key] = v; renderAnalyzeOpts(); });
          return s;
        };
        on.addEventListener('change', () => { c.on = on.checked; $$('select', line).forEach((s) => { s.disabled = !c.on; }); recount(); refreshDataCheck(); });
        const line = el('div', { class: 'mt-row', 'data-row': ri },
          el('label', { class: 'mt-name', for: on.id }, on, el('span', {}, sg.rowNames[i])), pick('a', 'b'), el('span', { class: 'mt-vs' }, 'vs'), pick('b', 'a'));
        list.append(line);
      });
      const setAll = (v) => { sg.rowIndex.forEach((ri) => { choice(ri).on = v; }); renderAnalyzeOpts(); };
      if (dir !== 'rowsWithinCol') box.append(el('div', { class: 'opt-row', style: 'align-items:flex-start' },
        el('label', {}, 'Rows to compare', el('div', { class: 'mt-all' },
          el('button', { type: 'button', class: 'btn btn-sm', id: 'analyze-mt-all', onclick: () => setAll(true) }, 'All'),
          el('button', { type: 'button', class: 'btn btn-sm', id: 'analyze-mt-none', onclick: () => setAll(false) }, 'None'))),
        list));
      if (dir !== 'colsWithinRow') {
        const colList = el('div', { class: 'mt-rows', id: 'analyze-mt-cols', role: 'group', 'aria-label': 'Column groups to compare' });
        const hasRow = new Set(sg.rowIndex);
        groups.forEach((g, j) => {
          const c = colChoice(j);
          if (!hasRow.has(c.a)) c.a = sg.rowIndex[0];
          if (!hasRow.has(c.b) || c.b === c.a) c.b = sg.rowIndex.find((ri) => ri !== c.a);
          const on = el('input', { type: 'checkbox', class: 'mt-on', id: 'analyze-mt-col-on-' + j });
          on.checked = c.on;
          const pick = (key, other) => {
            const s = el('select', { class: 'inp mt-' + key, 'aria-label': (key === 'a' ? 'First' : 'Second') + ' row for ' + g, disabled: !c.on },
              ...sg.rowIndex.map((ri, i) => el('option', { value: ri, selected: c[key] === ri }, sg.rowNames[i])));
            // Choosing the row already on the other side swaps the two.
            s.addEventListener('change', () => { const v = +s.value; if (v === c[other]) c[other] = c[key]; c[key] = v; renderAnalyzeOpts(); });
            return s;
          };
          on.addEventListener('change', () => { c.on = on.checked; $$('select', line).forEach((s) => { s.disabled = !c.on; }); recount(); refreshDataCheck(); });
          const line = el('div', { class: 'mt-row', 'data-col': j },
            el('label', { class: 'mt-name', for: on.id }, on, el('span', {}, g)), pick('a', 'b'), el('span', { class: 'mt-vs' }, 'vs'), pick('b', 'a'));
          colList.append(line);
        });
        const setAllCols = (v) => { groups.forEach((g, j) => { colChoice(j).on = v; }); renderAnalyzeOpts(); };
        box.append(el('div', { class: 'opt-row', style: 'align-items:flex-start' },
          el('label', {}, 'Column groups to compare', el('div', { class: 'mt-all' },
            el('button', { type: 'button', class: 'btn btn-sm', id: 'analyze-mt-cols-all', onclick: () => setAllCols(true) }, 'All'),
            el('button', { type: 'button', class: 'btn btn-sm', id: 'analyze-mt-cols-none', onclick: () => setAllCols(false) }, 'None'))),
          colList));
      }
      box.append(count);
      recount();
    }
    if (kind === 'srh') {
      p.rowFactor = p.rowFactor || 'Rows'; p.colFactor = p.colFactor || 'Columns';
      box.append(el('div', { class: 'opt-row' }, el('label', {}, 'Name the row factor'), el('input', { class: 'inp', value: p.rowFactor, oninput: (e) => { p.rowFactor = e.target.value; } })));
      box.append(el('div', { class: 'opt-row' }, el('label', {}, 'Name the column factor'), el('input', { class: 'inp', value: p.colFactor, oninput: (e) => { p.colFactor = e.target.value; } })));
      box.append(el('div', { class: 'note' }, 'Nonparametric two-way test — ranks the data, then partitions the effects. Use when residuals are non-normal.'));
    }
    if (kind === 'twoway') {
      p.rowFactor = p.rowFactor || 'Rows'; p.colFactor = p.colFactor || 'Columns';
      box.append(el('div', { class: 'opt-row' }, el('label', {}, 'Name the row factor'), el('input', { class: 'inp', value: p.rowFactor, oninput: (e) => { p.rowFactor = e.target.value; }, onchange: renderAnalyzeOpts })));
      box.append(el('div', { class: 'opt-row' }, el('label', {}, 'Name the column factor'), el('input', { class: 'inp', value: p.colFactor, oninput: (e) => { p.colFactor = e.target.value; }, onchange: renderAnalyzeOpts })));
      // Repeated measures: one question per factor. Neither ticked is the ordinary ANOVA.
      if (!['rows', 'cols', 'both'].includes(p.matching)) p.matching = null;
      const rowsOn = p.matching === 'rows' || p.matching === 'both', colsOn = p.matching === 'cols' || p.matching === 'both';
      const setMatching = (r, c) => { p.matching = r && c ? 'both' : r ? 'rows' : c ? 'cols' : null; renderAnalyzeOpts(); };
      const question = (id, on, change, unit, factor) => {
        const cb = el('input', { type: 'checkbox', id, onchange: (e) => change(e.target.checked) });
        cb.checked = on;
        return el('label', { class: 'rm-question', for: id }, cb, el('span', {}, 'The same subject was measured in every ', el('b', {}, unit), ' (' + factor + ')'));
      };
      box.append(el('div', { class: 'opt-row', style: 'align-items:flex-start' }, el('label', {}, 'Repeated measures'),
        el('div', { class: 'rm-questions', role: 'group', 'aria-label': 'Repeated measures' },
          question('analyze-repeat-rows', rowsOn, (v) => setMatching(v, colsOn), 'row', p.rowFactor),
          question('analyze-repeat-cols', colsOn, (v) => setMatching(rowsOn, v), 'column group', p.colFactor))));
      box.append(subjectPreview(table, p.matching));
      if (p.matching) {
        const sg = table.subcolumnGrid(), layout = MX.subjectLayout(sg.grid, p.matching, sg.rowNames, sg.colNames);
        box.append(...rmMethodRows(p, { incomplete: layout.incomplete.length, values: layout.values, completeValues: layout.completeValues }, 'subject'));
        const a = sg.grid.length, b = sg.colNames.length, eps = MX.sphericityPreview(sg.grid, p.matching) || [];
        const epsOf = (key) => (eps.find((e) => e.key === key) || {}).epsilon;
        const effects = [];
        if (rowsOn) effects.push({ name: p.rowFactor, d: a - 1, epsilon: epsOf('row'), main: true });
        if (colsOn) effects.push({ name: p.colFactor, d: b - 1, epsilon: epsOf('col'), main: true });
        if (p.matching === 'both') effects.push({ name: 'Interaction', d: (a - 1) * (b - 1), epsilon: epsOf('int'), main: false });
        box.append(...sphericityRows(p, effects, p.rmMethod === 'mixed' || (p.rmMethod === 'auto' && layout.incomplete.length > 0)));
        p.interaction = 'full'; // a repeated-measures design always fits the interaction
      }
      const model = sel('Model', 'interaction', [{ v: 'full', t: 'Fit the interaction (recommended)' }, { v: 'additive', t: 'Main effects only (no interaction term)' }], 'full');
      $('select', model).id = 'analyze-interaction';
      $('select', model).addEventListener('change', renderAnalyzeOpts);
      // Without an interaction term (chosen, or one value per cell) the model has no
      // simple effects, so only the two main-effect comparisons are offered.
      const noInteraction = !p.matching && (p.interaction === 'additive' || !twoWayReplicated(table));
      if (noInteraction && p.phdir) p.phdir = TWO_WAY_BOTH.has(p.phdir) ? 'meansBoth' : p.phdir === 'rowsWithinCol' || p.phdir === 'rowMeans' ? 'rowMeans' : 'colMeans';
      // Dunnett needs one control level: the two-direction choices are not offered with it.
      // The move is said under the Compare row until Method or Compare changes again (p._phdirMoved,
      // dialog state only: the spec copies named fields).
      if (p.phmethod === 'dunnett' && TWO_WAY_BOTH.has(p.phdir)) { p.phdir = p.phdir === 'meansBoth' ? 'colMeans' : 'colsWithinRow'; p.phfamily = 'each'; p._phdirMoved = p.phdir; }
      const dirBefore = p.phdir;
      // A method's role depends on the comparisons chosen: Tukey when one set compares three or
      // more means, Šídák for independent comparisons (two means per set) and for the "Both …"
      // choices, which correct every comparison of both directions as one family. Until the user
      // picks a method (p._phmethodPicked, dialog state only: the spec copies named fields), the
      // dialog preselects the recommended one, following Compare; the dialog always starts a new
      // analysis, and a saved analysis is recomputed from its stored method.
      const phDir = p.phdir || (noInteraction ? 'colMeans' : 'colsWithinRow');
      const phContext = SA.methodContext('twoway', null, { largestFamily: SA.twoWayLargestFamily(table.cellsMatrix(), phDir), joined: TWO_WAY_BOTH.has(phDir) });
      if (!p._phmethodPicked) p.phmethod = SA.recommendedMethod(phContext, SA.TWO_WAY_METHODS) || 'sidak';
      const phName = (v) => TWO_WAY_METHOD_NAMES[v] || methodLabel('twoway', v);
      const phRoles = SA.methodRoles(phContext, SA.TWO_WAY_METHODS);
      const method = sel('Multiple comparisons', 'phmethod', SA.TWO_WAY_METHODS.map((v) => ({ v, t: roleLabel(phName(v), phRoles, v) })), 'sidak');
      $('select', method).id = 'analyze-phmethod';
      $('select', method).addEventListener('change', () => { p._phmethodPicked = true; p._phdirMoved = null; renderAnalyzeOpts(); });
      const direction = sel('Compare', 'phdir', [
        { v: 'colsWithinRow', t: 'Column groups within each row (simple effects)' },
        { v: 'rowsWithinCol', t: 'Rows within each column group (simple effects)' },
        { v: 'colMeans', t: 'Column-group means (main effect)' },
        { v: 'rowMeans', t: 'Row means (main effect)' },
        { v: 'cells', t: 'Every cell vs every cell' },
        { v: 'simpleBoth', t: 'Both simple effects: column groups within each row, and rows within each column group' },
        { v: 'meansBoth', t: 'Both main effects: column-group means, and row means' },
      ].filter((o) => !noInteraction || o.v === 'colMeans' || o.v === 'rowMeans' || o.v === 'meansBoth'), noInteraction ? 'colMeans' : 'colsWithinRow');
      $('select', direction).id = 'analyze-phdir';
      if (p.phmethod === 'dunnett') $$('option', direction).forEach((o) => { if (TWO_WAY_BOTH.has(o.value)) { o.disabled = true; o.textContent += ' — not with Dunnett'; } });
      $('select', direction).addEventListener('change', () => {
        p.phcontrol = 0; p._phdirMoved = null;
        // Into or out of a two-direction choice: Families takes that choice's default.
        if (TWO_WAY_BOTH.has(p.phdir) !== TWO_WAY_BOTH.has(dirBefore) || (TWO_WAY_BOTH.has(p.phdir) && p.phdir !== dirBefore)) p.phfamily = TWO_WAY_BOTH.has(p.phdir) ? 'all' : 'each';
        renderAnalyzeOpts();
      });
      const ciText = noIntervalText(p.phmethod || 'sidak', TWO_WAY_CI_METHODS);
      const ciNote = ciText ? [el('div', { class: 'note', id: 'analyze-phmethod-ci-note' }, ciText)] : [];
      const phNotes = [methodRoleNote(phRoles, p.phmethod || 'sidak', 'analyze-phmethod-role'), methodRelatedNote(p.phmethod || 'sidak', 'analyze-phmethod-related'), ...ciNote,
        methodGuide(phRoles, SA.TWO_WAY_METHODS, phName, 'analyze-phmethod-guide', p)].filter(Boolean);
      if (p.matching) box.append(el('div', { class: 'note', id: 'analyze-rm-model-note' }, 'With repeated measures the interaction between the two factors is always fitted.'), method, ...phNotes, direction);
      else box.append(model, method, ...phNotes, direction);
      const movedTo = p._phdirMoved && p._phdirMoved === p.phdir ? $$('option', direction).find((o) => o.value === p.phdir) : null;
      if (movedTo) direction.after(el('div', { class: 'note', id: 'analyze-phdir-moved' }, 'Dunnett compares each level with one control, so Compare was set to “' + movedTo.textContent + '”. Choose another method to compare both directions.'));
      if (noInteraction) box.append(el('div', { class: 'note', id: 'analyze-phdir-note' }, (p.interaction === 'additive' ? 'Without an interaction term' : 'With one value per cell no interaction can be fitted, so')
        + ' the model gives each column group one effect shared by every row. Only main effects can be compared; they use the model’s estimated marginal means.'));
      if (TWO_WAY_SIMPLE.has(p.phdir)) {
        // Tukey and Dunnett are defined for one set of means, so they keep one family per row.
        const single = p.phmethod === 'tukey' || p.phmethod === 'dunnett';
        if (single || p.phfamily !== 'all') p.phfamily = 'each';
        const unit = p.phdir === 'colsWithinRow' ? 'row' : 'column group';
        box.append(el('div', { class: 'opt-row' }, el('label', { for: 'analyze-phfamily' }, 'Families'),
          el('select', { id: 'analyze-phfamily', class: 'inp', onchange: (e) => { p.phfamily = e.target.value; renderAnalyzeOpts(); } },
            el('option', { value: 'each', selected: p.phfamily === 'each' }, 'One family per ' + unit + ' (recommended)'),
            el('option', { value: 'all', selected: p.phfamily === 'all', disabled: single }, 'One family for all comparisons (conservative)' + (single ? ' — not with Tukey or Dunnett' : '')))));
        box.append(el('div', { class: 'note', id: 'analyze-phfamily-note' }, p.phfamily === 'all'
          ? 'The correction counts every comparison in the table together: stricter, with less power.'
          : 'The correction is applied separately within each ' + unit + ', so each ' + unit + ' is judged on its own comparisons.'));
      }
      if (TWO_WAY_BOTH.has(p.phdir)) {
        // Tukey is defined for one set of means, so it keeps one family per row / column group / factor.
        const tukey = p.phmethod === 'tukey', simple = p.phdir === 'simpleBoth';
        if (tukey) p.phfamily = 'each'; else if (p.phfamily !== 'each') p.phfamily = 'all';
        const each = simple ? 'One family per row and per column group' : 'One family per factor';
        box.append(el('div', { class: 'opt-row' }, el('label', { for: 'analyze-phfamily' }, 'Families'),
          el('select', { id: 'analyze-phfamily', class: 'inp', onchange: (e) => { p.phfamily = e.target.value; renderAnalyzeOpts(); } },
            el('option', { value: 'all', selected: p.phfamily === 'all', disabled: tukey }, 'One family for all comparisons (recommended)' + (tukey ? ' — not with Tukey' : '')),
            el('option', { value: 'each', selected: p.phfamily === 'each' }, each))));
        // Repeated measures can drop a comparison it cannot form, so only the ordinary ANOVA states a number
        // here; the result's heading counts the comparisons actually made.
        const count = p.matching ? null : twoWayBothCount(table, p.phdir);
        const within = 'The correction is applied separately within each ' + (simple ? 'row and within each column group' : 'factor');
        box.append(el('div', { class: 'note', id: 'analyze-phfamily-note' }, p.phfamily === 'all'
          ? (count == null ? 'The correction counts all the comparisons together; the result states how many.' : 'The correction counts all ' + count + ' comparisons together.')
          : within + (count == null ? '.' : ' (' + count + ' comparisons in all).')));
      }
      if (p.phmethod === 'dunnett') {
        const levels = twoWayControlLevels(table, p.phdir);
        if (!(+p.phcontrol < levels.length)) p.phcontrol = 0;
        box.append(el('div', { class: 'opt-row' }, el('label', { for: 'analyze-phcontrol' }, 'Control'),
          el('select', { id: 'analyze-phcontrol', class: 'inp', onchange: (e) => { p.phcontrol = +e.target.value; } }, ...levels.map((nm, i) => el('option', { value: i, selected: +p.phcontrol === i }, nm)))));
      }
    }
    if (kind === 'grubbs') {
      box.append(sel('Mode', 'iterative', [{ v: 'single', t: 'Single most extreme value' }, { v: 'iterative', t: 'Iterative (find several / ESD)' }], 'single'));
    }
    if (kind === 'normality') {
      if (!NORMALITY_TARGETS.some(([v]) => v === p.distribution)) p.distribution = 'normal';
      box.append(el('div', { class: 'opt-row' }, el('label', { for: 'analyze-normality-target' }, 'Test for'),
        el('select', { id: 'analyze-normality-target', class: 'inp', onchange: (e) => { p.distribution = e.target.value; renderAnalyzeOpts(); } },
          ...NORMALITY_TARGETS.map(([v, t]) => el('option', { value: v, selected: p.distribution === v }, t)))));
      box.append(el('div', { class: 'note', id: 'analyze-normality-note' }, {
        normal: 'Runs Shapiro-Wilk, D’Agostino-Pearson and Anderson-Darling on each group.',
        lognormal: 'Runs Shapiro-Wilk, D’Agostino-Pearson and Anderson-Darling on the logarithms of each group’s values, and compares how well a normal and a lognormal distribution fit.',
        both: 'Runs Shapiro-Wilk, D’Agostino-Pearson and Anderson-Darling on each group’s values and on their logarithms, and compares how well a normal and a lognormal distribution fit.',
      }[p.distribution]));
    }
    // guidance blurb
    const g = G.TESTS[kind];
    if (g) {
      const help = el('details', { class: 'help' }, el('summary', {}, 'When to use this & how to read it'));
      const hb = el('div', { class: 'help-body' });
      hb.append(el('div', {}, el('b', {}, 'Use when: '), g.use));
      if (g.assumptions && g.assumptions.length) hb.append(el('div', {}, el('b', {}, 'Assumptions: '), el('ul', {}, ...g.assumptions.map((a) => el('li', {}, a)))));
      hb.append(el('div', {}, el('b', {}, 'Interpretation: '), g.interpret));
      if (g.alt) hb.append(el('div', { style: 'margin-top:5px' }, el('b', {}, 'Alternatives: '), g.alt));
      if (g.refs && g.refs.length) hb.append(el('div', { class: 'test-sources', style: 'margin-top:5px' }, el('b', {}, 'Sources'), referenceList(g.refs)));
      help.append(hb); box.append(help);
    }
    // The cards' words follow the comparison choices, now defaulted for this test.
    updateCardWords();
    updateAnalyzeExisting();
  }

  function analyzeSpec() { return Object.assign({ kind: analyzeState.kind }, normalizeParams(analyzeState.kind, analyzeState.params)); }
  function runAnalyzeFromModal() {
    const { table, separate, graphId } = analyzeState;
    hideModal('modal-analyze');
    runAnalysis(table, analyzeSpec(), { separate: !!separate, graphId });
  }
  // Say up front when Run would only reopen an analysis the table already has, and
  // offer a deliberate separate copy. Re-evaluated whenever a test or option changes.
  function updateAnalyzeExisting() {
    if (!analyzeState) return;
    const box = $('#analyze-existing'), go = $('#analyze-go');
    const existing = analyzeState.kind ? findAnalysis(analyzeState.table, analyzeSpec()) : null;
    box.replaceChildren();
    box.hidden = !existing;
    if (!existing) { analyzeState.separate = false; go.textContent = 'Run analysis'; return; }
    // From a graph that does not show it yet, the existing analysis is put on that graph.
    const graph = analyzeState.graphId ? App.graphs.find((g) => g.id === analyzeState.graphId) : null, toGraph = !!graph && canShowOnGraph(graph, existing);
    const label = () => { go.textContent = analyzeState.separate ? 'Run as separate copy' : toGraph ? 'Show on this graph' : 'Open existing result'; };
    const separate = el('input', { type: 'checkbox', id: 'analyze-separate', onchange: (e) => { analyzeState.separate = e.target.checked; label(); } });
    separate.checked = !!analyzeState.separate;
    box.append(
      el('span', { class: 'analyze-existing-text' }, 'You already ran this analysis: ', el('b', {}, existing.name),
        toGraph ? '. It updates automatically when the data changes, so it is shown on this graph as it is instead of being run again.'
          : '. It updates automatically when the data changes, so running it again opens it instead of adding a duplicate.'),
      el('label', { class: 'analyze-existing-copy', for: 'analyze-separate' }, separate, 'Make a separate copy'));
    label();
  }
  function normalizeParams(kind, p) {
    const out = {};
    if (DIRECTIONAL_TESTS.has(kind)) out.alternative = p.alternative || 'two-sided';
    if (kind === 'unpaired-t') out.welch = p.welch !== 'student';
    // Lognormal is stored; Normal is no field, as before (project version 26).
    if (LOGNORMAL_KINDS.has(kind) && p.distribution === 'lognormal') out.lognormal = true;
    if (kind === 'normality' && (p.distribution === 'lognormal' || p.distribution === 'both')) out.distribution = p.distribution;
    // The two columns compared, stored only when the table has more than two.
    if (TWO_GROUP_TESTS.has(kind) && analyzeState.table.groups().length >= 3) out.pair = (testedPair(p.pair, analyzeState.table.groups().length) || [0, 1]).slice();
    if (kind === 'onesample-t' || (kind === 'wilcoxon' && p.mu0 != null)) out.mu0 = parseFloat(p.mu0) || 0;
    // Stored comparison choices. The shapes older projects saved are kept as they are:
    // posthoc 'tukey' / 'dunnett' + control / 'custom' + pairs + correction for means,
    // and posthoc + optional pairs for Dunn. Newer choices only add fields.
    if (COMPARISON_FAMILIES[kind]) {
      // Dunn's and permutation comparisons store their correction in posthoc, also for chosen pairs.
      const rank = kind === 'kruskal' || kind === 'friedman' || kind === 'perm-anova';
      const family = familiesFor(kind, p).includes(p.family) ? p.family : 'all';
      const methods = comparisonMethods(kind, family, methodOpts(kind, p));
      const method = methods.includes(p.method) ? p.method : methods[0];
      if (family === 'none') out.posthoc = 'off';
      else if (family === 'trend') out.posthoc = 'trend';
      else if (family === 'custom') {
        out.pairs = p.pairs || [];
        if (rank) out.posthoc = method; else { out.posthoc = 'custom'; out.correction = method; }
      } else if (family === 'control') {
        out.posthoc = method; out.control = p.control || 0;
        if (method !== 'dunnett') out.family = 'control';
      } else out.posthoc = method;
      // Dunn's test (the default) stores no pairtest, so its spec is the one older versions saved.
      if (PAIR_TESTS[kind] && family !== 'none' && p.pairtest && p.pairtest !== 'dunn' && PAIR_TESTS[kind].some(([v]) => v === p.pairtest)) out.pairtest = p.pairtest;
    }
    // Welch's ANOVA (project version 26). An ordinary ANOVA stores nothing, as before.
    if (welchChosen(kind, p)) out.equalSD = false;
    if (kind === 'rm-anova') {
      out.rmMethod = RM_METHODS.some(([v]) => v === p.rmMethod) ? p.rmMethod : 'auto';
      if (out.rmMethod !== 'mixed' && p.sphericity === 'assumed') out.sphericity = true;
    }
    if (kind === 'grubbs') out.iterative = p.iterative === 'iterative';
    if (kind === 'twoway') {
      out.rowFactor = p.rowFactor || 'Rows'; out.colFactor = p.colFactor || 'Columns'; out.phmethod = p.phmethod || 'sidak'; out.phdir = p.phdir || 'colsWithinRow';
      if (p.matching) {
        out.matching = p.matching;
        out.rmMethod = RM_METHODS.some(([v]) => v === p.rmMethod) ? p.rmMethod : 'auto';
        if (out.rmMethod !== 'mixed' && p.sphericity === 'assumed') out.sphericity = true;
      } else if (p.interaction === 'additive') out.interaction = false;
      if (out.phmethod === 'dunnett') out.phcontrol = +p.phcontrol || 0;
      if (TWO_WAY_SIMPLE.has(out.phdir)) out.phfamily = twoWayFamily(Object.assign({}, out, { phfamily: p.phfamily === 'all' ? 'all' : 'each' }));
      else if (TWO_WAY_BOTH.has(out.phdir)) out.phfamily = twoWayFamily(Object.assign({}, out, { phfamily: p.phfamily === 'each' ? 'each' : 'all' }));
    }
    if (kind === 'srh') { out.rowFactor = p.rowFactor || 'Rows'; out.colFactor = p.colFactor || 'Columns'; }
    if (kind === 'multi-t') {
      out.test = ROW_TEST_LABELS[p.test] ? p.test : 'welch';
      out.correction = ROW_CORRECTIONS.includes(p.correction) ? p.correction : 'holm-sidak';
      const sg = analyzeState.table.subcolumnGrid();
      // Compare: column groups within each row is the default and is stored as no field (project version 27).
      const dir = MT_DIRECTIONS.includes(p.direction) && (p.direction === 'colsWithinRow' || sg.rowIndex.length >= 2) ? p.direction : 'colsWithinRow';
      if (dir !== 'colsWithinRow') out.direction = dir;
      // Every row between the first two groups is the default and is stored as no list,
      // so it keeps covering rows added later; any other choice is stored row by row.
      if (dir !== 'rowsWithinCol') {
        const rows = sg.rowIndex.map((ri) => Object.assign({ ri }, (p.rows && p.rows[ri]) || { on: true, a: 0, b: 1 }));
        if (rows.some((r) => !r.on || r.a !== 0 || r.b !== 1)) out.comparisons = rows.filter((r) => r.on).map((r) => [r.ri, r.a, r.b]);
      }
      // Likewise every column group between the first two rows with data; any other choice is stored
      // column group by column group, as [column group, sheet row, sheet row].
      if (dir !== 'colsWithinRow') {
        const r0 = sg.rowIndex[0], r1 = sg.rowIndex[1];
        const cols = sg.colNames.map((g, j) => Object.assign({ j }, (p.cols && p.cols[j]) || { on: true, a: r0, b: r1 }));
        if (cols.some((c) => !c.on || c.a !== r0 || c.b !== r1)) out.colComparisons = cols.filter((c) => c.on).map((c) => [c.j, c.a, c.b]);
      }
    }
    return out;
  }

  // ---------- run analysis ----------
  // One test with the same options on the same table is one analysis. Saved results
  // and their graphs already recompute on every data edit, so running it again opens
  // the existing analysis instead of adding an identical copy; { separate: true }
  // deliberately makes a second one.
  // Started from a graph (options.graphId, the graph's Analyze button), the analysis is shown on
  // that graph, which keeps its look, and no graph is made for it: see statisticsWith for what
  // it joins or replaces there. The graph stays open; the result is in the sidebar.
  function runAnalysis(table, spec, options = {}) {
    const onGraph = options.graphId ? App.graphs.find((g) => g.id === options.graphId && g.tableId === table.id) : null;
    const existing = findAnalysis(table, spec);
    if (existing && !options.separate) {
      if (!(onGraph && canShowOnGraph(onGraph, existing) && showOnGraph(onGraph, existing, 'Your existing “' + existing.name + '” is now shown on this graph'))) reopenAnalysis(table, existing);
      return;
    }
    let res;
    try { res = compute(table, spec); }
    catch (err) { console.error(err); toast('Could not run: ' + err.message); return; }
    if (!res) return;
    const resultNames = namesOf(App.results, table.id);
    const name = existing ? copyName(existing.name, resultNames) : analysisName(table, res.title, spec, resultNames);
    // comparisons: what the computed result counted (for the report text); in memory only.
    const result = { id: 'res_' + App.counter, name, tableId: table.id, html: res.html, kind: spec.kind, spec, comparisons: res.comparisons || null };
    App.results.push(result);
    bindColumns(table, result); // the columns it is about, so that it follows them (syncColumnPlaces)
    const placed = !!(res.graphSpec && onGraph) && showOnGraph(onGraph, result, (existing ? 'Made a separate copy of “' + existing.name + '” and put it' : 'Ran “' + name + '” and put it') + ' on this graph');
    if (res.graphSpec && !placed) {
      // Named after its analysis (the figure title stays the table name) so a table's
      // graphs can be told apart in the sidebar.
      const graph = { id: 'gr_' + App.counter, name: uniqueName(name, namesOf(App.graphs, table.id)), tableId: table.id, resultId: result.id, spec: res.graphSpec };
      App.graphs.push(graph);
      result.graphId = graph.id;
    }
    App.counter++;
    renderNavigator();
    if (!placed) setActive('result', result.id); // a graph the analysis was put on stays open (showOnGraph)
    saveState();
    if (existing && !placed) toast('Made a separate copy of “' + existing.name + '”');
  }
  // Whether an analysis the table already has would be put on the graph: it draws a graph and
  // the graph does not show it yet.
  function canShowOnGraph(graph, result) {
    if (shownResults(graph).includes(result)) return false;
    try { const outcome = compute(tableById(graph.tableId), result.spec); return !!(outcome && !outcome.error && outcome.graphSpec); } catch (err) { return false; }
  }
  // Puts an analysis on the graph Analyze was started from; `did` starts the message. False when
  // the graph cannot show it (a message says why), so that the analysis gets a graph of its own.
  function showOnGraph(graph, result, did) {
    const table = tableById(graph.tableId), pairs = new Map();
    const pairOf = (r) => {
      if (!pairs.has(r)) { let outcome = null; try { outcome = compute(table, r.spec); } catch (err) { /* not a test that can share the graph */ } pairs.set(r, outcome && !outcome.error ? testedPairOf(r, outcome) : null); }
      return pairs.get(r);
    };
    const placed = setGraphStatistics(graph.id, statisticsWith(shownResults(graph), result, pairOf), { message: (results) => did + '. Its full result is under Results in the sidebar.' +
      (results.length > 1 ? ' The graph now shows ' + results.length + ' separate tests.' : '') });
    if (placed && !(App.active && App.active.view === 'graph' && App.active.id === graph.id)) setActive('graph', graph.id);
    return placed;
  }
  function reopenAnalysis(table, result) {
    // A graph the user deleted comes back, as it would for a first run (not while another graph shows the analysis).
    let restored = false;
    if (!graphsShowing(result).length) {
      try {
        const res = compute(table, result.spec);
        if (res && res.graphSpec && !res.error) {
          const graph = { id: freshId('gr_'), name: uniqueName(result.name, namesOf(App.graphs, table.id)), tableId: table.id, resultId: result.id, spec: res.graphSpec };
          App.graphs.push(graph);
          result.graphId = graph.id;
          restored = true;
        }
      } catch (err) { /* the result view already explains why it cannot be computed */ }
    }
    setActive('result', result.id);
    saveState();
    toast(restored ? 'Reopened “' + result.name + '” and recreated its graph'
      : 'Opened your existing “' + result.name + '” — it’s already up to date, so no duplicate was made');
  }
  // Fill in the defaults compute() applies, so the guide's sparse specs, the
  // Analyze dialog's explicit ones and older project files compare equal exactly
  // when they calculate the same thing.
  function analysisKey(spec) {
    const s = Object.assign({}, spec), kind = s.kind;
    delete s.oneSample; // a guide hint; compute() infers one sample from the table
    if (DIRECTIONAL_TESTS.has(kind) && s.alternative === undefined) s.alternative = 'two-sided';
    if (kind === 'unpaired-t') s.welch = !!s.welch; // older specs without a choice ran Student's
    if (LOGNORMAL_KINDS.has(kind)) s.lognormal = s.lognormal === true;
    if (kind === 'normality') s.distribution = s.distribution === undefined ? 'normal' : s.distribution;
    // A chosen pair is kept as it is, even [0, 1]: without one, an unpaired t test on a
    // table with more than two columns is unavailable rather than a test of the first two.
    if ((kind === 'onesample-t' || kind === 'wilcoxon') && s.mu0 === undefined) s.mu0 = 0;
    if (kind === 'anova') { s.posthoc = s.posthoc || 'tukey'; s.note = !!s.note; if (s.equalSD !== false) delete s.equalSD; }
    if (kind === 'kruskal' || kind === 'perm-anova') s.posthoc = s.posthoc || 'holm-sidak';
    // Without rmMethod the analysis is the older one: ANOVA on rows with a value in every column.
    if (kind === 'rm-anova') { s.posthoc = s.posthoc || 'tukey'; s.rmMethod = s.rmMethod || 'rm'; s.sphericity = s.rmMethod !== 'mixed' && !!s.sphericity; }
    if (kind === 'friedman') s.posthoc = s.posthoc || 'holm-sidak';
    if (kind === 'twoway') {
      s.interaction = s.interaction !== false; // older specs always fitted it when they could
      if (s.matching) { s.interaction = true; s.rmMethod = s.rmMethod || 'auto'; s.sphericity = s.rmMethod !== 'mixed' && !!s.sphericity; }
      // Without an interaction only main effects exist; older specs may name a simple effect.
      if (!s.interaction) s.phdir = TWO_WAY_BOTH.has(s.phdir) ? 'meansBoth' : s.phdir === 'rowsWithinCol' || s.phdir === 'rowMeans' ? 'rowMeans' : 'colMeans';
      s.phfamily = twoWayFamily(s); // older specs carry no family choice
    }
    if (kind === 'grubbs') s.iterative = !!s.iterative;
    if (kind === 'multi-t') { s.test = s.test || 'welch'; s.correction = s.correction || 'holm-sidak'; }
    if (Array.isArray(s.pairs)) s.pairs = s.pairs.map((pair) => pair.slice().sort((a, b) => a - b)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return JSON.stringify(Object.keys(s).sort().map((k) => [k, s[k]]));
  }
  function findAnalysis(table, spec) {
    const key = analysisKey(spec);
    return App.results.find((r) => r.tableId === table.id && r.spec && analysisKey(r.spec) === key);
  }
  // The options that tell two runs of one test apart, e.g. "Student’s, one-tailed, greater".
  function analysisVariant(table, spec) {
    const kind = spec.kind, parts = [];
    if (kind === 'unpaired-t') parts.push(spec.welch ? 'Welch’s' : 'Student’s');
    if (kind === 'onesample-t' || (kind === 'wilcoxon' && spec.mu0 !== undefined && table.groups().length === 1)) parts.push('H₀ = ' + num(spec.mu0 === undefined ? 0 : spec.mu0));
    if ((kind === 'rm-anova' || (kind === 'twoway' && spec.matching)) && spec.rmMethod === 'mixed') parts.push('mixed-effects model');
    if (kind === 'twoway' && spec.matching) parts.push('repeated: ' + (spec.matching === 'both' ? 'both factors' : spec.matching === 'rows' ? (spec.rowFactor || 'rows') : (spec.colFactor || 'columns')));
    if ((kind === 'rm-anova' || (kind === 'twoway' && spec.matching)) && spec.sphericity && spec.rmMethod !== 'mixed') parts.push('sphericity assumed');
    if (kind === 'anova' || kind === 'rm-anova') {
      const control = table.groups()[spec.control || 0];
      if (spec.posthoc === 'dunnett') parts.push('Dunnett' + (control ? ' vs ' + control.name : ''));
      else if (spec.posthoc === 'custom') parts.push('selected pairs, ' + posthocName(spec.correction || 'sidak'));
      else if (spec.family === 'control') parts.push('each vs ' + (control ? control.name : 'control') + ', ' + posthocName(spec.posthoc));
      else parts.push(posthocName(spec.posthoc || 'tukey'));
    }
    if (kind === 'kruskal' || kind === 'friedman') {
      const control = table.groups()[spec.control || 0], pairTest = spec.posthoc === 'off' ? null : pairTestOf(spec);
      parts.push((pairTest ? PAIR_TEST_NAMES[pairTest] + ' comparisons, ' : '') + (Array.isArray(spec.pairs) ? 'selected pairs, ' : spec.family === 'control' ? 'each vs ' + (control ? control.name : 'control') + ', ' : '')
        + (pairTest && spec.posthoc === 'none' ? 'no correction' : dunnName(spec.posthoc || 'holm-sidak')));
    }
    if (kind === 'perm-anova') {
      const control = table.groups()[spec.control || 0], method = spec.posthoc || 'holm-sidak';
      parts.push((Array.isArray(spec.pairs) ? 'selected pairs, ' : spec.family === 'control' ? 'each vs ' + (control ? control.name : 'control') + ', ' : '') + (method === 'none' ? 'no correction' : dunnName(method)));
    }
    if (kind === 'twoway' && spec.interaction === false) parts.push('main effects only');
    if (kind === 'twoway' && spec.phmethod) parts.push(posthocName(spec.phmethod) + (spec.phmethod === 'dunnett' ? ' vs ' + (twoWayControlLevels(table, spec.phdir)[spec.phcontrol || 0] || 'control') : ''), { colsWithinRow: 'columns within rows', rowsWithinCol: 'rows within columns', colMeans: 'column means', rowMeans: 'row means', cells: 'every cell', simpleBoth: 'both simple effects', meansBoth: 'both main effects' }[spec.phdir] || spec.phdir,
      TWO_WAY_BOTH.has(spec.phdir) ? (spec.phfamily === 'each' ? (spec.phdir === 'simpleBoth' ? 'one family per row and per column group' : 'one family per factor') : null)
        : spec.phfamily === 'all' ? 'one family for all' : null);
    if ((kind === 'twoway' || kind === 'srh') && spec.rowFactor) parts.push(spec.rowFactor + ' × ' + spec.colFactor);
    if (kind === 'grubbs') parts.push(spec.iterative ? 'iterative' : 'single outlier');
    if (kind === 'multi-t') parts.push(ROW_TEST_NAMES[spec.test || 'welch'], posthocName(spec.correction || 'holm-sidak'), Array.isArray(spec.comparisons) ? 'chosen rows' : null,
      { rowsWithinCol: 'rows within each column group', simpleBoth: 'within rows and within column groups' }[spec.direction] || null, Array.isArray(spec.colComparisons) ? 'chosen column groups' : null);
    if (DIRECTIONAL_TESTS.has(kind)) parts.push(tailName(spec.alternative || 'two-sided'));
    return parts.filter(Boolean).join(', ');
  }
  // The first run of a test keeps its plain title; later variants add their options.
  function analysisName(table, title, spec, taken) {
    if (!taken.has(title)) return title;
    const variant = analysisVariant(table, spec);
    return uniqueName(variant ? title + ' · ' + variant : title, taken);
  }
  function namesOf(items, tableId) { return new Set(items.filter((x) => x.tableId === tableId).map((x) => x.name)); }
  function uniqueName(base, taken) {
    if (!taken.has(base)) return base;
    let n = 2; while (taken.has(base + ' (' + n + ')')) n++;
    return base + ' (' + n + ')';
  }
  function copyName(name, taken) {
    const stem = String(name || '').replace(/ \(copy(?: \d+)?\)$/, '');
    for (let n = 1; ; n++) { const candidate = stem + (n === 1 ? ' (copy)' : ' (copy ' + n + ')'); if (!taken.has(candidate)) return candidate; }
  }
  function freshId(prefix) {
    const used = new Set(App.tables.concat(App.results, App.graphs, App.figures).map((x) => x.id));
    let id; do { id = prefix + App.counter++; } while (used.has(id));
    return id;
  }

  function verdict(p, sigText, nsText) {
    const sig = p < 0.05;
    return el('div', { class: 'verdict ' + (sig ? 'sig' : 'ns') },
      el('span', { class: 'vicon' }, sig ? '✓' : '○'),
      el('span', {}, sig ? sigText : nsText, ' ', el('b', {}, `(${pText(p)}${sig ? ', ' + stars(p) : ''})`)));
  }
  function statRow(k, v) { return el('tr', {}, el('th', {}, k), el('td', { class: 'num' }, v)); }
  function statsTable(rows) { return el('table', { class: 'stats' }, el('tbody', {}, ...rows.map(([k, v]) => statRow(k, v)))); }
  function apaLine(text) { return el('div', {}, el('div', { class: 'section-label' }, 'Report text'), el('div', { class: 'apa' }, text)); }
  function card(title, ...body) {
    return el('div', { class: 'result-card' },
      el('div', { class: 'result-head' }, el('h3', {}, title)),
      el('div', { class: 'result-body' }, ...body));
  }

  function varianceReferences(twoGroups) {
    const help = el('details', { class: 'help variance-references' },
      el('summary', {}, twoGroups ? 'Choosing Welch’s vs Student’s · published guidance' : 'Variance-test method & published sources'));
    const body = el('div', { class: 'help-body' });
    if (twoGroups) {
      ['default', 'student', 'pretest', 'limits'].forEach((key) => body.append(el('p', {}, G.VARIANCE_GUIDANCE[key])));
    }
    const ids = twoGroups ? G.VARIANCE_GUIDANCE.references : ['brownForsythe1974', 'nistLevene'];
    body.append(el('ol', { class: 'reference-list' }, ...ids.map((id) => {
      const ref = G.REFERENCES[id];
      return el('li', {}, el('a', { href: ref.url, target: '_blank', rel: 'noopener noreferrer' }, ref.label));
    })));
    help.append(body);
    return help;
  }
  function updateVarianceChoice(panel, selected) {
    const warning = $('.variance-choice', panel);
    if (warning) {
      warning.hidden = selected !== 'student';
      const ln = panel.dataset.lognormal === '1';
      warning.textContent = panel.dataset.status === 'unequal'
        ? (ln ? 'The lognormal t test (equal geometric SDs) is selected, but this diagnostic finds evidence of different geometric SDs. The lognormal Welch’s test is recommended. Your selection has not been changed.'
          : 'Student’s is selected, but this diagnostic finds evidence of unequal variances. Welch’s is recommended. Your selection has not been changed.')
        : (ln ? 'The lognormal t test (equal geometric SDs) is selected. A nonsignificant or unavailable spread check does not justify assuming equal geometric SDs; use an independently justified equal-spread model. Your selection has not been changed.'
          : 'Student’s is selected. A nonsignificant or unavailable variance check does not justify pooling variances; use an independently justified equal-variance model. Your selection has not been changed.');
    }
  }
  // lognormal (project version 26): `groups` hold the logarithms, so the spreads compared are the geometric SDs.
  function varianceAssessment(groups, { selected, report = false, lognormal = false } = {}) {
    const r = T.brownForsythe(groups);
    const twoGroups = groups.length === 2;
    const status = r.error ? 'unavailable' : r.p < 0.05 ? 'unequal' : 'inconclusive';
    const panel = el('section', { class: 'variance-check', 'aria-label': 'Variance diagnostic', 'data-status': status },
      el('h4', {}, lognormal ? 'Spread check on the logarithms · Brown–Forsythe' : 'Variance check · Brown–Forsythe'),
      el('div', { class: 'note' }, lognormal ? 'Median-centered Levene’s test on the logarithms · H₀: equal geometric SDs · α = 0.05' : 'Median-centered Levene’s test · H₀: equal population variances · α = 0.05'));
    if (lognormal) panel.dataset.lognormal = '1';
    const summary = el('table', { class: 'stats variance-summary' },
      el('thead', {}, el('tr', {}, ...(lognormal ? ['Group', 'n', 'Geometric SD', 'Variance of the logarithms'] : ['Group', 'n', 'SD', 'Sample variance']).map((label) => el('th', {}, label)))));
    summary.append(el('tbody', {}, ...groups.map((group, i) => el('tr', {},
      el('td', {}, group.name), el('td', { class: 'num' }, r.ns[i]),
      el('td', { class: 'num' }, num(lognormal ? Math.exp(r.sds[i]) : r.sds[i])), el('td', { class: 'num' }, num(r.variances[i]))))));
    panel.append(el('div', { class: 'variance-table-wrap' }, summary));
    if (r.error) {
      panel.append(el('p', { class: 'variance-status unavailable', role: 'status' }, 'Variance check unavailable: ' + r.error));
    } else {
      panel.dataset.p = r.p;
      panel.append(el('p', { class: 'variance-stat' }, `W(${r.df1}, ${r.df2}) = ${num(r.W, 4)}; variance-test ${reportP(r.p)} (approximate F reference).`),
        el('p', { class: 'variance-status ' + status, role: 'status' }, status === 'unequal'
          ? (lognormal ? 'Evidence of different geometric SDs. Do not assume they are equal.' : 'Evidence of different population spreads. Do not assume equal variances.')
          : (lognormal ? 'No clear evidence of different geometric SDs. This does not establish that they are equal.' : 'No clear evidence of different spreads. This does not establish equal variances.')));
    }
    panel.append(el('p', { class: 'note' }, 'This spread diagnostic has an approximate p-value and can have low power in small samples. Different distribution shapes can affect its interpretation; inspect the data plot.'));
    if (twoGroups) {
      panel.append(lognormal
        ? el('p', { class: 'variance-advice' }, el('b', {}, 'Which lognormal t test? '), 'Both compare geometric means. Prefer the lognormal Welch’s test unless equal geometric SDs are justified independently—not just by a nonsignificant spread test.')
        : el('p', { class: 'variance-advice' }, el('b', {}, 'Which t test? '), 'Both are unpaired tests. Prefer Welch’s unless equal population variances are justified independently—not just by a nonsignificant variance test.'),
        el('p', { class: 'variance-choice', hidden: true, role: 'status' }));
      if (selected) updateVarianceChoice(panel, selected);
    } else if (groups.length > 2) {
      panel.append(el('p', { class: 'variance-advice' }, 'This is an omnibus spread diagnostic, not a test of means or a pairwise comparison. For 3+ independent means with uncertain variances, consider Welch’s ANOVA.'));
    }
    if (report && !r.error && lognormal) panel.append(apaLine(`The Brown–Forsythe test on the logarithms (median-centered Levene) gave W(${r.df1}, ${r.df2}) = ${num(r.W, 3)}, ${reportP(r.p)} (approximate F reference). ${status === 'unequal' ? 'There was evidence of different geometric SDs.' : 'There was insufficient evidence of different geometric SDs; this does not establish that they are equal.'}`));
    else if (report && !r.error) panel.append(apaLine(`The Brown–Forsythe test for equality of variances (median-centered Levene) gave W(${r.df1}, ${r.df2}) = ${num(r.W, 3)}, ${reportP(r.p)} (approximate F reference). ${status === 'unequal' ? 'There was evidence of different population spreads.' : 'There was insufficient evidence of different population spreads; this does not establish equal variances.'}`));
    panel.append(varianceReferences(twoGroups));
    return panel;
  }

  // Reduce a grouped (two-way) table to named value-sets for column-style
  // diagnostics (normality / outliers / descriptives). With replicates each
  // row×column cell is its own experimental group; without replicates each
  // dataset column is pooled across its rows.
  function groupedUnits(table) {
    const cm = table.cellsMatrix();
    const out = [];
    if (table.nsub > 1) {
      for (let j = 0; j < cm.colNames.length; j++)
        for (let i = 0; i < cm.rowNames.length; i++) {
          const vals = cm.cells[i][j];
          if (vals && vals.length) out.push({ name: cm.colNames[j] + ' · ' + cm.rowNames[i], values: vals.slice() });
        }
    } else {
      for (let j = 0; j < cm.colNames.length; j++) {
        const vals = [];
        for (let i = 0; i < cm.rowNames.length; i++) { const c = cm.cells[i][j]; if (c && c.length) vals.push(c[0]); }
        if (vals.length) out.push({ name: cm.colNames[j], values: vals });
      }
    }
    return out;
  }
  function groupedUnitNote(table) {
    if (table.type !== 'grouped') return null;
    return el('div', { class: 'note' }, table.nsub > 1
      ? 'Grouped table — each column × row cell (its replicate subcolumns) is analyzed as one group.'
      : 'Grouped table — each dataset column is analyzed as one group (values pooled across rows).');
  }

  // Match the nonempty groups without dropping blank rows within paired columns.
  function rawColumnGroups(table) {
    return table.columns.map((_, i) => table.rawColumn(i)).filter((raw) => T.clean(raw).length > 0);
  }

  // ---------- Remove outlier (Grubbs sheet → a new table) ----------
  // The Grubbs test's own fixed level (N.grubbs: isOutlier is p < 0.05).
  const OUTLIER_ALPHA = 0.05;
  // The groups compute() tests (labeledGroups / groupedUnits), each with the sheet cell
  // [row, column] behind every value, so the value the test picked is the cell blanked.
  function outlierUnits(table) {
    const out = [];
    if (table.type === 'column') {
      table.columns.forEach((c, ci) => {
        const cells = [];
        table.rawColumn(ci).forEach((v, r) => { if (v !== '' && !Number.isNaN(Number(v))) cells.push([r, ci]); });
        if (cells.length) out.push({ name: c.name, cells });
      });
    } else if (table.type === 'grouped') {
      const g = table.subcolumnGrid();
      const unit = (name, cells) => { if (cells.length) out.push({ name, cells }); };
      if (table.nsub > 1) {
        for (let j = 0; j < g.colNames.length; j++)
          for (let i = 0; i < g.rowNames.length; i++) unit(g.colNames[j] + ' · ' + g.rowNames[i], g.grid[i][j].flatMap((v, s) => (v == null ? [] : [[g.rowIndex[i], j * g.nsub + s]])));
      } else {
        for (let j = 0; j < g.colNames.length; j++) unit(g.colNames[j], g.rowNames.flatMap((_, i) => (g.grid[i][j][0] == null ? [] : [[g.rowIndex[i], j]])));
      }
    }
    return out;
  }
  // Per tested group, the significant outliers with their cells: the test is re-run as the
  // sheet runs it (N.grubbs once, or N.grubbsIterative's removal loop), so no number differs.
  function outlierFindings(table, iterative) {
    const groups = table.type === 'column' ? table.labeledGroups() : table.type === 'grouped' ? groupedUnits(table) : [];
    const units = outlierUnits(table);
    return groups.map((g, k) => {
      const unit = units[k], removed = [];
      // The cells must give back exactly the values the test saw, or nothing is offered.
      const aligned = unit && unit.name === g.name && unit.cells.length === g.values.length && unit.cells.every(([r, c], i) => Number(table.rows[r][c]) === g.values[i]);
      if (!aligned) return { group: g.name, removed };
      const a = g.values.slice(), cells = unit.cells.slice();
      while (a.length >= 3) {
        const t = N.grubbs(a);
        if (!(t.p < OUTLIER_ALPHA)) break;
        const [row, col] = cells[t.idx];
        const sampleId = table.type === 'column' && table.hasSampleIds() ? table.getSampleId(row).trim() : '';
        removed.push({ row, col, record: Object.assign({ group: g.name, value: t.value, G: t.G, Gcrit: t.Gcrit, p: t.p, n: t.n }, sampleId ? { sampleId } : {}) });
        if (!iterative) break;
        a.splice(t.idx, 1); cells.splice(t.idx, 1);
      }
      return { group: g.name, removed };
    });
  }
  // A table's analyses and graphs recreated on a copy of it (its name plus `suffix`); `skip`
  // leaves a result out. Graphs keep their styling: a clone of each spec, whose data fields the
  // recompute replaces exactly as a data edit does (refreshLinkedGraphs).
  function copyDerived(source, copy, suffix, skip = () => false) {
    const graphCopies = new Map(), resultCopies = new Map(), resultNames = new Set(), graphNames = new Set();
    const copyGraph = (g, resultId) => {
      const name = uniqueName(g.name + suffix, graphNames); graphNames.add(name);
      const c = { id: freshId('gr_'), name, tableId: copy.id, resultId, spec: structuredClone(g.spec) };
      if (c.resultId === undefined) delete c.resultId;
      if (hasStyleLog(g)) c.styleLog = structuredClone(g.styleLog);
      graphCopies.set(g.id, c);
      return c;
    };
    App.results.filter((r) => r.tableId === source.id && r.spec && !skip(r)).forEach((r) => {
      const name = uniqueName(r.name + suffix, resultNames); resultNames.add(name);
      const result = { id: freshId('res_'), name, tableId: copy.id, html: null, kind: r.kind, spec: structuredClone(r.spec) };
      if (r.cols) result.cols = structuredClone(r.cols); // the copy's columns have the ids of the columns they copy
      linkedGraphsFor(r).forEach((g) => { const c = copyGraph(g, result.id); if (g.id === r.graphId) result.graphId = c.id; });
      App.results.push(result); resultCopies.set(r.id, result.id);
    });
    // Tests shown with a graph's own analysis: the copies of those that were copied.
    graphCopies.forEach((c, id) => {
      const also = (App.graphs.find((g) => g.id === id).alsoResultIds || []).map((rid) => resultCopies.get(rid)).filter(Boolean);
      if (also.length) c.alsoResultIds = also;
    });
    App.graphs.filter((g) => g.tableId === source.id && !resultForGraph(g)).forEach((g) => copyGraph(g, undefined));
    App.graphs.filter((g) => graphCopies.has(g.id)).forEach((g) => App.graphs.push(graphCopies.get(g.id)));
    refreshLinkedGraphs(copy);
  }
  // A copy of the table with the chosen groups' outliers blanked, its analyses (except outlier
  // tests) and graphs recreated on it, filed under the original's figure. The original is not
  // changed, and the copy does not follow later edits to it.
  function removeOutliers(source, iterative, picks) {
    if (tableById(source.id) !== source) return;
    const findings = outlierFindings(source, iterative);
    const chosen = picks.map(([k, name]) => (findings[k] && findings[k].group === name && findings[k].removed.length ? findings[k] : null));
    if (!chosen.length || chosen.includes(null)) { toast('The data changed. Open the outlier test again to see what it finds now.'); return; }
    const entry = navModel().byTable.get(source.id);
    const figureId = !entry ? null : entry.placed.length ? entry.placed[0].figureId : entry.planned ? entry.planned.figureId : null;
    const suffix = ' (outlier removed)';
    const rec = structuredClone(tableRecord(source));
    rec.id = freshId('tbl_');
    rec.name = uniqueName(source.name + suffix, new Set(App.tables.map((t) => t.name)));
    delete rec.logOf; // the copy of a log table keeps its values and does not follow the original
    const removed = chosen.flatMap((f) => f.removed);
    removed.forEach((x) => { rec.rows[x.row][x.col] = ''; });
    rec.outlierRemoval = { sourceTableId: source.id, sourceName: source.name, test: 'grubbs', iterative, alpha: OUTLIER_ALPHA, removed: removed.map((x) => x.record) };
    const copy = D.fromJSON(rec);
    App.tables.splice(App.tables.indexOf(source) + 1, 0, copy);
    copyDerived(source, copy, suffix, (r) => r.spec.kind === 'grubbs');
    if (figureId) App.navPlans[copy.id] = figureId;
    setActive('data', copy.id);
    saveState();
    toast('Made “' + copy.name + '” without ' + removed.map((x) => num(x.record.value)).join(', ') + '. The original is unchanged.', 6000);
  }
  // Hover text of the ⚠ on views of a table made by Remove outlier.
  function outlierFlagText(rec) {
    const head = (rec.removed.length > 1 ? 'Outliers removed: ' : 'Outlier removed: ') + rec.removed.map((r) => num(r.value) + ' (' + r.group + ')').join('; ') +
      ", Grubbs' test, α = " + num(rec.alpha) + '.';
    const source = tableById(rec.sourceTableId);
    if (!source) return head + ' Original data: “' + rec.sourceName + '”. The original table was deleted.';
    const entry = navModel().byTable.get(source.id);
    const figure = entry && (entry.placed[0] || entry.planned);
    return head + ' Original data: “' + source.name + '”' + (figure ? ', in ' + figure.name : '') + '.';
  }
  // The ⚠ at the right end of a data, result or graph view's top bar; null for other tables.
  function outlierFlag(tableId) {
    const t = tableById(tableId), rec = t && t.outlierRemoval;
    if (!rec) return null;
    const text = outlierFlagText(rec), gone = !tableById(rec.sourceTableId);
    return el('button', { type: 'button', id: 'outlier-flag', class: 'outlier-flag', title: text, 'aria-label': text, 'aria-disabled': gone ? 'true' : null,
      onclick: () => { if (tableById(rec.sourceTableId)) setActive('data', rec.sourceTableId); } }, '⚠\uFE0E'); // text, not emoji: takes the amber colour
  }

  // ---------- Combine data (js/combine.js; the dialog is js/combine-ui.js) ----------
  // Two or more Column tables brought together in a new table and graph. The tables combined
  // are never changed. The new table is a copy: its record (table.combinedFrom, project
  // version 20) holds each source as it was, so MinaStat can say when one has changed since,
  // rebuild the table from them, and tell which of its cells were edited by hand.
  // Decision: .hermes/verification/combine-data/decision.md.
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function today() { const d = new Date(), two = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }
  function dayText(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso); return m && MONTHS[m[2] - 1] ? Number(m[3]) + ' ' + MONTHS[m[2] - 1] + ' ' + m[1] : iso; }
  const quoted = (name) => '“' + name + '”';
  function combinedStatus(table) { return CombineData.status(table.combinedFrom, tableById); }
  // The source tables by the names they have now (a deleted one keeps the name it had).
  function combinedSourceNames(rec) { return rec.sources.map((s) => (tableById(s.tableId) || s).name); }
  function figureOfTable(tableId) {
    const entry = navModel().byTable.get(tableId);
    return !entry ? null : entry.placed.length ? entry.placed[0].figureId : entry.planned ? entry.planned.figureId : null;
  }
  // The graph that shows a table: one of `prefer` first, then its own table graph, then any other.
  function graphOfTable(tableId, prefer = []) {
    const mine = App.graphs.filter((g) => g.tableId === tableId && g.spec && !g.spec.unavailable);
    return mine.find((g) => prefer.includes(g.id)) || mine.find((g) => !resultForGraph(g)) || mine[0] || null;
  }
  // What the new graph takes from the graphs of the tables combined: each group's colour, and
  // the y-axis title, error bars, points and chart type where every one of those graphs agrees.
  // yLabels lists the y-axis titles in use, so the dialog can say when they differ.
  function combinedLook(settings, built, tableIds, prefer) {
    const graphs = tableIds.map((id) => graphOfTable(id, prefer)), drawn = graphs.filter(Boolean), opts = {};
    const optsOf = (g) => g.spec.opts || {};
    ['yLabel', 'errorType', 'showPoints'].forEach((key) => {
      const values = drawn.map((g) => optsOf(g)[key]);
      if (values.length && values[0] !== undefined && values.every((v) => v === values[0])) opts[key] = values[0];
    });
    const colorOf = (si, ci) => { const c = graphs[si] && optsOf(graphs[si]).colors; return Array.isArray(c) && c.length ? c[ci % c.length] : Charts.PALETTE[ci % Charts.PALETTE.length]; };
    if (built.type === 'column') opts.colors = built.columns.map((c) => colorOf(c.source, c.column));
    else if (built.parts) opts.colors = groupedColors(settings, built, tableIds, colorOf);
    else if (settings.xAxis === 'tables' && graphs[0] && Array.isArray(optsOf(graphs[0]).colors)) opts.colors = built.groupNames.map((_, ci) => colorOf(0, ci));
    const types = drawn.map((g) => g.spec.chartType);
    const chartType = built.type === 'column' && types.length && types.every((t) => t === types[0]) && ['bar', 'dot', 'box'].includes(types[0]) ? types[0] : null;
    return { opts, chartType, yLabels: Array.from(new Set(drawn.map((g) => optsOf(g).yLabel).filter((v) => typeof v === 'string' && v.trim()))) };
  }
  // A Grouped table's own index of the group a Grouped source lists at `i` (the source leaves out groups with no data).
  function ownGroupIndex(table, i) {
    const n = table.nsub, used = table.groupNames.map((_, g) => g)
      .filter((g) => table.rows.some((r) => Array.from({ length: n }, (_, k) => r[g * n + k]).some((v) => v != null && String(v).trim() !== '')));
    return used[i] == null ? i : used[i];
  }
  // Colours of a table combined from Grouped tables (R22). addGroups: each group keeps the colour it has on
  // its own table's graph; addRows: the groups take the first table's graph colours. A colour an earlier
  // group already has gives way to the first palette colour not in use, so no two groups look alike.
  function groupedColors(settings, built, tableIds, colorOf) {
    const tables = tableIds.map(tableById), first = tables[0] && CombineData.source(tables[0]);
    const wanted = built.groupNames.map((name, j) => {
      if (settings.arrangement === 'addGroups') { const p = built.parts[j]; return colorOf(p.source, ownGroupIndex(tables[p.source], p.column)); }
      const at = first ? first.groupNames.indexOf(name) : -1;
      return at < 0 ? null : colorOf(0, ownGroupIndex(tables[0], at));
    });
    const used = [];
    return wanted.map((c) => {
      const same = (x) => used.some((u) => String(u).toLowerCase() === String(x).toLowerCase());
      const pick = c && !same(c) ? c : Charts.PALETTE.find((x) => !same(x)) || c || Charts.PALETTE[0];
      used.push(pick);
      return pick;
    });
  }
  // A table object holding what CombineData.build gives.
  // `idsFrom`: the columns of the table this one is rebuilt from, when it is a new table (Update a copy instead).
  function fillFromBuilt(table, built, idsFrom) {
    table.type = built.type;
    if (built.type === 'grouped') {
      table.columns = []; table.groupNames = built.groupNames.slice(); table.nsub = built.nsub; table.rowTitles = built.rowTitles.slice();
      table.rows = built.rows.map((r) => r.slice()); table.sampleIds = [];
      return table;
    }
    delete table.groupNames; delete table.nsub; delete table.rowTitles;
    const before = idsFrom || table.columns;
    table.setColumns(built.columns.map((c) => c.name));
    carryColumnIds(before, table.columns); // analyses of the table go on meaning the same groups
    // Rows of different tables are not matched, so sample IDs are not carried over.
    table.rows = built.rows.map((r) => r.slice()); table.sampleIds = [];
    table.ensureRows(8);
    return table;
  }
  function combinedSpec(table, look, title) {
    const spec = makeQuickGraphSpec(table);
    Object.assign(spec.opts, look.opts, title === undefined ? {} : { title });
    if (look.chartType) spec.chartType = look.chartType;
    return spec;
  }
  function combineSources(tableIds) {
    const tables = tableIds.map(tableById);
    if (tables.length < 2 || new Set(tableIds).size !== tableIds.length || tables.some((t) => CombineData.refusal(t))) throw new Error('Choose two or more Column tables, or two or more Grouped tables, that hold data.');
    if (new Set(tables.map(CombineData.kind)).size > 1) throw new Error('Column and Grouped tables cannot be combined with each other.');
    return tables;
  }
  // The new table and its graph. Nothing else in the project is changed.
  function createCombined({ settings, tableIds, name, prefer = [] }) {
    const tables = combineSources(tableIds), sources = tables.map(CombineData.source), built = CombineData.build(settings, sources);
    const table = fillFromBuilt(new D.DataTable(built.type), built);
    table.name = uniqueName(String(name || '').trim() || CombineData.autoName(sources.map((x) => x.name)), new Set(App.tables.map((t) => t.name)));
    table.combinedFrom = CombineData.record(settings, sources, today());
    // The “Your data” answers come along only when every source table has the same ones.
    const shared = CombineData.sharedDesign(tables);
    if (shared) table.design = shared;
    App.tables.splice(Math.max(...tables.map((t) => App.tables.indexOf(t))) + 1, 0, table);
    // Filed under the figure of the first source that has one, as Remove outlier files its copy.
    const figureId = tableIds.map(figureOfTable).find(Boolean);
    if (figureId) App.navPlans[table.id] = figureId;
    const graph = { id: freshId('gr_'), name: table.name, tableId: table.id, spec: combinedSpec(table, combinedLook(settings, built, tableIds, prefer)) };
    App.graphs.push(graph);
    clearNavPicks();
    renderNavigator(); saveState();
    return { table, graph };
  }
  // What the Combine dialog asks of the app.
  const combineHost = {
    tables: () => App.tables.map((t) => {
      const figureId = figureOfTable(t.id), figure = figureId && App.figures.find((f) => f.id === figureId), refusal = CombineData.refusal(t);
      const src = refusal ? null : CombineData.source(t), kind = CombineData.kind(t);
      return Object.assign({ id: t.id, name: t.name, kind, refusal, folder: figure ? figure.name : null, groups: !src ? [] : kind === 'grouped' ? src.groupNames : src.columns, combined: !!t.combinedFrom },
        kind === 'grouped' ? { rows: src ? src.rowTitles : [] } : {});
    }),
    hasFigures: () => App.figures.length > 0,
    source: (id) => CombineData.source(tableById(id)),
    suggestName: (ids) => uniqueName(CombineData.autoName(ids.map((id) => tableById(id).name)), new Set(App.tables.map((t) => t.name))),
    // The graph the new table would get, drawn by the chart code itself, and the y-axis titles of the graphs it comes from.
    preview(settings, tableIds, prefer) {
      const built = CombineData.build(settings, combineSources(tableIds).map(CombineData.source));
      const look = combinedLook(settings, built, tableIds, prefer);
      return { svg: buildSVG(combinedSpec(fillFromBuilt(new D.DataTable(built.type), built), look, '')), yLabels: look.yLabels, colors: look.opts.colors || null, built };
    },
    create: finishCombine,
  };
  function openCombine(tableIds, origin) {
    UiControls.closeAll();
    CombineUI.open(combineHost, { tableIds: tableIds.filter((id, i) => tableIds.indexOf(id) === i && !CombineData.refusal(tableById(id))), origin });
  }
  // The top-bar button: the tables picked in the sidebar, or the one open.
  function combineFromSelection() {
    const active = activeObj(), own = App.active && (App.active.view === 'data' ? App.active.id : active && active.tableId);
    openCombine(App.navPicked.size ? App.tables.filter((t) => App.navPicked.has(t.id)).map((t) => t.id) : own ? [own] : [], { mode: 'analysis' });
  }
  function finishCombine({ settings, tableIds, name }) {
    const { table, graph } = createCombined({ settings, tableIds, name, prefer: [] });
    setActive('graph', graph.id); toast('Made ' + quoted(table.name) + '. The original tables are unchanged.', 6000);
    return { table, graph };
  }
  // ----- picking tables in the sidebar -----
  function syncCombinePicks() {
    const count = $('#combine-count');
    if (count) count.textContent = App.navPicked.size > 1 ? App.navPicked.size + ' tables selected' : '';
  }
  function clearNavPicks() { if (App.navPicked.size) { App.navPicked.clear(); renderNavigator(); } syncCombinePicks(); }
  function toggleNavPick(id) {
    // The first pick also takes the table that is open, so ⌘-clicking one more table gives two.
    const open = App.active && App.active.view === 'data' ? App.active.id : null;
    if (!App.navPicked.size && open && open !== id) App.navPicked.add(open);
    if (App.navPicked.has(id)) App.navPicked.delete(id); else App.navPicked.add(id);
    renderNavigator(); syncCombinePicks();
  }
  // ----- a combined table's ⚠, its warning and Update -----
  function combinedFlagText(table) {
    const rec = table.combinedFrom, status = combinedStatus(table), gone = status.missing.map(quoted);
    return 'Combined from ' + CombineData.list(combinedSourceNames(rec).map(quoted)) + ' on ' + dayText(rec.at) + (rec.updated ? ' (last update)' : '') +
      '. It is a copy: later edits to those tables reach it only when you choose Update from sources.' +
      (gone.length ? ' ' + CombineData.list(gone) + (gone.length > 1 ? ' are' : ' is') + ' no longer in the project as ' + (CombineData.kind(rec.sources[0]) === 'grouped' ? 'Grouped' : 'Column') + ' data, so the values saved with this table stand in.' : '') +
      (status.outOfDate ? ' Its source tables have changed since.' : status.changes.length ? ' Its source tables have changed since; you chose to keep it as it is.' : '');
  }
  // The ⚠ at the right end of a data, result or graph view's top bar; null for other tables.
  function combinedFlag(tableId) {
    const table = tableById(tableId), rec = table && table.combinedFrom;
    if (!rec) return null;
    const text = combinedFlagText(table) + ' Click to open a source table.';
    return el('button', { type: 'button', id: 'combined-flag', class: 'outlier-flag combined-flag', 'data-ui-tip': text, 'aria-label': text,
      onclick: (e) => {
        const box = e.currentTarget.getBoundingClientRect(), status = combinedStatus(table);
        showContextMenu(box.left, box.bottom + 4, rec.sources.map((x) => {
          const live = tableById(x.tableId);
          return { label: 'Open ' + quoted((live || x).name), disabled: !live, title: live ? null : 'This table is no longer in the project.', onClick: () => setActive('data', x.tableId) };
        }).concat(status.outOfDate && !(App.active.view === 'data' && App.active.id === table.id) ? [{ sep: true }, { label: 'See what changed…', onClick: () => setActive('data', table.id) }] : []));
      } }, '⚠\uFE0E', el('span', { class: 'combined-flag-text' }, 'Combined from ' + rec.sources.length + ' tables'));
  }
  // The warning above a combined table's sheet once a table it came from has changed.
  function combinedBanner(table) {
    const rec = table.combinedFrom, status = rec && combinedStatus(table);
    if (!rec || !status.outOfDate) return null;
    const refusal = CombineData.updateRefusal(rec, tableById), shown = status.changes.slice(0, 5);
    return el('div', { class: 'verdict warn combined-stale', id: 'combined-stale', role: 'status' },
      el('div', { class: 'combined-stale-text' },
        el('b', {}, 'Its source tables have changed since this table was ' + (rec.updated ? 'last updated' : 'made') + ' (' + dayText(rec.at) + ').'),
        el('ul', {}, shown.map((c) => el('li', {}, c.text)), status.changes.length > shown.length ? el('li', {}, 'and ' + (status.changes.length - shown.length) + ' more') : null),
        el('div', {}, 'This table and its graphs still show the earlier values.' + (refusal ? ' ' + refusal : ''))),
      el('button', { type: 'button', class: 'btn btn-accent', id: 'combined-update', disabled: refusal ? true : null,
        'data-ui-tip': refusal || 'Update from sources: bring in the current values of the source tables. The arrangement, group names and graph styling are kept.', onclick: () => updateCombined(table) }, 'Update from sources'),
      el('button', { type: 'button', class: 'btn', id: 'combined-keep',
        'data-ui-tip': 'Keep as is: leave this table on the earlier values and hide this message until a source table changes again.', onclick: () => keepCombined(table) }, 'Keep as is'));
  }
  function keepCombined(table) {
    if (!table.combinedFrom || tableById(table.id) !== table) return;
    table.combinedFrom.kept = CombineData.signature(table.combinedFrom, tableById);
    renderNavigator(); renderContent(); saveState();
    toast('Kept as it is. The ⚠ on this table still says where its data came from.', 5000);
  }
  // how: undefined asks first when the table was edited by hand; 'here' rebuilds this table; 'copy' leaves it and makes an updated copy.
  function updateCombined(table, how) {
    const rec = table.combinedFrom;
    if (!rec || tableById(table.id) !== table) return;
    const refusal = CombineData.updateRefusal(rec, tableById);
    if (refusal) { toast(refusal, 7000); return; }
    const { edits, renames } = CombineData.handEdits(rec, table);
    if (edits.length && !how) { askCombinedUpdate(table, edits); return; }
    // A group renamed in the sheet keeps its name.
    const settings = Object.assign({}, rec, { names: Object.assign({}, rec.names, renames) });
    const sources = CombineData.freshSources(rec, tableById), built = CombineData.build(settings, sources);
    const next = Object.assign(CombineData.record(settings, sources, today()), { updated: true });
    if (how === 'copy') {
      const suffix = ' (updated)', copy = fillFromBuilt(new D.DataTable(built.type), built, table.columns);
      copy.name = uniqueName(table.name + suffix, new Set(App.tables.map((t) => t.name)));
      copy.notes = table.notes; copy.combinedFrom = next;
      const figureId = figureOfTable(table.id);
      App.tables.splice(App.tables.indexOf(table) + 1, 0, copy);
      copyDerived(table, copy, suffix);
      if (figureId) App.navPlans[copy.id] = figureId;
      setActive('data', copy.id); saveState();
      toast('Made ' + quoted(copy.name) + ' from the source tables as they are now. ' + quoted(table.name) + ' is unchanged.', 7000);
      return;
    }
    fillFromBuilt(table, built); table.combinedFrom = next;
    tableChanged(table, true);
    toast('Updated ' + quoted(table.name) + ' from its source tables.', 5000);
  }
  // Update would rebuild the table from its sources, so values typed into it since would be lost: say which, and offer a copy.
  function askCombinedUpdate(table, edits) {
    const shown = edits.slice(0, 8), go = (how) => { hideModal('modal-combine-update'); updateCombined(table, how); };
    $('#combine-update-body').replaceChildren(
      el('p', {}, quoted(table.name) + ' was edited after it was made. Updating it from its source tables replaces these edits:'),
      el('ul', { class: 'combined-edits', id: 'combine-update-edits' }, shown.map((x) => el('li', {}, x)), edits.length > shown.length ? el('li', {}, 'and ' + (edits.length - shown.length) + ' more') : null),
      el('p', { class: 'muted' }, 'Update a copy instead keeps this table as it is and makes a new one from the source tables, with its analyses and graphs.'));
    $('#combine-update-foot').replaceChildren(
      el('button', { type: 'button', class: 'btn', onclick: () => hideModal('modal-combine-update') }, 'Cancel'),
      el('span', { class: 'toolbar-spacer' }),
      el('button', { type: 'button', class: 'btn', id: 'combine-update-here', onclick: () => go('here') }, 'Update this table'),
      el('button', { type: 'button', class: 'btn btn-accent', id: 'combine-update-copy', onclick: () => go('copy') }, 'Update a copy instead'));
    showModal('modal-combine-update');
    $('#combine-update-copy').focus();
  }

  function compute(table, spec) {
    const kind = spec.kind;
    // The comparisons this analysis made, as counted from its own computed result ({ n, corrected,
    // families }): for the report text. Never saved.
    let counted = null;
    const counting = (cmp) => { counted = cmp.count || null; return cmp; };
    const alternative = spec.alternative === undefined ? 'two-sided' : spec.alternative;
    const hypothesis = () => hypothesisText(table, kind, alternative, spec.mu0 === undefined ? 0 : spec.mu0, spec.pair, spec.lognormal === true);
    const pLabel = 'P value (' + tailName(alternative) + ')';
    const reportP = (p) => `${pText(p)} (${tailName(alternative)}; H₁: ${hypothesis()})`;
    // Column groups carry their sample IDs (aligned with values) for graph point read-outs.
    const groups = table.type === 'column' ? table.labeledGroups() : (table.type === 'grouped' ? groupedUnits(table) : null);
    // A two-group test run on a wider table names its two columns (spec.pair). It tests
    // those two and its graph shows every column, with one bracket for the pair.
    const chosen = TWO_GROUP_TESTS.has(kind) && Array.isArray(spec.pair) && groups;
    const pairGone = () => { throw new Error('The two columns chosen for this test are no longer both in the table. Run the test again and choose two columns.'); };
    const pairNote = (a, b) => chosen && groups.length > 2
      ? el('div', { class: 'note pair-tested-note' }, `Only ${a.name} and ${b.name} were tested. The other columns are shown on the graph without a comparison.`) : null;
    const wrap = (title, node, graphSpec) => {
      if (DIRECTIONAL_TESTS.has(kind)) {
        const body = $('.result-body', node);
        body.prepend(el('div', { class: 'note hypothesis-note' }, `${tailName(alternative)}; H₁: ${hypothesis()}`));
        if (alternative !== 'two-sided' && ['onesample-t', 'unpaired-t', 'paired-t', 'pearson', 'spearman', 'regression'].includes(kind)) {
          body.append(el('div', { class: 'note' }, 'Confidence intervals and graph bands shown remain two-sided 95% intervals.'));
        }
      }
      // Report sentences and “Analysis choices” (M5): drawn from the table's current values and answers.
      if (graphSpec) sheetChoices(table, spec, node, counted);
      return { title, html: node, graphSpec, comparisons: counted };
    };

    if (kind === 'descriptive') {
      const gs = table.type === 'xy' ? table.columns.map((c, i) => ({ name: c.name, values: table.numColumn(i) })) : groups;
      const rows = gs.map((g) => { const d = T.describe(g.values); return { name: g.name, d }; });
      const tbl = el('table', { class: 'stats' });
      tbl.append(el('thead', {}, el('tr', {}, el('th', {}, 'Group'), ...['n', 'Mean', 'SD', 'SEM', 'Median', 'Min', 'Max', '95% CI'].map((h) => el('th', {}, h)))));
      const tb = el('tbody');
      rows.forEach((r) => tb.append(el('tr', {},
        el('td', {}, r.name),
        el('td', { class: 'num' }, r.d.n), el('td', { class: 'num' }, num(r.d.mean)), el('td', { class: 'num' }, num(r.d.sd)),
        el('td', { class: 'num' }, num(r.d.sem)), el('td', { class: 'num' }, num(r.d.median)),
        el('td', { class: 'num' }, num(r.d.min)), el('td', { class: 'num' }, num(r.d.max)),
        el('td', { class: 'num' }, `${num(r.d.ci95lo)} – ${num(r.d.ci95hi)}`))));
      tbl.append(tb);
      const node = card('Descriptive statistics', tbl,
        el('div', { class: 'section-label' }, 'Skewness & kurtosis'),
        statsTable(rows.map((r) => [r.name, `skew ${num(r.d.skewness, 3)} · kurtosis ${num(r.d.kurtosis, 3)}`])),
        groupedUnitNote(table));
      const gspec = table.type === 'xy' ? null : graphSpec('bar', groups, { title: table.name, yLabel: 'Value', errorType: 'sd' });
      return wrap('Descriptive statistics', node, gspec);
    }

    if (kind === 'onesample-t') {
      const g = groups[0]; const r = T.oneSampleT(g.values, spec.mu0, alternative);
      const node = card('One-sample t test — ' + g.name,
        hypothesisVerdict(table, spec, alternative, r.p, `The mean (${num(r.mean)}) is significantly different from ${num(r.mu0)}.`, `No significant difference from ${num(r.mu0)}.`),
        statsTable([['Mean (95% CI)', `${num(r.mean)}  (${num(r.ci95lo)} – ${num(r.ci95hi)})`], ['Hypothetical mean', num(r.mu0)], ['t', num(r.t, 4)], ['df', r.df], [pLabel, pCell(r.p)], ["Cohen's d", num(r.cohenD, 3)]]),
        apaLine(`t(${r.df}) = ${num(r.t, 3)}, ${reportP(r.p)}, d = ${num(r.cohenD, 2)}.`),
        assumptionNote(g.values));
      return wrap('One-sample t: ' + g.name, node, graphSpec('bar', groups, { title: table.name, yLabel: g.name, errorType: 'sem' }));
    }

    // Lognormal t test (project version 26): Student's or Welch's t test on the logarithms, reported
    // as geometric means and their ratio; refused on a zero or negative value.
    if (kind === 'unpaired-t' && spec.lognormal === true) {
      const pair = chosen ? testedPair(spec.pair, groups.length) : groups.length === 2 ? [0, 1] : null;
      const tested = pair ? pair.map((i) => groups[i]) : groups;
      const unavailable = (message) => ({
        title: 'Lognormal t test unavailable',
        html: card('Lognormal t test unavailable',
          el('div', { class: 'verdict warn unpaired-unavailable', role: 'status' }, message),
          el('div', { class: 'note' }, 'Selected method: ' + (spec.welch ? 'lognormal Welch’s' : 'lognormal t test, equal geometric SDs') + '; ' + tailName(alternative) + '. No P value or significance annotation is available.')),
        error: message,
      });
      if (chosen && !pair) return unavailable('Comparison unavailable: the two columns chosen for this test are no longer both in the table. Run the t test again and choose two columns.');
      if (!pair || tested.some((g) => g.values.length < 2 || g.values.some((v) => !Number.isFinite(v)))) return unavailable('Comparison unavailable: a lognormal t test requires exactly two groups with at least two finite numeric observations each.');
      const bad = nonPositiveText(tested);
      if (bad) return unavailable('Comparison unavailable: ' + bad + '. A lognormal distribution has only positive values. Choose Normal, or the Mann-Whitney test, for these data.');
      const [a, b] = tested; const r = T.lognormalT(a.values, b.values, spec.welch, alternative);
      if (![r.t, r.df, r.p, r.se, r.ci95lo, r.ci95hi].every(Number.isFinite) || r.df <= 0 || r.se <= 0 || r.p < 0 || r.p > 1) return unavailable('Comparison unavailable: the standard error, degrees of freedom, or t-test inference on the logarithms is undefined. The values within each group may all be equal.');
      const sg = [{ i: pair[0], j: pair[1], name: `${a.name} vs ${b.name}`, label: stars(r.p), p: r.p, sig: r.p < 0.05, on: true }];
      const node = card((r.welch ? 'Lognormal Welch’s t test' : 'Lognormal t test') + ` — ${a.name} vs ${b.name}`,
        hypothesisVerdict(table, spec, alternative, r.p, `The geometric means of ${a.name} and ${b.name} differ significantly.`, `No significant difference between the geometric means of ${a.name} and ${b.name}.`),
        statsTable([
          [a.name + ' geometric mean (95% CI)', `${num(r.gmean1)}  (${num(r.gm1lo)} – ${num(r.gm1hi)})  (n=${r.n1})`],
          [a.name + ' geometric SD', num(r.gsd1)],
          [b.name + ' geometric mean (95% CI)', `${num(r.gmean2)}  (${num(r.gm2lo)} – ${num(r.gm2hi)})  (n=${r.n2})`],
          [b.name + ' geometric SD', num(r.gsd2)],
          [`Ratio of geometric means ${a.name} / ${b.name} (95% CI)`, `${num(r.ratio)}  (${num(r.ci95lo)} – ${num(r.ci95hi)})`],
          ['t (on the logarithms)', num(r.t, 4)], ['df', num(r.df, r.welch ? 2 : 0)], ['P value (geometric means, ' + tailName(alternative) + ')', pCell(r.p)],
        ]),
        apaLine(`${a.name} (geometric mean = ${num(r.gmean1, 3)}, geometric SD = ${num(r.gsd1, 3)}) vs ${b.name} (geometric mean = ${num(r.gmean2, 3)}, geometric SD = ${num(r.gsd2, 3)}); ${r.welch ? 'lognormal Welch’s' : 'lognormal'} t(${num(r.df, 2)}) = ${num(r.t, 3)}, ${reportP(r.p)}; ratio of geometric means ${num(r.ratio, 3)} (95% CI ${num(r.ci95lo, 3)} to ${num(r.ci95hi, 3)}).`),
        varianceAssessment(logGroups(tested), { selected: r.welch ? 'welch' : 'student', report: true, lognormal: true }),
        lognormalAssumptionNote(a.values, b.values), pairNote(a, b));
      return wrap(`Lognormal t test: ${a.name} vs ${b.name}`, node, graphSpec('dot', groups, { title: table.name, yLabel: 'Value', errorType: 'geomean', yAxis: { log: true }, sig: sg }));
    }

    if (kind === 'unpaired-t') {
      // Without a chosen pair the test needs exactly two columns, as before.
      const pair = chosen ? testedPair(spec.pair, groups.length) : groups.length === 2 ? [0, 1] : null;
      const tested = pair ? pair.map((i) => groups[i]) : groups;
      const unavailable = (message) => ({
        title: 'Unpaired t test unavailable',
        html: card('Unpaired t test unavailable',
          el('div', { class: 'verdict warn unpaired-unavailable', role: 'status' }, message),
          el('div', { class: 'note' }, 'Selected method: ' + (spec.welch ? 'Welch’s' : 'Student’s pooled') + '; ' + tailName(alternative) + '. No mean-test p-value or significance annotation is available.'),
          varianceAssessment(tested, { selected: spec.welch ? 'welch' : 'student' })),
        error: message,
      });
      if (chosen && !pair) return unavailable('Mean comparison unavailable: the two columns chosen for this test are no longer both in the table. Run the t test again and choose two columns.');
      if (!pair || tested.some((g) => g.values.length < 2 || g.values.some((v) => !Number.isFinite(v)))) return unavailable('Mean comparison unavailable: an unpaired t test requires exactly two groups with at least two finite numeric observations each.');
      const [a, b] = tested; const r = T.unpairedT(a.values, b.values, spec.welch, alternative);
      if (![r.t, r.df, r.p, r.se, r.ci95lo, r.ci95hi].every(Number.isFinite) || r.df <= 0 || r.se <= 0 || r.p < 0 || r.p > 1) return unavailable('Mean comparison unavailable: the standard error, degrees of freedom, or t-test inference is undefined. Both groups may have zero spread, or the values may exceed the numerical range.');
      const sg = [{ i: pair[0], j: pair[1], name: `${a.name} vs ${b.name}`, label: stars(r.p), p: r.p, sig: r.p < 0.05, on: true }];
      const node = card(r.test + ` — ${a.name} vs ${b.name}`,
        hypothesisVerdict(table, spec, alternative, r.p, `${a.name} and ${b.name} differ significantly.`, `No significant difference between ${a.name} and ${b.name}.`),
        statsTable([
          [a.name + ' (mean ± SD)', `${num(r.mean1)} ± ${num(r.sd1)}  (n=${r.n1})`],
          [b.name + ' (mean ± SD)', `${num(r.mean2)} ± ${num(r.sd2)}  (n=${r.n2})`],
          ['Difference (95% CI)', `${num(r.diff)}  (${num(r.ci95lo)} – ${num(r.ci95hi)})`],
          ['t', num(r.t, 4)], ['df', num(r.df, r.welch ? 2 : 0)], ['P value (means, ' + tailName(alternative) + ')', pCell(r.p)], ["Cohen's d", num(r.cohenD, 3)],
        ]),
        apaLine(`${a.name} (M = ${num(r.mean1, 3)}, SD = ${num(r.sd1, 3)}) vs ${b.name} (M = ${num(r.mean2, 3)}, SD = ${num(r.sd2, 3)}); ${r.welch ? 'Welch’s' : 'Student’s pooled'} t(${num(r.df, 2)}) = ${num(r.t, 3)}, ${reportP(r.p)}, d = ${num(r.cohenD, 2)}.`),
        varianceAssessment(tested, { selected: r.welch ? 'welch' : 'student', report: true }),
        assumptionNote(a.values, b.values), pairNote(a, b));
      return wrap(`t test: ${a.name} vs ${b.name}`, node, graphSpec('bar', groups, { title: table.name, yLabel: 'Value', errorType: 'sem', sig: sg }));
    }

    if (kind === 'variance') {
      if (table.type !== 'column') throw new Error('The variance diagnostic requires a Column table with independent groups.');
      return wrap('Brown–Forsythe variance test', card('Brown–Forsythe variance test', varianceAssessment(groups, { report: true })));
    }

    if (kind === 'paired-t') {
      const pair = chosen ? testedPair(spec.pair, groups.length) || pairGone() : [0, 1];
      const raw = rawColumnGroups(table), a = groups[pair[0]], b = groups[pair[1]], rawA = raw[pair[0]], rawB = raw[pair[1]];
      const r = T.pairedT(rawA, rawB, alternative);
      const node = card('Paired t test — ' + a.name + ' vs ' + b.name,
        hypothesisVerdict(table, spec, alternative, r.p, 'The paired difference is statistically significant.', 'No significant paired difference.'),
        statsTable([['Mean difference (95% CI)', `${num(r.meanDiff)}  (${num(r.ci95lo)} – ${num(r.ci95hi)})`], ['SD of differences', num(r.sdDiff)], ['n pairs', r.n], ['t', num(r.t, 4)], ['df', r.df], [pLabel, pCell(r.p)], ["Cohen's dz", num(r.cohenDz, 3)]]),
        apaLine(`t(${r.df}) = ${num(r.t, 3)}, ${reportP(r.p)}, dz = ${num(r.cohenDz, 2)}.`), pairNote(a, b));
      // Every column with a bracket when the pair was chosen from a wider table; otherwise before–after lines.
      const gspec = chosen && groups.length > 2
        ? graphSpec('bar', groups, { title: table.name, yLabel: 'Value', errorType: 'sem', sig: [{ i: pair[0], j: pair[1], name: `${a.name} vs ${b.name}`, label: stars(r.p), p: r.p, sig: r.p < 0.05, on: true }] })
        : graphSpec('paired', groups, Object.assign({ title: table.name, yLabel: 'Value', labelA: a.name, labelB: b.name, colA: rawA, colB: rawB }, rowIdsOpt(table)));
      return wrap(`Paired t: ${a.name} vs ${b.name}`, node, gspec);
    }

    // Mann-Whitney with the Lognormal option (project version 26): the same U and P, plus the
    // Hodges–Lehmann ratio between the groups; refused on a zero or negative value.
    if (kind === 'mannwhitney' && spec.lognormal === true) {
      const pair = chosen ? testedPair(spec.pair, groups.length) || pairGone() : [0, 1];
      const a = groups[pair[0]], b = groups[pair[1]], bad = nonPositiveText([a, b]);
      if (bad) {
        const message = 'Comparison unavailable: ' + bad + '. A lognormal distribution has only positive values. Run the Mann-Whitney test with “Not assumed” for these data.';
        return { title: 'Mann-Whitney (lognormal) unavailable', html: card('Mann-Whitney (lognormal) unavailable', el('div', { class: 'verdict warn', role: 'status' }, message),
          el('div', { class: 'note' }, 'No P value, ratio or significance annotation is shown while the analysis assumes lognormal data.')), error: message };
      }
      const r = T.mannWhitney(a.values, b.values, alternative), h = T.hodgesLehmannRatio(a.values, b.values);
      const level = h.error || h.unbounded ? '95%' : (100 * h.level).toFixed(1).replace(/\.0$/, '') + '%';
      const ratioName = `Ratio ${a.name} / ${b.name}, Hodges–Lehmann`;
      const ratioRow = h.error ? [ratioName, 'unavailable: ' + h.error]
        : h.unbounded ? [ratioName, `${num(h.ratio)}  (no finite 95% CI with ${h.n1} and ${h.n2} values)`]
          : [ratioName + ` (${level} CI)`, `${num(h.ratio)}  (${num(h.lo)} – ${num(h.hi)})`];
      const node = card('Mann-Whitney U test (lognormal) — ' + a.name + ' vs ' + b.name,
        hypothesisVerdict(table, spec, alternative, r.p, `${a.name} and ${b.name} differ significantly.`, `No significant difference between ${a.name} and ${b.name}.`),
        statsTable([[alternative === 'two-sided' ? 'Mann-Whitney U' : 'Mann-Whitney U (first group)', num(alternative === 'two-sided' ? r.U : r.U1, 1)], ['Sum of ranks', `${num(r.R1, 1)} / ${num(r.R2, 1)}`], ['Median ' + a.name, num(T.describe(a.values).median)], ['Median ' + b.name, num(T.describe(b.values).median)], ratioRow, ['Method', r.method], [pLabel, pCell(r.p)]]),
        apaLine(`U = ${num(alternative === 'two-sided' ? r.U : r.U1, 1)}, ${reportP(r.p)}` + (h.error || h.unbounded ? '.' : `; Hodges–Lehmann ratio ${a.name} / ${b.name} = ${num(h.ratio, 3)} (${level} CI ${num(h.lo, 3)} to ${num(h.hi, 3)}).`)),
        el('div', { class: 'note' }, r.method.startsWith('exact') ? 'Exact p-value' + (r.hasTies ? ' (tied values included).' : '.') : 'Sample too large for an exact p-value: normal approximation with continuity correction' + (r.hasTies ? ' and tie correction.' : '.')),
        el('div', { class: 'note lognormal-ratio-note' }, 'Lognormal option: the P value is the Mann-Whitney P of the values themselves; taking logarithms would not change it, because it keeps the order of the values. The ratio is the median of the ratios between each value of ' + a.name + ' and each value of ' + b.name
          + (h.error ? '.' : h.unbounded ? '; with this few values, no interval narrower than 0 to ∞ reaches 95%.'
            : '; its interval comes from the ' + (h.method === 'exact' ? 'exact Mann-Whitney distribution' : 'normal approximation to the Mann-Whitney distribution') + (h.level > 0.9505 ? ' and covers ' + level + ', the nearest level at or above 95% that ranks can give.' : '.'))),
        pairNote(a, b));
      return wrap(`Mann-Whitney (lognormal): ${a.name} vs ${b.name}`, node, graphSpec('dot', groups, { title: table.name, yLabel: 'Value', errorType: 'geomean', yAxis: { log: true }, sig: [{ i: pair[0], j: pair[1], name: `${a.name} vs ${b.name}`, label: stars(r.p), p: r.p, sig: r.p < 0.05, on: true }] }));
    }

    if (kind === 'mannwhitney') {
      const pair = chosen ? testedPair(spec.pair, groups.length) || pairGone() : [0, 1];
      const a = groups[pair[0]], b = groups[pair[1]]; const r = T.mannWhitney(a.values, b.values, alternative);
      const node = card('Mann-Whitney U test — ' + a.name + ' vs ' + b.name,
        hypothesisVerdict(table, spec, alternative, r.p, `${a.name} and ${b.name} differ significantly.`, `No significant difference between ${a.name} and ${b.name}.`),
        statsTable([[alternative === 'two-sided' ? 'Mann-Whitney U' : 'Mann-Whitney U (first group)', num(alternative === 'two-sided' ? r.U : r.U1, 1)], ['Sum of ranks', `${num(r.R1, 1)} / ${num(r.R2, 1)}`], ['Median ' + a.name, num(T.describe(a.values).median)], ['Median ' + b.name, num(T.describe(b.values).median)], ['Method', r.method], [pLabel, pCell(r.p)]]),
        apaLine(`U = ${num(alternative === 'two-sided' ? r.U : r.U1, 1)}, ${reportP(r.p)}.`),
        el('div', { class: 'note' }, r.method.startsWith('exact') ? 'Exact p-value' + (r.hasTies ? ' (tied values included).' : '.') : 'Sample too large for an exact p-value: normal approximation with continuity correction' + (r.hasTies ? ' and tie correction.' : '.')),
        pairNote(a, b));
      return wrap(`Mann-Whitney: ${a.name} vs ${b.name}`, node, graphSpec('dot', groups, { title: table.name, yLabel: 'Value', errorType: 'none', sig: [{ i: pair[0], j: pair[1], name: `${a.name} vs ${b.name}`, label: stars(r.p), p: r.p, sig: r.p < 0.05, on: true }] }));
    }

    if (kind === 'wilcoxon') {
      const oneSample = groups.length === 1 && !chosen;
      const pair = chosen ? testedPair(spec.pair, groups.length) || pairGone() : [0, 1];
      const raw = rawColumnGroups(table), rawA = raw[pair[0]], pairedB = raw[pair[1]];
      const mu0 = spec.mu0 === undefined ? 0 : spec.mu0;
      const rawB = oneSample ? rawA.map(() => mu0) : pairedB;
      const r = T.wilcoxonSignedRank(rawA, rawB, alternative);
      const W = alternative === 'two-sided' ? r.W : r.Wpos;
      const named = chosen ? ' — ' + groups[pair[0]].name + ' vs ' + groups[pair[1]].name : '';
      const node = card(oneSample ? 'Wilcoxon one-sample signed-rank test — ' + groups[0].name : 'Wilcoxon matched-pairs signed rank test' + named,
        hypothesisVerdict(table, spec, alternative, r.p, oneSample ? `The median differs significantly from ${num(mu0)}.` : 'The paired difference is statistically significant.', oneSample ? `No significant difference from ${num(mu0)}.` : 'No significant paired difference.'),
        statsTable([[alternative === 'two-sided' ? 'W (signed-rank)' : 'W (positive ranks)', num(W, 1)], ['Sum of positive ranks', num(r.Wpos, 1)], ['Sum of negative ranks', num(r.Wneg, 1)], [oneSample ? 'n values (non-zero differences)' : 'n pairs (non-zero)', r.n], ...(oneSample ? [['Hypothetical median', num(mu0)]] : []), ['Method', r.method], [pLabel, pCell(r.p)]]),
        apaLine(`W = ${num(W, 1)}, ${reportP(r.p)}.`),
        el('div', { class: 'note' }, (r.method === 'exact' ? 'Exact p-value' : 'More than 200 pairs: normal approximation with continuity and tie correction') + '; zero differences are omitted.'),
        oneSample ? null : pairNote(groups[pair[0]], groups[pair[1]]));
      const [a, b] = oneSample ? [] : [groups[pair[0]], groups[pair[1]]];
      const gspec = oneSample
        ? graphSpec('dot', groups, { title: table.name, yLabel: 'Value', errorType: 'none' })
        : chosen && groups.length > 2
          ? graphSpec('dot', groups, { title: table.name, yLabel: 'Value', errorType: 'none', sig: [{ i: pair[0], j: pair[1], name: `${a.name} vs ${b.name}`, label: stars(r.p), p: r.p, sig: r.p < 0.05, on: true }] })
          : graphSpec('paired', groups, Object.assign({ title: table.name, yLabel: 'Value', labelA: a.name, labelB: b.name, colA: rawA, colB: rawB }, rowIdsOpt(table)));
      return wrap('Wilcoxon signed-rank' + (chosen ? `: ${a.name} vs ${b.name}` : ''), node, gspec);
    }

    // One-way ANOVA with Distribution: Lognormal (project version 29), as GraphPad Prism 10.5's
    // lognormal one-way ANOVA: the ANOVA, its Welch and Brown–Forsythe lines, the spread tests and the
    // comparisons all on the natural logarithms (T.lognormalANOVA); the groups are described by their
    // geometric means and the comparisons as ratios of geometric means (T.lognormalRatios). A zero or
    // negative value makes it unavailable; the test for linear trend is not offered with it.
    if (kind === 'anova' && spec.lognormal === true) {
      const welch = spec.equalSD === false, title = welch ? 'Lognormal Welch’s ANOVA' : 'Lognormal one-way ANOVA';
      const unavailable = (message) => ({ title: title + ' unavailable', html: card(title + ' unavailable',
        el('div', { class: 'verdict warn lognormal-anova-unavailable', role: 'status' }, el('span', { class: 'vicon' }, '⚠'), el('span', {}, message)),
        el('div', { class: 'note' }, 'No P value, ratio or significance annotation is shown while the analysis assumes lognormal data.')), error: message });
      const bad = nonPositiveText(groups);
      if (bad) return unavailable('Lognormal ANOVA cannot be computed: ' + bad + '. A lognormal distribution has only positive values. Choose Normal, or the Kruskal-Wallis test, for these data.');
      if (spec.posthoc === 'trend') return unavailable('Lognormal ANOVA does not offer the test for linear trend. Run it again with other comparisons.');
      const ln = T.lognormalANOVA(groups), r = ln.anova, logs = ln.logs;
      if (welch) {
        const gaps = r.names.map((nm, i) => (r.ns[i] < 2 ? nm + ' has ' + (r.ns[i] === 1 ? 'one value' : 'no values') : !(r.sds[i] > 0) ? nm + ' has no spread' : null)).filter(Boolean);
        if (gaps.length || ![r.welch.F, r.welch.df2, r.welch.p].every(Number.isFinite)) return unavailable('Lognormal Welch’s ANOVA cannot be computed: it needs at least two values with some spread in every group' + (gaps.length ? ' (' + gaps.join('; ') + ')' : '') + '.');
      }
      const cmp = counting(meanComparisons(spec, logs, (method, opts) => T.lognormalRatios(T.posthoc(r, method, opts)), null, { ratio: true }));
      const gcell = (v) => (Number.isFinite(v) ? num(v) : '—');
      const gt = el('table', { class: 'stats lognormal-groups' },
        el('thead', {}, el('tr', {}, ...['Group', 'n', 'Geometric mean', '95% CI of the geometric mean', 'Geometric SD'].map((h) => el('th', {}, h)))),
        el('tbody', {}, ...ln.geo.map((g) => el('tr', {}, el('td', {}, g.name), el('td', { class: 'num' }, g.n), el('td', { class: 'num' }, gcell(g.gmean)),
          el('td', { class: 'num' }, Number.isFinite(g.gmLo) && Number.isFinite(g.gmHi) ? `${num(g.gmLo)} – ${num(g.gmHi)}` : '—'), el('td', { class: 'num' }, gcell(g.gsd))))));
      const at = el('table', { class: 'stats' });
      at.append(el('thead', {}, el('tr', {}, ...['Source', 'SS', 'df', 'MS', 'F', 'P'].map((h) => el('th', {}, h)))));
      at.append(el('tbody', {},
        el('tr', {}, el('td', {}, 'Between groups'), el('td', { class: 'num' }, num(r.ssB)), el('td', { class: 'num' }, r.dfB), el('td', { class: 'num' }, num(r.msB)), el('td', { class: 'num' }, num(r.F, 4)), el('td', { class: 'num' }, pCell(r.p))),
        el('tr', {}, el('td', {}, 'Within groups'), el('td', { class: 'num' }, num(r.ssW)), el('td', { class: 'num' }, r.dfW), el('td', { class: 'num' }, num(r.msW)), el('td', {}, ''), el('td', {}, '')),
        el('tr', {}, el('td', {}, 'Total'), el('td', { class: 'num' }, num(r.ssT)), el('td', { class: 'num' }, r.dfB + r.dfW), el('td', {}, ''), el('td', {}, ''), el('td', {}, ''))));
      const fRows = statsTable([['F', `F(${r.dfB}, ${r.dfW}) = ${num(r.F, 4)}`], ['P value', pCell(r.p)], ['R² (η²)', num(r.eta2, 4)], ['ω²', num(r.omega2, 4)]]);
      const bfRows = [['Brown–Forsythe F', `F(${r.brownForsytheF.df1}, ${num(r.brownForsytheF.df2, 1)}) = ${num(r.brownForsytheF.F, 4)}`], ['Brown–Forsythe P', pCell(r.brownForsytheF.p)]];
      const head = welch ? [
        verdict(r.welch.p, 'At least one group’s geometric mean differs significantly (Welch’s ANOVA on the logarithms, not assuming equal geometric SDs).', 'No significant differences among the groups’ geometric means (Welch’s ANOVA on the logarithms, not assuming equal geometric SDs).'),
        statsTable([['Welch’s F', `F(${r.welch.df1}, ${num(r.welch.df2, 1)}) = ${num(r.welch.F, 4)}`], ['P value', pCell(r.welch.p)]]),
        el('div', { class: 'section-label' }, 'Geometric means'), gt,
        el('div', { class: 'section-label' }, 'Ordinary ANOVA on the natural logarithms (assumes equal geometric SDs)'), at, fRows,
        el('div', { class: 'section-label' }, 'Brown–Forsythe ANOVA on the logarithms (does not assume equal geometric SDs)'), statsTable(bfRows),
      ] : [
        verdict(r.p, 'At least one group’s geometric mean differs significantly.', 'No significant differences among the groups’ geometric means.'),
        el('div', { class: 'section-label' }, 'Geometric means'), gt,
        el('div', { class: 'section-label' }, 'ANOVA on the natural logarithms of the values'), at, fRows,
        el('div', { class: 'section-label' }, 'Welch and Brown–Forsythe ANOVA on the logarithms (do not assume equal geometric SDs)'),
        statsTable([['Welch F', `F(${r.welch.df1}, ${num(r.welch.df2, 1)}) = ${num(r.welch.F, 4)}`], ['Welch P', pCell(r.welch.p)]].concat(bfRows)),
      ];
      const node = card(title, ...head, equalVarianceTests(logs, true), ...cmp.nodes,
        spec.note ? el('div', { class: 'note', style: 'color:var(--warn)' }, '⚠ Your design is repeated/matched — a repeated-measures ANOVA would be more appropriate (Analyze → Repeated-measures ANOVA). These results assume independent groups.') : null,
        lognormalCheck(groups.map((g) => g.values), 'the Kruskal-Wallis test'));
      return wrap(title, node, graphSpec('dot', groups, { title: table.name, yLabel: 'Value', errorType: 'geomean', yAxis: { log: true }, sig: cmp.sig }));
    }
    if (kind === 'anova') {
      const r = T.oneWayANOVA(groups);
      const cmp = counting(meanComparisons(spec, groups, (method, opts) => T.posthoc(r, method, opts), r));
      const at = el('table', { class: 'stats' });
      at.append(el('thead', {}, el('tr', {}, ...['Source', 'SS', 'df', 'MS', 'F', 'P'].map((h) => el('th', {}, h)))));
      at.append(el('tbody', {},
        el('tr', {}, el('td', {}, 'Between groups'), el('td', { class: 'num' }, num(r.ssB)), el('td', { class: 'num' }, r.dfB), el('td', { class: 'num' }, num(r.msB)), el('td', { class: 'num' }, num(r.F, 4)), el('td', { class: 'num' }, pCell(r.p))),
        el('tr', {}, el('td', {}, 'Within groups'), el('td', { class: 'num' }, num(r.ssW)), el('td', { class: 'num' }, r.dfW), el('td', { class: 'num' }, num(r.msW)), el('td', {}, ''), el('td', {}, '')),
        el('tr', {}, el('td', {}, 'Total'), el('td', { class: 'num' }, num(r.ssT)), el('td', { class: 'num' }, r.dfB + r.dfW), el('td', {}, ''), el('td', {}, ''), el('td', {}, ''))));
      // Welch's ANOVA (spec.equalSD: false, project version 26): Welch's F leads and decides the
      // verdict; the ordinary ANOVA and its effect sizes follow under a label that says they assume
      // equal SDs. Without two values and some spread in every group there is no Welch's F.
      if (spec.equalSD === false) {
        const w = r.welch;
        const gaps = r.names.map((nm, i) => (r.ns[i] < 2 ? nm + ' has ' + (r.ns[i] === 1 ? 'one value' : 'no values') : !(r.sds[i] > 0) ? nm + ' has no spread' : null)).filter(Boolean);
        if (gaps.length || ![w.F, w.df2, w.p].every(Number.isFinite)) {
          const message = 'Welch’s ANOVA cannot be computed: it needs at least two values with some spread in every group' + (gaps.length ? ' (' + gaps.join('; ') + ')' : '') + '.';
          return { title: 'Welch’s ANOVA unavailable', html: card('Welch’s ANOVA unavailable', el('div', { class: 'verdict warn welch-unavailable', role: 'status' }, el('span', { class: 'vicon' }, '⚠'), el('span', {}, message))), error: message };
        }
        const welchNode = card('Welch’s ANOVA',
          verdict(w.p, 'At least one group mean differs significantly (Welch’s ANOVA, not assuming equal SDs).', 'No significant differences among group means (Welch’s ANOVA, not assuming equal SDs).'),
          statsTable([['Welch’s F', `F(${w.df1}, ${num(w.df2, 1)}) = ${num(w.F, 4)}`], ['P value', pCell(w.p)]]),
          el('div', { class: 'section-label' }, 'Ordinary one-way ANOVA (assumes equal SDs)'),
          at,
          statsTable([['F', `F(${r.dfB}, ${r.dfW}) = ${num(r.F, 4)}`], ['P value', pCell(r.p)], ['R² (η²)', num(r.eta2, 4)], ['ω²', num(r.omega2, 4)]]),
          el('div', { class: 'section-label' }, 'Brown–Forsythe ANOVA (does not assume equal variances)'),
          statsTable([['Brown–Forsythe F', `F(${r.brownForsytheF.df1}, ${num(r.brownForsytheF.df2, 1)}) = ${num(r.brownForsytheF.F, 4)}`], ['Brown–Forsythe P', pCell(r.brownForsytheF.p)]]),
          equalVarianceTests(groups),
          ...cmp.nodes,
          spec.note ? el('div', { class: 'note', style: 'color:var(--warn)' }, '⚠ Your design is repeated/matched — a repeated-measures ANOVA would be more appropriate (Analyze → Repeated-measures ANOVA). These results assume independent groups.') : null,
          assumptionNoteMulti(groups));
        return wrap('Welch’s ANOVA', welchNode, graphSpec('bar', groups, { title: table.name, yLabel: 'Value', errorType: 'sem', sig: cmp.sig }));
      }
      const node = card('One-way ANOVA',
        verdict(r.p, 'At least one group mean differs significantly.', 'No significant differences among group means.'),
        at,
        statsTable([['F', `F(${r.dfB}, ${r.dfW}) = ${num(r.F, 4)}`], ['P value', pCell(r.p)], ['R² (η²)', num(r.eta2, 4)], ['ω²', num(r.omega2, 4)]]),
        el('div', { class: 'section-label' }, 'Welch and Brown–Forsythe ANOVA (do not assume equal variances)'),
        statsTable([['Welch F', `F(${r.welch.df1}, ${num(r.welch.df2, 1)}) = ${num(r.welch.F, 4)}`], ['Welch P', pCell(r.welch.p)],
          ['Brown–Forsythe F', `F(${r.brownForsytheF.df1}, ${num(r.brownForsytheF.df2, 1)}) = ${num(r.brownForsytheF.F, 4)}`], ['Brown–Forsythe P', pCell(r.brownForsytheF.p)]]),
        equalVarianceTests(groups),
        ...cmp.nodes,
        spec.note ? el('div', { class: 'note', style: 'color:var(--warn)' }, '⚠ Your design is repeated/matched — a repeated-measures ANOVA would be more appropriate (Analyze → Repeated-measures ANOVA). These results assume independent groups.') : null,
        assumptionNoteMulti(groups));
      return wrap('One-way ANOVA', node, graphSpec('bar', groups, { title: table.name, yLabel: 'Value', errorType: 'sem', sig: cmp.sig }));
    }

    if (kind === 'rm-anova') {
      // rmMethod: left out (older analyses) or 'rm' = ANOVA on rows with a value in every
      // column; 'auto' = the mixed-effects model when a row has a gap; 'mixed' = always.
      const rawCols = rawColumnGroups(table), rmMethod = spec.rmMethod || 'rm';
      if (rmMethod === 'mixed' || (rmMethod === 'auto' && matchedRowCounts(rawCols).incomplete > 0)) {
        const mm = MX.oneWayMixed(rawCols, groups.map((g) => g.name));
        if (mm.error) return wrap('Mixed-effects model (one-way)', card('Mixed-effects model (one-way)', el('div', { class: 'verdict warn', role: 'status' }, el('span', { class: 'vicon' }, '⚠'), el('span', {}, mm.error))), null);
        const used = groups.map((g, j) => ({ name: g.name, values: mm._data[j] }));
        const cmp = counting(meanComparisons(spec, used, (method, opts) => MX.oneWayMixedPosthoc(mm, method, opts), null));
        const mt = el('table', { class: 'stats' }, el('thead', {}, el('tr', {}, ...['Column', 'n', 'Mean of the values', 'Model mean'].map((h) => el('th', {}, h)))),
          el('tbody', {}, ...used.map((g, j) => el('tr', {}, el('td', {}, g.name), el('td', { class: 'num' }, mm.counts[j]), el('td', { class: 'num' }, num(mm.rawMeans[j])), el('td', { class: 'num' }, num(mm.means[j]))))));
        const node = card('Mixed-effects model (one-way, repeated measures)',
          verdict(mm.p, 'At least one condition mean differs significantly.', 'No significant differences among condition means.'),
          statsTable([
            ['Fixed effect (columns)', `F(${mm.df1}, ${num(mm.df2, 3)}) = ${num(mm.F, 4)}`],
            ['P value', pCell(mm.p)],
            ['Random effect: subjects', `SD ${num(mm.random[0].sd)} (variance ${num(mm.random[0].variance)})`],
            ['Residual', `SD ${num(mm.residual.sd)} (variance ${num(mm.residual.variance)})`],
            ['Was the matching effective?', [`χ²(${mm.matchingTest.df}) = ${num(mm.matchingTest.chi2, 4)}, `, pCell(mm.matchingTest.p, true)]],
            ['Subjects (rows) analyzed', mm.n],
            ['Values analyzed', mm.N + (mm.partialRows ? ` (${plural(mm.partialRows, 'row')} with a missing value)` : '')]]),
          el('div', { class: 'section-label' }, 'Means'), mt,
          el('div', { class: 'note' }, 'Fitted by restricted maximum likelihood with a random effect for each subject; degrees of freedom by the Kenward-Roger method. The model assumes sphericity, so the Geisser-Greenhouse correction does not apply.'
            + (mm.partialRows ? ' Every value is used, including rows with a missing value, so a model mean can differ from the plain mean of a column. Trust the result only if values are missing for reasons unrelated to the treatment or the result.' : '')),
          mm.boundary ? el('div', { class: 'note', style: 'color:var(--warn)' }, '⚠ The estimated variance between subjects is zero and was held there: matching removed no variation, so the result is close to an ordinary one-way ANOVA.') : null,
          ...cmp.nodes,
          cmp.nodes.length ? el('div', { class: 'note' }, 'Comparisons use the model’s means, with Kenward-Roger degrees of freedom for each comparison.'
            + (cmp.ph && cmp.ph.approximate ? ' Dunnett P values are approximate (about three decimal places): with missing values the correlations between comparisons are fitted with a one-factor structure (Hsu, 1992).' : '')) : null);
        return wrap('Mixed-effects model (one-way)', node, graphSpec('bar', used, { title: table.name, yLabel: 'Value', errorType: 'sem', sig: cmp.sig }));
      }
      const r = T.rmANOVA(rawCols, groups.map((g) => g.name), { sphericity: !!spec.sphericity });
      if (r.error) return wrap('Repeated-measures ANOVA', card('Repeated-measures one-way ANOVA', el('div', { class: 'verdict warn', role: 'status' }, el('span', { class: 'vicon' }, '⚠'), el('span', {}, r.error))), null);
      // Graph and comparisons use the matched rows only, so they describe the same data as F.
      const matched = groups.map((g, j) => ({ name: g.name, values: r._data[j] }));
      const cmp = counting(meanComparisons(spec, matched, (method, opts) => T.rmPosthoc(r, method, opts), null));
      const at = el('table', { class: 'stats' });
      at.append(el('thead', {}, el('tr', {}, ...['Source', 'SS', 'df', 'MS', 'F', 'P'].map((h) => el('th', {}, h)))));
      at.append(el('tbody', {},
        el('tr', {}, el('td', {}, 'Treatment (between columns)'), el('td', { class: 'num' }, num(r.ssTreat)), el('td', { class: 'num' }, r.dfTreat), el('td', { class: 'num' }, num(r.msTreat)), el('td', { class: 'num' }, num(r.F, 4)), el('td', { class: 'num' }, pCell(r.p))),
        el('tr', {}, el('td', {}, 'Individual (between rows)'), el('td', { class: 'num' }, num(r.ssSubj)), el('td', { class: 'num' }, r.dfSubj), el('td', { class: 'num' }, num(r.msSubj)), el('td', { class: 'num' }, num(r.matching.F, 4)), el('td', { class: 'num' }, pCell(r.matching.p))),
        el('tr', {}, el('td', {}, 'Residual'), el('td', { class: 'num' }, num(r.ssRes)), el('td', { class: 'num' }, r.dfRes), el('td', { class: 'num' }, num(r.msRes)), el('td', {}, ''), el('td', {}, '')),
        el('tr', {}, el('td', {}, 'Total'), el('td', { class: 'num' }, num(r.ssTot)), el('td', { class: 'num' }, r.n * r.k - 1), el('td', {}, ''), el('td', {}, ''), el('td', {}, ''))));
      const node = card('Repeated-measures one-way ANOVA',
        verdict(r.p, 'At least one condition mean differs significantly.', 'No significant differences among condition means.'),
        at,
        statsTable([
          ['F', r.sphericity ? `F(${r.dfTreat}, ${r.dfRes}) = ${num(r.F, 4)}` : `F(${num(r.df1, 3)}, ${num(r.df2, 3)}) = ${num(r.F, 4)}`],
          [r.sphericity ? 'P value (sphericity assumed)' : 'P value (Geisser-Greenhouse)', pCell(r.p)],
          ['Geisser-Greenhouse ε', num(r.epsilon, 4)],
          ['Matched rows analyzed', r.n],
          ['Was the matching effective?', [`F(${r.matching.df1}, ${r.matching.df2}) = ${num(r.matching.F, 4)}, `, pCell(r.matching.p, true)]]]),
        el('div', { class: 'note' }, r.sphericity
          ? 'Sphericity is assumed: comparisons share the residual mean square.'
          : 'No sphericity assumption: the degrees of freedom are multiplied by ε, and each comparison uses only the differences between its own two columns.'),
        r.partialRows ? el('div', { class: 'note', style: 'color:var(--warn)' }, `⚠ ${r.partialRows} row${r.partialRows === 1 ? '' : 's'} with a missing value ${r.partialRows === 1 ? 'was' : 'were'} left out: repeated-measures ANOVA needs a value in every column.`) : null,
        ...cmp.nodes);
      return wrap('Repeated-measures ANOVA', node, graphSpec('bar', matched, { title: table.name, yLabel: 'Value', errorType: 'sem', sig: cmp.sig }));
    }

    if (kind === 'friedman') {
      const r = T.friedman(rawColumnGroups(table), groups.map((g) => g.name));
      if (r.error) return wrap('Friedman test', card('Friedman test', el('div', { class: 'verdict warn', role: 'status' }, el('span', { class: 'vicon' }, '⚠'), el('span', {}, r.error))), null);
      const matched = groups.map((g, j) => ({ name: g.name, values: r._data[j] }));
      const cmp = counting(rankComparisons(spec, matched, (method, opts) => T.friedmanDunn(r, method, opts), 'Friedman test'));
      const node = card('Friedman test',
        verdict(r.p, 'At least one condition differs significantly (by within-row ranks).', 'No significant differences among conditions.'),
        statsTable([['Friedman statistic (χ²)', num(r.Q, 4)], ['df', r.df], ['P value', pCell(r.p)], ['Tie correction', num(r.tieCorrection, 4)], ['Matched rows analyzed', r.n]]),
        el('div', { class: 'note' }, r.method === 'exact' ? 'Exact P value (small table; ties within rows included).' : 'Table too large for an exact P value: chi-square approximation, corrected for ties within rows.'),
        r.partialRows ? el('div', { class: 'note', style: 'color:var(--warn)' }, `⚠ ${r.partialRows} row${r.partialRows === 1 ? '' : 's'} with a missing value ${r.partialRows === 1 ? 'was' : 'were'} left out: the Friedman test needs a value in every column.`) : null,
        el('div', { class: 'section-label' }, 'Rank sums'),
        statsTable(r.names.map((nm, i) => [nm, num(r.rankSums[i], 2) + `  (mean rank ${num(r.meanRanks[i], 2)})`])),
        ...cmp.nodes);
      return wrap('Friedman test', node, graphSpec('dot', matched, { title: table.name, yLabel: 'Value', errorType: 'none', sig: cmp.sig }));
    }

    // Permutation tests (project version 23): P from rearranging the values, not from a table.
    const permUnavailable = (title, message) => ({
      title: title + ' unavailable',
      html: card(title + ' unavailable', el('div', { class: 'verdict warn perm-unavailable', role: 'status' }, el('span', { class: 'vicon' }, '⚠'), el('span', {}, message))),
      error: message,
    });
    const permHow = (r) => (r.method === 'exact' ? 'exact, all ' + r.rearrangements.toLocaleString('en-US') + ' rearrangements' : r.resamples.toLocaleString('en-US') + ' random rearrangements');
    if (kind === 'perm-t') {
      const pair = chosen ? testedPair(spec.pair, groups.length) || pairGone() : [0, 1];
      const a = groups[pair[0]], b = groups[pair[1]];
      if (!a || !b) return permUnavailable('Permutation t test', 'The permutation t test needs two columns with data.');
      const r = T.permWelchT(a.values, b.values, alternative);
      if (r.error) return permUnavailable('Permutation t test', `Not tested: ${a.name} vs ${b.name} ${r.error}.`);
      const node = card(`Permutation test (Welch’s t) — ${a.name} vs ${b.name}`,
        hypothesisVerdict(table, spec, alternative, r.p, `${a.name} and ${b.name} differ significantly.`, `No significant difference between ${a.name} and ${b.name}.`),
        statsTable([
          [a.name + ' (mean ± SD)', `${num(r.mean1)} ± ${num(r.sd1)}  (n=${r.n1})`],
          [b.name + ' (mean ± SD)', `${num(r.mean2)} ± ${num(r.sd2)}  (n=${r.n2})`],
          ['Difference in means', num(r.diff)], ['Welch’s t', num(r.t, 4)], [pLabel + ', permutation', pCell(r.p)],
        ]),
        el('div', { class: 'note perm-method-note' }, permMethodNote(r.rearrangements, 'ways of dividing the values between the two groups')),
        apaLine(`${a.name} (M = ${num(r.mean1, 3)}, SD = ${num(r.sd1, 3)}, n = ${r.n1}) vs ${b.name} (M = ${num(r.mean2, 3)}, SD = ${num(r.sd2, 3)}, n = ${r.n2}); difference in means = ${num(r.diff, 3)}; permutation test with Welch’s t (t = ${num(r.t, 3)}; ${permHow(r)}), ${reportP(r.p)}.`),
        el('div', { class: 'note' }, 'A permutation test gives a P value but no confidence interval. Welch’s t test gives an interval for the difference, assuming the values are roughly normal.'),
        pairNote(a, b));
      return wrap(`Permutation t test: ${a.name} vs ${b.name}`, node, graphSpec('dot', groups, { title: table.name, yLabel: 'Value', errorType: 'sd', sig: [{ i: pair[0], j: pair[1], name: `${a.name} vs ${b.name}`, label: stars(r.p), p: r.p, sig: r.p < 0.05, on: true }] }));
    }

    if (kind === 'perm-paired') {
      const pair = chosen ? testedPair(spec.pair, groups.length) || pairGone() : [0, 1];
      const raw = rawColumnGroups(table), a = groups[pair[0]], b = groups[pair[1]], rawA = raw[pair[0]], rawB = raw[pair[1]];
      if (!a || !b) return permUnavailable('Paired permutation test', 'The paired permutation test needs two columns with data.');
      const r = T.permPaired(rawA, rawB, alternative);
      if (r.error) return permUnavailable('Paired permutation test', `Not tested: ${a.name} vs ${b.name} ${r.error}.`);
      const node = card(`Paired permutation test — ${a.name} vs ${b.name}`,
        hypothesisVerdict(table, spec, alternative, r.p, 'The paired difference is statistically significant.', 'No significant paired difference.'),
        statsTable([['Mean difference', num(r.meanDiff)], ['SD of differences', num(r.sdDiff)], ['n pairs', r.n], ['Paired t', Number.isFinite(r.t) ? num(r.t, 4) : '—'], [pLabel + ', permutation', pCell(r.p)]]),
        el('div', { class: 'note perm-method-note' }, permMethodNote(r.rearrangements, 'sign patterns') + ' A row missing either value is left out.'),
        apaLine(`Mean paired difference (${a.name} − ${b.name}) = ${num(r.meanDiff, 3)}, SD = ${num(r.sdDiff, 3)}, n = ${r.n} pairs; paired permutation test (${permHow(r).replace('rearrangements', 'sign patterns')}), ${reportP(r.p)}.`),
        pairNote(a, b));
      const gspec = chosen && groups.length > 2
        ? graphSpec('dot', groups, { title: table.name, yLabel: 'Value', errorType: 'sd', sig: [{ i: pair[0], j: pair[1], name: `${a.name} vs ${b.name}`, label: stars(r.p), p: r.p, sig: r.p < 0.05, on: true }] })
        : graphSpec('paired', groups, Object.assign({ title: table.name, yLabel: 'Value', labelA: a.name, labelB: b.name, colA: rawA, colB: rawB }, rowIdsOpt(table)));
      return wrap(`Paired permutation: ${a.name} vs ${b.name}`, node, gspec);
    }

    if (kind === 'perm-anova') {
      const r = T.permWelchANOVA(groups);
      if (r.error) return permUnavailable('Permutation ANOVA', 'Permutation ANOVA unavailable: ' + (/^needs/.test(r.error) ? 'it ' : '') + r.error + '.');
      const cmp = counting(permComparisons(spec, groups));
      const node = card('Permutation ANOVA (Welch’s F)',
        verdict(r.p, 'At least one group mean differs significantly.', 'No significant differences among group means.'),
        statsTable([['Welch’s F', num(r.F, 4)], ['P value, permutation', pCell(r.p)]]),
        el('div', { class: 'note perm-method-note' }, permMethodNote(r.rearrangements, 'ways of dividing the values among the groups') + ' The P value does not use degrees of freedom or an F table.'),
        el('div', { class: 'section-label' }, 'Groups'),
        statsTable(r.names.map((nm, i) => [nm, `${num(r.means[i])} ± ${num(r.sds[i])} (mean ± SD, n=${r.ns[i]})`])),
        ...cmp.nodes);
      return wrap('Permutation ANOVA', node, graphSpec('dot', groups, { title: table.name, yLabel: 'Value', errorType: 'sd', sig: cmp.sig }));
    }

    if (kind === 'kruskal') {
      const r = T.kruskalWallis(groups);
      const cmp = counting(rankComparisons(spec, groups, (method, opts) => T.dunnPosthoc(r, method, opts), 'Kruskal-Wallis test'));
      const node = card('Kruskal-Wallis test',
        verdict(r.p, 'At least one group differs significantly (by ranks).', 'No significant differences among groups.'),
        statsTable([['Kruskal-Wallis H', num(r.H, 4)], ['df', r.df], ['P value', pCell(r.p)], ['Tie correction', num(r.tieCorrection, 4)]]),
        el('div', { class: 'note' }, r.method === 'exact' ? 'Exact P value (small samples; tied values included).' : 'Samples too large for an exact P value: chi-square approximation, corrected for ties.'),
        el('div', { class: 'section-label' }, 'Mean ranks'),
        statsTable(r.names.map((nm, i) => [nm, num(r.meanRanks[i], 2) + `  (n=${r.ns[i]})`])),
        ...cmp.nodes);
      return wrap('Kruskal-Wallis', node, graphSpec('dot', groups, { title: table.name, yLabel: 'Value', errorType: 'none', sig: cmp.sig }));
    }

    if (kind === 'pearson' || kind === 'spearman') {
      const xr = table.rawColumn(0), yr = table.rawColumn(1);
      const r = kind === 'pearson' ? T.pearson(xr, yr, alternative) : T.spearman(xr, yr, alternative);
      const coef = kind === 'pearson' ? r.r : r.rho;
      const node = card((kind === 'pearson' ? 'Pearson' : 'Spearman') + ' correlation',
        hypothesisVerdict(table, spec, alternative, r.p, `Significant ${kind === 'pearson' ? 'linear' : 'monotonic'} correlation (${kind === 'pearson' ? 'r' : 'ρ'} = ${num(coef, 3)}).`, 'No significant correlation.'),
        statsTable([[kind === 'pearson' ? 'r' : 'ρ (rho)', num(coef, 4)], ...(kind === 'pearson' ? [['95% CI for r', `${num(r.ci95lo, 3)} – ${num(r.ci95hi, 3)}`], ['R²', num(r.r2, 4)]] : []), ['n', r.n], [pLabel, pCell(r.p)]]),
        apaLine(`${kind === 'pearson' ? 'r' : 'rₛ'}(${r.n - 2}) = ${num(coef, 2)}, ${reportP(r.p)}.`),
        kind === 'spearman' ? el('div', { class: 'note' }, r.method === 'exact' ? 'Exact p-value (17 or fewer pairs).' : 'More than 17 pairs: p-value from the t approximation.') : null);
      const reg = T.linearRegression(xr, yr);
      return wrap((kind === 'pearson' ? 'Pearson' : 'Spearman') + ' correlation', node, xySpec(table, reg, `${kind === 'pearson' ? 'r' : 'ρ'} = ${num(coef, 3)}, ${pText(r.p)} (${tailName(alternative)})`));
    }

    if (kind === 'regression') {
      const r = T.linearRegression(table.rawColumn(0), table.rawColumn(1), alternative);
      const node = card('Simple linear regression',
        hypothesisVerdict(table, spec, alternative, r.pSlope, 'The slope is significantly non-zero.', 'The slope is not significantly different from zero.'),
        statsTable([
          ['Slope (95% CI)', `${num(r.slope, 5)}  (${num(r.slopeCIlo, 4)} – ${num(r.slopeCIhi, 4)})`],
          ['Y-intercept (95% CI)', `${num(r.intercept, 5)}  (${num(r.intCIlo, 4)} – ${num(r.intCIhi, 4)})`],
          ['R²', num(r.r2, 5)], ['Sy.x (residual SD)', num(r.sy_x, 4)], ['n', r.n],
          ['t (slope)', num(r.tSlope, 4)], ['df', r.df], [pLabel, pCell(r.pSlope)],
        ]),
        apaLine(`Y = ${num(r.slope, 4)}·X ${r.intercept >= 0 ? '+' : '−'} ${num(Math.abs(r.intercept), 4)};  R² = ${num(r.r2, 3)}, ${reportP(r.pSlope)}.`));
      return wrap('Linear regression', node, xySpec(table, r, `Y = ${num(r.slope, 3)}X ${r.intercept >= 0 ? '+' : '−'} ${num(Math.abs(r.intercept), 3)}  ·  R² = ${num(r.r2, 3)}`));
    }

    if (kind === 'normality' && normalityTarget(spec) === 'normal') {
      const gs = groups;
      const blocks = gs.map((g) => {
        const sw = N.shapiroWilk(g.values), da = N.dagostinoPearson(g.values), ad = N.andersonDarling(g.values);
        const rows = [];
        rows.push(['Shapiro-Wilk', sw.error ? sw.error : [`W = ${num(sw.W, 4)}, p = `, pCell(sw.p), ` ${sw.p < 0.05 ? '✗' : '✓'}`]]);
        rows.push(["D'Agostino-Pearson", da.error ? da.error : [`K² = ${num(da.K2, 3)}, p = `, pCell(da.p), ` ${da.p < 0.05 ? '✗' : '✓'}`]]);
        rows.push(['Anderson-Darling', ad.error ? ad.error : [`A* = ${num(ad.Astar, 4)}, p = `, pCell(ad.p), ` ${ad.p < 0.05 ? '✗' : '✓'}`]]);
        const anyNon = [sw, da, ad].some((t) => !t.error && t.p < 0.05);
        return el('div', { style: 'margin-bottom:14px' },
          el('div', { class: 'section-label' }, g.name + `  (n=${g.values.length})`),
          statsTable(rows),
          el('div', { class: 'assump ' + (anyNon ? 'fail' : 'pass') }, anyNon ? '✗ At least one test rejects normality — consider a non-parametric test.' : '✓ Consistent with a normal distribution — parametric tests are reasonable.'));
      });
      const node = card('Normality tests', ...blocks, groupedUnitNote(table), el('div', { class: 'note' }, '✓ = consistent with normal (p ≥ 0.05); ✗ = deviates from normal (p < 0.05). With large n, tiny deviations become significant — also inspect the plot.'));
      // Diagnostic test — no auto-graph (issue #34): don't clutter the graphs workspace
      // with an unrequested column scatter. Users can still make one via ◧ Graph.
      return wrap('Normality tests', node, null);
    }
    // Lognormality tests (project version 26): the three tests on the logarithms of each group's
    // values, with or without the tests on the values themselves, and which of a normal and a
    // lognormal distribution fits better (Burnham and Anderson's likelihood comparison, as in Prism).
    if (kind === 'normality') {
      const both = normalityTarget(spec) === 'both';
      const testRows = (r) => [
        ['Shapiro-Wilk', r.sw.error ? r.sw.error : [`W = ${num(r.sw.W, 4)}, p = `, pCell(r.sw.p), ` ${r.sw.p < 0.05 ? '✗' : '✓'}`]],
        ["D'Agostino-Pearson", r.da.error ? r.da.error : [`K² = ${num(r.da.K2, 3)}, p = `, pCell(r.da.p), ` ${r.da.p < 0.05 ? '✗' : '✓'}`]],
        ['Anderson-Darling', r.ad.error ? r.ad.error : [`A* = ${num(r.ad.Astar, 4)}, p = `, pCell(r.ad.p), ` ${r.ad.p < 0.05 ? '✗' : '✓'}`]]];
      const rejects = (r) => [r.sw, r.da, r.ad].some((x) => !x.error && x.p < 0.05);
      const pct = (x) => (x > 0.9999 ? '> 99.99%' : x < 0.0001 ? '< 0.01%' : (100 * x).toFixed(2) + '%');
      const blocks = groups.map((g) => {
        const out = [], n = `  (n=${g.values.length})`;
        if (both) {
          const r = { sw: N.shapiroWilk(g.values), da: N.dagostinoPearson(g.values), ad: N.andersonDarling(g.values) };
          out.push(el('div', { class: 'section-label' }, g.name + n + ' · normal'), statsTable(testRows(r)),
            el('div', { class: 'assump ' + (rejects(r) ? 'fail' : 'pass') }, rejects(r) ? '✗ At least one test rejects normality.' : '✓ Consistent with a normal distribution.'));
        }
        out.push(el('div', { class: 'section-label' }, g.name + (both ? '' : n) + ' · lognormal (tests on the logarithms)'));
        const lt = N.lognormalityTests(g.values);
        if (lt.error) out.push(el('div', { class: 'assump fail' }, `✗ Not lognormal: ${plural(lt.nonPositive, 'value')} ${lt.nonPositive === 1 ? 'is' : 'are'} zero or negative, and a lognormal distribution has only positive values.`));
        else out.push(statsTable(testRows(lt)), el('div', { class: 'assump ' + (rejects(lt) ? 'fail' : 'pass') }, rejects(lt) ? '✗ At least one test rejects lognormality: the logarithms do not look normal.' : '✓ Consistent with a lognormal distribution.'));
        const fit = N.normalVsLognormal(g.values);
        out.push(el('div', { class: 'section-label' }, g.name + ' · which fits better, normal or lognormal'));
        if (fit.error) out.push(el('div', { class: 'note' }, fit.nonPositive ? 'Not compared: a lognormal distribution cannot have zero or negative values.' : g.values.length < 3 ? 'Not compared: needs at least 3 values.' : 'Not compared: the values do not differ.'));
        else {
          const lognormal = fit.logRatio > 0;
          out.push(statsTable([['Normal (Gaussian)', pct(fit.pNormal)], ['Lognormal', pct(fit.pLognormal)]]),
            el('div', { class: 'note fit-verdict' }, fit.logRatio === 0 ? 'The two fit equally well.'
              : `${lognormal ? 'Lognormal' : 'Normal'} is more likely: about ${num(Math.exp(Math.abs(fit.logRatio)), 3)} times as likely as ${lognormal ? 'normal' : 'lognormal'}.`));
        }
        return el('div', { style: 'margin-bottom:14px' }, ...out);
      });
      const title = both ? 'Normality and lognormality tests' : 'Lognormality tests';
      const node = card(title, ...blocks, groupedUnitNote(table),
        el('div', { class: 'note' }, '✓ = consistent with the distribution tested (p ≥ 0.05); ✗ = deviates from it (p < 0.05). With large n, tiny deviations become significant; with small n, data often pass both tests, so also consider what was measured (concentrations, EC50s and cell counts are often lognormal) and inspect the plot.'),
        el('div', { class: 'note' }, '“Which fits better” fits both distributions by maximum likelihood and compares the two likelihoods (Burnham and Anderson’s method, the one GraphPad’s Statistics Guide describes). It compares only these two distributions: it does not show that either fits well.'));
      return wrap(title, node, null);
    }

    if (kind === 'grubbs') {
      // Remove outlier: one button per group with a significant outlier, plus one for all of
      // them when two or more groups have one. Each makes a new table; this one is not changed.
      const iterative = !!spec.iterative, findings = outlierFindings(table, iterative);
      const found = findings.map((f, k) => [k, f.group]).filter(([k]) => findings[k].removed.length);
      const removeButton = (k) => {
        const n = findings[k] ? findings[k].removed.length : 0;
        return n ? el('div', { class: 'outlier-actions' }, el('button', { type: 'button', class: 'btn btn-sm outlier-remove',
          onclick: () => removeOutliers(table, iterative, [[k, findings[k].group]]) }, n > 1 ? `Remove ${n} outliers` : 'Remove outlier')) : null;
      };
      const removeAll = found.length > 1 ? el('div', { class: 'outlier-actions' }, el('button', { type: 'button', class: 'btn btn-sm outlier-remove-all',
        onclick: () => removeOutliers(table, iterative, found) }, 'Remove all detected outliers')) : null;
      const blocks = groups.map((g, k) => {
        const head = el('div', { class: 'section-label' }, g.name + `  (n=${g.values.length})`);
        if (g.values.length < 3) return el('div', { style: 'margin-bottom:14px' }, head, el('div', { class: 'note' }, 'Need at least 3 values to test for an outlier.'));
        if (spec.iterative) {
          const r = N.grubbsIterative(g.values);
          return el('div', { style: 'margin-bottom:14px' }, head,
            r.outliers.length ? el('div', { class: 'verdict sig' }, el('span', { class: 'vicon' }, '✓'), el('span', {}, `Detected ${r.outliers.length} outlier(s).`)) : el('div', { class: 'verdict ns' }, el('span', { class: 'vicon' }, '○'), el('span', {}, 'No outliers detected.')),
            r.outliers.length ? el('table', { class: 'stats' }, el('thead', {}, el('tr', {}, ...['Outlier value', 'G', 'G critical', 'P'].map((h) => el('th', { class: 'num' }, h)))), el('tbody', {}, ...r.outliers.map((o) => el('tr', {}, el('td', { class: 'num' }, num(o.value)), el('td', { class: 'num' }, num(o.G, 4)), el('td', { class: 'num' }, num(o.Gcrit, 4)), el('td', { class: 'num' }, pCell(o.p)))))) : null,
            el('div', { class: 'note' }, `${r.cleanedN} of ${g.values.length} values remain after removing outliers.`), removeButton(k));
        }
        const r = N.grubbs(g.values);
        return el('div', { style: 'margin-bottom:14px' }, head,
          verdict(r.p, `The value ${num(r.value)} is a significant outlier.`, `No significant outlier (most extreme value = ${num(r.value)}).`),
          statsTable([['Most extreme value', num(r.value)], ['G (test statistic)', num(r.G, 4)], ['G critical (α=0.05)', num(r.Gcrit, 4)], ['Mean / SD', `${num(r.mean)} / ${num(r.sd)}`], ['n', r.n], ['P value (two-sided)', pCell(r.p)]]),
          removeButton(k));
      });
      const node = card("Grubbs' outlier test" + (spec.iterative ? ' (iterative ESD)' : ''), ...blocks, removeAll,
        groupedUnitNote(table),
        el('div', { class: 'note' }, 'Grubbs assumes the rest of the data are approximately normal. Investigate outliers before deleting them.'));
      // Diagnostic test — no auto-graph (issue #34): don't clutter the graphs workspace
      // with an unrequested column scatter. Users can still make one via ◧ Graph.
      return wrap("Grubbs' outlier test", node, null);
    }

    if (kind === 'survival') {
      const rows = table.survivalRows();
      const res = S.analyze(rows);
      const summary = el('table', { class: 'stats' });
      summary.append(el('thead', {}, el('tr', {}, ...['Group', 'n', 'Events', 'Censored', 'Median survival'].map((h) => el('th', {}, h)))));
      const tb = el('tbody');
      res.groups.forEach((nm) => { const k = res.km[nm]; tb.append(el('tr', {}, el('td', {}, nm), el('td', { class: 'num' }, k.n), el('td', { class: 'num' }, k.events), el('td', { class: 'num' }, k.censored), el('td', { class: 'num' }, k.median == null ? 'not reached' : num(k.median)))); });
      summary.append(tb);
      const parts = [summary];
      if (res.logRank) {
        parts.push(verdict(res.logRank.p, 'Survival curves differ significantly between groups.', 'No significant difference between survival curves.'));
        parts.push(el('div', { class: 'section-label' }, 'Log-rank (Mantel-Cox) test'));
        parts.push(statsTable([['Chi-square', num(res.logRank.chi2, 4)], ['df', res.logRank.df], ['P value', pCell(res.logRank.p)], ...(res.logRank.hazardRatio != null ? [['Hazard ratio', num(res.logRank.hazardRatio, 4)]] : [])]));
        parts.push(el('div', { class: 'section-label' }, 'Gehan-Breslow-Wilcoxon test (weights early events)'));
        parts.push(statsTable([['Chi-square', num(res.gehan.chi2, 4)], ['P value', pCell(res.gehan.p)]]));
      }
      const node = card('Survival analysis (Kaplan-Meier)', ...(res.logRank ? [parts[1], summary, ...parts.slice(2)] : parts));
      const curves = res.groups.map((nm) => ({ name: nm, steps: res.km[nm].steps, censorTimes: res.km[nm].censorTimes, n0: res.km[nm].n }));
      return wrap('Survival analysis', node, { chartType: 'survival', curves, opts: { title: table.name, xLabel: 'Time', yLabel: 'Percent survival', percent: true, atRisk: true, showCI: false } });
    }

    if (kind === 'twoway' && spec.matching) {
      const sg = table.subcolumnGrid();
      const r = MX.twoWayRepeated(sg.grid, sg.rowNames, sg.colNames, { matching: spec.matching, method: spec.rmMethod || 'auto', sphericity: !!spec.sphericity, rowFactor: spec.rowFactor, colFactor: spec.colFactor });
      const title = r.mode === 'mixed' ? 'Mixed-effects model (two-way)' : 'Two-way RM ANOVA';
      const heading = r.mode === 'mixed' ? 'Mixed-effects model (two-way, repeated measures)' : 'Repeated-measures two-way ANOVA';
      if (r.error) return wrap('Two-way RM ANOVA', card('Repeated-measures two-way ANOVA', el('div', { class: 'verdict warn', role: 'status' }, el('span', { class: 'vicon' }, '⚠'), el('span', {}, r.error))), null);
      const cell = (v, cls) => el('td', cls === false ? {} : { class: 'num' }, v);
      const at = el('table', { class: 'stats' }), tb = el('tbody');
      if (r.mode === 'mixed') {
        at.append(el('thead', {}, el('tr', {}, ...['Fixed effect', 'F', 'df (numerator, denominator)', 'P'].map((h) => el('th', {}, h)))));
        r.effects.forEach((e) => tb.append(el('tr', {}, cell(e.name, false), cell(num(e.F, 4)), cell(`${e.df1}, ${num(e.df2, 3)}`), cell(pCell(e.p)))));
      } else {
        at.append(el('thead', {}, el('tr', {}, ...['Source', 'SS', 'df', 'MS', 'F (df)', 'P', 'ηp²'].map((h) => el('th', {}, h)))));
        r.effects.forEach((e) => tb.append(el('tr', {}, cell(e.name, false), cell(num(e.ss)), cell(e.df), cell(num(e.ms)),
          cell(`${num(e.F, 4)} (${num(e.df1, 3)}, ${num(e.df2, 3)})`), cell(pCell(e.p)), cell(num(e.partialEta2, 3)))));
        r.strata.forEach((u) => tb.append(el('tr', {}, cell(u.name, false), cell(num(u.ss)), cell(u.df), cell(num(u.ms)),
          cell(u.F != null ? `${num(u.F, 4)} (${u.df}, ${r.strata[r.strata.length - 1].df})` : ''), cell(u.p != null ? pCell(u.p) : ''), cell(''))));
      }
      at.append(tb);
      const sigEffects = r.effects.filter((e) => e.p < 0.05);
      const vnode = sigEffects.length
        ? el('div', { class: 'verdict sig' }, el('span', { class: 'vicon' }, '✓'), el('span', {}, 'Significant: ' + sigEffects.map((e) => e.name + ' (' + pText(e.p) + ')').join('; ')))
        : el('div', { class: 'verdict ns' }, el('span', { class: 'vicon' }, '○'), el('span', {}, 'No effect reached significance.'));
      const repeatedName = spec.matching === 'both' ? spec.rowFactor + ' and ' + spec.colFactor : spec.matching === 'rows' ? spec.rowFactor : spec.colFactor;
      const facts = [['Repeated factor', repeatedName], ['Subjects analyzed', r.subjectsUsed + (r.subjectsUsed < r.subjectsTotal ? ' of ' + r.subjectsTotal : '')], ['Values analyzed', r.N + (r.N < r.valuesTotal ? ' of ' + r.valuesTotal : '')]];
      if (r.mode === 'mixed') {
        r.random.forEach((u) => facts.push(['Random effect: ' + u.name, `SD ${num(u.sd)} (variance ${num(u.variance)})`]));
        facts.push(['Residual', `SD ${num(r.residual.sd)} (variance ${num(r.residual.variance)})`],
          ['Was the matching effective?', [`χ²(${r.matchingTest.df}) = ${num(r.matchingTest.chi2, 4)}, `, pCell(r.matchingTest.p, true)]]);
      } else {
        r.effects.filter((e) => e.epsilon != null).forEach((e) => facts.push(['Geisser-Greenhouse ε — ' + e.name,
          [num(e.epsilon, 4)].concat(r.sphericity ? [] : ['; sphericity assumed would give ', pCell(e.pAssumed, true)])]));
        const sm = r.strata[0];
        if (sm.F != null) facts.push(['Was the matching effective?', [`F(${sm.df}, ${r.strata[r.strata.length - 1].df}) = ${num(sm.F, 4)}, `, pCell(sm.p, true)]]);
      }
      const cmeans = el('table', { class: 'stats' });
      cmeans.append(el('thead', {}, el('tr', {}, el('th', {}, spec.rowFactor + ' \\ ' + spec.colFactor), ...sg.colNames.map((c) => el('th', {}, c)))));
      cmeans.append(el('tbody', {}, ...sg.rowNames.map((rn, i) => el('tr', {}, el('td', {}, rn), ...sg.colNames.map((_, j) => el('td', { class: 'num' }, num(r.cellMeans[i][j]) + ' ±' + num(r.cellSD[i][j], 2) + ' (n=' + r.cellN[i][j] + ')'))))));
      const ph = MX.twoWayRepeatedPosthoc(r, spec.phmethod, spec.phdir, { control: spec.phcontrol, families: twoWayFamily(spec) });
      counted = twoWayCount(ph, spec);
      const controlName = spec.phmethod === 'dunnett' ? twoWayControlLevels(table, ph.direction)[ph.control] : null;
      const familyUnit = ph.direction === 'colsWithinRow' ? spec.rowFactor : spec.colFactor;
      const familyText = ph.families === 'each' ? '; one family per ' + familyUnit : ph.families === 'all' ? '; one family for all comparisons' : '';
      const dirText = {
        colsWithinRow: spec.colFactor + ' within each ' + spec.rowFactor, rowsWithinCol: spec.rowFactor + ' within each ' + spec.colFactor,
        colMeans: spec.colFactor + ' means (main effect, averaged over ' + spec.rowFactor + ')', rowMeans: spec.rowFactor + ' means (main effect, averaged over ' + spec.colFactor + ')',
        cells: 'every cell mean vs every other cell',
      }[ph.direction];
      const node = card(heading, vnode, at, statsTable(facts),
        el('div', { class: 'note' }, subjectRuleText(spec.matching, sg.colNames)),
        r.mode === 'mixed'
          ? el('div', { class: 'note' }, 'Fitted by restricted maximum likelihood with a random effect for each subject'
            + (spec.matching === 'both' ? ' and for each subject within each factor' : '') + '; degrees of freedom by the Kenward-Roger method. The model assumes sphericity, so the Geisser-Greenhouse correction does not apply.'
            + (r.subjectsIncomplete ? ` ${plural(r.subjectsIncomplete, 'subject')} ${r.subjectsIncomplete === 1 ? 'has' : 'have'} a missing value; every value is used. Trust the result only if values are missing for reasons unrelated to the treatment or the result.` : ''))
          : el('div', { class: 'note' }, r.sphericity
            ? 'Sphericity is assumed: comparisons use the fitted model’s pooled error terms.'
            : 'No sphericity assumption: the degrees of freedom of each repeated effect are multiplied by its ε, and each comparison uses only the data of the two means compared (a paired t test for the same subjects, Welch’s t test for different subjects).'),
        r.droppedLabels.length ? el('div', { class: 'note', style: 'color:var(--warn)' }, `⚠ ${plural(r.droppedLabels.length, 'subject')} with a missing value ${r.droppedLabels.length === 1 ? 'was' : 'were'} left out (${r.droppedLabels.slice(0, 6).join('; ')}${r.droppedLabels.length > 6 ? '; …' : ''}): repeated-measures ANOVA needs every subject complete. The mixed-effects model would use every value.`) : null,
        r.boundary ? el('div', { class: 'note', style: 'color:var(--warn)' }, r.mode === 'mixed'
          ? '⚠ An estimated variance between subjects is zero and was held there: that part of the matching removed no variation.'
          : (r.sphericity ? '⚠ Subjects vary less than the residual, so the fitted model used for the comparisons holds the subject variance at zero; the comparisons then differ slightly from ones built on the ANOVA mean squares.' : null)) : null,
        el('div', { class: 'section-label' }, 'Cell means of the values analyzed (mean ± SD)'), cmeans,
        ...(ph.parts ? twoWayBothNodes(ph, spec) : [el('div', { class: 'section-label' }, 'Multiple comparisons: ' + dirText + ' (' + (controlName ? 'Dunnett vs ' + controlName : posthocName(spec.phmethod)) + familyText + ')'),
          twoWayPosthocTable(ph)]),
        twoWayNoIntervalNote(ph, spec),
        ph.approximate ? el('div', { class: 'note' }, 'Dunnett P values here are approximate (about three decimal places): the correlations between comparisons are fitted with a one-factor structure (Hsu, 1992).') : null,
        ph.families === 'each' && ph.comparisons.length && ph.comparisons.length === ph.familyCount && spec.phmethod !== 'lsd'
          ? el('div', { class: 'note' }, 'Each family holds a single comparison, so there is nothing to correct: adjusted and individual P values are the same.') : null,
        METHOD_HINTS[ph.parts ? ph.method : spec.phmethod] ? el('div', { class: 'note' }, METHOD_HINTS[ph.parts ? ph.method : spec.phmethod]) : null);
      const sigInfo = phSigForGrouped(ph);
      return wrap(title, node, { chartType: 'grouped', cells: r.cells, rowNames: sg.rowNames, colNames: sg.colNames, opts: { title: table.name, yLabel: 'Value', errorType: 'sem', sig: sigInfo.sig, sigNote: sigInfo.note } });
    }

    if (kind === 'twoway') {
      const cm = table.cellsMatrix();
      const m = T.twoWayANOVA(cm.cells, cm.rowNames, cm.colNames, { rowFactor: spec.rowFactor, colFactor: spec.colFactor, interaction: spec.interaction });
      if (m.error) {
        const node = card('Two-way ANOVA', el('div', { class: 'verdict warn' }, el('span', { class: 'vicon' }, '⚠'), el('span', {}, m.error)));
        return wrap('Two-way ANOVA', node, null);
      }
      const at = el('table', { class: 'stats' });
      at.append(el('thead', {}, el('tr', {}, ...['Source', 'SS', 'df', 'MS', 'F', 'P', 'ηp²'].map((h) => el('th', {}, h)))));
      const tb = el('tbody');
      m.effects.forEach((e) => tb.append(el('tr', {}, el('td', {}, e.name), el('td', { class: 'num' }, num(e.ss)), el('td', { class: 'num' }, e.df), el('td', { class: 'num' }, num(e.ms)), el('td', { class: 'num' }, num(e.F, 4)), el('td', { class: 'num' }, pCell(e.p)), el('td', { class: 'num' }, num(e.partialEta2, 3)))));
      tb.append(el('tr', {}, el('td', {}, 'Residual'), el('td', { class: 'num' }, num(m.residual.ss)), el('td', { class: 'num' }, m.residual.df), el('td', { class: 'num' }, num(m.residual.ms)), el('td', {}, ''), el('td', {}, ''), el('td', {}, '')));
      at.append(tb);
      const sigEffects = m.effects.filter((e) => e.p < 0.05);
      // Effect names carry the user's factor names: inserted as text, never parsed as markup.
      const vnode = sigEffects.length
        ? el('div', { class: 'verdict sig' }, el('span', { class: 'vicon' }, '✓'), el('span', {}, 'Significant: ' + sigEffects.map((e) => e.name + ' (' + (e.p < 0.0001 ? 'p < 0.0001' : 'p = ' + fmtP(e.p)) + ')').join('; ')))
        : el('div', { class: 'verdict ns' }, el('span', { class: 'vicon' }, '○'), el('span', {}, 'No effect reached significance.'));
      const cmeans = el('table', { class: 'stats' });
      cmeans.append(el('thead', {}, el('tr', {}, el('th', {}, spec.rowFactor + ' \\ ' + spec.colFactor), ...cm.colNames.map((c) => el('th', {}, c)))));
      const cb = el('tbody');
      cm.rowNames.forEach((rn, i) => cb.append(el('tr', {}, el('td', {}, rn), ...cm.colNames.map((_, j) => el('td', { class: 'num' }, m.cellN[i][j] ? num(m.cellMeans[i][j]) + ' ±' + num(m.cellSD[i][j], 2) + ' (n=' + m.cellN[i][j] + ')' : '—')))));
      cmeans.append(cb);
      const ph = T.twoWayPosthoc(m, spec.phmethod, spec.phdir, { control: spec.phcontrol, families: twoWayFamily(spec) });
      counted = twoWayCount(ph, spec);
      const controlName = spec.phmethod === 'dunnett' ? twoWayControlLevels(table, ph.direction)[ph.control] : null;
      const familyUnit = ph.direction === 'colsWithinRow' ? spec.rowFactor : spec.colFactor;
      const familyText = ph.families === 'each' ? '; one family per ' + familyUnit : ph.families === 'all' ? '; one family for all comparisons' : '';
      const dirTextMap = {
        colsWithinRow: spec.colFactor + ' within each ' + spec.rowFactor,
        rowsWithinCol: spec.rowFactor + ' within each ' + spec.colFactor,
        colMeans: spec.colFactor + ' means (main effect, averaged over ' + spec.rowFactor + ')',
        rowMeans: spec.rowFactor + ' means (main effect, averaged over ' + spec.colFactor + ')',
        cells: 'every cell mean vs every other cell',
      };
      const dirText = dirTextMap[ph.direction] || dirTextMap.colsWithinRow;
      // Difference in change: only when the design qualifies (interaction fitted, two values in
      // every cell, a factor with two levels). The spread check: whenever every cell has two values.
      const ic = T.interactionContrasts(m);
      const everyCellTwo = m.cellN.every((row) => row.every((k) => k >= 2));
      const icNodes = ic && ic.lines.some((l) => l.pooled) ? interactionContrastNodes(ic) : null;
      const icReport = icNodes && ic.twoByTwo ? ic.lines[0] : null;
      const node = card('Two-way ANOVA', vnode, at, icNodes,
        m.interaction ? null : m.replicated
          ? el('div', { class: 'note' }, 'Main effects only: the interaction term was left out of the model, as chosen.')
          : el('div', { class: 'note', style: 'color:var(--warn)' }, '⚠ Only one value per cell — the interaction cannot be estimated, so this fits an additive model (assumes no interaction).'),
        el('div', { class: 'section-label' }, 'Cell means (mean ± SD)'), cmeans,
        ...(ph.parts ? twoWayBothNodes(ph, spec) : [el('div', { class: 'section-label' }, 'Multiple comparisons: ' + dirText + ' (' + (controlName ? 'Dunnett vs ' + controlName : posthocName(spec.phmethod)) + familyText + ')'),
          twoWayPosthocTable(ph)]),
        twoWayNoIntervalNote(ph, spec),
        m.interaction ? null : el('div', { class: 'note' }, (ph.requestedDirection !== ph.direction ? 'Comparisons within a row or column need an interaction term, and this model has none, so the matching main effect is compared instead. ' : '')
          + 'These comparisons use the model’s estimated marginal means: each level’s predicted mean, averaged evenly over the other factor.'),
        ph.approximate ? el('div', { class: 'note' }, 'Dunnett P values here are approximate (about three decimal places): with unequal cell sizes the correlations between comparisons are fitted with a one-factor structure (Hsu, 1992).') : null,
        ph.families === 'each' && ph.comparisons.length && ph.comparisons.length === ph.familyCount && spec.phmethod !== 'lsd'
          ? el('div', { class: 'note' }, 'Each family holds a single comparison, so there is nothing to correct: adjusted and individual P values are the same.') : null,
        METHOD_HINTS[ph.parts ? ph.method : spec.phmethod] ? el('div', { class: 'note' }, METHOD_HINTS[ph.parts ? ph.method : spec.phmethod]) : null,
        residualNormalityNote(cm.cells),
        everyCellTwo ? spreadCheckNote(cm.cells, !!icNodes) : null,
        icReport && icReport.pooled ? apaLine(`Difference in change (${icReport.b} − ${icReport.a}): ${num(icReport.estimate, 3)}, 95% CI ${num(icReport.pooled.lo, 3)} to ${num(icReport.pooled.hi, 3)}.`) : null);
      const sigInfo = phSigForGrouped(ph);
      const gspec = { chartType: 'grouped', cells: cm.cells, rowNames: cm.rowNames, colNames: cm.colNames, opts: { title: table.name, yLabel: 'Value', errorType: 'sem', sig: sigInfo.sig, sigNote: sigInfo.note } };
      return wrap('Two-way ANOVA', node, gspec);
    }

    if (kind === 'multi-t') {
      const sg = table.subcolumnGrid(), cm = table.cellsMatrix();
      const test = spec.test || 'welch', correction = spec.correction || 'holm-sidak';
      const rank = test === 'mannwhitney' || test === 'wilcoxon', matched = test === 'paired' || test === 'wilcoxon' || test === 'perm-paired';
      const perm = test === 'perm-welch' || test === 'perm-paired';
      const title = test === 'mannwhitney' ? 'Multiple Mann-Whitney tests' : test === 'wilcoxon' ? 'Multiple Wilcoxon tests' : perm ? 'Multiple permutation tests' : 'Multiple t tests';
      // Column groups within each row (as before), rows within each column group, or both (project version 27).
      const dir = multiTDirection(spec), u = MT_UNIT[dir], us = u + 's';
      const chosen = multiTItems(spec, sg);
      const res = T.multipleTests(chosen.items.map(({ label, aName, bName, a, b }) => ({ label, aName, bName, a, b })), { test, correction });
      // With both directions a row's or column group's name alone does not say which comparison it is.
      const named = (r) => (dir === 'simpleBoth' ? r.label + ': ' + r.a + ' vs ' + r.b : r.label);
      const missingNote = chosen.missing ? el('div', { class: 'note', style: 'color:var(--warn)' },
        '⚠ ' + (chosen.missing === 1 ? 'One chosen comparison refers' : chosen.missing + ' chosen comparisons refer') + ' to a row or column group that no longer has data, and was left out.') : null;
      if (!res.tested) {
        const message = chosen.items.length ? 'None of the chosen ' + us + ' can be tested: ' + res.rows.map((r) => named(r) + ' ' + r.error).join('; ') + '.'
          : MT_NONE_CHOSEN[dir];
        return { title: title + ' unavailable', html: card(title + ' unavailable', el('div', { class: 'verdict warn multi-t-unavailable', role: 'status' }, message), missingNote), error: message };
      }
      const fdr = /^fdr-/.test(correction), plain = correction === 'none';
      const adjHead = fdr ? 'q (FDR)' : 'P (adj)';
      const centre = rank ? 'Median' : 'Mean';
      // One table, or with both directions one per direction under its own label (as Two-way ANOVA's Both).
      const tableOf = (head, rows) => {
      const cols = [head, 'Comparison', centre + ' 1', centre + ' 2', matched ? 'Pairs' : 'n'].concat(rank ? [test === 'wilcoxon' ? 'W' : 'U'] : [matched ? 'Mean diff' : 'Difference', 't'].concat(perm ? [] : ['df']), plain ? ['P', ''] : ['P', adjHead, '']);
      const tbl = el('table', { class: 'stats posthoc multi-t' });
      tbl.append(el('thead', {}, el('tr', {}, ...cols.map((h) => el('th', {}, h)))));
      const tb = el('tbody');
      rows.forEach((r) => {
        const lead = [el('td', {}, r.label), el('td', {}, r.a + ' vs ' + r.b),
          el('td', { class: 'num' }, num(rank ? r.median1 : r.mean1)), el('td', { class: 'num' }, num(rank ? r.median2 : r.mean2)),
          el('td', { class: 'num' }, matched ? r.pairs : r.n1 + ', ' + r.n2)];
        if (r.error) { tb.append(el('tr', { class: 'multi-t-skipped' }, ...lead, el('td', { colspan: cols.length - lead.length, class: 'muted' }, 'Not tested: ' + r.error + '.'))); return; }
        const stat = rank ? [el('td', { class: 'num' }, num(r.stat, 1))] : [el('td', { class: 'num' }, num(r.diff)), el('td', { class: 'num' }, num(r.stat, 3))].concat(perm ? [] : [el('td', { class: 'num' }, num(r.df, test === 'welch' ? 2 : 0))]);
        tb.append(el('tr', {}, ...lead, ...stat, el('td', { class: 'num' }, pCell(r.pRaw)), plain ? null : el('td', { class: 'num' }, pCell(r.p)), el('td', { class: 'num sig-star' }, r.sig ? stars(r.p) : 'ns')));
      });
      tbl.append(tb);
      return tbl;
      };
      const tables = dir === 'simpleBoth'
        ? [['colsWithinRow', 'Column groups within each row', 'Row'], ['rowsWithinCol', 'Rows within each column group', 'Column group']].flatMap(([d, label, head]) => {
          const rows = res.rows.filter((r, k) => chosen.items[k].dir === d);
          return rows.length ? [el('div', { class: 'section-label multi-t-direction' }, label), tableOf(head, rows)] : [];
        })
        : [tableOf(dir === 'rowsWithinCol' ? 'Column group' : 'Row', res.rows)];
      const tested = res.rows.filter((r) => !r.error), hits = tested.filter((r) => r.sig);
      counted = { n: tested.length, corrected: !plain };
      const word = fdr ? (hits.length === 1 ? 'is a discovery' : 'are discoveries') : (hits.length === 1 ? 'differs significantly' : 'differ significantly');
      const vnode = hits.length
        ? el('div', { class: 'verdict sig' }, el('span', { class: 'vicon' }, '✓'), el('span', {}, `${hits.length} of ${tested.length} ${tested.length === 1 ? u : us} ${word}: ` + hits.map((r) => `${named(r)} (${fdr ? 'q' : 'p'} ${/^[<>]/.test(fmtP(r.p)) ? fmtP(r.p) : '= ' + fmtP(r.p)})`).join('; ') + '.'))
        : el('div', { class: 'verdict ns' }, el('span', { class: 'vicon' }, '○'), el('span', {}, tested.length === 1 ? `The ${u} tested shows no significant difference.` : `None of the ${tested.length} ${us} tested ${fdr ? 'is a discovery' : 'differs significantly'}.`));
      const adjText = (r) => (plain ? '' : `, ${fdr ? 'q' : 'adjusted p'} ${/^[<>]/.test(fmtP(r.p)) ? fmtP(r.p) : '= ' + fmtP(r.p)}`);
      const report = tested.map((r) => rank
        ? `${r.label}: ${r.a} (Mdn = ${num(r.median1, 3)}) vs ${r.b} (Mdn = ${num(r.median2, 3)}), ${test === 'wilcoxon' ? 'W' : 'U'} = ${num(r.stat, 1)}, ${pText(r.pRaw)}${adjText(r)}.`
        : perm ? `${r.label}: ${r.a} (M = ${num(r.mean1, 3)}, SD = ${num(r.sd1, 3)}) vs ${r.b} (M = ${num(r.mean2, 3)}, SD = ${num(r.sd2, 3)}), ${test === 'perm-paired' ? 'paired permutation test, mean difference = ' + num(r.diff, 3) : 'permutation test with Welch’s t = ' + num(r.stat, 3)}, ${pText(r.pRaw)}${adjText(r)}.`
          : `${r.label}: ${r.a} (M = ${num(r.mean1, 3)}, SD = ${num(r.sd1, 3)}) vs ${r.b} (M = ${num(r.mean2, 3)}, SD = ${num(r.sd2, 3)}), t(${num(r.df, test === 'welch' ? 2 : 0)}) = ${num(r.stat, 3)}, ${pText(r.pRaw)}${adjText(r)}.`);
      const exact = rank ? (tested.every((r) => r.method.startsWith('exact')) ? 'P values are exact.' : tested.some((r) => r.method.startsWith('exact')) ? 'P values are exact where the row is small enough; larger rows use the normal approximation.' : 'P values use the normal approximation.')
        : perm ? (tested.every((r) => r.method === 'exact') ? 'Permutation P values are exact: every rearrangement was counted.' : `Permutation P values are exact where a row has at most ${T.PERM_EXACT_MAX.toLocaleString('en-US')} rearrangements, otherwise estimated from ${T.PERM_RESAMPLES.toLocaleString('en-US')} random ones (fixed seed).`)
          + (test === 'perm-welch' ? ' Welch’s t is the measure, so the two groups may have different SDs; normality is not assumed.' : ' Normality is not assumed.') : '';
      const node = card(title + MT_TITLE[dir], vnode,
        el('div', { class: 'section-label' }, ROW_TEST_NAMES[test].replace(/^./, (ch) => ch.toUpperCase()) + ' on each ' + u + ' (' + (plain ? 'no correction' : posthocName(correction)) + ')'),
        ...tables,
        el('div', { class: 'note' }, MT_POOL_NOTE[dir] + ' P values are two-tailed. ' + exact
          + (matched ? ' Values are matched by subcolumn, and a pair with a missing value is left out.' : test === 'welch' ? ' Welch’s test does not assume the two groups have equal SDs.' : test === 'student' ? ' Student’s test assumes the two groups of ' + (dir === 'colsWithinRow' ? 'a row' : 'each comparison') + ' have equal SDs.' : '')),
        plain ? el('div', { class: 'note' }, METHOD_HINTS.none)
          : el('div', { class: 'note' }, tested.length === 1 ? 'Only one ' + u + ' was tested, so there is nothing to correct: the adjusted and individual P values are the same.'
            : `The ${tested.length} ${us} tested form one family for the correction.` + (METHOD_HINTS[correction] ? ' ' + METHOD_HINTS[correction] : '')),
        missingNote,
        el('div', {}, el('div', { class: 'section-label' }, 'Report text'), ...report.map((line) => el('div', { class: 'apa' }, line))));
      let shown = 0;
      // A column group's bracket spans from its bar in one row to its bar in the other.
      const sig = chosen.items.map((c, k) => ({ c, r: res.rows[k] })).filter((x) => !x.r.error).map(({ c, r }) => {
        const on = r.sig && shown < 8; if (on) shown++;
        return { ca: c.ca, ja: c.ja, cb: c.cb, jb: c.jb, name: r.label + ': ' + r.a + ' vs ' + r.b, label: stars(r.p), p: r.p, sig: !!r.sig, on };
      });
      return wrap(title, node, { chartType: 'grouped', cells: cm.cells, rowNames: cm.rowNames, colNames: cm.colNames, opts: { title: table.name, yLabel: 'Value', errorType: 'sem', sig } });
    }

    if (kind === 'srh') {
      const cm = table.cellsMatrix();
      const m = T.scheirerRayHare(cm.cells, cm.rowNames, cm.colNames, { rowFactor: spec.rowFactor, colFactor: spec.colFactor });
      if (m.error) {
        const node = card('Scheirer-Ray-Hare', el('div', { class: 'verdict warn' }, el('span', { class: 'vicon' }, '⚠'), el('span', {}, m.error)));
        return wrap('Scheirer-Ray-Hare', node, null);
      }
      const at = el('table', { class: 'stats' });
      at.append(el('thead', {}, el('tr', {}, ...['Source', 'H', 'df', 'P'].map((h) => el('th', {}, h)))));
      at.append(el('tbody', {}, ...m.effects.map((e) => el('tr', {}, el('td', {}, e.name), el('td', { class: 'num' }, num(e.H, 4)), el('td', { class: 'num' }, e.df), el('td', { class: 'num' }, pCell(e.p))))));
      const sigEffects = m.effects.filter((e) => e.p < 0.05);
      // Effect names carry the user's factor names: inserted as text, never parsed as markup.
      const vnode = sigEffects.length
        ? el('div', { class: 'verdict sig' }, el('span', { class: 'vicon' }, '✓'), el('span', {}, 'Significant: ' + sigEffects.map((e) => e.name + ' (' + (e.p < 0.0001 ? 'p < 0.0001' : 'p = ' + fmtP(e.p)) + ')').join('; ')))
        : el('div', { class: 'verdict ns' }, el('span', { class: 'vicon' }, '○'), el('span', {}, 'No effect reached significance.'));
      // cell medians (nonparametric summary)
      const med = (arr) => { const s = arr.slice().sort((x, y) => x - y); return T.quantile(s, 0.5); };
      const cmed = el('table', { class: 'stats' });
      cmed.append(el('thead', {}, el('tr', {}, el('th', {}, spec.rowFactor + ' \\ ' + spec.colFactor), ...cm.colNames.map((c) => el('th', {}, c)))));
      cmed.append(el('tbody', {}, ...cm.rowNames.map((rn, i) => el('tr', {}, el('td', {}, rn), ...cm.colNames.map((_, j) => el('td', { class: 'num' }, cm.cells[i][j].length ? num(med(cm.cells[i][j])) + ' (n=' + cm.cells[i][j].length + ')' : '—'))))));
      const node = card('Scheirer-Ray-Hare test (nonparametric two-way)', vnode, at,
        m.interaction ? null : el('div', { class: 'note', style: 'color:var(--warn)' }, '⚠ Only one value per cell — the interaction cannot be estimated (additive model).'),
        el('div', { class: 'section-label' }, 'Cell medians'), cmed,
        el('div', { class: 'note' }, 'H statistics are compared to the chi-square distribution. This is the two-way analogue of the Kruskal-Wallis test.'));
      const gspec = { chartType: 'grouped', cells: cm.cells, rowNames: cm.rowNames, colNames: cm.colNames, opts: { title: table.name, yLabel: 'Value', errorType: 'sem' } };
      return wrap('Scheirer-Ray-Hare', node, gspec);
    }
    throw new Error('Unknown analysis: ' + kind);
  }

  function assumptionNote(...arrs) {
    const checks = arrs.map((a, i) => { if (a.length < 3) return null; const sw = N.shapiroWilk(a); return sw.error ? null : { i, p: sw.p }; }).filter(Boolean);
    if (!checks.length) return null;
    const bad = checks.filter((c) => c.p < 0.05);
    return el('div', { class: 'assump ' + (bad.length ? 'fail' : 'pass') },
      bad.length ? `⚠ Normality check: ${bad.length} group(s) deviate from normal (Shapiro-Wilk p < 0.05). Consider a non-parametric test (Mann-Whitney/Wilcoxon).` : '✓ Normality check passed (Shapiro-Wilk p ≥ 0.05 for all groups).');
  }
  function assumptionNoteMulti(groups) { return assumptionNote(...groups.map((g) => g.values)); }
  // The lognormal t test's check: Shapiro-Wilk on the logarithms of each group. lognormalCheck names the
  // rank test to consider instead (the lognormal one-way ANOVA: the Kruskal-Wallis test).
  function lognormalAssumptionNote(...arrs) { return lognormalCheck(arrs, 'the Mann-Whitney test'); }
  function lognormalCheck(arrs, alt) {
    const checks = arrs.map((a, i) => { if (a.length < 3) return null; const sw = N.shapiroWilk(a.map(Math.log)); return sw.error ? null : { i, p: sw.p }; }).filter(Boolean);
    if (!checks.length) return null;
    const bad = checks.filter((c) => c.p < 0.05);
    return el('div', { class: 'assump ' + (bad.length ? 'fail' : 'pass') },
      bad.length ? `⚠ Lognormality check: ${bad.length} group(s) deviate from lognormal (Shapiro-Wilk on the logarithms, p < 0.05). Consider ${alt}.` : '✓ Lognormality check passed (Shapiro-Wilk on the logarithms, p ≥ 0.05 for all groups).');
  }

  function posthocName(m) {
    return {
      tukey: 'Tukey HSD', dunnett: "Dunnett (vs control)", bonferroni: 'Bonferroni', sidak: 'Šídák', 'holm-sidak': 'Holm-Šídák', holm: 'Holm-Bonferroni', custom: 'Selected comparisons',
      snk: 'Newman-Keuls', lsd: 'Fisher’s LSD', 'fdr-bh': 'FDR, Benjamini-Hochberg', 'fdr-bky': 'FDR, two-stage Benjamini-Krieger-Yekutieli', 'fdr-by': 'FDR, Benjamini-Yekutieli',
      'games-howell': 'Games-Howell', 'tamhane-t2': 'Tamhane T2', 'dunnett-t3': 'Dunnett T3', trend: 'linear trend', off: 'no multiple comparisons', none: 'uncorrected',
    }[m] || m;
  }
  const dunnName = (m) => (m === 'off' ? 'no multiple comparisons' : posthocName(m));
  // Heading of the P column: adjusted, uncorrected, or an FDR q value.
  function pHeading(method) {
    if (/^fdr-/.test(method)) return 'q (FDR)';
    if (method === 'lsd' || method === 'none') return 'P (uncorrected)';
    return method === 'tukey' || method === 'dunnett' ? 'P' : 'P (adj)';
  }
  // Columns follow what the method provides: simultaneous 95% intervals where they
  // exist, q for studentized-range methods, and df when it differs between pairs.
  // ratio (the lognormal one-way ANOVA): each comparison as the ratio of geometric means and its interval (lognormalRatios).
  function posthocTable(ph, method, isDunn, ratio) {
    const rows = ph.comparisons, lo = ratio ? 'ratioLo' : 'ci95lo', hi = ratio ? 'ratioHi' : 'ci95hi';
    const hasCI = !isDunn && rows.length > 0 && rows.every((c) => Number.isFinite(c[lo]) && Number.isFinite(c[hi]));
    const useQ = !isDunn && rows.some((c) => c.q !== undefined);
    const hasDf = !isDunn && rows.some((c) => c.df !== rows[0].df);
    const cols = ['Comparison'].concat(isDunn ? ['z'] : [ratio ? 'Ratio' : 'Mean diff'].concat(hasCI ? [ratio ? '95% CI of ratio' : '95% CI'] : [], [useQ ? 'q' : 't'], hasDf ? ['df'] : []), [pHeading(method), '']);
    const t = el('table', { class: 'stats posthoc' });
    t.append(el('thead', {}, el('tr', {}, ...cols.map((h) => el('th', {}, h)))));
    const tb = el('tbody');
    if (!rows.length) tb.append(el('tr', {}, el('td', { colspan: cols.length, class: 'muted' }, 'No comparisons selected.')));
    rows.forEach((c) => {
      const cells = [el('td', {}, `${c.a} vs ${c.b}`)];
      if (isDunn) cells.push(el('td', { class: 'num' }, num(c.z, 3)));
      else {
        cells.push(el('td', { class: 'num' }, num(ratio ? c.ratio : c.diff)));
        if (hasCI) cells.push(el('td', { class: 'num' }, `${num(c[lo], 3)} – ${num(c[hi], 3)}`));
        cells.push(el('td', { class: 'num' }, useQ ? num(c.q, 3) : num(c.t, 3)));
        if (hasDf) cells.push(el('td', { class: 'num' }, num(c.df, 2)));
      }
      cells.push(el('td', { class: 'num' }, pCell(c.p)), el('td', { class: 'num sig-star' }, c.sig ? stars(c.p) : 'ns'));
      tb.append(el('tr', {}, ...cells));
    });
    t.append(tb); return t;
  }
  // The comparison section of a means analysis (one-way or repeated-measures ANOVA):
  // its result nodes and the brackets offered to the graph. `anova` enables the trend test.
  // opts.ratio: the comparisons are ratios of geometric means (the lognormal one-way ANOVA).
  function meanComparisons(spec, groups, run, anova, opts = {}) {
    const mode = spec.posthoc;
    if (mode === 'off') return { nodes: [], sig: [] };
    if (mode === 'trend' && anova) {
      const tr = T.linearTrend(anova);
      return {
        sig: [], nodes: [
          el('div', { class: 'section-label' }, 'Test for linear trend (left-to-right column order)'),
          statsTable([['Slope (change per column)', num(tr.slope)], ['R²', num(tr.r2, 4)],
            ['Linear trend', [`F(1, ${tr.df2}) = ${num(tr.F, 4)}, `, pCell(tr.p, true)]],
            ['Departure from a straight line', tr.nonlinear.df > 0 ? [`F(${tr.nonlinear.df}, ${tr.df2}) = ${num(tr.nonlinear.F, 4)}, `, pCell(tr.nonlinear.p, true)] : '—']]),
          el('div', { class: 'note' }, (tr.p < 0.05 ? 'The means change steadily across the column order.' : 'No significant linear trend across the column order.')
            + (tr.nonlinear.p < 0.05 ? ' The means also depart from a straight line, so a linear trend does not describe them fully.' : '')),
        ],
      };
    }
    const control = groups[spec.control || 0];
    if ((mode === 'dunnett' || spec.family === 'control') && !control) throw new Error('the control group of this analysis has no data.');
    if (mode === 'custom') chosenPairsGone(spec, groups);
    const ph = run(mode, { control: spec.control, pairs: spec.pairs, correction: spec.correction, family: spec.family });
    const method = mode === 'custom' ? (spec.correction || 'sidak') : (mode || 'tukey');
    const label = mode === 'dunnett' ? 'Dunnett vs ' + control.name
      : mode === 'custom' ? 'Selected comparisons (' + posthocName(method) + ')'
        : spec.family === 'control' ? 'each vs ' + control.name + ' (' + posthocName(method) + ')' : posthocName(method);
    const family = mode === 'custom' ? 'custom' : mode === 'dunnett' || spec.family === 'control' ? 'control' : 'all';
    const ciText = ph.comparisons.length ? noIntervalText(method, comparisonMethods(spec.kind, family, spec.kind === 'anova' && spec.equalSD === false ? { equalSD: false } : undefined)) : null;
    return {
      ph, sig: sigFromPosthoc(ph, groups), count: { n: ph.comparisons.length, corrected: !['lsd', 'none'].includes(method) }, nodes: [
        el('div', { class: 'section-label' }, 'Post-hoc: ' + label),
        posthocTable(ph, method, false, opts.ratio),
        opts.ratio ? el('div', { class: 'note ratio-note' }, family === 'control' ? 'Ratio: each group’s geometric mean ÷ the control’s; 1 means no difference.' : 'Ratio: the first group’s geometric mean ÷ the second’s; 1 means no difference.') : null,
        ciText ? el('div', { class: 'note no-interval-note' }, ciText) : null,
        METHOD_HINTS[method] ? el('div', { class: 'note' }, METHOD_HINTS[method]) : null,
      ],
    };
  }
  // Chosen comparisons that name a group the analysis does not have (their columns were deleted
  // or have no data left) stop the analysis; it would otherwise compare other groups, or every pair.
  function chosenPairsGone(spec, groups) {
    if (Array.isArray(spec.pairs) && spec.pairs.some((pr) => !Array.isArray(pr) || !groups[pr[0]] || !groups[pr[1]])) throw new Error('the comparisons chosen for this analysis are no longer in the table.');
  }
  // The comparison section of a rank analysis (Kruskal-Wallis or Friedman): Dunn's test, or with
  // spec.pairtest (project version 24) a Mann-Whitney / Wilcoxon test of each pair. `testName`
  // names the overall test in the report line.
  function rankComparisons(spec, groups, run, testName) {
    const method = spec.posthoc || 'holm-sidak';
    if (method === 'off') return { nodes: [], sig: [] };
    chosenPairsGone(spec, groups);
    const control = groups[spec.control || 0];
    if (spec.family === 'control' && !control) throw new Error('the control group of this analysis has no data.');
    const family = (Array.isArray(spec.pairs) && spec.pairs.length) ? 'selected pairs, ' : spec.family === 'control' ? 'each vs ' + control.name + ', ' : '';
    const pairTest = pairTestOf(spec);
    if (pairTest) return pairRankComparisons(spec, groups, method, family, pairTest, testName);
    // A saved choice this version does not know is computed as Dunn's, and the sheet says so.
    const unknown = spec.pairtest != null && spec.pairtest !== 'dunn';
    const ph = run(spec.posthoc, { pairs: spec.pairs, family: spec.family, control: spec.control });
    return {
      ph, sig: sigFromPosthoc(ph, groups), count: { n: ph.comparisons.length, corrected: method !== 'none' }, nodes: [
        el('div', { class: 'section-label' }, (method === 'bonferroni' ? "Dunn's multiple comparisons test (" : "Dunn's post-hoc (") + family + dunnName(method) + ')'),
        posthocTable(ph, method, true),
        method === 'bonferroni' ? el('div', { class: 'note' }, DUNN_BONFERRONI_HINT) : METHOD_HINTS[method] ? el('div', { class: 'note' }, METHOD_HINTS[method]) : null,
        unknown ? el('div', { class: 'note pairtest-unknown', style: 'color:var(--warn)' }, `⚠ This analysis asks for a comparison test this version of MinaStat does not know (“${String(spec.pairtest)}”), so Dunn’s test was used.`) : null,
      ],
    };
  }
  // Mann-Whitney (Kruskal-Wallis) or Wilcoxon matched-pairs (Friedman) test of each pair on its own
  // values, then one correction over the pairs that could be tested (T.pairwiseRankPosthoc).
  function pairRankComparisons(spec, groups, method, family, pairTest, testName) {
    const paired = pairTest === 'wilcoxon', name = PAIR_TEST_NAMES[pairTest];
    const ph = T.pairwiseRankPosthoc(groups, method, { paired, pairs: spec.pairs, family: spec.family, control: spec.control });
    const plain = method === 'none', fdr = /^fdr-/.test(method), head = pHeading(method);
    const how = { exact: 'exact', 'exact (ties)': 'exact, ties included', 'normal approximation': 'normal approximation', 'normal approximation (tie-corrected)': 'normal approximation, tie-corrected' };
    const t = el('table', { class: 'stats posthoc rank-pairs' });
    const cols = ['Comparison', paired ? 'Pairs' : 'n', paired ? 'W' : 'U', 'P', 'P from'].concat(plain ? [] : [head], ['']);
    t.append(el('thead', {}, el('tr', {}, ...cols.map((h) => el('th', {}, h)))));
    const tb = el('tbody');
    if (!ph.comparisons.length) tb.append(el('tr', {}, el('td', { colspan: cols.length, class: 'muted' }, 'No comparisons selected.')));
    ph.comparisons.forEach((c) => {
      const n = paired ? String(c.pairs) + (c.nonzero != null && c.nonzero < c.pairs ? ` (${c.nonzero} non-zero)` : '') : c.n1 + ', ' + c.n2;
      const lead = [el('td', {}, `${c.a} vs ${c.b}`), el('td', { class: 'num' }, n)];
      if (c.error) { tb.append(el('tr', { class: 'rank-pair-skipped' }, ...lead, el('td', { colspan: cols.length - lead.length, class: 'muted' }, 'Not tested: ' + c.error + '.'))); return; }
      tb.append(el('tr', {}, ...lead, el('td', { class: 'num' }, num(c.stat, 1)), el('td', { class: 'num' }, pCell(c.pRaw)), el('td', {}, how[c.how] || c.how),
        plain ? null : el('td', { class: 'num' }, pCell(c.p)), el('td', { class: 'num sig-star' }, c.sig ? stars(c.p) : 'ns')));
    });
    t.append(tb);
    const tested = ph.comparisons.filter((c) => !c.error);
    const exact = tested.every((c) => c.how.startsWith('exact')) ? 'Every P value is exact.' : tested.some((c) => c.how.startsWith('exact'))
      ? 'P values are exact where the pair is small enough; larger pairs use the normal approximation with continuity correction.' : 'P values use the normal approximation with continuity correction.';
    const correction = plain ? 'no correction' : posthocName(method);
    const adjText = (c) => `${plain ? 'p' : fdr ? 'q' : 'adjusted p'} ${/^[<>]/.test(fmtP(c.p)) ? fmtP(c.p) : '= ' + fmtP(c.p)}`;
    return {
      ph, sig: sigFromPosthoc({ comparisons: tested }, groups), count: { n: tested.length, corrected: !plain }, nodes: [
        el('div', { class: 'section-label' }, name + ' test for each pair (' + family + correction + ')'),
        t,
        el('div', { class: 'note rank-pairs-note' }, paired
          ? 'Each pair was tested on its own values (Wilcoxon matched-pairs), so adding or removing a column does not change the other pairs, apart from which rows have a value in every column. Dunn’s test instead compares rank sums from ranks within each row across all columns. Choose the comparison test before looking at the results.'
          : 'Each pair was tested on its own values (Mann-Whitney), so adding or removing a group does not change the other pairs. Dunn’s test instead ranks all groups together. Choose the comparison test before looking at the results.'),
        el('div', { class: 'note' }, 'P values are two-tailed. ' + (tested.length ? exact : '') + (paired ? ' Only the rows the Friedman test analyzed are used; zero differences are omitted.' : '')
          + (plain ? '' : tested.length > 1 ? ` The ${tested.length} comparisons tested form one family for the correction.` : tested.length === 1 ? ' Only one comparison was tested, so the adjusted and individual P values are the same.' : ' No comparison could be tested.')),
        plain ? el('div', { class: 'note' }, METHOD_HINTS.none) : METHOD_HINTS[method] ? el('div', { class: 'note' }, METHOD_HINTS[method]) : null,
        // With a correction the sentence names it and how many comparisons it covered (M5).
        tested.length ? apaLine(`${testName}; ${name} comparisons, ${correction}${plain ? '' : ', ' + plural(tested.length, 'comparison')}: ` + tested.map((c) => `${c.a} vs ${c.b}, ${paired ? 'W' : 'U'} = ${num(c.stat, 1)}, ${adjText(c)}`).join('; ') + '.') : null,
      ],
    };
  }
  // The comparisons of a permutation ANOVA: a Welch permutation test of each pair on its own
  // two groups, one correction over the pairs that could be tested.
  function permComparisons(spec, groups) {
    const method = spec.posthoc || 'holm-sidak';
    if (method === 'off') return { nodes: [], sig: [] };
    chosenPairsGone(spec, groups);
    const control = groups[spec.control || 0];
    if (spec.family === 'control' && !control) throw new Error('the control group of this analysis has no data.');
    const ph = T.permPosthoc(groups, method, { pairs: spec.pairs, family: spec.family, control: spec.control });
    const family = (Array.isArray(spec.pairs) && spec.pairs.length) ? 'selected pairs, ' : spec.family === 'control' ? 'each vs ' + control.name + ', ' : '';
    const plain = method === 'none', head = pHeading(method);
    const t = el('table', { class: 'stats posthoc perm-posthoc' });
    const cols = ['Comparison', 'Mean diff', 'Welch’s t', 'P'].concat(plain ? [] : [head], ['']);
    t.append(el('thead', {}, el('tr', {}, ...cols.map((h) => el('th', {}, h)))));
    const tb = el('tbody');
    if (!ph.comparisons.length) tb.append(el('tr', {}, el('td', { colspan: cols.length, class: 'muted' }, 'No comparisons selected.')));
    ph.comparisons.forEach((c) => {
      if (c.error) { tb.append(el('tr', { class: 'perm-skipped' }, el('td', {}, `${c.a} vs ${c.b}`), el('td', { colspan: cols.length - 1, class: 'muted' }, 'Not tested: ' + c.error + '.'))); return; }
      tb.append(el('tr', {}, el('td', {}, `${c.a} vs ${c.b}`), el('td', { class: 'num' }, num(c.diff)), el('td', { class: 'num' }, num(c.t, 3)), el('td', { class: 'num' }, pCell(c.pRaw)),
        plain ? null : el('td', { class: 'num' }, pCell(c.p)), el('td', { class: 'num sig-star' }, c.sig ? stars(c.p) : 'ns')));
    });
    t.append(tb);
    const tested = ph.comparisons.filter((c) => !c.error);
    const how = tested.every((c) => c.method === 'exact') ? 'Every P value is exact.' : tested.some((c) => c.method === 'exact')
      ? `P values are exact where a pair has at most ${T.PERM_EXACT_MAX.toLocaleString('en-US')} rearrangements, otherwise estimated from ${T.PERM_RESAMPLES.toLocaleString('en-US')} random ones.`
      : `P values are estimated from ${T.PERM_RESAMPLES.toLocaleString('en-US')} random rearrangements per pair.`;
    return {
      ph, sig: sigFromPosthoc({ comparisons: tested }, groups), count: { n: tested.length, corrected: !plain }, nodes: [
        el('div', { class: 'section-label' }, 'Permutation comparisons (' + family + (plain ? 'no correction' : posthocName(method)) + ')'),
        t,
        el('div', { class: 'note' }, 'Each comparison is a Welch permutation test of its own two groups (two-tailed). ' + how
          + (plain ? '' : tested.length > 1 ? ` The ${tested.length} comparisons tested form one family for the correction.` : tested.length === 1 ? ' Only one comparison was tested, so the adjusted and individual P values are the same.' : ' No comparison could be tested.')),
        plain ? el('div', { class: 'note' }, METHOD_HINTS.none) : METHOD_HINTS[method] ? el('div', { class: 'note' }, METHOD_HINTS[method]) : null,
      ],
    };
  }
  // Brown–Forsythe and Bartlett tests of equal variances, shown with one-way ANOVA.
  // lognormal: `groups` hold the logarithms, so the tests compare geometric SDs (the lognormal one-way ANOVA).
  function equalVarianceTests(groups, lognormal) {
    const bf = T.brownForsythe(groups), bt = T.bartlett(groups);
    const line = (r, stat) => r.error ? 'unavailable — ' + r.error : [stat + ', ', pCell(r.p, true)];
    return el('div', {},
      el('div', { class: 'section-label' }, lognormal ? 'Equal geometric SD tests (on the logarithms)' : 'Equal-variance tests'),
      statsTable([['Brown–Forsythe', line(bf, `W(${bf.df1}, ${bf.df2}) = ${num(bf.W, 4)}`)], ['Bartlett', line(bt, `χ²(${bt.df}) = ${num(bt.T, 4)}`)]]),
      el('div', { class: 'note' }, lognormal ? 'A small P value is evidence of unequal geometric SDs; a large one does not prove them equal. Bartlett’s test is sensitive to data that are not lognormal.'
        : 'A small P value is evidence of unequal SDs; a large one does not prove them equal. Bartlett’s test is sensitive to non-normal data.'));
  }
  // Every post-hoc comparison becomes a candidate bracket. Significant ones are shown
  // by default (capped so a busy figure isn't flooded); the rest ride along with on:false
  // so the graph's "Comparisons shown" list can toggle any of them. See renderGraphView.
  function sigFromPosthoc(ph, groups) {
    const idx = {}; groups.forEach((g, i) => { idx[g.name] = i; });
    let shown = 0;
    return ph.comparisons
      .map((c) => ({ i: idx[c.a], j: idx[c.b], name: `${c.a} vs ${c.b}`, label: c.sig ? stars(c.p) : 'ns', p: c.p, sig: !!c.sig }))
      .filter((s) => s.i != null && s.j != null)
      .map((s) => { const on = s.sig && shown < 6; if (on) shown++; return Object.assign(s, { on }); });
  }
  // The note under a two-way comparisons table when its method gives no intervals.
  function twoWayNoIntervalNote(ph, spec) {
    const text = ph.comparisons.length ? noIntervalText(ph.parts ? ph.method : spec.phmethod, TWO_WAY_CI_METHODS) : null;
    return text ? el('div', { class: 'note no-interval-note' }, text) : null;
  }
  // Columns as in the one-way table: simultaneous 95% intervals when the method gives them.
  function twoWayPosthocTable(ph) {
    const t = el('table', { class: 'stats' });
    const hasWithin = ph.direction === 'colsWithinRow' || ph.direction === 'rowsWithinCol';
    const hasCI = ph.comparisons.length > 0 && ph.comparisons.every((c) => Number.isFinite(c.ci95lo) && Number.isFinite(c.ci95hi));
    const statCol = ph.method === 'tukey' ? 'q' : 't', pCol = pHeading(ph.method);
    const cols = (hasWithin ? ['Within'] : []).concat(['Comparison', 'Mean diff'], hasCI ? ['95% CI'] : [], [statCol], ph.perComparisonDf ? ['df'] : [], [pCol, '']);
    t.append(el('thead', {}, el('tr', {}, ...cols.map((h) => el('th', {}, h)))));
    const tb = el('tbody');
    if (!ph.comparisons.length) tb.append(el('tr', {}, el('td', { colspan: cols.length, class: 'muted' }, 'No comparisons available for this design.')));
    ph.comparisons.forEach((c) => {
      const cells = [];
      if (hasWithin) cells.push(el('td', {}, c.within));
      cells.push(el('td', {}, c.a + ' vs ' + c.b), el('td', { class: 'num' }, num(c.diff)));
      if (hasCI) cells.push(el('td', { class: 'num' }, `${num(c.ci95lo, 3)} – ${num(c.ci95hi, 3)}`));
      cells.push(el('td', { class: 'num' }, ph.method === 'tukey' ? num(c.q, 3) : num(c.t, 3)));
      if (ph.perComparisonDf) cells.push(el('td', { class: 'num' }, num(c.df, 2)));
      cells.push(el('td', { class: 'num' }, pCell(c.p)));
      cells.push(el('td', { class: 'num sig-star' }, c.sig ? stars(c.p) : 'ns'));
      tb.append(el('tr', {}, ...cells));
    });
    t.append(tb); return t;
  }
  // The comparisons of a two-direction choice ('simpleBoth' / 'meansBoth'): one heading for
  // the whole analysis, then one section label and one table per direction, worded as the
  // single directions are. Factor and level names go in as text.
  function twoWayBothNodes(ph, spec) {
    const dirText = {
      colsWithinRow: spec.colFactor + ' within each ' + spec.rowFactor,
      rowsWithinCol: spec.rowFactor + ' within each ' + spec.colFactor,
      colMeans: spec.colFactor + ' means (main effect, averaged over ' + spec.rowFactor + ')',
      rowMeans: spec.rowFactor + ' means (main effect, averaged over ' + spec.colFactor + ')',
    };
    const simple = ph.direction === 'simpleBoth';
    const familyText = ph.families === 'all' ? '; one family for all ' + ph.comparisons.length + ' comparisons'
      : simple ? '; one family per row and per column group' : '; one family per factor';
    const nodes = [el('div', { class: 'section-label' }, 'Multiple comparisons: ' + (simple ? 'both simple effects' : 'both main effects') + ' (' + posthocName(ph.method) + familyText + ')')];
    if (ph.dunnettReplaced) nodes.push(el('div', { class: 'note', style: 'color:var(--warn)' }, '⚠ Dunnett compares every level with one control level, and these two sets of comparisons share none, so they were computed with Šídák instead. Choose another method, or a single direction, to change this.'));
    ph.parts.forEach(({ direction }) => nodes.push(el('div', { class: 'section-label' }, dirText[direction]),
      twoWayPosthocTable(Object.assign({}, ph, { direction, comparisons: ph.comparisons.filter((c) => c.direction === direction) }))));
    return nodes;
  }
  // The comparisons a two-way analysis made (M5): all of them, whether a correction was applied, and
  // how many families the correction ran in (the engine's familyCount).
  function twoWayCount(ph, spec) {
    const method = ph.parts ? ph.method : spec.phmethod;
    return { n: ph.comparisons.length, corrected: !['lsd', 'none'].includes(method), families: Number.isInteger(ph.familyCount) ? ph.familyCount : 1 };
  }
  // Map each two-way post-hoc comparison to a significance bracket on the grouped-bar
  // figure (categories = rows, bars-within = column groups). Cell-level comparisons
  // (columns within a row, rows within a column, or every cell vs every cell) reference
  // their two bars via {ca,ja,cb,jb}; a bracket may span bars in the same cluster OR
  // across clusters. Significant ones are shown by default, capped so a busy figure
  // isn't flooded; the rest ride along on:false so the graph's "Comparisons shown" list
  // can toggle any of them. Main-effect comparisons of marginal means (colMeans/rowMeans)
  // have no single bar to anchor to, so they return an explanatory note instead.
  function phSigForGrouped(ph) {
    let shown = 0;
    const sig = ph.comparisons
      .filter((c) => c.cellA && c.cellB)
      .map((c) => ({
        ca: c.cellA[0], ja: c.cellA[1], cb: c.cellB[0], jb: c.cellB[1],
        name: (c.within && c.within !== '—' ? c.within + ': ' : '') + c.a + ' vs ' + c.b,
        label: stars(c.p), p: c.p, sig: !!c.sig,
      }))
      .filter((s) => s.ca != null && s.ja != null && s.cb != null && s.jb != null)
      .map((s) => { const on = s.sig && shown < 8; if (on) shown++; return Object.assign(s, { on }); });
    // Both simple effects with 8 comparisons or fewer: every bracket is shown, ns ones too.
    if (ph.direction === 'simpleBoth' && sig.length <= 8) sig.forEach((s) => { s.on = true; });
    let note = null;
    if (ph.direction === 'meansBoth') note = 'Main-effect comparisons average over the other factor, so no single bar represents them — they aren’t drawn on the figure. See the multiple-comparisons tables above for these p-values.';
    if (!sig.length && (ph.direction === 'colMeans' || ph.direction === 'rowMeans')) {
      const which = ph.direction === 'colMeans' ? 'Column-group' : 'Row';
      const over = ph.direction === 'colMeans' ? 'rows' : 'column groups';
      note = which + ' main-effect comparisons average over the ' + over + ', so no single bar represents them — they aren’t drawn on the figure. See the multiple-comparisons table above for these p-values.';
    }
    return { sig, note };
  }
  function residualNormalityNote(cells) {
    const res = [];
    cells.forEach((row) => row.forEach((v) => { if (v.length >= 2) { const m = v.reduce((s, x) => s + x, 0) / v.length; v.forEach((x) => res.push(x - m)); } }));
    if (res.length < 8) return null;
    const sw = N.shapiroWilk(res);
    if (sw.error) return null;
    return el('div', { class: 'assump ' + (sw.p < 0.05 ? 'fail' : 'pass') },
      sw.p < 0.05 ? '⚠ Residuals deviate from normal (Shapiro-Wilk p < 0.05). Two-way ANOVA is fairly robust, but interpret with care.' : '✓ Residuals are consistent with normality (Shapiro-Wilk p ≥ 0.05).');
  }
  // Brown–Forsythe (median-centred Levene) with the cells as groups, under the normality line.
  // When it is undefined (e.g. two values in every cell) the line is left out, never shown as a pass.
  function spreadCheckNote(cells, withTable) {
    const bf = T.brownForsythe(cells.flat());
    if (bf.error || !Number.isFinite(bf.p)) return null;
    const text = fmtP(bf.p), bfText = 'Brown–Forsythe P ' + (/^[<>]/.test(text) ? text : '= ' + text);
    return bf.p < 0.05
      ? el('div', { class: 'assump fail' }, `⚠ Spread differs between the cells (${bfText}).` + (withTable ? ' The unequal-variance columns above do not assume equal spread.' : ''))
      : el('div', { class: 'assump pass' }, `✓ Spread is similar across the cells (${bfText}).`);
  }
  // The "Difference in change" table (T.interactionContrasts): one line per pair of levels of the
  // group factor, named in the user's words, with pooled and unequal-variance (Welch) intervals.
  function interactionContrastNodes(ic) {
    const t = el('table', { class: 'stats interaction-contrast' });
    t.append(el('thead', {}, el('tr', {}, ...['Difference in change', 'Estimate', '95% CI', 'P', '95% CI (unequal variances)', 'P (unequal variances)'].map((h) => el('th', {}, h)))));
    const tb = el('tbody');
    const ci = (r) => (r ? `${num(r.lo, 3)} – ${num(r.hi, 3)}` : '—');
    ic.lines.forEach((l) => tb.append(el('tr', {},
      el('td', {}, `${l.b} − ${l.a}: change from ${ic.levels[0]} to ${ic.levels[1]}`),
      el('td', { class: 'num' }, num(l.estimate)),
      el('td', { class: 'num' }, ci(l.pooled)), el('td', { class: 'num' }, l.pooled ? pCell(l.pooled.p) : '—'),
      el('td', { class: 'num' }, ci(l.welch)), el('td', { class: 'num' }, l.welch ? pCell(l.welch.p) : '—'))));
    t.append(tb);
    const note = (text) => el('div', { class: 'note' }, text);
    return [
      el('div', { class: 'section-label' }, 'Difference in change (interaction contrast)'), t,
      ic.twoByTwo ? note('The first P value is the interaction P value of the ANOVA table (t² = F).') : null,
      ic.lines.length > 1 ? note('These P values are not corrected for the number of lines.') : null,
      note('The unequal-variance columns do not assume the same spread in every cell (Welch–Satterthwaite).'),
    ];
  }

  // ---------- column / group renaming ----------
  // Renaming happens inline via the header inputs (click, or right-click →
  // Rename); on change we propagate the new name into any graphs already
  // derived from this table so they reflect it too.
  // Rewrite "A vs B"-style comparison labels when one side is renamed.
  function renameInComparison(name, oldName, newName) {
    if (typeof name !== 'string') return name;
    return name.split(' vs ').map((p) => (p === oldName ? newName : p)).join(' vs ');
  }
  // Update every graph derived from this table so it reflects the new column name.
  function propagateColumnRename(table, oldName, newName, ci) {
    App.graphs.forEach((gr) => {
      if (gr.tableId !== table.id) return;
      const spec = gr.spec || {}; const o = spec.opts || {};
      if (Array.isArray(spec.groups)) spec.groups.forEach((g) => { if (g.name === oldName) g.name = newName; });
      if (o.labelA === oldName) o.labelA = newName;
      if (o.labelB === oldName) o.labelB = newName;
      if (spec.chartType === 'xy') {
        if (ci === 0 && o.xLabel === oldName) o.xLabel = newName;
        if (ci === 1 && o.yLabel === oldName) o.yLabel = newName;
      }
      if (Array.isArray(o.sig)) o.sig.forEach((s) => { if (s && s.name) s.name = renameInComparison(s.name, oldName, newName); });
      // A figure record's panel may key bracket positions by comparison name: rename those keys too, so they
      // still belong to the same comparisons.
      const keyed = (p) => !!p && p.graphId === gr.id && !!p.sigOffset && !!p.sigOffset.each && typeof p.sigOffset.each === 'object';
      if (App.figures.some((fig) => Array.isArray(fig.panels) && fig.panels.some(keyed))) {
        App.figures = immutable(App.figures.map((fig) => (!Array.isArray(fig.panels) || !fig.panels.some(keyed) ? fig : Object.assign({}, fig, {
          panels: fig.panels.map((p) => (keyed(p) ? Object.assign({}, p, { sigOffset: Object.assign({}, p.sigOffset,
            { each: Object.fromEntries(Object.entries(p.sigOffset.each).map(([k, v]) => [renameInComparison(k, oldName, newName), v])) }) }) : p)) }))));
      }
    });
    // A log table's graphs name the same columns.
    LT.childrenOf(App.tables, table.id).forEach((k) => propagateColumnRename(k, oldName, newName, ci));
  }
  // Grouped tables: the renamed group is a column factor level.
  function propagateGroupedRename(table, oldName, newName) {
    App.graphs.forEach((gr) => {
      if (gr.tableId !== table.id) return;
      const spec = gr.spec || {};
      if (Array.isArray(spec.colNames)) spec.colNames = spec.colNames.map((n) => (n === oldName ? newName : n));
      // Column-style analyses of grouped data name units "group · row".
      if (Array.isArray(spec.groups)) spec.groups.forEach((g) => {
        if (g.name === oldName) g.name = newName;
        else if (typeof g.name === 'string' && g.name.startsWith(oldName + ' · ')) g.name = newName + g.name.slice(oldName.length);
      });
    });
    LT.childrenOf(App.tables, table.id).forEach((k) => propagateGroupedRename(k, oldName, newName));
  }


  // ---------- graph spec builders ----------
  // Sample IDs ride along as data (group.ids, spec.pointIds, opts.rowIds), so linked
  // graphs rebuild them from the table on every edit. Tables without IDs add nothing.
  function graphSpec(chartType, groups, opts) {
    return { chartType, groups: groups.map((g) => Object.assign({ name: g.name, values: g.values.slice() }, g.ids ? { ids: g.ids.slice() } : {})), opts: Object.assign({ errorType: 'sem' }, opts) };
  }
  // Before–after plots pair raw rows, so they take one ID per row.
  function rowIdsOpt(table) { return table.hasSampleIds() ? { rowIds: table.sampleIdList() } : {}; }
  function xySpec(table, regression, annotation) {
    const xr = table.rawColumn(0), yr = table.rawColumn(1);
    const xs = [], ys = [], ids = [];
    for (let i = 0; i < xr.length; i++) if (xr[i] !== '' && yr[i] !== '' && !isNaN(+xr[i]) && !isNaN(+yr[i])) { xs.push(+xr[i]); ys.push(+yr[i]); ids.push(table.getSampleId(i).trim()); }
    const spec = { chartType: 'xy', xs, ys, regression, opts: { title: table.name, xLabel: table.columns[0].name, yLabel: table.columns[1].name, annotation } };
    if (ids.some((id) => id !== '')) spec.pointIds = ids;
    return spec;
  }

  function buildSVG(spec) {
    if (spec.unavailable) return '<svg viewBox="0 0 400 60"><text x="10" y="35">Linked analysis unavailable — check the source data.</text></svg>';
    return Charts.fromSpec(spec);
  }
  // Draw every figure at the scale of a full-width one: a compact (narrower) figure
  // keeps its text and bar sizes instead of being stretched to fill the canvas. The
  // scale also fits the remaining viewport height; the viewBox and options are untouched.
  function scaleFigure(canvas) {
    const svg = canvas.querySelector('svg');
    if (!svg || !canvas.isConnected || !canvas.clientWidth || !canvas.clientHeight) return;
    const vb = svg.viewBox.baseVal, css = getComputedStyle(canvas);
    const w = canvas.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    const h = canvas.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
    if (!(vb.width > 0 && vb.height > 0 && w > 0 && h > 0)) return;
    const k = Math.min(w / Math.max(Charts.FIG_WIDTH, vb.width), h / vb.height);
    svg.style.width = (vb.width * k) + 'px';
    svg.style.height = (vb.height * k) + 'px';
  }

  // ---------- figure folders ----------
  // App.figures holds the project's figure records (js/nav-figures.js) and App.assets its image records, when it
  // has any. Both are frozen and replaced, never edited in place. Folders are made, renamed and deleted here;
  // whatever else a record holds is saved back exactly as it was read.
  function immutable(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.values(value).forEach(immutable);
      Object.freeze(value);
    }
    return value;
  }
  function setFigures(figures) { App.figures = immutable(NavFigures.number(figures)); }

  // ---------- result view ----------
  function renderResultView(root, result) {
    if (!result) return;
    const graphs = graphsShowing(result);
    const viewGraphs = graphs.length === 1 ? el('button', { class: 'btn', onclick: () => setActive('graph', graphs[0].id) }, '◧ View graph')
      : graphs.length > 1 ? el('button', { class: 'btn', 'data-ui-tip': 'This analysis has more than one graph', onclick: (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        showContextMenu(r.left, r.bottom + 4, graphs.map((g) => ({ label: '◧ ' + g.name, onClick: () => setActive('graph', g.id) })));
      } }, '◧ View graphs (' + graphs.length + ') ▾') : null;
    const hasTable = resultTables(result).length > 0;
    const head = el('div', { class: 'view-head' },
      el('h1', { class: 'view-title' }, result.name),
      el('div', { class: 'view-actions' },
        viewGraphs,
        el('button', { class: 'btn', onclick: () => copyResultText(result) }, '⧉ Copy'),
        el('button', { class: 'btn', id: 'result-csv', disabled: !hasTable,
          'data-ui-tip': hasTable ? 'Export CSV: save every table of this result as a .csv file for Excel or R.' : 'Export CSV: this result has no table.',
          onclick: () => exportResultCSV(result) }, '⤓ CSV'),
        el('button', { class: 'btn btn-ghost', onclick: () => deleteResult(result.id) }, '🗑 Delete')));
    const flag = outlierFlag(result.tableId);
    if (flag) head.append(flag);
    const combined = combinedFlag(result.tableId);
    if (combined) head.append(combined);
    root.append(head);
    root.append(result.html);
  }
  function copyResultText(result) {
    // The sheet's own Remove outlier buttons are controls, not results: hidden while the text
    // is read (innerText skips them), then shown again.
    const controls = Array.from(result.html.querySelectorAll('.outlier-actions'));
    controls.forEach((n) => { n.hidden = true; });
    const text = result.html.innerText || result.html.textContent;
    controls.forEach((n) => { n.hidden = false; });
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast('Results copied'), () => toast('Copy failed'));
    else toast('Clipboard not available');
  }
  // ---------- ⤓ CSV (js/csv-export.js writes the text) ----------
  // The text of a sheet node as it reads: whitespace collapsed, buttons and the Remove outlier
  // controls left out (as ⧉ Copy does), and a P printed as a bound replaced by its exact value
  // (pCell's data-exact). Text is taken as stored, before the uppercase CSS of table headers.
  function csvCellText(node) {
    let s = '';
    const walk = (n) => {
      if (n.nodeType === 3) { s += n.nodeValue; return; }
      if (n.nodeType !== 1 || n.hidden || n.matches('button, .outlier-actions')) return;
      if (n.dataset.exact != null) { s += n.dataset.exact; return; }
      if (n.tagName === 'BR') { s += ' '; return; }
      n.childNodes.forEach(walk);
    };
    walk(node);
    return s.replace(/\s+/g, ' ').trim();
  }
  // Every table of a result sheet in document order, each with the nearest heading above it
  // (card title or section label). Tables inside controls or hidden parts are not results.
  function resultTables(result) {
    const out = []; let title = '';
    const walk = (node) => {
      for (const n of node.children) {
        if (n.hidden || n.matches('button, .outlier-actions')) continue;
        if (n.matches('h1, h2, h3, h4, .section-label')) { title = csvCellText(n); continue; }
        if (n.tagName === 'TABLE') { out.push({ table: n, title }); continue; }
        walk(n);
      }
    };
    if (result && result.html) walk(result.html);
    return out;
  }
  // One CSV block per table: <thead> rows are the header, every other row a row, one field per
  // cell; a colspan cell gives its text once and then empty fields. A two-column key/value table
  // with no header (statsTable) gets the header Statistic,Value.
  function resultCsvBlocks(result) {
    return resultTables(result).map(({ table, title }) => {
      const fields = (tr) => Array.from(tr.cells).flatMap((c) => [csvCellText(c)].concat(new Array(Math.max(0, c.colSpan - 1)).fill('')));
      const head = table.tHead ? Array.from(table.tHead.rows).map(fields) : [];
      const body = Array.from(table.rows).filter((tr) => tr.parentNode !== table.tHead);
      const keyValue = !head.length && body.length && body.every((tr) => tr.cells.length === 2 && tr.cells[0].tagName === 'TH');
      return { title, head: keyValue ? ['Statistic', 'Value'] : head, rows: body.map(fields) };
    });
  }
  function exportResultCSV(result) {
    const blocks = resultCsvBlocks(result);
    if (!blocks.length) { toast('This result has no table to export'); return; }
    download(safeFileName(result.name) + '.csv', CsvExport.blocks(blocks), 'text/csv;charset=utf-8');
    toast('CSV downloaded');
  }
  // A data table in the layout Import reads back with "First row contains column names"
  // (doImport): Column/XY/Survival have one column per data column, after a "Sample ID"
  // column when any row has one (Import reads that back as an ordinary column); Grouped has
  // the row titles first, then each group's name over each of its replicate subcolumns
  // (Import with Replicates per group = the table's replicates). Values are written as stored;
  // blank rows at the end (a grouped row keeping its automatic "Row n" title counts as blank)
  // are left out.
  function tableCsvRows(table) {
    const str = (v) => (v == null ? '' : String(v)), blank = (v) => str(v).trim() === '';
    let head, rows, keep;
    if (table.type === 'grouped') {
      const n = table.nsub, width = table.groupNames.length * n;
      head = ['Row factor'].concat(...table.groupNames.map((g) => new Array(n).fill(str(g))));
      rows = table.rows.map((r, i) => [str(table.rowTitles[i])].concat(Array.from({ length: width }, (_, c) => str(r[c]))));
      keep = (row, i) => !row.slice(1).every(blank) || !(blank(row[0]) || row[0] === 'Row ' + (i + 1));
    } else {
      const ids = table.hasSampleIds();
      head = (ids ? ['Sample ID'] : []).concat(table.columns.map((c) => str(c.name)));
      rows = table.rows.map((r, i) => (ids ? [table.getSampleId(i)] : []).concat(table.columns.map((_, c) => str(r[c]))));
      keep = (row) => !row.every(blank);
    }
    let end = rows.length;
    while (end && !keep(rows[end - 1], end - 1)) end--;
    return [head].concat(rows.slice(0, end));
  }
  function exportTableCSV(table) {
    download(safeFileName(table.name) + '.csv', CsvExport.text(tableCsvRows(table)), 'text/csv;charset=utf-8');
    toast('CSV downloaded');
  }

  // ---------- graph view ----------
  function renderGraphView(root, graph) {
    if (!graph) return;
    const o = graph.spec.opts;
    const ct = graph.spec.chartType;
    if (['bar', 'dot', 'box', 'xy', 'grouped', 'grouped-line'].includes(ct)) o.yAxis = o.yAxis || { auto: true, min: '', max: '', log: false, sci: false, step: '' };
    if (['xy', 'survival'].includes(ct)) o.xAxis = o.xAxis || { auto: true, min: '', max: '', log: false, sci: false, step: '' };
    const srcTable = tableById(graph.tableId);
    const head = el('div', { class: 'view-head' },
      el('h1', { class: 'view-title' }, graph.name),
      el('div', { class: 'view-actions' },
        srcTable ? el('button', { class: 'btn btn-accent', onclick: () => openAnalyze(srcTable, null, graph) }, '∑ Analyze') : null,
        srcTable ? el('button', { class: 'btn', id: 'graph-source', onclick: () => setActive('data', srcTable.id) }, '▦ Data') : null,
        el('button', { class: 'btn', id: 'graph-duplicate', title: 'Make a separate copy to customize on its own — this graph stays as it is', onclick: () => duplicateGraph(graph.id) }, '⧉ Duplicate'),
        el('button', { class: 'btn', id: 'graph-svg', disabled: !!graph.spec.unavailable, 'data-ui-tip': 'SVG: a vector file that stays sharp at any size and opens in Illustrator or Inkscape.', onclick: () => exportSVG(graph) }, '⤓ SVG'),
        el('button', { class: 'btn', id: 'graph-png', disabled: !!graph.spec.unavailable, 'data-ui-tip': 'PNG: an image at twice screen resolution, for slides and documents.', onclick: () => exportPNG(graph) }, '⤓ PNG'),
        el('button', { class: 'btn btn-ghost', id: 'graph-delete', onclick: () => deleteGraph(graph.id) }, '🗑 Delete')));
    head.prepend(navigatorButton('graph-navigator-toggle', 'Toggle project navigator'));
    const actions = head.querySelector('.view-actions');
    const source = actions.querySelector('#graph-source');
    if (source) UiControls.decorate(source, 'table', 'Open source data');
    // ⤓ Export sits directly right of ∑ Analyze, the same size and colour, and opens the graph's
    // export formats (SVG, PNG); the ⋯ More menu keeps Duplicate and Delete.
    const exportMenu = UiControls.popup('graph-export', 'Export', null,
      ['graph-svg', 'graph-png'].map((id) => actions.querySelector('#' + id)), true);
    exportMenu.trigger.className = 'btn btn-accent';
    exportMenu.trigger.textContent = '⤓ Export';
    exportMenu.trigger.dataset.uiTip = 'Export: save this graph as an SVG (vector, editable) or PNG (image) file.';
    exportMenu.panel.classList.add('ui-export-popup');
    const more = UiControls.popup('graph-more', 'More graph actions', 'more',
      ['graph-duplicate', 'graph-delete'].map((id) => actions.querySelector('#' + id)));
    [exportMenu, more].forEach((menu) => menu.panel.addEventListener('click', (event) => {
      if (event.target.closest('button') && menu.panel.isConnected && menu.panel.matches(':popover-open')) menu.panel.hidePopover();
    }));
    actions.insertBefore(exportMenu.root, source || actions.firstChild);
    actions.append(more.root);
    const flag = outlierFlag(graph.tableId);
    if (flag) head.append(flag);
    const combined = combinedFlag(graph.tableId);
    if (combined) head.append(combined);
    root.append(head);

    if (graph.spec.unavailable) {
      root.append(el('div', { class: 'verdict warn graph-unavailable', role: 'status' }, 'Graph unavailable. ' + graph.spec.unavailable + ' Correct the source data to recompute this analysis and graph.'));
      return;
    }
    const wrap = el('div', { class: 'graph-wrap' });
    const canvas = el('div', { class: 'graph-canvas', id: 'graph-canvas' });
    // chart builders escape every user label (esc/escAttr), so their markup is safe to insert
    const draw = () => { canvas.innerHTML = buildSVG(graph.spec); sigTargets(); scaleFigure(canvas); };
    // ---- pick a bracket on the graph and move it (.hermes/verification/bracket-position) ----
    // A click on a bracket's line or p value picks it; the ribbon then shows ▲/▼ (just left of
    // Fit) and ↑/↓ move it 1 pt (Shift: 5 pt). All picks every bracket: ▲/▼ then move the offset
    // they share (sigStyle.offsetPt); one picked bracket moves its own (sig[k].offsetPt).
    let sigGroup = null;
    const shownSig = () => (o.sig || []).map((b, k) => (b && b.on !== false ? k : -1)).filter((k) => k >= 0);
    const pickedSig = () => (sigPick && sigPick.graphId === graph.id ? sigPick.ks.filter((k) => shownSig().includes(k)) : []);
    // Invisible, wider copies of each bracket line and label, drawn last so they sit above the
    // chart's hover areas (cat-hit); the picked bracket is drawn in the accent colour.
    function sigTargets() {
      const svg = canvas.querySelector('svg'), ks = pickedSig();
      // a label gets a transparent box, never a second <text>: whatever reads the drawn text
      // (tests, copy) must still see each label once
      if (svg) svg.querySelectorAll('[data-sig]').forEach((n) => {
        const k = n.getAttribute('data-sig');
        let hit;
        if (n.localName === 'text') {
          const b = n.getBBox();
          hit = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
          [['x', b.x - 2], ['y', b.y - 1], ['width', b.width + 4], ['height', b.height + 2]].forEach(([a, v]) => hit.setAttribute(a, v));
        } else hit = n.cloneNode(false);
        hit.setAttribute('class', 'sig-hit sig-hit-' + n.localName);
        hit.setAttribute('data-sig', k);
        hit.setAttribute('aria-hidden', 'true');
        svg.append(hit);
        n.classList.toggle('sig-picked', ks.includes(+k));
      });
      syncSigControls();
    }
    function nudgeSig(delta) {
      const ks = pickedSig(); if (!ks.length) return;
      o.sigStyle = o.sigStyle || {};
      if (sigPick.all) { const v = sigOffsetStep(o.sigStyle.offsetPt, delta); if (v) o.sigStyle.offsetPt = v; else delete o.sigStyle.offsetPt; }
      else ks.forEach((k) => { const b = o.sig[k], v = sigOffsetStep(b.offsetPt, delta); if (v) b.offsetPt = v; else delete b.offsetPt; });
      draw(); saveState();
    }
    function resetPickedSig() {
      const ks = pickedSig(); if (!ks.length) return;
      if (sigPick.all) { if (o.sigStyle) delete o.sigStyle.offsetPt; o.sig.forEach((b) => { delete b.offsetPt; }); }
      else ks.forEach((k) => { delete o.sig[k].offsetPt; });
      draw(); saveState();
    }
    // The ribbon group and the Comparison brackets popover show the stored offsets.
    function syncSigControls() {
      const ks = pickedSig(), all = Charts.sigStyleOf(o).offsetPt, fmtPt = (v) => (v > 0 ? '+' : '') + v + ' pt';
      if (sigGroup) {
        sigGroup.hidden = !ks.length;
        if (ks.length) {
          const one = !sigPick.all && ks.length === 1 ? o.sig[ks[0]] : null;
          sigGroup.querySelector('#graph-sig-pick-name').textContent = one ? (one.name || 'Bracket') : 'All brackets';
          sigGroup.querySelector('#graph-sig-pick-name').title = one ? (one.name || 'Bracket') : 'All brackets';
          sigGroup.querySelector('#graph-sig-pick-value').textContent = fmtPt(one ? all + sigOffsetStep(one.offsetPt, 0) : all);
          sigGroup.querySelector('#graph-sig-pick-all').disabled = !!sigPick.all;
        }
      }
      const field = document.getElementById('graph-sig-offset');
      if (field && field !== document.activeElement) field.value = String(all);
      (o.sig || []).forEach((b, k) => { const n = document.getElementById('graph-sig-offset-' + k); if (n) n.textContent = (b.offsetPt > 0 ? '+' : '') + (b.offsetPt || 0); });
      const reset = document.getElementById('graph-sig-reset');
      if (reset) reset.disabled = !(all || (o.sig || []).some((b) => b.offsetPt));
    }
    // A click on a second-row x-axis label opens Axis labels and scale at that label's first box.
    canvas.addEventListener('click', (e) => {
      const label = e.target.closest && e.target.closest('.x-group-label');
      const panel = label && document.getElementById('graph-axes');
      if (!panel) return;
      if (!panel.matches(':popover-open')) panel.showPopover();
      const input = document.getElementById('graph-xgroup-' + label.getAttribute('data-xgroup'));
      if (input) { input.focus(); input.select(); }
    });
    canvas.addEventListener('click', (e) => {
      const hit = e.target.closest && e.target.closest('.sig-hit');
      if (hit) { sigPick = { graphId: graph.id, ks: [+hit.getAttribute('data-sig')] }; draw(); return; }
      if (pickedSig().length) { sigPick = null; draw(); }
    });
    sigKeys = { graphId: graph.id, nudge: nudgeSig, clear: () => { sigPick = null; draw(); } };
    // Right-click on the graph: Statistics ▸, the analysis whose statistics it shows (its sidebar row offers the same).
    canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); showContextMenu(e.clientX, e.clientY, [statisticsMenuItem(graph.id)]); });
    draw();
    wrap.append(canvas);

    const ribbon = el('div', { class: 'graph-controls', id: 'graph-ribbon' });
    const sections = Object.fromEntries(['chart', 'axes', 'text', 'style', 'markers', 'sizes', 'comparisons', 'order', 'spacing']
      .map((key) => [key, el('div', { 'data-control-section': key })]));
    let destination = sections.chart;
    const controls = { append: (...nodes) => destination.append(...nodes) };
    const rerender = () => { draw(); saveState(); };

    // ---- category reordering (persists to spec; remaps significance brackets) ----
    const refresh = () => { saveState(); renderContent(); };
    // The author's drag on the graph: its groups, or the rows or series of a grouped graph (below).
    // The table takes the order and every graph of the table follows (graphOrderToTable); a graph whose table
    // cannot take it is reordered alone.
    function reorderGroups(from, to) { const idx = moveOrder(graph.spec.groups.length, from, to); if (!graphOrderToTable(graph, 'column', idx)) { moveGraphGroups(graph, idx); refresh(); } }
    // A grouped graph's second-row labels: its rows' (opts.xGroupLabels), or its column groups'
    // (opts.xGroupColLabels) while its factors are swapped, so each factor keeps its own through a swap.
    const xGroupKey = () => (Charts.SWAP_CHARTS.includes(ct) && o.swapFactors === true ? 'xGroupColLabels' : 'xGroupLabels');
    const xGroupNames = () => (Charts.SWAP_CHARTS.includes(ct) ? ((o.swapFactors === true ? graph.spec.colNames : graph.spec.rowNames) || [])
      : (Array.isArray(graph.spec.groups) ? graph.spec.groups.map((g) => g.name) : [])).map(String);
    // ---- second row of x-axis labels (opts.xGroupLabels, project version 30;
    // .hermes/verification/x-group-labels/decision.md). One box per group, in drawn order;
    // neighbours with the same text join under one line (Charts.xGroupSpans). No text in any box
    // removes the key, so the graph draws exactly as before.
    function xGroupControls() {
      const names = xGroupNames(), key = xGroupKey();
      const labels = () => names.map((_, i) => (Array.isArray(o[key]) && typeof o[key][i] === 'string' ? o[key][i] : ''));
      const store = (list) => { if (list.some((t) => t.trim())) o[key] = list; else delete o[key]; };
      const box = el('div', { class: 'ctrl-group xgroup-section', id: 'graph-xgroup' },
        el('label', { for: 'graph-xgroup-0' }, 'X-axis group labels'),
        el('div', { class: 'ctrl-note' }, 'A second row under the group names. Give neighbouring groups the same label to join them under one line; leave a box empty for no label.'));
      const grid = el('div', { class: 'xgroup-rows' }), joins = [], inputs = [];
      names.forEach((name, i) => {
        const join = el('span', { class: 'xgroup-join', 'aria-hidden': 'true' });
        const input = el('input', { type: 'text', id: 'graph-xgroup-' + i, 'aria-label': 'Group label for ' + name, placeholder: '—', value: labels()[i],
          oninput: (e) => { const list = labels(); list[i] = e.target.value; store(list); sync(); rerender(); } });
        joins.push(join); inputs.push(input);
        grid.append(el('span', { class: 'xgroup-name', 'data-ui-tip': name }, name), join, input);
      });
      const setAll = (list) => { store(list); inputs.forEach((n, i) => { n.value = labels()[i]; }); sync(); rerender(); };
      const fill = el('button', { class: 'btn btn-sm', type: 'button', id: 'graph-xgroup-fill',
        'data-ui-tip': 'Fill from first word: each box gets the first word of its group’s name (“WT Vehicle” → “WT”); one-word names stay empty.',
        onclick: () => setAll(names.map((n) => (/\s/.test(n.trim()) ? n.trim().split(/\s+/)[0] : ''))) }, 'Fill from first word');
      const clear = el('button', { class: 'btn btn-sm', type: 'button', id: 'graph-xgroup-clear',
        'data-ui-tip': 'Clear: empty every box, so the graph has no second row.', onclick: () => setAll(names.map(() => '')) }, 'Clear');
      const line = el('select', { id: 'graph-xgroup-line', onchange: (e) => { if (e.target.value === 'line') delete o.xGroupLine; else o.xGroupLine = e.target.value; rerender(); } },
        ...[['line', 'Line'], ['bracket', 'Bracket (ends turn up)'], ['none', 'None (text only)']].map(([v, t]) => el('option', { value: v, selected: (o.xGroupLine === 'bracket' || o.xGroupLine === 'none' ? o.xGroupLine : 'line') === v }, t)));
      const shorten = checkbox('Shorten names under a label', o.xGroupShorten === true, (v) => { if (v) o.xGroupShorten = true; else delete o.xGroupShorten; rerender(); });
      const shortenInput = shorten.querySelector('input'); shortenInput.id = 'graph-xgroup-shorten';
      shorten.dataset.uiTip = 'Shorten names: a group under a label shows its name without the label’s words (“Vehicle”, not “WT Vehicle”), on this graph only. The table keeps the full names.';
      // The bar beside the boxes marks groups that join under one label; the line and shorten
      // settings apply only once a label is set.
      function sync() {
        const spans = Charts.xGroupSpans({ xGroupLabels: labels() }, names.length);
        joins.forEach((j) => { j.className = 'xgroup-join'; j.removeAttribute('data-span'); });
        spans.forEach((sp, k) => { if (sp.to > sp.from) for (let i = sp.from; i <= sp.to; i++) {
          joins[i].classList.add(i === sp.from ? 'is-top' : i === sp.to ? 'is-bot' : 'is-mid', k % 2 ? 'is-alt' : 'is-first');
          joins[i].setAttribute('data-span', String(k));
        } });
        line.disabled = shortenInput.disabled = !spans.length;
      }
      box.append(grid, el('div', { class: 'xgroup-actions' }, fill, clear), ctrlGroup('Line under each label', line), shorten);
      sync();
      return box;
    }
    function reorderRows(from, to) { const idx = moveOrder(graph.spec.rowNames.length, from, to); if (!graphOrderToTable(graph, 'row', idx)) { moveGraphRows(graph, idx); refresh(); } }
    function reorderSeries(from, to) { const idx = moveOrder(graph.spec.colNames.length, from, to); if (!graphOrderToTable(graph, 'group', idx)) { moveGraphSeries(graph, idx); refresh(); } }
    if (['bar', 'dot', 'box'].includes(ct)) enableCatDrag(canvas, reorderGroups);
    enableChartTooltip(canvas);
    if (['dot', 'bar', 'xy'].includes(ct)) enablePointSymbolEdit(canvas, graph, ct, refresh);
    enableMarkSizeEdit(canvas, graph);

    // chart type (depends on data)
    const types = chartTypesFor(graph.spec);
    controls.append(ctrlGroup('Chart type', el('select', { onchange: (e) => { graph.spec.chartType = e.target.value; refresh(); } }, ...types.map(([v, t]) => el('option', { value: v, selected: graph.spec.chartType === v }, t)))));

    if (['bar', 'dot', 'grouped', 'grouped-line'].includes(graph.spec.chartType)) {
      // "Geometric mean only" (project version 26) is offered on column graphs; the median choices
      // (project version 28) on every graph with error bars.
      const columnGraph = graph.spec.chartType === 'bar' || graph.spec.chartType === 'dot';
      controls.append(ctrlGroup('Error bars', el('select', { onchange: (e) => { o.errorType = e.target.value; rerender(); } },
        ...[['sem', 'Mean ± SEM'], ['sd', 'Mean ± SD'], ['ci95', 'Mean ± 95% CI'], ['none', 'Mean only'], ['geomean', 'Geometric mean only'],
          ['median-iqr', 'Median with interquartile range'], ['median-range', 'Median with range'], ['median-ci95', 'Median with 95% CI'], ['median', 'Median only']].filter(([v]) => v !== 'geomean' || columnGraph).map(([v, t]) => el('option', { value: v, selected: o.errorType === v }, t)))));
    }
    if (['grouped', 'grouped-line'].includes(graph.spec.chartType)) {
      controls.append(ctrlGroup('Legend position', el('select', { onchange: (e) => { o.legendPosition = e.target.value; rerender(); } },
        ...[['right', 'Right of plot'], ['left', 'Left of plot'], ['top', 'Above plot'], ['bottom', 'Below plot']].map(([v, t]) => el('option', { value: v, selected: (o.legendPosition || 'right') === v }, t)))));
    }
    if (graph.spec.chartType === 'bar') {
      controls.append(ctrlGroup('', checkbox('Show individual points', o.showPoints, (v) => { o.showPoints = v; refresh(); })));
      controls.append(el('div', { class: 'ctrl-note' }, o.showPoints
        ? 'Tip: hover a bar to see its mean, median, mode & range, or a point to see its value.'
        : 'Tip: hover any bar to see its mean, median, mode & range.'));
    }
    if (graph.spec.chartType === 'grouped') {
      // off is stored as "unset": the Line / XY view of the same graph hides its markers on an explicit false
      controls.append(ctrlGroup('', checkbox('Show individual points', o.showPoints === true, (v) => { if (v) o.showPoints = true; else delete o.showPoints; refresh(); })));
      if (o.showPoints) controls.append(el('div', { class: 'ctrl-note' }, 'Tip: hover a point to see its value.'));
    }
    if (graph.spec.chartType === 'survival') {
      controls.append(ctrlGroup('', checkbox('Show 95% CI bands', o.showCI, (v) => { o.showCI = v; rerender(); })));
      controls.append(ctrlGroup('', checkbox('Numbers at risk', o.atRisk !== false, (v) => { o.atRisk = v; rerender(); })));
    }
    // bar / box thickness & point spread (issue #15): narrower marks ⇒ more space between categories
    if (['bar', 'dot', 'box'].includes(graph.spec.chartType)) {
      const ctb = graph.spec.chartType;
      const wLabel = ctb === 'box' ? 'Box width' : ctb === 'dot' ? 'Point spread' : 'Bar width';
      const defFrac = ctb === 'bar' ? 0.6 : 0.5;
      const cur = () => (o.barWidth != null && isFinite(+o.barWidth)) ? +o.barWidth : defFrac;
      const readout = el('span', { class: 'width-readout' }, Math.round(cur() * 100) + '%');
      const slider = el('input', { type: 'range', min: '0.1', max: '1', step: '0.05', value: cur(),
        oninput: (e) => { o.barWidth = parseFloat(e.target.value); readout.textContent = Math.round(o.barWidth * 100) + '%'; rerender(); } });
      const sliderRow = el('div', { class: 'range-row' }, slider, readout);
      sliderRow.style.display = o.barWidth == null ? 'none' : 'flex';
      const auto = checkbox('Auto width', o.barWidth == null, (v) => {
        if (v) delete o.barWidth; else { o.barWidth = parseFloat(slider.value) || defFrac; readout.textContent = Math.round(o.barWidth * 100) + '%'; }
        sliderRow.style.display = v ? 'none' : 'flex'; rerender();
      });
      controls.append(ctrlGroup(wLabel, el('div', { class: 'axis-ctrls' }, auto, sliderRow)));
      controls.append(el('div', { class: 'ctrl-note' }, ctb === 'dot'
        ? 'Wider spreads the points apart; narrower packs them into a tighter column.'
        : 'Narrower ' + (ctb === 'box' ? 'boxes' : 'bars') + ' leave more space between categories.'));
    }
    destination = sections.spacing;
    // compact column spacing: size the plot to its categories instead of the full figure width
    if (['bar', 'dot', 'box', 'grouped'].includes(ct)) {
      controls.append(ctrlGroup('Column spacing', checkbox('Compact (fit width to columns)', o.compactSpacing !== false, (v) => {
        if (v) delete o.compactSpacing; else o.compactSpacing = false;
        rerender();
      })));
      controls.append(el('div', { class: 'ctrl-note' }, 'Keeps columns close together, as in journal figures. Turn off to spread them across the full figure width.'));
    }
    destination = sections.axes;
    // title & axis labels
    sections.text.append(ctrlGroup('Title', el('input', { type: 'text', value: o.title || '', oninput: (e) => { o.title = e.target.value; rerender(); } })));
    // x² / x₂ wrap the selected words in ^{…} / _{…}: drawn as superscript / subscript (Charts richLabel)
    controls.append(ctrlGroup('Y-axis label', Symbols.withScriptButtons(el('input', { id: 'graph-y-label', type: 'text', value: o.yLabel || '', oninput: (e) => { o.yLabel = e.target.value; rerender(); } }))));
    if (o.yAxis) controls.append(axisScaleControls('Y', o.yAxis, { log: true, rerender }));
    if (Charts.XGROUP_CHARTS.includes(ct) && xGroupNames().length) controls.append(xGroupControls());
    if (ct === 'xy' || ct === 'survival') controls.append(ctrlGroup('X-axis label', Symbols.withScriptButtons(el('input', { id: 'graph-x-label', type: 'text', value: o.xLabel || '', oninput: (e) => { o.xLabel = e.target.value; rerender(); } }))));
    if (o.xAxis) controls.append(axisScaleControls('X', o.xAxis, { log: ct === 'xy', rerender }));
    destination = sections.text;
    // fonts: title size, axis-label size (also scales category & tick text), shared bold (issue #16)
    o.fontStyle = o.fontStyle || {};
    const fst = o.fontStyle, feff = Charts.textStyleOf(o);
    // Arial (the default) is stored as no setting, so graphs saved before this option keep their bytes.
    controls.append(ctrlGroup('Font', el('select', { id: 'graph-font-family', 'aria-label': 'Font',
      onchange: (e) => { if (e.target.value === 'Arial') delete fst.family; else fst.family = e.target.value; rerender(); } },
    ...Charts.FONT_FAMILIES.map((f) => el('option', Object.assign({ value: f }, f === feff.family ? { selected: true } : {}), f === 'Arial' ? 'Arial (default)' : f)))));
    controls.append(el('div', { class: 'ctrl-note' }, 'Used here and in SVG and PNG downloads.'));
    controls.append(ctrlGroup('Title size (px)', el('input', { id: 'graph-title-size', type: 'number', min: '8', max: '40', step: '0.5', value: feff.titleSize, oninput: (e) => { const v = parseFloat(e.target.value); if (isFinite(v)) { fst.titleSize = v; rerender(); } } })));
    controls.append(ctrlGroup('Axis label size (px)', el('input', { type: 'number', min: '7', max: '22', step: '0.5', value: feff.labelSize, oninput: (e) => { const v = parseFloat(e.target.value); if (isFinite(v)) { fst.labelSize = v; rerender(); } } })));
    controls.append(ctrlGroup('', checkbox('Bold title & axis labels', feff.bold, (v) => { fst.bold = v; rerender(); })));
    controls.append(el('div', { class: 'ctrl-note' }, 'Axis-label size also scales the category names and tick numbers; tick numbers stay smaller so they don’t crowd the plot.'));

    destination = sections.style;
    // ---- color palette + per-series color overrides ----
    // only chart types whose builders honor opts.colors (paired/xy use fixed colors)
    const colorItems = ['bar', 'dot', 'box'].includes(ct) ? (graph.spec.groups || []).map((g) => g.name)
      : ['grouped', 'grouped-line'].includes(ct) ? Charts.groupedAsDrawn(graph.spec).colNames
        : (ct === 'survival' && graph.spec.curves) ? graph.spec.curves.map((c) => c.name)
          : null;
    if (colorItems && colorItems.length) {
      // one color per item, cycling the current palette so swatches line up 1:1. A grouped graph keeps
      // the colours past its series and gives a further series a colour of its own (Charts.seriesColors):
      // swapping its factors changes how many series it draws, and swapping back finds them again.
      const src = (o.colors && o.colors.length) ? o.colors : Charts.PALETTE;
      o.colors = (['grouped', 'grouped-line'].includes(ct) ? Charts.seriesColors(o.colors, colorItems.length, o.paletteId) : Charts.expandPalette(src, colorItems.length)).map(toHex);
      if (o.paletteId == null) o.paletteId = detectPaletteId(o.colors);
      controls.append(ctrlGroup('Color palette', palettePicker(o, colorItems.length, refresh)));
      const sw = el('div', { class: 'swatch' });
      colorItems.forEach((nm, i) => {
        sw.append(el('input', { type: 'color', value: toHex(o.colors[i]), title: nm, oninput: (e) => { o.colors[i] = e.target.value; o.paletteId = null; rerender(); } }));
      });
      controls.append(ctrlGroup('Fine-tune colors', sw));
    }
    // ---- bar transparency: 0% = solid fill, 100% = outline only ----
    if (ct === 'bar' || ct === 'grouped') {
      const pct = () => Math.round((1 - Charts.barOpacityOf(o, o.showPoints ? 0.5 : 0.82)) * 100);
      const readout = el('span', { class: 'width-readout' }, pct() + '%');
      const slider = el('input', { type: 'range', min: '0', max: '100', step: '5', value: pct(), 'aria-label': 'Bar transparency',
        oninput: (e) => { o.barOpacity = (100 - parseFloat(e.target.value)) / 100; readout.textContent = pct() + '%'; rerender(); } });
      controls.append(ctrlGroup('Bar transparency', el('div', { class: 'range-row' }, slider, readout)));
      controls.append(el('div', { class: 'ctrl-note' }, '0% is a solid bar; 100% leaves only the outline.'));
    }
    // ---- individual points over bars: match each bar, or one custom color ----
    if ((ct === 'bar' || ct === 'grouped') && o.showPoints) {
      const picker = el('input', { type: 'color', value: toHex(o.pointColor || '#1c2733'), title: 'Point color',
        oninput: (e) => { o.pointColor = e.target.value; rerender(); } });
      const pickerRow = el('div', { class: 'range-row' }, picker);
      pickerRow.style.display = o.pointColor ? 'flex' : 'none';
      const custom = checkbox('Custom point color', !!o.pointColor, (v) => {
        if (v) o.pointColor = picker.value; else delete o.pointColor;
        pickerRow.style.display = v ? 'flex' : 'none';
        rerender();
      });
      controls.append(ctrlGroup('Point color', el('div', { class: 'axis-ctrls' }, custom, pickerRow)));
      controls.append(el('div', { class: 'ctrl-note' }, 'Off matches each bar’s colour; turn on to draw every point in one colour.'));
    }
    // ---- bar outline: custom border color + bold (issue #14) ----
    if (ct === 'bar' || ct === 'grouped') {
      o.barBorder = o.barBorder || {};
      const bb = o.barBorder;
      const picker = el('input', { type: 'color', value: toHex(bb.color || '#1c2733'),
        oninput: (e) => { bb.color = e.target.value; rerender(); } });
      const pickerRow = el('div', { class: 'range-row' }, picker);
      pickerRow.style.display = bb.color ? 'flex' : 'none';
      const custom = checkbox('Custom border color', !!bb.color, (v) => {
        bb.color = v ? (bb.color || '#1c2733') : null;
        pickerRow.style.display = v ? 'flex' : 'none';
        rerender();
      });
      const bold = checkbox('Bold border', !!bb.bold, (v) => { bb.bold = v; rerender(); });
      controls.append(ctrlGroup('Bar border', el('div', { class: 'axis-ctrls' }, custom, pickerRow, bold)));
      controls.append(el('div', { class: 'ctrl-note' }, 'Off matches each bar’s fill colour; turn on to outline every bar in one colour.'));
    }
    destination = sections.markers;
    // ---- point symbols (per-series marker shape, plus per-point overrides) ----
    if (ct === 'dot' || (ct === 'bar' && o.showPoints)) {
      o.markers = o.markers || [];
      const box = el('div', { class: 'marker-list' });
      (graph.spec.groups || []).forEach((g, i) => {
        const sel = el('select', { onchange: (e) => { o.markers[i] = e.target.value; rerender(); } },
          ...Charts.MARKERS.map(([v, t]) => el('option', { value: v, selected: (o.markers[i] || 'circle') === v }, t)));
        box.append(el('div', { class: 'marker-row' }, el('span', { class: 'marker-name', title: g.name }, g.name), sel));
      });
      controls.append(ctrlGroup('Point symbols', box));
      controls.append(el('div', { class: 'ctrl-note' }, 'Double-click a single point on the figure to give that one replicate its own symbol.'));
      appendCustomPointsNote(controls, o, refresh);
    }
    // grouped charts: one symbol per series; the key beside the plot shows the same symbol
    if ((ct === 'grouped' && o.showPoints) || ct === 'grouped-line') {
      o.markers = o.markers || [];
      const box = el('div', { class: 'marker-list' });
      (Charts.groupedAsDrawn(graph.spec).colNames || []).forEach((nm, j) => {
        const sel = el('select', { onchange: (e) => { o.markers[j] = e.target.value; rerender(); } },
          ...Charts.MARKERS.map(([v, t]) => el('option', { value: v, selected: (o.markers[j] || 'circle') === v }, t)));
        box.append(el('div', { class: 'marker-row' }, el('span', { class: 'marker-name', title: nm }, nm), sel));
      });
      controls.append(ctrlGroup('Point symbols', box));
      controls.append(el('div', { class: 'ctrl-note' }, 'The legend shows each series with its symbol.'));
    }
    if (ct === 'xy') {
      controls.append(ctrlGroup('Point symbol', el('select', { onchange: (e) => { o.marker = e.target.value; rerender(); } },
        ...Charts.MARKERS.map(([v, t]) => el('option', { value: v, selected: (o.marker || 'circle') === v }, t)))));
      controls.append(ctrlGroup('Point color', el('div', { class: 'swatch' },
        el('input', { type: 'color', value: toHex(o.pointColor || '#2563eb'), title: 'Point color', oninput: (e) => { o.pointColor = e.target.value; rerender(); } }))));
      controls.append(el('div', { class: 'ctrl-note' }, 'Double-click a single point on the figure to give it its own symbol.'));
      appendCustomPointsNote(controls, o, refresh);
    }
    destination = sections.sizes;
    // ---- line and point sizes: opts.markStyle, print points at 100 % size ----
    {
      const uses = Charts.MARK_USES[ct] || [];
      Charts.MARK_FIELDS.filter(([key]) => uses.includes(key)).forEach(([key, label]) => {
        const [min, max, step] = Charts.MARK_PT[key];
        const input = el('input', { id: 'graph-mark-' + key, type: 'number', 'aria-label': label, min: String(min), max: String(max), step: String(step), placeholder: 'Auto',
          value: o.markStyle && o.markStyle[key] != null ? o.markStyle[key] : '',
          onchange: (e) => {
            const v = e.target.value.trim() === '' ? null : parseFloat(e.target.value), next = Object.assign({}, o.markStyle);
            if (v == null || !isFinite(v)) delete next[key]; else next[key] = Math.min(max, Math.max(min, v));
            const clean = Charts.normalizeMarkStyle(next);
            if (clean) o.markStyle = clean; else delete o.markStyle;
            e.target.value = o.markStyle && o.markStyle[key] != null ? o.markStyle[key] : '';
            rerender();
          } });
        controls.append(ctrlGroup(label, input));
      });
      if (uses.length) {
        controls.append(el('div', { class: 'ctrl-note' }, 'Thickness and size in points at 100 % size. Empty uses the standard look.'));
        controls.append(el('button', { type: 'button', class: 'btn btn-sm', id: 'graph-mark-reset', onclick: () => { delete o.markStyle; refresh(); } }, 'Reset sizes'));
      }
    }
    destination = sections.comparisons;
    // significance brackets: pick which comparisons appear, then style them
    if (o.sig && o.sig.length && ['bar', 'dot', 'box', 'grouped'].includes(ct)) {
      o.sigStyle = o.sigStyle || {};
      const ss = o.sigStyle, eff = Charts.sigStyleOf(o);
      // Bracket positions: one offset for every bracket (sigStyle.offsetPt) plus one per
      // comparison (sig[k].offsetPt), print points up; an offset of 0 is not stored.
      const positioned = () => !!ss.offsetPt || o.sig.some((b) => b.offsetPt);
      const resetPositions = el('button', { type: 'button', class: 'btn btn-sm', id: 'graph-sig-reset', disabled: !positioned(),
        onclick: () => { delete ss.offsetPt; o.sig.forEach((b) => { delete b.offsetPt; }); refresh(); } }, 'Reset positions');
      const moved = () => { resetPositions.disabled = !positioned(); rerender(); };
      controls.append(ctrlGroup('Comparisons shown', sigChecklist(graph.spec, rerender, (b, delta, show) => {
        const v = sigOffsetStep(b.offsetPt, delta);
        if (v) b.offsetPt = v; else delete b.offsetPt;
        show(v); moved();
      })));
      if (o.sig.length > 1) controls.append(el('div', { class: 'ctrl-note' }, 'Tick a comparison to draw its significance bracket on the figure. ▲ and ▼ move that one bracket.'));
      const allInput = el('input', { id: 'graph-sig-offset', type: 'number', min: String(Charts.SIG_OFFSET_PT[0]), max: String(Charts.SIG_OFFSET_PT[1]), step: String(Charts.SIG_OFFSET_PT[2]),
        'aria-label': 'Move all brackets (pt, up is positive)', value: String(eff.offsetPt),
        onchange: (e) => setAll(sigOffsetStep(parseFloat(e.target.value), 0)) });
      const setAll = (v) => { if (v) ss.offsetPt = v; else delete ss.offsetPt; allInput.value = String(v); moved(); };
      controls.append(ctrlGroup('Move all brackets (pt)', el('div', { class: 'sig-move' }, allInput,
        sigNudgeButton('graph-sig-up', 'Move all brackets up', 1, () => setAll(sigOffsetStep(ss.offsetPt, 1))),
        sigNudgeButton('graph-sig-down', 'Move all brackets down', -1, () => setAll(sigOffsetStep(ss.offsetPt, -1))))));
      controls.append(el('div', { class: 'ctrl-note' }, 'Raise brackets to keep them off the data points. A bracket never goes below the bars or error bars it spans, and the brackets stacked above it move up with it.'), resetPositions);
      controls.append(ctrlGroup('Significance labels', el('select', { onchange: (e) => { ss.notation = e.target.value; rerender(); } },
        ...[['stars', 'Asterisks (*, **, ***)'], ['pvalue', 'Exact P value'], ['psummary', 'P < threshold']].map(([v, t]) => el('option', { value: v, selected: eff.notation === v }, t)))));
      const colorSw = el('div', { class: 'swatch' }, el('input', { type: 'color', value: toHex(eff.color), title: 'Label & bracket color', oninput: (e) => { ss.color = e.target.value; rerender(); } }));
      controls.append(ctrlGroup('Significance color', colorSw));
      controls.append(ctrlGroup('Text size (px)', el('input', { type: 'number', min: '8', max: '30', step: '0.5', value: eff.fontSize, oninput: (e) => { const v = parseFloat(e.target.value); if (isFinite(v)) { ss.fontSize = v; rerender(); } } })));
      controls.append(ctrlGroup('', checkbox('Bold labels', eff.bold, (v) => { ss.bold = v; rerender(); })));
      const thick = ctrlGroup('Bracket thickness', el('input', { type: 'number', min: '0.5', max: '4', step: '0.1', value: eff.lineWidth, oninput: (e) => { const v = parseFloat(e.target.value); if (isFinite(v)) { ss.lineWidth = v; rerender(); } } }));
      thick.style.display = eff.showLine ? '' : 'none';
      controls.append(ctrlGroup('', checkbox('Show connecting bracket', eff.showLine, (v) => { ss.showLine = v; thick.style.display = v ? '' : 'none'; rerender(); })));
      controls.append(thick);
    } else if (o.sigNote && ct === 'grouped') {
      controls.append(ctrlGroup('Comparisons', el('div', { class: 'ctrl-note' }, o.sigNote)));
    }
    destination = sections.order;
    // reorder categories (drag chips; also draggable directly on bar/dot/box charts)
    if (['bar', 'dot', 'box'].includes(ct) && graph.spec.groups && graph.spec.groups.length > 1)
      controls.append(ctrlGroup('Category order — drag', reorderChips(graph.spec.groups.map((g) => g.name), reorderGroups)));
    if (['grouped', 'grouped-line'].includes(ct)) {
      // The groups along the x axis first, then the series: the rows, then the column groups, or the
      // other way round when the graph's factors are swapped (opts.swapFactors).
      const rowList = graph.spec.rowNames && graph.spec.rowNames.length > 1 ? reorderChips(graph.spec.rowNames, reorderRows) : null;
      const colList = graph.spec.colNames && graph.spec.colNames.length > 1 ? reorderChips(graph.spec.colNames, reorderSeries) : null;
      const lists = o.swapFactors === true ? [['Column group order — drag', colList], ['Series order — drag', rowList]]
        : [['Row order — drag', rowList], ['Series order — drag', colList]];
      lists.forEach(([label, list]) => { if (list) controls.append(ctrlGroup(label, list)); });
    }
    const orderTable = tableById(graph.tableId), movesTable = canMoveGroups(logParent(orderTable) || orderTable, ['grouped', 'grouped-line'].includes(ct) ? 'group' : 'column');
    sections.order.children.length && movesTable && controls.append(el('div', { class: 'ctrl-note', id: 'graph-order-note' },
      'Dragging here or on the graph also moves the groups in the table' + (logParent(orderTable) ? ' it was made from' : '') + '; every graph of the table follows.'));
    // Compact ribbon: the original controls stay the source of truth; quick buttons
    // activate their events, and secondary settings live in bounded popovers.
    const typeGroup = sections.chart.querySelector('.ctrl-group');
    const typeSelect = typeGroup.querySelector('select');
    typeGroup.hidden = true; ribbon.append(typeGroup);
    const typeIcons = { dot: 'scatter', bar: 'bar', box: 'box', paired: 'paired', grouped: 'bar', 'grouped-line': 'line', xy: 'scatter', survival: 'line' };
    const typeOrder = ['dot', 'bar', 'box', 'paired', 'grouped', 'grouped-line', 'xy', 'survival'];
    types.slice().sort((a, b) => typeOrder.indexOf(a[0]) - typeOrder.indexOf(b[0])).forEach(([value, label]) => {
      ribbon.append(UiControls.button({ id: 'graph-type-' + value, icon: typeIcons[value], label,
        pressed: ct === value, onClick: () => {
          typeSelect.value = value; typeSelect.dispatchEvent(new Event('change', { bubbles: true }));
        } }));
    });
    const points = (ct === 'bar' || ct === 'grouped') ? sections.chart.querySelector('.ctrl-row input[type="checkbox"]') : null;
    if (points) { points.closest('.ctrl-group').hidden = true; ribbon.append(points.closest('.ctrl-group')); }
    ribbon.append(UiControls.button({ id: 'graph-points-toggle', icon: 'points', label: 'Show individual points',
      disabled: !points, pressed: !!points?.checked, onClick: () => points.click() }));
    const menuSpec = [
      ['chart', 'errors', 'Error bars and chart options'], ['axes', 'axes', 'Axis labels and scale'],
      ['text', 'text', 'Title and typography'], ['style', 'colors', 'Palette and style'],
      ['markers', 'marker', 'Point symbols'], ['sizes', 'weights', 'Line and point sizes'],
      ['comparisons', 'comparisons', 'Comparison brackets'],
      ['order', 'order', 'Category order'],
    ];
    menuSpec.forEach(([key, icon, label]) => {
      const menu = UiControls.popup('graph-' + key, label, icon, [sections[key]]);
      menu.trigger.disabled = !Array.from(sections[key].children).some((node) => !node.hidden);
      ribbon.append(menu.root);
      if (key === 'text') {
        const group = sections.text.querySelector('#graph-title-size')?.closest('.ctrl-group');
        if (group) {
          const input = group.querySelector('input'); input.setAttribute('aria-label', 'Title size (px)');
          input.dataset.uiTip = 'Title size (px)'; // its label shows only in Labels mode
          group.classList.add('ui-title-size'); ribbon.append(group);
        }
      }
    });
    const spacing = sections.spacing.querySelector('input[type="checkbox"]');
    sections.spacing.hidden = true; ribbon.append(sections.spacing);
    const spacingButton = UiControls.button({ id: 'graph-compact-toggle', icon: 'spacing', label: 'Compact column spacing',
      disabled: !spacing, pressed: !!spacing?.checked, onClick: () => {
        spacing.click(); spacingButton.setAttribute('aria-pressed', String(spacing.checked));
      } });
    ribbon.append(spacingButton);
    // Slanted x-axis labels (opts.xLabelAngle: 45, absent = level): one click, one undo step. Kept in its
    // place for every graph; disabled where the x axis is numeric. The tip says what the next click does.
    const slantable = Charts.SLANT_CHARTS.includes(ct);
    const slantTip = (on) => (on ? 'Level x-axis labels: draw the names under the x axis straight again.'
      : 'Slant x-axis labels: draw the names under the x axis at 45° so the graph can be narrower.');
    const slantButton = UiControls.button({ id: 'graph-slant-x', icon: 'slant', label: 'Slant x-axis labels',
      disabled: !slantable, pressed: slantable && o.xLabelAngle === 45, onClick: () => {
        if (o.xLabelAngle === 45) delete o.xLabelAngle; else o.xLabelAngle = 45;
        slantButton.setAttribute('aria-pressed', String(o.xLabelAngle === 45)); slantButton.dataset.uiTip = slantTip(o.xLabelAngle === 45);
        rerender();
      } });
    slantButton.dataset.uiTip = slantable ? slantTip(o.xLabelAngle === 45) : 'Slant x-axis labels: only for graphs whose x axis shows names, not numbers.';
    ribbon.append(slantButton);
    // The legend (the key naming each data set; opts.showLegend: false hides it, absent = shown): one
    // click, no undo (a second click brings it back). Kept in its place for every graph; disabled where
    // the chart draws no key. The tip says what the next click does.
    const keyed = Charts.LEGEND_CHARTS.includes(ct);
    const legendTip = (on) => (on ? 'Hide legend: remove the key that names each data set and give its room to the graph.'
      : 'Show legend: draw the key that names each data set.');
    const legendButton = UiControls.button({ id: 'graph-legend-toggle', icon: 'seriesKey', label: 'Show legend',
      disabled: !keyed, pressed: keyed && o.showLegend !== false, onClick: () => {
        if (o.showLegend === false) delete o.showLegend; else o.showLegend = false;
        legendButton.setAttribute('aria-pressed', String(o.showLegend !== false)); legendButton.dataset.uiTip = legendTip(o.showLegend !== false);
        rerender();
      } });
    legendButton.dataset.uiTip = keyed ? legendTip(o.showLegend !== false) : 'Show legend: only for graphs with a key naming each data set (grouped and survival graphs).';
    ribbon.append(legendButton);
    // Points beside the error bar (opts.pointsBesideErrorBar: true; absent = on it, each column's points on
    // its centre line): one click, no undo (a second click puts them back). Kept in its place for every
    // graph; disabled where no points are drawn over an error bar. The tip says what the next click does.
    const errPoints = Charts.ERRBAR_POINT_CHARTS.includes(ct), besideable = errPoints && (ct === 'dot' || o.showPoints === true);
    const besideTip = (on) => (on ? 'Points on error bars: put every point back on the centre line of its column, on the error bar.'
      : 'Points beside error bars: move the points that sit on an error bar just to its side, so the bar is not covered.');
    const besideButton = UiControls.button({ id: 'graph-points-beside', icon: 'pointsBeside', label: 'Points beside error bars',
      disabled: !besideable, pressed: besideable && o.pointsBesideErrorBar === true, onClick: () => {
        if (o.pointsBesideErrorBar === true) delete o.pointsBesideErrorBar; else o.pointsBesideErrorBar = true;
        besideButton.setAttribute('aria-pressed', String(o.pointsBesideErrorBar === true)); besideButton.dataset.uiTip = besideTip(o.pointsBesideErrorBar === true);
        rerender();
      } });
    besideButton.dataset.uiTip = besideable ? besideTip(o.pointsBesideErrorBar === true)
      : errPoints ? 'Points beside error bars: show the individual points first.'
        : 'Points beside error bars: only for bar, column scatter and grouped bar graphs, which draw points over an error bar.';
    ribbon.append(besideButton);
    // Swap factors (opts.swapFactors: true; absent = as in the table): a grouped graph draws its column
    // groups along the x axis and its rows as the series, in the legend. One click, no undo (a second
    // click swaps them back). Kept in its place for every graph; disabled where the graph has no second
    // factor. The tip names what the next click puts where. The view is built again, because the colour,
    // symbol and order lists follow the series.
    const swappable = Charts.SWAP_CHARTS.includes(ct);
    const nameList = (names) => {
      const l = (names || []).map(String), shown = l.length > 3 ? l.slice(0, 3).concat(l.length - 3 + ' more') : l;
      return shown.length > 1 ? shown.slice(0, -1).join(', ') + ' and ' + shown[shown.length - 1] : shown.join('');
    };
    const swapTip = (on) => (on ? 'Swap factors back: put ' + nameList(graph.spec.rowNames) + ' along the x axis, with ' + nameList(graph.spec.colNames)
      : 'Swap factors: put ' + nameList(graph.spec.colNames) + ' along the x axis, with ' + nameList(graph.spec.rowNames)) + ' as the series in the legend.';
    const swapButton = UiControls.button({ id: 'graph-swap-factors', icon: 'swapFactors', label: 'Swap factors',
      disabled: !swappable, pressed: swappable && o.swapFactors === true, onClick: () => {
        if (o.swapFactors === true) delete o.swapFactors; else o.swapFactors = true;
        refresh();
      } });
    swapButton.dataset.uiTip = swappable ? swapTip(o.swapFactors === true)
      : 'Swap factors: only for grouped bar and line graphs, which draw one factor along the x axis and the other as the series in the legend.';
    ribbon.append(swapButton);
    const fit = UiControls.button({ id: 'graph-fit', icon: 'fit', label: 'Fit graph to available space', onClick: () => scaleFigure(canvas) });
    sigGroup = el('div', { class: 'sig-pick', id: 'graph-sig-pick', role: 'group', 'aria-label': 'Picked comparison bracket', hidden: true },
      el('span', { class: 'sig-pick-name', id: 'graph-sig-pick-name' }),
      sigNudgeButton('graph-sig-pick-up', 'Move the picked bracket up', 1, () => nudgeSig(1)),
      sigNudgeButton('graph-sig-pick-down', 'Move the picked bracket down', -1, () => nudgeSig(-1)),
      el('span', { class: 'sig-pick-value', id: 'graph-sig-pick-value' }),
      el('button', { type: 'button', class: 'btn btn-sm', id: 'graph-sig-pick-all', title: 'Pick every bracket on this graph', onclick: () => { sigPick = { graphId: graph.id, ks: shownSig(), all: true }; draw(); } }, 'All'),
      el('button', { type: 'button', class: 'btn btn-sm', id: 'graph-sig-pick-reset', title: 'Put the picked bracket back in its usual place', onclick: resetPickedSig }, 'Reset'));
    ribbon.append(sigGroup); syncSigControls();
    fit.classList.add('ui-fit'); ribbon.append(fit);
    wrap.prepend(ribbon);
    root.append(wrap);
    graphResizeObserver = new ResizeObserver(() => scaleFigure(canvas));
    graphResizeObserver.observe(canvas);
    scaleFigure(canvas);
  }
  function ctrlGroup(label, control) { return el('div', { class: 'ctrl-group' }, label ? el('label', {}, label) : null, control); }
  function checkbox(label, checked, on) { const c = el('input', { type: 'checkbox', onchange: (e) => on(e.target.checked) }); if (checked) c.checked = true; return el('label', { class: 'ctrl-row' }, c, label); }
  // Checklist of every candidate significance comparison; ticking one draws its bracket
  // (charts.js hides entries with on:false). Handles column charts (i/j group indices)
  // and grouped bars (cat/ja/jb), and figures saved before names existed (falls back to
  // positions). Toggling only re-renders the SVG, so the box is left scrollable & compact.
  // The bracket picked on the Analysis graph ({ graphId, ks: [index in opts.sig], all }) and
  // the open graph view's handlers for the arrow keys (renderGraphView sets both).
  let sigPick = null, sigKeys = null;
  document.addEventListener('keydown', (e) => {
    if (!sigKeys || !sigPick || sigPick.graphId !== sigKeys.graphId || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!document.getElementById('graph-canvas')) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); sigKeys.nudge((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 5 : 1)); }
    else if (e.key === 'Escape' && !document.querySelector('.ui-popup:popover-open')) sigKeys.clear();
  });
  // A bracket offset in print points after a nudge of `delta` steps (0: just checked and
  // rounded): within Charts.SIG_OFFSET_PT, 0 when unset or not a number.
  function sigOffsetStep(v, delta) {
    const [lo, hi, step] = Charts.SIG_OFFSET_PT, now = v != null && isFinite(+v) ? +v : 0;
    return Math.min(hi, Math.max(lo, Math.round(now / step + delta) * step)) || 0;
  }
  function sigNudgeButton(id, label, dir, onClick) {
    const words = label + ' ' + Charts.SIG_OFFSET_PT[2] + ' pt';
    return el('button', { type: 'button', class: 'btn btn-sm sig-nudge', id, 'aria-label': words, title: words, onclick: onClick }, dir > 0 ? '▲' : '▼');
  }
  // nudge(b, delta, show) (optional): ▲/▼ on each row move that comparison's bracket;
  // show(v) updates the row's offset readout.
  function sigChecklist(spec, rerender, nudge) {
    const o = spec.opts, grouped = spec.chartType === 'grouped';
    const nameOf = (b) => {
      if (b.name) return b.name;
      if (grouped) {
        const rn = (spec.rowNames || [])[b.cat], ca = (spec.colNames || [])[b.ja], cb = (spec.colNames || [])[b.jb];
        return `${rn != null ? rn + ': ' : ''}${ca != null ? ca : '#' + (b.ja + 1)} vs ${cb != null ? cb : '#' + (b.jb + 1)}`;
      }
      const ga = (spec.groups || [])[b.i], gb = (spec.groups || [])[b.j];
      return `${ga ? ga.name : '#' + (b.i + 1)} vs ${gb ? gb.name : '#' + (b.j + 1)}`;
    };
    const box = el('div', { class: 'sig-list' });
    o.sig.forEach((b, k) => {
      let buttons = [];
      const cb = el('input', { type: 'checkbox', onchange: (e) => { b.on = e.target.checked; buttons.forEach((x) => { x.disabled = !b.on; }); rerender(); } });
      if (b.on !== false) cb.checked = true;
      const nm = nameOf(b), badge = b.p != null ? stars(b.p) : (b.label || '');
      const item = el('label', { class: 'sig-item', title: nm },
        cb, el('span', { class: 'sig-name' }, nm),
        el('span', { class: 'sig-badge' + (b.sig ? ' is-sig' : '') }, badge));
      if (!nudge) { box.append(item); return; }
      const fmtPt = (v) => (v > 0 ? '+' + v : String(v || 0));
      const value = el('span', { class: 'sig-offset', id: 'graph-sig-offset-' + k, title: 'Moved up (pt) from its usual place' }, fmtPt(b.offsetPt));
      const show = (v) => { value.textContent = fmtPt(v); };
      buttons = [sigNudgeButton('graph-sig-up-' + k, 'Move ' + nm + ' up', 1, () => nudge(b, 1, show)),
        sigNudgeButton('graph-sig-down-' + k, 'Move ' + nm + ' down', -1, () => nudge(b, -1, show))];
      buttons.forEach((x) => { x.disabled = b.on === false; });
      box.append(el('div', { class: 'sig-row' }, item, value, ...buttons));
    });
    return box;
  }
  function toHex(c) { if (/^#/.test(c)) return c; return '#0d9488'; }
  // If the current colors exactly match a known palette (cycled to length), return its
  // id so the picker highlights it; else null (e.g. after a manual per-series tweak).
  function detectPaletteId(colors) {
    const norm = colors.map((c) => String(c).toLowerCase());
    const hit = Charts.PALETTES.find((p) => Charts.expandPalette(p.colors, norm.length).every((c, i) => c.toLowerCase() === norm[i]));
    return hit ? hit.id : null;
  }
  // Scrollable gallery of named color palettes, grouped with subheaders and a "CB"
  // badge on colorblind-safe schemes. Clicking a row applies it to every group/series
  // (cycling colors to the item count) and records opts.paletteId for the highlight.
  function palettePicker(o, n, refresh) {
    const box = el('div', { class: 'palette-list' });
    const preview = Math.min(Math.max(n, 5), 10);
    let lastGroup = null;
    Charts.PALETTES.forEach((p) => {
      if (p.group !== lastGroup) { box.append(el('div', { class: 'palette-group-head' }, p.group)); lastGroup = p.group; }
      const strip = el('div', { class: 'palette-swatches' });
      Charts.expandPalette(p.colors, preview).forEach((c) => strip.append(el('span', { class: 'palette-sw', style: 'background:' + c })));
      const meta = el('div', { class: 'palette-meta' },
        el('span', { class: 'palette-name' }, p.name),
        p.cb ? el('span', { class: 'pal-badge', title: 'Colorblind-safe' }, 'CB') : null);
      box.append(el('button', {
        type: 'button', class: 'palette-item' + (o.paletteId === p.id ? ' selected' : ''),
        title: p.name + (p.cb ? ' — colorblind-safe' : ''),
        onclick: () => { o.colors = Charts.expandPalette(p.colors, n).map(toHex); o.paletteId = p.id; refresh(); },
      }, meta, strip));
    });
    return box;
  }
  function numInput(val, ph, on) { return el('input', { type: 'number', step: 'any', placeholder: ph, value: (val === 0 || val) ? val : '', oninput: (e) => on(e.target.value.trim()) }); }
  // one labeled group: Auto-range checkbox → reveals Min/Max, plus optional Log + Scientific-notation toggles
  function axisScaleControls(dim, axis, cfg) {
    const rr = cfg.rerender;
    const minI = numInput(axis.min, 'Min', (v) => { axis.min = v; if (axis.auto === false) rr(); });
    const maxI = numInput(axis.max, 'Max', (v) => { axis.max = v; if (axis.auto === false) rr(); });
    const rangeRow = el('div', { class: 'range-row' }, minI, maxI);
    rangeRow.style.display = axis.auto === false ? 'flex' : 'none';
    const kids = [checkbox('Auto range', axis.auto !== false, (v) => { axis.auto = v; rangeRow.style.display = v ? 'none' : 'flex'; rr(); }), rangeRow];
    if (cfg.log) kids.push(checkbox('Log scale', !!axis.log, (v) => { axis.log = v; rr(); }));
    kids.push(checkbox('Scientific notation', !!axis.sci, (v) => { axis.sci = v; rr(); }));
    // custom tick interval (blank = automatic); ignored on a log axis, where ticks are decades
    const stepI = numInput(axis.step, 'auto', (v) => { axis.step = v; rr(); });
    stepI.min = '0';
    kids.push(el('div', { class: 'range-row axis-step' }, el('span', {}, 'Tick interval'), stepI));
    return ctrlGroup(dim + '-axis scale', el('div', { class: 'axis-ctrls' }, ...kids));
  }
  // ---------- moving a graph's groups ----------
  // idx[newPlace] = oldPlace: the author's drag on the graph, or the table's new order, which every graph of
  // the table follows (moveTableGroup). Colours, symbols, per-point symbols, brackets and second-row labels
  // are stored by place, so they move with their groups.
  const moveArr = (arr, idx) => idx.map((oi) => arr[oi]);
  // Per-series symbols are stored only as far as the last chosen one, so moving them must not
  // pad the list with empty entries: dragging an item there and back restores the same options.
  // Entries past the moved ones (a grouped graph keeps the other factor's for a swap back) stay put.
  const moveMarkers = (arr, idx) => { const out = moveArr(arr, idx).concat(arr.slice(idx.length)); while (out.length && out[out.length - 1] == null) out.pop(); return out; };
  const inverseOrder = (idx) => { const inv = []; idx.forEach((oi, np) => (inv[oi] = np)); return inv; };
  // a label goes with its row or column group when they are moved into another order
  const moveLabelList = (o, key, idx) => { if (Array.isArray(o[key])) o[key] = idx.map((oi) => (typeof o[key][oi] === 'string' ? o[key][oi] : '')); };
  function moveGraphGroups(graph, idx) {
    const o = graph.spec.opts || {}, inv = inverseOrder(idx);
    graph.spec.groups = moveArr(graph.spec.groups, idx);
    if (Array.isArray(o.colors)) o.colors = moveArr(o.colors, idx);
    if (Array.isArray(o.markers)) o.markers = moveMarkers(o.markers, idx);
    if (o.pointMarkers) o.pointMarkers = remapPointGroups(o.pointMarkers, inv);
    if (o.sig) o.sig = o.sig.map((s) => Object.assign({}, s, { i: inv[s.i], j: inv[s.j] }));
    moveLabelList(o, 'xGroupLabels', idx); // a second-row label goes with its group
  }
  function moveGraphRows(graph, idx) {
    const o = graph.spec.opts || {}, inv = inverseOrder(idx);
    graph.spec.rowNames = moveArr(graph.spec.rowNames, idx);
    graph.spec.cells = moveArr(graph.spec.cells, idx);
    // remap the category index of every bracket endpoint: ca/cb (cross-category shape)
    // and legacy cat (older figures kept both endpoints in one category).
    if (o.sig) o.sig = o.sig.map((s) => { const t = Object.assign({}, s); if (t.cat != null) t.cat = inv[t.cat]; if (t.ca != null) t.ca = inv[t.ca]; if (t.cb != null) t.cb = inv[t.cb]; return t; });
    moveLabelList(o, 'xGroupLabels', idx);
    if (o.swapFactors === true) moveSeriesStyle(o, idx);   // the rows are the series
  }
  // The column groups: the series, unless the graph's factors are swapped.
  function moveGraphSeries(graph, idx) {
    const o = graph.spec.opts || {}, inv = inverseOrder(idx);
    graph.spec.colNames = moveArr(graph.spec.colNames, idx);
    graph.spec.cells = graph.spec.cells.map((row) => moveArr(row, idx));
    if (o.swapFactors !== true) moveSeriesStyle(o, idx);
    moveLabelList(o, 'xGroupColLabels', idx);
    if (o.sig) o.sig = o.sig.map((s) => Object.assign({}, s, { ja: inv[s.ja], jb: inv[s.jb] }));
  }
  // Colours and symbols belong to the drawn series by position, so they move with them.
  function moveSeriesStyle(o, idx) {
    if (Array.isArray(o.colors)) o.colors = moveArr(o.colors, idx).concat(o.colors.slice(idx.length));
    if (Array.isArray(o.markers)) o.markers = moveMarkers(o.markers, idx);
  }
  // new index order after moving item from→to
  function moveOrder(n, from, to) { const idx = []; for (let i = 0; i < n; i++) idx.push(i); const x = idx.splice(from, 1)[0]; idx.splice(to, 0, x); return idx; }
  function reorderChips(names, onMove) {
    const box = el('div', { class: 'chips' });
    names.forEach((nm, i) => {
      const chip = el('div', { class: 'chip', draggable: 'true', title: 'Drag to reorder' }, '⠿ ' + nm);
      chip.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', String(i)); e.dataTransfer.effectAllowed = 'move'; chip.classList.add('dragging'); });
      chip.addEventListener('dragend', () => chip.classList.remove('dragging'));
      chip.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; chip.classList.add('drop-target'); });
      chip.addEventListener('dragleave', () => chip.classList.remove('drop-target'));
      chip.addEventListener('drop', (e) => { e.preventDefault(); chip.classList.remove('drop-target'); const from = +e.dataTransfer.getData('text/plain'); if (!isNaN(from) && from !== i) onMove(from, i); });
      box.append(chip);
    });
    return box;
  }
  // remap per-point overrides ("group:index" → shape) after a category reorder
  function remapPointGroups(pm, inv) {
    const out = {};
    for (const k in pm) { const s = k.split(':'); out[inv[+s[0]] + ':' + s[1]] = pm[k]; }
    return out;
  }
  // small "N custom points · clear all" line under the point-symbol controls
  function appendCustomPointsNote(controls, o, refresh) {
    const n = o.pointMarkers ? Object.keys(o.pointMarkers).length : 0;
    if (!n) return;
    controls.append(el('div', { class: 'ctrl-note' }, `${n} custom point${n > 1 ? 's' : ''} · `,
      el('span', { class: 'ctrl-link', onclick: () => { o.pointMarkers = {}; refresh(); } }, 'clear all')));
  }
  // double-click a single point to override its symbol. Hit-tests by nearest .data-point
  // (charts.js stamps each point's group/index/coords) so overlays don't block it.
  function enablePointSymbolEdit(canvas, graph, ct, refresh) {
    canvas.addEventListener('dblclick', (ev) => {
      const hit = pointAt(canvas, ev);
      if (!hit) return;
      ev.preventDefault();
      const pg = +hit.getAttribute('data-pg'), pi = +hit.getAttribute('data-pi'), key = pg + ':' + pi;
      const o = graph.spec.opts; o.pointMarkers = o.pointMarkers || {};
      const g = graph.spec.groups && graph.spec.groups[pg];
      const label = ct === 'xy' ? `Point ${pi + 1}` : `${g ? g.name : 'Group ' + (pg + 1)} · point ${pi + 1}`;
      openPointSymbolMenu(ev.clientX, ev.clientY, o.pointMarkers[key] || null, label, (shape) => {
        if (shape) o.pointMarkers[key] = shape; else delete o.pointMarkers[key];
        refresh();
      });
    });
  }
  // Double-click a line, bar, error bar or axis to open "Line and point sizes" at the
  // field that sets it. A double-clicked point keeps its symbol menu (above).
  function enableMarkSizeEdit(canvas, graph) {
    canvas.addEventListener('dblclick', (ev) => {
      const svg = canvas.querySelector('svg');
      if (ev.defaultPrevented || !svg || graph.spec.unavailable) return;
      const spec = graph.spec, marks = spec.opts && spec.opts.markStyle;
      const withMarks = (m) => { const opts = Object.assign({}, spec.opts); if (m) opts.markStyle = m; else delete opts.markStyle; return Object.assign({}, spec, { opts }); };
      const key = MarkPick.at(svg, ev.clientX, ev.clientY, MarkPick.classifier({ build: (m) => buildSVG(withMarks(m)), marks, chartType: spec.chartType, charts: Charts }));
      const trigger = document.getElementById('graph-sizes-trigger'), panel = document.getElementById('graph-sizes');
      if (!key || !trigger || !panel) return;
      ev.preventDefault();
      if (!panel.matches(':popover-open')) trigger.click();
      requestAnimationFrame(() => { const input = document.getElementById('graph-mark-' + key); if (input) { input.focus(); input.select(); } });
    });
  }
  // nearest data point (in SVG user units) to the click, or null if none is close
  function pointAt(canvas, ev) {
    const svg = canvas.querySelector('svg');
    if (!svg || !svg.getScreenCTM) return null;
    const pts = svg.querySelectorAll('.data-point');
    if (!pts.length) return null;
    const ctm = svg.getScreenCTM(); if (!ctm) return null;
    const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm.inverse());
    let best = null, bestD = Infinity;
    pts.forEach((el2) => { const dx = +el2.getAttribute('data-px') - p.x, dy = +el2.getAttribute('data-py') - p.y; const d = dx * dx + dy * dy; if (d < bestD) { bestD = d; best = el2; } });
    return bestD <= 16 * 16 ? best : null;
  }
  function closePointMenu() { const m = document.getElementById('pt-menu'); if (m) { if (m._cleanup) m._cleanup(); m.remove(); } }
  // floating popup at (clientX,clientY): pick a shape for this one point, or reset it
  function openPointSymbolMenu(clientX, clientY, current, label, onPick) {
    closePointMenu();
    const shapes = el('div', { class: 'pt-menu-shapes' },
      ...Charts.MARKERS.map(([v, t]) => el('button', { class: 'pt-shape' + (current === v ? ' active' : ''), title: t, onclick: () => { onPick(v); closePointMenu(); } }, t.split(' ')[0])));
    const menu = el('div', { class: 'pt-menu', id: 'pt-menu' },
      el('div', { class: 'pt-menu-title' }, label),
      shapes,
      el('button', { class: 'pt-reset', onclick: () => { onPick(null); closePointMenu(); } }, '↺ Reset to series default'));
    document.body.append(menu);
    const pad = 10, mw = menu.offsetWidth, mh = menu.offsetHeight;
    let left = clientX + pad, top = clientY + pad;
    if (left + mw > window.innerWidth - 8) left = clientX - pad - mw;
    if (top + mh > window.innerHeight - 8) top = clientY - pad - mh;
    menu.style.left = Math.max(8, left) + 'px';
    menu.style.top = Math.max(8, top) + 'px';
    const outside = (e) => { if (!menu.contains(e.target)) closePointMenu(); };
    const esc = (e) => { if (e.key === 'Escape') closePointMenu(); };
    menu._cleanup = () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', esc); };
    // Opened by dblclick, after its mousedown: no deferred registration is needed.
    // A timer could outlive a quick reset and later dismiss the replacement menu.
    document.addEventListener('mousedown', outside); document.addEventListener('keydown', esc);
  }
  // drag a category directly on the chart via the transparent .cat-hit rects
  function enableCatDrag(canvas, onMove) {
    let from = null;
    canvas.addEventListener('mousedown', (e) => {
      const hit = e.target.closest && e.target.closest('.cat-hit');
      if (!hit) return;
      from = +hit.dataset.i; canvas.classList.add('dragging'); e.preventDefault();
      const up = (ev) => {
        document.removeEventListener('mouseup', up); canvas.classList.remove('dragging');
        const under = document.elementFromPoint(ev.clientX, ev.clientY);
        const tgt = under && under.closest ? under.closest('.cat-hit') : null;
        if (tgt && from != null) { const to = +tgt.dataset.i; if (!isNaN(to) && to !== from) onMove(from, to); }
        from = null;
      };
      document.addEventListener('mouseup', up);
    });
  }
  // Hover tooltip for figures. A data point under the cursor shows its own value(s)
  // (charts.js stamps them as data-pt); anywhere else over a bar shows that bar's
  // mean / median / mode / range, read off the transparent .cat-hit rects.
  function enableChartTooltip(canvas) {
    const ensureTip = () => {
      let t = document.getElementById('chart-tip');
      if (!t) { t = el('div', { class: 'chart-tip', id: 'chart-tip' }); document.body.appendChild(t); }
      return t;
    };
    const hide = () => { const t = document.getElementById('chart-tip'); if (t) t.style.display = 'none'; clearHoverRing(canvas); };
    canvas.addEventListener('mousemove', (e) => {
      if (canvas.classList.contains('dragging')) { hide(); return; }
      let title, rows;
      const pt = hoverPointAt(canvas, e);
      if (pt) {
        title = pt.tip.t; rows = pt.tip.r;
        showHoverRing(canvas, pt);
      } else {
        clearHoverRing(canvas);
        const hit = e.target.closest && e.target.closest('.cat-hit[data-tip]');
        if (!hit) { hide(); return; }
        const d = hit.dataset;
        title = d.name;
        rows = [['Mean', d.mean], ['Median', d.median], ['Mode', d.mode], ['Range', d.range], ['n', d.n]];
      }
      const tip = ensureTip();
      tip.innerHTML = '';
      tip.append(el('div', { class: 'tip-title' }, title));
      rows.forEach(([k, v]) => tip.append(el('div', { class: 'tip-row' }, el('span', {}, k), el('b', {}, v))));
      tip.style.display = 'block';
      const pad = 14, tw = tip.offsetWidth, th = tip.offsetHeight;
      let left = e.clientX + pad, top = e.clientY + pad;
      if (left + tw > window.innerWidth - 8) left = e.clientX - pad - tw;
      if (top + th > window.innerHeight - 8) top = e.clientY - pad - th;
      tip.style.left = Math.max(8, left) + 'px';
      tip.style.top = Math.max(8, top) + 'px';
    });
    canvas.addEventListener('mouseleave', hide);
    canvas.addEventListener('mousedown', hide);   // don't cover the chart while dragging to reorder
  }
  // A point counts as hovered within this many screen px of its marker's edge.
  const HOVER_SLOP = 3;
  // The figure's hoverable points — centre, marker radius and read-out in figure
  // (viewBox) units — cached on its <svg>, which every redraw replaces. Points the
  // plot clips away (values outside a custom axis range) are left out.
  function hoverPoints(svg) {
    if (svg._hoverPts) return svg._hoverPts;
    const clips = new Map(), out = [];
    const clipOf = (node) => {
      const g = node.closest('[clip-path]');
      if (!g) return null;
      if (!clips.has(g)) {
        const m = /url\(#([^)]+)\)/.exec(g.getAttribute('clip-path') || ''), r = m && svg.querySelector(`[id="${m[1]}"] > rect`);
        clips.set(g, r ? { x: +r.getAttribute('x'), y: +r.getAttribute('y'), w: +r.getAttribute('width'), h: +r.getAttribute('height') } : null);
      }
      return clips.get(g);
    };
    svg.querySelectorAll('[data-pt]').forEach((node) => {
      const x = +node.getAttribute('data-px'), y = +node.getAttribute('data-py');
      if (!isFinite(x) || !isFinite(y)) return;   // not drawn (e.g. ≤ 0 on a log axis)
      let tip = null, r = 0;
      try { tip = JSON.parse(node.getAttribute('data-pt')); const b = node.getBBox(); r = Math.max(b.width, b.height) / 2; } catch (_) { return; }
      if (!tip || !Array.isArray(tip.r)) return;
      const c = clipOf(node);
      if (c && (x < c.x || x > c.x + c.w || y < c.y || y > c.y + c.h)) return;
      out.push({ x, y, r, tip });
    });
    return (svg._hoverPts = out);
  }
  // The point under the cursor (nearest marker edge, within HOVER_SLOP), or null.
  // Points sit under the transparent .cat-hit drag rects, so this is a distance
  // test rather than the event target.
  function hoverPointAt(canvas, ev) {
    const svg = canvas.querySelector('svg');
    const ctm = svg && svg.getScreenCTM && svg.getScreenCTM();
    if (!ctm) return null;
    const pts = hoverPoints(svg);
    if (!pts.length) return null;
    const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm.inverse());
    const slop = HOVER_SLOP / (Math.hypot(ctm.a, ctm.b) || 1);
    let best = null, bestD = Infinity;
    pts.forEach((q) => { const d = Math.hypot(q.x - p.x, q.y - p.y) - q.r; if (d <= slop && d < bestD) { bestD = d; best = q; } });
    return best;
  }
  // Ring around the hovered point so it is clear which marker the tooltip describes.
  // Exports rebuild the SVG from the spec, so the ring never reaches a saved figure.
  function showHoverRing(canvas, pt) {
    const svg = canvas.querySelector('svg');
    if (!svg) return;
    let ring = svg.querySelector('.pt-hover-ring');
    if (!ring) { ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); ring.setAttribute('class', 'pt-hover-ring'); svg.appendChild(ring); }
    ring.setAttribute('cx', pt.x); ring.setAttribute('cy', pt.y); ring.setAttribute('r', (pt.r + 2.5).toFixed(2));
  }
  function clearHoverRing(canvas) { const ring = canvas.querySelector('.pt-hover-ring'); if (ring) ring.remove(); }

  function exportSVG(graph) { if (graph.spec.unavailable) { toast('Graph unavailable — correct the source data first'); return; } download(safeFileName(graph.name) + '.svg', buildSVG(graph.spec), 'image/svg+xml'); toast('SVG downloaded'); }
  function exportPNG(graph) { if (graph.spec.unavailable) { toast('Graph unavailable — correct the source data first'); return; } Charts.svgToPNG(buildSVG(graph.spec), 2, (blob) => { download(safeFileName(graph.name) + '.png', blob); toast('PNG downloaded'); }); }

  function makeQuickGraphSpec(table) {
    if (table.type === 'survival') {
      const res = S.analyze(table.survivalRows());
      return { chartType: 'survival', curves: res.groups.map((nm) => ({ name: nm, steps: res.km[nm].steps, censorTimes: res.km[nm].censorTimes, n0: res.km[nm].n })), opts: { title: table.name, xLabel: 'Time', yLabel: 'Percent survival', percent: true, atRisk: true } };
    }
    if (table.type === 'xy') {
      const r = T.linearRegression(table.rawColumn(0), table.rawColumn(1));
      return xySpec(table, r, `Y = ${num(r.slope, 3)}X ${r.intercept >= 0 ? '+' : '−'} ${num(Math.abs(r.intercept), 3)}`);
    }
    if (table.type === 'grouped') {
      const cm = table.cellsMatrix();
      return { chartType: 'grouped', cells: cm.cells, rowNames: cm.rowNames, colNames: cm.colNames, opts: { title: table.name, yLabel: 'Value', errorType: 'sem' } };
    }
    return graphSpec('bar', table.labeledGroups(), { title: table.name, yLabel: 'Value', errorType: 'sem' });
  }
  // Each table has one quick graph, reused by ◧ Graph and ◧ All. Analysis graphs and
  // their duplicates belong to a result and are never taken over as the quick graph.
  function quickGraph(table, options = {}) {
    if (!table.hasData()) { toast('Enter or paste some data first'); return null; }
    let graph = App.graphs.find((g) => g.tableId === table.id && !resultForGraph(g));
    if (graph) mergeLinkedGraphSpec(graph, makeQuickGraphSpec(table));
    else {
      graph = { id: 'gr_' + App.counter++, name: table.name, tableId: table.id, spec: makeQuickGraphSpec(table) };
      App.graphs.push(graph);
    }
    if (options.activate !== false) { renderNavigator(); setActive('graph', graph.id); saveState(); }
    return graph;
  }
  function graphAll() {
    const graphs = App.tables.filter((table) => table.hasData()).map((table) => quickGraph(table, { activate: false })).filter(Boolean);
    renderNavigator();
    if (graphs.length) setActive('graph', graphs[0].id);
    saveState();
    toast(graphs.length ? 'Graph ready for ' + graphs.length + ' data table' + (graphs.length === 1 ? '' : 's') : 'Enter data into a table first');
  }

  // ---------- import ----------
  function openImport() { $('#import-text').value = ''; showModal('modal-import'); }
  function doImport() {
    const text = $('#import-text').value;
    if (!text.trim()) { toast('Paste some data first'); return; }
    const type = $('#import-type .seg-btn.active').dataset.type;
    const useHeader = $('#import-header').checked;
    const parsed = D.parseDelimited(text);
    const table = type === 'grouped'
      ? D.groupedFromParsed(parsed, useHeader, parseInt($('#import-reps').value, 10) || 3)
      : D.tableFromParsed(parsed, type, useHeader);
    App.tables.push(table); hideModal('modal-import'); renderNavigator(); setActive('data', table.id);
    saveState(); toast('Imported ' + table.rows.length + ' rows');
  }

  // ---------- GraphPad Prism (.prism) import ----------
  function openPrism() {
    const inp = el('input', { type: 'file', accept: '.prism' });
    inp.addEventListener('change', (e) => { const f = e.target.files[0]; if (f) importPrismFile(f); });
    inp.click();
  }
  async function importPrismFile(file) {
    try {
      toast('Reading ' + file.name + '…');
      const buf = await file.arrayBuffer();
      const { tableSpecs, warnings } = await PrismImport.parse(buf);
      addPrismTables(tableSpecs, warnings, file.name);
    } catch (err) {
      toast('Could not open .prism file: ' + ((err && err.message) || err));
    }
  }
  function addPrismTables(tableSpecs, warnings, fname) {
    if (!tableSpecs || !tableSpecs.length) { toast('No data tables found in ' + (fname || 'that file')); return; }
    const created = tableSpecs.map((s) => D.fromJSON(s));
    created.forEach((t) => App.tables.push(t));
    renderNavigator(); setActive('data', created[0].id); saveState();
    const n = created.length;
    let msg = 'Imported ' + n + ' table' + (n === 1 ? '' : 's') + ' from Prism';
    if (warnings && warnings.length) { msg += ' · ' + warnings.length + ' note' + (warnings.length === 1 ? '' : 's'); console.warn('Prism import notes:', warnings); }
    toast(msg);
  }

  // Accept a .prism (or .json project) file dropped anywhere on the window.
  function initDragDrop() {
    const allow = (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.items || []).some((it) => it.kind === 'file')) e.preventDefault(); };
    document.addEventListener('dragover', allow);
    document.addEventListener('drop', (e) => {
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      e.preventDefault();
      if (/\.prism$/i.test(f.name)) importPrismFile(f);
      else if (/\.json$/i.test(f.name)) {
        const fr = new FileReader();
        fr.onload = async () => {
          try {
            if (window.desktop) {
              // Opened unchanged from the dropped file, so closing does not ask to save it.
              if (!await window.desktop.replaceProject(fr.result, { opened: true })) throw new Error('Invalid project');
            } else {
              restoreSnapshot(JSON.parse(fr.result));
              setProjectFile(f.name, null); saveState();
            }
            toast('Project opened — use Save As to choose its destination');
          } catch (err) { toast('Invalid project file'); }
        };
        fr.readAsText(f);
      }
    });
  }

  // ---------- guide modal ----------
  let guideStack = [];
  // guideLogs[i]: the step at guideStack[i] was reached through a "log-normal" option (the tree
  // without a table). guideCtx: the table the guide reads (null: the tree), whether the user
  // switched to the tree, and answers (a) and (d); dialog state only, never saved. Answers (b) and
  // (c) are the table's own answers (table.design, shared with the Analyze dialog's panel).
  let guideLogs = [], guideCtx = { table: null, generic: false, matched: null, family: null };
  // The Column or Grouped table with data the guide is about: the active sheet's (guideSourceTable's
  // "preferred" table), else none.
  function guideTable() {
    const active = activeObj();
    const t = App.active && App.active.view === 'data' ? active : active && tableById(active.tableId);
    return t && (t.type === 'column' || t.type === 'grouped') && t.hasData() ? t : null;
  }
  // The steps a table leaves to ask, in order: (a) independent or matched, (b) outside evidence,
  // (c) what one value is, (d) which comparisons; then the recommendation list.
  function guideTableSteps(table) {
    const k = table.type === 'column' ? table.groups().length : 0;
    return [k >= 2 ? 't:matched' : null, 't:evidence', 't:unit', k >= 3 ? 't:family' : null, 't:rec'].filter(Boolean);
  }
  const guideStart = () => (guideCtx.table && !guideCtx.generic ? guideTableSteps(guideCtx.table)[0] : G.START);
  function openGuide() {
    guideCtx = { table: guideTable(), generic: false, matched: null, family: null };
    guideStack = [guideStart()]; guideLogs = [false]; renderGuide(); showModal('modal-guide');
  }
  function guideGo(id, log) { guideLogs[guideStack.length] = !!log; guideStack.push(id); renderGuide(); }
  function guideRestart() { guideStack = [guideStart()]; guideLogs = [false]; renderGuide(); }
  // An answer the guide gives for the Analyze dialog's panel (same store, no select element).
  function setTableAnswer(table, key, value) { writeTableAnswer(table, key, value); }
  // The analysis a tree recommendation runs: its own fields plus the comparison method the Analyze
  // dialog opens with for that test (the first method of every pair), so a run from the guide
  // saves what the dialog's defaults save.
  function guideRunSpec(analysis) {
    const { kind, ...rest } = analysis;
    const methods = COMPARISON_FAMILIES[kind] ? comparisonMethods(kind, 'all') : [];
    return Object.assign({ kind }, methods.length ? { posthoc: methods[0] } : {}, rest);
  }
  // Answer (d) as the dialog's parameters ({} for a table of fewer than three columns).
  function guideFamilyParams(table) {
    if (table.type !== 'column' || table.groups().length < 3) return {};
    const f = guideCtx.family || 'all';
    return f === 'control' ? { family: 'control', control: 0 } : f === 'custom' ? { family: 'custom', pairs: [] } : { family: f };
  }
  // The table's first-step facts line, through the panel's helper.
  function guideFacts(table) {
    const k = table.type === 'column' ? table.groups().length : 0;
    const kind = table.type === 'grouped' ? 'twoway' : k >= 3 ? 'anova' : k === 2 ? 'unpaired-t' : 'onesample-t';
    return dataCheckFindings(table, kind, {}, answersFor(table)).facts;
  }
  function guideTableAdvice(table) {
    const column = table.type === 'column';
    const design = { tableType: table.type, kinds: applicableTests(table).map((t) => t.kind), profile: tableProfile(table),
      matchedRows: column ? completeRowCount(rawColumnGroups(table)) : null };
    if (column && table.groups().length >= 2) design.matched = guideCtx.matched === 'matched';
    const fam = guideFamilyParams(table);
    if (fam.family) Object.assign(design, { family: fam.family, pairs: fam.pairs, control: fam.control });
    return SA.recommend(design, answersFor(table));
  }
  const GUIDE_TABLE_QUESTIONS = {
    't:matched': { q: 'Are the columns different subjects, or the same subjects measured again?', key: 'matched', opts: [
      ['independent', '↔️', 'Different subjects', 'Independent groups: each column has its own animals or samples'],
      ['matched', '🔗', 'The same subjects measured again', 'Matched: each row is one subject, measured in every column']] },
    't:evidence': { q: 'Is there outside evidence that these values are normally distributed?', key: 'normalEvidence', answer: true,
      hint: 'Small groups cannot show whether they are normal: answer from earlier, larger datasets or published data for this measurement. Positive, right-skewed values (concentrations, expression levels) are often log-normal.',
      opts: EVIDENCE_OPTIONS.map(([v, t]) => [v, { unsure: '❔', normal: '✅', lognormal: '📈' }[v], t, '']) },
    't:unit': { q: 'What is one value?', key: 'unit', answer: true,
      opts: UNIT_OPTIONS.map(([v, t]) => [v, v === 'one' ? '🐭' : '🔁', t, '']) },
    't:family': { q: 'Which comparisons does the paper ask for?', key: 'family', opts: [
      ['all', '🔀', 'Every pair', ''],
      ['control', '🎯', 'Each group against a control', 'The first column is the control; you can change it in Analyze'],
      ['custom', '✏️', 'A few planned pairs', 'You choose the pairs in Analyze'],
      ['none', '⏹️', 'None, just the overall test', '']] },
  };
  function renderGuideTableStep(body, id) {
    const table = guideCtx.table;
    if (guideStack.length === 1) {
      body.append(el('div', { class: 'guide-for', id: 'guide-for' },
        el('span', {}, `For “${table.name}”: ${guideFacts(table)}`),
        el('button', { class: 'guide-link', id: 'guide-generic', type: 'button', 'data-ui-tip': 'Answer the questions for data that are not in this table, without reading it',
          onclick: () => { guideCtx.generic = true; guideRestart(); } }, 'Answer for other data instead')));
    }
    if (id === 't:rec') { renderGuideTableRec(body, table); return; }
    const step = GUIDE_TABLE_QUESTIONS[id];
    const current = step.answer ? answersFor(table)[step.key] : guideCtx[step.key];
    const steps = guideTableSteps(table), next = steps[steps.indexOf(id) + 1];
    body.append(el('div', { class: 'guide-q' }, step.q));
    if (step.hint) body.append(el('div', { class: 'note', style: 'margin-bottom:12px' }, '💡 ' + step.hint));
    body.append(el('div', { class: 'guide-opts', id: 'guide-step', 'data-step': id }, ...step.opts.map(([v, ico, label, sub]) =>
      el('div', { class: 'guide-opt' + (current === v ? ' selected' : ''), 'data-value': v, onclick: () => {
        if (step.answer) setTableAnswer(table, step.key, v); else guideCtx[step.key] = v;
        guideGo(next);
      } }, el('span', { class: 'g-ico' }, ico), el('div', {}, el('div', { class: 'g-main' }, label), sub ? el('div', { class: 'g-sub' }, sub) : null)))));
  }
  // The recommendation with a table: every test with a word, by tier, each opening the Analyze
  // dialog on it. The guide never runs an analysis itself here.
  function renderGuideTableRec(body, table) {
    const advice = guideTableAdvice(table), tests = applicableTests(table), answers = answersFor(table);
    const fam = guideFamilyParams(table);
    const listed = tests.filter((t) => advice.tiers[t.kind]);
    const focus = advice.star || (listed[0] && listed[0].kind);
    const checkKinds = table.type === 'grouped' ? DATA_CHECK_GROUPED_KINDS : DATA_CHECK_COLUMN_KINDS;
    const d = focus && checkKinds.has(focus) ? dataCheckFindings(table, focus, fam, answers) : null;
    const refs = new Set();
    const box = el('div', { class: 'guide-recs', id: 'guide-recs' });
    if (!listed.some((t) => advice.tiers[t.kind].tier === 'recommended')) {
      // The panel's no-route sentence, read for the matched or independent parametric test.
      const k = table.type === 'column' ? table.groups().length : 0, matched = guideCtx.matched === 'matched';
      const parKind = k >= 3 ? (matched ? 'rm-anova' : 'anova') : k === 2 ? (matched ? 'paired-t' : 'unpaired-t') : null;
      const nr = parKind ? dataCheckFindings(table, parKind, fam, answers).findings.find((f) => f.id === 'no-route') : null;
      if (nr) { box.append(el('div', { class: 'data-check guide-no-route', id: 'guide-no-route' }, dataCheckLine(nr))); nr.refs.forEach((r) => refs.add(r)); }
    }
    ['recommended', 'acceptable', 'care', 'avoid', 'cannot'].forEach((tier) => {
      const inTier = listed.filter((t) => advice.tiers[t.kind].tier === tier);
      if (!inTier.length) return;
      box.append(el('section', { class: 'guide-tier', 'data-tier': tier },
        el('h4', {}, el('span', { class: 't-tier', 'data-tier': tier }, tierWord(tier))),
        ...inTier.map((t) => {
          const w = advice.tiers[t.kind];
          w.refs.forEach((r) => refs.add(r));
          return el('div', { class: 'guide-entry', 'data-kind': t.kind },
            el('div', { class: 'guide-entry-text' }, el('div', { class: 'g-main' }, t.name), el('div', { class: 'g-sub' }, w.why)),
            el('button', { class: 'btn btn-sm', type: 'button', 'data-ui-tip': 'Open in Analyze: the dialog opens on this test with your answers',
              onclick: () => guideOpenAnalyze(table, t.kind, fam) }, 'Open in Analyze'));
        })));
    });
    body.append(box);
    if (d && d.findings.length) {
      body.append(el('section', { class: 'data-check guide-findings', id: 'guide-findings', 'aria-label': 'Your data' },
        ...d.findings.map((f) => { (f.refs || []).forEach((r) => refs.add(r)); return dataCheckLine(f); })));
    }
    const g = advice.star && G.TESTS[advice.star];
    if (g) {
      const info = el('div', { class: 'guide-result', id: 'guide-star-guidance' }, el('b', {}, tests.find((t) => t.kind === advice.star).name));
      if (g.assumptions && g.assumptions.length) info.append(el('div', { style: 'margin-top:8px' }, el('b', {}, 'Assumptions: '), g.assumptions.join('; ')));
      info.append(el('div', { style: 'margin-top:6px' }, el('b', {}, 'How to read it: '), g.interpret));
      (g.refs || []).forEach((r) => refs.add(r));
      body.append(info);
    }
    const shown = [...refs].filter((id) => G.REFERENCES[id]);
    if (shown.length) body.append(el('div', { class: 'test-sources', id: 'guide-sources', style: 'margin-top:10px' }, el('b', {}, 'Sources'), referenceList(shown)));
    body.append(el('div', { style: 'margin-top:16px;display:flex;gap:9px;flex-wrap:wrap' },
      el('button', { class: 'btn', onclick: guideRestart }, '↻ Start over')));
  }
  // "Open in Analyze": the dialog on that test (picked, so the advice keeps it), with answer (d)
  // as its comparison family when the test offers that family.
  function guideOpenAnalyze(table, kind, fam) {
    hideModal('modal-guide');
    openAnalyze(table, kind);
    if (!analyzeState || analyzeState.table !== table) return;
    if (fam.family && COMPARISON_FAMILIES[kind] && COMPARISON_FAMILIES[kind].includes(fam.family)) {
      Object.assign(analyzeState.params, fam);
      renderAnalyzeOpts();
    }
  }
  function guideSourceTable(kind) {
    const type = kind === 'survival' ? 'survival' : kind === 'twoway' ? 'grouped' : ['pearson', 'spearman', 'regression'].includes(kind) ? 'xy' : 'column';
    const matches = (table) => table && table.type === type && table.hasData() &&
      (kind !== 'unpaired-t' || table.groups().length === 2) && (kind !== 'variance' || table.groups().length >= 2);
    const active = activeObj();
    const preferred = App.active && App.active.view === 'data' ? active : active && tableById(active.tableId);
    return matches(preferred) ? preferred : App.tables.find(matches);
  }
  function renderGuide() {
    const body = $('#guide-body'); body.innerHTML = '';
    const id = guideStack[guideStack.length - 1];
    $('#guide-back').hidden = guideStack.length <= 1;
    if (id.startsWith('t:')) { renderGuideTableStep(body, id); return; }
    const node = G.NODES[id];
    if (node.rec) { renderGuideRec(body, node); return; }
    body.append(el('div', { class: 'guide-q' }, node.q));
    if (node.hint) body.append(el('div', { class: 'note', style: 'margin-bottom:12px' }, '💡 ' + node.hint));
    const opts = el('div', { class: 'guide-opts' });
    node.opts.forEach((o) => opts.append(el('div', { class: 'guide-opt', onclick: () => guideGo(o.next, o.log) },
      el('span', { class: 'g-ico' }, o.ico),
      el('div', {}, el('div', { class: 'g-main' }, o.label), el('div', { class: 'g-sub' }, o.sub)))));
    body.append(opts);
    if (guideStack[guideStack.length - 1] === 'q_two_var') {
      const tbl = guideSourceTable('unpaired-t');
      if (tbl) body.append(el('button', { class: 'btn btn-sm', style: 'margin-top:14px', onclick: () => { hideModal('modal-guide'); openAnalyze(tbl, 'variance'); } }, '↕ Inspect variances on "' + tbl.name + '" (diagnostic only)'));
      body.append(varianceReferences(true));
    }
    // offer quick normality check when relevant
    if (/normal/i.test(node.q)) {
      const tbl = App.tables.find((t) => (t.type === 'column' || t.type === 'grouped') && t.hasData());
      if (tbl) body.append(el('button', { class: 'btn btn-sm', style: 'margin-top:14px', onclick: () => { hideModal('modal-guide'); runAnalysis(tbl, { kind: 'normality' }); } }, '🔔 Run a normality test on "' + tbl.name + '" now'));
    }
  }
  // The tests whose dialog has a Distribution: Lognormal choice: the guide's log-normal line points to it.
  const LOG_OPTION_STEP = {
    'unpaired-t': 'choose Distribution: Lognormal in this test’s options, which runs the t test on the logarithms.',
    anova: 'choose Distribution: Lognormal in this test’s options, which runs the ANOVA on the logarithms.',
  };
  function renderGuideRec(body, node) {
    const path = guideStack.slice(0, -1).map((id) => { const n = G.NODES[id]; return n && n.q ? n.q.replace(/\?.*/, '') : ''; }).filter(Boolean);
    const g = G.TESTS[node.guidance];
    const box = el('div', { class: 'guide-result' },
      el('h3', {}, '✓ Recommended: ' + node.title),
      // Reached through "They are log-normal" (at any earlier step): first say how (the run below
      // uses the values as they are).
      guideLogs.slice(0, guideStack.length).some(Boolean) ? el('div', { id: 'guide-log-line', style: 'margin-bottom:6px' }, el('b', {}, 'Analyse log-transformed values: '),
        LOG_OPTION_STEP[node.guidance] || 'make a table of the logarithms with Log transform (right-click the table in the sidebar, or the Data menu), and run this test on that table.') : null,
      el('div', {}, node.why));
    if (g) {
      if (g.assumptions && g.assumptions.length) box.append(el('div', { style: 'margin-top:10px' }, el('b', {}, 'Assumptions: '), g.assumptions.join('; ')));
      box.append(el('div', { style: 'margin-top:6px' }, el('b', {}, 'How to read it: '), g.interpret));
      if (g.refs && g.refs.length) box.append(el('div', { class: 'test-sources', style: 'margin-top:6px' }, el('b', {}, 'Sources'), referenceList(g.refs)));
    }
    body.append(box);
    if (node.analysis.kind === 'unpaired-t' || node.analysis.kind === 'variance') body.append(varianceReferences(node.analysis.kind === 'unpaired-t'));
    // run button if there's a matching table
    const matchType = node.analysis.kind === 'survival' ? 'survival' : node.analysis.kind === 'twoway' ? 'grouped' : ['pearson', 'spearman', 'regression'].includes(node.analysis.kind) ? 'xy' : 'column';
    const tbl = guideSourceTable(node.analysis.kind);
    const actions = el('div', { style: 'margin-top:16px;display:flex;gap:9px;flex-wrap:wrap' });
    if (tbl) actions.append(el('button', { class: 'btn btn-accent', onclick: () => { hideModal('modal-guide'); runAnalysis(tbl, guideRunSpec(node.analysis)); } }, '▶ Run on "' + tbl.name + '"'));
    else actions.append(el('div', { class: 'note' }, `Create a ${matchType === 'xy' ? 'XY' : matchType} data table, then run ${node.title}.`));
    actions.append(el('button', { class: 'btn', onclick: guideRestart }, '↻ Start over'));
    body.append(actions);
  }

  // ---------- modals ----------
  function showModal(id) { $('#' + id).hidden = false; }
  function hideModal(id) { $('#' + id).hidden = true; }

  // ---------- persistence ----------
  let _saveTimer = null;
  function saveState() { clearTimeout(_saveTimer); _saveTimer = setTimeout(persist, 400); }
  async function persist() {
    const state = snapshot(), json = JSON.stringify(state);
    if (window.desktop && App.projectSessionToken) {
      // The desktop shell answers each checkpoint with the Save icon's state (onSaveState).
      try { await window.desktop.checkpointSession(json, App.projectSessionToken); }
      catch (e) { toast('Recovery autosave failed — use Save to protect your work'); }
    } else {
      try { localStorage.setItem('statlab_state', json); } catch (e) { /* storage full or unavailable */ }
      if (!_shellSaveState) renderSaveState(unsavedHere(state));
    }
  }
  function stageRecoveryCheckpoint(json, checkpointId, baseCheckpointId) {
    try {
      const state = JSON.parse(json);
      state._desktopRecovery = { checkpointId, baseCheckpointId };
      localStorage.setItem('statlab_state', JSON.stringify(state));
      return true;
    } catch (e) { return false; } // Native recovery can still succeed if browser storage is full.
  }
  const hasStyleLog = (g) => Array.isArray(g.styleLog) && g.styleLog.length > 0;
  // One table as the project file stores it (live arrays: clone before changing). The
  // outlier-removal record is written only for tables made by Remove outlier, and the
  // combined-from record only for tables made by Combine data. The two “Your data” answers (design,
  // project version 26) only for a table with an answer other than the defaults.
  function tableRecord(t) {
    return { id: t.id, type: t.type, name: t.name, notes: t.notes, columns: t.columns, rows: t.rows, groupNames: t.groupNames, nsub: t.nsub, rowTitles: t.rowTitles,
      sampleIds: t.sampleIds.some((v) => v != null && v !== '') ? t.sampleIdList() : undefined, outlierRemoval: t.outlierRemoval, combinedFrom: t.combinedFrom, design: t.design, logOf: t.logOf };
  }
  function snapshot() {
    return {
      v: ProjectMigrations.CURRENT, counter: App.counter,
      tables: App.tables.map(tableRecord),
      // cols (the columns an analysis is about, by column id) is written only for results that have the record.
      results: App.results.map((r) => Object.assign({ id: r.id, name: r.name, tableId: r.tableId, kind: r.kind, spec: r.spec, graphId: r.graphId }, r.cols ? { cols: r.cols } : {})),
      // styleLog (a record of style changes some projects carry) is kept for graphs that have one.
      // alsoResultIds (the tests shown with a graph's own analysis) is written only for graphs that have some.
      graphs: App.graphs.map((g) => Object.assign({ id: g.id, name: g.name, tableId: g.tableId, resultId: g.resultId, spec: g.spec }, alsoShown(g) ? { alsoResultIds: alsoShown(g) } : {}, hasStyleLog(g) ? { styleLog: g.styleLog } : {})),
      // only written once a figure exists, so projects without figures save exactly as before
      figures: App.figures.length ? App.figures : undefined,
      // records of attached files (the files themselves live in the file store)
      assets: App.assets.length ? App.assets : undefined,
      active: App.active,
      // group and plans are written only when used: 'figure' is the default grouping, and a plan
      // whose table or figure is gone is not saved.
      navigator: Object.assign({ collapsed: Array.from(App.navCollapsed) }, App.navGroup === 'table' ? { group: 'table' } : {}, savedNavPlans()),
    };
  }
  function savedNavPlans() {
    const plans = NavFigures.cleanPlans(App.navPlans, App.tables.map((t) => t.id), App.figures.map((f) => f.id));
    return Object.keys(plans).length ? { plans } : {};
  }
  function restoreSnapshot(s) {
    // Older projects are upgraded; a newer one loads what this version understands (the
    // desktop app then opens it as an unsaved copy, see electron/main.js).
    const migrated = ProjectMigrations.migrate(s);
    s = migrated.project;
    if (!s || !Array.isArray(s.tables) || (s.results != null && !Array.isArray(s.results)) || (s.graphs != null && !Array.isArray(s.graphs)) ||
      (s.figures != null && !Array.isArray(s.figures)) || (s.assets != null && !Array.isArray(s.assets))) {
      throw new Error('Invalid project structure');
    }
    // Recomputing results needs the candidate tables/graphs in App. Roll back
    // both state and rendering if any part of loading fails, so a rejected file
    // cannot leave its data attached to the previous project's save destination.
    const previous = {
      counter: App.counter, tables: App.tables, results: App.results, graphs: App.graphs, figures: App.figures, assets: App.assets,
      active: App.active, navCollapsed: App.navCollapsed, navGroup: App.navGroup, navPlans: App.navPlans, navFilter: App.navFilter,
    };
    try { restoreSnapshotData(s); renderNavigator(); renderContent(); }
    catch (e) {
      Object.assign(App, previous);
      renderNavigator(); renderContent();
      throw e;
    }
    // Nothing belonging to the previous workspace is cleared until the candidate
    // state AND Analysis rendering have succeeded. Rejected loads retain undo.
    clearTimeout(_saveTimer);
    // A project last saved before tables were sorted by figure opens sorted; say so once (it is saved at the new version next).
    if (migrated.from < 11 && App.figures.length && App.tables.length) toast('Data tables are now sorted by figure. Choose By table for a single list.', 8000);
  }
  // A result's saved record of its columns, checked: ids only, in the shapes bindColumns writes. null without one.
  function savedCols(cols) {
    if (!cols || typeof cols !== 'object' || Array.isArray(cols)) return null;
    const id = (v) => typeof v === 'string' && v !== '', pair = (v) => Array.isArray(v) && v.length === 2 && v.every(id), out = {};
    if (pair(cols.pair)) out.pair = cols.pair.slice();
    if (id(cols.control)) out.control = cols.control;
    if (Array.isArray(cols.pairs) && cols.pairs.length && cols.pairs.every(pair)) out.pairs = cols.pairs.map((pr) => pr.slice());
    return Object.keys(out).length ? out : null;
  }
  function restoreSnapshotData(s) {
    App.counter = s.counter || 1;
    App.navPicked.clear();
    App.tables = (s.tables || []).map(D.fromJSON);
    // Colours, symbols and sizes are checked here, before anything is drawn (Charts.cleanStoredSpec).
    App.graphs = (s.graphs || []).map((g) => Object.assign({ id: g.id, name: g.name, tableId: g.tableId, resultId: g.resultId, spec: Charts.cleanStoredSpec(g.spec) }, alsoShown(g) ? { alsoResultIds: alsoShown(g) } : {}, hasStyleLog(g) ? { styleLog: g.styleLog } : {}));
    // Figure and image records are carried as they were saved (js/nav-figures.js): tables are filed under
    // figures and nothing else in them changes. An image record that could not name a stored file is dropped.
    App.figures = immutable(NavFigures.number(structuredClone((s.figures || []).filter((f) => f && typeof f === 'object' && !Array.isArray(f) && f.id != null))));
    App.assets = immutable(structuredClone((s.assets || []).filter((a) => a && /^[0-9a-f]{64}$/.test(a.id) && ['png', 'jpeg', 'tiff', 'svg', 'pdf'].includes(a.format))));
    App.results = (s.results || []).map((r) => Object.assign({ id: r.id, name: r.name, tableId: r.tableId, kind: r.kind, spec: r.spec, html: null, graphId: r.graphId }, savedCols(r.cols) ? { cols: savedCols(r.cols) } : {}));
    // A log table takes its original's current values. One whose original is missing (a damaged
    // file) keeps the values it was saved with, as an ordinary table.
    App.tables.forEach((t) => {
      if (!t.logOf) return;
      const src = logParent(t);
      if (!src || src === t || src.logOf) { delete t.logOf; return; }
      shareColumnIds(src); LT.apply(src, t); t._logSourceName = src.name;
    });
    // A result saved before columns were recorded takes the columns its places mean now: it
    // computes what it did, and from here on follows those columns.
    App.tables.forEach((table) => { App.results.forEach((r) => { if (r.tableId === table.id) bindColumns(table, r); }); syncColumnPlaces(table); });
    const outcomes = new Map();
    App.results.forEach((result) => {
      const r = result, table = tableById(r.tableId);
      let outcome;
      try {
        if (table && r.spec) { outcome = compute(table, r.spec); result.html = outcome.html; result.comparisons = outcome.comparisons || null; }
        else { result.html = el('div', { class: 'note' }, '(source table missing)'); outcome = { error: 'The source table or analysis specification is missing.' }; }
      } catch (e) {
        result.html = el('div', { class: 'note' }, 'Could not recompute this result: ' + e.message);
        outcome = { error: 'Linked analysis unavailable: ' + e.message };
      }
      outcomes.set(result, outcome);
    });
    // Graphs are drawn as they were saved. One whose analysis cannot be computed is marked
    // unavailable, and one saved unavailable is rebuilt when its analyses can be computed again.
    App.graphs.forEach((graph) => {
      const results = shownResults(graph);
      if (!results.length) return;
      const fresh = statisticsSpec(results, results.map((r) => outcomes.get(r)));
      if (fresh.error) unavailableGraph(graph, fresh.error);
      else if (fresh.spec && graph.spec.unavailable) mergeLinkedGraphSpec(graph, fresh.spec);
    });
    const ids = App.tables.concat(App.results, App.graphs, App.figures).map((x) => x.id);
    App.active = s.active && ids.includes(s.active.id) ? s.active : (App.tables[0] ? { view: 'data', id: App.tables[0].id } : null);
    const navKeys = new Set(navDisclosureKeys());
    const collapsed = s.navigator && Array.isArray(s.navigator.collapsed) ? s.navigator.collapsed : [];
    App.navCollapsed = new Set(collapsed.filter((key) => navKeys.has(key)));
    // Projects saved before the figure folders have no grouping or plans: they open By figure,
    // sorted by what their figures already show.
    App.navGroup = s.navigator && s.navigator.group === 'table' ? 'table' : 'figure';
    App.navPlans = NavFigures.cleanPlans(s.navigator && s.navigator.plans, App.tables.map((t) => t.id), App.figures.map((f) => f.id));
    App.navFilter = '';
  }
  // Read the autosaved session WITHOUT loading it, so startup can offer a choice.
  function peekSavedState() {
    let raw; try { raw = localStorage.getItem('statlab_state'); } catch (e) { return null; }
    if (!raw) return null;
    try {
      const s = JSON.parse(raw);
      if (!s || !Array.isArray(s.tables) || (s.results != null && !Array.isArray(s.results)) || (s.graphs != null && !Array.isArray(s.graphs)) ||
        (s.figures != null && !Array.isArray(s.figures)) || (s.assets != null && !Array.isArray(s.assets))) return null;
      const metadata = s._desktopRecovery;
      const checkpoint = metadata && typeof metadata.checkpointId === 'string' &&
        (metadata.baseCheckpointId === null || typeof metadata.baseCheckpointId === 'string') ? metadata : null;
      // An empty but stamped backup may be newer because the user deleted the
      // last table. It must still supersede an older, nonempty native record.
      if (!s.tables.length && !(s.results || []).length && !(s.graphs || []).length && !(s.figures || []).length && !(s.assets || []).length && !checkpoint) return null;
      return {
        state: s, tables: s.tables.length, results: (s.results || []).length, graphs: (s.graphs || []).length,
        figures: (s.figures || []).length, assets: (s.assets || []).length,
        checkpoint,
      };
    } catch (e) { return null; }
  }
  // Startup prompt: restore the previous autosaved session, or begin with a clean workspace.
  // "Start fresh" leaves the autosave untouched — it is overwritten only once new work is saved —
  // so choosing it can never destroy the previous session by accident.
  function showRestorePrompt(info) {
    const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
    const parts = [plural(info.tables, 'data table')];
    if (info.graphs) parts.push(plural(info.graphs, 'graph'));
    if (info.results) parts.push(plural(info.results, 'result'));
    if (info.figures) parts.push(plural(info.figures, 'figure'));
    if (info.assets) parts.push(plural(info.assets, 'attached file'));
    const summary = parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0];
    $('#restore-summary').textContent = 'Your last session' + (info.projectName ? ' in ' + info.projectName : '') + ' has ' + summary + '.';
    if (info.detachedFallback) $('#restore-summary').textContent += ' A newer local backup is available, but its file link could not be confirmed. Restore it, then use Save As.';
    const modal = $('#modal-restore');
    const choose = (action) => async () => {
      $('#restore-yes').disabled = $('#restore-fresh').disabled = true;
      try { await action(); }
      catch (e) { toast('Could not restore the session. Your recovery data is still saved.'); }
      finally { $('#restore-yes').disabled = $('#restore-fresh').disabled = false; }
    };
    $('#restore-yes').onclick = choose(async () => {
      if (window.desktop) {
        const result = info.recoveryId ? await window.desktop.restoreSession(info.recoveryId)
          : { restored: await window.desktop.replaceProject(JSON.stringify(info.state)) };
        if (!result.restored) throw new Error('Restore failed');
        if (result.missing) toast('Original project file not found. Your work is restored — use Save As.');
        else if (info.detachedFallback) toast('Newer local backup restored — use Save As to choose its destination');
      } else { restoreSnapshot(info.state); setProjectFile(null, null); }
      modal.hidden = true;
    });
    $('#restore-fresh').onclick = choose(async () => {
      if (window.desktop) await window.desktop.startFresh();
      else setProjectFile(null, null);
      modal.hidden = true;
      toast('Started fresh — your previous session is still saved');
    });
    modal.hidden = false;
  }
  // Reflect the current project file name in the toolbar and window title.
  function renderProjectFile() {
    const elp = $('#project-file'); if (!elp) return;
    const name = App.projectFileName;
    elp.textContent = name || 'Unsaved project';
    elp.title = name ? 'Current project file: ' + name : 'This project has not been saved to a file yet';
    elp.classList.toggle('is-saved', !!name);
    elp.classList.toggle('is-unsaved', !name);
    document.title = (name ? name + ' — ' : '') + 'MinaStat — Scientific Statistics & Figures';
  }
  // The Save icon: grey when there is nothing to save, a dot when there is (css/compact-controls.css).
  // The desktop shell decides (electron/main.js reportSaveState) and sends { unsaved }; the browser
  // build applies the same rule here. Selection, sidebar state and the id counter are not changes.
  let _savedContent = null; // browser build: the work as last opened or saved there, or null
  let _shellSaveState = false; // a desktop message has arrived; it wins over the page's own rule
  function saveContent(state) {
    const { v, counter, active, navigator, _desktopRecovery, ...content } = state;
    const empty = ['tables', 'results', 'graphs', 'figures', 'assets'].every((key) => !Array.isArray(content[key]) || !content[key].length);
    return { text: JSON.stringify(content), empty };
  }
  function unsavedHere(state) {
    const current = saveContent(state || snapshot());
    return _savedContent != null ? current.text !== _savedContent : !current.empty;
  }
  function noteSavedHere() { _savedContent = saveContent(snapshot()).text; renderSaveState(false); }
  function renderSaveState(unsaved) {
    const button = $('#btn-save'); if (!button) return;
    const label = unsaved ? 'Save project: unsaved changes' : 'Save project: no unsaved changes';
    button.classList.toggle('has-unsaved', !!unsaved);
    button.classList.toggle('is-saved', !unsaved);
    button.setAttribute('aria-label', label);
    button.dataset.uiTip = label;
  }
  function setProjectFile(name, handle) {
    App.projectFileName = name || null;
    if (handle !== undefined) App.projectFileHandle = handle;
    renderProjectFile();
    // Browser build: every open and Save As names the file; restore and start fresh clear it.
    if (!window.desktop) {
      if (name) noteSavedHere();
      else { _savedContent = null; renderSaveState(unsavedHere()); }
    }
  }

  const PROJECT_JSON = () => JSON.stringify(snapshot(), null, 2);
  const FS_TYPES = [{ description: 'MinaStat Project', accept: { 'application/json': ['.json'] } }];
  async function writeToHandle(handle, text) {
    const w = await handle.createWritable();
    await w.write(text); await w.close();
  }

  // Save: in the desktop app defer to the native handler (writes to the open
  // file, prompting only when there isn't one). In the browser, overwrite the
  // open file via its handle, falling back to Save As when there is none.
  async function saveProject() {
    if (window.desktop) return window.desktop.saveProject();
    if (App.projectFileHandle && window.showSaveFilePicker) {
      try { await writeToHandle(App.projectFileHandle, PROJECT_JSON()); noteSavedHere(); toast('Saved ' + App.projectFileName); return; }
      catch (e) { /* handle went stale — fall through to Save As */ }
    }
    return saveProjectAs();
  }

  // Save As: always choose a new destination.
  async function saveProjectAs() {
    if (window.desktop) return window.desktop.saveProjectAs();
    const text = PROJECT_JSON();
    if (window.showSaveFilePicker) {
      let handle;
      try { handle = await window.showSaveFilePicker({ suggestedName: App.projectFileName || 'project.statlab.json', types: FS_TYPES }); }
      catch (e) { return; } // user dismissed the picker
      try { await writeToHandle(handle, text); setProjectFile(handle.name, handle); toast('Saved ' + handle.name); }
      catch (e) { toast('Save failed'); }
    } else {
      // Older browsers without the File System Access API: download a copy.
      const name = App.projectFileName || 'minastat_project.json';
      download(name, text, 'application/json'); setProjectFile(name, null); toast('Project file saved');
    }
  }

  async function openProjectFile() {
    if (window.desktop) return window.desktop.openProject();
    if (window.showOpenFilePicker) {
      let handle;
      try { [handle] = await window.showOpenFilePicker({ types: FS_TYPES, multiple: false }); }
      catch (e) { return; } // user dismissed the picker
      try {
        const text = await (await handle.getFile()).text();
        restoreSnapshot(JSON.parse(text)); saveState();
        setProjectFile(handle.name, handle); toast('Opened ' + handle.name);
      } catch (err) { toast('Invalid project file'); }
      return;
    }
    // Fallback: <input type=file> (no writable handle, so later Save acts as Save As).
    const inp = el('input', { type: 'file', accept: '.json,application/json' });
    inp.addEventListener('change', (e) => {
      const f = e.target.files[0]; if (!f) return;
      const fr = new FileReader();
      fr.onload = () => { try { restoreSnapshot(JSON.parse(fr.result)); saveState(); setProjectFile(f.name, null); toast('Project opened'); } catch (err) { toast('Invalid project file'); } };
      fr.readAsText(f);
    });
    inp.click();
  }

  // ---------- deletion ----------
  // How many results/graphs were derived from a given table (they store its id).
  function relatedCounts(tableId) {
    return {
      results: App.results.filter((r) => r.tableId === tableId).length,
      graphs: App.graphs.filter((g) => g.tableId === tableId).length,
    };
  }
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  // After removing whatever the user was viewing, fall back to another item so
  // the content pane is never left pointing at something that no longer exists.
  function afterDelete() {
    if (!App.active || !activeObj()) {
      App.active = App.tables[0] ? { view: 'data', id: App.tables[0].id }
        : App.results[0] ? { view: 'result', id: App.results[0].id }
          : App.graphs[0] ? { view: 'graph', id: App.graphs[0].id }
            : null;
    }
    renderNavigator(); renderContent(); saveState();
  }
  // Delete a data table together with every result and graph derived from it.
  function deleteTable(id, opts) {
    const t = tableById(id); if (!t) return;
    const c = relatedCounts(id), logs = LT.childrenOf(App.tables, id);
    const its = (n) => { const k = relatedCounts(n), parts = []; if (k.results) parts.push(plural(k.results, 'result')); if (k.graphs) parts.push(plural(k.graphs, 'graph')); return parts; };
    if (!(opts && opts.skipConfirm)) {
      const extra = its(id);
      const tail = extra.length ? ' and its ' + extra.join(' and ') : '';
      // Its log tables go with it (they follow it), named with what they hold.
      const logTail = logs.length ? ', and the log table' + (logs.length > 1 ? 's' : '') + ' made from it: ' +
        logs.map((k) => '"' + k.name + '"' + (its(k.id).length ? ' with its ' + its(k.id).join(' and ') : '')).join(', ') : '';
      if (!confirm('Delete data table "' + t.name + '"' + tail + logTail + '? This cannot be undone.')) return;
    }
    const gone = new Set([id].concat(logs.map((k) => k.id)));
    App.tables = App.tables.filter((x) => !gone.has(x.id));
    App.results = App.results.filter((r) => !gone.has(r.tableId));
    App.graphs = App.graphs.filter((g) => !gone.has(g.tableId));
    gone.forEach((g) => { ['data:', 'result:', 'graph:'].forEach((prefix) => App.navCollapsed.delete(prefix + g)); delete App.navPlans[g]; App.navPicked.delete(g); });
    syncCombinePicks();
    afterDelete();
    toast('Deleted "' + t.name + '"' + (logs.length ? ', its log table' + (logs.length > 1 ? 's' : '') : '') + (c.results + c.graphs ? ' and related analyses/graphs' : ''));
  }
  function deleteResult(id) {
    const r = App.results.find((x) => x.id === id); if (!r) return;
    // A graph that shows it with other tests goes on showing those: it is redrawn without this one.
    // (A graph that shows only this analysis keeps its drawing until its data next change, as before.)
    const shared = App.graphs.filter((g) => shownResults(g).length > 1 && shownResults(g).includes(r)).map((g) => ({ g, rest: shownResults(g).filter((x) => x !== r) }));
    App.results = App.results.filter((x) => x.id !== id);
    const table = tableById(r.tableId);
    shared.forEach(({ g, rest }) => {
      linkStatistics(g, rest);
      if (!table) return;
      const built = statisticsSpec(rest, rest.map((x) => { try { return compute(table, x.spec); } catch (err) { return { error: 'Linked analysis unavailable: ' + err.message }; } }));
      if (built.error) unavailableGraph(g, built.error); else if (built.spec) mergeLinkedGraphSpec(g, built.spec);
    });
    afterDelete(); toast('Deleted result');
  }
  function deleteGraph(id) {
    const g = App.graphs.find((x) => x.id === id); if (!g) return;
    App.graphs = App.graphs.filter((x) => x.id !== id);
    // A result linking to this graph adopts a remaining duplicate, or drops the dangling link.
    App.results.forEach((r) => {
      if (r.graphId !== id) return;
      const next = linkedGraphsFor(r)[0];
      if (next) r.graphId = next.id; else delete r.graphId;
    });
    afterDelete(); toast('Deleted graph');
  }
  // An independent copy to tinker with: its own styling, still linked to the same
  // table (and analysis), so data edits keep both up to date.
  function duplicateGraph(id) {
    const g = App.graphs.find((x) => x.id === id); if (!g) return;
    const result = resultForGraph(g);
    const copy = { id: freshId('gr_'), name: copyName(g.name, namesOf(App.graphs, g.tableId)), tableId: g.tableId, resultId: result ? result.id : g.resultId, spec: structuredClone(g.spec) };
    // A style change log some projects carry is copied with the graph it describes.
    if (hasStyleLog(g)) copy.styleLog = structuredClone(g.styleLog);
    if (copy.resultId === undefined) delete copy.resultId;
    if (alsoShown(g)) copy.alsoResultIds = alsoShown(g); // the tests shown with it are shown on the copy too
    App.graphs.splice(App.graphs.indexOf(g) + 1, 0, copy); // list it right below the original
    setActive('graph', copy.id);
    saveState();
    toast('Made a separate copy — changes here won’t affect “' + g.name + '”');
  }

  // ---------- Statistics ▸ : the analyses a graph shows ----------
  // A graph shows the statistics of an analysis of its table (graph.resultId; an analysis's
  // first graph is also its result.graphId), of several tests of one pair of columns each
  // (graph.alsoResultIds holds those after the first), or of none. Changing them keeps the
  // graph: its id, and its look (mergeLinkedGraphSpec). Only what the
  // analyses supply changes (brackets, P values, the fitted line), so a graph styled once need
  // not be styled again for every analysis run on its table.
  //
  // The analyses of the graph's table that draw a graph, in the order they were run:
  // [{ id, name, why, pair }], `why` saying why one cannot be shown now and `pair` the two
  // columns of a test that can share the graph (testedPairOf). Analyses that never draw a graph
  // (normality, outlier and variance tests) are left out. null without a table.
  function statisticsChoices(graph) {
    const table = tableById(graph.tableId);
    if (!table) return null;
    return App.results.filter((r) => r.tableId === table.id && r.spec).map((r) => {
      let computed = null, why = null;
      try { computed = compute(table, r.spec); } catch (err) { why = err.message; }
      if (computed && computed.error) why = computed.error;
      return why || (computed && computed.graphSpec) ? { id: r.id, name: r.name, why, pair: why ? null : testedPairOf(r, computed) } : null;
    }).filter(Boolean);
  }
  // What a graph shows once `result` is chosen. Tests of two columns are kept together, one for
  // each pair of columns: the chosen test joins those of other pairs and takes the place of one
  // of its own pair. Any other analysis stands alone. `pairOf(result)` is its pair or null.
  function statisticsWith(shown, result, pairOf) {
    if (shown.includes(result)) return shown;
    const pair = pairOf(result);
    if (!pair || !shown.every((r) => pairOf(r))) return [result];
    return shown.filter((r) => pairOf(r).join() !== pair.join()).concat([result]);
  }
  // The same for a choice in the menu, where choosing what is shown takes it off.
  function statisticsToggled(shown, result, pairOf) { return shown.includes(result) ? shown.filter((r) => r !== result) : statisticsWith(shown, result, pairOf); }
  // The links between the graph and the analyses it now shows, first the one it belongs to.
  function linkStatistics(graph, results) {
    const first = results[0] || null, rest = results.slice(1).map((r) => r.id);
    if (first) graph.resultId = first.id; else delete graph.resultId;
    if (rest.length) graph.alsoResultIds = rest; else delete graph.alsoResultIds;
    // An analysis this graph no longer belongs to keeps any other graph of its own; the one it
    // belongs to now takes it as its graph when it has none left.
    App.results.forEach((r) => {
      if (r === first || r.graphId !== graph.id) return;
      const other = App.graphs.find((g) => g.id !== graph.id && g.resultId === r.id);
      if (other) r.graphId = other.id; else delete r.graphId;
    });
    if (first && !App.graphs.some((g) => g.id === first.graphId)) first.graphId = graph.id;
  }
  // `retyped`: the chart type had to change (the analysis cannot be drawn as the type the graph had).
  function statisticsMessage(graph, results, retyped) {
    return '“' + graph.name + '” now shows ' + (results.length > 1 ? results.length + ' separate tests' : results.length ? 'the statistics of “' + results[0].name + '”' : 'no statistics') +
      (retyped ? '. Its chart type changed with them; the rest of its look is unchanged.' : '. Its look is unchanged.');
  }
  // `results`: the analyses to show, in order; none for the plain graph of the table. False
  // when nothing changed (also when they cannot be drawn: a message says why).
  function setGraphStatistics(graphId, results, options = {}) {
    const graph = App.graphs.find((g) => g.id === graphId), table = graph && tableById(graph.tableId);
    if (!table) { toast(graph ? 'This graph’s data table is no longer in the project' : 'This graph is no longer in the project'); return false; }
    results = results.filter((r, k) => App.results.includes(r) && r.tableId === table.id && results.indexOf(r) === k);
    const was = shownResults(graph);
    if (was.length === results.length && was.every((r, k) => r === results[k])) return false;
    let fresh = null, problem = null;
    try {
      if (!results.length) fresh = makeQuickGraphSpec(table);
      else {
        const built = statisticsSpec(results, results.map((r) => { try { return compute(table, r.spec); } catch (err) { return { error: err.message }; } }));
        if (built.error) throw new Error(built.error);
        fresh = built.spec;
      }
      if (!fresh) throw new Error('This analysis draws no graph.');
    } catch (err) { problem = err.message; }
    // Nothing is added that cannot be drawn. Taking a test off always works, also while a test
    // that stays cannot be computed (its columns were deleted): the graph then stays unavailable
    // for that reason, and that test can be taken off next.
    const takenOff = results.length > 0 && results.every((r) => was.includes(r));
    if (problem && !takenOff) {
      toast('Could not show ' + (results.length > 1 ? 'these tests together' : results.length ? '“' + results[0].name + '”' : 'the graph without statistics') + ': ' + problem, 6000);
      return false;
    }
    const typeBefore = graph.spec.chartType, hadPairs = Array.isArray((graph.spec.opts || {}).colA);
    linkStatistics(graph, results);
    if (problem) unavailableGraph(graph, problem);
    else {
      mergeLinkedGraphSpec(graph, fresh);
      // A before–after analysis new to the graph is drawn before–after: as bars it would show nothing of the analysis.
      if (fresh.chartType === 'paired' && !hadPairs) graph.spec.chartType = 'paired';
    }
    if (sigPick && sigPick.graphId === graph.id) sigPick = null; // a picked bracket belonged to what was shown before
    renderNavigator(); saveState();
    // The open Analysis view shows this graph, or a result's View graph button.
    if (App.active && ((App.active.view === 'graph' && App.active.id === graph.id) || App.active.view === 'result')) renderContent();
    if (problem) toast('Taken off “' + graph.name + '”. The graph still cannot be drawn: ' + problem, 7000);
    else toast(options.message ? options.message(results) : statisticsMessage(graph, results, graph.spec.chartType !== typeBefore), options.message ? 7000 : undefined);
    return true;
  }
  // The Statistics item of a graph's right-click menu (the graph in Analysis and its sidebar row).
  // Its submenu is built when it opens: every choice is computed then.
  // Tests of two columns are ticked on and off with the submenu staying open, so several can be
  // chosen in one go; None and an analysis that stands alone close it.
  function statisticsMenuItem(graphId) {
    const graph = App.graphs.find((g) => g.id === graphId);
    const why = !graph ? 'This graph is no longer in the project.' : !tableById(graph.tableId) ? 'This graph’s data table is no longer in the project.' : null;
    if (why) return { label: 'Statistics', disabled: true, title: why };
    return { label: 'Statistics', title: 'Choose which analyses of this graph’s data it shows. The graph keeps its look.', items: () => {
      const shown = shownResults(graph), choices = statisticsChoices(graph) || [];
      const pairOf = (r) => (choices.find((c) => c.id === r.id) || {}).pair || null;
      const items = [{ label: (shown.length ? '' : '✓ ') + 'None', checked: !shown.length, title: 'Show the table’s plain graph, without the statistics of an analysis', onClick: () => setGraphStatistics(graph.id, []) }];
      if (choices.length) items.push({ sep: true });
      choices.forEach((c) => {
        const result = App.results.find((r) => r.id === c.id), on = shown.includes(result), next = statisticsToggled(shown, result, pairOf);
        const replaced = shown.filter((r) => !next.includes(r));
        items.push({ label: (on ? '✓ ' : '') + c.name, checked: on, disabled: !!c.why && !on, stay: !!c.pair || (on && shown.length > 1),
          title: on ? (c.why ? 'Cannot be computed now: ' + c.why + ' ' : 'Shown on this graph. ') + 'Choose it again to take it off.'
            : c.why ? 'Cannot be shown now: ' + c.why
              : !shown.length ? 'Show the statistics of this analysis on the graph'
                : !replaced.length ? 'Add this test to the graph, beside ' + (shown.length > 1 ? 'the tests' : 'the test') + ' it shows'
                  : next.length > 1 ? 'Show this test in place of “' + replaced[0].name + '”, which tests the same two columns'
                    : 'Show this analysis in place of what the graph shows now',
          onClick: () => setGraphStatistics(graph.id, statisticsToggled(shownResults(graph), result, pairOf)) });
      });
      if (!choices.length) items.push({ sep: true }, { label: 'No analysis of this table draws a graph yet', disabled: true, title: 'Run one with ∑ Analyze in Analysis; it is then listed here.' });
      else if (choices.filter((c) => c.pair).length > 1) items.push({ sep: true }, { hint: true, label: 'Tests of two columns can be ticked together.' });
      return items;
    } };
  }

  // Rename the navigator label without changing ids, data, or figure titles.
  // Use an in-app form: window.prompt is not supported by Electron.
  // `apply` stores the new name instead (a figure folder is renamed through renameFigure, so its name stops being automatic).
  function renameNavItem(item, view, apply) {
    const input = $('#rename-name');
    $('#rename-title').textContent = 'Rename ' + ({ data: 'table', result: 'result', graph: 'graph', figure: 'figure' }[view]);
    input.value = item.name;
    input.setCustomValidity('');
    input.oninput = () => input.setCustomValidity('');
    $('#rename-form').onsubmit = (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) { input.setCustomValidity('Enter a name.'); input.reportValidity(); return; }
      hideModal('modal-rename');
      if (name === item.name) return;
      if (apply) { apply(name); return; }
      item.name = name;
      if (view === 'data') LT.childrenOf(App.tables, item.id).forEach((k) => followLogName(item, k));
      renderNavigator(); renderContent(); saveState();
    };
    showModal('modal-rename');
    input.focus(); input.select();
  }

  // ---------- lightweight context menu (right-click on navigator items) ----------
  // An item with `items` (a list, or a function returning one when the submenu opens) has a
  // submenu beside it: pointing at the item opens it, as do a click, Enter, Space and →; ← and
  // Escape in the submenu return to the item. The submenu sits inside the menu's element, so
  // whatever removes the menu removes it too. In a submenu, an item with `stay` leaves the menu
  // open when chosen and the submenu is listed again (ticks that can be set one after another),
  // and an item with `hint` is a line of explanation, not a command.
  function showContextMenu(x, y, items) {
    const existing = $('#ctx-menu'); if (existing) existing.remove();
    const menu = el('div', { id: 'ctx-menu', class: 'ctx-menu', role: 'menu' });
    let sub = null; // the open submenu: { box, row }
    const closeSub = (focusRow) => {
      if (!sub) return;
      sub.box.remove(); sub.row.classList.remove('open'); sub.row.setAttribute('aria-expanded', 'false');
      if (focusRow) sub.row.focus();
      sub = null;
    };
    const openSub = (row, list, focusFirst) => {
      if (!sub || sub.row !== row) {
        closeSub();
        const box = el('div', { class: 'ctx-menu ctx-sub', role: 'menu', 'aria-label': row.textContent });
        fill(box, typeof list === 'function' ? list() : list, row);
        menu.append(box);
        // beside the item, on its other side when the window has no room there; kept inside the window
        const r = row.getBoundingClientRect(), b = box.getBoundingClientRect();
        box.style.left = Math.max(4, r.right - 3 + b.width <= window.innerWidth - 8 ? r.right - 3 : r.left + 3 - b.width) + 'px';
        box.style.top = Math.max(4, Math.min(r.top - 5, window.innerHeight - b.height - 8)) + 'px';
        row.classList.add('open'); row.setAttribute('aria-expanded', 'true');
        sub = { box, row, list };
      }
      if (focusFirst) { const first = sub.box.querySelector('.ctx-item[tabindex="0"]'); if (first) first.focus(); }
    };
    function fill(box, list, parentRow) {
      list.forEach((it) => {
        if (it.sep) { box.append(el('div', { class: 'ctx-sep' })); return; }
        if (it.hint) { box.append(el('div', { class: 'ctx-hint' }, it.label)); return; }
        const nested = !parentRow && !it.disabled && (typeof it.items === 'function' || (Array.isArray(it.items) && it.items.length > 0));
        const activate = () => {
          if (it.disabled) return;
          if (nested) { openSub(row, it.items, true); return; }
          if (!(it.stay && parentRow && sub)) { menu.remove(); it.onClick(); return; }
          // Stay open: the submenu is listed again in place, with the same item in focus.
          const at = Array.from(box.children).indexOf(row);
          it.onClick();
          box.replaceChildren();
          fill(box, typeof sub.list === 'function' ? sub.list() : sub.list, parentRow);
          const again = box.children[at];
          if (again && again.getAttribute('tabindex') === '0') again.focus();
        };
        const row = el('div', { class: 'ctx-item' + (it.danger ? ' danger' : '') + (nested ? ' ctx-parent' : ''), role: 'menuitem', tabindex: it.disabled ? -1 : 0,
          'aria-disabled': String(!!it.disabled), 'aria-haspopup': nested ? 'menu' : null, 'aria-expanded': nested ? 'false' : null, title: it.title,
          style: it.disabled ? 'opacity:0.5;cursor:not-allowed' : null, onclick: activate,
          onkeydown: (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); }
            else if (nested && e.key === 'ArrowRight') { e.preventDefault(); openSub(row, it.items, true); }
            else if (parentRow && (e.key === 'ArrowLeft' || e.key === 'Escape')) { e.preventDefault(); closeSub(true); }
            else if (e.key === 'Escape') menu.remove();
          } }, it.label);
        // Pointing at another item of the menu closes the submenu; pointing into the submenu keeps it.
        if (!parentRow) row.addEventListener('mouseenter', () => { if (nested) openSub(row, it.items, false); else closeSub(); });
        box.append(row);
      });
    }
    fill(menu, items, null);
    document.body.append(menu);
    // keep the menu inside the viewport
    const r = menu.getBoundingClientRect();
    menu.style.left = Math.max(4, Math.min(x, window.innerWidth - r.width - 8)) + 'px';
    menu.style.top = Math.max(4, Math.min(y, window.innerHeight - r.height - 8)) + 'px';
    setTimeout(() => document.addEventListener('mousedown', function h(ev) {
      if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener('mousedown', h); }
    }), 0);
  }
  function planMenu(table, x, y) {
    const entry = navModel().byTable.get(table.id), now = entry && entry.planned ? entry.planned.figureId : null;
    showContextMenu(x, y, App.figures.map((f) => ({ label: (f.id === now ? '✓ ' : '') + f.name, onClick: () => planTable(table.id, f.id) }))
      .concat([{ label: (now == null ? '✓ ' : '') + 'No figure', onClick: () => planTable(table.id, null) }, { sep: true },
        { label: '＋ New figure', onClick: () => planTable(table.id, addNavFigure().id) }]));
  }
  function navContextMenu(e, item, view) {
    e.preventDefault();
    const items = [
      { label: 'Open', onClick: () => setActive(view, item.id) },
      { label: '✎ Rename…', onClick: () => renameNavItem(item, view) },
      { sep: true },
    ];
    if (view === 'data') {
      const entry = navModel().byTable.get(item.id), placed = entry ? entry.placed : [];
      items.splice(2, 0, { label: '▤ File under figure…', disabled: placed.length > 0,
        title: placed.length ? 'Belongs to ' + placed.map((p) => p.name).join(' and ') + ' as saved in this project and cannot be moved here.' : 'File this table under a figure folder',
        onClick: () => planMenu(item, e.clientX, e.clientY) });
      // Combine data: the picked tables when this is one of them, otherwise this table and others chosen in the dialog.
      if (!App.navPicked.has(item.id)) clearNavPicks();
      const picks = App.navPicked.size > 1 ? App.tables.filter((t) => App.navPicked.has(t.id)).map((t) => t.id) : [item.id], refusal = CombineData.refusal(tableById(item.id));
      items.splice(3, 0, { label: picks.length > 1 ? '⧉ Combine ' + picks.length + ' selected tables…' : '⧉ Combine with…', disabled: !!refusal && picks.length < 2,
        title: refusal && picks.length < 2 ? refusal : 'Put ' + (picks.length > 1 ? 'these tables' : 'this table and others') + ' on one graph, in a new table. Your tables are not changed.',
        onClick: () => openCombine(picks, { mode: 'analysis' }) });
      const logRefusal = LT.refusal(tableById(item.id));
      items.splice(4, 0, { label: '㏒ Log transform…', disabled: !!logRefusal,
        title: logRefusal || 'Make a new table holding the logarithm of each value, under this table. This table is not changed.',
        onClick: () => openLogTransform(tableById(item.id)) });
      const c = relatedCounts(item.id);
      const tail = (c.results + c.graphs + LT.childrenOf(App.tables, item.id).length) ? ' & related' : '';
      items.push({ label: '🗑 Delete table' + tail, danger: true, onClick: () => deleteTable(item.id) });
    } else if (view === 'result') {
      items.push({ label: '🗑 Delete result', danger: true, onClick: () => deleteResult(item.id) });
    } else {
      items.splice(2, 0, { label: '⧉ Duplicate graph', onClick: () => duplicateGraph(item.id) });
      items.splice(3, 0, statisticsMenuItem(item.id));
      items.push({ label: '🗑 Delete graph', danger: true, onClick: () => deleteGraph(item.id) });
    }
    showContextMenu(e.clientX, e.clientY, items);
  }

  // ---------- top-level actions ----------
  function newTable() { const t = new D.DataTable('column'); App.tables.push(t); renderNavigator(); setActive('data', t.id); saveState(); }
  function loadExample(key) {
    const t = D.sample(key); App.tables.push(t); renderNavigator(); setActive('data', t.id);
    toast('Loaded: ' + t.name); saveState();
  }

  let helpSearch = null;
  function openHelpDocs() {
    const modal = $('#modal-help-docs');
    modal.hidden = false;
    helpSearch.reset(); // each opening starts from the whole guide
    $('#help-docs-body').scrollTop = 0;
    $('#help-search').focus();
  }

  function closeHelpDocs() {
    $('#modal-help-docs').hidden = true;
    helpSearch.reset();
    $('#app-help-trigger').focus();
  }

  // ---------- compact header and navigator rail ----------
  // Moves the existing command nodes (and their listeners) into File/Data/Help popovers.
  function installCompactHeader() {
    const toolbar = document.querySelector('.toolbar');
    const file = UiControls.popup('app-file', 'File', null,
      [$('#btn-open'), $('#btn-saveas'), $('#btn-prism')], true);
    const data = UiControls.popup('app-data', 'Data', null,
      [$('#btn-new'), $('#btn-import'), $('#btn-example'), $('#btn-log-transform')], true);
    const help = UiControls.popup('app-help', 'Help', null, [$('#btn-help-docs'), $('#btn-guide')], true);
    const save = UiControls.decorate($('#btn-save'), 'save', 'Save project');
    save.removeAttribute('title'); // the icon tooltip names it; avoid a second native tooltip
    // Grey until there is something to save (an empty project is saved); the desktop shell then says.
    renderSaveState(unsavedHere());
    if (window.desktop && window.desktop.onSaveState) window.desktop.onSaveState(({ unsaved }) => { _shellSaveState = true; renderSaveState(unsaved); });
    const labels = UiControls.button({ id: 'ui-labels', icon: 'labels', label: 'Labels', pressed: false,
      onClick: () => UiControls.setLabels(!document.body.classList.contains('ui-labels')) });
    labels.classList.add('ui-always-caption');
    // Combine data: after the existing commands, so none of them moves.
    const combine = UiControls.button({ id: 'btn-combine', icon: 'combine', label: 'Combine data…', onClick: combineFromSelection });
    combine.classList.add('ui-always-caption');
    combine.dataset.uiTip = 'Combine data: put two or more tables on one graph, in a new table. Your tables are not changed. Pick tables first with ⌘-click (Ctrl-click on Windows) in the sidebar, or choose them in the next step.';
    // The sidebar's line on picking several tables names the key of this platform.
    $('#nav-pick-hint').textContent = (/Mac/i.test(navigator.platform) ? '⌘-click' : 'Ctrl-click') + ' or Shift-click to select several';
    const combineCount = document.createElement('span'); combineCount.id = 'combine-count'; combineCount.className = 'combine-count'; combineCount.setAttribute('role', 'status');
    toolbar.querySelectorAll('.toolbar-spacer').forEach((node) => node.remove());
    const spacer = document.createElement('span'); spacer.className = 'toolbar-spacer';
    toolbar.append(file.root, data.root, help.root, save, labels, combine, combineCount, spacer, $('#project-file'));
    [file, data, help].forEach(({ panel }) => panel.addEventListener('click', (event) => {
      if (event.target.closest('button') && panel.isConnected && panel.matches(':popover-open')) panel.hidePopover();
    }));
  }
  // Presentation only: hides the whole navigator, not App.navCollapsed tree disclosure, and is never saved.
  function toggleNavigator() {
    const collapsed = document.body.classList.toggle('navigator-collapsed');
    document.querySelectorAll('[data-toggle-navigator]').forEach((button) => {
      button.setAttribute('aria-expanded', String(!collapsed));
    });
  }
  function navigatorButton(id, label) {
    const button = UiControls.button({ id, icon: 'sidebar', label, onClick: toggleNavigator });
    button.dataset.toggleNavigator = 'true';
    button.setAttribute('aria-controls', 'navigator');
    button.setAttribute('aria-expanded', String(!document.body.classList.contains('navigator-collapsed')));
    return button;
  }

  // ---------- init ----------
  async function init() {
    UiControls.install();
    installCompactHeader();
    $('#navigator').prepend(navigatorButton('navigator-expand', 'Expand project navigator'));
    App.figures = immutable(App.figures); App.assets = immutable(App.assets);
    $('#btn-new').addEventListener('click', newTable);
    $('#btn-import').addEventListener('click', openImport);
    $('#btn-example').addEventListener('click', () => showExampleMenu());
    $('#btn-log-transform').addEventListener('click', () => { const t = viewedTable(), why = LT.refusal(t); if (why) toast(why); else openLogTransform(t); });
    $('#btn-prism').addEventListener('click', openPrism);
    $('#btn-save').addEventListener('click', saveProject);
    $('#btn-saveas').addEventListener('click', saveProjectAs);
    $('#btn-open').addEventListener('click', openProjectFile);
    $('#btn-guide').addEventListener('click', openGuide);
    // Generated at build time from repository-owned Markdown, never project or user data.
    $('#help-docs-body').innerHTML = window.StatLabHelpHTML;
    $('#help-docs-body').addEventListener('click', (event) => {
      const link = event.target.closest('a[href^="#help-"]');
      if (!link) return;
      event.preventDefault();
      document.getElementById(link.getAttribute('href').slice(1))?.scrollIntoView({ block: 'start' });
    });
    helpSearch = HelpSearch.install({ input: $('#help-search'), results: $('#help-search-results'),
      body: $('#help-docs-body'), status: $('#help-search-status'), back: $('#help-search-back') });
    $('#btn-help-docs').addEventListener('click', openHelpDocs);
    $('#modal-help-docs').addEventListener('click', (event) => {
      if (event.target === $('#modal-help-docs') || event.target.closest('[data-close]')) closeHelpDocs();
    });
    document.addEventListener('keydown', (event) => {
      if ($('#modal-help-docs').hidden) return;
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation();
        // The first Escape clears a search and returns to the whole guide; the next one closes help.
        if (helpSearch.active()) helpSearch.clear(); else closeHelpDocs();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'f') {
        event.preventDefault(); event.stopPropagation(); helpSearch.focus(); return;
      }
      if (event.key !== 'Tab') return;
      const items = Array.from($('#modal-help-docs').querySelectorAll('input, button, [href], [tabindex="0"]'))
        .filter((node) => node.checkVisibility());
      const first = items[0], last = items[items.length - 1];
      if (!$('#modal-help-docs').contains(document.activeElement)) { event.preventDefault(); first.focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }, true);
    $('#btn-graph-all').addEventListener('click', graphAll);
    $('#btn-nav-collapse').addEventListener('click', toggleNavAllCollapsed);
    $('#btn-nav-table').addEventListener('click', newTable);
    $('#btn-nav-figure-top').addEventListener('click', addNavFigureFromTop);
    $('#nav-filter').addEventListener('input', (e) => setNavFilter(e.target.value));
    ['figure', 'table'].forEach((g) => $('#nav-group-' + g).addEventListener('click', () => setNavGroup(g)));
    $('#analyze-go').addEventListener('click', runAnalyzeFromModal);
    // Option controls update analyzeState in their own handlers first; these run after them.
    $('#analyze-body').addEventListener('change', updateAnalyzeExisting);
    $('#analyze-body').addEventListener('input', updateAnalyzeExisting);
    $('#import-go').addEventListener('click', doImport);
    $('#guide-back').addEventListener('click', () => { guideStack.pop(); guideLogs.length = guideStack.length; renderGuide(); });
    $$('#import-type .seg-btn').forEach((b) => b.addEventListener('click', () => { $$('#import-type .seg-btn').forEach((x) => x.classList.remove('active')); b.classList.add('active'); $('#import-reps-row').hidden = b.dataset.type !== 'grouped'; }));
    $$('[data-close]').forEach((b) => b.addEventListener('click', (e) => { const m = e.target.closest('.modal-backdrop'); if (m) m.hidden = true; }));
    $$('.modal-backdrop').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) m.hidden = true; }));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $$('.modal-backdrop').forEach((m) => m.hidden = true); });
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'g' || e.key === 'G')) { e.preventDefault(); e.stopPropagation(); openSymbols(); }
    }, true);
    initDragDrop();
    let saved = peekSavedState();
    if (window.desktop) {
      try {
        const session = await window.desktop.getSession();
        const record = session.recovery;
        const fallback = saved && saved.checkpoint;
        const newerFallback = record && fallback && fallback.baseCheckpointId === record.checkpointId && fallback.checkpointId !== record.checkpointId;
        if (newerFallback) saved.detachedFallback = true;
        else if (record) {
          const s = record.state;
          saved = s.tables.length || (s.results || []).length || (s.graphs || []).length || (s.figures || []).length || (s.assets || []).length ? {
            state: s, tables: s.tables.length, results: (s.results || []).length, graphs: (s.graphs || []).length,
            figures: (s.figures || []).length, assets: (s.assets || []).length,
            recoveryId: record.id, projectName: record.name,
          } : null;
        }
      } catch (e) { toast('Desktop recovery unavailable — any restored work will need Save As'); }
    }
    renderNavigator(); renderContent(); renderProjectFile();
    if (saved) showRestorePrompt(saved);
  }

  // Ctrl/⌘+G (and Edit ▸ Insert Symbol…): open the symbol palette for the focused
  // text field, or for the selected grid cell.
  function openSymbols() {
    if (Symbols.isOpen()) { Symbols.close(); return; }
    const a = document.activeElement;
    if (Symbols.open(a, { keyboard: true })) return;
    const wrap = a && a.closest && a.closest('.sheet-wrap');
    if (wrap && wrap._sheet) { wrap._sheet.editForSymbols(); return; }
    toast('Click into a name, label or title first, then press Ctrl+G for symbols');
  }

  function showExampleMenu() {
    // simple inline menu via the import modal area; reuse guide modal-like popup
    const existing = $('#example-menu'); if (existing) { existing.remove(); return; }
    const r = $('#btn-example').getBoundingClientRect();
    const menu = el('div', { id: 'example-menu', style: `position:absolute;top:${r.bottom + 6}px;left:${r.left}px;background:#fff;border:1px solid var(--line-strong);border-radius:10px;box-shadow:var(--shadow-lg);z-index:60;overflow:hidden;min-width:300px` });
    D.sampleList.forEach((s) => menu.append(el('div', { style: 'padding:10px 14px;cursor:pointer;font-size:13px;border-bottom:1px solid var(--line)', onmouseover: (e) => e.target.style.background = '#f1f5f9', onmouseout: (e) => e.target.style.background = '#fff', onclick: () => { menu.remove(); loadExample(s.key); } }, s.label)));
    document.body.append(menu);
    setTimeout(() => document.addEventListener('click', function h(ev) { if (!menu.contains(ev.target) && ev.target.id !== 'btn-example') { menu.remove(); document.removeEventListener('click', h); } }), 0);
  }

  document.addEventListener('DOMContentLoaded', init);
  window.StatLabApp = App;

  // API surface for the Electron desktop shell (native menu → these calls)
  window.StatLab = {
    openSymbols,
    getStateJSON: () => JSON.stringify(snapshot(), null, 2),
    // The project as Save writes it.
    projectJSON: () => PROJECT_JSON(),
    prepareSaveJSON: () => {
      // Native menu/shortcut saves do not necessarily blur an editor. Commit an open grid
      // cell only for explicit saves; routine snapshots must preserve native text undo.
      const editor = $('input.celledit');
      if (editor) editor.blur();
      return PROJECT_JSON();
    },
    stageRecoveryCheckpoint,
    loadStateJSON: (json) => { try { restoreSnapshot(JSON.parse(json)); saveState(); return true; } catch (e) { return false; } },
    // Called by the desktop shell after a native save/open to show the file name.
    setProjectFile: (name, token) => {
      App.projectSessionToken = token;
      setProjectFile(name, null);
      $('#modal-restore').hidden = true;
    },
    importText: (text, type) => {
      const parsed = D.parseDelimited(text);
      const useHeader = D.looksLikeHeader(parsed.rows[0] || []);
      const table = D.tableFromParsed(parsed, type || 'column', useHeader);
      App.tables.push(table); renderNavigator(); setActive('data', table.id); saveState();
      return table.rows.length;
    },
    newTable: () => { newTable(); },
    loadExample: (key) => { loadExample(key); },
    openGuide: () => { openGuide(); },
    openHelpDocs,
    // Open a .prism file passed from the native shell as a base64 string.
    openPrismBase64: async (b64) => {
      try {
        const bin = atob(b64); const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const { tableSpecs, warnings } = await PrismImport.parse(bytes.buffer);
        addPrismTables(tableSpecs, warnings, 'Prism file');
        return tableSpecs.length;
      } catch (e) { return -1; }
    },
    hasActiveGraph: () => { const g = activeObj(); return !!(App.active && App.active.view === 'graph' && g && !g.spec.unavailable); },
    activeGraphSVG: () => { const g = activeObj(); return (App.active && App.active.view === 'graph' && g && !g.spec.unavailable) ? buildSVG(g.spec) : null; },
    activeGraphName: () => { const g = activeObj(); return g ? (g.name || 'figure') : 'figure'; },
  };
  window.__inElectron = /Electron/.test(navigator.userAgent);
})();
