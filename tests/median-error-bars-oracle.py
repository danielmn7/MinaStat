#!/usr/bin/env python3
"""Reference values for tests/median-error-bars.check.js: MinaStat's median error bars and box plot.

- Median: numpy.median.
- Quartiles by Prism's rule (rank p(n + 1); Hyndman & Fan 1996, definition 6):
  numpy.quantile(x, [0.25, 0.75], method='weibull').
- 95% CI of the median: scipy.stats.quantile_test(x, q=median, p=0.5).confidence_interval(0.95), the
  binomial order-statistic interval (Conover 1999; the interval Zar 2010 describes and Prism uses);
  NaN (written as null) when no interval reaches 95%. Its actual confidence, 1 - 2 binom.cdf(k - 1),
  k = binom.ppf(0.025), is composed from scipy.stats.binom.
- Box plot: matplotlib.cbook.boxplot_stats(x, whis=1.5): quartiles by numpy.percentile's linear method
  (Hyndman & Fan definition 7), Tukey whiskers at the most extreme values within 1.5 IQR of the box.

The samples are generated here (a fixed linear congruential sequence) and written with the results;
tests/median-error-bars-reference.R reads them from this file.
Run: python3 tests/median-error-bars-oracle.py > tests/median-error-bars-reference-scipy.json
"""
import json
import math

import matplotlib
import numpy as np
import scipy
from matplotlib import cbook
from scipy import stats


def samples():
    seed = 20261213

    def rnd():
        nonlocal seed
        seed = (seed * 1103515245 + 12345) % 2147483648
        return seed / 2147483648

    out = {}
    for n in list(range(1, 31)) + [37, 50, 68, 99, 100, 250, 1001]:
        out['n%d' % n] = [round(1 + rnd() * 50, 2) for _ in range(n)]
    out['ties'] = [3, 1, 2, 2, 2, 5, 2, 4, 2, 2, 3]
    out['negative'] = [-4.5, -1.25, 0, 2.75, -8, 3.5, -0.5, 1, -2.25, 6]
    out['all-equal'] = [7.5] * 8
    out['outliers'] = [10, 11, 12, 11.5, 10.5, 12.5, 11, 40, -15, 11.2, 10.8]
    out['two-values'] = [0.1, 1000]
    out['fixture9'] = [12, 3, 7, 21, 15, 9, 4, 18, 11]
    return out


def finite_or_none(v):
    return None if v is None or math.isnan(v) else float(v)


def reference(values):
    x = np.array(values, dtype=float)
    n = len(x)
    med = float(np.median(x))
    q1, q3 = (float(q) for q in np.quantile(x, [0.25, 0.75], method='weibull'))
    ci = stats.quantile_test(x, q=med, p=0.5).confidence_interval(confidence_level=0.95)
    k = int(stats.binom.ppf(0.025, n, 0.5))
    level = 1 - 2 * float(stats.binom.cdf(k - 1, n, 0.5)) if k >= 1 else None
    bs = cbook.boxplot_stats(x, whis=1.5)[0]
    return {
        'values': values, 'median': med, 'q1': q1, 'q3': q3,
        'ciLo': finite_or_none(float(ci.low)), 'ciHi': finite_or_none(float(ci.high)), 'level': level,
        'box': {'q1': float(bs['q1']), 'med': float(bs['med']), 'q3': float(bs['q3']),
                'whislo': float(bs['whislo']), 'whishi': float(bs['whishi']),
                'fliers': sorted(float(f) for f in bs['fliers'])},
    }


print(json.dumps({
    'numpy': np.__version__, 'scipy': scipy.__version__, 'matplotlib': matplotlib.__version__,
    'samples': {name: reference(v) for name, v in samples().items()},
}, indent=1))
