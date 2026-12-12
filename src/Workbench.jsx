import {Divider} from './Divider.jsx'
export {Divider}
import React,{useEffect,useState,useRef,useMemo} from 'react'
import {Link2,Download,Upload,Copy,X,Palette,ChevronDown} from 'lucide-react'
import {fields,fromURL,link,traceCSV,importConfig} from './links'
import {tr} from './language'
import {encodeScene} from './scenes'
import {sample,pct} from './stats'
import {bits,inputKey,appVersion,release,modeKey} from './examples'
import {download,png,svgFile} from './exports'

export function Transfer({scene,restore,pause,opened}){
 const menu=useRef(),input=useRef(),modal=useRef()
 const [message,set]=useState(''),[url,U]=useState('')
 function error(e){U('');set(e.message==='VERSION'?tr("版本或数据摘要不匹配"):tr("场景无效，未载入。"));modal.current.showModal()}
 useEffect(()=>{
   function load(){
     try{const scene=fromURL(location.href);if(scene)restore(scene)}
     catch(e){error(e)}
   }
   if(!opened.current){opened.current=true;load()}
   const close=e=>{if(menu.current&&!menu.current.contains(e.target))menu.current.open=false}
   const escape=e=>{if(e.key==='Escape')menu.current.open=false}
   document.addEventListener('pointerdown',close)
   document.addEventListener('keydown',escape)
   return ()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',escape)}
 },[])
 async function save(kind){
   menu.current.open=false
   const {ex,index,noise,frame,config}=scene
   const selected=inputKey(ex,index),mode=modeKey(noise)
   const name=['CytoEDA',ex.code,selected,mode,frame].join('_')
   try{
     if(kind==='json')return download(name+'.json',new Blob([JSON.stringify(fields(scene),null,2)],{type:'application/json'}))
     if(kind==='csv')return download(name+'.csv',new Blob(['\ufeff',traceCSV(scene)],{type:'text/csv;charset=utf-8'}))
     const blob=svgFile(document.querySelector('.plot'),{results:[{code:ex.code,input:selected}],selected,
       title:'Y · '+tr("帧 ")+frame,config,mode,app:appVersion,algorithm:'frame series',locator:encodeScene(scene),release:release.id,digest:release.digest})
     if(kind==='svg')return download(name+'.svg',blob)
     download(name+'_'+kind+'x.png',await png(blob,kind))
   }catch{U('');set(tr("导出失败"));modal.current.showModal()}
 }
 const local=location.protocol==='file:'
 async function copy(value){
   try{await navigator.clipboard.writeText(value);set(local?tr("本机链接已复制，仅适用于相同文件路径。"):tr("链接已复制"))}
   catch{set(tr("请手动复制链接"))}
 }
 return <>
 <button className="ico share" title={tr("复制当前场景链接")} onClick={()=>{
   pause();const value=link(scene,location.href);U(value);set('');modal.current.showModal();copy(value)
 }}><Link2/></button>
 <details className="transfer" ref={menu}>
 <summary onClick={pause} title={tr("导出")}><Download/><span>{tr("导出")}</span><ChevronDown/></summary>
 <div className="files">
 <button onClick={()=>save('json')}>JSON · {tr("场景配置")}</button>
 <button onClick={()=>save('csv')}>CSV · {tr("输出响应")}</button>
 {scene.view==='canvas'&&['svg',2,3].map(k=><button key={k} onClick={()=>save(k)}>{k==='svg'?'SVG':'PNG ×'+k} · {tr("输出响应")}</button>)}
 <button onClick={()=>{menu.current.open=false;input.current.click()}}><Upload/>{tr("导入配置")} · JSON</button>
 </div></details>
 <input ref={input} type="file" hidden accept=".json,application/json" onChange={async e=>{
   const file=e.target.files[0];e.target.value=''
   if(file)try{restore(await importConfig(file))}catch(err){error(err)}
 }}/>
 <dialog className="linkDialog" ref={modal}><div className="head"><h2>{url?tr("复制当前场景链接"):tr("场景配置")}</h2><div className="spacer"/><button className="ico" title={tr("关闭")} onClick={()=>modal.current.close()}><X/></button></div>
 {url&&<><textarea dir="ltr" readOnly value={url} onFocus={e=>e.target.select()}/><button onClick={()=>copy(url)}><Copy/>{tr("复制当前场景链接")}</button></>}
 <p role="status">{message}</p></dialog>
 </>
}

export function SummaryPlots({scene,choose,result}){
 const {ex,index,noise,config}=scene
 const [accessible,C]=useState(false)
 const colors=accessible?['#fde737','#c2bc7f','#929069','#666870','#35496c','#002153']:
   ['#11766f','#36988b','#85c9b9','#f3c571','#f58a64','#dc5364']
 const {n,seed}=config
 const grid=useMemo(()=>[0,1,2,3].map(i=>Array.from({length:11},(_,j)=>
    sample(ex,i,noise,{n,seed,radius:j*5}).rate)),[ex,n,seed,noise])
 return <div className="mini">
 <section className="card"><div className="head"><h2>{tr("失败率热图")}</h2><button className="ico" aria-pressed={accessible} title={tr("高对比度")} onClick={()=>C(!accessible)}><Palette/></button></div>
 <div className="tinyGrid" dir="ltr">
 {grid.map((row,i)=><React.Fragment key={i}><span>{bits(i).join('')}</span>
 {row.map((rate,j)=>{
   const label=bits(i).join('')+' ±'+(j/20).toFixed(2)+' · '+pct(rate)
   return <button key={j} title={label} aria-label={label} aria-pressed={index===i&&config.radius===5*j}
    style={{background:colors[Math.round(5*rate)]}} onClick={()=>choose(i,5*j)}/>
 })}</React.Fragment>)}
 <span/><span>0</span><span style={{gridColumn:'6/9'}}>±0.25</span><span style={{gridColumn:'11/13'}}>±0.5</span></div>
 <small dir="ltr">{pct(result.rate)} · ±{(config.radius/100).toFixed(2)}</small>
 </section>
 <section className="card"><div className="head"><h2>{tr("末帧样本")} · 64/{n}</h2></div>
 <svg viewBox="0 0 184 128" dir="ltr" aria-label={tr("末帧样本")}>
 <defs><linearGradient id="meter" x1="0" y1="1" x2="0" y2="0"><stop stopColor="#193a49"/><stop offset="1" stopColor="#57ffc3"/></linearGradient></defs>
 <circle cx="75" cy="64" r="61" fill="#0c2132" stroke="#344860" strokeWidth="2"/>
 {result.samples.slice(0,64).map((value,i)=>{
   const radius=54*Math.sqrt((i+.5)/64),angle=i*2.39996
   return <g key={i} transform={'translate('+(75+radius*Math.cos(angle))+' '+(64+radius*Math.sin(angle))+')'}>
    <title>{'#'+(i+1)+' · '+value.toFixed(4)}</title>
    <circle r="6" fill="#35f4b7" opacity={.13*value}/><circle r="4.2" fill={'rgb('+[25+62*value,58+197*value,73+122*value].join(',')+')'}/>
   </g>
 })}
 <rect x="147" y="14" width="7" height="100" fill="url(#meter)"/>
 {[0,.5,1].map(v=><text key={v} x="159" y={118-100*v} fontSize="11" fill="#385367">{v}</text>)}
 </svg><small dir="ltr">{result.input} · Y ∈ [0, 1]</small>
 </section></div>
}
