import { useLayoutEffect, useRef, useState } from "react";
import { useText } from "./Appearance.jsx";
import { archivesA, nextEdition, readA, reviseArchive } from "../aPayroll.js";
import { Office, money } from "../runtime.js";
import { isInactive } from "../boardState.js";
import { useAccount } from "../accounts.js";
import PayrollTemplates from "./PayrollTemplates.jsx";
import "../styles/archive-history.css";

function Comparison({before,after}) {
  const ui=useText();
  const change=(a,b)=>Math.round((b-a)*100)/100;
  const diff=(a,b)=>change(a,b) ? (b>a?"+":"−")+money(Math.abs(change(a,b))) : "—";
  return <div className="ah-compare">
    <table><thead><tr><th>{ui("员工编号")}</th>{before&&<th>{ui("原归档")}</th>}
      <th>{ui("应发工资")}</th>{before&&<th>{ui("差额")}</th>}</tr></thead>
      <tbody>{after.employees.map((e,i)=>{
        const old=before?.employees[i].gross;
        return <tr key={e.id} data-changed={!!before&&old!==e.gross}>
          <td>{e.id}</td>{before&&<td>{money(old)}</td>}<td>{money(e.gross)}</td>{before&&<td>{diff(old,e.gross)}</td>}
        </tr>})}</tbody>
      <tfoot><tr><th>{ui("合计")}</th>{before&&<th>{money(before.total)}</th>}<th>{money(after.total)}</th>
        {before&&<th>{diff(before.total,after.total)}</th>}</tr></tfoot>
    </table>
  </div>;
}

function Correction({run,close}) {
  const ui=useText();
  const dialog=useRef(null);
  const [field,pick]=useState("nights");
  const [id,choose]=useState("A-002");
  const [value,set]=useState("");
  const [reason,explain]=useState("");
  const [error,fail]=useState("");
  const [preview,see]=useState(null);
  const next=nextEdition(run.period);
  const current=field==="meal"?run.meal:run.employees.find(e=>e.id===id).nights;
  useLayoutEffect(()=>{
    const node=dialog.current;
    node.showModal();
    return ()=>node.close();
  },[]);
  function submit(e) {
    e.preventDefault();
    try {
      if(isInactive("A")||Office.projects.A.period!==run.period||!Office.projects.A.archived)
        throw new Error("项目状态已更新，请重新打开。");
      const request={id:field==="meal"?"A-011":id,field,value,reason,expectedBatch:run.batch};
      if(!preview) {see(reviseArchive(run.period,request));fail("");return}
      if(next.version!==preview.after.version) throw new Error("规则版本已更新，请重新预览。");
      reviseArchive(run.period,request,true);
      close();
      Office.flow("A");
    } catch(e) {fail(e.message)}
  }
  return <dialog ref={dialog} className="ah-dialog" onCancel={close} aria-label={ui("发起更正")}>
    <form onSubmit={submit}>
      <header><strong>{ui(preview?"核对更正影响":"发起更正")}</strong>
        <button type="button" aria-label={ui("关闭")} onClick={close}>×</button></header>
      <p>{ui("A 公司")}　/　{run.period}　·　{ui("第")} {run.batch} → {run.batch+1} {ui("批")}</p>
      {preview ? <><p>{ui("更正原因")}　{reason}</p>
        <Comparison before={run} after={preview.after}/>
        <p>{ui("重新归档前，历史记录仍以原版为准。")}</p></> :
      <div className="ah-fields">
        <label>{ui("更正项目")}<select value={field} onChange={e=>{pick(e.target.value);set("")}}>
          <option value="nights">{ui("夜班次数")}</option><option value="meal">{ui("跨期餐费")} · A-011</option>
          {next.version!==run.version&&!next.blocker&&<option value="rule">{ui("按新规则重算")}</option>}
        </select></label>
        {field==="nights"&&<label>{ui("员工编号")}<select value={id} onChange={e=>{choose(e.target.value);set("")}}>
          {run.employees.map(e=><option key={e.id}>{e.id}</option>)}</select></label>}
        {next.version!==run.version&&<p>{ui("适用规则")} V{run.version} → V{next.version}　{money(run.rate)} → {money(next.rate)}</p>}
        {field!=="rule"&&<label>{ui("更正值")}　·　{ui("原值")} {current}
          <input type="number" min="0" required max={field==="nights"?31:999999} step={field==="nights"?1:.01}
            value={value} onChange={e=>set(e.target.value)}/></label>}
        <label>{ui("更正原因")}<textarea required maxLength={300} rows={2} value={reason} onChange={e=>explain(e.target.value)}/></label>
      </div>}
      {error&&<p role="alert">{ui(error)}</p>}
      <footer>{preview&&<button type="button" className="co-btn" onClick={()=>{see(null);fail("")}}>{ui("返回修改")}</button>}
        <button className="co-btn primary" type="submit">{ui(preview?"交给小文复查":"预览差额")}</button></footer>
    </form>
  </dialog>;
}

export default function ArchiveHistory({row,history=false,readOnly=false}) {
  const ui=useText();
  const account=useAccount();
  const [show,toggle]=useState(false);
  if(row.code!=="A"||!row.project) return null;
  const period=row.project.period;
  const run=readA(period);
  const records=archivesA(period);
  if(!records.length&&!run.archived) return null;
  if(!records.length) records.push({run,by:"—",at:row.project.archivedAt});
  const latest=records.at(-1);
  const selected=records.find(item=>item.run.batch===Office.getSnapshot().focus?.batch) || latest;
  const canRevise=!readOnly&&run.archived&&account.id==="sales"&&!isInactive("A");
  return <section className="co-panel ah-panel">
    <div className="co-line"><h2>{ui("归档版本")} · {period}</h2>
      <div className="co-actions">
        {!history&&<button className="co-btn" onClick={()=>Office.company("A","history")}>{ui("查看归档记录")}</button>}
        {canRevise&&<button className="co-btn primary" onClick={()=>toggle(true)}>{ui("发起更正")}</button>}
      </div>
    </div>
    {!run.archived&&<p>{ui("修订中，当前归档仍为第")} {latest.run.batch} {ui("批")}</p>}
    {history&&records.map(({run:r,by,at},i)=><details key={r.batch} open={r.batch===selected.run.batch}>
      <summary>{ui("第")} {r.batch} {ui("批")}　·　{ui("规则")} V{r.version}　·　{money(r.total)}</summary>
      <p>{by}　{at?new Date(at).toLocaleString():""}</p>
      {r.revision&&<p>{ui("更正原因")}　{r.revision.reason}　·　{r.revision.by}　{new Date(r.revision.at).toLocaleString()}</p>}
      <Comparison before={records[i-1]?.run} after={r}/>
      <PayrollTemplates row={row} run={r} historical/>
    </details>).reverse()}
    {show&&canRevise&&<Correction run={run} close={()=>toggle(false)}/>}
  </section>
}
