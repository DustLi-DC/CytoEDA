"""Real-time nonlinear DAG simulation and parameter allocation API routes.

Endpoints:
  - POST /api/v1/simulate : Real-time ODE + Gillespie SSA + evaluator assessment
                            returning the exact `PRECOMPUTED_SCHEMA.md` JSON shape.
  - POST /api/v1/allocate : Real-time orthogonal Cello UCF gate assignment via
                            baseline_greedy / ideal_sa / resource_aware_sa.

Concurrency & 2C2G safety:
  - Strict Pydantic bounds: omega in [10, 500], t_end <= 2000, repeats <= 200,
    graph nodes <= 30, allocate budget <= 100.
  - Executed inside the server's ProcessPoolExecutor(max_workers=2) gated by
    asyncio.Semaphore(2) with bounded queue admission and timeout protection.
"""
from __future__ import annotations

import asyncio
from collections import deque
from contextlib import closing
import json
import math
from pathlib import Path
import sqlite3
from typing import Any, Dict, List, Literal, Optional, Tuple

from fastapi import APIRouter, HTTPException, Query, Request
import numpy as np
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from backend.core.evaluator import assess, worst_ratio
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
from backend.core.scanner import audit_grid
from backend.core.sensitivity import diagnose_circuit
from backend.core.synthesizer import assignments, synthesize, truth_table, verify_generated
from backend.etl.fetch_and_build_db import DEFAULT_DB_PATH, SEED_PARTS_PATH, load_ucf_parts_from_db


ROOT = Path(__file__).resolve().parents[2]
APP_VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]

COMPUTE_MAX_PENDING = 6  # 2 active slots + up to 4 waiting requests
COMPUTE_TIMEOUT_S = 60.0
INPUT_LOW_RPU = 0.004
INPUT_HIGH_RPU = 2.5

router = APIRouter(prefix="/api/v1", tags=["compute"])


# ---------------------------------------------------------------------------
# Pydantic request models with strict 2C2G bounds
# ---------------------------------------------------------------------------


