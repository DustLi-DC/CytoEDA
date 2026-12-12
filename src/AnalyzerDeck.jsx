import React,{useState} from 'react'
import {
 Activity,AlertTriangle,BarChart3,CheckCircle2,Cpu,FlaskConical,Grid3x3,
 LayoutDashboard,Microscope,Palette,Play
} from 'lucide-react'
import {nearest} from './snapshots'
import {label as l} from './snapshotLabels'
import {ConstructBlueprint} from './GateInspector'

const fmt=(v,n=2)=>v==null?'—':v.toFixed(n)
const pct=v=>v==null?'—':fmt(100*v,1)+'%'

function activeHostParams(data,mode){
 if(mode==='ideal')return {l_bg:0,c_scale:0}
 return {
  l_bg:Number(data?.meta?.host_rc?.l_bg??0),
  c_scale:Number(data?.meta?.host_rc?.c_scale??0),
 }
}

function Oscilloscope({data,input,mode,time,jump,compact=false}){
 const {meta,times,ssa_times:axis}=data
 const ode=data.ode_series[mode].output[input]
 const ssaNode=data.ssa_trajectories?.[mode]?.[input]
 const record=data.truth_matrix[mode]?.find(r=>r.input_key===input)??data.truth_matrix[mode]?.[0]
 const trajectories=ssaNode?.trajectories??[]
 const mean_curve=ssaNode?.mean_curve??[]
 const {low,high}=meta.thresholds
 const [start,end]=meta.steady_window
 const max=Math.ceil(Math.max(high,...ode,...mean_curve,...trajectories.flat())*1.06)||1
 const H=compact?180:208
 const plotTop=16,plotBot=H-26,plotH=plotBot-plotTop
 const x=t=>38+368*t/meta.horizon
 const y=v=>plotBot-plotH*v/max
 const line=(values,ts)=>values.map((v,i)=>x(ts[i]).toFixed(2)+','+y(v).toFixed(2)).join(' ')
 const odePts=line(ode,times)
 const meanPts=mean_curve.length===axis.length?line(mean_curve,axis):''
 const index=nearest(times,time),s=nearest(axis,time)
 const host=activeHostParams(data,mode)

 function point(e){
  const svg=e.currentTarget
  const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse())
  jump(times[nearest(times,(p.x-38)/368*meta.horizon)])
 }

 const sourceTag=data._live?l('live'):meta.is_offline_seed?l('seed'):l('snapshot')
 return <section className="instBlock scopeBlock" data-input={input} data-preset={data.preset_id} data-mode={mode} data-live={data._live?'true':'false'}>
  <div className="blockHead">
   <h3><Activity/>{l('scope')}</h3>
   <span className="headMeta" dir="ltr">{sourceTag} · {data.case_code} / {input} · L={host.l_bg}/c={host.c_scale}</span>
  </div>
  <svg viewBox={`0 0 420 ${H}`} dir="ltr" role="img" aria-label={l('scope')+' '+input}
    onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);point(e)}}
    onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))point(e)}}>
   <rect className="steadyBand" x={x(start)} width={x(end)-x(start)} y={plotTop} height={plotH} fill="#e6f5f2"/>
   {Array.from({length:7},(_,i)=>i*meta.horizon/6).map(t=><g key={t}>
    <line x1={x(t)} y1={plotTop} x2={x(t)} y2={plotBot} stroke="#e2e8f0" strokeWidth="0.8"/>
    <text textAnchor="middle" x={x(t)} y={plotBot+13}>{Math.round(t)}</text>
   </g>)}
   {[0,1,2,3,4].map(i=><g key={i}>
    <line x1="38" y1={y(i*max/4)} x2="406" y2={y(i*max/4)} stroke={i===0?'#94a3b8':'#e2e8f0'} strokeWidth={i===0?'1':'0.8'}/>
    <text textAnchor="end" x="32" y={y(i*max/4)+3}>{i*max/4}</text>
   </g>)}
   <text x="6" y="11" fontWeight="700">RPU</text>
   <text x="222" y={H-2} textAnchor="middle">t (min)</text>
   <text x="406" y="11" textAnchor="end">{l('steady')} · {start}–{end}</text>
   {trajectories.slice(0,15).map((v,i)=><polyline key={i} className="ssaTrace" points={line(v,axis)}
     stroke="#14b8a6" opacity=".20" fill="none" strokeWidth="1"/>)}
   {[[low,'#e11d48','low'],[high,'#0d9488','high']].map(([v,color,id])=><g key={id}>
    <line className="threshold" x1="38" y1={y(v)} x2="406" y2={y(v)} stroke={color} strokeDasharray="4 3" strokeWidth="1.25"/>
    <text x="43" y={y(v)-3.5} style={{fill:color,paintOrder:'stroke',stroke:'#fff',strokeWidth:3.5,fontWeight:700}}>θ {id} = {v}</text>
   </g>)}
   {meanPts&&<polyline className="ssaMeanTrace" points={meanPts} fill="none" stroke="#2563eb" strokeWidth="1.85" strokeDasharray="5 3" strokeLinejoin="round"/>}
   <polyline className="odeTrace" points={odePts} fill="none" stroke="#0d9488" strokeWidth="2.3" strokeLinejoin="round"/>
   <line className="timeCursor" data-time={time} x1={x(time)} y1={plotTop} x2={x(time)} y2={plotBot} stroke="#334155" strokeWidth="1.15" strokeDasharray="3.5 2.5"/>
   {meanPts&&mean_curve[s]!=null&&<circle className="ssaMeanDot" cx={x(time)} cy={y(mean_curve[s])} r="3.2" fill="#2563eb" stroke="#fff" strokeWidth="1.4"/>}
   <circle cx={x(time)} cy={y(ode[index])} r="4" fill="#0d9488" stroke="#fff" strokeWidth="1.8"/>
  </svg>
  <div className="telemetryRow" dir="ltr">
   <span><b>t = {time} min</b></span>
   <span><i className="swatch ode"/>ODE {fmt(ode[index],3)}</span>
   <span><i className="swatch ssaMean"/>{l('ssaMean')} {fmt(mean_curve[s],3)}</span>
   <span><i className="swatch ssa"/>{l('shownTraj')} {trajectories.length} · {l('valid')} {record?.ssa_valid??'—'}/{record?.ssa_planned??'—'}</span>
  </div>
 </section>
}

