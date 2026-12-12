import {tr} from './language.js'
import React from 'react'
import {rule} from './examples'
import {Activity,Pause,Play,Repeat,RotateCcw} from 'lucide-react'
export default function Chart({data,frame,jump,wave}){
 const x=i=>39+i*3.68, y=v=>189-168*v
 const line=arr=>arr.map((v,i)=>(i?'L':'M')+x(i)+' '+y(v)).join(' ')
 const cur=data[1][frame]
 function point(e){
   const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(e.currentTarget.getScreenCTM().inverse())
   jump(Math.round(Math.min(100,Math.max(0,(p.x-39)/3.68))))
 }
 return <section className="card chart">
 <div className="head"><h2><Activity/>{tr("输出响应")}</h2><div className="spacer"/><span className="legend">{tr("参考")}</span><span className="legend solid">{tr("演示")}</span></div>
 <svg className="plot" viewBox="0 0 440 225" aria-label={tr("输出随演示帧变化，点击移动游标")} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);point(e)}} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))point(e)}}>
 <defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#0da894" stopOpacity=".18"/><stop offset="1" stopColor="#0da894" stopOpacity=".01"/></linearGradient></defs>
 {!wave&&<rect x="39" y={y(rule.high)} width="368" height={y(rule.low)-y(rule.high)} fill="#f7f9fc"/>}
 {[0,.25,.5,.75,1].map(v=><g key={v}>
 <path d={`M39 ${y(v)}H407 M${x(v*100)} 21V189`} stroke="#dde5ed" strokeDasharray="3 4"/>
 <text x="30" y={y(v)+4} textAnchor="end">{v.toFixed(2)}</text>
 <text x={x(v*100)} y="208" textAnchor="middle">{v*100}</text></g>)}
 {!wave&&[rule.high,rule.low].map(v=><g key={v}><path d={'M39 '+y(v)+'H407'} stroke="#ce933e" strokeDasharray="5 4" opacity=".65"/><text x="412" y={y(v)+4} style={{fill:'#a16c25'}}>{v}</text></g>)}
 <path d={line(data[1])+' L407 189 H39 Z'} fill="url(#fade)"/>
 <path d={line(data[1])} stroke="#009883" fill="none" strokeWidth="3" strokeLinejoin="round"/>
 <path d={line(data[0])} stroke="#4983e5" fill="none" strokeWidth="2.2" strokeDasharray="6 5"/>
 <path d={`M${x(frame)} 19V189`} stroke="#527b82" strokeDasharray="3 3"/>
 <circle cx={x(frame)} cy={y(cur)} r="5" fill="#008573" stroke="white" strokeWidth="2"/>
 <g transform={`translate(${x(frame)+(frame>83?-58:10)} ${y(cur)+(cur>.79?10:-32)})`}>
 <rect fill="#076f66" width="47" height="23" rx="6"/><text x="23.5" y="16" textAnchor="middle" style={{fill:'white',fontSize:13,fontWeight:600}}>{cur.toFixed(2)}</text></g>
 </svg>
 </section>
}
export function Timeline({frame,jump,running,toggle,speed,rate,loop,repeat}){
 return <div className="timeline"><button title={running?tr("暂停"):tr("播放")} className="play" onClick={toggle}>{running?<Pause/>:<Play/>}</button>
 <input aria-label={tr("播放帧")} type="range" value={frame} max="100" onChange={e=>jump(+e.target.value)} style={{'--position':frame+'%'}}/>
 <span>{tr("帧 ")}<bdi dir="ltr"><b>{frame}</b> / 100</bdi></span>
 <button className="speed" onClick={()=>rate(speed===2?0.5:speed*2)}>{speed}×</button>
 <button className="ico" title={tr("循环播放")} aria-pressed={loop} onClick={()=>repeat(!loop)}><Repeat/></button>
 <button title={tr("回到起点")} className="ico" onClick={()=>jump(0)}><RotateCcw/></button></div>
}