class LogicNodeModel(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str = Field(..., min_length=1, max_length=32)
    type: Literal["IN", "NOT", "NOR", "OUT"]
    pins: List[str] = Field(default_factory=list, max_length=4)
    x: Optional[float] = None
    y: Optional[float] = None


class LogicGraphModel(BaseModel):
    model_config = ConfigDict(extra="allow")

    schema_: str = Field(default="cytoeda.logic/1", alias="schema")
    n: int = Field(..., ge=2, le=3)
    nodes: List[LogicNodeModel] = Field(..., min_length=3, max_length=30)
    target: Optional[str] = None


def _check_finite(val: float) -> float:
    if not math.isfinite(val):
        raise ValueError("value must be finite")
    return val


class NodeOverrideModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ymax: Optional[float] = Field(default=None, gt=0.01, le=50.0)
    ymin: Optional[float] = Field(default=None, ge=0.0, le=10.0)
    k_val: Optional[float] = Field(default=None, gt=0.0005, le=20.0)
    n_hill: Optional[float] = Field(default=None, ge=0.5, le=8.0)
    c_weight: Optional[float] = Field(default=None, ge=0.0, le=30.0)
    gamma: Optional[float] = Field(default=None, gt=0.0005, le=0.5)

    @field_validator("ymax", "ymin", "k_val", "n_hill", "c_weight", "gamma")
    @classmethod
    def _finite_opt(cls, v: Optional[float]) -> Optional[float]:
        return _check_finite(v) if v is not None else None


class SimulateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    graph: Optional[LogicGraphModel] = None
    expression: Optional[str] = Field(default=None, min_length=1, max_length=256)
    target: Optional[str] = Field(default=None, min_length=4, max_length=8)
    inputs: Optional[Literal[2, 3]] = None
    preset_id: str = Field(default="custom", min_length=1, max_length=64)
    name: Optional[str] = Field(default=None, max_length=128)
    assignment: Optional[Dict[str, str]] = None
    node_overrides: Optional[Dict[str, NodeOverrideModel]] = None
    auto_strategy: Literal["baseline_greedy", "ideal_sa", "resource_aware_sa"] = "baseline_greedy"

    mode: Literal["ideal", "resource_constrained"] = "resource_constrained"
    l_bg: float = Field(default=1.0, ge=0.0, le=20.0)
    c_scale: float = Field(default=2.5, ge=0.0, le=20.0)
    mu_max: float = Field(default=0.023, gt=0.0, le=0.2)
    beta: float = Field(default=0.45, ge=0.0, le=5.0)
    input_low_rpu: float = Field(default=INPUT_LOW_RPU, ge=0.0001, le=2.0)
    input_high_rpu: float = Field(default=INPUT_HIGH_RPU, gt=0.01, le=50.0)

    omega: float = Field(default=40.0, ge=10.0, le=500.0)
    repeats: int = Field(default=64, ge=1, le=200)
    master_seed: int = Field(default=42, ge=0, le=2_147_483_647)
    t_end: float = Field(default=600.0, gt=0.0, le=2000.0)
    max_steps: int = Field(default=200_000, ge=1_000, le=500_000)

    low: float = Field(default=0.15, ge=0.0, le=10.0)
    high: float = Field(default=1.00, gt=0.0, le=50.0)
    eps_ss_ode: float = Field(default=0.05, gt=0.0, le=1.0)
    eps_ss_ssa: float = Field(default=0.15, gt=0.0, le=1.0)
    eps: float = Field(default=0.05, gt=0.0, le=1.0)
    include_ideal_ode: bool = True

    @field_validator("l_bg", "c_scale", "mu_max", "beta", "input_low_rpu", "input_high_rpu", "omega", "t_end", "low", "high", "eps_ss_ode", "eps_ss_ssa", "eps")
    @classmethod
    def _finite_floats(cls, v: float) -> float:
        return _check_finite(v)

    @model_validator(mode="after")
    def _validate_request(self) -> "SimulateRequest":
        if sum(x is not None for x in (self.graph, self.expression, self.target)) != 1:
            raise ValueError("Provide exactly one of 'graph', 'expression', or 'target'")
        if self.low >= self.high:
            raise ValueError("low must be strictly less than high")
        if self.input_low_rpu >= self.input_high_rpu:
            raise ValueError("input_low_rpu must be strictly less than input_high_rpu")
        return self


class SweepRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    graph: Optional[LogicGraphModel] = None
    expression: Optional[str] = Field(default=None, min_length=1, max_length=256)
    target: Optional[str] = Field(default=None, min_length=4, max_length=8)
    inputs: Optional[Literal[2, 3]] = None
    assignment: Optional[Dict[str, str]] = None
    node_overrides: Optional[Dict[str, NodeOverrideModel]] = None
    strategy_label: str = Field(default="custom_sweep", min_length=1, max_length=64)

    x_axis: Literal["l_bg", "mu_max"] = "l_bg"
    x_min: float = Field(default=0.0, ge=0.0, le=20.0)
    x_max: float = Field(default=4.0, gt=0.0, le=20.0)
    y_axis: Literal["c_scale", "beta"] = "c_scale"
    y_min: float = Field(default=0.0, ge=0.0, le=20.0)
    y_max: float = Field(default=10.0, gt=0.0, le=20.0)
    resolution: int = Field(default=9, ge=5, le=11)

    l_bg: float = Field(default=1.0, ge=0.0, le=20.0)
    c_scale: float = Field(default=2.5, ge=0.0, le=20.0)
    mu_max: float = Field(default=0.023, gt=0.0, le=0.2)
    beta: float = Field(default=0.45, ge=0.0, le=5.0)
    input_low_rpu: float = Field(default=INPUT_LOW_RPU, ge=0.0001, le=2.0)
    input_high_rpu: float = Field(default=INPUT_HIGH_RPU, gt=0.01, le=50.0)
    t_end: float = Field(default=600.0, gt=0.0, le=2000.0)
    low: float = Field(default=0.15, ge=0.0, le=10.0)
    high: float = Field(default=1.00, gt=0.0, le=50.0)

    @field_validator("x_min", "x_max", "y_min", "y_max", "l_bg", "c_scale", "mu_max", "beta", "input_low_rpu", "input_high_rpu", "t_end", "low", "high")
    @classmethod
    def _finite_floats(cls, v: float) -> float:
        return _check_finite(v)

    @model_validator(mode="after")
    def _validate_request(self) -> "SweepRequest":
        if sum(x is not None for x in (self.graph, self.expression, self.target)) != 1:
            raise ValueError("Provide exactly one of 'graph', 'expression', or 'target'")
        if self.x_min >= self.x_max or self.y_min >= self.y_max:
            raise ValueError("Sweep min must be strictly less than max")
        if self.x_axis == "mu_max" and (self.x_min <= 0.0 or self.x_max > 0.2):
            raise ValueError("mu_max sweep range must be within (0, 0.2]")
        if self.y_axis == "beta" and self.y_max > 5.0:
            raise ValueError("beta sweep range must be <= 5.0")
        if self.low >= self.high:
            raise ValueError("low must be strictly less than high")
        return self


class DiagnoseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    graph: Optional[LogicGraphModel] = None
    expression: Optional[str] = Field(default=None, min_length=1, max_length=256)
    target: Optional[str] = Field(default=None, min_length=4, max_length=8)
    inputs: Optional[Literal[2, 3]] = None
    assignment: Optional[Dict[str, str]] = None
    node_overrides: Optional[Dict[str, NodeOverrideModel]] = None

    mode: Literal["ideal", "resource_constrained"] = "resource_constrained"
    l_bg: float = Field(default=1.0, ge=0.0, le=20.0)
    c_scale: float = Field(default=2.5, ge=0.0, le=20.0)
    mu_max: float = Field(default=0.023, gt=0.0, le=0.2)
    beta: float = Field(default=0.45, ge=0.0, le=5.0)
    input_low_rpu: float = Field(default=INPUT_LOW_RPU, ge=0.0001, le=2.0)
    input_high_rpu: float = Field(default=INPUT_HIGH_RPU, gt=0.01, le=50.0)
    t_end: float = Field(default=600.0, gt=0.0, le=2000.0)
    low: float = Field(default=0.15, ge=0.0, le=10.0)
    high: float = Field(default=1.00, gt=0.0, le=50.0)

    @field_validator("l_bg", "c_scale", "mu_max", "beta", "input_low_rpu", "input_high_rpu", "t_end", "low", "high")
    @classmethod
    def _finite_floats(cls, v: float) -> float:
        return _check_finite(v)

    @model_validator(mode="after")
    def _validate_request(self) -> "DiagnoseRequest":
        if sum(x is not None for x in (self.graph, self.expression, self.target)) != 1:
            raise ValueError("Provide exactly one of 'graph', 'expression', or 'target'")
        if self.low >= self.high:
            raise ValueError("low must be strictly less than high")
        return self


class RepressilatorRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    parts: List[str] = Field(default=["P1_PhlF", "S2_SrpR", "B1_BM3R1"], min_length=3, max_length=3)
    mode: Literal["ideal", "resource_constrained"] = "ideal"
    l_bg: float = Field(default=0.5, ge=0.0, le=20.0)
    c_scale: float = Field(default=1.0, ge=0.0, le=20.0)
    mu_max: float = Field(default=0.023, gt=0.0, le=0.2)
    beta: float = Field(default=0.45, ge=0.0, le=5.0)
    horizon: float = Field(default=1800.0, ge=300.0, le=3600.0)
    mrna_decay: float = Field(default=0.12, ge=0.01, le=2.0)
    use_two_stage: bool = True

    @field_validator("l_bg", "c_scale", "mu_max", "beta", "horizon", "mrna_decay")
    @classmethod
    def _finite_floats(cls, v: float) -> float:
        return _check_finite(v)


class AllocateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    graph: Optional[LogicGraphModel] = None
    expression: Optional[str] = Field(default=None, min_length=1, max_length=256)
    target: Optional[str] = Field(default=None, min_length=4, max_length=8)
    inputs: Optional[Literal[2, 3]] = None

    strategy: Literal["baseline_greedy", "ideal_sa", "resource_aware_sa"] = "resource_aware_sa"
    budget: int = Field(default=60, ge=1, le=100)
    seed: int = Field(default=42, ge=0, le=2_147_483_647)

    l_bg: float = Field(default=1.0, ge=0.0, le=20.0)
    c_scale: float = Field(default=2.0, ge=0.0, le=20.0)
    mu_max: float = Field(default=0.023, gt=0.0, le=0.2)
    beta: float = Field(default=0.45, ge=0.0, le=5.0)

    @field_validator("l_bg", "c_scale", "mu_max", "beta")
    @classmethod
    def _finite_floats(cls, v: float) -> float:
        return _check_finite(v)

    @model_validator(mode="after")
    def _validate_request(self) -> "AllocateRequest":
        if sum(x is not None for x in (self.graph, self.expression, self.target)) != 1:
            raise ValueError("Provide exactly one of 'graph', 'expression', or 'target'")
        return self


# ---------------------------------------------------------------------------
# Graph resolution, DAG verification, and UCF catalog helpers
# ---------------------------------------------------------------------------


def _infer_arity(expression: str, explicit_n: Optional[int]) -> int:
    if explicit_n is not None:
        return explicit_n
    return 3 if "C" in expression.upper() else 2


def _validate_and_order_dag(graph: dict) -> dict:
    """Validate node count <= 30, pin integrity, acyclic DAG structure, and topological order."""
    nodes = graph.get("nodes", [])
    if not isinstance(nodes, list) or len(nodes) > 30:
        raise ValueError("NODE_LIMIT_EXCEEDED")
    n = int(graph["n"])
    if n not in (2, 3):
        raise ValueError("INVALID_ARITY")

    by_id: Dict[str, dict] = {}
    in_nodes: List[str] = []
    out_nodes: List[str] = []
    for nd in nodes:
        nid = nd["id"]
        if nid in by_id:
            raise ValueError(f"DUPLICATE_NODE:{nid}")
        by_id[nid] = nd
        if nd["type"] == "IN":
            in_nodes.append(nid)
        elif nd["type"] == "OUT":
            out_nodes.append(nid)

    if len(out_nodes) != 1:
        raise ValueError("EXPECTED_SINGLE_OUT_NODE")
    expected_ins = list("ABC"[:n])
    if set(in_nodes) != set(expected_ins):
        raise ValueError("INVALID_INPUT_NODES")

    # Kahn topological sort to guarantee DAG (no cycles)
    indeg: Dict[str, int] = {nid: 0 for nid in by_id}
    adj: Dict[str, List[str]] = {nid: [] for nid in by_id}
    for nd in nodes:
        nid = nd["id"]
        ntype = nd["type"]
        pins = nd.get("pins", [])
        if ntype == "IN" and pins:
            raise ValueError(f"INPUT_NODE_HAS_PINS:{nid}")
        if ntype == "NOT" and len(pins) != 1:
            raise ValueError(f"INVALID_NOT_PINS:{nid}")
        if ntype == "NOR" and len(pins) < 1:
            raise ValueError(f"INVALID_NOR_PINS:{nid}")
        if ntype == "OUT" and len(pins) != 1:
            raise ValueError(f"INVALID_OUT_PINS:{nid}")
        for p in pins:
            if p not in by_id:
                raise ValueError(f"UNKNOWN_PIN:{p}")
            adj[p].append(nid)
            indeg[nid] += 1

    queue = deque(nid for nid in by_id if indeg[nid] == 0)
    ordered_ids: List[str] = []
    while queue:
        u = queue.popleft()
        ordered_ids.append(u)
        for v in adj[u]:
            indeg[v] -= 1
            if indeg[v] == 0:
                queue.append(v)

    if len(ordered_ids) != len(by_id):
        raise ValueError("CYCLIC_GRAPH")

    ordered_nodes = [by_id[nid] for nid in ordered_ids]
    out_id = out_nodes[0]

    # Evaluate truth vector on topologically sorted nodes
    depths: Dict[str, int] = {}
    truth_bits: List[str] = []
    for bits in assignments(n):
        vals = dict(zip("ABC", bits))
        for nd in ordered_nodes:
            nid, pins = nd["id"], nd["pins"]
            if nd["type"] == "IN":
                depths[nid] = 0
            elif nd["type"] == "OUT":
                vals[nid] = vals[pins[0]]
                depths[nid] = depths[pins[0]] + 1
            else:
                vals[nid] = int(not any(vals[p] for p in pins))
                depths[nid] = max(depths[p] for p in pins) + 1
        truth_bits.append(str(vals[out_id]))

    actual = "".join(truth_bits)
    target = graph.get("target") or actual
    normalized = {
        "schema": "cytoeda.logic/1",
        "n": n,
        "target": target,
        "nodes": ordered_nodes,
    }
    gate_count = sum(1 for nd in ordered_nodes if nd["type"] in ("NOT", "NOR"))
    return {
        "graph": normalized,
        "actual": actual,
        "equivalent": actual == target,
        "gates": gate_count,
        "depth": max(0, depths[out_id] - 1),
    }


def _resolve_graph(
    graph_dict: Optional[dict],
    expression: Optional[str],
    target: Optional[str],
    inputs: Optional[int],
) -> Tuple[dict, dict, Optional[str]]:
    if graph_dict is not None:
        info = _validate_and_order_dag(graph_dict)
        return info["graph"], info, None

    if expression is not None:
        n = _infer_arity(expression, inputs)
        vec = truth_table(expression, n)
        g = synthesize(vec, n)
        ver = verify_generated(g)
        return g, {"graph": g, **ver}, expression

    assert target is not None
    n = inputs if inputs is not None else (2 if len(target) == 4 else 3)
    g = synthesize(target, n)
    ver = verify_generated(g)
    return g, {"graph": g, **ver}, None


def _build_input_space(
    n: int,
    target_bits: str,
    input_low: float = INPUT_LOW_RPU,
    input_high: float = INPUT_HIGH_RPU,
) -> Tuple[List[str], Dict[str, Dict[str, float]], Dict[str, int]]:
    var_names = "ABC"[:n]
    input_keys: List[str] = []
    input_configs: Dict[str, Dict[str, float]] = {}
    tt: Dict[str, int] = {}
    for idx, bits in enumerate(assignments(n)):
        key = "".join(str(b) for b in bits)
        input_keys.append(key)
        input_configs[key] = {
            var_names[i]: (float(input_high) if bits[i] else float(input_low))
            for i in range(n)
        }
        tt[key] = int(target_bits[idx])
    return input_keys, input_configs, tt


def _load_toxicity_map() -> Dict[str, List[Tuple[float, float]]]:
    if not DEFAULT_DB_PATH.exists():
        return {}
    try:
        with closing(sqlite3.connect(DEFAULT_DB_PATH.as_uri() + "?mode=ro", uri=True, timeout=2)) as conn:
            rows = conn.execute(
                "SELECT gate_id, input_rpu, relative_growth FROM gate_toxicity ORDER BY gate_id, input_rpu"
            ).fetchall()
        out: Dict[str, List[Tuple[float, float]]] = {}
        for gid, x_rpu, g_rel in rows:
            out.setdefault(str(gid), []).append((float(x_rpu), float(g_rel)))
        return out
    except Exception:
        return {}


def _build_nodes_with_overrides(
    node_ids: List[str],
    assigned_parts: Dict[str, dict],
    overrides: Optional[Dict[str, dict]],
) -> List[NodeParam]:
    ov_map = overrides or {}
    nodes: List[NodeParam] = []
    for nid in node_ids:
        part = assigned_parts[nid]
        ov = ov_map.get(nid) or {}
        ymax = float(ov["ymax"]) if ov.get("ymax") is not None else float(part["ymax"])
        ymin = float(ov["ymin"]) if ov.get("ymin") is not None else float(part["ymin"])
        if ymin >= ymax:
            raise ValueError(f"INVALID_NODE_OVERRIDE_RANGE:{nid}")
        nodes.append(
            NodeParam(
                node_id=nid,
                ymax=ymax,
                ymin=ymin,
                k_val=float(ov["k_val"]) if ov.get("k_val") is not None else float(part["k_val"]),
                n_hill=float(ov["n_hill"]) if ov.get("n_hill") is not None else float(part["n_hill"]),
                c_weight=float(ov["c_weight"]) if ov.get("c_weight") is not None else float(part["c_weight"]),
                gamma=float(ov["gamma"]) if ov.get("gamma") is not None else float(part["gamma"]),
            )
        )
    return nodes


def _load_catalog() -> Tuple[dict, List[dict]]:
    if DEFAULT_DB_PATH.exists():
        try:
            return load_ucf_parts_from_db(DEFAULT_DB_PATH)
        except Exception:
            pass
    seed_bytes = SEED_PARTS_PATH.read_bytes()
    seed = json.loads(seed_bytes.decode("utf-8"))
    lib = {
        "id": seed.get("library_id", "std_nonlinear_catalog_v1"),
        "ucf_version": seed.get("version", "1.0-seed"),
        "file_sha256": "offline_seed",
        "is_offline_seed": 1,
    }
    return lib, seed["parts"]


def _resolve_assignment(
    node_ids: List[str],
    edges: List[Tuple[str, str]],
    output_id: str,
    parts: List[dict],
    input_configs: Dict[str, Dict[str, float]],
    tt: Dict[str, int],
    requested: Optional[Dict[str, str]],
    auto_strategy: str,
    host_rc: HostConfig,
    seed: int,
) -> Dict[str, dict]:
    parts_by_id = {p["part_id"]: p for p in parts}
    assigned: Dict[str, dict] = {}
    used_groups = set()

    if requested:
        for nid, pid in requested.items():
            if nid not in node_ids:
                continue
            if pid not in parts_by_id:
                raise ValueError(f"UNKNOWN_PART_ID:{pid}")
            part = parts_by_id[pid]
            if part["group"] in used_groups:
                raise ValueError(f"DUPLICATE_REPRESSOR_GROUP:{part['group']}")
            assigned[nid] = part
            used_groups.add(part["group"])

    if len(assigned) == len(node_ids):
        return assigned

    if not assigned and auto_strategy != "baseline_greedy":
        alloc = allocate_parameters(
            node_ids, edges, output_id, parts, input_configs, tt,
            strategy=auto_strategy, budget=30, seed=seed, host_rc=host_rc,
        )
        if alloc["status"] != "OK":
            raise ValueError("UNASSIGNABLE")
        return alloc["assigned_parts"]

    # Fill any unmapped gates deterministically by dynamic range without group conflicts
    sorted_parts = sorted(parts, key=lambda p: p["ymax"] / max(p["ymin"], 1e-6), reverse=True)
    for nid in node_ids:
        if nid in assigned:
            continue
        chosen = None
        for p in sorted_parts:
            if p["group"] not in used_groups:
                chosen = p
                break
        if chosen is None:
            raise ValueError("UNASSIGNABLE")
        assigned[nid] = chosen
        used_groups.add(chosen["group"])
    return assigned


def _round_list(vals, ndigits: int = 4) -> List[float]:
    return [round(float(v), ndigits) for v in vals]


def _histogram_summary(
    values: List[float],
    high_threshold: float,
    n_bins: int = 14,
    *,
    n_planned: Optional[int] = None,
    n_excluded_non_steady: int = 0,
) -> dict:
    n_valid = len(values)
    meta = {
        "sample_scope": "valid_only",
        "n_valid": n_valid,
        "n_planned": n_planned if n_planned is not None else n_valid,
        "n_excluded_non_steady": int(n_excluded_non_steady),
    }
    if not values:
        return {"edges": [], "counts": [], **meta}
    arr = np.asarray(values, dtype=np.float64)
    lo = float(min(0.0, np.min(arr)))
    hi = float(max(high_threshold * 1.25, np.max(arr) * 1.05))
    if hi <= lo:
        hi = lo + 1.0
    counts, edges = np.histogram(arr, bins=n_bins, range=(lo, hi))
    return {"edges": _round_list(edges, 4), "counts": [int(c) for c in counts], **meta}


# ---------------------------------------------------------------------------
# Top-level picklable worker functions (safe for Windows `spawn` ProcessPool)
# ---------------------------------------------------------------------------


def _execute_simulation(req: dict) -> dict:
    graph, info, expr = _resolve_graph(req["graph"], req["expression"], req["target"], req["inputs"])
    node_ids, edges, out_id = graph_to_dag(graph)
    if not node_ids:
        raise ValueError("CIRCUIT_HAS_NO_GATES")

    n = int(graph["n"])
    actual_bits = info["actual"]
    in_lo = float(req.get("input_low_rpu", INPUT_LOW_RPU))
    in_hi = float(req.get("input_high_rpu", INPUT_HIGH_RPU))
    input_keys, input_configs, tt = _build_input_space(n, actual_bits, in_lo, in_hi)
    lib, parts = _load_catalog()

    host_rc = HostConfig(
        mode="resource_constrained",
        mu_max=float(req["mu_max"]),
        beta=float(req["beta"]),
        l_bg=float(req["l_bg"]),
        c_scale=float(req["c_scale"]),
    )
    host_ideal = HostConfig(
        mode="ideal",
        mu_max=float(req["mu_max"]),
        beta=float(req["beta"]),
        l_bg=0.0,
        c_scale=0.0,
    )

    assigned_parts = _resolve_assignment(
        node_ids, edges, out_id, parts, input_configs, tt,
        req["assignment"], req["auto_strategy"], host_rc, int(req["master_seed"]),
    )
    nodes = _build_nodes_with_overrides(node_ids, assigned_parts, req.get("node_overrides"))

    t_end = float(req["t_end"])
    low = float(req["low"])
    high = float(req["high"])
    eps_ss_ode = float(req["eps_ss_ode"])
    eps_ss_ssa = float(req["eps_ss_ssa"])
    eps = float(req["eps"])
    omega = float(req["omega"])
    repeats = int(req["repeats"])
    master_seed = int(req["master_seed"])
    max_steps = int(req["max_steps"])
    active_mode = str(req["mode"])

    times_ode = np.linspace(0.0, t_end, 121)
    sample_times_61 = np.linspace(0.0, t_end, 61)
    frame_indices = list(range(0, 61, 3))
    unit_frame_times = _round_list(sample_times_61[frame_indices], 2)

    modes_for_ode: List[Tuple[str, HostConfig]] = []
    if active_mode == "ideal":
        modes_for_ode.append(("ideal", host_ideal))
    else:
        if req.get("include_ideal_ode", True):
            modes_for_ode.append(("ideal", host_ideal))
        modes_for_ode.append(("resource_constrained", host_rc))

    ode_series: Dict[str, dict] = {}
    ssa_trajectories: Dict[str, dict] = {}
    truth_matrix: Dict[str, List[dict]] = {}
    unit_frames_64: Dict[str, Dict[str, List[List[float]]]] = {}

    for mode_name, host in modes_for_ode:
        run_ssa = (mode_name == active_mode)
        ode_output: Dict[str, List[float]] = {}
        ode_nodes: Dict[str, Dict[str, List[float]]] = {}
        assessments = []
        rows_list: List[dict] = []
        if run_ssa:
            ssa_trajectories[mode_name] = {}
            unit_frames_64[mode_name] = {}

        for k_idx, k in enumerate(input_keys):
            exp = tt[k]
            sol = solve_nonlinear_dag(nodes, edges, out_id, input_configs[k], host, times_ode)
            if sol.status != "OK" or sol.trajectories is None or sol.times is None:
                raise RuntimeError(f"ODE_SOLVER_FAILED:{k}:{sol.status}")

            a = assess(
                sol.times, sol.trajectories[out_id], expected=exp,
                low=low, high=high, eps_ss=eps_ss_ode, eps=eps, interpolation="linear",
            )
            assessments.append(a)
            ode_output[k] = _round_list(sol.trajectories[out_id], 4)
            ode_nodes[k] = {nid: _round_list(sol.trajectories[nid][::2], 3) for nid in node_ids}

            row_entry: Dict[str, Any] = {
                "input_key": k,
                "expected": exp,
                "ode_steady": round(a.mean, 4),
                "status": a.status,
                "reason": a.reason,
                "drift": round(a.drift, 5),
                "t50": round(a.t50, 2) if a.t50 is not None else None,
                "t50_reason": a.t50_reason,
                "outside_fraction": round(a.outside_fraction, 4),
            }

            if run_ssa:
                sr = sample_nonlinear_dag(
                    nodes, edges, out_id, input_configs[k], host,
                    expected=exp, horizon=t_end, omega=omega, repeats=repeats,
                    master_seed=master_seed + k_idx, low=low, high=high,
                    eps_ss=eps_ss_ssa, eps=eps, max_steps=max_steps,
                    keep_trajectories=min(15, repeats), keep_cell_frames=min(64, repeats),
                )
                reps_arr = np.asarray(sr["representative_trajectories"], dtype=np.float64)
                cells_arr = np.asarray(sr["cell_viewport_frames"], dtype=np.float64)
                env_src = cells_arr if cells_arr.size else reps_arr

                valid_means = sr.get("valid_steady_means", sr["steady_means"])
                ssa_trajectories[mode_name][k] = {
                    "mean_curve": _round_list(np.mean(env_src, axis=0), 3) if env_src.size else [],
                    "q05": _round_list(np.percentile(env_src, 5, axis=0), 3) if env_src.size else [],
                    "q50": _round_list(np.percentile(env_src, 50, axis=0), 3) if env_src.size else [],
                    "q95": _round_list(np.percentile(env_src, 95, axis=0), 3) if env_src.size else [],
                    "trajectories": [_round_list(tr, 3) for tr in sr["representative_trajectories"]],
                    "histogram": _histogram_summary(
                        valid_means,
                        high,
                        n_bins=14,
                        n_planned=sr["planned"],
                        n_excluded_non_steady=sr["NON_STEADY"],
                    ),
                }
                unit_frames_64[mode_name][k] = [
                    [round(float(cell[fi]), 2) for fi in frame_indices]
                    for cell in sr["cell_viewport_frames"][:64]
                ]

                w_ci = sr["wilson95"]
                row_entry.update(
                    {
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
                        "ssa_mean_steady": round(float(np.mean(valid_means)), 4) if valid_means else None,
                        "ssa_mean_outside_fraction": round(sr["mean_outside_fraction"], 4) if sr["mean_outside_fraction"] is not None else None,
                    }
                )
            else:
                row_entry.update(
                    {
                        "ssa_planned": 0,
                        "ssa_valid": 0,
                        "ssa_pass": 0,
                        "ssa_fail": 0,
                        "ssa_non_steady": 0,
                        "ssa_error": 0,
                        "ssa_gray_zone": 0,
                        "ssa_wrong_side": 0,
                        "ssa_failure_rate": None,
                        "wilson95": None,
                        "ssa_mean_steady": None,
                        "ssa_mean_outside_fraction": None,
                    }
                )
            rows_list.append(row_entry)

        wr = worst_ratio(assessments)
        ode_series[mode_name] = {
            "output": ode_output,
            "nodes": ode_nodes,
            "worst_ratio": {
                "min_on": round(wr["min_on"], 4) if wr.get("min_on") is not None else None,
                "max_off": round(wr["max_off"], 4) if wr.get("max_off") is not None else None,
                "ratio": round(wr["ratio"], 3) if wr.get("ratio") is not None else None,
                "reason": wr.get("reason"),
            },
        }
        truth_matrix[mode_name] = rows_list

    return {
        "schema_version": "cytoeda.precomputed/1",
        "preset_id": req["preset_id"],
        "case_code": "CUSTOM",
        "name": req["name"] or (f"Custom ({expr})" if expr else f"Custom ({actual_bits})"),
        "expr": expr,
        "target": actual_bits,
        "kind": "combinational_dag",
        "data_origin": "simulation_output",
        "meta": {
            "app_version": APP_VERSION,
            "ucf_id": lib["id"],
            "ucf_version": lib["ucf_version"],
            "ucf_sha256": lib["file_sha256"],
            "is_offline_seed": bool(lib["is_offline_seed"]),
            "horizon": t_end,
            "steady_window": [round(0.8 * t_end, 2), t_end],
            "thresholds": {"low": low, "high": high},
            "input_rpu": {"low": in_lo, "high": in_hi},
            "omega": omega,
            "ssa_master_seed": master_seed,
            "active_mode": active_mode,
            "host_rc": host_rc.__dict__,
            "node_overrides": req.get("node_overrides") or {},
        },
        "graph": graph,
        "circuit_metrics": {
            "gates": info["gates"],
            "depth": info["depth"],
            "equivalent": info["equivalent"],
        },
        "assignment": {nid: assigned_parts[nid]["part_id"] for nid in node_ids},
        "times": _round_list(times_ode, 2),
        "node_times": _round_list(times_ode[::2], 2),
        "ssa_times": _round_list(sample_times_61, 2),
        "unit_frame_times": unit_frame_times,
        "ode_series": ode_series,
        "ssa_trajectories": ssa_trajectories,
        "truth_matrix": truth_matrix,
        "grid_2d": None,
        "unit_frames_64": unit_frames_64,
    }


def _execute_allocation(req: dict) -> dict:
    graph, info, expr = _resolve_graph(req["graph"], req["expression"], req["target"], req["inputs"])
    node_ids, edges, out_id = graph_to_dag(graph)
    if not node_ids:
        raise ValueError("CIRCUIT_HAS_NO_GATES")

    n = int(graph["n"])
    actual_bits = info["actual"]
    _, input_configs, tt = _build_input_space(n, actual_bits)
    lib, parts = _load_catalog()

    host_rc = HostConfig(
        mode="resource_constrained",
        mu_max=float(req["mu_max"]),
        beta=float(req["beta"]),
        l_bg=float(req["l_bg"]),
        c_scale=float(req["c_scale"]),
    )
    res = allocate_parameters(
        node_ids,
        edges,
        out_id,
        parts,
        input_configs,
        tt,
        strategy=str(req["strategy"]),
        budget=int(req["budget"]),
        seed=int(req["seed"]),
        host_rc=host_rc,
    )
    brec = res["budget_record"]
    payload: Dict[str, Any] = {
        "status": res["status"],
        "strategy": res["strategy"],
        "expr": expr,
        "target": actual_bits,
        "graph": graph,
        "circuit_metrics": {
            "gates": info["gates"],
            "depth": info["depth"],
            "equivalent": info["equivalent"],
        },
        "budget_record": {
            "algorithm_id": brec.algorithm_id,
            "seed": brec.seed,
            "budget": brec.budget,
            "evaluations": brec.evaluations,
            "status": brec.status,
        },
        "meta": {
            "app_version": APP_VERSION,
            "ucf_id": lib["id"],
            "ucf_version": lib["ucf_version"],
            "ucf_sha256": lib["file_sha256"],
            "is_offline_seed": bool(lib["is_offline_seed"]),
            "host_rc": host_rc.__dict__,
        },
    }
    if res["status"] == "OK":
        payload["assignment"] = res["assignment"]
        payload["assigned_parts"] = res["assigned_parts"]
        payload["score"] = round(float(res["score"]), 5)
        payload["on_off_ratio"] = round(float(res["on_off_ratio"]), 4) if res["on_off_ratio"] is not None else None
        payload["n_fail"] = int(res["n_fail"])
        payload["peak_load"] = round(float(res["peak_load"]), 4)
    else:
        payload["assignment"] = {}
        payload["assigned_parts"] = {}
        payload["score"] = None
        payload["on_off_ratio"] = None
        payload["n_fail"] = None
        payload["peak_load"] = None
    return payload


# ---------------------------------------------------------------------------
# Concurrency admission & route handlers
# ---------------------------------------------------------------------------


async def _run_bounded(request: Request, fn, payload: dict) -> dict:
    queue = getattr(request.app.state, "queue", None)
    if queue is None:
        raise HTTPException(status_code=503, detail="COMPUTE_POOL_UNAVAILABLE")

    pending = getattr(request.app.state, "compute_pending", 0)
    if pending >= COMPUTE_MAX_PENDING:
        raise HTTPException(status_code=429, detail="QUEUE_FULL", headers={"Retry-After": "2"})

    request.app.state.compute_pending = pending + 1
    try:
        async with queue.slots:
            loop = asyncio.get_running_loop()
            return await asyncio.wait_for(
                loop.run_in_executor(queue.pool, fn, payload),
                timeout=COMPUTE_TIMEOUT_S,
            )
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="COMPUTE_TIMEOUT")
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    finally:
        request.app.state.compute_pending = max(0, getattr(request.app.state, "compute_pending", 1) - 1)


