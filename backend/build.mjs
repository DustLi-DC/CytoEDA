import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync,renameSync,rmSync,realpathSync,existsSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

const here=dirname(fileURLToPath(import.meta.url))
const root=resolve(here,'..')
const readJson=file=>JSON.parse(readFileSync(file,'utf8'))
const hash=b=>createHash('sha256').update(b).digest('hex')
const unit=x=>Number.isFinite(x)&&x>=0&&x<=1

export function validate(data,refs){
  assert.equal(data.schema,1)
  assert.equal(data.origin,'teaching_fixture')
  assert.equal(data.access,'offline_seed')
  assert.match(data.published,/^\d{4}-\d{2}-\d{2}$/)
  const {low,high,id}=data.rule
  assert.ok(unit(low)&&unit(high)&&low<high&&Number(low.toFixed(2))===low&&Number(high.toFixed(2))===high&&id==='end-frame-1','Invalid threshold rule')
  assert.deepEqual(data.cases.map(c=>c.id),['or','nor','xor','wave'])
  const truth={or:'0111',nor:'1000',xor:'0110'}
  for(const c of data.cases){
    assert.match(c.code,/^C\d{2}$/)
    assert.ok([c.name,c.desc,c.expr,c.type].every(s=>typeof s==='string'&&s.trim()))
    assert.equal(c.type,c.id.toUpperCase())
    assert.ok(Number.isInteger(c.start)&&c.start>=0&&c.start<=3)
    if(c.id==='wave'){
      assert.equal(c.start,0)
      assert.ok(!('end' in c||'truth' in c))
    }else{
      assert.equal(c.truth,truth[c.id])
      assert.ok(Array.isArray(c.end)&&c.end.length===4&&c.end.every(v=>unit(v)&&Number(v.toFixed(2))===v),'Missing or invalid demo output')
    }
  }
  const {profile,jitter,intro,wave}=data.playback
  assert.ok(profile.length===21&&profile.every(unit)&&profile[0]===0&&profile[20]===1)
  assert.ok(jitter.length===21&&jitter.every(Number.isFinite)&&jitter[20]===0)
  assert.ok(intro.length===2&&intro.every(unit)&&Object.values(wave).every(Number.isFinite))
  assert.ok(refs.length>0)
  for(const r of refs){
    assert.equal(r.type,'published_summary')
    assert.match(r.doi,/^10\.\d+\/[\w.-]+$/)
    assert.ok(r.url.startsWith('https://www.nist.gov/')&&r.title&&r.locator&&r.checked&&r.key&&r.citation)
    assert.ok(r.metrics.length>0)
    for(const m of r.metrics){
      assert.ok(m.label&&m.unit)
      if('percent' in m)assert.ok(Number.isFinite(m.percent)&&unit(m.percent/100)&&!('count' in m||'total' in m))
      else assert.ok(Number.isInteger(m.count)&&Number.isInteger(m.total)&&m.total>0&&unit(m.count/m.total))
    }
  }
}

export async function loadRelease(dir,id,hashes){
  assert.match(id,/^teaching-[1-9]\d*$/)
  const files={}
  for(const name of ['cases.json','frames.mjs','references.json']){
    const raw=readFileSync(resolve(dir,id,name))
    assert.equal(hash(raw),hashes[name],id+'/'+name+' SHA-256 mismatch')
    files[name]=raw.toString('utf8')
  }
  const data=JSON.parse(files['cases.json']),refs=JSON.parse(files['references.json'])
  assert.equal(data.id,id)
  validate(data,refs)
  const {series}=await import('data:text/javascript;base64,'+Buffer.from(files['frames.mjs']).toString('base64'))
  return {data,refs,series,hashes,digest:hash(Object.keys(files).map(k=>hashes[k]).join(':'))}
}

