"""Biophysical sensitivity, cytotoxicity scoring, and bottleneck diagnosis for nonlinear DAG circuits.

Implements:
1. Per-gate internal load share (%) and Hill operating regime analysis across all 2^n inputs.
2. MIT Cello-style multiplicative cytotoxicity growth viability interpolated from `gate_toxicity`.
3. One-at-a-time normalized log-sensitivity perturbation (+/-25%) on each gate's wet-lab tunable
   parameters (ymax, k_val, n_hill, c_weight) to rank engineering bottlenecks.
"""
from __future__ import annotations

import math
from typing import Dict, List, Optional, Tuple
import numpy as np

from .evaluator import assess, worst_ratio
from .nonlinear_dag_ode import HostConfig, NodeParam, compute_synthesis, solve_nonlinear_dag


def interpolate_toxicity(
    curve: List[Tuple[float, float]],
    x_in: float,
) -> float:
    """Log-x linear interpolation of MIT Cello relative growth from `gate_toxicity`."""
    if not curve:
        return 1.0
    pts = sorted(curve, key=lambda p: p[0])
    xs = [max(float(p[0]), 1e-6) for p in pts]
    gs = [max(0.05, min(1.05, float(p[1]))) for p in pts]
    xv = max(float(x_in), 1e-6)
    if xv <= xs[0]:
        return gs[0]
    if xv >= xs[-1]:
        return gs[-1]
    lx = math.log10(xv)
    for i in range(len(xs) - 1):
        if xs[i] <= xv <= xs[i + 1]:
            l0, l1 = math.log10(xs[i]), math.log10(xs[i + 1])
            t = 0.0 if l1 <= l0 else (lx - l0) / (l1 - l0)
            return gs[i] + t * (gs[i + 1] - gs[i])
    return gs[-1]


