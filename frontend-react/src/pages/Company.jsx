import RuleBook from "./RuleBook.jsx";
import { useText } from "./Appearance.jsx";
import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Docs, Office, ProjectFlow, RawRecognition, Intake, money } from "../runtime.js";
import { accounts, useAccount } from "../accounts.js";
import { confirmInput, archive, setDelivery } from "../board.js";
import { month as selectedMonth } from "../boardState.js";
import { RuleRecord } from "./RuleReview.jsx";

import Icon from "../Icon.jsx";
import ArchiveHistory from "./ArchiveHistory.jsx";
import PayrollTemplates from "./PayrollTemplates.jsx";
import { viewASource } from "../shared/a-source.js";
import Flow from "./Flow.jsx";
import FirstPayroll from "./FirstPayroll.jsx";
import BatchAction from "./BatchAction.jsx";
import BatchReport from "./BatchReport.jsx";
import { AMaterials } from "./MonthlyUpdates.jsx";
import Personnel from "./Personnel.jsx";
import MonthlyForms, { FirstForms } from "./MonthlyForms.jsx";
import "../styles/company.css";

const tabs = ["当期算薪", "规则与标准", "员工档案", "输出模板", "交接记录"];
// Opening the office or client files is a detour. Keep only
// the immediate return context in memory, never in URLs or persistent storage.
const CompanyView = createContext(null);
let returnView = null;

function useViewState(field, fallback) {
  const view = useContext(CompanyView);
  const [value, setValue] = useState(() => view[field] ?? fallback);
  useLayoutEffect(() => { view[field] = value; }, [view, field, value]);
  return [value, setValue];
}

function stamp(time) {
  if (!time || !Number.isFinite(new Date(time).getTime())) return "时间未记录";
  return new Date(time).toLocaleString("zh-CN", { hour12: false });
}
const versionName = version => /^\d+$/.test(version) ? "V" + version : version;
const lines = text => text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
function clauses(code, item) {
  if (item?.summary) return item.summary;
  if (!Docs.list(code).length) return "";
  return Docs.data(code, "rules").rows.map(row => row.join("　")).join("\n");
}

function Clauses({ text, items }) {
  const ui = useText();
  const active = items?.filter(item => item.kind !== "removed");
  return <ol className="co-clauses">{lines(text).map((line,i) => <li key={i}>
    {line}
    {active?.[i]?.resolution && <p className="co-success">
      {ui("已核实 ·")} {active[i].resolution}　{active[i].by} · {stamp(active[i].at)}
    </p>}
  </li>)}</ol>;
}

// The existing upload wizard and table own their DOM. Keep their hosts stable
// across progress notifications, including a pause for a single-cell decision.
function Evidence({ code, target, canUpload, onLocate, section = "month" }) {
  const ui = useText();
  const view = useContext(CompanyView);
  const pane = useRef(null);
  const table = useRef(null);
  const intake = useRef(null);
  const { key, focus } = target;
  useLayoutEffect(() => {
    const host = table.current;
    if (canUpload) {
      intake.current = Intake.mount(code, {
        pane: pane.current, flow: false, manual() {},
        current: () => host.querySelector(".pay-doc")?.dataset.key || "attendance",
        open: (sheet, id) => Docs.mount(host,code,0,sheet,id ? { key:sheet, focus:id } : null),
      });
    }
    const children = [...pane.current.querySelectorAll("#uploadIntake,#toggleIntake,#intakeFiles,[data-raw-a],.intake,#intakeDialog")];
    return () => {
      intake.current?.close();
      RawRecognition.close();
      children.forEach(el => el.remove());
    };
  }, [code, canUpload]);
  useLayoutEffect(() => {
    intake.current?.leave();
    const host = table.current;
    // Each issue gets its own sheet. A newly raised question must still
    // open at the relevant cell even if a different document was open.
    const slot = [section,key,focus].join(":");
    const savedSheet = view[slot];
    const locate = focus && !savedSheet;
    Docs.mount(host, code, 0, savedSheet || key, locate ? { key, focus } : null);
    const frame = locate && requestAnimationFrame(() => {
      table.current?.querySelector(".pd-selected")?.scrollIntoView({ block:"nearest", inline:"nearest" });
    });
    if (onLocate) onLocate.current = () => {
      intake.current?.leave();
      Docs.focus(table.current,code,{ key,focus });
      table.current.scrollIntoView({ block:"nearest",behavior:"smooth" });
    };
    return () => {
      if (frame) cancelAnimationFrame(frame);
      view[slot] = host.querySelector(".pay-doc")?.dataset.key;
    };
  }, [code,key,focus,onLocate,section,view]);
  return <section id="evidence" ref={pane} aria-label={ui("核对原始凭证")}>
    <div className="evidence-tools"><h3>{ui(canUpload ? "月度资料" : "原始凭证")}</h3>
      <button id="resumeFollow" hidden/>
    </div>
    <div id="sourceTable" ref={table}/>
    <section id="evidenceDetail" hidden/>
  </section>;
}

