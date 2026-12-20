import { useText } from "./Appearance.jsx";
import { gateForProject } from "../boardState.js";
import { flowPrompts, LanBasis, LanMic, projectBasis, useLanPrompts } from "./lanPrompts.jsx";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { byId, Conversation, Docs, Office, ProjectFlow, reduced, roles } from "../runtime.js";
import { monthlyView, openMonthlyView } from "../monthly-intent.js";
import { routeChange } from "./rule-request.js";
import { useBoard } from "../board.js";
import { useAccount } from "../accounts.js";
import { viewASource } from "../shared/a-source.js";
import "../styles/month-room.css";
import Icon from "../Icon.jsx";
import { WorkBar, WorkReply, ProjectCheck, EvidencePane, usePortrait, useWorkroom } from "./Workspace.jsx";
import { observeHandoffs } from "./flowLayout.js";

function sourceLabel(stage) {
  return stage === "scan" ? "识别原始资料" : stage === "compare" ? "核对考勤差异" : "";
}

function progressLabel(project, intake, rules, work) {
  if (!project.started) return "待安排";
  if (project.awaitingSource) return "待选择资料";
  const gate = gateForProject(project);
  if (gate) return gate.title;
  if (ProjectFlow.waitingFor(project)) return project.takenBy ? "经理接管中" : "待业务员确认";
  if (project.done) return project.archived ? "已归档" : "待确认归档";
  if (project.awaitingInput) return "待确认识别结果";
  if (project.prechecking) return "算前核实 " + (project.checkIndex + 1) + "/3";
  if (project.dispatching) return "派单中";
  if (intake.active) return intake.paused ? "整理已暂停" : "整理资料 " + (intake.step + 1) + "/5";
  if (rules.active) return rules.ready ? "文档已就绪" : "核对规则";
  if (work?.active && work.total) {
    if (work.paused) return "已暂停";
    return (project.role === 2 ? "工资试算 " : "复核 ") + (work.step + 1) + "/" + work.total;
  }
  if (project.active) return "转交" + roles[project.role][1];
  return project.held ? "暂缓办理" : "待您确认";
}

function SecretaryNode({ project, busy, label }) {
  const ui = useText();
  const needsDecision = project.awaitingInput || project.waiting || (project.done && !project.archived);
  const speaking = needsDecision || project.dispatching;
  const portrait = usePortrait(4, speaking ? "waiting" : busy ? "working" : "idle");
  return <div id="commandLine">
    {needsDecision && <div id="myNode"><Icon name="person" />{ui(ProjectFlow.decisionOwner(project).name)}</div>}
    <div {...portrait} id="secretaryNode" data-actor="4"><b>{ui("阿岚")}</b><small>{ui("总秘书")}</small></div>
    <small id="briefState">{ui(label)}</small>
  </div>;
}

function Station({ project, index, summary }) {
  const ui = useText();
  const { code, role, started, dispatching } = project;
  const [, name, job, tone] = roles[index];
  const state = ProjectFlow.actorState(code, index);
  const portrait = usePortrait(index, state);
  const phase = !started || dispatching ? "standby"
    : index === role && !project.archived ? "current"
    : index > role || (code === "A" && index === 1) || ((project.awaitingInput || project.prechecking) && index !== 0) ? "idle" : "finished";
  return <button {...portrait} data-actor={index} data-phase={phase} data-state={state}
    className="relay-station" style={{ "--tone": tone }} aria-label={ui(name + "，" + job + "，进入工位")}
    onClick={() => Office.desk(code, index, summary[2])}>
    <span className="relay-station-body">
      <b>{ui(name)}<small>{ui(job.slice(0, 2))}</small></b>
      <strong>{ui(summary[0])}</strong><span>{ui(summary[1])}</span>
      <em>{ProjectFlow.roleState(code, index)}</em>
    </span>
  </button>;
}

