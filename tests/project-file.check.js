// .statlab project packages, project versions and safe file writing (pure Node).
// Run: node tests/project-file.check.js
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');
const ProjectFile = require('../electron/project-file.js');
const Migrations = require('../js/project-migrations.js');
const AssetCarry = require('../electron/asset-carry.js');
const Zip = require('../js/zip.js');

let pass = 0;
function ok(name, condition) { assert.ok(condition, name); console.log('PASS', name); pass++; }
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const tmp = fs.mkdtempSync(path.join(process.env.SCRATCH || os.tmpdir(), 'project-file-'));
const fixture = (name) => path.join(__dirname, 'fixtures', 'images', name);
const throwsWith = async (fn, re) => { try { await fn(); return false; } catch (e) { return re.test(e.message); } };

(async () => {
  // Image records as a project file may list them. The original files are kept as they are
  // (electron/asset-carry.js); what is in them is never read.
  const store = AssetCarry.open({ storeDir: path.join(tmp, 'store') });
  const keep = (name, format, ext) => { const bytes = fs.readFileSync(fixture(name)), id = sha(bytes); store.put(id, ext, bytes); return { id, name, format, sha256: id }; };
  const tif = keep('rgb-lzw.tif', 'tiff', 'tif');
  const png = keep('gray-pillow.png', 'png', 'png');

  // ---- the store that carries originals between open and save ----
  const tifBytes = fs.readFileSync(fixture('rgb-lzw.tif')), tifFile = path.join(tmp, 'store', tif.id + '.tif');
  ok('an original is kept under the SHA-256 of its bytes and verifies', store.path(tif.id) === tifFile && fs.readFileSync(tifFile).equals(tifBytes) &&
    store.verify({ id: tif.id }) === 'ok' && store.verify(png) === 'ok');
  ok('bytes that do not have the hash they are offered under are refused, and nothing is written',
    await throwsWith(() => store.put(sha(Buffer.from('other')), 'png', Buffer.from('not those bytes')), /checksum/) &&
    await throwsWith(() => store.put('not-a-hash', 'png', Buffer.from('x')), /Invalid image id/) &&
    await throwsWith(() => store.put(sha(Buffer.from('x')), 'exe', Buffer.from('x')), /Unsupported image type/) &&
    fs.readdirSync(path.join(tmp, 'store')).sort().join() === [png.id + '.png', tif.id + '.tif'].sort().join());
  const before = fs.statSync(tifFile).mtimeMs;
  store.put(tif.id, 'tif', tifBytes);
  ok('a good original is never rewritten', fs.statSync(tifFile).mtimeMs === before);
  fs.writeFileSync(tifFile, Buffer.from('damaged on disk'));
  ok('a stored file whose bytes changed is reported, not trusted', store.verify({ id: tif.id }) === 'changed');
  store.put(tif.id, 'tif', tifBytes);
  ok('offering the original again repairs the damaged copy, leaving no temporary file', store.verify({ id: tif.id }) === 'ok' && fs.readFileSync(tifFile).equals(tifBytes) &&
    !fs.readdirSync(path.join(tmp, 'store')).some((n) => n.endsWith('.tmp')));
  ok('an image that is not stored has no path and verifies as missing', store.path(sha(Buffer.from('nowhere'))) === null && store.path('../../etc/passwd') === null &&
    store.path(undefined) === null && store.verify({ id: sha(Buffer.from('nowhere')) }) === 'missing' && store.verify() === 'missing');
  const project = { v: 2, counter: 3, tables: [{ id: 't1', name: 'Data' }], results: [], graphs: [], assets: [tif, png] };
  const json = JSON.stringify(project, null, 2);
  const original = (id) => { const p = store.path(id); return p ? { ext: path.extname(p).slice(1), bytes: fs.readFileSync(p) } : null; };
  const write = (text, opts = {}) => ProjectFile.writePackage(text, Object.assign({ original, appVersion: '9.9.9' }, opts));

  // ---- writing and reading ----
  const pkg = write(json);
  const back = ProjectFile.readPackage(pkg.bytes);
  ok('a project with two images round-trips: the JSON exactly, and each original byte for byte',
    back.projectJson === json && back.missing.length === 0 && back.notices.length === 0 && !back.newer &&
    back.originals.length === 2 && back.originals.every((o) => sha(o.bytes) === o.id && fs.readFileSync(store.path(o.id)).equals(o.bytes)) &&
    back.originals.map((o) => o.ext).sort().join() === 'png,tif');
  ok('the same project always gives the same bytes', write(json).bytes.equals(pkg.bytes));
  const names = Zip.list(pkg.bytes).map((e) => e.name);
  ok('mimetype comes first and stored, readable at byte 38; the other entries follow, sorted', names[0] === 'mimetype' &&
    pkg.bytes.toString('latin1', 38, 38 + ProjectFile.MIMETYPE.length) === ProjectFile.MIMETYPE &&
    JSON.stringify(names.slice(1)) === JSON.stringify(names.slice(1).sort()) && names.includes(`assets/${tif.id}.tif`) && names.includes(`assets/${png.id}.png`));
  const listed = Zip.list(pkg.bytes);
  const entry = (n) => listed.find((e) => e.name === n);
  const manifest = JSON.parse(Buffer.from(Zip.extract(entry('manifest.json'), zlib.inflateRawSync)).toString('utf8'));
  ok('the manifest names the format, versions and the SHA-256 of every entry', manifest.format === 'statlab-project' &&
    manifest.formatVersion === ProjectFile.FORMAT_VERSION && manifest.app.version === '9.9.9' && manifest.project === 'project.json' &&
    manifest.entries['project.json'] === 'sha256:' + sha(json) && manifest.entries[`assets/${tif.id}.tif`] === 'sha256:' + tif.id);
  ok('images are stored as they are (not recompressed) and the JSON is compressed',
    entry(`assets/${tif.id}.tif`).method === 0 && entry('project.json').method === 8 && entry('manifest.json').method === 8);
  ok('nothing but the listed files is written', names.every((n) => /^(mimetype|project\.json|manifest\.json|assets\/[0-9a-f]{64}\.[a-z]+)$/.test(n)));
  const file = path.join(tmp, 'Cardiac remodeling.statlab');
  fs.writeFileSync(file, pkg.bytes);
  if (fs.existsSync('/usr/bin/unzip')) {
    const u = spawnSync('/usr/bin/unzip', ['-tq', file], { encoding: 'utf8' });
    ok('any unzip tool can open the project (Info-ZIP unzip -t)', u.status === 0 && /No errors detected/.test(u.stdout));
  } else console.log('SKIP unzip is not available');

  // ---- a PDF among the image files ----
  const pdfBytes = Buffer.from('%PDF-1.7\n% a file for the package round trip\n%%EOF\n'), pdfId = sha(pdfBytes);
  store.put(pdfId, 'pdf', pdfBytes);
  // Other files beside an original in the store never go into a package.
  fs.writeFileSync(path.join(tmp, 'store', pdfId + '.extra.json'), '{"version":1}\n');
  fs.writeFileSync(path.join(tmp, 'store', pdfId + '.extra.png'), Buffer.from('not listed'));
  const pdfAsset = { id: pdfId, name: 'sheet.pdf', format: 'pdf', sha256: pdfId, other: { kept: ['exactly', { as: 'saved' }] } };
  const pdfJson = JSON.stringify(Object.assign({}, project, { assets: [tif, pdfAsset] }), null, 2);
  const pdfPkg = write(pdfJson), pdfNames = Zip.list(pdfPkg.bytes).map((e) => e.name);
  const pdfEntry = Zip.list(pdfPkg.bytes).find((e) => e.name === `assets/${pdfId}.pdf`);
  const pdfManifest = JSON.parse(Buffer.from(Zip.extract(Zip.list(pdfPkg.bytes).find((e) => e.name === 'manifest.json'), zlib.inflateRawSync)).toString('utf8'));
  ok('a PDF file is packaged as assets/<id>.pdf, stored byte for byte and listed in the manifest',
    pdfPkg.missing.length === 0 && pdfEntry && pdfEntry.method === 0 && Buffer.from(Zip.extract(pdfEntry, zlib.inflateRawSync)).equals(pdfBytes) &&
    pdfManifest.entries[`assets/${pdfId}.pdf`] === 'sha256:' + pdfId);
  ok('other files beside it in the store are never packaged', !pdfNames.some((n) => /extra/.test(n)) &&
    pdfNames.filter((n) => n.startsWith('assets/')).sort().join() === [`assets/${pdfId}.pdf`, `assets/${tif.id}.tif`].sort().join());
  const pdfBack = ProjectFile.readPackage(pdfPkg.bytes);
  const pdfOriginal = pdfBack.originals.find((o) => o.id === pdfId);
  ok('reading the package returns the PDF file with its extension, and its record unchanged',
    pdfBack.projectJson === pdfJson && pdfBack.missing.length === 0 && pdfOriginal && pdfOriginal.ext === 'pdf' && pdfOriginal.bytes.equals(pdfBytes) &&
    JSON.stringify(JSON.parse(pdfBack.projectJson).assets[1]) === JSON.stringify(pdfAsset));
  const reopened = AssetCarry.open({ storeDir: path.join(tmp, 'reopened') });
  for (const o of pdfBack.originals) reopened.put(o.id, o.ext, o.bytes);
  ok('opening puts each file into a fresh store under its hash, and nothing else',
    reopened.verify({ id: pdfId }) === 'ok' && reopened.path(pdfId) === path.join(tmp, 'reopened', pdfId + '.pdf') &&
    fs.readdirSync(path.join(tmp, 'reopened')).length === pdfBack.originals.length);
  const pdfLost = ProjectFile.writePackage(pdfJson, { appVersion: '9.9.9', original: (id) => (id === pdfId ? null : original(id)) });
  const pdfLostBack = ProjectFile.readPackage(pdfLost.bytes);
  ok('a missing PDF file is reported by name like any other image', pdfLost.missing.join() === pdfId &&
    pdfLostBack.missing.map((m) => m.name).join() === 'sheet.pdf' && /sheet\.pdf/.test(pdfLostBack.notices[0]));

  // ---- detection ----
  ok('the format is detected from the first bytes, not the extension',
    ProjectFile.detect(pkg.bytes) === 'package' && ProjectFile.detect(Buffer.from(json)) === 'json' &&
    ProjectFile.detect(Buffer.from('\ufeff \n{"tables":[]}')) === 'json' && ProjectFile.detect(Buffer.from('GIF89a')) === 'unknown');

  // ---- project versions ----
  const v1 = { counter: 2, tables: [{ id: 't1' }], results: [], graphs: [] };
  const m1 = Migrations.migrate(v1);
  ok('a version-1 project (no "v") migrates to the current version and keeps its data',
    Migrations.CURRENT === 30 && m1.project.v === 30 && m1.newer === false && m1.from === 1 && m1.project.tables === v1.tables &&
    Array.isArray(m1.project.figures) && Array.isArray(m1.project.assets) && !('v' in v1));
  const m2 = Migrations.migrate(project);
  ok('a version-2 project advances without changing its data',
    m2.project.v === 30 && m2.from === 2 && !m2.newer && project.v === 2 && m2.project.assets === project.assets && m2.project.tables === project.tables);
  // Versions 3 to 9, 12 to 14 and 17 added optional fields to records that are carried exactly as
  // saved: each step keeps the very same lists, and each older MinaStat sees what this version writes
  // as newer, so it opens it only as an unsaved copy and can drop nothing from it.
  const migrationsSource = fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8');
  const buildAt = (n) => require('vm').runInNewContext(migrationsSource.replace('const CURRENT = 30;', `const CURRENT = ${n};`) + '\nProjectMigrations', {});
  for (const from of [2, 3, 4, 5, 6, 7, 8, 11, 12, 13, 16]) {
    const carried = { v: from, tables: [{ id: 't1' }], results: [], graphs: [{ id: 'g1', tableId: 't1', spec: { chartType: 'bar', opts: {} }, extra: [1, { two: 2 }] }],
      figures: [{ id: 'f_1', name: 'Figure 1', anyField: { nested: [1, 2, { three: 3 }] }, panels: [{ id: 'p1', kind: 'graph', graphId: 'g1', anything: true }] }],
      assets: [{ id: 'a'.repeat(64), format: 'png', name: 'x.png', more: { kept: true } }] };
    const text = JSON.stringify(carried), m = Migrations.migrate(carried);
    ok(`a version-${from} project advances to the current version with the very same figure, graph and image records`,
      m.project.v === 30 && m.from === from && !m.newer && m.project.figures === carried.figures && m.project.graphs === carried.graphs &&
      m.project.assets === carried.assets && m.project.tables === carried.tables && JSON.stringify(carried) === text);
    const older = buildAt(from);
    ok(`a version-${from} MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy`,
      older.CURRENT === from && older.migrate(m.project).newer === true && older.migrate(Migrations.migrate({ tables: [] }).project).newer === true && older.migrate(carried).newer === false);
  }
  // Version 10: results may be multiple t tests (kind 'multi-t'), which a version-9
  // MinaStat cannot recompute.
  const rowTests = { v: 9, tables: [], results: [{ id: 'r1', tableId: 't1', kind: 'multi-t', name: 'Multiple t tests', spec: { kind: 'multi-t', test: 'welch', correction: 'holm-sidak', comparisons: [[0, 0, 1]] } }] };
  const rowTestsBytes = JSON.stringify(rowTests), m10 = Migrations.migrate(rowTests);
  ok('a version-9 project advances to the current version with its results untouched',
    m10.project.v === 30 && m10.from === 9 && !m10.newer && m10.project.results === rowTests.results && JSON.stringify(rowTests) === rowTestsBytes);
  const v9Build = require('vm').runInNewContext(fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8').replace('const CURRENT = 30;', 'const CURRENT = 9;') + '\nProjectMigrations', {});
  ok('a version-9 MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy and never shows a multiple-t-tests result as an error',
    v9Build.CURRENT === 9 && v9Build.migrate(m10.project).newer === true && v9Build.migrate(Migrations.migrate({ tables: [] }).project).newer === true && v9Build.migrate(rowTests).newer === false);
  // Version 11: the navigator may hold tables filed under a figure (navigator.plans) and
  // the grouping choice, which a version-10 MinaStat would drop when it saves.
  const planned = { v: 10, tables: [{ id: 't1' }], figures: [{ id: 'f_1', name: 'Figure 1', panels: [] }], navigator: { collapsed: ['data:t1'] } };
  const plannedBytes = JSON.stringify(planned), m11 = Migrations.migrate(planned);
  ok('a version-10 project advances to the current version with its navigator, tables and figures untouched',
    m11.project.v === 30 && m11.from === 10 && !m11.newer && m11.project.navigator === planned.navigator && m11.project.figures === planned.figures &&
    m11.project.tables === planned.tables && JSON.stringify(planned) === plannedBytes);
  const v10Build = require('vm').runInNewContext(fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8').replace('const CURRENT = 30;', 'const CURRENT = 10;') + '\nProjectMigrations', {});
  ok('a version-10 MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy and cannot drop a filed table',
    v10Build.CURRENT === 10 && v10Build.migrate(m11.project).newer === true && v10Build.migrate(Migrations.migrate({ tables: [] }).project).newer === true && v10Build.migrate(planned).newer === false);
  // Version 15: a table may record the outlier removed to make it (tables[].outlierRemoval); a
  // version-14 MinaStat would drop the record when it saves.
  const cleaned = { v: 14, tables: [{ id: 't1' }, { id: 't2', outlierRemoval: { sourceTableId: 't1', sourceName: 'Data', test: 'grubbs', iterative: false, alpha: 0.05,
    removed: [{ group: 'B', value: 12.4, G: 2.2, Gcrit: 2.1, p: 0.01, n: 8 }] } }], graphs: [{ id: 'g1' }],
    figures: [{ id: 'f_1', name: 'Figure 1', panels: [{ id: 'p1', kind: 'graph', graphId: 'g1' }] }] };
  const cleanedBytes = JSON.stringify(cleaned), m15 = Migrations.migrate(cleaned);
  ok('a version-14 project advances to the current version with its tables, figures and graphs untouched',
    Migrations.CURRENT === 30 && m15.project.v === 30 && m15.from === 14 && !m15.newer && m15.project.tables === cleaned.tables && m15.project.figures === cleaned.figures &&
    m15.project.graphs === cleaned.graphs && JSON.stringify(cleaned) === cleanedBytes);
  const v14Build = require('vm').runInNewContext(fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8').replace('const CURRENT = 30;', 'const CURRENT = 14;') + '\nProjectMigrations', {});
  ok('a version-14 MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy and cannot drop an outlier-removal record',
    v14Build.CURRENT === 14 && v14Build.migrate(m15.project).newer === true && v14Build.migrate(Migrations.migrate({ tables: [] }).project).newer === true && v14Build.migrate(cleaned).newer === false);
  // The table record is read field by field (js/data.js fromJSON): a well-formed one is kept as
  // a fresh copy, a damaged one is dropped rather than repaired.
  const DataLib = require('../js/data.js');
  const record = cleaned.tables[1].outlierRemoval, readBack = DataLib.fromJSON({ id: 't2', type: 'column', name: 'x', columns: [{ name: 'B', role: 'y' }], rows: [['1']], outlierRemoval: record });
  ok('a table read from a project keeps a well-formed outlier-removal record as its own copy',
    JSON.stringify(readBack.outlierRemoval) === JSON.stringify(record) && readBack.outlierRemoval !== record && readBack.outlierRemoval.removed[0] !== record.removed[0] &&
    !('outlierRemoval' in DataLib.fromJSON({ id: 't1', type: 'column', name: 'y', columns: [], rows: [] })));
  const damaged = [{ test: 'rout' }, { iterative: 'no' }, { removed: [] }, { removed: [{ group: 'B', value: '12.4', G: 2.2, Gcrit: 2.1, p: 0.01, n: 8 }] }, { sourceTableId: 3 }]
    .map((change) => DataLib.fromJSON({ id: 't9', type: 'column', name: 'z', columns: [], rows: [], outlierRemoval: Object.assign({}, record, change) }));
  ok('a damaged outlier-removal record is dropped when the table is read', damaged.every((t) => !('outlierRemoval' in t)));
  // Version 16: slanted x-axis labels on a graph (graphs[].spec.opts.xLabelAngle); a version-15
  // MinaStat would draw the labels level.
  const slanted = { v: 15, tables: [{ id: 't1' }], graphs: [{ id: 'g1', spec: { chartType: 'bar', groups: [], opts: { xLabelAngle: 45 } } }], figures: [] };
  const slantedBytes = JSON.stringify(slanted), m16 = Migrations.migrate(slanted);
  ok('a version-15 project advances to the current version with its graphs, figures and tables untouched',
    Migrations.CURRENT === 30 && m16.project.v === 30 && m16.from === 15 && !m16.newer && m16.project.graphs === slanted.graphs && m16.project.figures === slanted.figures &&
    m16.project.tables === slanted.tables && JSON.stringify(slanted) === slantedBytes);
  const v15Build = require('vm').runInNewContext(fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8').replace('const CURRENT = 30;', 'const CURRENT = 15;') + '\nProjectMigrations', {});
  ok('a version-15 MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy and cannot drop slanted x-axis labels',
    v15Build.CURRENT === 15 && v15Build.migrate(m16.project).newer === true && v15Build.migrate(Migrations.migrate({ tables: [] }).project).newer === true && v15Build.migrate(slanted).newer === false);
  // Version 18: a graph's legend hidden (graphs[].spec.opts.showLegend); a version-17 MinaStat
  // would draw the legend again.
  const keyless = { v: 17, tables: [{ id: 't1' }], graphs: [{ id: 'g1', spec: { chartType: 'grouped', opts: { showLegend: false } } }], figures: [] };
  const keylessBytes = JSON.stringify(keyless), m18 = Migrations.migrate(keyless);
  ok('a version-17 project advances to the current version with its graphs and figures untouched',
    Migrations.CURRENT === 30 && m18.project.v === 30 && m18.from === 17 && !m18.newer && m18.project.figures === keyless.figures &&
    m18.project.graphs === keyless.graphs && JSON.stringify(keyless) === keylessBytes);
  const v17Build = require('vm').runInNewContext(fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8').replace('const CURRENT = 30;', 'const CURRENT = 17;') + '\nProjectMigrations', {});
  ok('a version-17 MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy and cannot drop a hidden legend',
    v17Build.CURRENT === 17 && v17Build.migrate(m18.project).newer === true && v17Build.migrate(Migrations.migrate({ tables: [] }).project).newer === true && v17Build.migrate(keyless).newer === false);
  // Version 19: a two-group test may name the two columns it compares in a wider table
  // (results[].spec.pair); a version-18 MinaStat would test the first two columns instead.
  const paired = { v: 18, tables: [{ id: 't1' }], results: [{ id: 'r1', tableId: 't1', kind: 'mannwhitney', name: 'Mann-Whitney: CD4 vs CD8',
    spec: { kind: 'mannwhitney', alternative: 'two-sided', pair: [1, 2] } }] };
  const pairedBytes = JSON.stringify(paired), m19 = Migrations.migrate(paired);
  ok('a version-18 project advances to the current version with its results untouched',
    Migrations.CURRENT === 30 && m19.project.v === 30 && m19.from === 18 && !m19.newer && m19.project.results === paired.results &&
    m19.project.tables === paired.tables && JSON.stringify(paired) === pairedBytes);
  const v18Build = require('vm').runInNewContext(fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8').replace('const CURRENT = 30;', 'const CURRENT = 18;') + '\nProjectMigrations', {});
  ok('a version-18 MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy and cannot save a chosen pair over the file',
    v18Build.CURRENT === 18 && v18Build.migrate(m19.project).newer === true && v18Build.migrate(Migrations.migrate({ tables: [] }).project).newer === true && v18Build.migrate(paired).newer === false);
  // Version 20: a table made by Combine data records the tables it came from (tables[].combinedFrom);
  // a version-19 MinaStat would drop the record, and with it the warning that a source changed.
  const combinedTables = { v: 19, tables: [{ id: 't1', type: 'column', name: 'A', columns: [{ name: 'X', role: 'group' }], rows: [['1']] }], results: [], graphs: [] };
  const combinedBytes = JSON.stringify(combinedTables), m20 = Migrations.migrate(combinedTables);
  ok('a version-19 project advances to the current version with its tables untouched',
    Migrations.CURRENT === 30 && m20.project.v === 30 && m20.from === 19 && !m20.newer && m20.project.tables === combinedTables.tables &&
    m20.project.results === combinedTables.results && JSON.stringify(combinedTables) === combinedBytes);
  const v19Build = require('vm').runInNewContext(fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8').replace('const CURRENT = 30;', 'const CURRENT = 19;') + '\nProjectMigrations', {});
  ok('a version-19 MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy and cannot drop the record of a combined table',
    v19Build.CURRENT === 19 && v19Build.migrate(m20.project).newer === true && v19Build.migrate(Migrations.migrate({ tables: [] }).project).newer === true && v19Build.migrate(combinedTables).newer === false);
  // Version 21: data points beside the error bar (graphs[].spec.opts.pointsBesideErrorBar); a
  // version-20 MinaStat would draw the points on the bar.
  const besideV20 = { v: 20, tables: [{ id: 't1' }], graphs: [{ id: 'g1', tableId: 't1', spec: { chartType: 'bar', groups: [], opts: { showPoints: true } } }], figures: [] };
  const besideBytes = JSON.stringify(besideV20), m21 = Migrations.migrate(besideV20);
  ok('a version-20 project advances to the current version with its graphs and figures untouched',
    Migrations.CURRENT === 30 && m21.project.v === 30 && m21.from === 20 && !m21.newer && m21.project.graphs === besideV20.graphs &&
    m21.project.figures === besideV20.figures && JSON.stringify(besideV20) === besideBytes);
  const v20Build = require('vm').runInNewContext(fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8').replace('const CURRENT = 30;', 'const CURRENT = 20;') + '\nProjectMigrations', {});
  ok('a version-20 MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy and cannot lose a graph\'s point placement',
    v20Build.CURRENT === 20 && v20Build.migrate(m21.project).newer === true && v20Build.migrate(Migrations.migrate({ tables: [] }).project).newer === true && v20Build.migrate(besideV20).newer === false);
  // Version 22: a graph that shows several analyses, the tests of one pair of columns each that share
  // it (graphs[].alsoResultIds); a version-21 MinaStat would drop the list, and with it those brackets.
  const sharedV21 = { v: 21, tables: [{ id: 't1' }], results: [{ id: 'r1', tableId: 't1', kind: 'unpaired-t', spec: { kind: 'unpaired-t', pair: [0, 1] }, graphId: 'g1' }],
    graphs: [{ id: 'g1', tableId: 't1', resultId: 'r1', spec: { chartType: 'bar', groups: [], opts: {} } }] };
  const sharedBytes = JSON.stringify(sharedV21), m22 = Migrations.migrate(sharedV21);
  ok('a version-21 project advances to the current version with its graphs and results untouched',
    Migrations.CURRENT === 30 && m22.project.v === 30 && m22.from === 21 && !m22.newer && m22.project.graphs === sharedV21.graphs &&
    m22.project.results === sharedV21.results && JSON.stringify(sharedV21) === sharedBytes);
  const v21Build = require('vm').runInNewContext(fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8').replace('const CURRENT = 30;', 'const CURRENT = 21;') + '\nProjectMigrations', {});
  ok('a version-21 MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy and cannot drop the tests that share a graph',
    v21Build.CURRENT === 21 && v21Build.migrate(m22.project).newer === true && v21Build.migrate(Migrations.migrate({ tables: [] }).project).newer === true && v21Build.migrate(sharedV21).newer === false);
  // Version 23: permutation tests, new analysis kinds (and new tests within multiple t tests); a
  // version-22 MinaStat cannot recompute one and would show an error in its place.
  const permV22 = { v: 22, tables: [{ id: 't1' }], results: [{ id: 'r1', tableId: 't1', kind: 'anova', spec: { kind: 'anova', posthoc: 'tukey' }, graphId: 'g1' }],
    graphs: [{ id: 'g1', tableId: 't1', resultId: 'r1', spec: { chartType: 'bar', groups: [], opts: {} } }] };
  const permBytes = JSON.stringify(permV22), m23 = Migrations.migrate(permV22);
  ok('a version-22 project advances to the current version with its results and graphs untouched',
    Migrations.CURRENT === 30 && m23.project.v === 30 && m23.from === 22 && !m23.newer && m23.project.results === permV22.results &&
    m23.project.graphs === permV22.graphs && JSON.stringify(permV22) === permBytes);
  const v22Build = require('vm').runInNewContext(fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8').replace('const CURRENT = 30;', 'const CURRENT = 22;') + '\nProjectMigrations', {});
  ok('a version-22 MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy and cannot show a permutation test as an error',
    v22Build.CURRENT === 22 && v22Build.migrate(m23.project).newer === true && v22Build.migrate(Migrations.migrate({ tables: [] }).project).newer === true && v22Build.migrate(permV22).newer === false);
  // Version 24: the Holm-Bonferroni correction ('holm') and per-pair rank comparisons (spec.pairtest); a
  // version-23 MinaStat would compute them as Holm-Šídák and Dunn's under the saved choice.
  const holmV23 = { v: 23, tables: [{ id: 't1' }], results: [{ id: 'r1', tableId: 't1', kind: 'kruskal', spec: { kind: 'kruskal', posthoc: 'holm-sidak' }, graphId: 'g1' }],
    graphs: [{ id: 'g1', tableId: 't1', resultId: 'r1', spec: { chartType: 'dot', groups: [], opts: {} } }] };
  const holmBytes = JSON.stringify(holmV23), m24 = Migrations.migrate(holmV23);
  ok('a version-23 project advances to the current version with its results and graphs untouched',
    Migrations.CURRENT === 30 && m24.project.v === 30 && m24.from === 23 && !m24.newer && m24.project.results === holmV23.results &&
    m24.project.graphs === holmV23.graphs && JSON.stringify(holmV23) === holmBytes);
  const v23Build = require('vm').runInNewContext(fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8').replace('const CURRENT = 30;', 'const CURRENT = 23;') + '\nProjectMigrations', {});
  const holmV24 = Object.assign({}, m24.project, { results: [{ id: 'r1', tableId: 't1', kind: 'kruskal', spec: { kind: 'kruskal', posthoc: 'holm', pairtest: 'mannwhitney' }, graphId: 'g1' }] });
  ok('a version-23 MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy and cannot compute Holm-Bonferroni or per-pair comparisons as something else',
    v23Build.CURRENT === 23 && v23Build.migrate(holmV24).newer === true && v23Build.migrate(Migrations.migrate({ tables: [] }).project).newer === true && v23Build.migrate(holmV23).newer === false);
  // Version 25: a Grouped table combined from Grouped tables (tables[].combinedFrom with Grouped sources and
  // arrangement 'addGroups' or 'addRows'); a version-24 MinaStat would drop that record on opening and save without it.
  const groupedV24 = { v: 24, tables: [{ id: 't1', type: 'grouped', name: 'Exp 1', groupNames: ['WT', 'KO'], nsub: 1, rowTitles: ['Pre', 'Post'], rows: [['1', '2'], ['3', '4']] }],
    results: [], graphs: [] };
  const groupedBytes = JSON.stringify(groupedV24), m25 = Migrations.migrate(groupedV24);
  ok('a version-24 project advances to the current version with its tables untouched',
    Migrations.CURRENT === 30 && m25.project.v === 30 && m25.from === 24 && !m25.newer && m25.project.tables === groupedV24.tables &&
    m25.project.results === groupedV24.results && JSON.stringify(groupedV24) === groupedBytes);
  const v24Build = require('vm').runInNewContext(fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8').replace('const CURRENT = 30;', 'const CURRENT = 24;') + '\nProjectMigrations', {});
  const gsrc = (id, name, g) => ({ tableId: id, name, type: 'grouped', groupNames: g, rowTitles: ['Pre', 'Post'], nsub: 1, rows: [['1', '2'], ['3', '4']] });
  const combinedV25 = Object.assign({}, m25.project, { tables: m25.project.tables.concat([{ id: 'c1', type: 'grouped', name: 'Combined', groupNames: ['WT', 'KO', 'KO 2'], nsub: 1,
    rowTitles: ['Pre', 'Post'], rows: [['1', '2', '2'], ['3', '4', '4']], combinedFrom: { sources: [gsrc('t1', 'Exp 1', ['WT', 'KO']), gsrc('t2', 'Exp 2', ['WT', 'KO 2'])],
      arrangement: 'addGroups', sameNames: 'pool', xAxis: 'groups', names: {}, order: null, at: '2026-12-10' } }]) });
  ok('a version-24 MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy and cannot drop the record of a table combined from Grouped tables',
    v24Build.CURRENT === 24 && v24Build.migrate(combinedV25).newer === true && v24Build.migrate(Migrations.migrate({ tables: [] }).project).newer === true && v24Build.migrate(groupedV24).newer === false);
  // Version 26: Welch's ANOVA (results[].spec.equalSD: false) and a table's design answers (tables[].design);
  // a version-25 MinaStat would compute the analysis as an ordinary ANOVA and drop the answers when it saves.
  const welchV25 = { v: 25, tables: [{ id: 't1' }], results: [{ id: 'r1', tableId: 't1', kind: 'anova', spec: { kind: 'anova', posthoc: 'tukey' }, graphId: 'g1' }],
    graphs: [{ id: 'g1', tableId: 't1', resultId: 'r1', spec: { chartType: 'dot', groups: [], opts: {} } }] };
  const welchBytes = JSON.stringify(welchV25), m26 = Migrations.migrate(welchV25);
  ok('a version-25 project advances to the current version with its tables, results and graphs untouched',
    Migrations.CURRENT === 30 && m26.project.v === 30 && m26.from === 25 && !m26.newer && m26.project.tables === welchV25.tables &&
    m26.project.results === welchV25.results && m26.project.graphs === welchV25.graphs && JSON.stringify(welchV25) === welchBytes);
  const v25Build = require('vm').runInNewContext(fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8').replace('const CURRENT = 30;', 'const CURRENT = 25;') + '\nProjectMigrations', {});
  const welchV26 = Object.assign({}, m26.project, { results: [{ id: 'r1', tableId: 't1', kind: 'anova', spec: { kind: 'anova', posthoc: 'dunnett-t3', equalSD: false }, graphId: 'g1' }] });
  ok('a version-25 MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy and cannot compute a Welch’s ANOVA as an ordinary one',
    v25Build.CURRENT === 25 && v25Build.migrate(welchV26).newer === true && v25Build.migrate(Migrations.migrate({ tables: [] }).project).newer === true && v25Build.migrate(welchV25).newer === false);
  // Version 27: lognormal analyses (results[].spec.lognormal on the unpaired t test and the Mann-Whitney
  // test; results[].spec.distribution on the normality tests) and the "Geometric mean only" error-bar choice
  // (graphs[].spec.opts.errorType 'geomean'); a version-26 MinaStat would compute an ordinary t test or
  // normality test under the saved name and drop the choice on its next save.
  const plainV26 = { v: 26, tables: [{ id: 't1' }], results: [{ id: 'r1', tableId: 't1', kind: 'unpaired-t', spec: { kind: 'unpaired-t', welch: true }, graphId: 'g1' }],
    graphs: [{ id: 'g1', tableId: 't1', resultId: 'r1', spec: { chartType: 'bar', groups: [], opts: { errorType: 'sem' } } }] };
  const plainBytes = JSON.stringify(plainV26), m27 = Migrations.migrate(plainV26);
  ok('a version-26 project advances to the current version with its results and graphs untouched',
    Migrations.CURRENT === 30 && m27.project.v === 30 && m27.from === 26 && !m27.newer && m27.project.results === plainV26.results &&
    m27.project.graphs === plainV26.graphs && JSON.stringify(plainV26) === plainBytes);
  const v26Build = require('vm').runInNewContext(fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8').replace('const CURRENT = 30;', 'const CURRENT = 26;') + '\nProjectMigrations', {});
  const lognormalV27 = Object.assign({}, m27.project, { results: [{ id: 'r1', tableId: 't1', kind: 'unpaired-t', spec: { kind: 'unpaired-t', welch: true, lognormal: true }, graphId: 'g1' },
    { id: 'r2', tableId: 't1', kind: 'normality', spec: { kind: 'normality', distribution: 'both' } }],
    graphs: [{ id: 'g1', tableId: 't1', resultId: 'r1', spec: { chartType: 'dot', groups: [], opts: { errorType: 'geomean', yAxis: { log: true } } } }] });
  ok('a version-26 MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy and cannot run a lognormal test as an ordinary one',
    v26Build.CURRENT === 26 && v26Build.migrate(lognormalV27).newer === true && v26Build.migrate(Migrations.migrate({ tables: [] }).project).newer === true && v26Build.migrate(plainV26).newer === false);
  // Version 28: the median error-bar choices (graphs[].spec.opts.errorType 'median', 'median-iqr',
  // 'median-range', 'median-ci95'); a version-27 MinaStat would draw those graphs as mean ± SEM or SD.
  const meanV27 = { v: 27, tables: [{ id: 't1' }], results: [{ id: 'r1', tableId: 't1', kind: 'unpaired-t', spec: { kind: 'unpaired-t', welch: true }, graphId: 'g1' }],
    graphs: [{ id: 'g1', tableId: 't1', resultId: 'r1', spec: { chartType: 'dot', groups: [], opts: { errorType: 'sd' } } }] };
  const meanBytes = JSON.stringify(meanV27), m28 = Migrations.migrate(meanV27);
  ok('a version-27 project advances to the current version with its results and graphs untouched',
    Migrations.CURRENT === 30 && m28.project.v === 30 && m28.from === 27 && !m28.newer && m28.project.results === meanV27.results &&
    m28.project.graphs === meanV27.graphs && JSON.stringify(meanV27) === meanBytes);
  const v27Build = require('vm').runInNewContext(fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8').replace('const CURRENT = 30;', 'const CURRENT = 27;') + '\nProjectMigrations', {});
  const medianV28 = Object.assign({}, m28.project, { graphs: ['median', 'median-iqr', 'median-range', 'median-ci95'].map((errorType, k) =>
    ({ id: 'g' + k, tableId: 't1', spec: { chartType: k % 2 ? 'grouped' : 'dot', groups: [], opts: { errorType } } })) });
  ok('a version-27 MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy and cannot draw a median graph as a mean graph',
    v27Build.CURRENT === 27 && v27Build.migrate(medianV28).newer === true && v27Build.migrate(Migrations.migrate({ tables: [] }).project).newer === true && v27Build.migrate(meanV27).newer === false);
  // Version 29: a table holding the logarithms of another table, which it follows (tables[].logOf);
  // a version-28 MinaStat would drop the record on save and leave a table that no longer follows.
  const plainV28 = { v: 28, tables: [{ id: 't1', type: 'column', name: 'IL-6', columns: [{ name: 'A', role: 'group' }], rows: [['2']] }], results: [], graphs: [] };
  const plainV28Bytes = JSON.stringify(plainV28), m29 = Migrations.migrate(plainV28);
  ok('a version-28 project advances to the current version with its tables, results and graphs untouched',
    Migrations.CURRENT === 30 && m29.project.v === 30 && m29.from === 28 && !m29.newer && m29.project.tables === plainV28.tables &&
    m29.project.results === plainV28.results && m29.project.graphs === plainV28.graphs && JSON.stringify(plainV28) === plainV28Bytes);
  const v28Build = require('vm').runInNewContext(fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8').replace('const CURRENT = 30;', 'const CURRENT = 28;') + '\nProjectMigrations', {});
  const logV29 = Object.assign({}, m29.project, { tables: m29.project.tables.concat([{ id: 't2', type: 'column', name: 'IL-6 (log10)',
    columns: [{ name: 'A', role: 'group' }], rows: [[String(Math.log10(2))]], logOf: { sourceTableId: 't1', base: 'log10' } }]) });
  ok('a version-28 MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy and cannot drop a log table\'s link to its original',
    v28Build.CURRENT === 28 && v28Build.migrate(logV29).newer === true && v28Build.migrate(Migrations.migrate({ tables: [] }).project).newer === true && v28Build.migrate(plainV28).newer === false);
  // Version 30: a second row of x-axis labels under a graph's group names (graphs[].spec.opts.xGroupLabels,
  // .xGroupLine, .xGroupShorten); a version-29 MinaStat would draw the graph without it and drop it.
  const plainV29 = { v: 29, tables: [{ id: 't1', type: 'column', name: 'IL-6', columns: [{ name: 'WT Vehicle', role: 'group' }], rows: [['2']] }], results: [],
    graphs: [{ id: 'g1', tableId: 't1', name: 'IL-6', spec: { chartType: 'bar', groups: [{ name: 'WT Vehicle', values: [2] }], opts: {} } }] };
  const plainV29Bytes = JSON.stringify(plainV29), m30 = Migrations.migrate(plainV29);
  ok('a version-29 project advances to version 30 with its tables, results and graphs untouched',
    Migrations.CURRENT === 30 && m30.project.v === 30 && m30.from === 29 && !m30.newer && m30.project.tables === plainV29.tables &&
    m30.project.results === plainV29.results && m30.project.graphs === plainV29.graphs && JSON.stringify(plainV29) === plainV29Bytes);
  const v29Build = require('vm').runInNewContext(fs.readFileSync(require.resolve('../js/project-migrations.js'), 'utf8').replace('const CURRENT = 30;', 'const CURRENT = 29;') + '\nProjectMigrations', {});
  const labelledV30 = Object.assign({}, m30.project, { graphs: m30.project.graphs.map((g) => Object.assign({}, g, { spec: Object.assign({}, g.spec,
    { opts: { xGroupLabels: ['WT'], xGroupLine: 'bracket', xGroupShorten: true } }) })) });
  ok('a version-29 MinaStat sees every project this version writes as newer, so it opens it only as an unsaved copy and cannot drop a graph\'s second row of x-axis labels',
    v29Build.CURRENT === 29 && v29Build.migrate(labelledV30).newer === true && v29Build.migrate(Migrations.migrate({ tables: [] }).project).newer === true && v29Build.migrate(plainV29).newer === false);
  const current = Object.assign({}, project, { v: 30 });
  const m3 = Migrations.migrate(current);
  ok('a current project is returned unchanged', m3.project === current && m3.newer === false);
  const m99 = Migrations.migrate(Object.assign({}, project, { v: 99, futureField: { x: 1 } }));
  ok('a project from a newer MinaStat is flagged and left as it is', m99.newer === true && m99.from === 99 && m99.project.futureField.x === 1);
  ok('a project version that is not a positive whole number is refused', ['2', 0, 1.5, -1].every((v) => {
    try { Migrations.migrate(Object.assign({}, project, { v })); return false; } catch (e) { return /version/.test(e.message); } }) &&
    (() => { try { Migrations.migrate([]); return false; } catch (e) { return /project/.test(e.message); } })());
  const newerContainer = (() => {
    const entries = Zip.list(pkg.bytes).map((e) => ({ name: e.name, bytes: Zip.extract(e, zlib.inflateRawSync), method: e.method ? 'deflate' : 'store' }));
    const man = entries.find((e) => e.name === 'manifest.json');
    man.bytes = Buffer.from(JSON.stringify(Object.assign(JSON.parse(Buffer.from(man.bytes).toString()), { formatVersion: 7 })));
    return Buffer.from(Zip.write(entries, { deflateRaw: zlib.deflateRawSync }));
  })();
  const readNewer = ProjectFile.readPackage(newerContainer);
  ok('a package from a newer container version is flagged as newer but still read', readNewer.newer === true && readNewer.projectJson === json);

  // ---- missing and damaged parts ----
  const lost = path.join(tmp, 'lost');
  const lonely = AssetCarry.open({ storeDir: lost });
  const withoutTif = ProjectFile.writePackage(json, { appVersion: '9.9.9', original: (id) => (id === tif.id ? null : original(id)) });
  ok('an image missing on this computer is reported and left out, and the package is still written',
    withoutTif.missing.join() === tif.id && !Zip.list(withoutTif.bytes).some((e) => e.name.includes(tif.id)) && lonely.path(tif.id) === null);
  const readLost = ProjectFile.readPackage(withoutTif.bytes);
  ok('opening it keeps the project and names the missing image',
    readLost.projectJson === json && readLost.missing.map((m) => m.id).join() === tif.id && readLost.originals.length === 1 &&
    readLost.notices.length === 1 && /rgb-lzw\.tif/.test(readLost.notices[0]));
  const wrongBytes = ProjectFile.writePackage(json, { appVersion: '9.9.9', original: (id) => (id === tif.id ? { ext: 'tif', bytes: Buffer.from('changed') } : original(id)) });
  ok('a cached original whose bytes no longer match its hash is never written under that hash', wrongBytes.missing.join() === tif.id &&
    !Zip.list(wrongBytes.bytes).some((e) => e.name.includes(tif.id)));
  const corruptImage = Buffer.from(pkg.bytes);
  const tifEntry = Zip.list(pkg.bytes).find((e) => e.name === `assets/${tif.id}.tif`);
  corruptImage[tifEntry.data.byteOffset - pkg.bytes.byteOffset + 200] ^= 1;
  const readCorrupt = ProjectFile.readPackage(corruptImage);
  ok('a damaged image inside the package is reported as missing; the rest of the project opens',
    readCorrupt.projectJson === json && readCorrupt.missing.map((m) => m.id).join() === tif.id && readCorrupt.originals.length === 1);
  const withExtras = (() => {
    const entries = Zip.list(pkg.bytes).map((e) => ({ name: e.name, bytes: Zip.extract(e, zlib.inflateRawSync), method: e.method ? 'deflate' : 'store' }));
    entries.push({ name: `assets/${tif.id}.render.png`, bytes: Buffer.from('not a png'), method: 'store' }, { name: 'previews/thumbnail.png', bytes: Buffer.from('x'), method: 'store' });
    return Buffer.from(Zip.write([entries[0], ...entries.slice(1).sort((a, b) => (a.name < b.name ? -1 : 1))], { deflateRaw: zlib.deflateRawSync }));
  })();
  const readExtras = ProjectFile.readPackage(withExtras);
  ok('derived or unknown entries in a package (even damaged ones) are ignored', readExtras.originals.length === 2 && readExtras.missing.length === 0 && readExtras.projectJson === json);
  const corruptJson = Buffer.from(pkg.bytes);
  const pj = Zip.list(pkg.bytes).find((e) => e.name === 'project.json');
  corruptJson[pj.data.byteOffset - pkg.bytes.byteOffset + 3] ^= 0x10;
  ok('a damaged project.json refuses to open, with a reason', await throwsWith(() => ProjectFile.readPackage(corruptJson), /damaged/));
  const plainZip = Buffer.from(Zip.write([{ name: 'project.json', bytes: Buffer.from(json), method: 'store' }], {}));
  ok('a ZIP that is not a MinaStat project is refused', await throwsWith(() => ProjectFile.readPackage(plainZip), /not a MinaStat project/));
  ok('a package whose project.json is not a project is refused', await throwsWith(() => ProjectFile.readPackage(write('[1, 2]').bytes), /not a MinaStat project|damaged/));

  // ---- safe writing ----
  const target = path.join(tmp, 'saved.statlab');
  ProjectFile.atomicWrite(target, Buffer.from('first version'));
  const rename = fs.renameSync;
  fs.renameSync = () => { throw new Error('Injected rename failure'); };
  try { assert.throws(() => ProjectFile.atomicWrite(target, Buffer.from('second version')), /Injected rename failure/); }
  finally { fs.renameSync = rename; }
  ok('a save interrupted before the final rename leaves the previous file byte-identical and no temporary file',
    fs.readFileSync(target, 'utf8') === 'first version' && fs.readdirSync(tmp).filter((n) => n.includes('saved.statlab')).join() === 'saved.statlab');
  ProjectFile.atomicWrite(target, Buffer.from('second version'));
  ok('a completed save replaces the file', fs.readFileSync(target, 'utf8') === 'second version');
  assert.throws(() => ProjectFile.atomicWrite(path.join(tmp, 'no-such-folder', 'x.statlab'), Buffer.from('x')), /ENOENT/);
  ok('saving into a missing folder fails without creating anything', !fs.existsSync(path.join(tmp, 'no-such-folder')));

  // ---- M5: a table's two “Your data” answers (tables[].design, project version 27) ----
  {
    const D = require('../js/data.js');
    const base = { id: 't1', type: 'column', name: 'T', columns: [{ name: 'A' }], rows: [['1']] };
    const read = (design) => { const t = D.fromJSON(Object.assign({}, base, design === undefined ? {} : { design })); return 'design' in t ? t.design : 'absent'; };
    ok('M5 design: the answers that differ from the defaults are read back as saved', typeof D.design === 'function'
      && JSON.stringify(read({ normalEvidence: 'lognormal', unit: 'several' })) === JSON.stringify({ normalEvidence: 'lognormal', unit: 'several' })
      && JSON.stringify(read({ normalEvidence: 'normal' })) === JSON.stringify({ normalEvidence: 'normal' }) && JSON.stringify(read({ unit: 'several' })) === JSON.stringify({ unit: 'several' }));
    ok('M5 design: a table without answers, or with the defaults written out, has no design key', read(undefined) === 'absent' && read({ normalEvidence: 'unsure', unit: 'one' }) === 'absent' && read({}) === 'absent');
    ok('M5 design: a damaged record is dropped, unknown values and keys are left out', read('lognormal') === 'absent' && read(['normal']) === 'absent' && read({ normalEvidence: 'skewed' }) === 'absent'
      && JSON.stringify(read({ normalEvidence: 'normal', unit: 'many', note: 'x' })) === JSON.stringify({ normalEvidence: 'normal' }));
    const v25 = { v: 25, tables: [base], results: [], graphs: [] };
    const m25 = Migrations.migrate(v25);
    ok('M5 design: a version-25 project opens at version 30 with no design anywhere', m25.project.v === 30 && m25.from === 25 && !m25.newer
      && m25.project.tables.every((t) => !('design' in t)) && m25.project.tables.map(D.fromJSON).every((t) => !('design' in t)));
  }

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${pass} project file checks passed`);
})().catch((e) => { console.error(e); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(1); });
