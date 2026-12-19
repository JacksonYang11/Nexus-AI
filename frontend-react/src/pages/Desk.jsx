import { useLayoutEffect, useRef, useState } from "react";
import { Docs, Office, ProjectFlow, byId, roles } from "../runtime.js";
import Icon from "../Icon.jsx";
import { deskCache } from "./evidence.js";
import { WorkBar, WorkReply, EvidencePane, usePortrait, useWorkroom } from "./Workspace.jsx";

// Questions are tied to a role and its supporting document. Manager decisions
// always go through the secretary, including when viewing a different desk.
const deskQuestions = {
  A: [
    [
      "资料覆盖了多少人？",
      "11 人的 31 日考勤共 61 个夜班，另有 12 笔用餐记录。用餐表第 12、13 行的脱敏编号相同，分别记录当期和跨期餐费。",
      "attendance",
    ],
    [
      "餐费按哪条规则处理？",
      "第 14、16 条要求看 G 列个人缴纳，H 列是独立餐补。跨期 104 元单独核对，不改变当月应发。",
      "rules",
    ],
    [
      "应发怎么算？",
      "模拟应发合计 50,105 元。基本工资加三项考核和夜餐，减质量扣款及休假扣减，再加同岗核增。61 个夜班按每班 15 元计 915 元。",
      "salary",
    ],
    [
      "104 元从哪来？",
      "用餐表第 13 行 G 列模拟补扣 104 元，上一行当期为 84 元。两行个人缴纳合计 188 元，独立餐补不计入。",
      "review",
    ],
  ],
  B: [
    [
      "薪资表覆盖多少人？",
      "领航表第 18 至 269 行共 252 个工号。另有 7 名驻场，合并后共 259 人。I 列是文字岗位，BP 列是岗位津贴。",
      "attendance",
    ],
    [
      "保障和延付如何处理？",
      "需补差时先取消延付，再计算差额。主任保障 5,000 元，中途入离职不补差。半年绩效 BU 仅展示，BD 不在岗不重复扣款。",
      "rules",
    ],
    [
      "驻场工资怎么算？",
      "驻场月工资基础的 F 列共 7 人，标准合计 37,465 元。按满月、G 列延付为 0 模拟，不能把打包服务费用作工资。",
      "onsite",
    ],
    [
      "哪几笔延付有差异？",
      "CG 列有 91 人延付 45,500 元，参考 Y 列为 85 人、42,500 元。6 笔各 500 元对应空白，需进一步核实。",
      "review",
    ],
  ],
  C: [
    [
      "哪些考勤未核实？",
      "14 张转录覆盖 21 人，原图 6 序号 6 单独保留。C-012 缺少可确认的原图，暂用独立补漏表核对，不能认领这条疑行。",
      "attendance",
    ],
    [
      "缺勤按什么规则折算？",
      "按 21.75 天折算日工资。法定加班计 3 倍，事假扣 1 倍。病假扣 20% 为模拟口径，原文字段仍待确认。",
      "rules",
    ],
    [
      "基础工资是多少？",
      "19 人有基础表，另 3 人仅有模拟标准。22 人基础合计 91,320 元，C-012 的零标准仍待核实，尚不能确定应发。",
      "salary",
    ],
    [
      "费用分表有重复吗？",
      "9 月汇总 B10 与 B11 同名，23 行对应 22 个唯一姓名。后勤 6 人、形式外包 16 人，保留分行并核对。",
      "review",
    ],
  ],
};

const previewQuestion = "有哪些工作资料？";

function PeerButtons({ code, role, state }) {
  function select(index) {
    if (index === role) return;
    Office.desk(code, index, deskCache(code, index).key || ProjectFlow.reports(code)[index][2]);
  }
  return <div id="workPeers">
    {roles.map(([, name, title, tone], i) =>
      <button key={i} data-role={i} aria-pressed={role === i} style={{ "--tone": tone }}
        data-state={i === role ? state : ProjectFlow.actorState(code, i)}
        onClick={() => select(i)}>{name}<small>{title.slice(0, 2)}</small></button>
    )}
  </div>;
}

