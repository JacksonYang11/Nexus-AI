import test from "node:test";
import assert from "node:assert/strict";
import { aRequest } from "../src/aConversation.js";
import { readA } from "../src/aPayroll.js";
import { intent } from "../src/intent.js";
import { ruleItems } from "../src/ruleEngine.js";
import { changeIntent } from "../src/pages/rule-parse.js";
import { deskPrompts, setupPrompts, demoResolution, openRules } from "../src/pages/deskPrompts.js";

Object.defineProperty(globalThis, "localStorage", {value:{getItem:() => null}});
const row = {code:"A", versions:[{version:1}]};
const project = {name:"A 公司",period:"2026-09"};
const run = readA(project.period);
const prompts = (role,opts={}) => deskPrompts({role,row,run,project,sales:true,sample:"怎么核对？",...opts})
  .map(item => item.text);

test("desk suggestions submit real monthly requests and respect revisions and roles",() => {
  const edits = opts => prompts(0,opts).map(text => aRequest(text)).filter(Boolean);
  assert.deepEqual(edits().map(x => [x.id,x.field,x.value]),[["A-002","nights",6],["A-011","meal",80]]);
  for (const opts of [{sales:false},{project:{...project,takenBy:"manager"}},{project:{...project,active:true}},{run:{...run,archived:true}},{run:null}])
    assert.equal(edits(opts).length,0);
  const updated = {...run,employees:run.employees.map(e => ({...e,nights:6})),meal:80};
  assert.equal(edits({run:updated}).length,0);
  const pending = prompts(3,{project:{...project,started:true,waiting:true}});
  assert.ok(pending.some(text => aRequest(text)?.field === "meal"));
  assert.ok(!pending.some(text => intent(text).payroll));
  const finance = prompts(2);
  assert.ok(finance.some(text => aRequest(text)?.query === "A-002"));
  const request = finance.map(intent).find(item => item.payroll);
  assert.deepEqual(request.codes,["A"]);
  assert.equal(request.period,project.period);
});

test("only the initial A edition offers a rate change, never overwriting a draft",() => {
  const change = text => text !== openRules && changeIntent(text);
  assert.ok(prompts(1).some(change));
  for (const opts of [{sales:false},{row:{...row,code:"B"}},{row:{...row,ruleDraft:{stage:"edit"}}},{row:{...row,versions:[{version:2}]}}])
    assert.ok(!prompts(1,opts).some(change));
  const at = intake => setupPrompts({role:1,row,intake,sales:true}).some(item => changeIntent(item.text));
  assert.equal(at("published"),true);
  assert.equal(at("editing"),false);
});

test("demo replies are scoped to the original two A issues and never answer entered questions",() => {
  const summary = ["一","二","三","四","模拟配置　分位处理　分项到分，按编号顺序分配，余分归同岗末人。班制和任职状态待核。",
    "第 14、16 条　用餐　个人餐费看 G 列，季度餐补按月另列。跨期 104 元尚待确认。"].join("\n");
  for (const item of ruleItems(summary,"",{version:1,summary}).slice(-2)) {
    const answer = demoResolution("A",item);
    assert.match(answer,/^建议/);
    const updated = item.text.replace("模拟配置","试算依据");
    assert.equal(demoResolution("A",{...item,text:updated,issue:updated}),answer);
    assert.equal(demoResolution("B",item),"");
    assert.equal(demoResolution("A",{...item,issue:"用户提出的其他疑问"}),"");
    assert.equal(demoResolution("A",{...item,history:[{}]}),"");
  }
});
