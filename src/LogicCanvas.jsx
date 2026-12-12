import React,{useState,useRef} from 'react'
import {Minus,Plus,Scan,Trash2} from 'lucide-react'
import {Gate} from './Gate'
import {tr} from './language'
import {label as l} from './snapshotLabels'

function frame(nodes){
  const xs=nodes.map(n=>n.x), ys=nodes.map(n=>n.y)
  const w=Math.max(470,Math.max(...xs)-Math.min(...xs)+168)
  const h=Math.max(280,Math.max(...ys)-Math.min(...ys)+136)
  return {w,h,x:(Math.min(...xs)+Math.max(...xs))/2,y:(Math.min(...ys)+Math.max(...ys))/2}
}
const pinY=(node,i)=>node.pins.length===1?0:i?17:-17
function enter(event,action){
  if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();action()}
}

export default function LogicCanvas({
  graph,row,selected,select,source,setSource,move,wire,flip,unused,
  outputBadge,assignment,levels,overrides,onAddGate,onRemoveGate,onInspectGate
}){
  const svg=useRef()
  const lastTap=useRef({id:null,at:0})
  const [zoom,scale]=useState(100)
  const [pan,shift]=useState([0,0])
  const [ghost,preview]=useState(null)
  const [view,update]=useState(null)
  const [dragWire,setDragWire]=useState(null) // {fromId, x1, y1, x2, y2, snap:{id,i,x,y}|null}
  const box=view??frame(graph.nodes)
  const {w,h,x,y}=box
  const width=w*100/zoom,height=h*100/zoom
  const list=graph.nodes.map(node=>node.id===ghost?.id?ghost:node)
  const lookup=new Map(list.map(node=>[node.id,node]))
  const selectedNode=lookup.get(selected)
  const canDelete=Boolean(selectedNode&&['NOR','NOT'].includes(selectedNode.type))

  function toSvgPoint(e){
    const pt=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.current.getScreenCTM().inverse())
    return {x:pt.x,y:pt.y}
  }

  function findSnapPin(px,py,fromId){
    let best=null,bestDist=24
    for(const nd of list){
      if(nd.id===fromId||!nd.pins.length)continue
      for(let i=0;i<nd.pins.length;i++){
        const tx=nd.x-63,ty=nd.y+pinY(nd,i)
        const d=Math.hypot(px-tx,py-ty)
        if(d<bestDist){bestDist=d;best={id:nd.id,i,x:tx,y:ty}}
      }
    }
    return best
  }

  function start(e,node){
    if(e.button!==0||e.target.closest('.socket,.wireHit'))return
    e.stopPropagation()
    if(node)select(node.id)
    else{select(null);setSource(null)}
    const element=svg.current
    const last=[e.clientX,e.clientY]
    const ratio=1/element.getScreenCTM().a
    let moved=null
    element.setPointerCapture(e.pointerId)
    element.onpointermove=event=>{
      const dx=event.clientX-last[0],dy=event.clientY-last[1]
      if(!moved&&Math.hypot(dx,dy)<4)return
      if(!node){shift([pan[0]-dx*ratio,pan[1]-dy*ratio]);return}
      const clip=v=>Math.min(10000,Math.max(-10000,Math.round(v)))
      moved={...node,x:clip(node.x+dx*ratio),y:clip(node.y+dy*ratio)}
      preview(moved)
    }
    element.onpointerup=()=>{
      if(moved){update(box);move(moved)}
      else if(node){
        const now=performance.now()
        if(lastTap.current.id===node.id&&now-lastTap.current.at<380){
          lastTap.current={id:null,at:0}
          if(node.type==='IN'){const idx='ABC'.indexOf(node.id);if(idx>=0)flip(idx)}
          else if((node.type==='NOR'||node.type==='NOT')&&onInspectGate)onInspectGate(node.id)
        }else{
          lastTap.current={id:node.id,at:now}
        }
      }
    }
    element.onlostpointercapture=()=>{
      preview(null)
      element.onpointermove=element.onpointerup=element.onlostpointercapture=null
    }
  }

  function startWireDrag(e,node){
    if(e.button!==0)return
    e.stopPropagation()
    const element=svg.current
    const origin=[e.clientX,e.clientY]
    const x1=node.x+63,y1=node.y
    let dragging=false
    let lastSnap=null
    element.setPointerCapture(e.pointerId)
    element.onpointermove=event=>{
      if(!dragging&&Math.hypot(event.clientX-origin[0],event.clientY-origin[1])<5)return
      dragging=true
      const pt=toSvgPoint(event)
      lastSnap=findSnapPin(pt.x,pt.y,node.id)
      setDragWire({fromId:node.id,x1,y1,x2:lastSnap?lastSnap.x:pt.x,y2:lastSnap?lastSnap.y:pt.y,snap:lastSnap})
    }
    element.onpointerup=()=>{
      if(dragging){
        if(lastSnap)wire(lastSnap.id,lastSnap.i,node.id)
        setSource(null)
      }else{
        setSource(source===node.id?null:node.id)
      }
      setDragWire(null)
    }
    element.onlostpointercapture=()=>{
      setDragWire(null)
      element.onpointermove=element.onpointerup=element.onlostpointercapture=null
    }
  }

  function port(node,i){
    const output=i===-1
    const active=(output&&source===node.id)||(output&&dragWire?.fromId===node.id)
    const snapped=!output&&dragWire?.snap?.id===node.id&&dragWire?.snap?.i===i
    const lbl=node.id+' · '+(output?tr("输出端"):tr("输入端")+' '+(i+1))
    const action=()=>output?setSource(active?null:node.id):wire(node.id,i)
    return <g key={i} transform={`translate(${output?63:-63} ${output?0:pinY(node,i)})`}
      className={'socket '+(active?'lit':snapped?'snapped':(source||dragWire)&&!output?'ready':'')} role="button" tabIndex="0" aria-label={lbl}
      onKeyDown={e=>enter(e,action)}
      onPointerDown={output?e=>startWireDrag(e,node):undefined}
      onClick={output?e=>e.stopPropagation():e=>{e.stopPropagation();action()}}>
      <title>{lbl}</title><circle r="14" fill="transparent"/><circle className="contact" r={snapped?'5.2':'4'}/>
    </g>
  }

  return <div className="cadStage">
    <svg className="net" dir="ltr" ref={svg} viewBox={[x+pan[0]-width/2,y+pan[1]-height/2,width,height].join(' ')}
      aria-label={tr("逻辑画布")} onPointerDown={e=>start(e,null)}>
      {list.map(dest=>dest.pins.map((id,i)=>{
        if(id==null)return null
        const src=lookup.get(id),value=row.values[id]
        const x1=src.x+63,y1=src.y,x2=dest.x-63,y2=dest.y+pinY(dest,i)
        const horizontal=(x2-x1)/2,dy=y2-y1,r=Math.min(Math.abs(dy)/2,8,Math.max(0,horizontal-4))
        const sign=Math.sign(dy),mid=(x1+x2)/2
        const cable=horizontal<0?['M',x1,y1,'C',x1+64,y1,x2-64,y2,x2,y2]:
          ['M',x1,y1,'H',mid-r,'Q',mid,y1,mid,y1+sign*r,'V',y2-sign*r,'Q',mid,y2,mid+r,y2,'H',x2]
        const output=dest.type==='OUT'
        const color=value==null?'#b45309':output?'#0a7b6e':'#c82349'
        const activeWire=value===1
        const dStr=cable.join(' ')
        return <g key={dest.id+i} className="wireGroup" fill="none" stroke={color} strokeLinejoin="round" strokeLinecap="round">
          <path className="wireHit" d={dStr} stroke="transparent" strokeWidth="13" style={{cursor:'pointer'}}
            onClick={e=>{e.stopPropagation();wire(dest.id,i,'')}}>
            <title>{`${id} → ${dest.id} (${l('clickDisconnect')})`}</title>
          </path>
          <path className="wireStroke" d={dStr} strokeWidth={activeWire?'2.6':'1.9'} opacity={activeWire?1:0.72} strokeDasharray={output?'6 4':''} pointerEvents="none"/>
          <path d={output?`M${x2-11} ${y2-6.5}l6.5 6.5 -6.5 6.5`:`M${x2-4} ${y2-7.5}v15`} strokeWidth="2.5" pointerEvents="none"/>
        </g>
      }))}

      {dragWire&&<path className="rubberWire"
        d={`M${dragWire.x1} ${dragWire.y1} C${dragWire.x1+60} ${dragWire.y1} ${dragWire.x2-60} ${dragWire.y2} ${dragWire.x2} ${dragWire.y2}`}
        fill="none" stroke={dragWire.snap?'#0d9488':'#3b82f6'} strokeWidth="2.4" strokeDasharray="6 4" pointerEvents="none"/>}

      {list.map(node=>{
        const {id,type,pins}=node,v=row.values[id]
        const active=selected===id
        const partName=(type==='NOR'||type==='NOT')?assignment?.[id]:null
        const hasOverride=Boolean(overrides?.[id]&&Object.keys(overrides[id]).length)
        const yTop=type==='IN'?-54:-60
        const cardH=type==='IN'?108:120
        const headFill=type==='IN'?'#f1f5fb':type==='OUT'?'#ecfdf5':'#f0fdfa'
        const accent=type==='IN'?'#3b82f6':type==='OUT'?'#10b981':'#0d9488'
        const fillRatio=levels&&levels[id]!=null?levels[id]:(v===1?1:0)
        const barW=Math.max(fillRatio>0.01?4:0,Math.round(104*fillRatio))
        return <g key={id} className={'logicNode '+(active?'chosenNode':'')} data-id={id}
          transform={`translate(${node.x} ${node.y})`} onPointerDown={e=>start(e,node)}>
          <g tabIndex="0" role="button" aria-label={id+' '+type} onKeyDown={e=>enter(e,()=>select(id))}>
          <rect className="nodeBase" x="-63" y={yTop} width="126" height={cardH} rx="4"/>
          <rect x="-62" y={yTop+1} width="124" height="28" rx="3" fill={headFill}/>
          <rect x="-62.4" y={yTop+0.6} width="3.5" height={cardH-1.2} rx="1" fill={accent}/>
          <line x1="-63" y1={yTop+29} x2="63" y2={yTop+29} stroke="#cfd8e3" strokeWidth="1"/>
          <text x="-51" y={yTop+19.5} fontSize="14" fontWeight="700" fill="#0e1726">{type==='IN'?'IN_'+id:type==='OUT'?'Output':id}</text>
          <text x="-51" y={yTop+42.5} fontSize="11.6" fill="#475569">{type==='IN'?'INPUT':type==='OUT'?'Y ← '+(pins[0]??'?'):type+' · '+pins.map(p=>p??'?').join(', ')}</text>
          {type==='IN'?<path d="M-49 18H-17 M-38 18V-1H-19L-25 -7 M-19 -1L-25 5" stroke="#1e293b" strokeWidth="2.2" strokeLinecap="round" fill="none"/>:
           type==='OUT'?<>
            <circle cx="44" cy={yTop+14.5} r="6.5" fill={v?'#059669':'#cbd5e1'}/>
            <path d="M-25 2H27" stroke={v?'#059669':'#94a3b8'} strokeWidth="2.2" strokeLinecap="round"/>
            <path d="M-14 -5H7A7 7 0 1 1 7 9H-14Z" fill={v?'#34d399':'#dbe4ee'} stroke={v?'#059669':'#64748b'} strokeWidth="1.9"/>
           </>:<>
            {partName?<>
              <rect x="-14" y={yTop+5.5} width="71" height="18" rx="3" fill="#ffffff" stroke={hasOverride?'#f59e0b':'#5eead4'} strokeWidth={hasOverride?'1.4':'1'}/>
              <text className="partBadge" data-part={partName} x="21.5" y={yTop+18} fontSize="9.8" fontWeight="700" fill={hasOverride?'#b45309':'#0d9488'} textAnchor="middle">{partName}{hasOverride?'*':''}</text>
            </>:<>
              <rect x="17" y={yTop+5.5} width="40" height="18" rx="3" fill="#ffffff" stroke="#b8c4d0" strokeWidth="1"/>
              <text x="37" y={yTop+18} fontSize="9.4" fontWeight="600" fill="#475569" textAnchor="middle">LOGIC</text>
            </>}
            <path d="M-51 12H-6 M-42 12V-2H-29L-33 -6 M-29 -2L-33 2 M-24 12Q-17 -4 -10 12" stroke="#334155" strokeWidth="1.85" fill="none"/>
            <g transform="translate(-5,-11)" color="#1e293b"><Gate size={47} type={type}/></g>
           </>}
          <text x="-51" y="36" fontSize="13.5" fill="#0e1726" fontWeight="700">{type==='OUT'?'Y':id} = {v??'?'}</text>
          {type==='OUT'&&v!=null&&(outputBadge||<text x="52" y="36" fontSize="10.8" fontWeight="700" textAnchor="end" fill={row.match?'#059669':'#d92d4b'}>{row.match?'PASS':'FAIL'}</text>)}
          <rect x="-51" y="45" width="103" height="5" rx="1.5" fill="#e8eef5"/>
          {barW>0&&<rect x="-51" y="45" width={barW} height="5" rx="1.5" fill={fillRatio>=0.2?'#0d9488':'#94a3b8'}/>}
          {unused.includes(id)&&<title>{tr("未接入输出")}</title>}
          </g>
          {pins.map((_,i)=>port(node,i))}
          {type!=='OUT'&&port(node,-1)}
        </g>
      })}
    </svg>
    <div className="cadOverlayFoot">
      <div className="cadFootLeft">
        <div className="cadZoom">
          <button type="button" title={tr("缩小")} disabled={zoom<=40} onClick={()=>scale(zoom-20)}><Minus/></button>
          <button type="button" title={tr("还原比例")} onClick={()=>scale(100)}>{zoom}%</button>
          <button type="button" title={tr("放大")} disabled={zoom>=280} onClick={()=>scale(zoom+20)}><Plus/></button>
          <button type="button" title={tr("居中适配")} onClick={()=>{scale(100);shift([0,0]);update(null)}}><Scan/></button>
        </div>
        {onAddGate&&<div className="cadQuickEdit" dir="ltr">
          <button type="button" data-quick-add="NOT" title="+ NOT" onClick={()=>onAddGate('NOT')}><Plus/><span>NOT</span></button>
          <button type="button" data-quick-add="NOR" title="+ NOR" onClick={()=>onAddGate('NOR')}><Plus/><span>NOR</span></button>
          {onRemoveGate&&<button type="button" className="delQuick" data-quick-del title={tr("删除节点")} disabled={!canDelete} onClick={onRemoveGate}><Trash2/></button>}
        </div>}
      </div>
      <div className="cadBitRow" dir="ltr">
        {[...row.input].map((bit,i)=><button key={i} type="button" aria-pressed={bit==='1'} onClick={()=>flip(i)}>{'ABC'[i]} = {bit}</button>)}
      </div>
    </div>
  </div>
}
