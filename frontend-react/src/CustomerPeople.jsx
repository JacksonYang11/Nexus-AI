import {useEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import Icon from './Icon.jsx'
import ContractPreview from './ContractPreview.jsx'
import {employeeCode, filterPeople, staffFor, contractFor, payrollParts} from './customerPeople.js'

export const money = value => value==null ? '—' : '¥'+Number(value).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
const pageSize=20

function Contract({client,person,close}) {
  const [ready,setReady]=useState(false)
  useEffect(()=>{
    const timer=setTimeout(()=>setReady(true),matchMedia('(prefers-reduced-motion: reduce)').matches?0:920)
    return ()=>clearTimeout(timer)
  },[])
  return <div className="lc-sheet">
    <header><div><span>阿岚 · {client.name} / {employeeCode(person.code)}</span>
      <h2>劳动合同样稿</h2></div>
      <button onClick={close} aria-label="返回员工明细"><Icon name="back"/>员工明细</button>
    </header>
    {ready?<><div className="cp-notice">已带入员工档案和工资信息。缺失项标为待核实，仅供预览。</div>
      <ContractPreview data={contractFor(client,person)}/></>:
      <div className="cp-busy" role="status"><Icon name="document"/>阿岚正在整理员工资料并生成样稿…</div>}
  </div>
}

export default function CustomerPeople({client,batch,close,ask}) {
  const dialog=useRef(null)
  const [query,search]=useState('')
  const [code,pick]=useState(null)
  const [page,go]=useState(0)
  const [contract,generate]=useState(false)
  const people=staffFor(batch)
  const filtered=filterPeople(people,query)
  const max=Math.max(0,Math.ceil(filtered.length/pageSize)-1)
  const index=Math.min(page,max)
  const rows=filtered.slice(index*pageSize,(index+1)*pageSize)
  const person=rows.find(p=>p.code===code)||rows[0]
  const back=()=>contract?generate(false):close()
  useEffect(()=>{
    const node=dialog.current
    node.showModal()
    return ()=>node.close()
  },[])
  return createPortal(<dialog ref={dialog} className={contract?'lc-dialog cp-contract':'cp-people'}
    aria-label={contract?'劳动合同样稿':'员工明细'} onCancel={e=>{e.preventDefault();e.stopPropagation();back()}}
    onClick={e=>{e.stopPropagation();if(e.target===dialog.current)back()}}>
    {contract&&person?<Contract {...{client,person}} close={()=>generate(false)}/>:
    <div className="cp-shell">
      <header><div><small>{client.name}　/　{batch.month}　/　{batch.result?'已核算':'员工名册'}</small>
      <h2>员工明细 <small>{people.length} 人</small></h2></div>
      <button onClick={close} aria-label="关闭员工明细"><Icon name="close"/></button></header>
      <div className="cp-split">
        <div className="cp-directory">
          <label><Icon name="search"/><input type="search" aria-label="搜索员工" placeholder="搜索工号、姓名或岗位" value={query}
            onChange={e=>{search(e.target.value);pick(null);go(0)}}/></label>
          <div className="cp-scroll" key={index+query}><table><thead><tr><th>工号</th><th>姓名</th><th>岗位</th><th>应发合计</th></tr></thead>
            <tbody>{rows.map(p=><tr key={p.code} data-selected={p===person} onClick={()=>pick(p.code)}>
              <td><button aria-pressed={p===person}>{employeeCode(p.code)}</button></td><td>{p.name}</td><td>{p.job}</td><td>{money(p.gross)}</td></tr>)}</tbody>
          </table>{!rows.length&&<p role="status">未找到匹配的员工</p>}</div>
          <footer><small>共 {filtered.length} 人</small>{max>0&&<>
            <button disabled={!index} onClick={()=>go(index-1)}>上一页</button>{index+1} / {max+1}
            <button disabled={index===max} onClick={()=>go(index+1)}>下一页</button></>}</footer>
        </div>
        {person&&<section className="cp-slip" key={person.code} data-employee={employeeCode(person.code)}>
          <div className="cp-profile"><div className="cp-photo" data-gender={person.gender}>
            <svg viewBox="0 0 64 64" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
              <circle cx="32" cy="20" r="9"/><path d="M12 51v-6q0-9 13-12l7 7 7-7q13 3 13 12v6M25 33l7 16 7-16M39 42h8v6h-8z"/>
              {person.gender==='女'&&<path d="M19 32q1-6 1-12a12 12 0 0124 0q0 6 1 12"/>}
              {person.gender==='男'&&<path d="M23 19l6-4 12 4M32 40v8"/>}
            </svg></div><div><h3>{person.name}　<small>{employeeCode(person.code)}</small></h3>
            <small>{person.job}　·　{person.gender||'性别未提供'}</small></div></div>
          {person.parts?<><div className="cp-pay">当月应发<b>{money(person.gross)}</b></div>
            <table><tbody>{payrollParts.map(([key,name])=><tr key={key}><td>{name}</td><td>{money(person.parts[key])}</td></tr>)}</tbody></table>
            {batch.delta?.[person.code]!=null&&<p>修订差额 {money(batch.delta[person.code])}</p>}</>:<p>本批次尚未核算</p>}
          {!!person.sources?.length&&<details><summary>查看依据</summary><p>{person.sources.join('、')}</p></details>}
          <div className="cp-actions">
            <button className="cp-generate" onClick={()=>generate(true)}><Icon name="document"/>生成劳动合同</button>
            {person.parts&&<button onClick={()=>ask(employeeCode(person.code))}>问阿岚<Icon name="arrow"/></button>}
          </div>
        </section>}
      </div>
    </div>}
  </dialog>,document.body)
}
