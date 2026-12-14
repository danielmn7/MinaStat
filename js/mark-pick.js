/*
 * mark-pick.js — which mark size (Charts.MARK_PT key) draws a given shape of a graph.
 * charts.js does not label its shapes, so this asks it: the graph is built again with
 * one size changed, and the size that changes the shape is the answer. Used when a
 * line, bar, point or axis is double-clicked. classifier() is pure and DOM-free;
 * at() needs a drawn SVG.
 */
const MarkPick = (function () {
  'use strict';

  const TAGS = ['line', 'rect', 'circle', 'ellipse', 'path', 'polyline', 'polygon'];
  const SHAPE = new RegExp('<(' + TAGS.join('|') + ')\\b[^>]*>', 'g');
  // Every shape tag of an SVG string in document order. Clip-path ids are minted per
  // build, so they are normalized before two builds are compared.
  function shapes(svg) {
    return Array.from(String(svg).matchAll(SHAPE), (m) => ({ tag: m[1], src: m[0].replace(/pc_\d+/g, 'pc') }));
  }
  // classifier({ build, marks, chartType, charts }) -> (index, tag, count) => key | null
  //   build(markStyle | null): the graph's SVG string with those sizes
  //   marks: the sizes the drawn graph has now (may be null)
  //   index, tag, count: the shape's place among the drawn SVG's shapes, its tag, and
  //   how many shapes are drawn; null when the drawing is not this build.
  function classifier({ build, marks, chartType, charts }) {
    const now = charts.normalizeMarkStyle(marks) || {}, uses = charts.MARK_USES[chartType] || [];
    const keys = charts.MARK_FIELDS.map(([key]) => key).filter((key) => uses.includes(key));
    let base = null;
    const probes = new Map();
    const probe = (key) => {
      if (!probes.has(key)) {
        const [min, max] = charts.MARK_PT[key];
        probes.set(key, shapes(build(Object.assign({}, now, { [key]: now[key] === max ? min : max }))));
      }
      return probes.get(key);
    };
    return (index, tag, count) => {
      if (!base) base = shapes(build(Object.keys(now).length ? now : null));
      const shape = base[index];
      if (!shape || base.length !== count || shape.tag !== tag) return null;
      // The first size, in field order, that changes this shape: a point answers to
      // its size before its border.
      return keys.find((key) => { const p = probe(key); return p.length === base.length && p[index].tag === tag && p[index].src !== shape.src; }) || null;
    };
  }
  // The size key of the mark drawn at a screen point of `svg`, or null. Looks at the
  // point itself and then a few pixels around it, topmost shape first, because a thin
  // line is hard to hit exactly.
  function at(svg, clientX, clientY, classify) {
    const all = Array.from(svg.querySelectorAll(TAGS.join(',')));
    const hit = (n, x, y) => {
      const m = n.getScreenCTM(); if (!m) return false;
      const p = new DOMPoint(x, y).matrixTransform(m.inverse()), style = getComputedStyle(n);
      try { return (style.fill !== 'none' && n.isPointInFill(p)) || (style.stroke !== 'none' && n.isPointInStroke(p)); } catch (_) { return false; }
    };
    const seen = new Set();
    for (const [dx, dy] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3], [3, 3], [-3, 3], [3, -3], [-3, -3]]) {
      for (let i = all.length - 1; i >= 0; i--) {
        if (seen.has(i) || !hit(all[i], clientX + dx, clientY + dy)) continue;
        seen.add(i);
        const key = classify(i, all[i].localName, all.length);
        if (key) return key;
      }
    }
    return null;
  }

  return { shapes, classifier, at };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = MarkPick;
