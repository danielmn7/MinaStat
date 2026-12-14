// ⤓ CSV in the real renderer: the buttons on a data table (after ◧ Graph) and on a result sheet
// (after ⧉ Copy), their instant tips, the rows they join, the CSV text a real click downloads,
// the exact P value behind a printed bound, every analysis kind of every table type, and the
// data CSV of each table type read back by the app's own Import dialog. Isolated profile,
// hidden window. CSV_UI_SOFT=1 prints FAIL <name> and carries on (for the old-bytes proof).
require('./support/headless'); // keep Electron test windows off the screen
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const T = require('../js/stats-tests.js');
const root = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-csv-export-ui-'));
app.setPath('userData', temp);
app.setPath('sessionData', temp);
let win, pass = 0;
const fails = [];
const SOFT = !!process.env.CSV_UI_SOFT;
const run = (code) => win.webContents.executeJavaScript(code, true);
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const J = JSON.stringify;
function ok(name, condition) {
  if (!condition && SOFT) { console.log('FAIL', name); fails.push(name); return; }
  assert.ok(condition, name); console.log('PASS', name); pass++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(code, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await run(code)) return true; await sleep(40); }
  return false;
}
const frames = () => run('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
// A real click (CDP mouse) on the element; { error } when it is missing, hidden or disabled.
async function click(selector) {
  const point = await run(`(() => {
    const e = document.querySelector(${J(selector)});
    if (!e) return { error: 'missing ' + ${J(selector)} };
    e.scrollIntoView({ block: 'center', inline: 'nearest' });
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) return { error: 'hidden ' + ${J(selector)} };
    const x = Math.round(r.x + r.width / 2), y = Math.round(r.y + r.height / 2);
    const hit = document.elementFromPoint(x, y);
    if (!hit || !(hit === e || e.contains(hit))) return { error: 'covered ' + ${J(selector)} };
    return { x, y };
  })()`);
  if (point.error) return point;
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
  return point;
}
async function size(w, h) {
  win.setContentSize(w, h);
  await until(`innerWidth === ${w} && innerHeight === ${h}`, 4000);
  await frames();
}
// Downloads are caught at the anchor the page clicks, keeping the real Blob and file name.
const hookDownloads = () => run(`(() => {
  window.__csv = []; window.__blobs = new Map();
  if (!window.__realClick) window.__realClick = HTMLAnchorElement.prototype.click;
  if (!window.__realURL) window.__realURL = URL.createObjectURL;
  // The Blob the page hands to URL.createObjectURL, with the type it was given.
  URL.createObjectURL = function (b) { const url = window.__realURL.call(URL, b); window.__blobs.set(url, b); return url; };
  HTMLAnchorElement.prototype.click = function () {
    if (!this.download) return window.__realClick.call(this);
    const item = { name: this.download }; window.__csv.push(item);
    const blob = window.__blobs.get(this.href);
    item.ready = (blob ? Promise.resolve(blob) : fetch(this.href).then((r) => r.blob())).then(async (b) => {
      item.type = b.type; item.text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await b.arrayBuffer());
    });
  };
  return true;
})()`);
const downloads = () => run(`Promise.all(window.__csv.map((d) => d.ready)).then(() => window.__csv.map((d) => ({ name: d.name, type: d.type, text: d.text })))`);
async function clickCsv(selector) {
  const before = (await downloads()).length;
  const clicked = await click(selector);
  if (clicked.error) return { error: clicked.error };
  await until(`window.__csv.length > ${before}`, 4000);
  const list = await downloads();
  return list.length > before ? list[list.length - 1] : { error: 'no download' };
}
// RFC 4180 reader for the checks (keeps the BOM off, splits on CRLF outside quotes).
function parseCsv(s) {
  s = String(s || '');
  if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\r' && s[i + 1] === '\n') { row.push(f); rows.push(row); row = []; f = ''; i++; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}
const blocksOf = (rows) => rows.reduce((acc, r) => { if (r.length === 1 && r[0] === '') acc.push([]); else acc[acc.length - 1].push(r); return acc; }, [[]]);
const safeFileName = (name) => String(name || 'figure').replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '') || 'figure';
const showData = async (id) => { await click(`.nav-item[data-view="data"][data-id="${id}"]`); return until(`(() => { const a = window.StatLabApp.active; return a && a.view === 'data' && a.id === ${J(id)}; })()`); };
const rowLabels = () => run(`Array.from(document.querySelectorAll('#content > .view-head .view-actions button')).map((b) => b.textContent)`);
// The header row's geometry: every button's box, and whether the row is one line inside the head.
const rowGeometry = () => run(`(() => {
  const head = document.querySelector('#content > .view-head'), row = head && head.querySelector('.view-actions');
  if (!row) return { missing: true };
  const bs = Array.from(row.querySelectorAll('button')).map((b) => { const r = b.getBoundingClientRect(); return { label: b.textContent, left: r.left, top: r.top, right: r.right, width: r.width, height: r.height }; });
  const hr = head.getBoundingClientRect();
  return { bs, oneLine: bs.every((b) => Math.abs(b.top - bs[0].top) <= 1), inside: bs.every((b) => b.right <= hr.right + 0.5 && b.left >= hr.left - 0.5) };
})()`);
const titled = () => run(`Array.from(document.querySelectorAll('#content > .view-head .view-actions [title]')).map((b) => b.textContent)`);
// Whether the button's first character is drawn by a font: drawn on a canvas with the button's
// computed font, it must differ from characters no font has (U+10FFFF, U+E000), which draw as the
// missing-glyph box or nothing.
const glyphDraws = (sel) => run(`(() => {
  const b = document.querySelector(${J(sel)}); if (!b) return { missing: true };
  const font = getComputedStyle(b).font, ch = Array.from(b.textContent.trim())[0];
  const ink = (c) => { const k = document.createElement('canvas'); k.width = 80; k.height = 40; const x = k.getContext('2d');
    x.font = font; x.textBaseline = 'middle'; x.fillText(c, 4, 20); return Array.from(x.getImageData(0, 0, 80, 40).data).join(); };
  const own = ink(ch);
  return { ch, draws: own !== ink('\\u{10FFFF}') && own !== ink('\\uE000') && /[1-9]/.test(own) };
})()`);
const tipOf = (sel) => run(`(() => { const b = document.querySelector(${J(sel)}); return b ? { tip: b.dataset.uiTip, title: b.getAttribute('title'), disabled: b.disabled } : null; })()`);

// --- fixtures ---
const GROUP = 'A, "treated"';
const column = {
  id: 'tbl_col', name: 'Assay A, "treated" IFN-γ', type: 'column', notes: '', sampleIds: [],
  columns: [{ name: GROUP, role: 'group' }, { name: 'Šídák ctrl', role: 'group' }, { name: 'IFN-γ', role: 'group' }],
  rows: [['1.0', '5.0', '10'], ['1.2', '5.2', '10.2'], ['0.9', '4.9', '9.9'], ['1.1', '5.1', '10.1'], ['1.05', '5.05', '10.05'],
    ['0.95', '4.95', '9.95'], ['1.15', '5.15', '10.15'], ['0.30000000000000004', '5.0', '14'], ['', '', ''], ['', '', '']],
};
const ids = { id: 'tbl_ids', name: 'With sample IDs', type: 'column', notes: '', sampleIds: ['m1', 'm2, left', ''],
  columns: [{ name: 'Before', role: 'group' }, { name: 'After', role: 'group' }], rows: [['1', '2'], ['3', ''], ['5', '6'], ['', '']] };
const one = { id: 'tbl_one', name: 'One group', type: 'column', notes: '', sampleIds: [],
  columns: [{ name: 'Δ change', role: 'group' }], rows: [['0.4'], ['0.7'], ['-0.1'], ['0.9'], ['0.5'], ['0.6']] };
const same = { id: 'tbl_same', name: 'Identical groups', type: 'column', notes: '', sampleIds: [],
  columns: [{ name: 'A', role: 'group' }, { name: 'B', role: 'group' }], rows: [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']] };
const xy = { id: 'tbl_xy', name: 'Dose, response', type: 'xy', notes: '', sampleIds: [],
  columns: [{ name: 'Dose (mg)', role: 'x' }, { name: 'IFN-γ', role: 'y' }, { name: 'η² "fit"', role: 'y' }],
  rows: [['0', '2.1', '1'], ['1', '3.9', ''], ['2', '6.2', '3'], ['3', '7.8', '4.5'], ['4', '10.1', '5'], ['5', '12.25', '7']] };
const surv = { id: 'tbl_surv', name: 'Survival', type: 'survival', notes: '', sampleIds: [],
  columns: [{ name: 'Time (weeks)', role: 'time' }, { name: 'Status', role: 'event' }, { name: 'Group', role: 'group' }],
  rows: [['6', '1', GROUP], ['7', '0', GROUP], ['10', '1', GROUP], ['13', '1', GROUP], ['16', '0', GROUP],
    ['1', '1', 'Placebo'], ['2', '1', 'Placebo'], ['3', '1', 'Placebo'], ['5', '1', 'Placebo'], ['8', '0', 'Placebo']] };
const grouped = { id: 'tbl_grp', name: 'Grouped', type: 'grouped', notes: '', sampleIds: [],
  groupNames: ['WT, "ko"', 'RAGKO'], nsub: 3, rowTitles: ['Pre', 'Post', 'Row 3'],
  rows: [['4.6', '4.4', '4.7', '4.4', '4.6', ''], ['4.1', '4.3', '4.0', '5.7', '5.9', '5.6'], ['', '', '', '', '', '']] };
const TABLES = [column, ids, one, same, xy, surv, grouped];
// A result that cannot be recomputed shows only a note: a sheet with no table.
const broken = { id: 'res_broken', name: 'Broken result', tableId: 'tbl_same', kind: 'descriptive', spec: { kind: 'no-such-kind' } };

async function load(project) {
  const loaded = await run(`window.StatLab.loadStateJSON(${J(J(project))})`);
  await frames();
  return loaded;
}
async function freshProject(withBroken) {
  const base = await state();
  return Object.assign({}, base, { tables: JSON.parse(J(TABLES)), results: withBroken ? [broken] : [], graphs: [], figures: undefined, assets: undefined,
    active: { view: 'data', id: column.id }, navigator: { collapsed: [] } });
}
// Runs one analysis kind on the open table through the real Analyze dialog; the new result's id.
async function runKind(tableId, kind) {
  // An analysis the table already has is reopened by Run, which also ends on its result.
  await showData(tableId);
  if ((await click('#content > .view-head .view-actions .btn-accent')).error) return { error: 'no Analyze button' };
  if (!(await until(`!document.querySelector('#modal-analyze').hidden && !!document.querySelector('.test-opt[data-kind="${kind}"]')`))) return { error: 'dialog' };
  await click(`.test-opt[data-kind="${kind}"]`);
  await click('#analyze-go');
  if (!(await until(`window.StatLabApp.active.view === 'result' && !!document.querySelector('#content > .view-head')`, 20000))) return { error: 'no result' };
  await frames();
  return { id: await run('window.StatLabApp.active.id') };
}
// What the page holds for a result: sheet text, tables (not in controls) and bound cells.
const sheetFacts = (id) => run(`(() => {
  const r = window.StatLabApp.results.find((x) => x.id === ${J(id)}); if (!r) return null;
  const tables = Array.from(r.html.querySelectorAll('table')).filter((t) => !t.closest('.outlier-actions'));
  return { name: r.name, text: r.html.textContent.replace(/\\s+/g, ' '), tables: tables.length,
    rows: tables.map((t) => t.rows.length - (t.tHead ? t.tHead.rows.length : 0)),
    bounds: Array.from(r.html.querySelectorAll('td, th')).filter((c) => /[<>] 0\\.(0001|9999)/.test(c.textContent)).length,
    exact: Array.from(r.html.querySelectorAll('[data-exact]')).map((s) => ({ text: s.textContent, exact: s.dataset.exact })) };
})()`);

app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { contextIsolation: true, spellcheck: false, backgroundThrottling: false } });
  const errors = [];
  win.webContents.on('console-message', (details) => { if (details.level === 'error') errors.push(details.message); });
  await win.loadFile(path.join(root, 'index.html'));
  win.webContents.debugger.attach('1.3');
  await size(1440, 900);
  ok('fixture: the project loads', await load(await freshProject(true)));
  await hookDownloads();

  // --- the data table header ---
  await showData(column.id);
  const dataRow = await rowLabels();
  ok('data table: ⤓ CSV sits directly after ◧ Graph, the other buttons keep their order and labels',
    J(dataRow) === J(['∑ Analyze', '◧ Graph', '⤓ CSV', '🗑 Delete']));
  ok('data table: the ⤓ CSV button’s arrow is drawn by a font, not the missing-glyph box', (await glyphDraws('#table-csv')).draws === true);
  const tableTip = await tipOf('#table-csv');
  ok('data table: ⤓ CSV has the instant tip and no title', !!tableTip && tableTip.tip === "Export CSV: save this table’s values as a .csv file for Excel or R." && tableTip.title === null);
  ok('data table: ◧ Graph and 🗑 Delete keep their tip texts, now as instant tips (no title in the row)', J(await titled()) === '[]' &&
    await run(`(() => { const b = Array.from(document.querySelectorAll('#content > .view-head .view-actions button'));
      return b[1].dataset.uiTip === 'Open this table’s graph — made the first time, then kept in sync with the data. Use ⧉ Duplicate on a graph for a separate version.' &&
        b[b.length - 1].dataset.uiTip === 'Delete this table and its analyses and graphs' && !b[0].dataset.uiTip; })()`));
  const hover = await run(`(() => { const e = document.querySelector('#table-csv'); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  if (hover) {
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', ...hover }); await frames();
  }
  ok('data table: hovering ⤓ CSV shows its tip in the app tooltip', !!hover && await run(`(() => { const t = document.querySelector('#ui-tooltip'); return !!t && !t.hidden && t.textContent === "Export CSV: save this table’s values as a .csv file for Excel or R."; })()`));
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
  for (const [w, h] of [[1440, 900], [900, 700]]) {
    await size(w, h);
    const g = await rowGeometry();
    ok(`data table at ${w} px: the header row is one line inside the header, and ⤓ CSV is as tall as ◧ Graph`, !g.missing && g.oneLine && g.inside && g.bs.length === 4 &&
      Math.abs(g.bs[2].height - g.bs[1].height) <= 0.5 && g.bs[0].right <= g.bs[1].left && g.bs[1].right <= g.bs[2].left && g.bs[2].right <= g.bs[3].left);
  }
  await size(1440, 900);

  // --- the data CSV ---
  await run('window.__csv.length = 0');
  const dataCsv = await clickCsv('#table-csv');
  ok('data table: the click downloads <table name>.csv as text/csv', dataCsv.name === safeFileName(column.name) + '.csv' && dataCsv.type === 'text/csv;charset=utf-8');
  const expectedData = '\uFEFF' + ['"A, ""treated""",Šídák ctrl,IFN-γ', '1.0,5.0,10', '1.2,5.2,10.2', '0.9,4.9,9.9', '1.1,5.1,10.1', '1.05,5.05,10.05',
    '0.95,4.95,9.95', '1.15,5.15,10.15', '0.30000000000000004,5.0,14'].join('\r\n') + '\r\n';
  ok('data table: the CSV holds the names and the values exactly as stored, BOM first, CRLF, no trailing blank rows', dataCsv.text === expectedData);
  ok('data table: the toast says the CSV was downloaded', await run(`document.querySelector('#toast').textContent === 'CSV downloaded' && !document.querySelector('#toast').hidden`));
  ok('data table: nothing is saved in the project by the export', !J(await state()).includes('csv'));

  // --- the data CSV of every table type read back through the real Import dialog ---
  const trimRows = (rows) => { const r = rows.map((x) => x.map((v) => (v == null ? '' : String(v)))); while (r.length && r[r.length - 1].every((v) => v.trim() === '')) r.pop(); return r; };
  const importBack = async (text, type, reps) => {
    const n = await run('window.StatLabApp.tables.length');
    await click('#app-data-trigger');
    await until(`document.querySelector('#btn-import').getBoundingClientRect().width > 0`, 3000);
    if ((await click('#btn-import')).error) return null;
    await until(`!document.querySelector('#modal-import').hidden`);
    await click(`#import-type .seg-btn[data-type="${type}"]`);
    await run(`(() => { document.querySelector('#import-text').value = ${J(text)}; document.querySelector('#import-header').checked = true;
      document.querySelector('#import-reps').value = ${J(String(reps || 3))}; return true; })()`);
    await click('#import-go');
    if (!(await until(`window.StatLabApp.tables.length > ${n}`))) return null;
    const s = await state(); return s.tables[s.tables.length - 1];
  };
  for (const t of [column, xy, surv, grouped]) {
    await showData(t.id);
    const csv = await clickCsv('#table-csv');
    const back = csv.text ? await importBack(csv.text, t.type, t.nsub) : null;
    const same = !!back && back.type === t.type && (t.type === 'grouped'
      ? J(back.groupNames) === J(t.groupNames) && back.nsub === t.nsub && J(trimRows(back.rows)) === J(trimRows(t.rows)) &&
        J(back.rowTitles.slice(0, trimRows(t.rows).length)) === J(t.rowTitles.slice(0, trimRows(t.rows).length))
      : J(back.columns.map((c) => [c.name, c.role])) === J(t.columns.map((c) => [c.name, c.role])) && J(trimRows(back.rows)) === J(trimRows(t.rows)));
    ok(`${t.type} table: its CSV imported with Import gives back the same names and values`, same);
  }
  // Import has no Sample ID field: it reads the Sample ID column back as a first data column.
  await showData(ids.id);
  const idCsv = await clickCsv('#table-csv');
  ok('column table with sample IDs: the CSV starts with a Sample ID column (quoted where needed)', idCsv.text === '\uFEFFSample ID,Before,After\r\nm1,1,2\r\n"m2, left",3,\r\n,5,6\r\n');
  const idBack = idCsv.text ? await importBack(idCsv.text, 'column') : null;
  ok('column table with sample IDs: Import reads the IDs back as a first column named Sample ID, values unchanged', !!idBack &&
    J(idBack.columns.map((c) => c.name)) === J(['Sample ID', 'Before', 'After']) && J(trimRows(idBack.rows)) === J([['m1', '1', '2'], ['m2, left', '3', ''], ['', '5', '6']]));

  // --- the result sheet header and its CSV ---
  const anova = await runKind(column.id, 'anova');
  ok('fixture: one-way ANOVA runs on the column table', !!anova.id);
  const resultRow = await rowLabels();
  ok('result sheet: ⤓ CSV sits directly after ⧉ Copy, the other buttons keep their order and labels', J(resultRow) === J(['◧ View graph', '⧉ Copy', '⤓ CSV', '🗑 Delete']));
  ok('result sheet: the ⤓ CSV button’s arrow is drawn by a font, not the missing-glyph box', (await glyphDraws('#result-csv')).draws === true);
  const resultTip = await tipOf('#result-csv');
  ok('result sheet: ⤓ CSV has the instant tip and no title, and is enabled', !!resultTip && resultTip.tip === 'Export CSV: save every table of this result as a .csv file for Excel or R.' && resultTip.title === null && !resultTip.disabled);
  ok('result sheet: no button of the row keeps a title tooltip', J(await titled()) === '[]');
  for (const [w, h] of [[1440, 900], [900, 700]]) {
    await size(w, h);
    const g = await rowGeometry();
    ok(`result sheet at ${w} px: the header row is one line inside the header, and ⤓ CSV is as tall as ⧉ Copy`, !g.missing && g.oneLine && g.inside && g.bs.length === 4 &&
      Math.abs(g.bs[2].height - g.bs[1].height) <= 0.5 && g.bs[1].right <= g.bs[2].left && g.bs[2].right <= g.bs[3].left);
  }
  await size(1440, 900);
  const facts = await sheetFacts(anova.id);
  const groups = column.columns.map((c, i) => ({ name: c.name, values: column.rows.map((r) => r[i]).filter((v) => v !== '').map(Number) }));
  const p = T.oneWayANOVA(groups).p;
  ok('fixture: the ANOVA P is below 0.0001 and the sheet prints it as < 0.0001', p < 0.0001 && /Between groups.*< 0\.0001/.test(facts.text));
  const anovaCsv = await clickCsv('#result-csv');
  ok('result sheet: the click downloads <result name>.csv as text/csv', anovaCsv.name === safeFileName(facts.name) + '.csv' && anovaCsv.type === 'text/csv;charset=utf-8');
  const ablocks = blocksOf(parseCsv(anovaCsv.text));
  const anovaBlock = ablocks.find((b) => b[0] && b[0][0] === 'One-way ANOVA');
  ok('result sheet: the ANOVA table is a block titled by its card, with its header row', !!anovaBlock && J(anovaBlock[1]) === J(['Source', 'SS', 'df', 'MS', 'F', 'P']));
  const between = anovaBlock && anovaBlock.find((r) => r[0] === 'Between groups');
  ok('result sheet: the CSV holds the exact P (String(p)) where the sheet prints < 0.0001', !!between && between[5] === String(p));
  ok('result sheet: the P value row of the key/value table holds the same exact P', ablocks.some((b) => b.some((r) => r[0] === 'P value' && r[1] === String(p))));
  ok('result sheet: a key/value table gets the header Statistic,Value', ablocks.some((b) => b[1] && J(b[1]) === J(['Statistic', 'Value']) && b.some((r) => r[0] === 'R² (η²)')));
  ok('result sheet: a section label titles the table below it', ablocks.some((b) => b[0] && b[0][0] === 'Welch and Brown–Forsythe ANOVA (do not assume equal variances)' && b.some((r) => r[0] === 'Welch P')));
  ok('result sheet: one block per table of the sheet, each with at least its table\'s rows', ablocks.length === facts.tables &&
    ablocks.every((b, i) => b.length >= facts.rows[i]));
  // M5: the “Analysis choices” block and the report sentences add nothing to the CSV: the same sheet
  // with them taken out downloads the same bytes.
  const m5Parts = await run(`(() => { const r = window.StatLabApp.results.find((x) => x.id === ${J(anova.id)});
    return { block: !!r.html.querySelector('details.analysis-choices'), notes: r.html.querySelectorAll('.report-note').length }; })()`);
  await run(`(() => { const r = window.StatLabApp.results.find((x) => x.id === ${J(anova.id)});
    r.html.querySelectorAll('details.analysis-choices, .report-text-added, .report-notes').forEach((n) => n.remove()); })()`);
  const bareCsv = await clickCsv('#result-csv');
  ok('M5: the result sheet’s CSV is byte-identical with and without “Analysis choices” and the report sentences', m5Parts.block === true && !!bareCsv.text && bareCsv.text === anovaCsv.text);
  ok('result sheet: the group named A, "treated" survives in the CSV', ablocks.some((b) => b.some((r) => r.some((f) => f.includes(GROUP)))));
  ok('result sheet: every other field is the text shown (Šídák and η² intact, no stray bounds)', /Šídák ctrl/.test(anovaCsv.text) && /η²/.test(anovaCsv.text) && !/< 0\.0001/.test(anovaCsv.text));
  ok('result sheet: the bound cells carry the exact value and still show the bound', facts.exact.length > 0 && facts.exact.every((e) => /^(p )?[<>] 0\.(0001|9999)$/.test(e.text) && /^(p = )?\d/.test(e.exact)));

  // P > 0.9999: two identical columns give t = 0, P = 1.
  const t1 = await runKind(same.id, 'unpaired-t');
  const sameCsv = t1.id ? await clickCsv('#result-csv') : {};
  const sameFacts = t1.id ? await sheetFacts(t1.id) : { text: '' };
  ok('result sheet: where the sheet prints > 0.9999 the CSV holds the exact P (1)', /> 0\.9999/.test(sameFacts.text) &&
    blocksOf(parseCsv(sameCsv.text)).some((b) => b.some((r) => /^P value \(means/.test(r[0]) && r[1] === '1')));

  // --- controls are not results ---
  const grubbs = await runKind(column.id, 'grubbs');
  const gf = grubbs.id ? await sheetFacts(grubbs.id) : { text: '' };
  ok('fixture: Grubbs finds the outlier and the sheet shows its Remove outlier control', /Remove outlier/.test(await run(`document.querySelector('#content').textContent`)));
  // A control area that holds text and a table of its own must still be left out, as ⧉ Copy does.
  await run(`(() => { const a = document.querySelector('#content .outlier-actions'); if (!a) return false;
    a.append(Object.assign(document.createElement('span'), { textContent: 'Control text' }));
    const t = document.createElement('table'); t.className = 'stats'; t.innerHTML = '<tr><th>Control table</th><td>x</td></tr>'; a.append(t);
    const s = document.createElement('div'); s.className = 'section-label'; s.textContent = 'Control heading'; a.append(s); return true; })()`);
  const gCsv = await clickCsv('#result-csv');
  ok('result sheet: the Remove outlier controls are not in the CSV (no button text, no control table or heading)', !!gCsv.text && !/Remove|Control text|Control table|Control heading/.test(gCsv.text) &&
    blocksOf(parseCsv(gCsv.text)).length === gf.tables);

  // --- a result with no table ---
  const brokenOpen = await click(`.nav-item[data-view="result"][data-id="${broken.id}"]`);
  await until(`window.StatLabApp.active && window.StatLabApp.active.id === ${J(broken.id)}`);
  const noTable = await tipOf('#result-csv');
  ok('result with no table: ⤓ CSV is disabled with the tip saying so', !brokenOpen.error && !!noTable && noTable.disabled === true && noTable.tip === 'Export CSV: this result has no table.' && noTable.title === null);

  // --- every analysis kind offered for each table type ---
  const kindsOf = async (id) => {
    await showData(id); await click('#content > .view-head .view-actions .btn-accent');
    await until(`!document.querySelector('#modal-analyze').hidden`);
    const ks = await run(`Array.from(document.querySelectorAll('.test-opt')).map((c) => c.dataset.kind)`);
    await run(`document.querySelector('#modal-analyze [data-close]').click()`); await frames();
    return ks;
  };
  const tried = [];
  for (const t of [column, one, xy, surv, grouped]) {
    const kinds = await kindsOf(t.id);
    for (const kind of kinds) {
      const done = await runKind(t.id, kind);
      const f = done.id ? await sheetFacts(done.id) : null;
      const csv = done.id ? await clickCsv('#result-csv') : {};
      const rows = parseCsv(csv.text), bl = blocksOf(rows);
      const odd = rows.flat().filter((v) => /undefined|\[object|NaN/.test(v) && !(f && f.text.includes(v)));
      if (csv.text) tried.push(t.type + ':' + kind);
      ok(`${t.type} table, ${kind}: the CSV has one block per table (at least one) and no undefined, [object or NaN the sheet does not show`,
        !!f && f.tables >= 1 && bl.length === f.tables && odd.length === 0 && String(csv.text || '').startsWith('\uFEFF') && !/[^\r]\n/.test(csv.text));
    }
  }
  // Per-pair rank comparisons (project version 24) are an option of two kinds, not a kind: run them too.
  for (const [kind, pairtest, heading] of [['kruskal', 'mannwhitney', 'Mann-Whitney test for each pair (Holm-Šídák)'], ['friedman', 'wilcoxon', 'Wilcoxon matched-pairs test for each pair (Holm-Šídák)']]) {
    await showData(column.id); await click('#content > .view-head .view-actions .btn-accent');
    await until(`!document.querySelector('#modal-analyze').hidden && !!document.querySelector('.test-opt[data-kind="${kind}"]')`);
    await click(`.test-opt[data-kind="${kind}"]`);
    const chosen = await run(`(() => { const s = document.querySelector('#analyze-pairtest'); if (!s || !Array.from(s.options).some((o) => o.value === ${J(pairtest)})) return false;
      s.value = ${J(pairtest)}; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await click('#analyze-go');
    await until(`window.StatLabApp.active.view === 'result' && !!document.querySelector('#content > .view-head')`, 20000); await frames();
    const id = await run('window.StatLabApp.active.id');
    const f = await sheetFacts(id);
    const csv = f ? await clickCsv('#result-csv') : {};
    const rows = parseCsv(csv.text), bl = blocksOf(rows);
    const block = bl.find((b) => b[0] && b[0][0] === heading);
    const odd = rows.flat().filter((v) => /undefined|\[object|NaN/.test(v) && !(f && f.text.includes(v)));
    ok(`column table, ${kind} with a ${pairtest} test for each pair: the per-pair table is one CSV block under its heading, one line per pair, no undefined, [object or NaN`,
      chosen && !!f && f.tables >= 1 && bl.length === f.tables && !!block && block.length === 5 && block[1][0] === 'Comparison' && block[1].includes('P from') && odd.length === 0);
  }

  // Two-way ANOVA on a 2×2 with two or more values per cell: the Difference in change table (S3) is
  // one CSV block under its heading, its P cells carrying the exact value where the sheet shows a bound.
  {
    const done = await runKind(grouped.id, 'twoway');
    const shown = done.id ? await run(`(() => { const t = document.querySelector('#content table.interaction-contrast'); if (!t) return null;
      return Array.from(t.rows).map((r) => Array.from(r.cells).map((c) => { const x = c.querySelector('[data-exact]'); return x ? x.dataset.exact : c.textContent.replace(/\\s+/g, ' ').trim(); })); })()`) : null;
    const csv = done.id ? await clickCsv('#result-csv') : {};
    const block = blocksOf(parseCsv(csv.text)).find((b) => b[0] && b[0][0] === 'Difference in change (interaction contrast)');
    ok('grouped table, two-way ANOVA: the Difference in change table is one CSV block under its heading, as the sheet shows it',
      !!shown && !!block && block.length === 1 + shown.length && J(block.slice(1)) === J(shown) &&
      J(shown[0]) === J(['Difference in change', 'Estimate', '95% CI', 'P', '95% CI (unequal variances)', 'P (unequal variances)']) &&
      shown[1][0] === 'RAGKO − WT, "ko": change from Pre to Post');
  }

  // Both simple effects (project version 24): one table per direction, each one CSV block under its own
  // section label, the level names (with a comma and quotes) kept as text.
  {
    await showData(grouped.id); await click('#content > .view-head .view-actions .btn-accent');
    await until(`!document.querySelector('#modal-analyze').hidden && !!document.querySelector('.test-opt[data-kind="twoway"]')`);
    await click('.test-opt[data-kind="twoway"]');
    const chosen = await run(`(() => { const s = document.querySelector('#analyze-phdir'); if (!s || !Array.from(s.options).some((o) => o.value === 'simpleBoth')) return false;
      s.value = 'simpleBoth'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await click('#analyze-go');
    await until(`window.StatLabApp.active.view === 'result' && !!document.querySelector('#content > .view-head')`, 20000); await frames();
    const shown = chosen ? await run(`(() => { const labels = Array.from(document.querySelectorAll('#content .result-card .section-label'));
      const k = labels.findIndex((l) => l.textContent.startsWith('Multiple comparisons: both simple effects')); if (k < 0) return null;
      return labels.slice(k + 1).filter((l) => l.nextElementSibling && l.nextElementSibling.tagName === 'TABLE').map((l) => ({ title: l.textContent,
        rows: Array.from(l.nextElementSibling.rows).map((r) => Array.from(r.cells).map((c) => { const x = c.querySelector('[data-exact]'); return x ? x.dataset.exact : c.textContent.replace(/\\s+/g, ' ').trim(); })) })); })()`) : null;
    const csv = shown ? await clickCsv('#result-csv') : {};
    const bl = blocksOf(parseCsv(csv.text));
    const got = (shown || []).map((t) => bl.find((b) => b[0] && b[0][0] === t.title));
    ok('grouped table, two-way Both simple effects: each direction’s table is one CSV block under its own heading, as the sheet shows it',
      !!shown && shown.length === 2 && J(shown.map((t) => t.title)) === J(['Columns within each Rows', 'Rows within each Columns'])
      && got.every((b, i) => !!b && J(b.slice(1)) === J(shown[i].rows)) && shown[1].rows.slice(1).some((r) => r[0] === 'WT, "ko"'));
  }

  ok('every kind of the four table types was exported (column 3-group and 1-group, xy, survival, grouped)', ['column:anova', 'column:onesample-t', 'xy:regression', 'survival:survival', 'grouped:twoway', 'grouped:multi-t'].every((k) => tried.includes(k)));

  ok('no page errors', errors.length === 0);
  console.log(`\n${pass} CSV export UI checks passed${fails.length ? ', ' + fails.length + ' FAILED' : ''}`);
  finish(fails.length ? 1 : 0);
}).catch((e) => { console.error(e); finish(1); });

function finish(code) {
  try { fs.rmSync(temp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  app.exit(code);
}