function showIntake() {
  const pane = byId("evidence");
  if (pane.dataset.intake !== "open") byId("toggleIntake")?.click();
  pane.scrollIntoView({ block: "nearest", behavior: reduced.matches ? "instant" : "smooth" });
  pane.querySelector('[data-intake="play"]')?.focus({ preventScroll: true });
}

function HandoffNote({ project, summaries, intake, rules, work, target, evidence, reveal }) {
  const ui = useText();
  const { code, role, summary, waiting, held, done } = project;
  const last = project.journal?.findLast(item => item.from && item.to && item.type !== "转问");
  const issue = waiting && !held && last?.type === "请示" ? last.issueId : undefined;
  const name = roles[role][1];
  let heading, label, title, action;
  let glyph = "arrow";
  if (!project.started) return <button id="handoffNote" hidden />;
  if (project.prechecking) {
    heading = "阿岚 → 小审";
    label = title = project.checkTitle + " · " + summary;
    action = reveal;
  } else if (project.awaitingInput && code !== "A") {
    const gate = gateForProject(project);
    const action = gate && !ProjectFlow.waitingFor(project) ? gate.action : gate ? "查看待办" : "核对识别结果";
    return <ProjectCheck code={code} id="handoffNote" trigger={<>
      <Icon name="list" /><strong>{ui(name)} · {ui(gate?.title || "算前核实")}</strong>
      <span>{ui(action)}</span><Icon name="arrow" />
    </>}/>;
  } else if (project.awaitingInput) {
    heading = "小审 · 算前核实";
    label = title = "查看当期识别结果";
    action = reveal;
  } else if (intake.active) {
    heading = "小文 · " + summaries[0][0];
    label = summary;
    title = "查看小文整理过程 · " + summary;
    action = showIntake;
  } else if (rules.active && rules.ready) {
    heading = "查看规则文档";
    label = title = ProjectFlow.ruleTitle(code);
    glyph = "expand";
    action = () => evidence.current.revealRules();
  } else if (work && (work.active || work.waiting || done)) {
    const stage = done ? "核算报告" : work.waiting
      ? "查看" + (role === 3 ? "复核报告" : "工资试算")
      : work.title;
    heading = name + " · " + stage;
    label = work.waiting ? target.label : summary;
    title = summary;
    glyph = "expand";
    action = () => evidence.current.revealSteps(role);
  } else {
    const doc = Docs.list(code).find(d => d.key === target.key);
    heading = waiting ? (ProjectFlow.waitingFor(project) ? "阿岚 · 待业务员确认" : "阿岚 · 请确认") : last ? ProjectFlow.actorName(last.from) + " → " + ProjectFlow.actorName(last.to) : name;
    label = target.label || (last?.type === "交接" ? last.source : "") || doc?.title || "工作资料";
    title = last?.work || label;
    action = reveal;
  }
  return <button id="handoffNote" data-issue={issue} title={ui(title)} onClick={action}>
    <Icon name="list" /><strong>{ui(heading)}</strong><span>{ui(label)}</span><Icon name={glyph} />
  </button>;
}

