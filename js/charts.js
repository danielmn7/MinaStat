/*
 * charts.js — SVG figure engine for MinaStat.
 * Each builder returns an SVG markup string. Standalone (no stats dependency).
 */
const Charts = (function (FigureSVG) {
  'use strict';

  const PALETTE = ['#0d9488', '#2563eb', '#dc2626', '#d97706', '#7c3aed', '#0891b2', '#65a30d', '#db2777'];

  // Curated palette library for the figure "Color palette" picker. Colors map to
  // discrete groups/series, so these are categorical (or perceptual schemes sampled
  // to discrete swatches). Drawn from the schemes scientists reach for — ColorBrewer,
  // Tableau, matplotlib/viridis, ggsci journal themes, and colorblind-safe sets
  // (Okabe–Ito, Paul Tol, IBM). `cb:true` marks palettes that stay distinguishable
  // under common color-vision deficiencies. `group` drives the picker's subheaders.
  const PALETTES = [
    // --- general categorical ---
    { id: 'statlab', name: 'MinaStat', group: 'General', colors: PALETTE },
    { id: 'prism', name: 'Standard palette', group: 'General', colors: ['#137DE0', '#C31418', '#66AB09', '#F76A0E', '#EACD1E', '#8809B5'] },
    { id: 'tableau10', name: 'Tableau 10', group: 'General', colors: ['#4E79A7', '#F28E2B', '#E15759', '#76B7B2', '#59A14F', '#EDC948', '#B07AA1', '#FF9DA7', '#9C755F', '#BAB0AC'] },
    { id: 'd3cat10', name: 'D3 Category 10', group: 'General', colors: ['#1F77B4', '#FF7F0E', '#2CA02C', '#D62728', '#9467BD', '#8C564B', '#E377C2', '#7F7F7F', '#BCBD22', '#17BECF'] },
    { id: 'set1', name: 'ColorBrewer Set1', group: 'General', colors: ['#E41A1C', '#377EB8', '#4DAF4A', '#984EA3', '#FF7F00', '#FFFF33', '#A65628', '#F781BF', '#999999'] },
    { id: 'set2', name: 'ColorBrewer Set2', group: 'General', colors: ['#66C2A5', '#FC8D62', '#8DA0CB', '#E78AC3', '#A6D854', '#FFD92F', '#E5C494', '#B3B3B3'] },
    { id: 'dark2', name: 'ColorBrewer Dark2', group: 'General', colors: ['#1B9E77', '#D95F02', '#7570B3', '#E7298A', '#66A61E', '#E6AB02', '#A6761D', '#666666'] },
    { id: 'set3', name: 'ColorBrewer Set3', group: 'General', colors: ['#8DD3C7', '#FFFFB3', '#BEBADA', '#FB8072', '#80B1D3', '#FDB462', '#B3DE69', '#FCCDE5', '#D9D9D9', '#BC80BD', '#CCEBC5', '#FFED6F'] },
    { id: 'paired', name: 'ColorBrewer Paired', group: 'General', colors: ['#A6CEE3', '#1F78B4', '#B2DF8A', '#33A02C', '#FB9A99', '#E31A1C', '#FDBF6F', '#FF7F00', '#CAB2D6', '#6A3D9A', '#FFFF99', '#B15928'] },
    { id: 'accent', name: 'ColorBrewer Accent', group: 'General', colors: ['#7FC97F', '#BEAED4', '#FDC086', '#FFFF99', '#386CB0', '#F0027F', '#BF5B17', '#666666'] },
    { id: 'pastel1', name: 'ColorBrewer Pastel1', group: 'General', colors: ['#FBB4AE', '#B3CDE3', '#CCEBC5', '#DECBE4', '#FED9A6', '#FFFFCC', '#E5D8BD', '#FDDAEC', '#F2F2F2'] },
    { id: 'vivid', name: 'Vivid (Prism-style)', group: 'General', colors: ['#023EFF', '#FF7C00', '#1AC938', '#E8000B', '#8B2BE2', '#9F4800', '#F14CC1', '#A3A3A3', '#FFC400', '#00D7FF'] },
    { id: 'muted', name: 'Muted', group: 'General', colors: ['#4878D0', '#EE854A', '#6ACC64', '#D65F5F', '#956CB4', '#8C613C', '#DC7EC0', '#797979', '#D5BB67', '#82C6E2'] },
    // --- journal (ggsci) ---
    { id: 'npg', name: 'Nature (NPG)', group: 'Journal', colors: ['#E64B35', '#4DBBD5', '#00A087', '#3C5488', '#F39B7F', '#8491B4', '#91D1C2', '#DC0000', '#7E6148', '#B09C85'] },
    { id: 'aaas', name: 'Science (AAAS)', group: 'Journal', colors: ['#3B4992', '#EE0000', '#008B45', '#631879', '#008280', '#BB0021', '#5F559B', '#A20056', '#808180', '#1B1919'] },
    { id: 'lancet', name: 'Lancet', group: 'Journal', colors: ['#00468B', '#ED0000', '#42B540', '#0099B4', '#925E9F', '#FDAF91', '#AD002A', '#ADB6B6', '#1B1919'] },
    { id: 'nejm', name: 'NEJM', group: 'Journal', colors: ['#BC3C29', '#0072B5', '#E18727', '#20854E', '#7876B1', '#6F99AD', '#FFDC91', '#EE4C97'] },
    { id: 'jama', name: 'JAMA', group: 'Journal', colors: ['#374E55', '#DF8F44', '#00A1D5', '#B24745', '#79AF97', '#6A6599', '#80796B'] },
    // --- colorblind-safe ---
    { id: 'okabe', name: 'Okabe–Ito', group: 'Colorblind-safe', cb: true, colors: ['#E69F00', '#56B4E9', '#009E73', '#F0E442', '#0072B2', '#D55E00', '#CC79A7', '#000000'] },
    { id: 'tolBright', name: 'Tol Bright', group: 'Colorblind-safe', cb: true, colors: ['#4477AA', '#EE6677', '#228833', '#CCBB44', '#66CCEE', '#AA3377', '#BBBBBB'] },
    { id: 'tolMuted', name: 'Tol Muted', group: 'Colorblind-safe', cb: true, colors: ['#CC6677', '#332288', '#DDCC77', '#117733', '#88CCEE', '#882255', '#44AA99', '#999933', '#AA4499'] },
    { id: 'tolVibrant', name: 'Tol Vibrant', group: 'Colorblind-safe', cb: true, colors: ['#EE7733', '#0077BB', '#33BBEE', '#EE3377', '#CC3311', '#009988', '#BBBBBB'] },
    { id: 'tableauCB', name: 'Tableau Colorblind', group: 'Colorblind-safe', cb: true, colors: ['#1170AA', '#FC7D0B', '#A3ACB9', '#57606C', '#5FA2CE', '#C85200', '#7B848F', '#A3CCE9', '#FFBC79', '#C8D0D9'] },
    { id: 'ibm', name: 'IBM', group: 'Colorblind-safe', cb: true, colors: ['#648FFF', '#785EF0', '#DC267F', '#FE6100', '#FFB000'] },
    // --- perceptual (matplotlib), sampled to discrete swatches ---
    { id: 'viridis', name: 'Viridis', group: 'Perceptual', cb: true, colors: ['#440154', '#46327E', '#365C8D', '#277F8E', '#1FA187', '#4AC16D', '#A0DA39', '#FDE725'] },
    { id: 'cividis', name: 'Cividis', group: 'Perceptual', cb: true, colors: ['#00204D', '#00336F', '#4C556A', '#6C6D72', '#8A8779', '#ADA361', '#D3C164', '#FFEA46'] },
    { id: 'plasma', name: 'Plasma', group: 'Perceptual', cb: true, colors: ['#0D0887', '#5402A3', '#8B0AA5', '#B93289', '#DB5C68', '#F48849', '#FEBC2A', '#F0F921'] },
    { id: 'magma', name: 'Magma', group: 'Perceptual', cb: true, colors: ['#000004', '#221150', '#5F187F', '#982D80', '#D3436E', '#F1605D', '#FE9F6D', '#FCFDBF'] },
    { id: 'inferno', name: 'Inferno', group: 'Perceptual', cb: true, colors: ['#000004', '#280B54', '#65156E', '#9F2A63', '#D44842', '#F57D15', '#FAC127', '#FCFFA4'] },
    // --- single-hue / mono ---
    { id: 'blues', name: 'Blues', group: 'Single-hue', cb: true, colors: ['#08306B', '#08519C', '#2171B5', '#4292C6', '#6BAED6', '#9ECAE1', '#C6DBEF'] },
    { id: 'greens', name: 'Greens', group: 'Single-hue', cb: true, colors: ['#00441B', '#006D2C', '#238B45', '#41AB5D', '#74C476', '#A1D99B', '#C7E9C0'] },
    { id: 'grayscale', name: 'Grayscale', group: 'Single-hue', cb: true, colors: ['#1A1A1A', '#4D4D4D', '#737373', '#969696', '#B3B3B3', '#CCCCCC'] },
  ];
  // When a palette has fewer colours than a graph has groups, the first of these with enough
  // (7–10) replaces it, so no colour repeats.
  const CB_FALLBACK = ['tolBright', 'okabe', 'tolMuted', 'tableauCB'];
  function paletteById(id) { return PALETTES.find((p) => p.id === id) || null; }
  // Expand a palette's colors to exactly n entries by cycling — keeps per-item color
  // swatches aligned 1:1 with groups even when there are more groups than base colors.
  function expandPalette(colors, n) { const out = []; for (let i = 0; i < n; i++) out.push(colors[i % colors.length]); return out; }

  // ---- point markers (per-series symbol shapes) ----
  // Shape ids used by the figure "Point symbols" control.
  const MARKERS = [['circle', '● Circle'], ['square', '■ Square'], ['triangle', '▲ Triangle'], ['diamond', '◆ Diamond'], ['cross', '✕ Cross']];

  // ---- settings read from a project file ----
  // A graph's colours, symbols and sizes, checked before anything is drawn: colours in the # form
  // (the only one MinaStat has ever saved), symbols by name, sizes as numbers. A value that is none
  // of these is dropped, so the graph uses its default there; every other setting stays as saved.
  const isColor = (v) => typeof v === 'string' && /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v);
  const isMarker = (v) => MARKERS.some(([id]) => id === v);
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const sizeOf = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
  // A copy of what the file holds, without any `__proto__` key: Object.assign would take one as the copy's
  // prototype, and settings inherited from it would skip every check below.
  const ownData = (v) => (Array.isArray(v) ? v.map(ownData)
    : isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== '__proto__').map(([k, x]) => [k, ownData(x)])) : v);
  function cleanStoredSpec(stored) {
    if (!isObj(stored)) return stored;
    const spec = ownData(stored);
    const out = Object.assign({}, spec);
    if (Array.isArray(spec.curves)) {
      out.curves = spec.curves.map((c) => {
        if (!isObj(c) || c.color == null || isColor(c.color)) return c;
        const { color, ...rest } = c;
        return rest;
      });
    }
    if (!isObj(spec.opts)) return out;
    const o = Object.assign({}, spec.opts);
    if ('colors' in o) { if (Array.isArray(o.colors)) o.colors = o.colors.map((c, i) => (isColor(c) ? c : PALETTE[i % PALETTE.length])); else delete o.colors; }
    if ('pointColor' in o && !isColor(o.pointColor)) delete o.pointColor;
    for (const key of ['barBorder', 'sigStyle']) {
      if (!(key in o)) continue;
      if (!isObj(o[key])) delete o[key];
      else if (o[key].color != null && !isColor(o[key].color)) { const { color, ...rest } = o[key]; o[key] = rest; }
    }
    if ('markers' in o) { if (Array.isArray(o.markers)) o.markers = o.markers.map((m) => (m == null || isMarker(m) ? m : null)); else delete o.markers; }
    if ('marker' in o && !isMarker(o.marker)) delete o.marker;
    if ('pointMarkers' in o) {
      if (!isObj(o.pointMarkers)) delete o.pointMarkers;
      else o.pointMarkers = Object.fromEntries(Object.entries(o.pointMarkers).filter(([, m]) => isMarker(m)));
    }
    for (const key of ['width', 'height', 'padL']) {
      if (!(key in o)) continue;
      const n = sizeOf(o[key]);
      if (Number.isFinite(n)) o[key] = n; else delete o[key];
    }
    if ('margin' in o) {
      if (!isObj(o.margin)) delete o.margin;
      else {
        const m = {};
        for (const side of ['top', 'right', 'bottom', 'left']) { const n = sizeOf(o.margin[side]); if (Number.isFinite(n)) m[side] = n; }
        o.margin = m;
      }
    }
    out.opts = o;
    return out;
  }
  // SVG for one data-point marker centered at (cx,cy), sized to roughly match a
  // radius-r circle. opt: {fill, stroke, fillOpacity, strokeWidth, attrs}. `attrs` is
  // extra markup injected on the element (class + data-* so the app can hit-test the
  // point for per-point editing). The open "cross" (×) has no fill and is stroked in
  // the marker's fill color so it reads on any background.
  function markerSVG(cx, cy, r, shape, opt) {
    opt = opt || {};
    const fill = escAttr(opt.fill || '#1c2733');
    const stroke = opt.stroke ? escAttr(opt.stroke) : fill;
    const fo = opt.fillOpacity != null ? opt.fillOpacity : 1;
    const sw = opt.strokeWidth != null ? opt.strokeWidth : 0.8;
    // strokeOpacity (optional): a marker faded under a comparison label (SIG_FADE)
    const x = (opt.strokeOpacity != null ? ` stroke-opacity="${opt.strokeOpacity}"` : '') + (opt.attrs ? ' ' + opt.attrs : '');
    const common = `fill-opacity="${fo}" stroke="${stroke}" stroke-width="${sw}"`;
    switch (shape) {
      case 'square': { const s = r * 1.78; return `<rect x="${(cx - s / 2).toFixed(2)}" y="${(cy - s / 2).toFixed(2)}" width="${s.toFixed(2)}" height="${s.toFixed(2)}" fill="${fill}" ${common}${x}/>`; }
      case 'triangle': { const h = r * 2.0; const p = `${cx.toFixed(2)},${(cy - h * 0.6).toFixed(2)} ${(cx - h * 0.55).toFixed(2)},${(cy + h * 0.4).toFixed(2)} ${(cx + h * 0.55).toFixed(2)},${(cy + h * 0.4).toFixed(2)}`; return `<polygon points="${p}" fill="${fill}" ${common}${x}/>`; }
      case 'diamond': { const d = r * 1.48; return `<polygon points="${cx.toFixed(2)},${(cy - d).toFixed(2)} ${(cx + d).toFixed(2)},${cy.toFixed(2)} ${cx.toFixed(2)},${(cy + d).toFixed(2)} ${(cx - d).toFixed(2)},${cy.toFixed(2)}" fill="${fill}" ${common}${x}/>`; }
      case 'cross': { const a = r * 1.2; return `<path d="M${(cx - a).toFixed(2)} ${(cy - a).toFixed(2)} L${(cx + a).toFixed(2)} ${(cy + a).toFixed(2)} M${(cx + a).toFixed(2)} ${(cy - a).toFixed(2)} L${(cx - a).toFixed(2)} ${(cy + a).toFixed(2)}" fill="none" stroke="${fill}" stroke-width="${Math.max(sw, 1.7).toFixed(2)}" stroke-linecap="round"${x}/>`; }
      default: return `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${r}" fill="${fill}" ${common}${x}/>`;
    }
  }
  // Per-point symbol resolution + hit-test metadata. A point is identified by
  // "group:index"; opts.pointMarkers[key] (set by double-click) overrides the series
  // default. ptAttrs stamps the class + coordinates the app reads to locate a point.
  function ptShape(opts, g, vi, seriesShape) {
    const pm = opts.pointMarkers; const k = g + ':' + vi;
    return (pm && pm[k]) || seriesShape || 'circle';
  }
  function ptAttrs(g, vi, px, py, tip) {
    return `class="data-point" data-pg="${g}" data-pi="${vi}" data-px="${px.toFixed(2)}" data-py="${py.toFixed(2)}"` + (tip ? ' ' + tip : '');
  }
  // ---- point hover read-outs ----
  // Every drawn data point carries what its hover tooltip shows: a title plus
  // [label, value] rows, as JSON in data-pt. The app hit-tests points by their
  // data-px/data-py centres (they sit under the category drag rects), so markers
  // that are not per-point editable (paired, box outliers) get hoverAttrs instead.
  function pointTip(title, rows) { return `data-pt="${escAttr(JSON.stringify({ t: String(title), r: rows }))}"`; }
  function hoverAttrs(px, py, tip) { return `data-px="${px.toFixed(2)}" data-py="${py.toFixed(2)}" ${tip}`; }
  // A point's sample ID (the data row's Sample ID cell) leads its read-out, when it has one.
  function withId(id, rows) { const s = id == null ? '' : String(id).trim(); return s ? [['Sample ID', s]].concat(rows) : rows; }
  // A data value as entered: 12 significant digits drops binary float noise only.
  function rawNum(v) { return String(+(+v).toPrecision(12)); }
  // ---- collision-free point placement (column scatters) ----
  // Bar-with-points, dot plots and box-plot outliers sit on their column's centre
  // line and move sideways only when they must: a point whose marker would overlap
  // another's takes the clear spot nearest the centre, so near-equal values line up
  // side by side and the rest stay stacked on the centre. Points sit on the column's
  // error bar, which is drawn over them so it still reads, unless the graph asks for
  // them beside it (opts.pointsBesideErrorBar, below). y is never moved — it encodes the value.
  // Horizontal footprint of each symbol relative to a radius-r circle, so wider
  // shapes (diamond tips, cross arms) keep the same visual gap as circles.
  const MARKER_EXTENT = { circle: 1, square: 1.12, triangle: 1.12, diamond: 1.4, cross: 1.3 };
  const SWARM_GAP = 0.8;   // clear space (px) kept between neighbouring markers
  function markerRadius(r, shape, strokeWidth) { return r * (MARKER_EXTENT[shape] || 1) + (strokeWidth || 0) / 2; }
  // ---- points beside the error bar (opts.pointsBesideErrorBar === true) ----
  // By default points sit on the column's error bar. With this option the error bar is an
  // obstacle too: a point on it slides sideways until its marker stays this far (px) from
  // the stem and caps. Chart types that draw points over an error bar:
  const ERRBAR_POINT_CHARTS = ['bar', 'dot', 'grouped'];
  const besideErrorBar = (opts) => !!(opts && opts.pointsBesideErrorBar === true);
  const ERRBAR_GAP = 1.5;
  // Error-bar geometry in the points' y units, with x measured from the column
  // centre (the stem is at x = 0): the stem spans y0..y1 and each cap is a
  // horizontal segment at y of half-width capW; hw is half the whisker stroke.
  // Y maps a value to y; a value it cannot place (e.g. ≤ 0 on a log axis) puts that
  // end at `off`, beyond the plot, so the stem keeps running that way. both = the
  // whisker extends below the mean too; otherwise the stem runs from the mean up to
  // the upper cap (a negative mean's stem spans both sides, as barChart draws it).
  // `ends` ([lo, hi], optional) gives a bar that is not m ± err (a median choice's own ends).
  function errorBarShape(Y, m, err, both, capW, hw, off, ends) {
    const at = (v) => { const y = Y(v); return isFinite(y) ? y : off; };
    const hi = at(ends ? ends[1] : m + err), lo = at(ends ? ends[0] : m - err), end = both || !(m >= 0) ? lo : at(m);
    return { y0: Math.min(hi, end), y1: Math.max(hi, end), caps: (both ? [hi, lo] : [hi]).filter((y) => isFinite(y)), capW, hw };
  }
  // Clearance from a stroke segment needed by a marker of collision radius r.
  function barClear(eb, r) { return r + eb.hw + ERRBAR_GAP; }
  // Forbidden x-intervals (open, column-centre offsets) for a marker of radius r at y.
  function errorBarBlocks(eb, y, r) {
    const out = [];
    if (!eb || !isFinite(y)) return out;
    const D = barClear(eb, r);
    const dy = y < eb.y0 ? eb.y0 - y : y > eb.y1 ? y - eb.y1 : 0;
    if (dy < D) { const w = Math.sqrt(D * D - dy * dy); out.push([-w, w]); }
    eb.caps.forEach((c) => {
      const d = Math.abs(y - c);
      if (d < D) { const w = eb.capW + Math.sqrt(D * D - d * d); out.push([-w, w]); }
    });
    return out;
  }
  // Widest half-width the error bar blocks anywhere in the y-range [ya, yb]: each
  // part's blocked width peaks at its own height, so check that peak and both ends.
  function errorBarReach(eb, ya, yb, r) {
    if (!eb) return 0;
    const D = barClear(eb, r);
    let w = 0;
    const widest = (y) => errorBarBlocks(eb, y, r).forEach(([, b]) => { w = Math.max(w, b); });
    widest(ya); widest(yb);
    if (ya <= eb.y1 && yb >= eb.y0) w = Math.max(w, D);
    eb.caps.forEach((c) => { if (c >= ya && c <= yb) w = Math.max(w, eb.capW + D); });
    return w;
  }
  // Clear x in [-W, W] nearest `target`, given forbidden open intervals `blocks`
  // ([a, b] pairs). Returns null when the whole band is covered. `side` (optional,
  // −1 left / +1 right) picks the end when both are equally near.
  function clearSpot(blocks, target, W, side) {
    if (!blocks.length) return target;
    blocks.sort((p, q) => p[0] - q[0]);
    const eps = 1e-6;
    let a = blocks[0][0], b = blocks[0][1];
    for (let k = 1; k <= blocks.length; k++) {
      if (k < blocks.length && blocks[k][0] < b) { b = Math.max(b, blocks[k][1]); continue; }
      if (target > a && target < b) {                      // target is covered: nearest clear spots are this run's ends
        const okA = a >= -W - eps, okB = b <= W + eps;
        if (okA && okB) {
          const da = target - a, db = b - target;
          if (side && Math.abs(da - db) <= 1e-9 * Math.max(1, da, db)) return side > 0 ? b : a;
          return da <= db ? a : b;
        }
        return okA ? a : okB ? b : null;
      }
      if (k < blocks.length) { a = blocks[k][0]; b = blocks[k][1]; }
    }
    return target;
  }
  // One placement pass over points sorted by y (`order`). pts[i] = { y, pref, r }:
  // pixel y, a seeded offset whose sign breaks ties, and collision radius. Every
  // point aims for the column centre. Clearances scale by `s`.
  // keep[i] (optional) lists the x-intervals point i must stay out of (the error bar
  // when points go beside it, and a comparison label, see clearOfLabels); they never
  // scale, so markers may crowd each other before they cross the bar or the label.
  // A point with a clear spot equally near on both sides goes to the side holding
  // fewer points so far (its seeded side when they are level), so the column stays
  // balanced. Returns { xs, clean }; when a point finds no clear spot the pass
  // aborts (clean:false) unless `force`, which puts it in the least-crowded spot.
  function swarmPass(pts, order, W, s, force, keep) {
    const xs = new Array(pts.length).fill(0);
    const placed = [];
    let rMax = 0; pts.forEach((p) => { if (p.r > rMax) rMax = p.r; });
    const reach = (2 * rMax + SWARM_GAP) * s;
    let lo = 0, clean = true, left = 0, right = 0;
    for (const i of order) {
      const p = pts[i];
      const target = 0;
      if (!isFinite(p.y)) { xs[i] = target; continue; }   // not drawable (e.g. ≤ 0 on a log axis)
      while (lo < placed.length && pts[placed[lo]].y < p.y - reach) lo++;
      const blocks = [], bar = keep ? keep[i] : [];
      for (let k = lo; k < placed.length; k++) {
        // only markers that would overlap push each other aside (then SWARM_GAP apart); two
        // that merely come within the gap stay stacked, rather than one moving a fraction of a pixel
        const j = placed[k], d = (p.r + pts[j].r + SWARM_GAP) * s, dy = p.y - pts[j].y;
        if (dy < (p.r + pts[j].r) * s) { const w = Math.sqrt(d * d - dy * dy); blocks.push([xs[j] - w, xs[j] + w]); }
      }
      let x = clearSpot(bar.length ? blocks.concat(bar) : blocks, target, W, left < right ? -1 : right < left ? 1 : p.pref < 0 ? -1 : 1);
      if (x == null) {
        clean = false;
        if (!force) return { xs, clean };
        // Too dense to keep every marker clear: take the grid spot off the keep-outs
        // (when the point has any) overlapped by the fewest neighbours, nearest the
        // target on ties, so the pile spreads evenly.
        const steps = Math.min(60, Math.max(2, Math.ceil(2 * W / Math.max(1, p.r))));
        const step = (2 * W) / steps, cover = new Array(steps + 2).fill(0), coverBar = new Array(steps + 2).fill(0);
        const count = (list, into) => { if (step > 0) list.forEach(([a, b]) => {
          const g0 = Math.max(0, Math.ceil((a + W) / step - 1e-9)), g1 = Math.min(steps, Math.floor((b + W) / step + 1e-9));
          if (g0 <= g1) { into[g0]++; into[g1 + 1]--; }
        }); };
        count(blocks, cover); count(bar, coverBar);
        let best = target, bestB = Infinity, bestN = Infinity, run = 0, runB = 0;
        for (let g = 0; g <= steps; g++) {
          run += cover[g]; runB += coverBar[g];
          const c = -W + step * g;
          if (runB < bestB || (runB === bestB && (run < bestN || (run === bestN && Math.abs(c - target) < Math.abs(best - target))))) { bestB = runB; bestN = run; best = c; }
        }
        x = best;
      }
      xs[i] = x; placed.push(i);
      if (x < -1e-9) left++; else if (x > 1e-9) right++;
    }
    return { xs, clean };
  }
  // A row of near-equal values is centred on the column: the pass above grows a row one
  // point at a time from the centre, which leaves a pair, or any even-sized row, off to
  // one side. A row is a run of points each within half a marker of the next in y (the
  // rows swarmSlot sizes the slot for). It moves as a whole, and only if every point in
  // it then stays clear of the points outside the row, out of its keep-outs and
  // inside [-W, W].
  function centreRows(pts, order, xs, W, s, keep) {
    const seq = order.filter((i) => isFinite(pts[i].y)), eps = 1e-6;
    let rMax = 0; pts.forEach((p) => { if (p.r > rMax) rMax = p.r; });
    const reach = (2 * rMax + SWARM_GAP) * s;
    const sameRow = (i, j) => Math.abs(pts[j].y - pts[i].y) < (pts[i].r + pts[j].r + SWARM_GAP) * s / 2;
    for (let a = 0, b; a < seq.length; a = b) {
      b = a + 1;
      while (b < seq.length && sameRow(seq[b - 1], seq[b])) b++;
      if (b - a < 2) continue;
      let lo = Infinity, hi = -Infinity;
      for (let k = a; k < b; k++) { lo = Math.min(lo, xs[seq[k]]); hi = Math.max(hi, xs[seq[k]]); }
      const shift = -(lo + hi) / 2;
      if (Math.abs(shift) < eps || lo + shift < -W - eps || hi + shift > W + eps) continue;
      let ok = true;
      for (let k = a; k < b && ok; k++) {
        const i = seq[k], p = pts[i], x = xs[i] + shift;
        if (keep && keep[i].some(([u, v]) => x > u + eps && x < v - eps)) { ok = false; break; }
        const hits = (j) => { const d = (p.r + pts[j].r + SWARM_GAP) * s, dy = Math.abs(p.y - pts[j].y); return dy < (p.r + pts[j].r) * s && Math.abs(x - xs[j]) < Math.sqrt(d * d - dy * dy) - eps; };
        for (let m = a - 1; m >= 0 && p.y - pts[seq[m]].y < reach && ok; m--) if (hits(seq[m])) ok = false;
        for (let m = b; m < seq.length && pts[seq[m]].y - p.y < reach && ok; m++) if (hits(seq[m])) ok = false;
      }
      if (ok) for (let k = a; k < b; k++) xs[seq[k]] += shift;
    }
    return xs;
  }
  // Widest half-width a column's points may use: its own category slot, less the
  // marker radius and a small margin so neighbouring categories never merge.
  function columnReach(slot, pts) {
    let rMax = 0; pts.forEach((p) => { if (p.r > rMax) rMax = p.r; });
    return Math.max(0, slot / 2 - rMax - 2);
  }
  // Horizontal offsets for one column of points. W0 is the usual half-width of the
  // point cloud; when the points cannot all sit clear of one another there, the
  // cloud may widen up to Wmax (the category's own slot) before markers are
  // finally allowed to overlap partially. `bar` (optional, see errorBarShape) is the
  // column's error bar when points go beside it: they keep clear of it at every step.
  // Deterministic for identical input.
  function swarmOffsets(pts, W0, Wmax, bar) { return swarmLayout(pts, W0, Wmax, bar).xs; }
  // swarmOffsets plus the clearance scale `s` the layout needed (1 = markers fully
  // clear of one another). extra[i] (optional) adds x-intervals point i must avoid,
  // treated like the error bar's (comparison labels, see clearOfLabels).
  function swarmLayout(pts, W0, Wmax, bar, extra) {
    if (!pts.length) return { xs: [], s: 1 };
    W0 = Math.max(0, W0 || 0); Wmax = Math.max(W0, Wmax || 0);
    const yKey = (p) => (isFinite(p.y) ? p.y : Infinity);
    const order = pts.map((_, i) => i).sort((a, b) => { const ya = yKey(pts[a]), yb = yKey(pts[b]); return ya === yb ? a - b : ya < yb ? -1 : 1; });
    const keep = bar || extra ? pts.map((p, i) => (bar ? errorBarBlocks(bar, p.y, p.r) : []).concat(extra ? extra[i] : [])) : null;
    const tiers = [[W0, 1]];
    if (Wmax > W0) tiers.push([Wmax, 1]);
    tiers.push([Wmax, 0.75]);
    for (const [W, s] of tiers) {
      const r = swarmPass(pts, order, W, s, false, keep);
      if (r.clean) return { xs: centreRows(pts, order, r.xs, W, s, keep), s };
    }
    return { xs: swarmPass(pts, order, Wmax, 0.5, true, keep).xs, s: 0.5 };
  }
  // ---- comparison labels clear of the points ----
  // A point that would sit under a comparison label (p value or asterisks) slides
  // sideways within its column's usual reach; where there is no room it is drawn at
  // SIG_FADE opacity so the label reads. Its value and y never change.
  const SIG_FADE = 0.35;
  // markerSVG options for a point left under a label: fill and stroke at SIG_FADE of their own opacity.
  function fadeOpt(faded, opt) {
    if (!faded) return opt;
    const fo = opt.fillOpacity != null ? opt.fillOpacity : 1;
    return Object.assign({}, opt, { fillOpacity: +(fo * SIG_FADE).toFixed(3), strokeOpacity: SIG_FADE, attrs: (opt.attrs ? opt.attrs + ' ' : '') + 'data-faded="1"' });
  }
  // Does a marker of collision radius r centred at (px, py) touch box {x0, x1, y0, y1}?
  function touchesBox(bx, px, py, r) {
    const dx = px < bx.x0 ? bx.x0 - px : px > bx.x1 ? px - bx.x1 : 0;
    const dy = py < bx.y0 ? bx.y0 - py : py > bx.y1 ? py - bx.y1 : 0;
    return dx * dx + dy * dy < r * r - 1e-6;   // a marker the layout set just clear may round onto the edge
  }
  // Open x-intervals (offsets from column centre x) where a marker of radius r at y touches a box.
  function boxBlocks(boxes, x, y, r) {
    const out = [];
    if (!isFinite(y)) return out;
    boxes.forEach((bx) => {
      const dy = y < bx.y0 ? bx.y0 - y : y > bx.y1 ? y - bx.y1 : 0;
      if (dy < r) { const w = Math.sqrt(r * r - dy * dy); out.push([bx.x0 - x - w, bx.x1 - x + w]); }
    });
    return out;
  }
  // Offsets for one column centred at x whose points must keep off the label `boxes`
  // (see sigLayout), and faded[i] = point i still touches one. When no point touches a
  // label the plain swarm layout is returned as is, so such figures are unchanged. A
  // point that no spot in [-Wmax, Wmax] clears is not steered (it is faded), and the
  // steered layout is kept only if markers stay as clear of one another as before.
  function clearOfLabels(pts, x, W0, Wmax, bar, boxes) {
    const plain = swarmLayout(pts, W0, Wmax, bar);
    const hit = (xs) => pts.map((p, i) => isFinite(p.y) && boxes.some((bx) => touchesBox(bx, x + xs[i], p.y, p.r)));
    let xs = plain.xs, faded = hit(xs);
    if (!faded.some(Boolean)) return { xs, faded };
    const reach = Math.max(W0 || 0, Wmax || 0);
    const extra = pts.map((p) => {
      const blk = boxBlocks(boxes, x, p.y, p.r);
      if (!blk.length) return blk;
      const all = blk.concat(bar ? errorBarBlocks(bar, p.y, p.r) : []);
      return clearSpot(all, 0, reach) == null ? [] : blk;
    });
    const moved = swarmLayout(pts, W0, Wmax, bar, extra);
    if (moved.s >= plain.s) { xs = moved.xs; faded = hit(xs); }
    return { xs, faded };
  }

  // ---- numeric helpers ----
  function mean(a) { return a.reduce((s, v) => s + v, 0) / a.length; }
  function sd(a) { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); }
  function sem(a) { return sd(a) / Math.sqrt(a.length); }
  // Geometric mean, for the error-bar choice "Geometric mean only" (project version 26): NaN
  // unless every value is positive.
  function gmean(a) { return a.length && a.every((v) => v > 0) ? Math.exp(mean(a.map(Math.log))) : NaN; }
  // The median error-bar choices (project version 28): "Median only", and the median with its
  // interquartile range, its range (smallest to largest value) or its 95% confidence interval.
  const MEDIAN_ERRORS = ['median', 'median-iqr', 'median-range', 'median-ci95'];
  const isMedianError = (errType) => MEDIAN_ERRORS.includes(errType);
  // A percentile by Prism's rule (GraphPad Statistics Guide, "Quartiles and the interquartile
  // range"; Hyndman & Fan 1996, definition 6): the rank R = p(n + 1), interpolated between the
  // values ranked either side of it, or the smallest or largest value when R falls outside 1..n.
  // `s` is sorted.
  function percentileOf(s, p) {
    const n = s.length, R = p * (n + 1);
    if (R <= 1) return s[0];
    if (R >= n) return s[n - 1];
    const j = Math.floor(R);
    return s[j - 1] + (R - j) * (s[j] - s[j - 1]);
  }
  // The 95% CI of the median as Prism computes it (Zar 2010, Biostatistical Analysis, 5th ed.,
  // pp. 548-549): from the (c + 1)th to the (n - c)th smallest value, c being the largest count
  // with P(B <= c) <= 0.025 for B ~ binomial(n, 1/2). Its ends are data values and its actual
  // confidence, 1 - 2 P(B <= c), is at least 95%. With five values or fewer no interval reaches
  // 95% (P(B = 0) = 2^-n > 0.025), so there is none: null. `s` is sorted.
  function medianCI95(s) {
    const n = s.length;
    let c = -1, below = 0, cum = 0, logP = -n * Math.LN2;   // log P(B = 0)
    for (let k = 0; k < n; k++) {
      if (k > 0) logP += Math.log((n - k + 1) / k);
      cum += Math.exp(logP);
      if (cum > 0.025) break;
      c = k; below = cum;
    }
    return c < 0 ? null : { lo: s[c], hi: s[n - 1 - c], level: 1 - 2 * below };
  }
  // A group's median and the ends of its bar for a median choice: { m, lo, hi }, with lo = hi = m
  // for "Median only", and `none: true` (lo = hi = m) when a 95% CI cannot be computed.
  function medianStat(values, errType) {
    const s = values.slice().sort((a, b) => a - b), n = s.length, m = quantile(s, 0.5);
    if (errType === 'median-iqr') return { m, lo: percentileOf(s, 0.25), hi: percentileOf(s, 0.75) };
    if (errType === 'median-range') return { m, lo: s[0], hi: s[n - 1] };
    if (errType === 'median-ci95') { const ci = medianCI95(s); return ci ? { m, lo: ci.lo, hi: ci.hi, level: ci.level } : { m, lo: m, hi: m, none: true }; }
    return { m, lo: m, hi: m };
  }
  // The ends of a group's error bar (m +/- err, or a median choice's own ends), and whether it has a
  // bar to draw.
  const upperEnd = (st) => (st.hi !== undefined ? st.hi : st.m + st.err);
  const lowerEnd = (st) => (st.lo !== undefined ? st.lo : st.m - st.err);
  const hasBar = (st) => (st.hi !== undefined ? st.hi > st.m || st.lo < st.m : st.err > 0);
  function quantile(s, p) { const n = s.length; if (n === 1) return s[0]; const h = (n - 1) * p, lo = Math.floor(h); return s[lo] + (h - lo) * (s[Math.min(lo + 1, n - 1)] - s[lo]); }
  function tcrit95(df) { // small lookup, good enough for CI whiskers
    const tbl = { 1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228, 12: 2.179, 15: 2.131, 20: 2.086, 30: 2.042, 60: 2.000 };
    if (tbl[df]) return tbl[df]; if (df > 60) return 1.96; const ks = Object.keys(tbl).map(Number).sort((a, b) => a - b); let k = ks[0]; for (const kk of ks) if (kk <= df) k = kk; return tbl[k]; }

  function niceNum(range, round) {
    const exp = Math.floor(Math.log10(range || 1));
    const f = (range || 1) / Math.pow(10, exp);
    let nf;
    if (round) nf = f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10;
    else nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
    return nf * Math.pow(10, exp);
  }
  function niceTicks(min, max, n = 5) {
    if (!isFinite(min) || !isFinite(max)) { min = 0; max = 1; }
    if (min === max) { min -= 1; max += 1; }
    const range = niceNum(max - min, false);
    const step = niceNum(range / (n - 1), true);
    const nmin = Math.floor(min / step) * step;
    const nmax = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = nmin; v <= nmax + step * 0.5; v += step) ticks.push(+v.toPrecision(12));
    return { ticks, min: nmin, max: nmax };
  }
  function fmt(v) {
    if (v === 0) return '0';
    const a = Math.abs(v);
    if (a >= 1e4 || a < 1e-3) return v.toExponential(1);
    return (+v.toPrecision(4)).toString();
  }
  const esc = (s) => String(s).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
  // Axis-label text: ^{…} / _{…} become superscript / subscript runs; other text is drawn as before.
  const richLabel = (s) => (FigureSVG.hasScripts(s) ? FigureSVG.richMarkup(s) : esc(s));
  const escAttr = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  // most-frequent value(s); null when every value is unique (no meaningful mode)
  function modeOf(a) {
    const counts = new Map();
    a.forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
    let bestC = 0; counts.forEach((c) => { if (c > bestC) bestC = c; });
    if (bestC <= 1) return null;
    const modes = []; counts.forEach((c, v) => { if (c === bestC) modes.push(v); });
    return modes.sort((x, y) => x - y);
  }

  // ---- shared frame ----
  let frameSink = null;   // set by withPlotFrame for the length of one build
  function frame(opts) {
    // Sizes are numbers: a size given as text is read as its number, anything else as the default.
    const W = +opts.width || 580, H = +opts.height || 420;
    const m = Object.assign({ top: 46, right: 24, bottom: 64, left: 70 }, opts.margin || {});
    for (const side of ['top', 'right', 'bottom', 'left']) if (typeof m[side] !== 'number') m[side] = +m[side] || 0;
    // A canvas smaller than its margins leaves no plot area; never a negative one (invalid SVG).
    const pw = Math.max(0, W - m.left - m.right), ph = Math.max(0, H - m.top - m.bottom);
    // padL: extra left margin a compact figure adds to centre its plot (see columnFrame)
    const f = { W, H, m, pw, ph, x0: m.left, x1: m.left + pw, y0: m.top, y1: m.top + ph, padL: +opts.padL || 0 };
    if (frameSink) frameSink(f);
    return f;
  }
  // Runs build() (which draws one chart) and reports that chart's plot area and
  // margins in viewBox units, without changing its output. Column charts lay out a
  // provisional frame before the real one, so the last frame is the plot.
  function withPlotFrame(build) {
    let last = null; const outer = frameSink;
    frameSink = (f) => { last = f; };
    try {
      const svg = build();
      return { svg, plot: last && { x: last.x0, y: last.y0, w: last.pw, h: last.ph, marginW: last.m.left + last.m.right, marginH: last.m.top + last.m.bottom } };
    } finally { frameSink = outer; }
  }
  // The title is centred over the plot area (the axes), not the whole canvas: the y-axis
  // numbers and title make the left margin wider than the right, so the canvas centre sits
  // left of the bars. A title too long to fit there is moved only as far as it must to stay
  // TITLE_EDGE inside the canvas; one wider than the canvas keeps the canvas centre.
  const TITLE_EDGE = 4;
  function titleX(f, title, ts) {
    const half = textWidth(title, ts.titleSize, ts.bold, ts.family) / 2;
    const lo = half + TITLE_EDGE, hi = f.W - half - TITLE_EDGE;
    if (lo > hi) return f.W / 2;
    return +Math.min(hi, Math.max(lo, (f.x0 + f.x1) / 2)).toFixed(2);
  }
  function open(f, title, ts) {
    ts = ts || textStyleOf(null);
    return `<svg viewBox="0 0 ${f.W} ${f.H}" xmlns="http://www.w3.org/2000/svg" font-family="${FigureSVG.FAMILIES[ts.family]}" style="background:#fff">` +
      `<rect x="0" y="0" width="${f.W}" height="${f.H}" fill="#ffffff"/>` +
      (title ? `<text x="${titleX(f, title, ts)}" y="26" text-anchor="middle" font-size="${ts.titleSize}" font-weight="${ts.titleWeight}" fill="#1c2733">${esc(title)}</text>` : '');
  }
  function yAxis(f, sc, label, ts, mk) {
    mk = mk || markStyleOf(null);
    ts = ts || textStyleOf(null);
    let s = `<line x1="${f.x0}" y1="${f.y0}" x2="${f.x0}" y2="${f.y1}" stroke="#1c2733" stroke-width="${mw(mk.axis, 1.3)}"/>`;
    sc.ticks.forEach((t) => {
      const y = sc.toY(t);
      if (y < f.y0 - 0.5 || y > f.y1 + 0.5) return;
      s += `<line x1="${f.x0 - 5}" y1="${y}" x2="${f.x0}" y2="${y}" stroke="#1c2733" stroke-width="${mw(mk.axis, 1.1)}"/>`;
      s += `<text x="${f.x0 - 9}" y="${y + 4}" text-anchor="end" font-size="${ts.tickSize}" fill="#5b6b7b">${(sc.fmt || fmt)(t)}</text>`;
    });
    if (label) s += `<text transform="translate(${yTitleX(f, yTickLabels(sc, f.ph), ts)},${(f.y0 + f.y1) / 2}) rotate(-90)" text-anchor="middle" font-size="${ts.labelSize}" font-weight="${ts.labelWeight}" fill="#1c2733">${richLabel(label)}</text>`;
    return s;
  }
  // ---- y-axis title: a constant gap from the tick numbers ----
  // The title sits Y_TITLE_GAP left of the widest tick number, whatever its digits,
  // and the left margin is sized to fit: title, gap, numbers, tick marks. Five-digit
  // numbers give the former fixed margin of 70; shorter ones bring the axis closer.
  const Y_TITLE_X = 18;     // title baseline from the figure's left edge
  const Y_TITLE_GAP = 10;   // title baseline to the widest tick number
  const Y_TICK_OUT = 9;     // tick numbers end this far left of the axis
  // the tick numbers yAxis draws on a plot ph tall (it skips ticks outside the plot)
  function yTickLabels(sc, ph) {
    const tol = ph > 0 ? 0.5 / ph : 0;
    return sc.ticks.filter((t) => { const fr = sc.frac(t); return fr >= -tol && fr <= 1 + tol; }).map((t) => String((sc.fmt || fmt)(t)));
  }
  function yTickWidth(labels, ts) { return labels.reduce((w, l) => Math.max(w, textWidth(l, ts.tickSize, false, ts.family)), 0); }
  function yAxisLeft(labels, ts) { return Math.ceil(Y_TITLE_X + Y_TITLE_GAP + yTickWidth(labels, ts) + Y_TICK_OUT); }
  function yTitleX(f, labels, ts) { return +(f.x0 - Y_TICK_OUT - yTickWidth(labels, ts) - Y_TITLE_GAP).toFixed(2); }
  // `margin` with its left side sized for the y axis of scale `sc` (chosen before the
  // frame). An explicit margin.left is kept. `room` is extra width left of the title
  // (a legend placed at the left).
  function yMargin(opts, margin, sc, ts, room) {
    const m = Object.assign({ top: 46, right: 24, bottom: 64 }, margin || {});
    if (m.left == null) m.left = (room || 0) + yAxisLeft(yTickLabels(sc, ((opts && opts.height) || 420) - m.top - m.bottom), ts);
    return m;
  }
  // Width a legend at the left needs so its longest name ends clear of the y-axis title.
  function legendLeftRoom(names, ts) {
    return Math.ceil(32 + names.reduce((w, nm) => Math.max(w, textWidth(nm, ts.legendSize, false, ts.family)), 0) + 0.8 * ts.labelSize);
  }
  // ---- axis scaling: linear/log, auto or custom range, plain/scientific labels ----
  let _uid = 0;
  function mkFmt(axis) {
    if (axis && axis.sci) return (v) => (v === 0 ? '0' : (+v).toExponential(1));
    return fmt;
  }
  // With axis.fixedDecimals every tick of a linear axis is labelled with
  // the same number of decimals, e.g. 0.0, 0.5, 1.0 instead of 0, 0.5, 1.
  function fixedFmt(ticks) {
    const dec = (v) => { const s = String(+(+v).toPrecision(12)); return /e/i.test(s) ? 0 : (s.split('.')[1] || '').length; };
    const d = Math.min(6, Math.max(0, ...ticks.map(dec)));
    return (v) => (+v).toFixed(d);
  }
  function niceCustom(min, max, nticks) {
    const step = niceNum((max - min) / ((nticks || 6) - 1), true) || 1;
    const ticks = [];
    for (let v = Math.ceil(min / step) * step; v <= max + step * 0.5; v += step) ticks.push(+v.toPrecision(12));
    if (!ticks.length) ticks.push(min, max);
    return ticks;
  }
  // ticks at a user-specified interval across [min,max]; returns [] when the step is
  // unusable (non-positive, or so fine it would yield an absurd number of ticks) so
  // callers can fall back to the automatic ticks.
  function ticksByStep(min, max, step) {
    if (!(step > 0) || !isFinite(min) || !isFinite(max) || !(max > min)) return [];
    if ((max - min) / step > 1000) return [];
    const ticks = [], eps = step * 1e-6;
    for (let v = Math.ceil((min - eps) / step) * step; v <= max + eps; v += step) ticks.push(+v.toPrecision(12));
    return ticks;
  }
  // axis: {auto,min,max,log,sci,step}. Returns {ticks,min,max,log,fmt(v),frac(v)}. frac maps value → 0..1.
  function axisScale(dataLo, dataHi, axis, nticks) {
    axis = axis || {}; nticks = nticks || 6;
    const cMin = (axis.auto === false && axis.min !== '' && axis.min != null && isFinite(+axis.min)) ? +axis.min : null;
    const cMax = (axis.auto === false && axis.max !== '' && axis.max != null && isFinite(+axis.max)) ? +axis.max : null;
    // custom tick interval applies to linear axes whether the range is auto or fixed
    const cStep = (axis.step !== '' && axis.step != null && isFinite(+axis.step) && +axis.step > 0) ? +axis.step : null;
    if (axis.log) {
      const hi = cMax != null ? cMax : dataHi;
      let lo = cMin != null ? cMin : dataLo;
      if (hi > 0) {
        if (!(lo > 0)) lo = hi / 1000;
        const e0 = Math.floor(Math.log10(lo)), e1 = Math.max(e0 + 1, Math.ceil(Math.log10(hi)));
        const min = Math.pow(10, e0), max = Math.pow(10, e1), lmin = Math.log10(min), lmax = Math.log10(max);
        const ticks = []; for (let e = e0; e <= e1; e++) ticks.push(Math.pow(10, e));
        return { ticks, min, max, log: true, fmt: mkFmt(axis), frac: (v) => (Math.log10(v) - lmin) / (lmax - lmin) };
      }
      // no positive data → fall through to linear (builder flags this)
    }
    let min, max, ticks;
    if (cMin != null || cMax != null) {
      min = cMin != null ? cMin : dataLo; max = cMax != null ? cMax : dataHi;
      if (!(max > min)) { const nt = niceTicks(dataLo, dataHi, nticks); min = nt.min; max = nt.max; ticks = nt.ticks; }
      else ticks = niceCustom(min, max, nticks);
    } else { const nt = niceTicks(dataLo, dataHi, nticks); min = nt.min; max = nt.max; ticks = nt.ticks; }
    if (cStep) { const stepped = ticksByStep(min, max, cStep); if (stepped.length) ticks = stepped; }
    return { ticks, min, max, log: false, fmt: axis.fixedDecimals && !axis.sci ? fixedFmt(ticks) : mkFmt(axis), frac: (v) => (v - min) / (max - min) };
  }
  // attach the pixel mapping to a scale built before its frame (column charts size the
  // frame from the data, so they choose the axis range first)
  function withY(f, sc) {
    sc.toY = (v) => f.y1 - sc.frac(v) * f.ph;
    return sc;
  }
  // y of a bar's top or an error bar's end. A value a log axis cannot place (zero or below) goes
  // past the bottom of the plot, where the clip hides it: the bar or whisker runs off the axis, as
  // errorBarShape assumes, instead of writing NaN or Infinity into the SVG.
  function yOrBelow(f, sc, v) { return sc.log && !(v > 0) ? f.y1 + f.ph + 50 : sc.toY(v); }
  function baseVal(sc) { return sc.log ? sc.min : Math.max(0, sc.min); } // bar/area baseline

  // ---- clip plot area + out-of-range notice ----
  function clipWrap(f, uid, marks) {
    return `<clipPath id="pc_${uid}"><rect x="${f.x0}" y="${f.y0}" width="${f.pw}" height="${f.ph}"/></clipPath>` +
      `<g clip-path="url(#pc_${uid})">${marks}</g>`;
  }
  function tally(vals, sc, t) { vals.forEach((v) => { if (sc.log && !(v > 0)) t.log++; else if (v < sc.min - 1e-9 || v > sc.max + 1e-9) t.out++; }); }
  function noticeLines(t) {
    const lines = [];
    if (t.logFail) lines.push('⚠ Log axis needs positive data — showing linear');
    if (t.log) lines.push(`⚠ ${t.log} non-positive value${t.log > 1 ? 's' : ''} omitted (log axis)`);
    if (t.out) lines.push(`⚠ ${t.out} value${t.out > 1 ? 's' : ''} outside axis range not shown`);
    if (t.geo) lines.push(`⚠ Geometric mean needs positive values — not drawn for ${t.geo} group${t.geo > 1 ? 's' : ''}`);
    if (t.noCI) lines.push(`⚠ Median 95% CI needs 6 or more values — not drawn for ${t.noCI} ${t.noCIof || 'group'}${t.noCI > 1 ? 's' : ''}`);
    return lines;
  }
  function noticeSVG(f, t, ts) {
    const lines = noticeLines(t), size = ts ? ts.noteSize : 10.5;
    return lines.map((tx, i) => `<text x="${f.x0}" y="${f.H - 8 - (lines.length - 1 - i) * 13}" font-size="${size}" fill="#b45309">${esc(tx)}</text>`).join('');
  }
  // transparent per-category drag handles / drop targets (categorical charts).
  // tips[i], when given, adds hover-tooltip data-* attributes to that category's rect.
  function catHits(f, n, tips) {
    const slot = f.pw / n; let s = '';
    for (let i = 0; i < n; i++) s += `<rect class="cat-hit" data-i="${i}"${(tips && tips[i]) ? ' ' + tips[i] : ''} x="${f.x0 + slot * i}" y="${f.y0}" width="${slot}" height="${f.ph}" fill="transparent" style="cursor:grab"/>`;
    return s;
  }
  // per-bar hover stats (mean/median/mode/range) encoded as data-* attributes read by the app
  function statTip(name, values) {
    const s = values.slice().sort((a, b) => a - b);
    const md = modeOf(values);
    const modeStr = md == null ? '—' : md.map(fmt).join(', ');
    return `data-tip="1" data-name="${escAttr(name)}" data-n="${values.length}"` +
      ` data-mean="${fmt(mean(values))}" data-median="${fmt(quantile(s, 0.5))}"` +
      ` data-mode="${escAttr(modeStr)}" data-range="${fmt(s[0])} – ${fmt(s[s.length - 1])}"`;
  }

  // resolve significance-bracket appearance from opts.sigStyle, with back-compatible defaults
  function sigStyleOf(opts) {
    const st = (opts && opts.sigStyle) || {};
    return {
      notation: st.notation || 'stars',                                                  // 'stars' | 'pvalue' | 'psummary'
      color: st.color || '#1c2733',
      fontSize: st.fontSize != null && isFinite(+st.fontSize) ? +st.fontSize : 12.5,
      bold: st.bold !== false,
      showLine: st.showLine !== false,
      lineWidth: st.lineWidth != null && isFinite(+st.lineWidth) ? +st.lineWidth : 1.2,
      offsetPt: sigOffsetPt(st.offsetPt),                                                // every bracket, pt up (see sigShift)
    };
  }
  // ---- moving comparison brackets up or down ----
  // opts.sigStyle.offsetPt moves every bracket and a comparison's own offsetPt (an entry
  // of opts.sig) moves that one, in print points at 100 % size, positive up; the two add.
  // A bracket never goes lower than SIG_FLOOR above the bars, error bars or whiskers it
  // spans, and brackets stacked over it are pushed up to keep their spacing. Raised
  // brackets get as much extra room above the plot (sigRaise), so nothing is cut off.
  const SIG_OFFSET_PT = [-72, 72, 1];   // min, max, step
  const SIG_FLOOR = 5;
  function sigOffsetPt(v) {
    if (v == null || v === '' || !isFinite(+v)) return 0;
    return Math.min(SIG_OFFSET_PT[1], Math.max(SIG_OFFSET_PT[0], +v));
  }
  // How far one bracket moves up from its usual place, in viewBox units (0.75 pt each): the
  // offset of every bracket, its own, and both together.
  const allShift = (st) => st.offsetPt / 0.75;
  const ownShift = (b) => sigOffsetPt(b && b.offsetPt) / 0.75;
  function sigShift(st, b) { return allShift(st) + ownShift(b); }
  // Extra top margin the raised brackets of a graph need (0 when none is raised): the offset of
  // every bracket plus each one's own raise, since a raised bracket pushes the stack above it up.
  function sigRaise(opts) {
    const st = sigStyleOf(opts), shown = ((opts && opts.sig) || []).filter((b) => b && b.on !== false);
    return Math.max(0, allShift(st)) + shown.reduce((r, b) => r + Math.max(0, ownShift(b)), 0);
  }
  // The bracket lines of a chart SVG, in drawing order: [{ path, k }] where `path` is the line's
  // index among the SVG's <path> elements and k its comparison's index in opts.sig. It finds
  // the bracket lines in markup that has lost its data-sig attributes.
  function sigPaths(svg) {
    const out = [];
    let i = 0;
    for (const m of String(svg).matchAll(/<path\b[^>]*>/g)) { const k = /\sdata-sig="(\d+)"/.exec(m[0]); if (k) out.push({ path: i, k: +k[1] }); i++; }
    return out;
  }
  // ---- keeping a stack of brackets below the title ----
  // Bar, dot and box charts stack every shown bracket one row above the last, starting just
  // over the data, so three or more can climb into the title (or off the top of the canvas).
  // sigFitTop draws the chart, and when its highest bracket label reaches past SIG_TOP_GAP
  // under the title (or the canvas top) draws it again with that much more room on top
  // (opts.sigFit, read by sigRoom). A taller margin shrinks the plot, so the data, and the
  // brackets with them, come down by less than the added room: a few rounds settle it.
  // Charts whose brackets already fit are drawn once and come out unchanged.
  const SIG_TOP_GAP = 4;
  let sigTopSink = null;   // set by sigFitTop for one build: the highest label's top edge
  function noteSigTop(boxes) { if (sigTopSink && boxes.length) sigTopSink(Math.min(...boxes.map((b) => b.y0))); }
  function sigTopLimit(opts) {
    if (!opts || !opts.title) return SIG_TOP_GAP;
    return 26 + textStyleOf(opts).titleSize * 0.22 + SIG_TOP_GAP;   // the title's baseline is y 26 (see open)
  }
  function sigFitTop(opts, build) {
    opts = opts || {};
    const limit = sigTopLimit(opts), outer = sigTopSink;
    let extra = 0, svg = '';
    try {
      for (let round = 0; round < 4; round++) {
        let top = Infinity;
        sigTopSink = (y) => { top = y; };
        svg = build(extra ? Object.assign({}, opts, { sigFit: extra }) : opts);
        const over = limit - top;
        if (!(over > 0.5)) break;
        extra = Math.ceil(extra + over);
      }
    } finally { sigTopSink = outer; }
    return svg;
  }
  // A builder's margin with that room added on top (charts that draw brackets only).
  function sigRoom(margin, opts) {
    // at most 40 % of the canvas, so extreme offsets can never leave no plot at all
    const up = Math.min(sigRaise(opts) + ((opts && opts.sigFit) || 0), 0.4 * ((opts && opts.height) || 420));
    return up > 0 ? Object.assign({}, margin, { top: margin.top + up }) : margin;
  }
  // resolve title / axis-label / tick-number font appearance from opts.fontStyle (issue #16).
  // Back-compatible: with no fontStyle set (older or freshly-loaded figures) this returns the
  // original hardcoded sizes/weights, so existing figures render pixel-identically. One "label
  // size" scales axis titles, category names and tick numbers together, but category text and
  // (especially) numeric ticks stay progressively smaller and are damped/capped so a large
  // label size enlarges the headings without crowding the plot with oversized numbers.
  // The graph's typeface: a name from FigureSVG.FAMILIES. Unset (or a name this build does
  // not know) draws Arial.
  const FONT_FAMILIES = Object.keys(FigureSVG.FAMILIES);
  function fontFamilyOf(opts) {
    const f = opts && opts.fontStyle && opts.fontStyle.family;
    return FONT_FAMILIES.includes(f) ? f : 'Arial';
  }
  function textStyleOf(opts) {
    const st = (opts && opts.fontStyle) || {};
    const bold = st.bold !== false;                                  // default bold → title 650 / axis 600 as before
    const family = fontFamilyOf(opts);
    const common = { titleWeight: bold ? 650 : 400, labelWeight: bold ? 600 : 400, bold, family, hideKey: !!(opts && opts.hideKey) };
    // fontStyle.uniform gives every text element one size, so a single scale keeps all
    // the text of a graph at that size.
    if (st.uniform != null && isFinite(+st.uniform) && +st.uniform > 0) {
      const u = Math.min(24, Math.max(6, +st.uniform));
      return Object.assign({ titleSize: u, labelSize: u, catSize: u, tickSize: u, noteSize: u, legendSize: u, curveLegendSize: u, atRiskSize: u, annotationSize: u }, common);
    }
    let titleSize = st.titleSize != null && isFinite(+st.titleSize) ? +st.titleSize : 15.5;
    let labelSize = st.labelSize != null && isFinite(+st.labelSize) ? +st.labelSize : 12.5;
    titleSize = Math.min(40, Math.max(8, titleSize));
    labelSize = Math.min(22, Math.max(7, labelSize));
    const catSize = Math.max(7, labelSize - 0.5);                    // category / group names sit just under the axis title
    const tickSize = Math.max(7, Math.min(labelSize - 0.5, 11.5 + (labelSize - 12.5) * 0.6)); // numeric ticks: damped so they never dominate
    // fixed sizes of the smaller notes and keys (unchanged legacy values)
    return Object.assign({ titleSize, labelSize, catSize, tickSize, noteSize: 10.5, legendSize: 11.5, curveLegendSize: 12, atRiskSize: 10, annotationSize: 11.5 }, common);
  }
  // ---- mark sizes (issue: line thickness and point size) ----
  // opts.markStyle holds author-chosen sizes in print points at 100 % size (1 viewBox
  // unit = 0.75 pt). A missing key keeps each
  // builder's own number, so graphs without markStyle render byte-identically.
  // MARK_PT: [min, max, step] per key. MARK_FIELDS: the order and labels the ribbon shows.
  const MARK_PT = { borderPt: [0.25, 4, 0.25], pointPt: [2, 14, 0.5], pointBorderPt: [0.25, 3, 0.25], errorPt: [0.25, 4, 0.25], linePt: [0.25, 6, 0.25], axisPt: [0.25, 4, 0.25] };
  const MARK_FIELDS = [['borderPt', 'Bar and box border (pt)'], ['pointPt', 'Point size (pt)'], ['pointBorderPt', 'Point border (pt)'],
    ['errorPt', 'Error bars (pt)'], ['linePt', 'Lines and curves (pt)'], ['axisPt', 'Axes (pt)']];
  // Which sizes each chart type draws (the chart type ids of fromSpec).
  const MARK_USES = {
    bar: ['borderPt', 'pointPt', 'pointBorderPt', 'errorPt', 'axisPt'],
    dot: ['pointPt', 'pointBorderPt', 'errorPt', 'axisPt'],
    box: ['borderPt', 'pointPt', 'pointBorderPt', 'errorPt', 'axisPt'],
    paired: ['pointPt', 'linePt', 'axisPt'],
    xy: ['pointPt', 'pointBorderPt', 'linePt', 'axisPt'],
    survival: ['linePt', 'axisPt'],
    grouped: ['borderPt', 'errorPt', 'axisPt'],
    'grouped-line': ['pointPt', 'pointBorderPt', 'errorPt', 'linePt', 'axisPt'],
  };
  // A stored markStyle, checked: known keys, in range, rounded to the step. null when empty.
  function normalizeMarkStyle(m) {
    if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
    const out = {};
    for (const key of Object.keys(MARK_PT)) {
      const [min, max, step] = MARK_PT[key], v = m[key];
      if (typeof v === 'number' && isFinite(v) && v >= min && v <= max) out[key] = Math.round(v / step) * step;
    }
    return Object.keys(out).length ? out : null;
  }
  // The chosen sizes in viewBox units (point: a radius); null = not chosen.
  function markStyleOf(opts) {
    const m = normalizeMarkStyle(opts && opts.markStyle) || {}, units = (v) => (v == null ? null : v / 0.75);
    return { border: units(m.borderPt), point: m.pointPt == null ? null : m.pointPt / 2 / 0.75, pointBorder: units(m.pointBorderPt),
      error: units(m.errorPt), line: units(m.linePt), axis: units(m.axisPt) };
  }
  // One width or radius: the builder's own number, or the chosen size times `ratio`
  // (a companion element keeps its proportion to the main one).
  function mw(chosen, base, ratio) { return chosen == null ? base : Math.round(chosen * (ratio || 1) * 100) / 100; }

  // Bar outline (issue #14). By default the border matches the fill color at the
  // builder's base width; opts.barBorder = { color, bold } lets the figure recolor
  // the stroke (e.g. black outlines) and/or thicken it. `fillCol` is the bar's fill,
  // `base` the builder's default stroke width. Returns a ready `stroke=… stroke-width=…`.
  function barBorderOf(opts, fillCol, base, cap) {
    const b = (opts && opts.barBorder) || {};
    const color = b.color || fillCol;
    const chosen = markStyleOf(opts).border;
    // A chosen border wins over "Bold border". cap keeps legend swatches readable.
    const width = chosen != null ? (cap ? Math.min(chosen, cap) : chosen) : b.bold ? Math.max(base * 2.2, 2.6) : base;
    return { color, width, attr: `stroke="${escAttr(color)}" stroke-width="${width.toFixed(2)}"` };
  }
  // Bar fill opacity (0 = see-through, 1 = solid). opts.barOpacity is the figure's
  // "Bar transparency" setting; without it each builder keeps its own default (`base`).
  function barOpacityOf(opts, base) {
    const v = opts && opts.barOpacity;
    return (v != null && v !== '' && isFinite(+v)) ? Math.max(0, Math.min(1, +v)) : base;
  }
  // Colour of the individual points drawn over a bar: the bar's own colour unless the
  // figure sets one colour for every point (opts.pointColor).
  function barPointColor(opts, barCol) { return (opts && opts.pointColor) || barCol; }
  // label for one bracket from its p-value per the chosen notation; falls back to a
  // pre-stored label (figures saved before p-values were retained) when p is absent.
  function sigLabel(b, notation) {
    const p = b.p;
    if (p == null || isNaN(p)) return b.label != null ? String(b.label) : '';
    if (notation === 'pvalue') return p < 0.0001 ? 'p < 0.0001' : p > 0.9999 ? 'p > 0.9999' : 'p = ' + (+p.toFixed(4));
    if (notation === 'psummary') return p < 0.0001 ? 'p < 0.0001' : p < 0.001 ? 'p < 0.001' : p < 0.01 ? 'p < 0.01' : p < 0.05 ? 'p < 0.05' : 'ns';
    return p < 0.0001 ? '****' : p < 0.001 ? '***' : p < 0.01 ? '**' : p < 0.05 ? '*' : 'ns';
  }

  // significance brackets above plot. sig:[{i,j,label,p?,on?}] referencing x-centers cx[].
  // Entries with on===false are hidden (the graph's "Comparisons shown" list toggles them).
  // Geometry of every shown bracket, used both to draw it and to keep points off its
  // label: [{ b, x1, x2, y (tick feet), top (line), label, tx, ty (text anchor), box }].
  // `marks` (optional), per column: the drawn markers as [{ y (centre), r (collision radius) }].
  // A bracket sits above every marker drawn in the columns it spans.
  function sigLayout(cx, topAt, sig, st, family, marks) {
    const shown = (sig || []).filter((b) => b.on !== false);
    if (!shown.length) return [];
    const h = 6, gap = st.fontSize + 9.5;   // stack spacing tracks text size (22 at the default)
    const out = [];
    let level = 0;
    const baseY = Math.min(...topAt) - 14;
    let above = Infinity;   // the highest bracket so far: the next one keeps a row above it
    shown.forEach((b) => {
      const x1 = cx[b.i], x2 = cx[b.j];
      if (x1 == null || x2 == null) return;
      // its usual row moved by the offset of every bracket, held above what it spans and a
      // row above the brackets under it (which may push it up); then its own offset moves it
      // from there, under the same two limits, so each nudge shows. Unmoved brackets keep their row.
      const lo = Math.min(b.i, b.j), hi = Math.max(b.i, b.j);
      const floor = Math.min(...topAt.slice(lo, hi + 1)) - SIG_FLOOR;
      const hold = (v) => { if (v > floor) v = floor; if (v > above - gap + 1e-9) v = above - gap; return v; };
      // a row at or under the highest point of the columns it spans is raised above that point
      // first; the offsets then move it from there (so a bracket can still be lowered on
      // purpose). Rows already above the points take the same path as a graph without points.
      const row = hold(baseY - level * gap), clear = overMarks(row, marks, lo, hi);
      let y = clear < row ? hold(clear - allShift(st)) : hold(baseY - level * gap - allShift(st));
      const own = ownShift(b);
      if (own) y = hold(y - own);
      above = Math.min(above, y);
      const label = sigLabel(b, st.notation), tx = (x1 + x2) / 2, ty = y - h - 4;
      out.push({ b, k: sig.indexOf(b), x1, x2, y, top: y - h, label, tx, ty, box: sigTextBox(label, tx, ty, st, family) });
      level++;
    });
    return out;
  }
  // Room kept between a bracket's tick feet and the highest data point under it (viewBox units).
  const SIG_POINT_GAP = 6;
  // The tick-feet y, at or above `y`, that clears every marker drawn in columns lo..hi by
  // SIG_POINT_GAP. Only y is tested: points are placed sideways after the brackets, so their
  // x is not known yet.
  function overMarks(y, marks, lo, hi) {
    if (!marks) return y;
    let top = Infinity;
    for (let c = lo; c <= hi; c++) (marks[c] || []).forEach((m) => { if (m && isFinite(m.y) && isFinite(m.r)) top = Math.min(top, m.y - m.r); });
    return Math.min(y, top - SIG_POINT_GAP);
  }
  // Markers a column draws, for overMarks: values the axis cannot show (clipped by a
  // custom range, or ≤ 0 on a log axis) are not drawn and do not count.
  function drawnMarks(values, sc, rOf) {
    const out = [];
    values.forEach((v, vi) => {
      if ((sc.log && !(v > 0)) || v < sc.min - 1e-9 || v > sc.max + 1e-9) return;
      const y = sc.toY(v);
      if (isFinite(y)) out.push({ y, r: rOf(vi) });
    });
    return out;
  }
  // Rectangle a comparison label's text covers (centred on x, baseline y): its measured
  // width by the font size (0.78 above the baseline, 0.22 below), plus 2 px all round.
  function sigTextBox(label, x, y, st, family) {
    const w = textWidth(label, st.fontSize, st.bold, family), pad = 2;
    return { x0: x - w / 2 - pad, x1: x + w / 2 + pad, y0: y - st.fontSize * 0.78 - pad, y1: y + st.fontSize * 0.22 + pad };
  }
  function sigBrackets(items, style) {
    const st = style || sigStyleOf(null);
    const weight = st.bold ? 600 : 400;
    let s = '';
    // data-sig: the comparison's index in opts.sig, so a click can pick a bracket
    items.forEach(({ k, x1, x2, y, top, label, tx, ty }) => {
      if (st.showLine) s += `<path d="M${x1} ${y} L${x1} ${top} L${x2} ${top} L${x2} ${y}" fill="none" stroke="${escAttr(st.color)}" stroke-width="${st.lineWidth}" data-sig="${k}"/>`;
      s += `<text x="${tx}" y="${ty}" text-anchor="middle" font-size="${st.fontSize}" font-weight="${weight}" fill="${escAttr(st.color)}" data-sig="${k}">${esc(label)}</text>`;
    });
    return s;
  }
  // Grouped-bar brackets, in drawing order: [{ xL, xR, y (tick feet), label, tx, ty, box }].
  // Each endpoint is one bar; a bracket joins two bars in the same category (columns within
  // a row: {ca,ja,cb,jb} with ca===cb) or across categories (rows within a column, or any
  // cell vs any cell). Legacy figures used {cat,ja,jb}. The bracket clears every bar under
  // its span (not just the two endpoints) and its points (ptTop), and brackets that overlap
  // in x are stacked upward so multiple comparisons stay legible.
  function groupedSigLayout(sig, barX, cs, ptTop, sc, st, sigRow, family) {
    const errTop = (i, j) => { const c = cs[i] && cs[i][j]; return !c || c.empty ? null : sc.toY(c.hi !== undefined ? Math.max(c.m, c.hi) : c.m + Math.max(0, c.err)); };
    const barTop = (i, j) => { const top = errTop(i, j); if (top == null) return null; const pt = ptTop[i] && ptTop[i][j]; return isFinite(pt) ? Math.min(top, pt) : top; };
    const brackets = [];
    (sig || []).filter((g) => g.on !== false).forEach((g) => {
      const iA = g.ca != null ? g.ca : g.cat, iB = g.cb != null ? g.cb : g.cat;
      const rowA = barX[iA], rowB = barX[iB];
      if (!rowA || !rowB || rowA[g.ja] == null || rowB[g.jb] == null) return;
      const xL = Math.min(rowA[g.ja], rowB[g.jb]), xR = Math.max(rowA[g.ja], rowB[g.jb]);
      let clear = Infinity, bars = Infinity;
      barX.forEach((row, i) => row.forEach((bx, j) => { if (bx >= xL - 0.5 && bx <= xR + 0.5) { const ty = barTop(i, j); if (ty != null) { clear = Math.min(clear, ty); bars = Math.min(bars, errTop(i, j)); } } }));
      if (!isFinite(clear)) clear = bars = sc.toY(baseVal(sc));
      // moved by the offset of every bracket, never lower than just above the bars and error bars it spans
      brackets.push({ g, k: sig.indexOf(g), xL, xR, floor: bars - SIG_FLOOR, base: Math.min(clear - 12 - allShift(st), bars - SIG_FLOOR) });
    });
    brackets.sort((p, q) => (p.xR - p.xL) - (q.xR - q.xL)); // narrow brackets sit low; wider ones stack above
    const placed = [];
    return brackets.map((bk) => {
      // a row above the brackets under it, never below its floor; then its own offset moves it
      // from there under the same limits, so each nudge shows
      const hold = (v) => { placed.forEach((p) => { if (bk.xR >= p.xL - 0.5 && bk.xL <= p.xR + 0.5) v = Math.min(v, p.y - sigRow); }); return Math.min(v, bk.floor); };
      let y = hold(bk.base);
      const own = ownShift(bk.g);
      if (own) y = hold(y - own);
      placed.push({ xL: bk.xL, xR: bk.xR, y });
      const label = sigLabel(bk.g, st.notation), tx = (bk.xL + bk.xR) / 2, ty = y - 8;
      return { k: bk.k, xL: bk.xL, xR: bk.xR, y, label, tx, ty, box: sigTextBox(label, tx, ty, st, family) };
    });
  }

  // Width of a categorical mark (bar / box / point cloud) within its per-category
  // slot. When opts.barWidth is set it is an explicit fraction of the slot (clamped
  // to 0.05–1) so users can tighten or spread the categories along the x-axis;
  // unset falls back to the legacy cap-based sizing so existing figures are
  // unchanged. See issue #15 (adjustable bar/column width & spacing).
  function slotWidth(opts, slot, mult, cap) {
    const bw = opts && opts.barWidth;
    if (bw != null && isFinite(+bw) && +bw > 0) return slot * Math.min(1, Math.max(0.05, +bw));
    return Math.min(cap, slot * mult);
  }

  // ---- compact column spacing ----
  // Categorical charts used to spread their columns across the full default plot
  // width, so a figure with two or three bars had gaps three times wider than the
  // bars. By default the plot is now sized to its categories: each gets a slot for
  // its mark plus a modest gap, widened only where a category name or a dense column
  // of points needs the room. The plot never grows past the legacy width, so charts
  // with many categories are unchanged. opts.compactSpacing === false (or an explicit
  // opts.width) restores the full-width layout.
  const FIG_W = 580;      // default figure width (viewBox units)
  const COL_SLOT = 90;    // compact slot per category: a 54 px bar (60%) and a 36 px gap
  const BOX_KEY = 'box: median & IQR · whiskers: 1.5×IQR';
  function compactSpacing(opts) { return !(opts && (opts.compactSpacing === false || +opts.width > 0)); }
  // Approximate rendered width (px) of `str` in the figure font. Builders also run
  // without a DOM (exports, Node tests), so this uses Helvetica/Arial advance widths
  // grouped into a few classes, rounded up; bold text is about 7% wider. Courier New
  // is monospaced (0.6 em a character); Georgia and Verdana are scaled from Arial by
  // their measured average widths (about 1.04–1.13 and 1.13–1.21, regular–bold), rounded
  // up; Times New Roman is narrower than Arial, so Arial's widths leave it room.
  const FAMILY_WIDTH = { 'Georgia': 1.12, 'Verdana': 1.2 };
  function textWidth(str, size, bold, family) {
    let em = 0;
    if (family === 'Courier New') return [...String(str == null ? '' : str)].length * 0.6 * size * (bold ? 1.07 : 1);
    for (const ch of String(str == null ? '' : str)) {
      if ('iljI.,:;!|\''.includes(ch)) em += 0.25;
      else if ('ftr ()[]-/'.includes(ch)) em += 0.34;
      else if ('mwMW%@'.includes(ch)) em += 0.88;
      else if (ch >= 'A' && ch <= 'Z') em += 0.7;
      else if (ch.charCodeAt(0) < 128) em += 0.57;    // lowercase, digits, other ASCII
      else em += 0.8;                                 // µ, ±, ⚠ and other symbols
    }
    return em * size * (bold ? 1.07 : 1) * (FAMILY_WIDTH[family] || 1);
  }
  // Slot a column of markers needs so near-equal values can sit side by side: points
  // within half a diameter of one another in y are packed one diameter apart outward
  // from the centre, and columnReach keeps a marker radius plus 2 px inside the slot.
  // Beside the column's error bar (`bar`, in the same y units; only when points go beside
  // it) a row instead starts on both sides of the whisker's keep-out and packs outward.
  // ys: pixel offsets (non-finite = not drawn); r: the column's largest marker radius.
  function swarmSlot(ys, r, bar) {
    const d = 2 * r + SWARM_GAP, s = ys.filter((y) => isFinite(y)).sort((a, b) => a - b);
    let half = 0;
    for (let i = 0, j = 0; i < s.length; i++) {
      while (s[i] - s[j] > d / 2) j++;
      const k = i - j + 1, K = bar ? errorBarReach(bar, s[j], s[i], r) : 0;
      half = Math.max(half, K > 0 ? K + (Math.ceil(k / 2) - 1) * d : Math.ceil((k - 1) / 2) * d);
    }
    return 2 * half + 2 * r + 4;
  }
  // Compact slot for categories named `labels`: the base slot, widened so neighbouring
  // names don't collide and so each entry of `swarm` (a column's slot need) fits.
  function compactSlot(base, labels, ts, swarm) {
    let slot = base;
    labels.forEach((name) => { slot = Math.max(slot, textWidth(name, ts.catSize, false, ts.family) + 10); });
    (swarm || []).forEach((w) => { slot = Math.max(slot, w); });
    return slot;
  }
  // Least plot width the bottom-row notes need: warnings run right from the plot's
  // left edge and the key (e.g. "mean ± SEM") ends at its right edge, so together
  // they must fit across the plot; a key alone may overhang into the left margin.
  function bottomRowPlot(m, keyText, t, size, family) {
    size = size || 10.5;
    const key = keyText ? textWidth(keyText, size, false, family) : 0;
    const warn = noticeLines(t).reduce((w, line) => Math.max(w, textWidth(line, size, false, family)), 0);
    return warn ? warn + (key ? key + 12 : 0) : key - m.left + 8;
  }
  // Frame for a categorical chart (bar, dot, box, grouped bar). With compact spacing
  // the plot holds n slots of `slot` px, at least minPlot wide and never wider than
  // the legacy plot. A figure that needs more width than that (minFigure, e.g. for a
  // long title) pads both sides, keeping the columns together under the title.
  function columnFrame(opts, margin, n, slot, minPlot, minFigure) {
    const m = Object.assign({ top: 46, right: 24, bottom: 64, left: 70 }, margin || {});
    const base = Object.assign({}, opts, { margin: m });
    if (!compactSpacing(opts) || !(n > 0)) return frame(base);
    const pw = Math.ceil(Math.min(FIG_W - m.left - m.right, Math.max(n * slot, minPlot || 0)));
    const w = m.left + pw + m.right;
    const extra = Math.ceil(Math.max(0, Math.min(FIG_W, minFigure || 0) - w));
    const padL = Math.floor(extra / 2);
    return frame(Object.assign(base, { width: w + extra, padL, margin: Object.assign({}, m, { left: m.left + padL, right: m.right + extra - padL }) }));
  }
  function titleRoom(title, ts) { return title ? textWidth(title, ts.titleSize, ts.bold, ts.family) + 24 : 0; }

  // ---- slanted category names (opts.xLabelAngle === 45) ----
  // The chart types whose x axis carries category names; only these slant them.
  const SLANT_CHARTS = ['bar', 'dot', 'box', 'paired', 'grouped', 'grouped-line'];
  // Chart types that draw a key naming each data set (opts.showLegend false hides it; absent = shown).
  const LEGEND_CHARTS = ['grouped', 'grouped-line', 'survival'];
  // Chart types with two factors: the table's rows along the x axis and its column groups as the series
  // (colours, legend). opts.swapFactors (true; absent = as in the table) swaps them (groupedAsDrawn).
  const SWAP_CHARTS = ['grouped', 'grouped-line'];
  const SLANT_C = Math.SQRT1_2;          // cos 45° = sin 45°
  const SLANT_ASC = 0.92, SLANT_DESC = 0.22, SLANT_PAD = 2;   // Arial line box above / below the baseline (em), edge pad
  // A set width keeps at least this much plot while its left margin grows for slanted names; the margin
  // the drawing then reports makes the smallest-size hint grow until the names fit.
  const SLANT_MIN_PLOT = 1;
  const slanted = (opts) => !!opts && opts.xLabelAngle === 45;
  // Where a slanted name ends: just under its tick, the middle of its end on the tick's line.
  function slantAnchor(x, y1, size) { return { x: +(x + 0.25 * size).toFixed(2), y: +(y1 + 6 + 0.55 * size).toFixed(2) }; }
  // A category name under the x axis at x. Level: the markup every builder drew before.
  // Slanted: turned 45° about its end, reading upward to the right; size and weight unchanged.
  function catText(opts, x, y1, size, attrs, body) {
    if (!slanted(opts)) return `<text x="${x}" y="${y1 + 18}" text-anchor="middle" font-size="${size}"${attrs}>${body}</text>`;
    const a = slantAnchor(x, y1, size);
    return `<text transform="translate(${a.x},${a.y}) rotate(-45)" text-anchor="end" font-size="${size}"${attrs}>${body}</text>`;
  }
  // Room slanted names need, or null when level: `bottom` extra units below the plot for the
  // longest name, `reach` how far the first name runs left of its tick.
  function slantRoom(opts, names, size, bold, family) {
    if (!slanted(opts) || !names.length) return null;
    // A name retyped in a figure (opts.slantRoomText: { name: words }) gets room for the longer of the two.
    const own = (n) => { const t = opts.slantRoomText && Object.prototype.hasOwnProperty.call(opts.slantRoomText, n) ? String(opts.slantRoomText[n]) : null; return t != null && textWidth(t, size, bold, family) > textWidth(n, size, bold, family) ? t : n; };
    names = names.map((n) => own(String(n)));
    const len = (s) => textWidth(s, size, bold, family);
    const depth = 6 + 0.55 * size + SLANT_C * (Math.max(...names.map(len)) + SLANT_DESC * size);
    return { bottom: Math.max(0, Math.ceil(depth + SLANT_PAD - (18 + SLANT_DESC * size))),
      reach: names.map((n) => SLANT_C * (len(n) + SLANT_ASC * size) - 0.25 * size + SLANT_PAD) };
  }
  // Options whose canvas is taller by the slanted names' room when the height is automatic (no
  // opts.height, or opts.slantAutoHeight), so the plot
  // keeps its height. An explicit height keeps the canvas and gives the plot less.
  function slantHeight(opts, room) {
    if (!room || (+opts.height > 0 && !opts.slantAutoHeight)) return opts;
    return Object.assign({}, opts, { height: (+opts.height > 0 ? +opts.height : 420) + room.bottom });
  }
  // A margin with the slanted names' room added below the plot.
  function slantMargin(margin, room) {
    if (!room) return margin;
    return Object.assign({}, margin, { bottom: (margin && margin.bottom != null ? margin.bottom : 64) + room.bottom });
  }
  // Frame make(margin) again with a wider left margin until every name (its tick at ticks(f)[i])
  // stays on the canvas. Level names: one call, as before.
  function slantFrame(make, margin, room, ticks) {
    let f = make(margin);
    for (let round = 0; room && round < 8; round++) {
      const xs = ticks(f), short = Math.max(...room.reach.map((r, i) => r - (xs[i] == null ? Infinity : xs[i])));
      if (!(short > 0.01)) break;
      const wider = Object.assign({}, margin, { left: margin.left + Math.ceil(short) }), g = make(wider);
      // A set width too narrow for the names keeps some plot (SLANT_MIN_PLOT); the Checks then say they run off.
      if (g.pw < SLANT_MIN_PLOT) { f = make(margin); break; }
      margin = wider; f = g;
    }
    if (room) f.slantDrop = room.bottom;
    return f;
  }

  // ---- second row of x-axis labels (opts.xGroupLabels, project version 30) ----
  // One text per x-axis group, in drawn order. Neighbouring groups with the same (trimmed, non-blank)
  // text join into one span, drawn under the group names with a line (default), a bracket whose ends
  // turn up (opts.xGroupLine 'bracket') or the text alone ('none'). opts.xGroupShorten (true) drops a
  // span's words from the front of each name under it ("WT Vehicle" under "WT" shows "Vehicle").
  // The column chart families and the grouped bar and line graphs draw it; absent or all blank draws
  // exactly what they drew before. A grouped graph's labels belong to its rows, and to its column groups
  // (opts.xGroupColLabels) while its factors are swapped: groupedAsDrawn turns them with the names.
  const XGROUP_CHARTS = ['bar', 'dot', 'box', 'grouped', 'grouped-line'];
  const XGROUP_GAP = 7, XGROUP_LINE_GAP = 6, XGROUP_INSET = 6, XGROUP_TICK = 5;
  function xGroupSpans(opts, n) {
    const list = opts && Array.isArray(opts.xGroupLabels) ? opts.xGroupLabels : null, out = [];
    if (!list) return out;
    for (let i = 0; i < n; i++) {
      const text = typeof list[i] === 'string' ? list[i].trim() : '', last = out[out.length - 1];
      if (text && last && last.text === text && last.to === i - 1) last.to = i;
      else if (text) out.push({ text, from: i, to: i });
    }
    return out;
  }
  // The spans and the names drawn under the axis (shortened when asked).
  function xGroupOf(opts, names) {
    const spans = xGroupSpans(opts, names.length);
    if (!(opts && opts.xGroupShorten === true) || !spans.length) return { spans, names };
    return { spans, names: names.map((name, i) => {
      const sp = spans.find((s) => i >= s.from && i <= s.to), str = String(name);
      const rest = sp && str.startsWith(sp.text + ' ') ? str.slice(sp.text.length + 1).trim() : '';
      return rest || name;
    }) };
  }
  const xGroupStyle = (opts) => (opts && (opts.xGroupLine === 'bracket' || opts.xGroupLine === 'none') ? opts.xGroupLine : 'line');
  // Units the second row adds below the names: a gap, the line, one line of text.
  function xGroupRoom(opts, xg, size) {
    return xg.spans.length ? Math.ceil(XGROUP_GAP + (xGroupStyle(opts) === 'none' ? 0 : XGROUP_LINE_GAP) + (SLANT_ASC + SLANT_DESC) * size) : 0;
  }
  // As slantHeight: an automatic height grows by the row's room, so the plot keeps its height.
  function xGroupHeight(next, orig, xg, size) {
    const room = xGroupRoom(orig, xg, size);
    if (!room || (+orig.height > 0 && !orig.slantAutoHeight)) return next;
    return Object.assign({}, next, { height: (+next.height > 0 ? +next.height : 420) + room });
  }
  function xGroupMargin(margin, opts, xg, size) {
    const room = xGroupRoom(opts, xg, size);
    if (!room) return margin;
    return Object.assign({}, margin, { bottom: (margin && margin.bottom != null ? margin.bottom : 64) + room });
  }
  // The row itself, just under the lowest point of the names (level or slanted: f.slantDrop). Each span
  // fills its groups' slots; edges(sp), when given, returns its [left, right, label centre] instead.
  function xGroupSVG(opts, f, xg, n, ts, mk, edges) {
    if (!xg.spans.length) return '';
    const size = ts.catSize, slot = f.pw / n, style = xGroupStyle(opts), sw = mw(mk.axis, 1.3);
    const top = +(f.y1 + 18 + SLANT_DESC * size + (f.slantDrop || 0) + XGROUP_GAP).toFixed(2);
    const base = +(top + (style === 'none' ? 0 : XGROUP_LINE_GAP) + SLANT_ASC * size).toFixed(2), up = +(top - XGROUP_TICK).toFixed(2);
    return xg.spans.map((sp) => {
      const e = edges ? edges(sp) : null;
      const xa = e ? e[0] : +(f.x0 + slot * sp.from + XGROUP_INSET).toFixed(2), xb = e ? e[1] : +(f.x0 + slot * (sp.to + 1) - XGROUP_INSET).toFixed(2);
      const mark = style === 'line' ? `<line x1="${xa}" y1="${top}" x2="${xb}" y2="${top}" stroke="#1c2733" stroke-width="${sw}"/>`
        : style === 'bracket' ? `<path d="M${xa} ${up}V${top}H${xb}V${up}" fill="none" stroke="#1c2733" stroke-width="${sw}"/>` : '';
      return `<g class="x-group-label" data-xgroup="${sp.from}">${mark}<text x="${e ? e[2] : +((xa + xb) / 2).toFixed(2)}" y="${base}" text-anchor="middle" font-size="${size}" fill="#1c2733">${esc(sp.text)}</text></g>`;
    }).join('');
  }
  // A line graph's groups are points from one end of the axis to the other, not slots: a span reaches
  // half way to the next point, but no further past its own points than half the widest name and a
  // little, and stays on the canvas; its label is centred under its points.
  function xGroupPointEdges(f, xAt, n, names, ts) {
    const step = n > 1 ? f.pw / (n - 1) : f.pw;
    const widest = names.reduce((w, nm) => Math.max(w, textWidth(String(nm), ts.catSize, false, ts.family)), 0);
    const reach = Math.max(2, Math.min(step / 2 - XGROUP_INSET, widest / 2 + XGROUP_INSET));
    return (sp) => [+Math.max(2, xAt(sp.from) - reach).toFixed(2), +Math.min(f.W - 2, xAt(sp.to) + reach).toFixed(2), +((xAt(sp.from) + xAt(sp.to)) / 2).toFixed(2)];
  }

  // ---- 1. bar chart with error bars ----
  function barChart(groups, opts = {}) { return sigFitTop(opts, (o) => barChartOnce(groups, o)); }
  function barChartOnce(groups, opts = {}) {
    opts = opts || {};
    const mk = markStyleOf(opts);
    const colors = opts.colors || PALETTE;
    const errType = opts.errorType || 'sem';
    // "Geometric mean only": bars to the geometric mean, no error bar. A group with a zero or
    // negative value has none, so it gets no bar (a notice says so).
    const geo = errType === 'geomean';
    // A median choice: bars to the median, and the bar between its own ends (medianStat).
    const med = isMedianError(errType);
    const stats = groups.map((g) => {
      if (med) { const ms = medianStat(g.values, errType); return { name: g.name, m: ms.m, err: 0, lo: ms.lo, hi: ms.hi, none: ms.none, values: g.values, ids: g.ids }; }
      const m = geo ? gmean(g.values) : mean(g.values), s = sd(g.values), se = sem(g.values);
      let err = errType === 'sd' ? s : errType === 'ci95' ? tcrit95(g.values.length - 1) * se : errType === 'none' || geo ? 0 : se;
      return { name: g.name, m, err, values: g.values, ids: g.ids };
    });
    const yAx = opts.yAxis || {};
    const drawn = geo ? stats.filter((st) => isFinite(st.m)) : stats;
    const hi0 = Math.max(...drawn.map((s) => upperEnd(s)), ...groups.flatMap((g) => opts.showPoints ? g.values : []));
    const hi = geo && !isFinite(hi0) ? 1 : hi0;
    const dmin = Math.min(0, ...drawn.map((s) => lowerEnd(s)), ...groups.flatMap((g) => opts.showPoints ? g.values : []));
    const scale = axisScale(dmin, hi * 1.08, yAx, 6);
    const t = { log: 0, out: 0, logFail: yAx.log && !scale.log, geo: stats.length - drawn.length, noCI: stats.filter((st) => st.none).length };
    stats.forEach((st) => tally(opts.showPoints ? st.values : isFinite(st.m) || !geo ? [st.m] : [], scale, t));
    const ts = textStyleOf(opts);
    const n = groups.length;
    // the error bar as an obstacle, when points go beside it: 7-px caps, half the 1.3-px stroke.
    // `off` places an end the axis cannot show (≤ 0 on a log axis) below the plot.
    const both = opts.errorBothSides !== false, beside = besideErrorBar(opts);
    const barOf = (st, Y, off) => (beside && hasBar(st) ? errorBarShape(Y, st.m, st.err, both, 7, mw(mk.error, 1.3) / 2, off, st.hi !== undefined ? [st.lo, st.hi] : undefined) : null);
    // compact layout: slots fit the bars, their names and (when shown) each point column
    const xg = xGroupOf(opts, stats.map((st) => st.name));   // a second row of labels under the names, when set
    const sl = slantRoom(opts, xg.names, ts.catSize, false, ts.family);   // slanted names: room, and no slot widened for them
    opts = xGroupHeight(slantHeight(opts, sl), opts, xg, ts.catSize);
    const margin = yMargin(opts, xGroupMargin(slantMargin(sigRoom(Object.assign({ top: 46 }, opts.margin), opts), sl), opts, xg, ts.catSize), scale, ts);   // raised brackets get room
    const f0 = frame(Object.assign({}, opts, { margin })), upY = (v) => scale.frac(v) * f0.ph;
    const swarm = opts.showPoints ? groups.map((g, i) => swarmSlot(g.values.map(upY),
      g.values.reduce((r, _, vi) => Math.max(r, markerRadius(mw(mk.point, 3.1), ptShape(opts, i, vi, (opts.markers && opts.markers[i]) || 'circle'), mw(mk.pointBorder, 0.8))), 0),
      barOf(stats[i], upY, -Infinity))) : [];
    const f = slantFrame((m) => columnFrame(opts, m, n, compactSlot(COL_SLOT, sl ? [] : xg.names, ts, swarm),
      bottomRowPlot(f0.m, ts.hideKey ? '' : errLabel(errType), t, ts.noteSize, ts.family), titleRoom(opts.title, ts)), margin, sl, (fr) => stats.map((_, i) => fr.x0 + fr.pw / n * (i + 0.5)));
    const sc = withY(f, scale);
    const uid = ++_uid;
    const slot = f.pw / n, bw = slotWidth(opts, slot, 0.6, 58);
    const barFill = barOpacityOf(opts, opts.showPoints ? 0.5 : 0.82);   // by default, dim the bar when points overlay it so they read clearly
    let s = open(f, opts.title, ts);
    // zero line / y axis
    s += yAxis(f, sc, opts.yLabel || 'Value', ts, mk);
    s += `<line x1="${f.x0}" y1="${f.y1}" x2="${f.x1}" y2="${f.y1}" stroke="#1c2733" stroke-width="${mw(mk.axis, 1.3)}"/>`;
    // brackets sit 14 px above the tallest error bar (or bar top) and above every point they
    // span; their labels are laid out first so the points can keep off a lowered one
    const cx = stats.map((_, i) => f.x0 + slot * i + slot / 2);
    const tops = stats.map((st) => yOrBelow(f, sc, hasBar(st) ? upperEnd(st) : geo && !isFinite(st.m) ? Math.max(...st.values) : st.m));
    const ptMarks = opts.showPoints ? stats.map((st, i) => drawnMarks(st.values, sc,
      (vi) => markerRadius(mw(mk.point, 3.1), ptShape(opts, i, vi, (opts.markers && opts.markers[i]) || 'circle'), mw(mk.pointBorder, 0.8)))) : null;
    const sst = sigStyleOf(opts), sigs = sigLayout(cx, tops, opts.sig, sst, ts.family, ptMarks), boxes = sigs.map((g) => g.box);
    noteSigTop(boxes);
    let marks = '';
    stats.forEach((st, i) => {
      const x = cx[i];
      const yTop = yOrBelow(f, sc, st.m), yBase = sc.toY(baseVal(sc));
      const col = colors[i % colors.length];
      if (!geo || isFinite(st.m)) marks += `<rect x="${x - bw / 2}" y="${Math.min(yTop, yBase)}" width="${bw}" height="${Math.abs(yBase - yTop)}" fill="${escAttr(col)}" fill-opacity="${barFill}" ${barBorderOf(opts, col, 1.2).attr} rx="1.5"/>`;
      // error bar, drawn over the points: they sit on it (or beside it, when the graph asks),
      // and the whisker reads through them
      let whisker = '';
      if (hasBar(st)) {
        const yhi = yOrBelow(f, sc, upperEnd(st)), ylo = yOrBelow(f, sc, lowerEnd(st));
        whisker += `<line x1="${x}" y1="${yhi}" x2="${x}" y2="${st.m >= 0 ? yTop : ylo}" stroke="#1c2733" stroke-width="${mw(mk.error, 1.3)}"/>`;
        whisker += `<line x1="${x - 7}" y1="${yhi}" x2="${x + 7}" y2="${yhi}" stroke="#1c2733" stroke-width="${mw(mk.error, 1.3)}"/>`;
        if (both) { whisker += `<line x1="${x}" y1="${yTop}" x2="${x}" y2="${ylo}" stroke="#1c2733" stroke-width="${mw(mk.error, 1.3)}"/>`; whisker += `<line x1="${x - 7}" y1="${ylo}" x2="${x + 7}" y2="${ylo}" stroke="#1c2733" stroke-width="${mw(mk.error, 1.3)}"/>`; }
      }
      // points
      if (opts.showPoints) {
        const seriesShape = (opts.markers && opts.markers[i]) || 'circle';
        let seed = i * 99 + 7;
        const pts = st.values.map((v, vi) => { seed = (seed * 9301 + 49297) % 233280; const shape = ptShape(opts, i, vi, seriesShape); return { y: sc.toY(v), pref: (seed / 233280 - 0.5) * bw * 0.7, r: markerRadius(mw(mk.point, 3.1), shape, mw(mk.pointBorder, 0.8)), shape }; });
        const { xs: offs, faded } = clearOfLabels(pts, x, bw * 0.35, columnReach(slot, pts), barOf(st, sc.toY, Infinity), boxes);
        const pc = barPointColor(opts, col);   // points match their bar unless the figure sets a point colour
        pts.forEach((pt, vi) => { const px = x + offs[vi], py = pt.y; marks += markerSVG(px, py, mw(mk.point, 3.1), pt.shape, fadeOpt(faded[vi], { fill: pc, stroke: pc, fillOpacity: 1, strokeWidth: mw(mk.pointBorder, 0.8), attrs: ptAttrs(i, vi, px, py, pointTip(st.name, withId(st.ids && st.ids[vi], [['Value', rawNum(st.values[vi])]]))) })); });
      }
      marks += whisker;
      // x label (outside clip)
      s += catText(opts, x, f.y1, ts.catSize, ' fill="#1c2733"', esc(xg.names[i]));
    });
    s += xGroupSVG(opts, f, xg, n, ts, mk);
    s += clipWrap(f, uid, marks);
    s += sigBrackets(sigs, sst);
    s += errLegend(f, errType, ts);
    s += noticeSVG(f, t, ts);
    s += catHits(f, n, stats.map((st) => statTip(st.name, st.values)));
    s += '</svg>';
    return s;
  }

  function errLabel(errType) { return { sd: 'mean ± SD', sem: 'mean ± SEM', ci95: 'mean ± 95% CI', none: 'mean', geomean: 'geometric mean',
    median: 'median', 'median-iqr': 'median with IQR', 'median-range': 'median with range', 'median-ci95': 'median with 95% CI' }[errType] || ''; }
  function errLegend(f, errType, ts) {
    const label = errLabel(errType);
    if (!label || (ts && ts.hideKey)) return '';
    return `<text x="${f.x1}" y="${f.H - 8}" text-anchor="end" font-size="${ts ? ts.noteSize : 10.5}" fill="#8696a7">${label}</text>`;
  }

  function legendPosition(pos) { return ['right', 'left', 'top', 'bottom'].includes(pos) ? pos : 'right'; }
  // The key is drawn unless the graph turns it off. A hidden key takes no room:
  // its position reads 'none', so no margin is reserved on any side.
  const legendShown = (opts) => !(opts && opts.showLegend === false);
  const legendPlace = (opts) => (legendShown(opts) ? legendPosition(opts && opts.legendPosition) : 'none');

  // Keep the series key outside the plotting area by default so significance
  // brackets never compete with it. The graph controls can move it explicitly.
  // Each key entry mirrors what the series is drawn with: `symbols` (optional)
  // gives, per series, the point symbol to draw ({ shape, color, r, border }) instead of
  // the bar swatch, so the key matches the points on the figure. r and border (optional)
  // are the symbol's radius and outline width; without them the key keeps its own size.
  function chartLegend(f, names, colors, opts, fillOpacity, symbols) {
    if (!legendShown(opts)) return '';
    const pos = legendPosition(opts && opts.legendPosition);
    const gap = 17;
    let x, y;
    if (pos === 'right') { x = f.x1 + 18; y = f.y0 + 12; }
    else if (pos === 'left') { x = 22 + (f.padL || 0); y = f.y0 + 12; }
    else if (pos === 'top') { x = f.x0; y = f.y0 - 12 - (names.length - 1) * gap; }
    else { x = f.x1 - 118; y = f.y1 + 42 + (f.slantDrop || 0) + (f.xGroupDrop || 0); }   // below slanted names and a second row of labels too
    let s = `<g class="chart-legend" data-position="${pos}">`;
    names.forEach((name, i) => {
      const yy = y + i * gap, col = colors[i % colors.length];
      const sym = symbols && symbols[i];
      if (sym) s += markerSVG(x + 6, yy - 2, sym.r != null ? sym.r : 4.4, sym.shape, { fill: sym.color, stroke: sym.color, fillOpacity: 1, strokeWidth: sym.border != null ? sym.border : 0.8, attrs: `class="legend-symbol" data-shape="${escAttr(sym.shape)}"` });
      else s += `<rect x="${x}" y="${yy - 8}" width="12" height="12" fill="${escAttr(col)}" fill-opacity="${fillOpacity != null ? fillOpacity : 0.82}" ${barBorderOf(opts, col, 1, 2).attr}/>`;
      s += `<text x="${x + 18}" y="${yy + 2}" font-size="${textStyleOf(opts).legendSize}" fill="#1c2733">${esc(name)}</text>`;
    });
    return s + '</g>';
  }

  // ---- 2. column dot plot (individual points + mean/error line) ----
  function dotPlot(groups, opts = {}) { return sigFitTop(opts, (o) => dotPlotOnce(groups, o)); }
  function dotPlotOnce(groups, opts = {}) {
    const mk = markStyleOf(opts);
    const colors = opts.colors || PALETTE;
    const errType = opts.errorType || 'sd';
    // "Geometric mean only": the line marks the geometric mean and no error bar is drawn. A group
    // with a zero or negative value has none, so it gets no line (a notice says so).
    const geo = errType === 'geomean', noBar = errType === 'none' || errType === 'median' || geo;
    // A median choice: the line marks the median, and the bar runs between its own ends (medianStat).
    const ms = isMedianError(errType) ? groups.map((g) => medianStat(g.values, errType)) : null;
    const yAx = opts.yAxis || {};
    const all = groups.flatMap((g) => g.values);
    const scale = axisScale(Math.min(...all), Math.max(...all), yAx, 6);
    const t = { log: 0, out: 0, logFail: yAx.log && !scale.log, geo: geo ? groups.filter((g) => !isFinite(gmean(g.values))).length : 0, noCI: ms ? ms.filter((u) => u.none).length : 0 };
    groups.forEach((g) => tally(g.values, scale, t));
    const ts = textStyleOf(opts);
    const n = groups.length;
    const errOf = (v) => { const se = sem(v); return errType === 'sem' ? se : errType === 'ci95' ? tcrit95(v.length - 1) * se : sd(v); };
    // the error bar as an obstacle, when points go beside it: 8-px caps, half the 1.3-px stroke.
    // The mean line spans the whole cloud, so it is left out (points may meet it).
    const beside = besideErrorBar(opts);
    const barOf = (g, Y, off, i) => (ms ? (beside && !noBar && hasBar(ms[i]) ? errorBarShape(Y, ms[i].m, 0, true, 8, mw(mk.error, 1.3) / 2, off, [ms[i].lo, ms[i].hi]) : null)
      : beside && !noBar ? errorBarShape(Y, mean(g.values), errOf(g.values), true, 8, mw(mk.error, 1.3) / 2, off) : null);
    // compact layout: slots fit each point column and the category names
    const xg = xGroupOf(opts, groups.map((g) => g.name));
    const sl = slantRoom(opts, xg.names, ts.catSize, false, ts.family);
    opts = xGroupHeight(slantHeight(opts, sl), opts, xg, ts.catSize);
    const margin = yMargin(opts, xGroupMargin(slantMargin(sigRoom(Object.assign({ top: 46 }, opts.margin), opts), sl), opts, xg, ts.catSize), scale, ts);   // raised brackets get room
    const f0 = frame(Object.assign({}, opts, { margin })), upY = (v) => scale.frac(v) * f0.ph;
    const swarm = groups.map((g, i) => swarmSlot(g.values.map(upY),
      g.values.reduce((r, _, vi) => Math.max(r, markerRadius(mw(mk.point, 3.6), ptShape(opts, i, vi, (opts.markers && opts.markers[i]) || 'circle'), mw(mk.pointBorder, 0.8))), 0),
      barOf(g, upY, -Infinity, i)));
    const f = slantFrame((m) => columnFrame(opts, m, n, compactSlot(COL_SLOT, sl ? [] : xg.names, ts, swarm),
      bottomRowPlot(f0.m, ts.hideKey ? '' : errLabel(errType), t, ts.noteSize, ts.family), titleRoom(opts.title, ts)), margin, sl, (fr) => groups.map((_, i) => fr.x0 + fr.pw / n * (i + 0.5)));
    const sc = withY(f, scale);
    const uid = ++_uid;
    const slot = f.pw / n;
    const spread = slotWidth(opts, slot, 0.5, 46);                 // usual horizontal extent of the point cloud
    const customW = opts.barWidth != null && isFinite(+opts.barWidth) && +opts.barWidth > 0;
    const wm = customW ? Math.max(12, spread / 2) : 22;            // mean/median bar half-width brackets the cloud
    let s = open(f, opts.title, ts);
    s += yAxis(f, sc, opts.yLabel || 'Value', ts, mk);
    s += `<line x1="${f.x0}" y1="${f.y1}" x2="${f.x1}" y2="${f.y1}" stroke="#1c2733" stroke-width="${mw(mk.axis, 1.3)}"/>`;
    // brackets sit above each column's upper error bar and above every point they span; their
    // labels are laid out first so the points can keep off a lowered one
    const cx = groups.map((_, i) => f.x0 + slot * i + slot / 2);
    const tops = groups.map((g, i) => yOrBelow(f, sc, ms ? (!noBar && hasBar(ms[i]) ? ms[i].hi : Math.max(...g.values)) : !noBar ? mean(g.values) + errOf(g.values) : Math.max(...g.values)));
    const ptMarks = groups.map((g, i) => drawnMarks(g.values, sc,
      (vi) => markerRadius(mw(mk.point, 3.6), ptShape(opts, i, vi, (opts.markers && opts.markers[i]) || 'circle'), mw(mk.pointBorder, 0.8))));
    const sst = sigStyleOf(opts), sigs = sigLayout(cx, tops, opts.sig, sst, ts.family, ptMarks), boxes = sigs.map((g) => g.box);
    noteSigTop(boxes);
    let marks = '';
    groups.forEach((g, i) => {
      const x = cx[i];
      const col = colors[i % colors.length];
      const m = ms ? ms[i].m : geo ? gmean(g.values) : mean(g.values), err = errOf(g.values);
      const seriesShape = (opts.markers && opts.markers[i]) || 'circle';
      let seed = i * 131 + 17;
      const pts = g.values.map((v, vi) => { seed = (seed * 9301 + 49297) % 233280; const shape = ptShape(opts, i, vi, seriesShape); return { y: sc.toY(v), pref: (seed / 233280 - 0.5) * spread, r: markerRadius(mw(mk.point, 3.6), shape, mw(mk.pointBorder, 0.8)), shape }; });
      const { xs: offs, faded } = clearOfLabels(pts, x, spread / 2, columnReach(slot, pts), barOf(g, sc.toY, Infinity, i), boxes);
      pts.forEach((pt, vi) => { const px = x + offs[vi], py = pt.y; marks += markerSVG(px, py, mw(mk.point, 3.6), pt.shape, fadeOpt(faded[vi], { fill: col, stroke: col, fillOpacity: 0.78, strokeWidth: mw(mk.pointBorder, 0.8), attrs: ptAttrs(i, vi, px, py, pointTip(g.name, withId(g.ids && g.ids[vi], [['Value', rawNum(g.values[vi])]]))) })); });
      // mean (or median) line + error
      const ym = yOrBelow(f, sc, m);
      if (!geo || isFinite(m)) marks += `<line x1="${x - wm}" y1="${ym}" x2="${x + wm}" y2="${ym}" stroke="#1c2733" stroke-width="${mw(mk.error, 2, 2 / 1.3)}"/>`;
      if (!noBar && (!ms || hasBar(ms[i]))) {
        const ylo = yOrBelow(f, sc, ms ? ms[i].lo : m - err), yhi = yOrBelow(f, sc, ms ? ms[i].hi : m + err);
        marks += `<line x1="${x}" y1="${ylo}" x2="${x}" y2="${yhi}" stroke="#1c2733" stroke-width="${mw(mk.error, 1.3)}"/>`;
        marks += `<line x1="${x - 8}" y1="${yhi}" x2="${x + 8}" y2="${yhi}" stroke="#1c2733" stroke-width="${mw(mk.error, 1.3)}"/>`;
        marks += `<line x1="${x - 8}" y1="${ylo}" x2="${x + 8}" y2="${ylo}" stroke="#1c2733" stroke-width="${mw(mk.error, 1.3)}"/>`;
      }
      s += catText(opts, x, f.y1, ts.catSize, ' fill="#1c2733"', esc(xg.names[i]));
    });
    s += xGroupSVG(opts, f, xg, n, ts, mk);
    s += clipWrap(f, uid, marks);
    s += sigBrackets(sigs, sst);
    s += errLegend(f, errType, ts);
    s += noticeSVG(f, t, ts);
    s += catHits(f, n);
    s += '</svg>';
    return s;
  }

  // ---- 3. box-and-whisker ----
  // The box plot's five-number summary. Quartiles by linear interpolation between order statistics
  // (rank 1 + (n - 1)p; Hyndman & Fan 1996, definition 7: the default of R's quantile(), NumPy's
  // percentile(), Excel's QUARTILE.INC, ggplot2's and Matplotlib's box plots). Whiskers by Tukey's
  // rule: to the most extreme values within 1.5 IQR of the box, and never into the box (no value
  // between the box and its fence leaves that whisker at the box's edge, as ggplot2 and Matplotlib
  // draw it); values beyond the fences are drawn one by one. (The error-bar choice "Median with
  // interquartile range" uses Prism's rule instead: percentileOf.)
  function boxSummary(values) {
    const sorted = values.slice().sort((a, b) => a - b);
    const q1 = quantile(sorted, 0.25), med = quantile(sorted, 0.5), q3 = quantile(sorted, 0.75);
    const iqr = q3 - q1;
    const lowF = q1 - 1.5 * iqr, highF = q3 + 1.5 * iqr;
    const inl = sorted.filter((v) => v >= lowF && v <= highF);
    return { q1, med, q3, lowF, highF, wlo: Math.min(q1, ...inl), whi: Math.max(q3, ...inl) };
  }
  function boxPlot(groups, opts = {}) { return sigFitTop(opts, (o) => boxPlotOnce(groups, o)); }
  function boxPlotOnce(groups, opts = {}) {
    const mk = markStyleOf(opts);
    const colors = opts.colors || PALETTE;
    const yAx = opts.yAxis || {};
    const all = groups.flatMap((g) => g.values);
    const scale = axisScale(Math.min(...all), Math.max(...all), yAx, 6);
    const t = { log: 0, out: 0, logFail: yAx.log && !scale.log };
    groups.forEach((g) => tally(g.values, scale, t));
    const ts = textStyleOf(opts);
    const n = groups.length;
    const xg = xGroupOf(opts, groups.map((g) => g.name));
    const sl = slantRoom(opts, xg.names, ts.catSize, false, ts.family);
    opts = xGroupHeight(slantHeight(opts, sl), opts, xg, ts.catSize);
    const margin = yMargin(opts, xGroupMargin(slantMargin(sigRoom(Object.assign({ top: 46 }, opts.margin), opts), sl), opts, xg, ts.catSize), scale, ts);   // raised brackets get room
    const f = slantFrame((m) => columnFrame(opts, m, n, compactSlot(COL_SLOT, sl ? [] : xg.names, ts),
      bottomRowPlot(m, ts.hideKey ? '' : BOX_KEY, t, ts.noteSize, ts.family), titleRoom(opts.title, ts)), margin, sl, (fr) => groups.map((_, i) => fr.x0 + fr.pw / n * (i + 0.5)));
    const sc = withY(f, scale);
    const uid = ++_uid;
    const slot = f.pw / n, bw = slotWidth(opts, slot, 0.5, 48);
    let s = open(f, opts.title, ts);
    s += yAxis(f, sc, opts.yLabel || 'Value', ts, mk);
    s += `<line x1="${f.x0}" y1="${f.y1}" x2="${f.x1}" y2="${f.y1}" stroke="#1c2733" stroke-width="${mw(mk.axis, 1.3)}"/>`;
    // five-number summaries first: brackets sit above each upper whisker and every outlier
    // they span, and their labels are laid out before the outliers so those can keep off a lowered one
    const summ = groups.map((g) => boxSummary(g.values));
    const cx = groups.map((_, i) => f.x0 + slot * i + slot / 2), tops = summ.map((u) => sc.toY(u.whi));
    const outR = markerRadius(mw(mk.point, 3), 'circle', mw(mk.pointBorder, 1.2, 1.5));   // the outliers drawn below
    const ptMarks = groups.map((g, i) => drawnMarks(g.values.filter((v) => v < summ[i].lowF || v > summ[i].highF), sc, () => outR));
    const sst = sigStyleOf(opts), sigs = sigLayout(cx, tops, opts.sig, sst, ts.family, ptMarks), boxes = sigs.map((g) => g.box);
    noteSigTop(boxes);
    let marks = '';
    groups.forEach((g, i) => {
      const x = cx[i];
      const col = colors[i % colors.length];
      const { q1, med, q3, lowF, highF, wlo, whi } = summ[i];
      marks += `<rect x="${x - bw / 2}" y="${sc.toY(q3)}" width="${bw}" height="${sc.toY(q1) - sc.toY(q3)}" fill="${escAttr(col)}" fill-opacity="0.18" stroke="${escAttr(col)}" stroke-width="${mw(mk.border, 1.5)}"/>`;
      marks += `<line x1="${x - bw / 2}" y1="${sc.toY(med)}" x2="${x + bw / 2}" y2="${sc.toY(med)}" stroke="${escAttr(col)}" stroke-width="${mw(mk.error, 2.2, 2.2 / 1.3)}"/>`;
      marks += `<line x1="${x}" y1="${sc.toY(q3)}" x2="${x}" y2="${sc.toY(whi)}" stroke="${escAttr(col)}" stroke-width="${mw(mk.error, 1.3)}"/>`;
      marks += `<line x1="${x}" y1="${sc.toY(q1)}" x2="${x}" y2="${sc.toY(wlo)}" stroke="${escAttr(col)}" stroke-width="${mw(mk.error, 1.3)}"/>`;
      marks += `<line x1="${x - bw / 4}" y1="${sc.toY(whi)}" x2="${x + bw / 4}" y2="${sc.toY(whi)}" stroke="${escAttr(col)}" stroke-width="${mw(mk.error, 1.3)}"/>`;
      marks += `<line x1="${x - bw / 4}" y1="${sc.toY(wlo)}" x2="${x + bw / 4}" y2="${sc.toY(wlo)}" stroke="${escAttr(col)}" stroke-width="${mw(mk.error, 1.3)}"/>`;
      // outliers sit on the centre line unless near-equal ones would hide each other.
      // Walk value indices in sorted order (stable) so each outlier keeps its sample ID.
      const byValue = g.values.map((_, k) => k).sort((a, b) => g.values[a] - g.values[b]);
      const outl = byValue.filter((k) => g.values[k] < lowF || g.values[k] > highF)
        .map((k) => ({ v: g.values[k], id: g.ids && g.ids[k], y: sc.toY(g.values[k]), pref: 0, r: markerRadius(mw(mk.point, 3), 'circle', mw(mk.pointBorder, 1.2, 1.5)) }));
      const { xs: outX, faded } = clearOfLabels(outl, x, bw / 4, columnReach(slot, outl), null, boxes);
      outl.forEach((o, k) => { marks += `<circle class="box-outlier" cx="${(x + outX[k]).toFixed(2)}" cy="${o.y}" r="${mw(mk.point, 3)}" fill="none" stroke="${escAttr(col)}" stroke-width="${mw(mk.pointBorder, 1.2, 1.5)}"${faded[k] ? ` stroke-opacity="${SIG_FADE}" data-faded="1"` : ''} ${hoverAttrs(x + outX[k], o.y, pointTip(g.name, withId(o.id, [['Outlier', rawNum(o.v)]])))}/>`; });
      s += catText(opts, x, f.y1, ts.catSize, ' fill="#1c2733"', esc(xg.names[i]));
    });
    s += xGroupSVG(opts, f, xg, n, ts, mk);
    s += clipWrap(f, uid, marks);
    s += sigBrackets(sigs, sst);
    if (!ts.hideKey) s += `<text x="${f.x1}" y="${f.H - 8}" text-anchor="end" font-size="${ts.noteSize}" fill="#8696a7">${esc(BOX_KEY)}</text>`;
    s += noticeSVG(f, t, ts);
    s += catHits(f, n);
    s += '</svg>';
    return s;
  }

  // ---- 4. paired before/after ----
  function pairedPlot(colA, colB, opts = {}) {
    const mk = markStyleOf(opts);
    const pairs = [], pairRows = [];   // pairRows[k] = data row of pair k (for its sample ID)
    const n = Math.min(colA.length, colB.length);
    for (let i = 0; i < n; i++) if (colA[i] !== '' && colB[i] !== '' && !isNaN(+colA[i]) && !isNaN(+colB[i])) { pairs.push([+colA[i], +colB[i]]); pairRows.push(i); }
    const all = pairs.flat();
    const ts = textStyleOf(opts);
    const scale = axisScale(Math.min(...all), Math.max(...all), null, 6);
    const sl = slantRoom(opts, [opts.labelA || 'Before', opts.labelB || 'After'], ts.labelSize, ts.bold, ts.family);
    opts = slantHeight(opts, sl);
    const f = slantFrame((m) => frame(Object.assign({}, opts, { margin: m })), yMargin(opts, slantMargin(opts.margin, sl), scale, ts), sl, (fr) => [fr.x0 + fr.pw * 0.32, fr.x0 + fr.pw * 0.68]);
    const sc = withY(f, scale);
    const xA = f.x0 + f.pw * 0.32, xB = f.x0 + f.pw * 0.68;
    let s = open(f, opts.title, ts);
    s += yAxis(f, sc, opts.yLabel || 'Value', ts, mk);
    s += `<line x1="${f.x0}" y1="${f.y1}" x2="${f.x1}" y2="${f.y1}" stroke="#1c2733" stroke-width="${mw(mk.axis, 1.3)}"/>`;
    pairs.forEach(([a, b], k) => {
      const up = b >= a, d = b - a;
      // both ends of a pair show the whole pair: before, after and the change
      const tip = pointTip('Pair ' + (k + 1), withId(opts.rowIds && opts.rowIds[pairRows[k]], [[opts.labelA || 'Before', rawNum(a)], [opts.labelB || 'After', rawNum(b)], ['Change', (d > 0 ? '+' : '') + rawNum(d)]]));
      s += `<line x1="${xA}" y1="${sc.toY(a)}" x2="${xB}" y2="${sc.toY(b)}" stroke="${up ? '#dc2626' : '#2563eb'}" stroke-width="${mw(mk.line, 1.1, 0.5)}" stroke-opacity="0.55"/>`;
      s += `<circle cx="${xA}" cy="${sc.toY(a)}" r="${mw(mk.point, 3.6)}" fill="#0d9488" ${hoverAttrs(xA, sc.toY(a), tip)}/>`;
      s += `<circle cx="${xB}" cy="${sc.toY(b)}" r="${mw(mk.point, 3.6)}" fill="#7c3aed" ${hoverAttrs(xB, sc.toY(b), tip)}/>`;
    });
    s += catText(opts, xA, f.y1, ts.labelSize, ` font-weight="${ts.labelWeight}" fill="#1c2733"`, esc(opts.labelA || 'Before'));
    s += catText(opts, xB, f.y1, ts.labelSize, ` font-weight="${ts.labelWeight}" fill="#1c2733"`, esc(opts.labelB || 'After'));
    s += '</svg>';
    return s;
  }

  // ---- 5. XY scatter + regression ----
  function xyPlot(xs, ys, opts = {}) {
    const mk = markStyleOf(opts);
    const yAx = opts.yAxis || {}, xAx = opts.xAxis || {};
    const ts = textStyleOf(opts);
    const scale = axisScale(Math.min(...ys), Math.max(...ys), yAx, 6);
    const f = frame(Object.assign({}, opts, { margin: yMargin(opts, opts.margin, scale, ts) }));
    const sc = withY(f, scale);
    const scx = (() => { const a = axisScale(Math.min(...xs), Math.max(...xs), xAx, 6); a.toX = (v) => f.x0 + a.frac(v) * f.pw; return a; })();
    const uid = ++_uid;
    let s = open(f, opts.title, ts);
    s += yAxis(f, sc, opts.yLabel || 'Y', ts, mk);
    // x axis
    s += `<line x1="${f.x0}" y1="${f.y1}" x2="${f.x1}" y2="${f.y1}" stroke="#1c2733" stroke-width="${mw(mk.axis, 1.3)}"/>`;
    scx.ticks.forEach((tk) => { const x = scx.toX(tk); if (x < f.x0 - 0.5 || x > f.x1 + 0.5) return; s += `<line x1="${x}" y1="${f.y1}" x2="${x}" y2="${f.y1 + 5}" stroke="#1c2733" stroke-width="${mw(mk.axis, 1.1)}"/>`; s += `<text x="${x}" y="${f.y1 + 19}" text-anchor="middle" font-size="${ts.tickSize}" fill="#5b6b7b">${scx.fmt(tk)}</text>`; });
    s += `<text x="${(f.x0 + f.x1) / 2}" y="${f.H - 14}" text-anchor="middle" font-size="${ts.labelSize}" font-weight="${ts.labelWeight}" fill="#1c2733">${richLabel(opts.xLabel || 'X')}</text>`;
    let marks = '';
    // regression line + CI band
    if (opts.regression) {
      const r = opts.regression;
      const xmin = scx.min, xmax = scx.max;
      const band = [];
      const N = 40;
      for (let k = 0; k <= N; k++) {
        const xv = xmin + (xmax - xmin) * k / N;
        const yv = r.intercept + r.slope * xv;
        const seFit = Math.sqrt(r._mse * (1 / r.n + (xv - r._mx) ** 2 / r._sxx));
        band.push({ x: scx.toX(xv), y: sc.toY(yv), yhi: sc.toY(yv + r._tcrit * seFit), ylo: sc.toY(yv - r._tcrit * seFit) });
      }
      let up = `M${band[0].x} ${band[0].yhi}`;
      band.forEach((p) => { up += ` L${p.x} ${p.yhi}`; });
      for (let k = band.length - 1; k >= 0; k--) up += ` L${band[k].x} ${band[k].ylo}`;
      marks += `<path d="${up} Z" fill="#0d9488" fill-opacity="0.12"/>`;
      marks += `<line x1="${band[0].x}" y1="${band[0].y}" x2="${band[N].x}" y2="${band[N].y}" stroke="#0d9488" stroke-width="${mw(mk.line, 2, 2 / 2.2)}"/>`;
    }
    // points
    const ptFill = opts.pointColor || '#2563eb', ptStroke = opts.pointColor || '#1d4ed8';
    const seriesShape = opts.marker || 'circle';
    const t = { log: 0, out: 0, logFail: (xAx.log && !scx.log) || (yAx.log && !sc.log) };
    for (let i = 0; i < xs.length; i++) {
      if ((scx.log && !(xs[i] > 0)) || (sc.log && !(ys[i] > 0))) { t.log++; continue; }
      if (xs[i] < scx.min - 1e-9 || xs[i] > scx.max + 1e-9 || ys[i] < sc.min - 1e-9 || ys[i] > sc.max + 1e-9) t.out++;
      const px = scx.toX(xs[i]), py = sc.toY(ys[i]);
      const tip = pointTip('Point ' + (i + 1), withId(opts.pointIds && opts.pointIds[i], [[FigureSVG.plainText(opts.xLabel || 'X'), rawNum(xs[i])], [FigureSVG.plainText(opts.yLabel || 'Y'), rawNum(ys[i])]]));
      marks += markerSVG(px, py, mw(mk.point, 3.8), ptShape(opts, 0, i, seriesShape), { fill: ptFill, stroke: ptStroke, fillOpacity: 0.75, strokeWidth: mw(mk.pointBorder, 0.8), attrs: ptAttrs(0, i, px, py, tip) });
    }
    s += clipWrap(f, uid, marks);
    if (opts.annotation) s += `<text x="${f.x0 + 10}" y="${f.y0 + 14}" font-size="${ts.annotationSize}" fill="#5b6b7b">${esc(opts.annotation)}</text>`;
    s += noticeSVG(f, t, ts);
    s += '</svg>';
    return s;
  }

  // ---- 6. Kaplan-Meier survival ----
  function survivalPlot(curves, opts = {}) {
    const mk = markStyleOf(opts);
    // curves: [{name, steps:[{time,S,lo,hi,censorOnly}], censorTimes:[], color}]
    const ts = textStyleOf(opts);
    // y axis 0..1; with numbers at risk the curve names keep the former 66 beside the axis
    const yTicks = [0, 0.25, 0.5, 0.75, 1], yText = (p) => String(opts.percent ? p * 100 : p.toFixed(2)), yLabels = yTicks.map(yText);
    const f = frame(Object.assign({ margin: { top: 46, right: 24, bottom: 92, left: Math.max(yAxisLeft(yLabels, ts), opts.atRisk ? 66 : 0) } }, opts));
    const colors = opts.colors || PALETTE;
    const maxT = Math.max(...curves.flatMap((c) => c.steps.map((s) => s.time)), 1);
    const xAx = Object.assign({}, opts.xAxis, { log: false }); // time axis: range + notation, no log
    const scx = (() => { const a = axisScale(0, maxT, xAx, 6); a.toX = (v) => f.x0 + a.frac(v) * f.pw; return a; })();
    const toY = (sv) => f.y1 - sv * f.ph;
    const uid = ++_uid;
    let s = open(f, opts.title, ts);
    // y axis 0..1
    s += `<line x1="${f.x0}" y1="${f.y0}" x2="${f.x0}" y2="${f.y1}" stroke="#1c2733" stroke-width="${mw(mk.axis, 1.3)}"/>`;
    yTicks.forEach((p) => { const y = toY(p); s += `<line x1="${f.x0 - 5}" y1="${y}" x2="${f.x0}" y2="${y}" stroke="#1c2733" stroke-width="${mw(mk.axis, 1.1)}"/>`; s += `<text x="${f.x0 - 9}" y="${y + 4}" text-anchor="end" font-size="${ts.tickSize}" fill="#5b6b7b">${yText(p)}</text>`; });
    s += `<text transform="translate(${yTitleX(f, yLabels, ts)},${(f.y0 + f.y1) / 2}) rotate(-90)" text-anchor="middle" font-size="${ts.labelSize}" font-weight="${ts.labelWeight}" fill="#1c2733">${richLabel(opts.yLabel || (opts.percent ? 'Percent survival' : 'Survival probability'))}</text>`;
    // x axis
    s += `<line x1="${f.x0}" y1="${f.y1}" x2="${f.x1}" y2="${f.y1}" stroke="#1c2733" stroke-width="${mw(mk.axis, 1.3)}"/>`;
    scx.ticks.forEach((t) => { const x = scx.toX(t); if (x < f.x0 - 0.5 || x > f.x1 + 0.5) return; s += `<line x1="${x}" y1="${f.y1}" x2="${x}" y2="${f.y1 + 5}" stroke="#1c2733" stroke-width="${mw(mk.axis, 1.1)}"/>`; s += `<text x="${x}" y="${f.y1 + 18}" text-anchor="middle" font-size="${ts.tickSize}" fill="#5b6b7b">${scx.fmt(t)}</text>`; });
    s += `<text x="${(f.x0 + f.x1) / 2}" y="${f.y1 + 40}" text-anchor="middle" font-size="${ts.labelSize}" font-weight="${ts.labelWeight}" fill="#1c2733">${richLabel(opts.xLabel || 'Time')}</text>`;
    // curves (clipped to plot area)
    let cmarks = '';
    curves.forEach((c, ci) => {
      const col = c.color || colors[ci % colors.length];
      let prevX = scx.toX(0), prevS = 1;
      let path = `M${prevX} ${toY(1)}`;
      c.steps.forEach((st) => {
        const x = scx.toX(st.time);
        path += ` L${x} ${toY(prevS)}`;        // horizontal
        path += ` L${x} ${toY(st.S)}`;          // drop
        prevS = st.S; prevX = x;
      });
      path += ` L${scx.toX(scx.max)} ${toY(prevS)}`;
      if (opts.showCI) {
        // CI band as light step area
        let plo = 1, phi = 1, px = scx.toX(0);
        const up = [], dn = [];
        up.push([px, toY(1)]); dn.push([px, toY(1)]);
        c.steps.forEach((st) => { const x = scx.toX(st.time); up.push([x, toY(phi)]); dn.push([x, toY(plo)]); phi = st.hi != null ? st.hi : st.S; plo = st.lo != null ? st.lo : st.S; up.push([x, toY(phi)]); dn.push([x, toY(plo)]); });
        up.push([scx.toX(scx.max), toY(phi)]); dn.push([scx.toX(scx.max), toY(plo)]);
        let band = `M${up[0][0]} ${up[0][1]}`; up.forEach((p) => band += ` L${p[0]} ${p[1]}`); for (let k = dn.length - 1; k >= 0; k--) band += ` L${dn[k][0]} ${dn[k][1]}`;
        cmarks += `<path d="${band} Z" fill="${escAttr(col)}" fill-opacity="0.1"/>`;
      }
      cmarks += `<path d="${path}" fill="none" stroke="${escAttr(col)}" stroke-width="${mw(mk.line, 2.2)}"/>`;
      // censor ticks
      (c.censorTimes || []).forEach((t) => { const st = lastSAt(c.steps, t); const x = scx.toX(t), y = toY(st); cmarks += `<line x1="${x}" y1="${y - 4}" x2="${x}" y2="${y + 4}" stroke="${escAttr(col)}" stroke-width="${mw(mk.line, 1.6, 1.6 / 2.2)}"/>`; });
    });
    s += clipWrap(f, uid, cmarks);
    // legend (unless hidden)
    if (legendShown(opts)) curves.forEach((c, ci) => { const col = c.color || colors[ci % colors.length]; const lx = f.x1 - 130, ly = f.y0 + 14 + ci * 18; s += `<line x1="${lx}" y1="${ly}" x2="${lx + 22}" y2="${ly}" stroke="${escAttr(col)}" stroke-width="${mw(mk.line, 2.6, 2.6 / 2.2)}"/>`; s += `<text x="${lx + 28}" y="${ly + 4}" font-size="${ts.curveLegendSize}" fill="#1c2733">${esc(c.name)}</text>`; });
    // numbers at risk
    if (opts.atRisk) {
      const ly0 = f.y1 + 56;
      s += `<text x="${f.x0 - 6}" y="${ly0}" text-anchor="end" font-size="${ts.atRiskSize}" fill="#8696a7">At risk</text>`;
      curves.forEach((c, ci) => {
        const col = c.color || colors[ci % colors.length];
        const y = ly0 + ci * 14;
        s += `<text x="${f.x0 - 6}" y="${y + 14}" text-anchor="end" font-size="${ts.atRiskSize}" fill="${escAttr(col)}">${esc(c.name)}</text>`;
        scx.ticks.forEach((t) => { if (scx.toX(t) < f.x0 - 0.5 || scx.toX(t) > f.x1 + 0.5) return; const nr = atRiskAt(c.steps, t, c.n0); s += `<text x="${scx.toX(t)}" y="${y + 14}" text-anchor="middle" font-size="${ts.atRiskSize}" fill="${escAttr(col)}">${nr}</text>`; });
      });
    }
    s += '</svg>';
    return s;
  }
  function lastSAt(steps, t) { let S = 1; for (const st of steps) { if (st.time <= t) S = st.S; else break; } return S; }
  // number at risk at time t = those who entered minus those who left strictly before t
  function atRiskAt(steps, t, n0) { let removed = 0; for (const st of steps) { if (st.time < t) removed += (st.d || 0) + (st.c || 0); else break; } return Math.max(n0 - removed, 0); }

  // ---- 7. grouped bar (two-way): categories = rows, bars within = column groups ----
  function groupedBar(cells, rowNames, colNames, opts = {}) {
    const mk = markStyleOf(opts);
    // significance brackets can stack (cross-cluster comparisons such as rows-within-column
    // or cell-vs-cell often overlap in x); reserve extra top headroom so the stack has room.
    // A single bracket fits the default margin, so that case is left pixel-identical.
    const gst = sigStyleOf(opts);
    const sigRow = gst.fontSize + 9;
    const nSig = (opts.sig || []).filter((g) => g.on !== false).length;
    const sigHead = nSig > 1 ? (nSig - 1) * sigRow : 0;
    const lp = legendPlace(opts);
    const defaultMargin = {
      top: 46 + sigHead + (lp === 'top' ? colNames.length * 17 + 8 : 0),
      right: lp === 'right' ? 150 : 24,
      bottom: 64 + (lp === 'bottom' ? colNames.length * 17 + 18 : 0),
    };
    const colors = opts.colors || PALETTE;
    const errType = opts.errorType || 'sem';
    const a = rowNames.length, b = colNames.length;
    // A median choice: bars to the median, and the bar between its own ends (medianStat).
    const med = isMedianError(errType);
    const stat = (v) => {
      if (med) { const ms = medianStat(v, errType); return { m: ms.m, err: 0, lo: ms.lo, hi: ms.hi, none: ms.none }; }
      const m = mean(v), se = sem(v), sdv = sd(v); let err = errType === 'sd' ? sdv : errType === 'ci95' ? tcrit95(v.length - 1) * se : errType === 'none' ? 0 : se; return { m, err };
    };
    const showPts = !!opts.showPoints;   // individual replicates over each bar
    const cs = cells.map((row) => row.map((c) => (c && c.length) ? Object.assign(stat(c), { n: c.length, values: c }) : { m: 0, err: 0, empty: true }));
    let hi = 0, lo = 0;
    cs.forEach((row) => row.forEach((c) => { if (!c.empty) { hi = Math.max(hi, upperEnd(c), ...(showPts ? c.values : [])); lo = Math.min(lo, lowerEnd(c), ...(showPts ? c.values : [])); } }));
    const yAx = opts.yAxis || {};
    const scale = axisScale(Math.min(0, lo), hi * 1.08, yAx, 6);
    const t = { log: 0, out: 0, logFail: yAx.log && !scale.log, noCI: cs.reduce((k, row) => k + row.filter((c) => c.none).length, 0), noCIof: 'bar' };
    cs.forEach((row) => row.forEach((c) => { if (!c.empty) tally(showPts ? c.values : [c.m], scale, t); }));
    const ts = textStyleOf(opts);
    // Slanted: the row names (the one row of names under the axis) turn; the series key stays level.
    const xg = xGroupOf(opts, rowNames);   // a second row of labels under the row names, when set
    const sl = slantRoom(opts, xg.names, ts.catSize, false, ts.family);
    opts = xGroupHeight(slantHeight(opts, sl), opts, xg, ts.catSize);
    const margin = yMargin(opts, xGroupMargin(slantMargin(sigRoom(Object.assign(defaultMargin, opts.margin || {}), opts), sl), opts, xg, ts.catSize), scale, ts, lp === 'left' ? legendLeftRoom(colNames, ts) : 0);
    // compact layout: each row's cluster of b bars at full width (46 px per bar) with a
    // clear gap between clusters; a legend above the plot needs room for its longest name
    const legendTop = lp === 'top' ? colNames.reduce((w, nm) => Math.max(w, textWidth(nm, 11.5, false, ts.family)), 0) + 22 - margin.right : 0;
    const f = slantFrame((m) => columnFrame(opts, m, a, compactSlot(Math.max(b * 46 / 0.82, b * 46 + 28), sl ? [] : xg.names, ts),
      Math.max(legendTop, bottomRowPlot(m, ts.hideKey ? '' : errLabel(errType), t, ts.noteSize, ts.family)), titleRoom(opts.title, ts)), margin, sl, (fr) => rowNames.map((_, i) => fr.x0 + fr.pw / a * (i + 0.5)));
    if (xg.spans.length) f.xGroupDrop = xGroupRoom(opts, xg, ts.catSize);   // a key below the plot goes under the row
    const sc = withY(f, scale);
    const uid = ++_uid;
    let s = open(f, opts.title, ts);
    s += yAxis(f, sc, opts.yLabel || 'Value', ts, mk);
    s += `<line x1="${f.x0}" y1="${sc.toY(baseVal(sc))}" x2="${f.x1}" y2="${sc.toY(baseVal(sc))}" stroke="#1c2733" stroke-width="${mw(mk.axis, 1.3)}"/>`;
    const slot = f.pw / a;
    const groupW = Math.min(slot * 0.82, b * 46);
    const barW = (groupW / b) * 0.8;
    const barX = []; // barX[i][j]
    const barFill = barOpacityOf(opts, showPts ? 0.5 : 0.82);   // by default, dim the bar when points overlay it
    const seriesShape = (j) => (opts.markers && opts.markers[j]) || 'circle';
    const PT_R = 2.8, ptTop = [], ptsOf = [];   // ptTop[i][j]: highest drawn point of a bar (brackets clear it)
    // bar centres and point rows first (a point's y never moves), so the brackets can be
    // placed before the points are drawn and the points can keep off their labels
    for (let i = 0; i < a; i++) {
      const cx0 = f.x0 + slot * i + slot / 2; barX[i] = []; ptTop[i] = []; ptsOf[i] = [];
      for (let j = 0; j < b; j++) {
        barX[i][j] = cx0 - groupW / 2 + groupW * (j + 0.5) / b;
        const c = cs[i][j]; if (c.empty || !showPts) continue;
        let seed = (i * b + j) * 99 + 7;
        const shape = seriesShape(j);
        const pts = c.values.map((v) => { seed = (seed * 9301 + 49297) % 233280; return { y: sc.toY(v), pref: (seed / 233280 - 0.5) * barW * 0.7, r: markerRadius(PT_R, shape, 0.8), shape }; });
        ptsOf[i][j] = pts;
        ptTop[i][j] = Math.min(...pts.map((pt) => pt.y).filter((y) => isFinite(y))) - PT_R * 1.5;
      }
    }
    const sigs = groupedSigLayout(opts.sig, barX, cs, ptTop, sc, gst, sigRow, ts.family), boxes = sigs.map((g) => g.box);
    let marks = '';
    for (let i = 0; i < a; i++) {
      const cx0 = f.x0 + slot * i + slot / 2;
      for (let j = 0; j < b; j++) {
        const bx = barX[i][j];
        const c = cs[i][j]; if (c.empty) continue;
        const col = colors[j % colors.length];
        const yTop = yOrBelow(f, sc, c.m), yBase = sc.toY(baseVal(sc));
        marks += `<rect x="${bx - barW / 2}" y="${Math.min(yTop, yBase)}" width="${barW}" height="${Math.abs(yBase - yTop)}" fill="${escAttr(col)}" fill-opacity="${barFill}" ${barBorderOf(opts, col, 1.1).attr} rx="1.5"/>`;
        // points sit on the bar's centre line, under the error bar drawn after them (or beside it,
        // when the graph asks), as in barChart
        if (showPts) {
          const eb = besideErrorBar(opts) && hasBar(c) ? errorBarShape(sc.toY, c.m, c.err, true, 5, 0.6, Infinity, c.hi !== undefined ? [c.lo, c.hi] : undefined) : null;
          const pc = barPointColor(opts, col);
          const pts = ptsOf[i][j];
          const { xs: offs, faded } = clearOfLabels(pts, bx, barW * 0.35, columnReach(groupW / b, pts), eb, boxes);
          pts.forEach((pt, vi) => { const px = bx + offs[vi]; marks += markerSVG(px, pt.y, PT_R, pt.shape, fadeOpt(faded[vi], { fill: pc, stroke: pc, fillOpacity: 1, strokeWidth: 0.8, attrs: 'class="bar-point" ' + hoverAttrs(px, pt.y, pointTip(`${colNames[j]} · ${rowNames[i]}`, [['Value', rawNum(c.values[vi])]])) })); });
        }
        if (hasBar(c)) {
          const yhi = yOrBelow(f, sc, upperEnd(c)), ylo = yOrBelow(f, sc, lowerEnd(c));
          marks += `<line x1="${bx}" y1="${yhi}" x2="${bx}" y2="${ylo}" stroke="#1c2733" stroke-width="${mw(mk.error, 1.2)}"/>`;
          marks += `<line x1="${bx - 5}" y1="${yhi}" x2="${bx + 5}" y2="${yhi}" stroke="#1c2733" stroke-width="${mw(mk.error, 1.2)}"/>`;
          marks += `<line x1="${bx - 5}" y1="${ylo}" x2="${bx + 5}" y2="${ylo}" stroke="#1c2733" stroke-width="${mw(mk.error, 1.2)}"/>`;
        }
      }
      s += catText(opts, cx0, f.y1, ts.catSize, ' fill="#1c2733"', esc(xg.names[i]));
    }
    s += xGroupSVG(opts, f, xg, a, ts, mk);
    s += clipWrap(f, uid, marks);
    const gWeight = gst.bold ? 600 : 400;
    sigs.forEach(({ k, xL, xR, y, label, tx, ty }) => {
      if (gst.showLine) s += `<path class="sig-annotation" d="M${xL} ${y} L${xL} ${y - 5} L${xR} ${y - 5} L${xR} ${y}" fill="none" stroke="${escAttr(gst.color)}" stroke-width="${gst.lineWidth}" data-sig="${k}"/>`;
      s += `<text class="sig-annotation" x="${tx}" y="${ty}" text-anchor="middle" font-size="${gst.fontSize}" font-weight="${gWeight}" fill="${escAttr(gst.color)}" data-sig="${k}">${esc(label)}</text>`;
    });
    // legend
    s += chartLegend(f, colNames, colors, opts, barFill,
      showPts ? colNames.map((_, j) => ({ shape: seriesShape(j), color: barPointColor(opts, colors[j % colors.length]) })) : null);
    s += errLegend(f, errType, ts);
    s += noticeSVG(f, t, ts);
    s += '</svg>';
    return s;
  }

  // ---- 8. grouped line / XY-style plot: rows = x positions, columns = series ----
  function groupedLine(cells, rowNames, colNames, opts = {}) {
    const mk = markStyleOf(opts);
    const lp = legendPlace(opts);
    const defaultMargin = {
      top: 46 + (lp === 'top' ? colNames.length * 17 + 8 : 0),
      right: lp === 'right' ? 150 : 24,
      bottom: 64 + (lp === 'bottom' ? colNames.length * 17 + 18 : 0),
    };
    const colors = opts.colors || PALETTE;
    const errType = opts.errorType || 'sem';
    // A median choice: each point marks a median, with the bar between its own ends (medianStat).
    const med = isMedianError(errType);
    const stat = (values) => {
      const vals = (values || []).filter((v) => v !== '' && v != null && isFinite(+v)).map(Number);
      if (!vals.length) return null;
      if (med) { const ms = medianStat(vals, errType); return { m: ms.m, err: 0, lo: ms.lo, hi: ms.hi, none: ms.none, n: vals.length }; }
      const m = mean(vals), sdv = vals.length > 1 ? sd(vals) : 0, se = vals.length > 1 ? sdv / Math.sqrt(vals.length) : 0;
      const err = errType === 'sd' ? sdv : errType === 'ci95' ? (vals.length > 1 ? tcrit95(vals.length - 1) * se : 0) : errType === 'none' ? 0 : se;
      return { m, err, n: vals.length };
    };
    // hover read-out for one plotted mean: a lone value prints as entered
    const errName = { sd: 'SD', sem: 'SEM', ci95: '95% CI' }[errType];
    const medName = { 'median-iqr': 'IQR', 'median-range': 'Range', 'median-ci95': '95% CI' }[errType];
    const lineTip = (ser, i, p) => pointTip(`${ser.name} · ${rowNames[i]}`, p.n === 1 ? [['Value', rawNum(p.m)]]
      : med ? [['Median', fmt(p.m)]].concat(medName && !p.none ? [[medName, fmt(p.lo) + ' – ' + fmt(p.hi)]] : [], [['n', String(p.n)]])
      : [['Mean', fmt(p.m)]].concat(errName ? [['± ' + errName, fmt(p.err)]] : [], [['n', String(p.n)]]));
    const series = colNames.map((name, j) => ({ name, points: rowNames.map((_, i) => stat(cells[i] && cells[i][j])) }));
    const all = series.flatMap((ser) => ser.points.filter(Boolean).flatMap((p) => [lowerEnd(p), upperEnd(p)]));
    const lo = all.length ? Math.min(...all) : 0, hi = all.length ? Math.max(...all) : 1;
    const ts = textStyleOf(opts);
    const scale = axisScale(lo, hi, opts.yAxis || {}, 6);
    const xg = xGroupOf(opts, rowNames);   // a second row of labels under the row names, when set
    const sl = slantRoom(opts, xg.names, ts.catSize, false, ts.family);
    opts = xGroupHeight(slantHeight(opts, sl), opts, xg, ts.catSize);
    const f = slantFrame((m) => frame(Object.assign({}, opts, { margin: m })), yMargin(opts, xGroupMargin(slantMargin(Object.assign(defaultMargin, opts.margin || {}), sl), opts, xg, ts.catSize), scale, ts, lp === 'left' ? legendLeftRoom(colNames, ts) : 0),
      sl, (fr) => rowNames.map((_, i) => (rowNames.length <= 1 ? (fr.x0 + fr.x1) / 2 : fr.x0 + i * fr.pw / (rowNames.length - 1))));
    if (xg.spans.length) f.xGroupDrop = xGroupRoom(opts, xg, ts.catSize);   // a key below the plot goes under the row
    const sc = withY(f, scale);
    const uid = ++_uid;
    let s = open(f, opts.title, ts);
    s += yAxis(f, sc, opts.yLabel || 'Value', ts, mk);
    s += `<line x1="${f.x0}" y1="${f.y1}" x2="${f.x1}" y2="${f.y1}" stroke="#1c2733" stroke-width="${mw(mk.axis, 1.3)}"/>`;
    const xAt = (i) => rowNames.length <= 1 ? (f.x0 + f.x1) / 2 : f.x0 + i * f.pw / (rowNames.length - 1);
    rowNames.forEach((name, i) => {
      const x = xAt(i);
      s += `<line x1="${x}" y1="${f.y1}" x2="${x}" y2="${f.y1 + 5}" stroke="#1c2733" stroke-width="${mw(mk.axis, 1.1)}"/>`;
      s += catText(opts, x, f.y1, ts.catSize, ' fill="#1c2733"', esc(xg.names[i]));
    });
    if (xg.spans.length) s += xGroupSVG(opts, f, xg, rowNames.length, ts, mk, xGroupPointEdges(f, xAt, rowNames.length, xg.names, ts));
    let marks = '';
    series.forEach((ser, j) => {
      const col = colors[j % colors.length], shape = (opts.markers && opts.markers[j]) || 'circle';
      let path = '', previous = null;
      ser.points.forEach((p, i) => {
        if (!p) { previous = null; return; }
        const x = xAt(i), y = yOrBelow(f, sc, p.m);
        path += `${previous ? ' L' : 'M'}${x} ${y}`;
        previous = { x, y };
        if (hasBar(p)) {
          const yhi = yOrBelow(f, sc, upperEnd(p)), ylo = yOrBelow(f, sc, lowerEnd(p));
          marks += `<line x1="${x}" y1="${yhi}" x2="${x}" y2="${ylo}" stroke="${escAttr(col)}" stroke-width="${mw(mk.error, 1.2)}"/>`;
          marks += `<line x1="${x - 5}" y1="${yhi}" x2="${x + 5}" y2="${yhi}" stroke="${escAttr(col)}" stroke-width="${mw(mk.error, 1.2)}"/>`;
          marks += `<line x1="${x - 5}" y1="${ylo}" x2="${x + 5}" y2="${ylo}" stroke="${escAttr(col)}" stroke-width="${mw(mk.error, 1.2)}"/>`;
        }
        if (opts.showPoints !== false) marks += markerSVG(x, y, mw(mk.point, 3.8), ptShape(opts, j, i, shape), { fill: col, stroke: col, fillOpacity: 0.9, strokeWidth: mw(mk.pointBorder, 0.8), attrs: ptAttrs(j, i, x, y, lineTip(ser, i, p)) });
      });
      marks += `<path class="grouped-line-series" data-series="${escAttr(ser.name)}" d="${path}" fill="none" stroke="${escAttr(col)}" stroke-width="${mw(mk.line, 2.2)}" stroke-linejoin="round" stroke-linecap="round"/>`;
    });
    s += clipWrap(f, uid, marks);
    // The key's symbols follow a chosen point size in proportion (4.4 beside a 3.8 point),
    // up to a size that still leaves the rows of the key apart.
    const keyR = Math.min(6, mw(mk.point, 4.4, 4.4 / 3.8)), keyBorder = Math.min(2, mw(mk.pointBorder, 0.8));
    s += chartLegend(f, colNames, colors, opts, null,
      opts.showPoints !== false ? colNames.map((_, j) => ({ shape: (opts.markers && opts.markers[j]) || 'circle', color: colors[j % colors.length], r: keyR, border: keyBorder })) : null);
    s += errLegend(f, errType, ts);
    // Points too small for a median 95% CI: the notice sits one row above the key, which this
    // graph's fixed width leaves no room beside.
    const noCI = series.reduce((k, ser) => k + ser.points.filter((p) => p && p.none).length, 0);
    s += noticeSVG(Object.assign({}, f, { H: f.H - 13 }), { noCI, noCIof: 'point' }, ts);
    s += '</svg>';
    return s;
  }

  // Colours for n series: the stored ones in order (kept past n), then for each further series the
  // next colour of the palette they came from (MinaStat's own when they are custom), or else the first
  // of its colours not yet used, so a series does not repeat another's colour while any is left.
  function seriesColors(stored, n, paletteId) {
    const out = Array.isArray(stored) ? stored.slice() : [], source = (paletteById(paletteId) || { colors: PALETTE }).colors;
    const used = (c) => out.some((s) => String(s).toLowerCase() === c.toLowerCase());
    for (let k = out.length; k < n; k++) { const next = source[k % source.length]; out.push(!used(next) ? next : source.find((c) => !used(c)) || next); }
    return out;
  }
  // A grouped spec as drawn. With opts.swapFactors the column groups run along the x axis and the rows
  // are the series. The stored spec keeps the table's arrangement (cells[row][column group]), so a
  // recompute, a renamed group and each bracket's two cells are untouched: the cells, the names and the
  // brackets' indices are turned here, for the drawing only. Colours and symbols belong to the drawn
  // series by position; stored colours fewer than the series now drawn are continued (seriesColors).
  function groupedAsDrawn(spec) {
    const o = spec.opts || {};
    if (o.swapFactors !== true || !SWAP_CHARTS.includes(spec.chartType)) return spec;
    const rows = spec.rowNames || [], cols = spec.colNames || [], cells = spec.cells || [];
    // a bracket joins bar (ca, ja) and bar (cb, jb); legacy brackets kept both in one category (cat)
    const turn = (b) => {
      if (!b || typeof b !== 'object') return b;
      const out = Object.assign({}, b, { ca: b.ja, ja: b.ca != null ? b.ca : b.cat, cb: b.jb, jb: b.cb != null ? b.cb : b.cat });
      delete out.cat;
      return out;
    };
    const turned = Object.assign({}, o);
    if (Array.isArray(o.sig)) turned.sig = o.sig.map(turn);
    // The second row of x-axis labels belongs to the factor it was typed for: the column groups' own.
    delete turned.xGroupLabels; delete turned.xGroupColLabels;
    if (Array.isArray(o.xGroupColLabels)) turned.xGroupLabels = o.xGroupColLabels;
    if (Array.isArray(o.colors) && o.colors.length < rows.length) turned.colors = seriesColors(o.colors, rows.length, o.paletteId);
    return Object.assign({}, spec, { cells: cols.map((_, j) => rows.map((_, i) => (cells[i] || [])[j])), rowNames: cols.slice(), colNames: rows.slice(), opts: turned });
  }

  // Build the SVG for a stored graph spec ({ chartType, groups | xs/ys | curves | cells, opts }).
  function fromSpec(spec) {
    const o = spec.opts || {};
    if (spec.chartType === 'bar') return barChart(spec.groups, Object.assign({ showPoints: o.showPoints }, o));
    if (spec.chartType === 'dot') return dotPlot(spec.groups, o);
    if (spec.chartType === 'box') return boxPlot(spec.groups, o);
    if (spec.chartType === 'paired') return pairedPlot(o.colA, o.colB, o);
    if (spec.chartType === 'xy') return xyPlot(spec.xs, spec.ys, Object.assign({ regression: spec.regression, pointIds: spec.pointIds }, o));
    if (spec.chartType === 'survival') return survivalPlot(spec.curves, o);
    if (spec.chartType === 'grouped' || spec.chartType === 'grouped-line') {
      const d = groupedAsDrawn(spec);   // the spec itself unless its factors are swapped
      return (d.chartType === 'grouped' ? groupedBar : groupedLine)(d.cells, d.rowNames, d.colNames, d.opts || {});
    }
    return '<svg viewBox="0 0 100 40"><text x="10" y="24">No chart</text></svg>';
  }

  // ---- export ----
  function svgToPNG(svgString, scale, cb) {
    scale = scale || 2;
    const vb = svgString.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    const w = vb ? +vb[1] : 580, h = vb ? +vb[2] : 420;
    const img = new Image();
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    img.onload = function () {
      const canvas = document.createElement('canvas');
      canvas.width = w * scale; canvas.height = h * scale;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(cb, 'image/png');
    };
    img.src = url;
  }

  return { XGROUP_CHARTS, xGroupSpans, SLANT_CHARTS, LEGEND_CHARTS, SWAP_CHARTS, ERRBAR_POINT_CHARTS, SIG_OFFSET_PT, sigPaths, FONT_FAMILIES, PALETTE, PALETTES, CB_FALLBACK, MARKERS, MARK_PT, MARK_FIELDS, MARK_USES, normalizeMarkStyle, cleanStoredSpec, isColor, FIG_WIDTH: FIG_W, paletteById, expandPalette, markerSVG, swarmOffsets, barChart, dotPlot, boxPlot, pairedPlot, xyPlot, survivalPlot, groupedBar, groupedLine, groupedAsDrawn, seriesColors, fromSpec, withPlotFrame, svgToPNG, MEDIAN_ERRORS, medianStat, medianCI95, percentileOf, boxSummary, niceTicks, sigStyleOf, textStyleOf, barOpacityOf, textWidth, SIG_FADE };
})(typeof FigureSVG !== 'undefined' ? FigureSVG : require('./figure-svg.js'));

if (typeof module !== 'undefined' && module.exports) module.exports = Charts;
