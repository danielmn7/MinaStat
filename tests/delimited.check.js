// Reading pasted or imported text (DataLib.parseDelimited): a quoted cell may hold the separator, a doubled
// quote or a line break, as Excel writes it, and stays one cell; text without quotes reads exactly as before.
// Run: node tests/delimited.check.js
'use strict';
const assert = require('assert');
const D = require('../js/data.js');

let pass = 0;
function check(name, fn) { try { fn(); } catch (e) { assert.fail(name + ': ' + e.message); } pass++; console.log('PASS', name); }
const rows = (text) => D.parseDelimited(text).rows;

// The reading before quoted cells were understood: every line apart, then each line at the separator.
function before(text) {
  text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n+$/, '');
  if (!text.trim()) return [];
  const lines = text.split('\n');
  const sample = lines.slice(0, 5).join('\n');
  const count = (re) => (sample.match(re) || []).length;
  const tabs = count(/\t/g), commas = count(/,/g), semis = count(/;/g);
  const delim = tabs >= commas && tabs >= semis && tabs > 0 ? '\t' : semis > commas ? ';' : tabs > 0 ? '\t' : ',';
  const split = (line) => {
    if (delim !== ',') return line.split(delim).map((s) => s.trim());
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  const out = lines.map(split);
  const max = Math.max(...out.map((r) => r.length));
  out.forEach((r) => { while (r.length < max) r.push(''); });
  return out;
}
// A fixed sequence of pseudo-random numbers, so every run checks the same texts.
let seed = 20261224;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (list) => list[Math.floor(rand() * list.length)];

check('a cell with a line break, copied from Excel, stays one cell in its row', () => {
  const want = [['Group', 'Value'], ['Drug A 10 mg', '5'], ['Placebo', '6']];
  assert.deepStrictEqual(rows('Group\tValue\n"Drug A\n10 mg"\t5\nPlacebo\t6'), want);
  assert.deepStrictEqual(rows('Group\tValue\r\n"Drug A\r\n10 mg"\t5\r\nPlacebo\t6\r\n'), want, 'Windows line ends');
});

check('the same in a comma- and in a semicolon-separated file', () => {
  assert.deepStrictEqual(rows('Group,Value\n"Drug A\n10 mg",5\nPlacebo,6'), [['Group', 'Value'], ['Drug A 10 mg', '5'], ['Placebo', '6']]);
  assert.deepStrictEqual(rows('Group;Value\n"Drug A\n10 mg";5,5\nPlacebo;6,1'), [['Group', 'Value'], ['Drug A 10 mg', '5,5'], ['Placebo', '6,1']]);
});

check('every value stays in its group when the names hold line breaks', () => {
  const text = '"Control\n(n = 3)"\t"Treated\n(n = 3)"\n1.2\t3.4\n1.5\t3.9\n1.1\t4.2';
  const t = D.tableFromParsed(D.parseDelimited(text), 'column', true);
  assert.deepStrictEqual(t.columns.map((c) => c.name), ['Control (n = 3)', 'Treated (n = 3)']);
  assert.deepStrictEqual(t.rows.filter((r) => r.some((v) => v !== '')), [['1.2', '3.4'], ['1.5', '3.9'], ['1.1', '4.2']]);
});

check('doubled quotes, separators and several line breaks inside a quoted cell', () => {
  assert.deepStrictEqual(rows('"He said ""no"""\t"a\tb"\t3'), [['He said "no"', 'a\tb', '3']]);
  assert.deepStrictEqual(rows('"x\n\n y"\t2\n""\t3'), [['x y', '2'], ['', '3']]);
  assert.deepStrictEqual(rows('"a" \tb'), [['a', 'b']], 'spaces after the closing quote');
});

check('text without quotes reads exactly as before', () => {
  const samples = ['Group\tValue\n1\t2', 'a, b ,c\n\n1,2,3,', 'x;y;z\n1,5;2,5;3', ' a \t\tb\t\n', '1\n2\n3', 'only one', '\t\n\t', 'a;b,c\td'];
  for (const text of samples) assert.deepStrictEqual(rows(text), before(text), JSON.stringify(text));
  const letters = ['a', '1', ' ', '\t', ',', ';', '\n', '.', '-', '\r'];
  for (let k = 0; k < 3000; k++) {
    const text = Array.from({ length: Math.floor(rand() * 40) }, () => pick(letters)).join('');
    assert.deepStrictEqual(rows(text), before(text), JSON.stringify(text));
  }
});

