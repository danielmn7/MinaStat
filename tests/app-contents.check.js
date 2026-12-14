// What the app is made of. The lists below are exact, so a new module, a new request to the
// desktop shell or a new runtime dependency is a decision recorded here, never an accident.
// Also keeps the citation file, the license and the README in step with package.json.
// Run: node tests/app-contents.check.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let pass = 0;
function ok(name, condition, detail) { assert.ok(condition, name + (detail ? ': ' + detail : '')); console.log('PASS', name); pass++; }
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const files = (dir) => fs.readdirSync(path.join(root, dir)).filter((f) => !f.startsWith('.')).sort();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const extra = (have, allowed) => have.filter((f) => !allowed.includes(f)).concat(allowed.filter((f) => !have.includes(f)).map((f) => 'missing ' + f)).join(', ');

// ---- the files that make up the app ----
const JS = ['app.js', 'charts.js', 'combine-ui.js', 'combine.js', 'csv-export.js', 'data.js', 'figure-svg.js', 'graph-order.js', 'guidance.js',
  'help-content.js', 'help-search.js', 'log-transform.js', 'mark-pick.js', 'nav-figures.js', 'prism-import.js', 'project-migrations.js',
  'stat-advice.js', 'stats-core.js', 'stats-mixed.js', 'stats-normality.js', 'stats-tests.js', 'survival.js', 'symbols.js', 'ui-controls.js',
  'ui-icons.js', 'zip.js'];
const ELECTRON = ['asset-carry.js', 'main.js', 'preload.js', 'project-file.js', 'project-session.js'];
ok('js/ holds exactly the app\'s modules', same(files('js'), JS), extra(files('js'), JS));
ok('electron/ holds exactly the desktop shell', same(files('electron'), ELECTRON), extra(files('electron'), ELECTRON));
ok('tools/ holds only the help builder', same(files('tools'), ['build-help.js']), files('tools').join(', '));
ok('css/ holds the two style sheets', same(files('css'), ['compact-controls.css', 'styles.css']), files('css').join(', '));
ok('the help has two topics and a home page', same(files('docs/help'), ['README.md', 'analysis-and-graphs.md', 'getting-started.md']), files('docs/help').join(', '));

