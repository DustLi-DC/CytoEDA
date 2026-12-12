import React,{useMemo,useState} from 'react'
import {Activity,ArrowLeft,CheckCircle2,Network,Play,Search} from 'lucide-react'
import {extensions} from './snapshots'
import {label as l} from './snapshotLabels'
import {UCF_PARTS} from './GateInspector'

function RepressilatorRingArt({assignment,status,period}){
 const sustained=status==='SUSTAINED_OSCILLATION'
 const ringStroke=sustained?'#0d9488':'#94a3b8'
 const ringFill=sustained?'#ecfdf9':'#f8fafc'
 return <svg viewBox="0 0 280 236" dir="ltr" role="img" aria-label="Repressilator genetic ring topology">
  <circle cx="140" cy="120" r="74" fill="none" stroke="#e2e8f0" strokeWidth="2" strokeDasharray="5 4"/>
  <circle cx="140" cy="120" r="30" fill={ringFill} stroke={ringStroke} strokeWidth="1.5"/>
  <path d="M123 120 Q129 109 135 120 T147 120 T157 120" fill="none" stroke={ringStroke} strokeWidth="2" strokeLinecap="round"/>
  <text x="140" y="139" textAnchor="middle" fontSize="9.5" fontWeight="700" fill={sustained?'#0f766e':'#64748b'}>
   {sustained && period ? `T ≈ ${period.toFixed(0)}m` : status==='DAMPED_OSCILLATION'?'DAMPED':'LOCKED'}
  </text>
  <path d="M172 56 A74 74 0 0 1 210 139" fill="none" stroke="#0d9488" strokeWidth="2.2" strokeLinecap="round"/>
  <line x1="203" y1="142" x2="217" y2="136" stroke="#0d9488" strokeWidth="2.4" strokeLinecap="round"/>
  <path d="M176 189 A74 74 0 0 1 104 189" fill="none" stroke="#3b82f6" strokeWidth="2.2" strokeLinecap="round"/>
  <line x1="106" y1="182" x2="102" y2="196" stroke="#3b82f6" strokeWidth="2.4" strokeLinecap="round"/>
  <path d="M70 139 A74 74 0 0 1 108 56" fill="none" stroke="#f59e0b" strokeWidth="2.2" strokeLinecap="round"/>
  <line x1="104" y1="50" x2="112" y2="62" stroke="#f59e0b" strokeWidth="2.4" strokeLinecap="round"/>

  <g transform="translate(140 38)">
   <rect x="-44" y="-20" width="88" height="40" rx="5" fill="#ffffff" stroke="#0d9488" strokeWidth="1.6"/>
   <rect x="-43" y="-19" width="86" height="15" rx="4" fill="#f0fdfa"/>
   <text x="0" y="-8.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#0d9488">R1 · Repressor</text>
   <text x="0" y="11" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#1e293b">{assignment.R1}</text>
  </g>
  <g transform="translate(210 170)">
   <rect x="-44" y="-20" width="88" height="40" rx="5" fill="#ffffff" stroke="#3b82f6" strokeWidth="1.6"/>
   <rect x="-43" y="-19" width="86" height="15" rx="4" fill="#eff6ff"/>
   <text x="0" y="-8.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#2563eb">R2 · Repressor</text>
   <text x="0" y="11" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#1e293b">{assignment.R2}</text>
  </g>
  <g transform="translate(70 170)">
   <rect x="-44" y="-20" width="88" height="40" rx="5" fill="#ffffff" stroke="#f59e0b" strokeWidth="1.6"/>
   <rect x="-43" y="-19" width="86" height="15" rx="4" fill="#fffbeb"/>
   <text x="0" y="-8.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#d97706">R3 · Repressor</text>
   <text x="0" y="11" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#1e293b">{assignment.R3}</text>
  </g>
 </svg>
}

