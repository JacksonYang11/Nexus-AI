import {avatar} from './RaceHome.jsx'
import CustomerPeople,{money} from './CustomerPeople.jsx'
import {CustomerFile} from './CustomerFiles.jsx'
import './customerFiles.css'
import StaffBoard from './StaffBoard.jsx'
import CompanyMark from './CompanyMark.jsx'
import {companyScale} from './companyScale.js'
import './raceBoard.css'
import { Component, useEffect, useLayoutEffect, useRef, useState } from 'react'
import NavIcon from './pages/NavIcon.jsx'
import Icon from './Icon.jsx'
import {VersionShelf} from './RuleVersions.jsx'
import RulePanels from './RulePanels.jsx'
import CompanyLog from './CompanyLog.jsx'
import {overview} from './officeOverview.js'
import PayrollOverview from './PayrollOverview.jsx'

const pages = { board: '智能看板', clients: '客户中心', payroll: '薪资核算', todos: '待办中心' }
const operationLabels={draft:'草稿待核对',pending:'待经理审批',returned:'退回修改',setup:'待建规则'}
const labels = {
  images:'待上传客户照片', tables:'待导入月表', review:'待核实资料', confirmed:'待算薪', audited:'待归档',
  archived:'已归档', paused:'已暂停', pending:'待审核', returned:'已退回', published:'已发布', draft:'草稿',
}
const stamp = date => new Date(date).toLocaleString('zh-CN', { dateStyle:'short', timeStyle:'short', hour12:false })
const reference = id => id?.slice(-6).toUpperCase()
const stages = ['images','tables','review','confirmed','audited','archived']
const files = { roster:'员工主数据', attendance:'考勤', deductions:'扣款', meals:'用餐', metrics:'月度指标' }

function Status({value}) {
  return <span className="rb-status" data-status={value}>{labels[value] || '未发起算薪'}</span>
}

function Resource({load, children, updated}) {
  const [result, set] = useState(null)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let current = true
    load().then(data => current && set({data}), error => current && set({error}))
    return () => { current = false }
  }, [attempt,updated])
  if (!result) return <p role="status">正在读取…</p>
  if (result.error) return <p role="alert">{result.error.message} <button onClick={()=>retry(attempt+1)}>重试</button></p>
  return children(result.data)
}

function RuleText({rule, base, api, download, hasHeader=false, hideChanges=false}) {
  return <>
    {!hasHeader && <p className="rp-author">{rule.author} · {stamp(rule.updated)}</p>}
    {rule.comment && <p>{rule.approver} · 审批意见　{rule.comment}</p>}
    <RulePanels {...{rule,base,api,download,hideChanges}}/>
  </>
}

// The manager signs off on the submitted version directly, outside the agent conversation.
function Approval({rule,client,api,notifyReview,refresh,onDone,busy,setBusy}) {
  const [action,choose]=useState(null)
  const [comment,edit]=useState('')
  const [error,setError]=useState('')
  const approve=action==='publish'
  const controls=useRef(null)
  useEffect(()=>{
    if(action)controls.current.scrollIntoView({block:'nearest'})
  },[action])
  async function commit() {
    if(busy || !action || (!approve && !comment.trim()))return
    setBusy(true)
    setError('')
    try {
      const updated=await api('/clients/'+client.id+'/rules/'+rule.id+'/decision',{
        approve, comment:approve?'批准并发布':comment.trim()
      })
      notifyReview()
      onDone(updated)
      await refresh()
    } catch(e) {setError(e.message)}
    finally {setBusy(false)}
  }
  return <section className="rb-approval" ref={controls} aria-label="审批操作">
    {action && <>
      <strong>确认{approve?'发布':'退回'}「{client.name}」{rule.month} 的规则 {reference(rule.id)}？</strong>
      {!approve && <textarea aria-label="退回原因" autoFocus maxLength={100} rows={2}
        placeholder="请说明需要业务员补充或修改的内容" value={comment} disabled={busy}
        onChange={e=>edit(e.target.value)}/>}
    </>}
    {error && <p role="alert">{error}</p>}
    <div className="rb-buttons">
      {action ? <>
        <button disabled={busy} onClick={()=>{choose(null);edit('');setError('')}}>取消</button>
        <button className="rb-primary" disabled={busy || (!approve && !comment.trim())} onClick={commit}>
          {busy?'正在提交…':approve?'确认发布':'确认退回'}
        </button>
      </> : <>
        <button onClick={()=>choose('return')}>退回</button>
        <button className="rb-primary" onClick={()=>choose('publish')}>批准并发布</button>
      </>}
    </div>
  </section>
}

class BatchBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (this.state.failed) return <p role="alert">
      暂时无法显示本次核算明细。 <button type="button" onClick={()=>this.setState({failed:false})}>重试</button>
    </p>
    return this.props.children
  }
}

function BatchInfo({batch:b,base,download,api,client,askEmployee,guide,showPeople=false}){
  const [opened,open]=useState(showPeople)
  const path=base+'/batches/'+b.id
  const count=b.result?.rows?.length??b.data?.employees?.length
  const input=Object.entries(b.files||{}).map(([kind,key])=>({kind,key,label:files[kind]||kind,path:base+'/files/sheet/'+key,ext:'.xlsx'}))
  Object.keys(b.images||{}).forEach((key,i)=>input.push({key,label:'原图 '+(i+1),path:base+'/files/image/'+key,ext:'.jpg'}))
  const ready=b.result&&['audited','archived'].includes(b.status)
  return <>
    <div className="cf-summary"><span>规则 {reference(b.version)}</span>
      {count>0&&<button aria-label="查看员工明细" onClick={()=>open(true)}><Icon name="person"/>员工明细 · {count} 人<Icon name="arrow"/></button>}</div>
    {b.reason&&<p>更正原因　{b.reason}</p>}
    {b.archived_at&&<small>{b.archived_by} 归档于 {stamp(b.archived_at)}</small>}
    {b.status==='review'&&b.issues?.length>0&&<p>{b.issues.join('\n')}</p>}
    <section className="cf-group"><h4><Icon name="folder"/>上传资料</h4>
      {!input.length&&<p>等待导入</p>}
      <div className="cf-list">{input.map(({kind,label,key,path,ext})=><CustomerFile key={path} highlight={!!kind&&kind===guide} {...{api,download,label,path}} filename={label+ext}/>)}</div>
    </section>
    <section className="cf-group cf-output"><h4><Icon name="document"/>产出文件</h4>
      {b.result?<div className="cf-total">应发合计<strong>{money(b.result.total)}</strong></div>:<p>尚未生成工资表</p>}
      {ready&&<div className="cf-list">{[['salary','工资明细'],['meals','季度餐补']].map(([kind,label])=>
        <CustomerFile key={kind} highlight={guide==='salary'&&kind==='salary'} {...{api,download,label}} path={path+'/export/'+kind} filename={b.month+label+'.xlsx'}/>)}</div>}
    </section>
    {opened&&count>0&&<CustomerPeople client={client} batch={b} close={()=>open(false)}
      ask={employee=>{open(false);askEmployee(client,b,employee)}}/>}
  </>
}

function CompanyFile({client, tab, month, startMonthly, editRules, askEmployee, busy, api, download, updated, synced, selection}) {
  const base = '/clients/'+client.id
  const [batchId, setBatch] = useState(selection.batch || client.task?.batch)
  const [section, setSection] = useState(selection.section || (tab==='clients'?'rules':'batches'))
  return <>
    <div className="rb-switch">
      <button aria-pressed={section==='rules'} onClick={()=>setSection('rules')}>规则与依据</button>
      <button aria-pressed={section==='batches'} onClick={()=>setSection('batches')}>月度资料与核算</button>
      <button className="rp-track" aria-pressed={section==='log'} onClick={()=>setSection('log')}><Icon name="handoff" size={17}/>跟踪日志</button>
    </div>
    {section==='batches'&&client.task?.status!=='archived'&&
      <div className="mp-start">
        <span>{month} · {client.version?'当月规则已生效':'请先发布当月适用的规则'}</span>
        <button disabled={busy||!client.version} onClick={()=>startMonthly(client)}>
          <Icon name="payroll"/>{client.task?'继续算薪':'发起算薪'}<Icon name="arrow"/>
        </button>
      </div>}
    {section==='log'?<Resource key="log" updated={synced+'-'+updated} load={()=>api(base+'/tracking')}>
      {rows=><CompanyLog rows={rows}/>}
    </Resource>:section==='rules' ? <Resource updated={synced+"-"+updated} key="rules" load={()=>Promise.all([api(base+'/rules'),api(base+'/drafts')])}>
      {([rules,drafts])=><VersionShelf {...{rules,drafts,month,busy}} editRules={(period,id)=>editRules(client,period,id)} focus={selection.draft}>
        {(rule,hideChanges)=><RuleText {...{rule,base,api,download,hideChanges}}/>}
      </VersionShelf>}
    </Resource> : <Resource updated={updated} key="batches" load={()=>api(base+'/batches')}>
        {batches=>batches.length ? batches.map(b=>
          <div className="rb-batch" key={b.id} data-batch={b.id} data-month={b.month} data-status={b.status}>
            <button aria-expanded={batchId===b.id} onClick={()=>setBatch(batchId===b.id?null:b.id)}>
              {b.month}　{reference(b.id)}　<Status value={b.status}/><span><Icon name="chevron"/></span>
            </button>
            {batchId===b.id && <BatchBoundary>
              <Resource updated={updated} load={()=>api(base+'/batches/'+b.id)}>
                {batch=><BatchInfo guide={selection.guide} {...{base,batch,download,api,client,askEmployee}} showPeople={selection.people&&b.id===selection.batch}/>}
              </Resource>
            </BatchBoundary>}
          </div>):<p>尚未导入员工名册和月度资料</p>}
      </Resource>}
  </>
}