function SteadyHistogram({data,input,mode}){
 const ssaNode=data.ssa_trajectories?.[mode]?.[input]
 const hist=ssaNode?.histogram
 const record=data.truth_matrix[mode]?.find(r=>r.input_key===input)??data.truth_matrix[mode]?.[0]
 if(!hist||!hist.counts?.length)return null
 const {edges,counts}=hist
 const histTotal=counts.reduce((acc,c)=>acc+c,0)
 const maxC=Math.max(...counts,1)
 const xMin=edges[0],xMax=edges[edges.length-1]
 const span=Math.max(xMax-xMin,0.1)
 const {low,high}=data.meta.thresholds
 const px=v=>36+368*((v-xMin)/span)
 const py=c=>128-106*(c/maxC)
 const excluded=hist.n_excluded_non_steady??record?.ssa_non_steady??Math.max(0,(record?.ssa_planned??histTotal)-histTotal)
 return <section className="instBlock histBlock" data-hist-total={histTotal} data-ssa-valid={record?.ssa_valid??histTotal} data-ssa-planned={record?.ssa_planned??histTotal}>
  <div className="blockHead">
   <h3><BarChart3/>{l('histogram')}</h3>
   <span className="headMeta" dir="ltr">{l('valid')} N = {histTotal}/{record?.ssa_planned??histTotal}</span>
  </div>
  <svg viewBox="0 0 420 152" dir="ltr" role="img" aria-label={l('histogram')}>
   {low>=xMin&&high<=xMax&&<rect x={px(low)} width={Math.max(1,px(high)-px(low))} y="18" height="110" fill="#fef3c7" opacity="0.72"/>}
   {[0,0.5,1].map(f=><g key={f}>
    <line x1="36" y1={py(f*maxC)} x2="404" y2={py(f*maxC)} stroke={f===0?'#94a3b8':'#e2e8f0'} strokeWidth="0.8"/>
    <text x="30" y={py(f*maxC)+3} textAnchor="end">{Math.round(f*maxC)}</text>
   </g>)}
   {counts.map((c,i)=>{
    const x1=px(edges[i]),x2=px(edges[i+1])
    const bw=Math.max(2,x2-x1-1.5)
    const bh=128-py(c)
    return <rect key={i} x={x1+0.75} y={py(c)} width={bw} height={bh} fill="#0d9488"/>
   })}
   {low>=xMin&&low<=xMax&&<line x1={px(low)} y1="18" x2={px(low)} y2="128" stroke="#d92d4b" strokeDasharray="3 2.5" strokeWidth="1.2"/>}
   {high>=xMin&&high<=xMax&&<line x1={px(high)} y1="18" x2={px(high)} y2="128" stroke="#0a7b6e" strokeDasharray="3 2.5" strokeWidth="1.2"/>}
   {record?.ode_steady!=null&&record.ode_steady>=xMin&&record.ode_steady<=xMax&&
    <line x1={px(record.ode_steady)} y1="16" x2={px(record.ode_steady)} y2="128" stroke="#1d4ed8" strokeWidth="1.6"/>}
   {[0,0.25,0.5,0.75,1].map(f=><text key={f} x={36+368*f} y="142" textAnchor="middle">{(xMin+span*f).toFixed(2)}</text>)}
   <text x="8" y="12">Cnt</text>
   <text x="404" y="12" textAnchor="end" fill="#1d4ed8">ODE = {fmt(record?.ode_steady,3)}</text>
  </svg>
  <div className="telemetryRow">
   <span>{l('validOnlyNote')} (<b dir="ltr">Σ = {histTotal}</b>)</span>
   <span>{l('excludedNonSteady')} <b dir="ltr">{excluded}</b></span>
  </div>
 </section>
}

