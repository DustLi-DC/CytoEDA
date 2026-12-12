"""RegulonDB natural regulatory network extractor and motif detector (Extension B).

Provides read-only FTS5 search, 1-hop / 2-hop subnetwork extraction,
Feed-Forward Loop (C-FFL / I-FFL) classification, and feedback loop detection
from the local SQLite database (`backend/data/cytoeda.db`).
"""
from __future__ import annotations

from collections import deque
from contextlib import closing
from pathlib import Path
import re
import sqlite3
from typing import Dict, Iterable, List, Optional, Sequence, Set, Tuple


_SIGN_MAP = {"+": 1, "-": -1}
_CFFL_SUBTYPES = {
    (1, 1, 1): "C1-FFL",
    (-1, -1, 1): "C2-FFL",
    (1, -1, -1): "C3-FFL",
    (-1, 1, -1): "C4-FFL",
}
_IFFL_SUBTYPES = {
    (1, 1, -1): "I1-FFL",
    (-1, -1, -1): "I2-FFL",
    (1, -1, 1): "I3-FFL",
    (-1, 1, 1): "I4-FFL",
}


def _canonical_node(name: str) -> str:
    """Case-insensitive canonical identifier aligning TF names (e.g. AraC) with gene names (araC)."""
    return name.strip().lower()


def _sanitize_fts_query(query: str) -> str:
    tokens = re.findall(r"[A-Za-z0-9_+-]+", query.strip())
    if not tokens:
        return ""
    return " AND ".join(f'"{tok}"*' for tok in tokens)


def _open_readonly(db_path: Path | str) -> sqlite3.Connection:
    path = Path(db_path).resolve()
    conn = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    return conn


def search_regulondb(
    db_path: Path | str,
    query: str,
    *,
    limit: int = 50,
) -> List[Dict[str, object]]:
    """Full-text search over `regulondb_fts` joined with `regulondb_edges`."""
    fts_expr = _sanitize_fts_query(query)
    if not fts_expr:
        return []
    with closing(_open_readonly(db_path)) as conn:
        rows = conn.execute(
            """
            SELECT e.id, e.tf_name, e.target_gene, e.effect,
                   e.evidence_level, e.operon_or_pathway, e.source_version
            FROM regulondb_fts f
            JOIN regulondb_edges e ON e.id = f.rowid
            WHERE regulondb_fts MATCH ?
            ORDER BY e.id
            LIMIT ?
            """,
            (fts_expr, int(limit)),
        ).fetchall()
    return [dict(r) for r in rows]


