/*
 * help-search.js — search for the offline MinaStat help dialog.
 * The help is split into one entry per heading (its text runs to the next heading).
 * A query matches an entry when every word appears in the entry's topic, heading or
 * text, ignoring case and accents ("sidak" finds "Šidák"). Matches in the heading
 * rank first. The pure functions run in plain Node; install() wires the dialog.
 */
const HelpSearch = (() => {
  // Lower-case, accent-free copy of `text`, with the original index of every folded character.
  function fold(text) {
    let out = ''; const map = [];
    for (let i = 0; i < text.length; i++) {
      const piece = text[i].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      for (let k = 0; k < piece.length; k++) { out += piece[k]; map.push(i); }
    }
    map.push(text.length);
    return { text: out, map };
  }

  // Distinct folded words of a query, longest first so highlights prefer the longer word.
  function terms(query) {
    const words = fold(String(query || '')).text.split(/\s+/).filter(Boolean);
    return Array.from(new Set(words)).sort((a, b) => b.length - a.length);
  }

  // Merged [start, end) ranges in the original `text` where any term occurs.
  function ranges(text, words) {
    const { text: folded, map } = fold(text); const found = [];
    for (const word of words) {
      for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + word.length)) {
        found.push([map[at], map[at + word.length - 1] + 1]);
      }
    }
    found.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    const merged = [];
    for (const r of found) {
      const last = merged[merged.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else merged.push(r.slice());
    }
    return merged;
  }

  function count(haystack, word) {
    let n = 0;
    for (let at = haystack.indexOf(word); at >= 0 && n < 5; at = haystack.indexOf(word, at + word.length)) n++;
    return n;
  }

  // entries: [{ title, path, text }] in document order. Returns matching entries, best first.
  function search(entries, query) {
    const words = terms(query); if (!words.length) return [];
    const phrase = fold(String(query).trim().replace(/\s+/g, ' ')).text;
    const hits = [];
    entries.forEach((entry, order) => {
      const title = entry._title || (entry._title = fold(entry.title).text);
      const body = entry._body || (entry._body = fold(entry.path + ' ' + entry.text).text);
      if (!words.every((w) => title.includes(w) || body.includes(w))) return;
      let score = title.includes(phrase) ? 50 : 0;
      for (const w of words) score += (title.includes(w) ? 10 : 0) + count(body, w);
      hits.push({ entry, score, order });
    });
    return hits.sort((a, b) => b.score - a.score || a.order - b.order).map((h) => h.entry);
  }

  // A short excerpt of `text` around the first term it contains, with highlight ranges.
  function snippet(text, words, before = 60, length = 190) {
    const all = ranges(text, words);
    let start = all.length ? Math.max(0, all[0][0] - before) : 0;
    if (start > 0) { const space = text.indexOf(' ', start); if (space >= 0 && space < all[0][0]) start = space + 1; }
    let end = Math.min(text.length, start + length);
    if (end < text.length) { const space = text.lastIndexOf(' ', end); if (space > start) end = space; }
    const lead = start > 0 ? '…' : '', tail = end < text.length ? '…' : '';
    const shown = lead + text.slice(start, end) + tail;
    return { text: shown, ranges: ranges(shown, words) };
  }

  // ---------- dialog (renderer only) ----------
  const HEADING = /^H[1-3]$/;
  const clean = (s) => s.replace(/\s+/g, ' ').trim();

  // One entry per h1–h3 in each help <section>, holding the blocks up to the next heading.
  function collect(body) {
    const entries = [];
    for (const section of body.querySelectorAll(':scope > section')) {
      let topic = '', parent = '', current = null;
      for (const node of section.children) {
        if (HEADING.test(node.tagName)) {
          const title = clean(node.textContent);
          if (node.tagName === 'H1') { topic = title; parent = ''; }
          const path = node.tagName === 'H1' ? '' : node.tagName === 'H2' ? topic : [topic, parent].filter(Boolean).join(' › ');
          if (node.tagName === 'H2') parent = title;
          current = { title, path, text: '', heading: node, blocks: [] };
          entries.push(current);
        } else if (current) {
          current.blocks.push(node);
          current.text = clean(current.text + ' ' + node.textContent);
        }
      }
    }
    return entries;
  }

  function appendMarked(parent, text, spans, className) {
    let at = 0;
    for (const [s, e] of spans) {
      if (s > at) parent.append(text.slice(at, s));
      const mark = document.createElement('mark'); if (className) mark.className = className;
      mark.textContent = text.slice(s, e); parent.append(mark); at = e;
    }
    if (at < text.length) parent.append(text.slice(at));
  }

  function clearHits(body) {
    const marks = body.querySelectorAll('mark.help-hit'); if (!marks.length) return;
    marks.forEach((mark) => mark.replaceWith(mark.textContent));
    body.normalize();
  }

  function highlight(nodes, words) {
    for (const root of nodes) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const texts = [];
      while (walker.nextNode()) texts.push(walker.currentNode);
      for (const node of texts) {
        const spans = ranges(node.data, words); if (!spans.length) continue;
        const frag = document.createDocumentFragment();
        appendMarked(frag, node.data, spans, 'help-hit');
        node.replaceWith(frag);
      }
    }
  }

  // els: { input, results, body, status, back }. Returns the dialog's search controller.
  function install(els) {
    const { input, results, body, status, back } = els;
    let entries = null, shown = [], words = [];
    const index = () => entries || (entries = collect(body));

    function showGuide() {
      results.hidden = true; body.hidden = false;
    }
    function render() {
      words = terms(input.value); clearHits(body); back.hidden = true;
      if (!words.length) { shown = []; status.textContent = ''; results.replaceChildren(); showGuide(); return; }
      shown = search(index(), input.value);
      status.textContent = shown.length === 1 ? '1 section' : shown.length + ' sections';
      results.replaceChildren();
      if (!shown.length) {
        const empty = document.createElement('p'); empty.className = 'help-search-empty';
        empty.textContent = 'No help sections match “' + input.value.trim() + '”. Try fewer or different words.';
        results.append(empty);
      } else {
        const list = document.createElement('ol'); list.className = 'help-result-list';
        shown.forEach((entry, i) => {
          const button = document.createElement('button');
          button.type = 'button'; button.className = 'help-result'; button.dataset.index = String(i);
          const path = document.createElement('span'); path.className = 'help-result-path';
          path.textContent = entry.path || 'Help topic';
          const title = document.createElement('span'); title.className = 'help-result-title';
          appendMarked(title, entry.title, ranges(entry.title, words));
          const excerpt = document.createElement('span'); excerpt.className = 'help-result-snippet';
          const cut = snippet(entry.text, words); appendMarked(excerpt, cut.text, cut.ranges);
          button.append(path, title, excerpt);
          const item = document.createElement('li'); item.append(button); list.append(item);
        });
        results.append(list);
      }
      results.hidden = false; body.hidden = true; results.scrollTop = 0;
    }
    function open(i) {
      const entry = shown[i]; if (!entry) return;
      clearHits(body); showGuide();
      highlight([entry.heading, ...entry.blocks], words);
      entry.heading.scrollIntoView({ block: 'start' });
      status.textContent = '';
      back.textContent = '← ' + (shown.length === 1 ? '1 result' : shown.length + ' results');
      back.hidden = false;
      body.focus({ preventScroll: true });
    }
    function backToResults() {
      clearHits(body); back.hidden = true;
      status.textContent = shown.length === 1 ? '1 section' : shown.length + ' sections';
      results.hidden = false; body.hidden = true;
      (results.querySelector('.help-result') || input).focus();
    }
    function reset() { input.value = ''; render(); }

    input.addEventListener('input', render);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); if (results.hidden && input.value.trim()) render(); open(0); }
      if (event.key === 'ArrowDown' && !results.hidden) {
        const first = results.querySelector('.help-result'); if (first) { event.preventDefault(); first.focus(); }
      }
    });
    results.addEventListener('click', (event) => {
      const button = event.target.closest('.help-result'); if (button) open(Number(button.dataset.index));
    });
    results.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const buttons = Array.from(results.querySelectorAll('.help-result'));
      const at = buttons.indexOf(document.activeElement); if (at < 0) return;
      event.preventDefault();
      const next = at + (event.key === 'ArrowDown' ? 1 : -1);
      if (next < 0) input.focus(); else if (next < buttons.length) buttons[next].focus();
    });
    back.addEventListener('click', backToResults);
    return {
      reset,
      focus() { input.focus(); input.select(); },
      active: () => !!input.value.trim(),
      clear() { reset(); input.focus(); },
    };
  }

  return { fold, terms, ranges, search, snippet, collect, install };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = HelpSearch;
