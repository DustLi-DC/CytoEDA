import React,{useState,useEffect,useRef,useMemo} from 'react'
import {ArrowLeft,Download,Upload,Undo2,Redo2,Trash2,Plus,Network,CheckCircle2,AlertCircle,Table2,LayoutGrid,Braces,ArrowRight,GitBranch} from 'lucide-react'
import {tr} from './language'
import {analyze,synthesize,truthOf,connect,addGate,removeGate,layout,loadGraph,truthCSV} from './logic'
import {download} from './files'
import LogicCanvas from './LogicCanvas'
import {downloadGraph} from './logicExport'
import {nearest,snapshotFor} from './snapshots'
import {SnapshotPanel,TimeBar,SnapshotBadge} from './SnapshotPanel'
import {OfflineNotice,SnapshotInfo,useOffline} from './SnapshotInfo'
import {label as snapLabel} from './snapshotLabels'
import Signals,{Reason} from './Signals'
import {Divider} from './Divider'
import {PanelLeftOpen,PanelLeftClose,PanelRightOpen,PanelRightClose,ChevronLeft,ChevronRight} from 'lucide-react'
import './logic.css'
import {NodeLibrary,Sequence,Diagnostics} from './BenchPanels'

function explain(code){
  switch(code){
    case 'INPUTS':return tr("请先切换为三个输入。")
    case 'EXPR':return tr("表达式有误，请检查变量、运算符和括号。")
    case 'CYCLE':return tr("已拦截环路。组合逻辑不允许反馈连线。")
    case 'LIMIT':return tr("最多 30 个节点，包含输入和输出。")
    case 'FIXED':return tr("输入和输出节点不可删除。")
    case 'SOURCE':return tr("先选择右侧输出端，再选择左侧输入端。")
    default:return tr("无法载入此逻辑图，请检查格式、节点和连线。")
  }
}

