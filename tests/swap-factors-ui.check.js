require('./support/headless');
// Swapping the factors of a grouped graph, through the real app (graph opts.swapFactors). By default a
// grouped graph draws the table's rows along the x axis and its column groups as the series in the
// legend. Analysis: the top-toolbar button #graph-swap-factors swaps them (real clicks), its instant
// tooltip names what the next click puts where, it keeps its place after Points beside error bars and
// is greyed out (not removed) for a graph without two factors. The colour list and Category order then
// follow the series, a table edit keeps the swap, and
// save -> reopen keeps it. The table itself never changes.
// SWAP_SOFT=1 prints FAIL <name> and carries on (old-bytes proofs). UI_EVIDENCE=<dir> saves screenshots.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow, dialog } = require('electron');
const { revealControls } = require('./support/reveal-controls');
const ProjectFile = require('../electron/project-file');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-swap-'));
const profile = path.join(temp, 'profile');
const scratch = path.join(temp, 'scratch'); fs.mkdirSync(scratch);
for (const key of ['TMPDIR', 'TEMP', 'TMP']) process.env[key] = scratch;
app.setPath('userData', profile); app.setPath('sessionData', profile);
app.on('window-all-closed', () => {});
const SOFT = process.env.SWAP_SOFT === '1', evidenceDir = process.env.UI_EVIDENCE || '';
const savePath = path.join(temp, 'swap.statlab');
dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
dialog.showSaveDialog = async () => ({ canceled: false, filePath: savePath });
dialog.showMessageBox = async () => ({ response: 0 });
let win, pass = 0, failed = 0;
const errors = [];
dialog.showErrorBox = (t, m) => errors.push(t + ': ' + m);
const J = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
const run = (s) => win.webContents.executeJavaScript(s, true);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (name, value) => { if (SOFT && !value) { console.log('FAIL', name); failed++; return; } assert.ok(value, name); console.log('PASS', name); pass++; };
// A named check whose body may throw (a missing control, a wait that timed out): the throw is printed
// and counts as that check failing, by its name.
async function check(name, fn) { let v = false; try { v = await fn(); } catch (e) { console.log('  (' + e.message.split('\n')[0] + ')'); } ok(name, v); }
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const watchdog = setTimeout(() => { console.error('swap-factors-ui watchdog'); finish(1); }, 240000);
function finish(code) { clearTimeout(watchdog); BrowserWindow.getAllWindows().forEach((w) => w.destroy()); fs.rmSync(temp, { recursive: true, force: true }); app.exit(code); }
async function until(s, name = s, ms = 20000) {
  const end = Date.now() + ms;
  while (!await run(s)) { if (Date.now() > end) throw new Error('Timed out: ' + name); await delay(25); }
}
async function mouse(p) { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, ...p }); }
const pointOf = (expr) => run(`(()=>{const n=${expr};if(!n||n.disabled)throw new Error('Bad target '+${J(expr)});n.scrollIntoView({block:'nearest'});const r=n.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()`);
async function click(selector) { await revealControls(win, selector); await mouse(await pointOf(`document.querySelector(${J(selector)})`)); }
// Real hover: the element's own data-ui-tip, any native title, and whether the instant tooltip shows it.
async function hoverTip(selector) {
  if (!await run(`!!document.querySelector(${J(selector)})`)) return null;
  await revealControls(win, selector);
  // Scrolling the control into view can fire a scroll event a frame later, and a scroll hides any tooltip (as it
  // should). Let that pass, and start with the pointer off the control, so what is read is this hover's tooltip.
  await run(`document.querySelector(${J(selector)}).scrollIntoView({block:'nearest'})`);
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'none', x: 700, y: 820 });
  await run('new Promise((r)=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const p = await run(`(()=>{const r=document.querySelector(${J(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'none', ...p });
  await run('new Promise((r)=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  return run(`(()=>{const n=document.querySelector(${J(selector)}),o=n.closest('[data-ui-tip]'),t=document.querySelector('#ui-tooltip');
    return {tip:o&&o.getAttribute('data-ui-tip'),title:n.getAttribute('title')||(o&&o.getAttribute('title'))||null,shown:!!o&&!!t&&!t.hidden&&t.textContent===o.getAttribute('data-ui-tip')};})()`);
}
const offButton = () => win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'none', x: 700, y: 820 });
async function capture(name) {
  if (!evidenceDir) return;
  fs.mkdirSync(evidenceDir, { recursive: true });
  await run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  fs.writeFileSync(path.join(evidenceDir, name), (await win.webContents.capturePage()).toPNG());
}
// Real HTML5 drag of one Category order chip onto another (tests/compact-controls.check.js drag()).
async function drag(fromExpr, toExpr) {
  const dbg = win.webContents.debugger, a = await pointOf(fromExpr), b = await pointOf(toExpr);
  await dbg.sendCommand('Input.setInterceptDrags', { enabled: true });
  let onMessage;
  const intercepted = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out: drag not started')), 5000);
    onMessage = (_event, method, params) => { if (method === 'Input.dragIntercepted') { clearTimeout(timer); resolve(params.data); } };
    dbg.on('message', onMessage);
  });
  try {
    await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...a });
    for (let i = 1; i <= 6; i++) await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'left', buttons: 1, x: Math.round(a.x + (b.x - a.x) * i / 6), y: Math.round(a.y + (b.y - a.y) * i / 6) });
    const data = await intercepted;
    for (const type of ['dragEnter', 'dragOver', 'drop']) await dbg.sendCommand('Input.dispatchDragEvent', { type, ...b, data });
    await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...b });
  } finally { dbg.removeListener('message', onMessage); await dbg.sendCommand('Input.setInterceptDrags', { enabled: false }); }
}
async function openMenu(name) {
  if (await run(`!!document.querySelector('#graph-${name}')?.matches(':popover-open')`)) return;
  await click(`#graph-${name}-trigger`);
  await until(`!!document.querySelector('#graph-${name}')?.matches(':popover-open')`, name + ' menu open');
  await run('new Promise((r)=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
}
// The headings of the Category order lists, each with its chips' names, in order.
const orderLists = () => run(`Array.from(document.querySelectorAll('#graph-order .ctrl-group')).filter((g)=>g.querySelector('.chips'))
  .map((g)=>[g.querySelector(':scope > label')?.textContent, Array.from(g.querySelectorAll('.chip')).map((c)=>c.textContent.replace(/^⠿\\s*/,''))])`);