function HeatmapPanel({
 grid,data,mode,input,focus,series,setSeries,selectedCoord,setSelectedCoord,
 onLoadCell,onRunSweep,sweeping,offline,simulating,onOpenDetail,compact=false
}){
 const [palette,setPalette]=useState(false)
 const [sweepAxis,setSweepAxis]=useState('l_bg_c_scale')
 const [sweepRes,setSweepRes]=useState(7)

 if(!grid){
  return <section className="instBlock heatBlock expandedHeat">
   <div className="blockHead"><h3><Grid3x3/>{l('grid')}</h3></div>
   <p className="mutedNote">{l('sweepHint')}</p>
   {!offline&&onRunSweep&&<div className="sweepToolbar" dir="ltr">
    <select value={sweepAxis} onChange={e=>setSweepAxis(e.target.value)}>
     <option value="l_bg_c_scale">L_bg (0–4) × c_scale (0–10)</option>
     <option value="mu_c_scale">μ_max (0.008–0.035) × c_scale (0–8)</option>
    </select>
    <select value={sweepRes} onChange={e=>setSweepRes(Number(e.target.value))}>
     <option value={5}>5×5</option><option value={7}>7×7</option><option value={9}>9×9</option><option value={11}>11×11</option>
    </select>
    <button type="button" className="edaBtn edaPrimary miniLoadBtn" data-run-sweep disabled={sweeping}
      onClick={()=>onRunSweep(sweepAxis,sweepRes)}>
      <Play/><span>{sweeping?l('sweeping'):l('runSweep')}</span>
    </button>
   </div>}
  </section>
 }

 const xs=grid.l_bg_axis,ys=grid.c_scale_axis
 const xAxisName=grid.x_axis??'l_bg'
 const yAxisName=grid.y_axis??'c_scale'
 const stratKeys=Object.keys(grid.strategies)
 const activeSeries=grid.strategies[series]?series:stratKeys[0]
 const group=grid.strategies[activeSeries]
 const colors=palette?['#00224e','#fee838']:['#f0656d','#149e91']
 const text=([i,j,status])=>`${xAxisName}=${xs[i]} · ${yAxisName}=${ys[j]} · ${status}`
 const selected=selectedCoord
  ? group.cells.find(c=>c[0]===selectedCoord[0]&&c[1]===selectedCoord[1])??null
  : null
 const activeHost=activeHostParams(data,mode)
 const isSynced=Boolean(
  selected && mode==='resource_constrained' && xAxisName==='l_bg' && yAxisName==='c_scale'
  && Math.abs(activeHost.l_bg-xs[selected[0]])<1e-6
  && Math.abs(activeHost.c_scale-ys[selected[1]])<1e-6
 )

 return <section className={'instBlock heatBlock '+(compact?'compactHeat':'expandedHeat')}>
  <div className="blockHead">
   <h3><Grid3x3/>{l('grid')}</h3>
   <div className="headTools">
    <select aria-label={l('strategy')} value={activeSeries} onChange={e=>{setSeries(e.target.value);setSelectedCoord(null)}}>
     {stratKeys.map(id=><option key={id} value={id}>{l(id)}</option>)}
    </select>
    <button type="button" className="iconBtn" aria-pressed={palette} title={l('palette')} onClick={()=>setPalette(!palette)}><Palette/></button>
   </div>
  </div>
  {!compact&&!offline&&onRunSweep&&<div className="sweepToolbar" dir="ltr">
   <select value={sweepAxis} onChange={e=>setSweepAxis(e.target.value)} aria-label="Sweep axes">
    <option value="l_bg_c_scale">L_bg × c_scale</option>
    <option value="mu_c_scale">μ_max × c_scale</option>
   </select>
   <select value={sweepRes} onChange={e=>setSweepRes(Number(e.target.value))} aria-label="Grid resolution">
    <option value={5}>5×5</option><option value={7}>7×7</option><option value={9}>9×9</option><option value={11}>11×11</option>
   </select>
   <button type="button" className="edaBtn miniBtn" data-run-sweep disabled={sweeping}
     onClick={()=>onRunSweep(sweepAxis,sweepRes)}>
     <Play/><span>{sweeping?l('sweeping'):l('runSweep')}</span>
   </button>
  </div>}
  <div className="heatStage">
   <div className="heatCanvas" dir="ltr">
    <span className="axisY">{yAxisName}</span>
    <div className="heatMatrix" data-palette={palette?'Cividis':'Teal-Coral'}
      style={{gridTemplateColumns:`repeat(${xs.length},1fr)`,gridTemplateRows:`repeat(${ys.length},1fr)`}}>
     {group.cells.map(cell=>{
      const [i,j,status]=cell
      const active=selected&&selected[0]===i&&selected[1]===j
      return <button key={i+'-'+j} type="button" data-cell={i+'-'+j}
        className={active?'activeCell':''}
        style={{gridColumn:i+1,gridRow:ys.length-j,background:status==='PASS'?colors[1]:status==='FAIL'?colors[0]:'#94a3b8'}}
        aria-label={text(cell)} title={text(cell)} onClick={()=>{
         setSelectedCoord([i,j])
         if(compact&&onOpenDetail)onOpenDetail()
        }}/>
     })}
     <small className="axMaxY">{ys.at(-1)}</small><small className="axMinY">{ys[0]}</small>
     <small className="axMinX">{xs[0]}</small><small className="axMaxX">{xs.at(-1)}</small>
     <small className="axLabelX">{xAxisName}</small>
    </div>
   </div>
   {!compact&&<div className="cellInspector" data-synced={isSynced?'true':'false'}>
    <div className="inspectorTitle">
     <span>{l('open')}</span>
     <small className="inspectorSourceTag">{l('gridSweepTag')}</small>
    </div>
    {selected?<>
     <div className="kvRow"><span>{xAxisName} / {yAxisName}</span><b dir="ltr">{xs[selected[0]]} / {ys[selected[1]]}</b></div>
     <div className="kvRow"><span>{l('verdict')}</span><span className={'edaBadge '+selected[2]}>{selected[2]}</span></div>
     <div className="kvRow"><span>ON/OFF</span><b dir="ltr">{fmt(selected[4],3)}</b></div>
     <div className="inspectorFails">
      <small>{l('errors')}{selected[3].length?` · ${l('clickFailHint')}`:''}</small>
      {selected[3].length?selected[3].map(item=>{
       const [k,reason]=item.split(':')
       return <button key={item} type="button" className={'failItemBtn '+(input===k?'focusedFail':'')}
        onClick={()=>focus(k)}>
        <code dir="ltr">{k}</code><span>{l(reason)}</span>
       </button>
      }):<p className="okNote">{l('allPass')}</p>}
     </div>
     {isSynced?<div className="cellSyncOk"><CheckCircle2/><span>{l('cellLoadedMatch')}</span></div>:
      <div className="cellSyncBox">
       <p className="cellDiffNote">{l('cellSourceDiff')}</p>
       {offline?<small className="cellOfflineNote">{l('cellOfflineMissing')}</small>:
        <button type="button" className="edaBtn edaPrimary fullBtn miniLoadBtn loadGridCellBtn" disabled={simulating}
         onClick={()=>onLoadCell(xs[selected[0]],ys[selected[1]],activeSeries,group.assignment,xAxisName,yAxisName)}>
         <Activity/><span>{simulating?l('running'):l('loadCellLive')}</span>
        </button>}
      </div>}
    </>:<p className="hintNote">{l('selectCellHint')}</p>}
   </div>}
  </div>
  <div className="telemetryRow" dir="ltr">
   <span><i className="swatch" style={{background:colors[1]}}/>PASS {group.counts.PASS??0}/{group.planned}</span>
   <span>{selected?text(selected):activeSeries}</span>
  </div>
 </section>
}

