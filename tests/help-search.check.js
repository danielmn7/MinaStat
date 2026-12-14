// Plain-Node checks for the help dialog's search matching (js/help-search.js).
const assert = require('assert');
const H = require('../js/help-search.js');

function ok(name, value) { assert.ok(value, name); console.log('PASS ' + name); }
const J = JSON.stringify;

ok('folding ignores case and accents', H.fold('Holm–ŠIDÁK').text === 'holm–sidak');
ok('query words are folded, deduplicated and longest first', J(H.terms('  Export  PDF export ')) === J(['export', 'pdf']));
ok('an empty query has no words', H.terms('   ').length === 0);

const text = 'Holm–Šidák keeps Šidák steps';
const spans = H.ranges(text, H.terms('sidak'));
ok('a match is found in the original text despite accents', J(spans.map(([s, e]) => text.slice(s, e))) === J(['Šidák', 'Šidák']));
ok('overlapping matches merge into one highlight', J(H.ranges('exporting', ['export', 'port'])) === J([[0, 6]]));

const entries = [
  { title: 'Save, open and recover', path: 'Getting started', text: 'Save writes the project. Export a graph from its More menu.' },
  { title: 'Export', path: 'Graph downloads', text: 'Choose PDF, TIFF or PNG.' },
  { title: 'Multiple comparisons', path: 'Analyses and graphs', text: 'Bonferroni, Holm–Šidák and Tukey tests.' },
];
const titles = (query) => H.search(entries, query).map((e) => e.title);
ok('every query word must appear', J(titles('export tiff')) === J(['Export']));
ok('a heading match ranks above a body match', J(titles('export')) === J(['Export', 'Save, open and recover']));
ok('the topic path is searchable', J(titles('graph downloads pdf')) === J(['Export']));
ok('accents are not needed to find a section', J(titles('holm sidak')) === J(['Multiple comparisons']));
ok('no match gives no results', titles('regression spline').length === 0 && titles('').length === 0);

const long = 'Alpha '.repeat(30) + 'the Šidák correction is applied ' + 'omega '.repeat(40);
const cut = H.snippet(long, H.terms('sidak'));
ok('a snippet is trimmed on both sides around the first match', cut.text.startsWith('…') && cut.text.endsWith('…') && cut.text.length < 200);
ok('snippet highlights point at the match', J(cut.ranges.map(([s, e]) => cut.text.slice(s, e))) === J(['Šidák']));
const head = H.snippet('Short text with no hit', ['zzz']);
ok('a snippet without a body match shows the start of the text', head.text === 'Short text with no hit' && head.ranges.length === 0);

// The real help (js/help-content.js, built from docs/help/*.md), split into one entry per h1–h3
// as the dialog's collect() splits it: the text up to the next heading, tags removed.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'help-content.js'), 'utf8'), sandbox);
const decode = (s) => s.replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#39;/g, '\'').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const helpEntries = [];
for (const [, html] of sandbox.window.StatLabHelpHTML.matchAll(/<section id="[^"]+">([\s\S]*?)<\/section>/g)) {
  let topic = '', parent = '';
  const parts = html.split(/(<h[1-3][^>]*>[\s\S]*?<\/h[1-3]>)/);
  for (let i = 1; i < parts.length; i += 2) {
    const level = Number(parts[i][2]), title = decode(parts[i]);
    if (level === 1) { topic = title; parent = ''; }
    const where = level === 1 ? '' : level === 2 ? topic : [topic, parent].filter(Boolean).join(' › ');
    if (level === 2) parent = title;
    helpEntries.push({ title, path: where, text: decode(parts[i + 1] || '') });
  }
}
const CHOOSING = 'Choosing a test and a multiple-comparisons method';
ok('the built help has the section “' + CHOOSING + '” under Available analyses',
  helpEntries.some((e) => e.title === CHOOSING && e.path === 'Analyses and graphs › Available analyses'));
for (const query of ['which post test', 'Tukey or Dunnett', 'small sample', 'smallest P', 'normality', 'Scheirer']) {
  const found = H.search(helpEntries, query).map((e) => e.title);
  ok('help search: “' + query + '” finds “' + CHOOSING + '” first', found[0] === CHOOSING);
}
// Headings that say ANOVA rank above a body match, so the section is listed after the two ANOVA sections.
const welch = H.search(helpEntries, 'Welch ANOVA').map((e) => e.title);
ok('help search: “Welch ANOVA” lists “' + CHOOSING + '” among the first three results', welch.slice(0, 3).includes(CHOOSING));

console.log('Help search checks passed');
