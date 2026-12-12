import {version as appVersion} from '../package.json'
import {download,png} from './files.js'

// Export the entire graph, including nodes outside a zoomed/panned viewport.
export function logicSVG(canvas,graph,result,row){
  const ns='http://www.w3.org/2000/svg'
  const clone=canvas.cloneNode(true)
  const bounds=canvas.getBBox()
  const width=Math.max(580,Math.ceil(bounds.width)+64)
  const height=Math.ceil(bounds.height)+144
  const startX=Math.floor(bounds.x)-(width-bounds.width)/2
  const startY=Math.floor(bounds.y)-70
  clone.setAttribute('viewBox',[startX,startY,width,height].join(' '))
  clone.setAttribute('width',width)
  clone.setAttribute('height',height)
  clone.setAttribute('font-family','Arial, sans-serif')
  clone.removeAttribute('class')
  clone.querySelectorAll('[tabindex]').forEach(item=>item.removeAttribute('tabindex'))
  clone.querySelectorAll('.nodeBase').forEach(item=>{
    item.setAttribute('stroke','#92a9bb')
    item.setAttribute('fill','white')
  })
  clone.querySelectorAll('.contact').forEach(item=>{
    item.setAttribute('stroke','#69879e')
    item.setAttribute('fill','white')
    item.setAttribute('stroke-width','2')
  })
  const bg=document.createElementNS(ns,'rect')
  for(const [key,value] of Object.entries({x:startX,y:startY,width,height,fill:'white'}))bg.setAttribute(key,value)
  clone.prepend(bg)
  const text=(y,value,size)=>{
    const el=document.createElementNS(ns,'text')
    el.setAttribute('x',startX+22);el.setAttribute('y',y)
    el.setAttribute('fill','#1e4055');el.setAttribute('font-size',size)
    el.textContent=value;clone.append(el)
  }
  const current=result.rows[row]
  const actual=result.rows.map(r=>r.actual??'?').join('')
  text(startY+32,'CytoEDA v'+appVersion+'   /   Boolean logic     '+current.input+' → '+(current.actual??'?'),17)
  text(startY+height-43,'Target '+graph.target+'     Output '+actual+'     Matched '+result.rows.filter(r=>r.match).length+'/'+graph.target.length,14)
  text(startY+height-21,'Gates '+result.gateCount+'     Used '+result.activeCount+'     Depth '+(result.depth??'?')+'     '+graph.schema,13)
  const metadata=document.createElementNS(ns,'metadata')
  metadata.textContent=JSON.stringify({graph,appVersion,current})
  clone.append(metadata)
  return {blob:new Blob([new XMLSerializer().serializeToString(clone)],{type:'image/svg+xml;charset=utf-8'}),width,height}
}
export async function downloadGraph(canvas,graph,result,row,format){
  const {blob,width,height}=logicSVG(canvas,graph,result,row)
  const name='CytoEDA-logic-'+result.rows[row].input
  if(format==='svg')return download(name+'.svg',blob)
  const factor=Number(format)
  if(![2,3].includes(factor)||Math.max(width,height)*factor>12000||width*height*factor**2>24000000)
    throw Error('SIZE')
  download(name+'-'+factor+'x.png',await png(blob,factor))
}