function Drawer({selection, close, ...props}) {
  const {client, target} = selection
  const {api, download, user, active, setDrawer, updated} = props
  const dialog = useRef()
  const [busy, setBusy] = useState(false)
  const [done, onDone] = useState(null)
  const scroll=useRef(0)
  useLayoutEffect(()=>{
    if(!active)return
    const node=dialog.current
    node.showModal()
    node.scrollTop=scroll.current
    setDrawer({node,clientId:client.id})
    return ()=>{
      node.close()
      setDrawer(null)
    }
  },[active,client.id,setDrawer])
  const base='/clients/'+client.id
  return <dialog className="rb-drawer" ref={dialog} aria-label={client.name}
    onScroll={e=>{scroll.current=e.currentTarget.scrollTop}} onCancel={e=>{ e.preventDefault(); if(!busy)close() }}
    onClick={e=>{if(!busy && e.target===dialog.current) close()}}>
    <div className="rb-inner">
      <div className="rb-head"><h2>{client.name}</h2><button aria-label="关闭" disabled={busy} onClick={close}><NavIcon name="close"/></button></div>
      {target ? <Resource updated={props.synced+"-"+updated} load={()=>api(base+'/rules')}>
        {rules=>{
          const rule=done || rules.find(x=>x.id===target)
          if (!rule) return <p>当前版本不存在，请刷新待办。</p>
          return <>
            <div className="rb-review-head" role="status" data-rule={rule.id} data-month={rule.month} data-published={!!rule.base_version||rule.status==='published'}>
              <h3>{rule.base_version?'变更规则':'首版规则'} · {reference(rule.id)} <Status value={rule.status}/></h3>
              <span>{rule.status==='published'?'生效月':'拟生效月'}　{rule.month}　{rule.author} 提交</span>
              <small>{done?'处理时间':'最近更新'}　{stamp(rule.updated)}</small>
            </div>
            <details className="rp-review-log">
              <summary>跟踪日志</summary>
              <Resource updated={props.synced+'-'+(done?.updated||updated)} load={()=>api(base+'/tracking')}>
                {rows=><CompanyLog rows={rows}/>}
              </Resource>
            </details>
            <RuleText hasHeader {...{base,api,rule,download}}/>
            {user.role==='manager' && rule.status==='pending' && <Approval {...props} {...{client,rule,busy,setBusy,onDone:updated=>{onDone(updated);dialog.current.scrollTop=0}}}/>}
          </>
        }}
      </Resource> : <CompanyFile {...props} selection={selection} client={client}/>}
    </div>
  </dialog>
}

async function readRules(api, clients, manager, user) {
  const rows = []
  // Only collect review history on demand. Limit concurrency with the local service.
  for(let i=0;i<clients.length;i+=4) {
    const group = await Promise.all(clients.slice(i,i+4).map(async client=>{
      const rules = await api('/clients/'+client.id+'/rules')
      return rules.filter(r=>manager ? r.approver===user.name : r.author===user.name)
        .map(r=>({client,target:r.id,month:r.month,status:r.status,note:r.comment || r.author,updated:r.updated}))
    }))
    rows.push(...group.flat())
  }
  return rows.sort((a,b)=>b.updated.localeCompare(a.updated))
}

