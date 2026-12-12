import React from 'react'
import {Activity,AlertTriangle,Cpu,Dna,Download,RotateCcw,SlidersHorizontal} from 'lucide-react'
import ucfCatalog from './ucfCatalog.json'
import {download} from './files'
import {label as l} from './snapshotLabels'

export const UCF_PARTS=ucfCatalog.parts
export const UCF_BY_ID=Object.fromEntries(UCF_PARTS.map(p=>[p.part_id,p]))
export const HOST_MEDIA_PRESETS=ucfCatalog.host_media_presets
export const SENSOR_PRESETS=ucfCatalog.sensor_presets

function HillAndToxicityPlot({part,effective,hasOverride}){
 const {ymax,ymin,k_val,n_hill}=effective
 const xs=Array.from({length:48},(_,i)=>Math.pow(10,-3+4*i/47))
 const evalY=x=>ymin+(ymax-ymin)/(1+Math.pow(x/Math.max(k_val,1e-6),n_hill))
 const yMaxPlot=Math.max(ymax*1.12,1.2)
 const xPx=x=>30+214*(Math.log10(Math.max(x,1e-3))+3)/4
 const yPx=v=>102-86*(Math.max(0,v)/yMaxPlot)
 const curvePts=xs.map(x=>`${xPx(x).toFixed(1)},${yPx(evalY(x)).toFixed(1)}`).join(' ')
 const origPts=hasOverride&&part?xs.map(x=>{
  const v=part.ymin+(part.ymax-part.ymin)/(1+Math.pow(x/Math.max(part.k_val,1e-6),part.n_hill))
  return `${xPx(x).toFixed(1)},${yPx(v).toFixed(1)}`
 }).join(' '):null

 const tox=part?.toxicity_curve??[]
 const toxPx=g=>102-86*Math.max(0,Math.min(1.05,g))/1.1
 const toxPts=tox.length?tox.map(pt=>`${xPx(pt.input_rpu).toFixed(1)},${toxPx(pt.relative_growth).toFixed(1)}`).join(' '):''

 return <svg className="hillPlot" viewBox="0 0 264 126" dir="ltr" role="img" aria-label="Hill transfer and toxicity curve">
  {[-3,-2,-1,0,1].map(e=>{
   const gx=xPx(Math.pow(10,e))
   return <g key={e}>
    <line x1={gx} y1="14" x2={gx} y2="102" stroke="#e2e8f0" strokeWidth="0.8"/>
    <text x={gx} y="114" textAnchor="middle">{e===0?'1':e===1?'10':`10^${e}`}</text>
   </g>
  })}
  {[0,0.5,1].map(f=>{
   const gy=102-86*f
   return <g key={f}>
    <line x1="30" y1={gy} x2="244" y2={gy} stroke={f===0?'#94a3b8':'#e2e8f0'} strokeWidth="0.8"/>
    <text x="26" y={gy+3} textAnchor="end">{(yMaxPlot*f).toFixed(1)}</text>
   </g>
  })}
  {k_val>=1e-3&&k_val<=10&&<>
   <line x1={xPx(k_val)} y1="14" x2={xPx(k_val)} y2="102" stroke="#f59e0b" strokeDasharray="3 2.5" strokeWidth="1.1"/>
   <text x={xPx(k_val)+3} y="24" fill="#b45309" fontWeight="700">K={k_val.toFixed(2)}</text>
  </>}
  {origPts&&<polyline points={origPts} fill="none" stroke="#94a3b8" strokeWidth="1.2" strokeDasharray="3 2"/>}
  {toxPts&&<polyline points={toxPts} fill="none" stroke="#e11d48" strokeWidth="1.4" strokeDasharray="4 2.5" opacity="0.8"/>}
  <polyline points={curvePts} fill="none" stroke="#0d9488" strokeWidth="2.2" strokeLinejoin="round"/>
  <text x="30" y="10" fill="#0d9488" fontWeight="700">Hill y(x) RPU</text>
  <text x="244" y="10" textAnchor="end" fill="#e11d48">Growth %</text>
  <text x="137" y="124" textAnchor="middle">Input (RPU, log₁₀)</text>
 </svg>
}

