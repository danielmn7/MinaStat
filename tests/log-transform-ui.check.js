require('./support/headless'); // keep Electron test windows off the screen
// Log transform (decision: .hermes/verification/task1-log-transform/log-transform-decision.md): a new
// table holding the logarithm of each value of a table, drawn first inside that table's branch in the
// sidebar. It follows its original (values, names, type) and cannot be edited itself; deleting the
// original deletes it. Real renderer, real clicks and keys.
// STATLAB_SCREENSHOTS=<folder> also writes the menu, the dialogs, a log table and the sidebar.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const T = require('../js/stats-tests.js');

const root = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-log-transform-'));
app.setPath('userData', temp);
app.setPath('sessionData', temp);
const shots = process.env.STATLAB_SCREENSHOTS || '';

let win, pass = 0;
const failures = [];
const J = (v) => String(JSON.stringify(v)).replace(/</g, '\\u003c');
const run = (code) => win.webContents.executeJavaScript(code, true);
const dbg = (method, params) => win.webContents.debugger.sendCommand(method, params);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
// A failed check is listed and the run goes on, so one run names every check a fault breaks.
function ok(name, value) { if (value) { console.log('PASS', name); pass++; } else { console.log('FAIL', name); failures.push(name); } }
function equal(name, actual, expected) {
  try { assert.deepStrictEqual(actual, expected); ok(name, true); }
  catch (e) { ok(name, false); console.log('  actual  ', J(actual)); console.log('  expected', J(expected)); }
}
// Logarithms computed here and in the renderer may differ in the last bit; compare to 1e-12.
const close = (a, b) => Array.isArray(a) ? Array.isArray(b) && a.length === b.length && a.every((x, i) => close(x, b[i]))
  : a === '' || b === '' ? a === b : Math.abs(Number(a) - Number(b)) < 1e-12;
