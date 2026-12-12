"""CytoEDA Biological Database ETL Pipeline.

Downloads and verifies pinned versions of:
  1. MIT Cello Eco1C1G1T1.UCF.json (CIDARLAB/Cello-UCF v1, pinned commit SHA)
  2. RegulonDB E. coli K-12 TF-Gene Regulatory Network (NetworkRegulatorGene, saved as network_tf_gene.tsv)

Records SHA256 digests and per-field scientific provenance, then populates the
5 core biological tables + FTS5 index inside `backend/data/cytoeda.db`:
  - ucf_libraries
  - genetic_gates
  - gate_toxicity
  - regulondb_edges
  - regulondb_fts (FTS5)
  - experiment_runs

If network access is unavailable (or `--offline` is passed), falls back cleanly to
`backend/data/seed_parts.json` with `is_offline_seed = 1` and a minimal curated
offline RegulonDB seed so downstream modules remain functional and transparently labeled.
"""
from __future__ import annotations

import argparse
from contextlib import closing
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sqlite3
import ssl
from typing import Dict, List, Optional, Tuple
import urllib.request

try:
    import certifi
except ImportError:  # pragma: no cover
    certifi = None


ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = ROOT / "backend" / "data"
RAW_DIR = DATA_DIR / "raw"
DEFAULT_DB_PATH = DATA_DIR / "cytoeda.db"
SEED_PARTS_PATH = DATA_DIR / "seed_parts.json"

CELLO_COMMIT_SHA = "222827d30a28730404f0601d64f63436354fee9d"
CELLO_UCF_URL = (
    f"https://raw.githubusercontent.com/CIDARLAB/Cello-UCF/{CELLO_COMMIT_SHA}"
    "/files/v1/ucf/Eco/Eco1C1G1T1.UCF.json"
)
CELLO_CITATION = (
    "Nielsen A A K, Der B S, Shin J, et al. Genetic circuit design automation. "
    "Science, 2016, 352(6281): aac7341. DOI: 10.1126/science.aac7341; "
    f"CIDARLAB/Cello-UCF@{CELLO_COMMIT_SHA[:12]}"
)

REGULONDB_GRAPHQL_URL = "https://regulondb.ccg.unam.mx/graphql"
REGULONDB_DATASET_NAME = "NetworkRegulatorGene"
REGULONDB_CITATION = (
    "Salgado H, Gama-Castro S, Lara P, et al. RegulonDB v12.0+: a comprehensive resource "
    "of transcriptional regulation in E. coli K-12. Nucleic Acids Research, 2024; "
    "https://regulondb.ccg.unam.mx/"
)

# Model assumption constants (explicitly tagged `model_assumption` in provenance_json)
C_BASE = 2.0
ALPHA_TOX = 12.0
GAMMA_DEFAULT = 0.020

CONFIDENCE_MAP = {
    "C": "Confirmed",
    "S": "Strong",
    "W": "Weak",
}

# Minimal offline fallback E. coli K-12 regulatory seed (only used when RegulonDB is unreachable)
OFFLINE_REGULONDB_SEED: List[Tuple[str, str, str, str, str]] = [
    ("CRP", "araC", "+", "Confirmed", "arabinose_catabolism"),
    ("CRP", "araB", "+", "Confirmed", "araBAD_operon"),
    ("CRP", "araA", "+", "Confirmed", "araBAD_operon"),
    ("CRP", "araD", "+", "Confirmed", "araBAD_operon"),
    ("AraC", "araB", "+", "Confirmed", "araBAD_operon"),
    ("AraC", "araA", "+", "Confirmed", "araBAD_operon"),
    ("AraC", "araD", "+", "Confirmed", "araBAD_operon"),
    ("AraC", "araC", "-", "Confirmed", "arabinose_autoregulation"),
    ("CRP", "lacZ", "+", "Confirmed", "lacZYA_operon"),
    ("LacI", "lacZ", "-", "Confirmed", "lacZYA_operon"),
    ("CRP", "galE", "+", "Strong", "galETKM_operon"),
    ("GalS", "galE", "-", "Strong", "galETKM_operon"),
    ("CRP", "galS", "+", "Strong", "galactose_catabolism"),
    ("FNR", "arcA", "+", "Strong", "anaerobic_respiration"),
    ("FNR", "narG", "+", "Confirmed", "narGHJI_operon"),
    ("ArcA", "narG", "-", "Strong", "narGHJI_operon"),
    ("FNR", "fnr", "-", "Confirmed", "fnr_autoregulation"),
    ("ArcA", "arcA", "+", "Strong", "arcA_autoregulation"),
    ("CRP", "fis", "+", "Strong", "global_regulator"),
    ("Fis", "crp", "-", "Strong", "global_regulator"),
    ("OmpR", "ompF", "+-", "Confirmed", "osmolarity_response"),
    ("OmpR", "ompC", "+", "Confirmed", "osmolarity_response"),
]

