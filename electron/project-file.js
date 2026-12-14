// MinaStat — .statlab project packages: one self-contained file holding the project and
// every image file it lists. A package is a plain ZIP file that any unzip tool can open:
//   mimetype        "application/vnd.statlab.project+zip" (first, stored: readable at byte 38)
//   assets/<sha256>.<png|jpg|tif|svg|pdf>   the image files listed in the project's "assets", as they are (stored)
//   manifest.json   format, versions and the SHA-256 of every entry
//   project.json    the project, as saved in .json projects
// Writing is deterministic: the same project always gives the same bytes. Only the files
// named by their SHA-256 are written; nothing derived from them is.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const Zip = require('../js/zip.js');

const MIMETYPE = 'application/vnd.statlab.project+zip';
const FORMAT = 'statlab-project';
const FORMAT_VERSION = 1;   // the container; the project schema has its own version ("v")
const PROJECT = 'project.json';
const EXT = { png: 'png', jpeg: 'jpg', tiff: 'tif', svg: 'svg', pdf: 'pdf' };
const ID = /^[0-9a-f]{64}$/;
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const notProject = (why) => new Error('This file is not a MinaStat project (' + why + ').');
const damaged = (why) => new Error('The project file is damaged (' + why + '). Open an earlier copy or the recovery version.');

// 'package' | 'json' | 'unknown', from the first bytes rather than the file name.
function detect(bytes) {
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return 'package';
  const head = bytes.subarray(0, 64).toString('utf8').replace(/^\ufeff/, '').trimStart();
  return head.startsWith('{') ? 'json' : 'unknown';
}

function assetsOf(project) {
  const list = project && Array.isArray(project.assets) ? project.assets : [];
  const seen = new Set();
  return list.filter((a) => a && ID.test(a.id) && EXT[a.format] && !seen.has(a.id) && seen.add(a.id));
}

// projectJson: the project text exactly as it should be saved.
// original(id) → { ext, bytes } | null — the original image file (from the image store,
// or from the package being replaced). Returns { bytes: Buffer, missing: [id] }.
function writePackage(projectJson, { original, appVersion }) {
  const text = String(projectJson);
  const project = JSON.parse(text);
  const files = [], missing = [];
  for (const asset of assetsOf(project)) {
    const found = original(asset.id);
    // Never write bytes under a hash they do not have: a damaged cached copy counts as missing.
    if (!found || sha256(found.bytes) !== asset.id) { missing.push(asset.id); continue; }
    files.push({ name: `assets/${asset.id}.${EXT[asset.format]}`, bytes: found.bytes, method: 'store' });
  }
  files.push({ name: PROJECT, bytes: Buffer.from(text, 'utf8'), method: 'deflate' });
  files.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const entries = {};
  for (const f of files) entries[f.name] = 'sha256:' + sha256(f.bytes);
  const manifest = { format: FORMAT, formatVersion: FORMAT_VERSION, app: { name: 'MinaStat', version: String(appVersion || '') }, project: PROJECT, entries };
  const all = [{ name: 'mimetype', bytes: Buffer.from(MIMETYPE, 'latin1'), method: 'store' }, ...files,
    { name: 'manifest.json', bytes: Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8'), method: 'deflate' }];
  all.sort((a, b) => (a.name === 'mimetype' ? -1 : b.name === 'mimetype' ? 1 : a.name < b.name ? -1 : 1));
  const zip = Zip.write(all, { deflateRaw: (b) => zlib.deflateRawSync(b, { level: 9 }) });
  return { bytes: Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength), missing };
}

// → { projectJson, originals: [{ id, ext, bytes }], missing: [{ id, name }], newer, formatVersion, notices }
// Throws when the package is not a MinaStat project or its project.json is damaged. A
// missing or damaged image only adds a notice; the project still opens.
function readPackage(bytes) {
  let entries;
  try { entries = Zip.list(bytes); } catch (e) { throw notProject(e.message); }
  const byName = new Map(entries.map((e) => [e.name, e]));
  const inflate = (b) => zlib.inflateRawSync(b);
  const text = (entry, what) => {
    try { return Buffer.from(Zip.extract(entry, inflate)).toString('utf8'); } catch (e) { throw damaged(what + ': ' + e.message); }
  };
  if (!entries.length || entries[0].name !== 'mimetype' || text(entries[0], 'mimetype') !== MIMETYPE) throw notProject('no MinaStat mimetype');
  let manifest;
  try { manifest = JSON.parse(text(byName.get('manifest.json') || {}, 'manifest')); } catch (e) { throw /damaged/.test(e.message) ? e : damaged('manifest'); }
  if (!byName.has('manifest.json') || !manifest || manifest.format !== FORMAT || !Number.isInteger(manifest.formatVersion)) throw notProject('unknown manifest');
  const name = typeof manifest.project === 'string' ? manifest.project : PROJECT;
  const projectEntry = byName.get(name);
  if (!projectEntry) throw damaged('project.json is missing');
  const projectJson = text(projectEntry, 'project.json');
  if (!manifest.entries || manifest.entries[name] !== 'sha256:' + sha256(Buffer.from(projectJson, 'utf8'))) throw damaged('project.json does not match its checksum');
  let project;
  try { project = JSON.parse(projectJson); } catch (e) { throw damaged('project.json is not valid JSON'); }
  if (!project || typeof project !== 'object' || Array.isArray(project)) throw notProject('project.json holds no project');

  const originals = [], missing = [];
  for (const asset of assetsOf(project)) {
    const entry = byName.get(`assets/${asset.id}.${EXT[asset.format]}`);
    let data = null;
    try { data = entry ? Buffer.from(Zip.extract(entry, inflate)) : null; } catch (e) { data = null; }
    if (data && sha256(data) === asset.id) originals.push({ id: asset.id, ext: EXT[asset.format], bytes: data });
    else missing.push({ id: asset.id, name: String(asset.name || asset.id.slice(0, 12)) });
  }
  const notices = missing.length ? [`${missing.length === 1 ? 'One attached file' : missing.length + ' attached files'} could not be restored from this file: ` +
    missing.map((m) => m.name).join(', ') + '. The rest of the project opened.'] : [];
  return { projectJson, originals, missing, newer: manifest.formatVersion > FORMAT_VERSION, formatVersion: manifest.formatVersion, notices };
}

// Writes a temporary file beside the target, flushes it to disk and renames it over the
// target, so a crash or a sync conflict leaves either the old file or the new one, never half.
function atomicWrite(file, bytes) {
  const temp = path.join(path.dirname(file), `.${path.basename(file)}.${crypto.randomUUID()}.tmp`);
  let fd = null;
  try {
    fd = fs.openSync(temp, 'wx');
    fs.writeFileSync(fd, bytes);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(temp, file);
  } catch (e) {
    if (fd !== null) { try { fs.closeSync(fd); } catch (_) { /* already failing */ } }
    try { fs.rmSync(temp, { force: true }); } catch (_) { /* best-effort cleanup */ }
    throw e;
  }
}

module.exports = { detect, writePackage, readPackage, atomicWrite, MIMETYPE, FORMAT_VERSION };
