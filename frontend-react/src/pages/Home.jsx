import { useLayoutEffect, useReducer, useRef, useState } from "react";
import Icon from "../Icon.jsx";
import {
  Conversation, Docs, EmployeeDesk, Office, ProjectFlow, deskActors,
  reduced, roles, secretary, secretaryTexture, traceWordmark,
} from "../runtime.js";

const stepTitles = ["资料核对", "规则整理", "薪酬核算", "结果复核"];
const scope = {
  A: "11 人考勤、12 笔用餐、3 笔扣款",
  B: "252 名员工，另有 7 名驻场人员",
  C: "14 份考勤转录、22 人工资标准",
};
const pending = p => p.started && p.waiting && !p.done;
const paused = p => p.intakePaused || p.workPaused;

function overview(projects) {
  for (const [test, title] of [
    [pending, "待确认"],
    [p => p.active && !paused(p), "处理中"],
    [paused, "已暂停"],
    [p => p.done, "已完成"],
  ]) {
    const count = projects.filter(test).length;
    if (count) return count + " 项" + title;
  }
  return "";
}

function state(p) {
  if (p.done) return "模拟完成";
  if (paused(p)) return "已暂停";
  if (p.held) return "暂缓";
  if (p.waiting) return "待确认";
  if (p.dispatching) return "派单中";
  if (p.role === 1 && p.rulesReady) return "文档就绪";
  return "工作中";
}

function phaseOf(p) {
  if (!p?.started) return "idle";
  if (p.done) return "done";
  return p.waiting || paused(p) ? "waiting" : "working";
}

function assignment(projects, role, active) {
  const jobs = projects.filter(p => p.started && !p.dispatching && p.role === role && !p.done);
  const job = jobs.find(p => p.code === active) || jobs.find(p => p.active) || jobs[0];
  if (!job) return { work: roles[role][4], label: "摸鱼中", phase: "idle", code: active };
  return {
    work: job.active ? job.status : job.held ? "已暂停，待核实" : ProjectFlow.title(job.code),
    code: job.code,
    phase: phaseOf(job),
    label: (jobs.length > 1 ? jobs.length + " 家" : job.name) + " · " + state(job),
  };
}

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
  return isHost
    ? <div ref={host} className="host-portrait" data-actor="4" />
    : <span ref={host} className="staff-face" />;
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
    onFocus: onHighlight,
    onBlur: reset,
  };
}

function Station({ index, task, connected, highlight, reset }) {
  const [, name, title, tone] = roles[index];
  return (
    <button className={"station glass" + (connected ? " connected" : "")}
      data-state={task.phase} data-actor={index} style={{ "--tone": tone }}
      aria-label={name + "，" + title + "，进入工位"}
      {...hover(index, () => highlight(task.code), reset)}
      onClick={() => Office.desk(task.code, index)}>
      <span className="assignment">{task.label}</span>
      <Portrait index={index} working={task.phase === "working"} />
      <span className="staff-name">{name}<small>{title}</small></span>
      <span className="staff-action" title={task.work}>{task.work}</span>
    </button>
  );
}

// Trace once per session on this page, with explicit replay and skip controls.
let hasTraced = false;
function Wordmark() {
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
    aria-label={playing ? "跳过 Nexus-payroll 描字开场" : "重播 Nexus-payroll 开场"} />;
}

function projectSource(p, docs) {
  const file = docs.find(d => d.key === ProjectFlow.primary(p.code)) ||
    docs.find(d => d.role === p.role) || docs[0];
  if (p.active && p.role >= 2 && p.workProgress?.[p.role])
    return { ...file, summary: p.workProgress[p.role].title };
  if (!p.active || p.phase >= 0 || p.finding) return file;
  // Never reveal a finding before the team reaches the corresponding check.
  const neutral = {
    A: { attendance: "11 人 · 8 月考勤", salary: "11 人 · 应发明细", review: "个人餐费记录" },
    B: { attendance: "252 人 · 原始明细", onsite: "驻场人员工资标准" },
    C: { attendance: "14 张图 · 22 条转录", missing: "补充资料" },
  };
  return { ...file, summary: neutral[p.code]?.[file.key] || file.summary };
}

