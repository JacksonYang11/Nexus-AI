import { useText } from "./Appearance.jsx";
import { gateForProject } from "../boardState.js";
import { memo, useLayoutEffect, useReducer, useRef, useState } from "react";
import {
  Office, ProjectFlow, Docs, RawRecognition, EmployeeDesk, deskActors, roles, secretary,
} from "../runtime.js";
import { useAccount } from "../accounts.js";
import { readA } from "../aPayroll.js";
import { reviewCompany, useBoard } from "../board.js";
import BatchAction from "./BatchAction.jsx";
import Icon from "../Icon.jsx";
import { workEvidence, deskCache } from "./evidence.js";
import { deskOperations } from "./deskOperations.js";

// ProjectFlow is the single owner of timers, answers and pay data. Subscribe
// once per keyed route; react to its notifications without starting a job.
export function useWorkroom(code, role, initialSheet) {
  useAccount();
  const evidence = useRef(null);
  const session = useRef(null);
  const [revision, refresh] = useReducer(n => n + 1, 0);
  const project = ProjectFlow.project(code);
  useLayoutEffect(() => {
    const doc = workEvidence(code, role ?? project.role, initialSheet);
    if (role !== undefined) deskOperations(code, role, doc);
    const connection = ProjectFlow.connect(code, refresh);
    evidence.current = doc;
    session.current = connection;
    return () => {
      connection.close();
      doc.close();
      evidence.current = null;
      session.current = null;
    };
  }, [code, role, initialSheet, project]);
  return { project, revision, evidence, session };
}

// WebGL textures and the canvas are pooled per employee across the SPA.
export function usePortrait(index, state, near = false) {
  const host = useRef(null);
  const actor = useRef(null);
  useLayoutEffect(() => {
    const [id, name] = index === 4 ? secretary : roles[index];
    const item = EmployeeDesk.make(id, { name, state: "work" }, near);
    actor.current = item;
    deskActors.set(index, item);
    if (near) {
      host.current.append(item.el);
      item.until = performance.now() + 750;
    } else {
      host.current.prepend(item.el);
    }
    return () => {
      if (deskActors.get(index) === item) deskActors.delete(index);
      item.el.remove();
      actor.current = null;
    };
  }, [index, near]);
  useLayoutEffect(() => {
    actor.current.person.state = state === "working" ? "work" : "idle";
    actor.current.chat = state === "waiting";
  }, [state]);
  return {
    ref: host,
    onPointerEnter: event => { if (!near) actor.current.hover = event.pointerType !== "touch"; },
    onPointerLeave: () => { actor.current.hover = false; },
  };
}

// Only the evidence controller writes into these host elements. Do not reset
// filters, source navigation or reader focus when a progress update arrives.
export const EvidencePane = memo(function EvidencePane() {
  return <>
    <section id="evidence" aria-label="项目文档">
      <div className="evidence-tools">
        <h2 id="workHeading">项目资料</h2>
        <button id="sourceOwner" />
        <button id="toggleRuleDocument" hidden />
        <button id="backToSteps" hidden />
        <button id="resumeFollow" hidden><Icon name="back" />回到当前进度</button>
        <button id="expandSource" aria-expanded="false"><Icon name="expand" />放大</button>
      </div>
      <div id="roleActions" hidden />
      <div id="sourceTable" />
      <section id="evidenceDetail" aria-live="polite" hidden />
      <section id="ruleDocumentPane" hidden />
      <section id="roleStepPane" hidden />
    </section>
    <dialog id="sourceModal" aria-label="放大文档" />
  </>;
});