def _eval_circuit_ode(
    nodes: List[NodeParam],
    edges: List[Tuple[str, str]],
    output_id: str,
    input_configs: Dict[str, Dict[str, float]],
    tt: Dict[str, int],
    host: HostConfig,
    times: np.ndarray,
    *,
    low: float,
    high: float,
    eps_ss: float,
    eps: float,
) -> Tuple[Optional[float], int, List[dict], Dict[str, Dict[str, float]]]:
    """Return (worst_on_off_ratio, n_fail, row_summaries, steady_node_levels)."""
    assessments = []
    row_summaries: List[dict] = []
    steady_nodes: Dict[str, Dict[str, float]] = {}
    for k, cfg in input_configs.items():
        sol = solve_nonlinear_dag(nodes, edges, output_id, cfg, host, times)
        if sol.status != "OK" or sol.trajectories is None or sol.times is None:
            return None, len(input_configs), [], {}
        a = assess(
            sol.times,
            sol.trajectories[output_id],
            expected=tt[k],
            low=low,
            high=high,
            eps_ss=eps_ss,
            eps=eps,
            interpolation="linear",
        )
        assessments.append(a)
        row_summaries.append({
            "input_key": k,
            "expected": tt[k],
            "ode_steady": round(float(a.mean), 4),
            "status": a.status,
            "reason": a.reason,
        })
        steady_nodes[k] = {
            nid: float(np.mean(traj[-max(3, len(traj) // 5):]))
            for nid, traj in sol.trajectories.items()
        }
    wr = worst_ratio(assessments)
    n_fail = sum(1 for a in assessments if a.status != "PASS")
    return wr.get("ratio"), n_fail, row_summaries, steady_nodes


def _score_from_eval(ratio: Optional[float], n_fail: int, rows: List[dict]) -> float:
    """Smooth continuous log-margin objective for sensitivity even when ratio is None."""
    if ratio is not None and ratio > 0:
        return math.log10(max(ratio, 1e-6)) - 0.5 * n_fail
    ons = [r["ode_steady"] for r in rows if r["expected"] == 1]
    offs = [r["ode_steady"] for r in rows if r["expected"] == 0]
    if ons and offs:
        r_est = max(min(ons), 1e-5) / max(max(offs), 1e-5)
        return math.log10(max(r_est, 1e-6)) - 0.5 * n_fail
    return -5.0


def diagnose_circuit(
    nodes: List[NodeParam],
    edges: List[Tuple[str, str]],
    output_id: str,
    input_configs: Dict[str, Dict[str, float]],
    tt: Dict[str, int],
    host: HostConfig,
    *,
    assignment: Dict[str, str],
    toxicity_curves: Dict[str, List[Tuple[float, float]]],
    low: float = 0.15,
    high: float = 1.00,
    eps_ss: float = 0.05,
    eps: float = 0.05,
    t_end: float = 600.0,
) -> dict:
    """Run comprehensive biophysical bottleneck, cytotoxicity, and parameter sensitivity analysis."""
    times = np.linspace(0.0, float(t_end), 61)
    base_ratio, base_fail, base_rows, steady_nodes = _eval_circuit_ode(
        nodes, edges, output_id, input_configs, tt, host, times,
        low=low, high=high, eps_ss=eps_ss, eps=eps,
    )
    base_score = _score_from_eval(base_ratio, base_fail, base_rows)

    node_idx = {nd.node_id: i for i, nd in enumerate(nodes)}
    n = len(nodes)
    incoming: List[List[Tuple[str, bool]]] = [[] for _ in range(n)]
    for src, dst in edges:
        if dst in node_idx:
            incoming[node_idx[dst]].append((src, src not in node_idx))

    # Per-input internal load and multiplicative cytotoxicity viability
    gate_max_load: Dict[str, float] = {nd.node_id: 0.0 for nd in nodes}
    gate_x_min: Dict[str, float] = {nd.node_id: float("inf") for nd in nodes}
    gate_x_max: Dict[str, float] = {nd.node_id: 0.0 for nd in nodes}
    gate_min_growth: Dict[str, float] = {nd.node_id: 1.0 for nd in nodes}
    input_viability: Dict[str, float] = {}
    peak_total_load = 0.0

    for k, cfg in input_configs.items():
        if k not in steady_nodes:
            continue
        y_vec = np.array([steady_nodes[k][nd.node_id] for nd in nodes], dtype=np.float64)
        s_vec = compute_synthesis(y_vec, node_idx, nodes, incoming, cfg, host.mu_max)
        total_l = 0.0
        circuit_growth = 1.0
        for i, nd in enumerate(nodes):
            x_in = 0.0
            for src_id, is_ext in incoming[i]:
                x_in += max(0.0, float(cfg.get(src_id, 0.0)) if is_ext else float(steady_nodes[k][src_id]))
            gate_x_min[nd.node_id] = min(gate_x_min[nd.node_id], x_in)
            gate_x_max[nd.node_id] = max(gate_x_max[nd.node_id], x_in)

            l_i = float(nd.c_weight * host.c_scale * s_vec[i]) if host.mode != "ideal" else 0.0
            total_l += l_i
            gate_max_load[nd.node_id] = max(gate_max_load[nd.node_id], l_i)

            pid = assignment.get(nd.node_id, "")
            g_rel = interpolate_toxicity(toxicity_curves.get(pid, []), x_in)
            gate_min_growth[nd.node_id] = min(gate_min_growth[nd.node_id], g_rel)
            circuit_growth *= min(1.0, g_rel)
        peak_total_load = max(peak_total_load, total_l)
        input_viability[k] = round(max(0.05, min(1.0, circuit_growth)), 4)

    sum_gate_max_load = sum(gate_max_load.values()) or 1.0
    min_circuit_viability = min(input_viability.values()) if input_viability else 1.0

    # One-at-a-time +/-25% normalized sensitivity on wet-lab tunable parameters
    params_to_test = ("ymax", "k_val", "n_hill", "c_weight")
    delta_frac = 0.25
    denom_log = math.log10((1.0 + delta_frac) / (1.0 - delta_frac))
    sensitivities: List[dict] = []

    for idx, nd in enumerate(nodes):
        for pname in params_to_test:
            if pname == "c_weight" and host.mode == "ideal":
                continue
            orig_val = float(getattr(nd, pname))
            if orig_val <= 0:
                continue

            # +25% and -25% perturbations
            res_pair = []
            for mult in (1.0 + delta_frac, 1.0 - delta_frac):
                tweaked_val = orig_val * mult
                if pname == "ymax":
                    tweaked_val = max(tweaked_val, nd.ymin + 0.02)
                elif pname == "n_hill":
                    tweaked_val = max(0.5, min(8.0, tweaked_val))
                kw = {
                    "node_id": nd.node_id,
                    "ymax": nd.ymax,
                    "ymin": nd.ymin,
                    "k_val": nd.k_val,
                    "n_hill": nd.n_hill,
                    "c_weight": nd.c_weight,
                    "gamma": nd.gamma,
                }
                kw[pname] = tweaked_val
                new_nodes = list(nodes)
                new_nodes[idx] = NodeParam(**kw)
                r_val, f_cnt, rows_p, _ = _eval_circuit_ode(
                    new_nodes, edges, output_id, input_configs, tt, host, times,
                    low=low, high=high, eps_ss=eps_ss, eps=eps,
                )
                res_pair.append((r_val, f_cnt, _score_from_eval(r_val, f_cnt, rows_p)))

            (r_up, f_up, sc_up), (r_dn, f_dn, sc_dn) = res_pair
            elasticity = (sc_up - sc_dn) / denom_log
            best_dir = "increase" if sc_up >= sc_dn else "decrease"
            best_ratio = r_up if sc_up >= sc_dn else r_dn
            best_fail = f_up if sc_up >= sc_dn else f_dn
            rescues_failure = (base_fail > 0) and (best_fail < base_fail)

            sensitivities.append({
                "node_id": nd.node_id,
                "part_id": assignment.get(nd.node_id, "CUSTOM"),
                "param": pname,
                "elasticity": round(float(elasticity), 3),
                "abs_elasticity": round(abs(float(elasticity)), 3),
                "recommended_direction": best_dir,
                "delta_ratio_best": round(float(best_ratio), 3) if best_ratio is not None else None,
                "best_fail_count": int(best_fail),
                "rescues_failure": bool(rescues_failure),
            })

    sensitivities.sort(key=lambda s: (s["rescues_failure"], s["abs_elasticity"]), reverse=True)

    # Per-gate diagnostic report
    gate_reports: List[dict] = []
    for nd in nodes:
        nid = nd.node_id
        xmin = 0.0 if not math.isfinite(gate_x_min[nid]) else gate_x_min[nid]
        xmax = gate_x_max[nid]
        if xmax < nd.k_val * 0.7:
            regime = "under_driven"
        elif xmin > nd.k_val * 1.4:
            regime = "always_repressed"
        elif xmin < nd.k_val * 0.5 and xmax > nd.k_val * 2.0:
            regime = "well_separated"
        else:
            regime = "near_k_transition"

        top_s = next((s for s in sensitivities if s["node_id"] == nid), None)
        gate_reports.append({
            "node_id": nid,
            "part_id": assignment.get(nid, "CUSTOM"),
            "is_output": nid == output_id,
            "x_in_min": round(xmin, 4),
            "x_in_max": round(xmax, 4),
            "k_val": round(nd.k_val, 4),
            "ymax": round(nd.ymax, 4),
            "ymin": round(nd.ymin, 4),
            "n_hill": round(nd.n_hill, 3),
            "regime": regime,
            "load_share_pct": round(100.0 * gate_max_load[nid] / sum_gate_max_load, 1) if host.mode != "ideal" else 0.0,
            "peak_load": round(gate_max_load[nid], 4),
            "min_relative_growth": round(gate_min_growth[nid], 3),
            "toxic_warning": gate_min_growth[nid] < 0.75,
            "top_sensitivity_param": top_s["param"] if top_s else None,
            "top_sensitivity": top_s["elasticity"] if top_s else 0.0,
        })

    # Structured actionable wet-lab recommendations
    recommendations: List[dict] = []
    for gr in sorted(gate_reports, key=lambda g: (g["toxic_warning"], g["regime"] != "well_separated", g["load_share_pct"]), reverse=True):
        if gr["toxic_warning"]:
            recommendations.append({
                "severity": "high",
                "code": "TOXICITY_PENALTY",
                "node_id": gr["node_id"],
                "part_id": gr["part_id"],
                "metric": gr["min_relative_growth"],
            })
        if gr["regime"] in ("near_k_transition", "under_driven", "always_repressed"):
            recommendations.append({
                "severity": "medium" if base_fail == 0 else "high",
                "code": f"REGIME_{gr['regime'].upper()}",
                "node_id": gr["node_id"],
                "part_id": gr["part_id"],
                "metric": gr["k_val"],
            })
    if sensitivities:
        top = sensitivities[0]
        if top["abs_elasticity"] >= 0.15 or top["rescues_failure"]:
            recommendations.insert(0, {
                "severity": "high" if top["rescues_failure"] else "info",
                "code": f"TUNE_{top['param'].upper()}_{top['recommended_direction'].upper()}",
                "node_id": top["node_id"],
                "part_id": top["part_id"],
                "metric": top["elasticity"],
                "rescues_failure": top["rescues_failure"],
            })

    return {
        "base_ratio": round(float(base_ratio), 3) if base_ratio is not None else None,
        "base_fail_count": int(base_fail),
        "total_inputs": len(input_configs),
        "peak_internal_load": round(peak_total_load, 4),
        "min_circuit_viability": round(min_circuit_viability, 4),
        "input_viability": input_viability,
        "gate_reports": gate_reports,
        "sensitivities": sensitivities[:12],
        "recommendations": recommendations[:6],
    }
