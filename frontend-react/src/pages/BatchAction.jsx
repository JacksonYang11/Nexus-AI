import { useText } from "./Appearance.jsx";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAccount } from "../accounts.js";
import { archive, confirmInput } from "../board.js";
import { batchClauses, batchGate, resolveGate } from "../batchRules.js";
import { deskTextures, Docs, Office, ProjectFlow, roles } from "../runtime.js";
import Icon from "../Icon.jsx";
import BatchReport, { Grid } from "./BatchReport.jsx";
import "../styles/batch-action.css";

const reply = "客户回函已确认，8 月全员的病假扣款按病假天数 × 日工资 × 20% 计算。";

function RuleConflict({row, gate, note, setNote, editable}) {
  const ui = useText();
  const {stage} = gate;
  const evidenceId = useId();
  const draft = row.ruleDraft;
  const checks = draft?.validation?.checks ?? [];
  const sick = checks.find(c => c.label.startsWith("病假扣款"));
  if (stage === "existing") return <p>{ui("原有规则和草稿已保留。")}</p>;
  const clauses = stage === "submit" ? batchClauses(row) : draft.summary.split("\n");
  return <>
    <div className="ba-source">{ui("C 单位算薪规则 · 第 2 条　/　V")}{row.versions.length} → V{row.versions.length+1}</div>
    <div className="ba-pair">
      <div>{ui("原文 · 病假扣款")}<p><mark>{ui("事假天数")}</mark> {ui("× 日工资 × 20%")}</p></div>
      <div>{ui("修订 · 8 月全员生效")}<p><em>{ui("病假天数")}</em> {ui("× 日工资 × 20%")}</p></div>
    </div>
    {editable && stage === "submit" ? <div className="ba-note">
      <span><label htmlFor={evidenceId}>{ui("客户确认依据")}</label><button className="ba-link" onClick={()=>setNote(reply)}>{ui("填入回函内容")}</button></span>
      <textarea id={evidenceId} maxLength={400} rows={2} value={note} onChange={e=>setNote(e.target.value)} placeholder={ui("请填写客户已核实的计算方式与适用范围")}/>
    </div> : draft?.evidence?.map((line,i)=><p key={i}>{ui(line)}</p>)}
    {["validate","publish"].includes(stage) &&
      <p className="ba-trial">{ui("公式校验样例 · 病假 2 天 × 日工资 150 元 × 20%，预期 60 元")}
        {ui(sick && (sick.ok ? "，校验通过，实际 " + sick.actual + " 元。" : "，未通过。"))}</p>}
    {checks.filter(c=>!c.ok).map(c=><p role="alert" key={c.label}>{ui(c.label)} · {ui(c.error)}</p>)}
    <details open={stage === "approve" || stage === "submit"}>
      <summary>{ui("整版规则 ·")} {clauses.length} {ui("条")}</summary>
      <dl className="ba-checks">{clauses.map((line,i)=>{
        const [ref,field,...formula] = line.split("　");
        return <div key={i} data-change={field==="病假扣款"}><dt>{ref} · {ui(field)}</dt><dd>{formula.join("　")}</dd></div>;
      })}</dl>
    </details>
  </>;
}

function Onsite({supplied}) {
  const ui = useText();
  const onsite = Docs.data("B","onsite");
  return <>
    <div className="ba-source">{ui("驻场月工资基础 F2:G8 · 月薪标准合计 ¥37,465")}</div>
    <Grid caption="驻场考勤补件" columns={["员工编号","驻场地","月薪标准","原表考勤","补件考勤","本月延付"]}
      rows={onsite.rows.map(r=>[r[1],r[2],r[3],"缺失","全勤",0])} highlight={(_,j)=>!supplied && j===3}/>
  </>;
}

function Inputs({row}) {
  const ui = useText();
  const tabs = {A:["attendance","meals","deductions","rooms"],B:["attendance","onsite"],C:["attendance","missing"]}[row.code];
  const [selected, select] = useState(tabs[0]);
  const doc = Docs.data(row.code,selected);
  return <>
    <nav className="ba-tab">{tabs.map(id=><button key={id} aria-pressed={selected===id} onClick={()=>select(id)}>
      {ui(Docs.data(row.code,id).title)}
    </button>)}</nav>
    {selected === "onsite" ? <Onsite supplied/> : <>
      <div className="ba-source">{ui(doc.summary)}</div>
      <Grid columns={doc.columns} rows={doc.rows} caption={doc.title}
        highlight={(r,j)=>row.code==="C" && r[1]==="待归属" && j===1}/>
    </>}
  </>;
}

