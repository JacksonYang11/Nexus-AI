import {useState} from 'react'
import Icon from './Icon.jsx'

const actions={
  'client.created':'建立客户档案','disabled':'停用客户',
  'gui.draft':'保存规则草稿','gui.sent':'提交草稿','gui.submitted':'提交规则审批',
  'gui.published':'批准并发布规则','gui.returned':'退回规则','gui.analyzed':'分析计薪规则',
  'wen.document':'接收制度资料','wen.recognized':'识别客户发来的照片','wen.attendance':'登记考勤',
  'wen.extracted':'提取照片中的信息','wen.updated':'修订月度资料','wen.reconciled':'对照月表和客户照片',
  'lan.started':'启动月度核算','shen.confirmed':'确认核算资料','shen.audited':'完成薪资复核',
  'cai.calculated':'完成薪资计算','archived':'归档核算结果','correction.started':'发起修订',
  'batch.pause':'暂停核算','batch.resume':'恢复核算','template.confirmed':'确认报表模板',
  'preview.document':'预览制度文档','download.document':'下载制度文档','download.sheet':'下载月表',
  'download.image':'下载客户照片','download.template':'下载报表模板','download.material':'下载原始资料',
  'export.salary':'导出工资表','export.meals':'导出用餐表',
}
const agents={wen:'小文',gui:'小规',lan:'阿岚',shen:'小审',cai:'小财'}
const roles={clerk:'业务员',manager:'业务经理'}
function describe({action,actor,role,at,target,detail={}}){
  const assigned=action.startsWith('assigned:')
  const title=assigned?'变更经办人':action.startsWith('suggested.')?'获取处理建议':actions[action]||action
  const agent=['gui.returned','gui.published'].includes(action)?null:agents[action.split('.')[0]]
  const time=new Date(at).toLocaleString('sv-SE',{hour12:false})
  const meta=[detail.month,detail.scale&&('公司规模 '+detail.scale+(/^\d+$/.test(detail.scale)?' 人':'')),detail.revision&&'第 '+detail.revision+' 次保存',
    detail.questions!=null&&('待核实 '+detail.questions+' 项'),
    detail.document&&('整理稿 #'+detail.document.slice(-6).toUpperCase()),
    assigned&&action.slice(9).replace('->',' → '),detail.files?.join('、'),detail.comment].filter(Boolean)
  const id=target?.slice(-6).toUpperCase()
  const info=[actor,roles[role],agent,title,time,...meta,target].join(' ').toLowerCase()
  return {title,agent,time,meta,info,ref:id}
}

export default function CompanyLog({rows}){
  const [person,choose]=useState(''),[q,search]=useState(''),[limit,more]=useState(30)
  const people=[...new Set(rows.map(e=>e.actor))]
  const events=rows.map(e=>({...e,...describe(e)})).filter(e=>
    (!person||e.actor===person)&&e.info.includes(q.trim().toLowerCase()))
  return <section className="rp-log">
    <div className="rp-controls">
      <select aria-label="按操作人筛选" value={person} onChange={e=>{choose(e.target.value);more(30)}}>
        <option value="">全部操作人</option>{people.map(p=><option key={p} value={p}>{p}</option>)}
      </select>
      <label><Icon name="search" size={17}/><input type="search" aria-label="搜索日志" placeholder="搜索操作、数字员工或编号" value={q} onChange={e=>{search(e.target.value);more(30)}}/></label>
    </div>
    {!events.length&&<p>暂无匹配的记录</p>}
    <ol>{events.slice(0,limit).map(e=><li key={e.id}>
      <div><b translate="no">{e.actor}</b>{e.role&&<small>{roles[e.role]}</small>}
        <time dateTime={e.at}>{e.time}</time></div>
      <div><strong>{e.title}</strong>{e.agent&&<span>{e.agent}</span>}
        {e.ref&&<code title={e.target}>#{e.ref}</code>}</div>
      {e.meta.length>0&&<p>{e.meta.join(' · ')}</p>}
    </li>)}</ol>
    {events.length>limit&&<button onClick={()=>more(limit+30)}>查看更多</button>}
  </section>
}
