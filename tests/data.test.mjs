import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync,readFileSync,cpSync,appendFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {build,validate} from '../backend/build.mjs'
import {lookup,search} from '../backend/lookup.mjs'
import {presets,release,readout,traces,inputKey,modeKey} from '../src/examples.js'
import {decodeScene,encodeScene} from '../src/scenes.js'

const data=new URL('../data/', import.meta.url)
const raw=JSON.parse(readFileSync(new URL('teaching-1/cases.json',data)))
function temp(t){
  const folder=mkdtempSync(join(tmpdir(),'cytoeda-test-'))
  t.after(()=>{
    t.db?.close()
    rmSync(folder,{recursive:true,force:true,maxRetries:3})
  })
  return folder
}

test('npm test uses a separate SQLite copy and fixture database',
  {skip: !process.env.CYTOEDA_TEST_SHA256},()=>{
    assert.equal(process.cwd(),tmpdir())
    const copy=fileURLToPath(new URL('../backend/data/cytoeda.db',import.meta.url))
    assert.equal(copy,join(tmpdir(),'backend/data/cytoeda.db'))
    assert.equal(createHash('sha256').update(readFileSync(copy)).digest('hex'),process.env.CYTOEDA_TEST_SHA256)
    assert.ok(readFileSync(join(tmpdir(),'backend/data/fixtures.db')).length>0)
    const db=new DatabaseSync(copy,{readOnly:true})
    try{
      assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok')
    }finally{db.close()}
  })

test('rebuild reproduces the packaged release and all UI values',async t=>{
  const dir=temp(t)
  assert.deepEqual(await build(fileURLToPath(data),dir),release)
  const db=new DatabaseSync(join(dir,'cytoeda.db'),{readOnly:true})
  t.db=db
  assert.equal(db.prepare('SELECT count(*) n FROM readings').get().n,26)
  assert.equal(db.prepare('SELECT count(*) n FROM readings WHERE expected IS NULL').get().n,2)
  for(const ex of presets)for(const noise of [false,true]){
    for(let index=0;index<(ex.truth?4:1);index++){
      const [ref,shown]=traces(ex,index,noise)
      if(!noise)assert.deepEqual(shown,ref)
      if(ex.truth)assert.equal(readout(ex,index,noise).value,shown[100])
      for(let frame=0;frame<=100;frame++){
        const scene={ex,index,frame,noise}
        const dbrow=lookup(db,release.id,ex.code,inputKey(ex,index),modeKey(noise),frame)
        assert.equal(dbrow.value,shown[frame])
        assert.equal(dbrow.digest,release.digest)
        assert.equal(dbrow.origin,'teaching_fixture')
        assert.equal(dbrow.access,'offline_seed')
        assert.equal(dbrow.endpoint,ex.truth?shown[100]:null)
        const restored=decodeScene(encodeScene(scene))
        assert.deepEqual(restored,scene)
      }
    }
  }
})
test('offline full-text search keeps publications separate',async t=>{
  const dir=temp(t)
  await build(fileURLToPath(data),dir)
  const db=new DatabaseSync(join(dir,'cytoeda.db'),{readOnly:true})
  t.db=db
  for(const query of ['或非','NOR','C02'])assert.deepEqual(search(db,release.id,query).map(r=>r.key),['C02'])
  assert.deepEqual(search(db,release.id,'Nielsen').map(r=>r.kind),['publication'])
  assert.deepEqual(search(db,'missing','C01'),[])
  assert.deepEqual(search(db,release.id,'***'),[])
  assert.throws(()=>lookup(db,release.id,'C04','11','ref',0))
  assert.throws(()=>lookup(db,'missing','C01','10','ref',0))
})
test('old data, invalid bits and invalid frame values cannot resolve to defaults',()=>{
  const code=encodeScene({ex:presets[0],index:2,noise:true,frame:75})
  for(const invalid of [code.replace(release.digest,'0'.repeat(64)),code.replace('C01','C04'),
    code.replace('/10/','/12/'),code.replace('demo','unknown'),code+'0',code+'/0',code.replace('C01','C99'),null]){
    assert.throws(()=>decodeScene(invalid))
  }
})
test('field validation rejects missing observations, out-of-range values and malformed references',()=>{
  for(const mutate of [d=>d.cases[0].end.pop(),d=>d.cases[0].end[1]=1.1,
    d=>d.cases[2].truth='0100',d=>d.rule.high=d.rule.low,d=>d.playback.profile[2]=null,
    d=>d.origin='raw_observation',d=>d.cases[3].end=[0]]){
    const d=structuredClone(raw)
    mutate(d)
    assert.throws(()=>validate(d,release.references))
  }
  const refs=structuredClone(release.references)
  refs[0].metrics[0].total=1
  assert.throws(()=>validate(raw,refs))
})
test('mismatched or missing source files stop a build before replacing a working snapshot',async t=>{
  const dir=temp(t), source=join(dir,'input')
  cpSync(data,source,{recursive:true})
  await build(source,dir)
  const files=['cytoeda.db','offline.json'].map(f=>join(dir,f))
  const before=files.map(f=>readFileSync(f))
  const file=join(source,'teaching-1','cases.json')
  appendFileSync(file,' ')
  await assert.rejects(build(source,dir),/SHA-256/)
  rmSync(file)
  await assert.rejects(build(source,dir),/ENOENT/)
  files.forEach((f,i)=>assert.deepEqual(readFileSync(f),before[i]))
})
test('more than one release can coexist without changing historical lookups',async t=>{
  const dir=temp(t), source=join(dir,'input')
  cpSync(data,source,{recursive:true})
  cpSync(join(source,'teaching-1'),join(source,'teaching-2'),{recursive:true})
  const file=join(source,'teaching-2','cases.json')
  const second=structuredClone(raw)
  second.id='teaching-2'
  second.cases[0].end[2]=0.55
  writeFileSync(file,JSON.stringify(second))
  const versions=JSON.parse(readFileSync(join(source,'versions.json')))
  versions.active=second.id
  versions.releases[second.id]={...versions.releases[release.id],'cases.json':createHash('sha256').update(readFileSync(file)).digest('hex')}
  writeFileSync(join(source,'versions.json'),JSON.stringify(versions))
  const packed=await build(source,dir)
  assert.equal(packed.id,'teaching-2')
  const db=new DatabaseSync(join(dir,'cytoeda.db'),{readOnly:true})
  t.db=db
  assert.equal(lookup(db,'teaching-1','C01','10','demo',100).value,0.57)
  assert.equal(lookup(db,'teaching-2','C01','10','demo',100).value,0.55)
})
