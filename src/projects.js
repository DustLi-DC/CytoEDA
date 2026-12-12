import metadata from '../package.json' with {type:'json'}
import {synthesize,truthOf,analyze} from './logic.js'
export const version=metadata.version
export const library=[
 {key:'or',name:'OR',formula:'A | B',n:2},
 {key:'nor',name:'NOR',formula:'!(A | B)',n:2},
 {key:'xor',name:'XOR',formula:'A ^ B',n:2},
 {key:'majority',name:'2 / 3',formula:'(A & B) | (A & C) | (B & C)',n:3}
]
const WORKSPACES=new Set(['circuit','repressilator','regulondb','guide','about'])
const MODES=new Set(['ideal','resource_constrained','logic'])
const TABS=new Set(['overview','scope','heatmap','units','diagnose'])
const STRATS=new Set(['baseline_greedy','ideal_sa','resource_aware_sa'])

export function start(preset=library[0]){
  const {formula:expression,n}=preset
  return {graph:synthesize(n,truthOf(expression,n)),expression,index:1}
}
function validateView(v){
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('FORMAT')
  const workspace=v.workspace??'circuit'
  const mode=v.mode??'resource_constrained'
  const time=v.time??330
  const deckTab=v.deckTab??'overview'
  const gridStrategy=v.gridStrategy??'resource_aware_sa'
  const gridCell=v.gridCell??null
  const caseCode=v.caseCode??null
  const params=v.params??null
  const assignment=v.assignment??null
  if(!WORKSPACES.has(workspace)||!MODES.has(mode)||!TABS.has(deckTab)||!STRATS.has(gridStrategy))throw Error('FORMAT')
  if(typeof time!=='number'||!Number.isFinite(time)||time<0||time>2000)throw Error('FORMAT')
  let cleanCell=null
  if(gridCell!==null){
    if(!Array.isArray(gridCell)||gridCell.length!==2||!Number.isInteger(gridCell[0])||!Number.isInteger(gridCell[1])
      ||gridCell[0]<0||gridCell[0]>10||gridCell[1]<0||gridCell[1]>10)throw Error('FORMAT')
    cleanCell=[gridCell[0],gridCell[1]]
  }
  if(caseCode!==null&&(typeof caseCode!=='string'||caseCode.length>32))throw Error('FORMAT')
  let cleanParams=null
  if(params!==null){
    if(typeof params!=='object'||Array.isArray(params))throw Error('FORMAT')
    const {l_bg,c_scale,repeats,omega}=params
    if(![l_bg,c_scale,repeats,omega].every(x=>typeof x==='number'&&Number.isFinite(x)))throw Error('FORMAT')
    if(l_bg<0||l_bg>20||c_scale<0||c_scale>20||!Number.isInteger(repeats)||repeats<1||repeats>200||omega<10||omega>500)throw Error('FORMAT')
    cleanParams={l_bg,c_scale,repeats,omega}
  }
  let cleanAssign=null
  if(assignment!==null){
    if(typeof assignment!=='object'||Array.isArray(assignment))throw Error('FORMAT')
    const entries=Object.entries(assignment)
    if(entries.length>30)throw Error('FORMAT')
    cleanAssign={}
    for(const [k,val] of entries.sort((a,b)=>a[0].localeCompare(b[0]))){
      if(typeof k!=='string'||!k||k.length>32||typeof val!=='string'||!val||val.length>64)throw Error('FORMAT')
      cleanAssign[k]=val
    }
  }
  return {
    workspace,
    mode,
    time:Math.round(time*100)/100,
    deckTab,
    gridStrategy,
    gridCell:cleanCell,
    caseCode,
    params:cleanParams,
    assignment:cleanAssign,
  }
}
function validate(s){
  if(!s||s.version!==version)throw Error('VERSION')
  analyze(s.graph)
  if(typeof s.expression!=='string'||s.expression.length>256||!Number.isInteger(s.index)||s.index<0||s.index>=s.graph.target.length)throw Error('FORMAT')
  const out={expression:s.expression,index:s.index,graph:s.graph}
  if(s.view!==undefined)out.view=validateView(s.view)
  return out
}
export function pack(snapshot){
  const raw=JSON.stringify({version,...validate({...snapshot,version})})
  return btoa(String.fromCharCode(...new TextEncoder().encode(raw))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}
export function unpack(code){
  if(typeof code!=='string'||code.length>16000||!/^[a-zA-Z0-9_-]+$/.test(code))throw Error('FORMAT')
  const bytes=Uint8Array.from(atob(code.replaceAll('-','+').replaceAll('_','/')),ch=>ch.charCodeAt(0))
  const obj=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  const decoded=validate(obj)
  if(pack(decoded)!==code)throw Error('FORMAT')
  return decoded
}
export function projectURL(snapshot,base){
  const url=new URL(base)
  url.search=''
  url.hash='logic='+pack(snapshot)
  return url.href
}
export function readProject(url){
  const location=new URL(url)
  if(location.hash.startsWith('#logic='))return unpack(location.hash.slice(7))
  if(location.searchParams.has('dataset')||location.hash.startsWith('#scene='))throw Error('VERSION')
  return start()
}
const key='cytoeda:logic:projects:'+version
export function readSaved(){
  const data=JSON.parse(localStorage.getItem(key)??'[]')
  if(!Array.isArray(data)||data.length>40)throw Error('STORAGE')
  data.forEach(item=>{
    if(typeof item?.name!=='string'||item.name.length>60||!item.name.trim())throw Error('STORAGE')
    unpack(item.code)
  })
  return data
}
export function changeSaved(name,snapshot){
  const current=readSaved()
  const title=name.trim()
  if(!title||title.length>60)throw Error('NAME')
  if(snapshot&&current.some(item=>item.name===title))throw Error('NAME')
  const next=snapshot?[{name:title,code:pack(snapshot)},...current]:current.filter(item=>item.name!==title)
  if(next.length>40)throw Error('LIMIT')
  localStorage.setItem(key,JSON.stringify(next))
  return next
}
