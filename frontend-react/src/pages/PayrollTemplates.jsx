import { useLayoutEffect, useState, useRef } from "react";
import { readA, archivesA } from "../aPayroll.js";
import { useAccount, getAccount } from "../accounts.js";
import { isInactive } from "../boardState.js";
import { reportTemplates, saveTemplate } from "../aReportSettings.js";
import { quarter, reportData, workbookBytes, detectTemplate, fields, titles, validMapping } from "../aReports.js";
import { usePreferences } from "./Appearance.jsx";
import Icon from "../Icon.jsx";
import "../styles/payroll-templates.css";

const amounts = new Intl.NumberFormat("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2});
const english = {
  salary:"Monthly payroll",meals:"Quarterly meal allowance",
  ...Object.fromEntries(fields.salary.map((label,i)=>[label,["No.","Employee","Role","Base","Performance","Quality","Safety","Night meals","Leave","Allocated","Holiday","Gross pay"][i]])),
  ...Object.fromEntries(fields.meals.slice(3).map((label,i)=>[label,["Breakfast rate","Breakfasts","Lunch rate","Lunches","Dinner rate","Dinners","Total"][i]]))
};
const column = n => (n>26 ? column(Math.floor((n-1)/26)) : "")+String.fromCharCode(65+(n-1)%26);

function Overlay({title,close,children}) {
  const ref=useRef(null);
  useLayoutEffect(()=>{
    const node=ref.current;
    node.showModal();
    return ()=>node.close();
  },[]);
  return <dialog ref={ref} className="pr-window" aria-label={title} onCancel={close}>
    <div className="co-line"><h2>{title}</h2><button type="button" className="co-btn" aria-label="关闭 / Close" onClick={close}><Icon name="close"/></button></div>
    {children}
  </dialog>;
}

function SheetPreview({kind,reports,period,layout,t}) {
  const [month,choose]=useState(period);
  const report=reports.find(r=>r.period===month);
  const cols=fields[kind].map((label,i)=>({label,i,col:layout?.columns[i]||i+1})).sort((a,b)=>a.col-b.col);
  const cells=row=>cols.map(({i})=><td key={i}>{i>=3 && typeof row[i]==="number" && (kind==="salary"||i===9)?amounts.format(row[i]):row[i]==="合计"?t("合计","Total"):row[i]}</td>);
  return <>
    <div className="co-actions">{reports.map(r=><button className={"co-btn"+(r.period===month?" primary":"")} key={r.period} onClick={()=>choose(r.period)}>{r.period} {r.missing && t("缺资料","Missing")}</button>)}</div>
    {report.missing?<p>{t("缺少当月资料，暂不计入合计。","No data for this month. Excluded from totals.")}</p>:
    <div className="pr-grid"><table>
      <thead><tr>{cols.map(({label,col})=><th key={label}><small>{column(col)}</small>{layout?.names[col-1] || t(label,english[label])}</th>)}</tr></thead>
      <tbody>{report.rows.map(row=><tr key={row[1]}>{cells(row)}</tr>)}</tbody>
      <tfoot><tr>{cells(report.totals)}</tr></tfoot>
    </table></div>}
  </>;
}

function ReportCard({kind,run,ready,historical,current,save,code}) {
  const account=useAccount();
  const {prefs}=usePreferences();
  const t=(cn,en)=>prefs.language==="en"?en:cn;
  const title=t(titles[kind],english[kind]);
  const input=useRef(null);
  const [busy,working]=useState("");
  const [error,fail]=useState("");
  const [draft,edit]=useState(null);
  const [preview,show]=useState(false);
  const [standard,setStandard]=useState(false);
  const archived=historical || run.archived;
  const mutable=!historical && account.id==="sales" && !isInactive(code);
  const layout=archived ? run.reportTemplates?.[kind] : current;
  const template=standard?null:layout;
  const period=run.period;
  const prior=kind==="salary"?[]:run.mealPeriods ?? (archived?[]:quarter(period).flatMap(m=>archivesA(m).at(-1)?.run || []));
  let reports=[],problem="";
  try { if(ready) reports=reportData(kind,run,prior); }
  catch(e){ problem=e.message; }
  const missing=reports.filter(r=>r.missing).map(r=>r.period);
  const active=reports.find(r=>r.period===period);
  const blocked=!active || busy;
  const valid=draft && validMapping(kind,draft);
  async function upload(file){
    fail("");
    if(!file || !mutable) return;
    if(!/\.xlsx$/i.test(file.name) || file.size>12000000) return fail(t("请选择 12 MB 以内的 .xlsx 模板","Select an .xlsx file up to 12 MB"));
    working(t("小文正在核对表头…","Matching headers…"));
    try {
      const [X,bytes]=await Promise.all([import("xlsx"),file.arrayBuffer()]);
      edit({...detectTemplate(X,bytes,kind),name:file.name});
    } catch(e){ fail(e.message); }
    finally { working(""); }
  }
  function confirm(){
    if(!valid || !mutable || getAccount().id!=="sales" || isInactive(code))return;
    try {
      save(saveTemplate(code,kind,{...draft,by:account.name,at:Date.now()}));
      edit(null);
      setStandard(false);
      fail("");
    } catch { fail(t("无法保存模板，请检查浏览器存储空间。","Unable to save. Check browser storage.")); }
  }
  async function download(){
    if(blocked)return;
    fail("");
    working(t("正在生成 Excel…","Preparing Excel…"));
    try {
      const bytes=workbookBytes(await import("xlsx"),kind,reports,template);
      const a=document.createElement("a");
      a.href=URL.createObjectURL(new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
      a.download=code+"-"+period+"-"+titles[kind]+"-V"+run.version+"-"+run.batch+".xlsx";
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),1500);
    } catch(e){ fail(e.message); }
    finally{working("");}
  }
  return <article className="co-panel pr-report">
    <div className="co-line">
      <div>
        <h2>{title}</h2>
        <p>{period} · {kind==="salary" ? t("应发工资","Gross pay") : t("当月餐补","Monthly allowance")}</p>
      </div>
      {active?<strong>¥{amounts.format(active.totals.at(-1))}</strong>:<p>{problem || t("复核完成后可导出","Available after review")}</p>}
    </div>
    {missing.length>0 && <p>{t("缺少月份","Missing months")} · {missing.join(" / ")}</p>}
    <div className="co-line">
      {layout?<select aria-label={title} value={standard?"standard":"custom"} onChange={e=>setStandard(e.target.value==="standard")}>
        <option value="custom">{layout.name}</option><option value="standard">{t("系统标准模板","Standard template")}</option>
      </select>:<span className="co-meta">{t("系统标准模板","Standard template")}</span>}
      <div className="co-actions">
        <button className="co-btn" disabled={!!blocked} onClick={()=>show(true)}>{t("预览报表","Preview")}</button>
        <button className="co-btn primary" disabled={!!blocked} onClick={download}><Icon name="download"/>{t("导出 Excel","Export Excel")}</button>
      </div>
    </div>
    {mutable && <div className="co-line pr-actions">
      <input type="file" hidden ref={input} accept=".xlsx" aria-label={title} onChange={e=>{upload(e.target.files[0]);e.target.value="";}}/>
      <button className="co-link" disabled={!!busy} onClick={()=>input.current.click()}><Icon name="folder"/>{archived?t("上传下期模板","Upload next template"):current?t("更换模板","Replace template"):t("上传客户模板","Upload client template")}</button>
      {current && <button className="co-link" onClick={()=>edit(current)}>{t("核对列映射","Review mapping")} · {current.by} · {new Date(current.at).toLocaleDateString()} <Icon name="arrow"/></button>}
    </div>}
    {busy && <p role="status">{busy}</p>}
    {error && !draft && <p role="alert">{error}</p>}
    {draft && mutable && <Overlay title={t("小文 · 核对列映射","Wen · Review mapping")} close={()=>edit(null)}>
      <p>{draft.name} · {fields[kind].length} {t("个字段","fields")}</p>
      <div className="pr-grid pr-fields">{fields[kind].map((label,i)=>{
        const n=draft.columns[i];
        const conflict=!n || draft.columns.indexOf(n)!==draft.columns.lastIndexOf(n);
        return <label key={label} style={{"--pr-index":i}}>{t(label,english[label])}
          <select value={n} aria-invalid={conflict} onChange={e=>edit({...draft,columns:draft.columns.map((c,j)=>j===i?Number(e.target.value):c)})}>
            <option value={0}>{t("选择列","Select column")}</option>
            {draft.names.map((name,j)=><option value={j+1} key={j}>{column(j+1)} · {name || "—"}</option>)}
          </select>
        </label>;
      })}</div>
      <div className="co-line">
        <p role={error || !valid?"alert":"status"}>{error || (valid?t("确认后仅在当前公司复用。","Reuse for this company only."):t("请补齐缺失字段，移除重复列。","Resolve missing or duplicate columns."))}</p>
        <button className="co-btn primary" disabled={!valid} onClick={confirm}>{t("确认并保存","Confirm and save")}</button>
      </div>
    </Overlay>}
    {preview && active && <Overlay title={title+" · V"+run.version} close={()=>show(false)}>
      <SheetPreview kind={kind} reports={reports} period={period} layout={template} t={t}/>
      <div className="co-line"><p>{error || template?.name || t("系统标准模板","Standard template")}</p>
        <button className="co-btn primary" disabled={!!blocked} onClick={download}><Icon name="download"/>{t("导出 Excel","Export Excel")}</button>
      </div>
    </Overlay>}
  </article>;
}

export default function PayrollTemplates({row, run=readA(row.month), historical=false}) {
  const [templates,set]=useState(()=>reportTemplates(row.code));
  const ready=!!(run.archived || (row.project?.done && !row.project.waiting && !run.blocker && row.month===run.period));
  return <section className="pr-layout">
    {["salary","meals"].map(kind=><ReportCard key={kind+run.period+run.batch} kind={kind} run={run}
      ready={ready} historical={historical} code={row.code} current={templates[kind]} save={set}/>)}
  </section>;
}
