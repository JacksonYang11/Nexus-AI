import RuleChat from "./RuleChat.jsx";
import { useText } from "./Appearance.jsx";
import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Docs, Office, ProjectFlow, RawRecognition, Intake, money } from "../runtime.js";
import { accounts, useAccount } from "../accounts.js";
import { confirmInput, archive, setDelivery } from "../board.js";
import { RuleRecord, ReviewBrief } from "./RuleReview.jsx";
import { ruleItems } from "../ruleEngine.js";
import RuleRelay from "./RuleRelay.jsx";

import Icon from "../Icon.jsx";
import ArchiveHistory from "./ArchiveHistory.jsx";
import PayrollTemplates from "./PayrollTemplates.jsx";
import { viewASource } from "../shared/a-source.js";
import FirstPayroll from "./FirstPayroll.jsx";
import BatchAction from "./BatchAction.jsx";
import BatchReport from "./BatchReport.jsx";
import { AMaterials } from "./MonthlyUpdates.jsx";
import { openContract } from "../open-contract.js";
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

function RuleBook({row}) {
  const ui=useText();
  const account=useAccount();
  const {versions,code,ruleDraft:d}=row;
  const latest=versions.at(-1);
  const focus=Office.getSnapshot().focus;
  const [selected,select]=useState(focus?.version);
  const current=versions.find(v=>v.version===selected) || latest;
  const showDraft=d && !selected;
  const stale=!!(focus?.submittedAt && d?.stage==="review" && focus.submittedAt!==d.submittedAt);
  const data=showDraft ? d : current;
  return <div className="rc-split">
    <section className="co-panel rc-book">
      <div className="co-line"><h2>{ui("规则与标准")}</h2>
        <nav className="co-tabs" aria-label={ui("规则版本")}>
          {d && <button aria-pressed={!!showDraft} onClick={()=>select(null)}>{ui(row.rule)}</button>}
          {[...versions].reverse().map(v=><button key={v.version} aria-pressed={!showDraft && v===current}
            title={(v.operator || "初始导入")+" · "+(v.at ? stamp(v.at) : "初始导入")}
            onClick={()=>select(v.version)}>V{v.version}{v===latest?" · 最新":""}</button>)}
        </nav>
      </div>
      <RuleRelay row={row}/>
      {showDraft && d.stage==="review" && <ReviewBrief row={row}/>}
      {showDraft && d.stage==="returned" && <p className="rr-opinion">{d.reviewer} · {d.reason}</p>}
      {showDraft && latest && d.stage!=="review" && <ClauseDiff current={latest.summary} draft={d.summary} version={latest.version}/>}
      {data ? <>
        {!showDraft && <div className="co-meta">{data.source} · {data.operator || "初始导入"} {data.at?stamp(data.at):""}</div>}
        <Clauses text={clauses(code,data)} items={data.items}/>
        <RuleRecord data={data} review={showDraft && d.stage==="review"}/>
        {row.project && <button className="co-link" onClick={()=>Office.desk(code,1,"rules")}>{ui("查看算薪依据")} <Icon name="arrow"/></button>}
      </> : <p>{ui("等待小规起草薪资规则")}</p>}
    </section>
    <RuleChat key={account.id+code} row={row} compact stale={stale} restore={!d && current!==latest ? current.version : null}/>
  </div>;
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

function ClauseDiff({ current, draft, version }) {
  const ui = useText();
  const changes = ruleItems(draft, "", {summary:current,version}).filter(item => item.kind !== "unchanged");
  return <section className="co-diff">
    <h3>{ui("对比当前版本")} {versionName(version)} · {changes.length} {ui("处变更")}</h3>
    {changes.map(({ id,before,text }) => <div className="co-compare" key={id}>
      <div><b>{ui("改前")}</b>{before || ui("无此条款")}</div>
      <div><b>{ui(!before ? "新增" : !text ? "删除" : "改后")}</b>{text || ui("已移除")}</div>
    </div>)}

  </section>;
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

// In months without payroll, show the roster without carrying over pay figures.
function personnelSheet(row) {
  if (row.project) return Docs.data(row.code, "salary");
  const monthly = row.first?.people;
  const roster = monthly?.length ? monthly : row.roster;
  if (roster?.length) return {
    title:monthly?.length ? "当期员工表" : "基础档案", source:monthly?.length ? row.month : row.name,
    columns:["序号","员工编号","岗位"], rows:roster.map(({id,job},i)=>[i+1,id,job])
  };
  if (!Office.projects[row.code]) return null;
  const source = Docs.data(row.code, "salary");
  const width = source.columns[2] === "岗位" ? 3 : 2;
  return {
    title:"基础档案", source:row.name, columns:["序号","员工编号","岗位"].slice(0,width),
    rows:source.rows.map((entry,i)=>[i+1,...entry.slice(1,width)])
  };
}

function Personnel({ row }) {
  const ui = useText();
  const [q, search] = useViewState("employeeSearch", "");
  const [limit, more] = useViewState("employeeLimit", 20);
  const [employeeId, view] = useViewState("employeeId", new URLSearchParams(location.search).get("contract"));
  const sheet = personnelSheet(row);
  const record = sheet?.rows.find(r => r[1] === employeeId);
  const start = () => openContract(row.code, record[1], row.code === "C" ? "" : record[2], row.name);
  useLayoutEffect(() => {
    const url = new URL(location.href);
    if (!url.searchParams.has("contract")) return;
    url.searchParams.delete("contract");
    history.replaceState(history.state, "", url);
    if (record) start();
  }, []);
  if (!sheet) return <section className="co-panel">{ui("暂无本期员工档案。")}</section>;
  const members = sheet.rows.filter(r => String(r[1]).toUpperCase().includes(q.trim().toUpperCase()));
  if (record) return <>
    <button className="co-link" onClick={() => view(null)}><Icon name="back"/>{ui("员工档案")}</button>
    <section className="co-panel">
      <div className="co-line">
        <h2>{ui(record[1])}{row.code !== "C" && " · " + record[2]}</h2>
        <button className="co-btn primary" onClick={start} aria-haspopup="dialog"><Icon name="list"/>{ui("生成劳动合同")}</button>
      </div>
      <p className="co-meta">{ui(sheet.title)} · {ui(sheet.source)}</p>
      <dl className="co-record">{sheet.columns.map((field,i) =>
        <div key={i}><dt>{ui(field)}</dt><dd>{record[i] ?? "—"}</dd></div>)}</dl>
    </section>
  </>;
  return <section className="co-panel">
    <div className="co-line"><h2>{ui("员工档案 ·")} {members.length}</h2>
      <input aria-label={ui("搜索员工编号")} placeholder={ui("搜索员工编号")} value={q} onChange={e => {search(e.target.value);more(20);}}/>
    </div>
    <p className="co-meta">{ui("来自《")}{ui(sheet.title)}{ui("》的员工档案")}</p>
    <div className="co-people">{members.slice(0,limit).map(r =>
      <button className="co-btn" key={r[1]} onClick={() => view(r[1])}><Icon name="person"/>{ui(r[1])}<Icon name="arrow"/></button>)}</div>
    {!members.length ? <p className="co-note">{ui("未找到匹配的员工。")}</p> : limit < members.length &&
      <button className="co-link" onClick={() => more(limit+20)}>{ui("加载更多")}</button>}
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

function Detail({ row,board,onStart }) {
  const ui = useText();
  const [settings, showSettings] = useState(false);
  const [filter, setFilter] = useViewState("journalFilter", "全部");
  const [tab, switchTab] = useViewState("tab", { rules:1, people:2, templates:3, history:4 }[Office.getSnapshot().section] ?? 0);
  const { project,code } = row;
  const profile = !Object.hasOwn(Office.projects, code);
  const doc = project?.done ? Docs.data(code,"salary") : null;
  const amount = doc ? money(doc.rows.reduce((sum,r) => sum + Number(r[doc.total] || 0),0)) : "—";
  const amountLabel = { A:"预计应发", B:"参考应发", C:"预计基础工资" }[code] || "应发工资";
  const periodRule = row.payroll && !row.payroll.blocker && !row.ruleDraft;
  const info = [["员工人数",row.count || "—"],[amountLabel,amount],[periodRule ? "当月适用规则" : "规则状态",periodRule ? "V" + row.payroll.version + " · " + row.rule : row.rule],["当前经办",row.owner || "—"]];
  if (profile) info[1] = row.first?.total != null ? ["预计应发",money(row.first.total)] : ["计薪方式", row.setup?.period || "—"];
  return <div className="wb-co">
    <header className="co-line">
      <button className="co-btn" onClick={Office.customerList}><Icon name="back"/>{ui(Office.getSnapshot().zoomParent === "materials" ? "资料视图" : "客户列表")}</button>
      {project?.groupId && <button className="co-btn" onClick={Office.payroll}>{ui("批量算薪")} <Icon name="arrow"/></button>}
      <h1>{ui(row.name)}</h1>
      <span>{board.month}</span>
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
    <nav className="co-tabs" aria-label={ui("公司资料")}>{tabs.map((name,i) =>
      <button key={name} aria-pressed={tab === i} onClick={() => switchTab(i)}>{ui(profile && i === 0 && !row.configured && !row.first ? "公司资料" : name)}</button>)}
      {profile && (row.configured || row.first) && <button aria-pressed={tab===5} onClick={()=>switchTab(5)}>{ui("公司资料")}</button>}
    </nav>
    {tab===5 && <CompanyProfile row={row}/>}
    {tab===0 && (profile ? (row.configured || row.first ? <FirstPayroll key={code+board.month} row={row} board={board}/> : <CompanyProfile row={row}/>) : <Month {...{row,board,onStart}} rules={() => switchTab(1)}/>)}
    {tab===1 && row.batchGate?.kind === "rule" && row.batchGate.stage !== "existing" &&
      <div className="co-line co-task" data-alert="true">
        <div><h2>{ui(row.batchGate.title)}</h2><p>{ui(row.batchGate.message)}</p></div>

      </div>}
    {tab===1 && (profile && !row.setup && !row.versions.length ?
      <CompanyProfile row={row}/> : <RuleBook row={row}/>)}
    {tab===2 && <Personnel row={row}/>}
    {tab===3 && <>{row.payroll&&<PayrollTemplates row={row}/>}<Outputs row={row}/></>}
    {tab===4 && <ArchiveHistory row={row} history/>}
    {tab===4 && <Journal row={row} filter={filter} setFilter={setFilter}/>}
  </div>;
}

export default function Company(props) {
  return props.row.inactive ? <InactiveHistory {...props}/> : <ActiveCompany {...props}/>;
}

function ActiveCompany(props) {
  const { section,focus } = Office.getSnapshot();
  const scope = [props.board.month,props.row.code,section,focus?.version,focus?.batch,focus?.submittedAt].join(":");
  const view = useMemo(() => {
    const returning = ["home", "materials"].includes(Office.getSnapshot().returningFrom);
    return returning && returnView?.scope === scope ? returnView.view : {};
  }, [scope]);
  useLayoutEffect(() => {
    returnView = null;
    return () => {
      if (["home", "materials"].includes(Office.page)) returnView = { scope, view };
    };
  }, [scope, view]);
  return <CompanyView.Provider value={view}><Detail key={scope} {...props}/></CompanyView.Provider>;
}
