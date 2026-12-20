import { useText } from "./Appearance.jsx";
import { useLayoutEffect, useRef, useState } from "react";
import { requestCorrection } from "../aPayroll.js";
import { ImpactComparison } from "./CorrectionReview.jsx";
import { nightRate } from "../ruleEngine.js";
import { useAccount } from "../accounts.js";
import { Office, money } from "../runtime.js";
import Icon from "../Icon.jsx";
import "../styles/monthly-updates.css";

const time = at => new Date(at).toLocaleString("zh-CN",{month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false});
const delta = n => (n > 0 ? "+" : n < 0 ? "−" : "") + money(Math.abs(n));
const fieldText = edit => edit.field === "meal" ? "跨期餐费 G13" : "夜班";
const diffText = edit => edit.from + " → " + edit.to + (edit.field === "meal" ? " 元" : " 班");

export function describeRules(record) {
  const items = record.items?.filter(i => i.kind !== "unchanged") || [];
  const item = items.find(i => /夜餐补助/.test(i.text));
  if (item?.before) {
    const from = nightRate(item.before), to = nightRate(item.text);
    if (from && to) return "夜餐补助 " + from + " → " + to + " 元/班";
  }
  return items.length ? items.length + " 项差异" : record.source;
}

// Derive the feed from the same records that back the detail view. Opening
// an update never starts payroll, alters the draft, or confirms a decision.
function entriesFor(row, manager) {
  const events = [];
  const add = (at, who, title, detail, section, focus) => {
    if (at) events.push({at,who,title,detail,section,focus,row});
  };
  for (const e of row.first?.events || []) add(e.at,e.from,e.action,e.result,"payroll");
  for (const c of row.payroll?.changes || []) {
    const desc = c.field === "rule" ? "规则 V" + c.previousVersion + " → V" + c.version : c.edits.length === 1 ? c.id + " " + fieldText(c) + " " + diffText(c) : "更正 " + c.edits.length + " 处资料";
    add(c.at,c.by + " · " + c.source,desc,"第 " + c.batch + " 批 · " + (c.delta ? delta(c.delta) : "应发不变"),"payroll",{batch:c.batch});
  }
  for (const record of [...row.versions, row.ruleDraft]) {
    if (!record?.at || manager && record.stage && record.stage !== "review") continue;
    const published = !record.stage;
    const version = published ? record.version : record.version + 1;
    const prefix = "V" + version + " · ";
    const detail = describeRules(record);
    const focus = published ? {version} : undefined;
    const rule = (at,by,action) => add(at,by,prefix + action,detail,"rules",focus);
    if (!manager && record.draftedAt) rule(record.draftedAt,record.author+" · "+record.source,"已存草稿");
    if (record.stage === "edit" && record.at !== record.draftedAt) rule(record.at,record.author || record.source,record.checking ? "整版核对" : "已存草稿");
    for (const round of record.returns || []) {
      add(round.submittedAt,round.submittedBy,prefix+"提交审核",describeRules(round),"rules",focus);
      add(round.at,round.reviewer,prefix+"已退回",round.reason,"rules",focus);
    }
    if (record.stage==="returned" && !record.returns?.length) rule(record.at,record.reviewer,"已退回");
    rule(record.submittedAt,record.submittedBy,record.returns?.length?"重新提交审核":"提交审核");
    rule(record.approvedAt,record.approvedBy,"已批准");
    if (record.validation) rule(record.validation.at,record.validation.by,record.validation.ok ? "计算校验通过" : "校验未通过");
    if (published) rule(record.at,record.operator,"规则已发布");
  }
  return events;
}

