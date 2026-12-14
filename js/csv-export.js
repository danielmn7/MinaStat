/*
 * csv-export.js — CSV text for ⤓ CSV (result sheets and data tables). Pure, no DOM.
 * RFC 4180 quoting, CRLF line ends and a leading byte-order mark, so Excel reads
 * Šídák, η² and IFN-γ as UTF-8. Exposes global `CsvExport`.
 */
const CsvExport = (function () {
  'use strict';
  const BOM = '\uFEFF', EOL = '\r\n';

  // One field: quoted when it holds a quote, comma, CR or LF; inner quotes doubled.
  function field(v) {
    if (v == null) return '';
    const s = String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function line(cells) { return (cells || []).map(field).join(','); }
  function lines(rows) { return (rows || []).map(line); }
  // A whole file: BOM, then one CRLF-terminated line per row.
  function text(rows) { return BOM + lines(rows).map((l) => l + EOL).join(''); }

  // Several tables in one file: [{ title, head, rows }]. Each block is its title line (when it
  // has one), its header line (when it has one; an array of arrays gives several header lines),
  // then its rows; one empty line separates blocks.
  function blocks(list) {
    const out = [];
    (list || []).forEach((b, i) => {
      if (i) out.push([]);
      if (b.title != null && String(b.title) !== '') out.push([b.title]);
      const head = b.head && b.head.length ? (Array.isArray(b.head[0]) ? b.head : [b.head]) : [];
      head.forEach((h) => out.push(h));
      (b.rows || []).forEach((r) => out.push(r));
    });
    return text(out);
  }

  return { BOM, EOL, field, line, text, blocks };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = CsvExport;