function Directory(props) {
  const {api,user,board,month,tab,focusTarget} = props
  const manager=user.role==='manager'
  const clients=board?.clients || []
  const guide=tab==='clients'?focusTarget?.guide:null
  const guideLabel=({attendance:'考勤',meals:'用餐',salary:'工资明细',history:'跟踪日志',rules:'规则与依据',people:'员工明细',templates:'产出文件',payroll:'月度资料与核算'})[guide]
  const [query, search]=useState('')
  const [layout,setLayout]=useState(()=>tab==='clients'?'cards':localStorage.getItem('nexus.directory.layout')==='cards'?'cards':'list')
  const [history, showHistory]=useState(!!focusTarget?.submitted)
  const [selection, select]=useState(null)
  const [filter, setFilter]=useState(focusTarget?.archived?'all':props.initialFilter)
  const todos=(board?.todos || []).filter(t=>!manager || t.action==='pending')
  useEffect(()=>{
    if(!focusTarget || focusTarget.submitted || focusTarget.archived) return
    const target=focusTarget.target || focusTarget
    const todo=todos.find(t=>t.target===target)
    const client=clients.find(c=>c.id===(focusTarget.client || todo?.client))
    if(client&&focusTarget.section)select({...focusTarget,client})
    else if(client)select(focusTarget.batch ? {client,batch:target} : {client,target})
  },[focusTarget])
  const byClient = new Map(clients.map(c=>[c.id,c]))
  const policy=new Map()
  if(board&&tab!=='todos'&&tab!=='board'){
    const groups=overview(board,props.events)
    for(const key of Object.keys(operationLabels)){
      for(const row of groups[key]) policy.set(row.client.id,operationLabels[key])
    }
  }
  const needle=query.trim().toLowerCase()
  function renderRows(rows) {
    const list=rows.filter(({client,status})=>client?.name.toLowerCase().includes(needle)
      && (filter==='all' || (filter==='open' ? status && status!=='archived' : filter==='intake'?['images','tables'].includes(status):status===filter)))
    return <div className="rb-list" data-directory={tab} data-layout={tab==='todos'?'list':layout}>
      {!list.length && (tab!=='clients'||needle) && <div className="rb-empty">
        <NavIcon name={manager?"approvals":tab}/>{needle?'未找到匹配的公司':tab==='todos'?(history?'暂无审批记录':manager?'暂无待审批规则':'暂无待办事项'):filter!=='all'?'暂无对应批次':'暂无客户'}
      </div>}
      {list.map(({client,status,target,note,month:period})=>{
        const task=client.task
        const review=tab==='todos' && ['pending','returned','published'].includes(status)
        const title=tab==='todos' ? (review?'薪资规则 '+reference(target):'月度算薪') : null
        const open=()=>select(guideLabel ? {
          client,guide,section:guide==='rules'?'rules':guide==='history'?'log':'batches',
          batch:task?.batch,people:guide==='people'
        } : {client,target:review?target:null,batch:review?null:target})
        const scale=companyScale(client.scale)
        if(tab==='clients'&&layout==='cards')return <div className="company-card" key={client.id}>
          <button onClick={open} className="company-open">
            <CompanyMark size={scale.size}/>
            <span className="company-label">
              <b translate="no">{client.name}</b>
              {scale.label&&<small>{scale.label}</small>}
            </span>
            <span className="company-policy"><Icon name="rules" size={17}/>{policy.get(client.id)||(client.version?'规则已生效':'待建规则')}</span>
            <span className="company-foot"><Status value={status}/><span translate="no">{client.owner}</span><Icon name="arrow" size={17}/></span>
          </button>
        </div>
        return <div className="rb-row" data-review-id={review?target:tab==='payroll'?task?.batch:undefined} key={target || client.id}>
          <button className="rb-main" onClick={open}>
            <span className="rb-name"><b>{client.name}</b><small>{title || policy.get(client.id) || (client.version?'规则 '+reference(client.version):'当月无生效规则')}</small></span>
            <span className="rb-period">{tab==='clients'?scale.label:(period || month)}</span>
            <Status value={status}/>
            <span className="rb-detail">{tab==='todos' ? note || (task?.issues?.length ? task.issues[0] : '') :
              tab==='clients'? '经办人　'+client.owner :
              task?.total != null ? money(task.total) :
              task?.issues?.length ? task.issues.length+' 项待核实' :
              task && status!=='paused' ? <span className="rb-meter"><i style={{width:(stages.indexOf(status)+1)*100/stages.length+'%'}}/></span> : '—'}</span>
            <Icon name="arrow"/>
          </button>
        </div>
      })}
      {tab==='clients'&&!manager&&!needle&&<div className="company-card cf-create">
        <button className="company-open" onClick={props.newCompany} disabled={props.busy}><Icon name="add"/>新建公司</button>
      </div>}
    </div>
  }
  if(tab==='board')return <div className="rb-directory">
    {board && <PayrollOverview {...props} select={select}/>}
    {selection && <Drawer {...props} key={selection.target || selection.draft || selection.batch || selection.client.id} selection={{...selection,client:byClient.get(selection.client.id)||selection.client}} close={()=>select(null)}/>}
  </div>
  return <div className="rb-directory">
    <div className="rb-head">
      <h1>{manager?'审核中心':pages[tab]}</h1>
      {tab==='payroll' && <label className="rb-picker">工资所属月<Icon name="calendar"/>
        <input disabled={props.busy} type="month" value={month} min="2000-01" max="2099-12" onChange={props.changeMonth}/>
      </label>}
    </div>
    <div className="rb-toolbar">
      {tab==='todos' ? <div className="rb-switch">
        <button aria-pressed={!history} onClick={()=>showHistory(false)}>{manager?'待审核':'待我处理'} {todos.length}</button>
        <button aria-pressed={history} onClick={()=>showHistory(true)}>{manager?'我已审批':'审核中心'}</button>
      </div> : tab==='payroll' ? <div className="rb-switch">
        {[['all','全部客户'],['open','进行中'],['archived','已归档'],...(['all','open','archived'].includes(filter)?[]:[[filter,labels[filter] || '待补资料']])].map(([k,label])=><button key={k} aria-pressed={filter===k} onClick={()=>setFilter(k)}>{label}</button>)}
      </div> : <h3>{guideLabel?'选择公司查看'+guideLabel:tab==='clients'?'在用客户':'客户进度'}　{clients.length}</h3>}
      {tab!=='todos'&&<div className="rb-switch rp-layout">
        {[['cards','grid','卡片'],['list','rows','列表']].map(([key,icon,label])=>
          <button key={key} aria-pressed={layout===key} onClick={()=>{setLayout(key);if(tab!=='clients')localStorage.setItem('nexus.directory.layout',key)}}>
            <Icon name={icon} size={16}/>{label}</button>)}
      </div>}
      <label className="rb-search"><Icon name="search"/>
        <input type="search" aria-label="搜索公司" placeholder="搜索公司" value={query} onChange={e=>search(e.target.value)}/>
      </label>
    </div>
    {!board ? <p role="status">正在读取工作台…</p> : history ? <Resource updated={props.events.find(e=>['gui.submitted','gui.published','gui.returned'].includes(e.action))?.seq} key={selection?.target || 'history'} load={()=>readRules(api,clients,manager,user)}>{renderRows}</Resource>
      : renderRows(tab==='todos' ? todos.map(t=>({client:byClient.get(t.client), target:t.target, status:t.action, month:t.month,
        note:t.reason || (manager ? byClient.get(t.client)?.owner : null)})) : clients.map(client=>({client, status:client.task?.status})))}
    {selection && <Drawer {...props} key={selection.target || selection.batch || selection.client.id} selection={{...selection,client:byClient.get(selection.client.id)||selection.client}} close={()=>select(null)}/>}
  </div>
}

