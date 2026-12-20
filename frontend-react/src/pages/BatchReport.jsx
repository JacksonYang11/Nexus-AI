import { useText } from "./Appearance.jsx";
import { useState } from "react";
import { Docs, money, PayrollSteps, ProjectFlow } from "../runtime.js";
import Icon from "../Icon.jsx";

const stamp = time => time ? new Date(time).toLocaleString("zh-CN", {hour12:false}) : "—";
const value = n => typeof n === "number" ? n.toLocaleString("zh-CN",{maximumFractionDigits:2}) : n ?? "—";

export function Grid({ columns, rows, highlight, caption }) {
  const ui = useText();
  return <div className="ba-scroll" tabIndex={0}>
    <table aria-label={ui(caption)}>
      <thead><tr>{columns.map((col,i) => <th key={i}>{ui(col)}</th>)}</tr></thead>
      <tbody>{rows.map((line,i) => <tr key={i}>
        {line.map((cell,j) => <td key={j} data-flag={highlight?.(line,j)}>{typeof cell === "string" ? ui(cell) : value(cell)}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

function review(row) {
  const {code, payroll, project} = row;
  if (code === "A") return [
    ["考勤表 · 第 7 条", payroll.nights + " 班 × " + payroll.rate + " 元，夜餐补助 " + money(payroll.allowance) + " 已计入应发。"],
    ["用餐表 G12、G13", "A-011 当期 84 元，跨期补扣 " + payroll.meal + " 元，个人餐费共 " + money(84+payroll.meal) + "，与应发分列。"],
  ];
  if (code === "B") return [
    ["驻场工资基础 F2:G8", project.onsiteSupplied
      ? "已补交 7 人考勤，均为全勤，延付 0 元。月薪标准合计 ¥37,465，已包含在 259 人的明细中。"
      : "7 人暂按满月出勤、延付 0 元试算，驻场出勤仍需核实。"],
    ["原表 CG · 费用表 Y", "保留 6 笔共 ¥3,000 的延付差异。参考应发按费用表 X 列展示，待核实延付去向。"],
  ];
  return [
    ["工资规则 · 第 2 条", project.batchRuleVersion
      ? "V" + project.batchRuleVersion + " 已生效，病假扣款按病假天数 × 日工资 × 20% 计算。基础工资合计未扣减病假，最终应发待核。"
      : "病假暂按病假天数 × 日工资 × 20% 试算，原条款的计算依据仍需核实。"],
    ["原图 6 · 序号 6", "姓名不清，保留未归属记录，不分配给员工。"],
    ["补漏表 C2:E2", "C-012 的加班、病假及事假按 0 天试算，基本工资暂列 0 元，考勤和标准仍需补齐。"],
    ["费用分表", "后勤 6 人、形式外包 16 人，同名分行只计 1 人。"],
  ];
}

// The preview and all exported sheets share one snapshot of the current company's data.
export function report(row) {
  const {code, project:p, payroll, name, month} = row;
  const sheet = Docs.data(code, "salary");
  const amount = Math.round(sheet.rows.reduce((sum,r) => sum + Number(r[sheet.total] || 0),0)*100)/100;
  const label = {A:"预计应发", B:"参考应发", C:"预计基础工资"}[code];
  const batch = payroll?.batch ?? 1;
  const version = payroll?.version ?? p.batchRuleVersion ?? 1;
  const log = ProjectFlow.history(code);
  const signature = log.findLast(e => e.type === "归档");
  const summary = [
    ["公司", name], ["工资所属月",month], ["批次",batch], ["规则版本","V"+version],
    ["核算人数",row.count], [label,amount], ["来源",sheet.source],
    ["归档状态",p.archived ? "已归档" : "待确认归档"], ["确认人",signature?.from ?? "—"], ["归档时间",stamp(p.archivedAt)],
  ];
  const checks = review(row);
  const sheets = [
    {title:"核算汇总", columns:["项目","本期结果"], rows:summary},
    {title:"工资明细", columns:sheet.columns, rows:sheet.rows},
    {title:"复核报告", columns:["来源","复核意见"], rows:checks},
    {title:"交接记录", columns:["时间","交出","接收","工作","处理结果"], rows:log.map(e=>[stamp(e.at),e.from,e.to,e.work,e.result || e.decision])},
  ];
  let trial = null;
  if (code === "C") {
    const costs = PayrollSteps.calculate("C").rows;
    const complete = costs.filter(r => r.adjusted != null);
    const sum = key => complete.reduce((total,r)=>total+Math.round(r[key]*100),0)/100;
    trial = {count:complete.length, missing:costs.length-complete.length, sickCost:sum("sickCost"), adjusted:sum("adjusted")};
    summary.push(["可试算人数",trial.count],["资料暂缺人数",trial.missing],["本期病假扣款",trial.sickCost],["可试算人员考勤调整后小计",trial.adjusted]);
    const byId = new Map(costs.map(item=>[item.id,item]));
    sheets[1].columns = ["脱敏编号","基本工资","病假天数","病假扣款","事假天数","事假扣款","法定加班工资","考勤调整后试算",...sheet.columns.slice(3)];
    sheets[1].rows = sheet.rows.map(r => {
      const c = byId.get(r[1]);
      return [c.id,c.base,c.sick,c.sickCost,c.personal,c.leaveCost,c.holidayPay,c.adjusted ?? "缺资料",...r.slice(3)];
    });
  }
  return {trial, sheets, label, amount, batch, version, checks, signature};
}

export async function exportReport(filename, sheets) {
  const {utils,writeFile} = await import("xlsx");
  const book = utils.book_new();
  for (const {title,columns,rows} of sheets) {
    const sheet = utils.aoa_to_sheet([columns,...rows]);
    sheet["!cols"] = columns.map((_,i)=>({wch: Math.min(85, Math.max(16,...rows.map(r=>String(r[i]??"").length*2+2)))}));
    utils.book_append_sheet(book,sheet,title);
  }
  writeFile(book,filename+".xlsx");
}

export default function BatchReport({row}) {
  const ui = useText();
  const [detail, setDetail] = useState(false);
  const [error, setError] = useState("");
  const {trial, sheets, label, amount, batch, version, checks, signature} = report(row);
  const {name, month, project:p} = row;
  const filename = [name,month,"第"+batch+"批",p.archived?"归档":"待确认归档",label].join("_");
  return <>
    <section className="ba-amount">
      <div>{ui(label)}<strong>{money(amount)}</strong></div>
      <div>{row.count} {ui("人 · V")}{version} {ui("· 第")} {batch} {ui("批")}
        <button className="ba-link" onClick={()=>exportReport(filename,sheets).catch(()=>setError("报表导出失败，请重试。"))}>
          <Icon name="download"/>{ui("导出核算表及复核报告")}
        </button>
      </div>
    </section>
    {trial && <p className="ba-trial">{trial.count} {ui("人可试算，")}{trial.missing} {ui("人暂缺资料。本期病假扣款")} {money(trial.sickCost)}{ui("，考勤调整后")} {trial.count} {ui("人小计")} {money(trial.adjusted)}。</p>}
    {error && <p role="alert">{ui(error)}</p>}
    <nav className="ba-tab">
      <button aria-pressed={!detail} onClick={()=>setDetail(false)}>{ui("复核报告")}</button>
      <button aria-pressed={detail} onClick={()=>setDetail(true)}>{ui("工资明细 ·")} {row.count}</button>
    </nav>
    {detail ? <Grid {...sheets[1]} caption={sheets[1].title}/> :
      <dl className="ba-checks">{checks.map(([title,text])=><div key={title}><dt>{ui(title)}</dt><dd>{ui(text)}</dd></div>)}</dl>}
    {p.archived && <p>{ui(signature?.from)} · {stamp(p.archivedAt)} {ui("确认归档")}</p>}
  </>;
}
