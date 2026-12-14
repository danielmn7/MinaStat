/*
 * figure-svg.js — string-level text helpers for the SVG that charts.js draws: the typefaces
 * a graph may use, and superscript / subscript runs in label text. Pure and DOM-free (runs in
 * the renderer and in Node tests).
 */
const FigureSVG = (function () {
  'use strict';

  const FONT = 'Arial, Helvetica, sans-serif';
  // Typefaces an author may choose. Each is installed with both macOS and Windows.
  // The value is the font-family attribute written into the SVG.
  const FAMILIES = {
    'Arial': FONT,
    'Times New Roman': 'Times New Roman, Times, serif',
    'Georgia': 'Georgia, serif',
    'Verdana': 'Verdana, Geneva, sans-serif',
    'Courier New': 'Courier New, Courier, monospace',
  };
  const unescape = (s) => s.replace(/&(?:lt|gt|quot|apos|amp|#\d+|#x[\da-fA-F]+);/g, (entity) => {
    const named = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&amp;': '&' };
    if (Object.prototype.hasOwnProperty.call(named, entity)) return named[entity];
    const n = entity[2] === 'x' ? parseInt(entity.slice(3, -1), 16) : parseInt(entity.slice(2, -1), 10);
    return n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : entity;
  });
  const escapeText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;');

  // Superscript and subscript runs in label text: '^{…}' raises and '_{…}' lowers the
  // words inside the braces, drawn at SCRIPT_SCALE of the label's size. Anything else,
  // a lone ^ or _ or an unclosed brace included, is ordinary text. Script runs are
  // <tspan class="script-sup|script-sub"> with a relative size and shift, so a text
  // drawn at another size keeps its proportions.
  const SCRIPT_SCALE = 0.7;
  const SCRIPT_SHIFT = { sup: -0.35, sub: 0.2 };   // baseline offset, in label font sizes
  const r3 = (v) => Math.round(v * 1000) / 1000;
  function richRuns(s) {
    const runs = [], re = /([\^_])\{([^{}]*)\}/g; let last = 0, m;
    s = String(s);
    while ((m = re.exec(s))) {
      if (m.index > last) runs.push({ text: s.slice(last, m.index) });
      if (m[2]) runs.push({ text: m[2], script: m[1] === '^' ? 'sup' : 'sub' });
      last = re.lastIndex;
    }
    if (last < s.length) runs.push({ text: s.slice(last) });
    return runs;
  }
  // Whether text holds any ^{…} / _{…} pair (an empty pair draws nothing).
  const hasScripts = (s) => /[\^_]\{[^{}]*\}/.test(String(s));
  // The words as drawn, without the ^{ } and _{ } marks.
  const plainText = (s) => richRuns(s).map((r) => r.text).join('');
  // A <text> element's content (escaped markup) for label text that may hold script runs.
  function richMarkup(s) {
    if (!hasScripts(s)) return escapeText(String(s));
    const runs = richRuns(s);
    if (!runs.some((r) => r.script)) return escapeText(runs.map((r) => r.text).join(''));
    let at = 0, out = '';
    runs.forEach((r) => {
      const k = r.script ? SCRIPT_SCALE : 1, dy = r3(((r.script ? SCRIPT_SHIFT[r.script] : 0) - at) / k);
      at = r3(at + dy * k);
      out += !r.script && !dy ? escapeText(r.text)
        : `<tspan${r.script ? ` class="script-${r.script}" font-size="${Math.round(SCRIPT_SCALE * 100)}%"` : ''}${dy ? ` dy="${dy}em"` : ''}>${escapeText(r.text)}</tspan>`;
    });
    return out;
  }
  // A <text> element's content back as typed: script runs as ^{…} / _{…}. For text
  // without script runs it is simply the drawn words.
  function sourceText(body) {
    return unescape(String(body || '').replace(/<tspan\b[^>]*?class="script-(sup|sub)"[^>]*>([^<]*)<\/tspan>/g, (m, kind, words) => (kind === 'sup' ? '^{' : '_{') + words + '}')
      .replace(/<[^>]+>/g, ''));
  }

  return { FONT, FAMILIES, escapeText, SCRIPT_SCALE, hasScripts, richRuns, richMarkup, plainText, sourceText, unescapeText: unescape };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = FigureSVG;
