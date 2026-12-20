import { RawAData } from "./raw-a-data.js";
import { PayrollRecords } from "./records.js";

const proof = RawAData.proofs.find(p => p.target === "attendance");
export const shifts = ["日","白","夜","休","年"];
const normalize = value => value === "年休" ? "年" : value;
export const conflicts = proof.comparisons.filter(item => item.status === "diff").map(item => ({
  id:proof.rows[item.rowIndex][1], day:item.columnIndex - 1, cell:item.cell,
  position:item.position, raw:normalize(item.value), table:normalize(item.expected),
})).sort((a,b) => a.id.localeCompare(b.id) || a.day - b.day);

export function recordDecisions(previous, items, method, manual, reason, by, at = Date.now()) {
  if (!reason.trim() || !by || !["raw","table","manual"].includes(method))
    throw new Error("请填写核对依据。");
  const next = new Map(previous.map(item => [item.cell,item]));
  for (const item of items) {
    const mark = method === "manual" ? manual : item[method];
    if (!shifts.includes(mark)) throw new Error("请核实班次。");
    next.set(item.cell,{ ...item, method, mark, reason:reason.trim(), by, at });
  }
  return [...next.values()];
}

// Keep first-pass transcriptions immutable. Payroll consumes only the reviewed copy.
export function sourceResult(mode, decisions, by, at = Date.now()) {
  if (!["images","tables"].includes(mode)) throw new Error("请选择资料来源。");
  const images = mode === "images";
  const attendance = Object.fromEntries(PayrollRecords.A.time.map(row => [row[1],row.slice(6)]));
  const accepted = new Map(decisions.map(decision => [decision.cell,decision]));
  if (images) for (const {id,day,cell,raw,table} of conflicts) {
    const d = accepted.get(cell);
    if (!d || d.id !== id || d.day !== day || d.raw !== raw || d.table !== table ||
        !d.reason?.trim() || !d.by || !shifts.includes(d.mark) ||
        !["raw","table","manual"].includes(d.method) || (d.method !== "manual" && d[d.method] !== d.mark))
      throw new Error("请先核实所有考勤差异。");
    attendance[id][day - 1] = d.mark;
  }
  const edits = PayrollRecords.A.time.flatMap(([line,id,,from]) => {
    const value = attendance[id].filter(mark => mark === "夜").length;
    return value === from ? [] : [{id,field:"nights",value,from,cell:"F"+line+":AJ"+line}];
  });
  return {
    mode, attendance, by, at, edits,
    decisions:images ? conflicts.map(item => accepted.get(item.cell)) : [],
    summary:images ? "6 张影像与 4 张月度表已比对，已核实 "+conflicts.length+" 处考勤差异。" :
      "已选用整理后的 4 张月度表和员工名册。",
  };
}

export function chooseASource(project,onConfirm,onCancel) {
  return import("./SourceReview.jsx").then(({showSource}) =>
    showSource({draft:project.sourceDraft,onConfirm,onCancel}));
}
export function viewASource(review) {
  return import("./SourceReview.jsx").then(({showSource}) => showSource({review}));
}
