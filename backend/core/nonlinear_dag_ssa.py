"""Coupled Nonlinear Birth-Death Gillespie SSA aligned with `evaluator.py`.

Each replication uses an independent PCG64 stream spawned from `SeedSequence(master_seed)`.
Exact right-continuous step paths are assessed directly via `evaluator.assess(..., interpolation="step")`
and aggregated via `evaluator.summarize(repeats, outcomes)`.
"""
from __future__ import annotations
from dataclasses import dataclass
import math
import platform
from typing import Dict, List, Tuple
import numpy as np
import scipy

try:
    from numba import njit
except ImportError:  # pragma: no cover - optional accelerator fallback
    njit = None

from .evaluator import Assessment, assess, summarize
from .nonlinear_dag_ode import HostConfig, NodeParam
from .numeric_inputs import count, nonnegative

_STATUS_OK = 0
_STATUS_CONTINUE = 1
_STATUS_STEP_LIMIT = 2
_STATUS_NUMERIC_ERROR = 3
_RNG_CHUNK = 4096


@dataclass(frozen=True)
class SsaTrial:
    status: str  # "OK", "SIM_STEP_LIMIT_EXCEEDED", "NUMERIC_ERROR"
    spawn_key: Tuple[int, ...]
    steps: int
    assessment: Assessment | None
    sampled_output: List[float] | None


def _ssa_chunk_impl(
    counts: np.ndarray,
    s: np.ndarray,
    a_birth: np.ndarray,
    a_death: np.ndarray,
    ext_in: np.ndarray,
    in_offsets: np.ndarray,
    in_srcs: np.ndarray,
    out_offsets: np.ndarray,
    out_dsts: np.ndarray,
    ymin: np.ndarray,
    yspan: np.ndarray,
    inv_k: np.ndarray,
    n_hill: np.ndarray,
    delta0: np.ndarray,
    c_vec: np.ndarray,
    gamma_vec: np.ndarray,
    is_ideal: bool,
    mu_max: float,
    beta: float,
    l_bg: float,
    omega: float,
    inv_omega: float,
    horizon: float,
    out_i: int,
    t_now: float,
    steps: int,
    max_steps: int,
    exp_buf: np.ndarray,
    uni_buf: np.ndarray,
    rec_t: np.ndarray,
    rec_y: np.ndarray,
) -> Tuple[int, float, int, int]:
    """Advance one exact Gillespie SSA trajectory by up to len(exp_buf) steps.

    Returns (status_code, t_now, steps, n_recorded).
    Only appends to (rec_t, rec_y) when counts[out_i] changes, which represents
    the exact same right-continuous step function for `evaluator.assess(..., interpolation="step")`.
    """
    n = counts.shape[0]
    chunk = exp_buf.shape[0]
    rec = 0

    for idx in range(chunk):
        if t_now >= horizon:
            return _STATUS_OK, t_now, steps, rec

        total = 0.0
        if is_ideal:
            for i in range(n):
                b = omega * s[i]
                d = (gamma_vec[i] + mu_max) * counts[i]
                a_birth[i] = b
                a_death[i] = d
                total += b + d
        else:
            l_int = 0.0
            for i in range(n):
                l_int += c_vec[i] * s[i]
            mu_l = mu_max / (1.0 + beta * (l_bg + l_int))
            inv_load = omega / (1.0 + l_int)
            for i in range(n):
                b = inv_load * s[i]
                d = (gamma_vec[i] + mu_l) * counts[i]
                a_birth[i] = b
                a_death[i] = d
                total += b + d

        if not math.isfinite(total):
            return _STATUS_NUMERIC_ERROR, t_now, steps, rec
        if total == 0.0:
            return _STATUS_OK, t_now, steps, rec

        when = t_now + exp_buf[idx] / total
        if when > horizon:
            return _STATUS_OK, t_now, steps, rec
        if when <= t_now:
            return _STATUS_NUMERIC_ERROR, t_now, steps, rec
        if steps >= max_steps:
            return _STATUS_STEP_LIMIT, t_now, steps, rec

        mark = uni_buf[idx] * total
        acc = 0.0
        changed = -1
        for i in range(n):
            acc += a_birth[i]
            if mark < acc:
                counts[i] += 1
                changed = i
                break
        if changed < 0:
            for i in range(n):
                acc += a_death[i]
                if mark < acc:
                    if counts[i] > 0:
                        counts[i] -= 1
                        changed = i
                    break

        steps += 1
        t_now = when

        if changed == out_i:
            rec_t[rec] = when
            rec_y[rec] = counts[out_i] * inv_omega
            rec += 1

        if changed >= 0:
            d_start = out_offsets[changed]
            d_end = out_offsets[changed + 1]
            for di in range(d_start, d_end):
                j = out_dsts[di]
                x_in = ext_in[j]
                s_start = in_offsets[j]
                s_end = in_offsets[j + 1]
                for si in range(s_start, s_end):
                    x_in += counts[in_srcs[si]] * inv_omega
                ratio = x_in * inv_k[j]
                hill = 1.0 / (1.0 + (ratio ** n_hill[j]))
                s[j] = delta0[j] * (ymin[j] + yspan[j] * hill)

    return _STATUS_CONTINUE, t_now, steps, rec