def _execute_sweep(req: dict) -> dict:
    graph, info, expr = _resolve_graph(req["graph"], req["expression"], req["target"], req["inputs"])
    node_ids, edges, out_id = graph_to_dag(graph)
    if not node_ids:
        raise ValueError("CIRCUIT_HAS_NO_GATES")
    n = int(graph["n"])
    actual_bits = info["actual"]
    input_keys, input_configs, tt = _build_input_space(
        n, actual_bits, float(req["input_low_rpu"]), float(req["input_high_rpu"])
    )
    lib, parts = _load_catalog()
    base_host = HostConfig(
        mode="resource_constrained",
        mu_max=float(req["mu_max"]),
        beta=float(req["beta"]),
        l_bg=float(req["l_bg"]),
        c_scale=float(req["c_scale"]),
    )
    assigned_parts = _resolve_assignment(
        node_ids, edges, out_id, parts, input_configs, tt,
        req["assignment"], "baseline_greedy", base_host, 42,
    )
    nodes = _build_nodes_with_overrides(node_ids, assigned_parts, req.get("node_overrides"))

    res = int(req["resolution"])
    xs = [round(float(v), 4) for v in np.linspace(float(req["x_min"]), float(req["x_max"]), res)]
    ys = [round(float(v), 4) for v in np.linspace(float(req["y_min"]), float(req["y_max"]), res)]
    times = np.linspace(0.0, float(req["t_end"]), 41)
    low, high = float(req["low"]), float(req["high"])
    x_name, y_name = str(req["x_axis"]), str(req["y_axis"])

    cells = []
    audit_records = []
    for xi, xv in enumerate(xs):
        for yi, yv in enumerate(ys):
            h_kw = {
                "mode": "resource_constrained",
                "l_bg": float(req["l_bg"]),
                "c_scale": float(req["c_scale"]),
                "mu_max": float(req["mu_max"]),
                "beta": float(req["beta"]),
            }
            h_kw[x_name] = xv
            h_kw[y_name] = yv
            host = HostConfig(**h_kw)

            assessments = []
            fails = []
            status = "PASS"
            for k in input_keys:
                sol = solve_nonlinear_dag(nodes, edges, out_id, input_configs[k], host, times)
                if sol.status != "OK" or sol.trajectories is None or sol.times is None:
                    status = "ERROR"
                    fails.append(f"{k}:solver_error")
                    break
                a = assess(
                    sol.times, sol.trajectories[out_id], expected=tt[k],
                    low=low, high=high, eps_ss=0.05, eps=0.05, interpolation="linear",
                )
                assessments.append(a)
                if a.status != "PASS":
                    fails.append(f"{k}:{a.reason or a.status.lower()}")
            if status != "ERROR":
                if any(a.status == "NON_STEADY" for a in assessments):
                    status = "NON_STEADY"
                elif any(a.status == "FAIL" for a in assessments):
                    status = "FAIL"
                else:
                    status = "PASS"
            wr = worst_ratio(assessments) if status in ("PASS", "FAIL") else {"ratio": None}
            ratio = round(float(wr["ratio"]), 3) if wr.get("ratio") is not None else None
            cells.append([xi, yi, status, fails, ratio])
            audit_records.append((xv, yv, status))

    audited = audit_grid(xs, ys, audit_records)
    strat_key = str(req["strategy_label"])
    assign_ids = {nid: assigned_parts[nid]["part_id"] for nid in node_ids}
    return {
        "schema_version": "cytoeda.sweep/1",
        "x_axis": x_name,
        "y_axis": y_name,
        "l_bg_axis": xs,
        "c_scale_axis": ys,
        "assignment": assign_ids,
        "meta": {
            "app_version": APP_VERSION,
            "ucf_id": lib["id"],
            "ucf_version": lib["ucf_version"],
            "resolution": res,
            "expr": expr,
            "target": actual_bits,
        },
        "strategies": {
            strat_key: {
                "assignment": assign_ids,
                "counts": audited["counts"],
                "valid": audited["valid"],
                "planned": audited["planned"],
                "pass_fraction_valid": audited["pass_fraction_valid"],
                "cells": cells,
            }
        },
    }


