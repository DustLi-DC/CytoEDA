"""Recompute the summary independently from the exported counts (Python 3.10+)."""
import csv,json,math,statistics,hashlib
from pathlib import Path
root=Path(__file__).resolve().parents[1]
version=json.loads((root/'package.json').read_text())['version']
out=root/'science/outputs/fixtures'/version
summary=json.loads((out/'summary.json').read_text())
assert summary['appVersion']==version
assert summary['digest']==json.loads((root/'backend/data/offline.json').read_bytes())['digest']
for filename,expected in summary['files'].items():
    assert hashlib.sha256((out/filename).read_bytes()).hexdigest()==expected
with (out/'trials.csv').open(newline='') as f:
    rows=list(csv.DictReader(f))
assert len(rows)==52800
endpoints={}
with (out/'baseline.csv').open(newline='') as f:
    for row in csv.DictReader(f):
        endpoints[(row['case'],row['mode'],row['input'])]=(int(row['expected']),round(100*float(row['endpoint'])))
z=statistics.NormalDist().inv_cdf(.975)
keys=set()
for row in rows:
    ident=(row['case'],row['mode'],row['input'])
    n,k=int(row['n']),int(row['k'])
    seed=int(row['seed'])
    width=round(100*float(row['radius']))
    assert 1<=seed<=100 and 0<=k<=n==int(row['valid']) and width in range(0,51,5)
    keys.add((ident,n,seed,width))
    expected,x=endpoints[ident]
    start=x-width
    stop=x+width
    count=0
    for j in range(start,stop):
        if (j+.5<70 if expected else j+.5>30):
            count+=1
    exact=count/(2*width) if width else float(x<70 if expected else x>30)
    assert abs(exact-float(row['exact']))<1e-12
    # Inversion of the score test, independent of the interval endpoint implementation.
    inside=abs(k-n*exact)<=z*math.sqrt(n*exact*(1-exact))+1e-10
    assert int(inside)==int(row['covered'])
assert len(keys)==len(rows)
for item in summary['aggregates']:
    block=[r for r in rows if int(r['n'])==item['n']]
    assert len(block)==item['all']==26400
    for inner in [False,True]:
        group=[r for r in block if not inner or 0<float(r['exact'])<1]
        diffs=[int(r['k'])/int(r['n'])-float(r['exact']) for r in group]
        hit=sum(int(r['covered']) for r in group)
        assert hit==item['cover' if inner else 'hit']
        assert len(group)==item['interior' if inner else 'all']
        assert math.isclose(statistics.mean(map(abs,diffs)),item['interiorMAE' if inner else 'mae'])
        if not inner: assert math.isclose(math.sqrt(statistics.mean(x*x for x in diffs)),item['rmse'])
print('Verified files, 52800 unique rows, theoretical probabilities, Wilson coverage, MAE and RMSE')
