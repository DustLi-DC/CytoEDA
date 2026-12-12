import React from 'react'
export function Gate({type,size=28}){
 const color={fill:"none",stroke:"currentColor",strokeWidth:1.9,strokeLinecap:'round',strokeLinejoin:'round'}
 return <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" {...color}>
 {type==='WAVE'?<path d="M2 20 Q7 -4 14 20 T26 20 T38 20"/>:type==='NOT'?<>
 <path d="M2 20 H10 M10 8 L29 20 L10 32 Z M35 20H39"/><circle cx="32" cy="20" r="3"/></>:<>
 <path d="M2 14H11 M2 26H11 M9 9Q17 20 9 31Q25 31 32 20Q25 9 9 9Z"/>
 {type==='XOR'&&<path d="M5 9Q13 20 5 31"/>}
 {type==='NOR'?<circle cx="35" cy="20" r="3"/>:<path d="M32 20H39"/>}
 </>}
 </svg>
}

