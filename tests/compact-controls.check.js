require('./support/headless');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');
const D = require('../js/data.js');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'statlab-compact-'));
app.setPath('userData', temp); app.setPath('sessionData', temp);
app.on('window-all-closed', () => {});
let win;
const J = JSON.stringify;
const run = (source) => win.webContents.executeJavaScript(source, true);
const state = async () => JSON.parse(await run('window.StatLab.getStateJSON()'));
const cases = {};
const ok = (name, value) => { assert.ok(value, name); console.log('PASS', name); };
async function until(source, name = source) {
  const end = Date.now() + 10000;
  while (!await run(source)) {
    if (Date.now() > end) throw new Error('Timed out: ' + name);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
// Centre of a visible, enabled, uncovered element; `expr` is renderer JavaScript yielding it.
async function pointOf(expr, name = expr) {
  const point = await run(`(() => {
    const e = ${expr};
    if (!e || !e.checkVisibility() || e.disabled) return { error: 'Not usable: ' + ${J(name)} };
    e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = e.getBoundingClientRect();
    const x = Math.round(r.x + r.width / 2), y = Math.round(r.y + r.height / 2);
    if (!e.contains(document.elementFromPoint(x, y))) return { error: 'Covered: ' + ${J(name)} };
    return { x, y };
  })()`);
  assert.ok(!point.error, point.error);
  return point;
}
async function click(selector) { await clickExpr(`document.querySelector(${J(selector)})`, selector); }
async function clickExpr(expr, name = expr) {
  const point = await pointOf(expr, name);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', {
      type, button: 'left', clickCount: 1, ...point,
    });
  }
}
async function key(key, code, text) {
  for (const type of ['keyDown', 'keyUp']) {
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', {
      type, key, windowsVirtualKeyCode: code,
      ...(type === 'keyDown' && text ? { text } : {}),
    });
  }
}
const frames = () => run('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
// Real pointer move onto an element (disabled ones too), starting from a neutral corner so
// the shared tooltip sees a fresh pointerover; returns the visible tooltip text or null.
async function hoverTip(selector) {
  const corner = await run('({ x: innerWidth - 2, y: innerHeight - 2 })');
  const point = await run(`(() => { const r = document.querySelector(${J(selector)}).getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  for (const p of [corner, point]) await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', ...p });
  return tipText();
}
const tipText = () => run('(() => { const t = document.querySelector("#ui-tooltip"); return t && !t.hidden ? t.textContent : null; })()');
async function size(w, h) {
  win.setContentSize(w, h);
  await until(`innerWidth === ${w} && innerHeight === ${h}`, 'viewport');
  await win.webContents.capturePage();
}
function fixture() {
  return {
    tables: [{ id: 't', type: 'column', name: 'Experiment',
      columns: [{ name: 'Control' }, { name: 'Treatment' }],
      rows: [['10', '18'], ['12', '20'], ['11', '19']] }],
    results: [],
    graphs: [{ id: 'g', tableId: 't', name: 'Graph', spec: {
      chartType: 'bar',
      groups: [{ name: 'Control', values: [10, 12, 11] },
        { name: 'Treatment', values: [18, 20, 19] }],
      opts: { title: 'Response', yLabel: 'Value', errorType: 'sem',
        sig: [{ i: 0, j: 1, p: 0.01, on: true }] },
    } }],
    figures: [{ id: 'f', name: 'Figure 1', widthPreset: '2col', rows: [1],
      panels: [{ id: 'p', kind: 'graph', graphId: 'g', widthPt: 180, heightPt: 155 }] }],
    active: { view: 'graph', id: 'g' },
  };
}
async function load(data = fixture()) {
  assert.ok(await run(`window.StatLab.loadStateJSON(${J(J(data))})`), 'fixture loads');
  await until('!!document.querySelector("#graph-canvas svg")', 'graph rendered');
}
async function capture(name) {
  if (!process.env.UI_EVIDENCE) return;
  // Park the pointer in a corner so the last real click's hover styling is not captured.
  const corner = await run('({ x: innerWidth - 2, y: innerHeight - 2 })');
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', ...corner });
  // Let composition or a view switch reach the compositor before grabbing the frame.
  await until('!document.querySelector("#toast") || document.querySelector("#toast").hidden', 'transient toast dismissed');
  await run('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  const image = await win.webContents.capturePage();
  fs.writeFileSync(path.join(process.env.UI_EVIDENCE, name + '.png'), image.toPNG());
  fs.writeFileSync(path.join(process.env.UI_EVIDENCE, name + '.json'), J(await run(`(() => {
    const box = s => document.querySelector(s)?.getBoundingClientRect().toJSON();
    return { viewport: { width:innerWidth, height:innerHeight },
      header:box('.app-header'), ribbon:box('#graph-ribbon'), graph:box('#graph-canvas svg'),
      popup:Array.from(document.querySelectorAll('.ui-popup:popover-open')).map(n=>({id:n.id,box:n.getBoundingClientRect().toJSON()})),
      warning:document.querySelector('.graph-unavailable')?.textContent,
      horizontalOverflow:document.documentElement.scrollWidth > innerWidth };
  })()`)));
}
cases.baseline = async () => {
  await load();
  for (const [w, h] of [[900, 600], [1440, 960]]) {
    await size(w, h);
    await capture(`baseline-analysis-${w}x${h}`);
  }
  ok('baseline keeps linked graph identity', (await state()).graphs[0].tableId === 't');
};
cases.primitives = async () => {
  ok('shared compact controls are available', await run('typeof UiControls === "object"'));
  await run(`(() => {
    const field = document.createElement('input'); field.id = 'compact-probe-field';
    const menu = UiControls.popup('compact-probe', 'Probe settings', 'settings', [field]);
    document.body.append(menu.root);
  })()`);
  await click('#compact-probe-trigger');
  await until('document.querySelector("#compact-probe").matches(":popover-open")');
  ok('popover trigger names and controls its panel', await run(`(() => {
    const b = document.querySelector('#compact-probe-trigger');
    return b.tagName === 'BUTTON' && b.type === 'button' &&
      b.getAttribute('aria-label') === 'Probe settings' &&
      b.getAttribute('aria-controls') === 'compact-probe' &&
      b.getAttribute('aria-expanded') === 'true';
  })()`));
  await run('document.querySelector("#compact-probe-field").focus()');
  await key('Escape', 27);
  await until('!document.querySelector("#compact-probe").matches(":popover-open")');
  ok('Escape returns focus to the settings trigger', await run('document.activeElement.id === "compact-probe-trigger"'));
  // Real key input on the focused trigger, not .click(): native button activation.
  const probeOpen = 'document.querySelector("#compact-probe").matches(":popover-open") && document.querySelector("#compact-probe-trigger").getAttribute("aria-expanded") === "true"';
  for (const [name, k, code, text] of [['Enter', 'Enter', 13, '\r'], ['Space', ' ', 32, ' ']]) {
    await key(k, code, text);
    ok(name + ' on the focused trigger opens its popover', await until(probeOpen).then(() => true, () => false));
    await key('Escape', 27);
    await until('!document.querySelector("#compact-probe").matches(":popover-open")');
  }
  // closeAll() and menu commands hide popovers in script; the state must not wait for a later task.
  ok('aria-expanded follows script open and close in the same task', await run(`(() => {
    const p = document.querySelector('#compact-probe'), b = document.querySelector('#compact-probe-trigger');
    p.showPopover(); const opened = b.getAttribute('aria-expanded');
    UiControls.closeAll(); return opened === 'true' && b.getAttribute('aria-expanded') === 'false';
  })()`));
  await run('document.querySelector("#compact-probe-trigger").parentElement.remove()');
};
cases.shell = async () => {
  await load();
  ok('compact header contains File, Data, Help and Labels', await run(`['app-file-trigger','app-data-trigger','app-help-trigger','ui-labels'].every((id) => !!document.getElementById(id))`));
  for (const [w, h] of [[900, 600], [1440, 960]]) {
    await size(w, h);
    const boxes = () => run(`['#app-file-trigger','#app-data-trigger','#app-help-trigger','#btn-save','#ui-labels'].map((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return [r.x,r.y,r.width,r.height].map((v) => Math.round(v * 10) / 10);
    })`);
    const before = await boxes();
    ok('header is one compact row at ' + w, await run('Math.abs(document.querySelector(".topbar").getBoundingClientRect().height - 44) <= 1'));
    await capture(`c-analysis-${w}x${h}`);
    assert.deepStrictEqual(await boxes(), before, 'shared header controls stay put at ' + w);
    const triggers = `['app-file-trigger','app-data-trigger','app-help-trigger'].map((id) => document.getElementById(id).disabled).join()`;
    ok('Analysis keeps the Data trigger enabled at ' + w, await run(triggers) === 'false,false,false');
    await click('#ui-labels');
    ok('Labels exposes ribbon captions without page overflow', await run('document.body.classList.contains("ui-labels") && document.documentElement.scrollWidth <= innerWidth'));
    await click('#ui-labels');
  }
  await until('!!document.querySelector("#graph-canvas svg")', 'graph rendered');
  await click('#app-file-trigger');
  await until('document.querySelector("#app-file").matches(":popover-open")', 'File menu open');
  ok('File menu holds the existing Open, Save As and Open Prism commands', await run(`['btn-open','btn-saveas','btn-prism'].every((id) => {
    const b = document.getElementById(id);
    return b.closest('#app-file') && b.checkVisibility();
  })`));
  await capture('c-analysis-file-menu-1440x960');
  await key('Escape', 27);
  await until('!document.querySelector("#app-file").matches(":popover-open")', 'File menu closed');
  // Hiding the navigator is presentation only: the project tree, active entry and saved state survive it.
  const saved = await state();
  await click('#graph-navigator-toggle');
  ok('navigator collapses to a 38 px rail', await run(`(() => {
    const nav = document.querySelector('#navigator');
    return Math.abs(nav.getBoundingClientRect().width - 38) <= 1 && !document.querySelector('#nav-tables').checkVisibility() &&
      document.querySelector('#graph-navigator-toggle').getAttribute('aria-expanded') === 'false';
  })()`));
  await capture('c-analysis-navigator-collapsed-1440x960');
  await click('#navigator-expand');
  ok('expanding restores the project tree and active entry', await run(`(() => {
    const active = document.querySelector('#nav-tables .nav-item.active[data-view="graph"][data-id="g"]');
    return document.querySelector('#nav-tables').checkVisibility() && !!active && active.checkVisibility() &&
      document.querySelector('#graph-navigator-toggle').getAttribute('aria-expanded') === 'true';
  })()`));
  assert.deepStrictEqual(await state(), saved, 'collapsing the navigator leaves serialized project state unchanged');
  console.log('PASS collapsing the navigator leaves serialized project state unchanged');
};
cases.helpDocs = async () => {
  await load(); await size(900, 600);
  const before = await state();
  for (const mode of ['analysis']) {
    await click('#app-help-trigger');
    ok('help menu has the documentation in ' + mode, await run('!!document.querySelector("#btn-help-docs")?.checkVisibility()'));
    ok('test chooser is enabled in ' + mode, await run('document.querySelector("#btn-guide").disabled') === false);
    await click('#btn-help-docs');
    ok('help opens with all three offline topics in ' + mode, await run(`!document.querySelector('#modal-help-docs').hidden && ['help-home','help-getting-started','help-analysis'].every(id => document.getElementById(id)?.textContent.length > 100)`));
    ok('help opens on an empty search field with focus in it in ' + mode, await run('document.activeElement.id === "help-search" && document.activeElement.value === "" && document.querySelector("#help-search-results").hidden && !document.querySelector("#help-docs-body").hidden'));
    await capture('help-' + mode + '-900x600');
    await clickExpr(`document.querySelector('#help-home a[href="#help-analysis"]')`);
    ok('help topic links navigate inside the guide in ' + mode, await run(`document.querySelector('#help-docs-body').scrollTop > 0`));
    // Search: type, step into the results with the keyboard, open one, go back, clear, then close.
    await typeInto(`document.querySelector('#help-search')`, 'sidak');
    const fold = 'normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase()';
    ok('typing a search lists matching sections in place of the guide in ' + mode, await run(`(() => {
      const results = document.querySelector('#help-search-results'), marks = [...results.querySelectorAll('.help-result mark')];
      const n = results.querySelectorAll('.help-result').length;
      return !results.hidden && document.querySelector('#help-docs-body').hidden && n > 0 &&
        document.querySelector('#help-search-status').textContent === n + (n === 1 ? ' section' : ' sections') &&
        marks.length > 0 && marks.every((m) => m.textContent.${fold} === 'sidak');
    })()`));
    await capture('help-search-results-' + mode + '-900x600');
    await key('ArrowDown', 40);
    ok('ArrowDown moves from the search field to the first result in ' + mode, await run('document.activeElement === document.querySelector("#help-search-results .help-result")'));
    const chosen = await run('document.activeElement.querySelector(".help-result-title").textContent');
    await key('Enter', 13, '\r');
    ok('opening a result scrolls the guide to that section and highlights the words in ' + mode, await run(`(() => {
      const body = document.querySelector('#help-docs-body'), hits = [...body.querySelectorAll('mark.help-hit')];
      const heading = [...body.querySelectorAll('h1, h2, h3')].find((h) => h.textContent.trim() === ${J(chosen)});
      const offset = heading && heading.getBoundingClientRect().top - body.getBoundingClientRect().top;
      return !body.hidden && document.querySelector('#help-search-results').hidden && offset >= 0 && offset < 40 &&
        hits.length > 0 && hits.every((m) => m.textContent.${fold} === 'sidak') &&
        !document.querySelector('#help-search-back').hidden;
    })()`));
    await capture('help-search-opened-' + mode + '-900x600');
    await click('#help-search-back');
    ok('Back returns to the same results without leftover highlights in ' + mode, await run(`!document.querySelector('#help-search-results').hidden && document.querySelector('#help-docs-body').hidden &&
      document.activeElement === document.querySelector('#help-search-results .help-result') && !document.querySelector('#help-docs-body mark.help-hit') && document.querySelector('#help-search-back').hidden`));
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key: 'f', code: 'KeyF', windowsVirtualKeyCode: 70, modifiers: 2 });
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key: 'f', code: 'KeyF', windowsVirtualKeyCode: 70, modifiers: 2 });
    ok('Ctrl/Cmd+F returns to the help search field in ' + mode, await run('document.activeElement.id === "help-search"'));
    await typeInto(`document.querySelector('#help-search')`, 'zzqx');
    ok('a search with no match says so in ' + mode, await run(`document.querySelector('.help-search-empty')?.textContent.includes('zzqx') && document.querySelector('#help-search-status').textContent === '0 sections'`));
    await key('Escape', 27);
    ok('the first Escape clears the search and shows the whole guide again in ' + mode, await run(`!document.querySelector('#modal-help-docs').hidden && document.querySelector('#help-search').value === '' &&
      document.activeElement.id === 'help-search' && document.querySelector('#help-search-results').hidden && !document.querySelector('#help-docs-body').hidden && !document.querySelector('#help-search-status').textContent`));
    await key('Escape', 27);
    ok('Escape closes help and restores focus in ' + mode, await run('document.querySelector("#modal-help-docs").hidden && document.activeElement.id === "app-help-trigger"'));
  }
  assert.deepStrictEqual(await state(), before, 'help leaves project data unchanged');
  console.log('PASS help leaves project data unchanged');
};
cases.shellCommands = async () => {
  await load(); await size(900,600);
  await click('#app-data-trigger'); await click('#btn-import');
  ok('Data Import reaches the original import dialog', await run('!document.querySelector("#modal-import").hidden && document.querySelector("#import-text").checkVisibility()'));
  await click('#modal-import [data-close]');
  await click('#app-help-trigger'); await click('#btn-guide');
  ok('Help guide reaches the original test chooser', await run('!document.querySelector("#modal-guide").hidden && document.querySelector("#guide-body").textContent.length>0'));
  await click('#modal-guide [data-close]');
  const before=await state();
  await click('#app-data-trigger'); await click('#btn-new');
  const added=await state();
  ok('Data New table creates and activates a real data table', added.tables.length===before.tables.length+1 && added.active.view==='data' && added.active.id===added.tables[added.tables.length-1].id);
  await click('#app-data-trigger'); await click('#btn-example');
  ok('Data Load example opens the original example chooser', await run('document.querySelector("#example-menu")?.checkVisibility()'));
  await click('#example-menu > div');
  const example=await state(), expected=D.sample(D.sampleList[0].key);
  ok('Data example choice loads the original sample data', example.tables.length===added.tables.length+1 && example.tables[example.tables.length-1].name===expected.name &&
    J(example.tables[example.tables.length-1].rows)===J(expected.rows));
};
cases.analysis = async () => {
  await load(); await size(900, 600);
  ok('Analysis has a horizontal icon ribbon', await run('!!document.querySelector("#graph-ribbon") && !!document.querySelector("#graph-axes-trigger")'));
  const before = await state();
  await openMenu('axes');
  ok('Axes popup is inside the viewport', await run(`(() => {
    const r = document.querySelector('#graph-axes').getBoundingClientRect();
    return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
  })()`));
  await key('Escape', 27);
  assert.deepStrictEqual(await state(), before, 'opening settings does not edit a project');
  await click('#graph-type-dot');
  ok('chart icon uses the existing chart-type mutation', (await state()).graphs[0].spec.chartType === 'dot');
  ok('chart icon retains focus after rerender', await run('document.activeElement.id === "graph-type-dot"'));
  await click('#graph-compact-toggle');
  ok('compact icon writes the existing false override', (await state()).graphs[0].spec.opts.compactSpacing === false);
  await click('#graph-compact-toggle');
  ok('compact icon restores the absent default override', !Object.hasOwn((await state()).graphs[0].spec.opts, 'compactSpacing'));
  for (const [w, h] of [[900, 600], [1440, 960]]) {
    await size(w, h);
    ok('figure remains visible without control-height scrolling at ' + w, await run(`(() => {
      const c = document.querySelector('#content'), s = document.querySelector('#graph-canvas svg').getBoundingClientRect();
      return c.scrollHeight <= c.clientHeight + 1 && s.top >= 0 && s.bottom <= innerHeight + 1 &&
        s.left >= 0 && s.right <= innerWidth + 1 && document.documentElement.scrollWidth <= innerWidth;
    })()`));
    await capture(`analysis-icons-${w}x${h}`);
  }
  // Labels may wrap the ribbon into more rows, but never scroll the graph view.
  await size(900, 600);
  await click('#ui-labels');
  // The graph's ResizeObserver refits it in the rendering step; let frames run before measuring.
  await run('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  ok('Labels shows ribbon captions without scrolling the graph view at 900', await run(`(() => {
    const c = document.querySelector('#content'), s = document.querySelector('#graph-canvas svg').getBoundingClientRect();
    const caption = document.querySelector('#graph-axes-trigger .ui-caption');
    return caption.checkVisibility() && c.scrollHeight <= c.clientHeight + 1 && s.height > 100 && s.bottom <= innerHeight + 1 &&
      document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight;
  })()`));
  ok('Labels names the ribbon title-size field at 900', await run(`(() => {
    const label = document.querySelector('#graph-title-size').closest('.ctrl-group').querySelector(':scope > label');
    return label.checkVisibility() && label.textContent === 'Title size (px)' && label.getBoundingClientRect().width > 0;
  })()`));
  await capture('analysis-labels-900x600');
  await click('#ui-labels');
  ok('ribbon title size names itself on hover', await hoverTip('#graph-title-size') === 'Title size (px)');
};
const hasRibbon = async (name) => ok(name + ' shows the formatting ribbon', await run('!!document.querySelector("#graph-ribbon")'));
cases.analysisState = async () => {
  await load(); await hasRibbon('bar graph');
  const prior = await run('window.StatLab.activeGraphSVG()');
  const before = await state();
  for (const id of ['graph-chart','graph-axes','graph-text','graph-style','graph-markers','graph-sizes','graph-comparisons','graph-order']) {
    const enabled = await run(`!document.querySelector('#${id}-trigger').disabled`);
    if (enabled) { await click('#' + id + '-trigger'); await key('Escape', 27); }
  }
  await click('#ui-labels'); await click('#graph-fit'); await click('#ui-labels');
  assert.deepStrictEqual(await state(), before, 'chrome does not enter project state');
  const normalize = (svg) => svg.replace(/pc_\d+/g, 'pc_ID');
  assert.strictEqual(normalize(await run('window.StatLab.activeGraphSVG()')), normalize(prior), 'chrome cannot alter the exported graph');
  console.log('PASS chrome does not enter project state or the exported graph');
};
// ---- Milestone D inventory: real edits through every popup, and every chart family ----
const svg = () => run('document.querySelector("#graph-canvas svg").outerHTML');
const svgTexts = () => run('Array.from(document.querySelectorAll("#graph-canvas svg text")).map((t) => t.textContent)');
const graph0 = async () => (await state()).graphs[0];
const isOpen = (id) => run(`document.querySelector('#${id}').matches(':popover-open')`);
async function openMenu(name) {
  await click(`#graph-${name}-trigger`);
  // UiControls places a panel in its toggle event, which a hidden window dispatches with the
  // next rendered frame. Let frames run, then require the exact placement beside the trigger.
  await run('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  assert.ok(await until(`(() => {
    const p = document.querySelector('#graph-${name}'), t = document.querySelector('#graph-${name}-trigger');
    if (!p.matches(':popover-open')) return false;
    const a = t.getBoundingClientRect(), r = p.getBoundingClientRect();
    const left = Math.max(8, Math.min(a.left, innerWidth - r.width - 8));
    const top = a.bottom + r.height + 6 <= innerHeight - 8 ? a.bottom + 6 : Math.max(8, a.top - r.height - 6);
    return Math.abs(r.left - left) < 1 && Math.abs(r.top - top) < 1;
  })()`, name + ' menu placed beside its trigger').then(()=>true,()=>false), name + ' menu placed beside its trigger');
}
async function closeMenu(name) {
  await key('Escape', 27);
  await until(`!document.querySelector('#graph-${name}')?.matches(':popover-open')`, name + ' menu closed');
}
// The control inside an open popover whose .ctrl-group heading reads `label` (test-side lookup only).
const field = (name, label, sel = 'select, input') => `(Array.from(document.querySelectorAll('#graph-${name} .ctrl-group'))
  .find((g) => g.querySelector(':scope > label')?.textContent === ${J(label)})?.querySelector(${J(sel)}))`;
const checkRow = (name, text) => `(Array.from(document.querySelectorAll('#graph-${name} label.ctrl-row'))
  .find((l) => l.textContent.trim() === ${J(text)})?.querySelector('input'))`;
// Selects and checkboxes use their existing `change` event; text/number fields their `input` event.
async function setField(expr, value, type) {
  assert.ok(await run(`(() => { const e = ${expr}; if (!e || !e.checkVisibility()) return false;
    e.value = ${J(value)}; e.dispatchEvent(new Event(${J(type)}, { bubbles: true })); return true; })()`), 'visible control for ' + expr);
}
async function typeInto(expr, text) {
  await clickExpr(expr);
  await run(`(${expr}).select?.()`);
  await win.webContents.debugger.sendCommand('Input.insertText', { text });
}
// Real HTML5 drag: press and move on the source chip, take Chromium's intercepted drag data
// (carrying the chip's own dragstart payload), then drop it on the target chip.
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
    for (const type of ['Enter', 'Over'].map((n) => 'drag' + n).concat('drop')) await dbg.sendCommand('Input.dispatchDragEvent', { type, ...b, data });
    await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...b });
  } finally {
    dbg.removeListener('message', onMessage);
    await dbg.sendCommand('Input.setInterceptDrags', { enabled: false });
  }
}
const chip = (group, i) => `(${field('order', group, '.chips')})?.querySelectorAll('.chip')[${i}]`;
cases.standardPalette = async () => {
  const colors = ['#137DE0', '#C31418', '#66AB09', '#F76A0E', '#EACD1E', '#8809B5'];
  const data = fixture();
  const groups = Array.from({ length: 8 }, (_, i) => ({ name: 'Group ' + (i + 1), values: [10 + i, 12 + i, 11 + i] }));
  data.tables[0].columns = groups.map((g) => ({ name: g.name }));
  data.tables[0].rows = [0, 1, 2].map((i) => groups.map((g) => String(g.values[i])));
  data.graphs[0].spec.groups = groups;
  await load(data); await size(1440, 960);
  const before = await state();
  await openMenu('style');
  await capture('standard-palette-gallery');
  const button = `Array.from(document.querySelectorAll('#graph-style .palette-item')).find((b) => b.title === 'Standard palette')`;
  ok('Standard palette is available in the palette gallery', await run(`!!(${button})`));
  await clickExpr(button, 'Standard palette');
  const expected = colors.concat(colors.slice(0, 2));
  ok('Standard palette selection stores exact cycled colors', (await graph0()).spec.opts.paletteId === 'prism' &&
    J((await graph0()).spec.opts.colors) === J(expected));
  const barColors = () => run(`Array.from(document.querySelectorAll('#graph-canvas svg rect[fill-opacity="0.82"]')).map((b) => b.getAttribute('fill'))`);
  ok('Standard palette paints every bar in the requested order', J(await barColors()) === J(expected));
  const after = await state();
  ok('Standard palette preserves data and graph identity', J(after.tables) === J(before.tables) &&
    after.graphs[0].id === before.graphs[0].id && after.graphs[0].tableId === before.graphs[0].tableId &&
    J(after.graphs[0].spec.groups) === J(before.graphs[0].spec.groups));
  await capture('standard-palette-applied');
  await openMenu('style');
  ok('Standard palette remains highlighted when reopening Style', await run(`(${button}).classList.contains('selected')`));
  await closeMenu('style');
  const drawn = (await svg()).replace(/pc_\d+/g, 'pc_N');
  await until(`JSON.stringify(JSON.parse(localStorage.getItem('statlab_state'))) === ${J(J(after))}`, 'Standard palette autosave');
  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  await until('!document.querySelector("#modal-restore").hidden', 'Standard palette Restore prompt');
  await click('#restore-yes');
  await until('!!document.querySelector("#graph-canvas svg")', 'restored Standard palette graph');
  ok('Standard palette survives autosave and startup Restore', J(await state()) === J(after) &&
    (await svg()).replace(/pc_\d+/g, 'pc_N') === drawn && J(await barColors()) === J(expected));
};
cases.analysisEdits = async () => {
  await load(); await size(1440, 960); await hasRibbon('bar graph');
  // Error bars, through the Chart options popup.
  await openMenu('chart');
  await setField(field('chart', 'Error bars'), 'sd', 'change');
  ok('Chart popup edits error bars in the project and the figure', (await graph0()).spec.opts.errorType === 'sd' && (await svgTexts()).includes('mean ± SD'));
  await closeMenu('chart');
  // Title, typed for real through the Text popup; typing keeps focus and the popup.
  await openMenu('text');
  await typeInto(field('text', 'Title'), 'Typed title');
  ok('Text popup types the title into the project and the figure', (await graph0()).spec.opts.title === 'Typed title' && (await svgTexts()).includes('Typed title'));
  ok('typing the title keeps focus in its field and the popup open', await run(`document.activeElement === ${field('text', 'Title')}`) && await isOpen('graph-text'));
  await closeMenu('text');
  // The title-size field stays on the ribbon itself and edits through its existing input event.
  await typeInto('document.querySelector("#graph-title-size")', '21');
  ok('ribbon title size edits the existing font option', (await graph0()).spec.opts.fontStyle.titleSize === 21 &&
    await run('document.querySelector("#graph-title-size").closest("#graph-ribbon") !== null && !document.querySelector("#graph-title-size").closest(".ui-popup")'));
  // Y axis: Auto off, then a typed maximum.
  await openMenu('axes');
  await clickExpr(checkRow('axes', 'Auto range'), 'Y Auto range');
  await typeInto(`(${field('axes', 'Y-axis scale', '.range-row')})?.querySelector('input[placeholder="Max"]')`, '50');
  const yAxis = (await graph0()).spec.opts.yAxis;
  ok('Axes popup turns Auto off and sets the Y maximum in project and figure', yAxis.auto === false && yAxis.max === '50' && (await svgTexts()).includes('50'));
  await closeMenu('axes');
  // Palette: a real click on a different palette; the popup's trigger survives the full redraw.
  await openMenu('style');
  await capture('analysis-style-popover-1440x960');
  // D4 made palette entries native buttons; they must keep the gallery's own row style
  // (a div with the same class is the reference), not the browser's grey button face.
  ok('palette buttons keep the gallery row style', await run(`(() => {
    const list = document.querySelector('#graph-style .palette-list'), item = list.querySelector('.palette-item:not(.selected)');
    const ref = document.createElement('div'); ref.className = 'palette-item'; list.append(ref);
    const a = getComputedStyle(item), r = getComputedStyle(ref);
    const same = ['backgroundColor', 'textAlign', 'fontFamily', 'fontSize', 'fontWeight', 'color'].every((k) => a[k] === r[k]) &&
      Math.abs(item.getBoundingClientRect().width - ref.getBoundingClientRect().width) < 0.5;
    ref.remove(); return same;
  })()`));
  const target = await run(`(() => {
    const current = window.StatLab && JSON.parse(window.StatLab.getStateJSON()).graphs[0].spec.opts.paletteId;
    const i = Charts.PALETTES.findIndex((p) => p.id !== current);
    const p = Charts.PALETTES[i];
    return { i, id: p.id, first: Charts.expandPalette(p.colors, 2)[0].toLowerCase() };
  })()`);
  await clickExpr(`document.querySelectorAll('#graph-style .palette-item')[${target.i}]`, 'palette ' + target.id);
  await until(`JSON.parse(window.StatLab.getStateJSON()).graphs[0].spec.opts.paletteId === ${J(target.id)}`, 'palette applied');
  const styled = (await graph0()).spec.opts;
  ok('Style popup applies a palette to the project and the figure', styled.colors[0].toLowerCase() === target.first && (await svg()).toLowerCase().includes(`fill="${target.first}"`));
  ok('palette redraw returns focus to the Style trigger', await run('document.activeElement.id === "graph-style-trigger"') && !(await isOpen('graph-style')));
  ok('palette entries are native buttons', await run('Array.from(document.querySelectorAll(".palette-item")).every((b) => b.tagName === "BUTTON" && b.type === "button")'));
  // Show individual points quick toggle, then a point symbol through Markers.
  ok('Markers is unavailable while a bar chart hides its points', await run('document.querySelector("#graph-markers-trigger").disabled'));
  await click('#graph-points-toggle');
  ok('points icon writes the existing showPoints option and redraws pressed', (await graph0()).spec.opts.showPoints === true &&
    (await svg()).includes('class="data-point"') && await run('document.querySelector("#graph-points-toggle").getAttribute("aria-pressed") === "true" && document.activeElement.id === "graph-points-toggle"'));
  await openMenu('markers');
  await setField(`document.querySelectorAll('#graph-markers .marker-row select')[0]`, 'square', 'change');
  ok('Markers popup sets a series symbol in project and figure', (await graph0()).spec.opts.markers[0] === 'square' &&
    await run('!!document.querySelector(\'#graph-canvas svg rect.data-point[data-pg="0"]\') && !document.querySelector(\'#graph-canvas svg circle.data-point[data-pg="0"]\')'));
  await closeMenu('markers');
  // Comparisons: notation, then the checklist.
  await openMenu('comparisons');
  await setField(field('comparisons', 'Significance labels'), 'pvalue', 'change');
  ok('Comparisons popup changes notation in project and figure', (await graph0()).spec.opts.sigStyle.notation === 'pvalue' && (await svgTexts()).includes('p = 0.01'));
  await clickExpr(`document.querySelector('#graph-comparisons .sig-item input')`, 'comparison checkbox');
  ok('Comparisons checklist hides the bracket in project and figure', (await graph0()).spec.opts.sig[0].on === false && !(await svgTexts()).includes('p = 0.01'));
  await clickExpr(`document.querySelector('#graph-comparisons .sig-item input')`, 'comparison checkbox');
  ok('Comparisons checklist restores the bracket in the project', (await graph0()).spec.opts.sig[0].on === true);
  ok('Comparisons checklist restores the bracket in the figure', (await svgTexts()).includes('p = 0.01'));
  await closeMenu('comparisons');
  // Category order: a real pointer drag between chips in the Order popup.
  await openMenu('order');
  await drag(chip('Category order — drag', 0), chip('Category order — drag', 1));
  await until(`JSON.parse(window.StatLab.getStateJSON()).graphs[0].spec.groups[0].name === 'Treatment'`, 'categories reordered');
  const moved = (await graph0()).spec;
  const xOf = (name) => `Array.from(document.querySelectorAll('#graph-canvas svg text')).find((t) => t.textContent === ${J(name)}).getBoundingClientRect().x`;
  ok('Order popup drag reorders categories, in the table too, and remaps their options', moved.groups.map((g) => g.name).join() === 'Treatment,Control' &&
    J(await run(`window.StatLabApp.tables[0].columns.map((c) => c.name)`)) === J(['Treatment', 'Control']) && moved.opts.markers[1] === 'square' && styled.colors[0] === moved.opts.colors[1]);
  ok('reordered categories are drawn in their new order', await run(`${xOf('Treatment')} < ${xOf('Control')}`));
  // More: Duplicate closes its menu and creates the copy; source stays an icon button.
  ok('graph actions are compact icons with accessible names', await run(`(() => {
    const src = document.querySelector('#graph-source');
    return src.getAttribute('aria-label') === 'Open source data' &&
      ['graph-duplicate','graph-delete'].every((id) => document.getElementById(id).closest('#graph-more') && document.getElementById(id).textContent.trim().length > 2);
  })()`));
  // ⤓ Export: directly right of ∑ Analyze, drawn like it, holding the SVG and PNG exports.
  ok('⤓ Export sits directly right of ∑ Analyze and holds SVG then PNG (not in More)', await run(`(() => {
    const t = document.querySelector('#graph-export-trigger'), a = t && t.closest('.ui-menu').previousElementSibling;
    const items = Array.from(document.querySelectorAll('#graph-export > button')).map((b) => b.id);
    return !!a && a.textContent === '∑ Analyze' && t.textContent === '⤓ Export' && items.join() === 'graph-svg,graph-png' &&
      !document.querySelector('#graph-more #graph-svg, #graph-more #graph-png');
  })()`));
  ok('⤓ Export is the same height, colour, text size and shape as ∑ Analyze', await run(`(() => {
    const t = document.querySelector('#graph-export-trigger'), a = t.closest('.ui-menu').previousElementSibling;
    const rt = t.getBoundingClientRect(), ra = a.getBoundingClientRect(), ct = getComputedStyle(t), ca = getComputedStyle(a);
    return Math.abs(rt.height - ra.height) < 0.5 && Math.abs(rt.top - ra.top) < 0.5 && rt.left > ra.right && rt.left - ra.right < 8 &&
      ['backgroundColor','color','fontSize','fontWeight','paddingTop','paddingLeft','borderRadius','borderTopColor'].every((k) => ct[k] === ca[k]);
  })()`));
  ok('⤓ Export shows its instant tip on hover, and has no native title', await hoverTip('#graph-export-trigger') === 'Export: save this graph as an SVG (vector, editable) or PNG (image) file.' &&
    await run('!document.querySelector("#graph-export-trigger").hasAttribute("title")'));
  await openMenu('export');
  await capture('analysis-export-menu-1440x960');
  ok('the Export menu opens under its button with SVG and PNG visible', await run(`['#graph-svg','#graph-png'].every((s) => document.querySelector(s).checkVisibility())`));
  await closeMenu('export');
  ok('no control shows a native title beside its custom tooltip', await run('document.querySelectorAll("[data-ui-tip][title]").length === 0'));
  const graphs = (await state()).graphs.length;
  await openMenu('more');
  await capture('analysis-more-menu-1440x960');
  await click('#graph-duplicate');
  await until(`JSON.parse(window.StatLab.getStateJSON()).graphs.length === ${graphs + 1}`, 'graph duplicated');
  ok('More → Duplicate copies the graph and leaves no menu open', !(await run('!!document.querySelector(".ui-popup:popover-open")')));
  // An unavailable graph keeps its warning and actions but gets no formatting ribbon.
  const broken = fixture(); broken.graphs[0].spec.unavailable = 'The source column is empty.';
  assert.ok(await run(`window.StatLab.loadStateJSON(${J(J(broken))})`), 'unavailable fixture loads');
  await until('!!document.querySelector(".graph-unavailable")', 'unavailable graph');
  ok('unavailable graph shows its warning, disabled exports and no ribbon', await run(`(() => !document.querySelector('#graph-ribbon') &&
    document.querySelector('.graph-unavailable').checkVisibility() && document.querySelector('#graph-svg').disabled &&
    document.querySelector('#graph-png').disabled)()`));
};
cases.analysisMenuFocus = async () => {
  for (const method of ['keyboard','pointer']) {
    await load(); await size(900,600);
    if(method==='keyboard') {
      await run('document.querySelector("#graph-more-trigger").focus()');
      await key('Enter',13,'\r'); await frames(); await key('Tab',9);
      ok('keyboard enters More at Duplicate', await run('document.activeElement.id === "graph-duplicate"'));
      await key('Enter',13,'\r');
    } else { await openMenu('more'); await click('#graph-duplicate'); }
    ok(method+' Duplicate returns focus to the surviving More trigger', (await state()).graphs.length===2 &&
      await run('document.activeElement.id === "graph-more-trigger" && !document.querySelector(".ui-popup:popover-open")'));
  }
};
cases.analysisActions = async () => {
  await load(); await size(900, 600);
  // Intercept only the final browser download, retaining the real SVG/PNG writers.
  await run(`(() => {
    window.__downloads = [];
    window.__anchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (!this.download) return window.__anchorClick.call(this);
      const item = { name:this.download }; window.__downloads.push(item);
      item.ready = fetch(this.href).then(r=>r.blob()).then(async b=>{
        item.type=b.type; item.bytes=Array.from(new Uint8Array(await b.arrayBuffer()));
      });
    };
  })()`);
  try {
    const before = await state();
    await openMenu('export'); await click('#graph-svg');
    await run('Promise.all(window.__downloads.map(d=>d.ready)).then(()=>null)');
    ok('Export → SVG downloads an actual SVG and dismisses the popup', await run(`(() => {
      const d=window.__downloads[0]; return d?.name==='Graph.svg' && d.type==='image/svg+xml' &&
        new TextDecoder().decode(Uint8Array.from(d.bytes)).includes('<svg') && !document.querySelector('.ui-popup:popover-open');
    })()`));
    await openMenu('export'); await click('#graph-png');
    ok('Export → PNG reaches the browser download', await until('window.__downloads.length === 2', 'PNG download').then(()=>true,()=>false));
    await run('Promise.all(window.__downloads.map(d=>d.ready)).then(()=>null)');
    ok('Export → PNG downloads a real PNG and dismisses the popup', await run(`(() => {
      const d=window.__downloads[1]; return d?.name==='Graph.png' && d.type==='image/png' &&
        d.bytes.slice(0,8).join() === '137,80,78,71,13,10,26,10' && !document.querySelector('.ui-popup:popover-open');
    })()`));
    assert.deepStrictEqual(await state(), before, 'Exports do not edit research data');
    await openMenu('more'); await click('#graph-delete');
    ok('More Delete removes the selected graph without leaving a detached popup', (await state()).graphs.length === 0 &&
      !await run('!!document.querySelector(".ui-popup:popover-open")'));
  } finally {
    await run('HTMLAnchorElement.prototype.click = window.__anchorClick; delete window.__anchorClick; delete window.__downloads; void 0');
  }
  const grouped = fixture();
  grouped.graphs[0].spec = { chartType:'grouped', rowNames:['Day 0','Day 7'], colNames:['WT','Mutant'],
    cells:[[[4,5,6],[7,8,9]],[[6,7,8],[12,13,14]]],
    opts:{title:'Grouped response',sigNote:'No pairwise comparisons were requested.'} };
  await load(grouped); await openMenu('comparisons');
  ok('grouped comparisons note remains readable without pairwise brackets', await run(`(() => {
    const n=document.querySelector('#graph-comparisons .ctrl-note');
    return n?.checkVisibility() && n.textContent === 'No pairwise comparisons were requested.';
  })()`));
  await closeMenu('comparisons');
};
cases.analysisEvidence = async () => {
  for (const [w,h] of [[900,600],[1440,960]]) {
    await load(); await size(w,h);
    await capture(`final-analysis-${w}x${h}`);
    await click('#ui-labels'); await frames();
    await capture(`final-analysis-labels-${w}x${h}`);
    await click('#ui-labels'); await openMenu('style');
    ok('palette popup is anchored and bounded at ' + w, await run(`(() => {
      const p=document.querySelector('#graph-style').getBoundingClientRect(), b=document.querySelector('#graph-style-trigger').getBoundingClientRect();
      return p.x >= 8 && p.y >= 8 && p.right <= innerWidth && p.bottom <= innerHeight && Math.abs(p.top-b.bottom-6)<1;
    })()`));
    await capture(`final-analysis-palette-${w}x${h}`); await closeMenu('style');
    const long = fixture(); long.graphs[0].name = 'A long graph name — '.repeat(16);
    await load(long);
    await run('window.StatLab.setProjectFile("A long project filename — ".repeat(16)+".statlab")');
    ok('long names keep header and graph actions reachable at ' + w, await run(`(() => {
      const p=document.querySelector('#project-file'), s=getComputedStyle(p);
      return p.title.endsWith('.statlab') && s.textOverflow==='ellipsis' && document.documentElement.scrollWidth<=innerWidth &&
        ['#btn-save','#graph-export-trigger','#graph-more-trigger'].every(s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();return e.checkVisibility() && r.right<=innerWidth && e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
    })()`));
    await capture(`final-analysis-long-names-${w}x${h}`);
    await run('window.StatLab.setProjectFile(null)');
    const broken = fixture(); broken.graphs[0].spec.unavailable = 'The source column is empty.';
    assert.ok(await run(`window.StatLab.loadStateJSON(${J(J(broken))})`), 'unavailable fixture loads');
    await until('!!document.querySelector(".graph-unavailable")', 'unavailable graph');
    await openMenu('export');
    ok('unavailable source warning and disabled exports remain visible at ' + w, await run(`(() => {
      const n=document.querySelector('.graph-unavailable'); return n.checkVisibility() && n.textContent.includes('The source column is empty.') &&
        document.querySelector('#graph-svg').disabled && document.querySelector('#graph-png').disabled &&
        document.querySelector('#graph-svg').checkVisibility() && !document.querySelector('#graph-export-trigger').disabled;
    })()`));
    await capture(`final-analysis-unavailable-${w}x${h}`); await closeMenu('export');
  }
};
// Keyboard only: open a ribbon popup, work inside it, leave it, and reach the ribbon title size.
cases.analysisKeyboard = async () => {
  await load(); await size(1440, 960); await hasRibbon('bar graph');
  await run('document.querySelector("#graph-text-trigger").focus()');
  await key('Enter', 13, '\r');
  ok('Enter on a focused ribbon trigger opens its popup', await until(`document.querySelector('#graph-text').matches(':popover-open')`).then(() => true, () => false));
  await frames();
  await key('Tab', 9);
  ok('Tab moves from the trigger into its open popup', await run(`document.activeElement === ${field('text', 'Title')}`));
  await win.webContents.debugger.sendCommand('Input.insertText', { text: 'Keyboard title' });
  ok('keyboard typing in the popup edits the title in project and figure', (await graph0()).spec.opts.title === 'Keyboard title' && (await svgTexts()).includes('Keyboard title'));
  await key('Escape', 27);
  ok('Escape closes the popup and returns focus to its trigger', await until(`!document.querySelector('#graph-text').matches(':popover-open')`).then(() => true, () => false) &&
    await run('document.activeElement.id === "graph-text-trigger"'));
  await key('Tab', 9);
  ok('Tab reaches the ribbon title size, which names itself on focus', await run('document.activeElement.id === "graph-title-size"') && await tipText() === 'Title size (px)');
  const size0 = Number(await run('document.querySelector("#graph-title-size").value'));
  await key('ArrowUp', 38);
  ok('ArrowUp steps the ribbon title size and keeps focus', (await graph0()).spec.opts.fontStyle.titleSize === size0 + 0.5 &&
    await run('document.activeElement.id === "graph-title-size"'));
  await key('Tab', 9);
  ok('Tab continues past the closed Text popup to the Style trigger', await run('document.activeElement.id === "graph-style-trigger"'));
  await key(' ', 32, ' ');
  await until(`document.querySelector('#graph-style').matches(':popover-open')`, 'Style popup opened by Space');
  await frames();
  const paletteId = (await graph0()).spec.opts.paletteId;
  await key('Tab', 9);
  for (let i = 0; i < 6 && await run('document.activeElement.matches("#graph-style .palette-item.selected")'); i++) await key('Tab', 9);
  ok('Tab from the Style trigger reaches an unselected palette button', await run('document.activeElement.matches("#graph-style .palette-item:not(.selected)")'));
  await key('Enter', 13, '\r');
  await until(`JSON.parse(window.StatLab.getStateJSON()).graphs[0].spec.opts.paletteId !== ${J(paletteId ?? null)}`, 'palette applied by keyboard');
  ok('Enter applies the palette and returns focus to the Style trigger', await run('document.activeElement.id === "graph-style-trigger"') && !(await isOpen('graph-style')));
};
// D5 fit contract: px per viewBox unit is min(width / max(FIG_WIDTH, viewBox width), height /
// viewBox height) of the canvas content box, refitted whenever the canvas changes size.
const fit = () => run(`(() => {
  const c = document.querySelector('#graph-canvas'), s = c.querySelector('svg'), cs = getComputedStyle(c), vb = s.viewBox.baseVal;
  const w = c.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const h = c.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const kw = w / Math.max(Charts.FIG_WIDTH, vb.width), kh = h / vb.height, k = Math.min(kw, kh), r = s.getBoundingClientRect();
  return { w, h, by: kw <= kh ? 'width' : 'height', width: r.width, height: r.height,
    fits: Math.abs(r.width - vb.width * k) < 0.5 && Math.abs(r.height - vb.height * k) < 0.5 };
})()`);
cases.analysisFit = async () => {
  // Count live graph observers (test-only wrapper, installed before the graph renders).
  await run(`(() => { const Base = window.ResizeObserver; window.__observers = new Set(); window.__BaseResizeObserver = Base;
    window.ResizeObserver = class extends Base {
      observe(...a) { window.__observers.add(this); return super.observe(...a); }
      disconnect() { window.__observers.delete(this); return super.disconnect(); }
    }; })()`);
  await load(); await size(900, 900); await frames();
  const wide = await fit();
  ok('graph fits its canvas by width at 900 x 900', wide.fits && wide.by === 'width');
  await click('#graph-navigator-toggle'); await frames();
  const collapsed = await fit();
  ok('collapsing the navigator refits the graph to the wider canvas', collapsed.fits && collapsed.w > wide.w + 100 && collapsed.width > wide.width + 1);
  await click('#navigator-expand'); await frames();
  ok('expanding the navigator refits the graph back', (await fit()).fits && Math.abs((await fit()).width - wide.width) < 0.5);
  await size(900, 560); await frames();
  const short = await fit();
  ok('a shorter window refits the graph by height', short.fits && short.by === 'height' && short.height < wide.height - 1);
  await size(1280, 760); await frames();
  const back = await fit();
  ok('a resized window refits the graph to the new canvas', back.fits && Math.abs(back.w - short.w) > 100);
  ok('the graph view keeps one live resize observer', await run('window.__observers.size') === 1);
  await click('#graph-type-dot'); await frames();
  ok('a full graph redraw replaces its resize observer instead of adding one', await run('window.__observers.size') === 1 && (await fit()).fits);
  await click('#nav-tables .nav-item[data-view="data"]');
  await until('!document.querySelector("#graph-canvas")', 'data view');
  ok('leaving the graph view disconnects its resize observer', await run('window.__observers.size') === 0);
  await run('void (window.ResizeObserver = window.__BaseResizeObserver)');
};
// Families created by the app's own analyses (as in tests/analysis.check.js), never hand-written curves.
async function analysedGraph(table, test) {
  const json = J({ tables: [table], results: [], graphs: [], counter: 1, active: { view: 'data', id: table.id } });
  assert.ok(await run(`window.StatLab.loadStateJSON(${J(json)})`), test + ' table loads');
  await run(`Array.from(document.querySelectorAll('.view-actions button')).find((b) => b.textContent.includes('Analyze')).click();
    Array.from(document.querySelectorAll('.test-opt')).find((item) => item.querySelector('.t-name').textContent.startsWith(${J(test)})).click();
    document.querySelector('#analyze-go').click()`);
  const graphId = (await state()).results[0].graphId;
  await run(`document.querySelector('.nav-item[data-view="graph"][data-id="${graphId}"]').click()`);
  await until('!!document.querySelector("#graph-canvas svg")', test + ' graph rendered');
  await hasRibbon(test + ' graph');
}
function table(type, names, rows) {
  const t = new D.DataTable(type);
  t.setColumns(names); t.rows = rows.map((r) => r.map(String)); t.ensureRows(rows.length + 2);
  return t;
}
const inventory = () => run(`(() => {
  const labels = (id) => Array.from(document.querySelectorAll('#' + id + ' .ctrl-group > label, #' + id + ' label.ctrl-row, #' + id + ' label.sig-item'))
    .map((l) => l.textContent.trim()).filter(Boolean);
  const menus = {};
  for (const m of ['chart','axes','text','style','markers','sizes','comparisons','order']) {
    const t = document.querySelector('#graph-' + m + '-trigger');
    menus[m] = !t ? 'missing trigger' : t.disabled ? null : labels('graph-' + m);
  }
  return {
    types: Array.from(document.querySelectorAll('#graph-ribbon [id^="graph-type-"]')).map((b) => b.id.slice(11)),
    pressed: Array.from(document.querySelectorAll('#graph-ribbon [id^="graph-type-"][aria-pressed="true"]')).map((b) => b.id.slice(11)),
    points: !document.querySelector('#graph-points-toggle').disabled, spacing: !document.querySelector('#graph-compact-toggle').disabled,
    menus,
  };
})()`);
const has = (list, ...want) => !!list && want.every((w) => list.includes(w));
async function popupsLeaveProject(name) {
  const before = await state();
  for (const m of ['chart','axes','text','style','markers','sizes','comparisons','order']) {
    if (await run(`!document.querySelector('#graph-${m}-trigger').disabled`)) { await openMenu(m); await closeMenu(m); }
  }
  assert.deepStrictEqual(await state(), before, name + ': opening every popup leaves the project unchanged');
  console.log('PASS', name + ': opening every popup leaves the project unchanged');
}
const keeps = (orig, now) => Object.keys(orig).every((k) => JSON.stringify(orig[k]) === JSON.stringify(now[k]));
const markLabels = { borderPt: 'Bar and box border (pt)', pointPt: 'Point size (pt)', pointBorderPt: 'Point border (pt)',
  errorPt: 'Error bars (pt)', linePt: 'Lines and curves (pt)', axisPt: 'Axes (pt)' };
const markLabelsFor = (...keys) => keys.map((k) => markLabels[k]);
async function editMark(k, value) {
  const expr = field('sizes', markLabels[k], 'input');
  if (value === '') {
    await clickExpr(expr); await run(`(${expr}).select()`); await key('Backspace', 8);
  } else await typeInto(expr, value);
  // These fields commit on change, so use a real blur rather than a synthetic event.
  await key('Tab', 9);
}
cases.analysisFamilies = async () => {
  await size(1440, 960);
  const high = [8, 11, 9, 14, 12, 15, 16, 18], low = [1, 2, 3, 4, 5, 6, 7, 8];
  const yRows = [2.1, 3.9, 6.2, 7.8, 10.1, 12.2, 13.8, 16.1];
  // Analysis owns graph-level sizes, shared with the single-result export path.
  await load();
  let inv = await inventory();
  ok('a bar graph offers border, point size, point border, error bars and axes, and no lines',
    J(inv.menus.sizes) === J(markLabelsFor('borderPt', 'pointPt', 'pointBorderPt', 'errorPt', 'axisPt')));
  const unstyled = await state();
  await size(900, 600); await frames();
  ok('the extra sizes icon fits one ribbon row without overflow at 900', await run(`(() => {
    const ribbon = document.querySelector('#graph-ribbon'), r = ribbon.getBoundingClientRect();
    const buttons = Array.from(ribbon.querySelectorAll(':scope > .ui-icon, :scope > .ui-menu > .ui-icon'));
    return buttons.length > 0 && buttons.every((b) => { const a = b.getBoundingClientRect();
      return a.top === buttons[0].getBoundingClientRect().top && a.left >= r.left && a.right <= r.right &&
        a.bottom <= r.bottom && b.checkVisibility(); }) && document.documentElement.scrollWidth <= innerWidth;
  })()`));
  await run('document.querySelector("#graph-sizes-trigger").focus()'); await key('Enter', 13, '\r'); await frames();
  ok('sizes opens by keyboard with an accessible name and bounded popup', await run(`(() => {
    const t = document.querySelector('#graph-sizes-trigger'), p = document.querySelector('#graph-sizes'), r = p.getBoundingClientRect();
    return t.getAttribute('aria-label') === 'Line and point sizes' && t.getAttribute('aria-controls') === p.id &&
      t.getAttribute('aria-expanded') === 'true' && t.querySelectorAll('svg path').length === 3 && p.matches(':popover-open') &&
      r.left >= 0 && r.top > t.getBoundingClientRect().bottom && r.right <= innerWidth && r.bottom <= innerHeight;
  })()`));
  await key('Tab', 9);
  ok('sizes fields have point ranges, steps, Auto placeholders and keyboard focus', await run(`(() => {
    const keys = ['borderPt','pointPt','pointBorderPt','errorPt','axisPt'];
    const ranges = [['0.25','4','0.25'],['2','14','0.5'],['0.25','3','0.25'],['0.25','4','0.25'],['0.25','4','0.25']];
    return document.activeElement.id === 'graph-mark-borderPt' && keys.every((k, i) => {
      const e = document.getElementById('graph-mark-' + k);
      return e.type === 'number' && e.placeholder === 'Auto' && e.value === '' && e.getAttribute('aria-label') === e.previousElementSibling?.textContent &&
        JSON.stringify([e.min,e.max,e.step]) === JSON.stringify(ranges[i]);
    });
  })()`));
  await capture('analysis-sizes-auto-900x600'); await closeMenu('sizes');
  ok('sizes Escape restores trigger focus without changing project data', await run('document.activeElement.id === "graph-sizes-trigger" && document.querySelector("#graph-sizes-trigger").getAttribute("aria-expanded") === "false"') && J(await state()) === J(unstyled));
  await size(1440, 960); await openMenu('sizes');
  await editMark('axisPt', '2');
  ok('typing 2 in Axes (pt) stores markStyle.axisPt 2 and the drawn axis lines are 2.67 units thick',
    (await graph0()).spec.opts.markStyle?.axisPt === 2 && await drawn(`(() => {
      const axes = Array.from(s.querySelectorAll(':scope > line')).filter((l) =>
        Math.hypot(l.x2.baseVal.value - l.x1.baseVal.value, l.y2.baseVal.value - l.y1.baseVal.value) > 100);
      return axes.length === 2 && axes.every((l) => l.getAttribute('stroke-width') === '2.67');
    })()`));
  await editMark('axisPt', '99');
  ok('typing 99 is clamped to the maximum in project and input', (await graph0()).spec.opts.markStyle?.axisPt === 4 &&
    await run(`${field('sizes', 'Axes (pt)')}.value === '4'`));
  await editMark('axisPt', '-1');
  ok('typing below the minimum is clamped in project and input', (await graph0()).spec.opts.markStyle?.axisPt === 0.25 &&
    await run(`${field('sizes', 'Axes (pt)')}.value === '0.25'`));
  await editMark('axisPt', '1.12');
  ok('size edits use the shared step normalizer', (await graph0()).spec.opts.markStyle?.axisPt === 1 &&
    await run(`${field('sizes', 'Axes (pt)')}.value === '1'`));
  await editMark('borderPt', '1.5'); await editMark('axisPt', '');
  ok('emptying one size removes only its key', J((await graph0()).spec.opts.markStyle) === J({ borderPt: 1.5 }) &&
    await run(`${field('sizes', 'Axes (pt)')}.value === ''`));
  await editMark('borderPt', '');
  ok('removing the last size removes markStyle', !Object.hasOwn((await graph0()).spec.opts, 'markStyle'));
  await closeMenu('sizes'); await click('#graph-points-toggle'); await openMenu('sizes');
  const chosen = { borderPt: 1.5, pointPt: 9, pointBorderPt: 1.5, errorPt: 2.25, axisPt: 2 };
  for (const [k, v] of Object.entries(chosen)) await editMark(k, String(v));
  ok('bar size edits store all five values and redraw borders, points and error bars without changing data',
    J((await graph0()).spec.opts.markStyle) === J(chosen) && J((await state()).tables) === J(unstyled.tables) &&
    J((await graph0()).spec.groups) === J(unstyled.graphs[0].spec.groups) && await drawn(`(() => {
      const bars = Array.from(s.querySelectorAll('g[clip-path] rect[rx="1.5"]')),
        points = Array.from(s.querySelectorAll('circle.data-point')), errors = Array.from(s.querySelectorAll('g[clip-path] line'));
      return bars.length === 2 && bars.every((b) => +b.getAttribute('stroke-width') === 2) &&
        points.length === 6 && points.every((p) => p.getAttribute('r') === '6' && p.getAttribute('stroke-width') === '2') &&
        errors.length > 0 && errors.every((l) => l.getAttribute('stroke-width') === '3');
    })()`));
  const exported = await run('window.StatLab.activeGraphSVG()');
  ok('the SVG that Export uses for one result has the sizes', await run(`(() => {
    const s = new DOMParser().parseFromString(${J(exported)}, 'image/svg+xml').documentElement;
    return s.querySelector('line')?.getAttribute('stroke-width') === '2.67' &&
      +s.querySelector('g[clip-path] rect[rx="1.5"]')?.getAttribute('stroke-width') === 2 && s.querySelector('circle.data-point')?.getAttribute('r') === '6';
  })()`));
  await capture('analysis-sizes-custom-1440x960');
  await click('#graph-mark-reset');
  await openMenu('sizes');
  ok('Reset sizes removes markStyle and empties every field', !Object.hasOwn((await graph0()).spec.opts, 'markStyle') &&
    await run('Array.from(document.querySelectorAll("#graph-sizes input")).length === 5 && Array.from(document.querySelectorAll("#graph-sizes input")).every((e) => e.value === "")'));
  await closeMenu('sizes');
  // A real analysis plus a native spreadsheet edit exercises LINKED_VISUAL_OPTIONS.
  await analysedGraph(table('column', ['High', 'Low'], high.map((v, i) => [v, low[i]])), 'Unpaired t test');
  await openMenu('sizes');
  for (const [k, v] of Object.entries(chosen)) await editMark(k, String(v));
  await closeMenu('sizes');
  const linked = await state();
  await click('#graph-source'); await click('td.dcell[data-r="0"][data-c="0"]');
  await key('9', 57, '9'); await key('9', 57, '9'); await key('Enter', 13);
  const rebuilt = await state();
  ok('the sizes survive re-running the analysis after a data edit', rebuilt.tables[0].rows[0][0] === '99' &&
    rebuilt.graphs[0].spec.groups[0].values[0] === 99 && J(rebuilt.graphs[0].spec.opts.markStyle) === J(chosen) &&
    rebuilt.graphs[0].spec.opts.sig[0].p !== linked.graphs[0].spec.opts.sig[0].p &&
    rebuilt.graphs[0].id === linked.graphs[0].id && rebuilt.graphs[0].tableId === linked.graphs[0].tableId &&
    rebuilt.graphs[0].resultId === linked.graphs[0].resultId && J(rebuilt.results) === J(linked.results));
  await click('.nav-item[data-view="graph"][data-id="' + rebuilt.graphs[0].id + '"]');
  await reopenGraph('Line and point sizes');
  await openMenu('sizes');
  ok('the sizes survive save and reopen in every field', J((await graph0()).spec.opts.markStyle) === J(chosen) &&
    await run(`${J(Object.entries(chosen))}.every(([k, v]) => document.getElementById('graph-mark-' + k).value === String(v))`));
  await closeMenu('sizes');
  // XY (linear regression)
  await analysedGraph(table('xy', ['X', 'Y'], low.map((v, i) => [v, yRows[i]])), 'Linear regression');
  inv = await inventory();
  ok('XY offers point size, point border, lines and axes', J(inv.menus.sizes) === J(markLabelsFor('pointPt', 'pointBorderPt', 'linePt', 'axisPt')));
  ok('XY exposes only its own chart type', inv.types.join() === 'xy' && inv.pressed.join() === 'xy' && !inv.points && !inv.spacing);
  ok('XY keeps axis labels/scales and point symbol/color', has(inv.menus.axes, 'Y-axis label', 'Y-axis scale', 'X-axis label', 'X-axis scale', 'Log scale') &&
    has(inv.menus.markers, 'Point symbol', 'Point color') && has(inv.menus.text, 'Title', 'Axis label size (px)', 'Bold title & axis labels'));
  ok('XY has no palette, comparisons or category order', inv.menus.style === null && inv.menus.comparisons === null && inv.menus.order === null);
  await popupsLeaveProject('XY');
  await capture('analysis-family-xy-1440x960');
  // Survival (Kaplan-Meier from survival rows)
  await analysedGraph(table('survival', ['Time', 'Status', 'Group'], [[5, 1, 'Drug'], [9, 1, 'Drug'], [12, 0, 'Drug'], [14, 1, 'Drug'],
    [3, 1, 'Placebo'], [6, 1, 'Placebo'], [8, 0, 'Placebo'], [10, 1, 'Placebo']]), 'Kaplan-Meier');
  inv = await inventory();
  ok('survival exposes only its own chart type', inv.types.join() === 'survival' && inv.pressed.join() === 'survival' && !inv.points && !inv.spacing);
  ok('a survival graph offers only lines and axes', J(inv.menus.sizes) === J(markLabelsFor('linePt', 'axisPt')));
  await openMenu('sizes'); await editMark('linePt', '3');
  ok('survival line size stores points and redraws both curves', (await graph0()).spec.opts.markStyle?.linePt === 3 &&
    await drawn(`(() => { const curves = Array.from(s.querySelectorAll('g[clip-path] path[fill="none"]'));
      return curves.length === 2 && curves.every((p) => p.getAttribute('stroke-width') === '4'); })()`));
  await closeMenu('sizes');
  ok('survival keeps CI bands, numbers at risk, X axis and curve colors', has(inv.menus.chart, 'Show 95% CI bands', 'Numbers at risk') &&
    has(inv.menus.axes, 'Y-axis label', 'X-axis label', 'X-axis scale') && has(inv.menus.style, 'Color palette', 'Fine-tune colors'));
  await popupsLeaveProject('survival');
  await openMenu('chart');
  await clickExpr(checkRow('chart', 'Show 95% CI bands'), 'Show 95% CI bands');
  ok('survival CI band toggle edits the project from the Chart popup', (await graph0()).spec.opts.showCI === true);
  await closeMenu('chart');
  await capture('analysis-family-survival-1440x960');
  // Paired (paired t test): before–after plus the three column conversions.
  await analysedGraph(table('column', ['High', 'Low'], high.map((v, i) => [v, low[i]])), 'Paired t test');
  inv = await inventory();
  ok('paired exposes before–after, bar, scatter and box', inv.types.join() === 'dot,bar,box,paired' && inv.pressed.join() === 'paired');
  ok('paired offers point size, lines and axes', J(inv.menus.sizes) === J(markLabelsFor('pointPt', 'linePt', 'axisPt')));
  ok('paired keeps title and axis label fields', has(inv.menus.text, 'Title') && has(inv.menus.axes, 'Y-axis label'));
  await popupsLeaveProject('paired');
  const pairedSpec = (await graph0()).spec;
  await click('#graph-type-bar');
  const asBar = (await graph0()).spec;
  ok('paired → bar uses the chart-type mutation and keeps original options', asBar.chartType === 'bar' && keeps(pairedSpec.opts, asBar.opts) &&
    J(asBar.groups) === J(pairedSpec.groups) && await run('document.activeElement.id === "graph-type-bar"'));
  inv = await inventory();
  // Existing restriction: chart types derive from the current type, so a converted
  // paired graph offers the column types only (the original select did the same).
  ok('converted paired graph offers the existing column conversions', inv.types.join() === 'dot,bar,box' && inv.pressed.join() === 'bar');
  // Grouped (two-way ANOVA), then grouped-line.
  const grouped = new D.DataTable('grouped');
  grouped.groupNames = ['WT', 'Mutant']; grouped.nsub = 3; grouped.rowTitles = ['Day 0', 'Day 7'];
  grouped.rows = [['4', '5', '6', '7', '8', '9'], ['6', '7', '8', '12', '13', '14']]; grouped.ensureRows(4);
  await analysedGraph(grouped, 'Two-way ANOVA');
  inv = await inventory();
  ok('grouped exposes grouped bar and line only', inv.types.join() === 'grouped,grouped-line' && inv.pressed.join() === 'grouped' && inv.spacing);
  ok('grouped bars offer the individual points icon', inv.points);
  await click('#graph-points-toggle');
  ok('points icon draws grouped replicates and redraws pressed', (await graph0()).spec.opts.showPoints === true &&
    (await svg()).includes('class="bar-point"') && await run('document.querySelector("#graph-points-toggle").getAttribute("aria-pressed") === "true"'));
  await click('#graph-points-toggle');
  ok('points icon off leaves grouped showPoints unset', !Object.hasOwn((await graph0()).spec.opts, 'showPoints') &&
    !(await svg()).includes('class="bar-point"') && await run('document.querySelector("#graph-points-toggle").getAttribute("aria-pressed") === "false"'));
  ok('grouped bars offer border, error bars and axes', J(inv.menus.sizes) === J(markLabelsFor('borderPt', 'errorPt', 'axisPt')));
  ok('grouped keeps errors, legend, palette, border, comparisons, row and series order', has(inv.menus.chart, 'Error bars', 'Legend position') &&
    has(inv.menus.style, 'Color palette', 'Fine-tune colors', 'Bar border', 'Custom border color', 'Bold border') &&
    !!inv.menus.comparisons && inv.menus.comparisons.length > 0 && has(inv.menus.order, 'Row order — drag', 'Series order — drag'));
  await popupsLeaveProject('grouped');
  await capture('analysis-family-grouped-1440x960');
  const groupedSpec = (await graph0()).spec;
  await openMenu('order');
  await drag(chip('Row order — drag', 0), chip('Row order — drag', 1));
  await until(`JSON.parse(window.StatLab.getStateJSON()).graphs[0].spec.rowNames[0] === 'Day 7'`, 'rows reordered');
  const rowsMoved = (await graph0()).spec;
  ok('Order popup drag reorders grouped rows with their cells', rowsMoved.rowNames.join() === 'Day 7,Day 0' && J(rowsMoved.cells[0]) === J(groupedSpec.cells[1]) &&
    await run(`(() => { const x = (n) => Array.from(document.querySelectorAll('#graph-canvas svg text')).find((t) => t.textContent === n).getBoundingClientRect().x; return x('Day 7') < x('Day 0'); })()`));
  const beforeLine = (await graph0()).spec;
  await click('#graph-type-grouped-line');
  const asLine = (await graph0()).spec;
  ok('grouped → line keeps every original option and focus', asLine.chartType === 'grouped-line' && keeps(beforeLine.opts, asLine.opts) &&
    await run('document.activeElement.id === "graph-type-grouped-line"'));
  inv = await inventory();
  ok('grouped lines offer point size, point border, errors, lines and axes', J(inv.menus.sizes) === J(markLabelsFor('pointPt', 'pointBorderPt', 'errorPt', 'linePt', 'axisPt')));
  ok('grouped-line exposes grouped bar and line only, without bar-only controls', inv.types.join() === 'grouped,grouped-line' && inv.pressed.join() === 'grouped-line' &&
    !inv.spacing && has(inv.menus.chart, 'Error bars', 'Legend position') && has(inv.menus.style, 'Color palette') && !inv.menus.style.includes('Bar border') &&
    inv.menus.comparisons === null && has(inv.menus.order, 'Row order — drag', 'Series order — drag'));
  await popupsLeaveProject('grouped-line');
  // Column families: box keeps width/spread and its Auto checkbox.
  await load();
  await click('#graph-type-box');
  inv = await inventory();
  ok('box offers border, outlier size and border, error bars and axes', J(inv.menus.sizes) === J(markLabelsFor('borderPt', 'pointPt', 'pointBorderPt', 'errorPt', 'axisPt')));
  ok('box keeps width Auto, spacing, palette, comparisons and category order', has(inv.menus.chart, 'Box width', 'Auto width') && inv.spacing &&
    has(inv.menus.style, 'Color palette') && has(inv.menus.comparisons, 'Comparisons shown', 'Significance labels', 'Significance color', 'Text size (px)', 'Bold labels', 'Show connecting bracket') &&
    has(inv.menus.order, 'Category order — drag') && inv.menus.markers === null);
  await click('#graph-type-dot');
  inv = await inventory();
  ok('scatter offers point size, point border, errors and axes', J(inv.menus.sizes) === J(markLabelsFor('pointPt', 'pointBorderPt', 'errorPt', 'axisPt')));
  ok('scatter keeps point spread, error bars and series symbols', has(inv.menus.chart, 'Error bars', 'Point spread', 'Auto width') && has(inv.menus.markers, 'Point symbols'));
};
// D sign-off: presence inventories above are not edit coverage. Exercise the remaining
// native controls, checking their stored options AND the graph they actually redraw.
const drawn = (source) => run(`(() => { const s = document.querySelector('#graph-canvas svg'); return ${source}; })()`);
const textNode = (text) => `Array.from(s.querySelectorAll('text')).find((t) => t.textContent === ${J(text)})`;
const axisField = (dim, selector) => `(${field('axes', dim + '-axis scale', '.axis-ctrls')})?.querySelector(${J(selector)})`;
const axisCheck = (dim, label) => `(Array.from((${field('axes', dim + '-axis scale', '.axis-ctrls')})?.querySelectorAll('label') || [])
  .find((l) => l.textContent.trim() === ${J(label)})?.querySelector('input'))`;
async function reopenGraph(name) {
  const before = await state(), prior = await run('window.StatLab.activeGraphSVG()');
  const normalize = (value) => value.replace(/pc_\d+/g, 'pc_ID');
  ok(name + ': edits reach autosave', await until(`JSON.stringify(JSON.parse(localStorage.getItem('statlab_state'))) === ${J(J(before))}`,
    name + ' autosave').then(() => true, () => false));
  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  ok(name + ': reopening offers Restore', await run('!document.querySelector("#modal-restore").hidden'));
  await click('#restore-yes');
  await until('!!document.querySelector("#graph-canvas svg")', name + ' restored graph');
  ok(name + ': save/reopen keeps the complete project and graph', J(await state()) === J(before) &&
    normalize(await run('window.StatLab.activeGraphSVG()')) === normalize(prior));
}
cases.analysisTypography = async () => {
  await load(); await size(1440, 960);
  await openMenu('axes');
  await typeInto(field('axes', 'Y-axis label'), 'Measured response');
  ok('Y label edit reaches project and SVG', (await graph0()).spec.opts.yLabel === 'Measured response' && (await svgTexts()).includes('Measured response'));
  await closeMenu('axes'); await openMenu('text');
  await typeInto(field('text', 'Axis label size (px)'), '18');
  ok('Axis font size reaches project and SVG', (await graph0()).spec.opts.fontStyle.labelSize === 18 &&
    await drawn(`${textNode('Measured response')}?.getAttribute('font-size') === '18' && ${textNode('Control')}?.getAttribute('font-size') === '17.5'`));
  await clickExpr(checkRow('text', 'Bold title & axis labels'));
  ok('Typography bold off reaches project and SVG', (await graph0()).spec.opts.fontStyle.bold === false &&
    await drawn(`${textNode('Response')}?.getAttribute('font-weight') === '400' && ${textNode('Measured response')}?.getAttribute('font-weight') === '400'`));
  await clickExpr(checkRow('text', 'Bold title & axis labels'));
  ok('Typography bold on reaches project and SVG', (await graph0()).spec.opts.fontStyle.bold === true &&
    await drawn(`${textNode('Response')}?.getAttribute('font-weight') === '650' && ${textNode('Measured response')}?.getAttribute('font-weight') === '600'`));
  // Font: Arial unless chosen; Arial is stored as no setting; a chosen font survives save and reopen.
  await capture('analysis-font-default');
  const rootFont = () => drawn('s.getAttribute("font-family")');
  ok('Graphs are drawn in Arial by default, and the Font menu says so', await rootFont() === 'Arial, Helvetica, sans-serif' &&
    await run(`${field('text', 'Font')}?.value === 'Arial'`) && !('family' in ((await graph0()).spec.opts.fontStyle || {})));
  await setField(field('text', 'Font'), 'Georgia', 'change');
  ok('Choosing Georgia reaches project and SVG', (await graph0()).spec.opts.fontStyle.family === 'Georgia' && await rootFont() === 'Georgia, serif');
  await capture('analysis-font-georgia');
  await setField(field('text', 'Font'), 'Arial', 'change');
  ok('Choosing Arial again stores no font setting', !('family' in (await graph0()).spec.opts.fontStyle) && await rootFont() === 'Arial, Helvetica, sans-serif');
  await setField(field('text', 'Font'), 'Verdana', 'change');
  ok('Choosing Verdana reaches project and SVG', (await graph0()).spec.opts.fontStyle.family === 'Verdana' && await rootFont() === 'Verdana, Geneva, sans-serif');
  await closeMenu('text');
  await typeInto('document.querySelector("#graph-title-size")', '23');
  ok('Title font size reaches project and SVG', (await graph0()).spec.opts.fontStyle.titleSize === 23 &&
    await drawn(`${textNode('Response')}?.getAttribute('font-size') === '23'`));
  await reopenGraph('Typography');
};
async function editAxis(dim) {
  await openMenu('axes');
  await clickExpr(axisCheck(dim, 'Auto range'));
  await typeInto(axisField(dim, 'input[placeholder="Min"]'), '1');
  await typeInto(axisField(dim, 'input[placeholder="Max"]'), '100');
  await typeInto(axisField(dim, '.axis-step input'), '25');
  const opts = () => graph0().then((g) => g.spec.opts[dim.toLowerCase() + 'Axis']);
  const ticks = `Array.from(s.querySelectorAll('text')).filter((t) => t.getAttribute('fill') === '#5b6b7b' &&
    t.getAttribute('text-anchor') === '${dim === 'Y' ? 'end' : 'middle'}').map((t) => t.textContent)`;
  ok(dim + ' manual range and interval reach project and SVG', J(await opts()) === J({ auto: false, min: '1', max: '100', log: false, sci: false, step: '25' }) &&
    await drawn(`['25','50','75','100'].every((v) => Array.from(s.querySelectorAll('text')).some((t) => t.textContent === v &&
      ${dim === 'Y' ? "t.getAttribute('text-anchor') === 'end' && t.getAttribute('fill') === '#5b6b7b'" : "t.getAttribute('text-anchor') === 'middle' && t.getAttribute('fill') === '#5b6b7b'"}))`));
  await clickExpr(axisCheck(dim, 'Scientific notation'));
  ok(dim + ' scientific notation reaches project and SVG', (await opts()).sci === true && await drawn(`(${ticks}).includes('1.0e+2')`));
  await clickExpr(axisCheck(dim, 'Scientific notation'));
  ok(dim + ' scientific notation off restores plain ticks', (await opts()).sci === false &&
    await drawn(`(${ticks}).includes('100') && !(${ticks}).includes('1.0e+2')`));
  await clickExpr(axisCheck(dim, 'Log scale'));
  ok(dim + ' log scale reaches project and SVG', (await opts()).log === true && await drawn(`JSON.stringify(${ticks}) === '["1","10","100"]'`));
  await closeMenu('axes'); await reopenGraph(dim + ' manual axis'); await openMenu('axes');
  await clickExpr(axisCheck(dim, 'Log scale'));
  ok(dim + ' log scale off restores linear interval ticks', (await opts()).log === false &&
    await drawn(`JSON.stringify(${ticks}) === '["25","50","75","100"]'`));
  await clickExpr(axisCheck(dim, 'Auto range'));
  ok(dim + ' Auto range restores fitted ticks without discarding manual entries', (await opts()).auto === true && (await opts()).min === '1' &&
    (await opts()).max === '100' && await drawn(`!${textNode('100')}`) && await run(`!(${axisField(dim, 'input[placeholder="Min"]')}).checkVisibility()`));
  await closeMenu('axes');
}
cases.analysisAxisEdits = async () => {
  await load(); await size(1440, 960); await editAxis('Y');
  await analysedGraph(table('xy', ['X', 'Y'], [[1, 2.1], [2, 3.9], [3, 6.2], [4, 7.8], [5, 10.1], [6, 12.2]]), 'Linear regression');
  await openMenu('axes');
  await typeInto(field('axes', 'X-axis label'), 'Dose');
  ok('X label edit reaches project and SVG', (await graph0()).spec.opts.xLabel === 'Dose' && (await svgTexts()).includes('Dose'));
  await closeMenu('axes'); await editAxis('X');
  await reopenGraph('Axes');
};
cases.analysisStyleEdits = async () => {
  await load(); await size(1440, 960); await openMenu('style');
  await setField(field('style', 'Fine-tune colors', 'input'), '#ab1234', 'input');
  const bar = 's.querySelector(\'rect[rx="1.5"]\')';
  ok('Fine-tune series color reaches project and SVG', (await graph0()).spec.opts.colors[0] === '#ab1234' && (await graph0()).spec.opts.paletteId === null &&
    await drawn(`${bar}?.getAttribute('fill') === '#ab1234' && ${bar}?.getAttribute('stroke') === '#ab1234'`));
  await clickExpr(checkRow('style', 'Custom border color'));
  ok('Custom border enable reaches project and SVG', (await graph0()).spec.opts.barBorder.color === '#1c2733' && await drawn(`${bar}?.getAttribute('stroke') === '#1c2733'`));
  await setField(field('style', 'Bar border', 'input[type="color"]'), '#345abc', 'input');
  ok('Border color edit reaches project and SVG', (await graph0()).spec.opts.barBorder.color === '#345abc' && await drawn(`${bar}?.getAttribute('stroke') === '#345abc'`));
  await clickExpr(checkRow('style', 'Bold border'));
  ok('Bold border on reaches project and SVG', (await graph0()).spec.opts.barBorder.bold === true && await drawn(`${bar}?.getAttribute('stroke-width') === '2.64'`));
  await closeMenu('style'); await reopenGraph('Custom border'); await openMenu('style');
  await clickExpr(checkRow('style', 'Bold border'));
  ok('Bold border off reaches project and SVG', (await graph0()).spec.opts.barBorder.bold === false && await drawn(`${bar}?.getAttribute('stroke-width') === '1.20'`));
  await clickExpr(checkRow('style', 'Custom border color'));
  ok('Custom border disable restores fill-matched strokes', (await graph0()).spec.opts.barBorder.color === null &&
    await drawn(`${bar}?.getAttribute('stroke') === '#ab1234'`) && !await run(`(${field('style', 'Bar border', 'input[type="color"]')}).checkVisibility()`));
  await closeMenu('style'); await reopenGraph('Style');
};
cases.analysisComparisonEdits = async () => {
  await load(); await size(1440, 960); await openMenu('comparisons');
  await setField(field('comparisons', 'Significance labels'), 'psummary', 'change');
  ok('Threshold notation reaches project and SVG', (await graph0()).spec.opts.sigStyle.notation === 'psummary' && (await svgTexts()).includes('p < 0.05'));
  await setField(field('comparisons', 'Significance labels'), 'stars', 'change');
  ok('Star notation reaches project and SVG', (await graph0()).spec.opts.sigStyle.notation === 'stars' && (await svgTexts()).includes('*'));
  await setField(field('comparisons', 'Significance color', 'input'), '#ab3456', 'input');
  ok('Comparison color reaches project and SVG', (await graph0()).spec.opts.sigStyle.color === '#ab3456' &&
    await drawn(`${textNode('*')}?.getAttribute('fill') === '#ab3456' && !!s.querySelector('path[stroke="#ab3456"]')`));
  await typeInto(field('comparisons', 'Text size (px)'), '19');
  ok('Comparison size reaches project and SVG', (await graph0()).spec.opts.sigStyle.fontSize === 19 && await drawn(`${textNode('*')}?.getAttribute('font-size') === '19'`));
  for (const [value, weight] of [[false, '400'], [true, '600']]) {
    await clickExpr(checkRow('comparisons', 'Bold labels'));
    ok('Comparison bold ' + value + ' reaches project and SVG', (await graph0()).spec.opts.sigStyle.bold === value && await drawn(`${textNode('*')}?.getAttribute('font-weight') === '${weight}'`));
  }
  await typeInto(field('comparisons', 'Bracket thickness'), '2.7');
  ok('Bracket thickness reaches project and SVG', (await graph0()).spec.opts.sigStyle.lineWidth === 2.7 && await drawn(`s.querySelector('path[stroke="#ab3456"]')?.getAttribute('stroke-width') === '2.7'`));
  await clickExpr(checkRow('comparisons', 'Show connecting bracket'));
  ok('Bracket off hides only line and thickness control', (await graph0()).spec.opts.sigStyle.showLine === false &&
    await drawn(`!s.querySelector('path[stroke="#ab3456"]') && !!${textNode('*')}`) && !await run(`(${field('comparisons', 'Bracket thickness')}).checkVisibility()`));
  await clickExpr(checkRow('comparisons', 'Show connecting bracket'));
  ok('Bracket on restores line and thickness control', (await graph0()).spec.opts.sigStyle.showLine === true &&
    await drawn(`s.querySelector('path[stroke="#ab3456"]')?.getAttribute('stroke-width') === '2.7'`) && await run(`(${field('comparisons', 'Bracket thickness')}).checkVisibility()`));
  await closeMenu('comparisons'); await reopenGraph('Comparisons');
};
cases.analysisWidthEdits = async () => {
  await size(1440, 960);
  for (const [type, label, measure] of [
    ['bar', 'Bar width', `+s.querySelector('rect[rx="1.5"]').getAttribute('width')`],
    ['box', 'Box width', `+s.querySelector('rect[fill-opacity="0.18"]').getAttribute('width')`],
    ['dot', 'Point spread', `(() => { const l = s.querySelector('line[stroke-width="2"]'); return +l.getAttribute('x2') - +l.getAttribute('x1'); })()`],
  ]) {
    await load(); if (type !== 'bar') await click('#graph-type-' + type);
    const initial = await drawn(measure);
    await openMenu('chart'); await clickExpr(checkRow('chart', 'Auto width'));
    await setField(field('chart', label, 'input[type="range"]'), '0.9', 'input');
    const wide = await drawn(measure);
    ok(type + ' width slider reaches project and SVG', (await graph0()).spec.opts.barWidth === 0.9 && wide > initial &&
      await run(`(${field('chart', label, '.width-readout')}).textContent === '90%'`));
    await setField(field('chart', label, 'input[type="range"]'), '0.2', 'input');
    ok(type + ' width slider narrows the drawn mark', (await graph0()).spec.opts.barWidth === 0.2 && await drawn(measure) < wide);
    await closeMenu('chart'); await reopenGraph(type + ' manual width'); await openMenu('chart');
    await clickExpr(checkRow('chart', 'Auto width'));
    ok(type + ' Auto width removes override and restores the drawn width', !Object.hasOwn((await graph0()).spec.opts, 'barWidth') &&
      Math.abs(await drawn(measure) - initial) < 0.001 && !await run(`(${field('chart', label, 'input[type="range"]')}).checkVisibility()`));
    await closeMenu('chart'); await reopenGraph(type + ' width');
  }
};
async function doublePoint() {
  await frames();
  // The point menu's hit test uses SVG coordinates; send a genuine double-click at
  // the first point's centre, not at a synthetic menu or a hand-written option.
  const point = await run(`(() => { const p = document.querySelector('#graph-canvas .data-point[data-pg="0"][data-pi="0"]');
    const s = p.ownerSVGElement, q = new DOMPoint(+p.dataset.px, +p.dataset.py).matrixTransform(s.getScreenCTM()); return {x:q.x,y:q.y}; })()`);
  for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) {
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, button:'left', clickCount, ...point });
  }
}
cases.analysisPointEdits = async () => {
  await load(); await size(1440, 960); await click('#graph-type-dot'); await doublePoint();
  ok('Point double-click opens the existing symbol menu', await run('!!document.querySelector("#pt-menu")'));
  await click('#pt-menu button[title="■ Square"]');
  ok('Per-point symbol reaches project and SVG', (await graph0()).spec.opts.pointMarkers?.['0:0'] === 'square' &&
    await drawn(`!!s.querySelector('rect.data-point[data-pg="0"][data-pi="0"]') && !!s.querySelector('circle.data-point[data-pg="0"][data-pi="1"]')`));
  await reopenGraph('Custom point');
  await openMenu('order'); await drag(chip('Category order — drag', 0), chip('Category order — drag', 1));
  ok('Category drag remaps custom point symbols', (await graph0()).spec.opts.pointMarkers?.['1:0'] === 'square' &&
    !Object.hasOwn((await graph0()).spec.opts.pointMarkers, '0:0') && await drawn(`!!s.querySelector('rect.data-point[data-pg="1"][data-pi="0"]')`));
  await openMenu('order'); await drag(chip('Category order — drag', 0), chip('Category order — drag', 1));
  ok('Reverse category drag restores the custom point before reset', (await graph0()).spec.opts.pointMarkers?.['0:0'] === 'square' &&
    !Object.hasOwn((await graph0()).spec.opts.pointMarkers, '1:0') && await drawn(`!!s.querySelector('rect.data-point[data-pg="0"][data-pi="0"]')`));
  await doublePoint(); await click('#pt-menu .pt-reset');
  ok('Single-point reset restores the series symbol', !Object.hasOwn((await graph0()).spec.opts.pointMarkers, '0:0') &&
    await drawn(`!!s.querySelector('circle.data-point[data-pg="0"][data-pi="0"]')`));
  await doublePoint();
  ok('Reset point can be customized again', await run('!!document.querySelector("#pt-menu")'));
  await click('#pt-menu button[title="■ Square"]');
  await capture('analysis-point-recustomized-1440x960');
  ok('Re-customizing a reset point changes its stored and drawn symbol', (await graph0()).spec.opts.pointMarkers?.['0:0'] === 'square' &&
    await drawn(`!!s.querySelector('rect.data-point[data-pg="0"][data-pi="0"]')`));
  await openMenu('markers'); await click('#graph-markers .ctrl-link');
  ok('Clear custom symbols reaches project and SVG', J((await graph0()).spec.opts.pointMarkers) === '{}' &&
    await drawn(`!!s.querySelector('circle.data-point[data-pg="0"][data-pi="0"]') && !s.querySelector('rect.data-point')`) &&
    !await run('!!document.querySelector("#graph-markers .ctrl-link")'));
  const beforeDismiss = await state();
  await doublePoint(); await key('Escape', 27);
  ok('Point menu Escape dismisses without changing research state', !await run('!!document.querySelector("#pt-menu")') && J(await state()) === J(beforeDismiss));
  await doublePoint(); await click('#graph-fit');
  ok('Point menu outside click dismisses without changing research state', !await run('!!document.querySelector("#pt-menu")') && J(await state()) === J(beforeDismiss));
  await reopenGraph('Point symbols');
  await analysedGraph(table('xy', ['X', 'Y'], [[1, 2.1], [2, 3.9], [3, 6.2], [4, 7.8]]), 'Linear regression');
  await openMenu('markers'); await setField(field('markers', 'Point symbol'), 'square', 'change');
  ok('XY symbol reaches project and SVG', (await graph0()).spec.opts.marker === 'square' && await drawn(`s.querySelectorAll('rect.data-point').length === 4 && !s.querySelector('circle.data-point')`));
  await setField(field('markers', 'Point color', 'input'), '#cd1234', 'input');
  ok('XY point color reaches project and SVG', (await graph0()).spec.opts.pointColor === '#cd1234' &&
    await drawn(`s.querySelectorAll('rect.data-point[fill="#cd1234"][stroke="#cd1234"]').length === 4`));
  await closeMenu('markers'); await reopenGraph('XY markers');
  await openMenu('markers'); await setField(field('markers', 'Point symbol'), 'circle', 'change');
  ok('XY symbol changes back to circles', (await graph0()).spec.opts.marker === 'circle' &&
    await drawn(`s.querySelectorAll('circle.data-point').length === 4 && !s.querySelector('rect.data-point')`));
  await setField(field('markers', 'Point color', 'input'), '#2563eb', 'input');
  ok('XY point color changes back to blue', (await graph0()).spec.opts.pointColor === '#2563eb' &&
    await drawn(`s.querySelectorAll('circle.data-point[fill="#2563eb"][stroke="#2563eb"]').length === 4`));
  await closeMenu('markers');
};
const researchState = async () => {
  const { tables, results, graphs } = await state();
  return J({ tables, results, links: graphs.map(({ id, name, tableId, resultId }) => ({ id, name, tableId, resultId })) });
};
// Measure the actual clipped error segments, independent of the caption. Bar
// whiskers use two halves at the same x; sum those before comparing spans.
const errorGeometry = () => drawn(`(() => {
  const lines = Array.from(s.querySelectorAll('g[clip-path] line')).filter((l) =>
    l.getAttribute('x1') === l.getAttribute('x2') && l.getAttribute('y1') !== l.getAttribute('y2'));
  const byX = new Map();
  lines.forEach((l) => { const x = l.getAttribute('x1'); byX.set(x, (byX.get(x) || 0) + Math.abs(+l.getAttribute('y2') - +l.getAttribute('y1'))); });
  return { count: lines.length, span: Math.max(0, ...byX.values()) / +s.querySelector('clipPath rect').getAttribute('height') };
})()`);
async function fixedErrorRange() {
  await openMenu('axes'); await clickExpr(axisCheck('Y', 'Auto range'));
  await typeInto(axisField('Y', 'input[placeholder="Min"]'), '0');
  await typeInto(axisField('Y', 'input[placeholder="Max"]'), '50');
  await closeMenu('axes');
}
cases.analysisGroupedEdits = async () => {
  await size(1440, 960);
  const grouped = new D.DataTable('grouped');
  grouped.groupNames = ['WT', 'Mutant']; grouped.nsub = 3; grouped.rowTitles = ['Day 0', 'Day 7'];
  grouped.rows = [['4','5','6','7','8','9'], ['6','7','8','12','13','14']]; grouped.ensureRows(4);
  await analysedGraph(grouped, 'Two-way ANOVA');
  await fixedErrorRange();
  const original = (await graph0()).spec;
  ok('Grouped fixture has real cell comparisons to remap', original.opts.sig.length > 0 && original.opts.sig.some((s) => s.on) &&
    await drawn(`!!s.querySelector('path.sig-annotation')`));
  // The same comparisons, each with its P value (equal to rounding: the sums run in another order). A comparison is
  // its row and its two groups, named in the table's order ("Day 7: WT vs Mutant" becomes "Day 7: Mutant vs WT").
  const pairKey = (name) => { const m = /^(.*: )?(.+) vs (.+)$/.exec(name); return m ? (m[1] || '') + [m[2], m[3]].sort().join(' | ') : name; };
  const was = (spec, s) => spec.opts.sig.find((x) => pairKey(x.name) === pairKey(s.name));
  const sameBrackets = (a, b) => a.opts.sig.length === b.opts.sig.length && a.opts.sig.every((s) => { const o = was(b, s); return !!o && s.on === o.on && Math.abs(s.p - o.p) <= 1e-9 * (1 + Math.abs(o.p)); });
  const ends = (spec, s) => [spec.colNames[s.ja], spec.colNames[s.jb]].sort().join();
  await openMenu('order'); await drag(chip('Row order — drag', 0), chip('Row order — drag', 1));
  const rows = (await graph0()).spec;
  ok('Grouped row drag moves the rows in the table too and remaps both comparison endpoints', rows.rowNames.join() === 'Day 7,Day 0' && J(rows.cells) === J([...original.cells].reverse()) &&
    J((await state()).tables[0].rowTitles.slice(0, 2)) === J(['Day 7', 'Day 0']) && sameBrackets(rows, original) &&
    rows.opts.sig.every((s) => s.ca === 1 - was(original, s).ca && s.cb === 1 - was(original, s).cb) &&
    await drawn(`Array.from(s.querySelectorAll('text')).filter((t) => ['Day 0','Day 7'].includes(t.textContent)).map((t) => t.textContent).join() === 'Day 7,Day 0'`));
  const research = await researchState(); // the table now holds the dragged row order
  for (const type of ['grouped', 'grouped-line']) {
    if (type === 'grouped-line') await click('#graph-type-grouped-line');
    await openMenu('chart');
    for (const pos of ['left', 'top', 'bottom', 'right']) {
      await setField(field('chart', 'Legend position'), pos, 'change');
      ok(type + ' legend ' + pos + ' reaches project and SVG', (await graph0()).spec.opts.legendPosition === pos &&
        await drawn(`s.querySelector('.chart-legend')?.dataset.position === '${pos}' && Array.from(s.querySelectorAll('.chart-legend text')).map((t) => t.textContent).join() === 'WT,Mutant'`));
    }
    await setField(field('chart', 'Error bars'), 'none', 'change');
    ok(type + ' errors off reach project and SVG', (await graph0()).spec.opts.errorType === 'none' &&
      await drawn(`!s.querySelector('g[clip-path] line[stroke-width="1.2"]')`));
    await setField(field('chart', 'Error bars'), 'sd', 'change');
    const sdGeometry = await errorGeometry();
    ok(type + ' SD errors reach project and SVG', (await graph0()).spec.opts.errorType === 'sd' &&
      await drawn(`!!s.querySelector('g[clip-path] line[stroke-width="1.2"]')`));
    await setField(field('chart', 'Error bars'), 'ci95', 'change');
    const ciGeometry = await errorGeometry();
    ok(type + ' CI errors reach project and SVG', (await graph0()).spec.opts.errorType === 'ci95' && (await svgTexts()).includes('mean ± 95% CI') &&
      ciGeometry.count === 4 && ciGeometry.span > sdGeometry.span && sdGeometry.span > 0);
    await closeMenu('chart');
    const before = (await graph0()).spec;
    await openMenu('order'); await drag(chip('Series order — drag', 0), chip('Series order — drag', 1));
    const moved = (await graph0()).spec;
    ok(type + ' series drag moves the column groups in the table too and remaps cells colors and comparisons', moved.colNames.join() === 'Mutant,WT' &&
      J((await state()).tables[0].groupNames) === J(['Mutant', 'WT']) &&
      moved.cells.every((row, i) => J(row) === J([before.cells[i][1], before.cells[i][0]])) && J(moved.opts.colors) === J([...before.opts.colors].reverse()) &&
      before.opts.sig.length > 0 && sameBrackets(moved, before) && moved.opts.sig.every((s) => ends(moved, s) === ends(before, was(before, s))) &&
      await drawn(`Array.from(s.querySelectorAll('.chart-legend text')).map((t) => t.textContent).join() === 'Mutant,WT'`));
    await reopenGraph(type + ' edits');
    // Return to the original series order for the next family, through the same UI.
    await openMenu('order'); await drag(chip('Series order — drag', 0), chip('Series order — drag', 1));
    const sorted = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));
    ok(type + ' reverse series drag restores the original specification', sorted((await graph0()).spec) === sorted(before) &&
      await researchState() === research && await drawn(`Array.from(s.querySelectorAll('.chart-legend text')).map((t) => t.textContent).join() === 'WT,Mutant'`));
  }
};
cases.analysisSurvivalEdits = async () => {
  await size(1440, 960);
  await analysedGraph(table('survival', ['Time', 'Status', 'Group'], [[5,1,'Drug'], [9,1,'Drug'], [12,0,'Drug'], [14,1,'Drug'],
    [3,1,'Placebo'], [6,1,'Placebo'], [8,0,'Placebo'], [10,1,'Placebo']]), 'Kaplan-Meier');
  await openMenu('chart');
  for (const value of [true, false]) {
    await clickExpr(checkRow('chart', 'Show 95% CI bands'));
    ok('Survival CI ' + value + ' reaches project and SVG', (await graph0()).spec.opts.showCI === value &&
      await drawn(`s.querySelectorAll('path[fill-opacity="0.1"]').length === ${value ? 2 : 0}`));
  }
  for (const value of [false, true]) {
    await clickExpr(checkRow('chart', 'Numbers at risk'));
    ok('Survival at-risk ' + value + ' reaches project and SVG', (await graph0()).spec.opts.atRisk === value && (await svgTexts()).includes('At risk') === value);
  }
  await closeMenu('chart'); await reopenGraph('Survival');
};
cases.analysisErrorEdits = async () => {
  await size(1440, 960);
  for (const type of ['bar', 'dot']) {
    await load(); if (type === 'dot') await click('#graph-type-dot');
    await fixedErrorRange();
    await openMenu('chart');
    const geometry = {};
    for (const [value, text] of [['none','mean'], ['ci95','mean ± 95% CI'], ['sd','mean ± SD'], ['sem','mean ± SEM']]) {
      await setField(field('chart', 'Error bars'), value, 'change');
      geometry[value] = await errorGeometry();
      const current = geometry[value];
      const marks = value === 'none' ? current.count === 0 : current.count === (type === 'bar' ? 4 : 2) && current.span > 0;
      const extent = value === 'sd' ? current.span < geometry.ci95.span : value === 'sem' ? current.span < geometry.sd.span : true;
      ok(type + ' error ' + value + ' reaches project and SVG', (await graph0()).spec.opts.errorType === value &&
        (await svgTexts()).includes(text) && marks && extent);
    }
    await closeMenu('chart'); await reopenGraph(type + ' errors');
  }
};
cases.analysisPairedEdits = async () => {
  await size(1440, 960);
  await analysedGraph(table('column', ['Before', 'After'], [[8,1], [11,2], [9,3], [14,4], [12,5], [15,6]]), 'Paired t test');
  const research = await researchState();
  await openMenu('text'); await typeInto(field('text', 'Title'), 'Paired response');
  ok('Paired title edit reaches project and SVG', (await graph0()).spec.opts.title === 'Paired response' && (await svgTexts()).includes('Paired response'));
  await clickExpr(checkRow('text', 'Bold title & axis labels'));
  ok('Paired typography edit reaches project and SVG', (await graph0()).spec.opts.fontStyle.bold === false &&
    await drawn(`${textNode('Paired response')}?.getAttribute('font-weight') === '400'`));
  await closeMenu('text'); await openMenu('axes'); await typeInto(field('axes', 'Y-axis label'), 'Paired measurement');
  ok('Paired Y label edit reaches project and SVG', (await graph0()).spec.opts.yLabel === 'Paired measurement' &&
    (await svgTexts()).includes('Paired measurement') && await researchState() === research);
  await closeMenu('axes'); await reopenGraph('Paired edits');
};
const watchdog = setTimeout(() => { console.error('Compact controls watchdog'); finish(1); }, 120000);
function finish(code) {
  clearTimeout(watchdog);
  BrowserWindow.getAllWindows().forEach((w) => w.destroy());
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 1440, height: 960,
    webPreferences: { contextIsolation: true, backgroundThrottling: false, spellcheck: false } });
  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  win.webContents.debugger.attach('1.3');
  const selected = process.env.STATLAB_COMPACT_CASE;
  if (selected) assert.ok(cases[selected], 'Unknown compact-controls case: ' + selected);
  for (const name of selected ? [selected] : Object.keys(cases).filter((n) => n !== 'baseline')) {
    await cases[name]();
  }
  console.log('Compact controls checks passed');
}).then(() => finish(0)).catch((error) => { console.error(error); finish(1); });
