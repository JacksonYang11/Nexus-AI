import { useText } from "./Appearance.jsx";
import { useLayoutEffect, useRef, useState } from "react";
import { useAccount } from "../accounts.js";
import { Office, roles, deskTextures, secretaryGreeting, money, ProjectFlow } from "../runtime.js";
import Icon from "../Icon.jsx";
import BatchAction from "./BatchAction.jsx";
import {report, exportReport} from "./BatchReport.jsx";
import "../styles/batch-queue.css";

const people = rows => rows.reduce((sum, row) => sum + row.count, 0);
function download(rows) {
  const reports = rows.map(row => ({row,...report(row)}));
  const cover = {
    title:"归档清单",
    columns:["工资所属月","公司","人数","核算项目","金额","规则版本","批次","确认人","归档时间"],
    rows:reports.map(({row,label,amount,version,batch,signature}) => [row.month,row.name,row.count,label,
      amount,"V"+version,batch,signature?.from,new Date(row.project.archivedAt).toLocaleString("zh-CN")]),
  };
  const detail = reports.flatMap(({row,sheets}) => sheets.map(sheet => ({...sheet,title:row.code+"-"+sheet.title})));
  return exportReport(rows[0].month + "-批量算薪归档清单", [cover,...detail]);
}

function Result({row}) {
  const ui = useText();
  const {label,amount,trial,version} = report(row);
  return <>
    <span className="bq-money">V{version} · {ui(label)} <strong>{money(amount)}</strong></span>
    {trial && <small>{trial.count} {ui("人试算 · 病假扣款")} {money(trial.sickCost)} · {trial.missing} {ui("人待补")}</small>}
  </>;
}

function message(row, gate) {
  const p = row.project;
  if (gate) return [gate.title, gate.message];
  if (p.done) return [p.archived ? "已归档" : p.takenBy ? "待交还业务员" : "待确认归档"];
  if (p.awaitingInput) return ["待确认识别结果", p.summary];
  if (p.waiting) return [ProjectFlow.question(row.code).heading, ProjectFlow.question(row.code).message];
  return [row.status, ProjectFlow.stepNote(row.code) || p.summary];
}

function CompanyLane({row}) {
  const ui = useText();
  const p = row.project;
  const gate = row.batchGate;
  const [title, detail] = message(row, gate);
  const index = gate ? (gate.kind === "onsite" ? 0 : 1) : p.role;
  const [id, name] = roles[index];
  const paused = p.held || p.intakePaused || p.workPaused;
  const state = p.archived ? "finished" : gate || p.waiting ? "issue" :
    p.done || p.awaitingInput || paused ? "hold" : "working";
  const portrait = deskTextures[id - 1][state === "working" ? "work" : "talk"];
  return <article className="bq-lane" data-code={row.code} data-state={state}>
    <button type="button" className="bq-name" onClick={() => Office.company(row.code, "payroll")} title={ui("打开公司资料")}>
      <b>{ui(row.name)}</b><small>{row.count} {ui("人")}</small>
    </button>
    <button type="button" className="bq-agent" onClick={() => Office.flow(row.code)} title={ui("查看员工流转")}
      aria-label={ui("查看" + row.name + "员工流转")}>
      <img src={portrait} alt="" key={portrait}/><span>{ui(name)}<Icon name="arrow"/></span>
    </button>
    <div className="bq-step" key={title}>
      <b><i/>{ui(title)}</b>
      {p.done ? <Result row={row}/>
        : <span title={ui(detail)}>{ui(detail)}</span>}
    </div>
    <div className="bq-action"><BatchAction row={row}/></div>
  </article>;
}

function Branches({rows}) {
  return <svg className="bq-wires" aria-hidden="true" viewBox="0 0 100 300" preserveAspectRatio="none">
    {rows.map((row,i) => {
      const y = (i+.5) * 300 / rows.length;
      const d = 'M0 150 C50 150 32 ' + y + ' 100 ' + y;
      return <g key={row.code} data-moving={!!row.project.active}>
        <path d={d}/>
        <path d={d} pathLength="100"/>
      </g>;
    })}
  </svg>;
}

// One August task per client. An ineligible selection never enters a group.
export default function BatchQueue({board, compact}) {
  const ui = useText();
  const root = useRef(null);
  const {rows} = board;
  const account = useAccount();
  const [error, setError] = useState("");
  const groupId = rows.find(row => row.project?.groupId)?.project.groupId;
  useLayoutEffect(() => {
    if (groupId && !compact && root.current?.getBoundingClientRect().top < 0)
      root.current.scrollIntoView({block:"start"});
  },[groupId,compact]);
  if (!groupId) return null;
  const group = rows.filter(row => row.project?.groupId === groupId);
  const archived = group.filter(row => row.project.archived).length;
  const complete = archived === group.length;
  const title = group.length + " 家 · " + people(group) + " 人";
  const progress = complete ? "全部已归档" : "已归档 " + archived + " / " + group.length + " 家";
  if (compact) return <button type="button" className="bq-short glass" onClick={Office.payroll}>
    <Icon name="sum"/><b>{ui("批量算薪")}</b><span>{ui(title)}</span><span>{progress}</span><Icon name="arrow"/>
  </button>;
  const manager = account.id === "manager";
  const switchNeeded = group.some(row => {
    const p = row.project;
    if (p.archived) return false;
    const owner = row.batchGate?.owner || (p.done || p.awaitingInput || p.waiting ? p.takenBy || "sales" : "");
    return owner && owner !== account.id;
  });
  return <section ref={root} className="bq-panel glass" aria-label={ui("批量算薪进度")}>
    <div className="bq-heading">
      <h2>{ui("批量算薪")} <small>{ui(title)}</small></h2>
      <span aria-live="polite">{progress}</span>
      {complete && <button className="wb-button" onClick={() => {setError(""); download(group).catch(() => setError("导出失败，请重试"));}}>
        <Icon name="download"/>{ui("导出归档清单")}</button>}
      {switchNeeded && <button type="button" className="wb-button" onClick={() => window.dispatchEvent(new Event("nexus:open-accounts"))}>
        <Icon name="compare"/>{ui("切换至")}{ui(manager ? "业务员" : "审核经理")}</button>}
    </div>
    {error && <p role="alert">{ui(error)}</p>}
    <div className="bq-map">
      <div className="bq-lead"><img src={secretaryGreeting} alt=""/><strong>{ui("阿岚")}</strong><small>{ui(complete ? "已完成汇总" : "协调中")}</small></div>
      <Branches rows={group}/>
      <div className="bq-jobs">
        {group.map(row => <CompanyLane key={row.code} row={row}/>)}
      </div>
    </div>
  </section>;
}
