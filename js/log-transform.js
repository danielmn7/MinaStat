/*
 * log-transform.js — Log transform: a table holding the logarithm of each value of another table
 * (project version 29). The log table sits under its original in the sidebar and follows it: it is
 * rebuilt from the original whenever the original changes, and cannot be edited itself.
 * Pure rules (no DOM). Exposes global `LogTransform`.
 * Decision: .hermes/verification/task1-log-transform/log-transform-decision.md
 *
 *   LogTransform.BASES                       log10 (default), ln, log2
 *   LogTransform.refusal(table)              why a table cannot be log-transformed, or null
 *   LogTransform.settings(table, o)          { base, axes? } (axes: XY tables, default ['y'])
 *   LogTransform.build(source, settings)     { rows, skipped: [{ r, c, value, why }] }
 *   LogTransform.apply(source, child)        make `child` follow `source`; returns the skipped cells
 *   LogTransform.record(source, settings)    the saved record: { sourceTableId, base, axes? }
 *   LogTransform.defaultName / shortLabel / display / describe / whyWords / childrenOf
 */
const LogTransform = (function () {
  'use strict';

  const BASES = {
    log10: { label: 'log10', pretty: 'log₁₀', fn: Math.log10, desc: 'base 10, the usual choice (concentrations, titers, cell counts)' },
    ln: { label: 'ln', pretty: 'ln', fn: Math.log, desc: 'natural logarithm (base e)' },
    log2: { label: 'log2', pretty: 'log₂', fn: Math.log2, desc: 'base 2: one unit is a doubling (fold changes, expression)' },
  };
  const AXES = ['x', 'y'];

  function refusal(table) {
    if (!table) return 'Open a table first.';
    if (table.logOf) return 'This table already holds logarithms.';
    if (table.type === 'survival') return 'Survival tables hold times and events; a log transform does not apply.';
    if (typeof table.hasData === 'function' && !table.hasData()) return 'This table has no values yet.';
    return null;
  }

  // The base, and for an XY table which of its X and Y values are transformed (at least one; Y by default).
  function settings(table, o) {
    const src = o && typeof o === 'object' ? o : {};
    const base = Object.prototype.hasOwnProperty.call(BASES, src.base) ? src.base : 'log10';
    if (!table || table.type !== 'xy') return { base };
    const axes = Array.isArray(src.axes) ? AXES.filter((a) => src.axes.includes(a)) : ['y'];
    return { base, axes: axes.length ? axes : ['y'] };
  }

  // Which columns hold values to transform: every cell of a Column or Grouped table; an XY table's
  // X column and/or Y columns as chosen. (A Survival table gives no values at all: build().)
  function transformed(table, s) {
    if (table.type !== 'xy') return () => true;
    const roles = (table.columns || []).map((col) => (col.role === 'x' ? 'x' : 'y'));
    return (c) => s.axes.includes(roles[c]);
  }

  // One cell. A blank stays blank and text (a label such as "n.d.") is copied; a positive number
  // becomes its logarithm, kept to full precision as text; zero and negative numbers have none and
  // become blank (`why` says which).
  function cell(v, base) {
    const text = v == null ? '' : String(v);
    if (text.trim() === '') return { text: '' };
    const x = Number(text.trim());
    if (Number.isNaN(x)) return { text };
    if (x === 0) return { text: '', why: 'zero' };
    if (x < 0) return { text: '', why: 'negative' };
    if (!Number.isFinite(x)) return { text: '', why: 'infinite' };
    return { text: String(BASES[base].fn(x)) };
  }

  function build(source, s) {
    const on = transformed(source, s), skipped = [], none = source.type === 'survival';
    const rows = (source.rows || []).map((row, r) => row.map((v, c) => {
      if (none) return '';
      if (!on(c)) return v == null ? '' : String(v);
      const out = cell(v, s.base);
      if (out.why) skipped.push({ r, c, value: String(v).trim(), why: out.why });
      return out.text;
    }));
    return { rows, skipped };
  }

  function record(source, s) {
    return Object.assign({ sourceTableId: source.id, base: s.base }, source.type === 'xy' ? { axes: s.axes.slice() } : {});
  }

  // Make `child` follow `source`: its type, columns (with their ids, so the child's analyses keep
  // meaning the same columns), column groups, row titles, sample IDs and the logarithms of its
  // values. The skipped cells are kept on the child as `_logSkipped` (never saved). A Survival
  // source gives a table with no values and `_logRefusal` saying why.
  function apply(source, child) {
    const prev = child.logOf || {}, s = settings(source, prev);
    const { rows, skipped } = build(source, s);
    child.type = source.type;
    child.rows = rows;
    child.sampleIds = (source.sampleIds || []).map((v) => (v == null ? '' : String(v)));
    if (source.type === 'grouped') {
      child.groupNames = source.groupNames.slice();
      child.nsub = source.nsub;
      child.rowTitles = (source.rowTitles || []).slice();
      child.columns = [];
    } else {
      child.columns = (source.columns || []).map((col) => Object.assign({ name: col.name, role: col.role }, col.id ? { id: col.id } : {}));
      delete child.groupNames; delete child.nsub; delete child.rowTitles;
    }
    // An XY table's choice of X and Y is kept while its original is another type, so it returns with it.
    child.logOf = Object.assign({ sourceTableId: source.id, base: s.base }, s.axes ? { axes: s.axes.slice() } : Array.isArray(prev.axes) ? { axes: prev.axes.slice() } : {});
    child._logSkipped = skipped;
    child._logRefusal = source.type === 'survival' ? refusal(source) : null;
    return skipped;
  }

  // "IL-6 level (log10)"; an XY table names the transformed values unless they are the Y values only.
  function defaultName(sourceName, s) {
    const axes = s.axes && s.axes.length === 2 ? ' X and Y' : s.axes && s.axes[0] === 'x' ? ' X' : '';
    return `${sourceName} (${BASES[s.base].label}${axes})`;
  }
  // The sidebar label of a log table under its original: the transform ("log10") while the table
  // keeps its default name, otherwise null (the sidebar then shows the name).
  function shortLabel(child, sourceName) {
    if (!child || !child.logOf) return null;
    const name = defaultName(sourceName, settings(child, child.logOf));
    return child.name === name ? name.slice(sourceName.length + 2, -1) : null;
  }
  // How the log table's sheet shows a stored value: a number to 4 decimals, anything else as it is.
  function display(v) {
    const text = v == null ? '' : String(v);
    if (text.trim() === '') return '';
    const x = Number(text);
    return Number.isFinite(x) ? x.toFixed(4) : text;
  }
  // Where a cell is, in words: "Vehicle row 3"; in a Grouped table "Day 3, WT replicate 2".
  function cellName(source, r, c) {
    if (source.type === 'grouped') {
      const n = source.nsub || 1, g = Math.floor(c / n);
      const row = (source.rowTitles && String(source.rowTitles[r] || '').trim()) || 'Row ' + (r + 1);
      return `${row}, ${source.groupNames[g]}${n > 1 ? ' replicate ' + ((c % n) + 1) : ''}`;
    }
    const col = source.columns && source.columns[c];
    return `${col ? col.name : 'Column ' + (c + 1)} row ${r + 1}`;
  }
  // "Vehicle row 3 (0), Drug A row 5 (−0.4)", and how many more past `max`.
  function describe(skipped, source, max = 6) {
    const shown = skipped.slice(0, max).map((x) => `${cellName(source, x.r, x.c)} (${x.value.replace(/^-/, '−')})`);
    return shown.join(', ') + (skipped.length > max ? `, and ${skipped.length - max} more` : '');
  }
  // Why the listed values have no logarithm, for the count sentence: "zero or negative", or with
  // "infinite" when a value is too large to be a number (1e400).
  function whyWords(skipped) { return skipped.some((x) => x.why === 'infinite') ? 'zero, negative or infinite' : 'zero or negative'; }
  // The log tables made from the table `id`, in table order.
  function childrenOf(tables, id) { return tables.filter((t) => t.logOf && t.logOf.sourceTableId === id); }

  return { BASES, refusal, settings, build, apply, record, defaultName, shortLabel, display, cellName, describe, whyWords, childrenOf };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = LogTransform;