function Month({ row, board, onStart, rules }) {
  const ui = useText();
  const { code, project, gate } = row;
  const manager = useAccount().id === "manager";
  const canDecide = manager === !!project?.takenBy && !(manager && gate === "review");
  const locator = useRef(null);
  const [approvalError, setApprovalError] = useState("");
  if (!project) return <section className="co-panel">
    <h2>{board.month} {ui("· 暂无月度资料")}</h2>
    <p className="co-note">{ui(code === "A" ? "A 公司目前可查 2026 年 8 月和 9 月的工资资料。" : "这家公司本月还没有算薪资料。")}</p>
    {Docs.list(code).length ? <button className="co-btn" onClick={() => board.setMonth("2026-08")}>{ui("查看 2026 年 8 月")}</button> :
      <button className="co-btn" onClick={rules}>{ui(row.versions?.length ? "查看规则版本" : "导入规则")}</button>}
  </section>;
  // The office and web entry points mount the same live project. Batch
  // exceptions retain their scoped review actions and company-specific gates.
  if (!project.groupId && !row.batchGate) {
    const focus = Office.getSnapshot().focus;
    return <>
      <Flow key={code + board.month} code={code} company={row} request={focus?.key ? {basis:focus} : null}
        onStart={() => onStart([code])} />
      {row.payroll && <details className="mp-extra" open={!!focus?.batch}>
        <summary>{ui("本期核算依据")} · {ui("夜班明细")} / {ui("更正资料")}</summary>
        <AMaterials row={row} rules={rules}/>
      </details>}
      <ArchiveHistory row={row}/>
    </>;
  }
  const question = project.waiting && !gate ? ProjectFlow.question(code) : null;
  const target = question ? ProjectFlow.evidence(code) : {
    key:project.done ? "salary" : row.batchGate?.kind === "rule" ? "rules" : row.batchGate ? "onsite" : "attendance"
  };
  const flow = () => Office.flow(code);
  async function proceed() {
    if (!canDecide) return;
    // Only a decision opened from the dashboard returns there automatically.
    // Stay on the evidence if a gate rejects the operation.
    let accepted = false;
    if (gate === "review") accepted = await archive(code);
    else if (gate === "input") accepted = await confirmInput(code);
    else if (question && project.waiting && ProjectFlow.evidence(code).focus === target.focus) {
      ProjectFlow.answer(code,question.confirm);
      accepted = !!project.decisions[target.focus];
    }
    if (!accepted) {
      setApprovalError("当前步骤未通过核对，请查看流转记录。");
      return;
    }
    if (window.history.state?.opener?.selector?.startsWith(".wb-decision[")) Office.board();
    else if (gate !== "review") flow();
  }
  return <>
    <div className="co-line co-task" data-alert={!!question || !!row.batchGate}>
      <div><h2>{ui(question?.heading || row.issue || (row.canStart ? "核对本月资料" : row.status))}</h2>
        <p>{ui(row.batchGate?.message || question?.message || (gate === "input" ? "小文已整理本月资料，小审已完成初核。请核对下表，确认后由小财试算。" :
          gate === "review" && project.takenBy ? "小审已复核，请交还业务员确认归档。" :
          gate === "review" ? "小审已复核。请核对工资明细和交接记录，再确认归档。" :
          row.canStart ? row.payroll ? "小文将核对本月资料。如需更正夜班次数，请先上传考勤表并确认更改。" : "小文将按已有资料核对。新上传的文件仅供预览。" :
          project.archived ? "本月结果已归档，可查阅核算明细和交接记录。" : "可查看办理进度和原始凭证。"))}</p>
      </div>
      <div className="co-actions">
        {question && <button className="co-btn" onClick={() => locator.current?.()}>{ui(target.label || "定位问题")}</button>}
        {question && code === "A" && <button className="co-btn" onClick={() => RawRecognition.open({results:true, issueCell:"G13"})}>{ui("原件 G13")}</button>}
        {manager && !row.batchGate && (gate === "input" || question || (gate === "review" && project.takenBy)) &&
          <button className="co-btn" onClick={()=>ProjectFlow.takeOver(code,!project.takenBy)}>
            {ui(project.takenBy ? "交还业务员" : "接管本次核对")}
          </button>}
        {row.canStart ? <button className="co-btn primary" onClick={() => onStart([code])}>{ui("识别本月资料")} <Icon name="arrow"/></button> : <>
          <button className="co-btn" onClick={flow}>{ui(project.done ? "查看报告" : "查看流转")} <Icon name="arrow"/></button>
          {(project.groupId || row.batchGate || code !== "A") && (gate || question || project.done) ? <BatchAction row={row}/> : <>
            {(gate || question) && !canDecide && !(gate === "review" && project.takenBy) && <span className="co-note">{ui("等待")}{ui(manager ? "业务员" : "审核经理")}{ui("确认")}</span>}
            {(gate || question) && canDecide && <button className="co-btn primary" disabled={!!row.payroll?.blocker} onClick={proceed}>
              {ui(gate === "input" ? "确认资料并计算" : gate === "review" ? "确认结果并归档" : question.confirm)}</button>}
          </>}
        </>}
      </div>
    </div>
    {approvalError && <p role="alert">{approvalError}</p>}
    {project.awaitingSource && !manager && <button className="co-btn primary" onClick={ProjectFlow.resumeSource}>{ui("选择算薪资料")}</button>}
    {project.sourceReview && <button className="co-btn" onClick={()=>viewASource(project.sourceReview)}>{ui("查看资料核对记录")} <Icon name="arrow"/></button>}
    <ArchiveHistory row={row}/>
    {row.payroll && <AMaterials row={row} rules={rules}/>}
    <Evidence code={code} target={target} canUpload={!project.started || (gate === "input" && !row.batchGate)} onLocate={locator}
      key={((!project.started || gate === "input") ? "upload" : "proof") + (row.payroll?.batch || "")}/>
  </>;
}

