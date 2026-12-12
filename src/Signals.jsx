import React,{useState} from 'react'
import {Activity,Grid3x3} from 'lucide-react'
import {tr} from './language'
export default function Signals({graph,rows,index,focus,selected,view,setView}){
 const matrix=view==='matrix'
 const toggle=active=>setView(active?'matrix':'signals')
 const ids=graph.nodes.map(node=>node.id)
 const keys=matrix?ids:[...'ABC'.slice(0,graph.n),...(/^G/.test(selected)?[selected]:[]),'Y']
 const width=368,start=36,dx=(width-start-4)/rows.length
 const spacing=matrix?23:46
 const height=spacing*keys.length+38
 return <section className="card signals">
  <h2>{matrix?<Grid3x3/>:<Activity/>}{matrix?tr("节点状态"):tr("逻辑信号")}
   <button className="toggleView" onClick={()=>toggle(!matrix)} title={matrix?tr("逻辑信号"):tr("节点状态")}>
    {matrix?<Activity/>:<Grid3x3/>}{matrix?tr("逻辑信号"):tr("节点状态")}</button></h2>
  <div className={matrix?"signalViewport stateMatrix":"signalViewport"}>
   <svg viewBox={'0 0 '+width+' '+height} dir="ltr" aria-label={tr("按输入组合查看逻辑值")}>
    {rows.map((r,i)=><g key={r.input} transform={'translate('+(start+i*dx)+' 0)'}>
      <rect x="0" y="2" width={dx} height={height-5} rx="4" fill={i===index?'#e6f5f3':'#fff'} stroke="#e2e8ed"/>
      <text x={dx/2} y={height-11} textAnchor="middle" fontWeight={i===index?700:400} fill={i===index?'#076c61':'#405b75'}>{r.input}</text>
    </g>)}
    {keys.map((id,k)=>{
      const value=i=>rows[i].values[id]
      const color=id==='Y'?'#0b776c':id===selected?'#2268ce':'#6c9f9b'
      return <g key={id} transform={'translate(0 '+(6+k*spacing)+')'}>
        <text x="29" y={spacing/2+4} fill={color} textAnchor="end" fontWeight="600">{id}</text>
        {!matrix&&[7,spacing-7].map(y=><path key={y} d={'M'+start+' '+y+'H'+(width-4)} stroke="#d7e2e8" strokeWidth=".8"/>)}
        {rows.map((r,i)=>{
          const bit=value(i),x=start+dx*i,y=bit===1?7:spacing-7
          return <g key={i}><title>{r.input+' · '+id+' = '+(bit??'?')}</title>
            {matrix?<><rect x={x+1} y="1" width={dx-2} height={spacing-2} rx="3" fill={bit==null?'#ffedcf':bit?'#0c8074':'#e7edf4'}/>
            <text x={x+dx/2} y="16" textAnchor="middle" fill={bit?'white':'#344d64'}>{bit??'?'}</text></>:
             bit==null?<text x={x+dx/2} y="22" textAnchor="middle" fill="#b95212">?</text>:
             <path d={'M'+x+' '+(i>0&&value(i-1)!=null?(value(i-1)?7:spacing-7):y)+'V'+y+'h'+dx} stroke={color} strokeWidth={id==='Y'?2.8:2} fill="none"/>}
          </g>
        })}
      </g>
    })}
    {rows.map((r,i)=><rect key={i} className="vectorHit" tabIndex="0" role="button" aria-label={r.input}
      aria-pressed={index===i} x={start+dx*i} width={dx} height={height-4} y="2" fill="transparent" rx="4"
      stroke={i===index?'#53b3a5':'transparent'} onClick={()=>focus(i)}
      onKeyDown={e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();focus(i)}}}/>)}
   </svg>
  </div>
  <small>{tr("按输入组合查看逻辑值")}</small>
 </section>
}
export function Reason({graph,result,index,focus}){
 const row=result.rows[index]
 const driver=graph.nodes.find(node=>node.id==='Y').pins[0]
 const path=[],seen=new Set()
 function follow(key){
   if(!key||seen.has(key))return
   seen.add(key)
   const node=graph.nodes.find(node=>node.id===key)
   for(const pin of node.pins)follow(pin)
   if(node.type!=='IN')path.push(node)
 }
 follow(driver)
 const gap=path.find(n=>n.pins.includes(null))
 const fail=result.rows.findIndex(r=>!r.match)
 return <section className="card reasonCard">
  <h2>{tr("判定详情")}<code dir="ltr">{row.input} → {row.actual??'?'}</code>
   {fail>=0&&fail!==index&&<button onClick={()=>focus(fail)}>{tr("定位差异")}</button>}
  </h2>
  <div className="derivation" dir="ltr">
    {path.map(node=><span key={node.id}>{node.id} = {node.type}({node.pins.map(pin=>row.values[pin]??'?').join(', ')}) = {row.values[node.id]??'?'}</span>)}
    <span>Y ← {driver??'?'} = {row.actual??'?'}</span>
  </div>
  <small>{row.actual==null?(gap?.id??'Y')+' · '+tr("输出未接通"):tr("目标")+' '+row.expected+' · '+tr("实际")+' '+row.actual+' · '+(row.match?tr("通过"):tr("未通过"))}</small>
 </section>
}
