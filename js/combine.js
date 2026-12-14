/*
 * combine.js — Combine data: bring two or more Column tables, or two or more Grouped tables,
 * together in a new table.
 * Pure logic (no DOM). Exposes global `CombineData`.
 *
 * The tables combined are never changed. The new table carries a record (`combinedFrom`,
 * validated by DataLib.combinedFrom) holding each source as it was, so MinaStat can say
 * later which source values changed, rebuild the table from them, and tell which of its
 * cells were edited by hand since.
 *
 *   source     a Column table { tableId, name, columns: [names], cells: [[cell text per column]] }
 *              or a Grouped table { tableId, name, type: 'grouped', groupNames, rowTitles, nsub,
 *              rows: [[cell text, groupNames.length * nsub per row]] }
 *   settings   { arrangement: 'side' | 'grouped' (Column tables) | 'addGroups' | 'addRows' (Grouped
 *                tables), sameNames: 'separate' | 'pool', xAxis: 'groups' | 'tables',
 *                names: { key: name }, order: [keys] | null }
 *   built      a Column table { type: 'column', columns: [{ key, name, from, source, column }], rows }
 *              or a Grouped table { type: 'grouped', groupNames, rowTitles, nsub, rows }; from Grouped
 *              tables also { parts: [{ key, name, auto, from, source, column }], partial: [{ title, tables }] }
 *
 * Grouped tables: `addGroups` lines rows up by title and adds every table's groups; `addRows` is the
 * same with rows and groups exchanged (groups line up by name, rows are added). A subject of a Grouped
 * table is a replicate column, so it is never broken up: pooling puts whole replicate columns side by side.
 */
