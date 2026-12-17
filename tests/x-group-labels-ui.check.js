// The second row of x-axis labels in the real renderer (graph opts.xGroupLabels, .xGroupLine,
// .xGroupShorten; project version 30), driven with real pointer and keyboard input: the boxes in
// Axis labels and scale, joining, Fill from first word, Clear, the line choice, Shorten names, a click
// on a drawn label, reordering, the graph made again from its table, save and reopen; then the same on a
// Grouped table's graph, whose rows and column groups (Swap factors) each keep their own labels.
// Run: electron tests/x-group-labels-ui.check.js   (STATLAB_HEADLESS=1 to keep it off screen;
// UI_EVIDENCE=<dir> writes a PNG of each checkpoint)
require('./support/headless');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'minastat-xgroup-'));
app.setPath('userData', temp); app.setPath('sessionData', temp);
app.on('window-all-closed', () => {});
let win, pass = 0;
const J = JSON.stringify;
const run = (source) => win.webContents.executeJavaScript(source, true);
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const opts = async () => (await state()).graphs[0].spec.opts;
const ok = (name, value) => { assert.ok(value, name); console.log('PASS', name); pass++; };
const frames = () => run('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
async function until(source, name = source) {
  const end = Date.now() + 10000;
  while (!await run(source)) {
    if (Date.now() > end) throw new Error('Timed out: ' + name);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
async function pointOf(expr, name = expr) {
  const point = await run(`(() => {
    const e = ${expr};
    if (!e || !e.checkVisibility() || e.disabled) return { error: 'Not usable: ' + ${J(name)} };
    e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = e.getBoundingClientRect();
    const x = Math.round(r.x + r.width / 2), y = Math.round(r.y + r.height / 2);
    const hit = document.elementFromPoint(x, y);
    if (!(e === hit || e.contains(hit))) return { error: 'Covered: ' + ${J(name)} };
    return { x, y };
  })()`);
  assert.ok(!point.error, point.error);
  return point;
}
async function clickExpr(expr, name = expr) {
  const point = await pointOf(expr, name);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, ...point });
  }
  await frames();
}
const click = (selector) => clickExpr(`document.querySelector(${J(selector)})`, selector);
async function key(keyName, code, modifiers = 0) {
  for (const type of ['keyDown', 'keyUp']) {
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type, key: keyName, windowsVirtualKeyCode: code, modifiers });
  }
}
// Select all in a box and type over it, as a person would.
async function typeInto(selector, text) {
  await click(selector);
  await key('a', 65, process.platform === 'darwin' ? 4 : 2);
  if (text) await win.webContents.debugger.sendCommand('Input.insertText', { text });
  else await key('Backspace', 8);
  await frames();
}
async function drag(fromExpr, toExpr) {
  const dbg = win.webContents.debugger;
  const a = await pointOf(fromExpr), b = await pointOf(toExpr);
  await dbg.sendCommand('Input.setInterceptDrags', { enabled: true });
  let onMessage;
  const intercepted = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out: drag not started')), 5000);
    onMessage = (_event, method, params) => { if (method === 'Input.dragIntercepted') { clearTimeout(timer); resolve(params.data); } };
    dbg.on('message', onMessage);
  });
  try {
    await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...a });
    for (let i = 1; i <= 6; i++) {
      await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'left', buttons: 1,
        x: Math.round(a.x + (b.x - a.x) * i / 6), y: Math.round(a.y + (b.y - a.y) * i / 6) });
    }
    const data = await intercepted;
    for (const type of ['dragEnter', 'dragOver', 'drop']) await dbg.sendCommand('Input.dispatchDragEvent', { type, ...b, data });
    await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...b });
  } finally {
    dbg.removeListener('message', onMessage);
    await dbg.sendCommand('Input.setInterceptDrags', { enabled: false });
  }
}
async function capture(name) {
  if (!process.env.UI_EVIDENCE) return;
  fs.mkdirSync(process.env.UI_EVIDENCE, { recursive: true });
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1430, y: 950 });
  await frames();
  fs.writeFileSync(path.join(process.env.UI_EVIDENCE, name + '.png'), (await win.webContents.capturePage()).toPNG());
}
const NAMES = ['Naive', 'WT Vehicle', 'WT Drug', 'KO Vehicle', 'KO Drug'];
function fixture() {
  const values = [[8, 8.5, 7.6], [10, 12, 11], [18, 20, 19], [11, 13, 12], [25, 27, 26]];
  return {
    tables: [{ id: 't', type: 'column', name: 'Genotype x drug', columns: NAMES.map((name) => ({ name })),
      rows: [0, 1, 2].map((r) => values.map((v) => String(v[r]))) }],
    results: [],
    graphs: [{ id: 'g', tableId: 't', name: 'Genotype x drug', spec: { chartType: 'bar',
      groups: NAMES.map((name, i) => ({ name, values: values[i] })), opts: { title: 'Response', yLabel: 'Value', errorType: 'sem' } } }],
    active: { view: 'graph', id: 'g' },
  };
}
// A Grouped table: genotype x drug in the rows, sex in the column groups (three replicates each).
const ROWS = ['WT Vehicle', 'WT Drug', 'KO Vehicle', 'KO Drug'], SEXES = ['Male', 'Female'];
function groupedFixture() {
  const cells = [[[10, 12, 11], [9, 11, 10]], [[18, 20, 19], [16, 17, 18]], [[11, 13, 12], [12, 14, 13]], [[25, 27, 26], [22, 24, 23]]];
  return {
    tables: [{ id: 'tg', type: 'grouped', name: 'Genotype x drug by sex', notes: '', columns: [], groupNames: SEXES, nsub: 3, rowTitles: ROWS,
      rows: cells.map((row) => row.flatMap((reps) => reps.map(String))) }],
    results: [],
    graphs: [{ id: 'gg', tableId: 'tg', name: 'Genotype x drug by sex', spec: { chartType: 'grouped', cells, rowNames: ROWS, colNames: SEXES,
      opts: { title: 'Response', yLabel: 'Value', errorType: 'sem' } } }],
    active: { view: 'graph', id: 'gg' },
  };
}
async function load(data) {
  assert.ok(await run(`window.StatLab.loadStateJSON(${J(J(data))})`), 'fixture loads');
  await until('!!document.querySelector("#graph-canvas svg")', 'graph drawn');
}
const drawn = () => run(`Array.from(document.querySelectorAll('#graph-canvas svg .x-group-label')).map((g) => ({ from: +g.dataset.xgroup,
  text: g.querySelector('text').textContent, line: !!g.querySelector('line'), bracket: !!g.querySelector('path') }))`);
