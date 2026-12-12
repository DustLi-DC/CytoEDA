import {tr} from './language.js'
import React,{useEffect,useRef,useState} from 'react'
import {Archive,ArrowUpRight,Bookmark,Check,ChevronRight,Copy,Database,FileText,FolderOpen,Search,Trash2,X} from 'lucide-react'
import {appVersion,release,rule,inputKey,modeKey,readout,traces} from './examples'
import {encodeScene,decodeScene,loadScenes,saveScene,removeScene,storageKey} from './scenes'
import './records.css'

function brief({ex,index,noise,frame,config}){
  return [ex.code,tr(ex.name),ex.truth?tr("输入 ")+inputKey(ex,index):null,noise?tr("扰动示例"):tr("参考模式"),config?'N='+config.n+' ±'+(config.radius/100)+' #'+config.seed:tr("第 ")+frame+tr(" 帧")].filter(Boolean).join(' · ')
}

function CopyText({text,label}){
  const [state,set]=useState('')
  const ref=useRef()
  async function copy(){
    try{
      await navigator.clipboard.writeText(text)
      set(tr("已复制"))
    }catch{set(tr("请手动复制"))}
  }
  useEffect(()=>{
    if(state===tr("请手动复制")){ref.current.focus();ref.current.select()}
    if(state===tr("已复制")){const timer=setTimeout(()=>set(''),2000);return ()=>clearTimeout(timer)}
  },[state])
  return <div className="copyline">
    <button type="button" className="textbtn" onClick={copy}>{state===tr("已复制")?<Check/>:<Copy/>}{state||label}</button>
    {state===tr("请手动复制")&&<textarea aria-label={label} readOnly ref={ref} value={text}/>}
  </div>
}

function Origin({scene}){
  const {ex,index,noise,frame}=scene
  const key=inputKey(ex,index)
  const score=traces(ex,index,noise)[1][frame]
  const row=ex.truth?readout(ex,index,noise):null
  const inputPath=ex.truth?'truth['+index+']':''
  const endPath=noise?'end['+index+']':inputPath
  const pointer='cases['+release.cases.indexOf(ex)+'].'
  const records=row?[
    [tr("预期 Y"),row.expected,tr("逻辑定义"),pointer+inputPath],
    [tr("末帧输出"),row.value.toFixed(2),noise?tr("人工设定"):tr("逻辑定义"),pointer+endPath],
    [tr("通过条件"),row.expected?'≥ '+rule.high.toFixed(2):'≤ '+rule.low.toFixed(2),tr("教学约定"),row.expected?'rule.high':'rule.low']
  ]:[]
  records.push([tr("第 ")+frame+tr(" 帧读数"),score.toFixed(2),tr("演示曲线"),'frames.mjs · series'])
  return <>
    <div className="origin-title"><div><small>{tr("当前记录")}</small><h3>{tr(ex.name)}</h3></div>
    <span>{row?tr("输入 ")+key:tr("周期信号")}</span><span>{noise?tr("扰动示例"):tr("参考模式")}</span></div>
    <div className="record-table">
      <div><span>{tr("字段")}</span><span>{tr("读数")}</span><span>{tr("依据")}</span><span>{tr("字段位置")}</span></div>
      {records.map(([label,value,source,path])=><div key={label}>
        <span>{label}</span><b>{value}</b><span>{source}</span><code>{path}</code>
      </div>)}
    </div>
    <p>{row?tr("矩阵按第 100 帧判定。当前帧由关键帧插值得到，拖动游标只改变当前读数。"):tr("周期信号由预设正弦曲线绘制，不参与逻辑判定。")}{tr("数值无量纲，帧号不代表物理时间。所有示例均为教学数据，未引用文献数值。")}</p>
    <div className="origin-meta">
      <h3>{tr("版本记录")}</h3>
      <dl>
        <dt>{tr("数据版本")}</dt><dd>{release.id} · {release.published}</dd>
        <dt>{tr("来源与载入")}</dt><dd>{tr("教学示例 · 离线内置")}</dd>
        <dt>{tr("记录键")}</dt><dd>{ex.id} / {key} / {modeKey(noise)} / {frame}</dd>
        <dt>{tr("软件版本")}</dt><dd>CytoEDA v{appVersion}{row?' · '+rule.id:''}</dd>
      </dl>
      <details><summary>{tr("查看来源文件与 SHA-256")}</summary>
        <p>{tr("目录 ")}<code>data/{release.id}/</code>{tr("。本地构建按 versions.json 逐文件核验。文献记录只用于背景页。")}</p>
        {Object.entries({...release.hashes,[tr("整组摘要")]:release.digest}).map(([name,value])=><div className="digest" key={name}>{name}<code>{value}</code></div>)}
      </details>
    </div>
    <div className="locator"><span>{tr("定位码可在「我的场景」中恢复当前视图")}</span><CopyText label={tr("复制定位码")} text={encodeScene(scene)}/></div>
  </>
}