function Finding({code}) {
  const ui = useText();
  const {focus} = ProjectFlow.evidence(code);
  if (focus === "deferred") {
    const lines = Docs.data(code,"review").rows.filter(r=>r[2]>0 && r[3]==null);
    return <>
      <div className="ba-source">{ui("薪资原表 CG　/　费用表 Y · 6 笔共 ¥3,000")}</div>
      <Grid caption="延付差异" columns={["员工编号","原表位置","原延付","费用表位置","参考延付"]}
        rows={lines.map(r=>[r[1],"CG"+r[0],r[2],"Y"+r[5],"空白"])} highlight={(_,j)=>j===4}/>
    </>;
  }
  if (focus === "meals") {
    const doc = Docs.data(code,"review");
    return <>
      <div className="ba-source">{ui("用餐表 · A-011　/　G 列个人餐费")}</div>
      <Grid caption="跨期餐费" columns={doc.columns} rows={doc.rows.map(([n,...v])=>["G"+n,...v])}
        highlight={(r,j)=>r[0]==="G13" && j===3}/>
      <p>{doc.note}</p>
    </>;
  }
  if (focus === "unassigned") {
    const doc = Docs.data(code,"attendance");
    return <Grid caption="图 6" columns={doc.columns.slice(0,7)}
      rows={doc.rows.filter(r=>r[0]===6).map(r=>r.slice(0,7))} highlight={(r,j)=>r[1]==="待归属" && j===1}/>;
  }
  const doc = Docs.data(code,"missing");
  return <>
    <div className="ba-source">{ui("独立补漏表 C2:E2 · 暂记天数")}</div>
    <Grid caption={doc.title} columns={doc.columns} rows={doc.rows} highlight={(_,j)=>j>=2 && j<=4}/>
  </>;
}

function task(row) {
  const {code, project:p} = row;
  const gate = batchGate(row);
  if (gate) return {...gate, gate, role:gate.kind === "rule" ? 1 : 0};
  if (p.awaitingInput) return {
    stage:"input", title:"核对识别结果", owner:p.takenBy || "sales", role:0, action:"确认资料并计算",
    message:code==="C" ? "病假规则 V"+(p.batchRuleVersion ?? row.versions.at(-1).version)+" 已发布。请核对 22 人的资料，图 6 和补漏表还要分别确认。" :
      code==="B" ? "已按工号匹配 7 人的补件。请核对原表 252 人和驻场 7 人的资料。" : p.summary,
  };
  if (p.waiting) {
    const q = ProjectFlow.question(code);
    return {stage:"question",title:q.heading,owner:p.takenBy || "sales",role:code==="C"?0:3,action:q.confirm,message:q.message};
  }
  if (p.done) return {
    stage:"result", title:p.archived ? "已归档" : p.takenBy ? "待交还业务员" : "待确认归档", owner:p.takenBy || "sales", role:3, action:p.takenBy ? "交还业务员" : "确认结果并归档",
    message:code==="A" ? "跨期餐费已分列。请核对本期工资、餐费和复核记录。" :
      code==="B" ? "我已将 6 笔延付差异单列。归档保留原表和参考金额，差异仍需跟进。" :
      "我已把缺少考勤和标准的员工单列。本次归档保留试算明细，最终应发还要等单位核实。",
  };
  return null;
}