function Briefing({ code, room, prompts, revealBasis, company, onStart, sourceStage }) {
  const ui = useText();
  const { project, session, evidence } = room;
  const manager = useAccount().id === "manager";
  const {rows} = useBoard();
  function answer(text) {
    const view = monthlyView(text,code,rows);
    if (view) {
      if (!view.text && view.code === code && view.section === "payroll" &&
          (!view.period || view.period === project.period) && view.key &&
          Docs.list(code).some(doc=>doc.key === view.key)) {
        evidence.current.reveal(view.key);
        session.current.report(text, "已打开" + Docs.list(code).find(doc=>doc.key===view.key).title + "。", {key:view.key});
      } else {
        const reply = openMonthlyView(view,Office,Docs);
        if (reply) session.current.report(text,reply.text);
      }
      return;
    }
    if (/规则|制度|补助|补贴|津贴|单价|条款/.test(text) && !/G13|餐费|夜班次数|夜班数|漏记|漏算|少算|多算|考勤/.test(text)) {
      const request = routeChange(text,code,rows,"阿岚转达");
      if (request) {
        if (!request.sent) session.current.report(text,request.text);
        return;
      }
    }
    session.current.answer(text);
  }
  const latest = project.messages.at(-1);
  const note = ProjectFlow.stepNote(code);
  const blocked = ProjectFlow.waitingFor(project);
  const sourceNote = project.awaitingSource && ({
    choose:"请选用整理后的月度表，或让小文先核对原始影像。",
    scan:"小文正在逐张识别原件，随后会对照当月表格。",
    compare:"请核对影像与表格中的差异，确认后小文会继续整理。",
  })[sourceStage];
  const text = sourceNote || (latest?.direct && latest.from === "阿岚" && !note ? latest.text : blocked ? (project.done ? project.count + " 人的核算结果已提交，" : "") + blocked + "。" :
    project.done && !project.archived ? "请您复核 " + project.count + " 人的工资明细和交接记录，确认无误后再归档。" :
    note || (latest?.from === "阿岚" ? latest.text : ProjectFlow.prompt(code)));
  return <section id="briefing">
    <div className="task-line">
      <b>{ui("阿岚")} <small>{ui("总秘书")}</small></b>
      {!company && <button onClick={()=>Office.company(code,"payroll")}>{ui("公司详情")} <Icon name="arrow"/></button>}
    </div>
    <h1>{ui(sourceLabel(sourceStage) || ProjectFlow.title(code))}</h1>
    <p id="speech" aria-live="polite" data-progress={note ? "" : undefined}>{ui(text)}
      {!note && <LanBasis basis={projectBasis(project)} reveal={revealBasis}/>}
    </p>
    <div className="mp-actions">
      {company?.canStart && !project.started && <button className="mp-primary" onClick={onStart}>{ui("识别本月资料")} <Icon name="arrow"/></button>}
      {project.awaitingSource && !sourceStage && !manager && <button className="mp-primary" onClick={ProjectFlow.resumeSource}>{ui("选择算薪资料")}</button>}
      {manager && !project.active && !project.archived && (project.awaitingInput || project.waiting || (project.done && project.takenBy)) &&
        <button onClick={()=>ProjectFlow.takeOver(code,!project.takenBy)}>{ui(project.takenBy ? "交还业务员" : "接管本次核对")}</button>}
      {!blocked && !project.archived && !project.active && (project.awaitingInput || project.waiting || project.done) &&
        <button className="mp-primary" disabled={!!company?.payroll?.blocker} onClick={() => byId("workInput").querySelector("input").click()}>
          {ui(project.awaitingInput ? "核对识别结果" : project.done ? "复核与归档" : "处理差异")} <Icon name="arrow"/>
        </button>}
      {project.sourceReview && !project.active && <button onClick={()=>viewASource(project.sourceReview)}>{ui("查看资料核对记录")}</button>}
    </div>
    {project.archived && <button className="co-btn" onClick={()=>Office.company(code,"history")}>{ui("查看归档记录")} <Icon name="arrow"/></button>}
    <WorkReply leading={<LanMic/>} code={code} answer={answer} evidence={evidence}>{prompts.bar}</WorkReply>
  </section>;
}