def _execute_diagnose(req: dict) -> dict:
    graph, info, expr = _resolve_graph(req["graph"], req["expression"], req["target"], req["inputs"])
    node_ids, edges, out_id = graph_to_dag(graph)
    if not node_ids:
        raise ValueError("CIRCUIT_HAS_NO_GATES")
    n = int(graph["n"])
    actual_bits = info["actual"]
    _, input_configs, tt = _build_input_space(
        n, actual_bits, float(req["input_low_rpu"]), float(req["input_high_rpu"])
    )
    lib, parts = _load_catalog()
    host = HostConfig(
        mode=str(req["mode"]),
        mu_max=float(req["mu_max"]),
        beta=float(req["beta"]),
        l_bg=0.0 if req["mode"] == "ideal" else float(req["l_bg"]),
        c_scale=0.0 if req["mode"] == "ideal" else float(req["c_scale"]),
    )
    assigned_parts = _resolve_assignment(
        node_ids, edges, out_id, parts, input_configs, tt,
        req["assignment"], "baseline_greedy", host, 42,
    )
    nodes = _build_nodes_with_overrides(node_ids, assigned_parts, req.get("node_overrides"))
    assign_ids = {nid: assigned_parts[nid]["part_id"] for nid in node_ids}
    tox_map = _load_toxicity_map()

    diag = diagnose_circuit(
        nodes, edges, out_id, input_configs, tt, host,
        assignment=assign_ids,
        toxicity_curves=tox_map,
        low=float(req["low"]),
        high=float(req["high"]),
        t_end=float(req["t_end"]),
    )

    # Build SBOL-like genetic construct specification & Bio-Parts BOM
    prom_map = {"A": "pTac (IPTG)", "B": "pTet (aTc)", "C": "pBAD (Ara)"}
    by_id = {nd["id"]: nd for nd in graph["nodes"]}
    constructs = []
    for nd in nodes:
        gnode = by_id[nd.node_id]
        part = assigned_parts[nd.node_id]
        promoters = [
            prom_map.get(p, f"P_{assign_ids.get(p, p)}")
            for p in gnode["pins"]
        ]
        constructs.append({
            "node_id": nd.node_id,
            "gate_type": gnode["type"],
            "part_id": part["part_id"],
            "repressor_group": part["group"],
            "promoters": promoters,
            "rbs": f"RBS_{part['part_id']}",
            "cds": f"{part['group']}_Repressor",
            "terminator": f"T_{part['part_id']}",
            "ymax": nd.ymax,
            "ymin": nd.ymin,
            "k_val": nd.k_val,
            "n_hill": nd.n_hill,
            "c_weight": nd.c_weight,
            "is_output_driver": nd.node_id == out_id,
        })

    return {
        "schema_version": "cytoeda.diagnose/1",
        "expr": expr,
        "target": actual_bits,
        "mode": req["mode"],
        "assignment": assign_ids,
        "meta": {
            "app_version": APP_VERSION,
            "ucf_id": lib["id"],
            "ucf_version": lib["ucf_version"],
            "host": host.__dict__,
        },
        **diag,
        "constructs": constructs,
    }


