import {tr} from './language.js'
import {appVersion, inputKey, modeKey, presets, release} from './examples.js'

// The complete release digest is part of the locator. Never restore by title alone.
import {checkConfig} from './stats.js'
export function encodeScene({ex,index,noise,frame,config,view}) {
  if(!presets.includes(ex)||typeof noise!=='boolean'||!Number.isInteger(index)||index<0||index>(ex.truth?3:0)||!Number.isInteger(frame)||frame<0||frame>100)
    throw Error(tr("输入、模式或帧号无效。"))
  const base=[release.id,release.digest,ex.code,inputKey(ex,index),modeKey(noise),frame]
  if(config){
    checkConfig(config)
    if(!ex.truth)throw Error(tr("周期信号不支持判定。"))
    return [view==='canvas'?'CE3':'CE2',...base,config.n,config.seed,config.radius].join('/')
  }
  return ['CE1',...base].join('/')
}
export function decodeScene(text) {
  if(typeof text!=='string'||text.length>180)throw Error(tr("定位码格式无效。"))
  const fields=text.trim().split('/')
  const [format,id,hash,code,input,mode,t]=fields
  if(!((fields.length===7&&format==='CE1')||(fields.length===10&&['CE2','CE3'].includes(format)))||!/^teaching-\d+$/.test(id)||!/^[0-9a-f]{64}$/.test(hash))
    throw Error(tr("定位码不完整，请复制整段内容。"))
  if(id!==release.id||hash!==release.digest)
    throw Error(tr("当前工作台缺少匹配的数据版本，请使用原版离线文件。"))
  const ex=presets.find(item=>item.code===code)
  if(!ex)throw Error(tr("当前版本没有此案例。"))
  if(!(ex.truth?/^[01]{2}$/.test(input):input==='--')||!['ref','demo'].includes(mode)||!/^(0|[1-9]\d?|100)$/.test(t))
    throw Error(tr("输入、模式或帧号无效。"))
  const result={ex,index:ex.truth?parseInt(input,2):0,noise:mode==='demo',frame:Number(t)}
  if(format==='CE3')result.view='canvas'
  if(format==='CE2'||format==='CE3'){
    const [n,seed,radius]=fields.slice(7)
    if(!ex.truth||![n,seed,radius].every(s=>/^(0|[1-9]\d*)$/.test(s)))throw Error(tr("统计配置无效。"))
    try{result.config=checkConfig({n:+n,seed:+seed,radius:+radius})}
    catch{throw Error(tr("统计配置无效。"))}
  }
  return result
}

export const storageKey='cytoeda:scenes:1'
export function loadScenes() {
  try{
    const raw=window.localStorage.getItem(storageKey)
    if(raw===null)return {items:[]}
    const items=JSON.parse(raw)
    if(!Array.isArray(items)||items.some(item=>!item||typeof item.name!=='string'||!item.name.trim()||
        typeof item.code!=='string'||typeof item.app!=='string'||typeof item.created!=='string'||
        !Number.isFinite(Date.parse(item.created)))||new Set(items.map(i=>i.code)).size!==items.length)throw Error()
    return {items}
  }catch{
    return {items:[],error:tr("本地存储不可用或记录已损坏。原记录未改动，请复制定位码保留场景。")}
  }
}
export function saveScene(code,name) {
  decodeScene(code)
  const title=name.trim()
  if(!title||title.length>48)throw Error(tr("名称需为 1 至 48 个字符。"))
  const {items,error}=loadScenes()
  if(error)throw Error(error)
  const previous=items.find(i=>i.code===code)
  const entry={code,name:title,app:appVersion,created:previous?.created??new Date().toISOString()}
  return write([entry,...items.filter(i=>i.code!==code)])
}
export function removeScene(code) {
  const {items,error}=loadScenes()
  if(error)throw Error(error)
  return write(items.filter(i=>i.code!==code))
}
function write(items) {
  try{window.localStorage.setItem(storageKey,JSON.stringify(items))}
  catch{throw Error(tr("浏览器未能保存更改，请检查存储空间或复制定位码。"))}
  return items
}

