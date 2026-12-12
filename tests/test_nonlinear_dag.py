"""Unit and integration tests for nonlinear DAG ODE/SSA, allocator, ETL, Repressilator, and RegulonDB."""
from __future__ import annotations

from contextlib import closing
import json
from pathlib import Path
import sqlite3
import numpy as np
import pytest

from backend.core.evaluator import assess, compare, worst_ratio
from backend.core.nonlinear_dag_ode import HostConfig, NodeParam, graph_to_dag, solve_nonlinear_dag
from backend.core.nonlinear_dag_ssa import sample_nonlinear_dag
from backend.core.param_allocator import allocate_parameters
from backend.core.regulon_analyzer import (
    detect_feedback_loops,
    detect_ffls,
    extract_subnetwork,
    search_regulondb,
)
from backend.core.repressilator import (
    assess_oscillation,
    build_repressilator_ring,
    solve_repressilator,
)
from backend.core.scanner import audit_budget, audit_grid, grid_points
from backend.core.synthesizer import synthesize, verify_generated
from backend.etl.fetch_and_build_db import build_database, load_ucf_parts_from_db

ROOT = Path(__file__).resolve().parents[1]
SEED_PARTS_PATH = ROOT / "backend" / "data" / "seed_parts.json"
LIVE_DB_PATH = ROOT / "backend" / "data" / "cytoeda.db"

INPUT_CONFIGS_2 = {
    "00": {"A": 0.004, "B": 0.004},
    "01": {"A": 0.004, "B": 2.5},
    "10": {"A": 2.5, "B": 0.004},
    "11": {"A": 2.5, "B": 2.5},
}


def _load_seed_parts() -> list[dict]:
    return json.loads(SEED_PARTS_PATH.read_text(encoding="utf-8"))["parts"]


def _or_dag_nodes() -> tuple[list[NodeParam], list[tuple[str, str]], str, dict[str, int]]:
    graph = synthesize("0111", 2)
    assert verify_generated(graph)["equivalent"]
    gate_ids, edges, out_id = graph_to_dag(graph)
    assert len(gate_ids) == 2
    parts = _load_seed_parts()
    chosen = [parts[0], parts[1]]  # PhlF and SrpR (distinct groups)
    nodes = [
        NodeParam(
            node_id=gate_ids[i],
            ymax=chosen[i]["ymax"],
            ymin=chosen[i]["ymin"],
            k_val=chosen[i]["k_val"],
            n_hill=chosen[i]["n_hill"],
            c_weight=chosen[i]["c_weight"],
            gamma=chosen[i]["gamma"],
        )
        for i in range(2)
    ]
    tt = {"00": 0, "01": 1, "10": 1, "11": 1}
    return nodes, edges, out_id, tt


@pytest.mark.parametrize("mode", ["ideal", "resource_constrained"])
def test_nonlinear_dag_ode_and_evaluator_end_to_end(mode: str):
    nodes, edges, out_id, tt = _or_dag_nodes()
    host = HostConfig(mode=mode, l_bg=0.5, c_scale=1.0)
    times = np.linspace(0.0, 600.0, 121)

    assessments = []
    for key, exp in tt.items():
        sol = solve_nonlinear_dag(nodes, edges, out_id, INPUT_CONFIGS_2[key], host, times)
        assert sol.status == "OK"
        assert sol.times is not None and sol.trajectories is not None
        y = sol.trajectories[out_id]
        assert np.all(np.isfinite(y)) and np.all(y >= 0.0)
        res = assess(
            sol.times, y, expected=exp, low=0.15, high=1.00,
            eps_ss=0.05, eps=0.05, interpolation="linear",
        )
        assessments.append(res)
        assert res.status in ("PASS", "FAIL", "NON_STEADY")

    wr = worst_ratio(assessments)
    assert wr["reason"] is None
    assert wr["ratio"] is not None and wr["ratio"] > 10.0


