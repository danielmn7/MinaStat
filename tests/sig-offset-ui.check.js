require('./support/headless');
// Moving comparison brackets up and down, through the real app: the Comparison brackets
// popover (one offset for all brackets, ▲/▼ per comparison, Reset positions, kept through a
// recompute), clicking a bracket on the graph and moving it, and save and reopen.
// Clicks and typing are real CDP input. UI_EVIDENCE=<dir> saves screenshots.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow, dialog } = require('electron');
const { revealControls } = require('./support/reveal-controls');
const ProjectFile = require('../electron/project-file');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-sig-offset-'));
const profile = path.join(temp, 'profile');
const scratch = path.join(temp, 'scratch'); fs.mkdirSync(scratch);
for (const key of ['TMPDIR', 'TEMP', 'TMP']) process.env[key] = scratch;
app.setPath('userData', profile); app.setPath('sessionData', profile);
app.on('window-all-closed', () => {});
const evidenceDir = process.env.UI_EVIDENCE || '';
const savePath = path.join(temp, 'brackets.statlab');
dialog.showSaveDialog = async () => ({ canceled: false, filePath: savePath });
dialog.showMessageBox = async () => ({ response: 0 });
let win, pass = 0;
const errors = [];
const J = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const near = (a, b, tol = 0.05) => Math.abs(a - b) <= tol;
const run = (s) => win.webContents.executeJavaScript(s, true);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (name, value) => { assert.ok(value, name); console.log('PASS', name); pass++; };
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const graph = async (id = 'g1') => (await state()).graphs.find((g) => g.id === id);
const watchdog = setTimeout(() => { console.error('sig-offset-ui watchdog'); finish(1); }, 120000);
function finish(code) { clearTimeout(watchdog); BrowserWindow.getAllWindows().forEach((w) => w.destroy()); fs.rmSync(temp, { recursive: true, force: true }); app.exit(code); }
async function until(s, name = s) {
  const end = Date.now() + 20000;
  while (!await run(s)) { if (Date.now() > end) throw new Error('Timed out: ' + name); await delay(25); }
}
async function mouse(p) { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, ...p }); }
async function click(selector) {
  await revealControls(win, selector);
  const p = await run(`(()=>{const n=document.querySelector(${J(selector)});if(!n||n.disabled)throw new Error('Bad target '+${J(selector)});n.scrollIntoView({block:'nearest'});const r=n.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  await mouse(p);
}
async function key(k, code, text) {
  await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key: k, windowsVirtualKeyCode: code, ...(text ? { text } : {}) });
  await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key: k, windowsVirtualKeyCode: code });
}
async function fill(selector, value) {
  await click(selector); await run(`document.querySelector(${J(selector)}).select()`);
  if (String(value) === '') await key('Backspace', 8); else await win.webContents.debugger.sendCommand('Input.insertText', { text: String(value) });
  await key('Enter', 13, '\r');
}
async function capture(name) {
  if (!evidenceDir) return;
  fs.mkdirSync(evidenceDir, { recursive: true });
  await run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  fs.writeFileSync(path.join(evidenceDir, name), (await win.webContents.capturePage()).toPNG());
}
// Bracket feet in a drawn graph SVG, and the y of a value from its tick labels.
const feet = (svg) => Array.from(svg.matchAll(/<path d="M[-\d.]+ ([-\d.]+) L[-\d.]+ [-\d.]+ L[-\d.]+ [-\d.]+ L[-\d.]+ [-\d.]+" fill="none"/g), (m) => +m[1]);
function yOf(svg) {
  // tick numbers: right-aligned text that is only a number
  const t = Array.from(svg.matchAll(/<text\b([^>]*)>([-\d.]+)<\/text>/g)).filter((m) => /text-anchor="end"/.test(m[1])).map((m) => [+m[2], +m[1].match(/\sy="([-\d.]+)"/)[1] - 4]);
  const [[v0, y0], [v1, y1]] = [t[0], t[t.length - 1]];
  return (v) => y0 + (v - v0) * (y1 - y0) / (v1 - v0);
}
// Height of each bracket foot above the tallest column (High: mean 25 + SEM 0.3536) on the
// graph's own scale, in viewBox units; raising brackets shortens the plot, so a fixed pixel
// row would not do.
const TALLEST = 25 + Math.sqrt(2.5 / 4) / Math.sqrt(5);
const lifts = (svg) => { const y = yOf(svg)(TALLEST); return feet(svg).map((f) => +(y - f).toFixed(3)); };
// the drawn graph without the invisible click copies of its brackets
const analysisSvg = () => run("(()=>{const s=document.querySelector('#graph-canvas svg').cloneNode(true);s.querySelectorAll('.sig-hit').forEach((n)=>n.remove());return s.outerHTML;})()");
async function press(k, code, shift) {
  for (const type of ['keyDown', 'keyUp']) await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0 });
}
// A real click on the middle of a bracket's top line in the Analysis graph (k: index in opts.sig).
async function clickBracketLine(k) {
  const p = await run(`(()=>{const n=document.querySelector('#graph-canvas svg path[data-sig="${k}"]');const r=n.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+0.5};})()`);
  await mouse(p);
}
const shown = (sel) => run(`(()=>{const n=document.querySelector(${J(sel)});return !!n && !n.hidden && n.checkVisibility();})()`);
const text = (sel) => run(`document.querySelector(${J(sel)})?.textContent ?? null`);

async function exercise() {
  win.webContents.debugger.attach('1.3');
  await until('!!window.StatLab?.getStateJSON && !!window.StatLabApp?.projectSessionToken');
  const rows = [[10, 14, 24], [11, 15, 25], [12, 16, 26], [10.5, 15.5, 25.5], [11.5, 14.5, 24.5]].map((r) => r.map(String));
  const project = { v: 11, counter: 5,
    tables: [{ id: 't1', type: 'column', name: 'Dose', columns: [{ name: 'Control', role: 'y' }, { name: 'Low', role: 'y' }, { name: 'High', role: 'y' }], rows }],
    results: [{ id: 'r1', tableId: 't1', kind: 'anova', name: 'One-way ANOVA', spec: { kind: 'anova', posthoc: 'tukey' }, graphId: 'g1' }],
    graphs: [{ id: 'g1', tableId: 't1', resultId: 'r1', name: 'Dose bars', spec: { chartType: 'bar', groups: [], opts: { showPoints: true } } },
      { id: 'g2', tableId: 't1', name: 'Dose dots, no brackets', spec: { chartType: 'dot', groups: [{ name: 'Control', values: [10, 11, 12] }, { name: 'Low', values: [14, 15, 16] }], opts: {} } }],
    assets: [], figures: [] };
  assert.ok(await run(`window.StatLab.loadStateJSON(${J(JSON.stringify(project))})`), 'fixture loads');
  // a table edit recomputes the ANOVA, which rebuilds the graph and its three comparisons
  const retitle = async (text) => { await run("document.querySelector('.nav-item[data-view=\"data\"][data-id=\"t1\"]')?.click()");
    await until("!!document.querySelector('.view-head input')", 'table view'); await fill('.view-head input', text); };
  await retitle('Dose response');
  await until("(()=>{const s=JSON.parse(window.StatLab.getStateJSON());const g=s.graphs.find(g=>g.id==='g1');return g.spec.groups.length===3&&g.spec.opts.sig.filter(b=>b.on!==false).length===3;})()", 'graph recomputed with three comparisons');
  const names = (await graph()).spec.opts.sig.map((b) => b.name);
  ok('fixture: the recomputed graph has three named comparisons, all shown', same(names, ['Control vs Low', 'Control vs High', 'Low vs High']));

  // ---- Analysis: one offset for every bracket ----
  await run("document.querySelector('.nav-item[data-view=\"graph\"][data-id=\"g1\"]').click()");
  await until("!!document.querySelector('#graph-canvas svg')", 'graph view');
  const before = lifts(await analysisSvg());
  await revealControls(win, '#graph-comparisons .sig-list');
  await capture('analysis-comparisons-before-move.png');
  ok('the popover shows Move all brackets at 0, a readout and ▲/▼ on every comparison, and Reset positions off',
    await run(`document.querySelector('#graph-sig-offset')?.value === '0' && document.querySelectorAll('#graph-comparisons .sig-row').length === 3 &&
      ['0','1','2'].every((k) => document.querySelector('#graph-sig-offset-' + k)?.textContent === '0' && !!document.querySelector('#graph-sig-up-' + k) && !!document.querySelector('#graph-sig-down-' + k)) &&
      document.querySelector('#graph-sig-reset')?.disabled === true && document.querySelector('#graph-sig-up')?.getAttribute('aria-label') === 'Move all brackets up 1 pt'`));
  await click('#graph-sig-up'); await click('#graph-sig-up'); await click('#graph-sig-up');
  const up3 = lifts(await analysisSvg());
  ok('▲ three times stores 3 pt on the graph and lifts every bracket 4 units', (await graph()).spec.opts.sigStyle.offsetPt === 3 &&
    await run("document.querySelector('#graph-sig-offset').value === '3' && !document.querySelector('#graph-sig-reset').disabled") &&
    before.length === 3 && up3.every((h, k) => near(h - before[k], 4)));
  await click('#graph-sig-down');
  ok('▼ once leaves 2 pt', (await graph()).spec.opts.sigStyle.offsetPt === 2 && await run("document.querySelector('#graph-sig-offset').value === '2'"));
  await fill('#graph-sig-offset', 9);
  ok('typing 9 stores 9 pt and lifts every bracket 12 units', (await graph()).spec.opts.sigStyle.offsetPt === 9 && lifts(await analysisSvg()).every((h, k) => near(h - before[k], 12)));
  await fill('#graph-sig-offset', 0);
  ok('typing 0 removes the stored offset rather than saving 0', !('offsetPt' in (await graph()).spec.opts.sigStyle) && lifts(await analysisSvg()).every((h, k) => near(h, before[k])));

  // ---- Analysis: one comparison ----
  await click('#graph-sig-up-0'); await click('#graph-sig-up-0');
  const one = lifts(await analysisSvg());
  ok('▲ twice on the first comparison stores 2 pt on it alone and its readout says +2', (await graph()).spec.opts.sig.map((b) => b.offsetPt ?? null).join() === '2,,' &&
    await run("document.querySelector('#graph-sig-offset-0').textContent === '+2' && document.querySelector('#graph-sig-offset-1').textContent === '0'") &&
    near(one[0] - before[0], 8 / 3) && one.every((h, k) => h >= before[k] - 0.05));
  await click('#graph-sig-down-2');
  ok('▼ on the third comparison stores −1 pt on it', (await graph()).spec.opts.sig[2].offsetPt === -1 && await run("document.querySelector('#graph-sig-offset-2').textContent === '-1'"));
  await capture('analysis-comparisons-moved.png');
  // hiding a comparison disables its ▲/▼
  await click('#graph-comparisons .sig-row:nth-child(2) .sig-item input');
  ok('unticking a comparison disables its ▲ and ▼', await run("document.querySelector('#graph-sig-up-1').disabled && document.querySelector('#graph-sig-down-1').disabled"));
  await click('#graph-comparisons .sig-row:nth-child(2) .sig-item input');

  // ---- a recompute keeps each comparison's position ----
  await click('#graph-sig-up');
  const kept = (await graph()).spec.opts;
  await retitle('Dose response 2');
  await until("JSON.parse(window.StatLab.getStateJSON()).tables[0].name === 'Dose response 2'", 'table renamed');
  const after = (await graph()).spec.opts;
  ok('after the analysis recomputes, Move all brackets and each comparison\'s own position are kept', after.sigStyle.offsetPt === 1 && kept.sigStyle.offsetPt === 1 &&
    same(after.sig.map((b) => [b.name, b.offsetPt ?? null]), [['Control vs Low', 2], ['Control vs High', null], ['Low vs High', -1]]));

  // ---- Analysis: click a bracket on the graph, move it with the keyboard and the ribbon ----
  await run("document.querySelector('.nav-item[data-view=\"graph\"][data-id=\"g1\"]').click()");
  await until("!!document.querySelector('#graph-canvas svg path[data-sig]')", 'graph view with brackets');
  ok('no bracket is picked, so the ribbon shows no bracket group', !await shown('#graph-sig-pick'));
  const cleanStart = (await graph()).spec.opts;
  await clickBracketLine(1);
  ok('a click on the "Control vs High" line picks it: the ribbon shows its name, ▲ ▼ and +1 pt (the shared offset), just left of Fit',
    await shown('#graph-sig-pick') && await text('#graph-sig-pick-name') === 'Control vs High' && await text('#graph-sig-pick-value') === '+1 pt' &&
    await run(`(()=>{const g=document.querySelector('#graph-sig-pick'),f=document.querySelector('#graph-fit');return g.nextElementSibling===f && g.getBoundingClientRect().right<=f.getBoundingClientRect().left;})()`) &&
    await run(`document.querySelector('#graph-canvas svg path[data-sig="1"]').classList.contains('sig-picked') && !document.querySelector('#graph-canvas svg path[data-sig="0"]').classList.contains('sig-picked')`));
  await capture('analysis-bracket-picked.png');
  const pickedBefore = lifts(await analysisSvg());
  await press('ArrowUp', 38); await press('ArrowUp', 38);
  const afterUp = lifts(await analysisSvg());
  ok('↑ twice moves only that comparison 2 pt: its own offset is stored, the readouts follow, and it is drawn 2.67 units higher',
    (await graph()).spec.opts.sig[1].offsetPt === 2 && (await graph()).spec.opts.sig[0].offsetPt === 2 && await text('#graph-sig-pick-value') === '+3 pt' &&
    await text('#graph-sig-offset-1') === '+2' && near(afterUp[1] - pickedBefore[1], 8 / 3));
  await press('ArrowUp', 38, true);
  ok('Shift+↑ moves it 5 pt', (await graph()).spec.opts.sig[1].offsetPt === 7);
  await click('#graph-sig-pick-down');
  ok('▼ in the ribbon moves it down 1 pt', (await graph()).spec.opts.sig[1].offsetPt === 6 && await text('#graph-sig-pick-value') === '+7 pt');
  await click('#graph-sig-pick-all');
  await press('ArrowDown', 40);
  ok('All picks every bracket, and ↓ then moves the shared offset (Move all brackets) rather than each one\'s own',
    await text('#graph-sig-pick-name') === 'All brackets' && !('offsetPt' in (await graph()).spec.opts.sigStyle) &&
    (await graph()).spec.opts.sig[1].offsetPt === 6 && await run("document.querySelectorAll('#graph-canvas svg .sig-picked').length") === 6);
  await clickBracketLine(1);
  await click('#graph-sig-pick-reset');
  ok('Reset in the ribbon puts the picked bracket back in its usual place', !('offsetPt' in (await graph()).spec.opts.sig[1]));
  await press('Escape', 27);
  ok('Esc unpicks the bracket and the ribbon group goes away', !await shown('#graph-sig-pick') && !await run("!!document.querySelector('#graph-canvas svg .sig-picked')"));
  await clickBracketLine(0);
  await mouse(await run("(()=>{const r=document.querySelector('#graph-canvas svg').getBoundingClientRect();return {x:r.left+12,y:r.bottom-12};})()"));
  ok('a click elsewhere on the graph unpicks it', !await shown('#graph-sig-pick'));
  await press('ArrowUp', 38);
  ok('with nothing picked, ↑ changes nothing', same(Object.assign({}, (await graph()).spec.opts, { sigStyle: undefined }), Object.assign({}, cleanStart, { sigStyle: undefined })));

  // ---- Reset positions ----
  await run("document.querySelector('.nav-item[data-view=\"graph\"][data-id=\"g1\"]').click()");
  await until("!!document.querySelector('#graph-canvas svg')", 'graph view');
  await click('#graph-sig-reset');
  const cleared = (await graph()).spec.opts;
  ok('Reset positions clears every offset and the brackets return to their usual places', !('offsetPt' in cleared.sigStyle) && cleared.sig.every((b) => !('offsetPt' in b)) &&
    await run("document.querySelector('#graph-sig-reset').disabled && document.querySelector('#graph-sig-offset').value === '0'") && lifts(await analysisSvg()).every((h, k) => near(h, before[k])));
  // the graph keeps 2 pt for all brackets and +1 on "Low vs High" for the save below
  await click('#graph-sig-up'); await click('#graph-sig-up'); await click('#graph-sig-up-2');

  // ---- save and reopen at the current version ----
  const live = await state();
  await run('window.desktop.saveProjectAs()');
  const pkg = ProjectFile.readPackage(fs.readFileSync(savePath)), saved = JSON.parse(pkg.projectJson);
  await run(`window.StatLab.loadStateJSON(${J(pkg.projectJson)})`);
  ok('bracket positions survive save and reopen, in a project saved at the current version (30)', saved.v === 30 &&
    saved.graphs[0].spec.opts.sigStyle.offsetPt === 2 && saved.graphs[0].spec.opts.sig[2].offsetPt === 1 && same((await state()).graphs, live.graphs));
  ok('the renderer logged no unexpected errors', errors.length === 0);
  console.log(`\n${pass} bracket position UI checks passed`);
}
app.once('browser-window-created', (_, w) => {
  win = w;
  w.webContents.on('console-message', (d) => { if (d.level === 'error') errors.push(d.message); });
  w.webContents.once('did-finish-load', () => exercise().then(() => finish(0)).catch((e) => { console.error(e); finish(1); }));
});
require('../electron/main');
