import React,{useEffect,useState} from 'react'
import {Search,Palette,Play,Pause,Repeat,ChevronLeft,ChevronRight,AlertTriangle,ArrowRightToLine,ArrowLeftFromLine} from 'lucide-react'
import {tr} from './language'
import {Gate} from './Gate'

export function NodeLibrary({graph,result,row,select,selected,focus}){
 const [query,search]=useState('')
 const nodes=graph.nodes.filter(n=>(n.id+' '+n.type).toLowerCase().includes(query.toLowerCase().trim()))
 const ordered=[...nodes.filter(n=>n.type==='NOR'||n.type==='NOT'),...nodes.filter(n=>n.type==='IN'),...nodes.filter(n=>n.type==='OUT')]
 return <div className="catalog">
   <label className="nodeSearch"><Search/><input type="search" value={query} onChange={e=>search(e.target.value)} placeholder={tr("搜索节点或门类型")} aria-label={tr("搜索节点或门类型")}/></label>
   <div className="nodeShelf">
    <small>{tr("电路节点")} · {ordered.length}</small>
    {ordered.map(node=>{
      const {id,type,pins}=node
      const values=result.rows.map(r=>r.values[id])
      const dx=48/values.length
      return <button className="part" key={id} aria-pressed={selected===id} onClick={()=>select(id)}>
       <span className="partTop"><strong>{type==='IN'?'IN_'+id:id}</strong>
       {type==='IN'?<ArrowRightToLine/>:type==='OUT'?<ArrowLeftFromLine/>:<Gate type={type} size={28}/>}</span>
       <span dir="ltr">{type}{pins.length?' · '+pins.map(p=>p??'?').join(', '):''}</span>
       <span className="partBottom"><code dir="ltr">{id} = {values[row]??'?'}</code>
       <svg viewBox="0 0 48 20" width="52" height="22" dir="ltr">
         <rect x={row*dx} width={dx} height="20" fill="#def3ef"/>
         {values.map((v,i)=>v!=null&&<path key={i} d={'M'+dx*i+' '+(i&&values[i-1]!=null?(values[i-1]?4:16):(v?4:16))+'V'+(v?4:16)+'h'+dx} stroke="#148279" strokeWidth="1.6" fill="none"/>)}
       </svg></span>
      </button>
    })}
    {!ordered.length&&<p>{tr("未找到节点")}</p>}
   </div>
   <section className="inputBank">
    <h2>{tr("输入状态")}</h2>
    {[...result.rows[row].input].map((bit,i)=><label key={i} dir="ltr">
     <span>IN_{'ABC'[i]} <b>{bit}</b></span>
     <input type="range" min="0" max="1" step="1" value={bit} style={{'--position':bit==='1'?'100%':'0%'}}
       onChange={e=>{if(e.target.value!==bit)focus(row^(1<<(graph.n-i-1)))}}/>
    </label>)}
   </section>
  </div>
}

export function Sequence({rows,row,focus,graph,playing,play}){
 const [speed,rate]=useState(1),[loop,repeat]=useState(true)
 const n=rows.length
 const jump=i=>{play(false);focus(i)}
 useEffect(()=>{play(false)},[graph])
 useEffect(()=>{
   if(!playing)return
   const timeout=setTimeout(()=>{
     if(row===n-1&&!loop)play(false)
     else focus((row+1)%n)
   },1300/speed)
   return ()=>clearTimeout(timeout)
 },[row,playing,n,speed,loop])
 const mismatch=rows.findIndex(r=>!r.match)
 return <div className="sequence" dir="ltr">
   <button className="playSequence" title={playing?tr("暂停"):tr("遍历输入")} onClick={()=>{if(!playing&&row===n-1)focus(0);play(!playing)}}>{playing?<Pause/>:<Play/>}</button>
   <button title={tr("上一行")} onClick={()=>jump((row+n-1)%n)}><ChevronLeft/></button>
   <input aria-label={tr("当前输入")} type="range" min={0} max={n-1} value={row} style={{'--position':100*row/(n-1)+'%'}} onChange={e=>jump(+e.target.value)}/>
   <button title={tr("下一行")} onClick={()=>jump((row+1)%n)}><ChevronRight/></button>
   <span><b>{row+1}</b> / {n}</span>
   <button className="sequenceSpeed" title={tr("播放速度")} onClick={()=>rate(speed===2 ? .5 : speed*2)}>{speed.toFixed(1)}×</button>
   <button title={tr("循环播放")} aria-pressed={loop} onClick={()=>repeat(!loop)}><Repeat/></button>
   <button title={tr("定位差异")} disabled={mismatch===-1} onClick={()=>jump(mismatch)}><AlertTriangle/></button>
 </div>
}

