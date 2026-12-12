"""CytoEDA Benchmark Suite, 300 DPI Paper Figures, and Frontend Precomputed Snapshots.

Executes all experiments specified in `cytoeda_v3_2.md` §6.1 and `CODEX_HANDOFF.md`:
  - Experiment 1: Deterministic Ideal vs Resource-Constrained comparison (NOR, OR, XOR)
  - Experiment 2: Independent-Stream Gillespie SSA (N=200 on 2-stage OR + NOR/XOR ensembles)
  - Experiment 3: 3-Strategy Fair Ablation (baseline_greedy, ideal_sa, resource_aware_sa)
                  with identical SA budget=60, seed=42 (verified via scanner.audit_budget)
                  and 11x11 parameter grid sweep (l_bg x c_scale, verified via scanner.audit_grid)
  - Extension A : Repressilator 3-repressor cyclic ring with independent oscillation criterion
  - Extension B : RegulonDB E. coli K-12 natural FFL & feedback motif analysis

Outputs:
  - science/outputs/exp1_deterministic.csv
  - science/outputs/exp2_stochastic.csv
  - science/outputs/exp3_grid_ablation.csv
  - science/outputs/extA_repressilator.csv
  - science/outputs/extB_regulondb_ffls.csv
  - science/outputs/figure_index.csv
  - science/outputs/figures/{fig1..fig5}.{png,svg} (300 DPI)
  - backend/data/precomputed/{nor,or,xor,repressilator,regulondb_ffl,index}.json (gzip < 45 KB each)
  - experiment_runs audit rows inside backend/data/cytoeda.db
"""
from __future__ import annotations

from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from contextlib import closing
import csv
from datetime import datetime, timezone
import gzip
import json
import math
from pathlib import Path
import platform
import sqlite3
import sys
from typing import Dict, List, Tuple

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch, Rectangle
import numpy as np
import scipy

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core.evaluator import assess, compare, worst_ratio
from backend.core.nonlinear_dag_ode import HostConfig, NodeParam, graph_to_dag, solve_nonlinear_dag
from backend.core.nonlinear_dag_ssa import sample_nonlinear_dag
from backend.core.param_allocator import allocate_parameters
from backend.core.regulon_analyzer import (
    detect_feedback_loops,
    detect_ffls,
    extract_subnetwork,
    load_all_edges,
)
from backend.core.repressilator import (
    assess_oscillation,
    build_repressilator_ring,
    solve_repressilator,
)
from backend.core.scanner import audit_budget, audit_grid, grid_points
from backend.core.synthesizer import synthesize, verify_generated
from backend.etl.fetch_and_build_db import DEFAULT_DB_PATH, load_ucf_parts_from_db


OUTPUT_DIR = ROOT / "science" / "outputs"
FIGURES_DIR = OUTPUT_DIR / "figures"
PRECOMPUTED_DIR = ROOT / "backend" / "data" / "precomputed"

APP_VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]

# Fixed global benchmark configuration (pre-specified, shared across experiments & snapshots)
HORIZON_LOGIC = 600.0
HORIZON_REPRESSILATOR = 1800.0
LOW_THRESHOLD = 0.15
HIGH_THRESHOLD = 1.00
EPS_SS_ODE = 0.05
EPS_SS_SSA = 0.15
EPS_FLOOR = 0.05
OMEGA_SSA = 40.0
SSA_MASTER_SEED = 20261212
ALLOC_BUDGET = 60
ALLOC_SEED = 42

HOST_IDEAL = HostConfig(mode="ideal", mu_max=0.023, beta=0.45, l_bg=0.0, c_scale=0.0)
HOST_RC_REF = HostConfig(mode="resource_constrained", mu_max=0.023, beta=0.45, l_bg=1.0, c_scale=2.5)
HOST_RC_OPT = HostConfig(mode="resource_constrained", mu_max=0.023, beta=0.45, l_bg=1.0, c_scale=2.0)

INPUT_KEYS_2 = ["00", "01", "10", "11"]
INPUT_CONFIGS_2 = {
    "00": {"A": 0.004, "B": 0.004},
    "01": {"A": 0.004, "B": 2.5},
    "10": {"A": 2.5, "B": 0.004},
    "11": {"A": 2.5, "B": 2.5},
}

LOGIC_PRESETS = [
    {"id": "nor", "code": "C02", "name": "Single-Gate NOR", "expr": "!(A | B)", "target": "1000", "ssa_repeats": 200},
    {"id": "or", "code": "C01", "name": "Two-Stage OR", "expr": "A | B", "target": "0111", "ssa_repeats": 200},
    {"id": "xor", "code": "C03", "name": "Five-Gate XOR", "expr": "A ^ B", "target": "0110", "ssa_repeats": 200},
]

L_BG_AXIS = [round(float(x), 2) for x in np.linspace(0.0, 4.0, 11)]
C_SCALE_AXIS = [round(float(x), 2) for x in np.linspace(0.0, 10.0, 11)]

# Precision scientific light theme
plt.rcParams.update(
    {
        "figure.facecolor": "#FFFFFF",
        "axes.facecolor": "#FFFFFF",
        "axes.edgecolor": "#CBD5E1",
        "axes.linewidth": 0.9,
        "grid.color": "#E2E8F0",
        "grid.linewidth": 0.6,
        "font.family": "DejaVu Sans",
        "font.size": 9,
        "axes.titlesize": 10.5,
        "axes.titleweight": "bold",
        "axes.labelsize": 9.5,
        "xtick.labelsize": 8.5,
        "ytick.labelsize": 8.5,
        "legend.fontsize": 8,
        "savefig.dpi": 300,
    }
)


def _round_list(vals, ndigits: int = 4) -> List[float]:
    return [round(float(v), ndigits) for v in vals]


def _nodes_from_assignment(node_ids: List[str], assigned_parts: Dict[str, dict]) -> List[NodeParam]:
    return [
        NodeParam(
            node_id=nid,
            ymax=float(assigned_parts[nid]["ymax"]),
            ymin=float(assigned_parts[nid]["ymin"]),
            k_val=float(assigned_parts[nid]["k_val"]),
            n_hill=float(assigned_parts[nid]["n_hill"]),
            c_weight=float(assigned_parts[nid]["c_weight"]),
            gamma=float(assigned_parts[nid]["gamma"]),
        )
        for nid in node_ids
    ]


def _ssa_worker(task: dict) -> dict:
    """Top-level worker for deterministic parallel SSA execution across (preset, mode, input_key)."""
    nodes = [NodeParam(**nd) for nd in task["nodes"]]
    host = HostConfig(**task["host"])
    res = sample_nonlinear_dag(
        nodes,
        [tuple(e) for e in task["edges"]],
        task["output_id"],
        task["input_values"],
        host,
        expected=task["expected"],
        horizon=HORIZON_LOGIC,
        omega=OMEGA_SSA,
        repeats=task["repeats"],
        master_seed=task["seed"],
        low=LOW_THRESHOLD,
        high=HIGH_THRESHOLD,
        eps_ss=EPS_SS_SSA,
        eps=EPS_FLOOR,
        keep_trajectories=15,
        keep_cell_frames=64,
    )
    return {
        "preset_id": task["preset_id"],
        "mode": task["mode"],
        "input_key": task["input_key"],
        "seed": task["seed"],
        "summary": res,
    }


def _evaluate_grid_for_assignment(
    node_ids: List[str],
    edges: List[Tuple[str, str]],
    output_id: str,
    assigned_parts: Dict[str, dict],
    truth_table: Dict[str, int],
    l_bg_axis: List[float],
    c_scale_axis: List[float],
) -> dict:
    nodes = _nodes_from_assignment(node_ids, assigned_parts)
    times = np.linspace(0.0, HORIZON_LOGIC, 61)
    audit_records: List[Tuple[float, float, str]] = []
    cells_detail: List[dict] = []

    l_idx_map = {v: i for i, v in enumerate(l_bg_axis)}
    c_idx_map = {v: i for i, v in enumerate(c_scale_axis)}

    for l_bg, c_scale in grid_points(l_bg_axis, c_scale_axis):
        host = HostConfig(mode="resource_constrained", mu_max=0.023, beta=0.45, l_bg=l_bg, c_scale=c_scale)
        assessments = []
        fail_inputs: List[str] = []
        row_statuses: List[str] = []
        for k in INPUT_KEYS_2:
            exp = truth_table[k]
            sol = solve_nonlinear_dag(nodes, edges, output_id, INPUT_CONFIGS_2[k], host, times)
            if sol.status != "OK" or sol.trajectories is None or sol.times is None:
                row_statuses.append("ERROR")
                fail_inputs.append(f"{k}:ERROR")
                continue
            a = assess(
                sol.times,
                sol.trajectories[output_id],
                expected=exp,
                low=LOW_THRESHOLD,
                high=HIGH_THRESHOLD,
                eps_ss=EPS_SS_ODE,
                eps=EPS_FLOOR,
                interpolation="linear",
            )
            assessments.append(a)
            row_statuses.append(a.status)
            if a.status != "PASS":
                fail_inputs.append(f"{k}:{a.reason or a.status}")

        if "ERROR" in row_statuses:
            cell_status = "ERROR"
        elif "NON_STEADY" in row_statuses:
            cell_status = "NON_STEADY"
        elif "FAIL" in row_statuses:
            cell_status = "FAIL"
        else:
            cell_status = "PASS"

        wr = worst_ratio(assessments) if len(assessments) == 4 else {"ratio": None, "min_on": None, "max_off": None}
        audit_records.append((l_bg, c_scale, cell_status))
        cells_detail.append(
            {
                "l_bg_idx": l_idx_map[l_bg],
                "c_scale_idx": c_idx_map[c_scale],
                "l_bg": l_bg,
                "c_scale": c_scale,
                "status": cell_status,
                "fail_inputs": fail_inputs,
                "min_on": round(wr["min_on"], 4) if wr.get("min_on") is not None else None,
                "max_off": round(wr["max_off"], 4) if wr.get("max_off") is not None else None,
                "ratio": round(wr["ratio"], 3) if wr.get("ratio") is not None else None,
            }
        )

    audited = audit_grid(l_bg_axis, c_scale_axis, audit_records)
    return {"audit": audited, "cells": cells_detail}