check('comma-separated lines whose quotes close on the same line read exactly as before', () => {
  for (const text of ['a,"b,c",d', '"x""y",z', 'a""b,c', ' "q" ,2\n"r",3']) assert.deepStrictEqual(rows(text), before(text), JSON.stringify(text));
  const cell = () => (rand() < 0.5 ? pick(['1', 'a b', '2.5', '']) : '"' + pick(['x,y', 'say ""hi""', '7', '']) + '"');
  for (let k = 0; k < 2000; k++) {
    const text = Array.from({ length: 1 + Math.floor(rand() * 4) }, () => Array.from({ length: 1 + Math.floor(rand() * 4) }, cell).join(',')).join('\n');
    assert.deepStrictEqual(rows(text), before(text), JSON.stringify(text));
  }
});

check('a quote inside a comma-separated cell (an inch mark) ends with its line, as before', () => {
  for (const text of ['a,12"\nb,14"', 'Screen,15.6"\nPhone,6.1"\nTablet,11"', 'x"y,1\n2,z"w', '12",x"y\n"q",3"']) {
    assert.deepStrictEqual(rows(text), before(text), JSON.stringify(text));
  }
  assert.deepStrictEqual(rows('a,12"\n"Drug A\n10 mg",5'), [['a', '12'], ['Drug A 10 mg', '5']]);
  const cell = () => pick(['1', 'a b', '12"', 'x"y', '"q"', '"x,y"', '', '"say ""hi"""', '7"5']);
  for (let k = 0; k < 3000; k++) {
    const text = Array.from({ length: 1 + Math.floor(rand() * 4) }, () => Array.from({ length: 1 + Math.floor(rand() * 4) }, cell).join(',')).join('\n');
    assert.deepStrictEqual(rows(text), before(text), JSON.stringify(text));
  }
});

check('quotes that are never closed read exactly as before', () => {
  for (const text of ['5" screen\t3\n"open\t4', 'a,"b\nc,d', '"x\ty\n1\t2', 'n;"m\n1;2']) assert.deepStrictEqual(rows(text), before(text), JSON.stringify(text));
});

check('line breaks in a quoted cell, and the spaces around them, become one space', () => {
  // The first reading of such cells, a pattern that is fine on short cells.
  const oneLine = (s) => s.replace(/ *\n[\n ]*/g, ' ').trim();
  for (const [head, letters] of [['1\t', ['a', 'b', ' ', ' ', '\n', '\n', '\t']], ['1,', ['a', 'b', ' ', ' ', '\n', '\n']], ['1;', ['a', ' ', ' ', '\n', '\n']]]) {
    for (let k = 0; k < 2000; k++) {
      const content = Array.from({ length: Math.floor(rand() * 16) }, () => pick(letters)).join('');
      assert.deepStrictEqual(rows(head + '"' + content + '"'), [['1', oneLine(content)]], JSON.stringify(head + content));
    }
  }
});

check('a long run of spaces in a cell, of blank lines, or of quotes after spaces, is read in well under a second', () => {
  const spaces = ' '.repeat(100000), breaks = '\n'.repeat(100000);
  const quotes = 'a,' + ' '.repeat(200000) + 'x' + '"y'.repeat(40000) + '"';
  const t0 = process.hrtime.bigint();
  const plain = rows('x\t"q"\n' + spaces + 'y\t1'), quoted = rows('x,"' + spaces + 'y\nz"'), blank = rows('a\t1\n' + breaks + 'b\t2\n\n');
  const many = rows(quotes);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.deepStrictEqual(plain, [['x', 'q'], ['y', '1']]);
  assert.deepStrictEqual(quoted, [['x', 'y z']]);
  assert.deepStrictEqual([blank.length, blank[0], blank[1], blank[blank.length - 1]], [100002, ['a', '1'], ['', ''], ['b', '2']]);
  assert.deepStrictEqual(many, before(quotes));
  assert.ok(ms < 1000, `took ${Math.round(ms)} ms`);
});

check('in tab- and semicolon-separated text a quote inside a cell is just a character', () => {
  assert.deepStrictEqual(rows('5" screen\t3\n12"\t4'), [['5" screen', '3'], ['12"', '4']]);
  assert.deepStrictEqual(rows('a"b;c\n1;2'), [['a"b', 'c'], ['1', '2']]);
});

console.log(`\n${pass} delimited text checks passed`);
