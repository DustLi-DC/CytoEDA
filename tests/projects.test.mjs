import test from 'node:test'
import assert from 'node:assert/strict'
import {library,pack,unpack,projectURL,readProject,start,changeSaved,readSaved} from '../src/projects.js'
import {connect,analyze} from '../src/logic.js'

test('all actual presets start with an equivalent graph and accept URL round trips',()=>{
  for(const p of library){
    const state=start(p)
    assert.ok(analyze(state.graph).equivalent)
    state.expression+='   ∨ 0'
    const url=projectURL(state,'https://example.org/cytoeda/?old=1')
    assert.ok(!url.includes('?'))
    assert.deepEqual(readProject(url),state)
  }
  const or=start()
  or.graph=connect(or.graph,'B','Y',0)
  or.index=2
  const restored=unpack(pack(or))
  assert.equal(analyze(restored.graph).rows[2].match,false)
})
test('reject stale fixture links, invalid payloads and cyclic local projects',()=>{
  assert.throws(()=>readProject('https://example.org/?dataset=teaching-1'))
  assert.throws(()=>readProject('https://example.org/#logic=broken'))
  assert.throws(()=>pack({...start(),index:8}))
  const state=start()
  state.graph.nodes.find(node=>node.id==='G1').pins[0]='G2'
  assert.throws(()=>pack(state),/CYCLE/)
})
test('saved scenes refuse name collisions and leave corrupt storage untouched',()=>{
 let value=null
 globalThis.localStorage={getItem:()=>value,setItem:(_,v)=>{value=v}}
 try{
   changeSaved('first',start())
   assert.throws(()=>changeSaved('first',start()),/NAME/)
   assert.equal(readSaved().length,1)
   assert.equal(changeSaved('first').length,0)
   value='broken'
   assert.throws(()=>changeSaved('second',start()))
   assert.equal(value,'broken')
 }finally{delete globalThis.localStorage}
})