// The names under the axis: level centred text drawn straight on the graph, less its title (the turned y title is left out).
const names = () => run(`Array.from(document.querySelectorAll('#graph-canvas svg > text[text-anchor="middle"]')).filter((t) => !t.hasAttribute('transform')).map((t) => t.textContent).filter((t) => t !== 'Response')`);
const boxes = () => run(`Array.from(document.querySelectorAll('#graph-xgroup .xgroup-rows input')).map((i) => i.value)`);
const boxNames = () => run(`Array.from(document.querySelectorAll('#graph-xgroup .xgroup-rows input')).map((i) => i.getAttribute('aria-label'))`);
const spansDrawn = async () => (await drawn()).map((d) => [d.from, d.text]);
async function closePopups() {
  for (const id of ['graph-axes', 'graph-order']) {
    if (await run(`!!document.querySelector('#${id}')?.matches(':popover-open')`)) {
      await key('Escape', 27);
      await until(`!document.querySelector('#${id}').matches(':popover-open')`, id + ' closed');
    }
  }
}
const isOpen = () => run(`!!document.querySelector('#graph-axes')?.matches(':popover-open')`);
async function openAxes() {
  if (!await isOpen()) await click('#graph-axes-trigger');
  await until(`document.querySelector('#graph-axes').matches(':popover-open')`, 'Axis popup open');
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 1440, height: 960, webPreferences: { contextIsolation: true, backgroundThrottling: false, spellcheck: false } });
  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  win.webContents.debugger.attach('1.3');
  win.setContentSize(1440, 960);
  await until('innerWidth === 1440 && innerHeight === 960', 'viewport');
  await load(fixture());
  await capture('xgroup-none');
  const start = await opts();
  ok('a graph with no labels draws no second row and saves no label fields', (await drawn()).length === 0 &&
    !['xGroupLabels', 'xGroupLine', 'xGroupShorten'].some((k) => k in start));

  // --- the section in Axis labels and scale ---
  await openAxes();
  ok('Axis labels and scale holds X-axis group labels with one empty box per group, named, after the y-axis settings', await run(`(() => {
    const sec = document.querySelector('#graph-axes #graph-xgroup'), y = document.querySelector('#graph-axes #graph-y-label');
    const rows = Array.from(sec.querySelectorAll('.xgroup-rows input'));
    return sec.querySelector(':scope > label').textContent === 'X-axis group labels' && !!(y.compareDocumentPosition(sec) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      rows.length === 5 && rows.every((r, i) => r.value === '' && r.getAttribute('aria-label') === 'Group label for ' + ${J(NAMES)}[i]);
  })()`));
  ok('with no label set, the line choice and Shorten names wait (disabled), set to Line and off',
    await run(`document.querySelector('#graph-xgroup-line').disabled && document.querySelector('#graph-xgroup-line').value === 'line' &&
      document.querySelector('#graph-xgroup-shorten').disabled && !document.querySelector('#graph-xgroup-shorten').checked`));
  ok('the new buttons and the shorten row use the instant tooltip, with no native title',
    await run(`['#graph-xgroup-fill', '#graph-xgroup-clear', '#graph-xgroup-shorten'].every((s) => { const n = document.querySelector(s).closest('[data-ui-tip]'); return n && n.dataset.uiTip.length > 20 && !n.hasAttribute('title'); })`));

  // --- typing joins neighbours ---
  await typeInto('#graph-xgroup-1', 'WT');
  await typeInto('#graph-xgroup-2', 'WT');
  await typeInto('#graph-xgroup-3', 'KO');
  await typeInto('#graph-xgroup-4', 'KO');
  ok('typed labels are saved one per group, the first box left empty', J((await opts()).xGroupLabels) === J(['', 'WT', 'WT', 'KO', 'KO']));
  ok('the graph draws one label for each run of neighbours with the same text, each with a line',
    J(await drawn()) === J([{ from: 1, text: 'WT', line: true, bracket: false }, { from: 3, text: 'KO', line: true, bracket: false }]));
  ok('the bar beside the boxes marks the two joined pairs, and the popup stays open while typing', await isOpen() &&
    J(await run(`Array.from(document.querySelectorAll('#graph-xgroup .xgroup-join')).map((j) => j.dataset.span ?? '')`)) === J(['', '0', '0', '1', '1']));
  ok('the line choice and Shorten names are ready once a label is set',
    await run(`!document.querySelector('#graph-xgroup-line').disabled && !document.querySelector('#graph-xgroup-shorten').disabled`));
  await capture('xgroup-typed-popup');

  // --- line choice ---
  await run(`(() => { const s = document.querySelector('#graph-xgroup-line'); s.value = 'bracket'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  ok('Bracket is saved and drawn with ends that turn up', (await opts()).xGroupLine === 'bracket' && (await drawn()).every((d) => d.bracket && !d.line));
  await run(`(() => { const s = document.querySelector('#graph-xgroup-line'); s.value = 'none'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  ok('None draws the labels with no line', (await opts()).xGroupLine === 'none' && (await drawn()).every((d) => !d.bracket && !d.line && d.text));
  await run(`(() => { const s = document.querySelector('#graph-xgroup-line'); s.value = 'line'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  ok('choosing Line again removes the saved choice (Line is the default)', !('xGroupLine' in (await opts())) && (await drawn()).every((d) => d.line));

  // --- shorten ---
  await click('#graph-xgroup-shorten');
  ok('Shorten names is saved, and names under a label lose its word on the graph only', (await opts()).xGroupShorten === true &&
    J(await names()) === J(['Naive', 'Vehicle', 'Drug', 'Vehicle', 'Drug']) && J((await state()).tables[0].columns.map((c) => c.name)) === J(NAMES));
  await capture('xgroup-shortened');
  await click('#graph-xgroup-shorten');
  ok('turning Shorten names off removes it and shows the full names', !('xGroupShorten' in (await opts())) && J(await names()) === J(NAMES));

  // --- Clear and Fill from first word ---
  await click('#graph-xgroup-clear');
  ok('Clear empties every box, removes the labels and draws no row', !('xGroupLabels' in (await opts())) && (await drawn()).length === 0 &&
    (await boxes()).every((v) => v === ''));
  await click('#graph-xgroup-fill');
  ok('Fill from first word fills each box with its group\'s first word, leaving one-word names empty',
    J((await opts()).xGroupLabels) === J(['', 'WT', 'WT', 'KO', 'KO']) && J(await boxes()) === J(['', 'WT', 'WT', 'KO', 'KO']) && (await drawn()).length === 2);
  await key('Escape', 27);
  await until(`!document.querySelector('#graph-axes').matches(':popover-open')`, 'popup closed');

  // --- click a drawn label ---
  await clickExpr(`document.querySelectorAll('#graph-canvas svg .x-group-label text')[1]`, 'KO label on the graph');
  await until(`document.querySelector('#graph-axes').matches(':popover-open')`, 'popup opened by the label');
  ok('clicking KO on the graph opens Axis labels and scale with its first box focused and selected', await run(`(() => {
    const a = document.activeElement; return a && a.id === 'graph-xgroup-3' && a.selectionStart === 0 && a.selectionEnd === a.value.length; })()`));
  await capture('xgroup-click-label');
  await key('Escape', 27);
  await until(`!document.querySelector('#graph-axes').matches(':popover-open')`, 'popup closed');

  // --- reorder: a label goes with its group ---
  await click('#graph-order-trigger');
  await until(`document.querySelector('#graph-order').matches(':popover-open')`, 'Order popup');
  const chip = (i) => `document.querySelectorAll('#graph-order .chip')[${i}]`;
  await drag(chip(0), chip(4));
  await until(`JSON.parse(window.StatLab.getStateJSON()).graphs[0].spec.groups[4].name === 'Naive'`, 'Naive moved to the end');
  ok('dragging Naive to the end carries every label with its group', J((await opts()).xGroupLabels) === J(['WT', 'WT', 'KO', 'KO', '']) &&
    J((await drawn()).map((d) => [d.from, d.text])) === J([[0, 'WT'], [2, 'KO']]));

  // --- the graph made again from its table keeps the labels ---
  await run(`document.querySelector('#graph-source').click()`);
  await until('!!document.querySelector(".view-head input")', 'data view');
  await clickExpr(`Array.from(document.querySelectorAll('.view-actions button')).find((b) => b.textContent === '◧ Graph')`, '◧ Graph');
  await until('!!document.querySelector("#graph-canvas svg")', 'graph again');
  ok('◧ Graph makes the graph again from the table and keeps its labels, line and order',
    J((await opts()).xGroupLabels) === J(['WT', 'WT', 'KO', 'KO', '']) && (await state()).graphs[0].spec.groups[4].name === 'Naive' && (await drawn()).length === 2);

  // --- save and reopen ---
  await openAxes();
  await run(`(() => { const s = document.querySelector('#graph-xgroup-line'); s.value = 'bracket'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await click('#graph-xgroup-shorten');
  const saved = await state();
  ok('the project is saved at version 30 with the labels, the line choice and Shorten names', saved.v === 30 &&
    J([saved.graphs[0].spec.opts.xGroupLabels, saved.graphs[0].spec.opts.xGroupLine, saved.graphs[0].spec.opts.xGroupShorten]) === J([['WT', 'WT', 'KO', 'KO', ''], 'bracket', true]));
  await load(fixture());
  await load(saved);
  ok('reopening the saved project draws the same row', J(await drawn()) === J([{ from: 0, text: 'WT', line: false, bracket: true }, { from: 2, text: 'KO', line: false, bracket: true }]) &&
    J(await names()) === J(['Vehicle', 'Drug', 'Vehicle', 'Drug', 'Naive']));
  ok('the drawn SVG, which Export saves, carries the row', (await run(`document.querySelector('#graph-canvas svg').outerHTML`)).includes('class="x-group-label"'));

  // --- a narrow window ---
  win.setContentSize(900, 600);
  await until('innerWidth === 900 && innerHeight === 600', 'narrow viewport');
  await openAxes();
  await run(`document.querySelector('#graph-xgroup-4').scrollIntoView({ block: 'nearest' })`);
  ok('at 900 × 600 the popup stays on screen and its last box can be reached', await run(`(() => {
    const p = document.querySelector('#graph-axes').getBoundingClientRect(), b = document.querySelector('#graph-xgroup-4').getBoundingClientRect();
    return p.top >= 0 && p.bottom <= innerHeight && p.right <= innerWidth && b.top >= p.top && b.bottom <= p.bottom; })()`));
  await capture('xgroup-narrow');
  await key('Escape', 27);

  // --- a Grouped table's graph: labels under the rows, and the column groups' own when swapped ---
  win.setContentSize(1440, 960);
  await until('innerWidth === 1440 && innerHeight === 960', 'wide viewport again');
  await load(groupedFixture());
  await openAxes();
  ok('a grouped graph has X-axis group labels with one empty box per row, named', J(await boxNames()) === J(ROWS.map((n) => 'Group label for ' + n)) &&
    (await boxes()).every((v) => v === ''));
  await click('#graph-xgroup-fill');
  ok('Fill from first word labels the rows, saved as the rows\' labels, and the graph draws one label per run',
    J((await opts()).xGroupLabels) === J(['WT', 'WT', 'KO', 'KO']) && J(await spansDrawn()) === J([[0, 'WT'], [2, 'KO']]) && (await drawn()).every((d) => d.line));
  await click('#graph-xgroup-shorten');
  ok('Shorten names shortens the row names on the graph only', J(await names()) === J(['Vehicle', 'Drug', 'Vehicle', 'Drug']) &&
    J((await state()).tables[0].rowTitles) === J(ROWS));
  await capture('xgroup-grouped');
  await closePopups();

  // swap: the column groups run along the x axis, with boxes of their own
  await click('#graph-swap-factors');
  await until(`JSON.parse(window.StatLab.getStateJSON()).graphs[0].spec.opts.swapFactors === true && !!document.querySelector('#graph-canvas svg')`, 'factors swapped');
  ok('swapped, the rows\' labels are kept but not drawn under the column groups', J((await opts()).xGroupLabels) === J(['WT', 'WT', 'KO', 'KO']) &&
    (await drawn()).length === 0);
  await openAxes();
  ok('swapped, the boxes are the column groups\', empty', J(await boxNames()) === J(SEXES.map((n) => 'Group label for ' + n)) && J(await boxes()) === J(['', '']));
  await typeInto('#graph-xgroup-0', 'Sex');
  ok('a label typed for a column group is saved as the column groups\' own and drawn under it, the rows\' labels untouched',
    J((await opts()).xGroupColLabels) === J(['Sex', '']) && J((await opts()).xGroupLabels) === J(['WT', 'WT', 'KO', 'KO']) && J(await spansDrawn()) === J([[0, 'Sex']]));
  await capture('xgroup-grouped-swapped');
  await closePopups();
  await click('#graph-order-trigger');
  await until(`document.querySelector('#graph-order').matches(':popover-open')`, 'Order popup (swapped)');
  await drag(chip(0), chip(1));   // the column groups come first while swapped
  await until(`JSON.parse(window.StatLab.getStateJSON()).graphs[0].spec.colNames[0] === 'Female'`, 'Female first');
  ok('dragging a column group carries its label', J((await opts()).xGroupColLabels) === J(['', 'Sex']) && J(await spansDrawn()) === J([[1, 'Sex']]));
  await closePopups();

  // swap back: the rows' labels return
  await click('#graph-swap-factors');
  await until(`!('swapFactors' in JSON.parse(window.StatLab.getStateJSON()).graphs[0].spec.opts) && !!document.querySelector('#graph-canvas svg')`, 'swapped back');
  ok('swapping back draws the rows\' labels again, and the column groups keep theirs', J(await spansDrawn()) === J([[0, 'WT'], [2, 'KO']]) &&
    J((await opts()).xGroupColLabels) === J(['', 'Sex']));
  await click('#graph-order-trigger');
  await until(`document.querySelector('#graph-order').matches(':popover-open')`, 'Order popup');
  await drag(chip(0), chip(3));
  await until(`JSON.parse(window.StatLab.getStateJSON()).graphs[0].spec.rowNames[3] === 'WT Vehicle'`, 'WT Vehicle moved to the end');
  ok('dragging a row carries its label', J((await opts()).xGroupLabels) === J(['WT', 'KO', 'KO', 'WT']) && J(await spansDrawn()) === J([[0, 'WT'], [1, 'KO'], [3, 'WT']]));
  await closePopups();

  // made again from its table, then shown as lines
  await run(`document.querySelector('#graph-source').click()`);
  await until('!!document.querySelector(".view-head input")', 'grouped data view');
  await clickExpr(`Array.from(document.querySelectorAll('.view-actions button')).find((b) => b.textContent === '◧ Graph')`, '◧ Graph');
  await until('!!document.querySelector("#graph-canvas svg")', 'grouped graph again');
  ok('◧ Graph makes the grouped graph again and keeps both factors\' labels and the order',
    J([(await opts()).xGroupLabels, (await opts()).xGroupColLabels]) === J([['WT', 'KO', 'KO', 'WT'], ['', 'Sex']]) &&
    (await state()).graphs[0].spec.rowNames[3] === 'WT Vehicle' && J(await spansDrawn()) === J([[0, 'WT'], [1, 'KO'], [3, 'WT']]));
  await click('#graph-type-grouped-line');
  await until(`JSON.parse(window.StatLab.getStateJSON()).graphs[0].spec.chartType === 'grouped-line' && !!document.querySelector('#graph-canvas svg .grouped-line-series')`, 'line graph');
  ok('the line graph of the same table draws the same labels', J(await spansDrawn()) === J([[0, 'WT'], [1, 'KO'], [3, 'WT']]));
  await capture('xgroup-grouped-line');
  await clickExpr(`document.querySelectorAll('#graph-canvas svg .x-group-label text')[1]`, 'KO label on the line graph');
  await until(`document.querySelector('#graph-axes').matches(':popover-open')`, 'popup opened by the line graph label');
  ok('clicking KO on the line graph opens its first box, focused', await run(`document.activeElement && document.activeElement.id === 'graph-xgroup-1'`));
  await closePopups();
  const groupedSaved = await state();
  ok('the project is saved at version 30 with both factors\' labels', groupedSaved.v === 30 &&
    J([groupedSaved.graphs[0].spec.opts.xGroupLabels, groupedSaved.graphs[0].spec.opts.xGroupColLabels]) === J([['WT', 'KO', 'KO', 'WT'], ['', 'Sex']]));
  await load(fixture());
  await load(groupedSaved);
  ok('reopening it draws the same labels under the shortened row names', J(await spansDrawn()) === J([[0, 'WT'], [1, 'KO'], [3, 'WT']]) &&
    J(await names()) === J(['Drug', 'Vehicle', 'Drug', 'Vehicle']));

  // --- graphs without group names along the x axis ---
  const xy = fixture();
  xy.tables[0] = { id: 't', type: 'xy', name: 'Dose response', columns: [{ name: 'X' }, { name: 'Y' }], rows: [['1', '2'], ['2', '4'], ['3', '5']] };
  xy.graphs[0].spec = { chartType: 'xy', xs: [1, 2, 3], ys: [2, 4, 5], opts: { title: 'XY', xGroupLabels: ['A', 'A', 'A'] } };
  await load(xy);
  ok('an XY graph has no X-axis group labels section and draws no row', !(await run('!!document.querySelector("#graph-xgroup")')) && (await drawn()).length === 0);
  console.log(`\n${pass} x-axis group label UI checks passed`);
}).then(() => finish(0)).catch((error) => { console.error(error); finish(1); });
function finish(code) {
  BrowserWindow.getAllWindows().forEach((w) => w.destroy());
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}