def _execute_repressilator(req: dict) -> dict:
    lib, parts = _load_catalog()
    by_id = {p["part_id"]: p for p in parts}
    chosen = []
    seen_groups = set()
    for pid in req["parts"]:
        if pid not in by_id:
            raise ValueError(f"UNKNOWN_PART_ID:{pid}")
        p = by_id[pid]
        if p["group"] in seen_groups:
            raise ValueError(f"DUPLICATE_REPRESSOR_GROUP:{p['group']}")
        seen_groups.add(p["group"])
        chosen.append(p)

    nodes, edges = build_repressilator_ring(chosen)
    horizon = float(req["horizon"])
    times = np.linspace(0.0, horizon, 601)
    host = HostConfig(
        mode=str(req["mode"]),
        mu_max=float(req["mu_max"]),
        beta=float(req["beta"]),
        l_bg=0.0 if req["mode"] == "ideal" else float(req["l_bg"]),
        c_scale=0.0 if req["mode"] == "ideal" else float(req["c_scale"]),
    )
    sol = solve_repressilator(
        nodes, edges, host, times,
        mrna_decay=float(req["mrna_decay"]),
        use_two_stage=bool(req["use_two_stage"]),
    )
    if sol["status"] != "OK":
        raise RuntimeError(f"REPRESSILATOR_SOLVER_FAILED:{sol['status']}")

    osc = assess_oscillation(sol["times"], sol["trajectories"]["R1"], transient_fraction=0.35)
    # Downsample to 201 points for snappy transfer & smooth SVG rendering
    step = 3
    ds_times = _round_list(sol["times"][::step], 2)
    r1 = _round_list(sol["trajectories"]["R1"][::step], 4)
    r2 = _round_list(sol["trajectories"]["R2"][::step], 4)
    r3 = _round_list(sol["trajectories"]["R3"][::step], 4)
    return {
        "schema_version": "cytoeda.repressilator/1",
        "meta": {
            "app_version": APP_VERSION,
            "ucf_version": lib["ucf_version"],
            "horizon": horizon,
            "transient_discard_fraction": 0.35,
            "use_two_stage": bool(req["use_two_stage"]),
            "mrna_decay": float(req["mrna_decay"]),
            "host": host.__dict__,
        },
        "assignment": {"R1": chosen[0]["part_id"], "R2": chosen[1]["part_id"], "R3": chosen[2]["part_id"]},
        "times": ds_times,
        "nodes": {"R1": r1, "R2": r2, "R3": r3},
        "oscillation": {
            "status": osc.status,
            "peak_count": osc.peak_count,
            "mean_period": round(osc.mean_period, 2) if osc.mean_period is not None else None,
            "mean_amplitude": round(osc.mean_amplitude, 4) if osc.mean_amplitude is not None else None,
            "min_amplitude_ratio": round(osc.min_amplitude_ratio, 4) if osc.min_amplitude_ratio is not None else None,
            "peak_times": _round_list(osc.peak_times, 2),
            "peak_values": _round_list(osc.peak_values, 4),
        },
    }