export function MonthlyUpdates({rows}) {
  const ui = useText();
  const [expanded, expand] = useState(false);
  const manager = useAccount().id === "manager";
  const events = rows.flatMap(row => entriesFor(row,manager)).sort((a,b) => b.at - a.at);
  if (!events.length) return null;
  return <section className="mu-feed glass" aria-label={ui("资料更新")}>
    <button className="mu-label" aria-expanded={expanded} disabled={events.length === 1} onClick={() => expand(!expanded)}>
      <span/>{ui("资料更新")} <small>{events.length}</small>
    </button>
    <div className="mu-items" key={expanded ? "all" : "recent"}>
      {events.slice(0,expanded ? events.length : 1).map(({row,at,who,title,detail,section,focus}) =>
        <button className="mu-event" key={row.code + at + title} onClick={() => Office.company(row.code,section,focus)}>
          <span className="mu-where">{ui(row.name)}</span><span>{ui(title)}</span><span>{ui(detail)}</span>
          <span title={ui(who)}>{who}</span><time>{time(at)}</time><Icon name="arrow"/>
        </button>)}
    </div>
    {events.length > 1 && <button className="mu-all" aria-expanded={expanded} onClick={() => expand(!expanded)}>{ui(expanded ? "收起" : "展开全部")}</button>}
  </section>;
}

function Correction({row, close}) {
  const ui = useText();
  const {payroll:a, project:p} = row;
  const dialog = useRef(null);
  const [batch] = useState(a.batch);
  const [field, setField] = useState(p.waiting ? "meal" : "nights");
  const [person, select] = useState("A-002");
  const [value, edit] = useState("");
  const [reason, explain] = useState("");
  const [error, alert] = useState("");
  const meals = field === "meal", id = meals ? "A-011" : person;
  const staff = a.employees.find(e => e.id === id);
  const before = meals ? a.meal : staff.nights;
  const changed = value.trim() && Number(value) !== before;
  const unit = meals ? "元" : "班";
  useLayoutEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  },[]);
  function submit(e) {
    e.preventDefault();
    if (!changed || !reason.trim()) return;
    try {
      requestCorrection(row.month,{id,field,value,reason,source:"工作台更正",expectedBatch:batch}, change=>{
        if (!change) return;
        close();
        if (p.started && Office.page !== "company") Office.flow("A");
      });
    } catch(err) { alert(err.message); }
  }
  return <dialog className="mu-dialog" ref={dialog} aria-label={ui("更正月度资料")} onCancel={close}
    onClick={e=>{if(e.target===dialog.current)close();}}>
    <form onSubmit={submit}>
      <div className="co-line"><h2>{ui("更正月度资料")}</h2><button className="co-btn" type="button" onClick={close}>{ui("取消")}</button></div>
      <p>{ui("A 公司 ·")} {row.month} {ui("· 第")} {batch} {ui("批")}</p>
      <nav className="co-tabs">{[["nights","考勤 · 夜班"],["meal","用餐 · G13"]].map(([key,title]) =>
        <button key={key} type="button" aria-pressed={field === key} onClick={() => {setField(key);edit("");alert("");}}>{ui(title)}</button>)}</nav>
      <label>{ui("员工编号")}<select value={id} disabled={meals} onChange={e=>{select(e.target.value);edit("");}}>
        {a.employees.map(v=><option key={v.id}>{v.id}</option>)}
      </select></label>
      <label>{ui(meals ? "跨期餐费（元）" : "夜班次数（班）")}
        <input type="number" min="0" max={meals ? 999999 : row.month.endsWith("09") ? 30 : 31}
          placeholder={ui("原值 " + before + " " + unit)} step={meals ? 0.01 : 1} required value={value} onChange={e=>edit(e.target.value)}/></label>
      <label>{ui("更正依据")}<input required maxLength={300} placeholder={ui("写明补充的考勤或餐单依据")} value={reason} onChange={e=>explain(e.target.value)}/></label>
      <div className="mu-preview">
        <span>{id} · {ui(fieldText({field}))}　{before} → {ui(value || "—")} {ui(unit)}</span>
        <strong>{ui(meals ? "餐费单列，应发不变" : changed ? "应发变化 " + delta((Number(value)-before)*staff.rate) : "每班 " + money(staff.rate))}</strong>
      </div>
      {error && <p role="alert">{ui(error)}</p>}
      <button className="co-btn primary" disabled={!changed || !reason.trim()}>{ui("核对更正影响")}</button>
    </form>
  </dialog>;
}