function insert(db,{data,refs,series,hashes,digest}){
  const {id,rule}=data
  db.prepare('INSERT INTO releases VALUES(?,?,?,?,?,?,?)')
    .run(id,data.published,digest,JSON.stringify(hashes),rule.id,rule.low,rule.high)
  const add=db.prepare('INSERT INTO catalog VALUES(?,?,?,?)')
  const addRead=db.prepare('INSERT INTO readings VALUES(?,?,?,?,?,?,?)')
  for(const c of data.cases){
    db.prepare('INSERT INTO cases VALUES(?,?,?,?,?,?,?)').run(id,c.id,c.code,c.name,data.origin,data.access,JSON.stringify(c))
    add.run(id,'case',c.code,[c.type,c.name,c.desc,...c.name,...c.desc].join(' '))
    for(let i=0;i<(c.truth?4:1);i++){
      for(const mode of ['ref','demo']){
        const samples=series(data.playback,c,i,mode==='demo')
        assert.ok(samples.length===101&&samples.every(unit))
        const expected=c.truth?Number(c.truth[i]):null
        const endpoint=c.truth?(mode==='demo'?c.end[i]:expected):null
        if(c.truth)assert.equal(samples.at(-1),endpoint)
        addRead.run(id,c.id,c.truth?i.toString(2).padStart(2,'0'):'--',mode,expected,endpoint,
          JSON.stringify(samples.map(n=>Number(n.toFixed(10)))))
      }
    }
  }
  for(const ref of refs){
    db.prepare('INSERT INTO bibliography VALUES(?,?,?,?)').run(id,ref.key,ref.doi,JSON.stringify(ref))
    add.run(id,'publication',ref.key,[ref.title,ref.doi,ref.citation].join(' '))
  }
}
function project(db,id){
  const r=db.prepare('SELECT * FROM releases WHERE id=?').get(id)
  assert.ok(r,'Missing active release: '+id)
  const cases=db.prepare('SELECT * FROM cases WHERE release=? ORDER BY rowid').all(id).map(row=>{
    const frames={}
    for(const x of db.prepare('SELECT * FROM readings WHERE release=? AND case_id=?').all(id,row.id)){
      frames[x.input_key]??={}
      frames[x.input_key][x.mode]=JSON.parse(x.series)
    }
    return {...JSON.parse(row.payload),access:row.access,origin:row.origin,frames}
  })
  const references=db.prepare('SELECT record FROM bibliography WHERE release=? ORDER BY rowid').all(id).map(x=>JSON.parse(x.record))
  return {id,digest:r.digest,published:r.published,hashes:JSON.parse(r.hashes),
    rule:{id:r.rule_id,low:r.low,high:r.high},cases,references}
}

export async function build(source=resolve(root,'data'),target=resolve(here,'data')){
  const {active,releases}=readJson(resolve(source,'versions.json'))
  const loaded=[]
  for(const [id,hashes] of Object.entries(releases))loaded.push(await loadRelease(source,id,hashes))
  mkdirSync(target,{recursive:true})
  // The fixture CLI shares the JSON directory with the live database.
  // Never publish its SQLite file over the live one, even through a directory alias.
  const live=resolve(here,'data')
  const shared=existsSync(live)&&realpathSync(target)===realpathSync(live)
  const path=resolve(target,shared?'fixtures.db':'cytoeda.db'), tmp=path+'.'+process.pid+'.tmp'
  const out=resolve(target,'offline.json')
  const db=new DatabaseSync(tmp)
  try{
    let snapshot
    try{
      db.exec(readFileSync(resolve(here,'schema.sql'),'utf8'))
      db.exec('BEGIN')
      for(const item of loaded)insert(db,item)
      db.exec('COMMIT')
      assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
      assert.equal(db.prepare('PRAGMA foreign_key_check').get(),undefined)
      snapshot=project(db,active)
    }finally{db.close()}
    writeFileSync(tmp+'.json',JSON.stringify(snapshot)+'\n')
    renameSync(tmp,path)
    renameSync(tmp+'.json',out)
    return snapshot
  }finally{
    for(const name of [tmp,tmp+'.json'])rmSync(name,{force:true})
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const release=await build()
  console.log(release.id,release.cases.length+' cases',release.digest)
}