BIO_SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

DROP TABLE IF EXISTS regulondb_fts;
DROP TABLE IF EXISTS gate_toxicity;
DROP TABLE IF EXISTS genetic_gates;
DROP TABLE IF EXISTS ucf_libraries;
DROP TABLE IF EXISTS regulondb_edges;
DROP TABLE IF EXISTS experiment_runs;

CREATE TABLE ucf_libraries (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    ucf_version TEXT NOT NULL,
    organism TEXT NOT NULL,
    source_citation TEXT NOT NULL,
    source_url TEXT,
    file_sha256 TEXT NOT NULL,
    is_offline_seed INTEGER NOT NULL DEFAULT 0,
    imported_at TEXT NOT NULL
);

CREATE TABLE genetic_gates (
    gate_id TEXT PRIMARY KEY,
    library_id TEXT NOT NULL REFERENCES ucf_libraries(id),
    group_name TEXT NOT NULL,
    gate_type TEXT NOT NULL,
    ymax REAL NOT NULL,
    ymin REAL NOT NULL,
    k_val REAL NOT NULL,
    n_hill REAL NOT NULL,
    burden_weight_c REAL NOT NULL,
    gamma_default REAL NOT NULL,
    provenance_json TEXT NOT NULL
);

CREATE TABLE gate_toxicity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    gate_id TEXT NOT NULL REFERENCES genetic_gates(gate_id),
    input_rpu REAL NOT NULL,
    relative_growth REAL NOT NULL
);

CREATE TABLE regulondb_edges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tf_name TEXT NOT NULL,
    target_gene TEXT NOT NULL,
    effect TEXT NOT NULL,
    evidence_level TEXT,
    operon_or_pathway TEXT,
    source_version TEXT NOT NULL
);

CREATE VIRTUAL TABLE regulondb_fts USING fts5(
    tf_name, target_gene, operon_or_pathway,
    content='regulondb_edges', content_rowid='id'
);

