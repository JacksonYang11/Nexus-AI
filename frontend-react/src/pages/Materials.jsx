import { useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useText } from "./Appearance.jsx";
import { useAccount } from "../accounts.js";
import { tabStore } from "../dataStore.js";
import { Intake, Office } from "../runtime.js";
import { materialItems } from "../materials.js";
import { openPreview } from "../shared/file-preview.jsx";
import BatchReport, { report, exportReport } from "./BatchReport.jsx";
import { CompanyPicker } from "./Cabinet.jsx";
import Icon from "../Icon.jsx";
import wen from "../portraits/avatar-wen.png";
import gui from "../portraits/avatar-gui.png";
import cai from "../portraits/avatar-cai.png";
import shen from "../portraits/avatar-shen.png";
import lan from "../portraits/avatar-lan.png";
import "../styles/batch-action.css";
import "../styles/materials.css";

const portraits = {小文:wen, 小规:gui, 小财:cai, 小审:shen, 阿岚:lan};
const groups = [
  ["all", "全部文件", () => true],
  ["recent", "最近更新", file => !!file.at],
  ["base", "基础档案", file => file.category === "base"],
  ["source", "原始资料", file => file.category === "source"],
  ["result", "数字员工成果", file => file.category === "result"],
  ["archive", "已归档文件", file => file.archived],
];
const pageSize = 20;
const defaults = {query:"", group:"all", status:"", offset:0, company:""};
const normalize = text => text.normalize("NFKC").replace(/\s/g,"").toLowerCase();
const stamp = new Intl.DateTimeFormat("zh-CN", {month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false});

function restore(key, code, month) {
  let saved;
  try { saved = JSON.parse(tabStore.getItem(key)); } catch { /* No session history. */ }
  if (!saved || typeof saved.query !== "string" || (code && saved.company !== code)) return {...defaults, company:code || ""};
  if (saved.month !== month) return {...defaults, company:saved.company};
  return saved;
}

function ReportPreview({row, close}) {
  const ui = useText();
  const dialog = useRef(null);
  useLayoutEffect(()=>{
    const node = dialog.current;
    node.showModal();
    return ()=>node.close();
  },[]);
  return createPortal(<dialog ref={dialog} className="ba-dialog" aria-label={ui("核算报告")}
    onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===dialog.current) close();}}>
    <div className="ba-sheet">
      <header>
        <div><span>{ui(row.name)}　/　{row.month}</span><h2>{ui("核算报告")}</h2></div>
        <button onClick={close} aria-label={ui("关闭报告")}><Icon name="close"/></button>
      </header>
      <div className="ba-content"><BatchReport row={row}/></div>
    </div>
  </dialog>, document.body);
}

function FileRow({file}) {
  const ui = useText();
  const [showReport, setShowReport] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const {title, detail, company, owner, desk, at, status, download, format} = file;
  const caption = ui(company) + " · " + ui(title);
  async function run(action) {
    if (busy) return;
    setError("");
    setBusy(true);
    try { await action(); }
    catch { setError(action === download ? "资料下载失败，请稍后重试" : "资料打开失败，请稍后重试"); }
    finally { setBusy(false); }
  }
  const open = ()=>file.reportRow ? setShowReport(true) : run(file.open);
  const agent = <>
    {portraits[owner] && <img alt="" src={portraits[owner]}/>}
    {ui(owner)}
  </>;
  return <li className="mf-row" data-category={file.category}>
    <button className="mf-file" onClick={open} title={caption}>
      <span className="mf-icon"><Icon name={file.icon}/></span>
      <span className="mf-text">
        <strong>{ui(title)}</strong>
        {detail && <small title={ui(detail)}>{ui(detail)}</small>}
      </span>
    </button>
    <button className="mf-client" title={ui(company)} onClick={()=>Office.company(file.code)}>{ui(company)}</button>
    {desk ? <button className="mf-owner" title={ui("进入工位")} aria-label={ui("进入工位")+" · "+caption+" · "+ui(owner)}
      onClick={()=>run(desk)}>{agent}<Icon name="arrow"/></button> : <span className="mf-owner">{agent}</span>}
    <span className="mf-status" data-pending={/^待|已退回/.test(status)}>{ui(status)}</span>
    <span className="mf-at">{at ? <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>
      {stamp.format(at)}</time> : file.month || ui("长期有效")}</span>
    <span className="mf-actions">
      {download && <button disabled={busy} title={ui("下载")+" "+format}
        aria-label={ui("下载")+" "+format+" · "+caption} onClick={()=>run(download)}><Icon name="download"/></button>}
      <button disabled={busy} onClick={open} aria-label={ui("查看")+" · "+caption}>{ui("查看")}<Icon name="arrow"/></button>
    </span>
    {showReport && file.reportRow && <ReportPreview row={file.reportRow} close={()=>setShowReport(false)}/>}
    {error && <span className="mf-error" role="alert">{ui(error)}</span>}
  </li>;
}

export default function Materials({board}) {
  const account = useAccount();
  return <MaterialLibrary key={account.id} account={account} board={board} code={Office.materialCode}/>;
}