function Revision({change:c, selected}) {
  const ui = useText();
  return <details className="mu-revision" open={selected}>
    <summary>
      <span>{ui("第")} {c.batch-1} → {c.batch} {ui("批")}</span>
      <span>{ui(c.field==="rule" ? "夜餐补助 "+c.from+" → "+c.to+" 元" : c.edits.length===1 ? c.id+" · "+fieldText(c)+"　"+diffText(c) : c.edits.length+" 项更正")}</span>
      <b>{ui(c.delta ? "应发 " + delta(c.delta) : "应发不变")}</b>
    </summary>
    <p>{time(c.at)} · {c.by} · {ui(c.source)}　{ui(c.reason)}</p>
    <ImpactComparison change={c}/>
  </details>;
}

export function AMaterials({row, rules}) {
  const ui = useText();
  const {payroll:a,project:p} = row;
  const account = useAccount();
  const [correct, setCorrect] = useState(false);
  const [show, setShow] = useState(false);
  const latest = row.versions.at(-1);
  const editable = account.id === "sales" && !p.takenBy && !p.awaitingSource && !a.blocker && !a.archived && !p.archived && !p.active;
  const selected = Office.getSnapshot().focus?.batch;
  const initial = a.changes.at(-1);
  const previous = selected && selected !== a.batch;
  const rest = a.changes.slice(0,-1).reverse();
  return <section className="mu-scope" aria-label={ui("本期核算依据")}>
    <div className="co-line">
      <div className="mu-period">
        <strong>{row.month} {ui("· 第")} {a.batch} {ui("批")}</strong>
        <button onClick={a.blocker ? rules : () => Office.company("A","rules",{version:a.version})}>{ui(a.blocker ? "规则待核实" : "V" + a.version + (a.locked ? " 已锁定" : " 当期适用") + " · " + a.effectiveDate + " 起")} <Icon name="arrow"/></button>
        {latest.version !== a.version && <small>V{latest.version} · {ui(latest.effectiveDate || "日期待核")} {ui("起")}</small>}
      </div>
      <div className="co-actions">
        <button className="co-btn" onClick={()=>setShow(!show)} aria-expanded={show}>{ui(show ? "收起明细" : "夜班明细")}</button>
        {editable && <button className="co-btn" onClick={()=>setCorrect(true)}>{ui(p.waiting ? "退回更正" : "更正资料")}</button>}
      </div>
    </div>
    <div className="mu-stats">
      <span>{ui("考勤")} <b>{a.employees.length} {ui("人")}</b></span>
      <span>{ui("夜班")} <b>{a.nights} {ui("班")}</b></span>
      <span>{ui("夜餐标准")} <b>{ui(a.blocker ? "待核" : money(a.rate) + " / 班")}</b></span>
      <span>{ui("跨期餐费 G13")} <b>{money(a.meal)}</b></span>
    </div>
    <p>{a.blocker && <strong className="co-alert">{a.blocker}　</strong>}{ui(a.note)}</p>
    {show && <div className="mu-table">
      {a.employees.map(e=><div key={e.id} className="mu-row" data-updated={e.updated}>
        <span>{e.id}</span>
        <span>{e.updated && <del>{e.originalNights}</del>} {e.nights} {ui("班 ×")} {a.blocker ? "—" : money(e.rate)}</span>
        <span>{ui(a.blocker ? "待核实" : money(e.amount))}</span>
      </div>)}
    </div>}
    {initial && <>
      <Revision key={initial.batch} change={initial} selected={!previous}/>
      {rest.length>0 && <details open={!!previous} className="mu-older">
        <summary>{ui("往期修订 ·")} {rest.length} {ui("次")}</summary>
        {rest.map(c=><Revision key={c.batch} change={c} selected={selected === c.batch}/>)}
      </details>}
    </>}
    {correct && editable && <Correction row={row} close={()=>setCorrect(false)}/>}
  </section>;
}
