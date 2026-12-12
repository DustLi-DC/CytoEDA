import React,{useEffect,useRef,useState} from 'react'
import {Activity,ChevronLeft,ChevronRight,Cpu,Palette,Pause,Play,Repeat,X} from 'lucide-react'
import {nearest} from './snapshots'
import {label as l} from './snapshotLabels'

const fmt=(v,n=2)=>v==null?'—':v.toFixed(n)
const pct=v=>v==null?'—':fmt(100*v,1)+'%'

export function TimeBar({times,time,seek,playing,play}){
 const [rate,speed]=useState(1),[loop,repeat]=useState(true)
 const at=nearest(times,time),last=times.length-1
 const move=i=>{play(false);seek(times[i])}
 useEffect(()=>{
   if(!playing)return
   if(at===last&&!loop){play(false);return}
   const timer=setTimeout(()=>seek(times[(at+1)%times.length]),125/rate)
   return ()=>clearTimeout(timer)
 },[playing,at,rate,loop,times,seek,play,last])
 return <div className="sequence timeBar" dir="ltr">
  <button className="playSequence" title={l(playing?'pause':'start')} onClick={()=>{
    if(!playing&&at===last)seek(0)
    play(!playing)
  }}>{playing?<Pause/>:<Play/>}</button>
  <button title={l('previous')} disabled={!at} onClick={()=>move(at-1)}><ChevronLeft/></button>
  <input type="range" min={0} max={times[last]} step={times[1]-times[0]} value={time}
   aria-label={l('time')} aria-valuetext={time+' min'} style={{'--position':100*time/times[last]+'%'}}
   onChange={e=>move(nearest(times,Number(e.target.value)))}/>
  <button title={l('next')} disabled={at===last} onClick={()=>move(at+1)}><ChevronRight/></button>
  <span><b>{time}</b> / {times[last]} min</span>
  <button className="sequenceSpeed" title={l('speed')} onClick={()=>speed(rate===2 ? .5 : rate*2)}>{rate.toFixed(1)}×</button>
  <button title={l('repeat')} aria-pressed={loop} onClick={()=>repeat(!loop)}><Repeat/></button>
 </div>
}