function MaterialLibrary({board,code,account}) {
  const ui = useText();
  const key = "nexus:workbench:view:materials:"+account.id;
  const {month,rows} = board;
  const [view, setView] = useState(()=>restore(key,code,month));
  const [uploadRevision, refresh] = useReducer(n=>n+1,0);
  const toolbar = useRef(null);
  // Local previews are session-only. Payroll and account changes come from useBoard.
  useLayoutEffect(()=>{
    window.addEventListener("intake:files", refresh);
    return ()=>window.removeEventListener("intake:files", refresh);
  },[]);
  const items = useMemo(()=>materialItems(board,{Intake,openPreview,report,exportReport}),[board,uploadRevision]);
  const selected = rows.find(row=>row.code===view.company);
  const company = selected?.code || "";
  const scoped = company ? items.filter(item=>item.code===company) : items;
  const statuses = [...new Set(scoped.map(file=>file.status))];
  const status = statuses.includes(view.status) ? view.status : "";
  const terms = view.query.trim().split(/\s+/).filter(Boolean).map(normalize);
  const matches = scoped.filter(item=>{
    if (status && item.status!==status) return false;
    if (!terms.length) return true;
    const fields = [item.code,item.company,item.title,item.detail,item.owner,item.status,item.month]
      .filter(Boolean).flatMap(value=>[normalize(value),normalize(ui(value))]);
    return terms.every(term=>fields.some(text=>text.includes(term)));
  });
  const group = groups.find(([name])=>name===view.group) || groups[0];
  const visible = matches.filter(group[2]);
  if (view.group==="recent") visible.sort((a,b)=>b.at-a.at);
  const start = Math.min(view.offset,Math.max(0,Math.floor((visible.length-1)/pageSize)*pageSize));
  const change = patch=>setView(prev=>({...prev,offset:0,...patch}));
  useLayoutEffect(()=>{
    if (company !== (Office.materialCode || "")) Office.replaceMaterials(company || undefined);
  },[company]);
  useLayoutEffect(()=>{
    try { tabStore.setItem(key,JSON.stringify({...view,month,company,status,offset:start})); } catch { /* Session only. */ }
  },[key,view,month,company,status,start]);
  const turn = offset=>{
    change({offset});
    toolbar.current.scrollIntoView({block:"start"});
  };
  const canVisitWen = selected && account.id === "sales" && !selected.project?.archived &&
    (selected.project || !Office.projects[company]);
  return <div className="mf-library">
    <div className="mf-tools" ref={toolbar}>
      <div className="mf-picker cabinet">
        <CompanyPicker code={company} rows={rows} onChoose={next=>setView({...defaults,company:next})}/>
      </div>
      <label className="wb-query">
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
        <input type="search" value={view.query} onChange={e=>change({query:e.target.value})}
          aria-label={ui("搜索公司或资料")} placeholder={ui("搜索公司或资料")}/>
      </label>
      <label className="wb-select" data-on={!!status}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round">
          <path d="M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0"/>
        </svg>
        {ui(status || "全部状态")}
        <select aria-label={ui("筛选资料状态")} value={status} onChange={e=>change({status:e.target.value})}>
          <option value="">{ui("全部状态")}</option>
          {statuses.map(value=><option key={value} value={value}>{ui(value)}</option>)}
        </select>
      </label>
      {selected && <button className="wb-button" onClick={()=>Office.company(company)}>{ui("客户详情")}<Icon name="arrow"/></button>}
      {canVisitWen && <button className="wb-button wb-primary" onClick={()=>selected.project ? Office.desk(company,0) : Office.setup(company,0)}>
        {ui("小文工位")}<Icon name="arrow"/></button>}
    </div>
    <div className="mf-body glass">
      <div className="mf-groups" role="group" aria-label={ui("客户资料")}>
        {groups.map(([id,label,test])=><button key={id} aria-pressed={id===group[0]} onClick={()=>change({group:id})}>
          {ui(label)}<small>{matches.filter(test).length}</small></button>)}
      </div>
      {!visible.length ? <div className="mf-empty">
        <Icon name="folder"/>
        <p>{ui(view.query || status ? "没有符合条件的资料" : view.group==="recent" ? "暂无更新记录" : "本月暂无资料")}</p>
        {(view.query || status || view.group!=="all" || company) &&
          <button className="wb-button" onClick={()=>setView(defaults)}>{ui("重置筛选")}</button>}
      </div> : <>
        <div className="mf-head" aria-hidden="true">
          {["资料名称","客户公司","经手人","状态","更新 / 所属期","操作"].map(label=><span key={label}>{ui(label)}</span>)}
        </div>
        <ul className="mf-list">
          {visible.slice(start,start+pageSize).map(file=><FileRow key={file.id} file={file}/>)}
        </ul>
        {visible.length>pageSize && <div className="mf-pages wb-pages">
          <button disabled={!start} onClick={()=>turn(start-pageSize)} aria-label={ui("上一页")}><Icon name="back"/></button>
          {start/pageSize+1} / {Math.ceil(visible.length/pageSize)}
          <button disabled={start+pageSize>=visible.length} onClick={()=>turn(start+pageSize)} aria-label={ui("下一页")}><Icon name="back"/></button>
        </div>}
      </>}
    </div>
  </div>;
}
