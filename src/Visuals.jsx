import {tr} from './language.js'
import React,{useState,useRef} from 'react'
import {Grid3x3,ChartNoAxesColumn,Download,Palette} from 'lucide-react'
import {sample,pct} from './stats'
import {rule} from './examples'
import {report,csv,download,svgFile,png} from './exports'
import './visuals.css'

const stops=Array.from({length:11},(_,i)=>i*5)
const normal=['#dcf5ee','#9eddd0','#55baad','#127e78','#155662']
const alternate=['#fff19b','#c9bd80','#848479','#43536b','#032b50']
function Heat({grid,index,config,choose,colors}){
 return <svg dir="ltr" viewBox="0 0 600 226" aria-label={tr("各输入的失败率（%）")} className="heat" fontFamily="Arial, sans-serif">
 {grid.map((line,i)=><g key={i} transform={'translate(0,'+(10+i*44)+')'}>
 <text x="14" y="24" fontSize="15" fill="#405970">{i.toString(2).padStart(2,'0')}</text>
 {line.map(({radius,rate},j)=>{
  const c=Math.min(Math.floor(rate*5),4)
  const active=i===index&&config.radius===radius
  return <g key={j} transform={'translate('+(45+j*49)+',0)'} tabIndex={0} role="button"
    aria-label={[i.toString(2).padStart(2,'0'),'±'+radius/100,pct(rate)].join(' ')} aria-pressed={active}
    onClick={()=>choose(i,radius)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(i,radius)}}}>
   <title>{'±'+(radius/100).toFixed(2)+' · '+pct(rate)}</title>
   <rect x="1.5" y="1.5" width="44" height="38" rx="5" fill={colors[c]} stroke={active?'#e27a32':'none'} strokeWidth="3"/>
   <text x="23" y="25" fontSize="14" fontWeight={active?'bold':'normal'} textAnchor="middle" fill={c>2?'#fff':'#133544'}>{+(100*rate).toFixed(1)}</text>
  </g>
 })}
 </g>)}
 {stops.map((r,j)=><text key={r} x={68+j*49} y="211" fontSize="13" textAnchor="middle" fill="#52677c">{(r/100).toFixed(2)}</text>)}
 </svg>
}

function Distribution({row}){
 const bins=Array(20).fill(0)
 for(const v of row.samples)bins[Math.min(19,Math.floor(v*20))]++
 const top=Math.max(...bins,1)
 return <svg dir="ltr" className="hist" viewBox="0 0 480 226" aria-label={tr("末帧读数分布")} fontFamily="Arial,sans-serif">
 {[0,.5,1].map(v=><g key={v}>
 <text x="33" y={191-160*Math.round(v*top)/top} fill="#516880" fontSize="13" textAnchor="end">{Math.round(v*top)}</text>
 <path d={'M40 '+(186-160*Math.round(v*top)/top)+'H460'} stroke="#dce7ed" strokeDasharray="3 4"/></g>)}
 {bins.map((n,i)=>{
 const h=160*n/top
 return <g key={i}><title>{(i/20).toFixed(2)+' – '+((i+1)/20).toFixed(2)+' · '+n}</title>
 <rect x={41+i*21} y={186-h} width="19" height={h} rx="2" fill="#219789"/>
 {n>0&&<text x={50.5+i*21} y={181-h} fontSize="11" fill="#315a60" textAnchor="middle">{n}</text>}</g>})}
 {[rule.low,rule.high].map(v=><path key={v} d={'M'+(40+420*v)+' 14V186'} stroke="#bd6227" strokeWidth="1.6" strokeDasharray="4 3"/>)}
 {[0,rule.low,0.5,rule.high,1].map(v=><text key={v} x={40+420*v} y="210" fontSize="14" textAnchor="middle" fill="#516880">{v.toFixed(2)}</text>)}
 </svg>
}
export default function Visuals({scene,set,select,results}){
 const {ex,index,noise,config}=scene
 const [contrast,C]=useState(false),[error,E]=useState(false),[kind,T]=useState('csv')
 const area=useRef()
 const grid=results.map(row=>stops.map(radius=>({radius,rate:sample(ex,row.i,noise,{...config,radius}).rate})))
 async function save(){
  E(false)
  try{
   const data=report(scene,results,grid), [ext,target]=kind.split('-')
   const name=['CytoEDA',ex.code,data.selected,data.mode,config.seed,config.n,config.radius,target??'data'].join('_')+'.'+ext
   if(ext==='csv')return download(name,new Blob(['\ufeff',csv(data)],{type:'text/csv;charset=utf-8'}))
   if(ext==='json')return download(name,new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
   const svg=svgFile(area.current.querySelector('svg.'+target),data)
   download(name,ext==='svg'?svg:await png(svg))
  }catch{E(true)}
 }
 return <div ref={area}>
 <div className="visuals">
   <section className="card"><div className="head"><h2><Grid3x3/>{tr("失败率热图")}</h2><div className="spacer"/><button className="palette" aria-pressed={contrast} onClick={()=>C(!contrast)}><Palette/>{contrast?tr("默认配色"):tr("高对比度")}</button></div>
   <div className="graph"><Heat {...{grid,index,config}} colors={contrast?alternate:normal} choose={(i,radius)=>{select(i);set({...config,radius})}}/></div>
   <small>{tr("横轴为误差半宽，数值为失败率（%）。点击格点查看该组样本。")}</small></section>
   <section className="card"><div className="head"><h2><ChartNoAxesColumn/>{tr("读数分布")}</h2><div className="spacer"/><code>{results[index].input} · N={config.n}</code></div>
   <div className="graph"><Distribution row={results[index]}/></div>
   <small>{tr("横轴为读数，纵轴为次数。虚线为判定阈值。")}</small></section>
 </div>
 <div className="export"><select value={kind} aria-label={tr("导出格式")} onChange={e=>T(e.target.value)}>
 <option value="csv">{tr("CSV · 全部样本")}</option><option value="json">{tr("JSON · 场景与结果")}</option>
 {['svg','png'].flatMap(ext=>['hist','heat'].map(t=><option key={ext+t} value={ext+'-'+t}>{ext==='svg'?'SVG':'PNG ×3'} · {t==='hist'?tr("读数分布"):tr("失败率热图")}</option>))}
 </select><button className="primary" onClick={save}><Download/>{tr("导出")}</button>{error&&<span role="alert">{tr("导出失败")}</span>}</div>
 </div>
}
