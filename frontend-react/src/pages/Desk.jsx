import { useText } from "./Appearance.jsx";
import { accounts, useAccount } from "../accounts.js";
import PromptBar from "./PromptBar.jsx";
import { deskPrompts, materialsQuestion, openRules } from "./deskPrompts.js";
import { readA } from "../aPayroll.js";
import { useBoard } from "../board.js";
import { routeChange } from "./rule-request.js";
import { useLayoutEffect, useRef, useState } from "react";
import { Docs, Office, ProjectFlow, byId, roles } from "../runtime.js";
import Icon from "../Icon.jsx";
import { useChatZoom } from "./ChatZoom.jsx";
import { deskCache } from "./evidence.js";
import { WorkBar, WorkReply, EvidencePane, usePortrait, useWorkroom } from "./Workspace.jsx";

// Questions are tied to a role and its supporting document. Manager decisions
// always go through the secretary, including when viewing a different desk.
const deskQuestions = {
  A(a) {
    return [
      ["资料覆盖了多少人？", "我核对了 11 人的考勤，共 " + a.nights + " 个夜班。另有 12 笔用餐记录，第 12、13 行都属于 A-011，分别是本月和跨期餐费。", "attendance"],
      ["餐费按哪条规则处理？", "按第 14、16 条，G 列是个人餐费，H 列是餐补，两项分开算。跨期的 " + a.meal + " 元也要单列，不影响本月应发。", "rules"],
      ["应发怎么算？", "按现有资料，11 人预计应发 " + a.total.toLocaleString("zh-CN") + " 元，包括基本工资、三项考核和 " + a.nights + " 个夜班的补助 " + a.allowance + " 元。我已扣除质量和休假扣款，计入同岗分摊。", "salary"],
      [a.meal + " 元从哪来？", "我查了 A-011 的用餐明细。G13 是跨期餐费 " + a.meal + " 元，G12 是本月的 84 元。两笔合计 " + (a.meal + 84).toFixed(2) + " 元，跨期部分还要核对原始餐单。", "review"],
    ];
  },
  B: [
    [
      "薪资表覆盖多少人？",
      "我在薪资表第 18 至 269 行核到 252 个工号。加上 7 名驻场人员，本月共 259 人。岗位在 I 列，岗位津贴在 BP 列。",
      "attendance",
    ],
    [
      "保障和延付如何处理？",
      "主任的保障工资是 5,000 元。需要补差时先取消延付，再算差额，月中入职或离职不补差。BU 列半年绩效只供核对，BD 列的不在岗扣款只扣一次。",
      "rules",
    ],
    [
      "驻场工资怎么算？",
      "我按 F 列的月薪标准算了 7 人，暂按满月、G 列延付 0 元试算，合计 37,465 元。还缺出勤记录，打包服务费不计入工资。",
      "onsite",
    ],
    [
      "哪几笔延付有差异？",
      "我比对了两张表。原表 CG 列有 91 人延付 45,500 元，费用表 Y 列只有 85 人、42,500 元。差了 6 笔，每笔 500 元，Y 列对应位置都是空白。",
      "review",
    ],
  ],
  C: [
    [
      "哪些考勤未核实？",
      "我从 14 张考勤表里核到 21 人。图 6 第 6 条记录看不清姓名，C-012 也缺考勤。目前没有证据表明是同一个人，我分开记录了。",
      "attendance",
    ],
    [
      "缺勤按什么规则折算？",
      "日工资按 21.75 天折算，法定加班计 3 倍，事假扣 1 倍。病假暂按日工资的 20% 扣减，原条款却写了事假天数，这一点还需确认。",
      "rules",
    ],
    [
      "基础工资是多少？",
      "22 人的基础工资暂计 91,320 元。19 人有原表依据，3 人用的是暂定标准，其中 C-012 为 0 元。请先核实这项标准，再确定应发金额。",
      "salary",
    ],
    [
      "费用分表有重复吗？",
      "我查到 9 月费用汇总表 B10 和 B11 同名，所以 23 行只有 22 个姓名。后勤 6 人、外包 16 人。我先保留两行，等核实身份后再合并。",
      "review",
    ],
  ],
};