def _histogram_summary(values: List[float], n_bins: int = 16) -> dict:
    if not values:
        return {"edges": [], "counts": []}
    arr = np.asarray(values, dtype=np.float64)
    lo = float(min(0.0, np.min(arr)))
    hi = float(max(HIGH_THRESHOLD * 1.25, np.max(arr) * 1.05))
    if hi <= lo:
        hi = lo + 1.0
    counts, edges = np.histogram(arr, bins=n_bins, range=(lo, hi))
    return {
        "edges": _round_list(edges, 4),
        "counts": [int(c) for c in counts],
    }


def _record_experiment_run(
    db_path: Path,
    run_id: str,
    experiment_type: str,
    config: dict,
    master_seed: int,
    summary: dict,
) -> None:
    env_versions = {
        "app_version": APP_VERSION,
        "python": platform.python_version(),
        "numpy": np.__version__,
        "scipy": scipy.__version__,
        "matplotlib": matplotlib.__version__,
    }
    with closing(sqlite3.connect(db_path)) as conn:
        with conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO experiment_runs (
                    run_id, experiment_type, config_json, master_seed,
                    env_versions_json, summary_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    run_id,
                    experiment_type,
                    json.dumps(config, ensure_ascii=False),
                    int(master_seed),
                    json.dumps(env_versions, ensure_ascii=False),
                    json.dumps(summary, ensure_ascii=False),
                    datetime.now(timezone.utc).isoformat(),
                ),
            )


def _save_fig(fig: plt.Figure, stem: str) -> Tuple[Path, Path]:
    FIGURES_DIR.mkdir(parents=True, exist_ok=True)
    png_path = FIGURES_DIR / f"{stem}.png"
    svg_path = FIGURES_DIR / f"{stem}.svg"
    fig.savefig(png_path, dpi=300, bbox_inches="tight", facecolor="#FFFFFF")
    fig.savefig(svg_path, bbox_inches="tight", facecolor="#FFFFFF")
    plt.close(fig)
    return png_path, svg_path


def _plot_fig1_exp1(exp1_data: dict, lib: dict) -> Tuple[Path, Path]:
    fig, axes = plt.subplots(1, 4, figsize=(14.5, 3.7), gridspec_kw={"width_ratios": [1, 1, 1, 1.25]})
    x = np.arange(4)
    w = 0.36

    for idx, preset in enumerate(LOGIC_PRESETS):
        ax = axes[idx]
        pid = preset["id"]
        d = exp1_data[pid]
        y_id = [d["ideal"]["rows"][k]["ode_steady"] for k in INPUT_KEYS_2]
        y_rc = [d["resource_constrained"]["rows"][k]["ode_steady"] for k in INPUT_KEYS_2]

        ax.axhspan(LOW_THRESHOLD, HIGH_THRESHOLD, color="#FEF3C7", alpha=0.55, zorder=0, label="Gray zone (0.15-1.00)")
        ax.axhline(LOW_THRESHOLD, color="#D97706", linestyle="--", linewidth=0.9, zorder=1)
        ax.axhline(HIGH_THRESHOLD, color="#0F766E", linestyle="--", linewidth=0.9, zorder=1)

        bars_id = ax.bar(x - w / 2, y_id, width=w, color="#2563EB", edgecolor="#1E40AF", linewidth=0.6, label="Ideal", zorder=3)
        bars_rc = ax.bar(x + w / 2, y_rc, width=w, color="#0F766E", edgecolor="#115E59", linewidth=0.6, label="Resource-Constrained", zorder=3)

        for bi, k in enumerate(INPUT_KEYS_2):
            st_rc = d["resource_constrained"]["rows"][k]["status"]
            if st_rc != "PASS":
                bars_rc[bi].set_facecolor("#DC2626")
                bars_rc[bi].set_edgecolor("#991B1B")
                bars_rc[bi].set_hatch("//")
                ax.annotate(
                    "FAIL",
                    xy=(x[bi] + w / 2, y_rc[bi]),
                    xytext=(0, 4),
                    textcoords="offset points",
                    ha="center",
                    fontsize=7.5,
                    fontweight="bold",
                    color="#B91C1C",
                )

        ax.set_xticks(x)
        ax.set_xticklabels([f"{k}\n(exp={d['truth_table'][k]})" for k in INPUT_KEYS_2])
        ax.set_title(f"{preset['name']} ({d['gates']}g, d={d['depth']})")
        ax.set_ylabel("Steady-state output (RPU)" if idx == 0 else "")
        ax.set_ylim(0, max(max(y_id), max(y_rc), 1.3) * 1.22)
        ax.grid(axis="y", alpha=0.5)
        r_id = d["ideal"]["worst_ratio"]["ratio"]
        r_rc = d["resource_constrained"]["worst_ratio"]["ratio"]
        ax.text(
            0.03,
            0.95,
            f"Ratio: {r_id:.1f} -> {r_rc:.1f}",
            transform=ax.transAxes,
            fontsize=7.8,
            va="top",
            bbox=dict(boxstyle="round,pad=0.22", facecolor="#F8FAFC", edgecolor="#CBD5E1"),
        )
        if idx == 0:
            ax.legend(loc="center right", bbox_to_anchor=(0.98, 0.62), frameon=True, facecolor="#FFFFFF", framealpha=0.95, fontsize=7.6)

    # Panel 4: XOR input '10' ODE trajectory attenuation
    ax4 = axes[3]
    xor_d = exp1_data["xor"]
    t = np.asarray(xor_d["times"])
    y_id_10 = np.asarray(xor_d["ideal"]["ode_output"]["10"])
    y_rc_10 = np.asarray(xor_d["resource_constrained"]["ode_output"]["10"])
    ax4.axvspan(0.8 * HORIZON_LOGIC, HORIZON_LOGIC, color="#E0F2FE", alpha=0.45, label="Steady window [480, 600]")
    ax4.axhspan(LOW_THRESHOLD, HIGH_THRESHOLD, color="#FEF3C7", alpha=0.45)
    ax4.axhline(HIGH_THRESHOLD, color="#0F766E", linestyle="--", linewidth=0.9)
    ax4.axhline(LOW_THRESHOLD, color="#D97706", linestyle="--", linewidth=0.9)
    ax4.plot(t, y_id_10, color="#2563EB", linewidth=1.8, label="XOR '10' Ideal (PASS)")
    ax4.plot(t, y_rc_10, color="#DC2626", linewidth=1.8, linestyle="-.", label="XOR '10' RC (FAIL: gray_zone)")
    ax4.set_title("XOR Input '10' Verdict Flip")
    ax4.set_xlabel("Time (min)")
    ax4.set_ylabel("Output (RPU)")
    ax4.set_xlim(0, HORIZON_LOGIC)
    ax4.set_ylim(0, max(float(np.max(y_id_10)), 1.3) * 1.15)
    ax4.grid(True, alpha=0.5)
    ax4.legend(loc="lower right", frameon=True, facecolor="#FFFFFF", framealpha=0.92, fontsize=7.5)

    fig.suptitle(
        f"Experiment 1: Ideal vs Resource-Constrained (L_bg={HOST_RC_REF.l_bg}, c_scale={HOST_RC_REF.c_scale}) | "
        f"UCF: {lib['ucf_version']} ({lib['file_sha256'][:10]})",
        fontsize=10.5,
        fontweight="bold",
        y=1.03,
    )
    fig.tight_layout()
    return _save_fig(fig, "fig1_exp1_deterministic")


