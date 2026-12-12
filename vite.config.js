import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import {readFileSync} from 'node:fs'

// Separate entry points keep development readings and their translations out
// of both the single-file product and the hosted build.
export default defineConfig(({mode})=>{
  const fixtures=mode==='fixtures'
  return {base:'./',plugins:[react(),{
    name:'cytoeda-entry',enforce:'pre',
    transformIndexHtml:{order:'pre',handler:html=>fixtures?html.replace('/src/main.jsx','/src/fixtures.jsx'):html},
    transform(code,id){
      if(fixtures||!id.replaceAll('\\','/').endsWith('/src/locales.json'))return
      const keys=new Set(['生物计算工作台'])
      for(const file of ['LogicEditor','LogicCanvas','Studio','Signals','main','BenchPanels','LanguagePicker','WorkbenchShell']){
        const text=readFileSync('src/'+file+'.jsx','utf8')
        for(const match of text.matchAll(/tr\("([^"]+)"\)/g))keys.add(match[1].trim())
      }
      const dictionary=JSON.parse(code)
      return JSON.stringify(Object.fromEntries([...keys].map(key=>{
        if(!dictionary[key])throw Error('Untranslated text: '+key)
        return [key,dictionary[key]]
      })))
    }
  }],server:{proxy:{'/api':'http://127.0.0.1:8000'}},build:{modulePreload:false}}
})
