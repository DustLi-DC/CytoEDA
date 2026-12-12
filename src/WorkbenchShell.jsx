import React,{useEffect,useMemo,useRef,useState} from 'react'
import {
  Activity,AlertCircle,ArrowRight,Bookmark,BookOpen,Braces,CheckCircle2,ChevronDown,
  Clipboard,Cpu,Download,GitBranch,Info,LayoutGrid,Link2,Network,PanelLeftClose,
  PanelLeftOpen,PanelRightClose,PanelRightOpen,Pause,Play,Plus,Redo2,
  SlidersHorizontal,Trash2,Undo2,Upload,WifiOff,X
} from 'lucide-react'
import BrandMark from './BrandMark'
import {tr} from './language'
import {label as l} from './snapshotLabels'
import {analyze,synthesize,truthOf,connect,addGate,removeGate,layout,loadGraph,truthCSV} from './logic'
import {library,version,start,projectURL,readSaved,changeSaved,unpack} from './projects'
import {download} from './files'
import {downloadGraph} from './logicExport'
import {modes,nearest,snapshotFor} from './snapshots'
import {TimeBar} from './SnapshotPanel'
import {OfflineNotice,useOffline} from './SnapshotInfo'
import LogicCanvas from './LogicCanvas'
import AnalyzerDeck,{OutputStatusTag} from './AnalyzerDeck'
import GateInspector,{HOST_MEDIA_PRESETS,SENSOR_PRESETS} from './GateInspector'
import {RegulonView,RepressilatorView} from './ExtensionsView'
import {AboutView,GuideView} from './DocsViews'
import Signals,{Reason} from './Signals'
import {Diagnostics,NodeLibrary,Sequence} from './BenchPanels'
import {Divider} from './Divider'
import LanguagePicker from './LanguagePicker'

const canonical=library.map(p=>({...p,graph:start(p).graph}))
const STRATEGIES=['baseline_greedy','ideal_sa','resource_aware_sa']
const REPEAT_CHOICES=[50,100,200]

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

function formatApiError(detail){
  if(!detail)return l('liveError')
  if(typeof detail==='string'){
    if(detail==='COMPUTE_TIMEOUT')return l('computeTimeout')
    if(detail==='QUEUE_FULL')return l('queueFull')
    if(detail==='UNASSIGNABLE')return l('unassignable')
    if(detail==='CIRCUIT_HAS_NO_GATES'||detail.startsWith('INVALID_')||detail.startsWith('UNKNOWN_PIN'))return l('incompleteCircuit')
    return detail
  }
  if(Array.isArray(detail)){
    if(detail.some(d=>Array.isArray(d?.loc)&&d.loc.includes('pins')))return l('incompleteCircuit')
    const msgs=detail.map(d=>typeof d==='string'?d:(d?.msg||d?.message||JSON.stringify(d))).filter(Boolean)
    return msgs.length?msgs.join(' · '):l('liveError')
  }
  if(typeof detail==='object')return detail.message||detail.msg||JSON.stringify(detail)
  return String(detail)
}