_ssa_chunk_kernel = njit(cache=True)(_ssa_chunk_impl) if njit is not None else _ssa_chunk_impl


def _prepare_dag_arrays(
    nodes: List[NodeParam],
    edges: List[Tuple[str, str]],
    output_id: str,
    input_values: Dict[str, float],
    host: HostConfig,
) -> dict:
    n = len(nodes)
    node_idx = {nd.node_id: i for i, nd in enumerate(nodes)}
    out_i = node_idx[output_id]

    ext_in = np.zeros(n, dtype=np.float64)
    in_lists: List[List[int]] = [[] for _ in range(n)]
    out_lists: List[List[int]] = [[] for _ in range(n)]
    for src, dst in edges:
        if dst in node_idx:
            di = node_idx[dst]
            if src in node_idx:
                si = node_idx[src]
                in_lists[di].append(si)
                if di not in out_lists[si]:
                    out_lists[si].append(di)
            else:
                ext_in[di] += max(0.0, float(input_values.get(src, 0.0)))

    in_offsets = np.zeros(n + 1, dtype=np.int64)
    in_srcs_flat: List[int] = []
    out_offsets = np.zeros(n + 1, dtype=np.int64)
    out_dsts_flat: List[int] = []
    for i in range(n):
        in_srcs_flat.extend(in_lists[i])
        in_offsets[i + 1] = len(in_srcs_flat)
        out_dsts_flat.extend(out_lists[i])
        out_offsets[i + 1] = len(out_dsts_flat)

    ymin = np.array([nd.ymin for nd in nodes], dtype=np.float64)
    yspan = np.array([nd.ymax - nd.ymin for nd in nodes], dtype=np.float64)
    inv_k = np.array([1.0 / max(nd.k_val, 1e-12) for nd in nodes], dtype=np.float64)
    n_hill = np.array([nd.n_hill for nd in nodes], dtype=np.float64)
    gamma_vec = np.array([nd.gamma for nd in nodes], dtype=np.float64)
    delta0 = gamma_vec + float(host.mu_max)
    c_vec = np.array([nd.c_weight * host.c_scale for nd in nodes], dtype=np.float64)

    # Initial synthesis vector at counts == 0 (only external inputs contribute)
    s0 = np.empty(n, dtype=np.float64)
    for i in range(n):
        ratio = ext_in[i] * inv_k[i]
        hill = 1.0 / (1.0 + (ratio ** n_hill[i]))
        s0[i] = delta0[i] * (ymin[i] + yspan[i] * hill)

    return {
        "n": n,
        "out_i": out_i,
        "ext_in": ext_in,
        "in_offsets": in_offsets,
        "in_srcs": np.array(in_srcs_flat, dtype=np.int64),
        "out_offsets": out_offsets,
        "out_dsts": np.array(out_dsts_flat, dtype=np.int64),
        "ymin": ymin,
        "yspan": yspan,
        "inv_k": inv_k,
        "n_hill": n_hill,
        "delta0": delta0,
        "c_vec": c_vec,
        "gamma_vec": gamma_vec,
        "s0": s0,
        "is_ideal": host.mode == "ideal",
        "mu_max": float(host.mu_max),
        "beta": float(host.beta),
        "l_bg": float(host.l_bg),
    }


