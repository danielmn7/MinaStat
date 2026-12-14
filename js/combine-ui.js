/*
 * combine-ui.js — the Combine data dialog (#modal-combine). Exposes global `CombineUI`.
 *
 * One dialog: the tables to combine, how to arrange them, the group names, and a preview
 * drawn by the chart code itself. Nothing is made until Create table. The rules live in
 * js/combine.js; the app (js/app.js `combineHost`) supplies the tables, the preview and
 * the create step. Decision: .hermes/verification/combine-data/decision.md (variant A).
 */
const CombineUI = (function () {
  'use strict';
  // { host, ids, settings, chosen, name, origin, error }
  let state = null;
  const byId = (id) => document.getElementById(id);
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag), props = [];
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'class') e.className = v;
      else if (k === 'tip') e.dataset.uiTip = v;
      else if (k === 'value' || k === 'checked' || k === 'disabled') props.push([k, v]);
      else e.setAttribute(k, v === true ? '' : v);
    }
    kids.flat(Infinity).forEach((c) => { if (c != null && c !== false && c !== '') e.append(c.nodeType ? c : document.createTextNode(String(c))); });
    props.forEach(([k, v]) => { e[k] = v; });   // after the children, so a <select> finds its option
    return e;
  }
  // Children for a plain DOM append: nested lists flattened, nothing for null or false.
  const kids = (...list) => list.flat(Infinity).filter((c) => c != null && c !== false && c !== '');
  const ICON_SIDE = '<svg width="46" height="30" viewBox="0 0 46 30" aria-hidden="true"><path d="M3 2V27H44" fill="none" stroke="#5b6b7b"/><rect x="6" y="20" width="5" height="7" fill="#137DE0"/><rect x="12.5" y="8" width="5" height="19" fill="#C31418"/><rect x="19" y="13" width="5" height="14" fill="#66AB09"/><rect x="25.5" y="21" width="5" height="6" fill="#137DE0"/><rect x="32" y="11" width="5" height="16" fill="#C31418"/><rect x="38.5" y="15" width="5" height="12" fill="#66AB09"/></svg>';
  const ICON_GROUPED = '<svg width="46" height="30" viewBox="0 0 46 30" aria-hidden="true"><path d="M3 2V27H44" fill="none" stroke="#5b6b7b"/><rect x="6" y="20" width="5" height="7" fill="#137DE0"/><rect x="11" y="21" width="5" height="6" fill="#C31418"/><rect x="19" y="8" width="5" height="19" fill="#137DE0"/><rect x="24" y="11" width="5" height="16" fill="#C31418"/><rect x="32" y="13" width="5" height="14" fill="#137DE0"/><rect x="37" y="15" width="5" height="12" fill="#C31418"/></svg>';
  // Grouped tables: rows line up, every table's groups added (clusters of four bars), or groups
  // line up, every table's rows added (more clusters of two bars).
  const ICON_ADD_GROUPS = '<svg width="46" height="30" viewBox="0 0 46 30" aria-hidden="true"><path d="M3 2V27H44" fill="none" stroke="#5b6b7b"/><rect x="6" y="18" width="4" height="9" fill="#137DE0"/><rect x="10" y="14" width="4" height="13" fill="#C31418"/><rect x="14" y="16" width="4" height="11" fill="#66AB09"/><rect x="18" y="20" width="4" height="7" fill="#F08A00"/><rect x="25" y="10" width="4" height="17" fill="#137DE0"/><rect x="29" y="6" width="4" height="21" fill="#C31418"/><rect x="33" y="9" width="4" height="18" fill="#66AB09"/><rect x="37" y="13" width="4" height="14" fill="#F08A00"/></svg>';
  const ICON_ADD_ROWS = '<svg width="46" height="30" viewBox="0 0 46 30" aria-hidden="true"><path d="M3 2V27H44" fill="none" stroke="#5b6b7b"/><rect x="5" y="18" width="4" height="9" fill="#137DE0"/><rect x="9" y="12" width="4" height="15" fill="#C31418"/><rect x="15" y="16" width="4" height="11" fill="#137DE0"/><rect x="19" y="9" width="4" height="18" fill="#C31418"/><rect x="25" y="19" width="4" height="8" fill="#137DE0"/><rect x="29" y="13" width="4" height="14" fill="#C31418"/><rect x="35" y="15" width="4" height="12" fill="#137DE0"/><rect x="39" y="7" width="4" height="20" fill="#C31418"/></svg>';
  const KIND_TIP = 'Column and Grouped tables cannot be combined with each other. Untick the ticked tables to choose this one.';
  const quoted = (s) => '\u201c' + s + '\u201d';
  // Fixed artwork above; the preview is the chart builders' own SVG, which escapes every label.
  const art = (markup) => { const s = document.createElement('span'); s.innerHTML = markup; return s; };

  const sources = () => state.ids.map((id) => state.host.source(id));
  // After the ticked tables or their order change: names and order start over, and the
  // arrangement follows the suggestion unless the author picked one that still applies.
  // The kind of the ticked tables ('column' | 'grouped'), null while none is ticked.
  const kindOf = (ids) => (ids.length ? CombineData.kind(state.host.source(ids[0])) : null);
  // Grouped tables that share no row title and no group name: nothing to line up.
  const nothingShared = (s) => { const av = CombineData.available(s); return s.length > 1 && !av.addGroups && !av.addRows; };
  function retune() {
    const s = sources(), kind = kindOf(state.ids), suggested = CombineData.defaults(s).arrangement;
    // Another kind of table: its own arrangements, from the start.
    if (kind !== state.kind) { state.kind = kind; state.settings = CombineData.defaults(s); state.chosen = false; return; }
    state.settings.names = {}; state.settings.order = null;
    const gone = kind === 'grouped' ? !CombineData.available(s)[state.settings.arrangement] : state.settings.arrangement === 'grouped' && !CombineData.sameGroups(s);
    if (!state.chosen || gone) state.settings.arrangement = suggested;
  }
  function drawn() {
    if (state.ids.length < 2) return null;
    if (state.kind === 'grouped' && nothingShared(sources())) return { none: true };
    try { return state.host.preview(state.settings, state.ids, []); } catch (e) { return { error: e.message }; }
  }

  function checklist() {
    const rows = state.host.tables(), box = h('div', { id: 'combine-tables' });
    const folders = state.host.hasFigures() ? Array.from(new Set(rows.map((t) => t.folder).filter(Boolean))).concat([null]) : [undefined];
    folders.forEach((folder) => {
      const mine = folder === undefined ? rows : rows.filter((t) => (t.folder || null) === folder);
      if (!mine.length) return;
      if (folder !== undefined) box.append(...kids(h('div', { class: 'cmb-fold' }, folder || 'Not in a figure')));
      mine.forEach((t) => {
        const at = state.ids.indexOf(t.id), on = at >= 0;
        const move = (d) => { const a = state.ids; [a[at], a[at + d]] = [a[at + d], a[at]]; retune(); render(); };
        // Tables of the other kind are refused, the way a table with no data is, while one kind is ticked.
        const refusal = t.refusal || (state.kind && t.kind !== state.kind ? KIND_TIP : '');
        const line = t.refusal ? t.refusal : (t.combined ? 'Combined table · ' : t.kind === 'grouped' ? 'Grouped table · ' : 'Column table · ') + t.groups.join(', ') +
          (t.kind === 'grouped' ? ' · rows ' + (t.rows || []).join(', ') : '');
        box.append(...kids(h('label', { class: 'cmb-table' + (refusal ? ' off' : ''), tip: refusal || null },
          h('input', { type: 'checkbox', 'data-combine-table': t.id, checked: on, disabled: !!refusal && !on, onchange: (e) => {
            if (e.target.checked) state.ids.push(t.id); else state.ids.splice(state.ids.indexOf(t.id), 1);
            retune(); render();
            const again = document.querySelector('#combine-tables [data-combine-table="' + CSS.escape(t.id) + '"]'); if (again) again.focus();
          } }),
          h('span', { class: 'cmb-name' }, t.name, h('small', {}, refusal && !on && !t.refusal ? KIND_TIP : line)),
          on ? h('button', { type: 'button', class: 'cmb-move', disabled: at === 0, 'aria-label': 'Move ' + t.name + ' earlier', tip: 'Move up: this table’s groups come earlier on the graph.', onclick: (e) => { e.preventDefault(); move(-1); } }, '▲') : null,
          on ? h('button', { type: 'button', class: 'cmb-move', disabled: at === state.ids.length - 1, 'aria-label': 'Move ' + t.name + ' later', tip: 'Move down: this table’s groups come later on the graph.', onclick: (e) => { e.preventDefault(); move(1); } }, '▼') : null)));
      });
    });
    return box;
  }

  function notes(pv) {
    const out = [], st = state.settings, s = sources();
    if (state.error) out.push(h('div', { class: 'cmb-caution', id: 'combine-error', role: 'alert' }, state.error));
    if (pv && pv.error) out.push(h('div', { class: 'cmb-caution', id: 'combine-preview-error', role: 'alert' }, pv.error));
    const other = state.leftOut || [];
    if (other.length) out.push(h('div', { class: 'cmb-info', id: 'combine-kind-note' }, CombineData.list(other.map(quoted)) + (other.length > 1 ? ' were' : ' was') + ' left out: Column and Grouped tables cannot be combined with each other.'));
    if (state.kind === 'grouped') return out.concat(groupedNotes(pv));
    if (pv && pv.yLabels && pv.yLabels.length > 1) out.push(h('div', { class: 'cmb-caution', id: 'combine-y-caution' },
      'The graphs of these tables have different y-axis titles (' + CombineData.list(pv.yLabels.map((x) => '“' + x + '”')) + '). Check that they belong on one axis. The new graph’s axis is titled “Value” until you rename it.'));
    if (st.arrangement === 'side' && st.sameNames === 'pool' && CombineData.sharedNames(s).size) out.push(h('div', { class: 'cmb-caution', id: 'combine-pool-caution' },
      'Pooling treats samples from separate tables as one group. Do this only if they were run under the same conditions.'));
    out.push(h('div', { class: 'cmb-info' }, 'The new table starts with no analysis and no comparison brackets: results of the original tables are not carried over. ' +
      'Rows are not matched between tables, so paired and repeated-measures tests are valid only between groups from the same table.'));
    return out;
  }
  // The notes for Grouped tables (the y-axis caution and the error lines come first, from notes()).
  function groupedNotes(pv) {
    const out = [], st = state.settings, s = sources(), rows = st.arrangement === 'addRows';
    if (pv && pv.none) out.push(h('div', { class: 'cmb-caution', id: 'combine-nothing', role: 'alert' },
      'These tables share no row title and no group name, so there is nothing to line up. Give the rows or the groups the same names first.'));
    if (pv && pv.yLabels && pv.yLabels.length > 1) out.push(h('div', { class: 'cmb-caution', id: 'combine-y-caution' },
      'The graphs of these tables have different y-axis titles (' + CombineData.list(pv.yLabels.map((x) => '“' + x + '”')) + '). Check that they belong on one axis. The new graph’s axis is titled “Value” until you rename it.'));
    if (st.sameNames === 'pool' && CombineData.sharedNames(s, st.arrangement).size) out.push(h('div', { class: 'cmb-caution', id: 'combine-pool-caution' },
      'Pooling treats samples from separate tables as one ' + (rows ? 'row' : 'group') + '. Do this only if they were run under the same conditions.'));
    const partial = pv && pv.built && pv.built.partial || [], shown = partial.slice(0, 3);
    if (partial.length) out.push(h('div', { class: 'cmb-info', id: 'combine-partial' }, shown.map((p) => h('div', {},
      (rows ? 'Group ' : 'Row ') + quoted(p.title) + ' is only in ' + CombineData.list(p.tables.map(quoted)) + ': the other tables\' ' + (rows ? 'rows' : 'groups') + ' are blank there.')),
      partial.length > shown.length ? h('div', {}, 'and ' + (partial.length - shown.length) + ' more') : null));
    out.push(h('div', { class: 'cmb-info' }, 'The new table starts with no analysis and no comparison brackets: results of the original tables are not carried over. ' +
      'Each subject keeps its replicate column, so repeated measures across the ' + (rows ? 'groups' : 'rows') + ' stay valid. Replicate columns of different ' + (rows ? 'rows' : 'groups') + ' are matched only within the table they came from.'));
    return out;
  }

  // Grouped tables: two cards (R19), the same-name choice and the list of what is added (R20).
  function groupedArrangement(pv, repaint) {
    const st = state.settings, s = sources(), box = h('div', {}), av = CombineData.available(s), none = nothingShared(s);
    const suggested = none ? null : CombineData.defaults(s).arrangement, rows = st.arrangement === 'addRows';
    const pick = (a, id) => { state.chosen = true; st.arrangement = a; st.names = {}; st.order = null; render(); byId(id).focus(); };
    const card = (a, id, icon, title, text, needs) => h('button', { type: 'button', class: 'cmb-opt', id, 'aria-pressed': String(st.arrangement === a), disabled: !av[a], onclick: () => pick(a, id) }, art(icon),
      h('span', {}, h('b', {}, title, suggested === a && av[a] ? h('span', { class: 'cmb-suggested' }, 'SUGGESTED') : null), h('small', {}, av[a] ? text : needs)));
    box.append(...kids(h('h3', {}, 'How to arrange them'),
      card('addGroups', 'combine-add-groups', ICON_ADD_GROUPS, 'Groups side by side', 'Rows with the same title line up; every table\'s groups are added. Makes a Grouped table, ready for two-way ANOVA.',
        'Needs a row title that every ticked table has.'),
      card('addRows', 'combine-add-rows', ICON_ADD_ROWS, 'Rows one after another', 'Groups with the same name line up; every table\'s rows are added. Makes a Grouped table, ready for two-way ANOVA.',
        'Needs a group name that every ticked table has.')));
    if (!pv || pv.error || pv.none || !pv.built.parts) return box;
    if (CombineData.sharedNames(s, st.arrangement).size) {
      const radio = (value, id, text) => h('label', { class: 'cmb-radio' }, h('input', { type: 'radio', name: 'combine-same', id, checked: st.sameNames === value, onchange: () => { st.sameNames = value; st.names = {}; st.order = null; render(); byId(id).focus(); } }), h('span', {}, text));
      box.append(...kids(h('h3', {}, rows ? 'Rows with the same title' : 'Groups with the same name'), radio('separate', 'combine-separate', 'Keep separate, named by table'),
        radio('pool', 'combine-pool', rows ? 'Pool into one row' : 'Pool into one group')));
    }
    const parts = pv.built.parts, what = rows ? 'row' : 'group';
    box.append(...kids(h('h3', {}, rows ? 'Rows in the new table' : 'Groups in the new table'), parts.map((c, i) => {
      const move = (d) => { const order = parts.map((x) => x.key); [order[i], order[i + d]] = [order[i + d], order[i]]; st.order = order; render(); };
      return h('div', { class: 'cmb-group' }, rows ? null : h('span', { class: 'cmb-dot', style: 'background:' + ((pv.colors && pv.colors[i]) || '#cbd5e1') }),
        h('input', { class: 'inp', 'data-combine-name': c.key, 'aria-label': 'Name of ' + what + ' ' + (i + 1), value: c.name, oninput: (e) => { st.names[c.key] = e.target.value; repaint(); } }),
        h('small', { tip: c.from }, c.from),
        h('button', { type: 'button', class: 'cmb-move', disabled: i === 0, 'aria-label': 'Move ' + c.name + (rows ? ' up' : ' left'), tip: rows ? 'Move up in the table.' : 'Move left on the graph.', onclick: () => move(-1) }, '▲'),
        h('button', { type: 'button', class: 'cmb-move', disabled: i === parts.length - 1, 'aria-label': 'Move ' + c.name + (rows ? ' down' : ' right'), tip: rows ? 'Move down in the table.' : 'Move right on the graph.', onclick: () => move(1) }, '▼'));
    })));
    return box;
  }

  function arrangement(pv, repaint) {
    if (state.kind === 'grouped') return groupedArrangement(pv, repaint);
    const st = state.settings, s = sources(), can = CombineData.sameGroups(s), box = h('div', {});
    const pick = (a) => { state.chosen = true; st.arrangement = a; st.names = {}; st.order = null; render(); byId('combine-' + a).focus(); };
    box.append(...kids(h('h3', {}, 'How to arrange them'),
      h('button', { type: 'button', class: 'cmb-opt', id: 'combine-side', 'aria-pressed': String(st.arrangement === 'side'), onclick: () => pick('side') }, art(ICON_SIDE),
        h('span', {}, h('b', {}, 'Side by side'), h('small', {}, 'Every group gets its own place on one axis. Makes a Column table.'))),
      h('button', { type: 'button', class: 'cmb-opt', id: 'combine-grouped', 'aria-pressed': String(st.arrangement === 'grouped'), disabled: !can, onclick: () => pick('grouped') }, art(ICON_GROUPED),
        h('span', {}, h('b', {}, 'Grouped by table', can ? h('span', { class: 'cmb-suggested' }, 'SUGGESTED') : null),
          h('small', {}, can ? 'The same groups compared across tables. Makes a Grouped table, ready for two-way ANOVA.' : 'Needs the same group names, in the same order, in every ticked table.')))));
    if (!pv || pv.error) return box;
    if (pv.built.type === 'grouped') {
      const labels = CombineData.tableLabels(st, s), colors = pv.colors || (typeof Charts !== 'undefined' ? Charts.PALETTE : []);
      const axis = (value, id, text) => h('button', { type: 'button', class: 'seg-btn' + (st.xAxis === value ? ' active' : ''), id, 'aria-pressed': String(st.xAxis === value), onclick: () => { st.xAxis = value; render(); byId(id).focus(); } }, text);
      box.append(...kids(h('h3', {}, 'On the x axis'), h('div', { class: 'seg', role: 'group', 'aria-label': 'What the x axis shows' }, axis('groups', 'combine-x-groups', 'Groups (' + s[0].columns.length + ')'), axis('tables', 'combine-x-tables', 'Tables (' + s.length + ')')),
        h('h3', {}, 'Table names on the graph'),
        s.map((x, i) => h('div', { class: 'cmb-group' }, h('span', { class: 'cmb-dot', style: 'background:' + (st.xAxis === 'groups' && colors.length ? colors[i % colors.length] : '#cbd5e1') }),
          h('input', { class: 'inp', 'data-combine-name': CombineData.tableKey(x), 'aria-label': 'Name on the graph for ' + x.name, value: labels[i], oninput: (e) => { st.names[CombineData.tableKey(x)] = e.target.value; repaint(); } }),
          h('small', { tip: x.name }, x.name)))));
      return box;
    }
    if (CombineData.sharedNames(s).size) {
      const radio = (value, id, text) => h('label', { class: 'cmb-radio' }, h('input', { type: 'radio', name: 'combine-same', id, checked: st.sameNames === value, onchange: () => { st.sameNames = value; st.names = {}; st.order = null; render(); byId(id).focus(); } }), h('span', {}, text));
      box.append(...kids(h('h3', {}, 'Groups with the same name'), radio('separate', 'combine-separate', 'Keep separate, named by table'), radio('pool', 'combine-pool', 'Pool into one group')));
    }
    const cols = pv.built.columns;
    box.append(...kids(h('h3', {}, 'Groups in the new table'), cols.map((c, i) => {
      const move = (d) => { const order = cols.map((x) => x.key); [order[i], order[i + d]] = [order[i + d], order[i]]; st.order = order; render(); };
      return h('div', { class: 'cmb-group' }, h('span', { class: 'cmb-dot', style: 'background:' + ((pv.colors && pv.colors[i]) || '#cbd5e1') }),
        h('input', { class: 'inp', 'data-combine-name': c.key, 'aria-label': 'Name of group ' + (i + 1), value: c.name, oninput: (e) => { st.names[c.key] = e.target.value; repaint(); } }),
        h('small', { tip: c.from }, c.from),
        h('button', { type: 'button', class: 'cmb-move', disabled: i === 0, 'aria-label': 'Move ' + c.name + ' left', tip: 'Move left on the graph.', onclick: () => move(-1) }, '▲'),
        h('button', { type: 'button', class: 'cmb-move', disabled: i === cols.length - 1, 'aria-label': 'Move ' + c.name + ' right', tip: 'Move right on the graph.', onclick: () => move(1) }, '▼'));
    })));
    return box;
  }

  function render() {
    const pv = drawn(), enough = state.ids.length >= 2 && !(pv && (pv.error || pv.none));
    const preview = h('div', { class: 'cmb-preview', id: 'combine-preview' });
    const paint = (p) => { if (p && p.svg) preview.innerHTML = p.svg; else preview.replaceChildren(h('div', { class: 'muted', style: 'padding:44px 12px;text-align:center' }, p && (p.error || p.none) ? 'No preview.' : 'Tick two or more tables to see the graph.')); };
    paint(pv);
    const notesBox = h('div', { id: 'combine-notes' }, notes(pv));
    // Typing a name redraws only the graph, so the field keeps the caret.
    const repaint = () => { const p = drawn(); paint(p); notesBox.replaceChildren(...notes(p)); };
    byId('combine-body').replaceChildren(...kids(
      h('div', {}, h('h3', {}, 'Tables to combine'), checklist()),
      arrangement(pv, repaint),
      h('div', {}, h('h3', {}, 'Preview'), preview, notesBox)));

    const name = h('input', { class: 'inp', id: 'combine-name', value: state.name == null ? (state.ids.length ? state.host.suggestName(state.ids) : '') : state.name,
      oninput: (e) => { state.name = e.target.value; }, onkeydown: (e) => { if (e.key === 'Enter' && !byId('combine-go').disabled) create(); } });
    byId('combine-foot').replaceChildren(...kids(h('label', { for: 'combine-name' }, 'Name'), name,
      h('button', { type: 'button', class: 'btn', id: 'combine-cancel', onclick: close }, 'Cancel'),
      h('button', { type: 'button', class: 'btn btn-accent', id: 'combine-go', disabled: !enough, tip: state.ids.length < 2 ? 'Tick two or more tables first.' : null, onclick: create }, 'Create table')));
  }

  function create() {
    const st = state.settings;
    try {
      state.host.create({ settings: { arrangement: st.arrangement, sameNames: st.sameNames, xAxis: st.xAxis, names: Object.assign({}, st.names), order: st.order ? st.order.slice() : null },
        tableIds: state.ids.slice(), name: byId('combine-name').value, origin: state.origin });
    } catch (e) { state.error = e.message; render(); return; }
    close();
  }
  function close() { byId('modal-combine').hidden = true; state = null; }

  // request: { tableIds, origin: { mode: 'analysis' } }
  function open(host, request) {
    // Picks of both kinds: the kind of the first is kept and the others are named as left out.
    const kind = request.tableIds.length ? CombineData.kind(host.source(request.tableIds[0])) : null;
    const ids = request.tableIds.filter((id) => CombineData.kind(host.source(id)) === kind);
    const names = new Map(host.tables().map((t) => [t.id, t.name]));
    const leftOut = request.tableIds.filter((id) => !ids.includes(id)).map((id) => names.get(id));
    state = { host, ids, kind, leftOut, settings: CombineData.defaults(ids.map((id) => host.source(id))), chosen: false, name: null, origin: request.origin || { mode: 'analysis' }, error: null };
    render();
    byId('modal-combine').hidden = false;
    const first = byId('combine-go').disabled ? document.querySelector('#combine-tables input:not(:disabled)') : byId('combine-go');
    if (first) first.focus();
  }
  return { open, isOpen: () => !!state && !byId('modal-combine').hidden };
})();
if (typeof window !== 'undefined') window.CombineUI = CombineUI;