function displayMoment(at) {
  if (!at || !Number.isFinite(new Date(at).getTime())) return "时间未记录";
  return new Date(at).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function Detail({ label, children }) {
  const ui = useText();
  return children ? <p><span>{ui(label)}</span>{children}</p> : null;
}

function actors(entry) {
  return [entry.from, entry.to].filter(Boolean).map(ProjectFlow.actorName).join(" → ");
}

function Timeline({ entries, source }) {
  const ui = useText();
  if (!entries.length) return <p className="empty-log">{ui("暂无交接记录")}</p>;
  return entries.map((e, index) => (
    <article key={index}>
      <div className="moment"><time>{displayMoment(e.at)}</time><small>{ui(e.type)}</small></div>
      <b>{actors(e)}</b><div>{e.work}</div>
      <Detail label="问题">{e.issue !== e.work && e.issue}</Detail>
      <Detail label={ProjectFlow.actorName(e.from) + "的决定"}>{e.decision !== e.work && e.decision}</Detail>
      <Detail label="处理结果">{e.result !== e.work && e.result}</Detail>
      <Detail label="仍待核实">{e.unresolved}</Detail>
      {ui(source(e, index))}
    </article>
  ));
}

function Review({ entries, source }) {
  const ui = useText();
  const groups = new Map();
  for (const [index, entry] of entries.entries()) {
    if (!entry.issue && !entry.decision && !entry.issueId) continue;
    const kind = entry.issueId || entry.focus || entry.issue || (entry.batch ? entry.type : "未决");
    const id = kind + "-" + (entry.batch || 1);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push({ ...entry, index });
  }
  const final = entries.findLast(e => e.unresolved && !e.issueId && e.type === "汇报");
  return <>
    <Detail label="汇总待核">{final?.unresolved}</Detail>
    {!groups.size && <p className="empty-log">{ui("暂无记录在案的问题")}</p>}
    {[...groups].map(([id, group]) => {
      const issue = group.find(e => e.issue) || group[0];
      const decision = group.findLast(e => e.type === "决策" && e.decision)
        || group.findLast(e => e.decision);
      const result = decision?.result || group.findLast(e => e.result)?.result;
      const origin = group.find(e => e.focus || e.key);
      return <article key={id}>
        <div className="moment"><time>{displayMoment(issue.at)}</time><small>{ui(actors(issue))}</small></div>
        <b>{ui(issue.batch ? "第 " + issue.batch + " 批 · " : "")}{ui(issue.issue || issue.work)}</b>
        <Detail label={ProjectFlow.actorName(decision?.from) + "的决定"}>{decision?.decision}</Detail>
        {decision && <time>{displayMoment(decision.at)}</time>}
        <Detail label="处理结果">{result}</Detail>
        <Detail label="仍待核实">{group.findLast(e => e.unresolved)?.unresolved}</Detail>
        {ui(origin && source(origin, origin.index))}
      </article>;
    })}
  </>;
}

export function WorkBar({ code, evidence, desk = false }) {
  const ui = useText();
  const name = ProjectFlow.project(code).name;
  const dialog = useRef(null);
  const [tab, setTab] = useState("timeline");
  const [open, setOpen] = useState(false);
  const entries = open ? ProjectFlow.history(code) : [];
  function showSource(entry) {
    dialog.current.close();
    if (code === "A" && entry.type === "更正" && entry.batch) {
      Office.changePeriod(entry.period);
      return Office.company(code, "payroll", {batch:entry.batch});
    }
    const doc = evidence.current;
    if (entry.document === "rules" && doc.revealRules()) return;
    if (entry.document === "payroll" && doc.revealSteps(2, entry.step)) return;
    if (entry.document === "audit" && doc.revealSteps(3, entry.step)) return;
    doc.reveal(entry.key || Docs.evidence?.(entry.focus)?.key, entry.focus);
  }
  function source(entry, index) {
    if (!entry.key && !entry.focus) return null;
    return <button className="history-link" data-event={index} onClick={() => showSource(entry)}>
      <Icon name="list" />{ui(entry.source || "查看依据")}<Icon name="arrow" />
    </button>;
  }
  const History = tab === "timeline" ? Timeline : Review;
  return <>
    <div className="work-bar">
      <button id="returnWork" onClick={() => Office.back()}><Icon name="back" />{ui("返回")}</button>
      <span>{ui(name)}<span className="work-period">　/　{ui(ProjectFlow.project(code).period === "2026-09" ? "2026.09 试算" : "2026.08")}</span></span>
      {desk && <button onClick={() => Office.flow(code)}>{ui("项目进度")}</button>}
      <button id="workLog" onClick={() => { setOpen(true); dialog.current.showModal(); }}>
        <Icon name="list" />{ui("交接记录")}
      </button>
    </div>
    <dialog id="historyPanel" ref={dialog} aria-label={ui("交接记录")} onClose={() => setOpen(false)}>
      <div className="work-bar">
        <h2>{ui(name)} {ui("· 交接记录")}</h2>
        <button aria-label={ui("关闭交接记录")} onClick={() => dialog.current.close()}><Icon name="close" /></button>
      </div>
      <div className="history-tabs">
        {["timeline", "issues"].map(id =>
          <button key={id} data-tab={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
            {ui(id === "timeline" ? "交接时间线" : "问题复盘")}
          </button>)}
      </div>
      <div key={tab} className="history-body">{open && <History entries={entries} source={source} />}</div>
    </dialog>
  </>;
}

// The conversation and handoff card use the same form and live row as the board.
// Opening a project from an old link must not confirm a different payroll month.
export function ProjectCheck({ code, id, trigger }) {
  const ui = useText();
  const { rows } = useBoard();
  const row = rows.find(item => item.code === code);
  if (!row?.project) return <button id={id} onClick={() => reviewCompany(code)}>{ui(trigger)}</button>;
  return <BatchAction id={id} row={row} trigger={trigger}/>;
}

function Choices({ code, answer, evidence, desk }) {
  const ui = useText();
  const p = ProjectFlow.project(code);
  const sales = useAccount().id === "sales";
  const revised = code === "A" && p.journal?.some(item => item.type === "更正");
  const openRevision = () => {
    const scope = document.querySelector(".mp-extra");
    if (scope && Office.page==="company") {
      scope.open = true;
      scope.scrollIntoView({block:"nearest"});
      document.querySelector(".mp-chat .lan-fold")?.click();
      return;
    }
    Office.changePeriod(p.period);
    Office.company(code,"payroll",{batch:readA(p.period).batch});
  };
  if (!p.started && revised && !p.chooseProject)
    return <><button onClick={openRevision}>{ui("查看更正资料")}</button>
      {sales && <button onClick={() => answer("核算 A 公司工资")}>{ui("核算 A 公司工资")}</button>}</>;
  if (!p.started) return sales && p.chooseProject ? <>
    <button onClick={() => answer("帮我算一下" + p.name + "的工资")}>{ui("核算")}{ui(p.name)}{ui("工资")}</button>
    <button onClick={() => answer("暂不安排")}>{ui("暂不安排")}</button>
  </> : null;
  const blocked = ProjectFlow.waitingFor(p);
  const gate = gateForProject(p);
  if (p.awaitingInput && code !== "A") return <>
    <ProjectCheck code={code} trigger={gate ? blocked ? "查看" + gate.title : gate.action : "核对识别结果"}/>
    {!gate && !blocked && <button onClick={() => answer("确认识别结果")}>{ui("确认资料并计算")}</button>}
    {!gate && <button onClick={() => evidence.current.reveal("attendance")}>{ui("查看考勤表")}</button>}
    {p.groupId && <button onClick={() => Office.payroll()}>{ui("查看批量任务")}</button>}
  </>;
  if (p.awaitingInput || (p.done && !p.archived)) return <>
    {p.done && p.takenBy && !sales && <button onClick={() => ProjectFlow.takeOver(code,false)}>{ui("交还业务员")}</button>}
    {code === "A" && p.done && blocked && <button onClick={openRevision}>{ui("查看本轮明细")}</button>}
    {blocked ? desk && <small>{blocked}</small> : <>
      <button onClick={() => answer(p.awaitingInput ? "确认识别结果" : "确认归档")}>
        {ui(p.awaitingInput ? "确认资料并计算" : "确认结果并归档")}
      </button>
      {desk && <button onClick={revised ? openRevision : () => reviewCompany(code)}>{ui(p.awaitingInput ? "核对识别结果" : "复核与归档")}</button>}
    </>}
    <button onClick={() => p.awaitingInput ? evidence.current.reveal("attendance") : evidence.current.revealSteps(3)}>
      {ui(p.awaitingInput ? "查看考勤表" : "核算报告")}
    </button>
  </>;
  if (p.waiting) {
    const q = ProjectFlow.question(code);
    return <>
      {blocked ? desk && <small>{blocked}</small> : <button onClick={() => answer(q.confirm)}>{q.confirm}</button>}
      {code === "A" && q.doc === "meals" && !p.decisions?.meals &&
        <button onClick={() => RawRecognition.open({ results: true, issueCell: "G13" })}>{ui("核对凭证")}</button>}
      {code === "A" && !blocked && <button onClick={openRevision}>{ui("更正重算")}</button>}
    </>;
  }
  return <>
    {revised && !p.done && <button onClick={openRevision}>{ui("查看本轮更正")}</button>}
    <button onClick={() => evidence.current.reveal(p.done ? "salary" : ProjectFlow.primary(code))}>
      {ui(p.done ? "查看工资表" : "查看当前资料")}
    </button>
    {p.done && <button onClick={() => evidence.current.revealSteps(3)}>{ui("核算报告")}</button>}
  </>;
}

export function WorkReply({ code, role, answer, evidence, expanded, leading, children }) {
  const ui = useText();
  const p = ProjectFlow.project(code);
  const recipient = role == null ? "阿岚" : roles[role][1];
  const [draft] = useState(() => role == null ? "" : deskCache(code, role).draft || "");
  const saveDraft = value => { if (role != null) deskCache(code, role, { draft: value }); };
  function submit(event) {
    event.preventDefault();
    const input = event.currentTarget.elements[0];
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    saveDraft("");
    answer(text);
    if (input.closest("#deskChat[open]")) input.focus({ preventScroll:true });
  }
  return <>
    {/* The secretary's expanded voice dialog mirrors these actions. */}
    {(role == null || expanded) && <div className="work-choices" hidden={role == null}>
      <Choices code={code} desk={role != null} answer={answer} evidence={evidence} />
    </div>}
    {children}
    <form id="workInput" onSubmit={submit}>
      <input type="text" aria-label={ui("回复" + recipient)} aria-haspopup="dialog" autoComplete="off" maxLength={150}
        defaultValue={draft} onInput={e => saveDraft(e.currentTarget.value)}
        placeholder={ui(role != null || p.started ? "回复" + recipient + "…" : "帮我算一下" + p.name + "的工资")} />
      {leading}
      <button aria-label={ui("发送给" + recipient)}><Icon name="send" /></button>
    </form>
  </>;
}