@router.get("/parts")
def list_ucf_parts():
    """Return the full MIT Cello UCF gate catalog with Hill parameters, toxicity curves, and biological presets."""
    lib, parts = _load_catalog()
    tox_map = _load_toxicity_map()
    enriched = []
    for p in parts:
        curve = tox_map.get(p["part_id"], [])
        min_g = min((g for _, g in curve), default=1.0)
        enriched.append({
            **p,
            "dynamic_range": round(float(p["ymax"]) / max(float(p["ymin"]), 1e-6), 1),
            "min_relative_growth": round(float(min_g), 3),
            "toxicity_curve": [{"input_rpu": round(x, 4), "relative_growth": round(g, 3)} for x, g in curve],
        })
    return {
        "schema_version": "cytoeda.parts/1",
        "library": lib,
        "parts": enriched,
        "host_media_presets": [
            {"id": "lb_rich", "label": "LB Rich (Td ≈ 25m)", "mu_max": 0.028, "l_bg": 0.6, "c_scale": 1.5, "beta": 0.40},
            {"id": "m9_glucose", "label": "M9 Glucose (Td ≈ 30m)", "mu_max": 0.023, "l_bg": 1.0, "c_scale": 2.5, "beta": 0.45},
            {"id": "m9_glycerol", "label": "M9 Glycerol (Td ≈ 58m)", "mu_max": 0.012, "l_bg": 1.8, "c_scale": 3.5, "beta": 0.55},
            {"id": "high_burden", "label": "Stationary Stress", "mu_max": 0.008, "l_bg": 2.8, "c_scale": 5.0, "beta": 0.70},
        ],
        "sensor_presets": [
            {"id": "cello_std", "label": "Standard RPU (0.004 → 2.5)", "input_low_rpu": 0.004, "input_high_rpu": 2.5},
            {"id": "ptac_iptg", "label": "pTac / IPTG (0.003 → 2.8)", "input_low_rpu": 0.003, "input_high_rpu": 2.8},
            {"id": "ptet_atc", "label": "pTet / aTc (0.002 → 4.4)", "input_low_rpu": 0.002, "input_high_rpu": 4.4},
            {"id": "pbad_ara", "label": "pBAD / Ara (0.008 → 2.5)", "input_low_rpu": 0.008, "input_high_rpu": 2.5},
            {"id": "plux_ahl", "label": "pLuxStar / AHL (0.025 → 1.8)", "input_low_rpu": 0.025, "input_high_rpu": 1.8},
        ],
    }


