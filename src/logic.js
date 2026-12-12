// Finite Boolean functions only. Each bit in a mask represents one truth-table row.
export const SCHEMA='cytoeda.logic/1'
export const PINS=Object.freeze({IN:0,NOT:1,NOR:2,OUT:1})
export const names=n=>'ABC'.slice(0,n).split('')
export const word=(i,n)=>i.toString(2).padStart(n,'0')
const column=(n,i)=>Array.from({length:1<<n},(_,r)=>Number(word(r,n)[i]))
const mask=bits=>bits.reduce((acc,b,i)=>acc|(b<<i),0)
const fail=reason=>{throw new Error(reason)}
function arity(n){if(n!==2&&n!==3)fail('INPUTS')}

// Recursive-descent parser, evaluated on all rows at once. No JS execution.
export function truthOf(source,n){
  arity(n)
  if(typeof source!=='string'||source.length>256)fail('EXPR')
  const aliases={'∧':'&','∨':'|','⊕':'^','¬':'!','~':'!','+':'|','*':'&'}
  const tokens=Array.from(source.toUpperCase().replace(/\s/g,''),t=>aliases[t]??t)
  const all=(1<<(1<<n))-1
  let cursor=0
  function atom(){
    const t=tokens[cursor++]
    if(t==='!')return all^atom()
    if(t==='('){
      const result=parse(1)
      if(tokens[cursor++]!==')')fail('EXPR')
      return result
    }
    if(t==='0'||t==='1')return t==='0'?0:all
    const i=names(n).indexOf(t)
    if(i<0)fail(t==='C'?'INPUTS':'EXPR')
    return mask(column(n,i))
  }
  const prec={'|':1,'^':2,'&':3}
  function parse(lower){
    let v=atom()
    while(prec[tokens[cursor]]>=lower){
      const op=tokens[cursor++],right=parse(prec[op]+1)
      v=op==='|'?v|right:op==='&'?v&right:v^right
    }
    return v
  }
  const value=parse(1)
  if(cursor!==tokens.length)fail('EXPR')
  return Array.from({length:1<<n},(_,i)=>(value>>i)&1).join('')
}

// Relax all unary/binary decompositions over 16 or 256 possible functions.
// Minimize tree cost, then depth. Shared subexpressions are merged afterwards.
// This does not claim a globally minimal DAG.
const catalogs=new Map()
function catalog(n){
  if(catalogs.has(n))return catalogs.get(n)
  const count=1<<(1<<n), all=count-1
  const entries=Array(count).fill(null)
  names(n).forEach((id,i)=>entries[mask(column(n,i))]={id,cost:0,depth:0})
  let changed=true
  while(changed){
    changed=false
    function relax(code,cost,depth,a,b){
      const old=entries[code]
      if(old&&(old.cost<cost||(old.cost===cost&&old.depth<=depth)))return
      entries[code]={cost,depth,deps:b===undefined?[a]:[a,b]}
      changed=true
    }
    for(let i=0;i<count;i++){
      const a=entries[i]
      if(!a)continue
      relax(all^i,a.cost+1,a.depth+1,i)
      for(let j=0;j<i;j++){
        const b=entries[j]
        if(b)relax(all^(i|j),1+a.cost+b.cost,1+Math.max(a.depth,b.depth),i,j)
      }
    }
  }
  catalogs.set(n,entries)
  return entries
}
const isBits=(s,n)=>typeof s==='string'&&s.length===(1<<n)&&/^[01]+$/.test(s)
export function synthesize(n,target){
  arity(n)
  if(!isBits(target,n))fail('TARGET')
  const nodes=names(n).map(id=>({id,type:'IN',pins:[]}))
  const table=catalog(n),done=new Map()
  function build(code){
    if(done.has(code))return done.get(code)
    const part=table[code]
    if(part.id)return part.id
    const pins=part.deps.map(build)
    const id='G'+(done.size+1)
    nodes.push({id,type:pins.length===1?'NOT':'NOR',pins})
    done.set(code,id)
    return id
  }
  const driver=build(mask([...target].map(Number)))
  nodes.push({id:'Y',type:'OUT',pins:[driver]})
  return layout({schema:SCHEMA,n,target,nodes})
}
const gate=node=>node.type==='NOT'||node.type==='NOR'
const exactKeys=(o,keys)=>o&&Object.getPrototypeOf(o)===Object.prototype&&
  Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k))

