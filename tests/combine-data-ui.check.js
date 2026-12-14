require('./support/headless'); // keep Electron test windows off the screen
// Combine data (decision: .hermes/verification/combine-data/decision.md, variant A): two or more
// Column tables on one graph in a new table, from the Analysis sidebar and the top bar.
// The tables combined are never changed; the new table says when one of them has
// changed since, and can be updated from them or kept as it is. Real renderer, real clicks.
// STATLAB_SCREENSHOTS=<folder> also writes the dialog and the warning.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');

const root = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-combine-data-'));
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
const open = (view, id) => run(`(()=>{const n=document.querySelector('#navigator .nav-item[data-view="${view}"][data-id="${id}"]');if(!n)return false;n.click();return true;})()`);
const MODS = { shift: 8, meta: 4 };
async function click(selector, opts = {}) {
  const p = await run(`(()=>{const n=document.querySelectorAll(${J(selector)})[${opts.index || 0}];if(!n)return {error:'Missing '+${J(selector)}};n.scrollIntoView({block:'nearest'});const r=n.getBoundingClientRect();
    if(!r.width||!r.height)return {error:'Hidden '+${J(selector)}};return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()`);
  if (p.error) return p.error;
  const button = opts.button || 'left', modifiers = opts.modifiers || 0;
  await dbg('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'none', modifiers, ...p });
  await dbg('Input.dispatchMouseEvent', { type: 'mousePressed', button, clickCount: 1, modifiers, ...p });
  await dbg('Input.dispatchMouseEvent', { type: 'mouseReleased', button, clickCount: 1, modifiers, ...p });
  await delay(80);
  return null;
}
const menu = () => run(`Array.from(document.querySelectorAll('#ctx-menu .ctx-item'), (n) => n.textContent + (n.getAttribute('aria-disabled') === 'true' ? ' [off: ' + n.title + ']' : ''))`);
const rightClick = async (selector) => { const e = await click(selector, { button: 'right' }); await until("!!document.querySelector('#ctx-menu')", 3000); return e; };
const closeMenu = () => run("(()=>{const m=document.querySelector('#ctx-menu');if(m)m.remove();})()");
async function menuPick(label) {
  const i = await run(`Array.from(document.querySelectorAll('#ctx-menu .ctx-item')).findIndex((n) => n.textContent === ${J(label)})`);
  return i < 0 ? 'No menu item ' + label : click('#ctx-menu .ctx-item', { index: i });
}
const dialogOpen = () => run("!document.querySelector('#modal-combine').hidden");
const ticked = () => run(`Array.from(document.querySelectorAll('#combine-tables input:checked'), (n) => n.dataset.combineTable)`);
const dialog = () => run(`(()=>{const q=(s)=>document.querySelector(s),all=(s)=>Array.from(document.querySelectorAll(s));return {
  side:q('#combine-side').getAttribute('aria-pressed'),grouped:q('#combine-grouped').getAttribute('aria-pressed'),groupedOff:q('#combine-grouped').disabled,
  name:q('#combine-name').value,go:!q('#combine-go').disabled,drawn:all('#combine-preview svg').length,
  names:all('#combine-body [data-combine-name]').map((n)=>n.value),from:all('#combine-body .cmb-group small').map((n)=>n.textContent),
  y:!!q('#combine-y-caution'),pool:!!q('#combine-pool-caution'),skipped:q('#combine-skipped')?q('#combine-skipped').textContent:null};})()`);
const previewText = () => run("Array.from(document.querySelectorAll('#combine-preview svg text'), (t) => t.textContent)");
const tableOf = (s, id) => s.tables.find((t) => t.id === id);
// A table's record, or an empty one, so a missing record fails the check that reads it rather than ending the run.
const recOf = (t) => (t && t.combinedFrom) || { sources: [], names: null, order: [], at: '' };
const combinedIds = () => run('window.StatLabApp.tables.filter((t) => t.combinedFrom).map((t) => t.id)');
// A data edit as the sheet makes it: the cell changes and the table reports it (typing in the title field calls tableChanged).
const edit = (tableId, r, c, value) => run(`(()=>{const t=window.StatLabApp.tables.find((x)=>x.id===${J(tableId)});t.rows[${r}][${c}]=${J(value)};
  document.querySelector(${J(NAV(tableId))}).click();const i=document.querySelector('#content .view-title input');i.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
const badges = (id) => run(`Array.from(document.querySelectorAll(${J(NAV(id))})[0].querySelectorAll('.nav-badge'), (b) => b.textContent)`);
const banner = () => run(`(()=>{const b=document.querySelector('#content #combined-stale');return b?{lines:Array.from(b.querySelectorAll('li'),(n)=>n.textContent),head:b.querySelector('b').textContent,update:!b.querySelector('#combined-update').disabled}:null;})()`);

const col = (id, name, groups) => ({ id, type: 'column', name, notes: '', columns: Object.keys(groups).map((n) => ({ name: n, role: 'group' })),
  rows: Array.from({ length: Math.max(...Object.values(groups).map((v) => v.length)) }, (_, r) => Object.values(groups).map((v) => (v[r] == null ? '' : String(v[r])))) });
const G = { t1: { Sham: [2.1, 1.8, 2.6, 2.2], MI: [38.2, 42.5, 35.9, 44.1, 40.3], 'MI + Drug': [24.8, 27.3, 22.1] },
  t2: { Sham: [1.9, 2.3, 1.7], MI: [31.4, 34.8, 29.6, 36.2], 'MI + Drug': [21.2, 18.9, 23.4, 20.1] },
  t3: { Sham: [62.1, 58.4, 65.3], MI: [34.2, 38.6, 31.5] } };
const BLUE_RED_GREEN = ['#137DE0', '#C31418', '#66AB09'];
const graph = (id, tableId, name, yLabel, extra) => ({ id, name, tableId, spec: { chartType: 'dot', groups: Object.entries(G[tableId]).map(([n, values]) => ({ name: n, values })),
  opts: Object.assign({ title: name, yLabel, errorType: 'sd', showPoints: true }, extra) } });
const project = () => ({ v: 19, counter: 50,
  tables: [col('t1', 'Infarct size — male', G.t1), col('t2', 'Infarct size — female', G.t2), col('t3', 'Ejection fraction', G.t3),
    { id: 't4', type: 'xy', name: 'Pressure–volume loop', columns: [{ name: 'X', role: 'x' }, { name: 'Y', role: 'y' }], rows: [['1', '2'], ['2', '4'], ['3', '7']] }],
  results: [],
  graphs: [graph('g1', 't1', 'Infarct size — male', 'Infarct size (% LV)', { colors: BLUE_RED_GREEN }), graph('g2', 't2', 'Infarct size — female', 'Infarct size (% LV)', { colors: BLUE_RED_GREEN }),
    graph('g3', 't3', 'Ejection fraction', 'Ejection fraction (%)')],
  figures: [{ id: 'f1', name: 'Figure 1', autoName: true, legendSource: 'manuscript', panels: [{ id: 'p1', kind: 'graph', graphId: 'g1' }, { id: 'p2', kind: 'graph', graphId: 'g2' },
    { id: 'p3', kind: 'graph', graphId: 'g3' }, { id: 'p4', kind: 'placeholder', placeholder: { text: 'Placeholder text' } }] }],
  active: { view: 'data', id: 't1' }, navigator: { collapsed: [] } });
const sourcesOf = (s) => J(['t1', 't2', 't3', 't4'].map((id) => tableOf(s, id)));

// ---- Grouped tables (plan .hermes/plans/2026-12-10_190000-combine-grouped-tables.md, R18–R24) ----
// A Grouped table from { group: [replicates per row] }: replicate columns up to the widest group.
function gtable(id, name, groups, rowTitles) {
  const names = Object.keys(groups), nsub = Math.max(...names.map((g) => Math.max(...groups[g].map((r) => r.length))));
  return { id, type: 'grouped', name, notes: '', columns: [], groupNames: names, nsub, rowTitles,
    rows: rowTitles.map((_, i) => names.flatMap((g) => Array.from({ length: nsub }, (_, k) => (groups[g][i] && groups[g][i][k] != null ? String(groups[g][i][k]) : '')))) };
}
const GG = { e1: { WT: [[10, 11, 12], [13, 14, 15]], 'KO #1': [[20, 21, 22, 23], [24, 25, 26, 27]] }, e2: { WT: [[30, 31], [32, 33]], 'KO #2': [[40, 41, 42], [43, 44, 45]] },
  e3: { 'KO #2': [[50, 51], [52, 53], [54, 55]], 'KO #3': [[60, 61], [62, 63], [64, 65]] }, e5: { WT: [[1, 2]] }, e6: { X: [[3, 4]] } };
const ggraph = (id, t) => ({ id, name: t.name, tableId: t.id, spec: { chartType: 'grouped', rowNames: t.rowTitles.slice(), colNames: t.groupNames.slice(),
  cells: t.rowTitles.map((_, i) => t.groupNames.map((g) => GG[t.id][g][i].slice())), opts: { title: t.name, yLabel: 'Value', errorType: 'sem' } } });
const groupedProject = () => {
  const e1 = gtable('e1', 'Exp 1', GG.e1, ['Pre', 'Post']), e2 = gtable('e2', 'Exp 2', GG.e2, ['Pre', 'Post']), e3 = gtable('e3', 'Exp 3', GG.e3, ['Pre', 'Post', 'Day 7']);
  const e5 = gtable('e5', 'Exp 5', GG.e5, ['Day 1']), e6 = gtable('e6', 'Exp 6', GG.e6, ['Day 1']);
  return { v: 24, counter: 50, tables: [e1, e2, e3, e5, e6, col('c1', 'Weights', { Sham: [1, 2], MI: [3, 4] })], results: [],
    graphs: [ggraph('h1', e1), ggraph('h2', e2), ggraph('h3', e3)],
    figures: [{ id: 'f1', name: 'Figure 1', autoName: true, legendSource: 'manuscript', panels: [{ id: 'p1', kind: 'graph', graphId: 'h1' }, { id: 'p2', kind: 'graph', graphId: 'h2' }] }],
    active: { view: 'data', id: 'e1' }, navigator: { collapsed: [] } };
};
// The dialog as Grouped tables see it; every read is guarded, so a missing control fails the check that reads it.
const gdialog = () => run(`(()=>{const q=(s)=>document.querySelector(s),all=(s)=>Array.from(document.querySelectorAll(s)),card=(s)=>q(s)?{pressed:q(s).getAttribute('aria-pressed'),off:q(s).disabled,text:q(s).querySelector('small').textContent,suggested:!!q(s).querySelector('.cmb-suggested')}:null;
  return {groups:card('#combine-add-groups'),rows:card('#combine-add-rows'),columnCards:all('#combine-side, #combine-grouped').length,go:!!q('#combine-go')&&!q('#combine-go').disabled,drawn:all('#combine-preview svg').length,
    heads:all('#combine-body h3').map((n)=>n.textContent),names:all('#combine-body .cmb-group [data-combine-name]').map((n)=>n.value),from:all('#combine-body .cmb-group small').map((n)=>n.textContent),
    dots:all('#combine-body .cmb-group .cmb-dot').map((n)=>n.style.background),tips:all('#combine-body .cmb-group .cmb-move').map((n)=>n.dataset.uiTip),
    pool:q('#combine-pool-caution')?q('#combine-pool-caution').textContent:null,partial:q('#combine-partial')?q('#combine-partial').textContent:null,nothing:q('#combine-nothing')?q('#combine-nothing').textContent:null,
    kindNote:q('#combine-kind-note')?q('#combine-kind-note').textContent:null,radios:all('#combine-body .cmb-radio span').map((n)=>n.textContent),
    info:all('#combine-notes .cmb-info').map((n)=>n.textContent).pop()||null,stray:/\\[object|\\bnull\\b|undefined/.test((q('#combine-body')||{}).textContent||'')};})()`);
const lines = () => run(`Array.from(document.querySelectorAll('#combine-tables .cmb-table'), (n) => n.querySelector('.cmb-name').firstChild.textContent + ' | ' + n.querySelector('small').textContent + (n.querySelector('input').disabled ? ' [off: ' + (n.dataset.uiTip || '') + ']' : ''))`);
const tick = (id) => click(`#combine-tables input[data-combine-table="${id}"]`);
const closeDialog = () => click('#combine-cancel');
const KIND = 'Column and Grouped tables cannot be combined with each other. Untick the ticked tables to choose this one.';

async function groupedChecks() {
  ok('the Grouped fixture loads', await load(groupedProject()));
  await open('data', 'e1');
  await rightClick(NAV('e1'));
  await menuPick('⧉ Combine with…');
  equal('R18: a Grouped table is listed with its groups and rows, and once it is ticked a Column table is greyed out, saying why', await lines(),
    ['Exp 1 | Grouped table · WT, KO #1 · rows Pre, Post', 'Exp 2 | Grouped table · WT, KO #2 · rows Pre, Post', 'Exp 3 | Grouped table · KO #2, KO #3 · rows Pre, Post, Day 7',
      'Exp 5 | Grouped table · WT · rows Day 1', 'Exp 6 | Grouped table · X · rows Day 1', 'Weights | ' + KIND + ' [off: ' + KIND + ']']);
  await tick('e1');
  equal('R18: unticking the last table frees every row again', [await ticked(), (await lines()).filter((l) => l.includes('[off')).length, (await lines())[5]], [[], 0, 'Weights | Column table · Sham, MI']);
  await tick('e1'); await tick('e2');
  let d = await gdialog();
  equal('R19: Exp 1 + Exp 2: two Grouped cards in place of the Column ones, Groups side by side suggested, the graph drawn',
    [d.columnCards, d.groups, d.rows, d.go, d.drawn], [0, { pressed: 'true', off: false, text: 'Rows with the same title line up; every table\'s groups are added. Makes a Grouped table, ready for two-way ANOVA.', suggested: true },
      { pressed: 'false', off: false, text: 'Groups with the same name line up; every table\'s rows are added. Makes a Grouped table, ready for two-way ANOVA.', suggested: false }, true, 1]);
  equal('R20: kept separate by default, named by table; the list reads the new table\'s groups, with where each is from',
    [d.heads, d.radios, d.names, d.from, d.pool, d.stray], [['Tables to combine', 'How to arrange them', 'Groups with the same name', 'Groups in the new table', 'Preview'],
      ['Keep separate, named by table', 'Pool into one group'], ['WT (Exp 1)', 'KO #1', 'WT (Exp 2)', 'KO #2'], ['Exp 1', 'Exp 1', 'Exp 2', 'Exp 2'], null, false]);
  equal('R21: the note says each subject keeps its replicate column', d.info, 'The new table starts with no analysis and no comparison brackets: results of the original tables are not carried over. ' +
    'Each subject keeps its replicate column, so repeated measures across the rows stay valid. Replicate columns of different groups are matched only within the table they came from.');
  await shot('10-grouped-separate');
  await click('#combine-pool');
  d = await gdialog();
  equal('R20/R21: pooling gives three groups, the pooled one from 2 tables, three different colours, and the caution',
    [d.names, d.from, new Set(d.dots).size, d.dots.length, d.pool, (await previewText()).filter((t) => ['WT', 'KO #1', 'KO #2'].includes(t)).sort()],
    [['WT', 'KO #1', 'KO #2'], ['pooled from 2 tables', 'Exp 1', 'Exp 2'], 3, 3, 'Pooling treats samples from separate tables as one group. Do this only if they were run under the same conditions.', ['KO #1', 'KO #2', 'WT']]);
  await shot('11-grouped-pooled');
  await click('#combine-add-rows');
  d = await gdialog();
  equal('R20: Rows one after another lists rows: no colour dot, and its arrows move them in the table',
    [d.rows && d.rows.pressed, d.heads.slice(2, 4), d.radios, d.names, d.dots.length, d.tips.slice(0, 2)],
    ['true', ['Rows with the same title', 'Rows in the new table'], ['Keep separate, named by table', 'Pool into one row'], ['Pre', 'Post'], 0, ['Move up in the table.', 'Move down in the table.']]);
  await click('#combine-separate');
  equal('R8 addRows: kept separate, rows of the same title are named by table', (await gdialog()).names, ['Pre (Exp 1)', 'Post (Exp 1)', 'Pre (Exp 2)', 'Post (Exp 2)']);
  await click('#combine-pool');
  equal('R21 addRows: the pooling caution and the note name rows', [(await gdialog()).pool, (await gdialog()).info.endsWith('repeated measures across the groups stay valid. Replicate columns of different rows are matched only within the table they came from.')],
    ['Pooling treats samples from separate tables as one row. Do this only if they were run under the same conditions.', true]);
  await click('#combine-add-groups');
  d = await gdialog();
  equal('R19: choosing a card starts names and order over (Keep separate again only by choice: pooling is kept)', [d.groups && d.groups.pressed, d.names], ['true', ['WT', 'KO #1', 'KO #2']]);
  await click('#combine-body .cmb-group .cmb-move', { index: 3 });     // ▼ on KO #1
  await run(`(()=>{const i=document.querySelector('#combine-body [data-combine-name="p|WT"]');if(!i)return;i.focus();i.value='Wild type';i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  equal('R20: groups can be moved and renamed; typing redraws only the graph, so the field keeps the caret',
    [(await gdialog()).names, (await previewText()).includes('Wild type'), await run(`document.activeElement === document.querySelector('#combine-body [data-combine-name="p|WT"]')`)], [['Wild type', 'KO #2', 'KO #1'], true, true]);
  await closeDialog();

  // other pairs: partial rows, one arrangement only, nothing to line up, picks of both kinds
  await open('data', 'e2'); await click(NAV('e3'), { modifiers: MODS.meta }); await click('#btn-combine');
  d = await gdialog();
  equal('R21: a row only one table has is named, and the other tables\' groups are blank there', [await ticked(), d.partial, d.names], [['e2', 'e3'], 'Row “Day 7” is only in “Exp 3”: the other tables\' groups are blank there.', ['WT', 'KO #2 (Exp 2)', 'KO #2 (Exp 3)', 'KO #3']]);
  await closeDialog();
  await open('data', 'e1'); await click(NAV('e5'), { modifiers: MODS.meta }); await click('#btn-combine');
  d = await gdialog();
  equal('R19: a card the tables do not allow is disabled and says what it needs; the other one is suggested', [d.groups, d.rows && [d.rows.pressed, d.rows.suggested], d.go],
    [{ pressed: 'false', off: true, text: 'Needs a row title that every ticked table has.', suggested: false }, ['true', true], true]);
  await closeDialog();
  await open('data', 'e1'); await click(NAV('e6'), { modifiers: MODS.meta }); await click('#btn-combine');
  d = await gdialog();
  equal('R19: tables that share no row title and no group name: the caution, both cards off, nothing drawn, Create table disabled', [d.nothing, d.groups && d.groups.off, d.rows && d.rows.off, d.drawn, d.go],
    ['These tables share no row title and no group name, so there is nothing to line up. Give the rows or the groups the same names first.', true, true, 0, false]);
  await closeDialog();
  await open('data', 'e1'); await click(NAV('c1'), { modifiers: MODS.meta }); await click('#btn-combine');
  equal('R18: picks of both kinds keep the first one\'s kind and say what was left out', [await ticked(), (await gdialog()).kindNote], [['e1'], '“Weights” was left out: Column and Grouped tables cannot be combined with each other.']);
  await closeDialog();

  // Create table: pooled, then separate
  await open('data', 'e1'); await click(NAV('e2'), { modifiers: MODS.meta }); await click('#btn-combine');
  await click('#combine-pool'); await click('#combine-go');
  let s = await state();
  const pooledId = (await combinedIds())[0], pooled = tableOf(s, pooledId) || {}, pooledGraph = s.graphs.find((g) => g.tableId === pooledId) || { spec: { opts: {} } };
  equal('Create table (pooled): WT holds 3 + 2 replicate columns, each still one mouse across Pre and Post',
    [pooled.type, pooled.groupNames, pooled.nsub, pooled.rowTitles, pooled.rows, recOf(pooled).arrangement, recOf(pooled).sameNames],
    ['grouped', ['WT', 'KO #1', 'KO #2'], 5, ['Pre', 'Post'], [['10', '11', '12', '30', '31', '20', '21', '22', '23', '', '40', '41', '42', '', ''], ['13', '14', '15', '32', '33', '24', '25', '26', '27', '', '43', '44', '45', '', '']], 'addGroups', 'pool']);
  const colors = pooledGraph.spec.opts.colors || [];
  ok('R22: the three groups of the pooled graph have three different colours', colors.length === 3 && new Set(colors.map((c) => String(c).toLowerCase())).size === 3);
  await shot('12-grouped-created');
  await open('data', 'e1'); await click(NAV('e2'), { modifiers: MODS.meta }); await click('#btn-combine'); await click('#combine-go');
  s = await state();
  const sepId = (await combinedIds()).find((id) => id !== pooledId), sep = tableOf(s, sepId) || {};
  equal('Create table (kept separate): four groups named by table', [sep.groupNames, sep.nsub, recOf(sep).sameNames], [['WT (Exp 1)', 'KO #1', 'WT (Exp 2)', 'KO #2'], 4, 'separate']);
  await open('data', pooledId); await click('#content .view-actions .btn-accent');
  equal('R23: Analyze says replicate columns are matched only within the table they came from', await run("(document.querySelector('#analyze-combined-note')||{}).textContent||null"),
    'This table combines 2 tables. Each subject keeps its replicate column, so repeated measures across the rows are valid. Replicate columns of different groups are matched only within the table they came from.');
  await run("document.querySelector('#modal-analyze').hidden = true");

  // the sources change: warning, Keep as is, a hand edit, Update
  await edit('e1', 1, 1, '44');
  await open('data', pooledId);
  const own = async (id) => await badges(id);
  equal('R13/R24: a source value changed: “sources changed” in the sidebar and the warning names table, group, row and replicate', [await own(pooledId), (await banner())?.lines],
    [['sources changed'], ['Exp 1: WT, Post, replicate 2 changed 14 → 44']]);
  await click('#content #combined-keep');
  ok('Keep as is hides the warning', (await banner()) === null && J(await own(pooledId)) === J(['combined']));
  await edit('e1', 0, 0, '9');
  await run(`(()=>{const t=window.StatLabApp.tables.find((x)=>x.id===${J(pooledId)});t.rows[0][5]='77';})()`);
  await open('data', pooledId);
  equal('a further change brings the warning back', (await banner())?.lines, ['Exp 1: WT, Pre, replicate 1 changed 10 → 9', 'Exp 1: WT, Post, replicate 2 changed 14 → 44']);
  await click('#content #combined-update');
  equal('R16/R24: Update on a table edited by hand lists the edit first', await run("Array.from(document.querySelectorAll('#combine-update-edits li'), (n) => n.textContent)"), ['Pre, KO #1, replicate 1: 20 → 77']);
  await click('#combine-update-here');
  s = await state();
  equal('Update this table brings in the current values and replaces the edit', [tableOf(s, pooledId).rows[0].slice(0, 6), tableOf(s, pooledId).rows[1][1], await banner()], [['9', '11', '12', '30', '31', '20'], '44', null]);
  ok('R17: the project is saved at version 29 with the record, and reopens with it', s.v === 29 && await load(s) && J(recOf(tableOf(await state(), pooledId))) === J(recOf(tableOf(s, pooledId))) && recOf(tableOf(s, pooledId)).sources[0].type === 'grouped');
}

async function exercise() {
  const pageErrors = [];
  win.webContents.on('console-message', (details) => { if (details.level === 'error') pageErrors.push(details.message); });
  await win.loadFile(path.join(root, 'index.html'));
  win.webContents.debugger.attach('1.3');
  await run('void (window.confirm = () => true)');
  ok('the fixture project loads', await load(project()));
  const original = sourcesOf(await state());

  // ---- the top-bar button ----
  const bar = () => run(`Array.from(document.querySelector('.toolbar').children, (n) => n.id || (n.querySelector('button') || {}).id || n.className)`);
  const barX = () => run(`['#app-file-trigger','#app-data-trigger','#app-help-trigger','#btn-save','#ui-labels','#btn-combine'].map((s)=>Math.round(document.querySelector(s).getBoundingClientRect().left))`);
  equal('Combine data sits after the existing commands, so none of them moved', (await bar()).slice(0, 7), ['app-file-trigger', 'app-data-trigger', 'app-help-trigger', 'btn-save', 'ui-labels', 'btn-combine', 'combine-count']);
  const xAnalysis = await barX();
  ok('it explains itself at once (MinaStat tooltip, no native one)', await run(`(()=>{const b=document.querySelector('#btn-combine');return b.dataset.uiTip.startsWith('Combine data: put two or more tables on one graph, in a new table. Your tables are not changed.') && !b.title && b.textContent.includes('Combine data…');})()`));

  // ---- picking tables in the sidebar ----
  equal('the sidebar says how to pick several tables, on its own line above the list and inside the sidebar\'s width',
    await run(`(()=>{const h=document.querySelector('#nav-pick-hint');if(!h)return {missing:true};const r=h.getBoundingClientRect(),nav=document.querySelector('#navigator').getBoundingClientRect(),list=document.querySelector('#nav-tables').getBoundingClientRect();
      return {text:h.textContent.replace(/^(⌘|Ctrl)-click/,'KEY-click'),key:/^(⌘|Ctrl)-click/.test(h.textContent)&&h.textContent.startsWith(/Mac/i.test(navigator.platform)?'⌘':'Ctrl'),shown:r.height>0&&getComputedStyle(h).visibility==='visible',
        above:r.bottom<=list.top+0.5&&h.nextElementSibling.id==='nav-tables',inside:r.left>=nav.left&&r.right<=nav.right&&h.scrollWidth<=h.clientWidth};})()`),
    { text: 'KEY-click or Shift-click to select several', key: true, shown: true, above: true, inside: true });
  equal('⌘-click on a second table picks it together with the open one', [await click(NAV('t2'), { modifiers: MODS.meta }), await run('Array.from(window.StatLabApp.navPicked)'), await active(),
    await run(`Array.from(document.querySelectorAll('#navigator .nav-item.nav-picked'), (n) => n.dataset.id)`), await run("document.querySelector('#combine-count').textContent")],
  [null, ['t1', 't2'], 'data:t1', ['t1', 't2'], '2 tables selected']);
  await shot('01-analysis-picked');
  equal('Shift-click adds a third; ⌘-click on a picked one drops it', [await click(NAV('t3'), { modifiers: MODS.shift }), await run('window.StatLabApp.navPicked.size'), await click(NAV('t3'), { modifiers: MODS.meta }), await run('Array.from(window.StatLabApp.navPicked)')],
    [null, 3, null, ['t1', 't2']]);
  await rightClick(NAV('t1'));
  equal('right-click on a picked table offers to combine the picked ones, between File under figure and Delete', (await menu()).map((x) => x.replace(/ \[off.*$/, ' [off]')),
    ['Open', '✎ Rename…', '▤ File under figure… [off]', '⧉ Combine 2 selected tables…', '㏒ Log transform…', '🗑 Delete table & related']);
  await closeMenu();
  equal('a plain click opens the table and drops the picks', [await click(NAV('t2')), await active(), await run('window.StatLabApp.navPicked.size'), await run("document.querySelector('#combine-count').textContent")], [null, 'data:t2', 0, '']);
  await rightClick(NAV('t4'));
  ok('a table that cannot be combined shows the command greyed out, saying why', (await menu()).includes('⧉ Combine with… [off: XY table: only Column and Grouped tables can be combined for now.]'));
  await closeMenu();

  // ---- the dialog ----
  await rightClick(NAV('t1'));
  equal('right-click on one table offers Combine with…, which opens the dialog with that table ticked and nothing to create yet',
    [(await menu())[3], await menuPick('⧉ Combine with…'), await dialogOpen(), await ticked(), (await dialog()).go, (await dialog()).drawn], ['⧉ Combine with…', null, true, ['t1'], false, 0]);
  equal('tables are listed by figure, and one that cannot be combined is greyed out with the reason',
    await run(`Array.from(document.querySelectorAll('#combine-tables .cmb-fold, #combine-tables .cmb-table'), (n) => n.classList.contains('cmb-fold') ? '# ' + n.textContent : n.querySelector('.cmb-name').firstChild.textContent + ' | ' + n.querySelector('small').textContent + (n.querySelector('input').disabled ? ' [off]' : ''))`),
    ['# Figure 1', 'Infarct size — male | Column table · Sham, MI, MI + Drug', 'Infarct size — female | Column table · Sham, MI, MI + Drug', 'Ejection fraction | Column table · Sham, MI', '# Not in a figure',
      'Pressure–volume loop | XY table: only Column and Grouped tables can be combined for now. [off]']);
  await click('#combine-tables input[data-combine-table="t2"]');
  let d = await dialog();
  equal('two tables with the same groups: Grouped by table is suggested, named from the shared words, and the graph is drawn', [d.grouped, d.side, d.name, d.go, d.drawn, d.names, d.y],
    ['true', 'false', 'Infarct size — male + female', true, 1, ['male', 'female'], false]);
  ok('the preview is the chart code\'s own drawing of the new table', J((await previewText()).filter((t) => ['Sham', 'MI', 'MI + Drug', 'male', 'female', 'Infarct size (% LV)'].includes(t)).sort()) === J(['Infarct size (% LV)', 'MI', 'MI + Drug', 'Sham', 'female', 'male']));
  await shot('02-dialog-grouped');
  await run(`(()=>{const i=document.querySelector('#combine-body [data-combine-name="t|t2"]');i.focus();i.value='Females';i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  ok('typing a table name redraws the graph and keeps the caret in the field', (await previewText()).includes('Females') && await run(`document.activeElement === document.querySelector('#combine-body [data-combine-name="t|t2"]')`));
  await click('#combine-x-tables');
  ok('the x axis can show the tables instead', (await previewText()).includes('Females') && await run("document.querySelector('#combine-x-tables').getAttribute('aria-pressed')") === 'true');
  await click('#combine-side');
  d = await dialog();
  equal('side by side: every group has its own place, same-named groups say which table they are from', [d.side, d.names, d.from.slice(0, 2), d.pool],
    ['true', ['Sham (male)', 'MI (male)', 'MI + Drug (male)', 'Sham (female)', 'MI (female)', 'MI + Drug (female)'], ['Infarct size — male', 'Infarct size — male'], false]);
  await click('#combine-tables input[data-combine-table="t3"]');
  d = await dialog();
  equal('a third table with other groups: grouped is no longer offered, and differing y-axis titles are pointed out', [d.groupedOff, d.side, d.names.length, d.y, d.name],
    [true, 'true', 8, true, 'Infarct size — male + Infarct size — female + Ejection fraction']);
  await click('#combine-pool');
  d = await dialog();
  equal('pooling is a choice, with a caution', [d.names, d.from, d.pool], [['Sham', 'MI', 'MI + Drug'], ['pooled from 3 tables', 'pooled from 3 tables', 'pooled from 2 tables'], true]);
  await shot('03-dialog-side-pooled');
  await click('#combine-separate');
  await click('#combine-tables input[data-combine-table="t3"]');
  await click('#combine-body .cmb-group .cmb-move', { index: 1 });       // ▼ on the first group
  await run(`(()=>{const i=document.querySelectorAll('#combine-body [data-combine-name]')[0];i.value='MI, males';i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  d = await dialog();
  equal('groups can be reordered and renamed before anything is made', d.names.slice(0, 3), ['MI, males', 'Sham (male)', 'MI + Drug (male)']);
  equal('nothing has been made so far', [(await state()).tables.length, (await state()).graphs.length], [4, 3]);
  await run(`(()=>{const i=document.querySelector('#combine-name');i.value='Infarct size by sex';i.dispatchEvent(new Event('input',{bubbles:true}));})()`);

  // ---- Create table (side by side) ----
  await click('#combine-go');
  let s = await state();
  const sideId = (await combinedIds())[0], side = tableOf(s, sideId), sideGraph = s.graphs.find((g) => g.tableId === sideId);
  equal('Create table makes a Column table with the groups as arranged, each column from the top', [await dialogOpen(), side.type, side.name, side.columns.map((c) => c.name), side.rows[0], side.rows[4]],
    [false, 'column', 'Infarct size by sex', ['MI, males', 'Sham (male)', 'MI + Drug (male)', 'Sham (female)', 'MI (female)', 'MI + Drug (female)'], ['38.2', '2.1', '24.8', '1.9', '31.4', '21.2'], ['40.3', '', '', '', '', '']]);
  equal('its record names the tables, the arrangement and the tables as they were', [recOf(side).sources.map((x) => [x.tableId, x.name, x.columns]), recOf(side).arrangement, recOf(side).sameNames,
    recOf(side).names, recOf(side).order.slice(0, 2), /^\d{4}-\d{2}-\d{2}$/.test(recOf(side).at)],
  [[['t1', 'Infarct size — male', ['Sham', 'MI', 'MI + Drug']], ['t2', 'Infarct size — female', ['Sham', 'MI', 'MI + Drug']]], 'side', 'separate', { 'c|t1|MI': 'MI, males' }, ['c|t1|MI', 'c|t1|Sham'], true]);
  equal('its graph opens, keeps each group\'s colour and what the source graphs agree on (chart type, y-axis title, error bars, points)',
    [await active(), sideGraph.spec.chartType, sideGraph.spec.opts.colors.slice(0, 6), sideGraph.spec.opts.yLabel, sideGraph.spec.opts.errorType, sideGraph.spec.opts.showPoints, sideGraph.spec.groups.map((g) => g.name)[0]],
    ['graph:' + sideGraph.id, 'dot', ['#C31418', '#137DE0', '#66AB09', '#137DE0', '#C31418', '#66AB09'], 'Infarct size (% LV)', 'sd', true, 'MI, males']);
  equal('the tables combined are unchanged, and no analysis or bracket was carried over', [sourcesOf(s), s.results.length, (sideGraph.spec.opts.sig || []).length, await toast()],
    [original, 0, 0, 'Made “Infarct size by sex”. The original tables are unchanged.']);
  equal('the new table is filed after its sources, under their figure, and says “combined” in the sidebar', [s.tables.map((t) => t.id).indexOf(sideId), s.navigator.plans, await badges(sideId)], [2, { [sideId]: 'f1' }, ['combined']]);
  const flag = () => run(`(()=>{const f=document.querySelector('#content #combined-flag');if(!f)return null;const head=f.parentElement,hr=head.getBoundingClientRect(),fr=f.getBoundingClientRect();
    return {text:f.textContent.replace(/[^\\x20-\\x7e]/g,'').trim(),tip:f.dataset.uiTip,last:head.lastElementChild===f,atEnd:Math.abs(hr.right-parseFloat(getComputedStyle(head).paddingRight)-fr.right)<=1,title:f.title};})()`);
  const TIP = 'Combined from “Infarct size — male” and “Infarct size — female” on ';
  let f = await flag();
  ok('the graph view carries a ⚠ at the right end of its top bar that says where the data came from', f && f.text === 'Combined from 2 tables' && f.last && f.atEnd && !f.title && f.tip.startsWith(TIP) &&
    f.tip.endsWith('It is a copy: later edits to those tables reach it only when you choose Update from sources. Click to open a source table.'));
  await click('#content #combined-flag');
  equal('its click lists the source tables to open', await menu(), ['Open “Infarct size — male”', 'Open “Infarct size — female”']);
  equal('and opens the one chosen', [await menuPick('Open “Infarct size — female”'), await active()], [null, 'data:t2']);
  ok('a table that was not combined has no such mark', (await flag()) === null && (await banner()) === null);
  await open('data', sideId);
  ok('the data view has the same mark and no warning while nothing changed', (await flag())?.text === 'Combined from 2 tables' && (await banner()) === null);

  // ---- Create table (grouped), from the top-bar button with picked tables ----
  await open('data', 't1'); await click(NAV('t2'), { modifiers: MODS.meta });
  equal('the top-bar button opens the dialog with the picked tables ticked', [await click('#btn-combine'), await dialogOpen(), await ticked(), (await dialog()).grouped], [null, true, ['t1', 't2'], 'true']);
  await click('#combine-go');
  s = await state();
  const groupedId = (await combinedIds()).find((id) => id !== sideId), grouped = tableOf(s, groupedId), groupedGraph = s.graphs.find((g) => g.tableId === groupedId);
  equal('Grouped by table makes a Grouped table: a row per group, a column group per table, replicates down each column',
    [grouped.type, grouped.name, grouped.groupNames, grouped.nsub, grouped.rowTitles, grouped.rows[1], groupedGraph.spec.chartType, groupedGraph.spec.opts.yLabel, await run('window.StatLabApp.navPicked.size')],
    ['grouped', 'Infarct size — male + female', ['male', 'female'], 5, ['Sham', 'MI', 'MI + Drug'], ['38.2', '42.5', '35.9', '44.1', '40.3', '31.4', '34.8', '29.6', '36.2', ''], 'grouped', 'Infarct size (% LV)', 0]);
  await shot('04-created-graph');
  await open('data', groupedId);
  await click('#content .view-actions .btn-accent');
  ok('Analyze reminds that rows are not matched between the tables combined', await run("!document.querySelector('#modal-analyze').hidden && document.querySelector('#analyze-combined-note').textContent.startsWith('This table combines 2 tables. Rows are not matched between them')"));
  await run("document.querySelector('#modal-analyze').hidden = true");
  await open('data', 't1'); await click('#content .view-actions .btn-accent');
  ok('a table that was not combined gets no such reminder', await run("!document.querySelector('#modal-analyze').hidden && !document.querySelector('#analyze-combined-note')"));
  await run("document.querySelector('#modal-analyze').hidden = true");

  // ---- a source changes: warning, Keep as is, Update from sources ----
  await edit('t1', 1, 1, '48.5');
  equal('after a source value changes, both combined tables say “sources changed” in the sidebar', [await badges(sideId), await badges(groupedId)], [['sources changed'], ['sources changed']]);
  await open('data', groupedId);
  equal('its warning names the table, group, row and values, and offers Update', await banner(),
    { lines: ['Infarct size — male: MI, row 2 changed 42.5 → 48.5'], head: 'Its source tables have changed since this table was made (' + await run(`(()=>{const d=new Date();return d.getDate()+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()]+' '+d.getFullYear();})()`) + ').', update: true });
  ok('the table itself still holds the earlier value', tableOf(await state(), groupedId).rows[1][1] === '42.5' && (await flag()).tip.includes('Its source tables have changed since.'));
  await shot('05-sources-changed');
  await click('#content #combined-keep');
  s = await state();
  ok('Keep as is hides the warning, turns the badge back, leaves the values, and the ⚠ still says so', (await banner()) === null && J(await badges(groupedId)) === J(['combined']) && tableOf(s, groupedId).rows[1][1] === '42.5' &&
    typeof recOf(tableOf(s, groupedId)).kept === 'string' && (await flag()).tip.includes('you chose to keep it as it is') && J(await badges(sideId)) === J(['sources changed']));
  await edit('t2', 0, 0, '2.0');
  await open('data', groupedId);
  equal('a further change in a source brings the warning back, listing every change', (await banner())?.lines, ['Infarct size — male: MI, row 2 changed 42.5 → 48.5', 'Infarct size — female: Sham, row 1 changed 1.9 → 2.0']);
  await click('#content #combined-update');
  s = await state();
  const updated = tableOf(s, groupedId);
  equal('Update from sources brings in the current values in place: same table and graph, warning gone',
    [updated.rows[1][1], updated.rows[0][5], recOf(updated).updated, 'kept' in recOf(updated), recOf(updated).sources[0]?.cells[1][1], await banner(), await badges(groupedId), s.graphs.find((g) => g.tableId === groupedId).id,
      s.graphs.find((g) => g.tableId === groupedId).spec.cells[1][0][1], await toast()],
    ['48.5', '2.0', true, false, '48.5', null, ['combined'], groupedGraph.id, 48.5, 'Updated “Infarct size — male + female” from its source tables.']);
  ok('the source tables were not touched by Keep or Update', tableOf(s, 't1').rows[1][1] === '48.5' && tableOf(s, 't2').rows[0][0] === '2.0' && J(tableOf(s, 't3')) === J(tableOf(JSON.parse(J(project())), 't3')));

  // ---- a test of two of the combined table's groups, run from its graph (no new graph): it must go on meaning those groups ----
  await open('graph', sideGraph.id); await click('#content .view-actions .btn-accent'); await click('.test-opt[data-kind="mannwhitney"]');
  await run(`(()=>{[['#analyze-pair-a',1],['#analyze-pair-b',3]].forEach(([q,v])=>{const x=document.querySelector(q);x.value=String(v);x.dispatchEvent(new Event('change',{bubbles:true}));});})()`);
  await click('#analyze-go'); await delay(150);
  s = await state();
  const shamTest = s.results.find((r) => r.tableId === sideId), shamIds = shamTest ? (shamTest.cols || {}).pair : null;
  equal('fixture: Mann-Whitney of Sham (male) vs Sham (female) on the combined table, recorded by the ids of its two columns',
    [shamTest && shamTest.name, shamTest && shamTest.spec.pair, tableOf(s, sideId).columns.map((c) => c.id || null), s.graphs.filter((g) => g.tableId === sideId).length],
    ['Mann-Whitney: Sham (male) vs Sham (female)', [1, 3], [null, shamIds && shamIds[0], null, shamIds && shamIds[1], null, null], 1]);

  // ---- the combined table was edited by hand ----
  await run(`(()=>{const t=window.StatLabApp.tables.find((x)=>x.id===${J(sideId)});t.rows[0][1]='9.9';t.columns[3].name='Sham, females';})()`);
  await edit('t1', 0, 0, '2.5');
  await open('data', sideId);
  equal('the side-by-side table lists what changed in its sources', (await banner())?.lines, ['Infarct size — male: Sham, row 1 changed 2.1 → 2.5', 'Infarct size — male: MI, row 2 changed 42.5 → 48.5', 'Infarct size — female: Sham, row 1 changed 1.9 → 2.0']);
  await click('#content #combined-update');
  equal('Update on a table edited by hand first lists the edits it would replace (a renamed group is not one)',
    [await run("!document.querySelector('#modal-combine-update').hidden"), await run("Array.from(document.querySelectorAll('#combine-update-edits li'), (n) => n.textContent)"),
      await run("Array.from(document.querySelectorAll('#combine-update-foot button'), (n) => n.textContent)"), tableOf(await state(), sideId).rows[0][1]],
    [true, ['Sham (male), row 1: 2.1 → 9.9'], ['Cancel', 'Update this table', 'Update a copy instead'], '9.9']);
  await shot('06-update-edited');
  const beforeCopy = J(tableOf(await state(), sideId));
  await click('#combine-update-copy');
  s = await state();
  const copyId = (await combinedIds()).find((id) => ![sideId, groupedId].includes(id)), copy = tableOf(s, copyId);
  equal('Update a copy instead leaves the edited table as it is and makes a new one from the sources as they are now, with its graph',
    [J(tableOf(s, sideId)) === beforeCopy, copy.name, copy.rows[0].slice(0, 2), copy.columns[3].name, copy.columns[0].name, recOf(copy).updated, await active(), s.graphs.filter((g) => g.tableId === copyId).map((g) => [g.name, g.spec.chartType, g.spec.opts.colors[0]]),
      s.tables.map((t) => t.id).indexOf(copyId) - s.tables.map((t) => t.id).indexOf(sideId), await badges(copyId)],
    [true, 'Infarct size by sex (updated)', ['38.2', '2.5'], 'Sham, females', 'MI, males', true, 'data:' + copyId, [['Infarct size by sex (updated)', 'dot', '#C31418']], 1, ['combined']]);
  const copyTest = s.results.find((r) => r.tableId === copyId), copyGraph = s.graphs.find((g) => g.tableId === copyId);
  equal('the copy’s test is of the same two groups: its columns were rebuilt from the sources and kept the ids the test records',
    [copyTest && copyTest.cols, copyTest && copyTest.spec.pair, copy.columns.map((c) => c.id || null), copyGraph.spec.opts.sig.map((b) => b.name), copyGraph.spec.unavailable || null],
    [{ pair: shamIds }, [1, 3], [null, shamIds[0], null, shamIds[1], null, null], ['Sham (male) vs Sham, females'], null]);
  await open('data', sideId); await click('#content #combined-update'); await click('#combine-update-here');
  s = await state();
  equal('Update this table rebuilds the columns too, and the test is still of the same two groups',
    [s.results.find((r) => r.id === shamTest.id).spec.pair, tableOf(s, sideId).columns.map((c) => c.id || null), s.graphs.find((g) => g.id === sideGraph.id).spec.opts.sig.map((b) => b.name), s.graphs.find((g) => g.id === sideGraph.id).spec.unavailable || null],
    [[1, 3], [null, shamIds[0], null, shamIds[1], null, null], ['Sham (male) vs Sham, females'], null]);
  equal('Update this table replaces the edit and keeps the renamed group', [tableOf(s, sideId).rows[0].slice(0, 2), tableOf(s, sideId).columns[3].name, recOf(tableOf(s, sideId)).names, await banner()],
    [['38.2', '2.5'], 'Sham, females', { 'c|t1|MI': 'MI, males', 'c|t2|Sham': 'Sham, females' }, null]);

  // ---- saved with the project ----
  await open('data', groupedId); await click('#content #combined-update');
  s = await state();
  ok('a table that was not edited by hand is updated without asking', tableOf(s, groupedId).rows[0][0] === '2.5' && await run("document.querySelector('#modal-combine-update').hidden") && (await banner()) === null);
  ok('the project is saved at version 29 with the records, and reopens with them', s.v === 29 && await load(s) && J((await state()).tables.map((t) => t.combinedFrom || null)) === J(s.tables.map((t) => t.combinedFrom || null)) &&
    (await combinedIds()).length === 3 && J(await badges(groupedId)) === J(['combined']));
  const gone = JSON.parse(J(s)); gone.tables = gone.tables.filter((t) => t.id !== 't2'); gone.graphs = gone.graphs.filter((g) => g.tableId !== 't2');
  gone.figures[0].panels = gone.figures[0].panels.filter((p) => p.graphId !== 'g2');
  await load(gone); await open('data', groupedId);
  f = await flag();
  ok('a deleted source is not a change: no warning, the ⚠ says it is gone, and its menu item is off', (await banner()) === null && f.tip.includes('“Infarct size — female” is no longer in the project as Column data, so the values saved with this table stand in.') &&
    (await click('#content #combined-flag')) === null && J(await menu()) === J(['Open “Infarct size — male”', 'Open “Infarct size — female” [off: This table is no longer in the project.]']));
  await closeMenu();
  const damaged = JSON.parse(J(s)); recOf(tableOf(damaged, groupedId)).sources = 'none';
  await load(damaged);
  ok('a damaged record is dropped on opening and the table is a plain table', !('combinedFrom' in tableOf(await state(), groupedId)) && tableOf(await state(), groupedId).rows[1][1] === '48.5');

  await groupedChecks();

  // ---- M5: the “Your data” answers (tables[].design) a combined table starts with ----
  const combineWith = async (d1, d2) => {
    const p = project();
    p.tables.find((t) => t.id === 't1').design = d1; p.tables.find((t) => t.id === 't2').design = d2;
    if (!(await load(p))) return { error: 'load' };
    await open('data', 't1'); await click(NAV('t2'), { modifiers: MODS.meta }); await click('#btn-combine');
    await until("!!document.querySelector('#combine-go') && !document.querySelector('#combine-go').disabled", 4000);
    await click('#combine-go');
    await until('window.StatLabApp.tables.some((t) => t.combinedFrom)', 4000);
    const st = await state(), made = st.tables.find((t) => t.combinedFrom);
    return { made: made ? ('design' in made ? made.design : 'none') : 'no table', sources: ['t1', 't2'].map((id) => tableOf(st, id).design || 'none') };
  };
  const same = await combineWith({ normalEvidence: 'normal', unit: 'several' }, { normalEvidence: 'normal', unit: 'several' });
  equal('M5: tables with the same answers: the combined table starts with them', same, { made: { normalEvidence: 'normal', unit: 'several' }, sources: [{ normalEvidence: 'normal', unit: 'several' }, { normalEvidence: 'normal', unit: 'several' }] });
  const differ = await combineWith({ normalEvidence: 'normal' }, { normalEvidence: 'lognormal' });
  equal('M5: tables with different answers: the combined table starts at the defaults (not the first table’s answers)', differ, { made: 'none', sources: [{ normalEvidence: 'normal' }, { normalEvidence: 'lognormal' }] });

  ok('renderer reports no console errors', pageErrors.length === 0);
  if (pageErrors.length) console.log(pageErrors.join('\n'));
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { contextIsolation: true, spellcheck: false, backgroundThrottling: false } });
  win.setContentSize(1440, 900);
  await exercise();
  if (failures.length) throw new Error(failures.length + ' failed: ' + failures.join(' | '));
  console.log(`\n${pass} combine data UI checks passed`);
}).then(() => finish(0)).catch((err) => { console.error(err); finish(1); });

const watchdog = setTimeout(() => { console.error('combine-data-ui watchdog'); finish(1); }, 300000);
function finish(code) {
  clearTimeout(watchdog);
  if (win && !win.isDestroyed()) win.destroy();
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}
