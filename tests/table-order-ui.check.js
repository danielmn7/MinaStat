require('./support/headless');
// Moving a group to another place in its table: a Column table's column, a Grouped table's column
// group or row, by dragging the ⠿ on its heading or with Move left / Move right (Move up / Move down)
// in the heading's menu. Every analysis goes on comparing the same groups with the same P values;
// every graph of the table follows the table's new order (a graph's own order is replaced), each
// group keeping its colour; a log table follows; a combined table keeps the order through Update.
// Dragging groups into another order on a graph moves them in the table the same way.
// Real renderer, real right-clicks and drags, isolated profile.
// UI_EVIDENCE=<dir> writes captures of the steps.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const J = JSON.stringify;
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'table-order-'));
app.setPath('userData', temp); app.setPath('sessionData', temp);
app.on('window-all-closed', () => {});
const EVIDENCE = process.env.UI_EVIDENCE || '';
let win, pass = 0;
const run = (s) => win.webContents.executeJavaScript(s, true);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (name, ok) => { assert.ok(ok, name); console.log('PASS', name); pass++; };
async function until(test, name) {
  const end = Date.now() + 10000;
  while (!await run(test)) { if (Date.now() > end) throw Error('Timed out: ' + name); await pause(20); }
}
// Waits for what a move should cause, without throwing: the named check after it fails instead.
async function settle(test) { const end = Date.now() + 4000; while (!await run(test) && Date.now() < end) await pause(20); }
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const frames = () => run('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
const dbg = (method, params) => win.webContents.debugger.sendCommand(method, params);
const mouse = (type, p, extra = {}) => dbg('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount: 1, ...extra });
const centre = (selector) => run(`(() => { const e = document.querySelector(${J(selector)}); if (!e) return null; e.scrollIntoView({ block: 'center', inline: 'nearest' }); const r = e.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
async function click(selector, extra = {}) { const p = await centre(selector); if (!p) throw Error('Missing ' + selector); await mouse('mouseMoved', p, { button: 'none' }); await mouse('mousePressed', p, extra); await mouse('mouseReleased', p, extra); await frames(); }
async function capture(name) { if (!EVIDENCE) return; fs.mkdirSync(EVIDENCE, { recursive: true }); fs.writeFileSync(path.join(EVIDENCE, name + '.png'), (await win.webContents.capturePage()).toPNG()); }
const DATA_ROW = (id) => `.nav-item[data-view="data"][data-id="${id}"]`;
// The heading of a column or column group, and the title cell of a row, of the open table, by name.
const HEADING = (name) => `Array.from(document.querySelectorAll('thead th')).find((th) => { const i = th.querySelector('input.colname'); return !!i && i.value === ${J(name)}; })`;
const ROW = (name) => `Array.from(document.querySelectorAll('td.rowtitle')).find((td) => td.querySelector('input.titleinput').value === ${J(name)})`;
const tag = (expr, id) => run(`(() => { document.querySelectorAll('#${id}').forEach((n) => n.removeAttribute('id')); const n = ${expr}; if (!n) return false; n.id = ${J(id)}; return true; })()`);
// Right-click a heading's name (or a row title) and read its menu.
async function openMenu(expr, input) {
  if (!await tag(`(${expr}) && (${expr}).querySelector(${J(input)})`, 'menu-target')) return null;
  await click('#menu-target', { button: 'right' });
  await until(`!!document.querySelector('#ctx-menu')`, 'the heading menu');
  return run(`Array.from(document.querySelectorAll('#ctx-menu > .ctx-item')).map((n) => ({ label: n.textContent.trim(), disabled: n.getAttribute('aria-disabled') === 'true' }))`);
}
const pick = (label) => run(`(() => { const n = Array.from(document.querySelectorAll('#ctx-menu > .ctx-item')).find((x) => x.textContent.includes(${J(label)})); if (!n) return false; n.click(); return true; })()`);
const closeMenu = () => run(`(() => { const m = document.querySelector('#ctx-menu'); if (m) m.remove(); })()`);
// A whole drag from the page's own dragstart on a grip to the near half (before) or far half (after) of
// a target heading or row title, read between dragOver and drop. Returns what the drag carried.
async function drag(fromExpr, toExpr, side, rows, during) {
  if (!await tag(`(${fromExpr}) && (${fromExpr}).querySelector('.group-grip')`, 'drag-from') || !await tag(toExpr, 'drag-to')) return { missing: true };
  const a = await centre('#drag-from');
  const b = await run(`(() => { const r = document.querySelector('#drag-to').getBoundingClientRect(), f = ${side === 'after' ? 0.8 : 0.2};
    return ${rows ? '{ x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height * f) }' : '{ x: Math.round(r.x + r.width * f), y: Math.round(r.y + r.height / 2) }'}; })()`);
  await dbg('Input.setInterceptDrags', { enabled: true });
  const started = new Promise((resolve) => {
    const onMessage = (event, method, params) => { if (method === 'Input.dragIntercepted') { win.webContents.debugger.off('message', onMessage); resolve(params.data); } };
    win.webContents.debugger.on('message', onMessage);
    setTimeout(() => { win.webContents.debugger.off('message', onMessage); resolve(null); }, 4000);
  });
  await dbg('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x, y: a.y, button: 'none' });
  await dbg('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...a });
  for (let i = 1; i <= 4; i++) await dbg('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'left', buttons: 1, x: a.x + i * 4, y: a.y + i * 3 });
  const data = await started;
  let shown = null;
  if (data) {
    for (const type of ['dragEnter', 'dragOver']) await dbg('Input.dispatchDragEvent', { type, data, ...b });
    shown = await run(`(() => { const t = document.querySelector('#drag-to'); return { before: t.classList.contains('group-drop-before'), after: t.classList.contains('group-drop-after'), marked: document.querySelectorAll('.group-drop-before, .group-drop-after').length }; })()`);
    if (during) await during();
    await dbg('Input.dispatchDragEvent', { type: 'drop', data, ...b });
  }
  await dbg('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...b });
  await dbg('Input.setInterceptDrags', { enabled: false });
  await frames();
  // The debugger's drag leaves Chromium waiting for the pointer to settle: the next press would be dropped.
  await click('#navigator .nav-head > span');
  return { started: !!data, types: data ? data.items.map((i) => i.mimeType) : [], shown };
}

// A graph's Category order lists: open the graph, open its Order menu, drag one chip onto another.
const openGraph = async (id) => { await run(`document.querySelector('.nav-item[data-view="graph"][data-id=${J(id)}]').click()`); await until(`!!document.querySelector('#graph-canvas svg')`, 'graph ' + id); };
const CHIP = (heading, i) => `Array.from(document.querySelectorAll('#graph-order .ctrl-group')).find((g) => { const l = g.querySelector(':scope > label'); return !!l && l.textContent === ${J(heading)}; })?.querySelectorAll('.chip')[${i}]`;
async function dragChip(heading, from, to) {
  await click('#graph-order-trigger');
  await until(`document.querySelector('#graph-order').matches(':popover-open')`, 'the Order menu');
  if (!await tag(CHIP(heading, from), 'chip-from') || !await tag(CHIP(heading, to), 'chip-to')) return false;
  const a = await centre('#chip-from'), b = await centre('#chip-to');
  await dbg('Input.setInterceptDrags', { enabled: true });
  const started = new Promise((resolve) => {
    const onMessage = (event, method, params) => { if (method === 'Input.dragIntercepted') { win.webContents.debugger.off('message', onMessage); resolve(params.data); } };
    win.webContents.debugger.on('message', onMessage);
    setTimeout(() => { win.webContents.debugger.off('message', onMessage); resolve(null); }, 4000);
  });
  await dbg('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x, y: a.y, button: 'none' });
  await dbg('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...a });
  for (let i = 1; i <= 4; i++) await dbg('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'left', buttons: 1, x: a.x + i * 4, y: a.y + i * 3 });
  const data = await started;
  if (data) for (const type of ['dragEnter', 'dragOver', 'drop']) await dbg('Input.dispatchDragEvent', { type, data, ...b });
  await dbg('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...b });
  await dbg('Input.setInterceptDrags', { enabled: false });
  await frames();
  await click('#navigator .nav-head > span');
  return !!data;
}

// ---- fixture ----
const V = { A: [10, 12, 11, 9, 13, 11], B: [12, 13, 11, 14, 12, 13], C: [20, 22, 19, 23, 21, 24], D: [15, 17, 14, 18, 16, 19] };
const NAMES = ['A', 'B', 'C', 'D'];
const BEFORE = [10, 12, 11, 9, 13, 12], AFTER = [14, 15, 15, 12, 18, 16];
// Grouped: rows Male, Female, Old; groups Ctrl, Drug, Both; three replicates each.
const G = [[[5, 6, 7], [9, 10, 12], [6, 7, 9]], [[4, 5, 5], [8, 9, 9], [12, 14, 13]], [[6, 7, 7], [7, 9, 8], [10, 12, 11]]];
const rebuilt = (id, tableId, resultId, chartType, opts = {}) => ({ id, tableId, name: id, resultId, spec: { chartType, groups: [], rowNames: [], colNames: [], cells: [], opts, unavailable: 'to be rebuilt' } });
const COLOURS = { A: '#aa0000', B: '#bb0000', C: '#cc0000', D: '#dd0000' };
const fixture = { v: 30, counter: 80,
  tables: [
    { id: 't', type: 'column', name: 'Doses', columns: NAMES.map((name) => ({ name })), rows: V.A.map((_, i) => NAMES.map((n) => String(V[n][i]))) },
    { id: 't2', type: 'column', name: 'Pressure', columns: [{ name: 'Before' }, { name: 'After' }], rows: BEFORE.map((_, i) => [String(BEFORE[i]), String(AFTER[i])]) },
    { id: 'tg', type: 'grouped', name: 'Two-way', groupNames: ['Ctrl', 'Drug', 'Both'], nsub: 3, rowTitles: ['Male', 'Female', 'Old'], rows: G.map((row) => row.flat().map(String)) },
    { id: 'tl', type: 'column', name: 'log10 of Doses', logOf: { sourceTableId: 't', base: 'log10' }, columns: [], rows: [] },
    { id: 'tx', type: 'xy', name: 'Curve', columns: [{ name: 'X', role: 'x' }, { name: 'Y1', role: 'y' }, { name: 'Y2', role: 'y' }], rows: [['1', '2', '3'], ['2', '4', '5']] },
    { id: 's1', type: 'column', name: 'Exp 1', columns: [{ name: 'Sham' }, { name: 'MI' }], rows: [['1', '4'], ['2', '5']] },
    { id: 's2', type: 'column', name: 'Exp 2', columns: [{ name: 'Rescue' }], rows: [['7'], ['8']] },
    { id: 'cmb', type: 'column', name: 'Combined', columns: [{ name: 'Sham' }, { name: 'MI' }, { name: 'Rescue' }], rows: [['1', '4', '7'], ['2', '5', '8']],
      combinedFrom: { sources: [{ tableId: 's1', name: 'Exp 1', columns: ['Sham', 'MI'], cells: [['1', '2'], ['4', '5']] }, { tableId: 's2', name: 'Exp 2', columns: ['Rescue'], cells: [['7', '8']] }],
        arrangement: 'side', sameNames: 'separate', xAxis: 'groups', names: {}, order: null, at: '2026-12-01' } }],
  results: [
    { id: 'r1', name: 'One-way ANOVA', tableId: 't', kind: 'anova', spec: { kind: 'anova', posthoc: 'dunnett', control: 1 }, graphId: 'g1' },
    { id: 'r2', name: 't test: A vs C', tableId: 't', kind: 'unpaired-t', spec: { kind: 'unpaired-t', alternative: 'less', welch: true, pair: [0, 2] }, graphId: 'g2' },
    { id: 'r3', name: 't test', tableId: 't2', kind: 'unpaired-t', spec: { kind: 'unpaired-t', alternative: 'greater', welch: true }, graphId: 'g3' },
    { id: 'r4', name: 'Multiple t tests', tableId: 'tg', kind: 'multi-t', spec: { kind: 'multi-t', test: 'welch', correction: 'holm-sidak' }, graphId: 'g4' },
    { id: 'r5', name: 'Two-way ANOVA', tableId: 'tg', kind: 'twoway', spec: { kind: 'twoway', rowFactor: 'Sex', colFactor: 'Treatment', phmethod: 'dunnett', phdir: 'colsWithinRow', phcontrol: 1, phfamily: 'each' }, graphId: 'g5' },
    { id: 'r6', name: 'Two-way ANOVA (2)', tableId: 'tg', kind: 'twoway', spec: { kind: 'twoway', rowFactor: 'Sex', colFactor: 'Treatment', phmethod: 'dunnett', phdir: 'rowsWithinCol', phcontrol: 2, phfamily: 'each' }, graphId: 'g6' }],
  graphs: [
    // The table's own graph, put in its own order on the graph (D, C, B, A), each group in its own colour.
    { id: 'g0', tableId: 't', name: 'Doses graph', spec: { chartType: 'bar', groups: ['D', 'C', 'B', 'A'].map((n) => ({ name: n, values: V[n] })), opts: { colors: ['D', 'C', 'B', 'A'].map((n) => COLOURS[n]) } } },
    rebuilt('g1', 't', 'r1', 'bar', { colors: NAMES.map((n) => COLOURS[n]) }), rebuilt('g2', 't', 'r2', 'bar'), rebuilt('g3', 't2', 'r3', 'bar'),
    rebuilt('g4', 'tg', 'r4', 'grouped', { colors: ['#110000', '#220000', '#330000'] }), rebuilt('g5', 'tg', 'r5', 'grouped'), rebuilt('g6', 'tg', 'r6', 'grouped')],
  active: { view: 'data', id: 't' } };

const table = (s, id) => s.tables.find((t) => t.id === id);
const graph = (s, id) => s.graphs.find((g) => g.id === id);
const result = (s, id) => s.results.find((r) => r.id === id);
const names = (s, id) => table(s, id).columns.map((c) => c.name);
const groupsOf = (s, id) => graph(s, id).spec.groups.map((g) => g.name);
const colourOf = (s, id) => { const sp = graph(s, id).spec; return Object.fromEntries(sp.groups.map((g, i) => [g.name, sp.opts.colors[i]])); };
// The comparisons a graph's brackets show, by name, with their P values: the same set means the same analysis.
const brackets = (s, id) => J((graph(s, id).spec.opts.sig || []).map((b) => [b.name, b.p]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1])));
// Same comparisons, and P values equal to rounding: a move changes the order in which sums are added.
const sameP = (a, b) => { a = JSON.parse(a); b = JSON.parse(b); return a.length === b.length && a.every((x, k) => x[0] === b[k][0] && Math.abs(x[1] - b[k][1]) <= 1e-9 * (1 + Math.abs(b[k][1]))); };
const watchdog = setTimeout(() => { console.error('Table order watchdog'); app.exit(1); }, 240000);

app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: { contextIsolation: true, spellcheck: false, backgroundThrottling: false } });
  const errors = []; win.webContents.on('console-message', (d) => { if (d.level === 'error') errors.push(d.message); });
  await win.loadFile(path.join(__dirname, '..', 'index.html')); win.webContents.debugger.attach('1.3');
  win.setContentSize(1440, 1000); await until('innerWidth===1440', 'viewport');
  check('the project loads', await run(`window.StatLab.loadStateJSON(${J(J(fixture))})`));
  let s = await state();
  await click(DATA_ROW('t')); await until(`!!document.querySelector('thead input.colname')`, 'the Doses table');
  await capture('01-column-table');
  const was = { g1: brackets(s, 'g1'), g2: brackets(s, 'g2'), g3: brackets(s, 'g3'), g4: brackets(s, 'g4'), g5: brackets(s, 'g5'), g6: brackets(s, 'g6') };
  check('before any move: the analyses compute their comparisons, and the table graph keeps its own order and colours',
    JSON.parse(was.g1).length === 3 && JSON.parse(was.g2).length === 1 && JSON.parse(was.g3).length === 1 && JSON.parse(was.g4).length === 3 &&
    JSON.parse(was.g5).length > 0 && JSON.parse(was.g6).length > 0 && J(groupsOf(s, 'g0')) === J(['D', 'C', 'B', 'A']) && J(colourOf(s, 'g0')) === J({ D: '#dd0000', C: '#cc0000', B: '#bb0000', A: '#aa0000' }));

  // ---- every movable heading has the ⠿, with its tooltip ----
  const grips = await run(`Array.from(document.querySelectorAll('.sheet thead th')).filter((th) => th.querySelector('input.colname')).map((th) => { const g = th.querySelector('.group-grip'); return g ? { tip: g.dataset.uiTip || '', title: g.getAttribute('title'), draggable: g.getAttribute('draggable') } : null; })`);
  check('every group heading of a Column table has a ⠿ to drag (the # and Sample ID headings have none), with an instant tooltip saying what dragging does and where the menu is',
    grips.length === 4 && await run(`document.querySelectorAll('.sheet thead .group-grip').length === 4`) && grips.every((g) => g && g.draggable === 'true' && g.title === null && /^Move column: drag it left or right/.test(g.tip) && /Move left \/ Move right/.test(g.tip)));

  // ---- the heading menu: Move left / Move right ----
  let items = await openMenu(HEADING('A'), 'input.colname');
  await capture('02-heading-menu');
  check('the first heading\'s menu has Move left (unavailable: it is first) and Move right, between Rename and Delete',
    !!items && J(items.map((i) => i.label)) === J(['✎ Rename', '← Move left', '→ Move right', '🗑 Delete column']) && items[1].disabled && !items[2].disabled);
  await pick('Move right');
  await settle(`window.StatLabApp.tables[0].columns[1].name === 'A'`);
  s = await state();
  check('Move right puts the column one place to the right, with its values', J(names(s, 't')) === J(['B', 'A', 'C', 'D']) &&
    J(table(s, 't').rows.map((r) => r[1])) === J(V.A.map(String)) && await run(`(${HEADING('A')}).cellIndex === 3`));
  check('every analysis still compares the same columns, with the same P values (Dunnett against B; A vs C, one-tailed)',
    sameP(brackets(s, 'g1'), was.g1) && sameP(brackets(s, 'g2'), was.g2) && result(s, 'r1').spec.control === 0 && J(result(s, 'r2').spec.pair) === J([1, 2]));
  check('every graph of the table follows the table\'s order, its own order replaced, each group keeping its colour',
    J(groupsOf(s, 'g0')) === J(['B', 'A', 'C', 'D']) && J(groupsOf(s, 'g1')) === J(['B', 'A', 'C', 'D']) && J(groupsOf(s, 'g2')) === J(['B', 'A', 'C', 'D']) &&
    J(colourOf(s, 'g0')) === J({ B: '#bb0000', A: '#aa0000', C: '#cc0000', D: '#dd0000' }) && J(colourOf(s, 'g1')) === J({ B: '#bb0000', A: '#aa0000', C: '#cc0000', D: '#dd0000' }));
  check('its log table follows the new order, with the columns\' ids', J(names(s, 'tl')) === J(['B', 'A', 'C', 'D']) &&
    J(table(s, 'tl').columns.map((c) => c.id)) === J(table(s, 't').columns.map((c) => c.id)));
  items = await openMenu(HEADING('D'), 'input.colname');
  check('the last heading\'s Move right is unavailable', !!items && items[2].label === '→ Move right' && items[2].disabled && !items[1].disabled);
  await closeMenu();

  // ---- dragging the ⠿ onto another heading ----
  let d = await drag(HEADING('D'), HEADING('B'), 'before', false, () => capture('03-drag-drop-line'));
  check('dragging a ⠿ carries the table\'s own drag type, and a line shows on the near side of the heading it will go before',
    d.started && J(d.types) === J(['application/x-statlab-group']) && d.shown && d.shown.before && !d.shown.after && d.shown.marked === 1);
  await settle(`window.StatLabApp.tables[0].columns[0].name === 'D'`);
  s = await state();
  check('dropping it there moves the column, and nothing is left marked', J(names(s, 't')) === J(['D', 'B', 'A', 'C']) &&
    await run(`document.querySelectorAll('.group-drop-before, .group-drop-after, .group-dragging').length === 0`));
  check('the analyses and graphs follow again', sameP(brackets(s, 'g1'), was.g1) && sameP(brackets(s, 'g2'), was.g2) && J(groupsOf(s, 'g0')) === J(['D', 'B', 'A', 'C']) &&
    J(colourOf(s, 'g0')) === J({ D: '#dd0000', B: '#bb0000', A: '#aa0000', C: '#cc0000' }) && result(s, 'r1').spec.control === 1);
  d = await drag(HEADING('D'), HEADING('C'), 'after', false);
  await settle(`window.StatLabApp.tables[0].columns[3].name === 'D'`);
  s = await state();
  check('dropped on the far half of the last heading, it goes last', d.shown && d.shown.after && J(names(s, 't')) === J(['B', 'A', 'C', 'D']));
  d = await drag(HEADING('A'), HEADING('A'), 'after', false);
  s = await state();
  check('dropped on itself, nothing moves', J(names(s, 't')) === J(['B', 'A', 'C', 'D']));

  // ---- an unpaired t test of two columns keeps its direction ----
  await click(DATA_ROW('t2')); await until(`!!(${HEADING('After')})`, 'the Pressure table');
  d = await drag(HEADING('After'), HEADING('Before'), 'before', false);
  await settle(`window.StatLabApp.tables.find((t) => t.id === 't2').columns[0].name === 'After'`);
  s = await state();
  check('a one-tailed t test of a two-column table still tests Before against After, with the same P value', J(result(s, 'r3').spec.pair) === J([1, 0]) && sameP(brackets(s, 'g3'), was.g3));

  // ---- tables whose columns have roles by place, or follow another table, show no ⠿ ----
  await click(DATA_ROW('tx')); await until(`!!(${HEADING('Y2')})`, 'the XY table');
  items = await openMenu(HEADING('Y1'), 'input.colname');
  check('an XY table offers no ⠿ and no Move items', await run(`document.querySelectorAll('.group-grip').length === 0`) && !!items && !items.some((i) => /Move/.test(i.label)));
  await closeMenu();
  await click(DATA_ROW('tl')); await until(`!!(${HEADING('B')})`, 'the log table');
  check('a log table offers no ⠿: its columns follow its original', await run(`document.querySelectorAll('.group-grip').length === 0`));

  // ---- a combined table keeps the new order through Update ----
  await click(DATA_ROW('cmb')); await until(`!!(${HEADING('Rescue')})`, 'the combined table');
  await openMenu(HEADING('Rescue'), 'input.colname'); await pick('Move left');
  await settle(`window.StatLabApp.tables.find((t) => t.id === 'cmb').columns[1].name === 'Rescue'`);
  s = await state();
  const combined = await run(`(() => { const t = window.StatLabApp.tables.find((x) => x.id === 'cmb'); return { order: t.combinedFrom.order, edits: CombineData.handEdits(t.combinedFrom, t).edits, built: CombineData.build(t.combinedFrom, t.combinedFrom.sources).columns.map((c) => c.name) }; })()`);
  check('a combined table\'s record takes the new order: Update from sources keeps it and does not count the move as an edit',
    J(names(s, 'cmb')) === J(['Sham', 'Rescue', 'MI']) && J(combined.order) === J(['c|s1|Sham', 'c|s2|Rescue', 'c|s1|MI']) && combined.edits.length === 0 && J(combined.built) === J(['Sham', 'Rescue', 'MI']));

  // ---- a Grouped table: column groups ----
  await click(DATA_ROW('tg')); await until(`!!(${HEADING('Both')})`, 'the Grouped table');
  await capture('04-grouped-table');
  check('every column group heading and every row title of a Grouped table has a ⠿',
    await run(`document.querySelectorAll('thead th.has-grip .group-grip').length === 3 && document.querySelectorAll('td.rowtitle .group-grip').length === window.StatLabApp.tables.find((t) => t.id === 'tg').rows.length`));
  items = await openMenu(HEADING('Drug'), 'input.colname');
  check('a column group\'s menu has Move left and Move right', !!items && J(items.slice(0, 3).map((i) => i.label)) === J(['✎ Rename', '← Move left', '→ Move right']) && !items[1].disabled && !items[2].disabled);
  await closeMenu();
  d = await drag(HEADING('Both'), HEADING('Ctrl'), 'before', false);
  await settle(`window.StatLabApp.tables.find((t) => t.id === 'tg').groupNames[0] === 'Both'`);
  s = await state();
  const tg = table(s, 'tg');
  check('dragging a column group moves it with its replicate subcolumns', J(tg.groupNames) === J(['Both', 'Ctrl', 'Drug']) &&
    J(tg.rows[0].slice(0, 9)) === J(G[0][2].concat(G[0][0], G[0][1]).map(String)));
  check('the multiple t tests still compare Ctrl with Drug in every row (their default list is written out), with the same P values',
    J(result(s, 'r4').spec.comparisons) === J([[0, 1, 2], [1, 1, 2], [2, 1, 2]]) && sameP(brackets(s, 'g4'), was.g4));
  check('the two-way ANOVA\'s Dunnett control is still Drug, with the same P values', result(s, 'r5').spec.phcontrol === 2 && sameP(brackets(s, 'g5'), was.g5) && sameP(brackets(s, 'g6'), was.g6));
  check('the grouped graphs show the series in the new order, each keeping its colour',
    J(graph(s, 'g4').spec.colNames) === J(['Both', 'Ctrl', 'Drug']) && J(graph(s, 'g4').spec.opts.colors.slice(0, 3)) === J(['#330000', '#110000', '#220000']) && J(graph(s, 'g5').spec.colNames) === J(['Both', 'Ctrl', 'Drug']));

  // ---- a Grouped table: rows ----
  items = await openMenu(ROW('Old'), 'input.titleinput');
  await capture('05-row-menu');
  check('a row title\'s menu has Move up and Move down (unavailable: Old is the last row)', !!items && J(items.map((i) => i.label)) === J(['↑ Move up', '↓ Move down']) && !items[0].disabled && items[1].disabled);
  await pick('Move up');
  await settle(`window.StatLabApp.tables.find((t) => t.id === 'tg').rowTitles[1] === 'Old'`);
  s = await state();
  check('Move up puts the row one place up, with its values', J(table(s, 'tg').rowTitles.slice(0, 3)) === J(['Male', 'Old', 'Female']) && J(table(s, 'tg').rows[1].slice(3, 6)) === J(G[2][0].map(String)));
  check('the analyses still compare the same rows and groups, with the same P values (the two-way control row is still Old)',
    J(result(s, 'r4').spec.comparisons) === J([[0, 1, 2], [2, 1, 2], [1, 1, 2]]) && sameP(brackets(s, 'g4'), was.g4) && result(s, 'r6').spec.phcontrol === 1 && sameP(brackets(s, 'g6'), was.g6) && sameP(brackets(s, 'g5'), was.g5));
  check('the grouped graphs show the rows in the new order', J(graph(s, 'g4').spec.rowNames) === J(['Male', 'Old', 'Female']) && J(graph(s, 'g6').spec.rowNames) === J(['Male', 'Old', 'Female']));
  d = await drag(ROW('Male'), ROW('Female'), 'after', true);
  await settle(`window.StatLabApp.tables.find((t) => t.id === 'tg').rowTitles[2] === 'Male'`);
  s = await state();
  check('dragging a row\'s ⠿ below another row moves it there, with the line on that row\'s lower edge', d.shown && d.shown.after &&
    J(table(s, 'tg').rowTitles.slice(0, 3)) === J(['Old', 'Female', 'Male']) && sameP(brackets(s, 'g4'), was.g4) && sameP(brackets(s, 'g6'), was.g6));

  // ---- an order given on a graph is the table's order: the table takes it and every graph follows ----
  await openGraph('g1');
  check('a graph\'s Order menu says that dragging also moves the groups in the table', await run(`(() => { const n = document.querySelector('#graph-order-note'); return !!n && /also moves the groups in the table; every graph of the table follows/.test(n.textContent); })()`));
  let dragged = await dragChip('Category order — drag', 3, 0);
  await settle(`window.StatLabApp.tables[0].columns[0].name === 'D'`);
  s = await state();
  check('dragging a group on a graph moves it in the table too', dragged && J(names(s, 't')) === J(['D', 'B', 'A', 'C']));
  check('every other graph of the table follows, each group keeping its colour, and the analyses keep their P values',
    J(groupsOf(s, 'g1')) === J(['D', 'B', 'A', 'C']) && J(groupsOf(s, 'g0')) === J(['D', 'B', 'A', 'C']) && J(groupsOf(s, 'g2')) === J(['D', 'B', 'A', 'C']) &&
    J(colourOf(s, 'g0')) === J({ D: '#dd0000', B: '#bb0000', A: '#aa0000', C: '#cc0000' }) && J(colourOf(s, 'g1')) === J({ D: '#dd0000', B: '#bb0000', A: '#aa0000', C: '#cc0000' }) &&
    sameP(brackets(s, 'g1'), was.g1) && sameP(brackets(s, 'g2'), was.g2) && J(names(s, 'tl')) === J(['D', 'B', 'A', 'C']));
  await openGraph('g4');
  dragged = await dragChip('Series order — drag', 0, 2);
  await settle(`window.StatLabApp.tables.find((t) => t.id === 'tg').groupNames[2] === 'Both'`);
  s = await state();
  check('dragging a series of a grouped graph moves its column group in the table, and the other grouped graphs follow',
    dragged && J(table(s, 'tg').groupNames) === J(['Ctrl', 'Drug', 'Both']) && J(graph(s, 'g5').spec.colNames) === J(['Ctrl', 'Drug', 'Both']) &&
    J(graph(s, 'g4').spec.opts.colors.slice(0, 3)) === J(['#110000', '#220000', '#330000']) && sameP(brackets(s, 'g4'), was.g4) && sameP(brackets(s, 'g5'), was.g5));
  await openGraph('g4');
  dragged = await dragChip('Row order — drag', 2, 0);
  await settle(`window.StatLabApp.tables.find((t) => t.id === 'tg').rowTitles[0] === 'Male'`);
  s = await state();
  check('dragging a row of a grouped graph moves the row in the table, and the analyses keep their P values',
    dragged && J(table(s, 'tg').rowTitles.slice(0, 3)) === J(['Male', 'Old', 'Female']) && J(graph(s, 'g6').spec.rowNames) === J(['Male', 'Old', 'Female']) &&
    sameP(brackets(s, 'g4'), was.g4) && sameP(brackets(s, 'g6'), was.g6) && result(s, 'r6').spec.phcontrol === 1);

  // ---- saved with the project ----
  const saved = await run('window.StatLab.getStateJSON()');
  check('the new order is saved and comes back unchanged', await run(`window.StatLab.loadStateJSON(${J(saved)})`) && await run('window.StatLab.getStateJSON()') === saved &&
    JSON.parse(saved).v === 30 && J(JSON.parse(saved).tables.find((t) => t.id === 'tg').groupNames) === J(['Ctrl', 'Drug', 'Both']));

  check('no page errors', errors.length === 0);
  console.log(pass + ' table order checks passed');
  clearTimeout(watchdog); fs.rmSync(temp, { recursive: true, force: true }); app.exit(0);
}).catch((error) => { console.error(error && error.stack || error); app.exit(1); });