function DiagnosePanel({graph,assignment,overrides,diagData,diagnosing,onRunDiagnose,offline,onInspectGate}){
 return <div className="deckStack diagStack">
  <section className="instBlock diagBlock">
   <div className="blockHead">
    <h3><FlaskConical/>{l('diagTab')}</h3>
    {!offline&&<button type="button" className="edaBtn edaPrimary miniBtn" data-run-diagnose disabled={diagnosing} onClick={onRunDiagnose}>
     <Activity/><span>{diagnosing?l('diagnosing'):l('runDiagnose')}</span>
    </button>}
   </div>
   {!diagData?<p className="mutedNote">{l('diagHint')}</p>:<>
    <div className="diagKpiGrid" dir="ltr">
     <div className="diagKpi">
      <span>{l('viabilityLabel')}</span>
      <b style={{color:diagData.min_circuit_viability<0.7?'#e11d48':'#0d9488'}}>{(diagData.min_circuit_viability*100).toFixed(1)}%</b>
     </div>
     <div className="diagKpi">
      <span>{l('peakLoadLabel')}</span>
      <b>{diagData.peak_internal_load.toFixed(2)}</b>
     </div>
     <div className="diagKpi">
      <span>ON/OFF · Fail</span>
      <b>{fmt(diagData.base_ratio,1)} · {diagData.base_fail_count}/{diagData.total_inputs}</b>
     </div>
    </div>

    <div className="diagSubHead">{l('sensRanking')}</div>
    <div className="sensList" dir="ltr">
     {diagData.sensitivities.slice(0,6).map((s,i)=>{
      const maxE=Math.max(...diagData.sensitivities.slice(0,6).map(x=>x.abs_elasticity),0.2)
      const w=Math.min(100,Math.round(100*s.abs_elasticity/maxE))
      const pos=s.elasticity>=0
      return <button key={i} type="button" className="sensRow" onClick={()=>onInspectGate?.(s.node_id)}>
       <span className="sensTag"><b>{s.node_id}</b>.{s.param}</span>
       <span className="sensTrack"><i style={{width:w+'%',background:s.rescues_failure?'#f59e0b':pos?'#0d9488':'#e11d48'}}/></span>
       <span className="sensVal">{pos?'+':''}{s.elasticity.toFixed(2)}{s.rescues_failure?' ★':''}</span>
      </button>
     })}
    </div>

    <div className="diagSubHead">{l('gateBreakdown')}</div>
    <table className="edaTable diagTable" dir="ltr">
     <thead><tr><th>Gate</th><th>Part</th><th>Load %</th><th>Growth</th><th>Regime</th></tr></thead>
     <tbody>{diagData.gate_reports.map(g=><tr key={g.node_id} onClick={()=>onInspectGate?.(g.node_id)}>
      <td><b>{g.node_id}</b></td>
      <td>{g.part_id}</td>
      <td>{g.load_share_pct}%</td>
      <td style={{color:g.toxic_warning?'#e11d48':'#0d9488',fontWeight:700}}>{Math.round(g.min_relative_growth*100)}%</td>
      <td><span className={'edaBadge '+(g.regime==='well_separated'?'PASS':'FAIL')}>{g.regime.replace('_',' ')}</span></td>
     </tr>)}</tbody>
    </table>
   </>}
  </section>
  <ConstructBlueprint graph={graph} assignment={assignment} overrides={overrides}/>
 </div>
}