function Scope({data,input,mode,time,jump}){
 const {meta,times,ssa_times:axis}=data
 const ode=data.ode_series[mode].output[input]
 const ssaNode=data.ssa_trajectories?.[mode]?.[input]
 const trajectories=ssaNode?.trajectories??[]
 const mean_curve=ssaNode?.mean_curve??[]
 const {low,high}=meta.thresholds
 const [start,end]=meta.steady_window
 const max=Math.ceil(Math.max(high,...ode,...trajectories.flat())*1.06)||1
 const x=t=>37+369*t/meta.horizon,y=v=>166-150*v/max
 const line=(values,ts)=>values.map((v,i)=>x(ts[i]).toFixed(2)+','+y(v).toFixed(2)).join(' ')
 const odePts=line(ode,times)
 const areaPts=`${x(times[0]).toFixed(2)},166 ${odePts} ${x(times.at(-1)).toFixed(2)},166`
 const index=nearest(times,time),s=nearest(axis,time)
 function point(e){
   const svg=e.currentTarget
   const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse())
   jump(times[nearest(times,(p.x-37)/369*meta.horizon)])
 }
 const sourceTag=data._live?l('live'):meta.is_offline_seed?l('seed'):l('snapshot')
 return <section className="card snapScope" data-input={input} data-preset={data.preset_id} data-mode={mode} data-live={data._live?'true':'false'}>
  <h2><Activity/>{l('scope')}<small dir="ltr">{sourceTag} · {data.case_code} / {input}</small></h2>
  <svg viewBox="0 0 420 194" dir="ltr" role="img" aria-label={l('scope')+' '+input} onPointerDown={e=>{
     e.currentTarget.setPointerCapture(e.pointerId);point(e)
   }} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))point(e)}}>
   <defs>
    <linearGradient id="odeAreaGrad" x1="0" y1="0" x2="0" y2="1">
     <stop offset="0%" stopColor="#0d9488" stopOpacity="0.16"/>
     <stop offset="100%" stopColor="#0d9488" stopOpacity="0.01"/>
    </linearGradient>
    <linearGradient id="steadyGrad" x1="0" y1="0" x2="0" y2="1">
     <stop offset="0%" stopColor="#99f6e4" stopOpacity="0.42"/>
     <stop offset="100%" stopColor="#ccfbf1" stopOpacity="0.18"/>
    </linearGradient>
   </defs>
   <rect className="steadyBand" x={x(start)} width={x(end)-x(start)} y="16" height="150" fill="url(#steadyGrad)" rx="2"/>
   {Array.from({length:7},(_,i)=>i*meta.horizon/6).map(t=><g key={t}>
     <path stroke="#e2e8f0" strokeDasharray="2 2.5" d={'M'+x(t)+' 16v150'}/>
     <text textAnchor="middle" x={x(t)} y="179">{Math.round(t)}</text>
   </g>)}
   {[0,1,2,3,4].map(i=><g key={i}>
    <path stroke={i===0?'#cbd5e1':'#e2e8f0'} strokeDasharray={i===0?'':'2 2.5'} d={'M37 '+y(i*max/4)+'h369'}/>
    <text textAnchor="end" x="31" y={y(i*max/4)+3}>{i*max/4}</text>
   </g>)}
   <text x="8" y="10" fontWeight="600">RPU</text><text x="221" y="192" textAnchor="middle">t (min)</text>
   <text x="406" y="10" textAnchor="end">{l('steady')} · <tspan style={{unicodeBidi:'isolate',direction:'ltr'}}>{start}–{end}</tspan></text>
   <polygon points={areaPts} fill="url(#odeAreaGrad)"/>
   {trajectories.slice(0,15).map((v,i)=><polyline key={i} className="ssaTrace" points={line(v,axis)}
     stroke="#14b8a6" opacity=".20" fill="none" strokeWidth="1.05"/>)}
   {[[low,'#e11d48','low'],[high,'#0f766e','high']].map(([v,color,id])=><g key={id}>
    <path className="threshold" d={'M37 '+y(v)+'h369'} stroke={color} strokeDasharray="4 3" strokeWidth="1.2" opacity="0.82"/>
    <text x="42" y={y(v)-4} style={{fill:color,paintOrder:'stroke',stroke:'white',strokeWidth:3.5,fontWeight:600}}>θ {id} = {v}</text>
   </g>)}
   <polyline className="odeTrace" points={odePts} fill="none" stroke="#0d746c" strokeWidth="2.35" strokeLinejoin="round" strokeLinecap="round"/>
   <path className="timeCursor" data-time={time} d={'M'+x(time)+' 16v150'} stroke="#334155" strokeWidth="1.15" strokeDasharray="3.5 3" opacity="0.75"/>
   <circle cx={x(time)} cy={y(ode[index])} r="7" fill="#0d9488" opacity="0.20"/>
   <circle cx={x(time)} cy={y(ode[index])} r="3.8" fill="#0d746c" stroke="white" strokeWidth="1.7"/>
  </svg>
  <div className="scopeKey" dir="ltr">
   <b>{time} min</b><span>ODE {fmt(ode[index],3)}</span>
   <span>SSA ×{trajectories.length} · μ {fmt(mean_curve[s],3)}{axis[s]!==time?' @ '+axis[s]:''}</span>
  </div>
 </section>
}

function Matrix({data,input,mode,focus}){
 const rows=data.truth_matrix[mode]
 const current=rows.find(r=>r.input_key===input)??rows[0]
 const ratio=data.ode_series[mode].worst_ratio.ratio
 return <section className="card snapMatrix">
  <h2>{l('matrix')}<small dir="ltr">ON/OFF · {fmt(ratio)}</small></h2>
  <table dir="ltr">
   <thead><tr><th>{l('input')}</th><th>{l('expected')}</th><th title="RPU">ODE · {l('level')}</th>
    <th>{l('verdict')}</th><th>t₅₀</th><th title={l('failure')}>Wilson 95%</th></tr></thead>
   <tbody>{rows.map(r=><tr key={r.input_key} aria-selected={r===current} className={r===current?'active':''}
    onClick={()=>focus(r.input_key)}>
    <td><button type="button" className="snapRow" aria-pressed={r===current}>{r.input_key}</button></td><td>{r.expected}</td>
    <td>{fmt(r.ode_steady,4)}</td>
    <td><span className={'snapBadge '+r.status} title={l(r.reason??r.status)}>{r.status==='NON_STEADY'?l('non_steady'):r.status}</span></td>
    <td title={r.t50==null?l(r.t50_reason??'—'):r.t50+' min'}>{fmt(r.t50)}</td>
    <td title={r.wilson95?.join(' – ')}>{r.wilson95?'['+r.wilson95.map(v=>fmt(v,3)).join(', ')+']':'—'}</td>
   </tr>)}</tbody>
  </table>
  <div className="matrixDetail">
    <span>SSA · {l('valid')} <b dir="ltr">{current.ssa_valid}/{current.ssa_planned}</b></span>
    <span>{l('failure')} <b dir="ltr">{pct(current.ssa_failure_rate)}</b></span>
    {current.reason?<strong>{l(current.reason)}</strong>:current.t50_reason?<span>t₅₀ · {l(current.t50_reason)}</span>:<span>t₅₀ · min</span>}
  </div>
 </section>
}