export default function RaceBoard(props) {
  const {user,board,month,setTab}=props
  const [expanded,toggle]=useState(false)
  const manager=user.role==='manager'
  const tab=manager && props.tab!=='staff'?'todos':props.tab
  const [initialFilter,setInitialFilter]=useState('all')
  useEffect(()=>{if(!props.active)toggle(false)},[props.active])
  function navigate(to, nextFilter='all') {
    setInitialFilter(nextFilter)
    setTab(to)
    if(!matchMedia('(hover:hover)').matches)toggle(false)
  }
  return <div className="race-board">
    <div className="rb-rail">
      <nav className="rb-nav" data-open={expanded} aria-label="工作台"
        onPointerEnter={e=>{if(e.pointerType!=='touch')toggle(true)}}
        onPointerLeave={e=>{if(e.pointerType!=='touch')toggle(false)}}
        onFocus={e=>{if(e.target.matches(':focus-visible'))toggle(true)}}
        onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))toggle(false)}}
        onKeyDown={e=>{if(e.key==='Escape')toggle(false)}}>
        {Object.entries(manager?{todos:'审核中心',staff:'员工管理'}:pages).map(([id,title])=>
          <button key={id} title={title} aria-label={title} aria-current={tab===id?'page':undefined} onClick={()=>navigate(id)}>
            <NavIcon name={id==='staff'?'employee-file':manager?'approvals':id}/><span>{title}</span>
            {id==='todos' && board?.todos?.some(t=>!manager||t.action==='pending') && <small>{board.todos.filter(t=>!manager||t.action==='pending').length}</small>}
          </button>)}
        <button className="rb-settings" aria-label="设置" title="设置" aria-expanded={props.settingsOpen} onClick={props.settings}>
          <Icon name="settings"/><span>设置</span>
        </button>
        {props.roleSwitch}
      </nav>
    </div>
    {manager&&tab==='staff'?<StaffBoard {...props}/>:<Directory {...props} {...{navigate,initialFilter}} key={[user.role,user.name,tab,month,props.focusTarget?.submitted,props.focusTarget?.archived].join(':')} tab={tab}/>}
  </div>
}