function LiveConfigBlock({data,mode}){
 const {meta,assignment}=data
 const host=mode==='resource_constrained'?meta.host_rc:null
 return <section className="instBlock liveConfigBlock">
  <div className="blockHead"><h3><Cpu/>{l('liveSummary')}</h3><span className="headMeta" dir="ltr">{data.target}</span></div>
  <div className="kvList" dir="ltr">
   <div className="kvRow"><span>Mode</span><b>{l(mode)}</b></div>
   {host&&<div className="kvRow"><span>L_bg / c_scale</span><b>{host.l_bg} / {host.c_scale}</b></div>}
   <div className="kvRow"><span>Ω / T_end</span><b>{meta.omega} / {meta.horizon} min</b></div>
   <div className="kvRow"><span>UCF</span><b>{meta.ucf_version?.split('@')[0]??meta.ucf_id}</b></div>
  </div>
  <div className="partChipList" dir="ltr">
   {Object.entries(assignment||{}).map(([gid,pid])=><span key={gid} className="partChip">{gid} → {pid}</span>)}
  </div>
 </section>
}

const spots=Array.from({length:64},(_,i)=>{
 const a=i*2.399963,d=58*Math.sqrt((i+.5)/64)
 return `translate(${(71+d*Math.cos(a)).toFixed(2)} ${(68+d*Math.sin(a)).toFixed(2)}) rotate(${((i*113+i*i*31)%180)})`
})

