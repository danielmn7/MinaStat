"""Reference values for MinaStat's permutation tests, from SciPy (released package).

Writes tests/permutation-reference.json, read by tests/permutation.check.js.
Run: python3 -I tests/permutation-oracle.py   (SciPy >= 1.15 for f_oneway(equal_var=False))

What produced each value:
- Exact P values: scipy.stats.permutation_test with n_resamples=np.inf, which counts every
  rearrangement. Two-sided P is P(|t| >= |t_obs|): the statistic |t| with alternative
  'greater'. SciPy's own 'two-sided' (twice the smaller one-sided P) is stored beside it as
  `pDoubled`, for comparison only; MinaStat does not use it.
- Welch's t: scipy.stats.ttest_ind(equal_var=False); paired: mean of x - y with
  permutation_type='samples' (each pair's two values swapped = its difference's sign
  flipped); three or more groups: scipy.stats.f_oneway(equal_var=False) (Welch's F).
- Monte Carlo cases: SciPy's exact P where it can be enumerated, otherwise SciPy's own
  random estimate (n_resamples=100000, seed 1); the check allows the sampling error.
- Holm-Sidak adjusted P values are composed here from SciPy's raw P values (no package for
  them is installed); BH and BY q values come from scipy.stats.false_discovery_control.
"""
import json, sys
from pathlib import Path
import numpy as np
from scipy import stats

def welch_t(x, y, axis=-1):
    return stats.ttest_ind(x, y, equal_var=False, axis=axis).statistic

def abs_welch_t(x, y, axis=-1):
    return np.abs(welch_t(x, y, axis=axis))

def mean_diff(x, y, axis=-1):
    return np.mean(x - y, axis=axis)

def abs_mean_diff(x, y, axis=-1):
    return np.abs(mean_diff(x, y, axis=axis))

def welch_f(*samples, axis=-1):
    return stats.f_oneway(*samples, equal_var=False, axis=axis).statistic

def perm(data, statistic, kind, alternative, exact=True):
    kw = dict(permutation_type=kind, vectorized=True, alternative=alternative)
    if exact:
        kw['n_resamples'] = np.inf
    else:
        kw['n_resamples'] = 100000
        kw['rng'] = np.random.default_rng(1)
    return float(stats.permutation_test(data, statistic, **kw).pvalue)

def two_group(x, y, paired=False, exact=True):
    kind = 'samples' if paired else 'independent'
    stat, abs_stat = (mean_diff, abs_mean_diff) if paired else (welch_t, abs_welch_t)
    out = {
        'two-sided': perm((x, y), abs_stat, kind, 'greater', exact),
        'greater': perm((x, y), stat, kind, 'greater', exact),
        'less': perm((x, y), stat, kind, 'less', exact),
        'pDoubled': perm((x, y), stat, kind, 'two-sided', exact),
    }
    if paired:
        d = np.array(x) - np.array(y)
        out['t'] = float(stats.ttest_rel(x, y).statistic)
        out['meanDiff'] = float(d.mean())
    else:
        out['t'] = float(welch_t(np.array(x), np.array(y)))
    return out

def holm_sidak(ps):
    m = len(ps); order = np.argsort(ps, kind='stable'); adj = [0.0] * m; prev = 0.0
    for r, i in enumerate(order):
        a = min(1.0, max(prev, 1 - (1 - ps[i]) ** (m - r))); adj[i] = a; prev = a
    return adj

CXCR3 = {
    'Wt': [26.6, 31, 29.9, 31.6],
    'CXCR3KO': [27.4, 23.4, 25.6, 25.7],
    'Wt spn': [50, 34.4, 35.5, 33.3, 40, 53.8, 37.5, 40, 35.1],
    'CXCR3KO spn': [30.1, 26.7, 35.6, 38.5, 32.5, 23.5, 35.7],
}

cases = {'twoGroup': [], 'paired': [], 'kGroup': [], 'posthoc': [], 'monteCarlo': []}

# Two independent groups, exact.
for name, x, y in [
    ('CXCR3: Wt vs Wt spn', CXCR3['Wt'], CXCR3['Wt spn']),
    ('CXCR3: CXCR3KO vs CXCR3KO spn', CXCR3['CXCR3KO'], CXCR3['CXCR3KO spn']),
    ('CXCR3: Wt spn vs CXCR3KO spn', CXCR3['Wt spn'], CXCR3['CXCR3KO spn']),
    ('ties within and between groups', [1, 2, 2, 3], [2, 3, 4, 4, 5]),
    ('very different SDs, larger group first', [5, 15, 8, 20, 1, 12], [10.1, 9.8, 10.3]),
    ('values near 1e6 (centring)', [1000000.12, 1000000.15, 1000000.11, 1000000.19], [1000000.21, 1000000.18, 1000000.25, 1000000.22, 1000000.2]),
    ('negative values, n = 2 and 7', [-3.5, -1.2], [-2.0, 0.4, 1.1, -0.7, 2.2, 0.0, 1.5]),
]:
    cases['twoGroup'].append({'name': name, 'x': x, 'y': y, 'ref': two_group(x, y)})

