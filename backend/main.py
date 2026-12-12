"""Read-only release diagnostics. The static site also works without this service."""
import asyncio
import hashlib
import json
import multiprocessing
import sqlite3
import tempfile
from collections import Counter, OrderedDict
from concurrent.futures import ProcessPoolExecutor
from contextlib import asynccontextmanager, closing
from pathlib import Path
from uuid import uuid4

import psutil
from backend.api.compute import router as compute_router
from backend.core.synthesizer import verify_generated
from fastapi import FastAPI, Header, HTTPException, Query, Response

ROOT = Path(__file__).resolve().parents[1]
ACTIVE = {"queued", "running", "cancelling"}
CAPACITY = 6  # two workers and four additional requests


def sha(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def inspect_release(root):
    manifest = json.loads((root / "dist/release.json").read_bytes())
    db = root / "backend/data/logic.db"
    snapshot = root / "backend/data/logic.json"
    if sha(db) != manifest["db"] or sha(snapshot) != manifest["snapshot"]:
        raise ValueError("DIGEST_MISMATCH")
    if json.loads((root / "package.json").read_bytes())["version"] != manifest["app"]:
        raise ValueError("VERSION_MISMATCH")
    with closing(sqlite3.connect(db.as_uri() + "?mode=ro", uri=True)) as connection:
        row = connection.execute("SELECT digest FROM releases WHERE id=?", (manifest["dataset"],)).fetchone()
        if not row or row[0] != manifest["digest"]:
            raise ValueError("RELEASE_MISMATCH")
    return manifest


def verify(root, stop):
    """Audit only the server's own build. No user-controlled paths or code."""
    manifest = inspect_release(root)
    site = (root / "dist").resolve()
    for name, entry in manifest["files"].items():
        if stop.exists():
            return {"state": "cancelled"}
        file = (site / name).resolve()
        if not file.is_relative_to(site) or sha(file) != entry["sha256"]:
            return {"state": "failed", "code": "ASSET_MISMATCH"}
    snap = json.loads((root / "backend/data/logic.json").read_bytes())
    if snap["id"] != manifest["dataset"] or snap["digest"] != manifest["digest"]:
        return {"state": "failed", "code": "SNAPSHOT_MISMATCH"}
    records = {(entry["n"],entry["target"]):entry for entry in snap["rows"]}
    if len(records) != 272 or len(snap["rows"]) != 272:
        return {"state": "failed", "code": "INCOMPLETE"}
    checked = 0
    db = root / "backend/data/logic.db"
    with closing(sqlite3.connect(db.as_uri() + "?mode=ro", uri=True)) as connection:
        if connection.execute("PRAGMA integrity_check").fetchone() != ("ok",):
            return {"state": "failed", "code": "SQLITE_INTEGRITY"}
        for n, target, gates, depth, payload in connection.execute(
            "SELECT n,target,gates,depth,graph FROM functions WHERE release=?", (snap["id"],)
        ):
            if stop.exists():
                return {"state": "cancelled"}
            graph = json.loads(payload)
            expected = dict(n=n, target=target, gateCount=gates, depth=depth, graph=graph)
            if records.pop((n,target), None) != expected or graph["n"] != n or graph["target"] != target:
                return {"state": "failed", "code": "LOGIC_MISMATCH"}
            result = verify_generated(graph)
            if not result["equivalent"] or result["depth"] != depth or result["gates"] != gates:
                return {"state": "failed", "code": "VERIFICATION_FAILED"}
            checked += len(target)
    if records or checked != 2112:
        return {"state": "failed", "code": "INCOMPLETE"}
    return {"state": "completed", "functions": 272, "input_rows": checked,
            "files": len(manifest["files"]), "app": manifest["app"]}


class Queue:
    def __init__(self, pool, directory):
        self.pool, self.directory = pool, directory
        self.slots = asyncio.Semaphore(2)
        self.records, self.tasks = OrderedDict(), set()
        self.cancelled = 0
        self.peak = 0

    def submit(self):
        if sum(r["state"] in ACTIVE for r in self.records.values()) >= CAPACITY:
            raise HTTPException(429, "QUEUE_FULL", headers={"Retry-After": "2"})
        while len(self.records) >= 64:
            del self.records[next(k for k,v in self.records.items() if v["state"] not in ACTIVE)]
        key = uuid4().hex
        job = self.records[key] = {"id": key, "state": "queued"}
        task = asyncio.create_task(self.run(job))
        self.tasks.add(task)
        task.add_done_callback(self.tasks.discard)
        return job

    def get(self, key):
        if key not in self.records:
            raise HTTPException(404, "UNKNOWN_AUDIT")
        return self.records[key]

    def cancel(self, key):
        job = self.get(key)
        if job["state"] in ACTIVE:
            job["state"] = "cancelling"
            (self.directory / key).touch()
        return job

    async def run(self, job):
        stop = self.directory / job["id"]
        try:
            async with self.slots:
                if not stop.exists():
                    job["state"] = "running"
                    result = await asyncio.get_running_loop().run_in_executor(self.pool, verify, ROOT, stop)
                    job.update(result)
        except Exception:
            job.update(state="failed", code="CHECK_FAILED")
        finally:
            if stop.exists():
                stop.unlink(missing_ok=True)
                job.update(state="cancelled")
                self.cancelled += 1
            self.memory()

    def memory(self):
        p = psutil.Process()
        rss = p.memory_info().rss
        children = 0
        for child in p.children(recursive=True):
            try:
                children += child.memory_info().rss
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                continue
        self.peak = max(self.peak, rss+children)
        swap = psutil.swap_memory()
        return dict(main_rss=rss, children_rss=children, sampled_peak_rss=self.peak,
                    swap_used=swap.used, swap_total=swap.total)


@asynccontextmanager
async def lifespan(app):
    with tempfile.TemporaryDirectory() as directory, ProcessPoolExecutor(
        max_workers=2, mp_context=multiprocessing.get_context("spawn")
    ) as pool:
        q = app.state.queue = Queue(pool, Path(directory))
        try:
            yield
        finally:
            for key in q.records:
                q.cancel(key)
            await asyncio.gather(*q.tasks)


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(compute_router)


@app.get("/api/v1/health")
async def health(response: Response):
    response.headers["Cache-Control"] = "no-store"
    q = app.state.queue
    counts = Counter(job["state"] for job in q.records.values())
    state = {"tasks": {k: counts[k] for k in sorted(ACTIVE)} | {"cancelled": q.cancelled},
             "memory_bytes": q.memory()}
    try:
        manifest = await asyncio.to_thread(inspect_release, ROOT)
        return state | {"ready": True, "sqlite": True} | {
            k: manifest[k] for k in ("app", "dataset", "digest", "db", "snapshot")}
    except (OSError, ValueError, sqlite3.Error, KeyError, TypeError):
        response.status_code = 503
        return state | {"ready": False, "code": "RELEASE_UNAVAILABLE"}


@app.post("/api/v1/audits", status_code=202)
async def enqueue():
    return app.state.queue.submit()


@app.get("/api/v1/audits/{key}")
async def status(key: str):
    return app.state.queue.get(key)


@app.delete("/api/v1/audits/{key}", status_code=202)
async def cancel(key: str):
    return app.state.queue.cancel(key)

@app.get("/api/v1/logic/{target}")
def lookup(target: str):
    """Read the verified canonical digital graph for a truth vector."""
    if len(target) not in (4, 8) or set(target)-{"0", "1"}:
        raise HTTPException(422, "INVALID_TRUTH_VECTOR")
    try:
        manifest = inspect_release(ROOT)
        db = ROOT / "backend/data/logic.db"
        with closing(sqlite3.connect(db.as_uri() + "?mode=ro", uri=True)) as conn:
            item = conn.execute("SELECT graph, gates, depth FROM functions WHERE release=? AND target=?",
                                (manifest["dataset"], target)).fetchone()
        if not item:
            raise HTTPException(404, "UNKNOWN_FUNCTION")
        return dict(app=manifest["app"], digest=manifest["digest"], graph=json.loads(item[0]),
                    gates=item[1], depth=item[2])
    except (OSError, ValueError, sqlite3.Error, KeyError, TypeError):
        raise HTTPException(503, "RELEASE_UNAVAILABLE")


# A sealed, read-only snapshot catalogue. Never serve arbitrary paths under data/.
_SNAPSHOTS = ROOT / "backend/data/precomputed"
_PRESETS = {"or", "nor", "xor", "repressilator", "regulondb_ffl"}
_TABLES = {
    "ucf_libraries": "id", "genetic_gates": "gate_id", "gate_toxicity": "id",
    "regulondb_edges": "id", "regulondb_fts": "rowid", "experiment_runs": "run_id",
}


def _snapshot(key):
    if key not in _PRESETS | {"index"}:
        raise HTTPException(404, "UNKNOWN_PRESET")
    path = _SNAPSHOTS / (key + ".json")
    try:
        if path.is_symlink():
            raise ValueError
        data = path.read_bytes()
        doc = json.loads(data)
        if doc["schema_version"] != "cytoeda.precomputed/1":
            raise ValueError
        if key != "index" and doc["preset_id"] != key:
            raise ValueError
        return data, doc
    except (OSError, ValueError, KeyError, TypeError):
        raise HTTPException(503, "SNAPSHOT_UNAVAILABLE") from None


@app.get("/api/v1/precomputed")
@app.get("/api/v1/precomputed/index.json")
def snapshot_list():
    _, manifest = _snapshot("index")
    entries = []
    for item in manifest["presets"]:
        key = item["preset_id"]
        if key not in _PRESETS:
            continue
        raw, doc = _snapshot(key)
        entries.append(dict(item, kind=doc["kind"], raw_bytes=len(raw),
                            sha256=hashlib.sha256(raw).hexdigest(),
                            url=f"/api/v1/precomputed/{key}.json"))
    return {**manifest, "presets": entries}


@app.get("/api/v1/precomputed/{preset}")
def snapshot_document(preset: str, if_none_match: str | None = Header(default=None)):
    key = preset.removesuffix(".json")
    if key not in _PRESETS:
        raise HTTPException(404, "UNKNOWN_PRESET")
    data, _ = _snapshot(key)
    etag = '"' + hashlib.sha256(data).hexdigest() + '"'
    headers = {"ETag": etag, "Cache-Control": "no-cache"}
    if if_none_match == etag:
        return Response(status_code=304, headers=headers)
    return Response(data, media_type="application/json", headers=headers)


@app.get("/api/v1/tables/{table}")
def page_table(table: str, page: int = Query(1, ge=1, le=1000000),
               page_size: int = Query(25, ge=1, le=100),
               q: str = Query("", max_length=100)):
    """One-based, stable pagination. Interpret FTS input as a literal phrase."""
    if table not in _TABLES:
        raise HTTPException(404, "UNKNOWN_TABLE")
    source = table
    order = _TABLES[table]
    query = q.strip()
    params = ()
    where = ""
    if query:
        if table not in ("regulondb_edges", "regulondb_fts") or "\x00" in query:
            raise HTTPException(422, "INVALID_SEARCH")
        params = ('"' + query.replace('"', '""') + '"',)
        if table == "regulondb_edges":
            where = " WHERE id IN (SELECT rowid FROM regulondb_fts WHERE regulondb_fts MATCH ?)"
        else:
            where = " WHERE regulondb_fts MATCH ?"
    try:
        db = ROOT / "backend/data/cytoeda.db"
        with closing(sqlite3.connect(db.as_uri() + "?mode=ro", uri=True, timeout=2)) as conn:
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA query_only=ON")
            conn.execute("BEGIN")
            total = conn.execute(f"SELECT count(*) FROM {source}{where}", params).fetchone()[0]
            columns = "rowid, *" if table == "regulondb_fts" else "*"
            rows = conn.execute(
                f"SELECT {columns} FROM {source}{where} ORDER BY {order} LIMIT ? OFFSET ?",
                (*params, page_size, (page - 1) * page_size))
            return dict(table=table, page=page, page_size=page_size, total=total,
                        items=[dict(row) for row in rows])
    except sqlite3.Error:
        raise HTTPException(503, "TABLE_UNAVAILABLE") from None

