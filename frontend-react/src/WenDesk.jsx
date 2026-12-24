import {useEffect,useRef,useState} from 'react'
import Icon from './Icon.jsx'
import './wenDesk.css'

function TypedExcerpt({sample}){
  // Already cleaned by the importer. Never insert fake "before" characters.
  const lines=sample.text.slice(0,300).split(/\r?\n/).map(line=>line.trim().replace(/\s+/g,' ')).filter(Boolean)
  const excerpt=lines.slice(0,3).map(line=>{
    const chars=Array.from(line)
    if(chars.length<=14)return line
    // Avoid showing half a salary at the edge of an excerpt.
    return chars.slice(0,13).join('').replace(/[¥￥\d,.]+$/,'')+'…'
  }).join('\n')
  const chars=Array.from(excerpt)
  const [length,setLength]=useState(0)
  useEffect(()=>{
    if(matchMedia('(prefers-reduced-motion: reduce)').matches){setLength(44);return}
    const timer=setInterval(()=>setLength(n=>Math.min(44,n+1)),76)
    return ()=>clearInterval(timer)
  },[])
  return <>
    <small translate="no">{sample.name} · {sample.title}</small>
    <div className="wen-script" translate="no">{chars.slice(0,length).join('')}<i/></div>
  </>
}

function Fields({scene}){
  const check=scene.phase==='check'
  const conflicts=scene.conflicts||[]
  const rows=conflicts.length?conflicts:scene.jobs
  return <ul className="wen-rows">
    {rows.slice(0,3).map(({job,pay},i)=><li key={job} style={{'--i':i}} data-warning={check&&!pay}>
      <span translate="no">{job}</span>
      {pay?<span translate="no">¥{Number(pay).toLocaleString('zh-CN',{maximumFractionDigits:2})}</span>
        :<span>{check?'待核实':'—'}</span>}
      {check&&<Icon name={pay?'verified':'warning'}/>}
    </li>)}
  </ul>
}

const captions={
  receive:['document','接收小文的整理稿'],drafting:['document','起草计薪标准'],review:['compare','核对草稿'],
  read:['scan','读取资料'],text:['document','整理原文'],fields:['table','提取岗位与底薪'],
  check:['compare','核对底薪'],missing:['table','需补充标准'],save:['folder','保存整理稿']
}
export default function WenDesk({scene}){
  const {phase,sample,names,conflicts}=scene
  const [icon,title]=captions[phase]
  return <div className="wen-screen" data-phase={phase} aria-hidden="true">
    <div className="wen-caption"><Icon name={icon}/>{conflicts?.length?'同岗底薪有差异':title}</div>
    {scene.titles&&<ul className="wen-rows">
      {scene.titles.slice(0,3).map((t,i)=><li key={i} style={{'--i':i}}>
        <Icon name={phase==='review'?'warning':'document'}/><span>{t}</span>
      </li>)}
    </ul>}
    {phase==='read'&&<ul className="wen-rows" translate="no">
      {names.slice(0,3).map((name,i)=><li key={i} style={{'--i':i}}><span>{name}</span></li>)}
    </ul>}
    {phase==='text'&&<TypedExcerpt sample={sample}/>}
    {(phase==='fields'||phase==='check')&&<Fields scene={scene}/>}
    {phase==='missing'&&<p>未找到对应的岗位和底薪</p>}
    {(phase==='save'||phase==='receive')&&<div className="wen-pages"><i/><i/><i><Icon name="document"/></i></div>}
  </div>
}

// Anchor both flights to the actual attachment and the square actor texture.
// Measure after the message log scrolls and the portrait has settled.
export function DocumentFlight({anchor,incoming=false,count=1}){
  const paper=useRef(null)
  useEffect(()=>{
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return
    let flight,glow
    const timer=setTimeout(()=>{
      const node=paper.current
      const receipt=incoming?anchor.current:node?.closest('.rx-chat')?.querySelector('[data-worker="gui"]')
      const face=node?.closest('.rx-chat')?.querySelector('[data-wen] .rx-face')
      if(!receipt||!face?.clientWidth||!node.animate)return
      const portrait=face.getBoundingClientRect(),chip=receipt.getBoundingClientRect()
      const origin=node.getBoundingClientRect(),side=Math.min(portrait.width,portrait.height)
      const ox=origin.left+origin.width/2,oy=origin.top+origin.height/2
      // Laptop screen on the left of the work pose, open hand on the right of the presentation pose.
      const desk=[portrait.left+portrait.width/2+side*(incoming?-.435:.34)-ox,
        portrait.top+portrait.height/2+side*(incoming ? .13 : -.055)-oy]
      const chat=[chip.left+(incoming?20:chip.width/2)-ox,chip.top+chip.height/2-oy]
      const [[x,y],[dx,dy]]=incoming?[chat,desk]:[desk,chat]
      const pose=(left,top,r,k)=>'translate('+left+'px,'+top+'px) rotate('+r+'deg) scale('+k+')'
      if(incoming)flight=node.animate([
        {transform:pose(x,y+10,-8,.38),opacity:0},
        {transform:pose(x,y-4,4,1),opacity:1,offset:.17},
        {transform:pose(x,y-10,-3,1),opacity:1,offset:.26},
        {transform:pose((x+dx)/2,(y+dy)/2-45,-12,.96),opacity:1,offset:.69},
        {transform:pose(dx,dy,0,.29),opacity:0}
      ],{duration:1900,easing:'ease-in-out'})
      if(!incoming){
        const start=node.closest('.rx-chat').querySelector('[data-worker="wen"]')?.getBoundingClientRect()
        if(start){
          const sx=start.left+start.width/2-ox,sy=start.top+start.height/2-oy
          flight=node.animate([
            {transform:pose(x,y,0,.5),opacity:0},
            {transform:pose(x,y-10,-5,1),opacity:1,offset:.13},
            {transform:pose(sx,sy+34,6,.74),opacity:1,offset:.48},
            {transform:pose(dx,dy+34,-4,.74),opacity:1,offset:.88},
            {transform:pose(dx,dy,0,.24),opacity:0}
          ],{duration:2550,easing:'ease-in-out'})
        }
      }
      glow=receipt.animate([{boxShadow:'0 0 0 transparent'},{boxShadow:'0 0 24px var(--active), inset 0 0 0 1px var(--nx-lime)'},{boxShadow:'0 0 0 transparent'}],{delay:incoming?0:2000,duration:1000})
    },incoming?760:620)
    return ()=>{clearTimeout(timer);flight?.cancel();glow?.cancel()}
  },[anchor,incoming])
  return <span className="wen-flight" ref={paper} aria-hidden="true" data-stack={count>1}>
    <Icon name="document"/>{count>1&&<b>{count}</b>}
  </span>
}