// Left: sensitivity to an individual input flip. Right: each light is a
// node in one truth-table row. Neither visualization invents observations.
export function Diagnostics({rows,graph,row,focus,select}){
 const n=graph.n
 const [contrast,palette]=useState(false)
 const count=graph.nodes.length
 const colors=contrast?['#17497a','#f0c949','#adb5c2']:['#14877e','#ee7568','#b9c4ca']
 const cells=rows.flatMap((r,i)=>Array.from({length:n},(_,j)=>{
   const other=rows[i^(1<<(n-j-1))]
   const state=r.actual==null||other.actual==null?2:r.actual!==other.actual?1:0
   return {i,j,state,label:r.input+' · '+'ABC'[j]+' → '+other.input+' · '+(r.actual??'?')+' → '+(other.actual??'?')}
 }))
 const lamps=rows.flatMap((r,i)=>graph.nodes.map((node,j)=>({i,j,id:node.id,value:r.values[node.id]})))
 const radius=Math.min(5.4,32/Math.sqrt(lamps.length))
 return <div className="diagnostics">
  <section className="card">
   <h2>{tr("输入翻转影响")}<button className="contrastMini" title={tr("高对比度")} aria-pressed={contrast} onClick={()=>palette(!contrast)}><Palette/></button></h2>
   <div className="flipMap" dir="ltr" style={{gridTemplateColumns:'auto repeat('+n+',1fr)'}}>
    <span/>{[...'ABC'.slice(0,n)].map(id=><span key={id}>{id}</span>)}
    {rows.map((r,i)=><React.Fragment key={i}>
      <span>{r.input}</span>
      {cells.filter(c=>c.i===i).map(c=><button key={c.j} aria-pressed={row===i} aria-label={c.label} title={c.label} onClick={()=>focus(i)}
        style={{background:colors[c.state],color:contrast&&c.state===1?'#17304b':'white'}}>{['=','≠','?'][c.state]}</button>)}
    </React.Fragment>)}
   </div>
   <small>{tr("≠ 表示输出改变")}</small>
  </section>
  <section className="card lights">
   <h2>{tr("节点逻辑值")} · {lamps.length}</h2>
   <svg viewBox="0 0 155 126" dir="ltr" aria-label={tr("节点逻辑值")}>
    <defs><radialGradient id="field"><stop stopColor="#153638"/><stop offset="1" stopColor="#061321"/></radialGradient></defs>
    <circle cx="65" cy="63" r="59" fill="url(#field)" stroke="#3c5366" strokeWidth="1.8"/>
    {lamps.map(({i,j,id,value},k)=>{
      const a=(i*count+j)*2.399963
      const d=52*Math.sqrt((k+.5)/lamps.length)
      const label=rows[i].input+' · '+id+' = '+(value??'?')
      const color=value==null?'#ffc462':value?'#54f9af':'#245651'
      return <g key={label} transform={'translate('+(65+d*Math.cos(a))+' '+(63+d*Math.sin(a))+') rotate('+(a*57.3)+')'}
       role="button" tabIndex="0" aria-label={label} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();focus(i);select(id)}}}
       onClick={()=>{focus(i);select(id)}} style={{cursor:'pointer'}}>
        <title>{label}</title>
        <circle r={radius*1.75} fill={color} opacity={value ? .19 : .06}/>
        <rect x={-radius*1.18} y={-radius*.57} width={radius*2.36} height={radius*1.14} rx={radius*.57} fill={color} stroke={i===row?'white':color} strokeWidth={i===row?1.25:.3}/>
      </g>
    })}
    {[1,0].map((bit,i)=><g key={bit} transform={'translate(131 '+(37+i*39)+')'}><rect width="5" height="27" fill={bit?'#54f9af':'#245651'}/><text x="9" y="17" fill="#334758" fontSize="11">{bit}</text></g>)}
   </svg>
   <small>{tr("白边标出当前输入")}</small>
  </section>
 </div>
}
