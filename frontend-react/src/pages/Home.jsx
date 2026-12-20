import { onboardingTeam } from "./company-intake.js";
import { useText } from "./Appearance.jsx";
import { homePrompts, LanBasis, LanMic, projectBasis, useLanPrompts } from "./lanPrompts.jsx";
import { getAccount, useAccount } from "../accounts.js";
import RuleRelay from "./RuleRelay.jsx";
import { readA } from "../aPayroll.js";
import { routeChange } from "./rule-request.js";
import { memo, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import Icon from "../Icon.jsx";
import "../styles/home-digits.css";
import { officeNotice, officeTasks, wheelSlots, railDeadline } from "../officeTasks.js";
import "../styles/task-rail.css";
import CompanySearch from "./CompanySearch.jsx";
import { reviewCompany, useBoard } from "../board.js";
import { requestBatch, showClients } from "./Workbench.jsx";
import {
  Conversation, Docs, EmployeeDesk, Office, ProjectFlow, deskActors,
  reduced, roles, secretary, secretaryTexture, traceWordmark,
} from "../runtime.js";

const stepTitles = ["资料核对", "规则核对", "薪酬核算", "结果复核"];
const approval = p => p.awaitingInput || (p.done && !p.archived);
const pending = p => p.started && (p.awaitingSource || p.waiting || approval(p));
const paused = p => p.intakePaused || p.workPaused || p.held;

// Two counter-moving layers per portrait. Repeating the same run twice
// makes each loop seamless without scheduling any React or canvas updates.
const NumberTrails = memo(function NumberTrails({ index }) {
  const sequence = "018 0371 946 25 6187 926 39 52 8";
  function column(offset) {
    const start = (index * 7 + offset * 11) % sequence.length;
    const text = sequence.slice(start) + sequence.slice(0, start);
    return <span key={offset} data-run={[...text.repeat(index === 4 ? 4 : 2)].join("\n")} />;
  }
  return <span className="portrait-numbers" aria-hidden="true" style={{ "--delay": -index * 5.7 + "s" }}>
    <span>{[0, 2, 4, 6].map(column)}</span>
    <span>{[1, 3, 5].map(column)}</span>
  </span>;
});

// Keep each WebGL canvas alive across progress events and hover changes.
function Portrait({ index, working }) {
  const host = useRef(null);
  const isHost = index === 4;
  const [id, name] = isHost ? secretary : roles[index];
  const pose = isHost || working ? "work" : "idle";
  const initialPose = useRef(pose);
  useLayoutEffect(() => {
    const actor = EmployeeDesk.make(id, { name, state: initialPose.current }, false);
    if (isHost) actor.img.src = secretaryTexture;
    deskActors.set(index, actor);
    host.current.append(actor.el);
    return () => {
      if (deskActors.get(index) === actor) deskActors.delete(index);
      actor.el.remove();
    };
  }, [id, name, index, isHost]);
  useLayoutEffect(() => {
    deskActors.get(index).person.state = pose;
  }, [index, pose]);
  if (!isHost) return <span ref={host} className="staff-face"><NumberTrails index={index} /></span>;

  // Closing the chat restores focus to the heading. Only a pointer over
  // the portrait should start a greeting, independent of panel focus.
  function greet(event) {
    const actor = deskActors.get(index);
    if (actor) actor.hover = event.pointerType !== "touch" && !actor.chat;
  }
  function resumeWork() {
    const actor = deskActors.get(index);
    if (actor) actor.hover = false;
  }
  return <div ref={host} className="host-portrait" data-actor="4"
    onPointerEnter={greet} onPointerMove={greet}
    onPointerLeave={resumeWork} onPointerCancel={resumeWork}>
    <NumberTrails index={index} />
  </div>;
}

function hover(index, onHighlight, reset) {
  function apply(value) {
    const actor = deskActors.get(index);
    if (actor) actor.hover = value;
  }
  return {
    onPointerEnter(e) {
      if (e.pointerType !== "touch") {
        apply(true);
        onHighlight?.();
      }
    },
    onPointerLeave() { apply(false); reset?.(); },
    onFocus() { apply(true); onHighlight?.(); },
    onBlur() { apply(false); reset?.(); },
  };
}

function openRules(row) {
  if (getAccount().id!=="manager") return Office.setup(row.code,1);
  const focus = row.ruleDraft?.stage==="review" ? {submittedAt:row.ruleDraft.submittedAt} : undefined;
  return Office.company(row.code,"rules",focus);
}

function ruleAction(row, manager) {
  if(row.ruleDraft?.stage==="review") return manager?"审核规则":"查看提交版本";
  if(manager) return "查看规则";
  return row.ruleDraft?.stage==="returned" ? "修改规则" : "小规 · 规则";
}

function Station({ index, task, connected, highlight, reset, client }) {
  const ui = useText();
  const [, name, title, tone] = roles[index];
  const setup = client && index < 2;
  const phase = setup ? (index === 1 && client.ruleDraft?.stage === "review" ? "waiting" : "idle") : task.phase;
  const label = setup ? (index === 0 ? "资料已登记" : setupStage(client)) : task.label;
  return (
    <button className={"station glass" + (connected ? " connected" : "")}
      data-state={phase} data-rule={task.task?.edition ? task.task.row.ruleDraft?.stage : undefined} data-actor={index} style={{ "--tone": tone }}
      aria-label={ui(name + "，" + title + "，" + (setup ? client.name + "，" : "") + "进入工位")}
      {...hover(index, () => highlight(task.id), reset)}
      onClick={() => {
        if(setup) return index===1 ? openRules(client) : Office.setup(client.code,index);
        const item=task.task;
        if(item && !item.project) return item.edition ? openRules(item.row) : Office.company(item.code,"payroll");
        if(item) Office.changePeriod(item.period);
        Office.desk(task.code,index);
      }}>
      <span className="assignment">{ui(label)}</span>
      <Portrait index={index} working={phase === "working"} />
      <span className="staff-name">{ui(name)}</span>
    </button>
  );
}

// Trace once per session on this page, with explicit replay and skip controls.
let hasTraced = false;
function Wordmark() {
  const ui = useText();
  const button = useRef(null);
  const [playing, setPlaying] = useState(() => !hasTraced && !reduced.matches);
  useLayoutEffect(() => {
    hasTraced = true;
    const host = button.current;
    host.append(document.querySelector("template").content.cloneNode(true));
    return () => host.replaceChildren();
  }, []);
  useLayoutEffect(() => {
    if (!playing) return;
    const stop = traceWordmark(button.current.querySelector("svg"));
    const finish = () => setPlaying(false);
    const onKey = e => { if (e.key === "Escape" && !e.defaultPrevented) finish(); };
    const timer = setTimeout(finish, 2680);
    window.addEventListener("office:endIntro", finish);
    window.addEventListener("keydown", onKey);
    reduced.addEventListener("change", finish);
    return () => {
      clearTimeout(timer);
      stop();
      window.removeEventListener("office:endIntro", finish);
      window.removeEventListener("keydown", onKey);
      reduced.removeEventListener("change", finish);
    };
  }, [playing]);
  return <button ref={button} id="wordmark"
    onClick={() => setPlaying(!playing && !reduced.matches)}
    aria-label={ui(playing ? "跳过 Nexus-payroll 描字开场" : "重播 Nexus-payroll 开场")} />;
}

function projectSource(p, docs) {
  const file = docs.find(d => d.key === ProjectFlow.primary(p.code)) ||
    docs.find(d => d.role === p.role) || docs[0];
  if (p.active && p.role >= 2 && p.workProgress?.[p.role])
    return { ...file, summary: p.workProgress[p.role].title };
  if (!p.active || p.phase >= 0 || p.finding) return file;
  // Never reveal a finding before the team reaches the corresponding check.
  const neutral = {
    A: { attendance: "11 人 · 当期考勤", salary: "11 人 · 应发明细", review: "个人餐费记录" },
    B: { attendance: "252 人 · 原始明细", onsite: "驻场人员工资标准" },
    C: { attendance: "14 张图 · 22 条转录", missing: "补充资料" },
  };
  return { ...file, summary: neutral[p.code]?.[file.key] || file.summary };
}

function TaskWheel({tasks,current,select}) {
  const ui = useText();
  const list = useRef(null);
  const gesture = useRef(null);
  const dragged = useRef(false);
  const count = tasks.length;
  const slots = wheelSlots(tasks,current?.id);
  const active = tasks.indexOf(current);
  function move(delta) {
    if(count>1) select(tasks[(active + delta % count + count) % count]);
  }

  const turn = useEffectEvent(move);
  // A trackpad fling emits many small, decaying deltas after the initial turn.
  useLayoutEffect(() => {
    if(count<2) return;
    const el=list.current;
    let total=0, last=0, turned=0;
    function wheel(event) {
      if(event.ctrlKey || Math.abs(event.deltaX)>Math.abs(event.deltaY)) return;
      event.preventDefault();
      const now=performance.now();
      const dy=event.deltaY*(event.deltaMode===1 ? 18 : event.deltaMode===2 ? 100 : 1);
      if(now-last>140 || total*dy<0) total=0;
      last=now;
      if(turned && now-turned<240) return;
      total+=dy;
      if(Math.abs(total)>=34) {
        turned=now;
        turn(Math.sign(total));
        total=0;
      }
    }
    el.addEventListener("wheel",wheel,{passive:false});
    return ()=>el.removeEventListener("wheel",wheel);
  },[count]);

  function start(e) {
    if(!e.isPrimary || e.button!==0) return;
    dragged.current=false;
    if(count>1) gesture.current={pointer:e.pointerId,y:e.clientY,origin:current.id,steps:0};
  }
  function drag(e) {
    const g=gesture.current;
    if(!g || g.pointer!==e.pointerId || !e.buttons) return;
    const distance=e.clientY-g.y;
    if(!dragged.current && Math.abs(distance)<6) return;
    dragged.current=true;
    const el=list.current;
    el.setPointerCapture(e.pointerId);
    el.dataset.dragging="true";
    // Snap as each notch passes the middle, even before the pointer lifts.
    const steps=Math.round(-distance/105);
    if(steps!==g.steps) {
      g.steps=steps;
      const origin=tasks.findIndex(t=>t.id===g.origin);
      if(origin>=0) select(tasks[(origin+steps%count+count)%count]);
    }
    el.style.setProperty("--pull",(distance+steps*105)*.44+"px");
  }
  function end(e) {
    const g=gesture.current;
    if(!g || g.pointer!==e.pointerId) return;
    gesture.current=null;
    if(!dragged.current) return;
    const el=list.current;
    delete el.dataset.dragging;
    el.style.removeProperty("--pull");
    const distance=g.y-e.clientY;
    if(e.type==="pointerup" && !g.steps && Math.abs(distance)>28) move(Math.sign(distance));
  }
  return <div className="task-list task-wheel" data-count={slots.length} ref={list}
    role="region" aria-roledescription={ui("轮播")} tabIndex={count>1 ? 0 : -1} aria-label={ui("项目进度")}
    onPointerDown={start} onPointerMove={drag} onPointerUp={end} onPointerCancel={end}
    onClickCapture={e=>{if(dragged.current && e.detail){e.preventDefault();e.stopPropagation();}}}
    onKeyDown={e=>{
      if(count>1 && (e.key==="ArrowDown" || e.key==="ArrowUp")) {
        e.preventDefault();
        list.current.focus({preventScroll:true});
        move(e.key==="ArrowDown"?1:-1);
      }
    }}>
    {slots.map(({task,offset})=><ProjectCard key={task.id} task={task}
      offset={offset} folded={count>2 && offset!==0} expand={select}/>)}
  </div>;
}

function ProjectCard({task,offset,folded,expand}) {
  const ui=useText();
  const manager=useAccount().id==="manager";
  const {row,project:p,type,steps,index,role,stage,detail,status,period,edition}=task;
  const done=status==="done";
  const reference=edition ? "V"+edition : period;
  const relay=edition && (row.ruleDraft?.stage==="review" || row.ruleDraft?.stage==="returned" || done);
  const statusLabel=ui(relay ? stage : {done:"已完成",paused:"已暂停",working:"处理中",waiting:"待确认"}[status]);
  const action=edition ? ruleAction(row,manager) : p?.awaitingSource ? "选择算薪资料" : status==="waiting" ? "去处理" : null;
  const file=!folded && p && p===Office.projects[p.code] && projectSource(p,Docs.list(p.code));
  function visit() {
    if(edition) return done ? Office.company(row.code,"rules",{version:edition}) : openRules(row);
    Office.changePeriod(period);
    if(done) return Office.company(row.code,"history");
    if(p) return Office.flow(p.code);
    Office.company(row.code,"payroll");
  }
  return <article data-task={task.id} data-code={row.code} data-state={status} data-rule={edition ? row.ruleDraft?.stage : undefined}
    style={{"--slot":offset,"--depth":Math.abs(offset)}} data-side={offset<0?"above":"below"}
    className={"glass project"+(!offset?" current":"")+(folded?" folded":"")}>
    {folded ? <button className="wheel-tab" onClick={()=>expand(task)}
      aria-label={[ui("展开"),ui(row.name),reference,ui(type),statusLabel].join(" ")}>
      <strong>{ui(row.name)}</strong><small>{reference}</small><span>{statusLabel}</span>
    </button> : <>
    <button className="project-link" onClick={visit}
      aria-label={ui("进入"+row.name+"项目")+" "+reference+" "+ui(type)}>
      <span className="project-id"><strong title={ui(row.name)}>{ui(row.name)}</strong><small>{reference}</small>
        <span className="stage-owner">{ui(type)}</span><Icon name="arrow"/>
      </span>
        <span className="project-line">
          <span className="stage-status">{statusLabel}</span>
          {relay ? done && detail && <span>{ui(detail)}</span> : <span>{ui(stage)} · {ui(p?.dispatching||done?"阿岚":roles[role][1])}</span>}
        </span>
        {relay && <RuleRelay row={row}/>}
        {!done&&<span className="project-meter" aria-label={ui(stage)}>{steps.map((label,i)=>
          <i key={label} title={ui(label)} className={i<index?"past":i===index?"now":""}/>)}</span>}
    </button>
    {!done&&<button className="source" title={ui(detail)} onClick={()=>{
      if(p?.awaitingSource && getAccount().id==="sales") {Office.changePeriod(period);ProjectFlow.resumeSource();}
      else if(p && status==="waiting") {Office.changePeriod(period);Office.company(row.code,"payroll");}
      else if(file) { Office.changePeriod(period); Office.files(row.code,file.key); }
      else visit();
    }}><Icon name={file?"folder":"list"}/><span>{ui(action||file?.title||"查看进度")}</span><small>{ui(detail)}</small></button>}
    </>}
  </article>;
}

function AssignmentWire({ project }) {
  const wire = useRef(null);
  const [link, setLink] = useState(null);
  const { code, role } = project;
  const waiting = project.status === "waiting";
  const submitting = project.edition && project.row.ruleDraft?.stage==="review";
  useLayoutEffect(() => {
    const home = wire.current.parentElement;
    const card = home.querySelector(".project.current");
    if(!card) return;
    const list=card.closest(".task-list");
    const stations = home.querySelectorAll(".station");
    const secretary = home.querySelector(".secretary");
    function measure() {
      const frame = home.getBoundingClientRect();
      const a = card.getBoundingClientRect();
      const bounds=list.getBoundingClientRect();
      const center=a.top+a.height/2;
      if(center<bounds.top || center>bounds.bottom) return setLink(null);
      const b = stations[role].getBoundingClientRect();
      const x = a.left - frame.left, y = a.top + a.height / 2 - frame.top;
      const tx = b.left + b.width / 2 - frame.left;
      const wide = x > 2;
      const ty = (wide ? b.top : b.bottom) - frame.top;
      const rail = wide ? (b.top + secretary.getBoundingClientRect().bottom) / 2 - frame.top : ty + 10;
      const mid = (x + stations[3].getBoundingClientRect().right - frame.left) / 2;
      const left = -Math.min(18, frame.left - 3);
      const d = wide
        ? `M${x} ${y} C${mid - 5} ${y},${mid + 5} ${rail},${mid - 9} ${rail} H${tx + 24} Q${tx} ${rail},${tx} ${ty}`
        : `M${x} ${y} C${left} ${y},${left} ${rail},2 ${rail} H${tx-10} Q${tx} ${rail},${tx} ${ty}`;
      setLink({ x, y, tx, ty, d });
    }
    measure();
    const observer = new ResizeObserver(measure);
    for (const node of [home, list, card, secretary, stations[role]]) observer.observe(node);
    card.addEventListener("transitionend",measure);
    let frame;
    const start=performance.now();
    function follow(now) {
      measure();
      if(now-start<550) frame=requestAnimationFrame(follow);
    }
    frame=requestAnimationFrame(follow);
    return () => {card.removeEventListener("transitionend",measure);observer.disconnect();cancelAnimationFrame(frame)};
  }, [code,role,project.id,project.status]);
  return <svg ref={wire} id="assignmentWire" aria-hidden="true" style={{ color: waiting && !submitting ? "var(--nx-red)" : "var(--nx-lime)" }}>
    {link && <>
      <path d={link.d} /><path className="charge" d={link.d} pathLength="100" style={submitting ? {animationDirection:"reverse"} : undefined}/>
      <circle cx={link.x} cy={link.y} r="3" /><circle cx={link.tx} cy={link.ty} r="3" />
    </>}
  </svg>;
}

function homeBasis(p) {
  const basis = projectBasis(p);
  return basis && {code:p.code, period:p.period, ...basis};
}

function openBasis({code, period, ...basis}) {
  Office.changePeriod(period);
  Office.flow(code, {basis});
}

function briefFor(p) {
  if (!p.started) return ["您想先算哪家公司的工资？"];
  if (ProjectFlow.waitingFor(p)) return [p.name, ProjectFlow.waitingFor(p)];
  const stage = p.archived || approval(p) ? p.status : p.dispatching ? "阿岚正在派单" : p.prechecking ? "算前核实" : stepTitles[p.role];
  return [p.name + " · " + stage, paused(p) ? "我已保留进度，您可以回到项目继续。" : ProjectFlow.prompt(p.code)];
}

function correctionResponse(text, period) {
  const {batch} = readA(period);
  const open = () => {Office.changePeriod(period);Office.company("A","payroll",{batch});};
  return {text, basis:homeBasis(Office.projects.A),
    options:[[batch > 1 ? "查看本轮更正" : "查看当期表单",open],["查看流转",()=>{Office.changePeriod(period);Office.flow("A");}]]};
}

// Text input and the voice transcript share one explicit dispatch boundary.
function respond(q, active, previous, client, rows) {
  if (onboardingTeam(q) && !/不要|取消|不用|不想|别再/.test(q)) {
    if (getAccount().id !== "sales") return {text:"请由业务员新建公司。"};
    return Office.setup("new",0,undefined,q);
  }
  const context = Office.intent(q);
  const requested = rows.find(row => q === "查看" + row.name + "的规则审核记录");
  if (requested) return openRules(requested);
  const all = !context.codes.length && /名下|三家|全部公司|所有公司|批量/.test(q);
  const group = all ? ["A","B","C"] : context.codes;
  if (!context.denied && !context.dateMismatch && !client && (group.length > 1 || /批量/.test(q))) {
    if (context.period === "2026-09")
      return {text:"9 月目前只有 A 公司的试算资料。需要安排多家公司时，请指定 8 月。"};
    const queue = () => { Office.changePeriod("2026-08"); Office.payroll(); };
    const companies = group.map(code => code === "A" ? Office.projectAt("2026-08") : Office.projects[code]);
    if (/进度|状态|到哪|查看|结果|已算|算完/.test(q) || (!context.payroll && /批量/.test(q)))
      return {text:"我把各家公司的进度和待办放在薪资核算里了。",options:[["查看核算队列",queue]]};
    if (context.payroll && group.length > 1) {
      if (getAccount().id !== "sales") return {text:"请由业务员安排核算。",options:[["查看核算队列",queue]]};
      const ready = companies.filter(p => !p.started);
      if (!ready.length) return {text:"这些公司都已经开始核算，我会继续跟进。",options:[["查看核算队列",queue]]};
      const count = ready.reduce((sum,p) => sum+p.count,0);
      const list = ready.map(p => p.name).join("、");
      return {
        text:"8 月可安排 " + list + "，共 " + count + " 人。" +
          (companies.length > ready.length ? "已开始的公司保留原进度。" : "") + "请您确认范围，我再逐家安排。",
        options:[["核对算薪范围",()=>requestBatch(group)]],
      };
    }
  }
  if ((!client || context.codes.includes("A")) && (context.codes[0] || active) === "A") {
    const reply = ProjectFlow.replyA("A",q);
    if (reply) return correctionResponse(reply,Office.projects.A.period);
  }
  const change = routeChange(q, client?.code || active, rows, "阿岚转达");
  if (change) return change;
  const choice = q.normalize("NFKC").toUpperCase().replace(/[。！、,.!\s]/g, "")
    .match(/^(?:先算|先选|选择|就选|选|就)?([ABC])(?:公司|单位)?(?:吧|这家)?$/);
  if (choice && previous?.companies?.includes(choice[1])) {
    q = "帮我算一下 " + choice[1] + " 公司的工资";
  }
  const { payroll, denied, dateMismatch, codes, period } = Office.intent(q);
  const openProject = !denied && !dateMismatch && codes.length === 1 && /^进入.+项目$/.test(q.trim());
  if ((payroll || openProject) && period && codes.length === 1) Office.changePeriod(period);
  if (openProject) return Office.flow(codes[0]);
  const projects = Object.values(Office.projects);
  const matches = codes.map(code => Office.projects[code]);
  const code = codes[0] || active;
  const project = Office.projects[code];
  if (/只看|筛选|列出|排前面|优先显示/.test(q) && !matches.length && /客户|公司|待办/.test(q)) {
    const filter = /未完成|没算完|未算完|未结束/.test(q) ? "unfinished" :
      /待办|待确认|有问题/.test(q) ? "waiting" : /核算中|计算中/.test(q) ? "running" : "all";
    return showClients(filter, /排前面|优先|排在前/.test(q));
  }
  if (client && (!codes.length || q.includes(client.name))) {
    if (denied) return { text: "我已保留目前的建档进度。" };
    if (/客户资料|资料视图|文件柜/.test(q)) return Office.materials(client.code);
    if (/小文|登记|公司资料/.test(q)) return Office.setup(client.code, 0);
    if (/小规|规则/.test(q)) return Office.setup(client.code, 1);
    return {
      text: client.name + " · " + setupStage(client) + (payroll ? "。这家公司还没有可核算的月度资料。" : ""),
      options: [["小文 · 资料", () => Office.setup(client.code, 0)], ["小规 · 规则", () => Office.setup(client.code, 1)]],
    };
  }
  const role = roles.findIndex(([, name]) => q.includes(name));
  const options = matches.length ? matches : projects;
  if (dateMismatch) return { text: "目前有 2026 年 8 月的资料。A 公司还可以沿用 8 月的班次和其他工资项试算 9 月工资。" };
  if (approval(project) && matches.length <= 1 && /^(?:确认识别结果|确认归档|核对识别结果|核对核算结果)$/.test(q.trim())) {
    return reviewCompany(code);
  }
  if (project.waiting && matches.length <= 1 && (matches.length || !previous?.options?.length)) {
    const reply = q.replace(/[，。！、,.!\s]/g, "").replace(/^[ABC](公司|单位)?/i, "");
    const item = ProjectFlow.question(code);
    if (reply === item.confirm.replace(/\s/g, "") || item.match.test(reply) ||
        /^(确认|同意|可以|好的|按你说的办|按建议处理|暂停|暂缓|先暂停|暂不确认|先核实|退回|退回核实|等我核实|不同意|先不算|等补资料)$/.test(reply)) {
      ProjectFlow.answer(code, reply);
      return Office.flow(code);
    }
  }
  if (denied) return { text: "我先按原计划保留进度。" };
  if (payroll) {
    const start = p => {
      const request = matches.length === 1 ? q : "帮我算一下 " + p.name + "的工资";
      if (p.started || Office.dispatch(p.code, request)) Office.flow(p.code);
    };
    if (matches.length === 1) return start(project);
    if (period === "2026-09") return {
      text:"9 月目前只能试算 A 公司，沿用 8 月的班次和其他工资项。需要我安排吗？",
      options:[["A 公司 · 9 月",()=>{Office.changePeriod(period);start(Office.projects.A);}]],
    };
    return {
      text: "您要算哪家公司的工资？",
      companies: options.map(p => p.code),
      options: options.map(p => [p.name, () => start(p)]),
    };
  }
  if (/待办|待确认|待决策|请示/.test(q) && !matches.length) {
    const waiting = projects.filter(p => pending(p) && !ProjectFlow.waitingFor(p));
    return {
      text: waiting.length ? "这些项目需要您确认。" : "目前没有需要您确认的事项。",
      options: waiting.map(p => [p.name, () => approval(p) ? reviewCompany(p.code) : Office.flow(p.code)]),
    };
  }
  if (role >= 0) {
    const first = projects.find(p => p.started && !p.dispatching && p.role === role && !p.archived);
    return Office.desk(matches.length ? code : first?.code || active, role);
  }
  if (/客户中心/.test(q) && !matches.length) return Office.clients();
  if (!denied && /文件柜|客户中心|原件|文件|资料|表格|原图|导出|查看.*表/.test(q)) {
    const doc = Docs.list(code).find(d =>
      ["考勤","餐费","用餐","驻场","规则","工资","薪资","复核"].some(k => q.includes(k) && d.title.includes(k)));
    return doc ? Office.files(code, doc.key) : Office.materials(code);
  }
  if (/进度|情况|到哪|谁在|怎么样|状态|算完|算了/.test(q) || matches.length) {
    if (matches.length !== 1) return {
      text: "您想看哪家公司的进度？",
      options: options.map(p => [p.name, () => Office.flow(p.code)]),
    };
    return {
      text: project.name + " · " + (project.started ? ProjectFlow.prompt(code) : "资料已备好，等您安排算薪。"),
      basis:homeBasis(project), options: [["查看项目", () => Office.flow(code)]],
    };
  }
  return { text: "您想办哪家公司的哪件事？可以直接说“帮我算一下 A 公司的工资”。" };
}

// A static field of fine dotted paths. The canvas above it keeps its own
// animation and pointer handling when the conversation moves to a dialog.
const portraitField = (
  <svg className="portrait-field" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="portraitLight" x1="0" x2="1" y1="0" y2="0">
        <stop stopColor="#bfd9e0" stopOpacity=".16" />
        <stop offset=".38" stopColor="#b4d5cc" />
        <stop offset=".72" stopColor="#d5e5a4" />
        <stop offset="1" stopColor="#e5c3a8" stopOpacity=".46" />
      </linearGradient>
    </defs>
    <g stroke="url(#portraitLight)" fill="none" strokeLinecap="round">
      {Array.from({ length:26 }, (_, i) =>
        <path key={i} strokeWidth={i % 4 === 0 ? 2.4 : 1.7}
          strokeDasharray={`.1 ${6 + i * .1}`} strokeDashoffset={i * .65}
          opacity={.18 + .38 * Math.sin(i / 25 * Math.PI)}
          d={`M-30 ${335 + i * 9} C220 ${632 - i * 11} 408 ${333 + i * 9} 577 ${298 + i * 6}
              S870 ${378 - i * 11} 1040 ${46 + i * 12}`} />)}
    </g>
  </svg>
);

function Secretary({ project, client, rows, spotlight }) {
  const ui = useText();
  const panel = useRef(null);
  const form = useRef(null);
  const input = useRef(null);
  const reply = useRef(null);
  const choices = useRef(null);
  const [unread, setUnread] = useState(0);
  const [response, setAnswer] = useState(null);
  const { code, name } = client || project;
  const row = rows.find(row => row.code === code);
  const account = useAccount();
  const answer = response?.code === code && response.month === row?.month && response.account===account.id ? response : null;
  const manager = account.id==="manager";
  const rule = spotlight?.edition && (!client || spotlight.row.code===client.code) ? spotlight : null;
  const suggestions = homePrompts(project,client,row);
  if (rule) suggestions.unshift({
    label:rule.row.name+" · "+(rule.status==="done" ? "查看规则" : ruleAction(rule.row,manager)),
    text:"查看"+rule.row.name+"的规则审核记录",icon:"list",
  });
  const prompts = useLanPrompts(suggestions);
  useLayoutEffect(() => {
    const unbind = Conversation.bind({
      panel: panel.current, input: input.current, form: form.current,
      reply: reply.current, choices: choices.current, code, context: "home", setUnread, prompts, reveal:openBasis,
      ...(!Office.projects[code] && { topic: "setup:" + code, title: name + "　/　客户建档" }),
    });
    function progress({ detail }) {
      if (detail.code === code && !project.dispatching) {
        setAnswer(prev => prev?.options?.length ? prev : null);
      }
    }
    function reviewed({detail}) {
      const {result,period} = detail;
      setAnswer(prev => ({...correctionResponse(result,period),code,month:period,account:account.id,turn:(prev?.turn || 0)+1}));
    }
    window.addEventListener("a:reviewed", reviewed);
    window.addEventListener("office:progress", progress);
    return () => {
      unbind();
      if (input.current) input.current.value = "";
      window.removeEventListener("a:reviewed", reviewed);
      window.removeEventListener("office:progress", progress);
    };
  }, [code, name, project, account.id]);

  function submit(e) {
    e.preventDefault();
    const q = input.current.value.trim();
    input.current.value = "";
    if (!q) return;
    const result = respond(q, project.code, answer, client, rows);
    // A repeated prompt still constitutes a separate turn for the speech reader.
    if (result) setAnswer({ ...result, code, month:row?.month, account:account.id, turn: (answer?.turn || 0) + 1 });
  }
  // Only the read-only brief follows the rail. A live chat keeps its original recipient.
  const shown = spotlight?.project || project;
  const local = shown === Office.projects[shown.code];
  const ruleBrief = rule && (rule.status==="done" ? rule.detail : rule.row.ruleDraft?.validation?.ok===false
    ? manager ? "公式校验未通过，请退回小规修改。" : "计算校验未通过"
    : rule.row.ruleDraft?.stage==="review"
    ? manager ? "小规已核对整版规则，请您审核。" : "我已把小规核对的版本交给审核经理。"
    : rule.row.ruleDraft?.stage==="returned" ? "退回原因 · "+rule.detail : rule.detail);
  const [title, detail] = rule ? [rule.row.name+" · V"+rule.edition+" · "+rule.stage,ruleBrief] :
    !client && !spotlight && !row?.project ? [row?.month+" · "+ui("暂无算薪任务")] : client ? [client.name, "小文已登记 " + client.count + " 人 · " + setupStage(client)]
    : spotlight && (!spotlight.project || !local) ? [spotlight.row.name + " · " + spotlight.stage, spotlight.detail]
    : briefFor(shown);
  const receipt = !answer && (!client || rule) && officeNotice(spotlight, account.id);
  const notify = receipt || (!spotlight && !client && pending(project) && !ProjectFlow.waitingFor(project));
  const step = !rule && !client && !answer && local && (spotlight?.project || row?.project) && ProjectFlow.stepNote(shown.code);
  const basis = answer ? answer.basis : !client && (!spotlight || spotlight.project) && local && detail && !step && homeBasis(shown);
  return (
    <section ref={panel} className="glass secretary" aria-label={ui("与总秘书阿岚对话")}>
      {portraitField}
      <Portrait index={4} />
      <Wordmark />
      <h1 aria-label={ui("阿岚，总秘书，进入对话")}>{ui("阿岚")}</h1>
      <div id="officeBrief" ref={reply} hidden data-notice={answer ? "reply" : notify ? "waiting" : undefined}
        data-receipt={receipt || undefined}
        data-task={spotlight?.id || code} data-rule={rule?.edition} data-progress={step ? "" : undefined}>
        {answer ? <span key={answer.turn}>{ui(answer.text)}<LanBasis basis={basis} reveal={openBasis}/></span> : <>
          {client ? <strong className="setup-name" title={ui(title)}>{ui(title)}</strong> : ui(title)}
          {detail && <p>{ui(detail)}<LanBasis basis={basis} reveal={openBasis}/></p>}
        </>}
      </div>
      <div id="officeChoices" ref={choices} hidden>
        {!rule && !client && !answer && approval(project) && !ProjectFlow.waitingFor(project) && <button onClick={() => reviewCompany(code)}>
          {ui(row?.batchGate?.action || (project.awaitingInput ? "核对识别结果" : "复核与归档"))}
        </button>}
        {answer?.options?.map(([label, action]) => <button key={label} onClick={action}>{ui(label)}</button>)}
      </div>
      {prompts.bar}
      <form id="consult" ref={form} onSubmit={submit}>
        <button type="button" id="browse" aria-label={ui(client ? "查看公司资料" : "查看该公司的文件")}
          onClick={() => Office.materials(code)}>
          <Icon name="folder" />
        </button>
        <input id="request" ref={input} hidden autoComplete="off" maxLength={180} />
        <button className="lan-inbox" type="button" aria-haspopup="dialog">
          {unread > 0 ? <><b>{unread}</b>{ui("条未读消息")}</> : ui("与阿岚对话")}
        </button>
        <LanMic/>
      </form>
    </section>
  );
}

function setupStage(row) {
  return row.rule === "已发布" ? "规则已发布" : row.rule;
}

function SetupPicker({ clients, client, select, open }) {
  const ui = useText();
  const pending = open.filter(task=>task.edition && task.row.setup).map(task=>task.row);
  return <div className="setup-picker glass" aria-label={ui("客户建档")}>
    <select aria-label={ui("切换建档公司")} value={client?.code || ""} title={ui(client?.name)}
      onChange={event => select(event.target.value)}>
      <option value="">{ui(client ? "返回当期算薪" : "客户建档 · " + clients.length + " 家")}</option>
      {clients.map(row => <option key={row.code} value={row.code}>{ui(row.name)}</option>)}
    </select>
    {client ? <>
      <span>{setupStage(client)}</span>
      <button onClick={() => Office.setup(client.code, 0)}>{ui("小文 · 资料")}</button>
      <button onClick={() => openRules(client)}>{ui("小规 · 规则")}</button>
    </> : <>
      {pending.length>0 && <span>{ui(pending.length + " 家待处理")}</span>}
      <button onClick={() => select((pending[0] || clients[0]).code)}>{ui(pending.length ? "继续建档" : "查看档案")}</button>
    </>}
  </div>;
}

export default function Home({ code, sourceCode }) {
  const ui = useText();
  const [highlighted, highlight] = useState(null);
  const [focus, pin] = useState(null);
  const [pausedRotation,pause] = useState(false);
  const [,refresh]=useState(0);
  const { rows } = useBoard();
  const clients = rows.filter(row => row.setup);
  const [profile, setProfile] = useState(() => history.state?.setupClient ?? sourceCode);
  const client = clients.find(row => row.code === profile);
  function select(next) {
    // Remember the selection only for this history entry when a desk opens.
    history.replaceState({ ...history.state, setupClient: next }, "");
    setProfile(next);
  }

  const projects=[Office.projectAt("2026-08"),Office.projectAt("2026-09"),Office.projects.B,Office.projects.C];
  const tasks=officeTasks(rows,projects);
  const open=tasks.filter(item=>item.status!=="done");
  const finished=tasks.filter(item=>item.status==="done");
  const running=tasks.filter(item=>item.status==="working");
  const waiting=tasks.filter(item=>item.status==="waiting");
  const current=tasks.find(t=>t.id===highlighted)||tasks.find(t=>t.id===focus)||tasks[0];
  const connected=current && !current.project?.dispatching && !["paused","done"].includes(current.status);
  const queue=running.length?running:waiting;
  const cycle=queue.map(t=>t.id).join(",");
  const newest=queue[0]?.id;
  const deadline=Math.min(...tasks.map(railDeadline));
  useLayoutEffect(()=>{
    if(!Number.isFinite(deadline)) return;
    const id=setTimeout(()=>refresh(n=>n+1),Math.max(0,deadline-Date.now()));
    return ()=>clearTimeout(id);
  },[deadline]);
  useLayoutEffect(()=>{ if(newest) pin(newest); },[newest]);
  function expand(task) {
    highlight(null);
    pin(task.id);
  }
  function rotate(items,step=1) {
    const next=items[(items.indexOf(current)+step+items.length)%items.length];
    if(next) expand(next);
  }
  useLayoutEffect(()=>{
    if(pausedRotation||highlighted||reduced.matches||tasks.length<2||!queue.length) return;
    const id=setInterval(()=>{
      if(!document.hidden && !document.querySelector("dialog[open],.task-rail:focus-within,#consult:focus-within")) rotate(queue);
    },6200);
    return ()=>clearInterval(id);
  },[cycle,focus,pausedRotation,highlighted,tasks.length,current?.id]);
  const reset=()=>highlight(null);
  function assignment(i) {
    const work=open.filter(t=>t.role===i);
    const item=work.find(t=>t===current)||work[0];
    const phase=item?.status==="working"?"working":item?"waiting":"idle";
    return {phase,id:item?.id,code:item?.project?.code||code,task:item,
      label:item ? item.row.name+" · "+item.stage:"摸鱼中"};
  }
  return (
    <div id="officeHome" data-quiet={!tasks.length && !clients.length}>
      <div className="office-team">
        <Secretary project={Office.projects[code]} client={client} rows={rows} spotlight={current} />
        <section className="office-staff" aria-label={ui("专员工位")}>
          {roles.map(([, name], i) =>
            <Station key={name} index={i} client={client} task={assignment(i)}
              connected={!!connected && current.role === i} highlight={highlight} reset={reset}/>)}
        </section>
      </div>
      <section className="office-projects task-rail" aria-label={ui("本月项目")}
        onPointerEnter={()=>pause(true)} onPointerLeave={()=>pause(false)}>
        <div className="projects-title"><h2>{ui("项目进度")}</h2><span>{open.length}</span>
          {waiting.length>0&&<button className="task-pending" onClick={()=>rotate(waiting)}>{ui("待确认")} {waiting.length}</button>}
          {finished.length>0&&<button className="task-finished" onClick={()=>rotate(finished)}>{ui("最近完成")} {finished.length}</button>}
          {tasks.length>1&&<div className="wheel-controls">
            <button className="task-prev" aria-label={ui("上一项")} onClick={()=>rotate(tasks,-1)}><Icon name="back"/></button>
            <button className="task-next" aria-label={ui("下一项")} onClick={()=>rotate(tasks)}><Icon name="back"/></button>
          </div>}
        </div>
        <CompanySearch rows={rows}/>
        {clients.length>0&&<SetupPicker clients={clients} client={client} select={select} open={open}/>}
        <TaskWheel tasks={tasks} current={current} select={expand}/>
      </section>
      {connected ? <AssignmentWire project={current} /> : <svg id="assignmentWire" aria-hidden="true" />}
    </div>
  );
}
