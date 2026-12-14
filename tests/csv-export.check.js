// CSV text for ⤓ CSV (js/csv-export.js): RFC 4180 quoting, a leading byte-order mark, CRLF line
// ends, empty and null fields, Unicode, and the blank line between the blocks of a result sheet.
// The CSV is also read back with the app's own parser (DataLib.parseDelimited, used by Import).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const D = require('../js/data.js');
const file = path.join(__dirname, '..', 'js', 'csv-export.js');
const CsvExport = fs.existsSync(file) ? require(file) : null;
let pass = 0;
function ok(name, condition) { assert.ok(condition, name); console.log('PASS', name); pass++; }
const has = (fn) => !!(CsvExport && typeof CsvExport[fn] === 'function');
const field = (v) => (has('field') ? CsvExport.field(v) : undefined);
const text = (rows) => (has('text') ? CsvExport.text(rows) : '');
const blocks = (list) => (has('blocks') ? CsvExport.blocks(list) : '');

ok('the module loads and exposes field, text and blocks', has('field') && has('text') && has('blocks'));

// --- one field ---
ok('a plain field is written as it is', field('Šídák') === 'Šídák' && field('0.0312') === '0.0312');
ok('a field with a comma is quoted', field('A, B') === '"A, B"');
ok('a field with a quote is quoted and the quote doubled', field('say "hi"') === '"say ""hi"""');
ok('a field with a line feed is quoted', field('a\nb') === '"a\nb"');
ok('a field with a carriage return is quoted', field('a\rb') === '"a\rb"');
ok('null and undefined give an empty field', field(null) === '' && field(undefined) === '');
ok('an empty string stays empty and unquoted', field('') === '');
ok('numbers are written with String()', field(1.5e-12) === '1.5e-12' && field(0) === '0');
ok('a group named A, "treated" is quoted exactly once', field('A, "treated"') === '"A, ""treated"""');

// --- a whole file ---
const t = text([['Group', 'Value'], ['A, "treated"', 1.25], ['IFN-γ', null], ['η²', '']]);
ok('the file starts with the byte-order mark', t.charCodeAt(0) === 0xFEFF && t.indexOf('\uFEFF', 1) === -1);
ok('every line ends with CRLF and no bare LF or CR is left', t.endsWith('\r\n') && t.split('\r\n').length === 5 && !/[^\r]\n|\r[^\n]/.test(t));
ok('the lines are the quoted fields joined by commas', t.slice(1) === 'Group,Value\r\n"A, ""treated""",1.25\r\nIFN-γ,\r\nη²,\r\n');
ok('Unicode survives as UTF-8 text (Šídák, η², IFN-γ)', Buffer.from(text([['Šídák', 'η²', 'IFN-γ']]), 'utf8').toString('utf8').slice(1) === 'Šídák,η²,IFN-γ\r\n');
ok('a row of empty and null fields keeps its commas', text([['a', null, '', 'b']]).slice(1) === 'a,,,b\r\n');
ok('no rows give only the byte-order mark', text([]) === '\uFEFF');

// The app's own Import parser reads the file back to the same fields.
const parsed = D.parseDelimited(t).rows.map((r) => r.map((v) => v.replace(/^\uFEFF/, '')));
ok('Import reads quoted commas and quotes back to the same names', JSON.stringify(parsed) === JSON.stringify([['Group', 'Value'], ['A, "treated"', '1.25'], ['IFN-γ', ''], ['η²', '']]));
ok('Import drops the byte-order mark itself (trim)', (D.parseDelimited(t).rows[0] || [])[0] === 'Group');

// --- blocks of a result sheet ---
const b = blocks([
  { title: 'One-way ANOVA', head: ['Source', 'P'], rows: [['Between groups', '1.2e-7']] },
  { title: 'Means', head: ['Statistic', 'Value'], rows: [['Šídák', 'x']] },
  { head: [], rows: [['no title', 'no head']] },
  { title: 'Two header lines', head: [['Within', 'Comparison'], ['', 'A vs B']], rows: [] },
]);
ok('blocks: title line, header line, rows, and one empty line between blocks', b === '\uFEFF' + [
  'One-way ANOVA', 'Source,P', 'Between groups,1.2e-7', '',
  'Means', 'Statistic,Value', 'Šídák,x', '',
  'no title,no head', '',
  'Two header lines', 'Within,Comparison', ',A vs B',
].join('\r\n') + '\r\n');
ok('blocks: a title with a comma is quoted', blocks([{ title: 'Dunn, Šídák', rows: [] }]) === '\uFEFF"Dunn, Šídák"\r\n');
ok('blocks: no blocks give only the byte-order mark', blocks([]) === '\uFEFF');

console.log(`\n${pass} CSV export checks passed`);
