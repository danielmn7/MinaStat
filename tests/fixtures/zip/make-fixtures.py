#!/usr/bin/env python3
"""Regenerates the reference ZIP files for tests/zip.check.js with independent writers:
Python's zipfile module and Info-ZIP `zip` (streamed from stdin, so the entry uses a data
descriptor and the local header carries no sizes). Run: python3 tests/fixtures/zip/make-fixtures.py
Expected entry contents are recorded in manifest.json as SHA-256 values."""
import hashlib, json, os, subprocess, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
entries = {
    'data/sheet.json': json.dumps({'title': 'Sheet 1', 'columns': list(range(40))}).encode(),
    'notes/µm scale.txt': 'Scale: 0.65 µm per pixel\n'.encode(),
    'empty.txt': b'',
}
manifest = {}

path = os.path.join(HERE, 'python-zipfile.zip')
with zipfile.ZipFile(path, 'w') as z:
    z.writestr(zipfile.ZipInfo('data/', (1980, 1, 1, 0, 0, 0)), b'')            # a folder entry
    for name, data in entries.items():
        info = zipfile.ZipInfo(name, (2024, 5, 6, 7, 8, 10))
        info.compress_type = zipfile.ZIP_STORED if name.endswith('.txt') else zipfile.ZIP_DEFLATED
        z.writestr(info, data)
manifest['python-zipfile.zip'] = {name: hashlib.sha256(data).hexdigest() for name, data in entries.items()}

streamed = os.path.join(HERE, 'infozip-streamed.zip')
if os.path.exists(streamed):
    os.remove(streamed)
payload = ('a long repetitive line for deflate\n' * 50).encode()
# Output to a pipe (not a file) so zip cannot seek back: it writes a data descriptor (flag bit 3).
out = subprocess.run(['zip', '-q', '-X', '-', '-'], input=payload, capture_output=True, check=True).stdout   # entry name "-"
with open(streamed, 'wb') as f:
    f.write(out)
manifest['infozip-streamed.zip'] = {'-': hashlib.sha256(payload).hexdigest()}

with open(os.path.join(HERE, 'manifest.json'), 'w') as f:
    json.dump(manifest, f, indent=2, sort_keys=True)
    f.write('\n')
for name in manifest:
    with zipfile.ZipFile(os.path.join(HERE, name)) as z:
        print(name, [(i.filename, i.compress_type, hex(i.flag_bits), i.extra.hex()) for i in z.infolist()])
