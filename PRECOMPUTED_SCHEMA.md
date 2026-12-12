# CytoEDA Precomputed Snapshot Schema (`cytoeda.precomputed/1`)

Static JSON snapshots live under `backend/data/precomputed/`:
- `index.json` (manifest of presets, versions, SHA256 digests, and gzip sizes)
- `nor.json`, `or.json`, `xor.json` (`kind: "combinational_dag"`)
- `repressilator.json` (`kind: "oscillator_ring"`)
- `regulondb_ffl.json` (`kind: "natural_network"`)

## 1. Combinational DAG Presets (`nor.json`, `or.json`, `xor.json`)

```jsonc
{
  "schema_version": "cytoeda.precomputed/1",
  "preset_id": "or",                  // "nor" | "or" | "xor"
  "case_code": "C01",                 // "C02" | "C01" | "C03"
  "name": "Two-Stage OR",
  "expr": "A | B",
  "target": "0111",
  "kind": "combinational_dag",
  "data_origin": "simulation_output",
  "meta": {
    "app_version": "0.8.1",
    "ucf_id": "cello_Eco1C1G1T1_v1",
    "ucf_version": "Eco1C1G1T1@222827d30a28",
    "ucf_sha256": "<64-hex>",
    "is_offline_seed": false,
    "horizon": 600.0,
    "steady_window": [480.0, 600.0],
    "thresholds": { "low": 0.15, "high": 1.0 },
    "omega": 40.0,
    "ssa_master_seed": 20261212,
    "host_rc": { "mode": "resource_constrained", "mu_max": 0.023, "beta": 0.45, "l_bg": 1.0, "c_scale": 2.5 }
  },
  "graph": { "schema": "cytoeda.logic/1", "n": 2, "target": "0111", "nodes": [ /* id, type, pins, x, y */ ] },
  "circuit_metrics": { "gates": 2, "depth": 2, "equivalent": true },
  "assignment": { "G1": "S2_SrpR", "G2": "P1_PhlF" },

  "times": [0.0, 5.0, "...", 600.0],            // 121 points (ODE output axis)
  "node_times": [0.0, 10.0, "...", 600.0],      // 61 points (per-gate concentration bar axis)
  "ssa_times": [0.0, 10.0, "...", 600.0],       // 61 points (SSA trajectories & envelope axis)
  "unit_frame_times": [0.0, 30.0, "...", 600.0],// 21 sparse frames (64-unit viewport axis)

  "ode_series": {
    "ideal": {
      "output": { "00": [/* 121 floats */], "01": [], "10": [], "11": [] },
      "nodes": { "00": { "G1": [/* 61 floats */], "G2": [/* 61 floats */] }, "01": {}, "10": {}, "11": {} },
      "worst_ratio": { "min_on": 3.9, "max_off": 0.01, "ratio": 389.95, "reason": null }
    },
    "resource_constrained": { /* same shape */ }
  },

  "ssa_trajectories": {
    "ideal": {
      "00": {
        "mean_curve": [/* 61 floats */],
        "q05": [/* 61 floats */],
        "q50": [/* 61 floats */],
        "q95": [/* 61 floats */],
        "trajectories": [ /* 15 arrays x 61 floats */ ],
        "histogram": { "edges": [/* 15 floats */], "counts": [/* 14 ints */] }
      },
      "01": {}, "10": {}, "11": {}
    },
    "resource_constrained": { /* same shape */ }
  },

  "truth_matrix": {
    "ideal": [
      {
        "input_key": "00",
        "expected": 0,
        "ode_steady": 0.01,
        "status": "PASS",             // "PASS" | "FAIL" | "NON_STEADY"
        "reason": null,               // null | "gray_zone" | "wrong_side" | "drift"
        "drift": 0.0001,
        "t50": null,                  // float (min) | null
        "t50_reason": "no_transition",// null | "no_transition" | "not_reached" | "non_steady"
        "outside_fraction": 0.0,
        "ssa_planned": 200,
        "ssa_valid": 200,
        "ssa_pass": 200,
        "ssa_fail": 0,
        "ssa_non_steady": 0,
        "ssa_error": 0,
        "ssa_gray_zone": 0,
        "ssa_wrong_side": 0,
        "ssa_failure_rate": 0.0,
        "wilson95": [0.0, 0.01885],   // [lo, hi] | null
        "ssa_mean_steady": 0.01,
        "ssa_mean_outside_fraction": 0.0
      }
      // ... 4 rows: "00", "01", "10", "11"
    ],
    "resource_constrained": [ /* same 4-row shape */ ]
  },

  "cross_mode_compare": {
    "00": { "difference_rc_minus_ideal": 0.0, "newcombe95": [-0.01885, 0.01885], "fisher_p": 1.0 },
    "01": {}, "10": {}, "11": {}
  },

  "grid_2d": {
    "l_bg_axis": [0.0, 0.4, "...", 4.0],        // 11 values (x-axis)
    "c_scale_axis": [0.0, 1.0, "...", 10.0],    // 11 values (y-axis)
    "budget_audit": "MATCH",
    "cell_fields": ["l_bg_idx", "c_scale_idx", "status", "fail_inputs", "ratio"],
    "strategies": {
      "baseline_greedy": {
        "assignment": { "G1": "..." },
        "budget_record": { "algorithm_id": "greedy_v1", "seed": 42, "budget": 1, "evaluations": 1, "status": "OK" },
        "counts": { "PASS": 0, "FAIL": 121 },
        "valid": 121,
        "planned": 121,
        "pass_fraction_valid": 0.0,
        "cells": [ [0, 0, "FAIL", ["00:gray_zone"], 16.75] /* ... 121 tuples */ ]
      },
      "ideal_sa": { /* same shape */ },
      "resource_aware_sa": { /* same shape */ }
    }
  },

  "unit_frames_64": {
    "ideal": {
      "00": [ /* 64 units x 21 floats aligned with unit_frame_times */ ],
      "01": [], "10": [], "11": []
    },
    "resource_constrained": { /* same shape */ }
  }
}
```