function Heatmap({grid,pause}){
 const [palette,change]=useState(false)
 const [series,choose]=useState('resource_aware_sa')
 const [selected,select]=useState(null)
 const dialog=useRef()
 const xs=grid.l_bg_axis,ys=grid.c_scale_axis
 const group=grid.strategies[series]
 const colors=palette?['#00224e','#fee838']:['#e85d63','#0d9488']
 const text=([i,j,status])=>'L_bg '+xs[i]+' · c_scale '+ys[j]+' · '+status
 return <section className="card snapHeat">
  <h2>{l('grid')}<button className="paletteSwitch" aria-pressed={palette}
    title={l('palette')+' · '+(palette?'Teal-Coral':'Cividis')} onClick={()=>change(!palette)}><Palette/></button></h2>
  <div className="heatBody" dir="ltr">
   <span className="yAxis">c_scale</span>
   <div className="heatCells" data-palette={palette?'Cividis':'Teal-Coral'} style={{gridTemplateColumns:'repeat('+xs.length+',1fr)',gridTemplateRows:'repeat('+ys.length+',1fr)'}}>
    {group.cells.map(cell=>{
     const [i,j,status]=cell
     return <button key={i+'-'+j} style={{gridColumn:i+1,gridRow:ys.length-j,
      background:status==='PASS'?colors[1]:status==='FAIL'?colors[0]:'#94a3b8'}}
      data-cell={i+'-'+j} aria-label={text(cell)} title={text(cell)} onClick={()=>{
        pause();select(cell);dialog.current.showModal()
      }}/>
    })}
    <small className="heatMaxY">{ys.at(-1)}</small><small className="heatMinY">{ys[0]}</small>
    <small className="heatMinX">{xs[0]}</small><small className="heatMaxX">{xs.at(-1)}</small>
    <small className="heatX">L_bg</small>
   </div>
  </div>
  <div className="gridFoot">
   <select aria-label={l('strategy')} value={series} onChange={e=>choose(e.target.value)} title={series}>
    {Object.keys(grid.strategies).map(id=><option key={id} value={id}>{l(id)}</option>)}
   </select>
   <span dir="ltr" title="PASS"><i style={{background:colors[1]}}/>{group.counts.PASS??0}/{group.planned}</span>
  </div>
  <dialog ref={dialog} className="gridDetail" aria-label={l('open')}>
   <h2>{l('open')}<button title={l('dismiss')} onClick={()=>dialog.current.close()}><X/></button></h2>
   {selected&&<>
    <p dir="ltr">{series}</p>
    <strong dir="ltr" className={selected[2]}>{text(selected)}</strong>
    <p dir="ltr">ON/OFF · {fmt(selected[4],3)}</p>
    <p>{l('errors')}</p>
    {selected[3].length?selected[3].map(key=>{
      const [id,reason]=key.split(':')
      return <p key={key}><bdi>{id}</bdi> · {l(reason)}</p>
    }):'—'}
   </>}
  </dialog>
 </section>
}

function LiveSummaryCard({data,mode}){
 const {meta,assignment}=data
 const host=mode==='resource_constrained'?meta.host_rc:null
 return <section className="card snapLiveSummary">
  <h2><Cpu/>{l('liveSummary')}</h2>
  <dl className="snapshotValues" dir="ltr">
   <div><dt>Mode</dt><dd>{l(mode)}</dd></div>
   {host&&<><div><dt>L_bg / c_scale</dt><dd>{host.l_bg} / {host.c_scale}</dd></div></>}
   <div><dt>Ω / T</dt><dd>{meta.omega} / {meta.horizon}</dd></div>
   <div><dt>UCF</dt><dd>{meta.ucf_version?.split('@')[0]??meta.ucf_id}</dd></div>
  </dl>
  <div className="allocTags" dir="ltr">
   {Object.entries(assignment||{}).map(([gid,pid])=><span key={gid} className="allocTag">{gid}: {pid}</span>)}
  </div>
 </section>
}

