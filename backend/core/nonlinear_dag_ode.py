"""Nonlinear DAG Dynamical System ODE Solver aligned with CytoEDA core.

Natively consumes `cytoeda.logic/1` graphs from `synthesizer.synthesize()` and
produces non-negative trajectories ready for `evaluator.assess(..., interpolation="linear")`.
"""
from __future__ import annotations
from dataclasses import dataclass
from typing import Dict, List, Tuple, Optional
import numpy as np
from scipy.integrate import solve_ivp

from .numeric_inputs import count, nonnegative, numeric_vector


@dataclass(frozen=True)
class NodeParam:
    node_id: str
    ymax: float
    ymin: float
    k_val: float
    n_hill: float
    c_weight: float
    gamma: float = 0.020


@dataclass(frozen=True)
class HostConfig:
    mode: str = "resource_constrained"  # "ideal" or "resource_constrained"
    mu_max: float = 0.023
    beta: float = 0.45
    l_bg: float = 0.20
    c_scale: float = 1.0


@dataclass(frozen=True)
class DagSolution:
    status: str
    attempts: Tuple[Tuple[str, str], ...]
    times: Optional[np.ndarray] = None
    trajectories: Optional[Dict[str, np.ndarray]] = None
    output_id: Optional[str] = None
    peak_internal_load: float = 0.0


class _BudgetExceeded(RuntimeError):
    pass


def graph_to_dag(graph: dict) -> Tuple[List[str], List[Tuple[str, str]], str]:
    """Extract (gate_node_ids, edges, output_gate_id) from a `cytoeda.logic/1` graph."""
    gate_ids: List[str] = []
    edges: List[Tuple[str, str]] = []
    output_gate_id = ""
    for node in graph["nodes"]:
        ntype = node["type"]
        nid = node["id"]
        if ntype in ("NOT", "NOR"):
            gate_ids.append(nid)
            for pin in node["pins"]:
                edges.append((pin, nid))
        elif ntype == "OUT":
            output_gate_id = node["pins"][0]
    return gate_ids, edges, output_gate_id


def compute_synthesis(
    y: np.ndarray,
    node_idx: Dict[str, int],
    nodes: List[NodeParam],
    incoming: List[List[Tuple[str, bool]]],
    input_values: Dict[str, float],
    mu_max: float,
) -> np.ndarray:
    n = len(nodes)
    s = np.empty(n, dtype=np.float64)
    for i, node in enumerate(nodes):
        x_in = 0.0
        for src_id, is_ext in incoming[i]:
            if is_ext:
                x_in += max(0.0, float(input_values.get(src_id, 0.0)))
            else:
                x_in += max(0.0, float(y[node_idx[src_id]]))
        ratio = x_in / max(node.k_val, 1e-12)
        hill = 1.0 / (1.0 + (ratio ** node.n_hill))
        delta0 = node.gamma + mu_max
        s[i] = delta0 * (node.ymin + (node.ymax - node.ymin) * hill)
    return s


def solve_nonlinear_dag(
    nodes: List[NodeParam],
    edges: List[Tuple[str, str]],
    output_id: str,
    input_values: Dict[str, float],
    host: HostConfig,
    times,
    *,
    max_evals: int = 10000,
    rtol: float = 1e-6,
    atol: float = 1e-9,
    y0: Optional[np.ndarray] = None,
) -> DagSolution:
    """Solve nonlinear DAG ODE with RK45 -> BDF -> Radau fallback and strict validation."""
    t = numeric_vector(times, "times")
    if (t.ndim != 1 or len(t) < 2 or not np.isfinite(t).all() or t[0] != 0
            or np.any(np.diff(t) <= 0)):
        raise ValueError("times")
    count(max_evals, "max_evals", 1)
    if not nonnegative(rtol, "rtol") or not nonnegative(atol, "atol"):
        raise ValueError("tolerances")

    node_idx = {nd.node_id: i for i, nd in enumerate(nodes)}
    n = len(nodes)
    incoming: List[List[Tuple[str, bool]]] = [[] for _ in range(n)]
    for src, dst in edges:
        if dst in node_idx:
            incoming[node_idx[dst]].append((src, src not in node_idx))

    c_vec = np.array([nd.c_weight * host.c_scale for nd in nodes], dtype=np.float64)
    gamma_vec = np.array([nd.gamma for nd in nodes], dtype=np.float64)
    is_ideal = (host.mode == "ideal")
    init = np.zeros(n, dtype=np.float64) if y0 is None else np.asarray(y0, dtype=np.float64)

    attempts: List[Tuple[str, str]] = []
    calls = 0

    def derivative(_t: float, state: np.ndarray) -> np.ndarray:
        nonlocal calls
        calls += 1
        if calls > max_evals:
            raise _BudgetExceeded()
        y_pos = np.maximum(state, 0.0)
        s = compute_synthesis(y_pos, node_idx, nodes, incoming, input_values, host.mu_max)
        if is_ideal:
            return s - (gamma_vec + host.mu_max) * y_pos
        l_int = float(np.dot(c_vec, s))
        mu_l = host.mu_max / (1.0 + host.beta * (host.l_bg + l_int))
        return (s / (1.0 + l_int)) - (gamma_vec + mu_l) * y_pos

    for method in ("RK45", "BDF", "Radau"):
        calls = 0
        try:
            with np.errstate(over="raise", invalid="raise", divide="raise"):
                res = solve_ivp(derivative, (0.0, float(t[-1])), init, method=method,
                                t_eval=t, rtol=rtol, atol=atol)
            if not res.success or not np.array_equal(res.t, t):
                reason = "INCOMPLETE"
            elif not np.isfinite(res.y).all():
                reason = "NONFINITE"
            elif np.min(res.y) < -min(10 * atol, 1e-6):
                reason = "NEGATIVE"
            else:
                y_clipped = np.maximum(res.y, 0.0)
                peak_load = 0.0
                if not is_ideal:
                    for k in range(y_clipped.shape[1]):
                        s_k = compute_synthesis(y_clipped[:, k], node_idx, nodes, incoming, input_values, host.mu_max)
                        peak_load = max(peak_load, float(np.dot(c_vec, s_k)))
                attempts.append((method, "OK"))
                return DagSolution(
                    status="OK",
                    attempts=tuple(attempts),
                    times=res.t,
                    trajectories={nd.node_id: y_clipped[i] for i, nd in enumerate(nodes)},
                    output_id=output_id,
                    peak_internal_load=peak_load,
                )
        except _BudgetExceeded:
            reason = "EVAL_LIMIT"
        except (ArithmeticError, ValueError, np.linalg.LinAlgError) as exc:
            reason = type(exc).__name__
        attempts.append((method, reason))

    return DagSolution("ODE_SOLVER_FAILED", tuple(attempts), output_id=output_id)
