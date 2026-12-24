import Album from './Album.jsx'
import {Preferences, Appearance} from './PersonalSettings.jsx'
import './styles/badges.css'
import SpaceDock,{changeSpace} from './SpaceDock.jsx'
import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {service} from './raceApi.js'
import Icon from './Icon.jsx'
import RaceBoard,{ReviewFlight} from './RaceBoard.jsx'
import RaceChat from './RaceChat.jsx'
import RaceHome, {Portrait} from './RaceHome.jsx'

const roles = {clerk:'业务员', manager:'业务经理'}
const storage = 'nexus.race.session'
const logo = <img className="rx-logo" src="./Nexus-AI-nav.svg" alt="Nexus-AI"/>
const labels = {
  'client.created':'客户已建档', 'gui.draft':'规则草稿已保存', 'gui.sent':'草稿已提交',
  'gui.submitted':'规则待审核', 'gui.returned':'规则已退回', 'gui.published':'规则已发布',
  'lan.started':'月度算薪已开始', 'wen.document':'制度已接收', 'wen.recognized':'客户照片已识别',
  'wen.updated':'资料有更新', 'wen.reconciled':'资料待核实', 'shen.confirmed':'资料已确认',
  'shen.audited':'复核完成，待归档', 'cai.calculated':'已核算', archived:'已归档',
  'correction.started':'已创建修订版', 'template.confirmed':'模板已确认', 'batch.pause':'已暂停', 'batch.resume':'已恢复'
}
function Login({onLogin,initialRole,error}) {
  const [role, setRole] = useState(initialRole)
  const [busy,setBusy] = useState(false)
  const [issue,setIssue] = useState(error)
  async function submit(e) {
    e.preventDefault()
    const token = e.currentTarget.elements.code.value.trim()
    setBusy(true)
    try {
      const user = await service(token).api('/me')
      if (user.role !== role) throw new Error('授权码与当前身份不符，请选择对应的登录入口。')
      onLogin(token,user)
    } catch (e) { setIssue(e.message); setBusy(false) }
  }
  return <main className="rx-login">
    <div>{logo}<Portrait id="lan" pose={role==='manager'?'work':'talk'}/></div>
    <form onSubmit={submit}>
      <nav>{Object.entries(roles).map(([id,label])=><button type="button" key={id} disabled={busy}
        aria-pressed={id===role} onClick={()=>{setRole(id);setIssue('')}}>{label}</button>)}</nav>
      <h1>{role==='manager'?'业务经理审批':'业务员登录'}</h1>
      <label>{roles[role]}授权码<input key={role} type="password" name="code" autoComplete="off" placeholder="输入本机算薪服务的授权码" required/></label>
      {issue && <p role="alert">{issue}</p>}
      <button className="rx-primary" disabled={busy}>{busy?'正在验证…':role==='manager'?'进入审批中心':'进入数字员工办公室'}<Icon name="arrow"/></button>
    </form>
  </main>
}

const previewEmployees=import.meta.env.NEXUS_TEAM_PREVIEW && new URLSearchParams(location.search).get('view')==='employees'
const previewStaff=import.meta.env.NEXUS_TEAM_PREVIEW && new URLSearchParams(location.search).get('view')==='staff'
function LocalPreview(){
  const [role,choose]=useState(previewStaff?'manager':'clerk')
  const [user,setUser]=useState(null)
  const [error,setError]=useState('')
  const [retry,reload]=useState(0)
  const client=useMemo(()=>service(role),[role])
  const sessions=useRef(new Map())
  useEffect(()=>{
    let cancelled=false
    client.api('/me').then(value=>{
      if(value.role!==role)throw Error('演示账号与所选身份不一致')
      if(!cancelled)setUser(value)
    }).catch(e=>{if(!cancelled)setError(e.message)})
    return ()=>{cancelled=true}
  },[client,retry,role])
  if(error)return <button className="rx-issue" onClick={()=>{setError('');reload(n=>n+1)}}>{error} · 重试</button>
  if(!user)return <div className="rx-loading">正在打开{roles[role]}工作区…</div>
  return <Office key={role} user={user} {...client} demo sessionsRef={role==='clerk'?sessions:null}
    logout={next=>{setUser(null);choose(next)}}/>
}

export default function RaceApp(){
  return <Appearance>{import.meta.env.NEXUS_LOCAL_DEMO ? <LocalPreview/> : <AccountLogin/>}</Appearance>
}