@router.post("/simulate")
async def simulate_circuit(body: SimulateRequest, request: Request):
    """Run real-time ODE + Gillespie SSA simulation for any custom DAG or Boolean expression."""
    payload = body.model_dump(by_alias=True)
    return await _run_bounded(request, _execute_simulation, payload)


@router.post("/allocate")
async def allocate_circuit(body: AllocateRequest, request: Request):
    """Run real-time orthogonal UCF part allocation for any custom DAG or Boolean expression."""
    payload = body.model_dump(by_alias=True)
    return await _run_bounded(request, _execute_allocation, payload)


@router.post("/sweep")
async def sweep_circuit(body: SweepRequest, request: Request):
    """Run real-time 2D parameter sweep on any custom circuit."""
    payload = body.model_dump(by_alias=True)
    return await _run_bounded(request, _execute_sweep, payload)


@router.post("/diagnose")
async def diagnose_circuit_route(body: DiagnoseRequest, request: Request):
    """Run real-time biophysical bottleneck, cytotoxicity, and sensitivity diagnosis."""
    payload = body.model_dump(by_alias=True)
    return await _run_bounded(request, _execute_diagnose, payload)


@router.post("/repressilator")
async def simulate_repressilator_route(body: RepressilatorRequest, request: Request):
    """Run real-time Repressilator 3-repressor ring simulation with custom UCF parts and host burden."""
    payload = body.model_dump()
    return await _run_bounded(request, _execute_repressilator, payload)


