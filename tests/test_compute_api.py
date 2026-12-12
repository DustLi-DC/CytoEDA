"""Integration tests for real-time /api/v1/simulate and /api/v1/allocate endpoints."""
from __future__ import annotations

from fastapi.testclient import TestClient
import pytest

from backend import main
from backend.api import compute
from backend.core.scanner import BudgetRecord, audit_budget
from backend.core.synthesizer import synthesize


def test_allocate_custom_three_input_expression_and_budget_audit():
    with TestClient(main.app) as client:
        r_greedy = client.post(
            "/api/v1/allocate",
            json={"expression": "(A & B) | C", "strategy": "baseline_greedy", "budget": 25, "seed": 42},
        )
        assert r_greedy.status_code == 200, r_greedy.text
        dg = r_greedy.json()
        assert dg["status"] == "OK"
        assert dg["target"] == "01010111"
        assert dg["circuit_metrics"] == {"gates": 3, "depth": 2, "equivalent": True}
        assert set(dg["assignment"].keys()) == {"G1", "G2", "G3"}
        assert len({dg["assigned_parts"][gid]["group"] for gid in dg["assignment"]}) == 3

        r_ideal = client.post(
            "/api/v1/allocate",
            json={"expression": "(A & B) | C", "strategy": "ideal_sa", "budget": 25, "seed": 42},
        )
        r_rc = client.post(
            "/api/v1/allocate",
            json={
                "expression": "(A & B) | C",
                "strategy": "resource_aware_sa",
                "budget": 25,
                "seed": 42,
                "l_bg": 1.0,
                "c_scale": 2.0,
            },
        )
        assert r_ideal.status_code == 200 and r_rc.status_code == 200
        di, dr = r_ideal.json(), r_rc.json()
        assert di["status"] == "OK" and dr["status"] == "OK"
        assert dr["score"] is not None
        assert dr["on_off_ratio"] is not None and dr["on_off_ratio"] > 1.0
        assert dr["meta"]["ucf_id"].startswith("cello_")
        assert dr["meta"]["is_offline_seed"] is False

        rec_i = BudgetRecord(**di["budget_record"])
        rec_r = BudgetRecord(**dr["budget_record"])
        assert audit_budget(rec_i, rec_r) == "MATCH"