const logFilters = ["全部", "交接", "问题复盘", "规则发布"];

function issueGroups(log) {
  const groups = new Map();
  for (const event of log) {
    if (!event.issueId) continue;
    const key = event.issueId + "-" + (event.batch || 1);
    if (!groups.has(key)) groups.set(key, { key, first:event });
    const group = groups.get(key);
    if (event.type === "请示") group.request = event;
    if (event.type === "决策" || event.type === "暂停") group.answer = event;
    if (event.type === "交接") group.transfer = event;
  }
  return [...groups.values()].reverse();
}

function IssueReview({ group, open, batch }) {
  const ui = useText();
  const { first, request, answer, transfer } = group;
  const historical = batch && (first.batch || 1) < batch;
  const resolved = answer?.type === "决策";
  const route = [first.from, first.to, request?.to].filter(Boolean).map(ProjectFlow.actorName);
  const proof = Docs.evidence(first.issueId) || first;
  return <article className="co-event">
    <div>
      <time>{stamp(first.at)}{batch && " · 第 " + (first.batch || 1) + " 批"}</time>
      <b>{route.join(" → ")}</b>
      {answer && <time>{stamp(answer.at)} · {resolved ? "已确认" : "已暂缓"}</time>}
    </div>
    <div>
      <strong className={resolved ? "" : "co-alert"}>{ui(first.issue || first.work)}</strong>
      {request && <p>{request.work}</p>}
      <p className="co-result">{ui(historical ? "历史批次 · " + (answer?.decision || "已更正，重新核对") : answer ?
        ProjectFlow.actorName(answer.from) + " · " + answer.decision + (transfer ? "，交由" + transfer.to + "继续处理" : "") :
        "等待" + ProjectFlow.actorName(request?.to || first.to) + "确认")}</p>
      {resolved && answer.result && <p>{ui(answer.result)}</p>}
      {(answer?.outstanding || request?.outstanding) && <p>{answer?.outstanding || request.outstanding}</p>}
      <div className="co-actions">
        {historical ?
          <button className="co-link" onClick={() => Office.company("A","payroll",{batch:(first.batch || 1)+1})}>{ui("查看本次更正")} <Icon name="arrow"/></button> :
          <button className="co-link" onClick={() => open(proof)}>{ui(proof.label || first.source || "原始凭证")} <Icon name="arrow"/></button>}
        {first.issueId === "meals" && <button className="co-link"
          onClick={() => RawRecognition.open({ results:true, issueCell:"G13" })}>{ui("查看原件 G13")} <Icon name="arrow"/></button>}
      </div>
    </div>
  </article>;
}

