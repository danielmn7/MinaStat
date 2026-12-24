// Graph settings read from a project file (Charts.cleanStoredSpec, called when a project is
// read): colours, symbols and sizes the app saved come through unchanged; any other value is
// dropped, so the graph uses its default there, and nothing but the chart is drawn.
// Run: node tests/graph-settings.check.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Charts = require('../js/charts.js');

const SPECS = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'graph-specs.json'), 'utf8'));
const deepFreeze = (o) => { Object.values(o).forEach((v) => { if (v && typeof v === 'object') deepFreeze(v); }); return Object.freeze(o); };
const clean = (s) => Charts.cleanStoredSpec(deepFreeze(structuredClone(s)));
const NOT_A_COLOR = '#000"/><g x="';
let pass = 0;
function check(name, fn) { try { fn(); } catch (e) { assert.fail(name + ': ' + e.message); } pass++; console.log('PASS', name); }

check('every chart type comes through unchanged', () => {
  const all = Object.keys(SPECS).filter((k) => !k.startsWith('_')).map((k) => SPECS[k]);
  assert.ok(all.length >= 9);
  for (const s of all) assert.strictEqual(JSON.stringify(clean(s)), JSON.stringify(s));
});

check('every colour, symbol and size the app saves comes through unchanged', () => {
  const s = structuredClone(SPECS.bar);
  Object.assign(s.opts, { colors: ['#137DE0', '#c31418', '#abc'], pointColor: '#2563eb', barBorder: { color: '#1c2733', bold: true },
    sigStyle: { color: '#ff0000', fontSize: 14 }, markers: ['square', 'triangle', null], marker: 'diamond', pointMarkers: { '0:1': 'cross' } });
  assert.strictEqual(JSON.stringify(clean(s)), JSON.stringify(s));
  const off = structuredClone(SPECS.bar); off.opts.barBorder = { color: null, bold: false };
  assert.strictEqual(JSON.stringify(clean(off)), JSON.stringify(off), 'a border colour switched off (null) stays off');
  const curves = structuredClone(SPECS.survival); curves.curves[0].color = '#7c3aed';
  assert.strictEqual(JSON.stringify(clean(curves)), JSON.stringify(curves));
});

check('a colour that is not a colour becomes the default colour in its place; the others stay', () => {
  const s = structuredClone(SPECS.bar); s.opts.colors = [NOT_A_COLOR, '#c0392b', 7];
  assert.deepStrictEqual(clean(s).opts.colors, [Charts.PALETTE[0], '#c0392b', Charts.PALETTE[2]]);
  s.opts.colors = 'red'; assert.ok(!('colors' in clean(s).opts), 'colours that are not a list are dropped');
});

check('a point, border, bracket or curve colour that is not a colour is dropped; its other settings stay', () => {
  const s = structuredClone(SPECS.bar);
  Object.assign(s.opts, { pointColor: 'red" x="', barBorder: { color: NOT_A_COLOR, bold: true }, sigStyle: { color: 'rgb(0,0,0)"', fontSize: 14 } });
  const o = clean(s).opts;
  assert.ok(!('pointColor' in o));
  assert.deepStrictEqual(o.barBorder, { bold: true });
  assert.deepStrictEqual(o.sigStyle, { fontSize: 14 });
  const c = structuredClone(SPECS.survival); c.curves[0].color = NOT_A_COLOR;
  const cleaned = clean(c);
  assert.ok(!('color' in cleaned.curves[0]));
  assert.deepStrictEqual(Object.assign({}, cleaned.curves[0], { color: undefined }), Object.assign({}, c.curves[0], { color: undefined }));
});

check('a symbol that is not one of the five is dropped', () => {
  const s = structuredClone(SPECS.dot);
  Object.assign(s.opts, { markers: ['square', 'star"/><g x="', 3], marker: 'hexagon', pointMarkers: { '0:0': 'cross', '0:1': '<g>' } });
  const o = clean(s).opts;
  assert.deepStrictEqual(o.markers, ['square', null, null]);
  assert.ok(!('marker' in o));
  assert.deepStrictEqual(o.pointMarkers, { '0:0': 'cross' });
});

