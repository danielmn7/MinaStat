/*
 * graph-order.js — the order an author gave a graph's groups, kept through a recompute. Pure.
 *
 * A graph's groups (or the rows and series of a grouped graph) can be dragged into another
 * order on the graph. Its data are rebuilt from the table on every data edit and whenever the
 * analysis it shows changes, in the table's order; these functions put the rebuilt graph back
 * in the author's order.
 *
 *   GraphOrder.kept(was, now)    → the positions in `now` (names in table order) in the order
 *                                  of `was` (names as the graph showed them), or null when the
 *                                  graph already follows the table
 *   GraphOrder.carry(old, fresh) → `fresh` (a graph spec, changed in place) in the order of `old`
 */
const GraphOrder = (function () {
  'use strict';

  // A graph that shows its groups in the table's order has nothing to keep: it goes on following
  // the table. Otherwise the groups keep the graph's order; one name that changed is the same
  // group renamed (names are typed one at a time), a group no longer in the table is left out,
  // and groups new to the table follow at the end.
  function kept(was, now) {
    if (!Array.isArray(was) || !Array.isArray(now)) return null;
    const taken = now.map(() => false);
    const at = was.map((name) => { const i = now.findIndex((n, k) => !taken[k] && n === name); if (i >= 0) taken[i] = true; return i; });
    const gone = at.map((i, k) => (i < 0 ? k : -1)).filter((k) => k >= 0), added = now.map((_, k) => k).filter((k) => !taken[k]);
    if (gone.length === 1 && added.length === 1) { at[gone[0]] = added[0]; taken[added[0]] = true; }
    const order = at.filter((i) => i >= 0);
    if (order.every((i, k) => k === 0 || i > order[k - 1])) return null;
    return order.concat(now.map((_, k) => k).filter((k) => !taken[k]));
  }

  const names = (list) => (Array.isArray(list) ? list.map((x) => (x && typeof x === 'object' ? x.name : x)) : null);
  // order[newPlace] = oldPlace; the inverse answers where an old place went.
  const inverse = (order) => { const inv = []; order.forEach((from, to) => { inv[from] = to; }); return inv; };
  const moved = (list, order) => order.map((i) => list[i]);
  const remap = (sig, keys, inv) => sig.map((b) => {
    if (!b || typeof b !== 'object') return b;
    const out = Object.assign({}, b);
    keys.forEach((k) => { if (Number.isInteger(out[k]) && inv[out[k]] != null) out[k] = inv[out[k]]; });
    return out;
  });

  // Column graphs: groups, with brackets from group i to group j. Grouped graphs: rows
  // (categories: a bracket's cat, ca, cb) and series (ja, jb), with cells[row][series].
  // Colours and symbols are the author's and already in the graph's order, so only what the
  // recompute supplies is moved.
  function carry(old, fresh) {
    if (!old || !fresh) return fresh;
    const opts = fresh.opts || {};
    const sig = (keys, inv) => { if (Array.isArray(opts.sig)) opts.sig = remap(opts.sig, keys, inv); };
    if (Array.isArray(old.groups) && Array.isArray(fresh.groups)) {
      const order = kept(names(old.groups), names(fresh.groups));
      if (order) { fresh.groups = moved(fresh.groups, order); sig(['i', 'j'], inverse(order)); }
    }
    if (Array.isArray(old.rowNames) && Array.isArray(fresh.rowNames) && Array.isArray(fresh.cells) && fresh.cells.length === fresh.rowNames.length) {
      const order = kept(old.rowNames, fresh.rowNames);
      if (order) { fresh.rowNames = moved(fresh.rowNames, order); fresh.cells = moved(fresh.cells, order); sig(['cat', 'ca', 'cb'], inverse(order)); }
    }
    if (Array.isArray(old.colNames) && Array.isArray(fresh.colNames) && Array.isArray(fresh.cells) && fresh.cells.every((row) => Array.isArray(row) && row.length === fresh.colNames.length)) {
      const order = kept(old.colNames, fresh.colNames);
      if (order) { fresh.colNames = moved(fresh.colNames, order); fresh.cells = fresh.cells.map((row) => moved(row, order)); sig(['ja', 'jb'], inverse(order)); }
    }
    return fresh;
  }

  return { kept, carry };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = GraphOrder;
