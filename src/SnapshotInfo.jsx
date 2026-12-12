import React,{useEffect,useState} from 'react'
import {Cpu,Database,WifiOff,X} from 'lucide-react'
import {label} from './snapshotLabels'

function isOffline(){
 return location.protocol==='file:' || navigator.onLine===false
}

export function useOffline(){
 const [offline,setOffline]=useState(isOffline)
 useEffect(()=>{
   const update=()=>setOffline(isOffline())
   window.addEventListener('online',update)
   window.addEventListener('offline',update)
   update()
   return ()=>{
     window.removeEventListener('online',update)
     window.removeEventListener('offline',update)
   }
 },[])
 return offline
}

const STRATEGIES=['baseline_greedy','ideal_sa','resource_aware_sa']
const REPEAT_CHOICES=[50,100,200]

function Parameters({preset,mode,row}){
 if(!preset)return <p className="noSnapshot">{label('noMatch')}</p>
 if(mode==='logic')return <p className="noSnapshot">{label('logic')} · {preset.case_code}</p>
 const record=preset.truth_matrix[mode]?.[row]??preset.truth_matrix[mode]?.[0]
 if(!record)return <p className="noSnapshot">{label('noMatch')}</p>
 const host=mode==='resource_constrained'?preset.meta.host_rc:null
 return <>
   <div className="parameterSource"><bdi>{preset.case_code} / {record.input_key}</bdi>
     <span>{label(mode)}</span></div>
   <dl className="snapshotValues">
    {host&&<>
     <div><dt dir="ltr">L_bg</dt><dd>{host.l_bg}</dd></div>
     <div><dt dir="ltr">c_scale</dt><dd>{host.c_scale}</dd></div>
    </>}
    <div><dt>{label('planned')}</dt><dd>{record.ssa_planned}</dd></div>
    <div><dt>SSA · {label('valid')}</dt><dd>{record.ssa_valid}</dd></div>
   </dl>
 </>
}

export function OfflineAction({onClick}){
 return <button type="button" className="offlineAction" aria-haspopup="dialog"
   aria-label={label('runLive')} title={label('offlineTitle')+' · '+label('runLive')} onClick={onClick}>
   <WifiOff/><span>{label('runLive')}</span>
 </button>
}

export function SnapshotInfo({preset,mode,row,offline,open,params,setParams,strategy,setStrategy,onAllocate,allocating,allocResult,assignment}){
 const update=(key,val)=>setParams(p=>({...p,[key]:val}))
 const assignedEntries=Object.entries(assignment||{})
 return <section className="snapshotInfo">
   <h2><Database/>{offline?label('parameters'):label('liveParams')}</h2>
   {offline?<>
     <small>{label('snapshot')} · {label('readOnly')}</small>
     <Parameters {...{preset,mode,row}}/>
     <OfflineAction onClick={open}/>
   </>:<>
     <div className="liveControls">
       <label className="paramRow">
         <span dir="ltr">L_bg <b className="paramVal">{params.l_bg.toFixed(1)}</b></span>
         <input type="range" data-param="l_bg" min="0" max="4" step="0.2" value={params.l_bg}
           onChange={e=>update('l_bg',Number(e.target.value))}/>
       </label>
       <label className="paramRow">
         <span dir="ltr">c_scale <b className="paramVal">{params.c_scale.toFixed(1)}</b></span>
         <input type="range" data-param="c_scale" min="0" max="10" step="0.5" value={params.c_scale}
           onChange={e=>update('c_scale',Number(e.target.value))}/>
       </label>
       <label className="paramRow">
         <span>{label('omega')} <b className="paramVal" dir="ltr">{params.omega}</b></span>
         <input type="range" data-param="omega" min="10" max="500" step="10" value={params.omega}
           onChange={e=>update('omega',Number(e.target.value))}/>
       </label>
       <div className="paramInline">
         <span>{label('planned')} (N)</span>
         <div className="repeatGroup" role="group" aria-label={label('planned')}>
           {REPEAT_CHOICES.map(n=><button type="button" key={n} data-repeats={n}
             aria-pressed={params.repeats===n} onClick={()=>update('repeats',n)}>{n}</button>)}
         </div>
       </div>
     </div>
     <div className="allocBox">
       <h3><Cpu/>{label('assigned')}</h3>
       <label className="allocSelect">
         <span>{label('allocStrategy')}</span>
         <select data-allocate-strategy aria-label={label('allocStrategy')} value={strategy} onChange={e=>setStrategy(e.target.value)}>
           {STRATEGIES.map(id=><option key={id} value={id}>{label(id)}</option>)}
         </select>
       </label>
       <button type="button" className="allocateParts" disabled={allocating} onClick={onAllocate}>
         <Cpu/><span>{allocating?label('allocating'):label('allocate')}</span>
       </button>
       {allocResult&&<div className="allocSummary" dir="ltr">
         {allocResult.status==='UNASSIGNABLE'?<span className="allocWarn">{label('unassignable')}</span>:<>
           <span>{label('score')}: <b>{allocResult.score!=null?allocResult.score.toFixed(2):'—'}</b></span>
           <span>{label('budget')}: <b>{allocResult.budget_record?.evaluations}/{allocResult.budget_record?.budget}</b></span>
         </>}
       </div>}
       {!!assignedEntries.length&&<div className="allocTags" dir="ltr">
         {assignedEntries.map(([gid,pid])=><span key={gid} className="allocTag" data-gate-part={gid+':'+pid}>{gid}: {pid}</span>)}
       </div>}
     </div>
   </>}
  </section>
}

export function OfflineNotice({preset,mode,row,dialog}){
 return <dialog ref={dialog} className="offlineNotice" aria-labelledby="offlineTitle" aria-describedby="offlineMessage">
   <div className="dialogTitle">
    <h2 id="offlineTitle"><WifiOff/><span>{label('offlineTitle')}</span></h2>
    <button type="button" className="dialogCloseBtn" title={label('dismiss')} aria-label={label('dismiss')} onClick={()=>dialog.current?.close()}><X/></button>
   </div>
   <p id="offlineMessage">{label('offlineInfo')}</p>
   <Parameters {...{preset,mode,row}}/>
  </dialog>
}
