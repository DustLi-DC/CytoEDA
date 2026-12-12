import {encodeScene, decodeScene} from './scenes.js'
import {appVersion, release, traces} from './examples.js'

// Only rebuild a record from a validated, locally available snapshot.
export function fields(scene) {
  const [,dataset,digest,preset,input,mode,frame,n,seed,radius]=encodeScene(scene).split('/')
  if(scene.view==='analysis'&&!n) throw Error('VIEW')
  return {app:appVersion,dataset,digest,rule:release.rule.id,preset,input,mode,frame,
    view:scene.view==='analysis'?'analysis':'canvas',...(n?{n,seed,radius}:{})}
}
export function link(scene,base) {
  const url=new URL(base)
  url.search=new URLSearchParams(fields(scene))
  url.hash=''
  return url.toString()
}
export function unpack(obj){
  if(!obj||Object.getPrototypeOf(obj)!==Object.prototype)throw Error('FORMAT')
  const {app,dataset,digest,rule,preset,input,mode,frame,view,n,seed,radius}=obj
  if(app!==appVersion||rule!==release.rule.id||digest!==release.digest||dataset!==release.id)throw Error('VERSION')
  if(!Object.values(obj).every(s=>typeof s==='string'&&s.length<=80))throw Error('FIELDS')
  const code=[n?'CE2':'CE1',dataset,digest,preset,input,mode,frame,...(n?[n,seed,radius]:[])].join('/')
  const scene={...decodeScene(code),view}
  const canonical=fields(scene)
  if(Object.keys(canonical).length!==Object.keys(obj).length||
     !Object.entries(canonical).every(([k,v])=>v===obj[k])||
     Boolean(scene.ex.truth)!==Boolean(n))throw Error('CONFIG')
  return scene
}
export function fromURL(url){
  const params=new URL(url).searchParams
  if(!params.size)return null
  if(params.size>12||new Set(params.keys()).size!==params.size)throw Error('FORMAT')
  return unpack(Object.fromEntries(params))
}
export async function importConfig(file){
  if(!/\.json$/i.test(file.name)||!['','application/json'].includes(file.type)||file.size>5*1024*1024)throw Error('FILE')
  const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
  // This manifest accepts only flat ASCII identifiers. Reject nested structures
  // and duplicate keys before any data is applied to the active workspace.
  const inner=text.trim().slice(1,-1)
  const entries=inner.split(',')
  if(entries.length>12||entries.some(s=>!/^\s*"[a-z]+"\s*:\s*"[\w.-]+"\s*$/i.test(s)))throw Error('SHAPE')
  const obj=JSON.parse(text)
  if(entries.length!==Object.keys(obj).length)throw Error('DUPLICATE')
  return unpack(obj)
}
export function traceCSV(scene){
  const info=fields(scene)
  const [ref,actual]=traces(scene.ex,scene.index,scene.noise)
  const header=[...Object.keys(info),'source','sample_frame','reference','reading']
  return [header,...actual.map((v,i)=>[...Object.values(info),'fixture',i,ref[i],v])]
    .map(row=>row.join(',')).join('\r\n')+'\r\n'
}
