/*
 * nav-figures.js — figure folders for the Analysis navigator. Pure.
 *
 * A figure folder is a named place to file data tables under ("Figure 2"), so a project is
 * organised the way its paper is. A folder is a figure record with no panels:
 *   { id, name, series: 'main' | 'supplemental', autoName, panels: [], layoutMode, layoutScale }
 * and filing is `plans[tableId] = figureId`. Nothing else is stored.
 *
 * A figure record may also carry panels, each graph panel naming a graph. Such a record is
 * kept exactly as it was read and is never edited here; a table whose graph is on one of its
 * panels is listed in that figure's folder, and its own filing is ignored for as long as it
 * is there.
 *
 *   NavFigures.build({ tables, graphs, figures, plans }) → {
 *     figures:    [{ id, name, short, tables: [{ tableId, filed }] }]   every figure, main then supplemental
 *     unassigned: [tableId]                                            in table order
 *     byTable:    Map(tableId → { placed: [{ figureId, name, short }], planned: { figureId, name, short } | null })
 *     byGraph:    Map(graphId → [{ figureId, name, short }]) }
 *   NavFigures.matches(query, names, entry, figureId?)   the navigator filter
 *   NavFigures.cleanPlans(plans, tableIds, figureIds)    filings whose table and figure both exist
 *   NavFigures.number(figures)       main then supplemental, automatic names set ("Figure 2", "Figure S1")
 *   NavFigures.folder(id)            a new, empty folder record
 *   NavFigures.holdings(figure)      { panels, drawings }: what a record holds besides its name
 */
const NavFigures = (function () {
  'use strict';

  const isSupp = (f) => f.series === 'supplemental';
  const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

  // Groups the list (main, then supplemental, keeping order) and names every figure whose
  // name is automatic. A renamed figure (autoName: false) keeps its name but still takes its
  // number, so the figures after it keep theirs. Every other field is left as it was.
  const NAME_FORMAT = { main: 'Figure {n}', supplemental: 'Figure S{n}' };
  function number(figs) {
    const count = { main: 0, supplemental: 0 };
    return ['main', 'supplemental'].flatMap((s) => figs.filter((f) => (isSupp(f) ? 'supplemental' : 'main') === s)).map((f) => {
      const s = isSupp(f) ? 'supplemental' : 'main', n = ++count[s];
      return Object.assign({}, f, { series: s }, f.autoName === false ? {} : { name: NAME_FORMAT[s].replace('{n}', n) });
    });
  }
  const folder = (id) => ({ id, name: 'Figure', series: 'main', autoName: true, panels: [], layoutMode: 'free', layoutScale: 1 });
  const holdings = (fig) => ({ panels: list(fig && fig.panels).length, drawings: list(fig && fig.drawings).length });

  function build(project) {
    const tables = project.tables || [], graphs = project.graphs || [], plans = project.plans || {};
    const all = project.figures || [], ordered = all.filter((f) => !isSupp(f)).concat(all.filter(isSupp));
    const tableIds = new Set(tables.map((t) => t.id)), graphTable = new Map(graphs.map((g) => [g.id, g.tableId]));
    const byTable = new Map(tables.map((t) => [t.id, { placed: [], planned: null }])), byGraph = new Map();
    const count = { main: 0, supp: 0 };
    const figures = ordered.map((f) => {
      const short = isSupp(f) ? 'S' + (++count.supp) : String(++count.main);
      const info = { figureId: f.id, name: f.name, short }, rows = [];
      list(f.panels).forEach((p) => {
        if (p.kind !== 'graph' || !graphTable.has(p.graphId)) return;
        const tableId = graphTable.get(p.graphId);
        if (!byGraph.has(p.graphId)) byGraph.set(p.graphId, []);
        if (!byGraph.get(p.graphId).some((x) => x.figureId === f.id)) byGraph.get(p.graphId).push(Object.assign({}, info));
        if (tableIds.has(tableId) && !rows.includes(tableId)) rows.push(tableId);
      });
      rows.forEach((tableId) => byTable.get(tableId).placed.push(Object.assign({}, info)));
      return { id: f.id, name: f.name, short, tables: rows.map((tableId) => ({ tableId, filed: false })) };
    });
    const unassigned = [];
    tables.forEach((t) => {
      const entry = byTable.get(t.id);
      if (entry.placed.length) return;
      const fig = Object.prototype.hasOwnProperty.call(plans, t.id) ? figures.find((f) => f.id === plans[t.id]) : null;
      if (!fig) { unassigned.push(t.id); return; }
      entry.planned = { figureId: fig.id, name: fig.name, short: fig.short };
      fig.tables.push({ tableId: t.id, filed: true });
    });
    return { figures, unassigned, byTable, byGraph };
  }

  // What the filter reads for one table: its own names, and for each figure it is in the
  // figure's name and "fig 2". Inside a figure's folder only that figure's words count, so
  // "fig S1" lists the table under Figure S1 alone.
  function matches(query, names, entry, figureId) {
    const q = String(query || '').trim().toLocaleLowerCase();
    if (!q) return true;
    const hay = (names || []).slice();
    const where = (p) => { hay.push(p.name, 'fig ' + p.short, 'figure ' + p.short); };
    ((entry && entry.placed) || []).filter((p) => figureId == null || p.figureId === figureId).forEach(where);
    if (entry && entry.planned && (figureId == null || entry.planned.figureId === figureId)) where(entry.planned);
    if (entry && !entry.placed.length && !entry.planned) hay.push('not in a figure');
    return hay.some((h) => String(h == null ? '' : h).toLocaleLowerCase().includes(q));
  }

  function cleanPlans(plans, tableIds, figureIds) {
    const out = {}, tables = new Set(tableIds), figs = new Set(figureIds);
    if (!plans || typeof plans !== 'object' || Array.isArray(plans)) return out;
    Object.keys(plans).forEach((id) => { if (tables.has(id) && typeof plans[id] === 'string' && figs.has(plans[id])) out[id] = plans[id]; });
    return out;
  }

  return { build, matches, cleanPlans, number, folder, holdings };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = NavFigures;