const chip = (heading, i) => `Array.from(document.querySelectorAll('#graph-order .ctrl-group')).find((g)=>g.querySelector(':scope > label')?.textContent===${J(heading)})?.querySelectorAll('.chip')[${i}]`;

// Rows: time points; column groups: genotypes (three replicates each).
const rowTitles = ['Baseline', 'Week 4', 'Week 8'], groupNames = ['WT', 'KO'];
const data = { WT: [[110, 114, 112], [113, 117, 115], [116, 117, 121]], KO: [[120, 124, 121], [131, 135, 133], [142, 146, 140]] };
const cells = rowTitles.map((_, i) => groupNames.map((g) => data[g][i].slice()));
const rows = rowTitles.map((_, i) => groupNames.flatMap((g) => data[g][i].map(String)));
const A = [15, 26, 10, 30, 24], B = [35, 46, 30, 50, 44];
const fixture = { v: 25, counter: 9,
  tables: [{ id: 't1', type: 'grouped', name: 'Blood pressure', notes: '', columns: [], groupNames, nsub: 3, rowTitles, rows },
    { id: 't2', type: 'column', name: 'Pressure', columns: [{ name: 'Control', role: 'y' }, { name: 'Treated', role: 'y' }], rows: A.map((v, k) => [String(v), String(B[k])]) }],
  results: [],
  graphs: [{ id: 'g1', tableId: 't1', name: 'Blood pressure', spec: { chartType: 'grouped', cells, rowNames: rowTitles, colNames: groupNames, opts: { title: 'Blood pressure', yLabel: 'Pressure (mmHg)', errorType: 'sem' } } },
    { id: 'g2', tableId: 't2', name: 'Pressure bars', spec: { chartType: 'bar', groups: [{ name: 'Control', values: A }, { name: 'Treated', values: B }], opts: { yLabel: 'Pressure (mmHg)' } } }],
  assets: [], figures: [] };