def test_nonlinear_dag_ssa_accounting_and_reproducibility():
    nodes, edges, out_id, _ = _or_dag_nodes()
    host = HostConfig(mode="resource_constrained", l_bg=0.5, c_scale=1.0)
    res_a = sample_nonlinear_dag(
        nodes, edges, out_id, INPUT_CONFIGS_2["10"], host,
        expected=1, horizon=600.0, omega=60.0, repeats=20, master_seed=42,
        keep_trajectories=15, keep_cell_frames=20,
    )
    res_b = sample_nonlinear_dag(
        nodes, edges, out_id, INPUT_CONFIGS_2["10"], host,
        expected=1, horizon=600.0, omega=60.0, repeats=20, master_seed=42,
        keep_trajectories=15, keep_cell_frames=20,
    )
    assert res_a["planned"] == 20
    assert res_a["started"] == 20 and res_a["not_started"] == 0
    assert res_a["PASS"] + res_a["FAIL"] == res_a["valid"]
    assert res_a["valid"] + res_a["NON_STEADY"] + res_a["ERROR"] + res_a["CANCELLED"] == res_a["planned"]
    assert len(res_a["representative_trajectories"]) <= 15
    assert len(res_a["cell_viewport_frames"]) <= 20
    assert res_a["steady_means"] == res_b["steady_means"]
    assert res_a["meta"]["generator"] == "PCG64"
    assert len(res_a["meta"]["spawn_keys"]) == 20

    # Cross-mode statistical comparison helper
    res_id = sample_nonlinear_dag(
        nodes, edges, out_id, INPUT_CONFIGS_2["10"], HostConfig(mode="ideal"),
        expected=1, horizon=600.0, omega=60.0, repeats=20, master_seed=43,
    )
    cmp = compare(res_id["FAIL"], res_id["valid"], res_a["FAIL"], res_a["valid"], independent=True)
    assert cmp["fisher_p"] is not None and 0.0 <= cmp["fisher_p"] <= 1.0


def test_allocator_unassignable_and_budget_audit_match():
    graph = synthesize("0110", 2)  # XOR has 5 gates
    gate_ids, edges, out_id = graph_to_dag(graph)
    assert len(gate_ids) == 5
    tt = {"00": 0, "01": 1, "10": 1, "11": 0}
    parts = _load_seed_parts()

    # Fewer groups than nodes -> UNASSIGNABLE
    tiny_catalog = [p for p in parts if p["group"] in ("PhlF", "SrpR")]
    res_un = allocate_parameters(
        gate_ids, edges, out_id, tiny_catalog, INPUT_CONFIGS_2, tt,
        strategy="resource_aware_sa", budget=20, seed=42,
    )
    assert res_un["status"] == "UNASSIGNABLE"
    assert res_un["budget_record"].status == "UNASSIGNABLE"
    assert res_un["budget_record"].evaluations == 0

    # Fair ablation budget audit: ideal_sa vs resource_aware_sa
    res_greedy = allocate_parameters(
        gate_ids, edges, out_id, parts, INPUT_CONFIGS_2, tt,
        strategy="baseline_greedy", budget=20, seed=42,
    )
    res_ideal = allocate_parameters(
        gate_ids, edges, out_id, parts, INPUT_CONFIGS_2, tt,
        strategy="ideal_sa", budget=20, seed=42,
    )
    res_rc = allocate_parameters(
        gate_ids, edges, out_id, parts, INPUT_CONFIGS_2, tt,
        strategy="resource_aware_sa", budget=20, seed=42,
        host_rc=HostConfig(mode="resource_constrained", l_bg=1.0, c_scale=2.0),
    )
    assert res_greedy["status"] == "OK"
    assert res_ideal["status"] == "OK" and res_rc["status"] == "OK"
    assert audit_budget(res_ideal["budget_record"], res_rc["budget_record"]) == "MATCH"

    # Mutually exclusive repressor groups
    for res in (res_greedy, res_ideal, res_rc):
        groups_used = [res["assigned_parts"][nid]["group"] for nid in gate_ids]
        assert len(set(groups_used)) == len(gate_ids)

    # Verify scanner.audit_grid integration on small 2x2 parameter grid
    xs, ys = [0.0, 1.0], [0.0, 1.0]
    recs = [(x, y, "PASS") for x, y in grid_points(xs, ys)]
    audited = audit_grid(xs, ys, recs)
    assert audited["planned"] == 4 and audited["valid"] == 4 and audited["pass_fraction_valid"] == 1.0


