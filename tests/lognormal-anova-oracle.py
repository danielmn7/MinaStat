"""SciPy reference values for the lognormal one-way ANOVA's comparisons (project version 29).

Reads the fixtures written by tests/lognormal-anova-reference.R and adds, on the natural logarithms:
Dunnett's test of each group against the first (scipy.stats.dunnett, which integrates the
multivariate t by quasi-Monte Carlo: about three digits) and Games-Howell for every pair
(scipy.stats.tukey_hsd(equal_var=False)). Each comparison is written in MinaStat's direction, the
group over the control for Dunnett and the first of the pair over the second otherwise, as the ratio
of geometric means and its 95% interval (exp of the difference of mean logarithms and its interval).

Run: /usr/local/bin/python3 -I tests/lognormal-anova-oracle.py
     → tests/lognormal-anova-reference-scipy.json (SciPy 1.17.1 used)
"""
import json
import math
import sys

import numpy as np
import scipy
from scipy import stats

with open('tests/lognormal-anova-reference.json') as f:
    ref = json.load(f)

out = {'scipy': scipy.__version__, 'python': sys.version.split()[0]}
for key in ('il6', 'unequal'):
    groups = ref[key]['groups']
    names = [g['name'] for g in groups]
    logs = [np.log(np.asarray(g['values'], dtype=float)) for g in groups]
    # Dunnett, every group against the first; fixed seed so the frozen values are reproducible.
    d = stats.dunnett(*logs[1:], control=logs[0], rng=np.random.default_rng(29))
    ci = d.confidence_interval(confidence_level=0.95)
    dunnett = []
    for i in range(1, len(names)):
        diff = float(np.mean(logs[i]) - np.mean(logs[0]))
        dunnett.append({'a': names[i], 'b': names[0], 'ratio': math.exp(diff), 'p': float(d.pvalue[i - 1]),
                        'lo': math.exp(float(ci.low[i - 1])), 'hi': math.exp(float(ci.high[i - 1]))})
    gh = stats.tukey_hsd(*logs, equal_var=False)
    gci = gh.confidence_interval(confidence_level=0.95)
    games = []
    for i in range(len(names) - 1):
        for j in range(i + 1, len(names)):
            games.append({'a': names[i], 'b': names[j], 'ratio': math.exp(float(np.mean(logs[i]) - np.mean(logs[j]))),
                          'p': float(gh.pvalue[i, j]), 'lo': math.exp(float(gci.low[i, j])), 'hi': math.exp(float(gci.high[i, j]))})
    out[key] = {'dunnett': dunnett, 'gamesHowell': games,
                'source': 'scipy.stats.dunnett(control = first group); scipy.stats.tukey_hsd(equal_var=False)'}

with open('tests/lognormal-anova-reference-scipy.json', 'w') as f:
    json.dump(out, f, indent=2)
print('wrote tests/lognormal-anova-reference-scipy.json')
