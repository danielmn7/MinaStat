/*
 * zip.js — reads and writes ZIP archives. Pure: runs in the browser and in Node, with
 * compression injected ({ inflateRaw } to read, { deflateRaw } to write; in Node
 * zlib.inflateRawSync / deflateRawSync, in the browser DecompressionStream).
 *
 *   Zip.list(bytes)                    → [{ name, method, flags, crc, size, compressedSize, offset, data }]
 *                                        from the central directory; nothing is inflated yet
 *   Zip.extract(entry, inflateRaw)     → the entry's bytes, CRC-32 and size checked
 *                                        (a Promise when inflateRaw is asynchronous)
 *   Zip.read(bytes, { inflateRaw })    → Promise<Map<name, Uint8Array>>
 *   Zip.write(entries, { deflateRaw }) → Uint8Array; entries = [{ name, bytes, method: 'store'|'deflate' }],
 *                                        written in the order given. Deterministic: every
 *                                        timestamp is 1980-01-01 00:00, names are UTF-8, no extra fields.
 *
 * Refused: encrypted entries, compression other than stored/deflate, ZIP64 (over 4 GB or
 * 65,535 entries), unsafe names (absolute, drive letters, backslashes, empty, "." or ".."
 * segments) and names that differ only in case.
 */
const Zip = (function () {
  'use strict';

  const SIG_LOCAL = 0x04034b50, SIG_CENTRAL = 0x02014b50, SIG_END = 0x06054b50;
  const FLAG_ENCRYPTED = 0x0001, FLAG_UTF8 = 0x0800, DOS_DATE_1980 = 0x0021, MAX32 = 0xffffffff;
  const TOO_LARGE = 'larger than 4 GB or more than 65,535 files, which MinaStat ZIP files cannot hold';

  const CRC_TABLE = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
    return t;
  })();
  function crc32(bytes) {
    let c = -1;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  }
  function toBytes(x) {
    if (x instanceof Uint8Array) return x;
    if (x instanceof ArrayBuffer) return new Uint8Array(x);
    if (ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
    throw new Error('ZIP data must be bytes.');
  }
  const utf8 = (b) => new TextDecoder('utf-8').decode(b);
  const latin1 = (b) => { let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
  const damaged = (what) => new Error('The ZIP file is damaged (' + what + ').');

  function unsafeName(name) {
    if (!name || name.startsWith('/') || name.includes('\\') || name.includes('\0') || /^[A-Za-z]:/.test(name)) return true;
    return name.replace(/\/$/, '').split('/').some((s) => s === '' || s === '.' || s === '..');
  }

  function list(input) {
    const b = toBytes(input);
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const u16 = (o) => dv.getUint16(o, true), u32 = (o) => dv.getUint32(o, true);
    if (b.length < 22) throw new Error('Not a ZIP file.');
    let end = -1;
    for (let i = b.length - 22, stop = Math.max(0, b.length - 22 - 65535); i >= stop; i--) if (u32(i) === SIG_END) { end = i; break; }
    if (end < 0) throw new Error('Not a ZIP file (no end-of-directory record).');
    const count = u16(end + 10), cdSize = u32(end + 12), cdOffset = u32(end + 16);
    if (count === 0xffff || cdSize === MAX32 || cdOffset === MAX32) throw new Error('The ZIP file is ' + TOO_LARGE + ' (ZIP64).');
    if (cdOffset + cdSize > end) throw damaged('central directory');
    const out = [], seen = new Set();
    let p = cdOffset;
    for (let k = 0; k < count; k++) {
      if (p + 46 > end || u32(p) !== SIG_CENTRAL) throw damaged('central directory');
      const flags = u16(p + 8), method = u16(p + 10), crc = u32(p + 16), compressedSize = u32(p + 20), size = u32(p + 24);
      const nameLen = u16(p + 28), extraLen = u16(p + 30), commentLen = u16(p + 32), offset = u32(p + 42);
      if (p + 46 + nameLen > end) throw damaged('central directory');
      const raw = b.subarray(p + 46, p + 46 + nameLen);
      const name = flags & FLAG_UTF8 ? utf8(raw) : latin1(raw);
      p += 46 + nameLen + extraLen + commentLen;
      if (unsafeName(name)) throw new Error('Unsafe name in the ZIP file: "' + name + '".');
      const key = name.toLowerCase();
      if (seen.has(key)) throw new Error('Duplicate name in the ZIP file: "' + name + '".');
      seen.add(key);
      if (flags & FLAG_ENCRYPTED) throw new Error('"' + name + '" is encrypted; encrypted ZIP entries are not supported.');
      if (name.endsWith('/')) continue;   // a folder
      if (method !== 0 && method !== 8) throw new Error('"' + name + '" uses an unsupported compression method (' + method + ').');
      if (compressedSize === MAX32 || size === MAX32 || offset === MAX32) throw new Error('The ZIP file is ' + TOO_LARGE + ' (ZIP64).');
      // The local header only locates the data: streamed writers leave its sizes empty.
      if (offset + 30 > b.length || u32(offset) !== SIG_LOCAL) throw damaged('local header of "' + name + '"');
      const start = offset + 30 + u16(offset + 26) + u16(offset + 28);
      if (start + compressedSize > b.length) throw damaged('"' + name + '" is cut short');
      out.push({ name, method, flags, crc, size, compressedSize, offset, data: b.subarray(start, start + compressedSize) });
    }
    return out;
  }

  function verify(entry, data) {
    const bytes = toBytes(data);
    if (bytes.length !== entry.size || crc32(bytes) !== entry.crc) throw new Error('"' + entry.name + '" is damaged (CRC-32 or size mismatch).');
    return bytes;
  }
  function extract(entry, inflateRaw) {
    if (entry.method === 0) return verify(entry, entry.data);
    if (typeof inflateRaw !== 'function') throw new Error('No inflater was given for compressed ZIP entries.');
    const fail = (e) => { throw new Error('"' + entry.name + '" is damaged (' + e.message + ').'); };
    let out;
    try { out = inflateRaw(entry.data); } catch (e) { fail(e); }
    return out && typeof out.then === 'function' ? out.then((bytes) => verify(entry, bytes), fail) : verify(entry, out);
  }
  async function read(bytes, { inflateRaw } = {}) {
    const map = new Map();
    for (const entry of list(bytes)) map.set(entry.name, await extract(entry, inflateRaw));
    return map;
  }

  function write(entries, { deflateRaw } = {}) {
    const parts = [], central = [], seen = new Set();
    let offset = 0;
    for (const e of entries) {
      const name = String(e.name);
      if (unsafeName(name) || name.endsWith('/')) throw new Error('Unsafe name for a ZIP entry: "' + name + '".');
      if (seen.has(name.toLowerCase())) throw new Error('Duplicate name for a ZIP entry: "' + name + '".');
      seen.add(name.toLowerCase());
      if (e.method !== 'store' && e.method !== 'deflate') throw new Error('ZIP entry method must be "store" or "deflate".');
      const data = toBytes(e.bytes), deflate = e.method === 'deflate';
      if (deflate && typeof deflateRaw !== 'function') throw new Error('No deflater was given for compressed ZIP entries.');
      const body = deflate ? toBytes(deflateRaw(data)) : data;
      const nameBytes = new TextEncoder().encode(name);
      const version = deflate ? 20 : 10, method = deflate ? 8 : 0, crc = crc32(data);
      if (data.length >= MAX32 || offset + 30 + nameBytes.length + body.length >= MAX32) throw new Error('The project is ' + TOO_LARGE + '.');
      const h = new Uint8Array(30 + nameBytes.length), dv = new DataView(h.buffer);
      dv.setUint32(0, SIG_LOCAL, true); dv.setUint16(4, version, true); dv.setUint16(6, FLAG_UTF8, true); dv.setUint16(8, method, true);
      dv.setUint16(10, 0, true); dv.setUint16(12, DOS_DATE_1980, true); dv.setUint32(14, crc, true);
      dv.setUint32(18, body.length, true); dv.setUint32(22, data.length, true); dv.setUint16(26, nameBytes.length, true); dv.setUint16(28, 0, true);
      h.set(nameBytes, 30);
      parts.push(h, body);
      central.push({ nameBytes, version, method, crc, compressedSize: body.length, size: data.length, offset });
      offset += h.length + body.length;
    }
    if (central.length > 0xfffe) throw new Error('The project is ' + TOO_LARGE + '.');
    const cdOffset = offset;
    for (const c of central) {
      const h = new Uint8Array(46 + c.nameBytes.length), dv = new DataView(h.buffer);
      dv.setUint32(0, SIG_CENTRAL, true); dv.setUint16(4, 20, true); dv.setUint16(6, c.version, true); dv.setUint16(8, FLAG_UTF8, true);
      dv.setUint16(10, c.method, true); dv.setUint16(12, 0, true); dv.setUint16(14, DOS_DATE_1980, true); dv.setUint32(16, c.crc, true);
      dv.setUint32(20, c.compressedSize, true); dv.setUint32(24, c.size, true); dv.setUint16(28, c.nameBytes.length, true);
      dv.setUint32(42, c.offset, true);   // extra, comment, disk, attributes: all 0
      h.set(c.nameBytes, 46);
      parts.push(h);
      offset += h.length;
    }
    if (offset + 22 >= MAX32) throw new Error('The project is ' + TOO_LARGE + '.');
    const end = new Uint8Array(22), dv = new DataView(end.buffer);
    dv.setUint32(0, SIG_END, true); dv.setUint16(8, central.length, true); dv.setUint16(10, central.length, true);
    dv.setUint32(12, offset - cdOffset, true); dv.setUint32(16, cdOffset, true);
    parts.push(end);
    const out = new Uint8Array(offset + 22);
    let at = 0;
    for (const part of parts) { out.set(part, at); at += part.length; }
    return out;
  }

  return { list, extract, read, write, crc32 };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Zip;
