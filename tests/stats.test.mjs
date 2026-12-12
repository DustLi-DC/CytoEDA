import {test} from 'node:test'
import assert from 'node:assert/strict'
import {classify,presets} from '../src/examples.js'
import {wilson,summarize,sample,exact,defaults} from '../src/stats.js'
import {encodeScene,decodeScene} from '../src/scenes.js'
test('inclusive limits, open grey interval, opposite and missing readings',()=>{
  for(const bit of [0,1]){
    assert.equal(classify(.3,bit),bit?'REVERSED':'PASS')
    assert.equal(classify(.7,bit),bit?'PASS':'REVERSED')
    assert.equal(classify(.30000001,bit),'GRAY')
    assert.equal(classify(.69999999,bit),'GRAY')
    for(const v of [null,NaN,undefined,Infinity,1.1,-1,'1'])assert.equal(classify(v,bit),'INVALID')
  }
  const s=summarize([.1,.35,.9,NaN],0)
  assert.deepEqual([s.valid,s.INVALID,s.GRAY,s.REVERSED,s.failed,s.rate],[3,1,1,1,2,2/3])
  assert.equal(summarize([null],1).rate,null)
  assert.equal(summarize([],1).ci,null)
})
test('95% Wilson bounds including 0 and 100% failures',()=>{
  assert.equal(wilson(0,200)[0],0)
  assert.ok(Math.abs(wilson(0,200)[1]-.0188453264)<1e-9)
  assert.equal(wilson(200,200)[1],1)
  assert.ok(Math.abs(wilson(5,10)[0]-.23659309)<1e-7)
  for(const args of [[-1,1],[2,1],[1,1.3]])assert.throws(()=>wilson(...args))
})
test('analytical probabilities and exact zero amplitude',()=>{
  assert.equal(exact(.57,1,20),.825)
  assert.equal(exact(.7,1,0),0)
  assert.equal(exact(.7,1,20),.5)
  assert.equal(exact(.16,0,20),.15)
  for(const ex of presets.slice(0,3))for(const i of [0,1,2,3])for(const noise of [true,false]){
    const r=sample(ex,i,noise,{...defaults,radius:0})
    assert.equal(r.theory,r.rate)
    assert.equal(r.valid,200)
  }
})
test('all modes and amplitudes agree with independently enumerated midpoint quadrature',()=>{
  for(const ex of presets.slice(0,3))for(const i of [0,1,2,3])for(const noise of [true,false]){
    for(let r=1;r<=50;r++){
      const row=sample(ex,i,noise,{...defaults,radius:r})
      let fail=0
      for(let j=-r;j<r;j++){
        const x=row.value+(j+.5)/100
        if(row.expected?x<.7:x>.3)fail++
      }
      assert.ok(Math.abs(row.theory-fail/(2*r))<1e-12)
      assert.equal(row.valid,200)
      assert.ok(row.samples.every(v=>v>=0&&v<=1))
    }
  }
})
test('fixed seed, common prefix, invalid configuration and unsupported periodic data',()=>{
  const run=c=>sample(presets[0],2,true,{...defaults,...c})
  assert.deepEqual(run(),run())
  assert.deepEqual(run().samples.slice(0,100),run({n:100}).samples)
  assert.notDeepEqual(run().samples,run({seed:0}).samples)
  for(const c of [{radius:51},{n:201},{seed:-1},{radius:1.1},{seed:2**32}])assert.throws(()=>run(c))
  assert.throws(()=>sample(presets[3],0,true,defaults))
})
test('analysis codes round-trip and reject altered configuration',()=>{
  const s={ex:presets[0],index:2,frame:100,noise:true,config:{...defaults,seed:0,radius:50}}
  const code=encodeScene(s)
  assert.deepEqual(decodeScene(code),s)
  assert.throws(()=>decodeScene(code+'0'))
  assert.throws(()=>decodeScene(code.replace('/200/','/250/')))
  assert.throws(()=>encodeScene({...s,index:4}))
})
