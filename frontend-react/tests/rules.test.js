import test from "node:test";
import assert from "node:assert/strict";
import { getAccount, setAccount, noticesFor } from "../src/accounts.js";
import { tasksFor } from "../src/insights.js";
import { calculateRule, ruleItems, selectRuleVersion, validateRulePlan } from "../src/ruleEngine.js";
import {
  boardRows, checkRule, isCurrentRuleNotice, publishRules, releaseRules, readProfiles, registerRuleSource,
  reviewRules, ruleVersions, runRuleValidation, storeDraft,
} from "../src/boardState.js";

const cache = new Map();
Object.defineProperty(globalThis,"localStorage",{value:{
  getItem:key => cache.get(key) ?? null,
  setItem:(key,value) => cache.set(key,value),
  removeItem:key => cache.delete(key),
}});
test.beforeEach(() => { cache.clear(); setAccount("sales"); });
const original = "第 7 条　夜餐补助　夜班数 × 15 元。";
const changed = original.replace("15","18");
registerRuleSource("A", {rows:[[original],["工资标准　沿用员工表"],["个人餐费　跨期 104 元尚待确认。"]]});
const plan = {
  scope:"原享受夜餐补助的人员", effectiveDate:"2026-09-01", checking:true,
  materials:["逐日考勤 · 工号、日期、班次、夜班数 · 有夜班人员时必交"],
  evidence:["客户确认，自 9 月起原享受夜餐补助的人员每班 18 元。"],
};
const row = code => boardRows("2026-08",{A:{code:"A"}},readProfiles()).find(r => r.code === code);
function basis(code) {
  const r = row(code);
  return {version:r.versions.length,draftAt:r.ruleDraft?.at,revision:r.setup?.revision};
}
function save(code, text, stage="edit", details=plan) {
  return storeDraft(code,text,"对话记录",stage,basis(code),details);
}
function confirmAll(code) {
  for (const item of row(code).ruleDraft.items)
    checkRule(code,basis(code),item.id,"confirmed",item.issue ? "客户确认仅核对个人缴纳" : "");
}

test("A full edition preserves unchanged clauses and disputes, and requires approval, calculation and publication separately", () => {
  const text = ruleVersions("A",true)[0].summary.replace(original,changed);
  const draft = save("A",text);
  assert.deepEqual(draft.items.map(i=>i.kind),["changed","unchanged","unchanged"]);
  assert.equal(draft.items[2].status,"disputed");
  assert.throws(()=>save("A",text,"review"),/整版/);
  const stale = basis("A");
  checkRule("A",stale,draft.items[0].id,"confirmed");
  assert.throws(()=>checkRule("A",stale,draft.items[1].id,"confirmed"),/已更新/);
  checkRule("A",basis("A"),draft.items[1].id,"confirmed");
  assert.throws(()=>checkRule("A",basis("A"),draft.items[2].id,"confirmed"),/答复/);
  assert.throws(()=>save("A",text,"review"),/整版/);
  checkRule("A",basis("A"),draft.items[2].id,"confirmed","客户授权另行核对，不并入夜餐补助");
  save("A",text,"review");
  assert.throws(()=>publishRules("A",basis("A")),/经理/);
  const manager=setAccount("manager");
  assert.throws(()=>publishRules("A",basis("A")),/批准/);
  const initial=basis("A");
  reviewRules("A",initial);
  assert.equal(tasksFor(row("A"),manager)[0].action,"校验规则");
  assert.throws(()=>publishRules("A",basis("A")),/计算校验/);
  assert.throws(()=>runRuleValidation("A",initial),/已更新/);
  const result=runRuleValidation("A",basis("A")).validation;
  assert.equal(result.ok,true);
  assert.deepEqual(result.checks.map(c=>c.actual),[60,72,null]);
  assert.match(result.checks[0].label,/A-002.*2026-08-31/);
  assert.match(result.checks[1].label,/A-002.*2026-09-01/);
  assert.equal(ruleVersions("A",true).length,1);
  assert.equal(noticesFor(manager,[row("A")],{})[0].title,"薪资规则待发布");
  const version=publishRules("A",basis("A"));
  const history=ruleVersions("A",true);
  assert.equal(history.length,2);
  assert.equal(history[0].summary.split("\n")[0],original);
  assert.equal(selectRuleVersion(history,"2026-08-31",()=>true).version,1);
  assert.equal(selectRuleVersion(history,"2026-09-01",()=>true).version,2);
  assert.equal(selectRuleVersion(history,"2026-09-01",()=>false),null);
  assert.equal(version.items[2].resolution,"客户授权另行核对，不并入夜餐补助");
  assert.ok(version.items.every(i=>i.at && i.by && i.source));
  for (const key of ["scope","effectiveDate","materials","evidence"]) assert.deepEqual(version[key],plan[key]);
  assert.throws(()=>publishRules("A",basis("A")),/暂无/);
});