// Keep each answer tied to the relevant sheet even after the next handoff.
function answerBasis(code, role, key) {
  if (role === 1) return {key, focus:{key,rowIndex:code === "A" ? 5 : 2,column:2}};
  // Previews precede the decision markers. Anchor these to the same cells.
  if (code === "A" && role === 3) return {key:"meals",focus:{key:"meals",id:"A-011",sourceRow:13,column:6}};
  if (code === "B" && role === 2) return {key,focus:{key,rowIndex:0,column:4}};
  if (code === "B" && role === 3)
    return {key,focus:{key,rowIndex:Docs.data(code,key).rows.findIndex(r => r[2]>0 && r[3]==null),column:3}};
  if (code === "C" && role === 0) return {key,focus:{key,id:"待归属",sourceRow:6,column:1}};
  if (code === "C" && role === 2) return {key,focus:{key,id:"C-012",column:2}};
  return {key};
}

function PeerButtons({ code, role, state }) {
  const ui = useText();
  function select(index) {
    if (index === role) return;
    Office.desk(code, index, deskCache(code, index).key || ProjectFlow.reports(code)[index][2]);
  }
  return <div id="workPeers">
    {roles.map(([, name, title, tone], i) =>
      <button key={i} data-role={i} aria-pressed={role === i} style={{ "--tone": tone }}
        data-state={i === role ? state : ProjectFlow.actorState(code, i)}
        onClick={() => select(i)}>{ui(name)}<small>{ui(title.slice(0, 2))}</small></button>
    )}
  </div>;
}

