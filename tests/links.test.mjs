import test from 'node:test'
import assert from 'node:assert/strict'
import {presets} from '../src/examples.js'
import {defaults} from '../src/stats.js'
import {fields,fromURL,link,importConfig,traceCSV} from '../src/links.js'
const base='https://example.org/sub/?old=true#old'
const scene={ex:presets[0],index:2,frame:45,config:defaults,noise:true,view:'canvas'}
const file=(text,name='config.json',type='application/json')=>new File([text],name,{type})
test('permalinks and flat manifests reproduce every preset, setting & view',async()=>{
  for(const ex of presets)for(const noise of [true,false])for(const view of ex.truth?['analysis','canvas']:['canvas']){
    const data={...scene,ex,index:ex.truth?3:0,noise,view,config:ex.truth?defaults:undefined}
    const url=link(data,base)
    assert.ok(!url.includes('old'))
    assert.deepEqual(fields(fromURL(url)),fields(data))
    const parsed=await importConfig(file(JSON.stringify(fields(data))))
    assert.deepEqual(fields(parsed),fields(data))
    assert.equal(traceCSV(parsed).trim().split('\r\n').length,102)
  }
})
test('stale, ambiguous or incompatible links do not fall back silently',()=>{
 const url=link(scene,base)
 for(const bad of [url+'&seed=2',url+'&foo=0',url.replace('app=','app=x'),url.replace('digest=','digest=0'),url.replace('seed=','seed=-'),url.replace('view=canvas','view=xyz'),url.replace('frame=45','frame=1000')])
   assert.throws(()=>fromURL(bad))
})
test('reject unsafe sizes, malformed UTF-8, unexpected structure, suffix, MIME, duplicate keys',async()=>{
 const valid=JSON.stringify(fields(scene))
 for(const item of [file(valid,'name.tsv'),file(valid,'name.json','text/html'),file(valid+' '.repeat(5242880)),file(new Uint8Array([255])),file('['.repeat(6000)),file(valid.replace('{','{"nested":{},')),file(valid.replace('{','{"frame":"75",'))])await assert.rejects(importConfig(item))
})
