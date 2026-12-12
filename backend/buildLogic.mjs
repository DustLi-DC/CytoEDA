import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync,writeFileSync,renameSync} from 'node:fs'
import {resolve} from 'node:path'
import {synthesize,analyze,word,SCHEMA} from '../src/logic.js'
import pkg from '../package.json' with {type:'json'}

const directory=resolve('backend/data')
mkdirSync(directory,{recursive:true})
const id='logic-'+pkg.version
const rows=[]
for(const n of [2,3]){
  for(let key=0;key<(1<<(1<<n));key++){
    const target=word(key,1<<n)
    const graph=synthesize(n,target)
    const {gateCount,depth,equivalent}=analyze(graph)
    if(!equivalent)throw Error('Boolean synthesis failed: '+target)
    rows.push({n,target,gateCount,depth,graph})
  }
}
const digest=createHash('sha256').update(JSON.stringify(rows)).digest('hex')
const filename=resolve(directory,'logic.db'),temp=filename+'.'+process.pid+'.tmp'
const db=new DatabaseSync(temp)
try{
  db.exec(`CREATE TABLE releases (id TEXT PRIMARY KEY,digest TEXT NOT NULL,schema TEXT NOT NULL) STRICT;
    CREATE TABLE functions (
      release TEXT NOT NULL REFERENCES releases(id), n INTEGER NOT NULL CHECK(n IN(2,3)),
      target TEXT NOT NULL, gates INTEGER NOT NULL, depth INTEGER NOT NULL,
      graph TEXT NOT NULL CHECK(json_valid(graph)), PRIMARY KEY(release,n,target)
    ) STRICT;
    BEGIN;`)
  db.prepare('INSERT INTO releases VALUES(?,?,?)').run(id,digest,SCHEMA)
  const insert=db.prepare('INSERT INTO functions VALUES(?,?,?,?,?,?)')
  for(const row of rows)insert.run(id,row.n,row.target,row.gateCount,row.depth,JSON.stringify(row.graph))
  db.exec('COMMIT')
  if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Database integrity')
}finally{db.close()}
writeFileSync(temp+'.json',JSON.stringify({id,digest,schema:SCHEMA,rows})+'\n')
renameSync(temp,filename)
renameSync(temp+'.json',resolve(directory,'logic.json'))
console.log(id,rows.length,'Boolean functions',digest)