function PhasePortraitSvg({r1,r2,cutIndex}){
 const max1=Math.max(1,...r1)*1.08
 const max2=Math.max(1,...r2)*1.08
 const px=v=>34+214*(v/max1)
 const py=v=>150-124*(v/max2)
 const transPts=r1.slice(0,cutIndex+1).map((v,i)=>`${px(v).toFixed(1)},${py(r2[i]).toFixed(1)}`).join(' ')
 const steadyPts=r1.slice(cutIndex).map((v,i)=>`${px(v).toFixed(1)},${py(r2[cutIndex+i]).toFixed(1)}`).join(' ')
 return <svg viewBox="0 0 264 172" dir="ltr" role="img" aria-label="R1 R2 phase portrait">
  {[0,0.5,1].map(f=><g key={f}>
   <line x1="34" y1={150-124*f} x2="248" y2={150-124*f} stroke={f===0?'#94a3b8':'#e2e8f0'} strokeWidth="0.8"/>
   <line x1={34+214*f} y1="26" x2={34+214*f} y2="150" stroke={f===0?'#94a3b8':'#e2e8f0'} strokeWidth="0.8"/>
  </g>)}
  <polyline points={transPts} fill="none" stroke="#94a3b8" strokeWidth="1.2" strokeDasharray="3 2.5"/>
  <polyline points={steadyPts} fill="none" stroke="#0d9488" strokeWidth="2.1" strokeLinejoin="round"/>
  <circle cx={px(r1.at(-1))} cy={py(r2.at(-1))} r="3.5" fill="#e11d48" stroke="#fff" strokeWidth="1.2"/>
  <text x="141" y="166" textAnchor="middle" fontSize="10" fill="#64748b">R1 (RPU)</text>
  <text x="8" y="20" fontSize="10" fill="#64748b">R2</text>
 </svg>
}

function FflMotifKeyArt(){
 return <div className="fflKeyBar" dir="ltr">
  <div className="fflKeyItem">
   <svg width="74" height="36" viewBox="0 0 74 36" aria-hidden="true">
    <line x1="16" y1="10" x2="36" y2="10" stroke="#0d9488" strokeWidth="1.6"/>
    <line x1="46" y1="10" x2="58" y2="23" stroke="#0d9488" strokeWidth="1.6"/>
    <path d="M16 14 L56 26" stroke="#0d9488" strokeWidth="1.6"/>
    <circle cx="11" cy="10" r="6" fill="#eff6ff" stroke="#3b82f6" strokeWidth="1.4"/>
    <text x="11" y="13" textAnchor="middle" fontSize="8" fontWeight="700" fill="#2563eb">X</text>
    <circle cx="41" cy="10" r="6" fill="#ecfdf9" stroke="#0d9488" strokeWidth="1.4"/>
    <text x="41" y="13" textAnchor="middle" fontSize="8" fontWeight="700" fill="#0d9488">Y</text>
    <circle cx="62" cy="27" r="6" fill="#f8fafc" stroke="#64748b" strokeWidth="1.4"/>
    <text x="62" y="30" textAnchor="middle" fontSize="8" fontWeight="700" fill="#1e293b">Z</text>
   </svg>
   <div><b>C-FFL</b><small>Coherent (+/+/+)</small></div>
  </div>
  <div className="fflKeyItem">
   <svg width="74" height="36" viewBox="0 0 74 36" aria-hidden="true">
    <line x1="16" y1="10" x2="36" y2="10" stroke="#0d9488" strokeWidth="1.6"/>
    <line x1="46" y1="10" x2="56" y2="21" stroke="#e11d48" strokeWidth="1.6" strokeDasharray="3 2"/>
    <line x1="53" y1="23" x2="59" y2="18" stroke="#e11d48" strokeWidth="1.8"/>
    <path d="M16 14 L56 26" stroke="#0d9488" strokeWidth="1.6"/>
    <circle cx="11" cy="10" r="6" fill="#eff6ff" stroke="#3b82f6" strokeWidth="1.4"/>
    <text x="11" y="13" textAnchor="middle" fontSize="8" fontWeight="700" fill="#2563eb">X</text>
    <circle cx="41" cy="10" r="6" fill="#ecfdf9" stroke="#0d9488" strokeWidth="1.4"/>
    <text x="41" y="13" textAnchor="middle" fontSize="8" fontWeight="700" fill="#0d9488">Y</text>
    <circle cx="62" cy="27" r="6" fill="#f8fafc" stroke="#64748b" strokeWidth="1.4"/>
    <text x="62" y="30" textAnchor="middle" fontSize="8" fontWeight="700" fill="#1e293b">Z</text>
   </svg>
   <div><b>I-FFL</b><small>Incoherent (+/-/+)</small></div>
  </div>
 </div>
}