function DarkFieldPanel({data,input,mode,time,compact=false}){
 const frames=data.unit_frames_64?.[mode]?.[input]??[]
 const axis=data.unit_frame_times
 const f=nearest(axis,time)
 const shown=frames.slice(0,64)
 const ssaNode=data.ssa_trajectories?.[mode]?.[input]
 const sIdx=nearest(data.ssa_times,time)
 return <section className={'instBlock unitsBlock '+(compact?'compactUnits':'expandedUnits')}>
  <div className="blockHead">
   <h3><Microscope/>{l('units')} · {shown.length}</h3>
   <span className="headMeta unitsTimeMeta" dir="ltr">{axis[f]} min</span>
  </div>
  <div className="unitsStage">
   <svg viewBox="0 0 178 138" dir="ltr" data-frame={axis[f]} role="img" aria-label={l('units')+' · '+axis[f]+' min'}>
    <circle cx="71" cy="68" r="65" fill="#071620" stroke="#334155" strokeWidth="1.6"/>
    <circle cx="71" cy="68" r="44" fill="none" stroke="#5eead4" strokeWidth="0.5" strokeDasharray="2 3" opacity="0.16"/>
    <circle cx="71" cy="68" r="22" fill="none" stroke="#5eead4" strokeWidth="0.5" strokeDasharray="2 3" opacity="0.16"/>
    {shown.map((v,i)=>{
     const k=Math.min(1,Math.max(0,v[f]/5))
     return <g key={i} transform={spots[i]} className="unit64" data-value={v[f]}>
      <title>{i+1} · {v[f]} RPU</title>
      <rect x="-5.8" y="-2.5" width="11.6" height="5" rx="2.5" fill="#0f2933"/>
      <rect x="-5.8" y="-2.5" width="11.6" height="5" rx="2.5" fill="#4ade80" opacity={0.08+0.92*k}/>
     </g>
    })}
    <rect x="146" y="14" width="7" height="108" fill="#0f2933" stroke="#475569" strokeWidth="0.8"/>
    {[0,1,2,3,4].map(b=><rect key={b} x="146.5" y={14.5+b*21.4} width="6" height="21.4" fill="#4ade80" opacity={1-b*0.2}/>)}
    {[0,1,2,3,4,5].map(n=><text key={n} x="157" y={125-n*21.6}>{n}</text>)}
   </svg>
   {!compact&&ssaNode&&<div className="unitStats" dir="ltr">
    <div className="kvRow"><span>Frame</span><b>{axis[f]} min</b></div>
    <div className="kvRow"><span>Mean</span><b>{fmt(ssaNode.mean_curve?.[sIdx],3)} RPU</b></div>
    <div className="kvRow"><span>Median (q50)</span><b>{fmt(ssaNode.q50?.[sIdx],3)} RPU</b></div>
    <div className="kvRow"><span>5%–95%</span><b>{fmt(ssaNode.q05?.[sIdx],2)} – {fmt(ssaNode.q95?.[sIdx],2)}</b></div>
   </div>}
  </div>
 </section>
}

