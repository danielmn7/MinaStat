require('./support/headless'); // keep Electron test windows off the screen
// The Analysis navigator sorted by figure: one folder per figure holding the data tables filed
// under it, then "Not in a figure". A figure folder is only a named folder that
// data tables are filed under (right-click or drag). A project may hold figure records
// with panels: their tables are listed in those folders, and the records are
// kept exactly as they were read. Real renderer, real input.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');

const root = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-navigator-figures-'));
app.setPath('userData', temp);
app.setPath('sessionData', temp);

let win, pass = 0;
const failures = [];
const J = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
const run = (code) => win.webContents.executeJavaScript(code, true);
const dbg = (method, params) => win.webContents.debugger.sendCommand(method, params);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
// A failed check is listed and the run goes on, so one run names every check a fault breaks.
function ok(name, value) { if (value) { console.log('PASS', name); pass++; } else { console.log('FAIL', name); failures.push(name); } }
function equal(name, actual, expected) {
  try { assert.deepStrictEqual(actual, expected); ok(name, true); }
  catch (e) { ok(name, false); console.log('  actual  ', J(actual)); console.log('  expected', J(expected)); }
}
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const load = (project) => run(`window.StatLab.loadStateJSON(${J(JSON.stringify(project))})`);
const toast = () => run("(()=>{const t=document.querySelector('#toast');return t.hidden?'':t.textContent;})()");
const hideToast = () => run("void (document.querySelector('#toast').hidden = true)");
async function point(selector, index = 0) {
  const p = await run(`(()=>{const n=document.querySelectorAll(${J(selector)})[${index}];if(!n)return {error:'Missing '+${J(selector)}};n.scrollIntoView({block:'nearest'});const r=n.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()`);
  assert.ok(!p.error, p.error);
  return p;
}
async function click(selector, index = 0, button = 'left') {
  const p = await point(selector, index);
  await dbg('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'none', ...p });
  await dbg('Input.dispatchMouseEvent', { type: 'mousePressed', button, clickCount: 1, ...p });
  await dbg('Input.dispatchMouseEvent', { type: 'mouseReleased', button, clickCount: 1, ...p });
}
// A real drag: press on the source, move until Chromium starts the drag (its data comes from
// the page's own dragstart), then enter, hover and drop on the target.
async function drag(from, to) {
  const a = await point(from), b = await point(to);
  await dbg('Input.setInterceptDrags', { enabled: true });
  const started = new Promise((resolve) => {
    const onMessage = (event, method, params) => { if (method === 'Input.dragIntercepted') { win.webContents.debugger.off('message', onMessage); resolve(params.data); } };
    win.webContents.debugger.on('message', onMessage);
    setTimeout(() => { win.webContents.debugger.off('message', onMessage); resolve(null); }, 4000);
  });
  await dbg('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...a });
  for (let i = 1; i <= 4; i++) await dbg('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'left', buttons: 1, x: a.x + i * 4, y: a.y + i * 3 });
  const data = await started;
  let highlighted = false;
  if (data) {
    for (const type of ['dragEnter', 'dragOver']) await dbg('Input.dispatchDragEvent', { type, data, ...b });
    highlighted = await run(`!!document.querySelector('.nav-figure-head.nav-drop')`);
    await dbg('Input.dispatchDragEvent', { type: 'drop', data, ...b });
  }
  await dbg('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...b });
  await dbg('Input.setInterceptDrags', { enabled: false });
  // The debugger's drag leaves Chromium waiting for the pointer to settle: the next press would be dropped.
  await click('#navigator .nav-head > span');
  return { started: !!data, types: data ? data.items.map((i) => i.mimeType) : [], highlighted };
}
async function type(selector, text) {
  await run(`(()=>{const n=document.querySelector(${J(selector)});n.focus();n.select();})()`);
  if (text) await dbg('Input.insertText', { text });
  else await run(`(()=>{const n=document.querySelector(${J(selector)});n.value='';n.dispatchEvent(new Event('input',{bubbles:true}));})()`);
}
const menuLabels = () => run(`Array.from(document.querySelectorAll('#ctx-menu .ctx-item'), (i) => i.textContent)`);
async function menuPick(label) {
  const labels = await menuLabels();
  assert.ok(labels.includes(label), 'Menu offers ' + label + ' (has ' + labels.join(' | ') + ')');
  await click('#ctx-menu .ctx-item', labels.indexOf(label));
}
const TABLE = (id, scope = '') => `${scope} .nav-item[data-view="data"][data-id="${id}"]`;
const HEAD = (id) => `.nav-figure[data-figure-id="${id}"] > .nav-figure-head`;
// Every folder as drawn: [figure id ('' = Not in a figure), name, open, count shown, rows as "table:badges"].
const folders = () => run(`Array.from(document.querySelectorAll('#nav-tables > .nav-figure')).map((f) => [f.dataset.figureId,
  f.querySelector('.nav-figure-toggle .nav-label').textContent, f.querySelector('.nav-figure-toggle').getAttribute('aria-expanded') === 'true',
  f.querySelector('.nav-figure-head > .nav-count').textContent,
  Array.from(f.querySelectorAll(':scope > .nav-figure-body > .nav-branch')).map((b) => b.dataset.tableId + ':' + Array.from(b.querySelectorAll(':scope > .nav-table-row .nav-badge'), (x) => x.textContent).join(' '))])`);
const rowsOf = async (id) => ((await folders()).find((f) => f[0] === id) || [0, 0, 0, 0, null])[4];
const flat = () => run(`Array.from(document.querySelectorAll('#nav-tables > .nav-branch')).map((b) => b.dataset.tableId + ':' + Array.from(b.querySelectorAll(':scope > .nav-table-row .nav-badge'), (x) => x.textContent).join(' '))`);
const pressed = () => run(`['figure','table'].filter((g) => document.querySelector('#nav-group-' + g).getAttribute('aria-pressed') === 'true')`);
// The badges of one table row (title included) and whether the drawn page holds any "planned" or panel-letter mark.
const badgesOf = (selector) => run(`Array.from(document.querySelector(${J(selector)}).querySelectorAll('.nav-badge'), (b) => [b.textContent, b.title])`);
// Answer window.confirm with `answer` and record each message it is asked with.
const stubConfirm = (answer) => run(`void (window.__confirms = [], window.confirm = (m) => { window.__confirms.push(String(m)); return ${answer ? 'true' : 'false'}; })`);
const confirms = () => run('window.__confirms');
const mainFigures = (s) => s.figures.filter((f) => f.series !== 'supplemental');

const table = (id, name) => ({ id, type: 'column', name, columns: [{ name: 'Control', role: 'y' }, { name: 'Treated', role: 'y' }], rows: [['10', '18'], ['12', '20'], ['11', '19']] });
const graph = (id, tableId, name) => ({ id, tableId, name, spec: { chartType: 'dot', groups: [{ name: 'Control', values: [10, 12, 11] }, { name: 'Treated', values: [18, 20, 19] }], opts: { yLabel: name } } });
const hole = (id) => ({ id, kind: 'other', note: 'x', w: 200, h: 120 });
// As a version-10 MinaStat saved it: figures and graphs, and nothing about folders or plans.
const older = () => ({ v: 10, counter: 1,
  tables: [table('t1', 'Ejection fraction'), table('t2', 'Heart weight'), table('t3', 'Nppa mRNA'), table('t4', 'Fibrosis area'), table('t5', 'Tibia length'), table('t6', 'Pilot dose')],
  results: [],
  graphs: [graph('g1', 't1', 'EF bars'), graph('g1b', 't1', 'EF over time'), graph('g2', 't2', 'HW/TL'), graph('g3', 't3', 'Nppa'), graph('g4', 't4', 'Fibrosis')],
  figures: [
    { id: 'fs1', name: 'Figure S1', autoName: true, series: 'supplemental', panels: [{ id: 'p1', kind: 'graph', graphId: 'g1b' }, hole('p2')] },
    { id: 'f1', name: 'Figure 1', autoName: true, panels: [hole('p1'), { id: 'p2', kind: 'graph', graphId: 'g3' }, { id: 'p3', kind: 'graph', graphId: 'g1' }] },
    { id: 'f2', name: 'Figure 2', autoName: true, panels: [{ id: 'p1', kind: 'graph', graphId: 'g2' }] }],
  active: { view: 'data', id: 't4' }, navigator: { collapsed: [] } });

async function exercise() {
  const pageErrors = [];
  win.webContents.on('console-message', (details) => { if (details.level === 'error') pageErrors.push(details.message); });
  await win.loadFile(path.join(root, 'index.html'));
  win.webContents.debugger.attach('1.3');
  await stubConfirm(true);

  // 1. A project with no figures keeps its single list.
  ok('a project without figures loads', await load({ v: 10, counter: 1, tables: [table('t1', 'Ejection fraction'), table('t2', 'Heart weight')], results: [], graphs: [graph('g1', 't1', 'EF bars')] }));
  equal('with no figure there are no folders, only the list of tables', [await folders(), await flat()], [[], ['t1:', 't2:']]);
  equal('By figure is the grouping an older project opens with', await pressed(), ['figure']);
  ok('opening an older project that has no figures says nothing about folders', !/sorted by figure/.test(await toast()));

  // 2. An older project with figures is sorted when it opens, with nothing for the author to do.
  ok('the version-10 project loads', await load(older()));
  equal('opening an older project sorts its tables into one folder per figure (main, then supplemental), then Not in a figure; a table in two figures counts the other', await folders(), [
    ['f1', 'Figure 1', true, '2', ['t3:', 't1:+1']],
    ['f2', 'Figure 2', true, '1', ['t2:']],
    ['fs1', 'Figure S1', true, '1', ['t1:+1']],
    ['', 'Not in a figure', true, '3', ['t4:', 't5:', 't6:']]]);
  ok('the first opening of an older project says the tables are now sorted by figure', /sorted by figure/.test(await toast()) && /By table/.test(await toast()));
  const first = await state();
  ok('the sorted project is saved at the current version with nothing added for membership', first.v === 29 && !('plans' in first.navigator) && !('group' in first.navigator) &&
    J(first.figures.map((f) => f.panels)) === J([older().figures[1], older().figures[2], older().figures[0]].map((f) => first.figures.find((x) => x.id === f.id).panels)));
  await hideToast();
  ok('reopening the project once it is saved at the current version does not repeat the message', await load(first) && !(await toast()));
  equal('graph rows carry the figure they are in, and nothing else', await run(`Array.from(document.querySelectorAll('.nav-figure[data-figure-id="f1"] .nav-item[data-view="graph"]'), (n) => n.dataset.id + ':' + Array.from(n.querySelectorAll('.nav-badge'), (b) => b.textContent).join(' '))`),
    ['g3:Fig 1', 'g1:Fig 1', 'g1b:Fig S1']);
  ok('a table used in another figure says which on hover', await run(`document.querySelector(${J(TABLE('t1', '.nav-figure[data-figure-id="f1"]') + ' .nav-badge-also')}).title === 'Also in Figure S1'`));
  ok('a graph\'s label explains itself on hover', await run(`document.querySelector(${J('.nav-figure[data-figure-id="f1"] .nav-item[data-view="graph"][data-id="g3"] .nav-badge')}).title === 'In Figure 1'`));
  ok('the open table is marked wherever it is listed', await run(`document.querySelectorAll('.nav-item.active[data-id="t4"]').length === 1`));
  ok('no folder has a button that opens a figure elsewhere', await run(`!document.querySelector('.nav-figure-open')`));
  if (process.env.STATLAB_NAV_FIGURES_EVIDENCE) fs.writeFileSync(path.join(process.env.STATLAB_NAV_FIGURES_EVIDENCE, 'nav-by-figure.png'), (await win.webContents.capturePage()).toPNG());

  // 3. Folders open and close; a table listed twice opens and closes in both places.
  await click(HEAD('f2') + ' .nav-figure-toggle');
  ok('clicking a folder name closes it, and the choice is saved', (await folders())[1][2] === false && (await state()).navigator.collapsed.includes('figure:f2') &&
    await run(`document.querySelector('.nav-figure[data-figure-id="f2"] > .nav-figure-body').hidden`));
  await click(HEAD('f2') + ' .nav-figure-toggle');
  ok('clicking again opens it', (await folders())[1][2] === true && !(await state()).navigator.collapsed.includes('figure:f2'));
  const twin = `.nav-branch[data-table-id="t1"] > .nav-table-row > .nav-toggle`;
  await click(twin, 0);
  equal('closing a table listed under two figures closes it in both', await run(`Array.from(document.querySelectorAll(${J(twin)}), (b) => b.getAttribute('aria-expanded') + '/' + b.closest('.nav-branch').querySelector(':scope > .nav-children').hidden)`), ['false/true', 'false/true']);
  await click(twin, 1);
  equal('and opening it from the other folder opens both', await run(`Array.from(document.querySelectorAll(${J(twin)}), (b) => b.getAttribute('aria-expanded'))`), ['true', 'true']);
  ok('every disclosure names a list that exists once', await run(`Array.from(document.querySelectorAll('#navigator [aria-controls]')).every((b) => document.querySelectorAll('#' + CSS.escape(b.getAttribute('aria-controls'))).length === 1)`));

  // 3b. Collapse all / Expand all in the Data tables heading.
  const COLLAPSE = '#btn-nav-collapse';
  const collapseButton = () => run(`(()=>{const b=document.querySelector(${J(COLLAPSE)});if(!b)return null;const a=document.querySelector('#btn-graph-all').getBoundingClientRect(),r=b.getBoundingClientRect();
    return {label:b.getAttribute('aria-label'),expanded:b.getAttribute('aria-expanded'),disabled:b.disabled,title:b.dataset.uiTip||'',nativeTitle:b.hasAttribute('title'),leftOfAll:r.right<=a.left&&Math.abs((r.top+r.bottom)-(a.top+a.bottom))<=2};})()`);
  const disclosures = () => run(`Array.from(document.querySelectorAll('#nav-tables [data-nav-key]'), (b) => b.getAttribute('aria-expanded'))`);
  const visibleRows = () => run(`Array.from(document.querySelectorAll('#nav-tables .nav-item')).filter((n) => n.checkVisibility()).map((n) => n.dataset.view + ':' + n.dataset.id)`);
  const b0 = await collapseButton();
  ok('the Data tables heading has a Collapse all button just left of ◧ All, which says what it shows', !!b0 && b0.label === 'Collapse all' && b0.expanded === 'true' && !b0.disabled && b0.leftOfAll && /show only the figure folders/.test(b0.title));
  // MinaStat's own tooltip, shown at once on a real hover or keyboard focus; no slow native title repeats it.
  const tipFor = async (selector) => {
    if (!(await run(`!!document.querySelector(${J(selector)})`))) return null;
    const p = await point(selector);
    await dbg('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'none', x: p.x, y: p.y });
    const tip = await run(`(()=>{const t=document.querySelector('#ui-tooltip'),b=document.querySelector(${J(selector)});return t&&!t.hidden&&b.getAttribute('aria-describedby')==='ui-tooltip'&&!b.hasAttribute('title')?t.textContent:null;})()`);
    await dbg('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'none', x: p.x, y: p.y + 400 });
    return tip;
  };
  equal('hovering the sidebar heading buttons shows what each does at once, with no native title as well',
    [await tipFor(COLLAPSE), await tipFor('#btn-graph-all')],
    ['Collapse all: show only the figure folders. Open a folder to see its tables.', 'Graph all: create or refresh one graph for every data table']);
  await run(`document.querySelector(${J(COLLAPSE)}) && document.querySelector(${J(COLLAPSE)}).focus()`);
  ok('the same tip shows when the button is reached from the keyboard', await run(`(()=>{const t=document.querySelector('#ui-tooltip');return !!t&&!t.hidden&&/^Collapse all/.test(t.textContent);})()`));
  await run('document.activeElement && document.activeElement.blur()');
  if (b0) await click(COLLAPSE);
  const shut = await state();
  ok('Collapse all closes every folder, table and Results/Graphs list, leaving only the figure folders', (await folders()).every((f) => f[2] === false) &&
    (await disclosures()).every((x) => x === 'false') && (await visibleRows()).length === 0);
  ok('and the choice is saved like the carets\' own', ['figure:f1', 'figure:f2', 'figure:fs1', 'figure:none', 'data:t1', 'graph:t1'].every((k) => shut.navigator.collapsed.includes(k)));
  equal('the closed folder holding the open table (Not in a figure) is marked, and only that one', await run(`Array.from(document.querySelectorAll('.nav-figure-head.has-active-child'), (h) => h.parentElement.dataset.figureId)`), ['']);
  ok('the button then reads Expand all, and its tip says what that opens', J(await collapseButton()) !== 'null' && (await collapseButton()).label === 'Expand all' && (await collapseButton()).expanded === 'false' &&
    (await tipFor(COLLAPSE)) === 'Expand all: open every figure folder, table and its results and graphs');
  if (b0) await click(HEAD('f1') + ' .nav-figure-toggle');
  equal('opening one folder after Collapse all shows just its tables, each closed', await visibleRows(), ['data:t3', 'data:t1']);
  ok('with a folder open the button reads Collapse all again', ((await collapseButton()) || {}).label === 'Collapse all');
  if (b0) await click(COLLAPSE);
  ok('Collapse all closes that folder again', (await folders()).every((f) => f[2] === false));
  await run(`document.querySelector(${J(COLLAPSE)}) && document.querySelector(${J(COLLAPSE)}).focus()`);
  await dbg('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await dbg('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  ok('Expand all (here from the keyboard) opens every folder, table and list and nothing stays saved as closed', (await folders()).every((f) => f[2] === true) &&
    (await disclosures()).every((x) => x === 'true') && (await state()).navigator.collapsed.length === 0 && ((await collapseButton()) || {}).label === 'Collapse all' &&
    await run(`document.activeElement === document.querySelector(${J(COLLAPSE)})`));

  // 4. The filter.
  await click(HEAD('fs1') + ' .nav-figure-toggle');
  await type('#nav-filter', 'fig 1');
  equal('typing a figure number lists the tables in that figure only, opening the folder', (await folders()).map((f) => [f[0], f[2], f[4]]), [['f1', true, ['t3:', 't1:+1']]]);
  await type('#nav-filter', 'fig 2');
  equal('typing another figure number lists that folder\'s tables', (await folders()).map((f) => [f[0], f[2], f[4]]), [['f2', true, ['t2:']]]);
  await type('#nav-filter', 'figure 2');
  equal('typing the figure\'s name does the same', (await folders()).map((f) => [f[0], f[4]]), [['f2', ['t2:']]]);
  await type('#nav-filter', 'fig s1');
  equal('typing a figure lists what it holds, even while its folder was closed', (await folders()).map((f) => [f[0], f[2], f[4]]), [['fs1', true, ['t1:+1']]]);
  await click(HEAD('fs1') + ' .nav-figure-toggle');
  ok('a folder cannot be closed while a filter is typed', (await folders())[0][2] === true);
  await type('#nav-filter', 'nppa');
  equal('typing a graph or table name finds its table', (await folders()).map((f) => [f[0], f[4]]), [['f1', ['t3:']]]);
  await type('#nav-filter', 'not in a figure');
  equal('typing not in a figure lists the tables filed under no figure', (await folders()).map((f) => [f[0], f[4]]), [['', ['t4:', 't5:', 't6:']]]);
  await type('#nav-filter', 'zzz');
  ok('a filter with no match says so', (await folders()).length === 0 && await run(`document.querySelector('#nav-tables').textContent === 'No tables match'`));
  await type('#nav-filter', '');
  equal('clearing the filter brings every folder back as the author left it', (await folders()).map((f) => [f[0], f[2]]), [['f1', true], ['f2', true], ['fs1', false], ['', true]]);
  ok('the filter is never saved', !/zzz|nppa"/.test(J((await state()).navigator)));
  await click(HEAD('fs1') + ' .nav-figure-toggle');

  // 5. Filing a table under a figure from the right-click menu.
  await click(TABLE('t5'), 0, 'right');
  ok('a table in no figure offers File under figure', (await menuLabels()).includes('▤ File under figure…') && await run(`Array.from(document.querySelectorAll('#ctx-menu .ctx-item')).find((i) => i.textContent === '▤ File under figure…').getAttribute('aria-disabled') === 'false'`));
  await menuPick('▤ File under figure…');
  equal('the menu lists every figure, No figure (ticked) and New figure', await menuLabels(), ['Figure 1', 'Figure 2', 'Figure S1', '✓ No figure', '＋ New figure']);
  await hideToast();
  await menuPick('Figure 2');
  equal('the table moves into that folder, after its own tables, with no badge inside the folder', [await rowsOf('f2'), await rowsOf('')], [['t2:', 't5:'], ['t4:', 't6:']]);
  equal('the filing is saved with the project', (await state()).navigator.plans, { t5: 'f2' });
  equal('and a toast says where the table was filed', await toast(), '"Tibia length" filed under Figure 2');
  await click(TABLE('t5'), 0, 'right'); await menuPick('▤ File under figure…');
  ok('the menu ticks where the table is filed', (await menuLabels()).includes('✓ Figure 2') && (await menuLabels()).includes('No figure'));
  await hideToast();
  await menuPick('No figure');
  equal('No figure takes it out again and nothing stays saved', [await rowsOf(''), 'plans' in (await state()).navigator], [['t4:', 't5:', 't6:'], false]);
  equal('and a toast says so', await toast(), '"Tibia length" moved to Not in a figure');
  await click(TABLE('t3'), 0, 'right');
  equal('a table with a graph in a figure cannot be filed by hand, and the menu says why', await run(`(()=>{const i=Array.from(document.querySelectorAll('#ctx-menu .ctx-item')).find((x) => x.textContent === '▤ File under figure…');return [i.getAttribute('aria-disabled'), i.title];})()`),
    ['true', 'Belongs to Figure 1 as saved in this project and cannot be moved here.']);
  await run(`document.querySelector('#ctx-menu').remove()`);

  // 6. Filing by dragging a table onto a folder.
  await hideToast();
  const d1 = await drag(TABLE('t6'), HEAD('f1'));
  ok('dragging a table starts a drag that carries only MinaStat\'s own table type', d1.started && J(d1.types) === J(['application/x-statlab-table']));
  ok('the folder under the pointer is marked as a place to drop', d1.highlighted);
  equal('dropping a table on a folder files it there', [await rowsOf('f1'), (await state()).navigator.plans], [['t3:', 't1:+1', 't6:'], { t6: 'f1' }]);
  ok('and says so', (await toast()) === '"Pilot dose" filed under Figure 1');
  const before = J(await state());
  await hideToast();
  await drag(TABLE('t2'), HEAD('f1'));
  ok('dropping a table that is part of another figure changes nothing and says why', J(await state()) === before &&
    (await toast()) === '"Heart weight" belongs to Figure 2 as saved in this project and cannot be moved here.' && J(await rowsOf('f1')) === J(['t3:', 't1:+1', 't6:']));
  await hideToast();
  await drag(TABLE('t6'), HEAD(''));
  equal('dropping it on Not in a figure takes the filing away', [await rowsOf(''), 'plans' in (await state()).navigator], [['t4:', 't5:', 't6:'], false]);
  equal('and says so', await toast(), '"Pilot dose" moved to Not in a figure');
  ok('nothing stays marked after a drop', await run(`!document.querySelector('.nav-drop')`));

  // 7. A table whose graph is in no figure can be filed.
  await drag(TABLE('t4'), HEAD('f2'));
  equal('a table with a graph that is in no figure can be filed under a figure', await rowsOf('f2'), ['t2:', 't4:']);

  // 8. ＋ New figure, below the folders, makes an empty folder to file tables under.
  ok('New figure sits below the last folder', await run(`document.querySelector('#nav-tables').lastElementChild.contains(document.querySelector('#btn-nav-figure'))`));
  await hideToast();
  await click('#btn-nav-figure');
  const made = (await folders())[2];
  equal('New figure adds an empty folder that says how to use it', [made[1], made[3], made[4], await run(`document.querySelectorAll('#nav-tables > .nav-figure')[2].querySelector('.nav-empty').textContent`)],
    ['Figure 3', '0', [], 'No tables yet. Drag one here to file it.']);
  equal('the new figure is exactly an empty folder record', (await state()).figures.find((f) => f.id === made[0]),
    { id: made[0], name: 'Figure 3', series: 'main', autoName: true, panels: [], layoutMode: 'free', layoutScale: 1 });
  equal('and a toast says what to do with it', await toast(), 'Figure 3 created. Drag data tables onto it to file them.');
  await drag(TABLE('t5'), HEAD(made[0]));
  equal('a table can be filed under the empty figure', [await rowsOf(made[0]), (await state()).navigator.plans], [['t5:'], { t4: 'f2', t5: made[0] }]);

  // 9. By table: the single list, with the figure each table is filed under.
  await click('#nav-group-table');
  equal('By table lists every table once, in table order, with its figure', [await folders(), await flat(), await pressed()],
    [[], ['t1:Fig 1 Fig S1', 't2:Fig 2', 't3:Fig 1', 't4:Fig 2', 't5:Fig 3', 't6:'], ['table']]);
  equal('a table filed by hand says so on hover; one in a figure says where it is', [await badgesOf(TABLE('t4')), await badgesOf(TABLE('t1'))],
    [[['Fig 2', 'Filed under Figure 2']], [['Fig 1', 'In Figure 1'], ['Fig S1', 'In Figure S1']]]);
  ok('nothing says planned, and no letter is drawn beside a graph', await run(`!/planned/i.test(document.querySelector('#navigator').textContent) && !document.querySelector('.nav-badge-planned')`));
  ok('the grouping is saved with the project', (await state()).navigator.group === 'table');
  await type('#nav-filter', 'fig 2');
  equal('the filter works on the single list too', await flat(), ['t2:Fig 2', 't4:Fig 2']);
  await type('#nav-filter', '');
  const byTable = await collapseButton();
  if (byTable) await click(COLLAPSE);
  ok('in By table, Collapse all says it shows only the data tables, and does', !!byTable && /show only the data tables/.test(byTable.title) &&
    J(await visibleRows()) === J(['t1', 't2', 't3', 't4', 't5', 't6'].map((id) => 'data:' + id)) && ((await collapseButton()) || {}).label === 'Expand all');
  if (byTable) await click(COLLAPSE);
  const saved = await state();
  await load({ v: 11, tables: [], results: [], graphs: [] });
  ok('with no tables Collapse all is unavailable', ((await collapseButton()) || {}).disabled === true);
  ok('the saved project reopens', await load(saved));
  equal('grouping, filings and closed folders survive saving and reopening', [await pressed(), (await state()).navigator, J(await state()) === J(saved)], [['table'], saved.navigator, true]);
  await click('#nav-group-figure');
  ok('By figure is not written, being the default', !('group' in (await state()).navigator) && (await folders()).length === 5);

  // 10. Opening a result or graph shows it even when its folder was closed.
  await click(HEAD('f1') + ' .nav-figure-toggle');
  ok('(Figure 1\'s folder is closed)', (await folders())[0][2] === false);
  await run(`document.querySelector('#nav-tables .nav-item[data-view="graph"][data-id="g3"]').click()`);
  ok('opening a graph opens the folder that holds its table', (await folders())[0][2] === true && await run(`document.querySelector('.nav-item.active').dataset.id === 'g3'`));

  // 11. Filings end with their table or figure.
  const beforeDelete = await state();
  await stubConfirm(false);
  await click(HEAD(made[0]), 0, 'right'); await menuPick('🗑 Delete figure');
  equal('deleting a folder with a table filed under it asks first, naming the figure and what stays', await confirms(), ['Delete "Figure 3"? Its 1 table will stay in the project, under Not in a figure.']);
  ok('Cancel changes nothing', J(await state()) === J(beforeDelete) && (await folders()).some((f) => f[0] === made[0]));
  await stubConfirm(true);
  await click(HEAD(made[0]), 0, 'right'); await menuPick('🗑 Delete figure');
  const afterDelete = await state();
  equal('OK deletes the folder, takes its filings away and lists its table under Not in a figure', [await rowsOf(''), afterDelete.navigator.plans, afterDelete.figures.some((f) => f.id === made[0])], [['t5:', 't6:'], { t4: 'f2' }, false]);
  ok('tables, results and graphs are never deleted', J([afterDelete.tables, afterDelete.results, afterDelete.graphs]) === J([beforeDelete.tables, beforeDelete.results, beforeDelete.graphs]));
  equal('a toast says the folder was deleted', await toast(), 'Figure 3 deleted.');
  await click(TABLE('t4'), 0, 'right'); await menuPick('🗑 Delete table & related');
  ok('deleting a table deletes its filing', !('plans' in (await state()).navigator) && J(await rowsOf('f2')) === J(['t2:']));
  ok('a filing for a table or figure that is not in the file is not loaded', await load(Object.assign(older(), { v: 11, navigator: { collapsed: ['figure:f1', 'figure:gone'], plans: { t5: 'gone', nope: 'f1', t6: 'f1' } } })) &&
    J((await state()).navigator) === J({ collapsed: ['figure:f1'], plans: { t6: 'f1' } }) && (await folders())[0][2] === false);

  // 12. ＋ New table and ＋ New figure at the top of the sidebar. A missing control fails its check by name.
  const has = (selector) => run(`!!document.querySelector(${J(selector)})`);
  const press = async (selector) => { if (await has(selector)) await click(selector); };
  const NEW_TABLE = '#btn-nav-table', NEW_FIGURE = '#btn-nav-figure-top';
  const sidebar = () => ({ v: 11, counter: 1, tables: [table('t1', 'Ejection fraction'), table('t2', 'Heart weight'), table('t3', 'Nppa mRNA')], results: [], graphs: [graph('g1', 't1', 'EF bars')],
    figures: [{ id: 'fe', name: 'Figure 1', autoName: true, panels: [] },
      { id: 'fp', name: 'Figure 2', autoName: true, panels: [{ id: 'p1', kind: 'graph', graphId: 'g1' }] },
      { id: 'fd', name: 'Figure 3', autoName: true, layoutMode: 'free', panels: [],
        drawings: [{ id: 'd1', type: 'text', panelId: null, x: 30, y: 40, text: 'n.s.', anchor: 'start', rot: 0, style: { sizePt: 6 }, color: '#000000' }] }],
    active: { view: 'data', id: 't3' }, navigator: { collapsed: [], plans: { t2: 'fe' } } });
  // The row as drawn: right under the heading, above the filter, both buttons visible, sharing its width, text not cut.
  const topRow = () => run(`(()=>{const head=document.querySelector('#navigator .nav-head'),row=document.querySelector('#navigator .nav-new'),tools=document.querySelector('#navigator .nav-tools');
    const bs=[${J(NEW_TABLE)},${J(NEW_FIGURE)}].map((s)=>document.querySelector(s));if(!row||!bs.every(Boolean))return null;
    const h=head.getBoundingClientRect(),r=row.getBoundingClientRect(),t=tools.getBoundingClientRect(),a=bs[0].getBoundingClientRect(),b=bs[1].getBoundingClientRect();
    return {order:head.nextElementSibling===row&&row.nextElementSibling===tools,between:r.top>=h.bottom-0.5&&r.bottom<=t.top+0.5,shown:bs.every((x)=>x.checkVisibility()),
      labels:bs.map((x)=>x.textContent),fits:bs.every((x)=>x.scrollWidth<=x.clientWidth)&&a.left>=r.left&&b.right<=r.right+0.5&&a.right<=b.left,even:Math.abs(a.width-b.width)<=1};})()`);
  const rowOk = (g) => !!g && g.order && g.between && g.shown && g.fits && g.even && J(g.labels) === J(['＋ New table', '＋ New figure']);
  ok('the sidebar project loads', await load(sidebar()));
  await hideToast();
  const rowByFigure = await topRow();
  await type('#nav-filter', 'heart');
  const rowFiltered = await topRow();
  await type('#nav-filter', '');
  await click('#nav-group-table');
  const rowByTable = await topRow();
  await click('#nav-group-figure');
  ok('＋ New table and ＋ New figure share one row directly under the Data tables heading and above the filter, in both groupings and while a filter is typed',
    rowOk(rowByFigure) && rowOk(rowFiltered) && rowOk(rowByTable));
  const NEW_TIP = 'New figure: add an empty figure folder to file data tables under.';
  equal('hovering the top buttons and the one below the folders shows what each does at once, with no native title',
    [await tipFor(NEW_TABLE), await tipFor(NEW_FIGURE), await tipFor('#btn-nav-figure')],
    ['New table: add an empty data table and open it.', NEW_TIP, NEW_TIP]);
  await press(NEW_TABLE);
  const added = await state();
  ok('＋ New table adds an empty table and opens it', added.tables.length === 4 && added.active.view === 'data' && added.active.id === added.tables[3].id &&
    await run(`document.querySelector('.nav-item.active[data-view="data"]').dataset.id === ${J(added.tables[3].id)}`));
  await hideToast();
  await press(NEW_FIGURE);
  const afterTop = await state(), madeTop = afterTop.figures.find((f) => !['fe', 'fp', 'fd'].includes(f.id));
  equal('＋ New figure at the top adds exactly an empty folder record, numbered by its place among the main figures', madeTop,
    { id: madeTop && madeTop.id, name: 'Figure ' + mainFigures(afterTop).length, series: 'main', autoName: true, panels: [], layoutMode: 'free', layoutScale: 1 });
  ok('and it is drawn as a folder, with a toast naming it', (await folders()).some((f) => f[0] === madeTop.id) && (await toast()) === madeTop.name + ' created. Drag data tables onto it to file them.');
  await hideToast();
  await press('#btn-nav-figure');
  const afterBottom = await state(), madeBottom = afterBottom.figures.find((f) => !['fe', 'fp', 'fd', madeTop.id].includes(f.id));
  equal('＋ New figure below the folders adds the same kind of record', madeBottom,
    { id: madeBottom && madeBottom.id, name: 'Figure ' + mainFigures(afterBottom).length, series: 'main', autoName: true, panels: [], layoutMode: 'free', layoutScale: 1 });
  ok('and says so', (await toast()) === madeBottom.name + ' created. Drag data tables onto it to file them.');
  await click('#nav-group-table');
  await type('#nav-filter', 'heart');
  const figuresBefore = (await state()).figures.length;
  await press(NEW_FIGURE);
  ok('pressed in By table, ＋ New figure switches to By figure (saved as that button saves it) and leaves the filter as typed',
    (await state()).figures.length === figuresBefore + 1 && J(await pressed()) === J(['figure']) && !('group' in (await state()).navigator) &&
    await run(`document.querySelector('#nav-filter').value === 'heart'`) && (await folders()).length > 0);
  await type('#nav-filter', '');
  await load({ v: 11, tables: [], results: [], graphs: [] });
  ok('with no tables the top row is still there', rowOk(await topRow()));

  // 13. A figure's folder: right-click to rename or delete it. Not in a figure has no menu.
  await load(sidebar()); await hideToast();
  const menuShape = () => run(`(()=>{const m=document.querySelector('#ctx-menu');return m?Array.from(m.children,(c)=>c.classList.contains('ctx-sep')?'—':c.textContent):null;})()`);
  const closeMenu = () => run(`void (document.querySelector('#ctx-menu') && document.querySelector('#ctx-menu').remove())`);
  const FIGURE_MENU = ['✎ Rename…', '—', '🗑 Delete figure'];
  const deleteItem = () => run(`(()=>{const i=Array.from(document.querySelectorAll('#ctx-menu .ctx-item')).find((x)=>x.textContent==='🗑 Delete figure');return i?{disabled:i.getAttribute('aria-disabled'),title:i.title||''}:null;})()`);
  await click(HEAD('fe'), 0, 'right');
  const figureShape = await menuShape(), emptyItem = await deleteItem();
  await closeMenu();
  await click(HEAD(''), 0, 'right');
  equal('right-clicking a figure\'s folder offers Rename… then Delete figure, and nothing else; Not in a figure has no menu', [figureShape, await menuShape()], [FIGURE_MENU, null]);
  equal('a folder holding no panels can be deleted', emptyItem, { disabled: 'false', title: '' });
  await closeMenu();
  await click(HEAD('fp'), 0, 'right');
  const panelItem = await deleteItem();
  equal('a figure with a panel cannot be deleted here, and the item says why', panelItem, { disabled: 'true', title: 'Holds saved data. This version of MinaStat keeps it as it is.' });
  if (panelItem) await click('#ctx-menu .ctx-item', 1);
  ok('clicking the greyed item leaves the figure in place', !!panelItem && (await state()).figures.some((f) => f.id === 'fp') && (await folders()).some((f) => f[0] === 'fp'));
  await closeMenu();
  await click(HEAD('fd'), 0, 'right');
  equal('a figure with drawings and no panel says so', await deleteItem(), { disabled: 'true', title: 'Holds saved data. This version of MinaStat keeps it as it is.' });
  await closeMenu();
  ok('no folder heading has a button that opens its figure', await run(`!document.querySelector('.nav-figure-open')`));
  // From the keyboard: Shift+F10 or the menu key on the folder's name opens the same menu, its first item focused.
  const keyMenu = async (key) => {
    await run(`document.querySelector(${J(HEAD('fe') + ' .nav-figure-toggle')}).focus()`);
    await dbg('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
    await dbg('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
    const shape = await menuShape(), focused = await run(`document.activeElement && document.activeElement.textContent`);
    await closeMenu();
    return [shape, focused];
  };
  equal('Shift+F10 and the menu key on a folder\'s name open the same menu with its first item focused',
    [await keyMenu({ key: 'F10', code: 'F10', windowsVirtualKeyCode: 121, modifiers: 8 }), await keyMenu({ key: 'ContextMenu', code: 'ContextMenu', windowsVirtualKeyCode: 93 })],
    [[FIGURE_MENU, '✎ Rename…'], [FIGURE_MENU, '✎ Rename…']]);

  // A folder with no tables filed under it is deleted at once.
  await stubConfirm(true);
  await press(NEW_FIGURE);
  const bare = (await state()).figures.find((f) => !['fe', 'fp', 'fd'].includes(f.id));
  await hideToast();
  await click(HEAD(bare.id), 0, 'right'); await menuPick('🗑 Delete figure');
  ok('Delete figure removes a folder with no tables filed under it at once, without asking', !(await state()).figures.some((f) => f.id === bare.id) && (await confirms()).length === 0 &&
    !(await folders()).some((f) => f[0] === bare.id) && (await toast()) === bare.name + ' deleted.');
  // A folder with a table filed under it asks first; Cancel changes nothing, OK deletes the folder and renumbers the others.
  const kept = await state();
  await stubConfirm(false);
  await click(HEAD('fe'), 0, 'right'); await menuPick('🗑 Delete figure');
  equal('Delete figure on a folder with a table filed under it asks, naming the figure and what stays', await confirms(), ['Delete "Figure 1"? Its 1 table will stay in the project, under Not in a figure.']);
  ok('Cancel changes nothing', J(await state()) === J(kept) && (await folders()).some((f) => f[0] === 'fe'));
  await stubConfirm(true);
  await hideToast();
  await click(HEAD('fe'), 0, 'right'); await menuPick('🗑 Delete figure');
  const gone = await state();
  ok('OK deletes the folder, and its filing is gone', !gone.figures.some((f) => f.id === 'fe') && !(await folders()).some((f) => f[0] === 'fe') && !('plans' in gone.navigator));
  ok('the table that was filed under it is listed under Not in a figure', ((await rowsOf('')) || []).includes('t2:'));
  ok('tables, results, graphs and the open item are unchanged', J([gone.tables, gone.results, gone.graphs, gone.active]) === J([kept.tables, kept.results, kept.graphs, kept.active]));
  equal('a toast names the deleted figure', await toast(), 'Figure 1 deleted.');
  equal('automatic names after it renumber (the old Figure 2 is now Figure 1)', gone.figures.map((f) => [f.id, f.name]), [['fp', 'Figure 1'], ['fd', 'Figure 2']]);

  // Rename… uses the navigator's rename form.
  await click(HEAD('fp'), 0, 'right');
  if ((await menuLabels()).includes('✎ Rename…')) await menuPick('✎ Rename…');
  const form = await run(`(()=>{const m=document.querySelector('#modal-rename');return m&&!m.hidden?[document.querySelector('#rename-title').textContent,document.querySelector('#rename-name').value]:null;})()`);
  if (form) {
    await type('#rename-name', 'Hypertrophy');
    await dbg('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await dbg('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  }
  const renamed = (await state()).figures.find((f) => f.id === 'fp');
  ok('Rename… renames the folder, which stops being named automatically', J(form) === J(['Rename figure', 'Figure 1']) &&
    renamed.name === 'Hypertrophy' && renamed.autoName === false && (await folders()).find((f) => f[0] === 'fp')[1] === 'Hypertrophy');
  equal('the renamed folder keeps its number: the next automatic name is by its own place, and the folder after it keeps its name', await (async () => {
    await hideToast(); await press('#btn-nav-figure');
    return (await state()).figures.map((f) => [f.id === 'fd' ? 'fd' : f.id === 'fp' ? 'fp' : 'new', f.name]);
  })(), [['fp', 'Hypertrophy'], ['fd', 'Figure 2'], ['new', 'Figure 3']]);
  await type('#nav-filter', 'hypertrophy');
  equal('typing a folder\'s own name lists the tables in it', (await folders()).map((f) => [f[0], f[4]]), [['fp', ['t1:']]]);
  await type('#nav-filter', '');

  // 14. A figure record that came with a layout: a record with panels is kept exactly and cannot be changed here.
  const HEX = 'ab'.repeat(32);
  const carried = () => ({ id: 'f_x', name: 'Figure 1', series: 'main', autoName: true, layoutMode: 'free', layoutScale: 0.8, extra: 'kept text', somethingUnknown: { a: [1, 2] },
    panels: [{ id: 'p1', kind: 'graph', graphId: 'g1', x: 10, y: 20, sigOffset: { all: 3 } }, { id: 'p2', kind: 'other', ref: HEX }] });
  const assets = () => [{ id: HEX, format: 'png', name: 'file.png', width: 10, height: 10 }];
  const carriedProject = () => ({ v: 29, counter: 1, tables: [table('t1', 'Ejection fraction'), table('t2', 'Heart weight'), table('t3', 'Nppa mRNA')], results: [], graphs: [graph('g1', 't1', 'EF bars')],
    figures: [carried()], assets: assets(), active: { view: 'data', id: 't3' }, navigator: { collapsed: [] } });
  ok('a project carrying a figure with panels and an image loads', await load(carriedProject()));
  await hideToast();
  equal('the table of the figure\'s graph is listed inside the Figure 1 folder, the others under Not in a figure', [await rowsOf('f_x'), await rowsOf('')], [['t1:'], ['t2:', 't3:']]);
  await click('#nav-group-table');
  equal('in By table the table\'s row and the graph\'s row say Fig 1, on hover In Figure 1', [await badgesOf(TABLE('t1')), await badgesOf('#navigator .nav-item[data-view="graph"][data-id="g1"]')],
    [[['Fig 1', 'In Figure 1']], [['Fig 1', 'In Figure 1']]]);
  await click('#nav-group-figure');
  await click(TABLE('t1'), 0, 'right');
  equal('its File under figure item is disabled and says why', await run(`(()=>{const i=Array.from(document.querySelectorAll('#ctx-menu .ctx-item')).find((x) => x.textContent === '▤ File under figure…');return [i.getAttribute('aria-disabled'), i.title];})()`),
    ['true', 'Belongs to Figure 1 as saved in this project and cannot be moved here.']);
  await run(`document.querySelector('#ctx-menu').remove()`);
  await click('#btn-nav-figure');
  const target = (await state()).figures.find((f) => f.id !== 'f_x');
  await hideToast();
  const stateBeforeDrop = J(await state());
  await drag(TABLE('t1'), HEAD(target.id));
  ok('dropping it on another folder files nothing and says why', J(await state()) === stateBeforeDrop && J(await rowsOf(target.id)) === J([]) &&
    (await toast()) === '"Ejection fraction" belongs to Figure 1 as saved in this project and cannot be moved here.');
  await click(HEAD('f_x'), 0, 'right');
  equal('the folder\'s Delete figure is disabled and says why', await deleteItem(), { disabled: 'true', title: 'Holds saved data. This version of MinaStat keeps it as it is.' });
  await closeMenu();
  // Other work in the project leaves the carried record and the image list exactly as they were read.
  await drag(TABLE('t2'), HEAD(target.id));
  equal('another table can be filed under the new folder', [await rowsOf(target.id), (await state()).navigator.plans], [['t2:'], { t2: target.id }]);
  await click(HEAD(target.id), 0, 'right'); await menuPick('✎ Rename…');
  await type('#rename-name', 'Kinetics');
  await dbg('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await dbg('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  equal('the new folder is renamed and keeps its place (Figure 2 is its automatic name)', (await state()).figures.find((f) => f.id === target.id),
    { id: target.id, name: 'Kinetics', series: 'main', autoName: false, panels: [], layoutMode: 'free', layoutScale: 1 });
  await click(TABLE('t3'));
  await click('td.dcell[data-r="0"][data-c="0"]');
  await run(`(() => { const transfer = new DataTransfer(); transfer.setData('text/plain', '99');
    document.querySelector('.sheet-wrap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })); })()`);
  ok('a data cell is edited', await run(`window.StatLabApp.tables.find((t) => t.id === 't3').rows[0][0] === '99'`));
  const after = await state();
  equal('the carried figure is still exactly as it was loaded, every field and the unknown ones included', after.figures.find((f) => f.id === 'f_x'), carried());
  equal('and the image list is exactly as it was loaded', after.assets, assets());
  // Renaming a column that a comparison bracket names, with such a figure present.
  const bracketed = carriedProject();
  // A t test of the two columns, shown on the graph: its bracket is named "Control vs Treated".
  bracketed.results = [{ id: 'r1', name: 't test: Control vs Treated', tableId: 't1', kind: 'unpaired-t', spec: { kind: 'unpaired-t', pair: [0, 1] }, graphId: 'g1' }];
  bracketed.graphs[0].resultId = 'r1';
  bracketed.graphs[0].spec = { unavailable: 'pending', opts: { yLabel: 'EF bars' } };
  bracketed.figures[0].panels[0].sigOffset = { all: 3, each: { 'Control vs Treated': 4 } };
  ok('a project whose figure and graph both name a comparison loads', await load(bracketed));
  await click(TABLE('t1'));
  const errorsBefore = pageErrors.length;
  await run(`(()=>{const i=Array.from(document.querySelectorAll('input.colname')).find((x)=>x.value==='Control');i.dispatchEvent(new FocusEvent('focus'));i.value='Vehicle';i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await delay(150);
  const renamedColumn = await state();
  ok('renaming a column that a comparison bracket names does not throw with such a figure present', pageErrors.length === errorsBefore && renamedColumn.tables[0].columns[0].name === 'Vehicle' &&
    renamedColumn.graphs[0].spec.opts.sig?.[0]?.name === 'Vehicle vs Treated' && J(Object.keys(renamedColumn.figures[0].panels[0].sigOffset?.each || {})) === J(['Vehicle vs Treated']) && renamedColumn.figures[0].panels.length === 2);
  if (pageErrors.length !== errorsBefore || renamedColumn.tables[0].columns[0].name !== 'Vehicle') console.log('  column state', J([pageErrors.slice(errorsBefore), renamedColumn.tables[0].columns, renamedColumn.graphs[0].spec.opts.sig, renamedColumn.figures[0].panels[0]]));

  ok('renderer reports no console errors', pageErrors.length === 0);
  if (pageErrors.length) console.log(pageErrors.join('\n'));
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 1320, height: 860, webPreferences: { contextIsolation: true, spellcheck: false, backgroundThrottling: false } });
  await exercise();
  if (failures.length) throw new Error(failures.length + ' failed: ' + failures.join(' | '));
  console.log(`\n${pass} navigator figure folder checks passed`);
}).then(() => finish(0)).catch((err) => { console.error(err); finish(1); });

const watchdog = setTimeout(() => { console.error('navigator-figures watchdog'); finish(1); }, 150000);
function finish(code) {
  clearTimeout(watchdog);
  if (win && !win.isDestroyed()) win.destroy();
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}
