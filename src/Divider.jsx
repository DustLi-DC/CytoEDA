import React from 'react'
export function Divider({side,size,set,min,max,label,density=1}){
 const clamp=x=>Math.min(max,Math.max(min,x))
 const dir=(side==='left'?1:-1)*(document.documentElement.dir==='rtl'?-1:1)
 return <div className={'dividerHandle '+side} role="separator" tabIndex="0" aria-orientation="vertical" aria-label={label}
 aria-valuemin={min} aria-valuemax={max} aria-valuenow={size}
 onKeyDown={e=>{
   if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();set(clamp(size+(e.key==='ArrowRight'?1:-1)*dir*16))}
 }}
 onPointerDown={e=>{
   const el=e.currentTarget,x=e.clientX
   el.setPointerCapture(e.pointerId)
   el.onpointermove=m=>set(clamp(size+(m.clientX-x)*dir/density))
   el.onlostpointercapture=()=>el.onpointermove=null
 }}/>
}


