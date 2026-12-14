# D'Agostino-Pearson omnibus K2 for the one-group fixtures of tests/lognormal-reference.json, on
# the values and on their logarithms (lognormality tests), from SciPy's normaltest. Not part of
# `npm test` (needs SciPy); run after tests/lognormal-reference.R. The output is frozen in
# lognormal-reference-scipy.json and read by tests/lognormal.check.js.
#
#   python3 tests/lognormal-oracle.py
import json
import math
import os

import scipy
from scipy import stats

here = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, 'lognormal-reference.json'), encoding='utf-8') as f:
    ref = json.load(f)

out = {'generated': {'scipy': scipy.__version__}, 'one': {}}
for key, fixture in ref['one'].items():
    values = fixture['values']
    if len(values) < 8:
        continue  # MinaStat's D'Agostino-Pearson needs 8 values
    entry = {}
    for name, xs in (('raw', values), ('logs', [math.log(v) for v in values])):
        r = stats.normaltest(xs)
        entry[name] = {'K2': float(r.statistic), 'p': float(r.pvalue), 'source': 'scipy.stats.normaltest'}
    out['one'][key] = entry

with open(os.path.join(here, 'lognormal-reference-scipy.json'), 'w', encoding='utf-8') as f:
    json.dump(out, f, indent=2)
    f.write('\n')
print('wrote lognormal-reference-scipy.json')
