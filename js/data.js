/*
 * data.js — Data model, clipboard/CSV parsing, and sample datasets.
 * Pure data logic (no DOM). Exposes global `DataLib`.
 */
const DataLib = (function () {
  'use strict';
  let _uid = 1;
  const uid = (p) => p + Date.now().toString(36) + '_' + (_uid++);

  class DataTable {
    constructor(type = 'column', name) {
      this.id = uid('tbl_');
      this.type = type; // 'column' | 'xy' | 'survival'
      this.name = name || defaultName(type);
      this.notes = ''; // free-text notes for this dataset (shown beside the sheet)
      this.columns = [];
      this.rows = [];
      // Prism-style row titles: one free-text label per row, shown as the leftmost
      // "Sample ID" column of Column/XY/Survival sheets. Never part of an analysis.
      this.sampleIds = [];
      if (type === 'column') this.setColumns(['Group A', 'Group B']);
      else if (type === 'xy') this.setColumns(['X', 'Y']);
      else if (type === 'survival') this.setColumns(['Time', 'Status', 'Group']);
      else if (type === 'grouped') { this.groupNames = ['Group A', 'Group B']; this.nsub = 3; this.rowTitles = []; }
      this.ensureRows(type === 'grouped' ? 4 : 8);
    }

    // ----- grouped (two-way) helpers -----
    width() { return this.type === 'grouped' ? this.groupNames.length * this.nsub : this.columns.length; }
    addGroup(name) {
      this.groupNames.push(name || ('Group ' + String.fromCharCode(65 + this.groupNames.length)));
      this.rows.forEach((r) => { for (let s = 0; s < this.nsub; s++) r.push(''); });
    }
    removeGroup(i) {
      if (this.groupNames.length <= 2) return;
      this.groupNames.splice(i, 1);
      this.rows.forEach((r) => r.splice(i * this.nsub, this.nsub));
    }
    // Move column group `from` to place `to`, with its replicate subcolumns.
    moveGroup(from, to) {
      const g = this.groupNames.length, n = this.nsub;
      if (!placesIn(g, from, to)) return;
      moveItem(this.groupNames, from, to);
      this.rows = this.rows.map((r) => {
        const blocks = Array.from({ length: g }, (_, gi) => Array.from({ length: n }, (_, s) => (r[gi * n + s] == null ? '' : r[gi * n + s])));
        moveItem(blocks, from, to);
        return blocks.flat().concat(r.slice(g * n));
      });
    }
    // Move row `from` (a level of the row factor) to place `to`, with its title. A row without a title is
    // named by its place ("Row 3"), so the rows that change place are given the names they had.
    moveRow(from, to) {
      const n = this.rows.length;
      if (this.type !== 'grouped' || !placesIn(n, from, to)) return;
      while (this.rowTitles.length < n) this.rowTitles.push('');
      for (let ri = Math.min(from, to); ri <= Math.max(from, to); ri++) if (!String(this.rowTitles[ri] == null ? '' : this.rowTitles[ri]).trim()) this.rowTitles[ri] = 'Row ' + (ri + 1);
      moveItem(this.rowTitles, from, to);
      moveItem(this.rows, from, to);
    }
    addReplicate() {
      const g = this.groupNames.length, old = this.nsub;
      this.rows = this.rows.map((row) => { const nr = []; for (let gi = 0; gi < g; gi++) { for (let s = 0; s < old; s++) nr.push(row[gi * old + s]); nr.push(''); } return nr; });
      this.nsub = old + 1;
    }
    // {rowNames, colNames, cells[i][j] = numeric replicates}; only rows with data
    cellsMatrix() {
      const g = this.groupNames.length, n = this.nsub;
      const rowIdx = [];
      this.rows.forEach((row, ri) => { if (row.some((v) => v !== '' && v != null && !Number.isNaN(Number(v)))) rowIdx.push(ri); });
      const cells = rowIdx.map((ri) => {
        const row = this.rows[ri];
        return this.groupNames.map((_, gi) => {
          const vals = [];
          for (let s = 0; s < n; s++) { const v = row[gi * n + s]; if (v !== '' && v != null && !Number.isNaN(Number(v))) vals.push(Number(v)); }
          return vals;
        });
      });
      const rowNames = rowIdx.map((ri) => (this.rowTitles[ri] && String(this.rowTitles[ri]).trim()) || ('Row ' + (ri + 1)));
      return { rowNames, colNames: this.groupNames.slice(), cells };
    }

    // The same rows as cellsMatrix(), keeping each value's subcolumn position
    // (grid[i][j][s] = number or null), so a repeated-measures analysis can tell which
    // values belong to one subject.
    subcolumnGrid() {
      const n = this.nsub, rowIdx = [];
      const numeric = (v) => v !== '' && v != null && !Number.isNaN(Number(v));
      this.rows.forEach((row, ri) => { if (row.some(numeric)) rowIdx.push(ri); });
      const grid = rowIdx.map((ri) => this.groupNames.map((_, gi) => Array.from({ length: n }, (_, s) => { const v = this.rows[ri][gi * n + s]; return numeric(v) ? Number(v) : null; })));
      const rowNames = rowIdx.map((ri) => (this.rowTitles[ri] && String(this.rowTitles[ri]).trim()) || ('Row ' + (ri + 1)));
      // rowIndex[i] is the sheet row behind grid[i], so a choice made for a row
      // stays with that row when a blank row elsewhere gains or loses data.
      return { rowNames, colNames: this.groupNames.slice(), nsub: n, grid, rowIndex: rowIdx };
    }

    // ----- sample IDs (row titles) -----
    // Grouped sheets use rowTitles as their row factor instead, so they have no ID column.
    hasSampleIdColumn() { return this.type !== 'grouped'; }
    getSampleId(r) { const v = this.sampleIds[r]; return v == null ? '' : String(v); }
    setSampleId(r, v) {
      while (this.rows.length <= r) this.addRow();
      while (this.sampleIds.length < r) this.sampleIds.push('');
      this.sampleIds[r] = v == null ? '' : String(v);
    }
    // One label per row (blank where none was entered).
    sampleIdList() { return this.rows.map((_, r) => this.getSampleId(r)); }
    hasSampleIds() { return this.sampleIds.some((v) => v != null && String(v).trim() !== ''); }
    // groups(), plus each group's sample IDs aligned with its values, so a plotted
    // point can name its row. Blank cells are skipped by groups(), so value index
    // != row index. Groups carry no `ids` when the table has no sample IDs.
    labeledGroups() {
      const gs = this.groups();
      if (!this.hasSampleIds()) return gs;
      let k = 0;
      this.columns.forEach((_, c) => {
        const ids = [];
        this.rawColumn(c).forEach((v, r) => { if (v !== '' && !Number.isNaN(Number(v))) ids.push(this.getSampleId(r).trim()); });
        if (ids.length) gs[k++].ids = ids;
      });
      return gs;
    }

    // Swap rows and columns of the data (Excel-style transpose). As in Prism,
    // sample IDs (row titles) become column names and column names become sample IDs.
    transpose() {
      if (this.type === 'grouped') { this._transposeGrouped(); return; }
      const nC = this.columns.length;
      let nR = 0;
      for (let r = 0; r < this.rows.length; r++) if (this.rows[r].some((v) => String(v).trim() !== '') || this.getSampleId(r).trim() !== '') nR = r + 1;
      const newColCount = Math.max(1, nR);
      const get = (r, c) => (this.rows[r] && this.rows[r][c] != null ? this.rows[r][c] : '');
      const names = [];
      for (let i = 0; i < newColCount; i++) names.push(this.getSampleId(i).trim() || (this.type === 'xy' ? (i === 0 ? 'X' : 'Y' + i) : 'Group ' + String.fromCharCode(65 + i)));
      const newIds = this.columns.map((c) => c.name);
      const newRows = [];
      for (let c = 0; c < nC; c++) { const row = []; for (let r = 0; r < newColCount; r++) row.push(get(r, c)); newRows.push(row); }
      this.setColumns(names);
      this.rows = newRows;
      this.sampleIds = newIds;
      this.ensureRows(Math.max(8, newRows.length));
    }
    // Grouped transpose = swap the row factor and the column (group) factor.
    _transposeGrouped() {
      const cm = this.cellsMatrix();
      if (!cm.cells.length) return;
      let nsub = 1;
      cm.cells.forEach((row) => row.forEach((c) => { if (c.length > nsub) nsub = c.length; }));
      const newRowNames = cm.colNames.slice();     // old groups become rows
      const newColNames = cm.rowNames.slice();      // old rows become groups
      const newCells = cm.colNames.map((_, J) => cm.rowNames.map((_, I) => cm.cells[I][J]));
      this.groupNames = newColNames;
      this.rowTitles = newRowNames;
      this.nsub = nsub;
      this.rows = newRowNames.map((_, i) => {
        const flat = [];
        newColNames.forEach((_, j) => { const reps = newCells[i][j] || []; for (let s = 0; s < nsub; s++) flat.push(reps[s] != null ? String(reps[s]) : ''); });
        return flat;
      });
      this.ensureRows(Math.max(2, this.rows.length));
    }

    setColumns(names) {
      this.columns = names.map((n, i) => ({ name: n, role: roleFor(this.type, i) }));
    }
    addColumn(name) {
      const i = this.columns.length;
      this.columns.push({ name: name || nextColName(this), role: roleFor(this.type, i) });
      this.rows.forEach((r) => r.push(''));
    }
    removeColumn(i) {
      if (this.columns.length <= 1) return;
      this.columns.splice(i, 1);
      this.rows.forEach((r) => r.splice(i, 1));
      // reassign XY/survival roles by position
      this.columns.forEach((c, idx) => { c.role = roleFor(this.type, idx); });
    }
    // Move column `from` to place `to` (a Column table's group), with its values and its id.
    moveColumn(from, to) {
      const n = this.columns.length;
      if (!placesIn(n, from, to)) return;
      moveItem(this.columns, from, to);
      this.rows.forEach((r) => { while (r.length < n) r.push(''); moveItem(r, from, to); });
      this.columns.forEach((c, idx) => { c.role = roleFor(this.type, idx); });
    }
    addRow() {
      if (this.type === 'grouped') { this.rows.push(new Array(this.width()).fill('')); this.rowTitles.push('Row ' + this.rows.length); }
      else {
        this.rows.push(new Array(this.columns.length).fill(''));
        while (this.sampleIds.length < this.rows.length) this.sampleIds.push('');
      }
    }
    ensureRows(n) { while (this.rows.length < n) this.addRow(); }
    ensureSize(r, c) {
      while (this.columns.length < c) this.addColumn();
      while (this.rows.length < r) this.addRow();
    }
    setCell(r, c, v) {
      if (this.type === 'grouped') { while (this.rows.length <= r) this.addRow(); if (c < this.width()) this.rows[r][c] = v; return; }
      this.ensureSize(r + 1, c + 1); this.rows[r][c] = v;
    }
    getCell(r, c) { return (this.rows[r] && this.rows[r][c] != null) ? this.rows[r][c] : ''; }

    // raw values of a column (strings), trimmed
    rawColumn(c) { return this.rows.map((r) => (r[c] == null ? '' : String(r[c]).trim())); }
    // numeric values (filtered)
    numColumn(c) {
      return this.rawColumn(c).filter((v) => v !== '' && !Number.isNaN(Number(v))).map(Number);
    }
    // is this column entirely non-numeric (categorical)?
    isCategorical(c) {
      const vals = this.rawColumn(c).filter((v) => v !== '');
      if (!vals.length) return false;
      return vals.some((v) => Number.isNaN(Number(v)));
    }
    hasData() { return this.rows.some((r) => r.some((v) => String(v).trim() !== '')); }

    // groups for column-type analyses: [{name, values:[...]}]
    groups() {
      return this.columns.map((c, i) => ({ name: c.name, values: this.numColumn(i) }))
        .filter((g) => g.values.length > 0);
    }
    // survival rows: [{time, event, group}]
    survivalRows() {
      const ti = this.columns.findIndex((c) => c.role === 'time');
      const si = this.columns.findIndex((c) => c.role === 'event');
      const gi = this.columns.findIndex((c) => c.role === 'group');
      const out = [];
      this.rows.forEach((r) => {
        const t = r[ti];
        if (t === '' || t == null || Number.isNaN(Number(t))) return;
        out.push({
          time: Number(t),
          event: si >= 0 ? (Number(r[si]) ? 1 : 0) : 1,
          group: gi >= 0 && String(r[gi]).trim() !== '' ? String(r[gi]).trim() : 'All',
        });
      });
      return out;
    }
  }

  // Two different places of a list of n items, and moving an item from one to the other.
  const placesIn = (n, from, to) => Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to >= 0 && from < n && to < n && from !== to;
  function moveItem(list, from, to) { const x = list.splice(from, 1)[0]; list.splice(to, 0, x); }

  function roleFor(type, i) {
    if (type === 'xy') return i === 0 ? 'x' : 'y';
    if (type === 'survival') return ['time', 'event', 'group'][i] || 'extra';
    return 'group';
  }
  function defaultName(type) {
    return { column: 'Column data', xy: 'XY data', survival: 'Survival data', grouped: 'Grouped data' }[type] || 'Data';
  }
  function nextColName(t) {
    if (t.type === 'column') return 'Group ' + String.fromCharCode(65 + t.columns.length);
    if (t.type === 'xy') return 'Y' + t.columns.length;
    return 'Col ' + (t.columns.length + 1);
  }

  // ---------- clipboard / CSV parsing ----------
  // A quoted cell may hold the separator, a doubled quote or a line break: Excel quotes such cells when it
  // copies or saves them. A line break inside a cell becomes a space, as a cell holds one line. Text without
  // quotes, and text whose quotes are not closed, is read as before: line by line, each line at the separator.
  function parseDelimited(text) {
    text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    // Line breaks at the end are dropped, counted by hand: /\n+$/ is tried again from every line break of a long run
    // of blank lines in the middle, so its time grows with the square of the run.
    let end = text.length;
    while (end > 0 && text[end - 1] === '\n') end--;
    text = text.slice(0, end);
    if (!text.trim()) return { rows: [] };
    const lines = text.split('\n');
    const delim = detectDelimiter(lines);
    const quoted = text.includes('"') ? (delim === ',' ? csvRows(text) : quotedFieldRows(text, delim)) : null;
    const rows = quoted || lines.map((line) => splitLine(line, delim));
    const maxCols = Math.max(...rows.map((r) => r.length));
    rows.forEach((r) => { while (r.length < maxCols) r.push(''); });
    return { rows, delim };
  }
  function detectDelimiter(lines) {
    const sample = lines.slice(0, 5).join('\n');
    const tabs = (sample.match(/\t/g) || []).length;
    const commas = (sample.match(/,/g) || []).length;
    const semis = (sample.match(/;/g) || []).length;
    if (tabs >= commas && tabs >= semis && tabs > 0) return '\t';
    if (semis > commas) return ';';
    return tabs > 0 ? '\t' : ',';
  }
  function splitLine(line, delim) {
    if (delim !== ',') return line.split(delim).map((s) => s.trim());
    // CSV with quote handling
    const out = []; let cur = ''; let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }
  // A finished cell, trimmed; line breaks (only a quoted cell has them) and the spaces around them become one space.
  // Split and trimmed by hand: a pattern such as / *\n/ is tried again from every space of a run that has no line
  // break after it, so its time grows with the square of the run, and a file of a few megabytes would freeze the app.
  function cellText(cur) {
    if (!cur.includes('\n')) return cur.trim();
    const parts = cur.split('\n'), last = parts.length - 1;
    return parts.map((part, i) => {
      let a = 0, b = part.length;
      if (i > 0) while (a < b && part[a] === ' ') a++;
      if (i < last) while (b > a && part[b - 1] === ' ') b--;
      return part.slice(a, b);
    }).filter((part) => part !== '').join(' ').trim();
  }
  // Comma-separated text read whole: quotes work as in splitLine, and a line break inside quotes stays in its
  // cell when the quote began the cell. A quote inside a cell (12" for inches) ends with its line, as before, so two
  // such cells never pull the lines between them into one cell. null when a cell's opening quote is never closed.
  function csvRows(text) {
    // blank: the cell so far holds only white space. Kept as the cell grows, so that a quote never reads the cell again.
    const rows = []; let row = [], cur = '', q = false, began = false, blank = true;
    const add = (s) => { cur += s; if (blank && s.trim() !== '') blank = false; };
    const endCell = () => { row.push(cellText(cur)); cur = ''; blank = true; };
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q && ch === '\n' && !began) q = false; // and the line break ends the cell and the row below
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { add('"'); i++; }
        else if (ch === '"') q = false;
        else add(ch);
      } else if (ch === '"') { q = true; began = blank; }
      else if (ch === ',') endCell();
      else if (ch === '\n') { endCell(); rows.push(row); row = []; }
      else add(ch);
    }
    if (q && began) return null;
    endCell(); rows.push(row);
    return rows;
  }
  // Tab- or semicolon-separated text read whole: a cell that starts with a quote runs to the quote before the
  // separator, a line break or the end (spaces may follow it), and "" in it is one quote. Any other quote is
  // just a character, as before. null when a quoted cell is never closed.
  function quotedFieldRows(text, delim) {
    const rows = [], n = text.length; let row = [], i = 0;
    const endsCell = (k) => { while (text[k] === ' ') k++; return k === n || text[k] === delim || text[k] === '\n' ? k : -1; };
    for (;;) {
      let cur = '';
      if (text[i] === '"') {
        let j = i + 1, close = -1;
        while (j < n) {
          if (text[j] === '"' && text[j + 1] === '"') { cur += '"'; j += 2; continue; }
          if (text[j] === '"' && (close = endsCell(j + 1)) >= 0) break;
          cur += text[j++];
        }
        if (close < 0) return null;
        i = close;
      } else {
        while (i < n && text[i] !== delim && text[i] !== '\n') cur += text[i++];
      }
      row.push(cellText(cur));
      if (i >= n) { rows.push(row); return rows; }
      if (text[i] === '\n') { rows.push(row); row = []; }
      i++;
    }
  }

  function looksLikeHeader(row) {
    return row.some((v) => v !== '' && Number.isNaN(Number(v)));
  }

  function tableFromParsed(parsed, type, useHeader) {
    const rows = parsed.rows.slice();
    let header = null;
    if (useHeader && rows.length) header = rows.shift();
    const ncol = Math.max(header ? header.length : 0, ...rows.map((r) => r.length), 1);
    const t = new DataTable(type);
    t.columns = [];
    for (let i = 0; i < ncol; i++) {
      const nm = header && header[i] ? header[i] : nextColNameStatic(type, i);
      t.columns.push({ name: nm, role: roleFor(type, i) });
    }
    t.rows = rows.map((r) => { const rr = r.slice(0, ncol); while (rr.length < ncol) rr.push(''); return rr; });
    t.ensureRows(Math.max(8, t.rows.length + 2));
    return t;
  }
  function groupedFromParsed(parsed, useHeader, reps) {
    reps = Math.max(1, reps || 3);
    const rows = parsed.rows.slice();
    let header = null;
    if (useHeader && rows.length) header = rows.shift();
    const totalCols = Math.max(header ? header.length : 0, ...rows.map((r) => r.length), 2);
    const dataCols = totalCols - 1; // first column holds row titles
    const g = Math.max(1, Math.ceil(dataCols / reps));
    const t = new DataTable('grouped');
    t.nsub = reps;
    t.groupNames = [];
    for (let gi = 0; gi < g; gi++) { const hc = header && header[1 + gi * reps]; t.groupNames.push(hc && String(hc).trim() ? String(hc).trim() : 'Group ' + String.fromCharCode(65 + gi)); }
    t.rowTitles = [];
    t.rows = rows.map((r) => {
      t.rowTitles.push(r[0] != null ? String(r[0]) : '');
      const flat = []; for (let c = 0; c < g * reps; c++) flat.push(r[1 + c] != null ? String(r[1 + c]) : '');
      return flat;
    });
    t.ensureRows(Math.max(2, t.rows.length));
    return t;
  }
  function nextColNameStatic(type, i) {
    if (type === 'xy') return i === 0 ? 'X' : 'Y' + i;
    if (type === 'survival') return ['Time', 'Status', 'Group'][i] || 'Col ' + (i + 1);
    return 'Group ' + String.fromCharCode(65 + i);
  }

  // ---------- sample datasets ----------
  function sample(key) {
    const mk = (type, cols, data, name) => {
      const t = new DataTable(type);
      t.name = name;
      t.columns = cols.map((c, i) => ({ name: c, role: roleFor(type, i) }));
      t.rows = data.map((r) => r.map((v) => (v == null ? '' : String(v))));
      t.ensureRows(t.rows.length + 2);
      return t;
    };
    if (key === 'twogroups') {
      return mk('column', ['Control', 'Treated'], [
        [5.1, 6.1], [4.9, 6.3], [6.2, 5.9], [5.7, 6.8], [5.5, 6.5],
        [6.0, 7.0], [5.8, 6.2], [5.4, 6.6], [5.9, 6.9], [5.6, 6.4],
      ], 'Enzyme activity: Control vs Treated');
    }
    if (key === 'threegroups') {
      return mk('column', ['Placebo', 'Low dose', 'High dose'], [
        [22, 30, 26], [24, 28, 25], [21, 31, 27], [25, 27, 24], [23, 29, 28],
        [20, 32, 26], [24, 30, 25], [22, 28, 27],
      ], 'Tumor volume: three treatments');
    }
    if (key === 'xy') {
      return mk('xy', ['Dose (mg)', 'Response'], [
        [0, 2.1], [1, 3.9], [2, 6.2], [3, 7.8], [4, 10.1],
        [5, 12.2], [6, 13.8], [7, 16.1], [8, 18.0], [9, 19.7],
      ], 'Dose–response relationship');
    }
    if (key === 'outlier') {
      return mk('column', ['Measurement'], [
        [199.31], [199.53], [200.19], [200.82], [201.92],
        [201.95], [202.18], [245.57], [200.4], [201.1],
      ], 'Replicate measurements (contains an outlier)');
    }
    if (key === 'survival') {
      const rows = [];
      const sixMP = [[6, 1], [6, 1], [6, 1], [6, 0], [7, 1], [9, 0], [10, 1], [10, 0], [11, 0], [13, 1], [16, 1], [17, 0], [19, 0], [20, 0], [22, 1], [23, 1], [25, 0], [32, 0], [32, 0], [34, 0], [35, 0]];
      const placebo = [[1, 1], [1, 1], [2, 1], [2, 1], [3, 1], [4, 1], [4, 1], [5, 1], [5, 1], [8, 1], [8, 1], [8, 1], [8, 1], [11, 1], [11, 1], [12, 1], [12, 1], [15, 1], [17, 1], [22, 1], [23, 1]];
      sixMP.forEach(([t, e]) => rows.push([t, e, '6-MP']));
      placebo.forEach(([t, e]) => rows.push([t, e, 'Placebo']));
      return mk('survival', ['Time (weeks)', 'Status', 'Group'], rows, 'Leukemia remission (6-MP vs placebo)');
    }
    if (key === 'paired') {
      return mk('column', ['Before', 'After'], [
        [120, 115], [132, 128], [125, 120], [140, 138], [128, 122],
        [135, 130], [122, 119], [130, 127], [138, 133], [126, 121],
      ], 'Blood pressure: before vs after (paired)');
    }
    if (key === 'grouped') {
      const t = new DataTable('grouped');
      t.name = 'Bacterial load: genotype × infection';
      t.groupNames = ['WT', 'RAGKO'];
      t.nsub = 6;
      t.rowTitles = ['Pre-infection', 'Post-infection'];
      const data = [
        [4.6, 4.4, 4.7, 4.5, 4.3, 4.8, 4.4, 4.6, 4.5, 4.7, 4.3, 4.5],  // Pre: WT reps | RAGKO reps
        [4.1, 4.3, 4.0, 4.2, 4.4, 4.1, 5.7, 5.9, 5.6, 6.0, 5.8, 5.5],  // Post
      ];
      t.rows = data.map((r) => r.map(String));
      t.ensureRows(t.rows.length + 1);
      return t;
    }
    return null;
  }

  const sampleList = [
    { key: 'twogroups', label: 'Two groups (t test / Mann-Whitney)', type: 'column' },
    { key: 'paired', label: 'Paired before–after', type: 'column' },
    { key: 'threegroups', label: 'Three groups (ANOVA / Kruskal-Wallis)', type: 'column' },
    { key: 'grouped', label: 'Grouped: two factors (two-way ANOVA)', type: 'grouped' },
    { key: 'xy', label: 'XY dose–response (regression)', type: 'xy' },
    { key: 'outlier', label: 'Data with an outlier (Grubbs)', type: 'column' },
    { key: 'survival', label: 'Survival curves (Kaplan-Meier)', type: 'survival' },
  ];

  // The record of an outlier removed to make this table (project version 15):
  // { sourceTableId, sourceName, test: 'grubbs', iterative, alpha, removed: [{ group, value, G, Gcrit, p, n, sampleId? }] }.
  // A fresh copy when well formed, otherwise null (a damaged record is dropped, not repaired).
  function outlierRemoval(o) {
    const fin = Number.isFinite;
    if (!o || typeof o !== 'object' || typeof o.sourceTableId !== 'string' || typeof o.sourceName !== 'string' || o.test !== 'grubbs' ||
      typeof o.iterative !== 'boolean' || !fin(o.alpha) || !Array.isArray(o.removed) || !o.removed.length) return null;
    const removed = o.removed.map((r) => (r && typeof r === 'object' && typeof r.group === 'string' && [r.value, r.G, r.Gcrit, r.p].every(fin) && Number.isInteger(r.n) &&
      (r.sampleId === undefined || typeof r.sampleId === 'string')
      ? Object.assign({ group: r.group, value: r.value, G: r.G, Gcrit: r.Gcrit, p: r.p, n: r.n }, r.sampleId !== undefined ? { sampleId: r.sampleId } : {}) : null));
    if (removed.includes(null)) return null;
    return { sourceTableId: o.sourceTableId, sourceName: o.sourceName, test: 'grubbs', iterative: o.iterative, alpha: o.alpha, removed };
  }

  // The record of the tables combined to make this table (project version 20; Grouped sources, version 25):
  // { sources: [{ tableId, name, columns: [names], cells: [[cell text per column]] }], arrangement: 'side' | 'grouped',
  //   sameNames: 'separate' | 'pool', xAxis: 'groups' | 'tables', names: { key: name }, order: [keys] | null,
  //   at: 'YYYY-MM-DD', updated?: true, kept?: text }.
  // Tables combined from Grouped tables have arrangement 'addGroups' | 'addRows' and Grouped sources
  // { tableId, name, type: 'grouped', groupNames, rowTitles, nsub, rows: [[groupNames.length * nsub cell texts]] }.
  // `sources` holds each table as it was when this one was made or last updated (js/combine.js).
  // A fresh copy when well formed, otherwise null (a damaged record is dropped, not repaired).
  function combinedFrom(o) {
    const str = (v) => typeof v === 'string', strs = (a) => Array.isArray(a) && a.every(str);
    if (!o || typeof o !== 'object' || !Array.isArray(o.sources) || o.sources.length < 2 || !['side', 'grouped', 'addGroups', 'addRows'].includes(o.arrangement) ||
      !['separate', 'pool'].includes(o.sameNames) || !['groups', 'tables'].includes(o.xAxis) || !str(o.at) ||
      !o.names || typeof o.names !== 'object' || Array.isArray(o.names) || !Object.values(o.names).every(str) || !(o.order === null || strs(o.order)) ||
      !(o.updated === undefined || o.updated === true) || !(o.kept === undefined || str(o.kept))) return null;
    const grouped = o.arrangement === 'addGroups' || o.arrangement === 'addRows';
    const named = (s) => s && typeof s === 'object' && str(s.tableId) && str(s.name);
    const sources = o.sources.map((s) => (!named(s) ? null
      : grouped ? (s.type === 'grouped' && strs(s.groupNames) && strs(s.rowTitles) && Number.isInteger(s.nsub) && s.nsub > 0 && Array.isArray(s.rows) &&
        s.rows.length === s.rowTitles.length && s.rows.every((r) => strs(r) && r.length === s.groupNames.length * s.nsub)
        ? { tableId: s.tableId, name: s.name, type: 'grouped', groupNames: s.groupNames.slice(), rowTitles: s.rowTitles.slice(), nsub: s.nsub, rows: s.rows.map((r) => r.slice()) } : null)
      : (strs(s.columns) && Array.isArray(s.cells) && s.cells.length === s.columns.length && s.cells.every(strs)
        ? { tableId: s.tableId, name: s.name, columns: s.columns.slice(), cells: s.cells.map((c) => c.slice()) } : null)));
    if (sources.includes(null) || new Set(sources.map((s) => s.tableId)).size !== sources.length) return null;
    return Object.assign({ sources, arrangement: o.arrangement, sameNames: o.sameNames, xAxis: o.xAxis, names: Object.assign({}, o.names),
      order: o.order === null ? null : o.order.slice(), at: o.at }, o.updated ? { updated: true } : {}, o.kept !== undefined ? { kept: o.kept } : {});
  }

  // The record of the table this one holds the logarithms of (project version 29):
  // { sourceTableId, base: 'log10' | 'ln' | 'log2', axes?: ['x'] | ['y'] | ['x', 'y'] } (axes: XY tables).
  // The values are rebuilt from that table whenever it changes (js/log-transform.js). A fresh copy
  // when well formed, otherwise null (a damaged record is dropped: the table keeps its values).
  function logOf(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o) || typeof o.sourceTableId !== 'string' || !o.sourceTableId ||
      !['log10', 'ln', 'log2'].includes(o.base)) return null;
    if (o.axes !== undefined && !(Array.isArray(o.axes) && o.axes.length >= 1 && o.axes.length <= 2 &&
      o.axes.every((a) => a === 'x' || a === 'y') && new Set(o.axes).size === o.axes.length)) return null;
    return Object.assign({ sourceTableId: o.sourceTableId, base: o.base }, o.axes ? { axes: o.axes.slice() } : {});
  }

  // The table's two answers from the "Your data" panel (project version 26): { normalEvidence:
  // 'normal' | 'lognormal', unit: 'several' }, only the answers that differ from the defaults (Not
  // sure, one independent animal). A fresh copy, or null when nothing valid differs (a table at the
  // defaults saves no key).
  const DESIGN_VALUES = { normalEvidence: ['normal', 'lognormal'], unit: ['several'] };
  function design(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const out = {};
    Object.keys(DESIGN_VALUES).forEach((k) => { if (DESIGN_VALUES[k].includes(o[k])) out[k] = o[k]; });
    return Object.keys(out).length ? out : null;
  }

  function fromJSON(o) {
    const t = new DataTable(o.type || 'column');
    t.id = o.id || uid('tbl_');
    t.name = o.name;
    t.type = o.type;
    t.notes = o.notes || '';
    const removal = outlierRemoval(o.outlierRemoval);
    if (removal) t.outlierRemoval = removal;
    const combined = combinedFrom(o.combinedFrom);
    if (combined) t.combinedFrom = combined;
    const answers = design(o.design);
    if (answers) t.design = answers;
    const log = logOf(o.logOf);
    if (log) t.logOf = log;
    // Projects saved before sample IDs existed have no field: every row is unlabeled.
    t.sampleIds = Array.isArray(o.sampleIds) ? o.sampleIds.map((v) => (v == null ? '' : String(v))) : [];
    if (o.type === 'grouped') {
      t.groupNames = o.groupNames || ['Group A', 'Group B'];
      t.nsub = o.nsub || 3;
      t.rowTitles = o.rowTitles || [];
      t.columns = [];
      t.rows = (o.rows || []).map((r) => r.slice());
      if (!t.rows.length) t.ensureRows(4);
      return t;
    }
    // A column an analysis refers to carries an id (project version 22); no two columns share one.
    const ids = new Set();
    t.columns = (o.columns || []).map((c) => {
      const column = { name: c.name, role: c.role };
      if (typeof c.id === 'string' && c.id && !ids.has(c.id)) { column.id = c.id; ids.add(c.id); }
      return column;
    });
    t.rows = (o.rows || []).map((r) => r.slice());
    if (!t.rows.length) t.ensureRows(8);
    return t;
  }

  return { DataTable, parseDelimited, looksLikeHeader, tableFromParsed, groupedFromParsed, sample, sampleList, roleFor, fromJSON, outlierRemoval, combinedFrom, design, logOf };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = DataLib;
