"""Repressilator cyclic 3-repressor oscillator ODE and independent oscillation criterion (Extension A).

Follows `cytoeda_v3_2.md` §3.3 & §6.1:
- Does NOT apply combinational truth-table grading.
- Discards initial transient segment before peak/trough detection.
- Classifies as SUSTAINED_OSCILLATION only when >= 3 consecutive local maxima are detected
  AND every adjacent peak-to-trough amplitude ratio satisfies A_{k+1} / A_k >= 0.95.
- Otherwise honestly reports DAMPED_OSCILLATION or STEADY_LOCKED.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple
import numpy as np
from scipy.integrate import solve_ivp

from .nonlinear_dag_ode import HostConfig, NodeParam, compute_synthesis


@dataclass(frozen=True)
class OscillationAssessment:
    status: str  # "SUSTAINED_OSCILLATION", "DAMPED_OSCILLATION", "STEADY_LOCKED", "ODE_SOLVER_FAILED"
    peak_count: int
    mean_period: Optional[float]
    mean_amplitude: Optional[float]
    amplitude_ratios: Tuple[float, ...]
    peak_times: Tuple[float, ...]
    peak_values: Tuple[float, ...]
    trough_values: Tuple[float, ...]
    min_amplitude_ratio: Optional[float]


def build_repressilator_ring(parts: List[dict]) -> Tuple[List[NodeParam], List[Tuple[str, str]]]:
    """Construct a 3-node cyclic inhibition ring R1 -> R2 -> R3 -> R1 from 3 distinct repressor parts."""
    if len(parts) != 3:
        raise ValueError("Repressilator requires exactly 3 repressor parts")
    node_ids = ["R1", "R2", "R3"]
    nodes = [
        NodeParam(
            node_id=node_ids[i],
            ymax=float(parts[i]["ymax"]),
            ymin=float(parts[i]["ymin"]),
            k_val=float(parts[i]["k_val"]),
            n_hill=float(parts[i]["n_hill"]),
            c_weight=float(parts[i]["c_weight"]),
            gamma=float(parts[i].get("gamma", 0.020)),
        )
        for i in range(3)
    ]
    edges = [("R3", "R1"), ("R1", "R2"), ("R2", "R3")]
    return nodes, edges


def solve_repressilator(
    nodes: List[NodeParam],
    edges: List[Tuple[str, str]],
    host: HostConfig,
    times: np.ndarray,
    *,
    y0: Optional[np.ndarray] = None,
    mrna_decay: float = 0.12,
    use_two_stage: bool = True,
    rtol: float = 1e-7,
    atol: float = 1e-10,
) -> Dict[str, object]:
    """Solve 3-repressor cyclic ring ODE with RK45 -> BDF -> Radau fallback.

    When `use_two_stage=True`, includes fast mRNA transcription/decay intermediate (`m_i`)
    coupled to protein translation/dilution (`p_i`) so the steady-state transfer matches
    the UCF Hill curve while exhibiting realistic phase-lag limit cycles (Elowitz & Leibler 2000).
    """
    t = np.asarray(times, dtype=np.float64)
    if t.ndim != 1 or len(t) < 10 or t[0] != 0.0 or np.any(np.diff(t) <= 0):
        raise ValueError("Invalid times vector")

    n = len(nodes)
    node_idx = {nd.node_id: i for i, nd in enumerate(nodes)}
    incoming: List[List[Tuple[str, bool]]] = [[] for _ in range(n)]
    for src, dst in edges:
        incoming[node_idx[dst]].append((src, False))

    c_vec = np.array([nd.c_weight * host.c_scale for nd in nodes], dtype=np.float64)
    gamma_vec = np.array([nd.gamma for nd in nodes], dtype=np.float64)
    delta0_vec = gamma_vec + host.mu_max
    is_ideal = host.mode == "ideal"

    if y0 is None:
        p0 = np.array([nodes[0].ymax * 0.85, nodes[1].ymin * 2.0, nodes[2].ymin * 2.0], dtype=np.float64)
    else:
        p0 = np.asarray(y0, dtype=np.float64)

    if use_two_stage:
        init = np.concatenate([p0, p0])  # [m_1..m_n, p_1..p_n]

        def rhs(_t: float, state: np.ndarray) -> np.ndarray:
            s_pos = np.maximum(state, 0.0)
            m = s_pos[:n]
            p = s_pos[n:]
            synth = compute_synthesis(p, node_idx, nodes, incoming, {}, host.mu_max)
            # Normalize steady state: at equilibrium m_ss = synth / delta0, p_ss = m_ss in ideal mode
            dm = mrna_decay * (synth / delta0_vec - m)
            if is_ideal:
                dp = delta0_vec * m - delta0_vec * p
            else:
                l_int = float(np.dot(c_vec, synth))
                mu_l = host.mu_max / (1.0 + host.beta * (host.l_bg + l_int))
                dp = (delta0_vec * m) / (1.0 + l_int) - (gamma_vec + mu_l) * p
            return np.concatenate([dm, dp])
    else:
        init = p0

        def rhs(_t: float, state: np.ndarray) -> np.ndarray:
            p = np.maximum(state, 0.0)
            synth = compute_synthesis(p, node_idx, nodes, incoming, {}, host.mu_max)
            if is_ideal:
                return synth - delta0_vec * p
            l_int = float(np.dot(c_vec, synth))
            mu_l = host.mu_max / (1.0 + host.beta * (host.l_bg + l_int))
            return (synth / (1.0 + l_int)) - (gamma_vec + mu_l) * p

    attempts: List[Tuple[str, str]] = []
    for method in ("RK45", "BDF", "Radau"):
        try:
            res = solve_ivp(rhs, (0.0, float(t[-1])), init, method=method, t_eval=t, rtol=rtol, atol=atol)
            if res.success and np.isfinite(res.y).all() and np.min(res.y) >= -1e-5:
                y_clip = np.maximum(res.y, 0.0)
                p_mat = y_clip[n:, :] if use_two_stage else y_clip
                attempts.append((method, "OK"))
                return {
                    "status": "OK",
                    "attempts": attempts,
                    "times": res.t,
                    "trajectories": {nodes[i].node_id: p_mat[i] for i in range(n)},
                }
            attempts.append((method, "INCOMPLETE"))
        except Exception as exc:
            attempts.append((method, type(exc).__name__))

    return {"status": "ODE_SOLVER_FAILED", "attempts": attempts, "times": None, "trajectories": None}


def assess_oscillation(
    times: np.ndarray,
    values: np.ndarray,
    *,
    transient_fraction: float = 0.35,
    min_amplitude: float = 0.05,
    ratio_threshold: float = 0.95,
) -> OscillationAssessment:
    """Apply the independent Repressilator criterion after discarding initial transient."""
    t = np.asarray(times, dtype=np.float64)
    y = np.asarray(values, dtype=np.float64)
    t_cut = float(t[-1]) * transient_fraction
    mask = t >= t_cut
    t_w = t[mask]
    y_w = y[mask]

    if len(y_w) < 5:
        return OscillationAssessment("STEADY_LOCKED", 0, None, None, (), (), (), (), None)

    # Local maxima (strictly larger than left neighbor and >= right neighbor, avoiding flat plateaus)
    peak_indices: List[int] = []
    for i in range(1, len(y_w) - 1):
        if y_w[i] > y_w[i - 1] and y_w[i] >= y_w[i + 1]:
            if not peak_indices or (i - peak_indices[-1]) > 2:
                peak_indices.append(i)

    # Filter out tiny numerical ripples relative to overall window span
    if len(peak_indices) < 2:
        return OscillationAssessment("STEADY_LOCKED", len(peak_indices), None, None, (), (), (), (), None)

    # Compute peak-to-trough amplitudes using troughs between consecutive peaks
    peak_times = [float(t_w[i]) for i in peak_indices]
    peak_vals = [float(y_w[i]) for i in peak_indices]
    trough_vals: List[float] = []
    amplitudes: List[float] = []

    for k in range(len(peak_indices) - 1):
        seg = y_w[peak_indices[k] : peak_indices[k + 1] + 1]
        tr = float(np.min(seg))
        trough_vals.append(tr)
        amplitudes.append(peak_vals[k] - tr)
    # Last peak amplitude relative to last trough
    if trough_vals:
        amplitudes.append(peak_vals[-1] - trough_vals[-1])

    # Check if oscillations exceed minimum physical amplitude floor
    valid_peaks = [k for k, a in enumerate(amplitudes) if a >= min_amplitude]
    if len(valid_peaks) < 2:
        return OscillationAssessment(
            "STEADY_LOCKED", len(valid_peaks), None, None, (),
            tuple(peak_times), tuple(peak_vals), tuple(trough_vals), None,
        )

    periods = [peak_times[k + 1] - peak_times[k] for k in range(len(peak_times) - 1)]
    # Adjacent peak-to-trough amplitude ratios A_{k+1} / A_k across consecutive complete cycles
    ratios = [
        amplitudes[k + 1] / amplitudes[k]
        for k in range(len(amplitudes) - 1)
        if amplitudes[k] > 1e-12
    ]

    mean_period = float(np.mean(periods)) if periods else None
    mean_amp = float(np.mean(amplitudes)) if amplitudes else None
    min_ratio = float(min(ratios)) if ratios else None

    if len(peak_indices) >= 3 and ratios and min(ratios) >= ratio_threshold and (mean_amp or 0.0) >= min_amplitude:
        status = "SUSTAINED_OSCILLATION"
    else:
        status = "DAMPED_OSCILLATION"

    return OscillationAssessment(
        status=status,
        peak_count=len(peak_indices),
        mean_period=mean_period,
        mean_amplitude=mean_amp,
        amplitude_ratios=tuple(ratios),
        peak_times=tuple(peak_times),
        peak_values=tuple(peak_vals),
        trough_values=tuple(trough_vals),
        min_amplitude_ratio=min_ratio,
    )