function DeskDiscussion({ code, role, room }) {
  const ui = useText();
  const { project, revision, session, evidence } = room;
  const { rows } = useBoard();
  const [, name, job] = roles[role];
  const sales = useAccount().id === "sales";
  const run = code === "A" ? readA(project.period) : null;
  const [sample, original, source] = (run ? deskQuestions.A(run) : deskQuestions[code])[role];
  const info = code === "B" && role === 2 && project.awaitingInput && !project.onsiteSupplied
    ? "7 人的月薪标准合计 37,465 元，考勤还没补齐。请先让小文核对实际出勤和本月延付，我再算工资。"
    : role === 2 && project.onsiteSupplied
    ? "小文已核对补交的考勤。7 人满月出勤、延付 0 元，月薪合计 37,465 元，不计打包服务费。"
    : role === 1 && project.batchRuleVersion
      ? "V" + project.batchRuleVersion + " 已按客户回函修订。日工资按 21.75 天折算，病假每天扣减日工资的 20%，事假按日工资扣减，法定加班计 3 倍。"
      : original;
  const prompts = deskPrompts({project,role,row:rows.find(r => r.code === code),sales,run,sample});
  const preview = !project.started || (project.active && project.phase < 0)
    || (!project.done && role > project.role);
  const [metric, detail] = ProjectFlow.reports(code)[role];
  const [intake, setIntake] = useState(null);
  const local = !project.waiting && intake;
  const state = local?.running ? "working" : ProjectFlow.actorState(code, role);
  const portrait = usePortrait(role, state, true);
  const log = useRef(null);
  const { panel, modal, expanded, toggle } = useChatZoom(name, project.name + " · " + project.period.replace("-","."));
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
    if (role === 1 && text === openRules) return Office.setup(code,1);
    if (text !== sample && ProjectFlow.replyA(code,text,role)) return;
    const change = role === 1 && routeChange(text, code, rows);
    if (change) {
      if (!change.sent) {
        Office.save(code,{ messages:[...project.messages, {from:ProjectFlow.operatorName,text}, {from:name,text:change.text}] });
        session.current.render();
      }
      return;
    }
    const intent = Office.intent(text);
    if (intent.payroll || intent.dateMismatch) return session.current.answer(text);
    const finding = role === 3 && project.waiting && text === "本次差异的依据是什么？";
    if (text !== sample && text !== materialsQuestion &&
        !/哪些|多少|凭据|依据|怎么算|如何|什么|怎么|明细|为何|为什么|哪来|覆盖|哪几|哪条|[?？]/.test(text)) {
      return session.current.answer(text);
    }
    const materials = text === materialsQuestion || (preview && text !== sample && !finding);
    const documents = Docs.list(code).filter(d => d.role === role).map(d => d.title).join("、");
    const awaitingSource = project.awaitingInput && source === project.stageDoc && text === sample;
    const basis = finding || awaitingSource ? ProjectFlow.evidence(code) :
      materials ? {key:ProjectFlow.reports(code)[role][2]} : answerBasis(code,role,source);
    const reply = materials ? "我这边有" + documents + "。" :
      finding ? ProjectFlow.question(code).message.replace(/^小审查到/, "我查到") :
      run?.blocker && role === 2 ? run.blocker : info;
    Office.save(code, { messages: [
      ...project.messages,
      { from: ProjectFlow.operatorName, text },
      { from: name, text:reply, basis },
    ] });
    session.current.render();
  }

  const messages = project.messages.length ? project.messages : [{ from: "阿岚", text: ProjectFlow.prompt(code) }];
  return <>
    <section className="desk-side" {...panel}>
      <div {...portrait} className="work-profile" data-actor={role} data-state={state}
        role="button" tabIndex={0} aria-expanded={expanded} aria-haspopup="dialog"
        aria-label={ui((expanded ? "收起" : "展开") + name + "的岗位对话")}
        onClick={toggle} onKeyDown={event => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            toggle(event);
          }
        }}>
        <div>
          <small id="workState">{ui(local?.status || ProjectFlow.roleState(code, role))}</small>
          <h1>{ui(name)}</h1><span>{ui(job)}</span>
        </div>
      </div>
      <PeerButtons code={code} role={role} state={state} />
      <div className="work-discussion">
        <div className="task-line">
          <b id="assignment">{ui(local?.title || detail + " · " + metric)}</b>
          {expanded && <button id="taskFile" onClick={() => evidence.current.reveal(ProjectFlow.reports(code)[role][2])}>
            {ui("工作资料")} <Icon name="arrow" />
          </button>}
        </div>
        <div id="dialogue" ref={log} role="log">
          {messages.map(({ from, text, basis }, i) => {
            const outgoing = accounts.some(a => a.name === from) || /^(我|张总|总经理(?: · 我)?)$/.test(from);
            // Previously saved conversations may predate per-message sources.
            const target = basis || (project.waiting && from === "阿岚" &&
              text === project.finding?.message && ProjectFlow.evidence(code));
            return <div key={i} className={outgoing ? "outgoing" : ""}>
              {!outgoing && <b>{ui(ProjectFlow.actorName(from))}</b>}
              <p>{outgoing ? text : ui(text)}{!outgoing && target && <button type="button" className="chat-basis"
                onClick={() => evidence.current.reveal(target.key,target.focus,"decision")}>{ui("查看依据")}</button>}</p>
            </div>;
          })}
        </div>
        <WorkReply code={code} role={role} expanded={expanded} answer={answer} evidence={evidence}>
          {expanded && <PromptBar items={prompts} onPick={answer}/>}
        </WorkReply>
      </div>
    </section>
    {modal}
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
      const chat = byId("deskChat");
      if (!chat?.open) return reveal(...args);
      // Wait for the reverse zoom to restore scroll before locating a mobile cell.
      chat.addEventListener("close", () => {
        if (evidence.current === doc) reveal(...args);
      }, { once:true, signal:doc.signal });
      byId("foldDeskChat").click();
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
