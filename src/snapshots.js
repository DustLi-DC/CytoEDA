// Static imports keep file:// standalone HTML and Service Worker builds self-contained.
import or from '../backend/data/precomputed/or.json'
import nor from '../backend/data/precomputed/nor.json'
import xor from '../backend/data/precomputed/xor.json'
import repressilator from '../backend/data/precomputed/repressilator.json'
import regulondb from '../backend/data/precomputed/regulondb_ffl.json'
import metadata from '../package.json' with {type:'json'}

const snapshots=[or,nor,xor]
export const modes=['ideal','resource_constrained']
export const extensions={repressilator,regulondb}

export function snapshotFor(graph){
 return snapshots.find(s=>s.schema_version==='cytoeda.precomputed/1' &&
   s.meta.app_version===metadata.version && s.kind==='combinational_dag' &&
   graph.n===s.graph.n && graph.target===s.target && s.graph.nodes.length===graph.nodes.length &&
   s.graph.nodes.every(a=>graph.nodes.some(b=>a.id===b.id && a.type===b.type &&
     a.pins.length===b.pins.length && a.pins.every((v,i)=>v===b.pins[i]))))
}

export function nearest(axis,time){
 let best=0
 for(let i=1;i<axis.length;i++)if(Math.abs(axis[i]-time)<Math.abs(axis[best]-time))best=i
 return best
}
