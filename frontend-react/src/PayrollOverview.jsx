import {memo,useId,useMemo,useState} from 'react'
import DotNumber from './pages/DotNumber.jsx'
import Icon from './Icon.jsx'
import {overview} from './officeOverview.js'
import {useInterfaceLanguage} from './PersonalSettings.jsx'
import './payroll-overview.css'

const stages=['intake','review','confirmed','audited','paused','archived']
const rules={setup:'company-profile',draft:'rules',pending:'waiting',returned:'return-review'}
const tabs=['mine','unstarted','all']
const labels={
  intake:['待补资料','Missing files'],images:['待上传客户照片','Source images'],tables:['待导入月表','Monthly sheets'],
  review:['待核实','To verify'],confirmed:['待算薪','Ready to run'],audited:['待归档','To archive'],
  paused:['已暂停','Paused'],archived:['已归档','Archived'],runs:['本月已发起','Payroll started'],
  setup:['待建规则','Rules needed'],draft:['草稿待核对','Drafts to review'],pending:['待经理审批','With manager'],
  returned:['退回修改','Returned'],ready:['未发起算薪','Not started'],
  all:['全部客户','All clients'],mine:['待我处理','My tasks'],unstarted:['未发起算薪','Not started']
}
const guidance={
  setup:['补充制度资料，制定首版规则','Provide the policy for the first rule set'],
  draft:['核对规则草稿与制度依据','Check the draft against the policy'],
  pending:['等待经理审核已提交的规则','Awaiting approval of submitted rules'],
  returned:['查看退回意见，修改后重新提交','Review comments and resubmit changes'],
  ready:['已有生效规则，可准备本月资料','Rules in effect. Prepare this month’s files'],
  images:['请小文核对客户发来的照片','Send source images to Wen'],
  tables:['请小文整理本月表格','Send monthly sheets to Wen'],
  review:['核对本月资料，确认后再算薪','Verify the monthly files before calculating'],
  confirmed:['资料已确认，交给小财算薪','Files verified. Ask Cai to run payroll'],
  audited:['复核完成，确认核算结果后归档','Check the reviewed result before archiving'],
  archived:['查看归档结果和工资明细','View archived results and pay details'],
  paused:['核实暂停原因，确认是否继续','Check the reason before resuming']
}

// Decorative strands only. The bar below encodes the actual number of clients at each stage.
const Silk=memo(function Silk(){
  const id=useId()
  return <svg className="po-silk" aria-hidden="true" viewBox="0 0 550 154" preserveAspectRatio="none">
    <defs>
      <linearGradient id={id}>
        <stop stopColor="var(--nx-lime)" stopOpacity="0"/>
        <stop offset=".27" stopColor="var(--nx-lime)"/>
        <stop offset=".59" stopColor="var(--tint)"/>
        <stop offset=".84" stopColor="var(--alt)"/>
        <stop offset="1" stopColor="var(--alt)" stopOpacity="0"/>
      </linearGradient>
    </defs>
    <g stroke={'url(#'+id+')'} fill="none" strokeLinecap="round">
      {Array.from({length:36},(_,i)=>{
        const t=i/35
        return <path key={i} d={`M0 ${97-t*34} C92 ${168-92*t} 154 ${-6+t*181} 260 ${64+30*t} S408 ${-21+t*119} 550 ${93-t*62}`}
          strokeWidth={i%7===0?1.5:1.1} strokeDasharray=".35 5" opacity={.24+.58*Math.sin(t*Math.PI)}/>
      })}
    </g>
  </svg>
})

function QueueRow({row,lang,select}){
  const {client,status,period,reason,handler,selection}=row
  const issues=status==='review'?client.task?.issues||[]:[]
  const note=reason||issues[0]||guidance[status]?.[lang]
  return <button className="po-row" onClick={()=>select(selection)} data-step={status}>
    <strong>{client.name}</strong>
    <time>{period}</time>
    <span className="po-step"><i/>{labels[status]?.[lang]||status}</span>
    <span className="po-note" title={issues.length?issues.join(' · '):note}>
      {issues.length>0 && <b>{issues.length}{lang?' items':' 项'}</b>}<span>{note}</span>
    </span>
    <span className="po-owner">{handler}</span>
    <Icon name="arrow"/>
  </button>
}