function Journal({ row, filter, setFilter }) {
  const ui = useText();
  const [proof, setProof] = useViewState("journalProof", null);
  const open = item => setProof(item ? { key:item.key, focus:item.focus } : null);
  const [limit, show] = useViewState("journalLimit", 6);
  const log = row.project ? [...ProjectFlow.history(row.code)] : (row.setup?.events || []).map(item => ({
    ...item, type:"交接", work:item.action,
  }));
  for (const item of row.first?.events || []) log.push({...item, type:"交接", work:item.action});
  const versions = (row.versions || []).filter(v => v.at).map(v => ({
    at:v.at, from:v.operator, to:v.submittedBy || "小规",
    work:"发布规则 " + versionName(v.version), result:[v.source,v.scope,v.effectiveDate && v.effectiveDate + " 起"].filter(Boolean).join(" · "), version:v,
  }));
  const manager = accounts.find(a => a.id === "manager").name;
  function approvalLog(item) {
    if (item.submittedAt) log.push({type:"交接", at:item.submittedAt, from:item.submittedBy || "小规",
      to:item.approvedBy || item.reviewer || manager, work:"提交规则审核", result:item.source});
    if (item.approvedAt) log.push({type:"交接", at:item.approvedAt, from:item.approvedBy, to:"小规",
      work:"批准规则", result:item.items?.length + " 项全部确认"});
    if (item.validation?.at) log.push({type:"交接", at:item.validation.at, from:item.validation.by, to:"小规",
      work:"规则计算校验" + (item.validation.ok ? "通过" : "未通过"),
      result:item.validation.checks.map(v => v.label + " · " + (v.error || v.expression + (v.actual != null ? " = " + v.actual : ""))).join("；")});
  }
  for (const item of [...row.versions, row.ruleDraft]) {
    if (!item) continue;
    if (item.stage !== "returned") approvalLog(item);
    for (const rejection of item.returns || []) {
      approvalLog(rejection);
      log.push({type:"交接", at:rejection.at, from:rejection.reviewer, to:rejection.submittedBy, work:"退回修改", result:rejection.reason});
    }
  }
  const entries = {
    "全部": [...log,...versions].reverse().sort((a,b) => (b.at || 0) - (a.at || 0)),
    "交接": [...log.filter(item => item.type === "交接"), ...versions.filter(item => item.to)].reverse().sort((a,b) => b.at - a.at),
    "问题复盘": issueGroups(log),
    "规则发布": versions.reverse(),
  }[filter];
  useLayoutEffect(() => () => RawRecognition.close(), []);
  if (proof) return <>
    <button className="co-link" onClick={() => open(null)}><Icon name="back"/>{ui("返回")}{ui(filter === "全部" ? "交接记录" : filter)}</button>
    <Evidence code={row.code} section="journal" target={proof}/>
  </>;
  return <section className="co-panel">
    <div className="co-line">
      <h2>{ui("交接记录 ·")} {entries.length}</h2>
      <nav className="co-filters" aria-label={ui("筛选交接记录")}>{logFilters.map(name =>
        <button key={name} aria-pressed={name === filter} onClick={() => { setFilter(name); show(6); }}>{ui(name)}</button>)}</nav>
    </div>
    {!entries.length && <p className="co-note">{ui("暂无")}{ui(filter === "全部" ? "" : filter)}{ui("记录。")}</p>}
    {entries.slice(0,limit).map((item,i) => filter === "问题复盘" ?
      <IssueReview key={item.key} batch={row.payroll?.batch} group={item} open={open}/> :
      <article key={filter + i} className="co-event">
        <div><time>{stamp(item.at)}</time><b>{[item.from,item.to].filter(Boolean).map(ProjectFlow.actorName).join(" → ")}</b></div>
        <div><strong>{ui(item.work)}</strong>
          {item.issue && item.issue !== item.work && <p className="co-alert">{ui(item.issue)}</p>}
          {item.decision && item.decision !== item.work && <p>{ui(item.decision)}</p>}
          {item.result && item.result !== item.work && <p>{ui(item.result)}</p>}
          {item.outstanding && <p>{ui(item.outstanding)}</p>}
          {item.key && <button className="co-link" onClick={() => open(item)}>{ui(item.source || "原始凭证")} <Icon name="arrow"/></button>}
          {item.version && <details><summary>{ui("查看条款")}</summary><RuleRecord data={item.version}/><Clauses text={item.version.summary} items={item.version.items}/></details>}
        </div>
      </article>)}
    {entries.length > limit && <button className="co-link" onClick={() => show(limit+6)}>{ui("加载更多 · 还剩")} {entries.length-limit} {ui("条")}</button>}
  </section>;
}

