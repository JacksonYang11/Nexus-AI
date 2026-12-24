import {useEffect,useRef,useState} from 'react'
import Icon from './Icon.jsx'
import {staffSummary} from './staffSummary.js'
import './staffBoard.css'

const previewEmployees=import.meta.env.NEXUS_TEAM_PREVIEW?['林悦']:[]
const states={images:'待上传客户照片',tables:'待导入月表',review:'待核实资料',confirmed:'待算薪',
  audited:'待归档',archived:'已归档',paused:'已暂停',pending:'待审核',returned:'已退回',published:'已发布'}
const date=value=>value?new Date(value).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'—'

// Illustration choices for local sample profiles. No inference for other accounts.
function Badge({name}){
  const style=import.meta.env.NEXUS_TEAM_PREVIEW?({'张玲':'bob','周凯':'tie','林悦':'bob'})[name]:null
  return <svg className="company-mark" viewBox="0 0 190 164" aria-hidden="true" fill="none"
    stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">
    <path fill="var(--nx-panel)" stroke="none" d="M70 48Q68 19 95 19t25 29l-6 18-19 16-19-16z"/>
    <path opacity=".32" strokeDasharray="1 5" d="M38 122a65 65 0 1 1 114 0"/>
    <path d="M74 48q1 32 21 34 20-2 21-34M83 77v11l12 12 12-12V77"/>
    {style==='bob'?<path d="M74 55Q63 57 67 39Q69 18 93 17q29-2 31 29l4 29-16 5m-34 0-15-5 4-36m6 13q18-2 28-19 2 10 15 17"/>:
      <path d="M74 54Q60 17 87 21q16-13 34 4l-4 30-8-17Q93 50 78 43l-4 11m-1-1q-8-4-2 10l6 4m40-14q8-4 2 10l-6 4"/>}
    <path d="M83 86 47 102q-9 4-11 17l-3 21m74-54 36 16q9 4 11 17l3 21M72 92l-9 15 12 2-5 7 18 25m30-49 9 15-12 2 5 7-18 25M77 90l18 52 18-52"/>
    {style==='tie'?<path d="m88 99 7 9 7-9m-9 8-3 18m7-18 3 18"/>:
      <path d="m78 89 17 21 17-21m-17 21v9m-8 0h16v20H87zm5 5h6m-6 5h6" stroke="var(--reflection)"/>}
    <path opacity=".6" d="M33 140h124m-115 5h106m-93 5h80m-11-28h16"/>
  </svg>
}

// Read only version metadata. Fetch again only for companies with a new review event.
function useReviews(api,board,events){
  const cache=useRef(new Map())
  const [state,set]=useState({}),[attempt,retry]=useState(0)
  const keys=new Map(board.clients.map(c=>[c.id,0]))
  for(const e of events)if(keys.has(e.client)&&/^gui\.(submitted|published|returned)$/.test(e.action))
    keys.set(e.client,Math.max(keys.get(e.client),e.seq))
  const signature=JSON.stringify([...keys])
  useEffect(()=>{
    let stale=false
    const all=JSON.parse(signature)
    async function load(){
      const missing=all.filter(([id,seq])=>cache.current.get(id)?.seq!==seq)
      for(let i=0;i<missing.length&&!stale;i+=4)await Promise.all(missing.slice(i,i+4).map(async([id,seq])=>{
        const rows=await api('/clients/'+id+'/rules')
        if(!stale)cache.current.set(id,{seq,rows:rows.map(({id,author,status,month,updated,comment,approver})=>
          ({id,author,status,month,updated,comment,approver}))})
      }))
      if(!stale)set({signature,data:new Map(all.map(([id])=>[id,cache.current.get(id).rows]))})
    }
    load().catch(()=>{if(!stale)set({signature,error:true})})
    return ()=>{stale=true}
  },[signature,api,attempt])
  return {...(state.signature===signature?state:{}),retry:()=>{set({});retry(n=>n+1)}}
}

