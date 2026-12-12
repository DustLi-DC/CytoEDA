import {tr,languages,setLanguage,language} from './language.js'
import LanguagePicker from './LanguagePicker'
import './style.css'
import React,{useState,useEffect,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {BookOpen,FlaskConical,PanelLeftClose,PanelLeftOpen,ChevronRight,CheckCircle2,AlertCircle,Table2,ScanLine,RotateCcw,X,Layers3,Play,Pause,Menu,Maximize,Minimize,MousePointer2} from 'lucide-react'
import Diagram,{Gate} from './Diagram'
import Chart,{Timeline} from './Chart'
import {Divider,Transfer,SummaryPlots} from './Workbench'
import {PanelRightOpen,PanelRightClose} from 'lucide-react'
import {Bookmark} from 'lucide-react'
import {presets,bits,readout,traces,rule,appVersion} from './examples'
import Records from './Records'
import {ChartColumn,Workflow} from 'lucide-react'
import {defaults,evaluate} from './stats'
import Analysis,{Controls} from './Analysis'
import LogicEditor from './LogicEditor'
import {synthesize} from './logic'

import './language.css'
import './workspace.css'
const low=rule.low.toFixed(2),high=rule.high.toFixed(2)

function Brand(){
 return <div className="brand"><svg viewBox="0 0 36 36" width="35" height="35" fill="none">
 <rect width="36" height="36" rx="11" fill="#08796e"/>
 <g stroke="white" strokeLinecap="round" strokeWidth="2.4">
 <path d="M9 28C9 16 27 20 27 8M9 8C9 20 27 16 27 28"/>
 <path d="M11 11H25M11 25H25" stroke="#91f1dc"/></g>
 </svg>Cyto<span>EDA</span></div>
}
function Status({ok}){
 return <span className={'status '+(ok?'':'fail')}>{ok?<CheckCircle2/>:<AlertCircle/>}{ok?tr("通过"):tr("未通过")}</span>
}
function Guide({close}){
 const ref=useRef()
 useEffect(()=>{ref.current.showModal()},[])
 return <dialog ref={ref} onClose={close} onClick={e=>e.target===ref.currentTarget&&ref.current.close()}>
 <article><div className="head"><h2><BookOpen/>{tr("使用指南")}</h2><div className="spacer"/><button className="ico" title={tr("关闭")} onClick={()=>ref.current.close()}><X/></button></div>
 <div className="guide"><h3>{tr("从一行输入开始")}</h3>
 <p>{tr("选择 OR 级联，在下方矩阵中点选 A = 1、B = 0。也可以点击画布上的 A 或 B，直接翻转输入。")}</p>
 <h3>{tr("比较两组读数")}</h3><p>{tr("在“参考模式”和“扰动示例”之间切换。虚线是参考曲线，实线是当前演示值。拖动时间条或点击曲线，观察画布上 Y 的同步变化。")}</p>
 <h3>{tr("核对末帧判定")}</h3><p>{tr("矩阵与详情始终使用第 100 帧。预期 0 时读数需 ≤ ")}{low}{tr("，预期 1 时需 ≥ ")}{high}{tr("。周期信号只展示各时刻的读数。")}</p>
 <h3>{tr("保留当前读数")}</h3><p>{tr("点击顶部“教学演示数据”查看字段来源。用书签按钮保存场景，或在相同数据版本的工作台粘贴定位码，还原案例、输入、模式和帧号。")}</p>
 <p className="notice">{tr("本原型使用手工设定的归一化示例读数和插值动画。帧号没有物理时间单位，示例不代表生物实验或模型预测。")}</p></div></article></dialog>
}
function Matrix({results,rows,index,select,data,wave,frame,jump}){
 return <section className="card matrix">
 <div className="head"><h2><Table2/>{wave?tr("信号采样"):tr("输入判定矩阵")}</h2><div className="spacer"/>
 {wave?<small>{tr("点击行定位")}</small>:<span className="summary"><b>{rows.filter(r=>r.ok).length} / 4</b>{tr(" 通过")}</span>}</div>
 <table><thead><tr>{(wave?[tr("演示帧"),tr("参考值"),tr("演示值"),tr("差值"),'']:[tr("输入 A"),tr("输入 B"),tr("预期 Y"),tr("末帧输出"),tr("判定"),tr("95% Wilson 区间"),'']).map(s=><th key={s} className={!wave&&s===tr("95% Wilson 区间")?'ci':''}>{!wave&&s===tr("95% Wilson 区间")?<span title={tr("失败率")+' · '+s}>{tr("失败率")} · 95% CI</span>:s}</th>)}</tr></thead>
 <tbody>{(wave?[0,25,50,75,100]:rows).map(r=>{
 const i=wave?r:r.i,active=wave?i===frame:i===index,choose=()=>wave?jump(i):select(i)
 return <tr key={i} aria-selected={active} className={active?'active':''} tabIndex="0" onClick={choose} onKeyDown={e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();choose()}}}>
 {wave?<><td>{i}</td><td>{data[0][i].toFixed(2)}</td><td>{data[1][i].toFixed(2)}</td><td>{(data[1][i]-data[0][i]).toFixed(2)}</td></>:
 <>{[...bits(i),r.expected].map((v,j)=><td key={j}><span className={'bit b'+v}>{v}</span></td>)}<td>{r.value.toFixed(2)}</td><td><Status ok={r.ok}/></td><td dir="ltr" className="ci">{results[i].ci.map(v=>(v*100).toFixed(1)).join('–')}%</td></>}
 <td>{active?<ChevronRight/>:null}</td></tr>})}</tbody></table>
 </section>
}
function Details({row,data,frame}){
 const value=row?row.value:data[1][frame]
 const label=row?(row.expected?'≥ '+high:'≤ '+low):''
 const reason=!row?tr("周期曲线按帧读取，不参与逻辑判定。"):row.ok?tr("末帧输出满足预期 ")+row.expected+tr(" 的判定条件。"):row.status==='REVERSED'?tr("末帧输出与预期相反。"):row.status==='GRAY'?tr("末帧输出落入灰区，未达到预期 ")+row.expected+tr(" 的判定条件。"):tr("缺少有效读数。")
 return <section className="card details">
 <div className="head"><h2><ScanLine/>{row?tr("判定详情"):tr("当前读数")}</h2><div className="spacer"/>{row?<Status ok={row.ok}/>:<small>{tr("第 ")}{frame}{tr(" 帧")}</small>}</div>
 <div className="body">
 <div className="metrics">
 <div><small>{row?tr("当前输入"):tr("参考值")}</small><strong>{row?bits(row.i).join(' '):data[0][frame].toFixed(2)}</strong></div>
 <div><small>{row?tr("末帧输出"):tr("演示值")}</small><strong className="accent">{value.toFixed(2)}</strong></div>
 <div><small>{row?tr("通过条件"):tr("差值")}</small><strong>{row?label:(value-data[0][frame]).toFixed(2)}</strong></div>
 </div>
 <div className={'scale '+(!row?'wave':'')}><i style={{left:value*100+'%'}}/></div>
 <div className="labels"><span>0</span>{row&&<><span>{low}</span><span>{tr("灰区")}</span><span>{high}</span></>}<span>1</span></div>
 <div className="reason">{row&&<Status ok={row.ok}/>}{reason}</div></div>
 </section>
}
function App(){
 const [editor,edit]=useState(false)
 const projects=useRef(new Map())
 const opened=useRef(false)
 const [lang,Lang]=useState(language)
 const [ex,E]=useState(presets[0]),[index,I]=useState(presets[0].start),[noise,N]=useState(true)
 const [panel,setPanel]=useState(null)
 function openRecords(page){R(false);setPanel(page)}
 const [analysis,A]=useState(false),[config,K]=useState(defaults)
 function restore(scene){change(scene.ex);I(scene.index);N(scene.noise);F(scene.frame);A(scene.view?scene.view==='analysis':!!scene.config);Hide(false);K(scene.config??defaults)}
 const [frame,F]=useState(75),[running,R]=useState(false),[guide,G]=useState(false)
 const [collapsed,C]=useState(false),[drawer,D]=useState(false),[big,B]=useState(false),[full,H]=useState(false),[rev,V]=useState(0)
 const defaultRight=()=>Math.max(490,Math.min(850,Math.round(innerWidth/3)))
 const defaultLeft=()=>Math.max(248,Math.min(360,Math.round(innerWidth*.17)))
 const [right,Wide]=useState(defaultRight),[left,Side]=useState(defaultLeft),[hidden,Hide]=useState(false)
 const [speed,rate]=useState(1),[loop,repeat]=useState(false)
 const scene={ex,index,noise,frame,config:ex.truth?config:null,view:analysis?'analysis':'canvas'}
 const results=React.useMemo(()=>ex.truth?evaluate(ex,noise,config):[],[ex,noise,config])
 const wave=!ex.truth,rows=wave?[]:[0,1,2,3].map(i=>readout(ex,i,noise)),data=traces(ex,index,noise)
 function change(p){E(p);I(p.start);D(false);R(false);F(75);V(v=>v+1);if(!p.truth)A(false)}
 function reset(){change(presets[0]);N(true);C(false);K(defaults);A(false);Hide(false);Side(defaultLeft());Wide(defaultRight());rate(1);repeat(false)}
 const jump=f=>{R(false);F(f)}
 useEffect(()=>{
   if(!running)return
   const timer=setInterval(()=>F(f=>f===100&&loop?0:Math.min(100,f+1)),75/speed)
   return ()=>clearInterval(timer)
 },[running,speed,loop])
 useEffect(()=>{if(frame===100&&!loop)R(false)},[frame,loop])
 useEffect(()=>{
   const key=e=>{if(e.key==='Escape'){B(false);D(false)}}
   const resize=()=>{if(window.innerWidth>1280)D(false);else C(false)};window.addEventListener("resize",resize)
   const screen=()=>H(!!document.fullscreenElement)
   document.addEventListener('keydown',key);document.addEventListener('fullscreenchange',screen)
   return ()=>{window.removeEventListener("resize",resize);document.removeEventListener("keydown",key);document.removeEventListener('fullscreenchange',screen)}
 },[])
 const toggle=()=>{if(frame===100)F(0);R(!running)}
 if(editor)return <LogicEditor initial={projects.current.get(ex.id)}
   save={snapshot=>projects.current.set(ex.id,snapshot)} close={()=>edit(false)}/>
 return <div className={'app '+(collapsed?'collapsed ':'')+(drawer?'drawer':'')} style={{'--panel':left+'px','--right':right+'px','--low':rule.low*100+'%','--high':rule.high*100+'%'}}>
 <header><button className="ico mobile" title={tr("选择案例")} onClick={()=>{C(false);D(true)}}><Menu/></button>
 <Brand/><span className="product">v{appVersion}</span>
 <div className="quick switch">{presets.map(p=><button key={p.id} aria-pressed={p===ex} onClick={()=>change(p)}>{tr(p.name)}</button>)}</div>
 <div className="quick switch modes">{[tr("参考模式"),tr("扰动示例")].map((name,i)=><button key={name} aria-pressed={noise===!!i} onClick={()=>N(!!i)}>{name}</button>)}</div>
 <div className="spacer"/>
 <button className="demo" title={tr("查看读数来源与版本")} onClick={()=>openRecords(0)}><FlaskConical/>{tr("教学演示数据")}<ChevronRight/></button>
 <button className="header-save" title={tr("我的场景")} onClick={()=>openRecords(1)}><Bookmark/><span>{tr("我的场景")}</span></button>
 <Transfer scene={scene} restore={restore} pause={()=>R(false)} opened={opened}/>
 <LanguagePicker value={lang} onChange={Lang}/>
 <button className="guideBtn" title={tr("使用指南")} onClick={()=>{R(false);G(true)}}><BookOpen/><span>{tr("使用指南")}</span></button>
 {document.fullscreenEnabled&&<button className="ico full" title={full?tr("退出全屏"):tr("全屏")} onClick={()=>full?document.exitFullscreen():document.documentElement.requestFullscreen()}>{full?<Minimize/>:<Maximize/>}</button>}</header>
 {drawer&&<div className="backdrop" onClick={()=>D(false)}/>}
 <aside>{!collapsed&&<Divider side="left" size={left} set={Side} min={214} max={350} label={tr("案例库")}/>}<div className="sidehead"><Layers3/><h2>{tr("案例库")}</h2><div className="spacer"/><button className="ico desktop" title={collapsed?tr("展开侧栏"):tr("收起侧栏")} onClick={()=>C(!collapsed)}>{collapsed?<PanelLeftOpen/>:<PanelLeftClose/>}</button><button className="ico mobile" title={tr("关闭侧栏")} onClick={()=>D(false)}><X/></button></div>
 {presets.map((p,j)=><React.Fragment key={p.id}>{(j===0||j===3)&&<div className="cat">{j===0?tr("组合逻辑"):tr("时序演示")}</div>}
 <button title={tr(p.name)} className={'example '+(ex.id===p.id?'chosen':'')} onClick={()=>change(p)} aria-pressed={p.id===ex.id}>
 <div className="gate"><Gate type={p.type} size={29}/></div><div className="name">{tr(p.name)}<small>{tr(p.desc)}</small></div>{p.id===ex.id&&<ChevronRight/>}</button></React.Fragment>)}
 <div className="spacer"/>
 {!analysis&&!wave&&!collapsed&&<Controls config={config} set={K}/>}
 <div className="tip"><div><MousePointer2/>{tr("操作提示")}</div>{analysis?tr("横轴为误差半宽，数值为失败率（%）。点击格点查看该组样本。"):wave?tr("选择采样帧，查看参考与演示曲线的读数差异。"):tr("点击画布上的输入节点，或选择矩阵中的一行，查看对应结果。")}</div>
 <div className="version">CytoEDA <span>v{appVersion}</span></div></aside>
 <main>
 <div className="bar"><h1>{tr(ex.name)}</h1><span className="caseNo">CASE 0{presets.indexOf(ex)+1}</span><div className="spacer"/>
 <div className="switch">{[tr("参考模式"),tr("扰动示例")].map((name,i)=><button key={name} aria-pressed={noise===!!i} onClick={()=>N(!!i)}>{name}</button>)}</div>
 <button className="reset" title={tr("恢复默认场景")} onClick={reset}><RotateCcw/><span>{tr("重置")}</span></button>
 {!wave&&!analysis&&<button className="reset launchLogic" title={tr("逻辑综合器")} onClick={()=>{
   if(!projects.current.has(ex.id))projects.current.set(ex.id,{graph:synthesize(2,ex.truth),expression:ex.expr.split('=')[1].trim(),index})
   R(false);D(false);edit(true)
 }}><Workflow/>{tr("逻辑综合器")}</button>}
 {!wave&&<button className="reset analysisBtn" onClick={()=>{A(!analysis);R(false)}}>{analysis?<Workflow/>:<ChartColumn/>}{analysis?tr("返回画布"):tr("统计分析")}</button>}
 {!analysis&&<button className="ico fold" aria-pressed={hidden} title={tr("分析面板")} onClick={()=>Hide(!hidden)}>{hidden?<PanelRightOpen/>:<PanelRightClose/>}</button>}
 {!analysis&&<button className="primary" onClick={toggle}>{running?<Pause/>:<Play/>}{running?tr("暂停演示"):tr("播放演示")}</button>}</div>
 {analysis?<Analysis ex={ex} index={index} select={I} noise={noise} config={config} set={K} frame={frame}/>:<div className={'grid '+(hidden?'folded':'')}>
 {big&&<div className="backdrop" onClick={()=>B(false)}/>}
 <div className="stage">
 <Diagram key={rev} ex={ex} index={index} select={I} score={data[1][frame]} expanded={big} expand={()=>B(!big)}/>
 <Timeline {...{frame,jump,running,toggle,speed,rate,loop,repeat}}/></div>
 <div className="instruments">
 <Divider side="right" size={right} set={Wide} min={410} max={850} label={tr("分析面板")}/>
 <Chart wave={wave} data={data} frame={frame} running={running} jump={jump} toggle={toggle}/>
 <Matrix {...{results,rows,index,data,wave,frame,jump}} select={I}/>
 <Details row={rows[index]} data={data} frame={frame}/>
 {!wave&&<SummaryPlots scene={scene} result={results[index]} choose={(i,radius)=>{I(i);K({...config,radius})}}/>}
 </div>
 </div>}</main>
 {guide&&<Guide close={()=>G(false)}/>}
 {panel!==null&&<Records scene={scene} tab={panel} close={()=>setPanel(null)} restore={restore}/>}
 </div>
}
createRoot(document.getElementById('root')).render(<App/>)