const openGraph = async (id) => { await run(`document.querySelector('.nav-item[data-view="graph"][data-id=${J(id)}]').click()`); await until("!!document.querySelector('#graph-canvas svg') && !!document.querySelector('#graph-ribbon')", 'graph ' + id + ' open'); };
// A drawn graph's names: those along the x axis in drawing order, and the legend's.
const drawn = (root) => run(`(()=>{const svg=document.querySelector(${J(root)});if(!svg)return null;const names=${J(rowTitles.concat(groupNames))};
  const key=svg.querySelector('g.chart-legend'),inKey=(t)=>!!key&&key.contains(t);
  const texts=Array.from(svg.querySelectorAll('text')),axis=texts.filter((t)=>!inKey(t)&&names.includes(t.textContent)).map((t)=>t.textContent);
  return {axis,legend:key?Array.from(key.querySelectorAll('text')).map((t)=>t.textContent):[],swatches:key?Array.from(key.querySelectorAll('rect')).map((r)=>r.getAttribute('fill').toLowerCase()):[]};})()`);
const canvas = () => drawn('#graph-canvas svg');
const swapButton = () => run(`(()=>{const b=document.querySelector('#graph-swap-factors');if(!b)return null;const kids=Array.from(document.querySelector('#graph-ribbon').children);
  return {disabled:b.disabled,pressed:b.getAttribute('aria-pressed'),tip:b.dataset.uiTip,title:b.getAttribute('title'),label:b.getAttribute('aria-label'),focused:document.activeElement===b,
    afterBeside:kids.indexOf(b)===kids.indexOf(document.querySelector('#graph-points-beside'))+1&&kids.indexOf(b)<kids.indexOf(document.querySelector('#graph-fit'))};})()`);
