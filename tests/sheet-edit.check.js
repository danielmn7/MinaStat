// Native grid replacement tests. Run: npm exec --offline -- electron tests/sheet-edit.check.js
require('./support/headless'); // keep Electron test windows off the screen
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const D = require('../js/data.js');

const root = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-sheet-edit-'));
app.setPath('userData', temp);
app.setPath('sessionData', temp);
let win, pass = 0;
const JS_SOURCE_ESCAPE_MAP = {
  '<': '\\u003C',
  '>': '\\u003E',
  '/': '\\u002F',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029'
};
const escapeForJsSource = (str) => str.replace(/[<>/\u2028\u2029]/g, (ch) => JS_SOURCE_ESCAPE_MAP[ch]);
const run = (code) => win.webContents.executeJavaScript(code, true);
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const cell = (r, c) => `td.dcell[data-r="${r}"][data-c="${c}"]`;
const value = async (c = 0) => (await state()).tables[0].rows[0][c];
const editor = () => run(`(() => {
  const input = document.querySelector('input.celledit');
  return input && { value: input.value, start: input.selectionStart,
    end: input.selectionEnd, focused: document.activeElement === input };
})()`);
function check(name, condition) {
  assert.ok(condition, name);
  console.log('PASS', name);
  pass++;
}
async function fixture(type = 'column', old = '9876', c = 0) {
  const table = new D.DataTable(type);
  table.id = 'sheet-edit-fixture';
  table.rows = Array.from({ length: 3 }, () => new Array(table.width()).fill(''));
  if (type === 'grouped') table.rowTitles = ['Row 1', 'Row 2', 'Row 3'];
  table.setCell(0, c, old);
  const json = JSON.stringify({ tables: [table], results: [], graphs: [],
    counter: 1, active: { view: 'data', id: table.id } });
  assert.strictEqual(await run(`window.StatLab.loadStateJSON(${JSON.stringify(json)})`), true);
  return (await state()).tables[0];
}
async function click(selector, count = 1, modifiers = 0) {
  const point = await run(`(() => {
    const target = document.querySelector(${JSON.stringify(selector)});
    if (!target || !target.checkVisibility()) throw new Error('Not visible: ' + ${JSON.stringify(selector)});
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const rect = target.getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
  })()`);
  for (let clickCount = 1; clickCount <= count; clickCount++) {
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', {
      type: 'mousePressed', button: 'left', clickCount, modifiers, ...point,
    });
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', {
      type: 'mouseReleased', button: 'left', clickCount, modifiers, ...point,
    });
  }
}
async function key(name, code, modifiers = 0) {
  const event = { key: name, windowsVirtualKeyCode: code, modifiers };
  await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', {
    type: 'keyDown', ...event, ...(name === 'Enter' ? { text: '\r' } : {}),
  });
  await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
}
async function typeText(text) {
  // Include the initial keydown: bulk insertion would bypass type-to-replace.
  // Omit printable virtual-key codes so punctuation cannot become Delete/Insert.
  for (const ch of text) {
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', {
      type: 'keyDown', key: ch, text: ch,
    });
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });
  }
}
const active = (r, c) => run(`!!document.querySelector(${JSON.stringify(cell(r, c) + '.active')})`);
// Clipboard events carry their own DataTransfer, so these tests never touch the OS clipboard.
const copySelection = () => run(`(() => {
  const data = new DataTransfer();
  document.querySelector('.sheet-wrap').dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }));
  return data.getData('text/plain');
})()`);
const pasteIntoEditor = (text) => run(`(() => {
  const data = new DataTransfer(); data.setData('text/plain', ${JSON.stringify(text)});
  const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
  document.querySelector('input.celledit').dispatchEvent(event);
  return event.defaultPrevented;
})()`);
const selected = () => run(`Array.from(document.querySelectorAll('td.dcell.sel'), (td) => td.dataset.r + ',' + td.dataset.c).join(' ')`);
async function copyPasteFixture(destType) {
  const source = new D.DataTable('column');
  source.id = 'copy-source';
  source.rows = Array.from({ length: 4 }, () => new Array(source.width()).fill(''));
  ['1.5', '-2.25e-3', '0'].forEach((v, r) => source.setCell(r, 0, v));
  const dest = new D.DataTable(destType);
  dest.id = 'copy-dest';
  dest.rows = Array.from({ length: 4 }, () => new Array(dest.width()).fill(''));
  if (destType === 'grouped') dest.rowTitles = ['Row 1', 'Row 2', 'Row 3', 'Row 4'];
  const json = JSON.stringify({ tables: [source, dest], results: [], graphs: [],
    counter: 2, active: { view: 'data', id: source.id } });
  assert.strictEqual(await run(`window.StatLab.loadStateJSON(${JSON.stringify(json)})`), true);
  return JSON.parse(JSON.stringify(dest.rows));
}
const destRows = async () => (await state()).tables.find((t) => t.id === 'copy-dest').rows;