def _run_single_ssa(
    dag: dict,
    child_seed: np.random.SeedSequence,
    *,
    omega: float,
    horizon: float,
    expected: int,
    low: float,
    high: float,
    eps_ss: float,
    eps: float,
    max_steps: int,
    sample_times: np.ndarray | None,
    rec_t_buf: np.ndarray,
    rec_y_buf: np.ndarray,
) -> SsaTrial:
    rng = np.random.Generator(np.random.PCG64(child_seed))
    n = dag["n"]
    out_i = dag["out_i"]
    inv_omega = 1.0 / omega

    counts = np.zeros(n, dtype=np.int64)
    s = dag["s0"].copy()
    a_birth = np.empty(n, dtype=np.float64)
    a_death = np.empty(n, dtype=np.float64)

    t_chunks: List[np.ndarray] = [np.array([0.0], dtype=np.float64)]
    y_chunks: List[np.ndarray] = [np.array([0.0], dtype=np.float64)]
    t_now = 0.0
    steps = 0

    while True:
        exp_buf = rng.standard_exponential(_RNG_CHUNK)
        uni_buf = rng.random(_RNG_CHUNK)
        status, t_now, steps, n_rec = _ssa_chunk_kernel(
            counts,
            s,
            a_birth,
            a_death,
            dag["ext_in"],
            dag["in_offsets"],
            dag["in_srcs"],
            dag["out_offsets"],
            dag["out_dsts"],
            dag["ymin"],
            dag["yspan"],
            dag["inv_k"],
            dag["n_hill"],
            dag["delta0"],
            dag["c_vec"],
            dag["gamma_vec"],
            dag["is_ideal"],
            dag["mu_max"],
            dag["beta"],
            dag["l_bg"],
            omega,
            inv_omega,
            horizon,
            out_i,
            t_now,
            steps,
            max_steps,
            exp_buf,
            uni_buf,
            rec_t_buf,
            rec_y_buf,
        )
        if n_rec > 0:
            t_chunks.append(rec_t_buf[:n_rec].copy())
            y_chunks.append(rec_y_buf[:n_rec].copy())
        if status == _STATUS_CONTINUE:
            continue
        if status == _STATUS_NUMERIC_ERROR:
            return SsaTrial("NUMERIC_ERROR", child_seed.spawn_key, steps, None, None)
        if status == _STATUS_STEP_LIMIT:
            return SsaTrial("SIM_STEP_LIMIT_EXCEEDED", child_seed.spawn_key, steps, None, None)
        break

    last_t = float(t_chunks[-1][-1])
    if last_t < horizon:
        t_chunks.append(np.array([horizon], dtype=np.float64))
        y_chunks.append(np.array([counts[out_i] * inv_omega], dtype=np.float64))

    t_arr = np.concatenate(t_chunks)
    y_arr = np.concatenate(y_chunks)
    assessment = assess(
        t_arr,
        y_arr,
        expected=expected,
        low=low,
        high=high,
        eps_ss=eps_ss,
        eps=eps,
        interpolation="step",
    )

    sampled = None
    if sample_times is not None:
        idx = np.clip(np.searchsorted(t_arr, sample_times, side="right") - 1, 0, len(y_arr) - 1)
        sampled = y_arr[idx].tolist()

    return SsaTrial("OK", child_seed.spawn_key, steps, assessment, sampled)


