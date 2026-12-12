import {test} from 'node:test'
import assert from 'node:assert/strict'
import {report,csv} from '../src/exports.js'
import {presets} from '../src/examples.js'
import {defaults,evaluate} from '../src/stats.js'
import {decodeScene} from '../src/scenes.js'
import dictionary from '../src/locales.json' with {type:'json'}
import {readdirSync,readFileSync} from 'node:fs'

test('the translated interface covers every literal in the UI',()=>{
  for(const row of Object.values(dictionary))assert.ok(row.length===4&&row.every(x=>x.trim().length>0))
  for(const name of readdirSync('src').filter(x=>x.endsWith('.jsx')||x==='scenes.js')){
    for(const match of readFileSync('src/'+name,'utf8').matchAll(/tr\("([^"]+)"\)/g))
      assert.ok(dictionary[match[1].trim()],match[1])
  }
})
test('the CSV contains four complete groups and the manifest restores them',()=>{
  for(const ex of presets.slice(0,3)){
    const records=evaluate(ex,true,defaults)
    const meta=report({ex,config:defaults,index:2,noise:true,frame:25},records,[])
    const {config}=decodeScene(meta.locator)
    assert.deepEqual(evaluate(ex,true,config),records)
    const [header,...body]=csv(meta).trim().split('\r\n').map(s=>s.split(','))
    assert.equal(body.length,800)
    for(const row of body)assert.equal(row.length,header.length)
    for(const record of records){
      assert.equal(body.filter(r=>r[header.indexOf('input')]===record.input&&r.at(-1)!=='PASS').length,record.failed)
    }
  }
})
