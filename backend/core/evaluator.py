"""Post-hoc analysis of scalar time series and independent binary samples.

No model, component identifiers, search objective, or default thresholds are
assumed here. The caller supplies the reference levels and tolerances.
"""
from collections import Counter
from dataclasses import dataclass
from math import fsum, hypot, sqrt
from statistics import NormalDist

import numpy as np
from scipy.stats import fisher_exact

from .numeric_inputs import count, nonnegative, numeric_vector


@dataclass(frozen=True)
class Assessment:
    expected: int
    status: str
    reason: str | None
    mean: float
    drift: float
    outside_fraction: float
    t50: float | None
    t50_reason: str | None


def _window(t, y, start, stop, step, expected, limit):
    # Clip at both endpoints, including segments with no samples in the window.
    knots = np.r_[start, t[(t > start) & (t < stop)], stop]
    if step:
        left = y[np.searchsorted(t, knots[:-1], side="right") - 1]
        right = left
    else:
        edges = np.interp(knots, t, y)
        left, right = edges[:-1], edges[1:]
    weights = np.diff(knots) / (stop - start)
    mean = fsum(weights * (left * 0.5 + right * 0.5))
    # Positive margin means outside. Equality at the threshold is allowed.
    a, b = (limit - left, limit - right) if expected else (left - limit, right - limit)
    share = ((a > 0) & (b > 0)).astype(float)
    cross = (a > 0) != (b > 0)
    share[cross] = np.maximum(a[cross], b[cross]) / np.abs(a[cross] - b[cross])
    return mean, min(1.0, fsum(weights * share))


def _delay(t, y, final, eps, step):
    change = final - y[0]
    if abs(change) < eps:
        return None, "no_transition"
    midpoint = y[0] + change * 0.5
    hits = np.flatnonzero(y >= midpoint if change > 0 else y <= midpoint)
    if not hits.size:
        return None, "not_reached"
    i = hits[0]
    if step or i == 0:
        return float(t[i]), None
    fraction = (midpoint - y[i - 1]) / (y[i] - y[i - 1])
    return float(t[i - 1] + fraction * (t[i] - t[i - 1])), None


def _trajectory(times, values, interpolation, eps):
    t = numeric_vector(times, "times")
    y = numeric_vector(values, "values")
    if (t.ndim != 1 or t.size < 2 or t.shape != y.shape or not np.isfinite(t).all()
            or not np.isfinite(y).all() or t[0] != 0 or np.any(np.diff(t) <= 0)
            or np.any(y < 0)):
        raise ValueError("trajectory")
    if interpolation not in ("step", "linear") or not nonnegative(eps, "eps"):
        raise ValueError("interpolation or eps")
    return t, y, interpolation == "step"


def response_delay(times, values, *, reference, eps, interpolation):
    """Measure a possibly truncated record against an independently supplied level."""
    t, y, step = _trajectory(times, values, interpolation, eps)
    return _delay(t, y, nonnegative(reference, "reference"), eps, step)


def assess(times, values, *, expected, low, high, eps_ss, eps, interpolation):
    """Use the last fifth. Relative drift is symmetric with an absolute floor eps."""
    t, y, step = _trajectory(times, values, interpolation, eps)
    if count(expected, "expected") > 1:
        raise ValueError("expected")
    if nonnegative(low, "low") >= nonnegative(high, "high"):
        raise ValueError("thresholds")
    nonnegative(eps_ss, "eps_ss")
    start, mid, end = 0.8 * t[-1], 0.9 * t[-1], t[-1]
    if not start < mid < end:
        raise ValueError("window")
    limit = high if expected else low
    left, a = _window(t, y, start, mid, step, expected, limit)
    right, b = _window(t, y, mid, end, step, expected, limit)
    mean = left * 0.5 + right * 0.5
    drift = abs(left - right) / max(left, right, eps)
    fraction = (a + b) * 0.5
    if drift > eps_ss:
        return Assessment(expected, "NON_STEADY", "drift", mean, drift, fraction,
                          None, "non_steady")
    if low < mean < high:
        reason = "gray_zone"
    elif (expected == 1 and mean <= low) or (expected == 0 and mean >= high):
        reason = "wrong_side"
    else:
        reason = None
    delay, cause = _delay(t, y, mean, eps, step)
    return Assessment(expected, "FAIL" if reason else "PASS", reason,
                      mean, drift, fraction, delay, cause)


def worst_ratio(results):
    """Keep both extrema. Do not silently drop a non-steady row or divide by zero."""
    rows = tuple(results)
    if any(r.status not in {"PASS", "FAIL"} for r in rows):
        return {"ratio": None, "reason": "incomplete"}
    on = min((r.mean for r in rows if r.expected), default=None)
    off = max((r.mean for r in rows if not r.expected), default=None)
    reason = "missing_class" if on is None or off is None else "zero_denominator" if off == 0 else None
    return {"min_on": on, "max_off": off, "reason": reason,
            "ratio": None if reason else on / off}


def wilson(failures, valid):
    """Two-sided 95% Wilson score interval for a failure proportion."""
    if count(failures, "failures") > count(valid, "valid"):
        raise ValueError("failures exceed valid")
    if not valid:
        return None
    z = NormalDist().inv_cdf(0.975)
    p = failures / valid
    scale = 1 + z**2 / valid
    center = (p + z**2 / (2 * valid)) / scale
    half = z * sqrt((p * (1 - p) + z**2 / (4 * valid)) / valid) / scale
    return (0.0 if not failures else center - half,
            1.0 if failures == valid else center + half)


def summarize(planned, outcomes):
    """Exactly one terminal status per started run. Unstarted slots are separate."""
    count(planned, "planned")
    totals = Counter(outcomes)
    allowed = ("PASS", "FAIL", "NON_STEADY", "ERROR", "CANCELLED")
    started = totals.total()
    if started > planned or set(totals).difference(allowed):
        raise ValueError("invalid terminal statuses")
    failed = totals["FAIL"]
    valid = totals["PASS"] + failed
    return {"planned": planned, "started": started, "not_started": planned - started,
            **{key: totals[key] for key in allowed}, "valid": valid,
            "coverage": valid / planned if planned else None,
            "failure_rate": failed / valid if valid else None, "wilson95": wilson(failed, valid)}


def compare(fail_a, n_a, fail_b, n_b, *, independent):
    """Two-sided Fisher exact test and Newcombe method 10, difference A minus B."""
    if independent is not True:
        raise ValueError("independent samples required")
    a, b = wilson(fail_a, n_a), wilson(fail_b, n_b)
    if a is None or b is None:
        return {"difference": None, "newcombe95": None, "fisher_p": None}
    p, q = fail_a / n_a, fail_b / n_b
    delta = p - q
    lower = delta - hypot(p - a[0], b[1] - q)
    upper = delta + hypot(a[1] - p, q - b[0])
    test = fisher_exact([[fail_a, n_a - fail_a], [fail_b, n_b - fail_b]],
                        alternative="two-sided")
    return {"difference": delta, "newcombe95": (lower, upper), "fisher_p": float(test.pvalue)}