// ---- ＋ Column/Group/Replicate/Row keep the place; the cell right-click menu ----
// These checks report every failure by name and fail together at the end of the block,
// so one run on old bytes lists each of them.
const softFails = [];
function soft(name, condition) {
  if (condition) { console.log('PASS', name); pass++; } else { console.log('FAIL', name); softFails.push(name); }
}
async function loadTable(table) {
  const json = JSON.stringify({ tables: [table], results: [], graphs: [], counter: 1, active: { view: 'data', id: table.id } });
  assert.strictEqual(await run(`window.StatLab.loadStateJSON(${JSON.stringify(json)})`), true);
}
function wideTable(type) {
  const t = new D.DataTable(type);
  t.id = 'sheet-place';
  if (type === 'grouped') { t.groupNames = Array.from({ length: 10 }, (_, i) => 'G' + (i + 1)); t.nsub = 3; t.rowTitles = Array.from({ length: 40 }, (_, i) => 'Row ' + (i + 1)); }
  else t.setColumns(Array.from({ length: 30 }, (_, i) => 'C' + (i + 1)));
  t.rows = Array.from({ length: 40 }, (_, r) => Array.from({ length: t.width() }, (_, c) => String(r * 100 + c)));
  return t;
}
const setScroll = (left, top) => run(`(() => { const w = document.querySelector('.sheet-wrap'); w.scrollLeft = ${left}; w.scrollTop = ${top}; return [w.scrollLeft, w.scrollTop]; })()`);
// Where the wrap is scrolled and whether a cell lies inside its visible part, clear of the
// sticky row numbers and header.
const place = (r, c) => run(`(() => {
  const w = document.querySelector('.sheet-wrap'), td = document.querySelector(${JSON.stringify(cell(r, c))});
  const b = w.getBoundingClientRect(), t = td && td.getBoundingClientRect();
  const rh = w.querySelector('tbody td.rowhead').getBoundingClientRect().width, hh = w.querySelector('thead').getBoundingClientRect().height;
  return { left: w.scrollLeft, top: w.scrollTop, page: document.querySelector('#content').scrollTop, doc: document.scrollingElement.scrollTop,
    inX: !!t && t.left >= b.left + w.clientLeft + rh - 1 && t.right <= b.left + w.clientLeft + w.clientWidth + 1,
    inY: !!t && t.top >= b.top + w.clientTop + hh - 1 && t.bottom <= b.top + w.clientTop + w.clientHeight + 1,
    focused: document.activeElement === w, wide: w.scrollWidth > w.clientWidth + 50, tall: w.scrollHeight > w.clientHeight + 50 };
})()`);
async function mouseAt(point, button = 'left', modifiers = 0) {
  for (const type of ['mousePressed', 'mouseReleased']) {
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, button, clickCount: 1, modifiers, ...point });
  }
}
// A tools-row button's centre, scrolled into view first so the click itself moves nothing.
const toolPoint = (label) => run(`(() => {
  const b = Array.from(document.querySelectorAll('.grid-tools button')).find((x) => x.textContent === ${JSON.stringify(label)});
  b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
})()`);
// A cell's centre, scrolled into view first (as the suite's click() does).
const cellPoint = (selector) => run(`(() => {
  const t = document.querySelector(${JSON.stringify(selector)}); t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const r = t.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
})()`);
const rightClick = async (selector) => mouseAt(await cellPoint(selector), 'right');
const menuLabels = () => run(`Array.from(document.querySelectorAll('#ctx-menu > *'), (n) => n.classList.contains('ctx-sep') ? '—' : n.textContent)`);
// Real click on a menu item; false when the menu or the item is missing.
async function menuClick(label) {
  const at = await run(`(() => {
    const it = Array.from(document.querySelectorAll('#ctx-menu .ctx-item')).find((n) => n.textContent === ${JSON.stringify(label)});
    if (!it) return null; const r = it.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  })()`);
  if (!at) return false;
  await mouseAt(at);
  return true;
}
const closeMenu = () => run(`void document.querySelector('#ctx-menu')?.remove()`);
async function waitFor(expr, ms = 2000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await run(expr)) return true; await new Promise((r) => setTimeout(r, 25)); }
  return false;
}
const rows = async () => (await state()).tables[0].rows;
const toastIs = (text) => waitFor(`(() => { const t = document.querySelector('#toast'); return !t.hidden && t.textContent === ${JSON.stringify(text)}; })()`);
const clearToast = () => run(`void (document.querySelector('#toast').textContent = '')`);
const sheetFocused = () => waitFor(`document.activeElement === document.querySelector('.sheet-wrap')`);
// The page's clipboard is replaced by a stub, so these checks never touch the OS clipboard.
const stubClipboard = (mode, text = '') => run(`(() => {
  window.__clip = ${JSON.stringify(text)};
  const no = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
  const stub = ${JSON.stringify(mode)} === 'reject'
    ? { writeText: no, readText: no }
    : { writeText: (t) => { window.__clip = t; return Promise.resolve(); }, readText: () => Promise.resolve(window.__clip) };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: stub });
  return true;
})()`);
const clip = () => run('window.__clip');

