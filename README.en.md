# CytoEDA · Synthetic Biology Genetic Circuit EDA Workbench

> **Synthetic Biology Circuit EDA & Stochastic Dynamics Workbench**  
> Live Demo: **[https://cytoeda.fates.cloud/](https://cytoeda.fates.cloud/)** · Version: `v0.8.1` · License: [MIT License](LICENSE) · Language: [简体中文](README.md) | **English**

**CytoEDA** is a full-stack open-source Electronic Design Automation (Bio-EDA) workbench for synthetic biology genetic logic circuits. It unifies **2–3 variable Boolean logic synthesis → interactive CAD circuit editing → MIT Cello UCF orthogonal repressor allocation → host-resource-constrained nonlinear ODE & exact PCG64 Gillespie SSA simulation → bottleneck sensitivity diagnostics & SBOL/GenBank blueprints**, together with live interactive browsers for the **Repressilator 3-repressor cyclic oscillator** and the **RegulonDB *E. coli* K-12 natural transcriptional regulatory network**.

![CytoEDA Main Workbench and Live 2D Parameter Sweep](docs/assets/workbench-main.png)

---

## Core Capabilities

### 1. Boolean Synthesis & Interactive Genetic Circuit CAD Canvas
- **272 Canonical 2–3 Variable Boolean Functions**: Built-in minimum-depth `NOT / NOR` synthesizer supporting `!`, `&`, `^`, `|` expressions and presets (`OR`, `NOR`, `XOR`, `Majority`, `MUX`, `XNOR`, `3-Parity`), mapping digital specifications to acyclic transcriptional repressor DAGs with tandem-promoter input summation.
- **Fluid CAD Interactions**: Output-port **drag-to-wire with live preview & snap**, **single-click wire disconnect**, **double-click input flip (`0 ↔ 1`)**, **double-click gate to open the Biophysical Inspector**, floating `+ NOT / + NOR / Delete` controls, DAG cycle guard, and 50-step `Ctrl+Z / Ctrl+Y` undo/redo.

### 2. Real MIT Cello UCF Parts Library & Single-Gate Biophysical Inspector
- Bundles `Eco1C1G1T1.UCF.json` (**12 orthogonal repressor families, 20 real transcriptional gates, and 240 measured cytotoxicity growth curve points**) inside `backend/data/cytoeda.db` with four-tier field-level provenance (`raw_observation`, `curated_record`, `fitted_from_ucf`, `model_assumption`) and SHA-256 verification.
- Supports **automated orthogonal technology mapping** across three fair-ablation strategies (`baseline_greedy`, `ideal_sa`, `resource_aware_sa`) and **manual gate swapping** with real-time repressor family conflict alerts.
- Renders live overlaid **Hill transfer curves $y(x)$ + cytotoxicity growth curves**, and enables per-gate overrides of $y_{\max}, y_{\min}, K, n, c_i, \gamma$ to simulate wet-lab promoter/RBS tuning.

![Single-Gate Biophysical Inspector and Parameter Overrides](docs/assets/workbench-gate-inspector.png)

### 3. Open-Ended Kinetic Controls, Live ODE & Numba-Accelerated Exact SSA
- **Full Kinetic Freedom**: Built-in host media presets (`LB Rich`, `M9 Glucose`, `M9 Glycerol`, `Stationary Stress`) and inducer sensor presets (`pTac/IPTG`, `pTet/aTc`, `pBAD/Ara`, `pLuxStar/AHL`), exposing `L_bg`, `c_scale`, `μ_max`, `β`, `Ω`, `N`, `T_end`, `θ_low / θ_high`, `In_LOW / In_HIGH`, and `Seed`.
- **Dual-Track Simulation Engines**:
  - **Deterministic ODE**: SciPy `RK45 → BDF → Radau` automatic stiff-solver fallback with non-negative clipping.
  - **Stochastic SSA**: Numba `@njit(cache=True)` dependency-graph incremental Gillespie SSA driven by independent `SeedSequence` + `PCG64` streams, delivering `N = 200` replicates in under 1 second on a 2-vCPU server.
  - **Linked Oscilloscope & Valid-Only Histograms**: Displays deterministic ODE trajectories, 15 representative SSA trajectories, the independent **SSA ensemble mean curve**, steady-state window, and strictly **valid-only** steady-state histograms (explicitly separating `NON_STEADY` replicates and reporting two-sided 95% Wilson confidence intervals).

### 4. Live 2D Robustness Sweeps, Bottleneck Sensitivity & SBOL Blueprints
- **Custom 2D Parameter Sweeps (`POST /api/v1/sweep`)**: Run live `5×5 ~ 11×11` sweeps over `L_bg × c_scale` or `μ_max × c_scale` on any custom circuit; click any grid cell to inspect failing inputs and load that parameter point directly into the live oscilloscope and truth matrix.
- **Bottleneck & Sensitivity Diagnostics (`POST /api/v1/diagnose`)**: Computes multiplicative **cell growth viability** ($\Pi g_i$) from MIT Cello `gate_toxicity`, per-gate resource load shares, operating regimes, and **±25% normalized log-sensitivity rankings**, alongside linear **SBOL 3** / **GenBank** construct blueprints and **Parts BOM CSV** export.

| Live Custom 2D Robustness Sweep | Bottleneck Sensitivity & SBOL Blueprint |
|---|---|
| ![Custom 2D Sweep](docs/assets/workbench-custom-sweep.png) | ![Bottleneck Diagnostics & SBOL](docs/assets/workbench-diagnose-sbol.png) |

### 5. Extended Dynamics & Live *E. coli* K-12 Natural Network Explorer
- **Extension A · Repressilator Oscillator (`POST /api/v1/repressilator`)**: Swap any 3 orthogonal repressors, vary host burden, growth rate, and two-stage mRNA delay, and visualize real-time time-series waveforms, cyclic topology, peak-ratio oscillation criteria, and the **R1–R2 phase-plane limit cycle**.
- **Extension B · RegulonDB K-12 Natural Network (`GET /api/v1/regulon/subnetwork`)**: Built on RegulonDB v14.5.1 (**6,987 TF–gene edges, 316 TFs, 2,759 target genes**) with SQLite FTS5 full-text search; query any TF/gene (e.g., `Fur`, `Fis`, `MarA`, `LexA`, `CRP,AraC`) to extract 1/2-hop subnetworks, classify all 8 feed-forward loop motifs (`C1–C4`, `I1–I4`), and highlight autoregulatory / two-node feedback loops.

| Live Repressilator & Phase-Plane Limit Cycle | Live RegulonDB K-12 Subnetwork Explorer |
|---|---|
| ![Repressilator](docs/assets/workbench-repressilator.png) | ![RegulonDB](docs/assets/workbench-regulondb.png) |

### 6. Reproducible Exports, Multilingual UI (5 Languages) & Offline Mode
- **Full-Scene Permalinks (`#logic=...`)**: Encode and restore the complete circuit graph, part assignments, parameters, time cursor, active tab, heatmap strategy, and selected grid cell in a single URL.
- **Research-Grade Exports**: Simulation verdict CSV (with provenance, UCF version, valid counts, failure rates, and 95% Wilson CIs), re-importable full run configuration JSON (`cytoeda.run/1`), SBOL 3 JSON-LD, GenBank `.gb`, Parts BOM CSV, and 300 DPI SVG / 2× & 3× PNG charts.
- **Internationalization & Offline Fallback**: Full support for Simplified Chinese, English, Français, Español, and العربية (RTL); includes built-in interactive **User Guide** and **About** pages, single-file offline HTML bundle (`dist/CytoEDA.html`), and graceful offline degradation when no backend is reachable.

---

## Mathematical Model Overview

For each transcriptional repressor gate $i$ with tandem-promoter input sum $x_{\text{in},i} = \sum_{u \to i} x_u$, the ideal Hill synthesis drive is:

$$s_i(x) = (\gamma_i + \mu_{\max}) \left(y_{\min,i} + \frac{y_{\max,i} - y_{\min,i}}{1 + (x_{\text{in},i}/K_i)^{n_i}}\right)$$

Host resource competition and growth-mediated dilution coupling:

$$L_{\text{int}} = \sum_{i} c_{\text{scale}}\, c_i\, s_i, \qquad \mu(L) = \frac{\mu_{\max}}{1 + \beta (L_{\text{bg}} + L_{\text{int}})}$$

Drift-matched Gillespie SSA birth–death propensities at copy-number scaling factor $\Omega$:

$$a_{\text{birth},i} = \Omega \frac{s_i}{1 + L_{\text{int}}}, \qquad a_{\text{death},i} = (\gamma_i + \mu(L)) X_i$$

---

## Quick Start (Run from Source)

Prerequisites: **Node.js ≥ 20 (24 recommended)** and **Python ≥ 3.12**.

### 1. Install Frontend Dependencies & Build

```bash
npm ci
npm run build
```

Production assets are emitted to `dist/`, alongside the self-contained offline bundle `dist/CytoEDA.html` and SHA-256 manifest `dist/release.json`.

### 2. Start the Real-Time Compute Backend (FastAPI + Numba)

```bash
python -m venv .venv
# Linux / macOS: source .venv/bin/activate
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
python -m pip install -r backend/requirements.txt
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --workers 1
```

### 3. Start the Frontend Dev Server (proxies `/api` to `127.0.0.1:8000`)

```bash
npm run dev
```

Open `http://127.0.0.1:5173/` in your browser for the full interactive frontend + live compute backend.

---

## Backend API Endpoints

| Endpoint | Description |
|---|---|
| `GET /api/v1/health` | Health probe, SQLite integrity digest, task counts, and process RSS memory |
| `GET /api/v1/parts` | MIT Cello 20 gates, 240 cytotoxicity rows, and host media / sensor presets |
| `POST /api/v1/simulate` | Live ODE + PCG64 Numba SSA for arbitrary circuits (with `node_overrides` & custom input RPU) |
| `POST /api/v1/allocate` | Orthogonal UCF technology mapping (`baseline_greedy` / `ideal_sa` / `resource_aware_sa`) |
| `POST /api/v1/sweep` | Live 2D parameter robustness sweep (`L_bg × c_scale` / `μ_max × c_scale`) |
| `POST /api/v1/diagnose` | Per-gate load share, multiplicative cytotoxicity viability, ±25% sensitivity & SBOL BOM |
| `POST /api/v1/repressilator` | Live 3-repressor cyclic oscillator ODE simulation, peak audit, and phase plane |
| `GET /api/v1/regulon/subnetwork` | RegulonDB K-12 FTS5 subnetwork query, FFL classification, and feedback-cycle detection |
| `GET /api/v1/precomputed/{preset}.json` | Read-only precomputed snapshots (`nor`, `or`, `xor`, `repressilator`, `regulondb_ffl`) |

---

## Testing, Benchmark Reproduction & ETL

```bash
# Frontend logic, i18n, and data-contract unit tests (25 checks)
npm test

# Backend ODE/SSA physics, Pydantic guardrails, and API tests (64 checks)
python -m pytest -q

# End-to-end Playwright UI regression suites (requires playwright + chromium)
python tests/redesign_ui.py
python tests/review_audit_ui.py
python tests/workbench_v2_ui.py

# (Optional) Re-fetch MIT Cello UCF & RegulonDB and rebuild cytoeda.db
python backend/etl/fetch_and_build_db.py

# (Optional) Re-run all paper benchmarks (N=200) and export 300 DPI PNG/SVG figures
python science/run_benchmarks.py
```

---

## Project Structure

```text
CytoEDA/
├── src/                        # React 19 frontend (WorkbenchShell, LogicCanvas, AnalyzerDeck, GateInspector, ExtensionsView, DocsViews)
├── public/                     # Vector & multi-size Favicon suite, Open Graph cover
├── backend/
│   ├── api/compute.py          # Real-time simulate, allocate, sweep, diagnose, repressilator & RegulonDB routes
│   ├── core/                   # Nonlinear ODE, Numba SSA, SA allocator, sensitivity diagnostics, Repressilator, RegulonDB analyzer
│   ├── etl/                    # MIT Cello UCF & RegulonDB SQLite (FTS5) ETL script
│   ├── data/                   # cytoeda.db, logic.db, seed_parts.json & precomputed/ snapshots
│   └── main.py                 # FastAPI entrypoint (2C2G ProcessPoolExecutor & Semaphore guardrails)
├── science/                    # Benchmark runner & 300 DPI publication figures (fig1–fig5)
├── deploy/                     # Linux systemd / Nginx configs & release manifest generator
├── tests/                      # Node unit tests, pytest backend suite & Playwright E2E scripts
└── PRECOMPUTED_SCHEMA.md       # Shared schema contract for precomputed snapshots & live simulation
```

---

## License & Data Attribution

- Source code is released under the [MIT License](LICENSE); citation metadata is provided in [CITATION.cff](CITATION.cff).
- Third-party biological data sources, versions, SHA-256 digests, and redistribution notices are documented in [THIRD_PARTY_DATA.md](THIRD_PARTY_DATA.md) and [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) (MIT Cello `Eco1C1G1T1.UCF.json`; RegulonDB `v14.5.1`).
- Single-server Linux deployment and HTTPS configuration instructions are available in [deploy/README.md](deploy/README.md).