function ProjectCard({ project: p, current, connected, highlight, reset }) {
  const docs = Docs.list(p.code);
  const file = p.started ? projectSource(p, docs) : docs[0];
  const title = p.started ? file.title : docs.length + " 份资料";
  const summary = p.started ? file.summary : docs.slice(0, 3).map(d => d.title).join("、");
  const stage = stepTitles[p.role];
  const className = ["project glass", !p.started && "idle-project", current && "current", connected && "connected"];
  return (
    <article className={className.filter(Boolean).join(" ")} data-code={p.code} data-state={phaseOf(p)}
      style={p.started ? { "--tone": roles[p.role][3] } : undefined}
      onFocus={() => highlight(p.code)} onBlur={reset}
      onPointerEnter={e => { if (e.pointerType !== "touch") highlight(p.code); }}
      onPointerLeave={reset}>
      <button className="project-link" aria-label={(p.started ? "进入" : "预览") + p.name + "项目"}
        onClick={() => Office.flow(p.code)}>
        <span className="project-id"><strong>{p.name}</strong><small>{p.count} 人</small>
          {p.started
            ? <span className="stage-owner">{p.dispatching ? "阿岚" : roles[p.role][1]}<i />{p.dispatching ? "安排核算" : stage}</span>
            : <span className="idle-state">待安排</span>}
          <Icon name="arrow" />
        </span>
        <span className="project-line">
          {p.started ? <><span className="stage-status">{state(p)}</span><span>{p.summary}</span></> : scope[p.code]}
        </span>
        {p.started && <span className="project-meter" aria-label={"当前进度 " + stage}>
          {roles.map(([, name], i) => <i key={name} className={p.done || i < p.role ? "past" : i === p.role ? "now" : ""} />)}
        </span>}
      </button>
      <button className="source" data-key={file.key} title={p.started ? summary : "查看" + p.name + "资料"}
        onClick={() => Office.files(p.code, file.key)}>
        <Icon name={p.started ? "list" : "folder"} /><span>{title}</span><small>{summary}</small>
      </button>
    </article>
  );
}

function AssignmentWire({ project }) {
  const wire = useRef(null);
  const [link, setLink] = useState(null);
  const { code, role, waiting } = project;
  useLayoutEffect(() => {
    const home = wire.current.parentElement;
    const card = home.querySelector(".project.current");
    const stations = home.querySelectorAll(".station");
    function measure() {
      const frame = home.getBoundingClientRect();
      const a = card.getBoundingClientRect();
      const b = stations[role].getBoundingClientRect();
      const x = a.left - frame.left, y = a.top + a.height / 2 - frame.top;
      const tx = b.left + b.width / 2 - frame.left;
      const wide = x > 2;
      const ty = (wide ? b.top : b.bottom) - frame.top;
      const rail = ty + (wide ? -21 : 10);
      const mid = (x + stations[3].getBoundingClientRect().right - frame.left) / 2;
      const d = wide
        ? `M${x} ${y} C${mid - 5} ${y},${mid + 5} ${rail},${mid - 9} ${rail} H${tx + 24} Q${tx} ${rail},${tx} ${ty}`
        : `M${x} ${y} C-16 ${y},-20 ${rail},2 ${rail} H${tx-10} Q${tx} ${rail},${tx} ${ty}`;
      setLink({ x, y, tx, ty, d });
    }
    measure();
    const observer = new ResizeObserver(measure);
    for (const node of [home, card, stations[role]]) observer.observe(node);
    return () => observer.disconnect();
  }, [code, role]);
  return <svg ref={wire} id="assignmentWire" aria-hidden="true" style={{ color: waiting ? "var(--nx-red)" : "var(--nx-lime)" }}>
    {link && <>
      <path d={link.d} /><path className="charge" d={link.d} pathLength="100" />
      <circle cx={link.x} cy={link.y} r="3" /><circle cx={link.tx} cy={link.ty} r="3" />
    </>}
  </svg>;
}