// Positions are decorative and invariant. Each mark keeps the same row across frames.
const spots=Array.from({length:64},(_,i)=>{
 const a=i*2.399963,d=58*Math.sqrt((i+.5)/64)
 return 'translate('+(71+d*Math.cos(a))+' '+(68+d*Math.sin(a))+') rotate('+((i*113+i*i*31)%180)+')'
})
function Units({frames,axis,time}){
 const f=nearest(axis,time)
 const shown=frames.slice(0,64)
 return <section className="card snapUnits">
  <h2>{l('units')} · {shown.length}</h2>
  <svg viewBox="0 0 178 138" dir="ltr" data-frame={axis[f]} role="img" aria-label={l('units')+' · '+axis[f]+' min'}>
   <defs>
    <radialGradient id="darkField" cx="46%" cy="42%" r="60%">
     <stop offset="0%" stopColor="#133d44"/><stop offset="62%" stopColor="#081f2c"/><stop offset="100%" stopColor="#030b14"/>
    </radialGradient>
    <linearGradient id="scale64" x2="0" y2="1">
     <stop offset="0%" stopColor="#6ee7b7"/><stop offset="45%" stopColor="#10b981"/><stop offset="100%" stopColor="#0c262c"/>
    </linearGradient>
   </defs>
   <circle cx="71" cy="68" r="66.2" fill="none" stroke="#cbd5e1" strokeWidth="1"/>
   <circle cx="71" cy="68" r="64.5" fill="url(#darkField)" stroke="#334155" strokeWidth="1.8"/>
   <circle cx="71" cy="68" r="44" fill="none" stroke="#5eead4" strokeWidth="0.5" strokeDasharray="2 3" opacity="0.14"/>
   <circle cx="71" cy="68" r="22" fill="none" stroke="#5eead4" strokeWidth="0.5" strokeDasharray="2 3" opacity="0.14"/>
   <path d="M71 8v6 M71 122v6 M11 68h6 M125 68h6" stroke="#5eead4" strokeWidth="0.7" opacity="0.22"/>
   {shown.map((v,i)=>{
    const k=Math.min(1,Math.max(0,v[f]/5))
    return <g key={i} transform={spots[i]} className="unit64" data-value={v[f]}>
     <title>{i+1} · {v[f]} RPU</title>
     <rect x="-8.5" y="-5.2" width="17" height="10.4" rx="5.2" fill="#34d399" opacity={.18*k}/>
     <rect x="-6" y="-2.6" width="12" height="5.2" rx="2.6" fill="#0d2228"/>
     <rect x="-6" y="-2.6" width="12" height="5.2" rx="2.6" fill="#6ee7b7" opacity={0.08+0.92*k} stroke="#a7f3d0" strokeWidth=".5"/>
    </g>
   })}
   <rect x="146" y="14" width="7.5" height="108" rx="3.5" fill="url(#scale64)" stroke="#475569" strokeWidth="0.8"/>
   {[0,1,2,3,4,5].map(n=><text key={n} x="157" y={125-n*21.6}>{n}</text>)}
  </svg>
  <small>{l('frame')} · <bdi>{axis[f]} min · RPU</bdi></small>
 </section>
}

export function SnapshotBadge({data,input,mode}){
 const record=data.truth_matrix[mode]?.find(r=>r.input_key===input)
 if(!record)return null
 return <text className="snapOutput" x="51" y="36" fontSize={record.status==='NON_STEADY'?8:10}
   fontWeight="700" textAnchor="end" fill={record.status==='PASS'?'#059669':'#e11d48'}>
   {record.status==='NON_STEADY'?l('non_steady'):'ODE '+record.status}
 </text>
}

export function SnapshotPanel({data,input,mode,time,jump,focus}){
 const frames=data.unit_frames_64?.[mode]?.[input]??[]
 return <>
  <Scope {...{data,input,mode,time,jump}}/>
  <Matrix {...{data,input,mode,focus}}/>
  <div className="snapPair">
   {data.grid_2d?<Heatmap grid={data.grid_2d} pause={()=>jump(time)}/>:<LiveSummaryCard data={data} mode={mode}/>}
   <Units frames={frames} axis={data.unit_frame_times} time={time}/>
  </div>
 </>
}