CREATE TABLE experiment_runs (
    run_id TEXT PRIMARY KEY,
    experiment_type TEXT NOT NULL,
    config_json TEXT NOT NULL,
    master_seed INTEGER NOT NULL,
    env_versions_json TEXT NOT NULL,
    summary_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
"""


def sha256_bytes(payload: bytes) -> str:
    return hashlib.sha256(payload).hexdigest()


def _ssl_context() -> ssl.SSLContext:
    if certifi is not None:
        return ssl.create_default_context(cafile=certifi.where())
    return ssl.create_default_context()


def fetch_cello_ucf(raw_dir: Path, *, offline: bool = False) -> Tuple[dict, List[dict], List[Tuple[str, float, float]]]:
    """Fetch & parse MIT Cello Eco1C1G1T1.UCF.json, or fall back to seed_parts.json."""
    raw_dir.mkdir(parents=True, exist_ok=True)
    ucf_path = raw_dir / "Eco1C1G1T1.UCF.json"
    raw_bytes: Optional[bytes] = None
    used_offline = offline

    if not offline:
        try:
            req = urllib.request.Request(CELLO_UCF_URL, headers={"User-Agent": "CytoEDA-ETL/1.0"})
            with urllib.request.urlopen(req, timeout=25, context=_ssl_context()) as resp:
                raw_bytes = resp.read()
            ucf_path.write_bytes(raw_bytes)
        except Exception:
            if ucf_path.exists():
                raw_bytes = ucf_path.read_bytes()
            else:
                used_offline = True

    if not used_offline and raw_bytes is not None:
        digest = sha256_bytes(raw_bytes)
        records = json.loads(raw_bytes.decode("utf-8"))
        header = next((r for r in records if r.get("collection") == "header"), {})
        gates_raw = {r["gate_name"]: r for r in records if r.get("collection") == "gates"}
        rfs_raw = {
            r["gate_name"]: {p["name"]: float(p["value"]) for p in r.get("parameters", [])}
            for r in records
            if r.get("collection") == "response_functions"
        }
        tox_raw = {r["gate_name"]: r for r in records if r.get("collection") == "gate_toxicity"}

        lib_id = f"cello_{header.get('version', 'Eco1C1G1T1')}_v1"
        library = {
            "id": lib_id,
            "name": "MIT Cello Eco1C1G1T1 Orthogonal Repressor Library",
            "ucf_version": f"{header.get('version', 'Eco1C1G1T1')}@{CELLO_COMMIT_SHA[:12]}",
            "organism": header.get("organism", "Escherichia coli NEB 10-beta"),
            "source_citation": CELLO_CITATION,
            "source_url": CELLO_UCF_URL,
            "file_sha256": digest,
            "is_offline_seed": 0,
            "imported_at": datetime.now(timezone.utc).isoformat(),
        }

        gates_rows: List[dict] = []
        tox_rows: List[Tuple[str, float, float]] = []

        for gate_name in sorted(gates_raw):
            g = gates_raw[gate_name]
            rf = rfs_raw.get(gate_name)
            if not rf:
                continue
            tx = tox_raw.get(gate_name, {})
            inputs = tx.get("input", [])
            growths = tx.get("growth", [])
            min_growth = min(float(v) for v in growths) if growths else 1.0
            clamped_min_g = max(0.05, min(1.0, min_growth))
            burden_c = round(C_BASE + ALPHA_TOX * max(0.0, 1.0 - clamped_min_g), 4)

            provenance = {
                "ymax": {"source": "fitted_from_ucf", "ucf_collection": "response_functions", "unit": "RPU"},
                "ymin": {"source": "fitted_from_ucf", "ucf_collection": "response_functions", "unit": "RPU"},
                "k_val": {"source": "fitted_from_ucf", "ucf_collection": "response_functions", "unit": "RPU"},
                "n_hill": {"source": "fitted_from_ucf", "ucf_collection": "response_functions", "unit": "dimensionless"},
                "gate_toxicity": {"source": "raw_observation", "ucf_collection": "gate_toxicity", "fields": ["input", "growth"]},
                "burden_weight_c": {
                    "source": "model_assumption",
                    "formula": f"c = {C_BASE} + {ALPHA_TOX} * (1 - clamp(min_growth, 0.05, 1.0))",
                    "min_growth_observed": round(min_growth, 4),
                },
                "gamma_default": {"source": "model_assumption", "value": GAMMA_DEFAULT, "unit": "min^-1"},
            }
            gates_rows.append(
                {
                    "gate_id": gate_name,
                    "library_id": lib_id,
                    "group_name": str(g.get("group_name") or g.get("regulator")),
                    "gate_type": str(g.get("gate_type", "NOR")),
                    "ymax": float(rf["ymax"]),
                    "ymin": float(rf["ymin"]),
                    "k_val": float(rf["K"]),
                    "n_hill": float(rf["n"]),
                    "burden_weight_c": burden_c,
                    "gamma_default": GAMMA_DEFAULT,
                    "provenance_json": json.dumps(provenance, ensure_ascii=False),
                }
            )
            for inp, gr in zip(inputs, growths):
                tox_rows.append((gate_name, float(inp), float(gr)))

        return library, gates_rows, tox_rows

    # Offline fallback using seed_parts.json
    seed_bytes = SEED_PARTS_PATH.read_bytes()
    seed_data = json.loads(seed_bytes.decode("utf-8"))
    lib_id = str(seed_data.get("library_id", "std_nonlinear_catalog_v1"))
    library = {
        "id": lib_id,
        "name": "CytoEDA Offline Seed Catalog (Fallback)",
        "ucf_version": str(seed_data.get("version", "1.0-seed")),
        "organism": "Escherichia coli (offline seed)",
        "source_citation": "CytoEDA local offline seed_parts.json fallback (non-empirical teaching seed)",
        "source_url": None,
        "file_sha256": sha256_bytes(seed_bytes),
        "is_offline_seed": 1,
        "imported_at": datetime.now(timezone.utc).isoformat(),
    }
    gates_rows = []
    tox_rows = []
    for part in seed_data.get("parts", []):
        prov = dict(part.get("provenance", {}))
        prov["access"] = "offline_seed"
        gates_rows.append(
            {
                "gate_id": str(part["part_id"]),
                "library_id": lib_id,
                "group_name": str(part["group"]),
                "gate_type": str(part.get("gate_type", "NOR")),
                "ymax": float(part["ymax"]),
                "ymin": float(part["ymin"]),
                "k_val": float(part["k_val"]),
                "n_hill": float(part["n_hill"]),
                "burden_weight_c": float(part["c_weight"]),
                "gamma_default": float(part.get("gamma", GAMMA_DEFAULT)),
                "provenance_json": json.dumps(prov, ensure_ascii=False),
            }
        )
    return library, gates_rows, tox_rows


def _normalize_effect(raw_eff: str) -> Optional[str]:
    val = raw_eff.strip()
    if val in ("+", "-"):
        return val
    if val in ("+-", "+/-", "-/+", "dual"):
        return "+-"
    return None


def fetch_regulondb(raw_dir: Path, *, offline: bool = False) -> Tuple[dict, List[Tuple[str, str, str, str, str, str]]]:
    """Fetch & parse RegulonDB TF-gene network TSV, or fall back to curated offline seed."""
    raw_dir.mkdir(parents=True, exist_ok=True)
    tsv_path = raw_dir / "network_tf_gene.tsv"
    meta_info: Dict[str, object] = {}
    tsv_text: Optional[str] = None
    used_offline = offline

    if not offline:
        try:
            query = (
                '{ getDataOfFile(fileName: "'
                + REGULONDB_DATASET_NAME
                + '") { _id fileName version rdbVersion license citation content } }'
            )
            req = urllib.request.Request(
                REGULONDB_GRAPHQL_URL,
                data=json.dumps({"query": query}).encode("utf-8"),
                headers={"Content-Type": "application/json", "User-Agent": "CytoEDA-ETL/1.0"},
            )
            with urllib.request.urlopen(req, timeout=30, context=_ssl_context()) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            file_obj = payload["data"]["getDataOfFile"]
            tsv_text = str(file_obj["content"])
            tsv_bytes = tsv_text.encode("utf-8")
            tsv_path.write_bytes(tsv_bytes)
            meta_info = {
                "dataset_id": file_obj.get("_id"),
                "file_name": file_obj.get("fileName"),
                "rdb_version": file_obj.get("rdbVersion", "unknown"),
                "file_sha256": sha256_bytes(tsv_bytes),
                "source_url": REGULONDB_GRAPHQL_URL,
                "is_offline_seed": 0,
            }
        except Exception:
            if tsv_path.exists():
                tsv_bytes = tsv_path.read_bytes()
                tsv_text = tsv_bytes.decode("utf-8", errors="replace")
                meta_info = {
                    "dataset_id": "cached_local",
                    "file_name": "network_tf_gene.tsv",
                    "rdb_version": "cached_local",
                    "file_sha256": sha256_bytes(tsv_bytes),
                    "source_url": REGULONDB_GRAPHQL_URL,
                    "is_offline_seed": 0,
                }
            else:
                used_offline = True

    edges: List[Tuple[str, str, str, str, str, str]] = []
    if not used_offline and tsv_text is not None:
        source_version = f"RegulonDB_{meta_info['rdb_version']}_{meta_info.get('dataset_id', 'TSV')}"
        seen = set()
        for line in tsv_text.splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith("#") or stripped.startswith("1)"):
                continue
            cols = line.split("\t")
            if len(cols) < 6:
                continue
            # Handle both 7-col RegulonDB 14.x NetworkRegulatorGene.tsv and 6-col legacy network_tf_gene.txt
            if len(cols) >= 7:
                tf_name = cols[1].strip()
                reg_gene = cols[2].strip()
                target_gene = cols[4].strip()
                eff = _normalize_effect(cols[5])
                conf_raw = cols[6].strip()
                operon_or_pathway = f"regulator_gene:{reg_gene}" if reg_gene else f"id:{cols[0].strip()}"
            else:
                tf_name = cols[1].strip()
                target_gene = cols[3].strip()
                eff = _normalize_effect(cols[4])
                conf_raw = cols[5].strip()
                operon_or_pathway = f"id:{cols[0].strip()}"

            if not tf_name or not target_gene or eff is None:
                continue
            evidence = CONFIDENCE_MAP.get(conf_raw, conf_raw or "Unknown")
            dedup_key = (tf_name, target_gene, eff)
            if dedup_key in seen:
                continue
            seen.add(dedup_key)
            edges.append((tf_name, target_gene, eff, evidence, operon_or_pathway, source_version))
        meta_info["edge_count"] = len(edges)
        meta_info["source_version"] = source_version
        return meta_info, edges

    # Offline curated fallback
    source_version = "offline_seed_ecoli_k12_v1"
    for tf, tg, eff, ev, pathw in OFFLINE_REGULONDB_SEED:
        edges.append((tf, tg, eff, ev, pathw, source_version))
    seed_blob = json.dumps(OFFLINE_REGULONDB_SEED, sort_keys=True).encode("utf-8")
    meta_info = {
        "dataset_id": "offline_seed",
        "file_name": "offline_seed",
        "rdb_version": source_version,
        "file_sha256": sha256_bytes(seed_blob),
        "source_url": None,
        "is_offline_seed": 1,
        "edge_count": len(edges),
        "source_version": source_version,
    }
    return meta_info, edges


def build_database(
    db_path: Path = DEFAULT_DB_PATH,
    raw_dir: Path = RAW_DIR,
    *,
    offline: bool = False,
) -> Dict[str, object]:
    """Run full ETL and write biological tables into SQLite `db_path`."""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    library, gates_rows, tox_rows = fetch_cello_ucf(raw_dir, offline=offline)
    rdb_meta, rdb_edges = fetch_regulondb(raw_dir, offline=offline)

    with closing(sqlite3.connect(db_path)) as conn:
        conn.executescript(BIO_SCHEMA_SQL)
        with conn:
            conn.execute(
                """
                INSERT INTO ucf_libraries (
                    id, name, ucf_version, organism, source_citation,
                    source_url, file_sha256, is_offline_seed, imported_at
                ) VALUES (
                    :id, :name, :ucf_version, :organism, :source_citation,
                    :source_url, :file_sha256, :is_offline_seed, :imported_at
                )
                """,
                library,
            )
            conn.executemany(
                """
                INSERT INTO genetic_gates (
                    gate_id, library_id, group_name, gate_type,
                    ymax, ymin, k_val, n_hill,
                    burden_weight_c, gamma_default, provenance_json
                ) VALUES (
                    :gate_id, :library_id, :group_name, :gate_type,
                    :ymax, :ymin, :k_val, :n_hill,
                    :burden_weight_c, :gamma_default, :provenance_json
                )
                """,
                gates_rows,
            )
            conn.executemany(
                """
                INSERT INTO gate_toxicity (gate_id, input_rpu, relative_growth)
                VALUES (?, ?, ?)
                """,
                tox_rows,
            )
            conn.executemany(
                """
                INSERT INTO regulondb_edges (
                    tf_name, target_gene, effect, evidence_level,
                    operon_or_pathway, source_version
                ) VALUES (?, ?, ?, ?, ?, ?)
                """,
                rdb_edges,
            )
            conn.execute("INSERT INTO regulondb_fts(regulondb_fts) VALUES('rebuild')")

        integrity = conn.execute("PRAGMA integrity_check").fetchone()[0]
        fk_errors = conn.execute("PRAGMA foreign_key_check").fetchall()
        if integrity != "ok" or fk_errors:
            raise RuntimeError(f"SQLite verification failed: integrity={integrity}, fk={fk_errors}")

    manifest = {
        "built_at": datetime.now(timezone.utc).isoformat(),
        "db_path": str(db_path),
        "cello_ucf": library,
        "cello_gate_count": len(gates_rows),
        "cello_toxicity_points": len(tox_rows),
        "regulondb": rdb_meta,
    }
    raw_dir.mkdir(parents=True, exist_ok=True)
    (raw_dir / "etl_manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    return manifest


def load_ucf_parts_from_db(db_path: Path = DEFAULT_DB_PATH) -> Tuple[dict, List[dict]]:
    """Helper for benchmarks & tests to read the active UCF library + gate catalog from SQLite."""
    with closing(sqlite3.connect(db_path.resolve().as_uri() + "?mode=ro", uri=True)) as conn:
        conn.row_factory = sqlite3.Row
        lib = dict(conn.execute("SELECT * FROM ucf_libraries ORDER BY imported_at DESC LIMIT 1").fetchone())
        rows = conn.execute(
            """
            SELECT gate_id, group_name, gate_type, ymax, ymin, k_val, n_hill,
                   burden_weight_c, gamma_default, provenance_json
            FROM genetic_gates
            WHERE library_id = ?
            ORDER BY gate_id
            """,
            (lib["id"],),
        ).fetchall()
    parts = [
        {
            "part_id": r["gate_id"],
            "group": r["group_name"],
            "gate_type": r["gate_type"],
            "ymax": float(r["ymax"]),
            "ymin": float(r["ymin"]),
            "k_val": float(r["k_val"]),
            "n_hill": float(r["n_hill"]),
            "c_weight": float(r["burden_weight_c"]),
            "gamma": float(r["gamma_default"]),
            "provenance": json.loads(r["provenance_json"]),
        }
        for r in rows
    ]
    return lib, parts


def main() -> None:
    parser = argparse.ArgumentParser(description="Build CytoEDA SQLite biological database.")
    parser.add_argument("--db", type=Path, default=DEFAULT_DB_PATH)
    parser.add_argument("--raw-dir", type=Path, default=RAW_DIR)
    parser.add_argument("--offline", action="store_true", help="Force offline seed fallback mode.")
    args = parser.parse_args()
    summary = build_database(db_path=args.db, raw_dir=args.raw_dir, offline=args.offline)
    print(json.dumps(summary, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
