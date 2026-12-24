import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import Icon from './Icon.jsx'
import {roles, secretary, deskActors} from './shared/ui.js'
import {EmployeeDesk} from './shared/secretary-desk.js'
import {wheelSlots,day} from './officeTasks.js'
import './styles/home-digits.css'

export const people = {lan:secretary,wen:roles[0],gui:roles[1],cai:roles[2],shen:roles[3]}
const avatars=import.meta.glob('./portraits/avatar-*.png',{eager:true,import:'default'})
export const avatar=id=>avatars['./portraits/avatar-'+id+'.png']

export function Portrait({id,pose}){
  const [index,name]=people[id]
  const holder=useRef(null),actor=useRef(null)
  useLayoutEffect(()=>{
    const desk=EmployeeDesk.make(index,{name,state:pose},false)
    // The album borrows each live desk by role order, not texture index.
    const slot=index===secretary[0]?roles.length:roles.findIndex(([key])=>key===index)
    deskActors.set(slot,desk)
    actor.current=desk
    holder.current.append(desk.el)
    return ()=>{
      if(deskActors.get(slot)===desk)deskActors.delete(slot)
      desk.el.remove()
    }
  },[index,name])
  useLayoutEffect(()=>{actor.current.person.state=pose},[pose])
  const sequence='018 0371 946 25 6187 926 39 52 8'
  function column(n){
    const start=(index*7+n*11)%sequence.length
    return <span key={n} data-run={[...(sequence.slice(start)+sequence.slice(0,start)).repeat(4)].join('\n')}/>
  }
  return <div aria-hidden="true" className={'rx-face'+(index?'':' host-portrait')}>
    <span className="portrait-numbers" style={{'--delay':-index*5.7+'s'}}>
      <span>{[0,2,4,6].map(column)}</span><span>{[1,3,5].map(column)}</span>
    </span>
    <div className="rx-actor" ref={holder} data-pose={pose}/>
  </div>
}

const stages={
  images:['wen','待上传客户照片',1], tables:['wen','待导入月表',1], review:['shen','待核实资料',2],
  confirmed:['cai','待算薪',3], audited:['shen','待确认归档',4], archived:['lan','已归档',5], paused:['lan','已暂停',0],
}
const rules={
  'client.created':['wen','等待资料',1], 'wen.document':['wen','制度已接收',1],
  'gui.draft':['gui','整版核对',2], 'gui.submitted':['gui','待经理审批',3],
  'gui.published':['gui','已发布',4], 'gui.returned':['gui','已退回',2]
}
function projects(board,events){
  const list=[]
  for(const client of board.clients){
    const {task,id}=client
    const history=events.filter(e=>e.client===id && (!e.month || e.month===board.month))
    const rule=history.find(e=>rules[e.action] &&
      (e.action!=='client.created' || (!client.version && !events.some(x=>x.client===id && x.action.startsWith('gui.')))))
    function add(flow,event,[agent,label,level],total,detail,period){
      const time=Date.parse(event?.at)||0
      const done=level===total
      const waiting=!done&&level>0&&label!=='待经理审批'
      list.push({id:id+flow,client,flow,agent,label,level,total,detail,period,time,done,waiting})
    }
    if(task){
      const last=history.find(e=>e.target===task.batch)
      add('monthly',last,stages[task.status],5,task.total!=null?'应发合计 ¥'+Number(task.total).toLocaleString('zh-CN'):
        task.issues.length ? task.issues.length+' 项待核实' : '查看核算进度',task.month)
    }
    if(rule && (!task || !['gui.published','client.created'].includes(rule.action))){
      const setup=rule.first ?? (!client.version && rule.action!=='gui.published')
      add(setup?'setup':'change',rule,rules[rule.action],4,rule.action==='gui.published'?'查看当前规则':'查看规则进度',
        board.todos.find(t=>t.target===rule.target)?.month||board.month)
    }
  }
  return list.sort((a,b)=>a.done-b.done||b.waiting-a.waiting||b.time-a.time)
}
const titles={setup:'新建公司',monthly:'月度算薪',change:'薪资规则'}
function Deck({items,open,onFocus}){
  const [current,select]=useState(null)
  const drag=useRef(null),lastWheel=useRef(0),skipClick=useRef(false)
  const slots=wheelSlots(items,current)
  const active=slots.find(s=>!s.offset)?.task
  useEffect(()=>onFocus(active),[active?.id,active?.agent,active?.done,onFocus])
  function move(n){
    const index=items.indexOf(active)
    select(items[(index+n+items.length)%items.length].id)
  }
  if(!active)return null
  return <div className="rx-deck" tabIndex={0} role="region" aria-label="项目卡片，使用上下方向键切换"
    onKeyDown={e=>{if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();move(e.key==='ArrowDown'?1:-1)}}}
    onWheel={e=>{if(Math.abs(e.deltaY)>5 && Date.now()-lastWheel.current>260){lastWheel.current=Date.now();move(Math.sign(e.deltaY))}}}
    onPointerDown={e=>{skipClick.current=false;drag.current=e.clientY;e.target.setPointerCapture(e.pointerId)}}
    onPointerMove={e=>{if(drag.current!==null && Math.abs(e.clientY-drag.current)>38){
      move(e.clientY<drag.current?1:-1);skipClick.current=true;drag.current=e.clientY
    }}} onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null}>
    {slots.map(({task:t,offset:o})=><button key={t.id} data-center={!o} className="rx-card"
      style={{'--align':o>0?'flex-end':'flex-start','--pos':o,'--dist':Math.abs(o),zIndex:5-Math.abs(o)}} onClick={e=>{
        if(e.detail&&skipClick.current)return
        if(o)select(t.id);else open(t.flow,t.client,t.period)
      }}>
      <span className="rx-title"><strong>{t.client.name}</strong> {t.period}
        {o?<em>{t.label}</em>:<><span>{titles[t.flow]}</span><Icon name="arrow"/></>}</span>
      {!o && <>
        <span className="rx-stage"><em>{t.label}</em>{people[t.agent][1]}</span>
        <span className="rx-progress">{Array.from({length:t.total},(_,i)=><i key={i} data-complete={i<t.level}/>)}</span>
        <span className="rx-detail"><Icon name="folder"/>{t.detail}</span>
      </>}
    </button>)}
  </div>
}