async function shot(name) {
  if (!shots) return;
  fs.mkdirSync(shots, { recursive: true });
  await delay(200);
  fs.writeFileSync(path.join(shots, name + '.png'), (await win.webContents.capturePage()).toPNG());
}
// Waits never throw: the named check that follows reports what did not happen.
async function until(code, ms = 8000) { const end = Date.now() + ms; for (;;) { if (await run(code).catch(() => false)) return true; if (Date.now() > end) return false; await delay(60); } }
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const load = (project) => run(`window.StatLab.loadStateJSON(${J(JSON.stringify(project))})`);
const toast = () => run("(()=>{const t=document.querySelector('#toast');return t.hidden?'':t.textContent;})()");
const active = () => run('window.StatLabApp.active && window.StatLabApp.active.view + ":" + window.StatLabApp.active.id');
const NAV = (id) => `#navigator .nav-item[data-view="data"][data-id="${id}"]`;
const CELL = (r, c) => `#content td.dcell[data-r="${r}"][data-c="${c}"]`;
async function click(selector, opts = {}) {
  const p = await run(`(()=>{const n=document.querySelectorAll(${J(selector)})[${opts.index || 0}];if(!n)return {error:'Missing '+${J(selector)}};n.scrollIntoView({block:'nearest'});const r=n.getBoundingClientRect();
    if(!r.width||!r.height)return {error:'Hidden '+${J(selector)}};return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()`);
  if (p.error) { console.log('  (click)', p.error); return p.error; }
  const button = opts.button || 'left';
  await dbg('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'none', ...p });
  for (let clickCount = 1; clickCount <= (opts.count || 1); clickCount++) {
    await dbg('Input.dispatchMouseEvent', { type: 'mousePressed', button, clickCount, ...p });
    await dbg('Input.dispatchMouseEvent', { type: 'mouseReleased', button, clickCount, ...p });
  }
  await delay(80);
  return null;
}
async function key(name, code) {
  await dbg('Input.dispatchKeyEvent', { type: 'keyDown', key: name, windowsVirtualKeyCode: code, ...(name === 'Enter' ? { text: '\r' } : {}) });
  await dbg('Input.dispatchKeyEvent', { type: 'keyUp', key: name, windowsVirtualKeyCode: code });
  await delay(60);
}
async function typeText(text) {
  for (const ch of text) {
    await dbg('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch });
    await dbg('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });
  }
  await delay(60);
}
const menu = () => run(`Array.from(document.querySelectorAll('#ctx-menu .ctx-item, #ctx-menu .ctx-sep'), (n) => n.classList.contains('ctx-sep') ? '---'
  : n.textContent + (n.getAttribute('aria-disabled') === 'true' ? ' [off: ' + n.title + ']' : ''))`);
const rightClick = async (selector) => { const e = await click(selector, { button: 'right' }); await until("!!document.querySelector('#ctx-menu')", 3000); return e; };
const closeMenu = () => run("(()=>{const m=document.querySelector('#ctx-menu');if(m)m.remove();})()");
async function menuPick(label) {
  const i = await run(`Array.from(document.querySelectorAll('#ctx-menu .ctx-item')).findIndex((n) => n.textContent === ${J(label)})`);
  if (i < 0) { console.log('  (menu) missing', label); return 'missing'; }
  return click('#ctx-menu .ctx-item', { index: i });
}
const dialogOpen = () => until("!document.querySelector('#modal-log-transform').hidden", 3000);
const dlg = () => run(`(() => { const m = document.querySelector('#modal-log-transform'), q = (s) => document.querySelector(s);
  return { open: !m.hidden, sub: q('#log-sub').textContent, base: (q('#log-bases input:checked') || {}).value, bases: Array.from(document.querySelectorAll('#log-bases input'), (i) => i.value),
    name: (q('#log-name') || {}).value, head: Array.from(document.querySelectorAll('#log-preview th'), (n) => n.textContent),
    preview: Array.from(document.querySelectorAll('#log-preview tbody tr'), (tr) => Array.from(tr.children, (td) => td.textContent)),
    skipped: (q('#log-skipped') || {}).textContent || '', axes: Array.from(document.querySelectorAll('#log-axes input'), (i) => i.value + ':' + i.checked),
    noAxes: !!q('#log-axes-none'), create: !!q('#log-create') && !q('#log-create').disabled }; })()`);
const tableOf = (id) => run(`(() => { const t = window.StatLabApp.tables.find((x) => x.id === ${J(id)}); return t ? { id: t.id, name: t.name, type: t.type, logOf: t.logOf || null, rows: t.rows,
  columns: (t.columns || []).map((c) => c.name), groupNames: t.groupNames, nsub: t.nsub, rowTitles: t.rowTitles } : null; })()`);
const logIds = (src) => run(`window.StatLabApp.tables.filter((t) => t.logOf && t.logOf.sourceTableId === ${J(src)}).map((t) => t.id)`);
const nested = (src) => run(`Array.from(document.querySelectorAll('#nav-tables li.nav-branch[data-table-id="${src}"] > ul.nav-children > li.nav-branch-nested'), (n) => n.dataset.tableId)`);
const resultText = (tableId, kind) => run(`(() => { const r = window.StatLabApp.results.find((x) => x.tableId === ${J(tableId)} && x.kind === ${J(kind)}); return r && r.html ? r.html.textContent : ''; })()`);
const log10s = (rows, c) => rows.map((r) => (r[c] === '' ? '' : Math.log10(Number(r[c]))));

const IL6 = { Vehicle: [6.65, 8.22, 27.05, 9.28, 18.08, 13.55, 7.12, 5.8], 'Drug A': [7.26, 15.39, 15.49, 16, 5.2, 12.05, 11.91, 20.56],
  'Drug B': [28.28, 37.75, 18.41, 20.05, 33.94, 30.13, 46.06, 26.96] };
const rowsOf = (groups) => { const cols = Object.values(groups), n = Math.max(...cols.map((c) => c.length)); return Array.from({ length: n }, (_, r) => cols.map((c) => (c[r] == null ? '' : String(c[r])))); };
const column = (id, name, groups) => ({ id, type: 'column', name, columns: Object.keys(groups).map((n) => ({ name: n, role: 'group' })), rows: rowsOf(groups) });
function project() {
  return { v: 29, counter: 1,
    tables: [column('t1', 'IL-6 level', IL6), column('t2', 'Titer', { Saline: [12, 30, 0, 45, 22], Drug: [5, 8, 11, 4, -0.4] }),
      { id: 't3', type: 'grouped', name: 'Body weight', groupNames: ['WT', 'KO'], nsub: 2, rowTitles: ['Day 1', 'Day 3'], rows: [['10', '12', '20', '22'], ['14', '16', '30', '0']] },
      { id: 't4', type: 'xy', name: 'Dose response', columns: [{ name: 'Dose', role: 'x' }, { name: 'Response', role: 'y' }], rows: [['0.1', '5'], ['1', '50'], ['10', '500'], ['100', '4000']] },
      { id: 't5', type: 'survival', name: 'Survival', columns: [{ name: 'Time', role: 'time' }, { name: 'Status', role: 'event' }, { name: 'Group', role: 'group' }], rows: [['3', '1', 'WT'], ['5', '0', 'KO']] }],
    results: [{ id: 'r1', name: 'Descriptive statistics', tableId: 't1', kind: 'descriptive', spec: { kind: 'descriptive' } }],
    graphs: [{ id: 'g1', tableId: 't1', name: 'IL-6 level', spec: { chartType: 'dot', groups: Object.entries(IL6).map(([name, values]) => ({ name, values })), opts: { yLabel: 'IL-6 (pg/mL)' } } }],
    active: { view: 'data', id: 't1' }, navigator: { collapsed: [] } };
}

async function exercise() {
  const pageErrors = [];
  win.webContents.on('console-message', (details) => { if (details.level === 'error') pageErrors.push(details.message); });
  await win.loadFile(path.join(root, 'index.html'));
  win.webContents.debugger.attach('1.3');
  await run('void (window.__confirms = [], window.confirm = (m) => { window.__confirms.push(String(m)); return true; })');
  ok('the fixture project loads', await load(project()));

  // ---- right-click → Log transform… ----
  await rightClick(NAV('t1'));
  equal('right-click on a table: Log transform… comes after Combine with…, and nothing else moved', await menu(),
    ['Open', '✎ Rename…', '▤ File under figure…', '⧉ Combine with…', '㏒ Log transform…', '---', '🗑 Delete table & related']);
  await shot('01-menu');
  await menuPick('㏒ Log transform…');
  await dialogOpen();
  let d = await dlg();
  ok('the dialog opens for that table, saying it is not changed and nothing is made until Create table',
    d.open && d.sub === 'Makes a new table holding the logarithm of each value in IL-6 level. IL-6 level is not changed, and nothing is made until you press Create table.');
  equal('it offers log10 (chosen), ln and log2, and suggests the name "IL-6 level (log10)"', [d.bases, d.base, d.name], [['log10', 'ln', 'log2'], 'log10', 'IL-6 level (log10)']);
  equal('the preview shows the first rows, each value with its logarithm', [d.head, d.preview.length, d.preview[0]],
    [['#', 'Vehicle', 'Drug A', 'Drug B'], 3, ['1'].concat(rowsOf(IL6)[0].map((v) => `${v} → ${Math.log10(Number(v)).toFixed(4)}`))]);
  ok('no warning when every value has a logarithm, and Create table is available', d.skipped === '' && d.axes.length === 0 && d.create);
  await shot('02-dialog');
  await click('#log-bases input[value="ln"]');
  d = await dlg();
  ok('choosing ln changes the suggested name and the preview', d.base === 'ln' && d.name === 'IL-6 level (ln)' && d.preview[0][1] === `6.65 → ${Math.log(6.65).toFixed(4)}`);
  await click('#log-bases input[value="log10"]');
  ok('and back to log10', (await dlg()).name === 'IL-6 level (log10)');
  await click('#log-create');
  await until("document.querySelector('#modal-log-transform').hidden && window.StatLabApp.tables.some((t) => t.logOf)");
  const kid = (await logIds('t1'))[0];
  let k = await tableOf(kid);
  ok('Create table makes the log table with its record', !!k && k.name === 'IL-6 level (log10)' && J(k.logOf) === J({ sourceTableId: 't1', base: 'log10' }));
  ok('its values are the log10 of each value of the original', !!k && close(k.rows, rowsOf(IL6).map((r) => r.map((v) => Math.log10(Number(v))))));
  ok('it opens, and the toast says the original is not changed', await active() === 'data:' + kid && (await toast()).startsWith('Made “IL-6 level (log10)” under IL-6 level. IL-6 level is not changed.'));
  equal('it comes right after its original in the table list', await run('window.StatLabApp.tables.map((t) => t.id)'), ['t1', kid, 't2', 't3', 't4', 't5']);

  // ---- the sidebar ----
  const navNow = () => run(`(() => { const p = document.querySelector('#nav-tables > li.nav-branch[data-table-id="t1"]'), first = p && p.querySelector(':scope > ul.nav-children > li');
    const item = document.querySelector('${NAV(kid)}');
    return { top: Array.from(document.querySelectorAll('#nav-tables > li.nav-branch'), (n) => n.dataset.tableId), first: first ? first.dataset.tableId || first.dataset.view : null,
      label: item ? item.querySelector('.nav-label').textContent : null, title: item ? item.title : '', count: (p.querySelector(':scope > .nav-table-row .nav-count') || {}).textContent }; })()`);
  let n = await navNow();
  equal('the log table is drawn inside its original\'s branch, first, above Results and Graphs, and not at the top level',
    [n.top, await nested('t1'), n.first], [['t1', 't2', 't3', 't4', 't5'], [kid], kid]);
  ok('it is labelled by its transform, with its full name on hover', n.label === 'log10' && n.title.startsWith('IL-6 level (log10)'));
  ok('the original\'s count includes it', n.count === '3');

  // ---- the log table's view: read-only, says what it follows ----
  const view = () => run(`(() => ({ banner: (document.querySelector('#log-banner') || {}).textContent || '', open: !!document.querySelector('#log-open-source'),
    tools: !!document.querySelector('#content .grid-tools'), note: (document.querySelector('#log-ro-note') || {}).textContent || '',
    typeOff: document.querySelector('#content .view-actions select').disabled, namesRo: Array.from(document.querySelectorAll('#content thead .colname'), (i) => i.readOnly),
    coldel: document.querySelectorAll('#content .coldel').length, cells: Array.from(document.querySelectorAll('#content tbody tr:first-child td.dcell:not(.sampleid)'), (td) => td.textContent),
    skipped: (document.querySelector('#log-banner-skipped') || {}).textContent || '' }))()`);
  let v = await view();
  ok('the log table says what it holds and that it follows its original, and offers to open it',
    v.banner.includes('log₁₀ of each value in IL-6 level.') && v.banner.includes('This table follows IL-6 level: change a value there and its logarithm changes here') && v.open);
  ok('its sheet cannot be edited: no editing tools, a note saying where to edit, Type and column names locked',
    !v.tools && v.note.startsWith('Values follow IL-6 level, so this sheet cannot be edited here. To change a value, edit IL-6 level.') && v.typeOff && v.namesRo.length === 3 && v.namesRo.every(Boolean) && v.coldel === 0);
  equal('its cells show 4 decimals', v.cells, rowsOf(IL6)[0].map((x) => Math.log10(Number(x)).toFixed(4)));
  await shot('03-log-table');
  const rowsBefore = J((await tableOf(kid)).rows);
  await click(CELL(0, 0)); await typeText('5');
  const refused = await toast();
  await click(CELL(1, 1), { count: 2 });
  const editor = await run("!!document.querySelector('#content input.celledit')");
  await click(CELL(2, 2)); await key('Delete', 46);
  await run(`(() => { const d = new DataTransfer(); d.setData('text/plain', '1\\t2\\n3\\t4'); document.querySelector('#content .sheet-wrap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`);
  await click(CELL(3, 0));
  ok('typing, double-click, Delete and paste change nothing in the log table, and say where to edit',
    J((await tableOf(kid)).rows) === rowsBefore && !editor && refused.startsWith('This table follows IL-6 level. To change a value, edit IL-6 level.'));
  const lastRow = (await tableOf(kid)).rows.length - 1;
  await click(CELL(lastRow, 0)); await key('Enter', 13);
  await run("(() => { document.querySelector('#content .sheet-wrap').dispatchEvent(new ClipboardEvent('cut', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })); })()");
  ok('Enter on the last row adds no row, and cut leaves the values in place', (await tableOf(kid)).rows.length === lastRow + 1 && J((await tableOf(kid)).rows) === rowsBefore);
  await rightClick(CELL(0, 1));
  equal('the log table\'s cell menu offers Copy only', await menu(), ['Copy']);
  await closeMenu();
  await rightClick(NAV(kid));
  ok('a log table cannot be log-transformed again', (await menu()).includes('㏒ Log transform… [off: This table already holds logarithms.]'));
  await closeMenu();
  await rightClick(NAV('t5'));
  ok('neither can a Survival table', (await menu()).includes('㏒ Log transform… [off: Survival tables hold times and events; a log transform does not apply.]'));
  await closeMenu();

  // ---- an analysis of the log table ----
  await click(NAV(kid));
  await click('#content .view-actions .btn-accent');
  await until("!document.querySelector('#modal-analyze').hidden", 3000);
  const cards = await run("({ kinds: Array.from(document.querySelectorAll('#analyze-body .test-opt'), (c) => c.dataset.kind), transform: !!document.querySelector('#analyze-body .transform-opt') })");
  ok('the Analyze dialog of a log table has its analyses and no Log transform card', cards.kinds.includes('anova') && !cards.transform);
  await click('#analyze-body .test-opt[data-kind="anova"]'); await click('#analyze-go');
  await until(`window.StatLabApp.results.some((r) => r.tableId === ${J(kid)} && r.kind === 'anova')`);
  // R 4.x, aov(log10(y) ~ g) on the same values: F(2, 21) = 12.4674 (scratch lnanova-scripts/check.R).
  ok('One-way ANOVA on the log table gives R\'s ANOVA on log10 values: F(2, 21) = 12.4674', (await resultText(kid, 'anova')).includes('F(2, 21) = 12.4674'));
  ok('its result and graph are listed under it, inside its original', await run(`(() => { const b = document.querySelector('#nav-tables li.nav-branch-nested[data-table-id="${kid}"]');
    return !!b && !!b.querySelector('.nav-item[data-view="result"]') && !!b.querySelector('.nav-item[data-view="graph"]') && !!b.closest('li.nav-branch[data-table-id="t1"]'); })()`));
  await shot('04-sidebar-nested');

  // ---- it follows its original ----
  await click(NAV('t1')); await until("window.StatLabApp.active.id === 't1'", 3000);
  await click(CELL(0, 0)); await typeText('66.5'); await key('Enter', 13); await delay(150);
  k = await tableOf(kid);
  ok('a value typed into the original changes the log table at once', close(k.rows[0][0], Math.log10(66.5)));
  const edited = rowsOf(IL6); edited[0][0] = '66.5';
  const want = T.oneWayANOVA(Object.keys(IL6).map((name, j) => ({ name, values: edited.map((r) => Math.log10(Number(r[j]))) })));
  ok('and its One-way ANOVA is recomputed on the new logarithms', (await resultText(kid, 'anova')).includes(`F(2, 21) = ${+want.F.toFixed(4)}`));
  await click(CELL(1, 0)); await typeText('0'); await key('Enter', 13); await delay(150);
  k = await tableOf(kid);
  ok('a zero typed into the original leaves the log table\'s cell blank', k.rows[1][0] === '' && close(k.rows[1][1], Math.log10(15.39)));
  await click(NAV(kid));
  v = await view();
  ok('and the log table lists it', v.skipped === '1 value has no logarithm (zero or negative), so its cell is blank: Vehicle row 2 (0).' &&
    await run(`(() => { const td = document.querySelector('${CELL(1, 0)}'); return td.classList.contains('log-blank') && td.textContent === '—' && td.title === '0 in IL-6 level: zero has no logarithm'; })()`));
  await click('#log-open-source');
  ok('Open IL-6 level opens the original', await active() === 'data:t1');
  await run("(() => { const i = document.querySelector('#content .view-title input'); i.value = 'IL-6 serum'; i.dispatchEvent(new Event('input', { bubbles: true })); })()");
  ok('renaming the original renames a log table that keeps its default name', (await tableOf(kid)).name === 'IL-6 serum (log10)');
  await run("(() => { const i = document.querySelector('#content thead .colname'); i.focus(); i.value = 'Saline'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()");
  const renamed = await run(`(() => { const t = window.StatLabApp.tables.find((x) => x.id === ${J(kid)}), g = window.StatLabApp.graphs.find((x) => x.tableId === t.id);
    return { column: t.columns[0].name, graph: g && g.spec && g.spec.groups ? g.spec.groups[0].name : null }; })()`);
  equal('renaming a column of the original renames it in the log table and in its graph', renamed, { column: 'Saline', graph: 'Saline' });

  // ---- the Data menu and the Analyze card ----
  await click('#app-data-trigger');
  await until("document.querySelector('#app-data').matches(':popover-open')", 3000);
  const dm = await run("(() => { const b = document.querySelector('#btn-log-transform'); return { order: Array.from(document.querySelectorAll('#app-data .btn'), (x) => x.id), off: b.disabled, tip: b.dataset.uiTip || '' }; })()");
  equal('the Data menu ends with Log transform…, after its existing commands', dm.order, ['btn-new', 'btn-import', 'btn-example', 'btn-log-transform']);
  ok('with the original open it is available and names that table', !dm.off && dm.tip.includes('“IL-6 serum”'));
  await click('#btn-log-transform');
  await dialogOpen();
  ok('it opens the dialog for the open table', (await dlg()).sub.includes('logarithm of each value in IL-6 serum.'));
  await click('#log-cancel');
  await click('#nav-tables > li.nav-branch[data-table-id="t1"] > .nav-table-row > .nav-toggle');
  ok('(the original\'s branch is closed)', await run("window.StatLabApp.navCollapsed.has('data:t1')"));
  await click('#app-data-trigger'); await click('#btn-log-transform'); await dialogOpen();
  await click('#log-bases input[value="ln"]'); await click('#log-create');
  await until("window.StatLabApp.tables.filter((t) => t.logOf && t.logOf.sourceTableId === 't1').length === 2");
  const kid2 = (await logIds('t1'))[1];
  ok('a second log table (ln) comes after the first, and opening it opens the original\'s closed branch',
    J(await run('window.StatLabApp.tables.map((t) => t.id)')) === J(['t1', kid, kid2, 't2', 't3', 't4', 't5']) && !(await run("window.StatLabApp.navCollapsed.has('data:t1')")) &&
    J(await nested('t1')) === J([kid, kid2]) && (await run(`document.querySelector('${NAV(kid2)} .nav-label').textContent`)) === 'ln');
  await click('#app-data-trigger');
  await until("document.querySelector('#app-data').matches(':popover-open')", 3000);
  const dm2 = await run("(() => { const b = document.querySelector('#btn-log-transform'); return { off: b.disabled, tip: b.dataset.uiTip || '' }; })()");
  ok('with a log table open the Data menu\'s Log transform… is greyed, saying why', dm2.off && dm2.tip === 'Log transform: This table already holds logarithms.');
  await click('#app-data-trigger');
  await click(NAV('t1'));
  await click('#content .view-actions .btn-accent');
  await until("!document.querySelector('#modal-analyze').hidden", 3000);
  const ac = await run("(() => { const g = document.querySelector('#analyze-body .test-grid'), last = g.lastElementChild; return { last: last.className + ':' + last.dataset.kind, text: last.textContent, inTests: Array.from(g.querySelectorAll('.test-opt'), (c) => c.dataset.kind).includes('log-transform') }; })()");
  ok('the Analyze dialog of a table ends with a Log transform card, kept out of its list of analyses',
    ac.last === 'transform-opt:log-transform' && ac.text.startsWith('Log transform') && !ac.inTests);
  await click('#analyze-body .transform-opt');
  ok('the card closes Analyze and opens the Log transform dialog for that table',
    await dialogOpen() && await run("document.querySelector('#modal-analyze').hidden") && (await dlg()).sub.includes('in IL-6 serum.'));
  await click('#log-cancel');

  // ---- zero and negative values ----
  await rightClick(NAV('t2')); await menuPick('㏒ Log transform…'); await dialogOpen();
  d = await dlg();
  ok('values with no logarithm are listed in the dialog', d.skipped.startsWith('⚠ 2 values have no logarithm (zero or negative): Saline row 3 (0), Drug row 5 (−0.4).'));
  equal('and the preview shows them becoming blank', d.preview[2], ['3', '0 → blank', `11 → ${Math.log10(11).toFixed(4)}`]);
  await shot('05-dialog-skipped');
  await click('#log-create');
  await until("window.StatLabApp.tables.some((t) => t.logOf && t.logOf.sourceTableId === 't2')");
  const kidT = (await logIds('t2'))[0];
  k = await tableOf(kidT);
  ok('the log table leaves those cells blank', k.rows[2][0] === '' && k.rows[4][1] === '' && close(k.rows[0][0], Math.log10(12)));
  ok('and its banner lists them', (await view()).skipped === '2 values have no logarithm (zero or negative), so their cells are blank: Saline row 3 (0), Drug row 5 (−0.4).');

  // ---- Grouped and XY tables ----
  await rightClick(NAV('t3')); await menuPick('㏒ Log transform…'); await dialogOpen(); await click('#log-create');
  await until("window.StatLabApp.tables.some((t) => t.logOf && t.logOf.sourceTableId === 't3')");
  const kidG = (await logIds('t3'))[0];
  k = await tableOf(kidG);
  ok('a Grouped table: every value becomes its logarithm, with its groups, replicates and row titles',
    close(k.rows, [['10', '12', '20', '22'].map((x) => Math.log10(Number(x))), [Math.log10(14), Math.log10(16), Math.log10(30), '']]) &&
    J([k.type, k.groupNames, k.nsub, k.rowTitles]) === J(['grouped', ['WT', 'KO'], 2, ['Day 1', 'Day 3']]));
  ok('its row titles and group names cannot be edited, and its banner names the blank cell',
    await run("Array.from(document.querySelectorAll('#content .titleinput, #content thead .colname')).every((i) => i.readOnly)") &&
    (await view()).skipped === '1 value has no logarithm (zero or negative), so its cell is blank: Day 3, KO replicate 2 (0).' && J(await nested('t3')) === J([kidG]));
  await shot('06-grouped-log-table');
  await rightClick(NAV('t4')); await menuPick('㏒ Log transform…'); await dialogOpen();
  d = await dlg();
  equal('an XY table: the dialog asks which values, Y ticked', [d.axes, d.name], [['y:true', 'x:false'], 'Dose response (log10)']);
  await click('#log-axes input[value="y"]');
  d = await dlg();
  ok('with nothing ticked Create table is off, saying what to tick', !d.create && d.noAxes);
  await click('#log-axes input[value="x"]');
  d = await dlg();
  ok('X values only: the name and the preview follow', d.create && d.name === 'Dose response (log10 X)' && J(d.preview[0]) === J(['1', `0.1 → ${Math.log10(0.1).toFixed(4)}`, '5']));
  await shot('07-xy-dialog');
  await click('#log-create');
  await until("window.StatLabApp.tables.some((t) => t.logOf && t.logOf.sourceTableId === 't4')");
  k = await tableOf((await logIds('t4'))[0]);
  ok('the XY log table has the logarithms of X and the Y values as they are', J(k.logOf) === J({ sourceTableId: 't4', base: 'log10', axes: ['x'] }) &&
    close(log10s([['0.1'], ['1'], ['10'], ['100']], 0), k.rows.map((r) => r[0])) && J(k.rows.map((r) => r[1])) === J(['5', '50', '500', '4000']));

  // ---- the filter ----
  await run("(() => { const f = document.querySelector('#nav-filter'); f.value = '(ln)'; f.dispatchEvent(new Event('input', { bubbles: true })); })()");
  await delay(100);
  ok('the sidebar filter finds a table by the name of its log table, drawn inside it',
    J(await run("Array.from(document.querySelectorAll('#nav-tables > li.nav-branch'), (n) => n.dataset.tableId)")) === J(['t1']) && J(await nested('t1')).includes(kid2));
  await run("(() => { const f = document.querySelector('#nav-filter'); f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); })()");

  // ---- save and reopen ----
  const saved = await state();
  const rec = saved.tables.find((t) => t.id === kid);
  ok('the project saves at version 30 with the log table\'s record and values', saved.v === 30 && J(rec.logOf) === J({ sourceTableId: 't1', base: 'log10' }) && rec.rows.length === 8);
  ok('an ordinary table saves no record', !('logOf' in saved.tables.find((t) => t.id === 't2')));
  ok('the saved project reopens', await load(saved));
  ok('after reopening the log tables are inside their original again', J(await nested('t1')) === J([kid, kid2]));
  // A rename as the first edit after reopening (nothing else has touched the log tables yet).
  await click(NAV('t1'));
  await run("(() => { const i = document.querySelector('#content .view-title input'); i.value = 'IL-6 plasma'; i.dispatchEvent(new Event('input', { bubbles: true })); })()");
  ok('their names still follow a rename made first thing after reopening', (await tableOf(kid)).name === 'IL-6 plasma (log10)' && (await tableOf(kid2)).name === 'IL-6 plasma (ln)');
  await click(CELL(2, 0)); await typeText('100'); await key('Enter', 13); await delay(150);
  ok('and their values still follow it', close((await tableOf(kid)).rows[2][0], 2) && close((await tableOf(kid2)).rows[2][0], Math.log(100)));

  // ---- folders by figure ----
  const withFigure = await state();
  withFigure.figures = [{ id: 'f1', name: 'Figure 1', autoName: true, legendSource: 'manuscript', panels: [{ id: 'p1', kind: 'graph', graphId: 'g1' }] }];
  ok('a project with a figure loads', await load(withFigure));
  const folders = await run(`(() => { const body = (id) => Array.from(document.querySelectorAll('li.nav-figure[data-figure-id="' + id + '"] > ul.nav-figure-body > li.nav-branch'), (n) => n.dataset.tableId);
    return { f1: body('f1'), none: body(''), copies: document.querySelectorAll('li.nav-branch[data-table-id="${kid}"]').length }; })()`);
  ok('by figure: the log tables are drawn inside their original in its figure\'s folder, and nowhere else',
    J(folders.f1) === J(['t1']) && J(await nested('t1')) === J([kid, kid2]) && folders.copies === 1 && !folders.none.includes(kid) && folders.none.includes('t2'));
  await click(NAV('t1'));
  await click('li.nav-figure[data-figure-id="f1"] .nav-figure-toggle');
  ok('(Figure 1\'s folder is closed)', await run("window.StatLabApp.navCollapsed.has('figure:f1')"));
  await click('#app-data-trigger'); await click('#btn-log-transform'); await dialogOpen(); await click('#log-create');
  await until("window.StatLabApp.tables.filter((t) => t.logOf && t.logOf.sourceTableId === 't1').length === 3");
  const kid3 = (await logIds('t1'))[2];
  ok('a second log10 table gets a name of its own', (await tableOf(kid3)).name === 'IL-6 plasma (log10) (2)');
  ok('opening it opens the closed folder its original is drawn in, so it can be seen', !(await run("window.StatLabApp.navCollapsed.has('figure:f1')")) &&
    await run(`(() => { const n = document.querySelector('${NAV(kid3)}'); return !!n && n.checkVisibility(); })()`));
  await click(`li.nav-branch-nested[data-table-id="${kid}"] > .nav-table-row > .nav-toggle`);
  ok('(the first log table\'s own branch is closed)', await run(`window.StatLabApp.navCollapsed.has('data:${kid}')`));

  // ---- deleting the original ----
  await run('void (window.__confirms.length = 0)');
  await rightClick(NAV('t1')); await menuPick('🗑 Delete table & related');
  const asked = (await run('window.__confirms'))[0] || '';
  ok('deleting the original asks once, naming its log tables with their results and graphs',
    asked.startsWith('Delete data table "IL-6 plasma" and its 1 result and 1 graph, and the log tables made from it: "IL-6 plasma (log10)" with its 1 result and 1 graph, "IL-6 plasma (ln)", "IL-6 plasma (log10) (2)"?'));
  const after = await state(), gone = ['t1', kid, kid2, kid3];
  ok('nothing of theirs is left in the sidebar\'s saved open and closed state', !(await run('Array.from(window.StatLabApp.navCollapsed)')).some((k) => gone.some((id) => k.endsWith(':' + id))));
  ok('the original, its log tables and all their results and graphs are deleted',
    !after.tables.some((t) => gone.includes(t.id)) && !after.results.some((r) => gone.includes(r.tableId)) && !after.graphs.some((g) => gone.includes(g.tableId)));
  ok('other tables and their log tables stay', ['t2', kidT, 't3', kidG, 't4'].every((id) => after.tables.some((t) => t.id === id)));

  // ---- a log table's analysis never moves to another column of its original ----
  const ids = (names) => names.map((name, i) => ({ name, role: 'group', id: 'c' + (i + 1) }));
  ok('a project with a log table and an analysis of its columns B and C loads', await load({ v: 29, counter: 1,
    tables: [{ id: 's1', type: 'column', name: 'Assay', columns: ids(['A', 'B', 'C']), rows: [['1', '2', '3'], ['2', '3', '4'], ['3', '5', '9'], ['4', '6', '8']] },
      { id: 'sl', type: 'column', name: 'Assay (log10)', columns: ids(['A', 'B', 'C']), rows: [], logOf: { sourceTableId: 's1', base: 'log10' } }],
    results: [{ id: 'rx', name: 'Unpaired t test', tableId: 'sl', kind: 'unpaired-t', spec: { kind: 'unpaired-t', pair: [1, 2] }, cols: { pair: ['c2', 'c3'] } }],
    graphs: [], active: { view: 'data', id: 's1' }, navigator: { collapsed: [] } }));
  const pairOf = () => run("JSON.stringify(window.StatLabApp.results.find((r) => r.id === 'rx').spec.pair)");
  const tool = (label) => run(`Array.from(document.querySelectorAll('#content .grid-tools button')).findIndex((b) => b.textContent === ${J(label)})`).then((i) => click('#content .grid-tools button', { index: i }));
  ok('(the analysis compares B and C)', await pairOf() === '[1,2]');
  await click(NAV('s1')); await tool('⇄ Transpose');
  ok('transposing the original makes the log table\'s analysis unavailable; it never moves to the new columns', await pairOf() === '[-1,-1]');
  await tool('⇄ Transpose');
  ok('transposing back brings it back', await pairOf() === '[1,2]');
  await click('#content thead .coldel', { index: 1 });
  ok('deleting column B makes it unavailable', await pairOf() === '[-1,-1]');
  await tool('＋ Column');
  ok('a column added after that gets an id no analysis refers to, so the analysis stays unavailable',
    await pairOf() === '[-1,-1]' && (await run("window.StatLabApp.tables.find((t) => t.id === 's1').columns.map((c) => c.id).join()")) === 'c1,c3,c4');

  // ---- damaged records on opening ----
  const one = (id, name, v, logOf) => Object.assign({ id, type: 'column', name, columns: [{ name: 'A', role: 'group' }], rows: [[v], ['2']] }, logOf ? { logOf } : {});
  ok('a project with damaged log-table records loads', await load({ v: 29, counter: 1, tables: [one('e1', 'Source', '10'), one('e2', 'Lost', '1', { sourceTableId: 'gone', base: 'log10' }),
    one('e3', 'Self', '3', { sourceTableId: 'e3', base: 'log10' }), one('e4', 'Fine', '0', { sourceTableId: 'e1', base: 'log10' })], results: [], graphs: [], active: { view: 'data', id: 'e1' } }));
  equal('a log table whose original is missing, or that points at itself, opens as an ordinary table with its saved values; a sound one takes its original\'s values',
    await run('window.StatLabApp.tables.map((t) => [t.id, !!t.logOf, t.rows[0][0]])'), [['e1', false, '10'], ['e2', false, '1'], ['e3', false, '3'], ['e4', true, '1']]);
  equal('and the sidebar draws the ordinary ones at the top level', await run("Array.from(document.querySelectorAll('#nav-tables > li.nav-branch'), (n) => n.dataset.tableId)"), ['e1', 'e2', 'e3']);

  ok('no errors on the page', pageErrors.length === 0);
  if (pageErrors.length) console.log('  page errors:', pageErrors.slice(0, 5));
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { contextIsolation: true, spellcheck: false, backgroundThrottling: false } });
  win.setContentSize(1440, 900);
  await exercise();
  if (failures.length) throw new Error(failures.length + ' failed: ' + failures.join(' | '));
  console.log(`\n${pass} log transform UI checks passed`);
}).then(() => finish(0)).catch((err) => { console.error(err); finish(1); });

const watchdog = setTimeout(() => { console.error('log-transform-ui watchdog'); finish(1); }, 300000);
function finish(code) {
  clearTimeout(watchdog);
  if (win && !win.isDestroyed()) win.destroy();
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}
