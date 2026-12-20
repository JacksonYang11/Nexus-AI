import { useText } from "./Appearance.jsx";
import { Fragment, useState, useRef } from "react";
import { Office, roles, deskTextures, secretaryGreeting } from "../runtime.js";
import { useAccount } from "../accounts.js";
import { hasRoster, firstPlan, firstStatus, readFirst, firstSample, firstErrors, parseFirstSheet, stepFirst } from "../firstPayroll.js";
import Icon from "../Icon.jsx";
import "../styles/setup-desk.css";
import "../styles/first-payroll.css";

const money = n => "¥" + n.toLocaleString("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2});
const time = at => new Date(at).toLocaleString("zh-CN",{hour12:false});
const pause = () => new Promise(resolve => setTimeout(resolve,matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 850));

function Path({stage}) {
  const ui = useText();
  const positions = {idle:0,check:0,audit:1,trial:2,review:3,archived:3};
  const index = positions[stage];
  return <div className="fp-path" key={stage} aria-label={ui("算薪交接")}>
    {[[0,"资料整理"],[3,"算前核对"],[2,"逐人试算"],[null,stage === "archived" ? "已归档" : "复核归档"]].map(([role,title],i) => {
      const [id,name] = role === null ? [0,"阿岚"] : roles[role];
      return <Fragment key={i}>
        {i > 0 && <div className="sd-path" data-linked={i <= index} data-moving={i === index} aria-hidden="true">
          <span className="sd-trace"><span>1 0 1 1 0 1</span><i/></span>
        </div>}
        <div className="fp-node" aria-current={i === index ? "step" : undefined} data-future={i > index}>
          <img src={id ? deskTextures[id-1].talk : secretaryGreeting} alt=""/>
          <div>{ui(name)}<small>{ui(title)}</small></div>
        </div>
      </Fragment>;
    })}
  </div>;
}

async function workbook(row,plan,data) {
  const XLSX = await import("xlsx");
  const book = XLSX.utils.book_new();
  const sheet = (name,lines) => {
    const ws = XLSX.utils.aoa_to_sheet(lines);
    ws["!cols"] = lines[0].map((_,i) => ({wch:Math.min(70,Math.max(18,...lines.map(line => String(line[i] ?? "").length * 2+2)))}));
    XLSX.utils.book_append_sheet(book,ws,name);
  };
  if (data) {
    sheet("应发工资", [["工号","岗位","出勤折算","出勤工资","夜班补贴","应发金额"], ...data.rows.map((person,i) => {
      const result = data.results[i];
      return [person.id,person.job,result.expression,result.wages,result.bonus,result.amount];
    }),["合计",null,null,null,null,data.total]]);
    sheet("规则依据",[["版本","生效日","适用范围","条款"],...plan.summary.split("\n").map(line => ["V"+plan.version,plan.effectiveDate,plan.scope,line])]);
    sheet("交接记录",[["时间","交出人","接收人","工作","结果"],...data.events.map(e => [time(e.at),e.from,e.to,e.action,e.result])]);
  }
  const source = data?.rows || firstSample(row,plan);
  sheet("工资标准与考勤",[plan.fields.map(([,label]) => label),...source.map(r => plan.fields.map(([field]) => r[field]))]);
  XLSX.writeFile(book,row.name + "-" + row.month + (data ? "-应发工资" : "-算薪导入示例") + ".xlsx");
}

function CheckRows({data,save,editable}) {
  const ui = useText();
  const [rows,setRows] = useState(data.rows);
  const errors = firstErrors(rows,data.plan);
  const count = rows.filter(r => r.confirmed).length;
  const blocked = errors.some(error => Object.keys(error).length);
  function update(index,patch) {
    const changed = rows.map((r,i) => i === index ? {...r,...patch} : r);
    const invalid = firstErrors(changed,data.plan);
    setRows(changed.map((r,i) => Object.keys(invalid[i]).length ? {...r,confirmed:false} : r));
  }
  return <>
    <div className="co-line"><h2>{ui("核对工资标准与考勤")}</h2><span className="co-meta">{data.file} {ui("· 已确认")} {count} / {rows.length} {ui("人")}</span></div>
    {blocked && <p role="alert">{ui("请先更正表内标红的字段，再确认对应行。")}</p>}
    <div className="fp-table"><table>
      <thead><tr><th>{ui("原表行")}</th>{data.plan.fields.map(([k,label]) => <th key={k}>{ui(label)}</th>)}<th>{ui("确认")}</th></tr></thead>
      <tbody>{rows.map((r,i) => <tr key={i} data-ok={r.confirmed}>
        <td>{i+2}</td>
        {data.plan.fields.map(([k,label]) => <td key={k}>
          <input aria-label={ui("第 " + (i+2) + " 行" + label)} aria-invalid={!!errors[i][k]} maxLength={64}
            value={r[k]} readOnly={!editable} onChange={e => update(i,{[k]:e.target.value,confirmed:false})}/>
          {errors[i][k] && <small className="co-alert">{errors[i][k]}</small>}
        </td>)}
        <td><input type="checkbox" aria-label={ui("确认第 " + (i+2) + " 行")} disabled={!editable || !!Object.keys(errors[i]).length}
          checked={!!r.confirmed} onChange={e => update(i,{confirmed:e.target.checked})}/></td>
      </tr>)}</tbody>
    </table></div>
    {editable && <div className="co-actions">
      <button className="co-btn" onClick={() => save("save",{rows})}>{ui("保存核对进度")}</button>
      <button className="co-btn" disabled={blocked} onClick={() => setRows(rows.map(r => ({...r,confirmed:count !== rows.length})))}>
        {ui(count === rows.length ? "取消全选" : "确认全部无误")}</button>
      <button className="co-btn primary" disabled={blocked || count !== rows.length} onClick={() => save("audit",{rows})}>{ui("交给小审核对")}</button>
    </div>}
  </>;
}

function Results({data}) {
  const ui = useText();
  const [index,select] = useState(0);
  const {rows,results,plan} = data;
  const person = rows[index], value = results[index];
  return <>
    <div className="co-line"><h2>{ui(data.stage === "archived" ? "归档应发工资" : "应发工资试算")} · {rows.length} {ui("人")}</h2><strong className="fp-sum">{money(data.total)}</strong></div>
    <div className="fp-detail">
      <div className="co-line"><h3>{person.id} · {ui(person.job)}</h3><span className="co-meta">{data.file} · {ui("原表行")} {index+2}</span></div>
      <p>{ui("出勤工资")}　{ui(value.expression)} = {ui(money(value.wages))}</p>
      {!!plan.rate && <p>{ui("夜班补贴")}　{person.nights} × {plan.rate} = {ui(money(value.bonus))}</p>}
      <strong>{ui("应发")}　{ui(money(value.amount))}</strong>
    </div>
    <div className="fp-table"><table>
      <thead><tr>{plan.fields.slice(1).map(([k,label]) => <th key={k}>{ui(label)}</th>)}<th>{ui("出勤工资")}</th>{!!plan.rate && <th>{ui("夜班补贴")}</th>}<th>{ui("应发金额")}</th></tr></thead>
      <tbody>{rows.map((r,i) => <tr key={r.id} data-current={i === index} onClick={() => select(i)}>
        <td><button type="button" aria-pressed={i === index} onClick={() => select(i)}>{r.id}</button></td>
        {plan.fields.slice(2).map(([k]) => <td key={k}>{r[k]}</td>)}
        <td>{money(results[i].wages)}</td>{!!plan.rate && <td>{money(results[i].bonus)}</td>}<td>{money(results[i].amount)}</td>
      </tr>)}</tbody>
    </table></div>
  </>;
}

export default function FirstPayroll({row}) {
  const ui = useText();
  const account = useAccount();
  const data = readFirst(row);
  const active = firstPlan(row);
  const status = firstStatus(row);
  const stage = status?.stale ? "idle" : data?.stage || "idle";
  const plan = stage === "idle" ? active : data.plan;
  const [busy,setBusy] = useState("");
  const [message,setMessage] = useState("");
  const [reason,setReason] = useState("");
  const [drag,setDrag] = useState(false);
  const [,refresh] = useState(0);
  const input = useRef(null);
  const editable = (status?.assignee || "sales") === account.id;
  function save(action,values) {
    try {
      stepFirst(row,data?.at,action,values);
      setMessage(action === "save" ? "核对进度已保存" : "");
      setReason("");
      refresh(n => n+1);
    } catch (err) { setMessage(err.message); }
  }
  async function run(text,fn) {
    if (busy) return;
    setMessage("");
    setBusy(text);
    try { await fn(); } catch (err) { setMessage(err.message); }
    finally { setBusy(""); }
  }
  function upload(file) {
    run("小文正在整理工资标准和考勤",async () => {
      let rows;
      if (file) {
        if (!/\.(xlsx?|csv)$/i.test(file.name) || file.size > 5*1024*1024) throw new Error("请选择 5 MB 以内的 Excel 或 CSV 文件。");
        const XLSX = await import("xlsx");
        const csv = /\.csv$/i.test(file.name);
        const book = XLSX.read(csv ? await file.text() : await file.arrayBuffer(),{type:csv ? "string" : "array",sheetRows:plan.count+2,raw:true});
        const sheet = book.Sheets[book.SheetNames[0]];
        rows = parseFirstSheet(XLSX.utils.sheet_to_json(sheet,{header:1,raw:false,defval:""}),plan);
      } else rows = firstSample(row,plan);
      await pause();
      save("import",{file:file?.name || (hasRoster(row,plan) ? "建档员工与示例考勤 · " : "脱敏示例 · ") + row.month,rows});
    });
  }
  const rules = <button className="co-link" onClick={() => Office.company(row.code,"rules")}>{ui("查看规则")} <Icon name="arrow"/></button>;
  if (plan.error) return <section className="co-panel"><h2>{ui("请先核对当月规则")}</h2><p>{ui(plan.error)}</p>{rules}</section>;
  return <section className="co-panel fp">
    <Path stage={stage}/>
    <div className="co-line"><h2>{row.month} · {plan.period} · {plan.count} {ui("人")}</h2>
      <span className="co-meta">V{plan.version} · {plan.effectiveDate} {ui("起 ·")} {plan.scope}</span>{rules}</div>
    {status?.stale && <p role="alert">{ui("本月规则已变更，原结果已暂停使用。重新导入后按 V")}{plan.version} {ui("试算。")}</p>}
    {message && <p role={message === "核对进度已保存" ? "status" : "alert"}>{ui(message)}</p>}
    {busy ? <div className="co-scanning" role="status">{busy}</div> : <>
      {editable && (stage === "idle" || stage === "check") && <input hidden type="file" ref={input} accept=".xlsx,.xls,.csv" onChange={e => { const file = e.target.files[0]; if (file) upload(file); e.target.value=""; }}/>}
      {stage === "idle" && <>
        <div className="fp-detail"><h3>{ui("小文 · 工资标准与考勤汇总表")}</h3>
          <p>{plan.fields.map(([,v]) => v).join("　/　")}</p>
          <details><summary>{ui("每月资料要求")}</summary>{plan.materials.map((v,i) => <p key={i}>{v}</p>)}</details>
        </div>
        {editable && <>
          <button className="co-drop" data-active={drag} onDragOver={e => {e.preventDefault();setDrag(true);}} onDragLeave={() => setDrag(false)}
            onDrop={e => {e.preventDefault();setDrag(false); if (e.dataTransfer.files[0]) upload(e.dataTransfer.files[0]);}} onClick={() => input.current.click()}>
            <Icon name="folder"/><b>{ui("点击上传，或拖入当月汇总表")}</b><span>{ui("Excel / CSV · 读取首张表 · 最多 5 MB")}</span>
          </button>
          <div className="co-actions">
            <button className="co-btn primary" onClick={() => upload()}>{ui(hasRoster(row,plan) ? "使用建档员工与示例考勤" : "使用脱敏示例")}</button>
            <button className="co-btn" onClick={() => run("正在生成模板",() => workbook(row,plan))}><Icon name="download"/>{ui("下载导入模板")}</button>
          </div>
        </>}
      </>}
      {stage === "check" && <>
        <CheckRows key={data.at} {...{data,save,editable}}/>
        {editable && <button className="co-link" onClick={() => input.current.click()}>{ui("重新导入并替换当月资料")} <Icon name="folder"/></button>}
      </>}
      {stage === "audit" && <>
        <h2>{ui("小审 · 算前核对通过")}</h2>
        <div className="fp-detail"><h3>{plan.count} {ui("人已确认 · 无重复工号")}</h3>
          <p>{data.file} {ui("· 计薪标准、出勤范围已核对")}</p>
          <p>{ui("出勤工资")}　{plan.basis}</p>{!!plan.rate && <p>{ui("夜班补贴　夜班数 ×")} {plan.rate} {ui("元")}</p>}
        </div>
        {editable && <div className="co-actions"><button className="co-btn" onClick={() => save("correct")}>{ui("返回小文更正")}</button>
          <button className="co-btn primary" onClick={() => run("小财正在按 V"+plan.version+" 逐人试算",async () => {await pause();save("trial");})}>{ui("交给小财试算")}</button>
        </div>}
      </>}
      {data?.results && stage !== "idle" && <>
        {data.reason && <p role="alert">{ui("审核退回 ·")} {ui(data.reason)}</p>}
        <Results data={data}/>
        {stage === "trial" && editable && <div className="co-actions">
          <button className="co-btn" onClick={() => save("correct")}>{ui("返回小文更正")}</button>
          <button className="co-btn primary" onClick={() => save("submit")}>{ui("交给小审复核")}</button>
        </div>}
        {stage === "review" && editable && <div className="co-line">
          <input aria-label={ui("退回原因")} placeholder={ui("退回时请填写原因")} maxLength={240} value={reason} onChange={e => setReason(e.target.value)}/>
          <button className="co-btn" onClick={() => save("return",{reason})}>{ui("退回更正")}</button>
          <button className="co-btn primary" onClick={() => save("archive")}>{ui("确认结果并归档")}</button>
        </div>}
        {stage === "archived" && <div className="co-success"><span>{time(data.archivedAt)} {ui("已归档")}</span>
          <button className="co-btn primary" onClick={() => run("正在生成工资表",() => workbook(row,plan,data))}><Icon name="download"/>{ui("导出工资表")}</button>
        </div>}
      </>}
      {!editable && stage !== "archived" && <p>{ui(stage === "review" ? "小审已复核，等待业务员确认归档。" : "等待业务员确认当月资料并提交核算结果。")}</p>}
    </>}
  </section>;
}
