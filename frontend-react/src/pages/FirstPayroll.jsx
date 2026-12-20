import { useText } from "./Appearance.jsx";
import { Fragment, useLayoutEffect, useState, useRef } from "react";
import { Office, roles, secretary, deskActors } from "../runtime.js";
import { usePortrait } from "./Workspace.jsx";
import { Thinking } from "./CompanyTeam.jsx";
import { portraitTrails } from "../shared/chat-zoom.js";
import lan from "../portraits/avatar-lan.png";
import wen from "../portraits/avatar-wen.png";
import cai from "../portraits/avatar-cai.png";
import shen from "../portraits/avatar-shen.png";
import { useAccount } from "../accounts.js";
import { hasRoster, firstPlan, firstStatus, readFirst, firstSample, firstErrors, parseFirstSheet, continueFirst, stepFirst } from "../firstPayroll.js";
import Icon from "../Icon.jsx";
import "../styles/setup-desk.css";
import "../styles/first-payroll.css";

const money = n => "¥" + n.toLocaleString("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2});
const time = at => new Date(at).toLocaleString("zh-CN",{hour12:false});
const pause = () => new Promise(resolve => setTimeout(resolve,matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 850));

const personas = {0:wen, 2:cai, 3:shen, 4:lan};

function Portrait({role,working}) {
  const portrait = usePortrait(role,working ? "working" : "waiting",true);
  const holder = useRef(null);
  useLayoutEffect(()=>{
    const actor = deskActors.get(role);
    if (working) actor.until = 0;
    return portraitTrails(holder.current,actor);
  },[role,working]);
  return <div className="nc-agent" ref={holder}>
    <div className="lan-face" {...portrait}/>
  </div>;
}

function Team({role,working,stage}) {
  const ui = useText();
  const handoff = stage === "review" || stage === "archived";
  const team = handoff ? [3,4] : [4,role];
  return <div className="fp-path" key={stage + role} aria-label={ui("算薪交接")}>
    {team.map((id,i) => <Fragment key={id}>
      {i > 0 && <div className="sd-path" data-linked="true" data-moving={working || stage!=="idle"} aria-hidden="true">
        <span className="sd-trace"><span>1 0 1 1 0 1</span><i/></span>
      </div>}
      <div className="fp-node" aria-current={i ? "step" : undefined}>
        <img src={personas[id]} alt=""/>{ui((roles[id] || secretary)[1])}
      </div>
    </Fragment>)}
  </div>;
}

function Report({stage,plan,data,working,rechecking}) {
  const ui = useText();
  if (stage==="idle") return ui(working ? "我在核对表头、人数和工资所属月份" : "把本月的工资标准和考勤表发给我，我来整理。");
  if (stage==="check") return ui("我已整理好 "+plan.count+" 人的资料。请核对表格，确认后我会请阿岚安排核算。");
  if (stage==="review") return ui("小审已核对逐人明细，"+plan.count+" 人应发合计 "+money(data.total)+"。请确认是否归档。");
  if (stage==="archived") return ui("本月工资已归档。你可以下载工资表和交接记录。");
  if (data.reason) return ui("这次核算已退回，请先更正资料。");
  if (!working) return ui("已保留当前进度，随时可以继续核算。");
  if (stage==="audit") return ui("我在核对工号、工资标准和出勤范围");
  return ui(rechecking ? "我在复算每笔工资，对照应发合计" : "我在按 V"+plan.version+" 的标准逐人核算工资");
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

function CheckRows({data,save,editable,confirm}) {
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
      <button className="co-btn primary" disabled={blocked || count !== rows.length} ref={confirm} onClick={() => save("audit",{rows})}>{ui("确认资料并计算")}</button>
    </div>}
  </>;
}

function Results({data,index,select}) {
  const ui = useText();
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
  const account = useAccount();
  return <MonthlyRun key={account.id+row.code+row.month} row={row} account={account}/>;
}

function MonthlyRun({row,account}) {
  const ui = useText();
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
  const [focus,setFocus] = useState(false);
  const [index,select] = useState(0);
  const [prompt,write] = useState("");
  const [response,reply] = useState("");
  const input = useRef(null);
  const confirm = useRef(null);
  const editable = (status?.assignee || "sales") === account.id;
  const resumable = (stage==="audit" || stage==="trial") && !data.reason;
  const running = resumable && status?.state==="running";
  const rechecking = running && stage==="trial" && status.owner==="小审";
  const importing = busy.startsWith("小文");
  const working = running || importing;
  const role = stage==="audit" || (running && rechecking) ? 3 : stage==="trial" ? 2 :
    stage==="review" || stage==="archived" ? 4 : 0;
  function save(action,values) {
    try {
      if (action==="resume") continueFirst(row,data.at);
      else stepFirst(row,data?.at,action,values);
      setMessage(action === "save" ? "核对进度已保存" : "");
      if (action==="audit") continueFirst(row,readFirst(row).at);
      if(action==="import" || action==="correct") select(0);
      reply("");
      setReason("");
      refresh(n => n+1);
    } catch (err) {
      setMessage(err.message);
    }
  }
  function converse(e) {
    e.preventDefault();
    const q = prompt.trim();
    if (!q) return;
    write("");
    if (editable && stage==="check" && q==="确认资料并计算") {
      if (!confirm.current || confirm.current.disabled) return reply("请先核对并确认每一行。");
      return confirm.current.click();
    }
    if (editable && stage==="review") {
      if (q==="确认结果并归档") return save("archive");
      const match = q.match(/^退回更正[：:， ]+(.+)$/);
      if (match) return save("return",{reason:match[1]});
    }
    if (editable && resumable && !running && q==="继续核算") return save("resume");
    if (editable && (stage==="trial" || stage==="audit") && q==="返回小文更正") return save("correct");
    if (/规则|标准|依据/.test(q)) return reply("本月采用 V"+plan.version+"，"+plan.basis+"。"+(plan.rate ? "每个夜班补贴 "+plan.rate+" 元。" : ""));
    if (/人数|多少人/.test(q)) return reply(row.month+" 的计薪范围是 "+plan.count+" 人。");
    if (stage!=="idle" && data?.results) {
      const i = data.rows.findIndex(r=>r.id.toLowerCase()===q.toLowerCase());
      if (i>=0 || /怎么算|明细|合计|应发/.test(q)) {
        const n = i>=0 ? i : index;
        select(n);
        const result = data.results[n];
        return reply(/合计/.test(q) ? "应发合计 "+money(data.total)+"。" :
          data.rows[n].id+" 的出勤工资 "+money(result.wages)+"，夜班补贴 "+money(result.bonus)+"，应发 "+money(result.amount)+"。");
      }
    }
    reply("可以问我本月的计薪标准或人数。试算完成后，输入工号就能查明细。");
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
  const report = <Report {...{stage,plan,data,working,rechecking}}/>;
  const name = (roles[role] || secretary)[1];
  return <div className="fp-space" data-focus={focus} onKeyDown={e=>{
    if(e.key==="Escape" && focus) {e.stopPropagation();setFocus(false);}
  }}>
    <aside className="co-panel fp-desk" hidden={focus}>
      <Team {...{stage,role,working}}/>
      <Portrait key={role} {...{role,working}}/>
      <section className="fp-chat">
        <h3>{ui(name)}</h3>
        <div aria-live="polite">{working ? <Thinking>{report}</Thinking> : report}</div>
        {response && <p role="status">{ui(response)}</p>}
        <form onSubmit={converse}>
          <input aria-label={ui("回复"+name)} maxLength={240} value={prompt} onChange={e=>write(e.target.value)}
            placeholder={ui("回复"+name+"…")}/>
          <button disabled={!prompt.trim()} aria-label={ui("发送")}><Icon name="send"/></button>
        </form>
      </section>
    </aside>
    <section className="co-panel fp">
    <div className="co-line">
      <h3>{ui(status?.status || "当期算薪")}</h3>
      <button className="co-btn" aria-pressed={focus} onClick={()=>setFocus(!focus)}>
        <Icon name={focus ? "back" : "expand"}/>{ui(focus ? "返回协作" : "放大表单")}
      </button>
    </div>
    <div className="co-line"><h2>{row.month} · {plan.period} · {plan.count} {ui("人")}</h2>
      <span className="co-meta">V{plan.version} · {plan.effectiveDate} {ui("起 ·")} {plan.scope}</span>{rules}</div>
    {status?.stale && <p role="alert">{ui("本月规则已变更，原结果已暂停使用。重新导入后按 V")}{plan.version} {ui("试算。")}</p>}
    {message && <p role={message === "核对进度已保存" ? "status" : "alert"}>{ui(message)}</p>}
    {resumable && editable && !running && <div className="co-actions">
      {status.issue!=="继续核算" && <p role="alert">{status.issue}</p>}
      <button className="co-btn primary" onClick={()=>save("resume")}>{ui("继续核算")}</button>
    </div>}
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
        {data.reason && <p role="alert">{ui("退回原因")} · {data.reason}</p>}
        <CheckRows key={data.at} {...{data,save,editable,confirm}}/>
        {editable && <button className="co-link" onClick={() => input.current.click()}>{ui("重新导入并替换当月资料")} <Icon name="folder"/></button>}
      </>}
      {stage === "audit" && <>
        <h2>{ui("小审 · 算前核对")}</h2>
        <div className="fp-detail"><h3>{plan.count} {ui("人已确认 · 无重复工号")}</h3>
          <p>{data.file} {ui("· 计薪标准、出勤范围")}</p>
          <p>{ui("出勤工资")}　{plan.basis}</p>{!!plan.rate && <p>{ui("夜班补贴　夜班数 ×")} {plan.rate} {ui("元")}</p>}
        </div>
        {editable && <div className="co-actions"><button className="co-btn" onClick={() => save("correct")}>{ui("返回小文更正")}</button>
        </div>}
      </>}
      {data?.results && stage !== "idle" && <>
        {data.reason && <p role="alert">{ui("审核退回 ·")} {ui(data.reason)}</p>}
        <Results {...{data,index,select}}/>
        {stage === "trial" && editable && <div className="co-actions">
          <button className="co-btn" onClick={() => save("correct")}>{ui("返回小文更正")}</button>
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
    </section>
  </div>;
}