function Saved({scene,restore}){
  const code=encodeScene(scene)
  const [store,setStore]=useState(loadScenes)
  const existing=store.items.find(i=>i.code===code)
  const [name,rename]=useState(existing?.name??brief(scene).slice(0,48))
  const [query,Q]=useState(''), [location,L]=useState(''),[confirm,C]=useState(null)
  const [error,report]=useState(''), [note,notify]=useState('')
  useEffect(()=>{
    const refresh=e=>{if(e.key===storageKey||e.key===null)setStore(loadScenes())}
    window.addEventListener('storage',refresh)
    return ()=>window.removeEventListener('storage',refresh)
  },[])
  function handle(fn){
    notify('');report('')
    try{fn()}catch(e){report(e.message)}
  }
  function open(text){handle(()=>restore(decodeScene(text)))}
  const results=store.items.map(item=>{
    try{return {...item,subtitle:brief(decodeScene(item.code))}}
    catch(e){return {...item,problem:e.message}}
  }).filter(item=>[item.name,item.subtitle,item.app].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <>
    <form className="save-box" onSubmit={e=>{
      e.preventDefault()
      handle(()=>{
        setStore({items:saveScene(code,name)})
        notify(existing?tr("名称已更新"):tr("场景已保存在此浏览器"))
      })
    }}>
      <label htmlFor="sceneName">{existing?tr("编辑当前场景名称"):tr("将当前视图存为场景")}</label>
      <div className="inline-field"><input id="sceneName" maxLength={48} required value={name} onChange={e=>rename(e.target.value)}/>
      <button className="primary" disabled={!!store.error}><Bookmark/>{existing?tr("更新"):tr("保存")}</button></div>
      <div className="locator"><span>{tr("仅在当前浏览器本地保存。移动文件或清除站点数据前请复制定位码。")}</span><CopyText label={tr("复制定位码")} text={code}/></div>
    </form>
    <form className="inline-field" onSubmit={e=>{e.preventDefault();open(location)}}>
      <input value={location} onChange={e=>L(e.target.value)} aria-label={tr("场景定位码")} placeholder={tr("粘贴定位码，恢复指定版本的场景")} maxLength={180} required/>
      <button className="reset">{tr("恢复")}</button>
    </form>
    {(store.error||error||note)&&<p className={store.error||error?'warn':'info'} role="status">{store.error||error||note}</p>}
    <div className="saved-head"><h3>{tr("已保存 · ")}{store.items.length}</h3><label><Search/><input type="search" aria-label={tr("搜索场景")} placeholder={tr("搜索名称、输入或案例")} value={query} onChange={e=>{Q(e.target.value);C(null)}}/></label></div>
    {!results.length&&<div className="no-scenes"><FolderOpen/>{store.items.length?tr("没有匹配的场景"):tr("保存后，可从这里返回同一案例、输入和帧。")}</div>}
    {results.map(item=><div className="stored" key={item.code}>
      <button className="saved-link" type="button" disabled={!!item.problem} onClick={()=>open(item.code)}>
        <span><b>{item.name}</b><small>{item.subtitle||item.problem}</small><small>{new Date(item.created).toLocaleDateString(document.documentElement.lang)} · v{item.app}</small></span>
        {!item.problem&&<ChevronRight/>}
      </button>
      {item.problem&&<CopyText label={tr("复制原定位码")} text={item.code}/>}
      {confirm===item.code?<div className="delete">
        <button onClick={()=>C(null)}>{tr("取消")}</button>
        <button onClick={()=>handle(()=>{setStore({items:removeScene(item.code)});C(null);notify(tr("已移除此场景"))})}>{tr("确认删除")}</button>
      </div>:<button title={tr("删除场景")} className="ico" onClick={()=>C(item.code)}><Trash2/></button>}
    </div>)}
  </>
}

function Papers(){
  return <><div className="context-intro"><FileText/><div><h3>{tr("公开文献中的汇总结果")}</h3><p>{tr("以下数字属于原论文，未用于生成案例曲线或判定阈值。可点击出处核对。")}</p></div></div>
    {release.references.map(r=><article className="paper" key={r.key}>
      <h3 lang="en">{r.title}</h3><p lang="en">{r.citation}</p>
      <div className="figures">{r.metrics.map(m=><div key={tr(m.label)}><small>{tr(m.label)}</small><strong>{m.percent!=null?m.percent+'%':m.count+' / '+m.total}</strong></div>)}</div>
      <p>{tr("两项统计的计数单位分别是电路和输出状态。一个电路可以对应多个输出状态，不能把后一项当成前一项的通过比例。")}</p>
      <div className="ref-link"><a href={r.url} target="_blank" rel="noopener noreferrer">{tr(r.locator)} <ArrowUpRight/></a><small>{tr("核对日期 ")}{r.checked}</small></div>
      <a href={'https://doi.org/'+r.doi} target="_blank" rel="noopener noreferrer">DOI {r.doi} <ArrowUpRight/></a>
    </article>)}
  </>
}

export default function Records({scene,tab,close,restore}){
  const dialog=useRef(null)
  const [page,setPage]=useState(tab)
  useEffect(()=>{dialog.current.showModal()},[])
  return <dialog className="records" aria-labelledby="rec-title" ref={dialog} onClose={close}
    onClick={e=>{if(e.target===dialog.current)dialog.current.close()}}>
    <div className="records-shell">
      <div className="head"><h2 id="rec-title"><Database/>{tr("案例与来源")}</h2><div className="spacer"/><button title={tr("关闭")} className="ico" onClick={()=>dialog.current.close()}><X/></button></div>
      <nav aria-label={tr("案例与来源")}>{[[tr("读数来源"),Database],[tr("我的场景"),Archive],[tr("文献背景"),FileText]].map(([text,Icon],i)=>
        <button key={i} aria-pressed={page===i} onClick={()=>setPage(i)}><Icon/>{text}</button>)}</nav>
      <div className="record-scroll" key={page}>
        {page===0?<Origin scene={scene}/>:page===1?<Saved scene={scene} restore={view=>{restore(view);dialog.current.close()}}/>:<Papers/>}
      </div>
    </div>
  </dialog>
}