def sample_nonlinear_dag(
    nodes: List[NodeParam],
    edges: List[Tuple[str, str]],
    output_id: str,
    input_values: Dict[str, float],
    host: HostConfig,
    *,
    expected: int,
    horizon: float = 600.0,
    omega: float = 100.0,
    repeats: int = 200,
    master_seed: int = 42,
    low: float = 0.15,
    high: float = 1.00,
    eps_ss: float = 0.15,
    eps: float = 0.05,
    max_steps: int = 200000,
    keep_trajectories: int = 15,
    keep_cell_frames: int = 64,
) -> Dict[str, object]:
    """Run independent-stream SSA ensemble and summarize via `evaluator.summarize`."""
    end = nonnegative(horizon, "horizon")
    if not end:
        raise ValueError("horizon")
    count(repeats, "repeats", 1)
    count(max_steps, "max_steps", 1)
    children = np.random.SeedSequence(count(master_seed, "master_seed")).spawn(repeats)

    dag = _prepare_dag_arrays(nodes, edges, output_id, input_values, host)
    sample_times = np.linspace(0.0, end, 61)
    rec_t_buf = np.empty(_RNG_CHUNK, dtype=np.float64)
    rec_y_buf = np.empty(_RNG_CHUNK, dtype=np.float64)

    outcomes: List[str] = []
    steady_means: List[float] = []
    valid_steady_means: List[float] = []
    outside_fractions: List[float] = []
    gray_zone = wrong_side = 0
    rep_trajs: List[List[float]] = []
    cell_frames: List[List[float]] = []
    spawn_keys: List[Tuple[int, ...]] = []

    for idx, child in enumerate(children):
        need_sample = idx < max(keep_trajectories, keep_cell_frames)
        trial = _run_single_ssa(
            dag,
            child,
            omega=float(omega),
            horizon=float(end),
            expected=expected,
            low=low,
            high=high,
            eps_ss=eps_ss,
            eps=eps,
            max_steps=max_steps,
            sample_times=sample_times if need_sample else None,
            rec_t_buf=rec_t_buf,
            rec_y_buf=rec_y_buf,
        )
        spawn_keys.append(trial.spawn_key)
        if trial.status != "OK" or trial.assessment is None:
            outcomes.append("ERROR")
            continue
        outcomes.append(trial.assessment.status)
        steady_means.append(trial.assessment.mean)
        if trial.assessment.status in ("PASS", "FAIL"):
            valid_steady_means.append(trial.assessment.mean)
        outside_fractions.append(trial.assessment.outside_fraction)
        if trial.assessment.reason == "gray_zone":
            gray_zone += 1
        elif trial.assessment.reason == "wrong_side":
            wrong_side += 1
        if idx < keep_trajectories and trial.sampled_output is not None:
            rep_trajs.append(trial.sampled_output)
        if idx < keep_cell_frames and trial.sampled_output is not None:
            cell_frames.append(trial.sampled_output)

    summary = summarize(repeats, outcomes)
    summary["gray_zone"] = gray_zone
    summary["wrong_side"] = wrong_side
    summary["mean_outside_fraction"] = float(np.mean(outside_fractions)) if outside_fractions else None
    summary["steady_means"] = steady_means
    summary["valid_steady_means"] = valid_steady_means
    summary["sample_times"] = sample_times.tolist()
    summary["representative_trajectories"] = rep_trajs
    summary["cell_viewport_frames"] = cell_frames
    summary["meta"] = {
        "model": "nonlinear_dag_ssa",
        "mode": host.mode,
        "omega": omega,
        "horizon": end,
        "master_seed": master_seed,
        "repeats": repeats,
        "generator": "PCG64",
        "spawn_keys": spawn_keys,
        "python": platform.python_version(),
        "numpy": np.__version__,
        "scipy": scipy.__version__,
    }
    return summary