function briefFor(p) {
  if (!p.started) return ["先算哪家公司的工资？", "我会先让小文整理资料。有疑问，我再找你确认。"];
  const stage = p.done ? "本期模拟已完成" : p.dispatching ? "阿岚正在派单" : stepTitles[p.role];
  return [p.name + " · " + stage, paused(p) ? "进度已保留，回到项目后可以继续。" : ProjectFlow.prompt(p.code)];
}

// Text input and the voice transcript share one explicit dispatch boundary.
function respond(q, active, previous) {
  const choice = q.normalize("NFKC").toUpperCase().replace(/[。！、,.!\s]/g, "")
    .match(/^(?:先算|先选|选择|就选|选|就)?([ABC])(?:公司|单位)?(?:吧|这家)?$/);
  if (choice && previous?.companies?.includes(choice[1])) {
    q = "帮我算一下 " + choice[1] + " 公司的工资";
  }
  const { payroll, denied, dateMismatch, codes } = Office.intent(q);
  const projects = Object.values(Office.projects);
  const matches = codes.map(code => Office.projects[code]);
  const code = codes[0] || active;
  const project = Office.projects[code];
  const role = roles.findIndex(([, name]) => q.includes(name));
  const options = matches.length ? matches : projects;
  if (dateMismatch) return { text: "目前只备好了 2026 年 8 月的资料。" };
  if (project.waiting && matches.length <= 1 && (matches.length || !previous?.options?.length)) {
    const reply = q.replace(/[，。！、,.!\s]/g, "").replace(/^[ABC](公司|单位)?/i, "");
    const item = ProjectFlow.question(code);
    if (reply === item.confirm.replace(/\s/g, "") || item.match.test(reply) ||
        /^(确认|同意|可以|好的|按你说的办|按建议处理|暂停|暂缓|先暂停|暂不确认|先核实|退回|退回核实|等我核实|不同意|先不算|等补资料)$/.test(reply)) {
      ProjectFlow.answer(code, reply);
      return Office.flow(code);
    }
  }
  if (denied) return { text: "好的，项目进度保持不变。" };
  if (payroll) {
    const start = p => {
      const request = matches.length === 1 ? q : "帮我算一下 " + p.name + "的工资";
      if (p.started || Office.dispatch(p.code, request)) Office.flow(p.code);
    };
    if (matches.length === 1) return start(project);
    return {
      text: "你要算哪家公司的工资？",
      companies: options.map(p => p.code),
      options: options.map(p => [p.name, () => start(p)]),
    };
  }
  if (/待办|待确认|待决策|请示/.test(q) && !matches.length) {
    const waiting = projects.filter(pending);
    return {
      text: waiting.length ? "这些项目在等你确认。" : "暂时没有需要你确认的事项。",
      options: waiting.map(p => [p.name, () => Office.flow(p.code)]),
    };
  }
  if (role >= 0) {
    const first = projects.find(p => p.started && !p.dispatching && p.role === role && !p.done);
    return Office.desk(matches.length ? code : first?.code || active, role);
  }
  if (/文件柜|原件|文件|资料|表格|原图|导出|查看.*表/.test(q)) {
    const doc = Docs.list(code).find(d =>
      ["考勤","餐费","用餐","驻场","规则","工资","薪资","复核"].some(k => q.includes(k) && d.title.includes(k)));
    return Office.files(code, doc?.key);
  }
  if (/进度|情况|到哪|谁在|怎么样|状态|算完|算了/.test(q) || matches.length) {
    if (matches.length !== 1) return {
      text: "选择要查看的项目。",
      options: options.map(p => [p.name, () => Office.flow(p.code)]),
    };
    return {
      text: project.name + " · " + (project.started ? ProjectFlow.prompt(code) : "资料已备好，尚未开始算薪。"),
      options: [["查看项目", () => Office.flow(code)]],
    };
  }
  return { text: "请告诉我公司和要办的事，例如“帮我算一下 A 公司的工资”。" };
}

