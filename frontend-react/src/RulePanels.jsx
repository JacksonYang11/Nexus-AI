import {questionText} from './turnGuide.js'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import Icon from './Icon.jsx'
import {RuleDelta} from './RuleVersions.jsx'
import {describeRule} from './raceRules.js'
import './rulePanels.css'

function Preview({api,path,close,title}) {
  const modal=useRef(null)
  const [data,setData]=useState(null), [error,fail]=useState('')
  const [part,pick]=useState(0), [query,search]=useState('')
  useLayoutEffect(()=>{
    const node=modal.current
    node.showModal()
    return ()=>node.close()
  },[])
  useEffect(()=>{
    let live=true
    api(path.replace('/files/document/','/documents/')+'/preview')
      .then(rows=>{if(live)setData(rows)},e=>{if(live)fail(e.message)})
    return ()=>{live=false}
  },[api,path])
  const q=query.trim().toLowerCase()
  const pattern=q?new RegExp('('+q.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+')','ig'):null
  const groups=(data||[]).map((section,i)=>({...section,i,lines:section.lines.filter(line=>line.toLowerCase().includes(q))}))
    .filter(section=>!q||section.lines.length)
  const current=groups.find(g=>g.i===part)||groups[0]
  const pos=groups.indexOf(current)
  return createPortal(<dialog className="rp-preview" ref={modal} aria-label={title}
    onCancel={e=>{e.stopPropagation();close()}} onClick={e=>{e.stopPropagation();if(e.target===modal.current)close()}}>
    <div>
      <header><Icon name="document"/><b>{title}</b>
        <button aria-label="关闭预览" onClick={close}><Icon name="close"/></button></header>
      {!data?<p role="status">{error||'正在读取…'}</p>:<>
        <div className="rp-controls">
          <select aria-label="选择章节" value={current?.i??''} onChange={e=>pick(Number(e.target.value))} translate="no">
            {groups.map(g=><option key={g.i} value={g.i}>{g.title}</option>)}
          </select>
          <input type="search" placeholder="搜索全文" aria-label="搜索全文" value={query} onChange={e=>{search(e.target.value);pick(0)}}/>
        </div>
        <article key={current?.i+'-'+q} translate="no">
          {current?current.lines.map((line,i)=><div key={i}>{!q?line||' ':line.split(pattern).map((v,k)=>k%2?<mark key={k}>{v}</mark>:v)}</div>):<p>未找到匹配内容</p>}
        </article>
        <footer>
          <button disabled={pos<=0} onClick={()=>pick(groups[pos-1].i)}><Icon name="back"/>上一段</button>
          <span>{pos+1} / {groups.length}</span>
          <button disabled={pos+1>=groups.length} onClick={()=>pick(groups[pos+1].i)}>下一段<Icon name="arrow"/></button>
        </footer>
      </>}
    </div>
  </dialog>,document.body)
}

export function ReportActions({api,download,path,filename='薪酬制度整理稿.docx',title='薪酬制度整理稿'}) {
  const [open,setOpen]=useState(false), [error,fail]=useState('')
  return <div className="rp-file">
    <button type="button" onClick={()=>setOpen(true)}><Icon name="preview"/>{title} · 在线预览</button>
    <button type="button" onClick={()=>{fail('');download(path,filename).catch(e=>fail(e.message))}}><Icon name="download"/>下载</button>
    {error&&<span role="alert">{error}</span>}
    {open&&<Preview {...{api,path,title}} close={()=>setOpen(false)}/>}
  </div>
}

function Emphasis({text}){
  return String(text).split(/(\d+(?:[,，]\d{3})*(?:\.\d+)?(?:\s*(?:[%％]|元(?:\/班)?|天|间|个月|日|个岗位))?)/g)
    .map((s,i)=>i%2?<strong key={i}>{s}</strong>:s)
}

function Clause({line}){
  const prefix=line.match(/^\s*\d+[.、](?!\d)/)?.[0]||''
  const pieces=line.slice(prefix.length).split(/(不在结算金额里|不需要补差|不参与|不计入|最低保障|最低工资|延期支付|延期绩效|补差|管理费|税率|发薪日|折算天数)/)
  return <div className="rp-clause" translate="no">{prefix&&<small>{prefix}</small>}
    {pieces.map((s,i)=>i%2?<span className="rp-key" key={i}>{s}</span>:<Emphasis key={i} text={s}/>)}
  </div>
}

function Values({rows}){
  return <dl>{rows.map(([key,value])=><div key={key}><dt>{key}</dt><dd><Emphasis text={value}/></dd></div>)}</dl>
}

export default function RulePanels({rule,base,api,download,hideChanges=false}) {
  const source=rule.provenance?.extraction||rule.extraction
  const resolutions=rule.provenance?.resolutions||rule.resolutions||[]
  const questions=rule.questions||[]
  const conflicts=Object.entries(source?.conflicts||{}), clauses=source?.clauses||[]
  const pay=rule.rule||{}
  const jobs=typeof pay.base==='object'&&pay.base?Object.entries(pay.base):[]
  const pair=row=>[row.slice(0,row.indexOf('　')),row.slice(row.indexOf('　')+1)]
  const values=describeRule(pay).split('\n').map(pair).filter(([k,v])=>!(jobs.length&&k==='岗位底薪')&&v!=='未设定')
  const input=source?.input||rule.source
  return <div className="rp-rules">
    {source?.document&&base&&<ReportActions {...{api,download}} path={base+'/files/document/'+source.document}
      {...(source.method==='local'?{}:{title:'制度原件',filename:'薪酬制度.docx'})}/>}
    {!!questions.length&&<section className="rp-questions"><h5>待核实 <span>{questions.length}</span></h5>
      <ol>{questions.map((text,i)=><li key={i}><Emphasis text={questionText(text)}/></li>)}</ol></section>}
    {!!conflicts.length&&<details className="rp-fold"><summary>原表底薪差异 · {conflicts.length} 个岗位</summary>
      <Values rows={conflicts.map(([job,nums])=>[job,nums.join(' / ')+' 元'])}/></details>}
    {!hideChanges&&rule.base_version&&<RuleDelta changes={rule.changes} from={'原版 '+rule.base_version.slice(-6).toUpperCase()} to={rule.status==='draft'?'草稿':'本版'}/>}
    {!!values.length&&<section><h5>计薪标准</h5><Values rows={values}/></section>}
    {!!jobs.length&&<details className="rp-fold" open={jobs.length<=4}><summary>岗位底薪 · {jobs.length} 个岗位</summary>
      <Values rows={jobs.map(([job,pay])=>[job,pay+' 元'])}/></details>}
    {clauses.map(({title,lines},i)=><section key={i}><h5>{title}</h5>
      {lines.map((line,j)=><Clause key={j} line={line}/>)}</section>)}
    {!!resolutions.length&&<section><h5>核实记录</h5>{resolutions.map(({by,note},i)=><div key={i} className="rp-clause">{by}　{note}</div>)}</section>}
    {input&&<section><h5>提交依据</h5><ul translate="no">{(source?.method==='local'?input.split('、'):[input]).map((line,i)=><li key={i}>{line}</li>)}</ul></section>}
  </div>
}