function AccountLogin(){
  const [token,setToken]=useState(()=>sessionStorage.getItem(storage))
  const [user,setUser]=useState(null)
  const [issue,setIssue]=useState('')
  const [role,setRole]=useState('clerk')
  const logout=useCallback((next='clerk',reason='')=>{
    sessionStorage.removeItem(storage)
    setRole(next);setToken(null);setUser(null);setIssue(reason)
  },[])
  const client=useMemo(()=>service(token,()=>logout('clerk','授权已失效，请重新登录。')),[token,logout])
  useEffect(()=>{
    if(!token || user) return
    let cancelled=false
    client.api('/me').then(value=>{if(!cancelled)setUser(value)}).catch(e=>{if(!cancelled)logout('clerk',e.message)})
    return ()=>{cancelled=true}
  },[token,user,client,logout])
  if(!token) return <Login initialRole={role} error={issue} onLogin={(key,actor)=>{
    sessionStorage.setItem(storage,key);setUser(actor);setToken(key)
  }}/>
  return user ? <Office {...client} user={user} logout={logout}/> : <div className="rx-loading">正在验证身份…</div>
}

function Office({api,download,trace,user,logout,demo,sessionsRef}){
  const album=useRef(null)
  const manager=user.role==='manager'
  const [view,setView]=useState(manager?'board':'home')
  const [tab,setTab]=useState(manager?(previewStaff?'staff':'todos'):'board')
  const [month,setMonth]=useState(()=>previewEmployees?'2026-08':sessionStorage.getItem('nexus.month')||'2026-08')
  const [data,setData]=useState(null)
  const [menu,setMenu]=useState('')
  const [focus,setFocus]=useState(null)
  const [issue,setIssue]=useState('')
  const [session,setSession]=useState(null)
  const [busy,setBusy]=useState(false)
  const [drawer,setDrawer]=useState(null)
  const [boardOpened,setBoardOpened]=useState(manager)
  const [updated,setUpdated]=useState(0)
  const [boardReturn,setBoardReturn]=useState(null)
  const [delivery,setDelivery]=useState(null)
  const channel=useRef(null)
  const seq=useRef(0)
  const ruleIndex=useRef(new Map())
  const localSessions=useRef(new Map())
  const sessions=sessionsRef || localSessions
  const refresh=useCallback(async()=>{
    const key=++seq.current
    try {
      const board=await api('/workbench?month='+month)
      const events=[]
      let page
      do {
        page=await api('/notifications?after='+(events.at(-1)?.seq||0))
        events.push(...page)
      } while(page.length===200)
      // Notifications carry a target ID, but rule months live on the corresponding version.
      if(!manager){
        const missing=new Map()
        for(const e of events){
          if(!e.action.startsWith('gui.')||ruleIndex.current.has(e.target))continue
          if(!missing.has(e.client))missing.set(e.client,new Set())
          missing.get(e.client).add(['gui.draft','gui.sent'].includes(e.action)?'drafts':'rules')
        }
        const paths=[...missing].flatMap(([id,types])=>[...types].map(type=>'/clients/'+id+'/'+type))
        for(let i=0;i<paths.length;i+=4){
          const lists=await Promise.all(paths.slice(i,i+4).map(path=>api(path)))
          for(const row of lists.flat())ruleIndex.current.set(row.id,{month:row.month,first:!row.base_version})
        }
        for(const event of events)Object.assign(event,ruleIndex.current.get(event.target))
      }
      if(key===seq.current){setData({board,events:events.reverse(),synced:Date.now()});setIssue('')}
    }catch(error){if(key===seq.current)setIssue(error.message)}
  },[api,month])
  useEffect(()=>{
    sessionStorage.setItem('nexus.month',month)
    refresh()
    const poll=()=>{if(!document.hidden)refresh()}
    // Broadcast only an invalidation signal, never payroll data or credentials.
    const timer=setInterval(poll,30000)
    let bus
    try {
      bus=new BroadcastChannel('nexus.rule-review')
      channel.current=bus
      bus.onmessage=()=>refresh()
    } catch { /* Focus and polling remain available. */ }
    window.addEventListener('focus',poll)
    return ()=>{++seq.current;bus?.close();channel.current=null;clearInterval(timer);window.removeEventListener('focus',poll)}
  },[refresh,month])
  function notifyReview(){channel.current?.postMessage('refresh')}
  const land=useCallback(receipt=>{
    setBoardOpened(true);setTab(receipt.archive?'payroll':'todos');setMenu('')
    if(receipt.archive)setMonth(receipt.month)
    setFocus(receipt.archive?{archived:receipt.id}:{submitted:receipt.id});setView('board')
  },[])
  const finishFlight=useCallback(()=>setDelivery(null),[])
  function deliverRule(receipt){
    setBoardReturn(session)
    setDelivery(receipt)
  }
  function showTab(next,target=null){
    setBoardOpened(true);setFocus(target);setTab(next);setView('board');setMenu('');refresh()
  }
  function home(){if(!busy){setMenu('');setView(manager?'board':'home');refresh()}}
  function chat(flow='lan',client=null,period=month,context=null){
    if(manager||busy)return
    const id=[period,client?.id,flow].join('/')
    const current=sessions.current.get(id) || {id,key:crypto.randomUUID(),flow,initialFlow:flow,clientAtStart:!!client,month:period,client,state:{},entries:[]}
    sessions.current.set(id,current)
    current.client=client
    current.context=context
    current.origin=view;setSession(current);if(view!=='board')setMonth(period);setMenu('');setView('chat')
  }
  function saveSession(record){
    setUpdated(n=>n+1)
    if(record.client || record.flow!==record.initialFlow){
      sessions.current.delete(record.id)
      record.id=[record.month,record.client?.id,record.flow].join('/')
      sessions.current.set(record.id,record)
    }
  }
  const board=data?.board.month===month?data.board:null
  const peopleLanding=useRef(previewEmployees && !manager)
  useEffect(()=>{
    if(!board || !peopleLanding.current)return
    peopleLanding.current=false
    const client=board.clients.find(c=>c.name==='星洲酒店集团' && c.task?.batch)
    if(client)showTab('clients',{client:client.id,section:'batches',batch:client.task.batch,people:true})
  },[board])
  function toggleSpace(){
    if(view!=='board'){
      changeSpace(()=>{
        setBoardReturn(view==='chat'?session:null)
        setBoardOpened(true);setView('board');setMenu('');refresh()
      },view==='chat' && session.origin==='board')
      return
    }
    const client=drawer && board.clients.find(c=>c.id===drawer.clientId)
    const node=drawer?.node
    const rule=node?.querySelector('[data-rule][open],.rv-library [data-rule],.rb-review-head')
    const batch=node?.querySelector('[data-batch]:has(>button[aria-expanded=true])')
    const monthly=!!batch || !!node?.querySelector('.rb-switch button:nth-child(2)[aria-pressed=true]')
    const period=batch?.dataset.month||rule?.dataset.month||month
    const archived=batch?.dataset.status==='archived'
    const resume=boardReturn && !client && boardReturn.month===period
    changeSpace(()=>{
      if(busy || resume){
        setMenu('');setView('chat')
        session.origin='board'
      }else if(client){
        const flow=monthly?'monthly':client.version||rule?.dataset.published==='true'?'change':'setup'
        chat(flow,client,period,{archived,batch:batch?.dataset.batch,rule:rule?.dataset.rule})
      }else chat()
    })
  }
  function back(){
    if(session.origin==='board')toggleSpace()
    else home()
  }
  const pending=new Set(board?.todos.filter(t=>t.action==='pending').map(t=>t.target))
  const notices=(data?.events||[]).filter(e=>manager ? e.action==='gui.submitted' && pending.has(e.target) :
    ['gui.published','gui.returned','shen.audited','wen.reconciled','batch.return'].includes(e.action))
  const unread=notices.filter(e=>e.unread).length
  async function openEvent(item){
    try{
      if(item.unread)await api('/notifications/'+item.seq+'/read',{})
      if(manager)return showTab('todos',item)
      const client=board.clients.find(c=>c.id===item.client)
      if (!client) return showTab('todos')
      const rules=item.action.startsWith('gui.')
      showTab(rules?'clients':'payroll',{...item,batch:!rules})
    }catch(e){setIssue(e.message)}
  }
  function openBadges(){
    const route=next=>manager ? showTab('todos') : showTab(next)
    const start=flow=>{
      if(manager)return route('todos')
      if(flow==='batch')return route('payroll')
      chat(flow)
    }
    album.current?.(4,{
      personal:true,
      page:view==='chat'?'desk':view,
      sales:()=>!manager,
      enter:index=>start(['setup','change','monthly','monthly','lan'][index]),
      start,
      visit:(page,code,detail)=>detail && !manager
        ? showTab('clients',{guide:detail})
        : route(['board','todos','payroll'].includes(page)?page:'clients')
    })
  }
  function changeMonth(e){
    const field=e.currentTarget
    if(!busy && field.value && field.validity.valid){
      setFocus(null);setBoardReturn(null);setMonth(field.value)
    }
  }
  const roleSwitch=<button className="rx-switch" aria-label="切换身份" title={user.name+' · 切换身份'} disabled={busy}
    aria-expanded={menu==='switch'} onClick={()=>setMenu('switch')}><b translate="no">{user.name[0]}</b><span>切换身份</span><Icon name="switch-role" size={17}/></button>
  return <div className="rx-shell" onKeyDown={e=>{
    if(delivery||e.key!=='Escape'||e.nativeEvent.isComposing||e.target.closest('dialog'))return
    if(menu)setMenu('')
    else if(view==='chat' && (!busy||session.origin==='board'))back()
  }}>
    <header className="rx-bar">
      {view==='chat' && <button className="rx-office-back" disabled={busy} onClick={home}><Icon name="back"/>返回办公室</button>}
      <button disabled={busy} className="rx-brand" aria-label="员工工牌与流程指南" title="员工工牌与流程指南" onClick={openBadges}>{logo}</button>
      {view!=='chat' && <span>{manager?user.name:'薪酬事务所'}</span>}
      <nav>
        <button aria-label="消息通知" className="rx-bell" disabled={busy} onClick={()=>{setMenu('bell');refresh()}}>
          <Icon name="bell"/>
          {unread>0 && <b>{unread}</b>}
        </button>
      </nav>
    </header>
    {menu && <><div className="rx-shade" onClick={()=>setMenu('')}/><aside className="rx-menu" data-left={menu!=='bell'} data-menu={menu}>
      {menu==='settings'?<Preferences/>:menu==='switch'?<>
        <strong>{user.name} · {roles[user.role]}</strong>
        <button onClick={()=>logout(manager?'clerk':'manager')}>切换到{manager?'业务员':'业务经理'}{!demo&&'登录'}</button>
        {!demo && <button onClick={()=>logout(user.role)}>退出登录</button>}
      </>:<>
        <strong>消息通知</strong>
        {!notices.length && <p>暂无业务通知</p>}
        {notices.map(item=><button key={item.seq} disabled={!board} onClick={()=>openEvent(item)}>
          {item.unread ? '● ' : ''}{item.name} · {labels[item.action]}<small>{new Date(item.at).toLocaleString('zh-CN')}</small>
        </button>)}
      </>}
    </aside></>}
    <Album album={album}/>
    {issue && <button className="rx-issue"  onClick={refresh}>{issue} · 重试</button>}
    {!board ? <div className="rx-loading">正在读取月度进度…</div> : <>
      {view==='home' && <RaceHome {...{board,chat,events:data.events,showTab}}/>}
      {session && view!=='home' && <div className="rx-space" hidden={view!=='chat'}>
        <RaceChat {...{notifyReview,deliverRule}} events={data.events} changePeriod={period=>{
          if(busy)return
          setBoardReturn(null)
          chat('change',session.client,period)
        }} openPeriods={()=>{setBoardReturn(session);showTab('payroll')}} key={session.key} active={view==='chat'} {...{session,board,api,trace,download,refresh,saveSession,setBusy,busy}}/>
      </div>}
      {boardOpened && <div className="rx-space" hidden={view!=='board'}>
        <RaceBoard newCompany={()=>changeSpace(()=>chat('setup'))}
          editRules={(client,period,rule)=>changeSpace(()=>chat('change',client,period,{rule}))}
          askEmployee={(client,b,employee)=>changeSpace(()=>chat('monthly',client,b.month,{employee,batch:b.id,archived:b.status==='archived',payrollPrompt:'核对 '+employee+' 的工资明细'}))}
          startMonthly={client=>changeSpace(()=>chat('monthly',client,month,
          {payrollPrompt:client.task?'查看核算进度':'发起算薪'}))} {...{notifyReview,user,board,api,download,month,refresh,tab,roleSwitch,setDrawer,updated,busy,changeMonth}}
          settings={()=>setMenu('settings')} settingsOpen={menu==='settings'}
          events={data.events} synced={data.synced} active={view==='board'} setTab={showTab} focusTarget={focus}/>
      </div>}
      {delivery && <ReviewFlight receipt={delivery} land={land} finish={finishFlight}/>}
      {!manager && <SpaceDock board={view==='board'} host={drawer?.node} onSwitch={toggleSpace}
        working={busy} attention={view==='board' && (unread>0 || !!board.todos.length)}/>}
    </>}
  </div>
}