function VerdictMatrix({data,input,mode,focus}){
 const rows=data.truth_matrix[mode]
 const current=rows.find(r=>r.input_key===input)??rows[0]
 const ratio=data.ode_series[mode].worst_ratio.ratio
 const sourceTag=data._live?l('live'):data.meta?.is_offline_seed?l('seed'):l('snapshot')
 const host=activeHostParams(data,mode)
 return <section className="matrixBay" data-source={data._live?'live':'snapshot'} data-lbg={host.l_bg} data-cscale={host.c_scale}>
  <div className="blockHead">
   <h3>{l('matrix')}</h3>
   <span className="headMeta" dir="ltr">{sourceTag} · {l(mode)} (L={host.l_bg}, c={host.c_scale}) · ON/OFF {fmt(ratio)}</span>
  </div>
  <div className="matrixScroll">
   <table className="edaTable" dir="ltr">
    <thead><tr>
     <th>{l('input')}</th><th>{l('expected')}</th><th>{l('level')}</th>
     <th>{l('verdict')}</th><th>t₅₀</th><th>Wilson 95%</th>
    </tr></thead>
    <tbody>{rows.map(r=><tr key={r.input_key} aria-selected={r===current} className={r===current?'active':''} onClick={()=>focus(r.input_key)}>
     <td><button type="button" className="rowKeyBtn" aria-pressed={r===current}>{r.input_key}</button></td>
     <td>{r.expected}</td>
     <td>{fmt(r.ode_steady,4)}</td>
     <td><span className={'edaBadge '+r.status} title={l(r.reason??r.status)}>{r.status==='NON_STEADY'?l('non_steady'):r.status}</span></td>
     <td title={r.t50==null?l(r.t50_reason??'—'):r.t50+' min'}>{fmt(r.t50)}</td>
     <td>{r.wilson95?'['+r.wilson95.map(v=>fmt(v,3)).join(', ')+']':'—'}</td>
    </tr>)}</tbody>
   </table>
  </div>
  <div className="telemetryRow matrixFoot">
   <span>SSA {l('valid')} <b dir="ltr">{current.ssa_valid}/{current.ssa_planned}</b></span>
   <span>{l('failure')} <b dir="ltr">{pct(current.ssa_failure_rate)}</b></span>
   {current.reason?<strong className="failReason">{l(current.reason)}</strong>:<span>{current.t50_reason?l(current.t50_reason):'t₅₀ · min'}</span>}
  </div>
 </section>
}

