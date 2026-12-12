import {appVersion,release,presets,modeKey} from '../src/examples.js'
import {sample,defaults,algorithm} from '../src/stats.js'
import {encodeScene} from '../src/scenes.js'
import {mkdirSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const out=new URL('./outputs/fixtures/'+appVersion+'/',import.meta.url)
mkdirSync(out,{recursive:true})
const files={}
function emit(name,body){
 writeFileSync(new URL(name,out),body)
 files[name]=createHash('sha256').update(body).digest('hex')
}
const baseline=['case,mode,input,expected,endpoint,endpoint_status,n,gray,reversed,invalid,failed,rate,lo,hi,exact,locator']
const trials=['case,mode,input,n,radius,seed,k,valid,exact,covered']
const aggregates=[]
for(const n of [100,200]){
 let all=0,abs=0,sq=0,hit=0,interior=0,cover=0,paired=0
 for(const ex of presets.slice(0,3))for(const noise of [false,true])for(let index=0;index<4;index++){
  const row=sample(ex,index,noise,{...defaults,n})
  const locator=encodeScene({ex,index,noise,frame:75,config:{...defaults,n}})
  baseline.push([ex.code,modeKey(noise),row.input,row.expected,row.value,row.status,n,row.GRAY,row.REVERSED,row.INVALID,row.failed,row.rate,...row.ci,row.theory,locator].join(','))
  for(let radius=0;radius<=50;radius+=5)for(let seed=1;seed<=100;seed++){
    const r=sample(ex,index,noise,{n,seed,radius})
    assert.equal(r.valid,n)
    const error=Math.abs(r.rate-r.theory)
    const contained=Number(r.ci[0]<=r.theory&&r.theory<=r.ci[1])
    all++
    abs+=error
    sq+=error*error
    hit+=contained
    if(r.theory>0&&r.theory<1){
      interior++
      cover+=contained
      paired+=error
    }
    trials.push([ex.code,modeKey(noise),r.input,n,radius/100,seed,r.failed,n,r.theory,contained].join(','))
  }
 }
 aggregates.push({n,all,mae:abs/all,rmse:Math.sqrt(sq/all),hit,coverage:hit/all,interior,interiorMAE:paired/interior,cover,interiorCoverage:cover/interior})
}
emit('baseline.csv',baseline.join('\n')+'\n')
emit('trials.csv',trials.join('\n')+'\n')
const report={appVersion,release:release.id,digest:release.digest,algorithm,defaults,seedRange:[1,100],aggregates,files}
emit('summary.json',JSON.stringify(report,null,2)+'\n')
console.table(aggregates)
