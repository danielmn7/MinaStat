// THIRD_PARTY_NOTICES.md lists exactly the npm packages that ship with the app (every
// non-dev entry of package-lock.json), with their locked version and license, and carries
// each package's own license text. Code that says it is under the Apache License 2.0
// requires that license's full text. The packaged app includes the notices and MinaStat's
// own LICENSE. The app ships no npm package at all; the checks stay general so that
// adding a dependency without its notice fails here.
// Run: node tests/third-party-notices.check.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let pass = 0;
function ok(name, condition) { assert.ok(condition, name); console.log('PASS', name); pass++; }

const root = path.join(__dirname, '..');
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const notices = fs.readFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), 'utf8');
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const flatNotices = flat(notices);

// Non-dev entries ship, optional dependencies included: nothing is exempt.
const key = (p) => `${p.name}@${p.version} ${p.license}`;
const shipped = Object.entries(lock.packages).filter(([k, p]) => k.startsWith('node_modules/') && !p.dev)
  .map(([k, p]) => ({ dir: k, name: k.slice(k.lastIndexOf('node_modules/') + 'node_modules/'.length), version: p.version, license: p.license }));
const rows = Array.from(notices.matchAll(/^\| (\S+) \| (\S+) \| ([^|]+?) \|/gm), (m) => ({ name: m[1], version: m[2], license: m[3] }))
  .filter((r) => r.name !== 'Package' && !/^-+$/.test(r.name));

ok('package.json and package-lock.json agree on what ships', JSON.stringify(Object.keys(pkg.dependencies || {}).sort()) === JSON.stringify(Object.keys(lock.packages[''].dependencies || {}).sort()) &&
  Object.keys(pkg.dependencies || {}).every((d) => shipped.some((s) => s.name === d)) && lock.packages[''].version === pkg.version);
assert.deepStrictEqual(rows.map(key).sort(), shipped.map(key).sort(), 'the THIRD_PARTY_NOTICES.md table differs from the shipped packages in package-lock.json');
ok('the notices list exactly the shipped packages, with their locked versions and licenses', true);
ok('each package has its license section', shipped.every((s) => notices.includes(`\n## ${s.name} ${s.version}\n`)));
ok('when nothing ships, the notices say so in words', shipped.length > 0 || /ships no third-party npm packages/.test(flatNotices));

// With dependencies installed, compare against the files themselves.
const installed = shipped.filter((s) => fs.existsSync(path.join(root, s.dir, 'package.json')));
if (installed.length !== shipped.length) console.log(`SKIP ${shipped.length - installed.length} shipped package(s) not installed; run npm install to check their license texts`);
const licenseFile = (s) => fs.readdirSync(path.join(root, s.dir)).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f));
const noText = installed.filter((s) => !licenseFile(s) || !flatNotices.includes(flat(fs.readFileSync(path.join(root, s.dir, licenseFile(s)), 'utf8'))));
assert.deepStrictEqual(noText.map((s) => s.name), [], 'these packages\' own license files are not reproduced in THIRD_PARTY_NOTICES.md');
ok('each installed package\'s own license file is reproduced word for word', true);

const mentionsApache = (dir) => fs.readdirSync(dir, { withFileTypes: true }).some((e) => (e.isDirectory()
  ? e.name !== 'node_modules' && mentionsApache(path.join(dir, e.name))
  : /\.(m?js|cjs)$/.test(e.name) && /Apache(?: License)?,? (?:Version )?2\.0/i.test(fs.readFileSync(path.join(dir, e.name), 'utf8'))));
const apacheIn = installed.filter((s) => /Apache-2\.0/.test(s.license) || mentionsApache(path.join(root, s.dir)));
const section = (s) => { const i = notices.indexOf(`\n## ${s.name} ${s.version}\n`), j = notices.indexOf('\n## ', i + 1); return i < 0 ? '' : notices.slice(i, j < 0 ? undefined : j); };
ok('code under the Apache License 2.0 is shipped with its full text, and its package section says so', apacheIn.length === 0 ||
  (/Apache License\s+Version 2\.0, January 2004/.test(notices) && flatNotices.includes('END OF TERMS AND CONDITIONS') && apacheIn.every((s) => /Apache License 2\.0/.test(section(s)))));
ok('the packaged app includes the notices and MinaStat\'s own license, and packs no node_modules by hand',
  ['THIRD_PARTY_NOTICES.md', 'LICENSE'].every((f) => pkg.build.files.includes(f)) && !pkg.build.files.some((f) => /node_modules/.test(f)));
console.log(`\n${pass} third-party notice checks passed`);