def _plot_fig2_exp2(exp1_data: dict, exp2_or: dict, lib: dict) -> Tuple[Path, Path]:
    fig, axes = plt.subplots(2, 2, figsize=(12.2, 6.8))
    or_det = exp1_data["or"]
    t_ode = np.asarray(or_det["times"])

    for row_i, mode in enumerate(("ideal", "resource_constrained")):
        mode_label = "Ideal" if mode == "ideal" else f"RC (L_bg={HOST_RC_REF.l_bg}, c={HOST_RC_REF.c_scale})"
        s_on = exp2_or[mode]["10"]
        s_off = exp2_or[mode]["00"]
        t_ssa = np.asarray(s_on["sample_times"])

        # Left: Dual-track oscilloscope (ODE + 15 SSA trajectories + ensemble mean)
        ax_l = axes[row_i, 0]
        ax_l.axvspan(0.8 * HORIZON_LOGIC, HORIZON_LOGIC, color="#E0F2FE", alpha=0.4)
        ax_l.axhline(HIGH_THRESHOLD, color="#0F766E", linestyle="--", linewidth=1.0, label="High threshold (1.00)")
        ax_l.axhline(LOW_THRESHOLD, color="#D97706", linestyle="--", linewidth=1.0, label="Low threshold (0.15)")

        for tr in s_on["representative_trajectories"]:
            ax_l.plot(t_ssa, tr, color="#2563EB", alpha=0.16, linewidth=0.7)
        for tr in s_off["representative_trajectories"]:
            ax_l.plot(t_ssa, tr, color="#64748B", alpha=0.22, linewidth=0.7)

        mean_on = np.mean(np.asarray(s_on["representative_trajectories"]), axis=0)
        ax_l.plot(t_ode, or_det[mode]["ode_output"]["10"], color="#1D4ED8", linewidth=2.0, label="ODE ON ('10')")
        ax_l.plot(t_ssa, mean_on, color="#0F766E", linewidth=1.6, linestyle=":", label="SSA 15-path mean ('10')")
        ax_l.plot(t_ode, or_det[mode]["ode_output"]["00"], color="#334155", linewidth=1.6, label="ODE OFF ('00')")
        ax_l.set_title(f"{mode_label}: Trajectories (15 of N=200)")
        ax_l.set_xlabel("Time (min)" if row_i == 1 else "")
        ax_l.set_ylabel("Output (RPU)")
        ax_l.set_xlim(0, HORIZON_LOGIC)
        ax_l.set_ylim(-0.05, 4.8)
        ax_l.grid(True, alpha=0.5)
        ax_l.legend(loc="lower right", ncol=2, fontsize=7.2, framealpha=0.94)

        # Right: Full-sample steady-state histogram (N=200)
        ax_r = axes[row_i, 1]
        ax_r.axvspan(LOW_THRESHOLD, HIGH_THRESHOLD, color="#FEF3C7", alpha=0.5, label="Gray zone")
        ax_r.axvline(LOW_THRESHOLD, color="#D97706", linestyle="--", linewidth=1.0)
        ax_r.axvline(HIGH_THRESHOLD, color="#0F766E", linestyle="--", linewidth=1.0)
        n_off, _, _ = ax_r.hist(s_off["steady_means"], bins=15, color="#64748B", alpha=0.75, edgecolor="#334155", label=f"OFF '00' (valid={s_off['valid']}/{s_off['planned']})")
        n_on, _, _ = ax_r.hist(s_on["steady_means"], bins=22, color="#0F766E" if mode == "resource_constrained" else "#2563EB", alpha=0.72, edgecolor="#0F172A", label=f"ON '10' (valid={s_on['valid']}/{s_on['planned']})")
        ax_r.axvline(or_det[mode]["rows"]["10"]["ode_steady"], color="#DC2626", linewidth=1.5, linestyle="-.", label="ODE steady ('10')")
        ymax_hist = max(float(np.max(n_off)) if len(n_off) else 10.0, float(np.max(n_on)) if len(n_on) else 10.0)
        ax_r.set_ylim(0, ymax_hist * 1.28)

        w_on = s_on["wilson95"]
        w_str = f"[{w_on[0]*100:.2f}%, {w_on[1]*100:.2f}%]" if w_on else "N/A"
        ax_r.text(
            0.97,
            0.96,
            f"ON '10' valid={s_on['valid']}/{s_on['planned']}, FAIL={s_on['FAIL']}, NS={s_on['NON_STEADY']}\n"
            f"95% Wilson fail CI: {w_str}\n"
            f"SSA mean={np.mean(s_on['steady_means']):.3f} vs ODE={or_det[mode]['rows']['10']['ode_steady']:.3f}",
            transform=ax_r.transAxes,
            ha="right",
            va="top",
            fontsize=7.5,
            bbox=dict(boxstyle="round,pad=0.28", facecolor="#F8FAFC", edgecolor="#CBD5E1"),
        )
        ax_r.set_title(f"{mode_label}: Steady Distribution (N=200)")
        ax_r.set_xlabel("Window time-weighted steady mean (RPU)" if row_i == 1 else "")
        ax_r.set_ylabel("Replicate count")
        ax_r.set_xlim(-0.05, 4.8)
        ax_r.grid(True, alpha=0.5)
        ax_r.legend(loc="upper left", bbox_to_anchor=(0.22, 0.96), fontsize=7.2, framealpha=0.94)

    fig.suptitle(
        f"Experiment 2: Two-Stage OR Independent-Stream SSA (N=200, Omega={OMEGA_SSA}, seed={SSA_MASTER_SEED}) | "
        f"UCF: {lib['ucf_version']}",
        fontsize=10.5,
        fontweight="bold",
        y=1.01,
    )
    fig.tight_layout()
    return _save_fig(fig, "fig2_exp2_stochastic_or")


def _plot_fig3_exp3(exp3_xor: dict, lib: dict) -> Tuple[Path, Path]:
    fig, axes = plt.subplots(1, 4, figsize=(15.0, 3.9), gridspec_kw={"width_ratios": [1, 1, 1, 0.85]})
    strategies = [
        ("baseline_greedy", "Baseline Greedy\n(1 eval, dynamic range)"),
        ("ideal_sa", "Ideal SA\n(60 evals, resource-blind)"),
        ("resource_aware_sa", "Resource-Aware SA\n(60 evals, resource-aware)"),
    ]
    # Colorblind-friendly Teal (#0F766E) for PASS=1, Coral (#E11D48) for FAIL=0
    from matplotlib.colors import ListedColormap
    cmap = ListedColormap(["#FCA5A5", "#0F766E"])

    pass_counts = []
    for idx, (sname, title) in enumerate(strategies):
        ax = axes[idx]
        sdata = exp3_xor["strategies"][sname]
        mat = np.zeros((len(C_SCALE_AXIS), len(L_BG_AXIS)), dtype=int)
        for cell in sdata["cells"]:
            mat[cell["c_scale_idx"], cell["l_bg_idx"]] = 1 if cell["status"] == "PASS" else 0
        ax.imshow(mat, origin="lower", cmap=cmap, vmin=0, vmax=1, aspect="auto")
        # Draw subtle cell borders
        ax.set_xticks(range(0, len(L_BG_AXIS), 2))
        ax.set_xticklabels([f"{L_BG_AXIS[i]:.1f}" for i in range(0, len(L_BG_AXIS), 2)])
        ax.set_yticks(range(0, len(C_SCALE_AXIS), 2))
        ax.set_yticklabels([f"{C_SCALE_AXIS[i]:.0f}" for i in range(0, len(C_SCALE_AXIS), 2)])
        ax.set_xlabel("Background load L_bg")
        ax.set_ylabel("Burden weight scale c_scale" if idx == 0 else "")
        n_pass = sdata["audit"]["counts"].get("PASS", 0)
        n_tot = sdata["audit"]["planned"]
        pass_counts.append(n_pass)
        ax.set_title(f"{title}\nPASS: {n_pass}/{n_tot} ({100.0 * n_pass / n_tot:.1f}%)")
        for xtick in np.arange(-0.5, len(L_BG_AXIS), 1):
            ax.axvline(xtick, color="#FFFFFF", linewidth=0.45, alpha=0.6)
        for ytick in np.arange(-0.5, len(C_SCALE_AXIS), 1):
            ax.axhline(ytick, color="#FFFFFF", linewidth=0.45, alpha=0.6)

    # Panel 4: Bar comparison
    ax4 = axes[3]
    labels = ["Greedy", "Ideal\nSA", "Resource\nSA"]
    colors = ["#94A3B8", "#2563EB", "#0F766E"]
    bars = ax4.bar(labels, pass_counts, color=colors, edgecolor="#0F172A", linewidth=0.6, width=0.55)
    ax4.set_ylim(0, 132)
    ax4.set_ylabel("Passing grid cells (of 121)")
    ax4.set_title(f"Fair Ablation Summary\n(audit_budget={exp3_xor['budget_audit']})")
    ax4.grid(axis="y", alpha=0.5)
    for b, cnt in zip(bars, pass_counts):
        ax4.text(b.get_x() + b.get_width() / 2, cnt + 3, f"{cnt}/121\n({100*cnt/121:.1f}%)", ha="center", va="bottom", fontsize=8, fontweight="bold")

    fig.suptitle(
        f"Experiment 3: XOR 3-Strategy Fair Ablation on 11x11 Parameter Grid (SA budget={ALLOC_BUDGET}, seed={ALLOC_SEED}) | "
        f"UCF: {lib['ucf_version']}",
        fontsize=10.5,
        fontweight="bold",
        y=1.04,
    )
    fig.tight_layout()
    return _save_fig(fig, "fig3_exp3_grid_ablation")