export default function PayrollOverview({board,events,synced,refresh,select,active}){
  const lang=useInterfaceLanguage()==='en'?1:0
  const t=(cn,en)=>lang?en:cn
  const groups=useMemo(()=>overview(board,events),[board,events])
  const [choice,choose]=useState(null)
  const [query,search]=useState('')
  const [limit,setLimit]=useState(12)
  const [loading,setLoading]=useState(false)
  const selected=choice || (groups.mine.length?'mine':'all')
  const queue=groups[selected]
  const rows=queue.filter(row=>row.client.name.toLowerCase().includes(query.trim().toLowerCase()))
  const total=groups.runs.length
  const finished=groups.archived.length
  const visible=stages.filter(step=>step!=='paused'||groups.paused.length)
  function filter(id){
    choose(id===selected&&!tabs.includes(id)?null:id)
    setLimit(12);search('')
  }
  async function reload(){
    setLoading(true)
    try{await refresh()}finally{setLoading(false)}
  }
  return <section className="pay-overview" translate="no" aria-busy={loading}>
    <header className="po-title">
      <h1>{t('智能看板','Dashboard')}<small className="rb-month">{board.month}</small></h1>
      <button className="po-refresh" disabled={loading} onClick={reload} aria-label={t('刷新看板','Refresh dashboard')}>
        <span>{loading?t('正在更新','Refreshing'):t('更新于','Updated')}</span>
        <time>{new Date(synced).toLocaleTimeString('en-GB',{hour12:false})}</time>
        <Icon name="refresh"/>
      </button>
    </header>
    <div className="po-summary" key={String(active)}>
      <section className="po-run po-glass">
        <Silk/>
        <button className="po-total" aria-pressed={selected==='runs'} onClick={()=>filter('runs')}>
          <span>{t('本月算薪','Monthly payroll')}<Icon name="arrow"/></span>
          <strong><DotNumber value={total}/>
            <small>{t('家已发起','clients started')}</small>
          </strong>
        </button>
        <div className="po-strip" aria-hidden="true">
          {visible.map(id=>groups[id].length>0 && <i key={id} data-step={id} style={{flexGrow:groups[id].length}}/>)}
        </div>
        <div className="po-stages">
          {visible.map(id=><button key={id} data-step={id} onClick={()=>filter(id)} aria-pressed={selected===id}>
            <span><i/>{labels[id][lang]}</span><b key={groups[id].length}>{groups[id].length}</b>
          </button>)}
        </div>
      </section>
      <section className="po-rules po-glass">
        <h2>{t('建档与规则','Onboarding & rules')}</h2>
        {Object.entries(rules).map(([id,icon])=><button key={id} data-step={id}
          aria-pressed={selected===id} onClick={()=>filter(id)}>
          <Icon name={icon}/><span>{labels[id][lang]}</span>
          <b key={groups[id].length}>{groups[id].length}</b><Icon name="chevron"/>
        </button>)}
      </section>
    </div>
    <section className="po-queue po-glass">
      <div className="po-tools">
        <div role="group" aria-label={t('工作清单','Work queue')}>
          {tabs.map(id=><button key={id} aria-pressed={selected===id} onClick={()=>filter(id)}>
            {labels[id][lang]}<b>{groups[id].length}</b></button>)}
          {!tabs.includes(selected)&&<button className="po-filter" aria-pressed="true" onClick={()=>filter(selected)}>
            {labels[selected][lang]}<b>{queue.length}</b><Icon name="close"/></button>}
        </div>
        {!!board.clients.length && <label><Icon name="search"/>
          <input type="search" placeholder={t('搜索公司','Search clients')} aria-label={t('搜索公司','Search clients')}
            value={query} onChange={e=>{search(e.target.value);setLimit(12)}}/>
        </label>}
      </div>
      {rows.length ? <>
        <div className="po-cols">
          <span>{t('客户公司','Client')}</span><span>{t('所属月','Period')}</span>
          <span>{t('当前环节','Stage')}</span><span>{t('问题与下一步','Issue or next step')}</span><span>{t('经办人','Owner')}</span>
        </div>
        <div key={selected} className="po-entries">
          {rows.slice(0,limit).map(row=><QueueRow key={row.key} {...{row,lang,select}}/>)}
        </div>
        {limit<rows.length&&<button className="po-more" onClick={()=>setLimit(n=>n+24)}>{t('加载更多','Load more')}<Icon name="chevron"/></button>}
      </>:<div className="po-empty">
        <Icon name={query?'search':!board.clients.length?'company-profile':selected==='mine'?'done':'folder'}/>
        {!board.clients.length?<><strong>{t('还没有客户档案','No clients yet')}</strong>
          <p>{t('点击右侧阿岚头像，告诉她要为哪家公司建档。','Use Lan’s portrait on the right to register your first client.')}</p></>
          :<strong>{query?t('没有匹配的公司','No matching clients'):selected==='mine'?t('待办已清空','You’re all caught up'):t('暂无符合条件的公司','No clients in this group')}</strong>}
      </div>}
    </section>
  </section>
}
