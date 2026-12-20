import { useText } from "./Appearance.jsx";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getAccount } from "../accounts.js";
import { readA } from "../aPayroll.js";
import { Office, ProjectFlow } from "../runtime.js";
import { canSuggestRule, mealEdit, nightEdit, nightQuery, nightRule } from "./deskPrompts.js";
import PromptBar from "./PromptBar.jsx";

// The native voice dialog lives outside the React tree. Both surfaces submit
// the same text through its original form, including during live handoffs.
export function useLanPrompts(items) {
  const sender = useRef(null);
  const [host, setHost] = useState(null);
  const bar = <PromptBar items={items} onPick={text => sender.current?.(text)} />;
  return { sender, setHost, bar:host && createPortal(bar,host) };
}

export function LanMic() {
  const ui = useText();
  return <button className="lan-toggle" type="button" aria-label={ui("与阿岚语音对话")} aria-haspopup="dialog"/>;
}

export function projectBasis(p) {
  const last = p.messages.at(-1);
  if (last?.direct || (last?.basis && last.text === p.summary)) return last.basis;
  if (p.waiting) return ProjectFlow.evidence(p.code);
  if (p.awaitingInput || p.done) return {key:ProjectFlow.primary(p.code)};
}

export function LanBasis({basis, reveal}) {
  const ui = useText();
  return basis ? <button className="chat-basis" type="button" data-basis={JSON.stringify(basis)}
    onClick={() => reveal(basis)}>{ui("查看依据")}</button> : null;
}

const option = (label, text, icon) => ({label,text,icon});
const sales = () => getAccount().id === "sales";
const progress = p => option(p.name + "进度", p.name + "的工资核算到哪一步了？", "list");
const payroll = p => {
  const scope = p.name + " " + Number(p.period.slice(5)) + " 月";
  return p.started ? option("进入 " + scope + "项目", "进入 " + scope + "项目", "work") :
    option("算 " + scope + "工资", "帮我算一下 " + scope + "的工资", "sum");
};

function aOptions(p) {
  const a = readA(p.period);
  const choices = [];
  if (sales() && !p.takenBy && (p.awaitingInput || p.waiting || p.done) && !p.archived && !a.archived && !a.blocker) {
    if (a.employees.find(e => e.id === "A-002")?.nights === 4)
      choices.push(nightEdit);
    if (p.waiting && a.meal === 104)
      choices.push(mealEdit);
  }
  if (!a.blocker) choices.push(nightQuery);
  return choices;
}

export function homePrompts(p, client, row) {
  if (client) return [
    option("小文核对资料","请小文核对公司资料","folder"),
    option("小规查看规则","请小规查看规则","list"),
  ];
  const items = [];
  if (p.started || sales()) items.push(payroll(p));
  if (p.period === "2026-08") {
    const group = [Office.projectAt("2026-08"),Office.projects.B,Office.projects.C];
    if (group.some(job => job.groupId)) items.push(option("批量算薪进度","查看 8 月批量算薪进度","list"));
    else if (sales() && group.filter(job => !job.started).length > 1)
      items.push(option("三家公司批量算薪","帮我算 A、B、C 三家公司的 8 月工资","sum"));
  }
  if (p.code === "A") {
    const other = Office.projectAt(p.period === "2026-09" ? "2026-08" : "2026-09");
    if (canSuggestRule(row,sales()))
      items.push({...nightRule,label:"请小规调整夜餐补助"});
    if (p.started) items.push(...aOptions(p));
    if (other.started || sales()) items.push(payroll(other));
  }
  items.push(progress(p),option("我有哪些待办？","我有哪些待确认的事项？","check"));
  if (p.code === "A" && !p.started) items.push(...aOptions(p));
  return items;
}

export function flowPrompts(p,intake,work) {
  const items = [];
  if (!p.started && sales() && !p.chooseProject && !p.journal?.some(e => e.type === "更正"))
    items.push(payroll(p));
  if (sales() && (intake.active || work?.active)) {
    const stage = intake.active ? "整理资料" : p.role === 2 ? "试算" : "复核";
    const text = (intake.paused || work?.paused ? "继续" : "暂停") + stage;
    items.push(option(text,text));
  }
  if (p.code === "A" && !p.waiting && !p.active) items.push(...aOptions(p));
  if (p.waiting) {
    const why = {
      meals:"为什么要核对 G13？", onsite:"驻场人员缺什么依据？", review:"延付差异在哪一行？",
      attendance:"原图哪一行不清楚？", missing:"缺考勤的补漏依据是什么？",
    }[ProjectFlow.question(p.code).doc] || "本次差异的依据是什么？";
    items.push(option(why,why,"list"));
  } else items.push(progress(p));
  return items;
}