def _plot_fig4_extA(rep_data: dict, lib: dict) -> Tuple[Path, Path]:
    fig, axes = plt.subplots(1, 3, figsize=(13.8, 3.8), sharey=True)
    t = np.asarray(rep_data["times"])
    colors = {"R1": "#0F766E", "R2": "#2563EB", "R3": "#D97706"}

    for idx, cond in enumerate(rep_data["conditions"]):
        ax = axes[idx]
        ax.axvspan(0, HORIZON_REPRESSILATOR * 0.35, color="#F1F5F9", alpha=0.85, label="Transient discard (35%)")
        for rid in ("R1", "R2", "R3"):
            ax.plot(t, cond["trajectories"][rid], color=colors[rid], linewidth=1.4 if rid == "R1" else 1.0, alpha=0.95 if rid == "R1" else 0.65, label=f"{rid} ({rep_data['parts'][rid]})")
        osc = cond["oscillation"]
        if osc["peak_times"]:
            ax.scatter(osc["peak_times"], osc["peak_values"], color="#DC2626", s=24, zorder=5, label="R1 peaks")
        t_str = f"{osc['mean_period']:.1f} min" if osc["mean_period"] else "N/A"
        a_str = f"{osc['mean_amplitude']:.2f} RPU" if osc["mean_amplitude"] else "N/A"
        r_str = f"{osc['min_amplitude_ratio']:.4f}" if osc["min_amplitude_ratio"] else "N/A"
        ax.set_title(f"{cond['label']}\n[{osc['status']}]")
        ax.set_xlabel("Time (min)")
        if idx == 0:
            ax.set_ylabel("Repressor concentration (RPU)")
        ax.set_xlim(0, HORIZON_REPRESSILATOR)
        ax.set_ylim(-0.05, 4.55)
        ax.grid(True, alpha=0.5)
        ax.text(
            0.97,
            0.96,
            f"Peaks={osc['peak_count']} | T={t_str}\nA={a_str} | $\\min(A_{{k+1}}/A_k)$={r_str}",
            transform=ax.transAxes,
            ha="right",
            va="top",
            fontsize=7.6,
            bbox=dict(boxstyle="round,pad=0.26", facecolor="#FFFFFF", edgecolor="#CBD5E1", alpha=0.95),
        )
        if idx == 0:
            ax.legend(loc="upper left", bbox_to_anchor=(0.01, 0.96), fontsize=6.9, framealpha=0.94)

    fig.suptitle(
        f"Extension A: Cyclic 3-Repressor Repressilator (P1_PhlF -> S2_SrpR -> B1_BM3R1) | "
        f"Criterion: >=3 peaks & $\\min(A_{{k+1}}/A_k) \\geq 0.95$ | UCF: {lib['ucf_version']}",
        fontsize=10.2,
        fontweight="bold",
        y=1.04,
    )
    fig.tight_layout()
    return _save_fig(fig, "fig4_extA_repressilator")


def _plot_fig5_extB(reg_data: dict) -> Tuple[Path, Path]:
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(12.6, 4.3), gridspec_kw={"width_ratios": [1.05, 1.25]})

    # Left: Global FFL subtype distribution
    subtypes = ["C1-FFL", "C2-FFL", "C3-FFL", "C4-FFL", "I1-FFL", "I2-FFL", "I3-FFL", "I4-FFL"]
    counts = [reg_data["global_subtype_counts"].get(s, 0) for s in subtypes]
    bar_colors = ["#0F766E" if s.startswith("C") else "#2563EB" for s in subtypes]
    bars = ax1.bar(subtypes, counts, color=bar_colors, edgecolor="#0F172A", linewidth=0.55)
    ax1.set_title(f"E. coli K-12 FFL Subtypes (Total={reg_data['global_ffl_total']})")
    ax1.set_ylabel("Detected FFL count")
    ax1.tick_params(axis="x", rotation=25)
    ax1.grid(axis="y", alpha=0.5)
    for b, c in zip(bars, counts):
        ax1.text(b.get_x() + b.get_width() / 2, c + 12, str(c), ha="center", va="bottom", fontsize=7.8)

    # Right: Classic CRP -> AraC -> targets natural FFL topology
    ax2.set_title("Extracted Natural FFL Motif Cluster: CRP -> AraC -> Target Operons")
    ax2.axis("off")
    ax2.set_xlim(-0.1, 1.1)
    ax2.set_ylim(-0.08, 1.08)

    targets = reg_data["ara_targets"]
    pos = {"CRP": (0.12, 0.80), "AraC": (0.50, 0.52)}
    ys = np.linspace(0.92, 0.08, max(len(targets), 1))
    for i, tinfo in enumerate(targets):
        pos[tinfo["z"]] = (0.90, float(ys[i]))

    def draw_edge(u_name: str, v_name: str, sign: str, rad: float = 0.0) -> None:
        x1, y1 = pos[u_name]
        x2, y2 = pos[v_name]
        color = "#0F766E" if sign == "+" else "#DC2626"
        ls = "-" if sign == "+" else "--"
        arrow = FancyArrowPatch(
            (x1, y1),
            (x2, y2),
            connectionstyle=f"arc3,rad={rad}",
            arrowstyle="-|>" if sign == "+" else "|-|",
            mutation_scale=11 if sign == "+" else 5,
            linewidth=1.35,
            linestyle=ls,
            color=color,
            shrinkA=18,
            shrinkB=18,
            zorder=2,
        )
        ax2.add_patch(arrow)

    draw_edge("CRP", "AraC", "+", rad=-0.08)
    for tinfo in targets:
        draw_edge("CRP", tinfo["z"], tinfo["signs"]["xz"], rad=0.10)
        draw_edge("AraC", tinfo["z"], tinfo["signs"]["yz"], rad=0.0)

    for label, (px, py) in pos.items():
        bg = "#DBEAFE" if label == "CRP" else ("#CCFBF1" if label == "AraC" else "#F8FAFC")
        ec = "#1D4ED8" if label == "CRP" else ("#0F766E" if label == "AraC" else "#64748B")
        ax2.text(
            px,
            py,
            label,
            ha="center",
            va="center",
            fontsize=8.8,
            fontweight="bold" if label in ("CRP", "AraC") else "normal",
            bbox=dict(boxstyle="round,pad=0.35", facecolor=bg, edgecolor=ec, linewidth=1.2),
            zorder=4,
        )

    ax2.text(
        0.02,
        0.02,
        "Solid green arrow: activation (+) | Dashed red bar: repression (-)\n"
        "C1-FFL: CRP->AraC->araE/F/G/H (+,+,+) | I3-FFL: CRP->AraC->xylA/B (+,-,+)",
        transform=ax2.transAxes,
        fontsize=7.6,
        bbox=dict(boxstyle="round,pad=0.25", facecolor="#F8FAFC", edgecolor="#CBD5E1"),
    )

    fig.suptitle(
        f"Extension B: RegulonDB Natural Regulatory Network Topology & FFL Motifs | "
        f"Source: {reg_data['source_version']} ({reg_data['total_edges']} edges)",
        fontsize=10.3,
        fontweight="bold",
        y=1.02,
    )
    fig.tight_layout()
    return _save_fig(fig, "fig5_extB_regulondb_ffl")


def _write_precomputed_json(preset_id: str, payload: dict) -> dict:
    PRECOMPUTED_DIR.mkdir(parents=True, exist_ok=True)
    out_path = PRECOMPUTED_DIR / f"{preset_id}.json"
    raw_text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    raw_bytes = raw_text.encode("utf-8")
    out_path.write_bytes(raw_bytes)
    gz_bytes = gzip.compress(raw_bytes, compresslevel=9)
    if len(gz_bytes) >= 45 * 1024:
        raise RuntimeError(
            f"Precomputed snapshot {preset_id}.json exceeded 45 KB gzip limit: {len(gz_bytes)} bytes"
        )
    return {
        "preset_id": preset_id,
        "file": f"backend/data/precomputed/{preset_id}.json",
        "raw_bytes": len(raw_bytes),
        "gzip_bytes": len(gz_bytes),
        "gzip_kb": round(len(gz_bytes) / 1024.0, 2),
    }


