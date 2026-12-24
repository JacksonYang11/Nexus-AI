import {useEffect,useRef,useState} from 'react'
import {createPortal,flushSync} from 'react-dom'
import {avatar} from './RaceHome.jsx'
import './space-dock.css'

const positionKey='nexus.personal.dockY'
const clamp=(y,h)=>Math.min(h-48,Math.max(95,y))
function readPosition(){
  try{
    const n=Number(localStorage.getItem(positionKey))
    if(n>0 && n<1)return n
  }catch{}
  return .56
}

// Both directions use the same viewport-space anchor, even above a native dialog.
export function changeSpace(action,reverse=false){
  const orb=document.querySelector('[data-space-dock]')
  if(!orb||!document.startViewTransition||matchMedia('(prefers-reduced-motion: reduce)').matches)return action()
  const root=document.documentElement
  if(root.dataset.crossing)return
  const {top,right,bottom,left}=orb.getBoundingClientRect()
  root.style.setProperty('--dock-mask','inset('+top+'px '+(innerWidth-right)+'px '+(innerHeight-bottom)+'px '+left+'px round 50px)')
  root.dataset.crossing=reverse?'close':'open'
  const transition=document.startViewTransition(()=>flushSync(action))
  transition.finished.finally(()=>{
    delete root.dataset.crossing
    root.style.removeProperty('--dock-mask')
  })
}

// Split the supplied workspace glyph into its three moving bars.
function MiniBoard(){
  return <svg className="space-glyph" data-icon="workspace" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.45" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    <path d="M6.08 12.18L2.43 14.1L11.28 18.9Q12 19.3 12.72 18.9L21.57 14.1L17.92 12.18"/>
    <g data-layer="bars">
      {['M8.67 13.43V7.95','M12 14.53V4.05','M15.33 13.43V7.05'].map((d,i)=>
        <path key={d} d={d} style={{animationDelay:-.4*i+'s'}}/>)}
    </g>
  </svg>
}

export default function SpaceDock({onSwitch,board,host,attention,working}){
  const [position,setPosition]=useState(readPosition)
  const [dragging,setDragging]=useState(false)
  const [shown,reveal]=useState(true)
  const drag=useRef(null),suppressed=useRef(false)
  const label=board?'与阿岚对话':'打开工作台'
  useEffect(()=>{
    reveal(true)
    const timeout=setTimeout(()=>reveal(false),1900)
    return ()=>clearTimeout(timeout)
  },[board,host])
  function place(y,save){
    const value=clamp(y,innerHeight)/innerHeight
    setPosition(value)
    if(save)try{localStorage.setItem(positionKey,String(value))}catch{}
  }
  function finish(e){
    const start=drag.current
    if(!start)return
    if(suppressed.current)place(e.clientY-start.offset,true)
    drag.current=null
    setDragging(false)
  }
  const button=<button type="button" aria-label={label} data-space-dock={board?'lan':'board'}
    data-peek={shown} data-drag={dragging} data-alert={attention} data-work={working}
    style={{'--dock-y':position*100+'dvh'}}
    onPointerDown={e=>{
      if(e.button!==0||!e.isPrimary)return
      suppressed.current=false
      drag.current={x:e.clientX,y:e.clientY,offset:e.clientY-clamp(position*innerHeight,innerHeight)}
      e.currentTarget.setPointerCapture(e.pointerId)
    }}
    onPointerMove={e=>{
      const start=drag.current
      if(!start||!e.isPrimary)return
      if(!suppressed.current && Math.hypot(start.y-e.clientY,start.x-e.clientX)<6)return
      suppressed.current=true
      setDragging(true)
      place(e.clientY-start.offset)
    }}
    onPointerUp={finish} onLostPointerCapture={finish}
    onPointerCancel={()=>{drag.current=null;setDragging(false);setPosition(readPosition())}}
    onKeyDown={e=>{
      if(!['ArrowDown','ArrowUp'].includes(e.key))return
      e.preventDefault()
      place(position*innerHeight+(e.key==='ArrowUp'?-30:30),true)
    }}
    onClick={e=>{if(!e.detail||!suppressed.current)onSwitch()}}>
    <span className="space-hint" aria-hidden="true">{label}</span>
    <svg className="space-orbit" viewBox="0 0 80 80" aria-hidden="true">
      <defs><path id="orb-track" d="M40 40m-35 0a35 35 0 1 1 70 0a35 35 0 1 1-70 0"/></defs>
      <text><textPath href="#orb-track" textLength="218">01 01 · 11 · 00 · 01 10 · 01 · 10 01 · 11 · 00 · 10 01 · 10 ·</textPath></text>
    </svg>
    <span className="space-lens">{board?<img alt="" draggable="false" src={avatar('lan')}/>:<MiniBoard/>}</span>
  </button>
  return host?createPortal(button,host):button
}