export function OutputStatusTag({data,input,mode}){
 const record=data.truth_matrix[mode]?.find(r=>r.input_key===input)
 if(!record)return null
 return <text className="snapOutput" x="52" y="36" fontSize={record.status==='NON_STEADY'?8:10}
   fontWeight="700" textAnchor="end" fill={record.status==='PASS'?'#0a7b6e':'#d92d4b'}>
   {record.status==='NON_STEADY'?l('non_steady'):'ODE '+record.status}
 </text>
}

export default function AnalyzerDeck({
 data,gridData,graph,assignment,overrides,input,mode,time,jump,focus,
 deckTab,setDeckTab,gridStrategy,setGridStrategy,gridCell,setGridCell,
 onLoadGridCell,onRunSweep,sweeping,diagData,diagnosing,onRunDiagnose,onInspectGate,
 offline,simulating
}){
 const activeGrid=gridData??data.grid_2d??null
 const tabs=[
  {id:'overview',icon:LayoutDashboard,label:l('overview')},
  {id:'scope',icon:BarChart3,label:l('scope')},
  {id:'heatmap',icon:Grid3x3,label:l('grid'),hidden:!activeGrid&&offline},
  {id:'units',icon:Microscope,label:l('units')},
  {id:'diagnose',icon:FlaskConical,label:l('diagTab')},
 ].filter(t=>!t.hidden)
 const activeTab=tabs.some(t=>t.id===deckTab)?deckTab:'overview'

 return <div className="analyzerDeck">
  <div className="deckTabBar" role="tablist" aria-label={l('mode')}>
   {tabs.map(t=>{
    const Icon=t.icon
    return <button key={t.id} type="button" role="tab" data-deck-tab={t.id}
      aria-selected={activeTab===t.id} onClick={()=>setDeckTab(t.id)}>
      <Icon/><span>{t.label}</span>
    </button>
   })}
  </div>
  <div className="deckUpper">
   {activeTab==='overview'&&<>
    <Oscilloscope data={data} input={input} mode={mode} time={time} jump={jump} compact/>
    <div className="overviewSplit">
     {activeGrid?<HeatmapPanel grid={activeGrid} data={data} mode={mode} input={input} focus={focus}
       series={gridStrategy} setSeries={setGridStrategy} selectedCoord={gridCell} setSelectedCoord={setGridCell}
       onLoadCell={onLoadGridCell} offline={offline} simulating={simulating}
       onOpenDetail={()=>setDeckTab('heatmap')} compact/>:
      <LiveConfigBlock data={data} mode={mode}/>}
     <DarkFieldPanel data={data} input={input} mode={mode} time={time} compact/>
    </div>
   </>}
   {activeTab==='scope'&&<div className="deckStack">
    <Oscilloscope data={data} input={input} mode={mode} time={time} jump={jump}/>
    <SteadyHistogram data={data} input={input} mode={mode}/>
   </div>}
   {activeTab==='heatmap'&&<HeatmapPanel grid={activeGrid} data={data} mode={mode} input={input} focus={focus}
     series={gridStrategy} setSeries={setGridStrategy} selectedCoord={gridCell} setSelectedCoord={setGridCell}
     onLoadCell={onLoadGridCell} onRunSweep={onRunSweep} sweeping={sweeping} offline={offline} simulating={simulating}/>}
   {activeTab==='units'&&<DarkFieldPanel data={data} input={input} mode={mode} time={time}/>}
   {activeTab==='diagnose'&&<DiagnosePanel graph={graph} assignment={assignment??data.assignment} overrides={overrides}
     diagData={diagData} diagnosing={diagnosing} onRunDiagnose={onRunDiagnose} offline={offline} onInspectGate={onInspectGate}/>}
  </div>
  <VerdictMatrix data={data} input={input} mode={mode} focus={focus}/>
 </div>
}