function DeskDiscussion({ code, role, room }) {
  const { project, revision, session, evidence } = room;
  const [, name, job] = roles[role];
  const [sample, info, source] = deskQuestions[code][role];
  const preview = !project.started || (project.active && project.phase < 0)
    || (!project.done && role > project.role);
  const question = preview ? previewQuestion : sample;
  const [metric, detail] = ProjectFlow.reports(code)[role];
  const [intake, setIntake] = useState(null);
  const local = !project.waiting && intake;
  const state = local?.running ? "working" : ProjectFlow.actorState(code, role);
  const portrait = usePortrait(role, state, true);
  const log = useRef(null);
  const chat = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const scroll = useRef(0);
  useLayoutEffect(() => {
    if (role !== 0) return;
    const pane = byId("evidence");
    const progress = event => setIntake(event.detail);
    pane.addEventListener("intake:local", progress);
    return () => pane.removeEventListener("intake:local", progress);
  }, [role]);
  useLayoutEffect(() => {
    log.current.scrollTop = log.current.scrollHeight;
  }, [revision]);
  function answer(raw) {
    const text = raw.trim();
    if (!text) return;
    const intent = Office.intent(text);
    if (intent.payroll || intent.dateMismatch) return session.current.answer(text);
    if (text !== sample && text !== previewQuestion &&
        !/哪些|多少|凭据|依据|怎么算|如何|什么|怎么|明细|为何|为什么|哪来|覆盖|哪几|哪条|[?？]/.test(text)) {
      return session.current.answer(text);
    }
    const documents = Docs.list(code).filter(d => d.role === role).map(d => d.title).join("、");
    Office.save(code, { messages: [
      ...project.messages,
      { from: ProjectFlow.operatorName, text },
      { from: name, text: preview ? "我的工作资料包括" + documents + "。" : info },
    ] });
    evidence.current.reveal(preview ? ProjectFlow.reports(code)[role][2] : source);
    session.current.render();
  }

  // Move this same live panel into the modal so the WebGL canvas, unsent
  // draft and log viewport survive expansion. Never remount the workspace.
  function toggle() {
    const profile = portrait.ref.current, side = profile.parentElement;
    const dialog = chat.current;
    const messages = log.current;
    const bottom = messages.scrollHeight - messages.scrollTop - messages.clientHeight;
    if (!dialog.open) {
      scroll.current = window.scrollY;
      dialog.append(side);
      dialog.showModal();
      byId("workInput").elements[0].focus({ preventScroll: true });
    } else {
      dialog.close();
      byId("sourceModal").parentElement.prepend(side);
      window.scrollTo(0, scroll.current);
      profile.focus({ preventScroll: true });
    }
    setExpanded(dialog.open);
    messages.scrollTop = messages.scrollHeight - messages.clientHeight - bottom;
  }
  const messages = project.messages.length ? project.messages : [{ from: "阿岚", text: ProjectFlow.prompt(code) }];
  return <>
    <section className="desk-side">
      <div {...portrait} className="work-profile" data-actor={role} data-state={state}
        role="button" tabIndex={0} aria-expanded={expanded} aria-haspopup="dialog"
        aria-label={(expanded ? "收起" : "展开") + name + "的岗位对话"}
        onClick={toggle} onKeyDown={event => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            toggle();
          }
        }}>
        <div>
          <small id="workState">{local?.status || ProjectFlow.roleState(code, role)}</small>
          <h1>{name}</h1><span>{job}</span>
        </div>
      </div>
      <PeerButtons code={code} role={role} state={state} />
      <div className="work-discussion">
        <div className="task-line">
          <b id="assignment">{local?.title || detail + " · " + metric}</b>
          <button id="taskFile" onClick={() => evidence.current.reveal(ProjectFlow.reports(code)[role][2])}>
            工作资料 <Icon name="arrow" />
          </button>
        </div>
        <div id="dialogue" ref={log} role="log">
          {messages.map(({ from, text }, i) =>
            <div key={i} className={from === ProjectFlow.operatorName ? "outgoing" : ""}><b>{ProjectFlow.actorName(from)}</b><p>{text}</p></div>
          )}
        </div>
        <button className="desk-ask" onClick={() => answer(question)}><Icon name="chat" />{question}</button>
        <WorkReply code={code} role={role} answer={answer} evidence={evidence} />
      </div>
    </section>
    <dialog id="deskChat" ref={chat} aria-label={name + " · " + job}
      onCancel={e => { e.preventDefault(); toggle(); }}>
      <button id="foldDeskChat" onClick={toggle}><Icon name="back" />返回工位</button>
    </dialog>
  </>;
}

export default function Desk({ code, role, docKey }) {
  const [initialSheet] = useState(() =>
    history.state?.sheet || docKey || deskCache(code, role).key || ProjectFlow.reports(code)[role][2]);
  const room = useWorkroom(code, role, initialSheet);
  const { evidence, revision } = room;
  useLayoutEffect(() => {
    const doc = evidence.current;
    const reveal = doc.reveal;
    doc.reveal = (...args) => {
      if (byId("deskChat").open) byId("foldDeskChat").click();
      return reveal(...args);
    };
  }, [evidence]);
  useLayoutEffect(() => { evidence.current.syncDesk(); }, [evidence, revision]);
  return <section id="desk" className="work-page" style={{ "--tone": roles[role][3] }}>
    <WorkBar code={code} evidence={evidence} desk />
    <div className="work-columns">
      <DeskDiscussion code={code} role={role} room={room} />
      <EvidencePane />
    </div>
  </section>;
}
