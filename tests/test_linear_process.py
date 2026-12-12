import json
from math import exp
from types import SimpleNamespace

import numpy as np
import pytest

from backend.core import ode_engine
from backend.core.gillespie_engine import sample_linear
from backend.core.linear_process import LinearProcess

solve = ode_engine.solve_linear


def test_ode_matches_decoupled_sum_and_difference():
    t = np.linspace(0, 3, 41)
    r = solve(LinearProcess(4, 1, 0.5, (3, 5)), t)
    assert r.attempts == (("RK45", "OK"),)
    # S' = 4 - S, D' = 4 - 2D. Initial S=8, D=-2.
    x, y = r.values.T
    np.testing.assert_allclose(x + y, 4 + 4 * np.exp(-t), atol=2e-7)
    np.testing.assert_allclose(x - y, 2 - 4 * np.exp(-2 * t), atol=2e-7)


def test_real_stiff_fallback():
    r = solve(LinearProcess(4, 1, 1000, (2, 0)), [0, 1, 2], max_evals=1600)
    assert r.attempts == (("RK45", "EVAL_LIMIT"), ("BDF", "OK"))
    assert r.values[-1].sum() == pytest.approx(4 - 2 * exp(-2), abs=1e-6)
    assert np.all(r.values >= 0)


def test_all_methods_exhausted():
    r = solve(LinearProcess(4, 1), [0, 2], max_evals=1)
    assert r.status == "ODE_SOLVER_FAILED" and r.values is None
    assert r.attempts == tuple((m, "EVAL_LIMIT") for m in ("RK45", "BDF", "Radau"))


def test_reject_large_negative_clip_roundoff(monkeypatch):
    def fake(*args, method, t_eval, **kwargs):
        err = {"RK45": -1.0, "BDF": np.nan, "Radau": -1e-12}[method]
        return SimpleNamespace(success=True, t=t_eval, y=np.array([[0, err], [0, 0]]))
    monkeypatch.setattr(ode_engine, "solve_ivp", fake)
    r = solve(LinearProcess(0, 1), [0, 1])
    assert [reason for _, reason in r.attempts] == ["NEGATIVE", "NONFINITE", "OK"]
    assert not r.values.any()


def sample(process, repeats=4, max_steps=256):
    return sample_linear(process, 2, repeats=repeats, master_seed=91, max_steps=max_steps)


@pytest.mark.parametrize("k", [0.0, 0.5])
def test_ssa_poisson_mean_and_variance(k):
    # Empty start: total count is Poisson with known finite-time mean.
    paths, _ = sample(LinearProcess(4, 1, k), repeats=4096)
    assert all(r.status == "OK" and r.times[-1] == 2 for r in paths)
    states = np.array([r.states[-1] for r in paths])
    total = states.sum(axis=1)
    mu = 4 * (1 - exp(-2))
    assert abs(total.mean() - mu) < 5 * (mu / len(paths))**0.5
    assert abs(total.var(ddof=1) - mu) < 5 * ((mu + 2 * mu**2) / len(paths))**0.5
    diff = 4 * (1 - exp(-2 * (1 + 2*k))) / (1 + 2*k)
    assert states[:, 1].mean() == pytest.approx((mu - diff) / 2, abs=0.09)


def test_exchange_conserves_count_at_every_event():
    paths, _ = sample(LinearProcess(0, 0, 1, (7, 0)))
    for r in paths:
        assert r.steps and all(x+y == 7 and min(x, y) >= 0 for x, y in r.states)
        assert np.all(np.diff(r.times) > 0)


def test_stream_prefix_reproducible_and_metadata_serializable():
    process = LinearProcess(4, 1)
    paths, meta = sample(process)
    assert paths == sample(process, repeats=7)[0][:4]
    assert json.loads(json.dumps(meta))["spawn_keys"] == [[0], [1], [2], [3]]
    assert len({r.times for r in paths}) == 4


def test_absorbing_zero_and_step_limit():
    zeros, _ = sample(LinearProcess(0, 1))
    assert all(r.steps == 0 and r.states == ((0, 0), (0, 0)) for r in zeros)
    broken, _ = sample(LinearProcess(100, 0), max_steps=1)
    assert all(r.status == "SIM_STEP_LIMIT_EXCEEDED" and r.steps == 1
               and not r.times and not r.states for r in broken)


@pytest.mark.parametrize("bad", [-1, float("nan"), float("inf"), True])
def test_bad_parameters(bad):
    with pytest.raises(ValueError):
        LinearProcess(1, bad)
    with pytest.raises(ValueError):
        solve(LinearProcess(1, 1), [0, bad])
    with pytest.raises(ValueError):
        sample(LinearProcess(1, 1), max_steps=bad)
