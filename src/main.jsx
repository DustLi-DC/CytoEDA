import React,{useEffect,useState} from 'react'
import {createRoot} from 'react-dom/client'
import './style.css'
import {language,tr} from './language'
import {readProject,start} from './projects'
import WorkbenchShell from './WorkbenchShell'
import './eda.css'

function App(){
  const [lang,setLang]=useState(language)
  const [initial,open]=useState(()=>{
    try{return readProject(location.href)}
    catch{return {...start(),error:true}}
  })
  const [warning,show]=useState(initial.error)
  const [revision,advance]=useState(0)
  useEffect(()=>{
    const change=()=>{
      let state
      try{state=readProject(location.href);show(false)}
      catch{state=start();show(true)}
      open(state)
      advance(i=>i+1)
    }
    window.addEventListener('hashchange',change)
    return ()=>window.removeEventListener('hashchange',change)
  },[])
  return <>
    {warning&&<div className="badProject" role="alert">{tr("链接无效或版本不匹配，已打开默认逻辑图。")}
      <button onClick={()=>show(false)}>{tr("关闭")}</button></div>}
    <WorkbenchShell key={revision} initial={initial} lang={lang} setLang={setLang}/>
  </>
}
createRoot(document.getElementById('root')).render(<App/>)
if(import.meta.env.PROD&&location.protocol!=='file:'&&window.isSecureContext&&'serviceWorker' in navigator){
  const register=()=>navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{})
  if(window.requestIdleCallback)window.requestIdleCallback(register,{timeout:2500})
  else window.addEventListener('load',register,{once:true})
}
