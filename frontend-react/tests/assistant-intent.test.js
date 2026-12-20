import { test } from "node:test";
import assert from "node:assert/strict";
import { correctionProposal, employeeQuestion } from "../src/monthly-intent.js";
import { changeIntent } from "../src/pages/rule-parse.js";

const rows=["A","B","C"].map(code=>({code,name:code+" 公司",month:"2026-08",project:{}}));
const selection={code:"A",month:"2026-08",key:"people",id:"A-002",field:"休假扣减"};
const lookup=q=>employeeQuestion(q,"A",rows,selection);

test("read the chosen employee cell or locate the newly requested employee",()=>{
  const question=lookup("帮我看一下A-011的休假扣减为什么这么多");
  assert.equal(question.employeeId,"A-011");
  assert.equal(question.key,"salary");
  assert.equal(question.field,"休假扣减");
  assert.equal(lookup("查看依据").employeeId,"A-002");
  assert.equal(lookup("他的夜班呢").key,"attendance");
  assert.ok(lookup("帮我查 B 公司 A-011 的休假扣减").text);
  assert.ok(lookup("帮我看一下 B-011 九月份的工资").text);
});

test("correction proposals cannot follow an employee across companies or periods",()=>{
  const q="把 A-002 的夜班改成 6 班";
  assert.equal(correctionProposal(q,rows[0]).instruction,q);
  assert.ok(correctionProposal(q,rows[1]).text);
  assert.ok(correctionProposal("九月份"+q,rows[0]).text);
  assert.ok(correctionProposal("不要"+q,rows[0]).text);
  assert.equal(correctionProposal("把夜班改成6班",rows[0],selection).instruction,"A-002 把夜班改成6班");
  assert.ok(correctionProposal("把夜班改成6班",rows[0],{...selection,month:"2026-09"}).text);
});

test("changes to night allowance rates stay with the rule editor",()=>{
  const q="把 A 公司夜餐补助单价改成每班 18 元";
  assert.equal(correctionProposal(q,rows[0],selection),undefined);
  assert.equal(lookup(q),undefined);
  assert.ok(changeIntent(q));
});
