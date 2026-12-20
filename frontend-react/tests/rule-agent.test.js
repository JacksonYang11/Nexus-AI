import test from "node:test";
import assert from "node:assert/strict";
import {dataset} from "../src/localData.js";
import {readOrder, propose, inspectPlan, unresolved} from "../src/pages/rule-agent.js";

const original=dataset.rules.A.map(line=>line.join("　")).join("\n");
const row={code:"A",versions:[{version:1,summary:original}],month:"2026-08"};
const defaults={materials:dataset.monthly.A};
const change=(...turns)=>propose(row,defaults,turns);

test("A 公司夜餐调整只追问缺项，保留原版、来源和待核条款",()=>{
  const instruction="从9月开始，夜餐补助调整为每班18元";
  assert.match(change(instruction).ask,/适用/);
  const plan=change(instruction,"适用范围不变");
  assert.equal(plan.scope,"原有夜餐补助资格人员");
  assert.equal(plan.effectiveDate,"2026-09-01");
  assert.equal(plan.summary,original.replace("15 元","18 元"));
  assert.equal(plan.evidence.length,2);
  const check=inspectPlan(row,plan);
  assert.equal(check.validation.ok,true);
  assert.equal(unresolved(check).length,2);
  assert.equal(check.items.filter(i=>i.kind==="changed").length,1);
  assert.equal(row.versions.length,1);
});

test("指令、查询、否定和授权严格区分",()=>{
  for(const q of ["能否批准并发布？","查看计薪公式","不提交审核","不要修改夜餐补助"]) assert.equal(readOrder(q),"query");
  assert.equal(readOrder("批准并发布"),"publish");
  assert.equal(readOrder("退回：请补充生效日"),"return");
  assert.equal(readOrder("确认全部条款并提交审核"),"submit");
  assert.notEqual(readOrder("确认"),"publish");
  assert.throws(()=>change("从9月1日起，B公司每班夜餐补贴18元，全员"),/公司/);
  assert.throws(()=>change("夜班次数少算2次"),/考勤更正/);
});

test("规则文件沿用原文位置，范围未明确时先问清",()=>{
  const file={name:"补贴.txt",text:"夜餐补助每班19元，9月1日生效",rows:[{text:"夜餐补助每班19元",place:"第 1 行"}]};
  assert.match(propose(row,defaults,[],file).ask,/整套替换/);
  const plan=propose(row,defaults,["局部调整","全体员工"],file);
  assert.equal(plan.summary,original.replace("15 元","19 元"));
  assert.match(plan.evidence[0],/第 1 行/);
  assert.equal(plan.scope,"全体员工");
});

test("退回的草稿按原条款修订，日期与适用范围保留",()=>{
  const prior=change(dataset.examples.night);
  const next=propose({...row,ruleDraft:{...prior,stage:"returned"}},prior,["夜餐补助改为每班 20 元"]);
  assert.equal(next.summary,original.replace("15 元","20 元"));
  assert.equal(next.effectiveDate,prior.effectiveDate);
  assert.equal(next.scope,prior.scope);
  assert.throws(()=>propose({...row,ruleDraft:prior},prior,["2026年2月30日起夜餐补助改为每班19元"]),/无效/);
});

test("追问时仅回复生效月份，保留前一条指令与适用范围",()=>{
  const first="夜餐补助改为每班18元，适用范围不变";
  assert.match(change(first).ask,/生效日期/);
  for (const [answer,date] of [["九月","2026-09-01"],["2027 年 1 月","2027-01-01"]]) {
    const plan=change(first,answer);
    assert.equal(plan.effectiveDate,date);
    assert.equal(plan.scope,"原有夜餐补助资格人员");
    assert.equal(plan.summary,original.replace("15 元","18 元"));
  }
  assert.match(change(first,"13月").ask,/生效日期/);
  assert.match(change(first,"下个月").ask,/生效日期/);
});

test("夜餐变更先展示拟修改条款，范围和日期齐全后再生成草案",()=>{
  const text="把夜餐补助从每班15元改成20元";
  const first=change(text);
  assert.match(first.ask,/生效日期/);
  assert.equal(first.summary,undefined);
  assert.equal(first.preview.summary,original.replace("15 元","20 元"));
  const dated=change(text,"9月1日生效");
  assert.match(dated.ask,/适用/);
  assert.equal(dated.preview.effectiveDate,"2026-09-01");
  const ready=change(text,"9月1日生效","范围不变");
  assert.equal(ready.summary,first.preview.summary);
  assert.equal(ready.scope,"原有夜餐补助资格人员");
  assert.equal(row.versions[0].summary,original);
});
