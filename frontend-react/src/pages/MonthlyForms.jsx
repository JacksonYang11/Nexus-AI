import {useLayoutEffect, useRef} from "react";
import {useText} from "./Appearance.jsx";
import {Docs, money} from "../runtime.js";
import {readFirst} from "../firstPayroll.js";
import Icon from "../Icon.jsx";

const labels = {
  salary:"工资表", attendance:"考勤表", meals:"用餐表", deductions:"扣款表",
  rooms:"月度指标", onsite:"驻场月薪", missing:"补漏表", review:"复核明细",
};

// Keep the same document projection and per-sheet filters as the office.
// Browsing, changing sheets or selecting a cell never creates a payroll batch.
export default function MonthlyForms({row, focus, onSheet, onRun}) {
  const ui = useText();
  const host = useRef(null);
  const {code, project, month} = row;
  const docs = Docs.list(code).filter(d => d.key !== "rules");
  const key = docs.some(d=>d.key===focus?.key) ? focus.key : "salary";
  const sheets = [docs.find(d=>d.key==="salary"),...docs.filter(d=>d.key!=="salary")].filter(Boolean);
  useLayoutEffect(()=>{
    const doc = Docs.data(code,key);
    const id = focus?.employeeId || focus?.id;
    const field = focus?.field;
    const column = focus?.column ?? (field ? doc.columns.findIndex(c=>c===field || c.replace(/^[A-Z]+ /,"")===field) : undefined);
    const locate = id || focus?.rowIndex != null || focus?.focus;
    const target = locate ? {...focus,id,column} : null;
    Docs.mount(host.current,code,doc.role,key,target);
  },[code,month,key,focus,row.payroll?.batch,row.payroll?.version,row.payroll?.blocker,project.onsiteSupplied]);
  const status = project.archived ? "已归档" : project.done ? "已复核" : "试算预览";
  return <section className="co-docs" aria-label={ui("当月表单")}>
    <header className="co-docs-header">
      <nav aria-label={ui("切换文档")}>
        {sheets.map(sheet=><button type="button" key={sheet.key} title={ui(sheet.title)}
          aria-pressed={key === sheet.key} onClick={()=>onSheet({key:sheet.key})}>
          {ui(code==="B" && sheet.key==="attendance" ? "薪资原表" : labels[sheet.key] || sheet.title)}
        </button>)}
      </nav>
      {key==="salary" && <span className="co-doc-status">{ui(status)}</span>}
      {onRun && <button type="button" className="co-btn primary" onClick={onRun}>
        {ui(project.archived ? "查看流转" : project.started ? "继续算薪" : "发起算薪")}<Icon name="arrow"/>
      </button>}
    </header>
    <div className="co-docs-table" ref={host}/>
  </section>;
}

// Uploaded companies have a separate, month-scoped roster. Do not mount the
// input wizard until the operator explicitly asks to run or resume payroll.
export function FirstForms({row,onRun}) {
  const ui = useText();
  const run = row.first && !row.first.stale ? readFirst(row) : null;
  const calculated = !!run?.results;
  const fields = run?.plan?.fields || [];
  const columns = calculated ? ["工号","岗位","出勤工资","夜班补贴","应发金额"] : fields.map(([,label])=>label);
  return <section className="co-panel">
    <div className="co-line">
      <h2>{row.month} · {ui(calculated || !run ? "工资表" : "工资标准与考勤")}</h2>
      {onRun && <button type="button" className="co-btn primary" onClick={onRun}>
        {ui(row.first?.archivedAt ? "查看归档结果" : run ? "继续算薪" : "发起算薪")}<Icon name="arrow"/>
      </button>}
    </div>
    {!run ? <p>{ui("这家公司本月还没有算薪资料。")}</p> :
      <div className="fp-table"><table>
        <thead><tr>{columns.map(label=><th key={label}>{ui(label)}</th>)}</tr></thead>
        <tbody>{run.rows.map((person,i)=>{
          const result = run.results?.[i];
          const values = result ? [person.id,person.job,money(result.wages),money(result.bonus),money(result.amount)] :
            fields.map(([field])=>person[field]);
          return <tr key={i}>{values.map((value,j)=><td key={j}>{value ?? "—"}</td>)}</tr>;
        })}</tbody>
      </table></div>}
  </section>;
}
