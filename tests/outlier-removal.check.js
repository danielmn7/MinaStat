require('./support/headless'); // keep Electron test windows off the screen
// Remove outlier on the Grubbs sheet (plan "orc", rules A1–A8): a button per group with a
// significant outlier, a new table with that cell blanked and its analyses and graphs
// recreated (styling kept), filed under the original's figure, and a ⚠ on every view of it.
// The original table is never changed. Real renderer, real clicks.
// STATLAB_SCREENSHOTS=<folder> also writes the Grubbs sheet and the copy's graph view.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');

const root = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-outlier-removal-'));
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
  await delay(150);
  fs.writeFileSync(path.join(shots, name + '.png'), (await win.webContents.capturePage()).toPNG());
}
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const load = (project) => run(`window.StatLab.loadStateJSON(${J(JSON.stringify(project))})`);
const toast = () => run("(()=>{const t=document.querySelector('#toast');return t.hidden?'':t.textContent;})()");
const active = () => run('window.StatLabApp.active && window.StatLabApp.active.view + ":" + window.StatLabApp.active.id');
// Open an item the way the navigator does (its items may sit in a closed folder).
const open = (view, id) => run(`(()=>{const n=document.querySelector('#navigator .nav-item[data-view="${view}"][data-id="${id}"]');if(!n)return false;n.click();return true;})()`);
async function click(selector, index = 0) {
  const p = await run(`(()=>{const n=document.querySelectorAll(${J(selector)})[${index}];if(!n)return {error:'Missing '+${J(selector)}};n.scrollIntoView({block:'nearest'});const r=n.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()`);
  if (p.error) return p.error;
  await dbg('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'none', ...p });
  await dbg('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...p });
  await dbg('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...p });
  await delay(50);
  return null;
}
const buttons = (selector) => run(`Array.from(document.querySelectorAll('#content ${selector}'), (b) => b.textContent)`);
// The ⚠ as drawn: its texts, whether it is the top bar's last item at its right end, and
// whether the view's actions end before it.
const flag = () => run(`(()=>{const f=document.querySelector('#content #outlier-flag');if(!f)return null;const head=f.parentElement,hr=head.getBoundingClientRect(),cs=getComputedStyle(head),
  fr=f.getBoundingClientRect(),actions=head.querySelector('.view-actions').getBoundingClientRect();
  return {title:f.title,label:f.getAttribute('aria-label'),cls:f.className,tag:f.tagName,disabled:f.getAttribute('aria-disabled'),head:head.classList.contains('view-head'),last:head.lastElementChild===f,
    atEnd:Math.abs(hr.right-parseFloat(cs.paddingRight)-fr.right)<=1,afterActions:actions.right<=fr.left,color:getComputedStyle(f).color};})()`);
// A view without the ⚠ keeps its actions at the right end of its top bar (nothing reserved).
const actionsAtEnd = () => run(`(()=>{const head=document.querySelector('#content .view-head'),hr=head.getBoundingClientRect(),cs=getComputedStyle(head);
  return !head.querySelector('#outlier-flag') && Math.abs(hr.right-parseFloat(cs.paddingRight)-head.querySelector('.view-actions').getBoundingClientRect().right)<=1;})()`);
const tableOf = (s, id) => s.tables.find((t) => t.id === id);

const T1 = { id: 't1', type: 'column', name: 'Cytokine', notes: 'Day 3 supernatants',
  columns: [{ name: 'A', role: 'y' }, { name: 'B', role: 'y' }, { name: 'C', role: 'y' }],
  rows: [['10', '20', '7'], ['', '21', '8'], ['11', '22', '9'], ['12', '20.5', '8'], ['10.5', '21.5', '7'], ['11.5', '50', '9'], ['30', '21', '']],
  sampleIds: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7'] };
// Iterative ESD finds 40 (row 2), then 25 (row 11) once 40 is gone.
const T5 = { id: 't5', type: 'column', name: 'Repeat runs', columns: [{ name: 'Run', role: 'y' }],
  rows: [['10'], ['40'], ['11'], ['12'], ['10.5'], ['11.5'], ['10.8'], ['11.2'], ['10.2'], ['11.8'], ['25']] };
// Replicates: each column × row cell is one group; the empty first row is not a group.
const T2 = { id: 't2', type: 'grouped', name: 'Load by cell', groupNames: ['WT', 'KO'], nsub: 6, rowTitles: ['Empty', 'Pre', 'Post'],
  rows: [['', '', '', '', '', '', '', '', '', '', '', ''],
    ['4.6', '4.4', '4.7', '4.5', '4.3', '4.8', '4.4', '4.6', '4.5', '4.7', '4.3', '4.5'],
    ['4.1', '4.3', '9.9', '4.0', '4.2', '4.4', '5.7', '5.9', '5.6', '6.0', '5.8', '5.5']] };
// One value per cell: each dataset column is pooled across its rows (a blank row in between).
const T3 = { id: 't3', type: 'grouped', name: 'Pooled', groupNames: ['X', 'Y'], nsub: 1, rowTitles: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'],
  rows: [['5', '3'], ['5.2', '3.1'], ['', ''], ['5.1', '2.9'], ['4.9', '3.2'], ['12', '3.0'], ['5.3', '3.1']] };
const STYLE = { yLabel: 'IL-6 (pg/mL)', colors: ['#137DE0', '#C31418', '#66AB09'], fontStyle: { titleSize: 15 }, errorType: 'sem' };
const project = () => ({ v: 14, counter: 50,
  tables: [T1, T5, T2, T3],
  results: [
    { id: 'r_g', name: "Grubbs' outlier test", tableId: 't1', kind: 'grubbs', spec: { kind: 'grubbs' } },
    { id: 'r_d', name: 'Descriptive statistics', tableId: 't1', kind: 'descriptive', spec: { kind: 'descriptive' }, graphId: 'g_d' },
    { id: 'r_a', name: 'One-way ANOVA', tableId: 't1', kind: 'anova', spec: { kind: 'anova', posthoc: 'tukey' }, graphId: 'g_a' },
    { id: 'r_i', name: "Grubbs' outlier test", tableId: 't5', kind: 'grubbs', spec: { kind: 'grubbs', iterative: true } },
    { id: 'r_2', name: "Grubbs' outlier test", tableId: 't2', kind: 'grubbs', spec: { kind: 'grubbs' } },
    { id: 'r_3', name: "Grubbs' outlier test", tableId: 't3', kind: 'grubbs', spec: { kind: 'grubbs' } }],
  // Linked graphs are drawn from their results when the project opens; their styling stays.
  graphs: [
    { id: 'g_d', name: 'Descriptive statistics', tableId: 't1', resultId: 'r_d', spec: { unavailable: 'pending', opts: Object.assign({}, STYLE, { title: 'Means' }) } },
    { id: 'g_a', name: 'One-way ANOVA', tableId: 't1', resultId: 'r_a', spec: { unavailable: 'pending', opts: Object.assign({}, STYLE, { title: 'ANOVA' }) },
      styleLog: [{ id: 'ac1', graphId: 'g_a', by: 'tool', client: 'outlier test', batch: 'ab1', source: 'test', changes: [{ key: 'barWidth', from: null, to: 0.4 }] }] },
    { id: 'g_a2', name: 'One-way ANOVA (copy)', tableId: 't1', resultId: 'r_a', spec: { unavailable: 'pending', opts: Object.assign({}, STYLE, { title: 'ANOVA copy', yLabel: 'Copy axis' }) } },
    { id: 'g_q', name: 'Cytokine', tableId: 't1', spec: { chartType: 'dot', groups: [{ name: 'A', values: [1, 2] }], opts: { title: 'Cytokine', yLabel: 'Quick axis', colors: ['#8809B5'], errorType: 'sd' } } }],
  figures: [{ id: 'f1', name: 'Figure 1', autoName: true, legendSource: 'manuscript', panels: [{ id: 'p1', kind: 'graph', graphId: 'g_d' }] }],
  active: { view: 'data', id: 't1' }, navigator: { collapsed: [] } });

async function exercise() {
  const pageErrors = [];
  win.webContents.on('console-message', (details) => { if (details.level === 'error') pageErrors.push(details.message); });
  await win.loadFile(path.join(root, 'index.html'));
  win.webContents.debugger.attach('1.3');
  await run('void (window.confirm = () => true)');
  ok('the fixture project loads', await load(project()));

  // ---- buttons (A1) ----
  ok('a table without the record shows no ⚠ and its actions stay at the right end of the top bar', await open('data', 't1') && await actionsAtEnd());
  await open('result', 'r_g');
  equal('each group with a significant outlier gets Remove outlier, and the card gets Remove all detected outliers',
    [await buttons('.outlier-remove'), await buttons('.outlier-remove-all')], [['Remove outlier', 'Remove outlier'], ['Remove all detected outliers']]);
  equal('the group without a significant outlier (C) has no button', await run(`Array.from(document.querySelectorAll('#content .section-label'), (h) => [h.textContent.split(' ')[0], !!h.parentElement.querySelector('.outlier-remove')])`),
    [['A', true], ['B', true], ['C', false]]);
  ok('the result view of a table without the record shows no ⚠', await actionsAtEnd());
  await shot('grubbs-sheet');
  // ⧉ Copy copies the sheet's results, not its Remove outlier buttons.
  await run(`void (navigator.clipboard.writeText = (t) => { window.__copied = t; return Promise.resolve(); })`);
  await click('#content .view-actions .btn', Number(await run(`Array.from(document.querySelectorAll('#content .view-actions .btn')).findIndex((b) => b.textContent === '⧉ Copy')`)));
  const copied = String(await run('window.__copied'));
  ok('Copy leaves out the Remove outlier buttons and keeps the sheet\'s results, which still show the buttons',
    /The value 30 is a significant outlier\./.test(copied) && /No significant outlier/.test(copied) && !/Remove (outlier|all)/.test(copied) &&
    J(await buttons('.outlier-remove')) === J(['Remove outlier', 'Remove outlier']));
  await open('result', 'r_i');
  equal('iterative mode offers Remove N outliers, and one group gets no Remove all', [await buttons('.outlier-remove'), await buttons('.outlier-remove-all')], [['Remove 2 outliers'], []]);

  // ---- one removal ----
  const before = await state();
  const t1Before = J(tableOf(before, 't1'));
  const derivedBefore = J([before.results.filter((r) => r.tableId === 't1'), before.graphs.filter((g) => g.tableId === 't1')]);
  await open('result', 'r_g');
  ok('Remove outlier can be clicked', (await click('#content .outlier-remove', 0)) === null);
  const after = await state();
  const ids = await run('window.StatLabApp.tables.map((t) => t.id)');
  const copyId = ids[1];
  const copy = tableOf(after, copyId);
  ok('the original table is unchanged, byte for byte', J(tableOf(after, 't1')) === t1Before);
  ok('the original\'s analyses and graphs are unchanged', J([after.results.filter((r) => r.tableId === 't1'), after.graphs.filter((g) => g.tableId === 't1')]) === derivedBefore);
  ok('the copy is a new table listed right after the original, named “Cytokine (outlier removed)”',
    ids.length === 5 && ids[0] === 't1' && copyId !== 't1' && copy?.name === 'Cytokine (outlier removed)' && copy?.type === 'column');
  const blanks = (a, b) => (a && b ? a.rows.flatMap((row, r) => row.map((v, c) => (v !== b.rows[r]?.[c] ? [r, c, b.rows[r]?.[c]] : null))).filter(Boolean) : null);
  equal('the copy differs from the original in one cell only: the outlier 30 at row 7 of A is blank', copy ? blanks(copy, tableOf(after, 't1')) : null, [[6, 0, '30']]);
  ok('the copy keeps the columns, sample IDs and notes', J(copy?.columns) === J(T1.columns) && J(copy?.sampleIds) === J(T1.sampleIds) && copy?.notes === T1.notes);
  const expectG = await run('(() => { const r = StatNorm.grubbs([10, 11, 12, 10.5, 11.5, 30]); return { G: r.G, Gcrit: r.Gcrit, p: r.p, n: r.n }; })()');
  equal('the copy records the removal (test, alpha, value, group, statistics and sample ID)', copy?.outlierRemoval,
    { sourceTableId: 't1', sourceName: 'Cytokine', test: 'grubbs', iterative: false, alpha: 0.05, removed: [Object.assign({ group: 'A', value: 30 }, expectG, { sampleId: 'S7' })] });
  ok('column A of the copy has n − 1 values', await run(`window.StatLabApp.tables[1].groups()[0].values.length`) === 5);
  equal('the toast names the copy and the value, and says the original is unchanged', await toast(), 'Made “Cytokine (outlier removed)” without 30. The original is unchanged.');
  equal('the view switches to the copy\'s data sheet', await active(), 'data:' + copyId);

  // ---- analyses and graphs (A4) ----
  const cRes = after.results.filter((r) => r.tableId === copyId), cGr = after.graphs.filter((g) => g.tableId === copyId);
  const oRes = after.results.filter((r) => r.tableId === 't1'), oGr = after.graphs.filter((g) => g.tableId === 't1');
  equal('every analysis except the outlier test is recreated on the copy with its spec and the suffixed name',
    cRes.map((r) => [r.name, r.kind, r.spec]), oRes.filter((r) => r.kind !== 'grubbs').map((r) => [r.name + ' (outlier removed)', r.kind, r.spec]));
  equal('every graph is recreated on the copy with the suffixed name, in the same order', cGr.map((g) => g.name), oGr.map((g) => g.name + ' (outlier removed)'));
  const allIds = after.tables.concat(after.results, after.graphs).map((x) => x.id);
  ok('the copies have new ids, none shared with anything else', cRes.length === 2 && cGr.length === 4 && new Set(allIds).size === allIds.length);
  const byName = (list, name) => list.find((x) => x.name === name);
  const link = (name) => { const r = byName(cRes, name + ' (outlier removed)'); return r ? [r.graphId, cGr.filter((g) => g.resultId === r.id).map((g) => g.name)] : null; };
  equal('result → graph links point inside the copy only (primary first, the duplicate kept)', [link('Descriptive statistics'), link('One-way ANOVA')],
    [[byName(cGr, 'Descriptive statistics (outlier removed)')?.id, ['Descriptive statistics (outlier removed)']],
      [byName(cGr, 'One-way ANOVA (outlier removed)')?.id, ['One-way ANOVA (outlier removed)', 'One-way ANOVA (copy) (outlier removed)']]]);
  const quick = byName(cGr, 'Cytokine (outlier removed)');
  ok('the quick graph is copied without a result link', !!quick && !('resultId' in quick));
  const pick = (o) => o && { title: o.title, yLabel: o.yLabel, colors: o.colors, fontStyle: o.fontStyle, errorType: o.errorType };
  equal('each copied graph keeps its styling', cGr.map((g) => pick(g.spec.opts)), oGr.map((g) => pick(g.spec.opts)));
  equal('each copied graph is drawn from the copy\'s data (A without 30), the original\'s from the original',
    [byName(cGr, 'One-way ANOVA (outlier removed)')?.spec.groups?.[0]?.values, byName(oGr, 'One-way ANOVA')?.spec.groups?.[0]?.values,
      quick?.spec.groups?.[0]?.values],
    [[10, 11, 12, 10.5, 11.5], [10, 11, 12, 10.5, 11.5, 30], [10, 11, 12, 10.5, 11.5]]);
  ok('no copied graph is marked unavailable', cGr.length > 0 && cGr.every((g) => !g.spec.unavailable));
  ok('the style change log is copied with the graph', !!byName(cGr, 'One-way ANOVA (outlier removed)')?.styleLog && J(byName(cGr, 'One-way ANOVA (outlier removed)').styleLog) === J(byName(oGr, 'One-way ANOVA')?.styleLog));
  ok('a copied graph shares no nested object with its original', await run(`(() => { const A = window.StatLabApp, objs = (o, s = new Set()) => { if (o && typeof o === 'object' && !s.has(o)) { s.add(o); Object.values(o).forEach((v) => objs(v, s)); } return s; };
    const copies = A.graphs.filter((g) => g.tableId === ${J(copyId)});
    return copies.length > 0 && copies.every((c) => { const o = A.graphs.find((g) => g.tableId === 't1' && g.name + ' (outlier removed)' === c.name); if (!o) return false; const mine = objs(o.spec); mine.add(o.styleLog);
      return [...objs(c.spec), c.styleLog].every((x) => !x || !mine.has(x)); }); })()`));
  ok('the copied results show their recomputed sheets', await open('result', byName(cRes, 'One-way ANOVA (outlier removed)')?.id) &&
    await run(`!!document.querySelector('#content .result-card') && !/Could not recompute/.test(document.querySelector('#content').textContent)`));

  // ---- navigator (A5) ----
  ok('the copy is filed under the original\'s figure', after.navigator.plans?.[copyId] === 'f1' &&
    await run(`!!document.querySelector('#navigator .nav-figure[data-figure-id="f1"] .nav-branch[data-table-id="${copyId}"]')`));

  // ---- sidebar badge on the copy's table row ----
  const navRow = (id) => run(`(()=>{const rows=Array.from(document.querySelectorAll('#navigator .nav-item[data-view="data"][data-id="${id}"]'));if(!rows.length)return null;const n=rows[0];
    return {badges:Array.from(n.querySelectorAll('.nav-badge'),(b)=>[b.className,b.textContent,b.title]),label:n.querySelector('.nav-label').textContent,fits:n.scrollWidth<=n.clientWidth,under:(()=>{const b=n.querySelector('.nav-badge-outlier'),l=n.querySelector('.nav-label');if(!b)return false;const br=b.getBoundingClientRect(),lr=l.getBoundingClientRect();return br.top>=lr.bottom-1&&Math.abs(br.left-lr.left)<=1&&br.right<=n.getBoundingClientRect().right;})(),nameShown:n.querySelector('.nav-label').clientWidth>=40,color:(n.querySelector('.nav-badge-outlier')&&getComputedStyle(n.querySelector('.nav-badge-outlier')).color)};})()`);
  const NAV_TEXT = 'Outlier removed: 30 (A), Grubbs\' test, α = 0.05. Original data: “Cytokine”, in Figure 1.';
  const byFigure = await navRow(copyId), plain = await navRow('t1');
  const outlierBadge = (row) => row && row.badges.find((b) => /nav-badge-outlier/.test(b[0]));
  equal('By figure, the copy\'s table row says outlier removed (hover: the ⚠ text) with no figure badge inside its folder, and its label is the exact name',
    byFigure && [byFigure.badges.map((b) => b[1]).sort(), outlierBadge(byFigure)?.[0], outlierBadge(byFigure)?.[2], byFigure.label, byFigure.color],
    [['outlier removed'], 'nav-badge nav-badge-outlier', NAV_TEXT, 'Cytokine (outlier removed)', 'rgb(217, 119, 6)']);
  ok('the badge is on the copy\'s row only, on a line under the name, and the row still fits with the name visible',
    byFigure?.fits === true && byFigure?.under === true && byFigure?.nameShown === true && !!plain && !plain.badges.some((b) => /outlier/.test(b[0])));
  await click('#nav-group-table');
  const byTable = await navRow(copyId);
  ok('By table, the copy\'s row says outlier removed under its name and still fits', outlierBadge(byTable)?.[1] === 'outlier removed' && outlierBadge(byTable)?.[2] === NAV_TEXT &&
    byTable?.fits === true && byTable?.under === true && byTable?.nameShown === true && !(await navRow('t1'))?.badges.some((b) => /outlier/.test(b[0])));
  await shot('sidebar-badge');
  await click('#nav-group-figure');

  // ---- ⚠ (A6) ----
  const TEXT = 'Outlier removed: 30 (A), Grubbs\' test, α = 0.05. Original data: “Cytokine”, in Figure 1.';
  const sameFlag = (f) => f && f.tag === 'BUTTON' && f.cls === 'outlier-flag' && f.title === TEXT && f.label === TEXT && f.head && f.last && f.atEnd && f.afterActions && f.disabled === null;
  await open('data', copyId);
  const fData = await flag();
  ok('the copy\'s data sheet has the ⚠ at the right end of its top bar, after the actions, with the full text as title and label', sameFlag(fData));
  ok('the ⚠ is drawn in the app\'s amber', fData?.color === 'rgb(217, 119, 6)');
  await open('result', byName(cRes, 'Descriptive statistics (outlier removed)')?.id);
  ok('the copy\'s result view has the same ⚠', sameFlag(await flag()));
  await open('graph', byName(cGr, 'One-way ANOVA (outlier removed)')?.id);
  await run(`(document.querySelector('#graph-canvas svg') || document.body).scrollIntoView({ block: 'center' })`);
  ok('the copy\'s graph view has the same ⚠', sameFlag(await flag()));
  await shot('copy-graph-flag');
  ok('the original\'s graph view has no ⚠', await open('graph', 'g_a') && await actionsAtEnd());
  await open('data', copyId);
  ok('clicking the ⚠ opens the original table', (await click('#content #outlier-flag')) === null && await active() === 'data:t1');

  // ---- save and reopen ----
  const saved = await state();
  ok('the saved project is at the current version and carries the record on the copy only', saved.v === 30 && !!copy?.outlierRemoval && J(tableOf(saved, copyId)?.outlierRemoval) === J(copy.outlierRemoval) &&
    saved.tables.filter((t) => 'outlierRemoval' in t).length === 1);
  ok('the project reopens', await load(saved));
  ok('the record survives save and reopen, and the ⚠ is back', !!copy?.outlierRemoval && J(tableOf(await state(), copyId)?.outlierRemoval) === J(copy.outlierRemoval) &&
    await open('data', copyId) && sameFlag(await flag()));
  // After a reopen the buttons are rebuilt with the reloaded table: Remove all makes a second copy.
  await open('result', 'r_g');
  ok('Remove all detected outliers works after a reopen', (await click('#content .outlier-remove-all')) === null);
  const all = await state(), allCopy = all.tables[1];
  ok('a second copy gets a unique name and is listed right after the original', allCopy?.name === 'Cytokine (outlier removed) (2)' && all.tables[2]?.id === copyId);
  equal('Remove all blanks each group\'s outlier', blanks(allCopy, tableOf(all, 't1')), [[5, 1, '50'], [6, 0, '30']]);
  await open('data', allCopy.id);
  equal('with several values removed the ⚠ lists each', (await flag())?.title, 'Outliers removed: 30 (A); 50 (B), Grubbs\' test, α = 0.05. Original data: “Cytokine”, in Figure 1.');

  // ---- iterative and grouped tables ----
  await open('result', 'r_i');
  await click('#content .outlier-remove');
  const it = await state(), itCopy = it.tables[it.tables.findIndex((t) => t.id === 't5') + 1];
  equal('iterative: both outliers are blanked where they are on the sheet (rows 2 and 11)', blanks(itCopy, tableOf(it, 't5')), [[1, 0, '40'], [10, 0, '25']]);
  equal('iterative: the record lists them in the order the test removed them, with the n each was tested at',
    [itCopy?.outlierRemoval?.iterative, itCopy?.outlierRemoval?.removed.map((r) => [r.group, r.value, r.n])], [true, [['Run', 40, 11], ['Run', 25, 10]]]);
  await open('result', 'r_2');
  equal('grouped with replicates: one cell group has an outlier', await buttons('.outlier-remove'), ['Remove outlier']);
  await click('#content .outlier-remove');
  const g2 = await state(), g2Copy = g2.tables[g2.tables.findIndex((t) => t.id === 't2') + 1];
  equal('grouped with replicates: the tested cell (WT · Post, third replicate) is the one blanked', blanks(g2Copy, tableOf(g2, 't2')), [[2, 2, '9.9']]);
  ok('grouped with replicates: the record names the cell group, and the grouped layout is kept', g2Copy?.outlierRemoval?.removed[0].group === 'WT · Post' &&
    J([g2Copy.groupNames, g2Copy.nsub, g2Copy.rowTitles]) === J([T2.groupNames, T2.nsub, T2.rowTitles]) && !('sampleId' in g2Copy.outlierRemoval.removed[0]));
  // M5: the table's “Your data” answers (tables[].design) come along to the copy.
  const withDesign = await state();
  tableOf(withDesign, 't3').design = { normalEvidence: 'lognormal', unit: 'several' };
  ok('M5 fixture: the grouped table has answers', await load(withDesign));
  await open('result', 'r_3');
  await click('#content .outlier-remove');
  const g3 = await state(), g3Copy = g3.tables[g3.tables.findIndex((t) => t.id === 't3') + 1];
  equal('grouped, one value per cell: the pooled column\'s outlier is blanked in its own row', blanks(g3Copy, tableOf(g3, 't3')), [[5, 0, '12']]);
  ok('M5: the outlier-removed copy keeps the table’s Your data answers, and the original keeps its own',
    J(g3Copy?.design) === J({ normalEvidence: 'lognormal', unit: 'several' }) && J(tableOf(g3, 't3')?.design) === J({ normalEvidence: 'lognormal', unit: 'several' }) && !('design' in (itCopy || {})));

  // ---- the original deleted ----
  await open('data', 't1');
  await click('#content .view-actions .btn-ghost');
  ok('the original table is deleted', !(await state()).tables.some((t) => t.id === 't1'));
  await open('data', copyId);
  const gone = await flag();
  ok('with the original deleted the ⚠ says so, and its click does nothing', gone?.title === 'Outlier removed: 30 (A), Grubbs\' test, α = 0.05. Original data: “Cytokine”. The original table was deleted.' &&
    gone?.label === gone?.title && gone?.disabled === 'true' && (await click('#content #outlier-flag')) === null && await active() === 'data:' + copyId);

  ok('renderer reports no console errors', pageErrors.length === 0);
  if (pageErrors.length) console.log(pageErrors.join('\n'));
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { contextIsolation: true, spellcheck: false, backgroundThrottling: false } });
  win.setContentSize(1440, 900);
  await exercise();
  if (failures.length) throw new Error(failures.length + ' failed: ' + failures.join(' | '));
  console.log(`\n${pass} outlier removal checks passed`);
}).then(() => finish(0)).catch((err) => { console.error(err); finish(1); });

const watchdog = setTimeout(() => { console.error('outlier-removal watchdog'); finish(1); }, 150000);
function finish(code) {
  clearTimeout(watchdog);
  if (win && !win.isDestroyed()) win.destroy();
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}