@router.get("/regulon/subnetwork")
def explore_regulon_subnetwork(
    seed: str = Query("CRP,AraC", min_length=1, max_length=80),
    hops: int = Query(1, ge=1, le=2),
    limit: int = Query(80, ge=10, le=200),
):
    """Live E. coli K-12 RegulonDB subnetwork extractor, FFL detector, and feedback loop finder."""
    if not DEFAULT_DB_PATH.exists():
        raise HTTPException(status_code=503, detail="REGULONDB_UNAVAILABLE")
    tokens = [s.strip() for s in seed.replace(";", ",").split(",") if s.strip()][:5]
    if not tokens:
        raise HTTPException(status_code=422, detail="EMPTY_SEED")
    try:
        hits = search_regulondb(DEFAULT_DB_PATH, tokens[0], limit=25)
        sub = extract_subnetwork(DEFAULT_DB_PATH, tokens, hops=hops, max_edges=3000)
        edges = sub["edges"]
        ffls = detect_ffls(edges)
        feedback = detect_feedback_loops(edges)
        return {
            "schema_version": "cytoeda.regulon_subnetwork/1",
            "seeds": tokens,
            "hops": hops,
            "node_count": len(sub["nodes"]),
            "total_edges": len(edges),
            "edges": edges[:limit],
            "ffls": ffls[:limit],
            "ffl_total": len(ffls),
            "autoregulation": feedback.get("autoregulation", [])[:30],
            "two_node_cycles": feedback.get("two_node_cycles", [])[:20],
            "three_node_cycles": feedback.get("three_node_cycles", [])[:15],
            "search_hits": hits[:15],
        }
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"REGULON_ERROR:{exc}") from None