export default function Flow({ code, request, company, onStart }) {
  const [sourceStage, setSourceStage] = useState("");
  const inline = useRef(null);
  const account = useAccount();
  const [initialSheet] = useState(() => ProjectFlow.primary(code));
  const room = useWorkroom(code, undefined, initialSheet);
  const { project, revision, evidence } = room;
  const { role, started, done } = project;
  const wasStarted = useRef(started);
  const wasWaiting = useRef(false);
  useLayoutEffect(() => {
    if (project.awaitingSource && Office.getSnapshot().focus?.resumeSource && account.id==="sales")
      ProjectFlow.resumeSource();
  }, [code, account.id]);
  useLayoutEffect(() => {
    if (code !== "A") return;
    const change = e => setSourceStage(e.detail === "closed" ? "" : e.detail);
    window.addEventListener("office:source-stage", change);
    return () => window.removeEventListener("office:source-stage", change);
  }, [code]);
  const intake = ProjectFlow.intake(code);
  const rules = ProjectFlow.rules(code);
  const work = role >= 2 && !project.prechecking && !project.awaitingInput ? ProjectFlow.work(code, role) : null;
  const prompts = useLanPrompts(flowPrompts(project, intake, work));
  const busy = project.active && !intake.paused && !work?.paused;
  const state = !started ? "idle" : project.archived ? "done" : busy ? "busy" : "waiting";
  const summaries = ProjectFlow.reports(code);
  const target = ProjectFlow.evidence(code);
  const focus = rules.active && rules.ready ? "rules" : target.focus || (work ? "work-" + role : null);
  const layout = useRef(null);
  const revealBasis = useCallback(({key, focus}) => {
    evidence.current.reveal(key, focus, "decision");
  }, [evidence]);
  const reveal = useCallback(() => {
    const current = ProjectFlow.evidence(code);
    evidence.current.reveal(current.key, current.focus, "decision");
  }, [code, evidence]);
  useLayoutEffect(() => {
    const onEvidence = event => {
      if (event.detail.code === code && !byId("lanConversation")?.open) reveal();
    };
    window.addEventListener("office:evidence", onEvidence);
    layout.current = observeHandoffs(code);
    return () => {
      window.removeEventListener("office:evidence", onEvidence);
      layout.current.close();
    };
  }, [code, reveal]);
  useLayoutEffect(() => {
    if (wasStarted.current !== started) {
      byId("resumeFollow").click();
      wasStarted.current = started;
    }
    evidence.current.follow(target.key, target.focus);
    if (project.waiting && !wasWaiting.current && target.focus) {
      evidence.current.reveal(target.key, target.focus, "decision");
    }
    wasWaiting.current = project.waiting;
    layout.current.sync(focus);
  }, [revision, started, project.waiting, target.key, target.focus, focus, evidence]);
  useLayoutEffect(() => {
    // App restores the route scroll position in its own layout effect.
    // Focus the referenced row afterwards so it stays in view on a phone.
    if (!request?.basis) return;
    const frame = requestAnimationFrame(() => {
      if (request.basis.focus) revealBasis(request.basis);
      else evidence.current.reveal(request.basis.key);
    });
    return () => cancelAnimationFrame(frame);
  }, [request?.basis, revealBasis]);
  useLayoutEffect(() => {
    const panel = byId("briefing");
    const form = byId("workInput");
    return Conversation.bind({
      panel, form, inlineHost:inline.current, input: form.elements[0], reply: byId("speech"),
      choices: panel.querySelector(".work-choices"), code, context: "project", prompts, reveal:revealBasis,
    });
  }, [code, account.id]);
  return <section id="delivery" data-embedded={!!company} className="work-page"
    data-rules={rules.active ? rules.ready ? "ready" : "draft" : ""} data-state={state}>
    {!company && <WorkBar code={code} evidence={evidence} />}
    <div className="work-columns">
      <div id="handoff">
        <SecretaryNode project={project} busy={started && !done && !intake.paused && !work?.paused}
          label={sourceLabel(sourceStage) || progressLabel(project, intake, rules, work)} />
        <div id="stations">
          {summaries.map((summary, index) =>
            <Station key={index} index={index} project={project} summary={summary} />)}
        </div>
        <svg id="signals" aria-hidden="true" />
        <HandoffNote {...{ project, summaries, intake, rules, work, target, evidence, reveal }} />
        <div ref={inline} className="mp-chat" />
        <Briefing company={company} onStart={onStart} sourceStage={sourceStage} code={code} room={room} prompts={prompts} revealBasis={revealBasis} />
      </div>
      <EvidencePane />
    </div>
  </section>;
}