export default function GateInspector({
 graph,selected,select,assignment,setAssignment,overrides,setOverrides,onRunLive,offline,simulating
}){
 const gates=graph.nodes.filter(nd=>nd.type==='NOR'||nd.type==='NOT')
 const activeGate=gates.find(g=>g.id===selected)??gates[0]??null
 if(!activeGate)return <div className="drawerPane"><p className="mutedNote">{l('noGatesHint')}</p></div>

 const gid=activeGate.id
 const currentPid=assignment?.[gid]??UCF_PARTS[0].part_id
 const part=UCF_BY_ID[currentPid]??UCF_PARTS[0]
 const ov=overrides?.[gid]||{}
 const hasOverride=Object.keys(ov).length>0
 const effective={
  ymax:ov.ymax??part.ymax,
  ymin:ov.ymin??part.ymin,
  k_val:ov.k_val??part.k_val,
  n_hill:ov.n_hill??part.n_hill,
  c_weight:ov.c_weight??part.c_weight,
  gamma:ov.gamma??part.gamma,
 }

 // Detect repressor family orthogonality collisions across assigned gates
 const groupCount={}
 for(const g of gates){
  const pid=assignment?.[g.id]
  const grp=pid?UCF_BY_ID[pid]?.group:null
  if(grp)groupCount[grp]=(groupCount[grp]||0)+1
 }
 const conflictGroup=groupCount[part.group]>1?part.group:null

 function changePart(pid){
  const next={...(assignment||{}),[gid]:pid}
  setAssignment(next)
  if(overrides?.[gid]){
   const copy={...overrides}
   delete copy[gid]
   setOverrides(copy)
  }
 }
 function setField(key,val){
  if(!Number.isFinite(val))return
  const nextOv={...ov,[key]:val}
  if(key==='ymin'&&val>=effective.ymax)nextOv.ymax=Number((val+0.05).toFixed(3))
  if(key==='ymax'&&val<=effective.ymin)nextOv.ymin=Number(Math.max(0.001,val-0.05).toFixed(3))
  setOverrides({...overrides,[gid]:nextOv})
 }
 function resetGate(){
  if(!overrides?.[gid])return
  const copy={...overrides}
  delete copy[gid]
  setOverrides(copy)
 }

 const fields=[
  {key:'ymax',label:'y_max (RPU)',min:0.1,max:12,step:0.1},
  {key:'ymin',label:'y_min (RPU)',min:0.001,max:1.0,step:0.005},
  {key:'k_val',label:'K (RPU)',min:0.005,max:3.0,step:0.01},
  {key:'n_hill',label:'Hill n',min:0.8,max:6.0,step:0.1},
  {key:'c_weight',label:'Burden c_i',min:0.5,max:12.0,step:0.2},
  {key:'gamma',label:'γ (min⁻¹)',min:0.005,max:0.12,step:0.005},
 ]

 return <div className="drawerPane gateInspectorPane">
  <div className="paneSection">
   <h3><Cpu/>{l('gateInspectorTitle')}</h3>
   <div className="gatePillRow" dir="ltr">
    {gates.map(g=>{
     const pid=assignment?.[g.id]
     const grp=pid?UCF_BY_ID[pid]?.group:null
     const clash=grp&&groupCount[grp]>1
     const tuned=Boolean(overrides?.[g.id]&&Object.keys(overrides[g.id]).length)
     return <button key={g.id} type="button" data-inspect-gate={g.id}
       className={'gateSelectPill '+(clash?'clash ':'')+(tuned?'tuned':'')}
       aria-pressed={g.id===gid} onClick={()=>select(g.id)}>
       <b>{g.id}</b><small>{pid??'AUTO'}{tuned?'*':''}</small>
     </button>
    })}
   </div>
   <label className="fieldCol">
    <span>{l('manualPartLabel')} ({gid} · {activeGate.type})</span>
    <select data-gate-part-select value={currentPid} onChange={e=>changePart(e.target.value)} dir="ltr">
     {UCF_PARTS.map(p=><option key={p.part_id} value={p.part_id}>
      {p.part_id} ({p.group}) · DR {p.dynamic_range}× · G≥{Math.round(p.min_relative_growth*100)}%
     </option>)}
    </select>
   </label>
   {conflictGroup&&<div className="orthoWarn"><AlertTriangle/><span>{l('orthoConflict')}: <b>{conflictGroup}</b></span></div>}
   <HillAndToxicityPlot part={part} effective={effective} hasOverride={hasOverride}/>
   <div className="kvList compactKv" dir="ltr">
    <div className="kvRow"><span>Family / DR</span><b>{part.group} · {(effective.ymax/Math.max(effective.ymin,1e-6)).toFixed(0)}×</b></div>
    <div className="kvRow"><span>Min Growth (Tox)</span><b style={{color:part.min_relative_growth<0.75?'#e11d48':'#0d9488'}}>{(part.min_relative_growth*100).toFixed(0)}%</b></div>
   </div>
  </div>

  <div className="paneSection">
   <div className="sectionTitleRow">
    <h3><SlidersHorizontal/>{l('gateTuneTitle')}</h3>
    {hasOverride&&<button type="button" className="edaBtn miniBtn" onClick={resetGate}><RotateCcw/>{l('resetGate')}</button>}
   </div>
   {fields.map(f=>{
    const val=Number(effective[f.key])
    const pct=Math.max(0,Math.min(100,((val-f.min)/(f.max-f.min))*100))
    return <div key={f.key} className="paramDualRow" dir="ltr">
     <div className="paramDualHead">
      <span>{f.label}</span>
      <input type="number" data-gate-override={f.key} min={f.min} max={f.max} step={f.step}
        value={String(Number(val.toFixed(4)))} onFocus={e=>e.target.select()} onChange={e=>setField(f.key,Number(e.target.value))}/>
     </div>
     <input type="range" min={f.min} max={f.max} step={f.step} value={Math.min(f.max,Math.max(f.min,val))}
       style={{'--position':pct+'%'}} onChange={e=>setField(f.key,Number(e.target.value))}/>
    </div>
   })}
   {!offline&&<button type="button" className="edaBtn edaPrimary fullBtn" disabled={simulating} onClick={()=>onRunLive()}>
    <Activity/><span>{simulating?l('running'):l('applyAndSim')}</span>
   </button>}
  </div>
 </div>
}