def test_etl_offline_fallback_and_live_db_schema(tmp_path: Path):
    offline_db = tmp_path / "offline_cytoeda.db"
    summary = build_database(db_path=offline_db, raw_dir=tmp_path / "raw", offline=True)
    assert summary["cello_ucf"]["is_offline_seed"] == 1
    assert summary["regulondb"]["is_offline_seed"] == 1

    with closing(sqlite3.connect(offline_db)) as conn:
        tables = {
            r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }
        for expected_tbl in (
            "ucf_libraries",
            "genetic_gates",
            "gate_toxicity",
            "regulondb_edges",
            "regulondb_fts",
            "experiment_runs",
        ):
            assert expected_tbl in tables
        assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert conn.execute("PRAGMA foreign_key_check").fetchall() == []

    # Verify FTS5 & FFL detection on the offline seed DB
    hits = search_regulondb(offline_db, "AraC")
    assert len(hits) >= 1
    sub = extract_subnetwork(offline_db, ["CRP", "AraC"], hops=1)
    ffls = detect_ffls(sub["edges"])
    assert any(m["motif_class"] == "C-FFL" and m["x_key"] == "crp" and m["y_key"] == "arac" for m in ffls)
    fb = detect_feedback_loops(sub["edges"])
    assert len(fb["autoregulation"]) >= 1

    # Also verify live cytoeda.db has biological tables populated
    if LIVE_DB_PATH.exists():
        lib, parts = load_ucf_parts_from_db(LIVE_DB_PATH)
        assert len(parts) >= 10 and len(lib["file_sha256"]) == 64


def test_repressilator_sustained_and_steady_classification():
    parts = _load_seed_parts()
    ring_parts = [parts[0], parts[1], parts[2]]  # PhlF, SrpR, BetI (n >= 3.5)
    nodes, edges = build_repressilator_ring(ring_parts)
    times = np.linspace(0.0, 1800.0, 1801)
    sol = solve_repressilator(nodes, edges, HostConfig(mode="ideal"), times, use_two_stage=True)
    assert sol["status"] == "OK"
    osc = assess_oscillation(sol["times"], sol["trajectories"]["R1"])
    assert osc.status == "SUSTAINED_OSCILLATION"
    assert osc.peak_count >= 3
    assert osc.min_amplitude_ratio is not None and osc.min_amplitude_ratio >= 0.95
    assert osc.mean_period is not None and osc.mean_period > 0.0

    # Flat trajectory must be classified as STEADY_LOCKED
    flat = assess_oscillation(times, np.ones_like(times))
    assert flat.status == "STEADY_LOCKED"


def test_precomputed_snapshots_schema_and_gzip_budget():
    import gzip

    pre_dir = ROOT / "backend" / "data" / "precomputed"
    required_files = [
        "index.json",
        "nor.json",
        "or.json",
        "xor.json",
        "repressilator.json",
        "regulondb_ffl.json",
    ]
    for fname in required_files:
        fpath = pre_dir / fname
        assert fpath.exists(), f"Missing precomputed snapshot {fname}"
        raw = fpath.read_bytes()
        gz = gzip.compress(raw, compresslevel=9)
        assert len(gz) < 45 * 1024, f"{fname} gzip size {len(gz)} >= 45 KB"

    for pid in ("nor", "or", "xor"):
        data = json.loads((pre_dir / f"{pid}.json").read_text(encoding="utf-8"))
        for key in ("times", "ode_series", "ssa_trajectories", "truth_matrix", "grid_2d", "unit_frames_64"):
            assert key in data, f"{pid}.json missing key {key}"
        assert len(data["times"]) == 121
        assert len(data["grid_2d"]["l_bg_axis"]) == 11
        assert len(data["grid_2d"]["c_scale_axis"]) == 11
        assert data["grid_2d"]["budget_audit"] == "MATCH"
        assert len(data["truth_matrix"]["ideal"]) == 4
        assert len(data["unit_frames_64"]["ideal"]["00"]) == 64

