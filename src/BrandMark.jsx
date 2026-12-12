import React from 'react'

/** Signature pure-flat CytoEDA emblem: cellular nucleus inside a NOR logic gate. */
export default function BrandMark({size=28, className=''}){
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="7.5" fill="#0d9488"/>
      <path d="M4.5 12.2H10.2M4.5 19.8H10.2" stroke="#99f6e4" strokeWidth="2.2" strokeLinecap="round"/>
      <path d="M8.8 9.2C11.8 13 11.8 19 8.8 22.8H14.4C19.2 22.8 22.2 19.6 23.4 16C22.2 12.4 19.2 9.2 14.4 9.2Z" fill="#ffffff"/>
      <circle cx="15.4" cy="16" r="2.5" fill="#0d9488"/>
      <circle cx="25.9" cy="16" r="2.3" fill="#5eead4" stroke="#ffffff" strokeWidth="1.6"/>
    </svg>
  )
}