check('sizes are numbers: a number written as text is read as that number, anything else is dropped', () => {
  const s = structuredClone(SPECS.bar);
  Object.assign(s.opts, { width: '600', height: '420" x="', padL: 4, margin: { left: '70" y="', top: 40, right: '24' } });
  const o = clean(s).opts;
  assert.strictEqual(o.width, 600);
  assert.ok(!('height' in o));
  assert.strictEqual(o.padL, 4);
  assert.deepStrictEqual(o.margin, { top: 40, right: 24 });
});

check('the saved project is never changed in place', () => {
  const s = deepFreeze(structuredClone(Object.assign({}, SPECS.bar, { opts: Object.assign({}, SPECS.bar.opts, { colors: [NOT_A_COLOR] }) })));
  const out = Charts.cleanStoredSpec(s);
  assert.notStrictEqual(out, s);
  assert.strictEqual(s.opts.colors[0], NOT_A_COLOR);
});

check('only the chart is drawn from a cleaned graph, for every chart type', () => {
  for (const key of Object.keys(SPECS).filter((k) => !k.startsWith('_') && SPECS[k].chartType && !SPECS[k].unavailable)) {
    const s = structuredClone(SPECS[key]);
    s.opts = Object.assign({}, s.opts, { colors: [NOT_A_COLOR, NOT_A_COLOR], pointColor: NOT_A_COLOR, markers: [NOT_A_COLOR], marker: NOT_A_COLOR,
      barBorder: { color: NOT_A_COLOR }, sigStyle: { color: NOT_A_COLOR }, width: NOT_A_COLOR, margin: { left: NOT_A_COLOR } });
    if (Array.isArray(s.curves)) s.curves = s.curves.map((c) => Object.assign({}, c, { color: NOT_A_COLOR }));
    const svg = Charts.fromSpec(Charts.cleanStoredSpec(s));
    assert.ok(!svg.includes('x="\'') && !/<g x=/.test(svg) && !svg.includes(NOT_A_COLOR), key + ' draws only its chart');
  }
});

check('even a graph that skipped the check draws only its chart: every value is escaped where it is written', () => {
  const bad = '#000"/><meta http-equiv="refresh" content="0"/><g x="';
  for (const key of Object.keys(SPECS).filter((k) => !k.startsWith('_') && SPECS[k].chartType && !SPECS[k].unavailable)) {
    const s = structuredClone(SPECS[key]);
    s.opts = Object.assign({}, s.opts, { colors: [bad, bad], pointColor: bad, markers: [bad], barBorder: { color: bad }, sigStyle: { color: bad },
      width: bad, height: bad, margin: { left: bad, top: bad }, padL: bad, legendPosition: 'right' });
    if (Array.isArray(s.curves)) s.curves = s.curves.map((c) => Object.assign({}, c, { color: bad }));
    const svg = Charts.fromSpec(s);
    assert.ok(!/<meta|<g x=/.test(svg), key + ' keeps the value inside its attribute');
    assert.ok(/^<svg viewBox="0 0 [\d.]+ [\d.]+"/.test(svg), key + ' has a numeric size');
  }
});

check('a __proto__ key in the file hides no setting from the check', () => {
  const bad = JSON.stringify(NOT_A_COLOR);
  const read = (text) => Charts.cleanStoredSpec(deepFreeze(JSON.parse(text)));
  // Around the whole of opts: the graph keeps no settings from it.
  const outer = read(`{"chartType":"bar","__proto__":{"opts":{"pointColor":${bad},"marker":"<x>"},"curves":[{"color":${bad}}]}}`);
  assert.strictEqual(outer.opts, undefined);
  assert.strictEqual(outer.curves, undefined);
  // Inside opts: each value is checked as if it were written there directly.
  const inner = read(`{"chartType":"bar","opts":{"colors":["#123456"],"__proto__":{"pointColor":${bad},"marker":"<x>","width":"wide","barBorder":"x"}}}`);
  assert.deepStrictEqual(Object.keys(inner.opts), ['colors']);
  for (const key of ['pointColor', 'marker', 'width', 'barBorder']) assert.strictEqual(inner.opts[key], undefined, key);
  for (const o of [outer, inner, inner.opts]) assert.strictEqual(Object.getPrototypeOf(o), Object.prototype);
  assert.ok(!JSON.stringify([outer, inner]).includes('__proto__'));
});

console.log(`\n${pass} graph settings checks passed`);
