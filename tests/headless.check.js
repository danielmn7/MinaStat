// Electron test runs can be made headless (STATLAB_HEADLESS=1): every Electron suite
// loads tests/support/headless.js before Electron, and the app window honours it.
// Run: node tests/headless.check.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let pass = 0;
function ok(name, condition) { assert.ok(condition, name); console.log('PASS', name); pass++; }

ok('the headless helper exists', fs.existsSync(path.join(__dirname, 'support', 'headless.js')));

const suites = fs.readdirSync(__dirname)
  .filter((f) => f.endsWith('.check.js') && f !== path.basename(__filename))
  .filter((f) => fs.readFileSync(path.join(__dirname, f), 'utf8').includes("require('electron')"));
ok('the Electron suites are found', suites.length >= 11);

const late = suites.filter((f) => {
  const s = fs.readFileSync(path.join(__dirname, f), 'utf8');
  const helper = s.indexOf("require('./support/headless')");
  return helper < 0 || helper > s.indexOf("require('electron')");
});
assert.deepStrictEqual(late, [], 'these Electron suites do not load tests/support/headless.js before Electron');
ok('every Electron suite loads the headless helper before Electron', true);

const main = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8');
ok('the app window is created hidden when STATLAB_HEADLESS=1', main.includes("show: process.env.STATLAB_HEADLESS !== '1'"));

console.log(`\n${pass} headless test checks passed`);