def run_all() -> dict:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    FIGURES_DIR.mkdir(parents=True, exist_ok=True)
    PRECOMPUTED_DIR.mkdir(parents=True, exist_ok=True)

    lib, parts = load_ucf_parts_from_db(DEFAULT_DB_PATH)
    parts_by_id = {p["part_id"]: p for p in parts}
    times_ode = np.linspace(0.0, HORIZON_LOGIC, 121)

    # =========================================================================
    # Experiment 1 & Experiment 3: Allocations + Deterministic ODE + 11x11 Grid
    # =========================================================================
    exp1_rows_csv: List[dict] = []
    exp3_rows_csv: List[dict] = []
    exp1_store: Dict[str, dict] = {}
    exp3_store: Dict[str, dict] = {}
    ssa_tasks: List[dict] = []

    for p_idx, preset in enumerate(LOGIC_PRESETS):
        pid = preset["id"]
        target = preset["target"]
        graph = synthesize(target, 2)
        ver = verify_generated(graph)
        assert ver["equivalent"], f"Synthesizer equivalence failed for {pid}"
        node_ids, edges, out_id = graph_to_dag(graph)
        tt = {k: int(target[i]) for i, k in enumerate(INPUT_KEYS_2)}

        # Three fair strategies
        res_greedy = allocate_parameters(
            node_ids, edges, out_id, parts, INPUT_CONFIGS_2, tt,
            strategy="baseline_greedy", budget=ALLOC_BUDGET, seed=ALLOC_SEED,
        )
        res_ideal = allocate_parameters(
            node_ids, edges, out_id, parts, INPUT_CONFIGS_2, tt,
            strategy="ideal_sa", budget=ALLOC_BUDGET, seed=ALLOC_SEED,
        )
        res_rc = allocate_parameters(
            node_ids, edges, out_id, parts, INPUT_CONFIGS_2, tt,
            strategy="resource_aware_sa", budget=ALLOC_BUDGET, seed=ALLOC_SEED,
            host_rc=HOST_RC_OPT,
        )
        budget_status = audit_budget(res_ideal["budget_record"], res_rc["budget_record"])
        assert budget_status == "MATCH", f"Budget audit failed for {pid}: {budget_status}"

        # Experiment 1 uses the ideal_sa resource-blind design to test Ideal vs Resource-Constrained shift
        ref_assigned = res_ideal["assigned_parts"]
        ref_nodes = _nodes_from_assignment(node_ids, ref_assigned)

        preset_det: dict = {
            "preset": preset,
            "graph": graph,
            "gates": ver["gates"],
            "depth": ver["depth"],
            "equivalent": ver["equivalent"],
            "node_ids": node_ids,
            "edges": edges,
            "output_id": out_id,
            "truth_table": tt,
            "assignment": res_ideal["assignment"],
            "assigned_parts": ref_assigned,
            "times": _round_list(times_ode, 2),
        }

        for m_idx, (mode_name, host) in enumerate((("ideal", HOST_IDEAL), ("resource_constrained", HOST_RC_REF))):
            assessments = []
            mode_rows: Dict[str, dict] = {}
            ode_output: Dict[str, List[float]] = {}
            ode_nodes: Dict[str, Dict[str, List[float]]] = {}

            for k_idx, k in enumerate(INPUT_KEYS_2):
                exp = tt[k]
                sol = solve_nonlinear_dag(ref_nodes, edges, out_id, INPUT_CONFIGS_2[k], host, times_ode)
                assert sol.status == "OK" and sol.trajectories is not None and sol.times is not None
                a = assess(
                    sol.times, sol.trajectories[out_id], expected=exp,
                    low=LOW_THRESHOLD, high=HIGH_THRESHOLD,
                    eps_ss=EPS_SS_ODE, eps=EPS_FLOOR, interpolation="linear",
                )
                assessments.append(a)
                ode_output[k] = _round_list(sol.trajectories[out_id], 4)
                ode_nodes[k] = {nid: _round_list(sol.trajectories[nid][::2], 3) for nid in node_ids}
                mode_rows[k] = {
                    "input_key": k,
                    "expected": exp,
                    "ode_steady": round(a.mean, 4),
                    "status": a.status,
                    "reason": a.reason,
                    "drift": round(a.drift, 5),
                    "outside_fraction": round(a.outside_fraction, 4),
                    "t50": round(a.t50, 2) if a.t50 is not None else None,
                    "t50_reason": a.t50_reason,
                    "peak_internal_load": round(sol.peak_internal_load, 4),
                }

                # Queue SSA task for Experiment 2 & snapshots
                task_seed = SSA_MASTER_SEED + p_idx * 1000 + m_idx * 100 + k_idx
                ssa_tasks.append(
                    {
                        "preset_id": pid,
                        "mode": mode_name,
                        "input_key": k,
                        "expected": exp,
                        "repeats": preset["ssa_repeats"],
                        "seed": task_seed,
                        "nodes": [nd.__dict__ for nd in ref_nodes],
                        "edges": edges,
                        "output_id": out_id,
                        "input_values": INPUT_CONFIGS_2[k],
                        "host": host.__dict__,
                    }
                )

            wr = worst_ratio(assessments)
            preset_det[mode_name] = {
                "host": host.__dict__,
                "rows": mode_rows,
                "ode_output": ode_output,
                "ode_nodes": ode_nodes,
                "worst_ratio": {
                    "min_on": round(wr["min_on"], 4) if wr.get("min_on") is not None else None,
                    "max_off": round(wr["max_off"], 4) if wr.get("max_off") is not None else None,
                    "ratio": round(wr["ratio"], 3) if wr.get("ratio") is not None else None,
                    "reason": wr.get("reason"),
                },
            }

            for k in INPUT_KEYS_2:
                r = mode_rows[k]
                exp1_rows_csv.append(
                    {
                        "preset_id": pid,
                        "case_code": preset["code"],
                        "target": target,
                        "gates": ver["gates"],
                        "depth": ver["depth"],
                        "equivalent": ver["equivalent"],
                        "mode": mode_name,
                        "l_bg": host.l_bg,
                        "c_scale": host.c_scale,
                        "input_key": k,
                        "expected": r["expected"],
                        "ode_steady_rpu": r["ode_steady"],
                        "status": r["status"],
                        "reason": r["reason"] or "",
                        "drift": r["drift"],
                        "outside_fraction": r["outside_fraction"],
                        "t50_min": "" if r["t50"] is None else r["t50"],
                        "t50_reason": r["t50_reason"] or "",
                        "worst_on_off_ratio": "" if wr.get("ratio") is None else round(wr["ratio"], 3),
                        "peak_internal_load": r["peak_internal_load"],
                        "assignment_json": json.dumps(res_ideal["assignment"], sort_keys=True),
                        "ucf_version": lib["ucf_version"],
                        "is_offline_seed": lib["is_offline_seed"],
                    }
                )

        exp1_store[pid] = preset_det

        # Experiment 3: 11x11 2D grid across all 3 strategies
        strat_payloads = {}
        for sname, sres in (
            ("baseline_greedy", res_greedy),
            ("ideal_sa", res_ideal),
            ("resource_aware_sa", res_rc),
        ):
            grid_res = _evaluate_grid_for_assignment(
                node_ids, edges, out_id, sres["assigned_parts"], tt, L_BG_AXIS, C_SCALE_AXIS
            )
            brec = sres["budget_record"]
            strat_payloads[sname] = {
                "assignment": sres["assignment"],
                "budget_record": brec.__dict__,
                "audit": grid_res["audit"],
                "cells": grid_res["cells"],
            }
            for cell in grid_res["cells"]:
                exp3_rows_csv.append(
                    {
                        "preset_id": pid,
                        "strategy": sname,
                        "algorithm_id": brec.algorithm_id,
                        "seed": brec.seed,
                        "budget": brec.budget,
                        "evaluations": brec.evaluations,
                        "budget_audit_ideal_vs_rc": budget_status,
                        "l_bg": cell["l_bg"],
                        "c_scale": cell["c_scale"],
                        "status": cell["status"],
                        "fail_inputs": ";".join(cell["fail_inputs"]),
                        "min_on_rpu": "" if cell["min_on"] is None else cell["min_on"],
                        "max_off_rpu": "" if cell["max_off"] is None else cell["max_off"],
                        "worst_ratio": "" if cell["ratio"] is None else cell["ratio"],
                        "grid_pass_count": grid_res["audit"]["counts"].get("PASS", 0),
                        "grid_planned": grid_res["audit"]["planned"],
                        "assignment_json": json.dumps(sres["assignment"], sort_keys=True),
                    }
                )

        exp3_store[pid] = {
            "l_bg_axis": L_BG_AXIS,
            "c_scale_axis": C_SCALE_AXIS,
            "budget_audit": budget_status,
            "strategies": strat_payloads,
        }

    # Write exp1_deterministic.csv & exp3_grid_ablation.csv
    with (OUTPUT_DIR / "exp1_deterministic.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(exp1_rows_csv[0].keys()), lineterminator="\n")
        w.writeheader()
        w.writerows(exp1_rows_csv)

    with (OUTPUT_DIR / "exp3_grid_ablation.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(exp3_rows_csv[0].keys()), lineterminator="\n")
        w.writeheader()
        w.writerows(exp3_rows_csv)

    # =========================================================================
    # Experiment 2: Independent-Stream SSA (Parallel deterministic execution)
    # =========================================================================
    ssa_store: Dict[str, Dict[str, Dict[str, dict]]] = {p["id"]: {"ideal": {}, "resource_constrained": {}} for p in LOGIC_PRESETS}
    with ProcessPoolExecutor(max_workers=4) as pool:
        for res in pool.map(_ssa_worker, ssa_tasks):
            ssa_store[res["preset_id"]][res["mode"]][res["input_key"]] = res["summary"]

    exp2_rows_csv: List[dict] = []
    cross_mode_cmp: Dict[str, Dict[str, dict]] = {}
    for preset in LOGIC_PRESETS:
        pid = preset["id"]
        cross_mode_cmp[pid] = {}
        for k in INPUT_KEYS_2:
            s_id = ssa_store[pid]["ideal"][k]
            s_rc = ssa_store[pid]["resource_constrained"][k]
            cmp = compare(s_rc["FAIL"], s_rc["valid"], s_id["FAIL"], s_id["valid"], independent=True)
            cross_mode_cmp[pid][k] = {
                "difference_rc_minus_ideal": round(cmp["difference"], 5) if cmp["difference"] is not None else None,
                "newcombe95": [round(x, 5) for x in cmp["newcombe95"]] if cmp["newcombe95"] is not None else None,
                "fisher_p": round(cmp["fisher_p"], 6) if cmp["fisher_p"] is not None else None,
            }
            for mode_name, s in (("ideal", s_id), ("resource_constrained", s_rc)):
                w_ci = s["wilson95"]
                exp2_rows_csv.append(
                    {
                        "preset_id": pid,
                        "mode": mode_name,
                        "input_key": k,
                        "expected": exp1_store[pid]["truth_table"][k],
                        "omega": OMEGA_SSA,
                        "master_seed": s["meta"]["master_seed"],
                        "planned": s["planned"],
                        "started": s["started"],
                        "valid": s["valid"],
                        "PASS": s["PASS"],
                        "FAIL": s["FAIL"],
                        "NON_STEADY": s["NON_STEADY"],
                        "ERROR": s["ERROR"],
                        "CANCELLED": s["CANCELLED"],
                        "gray_zone": s["gray_zone"],
                        "wrong_side": s["wrong_side"],
                        "coverage": round(s["coverage"], 4) if s["coverage"] is not None else "",
                        "failure_rate": round(s["failure_rate"], 5) if s["failure_rate"] is not None else "",
                        "wilson95_lo": round(w_ci[0], 5) if w_ci else "",
                        "wilson95_hi": round(w_ci[1], 5) if w_ci else "",
                        "ssa_mean_steady_rpu": round(float(np.mean(s["steady_means"])), 4) if s["steady_means"] else "",
                        "ssa_sd_steady_rpu": round(float(np.std(s["steady_means"], ddof=1)), 4) if len(s["steady_means"]) > 1 else "",
                        "ode_steady_rpu": exp1_store[pid][mode_name]["rows"][k]["ode_steady"],
                        "mean_outside_fraction": round(s["mean_outside_fraction"], 4) if s["mean_outside_fraction"] is not None else "",
                        "fisher_p_rc_vs_ideal": "" if cmp["fisher_p"] is None else round(cmp["fisher_p"], 6),
                        "newcombe95_lo": "" if cmp["newcombe95"] is None else round(cmp["newcombe95"][0], 5),
                        "newcombe95_hi": "" if cmp["newcombe95"] is None else round(cmp["newcombe95"][1], 5),
                    }
                )

    with (OUTPUT_DIR / "exp2_stochastic.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(exp2_rows_csv[0].keys()), lineterminator="\n")
        w.writeheader()
        w.writerows(exp2_rows_csv)

    # =========================================================================
    # Extension A: Repressilator 3-repressor cyclic ring
    # =========================================================================
    rep_part_ids = {"R1": "P1_PhlF", "R2": "S2_SrpR", "R3": "B1_BM3R1"}
    rep_parts = [parts_by_id[rep_part_ids["R1"]], parts_by_id[rep_part_ids["R2"]], parts_by_id[rep_part_ids["R3"]]]
    rep_nodes, rep_edges = build_repressilator_ring(rep_parts)
    times_rep = np.linspace(0.0, HORIZON_REPRESSILATOR, 1801)
    rep_cond_specs = [
        ("ideal", "Ideal (no burden)", HOST_IDEAL),
        ("rc_moderate", "RC Moderate (L_bg=0.5, c=1.0)", HostConfig(mode="resource_constrained", l_bg=0.5, c_scale=1.0)),
        ("rc_high", "RC High (L_bg=2.0, c=2.5)", HostConfig(mode="resource_constrained", l_bg=2.0, c_scale=2.5)),
    ]
    rep_conditions = []
    rep_csv_rows = []
    for cid, clabel, host in rep_cond_specs:
        sol = solve_repressilator(rep_nodes, rep_edges, host, times_rep, use_two_stage=True)
        assert sol["status"] == "OK"
        osc = assess_oscillation(sol["times"], sol["trajectories"]["R1"], transient_fraction=0.35, ratio_threshold=0.95)
        rep_conditions.append(
            {
                "id": cid,
                "label": clabel,
                "host": host.__dict__,
                "trajectories": {k: sol["trajectories"][k] for k in ("R1", "R2", "R3")},
                "oscillation": {
                    "status": osc.status,
                    "peak_count": osc.peak_count,
                    "mean_period": round(osc.mean_period, 2) if osc.mean_period is not None else None,
                    "mean_amplitude": round(osc.mean_amplitude, 4) if osc.mean_amplitude is not None else None,
                    "min_amplitude_ratio": round(osc.min_amplitude_ratio, 5) if osc.min_amplitude_ratio is not None else None,
                    "amplitude_ratios": [round(x, 5) for x in osc.amplitude_ratios],
                    "peak_times": [round(x, 2) for x in osc.peak_times],
                    "peak_values": [round(x, 4) for x in osc.peak_values],
                },
            }
        )
        rep_csv_rows.append(
            {
                "condition_id": cid,
                "label": clabel,
                "mode": host.mode,
                "l_bg": host.l_bg,
                "c_scale": host.c_scale,
                "parts": "P1_PhlF->S2_SrpR->B1_BM3R1",
                "horizon_min": HORIZON_REPRESSILATOR,
                "transient_discard_frac": 0.35,
                "status": osc.status,
                "peak_count": osc.peak_count,
                "mean_period_min": "" if osc.mean_period is None else round(osc.mean_period, 2),
                "mean_amplitude_rpu": "" if osc.mean_amplitude is None else round(osc.mean_amplitude, 4),
                "min_amplitude_ratio": "" if osc.min_amplitude_ratio is None else round(osc.min_amplitude_ratio, 5),
                "ucf_version": lib["ucf_version"],
            }
        )

    rep_data = {"times": times_rep, "parts": rep_part_ids, "conditions": rep_conditions}
    with (OUTPUT_DIR / "extA_repressilator.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rep_csv_rows[0].keys()), lineterminator="\n")
        w.writeheader()
        w.writerows(rep_csv_rows)

    # =========================================================================
    # Extension B: RegulonDB Natural Regulatory Network & FFL Analysis
    # =========================================================================
    all_edges = load_all_edges(DEFAULT_DB_PATH)
    all_ffls = detect_ffls(all_edges)
    all_fb = detect_feedback_loops(all_edges, max_length=2)
    subtype_counts = dict(Counter(m["subtype"] for m in all_ffls))
    class_counts = dict(Counter(m["motif_class"] for m in all_ffls))
    ara_ffls = [m for m in all_ffls if m["x_key"] == "crp" and m["y_key"] == "arac"]
    fnr_ffls = [m for m in all_ffls if m["x_key"] == "fnr" and m["y_key"] == "arca"]
    source_ver = all_edges[0]["source_version"] if all_edges else "unknown"

    reg_csv_rows = []
    for m in (ara_ffls + fnr_ffls)[:60]:
        reg_csv_rows.append(
            {
                "motif_class": m["motif_class"],
                "subtype": m["subtype"],
                "x_tf": m["x"],
                "y_tf": m["y"],
                "z_gene": m["z"],
                "sign_xy": m["signs"]["xy"],
                "sign_yz": m["signs"]["yz"],
                "sign_xz": m["signs"]["xz"],
                "evidence_xy": m["evidence"]["xy"],
                "evidence_yz": m["evidence"]["yz"],
                "evidence_xz": m["evidence"]["xz"],
                "source_version": source_ver,
            }
        )
    with (OUTPUT_DIR / "extB_regulondb_ffls.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(reg_csv_rows[0].keys()), lineterminator="\n")
        w.writeheader()
        w.writerows(reg_csv_rows)

    sub_arac = extract_subnetwork(DEFAULT_DB_PATH, ["AraC", "CRP"], hops=1, direction="out", max_edges=90, edges_cache=all_edges)
    reg_data = {
        "source_version": source_ver,
        "total_edges": len(all_edges),
        "global_ffl_total": len(all_ffls),
        "global_class_counts": class_counts,
        "global_subtype_counts": subtype_counts,
        "autoregulation_count": len(all_fb["autoregulation"]),
        "two_node_cycle_count": len(all_fb["two_node_cycles"]),
        "ara_targets": ara_ffls[:10],
        "fnr_targets": fnr_ffls[:10],
        "subnetwork": sub_arac,
    }

    # =========================================================================
    # Generate 300 DPI Paper Figures (PNG + SVG) & figure_index.csv
    # =========================================================================
    f1_png, f1_svg = _plot_fig1_exp1(exp1_store, lib)
    f2_png, f2_svg = _plot_fig2_exp2(exp1_store, ssa_store["or"], lib)
    f3_png, f3_svg = _plot_fig3_exp3(exp3_store["xor"], lib)
    f4_png, f4_svg = _plot_fig4_extA(rep_data, lib)
    f5_png, f5_svg = _plot_fig5_extB(reg_data)

    etl_manifest = json.loads((ROOT / "backend" / "data" / "raw" / "etl_manifest.json").read_text(encoding="utf-8"))
    rdb_sha = etl_manifest["regulondb"]["file_sha256"]

    fig_index_rows = [
        {
            "figure_id": "Fig1",
            "title": "Deterministic Ideal vs Resource-Constrained Comparison (NOR, OR, XOR)",
            "case_id": "C02;C01;C03",
            "run_id": "run_exp1_deterministic_v1",
            "app_version": APP_VERSION,
            "data_sha256": lib["file_sha256"],
            "config_summary": f"T=600,low={LOW_THRESHOLD},high={HIGH_THRESHOLD},l_bg={HOST_RC_REF.l_bg},c_scale={HOST_RC_REF.c_scale}",
            "result_csv": "science/outputs/exp1_deterministic.csv",
            "record_key": "preset_id=xor,mode=resource_constrained,input_key=10",
            "png_path": str(f1_png.relative_to(ROOT)).replace("\\", "/"),
            "svg_path": str(f1_svg.relative_to(ROOT)).replace("\\", "/"),
            "scene_link": f"?preset=xor&mode=resource_constrained&input=10&lbg={HOST_RC_REF.l_bg}&seed={ALLOC_SEED}",
        },
        {
            "figure_id": "Fig2",
            "title": "Two-Stage OR Independent-Stream Gillespie SSA (N=200)",
            "case_id": "C01",
            "run_id": "run_exp2_stochastic_or_v1",
            "app_version": APP_VERSION,
            "data_sha256": lib["file_sha256"],
            "config_summary": f"N=200,omega={OMEGA_SSA},seed={SSA_MASTER_SEED},l_bg={HOST_RC_REF.l_bg},c_scale={HOST_RC_REF.c_scale}",
            "result_csv": "science/outputs/exp2_stochastic.csv",
            "record_key": "preset_id=or,mode=resource_constrained,input_key=10",
            "png_path": str(f2_png.relative_to(ROOT)).replace("\\", "/"),
            "svg_path": str(f2_svg.relative_to(ROOT)).replace("\\", "/"),
            "scene_link": f"?preset=or&mode=resource_constrained&input=10&lbg={HOST_RC_REF.l_bg}&seed={SSA_MASTER_SEED}",
        },
        {
            "figure_id": "Fig3",
            "title": "XOR 3-Strategy Fair Ablation on 11x11 Parameter Grid",
            "case_id": "C03",
            "run_id": "run_exp3_grid_ablation_v1",
            "app_version": APP_VERSION,
            "data_sha256": lib["file_sha256"],
            "config_summary": f"budget={ALLOC_BUDGET},seed={ALLOC_SEED},grid=11x11,l_bg=0..4,c_scale=0..10",
            "result_csv": "science/outputs/exp3_grid_ablation.csv",
            "record_key": "preset_id=xor,strategy=resource_aware_sa",
            "png_path": str(f3_png.relative_to(ROOT)).replace("\\", "/"),
            "svg_path": str(f3_svg.relative_to(ROOT)).replace("\\", "/"),
            "scene_link": f"?preset=xor&mode=resource_constrained&input=10&lbg=1.0&seed={ALLOC_SEED}",
        },
        {
            "figure_id": "Fig4",
            "title": "Extension A: Repressilator Cyclic Ring Sustained Oscillation Assessment",
            "case_id": "C04",
            "run_id": "run_extA_repressilator_v1",
            "app_version": APP_VERSION,
            "data_sha256": lib["file_sha256"],
            "config_summary": f"T={HORIZON_REPRESSILATOR},transient=0.35,min_peaks=3,ratio>=0.95",
            "result_csv": "science/outputs/extA_repressilator.csv",
            "record_key": "condition_id=ideal",
            "png_path": str(f4_png.relative_to(ROOT)).replace("\\", "/"),
            "svg_path": str(f4_svg.relative_to(ROOT)).replace("\\", "/"),
            "scene_link": "?preset=repressilator&mode=ideal",
        },
        {
            "figure_id": "Fig5",
            "title": "Extension B: RegulonDB E. coli K-12 Natural FFL Topology & Subtypes",
            "case_id": "EXT_B",
            "run_id": "run_extB_regulondb_v1",
            "app_version": APP_VERSION,
            "data_sha256": rdb_sha,
            "config_summary": f"source={source_ver},edges={len(all_edges)},ffls={len(all_ffls)}",
            "result_csv": "science/outputs/extB_regulondb_ffls.csv",
            "record_key": "x_tf=CRP,y_tf=AraC",
            "png_path": str(f5_png.relative_to(ROOT)).replace("\\", "/"),
            "svg_path": str(f5_svg.relative_to(ROOT)).replace("\\", "/"),
            "scene_link": "?preset=regulondb_ffl&seed=CRP,AraC",
        },
    ]
    with (OUTPUT_DIR / "figure_index.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(fig_index_rows[0].keys()), lineterminator="\n")
        w.writeheader()
        w.writerows(fig_index_rows)

    # Record runs into SQLite experiment_runs
    _record_experiment_run(
        DEFAULT_DB_PATH, "run_exp1_deterministic_v1", "exp1_deterministic",
        {"l_bg": HOST_RC_REF.l_bg, "c_scale": HOST_RC_REF.c_scale, "low": LOW_THRESHOLD, "high": HIGH_THRESHOLD},
        ALLOC_SEED,
        {pid: {m: exp1_store[pid][m]["worst_ratio"] for m in ("ideal", "resource_constrained")} for pid in ("nor", "or", "xor")},
    )
    _record_experiment_run(
        DEFAULT_DB_PATH, "run_exp2_stochastic_or_v1", "exp2_stochastic",
        {"preset": "or", "repeats": 200, "omega": OMEGA_SSA, "l_bg": HOST_RC_REF.l_bg, "c_scale": HOST_RC_REF.c_scale},
        SSA_MASTER_SEED,
        {m: {k: {"valid": ssa_store["or"][m][k]["valid"], "FAIL": ssa_store["or"][m][k]["FAIL"]} for k in INPUT_KEYS_2} for m in ("ideal", "resource_constrained")},
    )
    _record_experiment_run(
        DEFAULT_DB_PATH, "run_exp3_grid_ablation_v1", "exp3_grid_ablation",
        {"preset": "xor", "budget": ALLOC_BUDGET, "l_bg_axis": L_BG_AXIS, "c_scale_axis": C_SCALE_AXIS},
        ALLOC_SEED,
        {s: exp3_store["xor"]["strategies"][s]["audit"]["counts"] for s in ("baseline_greedy", "ideal_sa", "resource_aware_sa")},
    )
    _record_experiment_run(
        DEFAULT_DB_PATH, "run_extA_repressilator_v1", "extA_repressilator",
        {"horizon": HORIZON_REPRESSILATOR, "parts": rep_part_ids},
        0,
        {c["id"]: c["oscillation"]["status"] for c in rep_conditions},
    )
    _record_experiment_run(
        DEFAULT_DB_PATH, "run_extB_regulondb_v1", "extB_regulondb_ffl",
        {"source_version": source_ver},
        0,
        {"total_edges": len(all_edges), "global_ffl_total": len(all_ffls), "class_counts": class_counts},
    )

    # =========================================================================
    # Export Downsampled Frontend Precomputed Snapshots (gzip < 45 KB each)
    # =========================================================================
    snapshot_sizes: List[dict] = []

    for preset in LOGIC_PRESETS:
        pid = preset["id"]
        det = exp1_store[pid]
        ssa_p = ssa_store[pid]
        grid_p = exp3_store[pid]

        # Build compact ode_series, ssa_trajectories, truth_matrix, unit_frames_64
        ode_series: Dict[str, dict] = {}
        ssa_trajectories: Dict[str, dict] = {}
        truth_matrix: Dict[str, List[dict]] = {}
        unit_frames_64: Dict[str, Dict[str, List[List[float]]]] = {}

        sample_times_61 = _round_list(ssa_p["ideal"]["00"]["sample_times"], 1)
        # 21 sparse frames for 64-unit viewport (every 3rd index of 61-pt SSA grid -> 0, 30, 60, ..., 600 min)
        frame_indices = list(range(0, 61, 3))
        unit_frame_times = [sample_times_61[i] for i in frame_indices]

        for mode_name in ("ideal", "resource_constrained"):
            ode_series[mode_name] = {
                "output": det[mode_name]["ode_output"],
                "nodes": det[mode_name]["ode_nodes"],
                "worst_ratio": det[mode_name]["worst_ratio"],
            }
            ssa_trajectories[mode_name] = {}
            unit_frames_64[mode_name] = {}
            rows_list: List[dict] = []

            for k in INPUT_KEYS_2:
                dr = det[mode_name]["rows"][k]
                sr = ssa_p[mode_name][k]
                reps_arr = np.asarray(sr["representative_trajectories"], dtype=np.float64)
                cells_arr = np.asarray(sr["cell_viewport_frames"], dtype=np.float64)
                env_src = cells_arr if cells_arr.size else reps_arr

                ssa_trajectories[mode_name][k] = {
                    "mean_curve": _round_list(np.mean(env_src, axis=0), 3),
                    "q05": _round_list(np.percentile(env_src, 5, axis=0), 3),
                    "q50": _round_list(np.percentile(env_src, 50, axis=0), 3),
                    "q95": _round_list(np.percentile(env_src, 95, axis=0), 3),
                    "trajectories": [_round_list(tr, 3) for tr in sr["representative_trajectories"]],
                    "histogram": _histogram_summary(sr.get("valid_steady_means", sr["steady_means"]), n_bins=14),
                }
                # 64 units x 21 frames rounded to 2 decimals for compact gzip (< 45 KB)
                unit_frames_64[mode_name][k] = [
                    [round(float(cell[fi]), 2) for fi in frame_indices]
                    for cell in sr["cell_viewport_frames"][:64]
                ]

                w_ci = sr["wilson95"]
                rows_list.append(
                    {
                        "input_key": k,
                        "expected": dr["expected"],
                        "ode_steady": dr["ode_steady"],
                        "status": dr["status"],
                        "reason": dr["reason"],
                        "drift": dr["drift"],
                        "t50": dr["t50"],
                        "t50_reason": dr["t50_reason"],
                        "outside_fraction": dr["outside_fraction"],
                        "ssa_planned": sr["planned"],
                        "ssa_valid": sr["valid"],
                        "ssa_pass": sr["PASS"],
                        "ssa_fail": sr["FAIL"],
                        "ssa_non_steady": sr["NON_STEADY"],
                        "ssa_error": sr["ERROR"],
                        "ssa_gray_zone": sr["gray_zone"],
                        "ssa_wrong_side": sr["wrong_side"],
                        "ssa_failure_rate": round(sr["failure_rate"], 5) if sr["failure_rate"] is not None else None,
                        "wilson95": [round(w_ci[0], 5), round(w_ci[1], 5)] if w_ci else None,
                        "ssa_mean_steady": round(float(np.mean(sr["steady_means"])), 4) if sr["steady_means"] else None,
                        "ssa_mean_outside_fraction": round(sr["mean_outside_fraction"], 4) if sr["mean_outside_fraction"] is not None else None,
                    }
                )
            truth_matrix[mode_name] = rows_list

        # Compact grid_2d representation (cells as tuples [l_idx, c_idx, status_code, fail_inputs, ratio])
        grid_strategies_compact = {}
        for sname, sdata in grid_p["strategies"].items():
            grid_strategies_compact[sname] = {
                "assignment": sdata["assignment"],
                "budget_record": sdata["budget_record"],
                "counts": sdata["audit"]["counts"],
                "valid": sdata["audit"]["valid"],
                "planned": sdata["audit"]["planned"],
                "pass_fraction_valid": round(sdata["audit"]["pass_fraction_valid"], 4)
                if sdata["audit"]["pass_fraction_valid"] is not None else None,
                "cells": [
                    [c["l_bg_idx"], c["c_scale_idx"], c["status"], c["fail_inputs"], c["ratio"]]
                    for c in sdata["cells"]
                ],
            }

        snapshot_payload = {
            "schema_version": "cytoeda.precomputed/1",
            "preset_id": pid,
            "case_code": preset["code"],
            "name": preset["name"],
            "expr": preset["expr"],
            "target": preset["target"],
            "kind": "combinational_dag",
            "data_origin": "simulation_output",
            "meta": {
                "app_version": APP_VERSION,
                "ucf_id": lib["id"],
                "ucf_version": lib["ucf_version"],
                "ucf_sha256": lib["file_sha256"],
                "is_offline_seed": bool(lib["is_offline_seed"]),
                "horizon": HORIZON_LOGIC,
                "steady_window": [round(0.8 * HORIZON_LOGIC, 1), HORIZON_LOGIC],
                "thresholds": {"low": LOW_THRESHOLD, "high": HIGH_THRESHOLD},
                "omega": OMEGA_SSA,
                "ssa_master_seed": SSA_MASTER_SEED,
                "host_rc": HOST_RC_REF.__dict__,
            },
            "graph": det["graph"],
            "circuit_metrics": {"gates": det["gates"], "depth": det["depth"], "equivalent": det["equivalent"]},
            "assignment": det["assignment"],
            "times": det["times"],
            "node_times": _round_list(times_ode[::2], 1),
            "ssa_times": sample_times_61,
            "unit_frame_times": unit_frame_times,
            "ode_series": ode_series,
            "ssa_trajectories": ssa_trajectories,
            "truth_matrix": truth_matrix,
            "cross_mode_compare": cross_mode_cmp[pid],
            "grid_2d": {
                "l_bg_axis": L_BG_AXIS,
                "c_scale_axis": C_SCALE_AXIS,
                "budget_audit": grid_p["budget_audit"],
                "cell_fields": ["l_bg_idx", "c_scale_idx", "status", "fail_inputs", "ratio"],
                "strategies": grid_strategies_compact,
            },
            "unit_frames_64": unit_frames_64,
        }
        snapshot_sizes.append(_write_precomputed_json(pid, snapshot_payload))

    # Repressilator precomputed snapshot (121 downsampled points over [0, 1800] min)
    rep_idx_121 = np.linspace(0, len(times_rep) - 1, 121, dtype=int)
    rep_snapshot = {
        "schema_version": "cytoeda.precomputed/1",
        "preset_id": "repressilator",
        "case_code": "C04",
        "name": "Cyclic 3-Repressor Repressilator",
        "kind": "oscillator_ring",
        "data_origin": "simulation_output",
        "meta": {
            "app_version": APP_VERSION,
            "ucf_id": lib["id"],
            "ucf_version": lib["ucf_version"],
            "ucf_sha256": lib["file_sha256"],
            "is_offline_seed": bool(lib["is_offline_seed"]),
            "horizon": HORIZON_REPRESSILATOR,
            "transient_discard_fraction": 0.35,
            "criterion": {"min_peaks": 3, "min_amplitude_ratio": 0.95},
        },
        "assignment": rep_part_ids,
        "edges": [["R3", "R1"], ["R1", "R2"], ["R2", "R3"]],
        "times": _round_list(times_rep[rep_idx_121], 1),
        "ode_series": {
            c["id"]: {
                "label": c["label"],
                "host": c["host"],
                "nodes": {rid: _round_list(c["trajectories"][rid][rep_idx_121], 4) for rid in ("R1", "R2", "R3")},
                "oscillation": c["oscillation"],
            }
            for c in rep_conditions
        },
    }
    snapshot_sizes.append(_write_precomputed_json("repressilator", rep_snapshot))

    # RegulonDB FFL precomputed snapshot
    reg_snapshot = {
        "schema_version": "cytoeda.precomputed/1",
        "preset_id": "regulondb_ffl",
        "case_code": "EXT_B",
        "name": "RegulonDB E. coli K-12 Natural FFL Subnetwork",
        "kind": "natural_network",
        "data_origin": "curated_record",
        "meta": {
            "app_version": APP_VERSION,
            "source_version": source_ver,
            "file_sha256": rdb_sha,
            "is_offline_seed": bool(etl_manifest["regulondb"]["is_offline_seed"]),
            "total_edges_in_db": len(all_edges),
        },
        "global_summary": {
            "ffl_total": len(all_ffls),
            "class_counts": class_counts,
            "subtype_counts": subtype_counts,
            "autoregulation_count": len(all_fb["autoregulation"]),
            "two_node_cycle_count": len(all_fb["two_node_cycles"]),
        },
        "featured_ffls": {
            "crp_arac": ara_ffls[:12],
            "fnr_arca": fnr_ffls[:12],
        },
        "subnetwork": {
            "seeds": sub_arac["seeds"],
            "hops": sub_arac["hops"],
            "nodes": sub_arac["nodes"],
            "edges": [
                {
                    "tf_name": e["tf_name"],
                    "target_gene": e["target_gene"],
                    "effect": e["effect"],
                    "evidence_level": e["evidence_level"],
                }
                for e in sub_arac["edges"]
            ],
        },
    }
    snapshot_sizes.append(_write_precomputed_json("regulondb_ffl", reg_snapshot))

    # Manifest index.json
    index_payload = {
        "schema_version": "cytoeda.precomputed/1",
        "app_version": APP_VERSION,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "ucf_version": lib["ucf_version"],
        "ucf_sha256": lib["file_sha256"],
        "regulondb_version": source_ver,
        "regulondb_sha256": rdb_sha,
        "is_offline_seed": bool(lib["is_offline_seed"]),
        "default_preset": "or",
        "presets": snapshot_sizes,
    }
    index_info = _write_precomputed_json("index", index_payload)
    snapshot_sizes.append(index_info)

    return {
        "figures": [
            {"id": r["figure_id"], "png": r["png_path"], "svg": r["svg_path"]}
            for r in fig_index_rows
        ],
        "snapshots": snapshot_sizes,
        "exp1_xor_rc_statuses": {k: exp1_store["xor"]["resource_constrained"]["rows"][k]["status"] for k in INPUT_KEYS_2},
        "exp2_or_summary": {
            m: {k: {"valid": ssa_store["or"][m][k]["valid"], "FAIL": ssa_store["or"][m][k]["FAIL"], "NS": ssa_store["or"][m][k]["NON_STEADY"]} for k in INPUT_KEYS_2}
            for m in ("ideal", "resource_constrained")
        },
        "exp3_xor_grid_pass": {
            s: exp3_store["xor"]["strategies"][s]["audit"]["counts"].get("PASS", 0)
            for s in ("baseline_greedy", "ideal_sa", "resource_aware_sa")
        },
        "extA_repressilator": {c["id"]: c["oscillation"]["status"] for c in rep_conditions},
        "extB_regulondb": {"edges": len(all_edges), "ffls": len(all_ffls), "classes": class_counts},
    }


if __name__ == "__main__":
    summary = run_all()
    print(json.dumps(summary, indent=2, ensure_ascii=False))