// The receipt is presentation only. Both accounts always read the saved version.
export function ReviewFlight({receipt,land,finish}){
  const overlay=useRef(null), sheet=useRef(null)
  useLayoutEffect(()=>{
    const layer=overlay.current, card=sheet.current
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches || !card.animate
    const origin=document.querySelector('.nc-room')?.getBoundingClientRect()
    layer.showModal()
    const box=card.getBoundingClientRect()
    const shift=(target,scale)=>'translate('+(target.left+target.width/2-box.left-box.width/2)+'px,'+
      (target.top+target.height/2-box.top-box.height/2)+'px) scale('+scale+')'
    if(!reduced && origin)card.animate([
      {transform:shift(origin,.55),opacity:0},{transform:'none',opacity:1}
    ],{duration:580,easing:'cubic-bezier(.16,.72,.22,1)'})
    let frame,timeout,stop=false
    const route=setTimeout(()=>{
      land(receipt)
      const limit=performance.now()+2000
      function locate(){
        const row=document.querySelector('[data-review-id="'+CSS.escape(receipt.id)+'"]')
        if(!row && performance.now()<limit){frame=requestAnimationFrame(locate);return}
        if(!row){finish();return}
        row.scrollIntoView({block:'nearest',behavior:'instant'})
        const destination=row.getBoundingClientRect()
        function settle(){
          if(stop)return
          finish()
          row.querySelector('button')?.focus({preventScroll:true})
          if(!reduced)row.animate([
            {backgroundColor:'var(--active)',boxShadow:'inset 3px 0 var(--nx-lime)'},
            {backgroundColor:'transparent',boxShadow:'inset 0 0 transparent'}
          ],{duration:1800,easing:'ease-out'})
        }
        if(reduced){settle();return}
        layer.dataset.landing='true'
        card.animate([{transform:'none',opacity:1},{opacity:.96,offset:.49},
          {transform:shift(destination,.24),opacity:0}],
          {duration:760,easing:'cubic-bezier(.48,0,.17,1)',fill:'forwards'}).finished.then(settle,settle)
      }
      frame=requestAnimationFrame(locate)
      timeout=setTimeout(finish,3400)
    },reduced?0:2350)
    return ()=>{stop=true;clearTimeout(route);clearTimeout(timeout);cancelAnimationFrame(frame);layer.close()}
  },[receipt,land,finish])
  return <dialog ref={overlay} className="rv-flight" aria-label={receipt.archive?'薪资核算':'审核中心'} onCancel={e=>e.preventDefault()}>
    <div ref={sheet} className="rv-sheet" role="status">
      <div className="rv-heading"><Icon name={receipt.archive?'document':'rules'}/><span>{receipt.archive?'月度工资表':receipt.change?'变更规则':'首版规则'}</span>
        <small>{receipt.month} · {reference(receipt.id)}</small></div>
      <strong translate="no">{receipt.name}</strong>
      <div className="rv-path" aria-hidden="true">
        <img src={avatar(receipt.archive?'shen':'gui')} alt=""/><i/><img src={avatar('lan')} alt=""/><i/><b><Icon name={receipt.archive?'folder':'approvals'}/></b>
      </div>
      <div className="rv-caption"><span>{receipt.archive?'已收进薪资核算':'已交给业务经理'}</span><em>{receipt.archive?'已归档':'待审核'}</em></div>
    </div>
  </dialog>
}