function Secretary({ project }) {
  const panel = useRef(null);
  const form = useRef(null);
  const input = useRef(null);
  const reply = useRef(null);
  const choices = useRef(null);
  const [answer, setAnswer] = useState(null);
  const { code } = project;
  useLayoutEffect(() => {
    const unbind = Conversation.bind({
      panel: panel.current, input: input.current, form: form.current,
      reply: reply.current, choices: choices.current, code, context: "home",
    });
    function progress({ detail }) {
      if (detail.code === code && !project.dispatching) {
        setAnswer(prev => prev?.options?.length ? prev : null);
      }
    }
    window.addEventListener("office:progress", progress);
    return () => {
      unbind();
      window.removeEventListener("office:progress", progress);
    };
  }, [code, project]);

  function submit(e) {
    e.preventDefault();
    const q = input.current.value.trim();
    input.current.value = "";
    if (!q) return;
    const result = respond(q, code, answer);
    // A repeated prompt still constitutes a separate turn for the speech reader.
    if (result) setAnswer({ ...result, turn: (answer?.turn || 0) + 1 });
  }
  const [title, detail] = briefFor(project);
  const step = !answer && ProjectFlow.stepNote(code);
  return (
    <section ref={panel} className="glass secretary" aria-label="与总秘书阿岚对话" {...hover(4)}>
      <Portrait index={4} />
      <Wordmark />
      <h1>阿岚<small>总秘书</small></h1>
      <div id="officeBrief" ref={reply} aria-live="polite" data-progress={step ? "" : undefined}>
        {answer ? <span key={answer.turn}>{answer.text}</span> : <>{title}<p>{detail}</p></>}
      </div>
      <div id="officeChoices" ref={choices}>
        {answer?.options?.map(([label, action]) => <button key={label} onClick={action}>{label}</button>)}
      </div>
      <form id="consult" ref={form} onSubmit={submit}>
        <button type="button" id="browse" aria-label="查看该公司的文件" onClick={() => Office.files(code)}>
          <Icon name="folder" />
        </button>
        <input id="request" ref={input} aria-label="询问总秘书"
          placeholder={project.started ? "回复阿岚或交代其他任务" : "帮我算一下 A 公司的工资"}
          autoComplete="off" maxLength={180} />
        <button aria-label="发送给阿岚" type="submit"><Icon name="send" /></button>
      </form>
    </section>
  );
}

export default function Home({ code }) {
  const [highlighted, highlight] = useState(code);
  const [, refresh] = useReducer(n => n + 1, 0);
  useLayoutEffect(() => {
    window.addEventListener("office:progress", refresh);
    return () => window.removeEventListener("office:progress", refresh);
  }, []);

  const projects = Object.values(Office.projects);
  const selected = Office.projects[highlighted];
  const connected = selected.started && !selected.dispatching && !selected.done && !paused(selected);
  const preview = { highlight, reset: () => highlight(code) };
  return (
    <div id="officeHome">
      <div className="office-team">
        <Secretary project={Office.projects[code]} />
        <section className="office-staff" aria-label="专员工位">
          {roles.map(([, name], i) =>
            <Station key={name} index={i} task={assignment(projects, i, code)}
              connected={connected && selected.role === i} {...preview} />)}
        </section>
      </div>
      <section className="office-projects" aria-label="本月项目" data-project={code}>
        <div className="projects-title"><h2>项目进度</h2><span>2026 年 8 月</span>
          <small>{overview(projects)}</small>
        </div>
        {projects.map(p => <ProjectCard key={p.code} project={p} current={p === selected}
          connected={connected && p === selected} {...preview} />)}
      </section>
      {connected
        ? <AssignmentWire project={selected} />
        : <svg id="assignmentWire" aria-hidden="true" />}
    </div>
  );
}