def test_simulate_custom_three_input_expression_matches_precomputed_schema():
    with TestClient(main.app) as client:
        alloc = client.post(
            "/api/v1/allocate",
            json={"expression": "(A & B) | C", "strategy": "resource_aware_sa", "budget": 20, "seed": 42},
        ).json()
        assert alloc["status"] == "OK"

        resp = client.post(
            "/api/v1/simulate",
            json={
                "expression": "(A & B) | C",
                "assignment": alloc["assignment"],
                "mode": "resource_constrained",
                "l_bg": 1.0,
                "c_scale": 2.0,
                "omega": 40.0,
                "repeats": 20,
                "master_seed": 2026,
                "t_end": 600.0,
            },
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()

        # Verify exact PRECOMPUTED_SCHEMA.md top-level keys
        for key in (
            "schema_version",
            "preset_id",
            "target",
            "meta",
            "graph",
            "circuit_metrics",
            "assignment",
            "times",
            "node_times",
            "ssa_times",
            "unit_frame_times",
            "ode_series",
            "ssa_trajectories",
            "truth_matrix",
            "unit_frames_64",
        ):
            assert key in data, f"Missing key: {key}"

        assert data["schema_version"] == "cytoeda.precomputed/1"
        assert data["target"] == "01010111"
        assert data["circuit_metrics"] == {"gates": 3, "depth": 2, "equivalent": True}
        assert data["assignment"] == alloc["assignment"]
        assert len(data["times"]) == 121 and data["times"][0] == 0.0 and data["times"][-1] == 600.0
        assert len(data["ssa_times"]) == 61
        assert len(data["unit_frame_times"]) == 21

        # 8 input combinations for 3-variable circuit (A & B) | C
        rc_ode = data["ode_series"]["resource_constrained"]
        assert len(rc_ode["output"]) == 8
        assert len(rc_ode["output"]["111"]) == 121
        assert rc_ode["worst_ratio"]["ratio"] is not None
        assert "ideal" in data["ode_series"]

        rc_ssa = data["ssa_trajectories"]["resource_constrained"]["111"]
        assert len(rc_ssa["mean_curve"]) == 61
        assert len(rc_ssa["trajectories"]) == 15
        assert len(rc_ssa["histogram"]["counts"]) == 14

        rc_matrix = data["truth_matrix"]["resource_constrained"]
        assert len(rc_matrix) == 8
        assert "".join(str(r["expected"]) for r in rc_matrix) == "01010111"
        for row in rc_matrix:
            assert row["ssa_planned"] == 20
            assert row["ssa_valid"] + row["ssa_non_steady"] + row["ssa_error"] == 20
            assert row["ssa_pass"] + row["ssa_fail"] == row["ssa_valid"]

        frames = data["unit_frames_64"]["resource_constrained"]["111"]
        assert len(frames) == 20 and len(frames[0]) == 21


def test_simulate_with_custom_graph_auto_assignment_and_64_frames():
    graph = synthesize("0111", 2)
    with TestClient(main.app) as client:
        resp = client.post(
            "/api/v1/simulate",
            json={
                "graph": graph,
                "mode": "ideal",
                "omega": 30.0,
                "repeats": 64,
                "master_seed": 7,
                "t_end": 500.0,
            },
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data["target"] == "0111"
        assert len(data["assignment"]) == 2
        assert len(data["unit_frames_64"]["ideal"]["10"]) == 64
        assert len(data["unit_frames_64"]["ideal"]["10"][0]) == 21


@pytest.mark.parametrize(
    "endpoint,payload",
    [
        ("/api/v1/simulate", {"expression": "(A & B) | C", "omega": 9.5}),
        ("/api/v1/simulate", {"expression": "(A & B) | C", "omega": 500.1}),
        ("/api/v1/simulate", {"expression": "(A & B) | C", "t_end": 2001.0}),
        ("/api/v1/simulate", {"expression": "(A & B) | C", "t_end": 0.0}),
        ("/api/v1/simulate", {"expression": "(A & B) | C", "repeats": 201}),
        ("/api/v1/simulate", {"expression": "(A & B) | C", "repeats": 0}),
        ("/api/v1/simulate", {"expression": "(A & B) | C", "low": 1.2, "high": 1.0}),
        ("/api/v1/allocate", {"expression": "(A & B) | C", "budget": 101}),
        ("/api/v1/allocate", {"expression": "(A & B) | C", "budget": 0}),
        ("/api/v1/simulate", {"expression": "(A & B) | C", "assignment": {"G1": "NON_EXISTENT_GATE"}}),
        ("/api/v1/simulate", {"expression": "(A & B) | C", "assignment": {"G1": "P1_PhlF", "G2": "P2_PhlF"}}),
    ],
)
def test_compute_parameter_bounds_and_validation_rejections(endpoint: str, payload: dict):
    with TestClient(main.app) as client:
        resp = client.post(endpoint, json=payload)
        assert resp.status_code == 422, f"Expected 422 for {payload}, got {resp.status_code}: {resp.text}"


def test_graph_node_limit_cycle_rejection_and_queue_limit():
    # 31 nodes (> 30 node cap) must be rejected with 422
    too_many_nodes = [
        {"id": "A", "type": "IN", "pins": []},
        {"id": "B", "type": "IN", "pins": []},
    ] + [
        {"id": f"G{i}", "type": "NOT", "pins": ["A" if i == 1 else f"G{i-1}"]}
        for i in range(1, 29)
    ] + [{"id": "Y", "type": "OUT", "pins": ["G28"]}]
    assert len(too_many_nodes) == 31

    cyclic_graph = {
        "schema": "cytoeda.logic/1",
        "n": 2,
        "nodes": [
            {"id": "A", "type": "IN", "pins": []},
            {"id": "B", "type": "IN", "pins": []},
            {"id": "G1", "type": "NOR", "pins": ["A", "G2"]},
            {"id": "G2", "type": "NOR", "pins": ["B", "G1"]},
            {"id": "Y", "type": "OUT", "pins": ["G2"]},
        ],
    }

    with TestClient(main.app) as client:
        r_limit = client.post(
            "/api/v1/simulate",
            json={"graph": {"schema": "cytoeda.logic/1", "n": 2, "nodes": too_many_nodes}},
        )
        assert r_limit.status_code == 422

        r_cyc = client.post("/api/v1/simulate", json={"graph": cyclic_graph, "repeats": 10})
        assert r_cyc.status_code == 422
        assert "CYCLIC_GRAPH" in r_cyc.text

        # Queue saturation guard (429 QUEUE_FULL)
        main.app.state.compute_pending = compute.COMPUTE_MAX_PENDING
        try:
            r_full = client.post("/api/v1/allocate", json={"expression": "A | B", "budget": 5})
            assert r_full.status_code == 429
            assert r_full.headers.get("Retry-After") == "2"
        finally:
            main.app.state.compute_pending = 0


def test_parts_catalog_overrides_sweep_diagnose_repressilator_and_regulon():
    with TestClient(main.app) as client:
        # 1. GET /api/v1/parts
        r_parts = client.get("/api/v1/parts")
        assert r_parts.status_code == 200
        cat = r_parts.json()
        assert len(cat["parts"]) >= 12
        assert len(cat["host_media_presets"]) == 4
        assert len(cat["sensor_presets"]) >= 4
        assert any(len(p["toxicity_curve"]) >= 6 for p in cat["parts"])

        # 2. Simulate with custom node_overrides + custom input_high_rpu
        r_sim = client.post(
            "/api/v1/simulate",
            json={
                "expression": "A | B",
                "mode": "resource_constrained",
                "l_bg": 1.0,
                "c_scale": 2.5,
                "input_low_rpu": 0.002,
                "input_high_rpu": 4.4,
                "node_overrides": {"G2": {"ymax": 4.5, "k_val": 0.12}},
                "repeats": 20,
                "omega": 40.0,
                "t_end": 500.0,
            },
        )
        assert r_sim.status_code == 200, r_sim.text
        sim = r_sim.json()
        assert sim["meta"]["input_rpu"]["high"] == 4.4
        assert sim["meta"]["node_overrides"]["G2"]["ymax"] == 4.5

        # 3. Real-time 2D sweep on custom 3-variable circuit
        r_sw = client.post(
            "/api/v1/sweep",
            json={
                "expression": "(A & B) | C",
                "x_axis": "l_bg",
                "x_min": 0.0,
                "x_max": 3.0,
                "y_axis": "c_scale",
                "y_min": 0.0,
                "y_max": 6.0,
                "resolution": 5,
            },
        )
        assert r_sw.status_code == 200, r_sw.text
        sw = r_sw.json()
        assert len(sw["l_bg_axis"]) == 5 and len(sw["c_scale_axis"]) == 5
        assert len(sw["strategies"]["custom_sweep"]["cells"]) == 25

        # 4. Real-time bottleneck diagnosis + cytotoxicity + SBOL constructs
        r_diag = client.post(
            "/api/v1/diagnose",
            json={"expression": "A ^ B", "mode": "resource_constrained", "l_bg": 1.0, "c_scale": 2.5},
        )
        assert r_diag.status_code == 200, r_diag.text
        dg = r_diag.json()
        assert len(dg["gate_reports"]) == 5
        assert len(dg["sensitivities"]) >= 5
        assert len(dg["constructs"]) == 5
        assert 0.0 < dg["min_circuit_viability"] <= 1.0

        # 5. Live Repressilator with custom 3 parts
        r_rep = client.post(
            "/api/v1/repressilator",
            json={"parts": ["P1_PhlF", "S2_SrpR", "B1_BM3R1"], "mode": "ideal", "horizon": 1800.0},
        )
        assert r_rep.status_code == 200, r_rep.text
        rep = r_rep.json()
        assert rep["oscillation"]["status"] == "SUSTAINED_OSCILLATION"
        assert len(rep["nodes"]["R1"]) == len(rep["times"])

        # 6. Live RegulonDB subnetwork extractor
        r_reg = client.get("/api/v1/regulon/subnetwork", params={"seed": "CRP,AraC", "hops": 1, "limit": 50})
        assert r_reg.status_code == 200, r_reg.text
        reg = r_reg.json()
        assert reg["total_edges"] > 100 and reg["ffl_total"] > 10
