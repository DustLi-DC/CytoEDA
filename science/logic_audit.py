"""Cross-check both independent digital logic implementations and write row-level evidence."""
import csv
import json
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
from backend.core.synthesizer import synthesize, truth_table, verify_generated


def run():
    version = json.loads((root/"package.json").read_bytes())["version"]
    folder = root/"science"/"outputs"/version
    folder.mkdir(parents=True, exist_ok=True)
    graphs, reports = [], []
    for n in (2, 3):
        for i in range(2**(2**n)):
            target = format(i, f"0{2**n}b")
            graph = synthesize(target, n)
            graphs.append(graph)
            reports.append(verify_generated(graph))
    expressions = ["A | B", "!(A|B)", "A ^ B", "A ^ B & !C", "!(A ^ B) & (C | !B)", "0", "!!C"]
    script = """
      import {readFileSync} from 'node:fs'
      import {synthesize, analyze, truthOf} from './src/logic.js'
      const {graphs, expressions}=JSON.parse(readFileSync(0,'utf8'))
      const results=graphs.map(g=>{
        const generated=synthesize(g.n,g.target)
        const rows=analyze(generated).rows
        return {generated,actual:rows.map(r=>r.actual).join(''),cross:analyze(g).equivalent}
      })
      console.log(JSON.stringify({results,values:expressions.map(s=>truthOf(s,3))}))
    """
    result = subprocess.run(
        ["node", "--input-type=module", "-e", script], input=json.dumps(dict(graphs=graphs,expressions=expressions)),
        check=True, capture_output=True, encoding="utf-8", cwd=root)
    js = json.loads(result.stdout)
    if [truth_table(s,3) for s in expressions] != js["values"]:
        raise RuntimeError("Expression disagreement")
    records = []
    for graph, report, other in zip(graphs, reports, js["results"], strict=True):
        target = graph["target"]
        checked = verify_generated(other["generated"])
        if not (report["equivalent"] and other["cross"] and checked["equivalent"]
                and target == report["actual"] == checked["actual"] == other["actual"]):
            raise RuntimeError(target)
        records.append([version,graph["n"],target,report["actual"],checked["actual"],
                        report["gates"],checked["gates"],report["depth"],checked["depth"]])
    path = folder/"logic_equivalence.csv"
    with path.open("w",encoding="utf-8",newline="") as f:
        writer = csv.writer(f,lineterminator="\n")
        writer.writerow(["app","inputs","target","python_result","js_result","python_gates","js_gates","python_depth","js_depth"])
        writer.writerows(records)
    print(f"{len(records)} truth tables, {sum(len(r[2]) for r in records)} input rows passed in both directions")
    print(f"Max gates: Python {max(r[5] for r in records)}, JavaScript {max(r[6] for r in records)}")
    return records


if __name__ == "__main__":
    run()