function Outputs({ row }) {
  const ui = useText();
  const [chosen, choose] = useViewState("template", null);
  const docs = row.project ? Docs.list(row.code).filter(d => d.role >= 2) : [];
  if (chosen) return <>
    <button className="co-link" onClick={() => choose(null)}><Icon name="back"/>{ui("输出模板")}</button>
    <Evidence code={row.code} section="template" target={{ key:chosen }}/>
  </>;
  return <section className="co-panel">
    <h2>{ui("输出模板")}</h2>
    {!docs.length && <p className="co-note">{ui("暂无输出模板。")}</p>}
    {docs.map(d => <article className="co-output" key={d.key}>
      <h3>{ui(d.title)}</h3>
      <p>{ui(Docs.data(row.code,d.key).columns.join("　/　"))}</p>
      <div className="co-actions">
        <button className="co-btn" onClick={() => choose(d.key)}>{ui("预览报表")}</button>
        <button className="co-btn" onClick={() => Docs.export(row.code,d.key)}><Icon name="download"/>{ui("导出 CSV")}</button>
      </div>
    </article>)}
  </section>;
}

const deliveryDates = [
  ["input", "资料截止"], ["payroll", "算薪截止"],
  ["confirm", "客户确认"], ["pay", "发放日期"],
];

function DeliverySettings({ row, month, close }) {
  const ui = useText();
  const dialog = useRef(null);
  const [error, setError] = useState("");
  useLayoutEffect(() => {
    const target = dialog.current;
    target.showModal();
    return () => target.close();
  }, []);
  const [saving, setSaving] = useState(false);
  async function save(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await setDelivery(row.code, month, values);
      close();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }
  return <dialog className="wb-modal co-delivery" ref={dialog} aria-label={ui("交付设置")}
    onCancel={e => { e.preventDefault(); close(); }}
    onClick={e => { if (e.target === dialog.current) close(); }}>
    <div>
      <header><h2>{ui("交付设置")}</h2>
        <button onClick={close} aria-label={ui("关闭交付设置")}><Icon name="close"/></button>
      </header>
      <p>{ui(row.name)}　/　{month}</p>
      <form onSubmit={save} onChange={() => setError("")}>
        <div className="co-dates">
          {deliveryDates.map(([id,label]) => <label key={id}>{ui(label)}
            <input type="date" name={id} defaultValue={row.delivery?.[id] || ""}
              min="1900-01-01" max="9999-12-31"/>
          </label>)}
        </div>
        <label>{ui("交付负责人")}
          <input name="owner" placeholder={ui("填写负责人（选填）")} maxLength={40}
            autoComplete="off" defaultValue={row.delivery?.owner || ""}/>
        </label>
        {error && <p role="alert">{ui(error)}</p>}
        <footer>
          <button type="button" className="wb-button" onClick={close}>{ui("取消")}</button>
          <button className="wb-button wb-primary" disabled={saving}>{ui("保存设置")}</button>
        </footer>
      </form>
    </div>
  </dialog>;
}