export function ConstructBlueprint({graph,assignment,overrides}){
 const gates=graph.nodes.filter(nd=>nd.type==='NOR'||nd.type==='NOT')
 const outNode=graph.nodes.find(nd=>nd.type==='OUT')
 const outDriver=outNode?.pins?.[0]
 const promMap={A:'pTac',B:'pTet',C:'pBAD'}
 const rows=gates.map(g=>{
  const pid=assignment?.[g.id]??'AUTO'
  const p=UCF_BY_ID[pid]
  const ov=overrides?.[g.id]||{}
  const proms=g.pins.filter(Boolean).map(pin=>promMap[pin]||('P_'+(assignment?.[pin]?.split('_')[1]||pin)))
  return {
   node_id:g.id,type:g.type,part_id:pid,group:p?.group??'—',promoters:proms,
   rbs:`RBS_${pid}`,cds:`${p?.group??g.id}`,term:`T_${pid}`,
   ymax:ov.ymax??p?.ymax??'—',ymin:ov.ymin??p?.ymin??'—',k_val:ov.k_val??p?.k_val??'—',
   n_hill:ov.n_hill??p?.n_hill??'—',min_growth:p?.min_relative_growth??1.0,
   isOut:g.id===outDriver,
  }
 })

 function exportBOM(){
  const head=['node_id','gate_type','ucf_part_id','repressor_family','promoters','rbs','cds','terminator','ymax','ymin','k_val','n_hill','min_rel_growth','drives_reporter']
  const lines=[head.join(','),...rows.map(r=>[
   r.node_id,r.type,r.part_id,r.group,r.promoters.join('+'),r.rbs,r.cds,r.term,
   r.ymax,r.ymin,r.k_val,r.n_hill,r.min_growth,r.isOut
  ].join(','))]
  download('CytoEDA-parts-bom.csv',new Blob(['\ufeff'+lines.join('\n')+'\n'],{type:'text/csv;charset=utf-8'}))
 }

 return <section className="instBlock sbolBlock">
  <div className="blockHead">
   <h3><Dna/>{l('sbolTitle')}</h3>
   <button type="button" className="edaBtn miniBtn" data-export-bom onClick={exportBOM}><Download/>BOM CSV</button>
  </div>
  <div className="sbolList" dir="ltr">
   {rows.map(r=><div key={r.node_id} className="sbolRow">
    <span className="sbolId">{r.node_id}</span>
    <svg viewBox="0 0 360 36" className="sbolSvg" role="img" aria-label={r.node_id+' '+r.part_id}>
     <line x1="4" y1="22" x2="352" y2="22" stroke="#94a3b8" strokeWidth="1.6"/>
     {/* Tandem / single promoters */}
     {r.promoters.slice(0,2).map((pr,idx)=>{
      const bx=14+idx*54
      return <g key={idx}>
       <path d={`M${bx} 22 V9 H${bx+16} L${bx+12} 5 M${bx+16} 9 L${bx+12} 13`} fill="none" stroke="#3b82f6" strokeWidth="1.7" strokeLinecap="round"/>
       <text x={bx+2} y="33" fontSize="8.5" fill="#2563eb" fontWeight="600">{pr}</text>
      </g>
     })}
     {/* RBS half-circle */}
     <path d="M132 22 A8 8 0 0 1 148 22 Z" fill="#f59e0b" stroke="#d97706" strokeWidth="1"/>
     <text x="140" y="33" textAnchor="middle" fontSize="8" fill="#b45309">RBS</text>
     {/* Repressor CDS pentagon */}
     <path d="M162 12 H242 L254 22 L242 32 H162 Z" fill="#ecfdf9" stroke="#0d9488" strokeWidth="1.5"/>
     <text x="204" y="25" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#0f766e">{r.part_id}</text>
     {/* Terminator T-bar */}
     <path d="M270 22 V10 M262 10 H278" fill="none" stroke="#475569" strokeWidth="2" strokeLinecap="round"/>
     <text x="270" y="33" textAnchor="middle" fontSize="8" fill="#64748b">Term</text>
     {r.isOut&&<>
      <rect x="292" y="13" width="54" height="18" rx="4" fill="#dcfce7" stroke="#10b981" strokeWidth="1.3"/>
      <text x="319" y="25" textAnchor="middle" fontSize="9" fontWeight="700" fill="#047857">YFP/Out</text>
     </>}
    </svg>
   </div>)}
  </div>
 </section>
}
