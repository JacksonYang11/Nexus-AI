import { useText } from "./Appearance.jsx";
import Icon from "../Icon.jsx";
import { useAccount } from "../accounts.js";
import { tasksFor } from "../insights.js";
import { Office, ProjectFlow, Docs, money } from "../runtime.js";
import "../styles/decisions.css";

// Show the scope of a question, not a presumed wage adjustment. These figures
// are read from the same source rows the specialists have flagged.
function describe(row) {
  const { code, gate, count } = row;
  if (row.first) return [row.issue || row.status, count + " 人", row.first.assignee === "manager" ? "审核结果" : "核对资料"];
  if (row.batchGate) return [row.batchGate.title, row.batchGate.kind==="onsite" ? "7 人" : count+" 人",row.batchGate.kind==="rule" ? "核对规则" : "补交考勤"];
  if (gate === "input") return ["核对月度资料识别结果", count + " 人", "核对资料"];
  if (gate === "review") return ["复核本期结果并确认归档", count + " 人", "复核结果"];
  const { focus } = ProjectFlow.evidence(code);
  switch (focus) {
    case "meals": {
      const line = Docs.data(code,"meals").rows.find(r => r[0] === 13);
      return ["用餐表 G13 · 跨期补扣", line ? "餐费 " + money(line[6]) : "1 笔", "核对餐费"];
    }
    case "onsite":
      return ["驻场人员缺出勤依据", Docs.data(code,"onsite").rows.length + " 人", "核对出勤"];
    case "deferred": {
      const differences = Docs.data(code,"salary").rows.filter(r => r[4] > 0 && r[5] == null);
      const amount = differences.reduce((sum,r) => sum + r[4], 0);
      return [differences.length + " 笔延付 · 原表与费用表不符", "延付差额 " + money(amount), "核对延付"];
    }
    case "unassigned":
      return ["原图 6 · 序号 6 姓名不清", "1 条未归属", "核对归属"];
    case "missing":
      return ["C-012 缺少本月考勤", "1 人", "核对补漏"];
    default:
      return [row.issue, "—", "核对问题"];
  }
}

export default function Decisions({ rows, month }) {
  const ui = useText();
  const account = useAccount();
  const pending = rows.flatMap(row => tasksFor(row, account)).filter(task => task.decision);
  if (!pending.length) return null;
  return <section className="wb-decisions glass" aria-label={ui(month + " 需要我决策")}>
    <div className="wd-head">
      <h2>{ui("需要我决策")} <span>{pending.length}</span></h2>
      <button onClick={() => Office.todos()}>{ui("查看全部")} <Icon name="arrow"/></button>
    </div>
    <div className="wd-labels" aria-hidden="true">
      <span>{ui("客户公司")}</span><span>{ui("经办人")}</span><span>{ui("待确认事项")}</span><span>{ui("涉及范围")}</span>
    </div>
    {pending.slice(0,3).map(task => {
      const { row, section, owner } = task;
      const [matter, scope, action] = section === "rules"
        ? [task.issue, row.count ? row.count + " 人" : "—", task.action] : describe(row);
      return <button key={row.code + section} className="wb-decision" data-code={row.code}
        onClick={() => Office.company(row.code, section)}>
        <strong title={ui(row.name)}>{ui(row.name)}</strong>
        <span className="wd-owner">{ui(owner)}</span>
        <span className="wd-matter">{matter}</span>
        <span className="wd-scope" data-issue={section === "payroll" && !row.gate}>{scope}</span>
        <span className="wd-action">{ui(action)}<Icon name="arrow"/></span>
      </button>;
    })}
  </section>;
}
