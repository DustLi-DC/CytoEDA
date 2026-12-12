import React,{useRef,useState,useEffect} from 'react'
import {Globe,ChevronDown,Check} from 'lucide-react'
import {languages,setLanguage} from './language'
import './picker.css'

export default function LanguagePicker({value,onChange}){
 const root=useRef(),trigger=useRef()
 const [open,show]=useState(false)
 const change=code=>{setLanguage(code);onChange(code);show(false);trigger.current?.focus()}
 useEffect(()=>{
   const outside=e=>{if(!root.current.contains(e.target))show(false)}
   document.addEventListener('pointerdown',outside)
   document.addEventListener('focusin',outside)
   return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('focusin',outside)}
 },[])
 function navigate(e){
   if(e.key==='Escape'){show(false);trigger.current.focus();return}
   if(!['ArrowUp','ArrowDown'].includes(e.key))return
   e.preventDefault()
   if(!open){show(true);return}
   const options=[...root.current.querySelectorAll('[role=option]')]
   options[(options.indexOf(document.activeElement)+(e.key==='ArrowUp'?-1:1)+options.length)%options.length].focus()
 }
 useEffect(()=>{if(open)root.current.querySelector('[aria-selected=true]')?.focus()},[open])
 return <div className="languagePicker" ref={root} onKeyDown={navigate}>
   <button className="pickLanguage" ref={trigger} onClick={()=>show(!open)} aria-label="Language" aria-haspopup="listbox" aria-expanded={open}>
    <Globe/><span className="langName">{languages[value]}</span><span className="langCode">{value.slice(0,2).toUpperCase()}</span><ChevronDown/>
   </button>
   {open&&<div className="languageOptions" role="listbox" aria-label="Language" dir="ltr">
    <small>Select Language / 选择语言</small>
    {['en','zh-CN','fr','es','ar'].map(key=><button key={key} role="option" aria-selected={key===value} onClick={()=>change(key)}>
      <bdi lang={key}>{languages[key]}</bdi> ({key.slice(0,2).toUpperCase()}){key===value&&<Check/>}
    </button>)}
    <small>RTL Support Enabled</small>
   </div>}
 </div>
}
