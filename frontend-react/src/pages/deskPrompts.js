import { readA } from "../aPayroll.js";

// Keep suggestions as actual messages. Typed and suggested requests enter the
// same intent, permission and monthly revision checks.
export const materialsQuestion = "有哪些工作资料？";
export const openRules = "规则变更与核对";
export const nightEdit = {label:"A-002 夜班改为 6 班",icon:"calendar",text:"把 A-002 的夜班改成 6 班，原因：补录 2 班夜班"};
export const mealEdit = {label:"G13 改为 80 元",icon:"compare",text:"把 G13 跨期餐费改成 80 元，原因：补录跨期餐费"};
export const nightQuery = {label:"A-002 夜餐怎么算？",text:"A-002 的夜餐补助怎么算的？"};
export const nightRule = {
  label:"9 月夜餐改为每班 18 元",icon:"list",
  text:"小规，请把 A 公司的夜餐补助改为每班 18 元。从 2026 年 9 月 1 日起生效，只适用于原来有夜餐补助的员工。",
};

export function canSuggestRule(row, sales) {
  return sales && row?.code === "A" && row.versions.at(-1)?.version === 1 && !row.ruleDraft && !readA("2026-09").locked;
}

export function deskPrompts({project:p, role, row, sales, run, sample}) {
  const items = [];
  const person = run?.employees.find(v => v.id === "A-002");
  const editable = run && sales && !p.takenBy && !p.active && !p.archived && !run.archived && !run.blocker;
  const payroll = !p.started && !p.chooseProject && !run?.changes.length && !run?.blocker && sales;
  const month = Number(p.period.slice(-2)) + " 月";
  if (role === 0 && editable && person?.nights === 4) {
    items.push(nightEdit);
  }
  if (editable && run.meal === 104 && (role === 0 || (role === 3 && p.waiting))) {
    items.push(mealEdit);
  }
  if (role === 1 && canSuggestRule(row,sales)) items.push(nightRule);
  if (role === 2 && person && !run.blocker)
    items.push(nightQuery);
  if (role === 3 && p.waiting) items.unshift({label:"哪一项待核实？",text:"本次差异的依据是什么？"});
  items.push({label:sample,text:sample});
  if (payroll && role !== 1)
    items.push({label:"核算 " + month + "工资",icon:"sum",text:"帮我算一下 " + p.name + " " + month + "的工资"});
  if (role === 1) items.push({label:openRules,text:openRules,icon:"folder"});
  items.push({label:materialsQuestion,text:materialsQuestion,icon:"folder"});
  return items;
}

export function setupPrompts({role,row,sales,intake}) {
  if (!role) return ["员工表怎么导入？","登记了多少人？","工资和考勤怎么算？"].map(text => ({label:text,text}));
  const items = [];
  if (intake === "published" && canSuggestRule(row,sales)) items.push(nightRule);
  items.push({label:"下一步做什么？",text:"规则核对的下一步做什么？"});
  const pending = row.ruleDraft?.items?.filter(item => item.status !== "confirmed");
  if (pending?.length) items.push({label:"还有哪些待核项？",text:"还有哪些待核项？"});
  if (row.versions.length) items.push({label:"已发布的规则是哪一版？",text:"已发布的规则是哪一版？"});
  if (row.setup) items.push({label:"工资和考勤怎么算？",text:"工资和考勤怎么算？"});
  return items;
}

export function demoResolution(code, item) {
  if (code !== "A" || item.kind !== "unchanged" || item.status !== "disputed" ||
      item.issue !== item.text || item.history?.length) return "";
  if (item.source === "V1 · 第 5 行" && item.text.replace(/^模拟配置　/,"试算依据　") === "试算依据　分位处理　分项到分，按编号顺序分配，余分归同岗末人。班制和任职状态待核。")
    return "建议按客户核实后的在岗名册确认班制和任职状态。";
  if (item.source === "V1 · 第 6 行" && item.text === "第 14、16 条　用餐　个人餐费看 G 列，季度餐补按月另列。跨期 104 元尚待确认。")
    return "建议单列跨期餐费，核对所属月份后再扣，不计入夜餐补助。";
  return "";
}
