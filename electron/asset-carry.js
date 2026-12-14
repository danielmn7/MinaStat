// MinaStat — images carried with a project. A project file may hold image files beside its
// data (project.json lists them under "assets"). MinaStat does not show or edit them; their
// original files are kept here, unchanged, between opening a project and saving it, so a save
// writes back every image the project came with.
//
// One file per image in `storeDir`, named <sha256>.<png|jpg|tif|svg|pdf>: the name is the
// SHA-256 of the file's bytes, so a file can always be checked against its name. Writes are
// atomic (a temporary file renamed into place) and a good file is never rewritten.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ID = /^[0-9a-f]{64}$/;
const EXTS = ['png', 'jpg', 'tif', 'svg', 'pdf'];
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

function open({ storeDir }) {
  const file = (id, ext) => path.join(storeDir, id + '.' + ext);
  // The stored file for an image id, or null.
  function pathOf(id) {
    if (typeof id !== 'string' || !ID.test(id)) return null;
    const ext = EXTS.find((e) => fs.existsSync(file(id, e)));
    return ext ? file(id, ext) : null;
  }
  // 'ok' when the stored file's bytes still have the hash it is named by; 'changed' or 'missing' otherwise.
  function verify({ id } = {}) {
    const stored = pathOf(id);
    if (!stored) return 'missing';
    try { return sha256(fs.readFileSync(stored)) === id ? 'ok' : 'changed'; } catch (e) { return 'missing'; }
  }
  // Keep an original. Bytes that do not have the hash `id` are refused.
  function put(id, ext, bytes) {
    if (typeof id !== 'string' || !ID.test(id)) throw new Error('Invalid image id');
    if (!EXTS.includes(ext)) throw new Error('Unsupported image type: ' + ext);
    if (sha256(bytes) !== id) throw new Error('The image does not match its checksum');
    const target = file(id, ext);
    if (fs.existsSync(target) && verify({ id }) === 'ok') return target;
    fs.mkdirSync(storeDir, { recursive: true });
    const temp = `${target}.${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`;
    try { fs.writeFileSync(temp, bytes, { flag: 'wx' }); fs.renameSync(temp, target); }
    catch (e) { try { fs.rmSync(temp, { force: true }); } catch (_) { /* best-effort cleanup */ } throw e; }
    return target;
  }
  return { put, path: pathOf, verify };
}

module.exports = { open };