export default function StaffBoard({api,board,events,month,changeMonth,setTab}){
  const [query,search]=useState(''),[selected,select]=useState(null),[reviews,switchView]=useState(false)
  const [all,showAll]=useState(false)
  const {data,error,retry}=useReviews(api,board,events)
  const find=query.trim().toLowerCase()
  const list=staffSummary(board,events,data||new Map(),previewEmployees).filter(p=>[p.name,...p.clients.map(c=>c.name),...p.reviews.map(r=>r.company)]
    .some(s=>s.toLowerCase().includes(find)))
  const person=list.find(p=>p.name===selected)
  const detail=useRef(null)
  function togglePerson(name){
    select(selected===name?null:name)
    switchView(false)
    showAll(false)
  }
  useEffect(()=>{
    const panel=detail.current
    if(!panel||!selected)return
    const room=panel.parentElement
    const gap=panel.getBoundingClientRect().top-room.getBoundingClientRect().top
    if(gap>room.clientHeight-220)room.scrollBy({top:gap-100,
      behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
  },[selected])
  const records=all?person?.reviews:person?.monthly
  return <div className="rb-directory staff-board">
    <div className="rb-head"><h1>员工管理</h1>
      <label className="rb-picker">工资所属月<Icon name="calendar"/>
        <input type="month" min="2000-01" max="2099-12" value={month} onChange={changeMonth}/></label>
    </div>
    <div className="rb-toolbar">
      <h3>业务员　{list.length}</h3>
      <label className="rb-search"><Icon name="search"/><input type="search" value={query} onChange={e=>{search(e.target.value);select(null)}}
        aria-label="搜索员工或公司" placeholder="搜索员工或公司"/></label>
    </div>
    <div className="staff-cards">
      {list.map(p=><div className="company-card" key={p.name}>
        <button className="company-open" aria-expanded={person===p} aria-controls={person===p?"staff-detail":undefined} onClick={()=>togglePerson(p.name)}>
          <Badge name={p.name}/>
          <b translate="no">{p.name}</b>
          <span>负责公司　{p.clients.length}</span>
          <div className="staff-load">
            <span>算薪已归档<strong>{p.completed}</strong></span>
            <span>算薪中<strong>{p.open}</strong></span>
            <span>规则送审<strong>{data?p.monthly.length:'—'}</strong></span>
          </div>
          <div className="staff-watch"><span>待核实项目　{p.issues}</span><span>待审核　{data?p.monthly.filter(r=>r.status==='pending').length:'—'}</span></div>
        </button>
      </div>)}
    </div>
    {error&&<p role="alert">送审记录读取失败 <button onClick={retry}>重试</button></p>}
    {!list.length?<div className="rb-empty">{find?'未找到匹配的员工':'暂无员工记录'}</div>:
    person&&<section key={person.name} ref={detail} id="staff-detail" className="staff-detail">
      <div className="rb-toolbar"><h3 translate="no">{person.name}</h3>
        <div className="rb-switch">
          <button aria-pressed={!reviews} onClick={()=>switchView(false)}>负责公司</button>
          <button aria-pressed={reviews} onClick={()=>switchView(true)}>送审记录</button>
        </div>
        {reviews&&<button className="staff-period" aria-pressed={all} onClick={()=>showAll(!all)}>{all?'全部月份':month+' 生效'}<Icon name="switch-role" size={16}/></button>}
      </div>
      <div className="staff-scroll" data-reviews={reviews}>
      {!reviews&&!person.clients.length?<p>暂未分配公司</p>:!reviews?<table>
        <thead><tr><th>客户公司</th><th>规则状态</th><th>算薪进度</th><th>待核实项目</th><th>经办 / 归档人</th></tr></thead>
        <tbody>{person.clients.map(c=><tr key={c.id}>
          <td translate="no">{c.name}</td><td>{c.version?'规则已生效':'规则待发布'}</td>
          <td>{states[c.task?.status]||'未发起'}</td><td>{c.task?.issues?.length?<details><summary>{c.task.issues.length} 项待核实</summary>
            {c.task.issues.map((issue,i)=><p key={i}>{issue}</p>)}</details>:'—'}</td>
          <td><small>经办 / 归档人</small><span translate="no">{c.handler||'—'}</span></td>
        </tr>)}</tbody>
      </table>:!data?<p>{error?'—':'正在读取…'}</p>:!records.length?<p>尚无送审记录</p>:
        <table><thead><tr><th>客户公司</th><th>规则生效月</th><th>提交时间</th><th>审核结果</th><th>审核人 / 意见</th></tr></thead>
          <tbody>{records.map(r=><tr key={r.id}>
            <td translate="no">{r.company}</td><td><small>规则生效月</small>{r.month}</td><td><small>提交时间</small>{date(r.submitted)}</td>
            <td>{r.status==='pending'&&board.todos.some(t=>t.target===r.id)?
              <button className="staff-review" onClick={()=>setTab('todos',board.todos.find(t=>t.target===r.id))}>待审核<Icon name="arrow" size={16}/></button>:states[r.status]}</td>
            <td>{r.approver?<><span translate="no">{r.approver} · {date(r.updated)}</span>{r.comment&&<p>{r.comment}</p>}</>:'—'}</td>
          </tr>)}</tbody>
        </table>}
      </div>
    </section>}
  </div>
}
