// Create traceable, reproducible digital checks. No measurements or paper figure numbers are inferred.
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {analyze,connect} from '../src/logic.js'
import {library,version,pack,unpack,start} from '../src/projects.js'
import assert from 'node:assert/strict'
const catalog=JSON.parse(readFileSync('backend/data/logic.json'))
const folder='science/outputs/'+version
mkdirSync(folder,{recursive:true})
const sha=s=>createHash('sha256').update(s).digest('hex')
assert.equal(sha(JSON.stringify(catalog.rows)),catalog.digest)
const lines=readFileSync(folder+'/logic_equivalence.csv','utf8').trim().split(/\r?\n/).slice(1)
assert.equal(lines.length,272)
const outputs=[['case','app','release','release_sha256','graph_sha256','input','expected','actual','status','gates','depth','record_key','fragment']]
for(const [i,entry] of catalog.rows.entries()){
  const [app,n,target,pyResult,jsResult,,gates,,depth]=lines[i].split(',')
  assert.deepEqual([app,+n,target,pyResult,jsResult,+gates,+depth],[version,entry.n,entry.target,entry.target,entry.target,entry.gateCount,entry.depth])
}
const snapshots=library.map(p=>[p.key,start(p)])
const modified=start(library[0])
modified.graph=connect(modified.graph,'B','Y',0)
snapshots.push(['or-rewired',modified])
for(const [key,s] of snapshots){
  const {rows,gateCount,depth}=analyze(s.graph)
  const hash=sha(JSON.stringify(s.graph))
  for(const [index,r] of rows.entries()){
    const code=pack({...s,index})
    const decoded=unpack(code)
    assert.deepEqual(analyze(decoded.graph).rows[decoded.index],r)
    outputs.push([key,version,catalog.id,catalog.digest,hash,r.input,r.expected,r.actual,r.match?'MATCH':'MISMATCH',
      gateCount,depth,key+'-'+r.input,'#logic='+code])
  }
}
writeFileSync(folder+'/logic_index.csv',outputs.map(line=>line.join(',')).join('\n')+'\n')
console.log('Verified all 272 SQLite snapshot entries and '+(outputs.length-1)+' row links')
