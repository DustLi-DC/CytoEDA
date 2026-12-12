"""Adaptive mean solution for the linear two-counter validation problem only."""
from dataclasses import dataclass

import numpy as np
from scipy.integrate import solve_ivp

from .linear_process import LinearProcess
from .numeric_inputs import count, nonnegative, numeric_vector


@dataclass(frozen=True)
class Solution:
    status: str
    attempts: tuple[tuple[str, str], ...]
    times: np.ndarray | None = None
    values: np.ndarray | None = None


class _BudgetExceeded(RuntimeError):
    pass


def solve_linear(process: LinearProcess, times, *, max_evals=5000,
                 rtol=1e-8, atol=1e-10) -> Solution:
    """Use a separate derivative-call budget per method. Never return a partial path."""
    t = numeric_vector(times, "times")
    if (t.ndim != 1 or len(t) < 2 or not np.isfinite(t).all() or t[0] != 0
            or np.any(np.diff(t) <= 0)):
        raise ValueError("times")
    count(max_evals, "max_evals", 1)
    if not nonnegative(rtol, "rtol") or not nonnegative(atol, "atol"):
        raise ValueError("tolerances")

    attempts = []
    calls = 0

    def derivative(_, state):
        nonlocal calls
        calls += 1
        if calls > max_evals:
            raise _BudgetExceeded()
        return process.drift(*state)

    for method in ("RK45", "BDF", "Radau"):
        calls = 0
        try:
            with np.errstate(over="raise", invalid="raise", divide="raise"):
                result = solve_ivp(derivative, (0.0, t[-1]), process.initial, method=method,
                                   t_eval=t, atol=atol, rtol=rtol)
            if not result.success or not np.array_equal(result.t, t):
                reason = "INCOMPLETE"
            elif not np.isfinite(result.y).all():
                reason = "NONFINITE"
            elif np.min(result.y) < -min(10 * atol, 1e-8):
                reason = "NEGATIVE"
            else:
                attempts.append((method, "OK"))
                return Solution("OK", tuple(attempts), result.t, np.maximum(result.y.T, 0.0))
        except _BudgetExceeded:
            reason = "EVAL_LIMIT"
        except (ArithmeticError, ValueError, np.linalg.LinAlgError) as exc:
            reason = type(exc).__name__
        attempts.append((method, reason))
    return Solution("ODE_SOLVER_FAILED", tuple(attempts))
