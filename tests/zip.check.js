// ZIP reading and writing shared by .statlab projects and .prism import (pure Node).
// MinaStat's writer is checked with independent readers (Python zipfile, Info-ZIP unzip), and its
// reader with files from independent writers (tests/fixtures/zip, made by make-fixtures.py).
// Run: node tests/zip.check.js
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');
const Zip = require('../js/zip.js');

let pass = 0;
function ok(name, condition) { assert.ok(condition, name); console.log('PASS', name); pass++; }
const inflateRaw = (b) => zlib.inflateRawSync(b);
const deflateRaw = (b) => zlib.deflateRawSync(b, { level: 9 });
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const u8 = (s) => new Uint8Array(Buffer.from(s, 'utf8'));
const same = (a, b) => Buffer.from(a).equals(Buffer.from(b));
const throwsWith = (fn, re) => { try { fn(); return false; } catch (e) { return re.test(e.message); } };

(async () => {
  // ---- written by MinaStat, read back ----
  const entries = [
    { name: 'mimetype', bytes: u8('application/x-test'), method: 'store' },
    { name: 'data/sheet.json', bytes: u8(JSON.stringify({ values: Array.from({ length: 300 }, (_, i) => i % 7) })), method: 'deflate' },
    { name: 'notes/µm scale.txt', bytes: u8('0.65 µm per pixel'), method: 'store' },
    { name: 'empty.txt', bytes: new Uint8Array(0), method: 'deflate' },
  ];
  const zip = Zip.write(entries, { deflateRaw });
  const back = await Zip.read(zip, { inflateRaw });
  ok('a round trip of stored and deflated entries (UTF-8 name, empty file) keeps every byte',
    [...back.keys()].join() === entries.map((e) => e.name).join() && entries.every((e) => same(back.get(e.name), e.bytes)));
  ok('writing the same entries twice gives byte-identical files', same(Zip.write(entries, { deflateRaw }), zip));
  const listed = Zip.list(zip);
  const z = Buffer.from(zip);
  ok('entries keep their order; the first name starts at offset 30, so stored content is readable at a fixed offset',
    listed.map((e) => e.name).join() === entries.map((e) => e.name).join() && z.toString('latin1', 30, 38) === 'mimetype' && z.toString('latin1', 38, 56) === 'application/x-test');
  ok('every entry is dated 1980-01-01 00:00 with UTF-8 names, and deflate is used only where asked',
    listed.every((e) => z.readUInt16LE(e.offset + 10) === 0 && z.readUInt16LE(e.offset + 12) === 0x0021 && (e.flags & 0x0800)) &&
    listed.map((e) => e.method).join() === '0,8,0,8' && listed[1].compressedSize < listed[1].size);

  // ---- independent readers accept MinaStat's files ----
  const tmp = fs.mkdtempSync(path.join(process.env.SCRATCH || os.tmpdir(), 'zip-check-'));
  const file = path.join(tmp, 'statlab.zip');
  fs.writeFileSync(file, zip);
  const py = spawnSync('python3', ['-I', '-c', `
import sys, zipfile, hashlib, json
with zipfile.ZipFile(sys.argv[1]) as z:
    print(json.dumps({'bad': z.testzip(), 'files': {i.filename: [i.compress_type, hashlib.sha256(z.read(i)).hexdigest()] for i in z.infolist()}}))`, file], { encoding: 'utf8' });
  if (py.status === 0) {
    const r = JSON.parse(py.stdout);
    ok('Python zipfile reads every entry with matching content and method', r.bad === null &&
      entries.every((e) => r.files[e.name] && r.files[e.name][1] === sha(e.bytes) && r.files[e.name][0] === (e.method === 'store' ? 0 : 8)));
  } else console.log('SKIP Python zipfile is not available:', (py.stderr || py.error || '').toString().slice(0, 120));
  if (fs.existsSync('/usr/bin/unzip')) {
    const u = spawnSync('/usr/bin/unzip', ['-tq', file], { encoding: 'utf8' });
    ok('Info-ZIP unzip -t reports no errors', u.status === 0 && /No errors detected/.test(u.stdout));
  } else console.log('SKIP unzip is not available');

  // ---- files from independent writers ----
  const fixtures = path.join(__dirname, 'fixtures', 'zip');
  const expected = JSON.parse(fs.readFileSync(path.join(fixtures, 'manifest.json'), 'utf8'));
  const pyZip = await Zip.read(fs.readFileSync(path.join(fixtures, 'python-zipfile.zip')), { inflateRaw });
  ok('reads a Python zipfile archive (folder entry skipped, UTF-8 flag, stored and deflated)',
    [...pyZip.keys()].sort().join() === Object.keys(expected['python-zipfile.zip']).sort().join() &&
    [...pyZip].every(([name, bytes]) => sha(bytes) === expected['python-zipfile.zip'][name]));
  const streamed = await Zip.read(fs.readFileSync(path.join(fixtures, 'infozip-streamed.zip')), { inflateRaw });
  ok('reads an Info-ZIP archive streamed through a pipe (data descriptor, sizes only in the central directory)',
    streamed.size === 1 && sha(streamed.get('-')) === expected['infozip-streamed.zip']['-']);

  // ---- damage and unsafe archives are refused ----
  const damagedStored = Buffer.from(zip); damagedStored[38] ^= 1;
  const damagedEntry = Zip.list(damagedStored)[0];
  ok('a flipped byte in a stored entry fails its CRC-32 check', throwsWith(() => Zip.extract(damagedEntry, inflateRaw), /CRC/));
  const damagedDeflate = Buffer.from(zip); damagedDeflate[listed[1].offset + 30 + 'data/sheet.json'.length + 5] ^= 0xff;
  await assert.rejects(Zip.read(damagedDeflate, { inflateRaw }), /damaged/);
  ok('a damaged deflated entry is reported as damaged', true);
  const one = (name, opts = {}) => {
    const b = Buffer.from(Zip.write([{ name: 'x'.repeat(name.length), bytes: u8('data'), method: 'store' }], { deflateRaw }));
    const cd = b.readUInt32LE(b.length - 6);
    for (const at of [30, cd + 46]) b.write(name, at, 'latin1');                 // same length, so offsets stay valid
    if (opts.flags != null) { b.writeUInt16LE(opts.flags, 6); b.writeUInt16LE(opts.flags, cd + 8); }
    if (opts.method != null) { b.writeUInt16LE(opts.method, 8); b.writeUInt16LE(opts.method, cd + 10); }
    return b;
  };
  ok('unsafe names are refused when reading (.., absolute, drive letter, backslash, empty segment)',
    ['../x', 'a/../b', '/abs', 'C:x', 'a\\b', 'a//b'].every((n) => throwsWith(() => Zip.list(one(n)), /unsafe/i)));
  ok('unsafe names are refused when writing', throwsWith(() => Zip.write([{ name: '../x', bytes: u8(''), method: 'store' }], { deflateRaw }), /unsafe/i));
  const dup = Zip.write([{ name: 'A', bytes: u8('1'), method: 'store' }, { name: 'B', bytes: u8('2'), method: 'store' }], { deflateRaw });
  const dupB = Buffer.from(dup), cdB = dupB.readUInt32LE(dupB.length - 6);
  dupB.write('a', cdB + 46 + 46 + 1, 'latin1');   // second central entry: "B" → "a"
  ok('names that differ only in case are refused as duplicates', throwsWith(() => Zip.list(dupB), /duplicate/i) &&
    throwsWith(() => Zip.write([{ name: 'A', bytes: u8(''), method: 'store' }, { name: 'a', bytes: u8(''), method: 'store' }], { deflateRaw }), /duplicate/i));
  ok('encrypted entries are refused', throwsWith(() => Zip.list(one('x.txt', { flags: 0x0801 })), /encrypted/));
  ok('compression methods other than stored and deflate are refused', throwsWith(() => Zip.list(one('x.txt', { method: 12 })), /compression/));
  ok('a file that is not a ZIP, or is cut short, is refused', throwsWith(() => Zip.list(u8('{"tables": []}')), /Not a ZIP/) &&
    throwsWith(() => Zip.list(zip.subarray(0, zip.length - 10)), /Not a ZIP|damaged/));

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${pass} zip checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
