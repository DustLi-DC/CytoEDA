import dictionary from './locales.json' with {type:'json'}
export const languages={'zh-CN':'简体中文',en:'English',fr:'Français',es:'Español',ar:'العربية'}
export let language='zh-CN'
export function setLanguage(value){
 if(!Object.hasOwn(languages,value))return
 language=value
 if(typeof document!=='undefined'){
   document.documentElement.lang=value
   document.documentElement.dir=value==='ar'?'rtl':'ltr'
   document.title='CytoEDA · '+tr('生物计算工作台')
   try{localStorage.setItem('cytoeda:lang',value)}catch{}
 }
}
export function tr(key){
 if(language==='zh-CN')return key
 const clean=key.trim()
 const value=dictionary[clean]?.[Object.keys(languages).indexOf(language)-1]
 return value?key.replace(clean,value):key
}
try{setLanguage(localStorage.getItem('cytoeda:lang')||'zh-CN')}catch{}