function ProjectLink({agent}){
  const line=useRef(null)
  const [route,draw]=useState('')
  useLayoutEffect(()=>{
    const root=line.current.parentElement
    const worker=root.querySelector('[data-lit=true]')
    const card=root.querySelector('[data-center=true]')
    if(!worker||!card){draw('');return}
    const observer=new ResizeObserver(()=>{
      const origin=root.getBoundingClientRect()
      const a=worker.getBoundingClientRect(),b=card.getBoundingClientRect()
      const x=a.left+a.width/2-origin.left,y=a.top-origin.top
      const end=b.left-origin.left,ey=b.top+b.height/2-origin.top
      const gap=root.querySelector('.rx-agents').getBoundingClientRect().right-origin.left
      draw('M'+x+' '+y+'q0 -10 14 -10H'+gap+'C'+(gap+36)+' '+(y-10)+' '+(end-40)+' '+ey+' '+end+' '+ey)
    })
    for(const node of [root,worker,card])observer.observe(node)
    return ()=>observer.disconnect()
  },[agent])
  return <svg ref={line} className="rx-connect" aria-hidden="true">{route&&<>
    <path d={route} fill="none" stroke="currentColor" opacity=".6" strokeWidth="1.3"/>
    <circle r="3" fill="currentColor"><animateMotion dur="2.6s" repeatCount="indefinite" path={route}/></circle>
  </>}</svg>
}

function Wordmark(){
  const ref=useRef(null)
  useEffect(()=>{ref.current.replaceChildren(document.querySelector('template').content.cloneNode(true))},[])
  return <span className="rx-word" ref={ref}/>
}

export default function RaceHome({board,events,chat,showTab}){
  const [query,search]=useState(''),[mode,filter]=useState(''),[focus,highlight]=useState('')
  const [hover,look]=useState('')
  const all=projects(board,events)
  const recent=all.filter(t=>t.label==='已暂停'||Date.now()-t.time<day)
  const q=query.trim().toLowerCase()
  const items=(q ? all : recent).filter(t=>(!mode||t[mode])&&t.client.name.toLowerCase().includes(q))
  const launch=(flow,client,period)=>chat(flow,client,period)
  return <main className="rx-home" id="officeHome">
    <ProjectLink agent={items.length && !focus?.done && focus?.agent}/>
    <section className="rx-agents">
      <button className="rx-lan" onClick={()=>chat()} onPointerEnter={e=>{if(e.pointerType!=='touch')look('lan')}} onPointerLeave={()=>look('')} onBlur={()=>look('')} onFocus={e=>{if(e.target.matches(':focus-visible'))look('lan')}}>
        <Wordmark/><h1>阿岚</h1>
        <Portrait id="lan" pose={hover==='lan'?'talk':recent.some(t=>!t.done)?'work':'idle'}/>
        <span className="rx-enter">与阿岚对话<Icon name="send"/></span>
      </button>
      {['wen','gui','cai','shen'].map(id=>{
        const task=(items.find(t=>t.id===focus?.id && t.agent===id&&!t.done))||recent.find(t=>t.agent===id&&!t.done)
        const focused=items.length>0&&focus?.agent===id&&!focus.done
        return <button key={id} className="rx-staff" data-acting={!!task} data-lit={focused} onPointerEnter={e=>{if(e.pointerType!=='touch')look(id)}} onPointerLeave={()=>look('')} onBlur={()=>look('')} onFocus={e=>{if(e.target.matches(':focus-visible'))look(id)}}
          onClick={()=>task?launch(task.flow,task.client,task.period):chat({wen:'setup',gui:'change',cai:'monthly',shen:'monthly'}[id])}>
          <span>{task?task.client.name+' · '+task.label:'空闲'}</span>
          <Portrait id={id} pose={hover===id?'talk':task?'work':'idle'}/><strong>{people[id][1]}</strong>
        </button>
      })}
    </section>
    <section className="rx-projects">
      <div><h2>项目进度<small className="rx-period">{board.month}</small></h2>{recent.length}
        {[['waiting','待确认'],['done','最近完成']].map(([key,title])=><button key={key} aria-pressed={mode===key} onClick={()=>filter(mode===key?'':key)}>{title} {recent.filter(t=>t[key]).length}</button>)}
      </div>
      <label><Icon name="search"/>
        <input type="search" placeholder="检索公司" value={query} onChange={e=>search(e.target.value)}/></label>
      {items.length ? <Deck items={items} open={launch} onFocus={highlight}/> :
        <div className="rx-empty">
          <h3>{q?'未找到匹配项目':mode?'暂无此类项目':all.length?'暂无近期项目':'开始第一项委托'}</h3>
          {q||mode||all.length ? <button onClick={()=>showTab(mode==='waiting'?'todos':'clients')}>{mode==='waiting'?'查看全部待办':'打开客户中心'}<Icon name="arrow"/></button> :
            <button onClick={()=>chat('setup')}>请阿岚新建公司 <Icon name="arrow"/></button>}
        </div>}
    </section>
  </main>
}