const CombineData = (function () {
  'use strict';
  const text = (v) => (v == null ? '' : String(v).trim());
  const trimEnd = (cells) => { const out = cells.slice(); while (out.length && out[out.length - 1] === '') out.pop(); return out; };
  const list = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  const quoted = (s) => '\u201c' + s + '\u201d';
  const TYPE_NAMES = { column: 'Column', grouped: 'Grouped', xy: 'XY', survival: 'Survival' };

  // 'grouped' for a Grouped table or source, 'column' otherwise (a Column source has no `type`).
  const kind = (x) => (x && x.type === 'grouped' ? 'grouped' : 'column');

  // Why a table cannot be combined ('' when it can). Column and Grouped tables.
  function refusal(table) {
    if (!table) return 'This table is no longer in the project.';
    if (table.type !== 'column' && table.type !== 'grouped') return (TYPE_NAMES[table.type] || 'This') + ' table: only Column and Grouped tables can be combined for now.';
    const s = source(table);
    if (!(kind(s) === 'grouped' ? s.rows.length : s.columns.length)) return 'This table has no data yet.';
    return '';
  }

  // What a Column table contributes: each column that holds data, with its cells from the
  // top (blank cells inside a column keep their row; blank cells at the end are left off).
  // A Grouped table: the rows and groups that hold data, replicate columns up to the last one used.
  function source(table) {
    if (table.type === 'grouped') return groupedSource(table);
    const columns = [], cells = [];
    (table.columns || []).forEach((c, i) => {
      const col = trimEnd((table.rows || []).map((r) => text(r[i])));
      if (col.length) { columns.push(String(c.name)); cells.push(col); }
    });
    return { tableId: table.id, name: String(table.name), columns, cells };
  }
  function groupedSource(table) {
    const n = table.nsub, names = table.groupNames || [], all = [], titles = [];
    (table.rows || []).forEach((r, ri) => {
      const cells = Array.from({ length: names.length * n }, (_, k) => text(r[k]));
      // Titled as cellsMatrix titles them: its own title, or its place in the sheet.
      if (cells.some((v) => v !== '')) { all.push(cells); titles.push(text((table.rowTitles || [])[ri]) || 'Row ' + (ri + 1)); }
    });
    const used = (g) => all.reduce((w, cells) => { for (let k = n; k > w; k--) if (cells[g * n + k - 1] !== '') return k; return w; }, 0);
    const groups = names.map((_, g) => g).filter((g) => used(g) > 0);
    const nsub = Math.max(1, ...groups.map(used));
    return { tableId: table.id, name: String(table.name), type: 'grouped', groupNames: groups.map((g) => String(names[g])), rowTitles: titles, nsub,
      rows: all.map((cells) => groups.flatMap((g) => cells.slice(g * n, g * n + nsub))) };
  }
  // The same table with rows and groups exchanged: cell (row i, group j, replicate s) becomes
  // (row j, group i, replicate s). Other keys are kept. Its own inverse.
  function exchange(t) {
    const n = t.nsub;
    return Object.assign({}, t, { groupNames: t.rowTitles.slice(), rowTitles: t.groupNames.slice(),
      rows: t.groupNames.map((_, j) => t.rowTitles.flatMap((_, i) => t.rows[i].slice(j * n, j * n + n))) });
  }

  // Short names that tell the tables apart: what is left of each name without the words
  // they all start or end with ("Infarct size — male" and "Infarct size — female" give
  // "male" and "female", stem "Infarct size"). Full names when that leaves nothing to tell.
  function labels(names) {
    const edge = /[\s\-\u2013\u2014:,;·|/()[\]]/;
    const common = (all, fromEnd) => {
      const at = (s, k) => (fromEnd ? s[s.length - 1 - k] : s[k]);
      let n = 0;
      while (all.every((s) => n < s.length && at(s, n) === at(all[0], n))) n++;
      // Only whole words are shared: step back until the shared part ends at a separator.
      const wordEnd = (k) => k === 0 || edge.test(at(all[0], k - 1)) || all.every((s) => k === s.length || edge.test(at(s, k)));
      while (!wordEnd(n)) n--;
      return n;
    };
    const strip = (s) => s.replace(/^[\s\-\u2013\u2014:,;·|/()[\]]+|[\s\-\u2013\u2014:,;·|/()[\]]+$/g, '');
    if (names.length < 2) return { labels: names.slice(), stem: '' };
    const pre = common(names, false);
    const rest = names.map((s) => s.slice(pre)), post = common(rest, true);
    const short = rest.map((s) => strip(s.slice(0, s.length - post)));
    if (short.some((s) => !s) || new Set(short).size !== short.length) return { labels: unique(names), stem: '' };
    return { labels: short, stem: strip(names[0].slice(0, pre)) };
  }
  function unique(names) {
    const seen = new Map();
    return names.map((n) => { const k = (seen.get(n) || 0) + 1; seen.set(n, k); return k === 1 ? n : n + ' (' + k + ')'; });
  }
  // A name for the new table: "Infarct size — male + female", or the names joined.
  function autoName(names) {
    if (!names.length) return 'Combined table';
    const l = labels(names);
    // What tells the tables apart must say something on its own: "Exp 1 + Exp 2", not "Exp — 1 + 2".
    return l.stem && l.labels.every((x) => /\p{L}/u.test(x)) ? l.stem + ' \u2014 ' + l.labels.join(' + ') : names.join(' + ');
  }

  // Every source has the same groups in the same order: they can be compared across tables.
  function sameGroups(sources) {
    return sources.length > 1 && sources.every((s) => kind(s) === 'column') && sources[0].columns.length > 0 && sources.every((s) => s.columns.length === sources[0].columns.length && s.columns.every((n, i) => n === sources[0].columns[i])) &&
      new Set(sources[0].columns).size === sources[0].columns.length;
  }
  // A group name that two or more tables use. For Grouped tables, a name of what the arrangement
  // adds: group names in 'addGroups' (the default), row titles in 'addRows'.
  function sharedNames(sources, arrangement) {
    const count = new Map();
    const names = (s) => (kind(s) === 'grouped' ? (arrangement === 'addRows' ? s.rowTitles : s.groupNames) : s.columns);
    sources.forEach((s) => new Set(names(s)).forEach((n) => count.set(n, (count.get(n) || 0) + 1)));
    return new Set(Array.from(count).filter(([, k]) => k > 1).map(([n]) => n));
  }
  // Which arrangements Grouped tables allow: a row title every table has lines rows up
  // (addGroups); a group name every table has lines groups up (addRows).
  function available(sources) {
    const every = (key) => sources.length > 0 && sources.every((s) => kind(s) === 'grouped') && sources[0][key].some((n) => sources.every((s) => s[key].includes(n)));
    return { addGroups: every('rowTitles'), addRows: every('groupNames') };
  }
  const sameList = (sources, key) => sources.every((s) => s[key].length === sources[0][key].length && s[key].every((n, i) => n === sources[0][key][i]));
  function defaults(sources) {
    if (sources.length && kind(sources[0]) === 'grouped') {
      const av = available(sources);
      const arrangement = sameList(sources, 'rowTitles') ? 'addGroups' : sameList(sources, 'groupNames') ? 'addRows' : av.addGroups ? 'addGroups' : av.addRows ? 'addRows' : 'addGroups';
      return { arrangement, sameNames: 'separate', xAxis: 'groups', names: {}, order: null };
    }
    return { arrangement: sameGroups(sources) ? 'grouped' : 'side', sameNames: 'separate', xAxis: 'groups', names: {}, order: null };
  }
  const tableKey = (s) => 't|' + s.tableId;
  // The name a table goes by on the graph.
  function tableLabels(settings, sources) {
    const auto = labels(sources.map((s) => s.name)).labels;
    return sources.map((s, i) => text(settings.names[tableKey(s)]) || auto[i]);
  }

  // The chosen order first; anything it does not name (a group added to a source since) keeps its place after.
  function ordered(settings, list) {
    if (!Array.isArray(settings.order)) return list;
    const at = (c, i) => { const k = settings.order.indexOf(c.key); return k < 0 ? settings.order.length + i : k; };
    return list.map((c, i) => [at(c, i), c]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  }

  // Grouped tables, rows lined up by title, groups added. One builder for both arrangements:
  // `addRows` calls it with every table exchanged, then exchanges the result back.
  function lineUp(settings, sources) {
    // A title used twice in one table is matched by occurrence.
    const ids = sources.map((s) => { const seen = new Map(); return s.rowTitles.map((t) => { const k = (seen.get(t) || 0) + 1; seen.set(t, k); return t + '\u0000' + k; }); });
    const lined = [];
    ids.forEach((list, si) => list.forEach((id, i) => { if (!lined.some((l) => l.id === id)) lined.push({ id, title: sources[si].rowTitles[i] }); }));
    const partial = lined.filter((l) => !ids.every((list) => list.includes(l.id)))
      .map((l) => ({ title: l.title, tables: sources.filter((s, si) => ids[si].includes(l.id)).map((s) => s.name) }));
    const shared = sharedNames(sources);
    // A name kept apart is told apart by the tables' short labels, as Column tables are; by the full
    // (numbered) table names when a short label would say nothing ("1" of "Exp 1").
    const short = labels(sources.map((s) => s.name)).labels;
    const by = short.every((l) => /\p{L}/u.test(l)) ? short : unique(sources.map((s) => s.name));
    let parts = [];
    sources.forEach((s, si) => {
      const seen = new Map();
      s.groupNames.forEach((name, gi) => {
        // A block: this table's replicate columns 1…(the last one this group uses), each one subject.
        const width = Math.max(1, ...s.rows.map((r) => { let w = 0; for (let k = 0; k < s.nsub; k++) if (r[gi * s.nsub + k] !== '') w = k + 1; return w; }));
        const block = { si, gi, width };
        if (settings.sameNames === 'pool' && shared.has(name)) {
          const key = 'p|' + name, had = parts.find((c) => c.key === key);
          if (had) { had.blocks.push(block); if (!had.tables.includes(si)) had.tables.push(si); had.from = 'pooled from ' + had.tables.length + ' tables'; }
          else parts.push({ key, auto: name, from: 'pooled from 1 table', tables: [si], blocks: [block], source: si, column: gi });
          return;
        }
        const k = (seen.get(name) || 0) + 1; seen.set(name, k);
        parts.push({ key: 'c|' + s.tableId + '|' + name + (k > 1 ? '|' + k : ''), auto: shared.has(name) ? name + ' (' + by[si] + ')' : name, from: s.name, blocks: [block], source: si, column: gi });
      });
    });
    parts = ordered(settings, parts);
    const width = (p) => p.blocks.reduce((w, b) => w + b.width, 0);
    const nsub = Math.max(1, ...parts.map(width));
    const rows = lined.map((l) => parts.flatMap((p) => {
      const cells = p.blocks.flatMap((b) => { const s = sources[b.si], i = ids[b.si].indexOf(l.id); return Array.from({ length: b.width }, (_, k) => (i < 0 ? '' : s.rows[i][b.gi * s.nsub + k])); });
      while (cells.length < nsub) cells.push('');
      return cells;
    }));
    const out = parts.map((p) => ({ key: p.key, name: text(settings.names[p.key]) || p.auto, auto: p.auto, from: p.from, source: p.source, column: p.column }));
    return { type: 'grouped', groupNames: out.map((p) => p.name), rowTitles: lined.map((l) => l.title), nsub, rows, parts: out, partial };
  }

  function build(settings, sources) {
    if (new Set(sources.map(kind)).size > 1) throw new Error('Column and Grouped tables cannot be combined with each other.');
    if (sources.length && kind(sources[0]) === 'grouped') {
      const av = available(sources);
      if (settings.arrangement === 'addGroups') {
        if (!av.addGroups) throw new Error('Groups side by side needs a row title that every table has.');
        return lineUp(settings, sources);
      }
      if (settings.arrangement === 'addRows') {
        if (!av.addRows) throw new Error('Rows one after another needs a group name that every table has.');
        return exchange(lineUp(settings, sources.map(exchange)));
      }
      throw new Error('Grouped tables are combined as Groups side by side or Rows one after another.');
    }
    if (settings.arrangement === 'addGroups' || settings.arrangement === 'addRows') throw new Error('Column tables are combined side by side or grouped by table.');
    const tl = tableLabels(settings, sources);
    if (settings.arrangement === 'grouped') {
      if (!sameGroups(sources)) throw new Error('Grouped by table needs the same group names, in the same order, in every table.');
      const groups = sources[0].columns, nsub = Math.max(1, ...sources.flatMap((s) => s.cells.map((c) => c.length)));
      const pad = (c) => Array.from({ length: nsub }, (_, k) => (c[k] == null ? '' : c[k]));
      return settings.xAxis === 'tables'
        ? { type: 'grouped', groupNames: groups.slice(), rowTitles: tl, nsub, rows: sources.map((s) => s.cells.flatMap(pad)) }
        : { type: 'grouped', groupNames: tl, rowTitles: groups.slice(), nsub, rows: groups.map((_, gi) => sources.flatMap((s) => pad(s.cells[gi]))) };
    }
    const shared = sharedNames(sources);
    let cols = [];
    sources.forEach((s, si) => {
      const seen = new Map();
      s.columns.forEach((name, ci) => {
        if (settings.sameNames === 'pool' && shared.has(name)) {
          const key = 'p|' + name, had = cols.find((c) => c.key === key), filled = s.cells[ci].filter((v) => v !== '');
          if (had) { had.cells.push(...filled); had.tables++; had.from = 'pooled from ' + had.tables + ' tables'; }
          else cols.push({ key, auto: name, from: 'pooled from 1 table', tables: 1, cells: filled, source: si, column: ci });
          return;
        }
        const k = (seen.get(name) || 0) + 1; seen.set(name, k);
        cols.push({ key: 'c|' + s.tableId + '|' + name + (k > 1 ? '|' + k : ''), auto: shared.has(name) ? name + ' (' + tl[si] + ')' : name, from: s.name, cells: s.cells[ci].slice(), source: si, column: ci });
      });
    });
    cols = ordered(settings, cols);
    const n = Math.max(0, ...cols.map((c) => c.cells.length));
    return { type: 'column',
      columns: cols.map((c) => ({ key: c.key, name: text(settings.names[c.key]) || c.auto, auto: c.auto, from: c.from, source: c.source, column: c.column })),
      rows: Array.from({ length: n }, (_, r) => cols.map((c) => (c.cells[r] == null ? '' : c.cells[r]))) };
  }

  // The record saved on the new table.
  const copySource = (s) => (kind(s) === 'grouped'
    ? { tableId: s.tableId, name: s.name, type: 'grouped', groupNames: s.groupNames.slice(), rowTitles: s.rowTitles.slice(), nsub: s.nsub, rows: s.rows.map((r) => r.slice()) }
    : { tableId: s.tableId, name: s.name, columns: s.columns.slice(), cells: s.cells.map((c) => c.slice()) });
  function record(settings, sources, at) {
    return { sources: sources.map(copySource),
      arrangement: settings.arrangement, sameNames: settings.sameNames, xAxis: settings.xAxis, names: Object.assign({}, settings.names),
      order: Array.isArray(settings.order) ? settings.order.slice() : null, at };
  }

  // ----- what changed in the sources since the record was made -----
  // `live(tableId)` gives the table now, or nothing when it was deleted. A source that was
  // deleted, or is no longer a table of its saved type, is not a change: its saved copy stands in.
  function current(rec, live) {
    return rec.sources.map((s) => { const t = live(s.tableId); return t && t.type === kind(s) ? source(t) : null; });
  }
  const differ = (a, b) => a.length !== b.length || a.some((n, k) => n !== b[k]);
  function groupedChanges(was, s, out) {
    if (differ(s.groupNames, was.groupNames)) {
      out.push({ kind: 'groups', table: s.name, was: was.groupNames.slice(), now: s.groupNames.slice(),
        text: s.name + ': its groups are now ' + list(s.groupNames) + ' (were ' + list(was.groupNames) + ')' });
      return;
    }
    if (differ(s.rowTitles, was.rowTitles)) {
      out.push({ kind: 'rows', table: s.name, was: was.rowTitles.slice(), now: s.rowTitles.slice(),
        text: s.name + ': its rows are now ' + list(s.rowTitles) + ' (were ' + list(was.rowTitles) + ')' });
      return;
    }
    // Replicate columns past the last one used are blank on either side, so an empty one added is no change.
    const cell = (t, i, j, k) => (k < t.nsub && t.rows[i][j * t.nsub + k] != null ? t.rows[i][j * t.nsub + k] : '');
    s.rowTitles.forEach((row, i) => s.groupNames.forEach((group, j) => {
      for (let k = 0; k < Math.max(s.nsub, was.nsub); k++) {
        const a = cell(was, i, j, k), b = cell(s, i, j, k);
        if (a === b) continue;
        out.push({ kind: 'value', table: s.name, group, row, replicate: k + 1, was: a, now: b,
          text: s.name + ': ' + group + ', ' + row + ', replicate ' + (k + 1) + (a === '' ? ' added (' + b + ')' : b === '' ? ' removed (was ' + a + ')' : ' changed ' + a + ' \u2192 ' + b) });
      }
    }));
  }
  function missing(rec, live) { return rec.sources.filter((s, i) => !current(rec, live)[i]).map((s) => s.name); }
  function changes(rec, live) {
    const out = [], now = current(rec, live);
    rec.sources.forEach((was, i) => {
      const s = now[i];
      if (!s) return;
      if (kind(s) === 'grouped') { groupedChanges(was, s, out); return; }
      if (s.columns.length !== was.columns.length || s.columns.some((n, k) => n !== was.columns[k])) {
        out.push({ kind: 'groups', table: s.name, was: was.columns.slice(), now: s.columns.slice(),
          text: s.name + ': its groups are now ' + list(s.columns) + ' (were ' + list(was.columns) + ')' });
        return;
      }
      s.cells.forEach((col, ci) => {
        const old = was.cells[ci];
        for (let r = 0; r < Math.max(col.length, old.length); r++) {
          const a = old[r] == null ? '' : old[r], b = col[r] == null ? '' : col[r];
          if (a === b) continue;
          out.push({ kind: 'value', table: s.name, group: s.columns[ci], row: r + 1, was: a, now: b,
            text: s.name + ': ' + s.columns[ci] + ', row ' + (r + 1) + (a === '' ? ' added (' + b + ')' : b === '' ? ' removed (was ' + a + ')' : ' changed ' + a + ' \u2192 ' + b) });
        }
      });
    });
    return out;
  }
  // The sources as they are now; a deleted one keeps its saved copy (and its old name).
  function freshSources(rec, live) {
    const now = current(rec, live);
    return rec.sources.map((s, i) => now[i] || s);
  }
  // A short fingerprint of the sources as they are now: "Keep as is" stores it, and the
  // warning stays hidden while it still matches.
  function signature(rec, live) {
    // A Column source gives the same bytes as before Grouped tables could be combined, so a saved Keep as is still matches.
    const s = JSON.stringify(freshSources(rec, live).map((x) => (kind(x) === 'grouped' ? [x.tableId, x.groupNames, x.rowTitles, x.nsub, x.rows] : [x.tableId, x.columns, x.cells])));
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(16) + ':' + s.length;
  }
  // { changes, missing, outOfDate }: outOfDate is false once the author chose Keep as is for exactly these changes.
  function status(rec, live) {
    const c = changes(rec, live);
    return { changes: c, missing: missing(rec, live), outOfDate: c.length > 0 && rec.kept !== signature(rec, live) };
  }
  // Why Update cannot rebuild the table ('' when it can).
  function updateRefusal(rec, live) {
    if (rec.arrangement === 'grouped' && !sameGroups(freshSources(rec, live))) return 'The tables no longer have the same groups, so this Grouped table cannot be rebuilt. Combine them again instead.';
    if (rec.arrangement === 'addGroups' && !available(freshSources(rec, live)).addGroups) return 'The tables no longer share a row title, so this table cannot be rebuilt. Combine them again instead.';
    if (rec.arrangement === 'addRows' && !available(freshSources(rec, live)).addRows) return 'The tables no longer share a group name, so this table cannot be rebuilt. Combine them again instead.';
    return '';
  }

  // ----- what was edited by hand in the combined table since it was built -----
  // The table as the same shape `build` gives, so the two can be compared.
  function shape(table) {
    if (table.type === 'grouped') {
      const n = table.nsub, g = table.groupNames.length, rows = [], titles = [];
      (table.rows || []).forEach((r, i) => {
        const cells = Array.from({ length: g * n }, (_, k) => text(r[k]));
        if (cells.some((v) => v !== '')) { rows.push(cells); titles.push(text(table.rowTitles[i]) || 'Row ' + (i + 1)); }
      });
      return { type: 'grouped', groupNames: table.groupNames.map(String), rowTitles: titles, nsub: n, rows };
    }
    const s = { columns: [], cells: [] };
    (table.columns || []).forEach((c, i) => { s.columns.push(String(c.name)); s.cells.push(trimEnd((table.rows || []).map((r) => text(r[i])))); });
    // Empty columns at the end were added by the sheet, not by the author's data.
    while (s.columns.length && !s.cells[s.cells.length - 1].length) { s.columns.pop(); s.cells.pop(); }
    return { type: table.type, columns: s.columns, cells: s.cells };
  }
  // { edits: [sentences], renames: { key: name } }. A renamed group or table label is not an
  // edit: Update keeps it (renames). A changed value, or a changed layout, is.
  function handEdits(rec, table) {
    const built = build(rec, rec.sources), now = shape(table), edits = [], renames = {};
    if (now.type !== built.type) return { edits: ['Its type was changed from ' + TYPE_NAMES[built.type] + ' to ' + (TYPE_NAMES[now.type] || now.type)], renames };
    if (built.type === 'column') {
      const cells = built.columns.map((_, c) => trimEnd(built.rows.map((r) => r[c])));
      if (now.columns.length !== built.columns.length) return { edits: ['It now has ' + now.columns.length + ' groups (it was made with ' + built.columns.length + ')'], renames };
      built.columns.forEach((col, c) => {
        if (now.columns[c] !== col.name) renames[col.key] = now.columns[c];
        for (let r = 0; r < Math.max(cells[c].length, now.cells[c].length); r++) {
          const a = cells[c][r] == null ? '' : cells[c][r], b = now.cells[c][r] == null ? '' : now.cells[c][r];
          if (a !== b) edits.push(now.columns[c] + ', row ' + (r + 1) + ': ' + (a === '' ? 'added ' + b : b === '' ? 'removed ' + a : a + ' \u2192 ' + b));
        }
      });
      return { edits, renames };
    }
    const dataRows = built.rows.map((r, i) => [r, built.rowTitles[i], i]).filter(([r]) => r.some((v) => v !== ''));
    if (now.groupNames.length !== built.groupNames.length || now.nsub !== built.nsub || now.rows.length !== dataRows.length) {
      return { edits: ['Its rows, groups or replicates were added or removed'], renames };
    }
    if (rec.arrangement === 'addGroups' || rec.arrangement === 'addRows') {
      // An added name (a group in addGroups, a row in addRows) renamed is kept; a lined-up one renamed is an edit.
      const addRows = rec.arrangement === 'addRows';
      if (addRows) {
        dataRows.forEach(([, was, at], i) => { if (now.rowTitles[i] !== was) renames[built.parts[at].key] = now.rowTitles[i]; });
        built.groupNames.forEach((was, j) => { if (now.groupNames[j] !== was) edits.push('Group ' + quoted(was) + ' renamed ' + quoted(now.groupNames[j])); });
      } else {
        built.parts.forEach((p, j) => { if (now.groupNames[j] !== p.name) renames[p.key] = now.groupNames[j]; });
        dataRows.forEach(([, was], i) => { if (now.rowTitles[i] !== was) edits.push('Row ' + quoted(was) + ' renamed ' + quoted(now.rowTitles[i])); });
      }
      dataRows.forEach(([r], i) => r.forEach((a, k) => {
        const b = now.rows[i][k];
        if (a !== b) edits.push(now.rowTitles[i] + ', ' + now.groupNames[Math.floor(k / built.nsub)] + ', replicate ' + (k % built.nsub + 1) + ': ' + (a === '' ? 'added ' + b : b === '' ? 'removed ' + a : a + ' \u2192 ' + b));
      }));
      return { edits, renames };
    }
    const byTable = rec.xAxis === 'tables';   // which of the two name lists holds the table labels
    rec.sources.forEach((s, i) => { const was = (byTable ? built.rowTitles : built.groupNames)[i], is = (byTable ? now.rowTitles : now.groupNames)[i]; if (is !== was) renames[tableKey(s)] = is; });
    const fixed = byTable ? [built.groupNames, now.groupNames, 'Group'] : [dataRows.map((x) => x[1]), now.rowTitles, 'Row'];
    fixed[0].forEach((was, i) => { if (fixed[1][i] !== was) edits.push(fixed[2] + ' ' + quoted(was) + ' renamed ' + quoted(fixed[1][i])); });
    dataRows.forEach(([r], i) => r.forEach((a, k) => {
      const b = now.rows[i][k];
      if (a !== b) edits.push(now.rowTitles[i] + ', ' + now.groupNames[Math.floor(k / built.nsub)] + ', replicate ' + (k % built.nsub + 1) + ': ' + (a === '' ? 'added ' + b : b === '' ? 'removed ' + a : a + ' \u2192 ' + b));
    }));
    return { edits, renames };
  }

  // One sentence for a figure legend ('' without a valid record).
  function sentence(rec) {
    return rec && Array.isArray(rec.sources) && rec.sources.length > 1 ? 'Data of ' + list(rec.sources.map((s) => quoted(s.name))) + ' are shown together' : '';
  }

  // The "Your data" answers a combined table starts with (table.design, project version 26): a copy of
  // the sources' answers when every source table has the same ones, otherwise none (the defaults).
  function sharedDesign(tables) {
    const keyOf = (t) => {
      const d = t && t.design && typeof t.design === 'object' ? t.design : {};
      return JSON.stringify({ normalEvidence: d.normalEvidence || null, unit: d.unit || null });
    };
    const list = tables || [];
    if (!list.length || list.some((t) => keyOf(t) !== keyOf(list[0])) || !list[0].design) return null;
    return Object.assign({}, list[0].design);
  }

  return { kind, refusal, source, exchange, labels, autoName, sameGroups, sharedNames, available, defaults, tableLabels, tableKey, build, record, changes, missing, freshSources, signature, status,
    updateRefusal, shape, handEdits, sentence, list, sharedDesign };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = CombineData;
