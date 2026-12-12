import React,{useEffect,useRef,useState} from 'react'
import {Dna,ChevronDown,Download,Upload,Link2,Bookmark,Trash2,X,Clipboard,Plus,Activity} from 'lucide-react'
import {tr} from './language'
import {library,version,start,projectURL,readSaved,changeSaved,unpack} from './projects'
import {label} from './snapshotLabels'
import {modes} from './snapshots'
import {OfflineAction} from './SnapshotInfo'
import LanguagePicker from './LanguagePicker'

const canonical=library.map(p=>({...p,graph:start(p).graph}))
export default function Studio({lang,setLang,snapshot,load,file,view:signalMode,setView,playing,play,preset,activeData,mode,setMode,offline,showOffline,simulating,runLive,cancelLive,saveGraph,saveRows,saveImage}){
 const dialog=useRef(),menu=useRef()
 const [view,page]=useState(''),[records,list]=useState([]),[problem,error]=useState('')
 const [name,type]=useState(''),[link,address]=useState(''),[removing,confirm]=useState('')
 const [copied,done]=useState(false)
 function read(){
   try{list(readSaved());error('')}
   catch{error(tr("本地存储不可用或记录已损坏。原记录未改动，请复制定位码保留场景。"));list([])}
 }
 function open(which){
   play(false)
   menu.current.open=false
   page(which);error('');confirm('');done(false)
   if(which==='saved'){read();type('')}
   else address(projectURL(snapshot,location.href))
   dialog.current.showModal()
 }
 function mutate(title,state){
   try{list(changeSaved(title,state));error('');confirm('');type('')}
   catch(e){error(e.message==='NAME'?tr("名称为空或已存在。"):tr("无法保存，请导出 JSON。"))}
 }
 async function copy(){
   try{await navigator.clipboard.writeText(link);done(true)}
   catch{dialog.current.querySelector('textarea')?.select();error(tr("请手动复制链接"))}
 }
 useEffect(()=>{
   const outside=e=>{if(!menu.current.contains(e.target))menu.current.open=false}
   const escape=e=>{if(e.key==='Escape')menu.current.open=false}
   window.addEventListener('pointerdown',outside)
   window.addEventListener('keydown',escape)
   return ()=>{window.removeEventListener('pointerdown',outside);window.removeEventListener('keydown',escape)}
 },[])
 return <div className="studioTop">
   <h1 dir="ltr"><Dna/>CytoEDA <code>v{version} · Bio-EDA</code></h1>
   <div className="presetStrip" dir="ltr">{canonical.map(p=><button key={p.key} title={p.formula} data-case={p.key}
     aria-pressed={p.formula===snapshot.expression&&snapshot.graph.target===p.graph.target&&snapshot.graph.nodes.length===p.graph.nodes.length&&snapshot.graph.nodes.every((n,i)=>n.id===p.graph.nodes[i].id&&String(n.pins)===String(p.graph.nodes[i].pins))}
     onClick={()=>load(start(p))}>{p.key==='or'?tr("OR 级联"):p.key==='nor'?tr("NOR 单门"):p.key==='majority'?tr("多数表决"):p.name}</button>)}</div>
   {(preset||activeData||!offline)?<div className="presetStrip snapStrip" role="group" aria-label={label('mode')}>
    {[...modes,'logic'].map(id=><button key={id} data-mode={id} onClick={()=>setMode(id)}
      aria-pressed={mode===id}>{label(id)}</button>)}
   </div>:<div className="presetStrip viewStrip">{[['signals',tr("逻辑信号")],['matrix',tr("节点状态")]].map(([id,label])=><button key={id} aria-pressed={signalMode===id} onClick={()=>setView(id)}>{label}</button>)}</div>}
   <div className="studioActions">
    {offline?<OfflineAction onClick={showOffline}/>:<>
      <button type="button" className="runLiveBtn" disabled={simulating} title={label('runLive')} onClick={runLive}>
        <Activity/><span>{simulating?label('running'):label('runLive')}</span>
      </button>
      {simulating&&<button type="button" className="cancelLiveBtn" title={label('cancel')} onClick={cancelLive}>
        <X/><span>{label('cancel')}</span>
      </button>}
    </>}
    <button className="walkInputs primary" onClick={()=>play(!playing)}>{playing?tr("暂停"):activeData&&mode!=='logic'?label('start'):tr("遍历输入")}</button>
    <button className="myGraphs" title={tr("我的场景")} onClick={()=>open('saved')}><Bookmark/><span>{tr("我的场景")}</span></button>
    <button className="share" title={tr("复制当前场景链接")} onClick={()=>open('link')}><Link2/></button>
    <button className="loadNet" title={tr("导入逻辑图")} onClick={()=>{play(false);file.current.click()}}><Upload/><span>JSON</span></button>
    <details ref={menu} className="downloadMenu" onToggle={e=>{if(e.currentTarget.open)play(false)}}>
      <summary><Download/>{tr("导出")}<ChevronDown/></summary>
      <div onClick={()=>menu.current.open=false}>
       <button className="saveNet" onClick={saveGraph}>JSON · {tr("逻辑画布")}</button>
       <button className="saveTruth" onClick={saveRows}>CSV · {tr("真值表")}</button>
       {['svg','2','3'].map(f=><button key={f} data-image={f} onClick={()=>saveImage(f)}>{f==='svg'?'SVG':'PNG ×'+f} · {tr("逻辑画布")}</button>)}
      </div>
    </details>
    <LanguagePicker value={lang} onChange={setLang}/>
   </div>
   <dialog className="projectDialog" ref={dialog} onClose={()=>page('')}>
    <div className="dialogTitle"><h2>{view==='link'?tr("复制当前场景链接"):tr("我的场景")}</h2>
      <button title={tr("关闭")} onClick={()=>dialog.current.close()}><X/></button></div>
    {view==='link'?<>
      <textarea dir="ltr" readOnly value={link} onFocus={e=>e.target.select()}/>
      <p>{location.protocol==='file:'?tr("本地链接需要相同文件路径，跨设备请导出 JSON。"):tr("链接包含当前逻辑图、表达式和输入行。")}</p>
      <button className="primary" onClick={copy}><Clipboard/>{copied?tr("链接已复制"):tr("复制当前场景链接")}</button>
    </>:<>
      <form onSubmit={e=>{e.preventDefault();mutate(name,snapshot)}}>
        <input maxLength="60" placeholder={tr("场景名称")} aria-label={tr("场景名称")} value={name} onChange={e=>type(e.target.value)}/>
        <button disabled={!name.trim()} className="primary"><Plus/>{tr("保存")}</button>
      </form>
      <p>{tr("仅保存在本机浏览器中。")} {records.length} / 40</p>
      {records.map(item=><div className="savedGraph" key={item.name}>
        <button onClick={()=>{load(unpack(item.code));dialog.current.close()}}>{item.name}</button>
        {removing===item.name?<><button onClick={()=>confirm('')}>{tr("取消")}</button>
          <button onClick={()=>mutate(item.name)}>{tr("确认删除")}</button></>:
          <button title={tr("删除场景")} onClick={()=>confirm(item.name)}><Trash2/></button>}
      </div>)}
    </>}
    {problem&&<p role="alert">{problem}</p>}
   </dialog>
 </div>
}