function CompanyProfile({ row }) {
  const ui = useText();
  const data = row.setup;
  const manager = useAccount().id === "manager";
  const reviewing = row.ruleDraft?.stage === "review";
  const message = reviewing ? row.rule : row.ruleDraft?.stage === "returned" ? "规则已退回，等待业务员修改。" :
    row.ruleDraft ? "小规的规则草稿已保存在本机。" : row.configured ? "档案与薪资规则已就绪。"  :
    "小文已提交资料，等待小规制定并审核规则。";
  const fields = data && [
    ["服务类型",data.service], ["计薪方式",data.period], ["计薪基数",data.base],
    ["标准工时 / 天数",data.attendance], ["发薪日",data.payDay], ["补贴与扣减",data.extras],
    ["员工表",data.attachments.join("、")], ["资料更新时间",stamp(data.updatedAt)],
  ];
  return <section className="co-panel">
    <div className="co-line">
      <h2>{ui("公司资料")}</h2>
      <div className="co-actions">
        {(data || !manager) && <button className={"co-btn" + (!data ? " primary" : "")} onClick={() => Office.setup(row.code, 0)}>
          {ui("小文 ·")} {ui(manager || reviewing ? "查看资料" : data ? "更新资料" : "补充资料")}<Icon name="arrow"/>
        </button>}
        {(data || row.versions.length > 0) && <button className="co-btn primary" onClick={() => Office.setup(row.code, 1)}>
          {ui("小规 ·")} {ui(reviewing && manager ? (row.ruleDraft.approvedAt ? "校验与发布" : "审核规则") : manager || reviewing || row.configured ? "查看规则" : "制定规则")}<Icon name="arrow"/>
        </button>}
      </div>
    </div>
    {data ? <>
      <dl className="co-record">{fields.map(([key,value]) =>
        <div key={key}><dt>{ui(key)}</dt><dd>{ui(value || "—")}</dd></div>)}</dl>
      <p className="co-note">{ui(message)}</p>
    </> : <p className="co-note">{ui("先由小文整理公司资料和计薪规则。")}</p>}
  </section>;
}

function InactiveHistory({row, board}) {
  const ui = useText();
  const requestedVersion = Office.getSnapshot().focus?.version;
  const hasPayroll = row.project?.archived || row.first?.archivedAt;
  return <div className="wb-co">
    <header className="co-line">
      <button className="co-btn" onClick={Office.clients}><Icon name="back"/>{ui("客户列表")}</button>
      <h1>{ui(row.name)}</h1><strong>{ui("已停用")}</strong>
    </header>
    <div className="co-actions">{row.history.map(record=>
      <button key={record.month} className={"co-btn"+(board.month===record.month?" primary":"")}
        onClick={()=>board.setMonth(record.month)}>{record.month}</button>)}
    </div>
    <ArchiveHistory row={row} history readOnly/>
    {hasPayroll && row.project?.archived && <section className="co-panel"><BatchReport row={row}/></section>}
    {hasPayroll && row.first?.archivedAt && <FirstPayroll key={row.month} row={row}/>}
    <section className="co-panel"><h2>{ui("规则版本")}</h2>
      {[...row.versions].reverse().map(v=><details key={v.version} className="rule-review-fold" open={v.version===requestedVersion}>
        <summary>V{v.version} · {ui(v.operator || "系统导入")} {v.at ? stamp(v.at) : ""}</summary>
        <Clauses text={clauses(row.code,v)} items={v.items}/>
      </details>)}
    </section>
  </div>;
}

