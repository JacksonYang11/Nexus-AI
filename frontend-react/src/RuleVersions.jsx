import {useLayoutEffect,useRef,useState} from 'react'
import Icon from './Icon.jsx'
import {publishedNames,ruleDiff,effectiveRule,ruleState} from './ruleVersions.js'
import {changeLines} from './raceRules.js'
import './ruleVersions.css'

const reference=id=>id?.slice(-6).toUpperCase()

export function RuleDelta({changes,from,to}) {
  const lines=changeLines(changes)
  return <div className="rv-delta">
    <div className="rv-caption"><Icon name="rules"/>变更对比<span>{lines.length} 项</span></div>
    {lines.length ? <table>
      <thead><tr><th>计薪项目</th><th>{from}</th><th>{to}</th></tr></thead>
      <tbody>{lines.map(([label,a,b],i)=><tr key={label} style={{'--row':Math.min(i,6)}}>
        <th scope="row">{label}</th><td>{a}</td><td>{b}</td>
      </tr>)}</tbody>
    </table>:<small>两版计薪标准一致</small>}
    {changes?.night_rate&&<small className="rv-scope">按逐日考勤统计夜班次数 · 试用期仅计底薪</small>}
  </div>
}

export function RuleDesk({scene}) {
  const pair=scene.phase==='diff'
  const verify=scene.phase==='verify'
  return <div className="wen-screen rv-desk" data-phase={scene.phase} aria-hidden="true">
    <div className="wen-caption"><Icon name={verify?'verified':'rules'}/>{verify?'送审前核对':pair?'比对新旧规则':'读取生效规则'}</div>
    <div className="rv-papers">
      {(pair?[scene.from,'草稿']:[verify?'整版规则':scene.from]).map((label,i)=>
        <div className="rv-paper" key={i}><b>{label}</b>
          {[0,1,2,3,4].map(k=><span key={k} style={{'--i':k}} data-mark={pair&&scene.count>0&&k===2}/>)}
          <i/>
        </div>)}
    </div>
    <small>{pair?(scene.count?scene.count+' 项变更':'未发现差异'):verify?'核对条款、依据和生效月':scene.month+' 起执行'}</small>
  </div>
}

export function VersionShelf({rules,drafts,month,focus,children,editRules,busy}) {
  const [selected,pick]=useState(focus)
  const strip=useRef(null)
  const [compare,setCompare]=useState('')
  const names=publishedNames(rules)
  const active=effectiveRule(rules,month)
  const entries=[...drafts.filter(d=>d.status==='draft'),...rules]
  const returned=rules[0]?.status==='returned'&&rules[0].month===month ? rules[0] : null
  const current=entries.find(r=>r.id===selected)||entries.find(r=>r.status==='pending')||
    entries.find(r=>r.status==='draft'&&r.month===month)||returned||active||entries[0]
  useLayoutEffect(()=>{
    const row=strip.current
    const chosen=row?.querySelector('[aria-pressed=true]')
    if(!chosen)return
    if(chosen.offsetLeft < row.scrollLeft || chosen.offsetLeft+chosen.offsetWidth>row.scrollLeft+row.clientWidth)
      row.scrollLeft=chosen.offsetLeft-(row.clientWidth-chosen.offsetWidth)/2
  },[current?.id])
  if(!current)return <p>尚未整理薪资规则</p>
  const previous=rules.filter(r=>names.has(r.id)&&r.id!==current.id)
  const released=names.has(current.id)
  const original=previous.find(r=>r.id===current.base_version)
  const against=(released&&previous.find(r=>r.id===compare))||original
  const label=r=>names.get(r.id)||ruleState(r,active,month)
  const isStale=current.status==='draft' && (current.base_version||null)!==(effectiveRule(rules,current.month)?.id||null)
  return <section className="rv-library" aria-label="规则版本管理">
    <div className="rv-caption">版本管理<span>工资月 {month} · {active?names.get(active.id)+' 当月适用':'当月无生效规则'}</span></div>
    {editRules&&names.size>0&&<div className="cf-edit"><button disabled={busy||current.status==='pending'||isStale}
      onClick={()=>editRules(released&&active&&current.month<month?month:current.month,current.id)}>
      <Icon name="rules"/>{current.status==='pending'?'正在审核':released?'变更规则':'继续核对规则'}<Icon name="arrow"/></button></div>}
    <nav ref={strip} aria-label="公司规则版本">
      {entries.map(r=><button type="button" key={r.id} aria-pressed={r.id===current.id}
        onClick={()=>{pick(r.id);setCompare('')}}>
        <b>{label(r)}</b> {r.month}
        <small>{names.has(r.id)?ruleState(r,active,month)+' · ':''}{reference(r.id)}</small>
      </button>)}
    </nav>
    <article key={current.id} data-rule={current.id} data-published={!!current.base_version||released} data-month={current.month}>
      <div className="rv-caption">{released?'生效月':'拟生效月'}　{current.month}
        {released&&previous.length>0&&<label>对比
          <select aria-label="选择对比版本" value={against?.id||''} onChange={e=>setCompare(e.target.value)}>
            {!original&&<option value="">选择版本</option>}
            {previous.map(r=><option key={r.id} value={r.id}>{label(r)} · {r.month}</option>)}
          </select>
        </label>}
      </div>
      {released&&original&&<div className="rv-origin">基于 {label(original)} · {original.month} · {reference(original.id)}</div>}
      {isStale&&<p role="alert">原规则已更新。此草稿仅供查阅，请按最新生效版本重新核对。</p>}
      {against&&<RuleDelta from={label(against)} to={label(current)} changes={ruleDiff(against.rule,current.rule)}/>}
      {children(current,!!against)}
    </article>
  </section>
}
