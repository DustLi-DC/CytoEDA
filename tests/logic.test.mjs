import {test} from 'node:test'
import assert from 'node:assert/strict'
import {synthesize,analyze,truthOf,connect,removeGate,addGate,loadGraph,layout,truthCSV} from '../src/logic.js'

test('all 272 functions, including constants, reproduce the target with deterministic coordinates',()=>{
  for(const n of [2,3]){
    for(let fn=0;fn<2**(2**n);fn++){
      const target=fn.toString(2).padStart(2**n,'0')
      const graph=synthesize(n,target)
      const result=analyze(graph)
      assert.ok(result.equivalent)
      assert.equal(result.unused.length,0)
      assert.equal(result.rows.map(row=>row.actual).join(''),target)
      assert.deepEqual(layout(graph),graph)
      assert.equal(new Set(graph.nodes.map(node=>[node.x,node.y].join('/'))).size,graph.nodes.length)
      assert.ok(graph.nodes.length<=30)
      for(const node of graph.nodes)for(const pin of node.pins){
        assert.ok(graph.nodes.find(source=>source.id===pin).x<node.x)
      }
    }
  }
})
test('precedence, aliases, repeated negation, direct output and constant functions',()=>{
  assert.equal(truthOf('a ∨ b',2),'0111')
  assert.equal(truthOf('¬(A|B)',2),'1000')
  assert.equal(truthOf('A ⊕ B',2),'0110')
  assert.equal(truthOf('A ^ B & !C',3),'00101101')
  assert.equal(truthOf('!A * 1 + ~~B',2),'1101')
  assert.equal(analyze(synthesize(3,truthOf('B',3))).depth,0)
  assert.equal(analyze(synthesize(2,'0111')).depth,2)
  for(const s of ['A &','A B','A()','(()','A||B','0xA','C','alert(0)','', '!'.repeat(256)+'A']){
    assert.throws(()=>truthOf(s,2))
  }
  assert.throws(()=>synthesize(4,'0011'))
  assert.throws(()=>synthesize(2,'0102'))
})
test('reject cycles, illegal pins and immutable nodes without changing the original',()=>{
  const or=synthesize(2,'0111')
  assert.throws(()=>connect(or,'G2','G1',0),/CYCLE/)
  assert.throws(()=>connect(or,'G1','G1',1),/CYCLE/)
  assert.throws(()=>connect(or,'Y','G1',0),/PIN/)
  assert.throws(()=>connect(or,'A','G1',-1),/PIN/)
  assert.throws(()=>removeGate(or,'A'),/FIXED/)
  assert.ok(analyze(or).equivalent)
  const broken=analyze(removeGate(or,'G1'))
  assert.ok(!broken.complete&&!broken.equivalent)
  assert.equal(broken.depth,null)
  const rewired=analyze(connect(or,'B','Y',0))
  assert.equal(rewired.unused.length,2)
  assert.equal(rewired.depth,0)
  assert.deepEqual(rewired.rows.filter(row=>!row.match).map(row=>row.input),['10'])
  assert.ok(truthCSV(removeGate(or,'G1')).includes('10,1,,INCOMPLETE'))
})
test('graph import, node limits, disconnected cycles, duplicated keys and nested files',async()=>{
  let graph=synthesize(3,'01101001')
  while(graph.nodes.length<30)graph=addGate(graph,'NOT')
  assert.throws(()=>addGate(graph,'NOR'),/LIMIT/)
  const tail=graph.nodes.at(-1)
  assert.throws(()=>connect(graph,tail.id,tail.id,0),/CYCLE/)
  const json=JSON.stringify(graph)
  const file=(content,name='graph.json',type='application/json')=>new File([content],name,{type})
  assert.deepEqual(await loadGraph(file(json)),graph)
  for(const item of [file(json,'x.tsv'),file(json,'a.json','text/plain'),file(json+' '.repeat(5*1024**2)),file('['.repeat(50000)),file(json.replace('{','{"n":3,')),file(json.replace('"IN"','"AND"')),file(json.replace('"A"','"B"')),file(json.replace('"x":0','"x":1e500'))]){
    await assert.rejects(loadGraph(item))
  }
})
