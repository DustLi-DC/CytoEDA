import {tr} from './language.js'
import React,{useState} from 'react'
import {ChartColumn,Table2,SlidersHorizontal,Info} from 'lucide-react'
import {evaluate,pct,interval} from './stats'
import './analysis.css'
import Visuals from './Visuals'

export function Controls({config,set}){
 const [seed,S]=useState(String(config.seed))
 React.useEffect(()=>S(String(config.seed)),[config.seed])
 const valid=/^(0|[1-9]\d{0,9})$/.test(seed)&&+seed<=4294967295
 return <div className="settings card">
   <h2><SlidersHorizontal/>{tr("抽样设置")}</h2>
   <label>{tr("重复次数")}<select aria-label={tr("重复次数")} value={config.n} onChange={e=>set({...config,n:+e.target.value})}><option>100</option><option>200</option></select></label>
   <label>{tr("随机种子")}<input type="text" aria-label={tr("随机种子")} maxLength={10} inputMode="numeric" aria-invalid={!valid} value={seed}
      onBlur={()=>S(String(config.seed))} onChange={e=>{
       const s=e.target.value;S(s)
       if(/^(0|[1-9]\d{0,9})$/.test(s)&&+s<=4294967295)set({...config,seed:+s})
      }}/></label>
   <label className="widthControl">{tr("误差半宽")}<input aria-label={tr("误差半宽")} type="range" min="0" max="50" style={{'--position':config.radius*2+'%'}} value={config.radius}
    onChange={e=>set({...config,radius:+e.target.value})}/><b>±{(config.radius/100).toFixed(2)}</b></label>
    {!valid&&<small role="alert">{tr("种子范围 0–4294967295")}</small>}
 </div>
}
export default function Analysis({ex,index,select,noise,config,set,frame}){
 const results=evaluate(ex,noise,config), selected=results[index]
 return <div className="analysis">
 <Controls key={ex.id} config={config} set={set}/>
 <div className="statsPane">
 <section className="card stat-table">
   <div className="head"><h2><Table2/>{tr("逐输入统计")}</h2><div className="spacer"/><small>{tr("末帧读数 · 均匀误差")}</small></div>
   <div className="scrolltable"><table>
   <thead><tr>{[tr("输入"),tr("末帧"),tr("失败 / 有效"),tr("失败率"),tr("95% Wilson 区间"),tr("理论值")].map(k=><th key={k}>{k}</th>)}</tr></thead>
   <tbody>{results.map(r=><tr key={r.input} tabIndex={0} className={index===r.i?'active':''} aria-selected={index===r.i} onClick={()=>select(r.i)}
   onKeyDown={e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();select(r.i)}}}>
   <td data-col={tr("输入")}>{r.input}</td><td data-col={tr("末帧")}>{r.value.toFixed(2)}</td><td data-col={tr("失败 / 有效")}>{r.failed} / {r.valid}</td><td data-col={tr("失败率")}><b>{pct(r.rate)}</b></td>
   <td data-col={tr("95% Wilson 区间")}>{interval(r.ci)}</td><td data-col={tr("理论值")}>{pct(r.theory)}</td></tr>)}</tbody>
   </table></div>
 </section>
 <section className="card breakdown"><div className="head"><h2><ChartColumn/>{tr("结果分解")}</h2><div className="spacer"/><code>{selected.input} → {selected.expected}</code></div>
   <div className="break-body">
   <small>{tr("失败率")}</small><div><strong>{pct(selected.rate)}</strong> <small>{tr("理论值 ")}{pct(selected.theory)}</small></div>
   <div className="split-bar">{['PASS','GRAY','REVERSED','INVALID'].map(k=><i key={k} className={k} style={{width:pct(selected[k]/config.n)}}/>)}</div>
   <div className="countgrid">{[['PASS',tr("通过")],['GRAY',tr("灰区")],['REVERSED',tr("反向")],['INVALID',tr("无效")]].map(([k,label])=><span key={k}><i className={k}/>{label}<b>{selected[k]}</b></span>)}</div>
   <small>{selected.failed?tr("灰区与反向均计为失败，无效项不计入分母。"):tr("本次未观察到失败。区间上限 ")+pct(selected.ci[1])}</small>
   </div>
 </section>
 </div>
 <Visuals scene={{ex,index,noise,config,frame}} {...{set,select,results}}/>
 <div className="method"><Info/>{tr("以手工设定的末帧为中心，加入均匀误差并限制在 0–1。每行单独抽样，同一行各设置复用随机序列。区间仅描述教学抽样误差。")}</div>
 </div>
}
