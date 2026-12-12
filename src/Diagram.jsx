import {Gate} from './Gate.jsx'
export {Gate}
import {tr} from './language.js'
import React,{useState} from 'react'
import {Minus,Plus,Scan,Workflow,Maximize2,Minimize2} from 'lucide-react'
import {bits} from './examples'

function Tile({node,pos,flip,score,move}){
 const {id,kind,type,bit}=node
 const input=kind==='in',out=kind==='out',value=out?score:bit
 const label=input?'IN_'+id:out?'Output':id
 const action=()=>flip(id==='A'?2:1)
 return <g transform={'translate('+(pos[0]-55)+' '+(pos[1]-53)+')'} className={'tile '+(input?'flip':'')}
   onPointerDown={e=>move(e,id,input?action:null)} role={input?'button':undefined} tabIndex={input?0:undefined}
   aria-label={input?tr("切换输入 ")+id:undefined}
   onKeyDown={e=>{if(input&&['Enter',' '].includes(e.key)){e.preventDefault();action()}}}>
 <rect width="110" height="106" rx="7" fill="white" stroke="#afbfcd" filter="url(#lift)"/>
 <text x="10" y="21" fontSize="13" fontWeight="650" fill="#102337">{label}</text>
 <text x="10" y="38" fontSize="11" fill="#536577">{input?'Bit '+bit:out?'Y':type}</text>
 {input?<path d="M12 75H46 M22 75V57H39L34 52M39 57L34 62" fill="none" stroke="#445466" strokeWidth="2.4"/>:
 out?<><circle cx="90" cy="18" r="9" fill="#0dc798" opacity={score*.28}/><circle cx="90" cy="18" r="6" fill="#0d997c" opacity={.18+.82*score}/>
 <text x="10" y="74" fontFamily="Consolas,monospace" fontSize="24" fill="#0b665e" fontWeight="600">{score.toFixed(2)}</text></>:
 <g transform="translate(32,38)" color="#354d64"><Gate size={47} type={type}/></g>}
 {value!=null&&<><rect x="10" y="90" width="90" height="5" rx="2.5" fill="#e2e8ef"/>
 <rect x="10" y="90" width={90*value} height="5" rx="2.5" fill="#0f766e"/></>}
 </g>
}
export default function Diagram({ex,index,select,score,expanded,expand}){
 const [zoom,Z]=useState(100), [pan,P]=useState([0,0])
 const [a,b]=bits(index),double=ex.id==='or',gate=double?1-Number(a||b):Number(ex.truth?.[index])
 const initial={A:[78,79],B:[78,241],G1:[double?231:310,160],G2:[387,160],Y:[542,160]}
 const [pos,M]=useState(initial), past=React.useRef([]),future=React.useRef([])
 const nodes=ex.truth?[{id:'A',kind:'in',bit:a},{id:'B',kind:'in',bit:b},
   {id:'G1',type:double?'NOR':ex.type,bit:gate},...(double?[{id:'G2',type:'NOT',bit:1-gate}]:[])]:
   [{id:'G1',type:'WAVE'}]
 nodes.push({id:'Y',kind:'out'})
 const edges=ex.truth?[['A','G1',-16,a],['B','G1',16,b],...(double?[['G1','G2',0,gate],['G2','Y',0,1-gate]]:[['G1','Y',0,gate]])]:[['G1','Y',0,1]]
 const reset=()=>{Z(100);P([0,0]);remember();M(initial)}
 function remember(){past.current=[...past.current.slice(-49),pos];future.current=[]}
 React.useEffect(()=>{
   function keyboard(e){
     if(!(e.ctrlKey||e.metaKey)||e.target.closest('input,textarea,select,dialog')||document.querySelector('dialog[open]'))return
     const key=e.key.toLowerCase()
     if(!['z','y'].includes(key))return
     const [from,to]=(key==='y'||e.shiftKey)?[future,past]:[past,future]
     if(from.current.length){e.preventDefault();to.current.push(pos);M(from.current.pop())}
   }
   document.addEventListener('keydown',keyboard)
   return ()=>document.removeEventListener('keydown',keyboard)
 },[pos])
 function move(e,id,click){
   if(e.button!==0)return
   e.stopPropagation()
   const el=e.currentTarget,svg=el.ownerSVGElement||el,ratio=1/svg.getScreenCTM().a
   const x=e.clientX,y=e.clientY
   let moved=false
   el.setPointerCapture(e.pointerId)
   el.onpointermove=m=>{
     const dx=m.clientX-x,dy=m.clientY-y
     if(!moved&&Math.hypot(dx,dy)<4)return
     if(!moved&&id)remember()
     moved=true
     if(!id)return P([pan[0]+dx*ratio,pan[1]+dy*ratio])
     const limit=(v,hi)=>Math.max(57,Math.min(hi,v))
     M({...pos,[id]:[limit(pos[id][0]+dx*ratio*100/zoom,563),limit(pos[id][1]+dy*ratio*100/zoom,263)]})
   }
   el.onpointerup=()=>{if(!moved)click?.()}
   el.onlostpointercapture=()=>{el.onpointermove=null;el.onpointerup=null}
 }
 return <section className={'card diagram '+(expanded?'expanded':'')}>
 <div className="head"><h2><Workflow/>{tr("逻辑画布")}</h2><div className="spacer"/>
 <code>{ex.expr}</code><button className="ico" title={expanded?tr("收起画布"):tr("放大画布")} onClick={expand}>{expanded?<Minimize2/>:<Maximize2/>}</button></div>
 <div className="dots">
 <div className="inputPill">{ex.truth?<>{tr("当前输入")} <b dir="ltr">{a}{b}</b><i/>{tr("预期 Y")} <b>{ex.truth[index]}</b></>:tr("周期演示")}<i/><code>{ex.expr}</code></div>
 <svg className="drawing" viewBox="0 0 620 320" onPointerDown={e=>move(e)}>
 <defs><filter id="lift" x="-25%" y="-25%" width="150%" height="160%"><feDropShadow dx="0" dy="2" stdDeviation="2" floodColor="#305173" floodOpacity=".12"/></filter></defs>
 <g transform={'translate('+(310+pan[0])+' '+(160+pan[1])+') scale('+zoom/100+') translate(-310 -160)'}>
 {edges.map(([src,dst,dy,on])=>{
   const x=pos[src][0]+55,y=pos[src][1],tx=pos[dst][0]-60,ty=pos[dst][1]+dy
   const step=Math.max(20,(tx-x)*.65)
   return <g key={src} stroke={on?'#0a8b79':'#8c9fb5'} fill="none" strokeWidth="2.4" strokeLinejoin="round">
   <path d={'M'+x+' '+y+'C'+(x+step)+' '+y+' '+(tx-step)+' '+ty+' '+tx+' '+ty} strokeDasharray={on?'':'5 4'}/>
   <path d={'M'+tx+' '+ty+(on?'m-6 -6l6 6 -6 6':'m0 -7v14')}/></g>
 })}
 {nodes.map(node=><Tile key={node.id} {...{node,score,move}} pos={pos[node.id]} flip={mask=>select(index^mask)}/>)}
 </g>
 </svg>
 <div className="canvasTools"><div className="keys">{ex.truth?<><i/>{tr("逻辑 1")}<i/>{tr("逻辑 0")}</>:<>{tr("周期演示")}</>}</div>
 <div className="zoom"><button title={tr("缩小")} disabled={zoom<=60} onClick={()=>Z(zoom-10)}><Minus/></button><button title={tr("还原比例")} onClick={()=>{Z(100);P([0,0])}}>{zoom}%</button><button title={tr("放大")} disabled={zoom>=160} onClick={()=>Z(zoom+10)}><Plus/></button><button title={tr("居中适配")} onClick={reset}><Scan/></button></div></div>
 </div></section>
}
