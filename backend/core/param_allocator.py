"""Mutually-Exclusive Group Parameter Allocation aligned with `scanner.py` & `evaluator.py`.

Returns a `scanner.BudgetRecord` so `scanner.audit_budget(ideal_sa_rec, rc_sa_rec)`
verifies identical algorithm_id, seed, budget, and evaluation counts ("MATCH").
"""
from __future__ import annotations
import math
from typing import Dict, List, Tuple
import numpy as np

from .evaluator import assess, worst_ratio
from .nonlinear_dag_ode import HostConfig, NodeParam, solve_nonlinear_dag
from .scanner import BudgetRecord


def _score_assignment(
    node_ids: List[str],
    edges: List[Tuple[str, str]],
    output_id: str,
    assignment: Dict[str, dict],
    input_configs: Dict[str, Dict[str, float]],
    truth_table: Dict[str, int],
    host: HostConfig,
    *,
    low: float = 0.15,
    high: float = 1.00,
    eps_ss: float = 0.05,
    eps: float = 0.05,
    w1: float = 2.0,
    w2: float = 0.3,
) -> Tuple[float, float | None, int, float]:
    nodes = [
        NodeParam(
            node_id=nid,
            ymax=assignment[nid]["ymax"],
            ymin=assignment[nid]["ymin"],
            k_val=assignment[nid]["k_val"],
            n_hill=assignment[nid]["n_hill"],
            c_weight=assignment[nid]["c_weight"],
            gamma=assignment[nid]["gamma"],
        )
        for nid in node_ids
    ]
    times = np.linspace(0.0, 600.0, 61)
    assessments = []
    n_fail = 0
    max_load = 0.0
    for key, exp in truth_table.items():
        sol = solve_nonlinear_dag(nodes, edges, output_id, input_configs[key], host, times)
        if sol.status != "OK" or sol.trajectories is None or sol.times is None:
            n_fail += 1
            continue
        max_load = max(max_load, sol.peak_internal_load)
        res = assess(
            sol.times, sol.trajectories[output_id],
            expected=exp, low=low, high=high, eps_ss=eps_ss, eps=eps, interpolation="linear",
        )
        assessments.append(res)
        if res.status != "PASS":
            n_fail += 1

    wr = worst_ratio(assessments)
    ratio = wr["ratio"]
    safe_ratio = ratio if (ratio is not None and ratio > 0) else 1e-6
    score = math.log10(safe_ratio) - w1 * n_fail - (0.0 if host.mode == "ideal" else w2 * max_load)
    return score, ratio, n_fail, max_load


def allocate_parameters(
    node_ids: List[str],
    edges: List[Tuple[str, str]],
    output_id: str,
    catalog_parts: List[dict],
    input_configs: Dict[str, Dict[str, float]],
    truth_table: Dict[str, int],
    *,
    strategy: str = "resource_aware_sa",
    budget: int = 80,
    seed: int = 42,
    host_rc: HostConfig | None = None,
) -> Dict[str, object]:
    """Assign mutually-exclusive group parts to DAG nodes with auditable BudgetRecord."""
    groups: Dict[str, List[dict]] = {}
    for p in catalog_parts:
        groups.setdefault(p["group"], []).append(p)
    if len(groups) < len(node_ids):
        rec = BudgetRecord("sa_v1" if strategy != "baseline_greedy" else "greedy_v1", seed, budget, 0, "UNASSIGNABLE")
        return {"status": "UNASSIGNABLE", "strategy": strategy, "budget_record": rec}

    sorted_parts = sorted(catalog_parts, key=lambda p: p["ymax"] / max(p["ymin"], 1e-6), reverse=True)
    used_groups = set()
    init_assign: Dict[str, dict] = {}
    for nid in node_ids:
        for p in sorted_parts:
            if p["group"] not in used_groups:
                init_assign[nid] = p
                used_groups.add(p["group"])
                break

    if strategy == "baseline_greedy":
        score, ratio, n_fail, max_load = _score_assignment(
            node_ids, edges, output_id, init_assign, input_configs, truth_table, HostConfig(mode="ideal")
        )
        rec = BudgetRecord("greedy_v1", seed, 1, 1, "OK")
        return {
            "status": "OK",
            "strategy": strategy,
            "budget_record": rec,
            "assignment": {k: v["part_id"] for k, v in init_assign.items()},
            "assigned_parts": init_assign,
            "score": score,
            "on_off_ratio": ratio,
            "n_fail": n_fail,
            "peak_load": max_load,
        }

    # Both ideal_sa and resource_aware_sa share algorithm_id="sa_v1", seed, and exact budget
    rng = np.random.Generator(np.random.PCG64(seed))
    eval_host = HostConfig(mode="ideal") if strategy == "ideal_sa" else (host_rc or HostConfig(mode="resource_constrained"))

    cur = dict(init_assign)
    cur_score, cur_ratio, cur_fail, cur_load = _score_assignment(
        node_ids, edges, output_id, cur, input_configs, truth_table, eval_host
    )
    evals = 1
    best = dict(cur)
    best_metrics = (cur_score, cur_ratio, cur_fail, cur_load)

    while evals < budget:
        temp = max(0.05, 1.0 * (0.95 ** evals))
        cand = dict(cur)
        nid = node_ids[int(rng.integers(0, len(node_ids)))]
        other_groups = {cand[k]["group"] for k in node_ids if k != nid}
        eligible = [p for p in catalog_parts if p["group"] not in other_groups]
        if not eligible:
            # Count deterministic no-op evaluation to preserve exact budget accounting
            evals += 1
            continue
        cand[nid] = eligible[int(rng.integers(0, len(eligible)))]
        c_score, c_ratio, c_fail, c_load = _score_assignment(
            node_ids, edges, output_id, cand, input_configs, truth_table, eval_host
        )
        evals += 1
        delta = c_score - cur_score
        if delta >= 0 or float(rng.random()) < math.exp(delta / temp):
            cur = cand
            cur_score, cur_ratio, cur_fail, cur_load = c_score, c_ratio, c_fail, c_load
            if cur_score > best_metrics[0]:
                best = dict(cur)
                best_metrics = (cur_score, cur_ratio, cur_fail, cur_load)

    rec = BudgetRecord("sa_v1", seed, budget, evals, "OK")
    return {
        "status": "OK",
        "strategy": strategy,
        "budget_record": rec,
        "assignment": {k: v["part_id"] for k, v in best.items()},
        "assigned_parts": best,
        "score": best_metrics[0],
        "on_off_ratio": best_metrics[1],
        "n_fail": best_metrics[2],
        "peak_load": best_metrics[3],
    }
