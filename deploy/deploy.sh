#!/usr/bin/env bash
# Run from an unpublished source tree on a Linux staging host.
set -euo pipefail
cd "$(dirname "$0")/.."
if (( $(awk '/^SwapTotal:/{print $2}' /proc/meminfo) < 2097152 )); then
  echo "Warning: less than 2 GiB swap. Check server capacity." >&2
fi
npm ci
npm test
npm run build
python3 science/logic_audit.py
node science/trace.mjs
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
.venv/bin/python - <<'PY'
from backend.main import ROOT, verify
from tempfile import TemporaryDirectory
from pathlib import Path
with TemporaryDirectory() as folder:
    result=verify(ROOT,Path(folder)/'stop')
    print(result)
    if result['state']!='completed':
        raise SystemExit(1)
PY
echo "Build verified. No live services modified. See deploy/README.md."