export function RepressilatorView({onBack,offline=false}){
 const data=extensions.repressilator
 const condKeys=Object.keys(data.ode_series)
 const [cond,setCond]=useState(condKeys[0])
 const [parts,setParts]=useState([data.assignment.R1,data.assignment.R2,data.assignment.R3])
 const [repMode,setRepMode]=useState('resource_constrained')
 const [lBg,setLbg]=useState(0.5)
 const [cScale,setCscale]=useState(1.0)
 const [muMax,setMuMax]=useState(0.023)
 const [horizonIn,setHorizonIn]=useState(1800)
 const [twoStage,setTwoStage]=useState(true)
 const [liveRep,setLiveRep]=useState(null)
 const [busy,setBusy]=useState(false)
 const [repErr,setRepErr]=useState('')

 async function runLiveRep(){
  setBusy(true);setRepErr('')
  try{
   const r=await fetch('/api/v1/repressilator',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({parts,mode:repMode,l_bg:lBg,c_scale:cScale,mu_max:muMax,horizon:horizonIn,use_two_stage:twoStage}),
   })
   const d=await r.json().catch(()=>null)
   if(!r.ok||!d){setRepErr(typeof d?.detail==='string'?d.detail:l('liveError'));return}
   setLiveRep(d)
  }catch{setRepErr(l('liveError'))}
  finally{setBusy(false)}
 }

 const active=liveRep?{
  label:`Live (${repMode==='ideal'?'Ideal':`L=${lBg}, c=${cScale}, μ=${muMax}`})`,
  nodes:liveRep.nodes,oscillation:liveRep.oscillation
 }:data.ode_series[cond]
 const times=liveRep?liveRep.times:data.times
 const horizon=liveRep?liveRep.meta.horizon:data.meta.horizon
 const assign=liveRep?liveRep.assignment:data.assignment
 const cut=horizon*0.35
 const cutIndex=Math.max(1,times.findIndex(t=>t>=cut))
 const maxVal=Math.ceil(Math.max(4,...active.nodes.R1,...active.nodes.R2,...active.nodes.R3)*1.08)
 const x=t=>44+690*t/horizon
 const y=v=>238-206*v/maxVal
 const poly=arr=>arr.map((v,i)=>x(times[i]).toFixed(1)+','+y(v).toFixed(1)).join(' ')
 const colors={R1:'#0d9488',R2:'#3b82f6',R3:'#f59e0b'}

 return <div className="extWorkspace">
  <div className="extHeader">
   <button type="button" className="edaBtn" onClick={onBack}><ArrowLeft/><span>{l('backToCircuit')}</span></button>
   <div className="extTitles">
    <h2><Activity/>{l('oscTitle')}</h2>
    <small>{l('oscCriterion')} · UCF: <bdi>{data.meta.ucf_version}</bdi></small>
   </div>
   <div className="edaSeg" dir="ltr">
    {condKeys.map(k=><button key={k} type="button" aria-pressed={!liveRep&&cond===k} onClick={()=>{setLiveRep(null);setCond(k)}}>
     {k==='ideal'?l('ideal'):k==='rc_moderate'?'RC (0.5 / 1.0)':'RC (2.0 / 2.5)'}
    </button>)}
   </div>
  </div>

  {!offline&&<div className="extControlBar" dir="ltr">
   {[0,1,2].map(i=><label key={i} className="extField">
    <span>R{i+1}</span>
    <select value={parts[i]} onChange={e=>setParts(p=>p.map((v,j)=>j===i?e.target.value:v))}>
     {UCF_PARTS.map(u=><option key={u.part_id} value={u.part_id}>{u.part_id} ({u.group}, n={u.n_hill})</option>)}
    </select>
   </label>)}
   <label className="extField"><span>Mode</span>
    <select value={repMode} onChange={e=>setRepMode(e.target.value)}>
     <option value="ideal">Ideal</option><option value="resource_constrained">Constrained</option>
    </select>
   </label>
   <label className="extField"><span>L_bg</span><input type="number" step="0.2" min="0" max="10" value={lBg} onChange={e=>setLbg(Number(e.target.value))}/></label>
   <label className="extField"><span>c_scale</span><input type="number" step="0.5" min="0" max="10" value={cScale} onChange={e=>setCscale(Number(e.target.value))}/></label>
   <label className="extField"><span>μ_max</span><input type="number" step="0.002" min="0.005" max="0.06" value={muMax} onChange={e=>setMuMax(Number(e.target.value))}/></label>
   <label className="extField"><span>T (m)</span><input type="number" step="300" min="600" max="3600" value={horizonIn} onChange={e=>setHorizonIn(Number(e.target.value))}/></label>
   <label className="extCheck"><input type="checkbox" checked={twoStage} onChange={e=>setTwoStage(e.target.checked)}/><span>{l('twoStageDelay')}</span></label>
   <button type="button" className="edaBtn edaPrimary" data-run-rep-live disabled={busy} onClick={runLiveRep}>
    <Play/><span>{busy?l('running'):l('runRepLive')}</span>
   </button>
   {repErr&&<span className="warnText">{repErr}</span>}
  </div>}

  <div className="extGrid repGrid">
   <section className="edaPanel repPlot">
    <div className="panelHead">
     <h3>{active.label}</h3>
     <span className={'edaBadge '+(active.oscillation.status==='SUSTAINED_OSCILLATION'?'PASS':'FAIL')} dir="ltr">
      {active.oscillation.status}
     </span>
    </div>
    <svg viewBox="0 0 760 274" dir="ltr" role="img" aria-label="Repressilator waveform">
     <rect x={x(0)} width={x(cut)-x(0)} y="24" height="214" fill="#f1f5f9"/>
     <line x1={x(cut)} y1="24" x2={x(cut)} y2="238" stroke="#94a3b8" strokeDasharray="4 3"/>
     {[0,1,2,3,4,5,6].map(i=>{
      const t=Math.round(horizon*i/6)
      return <g key={i}>
       <line x1={x(t)} y1="24" x2={x(t)} y2="238" stroke="#e2e8f0"/>
       <text x={x(t)} y="254" textAnchor="middle">{t}</text>
      </g>
     })}
     {[0,1,2,3,4].map(i=>{
      const v=Number((maxVal*i/4).toFixed(1))
      return <g key={i}>
       <line x1="44" y1={y(v)} x2="734" y2={y(v)} stroke={i===0?'#94a3b8':'#e2e8f0'}/>
       <text x="36" y={y(v)+4} textAnchor="end">{v}</text>
      </g>
     })}
     <text x="10" y="16">RPU</text>
     <text x="390" y="270" textAnchor="middle">t (min)</text>
     <text x={x(cut/2)} y="38" textAnchor="middle" fill="#64748b">Transient (0–{Math.round(cut)} min)</text>
     {(['R3','R2','R1']).map(rid=><polyline key={rid} fill="none" stroke={colors[rid]}
       strokeWidth={rid==='R1'?2.2:1.5} opacity={rid==='R1'?1:0.78} points={poly(active.nodes[rid])}/>)}
     {active.oscillation.peak_times.map((pt,i)=><circle key={i} cx={x(pt)} cy={y(active.oscillation.peak_values[i])}
       r="4" fill="#e11d48" stroke="#fff" strokeWidth="1.4"/>)}
    </svg>
    <div className="repLegend" dir="ltr">
     {(['R1','R2','R3']).map(rid=><span key={rid}><i style={{background:colors[rid]}}/>{rid} · {assign[rid]}</span>)}
     <span><i style={{background:'#e11d48',borderRadius:'50%'}}/>R1 Peaks ({active.oscillation.peak_count})</span>
     {active.oscillation.mean_period&&<span>T = {active.oscillation.mean_period.toFixed(1)} min</span>}
    </div>
   </section>
   <div className="repSideCol">
    <section className="edaPanel repRingPanel">
     <div className="panelHead"><h3>Topology</h3><code dir="ltr">R1 ⊣ R2 ⊣ R3 ⊣ R1</code></div>
     <RepressilatorRingArt assignment={assign} status={active.oscillation.status} period={active.oscillation.mean_period}/>
    </section>
    <section className="edaPanel repPhasePanel">
     <div className="panelHead"><h3>{l('phasePortrait')}</h3><code dir="ltr">Limit Cycle</code></div>
     <PhasePortraitSvg r1={active.nodes.R1} r2={active.nodes.R2} cutIndex={cutIndex}/>
    </section>
   </div>
   <section className="edaPanel repTablePanel">
    <div className="panelHead"><h3>{l('oscCondition')}</h3><code dir="ltr">R1→R2→R3→R1</code></div>
    <table className="edaTable" dir="ltr">
     <thead><tr>
      <th>{l('oscCondition')}</th><th>{l('verdict')}</th><th>{l('oscPeaks')}</th>
      <th>{l('oscPeriod')}</th><th>{l('oscAmp')}</th><th>{l('oscRatio')}</th>
     </tr></thead>
     <tbody>{condKeys.map(k=>{
      const c=data.ode_series[k],o=c.oscillation
      return <tr key={k} className={!liveRep&&cond===k?'active':''} onClick={()=>{setLiveRep(null);setCond(k)}}>
       <td><b>{c.label}</b></td>
       <td><span className={'edaBadge '+(o.status==='SUSTAINED_OSCILLATION'?'PASS':'FAIL')}>{o.status}</span></td>
       <td>{o.peak_count}</td>
       <td>{o.mean_period?.toFixed(1)??'—'}</td>
       <td>{o.mean_amplitude?.toFixed(3)??'—'}</td>
       <td>{o.min_amplitude_ratio?.toFixed(4)??'—'}</td>
      </tr>
     })}</tbody>
    </table>
   </section>
  </div>
 </div>
}

