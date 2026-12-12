import {readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {gzipSync,brotliCompressSync} from 'node:zlib'
import {createHash} from 'node:crypto'
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const data=JSON.parse(readFileSync('backend/data/logic.json'))
const app=JSON.parse(readFileSync('package.json')).version
const files={}
for(const path of ['index.html','CytoEDA.html',...readdirSync('dist/assets').filter(f=>/\.(js|css)$/.test(f)).map(f=>'assets/'+f)]){
  const bytes=readFileSync('dist/'+path)
  for(const [suffix,content] of [['',bytes],['.br',brotliCompressSync(bytes)],['.gz',gzipSync(bytes,{level:9})]]){
    if(suffix)writeFileSync('dist/'+path+suffix,content)
    files[path+suffix]={bytes:content.length,sha256:sha(content)}
  }
}
const release=JSON.stringify(files)
const worker="const RELEASE="+release+", CACHE='cytoeda:'+self.registration.scope+':"+sha(release)+"'\n"+readFileSync('deploy/offline-worker.js','utf8')
writeFileSync('dist/sw.js',worker)
files['sw.js']={bytes:Buffer.byteLength(worker),sha256:sha(worker)}
const info={app,dataset:data.id,digest:data.digest,db:sha(readFileSync('backend/data/logic.db')),
  snapshot:sha(readFileSync('backend/data/logic.json')),files}
writeFileSync('dist/release.json',JSON.stringify(info,null,2)+'\n')
console.log('Initial transfer (gzip, bytes)',Object.entries(files)
  .filter(([key])=>key.endsWith('.gz')&&key!=='CytoEDA.html.gz').reduce((n,[,f])=>n+f.bytes,0))