test("deleted and repeated clauses require review; no submitted flags or stale validation survive edits",()=>{
  assert.deepEqual(ruleItems("B\nA","手工",{summary:"A\nB\nA",version:1}).map(i=>i.kind),["unchanged","unchanged","removed"]);
  const text = changed + "\n工资标准　沿用员工表";
  const draft=save("A",text);
  assert.equal(draft.items.at(-1).kind,"removed");
  for (const item of draft.items.slice(0,-1)) checkRule("A",basis("A"),item.id,"confirmed");
  assert.throws(()=>save("A",text,"review",{...plan,approvedAt:1,validation:{ok:true},items:[]}),/整版/);
  const item=draft.items.at(-1);
  checkRule("A",basis("A"),item.id,"disputed","为什么移除？");
  checkRule("A",basis("A"),item.id,"confirmed","客户确认单列");
  const checked=runRuleValidation("A",basis("A"));
  assert.equal(checked.validation.ok,true);
  const updated=save("A",text,"edit",{...plan,effectiveDate:"2026-10-01"});
  assert.equal(updated.validation,undefined);
  assert.ok(updated.items.every(item=>!item.by));
  assert.throws(()=>save("A",text,"review"),/整版/);
});

test("the first edition can fail after approval, be returned, amended, rechecked and published",()=>{
  const code="M05";
  const text="出勤折算　月薪标准 × 实际出勤天数 ÷ 应出勤天数。";
  const wrong={...plan,formula:"月薪标准 × 实际出勤天数 ÷ 应出勤天数",expectedAmount:2401};
  save(code,text,"edit",wrong);
  confirmAll(code);
  save(code,text,"review",wrong);
  setAccount("manager");
  reviewRules(code,basis(code));
  assert.equal(runRuleValidation(code,basis(code)).validation.ok,false);
  assert.throws(()=>publishRules(code,basis(code)),/校验/);
  reviewRules(code,basis(code),"试算预期金额错误");
  setAccount("sales");
  const updated=save(code,text,"edit",{...wrong,expectedAmount:2400});
  assert.equal(updated.approvedAt,undefined);
  assert.ok(updated.items.every(i=>i.status==="pending"));
  confirmAll(code);
  runRuleValidation(code,basis(code));
  save(code,text,"review",{});
  setAccount("manager");
  reviewRules(code,basis(code));
  const version=publishRules(code,basis(code));
  assert.equal(version.returns[0].reason,"试算预期金额错误");
  assert.equal(version.returns[0].validation.ok,false);
  assert.equal(version.returns[0].approvedBy,getAccount().name);
  assert.equal(version.version,1);
});

test("legacy review without an item history can be returned but cannot bypass the gates",()=>{
  const code="M05";
  cache.set("nexus:rule-draft:v1:"+code,JSON.stringify({
    ...plan, version:0,stage:"review",at:10,submittedBy:"张宁",source:"旧稿",summary:"旧稿",
    approvedAt:9,validation:{ok:true},
  }));
  setAccount("manager");
  assert.throws(()=>publishRules(code,basis(code)),/整版/);
  assert.throws(()=>reviewRules(code,basis(code)),/整版/);
  assert.equal(reviewRules(code,basis(code),"重新核对").stage,"returned");
});

test("arithmetic is restricted; invalid, conflicting or unknown formulas fail closed",()=>{
  assert.equal(calculateRule("月薪标准 × (实际出勤天数 ÷ 应出勤天数)"),2400);
  for (const value of ["未知字段 × 1","1 / 0","1+","alert(1)","2 放大 3"]) assert.throws(()=>calculateRule(value));
  for (const summary of ["每次夜班补贴 35 元","每次夜班补贴 35 元。","每个夜班补助 15 元",changed])
    assert.equal(validateRulePlan("M05",{...plan,summary}).ok,true,summary);
  for (const summary of [
    "夜餐补助　夜班数 × 18 元 ÷ 0。","夜餐补助　夜班数 × 18 元 + 未知字段。",
    "夜餐补助　夜班数 × 18 元，另按每班补贴 25 元。","未知字段 × 3",
    "出勤折算　月薪标准 × 5 ÷ 0","补贴　另行确认",
  ]) assert.equal(validateRulePlan("M05",{...plan,summary}).ok,false,summary);
});