// ---- the page loads those modules and nothing else ----
const html = read('index.html');
const scripts = Array.from(html.matchAll(/<script src="([^"]+)"/g), (m) => m[1]);
ok('index.html loads every module in js/ once, and only those', same(scripts.slice().sort(), JS.map((f) => 'js/' + f)), extra(scripts, JS.map((f) => 'js/' + f)));
ok('app.js loads last, after everything it uses', scripts[scripts.length - 1] === 'js/app.js');
const sheets = Array.from(html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g), (m) => m[1]);
ok('index.html links only the two style sheets', same(sheets, ['css/styles.css', 'css/compact-controls.css']), sheets.join(', '));
ok('the page loads no script or style from anywhere else', !/<script(?![^>]*\bsrc="js\/)[^>]*>/.test(html) && !/https?:\/\//.test(html.replace(/<!--[\s\S]*?-->/g, '')));

// ---- every module a file asks for is there ----
const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const sources = JS.filter((f) => f !== 'help-content.js').map((f) => 'js/' + f).concat(ELECTRON.map((f) => 'electron/' + f), ['tools/build-help.js']);
const unresolved = [];
for (const file of sources) {
  for (const m of code(read(file)).matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    if (!m[1].startsWith('.')) continue;
    const target = path.join(path.dirname(path.join(root, file)), m[1]);
    if (!fs.existsSync(target) && !fs.existsSync(target + '.js')) unresolved.push(file + ' requires ' + m[1]);
  }
}
ok('every local require resolves to a file in the tree', unresolved.length === 0, unresolved.join('; '));

// ---- what the page may ask of the desktop shell ----
const main = code(read('electron/main.js')), preload = code(read('electron/preload.js'));
const channels = Array.from(main.matchAll(/projectIPC\('([^']+)'/g), (m) => m[1]).concat(Array.from(main.matchAll(/ipcMain\.(?:handle|on)\('([^']+)'/g), (m) => m[1])).sort();
ok('the desktop shell answers only project and session requests',
  same(channels, ['project:open', 'project:replace', 'project:save', 'project:saveAs', 'session:checkpoint', 'session:fresh', 'session:get', 'session:restore']), channels.join(', '));
const bridge = Array.from(preload.matchAll(/^\s{2}(\w+):/gm), (m) => m[1]).sort();
ok('the page can ask the desktop shell only for those',
  same(bridge, ['checkpointSession', 'getSession', 'onSaveState', 'openProject', 'replaceProject', 'restoreSession', 'saveProject', 'saveProjectAs', 'startFresh']), bridge.join(', '));
ok('the desktop shell opens no socket and starts no other program',
  !/require\(['"](net|http|https|child_process|dgram|tls)['"]\)/.test(main + preload + code(read('electron/asset-carry.js')) + code(read('electron/project-file.js')) + code(read('electron/project-session.js'))));

// ---- packaging and scripts ----
const pkg = JSON.parse(read('package.json'));
ok('the app ships no npm package of its own', !pkg.dependencies || Object.keys(pkg.dependencies).length === 0);
ok('the npm scripts are start, help, tests and packaging', same(Object.keys(pkg.scripts).sort(), ['dist', 'dist:win', 'help:build', 'predist', 'predist:win', 'pretest', 'start', 'test', 'test:ui']), Object.keys(pkg.scripts).join(', '));
const suites = (pkg.scripts.test + ' && ' + pkg.scripts['test:ui']).split('&&').map((s) => s.trim().split(/\s+/)[1]);
ok('every suite in the test scripts exists, and this one is among them', suites.every((s) => fs.existsSync(path.join(root, s))) && suites.includes('tests/app-contents.check.js'),
  suites.filter((s) => !fs.existsSync(path.join(root, s))).join(', '));
const onDisk = files('tests').filter((f) => /\.check\.js$/.test(f)).map((f) => 'tests/' + f);
ok('every suite in tests/ is run by a test script', onDisk.every((s) => suites.includes(s)), onDisk.filter((s) => !suites.includes(s)).join(', '));

// ---- the in-app help ----
const help = read('js/help-content.js');
ok('the in-app help has its three topics', ['help-home', 'help-getting-started', 'help-analysis'].every((id) => help.includes('<section id=\\"' + id + '\\">')) &&
  (help.match(/<section id=/g) || []).length === 3);

// ---- license ----
const license = read('LICENSE');
ok('LICENSE is the GNU Affero General Public License, version 3, complete', /^\s*GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3, 19 November 2007/.test(license) &&
  license.includes('TERMS AND CONDITIONS') && license.includes('13. Remote Network Interaction; Use with the GNU General Public License.') &&
  license.includes('END OF TERMS AND CONDITIONS') && license.includes('How to Apply These Terms to Your New Programs'));
const lock = JSON.parse(read('package-lock.json'));
ok('package.json and package-lock.json name that license', pkg.license === 'AGPL-3.0-only' && lock.packages[''].license === 'AGPL-3.0-only');
const readme = read('README.md');
ok('the README and the About box state the copyright, the license and that there is no warranty',
  /^## License$/m.test(readme) && /Copyright © \d{4} Daniel Minassian/.test(readme) && readme.includes('GNU Affero General Public License, version 3') && /no\s+warranty/.test(readme) &&
  /Copyright © \d{4} Daniel Minassian/.test(main) && main.includes('GNU Affero General Public License, version 3') && /no warranty/.test(main) && main.includes('https://github.com/danielmn7/MinaStat'));
ok('the packaged app includes the license', pkg.build.files.includes('LICENSE'));

// ---- citation ----
const cff = read('CITATION.cff');
const field = (name) => { const m = cff.match(new RegExp('^' + name + ':\\s*"?([^"\\n]+?)"?\\s*$', 'm')); return m ? m[1] : null; };
ok('CITATION.cff is a software citation with a title, an author, the license and the repository', field('cff-version') === '1.2.0' && field('type') === 'software' && !!field('title') &&
  /^authors:\n\s+- family-names: \S/m.test(cff) && field('repository-code') === 'https://github.com/danielmn7/MinaStat' && field('license') === pkg.license);
ok('CITATION.cff cites the version in package.json', field('version') === pkg.version, field('version') + ' vs ' + pkg.version);
ok('CITATION.cff gives a release date', /^\d{4}-\d{2}-\d{2}$/.test(field('date-released') || ''));
ok('the README says how to cite MinaStat, at this version', /^## How to cite$/m.test(readme) && readme.includes('(Version ' + pkg.version + ')') &&
  Array.from(readme.matchAll(/MinaStat-Setup-(\d[\d.]*\d)\.exe/g), (m) => m[1]).every((v) => v === pkg.version) && readme.includes('MinaStat-Setup-' + pkg.version + '.exe'));

console.log(`\n${pass} app contents checks passed`);
