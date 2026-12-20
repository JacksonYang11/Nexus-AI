import { useText } from "./Appearance.jsx";
import { useLayoutEffect, useRef, useState } from "react";
import { Office, money } from "../runtime.js";
import "../styles/correction-review.css";

const signed = n => (n > 0 ? "+" : n < 0 ? "−" : "") + money(Math.abs(n));

// History uses the staff snapshot taken before that particular change. Never
// recalculate an earlier comparison using the current rule or current roster.
export function ImpactComparison({change:c}) {
  const ui = useText();
  return <div className="cr-comparison">
    {c.edits.map(edit => {
      const {field,id,from,to,delta,cell} = edit;
      const meal = field === "meal";
      const staff = c.beforeEmployees.find(e=>e.id===id);
      return <div key={id+field} className="cr-item">
        <div className="cr-line">
          <strong>{id}　{ui(meal ? "跨期餐费" : "夜班次数")}</strong>
          <span>{ui(meal ? "用餐表 G13" : cell ? "上传考勤表 " + cell : edit.row ? "月度考勤表 · 第 " + edit.row + " 行" : "月度考勤表")}</span>
        </div>
        <div className="cr-line">
          <span>{ui(from)} → {to} {ui(meal ? "元" : "班")}</span>
          <b>{ui(meal ? "餐费 " + signed(to-from) : "夜餐补助 " + signed(delta))}</b>
        </div>
        {meal ? <small>{ui("个人餐费单列，不计入应发工资。")}</small> : <>
          <small>V{c.version} {ui("第 7 条 · 每班")} {money(staff.rate)}　{ui("补助")} {money(staff.amount)} → {money(staff.amount+delta)}</small>
          <small>{ui("个人应发")} {money(staff.gross)} → {money(staff.gross+delta)}</small>
        </>}
      </div>;
    })}
    <div className="cr-total cr-line">
      <span>{ui("预计应发合计")}　{money(c.beforeTotal)} → {money(c.total)}</span>
      <b>{ui(c.delta ? signed(c.delta) : "应发不变")}</b>
    </div>
  </div>;
}

function ReviewDialog({review,close}) {
  const ui = useText();
  const dialog = useRef(null);
  const [error,setError] = useState("");
  const {draft:c} = review;
  const p = Office.projects.A;
  useLayoutEffect(()=>{
    const node = dialog.current;
    node.showModal();
    return ()=>node.close();
  },[]);
  function resolve(confirm) {
    try {
      if (confirm) review.confirm();
      else review.cancel();
      close();
    } catch (e) { setError(e.message); }
  }
  return <dialog ref={dialog} className="cr-dialog" aria-labelledby="cr-title"
    onCancel={e=>{e.preventDefault();resolve(false);}}>
    <div className="cr-body">
      <h2 id="cr-title">{ui("确认更正影响")}</h2>
      <div className="cr-context">{ui("A 公司")}　{c.period}　{ui("·　第")} {c.batch-1} → {c.batch} {ui("批")}</div>
      <ImpactComparison change={c}/>
      <div className="cr-source">{ui(c.source)}　·　{ui(c.reason)}</div>
      {p.started && <div>{ui(p.done ? "确认后撤回原审批，" : "确认后")}{ui("小文复查资料。您核实后，小财重算，小审重新审核。")}</div>}
      {error && <div role="alert">{ui(error)}</div>}
    </div>
    <div className="cr-controls">
      <button onClick={()=>resolve(false)}>{ui("取消")}</button>
      <button onClick={()=>resolve(true)} disabled={!!error}>{ui(p.started ? "确认更正并复查" : "确认更正")}</button>
    </div>
  </dialog>;
}

export default function CorrectionReview() {
  const [review,setReview] = useState(null);
  useLayoutEffect(()=>{
    const open = event => setReview(event.detail);
    const reset = () => setReview(null);
    window.addEventListener("a:review",open);
    window.addEventListener("nexus:account",reset);
    return ()=>{
      window.removeEventListener("a:review",open);
      window.removeEventListener("nexus:account",reset);
    };
  },[]);
  return review && <ReviewDialog review={review} close={()=>setReview(null)}/>;
}