test("经理批准并发布时自动重做整版计算校验，失败不留批准状态",()=>{
  const text=ruleVersions("A",true)[0].summary.replace(original,changed);
  save("A",text);
  confirmAll("A");
  save("A",text,"review");
  assert.throws(()=>releaseRules("A",basis("A")),/经理/);
  setAccount("manager");
  const version = releaseRules("A",basis("A"));
  assert.equal(version.version,2);
  assert.ok(version.validation.ok && version.approvedAt);
  assert.equal(row("A").ruleDraft,null);
  assert.throws(()=>releaseRules("A",basis("A")),/暂无/);

  setAccount("sales");
  const invalid = {...plan,formula:"1+1",expectedAmount:3};
  save("M05","条款","edit",invalid);
  confirmAll("M05");
  save("M05","条款","review",invalid);
  setAccount("manager");
  assert.throws(()=>releaseRules("M05",basis("M05")),/校验未通过/);
  assert.equal(row("M05").versions.length,0);
  assert.equal(row("M05").ruleDraft.approvedAt,undefined);
  assert.equal(row("M05").ruleDraft.validation.ok,false);
});

test("A 公司退回重提会产生独立通知，旧审批链接失效，发布后保留两轮依据",()=>{
  const sales = getAccount();
  const text = ruleVersions("A",true)[0].summary.replace(original,changed);
  const firstPlan = {...plan, changeReason:"按客户要求调高夜餐补助"};
  const notices = actor => noticesFor(actor,[row("A")],{});
  save("A",text,"edit",firstPlan);
  confirmAll("A");
  save("A",text,"review",firstPlan);
  assert.deepEqual(notices(sales),[]);
  const manager = setAccount("manager");
  const pending = notices(manager)[0];
  const submitted = basis("A");
  assert.equal(pending.destination,"rules");
  assert.match(pending.detail,/V2.*2026-09-01.*按客户要求/);
  assert.ok(isCurrentRuleNotice("A",pending.focus));
  reviewRules("A",submitted,"请明确原有人员范围");
  assert.equal(isCurrentRuleNotice("A",pending.focus),false);
  assert.deepEqual(notices(manager),[]);
  const returned = notices(sales)[0];
  assert.ok(isCurrentRuleNotice("A",returned.focus));
  assert.match(returned.detail,/请明确原有人员范围/);
  setAccount("sales");
  const updated = {...firstPlan,scope:"原享受补助的夜班人员",changeReason:"已按回函补充夜班人员范围"};
  save("A",text,"edit",updated);
  assert.equal(isCurrentRuleNotice("A",returned.focus),false);
  assert.throws(()=>save("A",text,"review",updated),/整版/);
  confirmAll("A");
  save("A",text,"review",updated);
  assert.deepEqual(notices(sales),[]);
  assert.throws(()=>save("A",text,"edit",firstPlan),/等待/);
  setAccount("manager");
  const second = notices(manager)[0];
  assert.equal(second.title,"薪资规则重新提交");
  assert.notEqual(second.id,pending.id);
  assert.ok(isCurrentRuleNotice("A",second.focus));
  assert.equal(isCurrentRuleNotice("A",pending.focus),false);
  assert.throws(()=>releaseRules("A",submitted),/已更新/);
  const version = releaseRules("A",basis("A"));
  assert.equal(isCurrentRuleNotice("A",second.focus),false);
  assert.equal(version.changeReason,updated.changeReason);
  assert.equal(version.returns.length,1);
  const previous = version.returns[0];
  assert.equal(previous.submittedAt,pending.focus.submittedAt);
  assert.equal(previous.changeReason,firstPlan.changeReason);
  assert.equal(previous.scope,firstPlan.scope);
  assert.equal(previous.returns,undefined);
  assert.equal(previous.reason,"请明确原有人员范围");
  assert.equal(notices(manager)[0].own,true);
  const released = notices(sales)[0];
  assert.equal(released.own,false);
  assert.deepEqual(released.focus,{version:2});
  assert.ok(isCurrentRuleNotice("A",released.focus));
  assert.equal(tasksFor(row("A"),manager).length,0);
  assert.equal(tasksFor(row("A"),sales).length,0);
});