# Matched pairs, exact.
for name, x, y in [
    ('eight pairs', [12.1, 14.3, 11.8, 15.0, 13.2, 12.9, 14.8, 13.5], [11.0, 13.9, 12.2, 13.1, 12.0, 12.5, 13.0, 13.6]),
    ('a zero difference and tied differences', [5, 6, 7, 8, 9, 10], [5, 5, 6, 7, 7, 8]),
    ('every difference positive', [3.1, 4.2, 5.3, 6.4, 7.5], [1.0, 2.0, 3.0, 4.0, 5.0]),
]:
    cases['paired'].append({'name': name, 'x': x, 'y': y, 'ref': two_group(x, y, paired=True)})

# Three or more groups, exact.
for name, groups in [
    ('three groups of three', [[1, 2, 3], [4, 5, 6.5], [2, 8, 9]]),
    ('sizes 2, 3 and 4', [[3.2, 4.1], [5.5, 6.0, 7.2], [2.0, 9.5, 4.4, 8.8]]),
    ('four groups, sizes 2, 2, 3, 3', [[10.0, 11.5], [12.2, 14.0], [9.1, 15.3, 13.3], [16.0, 17.5, 15.1]]),
]:
    arrs = [np.array(g) for g in groups]
    cases['kGroup'].append({'name': name, 'groups': groups, 'ref': {
        'p': perm(tuple(arrs), welch_f, 'independent', 'greater'),
        'F': float(welch_f(*arrs)),
    }})

# Planned comparisons on the CXCR3 data: SciPy raw two-sided P (|t|), then the corrections.
names = list(CXCR3)
for label, pairs in [('three planned pairs', [[0, 2], [1, 3], [2, 3]]), ('every pair', [[i, j] for i in range(4) for j in range(i + 1, 4)])]:
    raw = [two_group(CXCR3[names[i]], CXCR3[names[j]])['two-sided'] for i, j in pairs]
    cases['posthoc'].append({'name': 'CXCR3, ' + label, 'groups': [CXCR3[n] for n in names], 'names': names, 'pairs': pairs, 'ref': {
        'raw': raw,
        'holm-sidak': holm_sidak(raw),
        'bonferroni': [min(1.0, p * len(raw)) for p in raw],
        'sidak': [1 - (1 - p) ** len(raw) for p in raw],
        'fdr-bh': [float(v) for v in stats.false_discovery_control(raw, method='bh')],
        'fdr-by': [float(v) for v in stats.false_discovery_control(raw, method='by')],
    }})

# Monte Carlo: MinaStat is forced to sample; SciPy gives the exact value where it can.
x, y = CXCR3['Wt spn'], CXCR3['CXCR3KO spn']
cases['monteCarlo'].append({'name': 'CXCR3 Wt spn vs CXCR3KO spn (11,440 rearrangements, sampled)', 'kind': 'twoGroup', 'x': x, 'y': y,
                            'exactMax': 0, 'ref': {'two-sided': two_group(x, y)['two-sided'], 'exact': True}})
px = [0.9, 1.7, -0.4, 2.2, 1.1, 0.3, 1.9, 2.5, -0.2, 1.4, 0.8, 1.6, 2.1, -0.6, 1.3, 0.5, 1.8, 0.7]
py = [0.2] * 18
cases['monteCarlo'].append({'name': '18 pairs (262,144 sign patterns, above the exact limit)', 'kind': 'paired', 'x': px, 'y': py,
                            'ref': {'two-sided': perm((np.array(px), np.array(py)), abs_mean_diff, 'samples', 'greater'), 'exact': True}})
arrs = [np.array(CXCR3[n]) for n in names]
cases['monteCarlo'].append({'name': 'CXCR3 permutation ANOVA (Welch F; too many rearrangements to count)', 'kind': 'kGroup', 'groups': [CXCR3[n] for n in names],
                            'ref': {'p': perm(tuple(arrs), welch_f, 'independent', 'greater', exact=False), 'exact': False, 'resamples': 100000, 'F': float(welch_f(*arrs))}})

out = {
    'about': __doc__.strip().splitlines()[0] + ' scipy ' + __import__('scipy').__version__ + ', numpy ' + np.__version__ + '. See tests/permutation-oracle.py for what produced each value.',
    'cases': cases,
}
path = Path(__file__).with_name('permutation-reference.json')
path.write_text(json.dumps(out, indent=1) + '\n')
print('wrote', path, {k: len(v) for k, v in cases.items()})
