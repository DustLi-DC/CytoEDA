// Bundle the local assets for a completely offline, double-clickable preview.
import {readFileSync, writeFileSync} from 'node:fs'
const output = process.argv[2]==='fixtures'?'dev-dist/':'dist/'
const read = file => readFileSync(output+file,'utf8')
const licenses=['react','react-dom','scheduler','lucide-react'].map(pkg=>pkg+'\n'+readFileSync('node_modules/'+pkg+'/LICENSE','utf8')).join('\n\n')
writeFileSync(output+'NOTICE.txt', licenses)
const html = read('index.html').replace('</body>',()=>'<template id="third-party">'+licenses.replaceAll('&','&amp;').replaceAll('<','&lt;')+'</template></body>')
  .replace(/<script [^>]*src="\.\/([^"]+)"[^>]*><\/script>/,(_,f)=>'<script type="module">'+read(f).replaceAll('</script','<\\/script')+'</script>')
  .replace(/<link [^>]*href="\.\/([^"]+.css)"[^>]*>/,(_,f)=>'<style>'+read(f)+'</style>')
if(!html.includes('<style>')||html.includes('./assets/')) throw Error('Preview still needs external assets')
if(output==='dist/'&&/teaching-1|teaching_only|教学演示数据|扰动示例/.test(html))throw Error('Fixture leaked into production build')
writeFileSync(output+'CytoEDA.html',html)