const opts = async () => (await state()).graphs[0].spec.opts;
const TO_SWAP = 'Swap factors: put WT and KO along the x axis, with Baseline, Week 4 and Week 8 as the series in the legend.';
const TO_BACK = 'Swap factors back: put Baseline, Week 4 and Week 8 along the x axis, with WT and KO as the series in the legend.';
const NOT_HERE = 'Swap factors: only for grouped bar and line graphs, which draw one factor along the x axis and the other as the series in the legend.';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function exercise() {
  win.webContents.debugger.attach('1.3');
  win.setContentSize(1440, 900);
  await until('!!window.StatLab?.getStateJSON && !!window.StatLabApp?.projectSessionToken');
  await win.webContents.insertCSS('.toast{display:none!important}');
  assert.ok(await run(`window.StatLab.loadStateJSON(${J(JSON.stringify(fixture))})`), 'fixture loads');
  const table = JSON.stringify((await state()).tables[0]);

  // ---- Analysis: one click on the top toolbar ----
  await openGraph('g1');
  await capture('analysis-1-rows-on-x.png');
  let before = null;
  await check('Analysis: by default the rows run along the x axis and the column groups are the legend', async () => {
    before = await canvas();
    return same(before.axis, rowTitles) && same(before.legend, groupNames) && !('swapFactors' in await opts()); });
  await check('Analysis: the toolbar has Swap factors right after Points beside error bars, enabled and not pressed, with its instant tooltip and no title', async () => {
    const b = await swapButton(), t = await hoverTip('#graph-swap-factors');
    const good = !!b && !b.disabled && b.pressed === 'false' && b.afterBeside && b.label === 'Swap factors' && t.tip === TO_SWAP && t.shown && !t.title;
    if (!good) console.log('  ' + JSON.stringify({ button: b, tooltip: t, shownText: await run("(document.querySelector('#ui-tooltip')||{}).textContent||null"), hidden: await run("(document.querySelector('#ui-tooltip')||{}).hidden") }));
    return good; });
  await check('Analysis: a real click puts the column groups along the x axis and the rows in the legend (stored on the graph), keeps focus on the button, and the tooltip then says what the next click does', async () => {
    await click('#graph-swap-factors');
    await until("JSON.parse(window.StatLab.getStateJSON()).graphs[0].spec.opts.swapFactors === true", 'factors swapped');
    await until("document.querySelector('#graph-swap-factors')?.getAttribute('aria-pressed') === 'true'", 'button pressed');
    const d = await canvas(), b = await swapButton();
    return same(d.axis, groupNames) && same(d.legend, rowTitles) && b.pressed === 'true' && b.tip === TO_BACK && !b.title && b.focused; });
  await offButton();   // off the button, so the capture shows it pressed, not hovered
  await capture('analysis-2-swapped.png');
  await check('Analysis: the swap leaves the table and the graph\'s stored cells and names as they were', async () => {
    const s = await state(), g = s.graphs[0].spec;
    return JSON.stringify(s.tables[0]) === table && same(g.rowNames, rowTitles) && same(g.colNames, groupNames) && same(g.cells, cells); });
  await check('Analysis: swapped, each row has a colour of its own, listed under its name in Palette and style', async () => {
    const d = await canvas(), o = await opts();
    await openMenu('style');
    const inputs = await run("Array.from(document.querySelectorAll('#graph-style .swatch input[type=\"color\"]')).map((i)=>i.title)");
    return d.swatches.length === 3 && new Set(d.swatches).size === 3 && same(d.swatches, o.colors.slice(0, 3).map((c) => c.toLowerCase())) && same(inputs, rowTitles); });
  await check('Analysis: swapped, Category order lists the column groups (x axis) first and the rows (the series) second', async () => {
    await openMenu('order');
    return same(await orderLists(), [['Column group order — drag', groupNames], ['Series order — drag', rowTitles]]); });
  let moved = null;
  await check('Analysis: dragging a series chip moves that row in the legend, with its colour', async () => {
    const was = (await opts()).colors.slice(0, 3);
    await drag(chip('Series order — drag', 2), chip('Series order — drag', 0));
    await until("JSON.parse(window.StatLab.getStateJSON()).graphs[0].spec.rowNames[0] === 'Week 8'", 'Week 8 first');
    const d = await canvas(), o = await opts(); moved = d;
    return same(d.legend, ['Week 8', 'Baseline', 'Week 4']) && same(d.axis, groupNames) && same(o.colors.slice(0, 3), [was[2], was[0], was[1]]) && same(d.swatches, [was[2], was[0], was[1]].map((c) => c.toLowerCase())); });
  await check('Analysis: a table edit (which draws the graph again from the table) keeps the swap, the series order and the colours', async () => {
    await click('#graph-source');
    await until("!!document.querySelector('#content .view-head input')", 'data view open');
    await click('#content .view-head input');
    await run("(()=>{const n=document.querySelector('#content .view-head input');n.setSelectionRange(n.value.length,n.value.length);})()");   // type at the end
    await win.webContents.debugger.sendCommand('Input.insertText', { text: ' (edited)' });
    await until("JSON.parse(window.StatLab.getStateJSON()).tables[0].name === 'Blood pressure (edited)'", 'table renamed');
    await openGraph('g1');
    const d = await canvas(), o = await opts();
    return o.swapFactors === true && !!moved && same(d, moved); });
  await check('Analysis: a second click puts the rows back along the x axis and removes the setting; the tooltip names the swap again', async () => {
    await click('#graph-swap-factors');
    await until("!('swapFactors' in JSON.parse(window.StatLab.getStateJSON()).graphs[0].spec.opts)", 'factors back');
    await until("document.querySelector('#graph-swap-factors')?.getAttribute('aria-pressed') === 'false'", 'button not pressed');
    const d = await canvas(), b = await swapButton();
    return same(d.axis, ['Week 8', 'Baseline', 'Week 4']) && same(d.legend, groupNames) &&
      b.tip === 'Swap factors: put WT and KO along the x axis, with Week 8, Baseline and Week 4 as the series in the legend.'; });
  await check('Analysis: dragging a column group moves its colour and keeps the colour the third row had while swapped', async () => {
    const was = (await opts()).colors.slice();
    await openMenu('order');
    await drag(chip('Series order — drag', 1), chip('Series order — drag', 0));
    await until("JSON.parse(window.StatLab.getStateJSON()).graphs[0].spec.colNames[0] === 'KO'", 'KO first');
    const moved = (await opts()).colors.slice(), legend = (await canvas()).legend;
    await openMenu('order');
    await drag(chip('Series order — drag', 1), chip('Series order — drag', 0));
    await until("JSON.parse(window.StatLab.getStateJSON()).graphs[0].spec.colNames[0] === 'WT'", 'WT first again');
    return was.length === 3 && same(legend, ['KO', 'WT']) && same(moved, [was[1], was[0], was[2]]) && same((await opts()).colors, was); });
  await check('Analysis: on a column graph the button keeps its place, greyed out, and says which graphs it is for', async () => {
    await openGraph('g2'); const b = await swapButton(), t = await hoverTip('#graph-swap-factors');
    return !!b && b.disabled && b.afterBeside && b.pressed === 'false' && b.tip === NOT_HERE && !b.title && !!t && t.tip === NOT_HERE; });
  await check('Analysis: the toolbar stays one line at 900 px wide, for a grouped graph and a column graph', async () => {
    win.setContentSize(900, 800); await until('window.innerWidth === 900', 'window 900 wide');
    const lines = async (id) => { await openGraph(id); return run(`(()=>{const tops=new Set();for(const n of document.querySelector('#graph-ribbon').children){if(!n.checkVisibility())continue;const r=n.getBoundingClientRect();if(r.width)tops.add(Math.round(r.top+r.height/2));}return tops.size;})()`); };
    const a = await lines('g1'), b = await lines('g2');
    win.setContentSize(1440, 900); await until('window.innerWidth === 1440', 'window 1440 wide');
    return a === 1 && b === 1; });

  // ---- swapped again, for the save below ----
  await openGraph('g1');
  if (await run("!!document.querySelector('#graph-swap-factors') && !document.querySelector('#graph-swap-factors').disabled")) {
    await click('#graph-swap-factors');
    await until("JSON.parse(window.StatLab.getStateJSON()).graphs[0].spec.opts.swapFactors === true", 'swapped again');
  }

  // ---- save and reopen ----
  await check('save -> reopen keeps the swap, in a project saved at version 30, and draws it again', async () => {
    await run('window.desktop.saveProjectAs()');
    const pkg = ProjectFile.readPackage(fs.readFileSync(savePath)), saved = JSON.parse(pkg.projectJson);
    await run(`window.StatLab.loadStateJSON(${J(pkg.projectJson)})`);
    await openGraph('g1');
    const d = await canvas();
    return saved.v === 30 && saved.graphs[0].spec.opts.swapFactors === true && !('swapFactors' in saved.graphs[1].spec.opts) &&
      same(d.axis, groupNames) && same(d.legend, ['Week 8', 'Baseline', 'Week 4']); });
  ok('the renderer logged no unexpected errors', errors.length === 0);
  console.log(`\n${pass} swap factors UI checks passed${failed ? ', ' + failed + ' failed' : ''}`);
  if (failed) throw new Error(failed + ' checks failed');
}
app.once('browser-window-created', (_, w) => {
  win = w;
  w.webContents.on('console-message', (d) => { if (d.level === 'error') errors.push(d.message); });
  w.webContents.once('did-finish-load', () => exercise().then(() => finish(0)).catch((e) => { console.error(e); finish(1); }));
});
require('../electron/main');