export default function WorkbenchShell({initial,lang,setLang}){
  const iv=initial.view||null
  // Workspace mode: 'circuit' | 'repressilator' | 'regulondb'
  const [workspace,setWorkspace]=useState(iv?.workspace??'circuit')

  // Circuit graph & history
  const [past,history]=useState([]),[future,redoStack]=useState([])
  const [graph,setGraph]=useState(initial.graph)
  const [expression,draft]=useState(initial.expression)
  const [rowIndex,focus]=useState(initial.index)
  const [selected,select]=useState('Y'),[source,setSource]=useState(null)
  const [error,warn]=useState(''),[revision,refresh]=useState(0)

  // Layout & analytical view state (persisted in permalinks)
  const [railTab,setRailTab]=useState('synth')
  const [drawerOpen,setDrawerOpen]=useState(()=>innerWidth>1280)
  const [rightOpen,setRightOpen]=useState(true)
  const [rightWidth,setRightWidth]=useState(548)
  const [view,setView]=useState('signals')
  const [mode,setMode]=useState(iv?.mode??'resource_constrained')
  const [time,seek]=useState(iv?.time??330)
  const [playing,play]=useState(false)
  const [deckTab,setDeckTab]=useState(iv?.deckTab??'overview')
  const [gridStrategy,setGridStrategy]=useState(iv?.gridStrategy??'resource_aware_sa')
  const [gridCell,setGridCell]=useState(iv?.gridCell??null)

  // Live compute state
  const [params,setParams]=useState(iv?.params??{l_bg:1.0,c_scale:2.5,repeats:100,omega:40})
  const [advParams,setAdvParams]=useState({
    mu_max:0.023,beta:0.45,t_end:600,low:0.15,high:1.0,input_low_rpu:0.004,input_high_rpu:2.5,master_seed:42
  })
  const [allocStrategy,setAllocStrategy]=useState(iv?.gridStrategy??'resource_aware_sa')
  const [assignment,setAssignment]=useState(iv?.assignment??null)
  const [nodeOverrides,setNodeOverrides]=useState({})
  const [allocResult,setAllocResult]=useState(null)
  const [allocating,setAllocating]=useState(false)
  const [liveData,setLiveData]=useState(null)
  const [simulating,setSimulating]=useState(false)
  const [liveSweep,setLiveSweep]=useState(null)
  const [sweeping,setSweeping]=useState(false)
  const [diagData,setDiagData]=useState(null)
  const [diagnosing,setDiagnosing]=useState(false)
  const [backendOffline,setBackendOffline]=useState(false)
  const simAbortRef=useRef(null),allocAbortRef=useRef(null)
  const simReqIdRef=useRef(0),allocReqIdRef=useRef(0)

  // Dialogs & menus
  const file=useRef(),notice=useRef(),dialog=useRef(),exportMenu=useRef()
  const [dlgView,setDlgView]=useState(''),[records,setRecords]=useState([]),[dlgErr,setDlgErr]=useState('')
  const [saveName,setSaveName]=useState(''),[shareLink,setShareLink]=useState(''),[removing,setRemoving]=useState(''),[copied,setCopied]=useState(false)

  const networkOffline=useOffline()
  const offline=networkOffline||backendOffline
  const preset=useMemo(()=>snapshotFor(graph),[graph])
  const graphSig=useMemo(()=>graph.n+'|'+graph.target+'|'+graph.nodes.map(x=>x.id+':'+x.type+':'+x.pins.join(',')).join(';'),[graph])
  const liveReady=liveData && liveData._graphSig===graphSig && liveData.ode_series?.[mode] && liveData.ssa_trajectories?.[mode]
  const activeData=mode!=='logic'?(liveReady?liveData:preset):null

  const {n,nodes,target}=graph
  const row=Math.min(rowIndex,target.length-1)
  const result=useMemo(()=>analyze(graph),[graph])
  const activeNode=nodes.find(nd=>nd.id===selected)
  const isGate=activeNode&&['NOR','NOT'].includes(activeNode.type)
  const parsed=useMemo(()=>{try{return truthOf(expression,n)}catch{return null}},[expression,n])
  const statusText=!result.complete?tr("输出未接通"):result.equivalent?tr("逻辑等价"):tr("逻辑不等价")
  const activeAssignment=assignment||(activeData?.assignment??null)
  const snapshot={
    graph,expression,index:row,
    view:{
      workspace,mode,time,deckTab,gridStrategy,gridCell,
      caseCode:activeData?.case_code??null,
      params,
      assignment:activeAssignment,
    }
  }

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
    const lv={}
    for(const [nid,arr] of Object.entries(nodeMap))lv[nid]=Math.min(1,Math.max(0,(arr[nodeIdx]??0)/scale))
    if(outArr)lv.Y=Math.min(1,Math.max(0,(outArr[odeIdx]??0)/scale))
    return lv
  },[activeData,mode,result,row,time])

  const currentOdeReadout=useMemo(()=>{
    if(!activeData||mode==='logic')return null
    const key=result.rows[row]?.input
    const rec=activeData.truth_matrix?.[mode]?.find(r=>r.input_key===key)
    const outArr=activeData.ode_series?.[mode]?.output?.[key]
    if(!rec||!outArr)return null
    const idx=nearest(activeData.times,time)
    return {value:outArr[idx],status:rec.status}
  },[activeData,mode,result,row,time])

  useEffect(()=>{if(!networkOffline)setBackendOffline(false)},[networkOffline])
  useEffect(()=>{if(!offline)notice.current?.close()},[offline])
  useEffect(()=>{play(false)},[graph,mode,workspace])
  useEffect(()=>{
    const mq=matchMedia('(max-width:1280px)')
    const onResize=()=>setDrawerOpen(!mq.matches)
    mq.addEventListener('change',onResize)
    return ()=>mq.removeEventListener('change',onResize)
  },[])
  const prevGraphSig=useRef(graphSig)
  useEffect(()=>{
    if(prevGraphSig.current===graphSig)return
    prevGraphSig.current=graphSig
    simAbortRef.current?.abort();allocAbortRef.current?.abort()
    simReqIdRef.current+=1;allocReqIdRef.current+=1
    setSimulating(false);setAllocating(false);setSweeping(false);setDiagnosing(false)
    setLiveData(null);setAssignment(null);setNodeOverrides({});setAllocResult(null);setGridCell(null);setLiveSweep(null);setDiagData(null)
  },[graphSig])
  useEffect(()=>()=>{simAbortRef.current?.abort();allocAbortRef.current?.abort()},[])
  useEffect(()=>{
    const outside=e=>{if(exportMenu.current&&!exportMenu.current.contains(e.target))exportMenu.current.open=false}
    window.addEventListener('pointerdown',outside)
    return ()=>window.removeEventListener('pointerdown',outside)
  },[])

  function showOffline(){play(false);notice.current?.showModal()}
  function applyView(v){
    if(!v)return
    if(v.workspace)setWorkspace(v.workspace)
    if(v.mode)setMode(v.mode)
    if(v.time!=null)seek(v.time)
    if(v.deckTab)setDeckTab(v.deckTab)
    if(v.gridStrategy)setGridStrategy(v.gridStrategy)
    if(v.gridCell!==undefined)setGridCell(v.gridCell)
    if(v.params)setParams(v.params)
    if(v.assignment!==undefined)setAssignment(v.assignment)
  }
  function restore(state,fit=true){
    setGraph(state.graph);draft(state.expression);focus(state.index)
    if(state.view)applyView(state.view)
    warn('');setSource(null)
    if(fit){refresh(r=>r+1);select('Y')}
  }
  function commit(next,{fit=false,expr=expression,index=row}={}){
    analyze(next)
    history([...past.slice(-49),snapshot]);redoStack([])
    restore({graph:next,expression:expr,index},fit)
    setWorkspace('circuit')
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
  function remove(){if(selected)attempt(()=>{commit(removeGate(graph,selected));select('Y')})}
  function add(type){attempt(()=>{const next=addGate(graph,type);commit(next,{fit:true});select(next.nodes.at(-1).id)})}
  function wire(id,i,from=source){attempt(()=>{if(from===null)throw Error('SOURCE');commit(connect(graph,from||null,id,i));select(id)})}

  useEffect(()=>{
    function key(e){
      if(document.querySelector('dialog[open]'))return
      if(e.key==='Escape'){setSource(null);warn('');if(exportMenu.current)exportMenu.current.open=false;return}
      if(e.target.closest('input,textarea,select'))return
      if(e.key==='Delete'){e.preventDefault();remove()}
      if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){
        e.preventDefault();undo(e.shiftKey||e.key.toLowerCase()==='y')
      }
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  })

  function cancelLive(){
    simAbortRef.current?.abort();simAbortRef.current=null
    simReqIdRef.current+=1
    setSimulating(false);warn(l('cancelled'))
  }

  async function runLive(overrides=null){
    const opts=(overrides&&typeof overrides==='object'&&!('nativeEvent' in overrides))?overrides:null
    if(offline){showOffline();return}
    if(!result.complete||graph.nodes.some(nd=>nd.pins.some(p=>p==null||p===''))){
      warn(l('incompleteCircuit'));return
    }
    play(false)
    simAbortRef.current?.abort()
    const controller=new AbortController()
    simAbortRef.current=controller
    const reqId=++simReqIdRef.current
    const reqMode=opts?.mode??(mode==='logic'?'resource_constrained':mode)
    const reqLbg=opts?.l_bg??params.l_bg
    const reqCscale=opts?.c_scale??params.c_scale
    const reqMu=opts?.mu_max??advParams.mu_max
    const reqBeta=opts?.beta??advParams.beta
    const reqOmega=opts?.omega??params.omega
    const reqRepeats=opts?.repeats??params.repeats
    const reqAssign=opts?.assignment!==undefined?opts.assignment:assignment
    const cleanOverrides=Object.fromEntries(Object.entries(nodeOverrides).filter(([,v])=>v&&Object.keys(v).length))
    if(opts){
      setParams({l_bg:reqLbg,c_scale:reqCscale,omega:reqOmega,repeats:reqRepeats})
      if(opts.mu_max!=null||opts.beta!=null)setAdvParams(a=>({...a,mu_max:reqMu,beta:reqBeta}))
      if(opts.mode)setMode(opts.mode)
      if(opts.assignment)setAssignment(opts.assignment)
    }
    setSimulating(true);warn('')
    try{
      const resp=await fetch('/api/v1/simulate',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          graph,mode:reqMode,l_bg:reqLbg,c_scale:reqCscale,mu_max:reqMu,beta:reqBeta,
          input_low_rpu:advParams.input_low_rpu,input_high_rpu:advParams.input_high_rpu,
          omega:reqOmega,repeats:reqRepeats,master_seed:advParams.master_seed,t_end:advParams.t_end,
          low:advParams.low,high:advParams.high,
          ...(reqAssign?{assignment:reqAssign}:{}),
          ...(Object.keys(cleanOverrides).length?{node_overrides:cleanOverrides}:{}),
        }),
        signal:controller.signal,
      })
      if(reqId!==simReqIdRef.current)return
      if(resp.status===404||resp.status===503){setBackendOffline(true);warn(l('liveError'));return}
      const data=await resp.json().catch(()=>null)
      if(!resp.ok||!data){warn(formatApiError(data?.detail));return}
      setLiveData({...data,_live:true,_graphSig:graphSig})
      if(data.assignment)setAssignment(data.assignment)
      if(mode==='logic'||opts?.mode)setMode(reqMode)
      if(!opts&&((deckTab==='heatmap'&&!liveSweep&&!preset?.grid_2d)||(deckTab==='diagnose'&&!diagData)))setDeckTab('overview')
      seek(t=>Math.min(t,data.meta?.horizon??600))
    }catch(err){
      if(err?.name==='AbortError'||reqId!==simReqIdRef.current)return
      setBackendOffline(true);warn(l('liveError'))
    }finally{
      if(reqId===simReqIdRef.current){simAbortRef.current=null;setSimulating(false)}
    }
  }
  function loadGridCell(xv,yv,strategyName,strategyAssignment,xAxis='l_bg',yAxis='c_scale'){
    setGridStrategy(strategyName)
    if(STRATEGIES.includes(strategyName))setAllocStrategy(strategyName)
    const ov={mode:'resource_constrained',assignment:strategyAssignment??assignment}
    if(xAxis==='mu_max')ov.mu_max=xv;else ov.l_bg=xv
    if(yAxis==='beta')ov.beta=yv;else ov.c_scale=yv
    runLive(ov)
  }
  async function runSweep(axisChoice='l_bg_c_scale',resolution=7){
    if(offline){showOffline();return}
    if(!result.complete||graph.nodes.some(nd=>nd.pins.some(p=>p==null||p===''))){
      warn(l('incompleteCircuit'));return
    }
    const cleanOverrides=Object.fromEntries(Object.entries(nodeOverrides).filter(([,v])=>v&&Object.keys(v).length))
    const cfg=axisChoice==='mu_c_scale'
      ? {x_axis:'mu_max',x_min:0.008,x_max:0.035,y_axis:'c_scale',y_min:0.0,y_max:8.0}
      : {x_axis:'l_bg',x_min:0.0,x_max:4.0,y_axis:'c_scale',y_min:0.0,y_max:10.0}
    setSweeping(true);warn('')
    try{
      const resp=await fetch('/api/v1/sweep',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          graph,resolution,...cfg,
          l_bg:params.l_bg,c_scale:params.c_scale,mu_max:advParams.mu_max,beta:advParams.beta,
          input_low_rpu:advParams.input_low_rpu,input_high_rpu:advParams.input_high_rpu,
          t_end:advParams.t_end,low:advParams.low,high:advParams.high,
          strategy_label:allocStrategy,
          ...(activeAssignment?{assignment:activeAssignment}:{}),
          ...(Object.keys(cleanOverrides).length?{node_overrides:cleanOverrides}:{}),
        }),
      })
      const data=await resp.json().catch(()=>null)
      if(!resp.ok||!data){warn(formatApiError(data?.detail));return}
      setLiveSweep(data);setGridCell(null);setDeckTab('heatmap')
    }catch{warn(l('liveError'))}
    finally{setSweeping(false)}
  }
  async function runDiagnose(){
    if(offline){showOffline();return}
    if(!result.complete||graph.nodes.some(nd=>nd.pins.some(p=>p==null||p===''))){
      warn(l('incompleteCircuit'));return
    }
    const cleanOverrides=Object.fromEntries(Object.entries(nodeOverrides).filter(([,v])=>v&&Object.keys(v).length))
    setDiagnosing(true);warn('')
    try{
      const resp=await fetch('/api/v1/diagnose',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          graph,mode:mode==='logic'?'resource_constrained':mode,
          l_bg:params.l_bg,c_scale:params.c_scale,mu_max:advParams.mu_max,beta:advParams.beta,
          input_low_rpu:advParams.input_low_rpu,input_high_rpu:advParams.input_high_rpu,
          t_end:advParams.t_end,low:advParams.low,high:advParams.high,
          ...(activeAssignment?{assignment:activeAssignment}:{}),
          ...(Object.keys(cleanOverrides).length?{node_overrides:cleanOverrides}:{}),
        }),
      })
      const data=await resp.json().catch(()=>null)
      if(!resp.ok||!data){warn(formatApiError(data?.detail));return}
      setDiagData(data);setDeckTab('diagnose')
    }catch{warn(l('liveError'))}
    finally{setDiagnosing(false)}
  }

  async function runAllocate(){
    if(offline){showOffline();return}
    if(!result.complete||graph.nodes.some(nd=>nd.pins.some(p=>p==null||p===''))){
      warn(l('incompleteCircuit'));return
    }
    allocAbortRef.current?.abort()
    const controller=new AbortController()
    allocAbortRef.current=controller
    const reqId=++allocReqIdRef.current
    setAllocating(true);warn('')
    try{
      const resp=await fetch('/api/v1/allocate',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({graph,strategy:allocStrategy,budget:40,seed:42,l_bg:params.l_bg,c_scale:params.c_scale}),
        signal:controller.signal,
      })
      if(reqId!==allocReqIdRef.current)return
      if(resp.status===404||resp.status===503){setBackendOffline(true);warn(l('liveError'));return}
      const data=await resp.json().catch(()=>null)
      if(!resp.ok||!data){warn(formatApiError(data?.detail));return}
      setAllocResult(data)
      if(data.status==='OK'&&data.assignment)setAssignment(data.assignment)
      else if(data.status==='UNASSIGNABLE')warn(l('unassignable'))
    }catch(err){
      if(err?.name==='AbortError'||reqId!==allocReqIdRef.current)return
      setBackendOffline(true);warn(l('liveError'))
    }finally{
      if(reqId===allocReqIdRef.current){allocAbortRef.current=null;setAllocating(false)}
    }
  }

  async function importFile(event){
    const chosen=event.target.files?.[0];event.target.value=''
    if(!chosen)return
    try{
      const text=await chosen.text()
      const parsedJson=JSON.parse(text)
      if(parsedJson?.schema==='cytoeda.run/1'&&parsedJson.graph){
        analyze(parsedJson.graph)
        commit(parsedJson.graph,{expr:parsedJson.expression??'',index:parsedJson.index??0,fit:true})
        if(parsedJson.view)applyView(parsedJson.view)
        return
      }
      commit(await loadGraph(chosen),{expr:'',index:0,fit:true})
    }catch(e){warn(explain(e.message))}
  }
  const exportGraph=()=>download('CytoEDA-logic.json',new Blob([JSON.stringify(graph,null,2)],{type:'application/json'}))
  const exportRows=()=>download('CytoEDA-truth.csv',new Blob([truthCSV(graph)],{type:'text/csv;charset=utf-8'}))
  function exportSimCSV(){
    if(!activeData||mode==='logic')return
    const rows=activeData.truth_matrix?.[mode]??[]
    const host=mode==='ideal'?{l_bg:0,c_scale:0}:(activeData.meta?.host_rc??params)
    const origin=activeData._live?'live_simulation':'precomputed_snapshot'
    const header=[
      'app_version','data_origin','case_code','preset_id','ucf_version','mode',
      'l_bg','c_scale','omega','input_key','expected','ode_steady','status','reason',
      't50','ssa_valid','ssa_planned','ssa_non_steady','ssa_failure_rate','wilson95_low','wilson95_high'
    ]
    const esc=v=>v==null?'':(/[",\n]/.test(String(v))?'"'+String(v).replaceAll('"','""')+'"':String(v))
    const lines=[header.join(',')]
    for(const r of rows){
      lines.push([
        version,origin,activeData.case_code,activeData.preset_id,activeData.meta?.ucf_version??'',mode,
        host.l_bg,host.c_scale,activeData.meta?.omega??params.omega,r.input_key,r.expected,r.ode_steady,
        r.status,r.reason??'',r.t50??'',r.ssa_valid??'',r.ssa_planned??'',r.ssa_non_steady??'',
        r.ssa_failure_rate??'',r.wilson95?.[0]??'',r.wilson95?.[1]??''
      ].map(esc).join(','))
    }
    download(`CytoEDA-simulation-${activeData.preset_id}-${mode}.csv`,new Blob(['\ufeff'+lines.join('\n')+'\n'],{type:'text/csv;charset=utf-8'}))
  }
  function exportRunJSON(){
    const host=mode==='ideal'?{l_bg:0,c_scale:0}:(activeData?.meta?.host_rc??params)
    const payload={
      schema:'cytoeda.run/1',
      app_version:version,
      exported_at:new Date().toISOString(),
      data_origin:activeData?(activeData._live?'live_simulation':'precomputed_snapshot'):'logic_only',
      case_code:activeData?.case_code??null,
      preset_id:activeData?.preset_id??null,
      ucf_version:activeData?.meta?.ucf_version??null,
      ucf_sha256:activeData?.meta?.ucf_sha256??null,
      expression,
      index:row,
      graph,
      assignment:activeAssignment,
      host_params:host,
      view:snapshot.view,
      permalink:projectURL(snapshot,location.href),
      truth_matrix:activeData?.truth_matrix?.[mode]??null,
      worst_ratio:activeData?.ode_series?.[mode]?.worst_ratio??null,
    }
    download(`CytoEDA-run-${activeData?.preset_id??'custom'}-${mode}.json`,new Blob([JSON.stringify(payload,null,2)+'\n'],{type:'application/json'}))
  }
  async function exportImage(kind='svg'){
    try{warn('');await downloadGraph(document.querySelector('.cadStage .net'),graph,result,row,kind)}
    catch(e){warn(e.message==='SIZE'?tr("图片过大，请自动布局或导出 SVG。"):tr("导出失败"))}
  }

  function openDialog(which){
    play(false)
    if(exportMenu.current)exportMenu.current.open=false
    setDlgView(which);setDlgErr('');setRemoving('');setCopied(false)
    if(which==='saved'){
      try{setRecords(readSaved());setSaveName('')}
      catch{setDlgErr(tr("本地存储不可用或记录已损坏。原记录未改动，请复制定位码保留场景。"));setRecords([])}
    }else if(which==='link')setShareLink(projectURL(snapshot,location.href))
    dialog.current?.showModal()
  }
  function mutateSaved(title,state){
    try{setRecords(changeSaved(title,state));setDlgErr('');setRemoving('');setSaveName('')}
    catch(e){setDlgErr(e.message==='NAME'?tr("名称为空或已存在。"):tr("无法保存，请导出 JSON。"))}
  }
  async function copyLink(){
    try{await navigator.clipboard.writeText(shareLink);setCopied(true)}
    catch{dialog.current?.querySelector('textarea')?.select();setDlgErr(tr("请手动复制链接"))}
  }

  function clickRail(id){
    if(drawerOpen&&railTab===id)setDrawerOpen(false)
    else{setRailTab(id);setDrawerOpen(true)}
  }

  const updateParam=(k,v)=>setParams(p=>({...p,[k]:v}))
  const updateAdv=(k,v)=>setAdvParams(a=>({...a,[k]:v}))
  const inspectGate=gid=>{select(gid);setRailTab('nodes');setDrawerOpen(true)}
  function launchFromGuide(kind){
    if(kind==='repressilator'){setWorkspace('repressilator');return}
    if(kind==='regulondb'){setWorkspace('regulondb');return}
    if(kind==='xor-diagnose'){
      const p=canonical.find(x=>x.key==='xor')
      if(p)commit(start(p).graph,{fit:true,index:2,expr:start(p).expression})
      setDeckTab('diagnose');setWorkspace('circuit')
      return
    }
    if(kind==='custom-3var'){
      compile(3,'(A & B) | C');setWorkspace('circuit')
    }
  }

  return <div className={'edaShell '+(drawerOpen?'drawerOpen ':'drawerClosed ')+(rightOpen?'rightOpen':'rightClosed')}>
    <input hidden type="file" accept=".json,application/json" ref={file} onChange={importFile}/>
    <OfflineNotice dialog={notice} preset={preset} mode={mode} row={row}/>

    {/* 1. Slim Architectural Command Header */}
    <header className="edaTop">
      <div className="edaBrand" dir="ltr">
        <BrandMark size={28}/><strong>CytoEDA</strong><code>v{version}</code>
      </div>

      <nav className="edaCaseNav" aria-label="Cases">
        {canonical.map(p=>{
          const isCur=workspace==='circuit'&&p.formula===snapshot.expression&&graph.target===p.graph.target&&graph.nodes.length===p.graph.nodes.length&&graph.nodes.every((nd,i)=>nd.id===p.graph.nodes[i].id&&String(nd.pins)===String(p.graph.nodes[i].pins))
          return <button key={p.key} type="button" data-case={p.key} aria-pressed={isCur} title={p.formula}
            onClick={()=>commit(start(p).graph,{fit:true,index:start(p).index,expr:start(p).expression})}>
            {p.key==='or'?tr("OR 级联"):p.key==='nor'?tr("NOR 单门"):p.key==='majority'?tr("多数表决"):p.name}
          </button>
        })}
        <i className="navSep"/>
        <button type="button" data-case="repressilator" aria-pressed={workspace==='repressilator'} onClick={()=>setWorkspace('repressilator')}>
          {l('repressilator')}
        </button>
        <button type="button" data-case="regulondb" aria-pressed={workspace==='regulondb'} onClick={()=>setWorkspace('regulondb')}>
          {l('regulondb')}
        </button>
      </nav>

      <div className="edaTopRight">
        {workspace==='circuit'&&<>
          <div className="edaSeg" role="group" aria-label={l('mode')}>
            {[...modes,'logic'].map(id=><button key={id} type="button" data-mode={id} aria-pressed={mode===id} onClick={()=>setMode(id)}>{l(id)}</button>)}
          </div>
          {offline?<button type="button" className="edaBtn offlineAction" onClick={showOffline} title={l('offlineTitle')}>
            <WifiOff/><span>{l('offlineTitle')}</span>
          </button>:<>
            <button type="button" className="edaBtn edaPrimary runLiveBtn" disabled={simulating} onClick={runLive}>
              <Activity/><span>{simulating?l('running'):l('runLive')}</span>
            </button>
            {simulating&&<button type="button" className="edaBtn edaDanger cancelLiveBtn" onClick={cancelLive}>
              <X/><span>{l('cancel')}</span>
            </button>}
          </>}
          <div className="edaUtilGroup">
            <button type="button" className="iconBtn" title={playing?tr("暂停"):activeData?l('start'):tr("遍历输入")} onClick={()=>play(!playing)}>
              {playing?<Pause/>:<Play/>}
            </button>
            <button type="button" className="iconBtn myGraphs" title={tr("我的场景")} onClick={()=>openDialog('saved')}><Bookmark/></button>
            <button type="button" className="iconBtn share" title={tr("复制当前场景链接")} onClick={()=>openDialog('link')}><Link2/></button>
            <button type="button" className="iconBtn loadNet" title={tr("导入逻辑图")} onClick={()=>{play(false);file.current.click()}}><Upload/></button>
            <details ref={exportMenu} className="edaMenu" onToggle={e=>{if(e.currentTarget.open)play(false)}}>
              <summary title={tr("导出")}><Download/><ChevronDown/></summary>
              <div onClick={()=>{if(exportMenu.current)exportMenu.current.open=false}}>
                {activeData&&<button type="button" data-export="sim-csv" onClick={exportSimCSV}>{l('exportSimCsv')}</button>}
                <button type="button" data-export="run-json" onClick={exportRunJSON}>{l('exportRunJson')}</button>
                <button type="button" onClick={exportGraph}>JSON · {tr("逻辑画布")}</button>
                <button type="button" onClick={exportRows}>CSV · {tr("真值表")}</button>
                {['svg','2','3'].map(f=><button type="button" key={f} onClick={()=>exportImage(f)}>{f==='svg'?'SVG':'PNG ×'+f} · {tr("逻辑画布")}</button>)}
              </div>
            </details>
          </div>
        </>}
        <LanguagePicker value={lang} onChange={setLang}/>
      </div>
    </header>

    {/* 2. Workspace Body */}
    {workspace==='repressilator'?<RepressilatorView offline={offline} onBack={()=>setWorkspace('circuit')}/>:
     workspace==='regulondb'?<RegulonView offline={offline} onBack={()=>setWorkspace('circuit')}/>:
     workspace==='guide'?<GuideView onBack={()=>setWorkspace('circuit')} onLaunch={launchFromGuide}/>:
     workspace==='about'?<AboutView onBack={()=>setWorkspace('circuit')} onOpenGuide={()=>setWorkspace('guide')}/>:
     <div className="edaBody" style={{'--right-w':rightWidth+'px'}}>
      {/* Zone 2A: Vertical Activity Rail */}
      <aside className="edaRail" aria-label={tr("逻辑元件")}>
        {[
          {id:'synth',icon:GitBranch,label:l('railSynth')},
          {id:'params',icon:SlidersHorizontal,label:l('railParams')},
          {id:'nodes',icon:Cpu,label:l('railGate')},
          {id:'wire',icon:LayoutGrid,label:l('railEdit')},
        ].map(item=>{
          const Icon=item.icon
          const active=drawerOpen&&railTab===item.id
          return <button key={item.id} type="button" data-rail={item.id} aria-pressed={active} title={item.label} onClick={()=>clickRail(item.id)}>
            <Icon/><span>{item.label}</span>
          </button>
        })}
        <div className="railSpacer"/>
        <button type="button" className="railGuideBtn" data-guide-btn title={l('guideTitle')} aria-label={l('guideTitle')} onClick={()=>setWorkspace('guide')}>
          <BookOpen/><span>{l('railGuide')}</span>
        </button>
        <button type="button" className="railAboutBtn" data-about-btn title={l('aboutTitle')} aria-label={l('aboutTitle')} onClick={()=>setWorkspace('about')}>
          <Info/><span>{l('railAbout')}</span>
        </button>
        <button type="button" className="railCollapse" title={drawerOpen?tr("收起侧栏"):tr("展开侧栏")} onClick={()=>setDrawerOpen(!drawerOpen)}>
          {drawerOpen?<PanelLeftClose/>:<PanelLeftOpen/>}
        </button>
      </aside>

      {/* Zone 2B: Docked Tool Bay */}
      {drawerOpen&&<aside className="edaDrawer">
        {railTab==='synth'&&<div className="drawerPane">
          <div className="paneSection">
            <h3><Braces/>{tr("布尔表达式")}</h3>
            <div className="edaSeg fullSeg" dir="ltr">
              {[2,3].map(k=><button key={k} type="button" aria-pressed={n===k} onClick={()=>{
                if(k===n)return
                const next=k===3?[...target].map(b=>b+b).join(''):[...target].filter((_,i)=>i%2===0).join('')
                commit(synthesize(k,next),{fit:true,index:k===3?row*2:Math.floor(row/2),expr:k===2?expression.replace(/c/ig,'0'):expression})
              }}>{k===2?'2-Var (A, B)':'3-Var (A, B, C)'}</button>)}
            </div>
            <form className="formulaForm" onSubmit={e=>{e.preventDefault();compile(n,expression)}}>
              <label dir="ltr"><span>Y =</span><input id="formula" maxLength={256} aria-label={tr("布尔表达式")} autoComplete="off" spellCheck="false" value={expression} onChange={e=>{draft(e.target.value);warn('')}}/></label>
              <div className="opRow" dir="ltr">! NOT · &amp; AND · ^ XOR · | OR</div>
              <button type="submit" className="edaBtn edaPrimary fullBtn compile" disabled={!expression.trim()}><GitBranch/>{tr("按表达式综合")}</button>
            </form>
            {expression&&parsed!==target&&<small className="warnText">{tr("表达式与目标列不同。")}</small>}
            <div className="exampleChips" dir="ltr">
              {[
                ['A | B','A | B'],['A ^ B','A ^ B'],['(A & B) | C','(A & B) | C'],
                ['MUX','(A & !C) | (B & C)'],['XNOR','!(A ^ B)'],['3-Parity','A ^ B ^ C'],
              ].map(([tag,expr])=><button key={tag} type="button" title={expr} onClick={()=>compile(expr.includes('C')?3:2,expr)}>{tag}</button>)}
            </div>
          </div>

          <div className="paneSection">
            <h3><Cpu/>{l('assigned')}</h3>
            <label className="fieldCol">
              <span>{l('allocStrategy')}</span>
              <select data-allocate-strategy aria-label={l('allocStrategy')} value={allocStrategy} onChange={e=>setAllocStrategy(e.target.value)} disabled={offline}>
                {STRATEGIES.map(id=><option key={id} value={id}>{l(id)}</option>)}
              </select>
            </label>
            <button type="button" className="edaBtn fullBtn allocateParts" disabled={offline||allocating} onClick={runAllocate}>
              <Cpu/><span>{allocating?l('allocating'):l('allocate')}</span>
            </button>
            {allocResult&&<div className="allocTelemetry" dir="ltr">
              {allocResult.status==='UNASSIGNABLE'?<span className="warnText">{l('unassignable')}</span>:<>
                <span>{l('score')} <b>{allocResult.score!=null?allocResult.score.toFixed(2):'—'}</b></span>
                <span>{l('budget')} <b>{allocResult.budget_record?.evaluations}/{allocResult.budget_record?.budget}</b></span>
              </>}
            </div>}
            {activeAssignment&&<div className="partChipList" dir="ltr">
              {Object.entries(activeAssignment).map(([gid,pid])=><span key={gid} className="partChip" data-gate-part={gid+':'+pid}>{gid} → {pid}</span>)}
            </div>}
          </div>
        </div>}

        {railTab==='params'&&<div className="drawerPane">
          <div className="paneSection">
            <h3><SlidersHorizontal/>{l('parameters')}</h3>
            {offline?<>
              <small className="mutedNote">{l('readOnly')} · {l('offlineTitle')}</small>
              {preset&&mode!=='logic'?<div className="kvList" dir="ltr">
                <div className="kvRow"><span>Case / Input</span><b>{preset.case_code} / {result.rows[row].input}</b></div>
                {mode==='resource_constrained'&&<>
                  <div className="kvRow"><span>L_bg</span><b>{preset.meta.host_rc.l_bg}</b></div>
                  <div className="kvRow"><span>c_scale</span><b>{preset.meta.host_rc.c_scale}</b></div>
                </>}
                <div className="kvRow"><span>Ω</span><b>{preset.meta.omega}</b></div>
                <div className="kvRow"><span>{l('planned')}</span><b>{preset.truth_matrix[mode][row]?.ssa_planned}</b></div>
              </div>:<p className="mutedNote">{l('noMatch')}</p>}
              <button type="button" className="edaBtn fullBtn" onClick={showOffline}><WifiOff/>{l('offlineTitle')}</button>
            </>:<>
              <label className="fieldCol">
                <span>{l('hostMedia')}</span>
                <select dir="ltr" defaultValue="m9_glucose" onChange={e=>{
                  const m=HOST_MEDIA_PRESETS.find(x=>x.id===e.target.value)
                  if(m){setParams(p=>({...p,l_bg:m.l_bg,c_scale:m.c_scale}));setAdvParams(a=>({...a,mu_max:m.mu_max,beta:m.beta}))}
                }}>
                  {HOST_MEDIA_PRESETS.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </label>
              <label className="fieldCol">
                <span>{l('sensorPreset')}</span>
                <select dir="ltr" defaultValue="cello_std" onChange={e=>{
                  const s=SENSOR_PRESETS.find(x=>x.id===e.target.value)
                  if(s)setAdvParams(a=>({...a,input_low_rpu:s.input_low_rpu,input_high_rpu:s.input_high_rpu}))
                }}>
                  {SENSOR_PRESETS.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </label>
              <div className="paramDualRow" dir="ltr">
                <div className="paramDualHead"><span>L_bg</span><input type="number" min="0" max="20" step="0.2" value={String(params.l_bg)} onFocus={e=>e.target.select()} onChange={e=>updateParam('l_bg',Math.max(0,Math.min(20,Number(e.target.value)||0)))}/></div>
                <input type="range" data-param="l_bg" min="0" max="4" step="0.2" value={Math.min(4,params.l_bg)}
                  style={{'--position':(Math.min(4,params.l_bg)/4*100)+'%'}} onChange={e=>updateParam('l_bg',Number(e.target.value))}/>
              </div>
              <div className="paramDualRow" dir="ltr">
                <div className="paramDualHead"><span>c_scale</span><input type="number" min="0" max="20" step="0.5" value={String(params.c_scale)} onFocus={e=>e.target.select()} onChange={e=>updateParam('c_scale',Math.max(0,Math.min(20,Number(e.target.value)||0)))}/></div>
                <input type="range" data-param="c_scale" min="0" max="10" step="0.5" value={Math.min(10,params.c_scale)}
                  style={{'--position':(Math.min(10,params.c_scale)/10*100)+'%'}} onChange={e=>updateParam('c_scale',Number(e.target.value))}/>
              </div>
              <div className="paramDualRow" dir="ltr">
                <div className="paramDualHead"><span>{l('omega')}</span><input type="number" min="10" max="500" step="10" value={String(params.omega)} onFocus={e=>e.target.select()} onChange={e=>updateParam('omega',Math.max(10,Math.min(500,Number(e.target.value)||40)))}/></div>
                <input type="range" data-param="omega" min="10" max="500" step="10" value={params.omega}
                  style={{'--position':((params.omega-10)/490*100)+'%'}} onChange={e=>updateParam('omega',Number(e.target.value))}/>
              </div>
              <div className="fieldRow">
                <span>{l('planned')}</span>
                <div className="edaSeg" dir="ltr">
                  {REPEAT_CHOICES.map(val=><button key={val} type="button" data-repeats={val} aria-pressed={params.repeats===val} onClick={()=>updateParam('repeats',val)}>{val}</button>)}
                </div>
              </div>
              <details className="advBox">
                <summary>{l('advBiophysics')}</summary>
                <div className="advGrid" dir="ltr">
                  <label><span>μ_max (/m)</span><input type="number" step="0.002" min="0.003" max="0.1" value={advParams.mu_max} onChange={e=>updateAdv('mu_max',Number(e.target.value)||0.023)}/></label>
                  <label><span>β (burden)</span><input type="number" step="0.05" min="0" max="3" value={advParams.beta} onChange={e=>updateAdv('beta',Number(e.target.value)||0)}/></label>
                  <label><span>T_end (m)</span><input type="number" step="60" min="120" max="2000" value={advParams.t_end} onChange={e=>updateAdv('t_end',Number(e.target.value)||600)}/></label>
                  <label><span>Seed</span><input type="number" step="1" min="0" max="999999" value={advParams.master_seed} onChange={e=>updateAdv('master_seed',Math.max(0,parseInt(e.target.value,10)||0))}/></label>
                  <label><span>θ_low</span><input type="number" step="0.05" min="0.01" max="5" value={advParams.low} onChange={e=>updateAdv('low',Number(e.target.value)||0.15)}/></label>
                  <label><span>θ_high</span><input type="number" step="0.1" min="0.1" max="20" value={advParams.high} onChange={e=>updateAdv('high',Number(e.target.value)||1.0)}/></label>
                  <label><span>In_LOW</span><input type="number" step="0.001" min="0.0001" max="1" value={advParams.input_low_rpu} onChange={e=>updateAdv('input_low_rpu',Number(e.target.value)||0.004)}/></label>
                  <label><span>In_HIGH</span><input type="number" step="0.2" min="0.05" max="30" value={advParams.input_high_rpu} onChange={e=>updateAdv('input_high_rpu',Number(e.target.value)||2.5)}/></label>
                </div>
              </details>
              <button type="button" className="edaBtn edaPrimary fullBtn" disabled={simulating} onClick={runLive}>
                <Activity/><span>{simulating?l('running'):l('runLive')}</span>
              </button>
            </>}
          </div>
          <div className="paneSection">
            <h3>{tr("输入状态")}</h3>
            <div className="bitToggles" dir="ltr">
              {[...result.rows[row].input].map((bit,i)=><div key={i} className="bitRow">
                <span>IN_{'ABC'[i]}</span>
                <button type="button" aria-pressed={bit==='1'} onClick={()=>focus(row^(1<<(n-i-1)))}>{bit==='1'?'HIGH (1)':'LOW (0)'}</button>
              </div>)}
            </div>
          </div>
          <div className="paneSection">
            <h3>{l('circuitInfo')}</h3>
            <div className="kvList" dir="ltr">
              <div className="kvRow"><span>{tr("门数")}</span><b>{result.gateCount}</b></div>
              <div className="kvRow"><span>{tr("深度")}</span><b>{result.depth??'—'}</b></div>
              <div className="kvRow"><span>Target</span><b>{target}</b></div>
            </div>
          </div>
        </div>}

        {railTab==='nodes'&&<GateInspector graph={graph} selected={selected} select={select}
          assignment={activeAssignment} setAssignment={setAssignment}
          overrides={nodeOverrides} setOverrides={setNodeOverrides}
          onRunLive={runLive} offline={offline} simulating={simulating}/>}

        {railTab==='wire'&&<div className="drawerPane">
          <div className="paneSection">
            <h3><LayoutGrid/>{tr("编辑节点")}</h3>
            <div className="btnRow">
              {['NOT','NOR'].map(t=><button key={t} type="button" className="edaBtn" data-add={t} onClick={()=>add(t)}><Plus/>{t}</button>)}
            </div>
            <label className="fieldCol">
              <span>{tr("电路节点")}</span>
              <select value={selected??''} onChange={e=>select(e.target.value||null)}>
                <option value="">—</option>
                {nodes.map(nd=><option key={nd.id} value={nd.id}>{nd.id} · {nd.type}</option>)}
              </select>
            </label>
            {activeNode?.pins.map((pin,i)=><label className="fieldRow" key={i}>
              <span>{tr("输入端")} {i+1}</span>
              <select value={pin??''} onChange={e=>wire(selected,i,e.target.value)}>
                <option value="">—</option>
                {nodes.filter(nd=>nd.type!=='OUT'&&nd.id!==selected).map(nd=><option key={nd.id}>{nd.id}</option>)}
              </select>
            </label>)}
            <button type="button" className="edaBtn edaDanger fullBtn" disabled={!isGate} onClick={remove}><Trash2/>{tr("删除节点")}</button>
            <small className="mutedNote">{tr("点击端口接线，Delete 删除门，Ctrl+Z 撤销。")}</small>
          </div>
        </div>}
      </aside>}

      {/* Zone 3: Primary Drafting Stage */}
      <main className="edaStage">
        <div className="stageBar">
          <div className="stageTools">
            <button type="button" className="iconBtn" title={tr("撤销")} disabled={!past.length} onClick={()=>undo()}><Undo2/></button>
            <button type="button" className="iconBtn" title={tr("重做")} disabled={!future.length} onClick={()=>undo(true)}><Redo2/></button>
            <button type="button" className="iconBtn" title={tr("自动布局")} onClick={()=>commit(layout(graph),{fit:true})}><Network/></button>
            <code className="nodeQuota" dir="ltr">{nodes.length}/30</code>
          </div>
          <div className="stageTelemetry logicHUD" dir="ltr">
            <span>IN <b>{result.rows[row].input}</b></span>
            <i/>
            <span>Y = <b>{result.rows[row].actual??'—'}</b></span>
            {currentOdeReadout&&<><i/><span>ODE <b>{currentOdeReadout.value.toFixed(3)}</b> RPU</span>
              <span className={'edaBadge '+currentOdeReadout.status}>{currentOdeReadout.status}</span></>}
          </div>
          <button type="button" className="iconBtn" title={tr("分析面板")} onClick={()=>setRightOpen(!rightOpen)}>
            {rightOpen?<PanelRightClose/>:<PanelRightOpen/>}
          </button>
        </div>

        <LogicCanvas key={revision} graph={graph} row={result.rows[row]} {...{selected,select,source,wire}}
          unused={result.unused} assignment={activeAssignment} levels={canvasLevels} overrides={nodeOverrides}
          onAddGate={add} onRemoveGate={remove} onInspectGate={inspectGate}
          outputBadge={activeData&&<OutputStatusTag data={activeData} mode={mode} input={result.rows[row].input}/>}
          setSource={v=>{warn('');setSource(v)}}
          move={updated=>commit({...graph,nodes:nodes.map(nd=>nd.id===updated.id?updated:nd)})}
          flip={i=>focus(row^(1<<(n-i-1)))}/>

        {(error||source)&&<div className={'stageAlert logicNote '+(error?'warning':'connecting')} role="status">
          {error?<AlertCircle/>:<ArrowRight/>}
          <span>{error||(source+' → '+tr("选择目标输入端，Esc 取消。"))}</span>
        </div>}

        <div className="stageDock">
          {activeData?<TimeBar times={activeData.times} {...{time,seek,playing,play}}/>:
            <Sequence rows={result.rows} {...{row,focus,graph,playing,play}}/>}
        </div>
      </main>

      {/* Zone 4: Right Analytical Instrument Bay */}
      {rightOpen&&<aside className="edaRight">
        <Divider side="right" size={rightWidth} density={1} min={340} max={660} set={setRightWidth} label={tr("分析面板")}/>
        {activeData?<AnalyzerDeck
          data={activeData} gridData={liveSweep??preset?.grid_2d??null}
          graph={graph} assignment={activeAssignment} overrides={nodeOverrides}
          input={result.rows[row].input} mode={mode} time={time}
          deckTab={deckTab} setDeckTab={setDeckTab}
          gridStrategy={gridStrategy} setGridStrategy={setGridStrategy}
          gridCell={gridCell} setGridCell={setGridCell}
          onLoadGridCell={loadGridCell} onRunSweep={runSweep} sweeping={sweeping}
          diagData={diagData} diagnosing={diagnosing} onRunDiagnose={runDiagnose} onInspectGate={inspectGate}
          offline={offline} simulating={simulating}
          jump={v=>{play(false);seek(v)}} focus={key=>focus(result.rows.findIndex(r=>r.input===key))}/>:
         <div className="logicBay">
          {!offline&&mode!=='logic'&&<div className="livePrompt">
            <span>{l('noMatch')}</span>
            <button type="button" className="edaBtn edaPrimary" disabled={simulating} onClick={runLive}><Activity/>{l('runLive')}</button>
          </div>}
          <Signals view={view} setView={setView} graph={graph} rows={result.rows} index={row} focus={focus} selected={selected}/>
          <section className="instBlock digitalTruth">
            <div className="blockHead">
              <h3>{result.equivalent?<CheckCircle2 className="okIco"/>:<AlertCircle className="diffIco"/>}{statusText}</h3>
              <button type="button" className="edaBtn miniBtn" onClick={()=>commit(synthesize(n,target),{fit:true,expr:parsed===target?expression:''})}>
                <GitBranch/>{tr("按真值表综合")}
              </button>
            </div>
            <div className="matrixScroll">
              <table className="edaTable" dir="ltr">
                <thead><tr><th>{'ABC'.slice(0,n)}</th><th>{tr("目标")}</th><th>{tr("实际")}</th><th>{tr("判定")}</th></tr></thead>
                <tbody>{result.rows.map((r,i)=><tr key={i} className={i===row?'active':''} aria-selected={i===row} onClick={()=>focus(i)}>
                  <td><button type="button" className="rowKeyBtn">{r.input}</button></td>
                  <td><button type="button" className="targetBitBtn" onClick={e=>{e.stopPropagation();editTable(i)}}>{r.expected}</button></td>
                  <td>{r.actual??'—'}</td>
                  <td>{r.actual==null?'—':<span className={'edaBadge '+(r.match?'PASS':'FAIL')}>{r.match?tr("通过"):tr("未通过")}</span>}</td>
                </tr>)}</tbody>
              </table>
            </div>
          </section>
          <Diagnostics rows={result.rows} {...{graph,row,focus,select}}/>
          <Reason {...{graph,result,index:row,focus}}/>
         </div>}
      </aside>}
     </div>}

    {/* Saved Scenes, Permalink & About Project Modal */}
    <dialog className={'edaDialog '+(dlgView==='about'?'aboutModal':'')} ref={dialog} onClose={()=>setDlgView('')}>
      <div className="dialogHead">
        <h2>{dlgView==='about'?l('aboutTitle'):dlgView==='link'?tr("复制当前场景链接"):tr("我的场景")}</h2>
        <button type="button" className="dialogCloseBtn" title={tr("关闭")} onClick={()=>dialog.current?.close()}><X/></button>
      </div>
      {dlgView==='about'?<div className="aboutBody">
        <div className="aboutHero" dir="ltr">
          <BrandMark size={38}/>
          <div>
            <div className="aboutHeroTitle"><strong>CytoEDA</strong><code>v{version}</code></div>
            <p className="aboutSub" dir="auto">{l('aboutSubtitle')}</p>
          </div>
        </div>
        <p className="aboutDesc">{l('aboutDesc')}</p>
        <div className="aboutCardGrid">
          {[1,2,3,4].map(n=><div key={n} className="aboutCard">
            <b>{l('aboutFeat'+n+'Title')}</b>
            <p>{l('aboutFeat'+n+'Desc')}</p>
          </div>)}
        </div>
        <div className="aboutMetaList">
          <div className="kvRow"><span>{l('aboutDataSources')}</span><b dir="ltr">MIT Cello Eco1C1G1T1 · RegulonDB v14.5.1</b></div>
          <div className="kvRow"><span>{l('aboutTechStack')}</span><b dir="ltr">React 19 · FastAPI · SciPy · Numba · SQLite</b></div>
          <div className="kvRow"><span>{l('aboutLicense')}</span><b dir="ltr">MIT License · cytoeda.fates.cloud</b></div>
        </div>
      </div>:dlgView==='link'?<>
        <textarea dir="ltr" readOnly value={shareLink} onFocus={e=>e.target.select()}/>
        <p className="mutedNote">{location.protocol==='file:'?tr("本地链接需要相同文件路径，跨设备请导出 JSON。"):tr("链接包含当前逻辑图、表达式和输入行。")}</p>
        <button type="button" className="edaBtn edaPrimary fullBtn" onClick={copyLink}><Clipboard/>{copied?tr("链接已复制"):tr("复制当前场景链接")}</button>
      </>:<>
        <form className="saveRow" onSubmit={e=>{e.preventDefault();mutateSaved(saveName,snapshot)}}>
          <input maxLength={60} placeholder={tr("场景名称")} value={saveName} onChange={e=>setSaveName(e.target.value)}/>
          <button type="submit" className="edaBtn edaPrimary" disabled={!saveName.trim()}><Plus/>{tr("保存")}</button>
        </form>
        <p className="mutedNote">{tr("仅保存在本机浏览器中。")} {records.length} / 40</p>
        <div className="savedList">
          {records.map(item=><div className="savedItem" key={item.name}>
            <button type="button" className="edaBtn" onClick={()=>{const u=unpack(item.code);commit(u.graph,{fit:true,index:u.index,expr:u.expression});if(u.view)applyView(u.view);dialog.current?.close()}}>{item.name}</button>
            {removing===item.name?<><button type="button" className="edaBtn" onClick={()=>setRemoving('')}>{tr("取消")}</button>
              <button type="button" className="edaBtn edaDanger" onClick={()=>mutateSaved(item.name)}>{tr("确认删除")}</button></>:
              <button type="button" className="iconBtn" title={tr("删除场景")} onClick={()=>setRemoving(item.name)}><Trash2/></button>}
          </div>)}
        </div>
      </>}
      {dlgErr&&<p role="alert" className="warnText">{dlgErr}</p>}
    </dialog>
  </div>
}