export default function LogicEditor({initial,save,close,lang,setLang,toolbar:Toolbar}){
  const [past,history]=useState([]),[future,redoStack]=useState([])
  const [graph,setGraph]=useState(initial.graph)
  const [expression,draft]=useState(initial.expression)
  const [rowIndex,focus]=useState(initial.index)
  const [selected,select]=useState('Y'),[source,setSource]=useState(null)
  const [error,warn]=useState(''),[revision,refresh]=useState(0)
  const [left,side]=useState(null)
  const [right,wide]=useState(null)
  const [tab,changeTab]=useState('library')
  const [playing,play]=useState(false)
  const [view,setView]=useState('signals')
  const [mode,setMode]=useState('resource_constrained')
  const [time,seek]=useState(330)
  const [params,setParams]=useState({l_bg:1.0,c_scale:2.5,repeats:100,omega:40})
  const [allocStrategy,setAllocStrategy]=useState('resource_aware_sa')
  const [assignment,setAssignment]=useState(null)
  const [allocResult,setAllocResult]=useState(null)
  const [allocating,setAllocating]=useState(false)
  const [liveData,setLiveData]=useState(null)
  const [simulating,setSimulating]=useState(false)
  const [backendOffline,setBackendOffline]=useState(false)
  const simAbortRef=useRef(null),allocAbortRef=useRef(null)
  const simReqIdRef=useRef(0),allocReqIdRef=useRef(0)
  const preset=Toolbar && snapshotFor(graph)
  const networkOffline=useOffline()
  const offline=networkOffline||backendOffline
  const graphSig=useMemo(()=>graph.n+'|'+graph.target+'|'+graph.nodes.map(x=>x.id+':'+x.type+':'+x.pins.join(',')).join(';'),[graph])
  const liveReady=liveData && liveData._graphSig===graphSig && liveData.ode_series?.[mode] && liveData.ssa_trajectories?.[mode]
  const activeData=mode!=='logic'?(liveReady?liveData:preset):null
  const notice=useRef()
  function showOffline(){
    play(false)
    notice.current.showModal()
  }
  useEffect(()=>{if(!networkOffline)setBackendOffline(false)},[networkOffline])
  useEffect(()=>{if(!offline)notice.current?.close()},[offline])
  useEffect(()=>{play(false)},[graph,mode])
  useEffect(()=>{
    simAbortRef.current?.abort()
    allocAbortRef.current?.abort()
    simReqIdRef.current+=1
    allocReqIdRef.current+=1
    setSimulating(false);setAllocating(false)
    setLiveData(null);setAssignment(null);setAllocResult(null)
  },[graphSig])
  useEffect(()=>()=>{simAbortRef.current?.abort();allocAbortRef.current?.abort()},[])

  function cancelLive(){
    simAbortRef.current?.abort()
    simAbortRef.current=null
    simReqIdRef.current+=1
    setSimulating(false)
    warn(snapLabel('cancelled'))
  }

  async function runLive(){
    if(offline){showOffline();return}
    play(false)
    simAbortRef.current?.abort()
    const controller=new AbortController()
    simAbortRef.current=controller
    const reqId=++simReqIdRef.current
    const targetMode=mode==='logic'?'resource_constrained':mode
    setSimulating(true)
    warn('')
    try{
      const payload={
        graph,
        mode:targetMode,
        l_bg:params.l_bg,
        c_scale:params.c_scale,
        omega:params.omega,
        repeats:params.repeats,
        master_seed:42,
        t_end:600,
        ...(assignment?{assignment}:{}),
      }
      const resp=await fetch('/api/v1/simulate',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify(payload),
        signal:controller.signal,
      })
      if(reqId!==simReqIdRef.current)return
      if(resp.status===404||resp.status===503){
        setBackendOffline(true)
        warn(snapLabel('liveError'))
        return
      }
      const data=await resp.json().catch(()=>null)
      if(!resp.ok||!data){
        warn(data?.detail?String(data.detail):snapLabel('liveError'))
        return
      }
      setLiveData({...data,_live:true,_graphSig:graphSig})
      if(data.assignment)setAssignment(data.assignment)
      if(mode==='logic')setMode(targetMode)
      seek(t=>Math.min(t,data.meta?.horizon??600))
    }catch(err){
      if(err?.name==='AbortError')return
      if(reqId!==simReqIdRef.current)return
      setBackendOffline(true)
      warn(snapLabel('liveError'))
    }finally{
      if(reqId===simReqIdRef.current){
        simAbortRef.current=null
        setSimulating(false)
      }
    }
  }

  async function runAllocate(){
    if(offline){showOffline();return}
    allocAbortRef.current?.abort()
    const controller=new AbortController()
    allocAbortRef.current=controller
    const reqId=++allocReqIdRef.current
    setAllocating(true)
    warn('')
    try{
      const resp=await fetch('/api/v1/allocate',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          graph,
          strategy:allocStrategy,
          budget:40,
          seed:42,
          l_bg:params.l_bg,
          c_scale:params.c_scale,
        }),
        signal:controller.signal,
      })
      if(reqId!==allocReqIdRef.current)return
      if(resp.status===404||resp.status===503){
        setBackendOffline(true)
        warn(snapLabel('liveError'))
        return
      }
      const data=await resp.json().catch(()=>null)
      if(!resp.ok||!data){
        warn(data?.detail?String(data.detail):snapLabel('liveError'))
        return
      }
      setAllocResult(data)
      if(data.status==='OK'&&data.assignment){
        setAssignment(data.assignment)
      }else if(data.status==='UNASSIGNABLE'){
        warn(snapLabel('unassignable'))
      }
    }catch(err){
      if(err?.name==='AbortError')return
      if(reqId!==allocReqIdRef.current)return
      setBackendOffline(true)
      warn(snapLabel('liveError'))
    }finally{
      if(reqId===allocReqIdRef.current){
        allocAbortRef.current=null
        setAllocating(false)
      }
    }
  }
  const [[width,height],resizeViewport]=useState(()=>[innerWidth,innerHeight])
  const density=Math.max(1,Math.min(2,width/1440,height/810))
  useEffect(()=>{
    function update(){resizeViewport([innerWidth,innerHeight])}
    update()
    window.addEventListener('resize',update)
    return ()=>window.removeEventListener('resize',update)
  },[])
  const leftPx=left??Math.min(400,Math.max(230,Math.round(width/density*.171)))
  const rightPx=right??Math.min(620,Math.max(352,Math.round(width/density*.334)))
  const [folded,fold]=useState(()=>innerWidth<=1280)
  const [hidden,hide]=useState(false)
  useEffect(()=>{
    const mq=matchMedia('(max-width:1280px)')
    const resize=()=>fold(mq.matches)
    resize()
    mq.addEventListener('change',resize)
    return ()=>mq.removeEventListener('change',resize)
  },[])
  const file=useRef()
  const [format,chooseFormat]=useState('svg')
  async function exportImage(kind=format){
    try{
      warn('')
      await downloadGraph(document.querySelector('.logicCanvas .net'),graph,result,row,kind)
    }catch(e){warn(e.message==='SIZE'?tr("图片过大，请自动布局或导出 SVG。"):tr("导出失败"))}
  }
  const {n,nodes,target}=graph
  const row=Math.min(rowIndex,target.length-1)
  const result=useMemo(()=>analyze(graph),[graph])
  const active=nodes.find(node=>node.id===selected)
  const isGate=active&&['NOR','NOT'].includes(active.type)
  const parsed=useMemo(()=>{try{return truthOf(expression,n)}catch{return null}},[expression,n])
  const status=!result.complete?tr("输出未接通"):result.equivalent?tr("逻辑等价"):tr("逻辑不等价")
  const snapshot={graph,expression,index:row}
  function restore(state,fit=true){
    setGraph(state.graph);draft(state.expression);focus(state.index)
    warn('');setSource(null)
    if(fit){refresh(r=>r+1);select('Y')}
  }
  function commit(next,{fit=false,expr=expression,index=row}={}){
    analyze(next)
    if(Toolbar&&fit&&innerWidth<=1280)fold(true)
    history([...past.slice(-49),snapshot]);redoStack([])
    restore({graph:next,expression:expr,index},fit)
  }
  function undo(reverse=false){
    const stack=reverse?future:past
    if(!stack.length)return
    if(reverse){redoStack(stack.slice(0,-1));history([...past,snapshot])}
    else{history(stack.slice(0,-1));redoStack([...future,snapshot])}
    restore(stack.at(-1))
  }
  function attempt(fn){try{fn()}catch(e){warn(explain(e.message))}}
  function compile(count,expr){
    attempt(()=>commit(synthesize(count,truthOf(expr,count)),{fit:true,expr,index:Math.min(row,(1<<count)-1)}))
  }
  function editTable(i){
    const bits=[...target];bits[i]=String(1-Number(bits[i]))
    commit({...graph,target:bits.join('')},{index:i})
  }
  function remove(){
    if(!selected)return
    attempt(()=>{commit(removeGate(graph,selected));select('Y')})
  }
  function add(type){
    attempt(()=>{
      const next=addGate(graph,type)
      commit(next,{fit:true});select(next.nodes.at(-1).id)
    })
  }
  function wire(id,i,from=source){
    attempt(()=>{
      if(from===null)throw Error('SOURCE')
      commit(connect(graph,from||null,id,i))
      select(id)
    })
  }
  useEffect(()=>{
    function key(e){
      if(document.querySelector('dialog[open]'))return
      if(e.key==='Escape'){setSource(null);warn('');if(innerWidth<=1280)fold(true);return}
      if(e.target.closest('input,textarea,select'))return
      if(e.key==='Delete'){e.preventDefault();remove()}
      if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){
        e.preventDefault();undo(e.shiftKey||e.key.toLowerCase()==='y')
      }
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  })
  function leave(){save(snapshot);close()}
  async function importFile(event){
    const chosen=event.target.files?.[0]
    event.target.value=''
    if(!chosen)return
    try{commit(await loadGraph(chosen),{expr:'',index:0,fit:true})}
    catch(e){warn(explain(e.message))}
  }
  const exportGraph=()=>download('CytoEDA-logic.json',new Blob([JSON.stringify(graph,null,2)],{type:'application/json'}))
  const exportRows=()=>download('CytoEDA-truth.csv',new Blob([truthCSV(graph)],{type:'text/csv;charset=utf-8'}))
  const canvasLevels=useMemo(()=>{
    if(!activeData||mode==='logic')return null
    const key=result.rows[row]?.input
    const series=activeData.ode_series?.[mode]
    if(!key||!series)return null
    const outArr=series.output?.[key]
    const nodeMap=series.nodes?.[key]||{}
    const odeIdx=nearest(activeData.times,time)
    const nodeIdx=nearest(activeData.node_times||activeData.times,time)
    const scale=Math.max(activeData.meta?.thresholds?.high||1,2.5)
    const levels={}
    for(const [nid,arr] of Object.entries(nodeMap)){
      levels[nid]=Math.min(1,Math.max(0,(arr[nodeIdx]??0)/scale))
    }
    if(outArr)levels.Y=Math.min(1,Math.max(0,(outArr[odeIdx]??0)/scale))
    return levels
  },[activeData,mode,result,row,time])
  return <div className={'logicLab '+(Toolbar?'production ':'')+(folded?'leftClosed ':'')+(hidden?'rightClosed':'')}
     style={{'--studio-left':leftPx+'px','--studio-right':rightPx+'px','--density':density}}>
   <input hidden type="file" accept=".json,application/json" ref={file} onChange={importFile}/>
   {Toolbar&&<OfflineNotice dialog={notice} {...{preset,mode,row}}/>}
   {Toolbar?<Toolbar {...{lang,setLang,snapshot,file,view,setView,playing,play,preset,activeData,mode,setMode,offline,showOffline,simulating,runLive,cancelLive}} saveGraph={exportGraph} saveRows={exportRows} saveImage={exportImage}
     load={state=>commit(state.graph,{fit:true,index:state.index,expr:state.expression})}/>:<div className="logicTop">
    <button className="leave" onClick={leave}><ArrowLeft/>{tr("返回工作台")}</button>
    <h1><Network/>{tr("逻辑综合器")}</h1>
    <div className="spacer"/>
    <div className="netFormat">
     <select aria-label={tr("导出格式")} value={format} onChange={e=>chooseFormat(e.target.value)}>
      <option value="svg">SVG</option><option value="2">PNG ×2</option><option value="3">PNG ×3</option>
     </select>
     <button className="saveImage" title={tr("导出")} onClick={()=>exportImage()}><Download/>{tr("导出")}</button>
    </div>
    <button className="loadNet" onClick={()=>file.current.click()} title={tr("导入逻辑图")}><Upload/> JSON</button>
    <button className="saveNet" onClick={exportGraph} title={tr("导出逻辑图")}><Download/> JSON</button>
    <button className="saveTruth" onClick={exportRows}><Download/> CSV</button>
   </div>}
   <div className="logicBody">
    {Toolbar&&!folded&&<div className="panelOverlay" onClick={()=>fold(true)}/>}

    <div className="logicLeft">
     {Toolbar&&error&&<div role="alert" className="drawerError">{error}</div>}
     {Toolbar&&<><Divider side="left" size={leftPx} density={density} min={230} max={400} set={side} label={tr("逻辑综合器")}/>
      <button className="closeTools" onClick={()=>fold(true)}><PanelLeftClose/>{tr("关闭侧栏")}</button></>}
     {Toolbar&&<>
      <div className="shelfHead"><h2>{tr("逻辑元件")}</h2>
       <div className="shelfTabs">{[['synth',tr("综合器")],['library',tr("节点库")],['edit',tr("接线")]].map(([id,label])=>
        <button key={id} data-tab={id} aria-pressed={tab===id} onClick={()=>changeTab(id)}>{label}</button>)}</div></div>
      {tab==='library'&&<NodeLibrary {...{graph,result,row,select,selected,focus}}/>}
     </>}
     <div className={'logicGroup '+(Toolbar&&tab!=='synth'?'offTab':'')}>
      <h2><Braces/>{tr("布尔表达式")}</h2>
      <div className="varSwitch">{[2,3].map(k=><button key={k} aria-pressed={n===k} onClick={()=>{
        if(k===n)return
        const next=k===3?[...target].map(bit=>bit+bit).join(''):[...target].filter((_,i)=>i%2===0).join('')
        commit(synthesize(k,next),{fit:true,index:k===3?row*2:Math.floor(row/2),expr:k===2?expression.replace(/c/ig,'0'):expression})
      }}>{k===2?'A, B':'A, B, C'}</button>)}</div>
      <form onSubmit={e=>{e.preventDefault();compile(n,expression)}}>
       <label dir="ltr">Y = <input id="formula" maxLength={256} aria-label={tr("布尔表达式")} autoComplete="off" spellCheck="false" value={expression} onChange={e=>{draft(e.target.value);warn('')}}/></label>
       <div className="opLegend" dir="ltr">! NOT　 &amp; AND　 ^ XOR　 | OR</div>
       <button className="primary compile" disabled={!expression.trim()}><GitBranch/>{tr("按表达式综合")}</button>
      </form>
      {expression&&parsed!==target&&<small className="pending">{tr("表达式与目标列不同。")}</small>}
      <div className="examples" dir="ltr">{['A | B','A ^ B','(A & B) | C'].map(s=><button key={s} onClick={()=>compile(s.includes('C')?3:2,s)}>{s}</button>)}</div>
      <small>{tr("切回双输入时固定 C = 0。")}</small>
      {Toolbar&&<SnapshotInfo {...{preset,mode,row,offline,params,setParams,allocating,allocResult}}
        strategy={allocStrategy} setStrategy={setAllocStrategy} onAllocate={runAllocate}
        assignment={assignment||(activeData?.assignment??null)} open={showOffline}/>}
     </div>
     <div className={'logicGroup '+(Toolbar&&tab!=='edit'?'offTab':'')}>
      <h2><LayoutGrid/>{tr("编辑节点")}</h2>
      <div className="addGroup">{['NOT','NOR'].map(type=><button key={type} onClick={()=>add(type)} data-add={type}><Plus/>{type}</button>)}</div>
      <select className="nodeList" aria-label={tr("编辑节点")} value={selected??''} onChange={e=>select(e.target.value||null)}>
       <option value="">—</option>
       {nodes.map(node=><option key={node.id} value={node.id}>{node.id} · {node.type}</option>)}
      </select>
      {active?.pins.map((pin,i)=><label className="pinRow" key={i}><span>{tr("输入端")} {i+1}</span>
       <select value={pin??''} onChange={e=>wire(selected,i,e.target.value)} aria-label={selected+' '+tr("输入端")+' '+(i+1)}>
        <option value="">—</option>
        {nodes.filter(node=>node.type!=='OUT'&&node.id!==selected).map(node=><option key={node.id}>{node.id}</option>)}
       </select></label>)}
      <button className="removeGate" disabled={!isGate} onClick={remove}><Trash2/>{tr("删除节点")}</button>
     </div>
     <div className={'logicGroup hint '+(Toolbar&&tab==='library'?'offTab':'')}><small>{Toolbar?tr("点击端口接线，Delete 删除门，Ctrl+Z 撤销。"):tr("此处只计算布尔值。切换页面前可导出 JSON 保存图和坐标。")}</small></div>
    </div>
    <div className="logicMid">
     <div className="netTools">
      {Toolbar&&<button className="leftToggle" title={folded?tr("展开侧栏"):tr("收起侧栏")} onClick={()=>{if(folded)changeTab('synth');fold(!folded)}}>{folded?<PanelLeftOpen/>:<PanelLeftClose/>}</button>}
      <button title={tr("撤销")} disabled={!past.length} onClick={()=>undo()}><Undo2/></button>
      <button title={tr("重做")} disabled={!future.length} onClick={()=>undo(true)}><Redo2/></button>
      <button className="relayout" title={tr("自动布局")} onClick={()=>commit(layout(graph),{fit:true})}><Network/><span>{tr("自动布局")}</span></button>
      <div className="spacer"/><code>{nodes.length} / 30</code>
      {Toolbar&&<button className="rightToggle" title={tr("分析面板")} onClick={()=>hide(!hidden)}>{hidden?<PanelRightOpen/>:<PanelRightClose/>}</button>}
     </div>
     <LogicCanvas key={revision} graph={graph} row={result.rows[row]} {...{selected,select,source,wire}} unused={result.unused}
       assignment={assignment||(activeData?.assignment??null)}
       levels={canvasLevels}
       outputBadge={activeData&&<SnapshotBadge data={activeData} mode={mode} input={result.rows[row].input}/>}
       setSource={v=>{warn('');setSource(v)}}
       move={updated=>commit({...graph,nodes:nodes.map(node=>node.id===updated.id?updated:node)})}
       flip={i=>focus(row^(1<<(n-i-1)))}/>
     {activeData?<TimeBar times={activeData.times} {...{time,seek,playing,play}}/>:
       Toolbar&&<Sequence rows={result.rows} {...{row,focus,graph,playing,play}}/>}
     <div className={'logicNote '+(error?'warning':source?'connecting':'')} role="status">
      {error?<AlertCircle/>:<ArrowRight/>}
      {error||(source?source+' → '+tr("选择目标输入端，Esc 取消。"):tr("先选择右侧输出端，再选择左侧输入端。"))}
     </div>
    </div>
    <div className="logicRight">
     {Toolbar&&<>
      <Divider side="right" size={rightPx} density={density} min={308} max={620} set={wide} label={tr("分析面板")}/>
     </>}
     {activeData?<SnapshotPanel key={activeData.preset_id+'-'+(activeData._live?'live':'snap')} data={activeData} input={result.rows[row].input}
       {...{mode,time}} jump={v=>{play(false);seek(v)}} focus={key=>focus(result.rows.findIndex(r=>r.input===key))}/>:
     <>
     {Toolbar&&<Signals view={view} setView={setView} graph={graph} rows={result.rows} index={row} focus={focus} selected={selected}/>}
     <section className="card truth">
      <div className="verification">
      <h2 className={result.equivalent?'ok':'diff'}>{result.equivalent?<CheckCircle2/>:<AlertCircle/>}{status}
       <b dir="ltr">{result.rows.filter(r=>r.match).length} / {target.length}</b></h2>
      <div className="totals">
       <div>{tr("门数")}<strong>{result.gateCount}</strong></div>
       <div>{tr("输出路径门数")}<strong>{result.activeCount}</strong></div>
       <div>{tr("深度")}<strong>{result.depth??'—'}</strong></div>
      </div>
      {!!result.unused.length&&<small>{tr("未接入输出")} · {result.unused.join(', ')}</small>}
      </div>
      <h2 className="truthTitle">{tr("真值表")} · {tr("判定")}<button className="fromTable" title={tr("按真值表综合")} onClick={()=>commit(synthesize(n,target),{fit:true,expr:parsed===target?expression:''})}><GitBranch/>{tr("按真值表综合")}</button></h2>
      <table><thead><tr><th>{'ABC'.slice(0,n)}</th><th>{tr("目标")}</th><th>{tr("实际")}</th><th>{tr("判定")}</th></tr></thead>
       <tbody>{result.rows.map((r,i)=><tr key={i} className={i===row?'active':''} aria-selected={i===row} onClick={()=>focus(i)}>
         <td><button onClick={()=>focus(i)} dir="ltr">{r.input}</button></td>
         <td><button title={tr("点击目标位可修改真值表，实际列由当前连线计算。")} className="targetBit" aria-label={r.input+' '+tr("目标")} onClick={()=>editTable(i)}>{r.expected}</button></td>
         <td>{r.actual??'—'}</td>
         <td>{r.actual==null?'—':r.match?<span className="passBadge"><CheckCircle2 className="ok"/>{tr("通过")}</span>:<span className="failBadge"><AlertCircle className="diff"/>{tr("未通过")}</span>}</td>
       </tr>)}</tbody></table>
     </section>
     {Toolbar&&<Diagnostics rows={result.rows} {...{graph,row,focus,select}}/>}
     {Toolbar&&<Reason {...{graph,result,index:row,focus}}/>}
     </>}
    </div>
   </div>
  </div>
}