## 2. Oscillator Preset (`repressilator.json`)

```jsonc
{
  "schema_version": "cytoeda.precomputed/1",
  "preset_id": "repressilator",
  "case_code": "C04",
  "kind": "oscillator_ring",
  "assignment": { "R1": "P1_PhlF", "R2": "S2_SrpR", "R3": "B1_BM3R1" },
  "edges": [["R3", "R1"], ["R1", "R2"], ["R2", "R3"]],
  "times": [0.0, 15.0, "...", 1800.0],          // 121 points
  "ode_series": {
    "ideal": {
      "label": "Ideal (no burden)",
      "host": { /* HostConfig */ },
      "nodes": { "R1": [/* 121 floats */], "R2": [], "R3": [] },
      "oscillation": {
        "status": "SUSTAINED_OSCILLATION",      // "SUSTAINED_OSCILLATION" | "DAMPED_OSCILLATION" | "STEADY_LOCKED"
        "peak_count": 5,
        "mean_period": 254.5,
        "mean_amplitude": 3.5256,
        "min_amplitude_ratio": 0.9999,
        "amplitude_ratios": [],
        "peak_times": [],
        "peak_values": []
      }
    },
    "rc_moderate": { /* same shape */ },
    "rc_high": { /* same shape */ }
  }
}
```

## 3. Natural Network Preset (`regulondb_ffl.json`)

```jsonc
{
  "schema_version": "cytoeda.precomputed/1",
  "preset_id": "regulondb_ffl",
  "case_code": "EXT_B",
  "kind": "natural_network",
  "data_origin": "curated_record",
  "global_summary": {
    "ffl_total": 2738,
    "class_counts": { "C-FFL": 1581, "I-FFL": 1157 },
    "subtype_counts": { "C1-FFL": 566, "...": 0 },
    "autoregulation_count": 0,
    "two_node_cycle_count": 0
  },
  "featured_ffls": { "crp_arac": [ /* {x, y, z, signs, motif_class, subtype, evidence} */ ], "fnr_arca": [] },
  "subnetwork": {
    "seeds": ["arac", "crp"],
    "hops": 1,
    "nodes": [ { "id": "arac", "label": "AraC", "hop": 0, "is_seed": true } ],
    "edges": [ { "tf_name": "CRP", "target_gene": "araC", "effect": "+", "evidence_level": "Confirmed" } ]
  }
}
```