async function sheetPlaceChecks(errors) {
  // ＋ Column on a 30-column table scrolled part-way down and to the start.
  await loadTable(wideTable('column'));
  await setScroll(0, 200);
  let at = await toolPoint('＋ Column');
  let before = await place(0, 0);
  await mouseAt(at);
  let after = await place(0, 30);
  soft('＋ Column: the sheet scrolls sideways and the new last column is fully in view', before.wide && after.inX);
  soft('＋ Column: the vertical scroll position is kept', before.top === 200 && Math.abs(after.top - before.top) <= 1);
  soft('＋ Column: the new column\'s first cell is active and the sheet has the keyboard', await active(0, 30) && after.focused);
  await typeText('42');
  await key('Enter', 13);
  soft('＋ Column: typing goes into the new column\'s first cell', (await rows())[0][30] === '42');

  // ＋ Group and ＋ Replicate on a grouped table.
  for (const [label, lastCol] of [['＋ Group', 32], ['＋ Replicate', 39]]) {
    await loadTable(wideTable('grouped'));
    await setScroll(0, 200);
    at = await toolPoint(label);
    before = await place(0, 0);
    await mouseAt(at);
    after = await place(0, lastCol);
    soft(label + ': the last added column is fully in view and the vertical position is kept',
      before.wide && after.inX && before.top === 200 && Math.abs(after.top - before.top) <= 1);
    soft(label + ': the last added column\'s first cell is active with the keyboard in the sheet', await active(0, lastCol) && after.focused);
  }

  // ＋ Row keeps the sideways position and shows the new last row under the active column.
  await loadTable(wideTable('column'));
  await click(cell(5, 8));
  await setScroll(400, 100);
  at = await toolPoint('＋ Row');
  before = await place(0, 0);
  await mouseAt(at);
  after = await place(40, 8);
  soft('＋ Row: the horizontal scroll position is kept and the new last row is in view',
    before.tall && before.left === 400 && Math.abs(after.left - before.left) <= 1 && after.inY);
  soft('＋ Row: the new row\'s cell under the previously active column is active', await active(40, 8) && after.focused);

  // A table narrower than the sheet: nothing scrolls and nothing fails.
  await fixture();
  const errs = errors.length;
  at = await toolPoint('＋ Column');
  before = await place(0, 0);
  await mouseAt(at);
  const cols = (await state()).tables[0].columns.length;
  after = await place(0, cols - 1);
  soft('narrow table: ＋ Column raises no error, nothing scrolls and the new column\'s first cell is active',
    !before.wide && errors.length === errs && after.left === 0 && after.top === 0 && after.page === before.page && after.doc === before.doc
      && await active(0, cols - 1));

  // The cell menu: items, in order; none of it for column names.
  await run(`window.__ctxPrevented = null; if (!window.__ctxProbe) { window.__ctxProbe = true; window.addEventListener('contextmenu', (e) => { window.__ctxPrevented = e.defaultPrevented; }); }`);
  const full = ['Cut', 'Copy', 'Paste', 'Paste transposed', '—', '⇄ Transpose table'];
  const small = new D.DataTable('column');
  small.id = 'sheet-place';
  small.setColumns(['A', 'B', 'C']);
  small.rows = [['1', '2', '3'], ['4', '5', '6'], ['', '', ''], ['', '', ''], ['', '', ''], ['', '', '']];
  await loadTable(small);
  await rightClick(cell(0, 1));
  soft('right-click on a data cell lists Cut, Copy, Paste, Paste transposed, a separator and ⇄ Transpose table, and prevents the browser menu',
    JSON.stringify(await menuLabels()) === JSON.stringify(full) && await run('window.__ctxPrevented') === true);
  await closeMenu();
  await rightClick(cell(0, -1));
  soft('right-click on a Sample ID cell lists the same items', JSON.stringify(await menuLabels()) === JSON.stringify(full));
  await closeMenu();
  const firstName = await run(`Array.from(document.querySelectorAll('thead tr:first-child th')).findIndex((th) => th.querySelector('input.colname')) + 1`);
  await rightClick(`thead tr:first-child th:nth-child(${firstName}) input.colname`);
  const nameMenu = await menuLabels();
  soft('right-click on a column name still opens its own menu', nameMenu[0] === '✎ Rename' && !nameMenu.includes('Copy'));
  await closeMenu();
  await fixture('survival');
  await rightClick(cell(0, 0));
  soft('survival tables: the cell menu ends at Paste transposed', JSON.stringify(await menuLabels()) === JSON.stringify(full.slice(0, 4)));
  await closeMenu();

  // Right-click outside a 2×2 selection moves it; inside keeps it.
  await loadTable(small);
  await click(cell(0, 0));
  await click(cell(1, 1), 1, 8); // CDP modifier bit 8 = Shift.
  await rightClick(cell(0, 0));
  soft('right-click inside a 2×2 selection keeps the selection and the active cell',
    await selected() === '0,0 0,1 1,0 1,1' && await active(1, 1));
  await closeMenu();
  await rightClick(cell(3, 2));
  soft('right-click outside the selection makes that cell the active cell and the selection, then opens the cell menu',
    await selected() === '3,2' && await active(3, 2) && (await menuLabels())[0] === 'Cut');
  await closeMenu();

  // Copy, Paste, Cut, Paste transposed and Transpose table through the menu (stubbed clipboard).
  await stubClipboard('ok');
  await click(cell(0, 0));
  await click(cell(1, 1), 1, 8);
  await rightClick(cell(1, 0));
  const copied = await menuClick('Copy') && await waitFor(`window.__clip === '1\\t2\\n4\\t5'`);
  await rightClick(cell(3, 1));
  const pasted = await menuClick('Paste') && await waitFor(`(() => { const t = JSON.parse(window.StatLab.getStateJSON()).tables[0]; return t.rows[4][2] === '5'; })()`);
  let r = await rows();
  soft('Copy then Paste at another cell reproduces the block and returns the keyboard to the sheet',
    copied && pasted && r[3][1] === '1' && r[3][2] === '2' && r[4][1] === '4' && r[4][2] === '5' && r[0][0] === '1' && await sheetFocused());
  await click(cell(0, 0));
  await click(cell(1, 1), 1, 8);
  await rightClick(cell(0, 1));
  await stubClipboard('ok', 'unchanged');
  const cut = await menuClick('Cut') && await waitFor(`(() => { const t = JSON.parse(window.StatLab.getStateJSON()).tables[0]; return t.rows[0][0] === ''; })()`);
  r = await rows();
  soft('Cut copies the block and empties the source cells',
    cut && await clip() === '1\t2\n4\t5' && r[0][0] === '' && r[0][1] === '' && r[1][0] === '' && r[1][1] === '' && r[0][2] === '3' && await sheetFocused());
  await stubClipboard('ok', '7\t8\t9\n10\t11\t12');
  await rightClick(cell(2, 0));
  const tp = await menuClick('Paste transposed') && await waitFor(`(() => { const t = JSON.parse(window.StatLab.getStateJSON()).tables[0]; return t.rows[4][1] === '12'; })()`);
  r = await rows();
  soft('Paste transposed of a 2×3 block fills 3×2 at the clicked cell',
    tp && JSON.stringify([r[2].slice(0, 2), r[3].slice(0, 2), r[4].slice(0, 2)]) === JSON.stringify([['7', '10'], ['8', '11'], ['9', '12']]) && await sheetFocused());
  const expect = Object.assign(new D.DataTable('column'), JSON.parse(JSON.stringify((await state()).tables[0])));
  expect.transpose();
  await clearToast();
  await rightClick(cell(0, 0));
  const tt = await menuClick('⇄ Transpose table');
  const now = (await state()).tables[0];
  soft('⇄ Transpose table swaps the table as the button does and shows its toast',
    tt && JSON.stringify(now.rows) === JSON.stringify(expect.rows) && JSON.stringify(now.columns.map((c) => c.name)) === JSON.stringify(expect.columns.map((c) => c.name))
      && await toastIs('Transposed rows ↔ columns') && await sheetFocused());

  // A refused clipboard: a toast says what to do instead, and the table is unchanged.
  await loadTable(small);
  await stubClipboard('reject');
  const kept = JSON.stringify(await rows());
  for (const [label, text] of [['Copy', 'Clipboard blocked. Use Ctrl+C.'], ['Cut', 'Clipboard blocked. Use Ctrl+X.'],
    ['Paste', 'Clipboard blocked. Use Ctrl+V.'], ['Paste transposed', 'Clipboard blocked — use Ctrl+V, then ⇄ Transpose']]) {
    await clearToast();
    await rightClick(cell(0, 0));
    const ok = await menuClick(label) && await toastIs(text);
    soft('clipboard refused: ' + label + ' says "' + text + '" and changes nothing', ok && JSON.stringify(await rows()) === kept);
  }
  await closeMenu();
  if (softFails.length) throw new Error(softFails.length + ' sheet-place / cell-menu checks failed: ' + softFails.join('; '));
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 1320, height: 860,
    webPreferences: { contextIsolation: true, spellcheck: false, backgroundThrottling: false } });
  const errors = [];
  win.webContents.on('console-message', (details) => {
    if (details.level === 'error') errors.push(details.message);
  });
  await win.loadFile(path.join(root, 'index.html'));
  win.webContents.debugger.attach('1.3');

  const cases = [
    { type: 'column', c: 0, old: '9876', text: '1234' },
    { type: 'column', c: 0, old: '', text: '5678' },
    { type: 'column', c: 0, old: '0', text: '0.04' },
    { type: 'column', c: 1, old: '9876', text: '-12.34' },
    { type: 'xy', c: 1, old: '9876', text: '1.25e-3' },
    { type: 'grouped', c: 3, old: '9876', text: '1234' },
    { type: 'survival', c: 0, old: '9876', text: '12.5' },
    { type: 'survival', c: 2, old: 'Old group', text: 'Control' },
  ];
  for (const test of cases) {
    const before = await fixture(test.type, test.old, test.c);
    await click(cell(0, test.c));
    let prefix = '';
    for (const ch of test.text) {
      await typeText(ch);
      prefix += ch;
      assert.deepStrictEqual(await editor(), {
        value: prefix, start: prefix.length, end: prefix.length, focused: true,
      }, `native ${test.type} replacement ${JSON.stringify(test.text)} after ${JSON.stringify(prefix)}`);
    }
    assert.strictEqual(await value(test.c), test.old, 'draft does not mutate the model before commit');
    await key('Enter', 13);
    const expected = before.rows.map((row) => row.slice());
    expected[0][test.c] = test.text;
    assert.deepStrictEqual((await state()).tables[0].rows, expected, 'only the edited cell changes');
    assert.strictEqual(await run(`document.querySelector(${JSON.stringify(cell(0, test.c))}).textContent`), test.text);
    check(test.type + ' preserves ' + JSON.stringify(test.text) + ' replacing ' + JSON.stringify(test.old),
      await active(1, test.c));
  }

  for (const mode of ['F2', 'double-click']) {
    await fixture();
    await click(cell(0, 0), mode === 'double-click' ? 2 : 1);
    if (mode === 'F2') await key('F2', 113);
    assert.deepStrictEqual(await editor(), { value: '9876', start: 0, end: 4, focused: true },
      mode + ' still selects the complete existing value');
    await typeText('4321');
    await key('Enter', 13);
    check(mode + ' keeps select-all replacement', await value() === '4321');
  }

  await fixture();
  await click(cell(0, 0));
  await typeText('1234');
  await key('Escape', 27);
  check('Escape discards the draft and restores the original value',
    await value() === '9876' && await run(`!document.querySelector('input.celledit') &&
      document.querySelector('td.dcell[data-r="0"][data-c="0"]').textContent === '9876'`));

  await fixture();
  await click(cell(0, 0));
  await typeText('1234');
  await key('Tab', 9);
  check('Tab commits in order and selects the next column', await value() === '1234' && await active(0, 1));
  await typeText('5678');
  await key('Tab', 9, 8); // CDP modifier bit 8 = Shift.
  check('Shift+Tab commits and selects the previous column',
    await value(1) === '5678' && await value() === '1234' && await active(0, 0));

  await fixture();
  await click(cell(0, 0));
  await typeText('1234');
  await click('.notes-area');
  check('blur commits the exact replacement',
    await value() === '1234' && await run(`!document.querySelector('input.celledit')`));

  // Copy a column selection, then paste it into another table whose cell editor is open.
  for (const [destType, c] of [['column', 1], ['grouped', 3]]) {
    const empty = await copyPasteFixture(destType);
    await click(cell(0, 0));
    await click(cell(2, 0), 1, 8); // Shift-click extends the selection.
    const copied = await copySelection();
    assert.strictEqual(copied, '1.5\n-2.25e-3\n0', 'copying a column selection yields one line per row');
    await run(`document.querySelector('.nav-item[data-view="data"][data-id="copy-dest"]').click()`);
    await click(cell(0, c), 2);
    assert.ok(await editor(), 'double-click opens the destination cell editor');
    check(destType + ' editor paste keeps the copied rows in separate cells', await pasteIntoEditor(copied)
      && JSON.stringify((await destRows()).map((row) => row[c])) === JSON.stringify(['1.5', '-2.25e-3', '0', ''])
      && JSON.stringify((await destRows()).map((row) => row.filter((_, j) => j !== c)))
        === JSON.stringify(empty.map((row) => row.filter((_, j) => j !== c))));
    check(destType + ' editor paste closes the editor and selects the pasted range',
      await run(`!document.querySelector('input.celledit')`) && await selected() === `0,${c} 1,${c} 2,${c}` && await active(0, c));
  }

  const empty = await copyPasteFixture('column');
  await run(`document.querySelector('.nav-item[data-view="data"][data-id="copy-dest"]').click()`);
  await click(cell(1, 0));
  await typeText('99');
  check('multi-column editor paste replaces the typed draft across rows and columns',
    await pasteIntoEditor('4\t5\r\n6\t7\r\n') && JSON.stringify(await destRows())
      === JSON.stringify([empty[0], ['4', '5'], ['6', '7'], empty[3]]));

  await click(cell(3, 0));
  await typeText('1');
  check('a single copied value still pastes natively into the open editor',
    !(await pasteIntoEditor('42\n')) && (await editor()).value === '1' && (await destRows())[3][0] === '');
  await key('Escape', 27);

  // Column names: an open cell draft must not steal the keyboard from the header input.
  let firstNameCell = 0; // 1-based position of the first header cell holding a name input
  const header = (i) => `thead tr:first-child th:nth-child(${firstNameCell + i}) input.colname`;
  const names = async () => { const t = (await state()).tables[0]; return t.type === 'grouped' ? t.groupNames : t.columns.map((c) => c.name); };
  const headerState = (i) => run(`(() => {
    const input = document.querySelector(${JSON.stringify(header(i))});
    return { value: input.value, start: input.selectionStart, end: input.selectionEnd, focused: document.activeElement === input };
  })()`);
  for (const type of ['column', 'grouped']) {
    await fixture(type, '');
    firstNameCell = await run(`Array.from(document.querySelectorAll('thead tr:first-child th')).findIndex((th) => th.querySelector('input.colname')) + 1`);
    const original = (await names())[1];
    await click(cell(0, 0));
    await typeText('5');
    await click(header(1));
    check(type + ': clicking a column name while a cell draft is open commits the draft and keeps the name focused',
      await value() === '5' && (await headerState(1)).focused && !(await editor()));
    await typeText('Treated');
    const renamed = (await names())[1];
    check(type + ': typing after that click renames the column, not the cell',
      renamed !== original && renamed.includes('Treated') && await value() === '5' && !(await editor()));
    await key('Enter', 13);
    check(type + ': Enter finishes the rename and returns the keyboard to the grid',
      (await names())[1] === renamed && await run(`document.activeElement === document.querySelector('.sheet-wrap')`) && await value() === '5');

    await click(header(1), 2);
    const picked = await headerState(1);
    check(type + ': double-clicking an already renamed column selects its whole name',
      picked.focused && picked.start === 0 && picked.end === renamed.length);
    await typeText('Drug B');
    await key('Enter', 13);
    check(type + ': a renamed column can be renamed again by double-click', (await names())[1] === 'Drug B');

    await click(header(1), 2);
    await typeText('Oops');
    await key('Escape', 27);
    check(type + ': Escape restores the previous column name',
      (await names())[1] === 'Drug B' && (await headerState(1)).value === 'Drug B' && !(await headerState(1)).focused);

    await click(cell(1, 0));
    await typeText('7');
    const at = await run(`(() => { const r = document.querySelector(${escapeForJsSource(JSON.stringify(header(0)))}).getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
    for (const phase of ['mousePressed', 'mouseReleased']) {
      await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: phase, button: 'right', clickCount: 1, ...at });
    }
    await click('#ctx-menu .ctx-item');
    await typeText('Control');
    await key('Enter', 13);
    check(type + ': right-click Rename with a cell draft open renames the column and keeps the draft',
      (await names())[0] === 'Control' && (await state()).tables[0].rows[1][0] === '7' && await value() === '5');
  }

  await sheetPlaceChecks(errors);

  await fixture();
  await click(cell(0, 0));
  await typeText('123');
  await key('Backspace', 8);
  await typeText('45');
  await key('Enter', 13);
  check('Backspace edits the draft without clearing the grid selection', await value() === '1245');

  await run(`new Promise((resolve, reject) => {
    const expected = window.StatLab.getStateJSON(), deadline = Date.now() + 3000;
    function poll() {
      const saved = localStorage.getItem('statlab_state');
      if (saved && JSON.stringify(JSON.parse(saved)) === JSON.stringify(JSON.parse(expected))) return resolve();
      if (Date.now() > deadline) return reject(new Error('Corrected cell was not autosaved'));
      setTimeout(poll, 25);
    }
    poll();
  })`);
  const expected = await state();
  await win.loadFile(path.join(root, 'index.html'));
  assert.strictEqual(await run(`!document.querySelector('#modal-restore').hidden`), true,
    'reload offers the isolated autosave');
  await click('#restore-yes');
  check('autosave and reload preserve the exact corrected value',
    JSON.stringify(await state()) === JSON.stringify(expected) && await value() === '1245');
  check('renderer reports no console errors', errors.length === 0);
  console.log(`\n${pass} sheet-edit checks passed`);
}).then(() => finish(0)).catch((err) => { console.error(err); finish(1); });
function finish(code) {
  if (win && !win.isDestroyed()) win.destroy();
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}
