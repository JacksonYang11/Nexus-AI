// Monthly front-end adapter. Only store approved unit-rate references, explicit
// corrections and revision history. Source uploads stay in the file reader.
import { PayrollRecords } from "./shared/records.js";
import { getAccount } from "./accounts.js";
import { nightRate, selectRuleVersion } from "./ruleEngine.js";

const sample = PayrollRecords.A;
const key = period => "nexus:payroll:A:v1:" + period;
const cents = n => Math.round(n * 100);
const money = n => cents(n) / 100;
const months = ["2026-08", "2026-09"];
const base = {version:1, rate:15, scope:"本期名册", effectiveDate:"2026-08-01"};
let editable = () => true;
export function setAEditGuard(fn) { editable = fn; }
function load(name, fallback) {
  try { return JSON.parse(globalThis.localStorage?.getItem(name)) ?? fallback; }
  catch { return fallback; }
}
function save(period, state) {
  try { localStorage.setItem(key(period), JSON.stringify(state)); }
  catch { throw new Error("无法保存本轮核算，请检查浏览器存储空间。"); }
}
function applicable(period) {
  if (!months.includes(period)) return {...base,blocker:"A 公司仅有 8 月和 9 月的资料，请切换月份。"};
  const versions = load("nexus:rules:v1:A", []);
  const published = [base, ...(Array.isArray(versions) ? versions : []).filter(v=>v?.version > 1 && v.effectiveDate)];
  const version = selectRuleVersion(published, period+"-01", () => true);
  const end = selectRuleVersion(published, period+(period===months[0]?"-31":"-30"), () => true);
  if (version !== end) return {...base,blocker:"规则在月中生效，请按生效日期分段核算。"};
  if (version === base) return base;
  const {version:number, scope, effectiveDate, items, approvedAt, validation, summary} = version;
  const line = summary?.split("\n").find(s=>/夜餐补助|夜班补贴/.test(s));
  const rate = line && nightRate(line);
  const originalOnly = /^原(?:有|来|先)?(?:享有|享受|有|具备|适用)?夜餐补助(?:资格)?(?:的)?(?:人员|人|员工)$/.test(scope);
  const allowed = originalOnly || /^(?:A\s*公司)?(?:全体员工|所有员工|全员)$/.test(scope);
  let blocker="";
  if (!approvedAt || !validation?.ok || !items?.length || items.some(i=>i.status!=="confirmed"))
    blocker="该版缺少审批、核对或校验记录，请先重新发布";
  else if (!allowed || !rate || items.some(i=>i.kind!=="unchanged" && i.text!==line))
    blocker="本次仅支持调整夜餐补助单价，请核实变更条款和适用人员。";
  return {version:number,rate:rate||base.rate,scope,effectiveDate,originalOnly,blocker};
}
function project(period, state) {
  const policy = state.rule || applicable(period);
  const changes = state.changes || [];
  const data = { ...sample, time:sample.time.map(t=>t.slice()), meals:sample.meals.map(t=>t.slice()), salary:sample.salary.map(t=>t.slice()) };
  const meal = data.meals.find(m=>m[0]===13);
  const current = new Map();
  for (const change of changes) for (const edit of change.edits) {
    if (edit.field === "meal") {
      meal[6]=edit.to;
      meal[8]=money(meal[6]+meal[7]);
    } else current.set(edit.id, edit);
  }
  const employees = data.time.map(t=>{
    const id=t[1], wage=data.salary.find(r=>r[1]===id);
    const originalNights=t[3];
    const edit=current.get(id);
    const nights=edit?.to ?? originalNights;
    const rate=policy.originalOnly && !originalNights ? base.rate : policy.rate;
    const amount=money(nights*rate);
    const gross=money(wage[3]-wage[8]+amount);
    t[3]=nights;
    wage[3]=gross;
    wage[8]=amount;
    return {id,nights,rate,amount,gross,originalNights,cell:edit?.cell,updated:!!edit};
  });
  const total=employees.reduce((sum,e)=>sum+cents(e.gross),0)/100;
  const nights=employees.reduce((sum,e)=>sum+e.nights,0);
  const allowance=employees.reduce((sum,e)=>sum+cents(e.amount),0)/100;
  const note=(period===months[1]?"9 月试算沿用 8 月的班次及其他工资项。":"")+
    (policy.originalOnly?"新单价只适用于原有补助资格人员，暂按原考勤表中有夜班记录的人员认定。":"本次试算仅根据夜餐补助标准和夜班次数调整应发工资。");
  return {period,blocker:"",...policy,nights,total,allowance,meal:meal[6],batch:changes.length+1,employees,changes,
    locked:!!state.rule,archived:!!state.archived,note,data};
}
export function readA(period=months[0]) {
  return project(period,load(key(period),{}));
}
// Views use the currently selected A period. Other companies retain their original fixtures.
export function activeA() {
  return readA(globalThis.window?.Office?.projects?.A?.period);
}
export function lockA(period=months[0]) {
  const state=load(key(period),{});
  if (!state.rule) {
    state.rule=applicable(period);
    if (state.rule.blocker) throw new Error(state.rule.blocker);
    save(period,state);
  }
  return project(period,state);
}
export function archiveA(period=months[0]) {
  lockA(period);
  const state=load(key(period),{});
  state.archived=true;
  save(period,state);
  return project(period,state);
}
// The review dialog and final write share validation. A preview does not lock
// the rule, persist corrections, advance the project or invalidate an approval.
function prepareChange(period,state,{id,field,value,reason,source,origin,expectedFrom,edits=[{id,field,value,expectedFrom}],expectedBatch,expectedVersion}) {
  const before=project(period,state);
  if (!months.includes(period) || before.archived || getAccount().id!=="sales" || !editable(period))
    throw new Error("请由业务员在待核实且未归档的本期任务中更正。");
  if (expectedBatch!=null && expectedBatch!==before.batch) throw new Error("资料已更新，请重新核实更正内容。");
  if (before.blocker) throw new Error(before.blocker);
  if (expectedVersion!=null && expectedVersion!==before.version) throw new Error("本月规则已更新，请重新核实更正金额。");
  if (!reason?.trim()) throw new Error("请补充更正原因。");
  const revised=[], seen=new Set();
  for (const item of edits) {
    const {id,field,cell}=item;
    const employee=before.employees.find(e=>e.id===id);
    if (!employee || !(field==="nights" || (field==="meal"&&id==="A-011")))
      throw new Error("请核实 A 公司员工编号和字段。");
    if(seen.has(field+id)) throw new Error("同一员工的字段重复，请先核实。");
    seen.add(field+id);
    const to=Number(item.value);
    if(!/^\d+(?:\.\d{1,2})?$/.test(String(item.value).trim()) || !Number.isFinite(to) || to>999999)
      throw new Error("请填写非负数，金额最多保留两位小数。");
    if(field==="nights" && (!Number.isInteger(to) || to>(period===months[0]?31:30)))
      throw new Error("请填写不超过本月天数的整数班次。");
    const from=field==="meal"?before.meal:employee.nights;
    if (item.expectedFrom!=null && item.expectedFrom!==from)
      throw new Error(id+" 当前记录是 "+from+(field==="meal"?" 元":" 班")+"，与您说的原值不一致，请先核实。");
    const row=field==="meal"?13:before.data.time.find(t=>t[1]===id)[0];
    if (from!==to) revised.push({field,id,from,to,cell,row,delta:field==="meal"?0:money((to-from)*employee.rate)});
  }
  if (!revised.length) throw new Error("该数值与当前资料相同，无需重复更正。");
  const delta=revised.reduce((n,e)=>n+cents(e.delta),0)/100;
  return {...revised[0],period,at:Date.now(),by:getAccount().name,reason:reason.trim().slice(0,300),
    source:source||"资料更正",origin,batch:before.batch+1,beforeTotal:before.total,total:money(before.total+delta),delta,
    version:before.version,edits:revised,beforeEmployees:before.employees,beforeMeal:before.meal};
}
export function previewA(period,request) {
  return prepareChange(period,load(key(period),{}),request);
}
export function changeA(period,request) {
  const state=load(key(period),{});
  const change=prepareChange(period,state,request);
  state.changes=[...(state.changes || []),change];
  save(period,state);
  if (globalThis.window?.dispatchEvent) {
    window.dispatchEvent(new CustomEvent("a:changed",{detail:change}));
    window.dispatchEvent(new Event("office:board"));
  }
  return project(period,state);
}

// Keep the review in memory only. Re-read the saved revision and permissions
// on confirmation, even if another window changed the batch in the meantime.
export function requestCorrection(period,request,onResolved) {
  const draft=previewA(period,request);
  const proposal={
    ...request, expectedBatch:draft.batch-1, expectedVersion:draft.version,
    edits:draft.edits.map(({id,field,to,cell})=>({id,field,value:to,cell})),
  };
  let settled=false;
  const review={
    draft,
    cancel() {
      if (settled) return;
      settled=true;
      onResolved?.(null);
    },
    confirm() {
      if (settled) return;
      const result=changeA(period,proposal);
      settled=true;
      onResolved?.(result.changes.at(-1));
    },
  };
  window.dispatchEvent(new CustomEvent("a:review",{detail:review}));
  return draft;
}
