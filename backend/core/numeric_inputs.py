"""Strict scalar and time series input validation."""
from math import isfinite
from numbers import Real

import numpy as np


def numeric_vector(values, name):
    # A mixed Python sequence can lose booleans when cast directly to float.
    if isinstance(values, np.ndarray):
        if values.ndim != 1 or values.dtype.kind not in "iuf":
            raise ValueError(name)
        return values.astype(float, copy=False)
    try:
        return np.fromiter((nonnegative(x, name) for x in values), dtype=float)
    except TypeError as exc:
        raise ValueError(name) from exc


def nonnegative(value, name):
    if isinstance(value, bool) or not isinstance(value, Real) or not isfinite(value) or value < 0:
        raise ValueError(name)
    return float(value)


def count(value, name, minimum=0):
    if type(value) is not int or value < minimum:
        raise ValueError(name)
    return value