export function RegulonView({onBack,offline=false}){
 const data=extensions.regulondb
 const [query,setQuery]=useState('')
 const [seedInput,setSeedInput]=useState('CRP,AraC')
 const [hops,setHops]=useState(1)
 const [liveSub,setLiveSub]=useState(null)
 const [busy,setBusy]=useState(false)
 const [regErr,setRegErr]=useState('')

 async function fetchSubnetwork(seedStr=seedInput,hopVal=hops){
  if(!seedStr.trim())return
  setBusy(true);setRegErr('')
  try{
   const url=`/api/v1/regulon/subnetwork?seed=${encodeURIComponent(seedStr.trim())}&hops=${hopVal}&limit=80`
   const r=await fetch(url)
   const d=await r.json().catch(()=>null)
   if(!r.ok||!d){setRegErr(typeof d?.detail==='string'?d.detail:l('liveError'));return}
   setLiveSub(d)
  }catch{setRegErr(l('liveError'))}
  finally{setBusy(false)}
 }

 const subtypes=['C1-FFL','C2-FFL','C3-FFL','C4-FFL','I1-FFL','I2-FFL','I3-FFL','I4-FFL']
 const counts=subtypes.map(k=>data.global_summary.subtype_counts[k]??0)
 const maxC=Math.max(...counts,1)
 const allMotifs=useMemo(()=>{
  if(liveSub)return liveSub.ffls||[]
  return [...(data.featured_ffls.crp_arac||[]),...(data.featured_ffls.fnr_arca||[])]
 },[data,liveSub])
 const filtered=useMemo(()=>{
  const q=query.trim().toLowerCase()
  if(!q)return allMotifs
  return allMotifs.filter(m=>(m.x+' '+m.y+' '+m.z+' '+m.subtype).toLowerCase().includes(q))
 },[allMotifs,query])

 const shownGraphMotifs=(liveSub?(liveSub.ffls||[]):(data.featured_ffls.crp_arac||[])).slice(0,8)
 const hubX=shownGraphMotifs[0]?.x??(liveSub?.seeds?.[0]??'CRP')
 const hubY=shownGraphMotifs[0]?.y??(liveSub?.seeds?.[1]??'AraC')

 return <div className="extWorkspace">
  <div className="extHeader">
   <button type="button" className="edaBtn" onClick={onBack}><ArrowLeft/><span>{l('backToCircuit')}</span></button>
   <div className="extTitles">
    <h2><Network/>{l('rdbTitle')}</h2>
    <small dir="ltr">{data.meta.source_version} · {data.meta.total_edges_in_db} edges · {data.global_summary.ffl_total} FFLs (C-FFL {data.global_summary.class_counts['C-FFL']} / I-FFL {data.global_summary.class_counts['I-FFL']})</small>
   </div>
   <FflMotifKeyArt/>
  </div>

  {!offline&&<div className="extControlBar" dir="ltr">
   <label className="extField seedField"><span>Seed TF / Gene</span>
    <input type="text" data-regulon-seed value={seedInput} onChange={e=>setSeedInput(e.target.value)}
      onKeyDown={e=>{if(e.key==='Enter')fetchSubnetwork()}} placeholder="CRP,AraC / Fur / Fis / MarA"/>
   </label>
   <select value={hops} onChange={e=>setHops(Number(e.target.value))}>
    <option value={1}>1-Hop</option><option value={2}>2-Hop</option>
   </select>
   <button type="button" className="edaBtn edaPrimary" data-run-regulon disabled={busy} onClick={()=>fetchSubnetwork()}>
    <Search/><span>{busy?l('running'):l('liveRegulonRun')}</span>
   </button>
   <div className="seedChips">
    {['CRP,AraC','FNR,ArcA','Fur','Fis','MarA','LexA'].map(s=><button key={s} type="button"
      onClick={()=>{setSeedInput(s);fetchSubnetwork(s,hops)}}>{s}</button>)}
   </div>
   {regErr&&<span className="warnText">{regErr}</span>}
  </div>}

  <div className="extGrid rdbGrid">
   <section className="edaPanel">
    <div className="panelHead"><h3>{l('rdbSubtypes')}</h3><code dir="ltr">N = {data.global_summary.ffl_total}</code></div>
    <svg viewBox="0 0 420 210" dir="ltr" role="img" aria-label="FFL subtypes">
     {subtypes.map((st,i)=>{
      const h=148*counts[i]/maxC
      const bx=22+i*48
      const fill=st.startsWith('C')?'#0d9488':'#3b82f6'
      return <g key={st}>
       <rect x={bx} y={176-h} width="32" height={h} fill={fill} rx="2"/>
       <text x={bx+16} y={171-h} textAnchor="middle" fontSize="9.5" fill="#334155">{counts[i]}</text>
       <text x={bx+16} y="193" textAnchor="middle" fontSize="9" fill="#475569">{st.replace('-FFL','')}</text>
      </g>
     })}
     <line x1="14" y1="176" x2="406" y2="176" stroke="#94a3b8"/>
    </svg>
   </section>
   <section className="edaPanel">
    <div className="panelHead">
     <h3>{liveSub?`Live Subnetwork: ${liveSub.seeds.join(', ')}`:l('rdbCluster')}</h3>
     <code dir="ltr">{liveSub?`${liveSub.node_count} nodes · ${liveSub.total_edges} edges · ${liveSub.ffl_total} FFLs`:'C1-FFL / I3-FFL'}</code>
    </div>
    {shownGraphMotifs.length?<svg viewBox="0 0 420 210" dir="ltr" role="img" aria-label="FFL topology">
     {shownGraphMotifs.map((m,i)=>{
      const ty=22+i*24
      const rep=m.signs.yz==='-'
      return <g key={m.z+'-'+i}>
       <path d={`M74 52 Q210 ${14+i*12} 328 ${ty}`} fill="none" stroke={m.signs.xz==='-'?'#e11d48':'#0d9488'} strokeWidth="1.2" opacity="0.65"/>
       <line x1="206" y1="106" x2="328" y2={ty} stroke={rep?'#e11d48':'#0d9488'} strokeWidth="1.3" strokeDasharray={rep?'4 3':''}/>
       <rect x="330" y={ty-9} width="68" height="18" rx="3" fill="#f8fafc" stroke="#cbd5e1"/>
       <text x="364" y={ty+3.5} textAnchor="middle" fontSize="10" fill="#1e293b">{m.z}</text>
      </g>
     })}
     <line x1="74" y1="58" x2="156" y2="100" stroke="#0d9488" strokeWidth="1.8"/>
     <rect x="14" y="38" width="60" height="24" rx="4" fill="#eff6ff" stroke="#3b82f6"/>
     <text x="44" y="54" textAnchor="middle" fontSize="11" fontWeight="700" fill="#2563eb">{hubX}</text>
     <rect x="148" y="94" width="60" height="24" rx="4" fill="#ecfdf9" stroke="#0d9488"/>
     <text x="178" y="110" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0d9488">{hubY}</text>
    </svg>:<p className="mutedNote">No 3-node FFLs found in this subnetwork ({liveSub?.total_edges??0} edges extracted).</p>}
    {liveSub&&(liveSub.autoregulation.length>0||liveSub.two_node_cycles.length>0)&&<div className="feedbackStrip" dir="ltr">
     <span>{l('feedbackLoops')}:</span>
     {liveSub.autoregulation.slice(0,5).map((a,i)=><code key={'a'+i}>{a.nodes?.[0]??a.node} ({a.effects?.[0]??a.effect})</code>)}
     {liveSub.two_node_cycles.slice(0,3).map((c,i)=><code key={'c'+i}>{c.nodes[0]}⇄{c.nodes[1]} ({c.feedback_type})</code>)}
    </div>}
   </section>
   <section className="edaPanel rdbTablePanel">
    <div className="panelHead">
     <h3><CheckCircle2/>{liveSub?`FFL Motifs (${liveSub.seeds.join(', ')})`:l('rdbCluster')} ({filtered.length})</h3>
     <label className="inlineSearch"><Search/><input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder={l('rdbSearch')}/></label>
    </div>
    <div className="tableScroll">
     <table className="edaTable" dir="ltr">
      <thead><tr><th>Subtype</th><th>X (TF)</th><th>Y (TF)</th><th>Z (Gene)</th><th>Signs (XY / YZ / XZ)</th><th>Evidence</th></tr></thead>
      <tbody>{filtered.map((m,idx)=><tr key={idx}>
       <td><span className={'edaBadge '+(m.motif_class==='C-FFL'?'PASS':'INFO')}>{m.subtype}</span></td>
       <td><b>{m.x}</b></td><td><b>{m.y}</b></td><td>{m.z}</td>
       <td>{m.signs.xy} / {m.signs.yz} / {m.signs.xz}</td>
       <td>{m.evidence.xy} · {m.evidence.yz} · {m.evidence.xz}</td>
      </tr>)}</tbody>
     </table>
    </div>
   </section>
  </div>
 </div>
}