const sectionIndex = {payroll:0, rules:1, people:2, templates:3, history:4};
function Detail({ row,board,onStart }) {
  const ui = useText();
  const [settings, showSettings] = useState(false);
  const [filter, setFilter] = useViewState("journalFilter", "全部");
  const {section,focus} = Office.getSnapshot();
  const view = useContext(CompanyView);
  const account = useAccount();
  const [tab, setTab] = useViewState("tab", sectionIndex[section] ?? 0);
  const [sheet, setSheet] = useViewState("sheet", view.changedMonth || section==="people" ? undefined : focus);
  const [personFocus, setPersonFocus] = useViewState("personFocus", !view.changedMonth && section==="people" ? focus : undefined);
  const [working, setWorking] = useViewState("working", !view.changedMonth && !!(focus?.collaborate || focus?.resumeSource));
  const launch = useRef(!view.changedMonth && focus?.start);
  const { project,code } = row;
  const profile = !Object.hasOwn(Office.projects, code);
  const blocked = row.payroll?.blocker || row.batchGate || project?.waiting;
  const doc = project && !blocked ? Docs.data(code,"salary") : null;
  const total = doc?.rows.length && doc.total != null ? doc.rows.reduce((sum,r) => sum + Number(r[doc.total]),0) : null;
  const amount = Number.isFinite(total) ? "¥" + total.toLocaleString("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2}) : "—";
  const amountLabel = code==="C" ? "预计基础工资" : code==="B" ? "参考应发" : project?.done ? "应发合计" : "试算预览";
  const periodRule = row.payroll && !row.payroll.blocker && !row.ruleDraft;
  const info = [["员工人数",row.count || "—"],[amountLabel,amount],[periodRule ? "当月适用规则" : "规则状态",periodRule ? "V" + row.payroll.version + " · " + row.rule : row.rule],["当前经办",row.owner || "—"]];
  if (profile) info[1] = row.first?.total != null ? ["预计应发",money(row.first.total)] : ["计薪方式", row.setup?.period || "—"];
  const available = !!project || (profile && (row.configured || row.first));
  const canCollaborate = account.id === "sales" || project?.started || (row.first && row.first.stage !== "idle");
  const collaboration = tab === 0 && working && available && !!canCollaborate;
  useLayoutEffect(() => {
    if (collaboration && project?.awaitingSource && account.id==="sales") ProjectFlow.resumeSource();
  },[collaboration,project,account.id]);
  function switchTab(index) {
    setWorking(false);
    setTab(index);
  }
  function enter(start) {
    if (!available || !canCollaborate) return;
    window.dispatchEvent(new Event("company:collaborating"));
    setTab(0);
    setWorking(true);
    if (start && account.id === "sales" && row.canStart && !project?.started) onStart([code]);
  }
  useLayoutEffect(() => {
    if (launch.current && available) {
      launch.current = false;
      enter(true);
    }
    const matches = data => data?.code === code && (!data.month || data.month === board.month);
    function show({detail}) {
      if (!matches(detail)) return;
      if (detail.section==="people") setPersonFocus(detail);
      else if (!detail.section || detail.section==="payroll") setSheet(detail);
      switchTab(sectionIndex[detail.section] ?? 0);
    }
    function run({detail}) {
      if (matches(detail)) enter(detail.start);
    }
    window.addEventListener("company:sheet",show);
    window.addEventListener("company:collaborate",run);
    return () => {
      window.removeEventListener("company:sheet",show);
      window.removeEventListener("company:collaborate",run);
    };
  },[row,account.id,board.month]);
  const run = canCollaborate ? () => enter(true) : null;
  return <div className="wb-co" data-month-room={!!collaboration}>
    <header className="co-line">
      <button className="co-btn" onClick={history.state?.office ? Office.back : Office.customerList}><Icon name="back"/>{ui("返回")}</button>
      {project?.groupId && <button className="co-btn" onClick={Office.payroll}>{ui("批量算薪")} <Icon name="arrow"/></button>}
      <h1>{ui(row.name)}</h1>
      <strong data-state={row.state}>{ui(row.status)}</strong>
      <button type="button" className="co-btn" onClick={() => Office.materials(code)}>
        <Icon name="folder"/>{ui("客户资料")}
      </button>
      <button className="co-btn co-delivery-open" aria-label={ui("交付设置")} onClick={() => showSettings(true)}>
        <Icon name="calendar"/>{ui("交付设置")}{row.dueDate && <small>{row.dueLabel} {row.dueDate}</small>}
      </button>
    </header>
    {settings && <DeliverySettings row={row} month={board.month} close={() => showSettings(false)}/>}
    <dl className="co-stats">{info.map(([label,val]) => <div key={label}><dt>{ui(label)}</dt><dd>{ui(val)}</dd></div>)}</dl>
    <div className="co-workspace">
    <div id="companyAssistantHost"/>
    <div className="co-business">
    <nav className="co-tabs" aria-label={ui("公司资料")}>{tabs.map((name,i) =>
      <button key={name} aria-pressed={tab === i} onClick={() => switchTab(i)}>{ui(profile && i === 0 && !row.configured && !row.first ? "公司资料" : name)}</button>)}
      {collaboration && <button className="co-return-forms" onClick={()=>switchTab(0)}><Icon name="back"/>{ui("返回表单")}</button>}
      {profile && (row.configured || row.first) && <button aria-pressed={tab===5} onClick={()=>switchTab(5)}>{ui("公司资料")}</button>}
    </nav>
    {tab===5 && <CompanyProfile row={row}/>}
    {tab===0 && available && !collaboration && (profile
      ? <FirstForms row={row} onRun={run}/>
      : <>
        <MonthlyForms row={row} focus={sheet} onSheet={setSheet} onRun={run}/>
        {row.payroll && <details className="mp-extra" open={!!sheet?.batch}>
          <summary>{ui("本期核算依据")} · {ui("夜班明细")} / {ui("更正资料")}</summary>
          <AMaterials row={row} rules={()=>switchTab(1)}/>
        </details>}
        <ArchiveHistory row={row}/>
      </>)}
    {tab===0 && (!available || collaboration) && (profile ? (row.configured || row.first ? <FirstPayroll key={code+board.month} row={row} board={board}/> : <CompanyProfile row={row}/>) : <Month {...{row,board,onStart}} rules={() => switchTab(1)}/>)}
    {tab===1 && row.batchGate?.kind === "rule" && row.batchGate.stage !== "existing" &&
      <div className="co-line co-task" data-alert="true">
        <div><h2>{ui(row.batchGate.title)}</h2><p>{ui(row.batchGate.message)}</p></div>

      </div>}
    {tab===1 && (profile && !row.setup && !row.versions.length ?
      <CompanyProfile row={row}/> : <RuleBook row={row}/>)}
    {tab===2 && <Personnel row={row} useViewState={useViewState} focus={personFocus}/>}
    {tab===3 && <>{row.payroll&&<PayrollTemplates row={row}/>}<Outputs row={row}/></>}
    {tab===4 && <ArchiveHistory row={row} history/>}
    {tab===4 && <Journal row={row} filter={filter} setFilter={setFilter}/>}
    </div>
    </div>
  </div>;
}

export default function Company(props) {
  return props.row.inactive ? <InactiveHistory {...props}/> : <ActiveCompany {...props}/>;
}

function ActiveCompany(props) {
  const { section,focus } = Office.getSnapshot();
  const account = useAccount();
  const previous = useRef(null);
  // A notification or a spoken request may change the period just before
  // navigation. Wait for that snapshot before consuming its launch or cell.
  const pendingPeriod = !previous.current && props.board.month !== selectedMonth;
  const scope = [account.id,props.board.month,props.row.code,section,focus?.version,focus?.batch,focus?.submittedAt].join(":");
  const view = useMemo(() => {
    const last = previous.current;
    if (last && last.account === account.id && last.code === props.row.code && last.month !== props.board.month)
      return {tab:last.view.tab, sheet:{key:last.view.sheet?.key}, changedMonth:true};
    const returning = ["home", "materials"].includes(Office.getSnapshot().returningFrom);
    return returning && returnView?.scope === scope ? returnView.view : {};
  }, [scope]);
  useLayoutEffect(() => {
    if (pendingPeriod) return;
    previous.current = {account:account.id,code:props.row.code,month:props.board.month,view};
    returnView = null;
    return () => {
      if (["home", "materials"].includes(Office.page)) returnView = { scope, view };
    };
  }, [scope, view, pendingPeriod]);
  if (pendingPeriod) return null;
  return <CompanyView.Provider value={view}><Detail key={scope} {...props}/></CompanyView.Provider>;
}
