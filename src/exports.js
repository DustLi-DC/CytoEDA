export {download,png,printDensity} from './files.js'
import {release,appVersion,classify,modeKey} from './examples.js'
import {algorithm} from './stats.js'
import {encodeScene} from './scenes.js'
export function report(scene,results,grid){
  return {app:appVersion,release:release.id,digest:release.digest,rule:release.rule,
    kind:'teaching_only',algorithm,locator:encodeScene(scene),config:scene.config,
    mode:modeKey(scene.noise),selected:results[scene.index].input,results,grid}
}
export function csv(data){
  const rows=[['kind','version','release','sha256','algorithm','rule','case','mode','input','expected','endpoint','n','seed','radius','valid','fail','gray','reversed','invalid','rate','lower95','upper95','theory','sample','reading','status']]
  for(const r of data.results){
    const c=data.config
    const common=[data.kind,data.app,data.release,data.digest,data.algorithm,data.rule.id,r.code,data.mode,r.input,r.expected,r.value,c.n,c.seed,c.radius/100,r.valid,r.failed,r.GRAY,r.REVERSED,r.INVALID,r.rate,...(r.ci??['','']),r.theory]
    r.samples.forEach((v,i)=>rows.push([...common,i+1,v,classify(v,r.expected)]))
  }
  return rows.map(row=>row.join(',')).join('\r\n')+'\r\n'
}
export function svgFile(node,data){
 const cloned=node.cloneNode(true)
 const ns='http://www.w3.org/2000/svg'
 const width=cloned.viewBox.baseVal.width,height=cloned.viewBox.baseVal.height
 const svg=document.createElementNS(ns,'svg')
 svg.setAttribute('viewBox','0 0 '+width+' '+(height+86))
 svg.setAttribute('width',width);svg.setAttribute('height',height+86)
 svg.setAttribute('font-family','Arial, Microsoft YaHei, sans-serif')
 const rect=document.createElementNS(ns,'rect')
 rect.setAttribute('width','100%');rect.setAttribute('height','100%');rect.setAttribute('fill','white');svg.append(rect)
 cloned.setAttribute('y',32);cloned.setAttribute('width',width);cloned.setAttribute('height',height)
 cloned.removeAttribute('class')
 svg.append(cloned)
 const r=data.results.find(x=>x.input===data.selected)
 if(node.classList.contains('plot'))cloned.querySelectorAll('text').forEach(t=>{t.setAttribute('font-size',12);t.setAttribute('fill','#455c70')})
 const labels=[(data.title||node.getAttribute('aria-label'))+'   /   '+r.code+'   ·   '+data.mode+'   ·   '+r.input,
 'CytoEDA v'+data.app+'   |   '+data.release+'   |   teaching only   |   '+data.algorithm,
 (data.config?'N='+data.config.n+'   seed='+data.config.seed+'   ±'+(data.config.radius/100).toFixed(2):'')+'   SHA-256: '+data.digest.slice(0,16)+'…']
 labels.forEach((line,i)=>{
   const text=document.createElementNS(ns,'text')
   text.setAttribute('x',15);text.setAttribute('y',[23,height+52,height+70][i])
   text.setAttribute('fill','#214059');text.setAttribute('font-size',i?12:16)
   text.textContent=line;svg.append(text)
   if(line.length*(i?7.5:10)>width-30){text.setAttribute('textLength',width-30);text.setAttribute('lengthAdjust','spacingAndGlyphs')}
 })
 const metadata=document.createElementNS(ns,'metadata')
 metadata.textContent=data.locator;svg.append(metadata)
 return new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml;charset=utf-8'})
}