function Sheet({row, item, editable, close}) {
  const ui = useText();
  const {stage,role,action,message,title,gate} = item;
  const {code,name,month,project:p} = row;
  const speaker = roles[role][1];
  const [note,setNote] = useState("");
  const [returning,setReturning] = useState(false);
  const [error,setError] = useState("");
  const canReturn = editable && ["approve","validate","publish"].includes(stage);
  const needNote = returning || stage==="submit";
  async function proceed() {
    setError("");
    try {
      if (stage === "existing") { close(); Office.company(code,"rules"); return; }
      if (gate) {
        resolveGate(row, note, returning ? note : undefined);
        close();
        return;
      }
      let ok;
      if (stage === "input") ok = await confirmInput(code);
      if (stage === "result") ok = p.takenBy ? ProjectFlow.takeOver(code,false) : await archive(code);
      if (stage === "question") {
        const {focus} = ProjectFlow.evidence(code);
        if (p.waiting && ProjectFlow.question(code).confirm === action) {
          ProjectFlow.answer(code,action);
          ok = !!p.decisions[focus];
        }
      }
      if (!ok) throw new Error("当前进度已变化，请重新核对该公司的任务。");
      close();
    } catch (err) { setError(err.message); }
  }
  return <>
    <header>
      <div><span>{ui(name)}　/　{month}　·　{row.count} {ui("人")}</span><h2>{ui(title)}</h2></div>
      <button onClick={close} aria-label={ui("关闭")}><Icon name="close"/></button>
    </header>
    <div className="ba-content">
      <div className="ba-speaker">
        <img src={deskTextures[roles[role][0]-1].talk} alt=""/>
        <p><b>{ui(speaker)}</b>　{ui(message.startsWith(speaker) ? "我"+message.slice(speaker.length) : message)}</p>
      </div>
      {gate?.kind==="rule" && <RuleConflict {...{row,gate,note,setNote,editable}}/>}
      {stage==="supply" && <Onsite/>}
      {stage==="input" && <Inputs row={row}/>}
      {stage==="question" && <Finding code={code}/>}
      {stage==="result" && <BatchReport row={row}/>}
    </div>
    {returning && <textarea value={note} maxLength={300} rows={2} autoFocus aria-label={ui("退回原因")} placeholder={ui("请填写需要重新核实的内容")} onChange={e=>setNote(e.target.value)}/>}
    {error && <p role="alert">{ui(error)}</p>}
    <footer>
      {canReturn && <button onClick={()=>{setReturning(!returning);setNote("");setError("");}}>{ui(returning?"取消退回":"退回小规")}</button>}
      {p.archived ? <button onClick={close}>{ui("关闭报告")}</button> : editable ?
        <button className="ba-primary" onClick={proceed} disabled={needNote && !note.trim()}>
          {ui(returning?"确认退回":action)}
        </button> : <>
          <span>{ui("等待")}{ui(item.owner==="manager"?"审核经理":"业务员")}{ui("处理")}</span>
          <button onClick={()=>{close();window.dispatchEvent(new Event("nexus:open-accounts"));}}>{ui("切换账号")}</button>
        </>}
    </footer>
  </>;
}

export function BatchAction({row, className="", trigger, id}) {
  const ui = useText();
  const account = useAccount();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const item = task(row);
  const visible = !!item && item.gate?.kind!=="rule" && open;
  useLayoutEffect(()=>{
    if (!visible) { setOpen(false); return; }
    const dialog = ref.current;
    dialog.showModal();
    return ()=>dialog.close();
  },[visible]);
  if (item?.gate?.kind==="rule") return <button id={id} className={id ? className : "ba-trigger "+className} onClick={()=>Office.setup(row.code,1)}>{ui(trigger || "与小规核对")}</button>;
  if (!item) return <button className={"ba-trigger "+className} onClick={()=>Office.flow(row.code)}>{ui("查看流转")}</button>;
  const editable = !row.project.archived && account.id===item.owner;
  const label = item.stage==="result" ? editable ? item.action : "查看结果" :
    !editable ? "查看待办" : item.stage==="input" ? "核对资料" :
    item.stage==="question" ? "处理差异" : item.stage==="submit" ? "处理规则冲突" : item.action;
  const close = ()=>setOpen(false);
  return <>
    <button id={id} className={id ? className : "ba-trigger "+className} data-ready={editable} onClick={()=>setOpen(true)}>{ui(trigger || label)}</button>
    {visible && createPortal(<dialog ref={ref} aria-label={ui(item.title)} className="ba-dialog"
      onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===ref.current)close();}}>
      <div className="ba-sheet">
        <Sheet key={item.stage} {...{row,item,editable,close}}/>
      </div>
    </dialog>, document.body)}
  </>;
}
export default BatchAction;