function order(graph,requirePosition){
  if(!exactKeys(graph,['schema','n','target','nodes'])||graph.schema!==SCHEMA)fail('FORMAT')
  const {n,nodes,target}=graph
  arity(n)
  if(!isBits(target,n)||!Array.isArray(nodes))fail('FORMAT')
  if(nodes.length>30)fail('LIMIT')
  const byId=new Map()
  for(const node of nodes){
    if(!exactKeys(node,['id','type','pins',...(requirePosition||Object.hasOwn(node??{},'x')?['x','y']:[])]))fail('FORMAT')
    const {id,type,pins,x,y}=node
    if(typeof id!=='string'||typeof type!=='string'||!Object.hasOwn(PINS,type)||byId.has(id)||
       !Array.isArray(pins)||pins.length!==PINS[type])fail('FORMAT')
    if(type==='IN'?!names(n).includes(id):type==='OUT'?id!=='Y':!/^G([1-9]|[12]\d|30)$/.test(id))fail('FORMAT')
    if((requirePosition||Object.hasOwn(node,'x'))&&![x,y].every(v=>Number.isFinite(v)&&Math.abs(v)<=10000))fail('POSITION')
    byId.set(id,node)
  }
  if(![...names(n),'Y'].every(id=>byId.has(id)))fail('FORMAT')
  const sorted=[],active=new Set(),finished=new Set()
  function visit(id){
    if(finished.has(id))return
    if(active.has(id))fail('CYCLE')
    active.add(id)
    const node=byId.get(id)
    for(const pin of node.pins){
      if(pin===null)continue
      if(!byId.has(pin)||pin==='Y')fail('PIN')
      visit(pin)
    }
    active.delete(id)
    finished.add(id)
    sorted.push(node)
  }
  visit('Y')
  const used=new Set(finished)
  nodes.forEach(node=>visit(node.id))
  const levels={}
  for(const {id,pins,type} of sorted){
    levels[id]=Math.max(0,...pins.map(key=>levels[key]??0))+(type==='IN'?0:1)
  }
  return {sorted,levels,used}
}

export function layout(graph){
  const {levels}=order(graph,false)
  const layers=new Map()
  for(const node of graph.nodes){
    const rank=levels[node.id]
    if(!layers.has(rank))layers.set(rank,[])
    layers.get(rank).push(node.id)
  }
  const nodes=graph.nodes.map(node=>{
    const rank=levels[node.id],layer=layers.get(rank)
    return {...node,x:rank*185,y:(layer.indexOf(node.id)-(layer.length-1)/2)*135}
  })
  return {...graph,nodes}
}

// Verification is deliberately separate from the bit-mask synthesizer.
export function analyze(graph){
  const {sorted,levels,used}=order(graph,true)
  const {n,target}=graph
  const rows=Array.from(target,(bit,i)=>{
    const input=word(i,n),values={}
    for(const {id,pins,type} of sorted){
      const args=pins.map(pin=>values[pin])
      values[id]=type==='IN'?Number(input['ABC'.indexOf(id)]):
        args.some(v=>v==null)?null:type==='OUT'?args[0]:Number(!args.some(Boolean))
    }
    return {input,expected:Number(bit),actual:values.Y,match:values.Y===Number(bit),values}
  })
  const gates=sorted.filter(gate)
  const unused=gates.filter(g=>!used.has(g.id)).map(g=>g.id)
  const complete=rows.every(r=>r.actual!==null)
  return {rows,unused,gateCount:gates.length,activeCount:gates.length-unused.length,
    depth:complete?levels.Y-1:null,equivalent:complete&&rows.every(r=>r.match),complete}
}
export function connect(graph,source,destination,pin){
  const dest=graph.nodes.find(node=>node.id===destination)
  if(!dest||!Number.isInteger(pin)||pin<0||pin>=dest.pins.length)fail('PIN')
  const pins=[...dest.pins]
  pins[pin]=source
  const next={...graph,nodes:graph.nodes.map(node=>node===dest?{...node,pins}:node)}
  order(next,true)
  return next
}
export function addGate(graph,type){
  if(graph.nodes.length>=30)fail('LIMIT')
  if(!['NOR','NOT'].includes(type))fail('FORMAT')
  let i=1
  while(graph.nodes.some(node=>node.id==='G'+i))i++
  const y=Math.max(...graph.nodes.map(node=>node.y))+125
  const extra={id:'G'+i,type,pins:Array(PINS[type]).fill(null),x:185,y:Math.min(y,10000)}
  return {...graph,nodes:[...graph.nodes,extra]}
}
export function removeGate(graph,id){
  if(!graph.nodes.some(node=>node.id===id&&gate(node)))fail('FIXED')
  return {...graph,nodes:graph.nodes.filter(node=>node.id!==id).map(node=>({
    ...node,pins:node.pins.map(pin=>pin===id?null:pin)
  }))}
}

export async function loadGraph(file){
  if(!/\.json$/i.test(file.name)||!['','application/json'].includes(file.type)||file.size>5*1024*1024)fail('FILE')
  const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
  // This format uses only plain IDs, no escapes, and has exactly four nesting levels.
  let depth=0
  if(text.includes('\\'))fail('FORMAT')
  for(const c of text){
    if(c==='['||c==='{'){if(++depth>4)fail('FORMAT')}
    if(c===']'||c==='}')depth--
  }
  const graph=JSON.parse(text)
  analyze(graph)
  const keys=text.match(/"[^"]*"\s*:/g)
  if(keys?.length!==4+5*graph.nodes.length)fail('FORMAT')
  return graph
}
export function truthCSV(graph){
  const {rows}=analyze(graph)
  return ['input,expected,actual,status',...rows.map(row=>[row.input,row.expected,row.actual??'',
    row.actual===null?'INCOMPLETE':row.match?'MATCH':'MISMATCH'].join(','))].join('\r\n')+'\r\n'
}
