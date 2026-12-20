import { useText } from "./Appearance.jsx";
import { describeRules } from "./MonthlyUpdates.jsx";
import Icon from "../Icon.jsx";
import { useAccount } from "../accounts.js";
import { tasksFor } from "../insights.js";
import { Office, ProjectFlow, Docs, money } from "../runtime.js";
import "../styles/decisions.css";

// Show the scope of a question, not a presumed wage adjustment. These figures
// are read from the same source rows the specialists have flagged.
function describe(row) {
  const { code, gate, count } = row;
  if (row.project?.awaitingSource) return ["待选择资料", count + " 人", "继续选择"];
  if (row.first) return [row.issue || row.status, count + " 人", row.first.stage === "review" ? "确认归档" : "核对资料"];
  if (row.batchGate) return [row.batchGate.title, row.batchGate.kind==="onsite" ? "7 人" : count+" 人",row.batchGate.kind==="rule" ? "核对规则" : "补交考勤"];
  if (gate === "input") return ["核对月度资料识别结果", count + " 人", "核对资料"];
  if (gate === "review" && row.project?.takenBy) return ["交还业务员", count + " 人", "复核结果"];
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

// Rule submissions are company-wide, even when the payroll month changes.
export function RuleInbox({rows}) {
  const ui = useText();
  const account = useAccount();
  const manager = account.id === "manager";
  const items = rows.flatMap(row => {
    const draft = row.ruleDraft;
    const item = draft ?? row.versions.at(-1);
    if (!item?.at || (manager ? draft?.stage !== "review" :
      !(item.submittedBy === account.name || item.returns?.some(r=>r.submittedBy===account.name)))) return [];
    return [{row,item}];
  }).sort((a,b)=>Number(b.item.stage==="returned")-Number(a.item.stage==="returned") || b.item.at-a.item.at);
  if (!manager && !items.length) return null;
  const title = manager ? "待我审批" : "我的规则申请";
  return <section className="glass rule-inbox" aria-label={ui(title)}>
    <div className="ri-head">
      <h2>{ui(title)} <span>{items.length}</span></h2>
      {manager && !items.length && <span>{ui("暂无待审核规则")}</span>}
      {manager && items.length>0 && <button onClick={Office.todos}>{ui("待办中心")} <Icon name="arrow"/></button>}
    </div>
    <div className="ri-list">
      {items.map(({row,item})=>{
        const returned = item.stage==="returned";
        const published = !item.stage;
        const status = published ? "已发布" : returned ? "已退回" : item.stage==="review" ? "待经理审核" : "修订中";
        const label = !manager ? status : item.returns?.length ? "重新提交" : item.version ? "规则变更" : "首次发布";
        const version = item.version + (published?0:1);
        const last = item.returns?.at(-1);
        const note = returned ? item.reason : item.changeReason || item.scope;
        const who = returned ? item.reviewer : published ? item.operator : item.submittedBy || item.author;
        const open = () => {
          if (!manager && (returned || item.stage==="edit")) Office.setup(row.code,1);
          else Office.company(row.code,"rules",published ? {version} : {submittedAt:item.submittedAt});
        };
        return <button className="ri-item" data-code={row.code} key={row.code + item.at}
          data-returned={returned} onClick={open}>
          <span><strong>{ui(row.name)}　V{version}</strong><small>{ui(label)}{last && !returned && item.stage==="review" ? " · "+ui("第")+" "+(item.returns.length+1)+" "+ui("轮") : ""}</small></span>
          <span><strong>{ui(describeRules(item))}</strong><small title={note}>{note}</small></span>
          <span><strong>{ui(who)} · {new Date(item.at).toLocaleString(undefined,{month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false})}</strong>
            <small>{item.effectiveDate} {ui("起")}</small></span>
          <span className="ri-go">{ui(manager?"审核规则":returned?"修改规则":item.stage==="edit"?"继续修订":"查看规则")}<Icon name="arrow"/></span>
        </button>;
      })}
    </div>
  </section>;
}

export default function Decisions({ rows, month }) {
  const ui = useText();
  const account = useAccount();
  const pending = rows.flatMap(row => tasksFor(row, account)).filter(task => task.decision && task.section !== "rules");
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
        onClick={() => Office.company(row.code, section,{collaborate:true})}>
        <strong title={ui(row.name)}>{ui(row.name)}</strong>
        <span className="wd-owner">{ui(owner)}</span>
        <span className="wd-matter">{matter}</span>
        <span className="wd-scope" data-issue={section === "payroll" && !row.gate}>{scope}</span>
        <span className="wd-action">{ui(action)}<Icon name="arrow"/></span>
      </button>;
    })}
  </section>;
}
