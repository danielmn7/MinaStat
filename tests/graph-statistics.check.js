require('./support/headless');
// Statistics ▸ on a graph's right-click menu: the graph in Analysis and its sidebar row.
// Choosing an analysis of the graph's table shows that analysis's statistics on the same
// graph, which keeps its id and its look.
// Tests of two columns can share a graph, one for each pair of columns (graphs[].alsoResultIds,
// project version 22). Analyze started from a graph puts the analysis on that graph. The order
// dragged on a graph is kept through data edits and changes of statistics.
// Real renderer, isolated profile. STATLAB_STATISTICS_EVIDENCE=<dir> writes PNG captures.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const T = require('../js/stats-tests.js');
const J = JSON.stringify;
const near = (a, b) => Number.isFinite(a) && Math.abs(a - b) <= 1e-12 * (1 + Math.abs(b));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'graph-statistics-'));
app.setPath('userData', temp); app.setPath('sessionData', temp);
app.on('window-all-closed', () => {});
const SHOTS = process.env.STATLAB_STATISTICS_EVIDENCE;
let win, pass = 0;
const run = (s) => win.webContents.executeJavaScript(s, true);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (name, ok) => { assert.ok(ok, name); console.log('PASS', name); pass++; };
async function until(test, name) {
  const end = Date.now() + 10000;
  while (!await run(test)) { if (Date.now() > end) throw Error('Timed out: ' + name); await pause(20); }
}
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const frames = () => run('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
const mouse = (type, p, extra = {}) => win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount: 1, ...extra });
const centre = (selector) => run(`(() => { const e = document.querySelector(${J(selector)}); if (!e) throw Error('Missing ' + ${J(selector)}); e.scrollIntoView({ block: 'center', inline: 'nearest' }); const r = e.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
async function clickAt(p, button = 'left') { await mouse('mouseMoved', p, { button: 'none' }); await mouse('mousePressed', p, { button }); await mouse('mouseReleased', p, { button }); await frames(); }
const click = async (selector, button) => clickAt(await centre(selector), button);
const hover = async (selector) => { await mouse('mouseMoved', await centre(selector), { button: 'none' }); await frames(); };
async function key(k, code) { for (const type of ['keyDown', 'keyUp']) await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type, key: k, windowsVirtualKeyCode: code }); await frames(); }
async function shot(name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true }); await frames(); await pause(120);
  fs.writeFileSync(path.join(SHOTS, name + '.png'), (await win.webContents.capturePage()).toPNG());
}
async function choose(selector, value) {
  await run(`(() => { const s = document.querySelector(${J(selector)}); s.value = ${J(String(value))}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
}

// ---- the menu ----
const rows = (selector) => run(`Array.from(document.querySelectorAll(${J(selector)}), (n) => ({ label: n.textContent, disabled: n.getAttribute('aria-disabled') === 'true', title: n.title || '', popup: n.getAttribute('aria-haspopup'), expanded: n.getAttribute('aria-expanded') }))`);
const mainRows = () => rows('#ctx-menu > .ctx-item');
const subRows = () => rows('#ctx-menu .ctx-sub .ctx-item');
const closeMenu = () => run(`document.querySelector('#ctx-menu')?.remove()`);
// Right-click `selector`; the menu's own items (not those of an open submenu).
async function openMenu(selector) {
  await closeMenu(); await click(selector, 'right');
  await until(`!!document.querySelector('#ctx-menu')`, 'the menu opens');
  return mainRows();
}
// Point at Statistics; the submenu's items.
async function openStatistics() {
  await hover('#ctx-menu > .ctx-item.ctx-parent');
  await until(`!!document.querySelector('#ctx-menu .ctx-sub')`, 'the Statistics submenu opens');
  return subRows();
}
async function pickStatistics(label) {
  const p = await run(`(() => { const n = Array.from(document.querySelectorAll('#ctx-menu .ctx-sub .ctx-item')).find((x) => x.textContent === ${J(label)});
    if (!n) throw Error('No submenu item ' + ${J(label)}); const r = n.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  await clickAt(p);
}
// Right-click, point at Statistics, choose `label`, and wait until the graph shows that analysis.
// (A test of two columns leaves the menu open for more ticks; it is closed here.)
async function showStatistics(selector, label, resultId) {
  await openMenu(selector); await openStatistics(); await pickStatistics(label);
  await until(`(() => { const g = window.StatLabApp.graphs.find((x) => x.id === 'g1'); return (g.resultId || null) === ${J(resultId)}; })()`, 'the graph shows ' + label);
  await closeMenu();
}
// The ids of the analyses the graph shows, in order, as saved.
const shownIds = (g) => (g.resultId ? [g.resultId] : []).concat(g.alsoResultIds || []);
const toastText = () => run(`document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent`);

// ---- the project ----
const DATA = { Control: [10, 12, 11, 9, 13, 11], Low: [12, 13, 11, 14, 12, 13], High: [20, 22, 19, 23, 21, 24], Rescue: [13, 12, 14, 11, 13, 12] };
const NAMES = Object.keys(DATA);
// The look the author gave the graph before running any analysis.
const LOOK = { title: 'CXCR3 by dose', yLabel: 'CXCR3+ cells (%)', errorType: 'sd', colors: ['#1b9e77', '#d95f02', '#7570b3', '#e7298a'], showPoints: true };
const fixture = { counter: 10,
  tables: [{ id: 't', type: 'column', name: 'CXCR3', columns: NAMES.map((name) => ({ name })), rows: DATA.Control.map((_, i) => NAMES.map((n) => String(DATA[n][i]))) }],
  results: [],
  graphs: [{ id: 'g1', tableId: 't', name: 'CXCR3', spec: { chartType: 'box', groups: NAMES.map((name) => ({ name, values: DATA[name] })), opts: LOOK } }],
  figures: [{ id: 'f', name: 'Figure 1', widthPreset: '2col', layoutMode: 'free', layoutScale: 1, groups: [], labelOrder: ['p1', 'p2'],
    panels: [{ id: 'p1', kind: 'graph', graphId: 'g1', widthPt: 220, heightPt: 180, placementPt: { x: 36, y: 36 }, markStyle: { axisPt: 1 } },
      { id: 'p2', kind: 'placeholder', placeholder: { text: 'Placeholder text' }, widthPt: 180, heightPt: 120, placementPt: { x: 300, y: 36 } }] }],
  active: { view: 'data', id: 't' } };
const DATA_ROW = '.nav-item[data-view="data"][data-id="t"]', GRAPH_ROW = (id) => `.nav-item[data-view="graph"][data-id="${id}"]`;
// Run one analysis from the table's Analyze dialog; the new result as saved.
async function analyze(kind, pair) {
  await click(DATA_ROW);
  await run(`Array.from(document.querySelectorAll('.view-actions button')).find((b) => b.textContent.includes('Analyze')).click()`);
  await click(`.test-opt[data-kind="${kind}"]`);
  if (pair) { await choose('#analyze-pair-a', pair[0]); await choose('#analyze-pair-b', pair[1]); }
  const before = (await state()).results.length;
  await click('#analyze-go');
  await until(`window.StatLabApp.results.length === ${before + 1}`, kind + ' runs');
  const s = await state();
  return s.results[s.results.length - 1];
}
const graphOf = async (id) => (await state()).graphs.find((g) => g.id === id);
const resultOf = async (id) => (await state()).results.find((r) => r.id === id);
const look = (g) => J([g.spec.opts.title, g.spec.opts.yLabel, g.spec.opts.errorType, g.spec.opts.colors, g.spec.opts.showPoints]);
const LOOKED = J([LOOK.title, LOOK.yLabel, LOOK.errorType, LOOK.colors, LOOK.showPoints]);
// The bracket labels drawn on the open Analysis graph, and the names of the brackets a graph shows.
const drawnLabels = () => run(`Array.from(document.querySelectorAll('#graph-canvas svg text[data-sig]'), (n) => n.textContent)`);
const shown = (g) => (g.spec.opts.sig || []).filter((b) => b.on !== false);
const watchdog = setTimeout(() => { console.error('Graph statistics watchdog'); app.exit(1); }, 420000);

app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: { contextIsolation: true, spellcheck: false, backgroundThrottling: false } });
  const errors = []; win.webContents.on('console-message', (d) => { if (d.level === 'error') errors.push(d.message); });
  await win.loadFile(path.join(__dirname, '..', 'index.html')); win.webContents.debugger.attach('1.3');
  win.setContentSize(1440, 1000); await until('innerWidth===1440', 'viewport');
  check('isolated fixture loads: a styled graph without statistics, placed in Figure 1', await run(`window.StatLab.loadStateJSON(${J(J(fixture))})`));

  // ---- four analyses of the table; each adds a result and (but for the normality tests) a graph of its own ----
  const tTest = await analyze('unpaired-t', [0, 2]), anova = await analyze('anova'), kruskal = await analyze('kruskal'), normality = await analyze('normality');
  check('fixture: the t test, ANOVA and Kruskal-Wallis each made a graph of their own; the normality tests made none',
    tTest.name === 't test: Control vs High' && anova.name === 'One-way ANOVA' && kruskal.name === 'Kruskal-Wallis' && normality.name === 'Normality tests' &&
    [tTest, anova, kruskal].every((r) => !!r.graphId && r.graphId !== 'g1') && !normality.graphId && (await state()).graphs.length === 4);
  const figuresBefore = J((await state()).figures);

  // ---- Analysis: right-click the graph ----
  await click(GRAPH_ROW('g1'));
  await until(`!!document.querySelector('#graph-canvas svg')`, 'the styled graph opens');
  check('the styled graph starts without brackets', (await drawnLabels()).length === 0 && !(await graphOf('g1')).resultId);
  let menu = await openMenu('#graph-canvas svg');
  check('right-clicking the graph in Analysis opens a menu with “Statistics”, which has a submenu that is closed at first',
    menu.length === 1 && menu[0].label === 'Statistics' && !menu[0].disabled && menu[0].popup === 'menu' && menu[0].expanded === 'false' && (await subRows()).length === 0);
  check('its hover text says what it does', menu[0].title === 'Choose which analyses of this graph’s data it shows. The graph keeps its look.');
  let sub = await openStatistics();
  await shot('analysis-submenu');
  check('pointing at Statistics opens the submenu: None (ticked), then the analyses that draw a graph, in the order they were run',
    J(sub.map((i) => i.label)) === J(['✓ None', 't test: Control vs High', 'One-way ANOVA', 'Kruskal-Wallis']) && sub.every((i) => !i.disabled) && (await mainRows())[0].expanded === 'true');
  check('the normality tests, which draw no graph, are not offered', !sub.some((i) => i.label.includes('Normality')));
  check('the submenu opens beside its item, inside the window', await run(`(() => { const row = document.querySelector('#ctx-menu > .ctx-parent').getBoundingClientRect(), box = document.querySelector('#ctx-menu .ctx-sub').getBoundingClientRect();
    return box.left >= row.right - 4 && box.left <= row.right && box.top <= row.top && box.bottom > row.bottom && box.right <= innerWidth && box.bottom <= innerHeight; })()`));
  await pickStatistics('One-way ANOVA');
  await until(`window.StatLabApp.graphs.find((g) => g.id === 'g1').resultId === ${J(anova.id)}`, 'the graph shows the ANOVA');
  let g = await graphOf('g1'), s = await state();
  check('choosing One-way ANOVA puts its six comparisons on the same graph and closes the menu',
    g.spec.opts.sig.length === 6 && g.spec.opts.sig.every((b) => typeof b.p === 'number') && s.graphs.length === 4 && !await run(`!!document.querySelector('#ctx-menu')`));
  check('the graph keeps its look: box plot, title, axis title, error bars, colours and points', g.spec.chartType === 'box' && look(g) === LOOKED && g.name === 'CXCR3');
  check('the drawn graph shows a bracket for each comparison that is on', shown(g).length > 0 && J(await drawnLabels()) === J(shown(g).map((b) => b.label)));
  check('the ANOVA keeps its own graph as well, and the figure is unchanged', (await resultOf(anova.id)).graphId === anova.graphId && J(s.figures) === figuresBefore);
  check('a message says what the graph now shows', await run(`!document.querySelector('#toast').hidden && document.querySelector('#toast').textContent === '“CXCR3” now shows the statistics of “One-way ANOVA”. Its look is unchanged.'`));
  await shot('analysis-anova');

  // ---- the keyboard, and the tick ----
  await openMenu('#graph-canvas svg');
  await run(`document.querySelector('#ctx-menu > .ctx-parent').focus()`);
  await key('ArrowRight', 39);
  sub = await subRows();
  check('→ on Statistics opens the submenu and moves to its first item; the tick is now on One-way ANOVA',
    J(sub.map((i) => i.label)) === J(['None', 't test: Control vs High', '✓ One-way ANOVA', 'Kruskal-Wallis']) && await run(`document.activeElement.textContent === 'None' && !!document.activeElement.closest('.ctx-sub')`));
  await key('ArrowLeft', 37);
  check('← closes the submenu and returns to Statistics', (await subRows()).length === 0 && await run(`document.activeElement === document.querySelector('#ctx-menu > .ctx-parent')`) && (await mainRows())[0].expanded === 'false');
  await key('Enter', 13);
  check('Enter opens it again', (await subRows()).length === 4 && await run(`!!document.activeElement.closest('.ctx-sub')`));
  await key('Escape', 27);
  check('Escape in the submenu closes only the submenu', (await subRows()).length === 0 && await run(`!!document.querySelector('#ctx-menu')`));
  await key('Escape', 27);
  check('and Escape again closes the menu, changing nothing', !await run(`!!document.querySelector('#ctx-menu')`) && (await graphOf('g1')).resultId === anova.id);

  // ---- another analysis, on the same graph ----
  await showStatistics('#graph-canvas svg', 't test: Control vs High', tTest.id);
  g = await graphOf('g1');
  check('choosing the t test shows its one bracket, Control to High, and nothing of the ANOVA',
    g.spec.opts.sig.length === 1 && g.spec.opts.sig[0].i === 0 && g.spec.opts.sig[0].j === 2 && g.spec.opts.sig[0].name === 'Control vs High' && (await drawnLabels()).length === 1);
  check('still the same graph with the same look, and every column', g.spec.chartType === 'box' && look(g) === LOOKED && g.spec.groups.map((x) => x.name).join() === NAMES.join());

  // ---- a column-scatter analysis keeps the chosen chart type, also through a data edit ----
  await showStatistics('#graph-canvas svg', 'Kruskal-Wallis', kruskal.id);
  g = await graphOf('g1');
  const ownKruskal = await graphOf(kruskal.graphId);
  check('choosing Kruskal-Wallis (whose own graph is a column scatter without error bars) keeps the box plot and the SD error bars',
    ownKruskal.spec.chartType === 'dot' && ownKruskal.spec.opts.errorType === 'none' && g.spec.chartType === 'box' && look(g) === LOOKED && g.spec.opts.sig.length === 6);
  await click(DATA_ROW); await click('td.dcell[data-r="0"][data-c="0"]');
  await run(`(() => { const transfer = new DataTransfer(); transfer.setData('text/plain', '30');
    document.querySelector('.sheet-wrap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })); })()`);
  await until(`window.StatLabApp.tables[0].rows[0][0] === '30'`, 'the data edit');
  const edited = await graphOf('g1');
  check('after a data edit the graph still shows Kruskal-Wallis, recomputed, as a box plot with its look',
    edited.resultId === kruskal.id && edited.spec.chartType === 'box' && look(edited) === LOOKED && edited.spec.groups[0].values[0] === 30 &&
    edited.spec.opts.sig.length === 6 && J(edited.spec.opts.sig.map((b) => b.p)) !== J(g.spec.opts.sig.map((b) => b.p)));
  check('the Kruskal-Wallis graph that was never restyled is still a column scatter', (await graphOf(kruskal.graphId)).spec.chartType === 'dot');

  // ---- which graph an analysis calls its own ----
  await click(GRAPH_ROW('g1'));
  await until(`!!document.querySelector('#graph-canvas svg')`, 'the styled graph opens again');
  await run(`(() => { window.confirm = () => true; })()`);
  await click(GRAPH_ROW(tTest.graphId), 'right');
  await until(`!!document.querySelector('#ctx-menu')`, 'the sidebar menu of the t test graph');
  await run(`Array.from(document.querySelectorAll('#ctx-menu > .ctx-item')).find((n) => n.textContent.includes('Delete graph')).click()`);
  await until(`window.StatLabApp.graphs.length === 3`, 'the t test’s own graph is deleted');
  check('fixture: the t test is left without a graph', !(await resultOf(tTest.id)).graphId);
  await click(GRAPH_ROW('g1'));
  await showStatistics('#graph-canvas svg', 't test: Control vs High', tTest.id);
  check('an analysis without a graph takes the graph that now shows it as its own, and Kruskal-Wallis keeps its own',
    (await resultOf(tTest.id)).graphId === 'g1' && (await resultOf(kruskal.id)).graphId === kruskal.graphId);
  await showStatistics('#graph-canvas svg', 'One-way ANOVA', anova.id);
  check('moving that graph on to the ANOVA leaves the t test without a graph, and the ANOVA with its own first',
    !(await resultOf(tTest.id)).graphId && (await resultOf(anova.id)).graphId === anova.graphId);
  sub = (await openMenu('#graph-canvas svg'), await openStatistics());
  check('the t test is still offered, since it can draw a graph', J(sub.map((i) => i.label)) === J(['None', 't test: Control vs High', '✓ One-way ANOVA', 'Kruskal-Wallis']) && sub.every((i) => !i.disabled));
  await closeMenu();

  // ---- the sidebar row offers the same ----
  menu = await openMenu(GRAPH_ROW('g1'));
  check('the graph’s sidebar menu has Statistics after “Duplicate graph”', J(menu.map((i) => i.label)) === J(['Open', '✎ Rename…', '⧉ Duplicate graph', 'Statistics', '🗑 Delete graph']) && menu[3].popup === 'menu');
  sub = await openStatistics();
  check('with the same choices', J(sub.map((i) => i.label)) === J(['None', 't test: Control vs High', '✓ One-way ANOVA', 'Kruskal-Wallis']));
  await hover('#ctx-menu > .ctx-item:first-child');
  check('pointing at another item of the menu closes the submenu', (await subRows()).length === 0 && (await mainRows())[3].expanded === 'false');
  await closeMenu();

  // ---- the open graph: another choice, None, and on to Kruskal-Wallis ----
  await click(GRAPH_ROW('g1'));
  await until(`!!document.querySelector('#graph-canvas svg')`, 'the graph opens again');
  g = await graphOf('g1');
  check('fixture: the graph shows the ANOVA’s brackets', J(await drawnLabels()) === J(shown(g).map((b) => b.label)) && shown(g).length > 1);
  sub = (await openMenu('#graph-canvas svg'), await openStatistics());
  check('pointing at Statistics lists the same choices, the ANOVA ticked', J(sub.map((i) => i.label)) === J(['None', 't test: Control vs High', '✓ One-way ANOVA', 'Kruskal-Wallis']));
  await pickStatistics('t test: Control vs High');
  await until(`window.StatLabApp.graphs.find((x) => x.id === 'g1').resultId === ${J(tTest.id)}`, 'the graph shows the t test');
  g = await graphOf('g1'); s = await state();
  check('choosing the t test redraws the graph with its one comparison', (await drawnLabels()).length === 1 && g.spec.opts.sig.length === 1 && g.spec.opts.sig[0].name === 'Control vs High');
  check('a test of two columns leaves the submenu open, with the tick moved to it, so that more can be ticked',
    J((await subRows()).map((i) => i.label)) === J(['None', '✓ t test: Control vs High', 'One-way ANOVA', 'Kruskal-Wallis']));
  await closeMenu();
  check('the graph is the same graph with its look, and the rest of the project is unchanged', g.spec.chartType === 'box' && look(g) === LOOKED && J(s.figures) === figuresBefore);
  await openMenu('#graph-canvas svg'); await openStatistics(); await pickStatistics('None');
  await until(`!window.StatLabApp.graphs.find((x) => x.id === 'g1').resultId`, 'the graph shows no statistics');
  g = await graphOf('g1'); s = await state();
  check('choosing None takes the brackets off: the graph belongs to no analysis and draws none',
    !('resultId' in g) && !(g.spec.opts.sig || []).length && !s.results.some((r) => r.graphId === 'g1') && (await drawnLabels()).length === 0 && g.spec.chartType === 'box' && look(g) === LOOKED && J(s.figures) === figuresBefore);
  sub = (await openMenu('#graph-canvas svg'), await openStatistics());
  check('the tick is back on None', sub[0].label === '✓ None' && sub.slice(1).every((i) => !i.label.startsWith('✓')));
  await closeMenu();

  // ---- Kruskal-Wallis on the graph, and saved with the project ----
  await showStatistics('#graph-canvas svg', 'Kruskal-Wallis', kruskal.id);
  g = await graphOf('g1');
  check('the open graph shows the brackets chosen, fitted to its pane',
    shown(g).length > 0 && J(await drawnLabels()) === J(shown(g).map((b) => b.label)) && await run(`parseFloat(document.querySelector('#graph-canvas svg').style.width) > 100`));
  const saved = await run('window.StatLab.getStateJSON()');
  check('the choice is saved with the project and comes back when it is opened', await run(`window.StatLab.loadStateJSON(${J(saved)})`) &&
    (await graphOf('g1')).resultId === kruskal.id && J((await graphOf('g1')).spec) === J(JSON.parse(saved).graphs.find((x) => x.id === 'g1').spec));

  // ---- Analyze started from the graph: the analysis goes on that graph ----
  await click(GRAPH_ROW('g1'));
  await until(`!!document.querySelector('#graph-canvas svg')`, 'the styled graph, showing Kruskal-Wallis');
  // The Analyze dialog opened from the open graph, with a test (and its two columns) chosen.
  async function analyzeHere(kind, pair) {
    await run(`Array.from(document.querySelectorAll('.view-actions button')).find((b) => b.textContent.includes('Analyze')).click()`);
    await until(`!document.querySelector('#modal-analyze').hidden`, 'the Analyze dialog');
    await click(`.test-opt[data-kind="${kind}"]`);
    if (pair) { await choose('#analyze-pair-a', pair[0]); await choose('#analyze-pair-b', pair[1]); }
  }
  const lastResult = async () => { const st = await state(); return st.results[st.results.length - 1]; };
  // The two groups each bracket joins, as drawn: they must be the two its comparison names.
  const endpoints = (gr) => gr.spec.opts.sig.map((b) => gr.spec.groups[b.i].name + ' vs ' + gr.spec.groups[b.j].name);
  const CONTROL = [30, 12, 11, 9, 13, 11]; // after the data edit above
  const nResults = (await state()).results.length, nGraphs = (await state()).graphs.length;

  await analyzeHere('unpaired-t', [0, 1]);
  check('opened from a graph, the Analyze dialog says that the statistics go on that graph and no new graph is made',
    await run(`(() => { const n = document.querySelector('#analyze-graph-note'); return !!n && n.textContent.startsWith('The statistics will be shown on the graph CXCR3, which keeps its look; no new graph is made.'); })()`) &&
    await run(`document.querySelector('#analyze-go').textContent === 'Run analysis'`));
  await click('#analyze-go');
  await until(`window.StatLabApp.results.length === ${nResults + 1}`, 'the t test runs');
  const tLow = await lastResult();
  g = await graphOf('g1'); s = await state();
  check('running a t test from the graph adds a result and no graph, and the graph stays open',
    tLow.name === 't test: Control vs Low' && s.graphs.length === nGraphs && s.active.view === 'graph' && s.active.id === 'g1' && await run(`document.querySelector('#modal-analyze').hidden`));
  check('the graph shows that test in place of Kruskal-Wallis, with its look', J(shownIds(g)) === J([tLow.id]) && J(endpoints(g)) === J(['Control vs Low']) &&
    near(g.spec.opts.sig[0].p, T.unpairedT(CONTROL, DATA.Low, true).p) && g.spec.chartType === 'box' && look(g) === LOOKED && (await drawnLabels()).length === 1);
  check('the new analysis has that graph as its own, and a message points to its result',
    tLow.graphId === 'g1' && await toastText() === 'Ran “t test: Control vs Low” and put it on this graph. Its full result is under Results in the sidebar.');

  await analyzeHere('mannwhitney', [0, 3]); await click('#analyze-go');
  await until(`window.StatLabApp.results.length === ${nResults + 2}`, 'the Mann-Whitney test runs');
  const mwRescue = await lastResult();
  g = await graphOf('g1'); s = await state();
  check('a second test of two columns, run from the graph, joins the first: two brackets on one graph and still no new graph',
    mwRescue.name === 'Mann-Whitney: Control vs Rescue' && J(shownIds(g)) === J([tLow.id, mwRescue.id]) && J(endpoints(g)) === J(['Control vs Low', 'Control vs Rescue']) &&
    s.graphs.length === nGraphs && !mwRescue.graphId && (await drawnLabels()).length === 2);
  check('each bracket carries the P value of its own test', near(g.spec.opts.sig[0].p, T.unpairedT(CONTROL, DATA.Low, true).p) && near(g.spec.opts.sig[1].p, T.mannWhitney(CONTROL, DATA.Rescue).p) &&
    g.spec.opts.sig[0].p !== g.spec.opts.sig[1].p);
  check('the message counts the tests on the graph, and says nothing about adjusting them', await toastText() ===
    'Ran “Mann-Whitney: Control vs Rescue” and put it on this graph. Its full result is under Results in the sidebar. The graph now shows 2 separate tests.');
  check('the graph keeps its look (a Mann-Whitney graph of its own is a column scatter without error bars)', g.spec.chartType === 'box' && look(g) === LOOKED);

  await analyzeHere('unpaired-t', [0, 2]);
  check('opening Analyze again puts the last message away, and a message never takes a click meant for a button under it',
    await toastText() === '' && await run(`getComputedStyle(document.querySelector('#toast')).pointerEvents === 'none'`));
  check('an analysis the table already has is offered for this graph instead of being run again',
    await run(`document.querySelector('#analyze-go').textContent === 'Show on this graph' && document.querySelector('#analyze-existing').textContent.includes('it is shown on this graph as it is instead of being run again')`));
  await click('#analyze-go');
  await until(`(window.StatLabApp.graphs.find((x) => x.id === 'g1').alsoResultIds || []).length === 2`, 'the existing t test joins the graph');
  g = await graphOf('g1'); s = await state();
  check('it joins the graph without a new result or graph', s.results.length === nResults + 2 && s.graphs.length === nGraphs && J(shownIds(g)) === J([tLow.id, mwRescue.id, tTest.id]) &&
    J(endpoints(g)) === J(['Control vs Low', 'Control vs Rescue', 'Control vs High']) && (await toastText()).startsWith('Your existing “t test: Control vs High” is now shown on this graph.') && (await toastText()).includes('3 separate tests'));
  check('an analysis shown with others does not call the graph its own', !(await resultOf(tTest.id)).graphId && (await resultOf(tLow.id)).graphId === 'g1');

  await analyzeHere('mannwhitney', [0, 2]); await click('#analyze-go');
  await until(`window.StatLabApp.results.length === ${nResults + 3}`, 'the second Mann-Whitney test runs');
  const mwHigh = await lastResult();
  g = await graphOf('g1');
  check('a test of two columns the graph already shows a test of takes that test’s place: one test for each pair of columns',
    mwHigh.name === 'Mann-Whitney: Control vs High' && J(shownIds(g)) === J([tLow.id, mwRescue.id, mwHigh.id]) && J(endpoints(g)) === J(['Control vs Low', 'Control vs Rescue', 'Control vs High']) &&
    near(g.spec.opts.sig[2].p, T.mannWhitney(CONTROL, DATA.High).p) && !near(g.spec.opts.sig[2].p, T.unpairedT(CONTROL, DATA.High, true).p));

  await analyzeHere('normality');
  check('an existing analysis that draws no graph is opened as before, not offered for the graph', await run(`document.querySelector('#analyze-go').textContent === 'Open existing result'`));
  await click('#analyze-go');
  await until(`window.StatLabApp.active.view === 'result'`, 'the normality result opens');
  check('and the graph is unchanged', J(shownIds(await graphOf('g1'))) === J([tLow.id, mwRescue.id, mwHigh.id]) && (await state()).active.id === normality.id);

  await click(DATA_ROW);
  await run(`Array.from(document.querySelectorAll('.view-actions button')).find((b) => b.textContent.includes('Analyze')).click()`);
  await until(`!document.querySelector('#modal-analyze').hidden`, 'the Analyze dialog from the table');
  check('opened from the table, the dialog has no note about a graph', !await run(`!!document.querySelector('#analyze-graph-note')`));
  await click('#modal-analyze .modal-x');
  const tLowHigh = await analyze('unpaired-t', [1, 2]);
  s = await state();
  check('an analysis run from the table still gets a graph of its own, and the styled graph is not touched',
    tLowHigh.name === 't test: Low vs High' && !!tLowHigh.graphId && tLowHigh.graphId !== 'g1' && s.graphs.length === nGraphs + 1 && J(shownIds(await graphOf('g1'))) === J([tLow.id, mwRescue.id, mwHigh.id]));

  // ---- several tests in the menu: ticks that stay open ----
  await click(GRAPH_ROW('g1'));
  await until(`!!document.querySelector('#graph-canvas svg')`, 'the styled graph with three tests');
  const ALL = ['t test: Control vs High', 'One-way ANOVA', 'Kruskal-Wallis', 't test: Control vs Low', 'Mann-Whitney: Control vs Rescue', 'Mann-Whitney: Control vs High', 't test: Low vs High'];
  const ticked = (...names) => ['None'].concat(ALL.map((n) => (names.includes(n) ? '✓ ' + n : n)));
  const subLabels = async () => (await subRows()).map((i) => i.label);
  sub = (await openMenu('#graph-canvas svg'), await openStatistics());
  check('the submenu ticks every test the graph shows', J(sub.map((i) => i.label)) === J(ticked('t test: Control vs Low', 'Mann-Whitney: Control vs Rescue', 'Mann-Whitney: Control vs High')));
  check('and says that tests of two columns can be ticked together', await run(`(() => { const n = document.querySelector('#ctx-menu .ctx-sub .ctx-hint'), box = document.querySelector('#ctx-menu .ctx-sub');
    return !!n && n.textContent === 'Tests of two columns can be ticked together.' && n.getBoundingClientRect().width <= box.getBoundingClientRect().width && n === box.lastElementChild; })()`));
  await shot('analysis-several-tests');
  await pickStatistics('t test: Low vs High');
  await until(`(window.StatLabApp.graphs.find((x) => x.id === 'g1').alsoResultIds || []).length === 3`, 'a fourth test is ticked');
  g = await graphOf('g1');
  check('ticking another test adds it and leaves the submenu open with the new tick', J(await subLabels()) === J(ticked('t test: Control vs Low', 'Mann-Whitney: Control vs Rescue', 'Mann-Whitney: Control vs High', 't test: Low vs High')) &&
    J(shownIds(g)) === J([tLow.id, mwRescue.id, mwHigh.id, tLowHigh.id]) && (await drawnLabels()).length === 4 && J(endpoints(g)) === J(g.spec.opts.sig.map((b) => b.name)));
  check('a message counts the tests', await toastText() === '“CXCR3” now shows 4 separate tests. Its look is unchanged.');
  await pickStatistics('t test: Control vs High');
  await until(`(window.StatLabApp.graphs.find((x) => x.id === 'g1').alsoResultIds || []).includes(${J(tTest.id)})`, 'the t test of Control vs High is ticked');
  check('ticking a test of two columns that already have one swaps the two', J(await subLabels()) === J(ticked('t test: Control vs High', 't test: Control vs Low', 'Mann-Whitney: Control vs Rescue', 't test: Low vs High')) &&
    J(shownIds(await graphOf('g1'))) === J([tLow.id, mwRescue.id, tLowHigh.id, tTest.id]));
  await pickStatistics('✓ t test: Control vs Low');
  await until(`window.StatLabApp.graphs.find((x) => x.id === 'g1').resultId === ${J(mwRescue.id)}`, 'the first test is unticked');
  check('unticking the first test leaves the others, and the next one becomes the graph’s own', J(await subLabels()) === J(ticked('t test: Control vs High', 'Mann-Whitney: Control vs Rescue', 't test: Low vs High')) &&
    J(shownIds(await graphOf('g1'))) === J([mwRescue.id, tLowHigh.id, tTest.id]) && !(await resultOf(tLow.id)).graphId && (await resultOf(mwRescue.id)).graphId === 'g1' && (await drawnLabels()).length === 3);
  await run(`Array.from(document.querySelectorAll('#ctx-menu .ctx-sub .ctx-item')).find((n) => n.textContent === 'Mann-Whitney: Control vs High').focus()`);
  await key('Enter', 13);
  await until(`(window.StatLabApp.graphs.find((x) => x.id === 'g1').alsoResultIds || []).includes(${J(mwHigh.id)})`, 'Enter ticks the focused test');
  check('with the keyboard, Enter ticks a test and the same item keeps the focus', await run(`document.activeElement.textContent === '✓ Mann-Whitney: Control vs High' && !!document.activeElement.closest('.ctx-sub')`) &&
    J(shownIds(await graphOf('g1'))) === J([mwRescue.id, tLowHigh.id, mwHigh.id]));
  await pickStatistics('One-way ANOVA');
  await until(`window.StatLabApp.graphs.find((x) => x.id === 'g1').resultId === ${J(anova.id)}`, 'the ANOVA takes over');
  g = await graphOf('g1');
  check('an analysis of all the groups takes the place of the tests and closes the menu', !await run(`!!document.querySelector('#ctx-menu')`) && J(shownIds(g)) === J([anova.id]) && !('alsoResultIds' in g) &&
    g.spec.opts.sig.length === 6 && !(await resultOf(mwRescue.id)).graphId && look(g) === LOOKED);
  await openMenu('#graph-canvas svg'); await openStatistics();
  for (const name of ['t test: Control vs Low', 'Mann-Whitney: Control vs Rescue', 't test: Low vs High']) {
    await pickStatistics(name);
    await until(`(() => { const x = window.StatLabApp.graphs.find((q) => q.id === 'g1'), r = window.StatLabApp.results.find((q) => q.name === ${J(name)}); return x.resultId === r.id || (x.alsoResultIds || []).includes(r.id); })()`, name + ' is ticked');
  }
  await closeMenu();
  g = await graphOf('g1');
  check('a test of two columns takes the place of the ANOVA, and further tests are then added to it', J(shownIds(g)) === J([tLow.id, mwRescue.id, tLowHigh.id]) && J(endpoints(g)) === J(['Control vs Low', 'Control vs Rescue', 'Low vs High']));

  // ---- the order dragged on the graph is kept ----
  const catPoint = (i) => run(`(() => { const r = document.querySelector('#graph-canvas svg .cat-hit[data-i="${i}"]').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height * 0.9) }; })()`);
  const dragFrom = await catPoint(2), dragTo = await catPoint(0);
  await mouse('mouseMoved', dragFrom, { button: 'none' }); await mouse('mousePressed', dragFrom); await mouse('mouseMoved', dragTo, { buttons: 1 }); await mouse('mouseReleased', dragTo); await frames();
  await until(`window.StatLabApp.graphs.find((x) => x.id === 'g1').spec.groups[0].name === 'High'`, 'High is dragged to the front');
  const ORDER = ['High', 'Control', 'Low', 'Rescue'], COLOURS = [LOOK.colors[2], LOOK.colors[0], LOOK.colors[1], LOOK.colors[3]];
  const order = (gr) => gr.spec.groups.map((x) => x.name);
  g = await graphOf('g1');
  check('fixture: High is dragged to the front of the graph; each group keeps its colour and each bracket its two groups',
    J(order(g)) === J(ORDER) && J(g.spec.opts.colors) === J(COLOURS) && J(endpoints(g)) === J(['Control vs Low', 'Control vs Rescue', 'Low vs High']));
  check('the drag moved the groups in the table too', J(await run(`window.StatLabApp.tables[0].columns.map((c) => c.name)`)) === J(ORDER));
  const lowColumn = await run(`window.StatLabApp.tables[0].columns.findIndex((c) => c.name === 'Low')`);
  await click(DATA_ROW); await click(`td.dcell[data-r="1"][data-c="${lowColumn}"]`);
  await run(`(() => { const transfer = new DataTransfer(); transfer.setData('text/plain', '14.5');
    document.querySelector('.sheet-wrap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })); })()`);
  await until(`window.StatLabApp.tables[0].rows[1][${lowColumn}] === '14.5'`, 'a second data edit');
  const LOW = [12, 14.5, 11, 14, 12, 13];
  g = await graphOf('g1');
  check('after a data edit the graph keeps the dragged order, each group with its colour and its new values',
    J(order(g)) === J(ORDER) && J(g.spec.opts.colors) === J(COLOURS) && J(g.spec.groups[2].values) === J(LOW) && J(g.spec.groups[0].values) === J(DATA.High) && look(g) === J([LOOK.title, LOOK.yLabel, LOOK.errorType, COLOURS, LOOK.showPoints]));
  check('each bracket still joins the two groups of its test, with that test’s recomputed P value', J(shownIds(g)) === J([tLow.id, mwRescue.id, tLowHigh.id]) && J(endpoints(g)) === J(['Control vs Low', 'Control vs Rescue', 'Low vs High']) &&
    near(g.spec.opts.sig[0].p, T.unpairedT(CONTROL, LOW, true).p) && near(g.spec.opts.sig[2].p, T.unpairedT(LOW, DATA.High, true).p));
  check('a graph that was never reordered still follows the table, which took the dragged order', J(order(await graphOf(anova.graphId))) === J(ORDER) && J(order(await graphOf(tLowHigh.graphId))) === J(ORDER));
  await click(GRAPH_ROW('g1'));
  await until(`!!document.querySelector('#graph-canvas svg')`, 'the reordered graph');
  await showStatistics('#graph-canvas svg', 'One-way ANOVA', anova.id);
  g = await graphOf('g1');
  check('changing the statistics keeps the order too, and every bracket its two groups', J(order(g)) === J(ORDER) && J(g.spec.opts.colors) === J(COLOURS) && g.spec.opts.sig.length === 6 &&
    g.spec.opts.sig.every((b, k) => endpoints(g)[k].split(' vs ').sort().join() === b.name.split(' vs ').sort().join()));
  await click(DATA_ROW);
  await run(`(() => { const i = Array.from(document.querySelectorAll('input.colname')).find((x) => x.value === 'Control'); i.dispatchEvent(new FocusEvent('focus'));
    i.value = 'Vehicle'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(`window.StatLabApp.tables[0].columns.some((c) => c.name === 'Vehicle')`, 'Control is renamed');
  g = await graphOf('g1');
  check('a renamed column keeps its place in the reordered graph', J(order(g)) === J(['High', 'Vehicle', 'Low', 'Rescue']) && J(g.spec.opts.colors) === J(COLOURS) &&
    g.spec.opts.sig.every((b, k) => endpoints(g)[k].split(' vs ').sort().join() === b.name.split(' vs ').sort().join()) && J(order(await graphOf(anova.graphId))) === J(['High', 'Vehicle', 'Low', 'Rescue']));

  // ---- deleting a result that shares a graph ----
  await click(GRAPH_ROW('g1'));
  await until(`!!document.querySelector('#graph-canvas svg')`, 'the graph, for three tests again');
  await openMenu('#graph-canvas svg'); await openStatistics();
  for (const name of ['t test: Control vs Low', 'Mann-Whitney: Control vs Rescue', 't test: Low vs High']) {
    await pickStatistics(name);
    await until(`(() => { const x = window.StatLabApp.graphs.find((q) => q.id === 'g1'), r = window.StatLabApp.results.find((q) => q.name === ${J(name)}); return x.resultId === r.id || (x.alsoResultIds || []).includes(r.id); })()`, name + ' is ticked again');
  }
  await closeMenu();
  const RESULT_ROW = (id) => `.nav-item[data-view="result"][data-id="${id}"]`;
  async function deleteResult(id) {
    const before = (await state()).results.length;
    await click(RESULT_ROW(id), 'right');
    await until(`!!document.querySelector('#ctx-menu')`, 'the sidebar menu of a result');
    await run(`Array.from(document.querySelectorAll('#ctx-menu > .ctx-item')).find((n) => n.textContent.includes('Delete result')).click()`);
    await until(`window.StatLabApp.results.length === ${before - 1}`, 'the result is deleted');
  }
  await deleteResult(mwRescue.id);
  g = await graphOf('g1');
  check('deleting a result that shares a graph takes its bracket off and leaves the other tests', J(shownIds(g)) === J([tLow.id, tLowHigh.id]) && !g.spec.unavailable &&
    J(g.spec.opts.sig.map((b) => b.name)) === J(['Vehicle vs Low', 'Low vs High']) && J(order(g)) === J(['High', 'Vehicle', 'Low', 'Rescue']));
  await deleteResult(tLow.id);
  g = await graphOf('g1');
  check('deleting the first of them hands the graph to the next', J(shownIds(g)) === J([tLowHigh.id]) && !('alsoResultIds' in g) && J(g.spec.opts.sig.map((b) => b.name)) === J(['Low vs High']) &&
    (await resultOf(tLowHigh.id)).graphId === tLowHigh.graphId);

  // ---- a second test ticked on the open graph, and the saved project ----
  await click(GRAPH_ROW('g1'));
  await until(`!!document.querySelector('#graph-canvas svg')`, 'the graph, before a second test is ticked');
  await openMenu('#graph-canvas svg'); await openStatistics(); await pickStatistics('t test: Control vs High');
  await until(`(window.StatLabApp.graphs.find((x) => x.id === 'g1').alsoResultIds || []).includes(${J(tTest.id)})`, 'a second test is ticked on the graph');
  check('on the graph, ticking a second test adds its bracket and leaves the submenu open', J((await graphOf('g1')).spec.opts.sig.map((b) => b.name)) === J(['Low vs High', 'Vehicle vs High']) && (await drawnLabels()).length === 2 &&
    (await subLabels()).filter((l) => l.startsWith('✓ ')).join() === '✓ t test: Control vs High,✓ t test: Low vs High');
  await closeMenu();
  const savedSeveral = await run('window.StatLab.getStateJSON()'), project = JSON.parse(savedSeveral);
  check('the project is saved at version 30 with the tests that share the graph, and reopens with them', project.v === 30 && J(project.graphs.find((x) => x.id === 'g1').alsoResultIds) === J([tTest.id]) &&
    project.graphs.filter((x) => 'alsoResultIds' in x).length === 1 && await run(`window.StatLab.loadStateJSON(${J(savedSeveral)})`) && await run('window.StatLab.getStateJSON()') === savedSeveral);
  await click(GRAPH_ROW('g1'), 'right');
  await until(`!!document.querySelector('#ctx-menu')`, 'the sidebar menu of the graph');
  await run(`Array.from(document.querySelectorAll('#ctx-menu > .ctx-item')).find((n) => n.textContent.includes('Duplicate graph')).click()`);
  await until(`window.StatLabApp.graphs.length === ${nGraphs + 2}`, 'the graph is duplicated');
  s = await state();
  const copy = s.graphs.find((x) => x.name === 'CXCR3 (copy)');
  check('a duplicate of the graph shows the same tests', !!copy && J(shownIds(copy)) === J([tLowHigh.id, tTest.id]) && J(copy.spec) === J(s.graphs.find((x) => x.id === 'g1').spec));

  // ---- a before–after analysis put on a bar graph of two columns ----
  const withPairs = await state();
  withPairs.tables.push({ id: 't2', type: 'column', name: 'Pressure', columns: [{ name: 'Before' }, { name: 'After' }], rows: [['10', '14'], ['12', '15'], ['11', '15'], ['9', '12'], ['13', '18']] });
  const BARS = { title: 'Pressure', yLabel: 'mmHg', errorType: 'sd', colors: ['#111111', '#999999'] };
  withPairs.graphs.push({ id: 'g2', tableId: 't2', name: 'Pressure', spec: { chartType: 'bar', groups: [{ name: 'Before', values: [10, 12, 11, 9, 13] }, { name: 'After', values: [14, 15, 15, 12, 18] }], opts: BARS } });
  check('fixture: a second table of two columns with a styled bar graph', await run(`window.StatLab.loadStateJSON(${J(J(withPairs))})`));
  await click(GRAPH_ROW('g2'));
  await until(`!!document.querySelector('#graph-canvas svg')`, 'the bar graph of two columns');
  const before2 = await state();
  await analyzeHere('paired-t'); await click('#analyze-go');
  await until(`window.StatLabApp.results.length === ${before2.results.length + 1}`, 'the paired t test runs');
  const g2 = await graphOf('g2'), paired = await lastResult();
  check('a paired t test put on it turns it into a before–after graph (as bars it would show nothing of the test), with its title, axis title and colours',
    g2.resultId === paired.id && g2.spec.chartType === 'paired' && J([g2.spec.opts.title, g2.spec.opts.yLabel, g2.spec.opts.colors]) === J([BARS.title, BARS.yLabel, BARS.colors]) &&
    (await state()).graphs.length === before2.graphs.length && (await state()).active.id === 'g2');
  await openMenu('#graph-canvas svg'); await openStatistics(); await pickStatistics('None');
  await until(`!window.StatLabApp.graphs.find((x) => x.id === 'g2').resultId`, 'the before–after graph shows no statistics');
  check('taking the test off makes it a bar graph again, and the message says that the chart type changed',
    (await graphOf('g2')).spec.chartType === 'bar' && await toastText() === '“Pressure” now shows no statistics. Its chart type changed with them; the rest of its look is unchanged.');

  // ---- tests whose columns are gone can still be taken off, one at a time ----
  await click(DATA_ROW);
  for (const name of ['Rescue', 'High']) {
    await run(`Array.from(document.querySelectorAll('input.colname')).find((x) => x.value === ${J(name)}).id = 'column-to-delete'`);
    await click('#column-to-delete', 'right');
    await until(`!!document.querySelector('#ctx-menu')`, 'the column menu');
    await run(`Array.from(document.querySelectorAll('#ctx-menu > .ctx-item')).find((n) => n.textContent.includes('Delete column')).click()`);
    await until(`!window.StatLabApp.tables[0].columns.some((c) => c.name === ${J(name)})`, name + ' is deleted');
  }
  g = await graphOf('g1');
  check('fixture: with High and Rescue deleted, neither test on the graph can be computed, and the graph says which one first',
    J(shownIds(g)) === J([tLowHigh.id, tTest.id]) && typeof g.spec.unavailable === 'string' && g.spec.unavailable.startsWith('“t test: Low vs High”: Mean comparison unavailable: the two columns chosen for this test are no longer both in the table.'));
  sub = (await openMenu(GRAPH_ROW('g1')), await openStatistics());
  const row = (label) => sub.find((i) => i.label === label);
  check('its sidebar menu still ticks both, enabled so that they can be taken off, and greys out the other tests that cannot be computed',
    !!row('✓ t test: Low vs High') && !row('✓ t test: Low vs High').disabled && row('✓ t test: Low vs High').title.startsWith('Cannot be computed now: ') && row('✓ t test: Low vs High').title.endsWith('Choose it again to take it off.') &&
    !!row('✓ t test: Control vs High') && !row('✓ t test: Control vs High').disabled && !!row('Mann-Whitney: Control vs High') && row('Mann-Whitney: Control vs High').disabled && !row('One-way ANOVA').disabled);
  await pickStatistics('✓ t test: Low vs High');
  await until(`window.StatLabApp.graphs.find((x) => x.id === 'g1').resultId === ${J(tTest.id)}`, 'the first of the two is taken off');
  g = await graphOf('g1');
  check('one is taken off although the other still cannot be computed; the graph now names that one',
    J(shownIds(g)) === J([tTest.id]) && typeof g.spec.unavailable === 'string' && g.spec.unavailable.startsWith('Mean comparison unavailable: the two columns chosen') &&
    (await toastText()).startsWith('Taken off “CXCR3”. The graph still cannot be drawn: Mean comparison unavailable'));
  await pickStatistics('✓ t test: Control vs High');
  await until(`!window.StatLabApp.graphs.find((x) => x.id === 'g1').resultId`, 'the last test is taken off');
  g = await graphOf('g1');
  check('with the last one off the graph is drawn again, without statistics, with its look and order',
    !g.spec.unavailable && J(shownIds(g)) === J([]) && !(g.spec.opts.sig || []).length && J(g.spec.groups.map((x) => x.name)) === J(['Vehicle', 'Low']) && g.spec.chartType === 'box' && g.spec.opts.title === LOOK.title);
  await closeMenu();

  check('no page errors', errors.length === 0);
  console.log(pass + ' graph statistics checks passed');
  clearTimeout(watchdog); fs.rmSync(temp, { recursive: true, force: true }); app.exit(0);
}).catch((error) => { console.error(error && error.stack || error); app.exit(1); });