def load_all_edges(
    db_path: Path | str,
    *,
    min_confidence: Optional[Sequence[str]] = None,
) -> List[Dict[str, object]]:
    """Load regulatory edges from `regulondb_edges`, optionally filtered by confidence level."""
    with closing(_open_readonly(db_path)) as conn:
        if min_confidence:
            placeholders = ",".join("?" for _ in min_confidence)
            rows = conn.execute(
                f"""
                SELECT id, tf_name, target_gene, effect, evidence_level,
                       operon_or_pathway, source_version
                FROM regulondb_edges
                WHERE evidence_level IN ({placeholders})
                ORDER BY id
                """,
                tuple(min_confidence),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT id, tf_name, target_gene, effect, evidence_level,
                       operon_or_pathway, source_version
                FROM regulondb_edges
                ORDER BY id
                """
            ).fetchall()
    return [dict(r) for r in rows]


def extract_subnetwork(
    db_path: Path | str,
    seed_nodes: Iterable[str],
    *,
    hops: int = 2,
    direction: str = "both",
    max_edges: int = 250,
    edges_cache: Optional[List[Dict[str, object]]] = None,
) -> Dict[str, object]:
    """Extract a 1-hop or 2-hop natural regulatory subnetwork around `seed_nodes`."""
    if hops not in (1, 2):
        raise ValueError("hops must be 1 or 2")
    if direction not in ("out", "in", "both"):
        raise ValueError("direction must be 'out', 'in', or 'both'")

    all_edges = edges_cache if edges_cache is not None else load_all_edges(db_path)
    out_adj: Dict[str, List[Dict[str, object]]] = {}
    in_adj: Dict[str, List[Dict[str, object]]] = {}
    display_label: Dict[str, str] = {}

    for e in all_edges:
        u = _canonical_node(str(e["tf_name"]))
        v = _canonical_node(str(e["target_gene"]))
        display_label.setdefault(u, str(e["tf_name"]))
        display_label.setdefault(v, str(e["target_gene"]))
        out_adj.setdefault(u, []).append(e)
        in_adj.setdefault(v, []).append(e)

    seeds = [_canonical_node(s) for s in seed_nodes if s and s.strip()]
    visited: Dict[str, int] = {s: 0 for s in seeds}
    queue: deque[str] = deque(seeds)

    while queue:
        cur = queue.popleft()
        depth = visited[cur]
        if depth >= hops:
            continue
        neighbors: List[str] = []
        if direction in ("out", "both"):
            for e in out_adj.get(cur, ()):
                neighbors.append(_canonical_node(str(e["target_gene"])))
        if direction in ("in", "both"):
            for e in in_adj.get(cur, ()):
                neighbors.append(_canonical_node(str(e["tf_name"])))
        for nb in neighbors:
            if nb not in visited:
                visited[nb] = depth + 1
                queue.append(nb)

    candidate_edges: List[Tuple[int, int, Dict[str, object]]] = []
    seen_pairs: Set[Tuple[str, str, str]] = set()
    for e in all_edges:
        u = _canonical_node(str(e["tf_name"]))
        v = _canonical_node(str(e["target_gene"]))
        if u in visited and v in visited:
            key = (u, v, str(e["effect"]))
            if key not in seen_pairs:
                seen_pairs.add(key)
                # Prioritize edges connecting seeds directly and lower-hop neighbors
                priority = visited[u] + visited[v]
                seed_bonus = 0 if (u in seeds or v in seeds) else 1
                candidate_edges.append((priority, seed_bonus, e))

    candidate_edges.sort(key=lambda item: (item[0], item[1], int(item[2]["id"])))
    truncated = len(candidate_edges) > max_edges
    selected_edges = [item[2] for item in candidate_edges[:max_edges]]

    node_set: Set[str] = set()
    for e in selected_edges:
        node_set.add(_canonical_node(str(e["tf_name"])))
        node_set.add(_canonical_node(str(e["target_gene"])))
    for s in seeds:
        node_set.add(s)

    nodes = [
        {
            "id": nid,
            "label": display_label.get(nid, nid),
            "hop": visited.get(nid, 0),
            "is_seed": nid in seeds,
        }
        for nid in sorted(node_set)
    ]

    return {
        "seeds": seeds,
        "hops": hops,
        "direction": direction,
        "nodes": nodes,
        "edges": selected_edges,
        "truncated": truncated,
    }


def detect_ffls(edges: Sequence[Dict[str, object]]) -> List[Dict[str, object]]:
    """Detect all Feed-Forward Loops (X -> Y, Y -> Z, X -> Z) and classify C-FFL / I-FFL."""
    edge_map: Dict[Tuple[str, str], Dict[str, object]] = {}
    out_map: Dict[str, Set[str]] = {}
    labels: Dict[str, str] = {}

    for e in edges:
        u = _canonical_node(str(e["tf_name"]))
        v = _canonical_node(str(e["target_gene"]))
        if u == v:
            continue
        labels[u] = str(e["tf_name"])
        labels.setdefault(v, str(e["target_gene"]))
        edge_map[(u, v)] = e
        out_map.setdefault(u, set()).add(v)

    motifs: List[Dict[str, object]] = []
    for x in sorted(out_map):
        targets_x = out_map[x]
        for y in sorted(targets_x):
            targets_y = out_map.get(y)
            if not targets_y:
                continue
            shared_z = sorted((targets_x & targets_y) - {x, y})
            for z in shared_z:
                e_xy = edge_map[(x, y)]
                e_yz = edge_map[(y, z)]
                e_xz = edge_map[(x, z)]
                signs = (
                    str(e_xy["effect"]),
                    str(e_yz["effect"]),
                    str(e_xz["effect"]),
                )
                if all(s in _SIGN_MAP for s in signs):
                    s_tuple = (_SIGN_MAP[signs[0]], _SIGN_MAP[signs[1]], _SIGN_MAP[signs[2]])
                    if s_tuple in _CFFL_SUBTYPES:
                        motif_class = "C-FFL"
                        subtype = _CFFL_SUBTYPES[s_tuple]
                    else:
                        motif_class = "I-FFL"
                        subtype = _IFFL_SUBTYPES[s_tuple]
                else:
                    motif_class = "DUAL_FFL"
                    subtype = "DUAL-FFL"

                motifs.append(
                    {
                        "x": labels.get(x, x),
                        "y": labels.get(y, y),
                        "z": labels.get(z, z),
                        "x_key": x,
                        "y_key": y,
                        "z_key": z,
                        "signs": {"xy": signs[0], "yz": signs[1], "xz": signs[2]},
                        "motif_class": motif_class,
                        "subtype": subtype,
                        "evidence": {
                            "xy": e_xy.get("evidence_level"),
                            "yz": e_yz.get("evidence_level"),
                            "xz": e_xz.get("evidence_level"),
                        },
                    }
                )
    return motifs


def detect_feedback_loops(
    edges: Sequence[Dict[str, object]],
    *,
    max_length: int = 3,
) -> Dict[str, List[Dict[str, object]]]:
    """Detect autoregulation (len 1), 2-node feedback loops, and 3-node feedback loops."""
    edge_map: Dict[Tuple[str, str], Dict[str, object]] = {}
    out_map: Dict[str, Set[str]] = {}
    labels: Dict[str, str] = {}

    for e in edges:
        u = _canonical_node(str(e["tf_name"]))
        v = _canonical_node(str(e["target_gene"]))
        labels[u] = str(e["tf_name"])
        labels.setdefault(v, str(e["target_gene"]))
        edge_map[(u, v)] = e
        out_map.setdefault(u, set()).add(v)

    self_loops: List[Dict[str, object]] = []
    two_cycles: List[Dict[str, object]] = []
    three_cycles: List[Dict[str, object]] = []

    for u in sorted(out_map):
        if u in out_map[u]:
            eff = str(edge_map[(u, u)]["effect"])
            sign_label = "positive" if eff == "+" else ("negative" if eff == "-" else "dual")
            self_loops.append({"nodes": [labels[u]], "effects": [eff], "feedback_type": sign_label})

    if max_length >= 2:
        seen_2: Set[Tuple[str, str]] = set()
        for u in sorted(out_map):
            for v in sorted(out_map[u]):
                if v <= u:
                    continue
                if u in out_map.get(v, ()):
                    pair = (u, v)
                    if pair not in seen_2:
                        seen_2.add(pair)
                        e1, e2 = str(edge_map[(u, v)]["effect"]), str(edge_map[(v, u)]["effect"])
                        if e1 in _SIGN_MAP and e2 in _SIGN_MAP:
                            fb = "positive" if (_SIGN_MAP[e1] * _SIGN_MAP[e2] > 0) else "negative"
                        else:
                            fb = "dual"
                        two_cycles.append(
                            {"nodes": [labels[u], labels[v]], "effects": [e1, e2], "feedback_type": fb}
                        )

    if max_length >= 3:
        seen_3: Set[Tuple[str, str, str]] = set()
        for u in sorted(out_map):
            for v in sorted(out_map[u]):
                if v == u:
                    continue
                for w in sorted(out_map.get(v, ())):
                    if w in (u, v):
                        continue
                    if u in out_map.get(w, ()):
                        cyc = (u, v, w)
                        # Canonical rotation so smallest node is first
                        rot = min(cyc, (v, w, u), (w, u, v))
                        if rot not in seen_3:
                            seen_3.add(rot)
                            a, b, c = rot
                            effs = [
                                str(edge_map[(a, b)]["effect"]),
                                str(edge_map[(b, c)]["effect"]),
                                str(edge_map[(c, a)]["effect"]),
                            ]
                            if all(s in _SIGN_MAP for s in effs):
                                prod = _SIGN_MAP[effs[0]] * _SIGN_MAP[effs[1]] * _SIGN_MAP[effs[2]]
                                fb = "positive" if prod > 0 else "negative"
                            else:
                                fb = "dual"
                            three_cycles.append(
                                {
                                    "nodes": [labels[a], labels[b], labels[c]],
                                    "effects": effs,
                                    "feedback_type": fb,
                                }
                            )

    return {
        "autoregulation": self_loops,
        "two_node_cycles": two_cycles,
        "three_node_cycles": three_cycles,
    }
