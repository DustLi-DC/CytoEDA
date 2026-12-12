import {classify,rule,readout,inputKey} from './examples.js'

export const defaults=Object.freeze({n:200,seed:20261212,radius:20})
export const algorithm='uniform-readout-1'
export function checkConfig(c){
  if(!c || ![100,200].includes(c.n) || !Number.isInteger(c.seed)||c.seed<0||c.seed>4294967295||
    !Number.isInteger(c.radius)||c.radius<0||c.radius>50)throw RangeError('Invalid sampling configuration')
  return c
}
export function wilson(k,n){
  if(!Number.isSafeInteger(n)||!Number.isSafeInteger(k)||k<0||n<k)throw RangeError('Invalid counts')
  if(!n)return null
  const z=1.959963984540054, z2=z*z, p=k/n
  const center=k+z2/2, half=z*Math.sqrt(n*p*(1-p)+z2/4)
  return [k===0?0:(center-half)/(n+z2),k===n?1:(center+half)/(n+z2)]
}
// Mulberry32 for reproducible classroom sampling. A common stream per row
// pairs the displayed comparisons across modes and amplitudes.
function randomStream(seed){
  return ()=>{
    seed=(seed+0x6d2b79f5)>>>0
    let a=Math.imul(seed^(seed>>>15),seed|1)
    a^=a+Math.imul(a^(a>>>7),a|61)
    return ((a^(a>>>14))>>>0)/4294967296
  }
}
const clip=x=>Math.max(0,Math.min(1,x))
export function exact(value,expected,radius){
  if(classify(value,expected)==='INVALID'||!Number.isInteger(radius)||radius<0||radius>50)throw RangeError('Invalid reference')
  if(radius===0)return classify(value,expected)==='PASS'?0:1
  const halfWidth=radius/100
  const margin=expected?value-rule.high:rule.low-value
  return Number(clip((halfWidth-margin)/(2*halfWidth)).toFixed(14))
}
export function summarize(samples,expected){
  const counts={PASS:0,GRAY:0,REVERSED:0,INVALID:0}
  for(const v of samples)counts[classify(v,expected)]++
  const failed=counts.GRAY+counts.REVERSED, valid=failed+counts.PASS
  return {...counts,valid,failed,rate:valid?failed/valid:null,ci:wilson(failed,valid)}
}
export function sample(ex,i,noise,config){
  const {n,seed,radius}=checkConfig(config)
  const {value,expected,status}=readout(ex,i,noise)
  const offset=Number(ex.code.slice(1))*4+i
  const rng=randomStream(seed^Math.imul(offset,0x9e3779b9))
  const samples=Array.from({length:n},()=>clip(value+(rng()*2-1)*radius/100))
  const summary=summarize(samples,expected)
  return {code:ex.code,input:inputKey(ex,i),i,expected,value,status,...summary,
    theory:exact(value,expected,radius),samples}
}
export const evaluate=(ex,noise,c)=>[0,1,2,3].map(i=>sample(ex,i,noise,c))
export const pct=n=>n==null?'—':(n*100).toFixed(2)+'%'
export const interval=ci=>ci?ci.map(pct).join(' – '):'—'

