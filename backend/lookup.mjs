import {DatabaseSync} from 'node:sqlite'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'

export function search(db,release,query){
  const terms=query.trim().toLowerCase().match(/[\p{Script=Han}]|[a-z0-9]+/gu)
  if(!terms?.length)return []
  const match=terms.map(term=>'"'+term+'"').join(' AND ')
  return db.prepare('SELECT release,kind,key FROM catalog WHERE release=? AND catalog MATCH ? ORDER BY rank, key').all(release,match)
}
export function lookup(db,id,code,input,mode,frame){
  if(!Number.isInteger(frame)||frame<0||frame>100)throw Error('Invalid frame')
  const row=db.prepare(`SELECT cases.title, cases.origin, cases.access, releases.digest,
    readings.expected,readings.endpoint,readings.series,releases.low,releases.high
    FROM cases JOIN readings ON cases.id=readings.case_id AND cases.release=readings.release
    JOIN releases ON releases.id=cases.release
    WHERE cases.release=? AND cases.code=? AND readings.input_key=? AND readings.mode=?`)
    .get(id,code,input,mode)
  if(!row)throw Error('No matching record for this version, case, input and mode')
  const {series,low,high,...meta}=row
  return {...meta,id,code,input,mode,frame,value:JSON.parse(series)[frame],
    threshold:meta.expected===null?null:meta.expected?high:low}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [id,code,input,mode,t]=process.argv.slice(2)
  const db=new DatabaseSync(fileURLToPath(new URL('data/cytoeda.db',import.meta.url)),{readOnly:true})
  try{
    if(!id||!code)throw Error('Use: node backend/lookup.mjs teaching-1 C01 10 demo 75  OR  node backend/lookup.mjs teaching-1 OR')
    console.log(input===undefined?search(db,id,code):lookup(db,id,code,input,mode,Number(t)))
  }finally{db.close()}
}
